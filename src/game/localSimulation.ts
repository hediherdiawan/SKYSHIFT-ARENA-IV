import {
  applyDamageWithArmor,
  canFireMissile,
  clamp,
  computeNextDifficultyAfterFullUpgrade,
  computeRegenTick,
  findSafeSpawn,
  getEffectiveStats,
  isFullUpgrade,
  isValidTarget,
  selectBalancedTeam,
  tickTimedEvents,
  validateAndApplyPickup,
} from '../shared/rulesEngine.ts';
import {
  AIRCRAFT_CATALOG,
  AircraftId,
  ArenaId,
  AutoControlSettings,
  DIFFICULTY_CONFIGS,
  DifficultyTier,
  FlightCommand,
  GAME_MODE_CATALOG,
  GameModeId,
  ItemCategory,
  ItemDropEntity,
  ItemType,
  MAX_UPGRADE_LEVEL,
  ObstacleEntity,
  PlaneEntity,
  ProjectileEntity,
  RoomEventState,
  TeamId,
  UpgradeState,
  WEAPON_CATALOG,
  WeaponType,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../shared/types.ts';
import { ParticlePool } from './arenaRenderer.ts';
import { AudioDirector } from './audioDirector.ts';
import { computeBotCommand, resolvePlayerCommand } from './autoBrain.ts';
import { TerrainBundle, stampDestructibleCrater } from './terrainGenerator.ts';

export interface HudBanner {
  id: number;
  title: string;
  subtitle: string;
  tone: 'DIVINE' | 'EVIL' | 'MBG' | 'JOIN' | 'UNLOCK' | 'INFO';
  expiresAt: number;
}

export interface SimulationConfig {
  arenaId: ArenaId;
  modeId: GameModeId;
  aircraftId: AircraftId;
  callsign: string;
  team: TeamId;
  difficulty: DifficultyTier;
  botCount: number;
  friendlyFire: boolean;
}

const ALL_AIRCRAFT_IDS: AircraftId[] = [
  'GUNDAM_STRIKER',
  'ICE_PHANTOM',
  'MBG_FLYING_CAFETERIA',
  'PINK_CAT',
  'ROMULAN_NIGHTMARE',
  'SKY_PIRATE',
];

const REGULAR_POOL: Array<{ type: ItemType; label: string }> = [
  { type: 'HEALTH_REPAIR', label: 'Health Repair' },
  { type: 'ARMOR_REPAIR', label: 'Armor Repair' },
  { type: 'FULL_REPAIR', label: 'Full Repair' },
  { type: 'REGENERATION_BOOST', label: 'Regen Boost' },
  { type: 'ENERGY_SHIELD', label: 'Energy Shield' },
  { type: 'SPEED_BOOST', label: 'Speed Boost' },
  { type: 'DOUBLE_DAMAGE', label: 'Double Damage' },
  { type: 'TRIPLE_SHOT', label: 'Triple Shot' },
  { type: 'RAPID_FIRE', label: 'Rapid Fire' },
  { type: 'MISSILE_REFILL', label: 'Missile Refill' },
  { type: 'ARMOR_UPGRADE', label: 'Armor Upgrade' },
  { type: 'DRONE_COMPANION', label: 'Drone Companion' },
];

const RARE_POOL: Array<{ type: ItemType; label: string }> = [
  { type: 'NUCLEAR_MISSILE', label: 'Nuclear Missile' },
  { type: 'MEGA_LASER', label: 'Mega Laser' },
  { type: 'BLACK_HOLE', label: 'Black Hole' },
  { type: 'TIME_FREEZE', label: 'Time Freeze' },
  { type: 'LIGHTNING_STORM', label: 'Lightning Storm' },
  { type: 'METEOR_SHOWER', label: 'Meteor Shower' },
  { type: 'PHANTOM_CLONE', label: 'Phantom Clone' },
  { type: 'GRAVITY_BOMB', label: 'Gravity Bomb' },
];

const ANOMALY_POOL: Array<{ type: ItemType; label: string }> = [
  { type: 'TRANSFORM_MBG', label: 'MBG Mode' },
  { type: 'TRANSFORM_BOAT', label: 'Boat Mode' },
  { type: 'TRANSFORM_UFO', label: 'UFO Mode' },
  { type: 'TRANSFORM_FLYING_FISH', label: 'Flying Fish' },
  { type: 'TRANSFORM_CAT', label: 'Cat Mode' },
  { type: 'TRANSFORM_GIANT', label: 'Giant Mode' },
  { type: 'TRANSFORM_MINI', label: 'Mini Mode' },
  { type: 'TRANSFORM_RUBBER', label: 'Rubber Plane' },
  { type: 'TRANSFORM_CHAOS', label: 'Chaos Mode' },
];

export function createPlaneEntity(params: {
  id: string;
  callsign: string;
  aircraftId: AircraftId;
  isHuman: boolean;
  team: TeamId;
  x: number;
  y: number;
  unlockedDifficulty?: DifficultyTier;
}): PlaneEntity {
  const spec = AIRCRAFT_CATALOG[params.aircraftId];
  const upgrades: UpgradeState = { powerLevel: 0, speedLevel: 0, armorLevel: 0, upgradePoints: params.isHuman ? 2 : 0 };
  const entity: PlaneEntity = {
    id: params.id,
    callsign: params.callsign,
    aircraftId: params.aircraftId,
    isHuman: params.isHuman,
    team: params.team,
    x: params.x,
    y: params.y,
    vx: 0,
    vy: 0,
    headingDeg: 0,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    armor: spec.maxArmor,
    maxArmor: spec.maxArmor,
    energy: 100,
    maxEnergy: 100,
    baseSpeed: spec.baseSpeed,
    upgrades,
    unlockedDifficulty: params.unlockedDifficulty || 'NORMAL',
    selectedDifficulty: params.unlockedDifficulty || 'NORMAL',
    score: 0,
    kills: 0,
    assists: 0,
    deaths: 0,
    killStreak: 0,
    alive: true,
    respawnAt: 0,
    lastDamageAt: 0,
    isRegeneratingHp: false,
    isRegeneratingArmor: false,
    damageStage: 'HEALTHY',
    lastPrimaryFiredAt: 0,
    lastMissileFiredAt: -10000,
    lastSpecialFiredAt: -10000,
    shieldActiveUntil: 0,
    boostActiveUntil: 0,
    doubleDamageUntil: 0,
    tripleShotUntil: 0,
    rapidFireUntil: 0,
    speedBoostUntil: 0,
    regenBoostUntil: 0,
    droneUntil: 0,
    timeFreezeUntil: 0,
    transformForm: 'NONE',
    transformUntil: 0,
    divineUntil: 0,
    evilBossUntil: 0,
    mbgBossUntil: 0,
    isMbgBotBoss: false,
    isEvilBoss: false,
    savedPreBossHp: spec.maxHp,
    savedPreBossArmor: spec.maxArmor,
    lastDamagedBy: null,
  };
  return entity;
}

export class LocalBattleSimulation {
  lastHumanResolvedCommand: FlightCommand | null = null;
  planes: PlaneEntity[] = [];
  projectiles: ProjectileEntity[] = [];
  items: ItemDropEntity[] = [];
  banners: HudBanner[] = [];
  particles = new ParticlePool(600);
  roomEvents: RoomEventState = {
    activeEvilBossId: null,
    evilExpiresAt: 0,
    activeMbgBossId: null,
    mbgBossExpiresAt: 0,
    activeDivineIds: {},
  };
  teamScores: Record<TeamId, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
  teamKills: Record<TeamId, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
  waveNumber = 1;
  matchStartedAt = Date.now();
  private lastItemSpawnAt = Date.now();
  private lastMbgCheckAt = Date.now();
  private lastSurvivalXpAt = Date.now();
  private seq = 1;
  private bannerSeq = 1;
  private lastMagnetSfxAt = 0;

  constructor(
    public config: SimulationConfig,
    private terrain: TerrainBundle,
    private audio: AudioDirector,
    readonly humanId = 'human_local'
  ) {
    this.reset(config, terrain);
  }

  reset(config: SimulationConfig, terrain: TerrainBundle): void {
    this.config = config;
    this.terrain = terrain;
    this.planes = [];
    this.projectiles = [];
    this.items = [];
    this.banners = [];
    this.roomEvents = {
      activeEvilBossId: null,
      evilExpiresAt: 0,
      activeMbgBossId: null,
      mbgBossExpiresAt: 0,
      activeDivineIds: {},
    };
    this.teamScores = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    this.teamKills = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    this.waveNumber = 1;
    this.matchStartedAt = Date.now();
    this.lastItemSpawnAt = Date.now();
    this.lastMbgCheckAt = Date.now();
    this.lastSurvivalXpAt = Date.now();

    const modeSpec = GAME_MODE_CATALOG[config.modeId];
    const humanTeam: TeamId = modeSpec.isTeamBased ? (config.team === 0 ? 1 : config.team) : 0;

    const human = createPlaneEntity({
      id: this.humanId,
      callsign: config.callsign || 'PILOT-01',
      aircraftId: config.aircraftId,
      isHuman: true,
      team: humanTeam,
      x: WORLD_WIDTH * 0.5,
      y: WORLD_HEIGHT * 0.5,
      unlockedDifficulty: config.difficulty,
    });
    this.planes.push(human);

    for (let i = 0; i < config.botCount; i++) {
      this.spawnBot(i, terrain.obstacles);
    }

    // Seed one standard item; MBG Tray is intentionally a rare special drop.
    this.spawnRandomItem(Date.now());
  }

  private spawnBot(idx: number, obstacles: ObstacleEntity[]): void {
    const modeSpec = GAME_MODE_CATALOG[this.config.modeId];
    const aircraftId = ALL_AIRCRAFT_IDS[idx % ALL_AIRCRAFT_IDS.length];
    const botTeam: TeamId = modeSpec.isTeamBased
      ? selectBalancedTeam(this.planes, undefined, true, [1, 2, 3, 4])
      : 0;
    const pos = findSafeSpawn(WORLD_WIDTH, WORLD_HEIGHT, this.planes, obstacles);
    const bot = createPlaneEntity({
      id: `bot_${idx + 1}`,
      callsign: `Viper-${idx + 1}`,
      aircraftId,
      isHuman: false,
      team: botTeam,
      x: pos.x,
      y: pos.y,
    });
    this.planes.push(bot);
  }

  getHuman(): PlaneEntity {
    return this.planes.find((p) => p.id === this.humanId) || this.planes[0];
  }

  pushBanner(title: string, subtitle: string, tone: HudBanner['tone'], durationMs = 3400): void {
    const now = Date.now();
    this.banners = this.banners.filter((b) => b.expiresAt > now).slice(-2);
    this.banners.push({
      id: this.bannerSeq++,
      title,
      subtitle,
      tone,
      expiresAt: now + durationMs,
    });
  }

  applyUpgrade(stat: 'POWER' | 'SPEED' | 'ARMOR'): { upgraded: boolean; unlockedNext?: DifficultyTier } {
    const human = this.getHuman();
    if (!human || human.upgrades.upgradePoints <= 0) return { upgraded: false };

    if (stat === 'POWER' && human.upgrades.powerLevel < MAX_UPGRADE_LEVEL) {
      human.upgrades.powerLevel += 1;
      human.upgrades.upgradePoints -= 1;
    } else if (stat === 'SPEED' && human.upgrades.speedLevel < MAX_UPGRADE_LEVEL) {
      human.upgrades.speedLevel += 1;
      human.upgrades.upgradePoints -= 1;
    } else if (stat === 'ARMOR' && human.upgrades.armorLevel < MAX_UPGRADE_LEVEL) {
      human.upgrades.armorLevel += 1;
      human.upgrades.upgradePoints -= 1;
      const eff = getEffectiveStats(human);
      human.maxArmor = eff.maxArmor;
      human.armor = Math.min(human.maxArmor, human.armor + 22);
    } else {
      return { upgraded: false };
    }

    if (isFullUpgrade(human.upgrades)) {
      const next = computeNextDifficultyAfterFullUpgrade(human.unlockedDifficulty, human.upgrades);
      if (next !== human.unlockedDifficulty) {
        human.unlockedDifficulty = next;
        this.config.difficulty = next;
        this.pushBanner(
          `DIFFICULTY UNLOCKED: ${next}`,
          'Full Aircraft Upgrade achieved! Enemy AI upgraded.',
          'UNLOCK',
          4200
        );
        return { upgraded: true, unlockedNext: next };
      }
    }
    return { upgraded: true };
  }

  spawnSpecialDropForTest(type: 'DIVINE_DROP' | 'EVIL_DROP' | 'MBG_TRAY'): void {
    const human = this.getHuman();
    const now = Date.now();
    const cat: ItemCategory = type === 'DIVINE_DROP' ? 'DIVINE' : type === 'EVIL_DROP' ? 'EVIL' : 'MBG_TRAY';
    const label = type === 'DIVINE_DROP' ? 'Divine Dewa' : type === 'EVIL_DROP' ? 'Cosmic Evil' : 'Nampan MBG';
    const offsetX = type === 'MBG_TRAY' ? 280 : 120;
    this.spawnItemAt(type, cat, label, clamp(human.x + offsetX, 200, WORLD_WIDTH - 200), human.y, now);
  }

  private spawnItemAt(
    type: ItemType,
    category: ItemCategory,
    label: string,
    x: number,
    y: number,
    nowMs: number
  ): void {
    this.items.push({
      id: `item_${this.seq++}`,
      type,
      category,
      label,
      x,
      y,
      vx: 0,
      vy: 0,
      radius: type === 'MBG_TRAY' ? 28 : 22,
      spawnedAt: nowMs,
      expiresAt: nowMs + 28000,
    });
  }

  private spawnRandomItem(nowMs: number): void {
    const roll = Math.random();
    let type: ItemType;
    let category: ItemCategory;
    let label: string;

    if (roll < 0.07) {
      type = 'DIVINE_DROP';
      category = 'DIVINE';
      label = 'Divine Dewa';
    } else if (roll < 0.14) {
      type = 'EVIL_DROP';
      category = 'EVIL';
      label = 'Cosmic Evil';
    } else if (roll < 0.16) {
      type = 'MBG_TRAY';
      category = 'MBG_TRAY';
      label = 'Nampan MBG';
    } else if (roll < 0.42) {
      const pick = RARE_POOL[Math.floor(Math.random() * RARE_POOL.length)];
      type = pick.type;
      category = 'RARE';
      label = pick.label;
    } else if (roll < 0.56) {
      const pick = ANOMALY_POOL[Math.floor(Math.random() * ANOMALY_POOL.length)];
      type = pick.type;
      category = 'ANOMALY';
      label = pick.label;
    } else {
      const pick = REGULAR_POOL[Math.floor(Math.random() * REGULAR_POOL.length)];
      type = pick.type;
      category = 'REGULAR';
      label = pick.label;
    }

    const pos = findSafeSpawn(WORLD_WIDTH, WORLD_HEIGHT, [], this.terrain.obstacles);
    this.spawnItemAt(type, category, label, pos.x, pos.y, nowMs);
  }

  stepMultiplayer(
    manual: FlightCommand,
    auto: AutoControlSettings,
    dt: number,
    nowMs: number,
    serverPlayer: PlaneEntity,
    planes: PlaneEntity[],
    projectiles: ProjectileEntity[],
    items: ItemDropEntity[],
    obstacles: ObstacleEntity[],
    events: RoomEventState,
    friendlyFire: boolean
  ): void {
    const pilot = this.getHuman();
    if (!pilot.alive || pilot.deaths !== serverPlayer.deaths) {
      pilot.x = serverPlayer.x;
      pilot.y = serverPlayer.y;
      pilot.vx = serverPlayer.vx;
      pilot.vy = serverPlayer.vy;
    }
    pilot.hp = serverPlayer.hp;
    pilot.maxHp = serverPlayer.maxHp;
    pilot.armor = serverPlayer.armor;
    pilot.maxArmor = serverPlayer.maxArmor;
    pilot.damageStage = serverPlayer.damageStage;
    pilot.alive = serverPlayer.alive;
    pilot.deaths = serverPlayer.deaths;
    pilot.team = serverPlayer.team;
    pilot.upgrades = serverPlayer.upgrades;
    pilot.unlockedDifficulty = serverPlayer.unlockedDifficulty;
    pilot.lastMissileFiredAt = serverPlayer.lastMissileFiredAt;
    pilot.divineUntil = serverPlayer.divineUntil;
    pilot.isEvilBoss = serverPlayer.isEvilBoss;
    pilot.timeFreezeUntil = serverPlayer.timeFreezeUntil;
    pilot.speedBoostUntil = serverPlayer.speedBoostUntil;
    pilot.transformForm = serverPlayer.transformForm;

    const command = resolvePlayerCommand(pilot, manual, auto, planes, projectiles, obstacles, events, nowMs, friendlyFire, items);
    this.lastHumanResolvedCommand = pilot.alive ? command : null;
    if (pilot.alive) {
      this.applyFlight(pilot, command, dt, nowMs, obstacles, false);
    }
    this.particles.update(dt);
    this.banners = this.banners.filter((banner) => banner.expiresAt > nowMs);
  }

  step(manualCmd: FlightCommand, autoSettings: AutoControlSettings, dtSec: number, nowMs: number): void {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));

    // Expire timed banners
    this.banners = this.banners.filter((b) => b.expiresAt > nowMs);

    // Survival time XP -> Upgrade Points every 14 seconds
    if (nowMs - this.lastSurvivalXpAt > 14000) {
      this.lastSurvivalXpAt = nowMs;
      const human = this.getHuman();
      if (human.alive) {
        human.score += 45;
        human.upgrades.upgradePoints = Math.min(15, human.upgrades.upgradePoints + 1);
      }
    }

    // Periodic random item drops & MBG Tray spawns
    if (nowMs - this.lastItemSpawnAt > 4800 && this.items.length < 16) {
      this.lastItemSpawnAt = nowMs;
      this.spawnRandomItem(nowMs);
    }
    // Rare MBG Tray bonus: long interval, low roll chance, and one active tray maximum.
    if (nowMs - this.lastMbgCheckAt > 30000 && !this.roomEvents.activeMbgBossId) {
      this.lastMbgCheckAt = nowMs;
      if (!this.items.some((i) => i.type === 'MBG_TRAY') && Math.random() < 0.25) {
        const pos = findSafeSpawn(WORLD_WIDTH, WORLD_HEIGHT, [], this.terrain.obstacles);
        this.spawnItemAt('MBG_TRAY', 'MBG_TRAY', 'Nampan MBG', pos.x, pos.y, nowMs);
      }
    }

    // Tick timed events (Divine 3s, Evil 3s, MBG Bot Boss 4s)
    const endedEvents = tickTimedEvents(this.planes, this.roomEvents, nowMs);
    for (const ev of endedEvents) {
      if (ev.kind === 'MBG_BOSS_ENDED') {
        this.pushBanner('MBG BOT BOSS ENDED', 'Seluruh BOT kembali ke pertempuran normal.', 'INFO', 2400);
      } else if (ev.kind === 'EVIL_ENDED') {
        this.pushBanner('COSMIC BOSS REVERTED', 'All units resume standard engagement.', 'INFO', 2400);
      } else if (ev.kind === 'DIVINE_ENDED') {
        this.pushBanner('DIVINE POWER EXPIRED', 'Manual flight control restored.', 'INFO', 2200);
      }
    }

    // Update planes & respawns
    for (const plane of this.planes) {
      if (!plane.alive) {
        if (nowMs >= plane.respawnAt) {
          const spawn = findSafeSpawn(WORLD_WIDTH, WORLD_HEIGHT, this.planes, this.terrain.obstacles);
          const stats = getEffectiveStats(plane);
          plane.x = spawn.x;
          plane.y = spawn.y;
          plane.vx = 0;
          plane.vy = 0;
          plane.maxHp = stats.maxHp;
          plane.maxArmor = stats.maxArmor;
          plane.hp = plane.maxHp;
          plane.armor = plane.maxArmor;
          plane.alive = true;
          plane.damageStage = 'HEALTHY';
          plane.lastDamageAt = nowMs;
          plane.shieldActiveUntil = nowMs + 1800; // brief safe spawn shield
        }
        continue;
      }

      computeRegenTick(plane, nowMs, dt);

      const cmd = plane.isHuman
        ? resolvePlayerCommand(
            plane,
            manualCmd,
            autoSettings,
            this.planes,
            this.projectiles,
            this.terrain.obstacles,
            this.roomEvents,
            nowMs,
            this.config.friendlyFire,
            this.items
          )
        : computeBotCommand(
            plane,
            this.planes,
            this.projectiles,
            this.items,
            this.terrain.obstacles,
            this.roomEvents,
            this.config.difficulty,
            nowMs
          );

      if (plane.isHuman) this.lastHumanResolvedCommand = cmd;
      this.applyFlightAndCombat(plane, cmd, dt, nowMs);
    }

    // Update MBG Tray Magnetic Chasing & Item Pickups
    this.updateItems(dt, nowMs);

    // Update Projectiles & Collisions
    this.updateProjectiles(dt, nowMs);

    // Update Particle Pool
    this.particles.update(dt);

    // Continuous Play wave escalation
    const human = this.getHuman();
    const expectedWave = 1 + Math.floor(human.kills / 5);
    if (expectedWave > this.waveNumber) {
      this.waveNumber = expectedWave;
      this.pushBanner(`WAVE ${this.waveNumber}`, 'Endless enemy reinforcements incoming!', 'INFO', 2600);
    }
  }

  private applyFlight(
    plane: PlaneEntity,
    cmd: FlightCommand,
    dt: number,
    nowMs: number,
    obstacles: ObstacleEntity[],
    allowLocalShield = true
  ): void {
    const stats = getEffectiveStats(plane);
    const freezeMult = plane.timeFreezeUntil > nowMs ? 0.25 : 1.0;

    if (cmd.triggerBoost && plane.energy > 12) {
      plane.boostActiveUntil = Math.max(plane.boostActiveUntil, nowMs + 250);
      plane.energy = Math.max(0, plane.energy - 28 * dt);
    } else {
      plane.energy = Math.min(plane.maxEnergy, plane.energy + 18 * dt);
    }

    if (allowLocalShield && cmd.triggerShield && plane.energy >= 28 && plane.shieldActiveUntil < nowMs) {
      plane.shieldActiveUntil = nowMs + 3600;
      plane.energy -= 28;
      if (plane.isHuman) this.audio.playSfx('SHIELD');
    }

    const boostMult = plane.boostActiveUntil > nowMs ? 1.48 : 1.0;
    const speed = stats.effectiveSpeed * boostMult * freezeMult;

    const mLen = Math.hypot(cmd.moveX, cmd.moveY);
    if (mLen > 0.05) {
      const mx = cmd.moveX / Math.max(1, mLen);
      const my = cmd.moveY / Math.max(1, mLen);
      const targetVx = mx * speed;
      const targetVy = my * speed;
      const accel = 7.2 * (1 + plane.upgrades.speedLevel * 0.12);
      plane.vx += (targetVx - plane.vx) * Math.min(1, accel * dt);
      plane.vy += (targetVy - plane.vy) * Math.min(1, accel * dt);
    } else {
      plane.vx *= Math.pow(0.08, dt);
      plane.vy *= Math.pow(0.08, dt);
    }

    plane.x = clamp(plane.x + plane.vx * dt, 48, WORLD_WIDTH - 48);
    plane.y = clamp(plane.y + plane.vy * dt, 48, WORLD_HEIGHT - 48);

    // Push cleanly out of terrain obstacles
    for (const obs of obstacles) {
      const dx = plane.x - obs.x;
      const dy = plane.y - obs.y;
      const dist = Math.hypot(dx, dy);
      const minD = obs.radius + 26;
      if (dist < minD && dist > 0.001) {
        const nx = dx / dist;
        const ny = dy / dist;
        plane.x = obs.x + nx * minD;
        plane.y = obs.y + ny * minD;
      }
    }

    // Rotation toward aim or movement
    if (cmd.hasAimInput && Math.hypot(cmd.aimX, cmd.aimY) > 0.08) {
      plane.headingDeg = (Math.atan2(cmd.aimY, cmd.aimX) * 180) / Math.PI;
    } else if (Math.hypot(plane.vx, plane.vy) > 25) {
      plane.headingDeg = (Math.atan2(plane.vy, plane.vx) * 180) / Math.PI;
    }

    // Damaged smoke trails
    if (plane.damageStage === 'CRITICAL' && Math.random() < 0.45) {
      this.particles.spawn(plane.x, plane.y, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40, 0.55, 5, '#475569', 0.7);
    }
  }

  private applyFlightAndCombat(plane: PlaneEntity, cmd: FlightCommand, dt: number, nowMs: number): void {
    this.applyFlight(plane, cmd, dt, nowMs, this.terrain.obstacles);
    const stats = getEffectiveStats(plane);

    // Primary weapon firing
    const primaryType: WeaponType = plane.isMbgBotBoss ? 'NAMPAN_MBG_CANNON' : stats.spec.primaryWeapon;
    const primarySpec = WEAPON_CATALOG[primaryType];
    const rapidMult = plane.rapidFireUntil > nowMs ? 0.52 : 1.0;

    if (cmd.firePrimary && nowMs - plane.lastPrimaryFiredAt >= primarySpec.cooldownMs * rapidMult) {
      plane.lastPrimaryFiredAt = nowMs;
      const triple = plane.tripleShotUntil > nowMs || plane.isEvilBoss || plane.isMbgBotBoss;
      const angles = triple ? [-0.14, 0, 0.14] : [0];
      const baseRad = (plane.headingDeg * Math.PI) / 180;
      const dmgMult = stats.powerMult * (plane.doubleDamageUntil > nowMs ? 2 : 1) * (plane.isHuman ? 1 : DIFFICULTY_CONFIGS[this.config.difficulty].botDamageMult);

      for (const offset of angles) {
        const a = baseRad + offset;
        this.projectiles.push({
          id: `p_${this.seq++}`,
          ownerId: plane.id,
          ownerTeam: plane.team,
          ownerIsHuman: plane.isHuman,
          ownerIsMbgBoss: plane.isMbgBotBoss,
          weaponType: primaryType,
          x: plane.x + Math.cos(a) * 32,
          y: plane.y + Math.sin(a) * 32,
          vx: Math.cos(a) * primarySpec.projectileSpeed,
          vy: Math.sin(a) * primarySpec.projectileSpeed,
          damage: primarySpec.baseDamage * dmgMult,
          radius: 7,
          isMissile: false,
          targetId: null,
          color: primarySpec.color,
          spawnedAt: nowMs,
          expiresAt: nowMs + 1350,
        });
      }

      if (plane.isHuman) {
        this.audio.playSfx(primaryType === 'LASER' ? 'LASER' : primaryType === 'PLASMA_CANNON' ? 'PLASMA' : 'GUN');
      }
    }

    // Secondary Missile Launch (STRICT 4,000ms COOLDOWN!)
    if (cmd.fireMissile && canFireMissile(plane, nowMs)) {
      plane.lastMissileFiredAt = nowMs;
      const missileSpec = WEAPON_CATALOG[stats.spec.secondaryWeapon];
      const baseRad = (plane.headingDeg * Math.PI) / 180;
      const dmgMult = stats.powerMult * (plane.doubleDamageUntil > nowMs ? 2 : 1);

      // Lock onto closest valid target
      let lockTarget: PlaneEntity | null = null;
      let bestDist = 1150;
      for (const cand of this.planes) {
        if (!isValidTarget(plane, cand, this.roomEvents, this.config.friendlyFire)) continue;
        const d = Math.hypot(cand.x - plane.x, cand.y - plane.y);
        if (d < bestDist) {
          bestDist = d;
          lockTarget = cand;
        }
      }

      const spread = missileSpec.id === 'CLUSTER_MISSILE' ? [-0.2, 0, 0.2] : [0];
      for (const off of spread) {
        const a = baseRad + off;
        this.projectiles.push({
          id: `m_${this.seq++}`,
          ownerId: plane.id,
          ownerTeam: plane.team,
          ownerIsHuman: plane.isHuman,
          ownerIsMbgBoss: plane.isMbgBotBoss,
          weaponType: missileSpec.id,
          x: plane.x + Math.cos(a) * 36,
          y: plane.y + Math.sin(a) * 36,
          vx: Math.cos(a) * missileSpec.projectileSpeed,
          vy: Math.sin(a) * missileSpec.projectileSpeed,
          damage: missileSpec.baseDamage * dmgMult,
          radius: 12,
          isMissile: true,
          targetId: lockTarget ? lockTarget.id : null,
          color: missileSpec.color,
          spawnedAt: nowMs,
          expiresAt: nowMs + 3600,
        });
      }

      if (plane.isHuman) {
        this.audio.playSfx('MISSILE');
        if (lockTarget) this.audio.speakLine('TARGET_LOCKED', stats.spec.voicePitch, stats.spec.voiceRate, 4500);
      }
    }

    // Special Weapon
    const specialSpec = WEAPON_CATALOG[stats.spec.specialWeapon];
    if (cmd.triggerSpecial && nowMs - plane.lastSpecialFiredAt >= specialSpec.cooldownMs) {
      plane.lastSpecialFiredAt = nowMs;
      if (specialSpec.isMissile) {
        if (canFireMissile(plane, nowMs)) {
          plane.lastMissileFiredAt = nowMs;
          const a = (plane.headingDeg * Math.PI) / 180;
          this.projectiles.push({
            id: `sp_${this.seq++}`,
            ownerId: plane.id,
            ownerTeam: plane.team,
            ownerIsHuman: plane.isHuman,
            ownerIsMbgBoss: plane.isMbgBotBoss,
            weaponType: specialSpec.id,
            x: plane.x + Math.cos(a) * 38,
            y: plane.y + Math.sin(a) * 38,
            vx: Math.cos(a) * specialSpec.projectileSpeed,
            vy: Math.sin(a) * specialSpec.projectileSpeed,
            damage: specialSpec.baseDamage * stats.powerMult,
            radius: 18,
            isMissile: true,
            targetId: null,
            color: specialSpec.color,
            spawnedAt: nowMs,
            expiresAt: nowMs + 3800,
          });
          if (plane.isHuman) this.audio.playSfx('MISSILE');
        }
      } else {
        // Area / Beam Special (EMP, Mega Laser, Orbital Strike, Lightning, Black Hole)
        const a = (plane.headingDeg * Math.PI) / 180;
        const strikeX = plane.x + Math.cos(a) * 260;
        const strikeY = plane.y + Math.sin(a) * 260;
        this.particles.spawnExplosion(strikeX, strikeY, 28, specialSpec.id === 'ORBITAL_STRIKE');
        stampDestructibleCrater(this.terrain, strikeX, strikeY, 75, specialSpec.id === 'ORBITAL_STRIKE');
        for (const cand of this.planes) {
          if (!isValidTarget(plane, cand, this.roomEvents, this.config.friendlyFire)) continue;
          if (Math.hypot(cand.x - strikeX, cand.y - strikeY) < 230) {
            this.applyHit(plane, cand, specialSpec.baseDamage * stats.powerMult, nowMs, true);
          }
        }
        if (plane.isHuman) this.audio.playSfx('PLASMA');
      }
    }
  }

  private updateItems(dt: number, nowMs: number): void {
    const kept: ItemDropEntity[] = [];

    for (const item of this.items) {
      if (item.expiresAt <= nowMs) continue;

      // MBG TRAY MAGNETIC CHASING — strictly targets nearest BOT, never humans!
      if (item.type === 'MBG_TRAY') {
        let nearestBot: PlaneEntity | null = null;
        let bestDist = 1100;
        for (const p of this.planes) {
          if (!p.alive || p.isHuman || p.isMbgBotBoss) continue;
          const d = Math.hypot(p.x - item.x, p.y - item.y);
          if (d < bestDist) {
            bestDist = d;
            nearestBot = p;
          }
        }

        if (nearestBot) {
          item.magnetTargetId = nearestBot.id;
          const dx = nearestBot.x - item.x;
          const dy = nearestBot.y - item.y;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const chaseSpeed = 430;
          item.vx = (dx / dist) * chaseSpeed;
          item.vy = (dy / dist) * chaseSpeed;
          item.x = clamp(item.x + item.vx * dt, 40, WORLD_WIDTH - 40);
          item.y = clamp(item.y + item.vy * dt, 40, WORLD_HEIGHT - 40);
          if (dist < 260 && nowMs - this.lastMagnetSfxAt > 950) {
            this.lastMagnetSfxAt = nowMs;
            this.audio.playSfx('MBG_MAGNET');
          }
        } else {
          item.magnetTargetId = null;
        }
      }

      // Check collision with planes
      let pickedUp = false;
      for (const p of this.planes) {
        if (!p.alive) continue;
        const d = Math.hypot(p.x - item.x, p.y - item.y);
        if (d <= item.radius + 34) {
          const res = validateAndApplyPickup(p, item, nowMs, this.roomEvents, this.planes);
          if (res.allowed) {
            pickedUp = true;
            this.particles.spawnExplosion(item.x, item.y, 14, false);

            if (res.eventKind === 'DIVINE_STARTED') {
              this.audio.playSfx('DIVINE');
              this.audio.speakLine('DIVINE_POWER', 1.05, 1.08, 1000);
              this.pushBanner('DIVINE POWER ACQUIRED!', 'GOD MODE ACTIVATED! (3.0s)', 'DIVINE', 3000);
            } else if (res.eventKind === 'EVIL_STARTED') {
              this.audio.playSfx('EVIL');
              this.audio.speakLine('COSMIC_ENEMY', 0.85, 1.0, 1000);
              this.pushBanner('MUSUH SEMESTA TELAH MUNCUL!', 'ALL UNITS! ATTACK THE COSMIC BOSS! (3.0s)', 'EVIL', 3000);
            } else if (res.eventKind === 'MBG_BOSS_STARTED') {
              this.audio.playSfx('MBG_BOSS');
              this.audio.speakLine('ID_NAMPAN_MBG', 1.0, 1.05, 1000);
              this.pushBanner(
                'PERINGATAN! NAMPAN MBG TERDETEKSI!',
                `${p.callsign} berubah menjadi BOT BOSS (${res.chosenBossForm})! Seluruh BOT serang Boss! (4.0s)`,
                'MBG',
                4000
              );
            } else if (p.isHuman) {
              this.audio.playSfx('PICKUP');
            }
            break;
          }
        }
      }

      if (!pickedUp) kept.push(item);
    }

    this.items = kept;
  }

  private updateProjectiles(dt: number, nowMs: number): void {
    const aliveProj: ProjectileEntity[] = [];

    for (const proj of this.projectiles) {
      if (proj.expiresAt <= nowMs) continue;

      // Homing steering for missiles
      if (proj.isMissile && proj.targetId) {
        const tgt = this.planes.find((p) => p.id === proj.targetId && p.alive);
        if (tgt && !(proj.ownerIsMbgBoss && tgt.isHuman)) {
          const speed = Math.hypot(proj.vx, proj.vy);
          const dx = tgt.x - proj.x;
          const dy = tgt.y - proj.y;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const turnRate = proj.weaponType === 'HOMING_MISSILE' ? 4.8 : 3.1;
          proj.vx += ((dx / dist) * speed - proj.vx) * Math.min(1, turnRate * dt);
          proj.vy += ((dy / dist) * speed - proj.vy) * Math.min(1, turnRate * dt);
        }
      }

      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;

      if (proj.x < 10 || proj.x > WORLD_WIDTH - 10 || proj.y < 10 || proj.y > WORLD_HEIGHT - 10) {
        continue;
      }

      // Obstacle impact
      let hitObs = false;
      for (const obs of this.terrain.obstacles) {
        if (Math.hypot(proj.x - obs.x, proj.y - obs.y) <= obs.radius) {
          hitObs = true;
          if (proj.isMissile) {
            this.particles.spawnExplosion(proj.x, proj.y, 18, proj.weaponType === 'NUCLEAR_MISSILE');
            stampDestructibleCrater(this.terrain, proj.x, proj.y, proj.weaponType === 'NUCLEAR_MISSILE' ? 96 : 46, proj.weaponType === 'NUCLEAR_MISSILE');
          }
          break;
        }
      }
      if (hitObs) continue;

      // Plane hit detection
      const owner = this.planes.find((p) => p.id === proj.ownerId) || null;
      let hitPlane = false;
      for (const target of this.planes) {
        if (!target.alive || target.id === proj.ownerId) continue;
        if (owner && !isValidTarget(owner, target, this.roomEvents, this.config.friendlyFire)) continue;
        if (proj.ownerIsMbgBoss && target.isHuman) continue;

        const hitRadius = (target.isEvilBoss || target.isMbgBotBoss ? 52 : 30) + proj.radius;
        if (Math.hypot(proj.x - target.x, proj.y - target.y) <= hitRadius) {
          hitPlane = true;
          const isNuke = proj.weaponType === 'NUCLEAR_MISSILE';
          this.applyHit(owner, target, proj.damage, nowMs, proj.isMissile, isNuke);
          break;
        }
      }

      if (!hitPlane) aliveProj.push(proj);
    }

    this.projectiles = aliveProj;
  }

  private applyHit(
    attacker: PlaneEntity | null,
    target: PlaneEntity,
    rawDamage: number,
    nowMs: number,
    isExplosive = false,
    isNuclear = false
  ): void {
    const res = applyDamageWithArmor(target, rawDamage, nowMs, attacker);
    if (res.blockedReason || res.appliedDamage <= 0) return;

    if (isExplosive) {
      this.particles.spawnExplosion(target.x, target.y, isNuclear ? 34 : 18, isNuclear);
      stampDestructibleCrater(this.terrain, target.x, target.y, isNuclear ? 105 : 44, isNuclear);
    } else {
      this.particles.spawn(target.x, target.y, (Math.random() - 0.5) * 90, (Math.random() - 0.5) * 90, 0.25, 4, '#fbbf24', 0.9);
    }

    if (target.isHuman && target.damageStage === 'CRITICAL') {
      const spec = AIRCRAFT_CATALOG[target.aircraftId];
      this.audio.speakLine(Math.random() < 0.5 ? 'CRITICAL_DAMAGE' : 'ID_MESIN_RUSAK', spec.voicePitch, spec.voiceRate, 4000);
    }

    if (res.killed) {
      target.respawnAt = nowMs + 2800;
      this.particles.spawnExplosion(target.x, target.y, 32, false);
      stampDestructibleCrater(this.terrain, target.x, target.y, 58, false);
      if (target.isHuman || attacker?.isHuman) {
        this.audio.playSfx('EXPLOSION');
      }
      if (attacker) {
        attacker.kills += 1;
        attacker.killStreak += 1;
        const pts = target.isMbgBotBoss || target.isEvilBoss ? 400 : 120;
        attacker.score += pts;
        if (attacker.team !== 0) {
          this.teamScores[attacker.team] = (this.teamScores[attacker.team] || 0) + pts;
          this.teamKills[attacker.team] = (this.teamKills[attacker.team] || 0) + 1;
        }
        if (attacker.isHuman) {
          attacker.upgrades.upgradePoints = Math.min(15, attacker.upgrades.upgradePoints + 1);
          const spec = AIRCRAFT_CATALOG[attacker.aircraftId];
          if (attacker.killStreak === 2) this.audio.speakLine('DOUBLE_KILL', spec.voicePitch, spec.voiceRate, 1500);
          else if (attacker.killStreak === 3) this.audio.speakLine('TRIPLE_KILL', spec.voicePitch, spec.voiceRate, 1500);
          else if (attacker.killStreak === 4) this.audio.speakLine('RAMPAGE', spec.voicePitch, spec.voiceRate, 1500);
          else if (attacker.killStreak === 5) this.audio.speakLine('DOMINATING', spec.voicePitch, spec.voiceRate, 1500);
          else if (attacker.killStreak >= 6) this.audio.speakLine('GODLIKE', spec.voicePitch, spec.voiceRate, 1500);
        }
      }
    }
  }
}
