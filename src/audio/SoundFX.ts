/**
 * Zero-dependency procedural Dark Souls Web Audio SFX & mobile haptic feedback.
 * Synthesizes stone impacts, steel cleaves, cathedral check gongs, and promotion chimes
 * on the fly (0 KB extra downloads) and safely unlocks AudioContext on first user gesture.
 */

const STORAGE_KEY = "souls_chess_muted";

export interface SoundController {
  isMuted: () => boolean;
  setMuted: (muted: boolean) => void;
  toggleMute: () => boolean;
  unlock: () => void;
  playSelect: () => void;
  playInspect: () => void;
  playMove: () => void;
  playCaptureImpact: () => void;
  playCheck: () => void;
  playPromote: () => void;
  playGameOver: (victory: boolean) => void;
}

export function createSoundFX(): SoundController {
  let ctx: AudioContext | null = null;
  let noiseBuf: AudioBuffer | null = null;
  let muted = false;

  try {
    muted = window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    muted = false;
  }

  const ensureCtx = (): AudioContext | null => {
    if (muted) return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!noiseBuf && ctx) {
      const len = Math.floor(ctx.sampleRate * 0.45);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    return ctx;
  };

  const vibrate = (pattern: number | number[]) => {
    if (muted) return;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore on browsers without vibration permission
    }
  };

  const playNoise = (
    c: AudioContext,
    t0: number,
    dur: number,
    filterType: BiquadFilterType,
    freq: number,
    gainPeak: number,
    q = 1.2,
  ) => {
    if (!noiseBuf) return;
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    const filter = c.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t0);
    filter.Q.setValueAtTime(q, t0);

    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gainPeak, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(c.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  };

  const playTone = (
    c: AudioContext,
    t0: number,
    dur: number,
    type: OscillatorType,
    fStart: number,
    fEnd: number,
    gainPeak: number,
    attack = 0.008,
  ) => {
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(fStart, t0);
    if (fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), t0 + dur);
    }

    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gainPeak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  };

  return {
    isMuted: () => muted,

    setMuted(next: boolean) {
      muted = next;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore private browsing storage errors
      }
    },

    toggleMute() {
      const next = !muted;
      this.setMuted(next);
      if (!next) {
        ensureCtx();
        this.playSelect();
      }
      return next;
    },

    unlock() {
      if (!muted) ensureCtx();
    },

    playSelect() {
      vibrate(10);
      const c = ensureCtx();
      if (!c) return;
      const t = c.currentTime;
      playTone(c, t, 0.075, "triangle", 175, 92, 0.14, 0.004);
      playNoise(c, t, 0.04, "bandpass", 1200, 0.055, 2.0);
    },

    playInspect() {
      vibrate(8);
      const c = ensureCtx();
      if (!c) return;
      const t = c.currentTime;
      playTone(c, t, 0.13, "sine", 330, 315, 0.08, 0.006);
      playTone(c, t, 0.12, "triangle", 495, 480, 0.045, 0.006);
    },

    playMove() {
      vibrate(14);
      const c = ensureCtx();
      if (!c) return;
      const t = c.currentTime;
      // Heavy stone & armored boot settle
      playTone(c, t, 0.16, "sine", 118, 52, 0.22, 0.006);
      playNoise(c, t, 0.11, "lowpass", 520, 0.12, 0.9);
      playNoise(c, t + 0.02, 0.07, "highpass", 2200, 0.035, 1.4);
    },

    playCaptureImpact() {
      vibrate([18, 28, 44]);
      const c = ensureCtx();
      if (!c) return;
      const t = c.currentTime;
      // Sub-bass cleave impact + stone crunch + metallic blade ring
      playTone(c, t, 0.30, "sine", 105, 32, 0.34, 0.005);
      playNoise(c, t, 0.22, "bandpass", 920, 0.22, 0.8);
      playNoise(c, t, 0.12, "highpass", 2800, 0.11, 1.2);
      playTone(c, t, 0.34, "triangle", 880, 620, 0.09, 0.004);
      playTone(c, t + 0.01, 0.38, "sine", 1420, 1280, 0.06, 0.004);
    },

    playCheck() {
      vibrate([36, 54, 42]);
      const c = ensureCtx();
      if (!c) return;
      const t = c.currentTime;
      // Ominous cathedral bronze gong
      playTone(c, t, 0.92, "sine", 110, 106, 0.24, 0.015);
      playTone(c, t, 0.82, "triangle", 164.8, 160, 0.14, 0.012);
      playTone(c, t, 0.65, "sine", 293.7, 288, 0.075, 0.01);
      playNoise(c, t, 0.14, "bandpass", 750, 0.09, 1.6);
    },

    playPromote() {
      vibrate([20, 32, 32]);
      const c = ensureCtx();
      if (!c) return;
      const t = c.currentTime;
      // Ascending sunlit harmonic chord
      const notes = [293.66, 369.99, 440.0, 587.33];
      notes.forEach((f, idx) => {
        playTone(c, t + idx * 0.055, 0.52, "triangle", f, f * 1.004, 0.09, 0.02);
      });
    },

    playGameOver(victory: boolean) {
      vibrate(victory ? [30, 45, 30, 45, 70] : [80, 60, 110]);
      const c = ensureCtx();
      if (!c) return;
      const t = c.currentTime;
      if (victory) {
        [146.83, 220.0, 293.66, 369.99].forEach((f, i) => {
          playTone(c, t + i * 0.06, 1.35, "triangle", f, f, 0.10, 0.08);
        });
      } else {
        playTone(c, t, 1.35, "sawtooth", 123.47, 92.5, 0.09, 0.12);
        playTone(c, t, 1.45, "sine", 98.0, 73.42, 0.22, 0.10);
      }
    },
  };
}
