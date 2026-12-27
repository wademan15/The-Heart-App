/**
 * Studio-Grade Polyvagal Acoustic Biofeedback Engine & Multi-Bus Mixer
 * for The he'ART App — Alien Mode (All 5 Chambers).
 *
 * Architecture:
 *  - Zero-clipping RMS-normalized colored noise buffers (Brown / Pink / Green / White / Blue / Violet)
 *  - Dedicated Breath Wave bus (38 Hz HPF + dual-pole smooth LPF, completely isolated from compressor pumping)
 *  - Tunable Polyvagal Vagal-Humming Drone bus (80-340 Hz vocal range presets + formant/cello/tanpura/bowl timbres)
 *  - Slow-attack Polyvagal indicator swells (Heart-Breath Sync, Breath Turnarounds, Optional Cardiac Pulse)
 *  - Warm 3.2 s acoustic hall reverb + transparent peak safety limiter (-2.5 dB) & AudioArbiter coordination
 */

import { audioArbiter, createAudioContext } from './audioArbiter.ts';
import { sensoryCueEngine } from './sensoryCueEngine.ts';
import { heartbeatAudioEngine, type HeartbeatPresetId } from './heartbeatAudioEngine.ts';
import type { AlienChamberId } from '../components/alien/alienTypes.ts';
import {
  ALIEN_SCENE_SOUNDS,
  HeartMelody,
  arrivalMusicLevel,
  callingPhrase,
  moteNotes,
  pentatonicRatio,
  type AlienSceneSound,
  type SceneBreath
} from './alienSceneSound.ts';
import {
  FractalMusicComposer,
  ProceduralAmbientLoopEngine,
  applyTemperamentRatio,
  classifyAmbientMood,
  computeBreathPhaseZone,
  computeJazzinessFactor,
  computeSuspensionFactor,
  type AmbientBassLoopId,
  type AmbientMelodyLoopId,
  type AmbientMoodMode,
  type AmbientMusicStyleId,
  type AmbientPadLoopId,
  type AmbientTextureLoopId,
  type BreathPhaseZone,
  type FractalMusicScale,
  type FractalMusicStyle,
  type GoldenChordVoicing,
  type MusicalTemperamentId
} from './fractalMusicEngine.ts';
import {
  ALL_INSTRUMENT_SAMPLE_FILES,
  InstrumentSampleEngine,
  resolveInstrumentAssetUrl,
  selectNearestPitchZone,
  type SampledInstrumentId
} from './instrumentSampleEngine.ts';
import {
  BiofeedbackSampleEngine,
  LIVING_DRONE_MAP,
  LIVING_DRONE_META,
  NATURE_BREATH_MAP,
  NATURE_BREATH_META,
  WILDLIFE_SYNC_MAP,
  WILDLIFE_SYNC_META,
  WILDLIFE_TURNAROUND_MAP,
  WILDLIFE_TURNAROUND_META,
  type AlienLivingDroneTimbre,
  type AlienNatureBreathModel,
  type AlienWildlifeSyncTimbre,
  type AlienWildlifeTurnaroundTimbre,
  type SoundscapeLoadingState
} from './natureSoundscapeEngine.ts';

export type {
  AmbientBassLoopId,
  AmbientMelodyLoopId,
  AmbientMoodMode,
  AmbientMusicStyleId,
  AmbientPadLoopId,
  AmbientTextureLoopId,
  BreathPhaseZone,
  FractalMusicScale,
  FractalMusicStyle,
  GoldenChordVoicing,
  MusicalTemperamentId,
  SampledInstrumentId
};
export {
  ALL_INSTRUMENT_SAMPLE_FILES,
  LIVING_DRONE_META,
  NATURE_BREATH_META,
  ProceduralAmbientLoopEngine,
  WILDLIFE_SYNC_META,
  WILDLIFE_TURNAROUND_META,
  applyTemperamentRatio,
  classifyAmbientMood,
  computeBreathPhaseZone,
  computeJazzinessFactor,
  computeSuspensionFactor,
  resolveInstrumentAssetUrl,
  selectNearestPitchZone
};
export type {
  AlienLivingDroneTimbre,
  AlienNatureBreathModel,
  AlienWildlifeSyncTimbre,
  AlienWildlifeTurnaroundTimbre,
  SoundscapeLoadingState
};

export type AlienAudioMode = 'chimes' | 'air' | 'pulse';

export type AlienNoiseModel =
  | 'brown'
  | 'pink'
  | 'green'
  | 'white'
  | 'blue'
  | 'violet'
  | 'off'
  | AlienNatureBreathModel;
export type AlienVoiceRangeId = 'bass' | 'baritone' | 'tenor' | 'alto' | 'soprano' | 'custom';
export type AlienDroneTimbre =
  | 'off'
  | 'vocal_hum'
  | 'cello_fifth'
  | 'tanpura'
  | 'singing_bowl'
  | 'contrabass_fifth'
  | 'muted_horn_bed'
  | 'bowed_vibe_bed'
  | 'warm_flute_air'
  | AlienLivingDroneTimbre;
export type AlienDroneBehavior = 'coherence_swell' | 'steady';
export type AlienSyncTimbre =
  | 'off'
  | 'cello_swell'
  | 'vocal_ooh'
  | 'tibetan_triad'
  | 'quartz_bloom'
  | 'harp_golden_bloom'
  | 'horn_fifth_swell'
  | 'bowed_vibe_halo'
  | 'hand_chime_triad'
  | AlienWildlifeSyncTimbre;
export type AlienTurnaroundTimbre =
  | 'off'
  | 'prosody_glide'
  | 'tibetan_bowl'
  | 'temple_gong'
  | 'felt_chord'
  | 'breath_swell'
  | 'hand_chime_cue'
  | 'harp_pluck_cue'
  | 'marimba_tap_cue'
  | 'kalimba_drop_cue'
  | 'clarinet_sigh_cue'
  | AlienWildlifeTurnaroundTimbre;
export type AlienHeartbeatTimbre = 'off' | 'stethoscope' | 'sub_pulse' | 'wood_tap' | 'felt_tap';
export type AlienBreathSource = 'guided' | 'match_h10';
export type ReverbSpaceId = 'velvet_hall' | 'stone_chapel' | 'intimate_felt' | 'infinite_canyon';
export type EchoSyncMode = 'free' | 'heart_rr' | 'vascular_ptt' | 'breath_half';
export type BreathAsymmetryMode = 'balanced' | 'soft_exhale' | 'hold_plateau';
export type SessionArcMode = 'steady' | 'settle_5m' | 'deepen_10m' | 'dissolve_20m' | 'sleep_fade';
export type HarmonicGravityMode = 'off' | 'gentle' | 'expressive';
export type LivingToneEqMode = 'off' | 'soft' | 'adaptive';
export type BinauralUnderlayerMode =
  | 'off'
  | 'theta_45'
  | 'bentov_70'
  | 'schumann_783'
  | 'alpha_100'
  | 'coherence_adaptive';
export type ReferencePitchMode = 'c128' | 'a432' | 'a440';
export type SpatialVectorMode = 'off' | 'posture_balance' | 'dyadic_converge';

export type ModMatrixSourceId =
  | 'off'
  | 'coherence'
  | 'mayer_lock'
  | 'alpha_t'
  | 'dist_en'
  | 'pip'
  | 'stillness'
  | 'consonance'
  | 'cardio_resp_lock'
  | 'vagal_air'
  | 'dyadic_plv'
  | 'geomagnetic_kp';

export type ModMatrixTargetId =
  | 'harmonic_bloom'
  | 'tape_echo_send'
  | 'filter_openness'
  | 'shimmer_send'
  | 'stereo_width'
  | 'breath_swell'
  | 'binaural_shift'
  | 'warmth_drive';

export interface ModMatrixSlot {
  source: ModMatrixSourceId;
  target: ModMatrixTargetId;
  depth: number; // -1..+1
}

export interface AlienAudioMixerConfig {
  activePresetId?: string | null;
  lockVoiceKey?: boolean;
  masterVolume: number;       // 0.05..1.0
  reverbMix: number;          // 0.0..1.0
  reverbSpace?: ReverbSpaceId;
  reverbPreDelayMs?: number;  // 0..120
  reverbDecaySec?: number;    // 0.8..10.0
  shimmerSend?: number;       // 0.0..1.0
  tapeEchoFeedback?: number;  // 0.10..0.52
  tapeWowDepth?: number;      // 0.0..1.0
  tapeToneHz?: number;        // 600..2400
  echoSyncMode?: EchoSyncMode;
  rootPitchHz: number;        // 80..340 Hz vocal humming & harmonic anchor
  voiceRange: AlienVoiceRangeId;
  breathSource: AlienBreathSource;
  noiseModel: AlienNoiseModel;
  breathVolume: number;       // 0.0..1.0
  breathBrightness: number;   // 0.0..1.0
  breathDepth: number;        // 0.1..1.0
  breathAsymmetry?: BreathAsymmetryMode;
  exhaleWarmth?: number;      // 0.0..1.0
  breathStereoOrbit?: number; // 0.0..1.0
  stillnessQuietude?: number; // 0.0..1.0
  sessionArc?: SessionArcMode;
  harmonicGravity?: HarmonicGravityMode;
  livingToneEq?: LivingToneEqMode;
  binauralMode?: BinauralUnderlayerMode;
  binauralDepth?: number;     // 0.0..1.0
  temperament?: MusicalTemperamentId;
  referencePitch?: ReferencePitchMode;
  rsaPulseCoupling?: boolean;
  spatialVectorMode?: SpatialVectorMode;
  modMatrix?: readonly [ModMatrixSlot, ModMatrixSlot, ModMatrixSlot];
  droneTimbre: AlienDroneTimbre;
  droneBehavior: AlienDroneBehavior;
  droneVolume: number;        // 0.0..1.0
  syncTimbre: AlienSyncTimbre;
  syncVolume: number;         // 0.0..1.0
  turnaroundTimbre: AlienTurnaroundTimbre;
  turnaroundVolume: number;   // 0.0..1.0
  heartbeatTimbre: AlienHeartbeatTimbre;
  heartbeatVolume: number;    // 0.0..1.0
  heartMelody?: boolean;      // each beat plays one soft note, pitched by the heart rate
  sceneBreath?: boolean;      // the open scene's own breath sound, in step with the breath pacer
  goldenChord: GoldenChordVoicing;
  goldenBloom: number;        // 0.0..1.0 (unfolds stacked 5th / add9 / phi extensions)
  musicScale: FractalMusicScale;
  musicStyle: FractalMusicStyle;
  ambientMusicEnabled: boolean;
  ambientMusicVolume: number; // 0.0..1.0
  ambientMusicStyle: AmbientMusicStyleId;
  ambientPadLoop: AmbientPadLoopId;
  ambientBassLoop: AmbientBassLoopId;
  ambientMelodyLoop: AmbientMelodyLoopId;
  ambientTextureLoop: AmbientTextureLoopId;
}

export interface AlienAudioActivitySnapshot {
  running: boolean;
  breathLevel: number;
  coherenceLevel: number;
  lastTurnaroundAtMs: number;
  lastTurnaroundCrest: boolean;
  lastSyncAtMs: number;
  lastHeartbeatAtMs: number;
  ambientMood: AmbientMoodMode;
  ambientChordName: string;
  lastMusicStepAtMs: number;
}

/**
 * Wildlife turnaround pacing: plays calmly once per full breath cycle (exhale turnaround, >= 9.0 s apart)
 * during live breathing so a 10-minute session feels tranquil rather than busy. Manual Test always fires.
 */
export function shouldFireWildlifeTurnaround(
  isCrest: boolean,
  nowSec: number,
  lastFiredSec: number,
  manual: boolean
): boolean {
  if (manual) return true;
  if (isCrest) return false;
  return nowSec - lastFiredSec >= 9.0;
}

/**
 * Prevents live wildlife Sync Chimes and Breath Turnarounds from talking over one another.
 */
export function hasRecentWildlifeCollision(
  nowSec: number,
  otherSlotLastSec: number,
  manual: boolean,
  minGapSec = 3.2
): boolean {
  if (manual) return false;
  return otherSlotLastSec > 0 && nowSec - otherSlotLastSec < minGapSec;
}

const TAU = Math.PI * 2;

const normalizePhaseRad = (rad: number): number => {
  const wrapped = rad % TAU;
  return wrapped < 0 ? wrapped + TAU : wrapped;
};

/**
 * Maps Breath Pacer phase labels and [0..1] progress onto the same [0, 2*PI) phase circle
 * used by the Horizon Harp breath wave (0 = empty/nadir, PI = full/crest).
 */
export function computePacerBreathPhaseRad(
  phaseLabel: string,
  progress: number,
  orbScale?: number
): number | null {
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const label = (phaseLabel || '').toLowerCase();
  if (label.startsWith('inhale') || label === 'charge_in' || label === 'recovery_in') {
    return normalizePhaseRad(p * Math.PI);
  }
  if (label.startsWith('exhale') || label === 'charge_out') {
    return normalizePhaseRad(Math.PI + p * Math.PI);
  }
  if (label.includes('hold') || label === 'retention') {
    if (label.includes('full') || label.includes('in') || label === 'recovery_hold') return Math.PI;
    if (label.includes('empty') || label.includes('out') || label === 'retention') return 0;
    if (typeof orbScale === 'number' && Number.isFinite(orbScale)) {
      return orbScale >= 0.64 ? Math.PI : 0;
    }
    return null;
  }
  return null;
}

/**
 * Detects an exact breath turnaround crossing on the continuous [0, 2*PI) breath circle:
 *  - 'crest' (peak inhale) strictly when crossing PI from below
 *  - 'nadir' (empty exhale) strictly when wrapping across 2*PI -> 0
 * Never triggers mid-inhale, mid-exhale, or while stationary inside a breath hold.
 */
export function detectBreathPhaseTurnaround(
  prevRad: number,
  currRad: number
): 'crest' | 'nadir' | null {
  if (!Number.isFinite(prevRad) || !Number.isFinite(currRad)) return null;
  const p = normalizePhaseRad(prevRad);
  const c = normalizePhaseRad(currRad);
  if (p >= Math.PI * 0.5 && p < Math.PI && c >= Math.PI && c < Math.PI * 1.6) {
    return 'crest';
  }
  if (p > Math.PI * 1.5 && c < Math.PI * 0.5) {
    return 'nadir';
  }
  return null;
}

/**
 * Ensures Musical Tuning's Test button always previews an actual musical chord even when
 * Sync Chime is set to Off or a wildlife recording.
 */
export function resolveMusicalPreviewTimbre(
  syncTimbre: AlienSyncTimbre
): Exclude<AlienSyncTimbre, 'off' | AlienWildlifeSyncTimbre> {
  if (
    syncTimbre === 'cello_swell' ||
    syncTimbre === 'vocal_ooh' ||
    syncTimbre === 'tibetan_triad' ||
    syncTimbre === 'quartz_bloom' ||
    syncTimbre === 'harp_golden_bloom' ||
    syncTimbre === 'horn_fifth_swell' ||
    syncTimbre === 'bowed_vibe_halo' ||
    syncTimbre === 'hand_chime_triad'
  ) {
    return syncTimbre;
  }
  return 'cello_swell';
}

export const EMPTY_MOD_MATRIX: readonly [ModMatrixSlot, ModMatrixSlot, ModMatrixSlot] = [
  { source: 'off', target: 'harmonic_bloom', depth: 0 },
  { source: 'off', target: 'tape_echo_send', depth: 0 },
  { source: 'off', target: 'filter_openness', depth: 0 }
];

export const EMPTY_MOD_OFFSETS: Record<ModMatrixTargetId, number> = {
  harmonic_bloom: 0,
  tape_echo_send: 0,
  filter_openness: 0,
  shimmer_send: 0,
  stereo_width: 0,
  breath_swell: 0,
  binaural_shift: 0,
  warmth_drive: 0
};

export const BUTTERWORTH_Q_DB = -3.0103;
export const DAMPED_LOOP_Q_DB = -3.5;

/**
 * Evaluates Web Audio API BiquadFilterNode 'lowpass' magnitude response at freqHz,
 * accounting for Web Audio's specification that lowpass/highpass Q is supplied in dB.
 */
export function computeWebAudioLowpassMagSq(
  freqHz: number,
  cutoffHz: number,
  qDb: number,
  sampleRate = 48000
): number {
  const f = Math.max(1e-3, Math.min(sampleRate * 0.499, freqHz));
  const fc = Math.max(1, Math.min(sampleRate * 0.49, cutoffHz));
  const w0 = (2 * Math.PI * fc) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const qLin = Math.pow(10, qDb / 20);
  const alpha = sinW0 / (2 * Math.max(1e-6, qLin));

  const a0 = 1 + alpha;
  const b0 = ((1 - cosW0) * 0.5) / a0;
  const b1 = (1 - cosW0) / a0;
  const b2 = b0;
  const a1 = (-2 * cosW0) / a0;
  const a2 = (1 - alpha) / a0;

  const w = (2 * Math.PI * f) / sampleRate;
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w);
  const sin2 = Math.sin(2 * w);

  const numRe = b0 + b1 * cos1 + b2 * cos2;
  const numIm = -(b1 * sin1 + b2 * sin2);
  const denRe = 1 + a1 * cos1 + a2 * cos2;
  const denIm = -(a1 * sin1 + a2 * sin2);
  const denMagSq = Math.max(1e-18, denRe * denRe + denIm * denIm);
  return (numRe * numRe + numIm * numIm) / denMagSq;
}

/**
 * Six mutually coprime delay times (47.3..103.9 ms, mean 74.83 ms) for decoupled 1x1
 * Moorer parallel damped combs. Decoupled 1x1 self-loops avoid Chromium Blink's DFS
 * 128-sample cycle-breaking phase shift across off-diagonal FDN edges.
 */
export const MOORER_COMB_DELAYS_SEC = [0.0473, 0.0587, 0.0683, 0.0797, 0.0911, 0.1039] as const;

/**
 * Computes unconditional-stability comb feedback gain for a user decay setting (0.8..12.0 s).
 * Maps onto a uniform 0.8..4.5 s late-comb RT60 atop the early-room ConvolverNode IR and caps
 * linear feedback <= 0.90 so every decoupled loop decays monotonically to zero.
 */
export function computeHadamardFdnFeedback(targetRt60Sec: number, delaySec = 0.07483): number {
  const userRt60 = Number.isFinite(targetRt60Sec) ? Math.max(0.8, Math.min(12.0, targetRt60Sec)) : 5.6;
  const effRt60 = 0.8 + (Math.min(10.0, userRt60) - 0.8) * (3.7 / 9.2);
  const g = Math.pow(10, (-3 * delaySec) / effRt60);
  return Math.max(0.12, Math.min(0.90, g));
}

const CARDIAC_BLIND_BLOCKED_SOURCES = new Set<ModMatrixSourceId>([
  'coherence',
  'mayer_lock',
  'alpha_t',
  'dist_en',
  'pip',
  'consonance',
  'cardio_resp_lock',
  'vagal_air',
  'dyadic_plv'
]);

/**
 * Evaluates the 3-slot Biometric Modulation Matrix with strict [-0.55, +0.45] headroom clamping,
 * blind-trial cardiac isolation, and silent SQI freeze when signal quality drops below 0.45.
 */
export function computeClampedModMatrixOffsets(
  slots: readonly ModMatrixSlot[],
  sourceValues: Partial<Record<ModMatrixSourceId, number>>,
  blindLocked: boolean,
  sqiGate: number,
  prevOffsets: Record<ModMatrixTargetId, number> = EMPTY_MOD_OFFSETS
): Record<ModMatrixTargetId, number> {
  const activeUnblockedTargets = new Set<ModMatrixTargetId>();
  for (let i = 0; i < Math.min(3, slots.length); i++) {
    const slot = slots[i];
    if (!slot || slot.source === 'off' || !Number.isFinite(slot.depth) || Math.abs(slot.depth) < 0.005) continue;
    if (
      blindLocked &&
      (CARDIAC_BLIND_BLOCKED_SOURCES.has(slot.source) || slot.target === 'binaural_shift')
    ) {
      continue;
    }
    activeUnblockedTargets.add(slot.target);
  }

  if (!Number.isFinite(sqiGate) || sqiGate < 0.45) {
    const frozen: Record<ModMatrixTargetId, number> = { ...EMPTY_MOD_OFFSETS };
    activeUnblockedTargets.forEach((target) => {
      const prevVal = prevOffsets[target] ?? 0;
      frozen[target] = Number.isFinite(prevVal) ? prevVal : 0;
    });
    return frozen;
  }

  const out: Record<ModMatrixTargetId, number> = { ...EMPTY_MOD_OFFSETS };
  for (let i = 0; i < Math.min(3, slots.length); i++) {
    const slot = slots[i];
    if (!slot || slot.source === 'off' || !Number.isFinite(slot.depth) || Math.abs(slot.depth) < 0.005) continue;
    if (
      blindLocked &&
      (CARDIAC_BLIND_BLOCKED_SOURCES.has(slot.source) || slot.target === 'binaural_shift')
    ) {
      continue;
    }
    const raw = sourceValues[slot.source];
    const norm = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw as number)) : 0.5;
    // Center around 0.5 so neutral baselines produce 0 offset
    const centered = (norm - 0.5) * 1.4;
    out[slot.target] += slot.depth * centered;
  }
  (Object.keys(out) as ModMatrixTargetId[]).forEach((k) => {
    const val = out[k];
    out[k] = Number.isFinite(val) ? Math.max(-0.55, Math.min(0.45, val)) : 0;
  });
  return out;
}

export interface AlienNoiseProfileMeta {
  id: AlienNoiseModel;
  label: string;
  shortLabel: string;
  vibe: string;
  minCutoffHz: number;
  maxCutoffHz: number;
  gainTrim: number;
}

export const ALIEN_NOISE_PROFILES: AlienNoiseProfileMeta[] = [
  {
    id: 'brown',
    label: 'Brown Noise',
    shortLabel: 'Brown',
    vibe: 'Deep warm ocean tide',
    minCutoffHz: 110,
    maxCutoffHz: 1080,
    gainTrim: 1.08
  },
  {
    id: 'pink',
    label: 'Pink Noise',
    shortLabel: 'Pink',
    vibe: 'Warm natural rain',
    minCutoffHz: 150,
    maxCutoffHz: 1420,
    gainTrim: 0.94
  },
  {
    id: 'green',
    label: 'Green Noise',
    shortLabel: 'Green',
    vibe: 'Forest wind & surf',
    minCutoffHz: 185,
    maxCutoffHz: 1480,
    gainTrim: 1.00
  },
  {
    id: 'white',
    label: 'White Noise',
    shortLabel: 'White',
    vibe: 'Open airy surf mist',
    minCutoffHz: 210,
    maxCutoffHz: 1800,
    gainTrim: 0.72
  },
  {
    id: 'blue',
    label: 'Blue Noise',
    shortLabel: 'Blue',
    vibe: 'Soft shoreline shimmer',
    minCutoffHz: 250,
    maxCutoffHz: 2050,
    gainTrim: 0.62
  },
  {
    id: 'violet',
    label: 'Violet Noise',
    shortLabel: 'Violet',
    vibe: 'Silky high mist',
    minCutoffHz: 290,
    maxCutoffHz: 2300,
    gainTrim: 0.54
  },
  {
    id: 'off',
    label: 'Off',
    shortLabel: 'Off',
    vibe: 'Silence breath wave',
    minCutoffHz: 180,
    maxCutoffHz: 1000,
    gainTrim: 0
  },
  ...NATURE_BREATH_META.map((n) => ({
    id: n.id as AlienNoiseModel,
    label: n.label,
    shortLabel: n.label,
    vibe: n.vibe,
    minCutoffHz: n.minCutoffHz ?? 440,
    maxCutoffHz: n.maxCutoffHz ?? 8400,
    gainTrim: n.gainTrim
  }))
];

export const ALIEN_NOISE_PROFILE_MAP: Record<AlienNoiseModel, AlienNoiseProfileMeta> =
  ALIEN_NOISE_PROFILES.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<AlienNoiseModel, AlienNoiseProfileMeta>
  );

export interface MusicalRootKey {
  id: string;
  note: string;
  pitchHz: number;
  ratioLabel: string;
  voicePreset?: Exclude<AlienVoiceRangeId, 'custom'>;
}

// Unified pure Just-Intonation tonic ladder (scientific C3 = 128 Hz / C4 = 256 Hz lattice)
// Guaranteeing every humming frequency stands in exact harmonic relation to the entire instrument.
export const MUSICAL_ROOT_LADDER: readonly MusicalRootKey[] = [
  { id: 'G2', note: 'G2', pitchHz: 96, ratioLabel: '3:4', voicePreset: 'bass' },
  { id: 'A2', note: 'A2', pitchHz: 106.67, ratioLabel: '5:6' },
  { id: 'Bb2', note: 'Bb2', pitchHz: 115.2, ratioLabel: '9:10' },
  { id: 'B2', note: 'B2', pitchHz: 120, ratioLabel: '15:16' },
  { id: 'C3', note: 'C3', pitchHz: 128, ratioLabel: '1:1', voicePreset: 'baritone' },
  { id: 'D3', note: 'D3', pitchHz: 144, ratioLabel: '9:8', voicePreset: 'tenor' },
  { id: 'Eb3', note: 'Eb3', pitchHz: 153.6, ratioLabel: '6:5' },
  { id: 'E3', note: 'E3', pitchHz: 160, ratioLabel: '5:4' },
  { id: 'F3', note: 'F3', pitchHz: 170.67, ratioLabel: '4:3' },
  { id: 'G3', note: 'G3', pitchHz: 192, ratioLabel: '3:2', voicePreset: 'alto' },
  { id: 'A3', note: 'A3', pitchHz: 213.33, ratioLabel: '5:3' },
  { id: 'Bb3', note: 'Bb3', pitchHz: 230.4, ratioLabel: '9:5' },
  { id: 'B3', note: 'B3', pitchHz: 240, ratioLabel: '15:8' },
  { id: 'C4', note: 'C4', pitchHz: 256, ratioLabel: '2:1', voicePreset: 'soprano' },
  { id: 'D4', note: 'D4', pitchHz: 288, ratioLabel: '9:4' },
  { id: 'E4', note: 'E4', pitchHz: 320, ratioLabel: '5:2' }
];

export const VOICE_RANGE_PRESETS: {
  id: Exclude<AlienVoiceRangeId, 'custom'>;
  label: string;
  pitchHz: number;
  note: string;
}[] = [
  { id: 'bass', label: 'Bass', pitchHz: 96, note: 'G2' },
  { id: 'baritone', label: 'Baritone', pitchHz: 128, note: 'C3' },
  { id: 'tenor', label: 'Tenor', pitchHz: 144, note: 'D3' },
  { id: 'alto', label: 'Alto', pitchHz: 192, note: 'G3' },
  { id: 'soprano', label: 'Soprano', pitchHz: 256, note: 'C4' }
];

export const DEFAULT_ALIEN_AUDIO_MIXER_CONFIG: AlienAudioMixerConfig = {
  activePresetId: 'velvet_muse',
  lockVoiceKey: false,
  masterVolume: 0.78,
  reverbMix: 0.64,
  reverbSpace: 'velvet_hall',
  reverbPreDelayMs: 22,
  reverbDecaySec: 5.6,
  shimmerSend: 0.0,
  tapeEchoFeedback: 0.30,
  tapeWowDepth: 0.25,
  tapeToneHz: 1180,
  echoSyncMode: 'free',
  rootPitchHz: 128,
  voiceRange: 'baritone',
  breathSource: 'guided',
  noiseModel: 'brown',
  breathVolume: 0.34,
  breathBrightness: 0.38,
  breathDepth: 0.80,
  breathAsymmetry: 'balanced',
  exhaleWarmth: 0.20,
  breathStereoOrbit: 0.0,
  stillnessQuietude: 0.25,
  sessionArc: 'steady',
  harmonicGravity: 'gentle',
  livingToneEq: 'soft',
  binauralMode: 'off',
  binauralDepth: 0.35,
  temperament: 'just',
  referencePitch: 'c128',
  rsaPulseCoupling: false,
  spatialVectorMode: 'off',
  modMatrix: EMPTY_MOD_MATRIX,
  droneTimbre: 'off',
  droneBehavior: 'coherence_swell',
  droneVolume: 0.46,
  syncTimbre: 'cello_swell',
  syncVolume: 0.42,
  turnaroundTimbre: 'breath_swell',
  turnaroundVolume: 0.30,
  heartbeatTimbre: 'off',
  heartbeatVolume: 0.52,
  heartMelody: true,
  sceneBreath: false,
  goldenChord: 'golden_69',
  goldenBloom: 0.68,
  musicScale: 'lydian',
  musicStyle: 'fractal',
  ambientMusicEnabled: true,
  ambientMusicVolume: 0.76,
  ambientMusicStyle: 'velvet_drift',
  ambientPadLoop: 'chamber_strings',
  ambientBassLoop: 'bowed_cello',
  ambientMelodyLoop: 'upright_piano',
  ambientTextureLoop: 'tape_echo'
};

/** Root, fifth, octave, tenth, twelfth: a full major chord, open at the bottom. */
const ARRIVAL_CHORD = [1, 1.5, 2, 2.5, 3] as const;
/** In a scene the synthesized basses are a gentle bed under the voice band, not a rumble. */
const SCENE_BASS_LEVEL: Partial<Record<AmbientBassLoopId, number>> = { warm_pedal: 0.3, fifth_drift: 0.4, breath_pulse: 0.45, bowed_contrabass: 0.7 };
const HEART_NOTE_GAIN = 0.075;
const SOFT_ATTACK_VOICES = new Set<SampledInstrumentId>([
  'chamber_strings', 'bowed_cello', 'bowed_glass', 'bowed_vibraphone', 'warm_flute', 'warm_clarinet', 'muted_horn', 'bowed_contrabass'
]);

export interface AlienAudioTelemetry {
  chamber: AlienChamberId;
  bpm: number;
  breathVal: number; // 0..1
  breathPhaseRad?: number; // 0..2*PI phase angle synchronized with visual breath wave
  coherence: number; // 0..1
  mayerLock: number; // 0..1
  alphaT: number; // ~0.5..1.5
  distEn: number; // 0..1
  pip: number; // 0..100
  stillness: number; // 0..1
  consonance: number; // 0..1
  harmonicRatio: number; // ~0.8..2.0
  dyadicPlv: number; // 0..1
  neuroCap: number; // 0..1
  pacerActive: boolean;
  // Extended physiological bridge fields
  cardioRespPhaseLock?: number; // 0..1
  vagalAirRatio?: number; // 0..1
  rrIntervalMs?: number; // 400..1500
  vascularPttMs?: number; // 120..380
  postureTiltBias?: number; // -1..+1
  geomagneticKpNorm?: number; // 0..1
  signalQualityGate?: number; // 0..1
  /** How close this scene's own goal is, 0..1. With a scene set, the music opens with it. */
  sceneGoal?: number;
}

const CHANNEL_ID = 'alien_meditative_synth';
const MIXER_STORAGE_KEY = 'heart_alien_audio_mixer_v1';

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export function foldHzToRange(hz: number, minHz: number, maxHz: number): number {
  if (!Number.isFinite(hz) || hz <= 0) return minHz;
  let f = hz;
  while (f > maxHz && f * 0.5 >= minHz) {
    f *= 0.5;
  }
  while (f < minHz && f * 2.0 <= maxHz) {
    f *= 2.0;
  }
  return clamp(f, minHz, maxHz);
}

export function getMusicalRootIndex(hz: number): number {
  const safeHz = Number.isFinite(hz) ? hz : 128;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < MUSICAL_ROOT_LADDER.length; i++) {
    const d = Math.abs(Math.log2(Math.max(20, safeHz) / MUSICAL_ROOT_LADDER[i].pitchHz));
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function snapToMusicalRoot(hz: number): MusicalRootKey {
  return MUSICAL_ROOT_LADDER[getMusicalRootIndex(hz)];
}

export function detectVoiceRangePreset(hz: number): AlienVoiceRangeId {
  const snapped = snapToMusicalRoot(hz);
  return snapped.voicePreset ?? 'custom';
}

export function formatPitchNoteLabel(hz: number): string {
  const key = snapToMusicalRoot(hz);
  return `${key.note} · ${Math.round(key.pitchHz)} Hz · ${key.ratioLabel}`;
}

export function clampAlienAudioMixerConfig(
  base: AlienAudioMixerConfig,
  partial: Partial<AlienAudioMixerConfig>
): AlienAudioMixerConfig {
  const validNoise: AlienNoiseModel[] = [
    'brown',
    'pink',
    'green',
    'white',
    'blue',
    'violet',
    'off',
    ...NATURE_BREATH_META.map((n) => n.id)
  ];
  const validDrone: AlienDroneTimbre[] = [
    'off',
    'vocal_hum',
    'cello_fifth',
    'tanpura',
    'singing_bowl',
    'contrabass_fifth',
    'muted_horn_bed',
    'bowed_vibe_bed',
    'warm_flute_air',
    ...LIVING_DRONE_META.map((d) => d.id)
  ];
  const validBehavior: AlienDroneBehavior[] = ['coherence_swell', 'steady'];
  const validSync: AlienSyncTimbre[] = [
    'off',
    'cello_swell',
    'vocal_ooh',
    'tibetan_triad',
    'quartz_bloom',
    'harp_golden_bloom',
    'horn_fifth_swell',
    'bowed_vibe_halo',
    'hand_chime_triad',
    ...WILDLIFE_SYNC_META.map((s) => s.id)
  ];
  const validTurn: AlienTurnaroundTimbre[] = [
    'off',
    'prosody_glide',
    'tibetan_bowl',
    'temple_gong',
    'felt_chord',
    'breath_swell',
    'hand_chime_cue',
    'harp_pluck_cue',
    'marimba_tap_cue',
    'kalimba_drop_cue',
    'clarinet_sigh_cue',
    ...WILDLIFE_TURNAROUND_META.map((t) => t.id)
  ];
  const validHb: AlienHeartbeatTimbre[] = ['off', 'stethoscope', 'sub_pulse', 'wood_tap', 'felt_tap'];
  const validGolden: GoldenChordVoicing[] = ['open_fifth', 'golden_69', 'lydian_alien', 'chapel_81'];
  const validScale: FractalMusicScale[] = ['lydian', 'pentatonic', 'dorian', 'overtone'];
  const validStyle: FractalMusicStyle[] = ['fractal', 'minimal'];
  const validAmbientStyles: AmbientMusicStyleId[] = [
    'velvet_drift',
    'chamber_nocturne',
    'cinematic_strings',
    'dreamy_arpeggio',
    'deep_sanctuary'
  ];
  const validPadLoops: AmbientPadLoopId[] = [
    'chamber_strings',
    'upright_piano_chords',
    'bowed_glass',
    'muted_horn_choir',
    'bowed_vibe_pad',
    'clarinet_choir',
    'velvet_pad',
    'tape_strings',
    'rhodes_cloud',
    'off'
  ];
  const validBassLoops: AmbientBassLoopId[] = [
    'bowed_cello',
    'bowed_contrabass',
    'muted_horn_pedal',
    'breath_pulse',
    'warm_pedal',
    'fifth_drift',
    'off'
  ];
  const validMelodyLoops: AmbientMelodyLoopId[] = [
    'upright_piano',
    'concert_harp',
    'bowed_cello_melody',
    'concert_marimba',
    'concert_vibraphone',
    'bowed_vibraphone_lead',
    'warm_flute',
    'warm_clarinet',
    'dan_tranh',
    'kalimba',
    'hand_chimes',
    'swell_guitar',
    'felt_piano',
    'glass_harmonics',
    'vibraphone',
    'off'
  ];
  const validTextureLoops: AmbientTextureLoopId[] = ['tape_echo', 'shimmer_wash', 'warm_air', 'off'];
  const validReverbSpaces: ReverbSpaceId[] = [
    'velvet_hall',
    'stone_chapel',
    'intimate_felt',
    'infinite_canyon'
  ];
  const validEchoSync: EchoSyncMode[] = ['free', 'heart_rr', 'vascular_ptt', 'breath_half'];
  const validBreathAsym: BreathAsymmetryMode[] = ['balanced', 'soft_exhale', 'hold_plateau'];
  const validSessionArc: SessionArcMode[] = [
    'steady',
    'settle_5m',
    'deepen_10m',
    'dissolve_20m',
    'sleep_fade'
  ];
  const validHarmonicGravity: HarmonicGravityMode[] = ['off', 'gentle', 'expressive'];
  const validLivingEq: LivingToneEqMode[] = ['off', 'soft', 'adaptive'];
  const validBinauralModes: BinauralUnderlayerMode[] = [
    'off',
    'theta_45',
    'bentov_70',
    'schumann_783',
    'alpha_100',
    'coherence_adaptive'
  ];
  const validTemperaments: MusicalTemperamentId[] = ['just', 'chapel_81', 'pythagorean', 'equal'];
  const validRefPitches: ReferencePitchMode[] = ['c128', 'a432', 'a440'];
  const validSpatialModes: SpatialVectorMode[] = ['off', 'posture_balance', 'dyadic_converge'];
  const validModSources: ModMatrixSourceId[] = [
    'off',
    'coherence',
    'mayer_lock',
    'alpha_t',
    'dist_en',
    'pip',
    'stillness',
    'consonance',
    'cardio_resp_lock',
    'vagal_air',
    'dyadic_plv',
    'geomagnetic_kp'
  ];
  const validModTargets: ModMatrixTargetId[] = [
    'harmonic_bloom',
    'tape_echo_send',
    'filter_openness',
    'shimmer_send',
    'stereo_width',
    'breath_swell',
    'binaural_shift',
    'warmth_drive'
  ];

  const rawPad = partial.ambientPadLoop as string | undefined;
  const migratedPad: AmbientPadLoopId | undefined =
    rawPad === 'warm_pad'
      ? 'velvet_pad'
      : validPadLoops.includes(rawPad as AmbientPadLoopId)
        ? (rawPad as AmbientPadLoopId)
        : undefined;

  const rawBass = partial.ambientBassLoop as string | undefined;
  const migratedBass: AmbientBassLoopId | undefined =
    rawBass === 'sub_pulse'
      ? 'breath_pulse'
      : rawBass === 'moving_bass'
        ? 'warm_pedal'
        : rawBass === 'upright_jazz'
          ? 'fifth_drift'
          : validBassLoops.includes(rawBass as AmbientBassLoopId)
            ? (rawBass as AmbientBassLoopId)
            : undefined;

  const rawMelody = partial.ambientMelodyLoop as string | undefined;
  const migratedMelody: AmbientMelodyLoopId | undefined =
    rawMelody === 'electric_piano'
      ? 'felt_piano'
      : rawMelody === 'harp_arp' || rawMelody === 'glass_marimba'
        ? 'glass_harmonics'
        : validMelodyLoops.includes(rawMelody as AmbientMelodyLoopId)
          ? (rawMelody as AmbientMelodyLoopId)
          : undefined;

  const rawTexture = partial.ambientTextureLoop as string | undefined;
  const migratedTexture: AmbientTextureLoopId | undefined =
    rawTexture === 'cosmic_echo'
      ? 'tape_echo'
      : rawTexture === 'vinyl_brush'
        ? 'warm_air'
        : validTextureLoops.includes(rawTexture as AmbientTextureLoopId)
          ? (rawTexture as AmbientTextureLoopId)
          : undefined;

  const rawGolden = partial.goldenChord as string | undefined;
  const migratedGolden: GoldenChordVoicing | undefined =
    rawGolden === 'golden_add9'
      ? 'golden_69'
      : rawGolden === 'phi_halo'
        ? 'chapel_81'
        : validGolden.includes(rawGolden as GoldenChordVoicing)
          ? (rawGolden as GoldenChordVoicing)
          : undefined;

  const explicitPreset =
    partial.voiceRange && partial.voiceRange !== 'custom'
      ? VOICE_RANGE_PRESETS.find((p) => p.id === partial.voiceRange)
      : undefined;
  const rawTargetHz =
    partial.rootPitchHz !== undefined
      ? partial.rootPitchHz
      : explicitPreset
        ? explicitPreset.pitchHz
        : base.rootPitchHz;
  const snappedKey = snapToMusicalRoot(rawTargetHz);
  const nextRoot = snappedKey.pitchHz;
  const voiceRange = detectVoiceRangePreset(nextRoot);

  const clampModMatrix = (
    raw?: readonly ModMatrixSlot[],
    fallback: readonly [ModMatrixSlot, ModMatrixSlot, ModMatrixSlot] = EMPTY_MOD_MATRIX
  ): readonly [ModMatrixSlot, ModMatrixSlot, ModMatrixSlot] => {
    const srcArr = Array.isArray(raw) ? raw : fallback;
    const normSlot = (idx: number): ModMatrixSlot => {
      const s = srcArr[idx];
      const fb = fallback[idx] ?? { source: 'off', target: 'harmonic_bloom', depth: 0 };
      if (!s || typeof s !== 'object') return { ...fb };
      return {
        source: validModSources.includes(s.source) ? s.source : fb.source,
        target: validModTargets.includes(s.target) ? s.target : fb.target,
        depth: clamp(s.depth ?? fb.depth, -1, 1)
      };
    };
    return [normSlot(0), normSlot(1), normSlot(2)];
  };

  return {
    activePresetId:
      partial.activePresetId === null
        ? null
        : typeof partial.activePresetId === 'string'
          ? partial.activePresetId.slice(0, 64)
          : (base.activePresetId ?? null),
    lockVoiceKey:
      typeof partial.lockVoiceKey === 'boolean' ? partial.lockVoiceKey : (base.lockVoiceKey ?? false),
    masterVolume: clamp(partial.masterVolume ?? base.masterVolume, 0.05, 1.0),
    reverbMix: clamp(partial.reverbMix ?? base.reverbMix, 0.0, 1.0),
    reverbSpace:
      partial.reverbSpace && validReverbSpaces.includes(partial.reverbSpace)
        ? partial.reverbSpace
        : (base.reverbSpace ?? 'velvet_hall'),
    reverbPreDelayMs: clamp(partial.reverbPreDelayMs ?? base.reverbPreDelayMs ?? 22, 0, 120),
    reverbDecaySec: clamp(partial.reverbDecaySec ?? base.reverbDecaySec ?? 5.6, 0.8, 10.0),
    shimmerSend: clamp(partial.shimmerSend ?? base.shimmerSend ?? 0, 0, 1),
    tapeEchoFeedback: clamp(partial.tapeEchoFeedback ?? base.tapeEchoFeedback ?? 0.3, 0.1, 0.52),
    tapeWowDepth: clamp(partial.tapeWowDepth ?? base.tapeWowDepth ?? 0.25, 0, 1),
    tapeToneHz: clamp(partial.tapeToneHz ?? base.tapeToneHz ?? 1180, 600, 2400),
    echoSyncMode:
      partial.echoSyncMode && validEchoSync.includes(partial.echoSyncMode)
        ? partial.echoSyncMode
        : (base.echoSyncMode ?? 'free'),
    rootPitchHz: nextRoot,
    voiceRange,
    breathSource:
      partial.breathSource === 'match_h10' || partial.breathSource === 'guided'
        ? partial.breathSource
        : base.breathSource ?? 'guided',
    noiseModel:
      partial.noiseModel && validNoise.includes(partial.noiseModel) ? partial.noiseModel : base.noiseModel,
    breathVolume: clamp(partial.breathVolume ?? base.breathVolume, 0.0, 1.0),
    breathBrightness: clamp(partial.breathBrightness ?? base.breathBrightness, 0.0, 1.0),
    breathDepth: clamp(partial.breathDepth ?? base.breathDepth, 0.1, 1.0),
    breathAsymmetry:
      partial.breathAsymmetry && validBreathAsym.includes(partial.breathAsymmetry)
        ? partial.breathAsymmetry
        : (base.breathAsymmetry ?? 'balanced'),
    exhaleWarmth: clamp(partial.exhaleWarmth ?? base.exhaleWarmth ?? 0.2, 0, 1),
    breathStereoOrbit: clamp(partial.breathStereoOrbit ?? base.breathStereoOrbit ?? 0, 0, 1),
    stillnessQuietude: clamp(partial.stillnessQuietude ?? base.stillnessQuietude ?? 0.25, 0, 1),
    sessionArc:
      partial.sessionArc && validSessionArc.includes(partial.sessionArc)
        ? partial.sessionArc
        : (base.sessionArc ?? 'steady'),
    harmonicGravity:
      partial.harmonicGravity && validHarmonicGravity.includes(partial.harmonicGravity)
        ? partial.harmonicGravity
        : (base.harmonicGravity ?? 'gentle'),
    livingToneEq:
      partial.livingToneEq && validLivingEq.includes(partial.livingToneEq)
        ? partial.livingToneEq
        : (base.livingToneEq ?? 'soft'),
    binauralMode:
      partial.binauralMode && validBinauralModes.includes(partial.binauralMode)
        ? partial.binauralMode
        : (base.binauralMode ?? 'off'),
    binauralDepth: clamp(partial.binauralDepth ?? base.binauralDepth ?? 0.35, 0, 1),
    temperament:
      partial.temperament && validTemperaments.includes(partial.temperament)
        ? partial.temperament
        : (base.temperament ?? 'just'),
    referencePitch:
      partial.referencePitch && validRefPitches.includes(partial.referencePitch)
        ? partial.referencePitch
        : (base.referencePitch ?? 'c128'),
    rsaPulseCoupling:
      typeof partial.rsaPulseCoupling === 'boolean'
        ? partial.rsaPulseCoupling
        : (base.rsaPulseCoupling ?? false),
    spatialVectorMode:
      partial.spatialVectorMode && validSpatialModes.includes(partial.spatialVectorMode)
        ? partial.spatialVectorMode
        : (base.spatialVectorMode ?? 'off'),
    modMatrix: clampModMatrix(partial.modMatrix, base.modMatrix ?? EMPTY_MOD_MATRIX),
    droneTimbre:
      partial.droneTimbre && validDrone.includes(partial.droneTimbre) ? partial.droneTimbre : base.droneTimbre,
    droneBehavior:
      partial.droneBehavior && validBehavior.includes(partial.droneBehavior)
        ? partial.droneBehavior
        : base.droneBehavior,
    droneVolume: clamp(partial.droneVolume ?? base.droneVolume, 0.0, 1.0),
    syncTimbre:
      partial.syncTimbre && validSync.includes(partial.syncTimbre) ? partial.syncTimbre : base.syncTimbre,
    syncVolume: clamp(partial.syncVolume ?? base.syncVolume, 0.0, 1.0),
    turnaroundTimbre:
      partial.turnaroundTimbre && validTurn.includes(partial.turnaroundTimbre)
        ? partial.turnaroundTimbre
        : base.turnaroundTimbre,
    turnaroundVolume: clamp(partial.turnaroundVolume ?? base.turnaroundVolume, 0.0, 1.0),
    heartbeatTimbre:
      partial.heartbeatTimbre && validHb.includes(partial.heartbeatTimbre)
        ? partial.heartbeatTimbre
        : base.heartbeatTimbre,
    heartbeatVolume: clamp(partial.heartbeatVolume ?? base.heartbeatVolume, 0.0, 1.0),
    heartMelody: partial.heartMelody ?? base.heartMelody ?? true,
    sceneBreath: partial.sceneBreath ?? base.sceneBreath ?? false,
    goldenChord: migratedGolden ?? base.goldenChord,
    goldenBloom: clamp(partial.goldenBloom ?? base.goldenBloom, 0.0, 1.0),
    musicScale:
      partial.musicScale && validScale.includes(partial.musicScale) ? partial.musicScale : base.musicScale,
    musicStyle:
      partial.musicStyle && validStyle.includes(partial.musicStyle) ? partial.musicStyle : base.musicStyle,
    ambientMusicEnabled:
      typeof partial.ambientMusicEnabled === 'boolean'
        ? partial.ambientMusicEnabled
        : base.ambientMusicEnabled,
    ambientMusicVolume: clamp(partial.ambientMusicVolume ?? base.ambientMusicVolume, 0.0, 1.0),
    ambientMusicStyle:
      partial.ambientMusicStyle && validAmbientStyles.includes(partial.ambientMusicStyle)
        ? partial.ambientMusicStyle
        : base.ambientMusicStyle,
    ambientPadLoop: migratedPad ?? base.ambientPadLoop,
    ambientBassLoop: migratedBass ?? base.ambientBassLoop,
    ambientMelodyLoop: migratedMelody ?? base.ambientMelodyLoop,
    ambientTextureLoop: migratedTexture ?? base.ambientTextureLoop
  };
}

function loadSavedMixerConfig(): AlienAudioMixerConfig {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_ALIEN_AUDIO_MIXER_CONFIG };
    const raw = localStorage.getItem(MIXER_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ALIEN_AUDIO_MIXER_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AlienAudioMixerConfig>;
    return clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, parsed);
  } catch {
    return { ...DEFAULT_ALIEN_AUDIO_MIXER_CONFIG };
  }
}

function persistMixerConfig(cfg: AlienAudioMixerConfig) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MIXER_STORAGE_KEY, JSON.stringify(cfg));
    }
  } catch {
    // ignore storage errors
  }
}

export interface HorizonAudioState {
  ignited: boolean;
  justIgnited: boolean;
  ratios: [number, number, number, number, number];
  amps: [number, number, number, number, number];
  detuneSpread: number;
  lpfHz: number;
  noiseFreqHz: number;
  noiseGain: number;
  padBreathGain: number;
  binBeatHz: number;
  binAmp: number;
}

/**
 * Computes Chamber I (The Horizon Harp) non-droning dynamic breath air curve and
 * clean phase-lock ignition hysteresis for smooth Polyvagal coherence rewards.
 */
export function evaluateHorizonAudioState(
  lockInput: number,
  prevIgnited: boolean,
  breathInput: number
): HorizonAudioState {
  const lock = clamp(lockInput, 0, 1);
  const breath = clamp(breathInput, 0, 1);
  const smoothLock = smoothstep(0.24, 0.86, lock);
  const ignited = prevIgnited ? lock >= 0.62 : lock >= 0.78;
  const justIgnited = !prevIgnited && ignited;

  const breathCurve = Math.pow(breath, 1.25);
  const noiseFreqHz = 180 + Math.pow(breath, 1.2) * 860 + smoothLock * 140;
  const noiseGain = 0.024 + breathCurve * 0.24;

  return {
    ignited,
    justIgnited,
    ratios: [1.0, 1.5, 2.0, 2.5, 3.0],
    amps: [0, 0, 0, 0, 0],
    detuneSpread: 0,
    lpfHz: noiseFreqHz,
    noiseFreqHz,
    noiseGain,
    padBreathGain: 0,
    binBeatHz: 0,
    binAmp: 0
  };
}

/**
 * Pure deterministic stereo-capable noise synthesis with exact DC removal,
 * zero hard clipping (peak <= 0.78, RMS ~0.18), and equal-power loop seam crossfade.
 */
export function generateNormalizedNoiseSamples(
  color: Exclude<AlienNoiseModel, 'off'>,
  sampleRate = 48000,
  durationSec = 6.0,
  seed = 0x13579bdf
): Float32Array {
  const sr = Math.max(8000, Math.round(sampleRate));
  const length = Math.max(1024, Math.floor(sr * durationSec));
  const fadeSamples = Math.min(Math.floor(sr * 0.18), Math.floor(length / 8));
  const totalLen = length + fadeSamples;
  const raw = new Float32Array(totalLen);

  let s = seed >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };

  if (color === 'white') {
    for (let i = 0; i < totalLen; i++) {
      raw[i] = rand();
    }
  } else if (color === 'brown') {
    // -6 dB/oct leaky Brownian random walk with highpass settle so wind/surf sounds velvety
    let last = 0;
    let dc = 0;
    for (let i = 0; i < totalLen; i++) {
      const w = rand();
      last = (last + 0.024 * w) / 1.024;
      dc += 0.0005 * (last - dc);
      raw[i] = last - dc;
    }
  } else if (color === 'violet') {
    let prev = 0;
    for (let i = 0; i < totalLen; i++) {
      const w = rand();
      raw[i] = (w - prev) * 0.55;
      prev = w;
    }
  } else {
    // Pink / Green / Blue via Paul Kellet's 7-stage -3 dB/oct pink filter
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let prevPink = 0;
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

    for (let i = 0; i < totalLen; i++) {
      const w = rand();
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;

      if (color === 'pink') {
        raw[i] = pink;
      } else if (color === 'blue') {
        raw[i] = (pink - prevPink) * 2.2;
        prevPink = pink;
      } else {
        // Green noise: natural mid-band wind & ocean texture (~520 Hz center)
        const bp = bpB0 * pink + bpB2 * x2 - bpA1 * y1 - bpA2 * y2;
        x2 = x1;
        x1 = pink;
        y2 = y1;
        y1 = bp;
        raw[i] = bp * 2.2 + pink * 0.22;
      }
    }
  }

  // Exact DC removal + RMS & Peak normalization (guarantees ZERO digital clipping)
  let mean = 0;
  for (let i = 0; i < totalLen; i++) mean += raw[i];
  mean /= totalLen;
  let sumSq = 0;
  let maxAbs = 1e-6;
  for (let i = 0; i < totalLen; i++) {
    const v = raw[i] - mean;
    raw[i] = v;
    sumSq += v * v;
    const av = Math.abs(v);
    if (av > maxAbs) maxAbs = av;
  }
  const rms = Math.sqrt(sumSq / totalLen) || 1;
  const scale = Math.min(0.18 / rms, 0.78 / maxAbs);
  for (let i = 0; i < totalLen; i++) {
    raw[i] *= scale;
  }

  // Equal-power loop seam crossfade using continuous tail continuation [length .. length + fadeSamples)
  const out = raw.slice(0, length);
  for (let i = 0; i < fadeSamples; i++) {
    const t = (i + 1) / (fadeSamples + 1);
    out[i] = out[i] * Math.sin(t * Math.PI * 0.5) + raw[length + i] * Math.cos(t * Math.PI * 0.5);
  }

  return out;
}

const EARLY_ROOM_DUR_SEC: Record<ReverbSpaceId, number> = {
  intimate_felt: 1.0,
  stone_chapel: 1.4,
  velvet_hall: 1.7,
  infinite_canyon: 1.8
};

function buildEarlyRoomIR(ctx: AudioContext, space: ReverbSpaceId): AudioBuffer {
  const sr = ctx.sampleRate;
  const durationSec = EARLY_ROOM_DUR_SEC[space] ?? 1.7;
  const len = Math.max(1024, Math.floor(sr * durationSec));
  const buf = ctx.createBuffer(2, len, sr);
  const brightScale =
    space === 'stone_chapel' ? 0.18 : space === 'intimate_felt' ? 0.07 : space === 'infinite_canyon' ? 0.10 : 0.13;
  const attackSec = space === 'intimate_felt' ? 0.014 : space === 'stone_chapel' ? 0.022 : 0.042;
  const decayRate = space === 'intimate_felt' ? 4.8 : space === 'stone_chapel' ? 3.2 : 2.6;

  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp1 = 0;
    let lp2 = 0;
    let seed = (ch === 0 ? 0x2a7f13 : 0x9c4e71) ^ (space.length * 0x1357);
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 4294967296) * 2 - 1;
    };
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const attack = Math.min(1, i / (sr * attackSec));
      const decay = 0.62 * Math.exp(-t * decayRate) + 0.38 * Math.exp(-t * (decayRate * 0.55));
      const alpha = 0.035 + brightScale * Math.pow(1 - t, 1.5);
      lp1 += alpha * (rand() - lp1);
      lp2 += alpha * (lp1 - lp2);
      data[i] = lp2 * attack * decay * 0.30;
    }
  }
  return buf;
}

function buildSoftLimiterClipCurve(): Float32Array<ArrayBuffer> {
  const n = 257;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    // Smooth 3rd-order soft clip: f(x) = 1.5 * (x - x^3 / 3) * 0.68 -> strictly bounded below 1.0
    curve[i] = Math.max(-0.96, Math.min(0.96, x - (x * x * x) / 6));
  }
  return curve;
}

function buildSoftTapeSaturationCurve(): Float32Array<ArrayBuffer> {
  const n = 257;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  const norm = Math.tanh(1.35);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 1.35) / norm;
  }
  return curve;
}

function buildStereoNoiseBuffer(ctx: AudioContext, color: Exclude<AlienNoiseModel, 'off'>): AudioBuffer {
  const sr = ctx.sampleRate;
  const left = generateNormalizedNoiseSamples(color, sr, 6.0, 0x13579bdf);
  const right = generateNormalizedNoiseSamples(color, sr, 6.0, 0x2468ace1);
  const buf = ctx.createBuffer(2, left.length, sr);
  buf.getChannelData(0).set(left);
  buf.getChannelData(1).set(right);
  return buf;
}

/** A scene's breath as moving air: noise through one resonance that opens upward on the way in and sinks on the way out. */
class SceneBreathVoice {
  private readonly src: AudioBufferSourceNode;
  private readonly wobble: OscillatorNode;
  private readonly band: BiquadFilterNode;
  private readonly level: GainNode;
  private readonly nodes: AudioNode[];
  private readonly b: SceneBreath;

  constructor(ctx: AudioContext, b: SceneBreath, dry: AudioNode, wet: AudioNode) {
    this.b = b;
    const src = ctx.createBufferSource();
    src.buffer = buildStereoNoiseBuffer(ctx, b.noise);
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = b.low;
    band.Q.value = b.focus;
    const shake = ctx.createGain();
    shake.gain.value = 1 - b.flutter[1] * 0.5;
    const wobble = ctx.createOscillator();
    wobble.frequency.value = b.flutter[0];
    const depth = ctx.createGain();
    depth.gain.value = b.flutter[1] * 0.5;
    const level = ctx.createGain();
    level.gain.value = 0.0001;
    const send = ctx.createGain();
    send.gain.value = 0.3;
    wobble.connect(depth);
    depth.connect(shake.gain);
    src.connect(band);
    band.connect(shake);
    shake.connect(level);
    level.connect(dry);
    level.connect(send);
    send.connect(wet);
    src.start();
    wobble.start();
    this.src = src;
    this.wobble = wobble;
    this.band = band;
    this.level = level;
    this.nodes = [src, wobble, depth, band, shake, level, send];
  }

  update(now: number, breath: number, direction: number, on: boolean): void {
    const b = this.b;
    // The way out is darker than the way in, so the two are never confused
    const top = direction < 0 ? b.high * 0.62 : b.high;
    const hz = b.low * Math.pow(Math.max(1.05, top / b.low), breath);
    this.band.frequency.setTargetAtTime(hz, now, 0.18);
    // A narrow or low band carries less of the noise, so it is lifted to sit level with the rest
    const lift = Math.sqrt(Math.max(0.6, b.focus)) * (b.noise === 'white' ? 0.62 : b.noise === 'pink' ? 1 : 1.25);
    const target = on ? 0.2 * lift * (0.1 + 0.9 * Math.pow(breath, 1.1)) * (direction < 0 ? 0.8 : 1) : 0.0001;
    this.level.gain.setTargetAtTime(Math.max(0.0001, target), now, on ? 0.2 : 0.5);
    this.wobble.frequency.setTargetAtTime(b.flutter[0] * (0.7 + 0.6 * breath), now, 0.3);
  }

  stop(now: number): void {
    this.level.gain.setTargetAtTime(0.0001, now, 0.12);
    this.src.onended = () => this.nodes.forEach((n) => n.disconnect());
    this.src.stop(now + 0.8);
    this.wobble.stop(now + 0.8);
  }
}

class AlienMeditativeAudioEngine {
  private ctx: AudioContext | null = null;
  private running = false;
  private config: AlienAudioMixerConfig = loadSavedMixerConfig();
  private mode: AlienAudioMode = 'chimes';
  private chamber: AlienChamberId = 'horizon';
  private unregisterArbiter: (() => void) | null = null;

  private legacyListeners = new Set<(active: boolean, volume: number, mode: AlienAudioMode) => void>();
  private configListeners = new Set<(cfg: AlienAudioMixerConfig, active: boolean) => void>();

  // Master safety stage (3-Band Autonomic EQ -> soft-clip -> peak safety limiter -> masterGain)
  private mixPreEqBus: GainNode | null = null;
  private eqLow: BiquadFilterNode | null = null;
  private eqMid: BiquadFilterNode | null = null;
  private eqHigh: BiquadFilterNode | null = null;
  private safetyBus: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private wetHpf: BiquadFilterNode | null = null;
  private wetGain: GainNode | null = null;
  private preDelayNode: DelayNode | null = null;
  private earlyConvA: ConvolverNode | null = null;
  private earlyConvB: ConvolverNode | null = null;
  private earlyGainA: GainNode | null = null;
  private earlyGainB: GainNode | null = null;
  private activeEarlySlot: 'A' | 'B' = 'A';
  private activeReverbSpace: ReverbSpaceId = 'velvet_hall';
  private reverbIrCache = new Map<string, AudioBuffer>();
  private fdnFbGains: GainNode[] = [];
  private fdnHpfNodes: BiquadFilterNode[] = [];
  private fdnLpfNodes: BiquadFilterNode[] = [];
  private fdnLfoOscs: OscillatorNode[] = [];
  private fdnOutPans: StereoPannerNode[] = [];
  private shimmerBus: GainNode | null = null;
  private shimmerGain: GainNode | null = null;
  private ambientWetGate: GainNode | null = null;
  private ambientShimmerGate: GainNode | null = null;
  private ambientTapeGate: GainNode | null = null;
  private droneWetGate: GainNode | null = null;
  private droneShimmerGate: GainNode | null = null;
  private syncDryGate: GainNode | null = null;
  private syncWetGate: GainNode | null = null;
  private syncShimmerGate: GainNode | null = null;
  private syncTapeGate: GainNode | null = null;
  private turnaroundDryGate: GainNode | null = null;
  private turnaroundWetGate: GainNode | null = null;
  private turnaroundShimmerGate: GainNode | null = null;
  private turnaroundTapeGate: GainNode | null = null;
  private heartbeatDryGate: GainNode | null = null;
  private softClipNode: WaveShaperNode | null = null;
  private persistentNodes: AudioNode[] = [];
  private cleanupsByCtx = new Map<AudioContext, Set<() => void>>();
  private activeAmbientSteps: { ctx: AudioContext; createdAt: number; evict: () => void }[] = [];

  // Dedicated Breath Wave bus (38 Hz HPF + 2-pole LPF cascade + stereo orbit panner)
  private noiseCache = new Map<Exclude<AlienNoiseModel, 'off'>, AudioBuffer>();
  private activeNoiseModel: AlienNoiseModel = 'off';
  private noiseSrc: AudioBufferSourceNode | null = null;
  private breathHpf: BiquadFilterNode | null = null;
  private breathLpf1: BiquadFilterNode | null = null;
  private breathLpf2: BiquadFilterNode | null = null;
  private breathGain: GainNode | null = null;
  private breathOrbitPanner: StereoPannerNode | null = null;
  private breathWetSend: GainNode | null = null;

  // Dedicated Polyvagal Humming Drone bus + acoustic sustained drone bus
  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  private droneOsc3: OscillatorNode | null = null;
  private droneG1: GainNode | null = null;
  private droneG2: GainNode | null = null;
  private droneG3: GainNode | null = null;
  private droneLfo: OscillatorNode | null = null;
  private droneLfoGain: GainNode | null = null;
  private droneFormant: BiquadFilterNode | null = null;
  private droneLpf: BiquadFilterNode | null = null;
  private droneGain: GainNode | null = null;
  private acousticDroneBus: GainNode | null = null;
  private lastAcousticDroneAt = -100;

  // Safety-gated internal Binaural & Earth Resonance Layer
  private binOscL: OscillatorNode | null = null;
  private binOscR: OscillatorNode | null = null;
  private binPanL: StereoPannerNode | null = null;
  private binPanR: StereoPannerNode | null = null;
  private binFilter: BiquadFilterNode | null = null;
  private binGain: GainNode | null = null;

  // Telemetry smoothing, 1/f composer & cadence state
  private composer = new FractalMusicComposer();
  private loopEngine = new ProceduralAmbientLoopEngine();
  private smoothBreath = 0.5;
  private smoothLock = 0.5;
  private latestAlphaT = 1.0;
  private breathCycleCount = 0;
  private breathPrimed = false;
  private prevBreathPhaseRad: number | null = null;
  private horizonIgnited = false;
  private prevBreathVal = 0.5;
  private breathRising = true;
  private lastTurnChimeAt = 0;
  private lastWildlifeTurnAt = -100;
  private lastWildlifeSyncAt = -100;
  private lastSyncSwellAt = 0;
  private lastBeatToneAt = 0;
  private lastResumeTryAt = 0;
  private breathAuditionUntil = 0;
  private droneAuditionUntil = 0;
  private ambientAuditionUntil = 0;
  private lastTurnaroundAtMs = 0;
  private lastTurnaroundCrest = true;
  private lastSyncAtMs = 0;
  private lastHeartbeatAtMs = 0;
  private ambientPrimed = false;
  private lastAmbientZone: number = -1;
  private lastAmbientStepAt = 0;
  private currentAnchorHz = 128;
  private currentChordRootRatio = 1;
  private currentChordName = 'I maj9';
  private currentAmbientMood: AmbientMoodMode = 'open_stillness';
  private lastMusicStepAtMs = 0;
  private ambientBusIn: GainNode | null = null;
  private ambientWarmthShaper: WaveShaperNode | null = null;
  private ambientBreathLpf: BiquadFilterNode | null = null;
  private ambientBreathGain: GainNode | null = null;
  private ambientDryGain: GainNode | null = null;
  private ambientWetSend: GainNode | null = null;
  private tapeSendGain: GainNode | null = null;
  private tapeDelayL: DelayNode | null = null;
  private tapeDelayR: DelayNode | null = null;
  private tapeDelayLB: DelayNode | null = null;
  private tapeDelayRB: DelayNode | null = null;
  private tapeBankAGain: GainNode | null = null;
  private tapeBankBGain: GainNode | null = null;
  private tapeOutAL: GainNode | null = null;
  private tapeOutAR: GainNode | null = null;
  private tapeOutBL: GainNode | null = null;
  private tapeOutBR: GainNode | null = null;
  private activeTapeBank: 'A' | 'B' = 'A';
  private activeTapeDelayLSec = 0.54;
  private activeTapeDelayRSec = 0.78;
  private tapeLpf: BiquadFilterNode | null = null;
  private tapeLpfB: BiquadFilterNode | null = null;
  private tapeHpfA: BiquadFilterNode | null = null;
  private tapeHpfB: BiquadFilterNode | null = null;
  private tapeFeedback: GainNode | null = null;
  private tapeFeedbackB: GainNode | null = null;
  private tapePanL: StereoPannerNode | null = null;
  private tapePanR: StereoPannerNode | null = null;
  private tapeWetTap: GainNode | null = null;
  private tapeWowLfo: OscillatorNode | null = null;
  private tapeWowGain: GainNode | null = null;
  private samples = new BiofeedbackSampleEngine();
  private instruments = new InstrumentSampleEngine();
  private loadingListeners = new Set<(state: SoundscapeLoadingState) => void>();
  private unsubSamples: (() => void) | null = null;
  private sessionFadeFactor = 1.0;
  private sessionStartedAtSec = 0;
  private lastBreathPhaseValue = 0;
  private latestTelemetry: AlienAudioTelemetry | null = null;
  private modOffsets: Record<ModMatrixTargetId, number> = { ...EMPTY_MOD_OFFSETS };
  private smoothModSources: Partial<Record<ModMatrixSourceId, number>> = {};
  private lastUpdateAudioSec = 0;
  private transientWetDuckUntilSec = 0;
  private ambientTapeFeedbackOffset = 0;
  private smoothTapeRrSec = 0.9375;
  private lastTapeSwapSec = -10;
  private externalBinauralActive = false;
  private externalBinauralOwnerLabel: string | null = null;
  private syncingExternal = false;
  private cueCtx: AudioContext | null = null;
  private cueCtxTimer: number | null = null;

  // The open Alien scene, and what it does to the sound
  private scene: AlienSceneSound | null = null;
  private melody = new HeartMelody();
  private smoothGoal = 0;
  private arrivalAt = -1000;
  private lastMelodyAt = 0;
  private sceneBeats = 0;
  private places = new BiofeedbackSampleEngine();
  private placeGain: GainNode | null = null;
  private placeRise = 0;
  private breathVoice: SceneBreathVoice | null = null;
  private breathRate = 0;

  constructor() {
    this.unsubSamples = this.samples.subscribeStatus((st) => {
      this.loadingListeners.forEach((fn) => fn(st));
    });

    audioArbiter.subscribeDuck(() => {
      if (this.running && this.ctx) {
        this.applyEffectiveMasterGain(this.ctx.currentTime);
      }
    });

    audioArbiter.subscribeLayers((layers) => {
      const extBin = layers.find(
        (l) => l.id !== CHANNEL_ID && (l.group === 'BINAURAL' || l.group === 'SOLO_LAB')
      );
      this.externalBinauralActive = Boolean(extBin);
      this.externalBinauralOwnerLabel = extBin?.label ?? null;
      if (this.running && this.ctx) {
        this.applyBinauralUnderlayer(this.ctx.currentTime);
      }
    });

    audioArbiter.subscribeBlindLock((locked) => {
      if (this.running && this.ctx) {
        const now = this.ctx.currentTime;
        this.applyEffectiveMasterGain(now);
        this.applyBinauralUnderlayer(now);
        if (locked) {
          this.samples.setLivingDroneTrack(null);
          this.samples.setLivingDroneGain(now, 0.0001, 0.08, 6000);
          this.droneGain?.gain.setTargetAtTime(0.0001, now, 0.08);
          this.ambientBreathGain?.gain.setTargetAtTime(0.0001, now, 0.08);
          this.droneWetGate?.gain.setTargetAtTime(0.0001, now, 0.06);
          this.droneShimmerGate?.gain.setTargetAtTime(0.0001, now, 0.06);
          this.ambientWetGate?.gain.setTargetAtTime(0.0001, now, 0.06);
          this.ambientShimmerGate?.gain.setTargetAtTime(0.0001, now, 0.06);
          this.ambientTapeGate?.gain.setTargetAtTime(0.0001, now, 0.06);
          this.applyCueGateLevels(now);
        } else {
          this.applyCueGateLevels(now);
          this.applyDroneParameters(now);
          this.applyAmbientBusShape(now);
        }
      }
    });

    let cueInitialized = false;
    sensoryCueEngine.subscribe((cueCfg) => {
      if (!cueInitialized) {
        cueInitialized = true;
        return;
      }
      if (this.syncingExternal) return;
      const clampedVol = clamp(cueCfg.masterVolume, 0.05, 1.0);
      if (Math.abs(clampedVol - this.config.masterVolume) <= 0.015) return;
      this.syncingExternal = true;
      try {
        this.updateConfig({ masterVolume: clampedVol });
      } finally {
        this.syncingExternal = false;
      }
    });

    let hbInitialized = false;
    heartbeatAudioEngine.subscribe((hbCfg) => {
      if (!hbInitialized) {
        hbInitialized = true;
        return;
      }
      if (this.syncingExternal) return;
      const mappedTimbre: AlienHeartbeatTimbre = !hbCfg.enabled
        ? 'off'
        : hbCfg.preset === 'stethoscope'
          ? 'stethoscope'
          : hbCfg.preset === 'sub_drum'
            ? 'sub_pulse'
            : hbCfg.preset === 'woodblock'
              ? 'wood_tap'
              : 'felt_tap';
      if (
        mappedTimbre === this.config.heartbeatTimbre &&
        Math.abs(hbCfg.volume - this.config.heartbeatVolume) <= 0.015
      ) {
        return;
      }
      this.syncingExternal = true;
      try {
        this.updateConfig({
          heartbeatTimbre: mappedTimbre,
          heartbeatVolume: clamp(hbCfg.volume, 0.05, 1.0)
        });
      } finally {
        this.syncingExternal = false;
      }
    });
  }

  private mapTimbreToHeartbeatPreset(timbre: AlienHeartbeatTimbre): Exclude<HeartbeatPresetId, 'custom'> | null {
    if (timbre === 'stethoscope') return 'stethoscope';
    if (timbre === 'sub_pulse') return 'sub_drum';
    if (timbre === 'wood_tap') return 'woodblock';
    if (timbre === 'felt_tap') return 'crystal';
    return null;
  }

  private syncHeartbeatEngineFromConfig(partial: Partial<AlienAudioMixerConfig>) {
    if (
      this.syncingExternal ||
      (partial.heartbeatTimbre === undefined && partial.heartbeatVolume === undefined)
    ) {
      return;
    }
    this.syncingExternal = true;
    try {
      const preset = this.mapTimbreToHeartbeatPreset(this.config.heartbeatTimbre);
      if (!preset) {
        heartbeatAudioEngine.updateConfig({
          enabled: false,
          volume: clamp(this.config.heartbeatVolume, 0.05, 1.0)
        });
      } else {
        if (partial.heartbeatTimbre !== undefined) {
          heartbeatAudioEngine.applyPreset(preset);
        }
        heartbeatAudioEngine.updateConfig({
          enabled: true,
          volume: clamp(this.config.heartbeatVolume, 0.05, 1.0)
        });
      }
    } finally {
      this.syncingExternal = false;
    }
  }

  private applyEffectiveMasterGain(now: number) {
    if (!this.masterGain) return;
    const duck = audioArbiter.getSoundscapeDuckFactor();
    const arc = this.getSessionArcProgress(now);
    const breathW = this.config.noiseModel !== 'off' ? clamp(this.config.breathVolume, 0, 1) * 0.35 : 0;
    const droneW = this.config.droneTimbre !== 'off' ? clamp(this.config.droneVolume, 0, 1) * 0.42 : 0;
    const ambientW = this.config.ambientMusicEnabled ? clamp(this.config.ambientMusicVolume, 0, 1) * 0.48 : 0;
    const binW = (this.config.binauralMode ?? 'off') !== 'off' ? 0.08 : 0;
    const cueW = now < this.transientWetDuckUntilSec ? 0.2 : 0;
    const activeWeight = breathW + droneW + ambientW + binW + cueW;
    if (this.mixPreEqBus) {
      const headroomTrim = activeWeight > 0.85 ? 1 / (1 + (activeWeight - 0.85) * 0.55) : 1.0;
      // Scenes are mixed softer than the plain music, so they are lifted to the same loudness
      this.mixPreEqBus.gain.setTargetAtTime(this.scene ? 1.75 : headroomTrim, now, 0.12);
    }
    const target = Math.max(
      0.0001,
      this.config.masterVolume * 0.88 * clamp(this.sessionFadeFactor, 0, 1) * duck * arc.masterFade
    );
    this.masterGain.gain.setTargetAtTime(target, now, 0.08);
  }

  private buildModSourceSnapshot(t: AlienAudioTelemetry | null): Partial<Record<ModMatrixSourceId, number>> {
    if (!t) return {};
    return {
      coherence: clamp(t.coherence, 0, 1),
      mayer_lock: clamp(t.mayerLock, 0, 1),
      alpha_t: clamp((t.alphaT - 0.5) / 1.0, 0, 1),
      dist_en: clamp(t.distEn, 0, 1),
      pip: clamp(t.pip / 100, 0, 1),
      stillness: clamp(t.stillness, 0, 1),
      consonance: clamp(t.consonance, 0, 1),
      cardio_resp_lock: clamp(t.cardioRespPhaseLock ?? t.coherence, 0, 1),
      vagal_air: clamp(t.vagalAirRatio ?? t.neuroCap, 0, 1),
      dyadic_plv: clamp(t.dyadicPlv, 0, 1),
      geomagnetic_kp: clamp(t.geomagneticKpNorm ?? 0.25, 0, 1)
    };
  }

  private triggerCueWetDuck(now: number) {
    this.transientWetDuckUntilSec = Math.max(this.transientWetDuckUntilSec, now + 0.38);
    if (this.ctx) {
      this.applySpaceAndTapeParameters(now);
      this.applyEffectiveMasterGain(now);
    }
  }

  /**
   * Opens an Alien scene ('24' is the Glass Heart), or closes it with null.
   * While one is open the music follows `sceneGoal`, and `playArrival` marks the goal.
   */
  public setScene(key: string | null): void {
    const next = key ? ALIEN_SCENE_SOUNDS[key] ?? null : null;
    if (next === this.scene) return;
    this.scene = next;
    this.smoothGoal = 0;
    this.arrivalAt = -1000;
    this.melody.reset();
    this.places.setBreathTrack(null);
    this.places.setLivingDroneTrack(null);
    if (this.running && this.ctx) {
      this.openScene(this.ctx, next);
    }
  }

  private openScene(ctx: AudioContext, next: AlienSceneSound | null): void {
    this.breathVoice?.stop(ctx.currentTime);
    this.breathVoice = null;
    this.ambientPrimed = false;
    this.placeRise = 0;
    if (!next || !this.mixPreEqBus || !this.wetBus) return;
    this.loopEngine.setPattern(next.chords);
    this.preloadScene(ctx, next);
    this.places.keepOnly([next.scattered, next.inTune].flatMap((a) => (a ? [`${a[0]}.mp3`] : [])));
    this.places.setBreathTrack(next.scattered ? `${next.scattered[0]}.mp3` : null);
    this.places.setLivingDroneTrack(next.inTune ? `${next.inTune[0]}.mp3` : null);
    this.breathVoice = new SceneBreathVoice(ctx, next.breath, this.mixPreEqBus, this.wetBus);
  }

  /** The instruments in use: a scene brings its own, unless the person has built their own mix. */
  private getMix() {
    const c = this.config;
    const own = c.activePresetId !== DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.activePresetId;
    const s = own ? null : this.scene;
    return {
      padLoop: s?.pad ?? c.ambientPadLoop,
      bassLoop: s?.bass ?? c.ambientBassLoop,
      melodyLoop: s?.tune ?? c.ambientMelodyLoop,
      textureLoop: s?.texture ?? c.ambientTextureLoop,
      style: s?.style ?? c.ambientMusicStyle
    };
  }

  /** The scene's places cross over as the goal comes near, and its breath follows the pacer. */
  private applyScene(now: number, t: AlienAudioTelemetry, dtSec: number): void {
    const scene = this.scene;
    if (!this.placeGain) return;
    if (!scene || audioArbiter.isBlindTrialLocked()) {
      this.placeGain.gain.setTargetAtTime(0.0001, now, 0.3);
      this.places.setLivingDroneGain(now, 0.0001, 0.3, 6000);
      this.breathVoice?.update(now, 0, 0, false);
      return;
    }
    const g = this.smoothGoal;
    const hush = 0.35 + 0.65 * arrivalMusicLevel(now - this.arrivalAt, g > 0.74);
    // A place fades in over three seconds, counted from when its recording is ready
    const loading = this.places.getLoadingState();
    this.placeRise = loading.breath || loading.drone ? Math.max(0, this.placeRise - dtSec) : Math.min(1, this.placeRise + dtSec / 3);
    const vol = clamp(this.config.ambientMusicVolume / 0.76, 0, 1.3) * hush * 0.62 * this.placeRise;
    this.placeGain.gain.setTargetAtTime(Math.max(0.0001, (scene.scattered?.[1] ?? 0) * Math.pow(1 - smoothstep(0.25, 0.85, g), 1.2) * vol), now, 0.5);
    this.places.setLivingDroneGain(now, (scene.inTune?.[1] ?? 0) * smoothstep(0.4, 0.9, g) * vol, 0.5, 9000, 0.2);
    this.places.tick(now);

    const phase = t.breathPhaseRad;
    if (typeof phase === 'number' && this.prevBreathPhaseRad !== null && dtSec > 0) {
      const step = (phase - this.prevBreathPhaseRad + TAU) % TAU;
      if (step < 1) this.breathRate += (step / dtSec - this.breathRate) * 0.05;
    }
    const inhaling = typeof phase === 'number' ? phase < Math.PI : this.breathRising;
    this.breathVoice?.update(now, this.smoothBreath, inhaling ? 1 : -1, this.config.sceneBreath === true && now - this.arrivalAt > 5);
  }

  /** At each turn of the breath, the scene's breath instrument climbs or sinks across the whole half breath. */
  private playBreathTurn(crest: boolean): void {
    const b = this.scene?.breath;
    if (!b || !this.ctx || !this.mixPreEqBus || !this.wetBus || this.config.sceneBreath !== true) return;
    if (this.ctx.currentTime - this.arrivalAt < 5) return;
    const half = clamp(this.breathRate > 0.05 ? Math.PI / this.breathRate : 5, 2, 9);
    const root = foldHzToRange(this.getActiveRootPitch(), 110, 220);
    const path = crest ? [...b.climb].reverse() : b.climb;
    path.forEach((ratio, i) => {
      const span = half / path.length;
      const along = path.length > 1 ? i / (path.length - 1) : 0;
      const soft = SOFT_ATTACK_VOICES.has(b.voice);
      this.instruments.playSampledNote({
        ctx: this.ctx!,
        instrument: b.voice,
        targetHz: root * ratio,
        peakGain: 0.075 * (crest ? 0.85 - along * 0.4 : 0.55 + along * 0.45),
        attackSec: soft ? span * 0.55 : 0.05,
        releaseSec: soft ? span * 1.1 : Math.max(1.6, span * 1.4),
        lpfHz: crest ? 1700 - along * 700 : 1100 + along * 1300,
        pan: 0,
        delaySec: i * span,
        destBus: this.mixPreEqBus!,
        wetBus: this.wetBus!,
        wetSend: 0.4
      });
    });
  }

  private preloadScene(ctx: AudioContext, scene: AlienSceneSound): void {
    for (const id of new Set<SampledInstrumentId>([scene.voice, scene.breath.voice, ...(scene.motes ? [scene.motes[1]] : []), 'chamber_strings', 'bowed_contrabass'])) {
      this.instruments.preloadInstrument(ctx, id);
    }
  }

  /** One soft note for one real beat. Its pitch is the heart rate, and it warms as the goal comes near. */
  private playHeartNote(rrMs: number, now: number): void {
    const scene = this.scene;
    if (!scene || !this.ctx || !this.mixPreEqBus || !this.wetBus) return;
    const degree = this.melody.next(rrMs);
    if (degree === null) return;
    if (now - this.arrivalAt < 5) return; // the chord stands alone
    const g = this.smoothGoal;
    this.sceneBeats++;
    this.playMotes(scene, rrMs / 1000, g);
    if (this.config.heartMelody === false) return;
    if (scene.thump > 0) {
      const body = foldHzToRange(this.getActiveRootPitch(), 90, 180);
      // A soft double pulse, as a heart sounds with your ear on someone's chest: rounded, never a knock
      this.playSlowPadVoice(body, 'sine', 0.05, 0.26, scene.thump * 0.085, 420, 0.16);
      window.setTimeout(() => this.playSlowPadVoice(body * 1.125, 'sine', 0.045, 0.2, scene.thump * 0.04, 420, 0.16), 320 * Math.sqrt(rrMs / 1000));
    }
    const bowed = SOFT_ATTACK_VOICES.has(scene.voice);
    this.lastMelodyAt = now;
    this.instruments.playSampledNote({
      ctx: this.ctx,
      instrument: scene.voice,
      targetHz: foldHzToRange(this.getActiveRootPitch() * (scene.voice === 'bowed_cello' ? 1 : 2), 110, 330) * pentatonicRatio(degree),
      peakGain: HEART_NOTE_GAIN * (bowed ? 0.62 : 1) * (0.5 + 0.5 * g),
      attackSec: bowed ? 0.18 : 0.03,
      releaseSec: bowed ? 1.5 : 1.3 + g * 1.5,
      lpfHz: 1000 + g * 2600,
      // Scattered, the heart's notes come from far off and all around; in tune they come home to the middle
      pan: Math.sin(this.sceneBeats * 2.1) * 0.6 * (1 - g) + degree * 0.05,
      delaySec: 0,
      destBus: this.mixPreEqBus,
      wetBus: this.wetBus,
      wetSend: 0.75 - g * 0.35
    });
  }

  /** The unfinished arrival, once a breath: longer and nearer as the heart comes back into tune. */
  private playCall(scene: AlienSceneSound): void {
    if (!this.ctx || !this.mixPreEqBus || !this.wetBus || this.ctx.currentTime - this.arrivalAt < 12) return;
    const g = this.smoothGoal;
    const root = foldHzToRange(this.getActiveRootPitch(), 100, 200) * 2;
    const soft = SOFT_ATTACK_VOICES.has(scene.voice);
    // Far away the notes are slow and spread apart; close to home they gather
    const gap = 0.95 - g * 0.5;
    callingPhrase(g).forEach((ratio, i) => {
      this.instruments.playSampledNote({
        ctx: this.ctx!,
        instrument: scene.voice,
        targetHz: root * ratio,
        peakGain: 0.05 + g * 0.03,
        attackSec: soft ? 0.4 : 0.05,
        releaseSec: 3.2,
        lpfHz: 1300 + g * 1900,
        pan: (i % 2 ? 1 : -1) * (0.55 - g * 0.4),
        delaySec: 0.3 + i * gap,
        destBus: this.mixPreEqBus!,
        wetBus: this.wetBus!,
        wetSend: 0.75 - g * 0.35
      });
    });
  }

  private playMotes(scene: AlienSceneSound, rrSec: number, order: number): void {
    if (!scene.motes || !this.ctx || !this.mixPreEqBus || !this.wetBus) return;
    const [count, instrument, octave] = scene.motes;
    const base = foldHzToRange(this.getActiveRootPitch(), 130, 260) * Math.pow(2, octave);
    const soft = SOFT_ATTACK_VOICES.has(instrument);
    for (const m of moteNotes(count, this.sceneBeats, order)) {
      this.instruments.playSampledNote({
        ctx: this.ctx,
        instrument,
        targetHz: Math.min(1700, base * pentatonicRatio(m.degree)),
        peakGain: (soft ? 0.016 : 0.022) * m.level,
        attackSec: soft ? 0.12 : 0.03,
        releaseSec: 0.5 + order * 0.9,
        lpfHz: 1500 + order * 2600,
        pan: Math.sin(this.sceneBeats * 2.4 + m.at * 9) * (0.7 - order * 0.35),
        delaySec: m.at * rrSec,
        destBus: this.mixPreEqBus,
        wetBus: this.wetBus,
        wetSend: 0.45
      });
    }
  }

  /**
   * The arrival: the music falls quiet, one full chord rises once, and the music returns softer.
   * Any instrument in the app can call it. Returns false when it stays silent.
   */
  public playArrival(voice?: SampledInstrumentId): boolean {
    if (audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return false;
    const root = foldHzToRange(this.getActiveRootPitch(), 100, 200);
    if (!this.running || !this.ctx || !this.mixPreEqBus || !this.wetBus) {
      const vol = clamp(this.config.masterVolume, 0.05, 1);
      this.playStandaloneToneCluster(
        ARRIVAL_CHORD.map((ratio, i) => ({ hz: root * ratio, gain: vol * (0.1 - i * 0.012), decaySec: 4.5 - i * 0.2, pan: (i % 2 ? 1 : -1) * i * 0.08 }))
      );
      return true;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (now - this.arrivalAt < 12) return false;
    this.arrivalAt = now;
    this.lastSyncSwellAt = now;
    this.lastSyncAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const lead = voice ?? this.scene?.voice ?? 'upright_piano';
    const play = (instrument: SampledInstrumentId, ratio: number, gain: number, attackSec: number, releaseSec: number, delaySec: number, pan: number, lpfHz: number) => {
      const done = this.instruments.playSampledNote({
        ctx, instrument, targetHz: root * ratio, peakGain: gain, attackSec, releaseSec, lpfHz, pan, delaySec,
        destBus: this.mixPreEqBus!, wetBus: this.wetBus!, wetSend: 0.5
      });
      // Recordings still loading: the same note from the built-in strings
      if (!done) this.playStereoEnsembleVoice(root * ratio, 'triangle', Math.max(0.08, attackSec), releaseSec, gain * 0.3, 1400, pan, delaySec);
    };
    // Over two or three seconds, never as a hit: low strings first, then the whole chord opens upward
    play('bowed_contrabass', 1, 0.24, 1.8, 7, 0.6, 0, 1600);
    ARRIVAL_CHORD.forEach((ratio, i) => {
      const pan = (i % 2 ? 1 : -1) * (0.12 + i * 0.09);
      play('chamber_strings', ratio, 0.24 - i * 0.02, 2.2, 7, 0.7 + i * 0.2, pan, 3200);
      play(lead, ratio * 2, 0.16 + i * 0.016, SOFT_ATTACK_VOICES.has(lead) ? 0.8 : 0.05, 5.5, 1.9 + i * 0.34, -pan, 3400);
    });
    return true;
  }

  public getActiveRootHz(): number {
    return this.getActiveRootPitch();
  }

  public setSessionFade(factor: number): void {
    this.sessionFadeFactor = clamp(factor, 0, 1);
    if (this.running && this.ctx) {
      this.applyEffectiveMasterGain(this.ctx.currentTime);
    }
  }

  getLoadingState(): SoundscapeLoadingState {
    return this.samples.getLoadingState();
  }

  subscribeLoading(fn: (state: SoundscapeLoadingState) => void): () => void {
    this.loadingListeners.add(fn);
    fn(this.samples.getLoadingState());
    return () => {
      this.loadingListeners.delete(fn);
    };
  }

  public getExternalBinauralOwner(): string | null {
    return this.externalBinauralOwnerLabel;
  }

  private preloadActiveSampleCues() {
    const syncMeta = WILDLIFE_SYNC_MAP[this.config.syncTimbre as AlienWildlifeSyncTimbre];
    this.samples.preloadCue('sync', syncMeta ? syncMeta.filename : null, syncMeta?.maxHfRatio);
    const turnMeta = WILDLIFE_TURNAROUND_MAP[this.config.turnaroundTimbre as AlienWildlifeTurnaroundTimbre];
    this.samples.preloadCue('turnaround', turnMeta ? turnMeta.filename : null, turnMeta?.maxHfRatio);
  }

  private preloadActiveInstrumentSamples() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const padInstMap: Partial<Record<AmbientPadLoopId, SampledInstrumentId>> = {
      chamber_strings: 'chamber_strings',
      upright_piano_chords: 'upright_piano',
      bowed_glass: 'bowed_glass',
      muted_horn_choir: 'muted_horn',
      bowed_vibe_pad: 'bowed_vibraphone',
      clarinet_choir: 'warm_clarinet'
    };
    const bassInstMap: Partial<Record<AmbientBassLoopId, SampledInstrumentId>> = {
      bowed_cello: 'bowed_cello',
      bowed_contrabass: 'bowed_contrabass',
      muted_horn_pedal: 'muted_horn'
    };
    const melInstMap: Partial<Record<AmbientMelodyLoopId, SampledInstrumentId>> = {
      upright_piano: 'upright_piano',
      concert_harp: 'concert_harp',
      bowed_cello_melody: 'bowed_cello',
      concert_marimba: 'concert_marimba',
      concert_vibraphone: 'concert_vibraphone',
      bowed_vibraphone_lead: 'bowed_vibraphone',
      warm_flute: 'warm_flute',
      warm_clarinet: 'warm_clarinet',
      dan_tranh: 'dan_tranh',
      kalimba: 'kalimba',
      hand_chimes: 'hand_chimes'
    };
    if (this.config.ambientMusicEnabled) {
      const pInst = padInstMap[this.getMix().padLoop];
      if (pInst) this.instruments.preloadInstrument(ctx, pInst);
      const bInst = bassInstMap[this.getMix().bassLoop];
      if (bInst) this.instruments.preloadInstrument(ctx, bInst);
      const mInst = melInstMap[this.getMix().melodyLoop];
      if (mInst) this.instruments.preloadInstrument(ctx, mInst);
    }
    if (this.config.droneTimbre === 'contrabass_fifth') {
      this.instruments.preloadInstrument(ctx, 'bowed_contrabass');
    } else if (this.config.droneTimbre === 'muted_horn_bed') {
      this.instruments.preloadInstrument(ctx, 'muted_horn');
    } else if (this.config.droneTimbre === 'bowed_vibe_bed') {
      this.instruments.preloadInstrument(ctx, 'bowed_vibraphone');
    } else if (this.config.droneTimbre === 'warm_flute_air') {
      this.instruments.preloadInstrument(ctx, 'warm_flute');
    }
    if (this.config.syncTimbre === 'harp_golden_bloom') {
      this.instruments.preloadInstrument(ctx, 'concert_harp');
    } else if (this.config.syncTimbre === 'horn_fifth_swell') {
      this.instruments.preloadInstrument(ctx, 'muted_horn');
    } else if (this.config.syncTimbre === 'bowed_vibe_halo') {
      this.instruments.preloadInstrument(ctx, 'bowed_vibraphone');
    } else if (this.config.syncTimbre === 'hand_chime_triad') {
      this.instruments.preloadInstrument(ctx, 'hand_chimes');
    }
    if (this.config.turnaroundTimbre === 'hand_chime_cue') {
      this.instruments.preloadInstrument(ctx, 'hand_chimes');
    } else if (this.config.turnaroundTimbre === 'harp_pluck_cue') {
      this.instruments.preloadInstrument(ctx, 'concert_harp');
    } else if (this.config.turnaroundTimbre === 'marimba_tap_cue') {
      this.instruments.preloadInstrument(ctx, 'concert_marimba');
    } else if (this.config.turnaroundTimbre === 'kalimba_drop_cue') {
      this.instruments.preloadInstrument(ctx, 'kalimba');
    } else if (this.config.turnaroundTimbre === 'clarinet_sigh_cue') {
      this.instruments.preloadInstrument(ctx, 'warm_clarinet');
    }
  }

  isActive(): boolean {
    return this.running;
  }

  getVolume(): number {
    return this.config.masterVolume;
  }

  getMode(): AlienAudioMode {
    return this.mode;
  }

  private registerCleanup(ctx: AudioContext, fn: () => void): () => void {
    let set = this.cleanupsByCtx.get(ctx);
    if (!set) {
      set = new Set();
      this.cleanupsByCtx.set(ctx, set);
    }
    set.add(fn);
    return () => {
      set?.delete(fn);
    };
  }

  private applyCueGateLevels(now: number): void {
    const blind = audioArbiter.isBlindTrialLocked();
    const syncOpen = !blind && this.config.syncTimbre !== 'off' && this.config.syncVolume > 0.005;
    const turnOpen = !blind && this.config.turnaroundTimbre !== 'off' && this.config.turnaroundVolume > 0.005;
    const hbOpen = !blind && (this.config.heartbeatTimbre !== 'off' || this.mode === 'pulse') && this.config.heartbeatVolume > 0.005;
    const syncTau = syncOpen ? 0.12 : 0.06;
    const syncVal = syncOpen ? 1.0 : 0.0001;
    this.syncDryGate?.gain.setTargetAtTime(syncVal, now, syncTau);
    this.syncWetGate?.gain.setTargetAtTime(syncVal, now, syncTau);
    this.syncShimmerGate?.gain.setTargetAtTime(syncVal, now, syncTau);
    this.syncTapeGate?.gain.setTargetAtTime(syncVal, now, syncTau);

    const turnTau = turnOpen ? 0.12 : 0.06;
    const turnVal = turnOpen ? 1.0 : 0.0001;
    this.turnaroundDryGate?.gain.setTargetAtTime(turnVal, now, turnTau);
    this.turnaroundWetGate?.gain.setTargetAtTime(turnVal, now, turnTau);
    this.turnaroundShimmerGate?.gain.setTargetAtTime(turnVal, now, turnTau);
    this.turnaroundTapeGate?.gain.setTargetAtTime(turnVal, now, turnTau);

    this.heartbeatDryGate?.gain.setTargetAtTime(hbOpen ? 1.0 : 0.0001, now, hbOpen ? 0.12 : 0.06);
  }

  setMode(mode: AlienAudioMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    if (this.running && this.ctx) {
      this.applyCueGateLevels(this.ctx.currentTime);
    }
    this.emit();
  }

  getConfig(): AlienAudioMixerConfig {
    return { ...this.config };
  }

  getActivitySnapshot(): AlienAudioActivitySnapshot {
    return {
      running: this.running,
      breathLevel: this.smoothBreath,
      coherenceLevel: this.smoothLock,
      lastTurnaroundAtMs: this.lastTurnaroundAtMs,
      lastTurnaroundCrest: this.lastTurnaroundCrest,
      lastSyncAtMs: this.lastSyncAtMs,
      lastHeartbeatAtMs: this.lastHeartbeatAtMs,
      ambientMood: this.currentAmbientMood,
      ambientChordName: this.currentChordName,
      lastMusicStepAtMs: this.lastMusicStepAtMs
    };
  }

  shuffleAmbientGroove() {
    this.loopEngine.shufflePattern();
    this.ambientPrimed = false;
    this.lastAmbientZone = -1;
    if (this.running && this.ctx && this.config.ambientMusicEnabled) {
      const now = this.ctx.currentTime;
      this.ambientPrimed = true;
      this.lastAmbientZone = 0;
      this.lastAmbientStepAt = now;
      this.scheduleAmbientStep(now, Math.max(0.25, this.config.ambientMusicVolume), 0, true);
    }
    this.emit();
  }

  subscribe(fn: (active: boolean, volume: number, mode: AlienAudioMode) => void): () => void {
    this.legacyListeners.add(fn);
    fn(this.running, this.config.masterVolume, this.mode);
    return () => {
      this.legacyListeners.delete(fn);
    };
  }

  subscribeConfig(fn: (cfg: AlienAudioMixerConfig, active: boolean) => void): () => void {
    this.configListeners.add(fn);
    fn({ ...this.config }, this.running);
    return () => {
      this.configListeners.delete(fn);
    };
  }

  private emit() {
    const snap = { ...this.config };
    this.legacyListeners.forEach((fn) => fn(this.running, snap.masterVolume, this.mode));
    this.configListeners.forEach((fn) => fn(snap, this.running));
  }

  setVolume(vol: number) {
    this.updateConfig({ masterVolume: clamp(vol, 0.05, 1.0) });
  }

  updateConfig(partial: Partial<AlienAudioMixerConfig>): AlienAudioMixerConfig {
    const prevNoise = this.config.noiseModel;
    const prevStyle = this.config.ambientMusicStyle;
    const prevPad = this.config.ambientPadLoop;
    const prevBass = this.config.ambientBassLoop;
    const prevMelody = this.config.ambientMelodyLoop;
    this.config = clampAlienAudioMixerConfig(this.config, partial);
    persistMixerConfig(this.config);

    if (!this.syncingExternal && partial.masterVolume !== undefined) {
      this.syncingExternal = true;
      try {
        sensoryCueEngine.updateConfig({ masterVolume: this.config.masterVolume });
      } finally {
        this.syncingExternal = false;
      }
    }
    this.syncHeartbeatEngineFromConfig(partial);

    if (this.running && this.ctx) {
      const now = this.ctx.currentTime;
      const blindLocked = audioArbiter.isBlindTrialLocked();
      const rawSources = this.buildModSourceSnapshot(this.latestTelemetry);
      this.modOffsets = computeClampedModMatrixOffsets(
        this.config.modMatrix ?? EMPTY_MOD_MATRIX,
        rawSources,
        blindLocked,
        this.latestTelemetry?.signalQualityGate ?? 1,
        this.modOffsets
      );
      if (this.masterGain) {
        this.applyEffectiveMasterGain(now);
      }
      this.applySpaceAndTapeParameters(now);
      this.updateTapeDelaySync(now);
      this.applyBinauralUnderlayer(now);
      this.applyAutonomicEq(now);
      if (this.config.noiseModel !== prevNoise || this.config.noiseModel !== this.activeNoiseModel) {
        this.applyNoiseModel(this.config.noiseModel);
      }
      if (
        this.config.ambientMusicEnabled &&
        (this.config.ambientMusicStyle !== prevStyle ||
          this.config.ambientPadLoop !== prevPad ||
          this.config.ambientBassLoop !== prevBass ||
          this.config.ambientMelodyLoop !== prevMelody)
      ) {
        this.ambientPrimed = false;
        this.lastAmbientZone = -1;
      }
      this.applyDroneParameters(now);
      this.applyBreathShape(now);
      this.applyAmbientBusShape(now);
      this.applyCueGateLevels(now);
      this.preloadActiveSampleCues();
      this.preloadActiveInstrumentSamples();
    }

    this.emit();
    return { ...this.config };
  }

  resetConfig(): AlienAudioMixerConfig {
    return this.updateConfig({ ...DEFAULT_ALIEN_AUDIO_MIXER_CONFIG });
  }

  start(chamber: AlienChamberId): boolean {
    this.chamber = chamber;
    if (audioArbiter.isMuted()) {
      audioArbiter.setMuted(false);
    }
    if (this.running && this.ctx) {
      this.ctx.resume().catch(() => {});
      return true;
    }

    const ctx = createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;
    ctx.resume().catch(() => {});

    if (!this.unregisterArbiter) {
      this.unregisterArbiter = audioArbiter.register(
        CHANNEL_ID,
        'SOUNDSCAPE',
        () => this.stop(),
        { label: 'Sound Studio' }
      );
    }
    audioArbiter.claim(CHANNEL_ID, 'SOUNDSCAPE');
    this.sessionFadeFactor = 1.0;

    if (!this.syncingExternal) {
      this.syncingExternal = true;
      try {
        if (Math.abs(sensoryCueEngine.getConfig().masterVolume - this.config.masterVolume) > 0.015) {
          sensoryCueEngine.updateConfig({ masterVolume: this.config.masterVolume });
        }
        const preset = this.mapTimbreToHeartbeatPreset(this.config.heartbeatTimbre);
        if (preset) {
          heartbeatAudioEngine.applyPreset(preset);
          heartbeatAudioEngine.updateConfig({
            enabled: true,
            volume: clamp(this.config.heartbeatVolume, 0.05, 1.0)
          });
        }
      } finally {
        this.syncingExternal = false;
      }
    }

    const now = ctx.currentTime;
    this.persistentNodes = [];
    this.activeAmbientSteps = [];

    // 1. Pre-limiter 3-Band Autonomic EQ -> Soft Clipper -> Transparent Peak Safety Limiter (-2.5 dB)
    const mixPreEqBus = ctx.createGain();
    mixPreEqBus.gain.setValueAtTime(1.0, now);

    const eqLow = ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.setValueAtTime(140, now);
    eqLow.gain.setValueAtTime(0, now);

    const eqMid = ctx.createBiquadFilter();
    eqMid.type = 'peaking';
    eqMid.frequency.setValueAtTime(620, now);
    eqMid.Q.setValueAtTime(0.65, now);
    eqMid.gain.setValueAtTime(0, now);

    const eqHigh = ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.setValueAtTime(2400, now);
    eqHigh.gain.setValueAtTime(0, now);

    const softClip = ctx.createWaveShaper();
    softClip.curve = buildSoftLimiterClipCurve();

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-2.5, now);
    limiter.knee.setValueAtTime(6, now);
    limiter.ratio.setValueAtTime(6.0, now);
    limiter.attack.setValueAtTime(0.008, now);
    limiter.release.setValueAtTime(0.18, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0005, now);
    masterGain.gain.setTargetAtTime(
      Math.max(0.0001, this.config.masterVolume * 0.88 * audioArbiter.getSoundscapeDuckFactor()),
      now,
      0.08
    );

    mixPreEqBus.connect(eqLow);
    eqLow.connect(eqMid);
    eqMid.connect(eqHigh);
    eqHigh.connect(softClip);
    softClip.connect(limiter);
    limiter.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.mixPreEqBus = mixPreEqBus;
    this.eqLow = eqLow;
    this.eqMid = eqMid;
    this.eqHigh = eqHigh;
    this.softClipNode = softClip;
    this.safetyBus = limiter;
    this.masterGain = masterGain;

    // 2. Acoustic Space Designer: Pre-Delay -> Dual Crossfading Early-Room IR (<= 1.8 s) + 6-Ch Decoupled Moorer Combs
    const wetBus = ctx.createGain();
    wetBus.gain.setValueAtTime(1.0, now);
    const wetHpf = ctx.createBiquadFilter();
    wetHpf.type = 'highpass';
    wetHpf.frequency.setValueAtTime(85, now);
    wetHpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, now);
    const mudTrim = ctx.createBiquadFilter();
    mudTrim.type = 'peaking';
    mudTrim.frequency.setValueAtTime(210, now);
    mudTrim.Q.setValueAtTime(0.8, now);
    mudTrim.gain.setValueAtTime(-2.5, now);

    const preDelayNode = ctx.createDelay(0.20);
    preDelayNode.delayTime.setValueAtTime(
      clamp((this.config.reverbPreDelayMs ?? 22) / 1000, 0, 0.12),
      now
    );

    const initialSpace = this.config.reverbSpace ?? 'velvet_hall';
    const initialIr = this.getOrBuildEarlyRoomIR(ctx, initialSpace);
    const convA = ctx.createConvolver();
    convA.buffer = initialIr;
    const convB = ctx.createConvolver();
    convB.buffer = initialIr;
    const earlyGainA = ctx.createGain();
    earlyGainA.gain.setValueAtTime(0.68, now);
    const earlyGainB = ctx.createGain();
    earlyGainB.gain.setValueAtTime(0.0, now);

    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(this.config.reverbMix * 0.55, now);

    wetBus.connect(wetHpf);
    wetHpf.connect(mudTrim);
    mudTrim.connect(preDelayNode);
    preDelayNode.connect(convA);
    preDelayNode.connect(convB);
    convA.connect(earlyGainA);
    convB.connect(earlyGainB);
    earlyGainA.connect(wetGain);
    earlyGainB.connect(wetGain);

    // 6-line Decoupled 1x1 Moorer Parallel Damped Comb Tail (zero off-diagonal DFS cycle coupling; strictly passive DAMPED_LOOP_Q_DB filters)
    const combDelays = MOORER_COMB_DELAYS_SEC.map((d) => {
      const dn = ctx.createDelay(0.25);
      dn.delayTime.setValueAtTime(d, now);
      return dn;
    });
    const combHpfs = MOORER_COMB_DELAYS_SEC.map(() => {
      const f = ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.setValueAtTime(55, now);
      f.Q.setValueAtTime(DAMPED_LOOP_Q_DB, now);
      return f;
    });
    const combLpfs = MOORER_COMB_DELAYS_SEC.map(() => {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(4500, now);
      f.Q.setValueAtTime(DAMPED_LOOP_Q_DB, now);
      return f;
    });
    const fdnSumIn = ctx.createGain();
    fdnSumIn.gain.setValueAtTime(0.24, now);
    preDelayNode.connect(fdnSumIn);
    earlyGainA.connect(fdnSumIn);
    earlyGainB.connect(fdnSumIn);

    const fdnFbGains: GainNode[] = [];
    const fdnModGains: GainNode[] = [];
    const fdnLfoOscs: OscillatorNode[] = [];
    const combOutPans: StereoPannerNode[] = [];
    const combPanPositions = [-0.66, 0.66, -0.38, 0.38, -0.52, 0.52];
    const fdnOutGain = ctx.createGain();
    fdnOutGain.gain.setValueAtTime(0.19, now);
    const targetDecaySec = this.config.reverbDecaySec ?? 5.6;

    for (let i = 0; i < MOORER_COMB_DELAYS_SEC.length; i++) {
      fdnSumIn.connect(combDelays[i]);
      combDelays[i].connect(combHpfs[i]);
      combHpfs[i].connect(combLpfs[i]);

      // Gentle modulation softens metallic comb modes without cross-channel coupling
      const modOsc = ctx.createOscillator();
      modOsc.type = 'sine';
      modOsc.frequency.setValueAtTime(0.09 + i * 0.037, now);
      const modGain = ctx.createGain();
      modGain.gain.setValueAtTime(0.00038, now);
      modOsc.connect(modGain);
      modGain.connect(combDelays[i].delayTime);
      modOsc.start(now);
      fdnLfoOscs.push(modOsc);
      fdnModGains.push(modGain);

      // Strict diagonal 1x1 self-feedback (zero cross-channel edges)
      const gNode = ctx.createGain();
      gNode.gain.setValueAtTime(
        computeHadamardFdnFeedback(targetDecaySec, MOORER_COMB_DELAYS_SEC[i]),
        now
      );
      combLpfs[i].connect(gNode);
      gNode.connect(combDelays[i]);
      fdnFbGains.push(gNode);

      const panNode = ctx.createStereoPanner();
      panNode.pan.setValueAtTime(combPanPositions[i] ?? 0, now);
      combLpfs[i].connect(panNode);
      panNode.connect(fdnOutGain);
      combOutPans.push(panNode);
    }
    fdnOutGain.connect(wetGain);
    wetGain.connect(mixPreEqBus);

    // 100%-Wet Shimmer Bus (+12 st ghost partials -> HPF -> LPF -> preDelay)
    const shimmerBus = ctx.createGain();
    shimmerBus.gain.setValueAtTime(1.0, now);
    const shimHpf = ctx.createBiquadFilter();
    shimHpf.type = 'highpass';
    shimHpf.frequency.setValueAtTime(260, now);
    shimHpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, now);
    const shimLpf = ctx.createBiquadFilter();
    shimLpf.type = 'lowpass';
    shimLpf.frequency.setValueAtTime(2400, now);
    shimLpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, now);
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(clamp(this.config.shimmerSend ?? 0, 0, 1) * 0.48, now);
    shimmerBus.connect(shimHpf);
    shimHpf.connect(shimLpf);
    shimLpf.connect(shimmerGain);
    shimmerGain.connect(preDelayNode);

    this.wetBus = wetBus;
    this.wetHpf = wetHpf;
    this.wetGain = wetGain;
    this.preDelayNode = preDelayNode;
    this.earlyConvA = convA;
    this.earlyConvB = convB;
    this.earlyGainA = earlyGainA;
    this.earlyGainB = earlyGainB;
    this.activeEarlySlot = 'A';
    this.activeReverbSpace = initialSpace;
    this.fdnFbGains = fdnFbGains;
    this.fdnHpfNodes = combHpfs;
    this.fdnLpfNodes = combLpfs;
    this.fdnLfoOscs = fdnLfoOscs;
    this.fdnOutPans = combOutPans;
    this.shimmerBus = shimmerBus;
    this.shimmerGain = shimmerGain;

    // 2b. Dedicated Breath-Following Analog Tape Ambient Bus
    const ambientBusIn = ctx.createGain();
    ambientBusIn.gain.setValueAtTime(1.0, now);
    const ambientWarmthShaper = ctx.createWaveShaper();
    ambientWarmthShaper.curve = buildSoftTapeSaturationCurve();
    ambientWarmthShaper.oversample = '2x';
    const ambientBreathLpf = ctx.createBiquadFilter();
    ambientBreathLpf.type = 'lowpass';
    ambientBreathLpf.frequency.setValueAtTime(1100, now);
    ambientBreathLpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, now);
    const ambientBreathGain = ctx.createGain();
    ambientBreathGain.gain.setValueAtTime(0.85, now);
    const ambientDryGain = ctx.createGain();
    ambientDryGain.gain.setValueAtTime(0.72, now);
    const ambientWetSend = ctx.createGain();
    ambientWetSend.gain.setValueAtTime(0.68, now);

    ambientBusIn.connect(ambientWarmthShaper);
    ambientWarmthShaper.connect(ambientBreathLpf);
    ambientBreathLpf.connect(ambientBreathGain);
    ambientBreathGain.connect(ambientDryGain);
    ambientDryGain.connect(mixPreEqBus);
    ambientBreathGain.connect(ambientWetSend);
    ambientWetSend.connect(this.wetBus);

    this.ambientBusIn = ambientBusIn;
    this.ambientWarmthShaper = ambientWarmthShaper;
    this.ambientBreathLpf = ambientBreathLpf;
    this.ambientBreathGain = ambientBreathGain;
    this.ambientDryGain = ambientDryGain;
    this.ambientWetSend = ambientWetSend;

    // 2c. Dual-Bank Isolated Doppler-Free Stereo Ping-Pong Analog Tape Echo
    const initialFb = clamp(this.config.tapeEchoFeedback ?? 0.30, 0.1, 0.52);
    const initialToneHz = clamp(this.config.tapeToneHz ?? 1180, 600, 2400);

    const tapeSend = ctx.createGain();
    tapeSend.gain.setValueAtTime(0.36, now);
    const tapeBankAGain = ctx.createGain();
    tapeBankAGain.gain.setValueAtTime(1.0, now);
    const tapeBankBGain = ctx.createGain();
    tapeBankBGain.gain.setValueAtTime(0.0, now);
    const tapeOutAL = ctx.createGain();
    tapeOutAL.gain.setValueAtTime(1.0, now);
    const tapeOutAR = ctx.createGain();
    tapeOutAR.gain.setValueAtTime(1.0, now);
    const tapeOutBL = ctx.createGain();
    tapeOutBL.gain.setValueAtTime(0.0, now);
    const tapeOutBR = ctx.createGain();
    tapeOutBR.gain.setValueAtTime(0.0, now);

    const tapeDelayL = ctx.createDelay(2.0);
    tapeDelayL.delayTime.setValueAtTime(0.54, now);
    const tapeDelayR = ctx.createDelay(2.0);
    tapeDelayR.delayTime.setValueAtTime(0.78, now);
    const tapeDelayLB = ctx.createDelay(2.0);
    tapeDelayLB.delayTime.setValueAtTime(0.54, now);
    const tapeDelayRB = ctx.createDelay(2.0);
    tapeDelayRB.delayTime.setValueAtTime(0.78, now);

    const tapeLpf = ctx.createBiquadFilter();
    tapeLpf.type = 'lowpass';
    tapeLpf.frequency.setValueAtTime(initialToneHz, now);
    tapeLpf.Q.setValueAtTime(DAMPED_LOOP_Q_DB, now);
    const tapeLpfB = ctx.createBiquadFilter();
    tapeLpfB.type = 'lowpass';
    tapeLpfB.frequency.setValueAtTime(initialToneHz, now);
    tapeLpfB.Q.setValueAtTime(DAMPED_LOOP_Q_DB, now);

    const tapeHpfA = ctx.createBiquadFilter();
    tapeHpfA.type = 'highpass';
    tapeHpfA.frequency.setValueAtTime(75, now);
    tapeHpfA.Q.setValueAtTime(DAMPED_LOOP_Q_DB, now);
    const tapeHpfB = ctx.createBiquadFilter();
    tapeHpfB.type = 'highpass';
    tapeHpfB.frequency.setValueAtTime(75, now);
    tapeHpfB.Q.setValueAtTime(DAMPED_LOOP_Q_DB, now);

    const tapeFb = ctx.createGain();
    tapeFb.gain.setValueAtTime(initialFb, now);
    const tapeFbB = ctx.createGain();
    tapeFbB.gain.setValueAtTime(initialFb, now);

    const tapePanL = ctx.createStereoPanner();
    tapePanL.pan.setValueAtTime(-0.64, now);
    const tapePanR = ctx.createStereoPanner();
    tapePanR.pan.setValueAtTime(0.64, now);
    const tapeWetTap = ctx.createGain();
    tapeWetTap.gain.setValueAtTime(0.36, now);

    const tapeWowLfo = ctx.createOscillator();
    tapeWowLfo.type = 'sine';
    tapeWowLfo.frequency.setValueAtTime(0.23, now);
    const tapeWowGain = ctx.createGain();
    tapeWowGain.gain.setValueAtTime(0.0004 + clamp(this.config.tapeWowDepth ?? 0.25, 0, 1) * 0.0042, now);
    tapeWowLfo.connect(tapeWowGain);
    tapeWowGain.connect(tapeDelayL.delayTime);
    tapeWowGain.connect(tapeDelayR.delayTime);
    tapeWowGain.connect(tapeDelayLB.delayTime);
    tapeWowGain.connect(tapeDelayRB.delayTime);
    tapeWowLfo.start(now);

    tapeSend.connect(tapeBankAGain);
    tapeBankAGain.connect(tapeDelayL);
    tapeDelayL.connect(tapeLpf);
    tapeLpf.connect(tapeOutAL);
    tapeOutAL.connect(tapePanL);
    tapeLpf.connect(tapeDelayR);
    tapeDelayR.connect(tapeOutAR);
    tapeOutAR.connect(tapePanR);
    tapeDelayR.connect(tapeFb);
    tapeFb.connect(tapeHpfA);
    tapeHpfA.connect(tapeDelayL);

    tapeSend.connect(tapeBankBGain);
    tapeBankBGain.connect(tapeDelayLB);
    tapeDelayLB.connect(tapeLpfB);
    tapeLpfB.connect(tapeOutBL);
    tapeOutBL.connect(tapePanL);
    tapeLpfB.connect(tapeDelayRB);
    tapeDelayRB.connect(tapeOutBR);
    tapeOutBR.connect(tapePanR);
    tapeDelayRB.connect(tapeFbB);
    tapeFbB.connect(tapeHpfB);
    tapeHpfB.connect(tapeDelayLB);

    tapePanL.connect(mixPreEqBus);
    tapePanL.connect(tapeWetTap);
    tapePanR.connect(mixPreEqBus);
    tapePanR.connect(tapeWetTap);
    tapeWetTap.connect(this.wetBus);

    this.tapeSendGain = tapeSend;
    this.tapeDelayL = tapeDelayL;
    this.tapeDelayR = tapeDelayR;
    this.tapeDelayLB = tapeDelayLB;
    this.tapeDelayRB = tapeDelayRB;
    this.tapeBankAGain = tapeBankAGain;
    this.tapeBankBGain = tapeBankBGain;
    this.tapeOutAL = tapeOutAL;
    this.tapeOutAR = tapeOutAR;
    this.tapeOutBL = tapeOutBL;
    this.tapeOutBR = tapeOutBR;
    this.activeTapeBank = 'A';
    this.activeTapeDelayLSec = 0.54;
    this.activeTapeDelayRSec = 0.78;
    this.tapeLpf = tapeLpf;
    this.tapeLpfB = tapeLpfB;
    this.tapeHpfA = tapeHpfA;
    this.tapeHpfB = tapeHpfB;
    this.tapeFeedback = tapeFb;
    this.tapeFeedbackB = tapeFbB;
    this.tapePanL = tapePanL;
    this.tapePanR = tapePanR;
    this.tapeWetTap = tapeWetTap;
    this.tapeWowLfo = tapeWowLfo;
    this.tapeWowGain = tapeWowGain;

    // Channel FX send gates so muting Ambient immediately silences in-flight 8-10s sends
    const ambientGateInit = this.config.ambientMusicEnabled ? 1.0 : 0.0;
    const ambientWetGate = ctx.createGain();
    ambientWetGate.gain.setValueAtTime(ambientGateInit, now);
    ambientWetGate.connect(this.wetBus);
    const ambientShimmerGate = ctx.createGain();
    ambientShimmerGate.gain.setValueAtTime(ambientGateInit, now);
    ambientShimmerGate.connect(this.shimmerBus);
    const ambientTapeGate = ctx.createGain();
    ambientTapeGate.gain.setValueAtTime(ambientGateInit, now);
    ambientTapeGate.connect(this.tapeSendGain);
    this.ambientWetGate = ambientWetGate;
    this.ambientShimmerGate = ambientShimmerGate;
    this.ambientTapeGate = ambientTapeGate;

    const blindInit = audioArbiter.isBlindTrialLocked();
    const syncInit = !blindInit && this.config.syncTimbre !== 'off' && this.config.syncVolume > 0.005 ? 1.0 : 0.0001;
    const syncDryGate = ctx.createGain();
    syncDryGate.gain.setValueAtTime(syncInit, now);
    syncDryGate.connect(mixPreEqBus);
    const syncWetGate = ctx.createGain();
    syncWetGate.gain.setValueAtTime(syncInit, now);
    syncWetGate.connect(this.wetBus);
    const syncShimmerGate = ctx.createGain();
    syncShimmerGate.gain.setValueAtTime(syncInit, now);
    syncShimmerGate.connect(this.shimmerBus);
    const syncTapeGate = ctx.createGain();
    syncTapeGate.gain.setValueAtTime(syncInit, now);
    syncTapeGate.connect(this.tapeSendGain);
    this.syncDryGate = syncDryGate;
    this.syncWetGate = syncWetGate;
    this.syncShimmerGate = syncShimmerGate;
    this.syncTapeGate = syncTapeGate;

    const turnInit = !blindInit && this.config.turnaroundTimbre !== 'off' && this.config.turnaroundVolume > 0.005 ? 1.0 : 0.0001;
    const turnaroundDryGate = ctx.createGain();
    turnaroundDryGate.gain.setValueAtTime(turnInit, now);
    turnaroundDryGate.connect(mixPreEqBus);
    const turnaroundWetGate = ctx.createGain();
    turnaroundWetGate.gain.setValueAtTime(turnInit, now);
    turnaroundWetGate.connect(this.wetBus);
    const turnaroundShimmerGate = ctx.createGain();
    turnaroundShimmerGate.gain.setValueAtTime(turnInit, now);
    turnaroundShimmerGate.connect(this.shimmerBus);
    const turnaroundTapeGate = ctx.createGain();
    turnaroundTapeGate.gain.setValueAtTime(turnInit, now);
    turnaroundTapeGate.connect(this.tapeSendGain);
    this.turnaroundDryGate = turnaroundDryGate;
    this.turnaroundWetGate = turnaroundWetGate;
    this.turnaroundShimmerGate = turnaroundShimmerGate;
    this.turnaroundTapeGate = turnaroundTapeGate;

    const hbInit = !blindInit && (this.config.heartbeatTimbre !== 'off' || this.mode === 'pulse') && this.config.heartbeatVolume > 0.005 ? 1.0 : 0.0001;
    const heartbeatDryGate = ctx.createGain();
    heartbeatDryGate.gain.setValueAtTime(hbInit, now);
    heartbeatDryGate.connect(mixPreEqBus);
    this.heartbeatDryGate = heartbeatDryGate;

    // 3. Dedicated Breath Wave Bus (38 Hz HPF + smooth dual-pole LPF cascade + Stereo Orbit)
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.setValueAtTime(38, now);
    hpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, now);

    const lpf1 = ctx.createBiquadFilter();
    lpf1.type = 'lowpass';
    lpf1.frequency.setValueAtTime(380, now);
    lpf1.Q.setValueAtTime(BUTTERWORTH_Q_DB, now);

    const lpf2 = ctx.createBiquadFilter();
    lpf2.type = 'lowpass';
    lpf2.frequency.setValueAtTime(380, now);
    lpf2.Q.setValueAtTime(BUTTERWORTH_Q_DB, now);

    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, now);

    const breathOrbitPanner = ctx.createStereoPanner();
    breathOrbitPanner.pan.setValueAtTime(0, now);

    const breathWetSend = ctx.createGain();
    breathWetSend.gain.setValueAtTime(0.20, now);

    hpf.connect(lpf1);
    lpf1.connect(lpf2);
    lpf2.connect(bGain);
    bGain.connect(breathOrbitPanner);
    breathOrbitPanner.connect(mixPreEqBus);
    breathOrbitPanner.connect(breathWetSend);
    breathWetSend.connect(this.wetBus);

    this.breathHpf = hpf;
    this.breathLpf1 = lpf1;
    this.breathLpf2 = lpf2;
    this.breathGain = bGain;
    this.breathOrbitPanner = breathOrbitPanner;
    this.breathWetSend = breathWetSend;
    this.samples.attach(ctx, hpf, mixPreEqBus, this.wetBus);
    this.placeGain = ctx.createGain();
    this.placeGain.gain.setValueAtTime(0.0001, now);
    // Every place is kept inside the band of a calm voice: no rumble below it, nothing shrill above
    const placeLow = ctx.createBiquadFilter();
    placeLow.type = 'highpass';
    placeLow.frequency.setValueAtTime(140, now);
    const placeHigh = ctx.createBiquadFilter();
    placeHigh.type = 'lowpass';
    placeHigh.frequency.setValueAtTime(4000, now);
    this.placeGain.connect(placeLow);
    placeLow.connect(placeHigh);
    placeHigh.connect(mixPreEqBus);
    this.places.attach(ctx, this.placeGain, placeLow, this.wetBus);
    this.activeNoiseModel = 'off';
    this.applyNoiseModel(this.config.noiseModel);

    // 4. Dedicated Tunable Polyvagal Vocal-Humming Drone Bus + Acoustic Sustained Drone Bus
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc3 = ctx.createOscillator();
    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    const g3 = ctx.createGain();

    const formant = ctx.createBiquadFilter();
    formant.type = 'peaking';
    formant.frequency.setValueAtTime(this.config.rootPitchHz * 2.2, now);
    formant.Q.setValueAtTime(2.2, now);
    formant.gain.setValueAtTime(4.5, now);

    const dLpf = ctx.createBiquadFilter();
    dLpf.type = 'lowpass';
    dLpf.frequency.setValueAtTime(460, now);
    dLpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, now);

    const dGain = ctx.createGain();
    dGain.gain.setValueAtTime(0.0001, now);

    const acousticDroneBus = ctx.createGain();
    acousticDroneBus.gain.setValueAtTime(1.0, now);

    const droneWetSend = ctx.createGain();
    droneWetSend.gain.setValueAtTime(0.36, now);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.15, now);
    const lfoG = ctx.createGain();
    lfoG.gain.setValueAtTime(0.35, now);
    lfo.connect(lfoG);
    lfoG.connect(osc1.frequency);

    osc1.connect(g1);
    osc2.connect(g2);
    osc3.connect(g3);
    g1.connect(formant);
    g2.connect(formant);
    g3.connect(formant);
    formant.connect(dLpf);
    dLpf.connect(dGain);
    acousticDroneBus.connect(dGain);
    dGain.connect(mixPreEqBus);
    dGain.connect(droneWetSend);
    droneWetSend.connect(this.wetBus);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    lfo.start(now);

    this.droneOsc1 = osc1;
    this.droneOsc2 = osc2;
    this.droneOsc3 = osc3;
    this.droneG1 = g1;
    this.droneG2 = g2;
    this.droneG3 = g3;
    this.droneLfo = lfo;
    this.droneLfoGain = lfoG;
    this.droneFormant = formant;
    this.droneLpf = dLpf;
    this.droneGain = dGain;
    const droneWetGate = ctx.createGain();
    droneWetGate.gain.setValueAtTime(1.0, now);
    droneWetGate.connect(this.wetBus);
    const droneShimmerGate = ctx.createGain();
    droneShimmerGate.gain.setValueAtTime(1.0, now);
    droneShimmerGate.connect(this.shimmerBus);

    this.acousticDroneBus = acousticDroneBus;
    this.droneWetGate = droneWetGate;
    this.droneShimmerGate = droneShimmerGate;
    this.lastAcousticDroneAt = now - 10;

    // 5. Safety-Gated Subtle Binaural & Earth Resonance Layer (<= -22.5 dBFS)
    const binOscL = ctx.createOscillator();
    const binOscR = ctx.createOscillator();
    binOscL.type = 'sine';
    binOscR.type = 'sine';
    const baseCarrier = foldHzToRange(this.getActiveRootPitch(), 96, 192);
    binOscL.frequency.setValueAtTime(baseCarrier - 3.5, now);
    binOscR.frequency.setValueAtTime(baseCarrier + 3.5, now);
    const binPanL = ctx.createStereoPanner();
    binPanL.pan.setValueAtTime(-0.85, now);
    const binPanR = ctx.createStereoPanner();
    binPanR.pan.setValueAtTime(0.85, now);
    const binFilter = ctx.createBiquadFilter();
    binFilter.type = 'lowpass';
    binFilter.frequency.setValueAtTime(420, now);
    binFilter.Q.setValueAtTime(BUTTERWORTH_Q_DB, now);
    const binGain = ctx.createGain();
    binGain.gain.setValueAtTime(0.0001, now);
    binOscL.connect(binPanL);
    binOscR.connect(binPanR);
    binPanL.connect(binFilter);
    binPanR.connect(binFilter);
    binFilter.connect(binGain);
    binGain.connect(mixPreEqBus);
    binOscL.start(now);
    binOscR.start(now);
    this.binOscL = binOscL;
    this.binOscR = binOscR;
    this.binPanL = binPanL;
    this.binPanR = binPanR;
    this.binFilter = binFilter;
    this.binGain = binGain;

    this.persistentNodes.push(
      mixPreEqBus,
      eqLow,
      eqMid,
      eqHigh,
      softClip,
      limiter,
      masterGain,
      wetBus,
      wetHpf,
      mudTrim,
      preDelayNode,
      convA,
      convB,
      earlyGainA,
      earlyGainB,
      wetGain,
      fdnSumIn,
      fdnOutGain,
      ...combDelays,
      ...combHpfs,
      ...combLpfs,
      ...fdnFbGains,
      ...fdnModGains,
      ...fdnLfoOscs,
      ...combOutPans,
      shimmerBus,
      shimHpf,
      shimLpf,
      shimmerGain,
      ambientBusIn,
      ambientWarmthShaper,
      ambientBreathLpf,
      ambientBreathGain,
      ambientDryGain,
      ambientWetSend,
      tapeSend,
      tapeBankAGain,
      tapeBankBGain,
      tapeOutAL,
      tapeOutAR,
      tapeOutBL,
      tapeOutBR,
      tapeDelayL,
      tapeDelayR,
      tapeDelayLB,
      tapeDelayRB,
      tapeLpf,
      tapeLpfB,
      tapeHpfA,
      tapeHpfB,
      tapeFb,
      tapeFbB,
      tapePanL,
      tapePanR,
      tapeWetTap,
      tapeWowLfo,
      tapeWowGain,
      ambientWetGate,
      ambientShimmerGate,
      ambientTapeGate,
      syncDryGate,
      syncWetGate,
      syncShimmerGate,
      syncTapeGate,
      turnaroundDryGate,
      turnaroundWetGate,
      turnaroundShimmerGate,
      turnaroundTapeGate,
      heartbeatDryGate,
      hpf,
      lpf1,
      lpf2,
      bGain,
      breathOrbitPanner,
      breathWetSend,
      osc1,
      osc2,
      osc3,
      g1,
      g2,
      g3,
      formant,
      dLpf,
      dGain,
      acousticDroneBus,
      droneWetSend,
      lfo,
      lfoG,
      droneWetGate,
      droneShimmerGate,
      binOscL,
      binOscR,
      binPanL,
      binPanR,
      binFilter,
      binGain
    );

    this.sessionStartedAtSec = now;
    this.modOffsets = { ...EMPTY_MOD_OFFSETS };
    this.prevBreathVal = 0.5;
    this.breathRising = true;
    this.breathCycleCount = 0;
    this.breathPrimed = false;
    this.prevBreathPhaseRad = null;
    this.loopEngine.reset();
    this.ambientPrimed = false;
    this.lastAmbientZone = -1;
    this.lastAmbientStepAt = now;
    this.currentAnchorHz = foldHzToRange(this.getActiveRootPitch(), 110, 215);
    this.currentChordRootRatio = 1;
    this.currentChordName = this.loopEngine.getCurrentState().currentChordName;
    this.currentAmbientMood = 'open_stillness';
    this.lastMusicStepAtMs = 0;
    this.lastTurnChimeAt = now - 2.0;
    this.lastWildlifeTurnAt = now - 9.0;
    this.lastWildlifeSyncAt = now - 10.0;
    this.lastSyncSwellAt = now - 3.0;
    this.lastBeatToneAt = now - 0.8;
    this.lastResumeTryAt = now;
    this.breathAuditionUntil = 0;
    this.droneAuditionUntil = 0;
    this.ambientAuditionUntil = 0;

    this.running = true;
    this.applySpaceAndTapeParameters(now);
    this.applyCueGateLevels(now);
    this.applyBinauralUnderlayer(now);
    this.applyAutonomicEq(now);
    this.applyDroneParameters(now);
    this.applyBreathShape(now);
    this.applyAmbientBusShape(now);
    this.preloadActiveSampleCues();
    this.preloadActiveInstrumentSamples();
    if (this.scene) this.openScene(ctx, this.scene);
    this.arrivalAt = -1000;
    this.lastMelodyAt = 0;
    ctx.resume().catch(() => {});
    this.emit();

    return true;
  }

  stop() {
    const ctx = this.ctx;
    this.running = false;
    const nodesToDisconnect = this.persistentNodes.splice(0, this.persistentNodes.length);
    const stepsToEvict = this.activeAmbientSteps.splice(0, this.activeAmbientSteps.length);
    stepsToEvict.forEach((step) => {
      try {
        step.evict();
      } catch {
        // ignore
      }
    });
    this.samples.detach();
    this.places.detach();
    this.placeGain = null;
    this.breathVoice = null;
    this.instruments.detach();
    audioArbiter.release(CHANNEL_ID);

    if (ctx) {
      const now = ctx.currentTime;
      if (this.masterGain) {
        try {
          this.masterGain.gain.cancelScheduledValues(now);
          this.masterGain.gain.setTargetAtTime(0.0001, now, 0.14);
        } catch {
          // ignore
        }
      }
      const toClose = ctx;
      const nSrc = this.noiseSrc;
      const dOscs = [
        this.droneOsc1,
        this.droneOsc2,
        this.droneOsc3,
        this.droneLfo,
        this.tapeWowLfo,
        this.binOscL,
        this.binOscR,
        ...this.fdnLfoOscs
      ].filter(Boolean) as OscillatorNode[];
      const samplesRef = this.samples;
      const instrumentsRef = this.instruments;
      const cleanupsMap = this.cleanupsByCtx;
      setTimeout(() => {
        try {
          nSrc?.stop();
        } catch {
          // ignore
        }
        dOscs.forEach((o) => {
          try {
            o.stop();
          } catch {
            // ignore
          }
        });
        nodesToDisconnect.forEach((node) => {
          try {
            node.disconnect();
          } catch {
            // ignore
          }
        });
        const pendingCleanups = cleanupsMap.get(toClose);
        if (pendingCleanups) {
          cleanupsMap.delete(toClose);
          pendingCleanups.forEach((fn) => {
            try {
              fn();
            } catch {
              // ignore
            }
          });
        }
        samplesRef.releaseContext(toClose);
        instrumentsRef.releaseContext(toClose);
        toClose.close().catch(() => {});
      }, 450);
    }

    this.ctx = null;
    this.mixPreEqBus = null;
    this.eqLow = null;
    this.eqMid = null;
    this.eqHigh = null;
    this.softClipNode = null;
    this.safetyBus = null;
    this.masterGain = null;
    this.wetBus = null;
    try {
      this.wetHpf?.disconnect();
    } catch {
      // ignore
    }
    this.wetHpf = null;
    this.wetGain = null;
    this.preDelayNode = null;
    this.earlyConvA = null;
    this.earlyConvB = null;
    this.earlyGainA = null;
    this.earlyGainB = null;
    this.reverbIrCache.clear();
    this.fdnFbGains = [];
    this.fdnHpfNodes = [];
    this.fdnLpfNodes = [];
    this.fdnLfoOscs = [];
    this.fdnOutPans = [];
    this.shimmerBus = null;
    this.shimmerGain = null;
    this.breathOrbitPanner = null;
    this.acousticDroneBus = null;
    try {
      this.ambientWetGate?.disconnect();
      this.ambientShimmerGate?.disconnect();
      this.ambientTapeGate?.disconnect();
      this.droneWetGate?.disconnect();
      this.droneShimmerGate?.disconnect();
      this.syncWetGate?.disconnect();
      this.syncShimmerGate?.disconnect();
      this.syncTapeGate?.disconnect();
      this.turnaroundWetGate?.disconnect();
      this.turnaroundShimmerGate?.disconnect();
      this.turnaroundTapeGate?.disconnect();
      this.breathWetSend?.disconnect();
    } catch {
      // ignore
    }
    this.ambientWetGate = null;
    this.ambientShimmerGate = null;
    this.ambientTapeGate = null;
    this.droneWetGate = null;
    this.droneShimmerGate = null;
    this.syncDryGate = null;
    this.syncWetGate = null;
    this.syncShimmerGate = null;
    this.syncTapeGate = null;
    this.turnaroundDryGate = null;
    this.turnaroundWetGate = null;
    this.turnaroundShimmerGate = null;
    this.turnaroundTapeGate = null;
    this.heartbeatDryGate = null;
    this.breathWetSend = null;
    this.lastUpdateAudioSec = 0;
    this.smoothModSources = {};
    this.transientWetDuckUntilSec = 0;
    this.ambientTapeFeedbackOffset = 0;
    this.binOscL = null;
    this.binOscR = null;
    this.binPanL = null;
    this.binPanR = null;
    this.binFilter = null;
    this.binGain = null;
    try {
      this.ambientBusIn?.disconnect();
      this.ambientWarmthShaper?.disconnect();
      this.ambientBreathLpf?.disconnect();
      this.ambientBreathGain?.disconnect();
      this.ambientDryGain?.disconnect();
      this.ambientWetSend?.disconnect();
      this.tapeSendGain?.disconnect();
      this.tapeBankAGain?.disconnect();
      this.tapeBankBGain?.disconnect();
      this.tapeOutAL?.disconnect();
      this.tapeOutAR?.disconnect();
      this.tapeOutBL?.disconnect();
      this.tapeOutBR?.disconnect();
      this.tapeDelayL?.disconnect();
      this.tapeDelayR?.disconnect();
      this.tapeDelayLB?.disconnect();
      this.tapeDelayRB?.disconnect();
      this.tapeLpf?.disconnect();
      this.tapeLpfB?.disconnect();
      this.tapeHpfA?.disconnect();
      this.tapeHpfB?.disconnect();
      this.tapeFeedback?.disconnect();
      this.tapeFeedbackB?.disconnect();
      this.tapePanL?.disconnect();
      this.tapePanR?.disconnect();
      this.tapeWetTap?.disconnect();
      this.tapeWowLfo?.disconnect();
      this.tapeWowGain?.disconnect();
    } catch {
      // ignore
    }
    this.ambientBusIn = null;
    this.ambientWarmthShaper = null;
    this.ambientBreathLpf = null;
    this.ambientBreathGain = null;
    this.ambientDryGain = null;
    this.ambientWetSend = null;
    this.tapeSendGain = null;
    this.tapeBankAGain = null;
    this.tapeBankBGain = null;
    this.tapeOutAL = null;
    this.tapeOutAR = null;
    this.tapeOutBL = null;
    this.tapeOutBR = null;
    this.tapeDelayL = null;
    this.tapeDelayR = null;
    this.tapeDelayLB = null;
    this.tapeDelayRB = null;
    this.tapeLpf = null;
    this.tapeLpfB = null;
    this.tapeHpfA = null;
    this.tapeHpfB = null;
    this.tapeFeedback = null;
    this.tapeFeedbackB = null;
    this.tapePanL = null;
    this.tapePanR = null;
    this.tapeWetTap = null;
    this.tapeWowLfo = null;
    this.tapeWowGain = null;
    this.ambientPrimed = false;
    this.lastAmbientZone = -1;
    this.noiseSrc = null;
    this.noiseCache.clear();
    this.breathAuditionUntil = 0;
    this.droneAuditionUntil = 0;
    this.ambientAuditionUntil = 0;
    this.breathHpf = null;
    this.breathLpf1 = null;
    this.breathLpf2 = null;
    this.breathGain = null;
    this.activeNoiseModel = 'off';
    this.droneOsc1 = null;
    this.droneOsc2 = null;
    this.droneOsc3 = null;
    this.droneG1 = null;
    this.droneG2 = null;
    this.droneG3 = null;
    this.droneLfo = null;
    this.droneLfoGain = null;
    this.droneFormant = null;
    this.droneLpf = null;
    this.droneGain = null;
    this.horizonIgnited = false;
    this.emit();
  }

  toggle(chamber: AlienChamberId): boolean {
    if (this.running) {
      this.stop();
      return false;
    }
    return this.start(chamber);
  }

  private applyNoiseModel(model: AlienNoiseModel) {
    if (!this.ctx || !this.breathHpf) return;
    if (this.activeNoiseModel === model && (model === 'off' || this.noiseSrc || NATURE_BREATH_MAP[model as AlienNatureBreathModel])) {
      return;
    }

    if (this.noiseSrc) {
      try {
        this.noiseSrc.stop();
        this.noiseSrc.disconnect();
      } catch {
        // ignore
      }
      this.noiseSrc = null;
    }

    this.activeNoiseModel = model;
    if (model === 'off') {
      this.samples.setBreathTrack(null);
      if (this.breathGain) {
        this.breathGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      }
      return;
    }

    const natureBreath = NATURE_BREATH_MAP[model as AlienNatureBreathModel];
    if (natureBreath) {
      this.samples.setBreathTrack(natureBreath.filename);
      return;
    }

    this.samples.setBreathTrack(null);
    const coloredModel = model as Exclude<
      AlienNoiseModel,
      'off' | AlienNatureBreathModel
    >;
    let buf = this.noiseCache.get(coloredModel);
    if (!buf || buf.sampleRate !== this.ctx.sampleRate) {
      buf = buildStereoNoiseBuffer(this.ctx, coloredModel);
      this.noiseCache.set(coloredModel, buf);
    }

    const noiseCtx = this.ctx;
    const src = noiseCtx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.breathHpf);
    let cleaned = false;
    let unregister: (() => void) | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      unregister?.();
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    };
    unregister = this.registerCleanup(noiseCtx, cleanup);
    src.onended = cleanup;
    src.start(noiseCtx.currentTime);
    this.noiseSrc = src;
  }

  private getOrBuildEarlyRoomIR(ctx: AudioContext, space: ReverbSpaceId): AudioBuffer {
    const key = `${ctx.sampleRate}:${space}`;
    let ir = this.reverbIrCache.get(key);
    if (!ir) {
      ir = buildEarlyRoomIR(ctx, space);
      this.reverbIrCache.set(key, ir);
    }
    return ir;
  }

  private applySpaceAndTapeParameters(now: number) {
    if (!this.ctx) return;
    const space = this.config.reverbSpace ?? 'velvet_hall';
    if (
      space !== this.activeReverbSpace &&
      this.earlyConvA &&
      this.earlyConvB &&
      this.earlyGainA &&
      this.earlyGainB
    ) {
      const nextIr = this.getOrBuildEarlyRoomIR(this.ctx, space);
      if (this.activeEarlySlot === 'A') {
        this.earlyConvB.buffer = nextIr;
        this.earlyGainA.gain.setTargetAtTime(0.0001, now, 0.14);
        this.earlyGainB.gain.setTargetAtTime(0.68, now, 0.14);
        this.activeEarlySlot = 'B';
      } else {
        this.earlyConvA.buffer = nextIr;
        this.earlyGainB.gain.setTargetAtTime(0.0001, now, 0.14);
        this.earlyGainA.gain.setTargetAtTime(0.68, now, 0.14);
        this.activeEarlySlot = 'A';
      }
      this.activeReverbSpace = space;
    }

    if (this.preDelayNode) {
      this.preDelayNode.delayTime.setTargetAtTime(
        clamp((this.config.reverbPreDelayMs ?? 22) / 1000, 0, 0.12),
        now,
        0.08
      );
    }
    if (this.wetGain) {
      const duckScale = now < this.transientWetDuckUntilSec ? 0.84 : 1.0;
      const wetLevel = clamp(this.config.reverbMix, 0, 1) * 0.55 * duckScale;
      this.wetGain.gain.setTargetAtTime(wetLevel, now, 0.10);
    }
    if (this.breathWetSend) {
      const natureBreath = NATURE_BREATH_MAP[this.config.noiseModel as AlienNatureBreathModel];
      const breathWet = natureBreath ? clamp(natureBreath.wetSend, 0, 0.45) : 0.20;
      this.breathWetSend.gain.setTargetAtTime(breathWet, now, 0.14);
    }
    if (this.fdnFbGains.length === MOORER_COMB_DELAYS_SEC.length) {
      const targetDecaySec = this.config.reverbDecaySec ?? 5.6;
      for (let i = 0; i < MOORER_COMB_DELAYS_SEC.length; i++) {
        const gFb = computeHadamardFdnFeedback(targetDecaySec, MOORER_COMB_DELAYS_SEC[i]);
        this.fdnFbGains[i].gain.setTargetAtTime(gFb, now, 0.12);
      }
    }
    if (this.fdnOutPans.length === MOORER_COMB_DELAYS_SEC.length) {
      const basePans = [-0.66, 0.66, -0.38, 0.38, -0.52, 0.52];
      const widthMul = clamp(1 + this.modOffsets.stereo_width * 0.45, 0.35, 1.35);
      for (let i = 0; i < this.fdnOutPans.length; i++) {
        this.fdnOutPans[i].pan.setTargetAtTime(
          clamp((basePans[i] ?? 0) * widthMul, -0.92, 0.92),
          now,
          0.18
        );
      }
    }
    const fdnCutoff =
      space === 'stone_chapel'
        ? 5200
        : space === 'intimate_felt'
          ? 2900
          : space === 'infinite_canyon'
            ? 3900
            : 4500;
    for (const lpf of this.fdnLpfNodes) {
      lpf.frequency.setTargetAtTime(fdnCutoff, now, 0.14);
    }
    if (this.shimmerGain) {
      const shimTarget = clamp((this.config.shimmerSend ?? 0) + this.modOffsets.shimmer_send, 0, 1) * 0.48;
      this.shimmerGain.gain.setTargetAtTime(shimTarget, now, 0.14);
    }
    if (this.tapeSendGain) {
      const hasTapeMod = (this.config.modMatrix ?? EMPTY_MOD_MATRIX).some(
        (s) => s.source !== 'off' && Math.abs(s.depth) >= 0.005 && s.target === 'tape_echo_send'
      );
      const hasRecentCue = now < this.transientWetDuckUntilSec + 4.5;
      const sendLevel =
        this.config.ambientTextureLoop === 'off' && !hasTapeMod && !hasRecentCue
          ? 0.0001
          : clamp(0.36 + this.modOffsets.tape_echo_send * 0.28, 0.06, 0.72);
      this.tapeSendGain.gain.setTargetAtTime(sendLevel, now, 0.14);
    }
    if (this.tapeLpf || this.tapeLpfB) {
      const toneHz = clamp((this.config.tapeToneHz ?? 1180) + this.modOffsets.filter_openness * 420, 600, 2400);
      this.tapeLpf?.frequency.setTargetAtTime(toneHz, now, 0.14);
      this.tapeLpfB?.frequency.setTargetAtTime(toneHz, now, 0.14);
    }
    if (this.tapeFeedback || this.tapeFeedbackB) {
      const fb = clamp((this.config.tapeEchoFeedback ?? 0.30) + this.ambientTapeFeedbackOffset, 0.10, 0.52);
      this.tapeFeedback?.gain.setTargetAtTime(fb, now, 0.18);
      this.tapeFeedbackB?.gain.setTargetAtTime(fb, now, 0.18);
    }
    if (this.tapeWowGain) {
      const wowDepth = 0.0004 + clamp(this.config.tapeWowDepth ?? 0.25, 0, 1) * 0.0042;
      this.tapeWowGain.gain.setTargetAtTime(wowDepth, now, 0.16);
    }
    if (this.tapePanL && this.tapePanR) {
      let width = clamp(0.64 + this.modOffsets.stereo_width * 0.22, 0.25, 0.88);
      let bias = 0;
      const spatialMode = this.config.spatialVectorMode ?? 'off';
      if (spatialMode === 'dyadic_converge') {
        const plv = clamp(this.latestTelemetry?.dyadicPlv ?? 0, 0, 1);
        width *= 1 - 0.55 * plv;
      } else if (spatialMode === 'posture_balance') {
        bias = clamp(this.latestTelemetry?.postureTiltBias ?? 0, -1, 1) * 0.22;
      }
      this.tapePanL.pan.setTargetAtTime(clamp(-width + bias, -0.92, 0.2), now, 0.22);
      this.tapePanR.pan.setTargetAtTime(clamp(width + bias, -0.2, 0.92), now, 0.22);
    }
  }

  private updateTapeDelaySync(now: number) {
    if (!this.tapeDelayL || !this.tapeDelayR || !this.tapeDelayLB || !this.tapeDelayRB || !this.tapeBankAGain || !this.tapeBankBGain) {
      return;
    }
    const mode = this.config.echoSyncMode ?? 'free';
    let targetL = 0.54;
    let targetR = 0.78;
    if (mode === 'heart_rr') {
      const sqi = this.latestTelemetry?.signalQualityGate ?? 1;
      const bpm = Math.max(42, this.latestTelemetry?.bpm || 64);
      const rawRrSec = clamp((this.latestTelemetry?.rrIntervalMs ?? 60000 / bpm) / 1000, 0.45, 1.45);
      if (Number.isFinite(sqi) && sqi >= 0.45) {
        this.smoothTapeRrSec += (rawRrSec - this.smoothTapeRrSec) * 0.22;
      }
      const rrSec = clamp(this.smoothTapeRrSec, 0.45, 1.45);
      targetL = clamp(rrSec * 0.5, 0.22, 1.2);
      targetR = clamp(rrSec * 0.75, 0.32, 1.6);
    } else if (mode === 'vascular_ptt') {
      const pttSec = clamp((this.latestTelemetry?.vascularPttMs ?? 240) / 1000, 0.16, 0.48);
      targetL = clamp(pttSec * 1.5, 0.22, 0.85);
      targetR = clamp(pttSec * 2.25, 0.32, 1.25);
    } else if (mode === 'breath_half') {
      targetL = 0.68;
      targetR = 1.02;
    }
    if (Math.abs(targetL - this.activeTapeDelayLSec) <= 0.035 && Math.abs(targetR - this.activeTapeDelayRSec) <= 0.035) {
      return;
    }
    if (now - this.lastTapeSwapSec < 1.8) {
      return;
    }
    this.lastTapeSwapSec = now;
    // Crossfade isolated output taps and inputs after instant delayTime update to avoid Doppler chirp
    if (this.activeTapeBank === 'A') {
      this.tapeDelayLB.delayTime.setValueAtTime(targetL, now);
      this.tapeDelayRB.delayTime.setValueAtTime(targetR, now);
      this.tapeBankAGain.gain.setTargetAtTime(0.0001, now, 0.16);
      this.tapeOutAL?.gain.setTargetAtTime(0.0001, now, 0.16);
      this.tapeOutAR?.gain.setTargetAtTime(0.0001, now, 0.16);
      this.tapeBankBGain.gain.setTargetAtTime(1.0, now, 0.16);
      this.tapeOutBL?.gain.setTargetAtTime(1.0, now, 0.16);
      this.tapeOutBR?.gain.setTargetAtTime(1.0, now, 0.16);
      this.activeTapeBank = 'B';
    } else {
      this.tapeDelayL.delayTime.setValueAtTime(targetL, now);
      this.tapeDelayR.delayTime.setValueAtTime(targetR, now);
      this.tapeBankBGain.gain.setTargetAtTime(0.0001, now, 0.16);
      this.tapeOutBL?.gain.setTargetAtTime(0.0001, now, 0.16);
      this.tapeOutBR?.gain.setTargetAtTime(0.0001, now, 0.16);
      this.tapeBankAGain.gain.setTargetAtTime(1.0, now, 0.16);
      this.tapeOutAL?.gain.setTargetAtTime(1.0, now, 0.16);
      this.tapeOutAR?.gain.setTargetAtTime(1.0, now, 0.16);
      this.activeTapeBank = 'A';
    }
    this.activeTapeDelayLSec = targetL;
    this.activeTapeDelayRSec = targetR;
  }

  private applyBinauralUnderlayer(now: number) {
    if (!this.binOscL || !this.binOscR || !this.binGain) return;
    const mode = this.config.binauralMode ?? 'off';
    const depth = clamp(this.config.binauralDepth ?? 0.35, 0, 1);
    if (mode === 'off' || depth <= 0.005 || this.externalBinauralActive || audioArbiter.isBlindTrialLocked()) {
      this.binGain.gain.setTargetAtTime(0.0001, now, 0.16);
      return;
    }
    let baseBeatHz = 7.0;
    if (mode === 'theta_45') baseBeatHz = 4.5;
    else if (mode === 'bentov_70') baseBeatHz = 7.0;
    else if (mode === 'schumann_783') baseBeatHz = 7.83;
    else if (mode === 'alpha_100') baseBeatHz = 10.0;
    else if (mode === 'coherence_adaptive') baseBeatHz = 10.0 - 5.5 * clamp(this.smoothLock, 0, 1);

    const beatHz = clamp(baseBeatHz + clamp(this.modOffsets.binaural_shift * 2.0, -2.0, 2.0), 2.5, 12.0);
    const carrier = foldHzToRange(this.getActiveRootPitch(), 96, 192);
    this.binOscL.frequency.setTargetAtTime(carrier - beatHz * 0.5, now, 0.25);
    this.binOscR.frequency.setTargetAtTime(carrier + beatHz * 0.5, now, 0.25);
    // Strictly below -22.8 dBFS (<= 0.072 linear)
    const targetGain = Math.min(0.072, depth * 0.072);
    this.binGain.gain.setTargetAtTime(Math.max(0.0001, targetGain), now, 0.22);
  }

  private applyAutonomicEq(now: number) {
    if (!this.eqLow || !this.eqMid || !this.eqHigh) return;
    const mode = this.config.livingToneEq ?? 'soft';
    const warmDrive = clamp(this.modOffsets.warmth_drive, -0.5, 0.5);
    if (mode === 'off') {
      const lowDriveDb = Math.abs(warmDrive) >= 0.005 ? clamp(warmDrive * 2.4, -3.5, 3.5) : 0;
      const midDriveDb = Math.abs(warmDrive) >= 0.005 ? clamp(warmDrive * 1.4, -2.5, 2.5) : 0;
      this.eqLow.gain.setTargetAtTime(lowDriveDb, now, 0.25);
      this.eqMid.gain.setTargetAtTime(midDriveDb, now, 0.25);
      this.eqHigh.gain.setTargetAtTime(0, now, 0.25);
      return;
    }
    const s = mode === 'adaptive' ? 1.0 : 0.55;
    const sceneLow = this.scene ? -7 : 0; // weight sits in the voice, not in the rumble
    const vagal = clamp(this.latestTelemetry?.vagalAirRatio ?? this.smoothLock, 0, 1);
    const exWarmth = clamp(this.config.exhaleWarmth ?? 0.2, 0, 1);
    const lowDb = clamp(((0.5 - vagal) * 2.2 + warmDrive * 2.4) * s, -3.5, 3.5);
    const midDb = clamp((warmDrive * 1.4 - this.smoothLock * 0.6) * s, -2.5, 2.5);
    const highDb = clamp(((vagal - 0.45) * 2.4 - (1 - this.smoothBreath) * exWarmth * 1.8) * s, -3.5, 3.5);
    this.eqLow.gain.setTargetAtTime(lowDb + sceneLow, now, 0.28);
    this.eqMid.gain.setTargetAtTime(midDb, now, 0.28);
    this.eqHigh.gain.setTargetAtTime(highDb, now, 0.28);
  }

  private getSessionArcProgress(now: number): { darken01: number; sleepGain: number; masterFade: number } {
    const el = Math.max(0, now - this.sessionStartedAtSec);
    const arc = this.config.sessionArc ?? 'steady';
    if (arc === 'settle_5m') {
      return { darken01: clamp(el / 300, 0, 1) * 0.45, sleepGain: 1, masterFade: 1 };
    }
    if (arc === 'deepen_10m') {
      return { darken01: clamp(el / 600, 0, 1) * 0.65, sleepGain: 1, masterFade: 1 };
    }
    if (arc === 'dissolve_20m') {
      return {
        darken01: clamp(el / 1200, 0, 1) * 0.8,
        sleepGain: 1 - clamp((el - 900) / 300, 0, 1) * 0.35,
        masterFade: 1
      };
    }
    if (arc === 'sleep_fade') {
      return {
        darken01: clamp(el / 900, 0, 1) * 0.9,
        sleepGain: Math.max(0.08, 1 - clamp(el / 1200, 0, 1) * 0.92),
        masterFade: Math.max(0.12, 1 - clamp(el / 1200, 0, 1) * 0.88)
      };
    }
    return { darken01: 0, sleepGain: 1, masterFade: 1 };
  }

  private triggerAcousticDroneStep(now: number, rootHz: number, effVol: number, lockFactor: number, breathMod: number) {
    if (!this.ctx || !this.acousticDroneBus || !this.wetBus) return;
    if (now - this.lastAcousticDroneAt < 4.6) return;
    const timbre = this.config.droneTimbre;
    const instMap: Partial<Record<AlienDroneTimbre, SampledInstrumentId>> = {
      contrabass_fifth: 'bowed_contrabass',
      muted_horn_bed: 'muted_horn',
      bowed_vibe_bed: 'bowed_vibraphone',
      warm_flute_air: 'warm_flute'
    };
    const inst = instMap[timbre];
    if (!inst) return;
    this.lastAcousticDroneAt = now;
    const baseHz =
      inst === 'bowed_contrabass'
        ? foldHzToRange(rootHz, 64, 130)
        : inst === 'warm_flute'
          ? foldHzToRange(rootHz * 2, 220, 440)
          : foldHzToRange(rootHz, 110, 260);
    const fifthHz = baseHz * applyTemperamentRatio(1.5, this.config.temperament ?? 'just');
    const gainPerVoice = clamp(effVol * 0.085 * lockFactor * breathMod, 0.004, 0.18);
    const shimmerSend = clamp((this.config.shimmerSend ?? 0) + this.modOffsets.shimmer_send, 0, 1);

    const ok1 = this.instruments.playSampledNote({
      ctx: this.ctx,
      instrument: inst,
      targetHz: baseHz,
      peakGain: gainPerVoice,
      attackSec: 1.6,
      releaseSec: 4.8,
      lpfHz: inst === 'warm_flute' ? 1850 : 1280,
      pan: -0.2,
      delaySec: 0,
      destBus: this.acousticDroneBus,
      wetBus: this.droneWetGate ?? this.wetBus,
      wetSend: 0.44,
      shimmerBus: this.droneShimmerGate ?? this.shimmerBus ?? undefined,
      shimmerSend
    });
    if (ok1) {
      this.instruments.playSampledNote({
        ctx: this.ctx,
        instrument: inst,
        targetHz: fifthHz,
        peakGain: gainPerVoice * 0.62,
        attackSec: 1.9,
        releaseSec: 5.0,
        lpfHz: inst === 'warm_flute' ? 1650 : 1120,
        pan: 0.22,
        delaySec: 0.28,
        destBus: this.acousticDroneBus,
        wetBus: this.droneWetGate ?? this.wetBus,
        wetSend: 0.48,
        shimmerBus: this.droneShimmerGate ?? this.shimmerBus ?? undefined,
        shimmerSend
      });
    }
  }

  private applyBreathShape(now: number) {
    if (!this.breathLpf1 || !this.breathLpf2 || !this.breathGain) return;
    const isAuditioning = now < this.breathAuditionUntil;
    if ((this.scene && !isAuditioning) || (this.config.noiseModel === 'off' && !isAuditioning) || (this.config.breathVolume <= 0.005 && !isAuditioning)) {
      this.breathGain.gain.setTargetAtTime(0.0001, now, 0.12);
      return;
    }
    const effectiveModel = this.config.noiseModel === 'off' ? 'brown' : this.config.noiseModel;
    const profile = ALIEN_NOISE_PROFILE_MAP[effectiveModel] ?? ALIEN_NOISE_PROFILE_MAP.brown;
    const rawBreath = isAuditioning ? 0.92 : clamp(this.smoothBreath, 0, 1);
    const asym = this.config.breathAsymmetry ?? 'balanced';
    let shaped = rawBreath;
    if (asym === 'soft_exhale' && !this.breathRising) {
      shaped = Math.pow(rawBreath, 1.42);
    } else if (asym === 'hold_plateau') {
      shaped = smoothstep(0.08, 0.92, rawBreath);
    }
    const env = Math.pow(clamp(shaped + this.modOffsets.breath_swell * 0.25, 0, 1), 1.18);
    const exWarmth = !this.breathRising && !isAuditioning ? clamp(this.config.exhaleWarmth ?? 0.2, 0, 1) * 0.32 : 0;
    const bright = clamp((0.24 + 0.76 * this.config.breathBrightness + this.modOffsets.filter_openness * 0.25) * (1 - exWarmth), 0.14, 1.15);
    const cutoff =
      profile.minCutoffHz +
      env * (profile.maxCutoffHz - profile.minCutoffHz) * bright +
      this.smoothLock * 75;
    const stillness = clamp(this.latestTelemetry?.stillness ?? 0.5, 0, 1);
    const stillnessTrim = 1 - stillness * clamp(this.config.stillnessQuietude ?? 0.25, 0, 1) * 0.22;
    const floorFrac = Math.max(0.08, 1.0 - this.config.breathDepth * 0.88);
    const effVol = isAuditioning ? Math.max(0.36, this.config.breathVolume) : this.config.breathVolume;
    const targetGain =
      effVol *
      profile.gainTrim *
      0.44 *
      stillnessTrim *
      (floorFrac + (1 - floorFrac) * env);

    const tau = isAuditioning ? 0.08 : 0.14;
    this.breathLpf1.frequency.setTargetAtTime(cutoff, now, tau);
    this.breathLpf2.frequency.setTargetAtTime(cutoff * 1.12, now, tau);
    this.breathGain.gain.setTargetAtTime(Math.max(0.0001, targetGain), now, isAuditioning ? 0.08 : 0.16);
    if (this.breathOrbitPanner) {
      const orbitDepth = clamp(this.config.breathStereoOrbit ?? 0, 0, 1);
      const orbitPan = Math.sin(this.lastBreathPhaseValue) * orbitDepth * 0.58;
      this.breathOrbitPanner.pan.setTargetAtTime(orbitPan, now, 0.18);
    }
  }

  private applyDroneParameters(now: number) {
    if (
      !this.droneOsc1 ||
      !this.droneOsc2 ||
      !this.droneOsc3 ||
      !this.droneG1 ||
      !this.droneG2 ||
      !this.droneG3 ||
      !this.droneFormant ||
      !this.droneLpf ||
      !this.droneGain ||
      !this.droneLfoGain
    ) {
      return;
    }

    const root = this.getActiveRootPitch();
    const timbre = this.config.droneTimbre;
    const isAuditioning = now < this.droneAuditionUntil;

    if (
      audioArbiter.isBlindTrialLocked() ||
      (timbre === 'off' && !isAuditioning) ||
      (this.config.droneVolume <= 0.005 && !isAuditioning)
    ) {
      this.samples.setLivingDroneTrack(null);
      this.samples.setLivingDroneGain(now, 0.0001, 0.18, 6000);
      this.droneGain.gain.setTargetAtTime(0.0001, now, 0.18);
      this.droneWetGate?.gain.setTargetAtTime(0, now, 0.14);
      this.droneShimmerGate?.gain.setTargetAtTime(0, now, 0.14);
      return;
    }

    const lockFactor = isAuditioning
      ? 1.0
      : this.config.droneBehavior === 'steady'
        ? 0.72 + 0.28 * this.smoothLock
        : smoothstep(0.28, 0.84, this.smoothLock);
    const breathMod = 0.80 + 0.20 * this.smoothBreath;
    const effVol = isAuditioning ? Math.max(0.32, this.config.droneVolume) : this.config.droneVolume;
    const tau = isAuditioning ? 0.08 : 0.28;

    const livingMeta = LIVING_DRONE_MAP[timbre as AlienLivingDroneTimbre];
    if (livingMeta) {
      this.droneGain.gain.setTargetAtTime(0.0001, now, 0.14);
      this.droneWetGate?.gain.setTargetAtTime(0, now, 0.14);
      this.droneShimmerGate?.gain.setTargetAtTime(0, now, 0.14);
      this.samples.setLivingDroneTrack(livingMeta.filename);
      const livingTarget = effVol * livingMeta.gainTrim * 0.46 * lockFactor * breathMod;
      this.samples.setLivingDroneGain(now, livingTarget, tau, livingMeta.lpfHz, livingMeta.wetSend);
      return;
    }

    this.samples.setLivingDroneTrack(null);
    this.samples.setLivingDroneGain(now, 0.0001, 0.14, 6000);

    if (
      timbre === 'contrabass_fifth' ||
      timbre === 'muted_horn_bed' ||
      timbre === 'bowed_vibe_bed' ||
      timbre === 'warm_flute_air'
    ) {
      this.droneG1.gain.setTargetAtTime(0.0001, now, 0.12);
      this.droneG2.gain.setTargetAtTime(0.0001, now, 0.12);
      this.droneG3.gain.setTargetAtTime(0.0001, now, 0.12);
      this.droneGain.gain.setTargetAtTime(0.85, now, tau);
      this.droneWetGate?.gain.setTargetAtTime(1.0, now, 0.14);
      this.droneShimmerGate?.gain.setTargetAtTime(1.0, now, 0.14);
      const harmonicRoot =
        this.config.ambientMusicEnabled &&
        this.config.ambientBassLoop !== 'off' &&
        this.currentChordRootRatio > 0
          ? foldHzToRange(root * this.currentChordRootRatio, 65, 340)
          : root;
      this.triggerAcousticDroneStep(now, harmonicRoot, effVol, lockFactor, breathMod);
      return;
    }

    const effectiveTimbre = timbre === 'off' ? 'vocal_hum' : timbre;
    const harmonicRoot =
      this.config.ambientMusicEnabled &&
      this.config.ambientBassLoop !== 'off' &&
      this.currentChordRootRatio > 0
        ? foldHzToRange(root * this.currentChordRootRatio, 65, 340)
        : root;
    const fifthMul = applyTemperamentRatio(1.5, this.config.temperament ?? 'just');
    const setOscType = (osc: OscillatorNode, next: OscillatorType) => {
      if (osc.type !== next) osc.type = next;
    };

    if (effectiveTimbre === 'vocal_hum') {
      setOscType(this.droneOsc1, 'triangle');
      setOscType(this.droneOsc2, 'sine');
      setOscType(this.droneOsc3, 'sine');
      this.droneOsc1.frequency.setTargetAtTime(harmonicRoot, now, 0.24);
      this.droneOsc2.frequency.setTargetAtTime(harmonicRoot * fifthMul, now, 0.24);
      this.droneOsc3.frequency.setTargetAtTime(harmonicRoot * 2.0, now, 0.24);
      this.droneG1.gain.setTargetAtTime(0.68, now, 0.1);
      this.droneG2.gain.setTargetAtTime(0.24, now, 0.1);
      this.droneG3.gain.setTargetAtTime(0.14, now, 0.1);
      this.droneFormant.frequency.setTargetAtTime(clamp(harmonicRoot * 2.2, 220, 620), now, 0.18);
      this.droneFormant.gain.setTargetAtTime(5.0, now, 0.1);
      this.droneLpf.frequency.setTargetAtTime(clamp(harmonicRoot * 3.4 + this.smoothBreath * 90, 320, 980), now, 0.16);
      this.droneLfoGain.gain.setTargetAtTime(0.32, now, 0.1);
    } else if (effectiveTimbre === 'cello_fifth') {
      setOscType(this.droneOsc1, 'sawtooth');
      setOscType(this.droneOsc2, 'sawtooth');
      setOscType(this.droneOsc3, 'triangle');
      this.droneOsc1.frequency.setTargetAtTime(harmonicRoot, now, 0.24);
      this.droneOsc2.frequency.setTargetAtTime(harmonicRoot * fifthMul, now, 0.24);
      this.droneOsc3.frequency.setTargetAtTime(harmonicRoot * 2.0, now, 0.24);
      this.droneG1.gain.setTargetAtTime(0.46, now, 0.1);
      this.droneG2.gain.setTargetAtTime(0.26, now, 0.1);
      this.droneG3.gain.setTargetAtTime(0.16, now, 0.1);
      this.droneFormant.frequency.setTargetAtTime(clamp(harmonicRoot * 2.0, 220, 560), now, 0.18);
      this.droneFormant.gain.setTargetAtTime(2.0, now, 0.1);
      this.droneLpf.frequency.setTargetAtTime(clamp(harmonicRoot * 2.8 + this.smoothBreath * 140, 260, 880), now, 0.16);
      this.droneLfoGain.gain.setTargetAtTime(0.45, now, 0.1);
    } else if (effectiveTimbre === 'tanpura') {
      setOscType(this.droneOsc1, 'sawtooth');
      setOscType(this.droneOsc2, 'triangle');
      setOscType(this.droneOsc3, 'sine');
      this.droneOsc1.frequency.setTargetAtTime(harmonicRoot, now, 0.24);
      this.droneOsc2.frequency.setTargetAtTime(harmonicRoot * fifthMul, now, 0.24);
      this.droneOsc3.frequency.setTargetAtTime(harmonicRoot * 2.0, now, 0.24);
      this.droneG1.gain.setTargetAtTime(0.38, now, 0.1);
      this.droneG2.gain.setTargetAtTime(0.36, now, 0.1);
      this.droneG3.gain.setTargetAtTime(0.24, now, 0.1);
      this.droneFormant.frequency.setTargetAtTime(clamp(harmonicRoot * 3.0, 280, 900), now, 0.18);
      this.droneFormant.gain.setTargetAtTime(3.2, now, 0.1);
      this.droneLpf.frequency.setTargetAtTime(clamp(harmonicRoot * 4.2 + this.smoothLock * 160, 380, 1280), now, 0.16);
      this.droneLfoGain.gain.setTargetAtTime(0.25, now, 0.1);
    } else {
      // singing_bowl (pure harmonic series 1 : 2 : 3 so overtones stay strictly aligned with root)
      setOscType(this.droneOsc1, 'sine');
      setOscType(this.droneOsc2, 'sine');
      setOscType(this.droneOsc3, 'sine');
      this.droneOsc1.frequency.setTargetAtTime(harmonicRoot, now, 0.24);
      this.droneOsc2.frequency.setTargetAtTime(harmonicRoot * 2.0, now, 0.24);
      this.droneOsc3.frequency.setTargetAtTime(harmonicRoot * 3.0, now, 0.24);
      this.droneG1.gain.setTargetAtTime(0.68, now, 0.1);
      this.droneG2.gain.setTargetAtTime(0.22, now, 0.1);
      this.droneG3.gain.setTargetAtTime(0.11, now, 0.1);
      this.droneFormant.gain.setTargetAtTime(0.0, now, 0.1);
      this.droneLpf.frequency.setTargetAtTime(clamp(root * 4.5, 420, 1400), now, 0.16);
      this.droneLfoGain.gain.setTargetAtTime(0.18, now, 0.1);
    }

    const gainTarget = effVol * 0.28 * lockFactor * breathMod;
    this.droneGain.gain.setTargetAtTime(Math.max(0.0001, gainTarget), now, tau);
  }

  private applyAmbientBusShape(now: number) {
    if (!this.ambientBreathLpf || !this.ambientBreathGain) return;
    const isAuditioning = now < this.ambientAuditionUntil;
    if (
      audioArbiter.isBlindTrialLocked() ||
      (!this.config.ambientMusicEnabled && !isAuditioning) ||
      (this.config.ambientMusicVolume <= 0.005 && !isAuditioning)
    ) {
      this.ambientBreathGain.gain.setTargetAtTime(0.0001, now, 0.16);
      this.ambientWetGate?.gain.setTargetAtTime(0, now, 0.14);
      this.ambientShimmerGate?.gain.setTargetAtTime(0, now, 0.14);
      this.ambientTapeGate?.gain.setTargetAtTime(0, now, 0.14);
      this.ambientPrimed = false;
      return;
    }
    const rawBreath = isAuditioning ? 0.85 : clamp(this.smoothBreath, 0, 1);
    const suspension = computeSuspensionFactor(this.smoothLock);
    const arc = isAuditioning ? { darken01: 0, sleepGain: 1 } : this.getSessionArcProgress(now);
    const minCut = 740 - suspension * 160;
    const maxCut = clamp(2050 - suspension * 680 - arc.darken01 * 520 + this.modOffsets.filter_openness * 380, minCut + 120, 2600);
    const cutoff = minCut + Math.pow(rawBreath, 1.15) * (maxCut - minCut);
    const tidalGain = (0.76 + 0.26 * rawBreath) * arc.sleepGain;
    // In a scene the music is far away and muffled when scattered, close and open near the goal
    const g = this.smoothGoal;
    const open = this.scene && !isAuditioning ? 0.55 + g * 1.05 : 1;
    const near = this.scene && !isAuditioning ? 1 + g * 1.15 : 1;
    const hush = isAuditioning ? 1 : arrivalMusicLevel(now - this.arrivalAt, Boolean(this.scene) && g > 0.74);
    this.ambientBreathLpf.frequency.setTargetAtTime(cutoff * open, now, 0.22);
    this.ambientBreathGain.gain.setTargetAtTime(Math.max(0.0001, tidalGain * near * hush), now, 0.3);
    this.ambientWetGate?.gain.setTargetAtTime(arc.sleepGain, now, 0.16);
    this.ambientShimmerGate?.gain.setTargetAtTime(arc.sleepGain, now, 0.16);
    this.ambientTapeGate?.gain.setTargetAtTime(arc.sleepGain, now, 0.16);
  }

  /**
   * Auditions any individual mixer channel immediately at the user's current pitch & timbre.
   */
  audition(channel: 'sync' | 'golden' | 'turnaround' | 'heartbeat' | 'drone' | 'ambient' | 'breath') {
    if (!this.running || !this.ctx) {
      this.start(this.chamber);
    }
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const pitch = this.getActiveRootPitch();
    if (channel === 'sync') {
      this.triggerSyncCue(pitch, Math.max(0.22, this.config.syncVolume), false, true);
    } else if (channel === 'golden') {
      this.triggerSyncCue(pitch, Math.max(0.28, this.config.syncVolume), true, true);
    } else if (channel === 'turnaround') {
      this.triggerTurnaroundCue(pitch, true, Math.max(0.22, this.config.turnaroundVolume), true);
    } else if (channel === 'heartbeat') {
      if (heartbeatAudioEngine.getConfig().enabled || this.config.heartbeatTimbre !== 'off') {
        this.lastHeartbeatAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        heartbeatAudioEngine.previewBeat(68);
      } else {
        this.triggerHeartbeatCue(Math.max(0.28, this.config.heartbeatVolume), 0.9);
      }
    } else if (channel === 'ambient') {
      this.ambientAuditionUntil = now + 4.8;
      this.preloadActiveInstrumentSamples();
      this.applyAmbientBusShape(now);
      this.scheduleAmbientStep(now, Math.max(0.55, this.config.ambientMusicVolume), 0, true);
    } else if (channel === 'breath') {
      this.breathAuditionUntil = now + 2.2;
      this.applyBreathShape(now);
    } else {
      // Drone audition: hold preview open for 2.4s even against the 15 Hz update() loop
      this.droneAuditionUntil = now + 2.4;
      this.applyDroneParameters(now);
    }
  }

  private getActiveRootPitch(): number {
    // Axiom 9: Strict single persistent Harmonic Center across all 5 chambers (zero drift vs drone)
    const baseHz = snapToMusicalRoot(this.config.rootPitchHz).pitchHz;
    const ref = this.config.referencePitch ?? 'c128';
    if (ref === 'a432') return baseHz * (432 / 430.53896);
    if (ref === 'a440') return baseHz * (440 / 430.53896);
    return baseHz;
  }

  /**
   * Continuously drives the zero-clipping breath wave, tunable vagal humming drone,
   * and gentle Polyvagal phase-transition & coherence-sync swells.
   */
  update(t: AlienAudioTelemetry) {
    if (!this.running || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (ctx.state === 'suspended' && !audioArbiter.isMuted() && now - this.lastResumeTryAt > 1.0) {
      this.lastResumeTryAt = now;
      ctx.resume().catch(() => {});
    }

    this.chamber = t.chamber;
    this.latestTelemetry = t;

    const coh = clamp(t.coherence, 0, 1);
    const lock = clamp(t.mayerLock, 0, 1);
    const breath = clamp(t.breathVal, 0, 1);
    const combinedLock = Math.max(coh, lock);

    // dt-invariant EMA smoothing so breath LPF, drone swell, and Bio-Routing stay frame-rate independent
    const dtSec =
      this.lastUpdateAudioSec > 0 ? clamp(now - this.lastUpdateAudioSec, 0.008, 0.25) : 0.05;
    this.lastUpdateAudioSec = now;
    const alphaBreath = 1 - Math.exp(-dtSec / 0.14);
    const alphaLock = 1 - Math.exp(-dtSec / 0.24);
    const alphaMod = 1 - Math.exp(-dtSec / 0.18);

    this.smoothBreath += (breath - this.smoothBreath) * alphaBreath;
    this.smoothLock += (combinedLock - this.smoothLock) * alphaLock;
    this.latestAlphaT = clamp(t.alphaT || 1.0, 0.5, 1.5);
    if (this.scene) {
      const goal = clamp(t.sceneGoal ?? combinedLock, 0, 1);
      this.smoothGoal += (goal - this.smoothGoal) * (1 - Math.exp(-dtSec / 1.2));
    }

    const hasPhase =
      typeof t.breathPhaseRad === 'number' && Number.isFinite(t.breathPhaseRad);
    if (hasPhase) {
      this.lastBreathPhaseValue = t.breathPhaseRad as number;
    }

    const blindLocked = audioArbiter.isBlindTrialLocked();
    const rawSources = this.buildModSourceSnapshot(t);
    for (const [key, rawVal] of Object.entries(rawSources) as [ModMatrixSourceId, number][]) {
      const prevVal = this.smoothModSources[key];
      this.smoothModSources[key] =
        typeof prevVal === 'number' && Number.isFinite(prevVal)
          ? prevVal + (rawVal - prevVal) * alphaMod
          : rawVal;
    }
    this.modOffsets = computeClampedModMatrixOffsets(
      this.config.modMatrix ?? EMPTY_MOD_MATRIX,
      this.smoothModSources,
      blindLocked,
      t.signalQualityGate ?? 1,
      this.modOffsets
    );
    this.applyEffectiveMasterGain(now);

    // With a scene open, only its own goal is rewarded, through playArrival
    if (!blindLocked && !this.scene) {
      if (t.chamber === 'horizon') {
        const st = evaluateHorizonAudioState(combinedLock, this.horizonIgnited, breath);
        this.horizonIgnited = st.ignited;
        if (st.justIgnited && now - this.lastSyncSwellAt >= 3.0) {
          this.lastSyncSwellAt = now;
          this.triggerSyncCue(this.getActiveRootPitch(), this.config.syncVolume);
        }
      } else {
        const prevIgnited = this.horizonIgnited;
        this.horizonIgnited = prevIgnited ? combinedLock >= 0.62 : combinedLock >= 0.78;
        if (!prevIgnited && this.horizonIgnited && now - this.lastSyncSwellAt >= 3.0) {
          this.lastSyncSwellAt = now;
          this.triggerSyncCue(this.getActiveRootPitch(), this.config.syncVolume);
        }
      }
    }

    this.applySpaceAndTapeParameters(now);
    this.applyBinauralUnderlayer(now);
    this.applyAutonomicEq(now);
    this.applyBreathShape(now);
    this.applyDroneParameters(now);
    this.applyAmbientBusShape(now);
    this.applyScene(now, t, dtSec);
    this.samples.tick(now);

    if (!this.breathPrimed) {
      this.breathPrimed = true;
      this.prevBreathVal = breath;
      this.prevBreathPhaseRad = hasPhase ? (t.breathPhaseRad as number) : null;
      return;
    }

    if (this.mode !== 'air' && !blindLocked) {
      if (hasPhase && this.prevBreathPhaseRad !== null) {
        const phaseTurn = detectBreathPhaseTurnaround(
          this.prevBreathPhaseRad,
          t.breathPhaseRad as number
        );
        if (phaseTurn !== null && now - this.lastTurnChimeAt >= 2.0) {
          this.lastTurnChimeAt = now;
          const isCrest = phaseTurn === 'crest';
          this.updateTapeDelaySync(now);
          if (!isCrest) {
            this.breathCycleCount++;
            if (this.breathCycleCount % 2 === 0 && this.config.syncTimbre === 'off') {
              this.composer.advanceHarmony(this.smoothLock);
            }
          }
          if (this.scene) {
            this.playBreathTurn(isCrest);
            if (!isCrest) this.playCall(this.scene);
          }
          else this.triggerTurnaroundCue(
            this.getActiveRootPitch(),
            isCrest,
            this.config.turnaroundVolume * (0.78 + 0.22 * this.smoothLock)
          );
        }
      } else {
        // Fallback when caller omits breathPhaseRad: strict crest/nadir threshold guard
        const deltaB = breath - this.prevBreathVal;
        if (Math.abs(deltaB) > 0.0025) {
          const nextRising = deltaB > 0;
          const turnaround = nextRising !== this.breathRising && now - this.lastTurnChimeAt >= 2.4;
          if (turnaround) {
            const isCrest = !nextRising && breath > 0.85;
            const isNadir = nextRising && breath < 0.15;
            if (isCrest || isNadir) {
              this.lastTurnChimeAt = now;
              this.updateTapeDelaySync(now);
              if (isNadir) {
                this.breathCycleCount++;
                if (this.breathCycleCount % 2 === 0 && this.config.syncTimbre === 'off') {
                  this.composer.advanceHarmony(this.smoothLock);
                }
              }
              this.triggerTurnaroundCue(
                this.getActiveRootPitch(),
                isCrest,
                this.config.turnaroundVolume * (0.78 + 0.22 * this.smoothLock)
              );
            }
          }
          this.breathRising = nextRising;
        }
      }

      // Gentle Golden Chord swell when sustained high coherence (~every 8.5s)
      if (!this.scene && this.smoothLock >= 0.78 && now - this.lastSyncSwellAt >= 8.5) {
        this.lastSyncSwellAt = now;
        this.triggerSyncCue(this.getActiveRootPitch(), this.config.syncVolume * 0.85);
      }

      // Breath-phase-locked ambient engine (changes chords on inhale dawn, breathes with smoothBreath)
      const hasAnyLoopLayer =
        Object.entries(this.getMix()).some(([part, id]) => part !== 'style' && id !== 'off');
      if (
        this.config.ambientMusicEnabled &&
        this.config.ambientMusicVolume > 0.005 &&
        hasAnyLoopLayer
      ) {
        const zone: BreathPhaseZone = hasPhase
          ? computeBreathPhaseZone(t.breathPhaseRad as number)
          : computeBreathPhaseZone(this.breathRising ? breath * Math.PI : Math.PI + (1 - breath) * Math.PI);

        if (!this.ambientPrimed) {
          this.ambientPrimed = true;
          this.lastAmbientZone = zone;
          this.lastAmbientStepAt = now;
          this.scheduleAmbientStep(now, this.config.ambientMusicVolume, 0, true);
        } else if (zone !== this.lastAmbientZone && now - this.lastAmbientStepAt >= 1.35) {
          this.lastAmbientZone = zone;
          this.lastAmbientStepAt = now;
          this.scheduleAmbientStep(now, this.config.ambientMusicVolume, zone, false);
        } else if (now - this.lastAmbientStepAt >= 3.4) {
          const fallbackZone = ((this.lastAmbientZone + 1) & 3) as BreathPhaseZone;
          this.lastAmbientZone = fallbackZone;
          this.lastAmbientStepAt = now;
          this.scheduleAmbientStep(now, this.config.ambientMusicVolume, fallbackZone, false);
        }
      } else {
        this.ambientPrimed = false;
        this.currentChordRootRatio = 1;
      }
    }

    this.prevBreathVal = breath;
    this.prevBreathPhaseRad = hasPhase ? (t.breathPhaseRad as number) : null;
  }

  onHeartbeat(_chamber: AlienChamberId, _ratio = 1.0, _coherence = 0.5, stillness = 0.8) {
    if (!this.running || !this.ctx || !this.safetyBus) return;
    if (this.mode === 'air' || audioArbiter.isBlindTrialLocked()) return;

    const now = this.ctx.currentTime;
    if (this.scene && now - this.lastMelodyAt >= 0.28) {
      const rr = this.latestTelemetry?.rrIntervalMs ?? 60000 / (this.latestTelemetry?.bpm || NaN);
      this.playHeartNote(rr, now);
    }
    const hbEnabled = heartbeatAudioEngine.getConfig().enabled;
    const isPulseActive = hbEnabled || this.config.heartbeatTimbre !== 'off' || this.mode === 'pulse';
    if (!isPulseActive) return;

    if (now - this.lastBeatToneAt < 0.28) return;
    this.lastBeatToneAt = now;
    if (hbEnabled) {
      // heartbeatAudioEngine is already playing the physical beat from App.tsx; only light the UI activity dot
      this.lastHeartbeatAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return;
    }
    this.triggerHeartbeatCue(this.config.heartbeatVolume, stillness);
  }

  triggerDecodeTick(_beatIndex: number) {
    // Keep tutorial transitions serene without sharp digital ticks
  }

  triggerResonanceBloom(chamber: AlienChamberId, _streak = 1, manual = false) {
    if (this.scene && !manual) return;
    if (!this.running || !this.ctx || this.mode === 'air' || audioArbiter.isBlindTrialLocked()) return;
    this.chamber = chamber;
    const now = this.ctx.currentTime;
    const minGap = manual ? 1.8 : 7.2;
    if (now - this.lastSyncSwellAt < minGap) return;
    this.lastSyncSwellAt = now;
    this.triggerSyncCue(this.getActiveRootPitch(), this.config.syncVolume, false, manual);
  }

  triggerInteroStarChime(accuracy: number) {
    if (!this.running || !this.ctx || this.mode === 'air' || audioArbiter.isBlindTrialLocked()) return;
    const acc = Number.isFinite(accuracy)
      ? clamp(accuracy > 1 ? accuracy / 100 : accuracy, 0, 1)
      : 0.5;
    const pitch = this.getActiveRootPitch() * (acc >= 0.75 ? 2.5 : 2.0);
    this.playSlowPadVoice(
      pitch,
      'sine',
      0.04,
      2.0,
      this.config.turnaroundVolume * (0.14 + acc * 0.08),
      960,
      0.38,
      this.turnaroundDryGate ?? undefined,
      this.turnaroundWetGate ?? undefined
    );
  }

  /**
   * Plays a key-locked Tibetan closing bowl (through Velvet Hall reverb when Sound Studio is active,
   * or a lightweight self-suspending context when inactive).
   */
  public playClosingBowl(volumeScale = 0.75): void {
    if (audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return;
    const rootHz = foldHzToRange(this.getActiveRootPitch(), 120, 240);
    const vol = clamp(this.config.masterVolume * volumeScale, 0.05, 1.0);
    if (this.running && this.ctx && this.safetyBus && this.wetBus) {
      this.playStereoEnsembleVoice(rootHz, 'sine', 0.04, 4.4, vol * 0.14, 1400, -0.18, 0, 1.5);
      this.playCelestialGlassNote(rootHz * 1.5, vol * 0.08, 0.22, 0.06);
      this.playCelestialGlassNote(rootHz * 2.756, vol * 0.04, -0.25, 0.1);
      return;
    }
    this.playStandaloneToneCluster([
      { hz: rootHz, gain: vol * 0.14, decaySec: 4.2, pan: -0.15 },
      { hz: rootHz * 2.756, gain: vol * 0.045, decaySec: 3.0, pan: 0.2 },
      { hz: rootHz * 5.404, gain: vol * 0.018, decaySec: 2.0, pan: 0 }
    ]);
  }

  /**
   * Key-locked one-shot cues for Tier-A in-card actions (lock, step, catch, save, tick).
   */
  public playKeyLockedCue(
    kind: 'lock' | 'step' | 'catch' | 'save' | 'tick',
    intensity = 0.7
  ): boolean {
    if (audioArbiter.isMuted() || audioArbiter.isBlindTrialLocked()) return false;
    const rootHz = this.getActiveRootPitch();
    const vol = clamp(this.config.masterVolume * clamp(intensity, 0.15, 1.0), 0.05, 1.0);

    if (this.running && this.ctx && this.safetyBus && this.wetBus) {
      if (kind === 'tick') {
        this.playSlowPadVoice(rootHz * 2.0, 'sine', 0.01, 0.22, vol * 0.06, 900);
      } else if (kind === 'step') {
        this.playCelestialGlassNote(rootHz * 2.0, vol * 0.075, 0.12, 0);
        this.playCelestialGlassNote(rootHz * 3.0, vol * 0.045, -0.18, 0.08);
      } else if (kind === 'catch') {
        this.playCelestialGlassNote(rootHz * 2.5, vol * 0.085, -0.22, 0);
        this.playCelestialGlassNote(rootHz * 3.0, vol * 0.065, 0.24, 0.07);
      } else if (kind === 'save') {
        this.playStereoEnsembleVoice(rootHz * 1.5, 'sine', 0.02, 1.6, vol * 0.075, 1200, -0.2, 0, 2);
        this.playCelestialGlassNote(rootHz * 2.0, vol * 0.07, 0.22, 0.08);
      } else {
        // lock
        this.playStereoEnsembleVoice(rootHz, 'sine', 0.08, 3.4, vol * 0.11, 1150, -0.22, 0, 2.0);
        this.playCelestialGlassNote(rootHz * 1.5, vol * 0.075, 0.24, 0.06);
        this.playCelestialGlassNote(rootHz * 2.0, vol * 0.055, 0, 0.12);
      }
      return true;
    }

    const voices =
      kind === 'tick'
        ? [{ hz: rootHz * 2.0, gain: vol * 0.06, decaySec: 0.22, pan: 0 }]
        : kind === 'step'
          ? [
              { hz: rootHz * 2.0, gain: vol * 0.08, decaySec: 1.2, pan: -0.18 },
              { hz: rootHz * 3.0, gain: vol * 0.05, decaySec: 1.1, pan: 0.18 }
            ]
          : kind === 'catch'
            ? [
                { hz: rootHz * 2.5, gain: vol * 0.08, decaySec: 1.1, pan: -0.2 },
                { hz: rootHz * 3.0, gain: vol * 0.06, decaySec: 1.3, pan: 0.2 }
              ]
            : kind === 'save'
              ? [
                  { hz: rootHz * 1.5, gain: vol * 0.08, decaySec: 1.4, pan: -0.2 },
                  { hz: rootHz * 2.0, gain: vol * 0.07, decaySec: 1.6, pan: 0.2 }
                ]
              : [
                  { hz: rootHz, gain: vol * 0.1, decaySec: 2.6, pan: -0.2 },
                  { hz: rootHz * 1.5, gain: vol * 0.07, decaySec: 2.8, pan: 0.2 },
                  { hz: rootHz * 2.0, gain: vol * 0.05, decaySec: 3.0, pan: 0 }
                ];
    this.playStandaloneToneCluster(voices);
    return true;
  }

  private playStandaloneToneCluster(
    voices: Array<{ hz: number; gain: number; decaySec: number; pan: number }>
  ) {
    if (typeof window === 'undefined') return;
    if (!this.cueCtx || this.cueCtx.state === 'closed') {
      this.cueCtx = createAudioContext();
    }
    const ctx = this.cueCtx;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (this.cueCtxTimer !== null) {
      window.clearTimeout(this.cueCtxTimer);
      this.cueCtxTimer = null;
    }

    const now = ctx.currentTime;
    let maxDur = 0.5;
    voices.forEach((v, idx) => {
      const start = now + idx * 0.04;
      const dur = Math.max(0.2, v.decaySec);
      if (dur + idx * 0.04 > maxDur) maxDur = dur + idx * 0.04;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(foldHzToRange(v.hz, 70, 1400), start);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(Math.max(0.0005, v.gain), start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.setValueAtTime(clamp(v.pan, -0.8, 0.8), start);
        osc.connect(g);
        g.connect(panner);
        panner.connect(ctx.destination);
      } else {
        osc.connect(g);
        g.connect(ctx.destination);
      }
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
          panner?.disconnect();
        } catch {
          // ignore
        }
      };
      osc.start(start);
      osc.stop(start + dur + 0.05);
    });

    this.cueCtxTimer = window.setTimeout(() => {
      this.cueCtxTimer = null;
      if (this.cueCtx && this.cueCtx.state === 'running') {
        this.cueCtx.suspend().catch(() => {});
      }
    }, Math.ceil((maxDur + 0.25) * 1000));
  }

  // ---- Mature Polyvagal Golden-Chord & 1/f Stereo Synthesis Primitives ----

  private triggerSyncCue(rootHz: number, volume: number, fallbackToCello = false, manual = false) {
    const timbre = fallbackToCello
      ? resolveMusicalPreviewTimbre(this.config.syncTimbre)
      : this.config.syncTimbre;
    if (timbre === 'off' || volume <= 0.01) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const baseVol = clamp(volume, 0, 1);
    const wildlifeMeta = WILDLIFE_SYNC_MAP[timbre as AlienWildlifeSyncTimbre];
    if (wildlifeMeta) {
      const nowSec = this.ctx ? this.ctx.currentTime : 0;
      if (hasRecentWildlifeCollision(nowSec, this.lastWildlifeTurnAt, manual)) {
        return;
      }
      this.lastWildlifeSyncAt = nowSec;
      if (!fallbackToCello) {
        this.lastSyncAtMs = nowMs;
      }
      this.samples.playOneShotCue('sync', wildlifeMeta.filename, baseVol * wildlifeMeta.gainTrim * 0.42, {
        lpfHz: wildlifeMeta.lpfHz,
        wetSend: wildlifeMeta.wetSend,
        cueContext: 'sync',
        maxHfRatio: wildlifeMeta.maxHfRatio,
        fadeInSec: wildlifeMeta.fadeInSec
      });
      return;
    }

    if (!fallbackToCello) {
      this.lastSyncAtMs = nowMs;
    }
    this.triggerCueWetDuck(this.ctx ? this.ctx.currentTime : 0);

    this.composer.advanceHarmony(this.smoothLock);
    const effectiveBloom = clamp(this.config.goldenBloom + this.modOffsets.harmonic_bloom, 0, 1);
    const chord = this.composer.nextGoldenChord({
      rootHz,
      voicing: this.config.goldenChord,
      scale: this.config.musicScale,
      bloom: effectiveBloom,
      coherence: this.smoothLock,
      alphaT: this.latestAlphaT,
      temperament: this.config.temperament ?? 'just'
    });
    const shimmerSend = clamp((this.config.shimmerSend ?? 0) + this.modOffsets.shimmer_send, 0, 1);
    const sampledSyncMap: Partial<Record<AlienSyncTimbre, SampledInstrumentId>> = {
      harp_golden_bloom: 'concert_harp',
      horn_fifth_swell: 'muted_horn',
      bowed_vibe_halo: 'bowed_vibraphone',
      hand_chime_triad: 'hand_chimes'
    };
    const sampledSyncInst = sampledSyncMap[timbre];

    for (const n of chord.notes) {
      if (sampledSyncInst && this.ctx && this.safetyBus && this.wetBus) {
        const played = this.instruments.playSampledNote({
          ctx: this.ctx,
          instrument: sampledSyncInst,
          targetHz: foldRatioSafeHz(n.freqHz, sampledSyncInst === 'muted_horn' ? 110 : 180, 920),
          peakGain: baseVol * 0.088 * n.weight,
          attackSec: sampledSyncInst === 'concert_harp' || sampledSyncInst === 'hand_chimes' ? 0.014 : 0.72,
          releaseSec: 4.8,
          lpfHz: sampledSyncInst === 'muted_horn' ? 1850 : 3200,
          pan: n.pan,
          delaySec: n.delaySec,
          destBus: this.syncDryGate ?? this.mixPreEqBus ?? this.safetyBus,
          wetBus: this.syncWetGate ?? this.wetBus,
          wetSend: 0.40,
          tapeSendBus: this.syncTapeGate ?? this.tapeSendGain,
          tapeSend: 0.22,
          shimmerBus: this.syncShimmerGate ?? this.shimmerBus ?? undefined,
          shimmerSend
        });
        if (played) continue;
      }
      if (timbre === 'cello_swell' || sampledSyncInst) {
        this.playStereoEnsembleVoice(
          n.freqHz,
          n.ratio > 1.8 ? 'triangle' : 'sawtooth',
          0.95,
          5.2,
          baseVol * 0.065 * n.weight,
          620,
          n.pan,
          n.delaySec,
          4.0,
          0.38,
          this.syncDryGate ?? undefined,
          this.syncWetGate ?? undefined
        );
      } else if (timbre === 'vocal_ooh') {
        this.playVocalFormantVoice(
          n.freqHz,
          baseVol * 0.09 * n.weight,
          1.1,
          5.0,
          n.pan,
          n.delaySec,
          0.38,
          this.syncDryGate ?? undefined,
          this.syncWetGate ?? undefined
        );
      } else if (timbre === 'tibetan_triad') {
        // Rooted strictly on n.freqHz (zero fifth-transposition away from hum) with pure 3:1 overtone
        this.playStereoEnsembleVoice(
          n.freqHz,
          'sine',
          0.18,
          5.8,
          baseVol * 0.085 * n.weight,
          1150,
          n.pan,
          n.delaySec,
          2.0,
          0.38,
          this.syncDryGate ?? undefined,
          this.syncWetGate ?? undefined
        );
        if (n.ratio === 1) {
          this.playCelestialGlassNote(
            n.freqHz * 3.0,
            baseVol * 0.032,
            -n.pan,
            n.delaySec + 0.08,
            0.38,
            this.syncDryGate ?? undefined,
            this.syncWetGate ?? undefined
          );
        }
      } else {
        // quartz_bloom (register-aware so high soprano roots don't climb above warm glass band)
        const qMul = rootHz >= 185 ? 1.0 : 2.0;
        this.playStereoEnsembleVoice(
          n.freqHz * qMul,
          'sine',
          0.72,
          5.4,
          baseVol * 0.078 * n.weight,
          1280,
          n.pan,
          n.delaySec,
          3.2,
          0.38,
          this.syncDryGate ?? undefined,
          this.syncWetGate ?? undefined
        );
      }
    }

    if (chord.shimmerHz !== null) {
      this.playCelestialGlassNote(
        chord.shimmerHz,
        baseVol * 0.036 * Math.max(0.35, effectiveBloom),
        0.24,
        0.95,
        0.38,
        this.syncDryGate ?? undefined,
        this.syncWetGate ?? undefined
      );
    }

    if (this.config.musicStyle === 'fractal' && !fallbackToCello) {
      const motif = this.composer.nextAmbientMotif({
        rootHz,
        scale: this.config.musicScale,
        voicing: this.config.goldenChord,
        bloom: effectiveBloom,
        coherence: this.smoothLock,
        alphaT: this.latestAlphaT
      });
      const lead = motif.notes[0];
      if (lead) {
        this.playCelestialGlassNote(
          lead.freqHz,
          baseVol * 0.032 * lead.weight,
          lead.pan,
          0.55,
          0.38,
          this.syncDryGate ?? undefined,
          this.syncWetGate ?? undefined
        );
      }
    }
  }

  private triggerTurnaroundCue(rootHz: number, isCrest: boolean, volume: number, manual = false) {
    const timbre = this.config.turnaroundTimbre;
    if (timbre === 'off' || volume <= 0.01) return;

    const nowSec = this.ctx ? this.ctx.currentTime : 0;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const baseVol = clamp(volume, 0, 1);
    const wildlifeTurn = WILDLIFE_TURNAROUND_MAP[timbre as AlienWildlifeTurnaroundTimbre];
    if (wildlifeTurn) {
      if (
        !shouldFireWildlifeTurnaround(isCrest, nowSec, this.lastWildlifeTurnAt, manual) ||
        hasRecentWildlifeCollision(nowSec, this.lastWildlifeSyncAt, manual)
      ) {
        return;
      }
      this.lastWildlifeTurnAt = nowSec;
      this.lastTurnaroundAtMs = nowMs;
      this.lastTurnaroundCrest = isCrest;
      const lpfHz = isCrest ? wildlifeTurn.lpfHz : Math.min(wildlifeTurn.lpfHz, 5600);
      this.samples.playOneShotCue('turnaround', wildlifeTurn.filename, baseVol * wildlifeTurn.gainTrim * 0.34, {
        lpfHz,
        wetSend: Math.min(0.52, wildlifeTurn.wetSend + 0.06),
        cueContext: isCrest ? 'crest' : 'trough',
        maxHfRatio: wildlifeTurn.maxHfRatio,
        fadeInSec: wildlifeTurn.fadeInSec
      });
      return;
    }

    this.lastTurnaroundAtMs = nowMs;
    this.lastTurnaroundCrest = isCrest;
    this.triggerCueWetDuck(nowSec);

    const phrase = this.composer.nextTurnaroundPhrase({
      rootHz,
      isCrest,
      scale: this.config.musicScale,
      voicing: this.config.goldenChord,
      bloom: clamp(this.config.goldenBloom + this.modOffsets.harmonic_bloom, 0, 1),
      alphaT: this.latestAlphaT
    });

    const sampledTurnMap: Partial<Record<AlienTurnaroundTimbre, SampledInstrumentId>> = {
      hand_chime_cue: 'hand_chimes',
      harp_pluck_cue: 'concert_harp',
      marimba_tap_cue: 'concert_marimba',
      kalimba_drop_cue: 'kalimba',
      clarinet_sigh_cue: 'warm_clarinet'
    };
    const sampledTurnInst = sampledTurnMap[timbre];
    if (sampledTurnInst && this.ctx && this.safetyBus && this.wetBus) {
      const shimmerSend = clamp((this.config.shimmerSend ?? 0) + this.modOffsets.shimmer_send, 0, 1);
      const played = this.instruments.playSampledNote({
        ctx: this.ctx,
        instrument: sampledTurnInst,
        targetHz: foldRatioSafeHz(phrase.endHz, sampledTurnInst === 'warm_clarinet' ? 185 : 220, 880),
        peakGain: baseVol * 0.11,
        attackSec: sampledTurnInst === 'warm_clarinet' ? 0.16 : 0.012,
        releaseSec: 3.4,
        lpfHz: sampledTurnInst === 'concert_marimba' ? 2200 : 3200,
        pan: phrase.pan,
        delaySec: 0,
        destBus: this.turnaroundDryGate ?? this.mixPreEqBus ?? this.safetyBus,
        wetBus: this.turnaroundWetGate ?? this.wetBus,
        wetSend: 0.38,
        tapeSendBus: this.turnaroundTapeGate ?? this.tapeSendGain,
        tapeSend: 0.24,
        shimmerBus: this.turnaroundShimmerGate ?? this.shimmerBus ?? undefined,
        shimmerSend
      });
      if (played) return;
    }

    if (timbre === 'prosody_glide') {
      this.playGlidePadVoice(
        phrase.startHz,
        phrase.endHz,
        0.34,
        2.8,
        baseVol * 0.125,
        860,
        phrase.pan,
        0.38,
        this.turnaroundDryGate ?? undefined,
        this.turnaroundWetGate ?? undefined
      );
      this.playStereoEnsembleVoice(
        phrase.harmonyHz * 0.5,
        'sine',
        0.48,
        3.2,
        baseVol * 0.045,
        640,
        -phrase.pan * 0.6,
        0.12,
        2.5,
        0.38,
        this.turnaroundDryGate ?? undefined,
        this.turnaroundWetGate ?? undefined
      );
    } else if (timbre === 'tibetan_bowl') {
      this.playStereoEnsembleVoice(
        phrase.endHz,
        'sine',
        0.12,
        4.2,
        baseVol * 0.10,
        1080,
        phrase.pan,
        0,
        2.0,
        0.38,
        this.turnaroundDryGate ?? undefined,
        this.turnaroundWetGate ?? undefined
      );
      this.playCelestialGlassNote(
        phrase.harmonyHz,
        baseVol * 0.055,
        -phrase.pan,
        0.20,
        0.38,
        this.turnaroundDryGate ?? undefined,
        this.turnaroundWetGate ?? undefined
      );
    } else if (timbre === 'temple_gong') {
      this.playStereoEnsembleVoice(
        phrase.endHz * 0.5,
        'triangle',
        0.18,
        4.6,
        baseVol * 0.11,
        640,
        phrase.pan,
        0,
        2.2,
        0.38,
        this.turnaroundDryGate ?? undefined,
        this.turnaroundWetGate ?? undefined
      );
      this.playStereoEnsembleVoice(
        phrase.harmonyHz * 0.5,
        'sine',
        0.24,
        4.2,
        baseVol * 0.06,
        740,
        -phrase.pan,
        0.14,
        1.8,
        0.38,
        this.turnaroundDryGate ?? undefined,
        this.turnaroundWetGate ?? undefined
      );
    } else if (timbre === 'felt_chord') {
      this.playStereoEnsembleVoice(
        phrase.endHz,
        'triangle',
        0.16,
        3.0,
        baseVol * 0.09,
        720,
        phrase.pan,
        0,
        2.5,
        0.38,
        this.turnaroundDryGate ?? undefined,
        this.turnaroundWetGate ?? undefined
      );
      this.playCelestialGlassNote(
        phrase.harmonyHz,
        baseVol * 0.065,
        -phrase.pan,
        0.16,
        0.38,
        this.turnaroundDryGate ?? undefined,
        this.turnaroundWetGate ?? undefined
      );
    } else {
      // breath_swell
      this.playCelestialGlassNote(
        phrase.endHz,
        baseVol * 0.095,
        phrase.pan,
        0,
        0.38,
        this.turnaroundDryGate ?? undefined,
        this.turnaroundWetGate ?? undefined
      );
    }
  }

  private triggerHeartbeatCue(volume: number, stillness: number) {
    const timbre =
      this.config.heartbeatTimbre === 'off' && this.mode === 'pulse'
        ? 'sub_pulse'
        : this.config.heartbeatTimbre;
    if (timbre === 'off' || volume <= 0.01) return;

    this.lastHeartbeatAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const rsaScale = this.config.rsaPulseCoupling
      ? 0.68 + 0.32 * clamp(this.smoothBreath, 0, 1)
      : 1.0;
    const safeStillness = Number.isFinite(stillness) ? clamp(stillness, 0, 1) : 0.8;
    const gain = clamp(volume, 0, 1) * (0.65 + 0.35 * safeStillness) * rsaScale;
    const root = this.getActiveRootPitch();
    const subRoot = foldHzToRange(root, 46, 92);
    if (timbre === 'stethoscope') {
      this.playCardiacThump(subRoot, gain * 0.34, 0.13, 0, true, this.heartbeatDryGate ?? undefined);
      this.playCardiacThump(subRoot * 1.25, gain * 0.22, 0.11, 0.235, true, this.heartbeatDryGate ?? undefined);
    } else if (timbre === 'sub_pulse') {
      this.playCardiacThump(subRoot, gain * 0.30, 0.16, 0, false, this.heartbeatDryGate ?? undefined);
    } else if (timbre === 'wood_tap') {
      this.playSlowPadVoice(
        foldHzToRange(root * 1.5, 180, 360),
        'triangle',
        0.012,
        0.14,
        gain * 0.20,
        620,
        0.06,
        this.heartbeatDryGate ?? undefined,
        undefined
      );
    } else {
      // felt_tap
      this.playSlowPadVoice(
        root,
        'sine',
        0.025,
        0.26,
        gain * 0.18,
        480,
        0.06,
        this.heartbeatDryGate ?? undefined,
        undefined
      );
    }
  }

  private playSlowPadVoice(
    freqHz: number,
    type: OscillatorType,
    attackSec: number,
    decaySec: number,
    peakGain: number,
    lpfHz: number,
    wetSendLevel = 0.38,
    dryDest?: AudioNode,
    wetDest?: AudioNode
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || !Number.isFinite(peakGain) || peakGain <= 0.001) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(foldHzToRange(freqHz, 55, 1440), t0);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(clamp(lpfHz, 180, 1600), t0);
    lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peakGain, t0 + attackSec);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attackSec + decaySec);

    const wetSend = ctx.createGain();
    wetSend.gain.setValueAtTime(clamp(wetSendLevel, 0, 0.65), t0);

    osc.connect(lpf);
    lpf.connect(g);
    g.connect(dryDest ?? this.mixPreEqBus ?? this.safetyBus);
    g.connect(wetSend);
    wetSend.connect(wetDest ?? this.wetBus);

    let cleaned = false;
    let unregister: (() => void) | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      unregister?.();
      try {
        osc.disconnect();
        lpf.disconnect();
        g.disconnect();
        wetSend.disconnect();
      } catch {
        // ignore
      }
    };
    unregister = this.registerCleanup(ctx, cleanup);
    osc.onended = cleanup;
    osc.start(t0);
    osc.stop(t0 + attackSec + decaySec + 0.1);
  }

  private playStereoEnsembleVoice(
    freqHz: number,
    type: OscillatorType,
    attackSec: number,
    decaySec: number,
    peakGain: number,
    lpfHz: number,
    pan: number,
    delaySec = 0,
    detuneCents = 3.5,
    wetSendLevel = 0.38,
    dryDest?: AudioNode,
    wetDest?: AudioNode
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || !Number.isFinite(peakGain) || peakGain <= 0.0008) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delaySec;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(clamp(lpfHz, 180, 1650), t0);
    lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peakGain, t0 + attackSec);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attackSec + decaySec);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -0.85, 0.85), t0);

    const foldedHz = foldHzToRange(freqHz, 55, 1440);
    const oscL = ctx.createOscillator();
    const oscR = ctx.createOscillator();
    oscL.type = type;
    oscR.type = type;
    oscL.frequency.setValueAtTime(foldedHz, t0);
    oscR.frequency.setValueAtTime(foldedHz, t0);
    oscL.detune.setValueAtTime(-detuneCents, t0);
    oscR.detune.setValueAtTime(detuneCents, t0);

    const wetSend = ctx.createGain();
    wetSend.gain.setValueAtTime(clamp(wetSendLevel, 0, 0.65), t0);

    oscL.connect(lpf);
    oscR.connect(lpf);
    lpf.connect(g);
    g.connect(panner);
    panner.connect(dryDest ?? this.mixPreEqBus ?? this.safetyBus);
    panner.connect(wetSend);
    wetSend.connect(wetDest ?? this.wetBus);

    let cleaned = false;
    let unregister: (() => void) | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      unregister?.();
      try {
        oscL.disconnect();
        oscR.disconnect();
        lpf.disconnect();
        g.disconnect();
        panner.disconnect();
        wetSend.disconnect();
      } catch {
        // ignore
      }
    };
    unregister = this.registerCleanup(ctx, cleanup);
    oscL.onended = cleanup;
    oscL.start(t0);
    oscR.start(t0);
    oscL.stop(t0 + attackSec + decaySec + 0.12);
    oscR.stop(t0 + attackSec + decaySec + 0.12);
  }

  private playCelestialGlassNote(
    freqHz: number,
    peakGain: number,
    pan: number,
    delaySec = 0,
    wetSendLevel = 0.38,
    dryDest?: AudioNode,
    wetDest?: AudioNode
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || !Number.isFinite(peakGain) || peakGain <= 0.0008) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delaySec;
    const atk = 0.22;
    const dec = 4.2;
    const f1 = foldHzToRange(freqHz, 85, 1150);
    const f2 = f1 * 2.0;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(clamp(f1 * 2.4, 420, 1650), t0);
    lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -0.85, 0.85), t0);

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sine';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(f1, t0);
    osc2.frequency.setValueAtTime(f2, t0);

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.linearRampToValueAtTime(peakGain, t0 + atk);
    g1.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.linearRampToValueAtTime(peakGain * 0.15, t0 + atk);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec * 0.65);

    const wetSend = ctx.createGain();
    wetSend.gain.setValueAtTime(clamp(wetSendLevel, 0, 0.65), t0);

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(lpf);
    g2.connect(lpf);
    lpf.connect(panner);
    panner.connect(dryDest ?? this.mixPreEqBus ?? this.safetyBus);
    panner.connect(wetSend);
    wetSend.connect(wetDest ?? this.wetBus);

    let cleaned = false;
    let unregister: (() => void) | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      unregister?.();
      try {
        osc1.disconnect();
        osc2.disconnect();
        g1.disconnect();
        g2.disconnect();
        lpf.disconnect();
        panner.disconnect();
        wetSend.disconnect();
      } catch {
        // ignore
      }
    };
    unregister = this.registerCleanup(ctx, cleanup);
    osc1.onended = cleanup;
    osc1.start(t0);
    osc2.start(t0);
    osc1.stop(t0 + atk + dec + 0.12);
    osc2.stop(t0 + atk + dec + 0.12);
  }

  private playGlidePadVoice(
    startHz: number,
    endHz: number,
    attackSec: number,
    decaySec: number,
    peakGain: number,
    lpfHz: number,
    pan = 0,
    wetSendLevel = 0.38,
    dryDest?: AudioNode,
    wetDest?: AudioNode
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || !Number.isFinite(peakGain) || peakGain <= 0.001) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;

    let sHz = Number.isFinite(startHz) && startHz > 0 ? startHz : 192;
    let eHz = Number.isFinite(endHz) && endHz > 0 ? endHz : 192;
    while (Math.max(sHz, eHz) > 1080 && Math.min(sHz, eHz) * 0.5 >= 65) {
      sHz *= 0.5;
      eHz *= 0.5;
    }
    while (Math.min(sHz, eHz) < 65 && Math.max(sHz, eHz) * 2.0 <= 1080) {
      sHz *= 2.0;
      eHz *= 2.0;
    }

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(clamp(sHz, 65, 1080), t0);
    osc.frequency.exponentialRampToValueAtTime(clamp(eHz, 65, 1080), t0 + attackSec + decaySec * 0.55);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(clamp(lpfHz, 200, 1100), t0);
    lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peakGain, t0 + attackSec);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attackSec + decaySec);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -0.85, 0.85), t0);

    const wetSend = ctx.createGain();
    wetSend.gain.setValueAtTime(clamp(wetSendLevel, 0, 0.65), t0);

    osc.connect(lpf);
    lpf.connect(g);
    g.connect(panner);
    panner.connect(dryDest ?? this.mixPreEqBus ?? this.safetyBus);
    panner.connect(wetSend);
    wetSend.connect(wetDest ?? this.wetBus);

    let cleaned = false;
    let unregister: (() => void) | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      unregister?.();
      try {
        osc.disconnect();
        lpf.disconnect();
        g.disconnect();
        panner.disconnect();
        wetSend.disconnect();
      } catch {
        // ignore
      }
    };
    unregister = this.registerCleanup(ctx, cleanup);
    osc.onended = cleanup;
    osc.start(t0);
    osc.stop(t0 + attackSec + decaySec + 0.12);
  }

  private playVocalFormantVoice(
    freqHz: number,
    peakGain: number,
    attackSec: number,
    decaySec: number,
    pan = 0,
    delaySec = 0,
    wetSendLevel = 0.38,
    dryDest?: AudioNode,
    wetDest?: AudioNode
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || !Number.isFinite(peakGain) || peakGain <= 0.001) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delaySec;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(foldHzToRange(freqHz, 65, 780), t0);

    // Warm "Ooh" formant shaping (first formant ~340 Hz, dark silk LPF ~820 Hz)
    const f1 = ctx.createBiquadFilter();
    f1.type = 'peaking';
    f1.frequency.setValueAtTime(340, t0);
    f1.Q.setValueAtTime(2.4, t0);
    f1.gain.setValueAtTime(6.0, t0);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(820, t0);
    lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peakGain, t0 + attackSec);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attackSec + decaySec);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -0.85, 0.85), t0);

    const wetSend = ctx.createGain();
    wetSend.gain.setValueAtTime(clamp(wetSendLevel, 0, 0.65), t0);

    osc.connect(f1);
    f1.connect(lpf);
    lpf.connect(g);
    g.connect(panner);
    panner.connect(dryDest ?? this.mixPreEqBus ?? this.safetyBus);
    panner.connect(wetSend);
    wetSend.connect(wetDest ?? this.wetBus);

    let cleaned = false;
    let unregister: (() => void) | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      unregister?.();
      try {
        osc.disconnect();
        f1.disconnect();
        lpf.disconnect();
        g.disconnect();
        panner.disconnect();
        wetSend.disconnect();
      } catch {
        // ignore
      }
    };
    unregister = this.registerCleanup(ctx, cleanup);
    osc.onended = cleanup;
    osc.start(t0);
    osc.stop(t0 + attackSec + decaySec + 0.12);
  }

  private playCardiacThump(
    freqHz: number,
    peakGain: number,
    decaySec: number,
    delaySec: number,
    includeWarmHarmonic: boolean,
    dryDest?: AudioNode
  ) {
    if (!this.ctx || !this.safetyBus || !Number.isFinite(peakGain) || peakGain <= 0.001) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delaySec;

    const bands = includeWarmHarmonic
      ? [
          { mult: 1.0, amp: peakGain },
          { mult: 2.0, amp: peakGain * 0.42 }
        ]
      : [{ mult: 1.0, amp: peakGain }];

    for (const band of bands) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqHz * band.mult * 1.28, t0);
      osc.frequency.exponentialRampToValueAtTime(freqHz * band.mult, t0 + decaySec);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(band.amp, t0 + 0.016);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decaySec);

      osc.connect(g);
      g.connect(dryDest ?? this.mixPreEqBus ?? this.safetyBus);
      let cleaned = false;
      let unregister: (() => void) | null = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        unregister?.();
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      unregister = this.registerCleanup(ctx, cleanup);
      osc.onended = cleanup;
      osc.start(t0);
      osc.stop(t0 + decaySec + 0.06);
    }
  }

  private scheduleAmbientStep(
    now: number,
    volume: number,
    phaseZone: BreathPhaseZone = 0,
    immediatePreview = false
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus) return null;
    const ctx = this.ctx;
    this.activeAmbientSteps = this.activeAmbientSteps.filter((s) => s.ctx === ctx && now < (s as { expiresAtSec?: number }).expiresAtSec!);
    if (immediatePreview) {
      while (this.activeAmbientSteps.length > 0) {
        this.activeAmbientSteps.shift()!.evict();
      }
    } else {
      while (this.activeAmbientSteps.length >= 2) {
        this.activeAmbientSteps.shift()!.evict();
      }
    }

    const mix = this.getMix();
    const padLoop: AmbientPadLoopId =
      immediatePreview && mix.padLoop === 'off'
        ? 'chamber_strings'
        : mix.padLoop;
    const bassLoop = mix.bassLoop;
    const melodyLoop: AmbientMelodyLoopId =
      immediatePreview && mix.melodyLoop === 'off'
        ? 'upright_piano'
        : mix.melodyLoop;
    const textureLoop = mix.textureLoop;
    const style = mix.style;

    const gravMode = this.config.harmonicGravity ?? 'gentle';
    const harmonicGravityBias =
      gravMode === 'off'
        ? 0
        : gravMode === 'expressive'
          ? (this.smoothBreath - 0.5) * 1.0
          : (this.smoothBreath - 0.5) * 0.55;
    const effectiveBloom = clamp(this.config.goldenBloom + this.modOffsets.harmonic_bloom, 0, 1);

    const ev = this.loopEngine.nextStep({
      rootHz: this.getActiveRootPitch(),
      // Scenes stay in open, major harmony; the suspended minor chords are for the plain mix
      coherence: this.scene ? 0.56 + 0.44 * this.smoothGoal : this.smoothLock,
      alphaT: this.latestAlphaT,
      bloom: effectiveBloom,
      style,
      padLoop,
      bassLoop,
      melodyLoop,
      textureLoop,
      phaseZone,
      forcePreview: immediatePreview,
      temperament: this.config.temperament ?? 'just',
      harmonicGravityBias
    });

    this.currentAnchorHz = ev.anchorHz;
    this.currentChordRootRatio = ev.chord.rootRatio;
    this.currentChordName = ev.chord.name;
    this.currentAmbientMood = ev.mood;
    if (ev.isChordChange || ev.melodyNotes.length > 0) {
      this.lastMusicStepAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }

    this.ambientTapeFeedbackOffset = clamp(
      (ev.tapeEchoFeedback - (this.config.tapeEchoFeedback ?? 0.30)) * 0.45,
      -0.15,
      0.15
    );
    this.applySpaceAndTapeParameters(now);

    const stepDryBus = ctx.createGain();
    stepDryBus.gain.setValueAtTime(1.0, now);
    stepDryBus.connect(this.ambientBusIn ?? this.safetyBus);

    const stepWetBus = ctx.createGain();
    stepWetBus.gain.setValueAtTime(1.0, now);
    stepWetBus.connect(this.ambientWetGate ?? this.wetBus);

    let stepTapeBus: GainNode | undefined;
    if (this.ambientTapeGate ?? this.tapeSendGain) {
      stepTapeBus = ctx.createGain();
      stepTapeBus.gain.setValueAtTime(1.0, now);
      stepTapeBus.connect((this.ambientTapeGate ?? this.tapeSendGain) as AudioNode);
    }

    const stepCleanups: (() => void)[] = [];
    const stepCtx = {
      dryBus: stepDryBus,
      wetBus: stepWetBus,
      tapeBus: stepTapeBus,
      stepCleanups
    };

    const baseVol = clamp(volume, 0, 1);
    const delaySec = immediatePreview ? 0.02 : 0.04;

    if (ev.padFreqsHz && ev.padFreqsHz.length > 0) {
      this.playAmbientPadChord(ev.padFreqsHz, padLoop, baseVol, ev.suspension, delaySec, stepCtx);
    }
    if (ev.bassFreqHz !== null && ev.bassAccent > 0) {
      this.playAmbientBassNote(ev.bassFreqHz, bassLoop, baseVol * ev.bassAccent * (this.scene ? SCENE_BASS_LEVEL[bassLoop] ?? 1 : 1), ev.suspension, delaySec, style, stepCtx);
    }
    for (const note of ev.melodyNotes) {
      this.playAmbientMelodyNote(
        note.freqHz,
        melodyLoop,
        baseVol * note.velocity,
        note.pan,
        ev.suspension,
        delaySec + note.delaySec + (immediatePreview ? 0.12 : 0.04),
        stepCtx
      );
    }
    if (ev.textureAccent > 0) {
      this.playAmbientTextureStep(textureLoop, baseVol * ev.textureAccent, ev.suspension, delaySec, stepCtx);
    }

    let evicted = false;
    const evict = () => {
      if (evicted) return;
      evicted = true;
      for (const fn of stepCleanups) {
        try {
          fn();
        } catch {
          // ignore
        }
      }
      stepCleanups.length = 0;
      try {
        stepDryBus.disconnect();
        stepWetBus.disconnect();
        stepTapeBus?.disconnect();
      } catch {
        // ignore
      }
    };
    this.registerCleanup(ctx, evict);
    this.activeAmbientSteps.push(
      Object.assign({ ctx, createdAt: now, evict }, { expiresAtSec: now + 13.5 })
    );

    return ev;
  }

  private playAmbientPadChord(
    freqsHz: number[],
    padLoop: AmbientPadLoopId,
    volume: number,
    suspension: number,
    delaySec: number,
    stepCtx?: { dryBus: AudioNode; wetBus: AudioNode; tapeBus?: AudioNode; stepCleanups: (() => void)[] }
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || padLoop === 'off' || volume <= 0.01) return;
    const ctx = this.ctx;
    const bus = stepCtx?.dryBus ?? this.ambientBusIn ?? this.safetyBus;
    const wetDest = stepCtx?.wetBus ?? this.ambientWetGate ?? this.wetBus;
    const tapeDest = stepCtx?.tapeBus ?? this.ambientTapeGate ?? this.tapeSendGain ?? undefined;
    const shimmerSend = clamp((this.config.shimmerSend ?? 0) + this.modOffsets.shimmer_send, 0, 1);

    if (
      padLoop === 'chamber_strings' ||
      padLoop === 'upright_piano_chords' ||
      padLoop === 'bowed_glass' ||
      padLoop === 'muted_horn_choir' ||
      padLoop === 'bowed_vibe_pad' ||
      padLoop === 'clarinet_choir'
    ) {
      const sampleInst: SampledInstrumentId =
        padLoop === 'upright_piano_chords'
          ? 'upright_piano'
          : padLoop === 'muted_horn_choir'
            ? 'muted_horn'
            : padLoop === 'bowed_vibe_pad'
              ? 'bowed_vibraphone'
              : padLoop === 'clarinet_choir'
                ? 'warm_clarinet'
                : padLoop;
      const fallbackPad: AmbientPadLoopId =
        padLoop === 'chamber_strings' || padLoop === 'muted_horn_choir' || padLoop === 'clarinet_choir'
          ? 'tape_strings'
          : padLoop === 'upright_piano_chords'
            ? 'rhodes_cloud'
            : 'velvet_pad';
      const atk =
        padLoop === 'upright_piano_chords'
          ? 0.014
          : padLoop === 'muted_horn_choir' || padLoop === 'clarinet_choir'
            ? 1.15
            : padLoop === 'bowed_glass' || padLoop === 'bowed_vibe_pad'
              ? 2.6
              : 2.6;
      const rel = padLoop === 'upright_piano_chords' ? 4.6 : 8.0;
      const lpfHz =
        padLoop === 'bowed_glass' || padLoop === 'bowed_vibe_pad'
          ? 3200 - suspension * 400
          : padLoop === 'muted_horn_choir' || padLoop === 'clarinet_choir'
            ? 2100 - suspension * 380
            : padLoop === 'upright_piano_chords'
              ? 2400 - suspension * 450
              : 2500 - suspension * 500;
      const peakPerVoice =
        volume *
        (padLoop === 'upright_piano_chords'
          ? 0.052
          : padLoop === 'bowed_glass' || padLoop === 'bowed_vibe_pad'
            ? 0.036
            : 0.046);
      const wetSend = padLoop === 'bowed_glass' || padLoop === 'bowed_vibe_pad' ? 0.52 : padLoop === 'upright_piano_chords' ? 0.36 : 0.42;
      const tapeSend = padLoop === 'bowed_glass' || padLoop === 'bowed_vibe_pad' ? 0.26 : padLoop === 'upright_piano_chords' ? 0.22 : 0.18;
      const rollStep =
        padLoop === 'upright_piano_chords' ? 0.11 : padLoop === 'bowed_glass' ? 0.18 : 0.16;

      for (let i = 0; i < freqsHz.length; i++) {
        const f0 = clamp(freqsHz[i], 85, 920);
        const pan = freqsHz.length === 1 ? 0 : clamp((i % 2 === 0 ? -1 : 1) * (0.14 + i * 0.11), -0.68, 0.68);
        const played = this.instruments.playSampledNote({
          ctx,
          instrument: sampleInst,
          targetHz: f0,
          peakGain: peakPerVoice,
          attackSec: atk,
          releaseSec: rel,
          lpfHz,
          pan,
          delaySec: delaySec + i * rollStep,
          destBus: bus,
          wetBus: wetDest,
          wetSend,
          tapeSendBus: tapeDest ?? null,
          tapeSend,
          shimmerBus: this.ambientShimmerGate ?? this.shimmerBus ?? undefined,
          shimmerSend,
          onCleanupReady: stepCtx ? (fn) => stepCtx.stepCleanups.push(fn) : undefined
        });
        if (!played) {
          this.playAmbientPadChord([f0], fallbackPad, volume, suspension, delaySec + i * rollStep, stepCtx);
        }
      }
      return;
    }

    const isRhodes = padLoop === 'rhodes_cloud';
    const isStrings = padLoop === 'tape_strings';
    const atk = isRhodes ? 1.25 : isStrings ? 3.5 : 3.1;
    const dec = isRhodes ? 6.8 : isStrings ? 8.8 : 8.4;
    const detuneCents = isStrings ? 6.8 : isRhodes ? 3.2 : 4.2;
    const rollStep = isRhodes ? 0.08 : 0.14;
    const gainPerVoice = volume * (isStrings ? 0.024 : isRhodes ? 0.030 : 0.032);
    const baseLpf = isStrings ? 960 - suspension * 140 : isRhodes ? 1150 - suspension * 160 : 1180 - suspension * 180;

    for (let i = 0; i < freqsHz.length; i++) {
      const f0 = clamp(freqsHz[i], 85, 920);
      const t0 = ctx.currentTime + delaySec + i * rollStep;
      const pan = freqsHz.length === 1 ? 0 : clamp(((i % 2 === 0 ? -1 : 1) * (0.14 + i * 0.11)), -0.68, 0.68);

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(clamp(baseLpf + (freqsHz.length - i) * 45, 420, 1450), t0);
      lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(gainPerVoice, t0 + atk);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, t0);

      const tapeSend = ctx.createGain();
      tapeSend.gain.setValueAtTime(isRhodes ? 0.24 : 0.20, t0);

      const oscL = ctx.createOscillator();
      const oscR = ctx.createOscillator();
      oscL.type = isStrings ? 'sawtooth' : isRhodes ? 'sine' : 'triangle';
      oscR.type = isStrings ? 'sawtooth' : isRhodes ? 'sine' : 'triangle';
      oscL.frequency.setValueAtTime(f0, t0);
      oscR.frequency.setValueAtTime(f0, t0);
      oscL.detune.setValueAtTime(-detuneCents, t0);
      oscR.detune.setValueAtTime(detuneCents, t0);

      const oscOver = ctx.createOscillator();
      oscOver.type = 'sine';
      oscOver.frequency.setValueAtTime(isRhodes ? f0 * 2.0 : f0 * 0.5, t0);
      const gOver = ctx.createGain();
      if (isRhodes) {
        gOver.gain.setValueAtTime(0.24, t0);
        gOver.gain.exponentialRampToValueAtTime(0.015, t0 + 2.4);
      } else {
        gOver.gain.setValueAtTime(i === 0 ? 0.28 : 0.14, t0);
      }

      let woodBody: BiquadFilterNode | null = null;
      if (isStrings) {
        woodBody = ctx.createBiquadFilter();
        woodBody.type = 'peaking';
        woodBody.frequency.setValueAtTime(340, t0);
        woodBody.Q.setValueAtTime(1.5, t0);
        woodBody.gain.setValueAtTime(3.5, t0);
        oscL.connect(woodBody);
        oscR.connect(woodBody);
        oscOver.connect(gOver);
        gOver.connect(woodBody);
        woodBody.connect(lpf);
      } else {
        oscL.connect(lpf);
        oscR.connect(lpf);
        oscOver.connect(gOver);
        gOver.connect(lpf);
      }

      const padWetSend = ctx.createGain();
      padWetSend.gain.setValueAtTime(isStrings ? 0.24 : 0.28, t0);

      lpf.connect(env);
      env.connect(panner);
      panner.connect(bus);
      panner.connect(padWetSend);
      padWetSend.connect(wetDest);
      if (tapeDest) {
        panner.connect(tapeSend);
        tapeSend.connect(tapeDest);
      }

      let cleaned = false;
      let unregister: (() => void) | null = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        unregister?.();
        try {
          oscL.disconnect();
          oscR.disconnect();
          oscOver.disconnect();
          gOver.disconnect();
          woodBody?.disconnect();
          lpf.disconnect();
          env.disconnect();
          panner.disconnect();
          padWetSend.disconnect();
          tapeSend.disconnect();
        } catch {
          // ignore
        }
      };
      unregister = this.registerCleanup(ctx, cleanup);
      stepCtx?.stepCleanups.push(cleanup);
      oscL.onended = cleanup;

      const stopAt = t0 + atk + dec + 0.16;
      oscL.start(t0);
      oscR.start(t0);
      oscOver.start(t0);
      oscL.stop(stopAt);
      oscR.stop(stopAt);
      oscOver.stop(stopAt);
    }
  }

  private playAmbientBassNote(
    freqHz: number,
    bassLoop: AmbientBassLoopId,
    volume: number,
    _suspension: number,
    delaySec: number,
    style: AmbientMusicStyleId = 'velvet_drift',
    stepCtx?: { dryBus: AudioNode; wetBus: AudioNode; tapeBus?: AudioNode; stepCleanups: (() => void)[] }
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || bassLoop === 'off' || volume <= 0.01) return;
    const ctx = this.ctx;
    const bus = stepCtx?.dryBus ?? this.ambientBusIn ?? this.safetyBus;
    const wetDest = stepCtx?.wetBus ?? this.ambientWetGate ?? this.wetBus;
    const tapeDest = stepCtx?.tapeBus ?? this.ambientTapeGate ?? this.tapeSendGain ?? undefined;
    const t0 = ctx.currentTime + delaySec;

    if (
      bassLoop === 'bowed_cello' ||
      bassLoop === 'bowed_contrabass' ||
      bassLoop === 'muted_horn_pedal'
    ) {
      const inst: SampledInstrumentId =
        bassLoop === 'bowed_contrabass'
          ? 'bowed_contrabass'
          : bassLoop === 'muted_horn_pedal'
            ? 'muted_horn'
            : 'bowed_cello';
      const f0 =
        bassLoop === 'muted_horn_pedal'
          ? foldHzToRange(freqHz, 85, 195)
          : foldHzToRange(freqHz, 58, 130);
      const atk = style === 'cinematic_strings' ? 1.8 : 1.4;
      const rel = 6.8;
      const played = this.instruments.playSampledNote({
        ctx,
        instrument: inst,
        targetHz: f0,
        peakGain: volume * (inst === 'muted_horn' ? 0.115 : 0.145),
        attackSec: atk,
        releaseSec: rel,
        lpfHz: inst === 'muted_horn' ? 1250 : 950,
        pan: 0,
        delaySec,
        destBus: bus,
        wetBus: wetDest,
        wetSend: 0.25,
        tapeSendBus: tapeDest ?? null,
        tapeSend: 0.08,
        onCleanupReady: stepCtx ? (fn) => stepCtx.stepCleanups.push(fn) : undefined
      });
      if (!played) {
        this.playAmbientBassNote(f0, 'warm_pedal', volume, _suspension, delaySec, style, stepCtx);
        return;
      }
      // Quiet -14 dB pure sine chest anchor underneath the bowed cello section
      const oscSub = ctx.createOscillator();
      oscSub.type = 'sine';
      oscSub.frequency.setValueAtTime(f0, t0);
      const envSub = ctx.createGain();
      envSub.gain.setValueAtTime(0.0001, t0);
      envSub.gain.linearRampToValueAtTime(volume * 0.038, t0 + atk);
      envSub.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + rel);
      oscSub.connect(envSub);
      envSub.connect(bus);
      let cleanedSub = false;
      let unregisterSub: (() => void) | null = null;
      const cleanupSub = () => {
        if (cleanedSub) return;
        cleanedSub = true;
        unregisterSub?.();
        try {
          oscSub.disconnect();
          envSub.disconnect();
        } catch {
          // ignore
        }
      };
      unregisterSub = this.registerCleanup(ctx, cleanupSub);
      stepCtx?.stepCleanups.push(cleanupSub);
      oscSub.onended = cleanupSub;
      oscSub.start(t0);
      oscSub.stop(t0 + atk + rel + 0.1);
      return;
    }

    const f0 = foldHzToRange(freqHz, 52, 125);
    const isPulse = bassLoop === 'breath_pulse';
    const isPedal = bassLoop === 'warm_pedal';
    const atk = isPulse ? 0.26 : isPedal ? 2.6 : 1.35;
    const dec = isPulse ? 1.95 : isPedal ? 9.2 : 4.6;
    const breathScale = isPulse ? 0.76 + 0.24 * clamp(this.smoothBreath, 0, 1) : 1.0;
    const peakGain = volume * breathScale * (isPulse ? 0.125 : isPedal ? 0.108 : 0.112);

    const oscMain = ctx.createOscillator();
    oscMain.type = 'sine';
    oscMain.frequency.setValueAtTime(f0, t0);

    const oscHarm = ctx.createOscillator();
    oscHarm.type = 'sine';
    oscHarm.frequency.setValueAtTime(f0 * 2.0, t0);

    const gHarm = ctx.createGain();
    gHarm.gain.setValueAtTime(0.26, t0);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(185, t0);
    lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peakGain, t0 + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

    oscMain.connect(lpf);
    oscHarm.connect(gHarm);
    gHarm.connect(lpf);
    lpf.connect(env);
    env.connect(bus);
    let bassWetSend: GainNode | null = null;
    if (!isPulse) {
      bassWetSend = ctx.createGain();
      bassWetSend.gain.setValueAtTime(0.12, t0);
      env.connect(bassWetSend);
      bassWetSend.connect(wetDest);
    }

    let cleaned = false;
    let unregister: (() => void) | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      unregister?.();
      try {
        oscMain.disconnect();
        oscHarm.disconnect();
        gHarm.disconnect();
        lpf.disconnect();
        env.disconnect();
        bassWetSend?.disconnect();
      } catch {
        // ignore
      }
    };
    unregister = this.registerCleanup(ctx, cleanup);
    stepCtx?.stepCleanups.push(cleanup);
    oscMain.onended = cleanup;
    const stopAt = t0 + atk + dec + 0.12;
    oscMain.start(t0);
    oscHarm.start(t0);
    oscMain.stop(stopAt);
    oscHarm.stop(stopAt);
  }

  private playAmbientMelodyNote(
    freqHz: number,
    melodyLoop: AmbientMelodyLoopId,
    volume: number,
    pan: number,
    suspension: number,
    delaySec: number,
    stepCtx?: { dryBus: AudioNode; wetBus: AudioNode; tapeBus?: AudioNode; stepCleanups: (() => void)[] }
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || melodyLoop === 'off' || volume <= 0.01) return;
    const ctx = this.ctx;
    const bus = stepCtx?.dryBus ?? this.ambientBusIn ?? this.safetyBus;
    const wetDest = stepCtx?.wetBus ?? this.ambientWetGate ?? this.wetBus;
    const tapeDest = stepCtx?.tapeBus ?? this.ambientTapeGate ?? this.tapeSendGain ?? undefined;

    const shimmerSend = clamp((this.config.shimmerSend ?? 0) + this.modOffsets.shimmer_send, 0, 1);
    const sampledMelMap: Partial<Record<AmbientMelodyLoopId, SampledInstrumentId>> = {
      upright_piano: 'upright_piano',
      concert_harp: 'concert_harp',
      bowed_cello_melody: 'bowed_cello',
      concert_marimba: 'concert_marimba',
      concert_vibraphone: 'concert_vibraphone',
      bowed_vibraphone_lead: 'bowed_vibraphone',
      warm_flute: 'warm_flute',
      warm_clarinet: 'warm_clarinet',
      dan_tranh: 'dan_tranh',
      kalimba: 'kalimba',
      hand_chimes: 'hand_chimes'
    };
    const sampleInst = sampledMelMap[melodyLoop];
    if (sampleInst) {
      const targetHz =
        melodyLoop === 'bowed_cello_melody' || melodyLoop === 'warm_clarinet'
          ? foldHzToRange(freqHz, 145, 520)
          : foldRatioSafeHz(freqHz, 210, 880);
      const fallbackMel: AmbientMelodyLoopId =
        melodyLoop === 'upright_piano' || melodyLoop === 'concert_marimba'
          ? 'felt_piano'
          : melodyLoop === 'concert_harp' || melodyLoop === 'dan_tranh' || melodyLoop === 'hand_chimes' || melodyLoop === 'kalimba'
            ? 'glass_harmonics'
            : melodyLoop === 'concert_vibraphone' || melodyLoop === 'bowed_vibraphone_lead'
              ? 'vibraphone'
              : 'swell_guitar';
      const atk =
        melodyLoop === 'bowed_cello_melody'
          ? 0.95
          : melodyLoop === 'bowed_vibraphone_lead' || melodyLoop === 'warm_flute' || melodyLoop === 'warm_clarinet'
            ? 0.24
            : 0.008;
      const rel = melodyLoop === 'upright_piano' ? 4.6 : 4.4;
      const peakGain =
        volume *
        (melodyLoop === 'upright_piano'
          ? 0.072
          : melodyLoop === 'concert_harp' || melodyLoop === 'hand_chimes' || melodyLoop === 'kalimba'
            ? 0.068
            : 0.064);
      const lpfHz =
        melodyLoop === 'concert_harp' || melodyLoop === 'hand_chimes' || melodyLoop === 'dan_tranh'
          ? 3400 - suspension * 500
          : melodyLoop === 'upright_piano' || melodyLoop === 'concert_marimba' || melodyLoop === 'kalimba'
            ? 2650 - suspension * 500
            : 2150 - suspension * 350;
      const wetSend = melodyLoop === 'upright_piano' ? 0.35 : 0.42;
      const tapeSend =
        melodyLoop === 'concert_harp' || melodyLoop === 'dan_tranh' ? 0.48 : 0.42;

      const played = this.instruments.playSampledNote({
        ctx,
        instrument: sampleInst,
        targetHz,
        peakGain,
        attackSec: atk,
        releaseSec: rel,
        lpfHz,
        pan,
        delaySec,
        destBus: bus,
        wetBus: wetDest,
        wetSend,
        tapeSendBus: tapeDest ?? null,
        tapeSend,
        shimmerBus: this.ambientShimmerGate ?? this.shimmerBus ?? undefined,
        shimmerSend,
        onCleanupReady: stepCtx ? (fn) => stepCtx.stepCleanups.push(fn) : undefined
      });
      if (!played) {
        this.playAmbientMelodyNote(targetHz, fallbackMel, volume, pan, suspension, delaySec, stepCtx);
      }
      return;
    }

    const t0 = ctx.currentTime + delaySec;
    const f1 = foldRatioSafeHz(freqHz, 210, 880);
    const isGuitar = melodyLoop === 'swell_guitar';
    const isFelt = melodyLoop === 'felt_piano';
    const isGlass = melodyLoop === 'glass_harmonics';

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -0.72, 0.72), t0);

    const tapeSend = ctx.createGain();
    tapeSend.gain.setValueAtTime(isGuitar ? 0.54 : isGlass ? 0.50 : 0.38, t0);

    const melWetSend = ctx.createGain();
    melWetSend.gain.setValueAtTime(0.32, t0);

    panner.connect(bus);
    panner.connect(melWetSend);
    melWetSend.connect(wetDest);
    if (tapeDest) {
      panner.connect(tapeSend);
      tapeSend.connect(tapeDest);
    }

    if (isGuitar) {
      const atk = 1.45;
      const dec = 4.8;
      const peakGain = volume * 0.044;

      const oscL = ctx.createOscillator();
      const oscR = ctx.createOscillator();
      const oscH2 = ctx.createOscillator();
      const oscH3 = ctx.createOscillator();
      oscL.type = 'triangle';
      oscR.type = 'triangle';
      oscH2.type = 'sine';
      oscH3.type = 'sine';
      oscL.frequency.setValueAtTime(f1, t0);
      oscR.frequency.setValueAtTime(f1, t0);
      oscL.detune.setValueAtTime(-5.5, t0);
      oscR.detune.setValueAtTime(5.5, t0);
      oscH2.frequency.setValueAtTime(f1 * 2.0, t0);
      oscH3.frequency.setValueAtTime(f1 * 3.0, t0);

      const gH2 = ctx.createGain();
      gH2.gain.setValueAtTime(0.30, t0);
      const gH3 = ctx.createGain();
      gH3.gain.setValueAtTime(0.08, t0);

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);
      lpf.frequency.setValueAtTime(580, t0);
      lpf.frequency.linearRampToValueAtTime(clamp(1520 - suspension * 240, 960, 1520), t0 + atk);
      lpf.frequency.exponentialRampToValueAtTime(820, t0 + atk + dec);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(peakGain, t0 + atk);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

      oscL.connect(lpf);
      oscR.connect(lpf);
      oscH2.connect(gH2);
      oscH3.connect(gH3);
      gH2.connect(lpf);
      gH3.connect(lpf);
      lpf.connect(env);
      env.connect(panner);

      let cleaned = false;
      let unregister: (() => void) | null = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        unregister?.();
        try {
          oscL.disconnect();
          oscR.disconnect();
          oscH2.disconnect();
          oscH3.disconnect();
          gH2.disconnect();
          gH3.disconnect();
          lpf.disconnect();
          env.disconnect();
          panner.disconnect();
          melWetSend.disconnect();
          tapeSend.disconnect();
        } catch {
          // ignore
        }
      };
      unregister = this.registerCleanup(ctx, cleanup);
      stepCtx?.stepCleanups.push(cleanup);
      oscL.onended = cleanup;
      const stopAt = t0 + atk + dec + 0.14;
      oscL.start(t0);
      oscR.start(t0);
      oscH2.start(t0);
      oscH3.start(t0);
      oscL.stop(stopAt);
      oscR.stop(stopAt);
      oscH2.stop(stopAt);
      oscH3.stop(stopAt);
      return;
    }

    if (isFelt) {
      const atk = 0.026;
      const dec = 4.6;
      const peakGain = volume * 0.056;

      const oscMain = ctx.createOscillator();
      const oscWarm = ctx.createOscillator();
      const oscOver = ctx.createOscillator();
      oscMain.type = 'sine';
      oscWarm.type = 'triangle';
      oscOver.type = 'sine';
      oscMain.frequency.setValueAtTime(f1, t0);
      oscWarm.frequency.setValueAtTime(f1, t0);
      oscWarm.detune.setValueAtTime(1.8, t0);
      oscOver.frequency.setValueAtTime(f1 * 2.0, t0);

      const gMain = ctx.createGain();
      gMain.gain.setValueAtTime(0.0001, t0);
      gMain.gain.linearRampToValueAtTime(peakGain * 0.72, t0 + atk);
      gMain.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

      const gWarm = ctx.createGain();
      gWarm.gain.setValueAtTime(0.0001, t0);
      gWarm.gain.linearRampToValueAtTime(peakGain * 0.34, t0 + atk);
      gWarm.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec * 0.9);

      const gOver = ctx.createGain();
      gOver.gain.setValueAtTime(0.0001, t0);
      gOver.gain.linearRampToValueAtTime(peakGain * 0.20, t0 + atk);
      gOver.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + 0.85);

      // Soft muted felt hammer thump (32 ms)
      const oscThud = ctx.createOscillator();
      oscThud.type = 'triangle';
      oscThud.frequency.setValueAtTime(Math.max(55, f1 * 0.5), t0);
      const thudLpf = ctx.createBiquadFilter();
      thudLpf.type = 'lowpass';
      thudLpf.frequency.setValueAtTime(240, t0);
      thudLpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);
      const gThud = ctx.createGain();
      gThud.gain.setValueAtTime(0.0001, t0);
      gThud.gain.linearRampToValueAtTime(peakGain * 0.12, t0 + 0.024);
      gThud.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(960, t0);
      lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);

      oscMain.connect(gMain);
      oscWarm.connect(gWarm);
      oscOver.connect(gOver);
      gMain.connect(lpf);
      gWarm.connect(lpf);
      gOver.connect(lpf);
      lpf.connect(panner);

      oscThud.connect(thudLpf);
      thudLpf.connect(gThud);
      gThud.connect(panner);

      let cleaned = false;
      let unregister: (() => void) | null = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        unregister?.();
        try {
          oscMain.disconnect();
          oscWarm.disconnect();
          oscOver.disconnect();
          oscThud.disconnect();
          gMain.disconnect();
          gWarm.disconnect();
          gOver.disconnect();
          gThud.disconnect();
          thudLpf.disconnect();
          lpf.disconnect();
          panner.disconnect();
          melWetSend.disconnect();
          tapeSend.disconnect();
        } catch {
          // ignore
        }
      };
      unregister = this.registerCleanup(ctx, cleanup);
      stepCtx?.stepCleanups.push(cleanup);
      oscMain.onended = cleanup;
      const stopAt = t0 + atk + dec + 0.14;
      oscMain.start(t0);
      oscWarm.start(t0);
      oscOver.start(t0);
      oscThud.start(t0);
      oscMain.stop(stopAt);
      oscWarm.stop(stopAt);
      oscOver.stop(stopAt);
      oscThud.stop(t0 + 0.12);
      return;
    }

    if (isGlass) {
      const atk = 0.95;
      const dec = 5.0;
      const peakGain = volume * 0.042;

      const oscMain = ctx.createOscillator();
      const oscOct = ctx.createOscillator();
      oscMain.type = 'sine';
      oscOct.type = 'sine';
      oscMain.frequency.setValueAtTime(f1, t0);
      oscOct.frequency.setValueAtTime(f1 * 2.0, t0);

      const gMain = ctx.createGain();
      gMain.gain.setValueAtTime(0.0001, t0);
      gMain.gain.linearRampToValueAtTime(peakGain, t0 + atk);
      gMain.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

      const gOct = ctx.createGain();
      gOct.gain.setValueAtTime(0.0001, t0);
      gOct.gain.linearRampToValueAtTime(peakGain * 0.36, t0 + atk);
      gOct.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec * 0.72);

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(clamp(1650 - suspension * 260, 1100, 1750), t0);
      lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);

      oscMain.connect(gMain);
      oscOct.connect(gOct);
      gMain.connect(lpf);
      gOct.connect(lpf);
      lpf.connect(panner);

      let cleaned = false;
      let unregister: (() => void) | null = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        unregister?.();
        try {
          oscMain.disconnect();
          oscOct.disconnect();
          gMain.disconnect();
          gOct.disconnect();
          lpf.disconnect();
          panner.disconnect();
          melWetSend.disconnect();
          tapeSend.disconnect();
        } catch {
          // ignore
        }
      };
      unregister = this.registerCleanup(ctx, cleanup);
      stepCtx?.stepCleanups.push(cleanup);
      oscMain.onended = cleanup;
      const stopAt = t0 + atk + dec + 0.14;
      oscMain.start(t0);
      oscOct.start(t0);
      oscMain.stop(stopAt);
      oscOct.stop(stopAt);
      return;
    }

    // vibraphone: soft yarn mallet + gentle 3.4 Hz tremolo motor
    const atk = 0.042;
    const dec = 4.6;
    const peakGain = volume * 0.048;

    const oscMain = ctx.createOscillator();
    const oscBell = ctx.createOscillator();
    oscMain.type = 'sine';
    oscBell.type = 'sine';
    oscMain.frequency.setValueAtTime(f1, t0);
    oscBell.frequency.setValueAtTime(f1 * 4.0, t0);

    const gMain = ctx.createGain();
    gMain.gain.setValueAtTime(0.0001, t0);
    gMain.gain.linearRampToValueAtTime(peakGain, t0 + atk);
    gMain.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

    const gBell = ctx.createGain();
    gBell.gain.setValueAtTime(0.0001, t0);
    gBell.gain.linearRampToValueAtTime(peakGain * 0.14, t0 + atk);
    gBell.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + 0.38);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(1400, t0);
    lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);

    const tremOut = ctx.createGain();
    tremOut.gain.setValueAtTime(1.0, t0);
    const tremLfo = ctx.createOscillator();
    tremLfo.type = 'sine';
    tremLfo.frequency.setValueAtTime(3.4, t0);
    const tremDepth = ctx.createGain();
    tremDepth.gain.setValueAtTime(0.16, t0);
    tremLfo.connect(tremDepth);
    tremDepth.connect(tremOut.gain);

    oscMain.connect(gMain);
    oscBell.connect(gBell);
    gMain.connect(lpf);
    gBell.connect(lpf);
    lpf.connect(tremOut);
    tremOut.connect(panner);

    let cleaned = false;
    let unregister: (() => void) | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      unregister?.();
      try {
        oscMain.disconnect();
        oscBell.disconnect();
        gMain.disconnect();
        gBell.disconnect();
        lpf.disconnect();
        tremOut.disconnect();
        tremLfo.disconnect();
        tremDepth.disconnect();
        panner.disconnect();
        melWetSend.disconnect();
        tapeSend.disconnect();
      } catch {
        // ignore
      }
    };
    unregister = this.registerCleanup(ctx, cleanup);
    stepCtx?.stepCleanups.push(cleanup);
    oscMain.onended = cleanup;
    const stopAt = t0 + atk + dec + 0.14;
    oscMain.start(t0);
    oscBell.start(t0);
    tremLfo.start(t0);
    oscMain.stop(stopAt);
    oscBell.stop(stopAt);
    tremLfo.stop(stopAt);
  }

  private playAmbientTextureStep(
    textureLoop: AmbientTextureLoopId,
    volume: number,
    suspension: number,
    delaySec: number,
    stepCtx?: { dryBus: AudioNode; wetBus: AudioNode; tapeBus?: AudioNode; stepCleanups: (() => void)[] }
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || textureLoop === 'off' || volume <= 0.01) return;
    const ctx = this.ctx;
    const wetDest = stepCtx?.wetBus ?? this.ambientWetGate ?? this.wetBus;
    const tapeDest = stepCtx?.tapeBus ?? this.ambientTapeGate ?? this.tapeSendGain ?? undefined;
    const t0 = ctx.currentTime + delaySec;
    const baseHz = foldHzToRange(this.currentAnchorHz * this.currentChordRootRatio, 104, 220);

    if (textureLoop === 'warm_air') {
      const bus = stepCtx?.dryBus ?? this.ambientBusIn ?? this.safetyBus;
      let buf = this.noiseCache.get('brown');
      if (!buf || buf.sampleRate !== ctx.sampleRate) {
        buf = buildStereoNoiseBuffer(ctx, 'brown');
        this.noiseCache.set('brown', buf);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(460, t0);
      lpf.Q.setValueAtTime(BUTTERWORTH_Q_DB, t0);

      const atk = 1.6;
      const dec = 3.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(volume * 0.038, t0 + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

      const texWetSend = ctx.createGain();
      texWetSend.gain.setValueAtTime(0.16, t0);

      src.connect(lpf);
      lpf.connect(g);
      g.connect(texWetSend);
      texWetSend.connect(wetDest);
      g.connect(bus);

      let cleaned = false;
      let unregister: (() => void) | null = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        unregister?.();
        try {
          src.disconnect();
          lpf.disconnect();
          g.disconnect();
          texWetSend.disconnect();
        } catch {
          // ignore
        }
      };
      unregister = this.registerCleanup(ctx, cleanup);
      stepCtx?.stepCleanups.push(cleanup);
      src.onended = cleanup;
      src.start(t0);
      src.stop(t0 + atk + dec + 0.12);
      return;
    }

    if (textureLoop === 'tape_echo') {
      const atk = 2.4;
      const dec = 5.6;
      const peak = volume * 0.013;
      const voices = [
        { hz: clamp(baseHz * 2.0, 200, 920), pan: -0.55 },
        { hz: clamp(baseHz * 3.0, 260, 960), pan: 0.55 }
      ];
      for (const v of voices) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(v.hz, t0);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(peak, t0 + atk);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(v.pan, t0);
        osc.connect(g);
        g.connect(panner);
        panner.connect(wetDest);
        if (tapeDest) {
          panner.connect(tapeDest);
        }
        let cleaned = false;
        let unregister: (() => void) | null = null;
        const cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          unregister?.();
          try {
            osc.disconnect();
            g.disconnect();
            panner.disconnect();
          } catch {
            // ignore
          }
        };
        unregister = this.registerCleanup(ctx, cleanup);
        stepCtx?.stepCleanups.push(cleanup);
        osc.onended = cleanup;
        osc.start(t0);
        osc.stop(t0 + atk + dec + 0.14);
      }
      return;
    }

    // shimmer_wash: slow 3.0 s attack, 6.4 s decay octave-up fifth/ninth cloud (100% wet)
    const atk = 3.0;
    const dec = 6.4;
    const peak = volume * 0.014 * (1.15 - suspension * 0.35);
    const ratios = [2.0, 3.0, 4.5];
    for (let i = 0; i < ratios.length; i++) {
      const hz = Math.min(1320, baseHz * ratios[i]);
      const pan = i === 0 ? -0.42 : i === 1 ? 0.42 : 0;
      const oscL = ctx.createOscillator();
      const oscR = ctx.createOscillator();
      oscL.type = 'sine';
      oscR.type = 'sine';
      oscL.frequency.setValueAtTime(hz, t0);
      oscR.frequency.setValueAtTime(hz, t0);
      oscL.detune.setValueAtTime(-8, t0);
      oscR.detune.setValueAtTime(8, t0);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peak / ratios.length * 1.8, t0 + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, t0);

      oscL.connect(g);
      oscR.connect(g);
      g.connect(panner);
      panner.connect(wetDest);

      let cleaned = false;
      let unregister: (() => void) | null = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        unregister?.();
        try {
          oscL.disconnect();
          oscR.disconnect();
          g.disconnect();
          panner.disconnect();
        } catch {
          // ignore
        }
      };
      unregister = this.registerCleanup(ctx, cleanup);
      stepCtx?.stepCleanups.push(cleanup);
      oscL.onended = cleanup;
      const stopAt = t0 + atk + dec + 0.16;
      oscL.start(t0);
      oscR.start(t0);
      oscL.stop(stopAt);
      oscR.stop(stopAt);
    }
  }
}

function foldRatioSafeHz(hz: number, lo: number, hi: number): number {
  return foldHzToRange(hz, lo, hi);
}

export const alienAudioEngine = new AlienMeditativeAudioEngine();
