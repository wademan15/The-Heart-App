/**
 * How each Alien scene sounds.
 *
 * Every scene is its own small world, built from what the eye sees:
 *  - Two places. One is heard while the heart is scattered, the other as it comes into tune.
 *  - Its own music: which instruments hold the chords, the bass and the tune.
 *  - The heart's melody. Each real beat plays one note, pitched by the heart rate.
 *  - Motes. The grains, sparks and leaves on screen are quick quiet notes. Scattered, they fall
 *    anywhere. In tune, the same notes gather into one figure inside the beat.
 *  - The way back. Being scattered sounds distant, wide and unfinished, never harsh. Each breath
 *    begins a phrase that gets longer as the heart comes home, and the arrival completes it.
 *  - A breath of its own, for the optional breath guide. It opens upward as you breathe in and
 *    sinks as you breathe out.
 *
 * Everything here is a cue of safety (Porges 2022, PMC9131189). The sound lives in the band of a
 * calm human voice and moves the way one does, gently up and down. No low rumble, nothing shrill,
 * no trembling, no sudden start, and the living world never falls silent as the goal comes near.
 * tests/alienSceneSound.test.ts holds the limits.
 */

import type { SampledInstrumentId } from './instrumentSampleEngine.ts';
import type {
  AmbientBassLoopId,
  AmbientMelodyLoopId,
  AmbientMusicStyleId,
  AmbientPadLoopId,
  AmbientTextureLoopId
} from './fractalMusicEngine.ts';

/** A recorded place: file name without its ending, and how loud it sits. */
export type SceneAir = readonly [file: string, level: number];

export interface SceneBreath {
  noise: 'brown' | 'pink' | 'white';
  /** Pitch of the air, empty lungs to full, in Hz. */
  low: number;
  high: number;
  /** 0.3 is open wind, 6 is a whistle through a gap. */
  focus: number;
  /** Trembling of the air: how fast (Hz) and how much (0..1). */
  flutter: readonly [rate: number, depth: number];
  /** The instrument that rises with the breath in and sinks with the breath out. */
  voice: SampledInstrumentId;
  /** Steps it climbs, as ratios of the key note. */
  climb: readonly number[];
}

export interface AlienSceneSound {
  scattered: SceneAir | null;
  inTune: SceneAir | null;
  pad: AmbientPadLoopId;
  bass: AmbientBassLoopId;
  tune: AmbientMelodyLoopId;
  style: AmbientMusicStyleId;
  texture: AmbientTextureLoopId;
  /** Which of the three chord sequences this scene uses. */
  chords: 0 | 1 | 2;
  /** Plays the heart's melody and leads the arrival chord. */
  voice: SampledInstrumentId;
  /** How much of the beat itself is felt under the music, 0..1. */
  thump: number;
  /** Notes per beat for the small moving things on screen, what plays them, and how high (octaves). */
  motes: readonly [count: number, voice: SampledInstrumentId, octave: number] | null;
  breath: SceneBreath;
}

type Music = [AmbientPadLoopId, AmbientBassLoopId, AmbientMelodyLoopId, AmbientMusicStyleId, AmbientTextureLoopId, 0 | 1 | 2];
type Breath = [SceneBreath['noise'], number, number, number, number, number, SampledInstrumentId, number[]];

const scene = (
  scattered: SceneAir | null, inTune: SceneAir | null, music: Music, voice: SampledInstrumentId, thump: number,
  motes: AlienSceneSound['motes'], b: Breath
): AlienSceneSound => ({
  scattered, inTune, pad: music[0], bass: music[1], tune: music[2], style: music[3], texture: music[4], chords: music[5], voice, thump, motes,
  breath: { noise: b[0], low: b[1], high: b[2], focus: b[3], flutter: [b[4], b[5]], voice: b[6], climb: b[7] }
});

/** Keyed by chamber digit then look digit, both from 0: '24' is the Glass Heart. */
export const ALIEN_SCENE_SOUNDS: Record<string, AlienSceneSound> = {
  // Ribbon Surfer: cold wind over hills, a flute of mist
  '00': scene(['alpine_snow_wind', 0.5], null, ['chamber_strings', 'bowed_cello', 'upright_piano', 'velvet_drift', 'warm_air', 0], 'upright_piano', 0, null,
    ['pink', 260, 1250, 0.9, 0.35, 0.18, 'warm_flute', [1, 1.5, 2]]),
  // Astrolabe: bells turning in open space, dust ringing around them
  '01': scene(null, null, ['bowed_vibe_pad', 'bowed_contrabass', 'concert_vibraphone', 'deep_sanctuary', 'shimmer_wash', 1], 'concert_vibraphone', 0, [3, 'hand_chimes', 1],
    ['brown', 200, 620, 2.2, 0.16, 0.3, 'bowed_vibraphone', [1, 2, 3]]),
  // Spectral Harp: strings between trees; the birds wake when it is in tune
  '02': scene(['forest_wind', 0.42], ['songbirds', 0.24], ['tape_strings', 'warm_pedal', 'concert_harp', 'dreamy_arpeggio', 'tape_echo', 2], 'concert_harp', 0, [2, 'concert_harp', 1],
    ['pink', 480, 2300, 0.5, 2.6, 0.3, 'warm_clarinet', [1, 1.25, 1.5]]),
  // Wave Canyon: a river between walls of stone
  '03': scene(['mountain_brook', 0.42], ['meadow_stream', 0.34], ['velvet_pad', 'fifth_drift', 'dan_tranh', 'velvet_drift', 'tape_echo', 0], 'dan_tranh', 0, null,
    ['white', 420, 1900, 0.6, 4.5, 0.26, 'bowed_cello', [1, 1.5, 2]]),
  // Lissajous Knot: thin high air, bowed glass over the clouds
  '04': scene(['garden_breeze', 0.36], null, ['bowed_glass', 'bowed_cello', 'bowed_vibraphone_lead', 'cinematic_strings', 'shimmer_wash', 1], 'bowed_vibraphone', 0, null,
    ['pink', 200, 900, 0.7, 0.22, 0.28, 'bowed_glass', [2, 3, 4]]),
  // Sand Plate: desert wind, grains skittering until they find their lines
  '10': scene(['desert_night_wind', 0.5], null, ['velvet_pad', 'breath_pulse', 'concert_marimba', 'deep_sanctuary', 'tape_echo', 2], 'concert_marimba', 0.25, [4, 'concert_marimba', 1],
    ['pink', 800, 2600, 1.1, 4.5, 0.22, 'dan_tranh', [1, 1.5, 2]]),
  // Living Tree: leaves by day, then one blackbird at dusk
  '11': scene(['summer_canopy', 0.42], ['woodland_blackbird', 0.26], ['clarinet_choir', 'bowed_cello', 'kalimba', 'dreamy_arpeggio', 'warm_air', 0], 'kalimba', 0.2, [4, 'kalimba', 1],
    ['pink', 700, 2600, 0.45, 4.2, 0.3, 'warm_clarinet', [1, 1.5, 2, 2.5]]),
  // The Flock: flutes scattered over the sky, then wings moving as one
  '12': scene(null, null, ['chamber_strings', 'warm_pedal', 'warm_flute', 'cinematic_strings', 'tape_echo', 2], 'warm_flute', 0, [3, 'warm_flute', 1],
    ['pink', 600, 2200, 0.8, 4.5, 0.3, 'warm_flute', [1, 1.25, 1.5, 2]]),
  // Great Eye: no outside at all, only a deep human hum
  '13': scene(null, null, ['clarinet_choir', 'muted_horn_pedal', 'felt_piano', 'deep_sanctuary', 'warm_air', 1], 'warm_clarinet', 0.45, null,
    ['brown', 200, 520, 1.4, 0.3, 0.12, 'muted_horn', [1, 1.5]]),
  // The Sea: open surf that settles into a quiet cove
  '14': scene(['ocean_surf', 0.4], ['calm_cove', 0.44], ['muted_horn_choir', 'bowed_contrabass', 'bowed_cello_melody', 'cinematic_strings', 'off', 0], 'muted_horn', 0, null,
    ['pink', 200, 2600, 0.3, 0.5, 0.2, 'bowed_contrabass', [1, 1.5]]),
  // Heart Field: electric and close, lines like bowed glass
  '20': scene(null, null, ['bowed_glass', 'breath_pulse', 'glass_harmonics', 'deep_sanctuary', 'shimmer_wash', 2], 'bowed_glass', 0.8, [3, 'bowed_glass', 0],
    ['pink', 300, 1500, 2.4, 1.1, 0.3, 'bowed_glass', [1, 1.5, 2, 3]]),
  // Still Pool: wind on the lake, then crickets when it lies flat
  '21': scene(['lake_shore', 0.44], ['night_crickets', 0.14], ['velvet_pad', 'warm_pedal', 'concert_harp', 'chamber_nocturne', 'shimmer_wash', 0], 'concert_harp', 0, [2, 'hand_chimes', 1],
    ['pink', 220, 820, 0.6, 1.4, 0.3, 'bowed_vibraphone', [1, 1.5, 2]]),
  // Body of Light: standing in dark water, strings from the chest outward
  '22': scene(null, null, ['chamber_strings', 'bowed_contrabass', 'glass_harmonics', 'velvet_drift', 'warm_air', 1], 'chamber_strings', 0.6, null,
    ['brown', 200, 980, 1, 0.25, 0.1, 'chamber_strings', [1, 1.5, 2, 3]]),
  // Dust Figure: a quiet hall, one dove outside when you are still
  '23': scene(null, ['mourning_dove_pool', 0.26], ['rhodes_cloud', 'warm_pedal', 'felt_piano', 'chamber_nocturne', 'tape_echo', 2], 'upright_piano', 0.2, [4, 'upright_piano', 1],
    ['pink', 850, 2300, 0.7, 0.8, 0.24, 'warm_flute', [1, 1.5]]),
  // Glass Heart: inside the chest. The beat, the blood, and air in the windpipe
  '24': scene(null, null, ['chamber_strings', 'breath_pulse', 'bowed_cello_melody', 'velvet_drift', 'warm_air', 0], 'bowed_cello', 1, null,
    ['pink', 340, 1080, 1.7, 0.1, 0.05, 'bowed_cello', [1, 1.5, 2]]),
  // Jellyfish: under water, everything soft and round
  '30': scene(['kelp_surge', 0.4], null, ['velvet_pad', 'breath_pulse', 'kalimba', 'deep_sanctuary', 'tape_echo', 1], 'kalimba', 0.7, null,
    ['brown', 200, 520, 1.6, 4.5, 0.3, 'warm_clarinet', [1, 2]]),
  // Rose Window: rain outside a stone church, bells and a choir of horns within
  '31': scene(['garden_rain', 0.36], null, ['muted_horn_choir', 'muted_horn_pedal', 'hand_chimes', 'chamber_nocturne', 'shimmer_wash', 2], 'hand_chimes', 0, [2, 'hand_chimes', 0],
    ['pink', 240, 760, 2.4, 0.14, 0.1, 'muted_horn', [1, 1.5, 2]]),
  // Eclipse: held breath, then a warm field comes alive around you
  '32': scene(null, ['summer_garden', 0.3], ['tape_strings', 'bowed_contrabass', 'bowed_cello_melody', 'deep_sanctuary', 'shimmer_wash', 1], 'muted_horn', 0.35, null,
    ['brown', 200, 520, 0.8, 0.12, 0.2, 'bowed_contrabass', [1, 1.5, 2]]),
  // Water Song: a clear pool and drops
  '33': scene(['woodland_trickle', 0.4], null, ['bowed_vibe_pad', 'warm_pedal', 'vibraphone', 'dreamy_arpeggio', 'tape_echo', 0], 'concert_marimba', 0, [4, 'concert_vibraphone', 0],
    ['white', 520, 1500, 2.4, 4.5, 0.3, 'concert_vibraphone', [1, 1.5, 2, 3]]),
  // Lotus: a pond at night; bamboo and water as it opens
  '34': scene(['frogs_pond', 0.28], ['bamboo_fountain', 0.34], ['clarinet_choir', 'fifth_drift', 'dan_tranh', 'chamber_nocturne', 'warm_air', 1], 'dan_tranh', 0, null,
    ['pink', 380, 1350, 1.2, 0.45, 0.16, 'dan_tranh', [1, 1.125, 1.25, 1.5, 2]]),
  // Two Suns: warmth, two horns answering each other
  '40': scene(null, null, ['muted_horn_choir', 'bowed_contrabass', 'bowed_vibraphone_lead', 'cinematic_strings', 'warm_air', 1], 'bowed_vibraphone', 0.5, [3, 'bowed_vibraphone', 0],
    ['brown', 200, 700, 0.35, 3.2, 0.3, 'muted_horn', [1, 1.5, 2, 2.5]]),
  // Peace Galaxy: nearly nothing, stars chiming as they pass
  '41': scene(null, null, ['bowed_vibe_pad', 'warm_pedal', 'glass_harmonics', 'deep_sanctuary', 'shimmer_wash', 0], 'concert_vibraphone', 0, [4, 'concert_vibraphone', 1],
    ['pink', 200, 560, 2.4, 0.09, 0.3, 'bowed_glass', [1, 2, 3]]),
  // Two Flames: rain on the roof, then only the fire
  '42': scene(['canvas_rain', 0.34], ['crackling_hearth', 0.46], ['upright_piano_chords', 'bowed_cello', 'upright_piano', 'chamber_nocturne', 'off', 1], 'upright_piano', 0, null,
    ['brown', 240, 1150, 0.5, 4.5, 0.3, 'bowed_cello', [1, 1.25, 1.5]]),
  // Sunrise: a hollow polar hum, then the dawn chorus
  '43': scene(null, ['boreal_dawn_chorus', 0.42], ['bowed_glass', 'bowed_contrabass', 'warm_flute', 'cinematic_strings', 'shimmer_wash', 0], 'warm_flute', 0, null,
    ['pink', 420, 2600, 2.4, 0.6, 0.3, 'chamber_strings', [1, 1.25, 1.5, 2]]),
  // Living Earth: rain, then a morning with water and birds
  '44': scene(['gentle_rain', 0.36], ['stream_birds', 0.4], ['chamber_strings', 'fifth_drift', 'kalimba', 'velvet_drift', 'warm_air', 2], 'chamber_strings', 0.3, null,
    ['pink', 200, 1500, 0.4, 0.18, 0.15, 'warm_clarinet', [1, 1.5, 2, 3]])
};

/** Just major pentatonic: every step sits well over every chord the music plays. */
const SCALE = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3] as const;

export function pentatonicRatio(degree: number): number {
  const d = Math.round(degree);
  const octave = Math.floor(d / SCALE.length);
  return SCALE[d - octave * SCALE.length] * Math.pow(2, octave);
}

/** Turns each RR interval into a scale degree, measured against this heart's own recent middle and swing. */
export class HeartMelody {
  private mean = 0;
  private swing = 3;

  reset(): void {
    this.mean = 0;
    this.swing = 3;
  }

  /** Returns the scale degree (-5..5), or null when the interval cannot be a heartbeat. */
  next(rrMs: number): number | null {
    if (!Number.isFinite(rrMs) || rrMs < 300 || rrMs > 2000) return null;
    const bpm = 60000 / rrMs;
    if (this.mean === 0) this.mean = bpm;
    this.mean += (bpm - this.mean) * 0.07;
    const off = bpm - this.mean;
    this.swing += (Math.abs(off) - this.swing) * 0.06;
    // Below about 3 bpm of swing the melody stays small, because the heart's own movement is small
    return Math.max(-5, Math.min(5, Math.round((off / Math.max(3, this.swing * 1.6)) * 4)));
  }
}

const unit = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Notes for one beat's motes. `order` 0 throws them anywhere; 1 lays them out as one rising figure in time. */
export function moteNotes(count: number, beatIndex: number, order: number): { at: number; degree: number; level: number }[] {
  const o = Math.max(0, Math.min(1, order));
  const pull = o * o * (3 - 2 * o);
  const out: { at: number; degree: number; level: number }[] = [];
  for (let i = 0; i < count; i++) {
    const n = beatIndex * 17 + i;
    const at = unit(n) * (1 - pull) + ((i + 1) / (count + 1)) * pull;
    const loose = Math.floor(unit(n + 0.37) * 10) - 3;
    // As order grows more of the motes land on the figure, one by one
    const joined = unit(n + 0.71) < pull;
    out.push({ at, degree: joined ? [0, 2, 3, 5, 7, 8][i % 6] : loose, level: 0.45 + 0.55 * unit(n + 0.13) * (1 - pull) + 0.35 * pull });
  }
  return out;
}

/**
 * The way back. Once a breath the scene plays the start of its arrival chord, and how much of it
 * you hear is how close you are. Far away it is two open notes, a question. Nearer it leans on the
 * ninth, wanting to resolve. Close to the goal it finds the third, and the arrival finishes it.
 */
export function callingPhrase(order: number): readonly number[] {
  const g = Number.isFinite(order) ? order : 0;
  if (g < 0.25) return [1, 1.5];
  if (g < 0.5) return [1, 1.5, 2.25];
  if (g < 0.7) return [1, 1.5, 2, 2.25];
  return [1, 1.5, 2, 2.5];
}

/** Level of the music around an arrival: it steps back gently, the chord rises over it, then it returns softer while held. */
export function arrivalMusicLevel(sinceSec: number, held: boolean): number {
  const rest = held ? 0.72 : 1;
  if (!Number.isFinite(sinceSec) || sinceSec < 0) return rest;
  if (sinceSec < 2) return rest + (0.34 - rest) * (sinceSec / 2);
  if (sinceSec < 5.5) return 0.34;
  if (sinceSec < 12) {
    const x = (sinceSec - 5.5) / 6.5;
    return 0.34 + (rest - 0.34) * x * x * (3 - 2 * x);
  }
  return rest;
}
