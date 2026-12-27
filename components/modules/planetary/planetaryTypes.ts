export type LatticeType = 'EARTH' | 'COSMIC' | 'FLOW' | 'INSIGHT' | 'HEART';

export interface HarmonicChannel {
  id: string;
  type: LatticeType;
  name: string;
  freq: number;
  multiplier: number;
  binauralBeat: number;
  defaultVol: number;
}

export interface KickConfig {
  waveType: 'sine' | 'triangle';
  baseFreq: number;
  pitchStart: number;
  pitchDecay: number;
  ampAttack: number;
  ampDecay: number;
  clickLevel: number;
  lpfCutoff: number;
  saturation: number;
}

export interface KickPreset {
  id: string;
  name: string;
  config: KickConfig;
}

export interface ReverbConfig {
  decay: number;
  preDelay: number;
  diffusion: number;
  damping: number;
  modulation: number;
  wetness: number;
}

export interface ReverbPreset {
  id: string;
  name: string;
  config: ReverbConfig;
}

export interface PlanetaryPreset {
  id: string;
  name: string;
  volumes: Record<string, number>;
  mutes: Record<string, boolean>;
  stackMutes?: Record<string, boolean>;
  reverbConfig: ReverbConfig;
  attackTime: number;
  releaseTime: number;
  binauralFreqs: Record<string, number>;
  kickConfig: KickConfig;
  timestamp: number;
}

export const BASE_SCHUMANN_HZ = 7.83;
export const HEADROOM_SCALER = 0.12;

export const LATTICE_META: Record<
  Exclude<LatticeType, 'HEART'>,
  { label: string; band: string; tone: 'heart' | 'heartSoft' | 'breath' | 'neutral'; defaultBeat: number; auditoryNote: string }
> = {
  EARTH: {
    label: 'Earth Schumann',
    band: 'Theta 7.83 Hz (Binaural <=30 Hz)',
    tone: 'heart',
    defaultBeat: 7.83,
    auditoryNote: 'True hard-panned stereo binaural beat on <=440 Hz carrier (bypasses shared reverb).'
  },
  COSMIC: {
    label: 'Cosmic Fifths',
    band: 'Delta 1.57 Hz (Binaural <=30 Hz)',
    tone: 'heartSoft',
    defaultBeat: 1.566,
    auditoryNote: 'True hard-panned stereo binaural beat on <=440 Hz carrier (within superior olivary phase-lock limit).'
  },
  FLOW: {
    label: 'Golden Flow (Phi)',
    band: 'Alpha 9.96 Hz (Binaural <=30 Hz)',
    tone: 'breath',
    defaultBeat: 9.96,
    auditoryNote: 'True hard-panned stereo binaural beat on <=440 Hz carrier (requires headphones).'
  },
  INSIGHT: {
    label: 'Harmonic Overtones',
    band: 'Gamma 39.15 Hz (Isochronic AM >30 Hz)',
    tone: 'neutral',
    defaultBeat: 39.15,
    auditoryNote: 'Uses gentle monaural/isochronic AM above 30 Hz because human binaural phase-locking rolls off above ~30 Hz.'
  }
};

const createChannel = (
  type: Exclude<LatticeType, 'HEART'>,
  index: number,
  freq: number,
  beat: number,
  volCap: number
): HarmonicChannel => ({
  id: `${type}_${index}`,
  type,
  name: `${type} M${index + 1}`,
  freq,
  multiplier: freq / BASE_SCHUMANN_HZ,
  binauralBeat: beat,
  defaultVol: volCap
});

export const SCHUMANN_CHANNELS = [7.83, 14.3, 20.8, 27.3, 33.8].map((f, i) =>
  createChannel('EARTH', i, f, 7.83, 0.8)
);

export const FIFTHS_CHANNELS = Array.from({ length: 5 }, (_, i) =>
  createChannel('COSMIC', i, BASE_SCHUMANN_HZ * Math.pow(1.5, i), 1.566, 0.75)
);

export const PHI_CHANNELS = Array.from({ length: 5 }, (_, i) =>
  createChannel('FLOW', i, BASE_SCHUMANN_HZ * Math.pow(1.61803398875, i), 9.96, 0.5)
);

export const OVERTONE_CHANNELS = Array.from({ length: 5 }, (_, i) =>
  createChannel('INSIGHT', i, BASE_SCHUMANN_HZ * (i + 1), 39.15, 0.4)
);

export const LATTICE_CHANNELS: HarmonicChannel[] = [
  ...SCHUMANN_CHANNELS,
  ...FIFTHS_CHANNELS,
  ...PHI_CHANNELS,
  ...OVERTONE_CHANNELS
];

export const CHANNELS_BY_TYPE: Record<Exclude<LatticeType, 'HEART'>, HarmonicChannel[]> = {
  EARTH: SCHUMANN_CHANNELS,
  COSMIC: FIFTHS_CHANNELS,
  FLOW: PHI_CHANNELS,
  INSIGHT: OVERTONE_CHANNELS
};

export const DEFAULT_KICK_CONFIG: KickConfig = {
  waveType: 'sine',
  baseFreq: 50,
  pitchStart: 150,
  pitchDecay: 0.08,
  ampAttack: 0.005,
  ampDecay: 0.4,
  clickLevel: 0.1,
  lpfCutoff: 1200,
  saturation: 20
};

export const DEFAULT_KICK_PRESETS: KickPreset[] = [
  { id: 'default_kick', name: 'Cardiac Thud', config: { ...DEFAULT_KICK_CONFIG } },
  {
    id: '808_boom',
    name: 'Sub-Harmonic 808',
    config: {
      waveType: 'sine',
      baseFreq: 45,
      pitchStart: 120,
      pitchDecay: 0.15,
      ampAttack: 0.01,
      ampDecay: 0.8,
      clickLevel: 0.05,
      lpfCutoff: 800,
      saturation: 35
    }
  },
  {
    id: 'clicky_tech',
    name: 'Crisp Valve Click',
    config: {
      waveType: 'triangle',
      baseFreq: 55,
      pitchStart: 360,
      pitchDecay: 0.05,
      ampAttack: 0.002,
      ampDecay: 0.22,
      clickLevel: 0.35,
      lpfCutoff: 2800,
      saturation: 10
    }
  },
  {
    id: 'soft_pulse',
    name: 'Soft Diastolic Pulse',
    config: {
      waveType: 'sine',
      baseFreq: 50,
      pitchStart: 62,
      pitchDecay: 0.1,
      ampAttack: 0.04,
      ampDecay: 0.45,
      clickLevel: 0,
      lpfCutoff: 420,
      saturation: 0
    }
  }
];

export const DEFAULT_REVERB_CONFIG: ReverbConfig = {
  decay: 3.5,
  preDelay: 20,
  diffusion: 0.8,
  damping: 4000,
  modulation: 0.2,
  wetness: 0.4
};

export const DEFAULT_REVERB_PRESETS: ReverbPreset[] = [
  { id: 'deep_space', name: 'Deep Cavity', config: { ...DEFAULT_REVERB_CONFIG } },
  {
    id: 'nebula',
    name: 'Ionosphere Hall',
    config: { decay: 7.5, preDelay: 45, diffusion: 1.0, damping: 2200, modulation: 0.55, wetness: 0.6 }
  },
  {
    id: 'small_room',
    name: 'Intimate Chamber',
    config: { decay: 1.2, preDelay: 10, diffusion: 0.6, damping: 8000, modulation: 0.05, wetness: 0.22 }
  },
  {
    id: 'shimmer',
    name: 'Harmonic Air',
    config: { decay: 4.8, preDelay: 25, diffusion: 0.45, damping: 11000, modulation: 0.7, wetness: 0.48 }
  }
];

export const GENTLE_EARTH_PRESET: PlanetaryPreset = {
  id: 'default_gentle_earth',
  name: 'Gentle Earth (Schumann)',
  volumes: {
    HEART_KICK: 0.8,
    EARTH_0: 0.8,
    EARTH_1: 0.6,
    EARTH_2: 0.4,
    EARTH_3: 0.2,
    EARTH_4: 0.1
  },
  mutes: {
    HEART_KICK: false,
    EARTH_0: false,
    EARTH_1: false,
    EARTH_2: false,
    EARTH_3: false,
    EARTH_4: false
  },
  stackMutes: { EARTH: false, HEART: false, COSMIC: true, FLOW: true, INSIGHT: true },
  reverbConfig: DEFAULT_REVERB_CONFIG,
  attackTime: 0.15,
  releaseTime: 0.6,
  binauralFreqs: { EARTH: 7.83, COSMIC: 1.566, FLOW: 9.96, INSIGHT: 39.15, HEART: 0 },
  kickConfig: DEFAULT_KICK_CONFIG,
  timestamp: 0
};
