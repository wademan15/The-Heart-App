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
  }): GoldenChordOutput {
    const rootHz = clamp(opts.rootHz, 65, 420);
    const bloom = clamp(opts.bloom, 0, 1);
    const spec = GOLDEN_CHORD_VOICINGS[opts.voicing] ?? GOLDEN_CHORD_VOICINGS.golden_69;
    const bar = HARMONIC_CENTERS[this.barIndex] ?? HARMONIC_CENTERS[0];
    const p = this.nextPink(opts.alphaT ?? 1.0);

    const notes: GoldenChordNote[] = [
      {
        freqHz: rootHz * spec.core[0],
        ratio: spec.core[0],
        weight: 1.0,
        pan: -0.16,
        delaySec: 0
      },
      {
        freqHz: rootHz * spec.core[1], // Pure 3:2 Perfect Fifth!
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
