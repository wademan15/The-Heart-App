import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Beat,
  StepAnalysis,
  analyzeStep,
  compositeScores,
  pickResonance,
  QUALITY_THRESHOLD
} from '../services/resonanceAnalysis';

export type ScanState = 'IDLE' | 'SCANNING' | 'COMPLETE' | 'NO_SIGNAL';
export type ScanPass = 'sweep' | 'refine';

export const RESONANCE_STEPS: number[] = [7.0, 6.5, 6.0, 5.5, 5.0, 4.5];

export interface ProtocolPreset {
  id: 'quick' | 'standard' | 'clinical';
  label: string;
  stepSec: number;
}

export const PROTOCOL_PRESETS: ProtocolPreset[] = [
  { id: 'quick', label: 'Quick · 1 min/step', stepSec: 60 },
  { id: 'standard', label: 'Standard · 2 min/step', stepSec: 120 },
  { id: 'clinical', label: 'Clinical · 3 min/step', stepSec: 180 }
];

export interface StepResult {
  frequency: number;
  pass: ScanPass;
  analysis: StepAnalysis;
  valid: boolean;
  retried: boolean;
  /** Composite resonance score 0–1 (recomputed across all valid steps). */
  score: number;
}

export interface ResonanceOutcome {
  best: number;
  refined: number;
  confidence: number;
}

interface QueuedStep {
  frequency: number;
  pass: ScanPass;
  retry: boolean;
}

/** Settle window discarded at the start of each step while breathing adapts. */
export const settleMsFor = (stepSec: number) => Math.min(20000, stepSec * 250);

const TICK_MS = 250;
const LIVE_ANALYSIS_EVERY = 4; // ticks → 1 Hz

/**
 * Lehrer–Vaschillo resonance sweep engine.
 * `rrIntervals` is the rolling beat-to-beat RR buffer (ms); new beats are detected
 * by diffing successive buffers so a capped / sliced buffer still works.
 */
export const useResonanceScan = (
  rrIntervals: number[],
  options: { stepSec: number; refine: boolean }
) => {
  const [status, setStatus] = useState<ScanState>('IDLE');
  const [currentStep, setCurrentStep] = useState<QueuedStep>({ frequency: RESONANCE_STEPS[0], pass: 'sweep', retry: false });
  const [elapsedSec, setElapsedSec] = useState(0);
  const [stepNumber, setStepNumber] = useState(0);
  const [plannedSteps, setPlannedSteps] = useState(RESONANCE_STEPS.length);
  const [results, setResults] = useState<StepResult[]>([]);
  const [outcome, setOutcome] = useState<ResonanceOutcome | null>(null);
  const [liveAnalysis, setLiveAnalysis] = useState<StepAnalysis | null>(null);

  const optsRef = useRef(options);
  optsRef.current = options;
  const statusRef = useRef<ScanState>('IDLE');
  statusRef.current = status;

  /** Last ~90 s of beats, absolute performance.now() time. Read by canvases. */
  const beatsRef = useRef<Beat[]>([]);
  /** performance.now() at the current step's start (= breath cycle origin). */
  const stepStartRef = useRef(0);
  const stepBeatsRef = useRef<Beat[]>([]);
  const queueRef = useRef<QueuedStep[]>([]);
  const currentRef = useRef<QueuedStep>(currentStep);
  const resultsRef = useRef<StepResult[]>([]);
  const stepSecRef = useRef(options.stepSec);
  const prevBufRef = useRef<number[]>(rrIntervals);
  const lastBeatTRef = useRef<number | null>(null);
  const lastWallIngestRef = useRef<number>(0);

  // ---- Beat ingestion -------------------------------------------------------
  useEffect(() => {
    const prev = prevBufRef.current;
    const cur = rrIntervals;
    prevBufRef.current = cur;
    if (cur === prev || !cur.length) return;

    const now = performance.now();
    const elapsedMs = lastWallIngestRef.current > 0 ? now - lastWallIngestRef.current : 0;

    let newCount = 0;
    if (!prev.length) newCount = Math.min(cur.length, 3);
    else if (cur.length > prev.length && cur[prev.length - 1] === prev[prev.length - 1]) {
      newCount = cur.length - prev.length;
    } else {
      const lastVal = cur[cur.length - 1];
      let constantTail = cur.length >= 6 && prev.length >= 4 && cur.length === prev.length;
      if (constantTail) {
        for (let i = cur.length - 6; i < cur.length; i++) {
          if (Math.abs(cur[i] - lastVal) > 0.05) {
            constantTail = false;
            break;
          }
        }
      }
      if (constantTail && Math.abs(prev[prev.length - 1] - lastVal) <= 0.05) {
        newCount =
          elapsedMs >= lastVal * 0.75
            ? Math.min(10, Math.max(1, Math.round(elapsedMs / lastVal)))
            : 0;
      } else {
        // Rolling buffer: find where prev's tail sits in cur.
        const k = Math.min(3, prev.length);
        const tail = prev.slice(-k);
        let found = -1;
        for (let j = cur.length - 1; j >= k - 1; j--) {
          let ok = true;
          for (let m = 0; m < k; m++) {
            if (cur[j - (k - 1) + m] !== tail[m]) {
              ok = false;
              break;
            }
          }
          if (ok) {
            found = j;
            break;
          }
        }
        newCount = found >= 0 ? cur.length - 1 - found : 1;
      }
    }
    newCount = Math.min(newCount, 10);
    if (newCount <= 0) return;
    lastWallIngestRef.current = now;

    const fresh = cur.slice(-newCount);
    const sum = fresh.reduce((a, b) => a + b, 0);
    let t: number;
    const last = lastBeatTRef.current;
    // Keep an RR-accurate beat clock; re-anchor to wall time if it drifts > 3 s.
    if (last !== null && Math.abs(last + sum - now) < 3000) t = last;
    else t = now - sum;

    const beats = beatsRef.current;
    for (const rr of fresh) {
      t += rr;
      const beat = { t, rr };
      beats.push(beat);
      if (statusRef.current === 'SCANNING') {
        const rel = t - stepStartRef.current;
        if (rel >= settleMsFor(stepSecRef.current) && rel <= stepSecRef.current * 1000) {
          stepBeatsRef.current.push({ t: rel, rr });
        }
      }
    }
    lastBeatTRef.current = t;
    const cutoff = now - 90000;
    while (beats.length && beats[0].t < cutoff) beats.shift();
  }, [rrIntervals]);

  // ---- Step control ---------------------------------------------------------
  const beginStep = useCallback((step: QueuedStep) => {
    currentRef.current = step;
    setCurrentStep(step);
    stepStartRef.current = performance.now();
    stepBeatsRef.current = [];
    setElapsedSec(0);
    setLiveAnalysis(null);
    setStepNumber((n) => n + 1);
  }, []);

  const startScan = useCallback(() => {
    stepSecRef.current = optsRef.current.stepSec;
    const queue = RESONANCE_STEPS.map((f) => ({ frequency: f, pass: 'sweep' as ScanPass, retry: false }));
    const first = queue.shift()!;
    queueRef.current = queue;
    resultsRef.current = [];
    setResults([]);
    setOutcome(null);
    setStepNumber(0);
    setPlannedSteps(RESONANCE_STEPS.length + (optsRef.current.refine ? 2 : 0));
    setStatus('SCANNING');
    statusRef.current = 'SCANNING';
    beginStep(first);
  }, [beginStep]);

  const stopScan = useCallback(() => {
    queueRef.current = [];
    setStatus('IDLE');
    statusRef.current = 'IDLE';
    setElapsedSec(0);
    setLiveAnalysis(null);
  }, []);

  const rescore = (list: StepResult[]): { list: StepResult[]; out: ResonanceOutcome | null } => {
    const scores = compositeScores(list);
    const next = list.map((r) => ({ ...r, score: scores.get(r.frequency) ?? 0 }));
    // Best result per frequency (a retry replaces a failed first attempt).
    const byFreq = new Map<number, StepResult>();
    for (const r of next) {
      const ex = byFreq.get(r.frequency);
      if (!ex || r.score > ex.score) byFreq.set(r.frequency, r);
    }
    const uniq = [...byFreq.values()];
    const out = pickResonance(
      uniq.map((r) => ({ frequency: r.frequency, score: r.score })),
      uniq.filter((r) => r.valid).map((r) => r.analysis.quality)
    );
    return { list: next, out };
  };

  const finishStep = useCallback(() => {
    const step = currentRef.current;
    const stepSec = stepSecRef.current;
    const windowMs = stepSec * 1000 - settleMsFor(stepSec);
    const analysis = analyzeStep(stepBeatsRef.current, step.frequency, windowMs);
    const valid = analysis.quality >= QUALITY_THRESHOLD && analysis.cycles >= 2;

    // A retried step replaces the failed attempt at the same frequency/pass.
    const kept = resultsRef.current.filter((r) => !(step.retry && r.frequency === step.frequency && r.pass === step.pass));
    const { list, out } = rescore([
      ...kept,
      { frequency: step.frequency, pass: step.pass, analysis, valid, retried: step.retry, score: 0 }
    ]);
    resultsRef.current = list;
    setResults(list);

    if (!valid && !step.retry) {
      queueRef.current.push({ ...step, retry: true });
      setPlannedSteps((p) => p + 1);
    }

    // Queue the refine pass once the coarse sweep (incl. retries) is done.
    if (!queueRef.current.length && step.pass === 'sweep' && optsRef.current.refine && out) {
      const measured = new Set(list.map((r) => r.frequency));
      const refine = [out.best - 0.25, out.best + 0.25]
        .filter((f) => f >= 4 && f <= 7.5 && !measured.has(f))
        .map((f) => ({ frequency: f, pass: 'refine' as ScanPass, retry: false }));
      queueRef.current.push(...refine);
      setPlannedSteps((p) => p - 2 + refine.length);
    } else if (!queueRef.current.length && step.pass === 'sweep' && optsRef.current.refine && !out) {
      setPlannedSteps((p) => p - 2);
    }

    const next = queueRef.current.shift();
    if (next) {
      beginStep(next);
      return;
    }
    setOutcome(out);
    setLiveAnalysis(null);
    const st: ScanState = out ? 'COMPLETE' : 'NO_SIGNAL';
    statusRef.current = st;
    setStatus(st);
  }, [beginStep]);

  // ---- 4 Hz tick ------------------------------------------------------------
  useEffect(() => {
    if (status !== 'SCANNING') return;
    let ticks = 0;
    const iv = setInterval(() => {
      const elapsed = (performance.now() - stepStartRef.current) / 1000;
      setElapsedSec(elapsed);
      ticks++;
      if (ticks % LIVE_ANALYSIS_EVERY === 0 && stepBeatsRef.current.length > 6) {
        const settle = settleMsFor(stepSecRef.current);
        setLiveAnalysis(
          analyzeStep(stepBeatsRef.current, currentRef.current.frequency, Math.max(1, elapsed * 1000 - settle))
        );
      }
      if (elapsed >= stepSecRef.current) finishStep();
    }, TICK_MS);
    return () => clearInterval(iv);
  }, [status, finishStep]);

  const stepSec = status === 'SCANNING' ? stepSecRef.current : options.stepSec;

  return {
    status,
    currentFreq: currentStep.frequency,
    currentPass: currentStep.pass,
    isRetry: currentStep.retry,
    elapsedSec,
    stepSec,
    settling: status === 'SCANNING' && elapsedSec * 1000 < settleMsFor(stepSec),
    stepNumber,
    plannedSteps,
    results,
    outcome,
    liveAnalysis,
    startScan,
    stopScan,
    beatsRef,
    stepStartRef
  };
};
