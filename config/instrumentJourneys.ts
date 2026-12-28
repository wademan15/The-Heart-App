import type { DiagnosticsMetrics } from '../types.ts';

/**
 * What each instrument's own journey follows: the one number that instrument exists to move,
 * which way is better, and a first goal until the person's own normal is known.
 */
export interface InstrumentJourneySpec {
  /** Intuitive and Empirical names of the measure. */
  label: { plain: string; exact: string };
  unit: string;
  decimals: number;
  /** 'range' has no better direction: the journey is learning your own usual range. */
  direction: 'up' | 'down' | 'range';
  /** Goal before the person's own normal is known. */
  firstGoal?: number;
  /** Smallest change worth calling a change. */
  minStep: number;
  /** 'live' is followed second by second; 'result' is a finished test or trial. */
  mode: 'live' | 'result';
  /** Reads the measure from the shared diagnostics; instruments with their own number hand it in. */
  read?: (d: DiagnosticsMetrics) => number | null | undefined;
  /** Goes up when the number itself is replaced: older visits stay saved but no longer count. */
  measure?: number;
  /** The number adds up over the visit (seconds) instead of moving up and down; a visit counts with its last value. */
  total?: { keepFrom: number; keepDetail: string; last: { need: number; detail: string } };
  /** The instrument already sounds its own arrival cue. */
  ownCue?: boolean;
  /** Measured by its own sensor (microphone), so no heart sensor is needed. */
  ownSensor?: boolean;
}

const positive = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

const pct = (
  plain: string,
  exact: string,
  firstGoal: number,
  rest: Partial<InstrumentJourneySpec> = {}
): InstrumentJourneySpec => ({
  label: { plain, exact },
  unit: '%',
  decimals: 0,
  direction: 'up',
  firstGoal,
  minStep: 4,
  mode: 'live',
  ...rest
});

export const INSTRUMENT_JOURNEYS: Record<string, InstrumentJourneySpec> = {
  // Vagal hub
  vagal_dynamics: {
    label: { plain: 'Brake strength', exact: 'Deceleration (DC)' },
    unit: 'ms',
    decimals: 1,
    direction: 'up',
    firstGoal: 10,
    minStep: 1,
    mode: 'live',
    read: d => (d.shortTermPrsa?.ready ? positive(d.shortTermPrsa.dcMs) : null),
    ownCue: true
  },
  polyvagal: pct('Calm side', 'Parasympathetic axis', 60, {
    read: d => (d.bivariateAutonomic?.ready ? positive(d.bivariateAutonomic.parasympatheticAxis) : null)
  }),
  poincare: {
    label: { plain: 'Beat-to-beat play', exact: 'SD1' },
    unit: 'ms',
    decimals: 0,
    direction: 'up',
    firstGoal: 30,
    minStep: 3,
    mode: 'live',
    read: d => positive(d.sd1)
  },
  lens: pct('Choppy turns', 'PIP', 45, {
    direction: 'down',
    minStep: 3,
    read: d => (d.costaHrf?.ready ? positive(d.costaHrf.pip) : null)
  }),
  hysteresis: pct('Bounce back', 'Recovery elasticity', 80),
  vagal_age: {
    label: { plain: 'Body age', exact: 'Vagal bio-age' },
    unit: 'years',
    decimals: 0,
    direction: 'down',
    minStep: 2,
    mode: 'live',
    read: d => positive(d.vagalPhysioAge)
  },
  // Measure 2 is the reserve on the instrument's own dial; visits before it followed another number
  neuro: pct('Focus reserve', 'Cognitive reserve', 65, { measure: 2 }),
  reflex_battery: {
    label: { plain: 'Deep breath swing', exact: 'E:I heart-rate swing' },
    unit: 'bpm',
    decimals: 1,
    direction: 'up',
    firstGoal: 15,
    minStep: 2,
    mode: 'result'
  },
  // Resonance
  mayer: pct('Slow wave purity', '0.1 Hz Mayer purity', 60, { read: d => positive(d.mayerPurity) }),
  resonance: pct('Following the pace', 'Sweep fit R²', 70, { ownCue: true }),
  spectral: {
    label: { plain: 'One clear wave', exact: 'Coherence ratio' },
    unit: 'ratio',
    decimals: 2,
    direction: 'up',
    firstGoal: 1,
    minStep: 0.2,
    mode: 'live'
  },
  cardiopulmonary: pct('Breath-heart match', 'Heart-lung coupling', 60, { ownCue: true }),
  pacer: pct('Heart with breath', 'Phase lock', 60, { read: d => positive(d.lissajousLock) }),
  // ECG
  ecg: {
    label: { plain: 'Beat recovery time', exact: 'QTc' },
    unit: 'ms',
    decimals: 0,
    direction: 'range',
    minStep: 8,
    mode: 'live',
    read: d => (d.pmdEcgActive ? positive(d.qtc) : null)
  },
  pulse: {
    label: { plain: 'Heart rate', exact: 'Mean heart rate' },
    unit: 'bpm',
    decimals: 0,
    direction: 'range',
    minStep: 2,
    mode: 'live',
    read: d => positive(d.meanHr30s) ?? positive(d.meanHr)
  },
  alternans: {
    label: { plain: 'Every-other wobble', exact: 'T-wave alternation' },
    unit: 'µV',
    decimals: 1,
    direction: 'range',
    minStep: 3,
    mode: 'live',
    read: d => (d.twa?.status === 'TRACKING' && Number.isFinite(d.twa.deltaUv) ? d.twa.deltaUv : null)
  },
  loop: pct('Loop steadiness', 'Loop consistency', 85),
  carrier: pct('Steady signal wave', 'Carrier integrity', 80, {
    read: d => (d.pmdEcgActive ? positive(d.carrierIntegrity) : null)
  }),
  strata: pct('Beats alike', 'Beat shape match', 95, {
    minStep: 2,
    read: d => (d.oddBeats && d.oddBeats.beats >= 20 ? (1 - d.oddBeats.odd / d.oddBeats.beats) * 100 : null)
  }),
  // Nonlinear
  resilience: pct('Adaptability score', 'Multiscale score', 70),
  lorenz: {
    label: { plain: 'Orbit complexity', exact: 'Attractor dimension' },
    unit: 'D2',
    decimals: 2,
    direction: 'range',
    minStep: 0.1,
    mode: 'live',
    read: d => positive(d.lorenzDimension)
  },
  recurrence: pct('Repeating patterns', 'RQA determinism', 0, {
    direction: 'range',
    firstGoal: undefined,
    read: d => (d.rqa && d.rqa.state !== 'CALIBRATING' ? positive(d.rqa.det) : null)
  }),
  distribution: {
    label: { plain: 'Rhythm tension', exact: 'Baevsky stress index' },
    unit: 'SI',
    decimals: 0,
    direction: 'down',
    firstGoal: 100,
    minStep: 10,
    mode: 'live',
    read: d => positive(d.stressIndex)
  },
  syntropy_wave: pct('Order in the rhythm', 'Syntropy index', 60, {
    read: d => ((d.syntropy?.beatCount ?? 0) >= 64 ? positive(d.syntropy?.syntropyIndex) : null)
  }),
  // Mechanics
  seismic: pct('Valve clarity', 'Valve crispness', 65),
  spark: {
    label: { plain: 'Spark to thud', exact: 'Pre-ejection period' },
    unit: 'ms',
    decimals: 0,
    direction: 'range',
    minStep: 5,
    mode: 'live'
  },
  vascular: {
    label: { plain: 'Pulse travel time', exact: 'Pulse transit time' },
    unit: 'ms',
    decimals: 0,
    direction: 'range',
    minStep: 8,
    mode: 'live'
  },
  biomechanical: pct('Body stillness', 'Postural calm', 75),
  zeropoint: pct('Beat rest', 'Zero-point score', 70, { read: d => positive(d.zpScore) }),
  // Acoustic
  sonic: {
    label: { plain: 'Smooth voice', exact: 'Harmonics-to-noise' },
    unit: 'dB',
    decimals: 1,
    direction: 'up',
    firstGoal: 18,
    minStep: 1,
    mode: 'live',
    ownSensor: true
  },
  tuner: {
    label: { plain: 'Earth tone match', exact: 'Schumann lock score' },
    unit: '%',
    decimals: 0,
    direction: 'range',
    minStep: 4,
    mode: 'live',
    read: d => positive(d.schumannLockScore)
  },
  harmonics: pct('Musical fit', 'Interval consonance', 70),
  // Contemplative
  bentov_wave: {
    label: { plain: 'Longest steady wave', exact: 'Longest wave lock' },
    unit: 's',
    decimals: 0,
    direction: 'up',
    firstGoal: 10,
    minStep: 3,
    mode: 'result'
  },
  interoception_lab: pct('Beats felt', 'Counting accuracy', 70, { mode: 'result' }),
  time_dilation: pct('Off from clock time', 'Production error', 15, {
    direction: 'down',
    minStep: 2,
    mode: 'result'
  }),
  prestimulus_lab: {
    label: { plain: 'Clean trials', exact: 'Clean trials' },
    unit: 'trials',
    decimals: 0,
    direction: 'up',
    firstGoal: 20,
    minStep: 5,
    mode: 'result'
  },
  // Frontier
  hvmb_heart: pct('Smooth spiral', 'Spiral flow', 65, {
    read: d => (d.hvmb && d.hvmb.mobiusState !== 'CALIBRATING' ? positive(d.hvmb.spiralFlow) : null)
  }),
  mcg_dipole: {
    label: { plain: 'Signal strength', exact: 'R-wave amplitude' },
    unit: 'mV',
    decimals: 2,
    direction: 'range',
    minStep: 0.1,
    mode: 'live',
    read: d => (d.pmdEcgActive ? positive(d.carrierAmp) : null)
  },
  heart_dna: pct('Braided rhythms', 'Harmonic coupling', 60, {
    read: d =>
      d.heartDna && d.heartDna.dominantMode !== 'CALIBRATING'
        ? positive(d.heartDna.conformationalCouplingIndex)
        : null
  }),
  bioinfo_carrier: pct('Track clarity', 'Channel quality', 75),
  // Dyadic and memory
  dyadic_sync: pct('Two hearts in step', 'Phase-lock value', 60),
  space_weather: {
    label: { plain: 'Beat play today', exact: 'RMSSD today' },
    unit: 'ms',
    decimals: 0,
    direction: 'range',
    minStep: 4,
    mode: 'live',
    read: d => positive(d.rmssd)
  },
  coherence_memory: pct('Heart steadiness', 'Coherence score', 60, { read: d => positive(d.coherenceScore), ownCue: true }),
  // Diagnostics
  telemetry: pct('Signal quality', 'Signal quality index', 95, {
    minStep: 2,
    read: d => positive(d.signalQualityIndex)
  }),
  diagnostics: {
    label: { plain: 'Overall flexibility', exact: 'SDNN' },
    unit: 'ms',
    decimals: 0,
    direction: 'up',
    firstGoal: 50,
    minStep: 5,
    mode: 'live',
    read: d => positive(d.sdnn)
  }
};

/** Views that follow a number of their own, beside the one their instrument follows. */
export const VIEW_JOURNEYS: Record<string, InstrumentJourneySpec> = {
  seismic_still: {
    label: { plain: 'Time still', exact: 'Time still' },
    unit: 's',
    decimals: 0,
    direction: 'up',
    firstGoal: 60,
    minStep: 15,
    mode: 'live',
    ownCue: true,
    total: {
      keepFrom: 30,
      keepDetail: 'Stay still for 30 seconds.',
      last: { need: 300, detail: 'Five still minutes in one visit.' }
    }
  }
};

export const journeySpecOf = (id: string): InstrumentJourneySpec | undefined => INSTRUMENT_JOURNEYS[id] ?? VIEW_JOURNEYS[id];
