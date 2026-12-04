import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { computeBotCommand } from './src/game/autoBrain.ts';
import { createPlaneEntity } from './src/game/localSimulation.ts';
import { extractObstaclesFromHeights, computeArenaHeight } from './src/game/terrainGenerator.ts';
import {
  applyDamageWithArmor,
  applyDynamicBotReduction,
  canFireMissile,
  clamp,
  computeNextDifficultyAfterFullUpgrade,
  computeRegenTick,
  findSafeSpawn,
  getEffectiveStats,
  isFullUpgrade,
  isValidTarget,
  normalizeRoomDifficulty,
  selectBalancedTeam,
  tickTimedEvents,
  validateAndApplyPickup,
} from './src/shared/rulesEngine.ts';
import {
  AIRCRAFT_CATALOG,
  AircraftId,
  ARENA_CATALOG,
  ArenaId,
  BotRoomConfig,
  DIFFICULTY_CONFIGS,
  DIFFICULTY_ORDER,
  DifficultyTier,
  GAME_MODE_CATALOG,
  GameModeId,
  ItemCategory,
  ItemDropEntity,
  ItemType,
  MAX_UPGRADE_LEVEL,
  ObstacleEntity,
  PilotProfile,
  PlaneEntity,
  ProjectileEntity,
  RoomEventState,
  RoomListing,
  TeamId,
  WEAPON_CATALOG,
  WeaponType,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, 'data');
const DB_PATH = path.resolve(DATA_DIR, 'skyshift-db.json');

interface DbSchema {
  profiles: Record<string, PilotProfile>;
  matches: Array<{
    id: string;
    userId: string;
    callsign: string;
    modeId: GameModeId;
    arenaId: ArenaId;
    aircraftId: AircraftId;
    team: TeamId;
    score: number;
    kills: number;
    deaths: number;
    durationSeconds: number;
    victory: boolean;
    difficulty: DifficultyTier;
    createdAt: string;
  }>;
}

function loadDb(): DbSchema {
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DbSchema>;
      return {
        profiles: parsed.profiles || {},
        matches: Array.isArray(parsed.matches) ? parsed.matches : [],
      };
    }
  } catch {
    // Fallback to clean store
  }
  return { profiles: {}, matches: [] };
}

function saveDb(db: DbSchema): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmp, DB_PATH);
  } catch {
    // Best-effort persistence in read-only environments
  }
}

const db = loadDb();

const ALL_AIRCRAFT: AircraftId[] = [
  'GUNDAM_STRIKER',
  'ICE_PHANTOM',
  'MBG_FLYING_CAFETERIA',
  'PINK_CAT',
  'ROMULAN_NIGHTMARE',
  'SKY_PIRATE',
];

function sanitizeId(raw: unknown, maxLen = 64): string {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, maxLen);
}

function sanitizeCallsign(raw: unknown): string {
  const clean = String(raw || 'PILOT')
    .replace(/[^a-zA-Z0-9 _-]/g, '')
    .trim()
    .slice(0, 20);
  return clean.length >= 2 ? clean : 'PILOT';
}

function isValidArena(id: unknown): id is ArenaId {
  return ARENA_CATALOG.some((a) => a.id === id);
}

function isValidMode(id: unknown): id is GameModeId {
  return Boolean(typeof id === 'string' && id in GAME_MODE_CATALOG);
}

function isValidAircraft(id: unknown): id is AircraftId {
  return Boolean(typeof id === 'string' && id in AIRCRAFT_CATALOG);
}

function isValidDifficulty(d: unknown): d is DifficultyTier {
  return Boolean(typeof d === 'string' && DIFFICULTY_ORDER.includes(d as DifficultyTier));
}

export interface ServerRoom {
  roomCode: string;
  hostUserId: string;
  hostCallsign: string;
  arenaId: ArenaId;
  modeId: GameModeId;
  status: 'WAITING' | 'ACTIVE';
  maxPlayers: number;
  botConfig: BotRoomConfig;
  normalizedDifficulty: DifficultyTier;
  teamScores: Record<TeamId, number>;
  teamKills: Record<TeamId, number>;
  players: Map<string, PlaneEntity>;
  bots: Map<string, PlaneEntity>;
  projectiles: ProjectileEntity[];
  items: ItemDropEntity[];
  obstacles: ObstacleEntity[];
  roomEvents: RoomEventState;
  sockets: Map<WebSocket, string>; // socket -> userId
  connectedUserIds: Set<string>;
  seq: number;
  lastItemSpawnAt: number;
  lastMbgCheckAt: number;
  createdAt: number;
}

const rooms = new Map<string, ServerRoom>();

function computeRoomObstacles(arenaId: ArenaId): ObstacleEntity[] {
  const size = 256;
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      heights[y * size + x] = computeArenaHeight(arenaId, x / size, y / size, 4219);
    }
  }
  return extractObstaclesFromHeights(arenaId, heights, size);
}

export function createRoomState(params: {
  roomCode?: string;
  hostUserId: string;
  hostCallsign: string;
  arenaId?: ArenaId;
  modeId?: GameModeId;
  maxPlayers?: number;
  botCount?: number;
  botConfig?: Partial<BotRoomConfig>;
  initialDifficulty?: DifficultyTier;
}): ServerRoom {
  const code =
    sanitizeId(params.roomCode || '', 10).toUpperCase() ||
    Math.random().toString(36).slice(2, 8).toUpperCase();

  const arenaId: ArenaId = isValidArena(params.arenaId) ? params.arenaId : 'MOUNTAIN_WARFARE';
  const modeId: GameModeId = isValidMode(params.modeId) ? params.modeId : 'TEAM_DEATHMATCH';
  const maxPlayers = clamp(Number(params.maxPlayers) || 12, 2, 16);

  const botConfig: BotRoomConfig = {
    minBots: clamp(Number(params.botConfig?.minBots ?? 2), 0, 16),
    maxBots: clamp(Number(params.botConfig?.maxBots ?? params.botCount ?? 10), 0, 20),
    botsPerPlayer: clamp(Number(params.botConfig?.botsPerPlayer ?? 2), 0, 8),
    dynamicBotReduction: params.botConfig?.dynamicBotReduction ?? true,
    autoBalance: params.botConfig?.autoBalance ?? true,
    friendlyFire: params.botConfig?.friendlyFire ?? false,
  };

  const obstacles = computeRoomObstacles(arenaId);
  const room: ServerRoom = {
    roomCode: code,
    hostUserId: params.hostUserId,
    hostCallsign: sanitizeCallsign(params.hostCallsign),
    arenaId,
    modeId,
    status: 'ACTIVE',
    maxPlayers,
    botConfig,
    normalizedDifficulty: isValidDifficulty(params.initialDifficulty) ? params.initialDifficulty : 'NORMAL',
    teamScores: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 },
    teamKills: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 },
    players: new Map(),
    bots: new Map(),
    projectiles: [],
    items: [],
    obstacles,
    roomEvents: {
      activeEvilBossId: null,
      evilExpiresAt: 0,
      activeMbgBossId: null,
      mbgBossExpiresAt: 0,
      activeDivineIds: {},
    },
    sockets: new Map(),
    connectedUserIds: new Set(),
    seq: 1,
    lastItemSpawnAt: Date.now(),
    lastMbgCheckAt: Date.now(),
    createdAt: Date.now(),
  };

  const modeSpec = GAME_MODE_CATALOG[modeId];
  const initialBots = clamp(Number(params.botCount ?? botConfig.maxBots), botConfig.minBots, botConfig.maxBots);
  for (let i = 0; i < initialBots; i++) {
    const botId = `bot_${i + 1}`;
    const existingAll = Array.from(room.bots.values());
    const team: TeamId = modeSpec.isTeamBased
      ? selectBalancedTeam(existingAll, undefined, true, [1, 2, 3, 4])
      : 0;
    const spawn = findSafeSpawn(WORLD_WIDTH, WORLD_HEIGHT, existingAll, room.obstacles);
    const bot = createPlaneEntity({
      id: botId,
      callsign: `Viper-${i + 1}`,
      aircraftId: ALL_AIRCRAFT[i % ALL_AIRCRAFT.length],
      isHuman: false,
      team,
      x: spawn.x,
      y: spawn.y,
    });
    room.bots.set(botId, bot);
  }

  // Seed initial MBG Tray & regular item
  const pSpawn = findSafeSpawn(WORLD_WIDTH, WORLD_HEIGHT, [], room.obstacles);
  room.items.push({
    id: `item_${room.seq++}`,
    type: 'MBG_TRAY',
    category: 'MBG_TRAY',
    label: 'Nampan MBG',
    x: pSpawn.x,
    y: pSpawn.y,
    vx: 0,
    vy: 0,
    radius: 28,
    spawnedAt: Date.now(),
    expiresAt: Date.now() + 30000,
  });

  rooms.set(code, room);
  return room;
}

export function recomputeRoomDifficulty(room: ServerRoom): DifficultyTier {
  const connectedHumans = Array.from(room.players.values()).filter((p) =>
    room.connectedUserIds.has(p.id)
  );
  room.normalizedDifficulty = normalizeRoomDifficulty(connectedHumans);
  return room.normalizedDifficulty;
}

export function handleLateJoin(
  room: ServerRoom,
  params: {
    userId: string;
    callsign: string;
    aircraftId: AircraftId;
    preferredTeam?: TeamId;
    unlockedDifficulty?: DifficultyTier;
    selectedDifficulty?: DifficultyTier;
  }
): { ok: boolean; reason?: string; player?: PlaneEntity; evictedBotIds: string[] } {
  if (!room.players.has(params.userId) && room.players.size >= room.maxPlayers) {
    return { ok: false, reason: 'ROOM_FULL', evictedBotIds: [] };
  }

  room.connectedUserIds.add(params.userId);
  const modeSpec = GAME_MODE_CATALOG[room.modeId];
  const existing = room.players.get(params.userId);
  const unlockedDiff = isValidDifficulty(params.unlockedDifficulty) ? params.unlockedDifficulty : 'NORMAL';
  const selectedDiff = isValidDifficulty(params.selectedDifficulty) ? params.selectedDifficulty : unlockedDiff;

  let player: PlaneEntity;
  if (existing) {
    // Reconnect: restore existing pilot stats & safe position if dead
    existing.callsign = sanitizeCallsign(params.callsign || existing.callsign);
    existing.aircraftId = isValidAircraft(params.aircraftId) ? params.aircraftId : existing.aircraftId;
    existing.unlockedDifficulty = unlockedDiff;
    existing.selectedDifficulty = selectedDiff;
    if (!existing.alive) {
      const pos = findSafeSpawn(
        WORLD_WIDTH,
        WORLD_HEIGHT,
        [...room.players.values(), ...room.bots.values()],
        room.obstacles
      );
      existing.x = pos.x;
      existing.y = pos.y;
      existing.alive = true;
      existing.hp = existing.maxHp;
      existing.armor = existing.maxArmor;
    }
    player = existing;
  } else {
    const allEntities = [...room.players.values(), ...room.bots.values()];
    const assignedTeam: TeamId = modeSpec.isTeamBased
      ? selectBalancedTeam(allEntities, params.preferredTeam, room.botConfig.autoBalance, [1, 2, 3, 4])
      : 0;
    const spawn = findSafeSpawn(WORLD_WIDTH, WORLD_HEIGHT, allEntities, room.obstacles);
    player = createPlaneEntity({
      id: params.userId,
      callsign: sanitizeCallsign(params.callsign),
      aircraftId: isValidAircraft(params.aircraftId) ? params.aircraftId : 'GUNDAM_STRIKER',
      isHuman: true,
      team: assignedTeam,
      x: spawn.x,
      y: spawn.y,
      unlockedDifficulty: unlockedDiff,
    });
    player.selectedDifficulty = selectedDiff;
    player.shieldActiveUntil = Date.now() + 2000;
    room.players.set(params.userId, player);
  }

  recomputeRoomDifficulty(room);

  // Random Bot Reduction on human join (protects active MBG Bot Boss!)
  const { remainingBots, evictedBotIds } = applyDynamicBotReduction(
    Array.from(room.bots.values()),
    room.connectedUserIds.size,
    room.botConfig
  );
  room.bots = new Map(remainingBots.map((b) => [b.id, b]));

  return { ok: true, player, evictedBotIds };
}

export function handlePlayerDisconnect(room: ServerRoom, userId: string): void {
  room.connectedUserIds.delete(userId);
  const p = room.players.get(userId);
  if (p) {
    if (p.isEvilBoss && room.roomEvents.activeEvilBossId === userId) {
      p.isEvilBoss = false;
      p.evilBossUntil = 0;
      p.transformForm = 'NONE';
      room.roomEvents.activeEvilBossId = null;
      room.roomEvents.evilExpiresAt = 0;
    }
    if (p.divineUntil > 0) {
      p.divineUntil = 0;
      delete room.roomEvents.activeDivineIds[userId];
    }
  }
  if (room.hostUserId === userId) {
    const nextHost = Array.from(room.connectedUserIds)[0];
    if (nextHost) {
      room.hostUserId = nextHost;
      room.hostCallsign = room.players.get(nextHost)?.callsign || room.hostCallsign;
    }
  }
  recomputeRoomDifficulty(room);
}

function broadcast(room: ServerRoom, payload: Record<string, unknown>): void {
  const raw = JSON.stringify(payload);
  for (const ws of room.sockets.keys()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    }
  }
}

function spawnServerRandomItem(room: ServerRoom, nowMs: number): void {
  const pool: Array<{ type: ItemType; cat: ItemCategory; label: string }> = [
    { type: 'HEALTH_REPAIR', cat: 'REGULAR', label: 'Health Repair' },
    { type: 'ARMOR_REPAIR', cat: 'REGULAR', label: 'Armor Repair' },
    { type: 'FULL_REPAIR', cat: 'REGULAR', label: 'Full Repair' },
    { type: 'REGENERATION_BOOST', cat: 'REGULAR', label: 'Regen Boost' },
    { type: 'ENERGY_SHIELD', cat: 'REGULAR', label: 'Energy Shield' },
    { type: 'SPEED_BOOST', cat: 'REGULAR', label: 'Speed Boost' },
    { type: 'DOUBLE_DAMAGE', cat: 'REGULAR', label: 'Double Damage' },
    { type: 'TRIPLE_SHOT', cat: 'REGULAR', label: 'Triple Shot' },
    { type: 'RAPID_FIRE', cat: 'REGULAR', label: 'Rapid Fire' },
    { type: 'NUCLEAR_MISSILE', cat: 'RARE', label: 'Nuclear Missile' },
    { type: 'DIVINE_DROP', cat: 'DIVINE', label: 'Divine Dewa' },
    { type: 'EVIL_DROP', cat: 'EVIL', label: 'Cosmic Evil' },
    { type: 'MBG_TRAY', cat: 'MBG_TRAY', label: 'Nampan MBG' },
  ];
  const pick = pool[Math.floor(Math.random() * pool.length)];
  const pos = findSafeSpawn(WORLD_WIDTH, WORLD_HEIGHT, [], room.obstacles);
  room.items.push({
    id: `item_${room.seq++}`,
    type: pick.type,
    category: pick.cat,
    label: pick.label,
    x: pos.x,
    y: pos.y,
    vx: 0,
    vy: 0,
    radius: pick.type === 'MBG_TRAY' ? 28 : 22,
    spawnedAt: nowMs,
    expiresAt: nowMs + 28000,
  });
}

function tickServerRoom(room: ServerRoom, dt: number, nowMs: number): void {
  const allPlanes = [...room.players.values(), ...room.bots.values()];

  if (nowMs - room.lastItemSpawnAt > 5000 && room.items.length < 14) {
    room.lastItemSpawnAt = nowMs;
    spawnServerRandomItem(room, nowMs);
  }
  if (nowMs - room.lastMbgCheckAt > 12000 && !room.roomEvents.activeMbgBossId) {
    room.lastMbgCheckAt = nowMs;
    if (!room.items.some((i) => i.type === 'MBG_TRAY')) {
      const pos = findSafeSpawn(WORLD_WIDTH, WORLD_HEIGHT, [], room.obstacles);
      room.items.push({
        id: `item_${room.seq++}`,
        type: 'MBG_TRAY',
        category: 'MBG_TRAY',
        label: 'Nampan MBG',
        x: pos.x,
        y: pos.y,
        vx: 0,
        vy: 0,
        radius: 28,
        spawnedAt: nowMs,
        expiresAt: nowMs + 28000,
      });
    }
  }

  const ended = tickTimedEvents(allPlanes, room.roomEvents, nowMs);
  for (const ev of ended) {
    broadcast(room, { type: 'room_event', kind: ev.kind, entityId: ev.entityId });
  }

  // Regen & Bot AI simulation
  for (const p of allPlanes) {
    if (!p.alive) {
      if (nowMs >= p.respawnAt) {
        const spawn = findSafeSpawn(WORLD_WIDTH, WORLD_HEIGHT, allPlanes, room.obstacles);
        const eff = getEffectiveStats(p);
        p.x = spawn.x;
        p.y = spawn.y;
        p.vx = 0;
        p.vy = 0;
        p.maxHp = eff.maxHp;
        p.maxArmor = eff.maxArmor;
        p.hp = p.maxHp;
        p.armor = p.maxArmor;
        p.alive = true;
        p.damageStage = 'HEALTHY';
        p.shieldActiveUntil = nowMs + 1800;
      }
      continue;
    }

    computeRegenTick(p, nowMs, dt);

    if (!p.isHuman) {
      const cmd = computeBotCommand(
        p,
        allPlanes,
        room.projectiles,
        room.items,
        room.obstacles,
        room.roomEvents,
        room.normalizedDifficulty,
        nowMs
      );
      const eff = getEffectiveStats(p);
      const spd = eff.effectiveSpeed * (cmd.triggerBoost ? 1.35 : 1) * DIFFICULTY_CONFIGS[room.normalizedDifficulty].botSpeedMult;
      const mLen = Math.hypot(cmd.moveX, cmd.moveY);
      if (mLen > 0.05) {
        p.vx += ((cmd.moveX / mLen) * spd - p.vx) * Math.min(1, 5.5 * dt);
        p.vy += ((cmd.moveY / mLen) * spd - p.vy) * Math.min(1, 5.5 * dt);
      }
      p.x = clamp(p.x + p.vx * dt, 48, WORLD_WIDTH - 48);
      p.y = clamp(p.y + p.vy * dt, 48, WORLD_HEIGHT - 48);
      if (cmd.hasAimInput && Math.hypot(cmd.aimX, cmd.aimY) > 0.05) {
        p.headingDeg = (Math.atan2(cmd.aimY, cmd.aimX) * 180) / Math.PI;
      }

      const primaryType: WeaponType = p.isMbgBotBoss ? 'NAMPAN_MBG_CANNON' : eff.spec.primaryWeapon;
      const primarySpec = WEAPON_CATALOG[primaryType];
      if (cmd.firePrimary && nowMs - p.lastPrimaryFiredAt >= primarySpec.cooldownMs * 1.15) {
        p.lastPrimaryFiredAt = nowMs;
        const rad = (p.headingDeg * Math.PI) / 180;
        room.projectiles.push({
          id: `sp_${room.seq++}`,
          ownerId: p.id,
          ownerTeam: p.team,
          ownerIsHuman: false,
          ownerIsMbgBoss: p.isMbgBotBoss,
          weaponType: primaryType,
          x: p.x + Math.cos(rad) * 32,
          y: p.y + Math.sin(rad) * 32,
          vx: Math.cos(rad) * primarySpec.projectileSpeed,
          vy: Math.sin(rad) * primarySpec.projectileSpeed,
          damage: primarySpec.baseDamage * DIFFICULTY_CONFIGS[room.normalizedDifficulty].botDamageMult,
          radius: 7,
          isMissile: false,
          targetId: null,
          color: primarySpec.color,
          spawnedAt: nowMs,
          expiresAt: nowMs + 1300,
        });
      }
      if (cmd.fireMissile && canFireMissile(p, nowMs)) {
        p.lastMissileFiredAt = nowMs;
        const mSpec = WEAPON_CATALOG[eff.spec.secondaryWeapon];
        const rad = (p.headingDeg * Math.PI) / 180;
        room.projectiles.push({
          id: `sm_${room.seq++}`,
          ownerId: p.id,
          ownerTeam: p.team,
          ownerIsHuman: false,
          ownerIsMbgBoss: p.isMbgBotBoss,
          weaponType: mSpec.id,
          x: p.x + Math.cos(rad) * 34,
          y: p.y + Math.sin(rad) * 34,
          vx: Math.cos(rad) * mSpec.projectileSpeed,
          vy: Math.sin(rad) * mSpec.projectileSpeed,
          damage: mSpec.baseDamage,
          radius: 11,
          isMissile: true,
          targetId: null,
          color: mSpec.color,
          spawnedAt: nowMs,
          expiresAt: nowMs + 3400,
        });
      }
    }
  }

  // MBG Tray magnetic chasing + pickups
  const nextItems: ItemDropEntity[] = [];
  for (const item of room.items) {
    if (item.expiresAt <= nowMs) continue;
    if (item.type === 'MBG_TRAY') {
      let nearestBot: PlaneEntity | null = null;
      let bestDist = 1100;
      for (const b of room.bots.values()) {
        if (!b.alive || b.isMbgBotBoss) continue;
        const d = Math.hypot(b.x - item.x, b.y - item.y);
        if (d < bestDist) {
          bestDist = d;
          nearestBot = b;
        }
      }
      if (nearestBot) {
        item.magnetTargetId = nearestBot.id;
        const dx = nearestBot.x - item.x;
        const dy = nearestBot.y - item.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        item.x = clamp(item.x + (dx / dist) * 420 * dt, 40, WORLD_WIDTH - 40);
        item.y = clamp(item.y + (dy / dist) * 420 * dt, 40, WORLD_HEIGHT - 40);
      } else {
        item.magnetTargetId = null;
      }
    }

    let taken = false;
    for (const p of allPlanes) {
      if (!p.alive) continue;
      if (Math.hypot(p.x - item.x, p.y - item.y) <= item.radius + 34) {
        const res = validateAndApplyPickup(p, item, nowMs, room.roomEvents, allPlanes);
        if (res.allowed) {
          taken = true;
          broadcast(room, {
            type: 'room_event',
            kind: res.eventKind,
            entityId: p.id,
            callsign: p.callsign,
            itemType: item.type,
            chosenBossForm: res.chosenBossForm,
            expiresAt: res.expiresAt,
          });
          break;
        }
      }
    }
    if (!taken) nextItems.push(item);
  }
  room.items = nextItems;

  // Projectiles & authoritative damage
  const nextProj: ProjectileEntity[] = [];
  for (const proj of room.projectiles) {
    if (proj.expiresAt <= nowMs) continue;
    proj.x += proj.vx * dt;
    proj.y += proj.vy * dt;
    if (proj.x < 10 || proj.x > WORLD_WIDTH - 10 || proj.y < 10 || proj.y > WORLD_HEIGHT - 10) continue;

    const owner = room.players.get(proj.ownerId) || room.bots.get(proj.ownerId) || null;
    let hit = false;
    for (const target of allPlanes) {
      if (!target.alive || target.id === proj.ownerId) continue;
      if (owner && !isValidTarget(owner, target, room.roomEvents, room.botConfig.friendlyFire)) continue;
      if (proj.ownerIsMbgBoss && target.isHuman) continue;
      const r = (target.isEvilBoss || target.isMbgBotBoss ? 52 : 30) + proj.radius;
      if (Math.hypot(proj.x - target.x, proj.y - target.y) <= r) {
        hit = true;
        const dmgRes = applyDamageWithArmor(target, proj.damage, nowMs, owner);
        if (dmgRes.killed) {
          target.respawnAt = nowMs + 2800;
          if (owner) {
            owner.kills += 1;
            owner.killStreak += 1;
            const pts = target.isMbgBotBoss || target.isEvilBoss ? 400 : 120;
            owner.score += pts;
            if (owner.team !== 0) {
              room.teamScores[owner.team] = (room.teamScores[owner.team] || 0) + pts;
              room.teamKills[owner.team] = (room.teamKills[owner.team] || 0) + 1;
            }
            if (owner.isHuman) {
              owner.upgrades.upgradePoints = Math.min(15, owner.upgrades.upgradePoints + 1);
            }
          }
        }
        break;
      }
    }
    if (!hit) nextProj.push(proj);
  }
  room.projectiles = nextProj;
}

export function buildRoomListings(): RoomListing[] {
  const list: RoomListing[] = [];
  for (const room of rooms.values()) {
    const teamCounts: Record<TeamId, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const p of room.players.values()) {
      teamCounts[p.team] = (teamCounts[p.team] || 0) + 1;
    }
    list.push({
      roomCode: room.roomCode,
      hostUserId: room.hostUserId,
      hostCallsign: room.hostCallsign,
      arenaId: room.arenaId,
      modeId: room.modeId,
      status: room.status,
      playerCount: room.connectedUserIds.size,
      maxPlayers: room.maxPlayers,
      botCount: room.bots.size,
      normalizedDifficulty: room.normalizedDifficulty,
      teamCounts,
      createdAt: room.createdAt,
    });
  }
  return list;
}

export async function createAppServer(attachVite = false) {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, serverTime: Date.now() });
  });

  app.get('/api/firebase-config', (_req, res) => {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        return res.json({ configured: true, config: parsed });
      } catch {
        return res.json({ configured: false, config: null });
      }
    }
    return res.json({ configured: false, config: null });
  });

  app.get('/api/profile/:uid', (req, res) => {
    const uid = sanitizeId(req.params.uid);
    if (!uid) return res.status(400).json({ error: 'Invalid uid' });
    const existing = db.profiles[uid];
    if (!existing) {
      const fresh: PilotProfile = {
        userId: uid,
        callsign: `PILOT-${uid.slice(-4).toUpperCase()}`,
        level: 1,
        xp: 0,
        coins: 500,
        highScore: 0,
        totalKills: 0,
        totalMatches: 0,
        selectedAircraftId: 'GUNDAM_STRIKER',
        unlockedAircraftIds: [...ALL_AIRCRAFT],
        unlockedDifficulty: 'NORMAL',
        selectedDifficulty: 'NORMAL',
        preferredTeam: 1,
        updatedAt: new Date().toISOString(),
      };
      db.profiles[uid] = fresh;
      saveDb(db);
      return res.json(fresh);
    }
    return res.json(existing);
  });

  app.post('/api/profile', (req, res) => {
    const body = req.body || {};
    const uid = sanitizeId(body.userId);
    if (!uid) return res.status(400).json({ error: 'Invalid userId' });
    const prev = db.profiles[uid];
    const next: PilotProfile = {
      userId: uid,
      callsign: sanitizeCallsign(body.callsign || prev?.callsign),
      level: clamp(Number(body.level ?? prev?.level ?? 1), 1, 999),
      xp: Math.max(0, Number(body.xp ?? prev?.xp ?? 0)),
      coins: Math.max(0, Number(body.coins ?? prev?.coins ?? 500)),
      highScore: Math.max(prev?.highScore ?? 0, Number(body.highScore ?? 0)),
      totalKills: Math.max(prev?.totalKills ?? 0, Number(body.totalKills ?? 0)),
      totalMatches: Math.max(prev?.totalMatches ?? 0, Number(body.totalMatches ?? 0)),
      selectedAircraftId: isValidAircraft(body.selectedAircraftId)
        ? body.selectedAircraftId
        : prev?.selectedAircraftId || 'GUNDAM_STRIKER',
      unlockedAircraftIds: [...ALL_AIRCRAFT],
      unlockedDifficulty: isValidDifficulty(body.unlockedDifficulty)
        ? body.unlockedDifficulty
        : prev?.unlockedDifficulty || 'NORMAL',
      selectedDifficulty: isValidDifficulty(body.selectedDifficulty)
        ? body.selectedDifficulty
        : prev?.selectedDifficulty || 'NORMAL',
      preferredTeam: clamp(Number(body.preferredTeam ?? prev?.preferredTeam ?? 1), 0, 4) as TeamId,
      updatedAt: new Date().toISOString(),
    };
    db.profiles[uid] = next;
    saveDb(db);
    return res.json(next);
  });

  app.get('/api/leaderboard', (_req, res) => {
    const rows = Object.values(db.profiles)
      .sort((a, b) => b.highScore - a.highScore)
      .slice(0, 25);
    res.json(rows);
  });

  app.get('/api/matches/:uid', (req, res) => {
    const uid = sanitizeId(req.params.uid);
    const list = db.matches.filter((m) => m.userId === uid).slice(-20).reverse();
    res.json(list);
  });

  app.post('/api/matches', (req, res) => {
    const b = req.body || {};
    const uid = sanitizeId(b.userId);
    if (!uid) return res.status(400).json({ error: 'Invalid userId' });
    const record = {
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: uid,
      callsign: sanitizeCallsign(b.callsign),
      modeId: isValidMode(b.modeId) ? b.modeId : 'FREE_FOR_ALL',
      arenaId: isValidArena(b.arenaId) ? b.arenaId : 'MOUNTAIN_WARFARE',
      aircraftId: isValidAircraft(b.aircraftId) ? b.aircraftId : 'GUNDAM_STRIKER',
      team: clamp(Number(b.team ?? 0), 0, 4) as TeamId,
      score: Math.max(0, Math.round(Number(b.score || 0))),
      kills: Math.max(0, Math.round(Number(b.kills || 0))),
      deaths: Math.max(0, Math.round(Number(b.deaths || 0))),
      durationSeconds: Math.max(0, Math.round(Number(b.durationSeconds || 0))),
      victory: Boolean(b.victory),
      difficulty: isValidDifficulty(b.difficulty) ? b.difficulty : 'NORMAL',
      createdAt: new Date().toISOString(),
    };
    db.matches.push(record);
    if (db.matches.length > 500) db.matches.shift();

    const prof = db.profiles[uid];
    if (prof) {
      prof.highScore = Math.max(prof.highScore, record.score);
      prof.totalKills += record.kills;
      prof.totalMatches += 1;
      prof.xp += Math.round(record.score * 0.25 + record.kills * 35);
      prof.level = Math.max(1, 1 + Math.floor(prof.xp / 500));
      prof.updatedAt = new Date().toISOString();
    }
    saveDb(db);
    res.json(record);
  });

  app.get('/api/rooms', (_req, res) => {
    res.json(buildRoomListings());
  });

  app.post('/api/rooms', (req, res) => {
    const b = req.body || {};
    const room = createRoomState({
      roomCode: b.roomCode,
      hostUserId: sanitizeId(b.hostUserId || 'host_1'),
      hostCallsign: sanitizeCallsign(b.hostCallsign || 'HOST'),
      arenaId: b.arenaId,
      modeId: b.modeId,
      maxPlayers: b.maxPlayers,
      botCount: b.botCount,
      botConfig: b.botConfig,
      initialDifficulty: b.initialDifficulty,
    });
    res.json({
      roomCode: room.roomCode,
      arenaId: room.arenaId,
      modeId: room.modeId,
      normalizedDifficulty: room.normalizedDifficulty,
      botCount: room.bots.size,
    });
  });

  if (attachVite && process.env.NODE_ENV !== 'production') {
    const vite = await import('vite');
    const viteServer = await vite.createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else if (fs.existsSync(path.resolve(__dirname, 'dist'))) {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let activeRoom: ServerRoom | null = null;
    let activeUserId: string | null = null;

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }

      const type = String(msg.type || '');
      const nowMs = Date.now();

      if (type === 'join_room') {
        const roomCode = sanitizeId(msg.roomCode || 'ARENA1', 10).toUpperCase() || 'ARENA1';
        const userId = sanitizeId(msg.userId || `pilot_${Math.random().toString(36).slice(2, 8)}`);
        const callsign = sanitizeCallsign(msg.callsign);
        const aircraftId: AircraftId = isValidAircraft(msg.aircraftId) ? msg.aircraftId : 'GUNDAM_STRIKER';
        const preferredTeam = clamp(Number(msg.team ?? 1), 0, 4) as TeamId;
        const unlockedDifficulty: DifficultyTier = isValidDifficulty(msg.unlockedDifficulty)
          ? msg.unlockedDifficulty
          : 'NORMAL';
        const selectedDifficulty: DifficultyTier = isValidDifficulty(msg.selectedDifficulty)
          ? msg.selectedDifficulty
          : unlockedDifficulty;

        let room = rooms.get(roomCode);
        if (!room) {
          room = createRoomState({
            roomCode,
            hostUserId: userId,
            hostCallsign: callsign,
            arenaId: isValidArena(msg.arenaId) ? msg.arenaId : 'MOUNTAIN_WARFARE',
            modeId: isValidMode(msg.modeId) ? msg.modeId : 'TEAM_DEATHMATCH',
            maxPlayers: Number(msg.maxPlayers) || 12,
            botCount: msg.botCount !== undefined ? Number(msg.botCount) : 8,
            botConfig: msg.botConfig as Partial<BotRoomConfig> | undefined,
            initialDifficulty: selectedDifficulty,
          });
        }

        const joinRes = handleLateJoin(room, {
          userId,
          callsign,
          aircraftId,
          preferredTeam,
          unlockedDifficulty,
          selectedDifficulty,
        });

        if (!joinRes.ok || !joinRes.player) {
          ws.send(JSON.stringify({ type: 'join_rejected', reason: joinRes.reason || 'JOIN_FAILED' }));
          return;
        }

        activeRoom = room;
        activeUserId = userId;
        room.sockets.set(ws, userId);

        ws.send(
          JSON.stringify({
            type: 'room_joined',
            roomCode: room.roomCode,
            arenaId: room.arenaId,
            modeId: room.modeId,
            userId,
            hostUserId: room.hostUserId,
            normalizedDifficulty: room.normalizedDifficulty,
            obstacles: room.obstacles,
            friendlyFire: room.botConfig.friendlyFire,
            player: joinRes.player,
            evictedBotIds: joinRes.evictedBotIds,
            serverTime: nowMs,
          })
        );

        broadcast(room, {
          type: 'player_joined',
          userId,
          callsign: joinRes.player.callsign,
          team: joinRes.player.team,
          normalizedDifficulty: room.normalizedDifficulty,
          evictedBotCount: joinRes.evictedBotIds.length,
        });
        return;
      }

      if (!activeRoom || !activeUserId) return;
      const self = activeRoom.players.get(activeUserId);
      if (!self) return;

      if (type === 'player_input') {
        if (!self.alive) return;
        const eff = getEffectiveStats(self);
        self.x = clamp(Number(msg.x ?? self.x), 48, WORLD_WIDTH - 48);
        self.y = clamp(Number(msg.y ?? self.y), 48, WORLD_HEIGHT - 48);
        self.vx = clamp(Number(msg.vx ?? 0), -1800, 1800);
        self.vy = clamp(Number(msg.vy ?? 0), -1800, 1800);
        self.headingDeg = Number.isFinite(Number(msg.headingDeg)) ? Number(msg.headingDeg) : self.headingDeg;
        if (msg.boost) self.boostActiveUntil = nowMs + 220;

        if (msg.firePrimary) {
          const pType = eff.spec.primaryWeapon;
          const pSpec = WEAPON_CATALOG[pType];
          const rapidMult = self.rapidFireUntil > nowMs ? 0.52 : 1;
          if (nowMs - self.lastPrimaryFiredAt >= pSpec.cooldownMs * rapidMult) {
            self.lastPrimaryFiredAt = nowMs;
            const rad = (self.headingDeg * Math.PI) / 180;
            activeRoom.projectiles.push({
              id: `hp_${activeRoom.seq++}`,
              ownerId: self.id,
              ownerTeam: self.team,
              ownerIsHuman: true,
              ownerIsMbgBoss: false,
              weaponType: pType,
              x: self.x + Math.cos(rad) * 32,
              y: self.y + Math.sin(rad) * 32,
              vx: Math.cos(rad) * pSpec.projectileSpeed,
              vy: Math.sin(rad) * pSpec.projectileSpeed,
              damage: pSpec.baseDamage * eff.powerMult * (self.doubleDamageUntil > nowMs ? 2 : 1),
              radius: 7,
              isMissile: false,
              targetId: null,
              color: pSpec.color,
              spawnedAt: nowMs,
              expiresAt: nowMs + 1350,
            });
          }
        }

        if (msg.fireMissile) {
          // Authoritative 4,000 ms minimum missile cooldown check
          if (canFireMissile(self, nowMs)) {
            self.lastMissileFiredAt = nowMs;
            const mSpec = WEAPON_CATALOG[eff.spec.secondaryWeapon];
            const rad = (self.headingDeg * Math.PI) / 180;
            activeRoom.projectiles.push({
              id: `hm_${activeRoom.seq++}`,
              ownerId: self.id,
              ownerTeam: self.team,
              ownerIsHuman: true,
              ownerIsMbgBoss: false,
              weaponType: mSpec.id,
              x: self.x + Math.cos(rad) * 36,
              y: self.y + Math.sin(rad) * 36,
              vx: Math.cos(rad) * mSpec.projectileSpeed,
              vy: Math.sin(rad) * mSpec.projectileSpeed,
              damage: mSpec.baseDamage * eff.powerMult,
              radius: 12,
              isMissile: true,
              targetId: typeof msg.targetId === 'string' ? msg.targetId : null,
              color: mSpec.color,
              spawnedAt: nowMs,
              expiresAt: nowMs + 3600,
            });
          } else {
            ws.send(
              JSON.stringify({
                type: 'missile_cooldown_rejected',
                remainingMs: 4000 - (nowMs - self.lastMissileFiredAt),
              })
            );
          }
        }
      } else if (type === 'select_team') {
        const nextTeam = clamp(Number(msg.team ?? 0), 0, 4) as TeamId;
        self.team = nextTeam;
        broadcast(activeRoom, { type: 'team_updated', userId: self.id, team: nextTeam });
      } else if (type === 'upgrade_stat') {
        if (self.upgrades.upgradePoints <= 0) return;
        const stat = String(msg.stat || '');
        if (stat === 'POWER' && self.upgrades.powerLevel < MAX_UPGRADE_LEVEL) {
          self.upgrades.powerLevel += 1;
          self.upgrades.upgradePoints -= 1;
        } else if (stat === 'SPEED' && self.upgrades.speedLevel < MAX_UPGRADE_LEVEL) {
          self.upgrades.speedLevel += 1;
          self.upgrades.upgradePoints -= 1;
        } else if (stat === 'ARMOR' && self.upgrades.armorLevel < MAX_UPGRADE_LEVEL) {
          self.upgrades.armorLevel += 1;
          self.upgrades.upgradePoints -= 1;
          self.maxArmor = getEffectiveStats(self).maxArmor;
          self.armor = Math.min(self.maxArmor, self.armor + 22);
        }
        if (isFullUpgrade(self.upgrades)) {
          self.unlockedDifficulty = computeNextDifficultyAfterFullUpgrade(self.unlockedDifficulty, self.upgrades);
          recomputeRoomDifficulty(activeRoom);
        }
      } else if (type === 'pickup_request') {
        const itemId = String(msg.itemId || '');
        const idx = activeRoom.items.findIndex((i) => i.id === itemId);
        if (idx === -1) return;
        const item = activeRoom.items[idx];
        const allPlanes = [...activeRoom.players.values(), ...activeRoom.bots.values()];
        const res = validateAndApplyPickup(self, item, nowMs, activeRoom.roomEvents, allPlanes);
        if (!res.allowed) {
          ws.send(JSON.stringify({ type: 'pickup_rejected', reason: res.reason }));
        } else {
          activeRoom.items.splice(idx, 1);
          broadcast(activeRoom, {
            type: 'room_event',
            kind: res.eventKind,
            entityId: self.id,
            callsign: self.callsign,
            itemType: item.type,
            expiresAt: res.expiresAt,
          });
        }
      }
    });

    ws.on('close', () => {
      if (activeRoom && activeUserId) {
        activeRoom.sockets.delete(ws);
        handlePlayerDisconnect(activeRoom, activeUserId);
        broadcast(activeRoom, {
          type: 'player_left',
          userId: activeUserId,
          normalizedDifficulty: activeRoom.normalizedDifficulty,
        });
      }
    });
  });

  // 20Hz authoritative simulation & broadcast loop
  const loop = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (room.sockets.size > 0) {
        tickServerRoom(room, 0.05, now);
        broadcast(room, {
          type: 'room_snapshot',
          serverTime: now,
          roomCode: room.roomCode,
          normalizedDifficulty: room.normalizedDifficulty,
          roomEvents: room.roomEvents,
          teamScores: room.teamScores,
          teamKills: room.teamKills,
          players: Array.from(room.players.values()),
          bots: Array.from(room.bots.values()),
          projectiles: room.projectiles,
          items: room.items,
        });
      } else if (now - room.createdAt > 15 * 60_000 && room.connectedUserIds.size === 0) {
        rooms.delete(code);
      }
    }
  }, 50);
  loop.unref();

  server.on('close', () => {
    clearInterval(loop);
    wss.close();
  });

  return { app, server, wss, rooms };
}

if (!process.env.VITEST && process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  createAppServer(true).then(({ server }) => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`SKYSHIFT ARENA IV Server listening on http://0.0.0.0:${PORT}`);
    });
  });
}
