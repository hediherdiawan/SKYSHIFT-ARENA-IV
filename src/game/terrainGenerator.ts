import {
  ArenaId,
  GraphicsQuality,
  ObstacleEntity,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../shared/types.ts';

export const QUALITY_TEX_SIZE: Record<GraphicsQuality, number> = {
  LOW: 512,
  MEDIUM: 768,
  HIGH: 1024,
  ULTRA: 1408,
};

export interface WeatherParticleConfig {
  kind: 'MIST' | 'RAIN' | 'MONSOON' | 'SMOKE' | 'SAND' | 'EMBERS' | 'SNOW' | 'SOOT' | 'SQUALL' | 'SPORES';
  count: number;
  windX: number;
  windY: number;
  color: string;
  secondaryColor: string;
}

export interface TerrainBundle {
  arenaId: ArenaId;
  seed: number;
  texSize: number;
  heights: Float32Array;
  obstacles: ObstacleEntity[];
  weather: WeatherParticleConfig;
  terrainCanvas: HTMLCanvasElement | null;
  decalCanvas: HTMLCanvasElement | null;
}

function hash2d(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);

  const v00 = hash2d(ix, iy, seed);
  const v10 = hash2d(ix + 1, iy, seed);
  const v01 = hash2d(ix, iy + 1, seed);
  const v11 = hash2d(ix + 1, iy + 1, seed);

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fy);
}

export function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / Math.max(0.0001, norm);
}

export function ridgedFbm(x: number, y: number, seed: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, y * freq, seed + i * 47);
    const r = 1 - Math.abs(n * 2 - 1);
    sum += r * r * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.08;
  }
  return sum / Math.max(0.0001, norm);
}

export function computeArenaHeight(arena: ArenaId, nx: number, ny: number, seed: number): number {
  const warpX = fbm(nx * 3.1, ny * 3.1, seed + 101, 3) * 0.08;
  const warpY = fbm(nx * 3.1 + 7.2, ny * 3.1 + 3.4, seed + 202, 3) * 0.08;
  const wx = nx + warpX;
  const wy = ny + warpY;

  switch (arena) {
    case 'MOUNTAIN_WARFARE': {
      const ridge1 = ridgedFbm(wx * 4.4, wy * 4.4, seed, 5);
      const valley = fbm(nx * 2.4, ny * 2.4, seed + 17, 4);
      const riverCenter = 0.5 + 0.16 * Math.sin(nx * 7.2 + 0.6);
      const riverDist = Math.abs(ny - riverCenter);
      const riverCarve = riverDist < 0.048 ? (1 - riverDist / 0.048) * 0.48 : 0;
      return clamp01(ridge1 * 0.72 + valley * 0.34 - riverCarve);
    }

    case 'TROPICAL_ISLAND': {
      const dx = nx - 0.52;
      const dy = ny - 0.5;
      const mainIsland = clamp01(1 - Math.hypot(dx, dy) * 2.1);
      const subIsland = clamp01(1 - Math.hypot(nx - 0.22, ny - 0.27) * 3.6);
      const atoll = clamp01(1 - Math.hypot(nx - 0.8, ny - 0.76) * 4.1);
      const base = Math.max(mainIsland, subIsland, atoll);
      const detail = fbm(wx * 5.8, wy * 5.8, seed, 4);
      const ridge = ridgedFbm(wx * 6.4, wy * 6.4, seed + 9, 3);
      return clamp01(base * 0.76 + detail * 0.32 + ridge * 0.14 - 0.14);
    }

    case 'DENSE_JUNGLE': {
      const canopy = fbm(nx * 18, ny * 18, seed + 55, 3);
      const crowns = ridgedFbm(nx * 11, ny * 11, seed + 88, 3);
      const hills = fbm(wx * 3.2, wy * 3.2, seed, 4);
      const riverCurve = 0.48 + 0.21 * Math.sin(nx * 6.5) + 0.06 * Math.cos(ny * 9);
      const rDist = Math.abs(ny - riverCurve);
      const river = rDist < 0.055 ? (1 - rDist / 0.055) * 0.62 : 0;
      // Ancient temple ruin clearing near center-east
      const temple = Math.max(Math.abs(nx - 0.66), Math.abs(ny - 0.44)) < 0.055 ? 0.58 : 0;
      return clamp01(Math.max(hills * 0.45 + canopy * 0.32 + crowns * 0.23, temple) - river);
    }

    case 'URBAN_COMBAT': {
      const gx = (nx * 14) % 1;
      const gy = (ny * 14) % 1;
      const bx = Math.floor(nx * 14);
      const by = Math.floor(ny * 14);
      const canal = Math.abs(nx - 0.5) < 0.042;
      const bridge = Math.abs(ny - 0.35) < 0.025 || Math.abs(ny - 0.7) < 0.025;
      if (canal && !bridge) return 0.07;
      const road = gx < 0.16 || gy < 0.16;
      if (road) return 0.18;
      const blockHash = hash2d(bx, by, seed);
      const inner = gx > 0.24 && gx < 0.9 && gy > 0.24 && gy < 0.9;
      if (inner && blockHash > 0.34) {
        return clamp01(0.48 + blockHash * 0.48);
      }
      return 0.25 + fbm(nx * 24, ny * 24, seed, 2) * 0.06;
    }

    case 'DESERT_CANYON': {
      const dunePhase = nx * 16 + fbm(nx * 3.4, ny * 3.4, seed, 3) * 4.8;
      const dune = Math.pow(Math.sin(dunePhase) * 0.5 + 0.5, 1.35);
      const canyonNoise = ridgedFbm(wx * 3.6, wy * 3.6, seed + 55, 4);
      // Terraced mesa stepping
      const terraced = Math.floor(canyonNoise * 6) / 6;
      const gorge = Math.abs(ny - (0.35 + 0.18 * Math.cos(nx * 5.2))) < 0.05 ? 0.22 : 0;
      return clamp01(dune * 0.42 + terraced * 0.42 + canyonNoise * 0.24 - gorge);
    }

    case 'VOLCANIC_HELL': {
      const ridge = ridgedFbm(wx * 5.0, wy * 5.0, seed, 5);
      const crack = Math.abs(fbm(wx * 5.5, wy * 5.5, seed + 31, 4) - 0.5);
      const caldera = Math.hypot(nx - 0.5, ny - 0.5);
      if (caldera < 0.12 || crack < 0.03) return 0.05;
      const rim = caldera < 0.22 ? (1 - Math.abs(caldera - 0.17) / 0.05) * 0.32 : 0;
      return clamp01(0.28 + ridge * 0.62 + rim);
    }

    case 'ARCTIC_STORM': {
      const glacier = ridgedFbm(wx * 4.0, wy * 4.0, seed, 4);
      const drifts = fbm(nx * 8 + ny * 2.5, ny * 4.5, seed + 19, 3);
      const crevasse = Math.abs(fbm(wx * 6.2, wy * 6.2, seed + 77, 3) - 0.5);
      if (crevasse < 0.028) return 0.09;
      return clamp01(glacier * 0.58 + drifts * 0.42);
    }

    case 'INDUSTRIAL_RUINS': {
      const gx = (nx * 10) % 1;
      const gy = (ny * 10) % 1;
      const cellHash = hash2d(Math.floor(nx * 10), Math.floor(ny * 10), seed + 12);
      const rail = Math.abs(ny - 0.48) < 0.02 || Math.abs(nx - 0.32) < 0.018;
      if (rail) return 0.21;
      // Cylindrical refinery storage tanks
      const tankDist = Math.hypot(gx - 0.5, gy - 0.5);
      if (cellHash > 0.62 && tankDist < 0.28) return 0.78;
      // Factory sheds
      if (cellHash > 0.28 && cellHash <= 0.62 && gx > 0.18 && gx < 0.84 && gy > 0.22 && gy < 0.78) {
        return 0.56 + (cellHash - 0.28) * 0.35;
      }
      return clamp01(0.18 + fbm(nx * 16, ny * 16, seed, 3) * 0.18);
    }

    case 'COASTAL_BATTLEFIELD': {
      const coastline = 0.4 + 0.09 * Math.sin(ny * 8.2) + fbm(nx * 4, ny * 4, seed, 3) * 0.08;
      const inland = nx - coastline;
      if (inland < 0) {
        return clamp01(0.28 + inland * 0.85 + fbm(nx * 10, ny * 10, seed + 5, 2) * 0.06);
      }
      const cliff = ridgedFbm(wx * 5.2, wy * 5.2, seed + 41, 4);
      const trench = Math.abs((nx * 18) % 1 - 0.5) < 0.08 && inland > 0.08 && inland < 0.25 ? -0.1 : 0;
      return clamp01(0.36 + Math.min(0.4, inland * 0.9) + cliff * 0.28 + trench);
    }

    case 'COSMIC_ANOMALY': {
      const voidBase = fbm(nx * 4.2, ny * 4.2, seed, 4) * 0.32;
      const asteroid = ridgedFbm(wx * 5.0, wy * 5.0, seed + 12, 4);
      const warp = clamp01(1 - Math.hypot(nx - 0.5, ny - 0.5) * 2.2) * 0.24;
      return clamp01(voidBase + (asteroid > 0.56 ? asteroid * 0.85 : 0.1) + warp);
    }
  }
}

function shadeBiomePixel(
  arena: ArenaId,
  h: number,
  shade: number,
  shadowFactor: number,
  micro: number,
  nx: number,
  ny: number
): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  let selfLit = false;

  switch (arena) {
    case 'MOUNTAIN_WARFARE':
      if (h < 0.2) {
        r = 22; g = 68; b = 108;
      } else if (h < 0.44) {
        r = 34 + micro * 18; g = 74 + micro * 26; b = 40;
      } else if (h < 0.68) {
        r = 86 + micro * 24; g = 84 + micro * 20; b = 74;
      } else if (h < 0.84) {
        r = 128; g = 126; b = 124;
      } else {
        r = 224; g = 234; b = 246;
      }
      break;

    case 'TROPICAL_ISLAND':
      if (h < 0.24) {
        r = 9; g = 50; b = 102;
      } else if (h < 0.34) {
        r = 20; g = 148; b = 166;
      } else if (h < 0.37) {
        r = 220; g = 238; b = 236; // surf foam edge
      } else if (h < 0.43) {
        r = 216; g = 194; b = 138;
      } else if (h < 0.74) {
        r = 26 + micro * 22; g = 108 + micro * 34; b = 46;
      } else {
        r = 94; g = 90; b = 82;
      }
      break;

    case 'DENSE_JUNGLE':
      if (h < 0.18) {
        r = 66; g = 56; b = 38; // muddy Amazon river
      } else if (h < 0.34) {
        r = 26; g = 68; b = 32;
      } else if (h < 0.56) {
        r = 32 + micro * 20; g = 96 + micro * 28; b = 38;
      } else if (Math.max(Math.abs(nx - 0.66), Math.abs(ny - 0.44)) < 0.055) {
        r = 134; g = 126; b = 108; // ancient stone ruin
      } else {
        r = 46 + micro * 24; g = 128 + micro * 30; b = 50;
      }
      break;

    case 'URBAN_COMBAT': {
      const gx = (nx * 14) % 1;
      const gy = (ny * 14) % 1;
      if (h < 0.12) {
        r = 14; g = 42; b = 74;
      } else if (h < 0.22) {
        const lane = Math.abs(gx - 0.08) < 0.012 || Math.abs(gy - 0.08) < 0.012;
        if (lane) {
          r = 185; g = 175; b = 115;
        } else {
          r = 36; g = 40; b = 48;
        }
      } else if (h < 0.42) {
        r = 58 + micro * 16; g = 62 + micro * 16; b = 68;
      } else {
        const roofTrim = gx < 0.28 || gy < 0.28;
        if (roofTrim) {
          r = 92; g = 104; b = 118;
        } else {
          r = 72 + h * 48; g = 78 + h * 48; b = 88 + h * 52;
        }
      }
      break;
    }

    case 'DESERT_CANYON':
      if (h < 0.28) {
        r = 128; g = 70; b = 46;
      } else if (h < 0.66) {
        r = 212 + micro * 18; g = 166 + micro * 12; b = 102;
      } else {
        r = 232; g = 192; b = 130;
      }
      break;

    case 'VOLCANIC_HELL':
      if (h < 0.11) {
        r = 255; g = 104 + micro * 86; b = 18;
        selfLit = true;
      } else if (h < 0.34) {
        r = 86; g = 34; b = 24;
      } else {
        r = 46 + h * 34; g = 40 + h * 24; b = 44 + h * 22;
      }
      break;

    case 'ARCTIC_STORM':
      if (h < 0.15) {
        r = 24; g = 72; b = 122;
      } else if (h < 0.48) {
        r = 148; g = 196; b = 232;
      } else {
        r = 226; g = 240; b = 252;
      }
      break;

    case 'INDUSTRIAL_RUINS':
      if (h < 0.24) {
        r = 44 + micro * 18; g = 46 + micro * 14; b = 48;
      } else if (h < 0.64) {
        r = 92 + micro * 20; g = 78 + micro * 14; b = 68; // rusted factory steel
      } else {
        r = 154; g = 162; b = 172; // refinery storage tanks
      }
      break;

    case 'COASTAL_BATTLEFIELD':
      if (h < 0.22) {
        r = 14; g = 52; b = 90;
      } else if (h < 0.3) {
        r = 24; g = 112; b = 136;
      } else if (h < 0.35) {
        r = 208; g = 224; b = 226;
      } else if (h < 0.44) {
        r = 196; g = 178; b = 132;
      } else if (h < 0.68) {
        r = 66 + micro * 20; g = 88 + micro * 24; b = 52;
      } else {
        r = 114; g = 110; b = 100;
      }
      break;

    case 'COSMIC_ANOMALY':
      if (h < 0.25) {
        r = 16 + micro * 24; g = 12 + micro * 16; b = 44 + micro * 46;
      } else if (h < 0.56) {
        r = 54; g = 34; b = 108;
      } else if (h < 0.78) {
        r = 92; g = 76; b = 136;
      } else {
        r = 170; g = 128; b = 255;
        selfLit = true;
      }
      break;
  }

  if (selfLit) {
    return [
      Math.min(255, Math.max(0, Math.round(r))),
      Math.min(255, Math.max(0, Math.round(g))),
      Math.min(255, Math.max(0, Math.round(b))),
    ];
  }

  const lit = shade * shadowFactor;
  return [
    Math.min(255, Math.max(0, Math.round(r * lit))),
    Math.min(255, Math.max(0, Math.round(g * lit))),
    Math.min(255, Math.max(0, Math.round(b * lit))),
  ];
}

export function getWeatherForArena(arena: ArenaId): WeatherParticleConfig {
  switch (arena) {
    case 'MOUNTAIN_WARFARE':
      return { kind: 'MIST', count: 65, windX: 48, windY: 16, color: 'rgba(226,238,255,0.22)', secondaryColor: 'rgba(148,163,184,0.16)' };
    case 'TROPICAL_ISLAND':
      return { kind: 'SQUALL', count: 95, windX: 110, windY: 220, color: 'rgba(186,230,253,0.45)', secondaryColor: 'rgba(255,255,255,0.2)' };
    case 'DENSE_JUNGLE':
      return { kind: 'MONSOON', count: 140, windX: 80, windY: 310, color: 'rgba(167,243,208,0.48)', secondaryColor: 'rgba(209,250,229,0.25)' };
    case 'URBAN_COMBAT':
      return { kind: 'SMOKE', count: 70, windX: 38, windY: -22, color: 'rgba(100,116,139,0.28)', secondaryColor: 'rgba(251,146,60,0.35)' };
    case 'DESERT_CANYON':
      return { kind: 'SAND', count: 130, windX: 290, windY: 65, color: 'rgba(253,224,148,0.42)', secondaryColor: 'rgba(217,119,6,0.22)' };
    case 'VOLCANIC_HELL':
      return { kind: 'EMBERS', count: 120, windX: 44, windY: -95, color: 'rgba(251,146,60,0.8)', secondaryColor: 'rgba(239,68,68,0.65)' };
    case 'ARCTIC_STORM':
      return { kind: 'SNOW', count: 160, windX: 260, windY: 180, color: 'rgba(241,245,249,0.75)', secondaryColor: 'rgba(186,230,253,0.4)' };
    case 'INDUSTRIAL_RUINS':
      return { kind: 'SOOT', count: 90, windX: 55, windY: -35, color: 'rgba(71,85,105,0.35)', secondaryColor: 'rgba(250,204,21,0.55)' };
    case 'COASTAL_BATTLEFIELD':
      return { kind: 'RAIN', count: 120, windX: 130, windY: 260, color: 'rgba(147,197,253,0.46)', secondaryColor: 'rgba(226,232,240,0.2)' };
    case 'COSMIC_ANOMALY':
      return { kind: 'SPORES', count: 100, windX: 28, windY: -28, color: 'rgba(192,132,252,0.7)', secondaryColor: 'rgba(56,189,248,0.55)' };
  }
}

export function extractObstaclesFromHeights(
  arena: ArenaId,
  heights: Float32Array,
  size: number
): ObstacleEntity[] {
  const obstacles: ObstacleEntity[] = [];
  const step = Math.max(8, Math.floor(size / 18));
  const minDistSq = 280 * 280;

  const threshold =
    arena === 'URBAN_COMBAT'
      ? 0.72
      : arena === 'INDUSTRIAL_RUINS'
        ? 0.7
        : arena === 'DENSE_JUNGLE'
          ? 0.84
          : arena === 'COSMIC_ANOMALY'
            ? 0.76
            : 0.82;

  const kind: ObstacleEntity['kind'] =
    arena === 'URBAN_COMBAT'
      ? 'BUILDING'
      : arena === 'VOLCANIC_HELL'
        ? 'VOLCANO'
        : arena === 'COSMIC_ANOMALY'
          ? 'ASTEROID'
          : arena === 'COASTAL_BATTLEFIELD'
            ? 'BUNKER'
            : arena === 'INDUSTRIAL_RUINS' || arena === 'DENSE_JUNGLE'
              ? 'RUIN'
              : 'PEAK';

  for (let py = step; py < size - step; py += step) {
    for (let px = step; px < size - step; px += step) {
      const h = heights[py * size + px];
      if (h < threshold) continue;
      const wx = (px / size) * WORLD_WIDTH;
      const wy = (py / size) * WORLD_HEIGHT;

      // Leave center spawn corridor clear
      if (Math.hypot(wx - WORLD_WIDTH * 0.5, wy - WORLD_HEIGHT * 0.5) < 340) continue;

      let tooClose = false;
      for (const o of obstacles) {
        const dx = wx - o.x;
        const dy = wy - o.y;
        if (dx * dx + dy * dy < minDistSq) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      obstacles.push({
        id: `obs_${obstacles.length}`,
        x: wx,
        y: wy,
        radius: 42 + (h - threshold) * 140,
        height: h,
        kind,
      });

      if (obstacles.length >= 22) return obstacles;
    }
  }

  return obstacles;
}

/**
 * Generates deterministic heightmap + normal-mapped terrain + cached offscreen canvas.
 * Safe in headless Node/Vitest environments (canvases are null when document is unavailable).
 */
export function generateArenaTerrain(
  arenaId: ArenaId,
  quality: GraphicsQuality = 'HIGH',
  seed = 4219
): TerrainBundle {
  const size = QUALITY_TEX_SIZE[quality];
  const heights = new Float32Array(size * size);

  for (let py = 0; py < size; py++) {
    const ny = py / size;
    for (let px = 0; px < size; px++) {
      const nx = px / size;
      heights[py * size + px] = computeArenaHeight(arenaId, nx, ny, seed);
    }
  }

  const obstacles = extractObstaclesFromHeights(arenaId, heights, size);
  const weather = getWeatherForArena(arenaId);

  if (typeof document === 'undefined') {
    return {
      arenaId,
      seed,
      texSize: size,
      heights,
      obstacles,
      weather,
      terrainCanvas: null,
      decalCanvas: null,
    };
  }

  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = size;
  terrainCanvas.height = size;
  const ctx = terrainCanvas.getContext('2d');

  const decalCanvas = document.createElement('canvas');
  decalCanvas.width = size;
  decalCanvas.height = size;

  if (ctx) {
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;

    // NW Sun Direction
    const lx = -0.62;
    const ly = -0.58;
    const lz = 0.52;

    const reliefStrength =
      arenaId === 'MOUNTAIN_WARFARE'
        ? 15.0
        : arenaId === 'URBAN_COMBAT'
          ? 16.5
          : arenaId === 'VOLCANIC_HELL'
            ? 13.5
            : arenaId === 'DESERT_CANYON'
              ? 11.5
              : arenaId === 'COSMIC_ANOMALY'
                ? 13.0
                : 10.5;

    for (let py = 0; py < size; py++) {
      const y0 = py > 0 ? py - 1 : 0;
      const y1 = py < size - 1 ? py + 1 : size - 1;
      const ny = py / size;

      for (let px = 0; px < size; px++) {
        const x0 = px > 0 ? px - 1 : 0;
        const x1 = px < size - 1 ? px + 1 : size - 1;
        const nx = px / size;

        const idx = py * size + px;
        const h = heights[idx];
        const hL = heights[py * size + x0];
        const hR = heights[py * size + x1];
        const hU = heights[y0 * size + px];
        const hD = heights[y1 * size + px];

        const dx = (hR - hL) * reliefStrength;
        const dy = (hD - hU) * reliefStrength;
        const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
        const normalX = -dx * invLen;
        const normalY = -dy * invLen;
        const normalZ = invLen;

        const dot = Math.min(1.18, Math.max(0.12, normalX * lx + normalY * ly + normalZ * lz));
        const ao = Math.min(1.08, Math.max(0.4, 0.46 + 0.56 * h));

        // Raycast directional shadow marching toward NW sun
        let shadowFactor = 1.0;
        for (let step = 1; step <= 6; step++) {
          const sx = Math.max(0, px - step * 2);
          const sy = Math.max(0, py - step * 2);
          const sh = heights[sy * size + sx];
          if (sh - h > 0.045 * step) {
            shadowFactor = 0.64;
            break;
          }
        }

        const micro = fbm(nx * 30, ny * 30, seed + 99, 2);
        const [r, g, b] = shadeBiomePixel(arenaId, h, dot * ao, shadowFactor, micro, nx, ny);

        const p = idx * 4;
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = 255;
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }

  return {
    arenaId,
    seed,
    texSize: size,
    heights,
    obstacles,
    weather,
    terrainCanvas,
    decalCanvas,
  };
}

/**
 * Stamps a realistic blast crater & scorch mark onto the destructible terrain decal layer.
 */
export function stampDestructibleCrater(
  bundle: TerrainBundle | null,
  worldX: number,
  worldY: number,
  worldRadius: number,
  isNuclear = false
): void {
  if (!bundle || !bundle.decalCanvas) return;
  const ctx = bundle.decalCanvas.getContext('2d');
  if (!ctx) return;

  const scaleX = bundle.texSize / WORLD_WIDTH;
  const scaleY = bundle.texSize / WORLD_HEIGHT;
  const cx = worldX * scaleX;
  const cy = worldY * scaleY;
  const r = Math.max(4, worldRadius * scaleX);

  ctx.save();
  // Outer blast scorch halo
  const grad = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 1.45);
  grad.addColorStop(0, isNuclear ? 'rgba(18, 14, 12, 0.88)' : 'rgba(15, 15, 18, 0.72)');
  grad.addColorStop(0.5, isNuclear ? 'rgba(65, 28, 12, 0.55)' : 'rgba(38, 32, 28, 0.42)');
  grad.addColorStop(0.82, 'rgba(20, 20, 24, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
  ctx.fill();

  // Inner crater depression with directional rim highlight
  ctx.strokeStyle = 'rgba(226, 204, 178, 0.28)';
  ctx.lineWidth = Math.max(1, r * 0.12);
  ctx.beginPath();
  ctx.arc(cx + r * 0.08, cy + r * 0.08, r * 0.52, -0.3, Math.PI * 0.9);
  ctx.stroke();

  if (isNuclear) {
    ctx.fillStyle = 'rgba(249, 115, 22, 0.35)';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.26, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
