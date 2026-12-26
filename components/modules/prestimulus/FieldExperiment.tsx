import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { analyzeFieldRun, type FieldAim } from '../../../services/fieldExperimentDsp';
import { fieldRunner } from '../../../services/fieldRng';
import { liveSessionGate } from '../../../services/liveSessionGate';
import type { PersistenceGuardResult } from '../../../services/prestimulus_labDsp';
import type { CanvasDrawContext } from '../../shared/CanvasStage';
import { useLens } from '../../shared/DualLensCard';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import { FieldEmpiricalBento } from './FieldEmpiricalBento';
import { FieldIntuitiveBento, type FieldMinutes, type FieldViewProps } from './FieldIntuitiveBento';
import {
  FIELD_REVEAL_MS,
  buildFieldTrace,
  describeFieldEvidence,
  describeFieldRun,
  drawFieldCanvas,
  formatClock
} from './fieldIntuitiveCanvas';
import { drawEvidenceCurve } from './prestimulusIntuitiveCanvas';
import type { ExperimentLedger } from './useExperimentLedger';

interface FieldExperimentProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  /** Live coherence score, 0 to 100 */
  coherenceScore: number;
  /** Signal is live, fresh and clean right now */
  signalClean: boolean;
  canStart: boolean;
  startTitle: string;
  guard: PersistenceGuardResult;
  ledger: ExperimentLedger;
  experimentSwitch: React.ReactNode;
  recordActions: React.ReactNode;
}

/** Seconds between copies of a running strap run to disk. */
const SAVE_EVERY_SEC = 30;

const subscribe = (onChange: () => void) => fieldRunner.subscribe(onChange);
const getState = () => fieldRunner.getState();

/** Heart Field: runs the experiment, keeps its record, and feeds the lens view in use. */
export const FieldExperiment: React.FC<FieldExperimentProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  coherenceScore,
  signalClean,
  canStart,
  startTitle,
  guard,
  ledger,
  experimentSwitch,
  recordActions
}) => {
  const { isIntuitive } = useLens();
  const state = useSyncExternalStore(subscribe, getState);
  const isRunning = state.status === 'running';
  const [aim, setAim] = useState<FieldAim>('up');
  const [minutes, setMinutes] = useState<FieldMinutes>(10);

  const coherenceRef = useRef<number | null>(null);
  coherenceRef.current = signalClean && Number.isFinite(coherenceScore) ? Math.round(coherenceScore * 10) / 10 : null;

  const { saveFieldProgress, recordField } = ledger;

  const start = () => {
    if (!canStart || isRunning) return;
    const suffix = crypto.getRandomValues(new Uint8Array(1))[0].toString(16);
    fieldRunner.start({
      id: `hf-${Date.now().toString(36)}-${suffix}`,
      aim,
      minutes,
      origin: guard.origin,
      readCoherence: () => coherenceRef.current
    });
    const run = fieldRunner.runToSave();
    if (run?.origin === 'HARDWARE') saveFieldProgress(run);
  };

  const stop = useCallback(
    (reason: string) => {
      const run = fieldRunner.stop();
      if (run?.origin === 'HARDWARE') recordField(run, reason);
    },
    [recordField]
  );

  // Keep strap runs on disk as they go, and put a finished one on record
  useEffect(
    () =>
      fieldRunner.subscribe(s => {
        if (s.status === 'running' && s.elapsedSec > 0 && s.elapsedSec % SAVE_EVERY_SEC === 0) {
          const run = fieldRunner.runToSave();
          if (run?.origin === 'HARDWARE') saveFieldProgress(run);
        }
        const done = s.result?.run;
        if (done?.completed && done.origin === 'HARDWARE') recordField(done);
      }),
    [saveFieldProgress, recordField]
  );

  // The run belongs to one signal source: a disconnect or a switch to demo ends it
  const startedOrigin = useRef(guard.origin);
  useEffect(() => {
    if (!isRunning) {
      startedOrigin.current = guard.origin;
    } else if (guard.origin !== startedOrigin.current && guard.reason !== 'NO_SIGNAL') {
      stop(guard.reason === 'DISCONNECTED' ? 'strap disconnected' : 'signal source changed');
    }
  }, [guard, isRunning, stop]);
  useEffect(() => {
    if (isHidden || !isPowered) stop(isPowered ? 'hidden' : 'powered off');
  }, [isHidden, isPowered, stop]);
  useEffect(() => () => stop('left the page'), [stop]);

  useEffect(() => {
    liveSessionGate.set('field-run', isRunning);
    return () => liveSessionGate.set('field-run', false);
  }, [isRunning]);

  // --- What is on screen: the run just ended, else the newest one on record ---
  const shown = useMemo(() => {
    if (isRunning) return null;
    if (state.result) return state.result;
    return ledger.lastFieldRun && { run: ledger.lastFieldRun, analysis: analyzeFieldRun(ledger.lastFieldRun) };
  }, [isRunning, state.result, ledger.lastFieldRun]);
  const trace = useMemo(() => (shown?.run.completed ? buildFieldTrace(shown.run) : null), [shown]);

  // A run that finishes while you watch draws its line once, slowly
  const [isRevealing, setIsRevealing] = useState(false);
  const revealStartRef = useRef(0);
  const wasRunning = useRef(isRunning);
  useEffect(() => {
    const justFinished = wasRunning.current && !isRunning && Boolean(state.result?.run.completed);
    wasRunning.current = isRunning;
    if (!justFinished) return;
    revealStartRef.current = performance.now();
    setIsRevealing(true);
    const timer = window.setTimeout(() => setIsRevealing(false), FIELD_REVEAL_MS + 100);
    return () => window.clearTimeout(timer);
  }, [isRunning, state.result]);

  const runningSec = state.minutes * 60;
  const drawField = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      const t = isRevealing ? Math.min(1, (performance.now() - revealStartRef.current) / FIELD_REVEAL_MS) : 1;
      drawFieldCanvas(ctx, width, height, {
        trace,
        coherence: isRunning ? state.coherence : (trace?.coherence ?? []),
        totalSec: isRunning ? runningSec : (trace?.totalSec ?? 1),
        progress: 1 - (1 - t) ** 2,
        message: isRunning
          ? `${formatClock(state.elapsedSec)} of ${state.minutes}:00`
          : shown
            ? 'Stopped early'
            : 'The path of the bits appears here when a run ends',
        labels: isIntuitive
          ? { withAim: 'Your way', against: 'The other way', band: 'Pure chance stays in this band', coherence: 'Heart steadiness' }
          : { withAim: 'aimed +', against: 'aimed -', band: '95% chance envelope', coherence: 'coherence 0-100' },
        isDarkMode
      });
    },
    [trace, shown, isRunning, isRevealing, isIntuitive, isDarkMode, state, runningSec]
  );

  const evidence = ledger.fieldEvidence;
  const curve = evidence?.curve;
  const drawEvidence = useMemo(
    () =>
      curve?.length
        ? ({ ctx, width, height }: CanvasDrawContext) =>
            drawEvidenceCurve(ctx, width, height, {
              curve,
              isDarkMode,
              labels: isIntuitive
                ? { above: 'Your way', below: 'The other way', band: 'Pure chance stays in this band' }
                : { above: 'Z +', below: 'Z -', band: 'chance band, Z = +/-1.96' }
            })
        : null,
    [curve, isDarkMode, isIntuitive]
  );

  const shownAim = isRunning ? state.aim : aim;
  const coaching: IntuitiveLiveCoaching = isRunning
    ? {
        text: `Hold "${shownAim}" gently in mind and breathe slow and even. The bits stay hidden until the end.`,
        tone: 'teal'
      }
    : canStart
      ? { text: 'Pick up or down, then let your heart settle into a steady rhythm while the bits run.', tone: 'slate' }
      : { text: startTitle, tone: 'sky' };

  const view: FieldViewProps = {
    isDarkMode,
    isHidden,
    isPowered,
    experimentSwitch,
    recordActions,
    isRunning,
    canStart,
    startTitle: canStart ? 'Locks your aim and length, then starts drawing bits' : startTitle,
    aim: shownAim ?? aim,
    minutes: isRunning ? (state.minutes as FieldMinutes) : minutes,
    elapsedSec: state.elapsedSec,
    onAim: setAim,
    onMinutes: setMinutes,
    onStart: start,
    onStop: () => stop('stopped by hand'),
    drawField,
    isRevealing,
    fieldRedrawKey: `${state.status}-${state.elapsedSec}-${shown?.run.id}-${isDarkMode}-${isIntuitive}`,
    drawEvidence,
    evidenceRedrawKey: `${curve?.join()}-${isDarkMode}-${isIntuitive}`
  };

  return isIntuitive ? (
    <FieldIntuitiveBento
      {...view}
      coaching={coaching}
      thisRun={
        isRunning
          ? { headline: 'Running', detail: 'Results open when the time is up.' }
          : describeFieldRun(shown?.run ?? null, shown?.analysis ?? null)
      }
      soFar={describeFieldEvidence(evidence)}
    />
  ) : (
    <FieldEmpiricalBento
      {...view}
      analysis={shown?.run.completed ? shown.analysis : null}
      provenance={(shown?.run.origin ?? guard.origin) === 'HARDWARE' ? 'MEASURED' : 'MODEL'}
      evidence={evidence}
    />
  );
};
