import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Plane,
  RefreshCw,
  Shield,
  Sliders,
  Trophy,
  Users,
  Volume2,
} from 'lucide-react';
import { ArenaPreviewTile } from './components/ArenaPreviewTile.tsx';
import { ActiveMatchLaunch, GameView } from './components/GameView.tsx';
import { AudioDirector } from './game/audioDirector.ts';
import { initFirebaseIfConfigured, signInWithGoogleFirebase } from './services/firebaseClient.ts';
import {
  AIRCRAFT_CATALOG,
  AircraftId,
  ARENA_CATALOG,
  ArenaId,
  DIFFICULTY_ORDER,
  DifficultyTier,
  GAME_MODE_CATALOG,
  GameModeId,
  GraphicsQuality,
  PilotProfile,
  RoomListing,
  TEAM_META,
  TeamId,
} from './shared/types.ts';

const androidBuild = import.meta.env.MODE === 'android';
const localProfileKey = 'skyshift_android_profile';

type LobbyTab = 'ARENA' | 'HANGAR' | 'MULTIPLAYER' | 'LEADERBOARD';

function getOrCreateLocalPilotId(): string {
  try {
    const key = 'skyshift_pilot_uid';
    const existing = window.localStorage.getItem(key);
    if (existing) return existing;
    const fresh = `pilot_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(key, fresh);
    return fresh;
  } catch {
    return `pilot_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export default function App() {
  const audioRef = useRef<AudioDirector | null>(null);
  if (!audioRef.current) {
    audioRef.current = new AudioDirector();
  }

  const [tab, setTab] = useState<LobbyTab>('ARENA');
  const [pilotId, setPilotId] = useState<string>(() => getOrCreateLocalPilotId());
  const [profile, setProfile] = useState<PilotProfile | null>(null);
  const [firebaseEnabled, setFirebaseEnabled] = useState(false);

  const [callsign, setCallsign] = useState('STAR-PILOT');
  const [selectedArena, setSelectedArena] = useState<ArenaId>('MOUNTAIN_WARFARE');
  const [selectedMode, setSelectedMode] = useState<GameModeId>('TEAM_DEATHMATCH');
  const [selectedAircraft, setSelectedAircraft] = useState<AircraftId>('GUNDAM_STRIKER');
  const [selectedTeam, setSelectedTeam] = useState<TeamId>(1);
  const [selectedDifficulty, setSelectedDifficulty] = useState<DifficultyTier>('NORMAL');
  const [unlockedDifficulty, setUnlockedDifficulty] = useState<DifficultyTier>('NORMAL');
  const [botCount, setBotCount] = useState(8);
  const [friendlyFire, setFriendlyFire] = useState(false);
  const [quality, setQuality] = useState<GraphicsQuality>('HIGH');

  const [voiceVol, setVoiceVol] = useState(0.85);
  const [sfxVol, setSfxVol] = useState(0.7);
  const [musicVol, setMusicVol] = useState(0.32);

  const [rooms, setRooms] = useState<RoomListing[]>([]);
  const [leaderboard, setLeaderboard] = useState<PilotProfile[]>([]);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [activeLaunch, setActiveLaunch] = useState<ActiveMatchLaunch | null>(null);
  const [lastMatchSummary, setLastMatchSummary] = useState<{
    score: number;
    kills: number;
    deaths: number;
    durationSeconds: number;
  } | null>(null);

  useEffect(() => {
    audioRef.current?.setVolumes(voiceVol, sfxVol, musicVol);
  }, [voiceVol, sfxVol, musicVol]);

  useEffect(() => {
    if (androidBuild) return;
    initFirebaseIfConfigured().then((res) => {
      setFirebaseEnabled(res.enabled);
    });
  }, []);

  useEffect(() => {
    const applyProfile = (data: PilotProfile | null) => {
      if (!data) return;
      setProfile(data);
      setCallsign(data.callsign);
      setSelectedAircraft(data.selectedAircraftId);
      setUnlockedDifficulty(data.unlockedDifficulty);
      setSelectedDifficulty(data.selectedDifficulty);
      setSelectedTeam(data.preferredTeam || 1);
    };
    if (androidBuild) {
      try {
        applyProfile(JSON.parse(localStorage.getItem(localProfileKey) ?? 'null'));
      } catch {
        // A missing or unreadable profile leaves the default pilot settings in place.
      }
      return;
    }
    fetch(`/api/profile/${encodeURIComponent(pilotId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(applyProfile)
      .catch(() => {});
  }, [pilotId]);

  const refreshRooms = () => {
    setLoadingRooms(true);
    fetch('/api/rooms')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: RoomListing[]) => setRooms(Array.isArray(list) ? list : []))
      .catch(() => {})
      .finally(() => setLoadingRooms(false));
  };

  const refreshLeaderboard = () => {
    fetch('/api/leaderboard')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: PilotProfile[]) => setLeaderboard(Array.isArray(list) ? list : []))
      .catch(() => {});
  };

  useEffect(() => {
    if (tab === 'MULTIPLAYER') refreshRooms();
    if (tab === 'LEADERBOARD') refreshLeaderboard();
  }, [tab]);

  const persistProfilePatch = (patch: Partial<PilotProfile>) => {
    const preferences = {
      userId: pilotId,
      callsign,
      selectedAircraftId: selectedAircraft,
      unlockedDifficulty,
      selectedDifficulty,
      preferredTeam: selectedTeam,
      ...patch,
    };
    if (androidBuild) {
      const next: PilotProfile = {
        level: 1,
        xp: 0,
        coins: 0,
        highScore: 0,
        totalKills: 0,
        totalMatches: 0,
        unlockedAircraftIds: Object.keys(AIRCRAFT_CATALOG) as AircraftId[],
        updatedAt: new Date().toISOString(),
        ...profile,
        ...preferences,
      };
      setProfile(next);
      try {
        localStorage.setItem(localProfileKey, JSON.stringify(next));
      } catch {
        // Keep the current session playable if storage is unavailable.
      }
      return;
    }
    fetch('/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(preferences),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((p: PilotProfile | null) => {
        if (p) setProfile(p);
      })
      .catch(() => {});
  };

  const handleLaunchSolo = () => {
    persistProfilePatch({});
    setActiveLaunch({
      isMultiplayer: false,
      roomCode: 'SOLO',
      userId: pilotId,
      callsign,
      arenaId: selectedArena,
      modeId: selectedMode,
      aircraftId: selectedAircraft,
      team: GAME_MODE_CATALOG[selectedMode].isTeamBased ? (selectedTeam === 0 ? 1 : selectedTeam) : 0,
      difficulty: selectedDifficulty,
      botCount,
      friendlyFire,
      quality,
    });
  };

  const handleCreateMultiplayerRoom = async () => {
    const resp = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostUserId: pilotId,
        hostCallsign: callsign,
        arenaId: selectedArena,
        modeId: selectedMode,
        maxPlayers: 12,
        botCount,
        initialDifficulty: selectedDifficulty,
        botConfig: {
          minBots: 2,
          maxBots: Math.max(4, botCount),
          botsPerPlayer: 2,
          dynamicBotReduction: true,
          autoBalance: true,
          friendlyFire,
        },
      }),
    });
    if (!resp.ok) return;
    const room = await resp.json();
    setActiveLaunch({
      isMultiplayer: true,
      roomCode: room.roomCode,
      userId: pilotId,
      callsign,
      arenaId: room.arenaId,
      modeId: room.modeId,
      aircraftId: selectedAircraft,
      team: GAME_MODE_CATALOG[room.modeId as GameModeId].isTeamBased ? (selectedTeam === 0 ? 1 : selectedTeam) : 0,
      difficulty: selectedDifficulty,
      botCount: room.botCount,
      friendlyFire,
      quality,
    });
  };

  const handleJoinRoom = (roomCode: string, arenaId?: ArenaId, modeId?: GameModeId) => {
    const cleanCode = roomCode.trim().toUpperCase();
    if (!cleanCode) return;
    setActiveLaunch({
      isMultiplayer: true,
      roomCode: cleanCode,
      userId: pilotId,
      callsign,
      arenaId: arenaId || selectedArena,
      modeId: modeId || selectedMode,
      aircraftId: selectedAircraft,
      team: selectedTeam,
      difficulty: selectedDifficulty,
      botCount,
      friendlyFire,
      quality,
    });
  };

  const handleExitMatch = (summary: {
    score: number;
    kills: number;
    deaths: number;
    durationSeconds: number;
    unlockedDifficulty: DifficultyTier;
  }) => {
    setActiveLaunch(null);
    setLastMatchSummary(summary);
    setUnlockedDifficulty(summary.unlockedDifficulty);

    if (!androidBuild) fetch('/api/matches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: pilotId,
        callsign,
        modeId: selectedMode,
        arenaId: selectedArena,
        aircraftId: selectedAircraft,
        team: selectedTeam,
        score: summary.score,
        kills: summary.kills,
        deaths: summary.deaths,
        durationSeconds: summary.durationSeconds,
        victory: summary.kills >= summary.deaths,
        difficulty: selectedDifficulty,
      }),
    }).catch(() => {});

    persistProfilePatch({
      highScore: Math.max(profile?.highScore || 0, summary.score),
      unlockedDifficulty: summary.unlockedDifficulty,
    });
  };

  const aircraftSpec = AIRCRAFT_CATALOG[selectedAircraft];
  const currentArenaSpec = useMemo(
    () => ARENA_CATALOG.find((a) => a.id === selectedArena) || ARENA_CATALOG[0],
    [selectedArena]
  );

  if (activeLaunch && audioRef.current) {
    return (
      <GameView
        launch={activeLaunch}
        audio={audioRef.current}
        onExitMatch={handleExitMatch}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#060a12] text-slate-100 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:gap-8 sm:px-6 sm:py-3.5">
          {/* Zone 1: Emblem & Brand Wordmark */}
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <img
              src={`${import.meta.env.BASE_URL}src/assets/images/skyshift_emblem_icon_1796123452808.jpg`}
              alt="SKYSHIFT ARENA IV emblem"
              referrerPolicy="no-referrer"
              className="h-7 w-7 rounded-lg object-cover border border-cyan-500/40 sm:h-9 sm:w-9"
            />
            <span className="font-display text-sm font-bold tracking-wide text-slate-100 sm:text-xl">
              SKYSHIFT ARENA IV
            </span>
          </div>

          {/* Zone 2: Clean Single-Line Nav Tabs */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {(
              [
                { id: 'ARENA', label: 'Battlefield' },
                { id: 'HANGAR', label: 'Aircraft Hangar' },
                { id: 'MULTIPLAYER', label: 'Multiplayer' },
                { id: 'LEADERBOARD', label: 'Leaderboard' },
              ] as const
            ).filter((item) => !androidBuild || item.id === 'ARENA' || item.id === 'HANGAR').map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
                  tab === item.id
                    ? 'border-cyan-400 text-cyan-300'
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single Primary CTA */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleLaunchSolo}
              className="rounded-lg bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-300 whitespace-nowrap shrink-0 sm:px-5 sm:text-sm"
            >
              Launch Sortie
            </button>
          </div>
        </div>

        {/* Mobile Tab Row */}
        <div className="flex md:hidden items-center justify-around border-t border-slate-800/60 px-1 py-1.5 text-[10px] sm:px-2 sm:py-2 sm:text-xs">
          {(['ARENA', 'HANGAR', 'MULTIPLAYER', 'LEADERBOARD'] as const).filter((t) => !androidBuild || t === 'ARENA' || t === 'HANGAR').map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-1.5 py-1 rounded-md whitespace-nowrap sm:px-2.5 ${
                tab === t ? 'bg-slate-800 text-cyan-300 font-semibold' : 'text-slate-400'
              }`}
            >
              {t === 'ARENA' ? 'Battlefield' : t === 'HANGAR' ? 'Hangar' : t === 'MULTIPLAYER' ? 'Multiplayer' : 'Ranks'}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 px-3 py-4 sm:space-y-8 sm:px-6 sm:py-8">
        {/* Post-Sortie Debrief Summary (when returning from combat) */}
        {lastMatchSummary && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-cyan-500/40 bg-slate-900/80 px-5 py-3.5">
            <div>
              <h2 className="font-display text-base font-bold text-slate-100">Sortie Complete</h2>
              <p className="text-xs text-slate-400 font-mono-tabular">
                Score {lastMatchSummary.score} · Kills {lastMatchSummary.kills} · Deaths {lastMatchSummary.deaths} · Duration {lastMatchSummary.durationSeconds}s
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLastMatchSummary(null)}
              className="text-xs font-medium text-slate-400 hover:text-slate-200"
            >
              Dismiss
            </button>
          </section>
        )}

        {/* TAB 1: BATTLEFIELD & MISSION SETUP */}
        {tab === 'ARENA' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left 8 Columns: 10 Realistic Procedural Arenas */}
            <section className="lg:col-span-8 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-slate-100">
                    Aerial Combat Arenas
                  </h1>
                  <p className="text-sm text-slate-400">
                    10 procedural normal-mapped battlefields with dynamic weather and destructible craters
                  </p>
                </div>
                <span className="text-xs text-slate-400 font-mono-tabular">
                  Active: {currentArenaSpec.title}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {ARENA_CATALOG.map((arena) => (
                  <ArenaPreviewTile
                    key={arena.id}
                    arena={arena}
                    selected={selectedArena === arena.id}
                    onSelect={() => setSelectedArena(arena.id)}
                  />
                ))}
              </div>
            </section>

            {/* Right 4 Columns: Pilot Config, Mode, Team Selection, Difficulty & Audio */}
            <aside className="lg:col-span-4 space-y-6 rounded-xl border border-slate-800 bg-slate-900/75 p-5">
              {/* Pilot Identity */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300">Pilot Callsign</label>
                  <span className="text-xs text-slate-400 font-mono-tabular">
                    Lv {profile?.level || 1} · High {profile?.highScore || 0}
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={20}
                    value={callsign}
                    onChange={(e) => setCallsign(e.target.value)}
                    onBlur={() => persistProfilePatch({ callsign })}
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                  />
                  {firebaseEnabled && (
                    <button
                      type="button"
                      onClick={() =>
                        signInWithGoogleFirebase().then((u) => {
                          if (u?.uid) setPilotId(u.uid);
                        })
                      }
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 whitespace-nowrap"
                    >
                      Google Sign-In
                    </button>
                  )}
                </div>
              </div>

              {/* Game Mode Selector */}
              <div className="space-y-2 border-t border-slate-800 pt-4">
                <label className="text-xs font-semibold text-slate-300">Combat Mode</label>
                <div className="grid grid-cols-1 gap-1.5">
                  {Object.values(GAME_MODE_CATALOG).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMode(m.id)}
                      className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                        selectedMode === m.id
                          ? 'border-cyan-400/70 bg-cyan-950/40 text-slate-100'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>{m.title}</span>
                        <span className="text-[11px] font-normal text-slate-400">
                          {m.isContinuous ? 'Endless' : m.isRanked ? 'Ranked' : 'Skirmish'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">{m.description}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Team Selection */}
              <div className="space-y-2.5 border-t border-slate-800 pt-4">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300">Team Selection</label>
                  <button
                    type="button"
                    onClick={() => setSelectedTeam(([1, 2, 3, 4][Math.floor(Math.random() * 4)]) as TeamId)}
                    className="text-xs text-cyan-300 hover:text-cyan-200"
                  >
                    Random Team
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {([1, 2, 3, 4] as TeamId[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setSelectedTeam(t)}
                      className={`rounded-lg border py-2 text-xs font-semibold transition-all ${
                        selectedTeam === t
                          ? 'border-white bg-slate-800 text-white'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                      }`}
                      style={{
                        borderColor: selectedTeam === t ? TEAM_META[t].hex : undefined,
                        color: selectedTeam === t ? TEAM_META[t].hex : undefined,
                      }}
                    >
                      {TEAM_META[t].short}
                    </button>
                  ))}
                </div>
                <label className="flex items-center justify-between text-xs text-slate-400 pt-1">
                  <span>Friendly Fire</span>
                  <button
                    type="button"
                    onClick={() => setFriendlyFire((v) => !v)}
                    className={`rounded px-2.5 py-0.5 text-[11px] font-semibold ${
                      friendlyFire ? 'bg-rose-500 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {friendlyFire ? 'ON' : 'OFF (Default)'}
                  </button>
                </label>
              </div>

              {/* Difficulty, Bots & Graphics Quality */}
              <div className="space-y-3 border-t border-slate-800 pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-300">Solo Difficulty</span>
                  <span className="text-slate-400 font-mono-tabular">Unlocked: {unlockedDifficulty}</span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {DIFFICULTY_ORDER.map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setSelectedDifficulty(tier)}
                      className={`rounded py-1.5 text-[10px] font-semibold transition-colors ${
                        selectedDifficulty === tier
                          ? 'bg-cyan-400 text-slate-950'
                          : 'bg-slate-950 text-slate-400 hover:bg-slate-800'
                      }`}
                    >
                      {tier === 'VERY_HARD' ? 'V.HARD' : tier}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-slate-300">AI Bots ({botCount})</span>
                  <input
                    type="range"
                    min={2}
                    max={20}
                    value={botCount}
                    onChange={(e) => setBotCount(Number(e.target.value))}
                    className="w-36 accent-cyan-400"
                  />
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-slate-300 flex items-center gap-1.5">
                    <Sliders className="h-3.5 w-3.5" /> Graphics
                  </span>
                  <div className="flex gap-1">
                    {(['LOW', 'MEDIUM', 'HIGH', 'ULTRA'] as GraphicsQuality[]).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setQuality(q)}
                        className={`rounded px-2 py-1 text-[10px] font-semibold ${
                          quality === q ? 'bg-slate-200 text-slate-950' : 'bg-slate-950 text-slate-400'
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Audio Controls */}
              <div className="space-y-2 border-t border-slate-800 pt-4 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-slate-300">
                  <Volume2 className="h-3.5 w-3.5" /> Audio Mixing (EN / ID Voice)
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="text-[11px] text-slate-400">
                    Voice {Math.round(voiceVol * 100)}%
                    <input type="range" min={0} max={1} step={0.05} value={voiceVol} onChange={(e) => setVoiceVol(Number(e.target.value))} className="w-full accent-cyan-400" />
                  </label>
                  <label className="text-[11px] text-slate-400">
                    SFX {Math.round(sfxVol * 100)}%
                    <input type="range" min={0} max={1} step={0.05} value={sfxVol} onChange={(e) => setSfxVol(Number(e.target.value))} className="w-full accent-cyan-400" />
                  </label>
                  <label className="text-[11px] text-slate-400">
                    Music {Math.round(musicVol * 100)}%
                    <input type="range" min={0} max={1} step={0.05} value={musicVol} onChange={(e) => setMusicVol(Number(e.target.value))} className="w-full accent-cyan-400" />
                  </label>
                </div>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={handleLaunchSolo}
                  className="flex-1 rounded-lg bg-cyan-400 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-300"
                >
                  Play Solo
                </button>
                {!androidBuild && (
                  <button
                    type="button"
                    onClick={handleCreateMultiplayerRoom}
                    className="flex-1 rounded-lg border border-cyan-500/60 bg-slate-950 py-2.5 text-sm font-semibold text-cyan-300 hover:bg-slate-800"
                  >
                    Host Room
                  </button>
                )}
              </div>
            </aside>
          </div>
        )}

        {/* TAB 2: AIRCRAFT HANGAR (All 6 Authentic PNG Aircraft) */}
        {tab === 'HANGAR' && (
          <section className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-100">Aircraft Hangar</h1>
                <p className="text-sm text-slate-400">
                  Original SKYSHIFT ARENA IV airframes · 360° flight dynamics · Distinct weapon & regeneration profiles
                </p>
              </div>
              <span className="text-xs text-slate-400 font-mono-tabular">
                Active Airframe: {aircraftSpec.displayName}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {Object.values(AIRCRAFT_CATALOG).map((craft) => {
                const isSelected = selectedAircraft === craft.id;
                return (
                  <button
                    key={craft.id}
                    type="button"
                    onClick={() => {
                      setSelectedAircraft(craft.id);
                      persistProfilePatch({ selectedAircraftId: craft.id });
                    }}
                    className={`flex flex-col rounded-xl border p-5 text-left transition-all ${
                      isSelected
                        ? 'border-cyan-400 bg-slate-900/95 shadow-[0_0_24px_rgba(34,211,238,0.16)]'
                        : 'border-slate-800 bg-slate-900/60 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-lg font-bold text-slate-100">{craft.displayName}</h3>
                        <p className="text-xs text-slate-400">{craft.role}</p>
                      </div>
                      {isSelected && (
                        <span className="text-xs font-semibold text-cyan-300">Equipped</span>
                      )}
                    </div>

                    <div className="my-4 flex h-36 items-center justify-center rounded-lg bg-slate-950/75 p-3">
                      <img
                        src={craft.spriteUrl}
                        alt={craft.displayName}
                        referrerPolicy="no-referrer"
                        style={{
                          transform: craft.baseRotationOffsetDeg ? `rotate(${craft.baseRotationOffsetDeg}deg)` : undefined,
                        }}
                        className="h-28 w-28 object-contain drop-shadow-[0_12px_18px_rgba(0,0,0,0.8)]"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs font-mono-tabular border-t border-slate-800 pt-3">
                      <div>
                        <div className="text-slate-400">HP</div>
                        <div className="font-semibold text-emerald-300">{craft.maxHp}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">ARMOR</div>
                        <div className="font-semibold text-sky-300">{craft.maxArmor}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">SPEED</div>
                        <div className="font-semibold text-amber-300">{craft.baseSpeed}</div>
                      </div>
                    </div>

                    <p className="mt-3 text-xs text-slate-400">
                      {craft.primaryWeapon} · {craft.secondaryWeapon} · {craft.specialWeapon}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* TAB 3: MULTIPLAYER ROOM BROWSER & LATE JOIN */}
        {tab === 'MULTIPLAYER' && (
          <section className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-100">Multiplayer War Rooms</h1>
                <p className="text-sm text-slate-400">
                  Late join active matches anytime · Automatic random bot reduction · Lowest-tier difficulty normalization
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Room Code"
                  maxLength={10}
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  className="w-32 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono-tabular text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => handleJoinRoom(joinCodeInput)}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-700"
                >
                  Join Code
                </button>
                <button
                  type="button"
                  onClick={handleCreateMultiplayerRoom}
                  className="rounded-lg bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-300"
                >
                  Create Room
                </button>
                <button
                  type="button"
                  onClick={refreshRooms}
                  aria-label="Refresh rooms"
                  className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800"
                >
                  <RefreshCw className={`h-4 w-4 ${loadingRooms ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {rooms.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-10 text-center space-y-3">
                <Users className="mx-auto h-8 w-8 text-slate-500" />
                <h3 className="font-display text-lg font-semibold text-slate-200">No Active Rooms Yet</h3>
                <p className="text-sm text-slate-400 max-w-md mx-auto">
                  Host a new war room with your chosen arena, team mode, and bot roster. Other pilots can late-join mid-match at any moment.
                </p>
                <button
                  type="button"
                  onClick={handleCreateMultiplayerRoom}
                  className="rounded-lg bg-cyan-400 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-300"
                >
                  Host Active Match
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {rooms.map((r) => (
                  <div
                    key={r.roomCode}
                    className="flex items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/75 p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-tabular text-base font-bold text-cyan-300">{r.roomCode}</span>
                        <span className="text-xs text-slate-400">
                          Host {r.hostCallsign} · {r.status}
                        </span>
                      </div>
                      <div className="text-xs text-slate-300">
                        {ARENA_CATALOG.find((a) => a.id === r.arenaId)?.title || r.arenaId} · {GAME_MODE_CATALOG[r.modeId]?.title || r.modeId}
                      </div>
                      <div className="text-xs text-slate-400 font-mono-tabular">
                        Pilots {r.playerCount}/{r.maxPlayers} · Bots {r.botCount} · Difficulty {r.normalizedDifficulty}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleJoinRoom(r.roomCode, r.arenaId, r.modeId)}
                      className="rounded-lg bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300 whitespace-nowrap"
                    >
                      Late Join
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 4: LEADERBOARD */}
        {tab === 'LEADERBOARD' && (
          <section className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-100">Squadron Leaderboard</h1>
                <p className="text-sm text-slate-400">Top combat pilots ranked by verified sortie high score</p>
              </div>
              <button
                type="button"
                onClick={refreshLeaderboard}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Refresh
              </button>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 text-xs text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Rank</th>
                    <th className="px-4 py-3 font-medium">Pilot</th>
                    <th className="px-4 py-3 font-medium">Airframe</th>
                    <th className="px-4 py-3 font-medium">Difficulty</th>
                    <th className="px-4 py-3 font-medium text-right">Kills</th>
                    <th className="px-4 py-3 font-medium text-right">High Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 font-mono-tabular">
                  {leaderboard.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400 font-sans">
                        No ranked sorties recorded yet. Launch a sortie to claim the #1 slot.
                      </td>
                    </tr>
                  ) : (
                    leaderboard.map((row, idx) => (
                      <tr key={row.userId} className="hover:bg-slate-800/40">
                        <td className="px-4 py-3 text-slate-400">#{idx + 1}</td>
                        <td className="px-4 py-3 font-sans font-semibold text-slate-100">{row.callsign}</td>
                        <td className="px-4 py-3 text-xs text-slate-300">
                          {AIRCRAFT_CATALOG[row.selectedAircraftId]?.displayName || row.selectedAircraftId}
                        </td>
                        <td className="px-4 py-3 text-xs text-cyan-300">{row.unlockedDifficulty}</td>
                        <td className="px-4 py-3 text-right text-slate-300">{row.totalKills}</td>
                        <td className="px-4 py-3 text-right font-bold text-amber-300">{row.highScore}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
