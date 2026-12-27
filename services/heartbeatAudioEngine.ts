import { audioArbiter, createAudioContext } from './audioArbiter.ts';
import { sensoryCueEngine } from './sensoryCueEngine.ts';

export type HeartbeatPresetId =
  | 'stethoscope'
  | 'sub_drum'
  | 'monitor'
  | 'woodblock'
  | 'crystal'
  | 'custom';

export type HeartbeatWaveform = 'sine' | 'triangle' | 'warm_saw' | 'organic';

export interface HeartbeatSoundConfig {
  enabled: boolean;
  preset: HeartbeatPresetId;
  volume: number;         // 0.05 - 1.00
  pitchHz: number;        // 40 - 960 Hz
  waveform: HeartbeatWaveform;
  toneWarmth: number;     // 0.00 (dark/muffled) - 1.00 (bright/crisp)
  decayMs: number;        // 35 - 320 ms
  doubleBeat: boolean;    // S1 + S2 (lub-dub) vs single S1 pulse
  s2DelayMs: number;      // 120 - 360 ms systolic gap
  s2Ratio: number;        // 0.20 - 1.00 relative S2 gain
  hrPitchTrack: boolean;  // Modulate pitch gently with live BPM
  pan: number;            // -1.0 (left) .. 0 (center) .. +1.0 (right)
}

export interface HeartbeatPresetDefinition {
  id: Exclude<HeartbeatPresetId, 'custom'>;
  label: string;
  description: string;
  pitchHz: number;
  waveform: HeartbeatWaveform;
  toneWarmth: number;
  decayMs: number;
  doubleBeat: boolean;
  s2DelayMs: number;
  s2Ratio: number;
  hrPitchTrack: boolean;
}

export const HEARTBEAT_PRESETS: HeartbeatPresetDefinition[] = [
  {
    id: 'stethoscope',
    label: 'Stethoscope',
    description: 'Authentic chest lub-dub',
    pitchHz: 62,
    waveform: 'organic',
    toneWarmth: 0.26,
    decayMs: 115,
    doubleBeat: true,
    s2DelayMs: 245,
    s2Ratio: 0.68,
    hrPitchTrack: false
  },
  {
    id: 'sub_drum',
    label: 'Deep Pulse',
    description: 'Warm somatic sub thump',
    pitchHz: 84,
    waveform: 'sine',
    toneWarmth: 0.34,
    decayMs: 185,
    doubleBeat: true,
    s2DelayMs: 265,
    s2Ratio: 0.52,
    hrPitchTrack: false
  },
  {
    id: 'monitor',
    label: 'Soft Tone',
    description: 'One warm note per beat',
    pitchHz: 320,
    waveform: 'sine',
    toneWarmth: 0.88,
    decayMs: 200,
    doubleBeat: false,
    s2DelayMs: 220,
    s2Ratio: 0.5,
    hrPitchTrack: true
  },
  {
    id: 'woodblock',
    label: 'Wood Tap',
    description: 'Dry acoustic pulse click',
    pitchHz: 295,
    waveform: 'triangle',
    toneWarmth: 0.62,
    decayMs: 62,
    doubleBeat: true,
    s2DelayMs: 215,
    s2Ratio: 0.58,
    hrPitchTrack: false
  },
  {
    id: 'crystal',
    label: 'Crystal Bell',
    description: 'Soft harmonic resonance',
    pitchHz: 432,
    waveform: 'sine',
    toneWarmth: 0.78,
    decayMs: 260,
    doubleBeat: true,
    s2DelayMs: 280,
    s2Ratio: 0.62,
    hrPitchTrack: true
  }
];

const STORAGE_KEY = 'heartapp_heartbeat_audio_v1';

export const DEFAULT_HEARTBEAT_CONFIG: HeartbeatSoundConfig = {
  enabled: false,
  preset: 'stethoscope',
  volume: 0.72,
  pitchHz: 62,
  waveform: 'organic',
  toneWarmth: 0.26,
  decayMs: 115,
  doubleBeat: true,
  s2DelayMs: 245,
  s2Ratio: 0.68,
  hrPitchTrack: false,
  pan: 0
};

type ConfigListener = (cfg: HeartbeatSoundConfig) => void;
type PulseListener = (event: { timestamp: number; bpm: number; isPreview: boolean }) => void;

const clamp = (val: number, min: number, max: number): number =>
  Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : min;

export const detectHeartbeatPreset = (
  cfg: Pick<
    HeartbeatSoundConfig,
    'pitchHz' | 'waveform' | 'toneWarmth' | 'decayMs' | 'doubleBeat' | 's2DelayMs' | 's2Ratio' | 'hrPitchTrack'
  >
): HeartbeatPresetId => {
  const match = HEARTBEAT_PRESETS.find(
    p =>
      Math.abs(p.pitchHz - cfg.pitchHz) <= 2 &&
      p.waveform === cfg.waveform &&
      Math.abs(p.toneWarmth - cfg.toneWarmth) <= 0.025 &&
      Math.abs(p.decayMs - cfg.decayMs) <= 4 &&
      p.doubleBeat === cfg.doubleBeat &&
      Math.abs(p.s2DelayMs - cfg.s2DelayMs) <= 6 &&
      Math.abs(p.s2Ratio - cfg.s2Ratio) <= 0.03 &&
      p.hrPitchTrack === cfg.hrPitchTrack
  );
  return match ? match.id : 'custom';
};

export const clampHeartbeatConfig = (
  base: HeartbeatSoundConfig,
  partial: Partial<HeartbeatSoundConfig>
): HeartbeatSoundConfig => {
  const validWaveforms: HeartbeatWaveform[] = ['sine', 'triangle', 'warm_saw', 'organic'];
  const waveform =
    partial.waveform && validWaveforms.includes(partial.waveform)
      ? partial.waveform
      : base.waveform;

  const next: HeartbeatSoundConfig = {
    enabled: typeof partial.enabled === 'boolean' ? partial.enabled : base.enabled,
    preset: partial.preset ?? base.preset,
    volume: clamp(partial.volume ?? base.volume, 0.05, 1.0),
    pitchHz: Math.round(clamp(partial.pitchHz ?? base.pitchHz, 40, 960)),
    waveform,
    toneWarmth: clamp(partial.toneWarmth ?? base.toneWarmth, 0, 1),
    decayMs: Math.round(clamp(partial.decayMs ?? base.decayMs, 35, 320)),
    doubleBeat: typeof partial.doubleBeat === 'boolean' ? partial.doubleBeat : base.doubleBeat,
    s2DelayMs: Math.round(clamp(partial.s2DelayMs ?? base.s2DelayMs, 120, 360)),
    s2Ratio: clamp(partial.s2Ratio ?? base.s2Ratio, 0.2, 1.0),
    hrPitchTrack:
      typeof partial.hrPitchTrack === 'boolean' ? partial.hrPitchTrack : base.hrPitchTrack,
    pan: clamp(partial.pan ?? base.pan, -1, 1)
  };

  const timbreChanged =
    partial.pitchHz !== undefined ||
    partial.waveform !== undefined ||
    partial.toneWarmth !== undefined ||
    partial.decayMs !== undefined ||
    partial.doubleBeat !== undefined ||
    partial.s2DelayMs !== undefined ||
    partial.s2Ratio !== undefined ||
    partial.hrPitchTrack !== undefined;

  if (partial.preset === undefined && timbreChanged) {
    next.preset = detectHeartbeatPreset(next);
  }

  return next;
};

/**
 * Computes physiological S1->S2 systolic interval in ms, clamped so fast HR never causes S2 to
 * collide with the next beat's S1.
 */
export const computeEffectiveS2DelayMs = (configuredDelayMs: number, rrMs?: number): number => {
  if (!rrMs || !Number.isFinite(rrMs) || rrMs <= 0) {
    return clamp(configuredDelayMs, 110, 360);
  }
  const maxSafeDelay = Math.max(105, rrMs * 0.44);
  return Math.min(clamp(configuredDelayMs, 110, 360), maxSafeDelay);
};

/**
 * Gentle BPM-to-pitch multiplier centered at 65 BPM (+/- ~22% over 45..115 BPM)
 * so rising HR on inhalation lifts tone and vagal deceleration lowers tone.
 */
export const computeHrPitchMultiplier = (bpm?: number, enabled?: boolean): number => {
  if (!enabled || !bpm || !Number.isFinite(bpm) || bpm <= 0) return 1;
  const clampedBpm = clamp(bpm, 40, 140);
  return Math.pow(2, ((clampedBpm - 65) / 55) * 0.28);
};

export interface HeartbeatScheduleResult {
  scheduleTimesSec: number[];
  effectiveRrsMs: number[];
  nextLastScheduledSec: number;
}

/**
 * Computes strictly monotonic, flutter-free audio schedule timestamps for live
 * single-beat or multi-beat BLE Polar H10 RR bursts.
 */
export function computeHeartbeatScheduleTimes(params: {
  now: number;
  lastScheduledSec: number;
  rrIntervalsMs: number[];
  bpm: number;
}): HeartbeatScheduleResult {
  const safeNow = Number.isFinite(params.now) ? params.now : 0;
  const safeLast = Number.isFinite(params.lastScheduledSec) ? params.lastScheduledSec : 0;
  const safeBpm = Number.isFinite(params.bpm) && params.bpm > 25 && params.bpm < 240 ? params.bpm : 0;
  const fallbackRr = safeBpm > 0 ? 60000 / safeBpm : 850;

  const validRrs: number[] = [];
  if (params.rrIntervalsMs && params.rrIntervalsMs.length > 0) {
    const cap = Math.min(4, params.rrIntervalsMs.length);
    for (let i = 0; i < cap; i++) {
      const r = params.rrIntervalsMs[i];
      validRrs.push(r && Number.isFinite(r) && r > 240 && r < 2400 ? r : fallbackRr);
    }
  } else {
    validRrs.push(fallbackRr);
  }

  const firstRrSec = validRrs[0] / 1000;
  const isStalled =
    safeLast <= 0 || safeNow - safeLast > Math.max(2.5, firstRrSec * 2.2);
  const backlogSec = safeLast - safeNow;
  const maxBacklogSec = 1.35;

  if (!isStalled && backlogSec >= maxBacklogSec) {
    return {
      scheduleTimesSec: [],
      effectiveRrsMs: [],
      nextLastScheduledSec: safeLast
    };
  }

  // Drop stale front beats on stall recovery or backlog overrun to prevent machine-gun bursts
  let effectiveRrsMs = validRrs;
  if (isStalled && validRrs.length > 2) {
    effectiveRrsMs = validRrs.slice(-2);
  } else if (!isStalled && backlogSec > 0.95 && validRrs.length > 1) {
    effectiveRrsMs = validRrs.slice(-1);
  }

  const minBeatGapSec = 0.24;
  const effFirstRrSec = effectiveRrsMs[0] / 1000;
  const targetLeadSec = 0.045;
  let cursor: number;
  if (isStalled) {
    cursor = Math.max(safeNow + 0.008, safeLast > 0 ? safeLast + minBeatGapSec : safeNow + 0.008);
  } else {
    const ideal = safeLast + effFirstRrSec;
    const targetNow = safeNow + targetLeadSec;
    const damped =
      ideal - safeNow > 0.16 ? ideal - 0.3 * (ideal - targetNow) : ideal;
    cursor = Math.max(safeNow + 0.006, safeLast + minBeatGapSec, damped);
  }

  // Softly compress multi-beat inter-RR spacing when approaching horizon without violating minBeatGapSec
  let extraSpanSec = 0;
  for (let i = 1; i < effectiveRrsMs.length; i++) extraSpanSec += effectiveRrsMs[i] / 1000;
  let paceScale = 1;
  if (cursor + extraSpanSec - safeNow > maxBacklogSec && extraSpanSec > 0) {
    const minExtra = minBeatGapSec * (effectiveRrsMs.length - 1);
    const avail = Math.max(minExtra, maxBacklogSec - (cursor - safeNow));
    paceScale = clamp(avail / extraSpanSec, 0.75, 1);
  }

  const scheduleTimesSec: number[] = [];
  for (let i = 0; i < effectiveRrsMs.length; i++) {
    const rr = effectiveRrsMs[i];
    const startSec =
      i === 0 ? cursor : cursor + Math.max(minBeatGapSec, (rr / 1000) * paceScale);
    if (i > 0 && startSec - safeNow > maxBacklogSec + minBeatGapSec) {
      break;
    }
    scheduleTimesSec.push(startSec);
    cursor = startSec;
  }

  return {
    scheduleTimesSec,
    effectiveRrsMs: effectiveRrsMs.slice(0, scheduleTimesSec.length),
    nextLastScheduledSec: cursor
  };
}

const loadPersistedConfig = (): HeartbeatSoundConfig => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_HEARTBEAT_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_HEARTBEAT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<HeartbeatSoundConfig>;
    // Never auto-enable audible thumping on cold page load; preserve all custom timbre settings.
    const merged = clampHeartbeatConfig(DEFAULT_HEARTBEAT_CONFIG, {
      ...parsed,
      enabled: false
    });
    merged.preset = detectHeartbeatPreset(merged);
    return merged;
  } catch {
    return { ...DEFAULT_HEARTBEAT_CONFIG };
  }
};

class HeartbeatAudioEngineService {
  private config: HeartbeatSoundConfig = loadPersistedConfig();
  private listeners = new Set<ConfigListener>();
  private pulseListeners = new Set<PulseListener>();
  private ctx: AudioContext | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastScheduledAudioSec = 0;
  private previewTimer: ReturnType<typeof setInterval> | null = null;
  private previewRunning = false;
  private previewListeners = new Set<(running: boolean) => void>();

  constructor() {
    audioArbiter.register(
      'heartbeat-audio',
      'SYNTH',
      () => {
        this.stopPreviewLoop();
        if (this.config.enabled) {
          this.config = { ...this.config, enabled: false };
          this.emitConfig();
        }
      },
      { label: 'Heartbeat Pulse' }
    );
  }

  private emitConfig(): void {
    const snapshot = this.getConfig();
    this.listeners.forEach(fn => fn(snapshot));
  }

  private emitPulse(bpm: number, isPreview: boolean): void {
    const evt = { timestamp: Date.now(), bpm, isPreview };
    this.pulseListeners.forEach(fn => fn(evt));
  }

  private persistConfig(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const { enabled: _omit, ...persistable } = this.config;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(persistable));
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }

  public getConfig(): HeartbeatSoundConfig {
    return { ...this.config };
  }

  public subscribe(listener: ConfigListener): () => void {
    this.listeners.add(listener);
    listener(this.getConfig());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribePulse(listener: PulseListener): () => void {
    this.pulseListeners.add(listener);
    return () => {
      this.pulseListeners.delete(listener);
    };
  }

  public isPreviewLoopRunning(): boolean {
    return this.previewRunning;
  }

  public subscribePreviewLoop(listener: (running: boolean) => void): () => void {
    this.previewListeners.add(listener);
    listener(this.previewRunning);
    return () => {
      this.previewListeners.delete(listener);
    };
  }

  public updateConfig(partial: Partial<HeartbeatSoundConfig>): HeartbeatSoundConfig {
    this.config = clampHeartbeatConfig(this.config, partial);
    if (partial.enabled) {
      this.ensureContext();
    }
    this.persistConfig();
    this.emitConfig();
    return this.getConfig();
  }

  public applyPreset(presetId: Exclude<HeartbeatPresetId, 'custom'>): HeartbeatSoundConfig {
    const preset = HEARTBEAT_PRESETS.find(p => p.id === presetId);
    if (!preset) return this.getConfig();
    return this.updateConfig({
      preset: preset.id,
      pitchHz: preset.pitchHz,
      waveform: preset.waveform,
      toneWarmth: preset.toneWarmth,
      decayMs: preset.decayMs,
      doubleBeat: preset.doubleBeat,
      s2DelayMs: preset.s2DelayMs,
      s2Ratio: preset.s2Ratio,
      hrPitchTrack: preset.hrPitchTrack
    });
  }

  public resetDefaults(): HeartbeatSoundConfig {
    return this.updateConfig({
      preset: DEFAULT_HEARTBEAT_CONFIG.preset,
      volume: DEFAULT_HEARTBEAT_CONFIG.volume,
      pitchHz: DEFAULT_HEARTBEAT_CONFIG.pitchHz,
      waveform: DEFAULT_HEARTBEAT_CONFIG.waveform,
      toneWarmth: DEFAULT_HEARTBEAT_CONFIG.toneWarmth,
      decayMs: DEFAULT_HEARTBEAT_CONFIG.decayMs,
      doubleBeat: DEFAULT_HEARTBEAT_CONFIG.doubleBeat,
      s2DelayMs: DEFAULT_HEARTBEAT_CONFIG.s2DelayMs,
      s2Ratio: DEFAULT_HEARTBEAT_CONFIG.s2Ratio,
      hrPitchTrack: DEFAULT_HEARTBEAT_CONFIG.hrPitchTrack,
      pan: DEFAULT_HEARTBEAT_CONFIG.pan
    });
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = createAudioContext();
      this.limiter = null;
      this.noiseBuffer = null;
      this.lastScheduledAudioSec = 0;
    }
    if (this.ctx && !this.limiter && typeof this.ctx.createDynamicsCompressor === 'function') {
      const lim = this.ctx.createDynamicsCompressor();
      lim.threshold.setValueAtTime(-2.5, this.ctx.currentTime);
      lim.knee.setValueAtTime(3, this.ctx.currentTime);
      lim.ratio.setValueAtTime(12, this.ctx.currentTime);
      lim.attack.setValueAtTime(0.002, this.ctx.currentTime);
      lim.release.setValueAtTime(0.09, this.ctx.currentTime);
      lim.connect(this.ctx.destination);
      this.limiter = lim;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.12);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      // Soft pink/brown-tinted impulse noise for realistic valve closure texture
      const white = Math.random() * 2 - 1;
      last = (last + 0.14 * white) / 1.14;
      data[i] = last * 2.8;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  /**
   * Triggers one or more incoming live heartbeats (handles 1-beat simulator ticks and
   * multi-beat BLE Polar H10 packets at true RR spacing, compressing softly only if backlog > 1.8 s).
   */
  public triggerLiveBeats(rrIntervalsMs: number[], bpm: number): void {
    if (!this.config.enabled || audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const { scheduleTimesSec, effectiveRrsMs, nextLastScheduledSec } = computeHeartbeatScheduleTimes({
      now: ctx.currentTime,
      lastScheduledSec: this.lastScheduledAudioSec,
      rrIntervalsMs,
      bpm
    });
    if (scheduleTimesSec.length === 0) return;

    const safeBpm = Number.isFinite(bpm) && bpm > 25 && bpm < 240 ? bpm : 0;
    for (let i = 0; i < effectiveRrsMs.length; i++) {
      const rr = effectiveRrsMs[i];
      const beatBpm = rr > 0 ? 60000 / rr : safeBpm || 70;
      this.scheduleSingleBeat(ctx, scheduleTimesSec[i], rr, beatBpm);
    }

    this.lastScheduledAudioSec = nextLastScheduledSec;
    const pulseBpm = safeBpm > 0 ? safeBpm : 60000 / effectiveRrsMs[0];
    this.emitPulse(pulseBpm, false);
  }

  /**
   * Plays a single immediate audition beat (works even when live heartbeat playback is toggled off,
   * unless app-wide Master Mute is engaged).
   */
  public previewBeat(bpm: number = 68): void {
    if (audioArbiter.isMuted()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const safeBpm = Number.isFinite(bpm) && bpm > 0 ? clamp(bpm, 40, 140) : 68;
    const rrMs = 60000 / safeBpm;
    this.scheduleSingleBeat(ctx, ctx.currentTime + 0.005, rrMs, safeBpm);
    this.emitPulse(safeBpm, true);
  }

  public startPreviewLoop(bpm: number = 68): void {
    if (audioArbiter.isMuted()) return;
    this.stopPreviewLoop();
    this.previewRunning = true;
    this.previewListeners.forEach(fn => fn(true));
    this.previewBeat(bpm);
    const intervalMs = Math.round(60000 / clamp(bpm, 45, 120));
    this.previewTimer = setInterval(() => {
      if (audioArbiter.isMuted()) {
        this.stopPreviewLoop();
        return;
      }
      this.previewBeat(bpm);
    }, intervalMs);
  }

  public stopPreviewLoop(): void {
    if (this.previewTimer) {
      clearInterval(this.previewTimer);
      this.previewTimer = null;
    }
    if (this.previewRunning) {
      this.previewRunning = false;
      this.previewListeners.forEach(fn => fn(false));
    }
  }

  public togglePreviewLoop(bpm: number = 68): void {
    if (this.previewRunning) {
      this.stopPreviewLoop();
    } else {
      this.startPreviewLoop(bpm);
    }
  }

  private scheduleSingleBeat(
    ctx: AudioContext,
    startSec: number,
    rrMs: number,
    bpm: number
  ): void {
    const cfg = this.config;
    const pitchMult = computeHrPitchMultiplier(bpm, cfg.hrPitchTrack);
    const baseFreq = clamp(cfg.pitchHz * pitchMult, 36, 1300);
    const decaySec = cfg.decayMs / 1000;

    // Master output chain for this beat: Low-pass filter -> Panner -> Safety Limiter -> Destination
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    // Exponential tone sweep from 160 Hz (dark chest resonance) up to 4800 Hz (crisp clinical transient)
    const cutoffHz = 160 * Math.pow(30, cfg.toneWarmth);
    filter.frequency.setValueAtTime(Math.max(cutoffHz, baseFreq * 1.45), startSec);
    // LM-005 passive Butterworth Q (-3.0103 dB): avoids resonant sub-bass buildup
    filter.Q.setValueAtTime(-3.0103, startSec);

    const outDest = this.limiter ?? ctx.destination;
    const panner =
      typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(cfg.pan, startSec);
      filter.connect(panner);
      panner.connect(outDest);
    } else {
      filter.connect(outDest);
    }

    const masterVol = Math.max(0.15, sensoryCueEngine.getConfig().masterVolume);
    const s1Gain = 0.42 * cfg.volume * masterVol;
    const s2DelaySec = computeEffectiveS2DelayMs(cfg.s2DelayMs, rrMs) / 1000;
    const endSec =
      startSec + (cfg.doubleBeat ? s2DelaySec + decaySec * 0.9 : decaySec) + 0.12;

    let cleaned = false;
    let cleanupTimer: ReturnType<typeof setTimeout> | null = null;
    const disconnectChain = () => {
      if (cleaned) return;
      cleaned = true;
      if (cleanupTimer !== null) {
        clearTimeout(cleanupTimer);
        cleanupTimer = null;
      }
      try {
        filter.disconnect();
        panner?.disconnect();
      } catch {
        // Already disconnected
      }
    };

    this.synthesizeStrike(
      ctx,
      filter,
      startSec,
      baseFreq,
      s1Gain,
      decaySec,
      cfg,
      false,
      cfg.doubleBeat ? undefined : disconnectChain
    );

    if (cfg.doubleBeat) {
      // S2 (aortic/pulmonic valve closure) is physiologically higher pitched & slightly tighter than S1
      const s2PitchFactor =
        cfg.waveform === 'organic' ? 1.28 : cfg.preset === 'crystal' ? 1.5 : 1.18;
      const s2Freq = clamp(baseFreq * s2PitchFactor, 42, 1600);
      const s2Gain = s1Gain * cfg.s2Ratio;
      const s2Decay = Math.max(0.03, decaySec * 0.78);
      this.synthesizeStrike(
        ctx,
        filter,
        startSec + s2DelaySec,
        s2Freq,
        s2Gain,
        s2Decay,
        cfg,
        true,
        disconnectChain
      );
    }

    // Fallback cleanup timer only if Web Audio mock omits onended callback firing
    const cleanupMs = Math.max(120, Math.ceil((endSec - ctx.currentTime) * 1000) + 60);
    cleanupTimer = setTimeout(disconnectChain, cleanupMs);
  }

  private synthesizeStrike(
    ctx: AudioContext,
    dest: AudioNode,
    t0: number,
    freq: number,
    peakGain: number,
    decaySec: number,
    cfg: HeartbeatSoundConfig,
    isS2: boolean,
    onEndedCleanup?: () => void
  ): void {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    const oscType: OscillatorType =
      cfg.waveform === 'warm_saw'
        ? 'sawtooth'
        : cfg.waveform === 'triangle'
          ? 'triangle'
          : 'sine';
    osc.type = oscType;

    // Pitch drop envelope for organic chest/drum impact vs pure steady tone for monitor/crystal
    const isPercussive = cfg.waveform === 'organic' || freq < 140;
    if (isPercussive) {
      const startPitch = freq * (isS2 ? 1.55 : 1.85);
      const endPitch = Math.max(30, freq * 0.68);
      osc.frequency.setValueAtTime(startPitch, t0);
      osc.frequency.exponentialRampToValueAtTime(endPitch, t0 + Math.min(0.09, decaySec * 0.65));
    } else {
      osc.frequency.setValueAtTime(freq, t0);
    }

    const attackSec = isPercussive ? 0.018 : 0.025;
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(Math.max(0.001, peakGain), t0 + attackSec);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + attackSec + decaySec);

    osc.connect(env);
    env.connect(dest);
    osc.onended = () => {
      try {
        osc.disconnect();
        env.disconnect();
      } catch {
        // Ignore
      }
      onEndedCleanup?.();
    };
    osc.start(t0);
    osc.stop(t0 + attackSec + decaySec + 0.03);

    // Subtle 2nd harmonic partial for crystal / woodblock / organic fullness
    if (cfg.waveform === 'organic' || cfg.waveform === 'triangle' || cfg.preset === 'crystal') {
      const overtone = ctx.createOscillator();
      const overEnv = ctx.createGain();
      overtone.type = 'sine';
      const ratio = cfg.preset === 'crystal' ? 2.0 : cfg.waveform === 'triangle' ? 2.76 : 1.52;
      overtone.frequency.setValueAtTime(clamp(freq * ratio, 50, 3200), t0);
      const overGain = peakGain * (cfg.preset === 'crystal' ? 0.24 : 0.2);
      const overDecay = Math.max(0.025, decaySec * 0.55);

      overEnv.gain.setValueAtTime(0.0001, t0);
      overEnv.gain.linearRampToValueAtTime(Math.max(0.0005, overGain), t0 + 0.02);
      overEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.02 + overDecay);

      overtone.connect(overEnv);
      overEnv.connect(dest);
      overtone.onended = () => {
        try {
          overtone.disconnect();
          overEnv.disconnect();
        } catch {
          // Ignore
        }
      };
      overtone.start(t0);
      overtone.stop(t0 + 0.02 + overDecay + 0.02);
    }

    // Soft filtered valve-closure noise transient for Organic / Stethoscope realism
    if (cfg.waveform === 'organic') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isS2 ? 155 : 105, t0);
      bp.Q.setValueAtTime(1.2, t0);

      const nEnv = ctx.createGain();
      const nPeak = peakGain * (isS2 ? 0.42 : 0.52);
      const nDur = Math.max(0.045, Math.min(0.065, decaySec * 0.55));
      nEnv.gain.setValueAtTime(0.0001, t0);
      nEnv.gain.linearRampToValueAtTime(Math.max(0.0005, nPeak), t0 + 0.018);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + nDur);

      noise.connect(bp);
      bp.connect(nEnv);
      nEnv.connect(dest);
      noise.onended = () => {
        try {
          noise.disconnect();
          bp.disconnect();
          nEnv.disconnect();
        } catch {
          // Ignore
        }
      };
      noise.start(t0);
      noise.stop(t0 + nDur + 0.015);
    }
  }
}

export const heartbeatAudioEngine = new HeartbeatAudioEngineService();
