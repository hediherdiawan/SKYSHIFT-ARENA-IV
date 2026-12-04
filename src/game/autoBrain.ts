import { canFireMissile, computeDamageStage, getEffectiveStats, isValidTarget } from '../shared/rulesEngine.ts';
import {
  AutoControlSettings,
  DIFFICULTY_CONFIGS,
  DifficultyTier,
  FlightCommand,
  ItemDropEntity,
  ObstacleEntity,
  PlaneEntity,
  ProjectileEntity,
  RoomEventState,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../shared/types.ts';

function normalizeVec(x: number, y: number): { x: number; y: number } {
  const len = Math.hypot(x, y);
  if (len < 0.0001) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}

function selectBestTarget(
  self: PlaneEntity,
  planes: PlaneEntity[],
  roomEvents: RoomEventState
): PlaneEntity | null {
  let best: PlaneEntity | null = null;
  let bestScore = -Infinity;

  for (const cand of planes) {
    if (!isValidTarget(self, cand, roomEvents, false)) continue;

    const dist = Math.hypot(cand.x - self.x, cand.y - self.y);
    let priorityBonus = 0;

    if (cand.id === roomEvents.activeMbgBossId) priorityBonus += 6000;
    if (cand.id === roomEvents.activeEvilBossId) priorityBonus += 5000;
    if (cand.killStreak >= 3) priorityBonus += 400;
    if (cand.hp / Math.max(1, cand.maxHp) < 0.35) priorityBonus += 350;

    const score = priorityBonus - dist;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

function computeLeadDirection(
  shooter: PlaneEntity,
  target: PlaneEntity,
  projSpeed = 1250
): { x: number; y: number; dist: number } {
  const dx = target.x - shooter.x;
  const dy = target.y - shooter.y;
  const dist = Math.hypot(dx, dy);
  const tti = Math.min(0.9, dist / Math.max(400, projSpeed));
  const predX = target.x + target.vx * tti - shooter.x;
  const predY = target.y + target.vy * tti - shooter.y;
  const dir = normalizeVec(predX, predY);
  return { x: dir.x, y: dir.y, dist };
}

export function computeEvadeVector(
  plane: PlaneEntity,
  projectiles: ProjectileEntity[],
  obstacles: ObstacleEntity[],
  roomEvents: RoomEventState,
  skill = 1.0,
  timeSec = 0
): { x: number; y: number; urgent: boolean } {
  let fx = 0;
  let fy = 0;
  let urgent = false;

  // Arena boundary avoidance
  const wallMargin = 220;
  if (plane.x < wallMargin) fx += (wallMargin - plane.x) / wallMargin;
  if (plane.x > WORLD_WIDTH - wallMargin) fx -= (plane.x - (WORLD_WIDTH - wallMargin)) / wallMargin;
  if (plane.y < wallMargin) fy += (wallMargin - plane.y) / wallMargin;
  if (plane.y > WORLD_HEIGHT - wallMargin) fy -= (plane.y - (WORLD_HEIGHT - wallMargin)) / wallMargin;

  // Obstacle avoidance
  for (const obs of obstacles) {
    const dx = plane.x - obs.x;
    const dy = plane.y - obs.y;
    const dist = Math.hypot(dx, dy);
    const safeR = obs.radius + 110;
    if (dist < safeR) {
      const push = ((safeR - dist) / safeR) * 2.2;
      const n = normalizeVec(dx, dy);
      fx += n.x * push;
      fy += n.y * push;
      if (dist < obs.radius + 55) urgent = true;
    }
  }

  // Incoming projectile & missile evasion
  for (const proj of projectiles) {
    if (proj.ownerId === plane.id) continue;
    if (proj.ownerIsMbgBoss && plane.isHuman) continue;
    if (proj.ownerTeam !== 0 && proj.ownerTeam === plane.team && !roomEvents.activeEvilBossId && !roomEvents.activeMbgBossId) {
      continue;
    }

    const rx = plane.x - proj.x;
    const ry = plane.y - proj.y;
    const dist = Math.hypot(rx, ry);
    const dangerRange = proj.isMissile ? 440 : 280;
    if (dist > dangerRange) continue;

    // Check if projectile is heading toward us
    const pDir = normalizeVec(proj.vx, proj.vy);
    const toMe = normalizeVec(rx, ry);
    const dot = pDir.x * toMe.x + pDir.y * toMe.y;
    if (dot > 0.25) {
      // Dodge perpendicular to projectile velocity
      const perpX = -pDir.y;
      const perpY = pDir.x;
      const sign = rx * perpX + ry * perpY >= 0 ? 1 : -1;
      const weight = ((dangerRange - dist) / dangerRange) * (proj.isMissile ? 3.2 : 1.9) * skill;
      fx += perpX * sign * weight;
      fy += perpY * sign * weight;
      if (proj.isMissile && dist < 240) urgent = true;
    }
  }

  if (Math.hypot(fx, fy) < 0.08) {
    // Evasive weave when Auto Evade is enabled without immediate threat
    const angle = timeSec * 1.9 + (plane.id.charCodeAt(0) || 1);
    return { x: Math.cos(angle), y: Math.sin(angle), urgent: false };
  }

  const out = normalizeVec(fx, fy);
  return { x: out.x, y: out.y, urgent };
}

const recoveringPlayers = new WeakSet<PlaneEntity>();
const holdPosition = { x: 0, y: 0 };
const recoveryHeadings = Array.from({ length: 16 }, (_, index) => {
  const angle = (index * Math.PI) / 8;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}).concat(holdPosition);

function closestDistance(x: number, y: number, dx: number, dy: number): number {
  const progress = Math.max(0, Math.min(1, -(x * dx + y * dy) / Math.max(1, dx * dx + dy * dy)));
  return Math.hypot(x + dx * progress, y + dy * progress);
}

function getLocalThreats(
  player: PlaneEntity,
  planes: PlaneEntity[],
  projectiles: ProjectileEntity[],
  events: RoomEventState,
  friendlyFire: boolean
) {
  const enemies = planes.filter((plane) =>
    isValidTarget(plane, player, events, friendlyFire) &&
    Math.hypot(plane.x - player.x, plane.y - player.y) < 1800
  );
  const incoming = projectiles.filter((shot) => {
    if (shot.ownerId === player.id || shot.ownerIsMbgBoss ||
        Math.hypot(shot.x - player.x, shot.y - player.y) >= 1500) return false;
    const owner = planes.find((plane) => plane.id === shot.ownerId);
    return !owner || isValidTarget(owner, player, events, friendlyFire);
  });
  return { enemies, incoming };
}

function selectPickupHeading(
  player: PlaneEntity,
  items: ItemDropEntity[],
  obstacles: ObstacleEntity[],
  { enemies, incoming }: ReturnType<typeof getLocalThreats>,
  nowMs: number,
  recovering: boolean
): { x: number; y: number } | null {
  const missingHp = 1 - player.hp / player.maxHp;
  const missingArmor = 1 - player.armor / player.maxArmor;
  const speed = getEffectiveStats(player).effectiveSpeed * (player.timeFreezeUntil > nowMs ? 0.25 : 1);
  let best = null;
  let bestScore = -Infinity;

  for (const item of items) {
    if (item.type === 'MBG_TRAY') continue;
    const dx = item.x - player.x;
    const dy = item.y - player.y;
    const distance = Math.hypot(dx, dy);
    const duration = distance / speed + 0.18;

    if (distance > (recovering ? 680 : 820) || item.expiresAt - nowMs <= duration * 1000) continue;

    let repairValue = 0;
    switch (item.type) {
      case 'HEALTH_REPAIR': repairValue = missingHp * 520; break;
      case 'ARMOR_REPAIR': repairValue = missingArmor * 340; break;
      case 'FULL_REPAIR': repairValue = missingHp * 530 + missingArmor * 360; break;
      case 'REGENERATION_BOOST': repairValue = (missingHp + missingArmor) * 220; break;
    }

    const isRepair = item.type === 'HEALTH_REPAIR' || item.type === 'ARMOR_REPAIR' ||
      item.type === 'FULL_REPAIR' || item.type === 'REGENERATION_BOOST';
    if (recovering && repairValue <= 0) continue;
    if (isRepair && repairValue < 65) continue;
    if (obstacles.some((obstacle) => {
      const x = player.x - obstacle.x;
      const y = player.y - obstacle.y;
      return closestDistance(x, y, dx, dy) < Math.min(Math.hypot(x, y), obstacle.radius + 35) - 0.01;
    })) continue;
    if (enemies.some((enemy) => {
      const x = player.x - enemy.x;
      const y = player.y - enemy.y;
      const initial = Math.hypot(x, y);
      const separation = closestDistance(x, y, dx - enemy.vx * duration, dy - enemy.vy * duration);
      return recovering ? separation < Math.min(initial, 680) - 25 : separation < Math.min(initial, 320) - 20;
    })) continue;
    if (incoming.some((shot) => {
      if (shot.targetId === player.id) return true;
      const lookahead = Math.min(duration, 0.85);
      return closestDistance(shot.x - player.x, shot.y - player.y,
        (shot.vx - dx / duration) * lookahead, (shot.vy - dy / duration) * lookahead) < (shot.isMissile ? 150 : 75);
    })) continue;

    const rareValue = item.type === 'DIVINE_DROP' || item.type === 'EVIL_DROP' ? 240 : 0;
    const score = repairValue + rareValue - distance;
    if (score > bestScore) {
      bestScore = score;
      best = normalizeVec(dx, dy);
    }
  }

  return best;
}

function computeRecoveryCommand(
  player: PlaneEntity,
  manual: FlightCommand,
  obstacles: ObstacleEntity[],
  threats: ReturnType<typeof getLocalThreats>,
  items: ItemDropEntity[],
  nowMs: number
): FlightCommand {
  const { enemies, incoming } = threats;
  const underPressure = enemies.some((enemy) => Math.hypot(enemy.x - player.x, enemy.y - player.y) < 1000) ||
    incoming.some((shot) => shot.targetId === player.id || closestDistance(
      shot.x - player.x, shot.y - player.y, shot.vx * 0.65, shot.vy * 0.65
    ) < 100);
  const urgent = incoming.some((shot) => closestDistance(
    shot.x - player.x, shot.y - player.y, (shot.vx - player.vx) * 0.25, (shot.vy - player.vy) * 0.25
  ) < 85);

  const boost = manual.triggerBoost || underPressure;
  const travel = getEffectiveStats(player).effectiveSpeed * (boost && player.energy > 12 ? 1.48 : 1) * 0.7;
  const currentDirection = normalizeVec(player.vx, player.vy);
  const pickup = urgent ? null : selectPickupHeading(player, items, obstacles, threats, nowMs, true);
  let best = pickup ?? holdPosition;
  let bestRisk = Infinity;

  // Compare escape routes over a short horizon, including the current momentum.
  for (const heading of pickup ? [] : recoveryHeadings) {
    const holding = heading === holdPosition;
    const dx = heading.x * travel + player.vx * (holding ? 0.3 : 0.13);
    const dy = heading.y * travel + player.vy * (holding ? 0.3 : 0.13);
    const x = player.x + dx;
    const y = player.y + dy;
    const margin = Math.min(x, WORLD_WIDTH - x, y, WORLD_HEIGHT - y);
    let risk = 3 * Math.max(0, 145 - margin) + (holding ? (underPressure ? 120 : -75) : 0);
    risk -= 12 * (heading.x * currentDirection.x + heading.y * currentDirection.y);

    for (const obstacle of obstacles) {
      const clearance = closestDistance(player.x - obstacle.x, player.y - obstacle.y, dx, dy) - obstacle.radius;
      const endClearance = Math.hypot(x - obstacle.x, y - obstacle.y) - obstacle.radius;
      risk += 2 * Math.max(0, 70 - clearance) + 4 * Math.max(0, 70 - endClearance);
    }
    for (const enemy of enemies) {
      const distance = Math.hypot(x - enemy.x - enemy.vx * 0.35, y - enemy.y - enemy.vy * 0.35);
      risk += Math.max(0, 1350 - distance) * 0.32;
    }
    for (const shot of incoming) {
      const clearance = closestDistance(shot.x - player.x, shot.y - player.y, shot.vx * 0.7 - dx, shot.vy * 0.7 - dy);
      risk += Math.max(0, (shot.isMissile ? 210 : 105) - clearance) * 4;
    }

    if (risk < bestRisk) {
      bestRisk = risk;
      best = heading;
    }
  }

  return {
    moveX: best.x,
    moveY: best.y,
    aimX: best.x,
    aimY: best.y,
    hasAimInput: best !== holdPosition,
    firePrimary: false,
    fireMissile: false,
    triggerBoost: manual.triggerBoost || (underPressure && best !== holdPosition),
    triggerShield: manual.triggerShield || urgent,
    triggerSpecial: false,
    triggerTransform: manual.triggerTransform,
    isRecovering: true,
    isCollecting: pickup !== null,
  };
}

/**
 * Resolves human flight command following strict priority:
 * 1. DIVINE_OVERRIDE (3,000ms super-AI)
 * 2. AUTO RECOVERY (disengage at critical HP and rearm before hunting again)
 * 3. AUTO EVADE + HUNT
 * 4. AUTO_AIM + AUTO_SHOOT + MANUAL_CONTROL
 * (Auto Roam is completely removed)
 */
export function resolvePlayerCommand(
  player: PlaneEntity,
  manual: FlightCommand,
  auto: AutoControlSettings,
  planes: PlaneEntity[],
  projectiles: ProjectileEntity[],
  obstacles: ObstacleEntity[],
  roomEvents: RoomEventState,
  nowMs: number,
  friendlyFire = false,
  items: ItemDropEntity[] = []
): FlightCommand {
  const timeSec = nowMs / 1000;
  if (!player.alive || !(auto.autoEvade || auto.autoHunt)) {
    recoveringPlayers.delete(player);
  } else if (computeDamageStage(player.hp, player.maxHp) === 'CRITICAL') {
    recoveringPlayers.add(player);
  } else if (player.hp >= player.maxHp * 0.7 && player.armor >= player.maxArmor * 0.5) {
    recoveringPlayers.delete(player);
  }

  // Priority 1: DIVINE POWER (3,000 ms) — Super-AI maneuvers, threat targeting, max Auto Aim & Shoot
  if (player.divineUntil > nowMs) {
    const evade = computeEvadeVector(player, projectiles, obstacles, roomEvents, 1.0, timeSec);
    const target = selectBestTarget(player, planes, roomEvents);
    let moveX = evade.x;
    let moveY = evade.y;
    let aimX = evade.x;
    let aimY = evade.y;

    if (target) {
      const lead = computeLeadDirection(player, target, 1450);
      aimX = lead.x;
      aimY = lead.y;
      if (!evade.urgent) {
        const approachWeight = lead.dist > 460 ? 0.85 : 0.25;
        const blended = normalizeVec(evade.x * 0.55 + lead.x * approachWeight, evade.y * 0.55 + lead.y * approachWeight);
        moveX = blended.x;
        moveY = blended.y;
      }
    }

    return {
      moveX,
      moveY,
      aimX,
      aimY,
      hasAimInput: true,
      firePrimary: target !== null,
      fireMissile: target !== null && canFireMissile(player, nowMs),
      triggerBoost: true,
      triggerShield: evade.urgent,
      triggerSpecial: target !== null && Math.hypot(target.x - player.x, target.y - player.y) < 760,
      triggerTransform: false,
    };
  }

  const recovering = recoveringPlayers.has(player);
  const threats = recovering || (player.alive && auto.autoEvade && items.length > 0)
    ? getLocalThreats(player, planes, projectiles, roomEvents, friendlyFire) : null;
  if (recovering && threats) {
    return computeRecoveryCommand(player, manual, obstacles, threats, items, nowMs);
  }

  // AUTO EVADE + HUNT — evade incoming threats while actively hunting valid enemies.
  if (auto.autoEvade && auto.autoHunt) {
    const evade = computeEvadeVector(player, projectiles, obstacles, roomEvents, 1.0, timeSec);
    const target = selectBestTarget(player, planes, roomEvents);
    let moveX = evade.x;
    let moveY = evade.y;
    let aimX = evade.x;
    let aimY = evade.y;
    let firePrimary = false;
    let fireMissile = false;
    let triggerSpecial = false;

    if (target) {
      const lead = computeLeadDirection(player, target, 1380);
      aimX = lead.x;
      aimY = lead.y;
      const dx = target.x - player.x;
      const dy = target.y - player.y;
      const dist = Math.hypot(dx, dy);
      const radial = normalizeVec(dx, dy);
      const strafeSign = Math.sin(timeSec * 1.35 + (player.id.charCodeAt(0) || 1)) >= 0 ? 1 : -1;
      const strafe = { x: -radial.y * strafeSign, y: radial.x * strafeSign };
      let tactical: { x: number; y: number };
      if (dist > 620) tactical = normalizeVec(radial.x * 0.9 + strafe.x * 0.25, radial.y * 0.9 + strafe.y * 0.25);
      else if (dist < 300) tactical = normalizeVec(-radial.x * 0.85 + strafe.x * 0.5, -radial.y * 0.85 + strafe.y * 0.5);
      else tactical = normalizeVec(radial.x * 0.12 + strafe.x * 0.9, radial.y * 0.12 + strafe.y * 0.9);
      const evadeWeight = evade.urgent ? 1.0 : 0.48;
      const huntWeight = evade.urgent ? 0.12 : 0.82;
      const blended = normalizeVec(evade.x * evadeWeight + tactical.x * huntWeight, evade.y * evadeWeight + tactical.y * huntWeight);
      moveX = blended.x;
      moveY = blended.y;
      firePrimary = dist <= 1120;
      fireMissile = dist <= 860 && canFireMissile(player, nowMs);
      triggerSpecial = dist <= 620 && nowMs - player.lastSpecialFiredAt > 6500;
    }
    const pickup = !evade.urgent && threats ? selectPickupHeading(player, items, obstacles, threats, nowMs, false) : null;
    return {
      moveX: pickup?.x ?? moveX,
      moveY: pickup?.y ?? moveY,
      aimX: target ? aimX : pickup?.x ?? aimX,
      aimY: target ? aimY : pickup?.y ?? aimY,
      hasAimInput: true,
      isCollecting: pickup !== null,
      firePrimary, fireMissile,
      triggerBoost: manual.triggerBoost || evade.urgent || (!pickup && !!target && Math.hypot(target.x - player.x, target.y - player.y) > 760),
      triggerShield: manual.triggerShield || evade.urgent,
      triggerSpecial: manual.triggerSpecial || triggerSpecial,
      triggerTransform: manual.triggerTransform,
    };
  }

  // Standalone AUTO EVADE fallback: avoid threats without attacking.
  if (auto.autoEvade) {
    const evade = computeEvadeVector(player, projectiles, obstacles, roomEvents, 1.0, timeSec);
    const pickup = !evade.urgent && threats ? selectPickupHeading(player, items, obstacles, threats, nowMs, false) : null;
    return {
      moveX: pickup?.x ?? evade.x,
      moveY: pickup?.y ?? evade.y,
      isCollecting: pickup !== null,
      aimX: pickup?.x ?? evade.x,
      aimY: pickup?.y ?? evade.y,
      hasAimInput: true,
      firePrimary: false,
      fireMissile: false,
      triggerBoost: manual.triggerBoost || evade.urgent,
      triggerShield: manual.triggerShield || evade.urgent,
      triggerSpecial: false,
      triggerTransform: manual.triggerTransform,
    };
  }

  // Priority 3 & 4: Manual control + Auto Aim (0-100%) + Auto Shoot (0-100%)
  const target = selectBestTarget(player, planes, roomEvents);
  let outAimX = manual.aimX;
  let outAimY = manual.aimY;
  let hasAim = manual.hasAimInput;

  if (auto.autoAim && target && auto.aimAssistPercent > 0) {
    const assist = Math.max(0, Math.min(1, auto.aimAssistPercent / 100));
    const lead = computeLeadDirection(player, target, 1300);
    if (hasAim && Math.hypot(outAimX, outAimY) > 0.1) {
      const m = normalizeVec(outAimX, outAimY);
      const b = normalizeVec(m.x * (1 - assist) + lead.x * assist, m.y * (1 - assist) + lead.y * assist);
      outAimX = b.x;
      outAimY = b.y;
    } else {
      outAimX = lead.x;
      outAimY = lead.y;
    }
    hasAim = true;
  }

  let autoFirePrimary = false;
  let autoFireMissile = false;
  if (auto.autoShoot && target && auto.shootIntensityPercent > 0) {
    const dist = Math.hypot(target.x - player.x, target.y - player.y);
    const maxRange = 1050;
    if (dist <= maxRange) {
      const intensity = Math.max(0, Math.min(1, auto.shootIntensityPercent / 100));
      const pulseWindow = ((nowMs % 300) / 300) <= intensity;
      autoFirePrimary = pulseWindow;
      // Auto Shoot strictly respects 4-second missile cooldown
      autoFireMissile = intensity >= 0.5 && dist < 850 && canFireMissile(player, nowMs);
    }
  }

  return {
    moveX: manual.moveX,
    moveY: manual.moveY,
    aimX: outAimX,
    aimY: outAimY,
    hasAimInput: hasAim,
    firePrimary: manual.firePrimary || autoFirePrimary,
    fireMissile: (manual.fireMissile || autoFireMissile) && canFireMissile(player, nowMs),
    triggerBoost: manual.triggerBoost,
    triggerShield: manual.triggerShield,
    triggerSpecial: manual.triggerSpecial,
    triggerTransform: manual.triggerTransform,
  };
}

/**
 * Computes Bot AI flight command scaled by room DifficultyTier and MBG Boss / Cosmic Boss rules.
 */
export function computeBotCommand(
  bot: PlaneEntity,
  planes: PlaneEntity[],
  projectiles: ProjectileEntity[],
  items: ItemDropEntity[],
  obstacles: ObstacleEntity[],
  roomEvents: RoomEventState,
  difficulty: DifficultyTier,
  nowMs: number
): FlightCommand {
  const diff = DIFFICULTY_CONFIGS[difficulty];
  const timeSec = nowMs / 1000;

  if (!bot.alive || bot.timeFreezeUntil > nowMs) {
    return {
      moveX: 0,
      moveY: 0,
      aimX: Math.cos((bot.headingDeg * Math.PI) / 180),
      aimY: Math.sin((bot.headingDeg * Math.PI) / 180),
      hasAimInput: false,
      firePrimary: false,
      fireMissile: false,
      triggerBoost: false,
      triggerShield: false,
      triggerSpecial: false,
      triggerTransform: false,
    };
  }

  const evade = computeEvadeVector(bot, projectiles, obstacles, roomEvents, diff.botEvadeSkill, timeSec);

  // Seek regular items or MBG_TRAY (never DIVINE_DROP or EVIL_DROP)
  let nearestItem: ItemDropEntity | null = null;
  let nearestItemDist = 620;
  if (!bot.isMbgBotBoss) {
    for (const item of items) {
      if (item.type === 'DIVINE_DROP' || item.type === 'EVIL_DROP') continue;
      const d = Math.hypot(item.x - bot.x, item.y - bot.y);
      if (item.type === 'MBG_TRAY' && d < 850) {
        nearestItem = item;
        nearestItemDist = d;
        break;
      }
      if (d < nearestItemDist) {
        nearestItem = item;
        nearestItemDist = d;
      }
    }
  }

  const target = selectBestTarget(bot, planes, roomEvents);

  let moveX = evade.x;
  let moveY = evade.y;
  let aimX = Math.cos((bot.headingDeg * Math.PI) / 180);
  let aimY = Math.sin((bot.headingDeg * Math.PI) / 180);
  let firePrimary = false;
  let fireMissile = false;
  let triggerSpecial = false;

  if (nearestItem && !evade.urgent && !roomEvents.activeMbgBossId) {
    const dir = normalizeVec(nearestItem.x - bot.x, nearestItem.y - bot.y);
    const blend = normalizeVec(dir.x * 0.8 + evade.x * 0.4, dir.y * 0.8 + evade.y * 0.4);
    moveX = blend.x;
    moveY = blend.y;
  } else if (target) {
    const lead = computeLeadDirection(bot, target, 1240);
    // Apply difficulty-scaled aim jitter so Beginner/Normal aren't aimbots while Nightmare is lethal
    const jitterAngle = (1 - diff.botAimAccuracy) * 0.35 * Math.sin(timeSec * 3.1 + bot.x * 0.01);
    const cosJ = Math.cos(jitterAngle);
    const sinJ = Math.sin(jitterAngle);
    aimX = lead.x * cosJ - lead.y * sinJ;
    aimY = lead.x * sinJ + lead.y * cosJ;

    if (!evade.urgent) {
      const desiredDist = bot.isMbgBotBoss ? 220 : 380;
      const radialFactor = lead.dist > desiredDist ? 0.85 : -0.45;
      const strafeX = -lead.y;
      const strafeY = lead.x;
      const strafeSign = Math.sin(timeSec * 1.4 + (bot.id.charCodeAt(4) || 1)) >= 0 ? 1 : -1;
      const desired = normalizeVec(
        lead.x * radialFactor + strafeX * strafeSign * 0.55 + evade.x * 0.45,
        lead.y * radialFactor + strafeY * strafeSign * 0.55 + evade.y * 0.45
      );
      moveX = desired.x;
      moveY = desired.y;
    }

    const attackRange = bot.isMbgBotBoss ? 1050 : 880;
    if (lead.dist <= attackRange) {
      const fireCadence = ((nowMs + (bot.id.charCodeAt(4) || 0) * 137) % 1000) / 1000;
      firePrimary = fireCadence <= diff.botAggression;
      fireMissile =
        (bot.isMbgBotBoss || diff.botSkill >= 0.55) &&
        lead.dist < 780 &&
        canFireMissile(bot, nowMs);
      triggerSpecial =
        (bot.isMbgBotBoss || diff.botSkill >= 0.72) &&
        lead.dist < 560 &&
        nowMs - bot.lastSpecialFiredAt > 6500;
    }
  }

  return {
    moveX,
    moveY,
    aimX,
    aimY,
    hasAimInput: true,
    firePrimary,
    fireMissile,
    triggerBoost: evade.urgent || bot.isMbgBotBoss,
    triggerShield: evade.urgent && diff.botSkill >= 0.65,
    triggerSpecial,
    triggerTransform: false,
  };
}
