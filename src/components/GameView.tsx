import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Flame,
  Heart,
  LogOut,
  Radio,
  Radar,
  Bot,
  Rocket,
  Shield,
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { ArenaRenderer } from '../game/arenaRenderer.ts';
import { AudioDirector } from '../game/audioDirector.ts';
import { LocalBattleSimulation } from '../game/localSimulation.ts';
import { TerrainBundle, generateArenaTerrain } from '../game/terrainGenerator.ts';
import {
  canFireMissile,
  getMissileCooldownRemainingMs,
  isFullUpgrade,
} from '../shared/rulesEngine.ts';
import {
  AIRCRAFT_CATALOG,
  AircraftId,
  ARENA_CATALOG,
  ArenaId,
  AutoControlSettings,
  DifficultyTier,
  FlightCommand,
  GAME_MODE_CATALOG,
  GameModeId,
  GraphicsQuality,
  ItemDropEntity,
  MISSILE_COOLDOWN_MS,
  ObstacleEntity,
  PlaneEntity,
  ProjectileEntity,
  RoomEventState,
  TEAM_META,
  TeamId,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../shared/types.ts';

export interface ActiveMatchLaunch {
  isMultiplayer: boolean;
  roomCode: string;
  userId: string;
  callsign: string;
  arenaId: ArenaId;
  modeId: GameModeId;
  aircraftId: AircraftId;
  team: TeamId;
  difficulty: DifficultyTier;
  botCount: number;
  friendlyFire: boolean;
  quality: GraphicsQuality;
}

interface GameViewProps {
  launch: ActiveMatchLaunch;
  audio: AudioDirector;
  onExitMatch: (summary: {
    score: number;
    kills: number;
    deaths: number;
    durationSeconds: number;
    unlockedDifficulty: DifficultyTier;
  }) => void;
}

export const GameView: React.FC<GameViewProps> = ({ launch, audio, onExitMatch }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);

  const [autoSettings, setAutoSettings] = useState<AutoControlSettings>({
    autoAim: true,
    aimAssistPercent: 75,
    autoEvade: false,
    autoHunt: false,
    autoShoot: false,
    shootIntensityPercent: 85,
  });
  const autoRef = useRef(autoSettings);
  autoRef.current = autoSettings;

  const [muted, setMuted] = useState(false);
  const [showUpgradeDrawer, setShowUpgradeDrawer] = useState(false);
  const [showAutoControls, setShowAutoControls] = useState(false);
  const [showMinimap, setShowMinimap] = useState(false);
  const [wsStatus, setWsStatus] = useState<'SOLO' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING'>(
    launch.isMultiplayer ? 'CONNECTING' : 'SOLO'
  );

  // HUD telemetry snapshot updated at ~15Hz for crisp React UI without frame drops
  const [hud, setHud] = useState({
    hp: 135,
    maxHp: 135,
    armor: 85,
    maxArmor: 85,
    energy: 100,
    isRecovering: false,
    isCollecting: false,
    isRegenHp: false,
    isRegenArmor: false,
    damageStage: 'HEALTHY',
    missileCdMs: 0,
    score: 0,
    kills: 0,
    deaths: 0,
    wave: 1,
    powerLv: 0,
    speedLv: 0,
    armorLv: 0,
    upgradePts: 2,
    unlockedDiff: launch.difficulty,
    roomDiff: launch.difficulty,
    team: launch.team,
    divineMs: 0,
    evilMs: 0,
    mbgBossMs: 0,
    teamScores: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 } as Record<TeamId, number>,
    banners: [] as Array<{ id: number; title: string; subtitle: string; tone: string }>,
    alivePlayers: 1,
    aliveBots: launch.botCount,
  });

  const simRef = useRef<LocalBattleSimulation | null>(null);
  const terrainRef = useRef<TerrainBundle | null>(null);
  const rendererRef = useRef<ArenaRenderer | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void>; addEventListener?: (type: 'release', listener: () => void) => void } | null>(null);

  // Live Multiplayer snapshot state
  const mpStateRef = useRef<{
    players: PlaneEntity[];
    bots: PlaneEntity[];
    projectiles: ProjectileEntity[];
    items: ItemDropEntity[];
    roomEvents: RoomEventState;
    teamScores: Record<TeamId, number>;
    normalizedDifficulty: DifficultyTier;
  } | null>(null);

  // Manual controls ref (keyboard + mouse + touch joysticks)
  const keysRef = useRef<Set<string>>(new Set());
  const mouseRef = useRef<{ x: number; y: number; leftDown: boolean; rightDown: boolean }>({
    x: 0,
    y: 0,
    leftDown: false,
    rightDown: false,
  });
  const touchButtonsRef = useRef({
    fire: false,
    missile: false,
    boost: false,
    shield: false,
    special: false,
  });
  const joystickMoveRef = useRef({ x: 0, y: 0, active: false });

  // Keep the phone display awake while the match is open (supported browsers only).
  useEffect(() => {
    let disposed = false;
    let requesting = false;

    const requestScreenWakeLock = async () => {
      if (disposed || requesting || document.visibilityState !== 'visible') return;
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener?: (type: 'release', listener: () => void) => void }> };
      };
      if (!nav.wakeLock) return;
      requesting = true;
      try {
        if (wakeLockRef.current) await wakeLockRef.current.release().catch(() => undefined);
        const lock = await nav.wakeLock.request('screen');
        if (disposed) {
          await lock.release().catch(() => undefined);
          return;
        }
        wakeLockRef.current = lock;
        lock.addEventListener?.('release', () => {
          if (wakeLockRef.current === lock) wakeLockRef.current = null;
        });
      } catch (error) {
        console.warn('Screen Wake Lock unavailable:', error);
      } finally {
        requesting = false;
      }
    };

    const releaseScreenWakeLock = () => {
      const lock = wakeLockRef.current;
      wakeLockRef.current = null;
      if (lock) void lock.release().catch(() => undefined);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void requestScreenWakeLock();
      else releaseScreenWakeLock();
    };
    const handleReturnToApp = () => {
      if (document.visibilityState === 'visible') void requestScreenWakeLock();
    };

    void requestScreenWakeLock();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleReturnToApp);
    window.addEventListener('pageshow', handleReturnToApp);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleReturnToApp);
      window.removeEventListener('pageshow', handleReturnToApp);
      releaseScreenWakeLock();
    };
  }, []);

  useEffect(() => {
    const terrain = generateArenaTerrain(launch.arenaId, launch.quality, 4219);
    terrainRef.current = terrain;
    rendererRef.current = new ArenaRenderer();

    const sim = new LocalBattleSimulation(
      {
        arenaId: launch.arenaId,
        modeId: launch.modeId,
        aircraftId: launch.aircraftId,
        callsign: launch.callsign,
        team: launch.team,
        difficulty: launch.difficulty,
        botCount: launch.botCount,
        friendlyFire: launch.friendlyFire,
      },
      terrain,
      audio,
      launch.isMultiplayer ? launch.userId : undefined
    );
    simRef.current = sim;
    audio.startMusic();

    const spec = AIRCRAFT_CATALOG[launch.aircraftId];
    sim.pushBanner(
      `${ARENA_CATALOG.find((a) => a.id === launch.arenaId)?.title || launch.arenaId}`,
      `${spec.displayName} · ${GAME_MODE_CATALOG[launch.modeId].title}`,
      'INFO',
      3200
    );

    // WebSocket Multiplayer connection + automatic reconnect
    let reconnectTimer: number | null = null;
    let closedByUser = false;
    let roomObstacles: ObstacleEntity[] = [];
    let roomFriendlyFire = launch.friendlyFire;

    const connectWs = () => {
      if (!launch.isMultiplayer || closedByUser) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsStatus('CONNECTED');
        ws.send(
          JSON.stringify({
            type: 'join_room',
            roomCode: launch.roomCode,
            userId: launch.userId,
            callsign: launch.callsign,
            aircraftId: launch.aircraftId,
            team: launch.team,
            unlockedDifficulty: launch.difficulty,
            selectedDifficulty: launch.difficulty,
            arenaId: launch.arenaId,
            modeId: launch.modeId,
            botCount: launch.botCount,
          })
        );
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data as string);
          if (msg.type === 'room_joined') {
            roomObstacles = msg.obstacles || [];
            roomFriendlyFire = msg.friendlyFire ?? launch.friendlyFire;
            mpStateRef.current = null;
            if (msg.player) {
              const pilot = sim.getHuman();
              pilot.x = msg.player.x;
              pilot.y = msg.player.y;
              pilot.vx = msg.player.vx;
              pilot.vy = msg.player.vy;
            }
            if (msg.arenaId && msg.arenaId !== terrainRef.current?.arenaId) {
              terrainRef.current = generateArenaTerrain(msg.arenaId, launch.quality, 4219);
            }
            sim.pushBanner(
              `JOINED ROOM ${msg.roomCode}`,
              `Normalized Difficulty: ${msg.normalizedDifficulty} · Evicted ${msg.evictedBotIds?.length || 0} bots`,
              'JOIN',
              3200
            );
          } else if (msg.type === 'player_joined') {
            sim.pushBanner(
              `${msg.callsign} JOINED`,
              `Room Difficulty: ${msg.normalizedDifficulty} · Auto-balanced bots (-${msg.evictedBotCount || 0})`,
              'JOIN',
              2600
            );
          } else if (msg.type === 'room_event') {
            if (msg.kind === 'REGULAR_ITEM' && msg.entityId === launch.userId) audio.playSfx('PICKUP');
            if (msg.kind === 'DIVINE_STARTED') {
              audio.playSfx('DIVINE');
              audio.speakLine('DIVINE_POWER', 1.05, 1.08, 1000);
              sim.pushBanner('DIVINE POWER ACQUIRED!', `${msg.callsign} activated God Mode (3.0s)!`, 'DIVINE', 3000);
            } else if (msg.kind === 'EVIL_STARTED') {
              audio.playSfx('EVIL');
              audio.speakLine('COSMIC_ENEMY', 0.85, 1.0, 1000);
              sim.pushBanner('MUSUH SEMESTA TELAH MUNCUL!', `Attack ${msg.callsign} (Cosmic Boss, 3.0s)!`, 'EVIL', 3000);
            } else if (msg.kind === 'MBG_BOSS_STARTED') {
              audio.playSfx('MBG_BOSS');
              audio.speakLine('ID_NAMPAN_MBG', 1.0, 1.05, 1000);
              sim.pushBanner('PERINGATAN! NAMPAN MBG TERDETEKSI!', `${msg.callsign} is MBG Bot Boss (4.0s)! Bots fight Boss!`, 'MBG', 4000);
            }
          } else if (msg.type === 'room_snapshot') {
            const projectiles: ProjectileEntity[] = msg.projectiles || [];
            const previous = mpStateRef.current;
            if (previous) {
              const fired = projectiles.find((shot) => shot.ownerId === launch.userId &&
                !previous.projectiles.some((prior) => prior.id === shot.id));
              if (fired) {
                audio.playSfx(fired.isMissile ? 'MISSILE' : fired.weaponType === 'LASER' ? 'LASER' :
                  fired.weaponType === 'PLASMA_CANNON' ? 'PLASMA' : 'GUN');
              }
            }
            mpStateRef.current = {
              players: msg.players || [],
              bots: msg.bots || [],
              projectiles,
              items: msg.items || [],
              roomEvents: msg.roomEvents || sim.roomEvents,
              teamScores: msg.teamScores || sim.teamScores,
              normalizedDifficulty: msg.normalizedDifficulty || launch.difficulty,
            };
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onclose = () => {
        if (closedByUser) return;
        setWsStatus('RECONNECTING');
        reconnectTimer = window.setTimeout(connectWs, 1600);
      };
    };

    if (launch.isMultiplayer) {
      connectWs();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      keysRef.current.add(e.code);
      if (e.code === 'Space') e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    let rafId = 0;
    let lastTs = performance.now();
    let lastHudUpdate = 0;
    let lastWsSend = 0;

    const frame = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      const nowMs = Date.now();

      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        if (canvas.width !== Math.floor(rect.width) || canvas.height !== Math.floor(rect.height)) {
          canvas.width = Math.max(320, Math.floor(rect.width));
          canvas.height = Math.max(240, Math.floor(rect.height));
        }

        const keys = keysRef.current;
        let mx = joystickMoveRef.current.active ? joystickMoveRef.current.x : 0;
        let my = joystickMoveRef.current.active ? joystickMoveRef.current.y : 0;
        if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;

        const aimDx = mouseRef.current.x - canvas.width / 2;
        const aimDy = mouseRef.current.y - canvas.height / 2;
        const hasMouseAim = Math.hypot(aimDx, aimDy) > 12;

        const manualCmd: FlightCommand = {
          moveX: mx,
          moveY: my,
          aimX: hasMouseAim ? aimDx : mx,
          aimY: hasMouseAim ? aimDy : my,
          hasAimInput: hasMouseAim || Math.hypot(mx, my) > 0.1,
          firePrimary: keys.has('Space') || mouseRef.current.leftDown || touchButtonsRef.current.fire,
          fireMissile: keys.has('KeyE') || mouseRef.current.rightDown || touchButtonsRef.current.missile,
          triggerBoost: keys.has('ShiftLeft') || keys.has('ShiftRight') || touchButtonsRef.current.boost,
          triggerShield: keys.has('KeyQ') || touchButtonsRef.current.shield,
          triggerSpecial: keys.has('KeyF') || touchButtonsRef.current.special,
          triggerTransform: keys.has('KeyR'),
        };

        if (!launch.isMultiplayer) sim.step(manualCmd, autoRef.current, dt, nowMs);

        // Select rendered entities (authoritative multiplayer snapshot if connected, else solo sim)
        const mp = launch.isMultiplayer ? mpStateRef.current : null;
        const renderPlanes: PlaneEntity[] = mp ? [...mp.players, ...mp.bots] : sim.planes;
        const renderProjectiles = mp ? mp.projectiles : sim.projectiles;
        const renderItems = mp ? mp.items : sim.items;
        const renderEvents = mp ? mp.roomEvents : sim.roomEvents;
        const serverPlayer = mp?.players.find((player) => player.id === launch.userId);
        if (serverPlayer) {
          sim.stepMultiplayer(manualCmd, autoRef.current, dt, nowMs, serverPlayer, renderPlanes, renderProjectiles, renderItems, roomObstacles, renderEvents, roomFriendlyFire);
        }
        const activeHuman = serverPlayer || sim.getHuman();

        // Send local player movement and resolved weapon controls at 20 Hz.
        const resolvedCmd = sim.lastHumanResolvedCommand;
        if (serverPlayer && resolvedCmd && wsRef.current?.readyState === WebSocket.OPEN && nowMs - lastWsSend >= 50) {
          lastWsSend = nowMs;
          const localPlane = sim.getHuman();
          wsRef.current.send(JSON.stringify({
            type: 'player_input',
            x: localPlane.x,
            y: localPlane.y,
            vx: localPlane.vx,
            vy: localPlane.vy,
            headingDeg: localPlane.headingDeg,
            boost: localPlane.boostActiveUntil > nowMs,
            firePrimary: resolvedCmd.firePrimary,
            fireMissile: resolvedCmd.fireMissile && canFireMissile(activeHuman, nowMs),
          }));
        }

        // Smart camera follows a little ahead of the aircraft and widens during crowded fights.
        const livingThreats = renderPlanes.filter((p) => p.id !== activeHuman.id && p.alive);
        const nearbyThreats = livingThreats.filter((p) => Math.hypot(p.x - activeHuman.x, p.y - activeHuman.y) < 1050).length;
        const hasBossThreat = livingThreats.some((p) => p.id === renderEvents.activeMbgBossId || p.id === renderEvents.activeEvilBossId);
        const cameraZoom = Math.max(0.66, Math.min(0.75, 0.75 - Math.max(0, nearbyThreats - 2) * 0.012 - (hasBossThreat ? 0.025 : 0)));
        const cameraLeadX = activeHuman.x + activeHuman.vx * 0.22;
        const cameraLeadY = activeHuman.y + activeHuman.vy * 0.22;
        const camX = Math.max(canvas.width / (2 * cameraZoom), Math.min(WORLD_WIDTH - canvas.width / (2 * cameraZoom), cameraLeadX));
        const camY = Math.max(canvas.height / (2 * cameraZoom), Math.min(WORLD_HEIGHT - canvas.height / (2 * cameraZoom), cameraLeadY));

        const ctx = canvas.getContext('2d');
        if (ctx && terrainRef.current && rendererRef.current) {
          const lockedTarget = renderPlanes.find(
            (p) => p.id !== activeHuman.id && p.alive && (p.id === renderEvents.activeMbgBossId || p.id === renderEvents.activeEvilBossId)
          );
          rendererRef.current.renderBattlefield(
            ctx,
            canvas.width,
            canvas.height,
            camX,
            camY,
            terrainRef.current,
            renderPlanes,
            renderProjectiles,
            renderItems,
            sim.particles,
            renderEvents,
            activeHuman.id,
            lockedTarget ? lockedTarget.id : null,
            nowMs,
            dt,
            launch.quality !== 'LOW',
            cameraZoom
          );

          if (minimapRef.current) {
            const mCtx = minimapRef.current.getContext('2d');
            if (mCtx) {
              rendererRef.current.renderMinimap(mCtx, minimapRef.current.width, terrainRef.current, renderPlanes, renderItems, activeHuman.id);
            }
          }
        }

        if (nowMs - lastHudUpdate >= 66) {
          lastHudUpdate = nowMs;
          const mbgRemaining = renderEvents.mbgBossExpiresAt > nowMs ? renderEvents.mbgBossExpiresAt - nowMs : 0;
          const evilRemaining = renderEvents.evilExpiresAt > nowMs ? renderEvents.evilExpiresAt - nowMs : 0;
          const divineRemaining = activeHuman.divineUntil > nowMs ? activeHuman.divineUntil - nowMs : 0;

          setHud({
            hp: Math.round(activeHuman.hp),
            maxHp: Math.round(activeHuman.maxHp),
            armor: Math.round(activeHuman.armor),
            maxArmor: Math.round(activeHuman.maxArmor),
            energy: Math.round(sim.getHuman().energy),
            isCollecting: activeHuman.alive && !!sim.lastHumanResolvedCommand?.isCollecting,
            isRecovering: activeHuman.alive && !!sim.lastHumanResolvedCommand?.isRecovering,
            isRegenHp: activeHuman.isRegeneratingHp,
            isRegenArmor: activeHuman.isRegeneratingArmor,
            damageStage: activeHuman.damageStage,
            missileCdMs: getMissileCooldownRemainingMs(activeHuman, nowMs),
            score: activeHuman.score,
            kills: activeHuman.kills,
            deaths: activeHuman.deaths,
            wave: sim.waveNumber,
            powerLv: sim.getHuman().upgrades.powerLevel,
            speedLv: sim.getHuman().upgrades.speedLevel,
            armorLv: sim.getHuman().upgrades.armorLevel,
            upgradePts: sim.getHuman().upgrades.upgradePoints,
            unlockedDiff: sim.getHuman().unlockedDifficulty,
            roomDiff: mp ? mp.normalizedDifficulty : sim.config.difficulty,
            team: activeHuman.team,
            divineMs: divineRemaining,
            evilMs: evilRemaining,
            mbgBossMs: mbgRemaining,
            teamScores: mp ? mp.teamScores : sim.teamScores,
            banners: sim.banners.map((b) => ({ id: b.id, title: b.title, subtitle: b.subtitle, tone: b.tone })),
            alivePlayers: renderPlanes.filter((p) => p.isHuman && p.alive).length,
            aliveBots: renderPlanes.filter((p) => !p.isHuman && p.alive).length,
          });
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      closedByUser = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      audio.stopMusic();
    };
  }, [launch, audio]);

  const handleUpgrade = (stat: 'POWER' | 'SPEED' | 'ARMOR') => {
    const sim = simRef.current;
    if (!sim) return;
    if (launch.isMultiplayer) {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'upgrade_stat', stat }));
      }
      return;
    }
    sim.applyUpgrade(stat);
  };

  const handleMuteToggle = () => {
    const next = !muted;
    setMuted(next);
    if (next) audio.setVolumes(0, 0, 0);
    else audio.setVolumes(0.85, 0.7, 0.32);
  };

  const handleLeave = () => {
    const sim = simRef.current;
    const h = sim?.getHuman();
    onExitMatch({
      score: hud.score,
      kills: hud.kills,
      deaths: hud.deaths,
      durationSeconds: sim ? Math.round((Date.now() - sim.matchStartedAt) / 1000) : 0,
      unlockedDifficulty: h?.unlockedDifficulty || hud.unlockedDiff,
    });
  };

  const handleJoystickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons === 0 && e.pointerType === 'mouse') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = (e.clientX - cx) / (rect.width / 2);
    const dy = (e.clientY - cy) / (rect.height / 2);
    const mag = Math.hypot(dx, dy);
    joystickMoveRef.current = {
      x: mag > 1 ? dx / mag : dx,
      y: mag > 1 ? dy / mag : dy,
      active: true,
    };
  };

  const stopJoystick = () => {
    joystickMoveRef.current = { x: 0, y: 0, active: false };
  };

  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const armorPct = Math.max(0, Math.min(100, (hud.armor / Math.max(1, hud.maxArmor)) * 100));
  const missileReady = hud.missileCdMs <= 0;
  const fullUpgraded = isFullUpgrade({
    powerLevel: hud.powerLv,
    speedLevel: hud.speedLv,
    armorLevel: hud.armorLv,
    upgradePoints: hud.upgradePts,
  });

  return (
    <div className="mobile-game-root relative h-[100dvh] w-screen overflow-hidden bg-slate-950 select-none">
      {/* Main 60FPS Battlefield Canvas */}
      <canvas
        ref={canvasRef}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          mouseRef.current.x = e.clientX - rect.left;
          mouseRef.current.y = e.clientY - rect.top;
        }}
        onMouseDown={(e) => {
          if (e.button === 0) mouseRef.current.leftDown = true;
          if (e.button === 2) mouseRef.current.rightDown = true;
        }}
        onMouseUp={(e) => {
          if (e.button === 0) mouseRef.current.leftDown = false;
          if (e.button === 2) mouseRef.current.rightDown = false;
        }}
        onContextMenu={(e) => e.preventDefault()}
        className="block h-full w-full cursor-crosshair"
      />

      {/* Top-Left Pilot Telemetry HUD: HP, Armor, Regen, Missile Cooldown */}
      <div className="mobile-hud pointer-events-none absolute top-2 left-2 flex w-40 flex-col gap-1 sm:top-3 sm:left-3 sm:gap-2 sm:w-80">
        <div className="pointer-events-auto rounded-lg border border-slate-700/70 bg-slate-950/85 p-1.5 sm:rounded-xl sm:p-3 backdrop-blur-md">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="font-display font-bold tracking-wide text-slate-100">{launch.callsign}</span>
            <span className="font-mono-tabular text-slate-400">
              {hud.team !== 0 ? TEAM_META[hud.team].name : 'FFA'} · {hud.roomDiff}
            </span>
          </div>

          {/* HP Bar */}
          <div className="mt-1 sm:mt-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1 font-medium text-emerald-300">
                <Heart className="h-3.5 w-3.5" />
                HP {hud.hp}/{hud.maxHp}
              </span>
              <span className="font-mono-tabular text-[10px] text-emerald-400">
                {hud.isCollecting ? 'AUTO PICKUP' : hud.isRecovering ? 'AUTO RECOVERY' : hud.isRegenHp ? 'REGEN ACTIVE' : hud.damageStage}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800 sm:h-2">
              <div
                className={`h-full transition-all duration-100 ${
                  hud.damageStage === 'CRITICAL' ? 'bg-rose-500' : 'bg-emerald-400'
                }`}
                style={{ width: `${hpPct}%` }}
              />
            </div>
          </div>

          {/* Armor Bar */}
          <div className="mt-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1 font-medium text-sky-300">
                <Shield className="h-3.5 w-3.5" />
                ARMOR {hud.armor}/{hud.maxArmor}
              </span>
              <span className="font-mono-tabular text-[10px] text-sky-400">
                {hud.isRegenArmor ? 'RECHARGING' : `${Math.round(armorPct)}%`}
              </span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div className="h-full bg-sky-400 transition-all duration-100" style={{ width: `${armorPct}%` }} />
            </div>
          </div>

          {/* Missile 4s Cooldown + Score */}
          <div className="mt-1.5 flex items-center justify-between border-t border-slate-800/80 pt-1.5 text-[9px] font-mono-tabular sm:mt-2.5 sm:pt-2 sm:text-xs">
            <span className={missileReady ? 'text-amber-300 font-semibold' : 'text-rose-400'}>
              MISSILE: {missileReady ? 'READY' : `${(hud.missileCdMs / 1000).toFixed(1)}s`}
            </span>
            <span className="text-slate-200">
              SCORE {hud.score} · K {hud.kills}
            </span>
          </div>
        </div>

        {/* Active Timed Event Countdowns (Divine 3s, Evil 3s, MBG Boss 4s) */}
        {(hud.divineMs > 0 || hud.evilMs > 0 || hud.mbgBossMs > 0) && (
          <div className="flex flex-col gap-1.5">
            {hud.divineMs > 0 && (
              <div className="rounded-lg border border-amber-400/70 bg-amber-950/85 px-3 py-1.5 text-xs font-semibold text-amber-200 flex items-center justify-between">
                <span>DIVINE GOD MODE</span>
                <span className="font-mono-tabular">{(hud.divineMs / 1000).toFixed(2)}s</span>
              </div>
            )}
            {hud.evilMs > 0 && (
              <div className="rounded-lg border border-rose-500/80 bg-rose-950/85 px-3 py-1.5 text-xs font-semibold text-rose-200 flex items-center justify-between">
                <span>COSMIC BOSS ACTIVE</span>
                <span className="font-mono-tabular">{(hud.evilMs / 1000).toFixed(2)}s</span>
              </div>
            )}
            {hud.mbgBossMs > 0 && (
              <div className="rounded-lg border border-yellow-400/80 bg-yellow-950/85 px-3 py-1.5 text-xs font-semibold text-yellow-200 flex items-center justify-between">
                <span>MBG BOT BOSS WAR</span>
                <span className="font-mono-tabular">{(hud.mbgBossMs / 1000).toFixed(2)}s</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Top-Center Event & Boss Alert Banners */}
      <div className="pointer-events-none mobile-event-banner absolute top-16 left-1/2 z-10 flex w-[min(60vw,18rem)] -translate-x-1/2 flex-col items-center gap-1 px-1 sm:top-3 sm:w-full sm:max-w-md sm:gap-2 sm:px-4">
        {hud.banners.slice(-1).map((b) => (
          <div
            key={b.id}
            className={`w-full rounded-lg border px-2 py-1 text-center backdrop-blur-md sm:rounded-xl sm:px-4 sm:py-2 ${
              b.tone === 'DIVINE'
                ? 'border-amber-300/80 bg-amber-950/85 text-amber-100'
                : b.tone === 'EVIL'
                  ? 'border-rose-500/80 bg-rose-950/90 text-rose-100'
                  : b.tone === 'MBG'
                    ? 'border-yellow-400/80 bg-slate-950/90 text-yellow-200'
                    : 'border-cyan-500/50 bg-slate-950/80 text-slate-100'
            }`}
          >
            <div className="font-display text-[10px] font-bold tracking-wide sm:text-sm">{b.title}</div>
            <div className="text-[9px] leading-tight opacity-90 sm:text-xs">{b.subtitle}</div>
          </div>
        ))}
      </div>

      {/* Top-Right Minimap & Match Controls */}
      <div className="mobile-top-controls absolute top-2 right-2 flex flex-col items-end gap-1 sm:top-3 sm:right-3 sm:gap-2">
        <div className="flex items-center gap-1 sm:gap-2">
          <span className="rounded-lg border border-slate-700/70 bg-slate-950/80 px-1.5 py-1 text-[9px] font-mono-tabular text-slate-300 sm:px-2.5 sm:py-1.5 sm:text-xs">
            <span className="sm:hidden">{launch.isMultiplayer ? wsStatus.slice(0, 4) : `W${hud.wave}`} · {hud.alivePlayers}H/{hud.aliveBots}B</span>
            <span className="hidden sm:inline">{launch.isMultiplayer ? `${wsStatus} · ${launch.roomCode}` : `WAVE ${hud.wave}`} · {hud.alivePlayers}H/{hud.aliveBots}B</span>
          </span>
          <button
            type="button"
            onClick={() => setShowMinimap((v) => !v)}
            aria-label="Toggle minimap"
            className="mobile-minimap-toggle rounded-lg border border-slate-700 bg-slate-900/90 p-1.5 text-slate-200 hover:bg-slate-800 sm:hidden"
          >
            <Radar className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowUpgradeDrawer((v) => !v)}
            className="rounded-lg border border-cyan-500/50 bg-slate-900/90 px-2 py-1.5 text-[10px] font-semibold text-cyan-200 hover:bg-slate-800 whitespace-nowrap sm:px-3 sm:text-xs"
          >
            <span className="mobile-upgrade-short">UP {hud.upgradePts}</span><span className="mobile-upgrade-long">Upgrades ({hud.upgradePts})</span>
          </button>
          <button
            type="button"
            onClick={handleMuteToggle}
            aria-label="Toggle Audio"
            className="rounded-lg border border-slate-700 bg-slate-900/90 p-1.5 text-slate-200 hover:bg-slate-800"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handleLeave}
            className="flex items-center gap-1 rounded-lg border border-rose-500/50 bg-rose-950/80 px-2 py-1.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-900 whitespace-nowrap sm:gap-1.5 sm:px-3 sm:text-xs"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>

        <div className={`mobile-minimap ${showMinimap ? "mobile-open" : ""} ${showMinimap ? "block" : "hidden"} sm:block overflow-hidden rounded-xl border border-slate-700/80 bg-slate-950/85 p-1.5 backdrop-blur-md`}>
          <canvas ref={minimapRef} width={152} height={152} className="block h-14 w-14 rounded-md sm:h-[152px] sm:w-[152px]" />
        </div>

        {/* Team Scores if Team Mode */}
        {GAME_MODE_CATALOG[launch.modeId].isTeamBased && (
          <div className="hidden sm:block rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-[11px] font-mono-tabular space-y-1 w-40">
            {([1, 2, 3, 4] as TeamId[]).map((t) => (
              <div key={t} className="flex items-center justify-between">
                <span style={{ color: TEAM_META[t].hex }}>{TEAM_META[t].short}</span>
                <span className="text-slate-200">{hud.teamScores[t] || 0}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Aircraft Upgrade Drawer (Power, Speed, Armor) */}
      {showUpgradeDrawer && (
        <div className="absolute top-14 right-2 z-30 w-52 max-h-[65dvh] overflow-y-auto rounded-xl border border-cyan-500/40 bg-slate-950/95 p-2 sm:top-16 sm:right-44 sm:w-72 sm:p-4 backdrop-blur-md shadow-xl">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-100">Aircraft Upgrades</h3>
            <span className="font-mono-tabular text-xs text-cyan-300">{hud.upgradePts} pts</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Max all 3 stats (Lv 5) to unlock next difficulty tier ({hud.unlockedDiff}).
          </p>

          <div className="mt-3 space-y-2.5">
            {(
              [
                { key: 'POWER', label: 'Power', lv: hud.powerLv, desc: 'Weapon & Special damage' },
                { key: 'SPEED', label: 'Speed', lv: hud.speedLv, desc: 'Max speed & maneuverability' },
                { key: 'ARMOR', label: 'Armor', lv: hud.armorLv, desc: 'Capacity & armor regen' },
              ] as const
            ).map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-2 border-t border-slate-800/70 pt-2">
                <div>
                  <div className="text-xs font-semibold text-slate-100">
                    {row.label} · Lv {row.lv}/5
                  </div>
                  <div className="text-[11px] text-slate-400">{row.desc}</div>
                </div>
                <button
                  type="button"
                  disabled={hud.upgradePts <= 0 || row.lv >= 5}
                  onClick={() => handleUpgrade(row.key)}
                  className="rounded-lg bg-cyan-500 px-2.5 py-1 text-xs font-semibold text-slate-950 disabled:opacity-40 hover:bg-cyan-400"
                >
                  {row.lv >= 5 ? 'MAX' : '+1'}
                </button>
              </div>
            ))}
          </div>
          {fullUpgraded && (
            <div className="mt-3 rounded-lg bg-emerald-950/80 border border-emerald-500/40 px-2.5 py-1.5 text-[11px] text-emerald-200">
              Full Upgrade Complete · Unlocked {hud.unlockedDiff}
            </div>
          )}
        </div>
      )}

      {/* Bottom-Left Auto Controls (Auto Aim, Auto Evade, Auto Shoot — NO Auto Roam) + Virtual Joystick */}
      <div className="mobile-left-controls absolute bottom-[calc(env(safe-area-inset-bottom)+0.5rem)] left-2 flex items-end gap-1.5 sm:bottom-3 sm:left-3 sm:gap-3">
        {/* Touch / Pointer Virtual Movement Joystick */}
        <div
          onPointerDown={handleJoystickMove}
          onPointerMove={handleJoystickMove}
          onPointerUp={stopJoystick}
          onPointerCancel={stopJoystick}
          className="relative flex h-[4.5rem] w-[4.5rem] shrink-0 touch-none items-center justify-center rounded-full border border-slate-600/70 bg-slate-950/75 backdrop-blur-sm sm:h-28 sm:w-28"
        >
          <div className="h-7 w-7 rounded-full border border-cyan-400/70 bg-cyan-500/25 sm:h-10 sm:w-10" />
          <span className="pointer-events-none absolute bottom-1.5 text-[8px] font-mono-tabular text-slate-400 sm:text-[9px]">
            MOVE
          </span>
        </div>

        <button type="button" onClick={() => setShowAutoControls((v) => !v)} className="mobile-auto-toggle absolute -top-7 left-0 inline-flex items-center gap-1 rounded-md border border-cyan-500/40 bg-slate-950/90 px-2 py-1 text-[9px] font-bold text-cyan-200 sm:hidden">
          <Bot className="h-3 w-3" /> AUTO {showAutoControls ? "−" : "+"}
        </button>
        <div className={`mobile-auto-panel ${showAutoControls ? "mobile-open" : ""} ${showAutoControls ? "absolute bottom-full left-0 mb-2 block w-52" : "hidden"} rounded-lg border border-slate-700/70 bg-slate-950/95 p-2 backdrop-blur-md sm:static sm:block sm:w-64 sm:space-y-2 sm:rounded-xl sm:p-3`}>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">Auto Aim ({autoSettings.aimAssistPercent}%)</span>
            <button
              type="button"
              onClick={() => setAutoSettings((s) => ({ ...s, autoAim: !s.autoAim }))}
              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                autoSettings.autoAim ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-400'
              }`}
            >
              {autoSettings.autoAim ? 'ON' : 'OFF'}
            </button>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={autoSettings.aimAssistPercent}
            onChange={(e) => setAutoSettings((s) => ({ ...s, aimAssistPercent: Number(e.target.value) }))}
            className="w-full accent-cyan-400 h-1.5"
          />

          <div className="flex items-center justify-between text-xs pt-1">
            <span className="text-slate-300 font-medium">Auto Evade + Hunting AI</span>
            <button
              type="button"
              onClick={() => setAutoSettings((s) => {
                const enabled = !(s.autoEvade && s.autoHunt);
                return { ...s, autoEvade: enabled, autoHunt: enabled };
              })}
              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                autoSettings.autoEvade && autoSettings.autoHunt ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-400'
              }`}
            >
              {autoSettings.autoEvade && autoSettings.autoHunt ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex items-center justify-between text-xs pt-1">
            <span className="text-slate-300 font-medium">Auto Shoot ({autoSettings.shootIntensityPercent}%)</span>
            <button
              type="button"
              onClick={() => setAutoSettings((s) => ({ ...s, autoShoot: !s.autoShoot }))}
              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                autoSettings.autoShoot ? 'bg-rose-500 text-white' : 'bg-slate-800 text-slate-400'
              }`}
            >
              {autoSettings.autoShoot ? 'ON' : 'OFF'}
            </button>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={autoSettings.shootIntensityPercent}
            onChange={(e) => setAutoSettings((s) => ({ ...s, shootIntensityPercent: Number(e.target.value) }))}
            className="w-full accent-rose-400 h-1.5"
          />
        </div>
      </div>

      {/* Bottom-Right Tactile Weapon & Utility Buttons (Desktop + Mobile Touch) */}
      <div className="mobile-right-controls absolute bottom-[calc(env(safe-area-inset-bottom)+0.5rem)] right-2 flex flex-col items-end gap-1 sm:bottom-3 sm:right-3 sm:gap-2">
        {!launch.isMultiplayer && (
          <div className="mobile-debug-drops hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={() => simRef.current?.spawnSpecialDropForTest('DIVINE_DROP')}
              className="rounded-lg border border-amber-400/50 bg-slate-950/80 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-slate-900"
            >
              <Sparkles className="inline h-3 w-3 mr-1" />
              Divine Drop
            </button>
            <button
              type="button"
              onClick={() => simRef.current?.spawnSpecialDropForTest('EVIL_DROP')}
              className="rounded-lg border border-rose-500/50 bg-slate-950/80 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-slate-900"
            >
              <Flame className="inline h-3 w-3 mr-1" />
              Evil Drop
            </button>
            <button
              type="button"
              onClick={() => simRef.current?.spawnSpecialDropForTest('MBG_TRAY')}
              className="rounded-lg border border-yellow-400/50 bg-slate-950/80 px-2.5 py-1 text-[11px] font-semibold text-yellow-200 hover:bg-slate-900"
            >
              <Radio className="inline h-3 w-3 mr-1" />
              Nampan MBG
            </button>
          </div>
        )}

        <div className="grid grid-cols-3 gap-1 sm:gap-2">
          <button
            type="button"
            onPointerDown={() => (touchButtonsRef.current.boost = true)}
            onPointerUp={() => (touchButtonsRef.current.boost = false)}
            onPointerLeave={() => (touchButtonsRef.current.boost = false)}
            onPointerCancel={() => (touchButtonsRef.current.boost = false)}
            className="flex h-10 w-14 flex-col items-center justify-center rounded-lg border border-slate-700 bg-slate-900/90 text-[10px] font-semibold text-sky-300 active:scale-95 sm:h-12 sm:w-20 sm:rounded-xl sm:text-xs"
          >
            <Zap className="h-4 w-4" />
            <span>BOOST</span>
          </button>

          <button
            type="button"
            onPointerDown={() => (touchButtonsRef.current.shield = true)}
            onPointerUp={() => (touchButtonsRef.current.shield = false)}
            onPointerLeave={() => (touchButtonsRef.current.shield = false)}
            onPointerCancel={() => (touchButtonsRef.current.shield = false)}
            className="flex h-9 w-14 flex-col items-center justify-center rounded-lg border border-slate-700 bg-slate-900/90 text-[10px] font-semibold text-cyan-300 active:scale-95 sm:h-12 sm:w-20 sm:rounded-xl sm:text-xs"
          >
            <Shield className="h-4 w-4" />
            <span>SHIELD</span>
          </button>

          <button
            type="button"
            onPointerDown={() => (touchButtonsRef.current.special = true)}
            onPointerUp={() => (touchButtonsRef.current.special = false)}
            onPointerLeave={() => (touchButtonsRef.current.special = false)}
            onPointerCancel={() => (touchButtonsRef.current.special = false)}
            className="flex h-9 w-14 flex-col items-center justify-center rounded-lg border border-purple-500/50 bg-slate-900/90 text-[10px] font-semibold text-purple-300 active:scale-95 sm:h-12 sm:w-20 sm:rounded-xl sm:text-xs"
          >
            <Sparkles className="h-4 w-4" />
            <span>SPECIAL</span>
          </button>

          <button
            type="button"
            disabled={!missileReady}
            onPointerDown={() => (touchButtonsRef.current.missile = true)}
            onPointerUp={() => (touchButtonsRef.current.missile = false)}
            onPointerLeave={() => (touchButtonsRef.current.missile = false)}
            onPointerCancel={() => (touchButtonsRef.current.missile = false)}
            className={`col-span-1 flex h-10 w-14 flex-col items-center justify-center rounded-lg border text-[10px] font-bold active:scale-95 sm:h-14 sm:w-20 sm:rounded-xl sm:text-xs ${
              missileReady
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-slate-800 bg-slate-950/90 text-slate-500'
            }`}
          >
            <Rocket className="h-4 w-4" />
            <span className="font-mono-tabular">
              {missileReady ? 'MISSILE' : `${(hud.missileCdMs / 1000).toFixed(1)}s`}
            </span>
          </button>

          <button
            type="button"
            onPointerDown={() => (touchButtonsRef.current.fire = true)}
            onPointerUp={() => (touchButtonsRef.current.fire = false)}
            onPointerLeave={() => (touchButtonsRef.current.fire = false)}
            onPointerCancel={() => (touchButtonsRef.current.fire = false)}
            className="col-span-2 flex h-11 flex-col items-center justify-center rounded-lg border border-rose-500 bg-rose-600/85 text-xs font-bold text-white shadow-lg active:scale-95 sm:h-14 sm:rounded-xl sm:text-sm"
          >
            <Crosshair className="h-4 w-4" />
            <span className="sm:hidden">FIRE</span><span className="hidden sm:inline">FIRE [SPACE]</span>
          </button>
        </div>
      </div>
    </div>
  );
};
