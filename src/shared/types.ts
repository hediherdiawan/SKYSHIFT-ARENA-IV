const assetBase = import.meta.env?.BASE_URL ?? '/SKYSHIFT-ARENA-IV/';

export const WORLD_WIDTH = 3600;
export const WORLD_HEIGHT = 3600;

export const MISSILE_COOLDOWN_MS = 4000;
export const DIVINE_DURATION_MS = 3000;
export const EVIL_DURATION_MS = 3000;
export const MBG_TRAY_DURATION_MS = 4000;
export const ARMOR_REGEN_DELAY_MS = 3200;
export const HP_REGEN_DELAY_MS = 5000;
export const MAX_UPGRADE_LEVEL = 5;

export type ArenaId =
  | 'MOUNTAIN_WARFARE'
  | 'TROPICAL_ISLAND'
  | 'DENSE_JUNGLE'
  | 'URBAN_COMBAT'
  | 'DESERT_CANYON'
  | 'VOLCANIC_HELL'
  | 'ARCTIC_STORM'
  | 'INDUSTRIAL_RUINS'
  | 'COASTAL_BATTLEFIELD'
  | 'COSMIC_ANOMALY';

export interface ArenaSpec {
  id: ArenaId;
  title: string;
  subtitle: string;
  weatherLabel: string;
  ambientHex: string;
  accentHex: string;
  sunAzimuthDeg: number;
  waterLevel: number;
}

export const ARENA_CATALOG: ArenaSpec[] = [
  {
    id: 'MOUNTAIN_WARFARE',
    title: 'Mountain Warfare',
    subtitle: 'Alpine ridges, cliffs, glacial rivers & pine valleys',
    weatherLabel: 'Alpine Mist',
    ambientHex: '#334e3e',
    accentHex: '#60a5fa',
    sunAzimuthDeg: 315,
    waterLevel: 0.2,
  },
  {
    id: 'TROPICAL_ISLAND',
    title: 'Tropical Island',
    subtitle: 'Turquoise reefs, breaking surf, sandbars & palms',
    weatherLabel: 'Sea Squall',
    ambientHex: '#155e75',
    accentHex: '#2dd4bf',
    sunAzimuthDeg: 310,
    waterLevel: 0.34,
  },
  {
    id: 'DENSE_JUNGLE',
    title: 'Dense Jungle',
    subtitle: 'Multi-layered emerald canopy, muddy river & ancient ruins',
    weatherLabel: 'Monsoon Rain',
    ambientHex: '#1a4326',
    accentHex: '#4ade80',
    sunAzimuthDeg: 300,
    waterLevel: 0.18,
  },
  {
    id: 'URBAN_COMBAT',
    title: 'Urban Combat',
    subtitle: 'High-rise tower blocks, cast shadows, bridges & canal',
    weatherLabel: 'Smoke & Haze',
    ambientHex: '#1e293b',
    accentHex: '#38bdf8',
    sunAzimuthDeg: 315,
    waterLevel: 0.12,
  },
  {
    id: 'DESERT_CANYON',
    title: 'Desert Canyon',
    subtitle: 'Wind-sculpted dunes, red-rock gorges & dry mesas',
    weatherLabel: 'Sandstorm',
    ambientHex: '#784421',
    accentHex: '#fbbf24',
    sunAzimuthDeg: 320,
    waterLevel: 0.0,
  },
  {
    id: 'VOLCANIC_HELL',
    title: 'Volcanic Hell',
    subtitle: 'Molten magma rivers, caldera craters & obsidian cliffs',
    weatherLabel: 'Ash & Embers',
    ambientHex: '#451a12',
    accentHex: '#fb7185',
    sunAzimuthDeg: 315,
    waterLevel: 0.14,
  },
  {
    id: 'ARCTIC_STORM',
    title: 'Arctic Storm',
    subtitle: 'Glacial crevasses, fractured sea ice & snow ridges',
    weatherLabel: 'Blizzard',
    ambientHex: '#1e3a5f',
    accentHex: '#93c5fd',
    sunAzimuthDeg: 325,
    waterLevel: 0.16,
  },
  {
    id: 'INDUSTRIAL_RUINS',
    title: 'Industrial Ruins',
    subtitle: 'Refinery tanks, factory grids, rail yards & craters',
    weatherLabel: 'Soot & Sparks',
    ambientHex: '#2c3038',
    accentHex: '#f59e0b',
    sunAzimuthDeg: 310,
    waterLevel: 0.1,
  },
  {
    id: 'COASTAL_BATTLEFIELD',
    title: 'Coastal Battlefield',
    subtitle: 'Amphibious beachhead, sea cliffs, bunkers & trenches',
    weatherLabel: 'Coastal Storm',
    ambientHex: '#1b3b4b',
    accentHex: '#34d399',
    sunAzimuthDeg: 305,
    waterLevel: 0.36,
  },
  {
    id: 'COSMIC_ANOMALY',
    title: 'Cosmic Anomaly',
    subtitle: 'Nebula void, fractured asteroid plateaus & warp rifts',
    weatherLabel: 'Ion Spores',
    ambientHex: '#1f1638',
    accentHex: '#c084fc',
    sunAzimuthDeg: 315,
    waterLevel: 0.22,
  },
];

export type AircraftId =
  | 'GUNDAM_STRIKER'
  | 'ICE_PHANTOM'
  | 'MBG_FLYING_CAFETERIA'
  | 'PINK_CAT'
  | 'ROMULAN_NIGHTMARE'
  | 'SKY_PIRATE';

export type WeaponType =
  | 'MACHINE_GUN'
  | 'LASER'
  | 'PLASMA_CANNON'
  | 'GATLING'
  | 'ROCKET'
  | 'GUIDED_MISSILE'
  | 'HOMING_MISSILE'
  | 'CLUSTER_MISSILE'
  | 'EMP'
  | 'NUCLEAR_MISSILE'
  | 'MEGA_LASER'
  | 'ORBITAL_STRIKE'
  | 'BLACK_HOLE'
  | 'LIGHTNING'
  | 'NAMPAN_MBG_CANNON';

export interface WeaponSpec {
  id: WeaponType;
  displayName: string;
  baseDamage: number;
  cooldownMs: number;
  projectileSpeed: number;
  isMissile: boolean;
  isSpecial: boolean;
  color: string;
}

export const WEAPON_CATALOG: Record<WeaponType, WeaponSpec> = {
  MACHINE_GUN: { id: 'MACHINE_GUN', displayName: 'Machine Gun', baseDamage: 12, cooldownMs: 95, projectileSpeed: 1320, isMissile: false, isSpecial: false, color: '#fde047' },
  LASER: { id: 'LASER', displayName: 'Laser', baseDamage: 19, cooldownMs: 155, projectileSpeed: 1780, isMissile: false, isSpecial: false, color: '#22d3ee' },
  PLASMA_CANNON: { id: 'PLASMA_CANNON', displayName: 'Plasma Cannon', baseDamage: 29, cooldownMs: 250, projectileSpeed: 1120, isMissile: false, isSpecial: false, color: '#a855f7' },
  GATLING: { id: 'GATLING', displayName: 'Gatling', baseDamage: 9, cooldownMs: 58, projectileSpeed: 1380, isMissile: false, isSpecial: false, color: '#fb7185' },
  ROCKET: { id: 'ROCKET', displayName: 'Rocket', baseDamage: 42, cooldownMs: MISSILE_COOLDOWN_MS, projectileSpeed: 900, isMissile: true, isSpecial: false, color: '#fb923c' },
  GUIDED_MISSILE: { id: 'GUIDED_MISSILE', displayName: 'Guided Missile', baseDamage: 50, cooldownMs: MISSILE_COOLDOWN_MS, projectileSpeed: 820, isMissile: true, isSpecial: false, color: '#38bdf8' },
  HOMING_MISSILE: { id: 'HOMING_MISSILE', displayName: 'Homing Missile', baseDamage: 56, cooldownMs: MISSILE_COOLDOWN_MS, projectileSpeed: 840, isMissile: true, isSpecial: false, color: '#f43f5e' },
  CLUSTER_MISSILE: { id: 'CLUSTER_MISSILE', displayName: 'Cluster Missile', baseDamage: 36, cooldownMs: MISSILE_COOLDOWN_MS, projectileSpeed: 760, isMissile: true, isSpecial: false, color: '#facc15' },
  EMP: { id: 'EMP', displayName: 'EMP Pulse', baseDamage: 28, cooldownMs: 3600, projectileSpeed: 0, isMissile: false, isSpecial: true, color: '#67e8f9' },
  NUCLEAR_MISSILE: { id: 'NUCLEAR_MISSILE', displayName: 'Nuclear Missile', baseDamage: 145, cooldownMs: MISSILE_COOLDOWN_MS, projectileSpeed: 680, isMissile: true, isSpecial: true, color: '#84cc16' },
  MEGA_LASER: { id: 'MEGA_LASER', displayName: 'Mega Laser', baseDamage: 98, cooldownMs: 4200, projectileSpeed: 0, isMissile: false, isSpecial: true, color: '#38bdf8' },
  ORBITAL_STRIKE: { id: 'ORBITAL_STRIKE', displayName: 'Orbital Strike', baseDamage: 115, cooldownMs: 4800, projectileSpeed: 0, isMissile: false, isSpecial: true, color: '#f59e0b' },
  BLACK_HOLE: { id: 'BLACK_HOLE', displayName: 'Black Hole', baseDamage: 72, cooldownMs: 5200, projectileSpeed: 440, isMissile: false, isSpecial: true, color: '#c084fc' },
  LIGHTNING: { id: 'LIGHTNING', displayName: 'Lightning Arc', baseDamage: 75, cooldownMs: 3200, projectileSpeed: 0, isMissile: false, isSpecial: true, color: '#60a5fa' },
  NAMPAN_MBG_CANNON: { id: 'NAMPAN_MBG_CANNON', displayName: 'Nampan MBG Super', baseDamage: 76, cooldownMs: 110, projectileSpeed: 1500, isMissile: false, isSpecial: false, color: '#fbbf24' },
};

export interface AircraftSpec {
  id: AircraftId;
  displayName: string;
  role: string;
  spriteUrl: string;
  baseRotationOffsetDeg: number;
  maxHp: number;
  maxArmor: number;
  hpRegenPerSec: number;
  armorRegenPerSec: number;
  baseSpeed: number;
  turnRateDegPerSec: number;
  primaryWeapon: WeaponType;
  secondaryWeapon: WeaponType;
  specialWeapon: WeaponType;
  accentHex: string;
  voicePitch: number;
  voiceRate: number;
  enTagline: string;
  idTagline: string;
  unlockCost: number;
}

export const AIRCRAFT_CATALOG: Record<AircraftId, AircraftSpec> = {
  GUNDAM_STRIKER: {
    id: 'GUNDAM_STRIKER',
    displayName: 'GUNDAM STRIKER',
    role: 'Balanced Interceptor',
    spriteUrl: `${assetBase}assets/aircraft/aircraft_gundam.png`,
    baseRotationOffsetDeg: 0,
    maxHp: 135,
    maxArmor: 85,
    hpRegenPerSec: 6.5,
    armorRegenPerSec: 9.0,
    baseSpeed: 440,
    turnRateDegPerSec: 270,
    primaryWeapon: 'LASER',
    secondaryWeapon: 'HOMING_MISSILE',
    specialWeapon: 'MEGA_LASER',
    accentHex: '#00E5FF',
    voicePitch: 1.0,
    voiceRate: 1.05,
    enTagline: 'Striker systems online!',
    idTagline: 'Saya akan lawan!',
    unlockCost: 0,
  },
  ICE_PHANTOM: {
    id: 'ICE_PHANTOM',
    displayName: 'ICE PHANTOM',
    role: 'High-Speed Cryo Stealth',
    spriteUrl: `${assetBase}assets/aircraft/aircraft_ice.png`,
    baseRotationOffsetDeg: 0,
    maxHp: 115,
    maxArmor: 70,
    hpRegenPerSec: 7.0,
    armorRegenPerSec: 8.5,
    baseSpeed: 500,
    turnRateDegPerSec: 300,
    primaryWeapon: 'PLASMA_CANNON',
    secondaryWeapon: 'GUIDED_MISSILE',
    specialWeapon: 'EMP',
    accentHex: '#80D8FF',
    voicePitch: 1.15,
    voiceRate: 1.1,
    enTagline: 'Cryo stealth engaged!',
    idTagline: 'Ayo, hadapi saya!',
    unlockCost: 0,
  },
  MBG_FLYING_CAFETERIA: {
    id: 'MBG_FLYING_CAFETERIA',
    displayName: 'MBG FLYING CAFETERIA',
    role: 'Armored Support Fortress',
    spriteUrl: `${assetBase}assets/aircraft/aircraft_mbg.png`,
    baseRotationOffsetDeg: 0,
    maxHp: 180,
    maxArmor: 125,
    hpRegenPerSec: 8.0,
    armorRegenPerSec: 12.0,
    baseSpeed: 370,
    turnRateDegPerSec: 215,
    primaryWeapon: 'PLASMA_CANNON',
    secondaryWeapon: 'CLUSTER_MISSILE',
    specialWeapon: 'ORBITAL_STRIKE',
    accentHex: '#FFD54F',
    voicePitch: 0.92,
    voiceRate: 1.0,
    enTagline: 'Full nutrition firepower ready!',
    idTagline: 'Saya belum menyerah!',
    unlockCost: 0,
  },
  PINK_CAT: {
    id: 'PINK_CAT',
    displayName: 'PINK CAT',
    role: 'Ultra-Agile Striker',
    spriteUrl: `${assetBase}assets/aircraft/aircraft_pink.png`,
    baseRotationOffsetDeg: 0,
    maxHp: 110,
    maxArmor: 60,
    hpRegenPerSec: 7.5,
    armorRegenPerSec: 8.0,
    baseSpeed: 485,
    turnRateDegPerSec: 345,
    primaryWeapon: 'GATLING',
    secondaryWeapon: 'ROCKET',
    specialWeapon: 'LIGHTNING',
    accentHex: '#FF80AB',
    voicePitch: 1.28,
    voiceRate: 1.12,
    enTagline: 'Starlight agility ready!',
    idTagline: 'Ayo, hadapi saya!',
    unlockCost: 0,
  },
  ROMULAN_NIGHTMARE: {
    id: 'ROMULAN_NIGHTMARE',
    displayName: 'ROMULAN NIGHTMARE',
    role: 'Aggressive Predator',
    spriteUrl: `${assetBase}assets/aircraft/aircraft_romulan.png`,
    baseRotationOffsetDeg: 180,
    maxHp: 150,
    maxArmor: 100,
    hpRegenPerSec: 6.5,
    armorRegenPerSec: 9.5,
    baseSpeed: 455,
    turnRateDegPerSec: 255,
    primaryWeapon: 'PLASMA_CANNON',
    secondaryWeapon: 'HOMING_MISSILE',
    specialWeapon: 'BLACK_HOLE',
    accentHex: '#FF2E54',
    voicePitch: 0.78,
    voiceRate: 0.95,
    enTagline: 'Nightmare wings unleashed!',
    idTagline: 'Saya akan lawan!',
    unlockCost: 0,
  },
  SKY_PIRATE: {
    id: 'SKY_PIRATE',
    displayName: 'SKY PIRATE',
    role: 'Heavy Aerial Galleon',
    spriteUrl: `${assetBase}assets/aircraft/aircraft_sky_ship.png`,
    baseRotationOffsetDeg: 0,
    maxHp: 170,
    maxArmor: 115,
    hpRegenPerSec: 7.0,
    armorRegenPerSec: 11.0,
    baseSpeed: 395,
    turnRateDegPerSec: 220,
    primaryWeapon: 'MACHINE_GUN',
    secondaryWeapon: 'CLUSTER_MISSILE',
    specialWeapon: 'NUCLEAR_MISSILE',
    accentHex: '#FFAB40',
    voicePitch: 0.85,
    voiceRate: 0.98,
    enTagline: 'Broadside cannons loaded!',
    idTagline: 'Saya belum menyerah!',
    unlockCost: 0,
  },
};

export type TeamId = 0 | 1 | 2 | 3 | 4;

export const TEAM_META: Record<TeamId, { name: string; short: string; hex: string; glow: string }> = {
  0: { name: 'Free For All', short: 'FFA', hex: '#94a3b8', glow: 'rgba(148,163,184,0.35)' },
  1: { name: 'Team Blue', short: 'BLUE', hex: '#38bdf8', glow: 'rgba(56,189,248,0.45)' },
  2: { name: 'Team Red', short: 'RED', hex: '#f43f5e', glow: 'rgba(244,63,94,0.45)' },
  3: { name: 'Team Green', short: 'GREEN', hex: '#22c55e', glow: 'rgba(34,197,94,0.45)' },
  4: { name: 'Team Gold', short: 'GOLD', hex: '#fbbf24', glow: 'rgba(251,191,36,0.45)' },
};

export type DifficultyTier = 'NORMAL' | 'HARD' | 'VERY_HARD' | 'HELL' | 'NIGHTMARE';

export const DIFFICULTY_ORDER: DifficultyTier[] = [
  'NORMAL',
  'HARD',
  'VERY_HARD',
  'HELL',
  'NIGHTMARE',
];

export interface DifficultyConfig {
  tier: DifficultyTier;
  label: string;
  botSkill: number;
  botAimAccuracy: number;
  botEvadeSkill: number;
  botDamageMult: number;
  botSpeedMult: number;
  botAggression: number;
  recommendedBots: number;
}

export const DIFFICULTY_CONFIGS: Record<DifficultyTier, DifficultyConfig> = {
  NORMAL: { tier: 'NORMAL', label: 'Normal', botSkill: 0.55, botAimAccuracy: 0.58, botEvadeSkill: 0.48, botDamageMult: 0.9, botSpeedMult: 0.95, botAggression: 0.6, recommendedBots: 8 },
  HARD: { tier: 'HARD', label: 'Hard', botSkill: 0.72, botAimAccuracy: 0.74, botEvadeSkill: 0.66, botDamageMult: 1.08, botSpeedMult: 1.04, botAggression: 0.75, recommendedBots: 10 },
  VERY_HARD: { tier: 'VERY_HARD', label: 'Very Hard', botSkill: 0.84, botAimAccuracy: 0.84, botEvadeSkill: 0.78, botDamageMult: 1.22, botSpeedMult: 1.12, botAggression: 0.85, recommendedBots: 12 },
  HELL: { tier: 'HELL', label: 'Hell', botSkill: 0.93, botAimAccuracy: 0.91, botEvadeSkill: 0.88, botDamageMult: 1.38, botSpeedMult: 1.2, botAggression: 0.93, recommendedBots: 14 },
  NIGHTMARE: { tier: 'NIGHTMARE', label: 'Nightmare', botSkill: 1.0, botAimAccuracy: 0.97, botEvadeSkill: 0.95, botDamageMult: 1.55, botSpeedMult: 1.28, botAggression: 0.99, recommendedBots: 16 },
};

export type GameModeId =
  | 'FREE_FOR_ALL'
  | 'TEAM_DEATHMATCH'
  | 'TEAM_SURVIVAL'
  | 'TEAM_BOSS_BATTLE'
  | 'CONTINUOUS_PLAY';

export interface GameModeSpec {
  id: GameModeId;
  title: string;
  isTeamBased: boolean;
  isContinuous: boolean;
  isRanked: boolean;
  description: string;
}

export const GAME_MODE_CATALOG: Record<GameModeId, GameModeSpec> = {
  FREE_FOR_ALL: {
    id: 'FREE_FOR_ALL',
    title: 'Free For All',
    isTeamBased: false,
    isContinuous: false,
    isRanked: true,
    description: 'Every pilot for themselves. Ranked score & leaderboard progression.',
  },
  TEAM_DEATHMATCH: {
    id: 'TEAM_DEATHMATCH',
    title: 'Team Deathmatch',
    isTeamBased: true,
    isContinuous: false,
    isRanked: true,
    description: 'Squadron warfare across Blue, Red, Green & Gold teams.',
  },
  TEAM_SURVIVAL: {
    id: 'TEAM_SURVIVAL',
    title: 'Team Survival',
    isTeamBased: true,
    isContinuous: false,
    isRanked: true,
    description: 'Coordinated team defense against escalating elite bot waves.',
  },
  TEAM_BOSS_BATTLE: {
    id: 'TEAM_BOSS_BATTLE',
    title: 'Team Boss Battle',
    isTeamBased: true,
    isContinuous: false,
    isRanked: true,
    description: 'Unite squads to bring down colossal aerial dreadnoughts.',
  },
  CONTINUOUS_PLAY: {
    id: 'CONTINUOUS_PLAY',
    title: 'Continuous Play',
    isTeamBased: false,
    isContinuous: true,
    isRanked: false,
    description: 'Unlimited time, unlimited score, endless waves, auto-respawn & non-stop drops.',
  },
};

export type ItemCategory = 'REGULAR' | 'RARE' | 'ANOMALY' | 'DIVINE' | 'EVIL' | 'MBG_TRAY';

export type ItemType =
  | 'HEALTH_REPAIR'
  | 'ARMOR_REPAIR'
  | 'FULL_REPAIR'
  | 'REGENERATION_BOOST'
  | 'ENERGY_SHIELD'
  | 'SPEED_BOOST'
  | 'DOUBLE_DAMAGE'
  | 'TRIPLE_SHOT'
  | 'RAPID_FIRE'
  | 'MISSILE_REFILL'
  | 'ARMOR_UPGRADE'
  | 'DRONE_COMPANION'
  | 'NUCLEAR_MISSILE'
  | 'MEGA_LASER'
  | 'BLACK_HOLE'
  | 'TIME_FREEZE'
  | 'LIGHTNING_STORM'
  | 'METEOR_SHOWER'
  | 'PHANTOM_CLONE'
  | 'GRAVITY_BOMB'
  | 'TRANSFORM_MBG'
  | 'TRANSFORM_BOAT'
  | 'TRANSFORM_UFO'
  | 'TRANSFORM_FLYING_FISH'
  | 'TRANSFORM_CAT'
  | 'TRANSFORM_GIANT'
  | 'TRANSFORM_MINI'
  | 'TRANSFORM_RUBBER'
  | 'TRANSFORM_CHAOS'
  | 'DIVINE_DROP'
  | 'EVIL_DROP'
  | 'MBG_TRAY';

export type TransformForm =
  | 'NONE'
  | 'MBG_FORM'
  | 'BOAT_FORM'
  | 'UFO_FORM'
  | 'FLYING_FISH_FORM'
  | 'CAT_FORM'
  | 'GIANT_FORM'
  | 'MINI_FORM'
  | 'RUBBER_FORM'
  | 'CHAOS_FORM'
  | 'COSMIC_BOSS'
  | 'MBG_BOT_BOSS_BADAK'
  | 'MBG_BOT_BOSS_PIRATE'
  | 'MBG_BOT_BOSS_ROMULAN'
  | 'MBG_BOT_BOSS_FORTRESS';

export const MBG_RANDOM_BOSS_FORMS: TransformForm[] = [
  'MBG_BOT_BOSS_BADAK',
  'MBG_BOT_BOSS_PIRATE',
  'MBG_BOT_BOSS_ROMULAN',
  'MBG_BOT_BOSS_FORTRESS',
];

export type DamageStage = 'HEALTHY' | 'DAMAGED' | 'CRITICAL' | 'DESTROYED';
export type GraphicsQuality = 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA';

export interface UpgradeState {
  powerLevel: number; // 0..5
  speedLevel: number; // 0..5
  armorLevel: number; // 0..5
  upgradePoints: number;
}

/**
 * Notice: Auto Roam is completely omitted per specification.
 */
export interface AutoControlSettings {
  autoAim: boolean;
  aimAssistPercent: number; // 0..100
  autoEvade: boolean;
  autoHunt: boolean;
  autoShoot: boolean;
  shootIntensityPercent: number; // 0..100
}

export interface FlightCommand {
  isRecovering?: boolean;
  isCollecting?: boolean;
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  hasAimInput: boolean;
  firePrimary: boolean;
  fireMissile: boolean;
  triggerBoost: boolean;
  triggerShield: boolean;
  triggerSpecial: boolean;
  triggerTransform: boolean;
}

export interface ObstacleEntity {
  id: string;
  x: number;
  y: number;
  radius: number;
  height: number;
  kind: 'PEAK' | 'BUILDING' | 'VOLCANO' | 'ASTEROID' | 'BUNKER' | 'RUIN';
}

export interface PlaneEntity {
  id: string;
  callsign: string;
  aircraftId: AircraftId;
  isHuman: boolean;
  team: TeamId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  headingDeg: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  energy: number;
  maxEnergy: number;
  baseSpeed: number;
  upgrades: UpgradeState;
  unlockedDifficulty: DifficultyTier;
  selectedDifficulty: DifficultyTier;
  score: number;
  kills: number;
  assists: number;
  deaths: number;
  killStreak: number;
  alive: boolean;
  respawnAt: number;
  lastDamageAt: number;
  isRegeneratingHp: boolean;
  isRegeneratingArmor: boolean;
  damageStage: DamageStage;
  lastPrimaryFiredAt: number;
  lastMissileFiredAt: number;
  lastSpecialFiredAt: number;
  shieldActiveUntil: number;
  boostActiveUntil: number;
  doubleDamageUntil: number;
  tripleShotUntil: number;
  rapidFireUntil: number;
  speedBoostUntil: number;
  regenBoostUntil: number;
  droneUntil: number;
  timeFreezeUntil: number;
  transformForm: TransformForm;
  transformUntil: number;
  divineUntil: number;
  evilBossUntil: number;
  mbgBossUntil: number;
  isMbgBotBoss: boolean;
  isEvilBoss: boolean;
  savedPreBossHp: number;
  savedPreBossArmor: number;
  lastDamagedBy?: string | null;
}

export interface ItemDropEntity {
  id: string;
  type: ItemType;
  category: ItemCategory;
  label: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  spawnedAt: number;
  expiresAt: number;
  magnetTargetId?: string | null;
}

export interface ProjectileEntity {
  id: string;
  ownerId: string;
  ownerTeam: TeamId;
  ownerIsHuman: boolean;
  ownerIsMbgBoss: boolean;
  weaponType: WeaponType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  radius: number;
  isMissile: boolean;
  targetId: string | null;
  color: string;
  spawnedAt: number;
  expiresAt: number;
}

export interface BotRoomConfig {
  minBots: number;
  maxBots: number;
  botsPerPlayer: number;
  dynamicBotReduction: boolean;
  autoBalance: boolean;
  friendlyFire: boolean;
}

export interface RoomEventState {
  activeEvilBossId: string | null;
  evilExpiresAt: number;
  activeMbgBossId: string | null;
  mbgBossExpiresAt: number;
  activeDivineIds: Record<string, number>;
}

export interface PilotProfile {
  userId: string;
  callsign: string;
  level: number;
  xp: number;
  coins: number;
  highScore: number;
  totalKills: number;
  totalMatches: number;
  selectedAircraftId: AircraftId;
  unlockedAircraftIds: AircraftId[];
  unlockedDifficulty: DifficultyTier;
  selectedDifficulty: DifficultyTier;
  preferredTeam: TeamId;
  updatedAt: string;
}

export interface MatchSummaryRecord {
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
}

export interface RoomListing {
  roomCode: string;
  hostUserId: string;
  hostCallsign: string;
  arenaId: ArenaId;
  modeId: GameModeId;
  status: 'WAITING' | 'ACTIVE';
  playerCount: number;
  maxPlayers: number;
  botCount: number;
  normalizedDifficulty: DifficultyTier;
  teamCounts: Record<TeamId, number>;
  createdAt: number;
}
