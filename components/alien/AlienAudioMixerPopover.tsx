/**
 * Sound Mixer Popover (Two-Tab Progressive Biofeedback Audio Studio)
 *  - Mix Tab: Searchable & categorized 58-preset browser, 4 upfront biofeedback channels,
 *    Ambient Music macro toggle/style/progression control, Room Reverb & Heartbeat Pulse quick row
 *  - Advanced Tab: 8 collapsible panels for 4-stem orchestration, Acoustic Space + Shimmer + Tape Echo,
 *    Breath Envelope + Stereo Orbit + Session Arc, Harmonic Gravity + Autonomic EQ + Spatial Field,
 *    S1/S2 Cardiac Sculptor, Binaural Underlayer, Temperament/Voice Match, Biometric Mod Matrix & JSON I/O
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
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
type AdvancedSectionId =
  | 'stems'
  | 'space'
  | 'breath_arc'
  | 'harmony_eq'
  | 'heartbeat'
  | 'binaural'
  | 'tuning'
  | 'mod_presets';

interface ChannelGuide {
  when: string;
  meaning: string;
  controls: string;
}

const CHANNEL_GUIDES: Record<MixerChannelId, ChannelGuide> = {
  ambient: {
    when: 'Follows your breath pacer continuously whenever Ambient Music is turned On — shifting chords calmly across full breath cycles.',
    meaning: 'Drifts through warm suspended mist when your rhythm scatters and opens into calm harmonic stillness as heart and breath lock.',
    controls: 'Pick a Style and tap New Progression here, or open Advanced to mix individual Chords, Bass, Melody, and Space & Feel stems.'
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
    controls: 'Pick a Sustained Instrument, Living Nature Bed, or Synth Drone. Tune key & temperament inside Advanced -> Musical Tuning.'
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
    controls: 'Pick a Voice Range chip, slide Musical Key, tap Match My Voice after vocal humming, or lock your vocal key across presets.'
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

const selectClassName =
  'w-full rounded-lg border border-slate-700/70 bg-[#060d1f] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-300/65 hover:border-slate-500/80 transition-colors cursor-pointer';

const optGroupClass = 'bg-[#060d1f] text-slate-400';
const optionClass = 'bg-[#060d1f] text-slate-100';

const InfoDisclosureCard: React.FC<{ guide: ChannelGuide }> = ({ guide }) => (
  <div className="rounded-lg border border-cyan-300/25 bg-[#060d1b] p-2.5 text-[11px] leading-relaxed text-slate-200 space-y-1.5">
    <p>
      <span className="text-cyan-200 font-medium">When it plays: </span>
      {guide.when}
    </p>
    <p>
      <span className="text-amber-200 font-medium">What it tells you: </span>
      {guide.meaning}
    </p>
    <p className="text-slate-400">
      <span className="text-slate-200 font-medium">Controls: </span>
      {guide.controls}
    </p>
  </div>
);

interface InfoToggleButtonProps {
  channelId: MixerChannelId;
  channelTitle: string;
  open: boolean;
  onToggle: (id: MixerChannelId) => void;
}

const InfoToggleButton: React.FC<InfoToggleButtonProps> = ({
  channelId,
  channelTitle,
  open,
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
    className={`w-5 h-5 inline-flex items-center justify-center rounded-full border text-[11px] font-serif italic transition-colors shrink-0 ${
      open
        ? 'bg-cyan-400/20 border-cyan-300/65 text-cyan-100'
        : 'border-slate-600/70 bg-slate-900/70 text-slate-300 hover:border-cyan-300/55 hover:text-cyan-100'
    }`}
  >
    i
  </button>
);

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
  const [presetFilter, setPresetFilter] = useState<PresetFilterId>('starting');
  const [presetSearch, setPresetSearch] = useState<string>('');
  const [customPresets, setCustomPresets] = useState<CustomMixPreset[]>(() => loadCustomMixPresets());
  const [saveMixName, setSaveMixName] = useState<string>('');
  const [showSaveRow, setShowSaveRow] = useState<boolean>(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [detectedVoiceHz, setDetectedVoiceHz] = useState<number | null>(() =>
    moduleAudioFocus.getDetectedVoicePitchHz()
  );

  const [openInfoId, setOpenInfoId] = useState<MixerChannelId | null>(null);
  const [openSections, setOpenSections] = useState<Record<AdvancedSectionId, boolean>>({
    stems: true,
    space: false,
    breath_arc: false,
    harmony_eq: false,
    heartbeat: config.heartbeatTimbre !== 'off',
    binaural: false,
    tuning: false,
    mod_presets: false
  });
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
        const k = lit ? Math.max(0.32, 1 - age / 1400) : config.ambientMusicEnabled ? 0.28 : 0.14;
        musicDotRef.current.style.opacity = k.toFixed(2);
        musicDotRef.current.style.transform = lit ? `scale(${(1 + k * 0.42).toFixed(2)})` : 'scale(1)';
        musicDotRef.current.style.boxShadow = lit ? '0 0 10px rgba(251, 191, 36, 0.85)' : 'none';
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
        turnDotRef.current.style.boxShadow = lit ? '0 0 10px rgba(103, 232, 249, 0.85)' : 'none';
      }

      if (syncChimeDotRef.current) {
        const age = nowMs - snap.lastSyncAtMs;
        const lit = snap.running && snap.lastSyncAtMs > 0 && age >= 0 && age < 2200;
        const k = lit ? Math.max(0.24, 1 - age / 2200) : 0.22;
        syncChimeDotRef.current.style.opacity = k.toFixed(2);
        syncChimeDotRef.current.style.transform = lit ? `scale(${(1 + k * 0.45).toFixed(2)})` : 'scale(1)';
        syncChimeDotRef.current.style.boxShadow = lit ? '0 0 10px rgba(251, 191, 36, 0.9)' : 'none';
      }

      if (beatDotRef.current) {
        const age = nowMs - snap.lastHeartbeatAtMs;
        const lit = snap.running && snap.lastHeartbeatAtMs > 0 && age >= 0 && age < 350;
        const k = lit ? Math.max(0.25, 1 - age / 350) : 0.2;
        beatDotRef.current.style.opacity = k.toFixed(2);
        beatDotRef.current.style.transform = lit ? `scale(${(1 + k * 0.5).toFixed(2)})` : 'scale(1)';
        beatDotRef.current.style.boxShadow = lit ? '0 0 9px rgba(253, 164, 175, 0.85)' : 'none';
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

  const toggleSection = (sec: AdvancedSectionId) => {
    onInteractStart();
    setOpenSections((prev) => ({ ...prev, [sec]: !prev[sec] }));
  };

  const jumpToAdvanced = (sec: AdvancedSectionId) => {
    onInteractStart();
    setActiveTab('advanced');
    setOpenSections((prev) => ({ ...prev, [sec]: true }));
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

  const visiblePresets: readonly SoundMixPreset[] = useMemo(() => {
    const q = presetSearch.trim().toLowerCase();
    if (q) {
      return ALL_SOUND_MIX_PRESETS.filter((p) => {
        const hay = `${p.label} ${p.subtitle} ${p.category} ${p.tags.join(' ')}`.toLowerCase();
        return hay.includes(q);
      });
    }
    if (presetFilter === 'starting') {
      return ALL_SOUND_MIX_PRESETS.filter((p) => p.isCoreQuickMix);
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
    next[index] = { ...next[index], ...patch };
    onUpdateConfig({ modMatrix: next });
  };

  const breathNote =
    config.noiseModel === 'off'
      ? 'Muted — breath audio is turned off'
      : NATURE_BREATH_META.find((p) => p.id === config.noiseModel)?.vibe ??
        'Rises as you inhale and softens as you exhale';

  const droneNote =
    config.droneTimbre === 'off'
      ? 'Muted — background sync sound is turned off'
      : LIVING_DRONE_META.find((d) => d.id === config.droneTimbre)?.vibe ??
        DRONE_ACOUSTIC_OPTIONS.find((d) => d.id === config.droneTimbre)?.vibe ??
        DRONE_SYNTH_OPTIONS.find((d) => d.id === config.droneTimbre)?.vibe ??
        'Swells louder as your heart and breath fall into rhythm';

  const syncNote =
    config.syncTimbre === 'off'
      ? 'Muted — no chime plays on heart-breath lock'
      : WILDLIFE_SYNC_META.find((s) => s.id === config.syncTimbre)?.vibe ??
        'Plays when your heart rate locks into rhythm with your breathing';

  const isWildlifeTurnaround = WILDLIFE_TURNAROUND_META.some((t) => t.id === config.turnaroundTimbre);
  const turnaroundNote =
    config.turnaroundTimbre === 'off'
      ? 'Muted — no marker plays at breath turns'
      : isWildlifeTurnaround
        ? 'Wildlife calls play calmly once per breath cycle on exhale turn'
        : 'Plays softly at both inhale peaks and exhale bottoms';

  const activeHeartbeatLabel =
    HEARTBEAT_OPTIONS.find((h) => h.id === config.heartbeatTimbre)?.label ?? 'Off';

  const voicePresetId = detectVoiceRangePreset(config.rootPitchHz);
  const voiceSummary =
    VOICE_RANGE_PRESETS.find((v) => v.id === voicePresetId)?.label ?? 'Custom';
  const noteSummary = formatPitchNoteLabel(config.rootPitchHz).split(' ')[0];
  const chordSummary =
    GOLDEN_CHORD_OPTIONS.find((c) => c.id === config.goldenChord)?.label ?? 'Warm 6/9';
  const liveSnap = alienAudioEngine.getActivitySnapshot();
  const initialMoodLabel = !config.ambientMusicEnabled
    ? 'Off'
    : liveSnap.ambientMood === 'suspended_mist'
      ? 'Suspended Mist'
      : liveSnap.ambientMood === 'settling'
        ? 'Settling'
        : 'Open Stillness';
  const initialChordLabel = config.ambientMusicEnabled
    ? liveSnap.ambientChordName || 'I maj9'
    : '';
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

  return (
    <div
      className={`w-[min(29.5rem,calc(100vw-1.25rem))] max-h-[min(calc(100dvh-7.5rem),44rem)] flex flex-col rounded-2xl border ${
        isDarkMode
          ? 'bg-[#040814]/[0.97] border-amber-300/25 shadow-[0_0_48px_rgba(0,0,0,0.92)] text-slate-100'
          : 'sound-mixer-day bg-white/[0.98] border-slate-300 shadow-[0_12px_40px_rgba(15,23,42,0.18)] text-slate-900'
      }`}
      role="dialog"
      aria-label="Sound Mixer"
    >
      {/* Fixed Header: Title, Audio Controls, Master Volume, Mix | Advanced Switcher */}
      <div className="px-4 pt-2.5 pb-2 border-b border-slate-700/45 shrink-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[9px] uppercase tracking-[0.2em] text-cyan-300/85 font-light">
              Audio Biofeedback
            </div>
            <div className="text-xs font-light tracking-wide text-amber-100">
              Sound Mixer
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleActive}
              aria-pressed={active}
              className={`px-2.5 py-1 rounded-full text-[9px] uppercase tracking-[0.15em] border transition-colors whitespace-nowrap ${
                active
                  ? 'bg-amber-400/20 border-amber-300/60 text-amber-100'
                  : 'border-slate-600/50 bg-slate-900/70 text-slate-300 hover:border-amber-300/45 hover:text-amber-100'
              }`}
            >
              {active ? 'Audio On' : 'Audio Off'}
            </button>
            <button
              type="button"
              onClick={onReset}
              className="px-2.5 py-1 rounded-full text-[9px] uppercase tracking-[0.14em] border border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-100 transition-colors whitespace-nowrap"
              title="Reset Sound Mixer to Velvet Muse Defaults"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded-full text-[9px] uppercase tracking-[0.14em] border border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-100 transition-colors whitespace-nowrap"
              aria-label="Close Sound Mixer"
            >
              Close
            </button>
          </div>
        </div>

        <label className="block">
          <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
            <span>Master Volume</span>
            <span className="font-mono text-amber-200/90 tabular-nums">
              {Math.round(config.masterVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.05}
            max={1}
            step={0.01}
            value={config.masterVolume}
            {...sliderHandlers}
            onChange={(e) => onUpdateConfig({ masterVolume: parseFloat(e.target.value) })}
            aria-label="Master Volume"
            className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
          />
        </label>

        {/* Primary 2-Tab Switcher (Single non-wrapping tablist) */}
        <div
          role="tablist"
          aria-label="Sound Mixer Views"
          className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-slate-700/60 bg-slate-900/80"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'mix'}
            onClick={() => setActiveTab('mix')}
            className={`px-3 py-1 rounded-lg text-[10px] uppercase tracking-[0.14em] font-medium transition-colors whitespace-nowrap ${
              activeTab === 'mix'
                ? 'bg-cyan-400/20 border border-cyan-300/60 text-cyan-100'
                : 'text-slate-300 border border-transparent hover:text-amber-100'
            }`}
          >
            Mix
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'advanced'}
            onClick={() => setActiveTab('advanced')}
            className={`px-3 py-1 rounded-lg text-[10px] uppercase tracking-[0.14em] font-medium transition-colors whitespace-nowrap ${
              activeTab === 'advanced'
                ? 'bg-amber-400/20 border border-amber-300/60 text-amber-100'
                : 'text-slate-300 border border-transparent hover:text-cyan-100'
            }`}
          >
            Advanced
          </button>
        </div>
      </div>

      {/* Single Scroll Body Hosting Both Tab Panels (CSS visibility swap keeps meters & selects wired) */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2.5 space-y-2.5">
        {/* ======================== TAB 1: MIX ======================== */}
        <div role="tabpanel" aria-label="Mix Controls" className={activeTab === 'mix' ? 'space-y-2.5' : 'hidden'}>
          {/* Searchable 58-Preset Browser */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] uppercase tracking-[0.16em] text-slate-300 font-medium">
                  Sound Mixes
                </span>
                {activePreset && (
                  <span className="px-2 py-0.5 rounded-full text-[9px] border border-cyan-300/40 bg-cyan-400/10 text-cyan-100 whitespace-nowrap">
                    {activePreset.label}
                    {activeMatchState === 'edited' ? ' · Edited' : ''}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {activePreset && activeMatchState === 'edited' && (
                  <button
                    type="button"
                    onClick={() => onUpdateConfig(applyPresetToConfig(config, activePreset))}
                    className="px-2 py-0.5 rounded-full text-[9px] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors whitespace-nowrap"
                  >
                    Revert
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSaveRow((s) => !s)}
                  className="px-2 py-0.5 rounded-full text-[9px] border border-cyan-300/40 text-cyan-200 hover:bg-cyan-400/15 transition-colors whitespace-nowrap"
                >
                  {showSaveRow ? 'Cancel' : 'Save Mix'}
                </button>
                <button
                  type="button"
                  aria-pressed={Boolean(config.lockVoiceKey)}
                  onClick={() => onUpdateConfig({ lockVoiceKey: !config.lockVoiceKey })}
                  title="Keep your chosen Musical Key when browsing presets"
                  className={`px-2 py-0.5 rounded-full text-[9px] border transition-colors whitespace-nowrap ${
                    config.lockVoiceKey
                      ? 'bg-amber-400/20 border-amber-300/60 text-amber-100'
                      : 'border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-amber-300/45'
                  }`}
                >
                  {config.lockVoiceKey ? 'Key Locked' : 'Lock Key'}
                </button>
              </div>
            </div>

            {showSaveRow && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <input
                  type="text"
                  value={saveMixName}
                  onChange={(e) => setSaveMixName(e.target.value)}
                  placeholder="Name this custom mix..."
                  aria-label="Custom mix name"
                  className="flex-1 min-w-[10rem] rounded-lg border border-slate-700/70 bg-[#060d1f] px-2.5 py-1 text-xs text-slate-100 focus:outline-none focus:border-cyan-300/65"
                />
                <button
                  type="button"
                  onClick={handleSaveCurrentMix}
                  className="px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-[0.1em] bg-cyan-400/20 border border-cyan-300/60 text-cyan-100 whitespace-nowrap"
                >
                  Save
                </button>
              </div>
            )}

            <input
              type="search"
              value={presetSearch}
              onChange={(e) => setPresetSearch(e.target.value)}
              placeholder={`Search all ${ALL_SOUND_MIX_PRESETS.length} mixes (e.g., harp, ocean, chapel, marimba)...`}
              aria-label="Search all sound mixes"
              className="w-full rounded-lg border border-slate-700/70 bg-[#060d1f] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-300/65"
            />

            {/* Wrapped category filter chips (role="group" prevents clipped tablist failures) */}
            <div className="flex flex-wrap gap-1" role="group" aria-label="Preset Categories">
              {(
                [
                  { id: 'starting', label: 'Starting Mixes (8)' },
                  { id: 'suggested', label: 'For This View' },
                  { id: 'saved', label: `Saved (${customPresets.length})` },
                  ...SOUND_MIX_CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
                  { id: 'all', label: `All ${ALL_SOUND_MIX_PRESETS.length}` }
                ] as { id: PresetFilterId; label: string }[]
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
                    className={`px-2 py-0.5 rounded-full text-[9px] border transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-cyan-400/20 border-cyan-300/65 text-cyan-100'
                        : 'border-slate-700/60 bg-slate-900/65 text-slate-300 hover:border-amber-300/45'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {presetFilter === 'saved' && !presetSearch.trim() ? (
              <div className="space-y-1.5 pt-0.5">
                {customPresets.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    No saved custom mixes yet. Tap Save Mix above to store your current patch.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {customPresets.map((cp) => (
                      <div
                        key={cp.id}
                        className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-700/65 bg-slate-900/65 px-2.5 py-1.5"
                      >
                        <button
                          type="button"
                          onClick={() => onUpdateConfig({ ...cp.config, activePresetId: cp.id })}
                          className="text-left text-[11px] text-slate-100 hover:text-cyan-200 flex-1"
                        >
                          {cp.label}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomPresets(deleteCustomMixPreset(cp.id))}
                          aria-label={`Delete ${cp.label}`}
                          className="text-[9px] uppercase tracking-[0.08em] text-rose-200 hover:underline px-1"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : presetFilter === 'starting' && !presetSearch.trim() ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="group" aria-label="Starting Mixes">
                {QUICK_MIX_PRESETS.map((preset) => {
                  const matched = isPresetMatched(config, preset);
                  const full = SOUND_MIX_PRESET_MAP[preset.id];
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={matched}
                      onClick={() =>
                        onUpdateConfig(
                          full ? applyPresetToConfig(config, full) : { ...preset.patch, activePresetId: preset.id }
                        )
                      }
                      className={`px-2 py-1 rounded-full text-[10px] border transition-colors whitespace-nowrap text-center ${
                        matched
                          ? 'bg-cyan-400/20 border-cyan-300/65 text-cyan-100'
                          : 'border-slate-700/65 bg-slate-900/65 text-slate-300 hover:border-amber-300/45 hover:text-amber-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            ) : visiblePresets.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                No mixes matched "{presetSearch}". Try clearing the search or picking a category above.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {visiblePresets.map((preset) => {
                  const state = getPresetMatchState(config, preset);
                  const isExact = state === 'exact';
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={isExact}
                      onClick={() => onUpdateConfig(applyPresetToConfig(config, preset))}
                      className={`text-left rounded-xl border px-2.5 py-1.5 transition-colors space-y-0.5 ${
                        isExact
                          ? 'bg-cyan-400/20 border-cyan-300/65 text-cyan-100'
                          : 'border-slate-700/65 bg-slate-900/65 text-slate-200 hover:border-amber-300/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[11px] font-medium">{preset.label}</span>
                        <span className="text-[9px] uppercase tracking-[0.08em] text-slate-400 shrink-0">
                          {preset.category}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 leading-snug">{preset.subtitle}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* 1. Breath Sound */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] uppercase tracking-[0.14em] text-cyan-200 font-medium">
                    Breath Sound
                  </span>
                  <div
                    className="w-12 h-1.5 rounded-full bg-slate-800/90 overflow-hidden shrink-0"
                    title="Live breath tide level"
                  >
                    <div
                      ref={breathBarRef}
                      className="h-full w-full rounded-full bg-cyan-300 origin-left transition-none"
                      style={{ transform: 'scaleX(0.1)' }}
                    />
                  </div>
                  {loadingState?.breath && (
                    <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-cyan-400/15 border border-cyan-300/40 text-cyan-100">
                      Loading...
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{breathNote}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <InfoToggleButton
                  channelId="breath"
                  channelTitle="Breath Sound"
                  open={openInfoId === 'breath'}
                  onToggle={toggleInfo}
                />
                <button
                  type="button"
                  disabled={config.noiseModel === 'off'}
                  onClick={() => onAudition('breath')}
                  title={
                    config.noiseModel === 'off'
                      ? 'Select a Breath Sound tone to preview'
                      : 'Preview Breath Sound'
                  }
                  className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-cyan-300/45 text-cyan-200 hover:bg-cyan-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  Test
                </button>
              </div>
            </div>

            {openInfoId === 'breath' && <InfoDisclosureCard guide={CHANNEL_GUIDES.breath} />}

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

            <div className={config.noiseModel !== 'off' ? 'grid grid-cols-1 sm:grid-cols-3 gap-2.5' : 'hidden'}>
              <label className="block">
                <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                  <span>Level</span>
                  <span className="font-mono text-cyan-200 tabular-nums">
                    {Math.round(config.breathVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={config.breathVolume}
                  {...sliderHandlers}
                  onChange={(e) => onUpdateConfig({ breathVolume: parseFloat(e.target.value) })}
                  aria-label="Breath Sound Level"
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                />
              </label>

              <label className="block">
                <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                  <span>Tone</span>
                  <span className="font-mono text-cyan-200 tabular-nums">
                    {Math.round(config.breathBrightness * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={config.breathBrightness}
                  {...sliderHandlers}
                  onChange={(e) => onUpdateConfig({ breathBrightness: parseFloat(e.target.value) })}
                  aria-label="Breath Sound Tone"
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                />
              </label>

              <label className="block">
                <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                  <span>Swell</span>
                  <span className="font-mono text-cyan-200 tabular-nums">
                    {Math.round(config.breathDepth * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.02}
                  value={config.breathDepth}
                  {...sliderHandlers}
                  onChange={(e) => onUpdateConfig({ breathDepth: parseFloat(e.target.value) })}
                  aria-label="Breath Sound Swell"
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                />
              </label>
            </div>
          </section>

          {/* 2. Breath Turnarounds */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] uppercase tracking-[0.14em] text-cyan-200 font-medium">
                    Breath Turnarounds
                  </span>
                  <span
                    ref={turnDotRef}
                    title="Lights briefly at each breath peak and exhale bottom"
                    className="w-2.5 h-2.5 rounded-full bg-cyan-300 shrink-0 transition-transform"
                    style={{ opacity: 0.22 }}
                  />
                  {loadingState?.turnaround && (
                    <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-cyan-400/15 border border-cyan-300/40 text-cyan-100">
                      Loading...
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{turnaroundNote}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <InfoToggleButton
                  channelId="turnaround"
                  channelTitle="Breath Turnarounds"
                  open={openInfoId === 'turnaround'}
                  onToggle={toggleInfo}
                />
                <button
                  type="button"
                  disabled={config.turnaroundTimbre === 'off'}
                  onClick={() => onAudition('turnaround')}
                  className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-cyan-300/45 text-cyan-200 hover:bg-cyan-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  Test
                </button>
              </div>
            </div>

            {openInfoId === 'turnaround' && <InfoDisclosureCard guide={CHANNEL_GUIDES.turnaround} />}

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

            <label className={config.turnaroundTimbre !== 'off' ? 'block' : 'hidden'}>
              <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                <span>Volume</span>
                <span className="font-mono text-cyan-200 tabular-nums">
                  {Math.round(config.turnaroundVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={config.turnaroundVolume}
                {...sliderHandlers}
                onChange={(e) => onUpdateConfig({ turnaroundVolume: parseFloat(e.target.value) })}
                aria-label="Breath Turnarounds Volume"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
              />
            </label>
          </section>

          {/* 3. Sync Background */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                    Sync Background
                  </span>
                  <div
                    className="w-12 h-1.5 rounded-full bg-slate-800/90 overflow-hidden shrink-0"
                    title="Sync background level tracks coherence"
                  >
                    <div
                      ref={syncBgBarRef}
                      className="h-full w-full rounded-full bg-amber-300 origin-left transition-none"
                      style={{ transform: 'scaleX(0.08)' }}
                    />
                  </div>
                  {loadingState?.drone && (
                    <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-amber-400/15 border border-amber-300/40 text-amber-100">
                      Loading...
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{droneNote}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <InfoToggleButton
                  channelId="drone"
                  channelTitle="Sync Background"
                  open={openInfoId === 'drone'}
                  onToggle={toggleInfo}
                />
                <button
                  type="button"
                  disabled={config.droneTimbre === 'off'}
                  onClick={() => onAudition('drone')}
                  className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  Test
                </button>
              </div>
            </div>

            {openInfoId === 'drone' && <InfoDisclosureCard guide={CHANNEL_GUIDES.drone} />}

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

            <div className={config.droneTimbre !== 'off' ? 'space-y-2' : 'hidden'}>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Sync Background Mode">
                {(
                  [
                    { id: 'coherence_swell', label: 'Swells on Sync' },
                    { id: 'steady', label: 'Always On' }
                  ] as { id: AlienDroneBehavior; label: string }[]
                ).map((mode) => {
                  const sel = config.droneBehavior === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      aria-pressed={sel}
                      onClick={() => onUpdateConfig({ droneBehavior: mode.id })}
                      className={`px-2.5 py-0.5 rounded-full text-[9px] uppercase tracking-[0.08em] border transition-colors whitespace-nowrap ${
                        sel
                          ? 'bg-amber-400/20 border-amber-300/65 text-amber-100'
                          : 'border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-amber-300/45'
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>

              <label className="block">
                <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                  <span>Volume</span>
                  <span className="font-mono text-amber-200 tabular-nums">
                    {Math.round(config.droneVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={config.droneVolume}
                  {...sliderHandlers}
                  onChange={(e) => onUpdateConfig({ droneVolume: parseFloat(e.target.value) })}
                  aria-label="Sync Background Volume"
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
                />
              </label>
            </div>
          </section>

          {/* 4. Sync Chime */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                    Sync Chime
                  </span>
                  <span
                    ref={syncChimeDotRef}
                    title="Lights when heart-breath lock chime fires"
                    className="w-2.5 h-2.5 rounded-full bg-amber-300 shrink-0 transition-transform"
                    style={{ opacity: 0.22 }}
                  />
                  {loadingState?.sync && (
                    <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-amber-400/15 border border-amber-300/40 text-amber-100">
                      Loading...
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{syncNote}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <InfoToggleButton
                  channelId="sync"
                  channelTitle="Sync Chime"
                  open={openInfoId === 'sync'}
                  onToggle={toggleInfo}
                />
                <button
                  type="button"
                  disabled={config.syncTimbre === 'off'}
                  onClick={() => onAudition('sync')}
                  className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  Test
                </button>
              </div>
            </div>

            {openInfoId === 'sync' && <InfoDisclosureCard guide={CHANNEL_GUIDES.sync} />}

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

            <label className={config.syncTimbre !== 'off' ? 'block' : 'hidden'}>
              <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                <span>Volume</span>
                <span className="font-mono text-amber-200 tabular-nums">
                  {Math.round(config.syncVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={config.syncVolume}
                {...sliderHandlers}
                onChange={(e) => onUpdateConfig({ syncVolume: parseFloat(e.target.value) })}
                aria-label="Sync Chime Volume"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
              />
            </label>
          </section>

          {/* 5. Ambient Music Macro Card */}
          <section className="rounded-xl border border-amber-300/30 bg-slate-950/70 p-2.5 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                    Ambient Music
                  </span>
                  <span
                    ref={musicDotRef}
                    title="Pulses softly on each procedural loop phrase"
                    className="w-2.5 h-2.5 rounded-full bg-amber-300 shrink-0 transition-transform"
                    style={{ opacity: config.ambientMusicEnabled ? 0.28 : 0.14 }}
                  />
                  <span
                    ref={musicMoodRef}
                    className="px-2 py-0.5 rounded-full text-[9px] border border-amber-300/30 bg-amber-400/10 text-amber-100 whitespace-nowrap"
                  >
                    {initialMoodLabel}
                  </span>
                  <span
                    ref={musicChordRef}
                    className="font-mono text-[10px] text-cyan-200/90 whitespace-nowrap"
                  >
                    {initialChordLabel}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                  {config.ambientMusicEnabled
                    ? 'Breath-paced acoustic & synth layers — suspended mist opens into open stillness in sync'
                    : 'Off — pure breath or nature soundscape mix active'}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                <InfoToggleButton
                  channelId="ambient"
                  channelTitle="Ambient Music"
                  open={openInfoId === 'ambient'}
                  onToggle={toggleInfo}
                />
                <button
                  type="button"
                  onClick={() => onAudition('ambient')}
                  className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors whitespace-nowrap"
                >
                  Test
                </button>
                <button
                  type="button"
                  aria-pressed={config.ambientMusicEnabled}
                  onClick={() => onUpdateConfig({ ambientMusicEnabled: !config.ambientMusicEnabled })}
                  className={`px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border transition-colors whitespace-nowrap ${
                    config.ambientMusicEnabled
                      ? 'bg-amber-400/20 border-amber-300/60 text-amber-100'
                      : 'border-slate-600/55 bg-slate-900/70 text-slate-300 hover:border-amber-300/45 hover:text-amber-100'
                  }`}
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
                    className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.12em] border border-cyan-300/45 text-cyan-200 hover:bg-cyan-400/15 transition-colors whitespace-nowrap"
                  >
                    New Progression
                  </button>
                )}
              </div>
            </div>

            {openInfoId === 'ambient' && <InfoDisclosureCard guide={CHANNEL_GUIDES.ambient} />}

            <div className={config.ambientMusicEnabled ? 'space-y-2 pt-1 border-t border-slate-800/80' : 'hidden'}>
              <label className="block">
                <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                  <span>Music Level</span>
                  <span className="font-mono text-amber-200 tabular-nums">
                    {Math.round(config.ambientMusicVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={config.ambientMusicVolume}
                  {...sliderHandlers}
                  onChange={(e) => onUpdateConfig({ ambientMusicVolume: parseFloat(e.target.value) })}
                  aria-label="Ambient Music Level"
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
                />
              </label>

              <div className="flex flex-wrap items-end gap-2">
                <label className="block flex-1 min-w-[11rem]">
                  <div className="text-[10px] text-slate-300 mb-0.5">Style</div>
                  <select
                    aria-label="Ambient Music Style"
                    value={config.ambientMusicStyle}
                    {...selectHandlers}
                    onChange={(e) =>
                      onUpdateConfig({ ambientMusicStyle: e.target.value as AmbientMusicStyleId })
                    }
                    className={selectClassName}
                  >
                    {AMBIENT_STYLE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className={optionClass}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  type="button"
                  onClick={() => jumpToAdvanced('stems')}
                  className="px-2.5 py-1.5 rounded-lg text-[10px] border border-cyan-300/40 text-cyan-200 hover:bg-cyan-400/15 transition-colors whitespace-nowrap"
                >
                  Edit 4 Stems in Advanced
                </button>
              </div>
            </div>
          </section>

          {/* 6. Compact Room Reverb + Heartbeat Quick Row */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/60 p-2.5 space-y-2">
            <label className="block">
              <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                <span>Room Reverb</span>
                <span className="font-mono text-cyan-200/90 tabular-nums">
                  {Math.round(config.reverbMix * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={config.reverbMix}
                {...sliderHandlers}
                onChange={(e) => onUpdateConfig({ reverbMix: parseFloat(e.target.value) })}
                aria-label="Room Reverb"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-800/75">
              <div className="flex items-center gap-2">
                <span className="text-[10px] uppercase tracking-[0.12em] text-rose-200 font-medium">
                  Heartbeat Pulse
                </span>
                <span className="text-[10px] text-slate-400">{activeHeartbeatLabel}</span>
              </div>
              <button
                type="button"
                onClick={() => jumpToAdvanced('heartbeat')}
                className="px-2.5 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] border border-slate-700/65 text-slate-300 hover:border-amber-300/45 hover:text-amber-100 whitespace-nowrap"
              >
                Tune in Advanced
              </button>
            </div>
          </section>
        </div>

        {/* ======================== TAB 2: ADVANCED ======================== */}
        <div
          role="tabpanel"
          aria-label="Advanced Audio Controls"
          className={activeTab === 'advanced' ? 'space-y-2.5' : 'hidden'}
        >
          {/* A1. Ambient 4-Stem Designer */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <button
              type="button"
              aria-expanded={openSections.stems}
              onClick={() => toggleSection('stems')}
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <div>
                <div className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                  Ambient 4-Stem Designer
                </div>
                <div className="text-[10px] text-slate-400">
                  Mix Acoustic CC0 Instruments and Synth Stems
                </div>
              </div>
              <span className="text-[10px] text-cyan-200 uppercase tracking-[0.1em]">
                {openSections.stems ? 'Hide' : 'Edit'}
              </span>
            </button>

            <div className={openSections.stems ? 'grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-800/70' : 'hidden'}>
              <label className="block">
                <div className="text-[10px] text-slate-300 mb-0.5">Chords</div>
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
                <div className="text-[10px] text-slate-300 mb-0.5">Bass</div>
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
                <div className="text-[10px] text-slate-300 mb-0.5">Melody</div>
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
                <div className="text-[10px] text-slate-300 mb-0.5">Space & Feel</div>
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
          </section>

          {/* A2. Acoustic Space, Shimmer & Pulse-Sync Echo */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <button
              type="button"
              aria-expanded={openSections.space}
              onClick={() => toggleSection('space')}
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <div>
                <div className="text-[11px] uppercase tracking-[0.14em] text-cyan-200 font-medium">
                  {isEmpirical ? 'Spatial FDN, Shimmer & Echo Clock' : 'Acoustic Space, Shimmer & Tape Echo'}
                </div>
                <div className="text-[10px] text-slate-400">
                  Hall Model, Decay Tail, Octave Shimmer & Pulse-Synced Echo
                </div>
              </div>
              <span className="text-[10px] text-cyan-200 uppercase tracking-[0.1em]">
                {openSections.space ? 'Hide' : 'Edit'}
              </span>
            </button>

            <div className={openSections.space ? 'space-y-2 pt-1 border-t border-slate-800/70' : 'hidden'}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block">
                  <div className="text-[10px] text-slate-300 mb-0.5">Room Model</div>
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
                  <div className="text-[10px] text-slate-300 mb-0.5">Echo Rhythm Lock</div>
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block">
                  <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                    <span>{isEmpirical ? 'Pre-Delay (ms)' : 'Space Air Gap'}</span>
                    <span className="font-mono text-cyan-200 tabular-nums">
                      {Math.round(config.reverbPreDelayMs ?? 22)} ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={120}
                    step={2}
                    value={config.reverbPreDelayMs ?? 22}
                    {...sliderHandlers}
                    onChange={(e) => onUpdateConfig({ reverbPreDelayMs: parseFloat(e.target.value) })}
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                  />
                </label>

                <label className="block">
                  <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                    <span>{isEmpirical ? 'FDN RT60 (s)' : 'Room Decay Tail'}</span>
                    <span className="font-mono text-cyan-200 tabular-nums">
                      {(config.reverbDecaySec ?? 5.6).toFixed(1)} s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.8}
                    max={10.0}
                    step={0.2}
                    value={config.reverbDecaySec ?? 5.6}
                    {...sliderHandlers}
                    onChange={(e) => onUpdateConfig({ reverbDecaySec: parseFloat(e.target.value) })}
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                  />
                </label>

                <label className="block">
                  <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                    <span>{isEmpirical ? 'Octave Shimmer (+12 st)' : 'Upper Halo Shimmer'}</span>
                    <span className="font-mono text-amber-200 tabular-nums">
                      {Math.round((config.shimmerSend ?? 0) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={config.shimmerSend ?? 0}
                    {...sliderHandlers}
                    onChange={(e) => onUpdateConfig({ shimmerSend: parseFloat(e.target.value) })}
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
                  />
                </label>

                <label className="block">
                  <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                    <span>Tape Echo Feedback</span>
                    <span className="font-mono text-cyan-200 tabular-nums">
                      {Math.round((config.tapeEchoFeedback ?? 0.30) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={0.58}
                    step={0.02}
                    value={config.tapeEchoFeedback ?? 0.30}
                    {...sliderHandlers}
                    onChange={(e) => onUpdateConfig({ tapeEchoFeedback: parseFloat(e.target.value) })}
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                  />
                </label>

                <label className="block">
                  <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                    <span>Tape Drift (Wow)</span>
                    <span className="font-mono text-cyan-200 tabular-nums">
                      {Math.round((config.tapeWowDepth ?? 0.25) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={config.tapeWowDepth ?? 0.25}
                    {...sliderHandlers}
                    onChange={(e) => onUpdateConfig({ tapeWowDepth: parseFloat(e.target.value) })}
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                  />
                </label>

                <label className="block">
                  <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                    <span>Tape Warmth Filter</span>
                    <span className="font-mono text-cyan-200 tabular-nums">
                      {Math.round(config.tapeToneHz ?? 1180)} Hz
                    </span>
                  </div>
                  <input
                    type="range"
                    min={600}
                    max={2400}
                    step={20}
                    value={config.tapeToneHz ?? 1180}
                    {...sliderHandlers}
                    onChange={(e) => onUpdateConfig({ tapeToneHz: parseFloat(e.target.value) })}
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* A3. Breath Envelope, Stereo Orbit & Session Arc */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <button
              type="button"
              aria-expanded={openSections.breath_arc}
              onClick={() => toggleSection('breath_arc')}
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <div>
                <div className="text-[11px] uppercase tracking-[0.14em] text-cyan-200 font-medium">
                  Breath Envelope, Orbit & Session Arc
                </div>
                <div className="text-[10px] text-slate-400">
                  Chest-Strap Tracking, Exhale Curve, Stereo Drift & Sleep Fade
                </div>
              </div>
              <span className="text-[10px] text-cyan-200 uppercase tracking-[0.1em]">
                {openSections.breath_arc ? 'Hide' : 'Edit'}
              </span>
            </button>

            <div className={openSections.breath_arc ? 'space-y-2 pt-1 border-t border-slate-800/70' : 'hidden'}>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Breath Follower">
                {(
                  [
                    { id: 'guided', label: 'Guided Pacer' },
                    { id: 'match_h10', label: isEmpirical ? 'Match H10 EDR / ACC' : 'Follow Chest Strap' }
                  ] as const
                ).map((src) => {
                  const sel = config.breathSource === src.id;
                  return (
                    <button
                      key={src.id}
                      type="button"
                      aria-pressed={sel}
                      onClick={() => onUpdateConfig({ breathSource: src.id })}
                      className={`px-2.5 py-1 rounded-full text-[10px] border transition-colors whitespace-nowrap ${
                        sel
                          ? 'bg-cyan-400/20 border-cyan-300/65 text-cyan-100'
                          : 'border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-cyan-300/45'
                      }`}
                    >
                      {src.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block">
                  <div className="text-[10px] text-slate-300 mb-0.5">Breath Curve Shape</div>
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
                  <div className="text-[10px] text-slate-300 mb-0.5">Session Arc</div>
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="block">
                  <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                    <span>Exhale Warmth</span>
                    <span className="font-mono text-cyan-200 tabular-nums">
                      {Math.round((config.exhaleWarmth ?? 0.2) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={config.exhaleWarmth ?? 0.2}
                    {...sliderHandlers}
                    onChange={(e) => onUpdateConfig({ exhaleWarmth: parseFloat(e.target.value) })}
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                  />
                </label>

                <label className="block">
                  <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                    <span>Stereo Orbit</span>
                    <span className="font-mono text-cyan-200 tabular-nums">
                      {Math.round((config.breathStereoOrbit ?? 0) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={config.breathStereoOrbit ?? 0}
                    {...sliderHandlers}
                    onChange={(e) => onUpdateConfig({ breathStereoOrbit: parseFloat(e.target.value) })}
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                  />
                </label>

                <label className="block">
                  <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                    <span>Stillness Hush</span>
                    <span className="font-mono text-cyan-200 tabular-nums">
                      {Math.round((config.stillnessQuietude ?? 0.25) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={config.stillnessQuietude ?? 0.25}
                    {...sliderHandlers}
                    onChange={(e) => onUpdateConfig({ stillnessQuietude: parseFloat(e.target.value) })}
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* A4. Harmonic Gravity, Living Tone EQ & Spatial Field */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <button
              type="button"
              aria-expanded={openSections.harmony_eq}
              onClick={() => toggleSection('harmony_eq')}
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <div>
                <div className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                  {isEmpirical ? 'Harmonic Gravity, 3-Band Vagal EQ & Field' : 'Harmonic Motion, Living Tone & Stereo Field'}
                </div>
                <div className="text-[10px] text-slate-400">
                  Inhale-Exhale Chord Tide, Autonomic EQ & Posture/Dyadic Field
                </div>
              </div>
              <span className="text-[10px] text-cyan-200 uppercase tracking-[0.1em]">
                {openSections.harmony_eq ? 'Hide' : 'Edit'}
              </span>
            </button>

            <div className={openSections.harmony_eq ? 'grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-slate-800/70' : 'hidden'}>
              <label className="block">
                <div className="text-[10px] text-slate-300 mb-0.5">Harmonic Gravity</div>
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
                <div className="text-[10px] text-slate-300 mb-0.5">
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
                <div className="text-[10px] text-slate-300 mb-0.5">Spatial Field</div>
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
          </section>

          {/* A5. Heartbeat Pulse & S1/S2 Cardiac Sculptor */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={openSections.heartbeat}
                onClick={() => toggleSection('heartbeat')}
                className="flex items-center gap-2 text-left flex-1 min-w-0"
              >
                <span className="text-[11px] uppercase tracking-[0.14em] text-rose-200 font-medium">
                  Heartbeat Pulse
                </span>
                <span
                  ref={beatDotRef}
                  title="Flashes in time with live beats"
                  className="w-2 h-2 rounded-full bg-rose-300 shrink-0 transition-transform"
                  style={{ opacity: 0.22 }}
                />
                <span className="text-[10px] text-slate-400">
                  {openSections.heartbeat ? 'Hide' : `${activeHeartbeatLabel} · Customize S1/S2`}
                </span>
              </button>
              <div className="flex items-center gap-1.5 shrink-0">
                <InfoToggleButton
                  channelId="heartbeat"
                  channelTitle="Heartbeat Pulse"
                  open={openInfoId === 'heartbeat'}
                  onToggle={toggleInfo}
                />
                <button
                  type="button"
                  disabled={config.heartbeatTimbre === 'off'}
                  onClick={() => onAudition('heartbeat')}
                  className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  Test
                </button>
              </div>
            </div>

            {openInfoId === 'heartbeat' && <InfoDisclosureCard guide={CHANNEL_GUIDES.heartbeat} />}

            <div className={openSections.heartbeat ? 'space-y-2.5 pt-1 border-t border-slate-800/70' : 'hidden'}>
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

              <div className={config.heartbeatTimbre !== 'off' ? 'space-y-2' : 'hidden'}>
                <label className="block">
                  <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                    <span>Volume</span>
                    <span className="font-mono text-amber-200 tabular-nums">
                      {Math.round(config.heartbeatVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={config.heartbeatVolume}
                    {...sliderHandlers}
                    onChange={(e) => onUpdateConfig({ heartbeatVolume: parseFloat(e.target.value) })}
                    aria-label="Heartbeat Volume"
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
                  />
                </label>

                <button
                  type="button"
                  aria-pressed={Boolean(config.rsaPulseCoupling)}
                  onClick={() => onUpdateConfig({ rsaPulseCoupling: !config.rsaPulseCoupling })}
                  className={`px-2.5 py-1 rounded-full text-[10px] border transition-colors whitespace-nowrap ${
                    config.rsaPulseCoupling
                      ? 'bg-rose-400/20 border-rose-300/60 text-rose-100'
                      : 'border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-amber-300/45'
                  }`}
                >
                  {config.rsaPulseCoupling ? 'RSA Breath Coupling On' : 'Couple to Breath Wave'}
                </button>

                <HeartbeatSoundEditor compact showEnableToggle={false} isDarkMode={isDarkMode} />
              </div>
            </div>
          </section>

          {/* A6. Binaural & Earth Resonance Layer */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <button
              type="button"
              aria-expanded={openSections.binaural}
              onClick={() => toggleSection('binaural')}
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <div>
                <div className="text-[11px] uppercase tracking-[0.14em] text-cyan-200 font-medium">
                  {isEmpirical ? 'Subtle Binaural & Earth Carrier (-22.8 dBFS max)' : 'Quiet Headphone Focus Layer'}
                </div>
                <div className="text-[10px] text-slate-400">
                  Subtle Stereo Rhythm Cushion (Best on Headphones)
                </div>
              </div>
              <span className="text-[10px] text-cyan-200 uppercase tracking-[0.1em]">
                {openSections.binaural ? 'Hide' : 'Edit'}
              </span>
            </button>

            <div className={openSections.binaural ? 'space-y-2 pt-1 border-t border-slate-800/70' : 'hidden'}>
              {externalBinauralOwner && (
                <div className="rounded-lg border border-amber-300/35 bg-amber-400/10 px-2.5 py-1.5 text-[10px] text-amber-100">
                  Yielding automatically while {externalBinauralOwner} plays to prevent beat clashes.
                </div>
              )}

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

              <label className={(config.binauralMode ?? 'off') !== 'off' ? 'block' : 'hidden'}>
                <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                  <span>Subtle Level</span>
                  <span className="font-mono text-cyan-200 tabular-nums">
                    {Math.round((config.binauralDepth ?? 0.35) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={config.binauralDepth ?? 0.35}
                  {...sliderHandlers}
                  onChange={(e) => onUpdateConfig({ binauralDepth: parseFloat(e.target.value) })}
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                />
              </label>
            </div>
          </section>

          {/* A7. Musical Tuning, Temperament, Reference Pitch & Match My Voice */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={openSections.tuning}
                onClick={() => toggleSection('tuning')}
                className="flex flex-wrap items-center gap-2 text-left flex-1 min-w-0"
              >
                <span className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                  Musical Tuning
                </span>
                <span className="text-[10px] text-slate-400">
                  {voiceSummary} ({noteSummary}) · {chordSummary} · {Math.round(config.goldenBloom * 100)}%
                </span>
              </button>
              <div className="flex items-center gap-1.5 shrink-0">
                <InfoToggleButton
                  channelId="tuning"
                  channelTitle="Musical Tuning"
                  open={openInfoId === 'tuning'}
                  onToggle={toggleInfo}
                />
                <button
                  type="button"
                  disabled={!hasAnyMusicalChannel}
                  onClick={() => onAudition('golden')}
                  className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  Test
                </button>
              </div>
            </div>

            {openInfoId === 'tuning' && <InfoDisclosureCard guide={CHANNEL_GUIDES.tuning} />}

            <div className={openSections.tuning ? 'space-y-3 pt-1 border-t border-slate-800/70' : 'hidden'}>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[9px] uppercase tracking-[0.14em] text-amber-200/80">
                    Global Musical Key — All Loops, Drones & Chimes
                  </div>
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
                    className="px-2 py-0.5 rounded-full text-[9px] border border-cyan-300/45 text-cyan-200 hover:bg-cyan-400/15 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {detectedVoiceHz !== null
                      ? `Match My Voice (${Math.round(detectedVoiceHz)} Hz)`
                      : 'Match My Voice (Hum in Sonic Mirror)'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Voice Pitch Presets">
                  {VOICE_RANGE_PRESETS.map((v) => {
                    const sel = voicePresetId === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        aria-pressed={sel}
                        onClick={() => onUpdateConfig({ rootPitchHz: v.pitchHz, voiceRange: v.id })}
                        className={`px-2 py-0.5 rounded-full text-[9px] border transition-colors whitespace-nowrap ${
                          sel
                            ? 'bg-amber-400/20 border-amber-300/65 text-amber-100'
                            : 'border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-amber-300/45'
                        }`}
                      >
                        {v.label} · {v.note}
                      </button>
                    );
                  })}
                </div>

                <label className="block">
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-300 mb-0.5">
                    <span>Musical Key</span>
                    <span className="font-mono text-amber-200 tabular-nums whitespace-nowrap">
                      {formatPitchNoteLabel(config.rootPitchHz)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={MUSICAL_ROOT_LADDER.length - 1}
                    step={1}
                    value={getMusicalRootIndex(config.rootPitchHz)}
                    {...sliderHandlers}
                    onChange={(e) => {
                      const idx = Math.max(
                        0,
                        Math.min(MUSICAL_ROOT_LADDER.length - 1, parseInt(e.target.value, 10) || 0)
                      );
                      const key = MUSICAL_ROOT_LADDER[idx];
                      onUpdateConfig({ rootPitchHz: key.pitchHz, voiceRange: key.voicePreset ?? 'custom' });
                    }}
                    aria-label="Musical Key"
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="block">
                    <div className="text-[10px] text-slate-300 mb-0.5">Tuning Temperament</div>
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
                    <div className="text-[10px] text-slate-300 mb-0.5">Reference Standard</div>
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

                <label className="block">
                  <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                    <span>Harmonic Richness</span>
                    <span className="font-mono text-amber-200 tabular-nums">
                      {Math.round(config.goldenBloom * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={config.goldenBloom}
                    {...sliderHandlers}
                    onChange={(e) => onUpdateConfig({ goldenBloom: parseFloat(e.target.value) })}
                    aria-label="Harmonic Richness"
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
                  />
                </label>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-800/70">
                <div className="text-[9px] uppercase tracking-[0.14em] text-cyan-200/80">
                  Chime & Drone Voicing — Synth Cues
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="block">
                    <div className="text-[10px] text-slate-300 mb-0.5">Chord Style</div>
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
                    <div className="text-[10px] text-slate-300 mb-0.5">Scale</div>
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
                  ).map((st) => {
                    const sel = config.musicStyle === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        aria-pressed={sel}
                        onClick={() => onUpdateConfig({ musicStyle: st.id })}
                        className={`px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-[0.06em] border transition-colors whitespace-nowrap ${
                          sel
                            ? 'bg-amber-400/20 border-amber-300/65 text-amber-100'
                            : 'border-slate-700/55 bg-slate-900/55 text-slate-300/90 hover:border-amber-300/45'
                        }`}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* A8. Biometric Modulation Matrix & Preset Export / Import */}
          <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
            <button
              type="button"
              aria-expanded={openSections.mod_presets}
              onClick={() => toggleSection('mod_presets')}
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <div>
                <div className="text-[11px] uppercase tracking-[0.14em] text-cyan-200 font-medium">
                  Biometric Matrix & Custom Presets (.heartmix.json)
                </div>
                <div className="text-[10px] text-slate-400">
                  Route any metric to 3 sound parameters & share mixes as JSON
                </div>
              </div>
              <span className="text-[10px] text-cyan-200 uppercase tracking-[0.1em]">
                {openSections.mod_presets ? 'Hide' : 'Edit'}
              </span>
            </button>

            <div className={openSections.mod_presets ? 'space-y-2.5 pt-1 border-t border-slate-800/70' : 'hidden'}>
              {([0, 1, 2] as const).map((idx) => {
                const slot = modSlots[idx];
                return (
                  <div key={idx} className="rounded-lg border border-slate-800/80 bg-slate-900/60 p-2 space-y-1.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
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

                    <label className="block">
                      <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                        <span>Slot {idx + 1} Depth</span>
                        <span className="font-mono text-cyan-200 tabular-nums">
                          {slot.depth > 0 ? '+' : ''}{Math.round(slot.depth * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-1}
                        max={1}
                        step={0.05}
                        value={slot.depth}
                        {...sliderHandlers}
                        onChange={(e) => updateModSlot(idx, { depth: parseFloat(e.target.value) })}
                        className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
                      />
                    </label>
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-800/70">
                <button
                  type="button"
                  onClick={handleExportCustom}
                  disabled={customPresets.length === 0}
                  className="px-2.5 py-1 rounded-full text-[10px] border border-cyan-300/45 text-cyan-200 hover:bg-cyan-400/15 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  Export Saved (.heartmix.json)
                </button>
                <button
                  type="button"
                  onClick={() => fileImportRef.current?.click()}
                  className="px-2.5 py-1 rounded-full text-[10px] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 whitespace-nowrap"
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
                {importFeedback && (
                  <span className="text-[10px] text-cyan-200">{importFeedback}</span>
                )}
              </div>
            </div>
          </section>

          {showWorkspaceExtras && (
            <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[9px] uppercase tracking-[0.16em] text-slate-400">
                    Biometric Steering
                  </div>
                  <div className="text-[11px] font-medium text-cyan-200">
                    Steered by: {moduleAudioFocus.getFocusLabel(globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL')}
                  </div>
                </div>
                {focusId !== null && (
                  <button
                    type="button"
                    onClick={() => moduleAudioFocus.setFocus(null)}
                    className="px-2 py-0.5 rounded-full text-[10px] border border-cyan-300/45 text-cyan-200 hover:bg-cyan-400/15 transition-colors whitespace-nowrap"
                  >
                    Auto
                  </button>
                )}
              </div>

              {(() => {
                const overlayLayers = activeLayers.filter((l) => l.group !== 'SOUNDSCAPE');
                if (overlayLayers.length === 0 && !blindLocked && duckFactor >= 0.99) return null;
                return (
                  <div className="pt-1.5 border-t border-slate-800/70 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                      <span>Active Overlays</span>
                      {blindLocked ? (
                        <span className="text-amber-200">Trial Lock Active</span>
                      ) : duckFactor < 0.99 ? (
                        <span className="text-cyan-200">Audio Ducked ({Math.round(duckFactor * 100)}%)</span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {overlayLayers.map((layer) => (
                        <span
                          key={layer.id}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] border border-slate-700/65 bg-slate-900/70 text-slate-200"
                        >
                          <span>{layer.label}</span>
                          <button
                            type="button"
                            onClick={() => audioArbiter.stopChannel(layer.id)}
                            aria-label={`Stop ${layer.label}`}
                            className="text-amber-200 hover:underline font-medium"
                          >
                            Stop
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })()}

              <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-800/70">
                <button
                  type="button"
                  aria-pressed={cueCfg.chimesEnabled}
                  onClick={() => sensoryCueEngine.updateConfig({ chimesEnabled: !cueCfg.chimesEnabled })}
                  className={`px-2.5 py-1 rounded-full text-[10px] border transition-colors whitespace-nowrap ${
                    cueCfg.chimesEnabled
                      ? 'bg-cyan-400/20 border-cyan-300/65 text-cyan-100'
                      : 'border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-cyan-300/45'
                  }`}
                >
                  Audio Cues {cueCfg.chimesEnabled ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  aria-pressed={cueCfg.visualPulseEnabled}
                  onClick={() =>
                    sensoryCueEngine.updateConfig({ visualPulseEnabled: !cueCfg.visualPulseEnabled })
                  }
                  className={`px-2.5 py-1 rounded-full text-[10px] border transition-colors whitespace-nowrap ${
                    cueCfg.visualPulseEnabled
                      ? 'bg-amber-400/20 border-amber-300/65 text-amber-100'
                      : 'border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-amber-300/45'
                  }`}
                >
                  Peripheral Halo {cueCfg.visualPulseEnabled ? 'On' : 'Off'}
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

export default AlienAudioMixerPopover;
