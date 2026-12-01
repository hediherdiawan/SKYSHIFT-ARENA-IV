import {
  AIRCRAFT_CATALOG,
  ARMOR_REGEN_DELAY_MS,
  BotRoomConfig,
  DamageStage,
  DIFFICULTY_ORDER,
  DifficultyTier,
  DIVINE_DURATION_MS,
  EVIL_DURATION_MS,
  HP_REGEN_DELAY_MS,
  ItemDropEntity,
  MAX_UPGRADE_LEVEL,
  MBG_RANDOM_BOSS_FORMS,
  MBG_TRAY_DURATION_MS,
  MISSILE_COOLDOWN_MS,
  ObstacleEntity,
  PlaneEntity,
  RoomEventState,
  TeamId,
  TransformForm,
  UpgradeState,
} from './types.ts';

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function isFullUpgrade(upgrades: UpgradeState): boolean {
  return (
    upgrades.powerLevel >= MAX_UPGRADE_LEVEL &&
    upgrades.speedLevel >= MAX_UPGRADE_LEVEL &&
    upgrades.armorLevel >= MAX_UPGRADE_LEVEL
  );
}

/**
 * Unlocks the next difficulty tier once Power, Speed, and Armor all reach max level (5).
 */
export function computeNextDifficultyAfterFullUpgrade(
  currentUnlocked: DifficultyTier,
  upgrades: UpgradeState
): DifficultyTier {
  if (!isFullUpgrade(upgrades)) return currentUnlocked;
  const idx = DIFFICULTY_ORDER.indexOf(currentUnlocked);
  if (idx < 0 || idx >= DIFFICULTY_ORDER.length - 1) return currentUnlocked;
  return DIFFICULTY_ORDER[idx + 1];
}

/**
 * Deterministic Multiplayer Difficulty Normalization:
 * Room difficulty always tracks the lowest unlocked/selected tier among connected humans.
 */
export function normalizeRoomDifficulty(
  humanPlayers: Array<{ unlockedDifficulty: DifficultyTier; selectedDifficulty?: DifficultyTier }>
): DifficultyTier {
  if (!humanPlayers || humanPlayers.length === 0) return 'NORMAL';
  let minIdx = DIFFICULTY_ORDER.length - 1;
  for (const p of humanPlayers) {
    const unlockedIdx = DIFFICULTY_ORDER.indexOf(p.unlockedDifficulty);
    const selectedIdx = p.selectedDifficulty ? DIFFICULTY_ORDER.indexOf(p.selectedDifficulty) : unlockedIdx;
    const effectiveIdx = Math.min(
      unlockedIdx >= 0 ? unlockedIdx : 0,
      selectedIdx >= 0 ? selectedIdx : 0
    );
    if (effectiveIdx < minIdx) {
      minIdx = effectiveIdx;
    }
  }
  return DIFFICULTY_ORDER[clamp(minIdx, 0, DIFFICULTY_ORDER.length - 1)];
}

export function getEffectiveStats(plane: PlaneEntity) {
  const spec = AIRCRAFT_CATALOG[plane.aircraftId];
  const powerMult = 1 + plane.upgrades.powerLevel * 0.14;
  const speedMult =
    (1 + plane.upgrades.speedLevel * 0.08) *
    (plane.divineUntil > 0 ? 1.48 : 1) *
    (plane.isMbgBotBoss ? 1.45 : 1) *
    (plane.speedBoostUntil > 0 ? 1.24 : 1);
  const armorBonus = plane.upgrades.armorLevel * 22;
  const armorRegenMult = 1 + plane.upgrades.armorLevel * 0.22;
  const hpRegenMult = 1 + plane.upgrades.armorLevel * 0.1;

  return {
    spec,
    powerMult,
    effectiveSpeed: spec.baseSpeed * speedMult,
    maxHp: spec.maxHp + (plane.isEvilBoss ? 420 : 0) + (plane.isMbgBotBoss ? 520 : 0),
    maxArmor: spec.maxArmor + armorBonus + (plane.isEvilBoss ? 260 : 0) + (plane.isMbgBotBoss ? 320 : 0),
    armorRegenPerSec: spec.armorRegenPerSec * armorRegenMult,
    hpRegenPerSec: spec.hpRegenPerSec * hpRegenMult,
  };
}

export function computeDamageStage(hp: number, maxHp: number): DamageStage {
  if (hp <= 0) return 'DESTROYED';
  const ratio = hp / Math.max(1, maxHp);
  if (ratio <= 0.28) return 'CRITICAL';
  if (ratio <= 0.65) return 'DAMAGED';
  return 'HEALTHY';
}

/**
 * Generative Health & Armor Regeneration:
 * - Armor recovers after ARMOR_REGEN_DELAY_MS (3.2s) without taking damage.
 * - Health recovers after HP_REGEN_DELAY_MS (5.0s) without taking damage.
 * - Receiving damage immediately interrupts both timers.
 */
export function computeRegenTick(plane: PlaneEntity, nowMs: number, dtSec: number): void {
  if (!plane.alive || dtSec <= 0) {
    plane.isRegeneratingHp = false;
    plane.isRegeneratingArmor = false;
    return;
  }

  const timeSinceHit = nowMs - plane.lastDamageAt;
  const regenBoostMult = plane.regenBoostUntil > nowMs ? 2.2 : 1.0;
  const stats = getEffectiveStats(plane);

  plane.maxHp = stats.maxHp;
  plane.maxArmor = stats.maxArmor;

  if (timeSinceHit >= ARMOR_REGEN_DELAY_MS && plane.armor < plane.maxArmor) {
    plane.armor = Math.min(plane.maxArmor, plane.armor + stats.armorRegenPerSec * regenBoostMult * dtSec);
    plane.isRegeneratingArmor = true;
  } else {
    plane.isRegeneratingArmor = false;
  }

  if (timeSinceHit >= HP_REGEN_DELAY_MS && plane.hp < plane.maxHp) {
    plane.hp = Math.min(plane.maxHp, plane.hp + stats.hpRegenPerSec * regenBoostMult * dtSec);
    plane.isRegeneratingHp = true;
  } else {
    plane.isRegeneratingHp = false;
  }

  plane.damageStage = computeDamageStage(plane.hp, plane.maxHp);
}

/**
 * Server-authoritative damage calculation with Armor mitigation & regen interruption.
 * Enforces: MBG Bot Boss can NEVER deal damage to any human player.
 */
export function applyDamageWithArmor(
  target: PlaneEntity,
  rawDamage: number,
  nowMs: number,
  attacker?: Pick<PlaneEntity, 'id' | 'isHuman' | 'isMbgBotBoss'> | null
): { appliedDamage: number; armorDamage: number; hpDamage: number; killed: boolean; blockedReason?: string } {
  if (!target.alive || rawDamage <= 0) {
    return { appliedDamage: 0, armorDamage: 0, hpDamage: 0, killed: false };
  }

  // Absolute rule: MBG Bot Boss cannot harm human players
  if (attacker?.isMbgBotBoss && target.isHuman) {
    return { appliedDamage: 0, armorDamage: 0, hpDamage: 0, killed: false, blockedReason: 'MBG_BOSS_CANNOT_HARM_HUMAN' };
  }

  const shieldMult = target.shieldActiveUntil > nowMs ? 0.35 : 1.0;
  const effectiveDamage = rawDamage * shieldMult;

  let armorDamage = 0;
  let hpDamage = 0;

  if (target.armor > 0) {
    // Armor absorbs 72% of incoming damage until depleted; never grants permanent invulnerability
    const absorbAttempt = effectiveDamage * 0.72;
    armorDamage = Math.min(target.armor, absorbAttempt);
    target.armor = Math.max(0, target.armor - armorDamage);
    hpDamage = effectiveDamage - armorDamage;
  } else {
    hpDamage = effectiveDamage;
  }

  target.hp = Math.max(0, target.hp - hpDamage);
  target.lastDamageAt = nowMs;
  target.isRegeneratingHp = false;
  target.isRegeneratingArmor = false;
  if (attacker?.id) {
    target.lastDamagedBy = attacker.id;
  }
  target.damageStage = computeDamageStage(target.hp, target.maxHp);

  const killed = target.hp <= 0;
  if (killed) {
    target.alive = false;
    target.deaths += 1;
    target.killStreak = 0;
  }

  return {
    appliedDamage: armorDamage + hpDamage,
    armorDamage,
    hpDamage,
    killed,
  };
}

/**
 * Mandatory 4-second minimum missile cooldown check.
 */
export function canFireMissile(plane: Pick<PlaneEntity, 'alive' | 'lastMissileFiredAt'>, nowMs: number): boolean {
  if (!plane.alive) return false;
  return nowMs - plane.lastMissileFiredAt >= MISSILE_COOLDOWN_MS;
}

export function getMissileCooldownRemainingMs(plane: Pick<PlaneEntity, 'lastMissileFiredAt'>, nowMs: number): number {
  return Math.max(0, MISSILE_COOLDOWN_MS - (nowMs - plane.lastMissileFiredAt));
}

export interface PickupValidationResult {
  allowed: boolean;
  reason?: string;
  eventKind?: 'DIVINE_STARTED' | 'EVIL_STARTED' | 'MBG_BOSS_STARTED' | 'REGULAR_ITEM';
  expiresAt?: number;
  chosenBossForm?: TransformForm;
}

/**
 * Server-authoritative item pickup validation:
 * - DIVINE_DROP: HUMAN-ONLY, exact 3,000 ms.
 * - EVIL_DROP: HUMAN-ONLY, exact 3,000 ms.
 * - MBG_TRAY: BOT-ONLY, exact 4,000 ms, Random Bot Boss transformation.
 */
export function validateAndApplyPickup(
  picker: PlaneEntity,
  item: ItemDropEntity,
  nowMs: number,
  roomEvents: RoomEventState,
  allPlanes: PlaneEntity[],
  rng: () => number = Math.random
): PickupValidationResult {
  if (!picker.alive) {
    return { allowed: false, reason: 'PICKER_DEAD' };
  }

  if (item.type === 'DIVINE_DROP') {
    if (!picker.isHuman) {
      return { allowed: false, reason: 'BOT_CANNOT_TAKE_DIVINE' };
    }
    const expiresAt = nowMs + DIVINE_DURATION_MS;
    picker.divineUntil = expiresAt;
    roomEvents.activeDivineIds[picker.id] = expiresAt;
    return { allowed: true, eventKind: 'DIVINE_STARTED', expiresAt };
  }

  if (item.type === 'EVIL_DROP') {
    if (!picker.isHuman) {
      return { allowed: false, reason: 'BOT_CANNOT_TAKE_EVIL' };
    }
    const expiresAt = nowMs + EVIL_DURATION_MS;
    picker.savedPreBossHp = picker.hp;
    picker.savedPreBossArmor = picker.armor;
    picker.isEvilBoss = true;
    picker.evilBossUntil = expiresAt;
    picker.transformForm = 'COSMIC_BOSS';
    picker.transformUntil = expiresAt;
    const stats = getEffectiveStats(picker);
    picker.maxHp = stats.maxHp;
    picker.maxArmor = stats.maxArmor;
    picker.hp = picker.maxHp;
    picker.armor = picker.maxArmor;
    roomEvents.activeEvilBossId = picker.id;
    roomEvents.evilExpiresAt = expiresAt;
    return { allowed: true, eventKind: 'EVIL_STARTED', expiresAt, chosenBossForm: 'COSMIC_BOSS' };
  }

  if (item.type === 'MBG_TRAY') {
    if (picker.isHuman) {
      return { allowed: false, reason: 'HUMAN_CANNOT_TAKE_MBG_TRAY' };
    }
    if (roomEvents.activeMbgBossId && roomEvents.mbgBossExpiresAt > nowMs) {
      return { allowed: false, reason: 'MBG_BOSS_ALREADY_ACTIVE' };
    }
    const expiresAt = nowMs + MBG_TRAY_DURATION_MS;
    const chosenForm = MBG_RANDOM_BOSS_FORMS[Math.floor(rng() * MBG_RANDOM_BOSS_FORMS.length)];
    picker.savedPreBossHp = picker.hp;
    picker.savedPreBossArmor = picker.armor;
    picker.isMbgBotBoss = true;
    picker.mbgBossUntil = expiresAt;
    picker.transformForm = chosenForm;
    picker.transformUntil = expiresAt;
    const stats = getEffectiveStats(picker);
    picker.maxHp = stats.maxHp;
    picker.maxArmor = stats.maxArmor;
    picker.hp = picker.maxHp;
    picker.armor = picker.maxArmor;
    roomEvents.activeMbgBossId = picker.id;
    roomEvents.mbgBossExpiresAt = expiresAt;
    return { allowed: true, eventKind: 'MBG_BOSS_STARTED', expiresAt, chosenBossForm: chosenForm };
  }

  // Regular, Rare, and Anomaly drops
  switch (item.type) {
    case 'HEALTH_REPAIR':
      picker.hp = Math.min(picker.maxHp, picker.hp + picker.maxHp * 0.45);
      picker.damageStage = computeDamageStage(picker.hp, picker.maxHp);
      break;
    case 'ARMOR_REPAIR':
      picker.armor = Math.min(picker.maxArmor, picker.armor + picker.maxArmor * 0.55);
      break;
    case 'FULL_REPAIR':
      picker.hp = picker.maxHp;
      picker.armor = picker.maxArmor;
      picker.damageStage = 'HEALTHY';
      break;
    case 'REGENERATION_BOOST':
      picker.regenBoostUntil = nowMs + 8000;
      break;
    case 'ENERGY_SHIELD':
      picker.shieldActiveUntil = nowMs + 7000;
      break;
    case 'SPEED_BOOST':
      picker.speedBoostUntil = nowMs + 7000;
      break;
    case 'DOUBLE_DAMAGE':
      picker.doubleDamageUntil = nowMs + 8000;
      break;
    case 'TRIPLE_SHOT':
      picker.tripleShotUntil = nowMs + 8000;
      break;
    case 'RAPID_FIRE':
      picker.rapidFireUntil = nowMs + 8000;
      break;
    case 'MISSILE_REFILL':
      // Grants immediate next missile readiness without violating 4s post-launch rule
      picker.lastMissileFiredAt = 0;
      break;
    case 'ARMOR_UPGRADE':
      picker.upgrades.armorLevel = Math.min(MAX_UPGRADE_LEVEL, picker.upgrades.armorLevel + 1);
      picker.maxArmor = getEffectiveStats(picker).maxArmor;
      picker.armor = Math.min(picker.maxArmor, picker.armor + 30);
      break;
    case 'DRONE_COMPANION':
      picker.droneUntil = nowMs + 12000;
      break;
    case 'TIME_FREEZE':
      for (const other of allPlanes) {
        if (other.id !== picker.id && isValidTarget(picker, other, roomEvents, false)) {
          other.timeFreezeUntil = nowMs + 3500;
        }
      }
      break;
    case 'TRANSFORM_MBG':
      picker.transformForm = 'MBG_FORM';
      picker.transformUntil = nowMs + 7000;
      break;
    case 'TRANSFORM_BOAT':
      picker.transformForm = 'BOAT_FORM';
      picker.transformUntil = nowMs + 7000;
      break;
    case 'TRANSFORM_UFO':
      picker.transformForm = 'UFO_FORM';
      picker.transformUntil = nowMs + 7000;
      break;
    case 'TRANSFORM_FLYING_FISH':
      picker.transformForm = 'FLYING_FISH_FORM';
      picker.transformUntil = nowMs + 7000;
      break;
    case 'TRANSFORM_CAT':
      picker.transformForm = 'CAT_FORM';
      picker.transformUntil = nowMs + 7000;
      break;
    case 'TRANSFORM_GIANT':
      picker.transformForm = 'GIANT_FORM';
      picker.transformUntil = nowMs + 7000;
      break;
    case 'TRANSFORM_MINI':
      picker.transformForm = 'MINI_FORM';
      picker.transformUntil = nowMs + 7000;
      break;
    case 'TRANSFORM_RUBBER':
      picker.transformForm = 'RUBBER_FORM';
      picker.transformUntil = nowMs + 7000;
      break;
    case 'TRANSFORM_CHAOS':
      picker.transformForm = 'CHAOS_FORM';
      picker.transformUntil = nowMs + 7000;
      break;
    default:
      break;
  }

  return { allowed: true, eventKind: 'REGULAR_ITEM' };
}

/**
 * Tick timed Divine (3s), Evil (3s), and MBG Bot Boss (4s) events deterministically using server time.
 */
export function tickTimedEvents(
  planes: PlaneEntity[],
  roomEvents: RoomEventState,
  nowMs: number
): Array<{ kind: 'DIVINE_ENDED' | 'EVIL_ENDED' | 'MBG_BOSS_ENDED'; entityId: string }> {
  const ended: Array<{ kind: 'DIVINE_ENDED' | 'EVIL_ENDED' | 'MBG_BOSS_ENDED'; entityId: string }> = [];

  for (const p of planes) {
    if (p.divineUntil > 0 && nowMs >= p.divineUntil) {
      p.divineUntil = 0;
      delete roomEvents.activeDivineIds[p.id];
      ended.push({ kind: 'DIVINE_ENDED', entityId: p.id });
    }

    if (p.isEvilBoss && (nowMs >= p.evilBossUntil || !p.alive)) {
      p.isEvilBoss = false;
      p.evilBossUntil = 0;
      if (p.transformForm === 'COSMIC_BOSS') {
        p.transformForm = 'NONE';
        p.transformUntil = 0;
      }
      const stats = getEffectiveStats(p);
      p.maxHp = stats.maxHp;
      p.maxArmor = stats.maxArmor;
      p.hp = Math.min(p.maxHp, p.savedPreBossHp > 0 ? p.savedPreBossHp : p.hp);
      p.armor = Math.min(p.maxArmor, p.savedPreBossArmor > 0 ? p.savedPreBossArmor : p.armor);
      if (roomEvents.activeEvilBossId === p.id) {
        roomEvents.activeEvilBossId = null;
        roomEvents.evilExpiresAt = 0;
      }
      ended.push({ kind: 'EVIL_ENDED', entityId: p.id });
    }

    if (p.isMbgBotBoss && (nowMs >= p.mbgBossUntil || !p.alive)) {
      p.isMbgBotBoss = false;
      p.mbgBossUntil = 0;
      p.transformForm = 'NONE';
      p.transformUntil = 0;
      const stats = getEffectiveStats(p);
      p.maxHp = stats.maxHp;
      p.maxArmor = stats.maxArmor;
      p.hp = Math.min(p.maxHp, p.savedPreBossHp > 0 ? p.savedPreBossHp : p.hp);
      p.armor = Math.min(p.maxArmor, p.savedPreBossArmor > 0 ? p.savedPreBossArmor : p.armor);
      if (roomEvents.activeMbgBossId === p.id) {
        roomEvents.activeMbgBossId = null;
        roomEvents.mbgBossExpiresAt = 0;
      }
      ended.push({ kind: 'MBG_BOSS_ENDED', entityId: p.id });
    }

    if (p.transformUntil > 0 && nowMs >= p.transformUntil && !p.isEvilBoss && !p.isMbgBotBoss) {
      p.transformForm = 'NONE';
      p.transformUntil = 0;
    }
  }

  return ended;
}

/**
 * Authoritative Target Rules:
 * 1. MBG Bot Boss ONLY targets non-human bots and NEVER targets humans.
 * 2. When MBG Bot Boss is active, ALL other bots MUST target the MBG Bot Boss (ignoring teams).
 * 3. When Evil Cosmic Boss is active, ALL other humans and ALL bots target the Cosmic Boss.
 * 4. Otherwise, Friendly Fire OFF by default in team modes.
 */
export function isValidTarget(
  attacker: PlaneEntity,
  target: PlaneEntity,
  roomEvents: RoomEventState,
  friendlyFire = false
): boolean {
  if (!attacker.alive || !target.alive || attacker.id === target.id) return false;

  // Rule 1: MBG Bot Boss NEVER targets or attacks humans
  if (attacker.isMbgBotBoss) {
    return !target.isHuman;
  }

  // Rule 2: All bots MUST attack the MBG Bot Boss when active
  if (!attacker.isHuman && roomEvents.activeMbgBossId) {
    if (target.id === roomEvents.activeMbgBossId) return true;
    // Other bots prioritize the MBG Bot Boss exclusively while it is alive
    return false;
  }

  // Rule 3: Cosmic Boss (Evil Drop) is enemy of all other units
  if (roomEvents.activeEvilBossId) {
    if (target.id === roomEvents.activeEvilBossId) return true;
  }
  if (attacker.isEvilBoss) {
    return true;
  }

  // Rule 4: Friendly fire check for teams
  if (!friendlyFire && attacker.team !== 0 && attacker.team === target.team) {
    return false;
  }

  return true;
}

/**
 * Resolves balanced team assignment across Teams 1..4 (or 1..2 for 2-team balance).
 */
export function selectBalancedTeam(
  planes: Array<Pick<PlaneEntity, 'team' | 'isHuman'>>,
  preferredTeam?: TeamId,
  autoBalance = true,
  teamChoices: TeamId[] = [1, 2, 3, 4]
): TeamId {
  if (preferredTeam && preferredTeam >= 1 && preferredTeam <= 4 && !autoBalance) {
    return preferredTeam;
  }
  const counts: Record<number, number> = {};
  for (const t of teamChoices) counts[t] = 0;
  for (const p of planes) {
    if (p.team >= 1 && p.team <= 4 && counts[p.team] !== undefined) {
      counts[p.team] += 1;
    }
  }

  if (preferredTeam && preferredTeam >= 1 && preferredTeam <= 4) {
    const minCount = Math.min(...teamChoices.map((t) => counts[t]));
    if (counts[preferredTeam] <= minCount + 1) {
      return preferredTeam;
    }
  }

  let bestTeam = teamChoices[0];
  let bestCount = Infinity;
  for (const t of teamChoices) {
    if (counts[t] < bestCount) {
      bestCount = counts[t];
      bestTeam = t;
    }
  }
  return bestTeam;
}

/**
 * Dynamic Random Bot Reduction when a human joins a room:
 * - Randomly evicts eligible non-boss bots down toward target bot budget.
 * - Never deletes an active MBG Bot Boss before its 4,000 ms event completes.
 */
export function applyDynamicBotReduction(
  bots: PlaneEntity[],
  humanCount: number,
  config: BotRoomConfig,
  rng: () => number = Math.random
): { remainingBots: PlaneEntity[]; evictedBotIds: string[] } {
  if (!config.dynamicBotReduction) {
    return { remainingBots: bots, evictedBotIds: [] };
  }

  const desiredTotal = clamp(
    config.maxBots - Math.max(0, humanCount - 1) * Math.max(1, Math.floor(config.botsPerPlayer / 2)),
    config.minBots,
    config.maxBots
  );

  const mutable = [...bots];
  const evictedBotIds: string[] = [];

  while (mutable.length > desiredTotal) {
    const eligibleIndices: number[] = [];
    for (let i = 0; i < mutable.length; i++) {
      if (!mutable[i].isMbgBotBoss && !mutable[i].isEvilBoss) {
        eligibleIndices.push(i);
      }
    }
    if (eligibleIndices.length === 0) break;
    const pickIdx = eligibleIndices[Math.floor(rng() * eligibleIndices.length)];
    const [removed] = mutable.splice(pickIdx, 1);
    evictedBotIds.push(removed.id);
  }

  return { remainingBots: mutable, evictedBotIds };
}

/**
 * Finds a safe spawn location maximizing distance from active enemies and obstacles
 * (used for late-joining human players and respawns).
 */
export function findSafeSpawn(
  worldW: number,
  worldH: number,
  enemies: Array<Pick<PlaneEntity, 'x' | 'y' | 'alive'>>,
  obstacles: ObstacleEntity[],
  rng: () => number = Math.random
): { x: number; y: number } {
  const margin = 260;
  let bestX = worldW * 0.5;
  let bestY = worldH * 0.5;
  let bestMinDist = -1;

  for (let i = 0; i < 24; i++) {
    const cx = margin + rng() * (worldW - margin * 2);
    const cy = margin + rng() * (worldH - margin * 2);

    let blocked = false;
    for (const obs of obstacles) {
      if (Math.hypot(cx - obs.x, cy - obs.y) < obs.radius + 95) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    let minEnemyDist = 999999;
    for (const e of enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(cx - e.x, cy - e.y);
      if (d < minEnemyDist) minEnemyDist = d;
    }

    if (minEnemyDist > bestMinDist) {
      bestMinDist = minEnemyDist;
      bestX = cx;
      bestY = cy;
    }
  }

  return { x: bestX, y: bestY };
}
