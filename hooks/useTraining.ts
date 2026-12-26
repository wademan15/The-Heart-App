import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { PracticeSource } from '../services/calmSessionJournal';
import { sensoryCueEngine } from '../services/sensoryCueEngine';
import { trainingEngine, type TrainingCue, type TrainingState } from '../services/coherenceTraining';
import type { DiagnosticsMetrics } from '../types';

/** Beats arrive about once a second; past this the strap has gone quiet. */
const STALE_BEAT_MS = 8000;

export interface TrainingSignal {
  running: boolean;
  startedAtMs: number | null;
  source: PracticeSource | null;
  lastBeatAtMs: number;
  diagnostics: DiagnosticsMetrics;
  getBalance: () => number;
}

/** The balance score is held down while beats are noisy or irregular, so those seconds say nothing about training. */
function readScore(s: TrainingSignal, nowMs: number): number | null {
  if (nowMs - s.lastBeatAtMs > STALE_BEAT_MS) return null;
  const q = s.diagnostics.sanitizerReport;
  if (q && (q.epochRejected || q.validEpochPct < 80 || q.ecgHighFreqNoiseFlag || q.irregularRhythmDetected)) return null;
  const score = s.getBalance();
  return score > 0 ? score : null;
}

export function playTrainingCue(cue: TrainingCue): void {
  if (cue === 'high') sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.5, force: true });
  else sensoryCueEngine.playChime('bowl', { freqHz: 216, gainScale: 0.25, force: true });
}

/** Mount once, in App: feeds the training count every second, on whichever tab is open. */
export function useTrainingFeed(readSignal: () => TrainingSignal): void {
  const readRef = useRef(readSignal);
  readRef.current = readSignal;
  useEffect(() => {
    trainingEngine.onCue = playTrainingCue;
    const id = window.setInterval(() => {
      const s = readRef.current();
      const now = Date.now();
      trainingEngine.tick(
        { running: s.running, sessionKey: s.startedAtMs, source: s.source, score: s.running ? readScore(s, now) : null },
        now
      );
    }, 1000);
    return () => {
      window.clearInterval(id);
      trainingEngine.onCue = null;
    };
  }, []);
}

export function useTrainingState(): TrainingState {
  return useSyncExternalStore(trainingEngine.subscribe, trainingEngine.getState);
}
