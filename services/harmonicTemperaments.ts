import { TuningSystem } from '../types';

/**
 * Module-local temperament engine for the Bio-Harmonics instrument.
 *
 * Each temperament is a table of scale degrees (cents above the tonic, one octave).
 * Beat-to-beat RR ratios are mapped to the nearest degree in the *selected* temperament,
 * so switching temperament genuinely changes targets, cents deviation, and drone pitch.
 */

export interface ScaleDegree {
  /** Index within the temperament (0 = unison). */
  step: number;
  /** Cents above the tonic. */
  cents: number;
  /** Musical name (nearest 12-tone name for 19-EDO). */
  name: string;
  /** Short label for canvas annotations. */
  short: string;
  /** Perceptual consonance weight 0..1 (unison/octave = 1). */
  weight: number;
}

const NAMES_12: { name: string; short: string; weight: number }[] = [
  { name: 'Unison', short: 'P1', weight: 1.0 },
  { name: 'Minor 2nd', short: 'm2', weight: 0.35 },
  { name: 'Major 2nd', short: 'M2', weight: 0.55 },
  { name: 'Minor 3rd', short: 'm3', weight: 0.8 },
  { name: 'Major 3rd', short: 'M3', weight: 0.85 },
  { name: 'Perfect 4th', short: 'P4', weight: 0.9 },
  { name: 'Tritone', short: 'TT', weight: 0.25 },
  { name: 'Perfect 5th', short: 'P5', weight: 0.95 },
  { name: 'Minor 6th', short: 'm6', weight: 0.75 },
  { name: 'Major 6th', short: 'M6', weight: 0.8 },
  { name: 'Minor 7th', short: 'm7', weight: 0.55 },
  { name: 'Major 7th', short: 'M7', weight: 0.35 },
  { name: 'Octave', short: 'P8', weight: 1.0 }
];

const ratioToCents = (r: number) => 1200 * Math.log2(r);

// One-octave cent tables (13 entries incl. octave) for the 12-note temperaments.
const TABLES_12: Record<Exclude<TuningSystem, '19_EDO'>, number[]> = {
  JUST_INTONATION: [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8, 2].map(ratioToCents),
  PYTHAGOREAN: [1, 256 / 243, 9 / 8, 32 / 27, 81 / 64, 4 / 3, 729 / 512, 3 / 2, 128 / 81, 27 / 16, 16 / 9, 243 / 128, 2].map(ratioToCents),
  // Quarter-comma meantone: fifth = 696.578 c
  MEANTONE: [0, 76.0, 193.2, 310.3, 386.3, 503.4, 579.5, 696.6, 772.6, 889.7, 1006.8, 1082.9, 1200],
  // Werckmeister III
  WELL_TEMPERED: [0, 90.2, 192.2, 294.1, 390.2, 498.0, 588.3, 696.1, 792.2, 888.3, 996.1, 1092.2, 1200],
  '12_TET': Array.from({ length: 13 }, (_, i) => i * 100)
};

const buildDegrees = (system: TuningSystem): ScaleDegree[] => {
  if (system === '19_EDO') {
    return Array.from({ length: 20 }, (_, i) => {
      const cents = (i * 1200) / 19;
      const nearest = Math.max(0, Math.min(12, Math.round(cents / 100)));
      const base = NAMES_12[nearest];
      const offset = cents - nearest * 100;
      const exact = Math.abs(offset) < 0.5;
      return {
        step: i,
        cents,
        name: i === 0 ? 'Unison' : i === 19 ? 'Octave' : `Step ${i}/19 (${exact ? '' : '≈'}${base.short})`,
        short: i === 0 ? 'P1' : i === 19 ? 'P8' : `${i}\\19`,
        // Microtonal neighbours sound rougher than the 12-tone degree they approximate.
        weight: Math.max(0.15, base.weight - Math.min(0.3, Math.abs(offset) / 120))
      };
    });
  }
  return TABLES_12[system].map((cents, i) => ({ step: i, cents, ...NAMES_12[i] }));
};

const DEGREE_CACHE = new Map<TuningSystem, ScaleDegree[]>();
export const getScaleDegrees = (system: TuningSystem): ScaleDegree[] => {
  let d = DEGREE_CACHE.get(system);
  if (!d) {
    d = buildDegrees(system);
    DEGREE_CACHE.set(system, d);
  }
  return d;
};

/** Beat ratios beyond this (~1.3 : 1, ≈454 ¢) are almost always missed/ectopic beats, not music. */
export const ARTIFACT_CENTS = 454;

export interface BeatClassification {
  /** Signed cents of RR_n vs RR_{n-1}: + = beat lengthened (slowing), − = shortened (speeding). */
  signedCents: number;
  /** Nearest degree in the active temperament (by |signedCents|). */
  degree: ScaleDegree;
  /** Deviation from that degree, cents (signed toward larger interval). */
  deviation: number;
  /** 0..100 per-beat consonance. */
  consonance: number;
  isArtifact: boolean;
}

export const classifyBeat = (prevRr: number, rr: number, system: TuningSystem): BeatClassification => {
  const signedCents = 1200 * Math.log2(rr / prevRr);
  const mag = Math.abs(signedCents);
  const degrees = getScaleDegrees(system);
  let best = degrees[0];
  let bestErr = Infinity;
  for (const d of degrees) {
    const err = Math.abs(mag - d.cents);
    if (err < bestErr) {
      bestErr = err;
      best = d;
    }
  }
  const deviation = mag - best.cents;
  const isArtifact = mag > ARTIFACT_CENTS;
  // Tuning precision: full credit inside ±5 ¢, falls to zero at ±50 ¢ (a quarter-tone).
  const precision = Math.max(0, Math.min(1, 1 - (Math.abs(deviation) - 5) / 45));
  const consonance = isArtifact ? 0 : Math.round(100 * best.weight * precision);
  return { signedCents, degree: best, deviation, consonance, isArtifact };
};

/** Snap a frequency to the nearest scale degree of the temperament, referenced to C = 256 Hz. */
export const REFERENCE_C_HZ = 256;
const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export const snapToTemperament = (hz: number, system: TuningSystem): { hz: number; note: string } => {
  if (!(hz > 0)) return { hz: REFERENCE_C_HZ, note: 'C' };
  const degrees = getScaleDegrees(system);
  const totalCents = 1200 * Math.log2(hz / REFERENCE_C_HZ);
  const octave = Math.floor(totalCents / 1200);
  const within = totalCents - octave * 1200;
  let best = degrees[0];
  let bestErr = Infinity;
  for (const d of degrees) {
    const err = Math.abs(within - d.cents);
    if (err < bestErr) {
      bestErr = err;
      best = d;
    }
  }
  const snapped = REFERENCE_C_HZ * Math.pow(2, octave + best.cents / 1200);
  const pc = Math.round(best.cents / 100) % 12;
  const micro = system === '19_EDO' && Math.abs(best.cents - Math.round(best.cents / 100) * 100) > 0.5;
  const name = `${micro ? '≈' : ''}${NOTE_NAMES[pc]}${octave + 4}`;
  return { hz: snapped, note: micro ? `${name} (${best.step}\\19)` : name };
};

/** Lissajous frequency pair approximating a cent interval with small integers (for a stable figure). */
export const lissajousPair = (cents: number): [number, number] => {
  const r = Math.pow(2, Math.abs(cents) / 1200);
  let best: [number, number] = [1, 1];
  let bestErr = Infinity;
  for (let q = 1; q <= 16; q++) {
    const p = Math.round(r * q);
    if (p < q) continue;
    const err = Math.abs(1200 * Math.log2(p / q / r));
    // Prefer simpler ratios unless a more complex one is clearly closer.
    const score = err + (p + q) * 0.6;
    if (score < bestErr) {
      bestErr = score;
      best = [p, q];
    }
  }
  return best;
};
