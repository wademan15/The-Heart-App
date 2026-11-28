import { useState, useEffect, useRef, useCallback } from 'react';

export type ScanState = 'IDLE' | 'SCANNING' | 'COMPLETE';
export type FrequencyStep = 6.5 | 6.0 | 5.5 | 5.0 | 4.5;

export interface StepResult {
  frequency: FrequencyStep;
  rsaAmplitude: number; // Peak-to-trough HR swing (BPM)
  rmssdEstimate: number; // Step RMSSD (ms)
  coherence: number; // Normalized 0-100 score
}

export const RESONANCE_STEPS: FrequencyStep[] = [6.5, 6.0, 5.5, 5.0, 4.5];

export const useResonanceScan = (bpm: number, rrIntervals: number[], stepDurationSec = 30) => {
  const [status, setStatus] = useState<ScanState>('IDLE');
  const [currentFreq, setCurrentFreq] = useState<FrequencyStep>(6.5);
  const [progress, setProgress] = useState(0);
  const [timeLeft, setTimeLeft] = useState(stepDurationSec);
  const [results, setResults] = useState<StepResult[]>([]);
  const [bestFreq, setBestFreq] = useState<FrequencyStep | null>(null);
  const [currentAmplitude, setCurrentAmplitude] = useState(0);

  const hrSamplesRef = useRef<number[]>([]);
  const rrSnapshotRef = useRef<number[]>([]);
  const resultsRef = useRef<StepResult[]>([]);
  resultsRef.current = results;
  const stepDurRef = useRef(stepDurationSec);
  stepDurRef.current = stepDurationSec;

  const resetStepMetrics = useCallback(() => {
    hrSamplesRef.current = [];
    rrSnapshotRef.current = [];
    setProgress(0);
    setTimeLeft(stepDurRef.current);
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
    setProgress(0);
    setTimeLeft(stepDurRef.current);
    setCurrentAmplitude(0);
  }, []);

  const computeRobustAmplitude = (hrs: number[]): number => {
    if (hrs.length < 2) return 0;
    const sorted = [...hrs].sort((a, b) => a - b);
    // 5th–95th percentile range resists single-beat artifact spikes
    const loIdx = Math.floor(sorted.length * 0.05);
    const hiIdx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
    const amp = sorted[hiIdx] - sorted[loIdx];
    return amp > 45 || amp < 0 ? 0 : amp;
  };

  const computeRmssd = (rrs: number[]): number => {
    if (rrs.length < 3) return 0;
    let sumSq = 0;
    let count = 0;
    for (let i = 1; i < rrs.length; i++) {
      const diff = rrs[i] - rrs[i - 1];
      if (Math.abs(diff) < 350) {
        sumSq += diff * diff;
        count++;
      }
    }
    return count > 0 ? Math.sqrt(sumSq / count) : 0;
  };

  const finishStep = useCallback(
    (stepFreq: FrequencyStep) => {
      const safeAmp = computeRobustAmplitude(hrSamplesRef.current);
      const rmssdEstimate = computeRmssd(rrSnapshotRef.current);

      const newResult: StepResult = {
        frequency: stepFreq,
        rsaAmplitude: safeAmp,
        rmssdEstimate,
        coherence: Math.min(100, Math.round((safeAmp / 18) * 100))
      };

      const updatedResults = [...resultsRef.current, newResult];
      resultsRef.current = updatedResults;
      setResults(updatedResults);

      const currentIndex = RESONANCE_STEPS.indexOf(stepFreq);
      if (currentIndex < RESONANCE_STEPS.length - 1) {
        setCurrentFreq(RESONANCE_STEPS[currentIndex + 1]);
        resetStepMetrics();
      } else {
        setStatus('COMPLETE');
        if (updatedResults.length > 0) {
          const winner = updatedResults.reduce((prev, curr) =>
            curr.rsaAmplitude > prev.rsaAmplitude ? curr : prev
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

    const dur = stepDurRef.current;
    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000;
      const p = Math.min(100, (elapsed / dur) * 100);
      setProgress(p);
      setTimeLeft(Math.max(0, dur - elapsed));

      if (hrSamplesRef.current.length >= 2) {
        setCurrentAmplitude(computeRobustAmplitude(hrSamplesRef.current));
      }

      if (elapsed >= dur) {
        clearInterval(interval);
        finishStep(currentFreq);
      }
    }, 100);

    return () => clearInterval(interval);
  }, [status, currentFreq, finishStep]);

  // Capture HR & instantaneous RR while scanning
  useEffect(() => {
    if (status !== 'SCANNING') return;
    if (bpm > 30 && bpm < 200) {
      hrSamplesRef.current.push(bpm);
    }
    if (rrIntervals.length > 0) {
      const latestRr = rrIntervals[rrIntervals.length - 1];
      if (latestRr > 300 && latestRr < 2000) {
        rrSnapshotRef.current.push(latestRr);
      }
    }
  }, [status, bpm, rrIntervals]);

  return {
    status,
    currentFreq,
    progress,
    timeLeft,
    results,
    bestFreq,
    startScan,
    stopScan,
    currentAmplitude
  };
};
