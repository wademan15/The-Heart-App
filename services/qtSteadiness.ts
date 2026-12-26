import type { QtviMetrics } from '../types';

export interface QtSteadinessText {
  text: string;
  tone: 'teal' | 'amber' | 'rose' | 'none';
}

/** One wording for the QT variability index, wherever it is shown. */
export function describeQtSteadiness(m: QtviMetrics | null | undefined, plain: boolean): QtSteadinessText {
  switch (m?.riskBand) {
    case 'NORMAL':
      return { text: plain ? 'Steady from beat to beat' : 'Normal', tone: 'teal' };
    case 'BORDERLINE':
      return { text: plain ? 'Varies a little from beat to beat' : 'Borderline', tone: 'amber' };
    case 'ELEVATED':
      return { text: plain ? 'Varies clearly from beat to beat' : 'Elevated lability', tone: 'rose' };
    case 'TOO_NOISY':
      return {
        text: plain ? 'Sit still so the small changes show' : `Noise ${(m.qtNoiseMs ?? 0).toFixed(1)} ms hides the QT spread`,
        tone: 'none'
      };
    case 'NOT_AT_REST':
      return { text: plain ? 'Reads at rest, below 100 bpm' : 'Resting index: heart rate above 100 bpm', tone: 'none' };
    default:
      return {
        text: plain ? `Gathering beats: ${m?.beatCount ?? 0} of 60` : `Acquiring QT-RR pairs (${m?.beatCount ?? 0}/60)`,
        tone: 'none'
      };
  }
}
