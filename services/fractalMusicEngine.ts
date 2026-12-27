/**
 * 1/f Fractal & Golden Chord Polyvagal Composer (Interference Theory Edition)
 * Grounded in Richard Merrick's Harmonic Interference Principles:
 *  - Persistent single Harmonic Center + Root (1:1) & Pure Perfect Fifth (3:2) straddling the whole-tone divide
 *  - Peak non-damped Major 6th (5:3) resonance surrounded by 81-AET (Chapel Temperament) halo proportions
 *  - Even/Odd whole-tone anticipation (inhale) -> fifth-straddling resolution (exhale)
 *  - Voss-McCartney 6-octave 1/f pink-noise walk for non-repeating, self-similar meditative phrasing
 */

export type GoldenChordVoicing = 'open_fifth' | 'golden_69' | 'lydian_alien' | 'chapel_81';
export type FractalMusicScale = 'lydian' | 'pentatonic' | 'dorian' | 'overtone';
export type FractalMusicStyle = 'fractal' | 'minimal';
export type MusicalTemperamentId = 'just' | 'chapel_81' | 'pythagorean' | 'equal';

export const FRACTAL_SCALES: Record<FractalMusicScale, readonly number[]> = {
  // Warm floating #11 (45/32) & luminous major 7th (15/8) over pure 5th (3/2) and 6th (5/3)
  lydian: [1, 9 / 8, 5 / 4, 45 / 32, 3 / 2, 5 / 3, 15 / 8, 2, 9 / 4, 5 / 2, 3],
  // Open, weightless pentatonic consonance anchored on 5:3 & 3:2
  pentatonic: [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2, 3, 10 / 3],
  // Deep introspective warm cello mood
  dorian: [1, 9 / 8, 6 / 5, 4 / 3, 3 / 2, 5 / 3, 9 / 5, 2, 9 / 4, 12 / 5, 3],
  // Pure harmonic physics overtone series
  overtone: [1, 9 / 8, 5 / 4, 11 / 8, 3 / 2, 5 / 3, 7 / 4, 2, 9 / 4, 5 / 2, 3]
};

export interface GoldenVoicingSpec {
  id: GoldenChordVoicing;
  label: string;
  core: readonly [number, number];
  extensions: readonly number[];
  shimmerRatio: number | null;
}

export const GOLDEN_CHORD_VOICINGS: Record<GoldenChordVoicing, GoldenVoicingSpec> = {
  open_fifth: {
    id: 'open_fifth',
    label: 'Open 5th',
    core: [1, 3 / 2],
    extensions: [2, 3, 9 / 4],
    shimmerRatio: 3.0
  },
  golden_69: {
    id: 'golden_69',
    label: 'Golden 6/9',
    core: [1, 3 / 2],
    // Merrick Principle 13/14/16 peak non-damped consonance: 5/3 (M6), 5/4 (M3), 9/8 (Harmonic Center)
    extensions: [5 / 3, 5 / 4, 9 / 8, 2, 5 / 2],
    shimmerRatio: 10 / 3
  },
  lydian_alien: {
    id: 'lydian_alien',
    label: 'Lydian Alien',
    core: [1, 3 / 2],
    extensions: [5 / 4, 15 / 8, 45 / 16, 2],
    shimmerRatio: 15 / 4
  },
  chapel_81: {
    id: 'chapel_81',
    label: 'Chapel 81',
    core: [1, 3 / 2],
    // Merrick Appendix 5 (81-AET): n/40.5 = 2n/81 (steps 68=136/81 M6, 51=102/81 M3, 45=90/81 M2, 81=162/81 2:1)
    extensions: [136 / 81, 102 / 81, 90 / 81, 2],
    shimmerRatio: 272 / 81
  }
};

function mapToChapel81(r: number): number {
  if (Math.abs(r - 9 / 8) < 1e-4) return 90 / 81;
  if (Math.abs(r - 5 / 4) < 1e-4) return 102 / 81;
  if (Math.abs(r - 4 / 3) < 1e-4) return 108 / 81;
  if (Math.abs(r - 5 / 3) < 1e-4) return 136 / 81;
  if (Math.abs(r - 9 / 4) < 1e-4) return 180 / 81;
  if (Math.abs(r - 5 / 2) < 1e-4) return 204 / 81;
  return r;
}

/**
 * Maps a rational frequency multiplier onto the selected tuning temperament.
 * Default `'just'` preserves exact rational ratios (1:1, 3:2, 5:3, 5:4).
 */
export function applyTemperamentRatio(ratio: number, temperament: MusicalTemperamentId = 'just'): number {
  if (!Number.isFinite(ratio) || ratio <= 0 || temperament === 'just') return ratio;
  if (temperament === 'chapel_81') {
    let oct = 1;
    let norm = ratio;
    while (norm >= 2) {
      norm *= 0.5;
      oct *= 2;
    }
    while (norm < 1) {
      norm *= 2;
      oct *= 0.5;
    }
    return mapToChapel81(norm) * oct;
  }
  if (temperament === 'pythagorean') {
    // Snap common 5-limit thirds/sixths/sevenths onto pure 3-limit Pythagorean ratios
    let oct = 1;
    let norm = ratio;
    while (norm >= 2) {
      norm *= 0.5;
      oct *= 2;
    }
    while (norm < 1) {
      norm *= 2;
      oct *= 0.5;
    }
    if (Math.abs(norm - 5 / 4) < 0.015) norm = 81 / 64;
    else if (Math.abs(norm - 6 / 5) < 0.015) norm = 32 / 27;
    else if (Math.abs(norm - 5 / 3) < 0.015) norm = 27 / 16;
    else if (Math.abs(norm - 15 / 8) < 0.015) norm = 243 / 128;
    return norm * oct;
  }
  // Equal temperament (12-TET)
  const semis = Math.round(12 * Math.log2(ratio));
  return Math.pow(2, semis / 12);
}

// Six voice-led modal centers organized by Merrick Even (tonic resolution) / Odd (anticipation) polarity,
// zero 4/3 vs 45/32 semitone clashes
const HARMONIC_CENTERS: readonly {
  name: string;
  polarity: 'tonic_even' | 'dominant_odd';
  colorRatios: readonly number[];
  dorianAltRatio: number;
}[] = [
  { name: 'I 6/9', polarity: 'tonic_even', colorRatios: [9 / 8, 5 / 4, 5 / 3, 2], dorianAltRatio: 6 / 5 },
  { name: 'vi 9', polarity: 'dominant_odd', colorRatios: [5 / 3, 9 / 8, 2, 5 / 2], dorianAltRatio: 5 / 3 },
  { name: 'IV 6/9', polarity: 'dominant_odd', colorRatios: [4 / 3, 5 / 3, 2, 5 / 2], dorianAltRatio: 4 / 3 },
  { name: 'V sus2', polarity: 'dominant_odd', colorRatios: [3 / 2, 9 / 8, 9 / 4, 3], dorianAltRatio: 9 / 5 },
  { name: 'iii add9', polarity: 'tonic_even', colorRatios: [5 / 4, 3 / 2, 2, 5 / 2], dorianAltRatio: 12 / 5 },
  { name: 'I open 6/9', polarity: 'tonic_even', colorRatios: [1, 3 / 2, 5 / 3, 9 / 8], dorianAltRatio: 6 / 5 }
];

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export interface GoldenChordNote {
  freqHz: number;
  ratio: number;
  weight: number;
  pan: number;
  delaySec: number;
}

export interface GoldenChordOutput {
  notes: GoldenChordNote[];
  shimmerHz: number | null;
  barIndex: number;
}

export interface TurnaroundPhraseOutput {
  startHz: number;
  endHz: number;
  harmonyHz: number;
  pan: number;
}

export interface AmbientMotifNote {
  freqHz: number;
  pan: number;
  delaySec: number;
  weight: number;
}

export interface AmbientMotifOutput {
  notes: AmbientMotifNote[];
  nextWaitSec: number;
}

/**
 * Self-similar Voss-McCartney 1/f pink-noise musical engine:
 *  - Anchors every tone strictly to a single persistent Harmonic Center + Root (1:1) & Perfect Fifth (3:2)
 *  - Balances anticipation and parasympathetic resolution via Merrick Even/Odd orbits & 5:3 resonance
 */
export class FractalMusicComposer {
  private readonly octaves = new Float64Array([0.48, 0.52, 0.44, 0.56, 0.50, 0.49]);
  private stepCount = 0;
  private seed = 0x51a7b3d1;
  private barIndex = 0;
  private lastMelodicIdx = 4;
  private lastMotifIdx = 3;
  private lastPanSign = 1;

  private nextRand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  public nextPink(alphaT = 1.0): number {
    this.stepCount++;
    const prev = this.stepCount - 1;
    const diff = this.stepCount ^ prev;
    for (let i = 0; i < this.octaves.length; i++) {
      if ((diff & (1 << i)) !== 0) {
        this.octaves[i] = this.nextRand();
      }
    }
    let sum = 0;
    for (let i = 0; i < this.octaves.length; i++) {
      sum += this.octaves[i];
    }
    const rawPink = sum / this.octaves.length;
    const alphaBias = clamp((alphaT - 1.0) * 0.14, -0.1, 0.1);
    return clamp(rawPink + alphaBias, 0.02, 0.98);
  }

  public getBarIndex(): number {
    return this.barIndex;
  }

  public advanceHarmony(coherence = 0.7): number {
    const p = this.nextPink();
    const len = HARMONIC_CENTERS.length;
    if (coherence >= 0.85 && p < 0.35 && this.barIndex !== 0) {
      this.barIndex = this.barIndex > 3 ? (this.barIndex + 1) % len : 0;
    } else {
      const step = p < 0.25 ? 2 : 1;
      const nextBar = (this.barIndex + step) % len;
      this.barIndex = nextBar === this.barIndex ? (this.barIndex + 1) % len : nextBar;
    }
    return this.barIndex;
  }

  public nextGoldenChord(opts: {
    rootHz: number;
    voicing: GoldenChordVoicing;
    scale: FractalMusicScale;
    bloom: number;
    coherence: number;
    alphaT?: number;
    temperament?: MusicalTemperamentId;
  }): GoldenChordOutput {
    const rootHz = clamp(opts.rootHz, 65, 420);
    const bloom = clamp(opts.bloom, 0, 1);
    const temp = opts.temperament ?? 'just';
    const spec = GOLDEN_CHORD_VOICINGS[opts.voicing] ?? GOLDEN_CHORD_VOICINGS.golden_69;
    const bar = HARMONIC_CENTERS[this.barIndex] ?? HARMONIC_CENTERS[0];
    const p = this.nextPink(opts.alphaT ?? 1.0);
    const tune = (r: number) => applyTemperamentRatio(r, opts.voicing === 'chapel_81' && temp === 'just' ? 'just' : temp);

    const notes: GoldenChordNote[] = [
      {
        freqHz: rootHz * tune(spec.core[0]),
        ratio: spec.core[0],
        weight: 1.0,
        pan: -0.16,
        delaySec: 0
      },
      {
        freqHz: rootHz * tune(spec.core[1]), // Pure 3:2 Perfect Fifth!
        ratio: spec.core[1],
        weight: 0.78,
        pan: 0.22,
        delaySec: 0.18
      }
    ];

    const hasConflict = (candidate: number) => {
      for (const existing of notes) {
        // Prevent 4/3 vs 45/32 (1.333 vs 1.406) or semitone beating inside the same chord
        const ratioDist = Math.abs(existing.ratio - candidate) / Math.max(1e-4, existing.ratio, candidate);
        if (ratioDist < 0.065) return true;
      }
      return false;
    };

    if (bloom > 0.12) {
      const pool = spec.extensions;
      const barColor =
        opts.scale === 'dorian' && bar.dorianAltRatio !== bar.colorRatios[0]
          ? bar.dorianAltRatio
          : bar.colorRatios[Math.floor(p * bar.colorRatios.length) % bar.colorRatios.length];

      // Golden 6/9 prioritizes Merrick's non-damped 5/3 Major 6th resonance first
      let primaryExt =
        opts.voicing === 'golden_69'
          ? opts.scale === 'dorian' && (barColor === 6 / 5 || barColor === 9 / 5)
            ? barColor
            : pool[0] // 5/3 Major 6th
          : opts.voicing === 'chapel_81'
            ? pool[0] // 136/81 (step 68) Chapel Major 6th
            : opts.scale === 'dorian' && (barColor === 6 / 5 || barColor === 9 / 5)
              ? barColor
              : pool[Math.floor(p * Math.min(2, pool.length))];

      if (hasConflict(primaryExt)) {
        primaryExt = pool.find((r) => !hasConflict(r)) ?? primaryExt;
      }

      notes.push({
        freqHz: rootHz * primaryExt,
        ratio: primaryExt,
        weight: 0.44 + bloom * 0.26,
        pan: -0.42,
        delaySec: 0.36
      });

      if (bloom > 0.42 && pool.length >= 2) {
        let secondExt: number | undefined;
        if (opts.voicing === 'lydian_alien') {
          const offset = (Math.floor(p * 7) + 1) % pool.length;
          for (let k = 0; k < pool.length; k++) {
            const cand = pool[(offset + k) % pool.length];
            if (!hasConflict(cand)) {
              secondExt = cand;
              break;
            }
          }
        } else if (opts.voicing === 'open_fifth') {
          const offset = (Math.floor(p * 7) + 1 + this.barIndex) % pool.length;
          for (let k = 0; k < pool.length; k++) {
            const cand = pool[(offset + k) % pool.length];
            if (!hasConflict(cand)) {
              secondExt = cand;
              break;
            }
          }
        } else {
          // golden_69 & chapel_81: voice-lead from HARMONIC_CENTERS[barIndex] so harmonic movement is audible
          const barColorsRaw = bar.colorRatios;
          const offset = (Math.floor(p * barColorsRaw.length) + this.barIndex) % barColorsRaw.length;
          const rotatedColors: number[] = [];
          if (opts.scale === 'dorian') {
            rotatedColors.push(opts.voicing === 'chapel_81' ? mapToChapel81(bar.dorianAltRatio) : bar.dorianAltRatio);
          }
          for (let k = 0; k < barColorsRaw.length; k++) {
            const rawR = barColorsRaw[(offset + k) % barColorsRaw.length];
            rotatedColors.push(opts.voicing === 'chapel_81' ? mapToChapel81(rawR) : rawR);
          }
          const candidates = [...rotatedColors, ...pool];
          secondExt = candidates.find((r) => !hasConflict(r));
        }

        if (secondExt !== undefined && !hasConflict(secondExt)) {
          notes.push({
            freqHz: rootHz * secondExt,
            ratio: secondExt,
            weight: 0.30 + bloom * 0.24,
            pan: 0.42,
            delaySec: 0.60
          });
        }
      }

      if (bloom > 0.76) {
        const mappedBarColors =
          opts.voicing === 'chapel_81' ? bar.colorRatios.map(mapToChapel81) : bar.colorRatios;
        const candidatePool = opts.voicing === 'lydian_alien' ? pool : [...mappedBarColors, ...pool];
        const thirdExt = candidatePool.find((r) => !hasConflict(r));
        if (thirdExt !== undefined) {
          notes.push({
            freqHz: rootHz * thirdExt,
            ratio: thirdExt,
            weight: 0.20 + bloom * 0.14,
            pan: -0.26,
            delaySec: 0.88
          });
        }
      }
    }

    const shimmerHz =
      spec.shimmerRatio !== null && bloom >= 0.42 ? rootHz * spec.shimmerRatio : null;

    return {
      notes,
      shimmerHz,
      barIndex: this.barIndex
    };
  }

  /**
   * Produces non-repeating 1/f breath-boundary phrasing organized by Even/Odd wave polarity:
   *  - Inhale crest lifts upward into upper Odd Anticipation intervals (3/2, 5/3, 7th, 9th...)
   *  - Exhale trough resolves downward into Even Tonic & straddling-Fifth calm (1, 9/8, 5/4, 3/2, 5/3)
   */
  public nextTurnaroundPhrase(opts: {
    rootHz: number;
    isCrest: boolean;
    scale: FractalMusicScale;
    voicing: GoldenChordVoicing;
    bloom: number;
    alphaT?: number;
  }): TurnaroundPhraseOutput {
    const rootHz = clamp(opts.rootHz, 65, 420);
    const scaleArr = FRACTAL_SCALES[opts.scale] ?? FRACTAL_SCALES.lydian;
    const len = scaleArr.length;
    const p = this.nextPink(opts.alphaT ?? 1.0);

    let targetIdx: number;
    if (opts.isCrest) {
      const lo = Math.min(len - 2, 4);
      const span = Math.max(2, len - lo);
      targetIdx = lo + (Math.floor(p * span * 1.99) % span);
    } else {
      const hi = Math.min(len - 1, 5);
      targetIdx = Math.floor(p * (hi + 1)) % (hi + 1);
    }

    if (targetIdx === this.lastMelodicIdx) {
      if (opts.isCrest) {
        const lo = Math.min(len - 2, 4);
        targetIdx = targetIdx + 1 < len ? targetIdx + 1 : lo;
      } else {
        targetIdx = targetIdx > 0 ? targetIdx - 1 : Math.min(len - 1, 4);
      }
    }
    this.lastMelodicIdx = targetIdx;

    const endRatio = scaleArr[targetIdx];
    const startIdx = opts.isCrest
      ? Math.max(0, targetIdx - (1 + (Math.floor(p * 3) % 2)))
      : Math.min(len - 1, targetIdx + (1 + (Math.floor(p * 3) % 2)));
    const startRatio = scaleArr[startIdx];

    // Accompanying standing-wave interval straddles on 3:2 Perfect Fifth (inhale) or resolves to 1:1 Root (exhale)
    const harmonyRatio = opts.isCrest ? 3 / 2 : 1.0;

    this.lastPanSign = -this.lastPanSign;
    const pan = this.lastPanSign * (0.20 + p * 0.30);
    const regMul = rootHz >= 185 ? 1.0 : 2.0;

    return {
      startHz: rootHz * startRatio * regMul,
      endHz: rootHz * endRatio * regMul,
      harmonyHz: rootHz * harmonyRatio * regMul,
      pan
    };
  }

  public nextAmbientMotif(opts: {
    rootHz: number;
    scale: FractalMusicScale;
    voicing: GoldenChordVoicing;
    bloom: number;
    coherence: number;
    alphaT?: number;
  }): AmbientMotifOutput {
    const rootHz = clamp(opts.rootHz, 65, 420);
    const scaleArr = FRACTAL_SCALES[opts.scale] ?? FRACTAL_SCALES.lydian;
    const p = this.nextPink(opts.alphaT ?? 1.0);
    const bar = HARMONIC_CENTERS[this.barIndex] ?? HARMONIC_CENTERS[0];

    const lo = 2;
    const hi = Math.max(lo + 1, scaleArr.length - 1);
    let idx = lo + Math.floor(p * (hi - lo + 1));
    idx = clamp(idx, lo, hi);
    if (idx === this.lastMotifIdx) {
      idx = idx + 1 <= hi ? idx + 1 : lo;
    }
    this.lastMotifIdx = idx;

    this.lastPanSign = -this.lastPanSign;
    const pan1 = this.lastPanSign * (0.28 + p * 0.34);
    const regMul = rootHz >= 185 ? 1.0 : 2.0;

    const notes: AmbientMotifNote[] = [
      {
        freqHz: rootHz * scaleArr[idx] * regMul,
        pan: pan1,
        delaySec: 0,
        weight: 0.72 + opts.coherence * 0.28
      }
    ];

    if (opts.bloom >= 0.35 && p > 0.32) {
      const lydianPool = GOLDEN_CHORD_VOICINGS.lydian_alien.extensions;
      const extRatio =
        opts.voicing === 'open_fifth'
          ? 3 / 2
          : opts.voicing === 'chapel_81'
            ? 136 / 81
            : opts.voicing === 'lydian_alien'
              ? lydianPool[(idx + this.barIndex) % lydianPool.length]
              : bar.colorRatios[(idx + this.barIndex) % bar.colorRatios.length];
      notes.push({
        freqHz: rootHz * extRatio * regMul,
        pan: -pan1 * 0.85,
        delaySec: 0.75 + p * 0.85,
        weight: 0.45 + opts.bloom * 0.25
      });
    }

    const nextWaitSec = 3.4 + ((p * 1.61803398875) % 1.0) * 4.0;
    return { notes, nextWaitSec };
  }
}

export type AmbientMusicStyleId =
  | 'velvet_drift'
  | 'chamber_nocturne'
  | 'cinematic_strings'
  | 'dreamy_arpeggio'
  | 'deep_sanctuary';

export type AmbientPadLoopId =
  | 'chamber_strings'
  | 'upright_piano_chords'
  | 'bowed_glass'
  | 'muted_horn_choir'
  | 'bowed_vibe_pad'
  | 'clarinet_choir'
  | 'velvet_pad'
  | 'tape_strings'
  | 'rhodes_cloud'
  | 'off';

export type AmbientBassLoopId =
  | 'bowed_cello'
  | 'bowed_contrabass'
  | 'muted_horn_pedal'
  | 'breath_pulse'
  | 'warm_pedal'
  | 'fifth_drift'
  | 'off';

export type AmbientMelodyLoopId =
  | 'upright_piano'
  | 'concert_harp'
  | 'bowed_cello_melody'
  | 'concert_marimba'
  | 'concert_vibraphone'
  | 'bowed_vibraphone_lead'
  | 'warm_flute'
  | 'warm_clarinet'
  | 'dan_tranh'
  | 'kalimba'
  | 'hand_chimes'
  | 'swell_guitar'
  | 'felt_piano'
  | 'glass_harmonics'
  | 'vibraphone'
  | 'off';

export type AmbientTextureLoopId = 'tape_echo' | 'shimmer_wash' | 'warm_air' | 'off';
export type AmbientMoodMode = 'open_stillness' | 'settling' | 'suspended_mist';
export type BreathPhaseZone = 0 | 1 | 2 | 3;

export interface AmbientMelodyNoteEvent {
  freqHz: number;
  velocity: number;
  pan: number;
  delaySec: number;
}

export interface AmbientChordStep {
  name: string;
  rootRatio: number;
  voicingMultipliers: readonly number[];
  accentMultipliers: readonly number[];
  mode: AmbientMoodMode;
}

export interface AmbientStepEvent {
  barIndex: number;
  phaseZone: BreathPhaseZone;
  style: AmbientMusicStyleId;
  isChordChange: boolean;
  isRisingInhale: boolean;
  chord: AmbientChordStep;
  suspension: number;
  mood: AmbientMoodMode;
  anchorHz: number;
  bassFreqHz: number | null;
  bassAccent: number;
  padFreqsHz: number[] | null;
  melodyFreqHz: number | null;
  melodyVelocity: number;
  melodyPan: number;
  melodyNotes: AmbientMelodyNoteEvent[];
  textureAccent: number;
  tapeEchoFeedback: number;
}

const TAU = Math.PI * 2;

/**
 * Maps live coherence [0..1] to suspended-mist factor [0..1]:
 *  - Coherence >= 0.72 -> 0.0 (warm, luminous Open Stillness)
 *  - Coherence <= 0.24 -> 1.0 (misty, unresolved suspended harmony)
 */
export function computeSuspensionFactor(coherence: number): number {
  return clamp((0.72 - clamp(coherence, 0, 1)) / 0.48, 0, 1);
}

export const computeJazzinessFactor = computeSuspensionFactor;

export function classifyAmbientMood(suspension: number): AmbientMoodMode {
  const s = clamp(suspension, 0, 1);
  if (s <= 0.25) return 'open_stillness';
  if (s >= 0.62) return 'suspended_mist';
  return 'settling';
}

/**
 * Divides the continuous [0, 2*PI) breath circle into 4 tranquil breath zones:
 *  - 0: inhale dawn (chord bloom)
 *  - 1: upper inhale ascent (rising expressive phrase)
 *  - 2: crest / early exhale (atmosphere / fifth drift)
 *  - 3: deep exhale settling (resolving release phrase)
 */
export function computeBreathPhaseZone(breathPhaseRad: number): BreathPhaseZone {
  if (!Number.isFinite(breathPhaseRad)) return 0;
  const norm = ((breathPhaseRad % TAU) + TAU) % TAU;
  return Math.min(3, Math.floor((norm / TAU) * 4)) as BreathPhaseZone;
}

function foldRatioHzToBand(hz: number, minHz: number, maxHz: number): number {
  if (!Number.isFinite(hz) || hz <= 0) return minHz;
  let f = hz;
  while (f > maxHz && f * 0.5 >= minHz) f *= 0.5;
  while (f < minHz && f * 2.0 <= maxHz) f *= 2.0;
  return clamp(f, minHz, maxHz);
}

interface WideProgressionBar {
  name: string;
  rootRatio: number;
  voicingMultipliers: readonly number[];
  accentMultipliers: readonly number[];
}

const LUMINOUS_PROGRESSIONS: readonly (readonly WideProgressionBar[])[] = [
  [
    { name: 'I maj9', rootRatio: 1, voicingMultipliers: [1, 1.5, 2.25, 2.5, 3.75], accentMultipliers: [1.5, 2.0, 2.25, 2.5, 3.0] },
    { name: 'vi add9', rootRatio: 5 / 6, voicingMultipliers: [1, 1.5, 2.25, 3.0, 3.6], accentMultipliers: [1.5, 2.0, 2.25, 2.4, 3.0] },
    { name: 'IV maj9', rootRatio: 4 / 3, voicingMultipliers: [1, 1.5, 2.25, 2.5, 3.75], accentMultipliers: [1.5, 2.0, 2.25, 2.5, 3.0] },
    { name: 'V 6/9sus4', rootRatio: 3 / 2, voicingMultipliers: [1, 1.5, 2.25, 8 / 3, 10 / 3], accentMultipliers: [1.5, 2.0, 2.25, 8 / 3, 3.0] }
  ],
  [
    { name: 'I 6/9', rootRatio: 1, voicingMultipliers: [1, 1.5, 2.25, 2.5, 10 / 3], accentMultipliers: [1.5, 2.0, 2.25, 2.5, 10 / 3] },
    { name: 'iii min7', rootRatio: 5 / 4, voicingMultipliers: [1, 1.5, 2.4, 3.0, 3.6], accentMultipliers: [1.5, 2.0, 2.4, 3.0, 3.6] },
    { name: 'IV maj7#11', rootRatio: 4 / 3, voicingMultipliers: [1, 1.5, 2.5, 45 / 16, 3.75], accentMultipliers: [1.5, 2.0, 2.5, 45 / 16, 3.0] },
    { name: 'I sus2', rootRatio: 1, voicingMultipliers: [1, 1.5, 2.25, 3.0, 4.0], accentMultipliers: [1.5, 2.0, 2.25, 3.0, 4.0] }
  ],
  [
    { name: 'I add9', rootRatio: 1, voicingMultipliers: [1, 1.5, 2.25, 2.5, 4.0], accentMultipliers: [1.5, 2.0, 2.25, 2.5, 3.0] },
    { name: 'IV 6/9', rootRatio: 4 / 3, voicingMultipliers: [1, 1.5, 2.25, 2.5, 10 / 3], accentMultipliers: [1.5, 2.0, 2.25, 2.5, 10 / 3] },
    { name: 'vi min9', rootRatio: 5 / 6, voicingMultipliers: [1, 1.5, 2.4, 3.6, 4.5], accentMultipliers: [1.5, 2.0, 2.25, 2.4, 3.0] },
    { name: 'V sus2', rootRatio: 3 / 2, voicingMultipliers: [1, 1.5, 2.25, 3.0, 4.0], accentMultipliers: [1.5, 2.0, 2.25, 3.0, 4.0] }
  ]
];

const SUSPENDED_MIST_PROGRESSIONS: readonly (readonly WideProgressionBar[])[] = [
  [
    { name: 'i min9', rootRatio: 1, voicingMultipliers: [1, 1.5, 2.4, 3.6, 4.5], accentMultipliers: [1.5, 2.0, 2.25, 2.4, 3.0] },
    { name: 'bVI maj9', rootRatio: 4 / 5, voicingMultipliers: [1, 1.5, 2.25, 2.5, 3.75], accentMultipliers: [1.5, 2.0, 2.25, 2.5, 3.0] },
    { name: 'iv min11', rootRatio: 4 / 3, voicingMultipliers: [1, 1.5, 2.4, 8 / 3, 3.6], accentMultipliers: [1.5, 2.0, 2.4, 8 / 3, 3.0] },
    { name: 'V 9sus4', rootRatio: 3 / 2, voicingMultipliers: [1, 1.5, 2.25, 8 / 3, 3.6], accentMultipliers: [1.5, 2.0, 2.25, 8 / 3, 3.0] }
  ],
  [
    { name: 'i 7sus4', rootRatio: 1, voicingMultipliers: [1, 1.5, 8 / 3, 3.6, 4.0], accentMultipliers: [1.5, 2.0, 8 / 3, 3.0, 3.6] },
    { name: 'bVII add9', rootRatio: 8 / 9, voicingMultipliers: [1, 1.5, 2.25, 2.5, 3.0], accentMultipliers: [1.5, 2.0, 2.25, 2.5, 3.0] },
    { name: 'IV sus2', rootRatio: 4 / 3, voicingMultipliers: [1, 1.5, 2.25, 3.0, 4.0], accentMultipliers: [1.5, 2.0, 2.25, 3.0, 4.0] },
    { name: 'i min11', rootRatio: 1, voicingMultipliers: [1, 1.5, 2.4, 8 / 3, 3.6], accentMultipliers: [1.5, 2.0, 2.4, 8 / 3, 3.0] }
  ],
  [
    { name: 'ii min11', rootRatio: 9 / 8, voicingMultipliers: [1, 1.5, 2.4, 8 / 3, 3.6], accentMultipliers: [1.5, 2.0, 2.4, 8 / 3, 3.0] },
    { name: 'v min9', rootRatio: 3 / 2, voicingMultipliers: [1, 1.5, 2.4, 3.6, 4.5], accentMultipliers: [1.5, 2.0, 2.25, 2.4, 3.0] },
    { name: 'bIII maj9', rootRatio: 6 / 5, voicingMultipliers: [1, 1.5, 2.25, 2.5, 3.75], accentMultipliers: [1.5, 2.0, 2.25, 2.5, 3.0] },
    { name: 'IV 9sus4', rootRatio: 4 / 3, voicingMultipliers: [1, 1.5, 2.25, 8 / 3, 3.6], accentMultipliers: [1.5, 2.0, 2.25, 8 / 3, 3.0] }
  ]
];

const SANCTUARY_PROGRESSIONS: readonly (readonly WideProgressionBar[])[] = [
  [
    { name: 'I sus2', rootRatio: 1, voicingMultipliers: [1, 1.5, 2.25, 3.0, 4.0], accentMultipliers: [1.5, 2.0, 2.25, 3.0, 4.0] },
    { name: 'vi 7sus4', rootRatio: 5 / 6, voicingMultipliers: [1, 1.5, 8 / 3, 3.0, 4.0], accentMultipliers: [1.5, 2.0, 8 / 3, 3.0, 4.0] },
    { name: 'IV sus2', rootRatio: 4 / 3, voicingMultipliers: [1, 1.5, 2.25, 3.0, 4.0], accentMultipliers: [1.5, 2.0, 2.25, 3.0, 4.0] },
    { name: 'V sus4', rootRatio: 3 / 2, voicingMultipliers: [1, 1.5, 2.25, 8 / 3, 4.0], accentMultipliers: [1.5, 2.0, 2.25, 8 / 3, 3.0] }
  ]
];

function buildWidePadFreqs(
  chordRootMid: number,
  mults: readonly number[],
  bloom: number
): number[] {
  const targetCount = bloom >= 0.35 ? Math.min(5, mults.length) : Math.min(4, mults.length);
  const selected: number[] = [];

  for (let i = 0; i < targetCount; i++) {
    let freq = chordRootMid * mults[i];
    if (freq > 860) {
      const lowered = freq * 0.5;
      const cleanAgainstExisting =
        lowered >= 100 &&
        selected.every((f) => Math.max(f, lowered) / Math.min(f, lowered) >= 1.11);
      if (cleanAgainstExisting) {
        freq = lowered;
      } else {
        continue;
      }
    }
    freq = clamp(freq, 100, 860);
    if (selected.every((f) => Math.max(f, freq) / Math.min(f, freq) >= 1.105)) {
      selected.push(freq);
    }
  }

  selected.sort((a, b) => a - b);
  return selected;
}

/**
 * Breath-phase-locked multi-style ambient composition engine:
 *  - Advances wide 3-octave open voicings gently across full breath cycles
 *  - Morphs seamlessly from warm suspended mist (scattered) into Open Stillness (sync)
 *  - Emits expressive multi-note rubato phrases across 5 breath-synchronized musical styles
 */
export class ProceduralAmbientLoopEngine {
  private readonly innerComposer = new FractalMusicComposer();
  private bankIndex = 0;
  private barIndex = 0;
  private phaseZoneCursor: BreathPhaseZone = 0;
  private hasEmittedFirstBar = false;
  private sanctuaryHoldFlip = false;
  private accentIdx = 1;
  private currentRootRatio = 1;
  private currentChordName = 'I maj9';
  private currentMood: AmbientMoodMode = 'open_stillness';
  private panSign = 1;

  public reset(): void {
    this.barIndex = 0;
    this.phaseZoneCursor = 0;
    this.hasEmittedFirstBar = false;
    this.sanctuaryHoldFlip = false;
    this.accentIdx = 1;
    this.currentRootRatio = 1;
    this.currentChordName = LUMINOUS_PROGRESSIONS[this.bankIndex][0].name;
    this.currentMood = 'open_stillness';
  }

  public setPattern(bankIndex: number): void {
    this.bankIndex = Math.max(0, Math.floor(bankIndex)) % LUMINOUS_PROGRESSIONS.length;
    this.reset();
  }

  public shufflePattern(): { bankIndex: number } {
    this.bankIndex = (this.bankIndex + 1) % LUMINOUS_PROGRESSIONS.length;
    this.barIndex = 0;
    this.phaseZoneCursor = 0;
    this.hasEmittedFirstBar = false;
    this.sanctuaryHoldFlip = false;
    this.accentIdx = 1;
    return { bankIndex: this.bankIndex };
  }

  public getCurrentState(): {
    barIndex: number;
    phaseZone: BreathPhaseZone;
    currentRootRatio: number;
    currentChordName: string;
    mood: AmbientMoodMode;
  } {
    return {
      barIndex: this.barIndex,
      phaseZone: this.phaseZoneCursor,
      currentRootRatio: this.currentRootRatio,
      currentChordName: this.currentChordName,
      mood: this.currentMood
    };
  }

  public nextStep(opts: {
    rootHz: number;
    coherence: number;
    alphaT?: number;
    bloom: number;
    style?: AmbientMusicStyleId;
    padLoop: AmbientPadLoopId;
    bassLoop: AmbientBassLoopId;
    melodyLoop: AmbientMelodyLoopId;
    textureLoop: AmbientTextureLoopId;
    phaseZone?: BreathPhaseZone;
    forcePreview?: boolean;
    temperament?: MusicalTemperamentId;
    harmonicGravityBias?: number;
  }): AmbientStepEvent {
    const rootHz = clamp(opts.rootHz, 65, 380);
    const bloom = clamp(opts.bloom, 0, 1);
    const style: AmbientMusicStyleId = opts.style ?? 'velvet_drift';
    const gravBias = clamp(opts.harmonicGravityBias ?? 0, -0.35, 0.35);
    const suspension = clamp(computeSuspensionFactor(opts.coherence) - gravBias, 0, 1);
    const mood = classifyAmbientMood(suspension);
    const temperament = opts.temperament ?? 'just';
    const pink = this.innerComposer.nextPink(opts.alphaT ?? 1.0);
    const forcePreview = Boolean(opts.forcePreview);

    let zone: BreathPhaseZone;
    if (opts.phaseZone !== undefined) {
      zone = opts.phaseZone;
      if (zone === 0 && !forcePreview && this.hasEmittedFirstBar) {
        if (style === 'deep_sanctuary') {
          this.sanctuaryHoldFlip = !this.sanctuaryHoldFlip;
          if (!this.sanctuaryHoldFlip) {
            this.barIndex = (this.barIndex + 1) % 4;
          }
        } else {
          this.barIndex = (this.barIndex + 1) % 4;
        }
      }
      this.hasEmittedFirstBar = true;
      this.phaseZoneCursor = zone;
    } else {
      zone = this.phaseZoneCursor;
      if (zone === 0 && !forcePreview && this.hasEmittedFirstBar) {
        if (style === 'deep_sanctuary') {
          this.sanctuaryHoldFlip = !this.sanctuaryHoldFlip;
          if (!this.sanctuaryHoldFlip) {
            this.barIndex = (this.barIndex + 1) % 4;
          }
        } else {
          this.barIndex = (this.barIndex + 1) % 4;
        }
      }
      this.hasEmittedFirstBar = true;
    }

    const bank =
      suspension >= 0.45
        ? SUSPENDED_MIST_PROGRESSIONS[this.bankIndex % SUSPENDED_MIST_PROGRESSIONS.length]
        : style === 'deep_sanctuary'
          ? SANCTUARY_PROGRESSIONS[0]
          : LUMINOUS_PROGRESSIONS[this.bankIndex % LUMINOUS_PROGRESSIONS.length];
    const barIdx = this.barIndex % bank.length;
    const bar = bank[barIdx];

    const chord: AmbientChordStep = {
      name: bar.name,
      rootRatio: bar.rootRatio,
      voicingMultipliers: bar.voicingMultipliers,
      accentMultipliers: bar.accentMultipliers,
      mode: mood
    };

    const anchorHz = foldRatioHzToBand(rootHz, 110, 215);
    const chordRootMid = foldRatioHzToBand(
      anchorHz * applyTemperamentRatio(bar.rootRatio, temperament),
      104,
      208
    );
    const isChordChange = zone === 0 || forcePreview;
    const isRisingInhale = zone === 0 || zone === 1;

    const tunedVoicingMults =
      temperament === 'just'
        ? bar.voicingMultipliers
        : bar.voicingMultipliers.map((m) => applyTemperamentRatio(m, temperament));

    let padFreqsHz: number[] | null = null;
    if (opts.padLoop !== 'off') {
      if (isChordChange) {
        const effBloom = style === 'cinematic_strings' ? Math.max(0.75, bloom) : bloom;
        padFreqsHz = buildWidePadFreqs(chordRootMid, tunedVoicingMults, effBloom);
      } else if (
        style === 'chamber_nocturne' &&
        opts.padLoop === 'upright_piano_chords' &&
        zone === 2
      ) {
        const upperVoices = buildWidePadFreqs(chordRootMid, tunedVoicingMults, bloom).slice(1, 4);
        if (upperVoices.length >= 2) {
          padFreqsHz = upperVoices;
        }
      }
    }

    let bassFreqHz: number | null = null;
    let bassAccent = 0;
    if (opts.bassLoop !== 'off') {
      const rootBassHz = foldRatioHzToBand(chordRootMid * 0.5, 52, 125);
      if (opts.bassLoop === 'breath_pulse') {
        bassFreqHz = rootBassHz;
        bassAccent = zone === 0 ? 1.0 : zone === 1 ? 0.72 : zone === 2 ? 0.86 : 0.62;
      } else if (style === 'cinematic_strings') {
        if (isChordChange) {
          bassFreqHz = rootBassHz;
          bassAccent = 1.0;
        } else if (zone === 2) {
          bassFreqHz =
            opts.bassLoop === 'fifth_drift'
              ? foldRatioHzToBand(rootBassHz * 1.5, 52, 130)
              : rootBassHz;
          bassAccent = 0.78;
        }
      } else if (
        opts.bassLoop === 'warm_pedal' ||
        opts.bassLoop === 'bowed_cello' ||
        opts.bassLoop === 'bowed_contrabass' ||
        opts.bassLoop === 'muted_horn_pedal'
      ) {
        if (isChordChange) {
          bassFreqHz = rootBassHz;
          bassAccent = 1.0;
        }
      } else if (opts.bassLoop === 'fifth_drift') {
        if (isChordChange) {
          bassFreqHz = rootBassHz;
          bassAccent = 0.95;
        } else if (zone === 2) {
          bassFreqHz = foldRatioHzToBand(rootBassHz * 1.5, 52, 130);
          bassAccent = 0.72;
        }
      }
    }

    const melodyNotes: AmbientMelodyNoteEvent[] = [];
    if (opts.melodyLoop !== 'off') {
      const pool = bar.accentMultipliers;
      const toMelodyHz = (mult: number, lo = 210, hi = 880) =>
        clamp(
          foldRatioHzToBand(chordRootMid * applyTemperamentRatio(mult, temperament), lo, hi),
          lo,
          hi
        );
      const nextPan = (scale = 1.0) => {
        this.panSign = -this.panSign;
        return this.panSign * (0.24 + suspension * 0.16) * scale;
      };

      if (style === 'dreamy_arpeggio') {
        if (isRisingInhale) {
          const delays = [0.0, 0.52, 1.05, 1.6];
          const vels = [0.66, 0.74, 0.82, 0.88];
          for (let k = 0; k < 4; k++) {
            const mult = pool[(this.accentIdx + k) % pool.length];
            melodyNotes.push({
              freqHz: toMelodyHz(mult),
              velocity: vels[k],
              pan: nextPan(0.9),
              delaySec: delays[k]
            });
          }
          this.accentIdx = (this.accentIdx + 1) % pool.length;
        } else {
          const delays = [0.0, 0.56, 1.15, 1.78];
          const vels = [0.84, 0.75, 0.66, 0.58];
          for (let k = 0; k < 4; k++) {
            const idx = Math.max(0, pool.length - 1 - k);
            melodyNotes.push({
              freqHz: toMelodyHz(pool[idx]),
              velocity: vels[k],
              pan: nextPan(0.9),
              delaySec: delays[k]
            });
          }
        }
      } else if (style === 'chamber_nocturne') {
        if (zone === 0 || forcePreview) {
          melodyNotes.push({
            freqHz: toMelodyHz(pool[Math.min(pool.length - 1, this.accentIdx)]),
            velocity: 0.64,
            pan: nextPan(0.75),
            delaySec: forcePreview ? 0.15 : 0.92
          });
        }
        if (zone === 1 || forcePreview) {
          const delays = forcePreview ? [0.42, 1.08, 1.78] : [0.04, 0.68 + pink * 0.12, 1.44 + pink * 0.14];
          const vels = [0.68, 0.82, 0.90];
          for (let k = 0; k < 3; k++) {
            this.accentIdx =
              this.accentIdx >= pool.length - 1 ? 1 : Math.min(pool.length - 1, this.accentIdx + 1);
            melodyNotes.push({
              freqHz: toMelodyHz(pool[this.accentIdx % pool.length]),
              velocity: vels[k],
              pan: nextPan(),
              delaySec: delays[k]
            });
          }
        } else if (zone === 3) {
          const delays = [0.12, 0.96 + pink * 0.14];
          const vels = [0.80, 0.62];
          for (let k = 0; k < 2; k++) {
            this.accentIdx =
              this.accentIdx <= 0 ? Math.max(0, pool.length - 2) : Math.max(0, this.accentIdx - 1);
            melodyNotes.push({
              freqHz: toMelodyHz(pool[this.accentIdx % pool.length]),
              velocity: vels[k],
              pan: nextPan(),
              delaySec: delays[k]
            });
          }
        }
      } else if (style === 'cinematic_strings') {
        if (zone === 1 || forcePreview) {
          this.accentIdx = Math.min(pool.length - 1, this.accentIdx + 1);
          const nextIdx = Math.min(pool.length - 1, this.accentIdx + 1);
          melodyNotes.push(
            {
              freqHz: toMelodyHz(pool[this.accentIdx], 240, 920),
              velocity: 0.78,
              pan: nextPan(0.85),
              delaySec: 0.08
            },
            {
              freqHz: toMelodyHz(pool[nextIdx], 240, 920),
              velocity: 0.88,
              pan: nextPan(0.85),
              delaySec: 1.18
            }
          );
        } else if (zone === 3) {
          this.accentIdx = Math.max(0, this.accentIdx - 1);
          melodyNotes.push({
            freqHz: toMelodyHz(pool[this.accentIdx], 240, 920),
            velocity: 0.76,
            pan: nextPan(0.85),
            delaySec: 0.18
          });
        }
      } else if (style === 'deep_sanctuary') {
        if (zone === 1 || forcePreview) {
          const sacredIdx = this.accentIdx % 2 === 0 ? 0 : Math.min(pool.length - 1, 2);
          this.accentIdx = (this.accentIdx + 1) % pool.length;
          melodyNotes.push({
            freqHz: toMelodyHz(pool[sacredIdx], 220, 880),
            velocity: 0.74,
            pan: nextPan(0.65),
            delaySec: 0.30
          });
        } else if (zone === 3 && pink > 0.55) {
          melodyNotes.push({
            freqHz: toMelodyHz(pool[pool.length - 1], 240, 900),
            velocity: 0.62,
            pan: nextPan(0.65),
            delaySec: 0.35
          });
        }
      } else {
        // 'velvet_drift'
        if (zone === 1 || forcePreview) {
          this.accentIdx =
            this.accentIdx >= pool.length - 1 ? 1 : Math.min(pool.length - 1, this.accentIdx + 1);
          const secondIdx = Math.min(pool.length - 1, this.accentIdx + 1);
          melodyNotes.push(
            {
              freqHz: toMelodyHz(pool[this.accentIdx]),
              velocity: clamp(0.74 + pink * 0.14, 0.72, 0.90),
              pan: nextPan(),
              delaySec: 0.0
            },
            {
              freqHz: toMelodyHz(pool[secondIdx]),
              velocity: clamp(0.66 + pink * 0.14, 0.64, 0.84),
              pan: nextPan(),
              delaySec: 0.72 + pink * 0.22
            }
          );
        } else if (zone === 3 && pink > 0.20) {
          this.accentIdx =
            this.accentIdx <= 0 ? Math.max(0, pool.length - 2) : Math.max(0, this.accentIdx - 1);
          melodyNotes.push({
            freqHz: toMelodyHz(pool[this.accentIdx]),
            velocity: clamp(0.72 + pink * 0.16, 0.70, 0.88),
            pan: nextPan(),
            delaySec: 0.16
          });
        }
      }
    }

    const firstNote = melodyNotes[0] ?? null;
    const melodyFreqHz = firstNote ? firstNote.freqHz : null;
    const melodyVelocity = firstNote ? firstNote.velocity : 0;
    const melodyPan = firstNote ? firstNote.pan : 0;

    let textureAccent = 0;
    if (opts.textureLoop !== 'off') {
      if (isChordChange) {
        textureAccent = 0.85;
      } else if (zone === 2) {
        textureAccent = 0.68;
      }
    }

    const tapeEchoFeedback = clamp(
      0.26 + suspension * 0.20 + (style === 'cinematic_strings' ? 0.05 : 0),
      0.20,
      0.52
    );

    this.currentRootRatio = bar.rootRatio;
    this.currentChordName = bar.name;
    this.currentMood = mood;

    if (opts.phaseZone === undefined && !forcePreview) {
      this.phaseZoneCursor = ((zone + 1) & 3) as BreathPhaseZone;
    }

    return {
      barIndex: barIdx,
      phaseZone: zone,
      style,
      isChordChange,
      isRisingInhale,
      chord,
      suspension,
      mood,
      anchorHz,
      bassFreqHz,
      bassAccent,
      padFreqsHz,
      melodyFreqHz,
      melodyVelocity,
      melodyPan,
      melodyNotes,
      textureAccent,
      tapeEchoFeedback
    };
  }
}
