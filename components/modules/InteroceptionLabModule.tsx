import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  HeartPulse,
  Play,
  Square,
  Check,
  Keyboard,
  RotateCcw,
  SlidersHorizontal,
  Download,
  Sparkles,
  AlertTriangle
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { SensoryCueControls, EyesClosedPulseFrame } from '../shared/SensoryCueControls';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import type { DiagnosticsMetrics } from '../../types';

type InteroTab = 'SCHANDRY' | 'WHITEHEAD';
type SchandryPhase = 'IDLE' | 'PREP' | 'COUNTING' | 'INPUT';
type WhiteheadPhase = 'IDLE' | 'LISTENING' | 'JUDGING';

export interface SchandryTrial {
  id: number;
  durationSec: number;
  actualBeats: number;
  countedBeats: number;
  accuracy: number;     // 0..1
  biasBeats: number;    // counted - actual (negative = undercounted)
  meanCoherence: number;
  timestamp: number;
}

export interface WhiteheadTrial {
  id: number;
  condition: 'SYNC_200' | 'DELAY_500';
  response: 'SYNC_200' | 'DELAY_500';
  correct: boolean;
  delayMs: number;
  meanCoherence: number;
  timestamp: number;
}

interface StoredInteroData {
  schandry: SchandryTrial[];
  whitehead: WhiteheadTrial[];
}

interface InteroceptionLabModuleProps {
  id: string;
  index: number;
  bpm: number;
  lastBeatTime: number;
  coherenceScore: number;
  diagnostics?: DiagnosticsMetrics;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

const STORAGE_KEY = 'bio_interoception_trials_v1';
const MAX_SCHANDRY = 20;
const MAX_WHITEHEAD = 30;
const SCHANDRY_PREP_MS = 3000;

function loadStoredIntero(): StoredInteroData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { schandry: [], whitehead: [] };
    const parsed = JSON.parse(raw);
    const schandry = Array.isArray(parsed?.schandry)
      ? parsed.schandry
          .filter(
            (t: any): t is SchandryTrial =>
              t &&
              typeof t.id === 'number' &&
              typeof t.actualBeats === 'number' &&
              typeof t.countedBeats === 'number' &&
              typeof t.accuracy === 'number'
          )
          .map((t: any) => ({
            ...t,
            biasBeats: typeof t.biasBeats === 'number' ? t.biasBeats : t.countedBeats - t.actualBeats,
            meanCoherence: typeof t.meanCoherence === 'number' ? t.meanCoherence : 0,
            timestamp: typeof t.timestamp === 'number' ? t.timestamp : t.id
          }))
          .slice(0, MAX_SCHANDRY)
      : [];
    const whitehead = Array.isArray(parsed?.whitehead)
      ? parsed.whitehead
          .filter(
            (t: any): t is WhiteheadTrial =>
              t &&
              typeof t.id === 'number' &&
              (t.condition === 'SYNC_200' || t.condition === 'DELAY_500') &&
              (t.response === 'SYNC_200' || t.response === 'DELAY_500')
          )
          .map((t: any) => ({
            ...t,
            delayMs: typeof t.delayMs === 'number' ? t.delayMs : t.condition === 'SYNC_200' ? 200 : 500,
            meanCoherence: typeof t.meanCoherence === 'number' ? t.meanCoherence : 0,
            timestamp: typeof t.timestamp === 'number' ? t.timestamp : t.id
          }))
          .slice(0, MAX_WHITEHEAD)
      : [];
    return { schandry, whitehead };
  } catch {
    return { schandry: [], whitehead: [] };
  }
}

function saveStoredIntero(data: StoredInteroData): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schandry: data.schandry.slice(0, MAX_SCHANDRY),
        whitehead: data.whitehead.slice(0, MAX_WHITEHEAD)
      })
    );
  } catch {
    // Ignore storage quota / private mode
  }
}

/**
 * Acklam rational approximation of the inverse standard normal CDF (probit).
 * Max absolute error < 1.15e-9 across (0, 1). Used for exact Signal Detection Theory d' and c.
 */
function inverseNormalCdf(p: number): number {
  const clamped = Math.max(1e-7, Math.min(1 - 1e-7, p));
  const a1 = -3.969683028665376e1;
  const a2 = 2.209460984245205e2;
  const a3 = -2.759285104469687e2;
  const a4 = 1.38357751867269e2;
  const a5 = -3.066479806614716e1;
  const a6 = 2.506628277459239;

  const b1 = -5.447609879822406e1;
  const b2 = 1.615858368580409e2;
  const b3 = -1.556989798598866e2;
  const b4 = 6.680131188771972e1;
  const b5 = -1.328068155288572e1;

  const c1 = -7.784894002430293e-3;
  const c2 = -3.223964580411365e-1;
  const c3 = -2.400758277161838;
  const c4 = -2.549732539343734;
  const c5 = 4.374664141464968;
  const c6 = 2.938163982698783;

  const d1 = 7.784695709041462e-3;
  const d2 = 3.224671290700398e-1;
  const d3 = 2.445134137142996;
  const d4 = 3.754408661907416;

  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (
      (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
      ((((d1 * q + d2) * q + d3) * q + d4) * q + 1)
    );
  }
  if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    return (
      ((((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q) /
      (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped));
  return -(
    (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
    ((((d1 * q + d2) * q + d3) * q + d4) * q + 1)
  );
}

export const InteroceptionLabModule: React.FC<InteroceptionLabModuleProps> = ({
  id,
  index,
  bpm,
  lastBeatTime,
  coherenceScore,
  diagnostics,
  isMinimized,
  isPowered,
  onToggleMinimize,
  onTogglePower,
  onOpenInfo,
  onDragStart,
  onDragOver,
  onDrop,
  isDragOver,
  mode,
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const isIntuitive = globalLens === 'INTUITIVE';

  const [tab, setTab] = useState<InteroTab>('SCHANDRY');
  const [showAudioDrawer, setShowAudioDrawer] = useState(false);

  // MAIA-lite interoceptive sensibility self-report (1-5 Likert, persisted)
  const [maiaScores, setMaiaScores] = useState<{ noticing: number; attention: number; trusting: number }>(() => {
    try {
      const raw = window.localStorage.getItem('bio_maia_lite_v1');
      if (raw) {
        const p = JSON.parse(raw);
        return {
          noticing: Math.max(1, Math.min(5, Number(p.noticing) || 3)),
          attention: Math.max(1, Math.min(5, Number(p.attention) || 3)),
          trusting: Math.max(1, Math.min(5, Number(p.trusting) || 3))
        };
      }
    } catch {
      /* ignore */
    }
    return { noticing: 3, attention: 3, trusting: 3 };
  });

  const updateMaia = (field: 'noticing' | 'attention' | 'trusting', val: number) => {
    setMaiaScores(prev => {
      const next = { ...prev, [field]: val };
      try {
        window.localStorage.setItem('bio_maia_lite_v1', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  // Persisted history
  const initialStored = useMemo(() => loadStoredIntero(), []);
  const [schandryTrials, setSchandryTrials] = useState<SchandryTrial[]>(initialStored.schandry);
  const [whTrials, setWhTrials] = useState<WhiteheadTrial[]>(initialStored.whitehead);

  // --- SCHANDRY COUNTING STATE ---
  const [windowSec, setWindowSec] = useState<25 | 35 | 45>(25);
  const [schandryPhase, setSchandryPhase] = useState<SchandryPhase>('IDLE');
  const [countedInput, setCountedInput] = useState<string>('');
  const [lastSchandryFeedback, setLastSchandryFeedback] = useState<SchandryTrial | null>(null);

  // --- WHITEHEAD R+200ms vs R+500ms STATE ---
  const [whPhase, setWhPhase] = useState<WhiteheadPhase>('IDLE');
  const [whTonesPlayed, setWhTonesPlayed] = useState<number>(0);
  const [lastWhFeedback, setLastWhFeedback] = useState<WhiteheadTrial | null>(null);

  // Refs for leak-free timing & live physiological capture
  const latestBpmRef = useRef<number>(bpm);
  latestBpmRef.current = bpm;
  const latestCoherenceRef = useRef<number>(coherenceScore);
  latestCoherenceRef.current = coherenceScore;

  const schandryPhaseRef = useRef<SchandryPhase>(schandryPhase);
  schandryPhaseRef.current = schandryPhase;
  const whPhaseRef = useRef<WhiteheadPhase>(whPhase);
  whPhaseRef.current = whPhase;

  const actualBeatsRef = useRef<number>(0);
  const lastRecordedBeatTsRef = useRef<number>(0);
  const coherenceSamplesRef = useRef<number[]>([]);
  const schandryPrepTimeoutRef = useRef<number | null>(null);

  const whConditionRef = useRef<'SYNC_200' | 'DELAY_500'>('SYNC_200');
  const whDelayMsRef = useRef<number>(200);
  const whTonesRef = useRef<number>(0);
  const whPromptTimeoutRef = useRef<number | null>(null);
  const recentWhCondsRef = useRef<Array<'SYNC_200' | 'DELAY_500'>>([]);

  // Persist both trial logs whenever updated
  useEffect(() => {
    saveStoredIntero({ schandry: schandryTrials, whitehead: whTrials });
  }, [schandryTrials, whTrials]);

  const clearPendingTimeouts = useCallback(() => {
    if (schandryPrepTimeoutRef.current !== null) {
      window.clearTimeout(schandryPrepTimeoutRef.current);
      schandryPrepTimeoutRef.current = null;
    }
    if (whPromptTimeoutRef.current !== null) {
      window.clearTimeout(whPromptTimeoutRef.current);
      whPromptTimeoutRef.current = null;
    }
  }, []);

  const cancelActiveProtocol = useCallback(() => {
    clearPendingTimeouts();
    setSchandryPhase('IDLE');
    setWhPhase('IDLE');
    setWhTonesPlayed(0);
    sensoryCueEngine.cancelSpeech();
  }, [clearPendingTimeouts]);

  // Clean up on power-off or unmount
  useEffect(() => {
    if (!isPowered) {
      clearPendingTimeouts();
      setSchandryPhase('IDLE');
      setWhPhase('IDLE');
    }
  }, [isPowered, clearPendingTimeouts]);

  useEffect(() => {
    return () => {
      clearPendingTimeouts();
    };
  }, [clearPendingTimeouts]);

  // Track every live R-peak arriving from Polar H10 / BLE / Simulator
  const lastBeatPerfRef = useRef<number>(0);
  useEffect(() => {
    if (!isPowered || lastBeatTime <= 0 || lastBeatTime === lastRecordedBeatTsRef.current) return;
    lastRecordedBeatTsRef.current = lastBeatTime;
    lastBeatPerfRef.current = performance.now();

    if (schandryPhaseRef.current === 'COUNTING') {
      actualBeatsRef.current += 1;
    }

    if (whPhaseRef.current === 'LISTENING' && whTonesRef.current < 8) {
      const offsetMs = whDelayMsRef.current;
      sensoryCueEngine.playScheduledTone(offsetMs, 587.33, 60, 0);
      coherenceSamplesRef.current.push(latestCoherenceRef.current);
      whTonesRef.current += 1;
      setWhTonesPlayed(whTonesRef.current);

      if (whTonesRef.current >= 8) {
        // Wait until AFTER the 8th scheduled tone actually finishes playing before switching to JUDGING
        if (whPromptTimeoutRef.current !== null) {
          window.clearTimeout(whPromptTimeoutRef.current);
        }
        whPromptTimeoutRef.current = window.setTimeout(() => {
          whPromptTimeoutRef.current = null;
          if (whPhaseRef.current === 'LISTENING') {
            setWhPhase('JUDGING');
            sensoryCueEngine.speak(
              'Were the tones in sync with your heartbeat, or delayed? Press S for sync, or D for delayed.',
              { interrupt: true }
            );
          }
        }, offsetMs + 240);
      }
    }
  }, [lastBeatTime, isPowered]);

  // Schandry Counting Timer — STRICTLY depends on [schandryPhase, windowSec] (never restarts on BPM changes!)
  useEffect(() => {
    if (schandryPhase !== 'COUNTING') return;
    const startTs = performance.now();
    const timer = window.setInterval(() => {
      coherenceSamplesRef.current.push(latestCoherenceRef.current);
      const elapsedSec = (performance.now() - startTs) / 1000;
      if (elapsedSec >= windowSec) {
        window.clearInterval(timer);
        // Fallback count only if live R-peak counter saw 0 beats while BPM was present
        if (actualBeatsRef.current === 0 && latestBpmRef.current > 0) {
          actualBeatsRef.current = Math.round((latestBpmRef.current / 60) * windowSec);
        }
        setSchandryPhase('INPUT');
        sensoryCueEngine.playChime('bowl', { freqHz: 256 });
        sensoryCueEngine.speak(
          'Stop counting. Open your eyes and enter the number of heartbeats you felt.',
          { interrupt: true }
        );
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [schandryPhase, windowSec]);

  const startSchandry = useCallback(() => {
    clearPendingTimeouts();
    actualBeatsRef.current = 0;
    coherenceSamplesRef.current = [latestCoherenceRef.current];
    setCountedInput('');
    setLastSchandryFeedback(null);
    setSchandryPhase('PREP');

    sensoryCueEngine.speak(
      'Close your eyes and rest attention on your chest. Begin counting at the chime.',
      { interrupt: true }
    );

    schandryPrepTimeoutRef.current = window.setTimeout(() => {
      schandryPrepTimeoutRef.current = null;
      if (schandryPhaseRef.current !== 'PREP') return;
      actualBeatsRef.current = 0;
      coherenceSamplesRef.current = [latestCoherenceRef.current];
      setSchandryPhase('COUNTING');
      sensoryCueEngine.playChime('crystal', { freqHz: 528 });
    }, SCHANDRY_PREP_MS);
  }, [clearPendingTimeouts]);

  const submitSchandryCount = (e: React.FormEvent) => {
    e.preventDefault();
    const counted = Math.max(0, parseInt(countedInput, 10));
    if (Number.isNaN(counted)) return;
    const actual = Math.max(1, actualBeatsRef.current);
    const acc = Math.max(0, Math.min(1, 1 - Math.abs(actual - counted) / actual));
    const biasBeats = counted - actual;
    const meanCoh =
      coherenceSamplesRef.current.reduce((a, b) => a + b, 0) /
      Math.max(1, coherenceSamplesRef.current.length);

    const trial: SchandryTrial = {
      id: Date.now(),
      durationSec: windowSec,
      actualBeats: actual,
      countedBeats: counted,
      accuracy: +acc.toFixed(3),
      biasBeats,
      meanCoherence: Math.round(meanCoh),
      timestamp: Date.now()
    };
    setSchandryTrials(prev => [trial, ...prev].slice(0, MAX_SCHANDRY));
    setLastSchandryFeedback(trial);
    setSchandryPhase('IDLE');
    sensoryCueEngine.playChime('lock', { freqHz: 440 });
    sensoryCueEngine.speak(
      `Actual beats ${actual}. You counted ${counted}. Accuracy ${Math.round(acc * 100)} percent.`,
      { interrupt: true }
    );
  };

  const startWhiteheadTrial = useCallback(() => {
    clearPendingTimeouts();
    // Balanced randomization: prevent 4 identical conditions in a row
    const recent = recentWhCondsRef.current;
    let cond: 'SYNC_200' | 'DELAY_500' = Math.random() < 0.5 ? 'SYNC_200' : 'DELAY_500';
    if (recent.length >= 2 && recent[recent.length - 1] === recent[recent.length - 2]) {
      cond = recent[recent.length - 1] === 'SYNC_200' ? 'DELAY_500' : 'SYNC_200';
    }
    recentWhCondsRef.current = [...recent.slice(-4), cond];

    const rrMs = latestBpmRef.current > 35 ? 60000 / latestBpmRef.current : 900;
    const safeDelayMs = rrMs < 650 ? Math.max(360, Math.round(rrMs * 0.55)) : 500;

    whConditionRef.current = cond;
    whDelayMsRef.current = cond === 'SYNC_200' ? 200 : safeDelayMs;
    whTonesRef.current = 0;
    coherenceSamplesRef.current = [latestCoherenceRef.current];
    setWhTonesPlayed(0);
    setLastWhFeedback(null);
    setWhPhase('LISTENING');

    sensoryCueEngine.speak('Close your eyes and listen to eight heartbeat tones.', {
      interrupt: true
    });
  }, [clearPendingTimeouts]);

  const submitWhiteheadJudgment = useCallback((choice: 'SYNC_200' | 'DELAY_500') => {
    if (whPhaseRef.current !== 'JUDGING') return;
    const actual = whConditionRef.current;
    const correct = choice === actual;
    const meanCoh =
      coherenceSamplesRef.current.reduce((a, b) => a + b, 0) /
      Math.max(1, coherenceSamplesRef.current.length);

    const trial: WhiteheadTrial = {
      id: Date.now(),
      condition: actual,
      response: choice,
      correct,
      delayMs: whDelayMsRef.current,
      meanCoherence: Math.round(meanCoh),
      timestamp: Date.now()
    };
    setWhTrials(prev => [trial, ...prev].slice(0, MAX_WHITEHEAD));
    setLastWhFeedback(trial);
    setWhPhase('IDLE');
    sensoryCueEngine.playChime(correct ? 'lock' : 'release', { freqHz: correct ? 528 : 330 });
    sensoryCueEngine.speak(
      correct
        ? `Correct. Those tones were ${actual === 'SYNC_200' ? 'in sync' : 'delayed'}.`
        : `Missed. Those tones were actually ${actual === 'SYNC_200' ? 'in sync' : 'delayed'}.`,
      { interrupt: true }
    );
  }, []);

  // Eyes-closed S / D keyboard shortcuts for Whitehead + Escape cancel
  useEffect(() => {
    const active = schandryPhase === 'PREP' || schandryPhase === 'COUNTING' || whPhase !== 'IDLE';
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        cancelActiveProtocol();
        return;
      }
      if (tab === 'WHITEHEAD' && whPhase === 'JUDGING') {
        if (e.key === 's' || e.key === 'S') {
          e.preventDefault();
          submitWhiteheadJudgment('SYNC_200');
        } else if (e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          submitWhiteheadJudgment('DELAY_500');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, schandryPhase, whPhase, submitWhiteheadJudgment, cancelActiveProtocol]);

  const exportCsv = useCallback(() => {
    if (schandryTrials.length === 0 && whTrials.length === 0) return;
    const header =
      'protocol,iso_time,duration_sec,actual_beats,counted_beats,bias_beats,iacc_pct,wh_condition,wh_response,wh_correct,wh_delay_ms,mean_coherence_pct';
    const sRows = schandryTrials
      .slice()
      .reverse()
      .map(t =>
        [
          'SCHANDRY',
          new Date(t.timestamp).toISOString(),
          t.durationSec,
          t.actualBeats,
          t.countedBeats,
          t.biasBeats,
          Math.round(t.accuracy * 100),
          '',
          '',
          '',
          '',
          t.meanCoherence
        ].join(',')
      );
    const wRows = whTrials
      .slice()
      .reverse()
      .map(t =>
        [
          'WHITEHEAD',
          new Date(t.timestamp).toISOString(),
          '',
          '',
          '',
          '',
          '',
          t.condition,
          t.response,
          t.correct ? 1 : 0,
          t.delayMs,
          t.meanCoherence
        ].join(',')
      );
    const blob = new Blob([[header, ...sRows, ...wRows].join('\n')], {
      type: 'text/csv;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `interoception-hep-trials-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [schandryTrials, whTrials]);

  // --- SUMMARY METRICS ---
  const meanSchandryAcc =
    schandryTrials.length > 0
      ? Math.round(
          (schandryTrials.reduce((a, t) => a + t.accuracy, 0) / schandryTrials.length) * 100
        )
      : null;

  const meanSchandryBias =
    schandryTrials.length > 0
      ? +(
          schandryTrials.reduce((a, t) => a + t.biasBeats, 0) / schandryTrials.length
        ).toFixed(1)
      : null;

  const whCorrectCount = whTrials.filter(t => t.correct).length;
  const whAccuracyPct =
    whTrials.length > 0 ? Math.round((whCorrectCount / whTrials.length) * 100) : null;

  // Textbook Signal Detection Theory d' and criterion c (Hautus 1995 log-linear correction + Acklam probit)
  const sdtStats = useMemo(() => {
    if (whTrials.length < 4) return null;
    const syncTrials = whTrials.filter(t => t.condition === 'SYNC_200');
    const delayTrials = whTrials.filter(t => t.condition === 'DELAY_500');
    if (syncTrials.length === 0 || delayTrials.length === 0) return null;

    const hits = syncTrials.filter(t => t.response === 'SYNC_200').length;
    const falseAlarms = delayTrials.filter(t => t.response === 'SYNC_200').length;

    const hitRate = (hits + 0.5) / (syncTrials.length + 1);
    const faRate = (falseAlarms + 0.5) / (delayTrials.length + 1);
    const zH = inverseNormalCdf(hitRate);
    const zFA = inverseNormalCdf(faRate);
    const dPrime = +(zH - zFA).toFixed(2);
    const criterionC = +(-0.5 * (zH + zFA)).toFixed(2);
    return { dPrime, criterionC };
  }, [whTrials]);

  // Strict blinding flag: hides BPM & masks live cardiac phase ring through every active/judging phase
  const isBlinded =
    schandryPhase === 'PREP' ||
    schandryPhase === 'COUNTING' ||
    whPhase === 'LISTENING' ||
    whPhase === 'JUDGING';

  const isRunningActive =
    schandryPhase === 'PREP' || schandryPhase === 'COUNTING' || whPhase === 'LISTENING';

  const statusBadge = useMemo(() => {
    if (schandryPhase === 'PREP') {
      return {
        label: isIntuitive ? 'Settle & Close Eyes…' : 'Lead-In (3s)',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35'
      };
    }
    if (schandryPhase === 'COUNTING') {
      return {
        label: isIntuitive ? 'Counting Quietly…' : 'Blind Window Active',
        cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35'
      };
    }
    if (schandryPhase === 'INPUT') {
      return {
        label: isIntuitive ? 'Enter Beats Felt' : 'Awaiting Count',
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
      };
    }
    if (whPhase === 'LISTENING') {
      return {
        label: isIntuitive ? `Tone ${whTonesPlayed} of 8` : `Listening ${whTonesPlayed}/8`,
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35'
      };
    }
    if (whPhase === 'JUDGING') {
      return {
        label: isIntuitive ? 'Sync or Delayed?' : 'Judgment Ready (S/D)',
        cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
      };
    }
    return {
      label: isIntuitive ? 'Ready' : 'Idle · Monitoring',
      cls: isDarkMode
        ? 'bg-slate-800/80 text-slate-300 border-slate-700'
        : 'bg-slate-100 text-slate-600 border-slate-200'
    };
  }, [schandryPhase, whPhase, whTonesPlayed, isIntuitive, isDarkMode]);

  // Smooth 60 FPS animation state for the cardiac phase ring
  const ringAnimRef = useRef({
    smoothRrMs: 920
  });

  const visualStateRef = useRef({
    bpm,
    tab,
    schandryPhase,
    whPhase,
    whTonesPlayed,
    isDarkMode,
    isIntuitive
  });
  visualStateRef.current = {
    bpm,
    tab,
    schandryPhase,
    whPhase,
    whTonesPlayed,
    isDarkMode,
    isIntuitive
  };

  // Superfluid 60 FPS Cardiac Phase Ring Canvas — strictly blinded through active AND judging states
  const drawInteroCanvas = useCallback(({ ctx, width, height, elapsed, dt }: CanvasDrawContext) => {
    const {
      bpm: curBpm,
      tab: curTab,
      schandryPhase: sPhase,
      whPhase: wPhase,
      whTonesPlayed: wTones,
      isDarkMode: dark,
      isIntuitive: intuitive
    } = visualStateRef.current;

    const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = dark ? '#060910' : '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    const hasSideLegend = width >= 430;
    const cx = hasSideLegend ? width * 0.29 : width * 0.5;
    const cy = height * 0.5;
    const radius = Math.min(hasSideLegend ? width * 0.22 : width * 0.34, height * 0.36);
    const startAngle = -Math.PI * 0.5;

    const fg = dark ? '#e2e8f0' : '#0f172a';
    const muted = dark ? '#94a3b8' : '#64748b';

    // 1. STRICT BLINDING — Schandry Prep or Counting (aperiodic aura, zero BPM/timing leak)
    if (curTab === 'SCHANDRY' && (sPhase === 'PREP' || sPhase === 'COUNTING')) {
      const centerX = width * 0.5;
      // Incommensurate golden-ratio sum: strictly non-metronomic!
      const aura =
        0.5 +
        0.28 * Math.sin(elapsed * 0.39) +
        0.22 * Math.sin(elapsed * 0.631 + 1.1);
      const col = sPhase === 'PREP' ? '245, 158, 11' : '244, 63, 94';

      const grad = ctx.createRadialGradient(centerX, cy, 4, centerX, cy, radius * 1.55);
      grad.addColorStop(0, `rgba(${col}, ${(0.18 + aura * 0.14).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(6, 9, 16, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      ctx.beginPath();
      ctx.arc(centerX, cy, radius * (0.88 + aura * 0.12), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${col}, 0.48)`;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = sPhase === 'PREP' ? '#fcd34d' : dark ? '#fda4af' : '#be123c';
      ctx.font = '600 10px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        sPhase === 'PREP'
          ? 'CLOSE YOUR EYES · CHIME IN A MOMENT'
          : intuitive
            ? 'COUNTING QUIETLY · WAIT FOR CLOSING BOWL'
            : 'BLINDED WINDOW · R-PEAKS & TIMER MASKED',
        centerX,
        height - 10
      );
      ctx.textAlign = 'left';
      return;
    }

    // 2. STRICT BLINDING — Whitehead Listening AND Judging (never reveals 200ms vs 500ms before user answers!)
    if (curTab === 'WHITEHEAD' && (wPhase === 'LISTENING' || wPhase === 'JUDGING')) {
      const centerX = width * 0.5;
      ctx.beginPath();
      ctx.arc(centerX, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = dark ? 'rgba(148,163,184,0.16)' : 'rgba(100,116,139,0.2)';
      ctx.lineWidth = 2;
      ctx.stroke();

      for (let i = 0; i < 8; i++) {
        const ang = startAngle + (i / 8) * Math.PI * 2;
        const px = centerX + Math.cos(ang) * radius;
        const py = cy + Math.sin(ang) * radius;
        const lit = i < wTones;
        if (lit) {
          ctx.beginPath();
          ctx.arc(px, py, 9.5, 0, Math.PI * 2);
          ctx.fillStyle =
            wPhase === 'JUDGING' ? 'rgba(34, 211, 238, 0.22)' : 'rgba(251, 191, 36, 0.22)';
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(px, py, lit ? 5 : 3.2, 0, Math.PI * 2);
        ctx.fillStyle = lit
          ? wPhase === 'JUDGING'
            ? '#22d3ee'
            : '#fbbf24'
          : dark
            ? 'rgba(148,163,184,0.28)'
            : 'rgba(100,116,139,0.28)';
        ctx.fill();
      }

      ctx.fillStyle = wPhase === 'JUDGING' ? '#22d3ee' : dark ? '#fcd34d' : '#b45309';
      ctx.font = '600 10px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        wPhase === 'JUDGING'
          ? intuitive
            ? 'WAS IT WITH YOUR PULSE? PRESS S (WITH) OR D (DELAYED)'
            : 'BLINDED · PRESS S (IN-SYNC) OR D (DELAYED)'
          : intuitive
            ? `LISTEN · TONE ${wTones} OF 8`
            : `BLINDED TONE SEQUENCE · ${wTones} / 8`,
        centerX,
        height - 10
      );
      ctx.textAlign = 'left';
      return;
    }

    // 3. IDLE / INPUT: Smooth 60 FPS Cardiac Interoception Phase Ring
    const targetRrMs = curBpm > 35 ? 60000 / curBpm : 920;
    ringAnimRef.current.smoothRrMs +=
      (targetRrMs - ringAnimRef.current.smoothRrMs) * (1 - Math.exp(-3.5 * safeDt));
    const rrMs = ringAnimRef.current.smoothRrMs;

    const nowPerf = performance.now();
    const rawSinceR =
      lastBeatPerfRef.current > 0 ? nowPerf - lastBeatPerfRef.current : elapsed * 1000;
    const msSinceR = rawSinceR % rrMs;
    const phaseFrac = Math.max(0, Math.min(1, msSinceR / rrMs));

    // Expanding R-peak ripple at 12 o'clock right after each real beat
    if (lastBeatPerfRef.current > 0 && rawSinceR >= 0 && rawSinceR < 420) {
      const p = rawSinceR / 420;
      const rx = cx + Math.cos(startAngle) * radius;
      const ry = cy + Math.sin(startAngle) * radius;
      ctx.beginPath();
      ctx.arc(rx, ry, 4 + p * 16, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(251, 113, 133, ${((1 - p) * 0.55).toFixed(2)})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Base ring
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.10)';
    ctx.lineWidth = 6.5;
    ctx.stroke();

    // Systolic window arc (R+150ms .. R+280ms)
    const sysStart = startAngle + Math.min(0.95, 150 / rrMs) * Math.PI * 2;
    const sysEnd = startAngle + Math.min(0.98, 280 / rrMs) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, sysStart, sysEnd);
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.24)';
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, sysStart, sysEnd);
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.9)';
    ctx.lineWidth = 6.5;
    ctx.stroke();

    // Diastolic window arc (R+450ms .. R+600ms, clamped for high HR)
    const diaStartMs = rrMs < 650 ? Math.round(rrMs * 0.48) : 450;
    const diaEndMs = rrMs < 650 ? Math.round(rrMs * 0.68) : 600;
    const diaStart = startAngle + Math.min(0.95, diaStartMs / rrMs) * Math.PI * 2;
    const diaEnd = startAngle + Math.min(0.99, diaEndMs / rrMs) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, diaStart, diaEnd);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, diaStart, diaEnd);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.88)';
    ctx.lineWidth = 6.5;
    ctx.stroke();

    // R-Peak marker at 12 o'clock
    const rx = cx + Math.cos(startAngle) * radius;
    const ry = cy + Math.sin(startAngle) * radius;
    ctx.beginPath();
    ctx.arc(rx, ry, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#fb7185';
    ctx.fill();

    // Live cardiac phase cursor with soft glow
    const curAng = startAngle + phaseFrac * Math.PI * 2;
    const bx = cx + Math.cos(curAng) * radius;
    const by = cy + Math.sin(curAng) * radius;
    const inSystole = msSinceR >= 150 && msSinceR <= 280;
    const inDiastole = msSinceR >= diaStartMs && msSinceR <= diaEndMs;
    const cursorHex = inSystole ? '#22d3ee' : inDiastole ? '#fbbf24' : '#f43f5e';

    ctx.beginPath();
    ctx.arc(bx, by, 9, 0, Math.PI * 2);
    ctx.fillStyle = inSystole
      ? 'rgba(34, 211, 238, 0.25)'
      : inDiastole
        ? 'rgba(251, 191, 36, 0.25)'
        : 'rgba(244, 63, 94, 0.25)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(bx, by, 4.6, 0, Math.PI * 2);
    ctx.fillStyle = cursorHex;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Center live offset readout
    ctx.fillStyle = fg;
    ctx.font = '600 12px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      intuitive ? (inSystole ? 'PULSE' : inDiastole ? 'PAUSE' : 'BEAT') : `R + ${Math.round(msSinceR)} ms`,
      cx,
      cy + 4
    );

    if (hasSideLegend) {
      const lx = Math.max(cx + radius + 28, width * 0.54);
      const ly = height * 0.28;
      ctx.textAlign = 'left';

      ctx.fillStyle = '#fb7185';
      ctx.font = '600 10px JetBrains Mono, monospace';
      ctx.fillText(intuitive ? '● Heartbeat Start (12 o’clock)' : '● R-Peak Electrical Trigger (0 ms)', lx, ly);

      ctx.fillStyle = '#22d3ee';
      ctx.fillText(
        intuitive ? '■ Pulse Wave (Feels In-Sync)' : '■ Systole · R+200 ms (In-Sync Tone)',
        lx,
        ly + 24
      );

      ctx.fillStyle = '#fbbf24';
      ctx.fillText(
        intuitive ? '■ Quiet Pause (Feels Delayed)' : `■ Diastole · R+${rrMs < 650 ? Math.round(rrMs * 0.55) : 500} ms (Delayed Tone)`,
        lx,
        ly + 48
      );

      ctx.fillStyle = muted;
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(
        intuitive
          ? 'Auto-hidden during blind tests'
          : 'Ring & BPM auto-mask during active trials',
        lx,
        ly + 72
      );
    } else {
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillStyle = '#22d3ee';
      ctx.textAlign = 'left';
      ctx.fillText(intuitive ? '■ Pulse Wave' : '■ R+200ms Systole', 10, height - 10);
      ctx.fillStyle = '#fbbf24';
      ctx.textAlign = 'right';
      ctx.fillText(intuitive ? '■ Quiet Pause' : '■ R+500ms Diastole', width - 10, height - 10);
      ctx.textAlign = 'left';
    }
  }, []);

  const hasHighHrWarning = bpm > 95 && tab === 'WHITEHEAD';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={
        isIntuitive
          ? 'Heartbeat Sense Lab'
          : 'Interoception & Heartbeat-Evoked Potential (HEP) Lab'
      }
      subtitle={
        isIntuitive
          ? 'Train how clearly you can feel your own pulse from the inside'
          : 'Schandry Counting Task · Whitehead R+200ms vs R+500ms Discrimination'
      }
      icon={<HeartPulse className="w-4 h-4 text-rose-400" />}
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
      headerContent={
        <HeaderStatusReadout
          label={tab === 'SCHANDRY' ? (isIntuitive ? 'Pulse' : 'IAcc') : isIntuitive ? 'Sync' : "d'"}
          value={
            tab === 'SCHANDRY'
              ? meanSchandryAcc !== null
                ? `${meanSchandryAcc}%`
                : '--'
              : isIntuitive
                ? whAccuracyPct !== null
                  ? `${whAccuracyPct}%`
                  : '--'
                : sdtStats !== null
                  ? sdtStats.dPrime.toFixed(2)
                  : '--'
          }
          accentColor="#fb7185"
        />
      }
      coachingPrefix={isIntuitive ? 'Inner Radar' : 'Interoceptive Signal'}
      coachingAccentColor="#fb7185"
      coachingCue={
        meanSchandryAcc !== null
          ? isIntuitive
            ? `Your average pulse accuracy is ${meanSchandryAcc}% across ${schandryTrials.length} window${schandryTrials.length === 1 ? '' : 's'}. Gentle exhales quiet chest muscles so your heartbeat feels clearer.`
            : `Average Schandry IAcc is ${meanSchandryAcc}% (mean bias ${
                meanSchandryBias !== null && meanSchandryBias > 0 ? '+' : ''
              }${meanSchandryBias ?? 0} beats); quiet exhalations amplify arterial baroreceptor afferents reaching insular cortex.`
          : isIntuitive
            ? 'Keep your hands off your wrist and neck—rest quiet attention in your chest. The gentle thump is easiest to notice near the end of an exhale.'
            : 'Rest attention gently on the sternum without taking a manual pulse; subtle systolic recoil is easiest to feel near the end of an exhale.'
      }
    >
      <div className="flex flex-col gap-3.5">
        {/* Primary Action Bar: Protocol Switcher + Status Badge + Blinded Sensor Pill + Voice Drawer */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex items-center p-1 rounded-lg border ${
                isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-100 border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setTab('SCHANDRY');
                  if (whPhase !== 'IDLE') cancelActiveProtocol();
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'SCHANDRY'
                    ? isDarkMode
                      ? 'bg-slate-800 text-rose-300'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isIntuitive ? 'Silent Beat Count' : 'Schandry Counting'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('WHITEHEAD');
                  if (schandryPhase !== 'IDLE') cancelActiveProtocol();
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'WHITEHEAD'
                    ? isDarkMode
                      ? 'bg-slate-800 text-rose-300'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isIntuitive ? 'Sync or Delayed?' : 'Whitehead Sync / Delay'}
              </button>
            </div>

            <span
              className={`inline-flex items-center px-2 py-1 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap ${statusBadge.cls}`}
            >
              {statusBadge.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums ${
                isBlinded
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  : isDarkMode
                    ? 'bg-slate-900/50 border-slate-800 text-slate-400'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
              title={isIntuitive ? 'Your heart rate is hidden during a test so it cannot give you hints' : 'Heart rate is automatically hidden during active trials to preserve true blind testing'}
            >
              {isBlinded
                ? isIntuitive ? 'Heart rate hidden' : 'BPM Blinded'
                : bpm > 0
                  ? `${Math.round(bpm)} ${isIntuitive ? 'beats/min' : 'BPM'}`
                  : isIntuitive ? 'Turn on your sensor' : 'Start Sensor'}
            </span>

            <button
              type="button"
              onClick={() => setShowAudioDrawer(v => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showAudioDrawer
                  ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                  : isDarkMode
                    ? 'bg-slate-900/60 border-slate-800 text-slate-300 hover:text-white'
                    : 'bg-slate-100 border-slate-200 text-slate-700 hover:text-slate-900'
              }`}
              aria-expanded={showAudioDrawer}
            >
              <SlidersHorizontal size={12} />
              <span>{isIntuitive ? 'Voice & sound' : 'Voice & Sound'}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Voice & Sound Controls */}
        {showAudioDrawer && (
          <div
            className={`p-3 rounded-lg border ${
              isDarkMode ? 'bg-slate-900/50 border-slate-800/90' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <SensoryCueControls isDarkMode={isDarkMode} />
          </div>
        )}

        {/* Instant Post-Trial Feedback Banner */}
        {tab === 'SCHANDRY' && lastSchandryFeedback && schandryPhase === 'IDLE' && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs flex items-center gap-2 ${
              lastSchandryFeedback.accuracy >= 0.75
                ? isDarkMode
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : isDarkMode
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <Sparkles size={13} className="shrink-0 opacity-80" />
            <span>
              You felt <strong>{lastSchandryFeedback.countedBeats}</strong> of{' '}
              <strong>{lastSchandryFeedback.actualBeats}</strong> real heartbeats —{' '}
              <strong>{Math.round(lastSchandryFeedback.accuracy * 100)}%</strong> accuracy (
              {lastSchandryFeedback.biasBeats === 0
                ? 'exact match'
                : lastSchandryFeedback.biasBeats < 0
                  ? `undercounted by ${Math.abs(lastSchandryFeedback.biasBeats)}`
                  : `overcounted by ${lastSchandryFeedback.biasBeats}`}
              ).
            </span>
          </div>
        )}

        {tab === 'WHITEHEAD' && lastWhFeedback && whPhase === 'IDLE' && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs flex items-center gap-2 ${
              lastWhFeedback.correct
                ? isDarkMode
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : isDarkMode
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <Sparkles size={13} className="shrink-0 opacity-80" />
            <span>
              {lastWhFeedback.correct ? 'Spot on — ' : 'Missed — '}
              those 8 tones were{' '}
              <strong>
                {lastWhFeedback.condition === 'SYNC_200'
                  ? isIntuitive
                    ? 'In-Sync with your pulse'
                    : 'In-Sync (R + 200 ms systole)'
                  : isIntuitive
                    ? 'Delayed in the quiet pause'
                    : `Delayed (R + ${lastWhFeedback.delayMs} ms diastole)`}
              </strong>
              .
            </span>
          </div>
        )}

        {/* Active Protocol Stage */}
        <EyesClosedPulseFrame
          intensity={isRunningActive ? 0.72 : 0.14}
          accentHex="#f43f5e"
          active={isRunningActive}
          isDarkMode={isDarkMode}
        >
          <div
            className={`p-4 sm:p-5 flex flex-col gap-4 ${
              isDarkMode ? 'bg-[#070a11]' : 'bg-slate-50'
            }`}
          >
            <div
              className={`w-full h-36 rounded-lg border overflow-hidden ${
                isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
              }`}
            >
              <CanvasStage
                mode="continuous"
                maxFps={60}
                onDraw={drawInteroCanvas}
                isMinimized={isMinimized}
                isPowered={isPowered}
                ariaLabel={isIntuitive ? 'Ring showing the pulse part and the quiet pause of each heartbeat' : 'Cardiac systolic R+200ms vs diastolic R+500ms interoception phase ring'}
              />
            </div>

            {tab === 'SCHANDRY' ? (
              <div className="flex flex-col items-center text-center gap-3.5">
                <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                  <span className="text-[10px] uppercase tracking-wider">
                    {isIntuitive ? 'Length:' : 'Window:'}
                  </span>
                  {([25, 35, 45] as const).map(sec => (
                    <button
                      key={sec}
                      type="button"
                      disabled={schandryPhase === 'PREP' || schandryPhase === 'COUNTING'}
                      onClick={() => setWindowSec(sec)}
                      className={`px-2.5 py-1 rounded border text-xs tabular-nums transition-colors ${
                        windowSec === sec
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : isDarkMode
                            ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                            : 'border-slate-200 text-slate-600'
                      } disabled:opacity-40`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>

                {schandryPhase === 'IDLE' && (
                  <>
                    <p
                      className={`text-xs max-w-md leading-relaxed ${
                        isDarkMode ? 'text-slate-300' : 'text-slate-700'
                      }`}
                    >
                      {isIntuitive
                        ? 'Keep your hands off your pulse and close your eyes. After a 3-second settle, silently count every heartbeat you feel inside your chest between the opening chime and closing bowl.'
                        : 'Close your eyes without taking a manual pulse. After a 3s eyes-closed lead-in, silently count every heartbeat felt between the crystal chime and closing Tibetan bowl (BPM & timer stay masked).'}
                    </p>
                    <button
                      type="button"
                      onClick={startSchandry}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs transition-colors"
                    >
                      <Play size={14} fill="currentColor" />
                      <span>Begin {windowSec}s Blind Count</span>
                    </button>
                  </>
                )}

                {schandryPhase === 'PREP' && (
                  <div className="flex flex-col items-center gap-2.5 py-1">
                    <div className="text-sm font-semibold text-amber-300">
                      Close your eyes &amp; settle into your chest…
                    </div>
                    <p className="text-xs text-slate-400">
                      Counting begins automatically on the opening crystal chime.
                    </p>
                    <button
                      type="button"
                      onClick={cancelActiveProtocol}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white"
                    >
                      <Square size={11} fill="currentColor" />
                      <span>Cancel</span>
                    </button>
                  </div>
                )}

                {schandryPhase === 'COUNTING' && (
                  <div className="flex flex-col items-center gap-2.5 py-1">
                    <div className="text-sm font-semibold text-rose-300">
                      {isIntuitive
                        ? 'Feel every heartbeat quietly…'
                        : 'Blind Counting Window Active'}
                    </div>
                    <p className="text-xs font-mono text-slate-400">
                      {isIntuitive
                        ? 'Keep your eyes closed until you hear the deep closing bowl.'
                        : 'Countdown & BPM hidden to prevent time-estimation confounds · Wait for bowl.'}
                    </p>
                    <button
                      type="button"
                      onClick={cancelActiveProtocol}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white"
                    >
                      <Square size={11} fill="currentColor" />
                      <span>Cancel</span>
                    </button>
                  </div>
                )}

                {schandryPhase === 'INPUT' && (
                  <form
                    onSubmit={submitSchandryCount}
                    className="flex flex-col sm:flex-row items-center gap-2.5"
                  >
                    <input
                      type="number"
                      min={0}
                      max={200}
                      autoFocus
                      value={countedInput}
                      onChange={e => setCountedInput(e.target.value)}
                      placeholder="Beats felt (e.g. 26)"
                      className={`px-3.5 py-2 rounded-lg border font-mono text-sm w-48 ${
                        isDarkMode
                          ? 'bg-slate-900 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
                    >
                      <Check size={14} />
                      <span>Score Trial</span>
                    </button>
                    <button
                      type="button"
                      onClick={cancelActiveProtocol}
                      className="px-3 py-2 rounded-lg border border-slate-700 text-xs text-slate-400 hover:text-slate-200"
                    >
                      Discard
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center text-center gap-3.5">
                {hasHighHrWarning && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/30 text-[10px] font-mono text-amber-300">
                    <AlertTriangle size={12} />
                    <span>
                      {isIntuitive
                        ? `Your heart is fast (${Math.round(bpm)} beats/min), so the delayed tone is moved to keep the two easy to tell apart.`
                        : `Elevated HR (${Math.round(bpm)} BPM) — delayed tone auto-clamped to mid-diastole for clear contrast.`}
                    </span>
                  </div>
                )}

                {whPhase === 'IDLE' && (
                  <>
                    <p
                      className={`text-xs max-w-md leading-relaxed ${
                        isDarkMode ? 'text-slate-300' : 'text-slate-700'
                      }`}
                    >
                      {isIntuitive ? (
                        <>
                          You’ll hear 8 short tones linked to your real heartbeats—either{' '}
                          <span className="text-cyan-400 font-medium">in sync</span> with each pulse
                          or <span className="text-amber-400 font-medium">delayed</span> in the
                          quiet pause between beats. Close your eyes and feel which one it is.
                        </>
                      ) : (
                        <>
                          Eight short tones fire directly from your live R-peaks—either
                          synchronously at{' '}
                          <span className="font-mono text-cyan-400">R + 200 ms</span> (systole) or
                          delayed at <span className="font-mono text-amber-400">R + 500 ms</span>{' '}
                          (diastole). The phase ring stays blinded until you judge.
                        </>
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={bpm <= 0}
                      onClick={startWhiteheadTrial}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs transition-colors disabled:opacity-40"
                    >
                      <Play size={14} fill="currentColor" />
                      <span>
                        {isIntuitive ? 'Start 8-Tone Listening Test' : 'Start Whitehead Trial (8 Tones)'}
                      </span>
                    </button>
                  </>
                )}

                {whPhase === 'LISTENING' && (
                  <div className="flex flex-col items-center gap-2.5 py-1">
                    <div className="text-xl font-mono font-semibold tabular-nums text-amber-400">
                      Tone {whTonesPlayed} / 8
                    </div>
                    <p className="text-xs text-slate-400">
                      {isIntuitive
                        ? 'Listen with eyes closed… feel whether the beeps land on your pulse or between beats.'
                        : 'Listening blinded… sensing systolic alignment vs. diastolic delay.'}
                    </p>
                    <button
                      type="button"
                      onClick={cancelActiveProtocol}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white"
                    >
                      <Square size={11} fill="currentColor" />
                      <span>Cancel</span>
                    </button>
                  </div>
                )}

                {whPhase === 'JUDGING' && (
                  <div className="flex flex-col items-center gap-3">
                    <div className="flex items-center gap-1.5 text-xs font-mono text-slate-400">
                      <Keyboard size={13} />
                      <span>{isIntuitive ? 'Press S if it was with your pulse, D if delayed' : 'Press S (In-Sync) or D (Delayed)'}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => submitWhiteheadJudgment('SYNC_200')}
                        className="px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs"
                      >
                        {isIntuitive ? 'In-Sync with Pulse (S)' : 'In-Sync · R+200ms (S)'}
                      </button>
                      <button
                        type="button"
                        onClick={() => submitWhiteheadJudgment('DELAY_500')}
                        className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs"
                      >
                        {isIntuitive ? 'Delayed / Off-Beat (D)' : 'Delayed · Diastole (D)'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </EyesClosedPulseFrame>

        {/* Lens-Adaptive Readouts: 3 focused cards in Intuitive, 4 precision cards with tooltips in Empirical/Frontier */}
        {isIntuitive ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <MetricReadout
              label="Pulse Accuracy"
              value={meanSchandryAcc !== null ? meanSchandryAcc : '--'}
              unit="%"
              sublabel={
                schandryTrials.length > 0
                  ? meanSchandryAcc !== null && meanSchandryAcc >= 75
                    ? `Strong inner radar (${schandryTrials.length} runs)`
                    : `Building sensitivity (${schandryTrials.length} runs)`
                  : 'Run a silent beat count'
              }
              accentColor={meanSchandryAcc !== null && meanSchandryAcc >= 75 ? '#10b981' : '#f43f5e'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Sync Score"
              value={whAccuracyPct !== null ? whAccuracyPct : '--'}
              unit="%"
              sublabel={
                whTrials.length > 0
                  ? `${whCorrectCount} of ${whTrials.length} calls right`
                  : 'Try Sync or Delayed?'
              }
              accentColor={whAccuracyPct !== null && whAccuracyPct >= 70 ? '#10b981' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Calm Level"
              value={Math.round(coherenceScore)}
              unit="%"
              sublabel="Quieter body = clearer pulse"
              isDarkMode={isDarkMode}
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <MetricReadout
              label="Schandry IAcc"
              value={meanSchandryAcc !== null ? meanSchandryAcc : '--'}
              unit="%"
              tooltip="Schandry (1981) Interoceptive Accuracy: 1 − |N_actual − N_counted| / N_actual. Mean bias shows systematic undercounting (−) or overcounting (+)."
              sublabel={
                schandryTrials.length > 0
                  ? `${schandryTrials.length} runs · bias ${
                      meanSchandryBias !== null && meanSchandryBias > 0 ? '+' : ''
                    }${meanSchandryBias ?? 0}`
                  : '0 windows'
              }
              accentColor={meanSchandryAcc !== null && meanSchandryAcc >= 75 ? '#10b981' : '#f43f5e'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Whitehead Acc"
              value={whAccuracyPct !== null ? whAccuracyPct : '--'}
              unit="%"
              tooltip="Percent of Whitehead 8-tone R-peak discrimination trials correctly classified as systolic (R+200 ms) vs. diastolic (R+500 ms)."
              sublabel={`${whCorrectCount}/${whTrials.length} correct`}
              accentColor={whAccuracyPct !== null && whAccuracyPct >= 70 ? '#10b981' : undefined}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Sensitivity d′"
              value={sdtStats !== null ? sdtStats.dPrime.toFixed(2) : '--'}
              tooltip="Signal Detection Theory sensitivity d′ = Z(Hit) − Z(FalseAlarm) with Hautus log-linear correction. Criterion c < 0 = leans Sync; c > 0 = leans Delayed."
              sublabel={
                sdtStats !== null
                  ? `c = ${sdtStats.criterionC >= 0 ? '+' : ''}${sdtStats.criterionC.toFixed(2)} · ${
                      sdtStats.dPrime >= 1.0 ? 'High' : 'Developing'
                    }`
                  : 'Need ≥4 balanced trials'
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Context Coherence"
              value={Math.round(coherenceScore)}
              unit="%"
              tooltip="Live HRV coherence context logged automatically during every Schandry and Whitehead trial."
              sublabel="Autonomic Quietness"
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        {/* Persisted Trial History Log for Active Protocol */}
        {((tab === 'SCHANDRY' && schandryTrials.length > 0) ||
          (tab === 'WHITEHEAD' && whTrials.length > 0)) && (
          <div
            className={`rounded-lg border overflow-hidden ${
              isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800/40 text-[10px] font-mono text-slate-400">
              <span>
                {tab === 'SCHANDRY'
                  ? `Saved Beat-Count Trials (${schandryTrials.length})`
                  : `Saved Sync/Delay Trials (${whTrials.length})`}
              </span>
              <div className="flex items-center gap-3">
                {!isIntuitive && (
                  <button
                    type="button"
                    onClick={exportCsv}
                    className="inline-flex items-center gap-1 hover:text-rose-300 transition-colors"
                  >
                    <Download size={11} /> Export CSV
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (tab === 'SCHANDRY') {
                      setSchandryTrials([]);
                      setLastSchandryFeedback(null);
                    } else {
                      setWhTrials([]);
                      setLastWhFeedback(null);
                    }
                  }}
                  className="inline-flex items-center gap-1 hover:text-slate-200 transition-colors"
                >
                  <RotateCcw size={11} /> Clear
                </button>
              </div>
            </div>

            <div className="max-h-40 overflow-y-auto overflow-x-auto divide-y divide-slate-800/40">
              {tab === 'SCHANDRY'
                ? schandryTrials.slice(0, 10).map((t, i) =>
                    isIntuitive ? (
                      <div
                        key={t.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs tabular-nums"
                      >
                        <span className="text-slate-400 font-mono text-[10px]">
                          #{schandryTrials.length - i} · {t.durationSec}s
                        </span>
                        <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                          Felt <strong>{t.countedBeats}</strong> of <strong>{t.actualBeats}</strong>{' '}
                          beats
                        </span>
                        <span
                          className={`font-medium ${
                            t.accuracy >= 0.75 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {Math.round(t.accuracy * 100)}% match
                        </span>
                        <span className="text-cyan-400 font-mono text-[10px]">
                          Calm {t.meanCoherence}%
                        </span>
                      </div>
                    ) : (
                      <div
                        key={t.id}
                        className="grid grid-cols-6 gap-2 px-3 py-1.5 text-xs font-mono tabular-nums min-w-[420px]"
                      >
                        <span className="text-slate-400">
                          #{schandryTrials.length - i} ({t.durationSec}s)
                        </span>
                        <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                          {t.countedBeats} / {t.actualBeats}
                        </span>
                        <span
                          className={t.accuracy >= 0.75 ? 'text-emerald-400' : 'text-rose-400'}
                        >
                          {Math.round(t.accuracy * 100)}%
                        </span>
                        <span className="text-slate-400">
                          {t.biasBeats > 0 ? `+${t.biasBeats}` : t.biasBeats} bts
                        </span>
                        <span className="text-cyan-400">Coh {t.meanCoherence}%</span>
                        <span className="text-slate-500 text-right">
                          {new Date(t.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </span>
                      </div>
                    )
                  )
                : whTrials.slice(0, 12).map((t, i) =>
                    isIntuitive ? (
                      <div
                        key={t.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs tabular-nums"
                      >
                        <span className="text-slate-400 font-mono text-[10px]">
                          #{whTrials.length - i}
                        </span>
                        <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                          Actual:{' '}
                          <strong>
                            {t.condition === 'SYNC_200' ? 'In-Sync' : 'Delayed'}
                          </strong>
                        </span>
                        <span
                          className={`font-medium ${
                            t.correct ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {t.correct ? 'Correct' : 'Missed'}
                        </span>
                        <span className="text-cyan-400 font-mono text-[10px]">
                          Calm {t.meanCoherence}%
                        </span>
                      </div>
                    ) : (
                      <div
                        key={t.id}
                        className="grid grid-cols-5 gap-2 px-3 py-1.5 text-xs font-mono tabular-nums min-w-[380px]"
                      >
                        <span className="text-slate-400">#{whTrials.length - i}</span>
                        <span
                          className={
                            t.condition === 'SYNC_200' ? 'text-cyan-400' : 'text-amber-400'
                          }
                        >
                          {t.condition === 'SYNC_200' ? 'R+200ms' : `R+${t.delayMs}ms`}
                        </span>
                        <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                          Call: {t.response === 'SYNC_200' ? 'Sync' : 'Delay'}
                        </span>
                        <span className={t.correct ? 'text-emerald-400' : 'text-rose-400'}>
                          {t.correct ? 'HIT' : 'MISS'}
                        </span>
                        <span className="text-cyan-400 text-right">Coh {t.meanCoherence}%</span>
                      </div>
                    )
                  )}
            </div>
          </div>
        )}

        {/* Mid-Frequency Attentional Effort (0.08–0.15 Hz) & MAIA-Lite Interoceptive Sensibility */}
        <div
          className={`rounded-xl border p-3.5 space-y-3 ${
            isDarkMode ? 'bg-slate-950/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className={`text-xs font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                Mid-Frequency Attentional Effort (0.08–0.15 Hz) &amp; MAIA-Lite Sensibility
              </div>
              <div className="text-[11px] text-slate-500">
                MF band power drops inversely with mental workload; compare subjective MAIA-lite sensibility against empirical Schandry IAcc.
              </div>
            </div>
            <div className="font-mono tabular-nums text-xs flex items-center gap-3">
              <span className="text-cyan-400">
                MF Share:{' '}
                {diagnostics?.porgesBohrerRsa?.ready
                  ? `${diagnostics.porgesBohrerRsa.mfAttentionPower.toFixed(1)}%`
                  : '—'}
              </span>
              <span
                className={
                  diagnostics?.porgesBohrerRsa?.mfWorkloadState === 'HIGH_COGNITIVE_LOAD'
                    ? 'text-amber-400'
                    : diagnostics?.porgesBohrerRsa?.mfWorkloadState === 'LOW_LOAD'
                      ? 'text-emerald-400'
                      : 'text-slate-400'
                }
              >
                {diagnostics?.porgesBohrerRsa?.ready
                  ? diagnostics.porgesBohrerRsa.mfWorkloadState.replace(/_/g, ' ')
                  : 'CALIBRATING'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-center text-xs font-mono tabular-nums">
            {(
              [
                ['noticing', 'MAIA Noticing'],
                ['attention', 'Attention Reg.'],
                ['trusting', 'Body Trusting']
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className={`p-2 rounded border flex flex-col gap-1 ${
                  isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>{label}</span>
                  <span className="text-cyan-400 font-semibold">{maiaScores[key]}/5</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={maiaScores[key]}
                  onChange={e => updateMaia(key, Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </label>
            ))}
            <div
              className={`p-2 rounded border ${
                isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <div className="text-[10px] text-slate-500">Sensibility vs. IAcc</div>
              <div className="text-sm font-semibold text-slate-100 dark:text-slate-100">
                {(((maiaScores.noticing + maiaScores.attention + maiaScores.trusting) / 15) * 100).toFixed(0)}%
                <span className="text-[11px] text-slate-400 ml-1.5">
                  vs{' '}
                  {schandryTrials.length > 0
                    ? `${Math.round(
                        (schandryTrials.reduce((s, t) => s + t.accuracy, 0) / schandryTrials.length) * 100
                      )}%`
                    : '—'}
                </span>
              </div>
              <div className="text-[10px] text-slate-500">MAIA mean / Schandry IAcc</div>
            </div>
          </div>
        </div>

        <DualLensPanel
          classicalTitle="Empirical Cardiac Interoception (Schandry & Whitehead Paradigms)"
          classicalBody="Quantifies interoceptive accuracy using the two gold-standard psychophysiological protocols: silent heartbeat counting (Schandry 1981) and R-peak-locked 200 ms vs. 500 ms tone discrimination (Whitehead 1977). Higher accuracy correlates with stronger cortical Heartbeat-Evoked Potential (HEP) amplitude in insular and somatosensory cortex."
          classicalFormula="IAcc = 1 − |N_real − N_counted| / N_real · d′ = Z(Hit) − Z(FA) · c = −½(Z(Hit)+Z(FA))"
          frontierTitle="Heart–Brain Afferent Channel Calibration"
          frontierBody="Burleson & Schwartz (2005) and Palantzas & Anagnostouli (2026) emphasize that accurate conscious reception of cardiac timing reflects an open vagal-afferent and somatic Heart–Brain Axis—training interoceptive awareness strengthens sensitivity to subtle autonomic shifts before conscious appraisal."
          frontierCitation="Schandry (1981) Psychophysiology · Whitehead (1977) · Garfinkel et al. (2015)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
