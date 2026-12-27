import React, { useContext, useEffect, useRef, useState } from 'react';
import { Activity } from 'lucide-react';
import type { DiagnosticsMetrics } from '../../../types';
import { ModuleFocusContext, ModuleWrapper } from '../../ModuleWrapper';
import { useLens } from '../../shared/DualLensCard';
import { HeaderStatusReadout } from '../../shared/ModuleTemplatePrimitives';
import { audioArbiter } from '../../../services/audioArbiter';
import { sensoryCueEngine } from '../../../services/sensoryCueEngine';
import { breathSessionBridge } from '../../../services/breathSessionBridge';
import { useChartColors } from '../../../hooks/useChartColors';
import { ReflexIntuitiveBento } from '../reflex/ReflexIntuitiveBento';
import {
  ReflexEmpiricalBento,
  type EmpiricalReflexStepDef
} from '../reflex/ReflexEmpiricalBento';
import {
  INTUITIVE_REFLEX_STEPS,
  computeReflexSubPhase,
  deepBreathCycleSec,
  type ReflexStepId
} from '../reflex/reflexIntuitiveCanvas';

const REFLEX_STEPS: EmpiricalReflexStepDef[] = [
  {
    id: 'deep_breath',
    title: '1. Deep Breath Test (6 BPM)',
    durationSec: 60,
    targetArm: 'Vagal Efferent',
    normalRule: 'dHR > 15 bpm',
    instruction:
      'Breathe smoothly at 5s inhale / 5s exhale (6 breaths/min) for 60s. Maximal E:I heart-rate swing indexes parasympathetic reserve.'
  },
  {
    id: 'valsalva',
    title: '2. 4-Phase Valsalva Maneuver',
    durationSec: 60,
    targetArm: 'Baroreflex (Phases I-IV)',
    normalRule: 'Valsalva Ratio > 1.20',
    instruction:
      'Rest 10s (Baseline) -> Exhale gently against closed glottis 15s (Phases I-II) -> Release & breathe normally 35s (Phases III-IV overshoot).'
  },
  {
    id: 'stand_30_15',
    title: '3. Lying-to-Standing 30:15',
    durationSec: 60,
    targetArm: 'Vagal Orthostatic Reflex',
    normalRule: '30:15 Ratio > 1.04',
    instruction:
      'Begin supine for 15s, then stand briskly at t=15s. Tracks shortest RR near beat 15 (tachycardia peak) vs longest RR near beat 30 (vagal rebound).'
  },
  {
    id: 'cold_face',
    title: '4. Cold Face Diving Reflex',
    durationSec: 45,
    targetArm: 'Trigeminal-Vagal',
    normalRule: 'HR Drop >= 6 bpm',
    instruction:
      'Rest 10s (Baseline) -> Apply cool compress to forehead/cheeks without breath-holding strain for 25s (Stressor) -> Remove for 10s recovery.'
  },
  {
    id: 'bellavere_sl',
    title: '5. Bellavere Standing-to-Lying (S/L)',
    durationSec: 60,
    targetArm: 'Sympathetic Withdrawal',
    normalRule: 'S/L Ratio > 1.10',
    instruction:
      'Stand quietly 15s, then lie flat smoothly at t=15s. Ratio of longest RR in beats 20-25 to shortest RR in beats 1-5 isolates sympathetic withdrawal.'
  }
];

interface TimestampedBeat {
  rrMs: number;
  hrBpm: number;
  tSec: number;
}

export interface ReflexStepOutcome {
  id: ReflexStepId;
  title: string;
  value: number;
  unit: string;
  normalRule: string;
  status: 'NORMAL' | 'BORDERLINE' | 'IMPAIRED';
  detail: string;
}

interface Props {
  metrics: DiagnosticsMetrics;
  rrIntervals: number[];
  bpm: number;
  id?: string;
  index?: number;
  lastBeatTime?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  isMinimized?: boolean;
  isPowered?: boolean;
  onToggleMinimize?: (id: string) => void;
  onTogglePower?: (id: string) => void;
  onOpenInfo?: () => void;
  onDragStart?: (e: React.DragEvent, index: number) => void;
  onDragOver?: (e: React.DragEvent, index: number) => void;
  onDrop?: (e: React.DragEvent, index: number) => void;
  isDragOver?: boolean;
  mode?: any;
  theme?: any;
  isDarkMode?: boolean;
}

export const ProvocativeReflexBattery: React.FC<Props> = ({
  metrics,
  rrIntervals,
  bpm,
  id = 'reflex_battery',
  index = 0,
  lastBeatTime: _lastBeatTime,
  isConnected = true,
  isSimulating = false,
  epochRejected = false,
  artifactRate = 0,
  isMinimized = false,
  isPowered = true,
  onToggleMinimize = () => {},
  onTogglePower = () => {},
  onOpenInfo = () => {},
  onDragStart = () => {},
  onDragOver = () => {},
  onDrop = () => {},
  isDragOver = false,
  mode,
  theme,
  isDarkMode = true
}) => {
  const { isIntuitive } = useLens();
  const chart = useChartColors();
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  const [activeIdx, setActiveIdx] = useState<number>(0);
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<string, ReflexStepOutcome>>({});
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [chimeEnabled, setChimeEnabled] = useState<boolean>(false);
  const [isMasterMuted, setIsMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());

  const capturedBeatsRef = useRef<TimestampedBeat[]>([]);
  const prevRrArrayRef = useRef<number[] | null>(null);
  const stepStartMsRef = useRef<number>(0);
  const lastIngestMsRef = useRef<number>(0);
  const scoringLockRef = useRef<boolean>(false);
  const lastPhaseKeyRef = useRef<string>('ready');
  const startedPacerRef = useRef<boolean>(false);

  // The deep-breath step runs on the header pacer; a pacer it started stops with it
  useEffect(() => {
    if (!running) return;
    return () => {
      if (!startedPacerRef.current) return;
      startedPacerRef.current = false;
      breathSessionBridge.requestStop();
    };
  }, [running]);
  const chimeEnabledRef = useRef<boolean>(false);
  chimeEnabledRef.current = chimeEnabled;

  useEffect(() => {
    return audioArbiter.subscribeMute(muted => {
      setIsMasterMuted(muted);
      if (muted) setChimeEnabled(false);
    });
  }, []);

  const step = REFLEX_STEPS[activeIdx];
  const sqiGated = Boolean(epochRejected || artifactRate > 0.2);
  const hasLiveSignal = (isConnected || isSimulating) && bpm > 0 && rrIntervals.length > 0;

  // Pause & reset active capture if device powers off
  useEffect(() => {
    if (!isPowered && running) {
      setRunning(false);
      setElapsedSec(0);
    }
  }, [isPowered, running]);

  // Record real beats monotonically using array length / ring-buffer shift
  useEffect(() => {
    if (!running || !isPowered || sqiGated) {
      prevRrArrayRef.current = rrIntervals;
      return;
    }
    if (rrIntervals.length === 0) return;
    const prev = prevRrArrayRef.current;
    if (rrIntervals === prev) return;
    prevRrArrayRef.current = rrIntervals;

    const nowMs = performance.now();
    const tSec = Math.max(0, (nowMs - stepStartMsRef.current) / 1000);
    let fresh: number[] = [];

    if (!prev || prev.length === 0) {
      fresh = [rrIntervals[rrIntervals.length - 1]];
    } else if (rrIntervals.length > prev.length) {
      fresh = rrIntervals.slice(prev.length);
    } else if (rrIntervals.length === prev.length) {
      const len = rrIntervals.length;
      let shiftK = 0;
      for (let k = 1; k <= Math.min(5, len - 1); k++) {
        let match = true;
        for (let j = 0; j < len - k; j++) {
          if (prev[j + k] !== rrIntervals[j]) {
            match = false;
            break;
          }
        }
        if (match) {
          shiftK = k;
          break;
        }
      }
      if (shiftK > 0) {
        let exactSame = true;
        for (let j = 0; j < len; j++) {
          if (prev[j] !== rrIntervals[j]) {
            exactSame = false;
            break;
          }
        }
        const latest = rrIntervals[len - 1];
        if (!exactSame || nowMs - lastIngestMsRef.current >= Math.max(250, 0.85 * latest)) {
          fresh = rrIntervals.slice(len - shiftK);
        }
      } else {
        fresh = [rrIntervals[len - 1]];
      }
    } else {
      fresh = [rrIntervals[rrIntervals.length - 1]];
    }

    for (const rr of fresh) {
      if (Number.isFinite(rr) && rr > 300 && rr < 2000) {
        capturedBeatsRef.current.push({ rrMs: rr, hrBpm: 60000 / rr, tSec });
        lastIngestMsRef.current = nowMs;
      }
    }
  }, [running, isPowered, sqiGated, rrIntervals]);

  const maybeChime = (freqHz: number) => {
    if (!chimeEnabledRef.current || isHidden || !isPowered || audioArbiter.isMuted()) return;
    sensoryCueEngine.playChime('bowl', { freqHz, gainScale: 0.25, force: true });
  };

  const scoreCurrentStep = () => {
    if (scoringLockRef.current) return;
    scoringLockRef.current = true;
    setRunning(false);

    const beats = capturedBeatsRef.current;
    if (beats.length < 6) {
      setStatusNotice(
        isIntuitive
          ? `Only ${beats.length}/6 heartbeats gathered. Keep your strap connected and try that step again.`
          : `Insufficient live beats captured (${beats.length}/6 minimum). Keep sensor connected and retry.`
      );
      scoringLockRef.current = false;
      return;
    }
    setStatusNotice(null);

    const rrs = beats.map(b => b.rrMs);
    const hrs = beats.map(b => b.hrBpm);

    let outcome: ReflexStepOutcome;
    if (step.id === 'deep_breath') {
      const sorted = [...hrs].sort((a, b) => a - b);
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
      const p05 = sorted[Math.floor(sorted.length * 0.05)];
      const deltaHr = Math.max(0, p95 - p05);
      const status = deltaHr > 15 ? 'NORMAL' : deltaHr >= 10 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(deltaHr.toFixed(1)),
        unit: 'bpm',
        normalRule: step.normalRule,
        status,
        detail: `Max ${p95.toFixed(0)} / Min ${p05.toFixed(0)} bpm across ${beats.length} real beats`
      };
    } else if (step.id === 'valsalva') {
      const strainBeats = beats.filter(b => b.tSec >= 10 && b.tSec < 25);
      const releaseBeats = beats.filter(b => b.tSec >= 25);
      if (strainBeats.length < 2 || releaseBeats.length < 2) {
        setStatusNotice(
          isIntuitive
            ? 'This step needs heartbeats across both the gentle hold (10-25s) and calm release (25s+) parts.'
            : 'Valsalva requires beats across both Strain (10-25s) and Release (>=25s) phases.'
        );
        scoringLockRef.current = false;
        return;
      }
      const strainMinRr = Math.min(...strainBeats.map(b => b.rrMs));
      const releaseMaxRr = Math.max(...releaseBeats.map(b => b.rrMs));
      const ratio = strainMinRr > 0 ? releaseMaxRr / strainMinRr : 1.0;
      const status = ratio > 1.2 ? 'NORMAL' : ratio >= 1.11 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(ratio.toFixed(2)),
        unit: 'ratio',
        normalRule: step.normalRule,
        status,
        detail: `Strain (10-25s) min RR ${strainMinRr.toFixed(0)} ms -> Release (>=25s) max RR ${releaseMaxRr.toFixed(0)} ms`
      };
    } else if (step.id === 'stand_30_15') {
      const postStand = beats.filter(b => b.tSec >= 15).map(b => b.rrMs);
      if (postStand.length < 15) {
        setStatusNotice(
          isIntuitive
            ? `Stand step needs at least 15 heartbeats after standing (${postStand.length} gathered). Let the timer run longer.`
            : `Lying-to-Standing requires >=15 post-stand beats after t=15s (captured ${postStand.length}).`
        );
        scoringLockRef.current = false;
        return;
      }
      const around15 = postStand.slice(Math.min(postStand.length - 1, 10), Math.min(postStand.length, 20));
      const around30 = postStand.slice(Math.min(postStand.length - 1, 24), Math.min(postStand.length, 36));
      const rr15 = around15.length ? Math.min(...around15) : Math.min(...postStand);
      const rr30 = around30.length ? Math.max(...around30) : Math.max(...postStand);
      const ratio = rr15 > 0 ? rr30 / rr15 : 1.0;
      const status = ratio > 1.04 ? 'NORMAL' : ratio >= 1.01 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(ratio.toFixed(2)),
        unit: '30:15',
        normalRule: step.normalRule,
        status,
        detail: `Post-stand beat ~15 nadir ${rr15.toFixed(0)} ms -> beat ~30 rebound ${rr30.toFixed(0)} ms (${postStand.length} post-stand beats)`
      };
    } else if (step.id === 'cold_face') {
      const baseBeats = beats.filter(b => b.tSec < 10);
      const stressorBeats = beats.filter(b => b.tSec >= 10 && b.tSec < 35);
      const baseSlice = baseBeats.length >= 2 ? baseBeats : beats.slice(0, Math.min(3, beats.length));
      const stressSlice = stressorBeats.length >= 2 ? stressorBeats : beats.slice(baseSlice.length);
      if (baseSlice.length === 0 || stressSlice.length === 0) {
        setStatusNotice(
          isIntuitive
            ? 'Cool forehead check needs beats before and during the cool pack phase.'
            : 'Cold Face requires beats in both Baseline (0-10s) and Stressor (10-35s) phases.'
        );
        scoringLockRef.current = false;
        return;
      }
      const baseHr = baseSlice.reduce((sum, b) => sum + b.hrBpm, 0) / baseSlice.length;
      const minHr = Math.min(...stressSlice.map(b => b.hrBpm));
      const drop = Math.max(0, baseHr - minHr);
      const status = drop >= 6 ? 'NORMAL' : drop >= 3 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(drop.toFixed(1)),
        unit: 'bpm drop',
        normalRule: step.normalRule,
        status,
        detail: `Baseline (0-10s, n=${baseSlice.length}) ${baseHr.toFixed(0)} -> Stressor nadir ${minHr.toFixed(0)} bpm`
      };
    } else {
      const postLie = beats.filter(b => b.tSec >= 15).map(b => b.rrMs);
      if (postLie.length < 10) {
        setStatusNotice(
          isIntuitive
            ? `Lie-down check needs at least 10 beats after lying flat (${postLie.length} gathered).`
            : `Bellavere S/L requires >=10 post-lying beats after t=15s (captured ${postLie.length}).`
        );
        scoringLockRef.current = false;
        return;
      }
      const early1to5 = postLie.slice(0, Math.min(5, postLie.length));
      const late20to25 =
        postLie.length >= 20
          ? postLie.slice(19, Math.min(25, postLie.length))
          : postLie.slice(Math.max(0, postLie.length - 6));
      const shortest1to5 = Math.min(...early1to5);
      const longest20to25 = Math.max(...late20to25);
      const slRatio = shortest1to5 > 0 ? longest20to25 / shortest1to5 : 1.0;
      const status = slRatio > 1.1 ? 'NORMAL' : slRatio >= 1.04 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(slRatio.toFixed(2)),
        unit: 'S/L',
        normalRule: step.normalRule,
        status,
        detail: `Post-lie beats 1-5 min ${shortest1to5.toFixed(0)} ms -> beats 20-25 max ${longest20to25.toFixed(0)} ms (${rrs.length} total beats)`
      };
    }

    setOutcomes(prev => ({ ...prev, [step.id]: outcome }));
    maybeChime(320);
    scoringLockRef.current = false;
  };

  const scoreRef = useRef(scoreCurrentStep);
  scoreRef.current = scoreCurrentStep;
  useEffect(() => {
    if (!running || !isPowered) return;
    const timer = window.setInterval(() => {
      const elapsed = (performance.now() - stepStartMsRef.current) / 1000;
      const sub = computeReflexSubPhase(step.id, elapsed, true);
      if (sub.phaseKey !== lastPhaseKeyRef.current) {
        lastPhaseKeyRef.current = sub.phaseKey;
        if (step.id !== 'deep_breath') maybeChime(256);
      }
      if (elapsed >= step.durationSec) {
        window.clearInterval(timer);
        setElapsedSec(step.durationSec);
        scoreRef.current();
      } else {
        setElapsedSec(elapsed);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [running, isPowered, step]);

  const startStep = (idx = activeIdx) => {
    if (!hasLiveSignal) {
      setStatusNotice(
        isIntuitive
          ? 'Connect your heart strap or start Demo mode before beginning a guided check.'
          : 'Live heart-rate and RR stream required before starting a provocative reflex maneuver.'
      );
      return;
    }
    if (sqiGated) {
      setStatusNotice(
        isIntuitive
          ? 'Signal looks noisy — adjust your chest strap briefly before starting.'
          : 'SQI gate active (>20% beat artifacts or epoch rejected) — stabilize strap before starting.'
      );
      return;
    }
    setActiveIdx(idx);
    setStatusNotice(null);
    capturedBeatsRef.current = [];
    prevRrArrayRef.current = rrIntervals;
    stepStartMsRef.current = performance.now();
    lastIngestMsRef.current = 0;
    scoringLockRef.current = false;
    lastPhaseKeyRef.current = 'ready';
    setElapsedSec(0);
    setRunning(true);
    if (REFLEX_STEPS[idx].id === 'deep_breath') {
      startedPacerRef.current = !breathSessionBridge.getSnapshot()?.isRunning;
      breathSessionBridge.requestRate(6, true, 0.5);
    }
    maybeChime(256);
  };

  const toggleChime = () => {
    if (!chimeEnabled && audioArbiter.isMuted()) {
      setStatusNotice(
        isIntuitive
          ? 'App sound is muted — unmute global sound to hear optional step chimes.'
          : 'Global master audio is muted — unmute app audio to enable phase chimes.'
      );
      return;
    }
    setChimeEnabled(v => !v);
  };

  const exportBattery = () => {
    const payload = {
      protocol: 'Guided 5-Minute Provocative Autonomic Reflex Battery',
      timestamp: new Date().toISOString(),
      restingPrsaDcMs: metrics.shortTermPrsa?.dcMs ?? metrics.decelerationCapacity,
      restingPrsaAcMs: metrics.shortTermPrsa?.acMs ?? metrics.accelerationCapacity,
      outcomes: Object.values(outcomes)
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reflex-battery-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const phaseCue = (() => {
    if (!running) return 'READY -- Press Start Maneuver';
    if (step.id === 'deep_breath') {
      const cyc = deepBreathCycleSec(elapsedSec);
      return cyc < 5 ? `INHALE (${Math.ceil(5 - cyc)}s)` : `EXHALE (${Math.ceil(10 - cyc)}s)`;
    }
    if (step.id === 'valsalva') {
      if (elapsedSec < 10) return `BASELINE REST (${(10 - elapsedSec).toFixed(0)}s)`;
      if (elapsedSec < 25) return `PHASE I-II STRAIN (${(25 - elapsedSec).toFixed(0)}s)`;
      return `PHASE III-IV RELEASE & OVERSHOOT (${(60 - elapsedSec).toFixed(0)}s)`;
    }
    if (step.id === 'stand_30_15') {
      return elapsedSec < 15
        ? `STAY SUPINE (${(15 - elapsedSec).toFixed(0)}s)`
        : `STAND UPRIGHT -- TRACKING 30:15 (${(60 - elapsedSec).toFixed(0)}s)`;
    }
    if (step.id === 'cold_face') {
      if (elapsedSec < 10) return `BASELINE REST (${(10 - elapsedSec).toFixed(0)}s)`;
      if (elapsedSec < 35) return `COLD COMPRESS ON FOREHEAD (${(35 - elapsedSec).toFixed(0)}s)`;
      return `REMOVE COMPRESS -- RECOVERY (${(45 - elapsedSec).toFixed(0)}s)`;
    }
    return elapsedSec < 15
      ? `STAY STANDING (${(15 - elapsedSec).toFixed(0)}s)`
      : `LIE FLAT -- BELLAVERE S/L BEATS 1-5 vs 20-25 (${(60 - elapsedSec).toFixed(0)}s)`;
  })();

  const completedCount = Object.keys(outcomes).length;
  const sub = computeReflexSubPhase(step.id, elapsedSec, running);
  const isAmberFix =
    sub.tone === 'amber' &&
    /\b(stop|fix|adjust|strap|noisy|check)\b/i.test(`${sub.headline} ${sub.subline}`);
  const accentColor = sqiGated
    ? chart.attention
    : running
      ? sub.tone === 'teal'
        ? chart.heart
        : sub.tone === 'sky'
          ? chart.breath
          : sub.tone === 'amber'
            ? isAmberFix
              ? chart.attention
              : chart.heartSoft
            : chart.muted
      : completedCount > 0
        ? chart.heart
        : chart.muted;

  return (
    <ModuleWrapper
      id={id}
      journeyValue={typeof outcomes.deep_breath?.value === 'number' ? outcomes.deep_breath.value : null}
      index={index}
      title={{
        intuitive: '5-Min Reflex Check',
        empirical: 'Provocative Reflex Battery',
        frontier: 'Dynamic Autonomic Reflex Battery'
      }}
      subtitle={{
        intuitive: running
          ? `${INTUITIVE_REFLEX_STEPS[activeIdx]?.shortTitle ?? 'Step'} · ${sub.headline}`
          : `${completedCount}/5 checks complete · live heart response`,
        empirical: `Ewing & Bellavere Challenge Protocol · ${completedCount}/5 scored`
      }}
      icon={<Activity className="w-4 h-4 text-teal-700 dark:text-teal-400" />}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'CHECK' : 'DONE'}
          value={`${completedCount}/5`}
          unit={running ? `${Math.max(0, Math.ceil(step.durationSec - elapsedSec))}s` : undefined}
          accentColor={accentColor}
        />
      }
      isMinimized={isMinimized}
      isPowered={isPowered}
      onToggleMinimize={onToggleMinimize}
      onTogglePower={onTogglePower}
      onOpenInfo={onOpenInfo}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isDragOver={isDragOver}
      mode={mode}
      theme={theme}
      isDarkMode={isDarkMode}
    >
      {isIntuitive ? (
        <ReflexIntuitiveBento
          activeIdx={activeIdx}
          running={running}
          elapsedSec={elapsedSec}
          hasLiveSignal={hasLiveSignal}
          sqiGated={sqiGated}
          bpm={bpm}
          chimeEnabled={chimeEnabled}
          isMasterMuted={isMasterMuted}
          statusNotice={statusNotice}
          outcomes={outcomes}
          capturedPoints={capturedBeatsRef.current}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          onSelectStep={idx => {
            setRunning(false);
            setElapsedSec(0);
            setActiveIdx(idx);
          }}
          onStartStep={startStep}
          onFinishNow={scoreCurrentStep}
          onResetAll={() => {
            setRunning(false);
            setElapsedSec(0);
            setOutcomes({});
            setStatusNotice(null);
          }}
          onToggleChime={toggleChime}
          onDismissNotice={() => setStatusNotice(null)}
        />
      ) : (
        <ReflexEmpiricalBento
          steps={REFLEX_STEPS}
          activeIdx={activeIdx}
          running={running}
          elapsedSec={elapsedSec}
          hasLiveSignal={hasLiveSignal}
          bpm={bpm}
          phaseCue={phaseCue}
          statusNotice={statusNotice}
          outcomes={outcomes}
          isDarkMode={isDarkMode}
          onSelectStep={idx => {
            setRunning(false);
            setElapsedSec(0);
            setActiveIdx(idx);
          }}
          onStartStep={startStep}
          onFinishNow={scoreCurrentStep}
          onResetAll={() => {
            setRunning(false);
            setElapsedSec(0);
            setOutcomes({});
            setStatusNotice(null);
          }}
          onExportBattery={exportBattery}
        />
      )}
    </ModuleWrapper>
  );
};
