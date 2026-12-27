/**
 * Sound Mixer Studio Popover (Preset-First Atmospheric Audio Interface)
 *  - Presets Tab (Default): Atmospheric soundscape gallery with 58 presets across 8 sonic
 *    worlds, search, active-view matching, key-lock, and custom mix saving — zero channel clutter.
 *  - Advanced Tab: Clean 4-view console (Channels + 4 Stems, Space & Echo, Music & Key + Breath
 *    Dynamics, Biometric Routing & JSON I/O) with live meters and plain-language (i) guides.
 */

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import {
  ALIEN_NOISE_PROFILES,
  LIVING_DRONE_META,
  MUSICAL_ROOT_LADDER,
  NATURE_BREATH_META,
  VOICE_RANGE_PRESETS,
  WILDLIFE_SYNC_META,
  WILDLIFE_TURNAROUND_META,
  alienAudioEngine,
  detectVoiceRangePreset,
  formatPitchNoteLabel,
  getMusicalRootIndex,
  type AlienAudioMixerConfig,
  type AlienDroneBehavior,
  type AlienDroneTimbre,
  type AlienHeartbeatTimbre,
  type AlienNoiseModel,
  type AlienSyncTimbre,
  type AlienTurnaroundTimbre,
  type AmbientBassLoopId,
  type AmbientMelodyLoopId,
  type AmbientMusicStyleId,
  type AmbientPadLoopId,
  type AmbientTextureLoopId,
  type BinauralUnderlayerMode,
  type BreathAsymmetryMode,
  type EchoSyncMode,
  type FractalMusicScale,
  type FractalMusicStyle,
  type GoldenChordVoicing,
  type HarmonicGravityMode,
  type LivingToneEqMode,
  type ModMatrixSlot,
  type ModMatrixSourceId,
  type ModMatrixTargetId,
  type MusicalTemperamentId,
  type ReferencePitchMode,
  type ReverbSpaceId,
  type SessionArcMode,
  type SoundscapeLoadingState,
  type SpatialVectorMode
} from '../../services/alienAudioEngine';
import { audioArbiter, type ActiveAudioLayerDescriptor } from '../../services/audioArbiter';
import { MODULE_SUGGESTED_PRESETS, moduleAudioFocus } from '../../services/moduleAudioFocus';
import { sensoryCueEngine, type SensoryCueConfig } from '../../services/sensoryCueEngine';
import {
  ALL_SOUND_MIX_PRESETS,
  SOUND_MIX_CATEGORIES,
  SOUND_MIX_PRESET_MAP,
  applyPresetToConfig,
  deleteCustomMixPreset,
  exportCustomPresetsJson,
  getPresetMatchState,
  loadCustomMixPresets,
  parseAndSanitizeImportedPresetsJson,
  saveCustomMixPreset,
  type CustomMixPreset,
  type SoundMixCategoryId,
  type SoundMixPreset
} from '../../services/soundMixPresets';
import type { ScienceLens } from '../shared/DualLensCard';
import { HeartbeatSoundEditor } from '../shared/HeartbeatSoundEditor';

export interface AlienAudioMixerPopoverProps {
  active: boolean;
  config: AlienAudioMixerConfig;
  loadingState?: SoundscapeLoadingState;
  isDarkMode?: boolean;
  showWorkspaceExtras?: boolean;
  globalLens?: ScienceLens;
  onToggleActive: () => void;
  onUpdateConfig: (partial: Partial<AlienAudioMixerConfig>) => void;
  onReset: () => void;
  onAudition: (channel: 'sync' | 'golden' | 'turnaround' | 'heartbeat' | 'drone' | 'ambient' | 'breath') => void;
  onClose: () => void;
  onInteractStart?: () => void;
  onInteractEnd?: () => void;
}

type MixerChannelId = 'ambient' | 'breath' | 'turnaround' | 'drone' | 'sync' | 'heartbeat' | 'tuning';
type MixerTabId = 'mix' | 'advanced';
type PresetFilterId = 'starting' | 'suggested' | 'saved' | 'all' | SoundMixCategoryId;
type AdvancedSectionId = 'channels' | 'space' | 'music' | 'routing';

interface ChannelGuide {
  when: string;
  meaning: string;
  controls: string;
}

const CHANNEL_GUIDES: Record<MixerChannelId, ChannelGuide> = {
  ambient: {
    when: 'Follows your breath pacer continuously whenever Ambient Music is turned On — shifting chords calmly across full breath cycles.',
    meaning: 'Drifts through warm suspended mist when your rhythm scatters and opens into calm harmonic stillness as heart and breath lock.',
    controls: 'Pick a Style and tap New Progression, or shape individual Chords, Bass, Melody, and Space & Feel stems below.'
  },
  breath: {
    when: 'Plays continuously whenever audio is on — lifting as you inhale and softening as you exhale.',
    meaning: 'Acts as an eyes-closed breathing pacer so you hear the rise and fall of every breath.',
    controls: 'Pick Soft Noise or Nature. Level sets loudness, Tone shapes brightness from warm to airy, and Swell adjusts inhale-to-exhale contrast.'
  },
  turnaround: {
    when: 'Musical cues trigger softly at both breath peaks and exhale bottoms. Wildlife calls play calmly once per full breath cycle (on exhale turn).',
    meaning: 'Marks the natural pause between inhale and exhale. Wildlife choices pull from 12-16 unique calls so no single clip repeats.',
    controls: 'Pick a Musical Cue or Wildlife Call, adjust Volume, or tap Test to preview calls.'
  },
  drone: {
    when: 'In Swells on Sync mode, rises smoothly whenever heart rate syncs with breath and fades quietly back when rhythm scatters. Always On holds a gentle floor.',
    meaning: 'Lets you feel sustained heart-breath coherence as a steady, calming backdrop.',
    controls: 'Pick a Sustained Instrument, Living Nature Bed, or Synth Drone. Tune key and temperament inside Music & Key.'
  },
  sync: {
    when: 'Plays when heart rate locks into rhythm with breathing, and echoes softly roughly every 8.5 seconds while synced.',
    meaning: 'Clear audible confirmation that your heart and breath entered resonance.',
    controls: 'Pick an acoustic chord bloom, synth swell, or non-repeating wildlife call, and set Sync Chime volume.'
  },
  heartbeat: {
    when: 'Fires softly in real time on every heartbeat detected from your sensor or demo rhythm.',
    meaning: 'Lets you hear respiratory sinus arrhythmia — your pulse subtly speeds up on inhale and relaxes on exhale.',
    controls: 'Off by default for a clean mix. Pick Lub-Dub, Deep Sub, Wood Tap, or Felt Tap, and sculpt S1/S2 thump below.'
  },
  tuning: {
    when: 'Key and Harmonic Richness steer all musical loops, drones, and chimes; Temperament and Reference Pitch align every ratio cleanly.',
    meaning: 'As rhythm settles, chords unfold naturally from pure grounding fifths into richer intervals.',
    controls: 'Pick a Voice Range preset, slide Musical Key, tap Match My Voice after vocal humming, or Lock Key in Presets.'
  }
};

export interface QuickMixPreset {
  id: string;
  label: string;
  patch: Partial<AlienAudioMixerConfig>;
}

export const QUICK_MIX_PRESETS: readonly QuickMixPreset[] = [
  {
    id: 'velvet_muse',
    label: 'Velvet Muse',
    patch: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'chamber_strings',
      ambientBassLoop: 'bowed_cello',
      ambientMelodyLoop: 'upright_piano',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.76,
      noiseModel: 'brown',
      breathVolume: 0.34,
      breathBrightness: 0.38,
      turnaroundTimbre: 'breath_swell',
      turnaroundVolume: 0.30,
      droneTimbre: 'off',
      syncTimbre: 'cello_swell',
      syncVolume: 0.42,
      reverbMix: 0.64
    }
  },
  {
    id: 'temple_resonance',
    label: 'Temple Resonance',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'brown',
      breathVolume: 0.46,
      breathBrightness: 0.40,
      turnaroundTimbre: 'tibetan_bowl',
      turnaroundVolume: 0.42,
      droneTimbre: 'vocal_hum',
      droneVolume: 0.50,
      syncTimbre: 'tibetan_triad',
      syncVolume: 0.50,
      reverbMix: 0.68
    }
  },
  {
    id: 'summer_garden',
    label: 'Summer Garden',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'summer_canopy',
      breathVolume: 0.52,
      breathBrightness: 0.50,
      turnaroundTimbre: 'blackbird_cue',
      turnaroundVolume: 0.38,
      droneTimbre: 'summer_garden',
      droneVolume: 0.50,
      syncTimbre: 'vocal_ooh',
      syncVolume: 0.38,
      reverbMix: 0.48
    }
  },
  {
    id: 'woodland_stream',
    label: 'Woodland Stream',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'woodland_trickle',
      breathVolume: 0.56,
      breathBrightness: 0.50,
      turnaroundTimbre: 'breath_swell',
      turnaroundVolume: 0.32,
      droneTimbre: 'stream_birds',
      droneVolume: 0.48,
      syncTimbre: 'blackbird_song',
      syncVolume: 0.44,
      reverbMix: 0.48
    }
  },
  {
    id: 'deep_ocean',
    label: 'Deep Ocean',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'calm_cove',
      breathVolume: 0.62,
      breathBrightness: 0.46,
      turnaroundTimbre: 'breath_swell',
      turnaroundVolume: 0.30,
      droneTimbre: 'singing_bowl',
      droneVolume: 0.28,
      syncTimbre: 'whale_song',
      syncVolume: 0.54,
      reverbMix: 0.68
    }
  },
  {
    id: 'twilight_lake',
    label: 'Twilight Lake',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'lake_shore',
      breathVolume: 0.56,
      breathBrightness: 0.48,
      turnaroundTimbre: 'loon_turn',
      turnaroundVolume: 0.38,
      droneTimbre: 'night_crickets',
      droneVolume: 0.38,
      syncTimbre: 'owl_hoot',
      syncVolume: 0.44,
      reverbMix: 0.58
    }
  },
  {
    id: 'cozy_hearth',
    label: 'Cozy Hearth',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'crackling_hearth',
      breathVolume: 0.58,
      breathBrightness: 0.44,
      turnaroundTimbre: 'felt_chord',
      turnaroundVolume: 0.36,
      droneTimbre: 'cat_purr',
      droneVolume: 0.50,
      syncTimbre: 'cello_swell',
      syncVolume: 0.40,
      reverbMix: 0.34
    }
  },
  {
    id: 'breath_only',
    label: 'Breath Only',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'garden_rain',
      breathVolume: 0.60,
      breathBrightness: 0.46,
      turnaroundTimbre: 'breath_swell',
      turnaroundVolume: 0.32,
      droneTimbre: 'off',
      syncTimbre: 'off',
      reverbMix: 0.38
    }
  }
];

export function isPresetMatched(config: AlienAudioMixerConfig, preset: QuickMixPreset): boolean {
  const p = preset.patch;
  if (
    config.ambientMusicEnabled !== p.ambientMusicEnabled ||
    config.noiseModel !== p.noiseModel ||
    config.turnaroundTimbre !== p.turnaroundTimbre ||
    config.droneTimbre !== p.droneTimbre ||
    config.syncTimbre !== p.syncTimbre
  ) {
    return false;
  }
  if (p.noiseModel && p.noiseModel !== 'off' && config.breathVolume <= 0.02) return false;
  if (p.turnaroundTimbre && p.turnaroundTimbre !== 'off' && config.turnaroundVolume <= 0.02) return false;
  if (p.droneTimbre && p.droneTimbre !== 'off' && config.droneVolume <= 0.02) return false;
  if (p.syncTimbre && p.syncTimbre !== 'off' && config.syncVolume <= 0.02) return false;
  if (p.ambientMusicEnabled) {
    if (
      config.ambientMusicVolume <= 0.02 ||
      (p.ambientMusicStyle && config.ambientMusicStyle !== p.ambientMusicStyle) ||
      config.ambientPadLoop !== p.ambientPadLoop ||
      config.ambientBassLoop !== p.ambientBassLoop ||
      config.ambientMelodyLoop !== p.ambientMelodyLoop ||
      config.ambientTextureLoop !== p.ambientTextureLoop
    ) {
      return false;
    }
  }
  return true;
}

const AMBIENT_STYLE_OPTIONS: { id: AmbientMusicStyleId; label: string }[] = [
  { id: 'velvet_drift', label: 'Velvet Drift' },
  { id: 'chamber_nocturne', label: 'Chamber Nocturne' },
  { id: 'cinematic_strings', label: 'Cinematic Strings' },
  { id: 'dreamy_arpeggio', label: 'Dreamy Arpeggio' },
  { id: 'deep_sanctuary', label: 'Deep Sanctuary' }
];

const AMBIENT_ACOUSTIC_PAD_OPTIONS: { id: AmbientPadLoopId; label: string }[] = [
  { id: 'chamber_strings', label: 'Chamber Strings (Real)' },
  { id: 'upright_piano_chords', label: 'Upright Piano (Real)' },
  { id: 'bowed_glass', label: 'Bowed Glass (Real)' },
  { id: 'muted_horn_choir', label: 'Muted Horn Choir (Real)' },
  { id: 'bowed_vibe_pad', label: 'Bowed Vibraphone (Real)' },
  { id: 'clarinet_choir', label: 'Warm Clarinet Choir (Real)' }
];

const AMBIENT_SYNTH_PAD_OPTIONS: { id: AmbientPadLoopId; label: string }[] = [
  { id: 'velvet_pad', label: 'Velvet Pad' },
  { id: 'tape_strings', label: 'Tape Strings' },
  { id: 'rhodes_cloud', label: 'Warm Electric Tines' }
];

const AMBIENT_ACOUSTIC_BASS_OPTIONS: { id: AmbientBassLoopId; label: string }[] = [
  { id: 'bowed_cello', label: 'Bowed Cello (Real)' },
  { id: 'bowed_contrabass', label: 'Bowed Contrabass (Real)' },
  { id: 'muted_horn_pedal', label: 'Muted Horn Pedal (Real)' }
];

const AMBIENT_SYNTH_BASS_OPTIONS: { id: AmbientBassLoopId; label: string }[] = [
  { id: 'breath_pulse', label: 'Breath Pulse' },
  { id: 'warm_pedal', label: 'Warm Pedal' },
  { id: 'fifth_drift', label: 'Fifth Drift' }
];

const AMBIENT_ACOUSTIC_MELODY_OPTIONS: { id: AmbientMelodyLoopId; label: string }[] = [
  { id: 'upright_piano', label: 'Upright Piano (Real)' },
  { id: 'concert_harp', label: 'Concert Harp (Real)' },
  { id: 'bowed_cello_melody', label: 'Bowed Cello (Real)' },
  { id: 'concert_marimba', label: 'Rosewood Marimba (Real)' },
  { id: 'concert_vibraphone', label: 'Concert Vibraphone (Real)' },
  { id: 'bowed_vibraphone_lead', label: 'Bowed Vibraphone (Real)' },
  { id: 'warm_flute', label: 'Warm Concert Flute (Real)' },
  { id: 'warm_clarinet', label: 'Warm Clarinet (Real)' },
  { id: 'dan_tranh', label: 'Silk Zither (Real)' },
  { id: 'kalimba', label: 'Wood Kalimba (Real)' },
  { id: 'hand_chimes', label: 'Hand Chimes (Real)' }
];

const AMBIENT_SYNTH_MELODY_OPTIONS: { id: AmbientMelodyLoopId; label: string }[] = [
  { id: 'swell_guitar', label: 'Swell Guitar' },
  { id: 'felt_piano', label: 'Felt Piano' },
  { id: 'glass_harmonics', label: 'Glass Harmonics' },
  { id: 'vibraphone', label: 'Slow Vibraphone' }
];

const AMBIENT_TEXTURE_OPTIONS: { id: AmbientTextureLoopId; label: string }[] = [
  { id: 'tape_echo', label: 'Tape Echo Mist' },
  { id: 'shimmer_wash', label: 'Octave Shimmer' },
  { id: 'warm_air', label: 'Warm Tape Air' },
  { id: 'off', label: 'Off' }
];

const NOISE_DESCRIPTIVE_LABEL: Record<string, string> = {
  brown: 'Brown Noise — Deep',
  pink: 'Pink Noise — Warm',
  green: 'Green Noise — Breezy',
  white: 'White Noise — Airy',
  blue: 'Blue Noise — Crisp',
  violet: 'Violet Noise — Mist'
};

const COLORED_NOISE_OPTIONS = ALIEN_NOISE_PROFILES.filter(
  (n) => n.id !== 'off' && !NATURE_BREATH_META.some((nat) => nat.id === n.id)
);

const DRONE_ACOUSTIC_OPTIONS: { id: AlienDroneTimbre; label: string; vibe: string }[] = [
  { id: 'contrabass_fifth', label: 'Bowed Contrabass Fifth (Real)', vibe: 'Deep acoustic double-bass fifth' },
  { id: 'muted_horn_bed', label: 'Muted Horn Bed (Real)', vibe: 'Warm brass horn fifth cushion' },
  { id: 'bowed_vibe_bed', label: 'Bowed Vibraphone Bed (Real)', vibe: 'Pure sustained bronze shimmer' },
  { id: 'warm_flute_air', label: 'Warm Flute Overtones (Real)', vibe: 'Airy wooden flute harmonic bed' }
];

const DRONE_SYNTH_OPTIONS: { id: AlienDroneTimbre; label: string; vibe: string }[] = [
  { id: 'vocal_hum', label: 'Vocal Hum', vibe: 'Warm humming voice rises with sync' },
  { id: 'cello_fifth', label: 'Cello 5th', vibe: 'Low bowed fifth string rises with sync' },
  { id: 'tanpura', label: 'Tanpura', vibe: 'Open overtone bed swells with sync' },
  { id: 'singing_bowl', label: 'Singing Bowl', vibe: 'Soft bronze resonance rises with sync' }
];

const SYNC_ACOUSTIC_OPTIONS: { id: AlienSyncTimbre; label: string }[] = [
  { id: 'harp_golden_bloom', label: 'Concert Harp Swell (Real)' },
  { id: 'horn_fifth_swell', label: 'Muted Horn Fifth (Real)' },
  { id: 'bowed_vibe_halo', label: 'Bowed Vibraphone Halo (Real)' },
  { id: 'hand_chime_triad', label: 'Hand Chime Triad (Real)' }
];

const SYNC_SYNTH_OPTIONS: { id: AlienSyncTimbre; label: string }[] = [
  { id: 'cello_swell', label: 'Cello Swell' },
  { id: 'vocal_ooh', label: 'Vocal Choir' },
  { id: 'tibetan_triad', label: 'Bowl Chord' },
  { id: 'quartz_bloom', label: 'Crystal Bloom' }
];

const TURNAROUND_ACOUSTIC_OPTIONS: { id: AlienTurnaroundTimbre; label: string }[] = [
  { id: 'hand_chime_cue', label: 'Hand Chime Cue (Real)' },
  { id: 'harp_pluck_cue', label: 'Concert Harp Pluck (Real)' },
  { id: 'marimba_tap_cue', label: 'Marimba Wood Tap (Real)' },
  { id: 'kalimba_drop_cue', label: 'Kalimba Water Drop (Real)' },
  { id: 'clarinet_sigh_cue', label: 'Clarinet Exhale Sigh (Real)' }
];

const TURNAROUND_SYNTH_OPTIONS: { id: AlienTurnaroundTimbre; label: string }[] = [
  { id: 'prosody_glide', label: 'Warm Glide' },
  { id: 'tibetan_bowl', label: 'Tibetan Bowl' },
  { id: 'temple_gong', label: 'Temple Gong' },
  { id: 'felt_chord', label: 'Felt Chord' },
  { id: 'breath_swell', label: 'Air Chime' }
];

const HEARTBEAT_OPTIONS: { id: AlienHeartbeatTimbre; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'stethoscope', label: 'Lub-Dub' },
  { id: 'sub_pulse', label: 'Deep Sub' },
  { id: 'wood_tap', label: 'Wood Tap' },
  { id: 'felt_tap', label: 'Felt Tap' }
];

const GOLDEN_CHORD_OPTIONS: { id: GoldenChordVoicing; label: string }[] = [
  { id: 'open_fifth', label: 'Open Fifth' },
  { id: 'golden_69', label: 'Warm 6/9' },
  { id: 'lydian_alien', label: 'Dreamy Lydian' },
  { id: 'chapel_81', label: 'Pure Chapel' }
];

const MUSIC_SCALE_OPTIONS: { id: FractalMusicScale; label: string }[] = [
  { id: 'lydian', label: 'Lydian' },
  { id: 'pentatonic', label: 'Pentatonic' },
  { id: 'dorian', label: 'Dorian' },
  { id: 'overtone', label: 'Overtone' }
];

const REVERB_SPACE_OPTIONS: { id: ReverbSpaceId; label: string }[] = [
  { id: 'velvet_hall', label: 'Velvet Hall' },
  { id: 'stone_chapel', label: 'Stone Chapel' },
  { id: 'intimate_felt', label: 'Intimate Felt Room' },
  { id: 'infinite_canyon', label: 'Infinite Canyon' }
];

const ECHO_SYNC_OPTIONS: { id: EchoSyncMode; intuitive: string; empirical: string }[] = [
  { id: 'free', intuitive: 'Free Drift', empirical: 'Free Analog Delay' },
  { id: 'heart_rr', intuitive: 'Follow Heartbeat', empirical: 'RR-Interval Clocked' },
  { id: 'vascular_ptt', intuitive: 'Follow Pulse Wave', empirical: 'Vascular PTT Clocked' },
  { id: 'breath_half', intuitive: 'Follow Breath Half-Cycle', empirical: 'Half-Breath Locked' }
];

const SESSION_ARC_OPTIONS: { id: SessionArcMode; label: string }[] = [
  { id: 'steady', label: 'Steady' },
  { id: 'settle_5m', label: 'Settle (5 min gentle dim)' },
  { id: 'deepen_10m', label: 'Deepen (10 min gradual)' },
  { id: 'dissolve_20m', label: 'Dissolve (20 min slow fade)' },
  { id: 'sleep_fade', label: 'Sleep Fade (Evening end)' }
];

const BINAURAL_OPTIONS: { id: BinauralUnderlayerMode; intuitive: string; empirical: string }[] = [
  { id: 'off', intuitive: 'Off', empirical: 'Off' },
  { id: 'theta_45', intuitive: 'Deep Theta Rest', empirical: 'Theta 4.5 Hz' },
  { id: 'bentov_70', intuitive: 'Harmonic Stillness', empirical: 'Cardio-Oscillation 7.0 Hz' },
  { id: 'schumann_783', intuitive: 'Earth Field Calm', empirical: 'Schumann 7.83 Hz' },
  { id: 'alpha_100', intuitive: 'Calm Focus', empirical: 'Alpha 10.0 Hz' },
  { id: 'coherence_adaptive', intuitive: 'Auto Coherence Follow', empirical: 'Coherence-Coupled 10 -> 4.5 Hz' }
];

const TEMPERAMENT_OPTIONS: { id: MusicalTemperamentId; label: string }[] = [
  { id: 'just', label: 'Just Intonation (Pure Ratios)' },
  { id: 'chapel_81', label: 'Chapel 81:64 Fifths' },
  { id: 'pythagorean', label: 'Pythagorean 3:2 Fifths' },
  { id: 'equal', label: 'Equal Temperament (Standard)' }
];

const REFERENCE_PITCH_OPTIONS: { id: ReferencePitchMode; label: string }[] = [
  { id: 'c128', label: 'Scientific C3 = 128 Hz' },
  { id: 'a432', label: 'Verdi A4 = 432 Hz' },
  { id: 'a440', label: 'Concert A4 = 440 Hz' }
];

const MOD_SOURCE_OPTIONS: { id: ModMatrixSourceId; intuitive: string; empirical: string }[] = [
  { id: 'off', intuitive: 'Off', empirical: 'Off' },
  { id: 'coherence', intuitive: 'Heart-Breath Calm', empirical: 'Coherence (HRV)' },
  { id: 'mayer_lock', intuitive: 'Baroreflex Flow', empirical: 'Mayer Lock (0.1 Hz)' },
  { id: 'cardio_resp_lock', intuitive: 'Breath-Heart Alignment', empirical: 'Cardio-Resp PLV' },
  { id: 'vagal_air', intuitive: 'Vagal Rest Tone', empirical: 'HF Vagal Tone' },
  { id: 'alpha_t', intuitive: 'Rhythm Fractal Flow', empirical: 'DDFA alpha-T' },
  { id: 'dist_en', intuitive: 'Pulse Complexity', empirical: 'DistEn Entropy' },
  { id: 'pip', intuitive: 'Variability Fragility', empirical: 'Costa PIP' },
  { id: 'stillness', intuitive: 'Body Stillness', empirical: 'Zero-Point Stillness' },
  { id: 'consonance', intuitive: 'Harmonic Lock', empirical: 'Consonance Score' },
  { id: 'dyadic_plv', intuitive: 'Two-Heart Sync', empirical: 'Dyadic PLV' },
  { id: 'geomagnetic_kp', intuitive: 'Earth Geomagnetic Field', empirical: 'Kp Index Norm' }
];

const MOD_TARGET_OPTIONS: { id: ModMatrixTargetId; intuitive: string; empirical: string }[] = [
  { id: 'harmonic_bloom', intuitive: 'Chord Richness', empirical: 'Harmonic Bloom' },
  { id: 'tape_echo_send', intuitive: 'Echo Trail Depth', empirical: 'Tape Echo Send' },
  { id: 'filter_openness', intuitive: 'Air Brightness', empirical: 'LPF Cutoff' },
  { id: 'shimmer_send', intuitive: 'Octave Shimmer', empirical: '+12 st Shimmer' },
  { id: 'stereo_width', intuitive: 'Stereo Width', empirical: 'M/S Field Width' },
  { id: 'breath_swell', intuitive: 'Breath Lift', empirical: 'Breath Env Boost' },
  { id: 'binaural_shift', intuitive: 'Underlayer Beat Shift', empirical: 'Beat Delta (Hz)' },
  { id: 'warmth_drive', intuitive: 'Tape & EQ Warmth', empirical: 'Warmth / Drive' }
];

interface WorldVisualSpec {
  accentHex: string;
  nightWash: string;
  dayWash: string;
  nightBorder: string;
  dayBorder: string;
}

const WORLD_VISUALS: Record<SoundMixCategoryId, WorldVisualSpec> = {
  chamber: {
    accentHex: '#f59e0b',
    nightWash: 'rgba(245, 158, 11, 0.14)',
    dayWash: 'rgba(245, 158, 11, 0.10)',
    nightBorder: 'rgba(251, 191, 36, 0.48)',
    dayBorder: 'rgba(217, 119, 6, 0.55)'
  },
  sacred: {
    accentHex: '#eab308',
    nightWash: 'rgba(234, 179, 8, 0.13)',
    dayWash: 'rgba(234, 179, 8, 0.10)',
    nightBorder: 'rgba(250, 204, 21, 0.45)',
    dayBorder: 'rgba(202, 138, 4, 0.50)'
  },
  forest: {
    accentHex: '#10b981',
    nightWash: 'rgba(16, 185, 129, 0.14)',
    dayWash: 'rgba(16, 185, 129, 0.10)',
    nightBorder: 'rgba(52, 211, 153, 0.46)',
    dayBorder: 'rgba(5, 150, 105, 0.50)'
  },
  ocean: {
    accentHex: '#06b6d4',
    nightWash: 'rgba(6, 182, 212, 0.15)',
    dayWash: 'rgba(6, 182, 212, 0.10)',
    nightBorder: 'rgba(34, 211, 238, 0.48)',
    dayBorder: 'rgba(8, 145, 178, 0.52)'
  },
  hearth: {
    accentHex: '#f97316',
    nightWash: 'rgba(249, 115, 22, 0.14)',
    dayWash: 'rgba(249, 115, 22, 0.10)',
    nightBorder: 'rgba(251, 146, 60, 0.48)',
    dayBorder: 'rgba(234, 88, 12, 0.52)'
  },
  somatic: {
    accentHex: '#f43f5e',
    nightWash: 'rgba(244, 63, 94, 0.13)',
    dayWash: 'rgba(244, 63, 94, 0.09)',
    nightBorder: 'rgba(251, 113, 133, 0.46)',
    dayBorder: 'rgba(225, 29, 72, 0.48)'
  },
  minimal: {
    accentHex: '#94a3b8',
    nightWash: 'rgba(148, 163, 184, 0.12)',
    dayWash: 'rgba(148, 163, 184, 0.10)',
    nightBorder: 'rgba(148, 163, 184, 0.45)',
    dayBorder: 'rgba(100, 116, 139, 0.50)'
  },
  cosmic: {
    accentHex: '#a78bfa',
    nightWash: 'rgba(167, 139, 250, 0.15)',
    dayWash: 'rgba(139, 92, 246, 0.10)',
    nightBorder: 'rgba(196, 181, 253, 0.48)',
    dayBorder: 'rgba(124, 58, 237, 0.48)'
  }
};

const WorldGlyph: React.FC<{ category: SoundMixCategoryId; color: string }> = ({ category, color }) => {
  const strokeProps = {
    stroke: color,
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none'
  };

  return (
    <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
      {category === 'chamber' && (
        <>
          <path d="M4 12V6a4 4 0 0 1 8 0v6" {...strokeProps} />
          <path d="M6.5 12V7.5a1.5 1.5 0 0 1 3 0V12" {...strokeProps} />
        </>
      )}
      {category === 'sacred' && (
        <>
          <circle cx="8" cy="8" r="5" {...strokeProps} />
          <circle cx="8" cy="8" r="2" {...strokeProps} />
        </>
      )}
      {category === 'forest' && (
        <>
          <path d="M8 13V6" {...strokeProps} />
          <path d="M8 8.5c2.8 0 4.5-1.8 4.5-4.5-2.7 0-4.5 1.7-4.5 4.5Z" {...strokeProps} />
          <path d="M8 10.5c-2.4 0-4-1.5-4-4 2.4 0 4 1.5 4 4Z" {...strokeProps} />
        </>
      )}
      {category === 'ocean' && (
        <>
          <path d="M2 6.5c1.5-1.4 3-1.4 4.5 0s3 1.4 4.5 0 2-1.2 3-.2" {...strokeProps} />
          <path d="M2 10.5c1.5-1.4 3-1.4 4.5 0s3 1.4 4.5 0 2-1.2 3-.2" {...strokeProps} />
        </>
      )}
      {category === 'hearth' && (
        <path d="M8 2.2c2.2 2.2 3.5 4.2 3.5 6.4A3.5 3.5 0 1 1 4.5 8.6c0-1.4.7-2.7 1.6-3.9.2 1.2.9 2 1.7 2.2-.3-1.5-.1-3.1.2-4.7Z" {...strokeProps} />
      )}
      {category === 'somatic' && (
        <path d="M1.8 8h2.4l1.4-3.2 2.2 6.4 1.8-4.2 1.2 1h3.4" {...strokeProps} />
      )}
      {category === 'minimal' && (
        <>
          <path d="M3 6.2h10" {...strokeProps} />
          <path d="M4.5 9.8h7" {...strokeProps} />
        </>
      )}
      {category === 'cosmic' && (
        <>
          <path d="M8 2.2l1.2 4.6 4.6 1.2-4.6 1.2L8 13.8 6.8 9.2 2.2 8l4.6-1.2L8 2.2Z" {...strokeProps} />
        </>
      )}
    </svg>
  );
};

function computeSliderBg(value: number, min: number, max: number, isDarkMode: boolean, fillColor?: string): string {
  const span = Math.max(1e-6, max - min);
  const pct = Math.max(0, Math.min(100, ((value - min) / span) * 100));
  const fill = fillColor ?? (isDarkMode ? '#e2e8f0' : '#0f172a');
  const track = isDarkMode ? 'rgba(255,255,255,0.13)' : 'rgba(15,23,42,0.13)';
  return `linear-gradient(to right, ${fill} ${pct.toFixed(1)}%, ${track} ${pct.toFixed(1)}%)`;
}

interface StudioSliderProps {
  label: string;
  displayValue: string;
  value: number;
  min: number;
  max: number;
  step: number;
  ariaLabel?: string;
  'aria-label'?: string;
  isDarkMode: boolean;
  accentHex?: string;
  sliderHandlers: {
    onPointerDown: () => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
  };
  onChange: (val: number) => void;
}

const StudioSlider: React.FC<StudioSliderProps> = ({
  label,
  displayValue,
  value,
  min,
  max,
  step,
  ariaLabel,
  'aria-label': nativeAriaLabel,
  isDarkMode,
  accentHex,
  sliderHandlers,
  onChange
}) => (
  <label className="block space-y-1">
    <div className="flex items-center justify-between gap-2 text-[11px]">
      <span className={isDarkMode ? 'text-slate-300' : 'text-stone-600'}>{label}</span>
      <span className={`font-mono text-[10.5px] tabular-nums ${isDarkMode ? 'text-slate-200' : 'text-stone-800'}`}>
        {displayValue}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={nativeAriaLabel ?? ariaLabel ?? label}
      {...sliderHandlers}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      style={{ background: computeSliderBg(value, min, max, isDarkMode, accentHex) }}
      className="mixer-slider w-full"
    />
  </label>
);

const InfoDisclosureCard: React.FC<{ guide: ChannelGuide; isDarkMode: boolean }> = ({
  guide,
  isDarkMode
}) => (
  <div
    className={`rounded-xl border p-3 text-[11.5px] leading-relaxed space-y-1.5 ${
      isDarkMode
        ? 'border-white/10 bg-white/[0.04] text-slate-200'
        : 'border-stone-200 bg-stone-100/80 text-stone-700'
    }`}
  >
    <p>
      <span className={isDarkMode ? 'text-cyan-300 font-medium' : 'text-cyan-800 font-medium'}>
        When it plays:{' '}
      </span>
      {guide.when}
    </p>
    <p>
      <span className={isDarkMode ? 'text-amber-200 font-medium' : 'text-amber-800 font-medium'}>
        What it tells you:{' '}
      </span>
      {guide.meaning}
    </p>
    <p className={isDarkMode ? 'text-slate-400' : 'text-stone-500'}>
      <span className={isDarkMode ? 'text-slate-200 font-medium' : 'text-stone-800 font-medium'}>
        Controls:{' '}
      </span>
      {guide.controls}
    </p>
  </div>
);

interface InfoToggleButtonProps {
  channelId: MixerChannelId;
  channelTitle: string;
  open: boolean;
  isDarkMode: boolean;
  onToggle: (id: MixerChannelId) => void;
}

const InfoToggleButton: React.FC<InfoToggleButtonProps> = ({
  channelId,
  channelTitle,
  open,
  isDarkMode,
  onToggle
}) => (
  <button
    type="button"
    onClick={(e) => {
      e.stopPropagation();
      onToggle(channelId);
    }}
    aria-expanded={open}
    aria-label={`About ${channelTitle}`}
    title={`When does ${channelTitle} play?`}
    className={`w-6 h-6 inline-flex items-center justify-center rounded-full border text-[11px] font-serif italic transition-colors shrink-0 ${
      open
        ? isDarkMode
          ? 'bg-white/15 border-white/30 text-white'
          : 'bg-stone-900 border-stone-900 text-white'
        : isDarkMode
          ? 'border-white/15 bg-white/[0.04] text-slate-300 hover:border-white/35 hover:text-white'
          : 'border-stone-300 bg-white text-stone-600 hover:border-stone-400 hover:text-stone-900'
    }`}
  >
    i
  </button>
);

// Persists each channel's pre-mute volume across Sound Mixer popover close/reopen cycles
const channelPreMuteMemory: Record<string, number> = {};

export const AlienAudioMixerPopover: React.FC<AlienAudioMixerPopoverProps> = ({
  active,
  config,
  loadingState,
  isDarkMode = true,
  showWorkspaceExtras = false,
  globalLens = 'INTUITIVE',
  onToggleActive,
  onUpdateConfig,
  onReset,
  onAudition,
  onClose,
  onInteractStart = () => {},
  onInteractEnd = () => {}
}) => {
  const isEmpirical = globalLens !== 'INTUITIVE';
  const [activeTab, setActiveTab] = useState<MixerTabId>('mix');
  const [advancedSection, setAdvancedSection] = useState<AdvancedSectionId>('channels');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const popup = useDialogFocus(dialogRef);
  const shiftRef = useRef(0);
  const [shiftX, setShiftX] = useState(0);
  const maxHeightRef = useRef<number | null>(null);
  const [maxHeightPx, setMaxHeightPx] = useState<number | null>(null);

  useLayoutEffect(() => {
    const clampToViewport = () => {
      const el = dialogRef.current;
      if (!el || typeof window === 'undefined') return;
      const rect = el.getBoundingClientRect();
      const baseLeft = rect.left - shiftRef.current;
      const baseRight = rect.right - shiftRef.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let next = 0;
      if (baseLeft < 8) next = 8 - baseLeft;
      else if (baseRight > vw - 8) next = vw - 8 - baseRight;
      const rounded = Math.round(next);
      if (rounded !== shiftRef.current) {
        shiftRef.current = rounded;
        setShiftX(rounded);
      }

      const parentStyle = el.parentElement ? window.getComputedStyle(el.parentElement) : null;
      const opensUpward = Boolean(parentStyle && parentStyle.bottom !== 'auto' && parentStyle.top === 'auto');
      const availH = opensUpward ? Math.floor(rect.bottom - 12) : Math.floor(vh - rect.top - 12);
      const clampedH = Math.min(720, Math.max(220, availH));
      if (clampedH !== maxHeightRef.current) {
        maxHeightRef.current = clampedH;
        setMaxHeightPx(clampedH);
      }
    };
    clampToViewport();
    window.addEventListener('resize', clampToViewport);
    return () => window.removeEventListener('resize', clampToViewport);
  }, [activeTab, advancedSection]);
  const [presetFilter, setPresetFilter] = useState<PresetFilterId>('starting');
  const [presetSearch, setPresetSearch] = useState<string>('');
  const [customPresets, setCustomPresets] = useState<CustomMixPreset[]>(() => loadCustomMixPresets());
  const [saveMixName, setSaveMixName] = useState<string>('');
  const [showSaveRow, setShowSaveRow] = useState<boolean>(false);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const toggleChannelMute = (key: 'breathVolume' | 'turnaroundVolume' | 'droneVolume' | 'syncVolume' | 'heartbeatVolume', currentVal: number) => {
    if (currentVal > 0.005) {
      channelPreMuteMemory[key] = currentVal;
      onUpdateConfig({ [key]: 0 } as Partial<AlienAudioMixerConfig>);
    } else {
      const remembered = channelPreMuteMemory[key];
      const restore = remembered && remembered > 0.005 ? remembered : 0.45;
      onUpdateConfig({ [key]: restore } as Partial<AlienAudioMixerConfig>);
    }
  };
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [detectedVoiceHz, setDetectedVoiceHz] = useState<number | null>(() =>
    moduleAudioFocus.getDetectedVoicePitchHz()
  );

  const [openInfoId, setOpenInfoId] = useState<MixerChannelId | null>(null);
  const [focusId, setFocusId] = useState<string | null>(() => moduleAudioFocus.getFocusId());
  const [activeLayers, setActiveLayers] = useState<ActiveAudioLayerDescriptor[]>(() =>
    audioArbiter.getActiveLayers()
  );
  const [duckFactor, setDuckFactor] = useState<number>(() => audioArbiter.getSoundscapeDuckFactor());
  const [blindLocked, setBlindLocked] = useState<boolean>(() => audioArbiter.isBlindTrialLocked());
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());

  useEffect(() => moduleAudioFocus.subscribe(setFocusId), []);
  useEffect(() => audioArbiter.subscribeLayers(setActiveLayers), []);
  useEffect(() => audioArbiter.subscribeDuck(setDuckFactor), []);
  useEffect(() => audioArbiter.subscribeBlindLock(setBlindLocked), []);
  useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);

  const fileImportRef = useRef<HTMLInputElement | null>(null);
  const breathBarRef = useRef<HTMLDivElement | null>(null);
  const turnDotRef = useRef<HTMLSpanElement | null>(null);
  const syncBgBarRef = useRef<HTMLDivElement | null>(null);
  const syncChimeDotRef = useRef<HTMLSpanElement | null>(null);
  const beatDotRef = useRef<HTMLSpanElement | null>(null);
  const musicDotRef = useRef<HTMLSpanElement | null>(null);
  const musicMoodRef = useRef<HTMLSpanElement | null>(null);
  const musicChordRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const updateMeters = () => {
      const snap = alienAudioEngine.getActivitySnapshot();
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      setDetectedVoiceHz(moduleAudioFocus.getDetectedVoicePitchHz());

      if (musicDotRef.current) {
        const age = nowMs - snap.lastMusicStepAtMs;
        const lit =
          snap.running && config.ambientMusicEnabled && snap.lastMusicStepAtMs > 0 && age >= 0 && age < 1400;
        const k = lit ? Math.max(0.32, 1 - age / 1400) : config.ambientMusicEnabled ? 0.34 : 0.16;
        musicDotRef.current.style.opacity = k.toFixed(2);
        musicDotRef.current.style.transform = lit ? `scale(${(1 + k * 0.42).toFixed(2)})` : 'scale(1)';
        musicDotRef.current.style.boxShadow = lit ? '0 0 10px rgba(245, 158, 11, 0.8)' : 'none';
      }

      if (musicMoodRef.current) {
        musicMoodRef.current.textContent = !config.ambientMusicEnabled
          ? 'Off'
          : snap.ambientMood === 'suspended_mist'
            ? 'Suspended Mist'
            : snap.ambientMood === 'settling'
              ? 'Settling'
              : 'Open Stillness';
      }

      if (musicChordRef.current) {
        musicChordRef.current.textContent = config.ambientMusicEnabled
          ? snap.ambientChordName || 'I maj9'
          : '';
      }

      if (breathBarRef.current) {
        const lvl = snap.running && config.noiseModel !== 'off' ? 0.1 + snap.breathLevel * 0.9 : 0.08;
        breathBarRef.current.style.transform = `scaleX(${lvl.toFixed(3)})`;
        breathBarRef.current.style.opacity =
          snap.running && config.noiseModel !== 'off'
            ? (0.45 + snap.breathLevel * 0.55).toFixed(2)
            : '0.25';
      }

      if (syncBgBarRef.current) {
        const lvl = snap.running && config.droneTimbre !== 'off' ? 0.1 + snap.coherenceLevel * 0.9 : 0.08;
        syncBgBarRef.current.style.transform = `scaleX(${lvl.toFixed(3)})`;
        syncBgBarRef.current.style.opacity =
          snap.running && config.droneTimbre !== 'off'
            ? (0.35 + snap.coherenceLevel * 0.65).toFixed(2)
            : '0.22';
      }

      if (turnDotRef.current) {
        const age = nowMs - snap.lastTurnaroundAtMs;
        const lit = snap.running && snap.lastTurnaroundAtMs > 0 && age >= 0 && age < 1400;
        const k = lit ? Math.max(0.24, 1 - age / 1400) : 0.22;
        turnDotRef.current.style.opacity = k.toFixed(2);
        turnDotRef.current.style.transform = lit ? `scale(${(1 + k * 0.45).toFixed(2)})` : 'scale(1)';
        turnDotRef.current.style.boxShadow = lit ? '0 0 10px rgba(6, 182, 212, 0.8)' : 'none';
      }

      if (syncChimeDotRef.current) {
        const age = nowMs - snap.lastSyncAtMs;
        const lit = snap.running && snap.lastSyncAtMs > 0 && age >= 0 && age < 2200;
        const k = lit ? Math.max(0.24, 1 - age / 2200) : 0.22;
        syncChimeDotRef.current.style.opacity = k.toFixed(2);
        syncChimeDotRef.current.style.transform = lit ? `scale(${(1 + k * 0.45).toFixed(2)})` : 'scale(1)';
        syncChimeDotRef.current.style.boxShadow = lit ? '0 0 10px rgba(245, 158, 11, 0.85)' : 'none';
      }

      if (beatDotRef.current) {
        const age = nowMs - snap.lastHeartbeatAtMs;
        const lit = snap.running && snap.lastHeartbeatAtMs > 0 && age >= 0 && age < 350;
        const k = lit ? Math.max(0.25, 1 - age / 350) : 0.2;
        beatDotRef.current.style.opacity = k.toFixed(2);
        beatDotRef.current.style.transform = lit ? `scale(${(1 + k * 0.5).toFixed(2)})` : 'scale(1)';
        beatDotRef.current.style.boxShadow = lit ? '0 0 9px rgba(244, 63, 94, 0.8)' : 'none';
      }
    };

    updateMeters();
    const id = window.setInterval(updateMeters, 80);
    return () => window.clearInterval(id);
  }, [config.noiseModel, config.droneTimbre, config.ambientMusicEnabled]);

  const toggleInfo = (id: MixerChannelId) => {
    onInteractStart();
    setOpenInfoId((prev) => (prev === id ? null : id));
  };

  const sliderHandlers = {
    onPointerDown: onInteractStart,
    onPointerUp: onInteractEnd,
    onPointerCancel: onInteractEnd
  };

  const selectHandlers = {
    onMouseDown: onInteractStart,
    onFocus: onInteractStart,
    onBlur: onInteractEnd
  };

  const suggestedPair = MODULE_SUGGESTED_PRESETS[focusId ?? 'auto'] ?? MODULE_SUGGESTED_PRESETS.auto;
  const activePreset = config.activePresetId ? SOUND_MIX_PRESET_MAP[config.activePresetId] : undefined;
  const activeMatchState = activePreset ? getPresetMatchState(config, activePreset) : 'none';
  const activeWorld = WORLD_VISUALS[activePreset?.category ?? 'chamber'];

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of ALL_SOUND_MIX_PRESETS) {
      counts[p.category] = (counts[p.category] ?? 0) + 1;
    }
    return counts;
  }, []);

  const visiblePresets: readonly SoundMixPreset[] = useMemo(() => {
    const q = presetSearch.trim().toLowerCase();
    if (q) {
      return ALL_SOUND_MIX_PRESETS.filter((p) => {
        const hay = `${p.label} ${p.subtitle} ${p.category} ${p.tags.join(' ')}`.toLowerCase();
        return hay.includes(q);
      });
    }
    if (presetFilter === 'starting') {
      return QUICK_MIX_PRESETS.map(
        (qp) =>
          SOUND_MIX_PRESET_MAP[qp.id] ?? {
            id: qp.id,
            label: qp.label,
            subtitle: '',
            category: 'chamber' as SoundMixCategoryId,
            isCoreQuickMix: true,
            tags: [],
            config: qp.patch
          }
      );
    }
    if (presetFilter === 'suggested') {
      return suggestedPair
        .map((id) => SOUND_MIX_PRESET_MAP[id])
        .filter((p): p is SoundMixPreset => Boolean(p));
    }
    if (presetFilter === 'all') {
      return ALL_SOUND_MIX_PRESETS;
    }
    if (presetFilter === 'saved') {
      return [];
    }
    return ALL_SOUND_MIX_PRESETS.filter((p) => p.category === presetFilter);
  }, [presetFilter, presetSearch, suggestedPair]);

  const modSlots: readonly [ModMatrixSlot, ModMatrixSlot, ModMatrixSlot] = config.modMatrix ?? [
    { source: 'off', target: 'harmonic_bloom', depth: 0 },
    { source: 'off', target: 'tape_echo_send', depth: 0 },
    { source: 'off', target: 'filter_openness', depth: 0 }
  ];

  const updateModSlot = (index: 0 | 1 | 2, patch: Partial<ModMatrixSlot>) => {
    const next: [ModMatrixSlot, ModMatrixSlot, ModMatrixSlot] = [
      { ...modSlots[0] },
      { ...modSlots[1] },
      { ...modSlots[2] }
    ];
    const prevSlot = next[index];
    const merged: ModMatrixSlot = { ...prevSlot, ...patch };
    if (
      patch.source !== undefined &&
      patch.source !== 'off' &&
      prevSlot.source === 'off' &&
      Math.abs(merged.depth) < 0.01
    ) {
      merged.depth = 0.35;
    }
    next[index] = merged;
    onUpdateConfig({ modMatrix: next });
  };

  const breathNote =
    config.noiseModel === 'off'
      ? 'Off — breath audio is muted'
      : NATURE_BREATH_META.find((p) => p.id === config.noiseModel)?.vibe ??
        'Lifts as you inhale and softens as you exhale';

  const droneNote =
    config.droneTimbre === 'off'
      ? 'Off — background sync bed is muted'
      : LIVING_DRONE_META.find((d) => d.id === config.droneTimbre)?.vibe ??
        DRONE_ACOUSTIC_OPTIONS.find((d) => d.id === config.droneTimbre)?.vibe ??
        DRONE_SYNTH_OPTIONS.find((d) => d.id === config.droneTimbre)?.vibe ??
        'Swells gently as heart and breath align';

  const syncNote =
    config.syncTimbre === 'off'
      ? 'Off — no chime on heart-breath lock'
      : WILDLIFE_SYNC_META.find((s) => s.id === config.syncTimbre)?.vibe ??
        'Sounds when your heart enters coherence with breathing';

  const isWildlifeTurnaround = WILDLIFE_TURNAROUND_META.some((t) => t.id === config.turnaroundTimbre);
  const turnaroundNote =
    config.turnaroundTimbre === 'off'
      ? 'Off — no transition cues between breaths'
      : isWildlifeTurnaround
        ? 'Wildlife calls play once per breath cycle at the exhale turn'
        : 'Gentle marker at each inhale peak and exhale bottom';

  const voicePresetId = detectVoiceRangePreset(config.rootPitchHz);
  const liveSnap = alienAudioEngine.getActivitySnapshot();
  const initialMoodLabel = !config.ambientMusicEnabled
    ? 'Off'
    : liveSnap.ambientMood === 'suspended_mist'
      ? 'Suspended Mist'
      : liveSnap.ambientMood === 'settling'
        ? 'Settling'
        : 'Open Stillness';
  const initialChordLabel = config.ambientMusicEnabled ? liveSnap.ambientChordName || 'I maj9' : '';

  const hasAnyMusicalChannel =
    config.ambientMusicEnabled ||
    DRONE_ACOUSTIC_OPTIONS.some((d) => d.id === config.droneTimbre) ||
    DRONE_SYNTH_OPTIONS.some((d) => d.id === config.droneTimbre) ||
    SYNC_ACOUSTIC_OPTIONS.some((s) => s.id === config.syncTimbre) ||
    SYNC_SYNTH_OPTIONS.some((s) => s.id === config.syncTimbre) ||
    TURNAROUND_ACOUSTIC_OPTIONS.some((t) => t.id === config.turnaroundTimbre) ||
    TURNAROUND_SYNTH_OPTIONS.some((t) => t.id === config.turnaroundTimbre);

  const externalBinauralOwner = alienAudioEngine.getExternalBinauralOwner();

  const handleSaveCurrentMix = () => {
    const label = saveMixName.trim() || `${activePreset?.label ?? 'Custom'} Mix`;
    const next = saveCustomMixPreset(label, config);
    setCustomPresets(next);
    setSaveMixName('');
    setShowSaveRow(false);
    setPresetFilter('saved');
  };

  const handleExportCustom = () => {
    const json = exportCustomPresetsJson(customPresets);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'heartapp-sound-mixes.heartmix.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = parseAndSanitizeImportedPresetsJson(text);
      if (res.error) {
        setImportFeedback(res.error);
      } else {
        setCustomPresets(res.presets);
        setImportFeedback(`Imported ${res.presets.length} saved mix${res.presets.length === 1 ? '' : 'es'}.`);
      }
    } catch {
      setImportFeedback('Could not read selected file.');
    }
    e.target.value = '';
  };

  // Theme-adaptive studio surface classes
  const surfaceTextPrimary = isDarkMode ? 'text-slate-100' : 'text-stone-900';
  const surfaceTextSecondary = isDarkMode ? 'text-slate-400' : 'text-stone-500';
  const surfaceHairline = isDarkMode ? 'border-white/[0.08]' : 'border-stone-200/90';
  const selectClassName = `w-full rounded-xl border px-3 py-2 text-xs transition-colors cursor-pointer focus:outline-none ${
    isDarkMode
      ? 'border-white/15 bg-white/[0.04] text-slate-100 hover:border-white/25 focus:border-white/40'
      : 'border-stone-300/90 bg-white text-stone-900 hover:border-stone-400 focus:border-stone-600'
  }`;
  const optGroupClass = isDarkMode ? 'bg-[#0c111d] text-slate-400' : 'bg-white text-stone-500';
  const optionClass = isDarkMode ? 'bg-[#0c111d] text-slate-100' : 'bg-white text-stone-900';

  const pillBtn = (selected: boolean, accentDark = 'bg-white/15 border-white/30 text-white', accentDay = 'bg-stone-900 border-stone-900 text-white') =>
    `min-h-[36px] px-2.5 py-1 inline-flex items-center rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
      selected
        ? isDarkMode
          ? accentDark
          : accentDay
        : isDarkMode
          ? 'border-white/12 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
          : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:text-stone-900'
    }`;

  const testBtnClass = (accentDark = 'border-white/15 text-slate-200 hover:border-white/35 hover:bg-white/[0.07]') =>
    `px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap ${
      isDarkMode
        ? accentDark
        : 'border-stone-300/80 bg-white text-stone-700 hover:border-stone-400 hover:bg-stone-50'
    }`;

  const quickPresetMap = useMemo(() => {
    const map: Record<string, QuickMixPreset> = {};
    for (const q of QUICK_MIX_PRESETS) map[q.id] = q;
    return map;
  }, []);

  return (
    <div
      ref={popup}
      style={{
        ...(shiftX ? { transform: `translateX(${shiftX}px)` } : {}),
        ...(maxHeightPx ? { maxHeight: `${maxHeightPx}px` } : {})
      }}
      className={`w-[min(42rem,calc(100vw-1.25rem))] max-h-[min(calc(100dvh-7.5rem),45rem)] flex flex-col rounded-2xl border backdrop-blur-xl overflow-hidden ${
        isDarkMode
          ? 'bg-[#090d16]/[0.97] border-white/[0.11] shadow-[0_24px_80px_rgba(0,0,0,0.85)] text-slate-100'
          : 'sound-mixer-day bg-[#faf9f7]/[0.98] border-stone-300/90 shadow-[0_20px_60px_rgba(15,23,42,0.16)] text-stone-900'
      }`}
      role="dialog"
      aria-label="Sound Mixer"
    >
      {/* Fixed Now-Playing Studio Header */}
      <div
        className={`relative px-4 sm:px-5 pt-3.5 pb-3 border-b ${surfaceHairline} shrink-0 space-y-3`}
        style={{
          backgroundImage: `radial-gradient(120% 100% at 8% 0%, ${
            isDarkMode ? activeWorld.nightWash : activeWorld.dayWash
          } 0%, transparent 68%)`
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2">
          {/* 1. Transport Play/Pause */}
          <button
            type="button"
            onClick={onToggleActive}
            aria-pressed={active}
            className={`order-1 min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11.5px] sm:text-xs font-medium transition-all shrink-0 whitespace-nowrap ${
              active
                ? isDarkMode
                  ? 'bg-amber-300 text-slate-950 shadow-[0_4px_18px_rgba(251,191,36,0.28)] hover:bg-amber-200'
                  : 'bg-stone-900 text-white shadow-sm hover:bg-stone-800'
                : isDarkMode
                  ? 'bg-white/[0.08] border border-white/15 text-slate-200 hover:bg-white/[0.14]'
                  : 'bg-white border border-stone-300 text-stone-800 hover:bg-stone-100'
            }`}
          >
            {active ? (
              <svg viewBox="0 0 14 14" className="w-3 h-3 shrink-0 fill-current" aria-hidden="true">
                <rect x="3" y="2.5" width="2.7" height="9" rx="0.8" />
                <rect x="8.3" y="2.5" width="2.7" height="9" rx="0.8" />
              </svg>
            ) : (
              <svg viewBox="0 0 14 14" className="w-3 h-3 shrink-0 fill-current" aria-hidden="true">
                <path d="M3.5 2.4a.6.6 0 0 1 .9-.52l7.4 4.6a.6.6 0 0 1 0 1.04l-7.4 4.6a.6.6 0 0 1-.9-.52V2.4Z" />
              </svg>
            )}
            <span>{active ? 'Audio On' : 'Audio Off'}</span>
          </button>

          {/* 2. Now-Playing Soundscape (full-width row on mobile, inline flex-1 on desktop) */}
          <div className="order-3 sm:order-2 w-full sm:w-auto sm:flex-1 sm:min-w-[12rem]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="sr-only">Sound Mixer</span>
              <span className={`text-[14.5px] font-semibold tracking-[-0.015em] ${surfaceTextPrimary}`}>
                {activePreset ? activePreset.label : 'Custom Soundscape'}
              </span>
              {activePreset && activeMatchState === 'edited' && (
                <button
                  type="button"
                  onClick={() => onUpdateConfig(applyPresetToConfig(config, activePreset))}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors whitespace-nowrap ${
                    isDarkMode
                      ? 'border-amber-300/35 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20'
                      : 'border-amber-500/40 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  }`}
                >
                  Edited · Revert
                </button>
              )}
            </div>
            <p className={`text-[11.5px] leading-snug ${surfaceTextSecondary}`}>
              {activePreset?.subtitle ?? 'Personalized breath, pulse, and acoustic biofeedback blend'}
            </p>
          </div>

          {/* 3. Presets | Advanced Switcher + Reset & Close */}
          <div className="order-2 sm:order-3 ml-auto sm:ml-0 flex items-center gap-1 sm:gap-1.5 shrink-0">
            <div
              role="tablist"
              aria-label="Sound Mixer Views"
              className={`inline-grid grid-cols-2 p-0.5 rounded-xl border ${
                isDarkMode
                  ? 'border-white/10 bg-black/35'
                  : 'border-stone-200/90 bg-stone-200/60'
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'mix'}
                onClick={() => setActiveTab('mix')}
                className={`min-h-[34px] px-2.5 sm:px-3 py-1 rounded-[10px] text-[11px] sm:text-[11.5px] font-medium transition-all whitespace-nowrap ${
                  activeTab === 'mix'
                    ? isDarkMode
                      ? 'bg-white/[0.14] text-white shadow-sm'
                      : 'bg-white text-stone-900 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-100'
                      : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Presets
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'advanced'}
                onClick={() => setActiveTab('advanced')}
                className={`min-h-[34px] px-2.5 sm:px-3 py-1 rounded-[10px] text-[11px] sm:text-[11.5px] font-medium transition-all whitespace-nowrap ${
                  activeTab === 'advanced'
                    ? isDarkMode
                      ? 'bg-white/[0.14] text-white shadow-sm'
                      : 'bg-white text-stone-900 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-100'
                      : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Advanced
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Sound Mixer"
              className={`min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl border transition-colors ${
                isDarkMode
                  ? 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                  : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:text-stone-900'
              }`}
            >
              <svg viewBox="0 0 14 14" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" />
              </svg>
            </button>
          </div>
        </div>

        {/* Sleek Master Volume Strip */}
        <div className="flex items-center gap-2.5">
          <svg
            viewBox="0 0 16 16"
            className={`w-3.5 h-3.5 shrink-0 ${surfaceTextSecondary}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2.5 6.2h2.8L9 3.3v9.4L5.3 9.8H2.5V6.2Z" />
            <path d="M11.5 5.3a3.6 3.6 0 0 1 0 5.4" />
            <path d="M13.3 3.7a5.8 5.8 0 0 1 0 8.6" />
          </svg>
          <span className={`text-[11px] font-medium shrink-0 ${surfaceTextSecondary}`}>Master</span>
          <input
            type="range"
            min={0.05}
            max={1}
            step={0.01}
            value={config.masterVolume}
            {...sliderHandlers}
            onChange={(e) => onUpdateConfig({ masterVolume: parseFloat(e.target.value) })}
            aria-label="Master Volume"
            style={{ background: computeSliderBg(config.masterVolume, 0.05, 1, isDarkMode, activeWorld.accentHex) }}
            className="mixer-slider flex-1"
          />
          <span className={`font-mono text-[11px] tabular-nums w-9 text-right shrink-0 ${surfaceTextPrimary}`}>
            {Math.round(config.masterVolume * 100)}%
          </span>
        </div>
      </div>

      {/* Single Scrollable Body Hosting Both Tabs */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-3.5">
        {/* ======================== TAB 1: PRESETS GALLERY ======================== */}
        <div role="tabpanel" aria-label="Soundscape Presets" className={activeTab === 'mix' ? 'space-y-3.5' : 'hidden'}>
          {/* Search + Key Lock + Save Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[12rem]">
              <svg
                viewBox="0 0 16 16"
                className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${surfaceTextSecondary}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle cx="7" cy="7" r="4.5" />
                <path d="M10.5 10.5L13.5 13.5" />
              </svg>
              <input
                type="search"
                value={presetSearch}
                onChange={(e) => setPresetSearch(e.target.value)}
                placeholder={`Search all ${ALL_SOUND_MIX_PRESETS.length} soundscapes...`}
                aria-label="Search all sound mixes"
                className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs focus:outline-none transition-colors ${
                  isDarkMode
                    ? 'border-white/12 bg-white/[0.04] text-slate-100 placeholder:text-slate-500 focus:border-white/30'
                    : 'border-stone-300/90 bg-white text-stone-900 placeholder:text-stone-400 focus:border-stone-500'
                }`}
              />
            </div>

            <button
              type="button"
              aria-pressed={Boolean(config.lockVoiceKey)}
              onClick={() => onUpdateConfig({ lockVoiceKey: !config.lockVoiceKey })}
              title="Keep your chosen Musical Key when browsing presets"
              className={pillBtn(
                Boolean(config.lockVoiceKey),
                'bg-amber-400/20 border-amber-300/55 text-amber-100',
                'bg-amber-100 border-amber-600/50 text-amber-900'
              )}
            >
              {config.lockVoiceKey ? 'Key Locked' : 'Lock Key'}
            </button>

            <button
              type="button"
              onClick={() => setShowSaveRow((s) => !s)}
              className={pillBtn(
                showSaveRow,
                'bg-cyan-400/20 border-cyan-300/55 text-cyan-100',
                'bg-cyan-50 border-cyan-600/50 text-cyan-900'
              )}
            >
              {showSaveRow ? 'Cancel' : 'Save Mix'}
            </button>
          </div>

          {showSaveRow && (
            <div
              className={`flex flex-wrap items-center gap-2 rounded-xl border p-2.5 ${
                isDarkMode ? 'border-white/12 bg-white/[0.03]' : 'border-stone-200 bg-white'
              }`}
            >
              <input
                type="text"
                value={saveMixName}
                onChange={(e) => setSaveMixName(e.target.value)}
                placeholder="Name this custom soundscape..."
                aria-label="Custom mix name"
                className={`flex-1 min-w-[10rem] rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none ${
                  isDarkMode
                    ? 'border-white/15 bg-black/30 text-slate-100 focus:border-white/35'
                    : 'border-stone-300 bg-stone-50 text-stone-900 focus:border-stone-500'
                }`}
              />
              <button
                type="button"
                onClick={handleSaveCurrentMix}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  isDarkMode
                    ? 'bg-white text-slate-950 hover:bg-slate-200'
                    : 'bg-stone-900 text-white hover:bg-stone-800'
                }`}
              >
                Save Preset
              </button>
            </div>
          )}

          {/* Split Studio Gallery: Left World Rail (Desktop) / Wrapped Pills (Mobile) + 2-Col Elevated Soundscape Cards */}
          <div className="space-y-3 sm:space-y-0 sm:grid sm:grid-cols-[10.25rem_1fr] sm:gap-4 sm:items-start">
            {/* Category Navigation */}
            <div
              className="flex flex-wrap gap-1.5 sm:sticky sm:top-0 sm:flex-col sm:gap-0.5"
              role="group"
              aria-label="Preset Categories"
            >
              {(
                [
                  { id: 'starting', label: 'Featured', count: QUICK_MIX_PRESETS.length },
                  { id: 'suggested', label: 'For This View', count: suggestedPair.length },
                  { id: 'saved', label: 'Saved', count: customPresets.length }
                ] as { id: PresetFilterId; label: string; count: number }[]
              ).map((chip) => {
                const selected = !presetSearch.trim() && presetFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setPresetSearch('');
                      setPresetFilter(chip.id);
                    }}
                    className={`min-h-[36px] inline-flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                      selected
                        ? isDarkMode
                          ? 'bg-white/[0.12] text-white'
                          : 'bg-stone-900 text-white'
                        : isDarkMode
                          ? 'text-slate-300 bg-white/[0.03] sm:bg-transparent hover:bg-white/[0.06] hover:text-white'
                          : 'text-stone-600 bg-stone-200/55 sm:bg-transparent hover:bg-stone-200/70 hover:text-stone-900'
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span className={`text-[10px] font-mono tabular-nums ${selected ? 'opacity-85' : 'opacity-50'}`}>
                      {chip.count}
                    </span>
                  </button>
                );
              })}

              <div className={`hidden sm:block my-1.5 border-t ${surfaceHairline}`} />

              {SOUND_MIX_CATEGORIES.map((cat) => {
                const selected = !presetSearch.trim() && presetFilter === cat.id;
                const world = WORLD_VISUALS[cat.id];
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setPresetSearch('');
                      setPresetFilter(cat.id);
                    }}
                    className={`min-h-[36px] inline-flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                      selected
                        ? isDarkMode
                          ? 'bg-white/[0.12] text-white'
                          : 'bg-stone-900 text-white'
                        : isDarkMode
                          ? 'text-slate-300 bg-white/[0.03] sm:bg-transparent hover:bg-white/[0.06] hover:text-white'
                          : 'text-stone-600 bg-stone-200/55 sm:bg-transparent hover:bg-stone-200/70 hover:text-stone-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: world.accentHex }}
                      />
                      <span>{cat.label}</span>
                    </span>
                    <span className={`text-[10px] font-mono tabular-nums ${selected ? 'opacity-85' : 'opacity-50'}`}>
                      {categoryCounts[cat.id] ?? 0}
                    </span>
                  </button>
                );
              })}

              <div className={`hidden sm:block my-1.5 border-t ${surfaceHairline}`} />

              <button
                type="button"
                aria-pressed={!presetSearch.trim() && presetFilter === 'all'}
                onClick={() => {
                  setPresetSearch('');
                  setPresetFilter('all');
                }}
                className={`inline-flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                  !presetSearch.trim() && presetFilter === 'all'
                    ? isDarkMode
                      ? 'bg-white/[0.12] text-white'
                      : 'bg-stone-900 text-white'
                    : isDarkMode
                      ? 'text-slate-300 bg-white/[0.03] sm:bg-transparent hover:bg-white/[0.06] hover:text-white'
                      : 'text-stone-600 bg-stone-200/55 sm:bg-transparent hover:bg-stone-200/70 hover:text-stone-900'
                }`}
              >
                <span>All Mixes</span>
                <span className="text-[10px] font-mono tabular-nums opacity-60">
                  {ALL_SOUND_MIX_PRESETS.length}
                </span>
              </button>
            </div>

            {/* Right Soundscape Cards Area */}
            <div>
              {presetFilter === 'saved' && !presetSearch.trim() ? (
                customPresets.length === 0 ? (
                  <div
                    className={`rounded-2xl border border-dashed p-6 text-center space-y-1.5 ${
                      isDarkMode
                        ? 'border-white/12 bg-white/[0.02] text-slate-400'
                        : 'border-stone-300 bg-white/60 text-stone-500'
                    }`}
                  >
                    <div className={`text-xs font-medium ${surfaceTextPrimary}`}>No saved mixes yet</div>
                    <p className="text-[11.5px] leading-relaxed">
                      Shape a custom soundscape inside Advanced, then tap Save Mix above to keep it here.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {customPresets.map((cp) => (
                      <div
                        key={cp.id}
                        className={`flex items-center justify-between gap-2 rounded-2xl border p-3.5 transition-colors ${
                          isDarkMode
                            ? 'border-white/10 bg-white/[0.03] hover:border-white/25'
                            : 'border-stone-200 bg-white hover:border-stone-300 shadow-sm'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onUpdateConfig({ ...cp.config, activePresetId: cp.id })}
                          className={`text-left text-[13px] font-medium flex-1 ${surfaceTextPrimary}`}
                        >
                          {cp.label}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomPresets(deleteCustomMixPreset(cp.id))}
                          aria-label={`Delete ${cp.label}`}
                          className={`text-[11px] font-medium px-2 py-1 rounded-lg transition-colors ${
                            isDarkMode
                              ? 'text-rose-300 hover:bg-rose-500/15'
                              : 'text-rose-600 hover:bg-rose-50'
                          }`}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )
              ) : visiblePresets.length === 0 ? (
                <div
                  className={`rounded-2xl border p-5 text-center text-xs ${
                    isDarkMode
                      ? 'border-white/10 bg-white/[0.02] text-slate-400'
                      : 'border-stone-200 bg-white text-stone-500'
                  }`}
                >
                  No soundscapes matched "{presetSearch}". Try another instrument, place, or mood.
                </div>
              ) : (
                <div
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                  role="group"
                  aria-label="Soundscape Cards"
                >
                  {visiblePresets.map((cardPreset) => {
                    const preset = quickPresetMap[cardPreset.id];
                    const selected = preset
                      ? isPresetMatched(config, preset)
                      : getPresetMatchState(config, cardPreset) === 'exact';
                    const world = WORLD_VISUALS[cardPreset.category];
                    const showCatLabel =
                      Boolean(presetSearch.trim()) ||
                      presetFilter === 'all' ||
                      presetFilter === 'suggested' ||
                      presetFilter === 'starting';

                    return (
                      <button
                        key={cardPreset.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onUpdateConfig(applyPresetToConfig(config, cardPreset))}
                        style={{
                          borderColor: selected
                            ? isDarkMode
                              ? world.nightBorder
                              : world.dayBorder
                            : undefined,
                          backgroundImage: selected
                            ? `radial-gradient(120% 100% at 0% 0%, ${
                                isDarkMode ? world.nightWash : world.dayWash
                              } 0%, transparent 75%)`
                            : undefined
                        }}
                        className={`group text-left rounded-2xl border p-3.5 transition-all space-y-2 ${
                          selected
                            ? isDarkMode
                              ? 'bg-white/[0.06] shadow-[0_6px_24px_rgba(0,0,0,0.35)]'
                              : 'bg-white shadow-sm'
                            : isDarkMode
                              ? 'border-white/[0.09] bg-white/[0.025] hover:bg-white/[0.05] hover:border-white/20'
                              : 'border-stone-200/90 bg-white hover:border-stone-300 shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-xl inline-flex items-center justify-center shrink-0 border ${
                                isDarkMode
                                  ? 'border-white/10 bg-white/[0.05]'
                                  : 'border-stone-200/80 bg-stone-50'
                              }`}
                            >
                              <WorldGlyph category={cardPreset.category} color={world.accentHex} />
                            </span>
                            <div className="min-w-0">
                              <div className={`text-[13px] font-semibold leading-tight ${surfaceTextPrimary}`}>
                                {cardPreset.label}
                              </div>
                              {showCatLabel && (
                                <div className={`text-[10.5px] capitalize mt-0.5 ${surfaceTextSecondary}`}>
                                  {cardPreset.category}
                                </div>
                              )}
                            </div>
                          </div>

                          {selected && (
                            <span
                              className="w-2 h-2 rounded-full mt-1 shrink-0"
                              style={{
                                backgroundColor: world.accentHex,
                                boxShadow: `0 0 8px ${world.accentHex}`
                              }}
                              aria-hidden="true"
                            />
                          )}
                        </div>

                        {cardPreset.subtitle && (
                          <p className={`text-[11.5px] leading-relaxed ${surfaceTextSecondary}`}>
                            {cardPreset.subtitle}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ======================== TAB 2: ADVANCED STUDIO ======================== */}
        <div
          role="tabpanel"
          aria-label="Advanced Audio Controls"
          className={activeTab === 'advanced' ? 'space-y-4' : 'hidden'}
        >
          {/* Studio Sub-Navigation (Channels & Stems | Space & Echo | Music & Key | Bio-Routing) */}
          <div
            role="group"
            aria-label="Advanced Studio Sections"
            className={`grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl border ${
              isDarkMode ? 'border-white/10 bg-black/30' : 'border-stone-200 bg-stone-200/55'
            }`}
          >
            {(
              [
                { id: 'channels', label: 'Channels' },
                { id: 'space', label: 'Space & Echo' },
                { id: 'music', label: 'Music & Key' },
                { id: 'routing', label: 'Bio-Routing' }
              ] as { id: AdvancedSectionId; label: string }[]
            ).map((sec) => {
              const sel = advancedSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => setAdvancedSection(sec.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium transition-all whitespace-nowrap ${
                    sel
                      ? isDarkMode
                        ? 'bg-white/[0.14] text-white shadow-sm'
                        : 'bg-white text-stone-900 shadow-sm'
                      : isDarkMode
                        ? 'text-slate-400 hover:text-slate-100'
                        : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {sec.label}
                </button>
              );
            })}
          </div>

          {/* -------- ADVANCED 1: INDIVIDUAL CHANNELS + 4-STEM MATRIX -------- */}
          <div className={advancedSection === 'channels' ? `divide-y ${isDarkMode ? 'divide-white/[0.07]' : 'divide-stone-200/90'}` : 'hidden'}>
            {/* 1. Breath Sound */}
            <div className="pb-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-semibold ${surfaceTextPrimary}`}>Breath Sound</span>
                    <div
                      className={`w-14 h-1.5 rounded-full overflow-hidden shrink-0 ${
                        isDarkMode ? 'bg-white/10' : 'bg-stone-200'
                      }`}
                      title="Live breath tide level"
                    >
                      <div
                        ref={breathBarRef}
                        className="h-full w-full rounded-full bg-cyan-400 origin-left transition-none"
                        style={{ transform: 'scaleX(0.1)' }}
                      />
                    </div>
                    {loadingState?.breath && (
                      <span className="text-[10.5px] text-cyan-400">Loading...</span>
                    )}
                  </div>
                  <p className={`text-[11.5px] mt-0.5 ${surfaceTextSecondary}`}>{breathNote}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={config.noiseModel === 'off'}
                    aria-pressed={config.breathVolume <= 0.005}
                    onClick={() => toggleChannelMute('breathVolume', config.breathVolume)}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      config.breathVolume <= 0.005
                        ? isDarkMode ? 'border-rose-400/50 bg-rose-500/20 text-rose-200' : 'border-rose-400 bg-rose-50 text-rose-800'
                        : isDarkMode ? 'border-white/12 text-slate-300 hover:border-white/25' : 'border-stone-200 text-stone-700 hover:border-stone-400'
                    }`}
                  >
                    {config.breathVolume <= 0.005 ? 'Unmute' : 'Mute'}
                  </button>
                  <InfoToggleButton
                    channelId="breath"
                    channelTitle="Breath Sound"
                    open={openInfoId === 'breath'}
                    isDarkMode={isDarkMode}
                    onToggle={toggleInfo}
                  />
                  <button
                    type="button"
                    disabled={config.noiseModel === 'off'}
                    onClick={() => onAudition('breath')}
                    title={config.noiseModel === 'off' ? 'Select a Breath Sound tone to preview' : 'Preview Breath Sound'}
                    className={testBtnClass()}
                  >
                    Test
                  </button>
                </div>
              </div>

              {openInfoId === 'breath' && <InfoDisclosureCard guide={CHANNEL_GUIDES.breath} isDarkMode={isDarkMode} />}

              <select
                aria-label="Breath Sound Choice"
                value={config.noiseModel}
                {...selectHandlers}
                onChange={(e) => onUpdateConfig({ noiseModel: e.target.value as AlienNoiseModel })}
                className={selectClassName}
              >
                <optgroup label="Soft Noise" className={optGroupClass}>
                  {COLORED_NOISE_OPTIONS.map((n) => (
                    <option key={n.id} value={n.id} className={optionClass}>
                      {NOISE_DESCRIPTIVE_LABEL[n.id] ?? n.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Nature" className={optGroupClass}>
                  {NATURE_BREATH_META.map((n) => (
                    <option key={n.id} value={n.id} className={optionClass}>
                      {n.label}
                    </option>
                  ))}
                </optgroup>
                <option value="off" className={optionClass}>
                  Off
                </option>
              </select>

              <div className={config.noiseModel !== 'off' ? 'grid grid-cols-1 sm:grid-cols-3 gap-3' : 'hidden'}>
                <StudioSlider
                  label="Level"
                  ariaLabel="Breath Sound Level"
                  displayValue={`${Math.round(config.breathVolume * 100)}%`}
                  value={config.breathVolume}
                  min={0}
                  max={1}
                  step={0.02}
                  isDarkMode={isDarkMode}
                  accentHex="#06b6d4"
                  sliderHandlers={sliderHandlers}
                  onChange={(v) => onUpdateConfig({ breathVolume: v })}
                />
                <StudioSlider
                  label="Tone"
                  aria-label="Breath Sound Tone"
                  displayValue={`${Math.round(config.breathBrightness * 100)}%`}
                  value={config.breathBrightness}
                  min={0}
                  max={1}
                  step={0.02}
                  isDarkMode={isDarkMode}
                  accentHex="#06b6d4"
                  sliderHandlers={sliderHandlers}
                  onChange={(v) => onUpdateConfig({ breathBrightness: v })}
                />
                <StudioSlider
                  label="Swell"
                  ariaLabel="Breath Sound Swell"
                  displayValue={`${Math.round(config.breathDepth * 100)}%`}
                  value={config.breathDepth}
                  min={0.1}
                  max={1}
                  step={0.02}
                  isDarkMode={isDarkMode}
                  accentHex="#06b6d4"
                  sliderHandlers={sliderHandlers}
                  onChange={(v) => onUpdateConfig({ breathDepth: v })}
                />
              </div>
            </div>

            {/* 2. Breath Turnarounds */}
            <div className="py-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-semibold ${surfaceTextPrimary}`}>Breath Turnarounds</span>
                    <span
                      ref={turnDotRef}
                      title="Lights briefly at each breath peak and exhale bottom"
                      className="w-2.5 h-2.5 rounded-full bg-cyan-400 shrink-0 transition-transform"
                      style={{ opacity: 0.22 }}
                    />
                    {loadingState?.turnaround && (
                      <span className="text-[10.5px] text-cyan-400">Loading...</span>
                    )}
                  </div>
                  <p className={`text-[11.5px] mt-0.5 ${surfaceTextSecondary}`}>{turnaroundNote}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={config.turnaroundTimbre === 'off'}
                    aria-pressed={config.turnaroundVolume <= 0.005}
                    onClick={() => toggleChannelMute('turnaroundVolume', config.turnaroundVolume)}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      config.turnaroundVolume <= 0.005
                        ? isDarkMode ? 'border-rose-400/50 bg-rose-500/20 text-rose-200' : 'border-rose-400 bg-rose-50 text-rose-800'
                        : isDarkMode ? 'border-white/12 text-slate-300 hover:border-white/25' : 'border-stone-200 text-stone-700 hover:border-stone-400'
                    }`}
                  >
                    {config.turnaroundVolume <= 0.005 ? 'Unmute' : 'Mute'}
                  </button>
                  <InfoToggleButton
                    channelId="turnaround"
                    channelTitle="Breath Turnarounds"
                    open={openInfoId === 'turnaround'}
                    isDarkMode={isDarkMode}
                    onToggle={toggleInfo}
                  />
                  <button
                    type="button"
                    disabled={config.turnaroundTimbre === 'off'}
                    onClick={() => onAudition('turnaround')}
                    className={testBtnClass()}
                  >
                    Test
                  </button>
                </div>
              </div>

              {openInfoId === 'turnaround' && <InfoDisclosureCard guide={CHANNEL_GUIDES.turnaround} isDarkMode={isDarkMode} />}

              <select
                aria-label="Breath Turnarounds Sound"
                value={config.turnaroundTimbre}
                {...selectHandlers}
                onChange={(e) => onUpdateConfig({ turnaroundTimbre: e.target.value as AlienTurnaroundTimbre })}
                className={selectClassName}
              >
                <optgroup label="Acoustic Cues" className={optGroupClass}>
                  {TURNAROUND_ACOUSTIC_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Musical Cues" className={optGroupClass}>
                  {TURNAROUND_SYNTH_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Wildlife Calls (12-16 Unique Takes)" className={optGroupClass}>
                  {WILDLIFE_TURNAROUND_META.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <option value="off" className={optionClass}>
                  Off
                </option>
              </select>

              <div className={config.turnaroundTimbre !== 'off' ? 'block' : 'hidden'}>
                <StudioSlider
                  label="Volume"
                  ariaLabel="Breath Turnarounds Volume"
                  displayValue={`${Math.round(config.turnaroundVolume * 100)}%`}
                  value={config.turnaroundVolume}
                  min={0}
                  max={1}
                  step={0.02}
                  isDarkMode={isDarkMode}
                  accentHex="#06b6d4"
                  sliderHandlers={sliderHandlers}
                  onChange={(v) => onUpdateConfig({ turnaroundVolume: v })}
                />
              </div>
            </div>

            {/* 3. Sync Background */}
            <div className="py-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-semibold ${surfaceTextPrimary}`}>Sync Background</span>
                    <div
                      className={`w-14 h-1.5 rounded-full overflow-hidden shrink-0 ${
                        isDarkMode ? 'bg-white/10' : 'bg-stone-200'
                      }`}
                      title="Sync background level tracks coherence"
                    >
                      <div
                        ref={syncBgBarRef}
                        className="h-full w-full rounded-full bg-amber-400 origin-left transition-none"
                        style={{ transform: 'scaleX(0.08)' }}
                      />
                    </div>
                    {loadingState?.drone && (
                      <span className="text-[10.5px] text-amber-400">Loading...</span>
                    )}
                  </div>
                  <p className={`text-[11.5px] mt-0.5 ${surfaceTextSecondary}`}>{droneNote}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={config.droneTimbre === 'off'}
                    aria-pressed={config.droneVolume <= 0.005}
                    onClick={() => toggleChannelMute('droneVolume', config.droneVolume)}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      config.droneVolume <= 0.005
                        ? isDarkMode ? 'border-rose-400/50 bg-rose-500/20 text-rose-200' : 'border-rose-400 bg-rose-50 text-rose-800'
                        : isDarkMode ? 'border-white/12 text-slate-300 hover:border-white/25' : 'border-stone-200 text-stone-700 hover:border-stone-400'
                    }`}
                  >
                    {config.droneVolume <= 0.005 ? 'Unmute' : 'Mute'}
                  </button>
                  <InfoToggleButton
                    channelId="drone"
                    channelTitle="Sync Background"
                    open={openInfoId === 'drone'}
                    isDarkMode={isDarkMode}
                    onToggle={toggleInfo}
                  />
                  <button
                    type="button"
                    disabled={config.droneTimbre === 'off'}
                    onClick={() => onAudition('drone')}
                    className={testBtnClass()}
                  >
                    Test
                  </button>
                </div>
              </div>

              {openInfoId === 'drone' && <InfoDisclosureCard guide={CHANNEL_GUIDES.drone} isDarkMode={isDarkMode} />}

              <select
                aria-label="Sync Background Sound"
                value={config.droneTimbre}
                {...selectHandlers}
                onChange={(e) => onUpdateConfig({ droneTimbre: e.target.value as AlienDroneTimbre })}
                className={selectClassName}
              >
                <optgroup label="Acoustic Sustained Beds" className={optGroupClass}>
                  {DRONE_ACOUSTIC_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Musical Drones" className={optGroupClass}>
                  {DRONE_SYNTH_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Living Nature Beds" className={optGroupClass}>
                  {LIVING_DRONE_META.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <option value="off" className={optionClass}>
                  Off
                </option>
              </select>

              <div className={config.droneTimbre !== 'off' ? 'space-y-2.5' : 'hidden'}>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Sync Background Mode">
                  {(
                    [
                      { id: 'coherence_swell', label: 'Swells on Sync' },
                      { id: 'steady', label: 'Always On' }
                    ] as { id: AlienDroneBehavior; label: string }[]
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      aria-pressed={config.droneBehavior === mode.id}
                      onClick={() => onUpdateConfig({ droneBehavior: mode.id })}
                      className={pillBtn(config.droneBehavior === mode.id)}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                <StudioSlider
                  label="Volume"
                  ariaLabel="Sync Background Volume"
                  displayValue={`${Math.round(config.droneVolume * 100)}%`}
                  value={config.droneVolume}
                  min={0}
                  max={1}
                  step={0.02}
                  isDarkMode={isDarkMode}
                  accentHex="#f59e0b"
                  sliderHandlers={sliderHandlers}
                  onChange={(v) => onUpdateConfig({ droneVolume: v })}
                />
              </div>
            </div>

            {/* 4. Sync Chime (explicitly positioned ahead of Ambient Music) */}
            <div className="py-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-semibold ${surfaceTextPrimary}`}>Sync Chime</span>
                    <span
                      ref={syncChimeDotRef}
                      title="Lights when heart-breath lock chime fires"
                      className="w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0 transition-transform"
                      style={{ opacity: 0.22 }}
                    />
                    {loadingState?.sync && (
                      <span className="text-[10.5px] text-amber-400">Loading...</span>
                    )}
                  </div>
                  <p className={`text-[11.5px] mt-0.5 ${surfaceTextSecondary}`}>{syncNote}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={config.syncTimbre === 'off'}
                    aria-pressed={config.syncVolume <= 0.005}
                    onClick={() => toggleChannelMute('syncVolume', config.syncVolume)}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      config.syncVolume <= 0.005
                        ? isDarkMode ? 'border-rose-400/50 bg-rose-500/20 text-rose-200' : 'border-rose-400 bg-rose-50 text-rose-800'
                        : isDarkMode ? 'border-white/12 text-slate-300 hover:border-white/25' : 'border-stone-200 text-stone-700 hover:border-stone-400'
                    }`}
                  >
                    {config.syncVolume <= 0.005 ? 'Unmute' : 'Mute'}
                  </button>
                  <InfoToggleButton
                    channelId="sync"
                    channelTitle="Sync Chime"
                    open={openInfoId === 'sync'}
                    isDarkMode={isDarkMode}
                    onToggle={toggleInfo}
                  />
                  <button
                    type="button"
                    disabled={config.syncTimbre === 'off'}
                    onClick={() => onAudition('sync')}
                    className={testBtnClass()}
                  >
                    Test
                  </button>
                </div>
              </div>

              {openInfoId === 'sync' && <InfoDisclosureCard guide={CHANNEL_GUIDES.sync} isDarkMode={isDarkMode} />}

              <select
                aria-label="Sync Chime Sound"
                value={config.syncTimbre}
                {...selectHandlers}
                onChange={(e) => onUpdateConfig({ syncTimbre: e.target.value as AlienSyncTimbre })}
                className={selectClassName}
              >
                <optgroup label="Acoustic Blooms" className={optGroupClass}>
                  {SYNC_ACOUSTIC_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Musical Swells" className={optGroupClass}>
                  {SYNC_SYNTH_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Wildlife Calls (On Sync Lock)" className={optGroupClass}>
                  {WILDLIFE_SYNC_META.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <option value="off" className={optionClass}>
                  Off
                </option>
              </select>

              <div className={config.syncTimbre !== 'off' ? 'block' : 'hidden'}>
                <StudioSlider
                  label="Volume"
                  ariaLabel="Sync Chime Volume"
                  displayValue={`${Math.round(config.syncVolume * 100)}%`}
                  value={config.syncVolume}
                  min={0}
                  max={1}
                  step={0.02}
                  isDarkMode={isDarkMode}
                  accentHex="#f59e0b"
                  sliderHandlers={sliderHandlers}
                  onChange={(v) => onUpdateConfig({ syncVolume: v })}
                />
              </div>
            </div>

            {/* 5. Ambient Music & 4-Stem Designer */}
            <div className="py-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-semibold ${surfaceTextPrimary}`}>Ambient Music</span>
                    <span
                      ref={musicDotRef}
                      title="Pulses softly on each procedural loop phrase"
                      className="w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0 transition-transform"
                      style={{ opacity: config.ambientMusicEnabled ? 0.34 : 0.16 }}
                    />
                    <span
                      ref={musicMoodRef}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium ${
                        isDarkMode ? 'bg-white/[0.06] text-slate-200' : 'bg-stone-200/80 text-stone-700'
                      }`}
                    >
                      {initialMoodLabel}
                    </span>
                    <span
                      ref={musicChordRef}
                      className={`font-mono text-[10.5px] ${isDarkMode ? 'text-cyan-300' : 'text-cyan-800'}`}
                    >
                      {initialChordLabel}
                    </span>
                  </div>
                  <p className={`text-[11.5px] mt-0.5 ${surfaceTextSecondary}`}>
                    {config.ambientMusicEnabled
                      ? 'Breath-paced acoustic & synth ensemble that opens smoothly as coherence settles'
                      : 'Off — pure breath or nature soundscape mix active'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-pressed={!config.ambientMusicEnabled}
                    onClick={() => onUpdateConfig({ ambientMusicEnabled: !config.ambientMusicEnabled })}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border transition-colors ${
                      !config.ambientMusicEnabled
                        ? isDarkMode ? 'border-rose-400/50 bg-rose-500/20 text-rose-200' : 'border-rose-400 bg-rose-50 text-rose-800'
                        : isDarkMode ? 'border-white/12 text-slate-300 hover:border-white/25' : 'border-stone-200 text-stone-700 hover:border-stone-400'
                    }`}
                  >
                    {config.ambientMusicEnabled ? 'Mute' : 'Unmute'}
                  </button>
                  <InfoToggleButton
                    channelId="ambient"
                    channelTitle="Ambient Music"
                    open={openInfoId === 'ambient'}
                    isDarkMode={isDarkMode}
                    onToggle={toggleInfo}
                  />
                  <button
                    type="button"
                    onClick={() => onAudition('ambient')}
                    className={testBtnClass()}
                  >
                    Test
                  </button>
                  <button
                    type="button"
                    aria-pressed={config.ambientMusicEnabled}
                    onClick={() => onUpdateConfig({ ambientMusicEnabled: !config.ambientMusicEnabled })}
                    className={pillBtn(config.ambientMusicEnabled)}
                  >
                    {config.ambientMusicEnabled ? 'On' : 'Off'}
                  </button>
                  {config.ambientMusicEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        onInteractStart();
                        alienAudioEngine.shuffleAmbientGroove();
                      }}
                      className={testBtnClass()}
                    >
                      New Progression
                    </button>
                  )}
                </div>
              </div>

              {openInfoId === 'ambient' && <InfoDisclosureCard guide={CHANNEL_GUIDES.ambient} isDarkMode={isDarkMode} />}

              <div className={config.ambientMusicEnabled ? 'space-y-3 pt-1' : 'hidden'}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <StudioSlider
                    label="Music Level"
                    ariaLabel="Ambient Music Level"
                    displayValue={`${Math.round(config.ambientMusicVolume * 100)}%`}
                    value={config.ambientMusicVolume}
                    min={0}
                    max={1}
                    step={0.02}
                    isDarkMode={isDarkMode}
                    accentHex="#f59e0b"
                    sliderHandlers={sliderHandlers}
                    onChange={(v) => onUpdateConfig({ ambientMusicVolume: v })}
                  />

                  <label className="block">
                    <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Style</div>
                    <select
                      aria-label="Ambient Music Style"
                      value={config.ambientMusicStyle}
                      {...selectHandlers}
                      onChange={(e) => onUpdateConfig({ ambientMusicStyle: e.target.value as AmbientMusicStyleId })}
                      className={selectClassName}
                    >
                      {AMBIENT_STYLE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id} className={optionClass}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* 4-Stem Orchestration Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <label className="block">
                    <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Chords</div>
                    <select
                      aria-label="Ambient Chords Loop"
                      value={config.ambientPadLoop}
                      {...selectHandlers}
                      onChange={(e) => onUpdateConfig({ ambientPadLoop: e.target.value as AmbientPadLoopId })}
                      className={selectClassName}
                    >
                      <optgroup label="Acoustic Instruments" className={optGroupClass}>
                        {AMBIENT_ACOUSTIC_PAD_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id} className={optionClass}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Ambient Synths" className={optGroupClass}>
                        {AMBIENT_SYNTH_PAD_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id} className={optionClass}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                      <option value="off" className={optionClass}>
                        Off
                      </option>
                    </select>
                  </label>

                  <label className="block">
                    <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Bass</div>
                    <select
                      aria-label="Ambient Bass Loop"
                      value={config.ambientBassLoop}
                      {...selectHandlers}
                      onChange={(e) => onUpdateConfig({ ambientBassLoop: e.target.value as AmbientBassLoopId })}
                      className={selectClassName}
                    >
                      <optgroup label="Acoustic Instruments" className={optGroupClass}>
                        {AMBIENT_ACOUSTIC_BASS_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id} className={optionClass}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Ambient Synths" className={optGroupClass}>
                        {AMBIENT_SYNTH_BASS_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id} className={optionClass}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                      <option value="off" className={optionClass}>
                        Off
                      </option>
                    </select>
                  </label>

                  <label className="block">
                    <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Melody</div>
                    <select
                      aria-label="Ambient Melody Loop"
                      value={config.ambientMelodyLoop}
                      {...selectHandlers}
                      onChange={(e) => onUpdateConfig({ ambientMelodyLoop: e.target.value as AmbientMelodyLoopId })}
                      className={selectClassName}
                    >
                      <optgroup label="Acoustic Instruments" className={optGroupClass}>
                        {AMBIENT_ACOUSTIC_MELODY_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id} className={optionClass}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Ambient Synths" className={optGroupClass}>
                        {AMBIENT_SYNTH_MELODY_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id} className={optionClass}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                      <option value="off" className={optionClass}>
                        Off
                      </option>
                    </select>
                  </label>

                  <label className="block">
                    <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Space & Feel</div>
                    <select
                      aria-label="Ambient Space and Feel Loop"
                      value={config.ambientTextureLoop}
                      {...selectHandlers}
                      onChange={(e) => onUpdateConfig({ ambientTextureLoop: e.target.value as AmbientTextureLoopId })}
                      className={selectClassName}
                    >
                      {AMBIENT_TEXTURE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id} className={optionClass}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </div>

            {/* 6. Heartbeat Pulse & S1/S2 Sculptor */}
            <div className="pt-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-semibold ${surfaceTextPrimary}`}>Heartbeat Pulse</span>
                    <span
                      ref={beatDotRef}
                      title="Flashes in time with live beats"
                      className="w-2 h-2 rounded-full bg-rose-400 shrink-0 transition-transform"
                      style={{ opacity: 0.22 }}
                    />
                  </div>
                  <p className={`text-[11.5px] mt-0.5 ${surfaceTextSecondary}`}>
                    Real-time S1/S2 pulse timed to every detected beat
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={config.heartbeatTimbre === 'off'}
                    aria-pressed={config.heartbeatVolume <= 0.005}
                    onClick={() => toggleChannelMute('heartbeatVolume', config.heartbeatVolume)}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      config.heartbeatVolume <= 0.005
                        ? isDarkMode ? 'border-rose-400/50 bg-rose-500/20 text-rose-200' : 'border-rose-400 bg-rose-50 text-rose-800'
                        : isDarkMode ? 'border-white/12 text-slate-300 hover:border-white/25' : 'border-stone-200 text-stone-700 hover:border-stone-400'
                    }`}
                  >
                    {config.heartbeatVolume <= 0.005 ? 'Unmute' : 'Mute'}
                  </button>
                  <InfoToggleButton
                    channelId="heartbeat"
                    channelTitle="Heartbeat Pulse"
                    open={openInfoId === 'heartbeat'}
                    isDarkMode={isDarkMode}
                    onToggle={toggleInfo}
                  />
                  <button
                    type="button"
                    disabled={config.heartbeatTimbre === 'off'}
                    onClick={() => onAudition('heartbeat')}
                    className={testBtnClass()}
                  >
                    Test
                  </button>
                </div>
              </div>

              {openInfoId === 'heartbeat' && <InfoDisclosureCard guide={CHANNEL_GUIDES.heartbeat} isDarkMode={isDarkMode} />}

              <select
                aria-label="Heartbeat Pulse Sound"
                value={config.heartbeatTimbre}
                {...selectHandlers}
                onChange={(e) => onUpdateConfig({ heartbeatTimbre: e.target.value as AlienHeartbeatTimbre })}
                className={selectClassName}
              >
                {HEARTBEAT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className={optionClass}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <div className={config.heartbeatTimbre !== 'off' ? 'space-y-3' : 'hidden'}>
                <StudioSlider
                  label="Volume"
                  ariaLabel="Heartbeat Volume"
                  displayValue={`${Math.round(config.heartbeatVolume * 100)}%`}
                  value={config.heartbeatVolume}
                  min={0}
                  max={1}
                  step={0.02}
                  isDarkMode={isDarkMode}
                  accentHex="#f43f5e"
                  sliderHandlers={sliderHandlers}
                  onChange={(v) => onUpdateConfig({ heartbeatVolume: v })}
                />

                <button
                  type="button"
                  aria-pressed={Boolean(config.rsaPulseCoupling)}
                  onClick={() => onUpdateConfig({ rsaPulseCoupling: !config.rsaPulseCoupling })}
                  className={pillBtn(
                    Boolean(config.rsaPulseCoupling),
                    'bg-rose-400/20 border-rose-300/55 text-rose-100',
                    'bg-rose-50 border-rose-500/50 text-rose-900'
                  )}
                >
                  {config.rsaPulseCoupling ? 'RSA Breath Coupling On' : 'Couple to Breath Wave'}
                </button>

                <HeartbeatSoundEditor compact showEnableToggle={false} isDarkMode={isDarkMode} />
              </div>
            </div>
          </div>

          {/* -------- ADVANCED 2: SPACE, SHIMMER & TAPE ECHO -------- */}
          <div className={advancedSection === 'space' ? 'space-y-4' : 'hidden'}>
            <div className={`pb-4 border-b ${surfaceHairline} space-y-3`}>
              <div className="text-xs font-semibold">
                {isEmpirical ? 'Spatial Moorer Combs, Shimmer & Echo Clock' : 'Acoustic Space, Shimmer & Tape Echo'}
              </div>

              <StudioSlider
                label="Room Reverb"
                ariaLabel="Room Reverb"
                displayValue={`${Math.round(config.reverbMix * 100)}%`}
                value={config.reverbMix}
                min={0}
                max={1}
                step={0.02}
                isDarkMode={isDarkMode}
                accentHex="#06b6d4"
                sliderHandlers={sliderHandlers}
                onChange={(v) => onUpdateConfig({ reverbMix: v })}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Room Model</div>
                  <select
                    aria-label="Acoustic Room Model"
                    value={config.reverbSpace ?? 'velvet_hall'}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ reverbSpace: e.target.value as ReverbSpaceId })}
                    className={selectClassName}
                  >
                    {REVERB_SPACE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className={optionClass}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Echo Rhythm Lock</div>
                  <select
                    aria-label="Echo Rhythm Lock"
                    value={config.echoSyncMode ?? 'free'}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ echoSyncMode: e.target.value as EchoSyncMode })}
                    className={selectClassName}
                  >
                    {ECHO_SYNC_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className={optionClass}>
                        {isEmpirical ? opt.empirical : opt.intuitive}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <StudioSlider
                label={isEmpirical ? 'Pre-Delay (ms)' : 'Space Air Gap'}
                displayValue={`${Math.round(config.reverbPreDelayMs ?? 22)} ms`}
                value={config.reverbPreDelayMs ?? 22}
                min={0}
                max={120}
                step={2}
                isDarkMode={isDarkMode}
                accentHex="#06b6d4"
                sliderHandlers={sliderHandlers}
                onChange={(v) => onUpdateConfig({ reverbPreDelayMs: v })}
              />
              <StudioSlider
                label={isEmpirical ? 'Comb Decay Tail (s)' : 'Room Decay Tail'}
                displayValue={`${(config.reverbDecaySec ?? 5.6).toFixed(1)} s`}
                value={config.reverbDecaySec ?? 5.6}
                min={0.8}
                max={10.0}
                step={0.2}
                isDarkMode={isDarkMode}
                accentHex="#06b6d4"
                sliderHandlers={sliderHandlers}
                onChange={(v) => onUpdateConfig({ reverbDecaySec: v })}
              />
              <StudioSlider
                label={isEmpirical ? 'Octave Shimmer (+12 st)' : 'Upper Halo Shimmer'}
                displayValue={`${Math.round((config.shimmerSend ?? 0) * 100)}%`}
                value={config.shimmerSend ?? 0}
                min={0}
                max={1}
                step={0.02}
                isDarkMode={isDarkMode}
                accentHex="#f59e0b"
                sliderHandlers={sliderHandlers}
                onChange={(v) => onUpdateConfig({ shimmerSend: v })}
              />
              <StudioSlider
                label="Tape Echo Feedback"
                displayValue={`${Math.round((config.tapeEchoFeedback ?? 0.30) * 100)}%`}
                value={config.tapeEchoFeedback ?? 0.30}
                min={0.1}
                max={0.52}
                step={0.02}
                isDarkMode={isDarkMode}
                accentHex="#06b6d4"
                sliderHandlers={sliderHandlers}
                onChange={(v) => onUpdateConfig({ tapeEchoFeedback: v })}
              />
              <StudioSlider
                label="Tape Drift (Wow)"
                displayValue={`${Math.round((config.tapeWowDepth ?? 0.25) * 100)}%`}
                value={config.tapeWowDepth ?? 0.25}
                min={0}
                max={1}
                step={0.02}
                isDarkMode={isDarkMode}
                accentHex="#06b6d4"
                sliderHandlers={sliderHandlers}
                onChange={(v) => onUpdateConfig({ tapeWowDepth: v })}
              />
              <StudioSlider
                label="Tape Warmth Filter"
                displayValue={`${Math.round(config.tapeToneHz ?? 1180)} Hz`}
                value={config.tapeToneHz ?? 1180}
                min={600}
                max={2400}
                step={20}
                isDarkMode={isDarkMode}
                accentHex="#06b6d4"
                sliderHandlers={sliderHandlers}
                onChange={(v) => onUpdateConfig({ tapeToneHz: v })}
              />
            </div>
          </div>

          {/* -------- ADVANCED 3: MUSIC & KEY + BREATH SHAPING + TONE / BINAURAL -------- */}
          <div className={advancedSection === 'music' ? `divide-y ${isDarkMode ? 'divide-white/[0.07]' : 'divide-stone-200/90'}` : 'hidden'}>
            {/* Musical Tuning & Key */}
            <div className="pb-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold">Musical Tuning</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <InfoToggleButton
                    channelId="tuning"
                    channelTitle="Musical Tuning"
                    open={openInfoId === 'tuning'}
                    isDarkMode={isDarkMode}
                    onToggle={toggleInfo}
                  />
                  <button
                    type="button"
                    disabled={detectedVoiceHz === null}
                    onClick={() => {
                      if (detectedVoiceHz !== null) {
                        onUpdateConfig({
                          rootPitchHz: detectedVoiceHz,
                          voiceRange: detectVoiceRangePreset(detectedVoiceHz),
                          lockVoiceKey: true
                        });
                      }
                    }}
                    className={testBtnClass()}
                  >
                    {detectedVoiceHz !== null
                      ? `Match My Voice (${Math.round(detectedVoiceHz)} Hz)`
                      : 'Match My Voice (Hum in Sonic Mirror)'}
                  </button>
                  <button
                    type="button"
                    disabled={!hasAnyMusicalChannel}
                    onClick={() => onAudition('golden')}
                    className={testBtnClass()}
                  >
                    Test
                  </button>
                </div>
              </div>

              {openInfoId === 'tuning' && <InfoDisclosureCard guide={CHANNEL_GUIDES.tuning} isDarkMode={isDarkMode} />}

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Voice Pitch Presets">
                {VOICE_RANGE_PRESETS.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    aria-pressed={voicePresetId === v.id}
                    onClick={() => onUpdateConfig({ rootPitchHz: v.pitchHz, voiceRange: v.id })}
                    className={pillBtn(voicePresetId === v.id)}
                  >
                    {v.label} · {v.note}
                  </button>
                ))}
              </div>

              <StudioSlider
                label="Musical Key"
                ariaLabel="Musical Key"
                displayValue={formatPitchNoteLabel(config.rootPitchHz)}
                value={getMusicalRootIndex(config.rootPitchHz)}
                min={0}
                max={MUSICAL_ROOT_LADDER.length - 1}
                step={1}
                isDarkMode={isDarkMode}
                accentHex="#f59e0b"
                sliderHandlers={sliderHandlers}
                onChange={(idx) => {
                  const clampedIdx = Math.max(0, Math.min(MUSICAL_ROOT_LADDER.length - 1, Math.round(idx)));
                  const key = MUSICAL_ROOT_LADDER[clampedIdx];
                  onUpdateConfig({ rootPitchHz: key.pitchHz, voiceRange: key.voicePreset ?? 'custom' });
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Tuning Temperament</div>
                  <select
                    aria-label="Tuning Temperament"
                    value={config.temperament ?? 'just'}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ temperament: e.target.value as MusicalTemperamentId })}
                    className={selectClassName}
                  >
                    {TEMPERAMENT_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className={optionClass}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Reference Standard</div>
                  <select
                    aria-label="Reference Pitch Standard"
                    value={config.referencePitch ?? 'c128'}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ referencePitch: e.target.value as ReferencePitchMode })}
                    className={selectClassName}
                  >
                    {REFERENCE_PITCH_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className={optionClass}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <StudioSlider
                label="Harmonic Richness"
                ariaLabel="Harmonic Richness"
                displayValue={`${Math.round(config.goldenBloom * 100)}%`}
                value={config.goldenBloom}
                min={0}
                max={1}
                step={0.02}
                isDarkMode={isDarkMode}
                accentHex="#f59e0b"
                sliderHandlers={sliderHandlers}
                onChange={(v) => onUpdateConfig({ goldenBloom: v })}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Chord Style</div>
                  <select
                    aria-label="Chord Style"
                    value={config.goldenChord}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ goldenChord: e.target.value as GoldenChordVoicing })}
                    className={selectClassName}
                  >
                    {GOLDEN_CHORD_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className={optionClass}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Scale</div>
                  <select
                    aria-label="Musical Scale"
                    value={config.musicScale}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ musicScale: e.target.value as FractalMusicScale })}
                    className={selectClassName}
                  >
                    {MUSIC_SCALE_OPTIONS.map((s) => (
                      <option key={s.id} value={s.id} className={optionClass}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Melody Style">
                {(
                  [
                    { id: 'fractal', label: 'Evolving Melody' },
                    { id: 'minimal', label: 'Simple Chimes' }
                  ] as { id: FractalMusicStyle; label: string }[]
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    aria-pressed={config.musicStyle === st.id}
                    onClick={() => onUpdateConfig({ musicStyle: st.id })}
                    className={pillBtn(config.musicStyle === st.id)}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Breath Curve, Orbit & Session Arc */}
            <div className="py-4 space-y-3">
              <div className="text-xs font-semibold">Breath Envelope, Orbit & Session Arc</div>

              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Breath Follower">
                {(
                  [
                    { id: 'guided', label: 'Guided Pacer' },
                    { id: 'match_h10', label: isEmpirical ? 'Match H10 EDR / ACC' : 'Follow Chest Strap' }
                  ] as const
                ).map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    aria-pressed={config.breathSource === src.id}
                    onClick={() => onUpdateConfig({ breathSource: src.id })}
                    className={pillBtn(config.breathSource === src.id)}
                  >
                    {src.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Breath Curve Shape</div>
                  <select
                    aria-label="Breath Curve Shape"
                    value={config.breathAsymmetry ?? 'balanced'}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ breathAsymmetry: e.target.value as BreathAsymmetryMode })}
                    className={selectClassName}
                  >
                    <option value="balanced" className={optionClass}>Balanced Tide</option>
                    <option value="soft_exhale" className={optionClass}>Soft Lengthened Exhale</option>
                    <option value="hold_plateau" className={optionClass}>Gentle Peak Plateau</option>
                  </select>
                </label>

                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Session Arc</div>
                  <select
                    aria-label="Session Arc"
                    value={config.sessionArc ?? 'steady'}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ sessionArc: e.target.value as SessionArcMode })}
                    className={selectClassName}
                  >
                    {SESSION_ARC_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className={optionClass}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <StudioSlider
                  label="Exhale Warmth"
                  displayValue={`${Math.round((config.exhaleWarmth ?? 0.2) * 100)}%`}
                  value={config.exhaleWarmth ?? 0.2}
                  min={0}
                  max={1}
                  step={0.02}
                  isDarkMode={isDarkMode}
                  accentHex="#06b6d4"
                  sliderHandlers={sliderHandlers}
                  onChange={(v) => onUpdateConfig({ exhaleWarmth: v })}
                />
                <StudioSlider
                  label="Stereo Orbit"
                  displayValue={`${Math.round((config.breathStereoOrbit ?? 0) * 100)}%`}
                  value={config.breathStereoOrbit ?? 0}
                  min={0}
                  max={1}
                  step={0.02}
                  isDarkMode={isDarkMode}
                  accentHex="#06b6d4"
                  sliderHandlers={sliderHandlers}
                  onChange={(v) => onUpdateConfig({ breathStereoOrbit: v })}
                />
                <StudioSlider
                  label="Stillness Hush"
                  displayValue={`${Math.round((config.stillnessQuietude ?? 0.25) * 100)}%`}
                  value={config.stillnessQuietude ?? 0.25}
                  min={0}
                  max={1}
                  step={0.02}
                  isDarkMode={isDarkMode}
                  accentHex="#06b6d4"
                  sliderHandlers={sliderHandlers}
                  onChange={(v) => onUpdateConfig({ stillnessQuietude: v })}
                />
              </div>
            </div>

            {/* Tone, Spatial Field & Headphone Focus */}
            <div className="pt-4 space-y-3">
              <div className="text-xs font-semibold">
                {isEmpirical ? 'Harmonic Gravity, 3-Band EQ & Binaural Field' : 'Living Tone, Spatial Field & Headphone Focus'}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Harmonic Gravity</div>
                  <select
                    aria-label="Harmonic Gravity"
                    value={config.harmonicGravity ?? 'gentle'}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ harmonicGravity: e.target.value as HarmonicGravityMode })}
                    className={selectClassName}
                  >
                    <option value="off" className={optionClass}>Off</option>
                    <option value="gentle" className={optionClass}>Gentle Tide</option>
                    <option value="expressive" className={optionClass}>Expressive RSA</option>
                  </select>
                </label>

                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>
                    {isEmpirical ? 'Autonomic 3-Band EQ' : 'Living Tone EQ'}
                  </div>
                  <select
                    aria-label="Living Tone EQ"
                    value={config.livingToneEq ?? 'soft'}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ livingToneEq: e.target.value as LivingToneEqMode })}
                    className={selectClassName}
                  >
                    <option value="off" className={optionClass}>Flat (Off)</option>
                    <option value="soft" className={optionClass}>Soft Balance</option>
                    <option value="adaptive" className={optionClass}>Adaptive Tone</option>
                  </select>
                </label>

                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>Spatial Field</div>
                  <select
                    aria-label="Spatial Field Mode"
                    value={config.spatialVectorMode ?? 'off'}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ spatialVectorMode: e.target.value as SpatialVectorMode })}
                    className={selectClassName}
                  >
                    <option value="off" className={optionClass}>Balanced Center</option>
                    <option value="posture_balance" className={optionClass}>Posture Balance</option>
                    <option value="dyadic_converge" className={optionClass}>Two-Heart Convergence</option>
                  </select>
                </label>
              </div>

              {externalBinauralOwner && (
                <div
                  className={`rounded-xl border px-3 py-2 text-[11px] ${
                    isDarkMode
                      ? 'border-amber-300/30 bg-amber-400/10 text-amber-100'
                      : 'border-amber-500/40 bg-amber-50 text-amber-900'
                  }`}
                >
                  Yielding automatically while {externalBinauralOwner} plays to prevent beat clashes.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <label className="block">
                  <div className={`text-[11px] mb-1 ${surfaceTextSecondary}`}>
                    {isEmpirical ? 'Binaural Underlayer (-22.8 dBFS max)' : 'Headphone Focus Layer'}
                  </div>
                  <select
                    aria-label="Binaural Underlayer Mode"
                    value={config.binauralMode ?? 'off'}
                    {...selectHandlers}
                    onChange={(e) => onUpdateConfig({ binauralMode: e.target.value as BinauralUnderlayerMode })}
                    className={selectClassName}
                  >
                    {BINAURAL_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className={optionClass}>
                        {isEmpirical ? opt.empirical : opt.intuitive}
                      </option>
                    ))}
                  </select>
                </label>

                <div className={(config.binauralMode ?? 'off') !== 'off' ? 'block' : 'hidden'}>
                  <StudioSlider
                    label="Subtle Level"
                    displayValue={`${Math.round((config.binauralDepth ?? 0.35) * 100)}%`}
                    value={config.binauralDepth ?? 0.35}
                    min={0}
                    max={1}
                    step={0.02}
                    isDarkMode={isDarkMode}
                    accentHex="#06b6d4"
                    sliderHandlers={sliderHandlers}
                    onChange={(v) => onUpdateConfig({ binauralDepth: v })}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* -------- ADVANCED 4: BIOMETRIC MATRIX, PRESET I/O & WORKSPACE EXTRAS -------- */}
          <div className={advancedSection === 'routing' ? 'space-y-4' : 'hidden'}>
            <div className={`pb-4 border-b ${surfaceHairline} space-y-2.5`}>
              <div>
                <div className="text-xs font-semibold">Biometric Modulation Matrix</div>
                <p className={`text-[11.5px] ${surfaceTextSecondary}`}>
                  Route up to 3 live physiological signals to steer sound texture smoothly
                </p>
              </div>

              <div className="space-y-2.5">
                {([0, 1, 2] as const).map((idx) => {
                  const slot = modSlots[idx];
                  return (
                    <div
                      key={idx}
                      className={`rounded-xl border p-3 space-y-2 ${
                        isDarkMode ? 'border-white/10 bg-white/[0.025]' : 'border-stone-200 bg-white'
                      }`}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          aria-label={`Routing Slot ${idx + 1} Source`}
                          value={slot.source}
                          {...selectHandlers}
                          onChange={(e) => updateModSlot(idx, { source: e.target.value as ModMatrixSourceId })}
                          className={selectClassName}
                        >
                          {MOD_SOURCE_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id} className={optionClass}>
                              {isEmpirical ? opt.empirical : opt.intuitive}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label={`Routing Slot ${idx + 1} Target`}
                          value={slot.target}
                          {...selectHandlers}
                          onChange={(e) => updateModSlot(idx, { target: e.target.value as ModMatrixTargetId })}
                          className={selectClassName}
                        >
                          {MOD_TARGET_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id} className={optionClass}>
                              {isEmpirical ? opt.empirical : opt.intuitive}
                            </option>
                          ))}
                        </select>
                      </div>

                      <StudioSlider
                        label={`Slot ${idx + 1} Depth`}
                        displayValue={`${slot.depth > 0 ? '+' : ''}${Math.round(slot.depth * 100)}%`}
                        value={slot.depth}
                        min={-1}
                        max={1}
                        step={0.05}
                        isDarkMode={isDarkMode}
                        accentHex="#06b6d4"
                        sliderHandlers={sliderHandlers}
                        onChange={(v) => updateModSlot(idx, { depth: v })}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportCustom}
                disabled={customPresets.length === 0}
                className={testBtnClass()}
              >
                Export Saved (.heartmix.json)
              </button>
              <button
                type="button"
                onClick={() => fileImportRef.current?.click()}
                className={testBtnClass()}
              >
                Import .heartmix.json
              </button>
              <input
                ref={fileImportRef}
                type="file"
                accept=".json,.heartmix.json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />
              {importFeedback && <span className={`text-[11px] ${surfaceTextSecondary}`}>{importFeedback}</span>}
            </div>

            {showWorkspaceExtras && (
              <div className={`pt-4 border-t ${surfaceHairline} space-y-2.5`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className={`text-[10.5px] uppercase tracking-[0.12em] ${surfaceTextSecondary}`}>
                      Biometric Steering
                    </div>
                    <div className={`text-xs font-medium ${surfaceTextPrimary}`}>
                      Steered by: {moduleAudioFocus.getFocusLabel(globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL')}
                    </div>
                  </div>
                  {focusId !== null && (
                    <button
                      type="button"
                      onClick={() => moduleAudioFocus.setFocus(null)}
                      className={testBtnClass()}
                    >
                      Auto
                    </button>
                  )}
                </div>

                {(() => {
                  const overlayLayers = activeLayers.filter((l) => l.group !== 'SOUNDSCAPE');
                  if (overlayLayers.length === 0 && !blindLocked && duckFactor >= 0.99) return null;
                  return (
                    <div className={`pt-2 border-t ${surfaceHairline} space-y-1.5`}>
                      <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] ${surfaceTextSecondary}`}>
                        <span>Active Overlays</span>
                        {blindLocked ? (
                          <span className={isDarkMode ? 'text-amber-200' : 'text-amber-700'}>Trial Lock Active</span>
                        ) : duckFactor < 0.99 ? (
                          <span className={isDarkMode ? 'text-cyan-200' : 'text-cyan-700'}>
                            Audio Ducked ({Math.round(duckFactor * 100)}%)
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {overlayLayers.map((layer) => (
                          <span
                            key={layer.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border ${
                              isDarkMode
                                ? 'border-white/12 bg-white/[0.04] text-slate-200'
                                : 'border-stone-200 bg-white text-stone-700'
                            }`}
                          >
                            <span>{layer.label}</span>
                            <button
                              type="button"
                              onClick={() => audioArbiter.stopChannel(layer.id)}
                              aria-label={`Stop ${layer.label}`}
                              className={`font-medium hover:underline ${
                                isDarkMode ? 'text-amber-200' : 'text-amber-700'
                              }`}
                            >
                              Stop
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    aria-pressed={cueCfg.chimesEnabled}
                    onClick={() => sensoryCueEngine.updateConfig({ chimesEnabled: !cueCfg.chimesEnabled })}
                    className={pillBtn(cueCfg.chimesEnabled)}
                  >
                    Audio Cues {cueCfg.chimesEnabled ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={cueCfg.visualPulseEnabled}
                    onClick={() =>
                      sensoryCueEngine.updateConfig({ visualPulseEnabled: !cueCfg.visualPulseEnabled })
                    }
                    className={pillBtn(cueCfg.visualPulseEnabled)}
                  >
                    Peripheral Halo {cueCfg.visualPulseEnabled ? 'On' : 'Off'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Safety Footer: 2-tap Reset moved far away from Close */}
      <div
        className={`px-4 sm:px-5 py-2 border-t flex items-center justify-between gap-2 shrink-0 ${
          isDarkMode ? 'border-white/10 bg-black/20' : 'border-stone-200/80 bg-stone-100/60'
        }`}
      >
        <span className={`text-[10.5px] ${surfaceTextSecondary}`}>
          Audio settings save automatically.
        </span>
        {confirmReset ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setConfirmReset(false);
                onReset();
              }}
              className="min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border border-rose-400/60 bg-rose-500/20 text-rose-100 whitespace-nowrap"
            >
              Confirm Reset?
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className={`min-h-[32px] px-2 rounded-lg text-[11px] border ${
                isDarkMode
                  ? 'border-white/15 text-slate-300 hover:text-white'
                  : 'border-stone-300 text-stone-700 hover:text-stone-950'
              }`}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            title="Reset Sound Mixer to Velvet Muse Defaults"
            className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
              isDarkMode
                ? 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:text-stone-900'
            }`}
          >
            Reset Mix
          </button>
        )}
      </div>
    </div>
  );
};

export default AlienAudioMixerPopover;
