import {
  DEFAULT_ALIEN_AUDIO_MIXER_CONFIG,
  EMPTY_MOD_MATRIX,
  clampAlienAudioMixerConfig,
  type AlienAudioMixerConfig
} from './alienAudioEngine.ts';

export type SoundMixCategoryId =
  | 'chamber'
  | 'sacred'
  | 'forest'
  | 'ocean'
  | 'hearth'
  | 'somatic'
  | 'minimal'
  | 'cosmic';

export interface SoundMixCategoryMeta {
  id: SoundMixCategoryId;
  label: string;
}

export const SOUND_MIX_CATEGORIES: readonly SoundMixCategoryMeta[] = [
  { id: 'chamber', label: 'Chamber' },
  { id: 'sacred', label: 'Sacred' },
  { id: 'forest', label: 'Forest' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'hearth', label: 'Hearth' },
  { id: 'somatic', label: 'Somatic' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'cosmic', label: 'Cosmic' }
];

export interface SoundMixPreset {
  id: string;
  label: string;
  subtitle: string;
  category: SoundMixCategoryId;
  isCoreQuickMix?: boolean;
  tags: readonly string[];
  config: Partial<AlienAudioMixerConfig>;
}

export interface CustomMixPreset {
  id: string;
  label: string;
  createdAtMs: number;
  config: AlienAudioMixerConfig;
}

export const CORE_QUICK_MIX_PRESETS: readonly SoundMixPreset[] = [
  {
    id: 'velvet_muse',
    label: 'Velvet Muse',
    subtitle: 'Chamber strings, bowed cello, upright piano & tape echo',
    category: 'chamber',
    isCoreQuickMix: true,
    tags: ['strings', 'cello', 'piano', 'default', 'warm'],
    config: {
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
    subtitle: 'Vocal hum drone, singing bowl & warm sanctuary hall',
    category: 'sacred',
    isCoreQuickMix: true,
    tags: ['vocal', 'hum', 'temple', 'tibetan', 'bowl'],
    config: {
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
    subtitle: 'Leaves canopy, garden ambience & evening birdsong',
    category: 'forest',
    isCoreQuickMix: true,
    tags: ['garden', 'birds', 'blackbird', 'nature', 'day'],
    config: {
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
    subtitle: 'Forest trickle, creek birds & gentle breeze',
    category: 'forest',
    isCoreQuickMix: true,
    tags: ['stream', 'water', 'forest', 'birds'],
    config: {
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
    subtitle: 'Calm cove surf, humpback whale song & deep bowl',
    category: 'ocean',
    isCoreQuickMix: true,
    tags: ['ocean', 'whale', 'cove', 'surf', 'water'],
    config: {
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
    subtitle: 'Gentle lakeshore, crickets & evening loon calls',
    category: 'ocean',
    isCoreQuickMix: true,
    tags: ['lake', 'loon', 'crickets', 'owl', 'evening'],
    config: {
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
    subtitle: 'Crackling wood fire, steady purr & felt piano',
    category: 'hearth',
    isCoreQuickMix: true,
    tags: ['fire', 'hearth', 'purr', 'cozy', 'warm'],
    config: {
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
    subtitle: 'Gentle rainfall & breath swell with pure open focus',
    category: 'minimal',
    isCoreQuickMix: true,
    tags: ['rain', 'breath', 'minimal', 'blind', 'quiet'],
    config: {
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

export const CREATIVE_SOUND_MIX_PRESETS: readonly SoundMixPreset[] = [
  // ---- 1. Acoustic Chamber (7) ----
  {
    id: 'amber_conservatory',
    label: 'Amber Conservatory',
    subtitle: 'Chamber strings, bowed contrabass & plucked silk zither',
    category: 'chamber',
    tags: ['chamber', 'strings', 'contrabass', 'dan tranh', 'holistic'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'chamber_strings',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'dan_tranh',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.78,
      noiseModel: 'brown',
      breathVolume: 0.28,
      reverbSpace: 'intimate_felt',
      reverbMix: 0.56,
      reverbDecaySec: 4.4,
      syncTimbre: 'harp_golden_bloom',
      turnaroundTimbre: 'harp_pluck_cue'
    }
  },
  {
    id: 'moonlit_upright',
    label: 'Moonlit Upright',
    subtitle: 'Felt-softened upright piano, bowed cello & tape echo',
    category: 'chamber',
    tags: ['piano', 'cello', 'nocturne', 'night', 'intimate'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'chamber_nocturne',
      ambientPadLoop: 'upright_piano_chords',
      ambientBassLoop: 'bowed_cello',
      ambientMelodyLoop: 'upright_piano',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.74,
      noiseModel: 'pink',
      breathVolume: 0.26,
      exhaleWarmth: 0.55,
      reverbSpace: 'intimate_felt',
      reverbMix: 0.52,
      tapeToneHz: 980,
      syncTimbre: 'cello_swell',
      turnaroundTimbre: 'felt_chord'
    }
  },
  {
    id: 'candlelight_strings',
    label: 'Candlelight Strings',
    subtitle: 'Warm chamber ensemble, reed clarinet & soft horn fifth',
    category: 'chamber',
    tags: ['strings', 'clarinet', 'horn', 'vagal', 'warm'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'cinematic_strings',
      ambientPadLoop: 'chamber_strings',
      ambientBassLoop: 'bowed_cello',
      ambientMelodyLoop: 'warm_clarinet',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.76,
      droneTimbre: 'muted_horn_bed',
      droneVolume: 0.34,
      syncTimbre: 'horn_fifth_swell',
      turnaroundTimbre: 'clarinet_sigh_cue',
      reverbSpace: 'velvet_hall',
      reverbMix: 0.66,
      livingToneEq: 'adaptive'
    }
  },
  {
    id: 'silver_adagio',
    label: 'Silver Adagio',
    subtitle: 'Slow string sanctuary with bowed vibraphone sustain',
    category: 'chamber',
    tags: ['adagio', 'vibraphone', 'sanctuary', 'shimmer', 'slow'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'chamber_strings',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'bowed_vibraphone_lead',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.74,
      shimmerSend: 0.42,
      reverbSpace: 'stone_chapel',
      reverbMix: 0.72,
      reverbDecaySec: 7.4,
      syncTimbre: 'bowed_vibe_halo',
      turnaroundTimbre: 'hand_chime_cue'
    }
  },
  {
    id: 'evening_soliloquy',
    label: 'Evening Soliloquy',
    subtitle: 'Solo cello melody over upright piano & soft contrabass',
    category: 'chamber',
    tags: ['cello', 'solo', 'piano', 'contrabass', 'diagnostics'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'chamber_nocturne',
      ambientPadLoop: 'upright_piano_chords',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'bowed_cello_melody',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.72,
      noiseModel: 'brown',
      breathVolume: 0.24,
      reverbSpace: 'intimate_felt',
      reverbMix: 0.48,
      echoSyncMode: 'breath_half',
      turnaroundTimbre: 'prosody_glide'
    }
  },
  {
    id: 'brass_reed_vespers',
    label: 'Brass & Reed Vespers',
    subtitle: 'Muted French horn choir, warm clarinet & stone hall',
    category: 'chamber',
    tags: ['horn', 'clarinet', 'brass', 'vespers', 'chapel'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'muted_horn_choir',
      ambientBassLoop: 'muted_horn_pedal',
      ambientMelodyLoop: 'warm_clarinet',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.74,
      droneTimbre: 'muted_horn_bed',
      droneVolume: 0.36,
      syncTimbre: 'horn_fifth_swell',
      turnaroundTimbre: 'clarinet_sigh_cue',
      reverbSpace: 'stone_chapel',
      reverbMix: 0.68,
      reverbDecaySec: 6.8
    }
  },
  {
    id: 'contrabass_felt_hammer',
    label: 'Contrabass & Felt',
    subtitle: 'Grounded contrabass pedal, upright keys & rosewood marimba',
    category: 'chamber',
    tags: ['contrabass', 'marimba', 'felt', 'warmth'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'upright_piano_chords',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'concert_marimba',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.76,
      turnaroundTimbre: 'marimba_tap_cue',
      turnaroundVolume: 0.34,
      syncTimbre: 'cello_swell',
      reverbSpace: 'intimate_felt',
      reverbMix: 0.50
    }
  },

  // ---- 2. Sacred & Modal (6) ----
  {
    id: 'monastery_nave',
    label: 'Monastery Nave',
    subtitle: 'Stone cathedral acoustics, hand chimes & clarinet choir',
    category: 'sacred',
    tags: ['chapel', 'nave', 'chimes', 'clarinet', 'cathedral'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'clarinet_choir',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'hand_chimes',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.70,
      shimmerSend: 0.38,
      temperament: 'chapel_81',
      reverbSpace: 'stone_chapel',
      reverbMix: 0.78,
      reverbDecaySec: 8.2,
      syncTimbre: 'hand_chime_triad',
      turnaroundTimbre: 'hand_chime_cue'
    }
  },
  {
    id: 'silk_zither_courtyard',
    label: 'Silk Zither Courtyard',
    subtitle: 'Bamboo water spout, silk zither & pentatonic serenity',
    category: 'sacred',
    tags: ['zither', 'dan tranh', 'bamboo', 'courtyard', 'pentatonic'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'dreamy_arpeggio',
      ambientPadLoop: 'bowed_vibe_pad',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'dan_tranh',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.72,
      noiseModel: 'bamboo_fountain',
      breathVolume: 0.46,
      musicScale: 'pentatonic',
      reverbSpace: 'velvet_hall',
      reverbMix: 0.60,
      turnaroundTimbre: 'kalimba_drop_cue'
    }
  },
  {
    id: 'himalayan_bronze',
    label: 'Himalayan Bronze',
    subtitle: 'Overtones of bronze bell, bowed vibraphone & hand chimes',
    category: 'sacred',
    tags: ['bronze', 'bowl', 'chimes', 'resonant', 'temple'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'bowed_vibe_pad',
      ambientBassLoop: 'fifth_drift',
      ambientMelodyLoop: 'hand_chimes',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.66,
      droneTimbre: 'singing_bowl',
      droneVolume: 0.44,
      syncTimbre: 'tibetan_triad',
      turnaroundTimbre: 'tibetan_bowl',
      reverbSpace: 'stone_chapel',
      reverbMix: 0.74
    }
  },
  {
    id: 'desert_tanpura_dusk',
    label: 'Desert Tanpura Dusk',
    subtitle: 'Warm tanpura drone, desert night wind & solo flute',
    category: 'sacred',
    tags: ['tanpura', 'desert', 'flute', 'dusk', 'pythagorean'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'velvet_pad',
      ambientBassLoop: 'fifth_drift',
      ambientMelodyLoop: 'warm_flute',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.64,
      noiseModel: 'desert_night_wind',
      breathVolume: 0.44,
      droneTimbre: 'tanpura',
      droneVolume: 0.48,
      temperament: 'pythagorean',
      syncTimbre: 'horn_fifth_swell',
      turnaroundTimbre: 'temple_gong',
      reverbSpace: 'infinite_canyon',
      reverbMix: 0.72,
      reverbDecaySec: 7.5
    }
  },
  {
    id: 'pure_ratio_study',
    label: 'Pure Ratio Study',
    subtitle: 'Exact just intonation ratios with bowed glass & chimes',
    category: 'sacred',
    tags: ['just intonation', 'ratios', 'harmonics', 'glass', 'dna'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'bowed_glass',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'concert_harp',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.72,
      temperament: 'just',
      goldenChord: 'open_fifth',
      harmonicGravity: 'off',
      shimmerSend: 0.28,
      syncTimbre: 'quartz_bloom',
      turnaroundTimbre: 'hand_chime_cue',
      reverbSpace: 'velvet_hall',
      reverbMix: 0.66
    }
  },
  {
    id: 'submerged_cathedral',
    label: 'Submerged Cathedral',
    subtitle: 'Infinite canyon decay, bowed glass & shimmer octave wash',
    category: 'sacred',
    tags: ['cathedral', 'canyon', 'shimmer', 'glass', 'deep'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'bowed_glass',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'hand_chimes',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.70,
      shimmerSend: 0.56,
      reverbSpace: 'infinite_canyon',
      reverbPreDelayMs: 48,
      reverbDecaySec: 9.2,
      reverbMix: 0.80,
      syncTimbre: 'bowed_vibe_halo'
    }
  },

  // ---- 3. Forest & Meadow (7) ----
  {
    id: 'high_meadow_brook',
    label: 'High Meadow Brook',
    subtitle: 'Woodland creek, open concert flute & golden harp swells',
    category: 'forest',
    tags: ['meadow', 'brook', 'flute', 'harp', 'pacer'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'chamber_strings',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'warm_flute',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.68,
      noiseModel: 'woodland_trickle',
      breathVolume: 0.48,
      syncTimbre: 'harp_golden_bloom',
      turnaroundTimbre: 'harp_pluck_cue',
      reverbSpace: 'velvet_hall',
      reverbMix: 0.56
    }
  },
  {
    id: 'cedar_moss_kalimba',
    label: 'Cedar Moss Kalimba',
    subtitle: 'Thumb piano droplets & warm felt chords in forest air',
    category: 'forest',
    tags: ['kalimba', 'cedar', 'marimba', 'forest', 'gentle'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'dreamy_arpeggio',
      ambientPadLoop: 'velvet_pad',
      ambientBassLoop: 'bowed_cello',
      ambientMelodyLoop: 'kalimba',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.70,
      noiseModel: 'summer_canopy',
      breathVolume: 0.42,
      syncTimbre: 'blackbird_song',
      turnaroundTimbre: 'kalimba_drop_cue',
      reverbSpace: 'intimate_felt',
      reverbMix: 0.52
    }
  },
  {
    id: 'fern_canopy_shower',
    label: 'Fern Canopy Shower',
    subtitle: 'Rain on canvas leaves, morning chorus & warm clarinet',
    category: 'forest',
    tags: ['rain', 'canopy', 'chorus', 'clarinet', 'lens'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'chamber_nocturne',
      ambientPadLoop: 'clarinet_choir',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'kalimba',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.66,
      noiseModel: 'canvas_rain',
      breathVolume: 0.52,
      droneTimbre: 'boreal_dawn_chorus',
      droneVolume: 0.38,
      syncTimbre: 'mourning_dove',
      turnaroundTimbre: 'clarinet_sigh_cue',
      reverbSpace: 'velvet_hall',
      reverbMix: 0.54
    }
  },
  {
    id: 'bamboo_rain_courtyard',
    label: 'Bamboo Courtyard',
    subtitle: 'Bamboo garden fountain, silk zither & kalimba drops',
    category: 'forest',
    tags: ['bamboo', 'fountain', 'zither', 'kalimba', 'zen'],
    config: {
      ambientMusicEnabled: false,
      noiseModel: 'bamboo_fountain',
      breathVolume: 0.56,
      breathBrightness: 0.52,
      droneTimbre: 'warm_flute_air',
      droneVolume: 0.40,
      syncTimbre: 'harp_golden_bloom',
      syncVolume: 0.44,
      turnaroundTimbre: 'kalimba_drop_cue',
      turnaroundVolume: 0.36,
      reverbSpace: 'intimate_felt',
      reverbMix: 0.52
    }
  },
  {
    id: 'cicada_amber_evening',
    label: 'Cicada Amber Evening',
    subtitle: 'Warm summer cicada hum, rosewood marimba & soft rain',
    category: 'forest',
    tags: ['cicada', 'summer', 'marimba', 'dusk', 'evening'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'rhodes_cloud',
      ambientBassLoop: 'fifth_drift',
      ambientMelodyLoop: 'concert_marimba',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.68,
      noiseModel: 'canvas_rain',
      breathVolume: 0.36,
      droneTimbre: 'cicada_dusk',
      droneVolume: 0.42,
      turnaroundTimbre: 'marimba_tap_cue',
      reverbSpace: 'velvet_hall',
      reverbMix: 0.56
    }
  },
  {
    id: 'glacier_pine_ridge',
    label: 'Glacier Pine Ridge',
    subtitle: 'High alpine wind, muted horn sustain & crisp flute overtones',
    category: 'forest',
    tags: ['alpine', 'snow', 'wind', 'horn', 'flute', 'mountain'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'muted_horn_choir',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'warm_flute',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.70,
      noiseModel: 'alpine_snow_wind',
      breathVolume: 0.46,
      musicScale: 'overtone',
      shimmerSend: 0.34,
      reverbSpace: 'infinite_canyon',
      reverbMix: 0.74
    }
  },
  {
    id: 'high_ridge_flute',
    label: 'High Ridge Flute',
    subtitle: 'Breath-driven orchestral flute with soft string air',
    category: 'forest',
    tags: ['flute', 'air', 'ridge', 'spectral', 'cardiopulmonary'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'chamber_strings',
      ambientBassLoop: 'bowed_cello',
      ambientMelodyLoop: 'warm_flute',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.72,
      droneTimbre: 'warm_flute_air',
      droneVolume: 0.42,
      breathStereoOrbit: 0.42,
      breathAsymmetry: 'soft_exhale',
      reverbSpace: 'velvet_hall',
      reverbMix: 0.62
    }
  },

  // ---- 4. Ocean & Tide (6) ----
  {
    id: 'kelp_forest_drift',
    label: 'Kelp Forest Drift',
    subtitle: 'Underwater kelp surge, bowed cello & luminous chimes',
    category: 'ocean',
    tags: ['kelp', 'underwater', 'cello', 'chimes', 'hysteresis'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'bowed_vibe_pad',
      ambientBassLoop: 'bowed_cello',
      ambientMelodyLoop: 'hand_chimes',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.68,
      noiseModel: 'kelp_surge',
      breathVolume: 0.50,
      breathAsymmetry: 'soft_exhale',
      shimmerSend: 0.32,
      syncTimbre: 'whale_song',
      reverbSpace: 'velvet_hall',
      reverbMix: 0.68
    }
  },
  {
    id: 'open_pelagic_swell',
    label: 'Open Pelagic Swell',
    subtitle: 'Slow ocean cove surf, muted horn bed & whale resonance',
    category: 'ocean',
    tags: ['ocean', 'pelagic', 'whale', 'horn', 'bentov'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'muted_horn_choir',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'off',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.66,
      noiseModel: 'ocean_surf',
      breathVolume: 0.54,
      droneTimbre: 'muted_horn_bed',
      droneVolume: 0.36,
      syncTimbre: 'whale_song',
      syncVolume: 0.52,
      reverbSpace: 'infinite_canyon',
      reverbMix: 0.74
    }
  },
  {
    id: 'ice_shelf_vibraphone',
    label: 'Ice Shelf Vibraphone',
    subtitle: 'Glacial low hum, bowed vibraphone & crystalline shimmer',
    category: 'ocean',
    tags: ['ice', 'glacier', 'vibraphone', 'time', 'strata'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'bowed_vibe_pad',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'bowed_vibraphone_lead',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.70,
      noiseModel: 'ice_shelf_hum',
      breathVolume: 0.44,
      shimmerSend: 0.48,
      syncTimbre: 'bowed_vibe_halo',
      turnaroundTimbre: 'hand_chime_cue',
      reverbSpace: 'infinite_canyon',
      reverbMix: 0.76
    }
  },
  {
    id: 'pebble_tide_lullaby',
    label: 'Pebble Tide Lullaby',
    subtitle: 'Gentle surf, upright piano, concert harp & breath orbit',
    category: 'ocean',
    tags: ['tide', 'surf', 'harp', 'piano', 'mayer', 'lullaby'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'dreamy_arpeggio',
      ambientPadLoop: 'upright_piano_chords',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'concert_harp',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.70,
      noiseModel: 'calm_cove',
      breathVolume: 0.46,
      breathStereoOrbit: 0.45,
      syncTimbre: 'harp_golden_bloom',
      turnaroundTimbre: 'harp_pluck_cue',
      reverbSpace: 'velvet_hall',
      reverbMix: 0.62
    }
  },
  {
    id: 'midnight_lagoon',
    label: 'Midnight Lagoon',
    subtitle: 'Evening lakeshore, contrabass fifths & deep focus layer',
    category: 'ocean',
    tags: ['lagoon', 'lake', 'night', 'loon', 'binaural'],
    config: {
      ambientMusicEnabled: false,
      noiseModel: 'lake_shore',
      breathVolume: 0.56,
      droneTimbre: 'contrabass_fifth',
      droneVolume: 0.44,
      syncTimbre: 'bowed_vibe_halo',
      syncVolume: 0.42,
      turnaroundTimbre: 'loon_turn',
      turnaroundVolume: 0.36,
      binauralMode: 'bentov_70',
      binauralDepth: 0.36,
      reverbSpace: 'velvet_hall',
      reverbMix: 0.64
    }
  },
  {
    id: 'vibraphone_mist',
    label: 'Vibraphone Mist',
    subtitle: 'Mallet vibraphone clouds over kelp surf & bowed sustain',
    category: 'ocean',
    tags: ['vibraphone', 'mist', 'kelp', 'recurrence', 'alternans'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'bowed_vibe_pad',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'concert_vibraphone',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.74,
      noiseModel: 'kelp_surge',
      breathVolume: 0.38,
      tapeWowDepth: 0.42,
      tapeToneHz: 1050,
      reverbSpace: 'velvet_hall',
      reverbMix: 0.66
    }
  },

  // ---- 5. Hearth & Nightfall (6) ----
  {
    id: 'woolen_dawn',
    label: 'Woolen Dawn',
    subtitle: 'Warm indoor stillness, distant thunder & muted clarinet',
    category: 'hearth',
    tags: ['dawn', 'warm', 'thunder', 'clarinet', 'sleep', 'zeropoint'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'chamber_nocturne',
      ambientPadLoop: 'rhodes_cloud',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'warm_clarinet',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.68,
      noiseModel: 'distant_thunder_roll',
      breathVolume: 0.42,
      exhaleWarmth: 0.68,
      livingToneEq: 'soft',
      reverbSpace: 'intimate_felt',
      reverbMix: 0.50
    }
  },
  {
    id: 'hearthstone_cello',
    label: 'Hearthstone Cello',
    subtitle: 'Wood fire crackle, solo cello & muted brass warmth',
    category: 'hearth',
    tags: ['fire', 'cello', 'brass', 'cozy', 'hearth'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'chamber_nocturne',
      ambientPadLoop: 'chamber_strings',
      ambientBassLoop: 'muted_horn_pedal',
      ambientMelodyLoop: 'bowed_cello_melody',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.72,
      noiseModel: 'crackling_hearth',
      breathVolume: 0.48,
      droneTimbre: 'cat_purr',
      droneVolume: 0.36,
      reverbSpace: 'intimate_felt',
      reverbMix: 0.46
    }
  },
  {
    id: 'ember_descent_478',
    label: 'Ember Descent',
    subtitle: 'Evening wind-down arc with soft exhale warmth & theta drift',
    category: 'hearth',
    tags: ['ember', 'sleep', 'evening', 'exhale', 'polyvagal'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'velvet_pad',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'felt_piano',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.64,
      noiseModel: 'distant_thunder_roll',
      breathVolume: 0.44,
      breathAsymmetry: 'soft_exhale',
      exhaleWarmth: 0.75,
      sessionArc: 'sleep_fade',
      binauralMode: 'theta_45',
      binauralDepth: 0.32,
      reverbSpace: 'intimate_felt',
      reverbMix: 0.52
    }
  },
  {
    id: 'velvet_thunder_study',
    label: 'Velvet Storm Study',
    subtitle: 'Far-off summer storm, upright piano & contrabass fifth',
    category: 'hearth',
    tags: ['thunder', 'storm', 'piano', 'contrabass', 'rain'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'cinematic_strings',
      ambientPadLoop: 'chamber_strings',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'upright_piano',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.74,
      noiseModel: 'distant_thunder_roll',
      breathVolume: 0.48,
      droneTimbre: 'contrabass_fifth',
      droneVolume: 0.32,
      reverbSpace: 'velvet_hall',
      reverbMix: 0.64
    }
  },
  {
    id: 'dovepool_midnight',
    label: 'Dove Pool Midnight',
    subtitle: 'Mourning dove calls by twilight water with felt piano',
    category: 'hearth',
    tags: ['dove', 'mourning dove', 'lake', 'twilight', 'felt'],
    config: {
      ambientMusicEnabled: false,
      noiseModel: 'lake_shore',
      breathVolume: 0.52,
      droneTimbre: 'night_crickets',
      droneVolume: 0.36,
      syncTimbre: 'mourning_dove',
      syncVolume: 0.46,
      turnaroundTimbre: 'mourning_dove_cue',
      turnaroundVolume: 0.38,
      reverbSpace: 'velvet_hall',
      reverbMix: 0.58
    }
  },
  {
    id: 'rain_on_slate',
    label: 'Rain on Canvas',
    subtitle: 'Roof rain shower, felt piano droplets & warm kalimba',
    category: 'hearth',
    tags: ['rain', 'canvas', 'kalimba', 'felt', 'indoor'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'chamber_nocturne',
      ambientPadLoop: 'upright_piano_chords',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'kalimba',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.66,
      noiseModel: 'canvas_rain',
      breathVolume: 0.52,
      turnaroundTimbre: 'kalimba_drop_cue',
      reverbSpace: 'intimate_felt',
      reverbMix: 0.48
    }
  },

  // ---- 6. Somatic & Autonomic (6) ----
  {
    id: 'baroreflex_tide',
    label: 'Baroreflex Tide',
    subtitle: 'Heart-rate-locked echo, surf tide & adaptive vagal curve',
    category: 'somatic',
    tags: ['baroreflex', 'mayer', 'rr sync', 'resonance', 'ocean'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'chamber_strings',
      ambientBassLoop: 'breath_pulse',
      ambientMelodyLoop: 'concert_harp',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.70,
      noiseModel: 'ocean_surf',
      breathVolume: 0.44,
      echoSyncMode: 'heart_rr',
      harmonicGravity: 'expressive',
      modMatrix: [
        { source: 'mayer_lock', target: 'harmonic_bloom', depth: 0.55 },
        { source: 'vagal_air', target: 'filter_openness', depth: 0.45 },
        { source: 'off', target: 'tape_echo_send', depth: 0 }
      ]
    }
  },
  {
    id: 'thoracic_sub_anchor',
    label: 'Thoracic Anchor',
    subtitle: 'Bowed contrabass fifths, chest breath pulse & sub S1/S2',
    category: 'somatic',
    tags: ['thoracic', 'sub', 'contrabass', 'heartbeat', 'vessel'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'muted_horn_choir',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'off',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.68,
      droneTimbre: 'contrabass_fifth',
      droneVolume: 0.46,
      heartbeatTimbre: 'sub_pulse',
      heartbeatVolume: 0.54,
      rsaPulseCoupling: true,
      livingToneEq: 'adaptive',
      reverbSpace: 'intimate_felt',
      reverbMix: 0.48
    }
  },
  {
    id: 'valve_aorta_pulse',
    label: 'Aortic Pulse',
    subtitle: 'Stethoscope lub-dub, vascular-timed echo & clean marimba',
    category: 'somatic',
    tags: ['stethoscope', 'vascular', 'ptt', 'seismic', 'spark', 'ecg'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'upright_piano_chords',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'concert_marimba',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.62,
      heartbeatTimbre: 'stethoscope',
      heartbeatVolume: 0.58,
      echoSyncMode: 'vascular_ptt',
      rsaPulseCoupling: true,
      turnaroundTimbre: 'marimba_tap_cue',
      reverbSpace: 'intimate_felt',
      reverbMix: 0.44
    }
  },
  {
    id: 'chest_vocal_anchor',
    label: 'Chest Vocal Hum',
    subtitle: 'Vocal-formant humming anchor with H10 breath tracking option',
    category: 'somatic',
    tags: ['vocal', 'hum', 'formant', 'sonic', 'voice'],
    config: {
      ambientMusicEnabled: false,
      noiseModel: 'brown',
      breathVolume: 0.42,
      droneTimbre: 'vocal_hum',
      droneVolume: 0.56,
      droneBehavior: 'steady',
      syncTimbre: 'vocal_ooh',
      syncVolume: 0.44,
      turnaroundTimbre: 'prosody_glide',
      turnaroundVolume: 0.34,
      reverbSpace: 'intimate_felt',
      reverbMix: 0.52
    }
  },
  {
    id: 'pulse_wood_cadence',
    label: 'Pulse & Wood',
    subtitle: 'Acoustic woodblock beat cue, marimba & RR-synced delay',
    category: 'somatic',
    tags: ['wood', 'pulse', 'marimba', 'ecg', 'cadence'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'dreamy_arpeggio',
      ambientPadLoop: 'upright_piano_chords',
      ambientBassLoop: 'breath_pulse',
      ambientMelodyLoop: 'concert_marimba',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.66,
      heartbeatTimbre: 'wood_tap',
      heartbeatVolume: 0.52,
      echoSyncMode: 'heart_rr',
      turnaroundTimbre: 'marimba_tap_cue',
      reverbSpace: 'intimate_felt',
      reverbMix: 0.42
    }
  },
  {
    id: 'postural_stillness',
    label: 'Postural Stillness',
    subtitle: 'Posture-balanced spatial field, bowed vibe & stillness hush',
    category: 'somatic',
    tags: ['posture', 'stillness', 'balance', 'biomechanical', 'spatial'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'bowed_vibe_pad',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'concert_vibraphone',
      ambientTextureLoop: 'warm_air',
      ambientMusicVolume: 0.64,
      noiseModel: 'pink',
      breathVolume: 0.34,
      stillnessQuietude: 0.68,
      spatialVectorMode: 'posture_balance',
      reverbSpace: 'velvet_hall',
      reverbMix: 0.58
    }
  },

  // ---- 7. Minimal & Pure Breath (6) ----
  {
    id: 'quiet_library',
    label: 'Quiet Library',
    subtitle: 'Gentle pink breath air, sparse felt piano & serene space',
    category: 'minimal',
    tags: ['library', 'quiet', 'sparse', 'piano', 'focus', 'neuro'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'upright_piano_chords',
      ambientBassLoop: 'off',
      ambientMelodyLoop: 'felt_piano',
      ambientTextureLoop: 'off',
      ambientMusicVolume: 0.54,
      noiseModel: 'pink',
      breathVolume: 0.28,
      breathBrightness: 0.32,
      turnaroundTimbre: 'off',
      syncTimbre: 'off',
      reverbSpace: 'intimate_felt',
      reverbMix: 0.46
    }
  },
  {
    id: 'glass_and_pendulum',
    label: 'Glass & Pendulum',
    subtitle: 'Violet mist, bowed glass & gentle heartbeat-clocked echo',
    category: 'minimal',
    tags: ['glass', 'pendulum', 'violet', 'recurrence', 'cymatic'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'bowed_glass',
      ambientBassLoop: 'off',
      ambientMelodyLoop: 'glass_harmonics',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.62,
      noiseModel: 'violet',
      breathVolume: 0.26,
      echoSyncMode: 'heart_rr',
      musicStyle: 'minimal',
      reverbSpace: 'stone_chapel',
      reverbMix: 0.66
    }
  },
  {
    id: 'bowed_metal_air',
    label: 'Bowed Metal & Air',
    subtitle: 'Sustained bowed vibraphone pad with airy flute harmonics',
    category: 'minimal',
    tags: ['vibraphone', 'metal', 'air', 'flute', 'lorenz'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'bowed_vibe_pad',
      ambientBassLoop: 'off',
      ambientMelodyLoop: 'warm_flute',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.64,
      droneTimbre: 'bowed_vibe_bed',
      droneVolume: 0.34,
      shimmerSend: 0.30,
      reverbSpace: 'velvet_hall',
      reverbMix: 0.68
    }
  },
  {
    id: 'harp_marimba_lattice',
    label: 'Harp & Marimba Lattice',
    subtitle: 'Acoustic harp & rosewood marimba interlocking breath geometry',
    category: 'minimal',
    tags: ['harp', 'marimba', 'lattice', 'poincare', 'geometry'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'dreamy_arpeggio',
      ambientPadLoop: 'off',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'concert_marimba',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.70,
      syncTimbre: 'harp_golden_bloom',
      turnaroundTimbre: 'harp_pluck_cue',
      reverbSpace: 'intimate_felt',
      reverbMix: 0.56
    }
  },
  {
    id: 'toroidal_stillness',
    label: 'Toroidal Stillness',
    subtitle: 'Slowly orbiting green breath wave with singing bowl anchor',
    category: 'minimal',
    tags: ['toroid', 'orbit', 'bowl', 'dipole', 'frontier'],
    config: {
      ambientMusicEnabled: false,
      noiseModel: 'green',
      breathVolume: 0.46,
      breathStereoOrbit: 0.68,
      droneTimbre: 'singing_bowl',
      droneVolume: 0.42,
      syncTimbre: 'tibetan_triad',
      turnaroundTimbre: 'hand_chime_cue',
      reverbSpace: 'infinite_canyon',
      reverbMix: 0.70
    }
  },
  {
    id: 'time_horizon_drift',
    label: 'Time Horizon Drift',
    subtitle: 'Time-stretching 20-minute dissolve with shimmering glass',
    category: 'minimal',
    tags: ['time', 'horizon', 'dissolve', 'long', 'contemplative'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'bowed_glass',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'hand_chimes',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.62,
      sessionArc: 'dissolve_20m',
      shimmerSend: 0.44,
      reverbSpace: 'infinite_canyon',
      reverbDecaySec: 8.8,
      reverbMix: 0.78
    }
  },

  // ---- 8. Cosmic & Bio-Harmonic (6) ----
  {
    id: 'fractal_harp_lattice',
    label: 'Fractal Harp Lattice',
    subtitle: 'Arpeggiated concert harp, fractal scale & alpha-T steering',
    category: 'cosmic',
    tags: ['fractal', 'harp', 'arpeggio', 'lorenz', 'cymatic'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'dreamy_arpeggio',
      ambientPadLoop: 'bowed_glass',
      ambientBassLoop: 'bowed_cello',
      ambientMelodyLoop: 'concert_harp',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.74,
      musicStyle: 'fractal',
      musicScale: 'lydian',
      shimmerSend: 0.36,
      modMatrix: [
        { source: 'alpha_t', target: 'shimmer_send', depth: 0.42 },
        { source: 'coherence', target: 'harmonic_bloom', depth: 0.50 },
        { source: 'off', target: 'tape_echo_send', depth: 0 }
      ]
    }
  },
  {
    id: 'chapel_81_glass',
    label: 'Chapel 81 Glass',
    subtitle: 'Pure 81:64 chapel fifth geometry in crystalline glass & chimes',
    category: 'cosmic',
    tags: ['chapel 81', 'syntropy', 'glass', 'chimes', 'mind'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'deep_sanctuary',
      ambientPadLoop: 'bowed_glass',
      ambientBassLoop: 'fifth_drift',
      ambientMelodyLoop: 'hand_chimes',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.70,
      temperament: 'chapel_81',
      goldenChord: 'chapel_81',
      shimmerSend: 0.40,
      syncTimbre: 'hand_chime_triad',
      reverbSpace: 'stone_chapel',
      reverbMix: 0.74
    }
  },
  {
    id: 'schumann_horizon',
    label: 'Schumann Horizon',
    subtitle: 'Subtle 7.83 Hz earth-resonance layer, bowed vibes & canyon hall',
    category: 'cosmic',
    tags: ['schumann', 'earth', '7.83', 'peace', 'space weather'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'bowed_vibe_pad',
      ambientBassLoop: 'warm_pedal',
      ambientMelodyLoop: 'concert_harp',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.68,
      binauralMode: 'schumann_783',
      binauralDepth: 0.38,
      reverbSpace: 'infinite_canyon',
      reverbDecaySec: 8.0,
      reverbMix: 0.72
    }
  },
  {
    id: 'two_heart_orbit',
    label: 'Two-Heart Orbit',
    subtitle: 'Dyadic coherence spatial convergence with chamber strings & stereo orbit',
    category: 'cosmic',
    tags: ['dyadic', 'two hearts', 'orbit', 'convergence', 'strings'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'velvet_drift',
      ambientPadLoop: 'chamber_strings',
      ambientBassLoop: 'bowed_cello',
      ambientMelodyLoop: 'concert_harp',
      ambientTextureLoop: 'tape_echo',
      ambientMusicVolume: 0.74,
      breathStereoOrbit: 0.55,
      spatialVectorMode: 'dyadic_converge',
      modMatrix: [
        { source: 'dyadic_plv', target: 'stereo_width', depth: -0.55 },
        { source: 'dyadic_plv', target: 'harmonic_bloom', depth: 0.45 },
        { source: 'off', target: 'tape_echo_send', depth: 0 }
      ]
    }
  },
  {
    id: 'chrono_strata_memory',
    label: 'Chrono-Strata Memory',
    subtitle: 'Evolving 10-minute session depth arc, upright piano & shimmer',
    category: 'cosmic',
    tags: ['memory', 'strata', 'arc', 'piano', 'shimmer'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'chamber_nocturne',
      ambientPadLoop: 'upright_piano_chords',
      ambientBassLoop: 'bowed_contrabass',
      ambientMelodyLoop: 'bowed_vibraphone_lead',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.72,
      sessionArc: 'deepen_10m',
      shimmerSend: 0.34,
      modMatrix: [
        { source: 'dist_en', target: 'filter_openness', depth: 0.40 },
        { source: 'off', target: 'harmonic_bloom', depth: 0 },
        { source: 'off', target: 'tape_echo_send', depth: 0 }
      ]
    }
  },
  {
    id: 'solar_wind_choir',
    label: 'Solar Wind Choir',
    subtitle: 'Muted horn choir, glacial air & geomagnetic Kp modulation',
    category: 'cosmic',
    tags: ['solar', 'geomagnetic', 'kp', 'horn', 'choir', 'space'],
    config: {
      ambientMusicEnabled: true,
      ambientMusicStyle: 'cinematic_strings',
      ambientPadLoop: 'muted_horn_choir',
      ambientBassLoop: 'muted_horn_pedal',
      ambientMelodyLoop: 'bowed_vibraphone_lead',
      ambientTextureLoop: 'shimmer_wash',
      ambientMusicVolume: 0.70,
      noiseModel: 'ice_shelf_hum',
      breathVolume: 0.38,
      binauralMode: 'schumann_783',
      binauralDepth: 0.30,
      modMatrix: [
        { source: 'geomagnetic_kp', target: 'tape_echo_send', depth: 0.48 },
        { source: 'geomagnetic_kp', target: 'binaural_shift', depth: -0.35 },
        { source: 'off', target: 'harmonic_bloom', depth: 0 }
      ]
    }
  }
];

export const ALL_SOUND_MIX_PRESETS: readonly SoundMixPreset[] = [
  ...CORE_QUICK_MIX_PRESETS,
  ...CREATIVE_SOUND_MIX_PRESETS
];

export const SOUND_MIX_PRESET_MAP: Record<string, SoundMixPreset> = ALL_SOUND_MIX_PRESETS.reduce(
  (acc, preset) => {
    acc[preset.id] = preset;
    return acc;
  },
  {} as Record<string, SoundMixPreset>
);

export function applyPresetToConfig(
  current: AlienAudioMixerConfig,
  preset: SoundMixPreset
): AlienAudioMixerConfig {
  const preserveVoice = Boolean(current.lockVoiceKey);
  const resetBase: AlienAudioMixerConfig = {
    ...DEFAULT_ALIEN_AUDIO_MIXER_CONFIG,
    masterVolume: current.masterVolume,
    lockVoiceKey: preserveVoice,
    rootPitchHz: preserveVoice ? current.rootPitchHz : DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.rootPitchHz,
    voiceRange: preserveVoice ? current.voiceRange : DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.voiceRange,
    breathSource: current.breathSource,
    modMatrix: EMPTY_MOD_MATRIX
  };
  const nextPartial: Partial<AlienAudioMixerConfig> = {
    ...preset.config,
    activePresetId: preset.id
  };
  if (preserveVoice) {
    delete nextPartial.rootPitchHz;
    delete nextPartial.voiceRange;
  }
  return clampAlienAudioMixerConfig(resetBase, nextPartial);
}

const MATCH_COMPARE_KEYS: readonly (keyof AlienAudioMixerConfig)[] = [
  'ambientMusicEnabled',
  'ambientMusicStyle',
  'ambientPadLoop',
  'ambientBassLoop',
  'ambientMelodyLoop',
  'ambientTextureLoop',
  'noiseModel',
  'droneTimbre',
  'syncTimbre',
  'turnaroundTimbre',
  'heartbeatTimbre',
  'reverbSpace',
  'shimmerSend',
  'echoSyncMode',
  'breathAsymmetry',
  'breathStereoOrbit',
  'sessionArc',
  'harmonicGravity',
  'livingToneEq',
  'binauralMode',
  'temperament',
  'referencePitch',
  'spatialVectorMode',
  'rsaPulseCoupling',
  'reverbDecaySec',
  'tapeEchoFeedback'
];

export function getPresetMatchState(
  config: AlienAudioMixerConfig,
  preset: SoundMixPreset
): 'exact' | 'edited' | 'none' {
  for (const key of MATCH_COMPARE_KEYS) {
    if (key in preset.config) {
      const targetVal = preset.config[key];
      const curVal = config[key];
      if (typeof targetVal === 'number' && typeof curVal === 'number') {
        if (Math.abs(targetVal - curVal) > 0.04) {
          return config.activePresetId === preset.id ? 'edited' : 'none';
        }
      } else if (curVal !== targetVal) {
        return config.activePresetId === preset.id ? 'edited' : 'none';
      }
    }
  }
  if (preset.config.modMatrix && config.modMatrix) {
    for (let i = 0; i < 3; i++) {
      const a = config.modMatrix[i];
      const b = preset.config.modMatrix[i];
      if (!a || !b || a.source !== b.source || a.target !== b.target || Math.abs(a.depth - b.depth) > 0.04) {
        return config.activePresetId === preset.id ? 'edited' : 'none';
      }
    }
  }
  if (preset.config.reverbMix !== undefined && Math.abs(config.reverbMix - preset.config.reverbMix) > 0.06) {
    return config.activePresetId === preset.id ? 'edited' : 'none';
  }
  if (preset.config.noiseModel && preset.config.noiseModel !== 'off' && config.breathVolume <= 0.02) {
    return config.activePresetId === preset.id ? 'edited' : 'none';
  }
  if (preset.config.droneTimbre && preset.config.droneTimbre !== 'off' && config.droneVolume <= 0.02) {
    return config.activePresetId === preset.id ? 'edited' : 'none';
  }
  if (preset.config.syncTimbre && preset.config.syncTimbre !== 'off' && config.syncVolume <= 0.02) {
    return config.activePresetId === preset.id ? 'edited' : 'none';
  }
  if (preset.config.ambientMusicEnabled && config.ambientMusicVolume <= 0.02) {
    return config.activePresetId === preset.id ? 'edited' : 'none';
  }
  return 'exact';
}

const CUSTOM_PRESETS_STORAGE_KEY = 'heart_alien_custom_presets_v1';
const MAX_CUSTOM_PRESETS = 50;

export function loadCustomMixPresets(): CustomMixPreset[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, MAX_CUSTOM_PRESETS)
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim().slice(0, 64)
            : `custom_${idx}_${Date.now()}`,
        label:
          typeof item.label === 'string' && item.label.trim()
            ? item.label.trim().slice(0, 48)
            : `Custom Mix ${idx + 1}`,
        createdAtMs:
          typeof item.createdAtMs === 'number' && Number.isFinite(item.createdAtMs)
            ? item.createdAtMs
            : Date.now(),
        config: clampAlienAudioMixerConfig(
          DEFAULT_ALIEN_AUDIO_MIXER_CONFIG,
          (item.config && typeof item.config === 'object' ? item.config : {}) as Partial<AlienAudioMixerConfig>
        )
      }));
  } catch {
    return [];
  }
}

function persistCustomMixPresets(list: CustomMixPreset[]): void {
  try {
    localStorage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_CUSTOM_PRESETS)));
  } catch {
    // ignore storage quota errors
  }
}

export function saveCustomMixPreset(label: string, config: AlienAudioMixerConfig): CustomMixPreset[] {
  const existing = loadCustomMixPresets();
  const cleanLabel = label.trim().slice(0, 48) || `Custom Mix ${existing.length + 1}`;
  const clamped = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, config);
  const entry: CustomMixPreset = {
    id: `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    label: cleanLabel,
    createdAtMs: Date.now(),
    config: clamped
  };
  const next = [entry, ...existing.filter((p) => p.label.toLowerCase() !== cleanLabel.toLowerCase())].slice(
    0,
    MAX_CUSTOM_PRESETS
  );
  persistCustomMixPresets(next);
  return next;
}

export function deleteCustomMixPreset(id: string): CustomMixPreset[] {
  const next = loadCustomMixPresets().filter((p) => p.id !== id);
  persistCustomMixPresets(next);
  return next;
}

export function exportCustomPresetsJson(presets: readonly CustomMixPreset[]): string {
  return JSON.stringify(
    {
      schema: 'heartapp.soundmix.v1',
      exportedAt: new Date().toISOString(),
      presets
    },
    null,
    2
  );
}

export function parseAndSanitizeImportedPresetsJson(rawText: string): {
  presets: CustomMixPreset[];
  error?: string;
} {
  if (!rawText || typeof rawText !== 'string' || rawText.length > 512_000) {
    return { presets: [], error: 'File is empty or too large.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { presets: [], error: 'Invalid JSON file.' };
  }
  const rawList: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { presets?: unknown[] }).presets)
      ? (parsed as { presets: unknown[] }).presets
      : parsed && typeof parsed === 'object' && 'config' in parsed
        ? [parsed]
        : [];
  if (rawList.length === 0) {
    return { presets: [], error: 'No mix presets found in file.' };
  }
  const sanitized: CustomMixPreset[] = [];
  for (let i = 0; i < Math.min(rawList.length, MAX_CUSTOM_PRESETS); i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawLabel = typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : `Imported Mix ${i + 1}`;
    const rawCfg = (rec.config && typeof rec.config === 'object' ? rec.config : {}) as Partial<AlienAudioMixerConfig>;
    sanitized.push({
      id:
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id.trim().slice(0, 64)
          : `imported_${Date.now().toString(36)}_${i}`,
      label: rawLabel.slice(0, 48),
      createdAtMs:
        typeof rec.createdAtMs === 'number' && Number.isFinite(rec.createdAtMs)
          ? rec.createdAtMs
          : Date.now(),
      config: clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, rawCfg)
    });
  }
  if (sanitized.length === 0) {
    return { presets: [], error: 'No valid preset objects found.' };
  }
  const existing = loadCustomMixPresets();
  const existingLabels = new Set(sanitized.map((p) => p.label.toLowerCase()));
  const merged = [...sanitized, ...existing.filter((p) => !existingLabels.has(p.label.toLowerCase()))].slice(
    0,
    MAX_CUSTOM_PRESETS
  );
  persistCustomMixPresets(merged);
  return { presets: merged };
}
