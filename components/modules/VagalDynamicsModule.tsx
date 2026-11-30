import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  ChevronDown,
  ChevronUp,
  Download,
  FlaskConical,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Save,
  Square,
  Trophy,
  Volume2,
  VolumeX,
  Check,
  X
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { moduleAudioEngine, ModuleAudioState } from '../../services/moduleAudioEngine';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import {
  cleanBeats,
  computeCoherence,
  computeLiveBrakeState,
  computePrsa,
  computeRmssd,
  computeRsa,
  PRSA_HALF_WINDOW,
  PRSA_PROVISIONAL_ANCHORS,
  PRSA_SETTLED_ANCHORS,
  RSA_MIN_CYCLES_FOR_SLOPE
} from './vagalDynamicsAnalytics';
import {
  DRILL_CONFIGS,
  DRILL_ORDER,
  DrillId,
  FloatingCallout,
  GameMode,
  PersonalBestsMap,
  alignPacerForCountdown,
  consumeBreathZoneLockPct,
  createWaveSurferAnimState,
  drawWaveSurferCanvas,
  loadPersonalBests,
  playWaveCatchChime,
  savePersonalBests,
  scoreBreathCatch
} from './vagal/waveSurferEngine';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import type { BerntsonAutonomicMetrics } from '../../types';

interface VagalDynamicsModuleProps {
  id: string;
  index: number;
  /** Beat-to-beat RR intervals (ms). */
  rrHistory: number[];
  bivariateAutonomic?: BerntsonAutonomicMetrics;
  /** Optional explicit beat-to-beat RR intervals (ms); preferred over rrHistory when provided. */
  rrIntervals?: number[];
  /** Timestamp of the most recent heartbeat packet for exact 60 FPS beat-arrival syncing. */
  lastBeatTime?: number;
  resonantFreq?: number;
  rmssd: number;
  brake: { dc: number; ac?: number };
  prsaCurve?: number[];
  /** Engine "vagal index" = RMSSD / mean RR × 100 (%). */
  vagalEfficiency: number;
  /** Optional engine coherence / syntropy scores (0–100) used when saving to Coherence Memory. */
  coherenceScore?: number;
  syntropyIndex?: number;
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

interface RoundSummary {
  drillId: DrillId;
  drillLabel: string;
  durationSec: number;
  approxBeats: number;
  score: number;
  isNewBest: boolean;
  catches: number;
  bestStreak: number;
  maxDropBpm: number;
  meanDropBpm: number;
  meanZoneLockPct: number;
  meanRmssd: number;
  meanDc: number;
  meanAc: number;
  meanRsaMs: number;
  meanBreathRate: number;
  meanSmoothness: number;
  meanCoherence: number;
  meanHr: number;
  timestamp: string;
}

interface RoundSample {
  rmssd: number;
  dc: number;
  ac: number;
  rsaMs: number;
  dropBpm: number;
  breathRate: number;
  smoothness: number;
  coherence: number;
  hr: number;
}

interface CatchFeedback {
  kind: 'DEEP' | 'CATCH' | 'MISS_DROP' | 'MISS_JITTER' | 'OFF_ZONE';
  dropBpm: number;
  targetDropBpm: number;
  smoothnessPct: number;
  zoneLockPct: number;
  inZoneBonus: boolean;
  atMs: number;
}

const DURATION_OPTIONS = [
  { sec: 60, label: '1m' },
  { sec: 120, label: '2m' },
  { sec: 300, label: '5m' }
] as const;

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

const formatSignedDelta = (delta: number, digits = 0, suffix = '') => {
  if (!Number.isFinite(delta) || Math.abs(delta) < Math.pow(10, -digits) * 0.5) return null;
  const sign = delta > 0 ? '+' : '−';
  return `${sign}${Math.abs(delta).toFixed(digits)}${suffix}`;
};

const TIER_COLORS = {
  STRONG: '#2dd4bf',
  CATCHING: '#38bdf8',
  WARMING: '#94a3b8',
  LIGHT: '#d9b26a'
} as const;

export const VagalDynamicsModule: React.FC<VagalDynamicsModuleProps> = ({
  id,
  index,
  rrHistory,
  bivariateAutonomic,
  rrIntervals,
  lastBeatTime = 0,
  resonantFreq = 6.0,
  rmssd,
  brake,
  prsaCurve = [],
  vagalEfficiency,
  coherenceScore,
  syntropyIndex,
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
  const lens: ScienceLens = globalLens || 'CLASSICAL';
  const isIntuitive = lens === 'INTUITIVE';

  // ---- Wave Surfer Game State Machine ----
  const [drillId, setDrillId] = useState<DrillId>('RESONANCE');
  const [drillDurationSec, setDrillDurationSec] = useState<number>(120);
  const [customCadenceBpm, setCustomCadenceBpm] = useState<number | null>(null);
  const [gameMode, setGameMode] = useState<GameMode>('FREE_SURF');
  const [countdownSec, setCountdownSec] = useState<number>(0);
  const [remainingSec, setRemainingSec] = useState<number>(120);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreakRun, setBestStreakRun] = useState(0);
  const [combo, setCombo] = useState(1);
  const [catches, setCatches] = useState(0);
  const [maxDropRun, setMaxDropRun] = useState(0);
  const [lastZoneLockPct, setLastZoneLockPct] = useState<number | null>(null);
  const [lastCatchFeedback, setLastCatchFeedback] = useState<CatchFeedback | null>(null);
  const [summary, setSummary] = useState<RoundSummary | null>(null);
  const [prevSummary, setPrevSummary] = useState<RoundSummary | null>(null);
  const [savedToMemory, setSavedToMemory] = useState(false);
  const [bests, setBests] = useState<PersonalBestsMap>(() => loadPersonalBests());
  const [labOpen, setLabOpen] = useState(false);
  const [baselineRmssd, setBaselineRmssd] = useState<number | null>(null);

  // Independent catch chimes toggle (decoupled from ambient module audio drone)
  const [chimesOn, setChimesOn] = useState(false);

  // Reduced motion preference
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  // ---- Ambient Module Drone (arbiter-registered, OFF by default, independent of Chimes) ----
  const [audioState, setAudioState] = useState<ModuleAudioState>(() => moduleAudioEngine.getState());
  useEffect(() => moduleAudioEngine.subscribe(setAudioState), []);
  const isDroneOn = audioState.activeModuleId === id && !audioState.isNativeOverride;

  // ---- Active Drill Config ----
  const activeDrill = DRILL_CONFIGS[drillId];
  const defaultDrillCadence =
    drillId === 'RESONANCE' && resonantFreq >= 4 && resonantFreq <= 8
      ? Math.round(resonantFreq * 2) / 2
      : activeDrill.defaultCadenceBpm;
  const targetCadenceBpm = customCadenceBpm ?? defaultDrillCadence;

  // ---- Analytics on True Beat-to-Beat RR ----
  const sourceRr = rrIntervals && rrIntervals.length ? rrIntervals : rrHistory;
  const beats = useMemo(() => cleanBeats(sourceRr || [], 300), [sourceRr]);
  const prsa = useMemo(() => computePrsa(beats), [beats]);
  const rsa = useMemo(() => computeRsa(beats), [beats]);
  const coherence = useMemo(() => computeCoherence(beats), [beats]);
  const localRmssd = useMemo(() => computeRmssd(beats.slice(-60)), [beats]);
  const liveBrake = useMemo(
    () => computeLiveBrakeState(beats, rsa, targetCadenceBpm),
    [beats, rsa, targetCadenceBpm]
  );

  const liveRmssd = rmssd > 0 ? rmssd : localRmssd;
  const dc = prsa ? prsa.dc : brake?.dc || 0;
  const ac = prsa ? prsa.ac : -(brake?.ac ?? 0);
  const anchors = prsa?.dcAnchors ?? 0;
  const prsaStage = prsa?.stage ?? 'CALIBRATING';
  const prsaReady = prsaStage !== 'CALIBRATING';
  const hrNow = liveBrake.currentHr;
  const liveCoherence = coherenceScore ?? coherence?.coherencePct ?? 0;
  const isPacedBreathing = rsa.breathRateBpm > 0 && rsa.breathRateBpm < 9.0;

  // Capture quiet starting RMSSD baseline once ~15 beats have arrived
  useEffect(() => {
    if (baselineRmssd === null && beats.length >= 15 && liveRmssd > 4) {
      setBaselineRmssd(Math.round(liveRmssd));
    } else if (beats.length < 5 && baselineRmssd !== null) {
      setBaselineRmssd(null);
    }
  }, [beats.length, liveRmssd, baselineRmssd]);

  const statusColor = TIER_COLORS[liveBrake.tier];
  const currentBest = bests[drillId];

  // ---- Hero Wave Surfer Animation State (hoisted so catch detector reads live zone-lock ratio) ----
  const surferAnimRef = useRef(createWaveSurferAnimState());

  // ---- Floating Catch Callouts & Instant Exhale-Trough Catch Detector ----
  const calloutsRef = useRef<FloatingCallout[]>([]);
  const lastTroughSigRef = useRef<string>('');
  const lastCatchTimeRef = useRef<number>(0);
  const zoneLockSamplesRef = useRef<number[]>([]);

  const pushCallout = useCallback((text: string, color: string) => {
    const now = performance.now();
    calloutsRef.current = [
      ...calloutsRef.current.filter(c => now - c.createdAt < c.durationMs),
      { text, color, createdAt: now, durationMs: 1750 }
    ];
  }, []);

  // Score refs so timer/catch callbacks always see fresh values
  const runStatsRef = useRef({
    score: 0,
    streak: 0,
    bestStreak: 0,
    combo: 1,
    catches: 0,
    maxDrop: 0
  });
  runStatsRef.current = {
    score,
    streak,
    bestStreak: bestStreakRun,
    combo,
    catches,
    maxDrop: maxDropRun
  };

  // Detect each newly completed EXHALE TROUGH within 1-2 beats of the bottom (instant feedback!)
  useEffect(() => {
    const trough = liveBrake.latestExhaleTrough;
    if (!trough) return;
    if (trough.signature === lastTroughSigRef.current) return;

    const now = performance.now();
    const minCooldownMs = Math.max(2200, trough.exhaleDurationSec * 750);
    if (lastTroughSigRef.current !== '' && now - lastCatchTimeRef.current < minCooldownMs) {
      return;
    }

    const isFirstSeen = lastTroughSigRef.current === '';
    lastTroughSigRef.current = trough.signature;
    if (isFirstSeen) return;
    lastCatchTimeRef.current = now;

    const zoneLockPct = consumeBreathZoneLockPct(surferAnimRef.current);
    setLastZoneLockPct(zoneLockPct);

    if (gameMode === 'PLAYING') {
      zoneLockSamplesRef.current.push(zoneLockPct);
      const res = scoreBreathCatch({
        dropBpm: trough.dropBpm,
        drill: activeDrill,
        smoothnessPct: liveBrake.smoothnessPct,
        cadenceLockPct: liveBrake.cadenceLockPct,
        zoneLockPct,
        currentStreak: runStatsRef.current.streak
      });

      const feedbackKind: CatchFeedback['kind'] = !res.caught
        ? res.missReason === 'JITTER'
          ? 'MISS_JITTER'
          : 'MISS_DROP'
        : res.missReason === 'OFF_ZONE'
          ? 'OFF_ZONE'
          : res.tier === 'DEEP'
            ? 'DEEP'
            : 'CATCH';

      setLastCatchFeedback({
        kind: feedbackKind,
        dropBpm: trough.dropBpm,
        targetDropBpm: activeDrill.minDropBpm,
        smoothnessPct: liveBrake.smoothnessPct,
        zoneLockPct: res.zoneLockPct,
        inZoneBonus: res.inZoneBonus,
        atMs: Date.now()
      });

      if (res.caught) {
        const nextScore = runStatsRef.current.score + res.points;
        const nextBestStreak = Math.max(runStatsRef.current.bestStreak, res.nextStreak);
        const nextMaxDrop = Math.max(runStatsRef.current.maxDrop, trough.dropBpm);
        setScore(nextScore);
        setStreak(res.nextStreak);
        setBestStreakRun(nextBestStreak);
        setCombo(res.nextCombo);
        setCatches(c => c + 1);
        setMaxDropRun(nextMaxDrop);
        pushCallout(
          res.nextCombo > 1 && res.missReason !== 'OFF_ZONE'
            ? `${res.label} · ×${res.nextCombo}`
            : res.label,
          res.missReason === 'OFF_ZONE'
            ? '#cbd5e1'
            : res.tier === 'DEEP' || res.inZoneBonus
              ? '#fbbf24'
              : '#5eead4'
        );
        if (chimesOn) {
          playWaveCatchChime(res.nextCombo, res.tier === 'DEEP' || res.inZoneBonus);
        }
      } else {
        setStreak(0);
        setCombo(1);
        pushCallout(res.label, '#94a3b8');
      }
    } else if (gameMode === 'FREE_SURF' && trough.dropBpm >= activeDrill.minDropBpm) {
      const inZone = zoneLockPct >= 55;
      const isDeep = trough.dropBpm >= activeDrill.deepDropBpm;
      const label = isDeep
        ? `Deep Brake · −${trough.dropBpm.toFixed(0)} bpm${inZone ? ' · Zone Lock' : ''}`
        : `Smooth Drop · −${trough.dropBpm.toFixed(0)} bpm${inZone ? ' · Zone Lock' : ''}`;
      pushCallout(label, isDeep || inZone ? '#fbbf24' : '#5eead4');
      setLastCatchFeedback({
        kind: isDeep ? 'DEEP' : 'CATCH',
        dropBpm: trough.dropBpm,
        targetDropBpm: activeDrill.minDropBpm,
        smoothnessPct: liveBrake.smoothnessPct,
        zoneLockPct,
        inZoneBonus: inZone,
        atMs: Date.now()
      });
      if (chimesOn) {
        playWaveCatchChime(isDeep ? 3 : 1, isDeep || inZone);
      }
    }
  }, [
    liveBrake.latestExhaleTrough,
    liveBrake.smoothnessPct,
    liveBrake.cadenceLockPct,
    gameMode,
    activeDrill,
    chimesOn,
    pushCallout
  ]);

  // ---- Drill Timer & Round Telemetry Sampler ----
  const liveSampleRef = useRef<RoundSample>({
    rmssd: 0,
    dc: 0,
    ac: 0,
    rsaMs: 0,
    dropBpm: 0,
    breathRate: 0,
    smoothness: 0,
    coherence: 0,
    hr: 0
  });
  liveSampleRef.current = {
    rmssd: liveRmssd,
    dc,
    ac,
    rsaMs: rsa.amplitudeMs,
    dropBpm: liveBrake.brakeDropBpm,
    breathRate: rsa.breathRateBpm,
    smoothness: liveBrake.smoothnessPct,
    coherence: liveCoherence,
    hr: hrNow
  };

  const samplesRef = useRef<RoundSample[]>([]);
  const drillStartMsRef = useRef<number>(0);

  const finalizeDrill = useCallback(
    (selectedDrill: DrillId) => {
      const cfg = DRILL_CONFIGS[selectedDrill];
      const buf = samplesRef.current.filter(s => s.hr > 0);
      const durationSec = Math.max(1, Math.round((Date.now() - drillStartMsRef.current) / 1000));
      const meanHr = avg(buf.map(s => s.hr));
      const stats = runStatsRef.current;
      const meanDrop = avg(buf.map(s => s.dropBpm).filter(v => v > 0));
      const peakDrop = Math.max(stats.maxDrop, ...buf.map(s => s.dropBpm), 0);
      const meanZoneLockPct = avg(zoneLockSamplesRef.current);

      const isNewBest = stats.score > 0 && stats.score > bests[selectedDrill].bestScore;
      setBests(prev => {
        const cur = prev[selectedDrill];
        const updated: PersonalBestsMap = {
          ...prev,
          [selectedDrill]: {
            bestScore: Math.max(cur.bestScore, stats.score),
            bestStreak: Math.max(cur.bestStreak, stats.bestStreak),
            maxDropBpm: Math.max(cur.maxDropBpm, Number(peakDrop.toFixed(1))),
            sessionsCompleted: cur.sessionsCompleted + 1
          }
        };
        savePersonalBests(updated);
        return updated;
      });

      const nextSummary: RoundSummary = {
        drillId: selectedDrill,
        drillLabel: cfg.label,
        durationSec,
        approxBeats: Math.round((durationSec * meanHr) / 60),
        score: stats.score,
        isNewBest,
        catches: stats.catches,
        bestStreak: stats.bestStreak,
        maxDropBpm: peakDrop,
        meanDropBpm: meanDrop,
        meanZoneLockPct,
        meanRmssd: avg(buf.map(s => s.rmssd)),
        meanDc: avg(buf.map(s => s.dc)),
        meanAc: avg(buf.map(s => s.ac)),
        meanRsaMs: avg(buf.map(s => s.rsaMs)),
        meanBreathRate: avg(buf.map(s => s.breathRate).filter(v => v > 0)),
        meanSmoothness: avg(buf.map(s => s.smoothness)),
        meanCoherence: avg(buf.map(s => s.coherence)),
        meanHr,
        timestamp: new Date().toISOString()
      };

      setSummary(prev => {
        if (prev) setPrevSummary(prev);
        return nextSummary;
      });
      setGameMode('SUMMARY');
    },
    [bests]
  );

  // 3-2-1 Countdown synced directly to the first opening inhale + approaching brake zone
  useEffect(() => {
    if (gameMode !== 'COUNTDOWN') return;
    if (countdownSec <= 0) {
      samplesRef.current = [{ ...liveSampleRef.current }];
      zoneLockSamplesRef.current = [];
      drillStartMsRef.current = Date.now();
      setRemainingSec(drillDurationSec);
      setGameMode('PLAYING');
      pushCallout(`${activeDrill.label} · Go!`, '#5eead4');
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdownSec(c => c - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [gameMode, countdownSec, drillDurationSec, activeDrill.label, pushCallout]);

  useEffect(() => {
    if (gameMode !== 'PLAYING') return;
    const interval = window.setInterval(() => {
      samplesRef.current.push({ ...liveSampleRef.current });
      const elapsed = Math.floor((Date.now() - drillStartMsRef.current) / 1000);
      const left = Math.max(0, drillDurationSec - elapsed);
      setRemainingSec(left);
      if (left <= 0) {
        window.clearInterval(interval);
        finalizeDrill(drillId);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [gameMode, drillDurationSec, drillId, finalizeDrill]);

  const startDrill = (targetDrill: DrillId = drillId) => {
    setDrillId(targetDrill);
    const nextCadence =
      customCadenceBpm ??
      (targetDrill === 'RESONANCE' && resonantFreq >= 4 && resonantFreq <= 8
        ? Math.round(resonantFreq * 2) / 2
        : DRILL_CONFIGS[targetDrill].defaultCadenceBpm);
    alignPacerForCountdown(surferAnimRef.current, nextCadence, 3);
    samplesRef.current = [];
    zoneLockSamplesRef.current = [];
    setRemainingSec(drillDurationSec);
    setScore(0);
    setStreak(0);
    setBestStreakRun(0);
    setCombo(1);
    setCatches(0);
    setMaxDropRun(0);
    setLastCatchFeedback(null);
    setSavedToMemory(false);
    setSummary(null);
    setCountdownSec(3);
    setGameMode('COUNTDOWN');
  };

  const stopDrillEarly = () => {
    if (gameMode === 'COUNTDOWN') {
      setGameMode('FREE_SURF');
      setCountdownSec(0);
      return;
    }
    finalizeDrill(drillId);
  };

  const handleSelectDrill = (nextId: DrillId) => {
    setDrillId(nextId);
    setCustomCadenceBpm(null);
    if (gameMode === 'PLAYING' || gameMode === 'COUNTDOWN') {
      startDrill(nextId);
    } else {
      setRemainingSec(drillDurationSec);
      if (gameMode === 'SUMMARY') setGameMode('FREE_SURF');
    }
  };

  const handleNudgeCadence = (delta: number) => {
    const next = Math.max(4.5, Math.min(7.5, Math.round((targetCadenceBpm + delta) * 2) / 2));
    setCustomCadenceBpm(next);
  };

  const handleSelectDuration = (sec: number) => {
    setDrillDurationSec(sec);
    if (gameMode !== 'PLAYING') {
      setRemainingSec(sec);
    }
  };

  // ---- Export & Coherence Memory ----
  const download = (content: string, type: string, ext: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vagal_wave_surfer_${Date.now()}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportJson = () =>
    summary && download(JSON.stringify({ round: summary, previous: prevSummary }, null, 2), 'application/json', 'json');

  const exportCsv = () => {
    if (!summary) return;
    const keys = Object.keys(summary) as (keyof RoundSummary)[];
    const rows = [summary, prevSummary].filter(Boolean) as RoundSummary[];
    const csv = [
      keys.join(','),
      ...rows.map(r => keys.map(k => (typeof r[k] === 'number' ? (r[k] as number).toFixed(2) : String(r[k]))).join(','))
    ].join('\n');
    download(csv, 'text/csv', 'csv');
  };

  const saveToMemory = () => {
    if (!summary || savedToMemory) return;
    appendCoherenceSession({
      bpm: Math.round(summary.meanHr),
      rmssd: Math.round(summary.meanRmssd),
      coherenceScore: Math.round(summary.meanCoherence),
      syntropyIndex: Math.round(syntropyIndex ?? summary.meanCoherence),
      breathCadenceBpm: summary.meanBreathRate > 0 ? Math.round(summary.meanBreathRate * 10) / 10 : resonantFreq,
      captureMode: 'settled',
      note: `Wave Surfer (${summary.drillLabel}) · ${summary.score} pts · ${summary.bestStreak} streak · avg brake −${summary.meanDropBpm.toFixed(1)} bpm · DC ${summary.meanDc.toFixed(1)} ms`
    });
    setSavedToMemory(true);
  };

  // ---- Hero Wave Surfer Canvas Renderer ----
  const surferDrawRef = useRef({
    beats,
    lastBeatTime,
    liveBrake,
    activeDrill,
    targetCadenceBpm,
    gameMode,
    countdownSec,
    score,
    streak,
    combo,
    remainingSec,
    bestScore: currentBest.bestScore,
    isDarkMode,
    reducedMotion
  });
  surferDrawRef.current = {
    beats,
    lastBeatTime,
    liveBrake,
    activeDrill,
    targetCadenceBpm,
    gameMode,
    countdownSec,
    score,
    streak,
    combo,
    remainingSec,
    bestScore: currentBest.bestScore,
    isDarkMode,
    reducedMotion
  };

  const handleDrawWaveSurfer = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const s = surferDrawRef.current;
    drawWaveSurferCanvas({
      ctx,
      width,
      height,
      dt,
      beats: s.beats,
      lastBeatTime: s.lastBeatTime,
      liveBrake: s.liveBrake,
      drill: s.activeDrill,
      targetCadenceBpm: s.targetCadenceBpm,
      gameMode: s.gameMode,
      countdownSec: s.countdownSec,
      score: s.score,
      streak: s.streak,
      combo: s.combo,
      remainingSec: s.remainingSec,
      bestScore: s.bestScore,
      callouts: calloutsRef.current,
      isDarkMode: s.isDarkMode,
      reducedMotion: s.reducedMotion,
      anim: surferAnimRef.current
    });
  }, []);

  // ---- Lab Drawer PRSA DC/AC Canvas Renderer ----
  const prsaFluidRef = useRef({
    dc: new SpectrumFluid({ omega: 4.8 }),
    ac: new SpectrumFluid({ omega: 4.8 }),
    minC: NaN,
    maxC: NaN,
    xs: new Float32Array(0),
    ys: new Float32Array(0),
    grid: new Float32Array(0)
  });
  const prsaDrawRef = useRef({ prsa, prsaCurve, anchors, prsaStage, isDarkMode });
  prsaDrawRef.current = { prsa, prsaCurve, anchors, prsaStage, isDarkMode };

  const handleDrawPrsa = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const d = prsaDrawRef.current;
    const fl = prsaFluidRef.current;
    const dark = d.isDarkMode;
    const muted = dark ? '#7b8798' : '#64748b';
    const text = dark ? '#a3adbb' : '#475569';
    ctx.clearRect(0, 0, width, height);

    const padL = 38;
    const padR = 14;
    const padT = 20;
    const padB = 22;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const baseY = padT + plotH;

    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.09)' : 'rgba(15,23,42,0.07)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = padT + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
    }

    const dcCurve = d.prsa?.dcCurve?.length ? d.prsa.dcCurve : d.prsaCurve;
    const acCurve = d.prsa?.acCurve ?? [];
    if (!dcCurve || dcCurve.length < 5) {
      fl.dc.reset();
      fl.ac.reset();
      ctx.fillStyle = muted;
      ctx.font = '11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Collecting deceleration anchors for PRSA…', width / 2, height / 2);
      ctx.textAlign = 'left';
      return;
    }

    const nDc = dcCurve.length;
    const maxLen = Math.max(nDc, acCurve.length);
    if (fl.grid.length < maxLen) fl.grid = new Float32Array(maxLen);
    for (let i = 0; i < maxLen; i++) fl.grid[i] = i;

    fl.dc.step(fl.grid.subarray(0, nDc), dcCurve, dt);
    if (acCurve.length >= 5) fl.ac.step(fl.grid.subarray(0, acCurve.length), acCurve, dt);
    else fl.ac.reset();

    let rawMin = Infinity;
    let rawMax = -Infinity;
    for (let i = 0; i < fl.dc.values.length; i++) {
      if (fl.dc.values[i] < rawMin) rawMin = fl.dc.values[i];
      if (fl.dc.values[i] > rawMax) rawMax = fl.dc.values[i];
    }
    for (let i = 0; i < fl.ac.values.length; i++) {
      if (fl.ac.values[i] < rawMin) rawMin = fl.ac.values[i];
      if (fl.ac.values[i] > rawMax) rawMax = fl.ac.values[i];
    }
    if (!Number.isFinite(rawMin)) {
      rawMin = -6;
      rawMax = 6;
    }
    fl.minC = glide(fl.minC, rawMin - 4, 3.8, dt);
    fl.maxC = glide(fl.maxC, rawMax + 4, 3.8, dt);
    const minC = Number.isFinite(fl.minC) ? fl.minC : rawMin - 4;
    const maxC = Number.isFinite(fl.maxC) ? fl.maxC : rawMax + 4;
    const span = Math.max(12, maxC - minC);
    const L = Math.floor(nDc / 2);
    const mapX = (i: number) => padL + (i / (nDc - 1)) * plotW;
    const mapY = (v: number) => baseY - ((v - minC) / span) * plotH;

    // Shade Bauer's exact 4-beat calculation window: X(-2), X(-1), X(0), X(+1)
    if (L >= 2 && L + 1 < nDc) {
      const winX0 = mapX(L - 2);
      const winX1 = mapX(L + 1);
      ctx.save();
      ctx.fillStyle = dark ? 'rgba(45,212,191,0.08)' : 'rgba(13,148,136,0.08)';
      ctx.fillRect(winX0, padT, Math.max(4, winX1 - winX0), plotH);
      ctx.restore();
    }

    const anchorX = mapX(L);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(217,178,106,0.55)';
    ctx.beginPath();
    ctx.moveTo(anchorX, padT);
    ctx.lineTo(anchorX, baseY);
    ctx.stroke();
    ctx.restore();

    const drawCurve = (vals: ArrayLike<number>, color: string, dashed = false, withFill = false) => {
      const n = vals.length;
      if (n < 5) return;
      if (fl.xs.length < n) {
        fl.xs = new Float32Array(n);
        fl.ys = new Float32Array(n);
      }
      for (let i = 0; i < n; i++) {
        fl.xs[i] = mapX(i);
        fl.ys[i] = mapY(vals[i]);
      }
      ctx.save();
      ctx.globalAlpha = d.prsaStage === 'CALIBRATING' ? 0.5 : 1;

      if (withFill) {
        const grad = ctx.createLinearGradient(0, padT, 0, baseY);
        grad.addColorStop(0, `${color}${dark ? '30' : '20'}`);
        grad.addColorStop(1, `${color}02`);
        ctx.beginPath();
        ctx.moveTo(fl.xs[0], baseY);
        traceMonotoneSpline(ctx, fl.xs, fl.ys, n, true);
        ctx.lineTo(fl.xs[n - 1], baseY);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }

      if (dashed) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      traceMonotoneSpline(ctx, fl.xs, fl.ys, n);
      ctx.strokeStyle = color;
      ctx.lineWidth = dashed ? 1.8 : 2.1;
      ctx.stroke();
      ctx.setLineDash([]);

      // Highlight the exact 4 beats in Bauer's DC formula: t = -2, -1, 0, +1
      if (!dashed && L >= 2 && L + 1 < n) {
        for (const offset of [-2, -1, 0, 1]) {
          const idx = L + offset;
          ctx.beginPath();
          ctx.arc(mapX(idx), mapY(vals[idx]), offset === 0 ? 3.5 : 2.5, 0, Math.PI * 2);
          ctx.fillStyle = offset >= 0 ? color : dark ? '#0b101b' : '#ffffff';
          ctx.fill();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      } else if (L < n) {
        ctx.beginPath();
        ctx.arc(mapX(L), mapY(vals[L]), 3.0, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
      ctx.restore();
    };

    if (fl.ac.values.length >= 5) drawCurve(fl.ac.values, '#d9b26a', true, false);
    drawCurve(fl.dc.values, '#2dd4bf', false, true);

    // Explicit on-chart calibration notice while collecting the first 20 anchors
    if (d.prsaStage === 'CALIBRATING') {
      const remainingAnchors = Math.max(0, PRSA_PROVISIONAL_ANCHORS - d.anchors);
      const estSecLeft = Math.max(2, Math.round(remainingAnchors * 2.1));
      ctx.save();
      ctx.font = '600 10px ui-monospace, monospace';
      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.textAlign = 'right';
      ctx.fillText(
        `Calibrating · ${d.anchors}/${PRSA_PROVISIONAL_ANCHORS} anchors (~${estSecLeft}s)`,
        width - padR,
        padT - 6
      );
      ctx.restore();
    }

    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = text;
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(maxC)}`, padL - 5, padT + 9);
    ctx.fillText(`${Math.round(minC)}`, padL - 5, baseY);
    ctx.textAlign = 'left';
    ctx.fillText('PRSA RR average · shaded = Bauer 4-beat window (−2..+1)', padL + 4, padT - 6);
    ctx.fillStyle = '#2dd4bf';
    ctx.fillText('— DC (deceleration)', padL + 4, height - 6);
    ctx.fillStyle = '#d9b26a';
    ctx.fillText('- - AC (acceleration)', padL + 132, height - 6);
    ctx.fillStyle = text;
    ctx.textAlign = 'right';
    ctx.fillText(
      `t = 0 (±${PRSA_HALF_WINDOW} beats) · ${d.anchors} anchors (${d.prsaStage.toLowerCase()})`,
      width - padR,
      height - 6
    );
    ctx.textAlign = 'left';
  }, []);

  // ---- Actionable Diagnostic Coaching Cue ----
  const coachingCue = useMemo(() => {
    if (gameMode === 'COUNTDOWN') {
      return `Aligning the first brake zone (${countdownSec}s). Take a relaxed breath in on Go, then exhale smoothly as the glowing teal band arrives.`;
    }
    if (lastCatchFeedback && Date.now() - lastCatchFeedback.atMs < 16000) {
      if (lastCatchFeedback.kind === 'MISS_DROP') {
        return `Last exhale dropped −${lastCatchFeedback.dropBpm.toFixed(1)} bpm (target −${lastCatchFeedback.targetDropBpm.toFixed(1)} bpm). Relax your shoulders and lengthen the exhale by ~1 second.`;
      }
      if (lastCatchFeedback.kind === 'MISS_JITTER') {
        return `Good −${lastCatchFeedback.dropBpm.toFixed(1)} bpm drop, but wave jitter (${lastCatchFeedback.smoothnessPct}% smooth) broke your streak. Keep your inhale gentle and unhurried.`;
      }
      if (lastCatchFeedback.kind === 'OFF_ZONE') {
        return `Strong −${lastCatchFeedback.dropBpm.toFixed(1)} bpm drop, but it landed outside the glowing brake zone (${lastCatchFeedback.zoneLockPct}% aligned). Start exhaling as the teal band reaches your glider.`;
      }
      if (gameMode === 'PLAYING' && streak >= 3) {
        return `${streak}-breath streak locked in (×${combo}${lastCatchFeedback.zoneLockPct > 0 ? ` · ${lastCatchFeedback.zoneLockPct}% zone lock` : ''}). Keep riding each glowing exhale slope smoothly.`;
      }
    }
    if (gameMode === 'PLAYING') {
      return `${activeDrill.label}: ${activeDrill.shortDesc}. Carve down inside each glowing brake zone for a Zone Lock bonus.`;
    }
    if (liveBrake.tier === 'STRONG') {
      return `Strong vagal brake (−${liveBrake.brakeDropBpm.toFixed(1)} bpm drop, ${liveBrake.smoothnessPct}% smooth). Start a drill to test your streak and lock in a personal best.`;
    }
    return isIntuitive
      ? 'Watch the glowing brake zones glide in from the right. Inhale gently up the crest, then exhale slowly to carve your surfer smoothly down inside the glow.'
      : `Live exhale deceleration −${liveBrake.brakeDropBpm.toFixed(1)} bpm (${liveBrake.smoothnessPct}% wave smoothness). Open Lab Telemetry below for Bauer PRSA, V_index, and ATREC.`;
  }, [gameMode, countdownSec, lastCatchFeedback, streak, combo, activeDrill, liveBrake, isIntuitive]);

  const minsLeft = Math.floor(remainingSec / 60);
  const secsLeft = String(remainingSec % 60).padStart(2, '0');
  const usePacedDcScale = isPacedBreathing || dc > 10;
  const dcScaleMax = usePacedDcScale
    ? Math.max(100, Math.ceil((Math.max(dc, 10) + 12) / 20) * 20)
    : 12;
  const dcMarkerPct = Math.max(1.5, Math.min(98.5, (Math.max(0, dc) / dcScaleMax) * 100));
  const calibPct = Math.max(0, Math.min(100, (anchors / PRSA_PROVISIONAL_ANCHORS) * 100));
  const hasPreliminaryDc = anchors >= 3 && Number.isFinite(dc) && dc > 0;
  const satRatio = bivariateAutonomic?.ready ? bivariateAutonomic.vagalSaturationRatio : 0;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Vagal Brake · Wave Surfer', empirical: 'Vagal Brake · Wave Surfer & PRSA' }}
      subtitle={
        gameMode === 'PLAYING'
          ? `${activeDrill.label} · ${score} pts · ${streak} streak`
          : `${liveBrake.tierLabel} · Exhale drop ${liveBrake.brakeDropBpm > 0 ? `−${liveBrake.brakeDropBpm.toFixed(1)} bpm` : 'warming up'}`
      }
      icon={<Activity className="w-4 h-4 text-teal-400" />}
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
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          label={gameMode === 'PLAYING' ? 'Score' : 'Brake Drop'}
          value={
            gameMode === 'PLAYING'
              ? `${score}`
              : liveBrake.brakeDropBpm > 0
                ? `−${liveBrake.brakeDropBpm.toFixed(1)}`
                : '--'
          }
          unit={gameMode === 'PLAYING' ? 'pts' : 'bpm'}
          accentColor={gameMode === 'PLAYING' && combo >= 3 ? '#fbbf24' : statusColor}
        />
      }
      coachingPrefix={
        gameMode === 'COUNTDOWN'
          ? `Starting (${countdownSec}s)`
          : gameMode === 'PLAYING'
            ? `${activeDrill.label} (${minsLeft}:${secsLeft})`
            : liveBrake.tierLabel
      }
      coachingAccentColor={statusColor}
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        {/* Row 1: Action Bar (Drills + Pace/Duration + Separate Chimes/Drone + Start CTA) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Select vagal brake drill"
              className={`inline-flex items-center p-1 rounded-lg border ${
                isDarkMode ? 'bg-[#0b101b] border-slate-800/90' : 'bg-slate-100 border-slate-200'
              }`}
            >
              {DRILL_ORDER.map(dId => {
                const cfg = DRILL_CONFIGS[dId];
                const active = drillId === dId;
                return (
                  <button
                    key={dId}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectDrill(dId)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? isDarkMode
                          ? 'bg-slate-800 text-teal-300'
                          : 'bg-white text-slate-900 shadow-xs'
                        : isDarkMode
                          ? 'text-slate-400 hover:text-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cfg.label}
                  </button>
                );
              })}
            </div>

            {/* Compact Pace Stepper (4.5 - 7.5 br/min) */}
            <div
              className={`inline-flex items-center rounded-lg border text-xs font-mono tabular-nums ${
                isDarkMode ? 'bg-[#0b101b] border-slate-800/90 text-slate-300' : 'bg-white border-slate-200 text-slate-700'
              }`}
              title="Adjust target breathing pace (breaths per minute)"
            >
              <button
                type="button"
                onClick={() => handleNudgeCadence(-0.5)}
                disabled={targetCadenceBpm <= 4.5}
                aria-label="Slower breathing pace"
                className="px-2 py-1.5 hover:text-teal-400 disabled:opacity-35 transition-colors"
              >
                <Minus size={11} />
              </button>
              <button
                type="button"
                onClick={() => setCustomCadenceBpm(null)}
                title={customCadenceBpm !== null ? 'Click to reset to drill default pace' : 'Target breathing pace'}
                className="px-1 text-[11px] whitespace-nowrap"
              >
                {targetCadenceBpm.toFixed(1)} <span className="text-slate-500">br/m</span>
              </button>
              <button
                type="button"
                onClick={() => handleNudgeCadence(0.5)}
                disabled={targetCadenceBpm >= 7.5}
                aria-label="Faster breathing pace"
                className="px-2 py-1.5 hover:text-teal-400 disabled:opacity-35 transition-colors"
              >
                <Plus size={11} />
              </button>
            </div>

            {/* Duration Selector (1m / 2m / 5m) */}
            <div
              role="group"
              aria-label="Drill duration"
              className={`inline-flex items-center p-0.5 rounded-lg border ${
                isDarkMode ? 'bg-[#0b101b] border-slate-800/90' : 'bg-slate-100 border-slate-200'
              }`}
            >
              {DURATION_OPTIONS.map(opt => {
                const active = drillDurationSec === opt.sec;
                return (
                  <button
                    key={opt.sec}
                    type="button"
                    onClick={() => handleSelectDuration(opt.sec)}
                    disabled={gameMode === 'PLAYING' || gameMode === 'COUNTDOWN'}
                    aria-pressed={active}
                    className={`px-2 py-1 text-[11px] font-mono rounded-md transition-colors whitespace-nowrap disabled:opacity-50 ${
                      active
                        ? isDarkMode
                          ? 'bg-slate-800 text-teal-300'
                          : 'bg-white text-slate-900 shadow-xs'
                        : isDarkMode
                          ? 'text-slate-400 hover:text-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Independent Catch Chimes Toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !chimesOn;
                setChimesOn(next);
                if (next) playWaveCatchChime(2, false);
              }}
              aria-pressed={chimesOn}
              title={chimesOn ? 'Mute Wave Surfer catch chimes' : 'Enable crisp pentatonic catch chimes (no drone)'}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                chimesOn
                  ? isDarkMode
                    ? 'bg-teal-500/15 border-teal-500/45 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-[#0b101b] border-slate-800 text-slate-400 hover:text-slate-200'
                    : 'bg-white border-slate-300 text-slate-600 hover:text-slate-900'
              }`}
            >
              {chimesOn ? <Bell size={12} /> : <BellOff size={12} />}
              <span>Chimes</span>
            </button>

            {/* Separate Ambient Drone Toggle */}
            <button
              type="button"
              onClick={() => moduleAudioEngine.toggle(id)}
              aria-pressed={isDroneOn}
              title={isDroneOn ? 'Turn off ambient vagal drone' : 'Enable continuous ambient vagal audio drone'}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isDroneOn
                  ? isDarkMode
                    ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-200'
                    : 'bg-cyan-50 border-cyan-400 text-cyan-800'
                  : isDarkMode
                    ? 'bg-[#0b101b] border-slate-800 text-slate-400 hover:text-slate-200'
                    : 'bg-white border-slate-300 text-slate-600 hover:text-slate-900'
              }`}
            >
              {isDroneOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
              <span>Drone</span>
            </button>

            {gameMode === 'PLAYING' || gameMode === 'COUNTDOWN' ? (
              <button
                type="button"
                onClick={stopDrillEarly}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-rose-500/45 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 text-xs font-medium transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums"
              >
                <Square size={11} fill="currentColor" />
                <span>
                  {gameMode === 'COUNTDOWN' ? `Cancel (${countdownSec})` : `Finish · ${minsLeft}:${secsLeft}`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => startDrill(drillId)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Play size={12} fill="currentColor" />
                <span>Start {Math.round(drillDurationSec / 60)}:00</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Hero Wave Surfer Arena (Single Dominant Focal Anchor) */}
        <div
          className={`w-full h-[300px] rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070b14] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            redrawKey={`${drillId}-${gameMode}-${countdownSec}-${score}-${streak}-${remainingSec}-${beats.length}-${isDarkMode}`}
            onDraw={handleDrawWaveSurfer}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Wave Surfer vagal brake arena showing your live heart rate wave and approaching exhale brake zones"
          />
        </div>

        {/* Row 3: 3 Clean Headline Readouts (Upgraded with Target Ticks, RMSSD Trend & Zone Lock) */}
        {(() => {
          const dropScaleMax = Math.max(18, activeDrill.deepDropBpm + 4);
          const minTickPct = Math.min(92, (activeDrill.minDropBpm / dropScaleMax) * 100);
          const deepTickPct = Math.min(96, (activeDrill.deepDropBpm / dropScaleMax) * 100);
          const displayedDrop = liveBrake.brakeDropBpm;
          const rmssdTrendLabel =
            liveBrake.rmssdDeltaPct === null
              ? 'Warming up'
              : liveBrake.rmssdTrend === 'RISING'
                ? `↑ +${liveBrake.rmssdDeltaPct}%`
                : liveBrake.rmssdTrend === 'DIPPING'
                  ? `↓ ${liveBrake.rmssdDeltaPct}%`
                  : '→ Steady';
          const rmssdTrendColor =
            liveBrake.rmssdTrend === 'RISING'
              ? isDarkMode ? 'text-emerald-400' : 'text-emerald-700'
              : liveBrake.rmssdTrend === 'DIPPING'
                ? isDarkMode ? 'text-amber-400' : 'text-amber-700'
                : 'text-slate-400';

          return (
            <div
              className={`grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x rounded-xl border ${
                isDarkMode
                  ? 'bg-[#0a0f1a]/80 border-slate-800/80 divide-slate-800/80'
                  : 'bg-white border-slate-200 divide-slate-200'
              }`}
            >
              {/* 1. Brake Drop with Live Active Drop + Catch/Deep Target Ticks */}
              <div className="px-4 py-3.5 flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={`text-xs font-medium ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                    Brake Drop
                  </span>
                  <span className="text-[11px] font-medium font-mono tabular-nums" style={{ color: statusColor }}>
                    {liveBrake.isBraking && liveBrake.activeDropBpm > 1
                      ? `Now −${liveBrake.activeDropBpm.toFixed(1)}`
                      : liveBrake.tierLabel}
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className={`text-2xl font-mono font-semibold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                    {displayedDrop > 0 ? `−${displayedDrop.toFixed(1)}` : '--'}
                  </span>
                  <span className="text-xs font-mono text-slate-400">bpm avg</span>
                </div>
                <div className={`relative mt-1 h-1.5 w-full rounded-full ${isDarkMode ? 'bg-slate-800/70' : 'bg-slate-200'}`}>
                  <div
                    className="h-full rounded-full transition-transform duration-300 origin-left"
                    style={{
                      transform: `scaleX(${Math.max(0.04, Math.min(1, displayedDrop / dropScaleMax))})`,
                      backgroundColor: statusColor
                    }}
                  />
                  {/* Catch target tick */}
                  <span
                    className={`absolute -top-0.5 h-2.5 w-[1.5px] ${isDarkMode ? 'bg-slate-300/75' : 'bg-slate-600/75'}`}
                    style={{ left: `${minTickPct}%` }}
                    title={`Catch target: −${activeDrill.minDropBpm} bpm`}
                  />
                  {/* Deep brake bonus tick */}
                  <span
                    className="absolute -top-0.5 h-2.5 w-[1.5px] bg-amber-400/90"
                    style={{ left: `${deepTickPct}%` }}
                    title={`Deep brake bonus: −${activeDrill.deepDropBpm} bpm`}
                  />
                </div>
                <div className="flex justify-between text-[10px] font-mono text-slate-500 tabular-nums mt-0.5">
                  <span>catch −{activeDrill.minDropBpm.toFixed(0)}</span>
                  <span className="text-amber-400/80">deep −{activeDrill.deepDropBpm.toFixed(0)} bpm</span>
                </div>
              </div>

              {/* 2. Calm Reserve (RMSSD + Trend + Session Start Baseline + Saturation guard) */}
              <div className="px-4 py-3.5 flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={`text-xs font-medium ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                    Calm Reserve
                  </span>
                  <span className={`text-[11px] font-mono tabular-nums ${rmssdTrendColor}`}>
                    {rmssdTrendLabel}
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className={`text-2xl font-mono font-semibold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                    {liveRmssd > 0 ? liveRmssd.toFixed(0) : '--'}
                  </span>
                  <span className="text-xs font-mono text-slate-400">ms RMSSD</span>
                </div>
                <span className={`text-[11px] font-mono tabular-nums ${satRatio > 0.7 ? 'text-amber-400' : 'text-slate-400'}`}>
                  {satRatio > 0.7
                    ? `High-tone plateau (${Math.round(satRatio * 100)}%) · see Lab`
                    : baselineRmssd !== null
                      ? `Start baseline ${baselineRmssd} ms (${liveRmssd - baselineRmssd >= 0 ? '+' : '−'}${Math.abs(Math.round(liveRmssd - baselineRmssd))} ms)`
                      : 'Beat-to-beat vagal flexibility'}
                </span>
              </div>

              {/* 3. Breath Rhythm, Smoothness & Live Zone Lock */}
              <div className="px-4 py-3.5 flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={`text-xs font-medium ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                    Breath Rhythm
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {liveBrake.smoothnessPct}% smooth
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className={`text-2xl font-mono font-semibold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                    {rsa.breathRateBpm > 0 ? rsa.breathRateBpm.toFixed(1) : '--'}
                  </span>
                  <span className="text-xs font-mono text-slate-400">br/min</span>
                </div>
                <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                  {lastZoneLockPct !== null
                    ? `Zone lock ${lastZoneLockPct}% · Target ${targetCadenceBpm.toFixed(1)}`
                    : currentBest.bestScore > 0
                      ? `Best ${currentBest.bestScore} pts · ${currentBest.bestStreak} streak`
                      : `Target ${targetCadenceBpm.toFixed(1)} br/min`}
                </span>
              </div>
            </div>
          );
        })()}

        {/* Row 4: End-of-Round Summary Panel with Previous-Round Deltas */}
        {gameMode === 'SUMMARY' && summary && (() => {
          const scoreDelta = prevSummary ? formatSignedDelta(summary.score - prevSummary.score, 0, ' pts') : null;
          const dropDelta = prevSummary ? formatSignedDelta(summary.meanDropBpm - prevSummary.meanDropBpm, 1, ' bpm') : null;
          const rmssdDelta = prevSummary ? formatSignedDelta(summary.meanRmssd - prevSummary.meanRmssd, 0, ' ms') : null;
          const smoothDelta = prevSummary ? formatSignedDelta(summary.meanSmoothness - prevSummary.meanSmoothness, 0, '%') : null;

          return (
            <div
              className={`rounded-xl border p-4 flex flex-col gap-3 ${
                isDarkMode ? 'bg-[#0b1320] border-teal-500/35' : 'bg-teal-50/70 border-teal-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Trophy size={15} className={summary.isNewBest ? 'text-amber-400' : 'text-teal-400'} />
                  <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                    {summary.drillLabel} Complete
                  </span>
                  <span className="text-xs font-normal text-slate-400">
                    · {summary.durationSec}s · ~{summary.approxBeats} beats
                  </span>
                  {summary.isNewBest && (
                    <span className="text-xs font-semibold text-amber-400">· New Personal Best</span>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => startDrill(summary.drillId)}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <RotateCcw size={12} />
                    <span>Play Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={saveToMemory}
                    disabled={savedToMemory}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs transition-colors whitespace-nowrap disabled:opacity-60 ${
                      isDarkMode
                        ? 'border-slate-700 text-slate-200 hover:border-teal-500/50'
                        : 'border-slate-300 text-slate-700 hover:border-teal-500'
                    }`}
                  >
                    {savedToMemory ? <Check size={12} /> : <Save size={12} />}
                    <span>{savedToMemory ? 'Saved' : 'Save'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={exportCsv}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs transition-colors whitespace-nowrap ${
                      isDarkMode ? 'border-slate-700 text-slate-300 hover:text-white' : 'border-slate-300 text-slate-700'
                    }`}
                  >
                    <Download size={12} />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={exportJson}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs transition-colors whitespace-nowrap ${
                      isDarkMode ? 'border-slate-700 text-slate-300 hover:text-white' : 'border-slate-300 text-slate-700'
                    }`}
                  >
                    <Download size={12} />
                    <span>JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGameMode('FREE_SURF')}
                    className="p-1 text-slate-400 hover:text-slate-200"
                    aria-label="Close round summary"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              <div className={`grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t text-xs font-mono tabular-nums ${isDarkMode ? 'border-slate-800/60' : 'border-teal-200/80'}`}>
                <div>
                  <span className="text-slate-400 block font-sans text-[11px]">Final Score</span>
                  <span className={`text-base font-semibold ${summary.isNewBest ? 'text-amber-400' : isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                    {summary.score} pts
                  </span>
                  {scoreDelta && (
                    <span className={`block text-[10px] ${summary.score >= (prevSummary?.score ?? 0) ? 'text-emerald-400' : 'text-slate-400'}`}>
                      {scoreDelta} vs last
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-slate-400 block font-sans text-[11px]">Catches · Zone Lock</span>
                  <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                    {summary.catches} ({summary.bestStreak}×) · {Math.round(summary.meanZoneLockPct)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block font-sans text-[11px]">Avg / Peak Brake Drop</span>
                  <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                    −{summary.meanDropBpm.toFixed(1)} / −{summary.maxDropBpm.toFixed(1)} bpm
                  </span>
                  {dropDelta && (
                    <span className={`block text-[10px] ${summary.meanDropBpm >= (prevSummary?.meanDropBpm ?? 0) ? 'text-emerald-400' : 'text-slate-400'}`}>
                      {dropDelta} vs last
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-slate-400 block font-sans text-[11px]">Avg Calm Reserve</span>
                  <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                    {summary.meanRmssd.toFixed(0)} ms
                  </span>
                  {rmssdDelta && (
                    <span className={`block text-[10px] ${summary.meanRmssd >= (prevSummary?.meanRmssd ?? 0) ? 'text-emerald-400' : 'text-slate-400'}`}>
                      {rmssdDelta} vs last
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-slate-400 block font-sans text-[11px]">Smoothness · Rhythm</span>
                  <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                    {summary.meanSmoothness.toFixed(0)}% · {summary.meanBreathRate > 0 ? `${summary.meanBreathRate.toFixed(1)} br/m` : '--'}
                  </span>
                  {smoothDelta && (
                    <span className={`block text-[10px] ${summary.meanSmoothness >= (prevSummary?.meanSmoothness ?? 0) ? 'text-emerald-400' : 'text-slate-400'}`}>
                      {smoothDelta} smooth vs last
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Row 5: Collapsible Lab Telemetry Drawer (Collapsed by default — zero clutter on Play surface) */}
        <div
          className={`rounded-xl border transition-colors ${
            isDarkMode ? 'bg-[#080d16] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={() => setLabOpen(o => !o)}
            aria-expanded={labOpen}
            className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors rounded-xl ${
              isDarkMode ? 'hover:bg-slate-800/30' : 'hover:bg-slate-100/80'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              <span className={`inline-flex items-center gap-1.5 text-xs font-medium shrink-0 ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                <FlaskConical size={13} className="text-teal-400" />
                <span>Lab Telemetry</span>
              </span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span className="text-[11px] font-mono tabular-nums text-slate-400 truncate">
                DC {prsaReady ? `${dc.toFixed(1)} ms` : `calibrating ${anchors}/${PRSA_PROVISIONAL_ANCHORS}`}
                {' · '}AC {prsaReady ? `${ac.toFixed(1)} ms` : '--'}
                {bivariateAutonomic?.ready ? ` · V_index ${bivariateAutonomic.vIndex.toFixed(2)}` : ''}
                {prsaStage === 'PROVISIONAL' ? ' (provisional)' : ''}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 shrink-0">
              <span>{labOpen ? 'Hide' : 'Inspect'}</span>
              {labOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </span>
          </button>

          {labOpen && (
            <div className={`px-4 pb-4 pt-3 flex flex-col gap-4 border-t ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
              {/* Interactive PRSA DC / AC Waveform */}
              <div className={`w-full h-44 rounded-lg border overflow-hidden ${isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'}`}>
                <CanvasStage
                  mode="continuous"
                  maxFps={45}
                  redrawKey={`prsa-${anchors}-${prsaStage}-${isDarkMode}`}
                  onDraw={handleDrawPrsa}
                  isMinimized={isMinimized || !labOpen}
                  isPowered={isPowered}
                  ariaLabel="PRSA deceleration and acceleration capacity curves"
                />
              </div>

              {/* Context-Aware Bauer Resting vs. Paced Calibration Gauge */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-[11px] font-mono text-slate-400">
                  <span>
                    {usePacedDcScale
                      ? `Deceleration Capacity · Paced Breathing Scale (0–${dcScaleMax} ms)`
                      : 'Bauer 2006 Resting Reference (0–12 ms)'}
                  </span>
                  <span className="tabular-nums">
                    {prsaReady ? (
                      <span className={isDarkMode ? 'text-teal-300 font-semibold' : 'text-teal-700 font-semibold'}>
                        {dc.toFixed(1)} ms
                      </span>
                    ) : hasPreliminaryDc ? (
                      <span className="text-slate-300">est. {dc.toFixed(1)} ms</span>
                    ) : (
                      <span>-- ms</span>
                    )}
                    {' · '}
                    {anchors} anchors ·{' '}
                    {prsaStage === 'SETTLED'
                      ? 'settled'
                      : prsaStage === 'PROVISIONAL'
                        ? `provisional (${anchors}/${PRSA_SETTLED_ANCHORS})`
                        : `calibrating (${anchors}/${PRSA_PROVISIONAL_ANCHORS})`}
                  </span>
                </div>

                {/* Unclipped track container so live indicator thumb & calibration progress are always visible */}
                <div className="relative py-1.5">
                  <div
                    className={`relative h-2.5 rounded-full overflow-hidden flex ${
                      isDarkMode ? 'bg-slate-900/90' : 'bg-slate-200/80'
                    }`}
                  >
                    {usePacedDcScale ? (
                      <>
                        {/* Resting Bauer threshold zone (0..4.5ms), Light Paced (4.5..25ms), Strong (25..60ms), Deep (60..max) */}
                        <div
                          style={{
                            width: `${(4.5 / dcScaleMax) * 100}%`,
                            background: 'rgba(224,122,138,0.42)'
                          }}
                        />
                        <div
                          style={{
                            width: `${(20.5 / dcScaleMax) * 100}%`,
                            background: 'rgba(217,178,106,0.42)'
                          }}
                        />
                        <div
                          style={{
                            width: `${(35 / dcScaleMax) * 100}%`,
                            background: 'rgba(56,189,248,0.36)'
                          }}
                        />
                        <div
                          style={{
                            flex: 1,
                            background: 'rgba(45,212,191,0.44)'
                          }}
                        />
                      </>
                    ) : (
                      <>
                        <div style={{ width: `${(2.5 / 12) * 100}%`, background: 'rgba(224,122,138,0.45)' }} />
                        <div style={{ width: `${(2.0 / 12) * 100}%`, background: 'rgba(217,178,106,0.45)' }} />
                        <div style={{ flex: 1, background: 'rgba(45,212,191,0.42)' }} />
                      </>
                    )}

                    {/* While calibrating (<20 anchors), show live anchor fill progress along the bottom edge */}
                    {!prsaReady && (
                      <div
                        className="absolute bottom-0 left-0 h-[2px] bg-teal-400/90 transition-[width] duration-300"
                        style={{ width: `${calibPct}%` }}
                      />
                    )}
                  </div>

                  {/* Live unclipped DC indicator thumb */}
                  {(prsaReady || hasPreliminaryDc) && (
                    <div
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none"
                      style={{
                        left: `${dcMarkerPct}%`,
                        transition: 'left 450ms cubic-bezier(0.16, 1, 0.3, 1)'
                      }}
                    >
                      <div
                        className={`h-4 w-4 rounded-full border-2 shadow-sm ${
                          prsaReady
                            ? isDarkMode
                              ? 'bg-teal-300 border-slate-950'
                              : 'bg-teal-600 border-white'
                            : isDarkMode
                              ? 'bg-slate-200/80 border-slate-950'
                              : 'bg-slate-600/80 border-white'
                        }`}
                      />
                    </div>
                  )}
                </div>

                {/* Matching Scale Legend */}
                {usePacedDcScale ? (
                  <div className="flex justify-between text-[10px] font-mono text-slate-500 tabular-nums">
                    <span>0 · 4.5 ms resting ref</span>
                    <span>25 ms moderate</span>
                    <span>60 ms strong</span>
                    <span>{dcScaleMax} ms</span>
                  </div>
                ) : (
                  <div className="flex text-[10px] font-mono text-slate-500 tabular-nums">
                    <span style={{ width: `${(2.5 / 12) * 100}%` }}>0 (high risk)</span>
                    <span style={{ width: `${(2.0 / 12) * 100}%` }}>2.5 ms</span>
                    <span className="flex-1 flex justify-between">
                      <span>4.5 ms (healthy resting)</span>
                      <span>12 ms</span>
                    </span>
                  </div>
                )}
              </div>

              {/* ACh Receptor Saturation Warning (when high vagal tone plateaus raw RMSSD) */}
              {bivariateAutonomic?.ready && satRatio > 0.7 && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    isDarkMode ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-900'
                  }`}
                >
                  <strong>ACh Receptor Saturation Plateau ({Math.round(satRatio * 100)}%):</strong>{' '}
                  Very high resting vagal tone can flatten raw RMSSD; rely on Kiviniemi V_index (82%–92% linear RR window) below.
                </div>
              )}

              {/* Clinical & Research Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                <MetricReadout
                  label="Decel Capacity (DC)"
                  value={prsaReady ? dc.toFixed(1) : '--'}
                  unit="ms"
                  sublabel={prsaReady ? `${anchors} anchors · ${prsaStage.toLowerCase()}` : `needs ${PRSA_PROVISIONAL_ANCHORS} anchors`}
                  provenance="MEASURED"
                  accentColor="#2dd4bf"
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label="Accel Capacity (AC)"
                  value={prsaReady ? ac.toFixed(1) : '--'}
                  unit="ms"
                  sublabel="sympathetic pull (normally < 0)"
                  provenance="MEASURED"
                  accentColor="#d9b26a"
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label="RSA Amplitude"
                  value={rsa.amplitudeMs > 0 ? rsa.amplitudeMs.toFixed(0) : '--'}
                  unit="ms"
                  sublabel={`${rsa.amplitudeBpm.toFixed(1)} bpm · ${rsa.cycles.length} cycles`}
                  provenance="MEASURED"
                  accentColor="#38bdf8"
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label="Vagal Index"
                  value={vagalEfficiency.toFixed(1)}
                  unit="%"
                  sublabel="RMSSD ÷ mean RR"
                  provenance="MEASURED"
                  accentColor="#8fa6d8"
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label="RSA–RR Slope"
                  value={rsa.couplingSlope !== null ? rsa.couplingSlope.toFixed(2) : '--'}
                  unit="ms/ms"
                  sublabel={
                    rsa.couplingSlope !== null
                      ? `R² ${(rsa.couplingR2 ?? 0).toFixed(2)} · ${rsa.cycles.length} breaths`
                      : `needs ${RSA_MIN_CYCLES_FOR_SLOPE} breaths`
                  }
                  provenance="MEASURED"
                  accentColor="#a78bcf"
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label="Kiviniemi V_index"
                  value={bivariateAutonomic?.ready ? bivariateAutonomic.vIndex.toFixed(2) : '--'}
                  unit="ln"
                  sublabel={
                    bivariateAutonomic?.ready
                      ? `PLF ${bivariateAutonomic.plfHz.toFixed(3)} Hz · sat ${Math.round(satRatio * 100)}%`
                      : 'calibrating · needs ~60 beats'
                  }
                  provenance="MEASURED"
                  accentColor="#2dd4bf"
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label="Coumel Harmony"
                  value={bivariateAutonomic?.ready ? bivariateAutonomic.coumelHarmonyR.toFixed(2) : '--'}
                  unit="r"
                  sublabel={
                    bivariateAutonomic?.ready
                      ? `slope ${bivariateAutonomic.coumelHarmonySlope.toFixed(2)} · CV ${bivariateAutonomic.coumelCvPct.toFixed(1)}%`
                      : 'calibrating · needs ~60 beats'
                  }
                  provenance="MEASURED"
                  accentColor="#38bdf8"
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label="ATREC SO / LO"
                  value={
                    bivariateAutonomic?.ready
                      ? `${bivariateAutonomic.atrecSoMs.toFixed(0)} / ${bivariateAutonomic.atrecLoMs.toFixed(0)}`
                      : '-- / --'
                  }
                  unit="ms"
                  sublabel={
                    bivariateAutonomic?.ready
                      ? `ratio ${bivariateAutonomic.atrecRatio.toFixed(2)}`
                      : 'calibrating · needs ~60 beats'
                  }
                  provenance="MEASURED"
                  accentColor="#a78bcf"
                  isDarkMode={isDarkMode}
                />
              </div>

              <DualLensPanel
                classicalTitle="Bauer PRSA, Kiviniemi V_index, Coumel Harmony & ATREC"
                classicalBody="PRSA separates vagal deceleration (DC) from sympathetic acceleration (AC). Provisional live estimates unlock at 20 deceleration anchors (~45 s) and settle at 60+ anchors. Note that Bauer's 2.5 / 4.5 ms clinical thresholds were calibrated on 24-hour resting Holter recordings—slow paced breathing (<9 br/min) naturally elevates DC well above 10 ms. At very high resting vagal tone, sinoatrial ACh receptors saturate so raw RMSSD flattens; Kiviniemi's V_index evaluates vagal modulation inside the linear 82%–92% max RR window."
                classicalFormula="DC = [X(0)+X(1)−X(−1)−X(−2)]/4 · V_index = ln(HF_linear_window) · ATREC SO(2–4b) vs LO(8–15b)"
                frontierTitle="Cholinergic Anti-Inflammatory Reflex & Ventral Damping Gate"
                frontierBody="Efferent vagus fibers modulate both the sinoatrial node and splenic α7nAChR macrophage receptors (Tracey's Cholinergic Anti-Inflammatory Reflex), dampening systemic cytokine cascades. Smooth exhale deceleration and unsaturated V_index reflect an agile ventral vagal brake."
                frontierCitation="Bauer et al. (2006) Lancet · Kiviniemi et al. (2004) · Coumel (1995) · Tracey (2002) Nature"
                isDarkMode={isDarkMode}
              />
            </div>
          )}
        </div>
      </div>
    </ModuleWrapper>
  );
};
