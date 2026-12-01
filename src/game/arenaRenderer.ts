import {
  AIRCRAFT_CATALOG,
  AircraftId,
  ArenaId,
  ItemDropEntity,
  ObstacleEntity,
  PlaneEntity,
  ProjectileEntity,
  RoomEventState,
  TEAM_META,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../shared/types.ts';
import { TerrainBundle } from './terrainGenerator.ts';

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  alpha: number;
}

export class ParticlePool {
  readonly items: Particle[];

  constructor(capacity = 550) {
    this.items = Array.from({ length: capacity }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      size: 4,
      color: '#fbbf24',
      alpha: 1,
    }));
  }

  spawn(x: number, y: number, vx: number, vy: number, maxLife: number, size: number, color: string, alpha = 0.9): void {
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.vx = vx;
        p.vy = vy;
        p.life = maxLife;
        p.maxLife = maxLife;
        p.size = size;
        p.color = color;
        p.alpha = alpha;
        return;
      }
    }
  }

  spawnExplosion(x: number, y: number, count = 24, isNuclear = false): void {
    const palette = isNuclear
      ? ['#fef08a', '#f97316', '#ef4444', '#84cc16', '#334155']
      : ['#fef08a', '#fb923c', '#ef4444', '#64748b'];
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = (isNuclear ? 140 : 80) + Math.random() * (isNuclear ? 340 : 210);
      const col = palette[i % palette.length];
      this.spawn(
        x,
        y,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        0.35 + Math.random() * (isNuclear ? 0.85 : 0.45),
        (isNuclear ? 7 : 3.5) + Math.random() * 6,
        col,
        0.95
      );
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
    }
  }
}

export class SpriteAtlas {
  private readonly images = new Map<string, HTMLImageElement>();

  constructor() {
    if (typeof Image === 'undefined') return;
    for (const spec of Object.values(AIRCRAFT_CATALOG)) {
      const img = new Image();
      img.src = spec.spriteUrl;
      this.images.set(spec.id, img);
    }
    const badak = new Image();
    badak.src = '/assets/aircraft/img_aircraft_badak.png';
    this.images.set('BADAK', badak);
  }

  getAircraft(id: AircraftId): HTMLImageElement | null {
    const img = this.images.get(id);
    return img && img.complete && img.naturalWidth > 0 ? img : null;
  }

  getBadak(): HTMLImageElement | null {
    const img = this.images.get('BADAK');
    return img && img.complete && img.naturalWidth > 0 ? img : null;
  }
}

interface WeatherDrop {
  x: number;
  y: number;
  speedMult: number;
  size: number;
}

export class ArenaRenderer {
  private readonly atlas = new SpriteAtlas();
  private weatherDrops: WeatherDrop[] = [];
  private weatherArena: ArenaId | null = null;
  private clouds: Array<{ x: number; y: number; r: number; alpha: number }> = [];

  constructor() {
    for (let i = 0; i < 18; i++) {
      this.clouds.push({
        x: Math.random() * WORLD_WIDTH,
        y: Math.random() * WORLD_HEIGHT,
        r: 180 + Math.random() * 240,
        alpha: 0.05 + Math.random() * 0.08,
      });
    }
  }

  private ensureWeather(terrain: TerrainBundle): void {
    if (this.weatherArena === terrain.arenaId && this.weatherDrops.length === terrain.weather.count) return;
    this.weatherArena = terrain.arenaId;
    this.weatherDrops = Array.from({ length: terrain.weather.count }, () => ({
      x: Math.random() * 1920,
      y: Math.random() * 1080,
      speedMult: 0.7 + Math.random() * 0.7,
      size: 1.5 + Math.random() * 2.5,
    }));
  }

  renderBattlefield(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    cameraX: number,
    cameraY: number,
    terrain: TerrainBundle,
    planes: PlaneEntity[],
    projectiles: ProjectileEntity[],
    items: ItemDropEntity[],
    particles: ParticlePool,
    roomEvents: RoomEventState,
    humanId: string,
    lockedTargetId: string | null,
    nowMs: number,
    dt: number,
    enableAtmospheric: boolean,
    cameraZoom = 0.75
  ): void {
    this.ensureWeather(terrain);

    ctx.save();
    ctx.fillStyle = '#040811';
    ctx.fillRect(0, 0, viewW, viewH);

    const zoom = Math.max(0.62, Math.min(0.9, cameraZoom));
    const worldViewW = viewW / zoom;
    const worldViewH = viewH / zoom;
    const camLeft = cameraX - worldViewW / 2;
    const camTop = cameraY - worldViewH / 2;
    ctx.translate(viewW / 2, viewH / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-cameraX, -cameraY);

    // 1. Cached normal-mapped Terrain Bitmap (never regenerated per frame)
    if (terrain.terrainCanvas) {
      ctx.drawImage(terrain.terrainCanvas, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    }

    // 2. Destructible Terrain Crater & Scorch Overlay
    if (terrain.decalCanvas) {
      ctx.drawImage(terrain.decalCanvas, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    }

    // 3. Animated Arena Atmosphere Shimmer (lava pulse, ocean sheen, cosmic warp)
    this.drawArenaOverlays(ctx, terrain.arenaId, camLeft, camTop, viewW, viewH, nowMs);

    // 4. Elevated Obstacle Relief Highlights (viewport-culled)
    this.drawObstacles(ctx, terrain.obstacles, camLeft, camTop, viewW, viewH, terrain.arenaId);

    // 5. Arena Border Perimeter Grid
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
    ctx.lineWidth = 6;
    ctx.strokeRect(24, 24, WORLD_WIDTH - 48, WORLD_HEIGHT - 48);

    // 6. Item Drops (Regular, Rare, Anomaly, DIVINE, EVIL, and MBG TRAY)
    for (const item of items) {
      if (
        item.x < camLeft - 120 ||
        item.x > camLeft + viewW + 120 ||
        item.y < camTop - 120 ||
        item.y > camTop + viewH + 120
      ) {
        continue;
      }
      this.drawItemDrop(ctx, item, planes, nowMs);
    }

    // 7. Projectiles & Missiles
    for (const proj of projectiles) {
      if (
        proj.x < camLeft - 80 ||
        proj.x > camLeft + viewW + 80 ||
        proj.y < camTop - 80 ||
        proj.y > camTop + viewH + 80
      ) {
        continue;
      }
      this.drawProjectile(ctx, proj, nowMs);
    }

    // 8. Aircraft Drop Shadows (sun from NW -> shadow offset SE)
    for (const plane of planes) {
      if (!plane.alive) continue;
      if (
        plane.x < camLeft - 160 ||
        plane.x > camLeft + viewW + 160 ||
        plane.y < camTop - 160 ||
        plane.y > camTop + viewH + 160
      ) {
        continue;
      }
      this.drawPlaneShadow(ctx, plane, nowMs);
    }

    // 9. Aircraft Sprites, Auras, Shields & Health/Armor HUD Plates
    for (const plane of planes) {
      if (!plane.alive) continue;
      if (
        plane.x < camLeft - 160 ||
        plane.x > camLeft + viewW + 160 ||
        plane.y < camTop - 160 ||
        plane.y > camTop + viewH + 160
      ) {
        continue;
      }
      this.drawPlane(ctx, plane, plane.id === humanId, plane.id === lockedTargetId, nowMs);
    }

    // 10. Pooled Explosion / Debris / Smoke Particles
    for (let i = 0; i < particles.items.length; i++) {
      const p = particles.items[i];
      if (!p.active) continue;
      if (p.x < camLeft - 60 || p.x > camLeft + viewW + 60 || p.y < camTop - 60 || p.y > camTop + viewH + 60) {
        continue;
      }
      const lifeRatio = Math.max(0, p.life / p.maxLife);
      const particleRadius = p.size * (0.5 + 0.7 * (1 - lifeRatio));
      ctx.globalAlpha = p.alpha * lifeRatio;
      ctx.globalCompositeOperation = 'lighter';
      ctx.shadowColor = p.color;
      ctx.shadowBlur = Math.min(18, particleRadius * 2.4);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, particleRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.8, particleRadius * 0.32), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;

    // 11. Parallax High-Altitude Cloud Shadows / Drifting Mist
    if (enableAtmospheric) {
      for (const c of this.clouds) {
        c.x = (c.x + 14 * dt) % WORLD_WIDTH;
        c.y = (c.y + 6 * dt) % WORLD_HEIGHT;
        if (
          c.x < camLeft - c.r ||
          c.x > camLeft + viewW + c.r ||
          c.y < camTop - c.r ||
          c.y > camTop + viewH + c.r
        ) {
          continue;
        }
        const grad = ctx.createRadialGradient(c.x, c.y, c.r * 0.1, c.x, c.y, c.r);
        const cloudRgb = terrain.arenaId === 'VOLCANIC_HELL' ? '60, 30, 26' : '226, 238, 252';
        grad.addColorStop(0, `rgba(${cloudRgb}, ${c.alpha})`);
        grad.addColorStop(1, `rgba(${cloudRgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();

    // Smart Combat Camera: edge arrows keep off-screen enemies discoverable without forcing radar use.
    const offscreenEnemies = planes
      .filter((p) => p.id !== humanId && p.alive)
      .map((p) => ({ plane: p, dx: (p.x - cameraX) * zoom, dy: (p.y - cameraY) * zoom }))
      .filter((v) => Math.abs(v.dx) > viewW / 2 - 28 || Math.abs(v.dy) > viewH / 2 - 28)
      .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))
      .slice(0, 8);

    for (const entry of offscreenEnemies) {
      const angle = Math.atan2(entry.dy, entry.dx);
      const edgeX = Math.max(22, Math.min(viewW - 22, viewW / 2 + Math.cos(angle) * (viewW / 2 - 24)));
      const edgeY = Math.max(22, Math.min(viewH - 22, viewH / 2 + Math.sin(angle) * (viewH / 2 - 24)));
      const isBoss = entry.plane.id === roomEvents.activeMbgBossId || entry.plane.id === roomEvents.activeEvilBossId;
      ctx.save();
      ctx.translate(edgeX, edgeY);
      ctx.rotate(angle);
      ctx.globalAlpha = isBoss ? 1 : 0.78;
      ctx.fillStyle = isBoss ? '#fbbf24' : '#fb5368';
      ctx.shadowColor = ctx.fillStyle as string;
      ctx.shadowBlur = isBoss ? 15 : 8;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-7, -6);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-7, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 12. Screen-Space Dynamic Weather Particles (Rain, Snow, Sandstorm, Embers, Spores)
    if (enableAtmospheric) {
      this.drawWeatherScreenSpace(ctx, viewW, viewH, terrain, dt);
    }

    // 13. Divine / Evil Screen Edge Vignette
    const human = planes.find((p) => p.id === humanId);
    if (human && human.divineUntil > nowMs) {
      const vg = ctx.createRadialGradient(viewW / 2, viewH / 2, viewW * 0.25, viewW / 2, viewH / 2, viewW * 0.65);
      vg.addColorStop(0, 'rgba(250, 204, 21, 0)');
      vg.addColorStop(1, 'rgba(250, 204, 21, 0.22)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, viewW, viewH);
    } else if (roomEvents.activeEvilBossId) {
      const vg = ctx.createRadialGradient(viewW / 2, viewH / 2, viewW * 0.28, viewW / 2, viewH / 2, viewW * 0.65);
      vg.addColorStop(0, 'rgba(220, 38, 38, 0)');
      vg.addColorStop(1, 'rgba(185, 28, 28, 0.24)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, viewW, viewH);
    }
  }

  private drawArenaOverlays(
    ctx: CanvasRenderingContext2D,
    arenaId: ArenaId,
    camLeft: number,
    camTop: number,
    viewW: number,
    viewH: number,
    nowMs: number
  ): void {
    const pulse = Math.sin(nowMs * 0.0025) * 0.5 + 0.5;
    if (arenaId === 'COSMIC_ANOMALY') {
      const cx = WORLD_WIDTH * 0.5;
      const cy = WORLD_HEIGHT * 0.5;
      if (cx > camLeft - 400 && cx < camLeft + viewW + 400 && cy > camTop - 400 && cy < camTop + viewH + 400) {
        const g = ctx.createRadialGradient(cx, cy, 20, cx, cy, 320);
        g.addColorStop(0, `rgba(192, 132, 252, ${0.14 + pulse * 0.1})`);
        g.addColorStop(0.5, 'rgba(56, 189, 248, 0.08)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, 320, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (arenaId === 'VOLCANIC_HELL') {
      const cx = WORLD_WIDTH * 0.5;
      const cy = WORLD_HEIGHT * 0.5;
      const g = ctx.createRadialGradient(cx, cy, 40, cx, cy, 420);
      g.addColorStop(0, `rgba(251, 146, 60, ${0.15 + pulse * 0.1})`);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, 420, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawObstacles(
    ctx: CanvasRenderingContext2D,
    obstacles: ObstacleEntity[],
    camLeft: number,
    camTop: number,
    viewW: number,
    viewH: number,
    arenaId: ArenaId
  ): void {
    for (const obs of obstacles) {
      if (
        obs.x + obs.radius < camLeft - 40 ||
        obs.x - obs.radius > camLeft + viewW + 40 ||
        obs.y + obs.radius < camTop - 40 ||
        obs.y - obs.radius > camTop + viewH + 40
      ) {
        continue;
      }
      ctx.save();
      // Subtle relief contour ring so pilots clearly read obstacle collision radius from top-down view
      ctx.strokeStyle =
        arenaId === 'URBAN_COMBAT'
          ? 'rgba(56, 189, 248, 0.25)'
          : arenaId === 'COSMIC_ANOMALY'
            ? 'rgba(192, 132, 252, 0.3)'
            : 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(obs.x, obs.y, obs.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawItemDrop(
    ctx: CanvasRenderingContext2D,
    item: ItemDropEntity,
    planes: PlaneEntity[],
    nowMs: number
  ): void {
    const t = nowMs * 0.004;
    ctx.save();
    ctx.translate(item.x, item.y);

    if (item.type === 'MBG_TRAY') {
      // Magnetic tether line to chased bot
      if (item.magnetTargetId) {
        const target = planes.find((p) => p.id === item.magnetTargetId && p.alive);
        if (target) {
          ctx.save();
          ctx.strokeStyle = 'rgba(250, 204, 21, 0.48)';
          ctx.lineWidth = 2;
          ctx.setLineDash([7, 6]);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(target.x - item.x, target.y - item.y);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Pulsing magnetic waves
      const pulse = ((nowMs % 1000) / 1000);
      ctx.strokeStyle = `rgba(250, 204, 21, ${0.75 * (1 - pulse)})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 24 + pulse * 26, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(t * 0.9);
      // Stainless MBG food tray (recognizable top-down!)
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-22, -16, 44, 32, 5);
      ctx.fill();
      ctx.stroke();

      // Tray compartments: Nasi (white), Lauk (amber/brown), Sayur (green), Fruit (pink/coral)
      ctx.fillStyle = '#f8fafc'; // Nasi
      ctx.fillRect(-18, -12, 16, 12);
      ctx.fillStyle = '#d97706'; // Lauk
      ctx.fillRect(2, -12, 16, 12);
      ctx.fillStyle = '#22c55e'; // Sayur
      ctx.fillRect(-18, 2, 16, 10);
      ctx.fillStyle = '#fb7185'; // Sambal/buah
      ctx.fillRect(2, 2, 16, 10);

      ctx.rotate(-t * 0.9);
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fde047';
      ctx.fillText('MBG TRAY [BOT]', 0, -24);
      ctx.restore();
      return;
    }

    // Standard, Rare, Anomaly, Divine, Evil Drops
    const color =
      item.category === 'DIVINE'
        ? '#fde047'
        : item.category === 'EVIL'
          ? '#ef4444'
          : item.category === 'ANOMALY'
            ? '#c084fc'
            : item.category === 'RARE'
              ? '#38bdf8'
              : '#34d399';

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 17 + Math.sin(t * 2) * 3, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Inner emblem
    ctx.rotate(t * 0.6);
    ctx.fillStyle = color;
    ctx.fillRect(-7, -7, 14, 14);
    ctx.rotate(-t * 0.6);

    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(item.label.toUpperCase(), 0, -22);
    ctx.restore();
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, proj: ProjectileEntity, nowMs: number): void {
    const speed = Math.hypot(proj.vx, proj.vy);
    const ang = Math.atan2(proj.vy, proj.vx);
    const pulse = 0.88 + 0.12 * Math.sin(nowMs * 0.025 + proj.x * 0.01);
    const isHeavy = proj.isMissile || proj.weaponType === 'BLACK_HOLE';
    const trailLength = Math.min(isHeavy ? 76 : 48, (isHeavy ? 34 : 18) + speed * 0.025);

    ctx.save();
    ctx.translate(proj.x, proj.y);
    ctx.rotate(ang);
    ctx.globalCompositeOperation = 'lighter';

    if (proj.weaponType === 'BLACK_HOLE') {
      const r = 17 * pulse;
      const halo = ctx.createRadialGradient(0, 0, r * 0.25, 0, 0, r * 2.8);
      halo.addColorStop(0, 'rgba(255,255,255,0.95)');
      halo.addColorStop(0.18, 'rgba(192,132,252,0.9)');
      halo.addColorStop(0.55, 'rgba(126,34,206,0.42)');
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, r * 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#090514';
      ctx.strokeStyle = '#e9d5ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // Directional volumetric trail with a hot white core and colored bloom.
      const tail = ctx.createLinearGradient(-trailLength, 0, 5, 0);
      tail.addColorStop(0, 'rgba(255,255,255,0)');
      tail.addColorStop(0.24, proj.color + '18');
      tail.addColorStop(0.68, proj.color + '88');
      tail.addColorStop(0.92, proj.color);
      tail.addColorStop(1, '#ffffff');
      ctx.shadowColor = proj.color;
      ctx.shadowBlur = isHeavy ? 28 : 19;
      ctx.fillStyle = tail;
      ctx.beginPath();
      ctx.moveTo(-trailLength, isHeavy ? -5 : -3);
      ctx.quadraticCurveTo(-trailLength * 0.35, - (isHeavy ? 9 : 5), 7, - (isHeavy ? 3.5 : 1.8));
      ctx.lineTo(7, isHeavy ? 3.5 : 1.8);
      ctx.quadraticCurveTo(-trailLength * 0.35, isHeavy ? 9 : 5, -trailLength, isHeavy ? 5 : 3);
      ctx.closePath();
      ctx.fill();

      if (proj.isMissile) {
        // Hot exhaust plume, layered to give the missile depth and thrust.
        const flame = ctx.createLinearGradient(-25, 0, 4, 0);
        flame.addColorStop(0, 'rgba(255,80,20,0)');
        flame.addColorStop(0.45, '#ff6b22');
        flame.addColorStop(0.78, '#fff1a8');
        flame.addColorStop(1, '#ffffff');
        ctx.fillStyle = flame;
        ctx.shadowBlur = 24;
        ctx.beginPath();
        ctx.moveTo(-25, 0);
        ctx.quadraticCurveTo(-15, -8 * pulse, 1, -3.5);
        ctx.lineTo(1, 3.5);
        ctx.quadraticCurveTo(-15, 8 * pulse, -25, 0);
        ctx.fill();

        const body = ctx.createLinearGradient(0, -5, 0, 5);
        body.addColorStop(0, '#ffffff');
        body.addColorStop(0.28, '#dbeafe');
        body.addColorStop(0.62, proj.color);
        body.addColorStop(1, '#172554');
        ctx.globalCompositeOperation = 'source-over';
        ctx.shadowBlur = 8;
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.moveTo(-15, 0);
        ctx.lineTo(-7, -4.8);
        ctx.lineTo(12, -3.2);
        ctx.lineTo(16, 0);
        ctx.lineTo(12, 3.2);
        ctx.lineTo(-7, 4.8);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(4, -1.1, 7, 2.2);
      } else {
        // Plasma/energy bolt: luminous shaft, white centerline and a forward flare.
        const shaft = ctx.createLinearGradient(0, -5, 0, 5);
        shaft.addColorStop(0, 'rgba(255,255,255,0.18)');
        shaft.addColorStop(0.25, proj.color);
        shaft.addColorStop(0.5, '#ffffff');
        shaft.addColorStop(0.72, proj.color);
        shaft.addColorStop(1, 'rgba(255,255,255,0.12)');
        ctx.fillStyle = shaft;
        ctx.shadowBlur = 22;
        ctx.beginPath();
        ctx.roundRect(-11, -3.4, 23, 6.8, 3);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.shadowBlur = 13;
        ctx.fillRect(0, -1.1, 13, 2.2);
      }

      const flare = ctx.createRadialGradient(13, 0, 0, 13, 0, isHeavy ? 17 : 11);
      flare.addColorStop(0, 'rgba(255,255,255,1)');
      flare.addColorStop(0.22, proj.color);
      flare.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = flare;
      ctx.beginPath();
      ctx.arc(13, 0, isHeavy ? 17 : 11, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawPlaneShadow(ctx: CanvasRenderingContext2D, plane: PlaneEntity, nowMs: number): void {
    const spec = AIRCRAFT_CATALOG[plane.aircraftId];
    const scale = this.getPlaneScale(plane, nowMs);
    const boostOffset = plane.boostActiveUntil > nowMs ? 36 : 24;

    ctx.save();
    ctx.translate(plane.x + boostOffset, plane.y + boostOffset);
    ctx.rotate(((plane.headingDeg + 90 + spec.baseRotationOffsetDeg) * Math.PI) / 180);
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#020617';
    ctx.beginPath();
    ctx.ellipse(0, 0, 26 * scale, 32 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private getPlaneScale(plane: PlaneEntity, nowMs: number): number {
    if (plane.isEvilBoss) return 1.85;
    if (plane.isMbgBotBoss) return 1.75;
    if (plane.transformUntil > nowMs) {
      switch (plane.transformForm) {
        case 'GIANT_FORM':
          return 1.65;
        case 'MINI_FORM':
          return 0.62;
        case 'MBG_FORM':
          return 1.25;
        case 'BOAT_FORM':
          return 1.2;
        default:
          return 1.05;
      }
    }
    return 1.0;
  }

  private drawPlane(
    ctx: CanvasRenderingContext2D,
    plane: PlaneEntity,
    isSelf: boolean,
    isLocked: boolean,
    nowMs: number
  ): void {
    const spec = AIRCRAFT_CATALOG[plane.aircraftId];
    const scale = this.getPlaneScale(plane, nowMs);
    const radius = 32 * scale;
    const teamColor = plane.team !== 0 ? TEAM_META[plane.team].hex : spec.accentHex;

    ctx.save();
    ctx.translate(plane.x, plane.y);

    // Divine 3s Golden Aura & Energy Wings
    if (plane.divineUntil > nowMs) {
      const pulse = 1 + 0.14 * Math.sin(nowMs * 0.025);
      ctx.save();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.45 * pulse, 0, Math.PI * 2);
      ctx.stroke();

      // Energy wings
      ctx.rotate(((plane.headingDeg + 90) * Math.PI) / 180);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.38)';
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(-radius * 1.9, -18);
      ctx.lineTo(-radius * 1.5, 22);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(radius * 1.9, -18);
      ctx.lineTo(radius * 1.5, 22);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Evil Cosmic Boss (3s) Black-Crimson Aura
    if (plane.isEvilBoss) {
      const pulse = 1 + 0.12 * Math.sin(nowMs * 0.03);
      ctx.save();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 4;
      ctx.fillStyle = 'rgba(15, 5, 10, 0.45)';
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.35 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // MBG Bot Boss (4s) Chaos Ring
    if (plane.isMbgBotBoss) {
      ctx.save();
      ctx.rotate(nowMs * 0.006);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 3.5;
      ctx.setLineDash([12, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Energy Shield Dome
    if (plane.shieldActiveUntil > nowMs) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Target Lock Reticle
    if (isLocked) {
      ctx.save();
      ctx.rotate(nowMs * 0.003);
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 2;
      const r = radius * 1.35;
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    }

    // Draw Aircraft Sprite (authentic PNG preserved!)
    ctx.save();
    // Standard canvas sprite faces UP (-Y = -90deg), so +90 aligns sprite top with headingDeg=0 (+X)
    ctx.rotate(((plane.headingDeg + 90 + spec.baseRotationOffsetDeg) * Math.PI) / 180);

    // Thruster flame
    const boosting = plane.boostActiveUntil > nowMs || plane.divineUntil > nowMs;
    const speed = Math.hypot(plane.vx, plane.vy);
    if (speed > 40 || boosting) {
      const flameLen = (boosting ? 32 : 16) + Math.sin(nowMs * 0.06) * 5;
      ctx.fillStyle = boosting ? '#38bdf8' : '#fb923c';
      ctx.beginPath();
      ctx.moveTo(-6 * scale, 22 * scale);
      ctx.lineTo(6 * scale, 22 * scale);
      ctx.lineTo(0, (22 + flameLen) * scale);
      ctx.closePath();
      ctx.fill();
    }

    let img: HTMLImageElement | null = null;
    if (plane.isMbgBotBoss && plane.transformForm === 'MBG_BOT_BOSS_BADAK') {
      img = this.atlas.getBadak();
    } else if (plane.isMbgBotBoss && plane.transformForm === 'MBG_BOT_BOSS_PIRATE') {
      img = this.atlas.getAircraft('SKY_PIRATE');
    } else if (plane.isMbgBotBoss && plane.transformForm === 'MBG_BOT_BOSS_ROMULAN') {
      img = this.atlas.getAircraft('ROMULAN_NIGHTMARE');
    } else if (plane.isMbgBotBoss && plane.transformForm === 'MBG_BOT_BOSS_FORTRESS') {
      img = this.atlas.getAircraft('MBG_FLYING_CAFETERIA');
    } else {
      img = this.atlas.getAircraft(plane.aircraftId);
    }

    const drawSize = 68 * scale;
    if (img) {
      ctx.drawImage(img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    } else {
      // Vector fallback only while image loads
      ctx.fillStyle = teamColor;
      ctx.beginPath();
      ctx.moveTo(0, -drawSize * 0.45);
      ctx.lineTo(drawSize * 0.35, drawSize * 0.35);
      ctx.lineTo(0, drawSize * 0.18);
      ctx.lineTo(-drawSize * 0.35, drawSize * 0.35);
      ctx.closePath();
      ctx.fill();
    }

    // Glowing eyes on Cosmic Boss
    if (plane.isEvilBoss) {
      ctx.fillStyle = '#ff1e42';
      ctx.beginPath();
      ctx.arc(-6 * scale, -10 * scale, 3 * scale, 0, Math.PI * 2);
      ctx.arc(6 * scale, -10 * scale, 3 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Overhead Callsign + HP + Armor Bar (non-hue-only affordance)
    const barW = 54 * Math.min(1.4, scale);
    const topY = -radius - 22;

    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = isSelf ? '#22d3ee' : plane.isMbgBotBoss || plane.isEvilBoss ? '#fde047' : teamColor;
    const prefix = plane.isMbgBotBoss ? '[BOSS] ' : plane.isEvilBoss ? '[COSMIC] ' : plane.team !== 0 ? `[${TEAM_META[plane.team].short}] ` : '';
    ctx.fillText(`${prefix}${plane.callsign}`, 0, topY - 6);

    // HP Bar
    ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
    ctx.fillRect(-barW / 2, topY, barW, 5);
    ctx.fillStyle = plane.damageStage === 'CRITICAL' ? '#ef4444' : '#22c55e';
    ctx.fillRect(-barW / 2, topY, barW * Math.max(0, Math.min(1, plane.hp / Math.max(1, plane.maxHp))), 5);

    // Armor Bar
    ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
    ctx.fillRect(-barW / 2, topY + 6, barW, 3.5);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-barW / 2, topY + 6, barW * Math.max(0, Math.min(1, plane.armor / Math.max(1, plane.maxArmor))), 3.5);

    ctx.restore();
  }

  private drawWeatherScreenSpace(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    terrain: TerrainBundle,
    dt: number
  ): void {
    const w = terrain.weather;
    ctx.save();
    for (let i = 0; i < this.weatherDrops.length; i++) {
      const d = this.weatherDrops[i];
      d.x = (d.x + w.windX * d.speedMult * dt + viewW) % viewW;
      d.y = (d.y + w.windY * d.speedMult * dt + viewH) % viewH;

      if (w.kind === 'RAIN' || w.kind === 'MONSOON' || w.kind === 'SQUALL') {
        ctx.strokeStyle = w.color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + w.windX * 0.04, d.y + w.windY * 0.04);
        ctx.stroke();
      } else {
        ctx.fillStyle = i % 3 === 0 ? w.secondaryColor : w.color;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  renderMinimap(
    ctx: CanvasRenderingContext2D,
    size: number,
    terrain: TerrainBundle,
    planes: PlaneEntity[],
    items: ItemDropEntity[],
    humanId: string
  ): void {
    ctx.clearRect(0, 0, size, size);
    if (terrain.terrainCanvas) {
      ctx.globalAlpha = 0.72;
      ctx.drawImage(terrain.terrainCanvas, 0, 0, size, size);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, size, size);
    }

    const sx = size / WORLD_WIDTH;
    const sy = size / WORLD_HEIGHT;

    for (const item of items) {
      ctx.fillStyle =
        item.type === 'MBG_TRAY'
          ? '#fbbf24'
          : item.type === 'DIVINE_DROP'
            ? '#fef08a'
            : item.type === 'EVIL_DROP'
              ? '#ef4444'
              : '#34d399';
      ctx.fillRect(item.x * sx - 1.5, item.y * sy - 1.5, 3, 3);
    }

    for (const p of planes) {
      if (!p.alive) continue;
      ctx.fillStyle =
        p.id === humanId
          ? '#22d3ee'
          : p.isMbgBotBoss || p.isEvilBoss
            ? '#fde047'
            : p.team !== 0
              ? TEAM_META[p.team].hex
              : '#fb7185';
      const r = p.id === humanId || p.isMbgBotBoss || p.isEvilBoss ? 4 : 2.5;
      ctx.beginPath();
      ctx.arc(p.x * sx, p.y * sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
