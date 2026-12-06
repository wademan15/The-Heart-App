/**
 * 1/f Fractal & Golden Chord Polyvagal Composer
 * Generates non-repeating, self-similar Voss-McCartney 1/f melodies and slow voice-led
 * Just-Intonation modal chord progressions anchored on the user's vocal root + pure Perfect Fifth (3:2).
 */

export type GoldenChordVoicing = 'open_fifth' | 'golden_add9' | 'lydian_alien' | 'phi_halo';
export type FractalMusicScale = 'lydian' | 'pentatonic' | 'dorian' | 'overtone';
export type FractalMusicStyle = 'fractal' | 'minimal';

export const FRACTAL_SCALES: Record<FractalMusicScale, readonly number[]> = {
  // Warm floating #11 (45/32) & luminous major 7th (15/8) over pure 5th (3/2)
  lydian: [1, 9 / 8, 5 / 4, 45 / 32, 3 / 2, 27 / 16, 15 / 8, 2, 9 / 4, 5 / 2, 45 / 16, 3],
  // Open, weightless pentatonic consonance
  pentatonic: [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2, 3, 10 / 3],
  // Deep introspective warm cello mood
  dorian: [1, 9 / 8, 6 / 5, 4 / 3, 3 / 2, 5 / 3, 9 / 5, 2, 9 / 4, 12 / 5, 3],
  // Pure harmonic physics overtone series
  overtone: [1, 9 / 8, 5 / 4, 11 / 8, 3 / 2, 7 / 4, 2, 9 / 4, 5 / 2, 3]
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
    shimmerRatio: null
  },
  golden_add9: {
    id: 'golden_add9',
    label: 'Golden Add9',
    core: [1, 3 / 2],
    extensions: [9 / 8, 5 / 4, 2, 9 / 4, 5 / 2],
    shimmerRatio: 3.0
  },
  lydian_alien: {
    id: 'lydian_alien',
    label: 'Lydian Alien',
    core: [1, 3 / 2],
    extensions: [5 / 4, 15 / 8, 45 / 32, 2, 15 / 4],
    shimmerRatio: 45 / 16
  },
  phi_halo: {
    id: 'phi_halo',
    label: 'Phi Halo',
    core: [1, 3 / 2],
    extensions: [9 / 8, 27 / 16, 2],
    // Phi^2 golden-ratio crystal halo
    shimmerRatio: 2.61803398875
  }
};

// Six voice-led modal centers sharing common-tone root (1) or pure Perfect Fifth (3/2)
const HARMONIC_CENTERS: readonly {
  name: string;
  colorRatios: readonly number[];
  dorianAltRatio: number;
}[] = [
  { name: 'I(add9)', colorRatios: [9 / 8, 5 / 4, 2], dorianAltRatio: 6 / 5 },
  { name: 'vi9', colorRatios: [5 / 3, 2, 9 / 4], dorianAltRatio: 5 / 3 },
  { name: 'IV(maj7#11)', colorRatios: [4 / 3, 45 / 32, 5 / 2], dorianAltRatio: 4 / 3 },
  { name: 'V(sus2)', colorRatios: [9 / 8, 27 / 16, 9 / 4], dorianAltRatio: 9 / 5 },
  { name: 'iii7', colorRatios: [5 / 4, 15 / 8, 5 / 2], dorianAltRatio: 12 / 5 },
  { name: 'IV(add9)', colorRatios: [5 / 3, 9 / 8, 2.5], dorianAltRatio: 4 / 3 }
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
 *  - Zero repetitive fixed-loop phrasing
 *  - Every harmony stays grounded on Root (1.0) + Pure Perfect Fifth (3/2)
 *  - Common-tone voice-led harmonic bars evolve smoothly every few breath cycles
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

  /**
   * 6-octave Voss-McCartney 1/f pink sequence blended subtly with live HRV alphaT.
   */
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
    // Slight excursion bias when HRV fractality deviates from pink ~1.0
    const alphaBias = clamp((alphaT - 1.0) * 0.14, -0.1, 0.1);
    return clamp(rawPink + alphaBias, 0.02, 0.98);
  }

  public getBarIndex(): number {
    return this.barIndex;
  }

  /**
   * Advances through the 6 common-tone voice-led harmonic centers without getting stuck.
   */
  public advanceHarmony(coherence = 0.7): number {
    const p = this.nextPink();
    const len = HARMONIC_CENTERS.length;
    if (coherence >= 0.85 && p < 0.35 && this.barIndex !== 0) {
      // Gently gravitate back home toward I(add9) or IV/V neighboring centers during deep lock
      this.barIndex = this.barIndex > 3 ? (this.barIndex + 1) % len : 0;
    } else {
      const step = p < 0.25 ? 2 : 1;
      const nextBar = (this.barIndex + step) % len;
      this.barIndex = nextBar === this.barIndex ? (this.barIndex + 1) % len : nextBar;
    }
    return this.barIndex;
  }

  /**
   * Emits a sweet, beatless Just-Intonation Golden Chord anchored strictly on Root (1.0) + Perfect Fifth (3/2),
   * unfolding upper ninths/thirds/alien extensions via `bloom` (0..1) with staggered stereo entries.
   */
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
    const spec = GOLDEN_CHORD_VOICINGS[opts.voicing] ?? GOLDEN_CHORD_VOICINGS.golden_add9;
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

    if (bloom > 0.12) {
      // Primary sweet/alien extension chosen from current voicing + active modal bar
      const pool = spec.extensions;
      const barColor =
        opts.scale === 'dorian' && bar.dorianAltRatio !== bar.colorRatios[0]
          ? bar.dorianAltRatio
          : bar.colorRatios[Math.floor(p * bar.colorRatios.length) % bar.colorRatios.length];

      const primaryExt =
        opts.voicing === 'open_fifth'
          ? pool[Math.floor(p * pool.length) % pool.length]
          : opts.scale === 'dorian' && (barColor === 6 / 5 || barColor === 9 / 5)
            ? barColor
            : pool[Math.floor(p * Math.min(2, pool.length))];

      notes.push({
        freqHz: rootHz * primaryExt,
        ratio: primaryExt,
        weight: 0.42 + bloom * 0.26,
        pan: -0.44,
        delaySec: 0.38
      });

      if (bloom > 0.45 && pool.length >= 2) {
        const secondIdx = (Math.floor(p * 7) + this.barIndex) % pool.length;
        let secondExt = pool[secondIdx];
        if (Math.abs(secondExt - primaryExt) < 1e-4) {
          secondExt = pool[(secondIdx + 1) % pool.length];
        }
        notes.push({
          freqHz: rootHz * secondExt,
          ratio: secondExt,
          weight: 0.28 + bloom * 0.24,
          pan: 0.44,
          delaySec: 0.64
        });
      }

      if (bloom > 0.78 && bar.colorRatios.length >= 2) {
        const thirdExt = bar.colorRatios[(this.barIndex + Math.floor(p * 3)) % bar.colorRatios.length];
        notes.push({
          freqHz: rootHz * thirdExt,
          ratio: thirdExt,
          weight: 0.20 + bloom * 0.14,
          pan: -0.28,
          delaySec: 0.92
        });
      }
    }

    const shimmerHz =
      spec.shimmerRatio !== null && bloom >= 0.35
        ? rootHz * spec.shimmerRatio
        : bloom >= 0.75
          ? rootHz * 3.0
          : null;

    return {
      notes,
      shimmerHz,
      barIndex: this.barIndex
    };
  }

  /**
   * Produces non-repeating 1/f breath-boundary phrasing:
   *  - Inhale crest rises organically into a upper extension (3rd, 5th, 9th, #11, 6th, octave...)
   *  - Exhale trough glides softly downward toward grounded Root / Perfect Fifth calm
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
      // Upper half of the scale (indices 4..len-1 -> 5th, 6th, 7th, 8va, 9th, 10th...)
      const lo = Math.min(len - 2, 4);
      const span = Math.max(2, len - lo);
      targetIdx = lo + (Math.floor(p * span * 1.99) % span);
    } else {
      // Grounding lower half (indices 0..Math.min(5, len-1) -> Root, 9th, 3rd, 5th)
      const hi = Math.min(len - 1, 5);
      targetIdx = Math.floor(p * (hi + 1)) % (hi + 1);
    }

    // Strictly guarantee non-repeating successive turnaround target pitches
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

    // Consonant accompanying interval biased strongly toward pure 3/2 Perfect Fifth or octave
    const harmonyRatio = opts.isCrest ? 3 / 2 : 1.0;

    this.lastPanSign = -this.lastPanSign;
    const pan = this.lastPanSign * (0.20 + p * 0.30);

    return {
      startHz: rootHz * startRatio * 2.0,
      endHz: rootHz * endRatio * 2.0,
      harmonyHz: rootHz * harmonyRatio * 2.0,
      pan
    };
  }

  /**
   * Sparse golden-ratio-timed ambient 1/f motif voice for living meditative music
   * without metronome loops.
   */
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

    const notes: AmbientMotifNote[] = [
      {
        freqHz: rootHz * scaleArr[idx] * 2.0,
        pan: pan1,
        delaySec: 0,
        weight: 0.72 + opts.coherence * 0.28
      }
    ];

    // Add a soft second stereo answer note spaced organically when bloom/coherence allow
    if (opts.bloom >= 0.35 && p > 0.32) {
      const extRatio =
        opts.voicing === 'open_fifth'
          ? 3 / 2
          : bar.colorRatios[(idx + this.barIndex) % bar.colorRatios.length];
      notes.push({
        freqHz: rootHz * extRatio * 2.0,
        pan: -pan1 * 0.85,
        delaySec: 0.75 + p * 0.85,
        weight: 0.45 + opts.bloom * 0.25
      });
    }

    // Golden-ratio derived breathy spacing between 3.4 s and 7.4 s (never a rigid clock)
    const nextWaitSec = 3.4 + ((p * 1.61803398875) % 1.0) * 4.0;
    return { notes, nextWaitSec };
  }
}
