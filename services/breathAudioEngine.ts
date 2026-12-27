import { audioArbiter, createAudioContext, isMasterMuted } from './audioArbiter.ts';
import { alienAudioEngine } from './alienAudioEngine.ts';
import { BreathAudioConfig, NoiseColor } from '../types';

export interface NoiseProfileMeta {
  id: NoiseColor;
  label: string;
  shortLabel: string;
  vibe: string;
  colorHex: string;
  minCutoffHz: number;
  maxCutoffHz: number;
  gainTrim: number;
}

export const NOISE_PROFILES: NoiseProfileMeta[] = [
  {
    id: 'brown',
    label: 'Brown Noise',
    shortLabel: 'Brown',
    vibe: 'Deep ocean tide',
    colorHex: '#d97706',
    minCutoffHz: 140,
    maxCutoffHz: 1550,
    gainTrim: 1.15
  },
  {
    id: 'green',
    label: 'Green Noise',
    shortLabel: 'Green',
    vibe: 'Nature wind & surf',
    colorHex: '#10b981',
    minCutoffHz: 220,
    maxCutoffHz: 1900,
    gainTrim: 1.05
  },
  {
    id: 'pink',
    label: 'Pink Noise',
    shortLabel: 'Pink',
    vibe: 'Warm rain & waves',
    colorHex: '#ec4899',
    minCutoffHz: 180,
    maxCutoffHz: 2100,
    gainTrim: 0.95
  },
  {
    id: 'white',
    label: 'White Noise',
    shortLabel: 'White',
    vibe: 'Airy surf mist',
    colorHex: '#e2e8f0',
    minCutoffHz: 260,
    maxCutoffHz: 2600,
    gainTrim: 0.72
  },
  {
    id: 'blue',
    label: 'Blue Noise',
    shortLabel: 'Blue',
    vibe: 'Bright shore foam',
    colorHex: '#38bdf8',
    minCutoffHz: 320,
    maxCutoffHz: 3000,
    gainTrim: 0.62
  },
  {
    id: 'violet',
    label: 'Violet Noise',
    shortLabel: 'Violet',
    vibe: 'Crisp crystal mist',
    colorHex: '#a855f7',
    minCutoffHz: 380,
    maxCutoffHz: 3400,
    gainTrim: 0.52
  },
  {
    id: 'off',
    label: 'Noise Off',
    shortLabel: 'Off',
    vibe: 'Tone & chimes only',
    colorHex: '#64748b',
    minCutoffHz: 200,
    maxCutoffHz: 1200,
    gainTrim: 0
  }
];

export const NOISE_PROFILE_MAP: Record<NoiseColor, NoiseProfileMeta> = NOISE_PROFILES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<NoiseColor, NoiseProfileMeta>
);

/**
 * Generates a seamless 4-second stereo decorrelated colored noise buffer.
 * Applies a 40 ms loop-boundary crossfade so looping is 100% click-free.
 */
function buildNoiseBuffer(ctx: AudioContext, color: Exclude<NoiseColor, 'off'>): AudioBuffer {
  const sr = ctx.sampleRate;
  const durationSec = 4;
  const length = sr * durationSec;
  const buffer = ctx.createBuffer(2, length, sr);
  const fadeSamples = Math.min(Math.floor(sr * 0.04), Math.floor(length / 8));

  for (let ch = 0; ch < 2; ch++) {
    const out = buffer.getChannelData(ch);

    if (color === 'white') {
      for (let i = 0; i < length; i++) {
        out[i] = Math.random() * 2 - 1;
      }
    } else if (color === 'pink' || color === 'green' || color === 'blue') {
      // Paul Kellet's 7-stage -3 dB/oct pink filter
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let prevPink = 0;
      // 2nd-order resonant bandpass coefficients around ~520 Hz for Green noise
      const f0 = 520;
      const Q = 0.72;
      const w0 = (2 * Math.PI * f0) / sr;
      const alpha = Math.sin(w0) / (2 * Q);
      const cosW0 = Math.cos(w0);
      const a0 = 1 + alpha;
      const bpB0 = alpha / a0;
      const bpB2 = -alpha / a0;
      const bpA1 = (-2 * cosW0) / a0;
      const bpA2 = (1 - alpha) / a0;
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;

      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;

        if (color === 'pink') {
          out[i] = pink;
        } else if (color === 'blue') {
          // +3 dB/oct: first-order difference of pink noise
          out[i] = (pink - prevPink) * 2.4;
          prevPink = pink;
        } else {
          // Green noise: mid-band nature spectrum centered ~520 Hz
          const bp = bpB0 * pink + bpB2 * x2 - bpA1 * y1 - bpA2 * y2;
          x2 = x1;
          x1 = pink;
          y2 = y1;
          y1 = bp;
          out[i] = bp * 2.2 + pink * 0.18;
        }
      }
    } else if (color === 'brown') {
      // -6 dB/oct leaky Brownian random walk
      let last = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.025 * white) / 1.025;
        out[i] = last * 3.4;
      }
    } else if (color === 'violet') {
      // +6 dB/oct differentiated white noise
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        out[i] = (white - prev) * 0.55;
        prev = white;
      }
    }

    // Remove DC offset and normalize RMS cleanly to ~0.22
    let mean = 0;
    for (let i = 0; i < length; i++) mean += out[i];
    mean /= length;
    let sumSq = 0;
    for (let i = 0; i < length; i++) {
      out[i] -= mean;
      sumSq += out[i] * out[i];
    }
    const rms = Math.sqrt(sumSq / length) || 1;
    const scale = 0.22 / rms;
    for (let i = 0; i < length; i++) {
      out[i] = Math.max(-0.95, Math.min(0.95, out[i] * scale));
    }

    // Seamless equal-power loop seam crossfade
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const tailIdx = length - fadeSamples + i;
      out[i] = out[i] * Math.sin(t * Math.PI * 0.5) + out[tailIdx] * Math.cos(t * Math.PI * 0.5);
    }
  }

  return buffer;
}

/**
 * Shared singleton breath soundscape engine:
 * - Stereo ocean-wave colored noise (Brown / Green / Pink / White / Blue / Violet)
 *   fading smoothly in and out like ocean tides synced to breath progress
 * - Optional warm harmonic breath pad
 * - Phase-transition harmonic chimes (Tibetan Bowl / Soft Bell / Crystal Chime)
 * Keeps running uninterrupted even when the Breath Pacer is docked to the bottom pill.
 */
class BreathAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseCache = new Map<Exclude<NoiseColor, 'off'>, AudioBuffer>();
  private activeNoiseColor: NoiseColor = 'off';

  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;

  private toneOsc: OscillatorNode | null = null;
  private toneSub: OscillatorNode | null = null;
  private toneFilter: BiquadFilterNode | null = null;
  private toneGain: GainNode | null = null;

  private masterGain: GainNode | null = null;
  private lastPhaseKey: string = '';
  private sessionFade: number = 1.0;
  private closingBowlUntilMs: number = 0;
  private deferredCloseTimer: number | null = null;
  private spokePhaseWord: boolean = false;

  public setSessionFade(factor: number): void {
    const safeFactor = Number.isFinite(factor) ? factor : 1.0;
    const clamped = Math.max(0, Math.min(1, safeFactor));
    this.sessionFade = clamped;
    if (alienAudioEngine.isActive()) {
      alienAudioEngine.setSessionFade(clamped);
    }
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(Math.max(0.0001, clamped), this.ctx.currentTime, 0.18);
    }
  }

  private triggerVoiceAndHaptic(phase: string, cfg: BreathAudioConfig): void {
    if (this.sessionFade < 0.25) return;

    let spoken = '';
    let vibPattern: number[] | null = null;

    if (phase === 'Inhale' || phase === 'INHALE' || phase === 'USER_INHALE' || phase === 'CHARGE_IN' || phase === 'RECOVERY_IN') {
      spoken = phase === 'RECOVERY_IN' ? 'Deep breath in' : 'Inhale';
      vibPattern = [28];
    } else if (phase === 'Exhale' || phase === 'EXHALE' || phase === 'CHARGE_OUT') {
      spoken = 'Exhale';
      vibPattern = [42];
    } else if (phase === 'Hold (Full)' || phase === 'HOLD_FULL' || phase === 'RECOVERY_HOLD') {
      spoken = 'Hold';
      vibPattern = [18, 45, 18];
    } else if (phase === 'Hold (Empty)' || phase === 'HOLD_EMPTY' || phase === 'HOLD') {
      spoken = phase === 'HOLD' ? 'Still point' : 'Rest';
      vibPattern = [16, 40, 16];
    } else if (phase === 'RETENTION') {
      spoken = 'Hold empty';
      vibPattern = [25, 60, 25];
    }

    if (cfg.hapticCues && vibPattern && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(vibPattern);
      } catch {
        // Ignore unsupported haptic environments
      }
    }

    if (
      cfg.voiceCues &&
      spoken &&
      !isMasterMuted() &&
      !audioArbiter.isActive('session-voice') &&
      typeof window !== 'undefined' &&
      'speechSynthesis' in window
    ) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(spoken);
        utter.volume = 0.42;
        utter.rate = 0.88;
        utter.pitch = 0.94;
        this.spokePhaseWord = true;
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore blocked speech synthesis
      }
    }
  }

  public playClosingBowl(cfg?: BreathAudioConfig): void {
    if (isMasterMuted()) return;
    if (alienAudioEngine.isActive()) {
      alienAudioEngine.playClosingBowl(cfg?.chimeVolume ?? 0.75);
      return;
    }
    if (this.deferredCloseTimer !== null) {
      clearTimeout(this.deferredCloseTimer);
      this.deferredCloseTimer = null;
    }
    const createdFresh = !this.ctx;
    const ctx = this.ctx ?? createAudioContext();
    if (!ctx) return;
    this.ctx = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const safeInhale =
      typeof cfg?.inhalePitch === 'number' && Number.isFinite(cfg.inhalePitch) && cfg.inhalePitch > 0
        ? cfg.inhalePitch
        : 220;
    const safeChimeVol =
      typeof cfg?.chimeVolume === 'number' && Number.isFinite(cfg.chimeVolume)
        ? Math.max(0, Math.min(1, cfg.chimeVolume))
        : 0.6;
    const baseFreq = Math.max(128, Math.min(1200, safeInhale * 0.75));
    const vol = Math.max(0.18, safeChimeVol * 0.28);

    this.closingBowlUntilMs = Date.now() + 4500;

    const partials: [number, number, number][] = [
      [baseFreq, vol, 4.2],
      [baseFreq * 2.756, vol * 0.34, 3.0],
      [baseFreq * 5.404, vol * 0.14, 2.0]
    ];

    partials.forEach(([f, peak, decay]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Ignore
        }
      };
      osc.start(now);
      osc.stop(now + decay + 0.1);
    });

    if (createdFresh && typeof window !== 'undefined') {
      const ctxToClose = ctx;
      this.deferredCloseTimer = window.setTimeout(() => {
        this.deferredCloseTimer = null;
        if (this.ctx === ctxToClose && !this.masterGain) {
          this.ctx = null;
          ctxToClose.close().catch(() => {});
        }
      }, 4500);
    }
  }

  public ensureStarted(noiseType: NoiseColor): void {
    if (alienAudioEngine.isActive()) {
      // Auto-yield local ocean-wave graph when unified Sound Studio is active
      if (this.masterGain) {
        this.stopAmbientOnly();
      }
      alienAudioEngine.setSessionFade(1.0);
      return;
    }
    if (this.deferredCloseTimer !== null) {
      clearTimeout(this.deferredCloseTimer);
      this.deferredCloseTimer = null;
    }
    this.closingBowlUntilMs = 0;

    if (!this.ctx || !this.masterGain) {
      const ctx = this.ctx ?? createAudioContext();
      if (!ctx) return;
      this.ctx = ctx;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const master = ctx.createGain();
      master.gain.value = 1.0;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Noise Ocean-Wave Bus (passive Butterworth Q = -3.0103 dB per LM-005)
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = 'lowpass';
      nFilter.frequency.value = 260;
      nFilter.Q.value = -3.0103;

      const nGain = ctx.createGain();
      nGain.gain.value = 0.0001;

      nFilter.connect(nGain);
      nGain.connect(master);
      this.noiseFilter = nFilter;
      this.noiseGain = nGain;

      // Warm Harmonic Tone Bus (passive Butterworth Q = -3.0103 dB per LM-005)
      const tFilter = ctx.createBiquadFilter();
      tFilter.type = 'lowpass';
      tFilter.frequency.value = 520;
      tFilter.Q.value = -3.0103;

      const tGain = ctx.createGain();
      tGain.gain.value = 0.0001;

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 144;

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = 72;

      const subGain = ctx.createGain();
      subGain.gain.value = 0.45;

      osc.connect(tFilter);
      sub.connect(subGain);
      subGain.connect(tFilter);
      tFilter.connect(tGain);
      tGain.connect(master);

      osc.start();
      sub.start();

      this.toneOsc = osc;
      this.toneSub = sub;
      this.toneFilter = tFilter;
      this.toneGain = tGain;
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    this.sessionFade = 1.0;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.12);
    }
    this.setNoiseColor(noiseType);
    audioArbiter.claim('breath_studio', 'PACER');
  }

  public setNoiseColor(color: NoiseColor): void {
    if (!this.ctx || !this.noiseFilter) return;
    if (this.activeNoiseColor === color && (color === 'off' || this.noiseSource)) return;

    // Tear down previous buffer source cleanly
    if (this.noiseSource) {
      try {
        this.noiseSource.stop();
        this.noiseSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.noiseSource = null;
    }

    this.activeNoiseColor = color;
    if (color === 'off') return;

    let buf = this.noiseCache.get(color);
    if (!buf) {
      buf = buildNoiseBuffer(this.ctx, color);
      this.noiseCache.set(color, buf);
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.noiseFilter);
    src.start();
    this.noiseSource = src;
  }

  private playPhaseChime(phase: string, cfg: BreathAudioConfig): void {
    if (!this.ctx || !this.masterGain) return;
    const chimeVol = Number.isFinite(cfg.chimeVolume) ? Math.max(0, Math.min(1, cfg.chimeVolume)) : 0;
    if (chimeVol <= 0.02) return;

    const now = this.ctx.currentTime;
    const inPitch = Math.max(110, Number.isFinite(cfg.inhalePitch) ? cfg.inhalePitch : 220);
    const exPitch = Math.max(110, Number.isFinite(cfg.exhalePitch) ? cfg.exhalePitch : 330);
    const bellType = cfg.bellType || 'bell';

    let freq = inPitch;
    if (phase === 'Exhale' || phase === 'EXHALE' || phase === 'CHARGE_OUT') {
      freq = exPitch;
    } else if (phase === 'Hold (Full)' || phase === 'HOLD_FULL' || phase === 'RECOVERY_HOLD') {
      freq = Math.max(inPitch, exPitch) * 1.125;
    } else if (phase === 'Hold (Empty)' || phase === 'HOLD_EMPTY' || phase === 'HOLD' || phase === 'RETENTION') {
      freq = Math.min(inPitch, exPitch) * 0.75;
    }

    const triggerPartial = (f: number, peak: number, decay: number, type: OscillatorType = 'sine') => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Ignore
        }
      };
      osc.start(now);
      osc.stop(now + decay + 0.06);
    };

    const baseAmp = chimeVol * 0.16;
    if (bellType === 'bowl') {
      triggerPartial(freq, baseAmp, 1.9, 'sine');
      triggerPartial(freq * 2.756, baseAmp * 0.28, 1.3, 'sine');
    } else if (bellType === 'chime') {
      triggerPartial(freq * 2, baseAmp * 0.85, 1.2, 'sine');
      triggerPartial(freq * 3, baseAmp * 0.35, 0.9, 'sine');
    } else {
      // Soft bell
      triggerPartial(freq, baseAmp, 1.35, 'sine');
      triggerPartial(freq * 2, baseAmp * 0.25, 0.85, 'triangle');
    }
  }

  public update(phase: string, progress: number, cfg: BreathAudioConfig): void {
    if (alienAudioEngine.isActive()) {
      // Yield audio synthesis to Sound Studio while preserving Breath Studio voice/haptic cues
      if (this.masterGain) {
        this.stopAmbientOnly();
      }
      if (phase !== this.lastPhaseKey) {
        if (this.lastPhaseKey !== '' && phase !== 'IDLE') {
          this.triggerVoiceAndHaptic(phase, cfg);
        }
        this.lastPhaseKey = phase;
      }
      return;
    }
    if (!this.ctx || !this.noiseFilter || !this.noiseGain || !this.toneOsc || !this.toneSub || !this.toneFilter || !this.toneGain) {
      return;
    }

    const noiseColor = cfg.noiseType || 'brown';
    if (this.activeNoiseColor !== noiseColor) {
      this.setNoiseColor(noiseColor);
    }

    // Trigger soft phase-transition chime + optional voice/haptic cues on phase boundaries
    if (phase !== this.lastPhaseKey) {
      if (this.lastPhaseKey !== '' && phase !== 'IDLE') {
        this.playPhaseChime(phase, cfg);
        this.triggerVoiceAndHaptic(phase, cfg);
      }
      this.lastPhaseKey = phase;
    }

    const now = this.ctx.currentTime;
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
    const profile = NOISE_PROFILE_MAP[noiseColor] || NOISE_PROFILE_MAP.brown;

    // Cosine-eased ocean-wave intensity (0 = quiet shore, 1 = full ocean crest)
    let waveIntensity = 0;
    if (phase === 'Inhale' || phase === 'INHALE' || phase === 'USER_INHALE' || phase === 'CHARGE_IN' || phase === 'RECOVERY_IN') {
      waveIntensity = 0.5 - 0.5 * Math.cos(Math.PI * p);
    } else if (phase === 'Hold (Full)' || phase === 'HOLD_FULL' || phase === 'RECOVERY_HOLD') {
      waveIntensity = 0.72;
    } else if (phase === 'Exhale' || phase === 'EXHALE' || phase === 'CHARGE_OUT') {
      waveIntensity = 0.5 + 0.5 * Math.cos(Math.PI * p);
    } else if (phase === 'Hold (Empty)' || phase === 'HOLD_EMPTY' || phase === 'HOLD' || phase === 'RETENTION') {
      waveIntensity = 0.08;
    } else {
      waveIntensity = 0;
    }

    // Drive stereo colored noise ocean-wave envelope
    const waveVol = Number.isFinite(cfg.waveVolume) ? Math.max(0, Math.min(1, cfg.waveVolume)) : 0.75;
    if (noiseColor === 'off' || phase === 'IDLE') {
      this.noiseGain.gain.setTargetAtTime(0.0001, now, 0.16);
    } else {
      const targetCutoff =
        profile.minCutoffHz + waveIntensity * (profile.maxCutoffHz - profile.minCutoffHz);
      const shoreFloor = 0.025;
      const targetGain = Math.max(
        0.0001,
        (shoreFloor + waveIntensity * 0.44) * waveVol * profile.gainTrim
      );
      this.noiseFilter.frequency.setTargetAtTime(targetCutoff, now, 0.14);
      this.noiseGain.gain.setTargetAtTime(targetGain, now, 0.16);
    }

    // Drive optional warm harmonic pad (off by default — 0 unless user enables Tone)
    const rawTone = Number.isFinite(cfg.toneVolume) ? (cfg.toneVolume as number) : 0;
    const toneVol = Math.max(0, Math.min(1, rawTone)) * 0.26;
    const safeIn = Math.max(110, Number.isFinite(cfg.inhalePitch) ? cfg.inhalePitch : 220);
    const safeEx = Math.max(110, Number.isFinite(cfg.exhalePitch) ? cfg.exhalePitch : 330);
    const lowHz = Math.max(80, Math.min(safeIn, safeEx)) * 0.55;
    const highHz = Math.max(110, Math.max(safeIn, safeEx));

    if (toneVol <= 0.002 || phase === 'IDLE') {
      this.toneGain.gain.setTargetAtTime(0.0001, now, 0.18);
    } else if (phase === 'Hold (Full)' || phase === 'HOLD_FULL' || phase === 'RECOVERY_HOLD') {
      this.toneOsc.frequency.setTargetAtTime(highHz, now, 0.12);
      this.toneSub.frequency.setTargetAtTime(highHz * 0.5, now, 0.12);
      this.toneFilter.frequency.setTargetAtTime(860, now, 0.18);
      this.toneGain.gain.setTargetAtTime(toneVol * 0.35, now, 0.2);
    } else if (phase === 'Hold (Empty)' || phase === 'HOLD_EMPTY' || phase === 'HOLD' || phase === 'RETENTION') {
      this.toneGain.gain.setTargetAtTime(0.0001, now, 0.22);
    } else {
      const freq = lowHz + waveIntensity * (highHz - lowHz);
      this.toneOsc.frequency.setTargetAtTime(freq, now, 0.1);
      this.toneSub.frequency.setTargetAtTime(freq * 0.5, now, 0.1);
      this.toneFilter.frequency.setTargetAtTime(260 + waveIntensity * 1200, now, 0.12);
      this.toneGain.gain.setTargetAtTime(toneVol * (0.25 + waveIntensity * 0.75), now, 0.16);
    }
  }

  public stopAmbientOnly(): void {
    this.lastPhaseKey = '';
    this.sessionFade = 1.0;
    if (this.spokePhaseWord && !audioArbiter.isActive('session-voice') && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.spokePhaseWord = false;
    if (this.noiseSource) {
      try {
        this.noiseSource.stop();
        this.noiseSource.disconnect();
      } catch {
        // Ignore
      }
      this.noiseSource = null;
    }
    if (this.toneOsc) {
      try {
        this.toneOsc.stop();
        this.toneOsc.disconnect();
      } catch {
        // Ignore
      }
      this.toneOsc = null;
    }
    if (this.toneSub) {
      try {
        this.toneSub.stop();
        this.toneSub.disconnect();
      } catch {
        // Ignore
      }
      this.toneSub = null;
    }
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore
      }
      this.masterGain = null;
    }
    this.noiseFilter = null;
    this.noiseGain = null;
    this.toneFilter = null;
    this.toneGain = null;
    this.noiseCache.clear();
    this.activeNoiseColor = 'off';
    audioArbiter.release('breath_studio');
  }

  public stop(): void {
    this.stopAmbientOnly();
    if (alienAudioEngine.isActive()) {
      alienAudioEngine.setSessionFade(1.0);
    }
    const remainingBowlMs = this.closingBowlUntilMs - Date.now();
    if (this.ctx) {
      if (remainingBowlMs > 0 && typeof window !== 'undefined') {
        if (this.deferredCloseTimer === null) {
          const ctxToClose = this.ctx;
          this.deferredCloseTimer = window.setTimeout(() => {
            this.deferredCloseTimer = null;
            if (this.ctx === ctxToClose && !this.masterGain) {
              this.ctx = null;
              ctxToClose.close().catch(() => {});
            }
          }, remainingBowlMs + 100);
        }
      } else {
        if (this.deferredCloseTimer !== null) {
          clearTimeout(this.deferredCloseTimer);
          this.deferredCloseTimer = null;
        }
        this.ctx.close().catch(() => {});
        this.ctx = null;
      }
    }
  }
}

export const breathAudioEngine = new BreathAudioEngine();
