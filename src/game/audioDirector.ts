export type VoiceLang = 'en' | 'id';

interface VoiceLineSpec {
  key: string;
  text: string;
  lang: VoiceLang;
  priority: number;
}

export const VOICE_LINES: Record<string, VoiceLineSpec> = {
  RAMPAGE: { key: 'RAMPAGE', text: 'Rampage!', lang: 'en', priority: 7 },
  DOUBLE_KILL: { key: 'DOUBLE_KILL', text: 'Double kill!', lang: 'en', priority: 6 },
  TRIPLE_KILL: { key: 'TRIPLE_KILL', text: 'Triple kill!', lang: 'en', priority: 7 },
  MULTI_KILL: { key: 'MULTI_KILL', text: 'Multi kill!', lang: 'en', priority: 7 },
  DOMINATING: { key: 'DOMINATING', text: 'Dominating!', lang: 'en', priority: 8 },
  UNSTOPPABLE: { key: 'UNSTOPPABLE', text: 'Unstoppable!', lang: 'en', priority: 9 },
  GODLIKE: { key: 'GODLIKE', text: 'Godlike!', lang: 'en', priority: 9 },
  TARGET_LOCKED: { key: 'TARGET_LOCKED', text: 'Target locked!', lang: 'en', priority: 4 },
  MISSILE_INCOMING: { key: 'MISSILE_INCOMING', text: 'Missile incoming!', lang: 'en', priority: 8 },
  CRITICAL_DAMAGE: { key: 'CRITICAL_DAMAGE', text: 'Critical damage!', lang: 'en', priority: 8 },
  DIVINE_POWER: { key: 'DIVINE_POWER', text: 'Divine power acquired!', lang: 'en', priority: 10 },
  GOD_MODE: { key: 'GOD_MODE', text: 'God mode activated!', lang: 'en', priority: 10 },
  COSMIC_ENEMY: { key: 'COSMIC_ENEMY', text: 'Warning! Cosmic enemy detected! All units, attack the boss!', lang: 'en', priority: 10 },
  MBG_DETECTED_EN: { key: 'MBG_DETECTED_EN', text: 'Warning! M B G anomaly detected! Bot boss has emerged!', lang: 'en', priority: 10 },

  // Authentic Indonesian cues (spoken with id-ID voice only)
  ID_SAYA_AKAN_LAWAN: { key: 'ID_SAYA_AKAN_LAWAN', text: 'Saya akan lawan!', lang: 'id', priority: 8 },
  ID_AYO_HADAPI: { key: 'ID_AYO_HADAPI', text: 'Ayo, hadapi saya!', lang: 'id', priority: 7 },
  ID_MUSUH_SEMESTA: { key: 'ID_MUSUH_SEMESTA', text: 'Musuh semesta muncul! Semua unit, serang Boss!', lang: 'id', priority: 10 },
  ID_MESIN_RUSAK: { key: 'ID_MESIN_RUSAK', text: 'Mesin rusak!', lang: 'id', priority: 8 },
  ID_BELUM_MENYERAH: { key: 'ID_BELUM_MENYERAH', text: 'Saya belum menyerah!', lang: 'id', priority: 8 },
  ID_KEKUATAN_DEWA: { key: 'ID_KEKUATAN_DEWA', text: 'Kekuatan Dewa aktif!', lang: 'id', priority: 10 },
  ID_NAMPAN_MBG: { key: 'ID_NAMPAN_MBG', text: 'Nampan M B G terdeteksi! BOT berubah menjadi Boss!', lang: 'id', priority: 10 },
};

export class AudioDirector {
  private ctx: AudioContext | null = null;
  private voiceVolume = 0.85;
  private sfxVolume = 0.7;
  private musicVolume = 0.32;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private lastSpokenByKey = new Map<string, number>();
  private lastAnyVoiceAt = 0;
  private lastSfxAt = new Map<string, number>();
  private voicesLoaded = false;
  private enVoice: SpeechSynthesisVoice | null = null;
  private idVoice: SpeechSynthesisVoice | null = null;

  constructor() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.refreshVoices();
      window.speechSynthesis.onvoiceschanged = () => this.refreshVoices();
    }
  }

  private refreshVoices(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return;
    this.voicesLoaded = true;
    this.enVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en-gb')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
      null;
    this.idVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith('id-id')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('id')) ||
      null;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setVolumes(voice: number, sfx: number, music: number): void {
    this.voiceVolume = Math.max(0, Math.min(1, voice));
    this.sfxVolume = Math.max(0, Math.min(1, sfx));
    this.musicVolume = Math.max(0, Math.min(1, music));
  }

  getVolumes() {
    return { voice: this.voiceVolume, sfx: this.sfxVolume, music: this.musicVolume };
  }

  startMusic(): void {
    if (typeof window === 'undefined') return;
    this.ensureContext();
    if (this.musicTimer !== null) return;
    const bassNotes = [55, 55, 65.41, 49, 55, 55, 73.42, 61.74];
    this.musicTimer = window.setInterval(() => {
      if (this.musicVolume <= 0.01) return;
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      const freq = bassNotes[this.musicStep % bassNotes.length];
      this.musicStep += 1;

      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(240 + (this.musicStep % 4) * 55, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(this.musicVolume * 0.08, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);
    }, 380);
  }

  stopMusic(): void {
    if (this.musicTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  /**
   * Speaks a voice line using native language locale matching (en-US/en-GB vs id-ID)
   * with strict anti-spam cooldowns.
   */
  speakLine(lineKey: string, pitch = 1.0, rate = 1.04, cooldownMs = 2600): void {
    if (this.voiceVolume <= 0.02 || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const spec = VOICE_LINES[lineKey];
    if (!spec) return;

    const now = Date.now();
    const lastKey = this.lastSpokenByKey.get(lineKey) || 0;
    if (now - lastKey < cooldownMs) return;
    if (now - this.lastAnyVoiceAt < 950 && spec.priority < 9) return;

    if (!this.voicesLoaded) this.refreshVoices();

    // Prevent mismatched accent reading: only speak Indonesian if an Indonesian voice is available
    // OR strictly set utter.lang = 'id-ID' so browser TTS selects native Indonesian engine.
    const utter = new SpeechSynthesisUtterance(spec.text);
    utter.lang = spec.lang === 'id' ? 'id-ID' : 'en-US';
    if (spec.lang === 'en' && this.enVoice) utter.voice = this.enVoice;
    if (spec.lang === 'id' && this.idVoice) utter.voice = this.idVoice;
    utter.volume = this.voiceVolume;
    utter.pitch = pitch;
    utter.rate = rate;

    if (spec.priority >= 9) {
      window.speechSynthesis.cancel();
    }
    window.speechSynthesis.speak(utter);
    this.lastSpokenByKey.set(lineKey, now);
    this.lastAnyVoiceAt = now;
  }

  playSfx(
    kind:
      | 'GUN'
      | 'LASER'
      | 'PLASMA'
      | 'MISSILE'
      | 'EXPLOSION'
      | 'SHIELD'
      | 'BOOST'
      | 'PICKUP'
      | 'DIVINE'
      | 'EVIL'
      | 'MBG_MAGNET'
      | 'MBG_BOSS'
  ): void {
    if (this.sfxVolume <= 0.01) return;
    const nowMs = Date.now();
    const minGap = kind === 'GUN' || kind === 'LASER' ? 55 : 110;
    if (nowMs - (this.lastSfxAt.get(kind) || 0) < minGap) return;
    this.lastSfxAt.set(kind, nowMs);

    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const vol = this.sfxVolume;

    const makeTone = (
      type: OscillatorType,
      fStart: number,
      fEnd: number,
      dur: number,
      gainPeak: number,
      delay = 0
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(fStart, t + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), t + delay + dur);
      gain.gain.setValueAtTime(0.001, t + delay);
      gain.gain.exponentialRampToValueAtTime(gainPeak * vol, t + delay + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t + delay);
      osc.stop(t + delay + dur + 0.02);
    };

    switch (kind) {
      case 'GUN':
        makeTone('square', 280, 90, 0.07, 0.09);
        break;
      case 'LASER':
        makeTone('sawtooth', 920, 240, 0.09, 0.09);
        break;
      case 'PLASMA':
        makeTone('triangle', 480, 140, 0.14, 0.13);
        break;
      case 'MISSILE':
        makeTone('sawtooth', 190, 560, 0.28, 0.16);
        makeTone('sine', 120, 60, 0.32, 0.14);
        break;
      case 'EXPLOSION':
        makeTone('sawtooth', 140, 28, 0.42, 0.25);
        makeTone('triangle', 85, 22, 0.48, 0.22);
        break;
      case 'SHIELD':
        makeTone('sine', 340, 720, 0.24, 0.15);
        break;
      case 'BOOST':
        makeTone('sawtooth', 150, 420, 0.22, 0.12);
        break;
      case 'PICKUP':
        makeTone('sine', 520, 880, 0.14, 0.14);
        makeTone('sine', 780, 1170, 0.16, 0.12, 0.07);
        break;
      case 'DIVINE':
        makeTone('sine', 440, 880, 0.45, 0.18);
        makeTone('triangle', 660, 1320, 0.55, 0.16, 0.06);
        makeTone('sine', 880, 1760, 0.6, 0.14, 0.12);
        break;
      case 'EVIL':
        makeTone('sawtooth', 130, 38, 0.65, 0.24);
        makeTone('square', 92, 46, 0.55, 0.16, 0.08);
        break;
      case 'MBG_MAGNET':
        makeTone('triangle', 620, 930, 0.12, 0.14);
        makeTone('sine', 930, 680, 0.14, 0.12, 0.09);
        break;
      case 'MBG_BOSS':
        makeTone('square', 330, 660, 0.18, 0.18);
        makeTone('square', 440, 880, 0.22, 0.18, 0.14);
        makeTone('sawtooth', 110, 55, 0.5, 0.24, 0.2);
        break;
    }
  }

  dispose(): void {
    this.stopMusic();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }
}
