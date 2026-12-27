// Cross-device audio engine for Misiku: Panggung Gagasan
// Handles iOS/Android/Desktop AudioContext unlock, 'interrupted' state recovery,
// iOS AudioSession switching, Web Audio SFX & Champion Anthem, and dual-layer
// Indonesian speech (Gemini /api/tts with unlocked HTMLAudioElement + hardened Web Speech fallback).

const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

type BoolListener = (active: boolean) => void;

interface AudioSessionNavigator extends Navigator {
  audioSession?: {
    type: 'auto' | 'playback' | 'transient' | 'transient-solo' | 'ambient' | 'play-and-record';
  };
}

class MisikuAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private anthemGain: GainNode | null = null;
  private anthemTimers: number[] = [];
  private anthemListeners = new Set<BoolListener>();
  private speechListeners = new Set<BoolListener>();
  private anthemPlaying = false;
  private speaking = false;

  private speechAudioEl: HTMLAudioElement | null = null;
  private speechAudioUnlocked = false;
  private speechAudioUnlocking = false;
  private speechSynthPrimed = false;
  private speechBlobUrl: string | null = null;
  private speechBufferSource: AudioBufferSourceNode | null = null;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private speechAbortController: AbortController | null = null;
  private speechDelayTimer: number | null = null;
  private speechKeepAliveTimer: number | null = null;
  private speechUtteranceTimer: number | null = null;
  private speechWatchdogTimer: number | null = null;
  private ttsCache = new Map<string, string>(); // text -> base64 wav
  private cachedVoices: SpeechSynthesisVoice[] = [];
  private listenersAttached = false;
  private speechSessionId = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      this.attachGlobalUnlockListeners();
      this.initSpeechVoices();
    }
  }

  private initSpeechVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      try {
        this.cachedVoices = window.speechSynthesis.getVoices() || [];
      } catch {
        this.cachedVoices = [];
      }
    };
    loadVoices();
    try {
      window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    } catch {
      // Ignore on browsers without EventTarget support on speechSynthesis
    }
  }

  private attachGlobalUnlockListeners() {
    if (this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = true;

    const handleGesture = () => {
      this.unlockAudioFromGesture();
    };

    const events = ['pointerdown', 'touchstart', 'click', 'keydown'];
    events.forEach((evt) => {
      window.addEventListener(evt, handleGesture, { passive: true, capture: true });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.ctx && !this.muted) {
        const state = this.ctx.state as string;
        if (state === 'suspended' || state === 'interrupted') {
          this.ctx.resume().catch(() => {});
        }
      }
    });
  }

  public setAudioSessionMode(mode: 'playback' | 'play-and-record' | 'auto') {
    if (typeof navigator === 'undefined') return;
    const nav = navigator as AudioSessionNavigator;
    try {
      if (nav.audioSession) {
        nav.audioSession.type = mode;
      }
    } catch {
      // Ignore if unsupported
    }
  }

  private createOrGetContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx || (this.ctx.state as string) === 'closed') {
      this.ctx = new AudioCtx();
      this.ctx.onstatechange = () => {
        if (!this.ctx || this.muted) return;
        const st = this.ctx.state as string;
        if (st === 'interrupted') {
          this.ctx.resume().catch(() => {});
        }
      };
    }
    return this.ctx;
  }

  public unlockAudioFromGesture() {
    if (typeof window === 'undefined') return;

    // 1. Unlock Web Audio API context synchronously inside user gesture
    if (!this.muted) {
      try {
        const ctx = this.createOrGetContext();
        if (ctx) {
          const state = ctx.state as string;
          if (state === 'suspended' || state === 'interrupted') {
            ctx.resume().catch(() => {});
          }
          // Play a 1-sample silent buffer to genuinely unlock iOS Safari hardware audio
          const buf = ctx.createBuffer(1, 1, 22050);
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(ctx.destination);
          src.start(0);
        }
      } catch {
        // Ignore gesture unlock errors
      }
    }

    // 2. Unlock shared HTMLAudioElement for async TTS playback on iOS/Android
    // Never touch speechAudioEl while TTS speech is actively playing or queued!
    if (!this.speechAudioUnlocked && !this.speechAudioUnlocking && !this.speaking) {
      try {
        const el = this.getOrCreateSpeechAudioEl();
        if (!el.src || el.src === SILENT_WAV_DATA_URI) {
          this.speechAudioUnlocking = true;
          el.muted = true;
          el.src = SILENT_WAV_DATA_URI;
          const p = el.play();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              this.speechAudioUnlocking = false;
              this.speechAudioUnlocked = true;
              // Only pause/rewind if we haven't already swapped src to real TTS audio
              if (!this.speaking && el.src === SILENT_WAV_DATA_URI) {
                el.pause();
                el.currentTime = 0;
              }
              el.muted = false;
            }).catch(() => {
              this.speechAudioUnlocking = false;
              el.muted = false;
            });
          } else {
            this.speechAudioUnlocking = false;
            el.muted = false;
            this.speechAudioUnlocked = true;
          }
        }
      } catch {
        this.speechAudioUnlocking = false;
      }
    }

    // 3. One-time silent prime for Web Speech synthesis on iOS/mobile browsers
    if (
      !this.speechSynthPrimed &&
      !this.speaking &&
      'speechSynthesis' in window &&
      !window.speechSynthesis.speaking
    ) {
      this.speechSynthPrimed = true;
      try {
        const primer = new SpeechSynthesisUtterance('');
        primer.volume = 0;
        primer.rate = 10;
        window.speechSynthesis.speak(primer);
      } catch {
        // Ignore
      }
    }
  }

  private getOrCreateSpeechAudioEl(): HTMLAudioElement {
    if (!this.speechAudioEl) {
      const el = new Audio();
      el.setAttribute('playsinline', '');
      el.preload = 'auto';
      this.speechAudioEl = el;
    }
    return this.speechAudioEl;
  }

  public isMuted() {
    return this.muted;
  }

  public isAnthemPlaying() {
    return this.anthemPlaying;
  }

  public isSpeaking() {
    return this.speaking;
  }

  public subscribeAnthem(listener: BoolListener) {
    this.anthemListeners.add(listener);
    listener(this.anthemPlaying);
    return () => {
      this.anthemListeners.delete(listener);
    };
  }

  public subscribeSpeech(listener: BoolListener) {
    this.speechListeners.add(listener);
    listener(this.speaking);
    return () => {
      this.speechListeners.delete(listener);
    };
  }

  private setAnthemPlaying(val: boolean) {
    this.anthemPlaying = val;
    this.anthemListeners.forEach((fn) => fn(val));
  }

  private setSpeaking(val: boolean) {
    this.speaking = val;
    this.speechListeners.forEach((fn) => fn(val));
  }

  public setMuted(val: boolean) {
    this.muted = val;
    if (val) {
      this.stopChampionAnthem();
      this.stopSpeaking();
    }
  }

  public ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const ctx = this.createOrGetContext();
    if (!ctx) return null;
    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  public async ensureContextAsync(): Promise<AudioContext | null> {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      try {
        await ctx.resume();
      } catch {
        // Continue best effort
      }
    }
    return ctx;
  }

  public async getMicAudioContext(): Promise<AudioContext | null> {
    const ctx = this.createOrGetContext();
    if (!ctx) return null;
    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      try {
        await ctx.resume();
      } catch {
        // Continue best effort
      }
    }
    return ctx;
  }

  public playTone(
    freq: number,
    delaySec: number,
    durationSec: number,
    wave: OscillatorType = 'triangle',
    volume = 0.14,
    destinationNode?: AudioNode,
    providedCtx?: AudioContext
  ) {
    const ctx = providedCtx ?? this.ensureContext();
    if (!ctx || this.muted) return;
    try {
      const startAt = ctx.currentTime + Math.max(0, delaySec);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), startAt + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);
      osc.connect(gain);
      gain.connect(destinationNode ?? ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + durationSec + 0.04);
    } catch {
      // Ignore audio node errors
    }
  }

  private playWarmBrass(
    freq: number,
    delaySec: number,
    durationSec: number,
    volume: number,
    destination: AudioNode,
    ctx: AudioContext
  ) {
    try {
      const startAt = ctx.currentTime + delaySec;
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, startAt);
      osc2.frequency.setValueAtTime(freq * 1.003, startAt);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, startAt);
      filter.frequency.exponentialRampToValueAtTime(1400, startAt + durationSec);

      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.025);
      gain.gain.setValueAtTime(volume * 0.85, startAt + Math.max(0.03, durationSec * 0.65));
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(destination);

      osc1.start(startAt);
      osc2.start(startAt);
      osc1.stop(startAt + durationSec + 0.04);
      osc2.stop(startAt + durationSec + 0.04);
    } catch {
      // Ignore
    }
  }

  private playKick(delaySec: number, destination: AudioNode, ctx: AudioContext) {
    try {
      const startAt = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, startAt);
      osc.frequency.exponentialRampToValueAtTime(45, startAt + 0.12);
      gain.gain.setValueAtTime(0.26, startAt);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.16);
      osc.connect(gain);
      gain.connect(destination);
      osc.start(startAt);
      osc.stop(startAt + 0.18);
    } catch {
      // Ignore
    }
  }

  private playNoiseHit(
    delaySec: number,
    durationSec: number,
    hpFreq: number,
    volume: number,
    destination: AudioNode,
    ctx: AudioContext
  ) {
    try {
      const startAt = ctx.currentTime + delaySec;
      const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(hpFreq, startAt);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, startAt);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(destination);
      src.start(startAt);
      src.stop(startAt + durationSec + 0.02);
    } catch {
      // Ignore
    }
  }

  public playPop() {
    this.unlockAudioFromGesture();
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playTone(540, 0, 0.08, 'sine', 0.08, undefined, ctx);
    this.playTone(720, 0.03, 0.07, 'sine', 0.06, undefined, ctx);
  }

  public async playStartRec() {
    this.unlockAudioFromGesture();
    const ctx = await this.ensureContextAsync();
    if (!ctx || this.muted) return;
    this.playTone(523.25, 0, 0.12, 'triangle', 0.12, undefined, ctx);
    this.playTone(659.25, 0.1, 0.14, 'triangle', 0.12, undefined, ctx);
    this.playTone(783.99, 0.2, 0.18, 'sine', 0.14, undefined, ctx);
  }

  public async playStopRec() {
    this.setAudioSessionMode('playback');
    const ctx = await this.ensureContextAsync();
    if (!ctx || this.muted) return;
    this.playTone(659.25, 0, 0.12, 'triangle', 0.1, undefined, ctx);
    this.playTone(523.25, 0.11, 0.18, 'sine', 0.11, undefined, ctx);
  }

  public async playLampTick(index: number) {
    const ctx = await this.ensureContextAsync();
    if (!ctx || this.muted) return;
    const scale = [392, 440, 493.88, 523.25, 587.33];
    const freq = scale[index % scale.length];
    this.playTone(freq, 0, 0.16, 'triangle', 0.12, undefined, ctx);
  }

  public async playAppreciationMelody(metCount: number) {
    if (this.muted) return;
    this.setAudioSessionMode('playback');
    const ctx = await this.ensureContextAsync();
    if (!ctx || this.muted) return;

    if (metCount <= 0) {
      this.playTone(392, 0, 0.22, 'sine', 0.11, undefined, ctx);
      this.playTone(440, 0.18, 0.22, 'sine', 0.11, undefined, ctx);
      this.playTone(523.25, 0.36, 0.35, 'triangle', 0.12, undefined, ctx);
    } else if (metCount === 1) {
      [
        [523.25, 0, 0.18],
        [659.25, 0.14, 0.18],
        [783.99, 0.28, 0.22],
        [1046.5, 0.44, 0.38],
      ].forEach(([f, d, dur]) => this.playTone(f, d, dur, 'triangle', 0.14, undefined, ctx));
    } else if (metCount === 2) {
      [
        [523.25, 0, 0.14],
        [587.33, 0.12, 0.14],
        [659.25, 0.24, 0.16],
        [783.99, 0.38, 0.18],
        [659.25, 0.52, 0.14],
        [1046.5, 0.66, 0.42],
      ].forEach(([f, d, dur]) => this.playTone(f, d, dur, 'triangle', 0.14, undefined, ctx));
    } else if (metCount === 3) {
      (
        [
          [523.25, 0, 0.16, 'triangle'],
          [659.25, 0.13, 0.16, 'triangle'],
          [783.99, 0.26, 0.16, 'triangle'],
          [1046.5, 0.4, 0.4, 'triangle'],
          [523.25, 0.4, 0.4, 'sine'],
          [783.99, 0.4, 0.4, 'sine'],
          [1318.51, 0.62, 0.35, 'sine'],
        ] as [number, number, number, OscillatorType][]
      ).forEach(([f, d, dur, wave]) => this.playTone(f, d, dur, wave, 0.12, undefined, ctx));
    } else if (metCount === 4) {
      (
        [
          [587.33, 0, 0.14, 'triangle'],
          [739.99, 0.11, 0.14, 'triangle'],
          [880, 0.22, 0.14, 'triangle'],
          [1174.66, 0.34, 0.22, 'triangle'],
          [880, 0.52, 0.14, 'sine'],
          [1174.66, 0.64, 0.45, 'triangle'],
          [1479.98, 0.68, 0.42, 'sine'],
        ] as [number, number, number, OscillatorType][]
      ).forEach(([f, d, dur, wave]) => this.playTone(f, d, dur, wave, 0.12, undefined, ctx));
    } else {
      (
        [
          [523.25, 0, 0.14, 'triangle'],
          [659.25, 0.11, 0.14, 'triangle'],
          [783.99, 0.22, 0.14, 'triangle'],
          [1046.5, 0.34, 0.2, 'triangle'],
          [783.99, 0.5, 0.14, 'triangle'],
          [1046.5, 0.64, 0.52, 'triangle'],
          [1318.51, 0.64, 0.52, 'sine'],
          [1567.98, 0.72, 0.5, 'sine'],
          [2093, 0.84, 0.42, 'sine'],
        ] as [number, number, number, OscillatorType][]
      ).forEach(([f, d, dur, wave]) => this.playTone(f, d, dur, wave, 0.11, undefined, ctx));
    }
  }

  public stopChampionAnthem() {
    this.anthemTimers.forEach((id) => window.clearTimeout(id));
    this.anthemTimers = [];
    if (this.anthemGain && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.anthemGain.gain.cancelScheduledValues(now);
        this.anthemGain.gain.setValueAtTime(Math.max(0.0001, this.anthemGain.gain.value), now);
        this.anthemGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
        const oldGain = this.anthemGain;
        window.setTimeout(() => {
          try {
            oldGain.disconnect();
          } catch {
            // Ignore
          }
        }, 120);
      } catch {
        // Ignore
      }
      this.anthemGain = null;
    }
    this.setAnthemPlaying(false);
  }

  public async playChampionAnthem() {
    if (this.muted) return;
    this.unlockAudioFromGesture();
    this.setAudioSessionMode('playback');
    this.stopChampionAnthem();

    const ctx = await this.ensureContextAsync();
    if (!ctx || this.muted) return;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.95, ctx.currentTime);
    master.connect(ctx.destination);
    this.anthemGain = master;
    this.setAnthemPlaying(true);

    const beat = 0.45;
    const half = beat / 2;
    const quarter = beat / 4;
    const notes = {
      C3: 130.81,
      D3: 146.83,
      E3: 164.81,
      F3: 174.61,
      G3: 196.0,
      A3: 220.0,
      B3: 246.94,
      C4: 261.63,
      D4: 293.66,
      E4: 329.63,
      F4: 349.23,
      G4: 392.0,
      A4: 440.0,
      B4: 493.88,
      C5: 523.25,
      D5: 587.33,
      E5: 659.25,
      F5: 698.46,
      G5: 783.99,
      A5: 880.0,
      B5: 987.77,
      C6: 1046.5,
      D6: 1174.66,
      E6: 1318.51,
      G6: 1567.98,
    };

    for (let i = 0; i < 8; i++) {
      this.playNoiseHit(i * quarter, 0.08, 1800, 0.06 + i * 0.012, master, ctx);
    }
    this.playKick(0, master, ctx);
    this.playKick(2 * beat, master, ctx);
    this.playNoiseHit(2 * beat, 0.55, 3200, 0.16, master, ctx);

    [
      [notes.G4, 0, half],
      [notes.C5, half, half],
      [notes.E5, 2 * half, half],
      [notes.G5, 3 * half, 1.5 * half],
      [notes.E5, 4.5 * half, 0.5 * half],
      [notes.G5, 2.5 * beat, 1.4 * beat],
    ].forEach(([f, d, dur]) => this.playWarmBrass(f, d, dur, 0.11, master, ctx));

    this.playTone(notes.C3, 0, beat * 2, 'triangle', 0.18, master, ctx);
    this.playTone(notes.G3, 2 * beat, beat * 1.8, 'triangle', 0.18, master, ctx);

    const barStart = 4 * beat;
    for (let i = 0; i < 16; i++) {
      const t = barStart + i * beat;
      if (i % 2 === 0) {
        this.playKick(t, master, ctx);
      } else {
        this.playNoiseHit(t, 0.12, 1600, 0.12, master, ctx);
      }
      this.playNoiseHit(t + half, 0.05, 5500, 0.05, master, ctx);
      if (i === 7 || i === 15) {
        this.playNoiseHit(t + half, 0.08, 2200, 0.11, master, ctx);
        this.playNoiseHit(t + half + quarter, 0.08, 2200, 0.13, master, ctx);
      }
    }

    [
      [notes.C3, 0],
      [notes.G3, 1],
      [notes.C3, 2],
      [notes.G3, 3],
      [notes.A3, 4],
      [notes.E3, 5],
      [notes.F3, 6],
      [notes.C3, 7],
      [notes.C3, 8],
      [notes.G3, 9],
      [notes.A3, 10],
      [notes.F3, 11],
      [notes.G3, 12],
      [notes.G3, 13],
      [notes.C3, 14],
      [notes.G3, 15],
    ].forEach(([f, idx]) => {
      this.playTone(f, barStart + idx * beat, beat * 0.78, 'triangle', 0.19, master, ctx);
    });

    [
      [notes.C5, 0, half],
      [notes.E5, half, half],
      [notes.G5, 2 * half, beat],
      [notes.A5, 4 * half, half],
      [notes.G5, 5 * half, half],
      [notes.E5, 6 * half, beat],
      [notes.A5, 8 * half, half],
      [notes.G5, 9 * half, half],
      [notes.E5, 10 * half, half],
      [notes.C5, 11 * half, half],
      [notes.F5, 12 * half, half],
      [notes.G5, 13 * half, half],
      [notes.A5, 14 * half, beat],
      [notes.G5, 16 * half, half],
      [notes.A5, 17 * half, half],
      [notes.C6, 18 * half, beat],
      [notes.B5, 20 * half, half],
      [notes.A5, 21 * half, half],
      [notes.G5, 22 * half, half],
      [notes.F5, 23 * half, half],
      [notes.E5, 24 * half, half],
      [notes.G5, 25 * half, half],
      [notes.D5, 26 * half, half],
      [notes.G5, 27 * half, half],
      [notes.C6, 28 * half, 1.8 * beat],
    ].forEach(([f, d, dur]) => {
      const at = barStart + d;
      this.playWarmBrass(f, at, dur, 0.105, master, ctx);
      this.playTone(f * 2, at, dur * 0.85, 'sine', 0.045, master, ctx);
    });

    (
      [
        [[notes.E4, notes.G4], 0],
        [[notes.E4, notes.G4], 2],
        [[notes.E4, notes.A4], 4],
        [[notes.F4, notes.A4], 6],
        [[notes.E4, notes.G4], 8],
        [[notes.F4, notes.A4], 10],
        [[notes.D4, notes.G4, notes.B4], 12],
        [[notes.E4, notes.G4, notes.C5], 14],
      ] as [number[], number][]
    ).forEach(([chord, idx]) => {
      chord.forEach((f) =>
        this.playTone(f, barStart + idx * beat, beat * 1.4, 'triangle', 0.055, master, ctx)
      );
    });

    [
      notes.C5,
      notes.D5,
      notes.E5,
      notes.G5,
      notes.A5,
      notes.C6,
      notes.D6,
      notes.E6,
      notes.G6,
    ].forEach((f, idx) => {
      this.playTone(f, 9 + quarter * 0.85 * idx, 0.35, 'sine', 0.08, master, ctx);
    });

    this.playKick(9, master, ctx);
    this.playKick(9.45, master, ctx);
    this.playNoiseHit(9.45, 0.15, 1600, 0.16, master, ctx);
    this.playKick(9.9, master, ctx);
    this.playNoiseHit(9.9, 1.3, 2800, 0.2, master, ctx);

    [
      [notes.G5, 9, half],
      [notes.A5, 9.225, half],
      [notes.B5, 9.45, half],
      [notes.G5, 9.675, half],
    ].forEach(([f, d, dur]) => this.playWarmBrass(f, d, dur, 0.12, master, ctx));

    [notes.C4, notes.E4, notes.G4, notes.C5, notes.E5, notes.G5, notes.C6].forEach((f) => {
      this.playWarmBrass(f, 9.9, 1.85, 0.065, master, ctx);
    });

    this.playTone(notes.C3, 9.9, 1.9, 'triangle', 0.22, master, ctx);
    this.playTone(notes.D6, 10.05, 1.5, 'sine', 0.05, master, ctx);
    this.playTone(notes.E6, 10.2, 1.3, 'sine', 0.05, master, ctx);

    const endTimer = window.setTimeout(() => {
      this.setAnthemPlaying(false);
    }, 11900);
    this.anthemTimers.push(endTimer);
  }

  public stopSpeaking() {
    this.speechSessionId += 1;

    if (this.speechDelayTimer !== null) {
      window.clearTimeout(this.speechDelayTimer);
      this.speechDelayTimer = null;
    }
    if (this.speechKeepAliveTimer !== null) {
      window.clearInterval(this.speechKeepAliveTimer);
      this.speechKeepAliveTimer = null;
    }
    if (this.speechUtteranceTimer !== null) {
      window.clearTimeout(this.speechUtteranceTimer);
      this.speechUtteranceTimer = null;
    }
    if (this.speechWatchdogTimer !== null) {
      window.clearTimeout(this.speechWatchdogTimer);
      this.speechWatchdogTimer = null;
    }
    if (this.speechAbortController) {
      this.speechAbortController.abort();
      this.speechAbortController = null;
    }

    if (this.speechBufferSource) {
      try {
        this.speechBufferSource.onended = null;
        this.speechBufferSource.stop();
        this.speechBufferSource.disconnect();
      } catch {
        // Ignore
      }
      this.speechBufferSource = null;
    }

    if (this.speechAudioEl) {
      try {
        this.speechAudioEl.onended = null;
        this.speechAudioEl.onerror = null;
        this.speechAudioEl.pause();
        this.speechAudioEl.currentTime = 0;
      } catch {
        // Ignore
      }
    }

    if (this.speechBlobUrl) {
      URL.revokeObjectURL(this.speechBlobUrl);
      this.speechBlobUrl = null;
    }

    this.activeUtterance = null;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }

    this.setSpeaking(false);
  }

  private getIndonesianVoice(): SpeechSynthesisVoice | undefined {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
    const voices =
      this.cachedVoices.length > 0 ? this.cachedVoices : window.speechSynthesis.getVoices() || [];
    return (
      voices.find((v) => v.lang.toLowerCase().replace('_', '-') === 'id-id') ||
      voices.find((v) => v.lang.toLowerCase().startsWith('id')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('ms'))
    );
  }

  private splitSentencesForSpeech(text: string): string[] {
    const rawChunks = text
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawChunks.length === 0) return [text.trim()].filter(Boolean);

    const merged: string[] = [];
    let current = '';
    for (const chunk of rawChunks) {
      if ((current + ' ' + chunk).trim().length <= 140) {
        current = (current + ' ' + chunk).trim();
      } else {
        if (current) merged.push(current);
        current = chunk;
      }
    }
    if (current) merged.push(current);
    return merged;
  }

  private speakViaWebSpeechFallback(text: string, sessionId: number) {
    if (
      this.muted ||
      sessionId !== this.speechSessionId ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window)
    ) {
      this.setSpeaking(false);
      return;
    }

    const chunks = this.splitSentencesForSpeech(text);
    if (chunks.length === 0) {
      this.setSpeaking(false);
      return;
    }

    const voice = this.getIndonesianVoice();
    let index = 0;

    // Chromium desktop pauses long utterances after ~15s; periodic resume keeps it alive.
    // Do NOT run pause()/resume() on mobile (iOS/Android), where it restarts or aborts speech.
    if (this.speechKeepAliveTimer !== null) {
      window.clearInterval(this.speechKeepAliveTimer);
      this.speechKeepAliveTimer = null;
    }
    if (!isMobileDevice()) {
      this.speechKeepAliveTimer = window.setInterval(() => {
        if (sessionId !== this.speechSessionId) return;
        try {
          if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
          }
        } catch {
          // Ignore
        }
      }, 9000);
    }

    const cleanupSpeech = () => {
      this.activeUtterance = null;
      if (this.speechKeepAliveTimer !== null) {
        window.clearInterval(this.speechKeepAliveTimer);
        this.speechKeepAliveTimer = null;
      }
      if (this.speechWatchdogTimer !== null) {
        window.clearTimeout(this.speechWatchdogTimer);
        this.speechWatchdogTimer = null;
      }
      if (sessionId === this.speechSessionId) {
        this.setSpeaking(false);
      }
    };

    const speakNext = () => {
      if (this.speechWatchdogTimer !== null) {
        window.clearTimeout(this.speechWatchdogTimer);
        this.speechWatchdogTimer = null;
      }
      if (this.muted || sessionId !== this.speechSessionId || index >= chunks.length) {
        cleanupSpeech();
        return;
      }

      const chunk = chunks[index];
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.lang = 'id-ID';
      utterance.rate = 0.95;
      utterance.pitch = 1.08;
      if (voice) utterance.voice = voice;

      // Keep strong reference to prevent browser GC dropping onend/onerror
      this.activeUtterance = utterance;

      let settled = false;
      const advance = () => {
        if (settled || sessionId !== this.speechSessionId) return;
        settled = true;
        if (this.speechWatchdogTimer !== null) {
          window.clearTimeout(this.speechWatchdogTimer);
          this.speechWatchdogTimer = null;
        }
        index += 1;
        speakNext();
      };

      utterance.onend = advance;
      utterance.onerror = advance;

      // Safety watchdog in case a mobile WebView drops onend/onerror silently
      this.speechWatchdogTimer = window.setTimeout(advance, Math.max(9000, chunk.length * 160));

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        cleanupSpeech();
      }
    };

    const wasActive = window.speechSynthesis.speaking || window.speechSynthesis.pending;
    if (wasActive) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
      this.speechUtteranceTimer = window.setTimeout(speakNext, 60);
    } else {
      speakNext();
    }
  }

  private async playWavViaWebAudio(
    bytes: Uint8Array<ArrayBuffer>,
    sessionId: number
  ): Promise<boolean> {
    if (this.muted || sessionId !== this.speechSessionId) return false;
    try {
      const ctx = await this.ensureContextAsync();
      if (!ctx || this.muted || sessionId !== this.speechSessionId) return false;
      const copy = new Uint8Array(bytes).buffer;
      const audioBuffer = await ctx.decodeAudioData(copy);
      if (this.muted || sessionId !== this.speechSessionId) return false;

      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(ctx.destination);
      this.speechBufferSource = src;
      src.onended = () => {
        if (this.speechBufferSource === src) {
          this.speechBufferSource = null;
        }
        if (sessionId === this.speechSessionId) {
          this.setSpeaking(false);
        }
      };
      src.start(0);
      return true;
    } catch {
      return false;
    }
  }

  private ttsApiUnavailable = false;

  public async speakIndonesian(text: string, options?: { delayMs?: number }) {
    const clean = text.trim();
    if (!clean || this.muted || typeof window === 'undefined') return;

    this.stopSpeaking();
    this.unlockAudioFromGesture();
    this.setAudioSessionMode('playback');

    const startedAt = Date.now();
    const sessionId = this.speechSessionId;
    const delayMs = options?.delayMs ?? 0;
    this.setSpeaking(true);

    const isFileProtocol = window.location.protocol === 'file:';

    // 1. Check client-side cache first
    let base64Wav = this.ttsCache.get(clean) ?? null;

    if (!base64Wav && !isFileProtocol && !this.ttsApiUnavailable) {
      const controller = new AbortController();
      this.speechAbortController = controller;
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean }),
          signal: controller.signal,
        });
        if (res.status === 404 || res.status === 405) {
          this.ttsApiUnavailable = true;
        } else if (res.ok) {
          const data = (await res.json()) as { audioBase64?: string };
          if (typeof data.audioBase64 === 'string' && data.audioBase64.length > 0) {
            base64Wav = data.audioBase64;
            if (this.ttsCache.size >= 25) {
              const firstKey = this.ttsCache.keys().next().value;
              if (firstKey) this.ttsCache.delete(firstKey);
            }
            this.ttsCache.set(clean, base64Wav);
          }
        }
      } catch {
        // Fall through to Web Speech API fallback
      } finally {
        if (this.speechAbortController === controller) {
          this.speechAbortController = null;
        }
      }
    }

    if (this.muted || sessionId !== this.speechSessionId) return;

    const remainingDelay = Math.max(0, delayMs - (Date.now() - startedAt));

    if (base64Wav) {
      const playWav = async () => {
        if (this.muted || sessionId !== this.speechSessionId) return;
        let bytes: Uint8Array<ArrayBuffer> | null = null;
        try {
          const binary = atob(base64Wav!);
          bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          const blob = new Blob([bytes], { type: 'audio/wav' });
          const url = URL.createObjectURL(blob);
          if (this.speechBlobUrl) URL.revokeObjectURL(this.speechBlobUrl);
          this.speechBlobUrl = url;

          const fallbackToWebAudioOrSpeech = async () => {
            if (sessionId !== this.speechSessionId || this.muted) return;
            if (bytes && (await this.playWavViaWebAudio(bytes, sessionId))) {
              return;
            }
            if (sessionId === this.speechSessionId) {
              this.speakViaWebSpeechFallback(clean, sessionId);
            }
          };

          const audio = this.getOrCreateSpeechAudioEl();
          audio.muted = false;
          audio.src = url;
          audio.onended = () => {
            if (sessionId === this.speechSessionId) {
              this.setSpeaking(false);
            }
          };
          audio.onerror = () => {
            void fallbackToWebAudioOrSpeech();
          };

          const playPromise = audio.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
              void fallbackToWebAudioOrSpeech();
            });
          }
        } catch {
          if (bytes && (await this.playWavViaWebAudio(bytes, sessionId))) {
            return;
          }
          this.speakViaWebSpeechFallback(clean, sessionId);
        }
      };

      if (remainingDelay > 0) {
        this.speechDelayTimer = window.setTimeout(() => {
          void playWav();
        }, remainingDelay);
      } else {
        void playWav();
      }
      return;
    }

    // 2. Fallback to hardened Web Speech API if /api/tts is unavailable
    if (remainingDelay > 0) {
      this.speechDelayTimer = window.setTimeout(() => {
        this.speakViaWebSpeechFallback(clean, sessionId);
      }, remainingDelay);
    } else {
      this.speakViaWebSpeechFallback(clean, sessionId);
    }
  }
}

export const audioEngine = new MisikuAudioEngine();

export function isWebKitSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafariDesktop = /Safari/.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(ua);
  return isIOS || isSafariDesktop;
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

export function isMobileDevice(): boolean {
  return isIOSDevice() || isAndroidDevice();
}

export function getSupportedRecordingMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = isWebKitSafari()
    ? ['audio/mp4', 'audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/webm']
    : [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/ogg',
        'audio/mp4',
        'audio/mp4;codecs=mp4a.40.2',
      ];

  for (const type of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(type)) {
        return type;
      }
    } catch {
      // Ignore
    }
  }
  return '';
}

export function normalizePlaybackMimeType(rawMime: string): string {
  const base = (rawMime || (isWebKitSafari() ? 'audio/mp4' : 'audio/webm'))
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (base === 'video/mp4' || base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'audio/aac') {
    return 'audio/mp4';
  }
  if (base === 'video/webm') {
    return 'audio/webm';
  }
  return base || (isWebKitSafari() ? 'audio/mp4' : 'audio/webm');
}

export async function detectAudioMimeFromBlob(blob: Blob, fallbackMime: string): Promise<string> {
  try {
    const headerBuf = await blob.slice(0, 16).arrayBuffer();
    const bytes = new Uint8Array(headerBuf);
    if (bytes.length >= 4) {
      // RIFF....WAVE
      if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
        return 'audio/wav';
      }
      // OggS
      if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
        return 'audio/ogg';
      }
      // EBML / WebM
      if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
        return 'audio/webm';
      }
      // ISO BMFF / MP4 ('ftyp' at offset 4)
      if (
        bytes.length >= 8 &&
        bytes[4] === 0x66 &&
        bytes[5] === 0x74 &&
        bytes[6] === 0x79 &&
        bytes[7] === 0x70
      ) {
        return 'audio/mp4';
      }
    }
  } catch {
    // Fall back to declared mime
  }
  return normalizePlaybackMimeType(fallbackMime);
}

export function encodeWavBlob(chunks: Float32Array[], sampleRate: number): Blob {
  const totalLength = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
  const buffer = new ArrayBuffer(44 + totalLength * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + totalLength * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, totalLength * 2, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const s = Math.max(-1, Math.min(1, chunk[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
