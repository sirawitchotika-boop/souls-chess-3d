/**
 * Mobile-tuned Dark Souls Web Audio engine + Android haptic feedback.
 * - Plays real CC0 1.0 recorded & mastered SFX, Gothic Cathedral BGM, and torch/wind ambience
 * - Unlocks reliably on Android Chrome (pointerup / touchend / click / keydown + silent kick buffer)
 * - Routes through phone-speaker EQ (+3 dB @ 1.5 kHz) + DynamicsCompressor so sounds punch clearly
 *   on small mobile speakers instead of vanishing into sub-bass
 * - Auto-pauses when browser tab is backgrounded, and falls back to midrange synth if still loading
 */

const STORAGE_KEY = "souls_chess_muted";

type CueKey =
  | "select"
  | "inspect"
  | "move"
  | "swing"
  | "capture"
  | "check"
  | "promote"
  | "victory"
  | "defeat"
  | "bgm"
  | "ambience";

const SFX_KEYS: CueKey[] = [
  "select",
  "inspect",
  "move",
  "swing",
  "capture",
  "check",
  "promote",
  "victory",
  "defeat",
];

const LOOP_KEYS: CueKey[] = ["bgm", "ambience"];

const AUDIO_URLS: Record<CueKey, string> = {
  select: "./assets/audio/select.mp3",
  inspect: "./assets/audio/inspect.mp3",
  move: "./assets/audio/move.mp3",
  swing: "./assets/audio/swing.mp3",
  capture: "./assets/audio/capture.mp3",
  check: "./assets/audio/check.mp3",
  promote: "./assets/audio/promote.mp3",
  victory: "./assets/audio/victory.mp3",
  defeat: "./assets/audio/defeat.mp3",
  bgm: "./assets/audio/bgm.mp3",
  ambience: "./assets/audio/ambience.mp3",
};

export interface SoundStatus {
  muted: boolean;
  ctxState: string;
  loadedBuffers: number;
  totalBuffers: number;
  bgmPlaying: boolean;
  ambiencePlaying: boolean;
}

export interface SoundController {
  isMuted: () => boolean;
  setMuted: (muted: boolean) => void;
  toggleMute: () => boolean;
  unlock: () => void;
  setDuelIntensity: (active: boolean) => void;
  playSelect: () => void;
  playInspect: () => void;
  playMove: (heavy?: boolean) => void;
  playSwing: () => void;
  playCaptureImpact: (heavy?: boolean) => void;
  playCheck: () => void;
  playPromote: () => void;
  playGameOver: (victory: boolean) => void;
  getStatus: () => SoundStatus;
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
  let muted = false;

  const rawBytes = new Map<CueKey, ArrayBuffer>();
  const buffers = new Map<CueKey, AudioBuffer>();
  const decoding = new Set<CueKey>();
  let prefetchedSfx = false;
  let prefetchedLoops = false;

  try {
    muted = window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    muted = false;
  }

  const BGM_BASE_VOL = 0.24;
  const BGM_DUEL_VOL = 0.34;
  const AMBIENCE_VOL = 0.21;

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
      // Network error: procedural fallback remains available
    }
  };

  const prefetchSfxNow = () => {
    if (prefetchedSfx) return;
    prefetchedSfx = true;
    for (const k of SFX_KEYS) {
      void prefetchKey(k);
    }
  };

  const prefetchLoopsSoon = () => {
    if (prefetchedLoops) return;
    prefetchedLoops = true;
    for (const k of LOOP_KEYS) {
      void prefetchKey(k);
    }
  };

  const startLoopIfReady = (key: "bgm" | "ambience") => {
    if (muted || !ctx || ctx.state !== "running") return;
    const buf = buffers.get(key);
    if (!buf) return;

    if (key === "bgm" && !bgmSource && bgmGain) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(bgmGain);
      const t = ctx.currentTime;
      bgmGain.gain.cancelScheduledValues(t);
      bgmGain.gain.setValueAtTime(0.001, t);
      bgmGain.gain.linearRampToValueAtTime(duelActive ? BGM_DUEL_VOL : BGM_BASE_VOL, t + 1.4);
      src.start(t);
      src.onended = () => {
        if (bgmSource === src) bgmSource = null;
      };
      bgmSource = src;
    } else if (key === "ambience" && !ambienceSource && ambienceGain) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(ambienceGain);
      const t = ctx.currentTime;
      ambienceGain.gain.cancelScheduledValues(t);
      ambienceGain.gain.setValueAtTime(0.001, t);
      ambienceGain.gain.linearRampToValueAtTime(AMBIENCE_VOL, t + 1.2);
      src.start(t);
      src.onended = () => {
        if (ambienceSource === src) ambienceSource = null;
      };
      ambienceSource = src;
    }
  };

  const stopLoops = () => {
    if (bgmSource) {
      try {
        bgmSource.stop();
      } catch {
        // already stopped
      }
      bgmSource = null;
    }
    if (ambienceSource) {
      try {
        ambienceSource.stop();
      } catch {
        // already stopped
      }
      ambienceSource = null;
    }
  };

  const decodeKey = async (key: CueKey) => {
    if (!ctx || buffers.has(key) || decoding.has(key)) return;
    const bytes = rawBytes.get(key);
    if (!bytes) return;
    decoding.add(key);
    try {
      // Slice copy because decodeAudioData detaches the passed ArrayBuffer in Chrome
      const decoded = await ctx.decodeAudioData(bytes.slice(0));
      buffers.set(key, decoded);
      if (key === "bgm" || key === "ambience") {
        startLoopIfReady(key);
      }
    } catch {
      // Keep fallback available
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

      // Mobile-speaker friendly mastering chain:
      // bus -> gentle highpass (125 Hz) -> midrange clarity boost (+3 dB @ 1.5 kHz) -> compressor -> master -> out
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 125;

      const eq = ctx.createBiquadFilter();
      eq.type = "peaking";
      eq.frequency.value = 1500;
      eq.Q.value = 1.0;
      eq.gain.value = 3.0;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 1.15;

      sfxGain = ctx.createGain();
      sfxGain.gain.value = 1.0;

      bgmGain = ctx.createGain();
      bgmGain.gain.value = BGM_BASE_VOL;

      ambienceGain = ctx.createGain();
      ambienceGain.gain.value = AMBIENCE_VOL;

      sfxGain.connect(hp);
      bgmGain.connect(hp);
      ambienceGain.connect(hp);
      hp.connect(eq);
      eq.connect(comp);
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
    if (muted) return;

    const c = ensureGraph();
    if (!c) return;

    const afterRunning = () => {
      decodeAllReady();
      startLoopIfReady("bgm");
      startLoopIfReady("ambience");
    };

    if (c.state === "suspended") {
      kickHardwareAudio(c);
      c.resume()
        .then(afterRunning)
        .catch(() => {});
    } else if (c.state === "running") {
      afterRunning();
    }
  };

  const vibrate = (pattern: number | number[]) => {
    if (muted) return;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore when blocked
    }
  };

  // Phone-speaker audible midrange fallback (used only if an MP3 hasn't finished decoding yet)
  const playMidFallback = (freqStart: number, freqEnd: number, dur: number, gainPeak: number) => {
    if (muted || !ctx || !sfxGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freqStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(180, freqEnd), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  };

  const playBuffer = (key: CueKey, volume = 1.0, rateMin = 1.0, rateMax = 1.0): boolean => {
    if (muted) return false;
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
    src.start(c.currentTime);
    return true;
  };

  const duckBgmBriefly = (duckVol: number, holdSec: number) => {
    if (!ctx || !bgmGain || muted) return;
    const t = ctx.currentTime;
    bgmGain.gain.cancelScheduledValues(t);
    bgmGain.gain.setTargetAtTime(duckVol, t, 0.06);
    bgmGain.gain.setTargetAtTime(duelActive ? BGM_DUEL_VOL : BGM_BASE_VOL, t + holdSec, 0.45);
  };

  // Start prefetching lightweight SFX immediately on page load so tap #1 plays real audio
  prefetchSfxNow();
  window.setTimeout(prefetchLoopsSoon, 650);

  // Android Chrome requires AudioContext.resume() on release/click gestures (not only pointerdown)
  const gestureUnlock = () => unlock();
  window.addEventListener("pointerup", gestureUnlock, { passive: true });
  window.addEventListener("touchend", gestureUnlock, { passive: true });
  window.addEventListener("click", gestureUnlock, { passive: true });
  window.addEventListener("keydown", gestureUnlock, { passive: true });

  // Pause audio cleanly when user switches tabs or locks their phone
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.visibilityState === "hidden") {
      if (ctx.state === "running") {
        ctx.suspend().catch(() => {});
      }
    } else if (!muted && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  });

  return {
    isMuted: () => muted,

    setMuted(next: boolean) {
      muted = next;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      if (ctx && masterGain) {
        const t = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(t);
        masterGain.gain.setTargetAtTime(next ? 0 : 1.15, t, 0.04);
      }
      if (next) {
        stopLoops();
      } else {
        unlock();
      }
    },

    toggleMute() {
      const next = !muted;
      this.setMuted(next);
      if (!next) {
        this.playSelect();
      }
      return next;
    },

    unlock,

    setDuelIntensity(active: boolean) {
      duelActive = active;
      if (!ctx || !bgmGain || muted) return;
      const t = ctx.currentTime;
      bgmGain.gain.cancelScheduledValues(t);
      bgmGain.gain.setTargetAtTime(active ? BGM_DUEL_VOL : BGM_BASE_VOL, t, 0.25);
    },

    playSelect() {
      vibrate(10);
      if (!playBuffer("select", 0.92, 0.96, 1.06)) {
        playMidFallback(760, 420, 0.055, 0.35);
      }
    },

    playInspect() {
      vibrate(8);
      if (!playBuffer("inspect", 0.78, 0.97, 1.03)) {
        playMidFallback(620, 560, 0.12, 0.25);
      }
    },

    playMove(heavy = false) {
      vibrate(heavy ? 22 : 14);
      const vol = heavy ? 1.15 : 0.95;
      const rateMin = heavy ? 0.84 : 0.94;
      const rateMax = heavy ? 0.92 : 1.05;
      if (!playBuffer("move", vol, rateMin, rateMax)) {
        playMidFallback(heavy ? 320 : 420, 190, 0.16, 0.45);
      }
    },

    playSwing() {
      if (!playBuffer("swing", 0.88, 0.94, 1.08)) {
        playMidFallback(920, 340, 0.18, 0.28);
      }
    },

    playCaptureImpact(heavy = false) {
      vibrate(heavy ? [24, 30, 62] : [18, 26, 44]);
      const vol = heavy ? 1.32 : 1.12;
      const rateMin = heavy ? 0.86 : 0.95;
      const rateMax = heavy ? 0.95 : 1.06;
      if (!playBuffer("capture", vol, rateMin, rateMax)) {
        playMidFallback(1150, 260, 0.28, 0.55);
      }
    },

    playCheck() {
      vibrate([36, 52, 46]);
      duckBgmBriefly(0.11, 1.6);
      if (!playBuffer("check", 1.15, 0.98, 1.02)) {
        playMidFallback(520, 480, 0.75, 0.5);
      }
    },

    playPromote() {
      vibrate([22, 32, 38]);
      duckBgmBriefly(0.13, 1.4);
      if (!playBuffer("promote", 1.12, 1.0, 1.0)) {
        playMidFallback(587, 880, 0.45, 0.45);
      }
    },

    playGameOver(victory: boolean) {
      vibrate(victory ? [30, 45, 30, 45, 75] : [80, 60, 120]);
      duckBgmBriefly(0.06, 2.4);
      const key: CueKey = victory ? "victory" : "defeat";
      if (!playBuffer(key, 1.2, 1.0, 1.0)) {
        playMidFallback(victory ? 587 : 310, victory ? 880 : 195, 1.1, 0.5);
      }
    },

    getStatus(): SoundStatus {
      return {
        muted,
        ctxState: ctx ? ctx.state : "uninitialized",
        loadedBuffers: buffers.size,
        totalBuffers: SFX_KEYS.length + LOOP_KEYS.length,
        bgmPlaying: Boolean(bgmSource),
        ambiencePlaying: Boolean(ambienceSource),
      };
    },
  };
}
