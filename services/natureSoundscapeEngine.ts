/**
 * Reactive Biofeedback Sample Engine for CC0 / Public Domain Nature & Animal Recordings
 * Drives real acoustic field recordings strictly through the active physiological signals:
 *  - Breath Sound: Dual-deck long-form organic non-repeating looper routed into the Breath filter/gain bus
 *  - Coherence Bed: Dual-deck long-form organic non-repeating looper gated by smoothLock coherence swell
 *  - Sync Chime & Breath Turnaround: Shuffled multi-call one-shot stereo wildlife cues triggered strictly on physiological events
 */

export type AlienNatureBreathModel =
  | 'ocean_surf'
  | 'calm_cove'
  | 'lake_shore'
  | 'gentle_rain'
  | 'garden_rain'
  | 'forest_wind'
  | 'summer_canopy'
  | 'mountain_brook'
  | 'woodland_trickle'
  | 'meadow_stream'
  | 'crackling_hearth'
  | 'rain_thunder'
  | 'kelp_surge'
  | 'ice_shelf_hum'
  | 'alpine_snow_wind'
  | 'desert_night_wind'
  | 'bamboo_fountain'
  | 'canvas_rain'
  | 'distant_thunder_roll';

export type AlienLivingDroneTimbre =
  | 'cat_purr'
  | 'summer_garden'
  | 'garden_breeze'
  | 'stream_birds'
  | 'songbirds'
  | 'night_crickets'
  | 'frogs_pond'
  | 'boreal_dawn_chorus'
  | 'cicada_dusk';

export type AlienWildlifeSyncTimbre =
  | 'whale_song'
  | 'blackbird_song'
  | 'loon_call'
  | 'owl_hoot'
  | 'mourning_dove';

export type AlienWildlifeTurnaroundTimbre =
  | 'blackbird_cue'
  | 'whale_call'
  | 'owl_call'
  | 'loon_turn'
  | 'songbird_cue'
  | 'mourning_dove_cue';

export interface BiofeedbackSampleMeta<T extends string> {
  id: T;
  label: string;
  vibe: string;
  filename: string;
  minCutoffHz?: number;
  maxCutoffHz?: number;
  lpfHz: number;
  wetSend: number;
  gainTrim: number;
  maxHfRatio?: number;
  fadeInSec?: number;
}

export interface SoundscapeLoadingState {
  breath: boolean;
  drone: boolean;
  sync: boolean;
  turnaround: boolean;
}

export const NATURE_BREATH_META: readonly BiofeedbackSampleMeta<AlienNatureBreathModel>[] = [
  {
    id: 'ocean_surf',
    label: 'Ocean Surf',
    vibe: 'Coastal waves swell in on inhale and soften on exhale',
    filename: 'ocean_surf.mp3',
    minCutoffHz: 1650,
    maxCutoffHz: 8400,
    lpfHz: 8400,
    wetSend: 0.16,
    gainTrim: 1.12
  },
  {
    id: 'calm_cove',
    label: 'Calm Cove',
    vibe: 'Gentle pebble-cove swells rise on inhale and settle on exhale',
    filename: 'calm_cove.mp3',
    minCutoffHz: 1750,
    maxCutoffHz: 7600,
    lpfHz: 7600,
    wetSend: 0.18,
    gainTrim: 1.08
  },
  {
    id: 'lake_shore',
    label: 'Lake Shore',
    vibe: 'Soft morning lake water laps in with inhale and calms on exhale',
    filename: 'lake_shore.mp3',
    minCutoffHz: 1850,
    maxCutoffHz: 7800,
    lpfHz: 7800,
    wetSend: 0.18,
    gainTrim: 1.08
  },
  {
    id: 'gentle_rain',
    label: 'Gentle Rain',
    vibe: 'Soft rain rises on inhale and quiets on exhale',
    filename: 'gentle_rain.mp3',
    minCutoffHz: 1950,
    maxCutoffHz: 9000,
    lpfHz: 9000,
    wetSend: 0.14,
    gainTrim: 1.10
  },
  {
    id: 'garden_rain',
    label: 'Garden Rain',
    vibe: 'Delicate rain on garden leaves rises on inhale and quiets on exhale',
    filename: 'garden_rain.mp3',
    minCutoffHz: 2050,
    maxCutoffHz: 8200,
    lpfHz: 8200,
    wetSend: 0.16,
    gainTrim: 1.08
  },
  {
    id: 'forest_wind',
    label: 'Forest Wind',
    vibe: 'Pine breeze lifts as you breathe in and settles on exhale',
    filename: 'forest_wind.mp3',
    minCutoffHz: 1550,
    maxCutoffHz: 7800,
    lpfHz: 7800,
    wetSend: 0.18,
    gainTrim: 1.16
  },
  {
    id: 'summer_canopy',
    label: 'Summer Canopy',
    vibe: 'Soft breeze high in summer leaves swells with your breath',
    filename: 'summer_canopy.mp3',
    minCutoffHz: 1750,
    maxCutoffHz: 7200,
    lpfHz: 7200,
    wetSend: 0.20,
    gainTrim: 1.12
  },
  {
    id: 'mountain_brook',
    label: 'Mountain Brook',
    vibe: 'Flowing creek brightens on inhale and calms on exhale',
    filename: 'mountain_brook.mp3',
    minCutoffHz: 2100,
    maxCutoffHz: 9400,
    lpfHz: 9400,
    wetSend: 0.16,
    gainTrim: 1.08
  },
  {
    id: 'woodland_trickle',
    label: 'Woodland Trickle',
    vibe: 'Delicate mossy forest trickle brightens on inhale and softens on exhale',
    filename: 'woodland_trickle.mp3',
    minCutoffHz: 2100,
    maxCutoffHz: 8200,
    lpfHz: 8200,
    wetSend: 0.20,
    gainTrim: 1.06
  },
  {
    id: 'meadow_stream',
    label: 'Meadow Stream',
    vibe: 'Silky open-meadow brook lifts with inhale and settles on exhale',
    filename: 'meadow_stream.mp3',
    minCutoffHz: 2100,
    maxCutoffHz: 8400,
    lpfHz: 8400,
    wetSend: 0.18,
    gainTrim: 1.06
  },
  {
    id: 'crackling_hearth',
    label: 'Crackling Hearth',
    vibe: 'Warm embers glow up on inhale and settle on exhale',
    filename: 'crackling_hearth.mp3',
    minCutoffHz: 1850,
    maxCutoffHz: 8200,
    lpfHz: 8200,
    wetSend: 0.12,
    gainTrim: 1.08
  },
  {
    id: 'rain_thunder',
    label: 'Rain & Thunder',
    vibe: 'Rain and distant thunder follow your breathing rhythm',
    filename: 'rain_thunder.mp3',
    minCutoffHz: 1750,
    maxCutoffHz: 8600,
    lpfHz: 8600,
    wetSend: 0.20,
    gainTrim: 1.14
  },
  {
    id: 'kelp_surge',
    label: 'Kelp Surge',
    vibe: 'Warm sub-surface ocean swell rises on inhale and settles on exhale',
    filename: 'kelp_surge.mp3',
    minCutoffHz: 1520,
    maxCutoffHz: 3200,
    lpfHz: 3200,
    wetSend: 0.24,
    gainTrim: 1.08
  },
  {
    id: 'ice_shelf_hum',
    label: 'Ice Shelf Hum',
    vibe: 'Deep sub-glacial water column resonance swells softly with breath',
    filename: 'ice_shelf_hum.mp3',
    minCutoffHz: 1520,
    maxCutoffHz: 2800,
    lpfHz: 2800,
    wetSend: 0.26,
    gainTrim: 1.10
  },
  {
    id: 'alpine_snow_wind',
    label: 'Alpine Snow Wind',
    vibe: 'High-altitude ridge breeze lifts on inhale and quiets on exhale',
    filename: 'alpine_snow_wind.mp3',
    minCutoffHz: 1600,
    maxCutoffHz: 6200,
    lpfHz: 6200,
    wetSend: 0.22,
    gainTrim: 1.08
  },
  {
    id: 'desert_night_wind',
    label: 'Desert Night Wind',
    vibe: 'Warm dry canyon air currents swell smoothly with every breath',
    filename: 'desert_night_wind.mp3',
    minCutoffHz: 1600,
    maxCutoffHz: 5800,
    lpfHz: 5800,
    wetSend: 0.20,
    gainTrim: 1.08
  },
  {
    id: 'bamboo_fountain',
    label: 'Bamboo Fountain',
    vibe: 'Rounded courtyard water basin flows upward on inhale and softens on exhale',
    filename: 'bamboo_fountain.mp3',
    minCutoffHz: 1850,
    maxCutoffHz: 7600,
    lpfHz: 7600,
    wetSend: 0.18,
    gainTrim: 1.04
  },
  {
    id: 'canvas_rain',
    label: 'Canvas Rain',
    vibe: 'Warm sheltered rain on canvas swells gently with your breathing',
    filename: 'canvas_rain.mp3',
    minCutoffHz: 1750,
    maxCutoffHz: 6800,
    lpfHz: 6800,
    wetSend: 0.14,
    gainTrim: 1.08
  },
  {
    id: 'distant_thunder_roll',
    label: 'Distant Thunder Roll',
    vibe: 'Low barometric horizon rumble swells gently on inhale and rests on exhale',
    filename: 'distant_thunder_roll.mp3',
    minCutoffHz: 1520,
    maxCutoffHz: 3400,
    lpfHz: 3400,
    wetSend: 0.22,
    gainTrim: 1.12
  }
];

export const LIVING_DRONE_META: readonly BiofeedbackSampleMeta<AlienLivingDroneTimbre>[] = [
  {
    id: 'cat_purr',
    label: 'Cat Purr',
    vibe: 'Warm purring swells smoothly as your heart and breath sync',
    filename: 'cat_purr.mp3',
    lpfHz: 5400,
    wetSend: 0.08,
    gainTrim: 1.05
  },
  {
    id: 'summer_garden',
    label: 'Summer Garden',
    vibe: 'Sunny afternoon garden birdsong blooms gently as heart and breath sync',
    filename: 'summer_garden.mp3',
    lpfHz: 7200,
    wetSend: 0.24,
    gainTrim: 0.88
  },
  {
    id: 'garden_breeze',
    label: 'Garden Breeze',
    vibe: 'Soft summer breeze and distant songbirds rise with coherence',
    filename: 'garden_breeze.mp3',
    lpfHz: 7000,
    wetSend: 0.24,
    gainTrim: 0.90
  },
  {
    id: 'stream_birds',
    label: 'Stream & Soft Birds',
    vibe: 'Gentle trickling creek and distant birds swell as rhythm locks in',
    filename: 'stream_birds.mp3',
    lpfHz: 7600,
    wetSend: 0.22,
    gainTrim: 0.88
  },
  {
    id: 'songbirds',
    label: 'Dawn Songbirds',
    vibe: 'Woodland birdsong blooms as heart-breath rhythm locks in',
    filename: 'songbirds.mp3',
    lpfHz: 6200,
    wetSend: 0.24,
    gainTrim: 0.78
  },
  {
    id: 'night_crickets',
    label: 'Night Crickets',
    vibe: 'Evening crickets grow clearer as your nervous system settles',
    filename: 'night_crickets.mp3',
    lpfHz: 10200,
    wetSend: 0.18,
    gainTrim: 0.90
  },
  {
    id: 'frogs_pond',
    label: 'Pond Frogs',
    vibe: 'Twilight wetland chorus rises with heart-breath coherence',
    filename: 'frogs_pond.mp3',
    lpfHz: 8800,
    wetSend: 0.22,
    gainTrim: 0.96
  },
  {
    id: 'boreal_dawn_chorus',
    label: 'Boreal Dawn Chorus',
    vibe: 'Northern morning birdsong blooms calmly as heart and breath lock',
    filename: 'boreal_dawn_chorus.mp3',
    lpfHz: 5600,
    wetSend: 0.24,
    gainTrim: 0.84
  },
  {
    id: 'cicada_dusk',
    label: 'Cicada Dusk',
    vibe: 'Warm evening meadow chorus settles smoothly as coherence builds',
    filename: 'cicada_dusk.mp3',
    lpfHz: 4400,
    wetSend: 0.20,
    gainTrim: 0.86
  }
];

export const WILDLIFE_SYNC_META: readonly BiofeedbackSampleMeta<AlienWildlifeSyncTimbre>[] = [
  {
    id: 'whale_song',
    label: 'Whale Song',
    vibe: 'Deep, warm humpback hums answer gently when heart and breath sync',
    filename: 'whale_song.mp3',
    lpfHz: 1350,
    wetSend: 0.48,
    gainTrim: 0.88,
    maxHfRatio: 0.24,
    fadeInSec: 0.68
  },
  {
    id: 'blackbird_song',
    label: 'Woodland Blackbird',
    vibe: 'Warm flutelike blackbird phrases answer when heart and breath sync',
    filename: 'woodland_blackbird.mp3',
    lpfHz: 5600,
    wetSend: 0.36,
    gainTrim: 0.84,
    maxHfRatio: 0.58,
    fadeInSec: 0.32
  },
  {
    id: 'loon_call',
    label: 'Lake Loon',
    vibe: 'Serene distant loon wails answer when heart and breath sync',
    filename: 'loon_call.mp3',
    lpfHz: 3200,
    wetSend: 0.42,
    gainTrim: 0.84,
    maxHfRatio: 0.33,
    fadeInSec: 0.45
  },
  {
    id: 'owl_hoot',
    label: 'Night Owl',
    vibe: 'Warm soft owl hoots answer when heart and breath sync',
    filename: 'owl_hoot.mp3',
    lpfHz: 2400,
    wetSend: 0.40,
    gainTrim: 0.86,
    maxHfRatio: 0.20,
    fadeInSec: 0.38
  },
  {
    id: 'mourning_dove',
    label: 'Mourning Dove',
    vibe: 'Soft woodland mourning dove coos answer when heart and breath sync',
    filename: 'mourning_dove_pool.mp3',
    lpfHz: 2300,
    wetSend: 0.38,
    gainTrim: 0.86,
    maxHfRatio: 0.28,
    fadeInSec: 0.36
  }
];

export const WILDLIFE_TURNAROUND_META: readonly BiofeedbackSampleMeta<AlienWildlifeTurnaroundTimbre>[] = [
  {
    id: 'blackbird_cue',
    label: 'Woodland Blackbird',
    vibe: 'Calm flutelike blackbird phrases mark inhale and exhale turns',
    filename: 'woodland_blackbird.mp3',
    lpfHz: 5600,
    wetSend: 0.36,
    gainTrim: 0.84,
    maxHfRatio: 0.58,
    fadeInSec: 0.32
  },
  {
    id: 'whale_call',
    label: 'Whale Call',
    vibe: 'Deep, warm humpback hums gently mark breath turns',
    filename: 'whale_song.mp3',
    lpfHz: 1350,
    wetSend: 0.46,
    gainTrim: 0.84,
    maxHfRatio: 0.24,
    fadeInSec: 0.62
  },
  {
    id: 'owl_call',
    label: 'Night Owl',
    vibe: 'Warm soft owl hoots gently mark inhale and exhale turns',
    filename: 'owl_hoot.mp3',
    lpfHz: 2400,
    wetSend: 0.40,
    gainTrim: 0.86,
    maxHfRatio: 0.20,
    fadeInSec: 0.38
  },
  {
    id: 'loon_turn',
    label: 'Lake Loon',
    vibe: 'Serene distant loon wails gently mark inhale and exhale turns',
    filename: 'loon_call.mp3',
    lpfHz: 3200,
    wetSend: 0.42,
    gainTrim: 0.84,
    maxHfRatio: 0.33,
    fadeInSec: 0.45
  },
  {
    id: 'songbird_cue',
    label: 'Songbird',
    vibe: 'Fresh woodland birdsong marks inhale and exhale turns',
    filename: 'songbirds.mp3',
    lpfHz: 6400,
    wetSend: 0.26,
    gainTrim: 0.78
  },
  {
    id: 'mourning_dove_cue',
    label: 'Mourning Dove',
    vibe: 'Warm soft mourning dove coos mark calm breath turns',
    filename: 'mourning_dove_pool.mp3',
    lpfHz: 2300,
    wetSend: 0.38,
    gainTrim: 0.86,
    maxHfRatio: 0.28,
    fadeInSec: 0.36
  }
];

export const NATURE_BREATH_MAP: Record<AlienNatureBreathModel, BiofeedbackSampleMeta<AlienNatureBreathModel>> =
  NATURE_BREATH_META.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<AlienNatureBreathModel, BiofeedbackSampleMeta<AlienNatureBreathModel>>
  );

export const LIVING_DRONE_MAP: Record<AlienLivingDroneTimbre, BiofeedbackSampleMeta<AlienLivingDroneTimbre>> =
  LIVING_DRONE_META.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<AlienLivingDroneTimbre, BiofeedbackSampleMeta<AlienLivingDroneTimbre>>
  );

export const WILDLIFE_SYNC_MAP: Record<AlienWildlifeSyncTimbre, BiofeedbackSampleMeta<AlienWildlifeSyncTimbre>> =
  WILDLIFE_SYNC_META.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<AlienWildlifeSyncTimbre, BiofeedbackSampleMeta<AlienWildlifeSyncTimbre>>
  );

export const WILDLIFE_TURNAROUND_MAP: Record<
  AlienWildlifeTurnaroundTimbre,
  BiofeedbackSampleMeta<AlienWildlifeTurnaroundTimbre>
> = WILDLIFE_TURNAROUND_META.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<AlienWildlifeTurnaroundTimbre, BiofeedbackSampleMeta<AlienWildlifeTurnaroundTimbre>>
);

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

/**
 * Resolves static audio asset URLs safely against the deployed base URL (e.g. GitHub Pages `/The-Heart-App/`).
 */
export function resolveSoundscapeAssetUrl(filename: string, baseOverride?: string): string {
  if (!filename) return '';
  const rawBase =
    baseOverride ?? (typeof document !== 'undefined' && document.baseURI ? document.baseURI : '');
  if (rawBase) {
    try {
      const normalized =
        rawBase.endsWith('/') || /\.html?($|[?#])/i.test(rawBase) ? rawBase : `${rawBase}/`;
      return new URL(`audio/soundscapes/${filename}`, normalized).toString();
    } catch {
      // fall through
    }
  }
  return `/audio/soundscapes/${filename}`;
}

/**
 * Strips MP3 encoder priming/padding silence so dual-deck looping never hits empty frames.
 */
export function computeTrimmedLoopBounds(
  samples: Float32Array,
  sampleRate: number,
  threshold = 0.001
): { startSec: number; endSec: number } {
  const sr = Math.max(8000, sampleRate || 44100);
  const len = samples.length;
  if (len === 0) return { startSec: 0, endSec: 0 };

  let first = -1;
  for (let i = 0; i < len; i++) {
    if (Math.abs(samples[i]) >= threshold) {
      first = i;
      break;
    }
  }
  let last = -1;
  for (let i = len - 1; i >= 0; i--) {
    if (Math.abs(samples[i]) >= threshold) {
      last = i;
      break;
    }
  }

  if (first === -1 || last <= first) {
    return { startSec: 0, endSec: len / sr };
  }

  const startSec = first / sr;
  const endSec = (last + 1) / sr;
  if (endSec - startSec < 0.25) {
    return { startSec: 0, endSec: len / sr };
  }
  return { startSec, endSec };
}

function buildCosineHalfCurve(fadeIn: boolean, steps = 64): Float32Array {
  const arr = new Float32Array(steps);
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    arr[i] = fadeIn ? Math.sin(t * Math.PI * 0.5) : Math.cos(t * Math.PI * 0.5);
  }
  return arr;
}

const CURVE_FADE_IN = buildCosineHalfCurve(true);
const CURVE_FADE_OUT = buildCosineHalfCurve(false);

interface ScheduledDeck {
  src: AudioBufferSourceNode;
  gain: GainNode;
  endAt: number;
}

export interface CallWindow {
  startSec: number;
  durSec: number;
  gainScale?: number;
}

interface ActiveCueVoice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  stopAt: number;
}

interface LoopSlotState {
  slot: 'breath' | 'drone';
  filename: string | null;
  buffer: AudioBuffer | null;
  trimStartSec: number;
  trimEndSec: number;
  lastStartSec: number | null;
  rngSeed: number;
  lastPanSign: number;
  decks: ScheduledDeck[];
  loadSeq: number;
  abort: AbortController | null;
  outputNode: AudioNode | null;
}

interface CueSlotState {
  slot: 'sync' | 'turnaround';
  filename: string | null;
  maxHfRatio?: number;
  buffer: AudioBuffer | null;
  windows: CallWindow[];
  bag: number[];
  lastWindowIdx: number;
  lastPanSign: number;
  stepSeed: number;
  loadSeq: number;
  abort: AbortController | null;
  activeVoice: ActiveCueVoice | null;
}

function nextLcg01(seed: number): { rand: number; nextSeed: number } {
  const nextSeed = (Math.imul(seed >>> 0, 1664525) + 1013904223) >>> 0;
  return { rand: nextSeed / 4294967296, nextSeed };
}

/**
 * Picks a non-repeating start offset within [trimStartSec, trimEndSec - spanSec]
 * guaranteed to jump away from the previously played offset so continuous beds never loop identically.
 */
export function pickNextNonRepeatingOffset(
  trimStartSec: number,
  trimEndSec: number,
  spanSec: number,
  lastStartSec: number | null,
  rand01: number
): number {
  const usable = Math.max(0.5, trimEndSec - trimStartSec);
  const maxOffsetSpan = usable - spanSec;
  if (maxOffsetSpan <= 2.0) {
    return trimStartSec;
  }

  const u = clamp(rand01, 0, 0.999999);
  if (lastStartSec === null || !Number.isFinite(lastStartSec)) {
    return trimStartSec + u * maxOffsetSpan;
  }

  const minJump = Math.min(maxOffsetSpan * 0.42, Math.max(4.0, usable * 0.22));
  const jumpRange = Math.max(0.01, maxOffsetSpan - 2 * minJump);
  const relLast = clamp(lastStartSec - trimStartSec, 0, maxOffsetSpan);
  const nextRel = (relLast + minJump + u * jumpRange) % maxOffsetSpan;
  return trimStartSec + nextRel;
}

/**
 * Draws the next cue index from a Fisher-Yates shuffle bag so every distinct wildlife call
 * is heard once before any repeats, with zero back-to-back repeats across bag refills.
 */
export function drawFromShuffleBag(
  total: number,
  bag: number[],
  lastIdx: number,
  nextRand: () => number
): { idx: number; nextBag: number[] } {
  if (total <= 1) {
    return { idx: 0, nextBag: [] };
  }

  let work = bag.filter((i) => Number.isInteger(i) && i >= 0 && i < total);
  if (work.length === 0) {
    work = Array.from({ length: total }, (_, i) => i);
    for (let i = work.length - 1; i > 0; i--) {
      const j = Math.floor(clamp(nextRand(), 0, 0.999999) * (i + 1));
      const tmp = work[i];
      work[i] = work[j];
      work[j] = tmp;
    }
    if (work[work.length - 1] === lastIdx) {
      const tmp = work[0];
      work[0] = work[work.length - 1];
      work[work.length - 1] = tmp;
    }
  }

  const idx = work.pop() as number;
  return { idx, nextBag: work };
}

/**
 * Detects discrete silence-separated vocalization islands first (returning every distinct call
 * rather than arbitrary timestamps); falls back to wide multi-window sampling on continuous chorus files.
 */
export function extractCallWindows(
  buf: Pick<AudioBuffer, 'sampleRate' | 'numberOfChannels' | 'getChannelData'>,
  trimStartSec: number,
  trimEndSec: number,
  targetDurSec: number,
  maxHfRatio?: number
): CallWindow[] {
  const sr = Math.max(8000, buf.sampleRate || 44100);
  const ch0 = buf.getChannelData(0);
  const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
  const usable = Math.max(0.5, trimEndSec - trimStartSec);
  if (usable <= Math.max(targetDurSec, 2.0) + 1.0) {
    return [{ startSec: trimStartSec, durSec: usable }];
  }

  const frameSec = 0.05;
  const frameLen = Math.max(128, Math.floor(sr * frameSec));
  const iStart = Math.max(0, Math.floor(trimStartSec * sr));
  const iEnd = Math.min(ch0.length, Math.floor(trimEndSec * sr));
  const frameRms: number[] = [];
  let peakRms = 0;

  for (let pos = iStart; pos < iEnd; pos += frameLen) {
    const end = Math.min(iEnd, pos + frameLen);
    const n = Math.max(1, end - pos);
    let sumSq = 0;
    for (let i = pos; i < end; i++) {
      const s0 = ch0[i];
      const s = ch1 ? (Math.abs(ch1[i]) > Math.abs(s0) ? ch1[i] : s0) : s0;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / n);
    if (rms > peakRms) peakRms = rms;
    frameRms.push(rms);
  }

  const threshold = Math.max(0.010, peakRms * 0.055);
  const rawIslands: { fStart: number; fEnd: number }[] = [];
  let inActive = false;
  let curStart = 0;

  for (let f = 0; f < frameRms.length; f++) {
    if (frameRms[f] >= threshold) {
      if (!inActive) {
        inActive = true;
        curStart = f;
      }
    } else if (inActive) {
      rawIslands.push({ fStart: curStart, fEnd: f });
      inActive = false;
    }
  }
  if (inActive) {
    rawIslands.push({ fStart: curStart, fEnd: frameRms.length });
  }

  const maxGapFrames = Math.round(0.55 / frameSec);
  const merged: { fStart: number; fEnd: number }[] = [];
  for (const isl of rawIslands) {
    const prev = merged[merged.length - 1];
    if (prev && isl.fStart - prev.fEnd <= maxGapFrames) {
      prev.fEnd = isl.fEnd;
    } else {
      merged.push({ ...isl });
    }
  }

  const minIslandSec = 0.45;
  const maxIslandCap = targetDurSec >= 4.5 ? 7.5 : 5.2;
  const stride = Math.max(1, Math.round(sr / 16000));
  const candidateIslands: { startSec: number; durSec: number; hfNorm16k: number; winRms: number }[] = [];

  for (const m of merged) {
    const rawDur = (m.fEnd - m.fStart) * frameSec;
    if (rawDur < minIslandSec) continue;
    const startSec = Math.max(trimStartSec, iStart / sr + m.fStart * frameSec - 0.08);
    const endSec = Math.min(trimEndSec, iStart / sr + m.fEnd * frameSec + 0.22);
    const durSec = Math.min(maxIslandCap, Math.max(0.85, endSec - startSec));

    const w0 = Math.max(0, Math.floor(startSec * sr));
    const w1 = Math.min(ch0.length, Math.floor((startSec + durSec) * sr));
    let sigE = 0;
    let diffE = 0;
    let count = 0;
    for (let i = w0 + stride; i < w1; i += stride) {
      const a = ch0[i];
      const b = ch0[i - stride];
      sigE += a * a;
      const d = a - b;
      diffE += d * d;
      count++;
    }
    const winRms = count > 0 ? Math.sqrt(sigE / count) : 0.05;
    const hfNorm16k =
      sigE > 1e-9 ? Math.sqrt(diffE / sigE) * (sr / (16000 * stride)) : 0;

    candidateIslands.push({ startSec, durSec, hfNorm16k, winRms });
  }

  let kept = candidateIslands;
  if (typeof maxHfRatio === 'number' && Number.isFinite(maxHfRatio) && candidateIslands.length >= 2) {
    const warm = candidateIslands.filter((isl) => isl.hfNorm16k <= maxHfRatio);
    kept =
      warm.length >= 2
        ? warm
        : [...candidateIslands]
            .sort((a, b) => a.hfNorm16k - b.hfNorm16k)
            .slice(0, Math.min(4, candidateIslands.length));
  }

  if (kept.length >= 4 || (maxHfRatio !== undefined && kept.length >= 2)) {
    const sortedRms = kept.map((k) => k.winRms).sort((a, b) => a - b);
    const medianRms = sortedRms[Math.floor(sortedRms.length / 2)] || 0.05;
    return kept.map((k) => ({
      startSec: k.startSec,
      durSec: k.durSec,
      gainScale: clamp(medianRms / Math.max(0.005, k.winRms), 0.55, 1.30)
    }));
  }

  // Fallback for continuous texture choruses (e.g., dense woodland songbirds with no long silences)
  const slotDur = Math.max(2.6, Math.min(targetDurSec, 4.4));
  const count = Math.min(16, Math.max(4, Math.floor(usable / (slotDur + 0.35))));
  const step = count > 1 ? Math.max(slotDur * 0.85, (usable - slotDur) / (count - 1)) : usable;
  const windows: CallWindow[] = [];

  for (let idx = 0; idx < count; idx++) {
    const startSec = trimStartSec + idx * step;
    if (startSec + 1.0 >= trimEndSec) break;
    const durSec = Math.min(slotDur, trimEndSec - startSec);
    const i0 = Math.floor(startSec * sr);
    const i1 = Math.min(ch0.length, Math.floor((startSec + durSec) * sr));
    let peak = 0;
    for (let i = i0; i < i1; i += 16) {
      const a = Math.abs(ch0[i]);
      if (a > peak) peak = a;
    }
    if (peak >= 0.015 || windows.length === 0) {
      windows.push({ startSec, durSec });
    }
  }

  return windows.length > 0 ? windows : [{ startSec: trimStartSec, durSec: Math.min(targetDurSec, usable) }];
}

export class BiofeedbackSampleEngine {
  private ctx: AudioContext | null = null;
  private safetyBus: AudioNode | null = null;
  private wetBus: AudioNode | null = null;
  private watchdogId: ReturnType<typeof setInterval> | null = null;

  private rawBytesCache = new Map<string, ArrayBuffer>();
  private decodedCache = new Map<string, AudioBuffer>();

  // Living coherence drone bus (cat_purr / songbirds / night_crickets / frogs_pond)
  private livingLpf: BiquadFilterNode | null = null;
  private livingGain: GainNode | null = null;
  private livingWetSend: GainNode | null = null;

  private breathSlot: LoopSlotState = {
    slot: 'breath',
    filename: null,
    buffer: null,
    trimStartSec: 0,
    trimEndSec: 0,
    lastStartSec: null,
    rngSeed: 0x1a2b3c4d,
    lastPanSign: 1,
    decks: [],
    loadSeq: 0,
    abort: null,
    outputNode: null
  };

  private droneSlot: LoopSlotState = {
    slot: 'drone',
    filename: null,
    buffer: null,
    trimStartSec: 0,
    trimEndSec: 0,
    lastStartSec: null,
    rngSeed: 0x5e6f7a8b,
    lastPanSign: -1,
    decks: [],
    loadSeq: 0,
    abort: null,
    outputNode: null
  };

  private syncCueSlot: CueSlotState = {
    slot: 'sync',
    filename: null,
    maxHfRatio: undefined,
    buffer: null,
    windows: [],
    bag: [],
    lastWindowIdx: -1,
    lastPanSign: 1,
    stepSeed: 0x31415926,
    loadSeq: 0,
    abort: null,
    activeVoice: null
  };

  private turnaroundCueSlot: CueSlotState = {
    slot: 'turnaround',
    filename: null,
    maxHfRatio: undefined,
    buffer: null,
    windows: [],
    bag: [],
    lastWindowIdx: -1,
    lastPanSign: -1,
    stepSeed: 0x27182818,
    loadSeq: 0,
    abort: null,
    activeVoice: null
  };

  private loadingState: SoundscapeLoadingState = {
    breath: false,
    drone: false,
    sync: false,
    turnaround: false
  };
  private loadingListeners = new Set<(state: SoundscapeLoadingState) => void>();
  private cleanupsByCtx = new Map<AudioContext, Set<() => void>>();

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

  public releaseContext(ctx: AudioContext): void {
    const set = this.cleanupsByCtx.get(ctx);
    if (!set) return;
    this.cleanupsByCtx.delete(ctx);
    set.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
  }

  getLoadingState(): SoundscapeLoadingState {
    return { ...this.loadingState };
  }

  subscribeStatus(fn: (state: SoundscapeLoadingState) => void): () => void {
    this.loadingListeners.add(fn);
    fn({ ...this.loadingState });
    return () => {
      this.loadingListeners.delete(fn);
    };
  }

  private setSlotLoading(slot: keyof SoundscapeLoadingState, loading: boolean) {
    if (this.loadingState[slot] === loading) return;
    this.loadingState = { ...this.loadingState, [slot]: loading };
    const snap = { ...this.loadingState };
    this.loadingListeners.forEach((fn) => fn(snap));
  }

  attach(ctx: AudioContext, breathInputNode: AudioNode, safetyBus: AudioNode, wetBus: AudioNode) {
    this.ctx = ctx;
    this.safetyBus = safetyBus;
    this.wetBus = wetBus;
    this.breathSlot.outputNode = breathInputNode;

    const now = ctx.currentTime;
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(8400, now);
    lpf.Q.setValueAtTime(-3.0103, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);

    const wetSend = ctx.createGain();
    wetSend.gain.setValueAtTime(0.18, now);

    lpf.connect(g);
    g.connect(safetyBus);
    g.connect(wetSend);
    wetSend.connect(wetBus);

    this.livingLpf = lpf;
    this.livingGain = g;
    this.livingWetSend = wetSend;
    this.droneSlot.outputNode = lpf;
    this.registerCleanup(ctx, () => {
      try {
        lpf.disconnect();
        g.disconnect();
        wetSend.disconnect();
      } catch {
        // ignore
      }
    });

    if (this.watchdogId !== null) clearInterval(this.watchdogId);
    this.watchdogId = setInterval(() => {
      if (this.ctx && this.ctx.state === 'running') {
        this.tick(this.ctx.currentTime);
      }
    }, 1000);
  }

  detach() {
    if (this.watchdogId !== null) {
      clearInterval(this.watchdogId);
      this.watchdogId = null;
    }

    this.clearLoopSlot(this.breathSlot, 0.08);
    this.clearLoopSlot(this.droneSlot, 0.08);
    this.clearCueSlot(this.syncCueSlot);
    this.clearCueSlot(this.turnaroundCueSlot);
    try {
      this.livingLpf?.disconnect();
      this.livingGain?.disconnect();
      this.livingWetSend?.disconnect();
    } catch {
      // ignore
    }

    this.breathSlot.outputNode = null;
    this.droneSlot.outputNode = null;
    this.livingLpf = null;
    this.livingGain = null;
    this.livingWetSend = null;

    this.decodedCache.clear();
    this.ctx = null;
    this.safetyBus = null;
    this.wetBus = null;
  }

  /** Lets go of every recording but these. Decoded audio is large, about 25 MB a minute. */
  keepOnly(filenames: readonly string[]) {
    for (const cache of [this.decodedCache, this.rawBytesCache]) {
      for (const name of [...cache.keys()]) if (!filenames.includes(name)) cache.delete(name);
    }
  }

  setBreathTrack(filename: string | null) {
    this.syncLoopSlot(this.breathSlot, filename);
  }

  setLivingDroneTrack(filename: string | null) {
    this.syncLoopSlot(this.droneSlot, filename);
  }

  setLivingDroneGain(now: number, targetGain: number, tau: number, cutoffHz: number, wetSend = 0.18) {
    if (!this.livingGain || !this.livingLpf || !this.livingWetSend) return;
    this.livingLpf.frequency.setTargetAtTime(clamp(cutoffHz, 260, 11500), now, 0.14);
    this.livingWetSend.gain.setTargetAtTime(clamp(wetSend, 0, 0.5), now, 0.14);
    this.livingGain.gain.setTargetAtTime(Math.max(0.0001, targetGain), now, tau);
  }

  preloadCue(slot: 'sync' | 'turnaround', filename: string | null, maxHfRatio?: number) {
    const st = slot === 'sync' ? this.syncCueSlot : this.turnaroundCueSlot;
    if (!filename) {
      this.clearCueSlot(st);
      return;
    }
    if (
      st.filename === filename &&
      st.maxHfRatio === maxHfRatio &&
      (st.buffer !== null || st.abort !== null)
    ) {
      return;
    }
    this.clearCueSlot(st);
    st.filename = filename;
    st.maxHfRatio = maxHfRatio;
    if (!this.ctx) return;

    const seq = st.loadSeq;
    const targetDur = slot === 'sync' ? 5.6 : 2.8;
    const cached = this.decodedCache.get(filename);
    if (cached && cached.sampleRate === this.ctx.sampleRate) {
      this.populateCueBuffer(st, cached, targetDur, maxHfRatio);
      return;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    st.abort = controller;
    this.setSlotLoading(slot, true);

    void this.fetchAndDecode(filename, controller?.signal)
      .then((buf) => {
        if (st.loadSeq !== seq || !this.ctx || !buf) return;
        st.abort = null;
        this.setSlotLoading(slot, false);
        this.populateCueBuffer(st, buf, targetDur, maxHfRatio);
      })
      .catch(() => {
        if (st.loadSeq === seq) {
          st.abort = null;
          this.setSlotLoading(slot, false);
        }
      });
  }

  playOneShotCue(
    slot: 'sync' | 'turnaround',
    filename: string,
    peakGain: number,
    opts: {
      lpfHz: number;
      wetSend: number;
      pan?: number;
      cueContext?: 'crest' | 'trough' | 'sync';
      maxHfRatio?: number;
      fadeInSec?: number;
    }
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || peakGain <= 0.001) return;
    const st = slot === 'sync' ? this.syncCueSlot : this.turnaroundCueSlot;
    const targetDur = slot === 'sync' ? 5.6 : 3.4;

    if (st.filename !== filename) {
      this.clearCueSlot(st);
      st.filename = filename;
      st.maxHfRatio = opts.maxHfRatio;
    } else if (
      st.buffer &&
      st.maxHfRatio !== opts.maxHfRatio &&
      st.buffer.sampleRate === this.ctx.sampleRate
    ) {
      this.populateCueBuffer(st, st.buffer, targetDur, opts.maxHfRatio);
    }

    if (st.buffer && st.windows.length > 0 && st.buffer.sampleRate === this.ctx.sampleRate) {
      this.fireCueWindow(st, peakGain, opts);
      return;
    }

    // Not cached yet (e.g., immediate Test click right after choosing Whale Song) -> load & play once ready
    const cached = this.decodedCache.get(filename);
    if (cached && cached.sampleRate === this.ctx.sampleRate) {
      this.populateCueBuffer(st, cached, targetDur, opts.maxHfRatio);
      this.fireCueWindow(st, peakGain, opts);
      return;
    }

    if (st.abort) return; // Fetch already in flight; update or retry won't stampede
    const seq = st.loadSeq;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    st.abort = controller;
    this.setSlotLoading(slot, true);

    void this.fetchAndDecode(filename, controller?.signal)
      .then((buf) => {
        if (st.loadSeq !== seq || !this.ctx || !buf) return;
        st.abort = null;
        this.setSlotLoading(slot, false);
        this.populateCueBuffer(st, buf, targetDur, opts.maxHfRatio);
        this.fireCueWindow(st, peakGain, opts);
      })
      .catch(() => {
        if (st.loadSeq === seq) {
          st.abort = null;
          this.setSlotLoading(slot, false);
        }
      });
  }

  tick(now: number) {
    if (!this.ctx) return;
    this.tickLoopSlot(this.breathSlot, now);
    this.tickLoopSlot(this.droneSlot, now);
  }

  private async fetchAndDecode(filename: string, signal?: AbortSignal): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    const cachedDecoded = this.decodedCache.get(filename);
    if (cachedDecoded && cachedDecoded.sampleRate === this.ctx.sampleRate) {
      return cachedDecoded;
    }

    let compressed = this.rawBytesCache.get(filename);
    if (!compressed) {
      const url = resolveSoundscapeAssetUrl(filename);
      const resp = await fetch(url, signal ? { signal } : undefined);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} loading ${filename}`);
      }
      compressed = await resp.arrayBuffer();
      this.rawBytesCache.set(filename, compressed);
    }

    if (!this.ctx) return null;
    const buf = await this.ctx.decodeAudioData(compressed.slice(0));
    this.decodedCache.set(filename, buf);
    return buf;
  }

  private clearLoopSlot(st: LoopSlotState, fadeSec: number) {
    st.loadSeq += 1;
    if (st.abort) {
      try {
        st.abort.abort();
      } catch {
        // ignore
      }
      st.abort = null;
    }
    st.filename = null;
    st.buffer = null;
    st.lastStartSec = null;
    this.setSlotLoading(st.slot, false);

    const now = this.ctx?.currentTime ?? 0;
    const decks = st.decks.splice(0, st.decks.length);
    for (const d of decks) {
      try {
        if (typeof (d.gain.gain as any).cancelAndHoldAtTime === 'function') {
          (d.gain.gain as any).cancelAndHoldAtTime(now);
        } else {
          d.gain.gain.cancelScheduledValues(now);
        }
        d.gain.gain.setTargetAtTime(0.0001, now, Math.max(0.02, fadeSec * 0.35));
      } catch {
        // ignore overlapping curve param error so src.stop() always executes
      }
      try {
        d.src.stop(now + fadeSec + 0.08);
      } catch {
        // ignore already stopped
      }
    }
  }

  private clearCueSlot(st: CueSlotState) {
    st.loadSeq += 1;
    if (st.abort) {
      try {
        st.abort.abort();
      } catch {
        // ignore
      }
      st.abort = null;
    }
    const now = this.ctx?.currentTime ?? 0;
    if (st.activeVoice && st.activeVoice.stopAt > now) {
      const voice = st.activeVoice;
      try {
        if (typeof (voice.gain.gain as any).cancelAndHoldAtTime === 'function') {
          (voice.gain.gain as any).cancelAndHoldAtTime(now);
        } else {
          voice.gain.gain.cancelScheduledValues(now);
        }
        voice.gain.gain.setTargetAtTime(0.0001, now, 0.06);
      } catch {
        // ignore overlapping curve param error so src.stop() always executes
      }
      try {
        voice.src.stop(now + 0.24);
      } catch {
        // ignore already stopped
      }
    }
    st.activeVoice = null;
    st.filename = null;
    st.maxHfRatio = undefined;
    st.buffer = null;
    st.windows = [];
    st.bag = [];
    st.lastWindowIdx = -1;
    this.setSlotLoading(st.slot, false);
  }

  private syncLoopSlot(st: LoopSlotState, filename: string | null) {
    if (!filename) {
      if (st.filename !== null || st.decks.length > 0 || st.abort !== null) {
        this.clearLoopSlot(st, 0.22);
      }
      return;
    }

    if (st.filename === filename && (st.buffer !== null || st.abort !== null)) {
      return;
    }

    this.clearLoopSlot(st, 0.22);
    st.filename = filename;
    if (!this.ctx || !st.outputNode) return;

    const seq = st.loadSeq;
    const cached = this.decodedCache.get(filename);
    if (cached && cached.sampleRate === this.ctx.sampleRate) {
      this.activateLoopBuffer(st, cached);
      return;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    st.abort = controller;
    this.setSlotLoading(st.slot, true);

    void this.fetchAndDecode(filename, controller?.signal)
      .then((buf) => {
        if (st.loadSeq !== seq || !this.ctx || !buf) return;
        st.abort = null;
        this.setSlotLoading(st.slot, false);
        this.activateLoopBuffer(st, buf);
      })
      .catch(() => {
        if (st.loadSeq === seq) {
          st.abort = null;
          this.setSlotLoading(st.slot, false);
        }
      });
  }

  private activateLoopBuffer(st: LoopSlotState, buf: AudioBuffer) {
    if (!this.ctx || !st.outputNode) return;
    const bounds = computeTrimmedLoopBounds(buf.getChannelData(0), buf.sampleRate);
    st.buffer = buf;
    st.trimStartSec = bounds.startSec;
    st.trimEndSec = bounds.endSec;
    st.lastStartSec = null;
    this.scheduleNextLoopDeck(st, this.ctx.currentTime, 0.45);
  }

  private tickLoopSlot(st: LoopSlotState, now: number) {
    if (!this.ctx || !st.buffer || !st.filename) return;
    st.decks = st.decks.filter((d) => d.endAt > now - 0.5);

    const usableDur = Math.max(1.0, st.trimEndSec - st.trimStartSec);
    const crossfadeSec = Math.min(5.2, Math.max(2.0, usableDur * 0.24));

    if (st.decks.length === 0) {
      this.scheduleNextLoopDeck(st, now, 0.45);
      return;
    }

    const latest = st.decks[st.decks.length - 1];
    const nextStartAt = latest.endAt - crossfadeSec;
    if (nextStartAt <= now + 4.2 && nextStartAt > now - 0.35) {
      this.scheduleNextLoopDeck(st, Math.max(now, nextStartAt), crossfadeSec);
    }
  }

  private scheduleNextLoopDeck(st: LoopSlotState, atTime: number, crossfadeSec: number) {
    if (!this.ctx || !st.buffer || !st.outputNode) return;
    const usable = Math.max(1.0, st.trimEndSec - st.trimStartSec);

    const r1 = nextLcg01(st.rngSeed);
    const r2 = nextLcg01(r1.nextSeed);
    const r3 = nextLcg01(r2.nextSeed);
    const r4 = nextLcg01(r3.nextSeed);
    st.rngSeed = r4.nextSeed;

    // For long-form 60-90 s beds, play randomized non-overlapping 22-34 s organic passages
    const spanSec = usable > 36 ? clamp(22 + r1.rand * 12, 18, usable * 0.52) : usable;
    const startSec = pickNextNonRepeatingOffset(
      st.trimStartSec,
      st.trimEndSec,
      spanSec,
      st.lastStartSec,
      r2.rand
    );
    st.lastStartSec = startSec;

    const isPurr = st.filename?.includes('cat_purr') ?? false;
    const rate = isPurr ? 0.994 + r3.rand * 0.012 : 0.988 + r3.rand * 0.024;
    const realDur = spanSec / rate;
    const fadeSec = Math.min(crossfadeSec, realDur * 0.32);

    const src = this.ctx.createBufferSource();
    src.buffer = st.buffer;
    src.playbackRate.setValueAtTime(rate, atTime);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, atTime);
    g.gain.setValueCurveAtTime(CURVE_FADE_IN, atTime, fadeSec);
    g.gain.setValueCurveAtTime(
      CURVE_FADE_OUT,
      Math.max(atTime + fadeSec + 0.05, atTime + realDur - fadeSec),
      fadeSec
    );

    st.lastPanSign = -st.lastPanSign;
    const pan = st.lastPanSign * (0.04 + r4.rand * 0.07);
    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, atTime);

    src.connect(g);
    g.connect(panner);
    panner.connect(st.outputNode);

    st.decks.push({ src, gain: g, endAt: atTime + realDur });

    const deckCtx = this.ctx;
    let cleaned = false;
    let unregister: (() => void) | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      unregister?.();
      try {
        src.disconnect();
        g.disconnect();
        panner.disconnect();
      } catch {
        // ignore
      }
    };
    unregister = this.registerCleanup(deckCtx, cleanup);
    src.onended = cleanup;
    src.start(atTime, startSec, spanSec);
  }

  private populateCueBuffer(
    st: CueSlotState,
    buf: AudioBuffer,
    targetDur: number,
    maxHfRatio?: number
  ) {
    const bounds = computeTrimmedLoopBounds(buf.getChannelData(0), buf.sampleRate);
    st.buffer = buf;
    st.maxHfRatio = maxHfRatio;
    st.windows = extractCallWindows(buf, bounds.startSec, bounds.endSec, targetDur, maxHfRatio);
    st.bag = [];
    st.lastWindowIdx = -1;
  }

  private fireCueWindow(
    st: CueSlotState,
    peakGain: number,
    opts: {
      lpfHz: number;
      wetSend: number;
      pan?: number;
      cueContext?: 'crest' | 'trough' | 'sync';
      maxHfRatio?: number;
      fadeInSec?: number;
    }
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || !st.buffer || st.windows.length === 0) return;

    const draw = drawFromShuffleBag(st.windows.length, st.bag, st.lastWindowIdx, () => {
      const r = nextLcg01(st.stepSeed);
      st.stepSeed = r.nextSeed;
      return r.rand;
    });
    st.bag = draw.nextBag;
    st.lastWindowIdx = draw.idx;
    const win = st.windows[draw.idx];

    const r1 = nextLcg01(st.stepSeed);
    const r2 = nextLcg01(r1.nextSeed);
    const r3 = nextLcg01(r2.nextSeed);
    const r4 = nextLcg01(r3.nextSeed);
    st.stepSeed = r4.nextSeed;

    st.lastPanSign = -st.lastPanSign;
    const pan = opts.pan ?? st.lastPanSign * (0.16 + r1.rand * 0.28);

    const rateNudge =
      opts.cueContext === 'crest' ? 0.012 : opts.cueContext === 'trough' ? -0.012 : 0;
    const rate = clamp(0.97 + r2.rand * 0.06 + rateNudge, 0.94, 1.05);
    const variedLpf = clamp(opts.lpfHz * (0.88 + r3.rand * 0.22), 600, 11500);
    const variedWet = clamp(opts.wetSend + (r4.rand - 0.5) * 0.08, 0.05, 0.55);

    const now = this.ctx.currentTime;
    if (st.activeVoice && st.activeVoice.stopAt > now + 0.05) {
      const prevVoice = st.activeVoice;
      try {
        if (typeof (prevVoice.gain.gain as any).cancelAndHoldAtTime === 'function') {
          (prevVoice.gain.gain as any).cancelAndHoldAtTime(now);
        } else {
          prevVoice.gain.gain.cancelScheduledValues(now);
        }
        prevVoice.gain.gain.setTargetAtTime(0.0001, now, 0.07);
      } catch {
        // ignore overlapping curve param error so src.stop() always executes
      }
      try {
        prevVoice.src.stop(now + 0.28);
      } catch {
        // ignore already stopped
      }
      st.activeVoice = null;
    }

    const realDur = Math.max(0.85, win.durSec / rate);
    const targetFadeIn = opts.fadeInSec ?? (st.slot === 'sync' ? 0.38 : 0.24);
    const fadeIn = Math.min(targetFadeIn, realDur * 0.34);
    const fadeOut = Math.min(st.slot === 'sync' ? 0.85 : 0.56, realDur * 0.38);

    const src = this.ctx.createBufferSource();
    src.buffer = st.buffer;
    src.playbackRate.setValueAtTime(rate, now);

    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(variedLpf, now);
    lpf.Q.setValueAtTime(-3.0103, now);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.setValueCurveAtTime(CURVE_FADE_IN, now, fadeIn);
    g.gain.setValueCurveAtTime(CURVE_FADE_OUT, Math.max(now + fadeIn + 0.02, now + realDur - fadeOut), fadeOut);

    const effectivePeak = clamp(peakGain * (win.gainScale ?? 1.0), 0.0001, 1.0);
    const levelGain = this.ctx.createGain();
    levelGain.gain.setValueAtTime(effectivePeak, now);

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -0.75, 0.75), now);

    const wetG = this.ctx.createGain();
    wetG.gain.setValueAtTime(variedWet, now);

    src.connect(lpf);
    lpf.connect(g);
    g.connect(levelGain);
    levelGain.connect(panner);
    panner.connect(this.safetyBus);
    panner.connect(wetG);
    wetG.connect(this.wetBus);

    st.activeVoice = { src, gain: g, stopAt: now + realDur };

    const cueCtx = this.ctx;
    let cleaned = false;
    let unregister: (() => void) | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      unregister?.();
      if (st.activeVoice?.src === src) {
        st.activeVoice = null;
      }
      try {
        src.disconnect();
        lpf.disconnect();
        g.disconnect();
        levelGain.disconnect();
        panner.disconnect();
        wetG.disconnect();
      } catch {
        // ignore
      }
    };
    unregister = this.registerCleanup(cueCtx, cleanup);
    src.onended = cleanup;
    src.start(now, win.startSec, win.durSec);
  }
}
