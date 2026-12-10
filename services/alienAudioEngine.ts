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
  FractalMusicComposer,
  ProceduralAmbientLoopEngine,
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
  type GoldenChordVoicing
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
  SampledInstrumentId
};
export {
  ALL_INSTRUMENT_SAMPLE_FILES,
  LIVING_DRONE_META,
  NATURE_BREATH_META,
  ProceduralAmbientLoopEngine,
  WILDLIFE_SYNC_META,
  WILDLIFE_TURNAROUND_META,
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
  | AlienLivingDroneTimbre;
export type AlienDroneBehavior = 'coherence_swell' | 'steady';
export type AlienSyncTimbre =
  | 'off'
  | 'cello_swell'
  | 'vocal_ooh'
  | 'tibetan_triad'
  | 'quartz_bloom'
  | AlienWildlifeSyncTimbre;
export type AlienTurnaroundTimbre =
  | 'off'
  | 'prosody_glide'
  | 'tibetan_bowl'
  | 'temple_gong'
  | 'felt_chord'
  | 'breath_swell'
  | AlienWildlifeTurnaroundTimbre;
export type AlienHeartbeatTimbre = 'off' | 'stethoscope' | 'sub_pulse' | 'wood_tap' | 'felt_tap';
export type AlienBreathSource = 'guided' | 'match_h10';

export interface AlienAudioMixerConfig {
  masterVolume: number;       // 0.05..1.0
  reverbMix: number;          // 0.0..1.0
  rootPitchHz: number;        // 80..340 Hz vocal humming & harmonic anchor
  voiceRange: AlienVoiceRangeId;
  breathSource: AlienBreathSource;
  noiseModel: AlienNoiseModel;
  breathVolume: number;       // 0.0..1.0
  breathBrightness: number;   // 0.0..1.0
  breathDepth: number;        // 0.1..1.0
  droneTimbre: AlienDroneTimbre;
  droneBehavior: AlienDroneBehavior;
  droneVolume: number;        // 0.0..1.0
  syncTimbre: AlienSyncTimbre;
  syncVolume: number;         // 0.0..1.0
  turnaroundTimbre: AlienTurnaroundTimbre;
  turnaroundVolume: number;   // 0.0..1.0
  heartbeatTimbre: AlienHeartbeatTimbre;
  heartbeatVolume: number;    // 0.0..1.0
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
    syncTimbre === 'quartz_bloom'
  ) {
    return syncTimbre;
  }
  return 'cello_swell';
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
  masterVolume: 0.78,
  reverbMix: 0.64,
  rootPitchHz: 128,
  voiceRange: 'baritone',
  breathSource: 'guided',
  noiseModel: 'brown',
  breathVolume: 0.34,
  breathBrightness: 0.38,
  breathDepth: 0.80,
  droneTimbre: 'off',
  droneBehavior: 'coherence_swell',
  droneVolume: 0.46,
  syncTimbre: 'cello_swell',
  syncVolume: 0.42,
  turnaroundTimbre: 'breath_swell',
  turnaroundVolume: 0.30,
  heartbeatTimbre: 'off',
  heartbeatVolume: 0.52,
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
    ...LIVING_DRONE_META.map((d) => d.id)
  ];
  const validBehavior: AlienDroneBehavior[] = ['coherence_swell', 'steady'];
  const validSync: AlienSyncTimbre[] = [
    'off',
    'cello_swell',
    'vocal_ooh',
    'tibetan_triad',
    'quartz_bloom',
    ...WILDLIFE_SYNC_META.map((s) => s.id)
  ];
  const validTurn: AlienTurnaroundTimbre[] = [
    'off',
    'prosody_glide',
    'tibetan_bowl',
    'temple_gong',
    'felt_chord',
    'breath_swell',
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
    'velvet_pad',
    'tape_strings',
    'rhodes_cloud',
    'off'
  ];
  const validBassLoops: AmbientBassLoopId[] = [
    'bowed_cello',
    'breath_pulse',
    'warm_pedal',
    'fifth_drift',
    'off'
  ];
  const validMelodyLoops: AmbientMelodyLoopId[] = [
    'upright_piano',
    'concert_harp',
    'bowed_cello_melody',
    'swell_guitar',
    'felt_piano',
    'glass_harmonics',
    'vibraphone',
    'off'
  ];
  const validTextureLoops: AmbientTextureLoopId[] = ['tape_echo', 'shimmer_wash', 'warm_air', 'off'];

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

  return {
    masterVolume: clamp(partial.masterVolume ?? base.masterVolume, 0.05, 1.0),
    reverbMix: clamp(partial.reverbMix ?? base.reverbMix, 0.0, 1.0),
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

function buildHallReverbIR(ctx: AudioContext, durationSec = 5.6): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * durationSec);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp1 = 0;
    let lp2 = 0;
    let seed = ch === 0 ? 0x2a7f13 : 0x9c4e71;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 4294967296) * 2 - 1;
    };
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const attack = Math.min(1, i / (sr * 0.055));
      const decay = 0.58 * Math.exp(-t * 3.8) + 0.42 * Math.exp(-t * 1.45);
      const alpha = 0.045 + 0.14 * Math.pow(1 - t, 1.6);
      lp1 += alpha * (rand() - lp1);
      lp2 += alpha * (lp1 - lp2);
      data[i] = lp2 * attack * decay * 0.34;
    }
  }
  return buf;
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

class AlienMeditativeAudioEngine {
  private ctx: AudioContext | null = null;
  private running = false;
  private config: AlienAudioMixerConfig = loadSavedMixerConfig();
  private mode: AlienAudioMode = 'chimes';
  private chamber: AlienChamberId = 'horizon';
  private unregisterArbiter: (() => void) | null = null;

  private legacyListeners = new Set<(active: boolean, volume: number, mode: AlienAudioMode) => void>();
  private configListeners = new Set<(cfg: AlienAudioMixerConfig, active: boolean) => void>();

  // Master safety stage (peak safety limiter — never pumps the breath wave)
  private safetyBus: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private wetGain: GainNode | null = null;

  // Dedicated Breath Wave bus (38 Hz HPF + 2-pole LPF cascade)
  private noiseCache = new Map<Exclude<AlienNoiseModel, 'off'>, AudioBuffer>();
  private activeNoiseModel: AlienNoiseModel = 'off';
  private noiseSrc: AudioBufferSourceNode | null = null;
  private breathHpf: BiquadFilterNode | null = null;
  private breathLpf1: BiquadFilterNode | null = null;
  private breathLpf2: BiquadFilterNode | null = null;
  private breathGain: GainNode | null = null;

  // Dedicated Polyvagal Humming Drone bus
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
  private tapeLpf: BiquadFilterNode | null = null;
  private tapeFeedback: GainNode | null = null;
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
  private syncingExternal = false;
  private cueCtx: AudioContext | null = null;
  private cueCtxTimer: number | null = null;

  constructor() {
    this.unsubSamples = this.samples.subscribeStatus((st) => {
      this.loadingListeners.forEach((fn) => fn(st));
    });

    audioArbiter.subscribeDuck(() => {
      if (this.running && this.ctx) {
        this.applyEffectiveMasterGain(this.ctx.currentTime);
      }
    });

    audioArbiter.subscribeBlindLock((locked) => {
      if (this.running && this.ctx) {
        this.applyEffectiveMasterGain(this.ctx.currentTime);
        if (locked) {
          this.samples.setLivingDroneTrack(null);
          this.samples.setLivingDroneGain(this.ctx.currentTime, 0.0001, 0.08, 6000);
          this.droneGain?.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
          this.ambientBreathGain?.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
        } else {
          this.applyDroneParameters(this.ctx.currentTime);
          this.applyAmbientBusShape(this.ctx.currentTime);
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
    const target = Math.max(
      0.0001,
      this.config.masterVolume * 0.88 * clamp(this.sessionFadeFactor, 0, 1) * duck
    );
    this.masterGain.gain.setTargetAtTime(target, now, 0.08);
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

  private preloadActiveSampleCues() {
    const syncMeta = WILDLIFE_SYNC_MAP[this.config.syncTimbre as AlienWildlifeSyncTimbre];
    this.samples.preloadCue('sync', syncMeta ? syncMeta.filename : null, syncMeta?.maxHfRatio);
    const turnMeta = WILDLIFE_TURNAROUND_MAP[this.config.turnaroundTimbre as AlienWildlifeTurnaroundTimbre];
    this.samples.preloadCue('turnaround', turnMeta ? turnMeta.filename : null, turnMeta?.maxHfRatio);
  }

  private preloadActiveInstrumentSamples() {
    if (!this.ctx || !this.config.ambientMusicEnabled) return;
    if (this.config.ambientPadLoop === 'chamber_strings') {
      this.instruments.preloadInstrument(this.ctx, 'chamber_strings');
    } else if (this.config.ambientPadLoop === 'upright_piano_chords') {
      this.instruments.preloadInstrument(this.ctx, 'upright_piano');
    } else if (this.config.ambientPadLoop === 'bowed_glass') {
      this.instruments.preloadInstrument(this.ctx, 'bowed_glass');
    }
    if (this.config.ambientBassLoop === 'bowed_cello') {
      this.instruments.preloadInstrument(this.ctx, 'bowed_cello');
    }
    if (this.config.ambientMelodyLoop === 'upright_piano') {
      this.instruments.preloadInstrument(this.ctx, 'upright_piano');
    } else if (this.config.ambientMelodyLoop === 'concert_harp') {
      this.instruments.preloadInstrument(this.ctx, 'concert_harp');
    } else if (this.config.ambientMelodyLoop === 'bowed_cello_melody') {
      this.instruments.preloadInstrument(this.ctx, 'bowed_cello');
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

  setMode(mode: AlienAudioMode) {
    if (this.mode === mode) return;
    this.mode = mode;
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
      if (this.masterGain) {
        this.applyEffectiveMasterGain(now);
      }
      if (this.wetGain) {
        this.wetGain.gain.setTargetAtTime(this.config.reverbMix * 0.55, now, 0.08);
      }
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

    // 1. Transparent peak safety limiter (normal signals stay cleanly below -2.5 dB -> zero pumping!)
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
    limiter.connect(masterGain);
    masterGain.connect(ctx.destination);
    this.safetyBus = limiter;
    this.masterGain = masterGain;

    // 2. Dark Velvet Hall Reverb Bus (5.6 s cavernous hall)
    const convolver = ctx.createConvolver();
    convolver.buffer = buildHallReverbIR(ctx, 5.6);
    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(this.config.reverbMix * 0.55, now);
    convolver.connect(wetGain);
    wetGain.connect(limiter);
    this.wetGain = wetGain;
    this.wetBus = ctx.createGain();
    this.wetBus.gain.setValueAtTime(1.0, now);
    this.wetBus.connect(convolver);

    // 2b. Dedicated Breath-Following Analog Tape Ambient Bus
    const ambientBusIn = ctx.createGain();
    ambientBusIn.gain.setValueAtTime(1.0, now);
    const ambientWarmthShaper = ctx.createWaveShaper();
    ambientWarmthShaper.curve = buildSoftTapeSaturationCurve();
    ambientWarmthShaper.oversample = '2x';
    const ambientBreathLpf = ctx.createBiquadFilter();
    ambientBreathLpf.type = 'lowpass';
    ambientBreathLpf.frequency.setValueAtTime(1100, now);
    ambientBreathLpf.Q.setValueAtTime(0.58, now);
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
    ambientDryGain.connect(limiter);
    ambientBreathGain.connect(ambientWetSend);
    ambientWetSend.connect(this.wetBus);

    this.ambientBusIn = ambientBusIn;
    this.ambientWarmthShaper = ambientWarmthShaper;
    this.ambientBreathLpf = ambientBreathLpf;
    this.ambientBreathGain = ambientBreathGain;
    this.ambientDryGain = ambientDryGain;
    this.ambientWetSend = ambientWetSend;

    // 2c. Stereo Ping-Pong Analog Tape Echo with Wow Drift
    const tapeSend = ctx.createGain();
    tapeSend.gain.setValueAtTime(0.36, now);
    const tapeDelayL = ctx.createDelay(2.0);
    tapeDelayL.delayTime.setValueAtTime(0.54, now);
    const tapeDelayR = ctx.createDelay(2.0);
    tapeDelayR.delayTime.setValueAtTime(0.78, now);
    const tapeLpf = ctx.createBiquadFilter();
    tapeLpf.type = 'lowpass';
    tapeLpf.frequency.setValueAtTime(1180, now);
    tapeLpf.Q.setValueAtTime(0.65, now);
    const tapeFb = ctx.createGain();
    tapeFb.gain.setValueAtTime(0.30, now);
    const tapePanL = ctx.createStereoPanner();
    tapePanL.pan.setValueAtTime(-0.64, now);
    const tapePanR = ctx.createStereoPanner();
    tapePanR.pan.setValueAtTime(0.64, now);
    const tapeWetTap = ctx.createGain();
    tapeWetTap.gain.setValueAtTime(0.38, now);

    const tapeWowLfo = ctx.createOscillator();
    tapeWowLfo.type = 'sine';
    tapeWowLfo.frequency.setValueAtTime(0.23, now);
    const tapeWowGain = ctx.createGain();
    tapeWowGain.gain.setValueAtTime(0.0018, now);
    tapeWowLfo.connect(tapeWowGain);
    tapeWowGain.connect(tapeDelayL.delayTime);
    tapeWowGain.connect(tapeDelayR.delayTime);
    tapeWowLfo.start(now);

    tapeSend.connect(tapeDelayL);
    tapeDelayL.connect(tapeLpf);
    tapeLpf.connect(tapePanL);
    tapePanL.connect(limiter);
    tapePanL.connect(tapeWetTap);
    tapeLpf.connect(tapeDelayR);
    tapeDelayR.connect(tapePanR);
    tapePanR.connect(limiter);
    tapePanR.connect(tapeWetTap);
    tapeWetTap.connect(this.wetBus);
    tapeDelayR.connect(tapeFb);
    tapeFb.connect(tapeDelayL);

    this.tapeSendGain = tapeSend;
    this.tapeDelayL = tapeDelayL;
    this.tapeDelayR = tapeDelayR;
    this.tapeLpf = tapeLpf;
    this.tapeFeedback = tapeFb;
    this.tapePanL = tapePanL;
    this.tapePanR = tapePanR;
    this.tapeWetTap = tapeWetTap;
    this.tapeWowLfo = tapeWowLfo;
    this.tapeWowGain = tapeWowGain;

    // 3. Dedicated Breath Wave Bus (38 Hz HPF + smooth dual-pole LPF cascade)
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.setValueAtTime(38, now);
    hpf.Q.setValueAtTime(0.7, now);

    const lpf1 = ctx.createBiquadFilter();
    lpf1.type = 'lowpass';
    lpf1.frequency.setValueAtTime(380, now);
    lpf1.Q.setValueAtTime(0.62, now);

    const lpf2 = ctx.createBiquadFilter();
    lpf2.type = 'lowpass';
    lpf2.frequency.setValueAtTime(380, now);
    lpf2.Q.setValueAtTime(0.62, now);

    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, now);

    const breathWetSend = ctx.createGain();
    breathWetSend.gain.setValueAtTime(0.20, now);

    hpf.connect(lpf1);
    lpf1.connect(lpf2);
    lpf2.connect(bGain);
    bGain.connect(limiter);
    bGain.connect(breathWetSend);
    breathWetSend.connect(this.wetBus);

    this.breathHpf = hpf;
    this.breathLpf1 = lpf1;
    this.breathLpf2 = lpf2;
    this.breathGain = bGain;
    this.samples.attach(ctx, hpf, limiter, this.wetBus);
    this.activeNoiseModel = 'off';
    this.applyNoiseModel(this.config.noiseModel);

    // 4. Dedicated Tunable Polyvagal Vocal-Humming Drone Bus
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
    dLpf.Q.setValueAtTime(0.68, now);

    const dGain = ctx.createGain();
    dGain.gain.setValueAtTime(0.0001, now);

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
    dGain.connect(limiter);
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
    this.applyDroneParameters(now);
    this.applyBreathShape(now);
    this.applyAmbientBusShape(now);
    this.preloadActiveSampleCues();
    this.preloadActiveInstrumentSamples();
    ctx.resume().catch(() => {});
    this.emit();

    return true;
  }

  stop() {
    const ctx = this.ctx;
    this.running = false;
    this.samples.detach();
    this.instruments.detach();
    audioArbiter.release(CHANNEL_ID);

    if (ctx && this.masterGain) {
      const now = ctx.currentTime;
      try {
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.14);
      } catch {
        // ignore
      }
      const toClose = ctx;
      const nSrc = this.noiseSrc;
      const dOscs = [
        this.droneOsc1,
        this.droneOsc2,
        this.droneOsc3,
        this.droneLfo,
        this.tapeWowLfo
      ].filter(Boolean) as OscillatorNode[];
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
        toClose.close().catch(() => {});
      }, 450);
    }

    this.ctx = null;
    this.safetyBus = null;
    this.masterGain = null;
    this.wetBus = null;
    this.wetGain = null;
    try {
      this.ambientBusIn?.disconnect();
      this.ambientWarmthShaper?.disconnect();
      this.ambientBreathLpf?.disconnect();
      this.ambientBreathGain?.disconnect();
      this.ambientDryGain?.disconnect();
      this.ambientWetSend?.disconnect();
      this.tapeSendGain?.disconnect();
      this.tapeDelayL?.disconnect();
      this.tapeDelayR?.disconnect();
      this.tapeLpf?.disconnect();
      this.tapeFeedback?.disconnect();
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
    this.tapeDelayL = null;
    this.tapeDelayR = null;
    this.tapeLpf = null;
    this.tapeFeedback = null;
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

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.breathHpf);
    src.start(this.ctx.currentTime);
    this.noiseSrc = src;
  }

  private applyBreathShape(now: number) {
    if (!this.breathLpf1 || !this.breathLpf2 || !this.breathGain) return;
    const isAuditioning = now < this.breathAuditionUntil;
    if ((this.config.noiseModel === 'off' && !isAuditioning) || (this.config.breathVolume <= 0.005 && !isAuditioning)) {
      this.breathGain.gain.setTargetAtTime(0.0001, now, 0.12);
      return;
    }
    const effectiveModel = this.config.noiseModel === 'off' ? 'brown' : this.config.noiseModel;
    const profile = ALIEN_NOISE_PROFILE_MAP[effectiveModel] ?? ALIEN_NOISE_PROFILE_MAP.brown;
    const rawBreath = isAuditioning ? 0.92 : clamp(this.smoothBreath, 0, 1);
    const env = Math.pow(rawBreath, 1.18);
    const bright = 0.24 + 0.76 * this.config.breathBrightness;
    const cutoff =
      profile.minCutoffHz +
      env * (profile.maxCutoffHz - profile.minCutoffHz) * bright +
      this.smoothLock * 75;
    const floorFrac = Math.max(0.08, 1.0 - this.config.breathDepth * 0.88);
    const effVol = isAuditioning ? Math.max(0.36, this.config.breathVolume) : this.config.breathVolume;
    const targetGain =
      effVol *
      profile.gainTrim *
      0.44 *
      (floorFrac + (1 - floorFrac) * env);

    const tau = isAuditioning ? 0.08 : 0.14;
    this.breathLpf1.frequency.setTargetAtTime(cutoff, now, tau);
    this.breathLpf2.frequency.setTargetAtTime(cutoff * 1.12, now, tau);
    this.breathGain.gain.setTargetAtTime(Math.max(0.0001, targetGain), now, isAuditioning ? 0.08 : 0.16);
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

    if ((timbre === 'off' && !isAuditioning) || (this.config.droneVolume <= 0.005 && !isAuditioning)) {
      this.samples.setLivingDroneTrack(null);
      this.samples.setLivingDroneGain(now, 0.0001, 0.18, 6000);
      this.droneGain.gain.setTargetAtTime(0.0001, now, 0.18);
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
      this.samples.setLivingDroneTrack(livingMeta.filename);
      const livingTarget = effVol * livingMeta.gainTrim * 0.46 * lockFactor * breathMod;
      this.samples.setLivingDroneGain(now, livingTarget, tau, livingMeta.lpfHz, livingMeta.wetSend);
      return;
    }

    this.samples.setLivingDroneTrack(null);
    this.samples.setLivingDroneGain(now, 0.0001, 0.14, 6000);
    const effectiveTimbre = timbre === 'off' ? 'vocal_hum' : timbre;
    const harmonicRoot =
      this.config.ambientMusicEnabled &&
      this.config.ambientBassLoop !== 'off' &&
      this.currentChordRootRatio > 0
        ? foldHzToRange(root * this.currentChordRootRatio, 65, 340)
        : root;
    const setOscType = (osc: OscillatorNode, next: OscillatorType) => {
      if (osc.type !== next) osc.type = next;
    };

    if (effectiveTimbre === 'vocal_hum') {
      setOscType(this.droneOsc1, 'triangle');
      setOscType(this.droneOsc2, 'sine');
      setOscType(this.droneOsc3, 'sine');
      this.droneOsc1.frequency.setTargetAtTime(harmonicRoot, now, 0.24);
      this.droneOsc2.frequency.setTargetAtTime(harmonicRoot * 1.5, now, 0.24);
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
      this.droneOsc2.frequency.setTargetAtTime(harmonicRoot * 1.5, now, 0.24);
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
      this.droneOsc2.frequency.setTargetAtTime(harmonicRoot * 1.5, now, 0.24);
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
      (!this.config.ambientMusicEnabled && !isAuditioning) ||
      (this.config.ambientMusicVolume <= 0.005 && !isAuditioning)
    ) {
      this.ambientBreathGain.gain.setTargetAtTime(0.0001, now, 0.24);
      this.ambientPrimed = false;
      return;
    }
    const rawBreath = isAuditioning ? 0.85 : clamp(this.smoothBreath, 0, 1);
    const suspension = computeSuspensionFactor(this.smoothLock);
    const minCut = 740 - suspension * 160;
    const maxCut = 2050 - suspension * 680;
    const cutoff = minCut + Math.pow(rawBreath, 1.15) * (maxCut - minCut);
    const tidalGain = 0.76 + 0.26 * rawBreath;
    this.ambientBreathLpf.frequency.setTargetAtTime(cutoff, now, 0.22);
    this.ambientBreathGain.gain.setTargetAtTime(tidalGain, now, 0.22);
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
    return snapToMusicalRoot(this.config.rootPitchHz).pitchHz;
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

    const coh = clamp(t.coherence, 0, 1);
    const lock = clamp(t.mayerLock, 0, 1);
    const breath = clamp(t.breathVal, 0, 1);
    const combinedLock = Math.max(coh, lock);

    // Smooth telemetry so breath LPF and drone swelling never jitter
    this.smoothBreath += (breath - this.smoothBreath) * 0.24;
    this.smoothLock += (combinedLock - this.smoothLock) * 0.14;
    this.latestAlphaT = clamp(t.alphaT || 1.0, 0.5, 1.5);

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

    this.applyBreathShape(now);
    this.applyDroneParameters(now);
    this.applyAmbientBusShape(now);
    this.samples.tick(now);

    const hasPhase =
      typeof t.breathPhaseRad === 'number' && Number.isFinite(t.breathPhaseRad);
    if (!this.breathPrimed) {
      this.breathPrimed = true;
      this.prevBreathVal = breath;
      this.prevBreathPhaseRad = hasPhase ? (t.breathPhaseRad as number) : null;
      return;
    }

    const blindLocked = audioArbiter.isBlindTrialLocked();
    if (this.mode !== 'air' && !blindLocked) {
      if (hasPhase && this.prevBreathPhaseRad !== null) {
        const phaseTurn = detectBreathPhaseTurnaround(
          this.prevBreathPhaseRad,
          t.breathPhaseRad as number
        );
        if (phaseTurn !== null && now - this.lastTurnChimeAt >= 2.0) {
          this.lastTurnChimeAt = now;
          const isCrest = phaseTurn === 'crest';
          if (!isCrest) {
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
      if (this.smoothLock >= 0.78 && now - this.lastSyncSwellAt >= 8.5) {
        this.lastSyncSwellAt = now;
        this.triggerSyncCue(this.getActiveRootPitch(), this.config.syncVolume * 0.85);
      }

      // Breath-phase-locked Weightless ambient engine (changes chords on inhale dawn, breathes with smoothBreath)
      const hasAnyLoopLayer =
        this.config.ambientPadLoop !== 'off' ||
        this.config.ambientBassLoop !== 'off' ||
        this.config.ambientMelodyLoop !== 'off' ||
        this.config.ambientTextureLoop !== 'off';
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
    const pitch = this.getActiveRootPitch() * (accuracy >= 0.75 ? 2.5 : 2.0);
    this.playSlowPadVoice(pitch, 'sine', 0.04, 2.0, this.config.turnaroundVolume * (0.14 + accuracy * 0.08), 960);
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

    this.composer.advanceHarmony(this.smoothLock);
    const chord = this.composer.nextGoldenChord({
      rootHz,
      voicing: this.config.goldenChord,
      scale: this.config.musicScale,
      bloom: this.config.goldenBloom,
      coherence: this.smoothLock,
      alphaT: this.latestAlphaT
    });
    for (const n of chord.notes) {
      if (timbre === 'cello_swell') {
        this.playStereoEnsembleVoice(
          n.freqHz,
          n.ratio > 1.8 ? 'triangle' : 'sawtooth',
          0.95,
          5.2,
          baseVol * 0.065 * n.weight,
          620,
          n.pan,
          n.delaySec,
          4.0
        );
      } else if (timbre === 'vocal_ooh') {
        this.playVocalFormantVoice(
          n.freqHz,
          baseVol * 0.09 * n.weight,
          1.1,
          5.0,
          n.pan,
          n.delaySec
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
          2.0
        );
        if (n.ratio === 1) {
          this.playCelestialGlassNote(n.freqHz * 3.0, baseVol * 0.032, -n.pan, n.delaySec + 0.08);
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
          3.2
        );
      }
    }

    if (chord.shimmerHz !== null) {
      this.playCelestialGlassNote(
        chord.shimmerHz,
        baseVol * 0.036 * Math.max(0.35, this.config.goldenBloom),
        0.24,
        0.95
      );
    }

    if (this.config.musicStyle === 'fractal' && !fallbackToCello) {
      const motif = this.composer.nextAmbientMotif({
        rootHz,
        scale: this.config.musicScale,
        voicing: this.config.goldenChord,
        bloom: this.config.goldenBloom,
        coherence: this.smoothLock,
        alphaT: this.latestAlphaT
      });
      const lead = motif.notes[0];
      if (lead) {
        this.playCelestialGlassNote(lead.freqHz, baseVol * 0.032 * lead.weight, lead.pan, 0.55);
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

    const phrase = this.composer.nextTurnaroundPhrase({
      rootHz,
      isCrest,
      scale: this.config.musicScale,
      voicing: this.config.goldenChord,
      bloom: this.config.goldenBloom,
      alphaT: this.latestAlphaT
    });

    if (timbre === 'prosody_glide') {
      this.playGlidePadVoice(phrase.startHz, phrase.endHz, 0.34, 2.8, baseVol * 0.125, 860, phrase.pan);
      this.playStereoEnsembleVoice(
        phrase.harmonyHz * 0.5,
        'sine',
        0.48,
        3.2,
        baseVol * 0.045,
        640,
        -phrase.pan * 0.6,
        0.12,
        2.5
      );
    } else if (timbre === 'tibetan_bowl') {
      this.playStereoEnsembleVoice(phrase.endHz, 'sine', 0.12, 4.2, baseVol * 0.10, 1080, phrase.pan, 0, 2.0);
      this.playCelestialGlassNote(phrase.harmonyHz, baseVol * 0.055, -phrase.pan, 0.20);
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
        2.2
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
        1.8
      );
    } else if (timbre === 'felt_chord') {
      this.playStereoEnsembleVoice(phrase.endHz, 'triangle', 0.16, 3.0, baseVol * 0.09, 720, phrase.pan, 0, 2.5);
      this.playCelestialGlassNote(phrase.harmonyHz, baseVol * 0.065, -phrase.pan, 0.16);
    } else {
      // breath_swell
      this.playCelestialGlassNote(phrase.endHz, baseVol * 0.095, phrase.pan, 0);
    }
  }

  private triggerHeartbeatCue(volume: number, stillness: number) {
    const timbre =
      this.config.heartbeatTimbre === 'off' && this.mode === 'pulse'
        ? 'sub_pulse'
        : this.config.heartbeatTimbre;
    if (timbre === 'off' || volume <= 0.01) return;

    this.lastHeartbeatAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const gain = clamp(volume, 0, 1) * (0.65 + 0.35 * stillness);
    const root = this.getActiveRootPitch();
    const subRoot = foldHzToRange(root, 46, 92);
    if (timbre === 'stethoscope') {
      this.playCardiacThump(subRoot, gain * 0.34, 0.13, 0, true);
      this.playCardiacThump(subRoot * 1.25, gain * 0.22, 0.11, 0.235, true);
    } else if (timbre === 'sub_pulse') {
      this.playCardiacThump(subRoot, gain * 0.30, 0.16, 0, false);
    } else if (timbre === 'wood_tap') {
      this.playSlowPadVoice(foldHzToRange(root * 1.5, 180, 360), 'triangle', 0.012, 0.14, gain * 0.20, 620);
    } else {
      // felt_tap
      this.playSlowPadVoice(root, 'sine', 0.025, 0.26, gain * 0.18, 480);
    }
  }

  private playSlowPadVoice(
    freqHz: number,
    type: OscillatorType,
    attackSec: number,
    decaySec: number,
    peakGain: number,
    lpfHz: number
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || peakGain <= 0.001) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(foldHzToRange(freqHz, 55, 1440), t0);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(clamp(lpfHz, 180, 1600), t0);
    lpf.Q.setValueAtTime(0.65, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peakGain, t0 + attackSec);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attackSec + decaySec);

    osc.connect(lpf);
    lpf.connect(g);
    g.connect(this.safetyBus);
    g.connect(this.wetBus);

    osc.onended = () => {
      try {
        osc.disconnect();
        lpf.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
    };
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
    detuneCents = 3.5
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || peakGain <= 0.0008) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delaySec;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(clamp(lpfHz, 180, 1650), t0);
    lpf.Q.setValueAtTime(0.65, t0);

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

    oscL.connect(lpf);
    oscR.connect(lpf);
    lpf.connect(g);
    g.connect(panner);
    panner.connect(this.safetyBus);
    panner.connect(this.wetBus);

    oscL.onended = () => {
      try {
        oscL.disconnect();
        oscR.disconnect();
        lpf.disconnect();
        g.disconnect();
        panner.disconnect();
      } catch {
        // ignore
      }
    };
    oscL.start(t0);
    oscR.start(t0);
    oscL.stop(t0 + attackSec + decaySec + 0.12);
    oscR.stop(t0 + attackSec + decaySec + 0.12);
  }

  private playCelestialGlassNote(freqHz: number, peakGain: number, pan: number, delaySec = 0) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || peakGain <= 0.0008) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delaySec;
    const atk = 0.22;
    const dec = 4.2;
    const f1 = foldHzToRange(freqHz, 85, 1150);
    const f2 = f1 * 2.0;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(clamp(f1 * 2.4, 420, 1650), t0);
    lpf.Q.setValueAtTime(0.6, t0);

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

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(lpf);
    g2.connect(lpf);
    lpf.connect(panner);
    panner.connect(this.safetyBus);
    panner.connect(this.wetBus);

    osc1.onended = () => {
      try {
        osc1.disconnect();
        osc2.disconnect();
        g1.disconnect();
        g2.disconnect();
        lpf.disconnect();
        panner.disconnect();
      } catch {
        // ignore
      }
    };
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
    pan = 0
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || peakGain <= 0.001) return;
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
    lpf.Q.setValueAtTime(0.65, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peakGain, t0 + attackSec);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attackSec + decaySec);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -0.85, 0.85), t0);

    osc.connect(lpf);
    lpf.connect(g);
    g.connect(panner);
    panner.connect(this.safetyBus);
    panner.connect(this.wetBus);

    osc.onended = () => {
      try {
        osc.disconnect();
        lpf.disconnect();
        g.disconnect();
        panner.disconnect();
      } catch {
        // ignore
      }
    };
    osc.start(t0);
    osc.stop(t0 + attackSec + decaySec + 0.12);
  }

  private playVocalFormantVoice(
    freqHz: number,
    peakGain: number,
    attackSec: number,
    decaySec: number,
    pan = 0,
    delaySec = 0
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || peakGain <= 0.001) return;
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
    lpf.Q.setValueAtTime(0.68, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peakGain, t0 + attackSec);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attackSec + decaySec);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -0.85, 0.85), t0);

    osc.connect(f1);
    f1.connect(lpf);
    lpf.connect(g);
    g.connect(panner);
    panner.connect(this.safetyBus);
    panner.connect(this.wetBus);

    osc.onended = () => {
      try {
        osc.disconnect();
        f1.disconnect();
        lpf.disconnect();
        g.disconnect();
        panner.disconnect();
      } catch {
        // ignore
      }
    };
    osc.start(t0);
    osc.stop(t0 + attackSec + decaySec + 0.12);
  }

  private playCardiacThump(
    freqHz: number,
    peakGain: number,
    decaySec: number,
    delaySec: number,
    includeWarmHarmonic: boolean
  ) {
    if (!this.ctx || !this.safetyBus || peakGain <= 0.001) return;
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
      g.connect(this.safetyBus);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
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
    const padLoop: AmbientPadLoopId =
      immediatePreview && this.config.ambientPadLoop === 'off'
        ? 'chamber_strings'
        : this.config.ambientPadLoop;
    const bassLoop = this.config.ambientBassLoop;
    const melodyLoop: AmbientMelodyLoopId =
      immediatePreview && this.config.ambientMelodyLoop === 'off'
        ? 'upright_piano'
        : this.config.ambientMelodyLoop;
    const textureLoop = this.config.ambientTextureLoop;
    const style = this.config.ambientMusicStyle;

    const ev = this.loopEngine.nextStep({
      rootHz: this.getActiveRootPitch(),
      coherence: this.smoothLock,
      alphaT: this.latestAlphaT,
      bloom: this.config.goldenBloom,
      style,
      padLoop,
      bassLoop,
      melodyLoop,
      textureLoop,
      phaseZone,
      forcePreview: immediatePreview
    });

    this.currentAnchorHz = ev.anchorHz;
    this.currentChordRootRatio = ev.chord.rootRatio;
    this.currentChordName = ev.chord.name;
    this.currentAmbientMood = ev.mood;
    if (ev.isChordChange || ev.melodyNotes.length > 0) {
      this.lastMusicStepAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }

    if (this.tapeFeedback) {
      this.tapeFeedback.gain.setTargetAtTime(clamp(ev.tapeEchoFeedback, 0.2, 0.52), now, 0.3);
    }

    const baseVol = clamp(volume, 0, 1);
    const delaySec = immediatePreview ? 0.02 : 0.04;

    if (ev.padFreqsHz && ev.padFreqsHz.length > 0) {
      this.playAmbientPadChord(ev.padFreqsHz, padLoop, baseVol, ev.suspension, delaySec);
    }
    if (ev.bassFreqHz !== null && ev.bassAccent > 0) {
      this.playAmbientBassNote(ev.bassFreqHz, bassLoop, baseVol * ev.bassAccent, ev.suspension, delaySec, style);
    }
    for (const note of ev.melodyNotes) {
      this.playAmbientMelodyNote(
        note.freqHz,
        melodyLoop,
        baseVol * note.velocity,
        note.pan,
        ev.suspension,
        delaySec + note.delaySec + (immediatePreview ? 0.12 : 0.04)
      );
    }
    if (ev.textureAccent > 0) {
      this.playAmbientTextureStep(textureLoop, baseVol * ev.textureAccent, ev.suspension, delaySec);
    }

    return ev;
  }

  private playAmbientPadChord(
    freqsHz: number[],
    padLoop: AmbientPadLoopId,
    volume: number,
    suspension: number,
    delaySec: number
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || padLoop === 'off' || volume <= 0.01) return;
    const ctx = this.ctx;
    const bus = this.ambientBusIn ?? this.safetyBus;

    if (
      padLoop === 'chamber_strings' ||
      padLoop === 'upright_piano_chords' ||
      padLoop === 'bowed_glass'
    ) {
      const sampleInst: SampledInstrumentId =
        padLoop === 'upright_piano_chords' ? 'upright_piano' : padLoop;
      const fallbackPad: AmbientPadLoopId =
        padLoop === 'chamber_strings'
          ? 'tape_strings'
          : padLoop === 'upright_piano_chords'
            ? 'rhodes_cloud'
            : 'velvet_pad';
      const atk =
        padLoop === 'upright_piano_chords' ? 0.014 : padLoop === 'bowed_glass' ? 2.8 : 2.6;
      const rel =
        padLoop === 'upright_piano_chords' ? 4.6 : padLoop === 'bowed_glass' ? 8.0 : 8.4;
      const lpfHz =
        padLoop === 'bowed_glass'
          ? 3200 - suspension * 400
          : padLoop === 'upright_piano_chords'
            ? 2400 - suspension * 450
            : 2500 - suspension * 500;
      const peakPerVoice =
        volume *
        (padLoop === 'upright_piano_chords' ? 0.052 : padLoop === 'bowed_glass' ? 0.036 : 0.046);
      const wetSend = padLoop === 'bowed_glass' ? 0.52 : padLoop === 'upright_piano_chords' ? 0.36 : 0.42;
      const tapeSend = padLoop === 'bowed_glass' ? 0.26 : padLoop === 'upright_piano_chords' ? 0.22 : 0.18;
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
          wetBus: this.wetBus,
          wetSend,
          tapeSendBus: this.tapeSendGain,
          tapeSend
        });
        if (!played) {
          this.playAmbientPadChord([f0], fallbackPad, volume, suspension, delaySec + i * rollStep);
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
      lpf.Q.setValueAtTime(0.62, t0);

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

      lpf.connect(env);
      env.connect(panner);
      panner.connect(bus);
      if (this.tapeSendGain) {
        panner.connect(tapeSend);
        tapeSend.connect(this.tapeSendGain);
      }

      oscL.onended = () => {
        try {
          oscL.disconnect();
          oscR.disconnect();
          oscOver.disconnect();
          gOver.disconnect();
          woodBody?.disconnect();
          lpf.disconnect();
          env.disconnect();
          panner.disconnect();
          tapeSend.disconnect();
        } catch {
          // ignore
        }
      };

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
    style: AmbientMusicStyleId = 'velvet_drift'
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || bassLoop === 'off' || volume <= 0.01) return;
    const ctx = this.ctx;
    const bus = this.ambientBusIn ?? this.safetyBus;
    const t0 = ctx.currentTime + delaySec;

    if (bassLoop === 'bowed_cello') {
      const f0 = foldHzToRange(freqHz, 58, 130);
      const atk = style === 'cinematic_strings' ? 1.8 : 1.4;
      const rel = 6.8;
      const played = this.instruments.playSampledNote({
        ctx,
        instrument: 'bowed_cello',
        targetHz: f0,
        peakGain: volume * 0.145,
        attackSec: atk,
        releaseSec: rel,
        lpfHz: 950,
        pan: 0,
        delaySec,
        destBus: bus,
        wetBus: this.wetBus,
        wetSend: 0.25,
        tapeSendBus: this.tapeSendGain,
        tapeSend: 0.08
      });
      if (!played) {
        this.playAmbientBassNote(f0, 'warm_pedal', volume, _suspension, delaySec, style);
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
      oscSub.onended = () => {
        try {
          oscSub.disconnect();
          envSub.disconnect();
        } catch {
          // ignore
        }
      };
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
    lpf.Q.setValueAtTime(0.65, t0);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peakGain, t0 + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

    oscMain.connect(lpf);
    oscHarm.connect(gHarm);
    gHarm.connect(lpf);
    lpf.connect(env);
    env.connect(bus);
    if (!isPulse) {
      env.connect(this.wetBus);
    }

    oscMain.onended = () => {
      try {
        oscMain.disconnect();
        oscHarm.disconnect();
        gHarm.disconnect();
        lpf.disconnect();
        env.disconnect();
      } catch {
        // ignore
      }
    };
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
    delaySec: number
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || melodyLoop === 'off' || volume <= 0.01) return;
    const ctx = this.ctx;
    const bus = this.ambientBusIn ?? this.safetyBus;

    if (
      melodyLoop === 'upright_piano' ||
      melodyLoop === 'concert_harp' ||
      melodyLoop === 'bowed_cello_melody'
    ) {
      const targetHz =
        melodyLoop === 'bowed_cello_melody'
          ? foldHzToRange(freqHz, 130, 440)
          : foldRatioSafeHz(freqHz, 210, 880);
      const sampleInst: SampledInstrumentId =
        melodyLoop === 'bowed_cello_melody' ? 'bowed_cello' : melodyLoop;
      const fallbackMel: AmbientMelodyLoopId =
        melodyLoop === 'upright_piano'
          ? 'felt_piano'
          : melodyLoop === 'concert_harp'
            ? 'glass_harmonics'
            : 'swell_guitar';
      const atk = melodyLoop === 'bowed_cello_melody' ? 0.95 : 0.008;
      const rel = melodyLoop === 'upright_piano' ? 4.6 : 4.4;
      const peakGain =
        volume *
        (melodyLoop === 'upright_piano' ? 0.072 : melodyLoop === 'concert_harp' ? 0.068 : 0.064);
      const lpfHz =
        melodyLoop === 'concert_harp'
          ? 3400 - suspension * 500
          : melodyLoop === 'upright_piano'
            ? 2650 - suspension * 500
            : 1850 - suspension * 350;
      const wetSend = melodyLoop === 'upright_piano' ? 0.35 : 0.42;
      const tapeSend =
        melodyLoop === 'concert_harp' ? 0.48 : melodyLoop === 'bowed_cello_melody' ? 0.44 : 0.42;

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
        wetBus: this.wetBus,
        wetSend,
        tapeSendBus: this.tapeSendGain,
        tapeSend
      });
      if (!played) {
        this.playAmbientMelodyNote(targetHz, fallbackMel, volume, pan, suspension, delaySec);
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

    panner.connect(bus);
    panner.connect(this.wetBus);
    if (this.tapeSendGain) {
      panner.connect(tapeSend);
      tapeSend.connect(this.tapeSendGain);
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
      lpf.Q.setValueAtTime(0.68, t0);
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

      oscL.onended = () => {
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
          tapeSend.disconnect();
        } catch {
          // ignore
        }
      };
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
      const gThud = ctx.createGain();
      gThud.gain.setValueAtTime(0.0001, t0);
      gThud.gain.linearRampToValueAtTime(peakGain * 0.14, t0 + 0.008);
      gThud.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.032);

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(960, t0);
      lpf.Q.setValueAtTime(0.62, t0);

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

      oscMain.onended = () => {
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
          tapeSend.disconnect();
        } catch {
          // ignore
        }
      };
      const stopAt = t0 + atk + dec + 0.14;
      oscMain.start(t0);
      oscWarm.start(t0);
      oscOver.start(t0);
      oscThud.start(t0);
      oscMain.stop(stopAt);
      oscWarm.stop(stopAt);
      oscOver.stop(stopAt);
      oscThud.stop(t0 + 0.06);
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
      lpf.Q.setValueAtTime(0.58, t0);

      oscMain.connect(gMain);
      oscOct.connect(gOct);
      gMain.connect(lpf);
      gOct.connect(lpf);
      lpf.connect(panner);

      oscMain.onended = () => {
        try {
          oscMain.disconnect();
          oscOct.disconnect();
          gMain.disconnect();
          gOct.disconnect();
          lpf.disconnect();
          panner.disconnect();
          tapeSend.disconnect();
        } catch {
          // ignore
        }
      };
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
    lpf.Q.setValueAtTime(0.6, t0);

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

    oscMain.onended = () => {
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
        tapeSend.disconnect();
      } catch {
        // ignore
      }
    };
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
    delaySec: number
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || textureLoop === 'off' || volume <= 0.01) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delaySec;
    const baseHz = foldHzToRange(this.currentAnchorHz * this.currentChordRootRatio, 104, 220);

    if (textureLoop === 'warm_air') {
      const bus = this.ambientBusIn ?? this.safetyBus;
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
      lpf.Q.setValueAtTime(0.65, t0);

      const atk = 1.6;
      const dec = 3.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(volume * 0.038, t0 + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

      src.connect(lpf);
      lpf.connect(g);
      g.connect(this.wetBus);
      g.connect(bus);

      src.onended = () => {
        try {
          src.disconnect();
          lpf.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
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
        panner.connect(this.wetBus);
        if (this.tapeSendGain) {
          panner.connect(this.tapeSendGain);
        }
        osc.onended = () => {
          try {
            osc.disconnect();
            g.disconnect();
            panner.disconnect();
          } catch {
            // ignore
          }
        };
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
      panner.connect(this.wetBus);

      oscL.onended = () => {
        try {
          oscL.disconnect();
          oscR.disconnect();
          g.disconnect();
          panner.disconnect();
        } catch {
          // ignore
        }
      };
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
