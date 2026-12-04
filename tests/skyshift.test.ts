import { describe, expect, it, afterAll } from 'vitest';
import { WebSocket } from 'ws';
import { createAppServer, createRoomState, handleLateJoin, handlePlayerDisconnect } from '../server.ts';
import { computeBotCommand, resolvePlayerCommand } from '../src/game/autoBrain.ts';
import { createPlaneEntity } from '../src/game/localSimulation.ts';
import { generateArenaTerrain } from '../src/game/terrainGenerator.ts';
import {
  applyDamageWithArmor,
  applyDynamicBotReduction,
  canFireMissile,
  computeNextDifficultyAfterFullUpgrade,
  computeRegenTick,
  findSafeSpawn,
  isValidTarget,
  normalizeRoomDifficulty,
  tickTimedEvents,
  validateAndApplyPickup,
} from '../src/shared/rulesEngine.ts';
import {
  ARENA_CATALOG,
  AutoControlSettings,
  DIVINE_DURATION_MS,
  EVIL_DURATION_MS,
  FlightCommand,
  ItemDropEntity,
  MBG_TRAY_DURATION_MS,
  MISSILE_COOLDOWN_MS,
  RoomEventState,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../src/shared/types.ts';

function emptyEvents(): RoomEventState {
  return {
    activeEvilBossId: null,
    evilExpiresAt: 0,
    activeMbgBossId: null,
    mbgBossExpiresAt: 0,
    activeDivineIds: {},
  };
}

describe('SKYSHIFT ARENA IV — Core Terrain, Rules & Combat Acceptance Suite', () => {
  it('generates non-flat procedural heightmaps with distinct signatures for all 10 arenas', () => {
    expect(ARENA_CATALOG.length).toBe(10);
    const signatures = new Set<string>();

    for (const arena of ARENA_CATALOG) {
      const bundle = generateArenaTerrain(arena.id, 'LOW', 4219);
      let min = 1;
      let max = 0;
      let sum = 0;
      for (let i = 0; i < bundle.heights.length; i++) {
        const h = bundle.heights[i];
        if (h < min) min = h;
        if (h > max) max = h;
        sum += h;
      }
      const mean = sum / bundle.heights.length;
      expect(max - min).toBeGreaterThan(0.35);
      signatures.add(`${mean.toFixed(3)}_${bundle.obstacles.length}_${bundle.weather.kind}`);
    }

    expect(signatures.size).toBe(10);
  });

  it('implements separate Health & Armor regeneration and interrupts on damage', () => {
    const p = createPlaneEntity({
      id: 'h1',
      callsign: 'Pilot',
      aircraftId: 'GUNDAM_STRIKER',
      isHuman: true,
      team: 1,
      x: 1000,
      y: 1000,
    });
    const t0 = 100_000;
    const dmgRes = applyDamageWithArmor(p, 60, t0);
    expect(dmgRes.armorDamage).toBeGreaterThan(0);
    expect(dmgRes.hpDamage).toBeGreaterThan(0);
    expect(p.armor).toBeLessThan(p.maxArmor);
    expect(p.hp).toBeLessThan(p.maxHp);

    // At +3.5s: Armor regenerates, HP does NOT yet (requires 5s)
    const armorBefore = p.armor;
    const hpBefore = p.hp;
    computeRegenTick(p, t0 + 3500, 1.0);
    expect(p.isRegeneratingArmor).toBe(true);
    expect(p.armor).toBeGreaterThan(armorBefore);
    expect(p.isRegeneratingHp).toBe(false);
    expect(p.hp).toBe(hpBefore);

    // At +5.5s: Both Armor & HP regenerate, capped at max
    computeRegenTick(p, t0 + 5500, 1.0);
    expect(p.isRegeneratingHp).toBe(true);
    expect(p.hp).toBeGreaterThan(hpBefore);
    expect(p.hp).toBeLessThanOrEqual(p.maxHp);
    expect(p.armor).toBeLessThanOrEqual(p.maxArmor);
  });

  it('enforces mandatory >= 4,000 ms missile cooldown including Auto Shoot', () => {
    const p = createPlaneEntity({
      id: 'h1',
      callsign: 'Pilot',
      aircraftId: 'GUNDAM_STRIKER',
      isHuman: true,
      team: 1,
      x: 500,
      y: 500,
    });
    const enemy = createPlaneEntity({
      id: 'b1',
      callsign: 'Bot-1',
      aircraftId: 'ROMULAN_NIGHTMARE',
      isHuman: false,
      team: 2,
      x: 800,
      y: 500,
    });
    const t0 = 50_000;
    expect(canFireMissile(p, t0)).toBe(true);
    p.lastMissileFiredAt = t0;

    // 2 seconds later: still blocked
    expect(canFireMissile(p, t0 + 2000)).toBe(false);
    const manual: FlightCommand = {
      moveX: 0,
      moveY: 0,
      aimX: 1,
      aimY: 0,
      hasAimInput: true,
      firePrimary: false,
      fireMissile: true,
      triggerBoost: false,
      triggerShield: false,
      triggerSpecial: false,
      triggerTransform: false,
    };
    const auto: AutoControlSettings = {
      autoAim: true,
      aimAssistPercent: 100,
      autoEvade: false,
      autoHunt: false,
      autoShoot: true,
      shootIntensityPercent: 100,
    };
    const cmdBlocked = resolvePlayerCommand(p, manual, auto, [p, enemy], [], [], emptyEvents(), t0 + 3999);
    expect(cmdBlocked.fireMissile).toBe(false);

    // At 4,000 ms: allowed again
    expect(canFireMissile(p, t0 + MISSILE_COOLDOWN_MS)).toBe(true);
    const cmdReady = resolvePlayerCommand(p, manual, auto, [p, enemy], [], [], emptyEvents(), t0 + MISSILE_COOLDOWN_MS);
    expect(cmdReady.fireMissile).toBe(true);
  });

  it('restricts DIVINE DROP (3,000ms) and EVIL DROP (3,000ms) exclusively to humans', () => {
    const human = createPlaneEntity({ id: 'h1', callsign: 'Human', aircraftId: 'GUNDAM_STRIKER', isHuman: true, team: 1, x: 500, y: 500 });
    const bot = createPlaneEntity({ id: 'bot_1', callsign: 'Bot', aircraftId: 'ICE_PHANTOM', isHuman: false, team: 2, x: 520, y: 500 });
    const events = emptyEvents();
    const t0 = 20_000;

    const divineItem: ItemDropEntity = {
      id: 'i1',
      type: 'DIVINE_DROP',
      category: 'DIVINE',
      label: 'Divine',
      x: 500,
      y: 500,
      vx: 0,
      vy: 0,
      radius: 22,
      spawnedAt: t0,
      expiresAt: t0 + 10000,
    };
    expect(validateAndApplyPickup(bot, divineItem, t0, events, [human, bot]).allowed).toBe(false);
    const divRes = validateAndApplyPickup(human, divineItem, t0, events, [human, bot]);
    expect(divRes.allowed).toBe(true);
    expect(divRes.expiresAt).toBe(t0 + DIVINE_DURATION_MS);

    const evilItem: ItemDropEntity = { ...divineItem, id: 'i2', type: 'EVIL_DROP', category: 'EVIL' };
    expect(validateAndApplyPickup(bot, evilItem, t0, events, [human, bot]).allowed).toBe(false);
    const evilRes = validateAndApplyPickup(human, evilItem, t0, events, [human, bot]);
    expect(evilRes.allowed).toBe(true);
    expect(evilRes.expiresAt).toBe(t0 + EVIL_DURATION_MS);
    expect(human.isEvilBoss).toBe(true);

    const ended = tickTimedEvents([human, bot], events, t0 + 3000);
    expect(ended.some((e) => e.kind === 'DIVINE_ENDED')).toBe(true);
    expect(ended.some((e) => e.kind === 'EVIL_ENDED')).toBe(true);
    expect(human.isEvilBoss).toBe(false);
  });

  it('enforces MBG TRAY Bot-Only, 4,000ms Random Boss, Bot-vs-Boss war, and zero harm to humans', () => {
    const human = createPlaneEntity({ id: 'h1', callsign: 'Human', aircraftId: 'GUNDAM_STRIKER', isHuman: true, team: 1, x: 900, y: 900 });
    const bot1 = createPlaneEntity({ id: 'bot_1', callsign: 'Viper-1', aircraftId: 'PINK_CAT', isHuman: false, team: 1, x: 500, y: 500 });
    const bot2 = createPlaneEntity({ id: 'bot_2', callsign: 'Viper-2', aircraftId: 'SKY_PIRATE', isHuman: false, team: 1, x: 700, y: 500 });
    const events = emptyEvents();
    const t0 = 30_000;

    const mbgItem: ItemDropEntity = {
      id: 'mbg_1',
      type: 'MBG_TRAY',
      category: 'MBG_TRAY',
      label: 'Nampan MBG',
      x: 500,
      y: 500,
      vx: 0,
      vy: 0,
      radius: 28,
      spawnedAt: t0,
      expiresAt: t0 + 20000,
    };

    // Human cannot pick up MBG Tray
    const humanTry = validateAndApplyPickup(human, mbgItem, t0, events, [human, bot1, bot2]);
    expect(humanTry.allowed).toBe(false);
    expect(humanTry.reason).toBe('HUMAN_CANNOT_TAKE_MBG_TRAY');

    // Bot 1 picks up MBG Tray -> Random Boss for exact 4,000ms
    const botTry = validateAndApplyPickup(bot1, mbgItem, t0, events, [human, bot1, bot2]);
    expect(botTry.allowed).toBe(true);
    expect(botTry.eventKind).toBe('MBG_BOSS_STARTED');
    expect(botTry.expiresAt).toBe(t0 + MBG_TRAY_DURATION_MS);
    expect(bot1.isMbgBotBoss).toBe(true);

    // Targeting rules:
    // 1. MBG Boss (bot1) CANNOT target human, MUST target bot2 (even same team!)
    expect(isValidTarget(bot1, human, events, false)).toBe(false);
    expect(isValidTarget(bot1, bot2, events, false)).toBe(true);

    // 2. Other bot (bot2, even on same team 1!) MUST target MBG Boss (bot1)
    expect(isValidTarget(bot2, bot1, events, false)).toBe(true);
    expect(isValidTarget(bot2, human, events, false)).toBe(false);

    // 3. MBG Boss deals ZERO damage to human
    const hpBefore = human.hp;
    const dmg = applyDamageWithArmor(human, 999, t0 + 500, bot1);
    expect(dmg.blockedReason).toBe('MBG_BOSS_CANNOT_HARM_HUMAN');
    expect(human.hp).toBe(hpBefore);

    // 4. Bot AI for MBG Boss never targets human
    const bossCmd = computeBotCommand(bot1, [human, bot1, bot2], [], [], [], events, 'NIGHTMARE', t0 + 500);
    expect(bossCmd.aimX).toBeGreaterThan(0.7); // aiming east toward bot2, not SE toward human

    // 5. After 4,000ms event ends cleanly
    const ended = tickTimedEvents([human, bot1, bot2], events, t0 + MBG_TRAY_DURATION_MS);
    expect(ended.some((e) => e.kind === 'MBG_BOSS_ENDED')).toBe(true);
    expect(bot1.isMbgBotBoss).toBe(false);
    expect(events.activeMbgBossId).toBeNull();
  });

  it('retreats at critical HP and waits for both health and armor before re-engaging', () => {
    const pilot = createPlaneEntity({ id: 'pilot', callsign: 'Pilot', aircraftId: 'GUNDAM_STRIKER', isHuman: true, team: 1, x: 1200, y: 1200 });
    const enemy = createPlaneEntity({ id: 'enemy', callsign: 'Enemy', aircraftId: 'PINK_CAT', isHuman: false, team: 2, x: 1600, y: 1200 });
    const manual: FlightCommand = {
      moveX: 1, moveY: 0, aimX: 1, aimY: 0, hasAimInput: true,
      firePrimary: true, fireMissile: true, triggerBoost: false,
      triggerShield: false, triggerSpecial: true, triggerTransform: false,
    };
    const auto: AutoControlSettings = {
      autoEvade: true, autoHunt: true, autoAim: false, autoShoot: false,
      aimAssistPercent: 0, shootIntensityPercent: 0,
    };
    const command = (settings = auto, planes = [pilot, enemy]) =>
      resolvePlayerCommand(pilot, manual, settings, planes, [], [], emptyEvents(), 100_000);

    pilot.hp = pilot.maxHp * 0.28;
    pilot.armor = 0;
    expect(command()).toMatchObject({
      isRecovering: true, firePrimary: false, fireMissile: false, triggerSpecial: false, triggerBoost: true,
    });
    expect(command().moveX).toBeLessThan(-0.5);
    const blocked = resolvePlayerCommand(pilot, manual, auto, [pilot, enemy], [], [
      { id: 'ridge', x: 990, y: 1200, radius: 95, height: 1, kind: 'PEAK' },
    ], emptyEvents(), 100_000);
    expect(blocked.isRecovering).toBe(true);
    expect(Math.abs(blocked.moveY)).toBeGreaterThan(0.5);
    expect(command(auto, [pilot])).toMatchObject({ moveX: 0, moveY: 0, triggerBoost: false });

    pilot.hp = pilot.maxHp * 0.7;
    expect(command().isRecovering).toBe(true);
    pilot.armor = pilot.maxArmor * 0.5;
    expect(command().isRecovering).toBeUndefined();
    expect(command().firePrimary).toBe(true);

    pilot.hp = pilot.maxHp * 0.2;
    expect(command().isRecovering).toBe(true);
    expect(command({ ...auto, autoEvade: false, autoHunt: false })).toMatchObject({ moveX: 1, firePrimary: true });
    pilot.hp = pilot.maxHp * 0.4;
    expect(command().isRecovering).toBeUndefined();
  });

  it('collects reachable drops in Auto and limits critical recovery to safe repair items', () => {
    const now = 100_000;
    const pilot = createPlaneEntity({ id: 'pilot', callsign: 'Pilot', aircraftId: 'GUNDAM_STRIKER', isHuman: true, team: 1, x: 1200, y: 1200 });
    const enemy = createPlaneEntity({ id: 'enemy', callsign: 'Enemy', aircraftId: 'PINK_CAT', isHuman: false, team: 2, x: 1600, y: 1200 });
    const manual: FlightCommand = {
      moveX: 0, moveY: 0, aimX: 0, aimY: 0, hasAimInput: false,
      firePrimary: false, fireMissile: false, triggerBoost: false,
      triggerShield: false, triggerSpecial: false, triggerTransform: false,
    };
    const auto: AutoControlSettings = {
      autoEvade: true, autoHunt: true, autoAim: false, autoShoot: false,
      aimAssistPercent: 0, shootIntensityPercent: 0,
    };
    const drop: ItemDropEntity = {
      id: 'speed', type: 'SPEED_BOOST', category: 'REGULAR', label: 'Speed boost',
      x: 1000, y: 1200, vx: 0, vy: 0, radius: 16, spawnedAt: now, expiresAt: now + 5000,
    };
    const command = (items: ItemDropEntity[], settings = auto, planes = [pilot]) =>
      resolvePlayerCommand(pilot, manual, settings, planes, [], [], emptyEvents(), now, false, items);

    expect(command([drop])).toMatchObject({ isCollecting: true, moveX: -1, moveY: 0 });
    expect(command([drop], { ...auto, autoEvade: false, autoHunt: false }).isCollecting).toBeUndefined();
    expect(command([{ ...drop, type: 'MBG_TRAY' }, { ...drop, expiresAt: now + 10 }]).isCollecting).toBe(false);

    pilot.hp = pilot.maxHp * 0.20;
    const repair: ItemDropEntity = { ...drop, id: 'repair', type: 'HEALTH_REPAIR', y: 1400, x: 1200 };
    expect(command([drop, repair])).toMatchObject({ isCollecting: true, isRecovering: true, moveX: 0, moveY: 1 });
    expect(command([{ ...repair, x: 1500, y: 1200 }], auto, [pilot, enemy])).toMatchObject({
      isCollecting: false, isRecovering: true, firePrimary: false,
    });
  });

  it('verifies Auto Roam is absent and Auto Evade disables all attacks', () => {
    const auto: AutoControlSettings = {
      autoAim: true,
      aimAssistPercent: 90,
      autoEvade: true,
      autoHunt: false,
      autoShoot: true,
      shootIntensityPercent: 100,
    };
    expect('autoRoam' in auto).toBe(false);

    const p = createPlaneEntity({ id: 'h1', callsign: 'Pilot', aircraftId: 'GUNDAM_STRIKER', isHuman: true, team: 1, x: 500, y: 500 });
    const enemy = createPlaneEntity({ id: 'e1', callsign: 'Enemy', aircraftId: 'PINK_CAT', isHuman: false, team: 2, x: 650, y: 500 });
    const manual: FlightCommand = {
      moveX: 0,
      moveY: 0,
      aimX: 1,
      aimY: 0,
      hasAimInput: true,
      firePrimary: true,
      fireMissile: true,
      triggerBoost: false,
      triggerShield: false,
      triggerSpecial: true,
      triggerTransform: false,
    };
    const resolved = resolvePlayerCommand(p, manual, auto, [p, enemy], [], [], emptyEvents(), 100_000);
    expect(resolved.firePrimary).toBe(false);
    expect(resolved.fireMissile).toBe(false);
    expect(resolved.triggerSpecial).toBe(false);
  });

  it('unlocks sequential difficulty tiers on Full Upgrade and normalizes multiplayer difficulty to lowest player', () => {
    let tier = computeNextDifficultyAfterFullUpgrade('NORMAL', { powerLevel: 5, speedLevel: 5, armorLevel: 4, upgradePoints: 0 });
    expect(tier).toBe('NORMAL');

    tier = computeNextDifficultyAfterFullUpgrade('NORMAL', { powerLevel: 5, speedLevel: 5, armorLevel: 5, upgradePoints: 0 });
    expect(tier).toBe('HARD');
    tier = computeNextDifficultyAfterFullUpgrade(tier, { powerLevel: 5, speedLevel: 5, armorLevel: 5, upgradePoints: 0 });
    expect(tier).toBe('VERY_HARD');
    tier = computeNextDifficultyAfterFullUpgrade(tier, { powerLevel: 5, speedLevel: 5, armorLevel: 5, upgradePoints: 0 });
    expect(tier).toBe('HELL');
    tier = computeNextDifficultyAfterFullUpgrade(tier, { powerLevel: 5, speedLevel: 5, armorLevel: 5, upgradePoints: 0 });
    expect(tier).toBe('NIGHTMARE');

    // Multiplayer Difficulty Normalization: Normal + Hard + Hell + Nightmare -> NORMAL
    const normalized = normalizeRoomDifficulty([
      { unlockedDifficulty: 'NORMAL' },
      { unlockedDifficulty: 'HARD' },
      { unlockedDifficulty: 'HELL' },
      { unlockedDifficulty: 'NIGHTMARE' },
    ]);
    expect(normalized).toBe('NORMAL');
  });

  it('performs dynamic random bot reduction on late join while protecting active MBG Bot Boss', () => {
    const bots = Array.from({ length: 10 }, (_, i) =>
      createPlaneEntity({
        id: `bot_${i + 1}`,
        callsign: `Bot-${i + 1}`,
        aircraftId: 'ICE_PHANTOM',
        isHuman: false,
        team: 2,
        x: 400 + i * 100,
        y: 400,
      })
    );
    bots[3].isMbgBotBoss = true; // Active MBG Boss must NEVER be evicted

    const res = applyDynamicBotReduction(bots, 4, {
      minBots: 2,
      maxBots: 10,
      botsPerPlayer: 2,
      dynamicBotReduction: true,
      autoBalance: true,
      friendlyFire: false,
    });

    expect(res.evictedBotIds.length).toBe(3);
    expect(res.remainingBots.some((b) => b.id === 'bot_4' && b.isMbgBotBoss)).toBe(true);

    const safe = findSafeSpawn(WORLD_WIDTH, WORLD_HEIGHT, bots, []);
    expect(safe.x).toBeGreaterThan(200);
    expect(safe.y).toBeGreaterThan(200);
  });
});

describe('SKYSHIFT ARENA IV — Real WebSocket Multiplayer Integration', () => {
  let httpServer: import('node:http').Server | null = null;
  let port = 0;

  afterAll(async () => {
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
    }
  });

  it('supports room creation, late join to active match, random bot reduction, difficulty normalization, and reconnect', async () => {
    const built = await createAppServer(false);
    httpServer = built.server;
    await new Promise<void>((resolve) => {
      httpServer!.listen(0, '127.0.0.1', () => {
        const addr = httpServer!.address();
        port = typeof addr === 'object' && addr ? addr.port : 3099;
        resolve();
      });
    });

    // Host creates an active room with NIGHTMARE difficulty and 8 bots
    const room = createRoomState({
      roomCode: 'TEST99',
      hostUserId: 'host_nightmare',
      hostCallsign: 'NightmareHost',
      arenaId: 'URBAN_COMBAT',
      modeId: 'TEAM_DEATHMATCH',
      botCount: 8,
      initialDifficulty: 'NIGHTMARE',
      botConfig: { minBots: 2, maxBots: 8, botsPerPlayer: 2, dynamicBotReduction: true, autoBalance: true, friendlyFire: false },
    });
    expect(room.bots.size).toBe(8);

    const connectClient = (userId: string, callsign: string, diff: string) =>
      new Promise<{ ws: WebSocket; joined: Record<string, unknown> }>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
        ws.on('error', reject);
        ws.on('open', () => {
          ws.send(
            JSON.stringify({
              type: 'join_room',
              roomCode: 'TEST99',
              userId,
              callsign,
              aircraftId: 'GUNDAM_STRIKER',
              team: 1,
              unlockedDifficulty: diff,
              selectedDifficulty: diff,
            })
          );
        });
        ws.on('message', (data) => {
          const msg = JSON.parse(data.toString('utf8'));
          if (msg.type === 'room_joined') {
            resolve({ ws, joined: msg });
          }
        });
      });

    const c1 = await connectClient('host_nightmare', 'NightmareHost', 'NIGHTMARE');
    expect(c1.joined.normalizedDifficulty).toBe('NIGHTMARE');

    // Late join by a NORMAL player into the ACTIVE match
    const c2 = await connectClient('late_normal', 'NormalLateJoiner', 'NORMAL');
    expect(c2.joined.normalizedDifficulty).toBe('NORMAL');
    expect((c2.joined.evictedBotIds as string[]).length).toBeGreaterThanOrEqual(1);

    // Verify room difficulty recalculates back to NIGHTMARE if NORMAL player leaves
    c2.ws.close();
    await new Promise((r) => setTimeout(r, 80));
    expect(room.normalizedDifficulty).toBe('NIGHTMARE');

    // Verify reconnect restores host state
    c1.ws.close();
    await new Promise((r) => setTimeout(r, 60));
    const c1Reconnect = await connectClient('host_nightmare', 'NightmareHost', 'NIGHTMARE');
    expect(c1Reconnect.joined.roomCode).toBe('TEST99');
    c1Reconnect.ws.close();
  });
});
