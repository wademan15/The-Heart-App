import { useState, useEffect, useRef, useCallback } from 'react';

export type ScanState = 'IDLE' | 'SCANNING' | 'COMPLETE';
export type FrequencyStep = 6.5 | 6.0 | 5.5 | 5.0 | 4.5;

export interface StepResult {
  frequency: number;
  rsaAmplitude: number; // Max HR - Min HR (BPM)
  coherence: number;
}

const STEP_DURATION = 30; // Seconds per frequency
const STEPS: FrequencyStep[] = [6.5, 6.0, 5.5, 5.0, 4.5];

export const useResonanceScan = (bpm: number, rrIntervals: number[]) => {
  const [status, setStatus] = useState<ScanState>('IDLE');
  const [currentFreq, setCurrentFreq] = useState<FrequencyStep>(6.5);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<StepResult[]>([]);
  const [bestFreq, setBestFreq] = useState<number | null>(null);
  const [currentAmplitude, setCurrentAmplitude] = useState(0);

  const minHrRef = useRef(999);
  const maxHrRef = useRef(0);
  const resultsRef = useRef<StepResult[]>([]);
  resultsRef.current = results;

  const resetStepMetrics = useCallback(() => {
    minHrRef.current = 999;
    maxHrRef.current = 0;
    setProgress(0);
    setCurrentAmplitude(0);
  }, []);

  const startScan = useCallback(() => {
    setStatus('SCANNING');
    setCurrentFreq(6.5);
    setResults([]);
    resultsRef.current = [];
    setBestFreq(null);
    resetStepMetrics();
  }, [resetStepMetrics]);

  const stopScan = useCallback(() => {
    setStatus('IDLE');
    setResults([]);
    resultsRef.current = [];
    setProgress(0);
    setCurrentAmplitude(0);
  }, []);

  const finishStep = useCallback(
    (stepFreq: FrequencyStep) => {
      let amplitude = 0;
      if (minHrRef.current !== 999 && maxHrRef.current !== 0) {
        amplitude = maxHrRef.current - minHrRef.current;
      }
      const safeAmp = amplitude > 40 || amplitude < 0 ? 0 : amplitude;

      const newResult: StepResult = {
        frequency: stepFreq,
        rsaAmplitude: safeAmp,
        coherence: Math.min(100, Math.round((safeAmp / 20) * 100))
      };

      const updatedResults = [...resultsRef.current, newResult];
      resultsRef.current = updatedResults;
      setResults(updatedResults);

      const currentIndex = STEPS.indexOf(stepFreq);
      if (currentIndex < STEPS.length - 1) {
        setCurrentFreq(STEPS[currentIndex + 1]);
        resetStepMetrics();
      } else {
        setStatus('COMPLETE');
        if (updatedResults.length > 0) {
          const winner = updatedResults.reduce((prev, current) =>
            prev.rsaAmplitude > current.rsaAmplitude ? prev : current
          );
          setBestFreq(winner.frequency);
        } else {
          setBestFreq(6.0);
        }
      }
    },
    [resetStepMetrics]
  );

  // Step progress timer
  useEffect(() => {
    if (status !== 'SCANNING') return;

    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000;
      const p = Math.min(100, (elapsed / STEP_DURATION) * 100);
      setProgress(p);

      if (minHrRef.current !== 999 && maxHrRef.current !== 0) {
        setCurrentAmplitude(Math.max(0, maxHrRef.current - minHrRef.current));
      }

      if (elapsed >= STEP_DURATION) {
        clearInterval(interval);
        finishStep(currentFreq);
      }
    }, 100);

    return () => clearInterval(interval);
  }, [status, currentFreq, finishStep]);

  // Capture HR swing on every BPM update while scanning
  useEffect(() => {
    if (status !== 'SCANNING') return;
    if (bpm > 0) {
      if (bpm > maxHrRef.current) maxHrRef.current = bpm;
      if (bpm < minHrRef.current) minHrRef.current = bpm;
    }
  }, [status, bpm, rrIntervals]);

  return { status, currentFreq, progress, results, bestFreq, startScan, stopScan, currentAmplitude };
};
