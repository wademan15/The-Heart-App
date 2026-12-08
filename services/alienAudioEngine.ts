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
import type { AlienChamberId } from '../components/alien/alienTypes.ts';
import {
  FractalMusicComposer,
  ProceduralAmbientLoopEngine,
  classifyAmbientMood,
  computeJazzinessFactor,
  type AmbientBassLoopId,
  type AmbientMelodyLoopId,
  type AmbientMoodMode,
  type AmbientPadLoopId,
  type AmbientTextureLoopId,
  type FractalMusicScale,
  type FractalMusicStyle,
  type GoldenChordVoicing
} from './fractalMusicEngine.ts';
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
  AmbientPadLoopId,
  AmbientTextureLoopId,
  FractalMusicScale,
  FractalMusicStyle,
  GoldenChordVoicing
};
export {
  LIVING_DRONE_META,
  NATURE_BREATH_META,
  ProceduralAmbientLoopEngine,
  WILDLIFE_SYNC_META,
  WILDLIFE_TURNAROUND_META,
  classifyAmbientMood,
  computeJazzinessFactor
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

export interface AlienAudioMixerConfig {
  masterVolume: number;       // 0.05..1.0
  reverbMix: number;          // 0.0..1.0
  rootPitchHz: number;        // 80..340 Hz vocal humming & harmonic anchor
  voiceRange: AlienVoiceRangeId;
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
  if (label.startsWith('inhale')) {
    return normalizePhaseRad(p * Math.PI);
  }
  if (label.startsWith('exhale')) {
    return normalizePhaseRad(Math.PI + p * Math.PI);
  }
  if (label.includes('hold')) {
    if (label.includes('full') || label.includes('in')) return Math.PI;
    if (label.includes('empty') || label.includes('out')) return 0;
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
  reverbMix: 0.56,
  rootPitchHz: 128,
  voiceRange: 'baritone',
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
  turnaroundVolume: 0.32,
  heartbeatTimbre: 'off',
  heartbeatVolume: 0.52,
  goldenChord: 'golden_69',
  goldenBloom: 0.68,
  musicScale: 'lydian',
  musicStyle: 'fractal',
  ambientMusicEnabled: true,
  ambientMusicVolume: 0.74,
  ambientPadLoop: 'warm_pad',
  ambientBassLoop: 'moving_bass',
  ambientMelodyLoop: 'electric_piano',
  ambientTextureLoop: 'cosmic_echo'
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
  const validPadLoops: AmbientPadLoopId[] = ['warm_pad', 'tape_strings', 'rhodes_cloud', 'off'];
  const validBassLoops: AmbientBassLoopId[] = ['moving_bass', 'upright_jazz', 'sub_pulse', 'off'];
  const validMelodyLoops: AmbientMelodyLoopId[] = [
    'electric_piano',
    'harp_arp',
    'vibraphone',
    'glass_marimba',
    'off'
  ];
  const validTextureLoops: AmbientTextureLoopId[] = ['cosmic_echo', 'shimmer_wash', 'vinyl_brush', 'off'];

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
    ambientPadLoop:
      partial.ambientPadLoop && validPadLoops.includes(partial.ambientPadLoop)
        ? partial.ambientPadLoop
        : base.ambientPadLoop,
    ambientBassLoop:
      partial.ambientBassLoop && validBassLoops.includes(partial.ambientBassLoop)
        ? partial.ambientBassLoop
        : base.ambientBassLoop,
    ambientMelodyLoop:
      partial.ambientMelodyLoop && validMelodyLoops.includes(partial.ambientMelodyLoop)
        ? partial.ambientMelodyLoop
        : base.ambientMelodyLoop,
    ambientTextureLoop:
      partial.ambientTextureLoop && validTextureLoops.includes(partial.ambientTextureLoop)
        ? partial.ambientTextureLoop
        : base.ambientTextureLoop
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

function buildHallReverbIR(ctx: AudioContext, durationSec = 4.2): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * durationSec);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    let seed = ch === 0 ? 0x2a7f13 : 0x9c4e71;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 4294967296) * 2 - 1;
    };
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const attack = Math.min(1, i / (sr * 0.042));
      const decay = 0.62 * Math.exp(-t * 4.0) + 0.38 * Math.exp(-t * 1.65);
      const alpha = 0.05 + 0.16 * (1 - t);
      lp += alpha * (rand() - lp);
      data[i] = lp * attack * decay * 0.32;
    }
  }
  return buf;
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
  private lastTurnaroundAtMs = 0;
  private lastTurnaroundCrest = true;
  private lastSyncAtMs = 0;
  private lastHeartbeatAtMs = 0;
  private nextLoopStepAt = 0;
  private currentChordRootRatio = 1;
  private currentChordName = 'I maj9';
  private currentAmbientMood: AmbientMoodMode = 'serene';
  private lastMusicStepAtMs = 0;
  private tapeSendGain: GainNode | null = null;
  private tapeDelayL: DelayNode | null = null;
  private tapeDelayR: DelayNode | null = null;
  private tapeLpf: BiquadFilterNode | null = null;
  private tapeFeedback: GainNode | null = null;
  private tapePanL: StereoPannerNode | null = null;
  private tapePanR: StereoPannerNode | null = null;
  private brushNoiseCache: AudioBuffer | null = null;
  private samples = new BiofeedbackSampleEngine();
  private loadingListeners = new Set<(state: SoundscapeLoadingState) => void>();
  private unsubSamples: (() => void) | null = null;

  constructor() {
    this.unsubSamples = this.samples.subscribeStatus((st) => {
      this.loadingListeners.forEach((fn) => fn(st));
    });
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
    if (this.running && this.ctx && this.config.ambientMusicEnabled) {
      this.nextLoopStepAt = Math.min(this.nextLoopStepAt, this.ctx.currentTime + 0.04);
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
    this.config = clampAlienAudioMixerConfig(this.config, partial);
    persistMixerConfig(this.config);

    if (this.running && this.ctx) {
      const now = this.ctx.currentTime;
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(this.config.masterVolume * 0.88, now, 0.06);
      }
      if (this.wetGain) {
        this.wetGain.gain.setTargetAtTime(this.config.reverbMix * 0.55, now, 0.08);
      }
      if (this.config.noiseModel !== prevNoise || this.config.noiseModel !== this.activeNoiseModel) {
        this.applyNoiseModel(this.config.noiseModel);
      }
      this.applyDroneParameters(now);
      this.applyBreathShape(now);
      this.preloadActiveSampleCues();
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
      this.unregisterArbiter = audioArbiter.register(CHANNEL_ID, 'DRONE', () => this.stop());
    }
    audioArbiter.claim(CHANNEL_ID, 'DRONE');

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
    masterGain.gain.setTargetAtTime(this.config.masterVolume * 0.88, now, 0.08);
    limiter.connect(masterGain);
    masterGain.connect(ctx.destination);
    this.safetyBus = limiter;
    this.masterGain = masterGain;

    // 2. Warm Hall Reverb Bus (4.2 s stone room)
    const convolver = ctx.createConvolver();
    convolver.buffer = buildHallReverbIR(ctx, 4.2);
    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(this.config.reverbMix * 0.55, now);
    convolver.connect(wetGain);
    wetGain.connect(limiter);
    this.wetGain = wetGain;
    this.wetBus = ctx.createGain();
    this.wetBus.gain.setValueAtTime(1.0, now);
    this.wetBus.connect(convolver);

    // 2b. Stereo Ping-Pong Tape Echo Bus for lush psychedelic-jazz ambient reflections
    const tapeSend = ctx.createGain();
    tapeSend.gain.setValueAtTime(0.32, now);
    const tapeDelayL = ctx.createDelay(2.0);
    tapeDelayL.delayTime.setValueAtTime(0.42, now);
    const tapeDelayR = ctx.createDelay(2.0);
    tapeDelayR.delayTime.setValueAtTime(0.63, now);
    const tapeLpf = ctx.createBiquadFilter();
    tapeLpf.type = 'lowpass';
    tapeLpf.frequency.setValueAtTime(1650, now);
    tapeLpf.Q.setValueAtTime(0.7, now);
    const tapeFb = ctx.createGain();
    tapeFb.gain.setValueAtTime(0.22, now);
    const tapePanL = ctx.createStereoPanner();
    tapePanL.pan.setValueAtTime(-0.62, now);
    const tapePanR = ctx.createStereoPanner();
    tapePanR.pan.setValueAtTime(0.62, now);
    const tapeWetTap = ctx.createGain();
    tapeWetTap.gain.setValueAtTime(0.28, now);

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
    this.nextLoopStepAt = now + 0.12;
    this.currentChordRootRatio = 1;
    this.currentChordName = this.loopEngine.getCurrentState().currentChordName;
    this.currentAmbientMood = 'serene';
    this.lastMusicStepAtMs = 0;
    this.lastTurnChimeAt = now - 2.0;
    this.lastWildlifeTurnAt = now - 9.0;
    this.lastWildlifeSyncAt = now - 10.0;
    this.lastSyncSwellAt = now - 3.0;
    this.lastBeatToneAt = now - 0.8;
    this.lastResumeTryAt = now;
    this.breathAuditionUntil = 0;

    this.running = true;
    this.applyDroneParameters(now);
    this.applyBreathShape(now);
    this.preloadActiveSampleCues();
    ctx.resume().catch(() => {});
    this.emit();

    return true;
  }

  stop() {
    const ctx = this.ctx;
    this.running = false;
    this.samples.detach();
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
      const dOscs = [this.droneOsc1, this.droneOsc2, this.droneOsc3, this.droneLfo].filter(Boolean) as OscillatorNode[];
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
      this.tapeSendGain?.disconnect();
      this.tapeDelayL?.disconnect();
      this.tapeDelayR?.disconnect();
      this.tapeLpf?.disconnect();
      this.tapeFeedback?.disconnect();
      this.tapePanL?.disconnect();
      this.tapePanR?.disconnect();
    } catch {
      // ignore
    }
    this.tapeSendGain = null;
    this.tapeDelayL = null;
    this.tapeDelayR = null;
    this.tapeLpf = null;
    this.tapeFeedback = null;
    this.tapePanL = null;
    this.tapePanR = null;
    this.brushNoiseCache = null;
    this.noiseSrc = null;
    this.noiseCache.clear();
    this.breathAuditionUntil = 0;
    this.droneAuditionUntil = 0;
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
      this.triggerHeartbeatCue(Math.max(0.28, this.config.heartbeatVolume), 0.9);
    } else if (channel === 'ambient') {
      this.scheduleAmbientStep(now, Math.max(0.45, this.config.ambientMusicVolume), true);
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
    this.samples.tick(now);

    const hasPhase =
      typeof t.breathPhaseRad === 'number' && Number.isFinite(t.breathPhaseRad);
    if (!this.breathPrimed) {
      this.breathPrimed = true;
      this.prevBreathVal = breath;
      this.prevBreathPhaseRad = hasPhase ? (t.breathPhaseRad as number) : null;
      return;
    }

    if (this.mode !== 'air') {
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

      // Procedural 4-bar ambient loop engine (morphs psychedelic-jazzy <-> serene coherent harmony)
      const hasAnyLoopLayer =
        this.config.ambientPadLoop !== 'off' ||
        this.config.ambientBassLoop !== 'off' ||
        this.config.ambientMelodyLoop !== 'off' ||
        this.config.ambientTextureLoop !== 'off';
      if (
        this.config.ambientMusicEnabled &&
        this.config.ambientMusicVolume > 0.005 &&
        hasAnyLoopLayer &&
        now + 0.14 >= this.nextLoopStepAt
      ) {
        if (this.nextLoopStepAt < now - 0.5) {
          this.nextLoopStepAt = now + 0.04;
        }
        const ev = this.scheduleAmbientStep(now, this.config.ambientMusicVolume, false);
        this.nextLoopStepAt += ev ? ev.stepDurationSec : 0.68;
      } else if (!this.config.ambientMusicEnabled) {
        this.currentChordRootRatio = 1;
      }
    }

    this.prevBreathVal = breath;
    this.prevBreathPhaseRad = hasPhase ? (t.breathPhaseRad as number) : null;
  }

  onHeartbeat(_chamber: AlienChamberId, _ratio = 1.0, _coherence = 0.5, stillness = 0.8) {
    if (!this.running || !this.ctx || !this.safetyBus) return;
    if (this.mode === 'air') return;

    const now = this.ctx.currentTime;
    const isPulseActive = this.config.heartbeatTimbre !== 'off' || this.mode === 'pulse';
    if (!isPulseActive) return;

    if (now - this.lastBeatToneAt < 0.28) return;
    this.lastBeatToneAt = now;
    this.triggerHeartbeatCue(this.config.heartbeatVolume, stillness);
  }

  triggerDecodeTick(_beatIndex: number) {
    // Keep tutorial transitions serene without sharp digital ticks
  }

  triggerResonanceBloom(chamber: AlienChamberId, _streak = 1, manual = false) {
    if (!this.running || !this.ctx || this.mode === 'air') return;
    this.chamber = chamber;
    const now = this.ctx.currentTime;
    const minGap = manual ? 1.8 : 7.2;
    if (now - this.lastSyncSwellAt < minGap) return;
    this.lastSyncSwellAt = now;
    this.triggerSyncCue(this.getActiveRootPitch(), this.config.syncVolume, false, manual);
  }

  triggerInteroStarChime(accuracy: number) {
    if (!this.running || !this.ctx || this.mode === 'air') return;
    const pitch = this.getActiveRootPitch() * (accuracy >= 0.75 ? 2.5 : 2.0);
    this.playSlowPadVoice(pitch, 'sine', 0.04, 2.0, this.config.turnaroundVolume * (0.14 + accuracy * 0.08), 960);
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

  private scheduleAmbientStep(now: number, volume: number, immediatePreview = false) {
    if (!this.ctx || !this.safetyBus || !this.wetBus) return null;
    const padLoop: AmbientPadLoopId =
      immediatePreview && this.config.ambientPadLoop === 'off' ? 'warm_pad' : this.config.ambientPadLoop;
    const bassLoop = this.config.ambientBassLoop;
    const melodyLoop: AmbientMelodyLoopId =
      immediatePreview && this.config.ambientMelodyLoop === 'off'
        ? 'electric_piano'
        : this.config.ambientMelodyLoop;
    const textureLoop = this.config.ambientTextureLoop;

    const ev = this.loopEngine.nextStep({
      rootHz: this.getActiveRootPitch(),
      coherence: this.smoothLock,
      alphaT: this.latestAlphaT,
      bloom: this.config.goldenBloom,
      padLoop,
      bassLoop,
      melodyLoop,
      textureLoop
    });

    this.currentChordRootRatio = ev.chord.rootRatio;
    this.currentChordName = ev.chord.name;
    this.currentAmbientMood = ev.mood;
    if (ev.isBarStart || ev.melodyFreqHz !== null) {
      this.lastMusicStepAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }

    if (this.tapeFeedback) {
      this.tapeFeedback.gain.setTargetAtTime(clamp(ev.tapeEchoFeedback, 0.12, 0.48), now, 0.25);
    }

    const baseVol = clamp(volume, 0, 1);
    const delaySec = immediatePreview
      ? 0.02
      : clamp(this.nextLoopStepAt + ev.swingDelaySec - now, 0, 0.45);

    if (ev.padFreqsHz && ev.padFreqsHz.length > 0) {
      this.playAmbientPadChord(ev.padFreqsHz, padLoop, baseVol, ev.jazziness, delaySec);
    }
    if (ev.bassFreqHz !== null && ev.bassAccent > 0) {
      this.playAmbientBassNote(ev.bassFreqHz, bassLoop, baseVol * ev.bassAccent, ev.jazziness, delaySec);
    }
    if (ev.melodyFreqHz !== null && ev.melodyVelocity > 0) {
      this.playAmbientMelodyNote(
        ev.melodyFreqHz,
        melodyLoop,
        baseVol * ev.melodyVelocity,
        ev.melodyPan,
        ev.jazziness,
        delaySec
      );
    }
    if (ev.textureAccent > 0) {
      this.playAmbientTextureStep(textureLoop, baseVol * ev.textureAccent, ev.jazziness, delaySec);
    }

    return ev;
  }

  private playAmbientPadChord(
    freqsHz: number[],
    padLoop: AmbientPadLoopId,
    volume: number,
    jazziness: number,
    delaySec: number
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || padLoop === 'off') return;
    const isRhodes = padLoop === 'rhodes_cloud';
    const isStrings = padLoop === 'tape_strings';
    const atk = isRhodes ? 0.08 : 1.15;
    const dec = isRhodes ? 3.8 : 4.6;
    const lpfHz = isStrings ? 780 + jazziness * 260 : isRhodes ? 1150 : 620 + jazziness * 280;
    const oscType: OscillatorType = isStrings ? 'sawtooth' : isRhodes ? 'sine' : 'triangle';
    const gainPerVoice = volume * (isStrings ? 0.026 : isRhodes ? 0.032 : 0.034);
    const detune = isStrings ? 6.5 : 3.2;

    for (let i = 0; i < freqsHz.length; i++) {
      const pan = ((i % 2 === 0 ? -1 : 1) * (0.18 + i * 0.14));
      this.playStereoEnsembleVoice(
        freqsHz[i],
        oscType,
        atk,
        dec,
        gainPerVoice,
        lpfHz,
        pan,
        delaySec + (isRhodes ? i * 0.045 : i * 0.09),
        detune
      );
    }
  }

  private playAmbientBassNote(
    freqHz: number,
    bassLoop: AmbientBassLoopId,
    volume: number,
    jazziness: number,
    delaySec: number
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || bassLoop === 'off' || volume <= 0.01) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delaySec;
    const f0 = foldHzToRange(freqHz, 52, 165);
    const isUpright = bassLoop === 'upright_jazz';
    const isSub = bassLoop === 'sub_pulse';
    const atk = isUpright ? 0.032 : isSub ? 0.045 : 0.16;
    const dec = isUpright ? 1.15 : isSub ? 1.95 : 3.4;
    const peakGain = volume * (isUpright ? 0.115 : isSub ? 0.125 : 0.105);

    const oscMain = ctx.createOscillator();
    oscMain.type = isUpright ? 'triangle' : 'sine';
    if (isUpright) {
      oscMain.frequency.setValueAtTime(f0 * 0.965, t0);
      oscMain.frequency.exponentialRampToValueAtTime(f0, t0 + 0.036);
    } else {
      oscMain.frequency.setValueAtTime(f0, t0);
    }

    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.setValueAtTime(f0 * (isSub ? 1.0 : 2.0), t0);

    const gSub = ctx.createGain();
    gSub.gain.setValueAtTime(isSub ? 0.22 : isUpright ? 0.28 : 0.18, t0);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(isUpright ? 290 + jazziness * 80 : isSub ? 190 : 250 + jazziness * 100, t0);
    lpf.Q.setValueAtTime(0.7, t0);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peakGain, t0 + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

    oscMain.connect(lpf);
    oscSub.connect(gSub);
    gSub.connect(lpf);
    lpf.connect(env);
    env.connect(this.safetyBus);
    if (!isSub) {
      env.connect(this.wetBus);
    }

    oscMain.onended = () => {
      try {
        oscMain.disconnect();
        oscSub.disconnect();
        gSub.disconnect();
        lpf.disconnect();
        env.disconnect();
      } catch {
        // ignore
      }
    };
    oscMain.start(t0);
    oscSub.start(t0);
    oscMain.stop(t0 + atk + dec + 0.1);
    oscSub.stop(t0 + atk + dec + 0.1);
  }

  private playAmbientMelodyNote(
    freqHz: number,
    melodyLoop: AmbientMelodyLoopId,
    volume: number,
    pan: number,
    jazziness: number,
    delaySec: number
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || melodyLoop === 'off' || volume <= 0.01) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delaySec;
    const f1 = foldRatioSafeHz(freqHz, 210, 1080);
    const isEp = melodyLoop === 'electric_piano';
    const isHarp = melodyLoop === 'harp_arp';
    const isVibe = melodyLoop === 'vibraphone';
    const atk = isEp || isHarp || isVibe ? 0.022 : 0.015;
    const dec = isHarp ? 2.4 : isVibe ? 2.8 : isEp ? 2.2 : 1.65;
    const peakGain = volume * (isEp ? 0.056 : isHarp ? 0.05 : isVibe ? 0.048 : 0.052);

    const oscMain = ctx.createOscillator();
    oscMain.type = isHarp ? 'triangle' : 'sine';
    oscMain.frequency.setValueAtTime(f1, t0);

    const oscBell = ctx.createOscillator();
    oscBell.type = isVibe ? 'sine' : 'triangle';
    oscBell.frequency.setValueAtTime(isVibe ? f1 * 3.0 : f1 * 2.0, t0);

    const gMain = ctx.createGain();
    gMain.gain.setValueAtTime(0.0001, t0);
    gMain.gain.linearRampToValueAtTime(peakGain, t0 + atk);
    gMain.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + dec);

    const gBell = ctx.createGain();
    gBell.gain.setValueAtTime(0.0001, t0);
    gBell.gain.linearRampToValueAtTime(peakGain * (isEp ? 0.24 : isHarp ? 0.18 : 0.14), t0 + atk);
    gBell.gain.exponentialRampToValueAtTime(0.0001, t0 + atk + (isEp ? 0.22 : dec * 0.48));

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(clamp(1200 + jazziness * 480, 700, 1850), t0);
    lpf.Q.setValueAtTime(0.65, t0);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -0.78, 0.78), t0);

    const tapeSend = ctx.createGain();
    tapeSend.gain.setValueAtTime(0.26 + jazziness * 0.44, t0);

    oscMain.connect(gMain);
    oscBell.connect(gBell);
    gMain.connect(lpf);
    gBell.connect(lpf);
    lpf.connect(panner);
    panner.connect(this.safetyBus);
    panner.connect(this.wetBus);
    if (this.tapeSendGain) {
      panner.connect(tapeSend);
      tapeSend.connect(this.tapeSendGain);
    }

    oscMain.onended = () => {
      try {
        oscMain.disconnect();
        oscBell.disconnect();
        gMain.disconnect();
        gBell.disconnect();
        lpf.disconnect();
        panner.disconnect();
        tapeSend.disconnect();
      } catch {
        // ignore
      }
    };
    oscMain.start(t0);
    oscBell.start(t0);
    oscMain.stop(t0 + atk + dec + 0.1);
    oscBell.stop(t0 + atk + dec + 0.1);
  }

  private getBrushNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (this.brushNoiseCache && this.brushNoiseCache.sampleRate === this.ctx.sampleRate) {
      return this.brushNoiseCache;
    }
    const sr = this.ctx.sampleRate;
    const len = Math.max(1024, Math.floor(sr * 0.24));
    const buf = this.ctx.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);
    let seed = 0x91e10da5;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = (seed / 4294967296) * 2 - 1;
      ch[i] = white * 0.35;
    }
    this.brushNoiseCache = buf;
    return buf;
  }

  private playAmbientTextureStep(
    textureLoop: AmbientTextureLoopId,
    volume: number,
    jazziness: number,
    delaySec: number
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || textureLoop === 'off' || volume <= 0.01) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delaySec;

    if (textureLoop === 'vinyl_brush') {
      const noiseBuf = this.getBrushNoiseBuffer();
      if (!noiseBuf) return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bpf = ctx.createBiquadFilter();
      bpf.type = 'bandpass';
      bpf.frequency.setValueAtTime(1950 + jazziness * 550, t0);
      bpf.Q.setValueAtTime(1.25, t0);
      const g = ctx.createGain();
      const peak = volume * (0.018 + jazziness * 0.012);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
      src.connect(bpf);
      bpf.connect(g);
      g.connect(this.safetyBus);
      g.connect(this.wetBus);
      src.onended = () => {
        try {
          src.disconnect();
          bpf.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      src.start(t0);
      src.stop(t0 + 0.20);
      return;
    }

    const shimmerHz = foldHzToRange(this.getActiveRootPitch() * this.currentChordRootRatio * (textureLoop === 'cosmic_echo' ? 4.0 : 3.0), 380, 1280);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(shimmerHz, t0);
    const g = ctx.createGain();
    const peak = volume * (textureLoop === 'cosmic_echo' ? 0.014 : 0.018);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.14);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.85);
    osc.connect(g);
    g.connect(this.wetBus);
    if (textureLoop === 'cosmic_echo' && this.tapeSendGain) {
      g.connect(this.tapeSendGain);
    } else {
      g.connect(this.safetyBus);
    }
    osc.onended = () => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
    };
    osc.start(t0);
    osc.stop(t0 + 1.95);
  }
}

function foldRatioSafeHz(hz: number, lo: number, hi: number): number {
  return foldHzToRange(hz, lo, hi);
}

export const alienAudioEngine = new AlienMeditativeAudioEngine();
