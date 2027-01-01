/**
 * Mobile-tuned Dark Souls Web Audio engine + Android haptic feedback.
 * - Real CC0 studio Foley footsteps (light / heavy / hoof), warm chess settle, meaty melee cleaves,
 *   dark-gothic Souls stingers (Bonfire Lit promote, solemn cathedral victory, hollow metallic defeat,
 *   muffled iron bell + string scrape check), and 5-archetype warrior voices:
 *   1. Noble Humans/Knights (human)
 *   2. Queens/Valkyries (valkyrie crisp, valkyrie_abyss darker reverb)
 *   3. Beast Knights (beast — stag/minotaur snort, bellow & monster fall)
 *   4. Magma Golem (golem — tectonic stone roar + lava crackle, boulder crumble; zero human voice)
 *   5. Abyssal Demons/Hollows (abyssal — demonic growl / hollow hiss + echoing death wail)
 * - Live-adjustable Audio Settings persisted to localStorage (Music, SFX & Voices, Cathedral Wind, Haptics, Mute)
 * - Warm mobile mastering curve (no harsh 1.5-2kHz tin-can boost) + Android Chrome gesture unlock
 * - Auto-suspends cleanly when browser tab is backgrounded
 */

import type { StepWeight, VoiceArchetype } from "../scene/PieceRoster";

const SETTINGS_KEY = "souls_chess_audio_v2";
const LEGACY_MUTE_KEY = "souls_chess_muted";

type CueKey =
  | "select"
  | "inspect"
  | "move"
  | "step_light"
  | "step_heavy"
  | "step_hoof"
  | "swing"
  | "capture"
  | "capture_heavy"
  | "voice_atk_m1"
  | "voice_atk_m2"
  | "voice_hit_m1"
  | "voice_hit_m2"
  | "voice_atk_f"
  | "voice_hit_f"
  | "voice_atk_f_abyss"
  | "voice_hit_f_abyss"
  | "voice_atk_beast1"
  | "voice_atk_beast2"
  | "voice_hit_beast"
  | "voice_atk_golem"
  | "voice_hit_golem"
  | "voice_atk_abyss1"
  | "voice_atk_abyss2"
  | "voice_hit_abyss1"
  | "voice_hit_abyss2"
  | "check"
  | "promo_open"
  | "promote"
  | "victory"
  | "defeat"
  | "bgm"
  | "ambience";

const SFX_KEYS: CueKey[] = [
  "select",
  "inspect",
  "move",
  "step_light",
  "step_heavy",
  "step_hoof",
  "swing",
  "capture",
  "capture_heavy",
  "voice_atk_m1",
  "voice_atk_m2",
  "voice_hit_m1",
  "voice_hit_m2",
  "voice_atk_f",
  "voice_hit_f",
  "voice_atk_f_abyss",
  "voice_hit_f_abyss",
  "voice_atk_beast1",
  "voice_atk_beast2",
  "voice_hit_beast",
  "voice_atk_golem",
  "voice_hit_golem",
  "voice_atk_abyss1",
  "voice_atk_abyss2",
  "voice_hit_abyss1",
  "voice_hit_abyss2",
  "check",
  "promo_open",
  "promote",
  "victory",
  "defeat",
];

const LOOP_KEYS: CueKey[] = ["bgm", "ambience"];

const AUDIO_URLS: Record<CueKey, string> = {
  select: "./assets/audio/select.mp3",
  inspect: "./assets/audio/inspect.mp3",
  move: "./assets/audio/move.mp3",
  step_light: "./assets/audio/step_light.mp3",
  step_heavy: "./assets/audio/step_heavy.mp3",
  step_hoof: "./assets/audio/step_hoof.mp3",
  swing: "./assets/audio/swing.mp3",
  capture: "./assets/audio/capture.mp3",
  capture_heavy: "./assets/audio/capture_heavy.mp3",
  voice_atk_m1: "./assets/audio/voice_atk_m1.mp3",
  voice_atk_m2: "./assets/audio/voice_atk_m2.mp3",
  voice_hit_m1: "./assets/audio/voice_hit_m1.mp3",
  voice_hit_m2: "./assets/audio/voice_hit_m2.mp3",
  voice_atk_f: "./assets/audio/voice_atk_f.mp3",
  voice_hit_f: "./assets/audio/voice_hit_f.mp3",
  voice_atk_f_abyss: "./assets/audio/voice_atk_f_abyss.mp3",
  voice_hit_f_abyss: "./assets/audio/voice_hit_f_abyss.mp3",
  voice_atk_beast1: "./assets/audio/voice_atk_beast1.mp3",
  voice_atk_beast2: "./assets/audio/voice_atk_beast2.mp3",
  voice_hit_beast: "./assets/audio/voice_hit_beast.mp3",
  voice_atk_golem: "./assets/audio/voice_atk_golem.mp3",
  voice_hit_golem: "./assets/audio/voice_hit_golem.mp3",
  voice_atk_abyss1: "./assets/audio/voice_atk_abyss1.mp3",
  voice_atk_abyss2: "./assets/audio/voice_atk_abyss2.mp3",
  voice_hit_abyss1: "./assets/audio/voice_hit_abyss1.mp3",
  voice_hit_abyss2: "./assets/audio/voice_hit_abyss2.mp3",
  check: "./assets/audio/check.mp3",
  promo_open: "./assets/audio/promo_open.mp3",
  promote: "./assets/audio/promote.mp3",
  victory: "./assets/audio/victory.mp3",
  defeat: "./assets/audio/defeat.mp3",
  bgm: "./assets/audio/bgm.mp3",
  ambience: "./assets/audio/ambience.mp3",
};

export interface AudioSettings {
  muted: boolean;
  musicVol: number;     // 0..1
  sfxVol: number;       // 0..1 (SFX + Voices)
  ambienceVol: number;  // 0..1 (Cathedral Wind, default 0 so BGM stays crisp)
  haptics: boolean;
}

export interface SoundStatus {
  muted: boolean;
  ctxState: string;
  loadedBuffers: number;
  totalBuffers: number;
  bgmPlaying: boolean;
  ambiencePlaying: boolean;
  settings: AudioSettings;
}

export interface SoundController {
  isMuted: () => boolean;
  setMuted: (muted: boolean) => void;
  toggleMute: () => boolean;
  getSettings: () => AudioSettings;
  updateSettings: (patch: Partial<AudioSettings>) => AudioSettings;
  unlock: () => void;
  setDuelIntensity: (active: boolean) => void;
  playSelect: () => void;
  playInspect: () => void;
  playFootstep: (weight?: StepWeight) => void;
  playMove: (heavy?: boolean) => void;
  playSwing: () => void;
  playAttackVoice: (archetype: VoiceArchetype) => void;
  playDefeatVoice: (archetype: VoiceArchetype) => void;
  playCaptureImpact: (heavy?: boolean) => void;
  playPreviewClash: () => void;
  playCheck: () => void;
  playPromoOpen: () => void;
  playPromote: () => void;
  playGameOver: (victory: boolean) => void;
  getStatus: () => SoundStatus;
}

const DEFAULT_SETTINGS: AudioSettings = {
  muted: false,
  musicVol: 0.78,
  sfxVol: 0.90,
  ambienceVol: 0.0,
  haptics: true,
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

function loadSettings(): AudioSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AudioSettings>;
      return {
        muted: Boolean(parsed.muted),
        musicVol: clamp01(parsed.musicVol ?? DEFAULT_SETTINGS.musicVol),
        sfxVol: clamp01(parsed.sfxVol ?? DEFAULT_SETTINGS.sfxVol),
        ambienceVol: clamp01(parsed.ambienceVol ?? DEFAULT_SETTINGS.ambienceVol),
        haptics: parsed.haptics !== false,
      };
    }
    const legacyMute = window.localStorage.getItem(LEGACY_MUTE_KEY) === "1";
    return { ...DEFAULT_SETTINGS, muted: legacyMute };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function createSoundFX(): SoundController {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let sfxGain: GainNode | null = null;
  let bgmGain: GainNode | null = null;
  let ambienceGain: GainNode | null = null;

  let bgmSource: AudioBufferSourceNode | null = null;
  let ambienceSource: AudioBufferSourceNode | null = null;
  let duelActive = false;
  let settings: AudioSettings = loadSettings();
  const PREVIEW_MATCHUPS: Array<[VoiceArchetype, VoiceArchetype]> = [
    ["human", "abyssal"],
    ["golem", "abyssal"],
    ["beast", "valkyrie_abyss"],
    ["valkyrie", "beast"],
  ];
  let previewIdx = 0;

  const rawBytes = new Map<CueKey, ArrayBuffer>();
  const buffers = new Map<CueKey, AudioBuffer>();
  const decoding = new Set<CueKey>();
  let prefetchedSfx = false;
  let prefetchedLoops = false;

  const BGM_BASE_SCALE = 0.34;
  const BGM_DUEL_SCALE = 0.44;
  const AMBIENCE_SCALE = 0.28;

  const saveSettings = () => {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      window.localStorage.setItem(LEGACY_MUTE_KEY, settings.muted ? "1" : "0");
    } catch {
      // Ignore private mode errors
    }
  };

  const targetBgmGain = () =>
    settings.muted ? 0 : settings.musicVol * (duelActive ? BGM_DUEL_SCALE : BGM_BASE_SCALE);

  const targetAmbienceGain = () =>
    settings.muted ? 0 : settings.ambienceVol * AMBIENCE_SCALE;

  const targetSfxGain = () =>
    settings.muted ? 0 : settings.sfxVol * 1.05;

  const applyGains = (rampSec = 0.05) => {
    if (!ctx) return;
    const t = ctx.currentTime;
    if (masterGain) {
      masterGain.gain.cancelScheduledValues(t);
      masterGain.gain.setTargetAtTime(settings.muted ? 0 : 1.12, t, rampSec);
    }
    if (sfxGain) {
      sfxGain.gain.cancelScheduledValues(t);
      sfxGain.gain.setTargetAtTime(targetSfxGain(), t, rampSec);
    }
    if (bgmGain) {
      bgmGain.gain.cancelScheduledValues(t);
      bgmGain.gain.setTargetAtTime(targetBgmGain(), t, rampSec);
    }
    if (ambienceGain) {
      ambienceGain.gain.cancelScheduledValues(t);
      ambienceGain.gain.setTargetAtTime(targetAmbienceGain(), t, rampSec);
    }
  };

  const prefetchKey = async (key: CueKey) => {
    if (rawBytes.has(key) || buffers.has(key)) return;
    try {
      const res = await fetch(AUDIO_URLS[key]);
      if (!res.ok) return;
      const arr = await res.arrayBuffer();
      rawBytes.set(key, arr);
      if (ctx) {
        void decodeKey(key);
      }
    } catch {
      // Fallback stays available
    }
  };

  const prefetchSfxNow = () => {
    if (prefetchedSfx) return;
    prefetchedSfx = true;
    for (const k of SFX_KEYS) void prefetchKey(k);
  };

  const prefetchLoopsSoon = () => {
    if (prefetchedLoops) return;
    prefetchedLoops = true;
    for (const k of LOOP_KEYS) void prefetchKey(k);
  };

  const stopLoop = (key: "bgm" | "ambience") => {
    if (key === "bgm" && bgmSource) {
      try { bgmSource.stop(); } catch { /* ignore */ }
      bgmSource = null;
    } else if (key === "ambience" && ambienceSource) {
      try { ambienceSource.stop(); } catch { /* ignore */ }
      ambienceSource = null;
    }
  };

  const startLoopIfReady = (key: "bgm" | "ambience") => {
    if (settings.muted || !ctx || ctx.state !== "running") return;
    const buf = buffers.get(key);
    if (!buf) return;

    if (key === "bgm") {
      if (settings.musicVol <= 0.005) {
        stopLoop("bgm");
        return;
      }
      if (!bgmSource && bgmGain) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(bgmGain);
        const t = ctx.currentTime;
        bgmGain.gain.cancelScheduledValues(t);
        bgmGain.gain.setValueAtTime(0.001, t);
        bgmGain.gain.linearRampToValueAtTime(targetBgmGain(), t + 1.2);
        src.start(t);
        src.onended = () => { if (bgmSource === src) bgmSource = null; };
        bgmSource = src;
      }
    } else if (key === "ambience") {
      if (settings.ambienceVol <= 0.005) {
        stopLoop("ambience");
        return;
      }
      if (!ambienceSource && ambienceGain) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(ambienceGain);
        const t = ctx.currentTime;
        ambienceGain.gain.cancelScheduledValues(t);
        ambienceGain.gain.setValueAtTime(0.001, t);
        ambienceGain.gain.linearRampToValueAtTime(targetAmbienceGain(), t + 1.1);
        src.start(t);
        src.onended = () => { if (ambienceSource === src) ambienceSource = null; };
        ambienceSource = src;
      }
    }
  };

  const decodeKey = async (key: CueKey) => {
    if (!ctx || buffers.has(key) || decoding.has(key)) return;
    const bytes = rawBytes.get(key);
    if (!bytes) return;
    decoding.add(key);
    try {
      const decoded = await ctx.decodeAudioData(bytes.slice(0));
      buffers.set(key, decoded);
      if (key === "bgm" || key === "ambience") {
        startLoopIfReady(key);
      }
    } catch {
      // Ignore corrupt/cancelled decode
    } finally {
      decoding.delete(key);
    }
  };

  const decodeAllReady = () => {
    for (const k of rawBytes.keys()) {
      if (!buffers.has(k)) void decodeKey(k);
    }
  };

  const ensureGraph = (): AudioContext | null => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!ctx) {
      ctx = new AudioCtx();

      // Warm, natural mobile mastering chain (avoids harsh 1.5-2kHz tin-can resonance)
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 100;

      const warmEq = ctx.createBiquadFilter();
      warmEq.type = "peaking";
      warmEq.frequency.value = 380;
      warmEq.Q.value = 0.9;
      warmEq.gain.value = 1.6;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 14;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.005;
      comp.release.value = 0.16;

      masterGain = ctx.createGain();
      masterGain.gain.value = settings.muted ? 0 : 1.12;

      sfxGain = ctx.createGain();
      sfxGain.gain.value = targetSfxGain();

      bgmGain = ctx.createGain();
      bgmGain.gain.value = targetBgmGain();

      ambienceGain = ctx.createGain();
      ambienceGain.gain.value = targetAmbienceGain();

      sfxGain.connect(hp);
      bgmGain.connect(hp);
      ambienceGain.connect(hp);
      hp.connect(warmEq);
      warmEq.connect(comp);
      comp.connect(masterGain);
      masterGain.connect(ctx.destination);

      decodeAllReady();
    }
    return ctx;
  };

  const kickHardwareAudio = (c: AudioContext) => {
    try {
      const silent = c.createBuffer(1, 1, c.sampleRate);
      const src = c.createBufferSource();
      src.buffer = silent;
      src.connect(c.destination);
      src.start(0);
    } catch {
      // Ignore
    }
  };

  const unlock = () => {
    prefetchSfxNow();
    prefetchLoopsSoon();
    if (settings.muted) return;

    const c = ensureGraph();
    if (!c) return;

    const afterRunning = () => {
      decodeAllReady();
      startLoopIfReady("bgm");
      startLoopIfReady("ambience");
    };

    if (c.state === "suspended") {
      kickHardwareAudio(c);
      c.resume().then(afterRunning).catch(() => {});
    } else if (c.state === "running") {
      afterRunning();
    }
  };

  const vibrate = (pattern: number | number[]) => {
    if (settings.muted || !settings.haptics) return;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore when blocked
    }
  };

  const playWarmFallback = (freqStart: number, freqEnd: number, dur: number, gainPeak: number) => {
    if (settings.muted || settings.sfxVol <= 0.005 || !ctx || !sfxGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freqStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(140, freqEnd), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  };

  const playBuffer = (key: CueKey, volume = 1.0, rateMin = 1.0, rateMax = 1.0, delaySec = 0): boolean => {
    if (settings.muted || settings.sfxVol <= 0.005) return false;
    const c = ensureGraph();
    if (!c || !sfxGain) return false;
    if (c.state === "suspended") {
      c.resume().catch(() => {});
    }
    const buf = buffers.get(key);
    if (!buf) {
      void prefetchKey(key);
      return false;
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const rate = rateMin === rateMax ? rateMin : rateMin + Math.random() * (rateMax - rateMin);
    src.playbackRate.value = rate;

    const g = c.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(sfxGain);
    src.start(c.currentTime + delaySec);
    return true;
  };

  const duckBgmBriefly = (duckFactor: number, holdSec: number) => {
    if (!ctx || !bgmGain || settings.muted || settings.musicVol <= 0.005) return;
    const t = ctx.currentTime;
    bgmGain.gain.cancelScheduledValues(t);
    bgmGain.gain.setTargetAtTime(targetBgmGain() * duckFactor, t, 0.06);
    bgmGain.gain.setTargetAtTime(targetBgmGain(), t + holdSec, 0.45);
  };

  prefetchSfxNow();
  window.setTimeout(prefetchLoopsSoon, 550);

  const gestureUnlock = () => unlock();
  window.addEventListener("pointerup", gestureUnlock, { passive: true });
  window.addEventListener("touchend", gestureUnlock, { passive: true });
  window.addEventListener("click", gestureUnlock, { passive: true });
  window.addEventListener("keydown", gestureUnlock, { passive: true });

  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.visibilityState === "hidden") {
      if (ctx.state === "running") ctx.suspend().catch(() => {});
    } else if (!settings.muted && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  });

  return {
    isMuted: () => settings.muted,

    getSettings: () => ({ ...settings }),

    updateSettings(patch: Partial<AudioSettings>): AudioSettings {
      settings = {
        muted: patch.muted !== undefined ? Boolean(patch.muted) : settings.muted,
        musicVol: patch.musicVol !== undefined ? clamp01(patch.musicVol) : settings.musicVol,
        sfxVol: patch.sfxVol !== undefined ? clamp01(patch.sfxVol) : settings.sfxVol,
        ambienceVol: patch.ambienceVol !== undefined ? clamp01(patch.ambienceVol) : settings.ambienceVol,
        haptics: patch.haptics !== undefined ? Boolean(patch.haptics) : settings.haptics,
      };
      saveSettings();

      if (settings.muted) {
        stopLoop("bgm");
        stopLoop("ambience");
      } else {
        unlock();
        if (settings.musicVol <= 0.005) stopLoop("bgm");
        else startLoopIfReady("bgm");
        if (settings.ambienceVol <= 0.005) stopLoop("ambience");
        else startLoopIfReady("ambience");
      }
      applyGains(0.05);
      return { ...settings };
    },

    setMuted(next: boolean) {
      this.updateSettings({ muted: next });
    },

    toggleMute() {
      const next = !settings.muted;
      this.updateSettings({ muted: next });
      if (!next) this.playSelect();
      return next;
    },

    unlock,

    setDuelIntensity(active: boolean) {
      duelActive = active;
      if (!ctx || !bgmGain || settings.muted) return;
      const t = ctx.currentTime;
      bgmGain.gain.cancelScheduledValues(t);
      bgmGain.gain.setTargetAtTime(targetBgmGain(), t, 0.25);
    },

    playSelect() {
      vibrate(8);
      if (!playBuffer("select", 0.72, 0.96, 1.05)) {
        playWarmFallback(480, 290, 0.05, 0.24);
      }
    },

    playInspect() {
      vibrate(7);
      if (!playBuffer("inspect", 0.65, 0.97, 1.03)) {
        playWarmFallback(560, 500, 0.11, 0.20);
      }
    },

    playFootstep(weight: StepWeight = "light") {
      if (weight === "heavy") {
        playBuffer("step_heavy", 0.78, 0.90, 1.04);
      } else if (weight === "hoof") {
        playBuffer("step_hoof", 0.72, 0.94, 1.08);
      } else {
        playBuffer("step_light", 0.62, 0.92, 1.08);
      }
    },

    playMove(heavy = false) {
      vibrate(heavy ? 18 : 11);
      const vol = heavy ? 0.88 : 0.72;
      const rateMin = heavy ? 0.84 : 0.95;
      const rateMax = heavy ? 0.94 : 1.05;
      if (!playBuffer("move", vol, rateMin, rateMax)) {
        playWarmFallback(heavy ? 240 : 320, 150, 0.14, 0.30);
      }
    },

    playSwing() {
      if (!playBuffer("swing", 0.82, 0.93, 1.07)) {
        playWarmFallback(640, 260, 0.16, 0.22);
      }
    },

    playAttackVoice(archetype: VoiceArchetype) {
      switch (archetype) {
        case "valkyrie":
          playBuffer("voice_atk_f", 0.88, 0.96, 1.05);
          break;
        case "valkyrie_abyss":
          playBuffer("voice_atk_f_abyss", 0.92, 0.96, 1.03);
          break;
        case "beast": {
          const key: CueKey = Math.random() < 0.5 ? "voice_atk_beast1" : "voice_atk_beast2";
          playBuffer(key, 0.94, 0.93, 1.04);
          break;
        }
        case "golem":
          playBuffer("voice_atk_golem", 0.96, 0.94, 1.04);
          break;
        case "abyssal": {
          const key: CueKey = Math.random() < 0.5 ? "voice_atk_abyss1" : "voice_atk_abyss2";
          playBuffer(key, 0.94, 0.93, 1.05);
          break;
        }
        case "human":
        default: {
          const key: CueKey = Math.random() < 0.5 ? "voice_atk_m1" : "voice_atk_m2";
          playBuffer(key, 0.90, 0.92, 1.05);
          break;
        }
      }
    },

    playDefeatVoice(archetype: VoiceArchetype) {
      switch (archetype) {
        case "valkyrie":
          playBuffer("voice_hit_f", 0.92, 0.96, 1.04, 0.04);
          break;
        case "valkyrie_abyss":
          playBuffer("voice_hit_f_abyss", 0.95, 0.96, 1.03, 0.04);
          break;
        case "beast":
          playBuffer("voice_hit_beast", 0.96, 0.93, 1.04, 0.04);
          break;
        case "golem":
          playBuffer("voice_hit_golem", 0.98, 0.94, 1.04, 0.04);
          break;
        case "abyssal": {
          const key: CueKey = Math.random() < 0.5 ? "voice_hit_abyss1" : "voice_hit_abyss2";
          playBuffer(key, 0.96, 0.93, 1.04, 0.04);
          break;
        }
        case "human":
        default: {
          const key: CueKey = Math.random() < 0.5 ? "voice_hit_m1" : "voice_hit_m2";
          playBuffer(key, 0.94, 0.92, 1.04, 0.04);
          break;
        }
      }
    },

    playCaptureImpact(heavy = false) {
      vibrate(heavy ? [22, 28, 56] : [16, 24, 40]);
      const key: CueKey = heavy ? "capture_heavy" : "capture";
      const vol = heavy ? 1.22 : 1.06;
      const rateMin = heavy ? 0.93 : 0.96;
      const rateMax = heavy ? 1.02 : 1.06;
      if (!playBuffer(key, vol, rateMin, rateMax)) {
        playWarmFallback(420, 160, 0.24, 0.45);
      }
    },

    playPreviewClash() {
      this.unlock();
      const [atkArch, defArch] = PREVIEW_MATCHUPS[previewIdx % PREVIEW_MATCHUPS.length];
      previewIdx++;
      this.playSwing();
      this.playAttackVoice(atkArch);
      window.setTimeout(() => {
        this.playCaptureImpact(true);
        this.playDefeatVoice(defArch);
      }, 210);
    },

    playCheck() {
      vibrate([32, 48, 42]);
      duckBgmBriefly(0.35, 1.6);
      if (!playBuffer("check", 1.02, 0.98, 1.02)) {
        playWarmFallback(480, 440, 0.72, 0.40);
      }
    },

    playPromoOpen() {
      vibrate(12);
      if (!playBuffer("promo_open", 0.85, 0.98, 1.02)) {
        playWarmFallback(280, 210, 0.32, 0.22);
      }
    },

    playPromote() {
      vibrate([20, 30, 34]);
      duckBgmBriefly(0.42, 1.4);
      if (!playBuffer("promote", 1.06, 1.0, 1.0)) {
        playWarmFallback(520, 780, 0.45, 0.38);
      }
    },

    playGameOver(victory: boolean) {
      vibrate(victory ? [28, 42, 28, 42, 70] : [75, 55, 110]);
      duckBgmBriefly(0.22, 2.4);
      const key: CueKey = victory ? "victory" : "defeat";
      if (!playBuffer(key, 1.08, 1.0, 1.0)) {
        playWarmFallback(victory ? 520 : 280, victory ? 780 : 170, 1.0, 0.42);
      }
    },

    getStatus(): SoundStatus {
      return {
        muted: settings.muted,
        ctxState: ctx ? ctx.state : "uninitialized",
        loadedBuffers: buffers.size,
        totalBuffers: SFX_KEYS.length + LOOP_KEYS.length,
        bgmPlaying: Boolean(bgmSource),
        ambiencePlaying: Boolean(ambienceSource),
        settings: { ...settings },
      };
    },
  };
}
