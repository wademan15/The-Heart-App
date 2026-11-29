import React, { useState, useRef, useEffect, useCallback, useMemo, useContext } from 'react';
import {
  Wind,
  Play,
  Square,
  Sliders,
  Minimize2,
  Fingerprint,
  Infinity as InfinityIcon,
  ArrowUp,
  ArrowDown,
  ArrowDownUp,
  Trash2,
  Plus,
  RotateCcw,
  Waves,
  Volume2,
  VolumeX,
  AudioWaveform,
  Bell,
  BellOff,
  Undo2,
  Copy,
  AlignHorizontalJustifyStart,
  Timer,
  Sparkles,
  Download,
  Upload,
  Bookmark,
  ArrowRight,
  Mic,
  Smartphone,
  Flame,
  Trophy,
  CheckCircle2
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { BreathDawTimeline } from '../shared/BreathDawTimeline';
import { audioArbiter } from '../../services/audioArbiter';
import {
  breathAudioEngine,
  NOISE_PROFILES,
  NOISE_PROFILE_MAP
} from '../../services/breathAudioEngine';
import { breathSessionBridge, DockedBreathMode } from '../../services/breathSessionBridge';
import {
  BreathPhase,
  BellType,
  BreathBlock,
  BreathType,
  BreathAudioConfig,
  NoiseColor,
  SavedBreathRoutine,
  RetentionRoundRecord
} from '../../types';

interface Props {
  pacerState: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  breathConfig: {
    inhale: number;
    holdIn: number;
    exhale: number;
    holdOut: number;
  };
  setBreathConfig: React.Dispatch<
    React.SetStateAction<{
      inhale: number;
      holdIn: number;
      exhale: number;
      holdOut: number;
    }>
  >;
  audioConfig: BreathAudioConfig;
  setAudioConfig: React.Dispatch<React.SetStateAction<BreathAudioConfig>>;
  resonantFreq?: number;
  bpm?: number;
  coherenceScore?: number;
  rrIntervals?: number[];
  spectrum?: { f: number; p: number }[];
  isPacerRunning: boolean;
  togglePacer: () => void;
  audioEnabled: boolean;
  toggleAudio: () => void;
  showAudioSettings: boolean;
  setShowAudioSettings: (show: boolean) => void;
  isPacerDocked: boolean;
  setIsPacerDocked: (docked: boolean) => void;
  stopPacer: () => void;
  theme: any;
  mode: any;
  isDarkMode: boolean;
  id: string;
  index: number;
  isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

type StudioMode = DockedBreathMode;
type GoldenPhase = 'IDLE' | 'USER_INHALE' | 'INHALE' | 'EXHALE' | 'HOLD';
type GoldenDirection = 'DOWN' | 'UP' | 'HOURGLASS';
type GoldenIEMode = '1:1' | 'PHI';
type RetentionPhase = 'IDLE' | 'CHARGE_IN' | 'CHARGE_OUT' | 'RETENTION' | 'RECOVERY_IN' | 'RECOVERY_HOLD';

interface CaduceusStep {
  idx: number;
  kind: 'BREATH' | 'STILL';
  inhaleSec: number;
  exhaleSec: number;
  stillSec: number;
  leg: 'DOWN' | 'STILL' | 'UP';
}

const PHI = 1.61803398875;
const SNAP_SEC = 0.5;
const COMPOSER_STORAGE_KEY = 'bio_breath_composer_blocks_v1';
const ROUTINES_STORAGE_KEY = 'bio_breath_saved_routines_v1';
const RETENTION_STORAGE_KEY = 'bio_breath_retention_log_v1';

const BLOCK_META: Record<BreathType, { label: string; shortLabel: string; color: string; lane: number }> = {
  INHALE: { label: 'Inhale', shortLabel: 'Inhale', color: '#06b6d4', lane: 0 },
  HOLD_FULL: { label: 'Hold Full', shortLabel: 'Hold Full', color: '#f59e0b', lane: 1 },
  EXHALE: { label: 'Exhale', shortLabel: 'Exhale', color: '#10b981', lane: 2 },
  HOLD_EMPTY: { label: 'Hold Empty', shortLabel: 'Hold Out', color: '#a855f7', lane: 3 }
};

const STANDARD_PRESETS = [
  { id: 'coherent', label: 'Coherent 5.5s', intuitiveLabel: 'Calm Sync 5.5s', inhale: 5.5, holdIn: 0, exhale: 5.5, holdOut: 0 },
  { id: 'resonance6', label: '6 BPM (5-5)', intuitiveLabel: 'Steady 5-5', inhale: 5.0, holdIn: 0, exhale: 5.0, holdOut: 0 },
  { id: 'vagal46', label: 'Vagal 4-6', intuitiveLabel: 'Long Exhale 4-6', inhale: 4.0, holdIn: 0, exhale: 6.0, holdOut: 0 },
  { id: 'box', label: 'Box 4-4-4-4', intuitiveLabel: 'Box 4-4-4-4', inhale: 4.0, holdIn: 4.0, exhale: 4.0, holdOut: 4.0 },
  { id: '478', label: 'Relax 4-7-8', intuitiveLabel: 'Deep Unwind 4-7-8', inhale: 4.0, holdIn: 7.0, exhale: 8.0, holdOut: 0 }
];

const SESSION_TIMER_OPTIONS = [
  { label: 'Open', minutes: 0 },
  { label: '3m', minutes: 3 },
  { label: '5m', minutes: 5 },
  { label: '10m', minutes: 10 },
  { label: '15m', minutes: 15 },
  { label: '20m', minutes: 20 }
];

const INITIAL_BLOCKS: BreathBlock[] = [
  { id: 'b1', type: 'INHALE', startTime: 0, duration: 4 },
  { id: 'b2', type: 'HOLD_FULL', startTime: 4, duration: 4 },
  { id: 'b3', type: 'EXHALE', startTime: 8, duration: 4 },
  { id: 'b4', type: 'HOLD_EMPTY', startTime: 12, duration: 4 }
];

function roundHalf(v: number): number {
  return Math.round(v * 2) / 2;
}

function roundQuarter(v: number): number {
  return Math.round(v * 4) / 4;
}

function roundTenth(v: number): number {
  return Math.round(v * 10) / 10;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function buildCaduceusSteps(
  seedSec: number,
  direction: GoldenDirection,
  ieMode: GoldenIEMode,
  stillPointSec: number
): CaduceusStep[] {
  const safeSeed = Math.max(1.5, Math.min(24, seedSec));
  const makeBreath = (baseDur: number, leg: 'DOWN' | 'UP', idx: number): CaduceusStep => {
    const d = roundTenth(baseDur);
    if (ieMode === 'PHI') {
      return {
        idx,
        kind: 'BREATH',
        inhaleSec: Math.max(0.8, roundTenth(d / PHI)),
        exhaleSec: Math.max(1.2, d),
        stillSec: 0,
        leg
      };
    }
    return { idx, kind: 'BREATH', inhaleSec: d, exhaleSec: d, stillSec: 0, leg };
  };

  const downDurs: number[] = [];
  if (direction === 'DOWN' || direction === 'HOURGLASS') {
    let d = safeSeed;
    while (d >= 1.4 && downDurs.length < 7) {
      downDurs.push(d);
      d = d / PHI;
    }
  }

  const upDurs: number[] = [];
  if (direction === 'UP') {
    let d = safeSeed;
    while (d <= 22 && upDurs.length < 6) {
      upDurs.push(d);
      d = d * PHI;
    }
  } else if (direction === 'HOURGLASS') {
    for (let i = downDurs.length - 1; i >= 0; i--) {
      upDurs.push(downDurs[i]);
    }
  }

  const steps: CaduceusStep[] = [];
  downDurs.forEach(d => steps.push(makeBreath(d, 'DOWN', steps.length)));
  if (direction === 'DOWN' || direction === 'HOURGLASS') {
    steps.push({ idx: steps.length, kind: 'STILL', inhaleSec: 0, exhaleSec: 0, stillSec: stillPointSec, leg: 'STILL' });
  }
  upDurs.forEach(d => steps.push(makeBreath(d, 'UP', steps.length)));
  if (direction === 'UP') {
    steps.push({ idx: steps.length, kind: 'STILL', inhaleSec: 0, exhaleSec: 0, stillSec: stillPointSec, leg: 'STILL' });
  }
  return steps;
}

export const BreathStudioModule: React.FC<Props> = ({
  pacerState,
  breathConfig,
  setBreathConfig,
  audioConfig,
  setAudioConfig,
  resonantFreq = 6.0,
  bpm = 0,
  coherenceScore = 0,
  rrIntervals = [],
  spectrum = [],
  isPacerRunning,
  togglePacer,
  audioEnabled,
  toggleAudio,
  showAudioSettings,
  setShowAudioSettings,
  isPacerDocked,
  setIsPacerDocked,
  stopPacer,
  mode,
  isDarkMode,
  id,
  index,
  isMinimized,
  onToggleMinimize,
  onDragStart,
  onDragOver,
  onDrop,
  onOpenInfo,
  onTogglePower,
  isPowered = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const isIntuitive = globalLens === 'INTUITIVE';

  const [studioMode, setStudioMode] = useState<StudioMode>('STANDARD');

  // --- SESSION TIMER & GENTLE FADE-OUT ---
  const [targetMinutes, setTargetMinutes] = useState<number>(0); // 0 = Open
  const [sessionSec, setSessionSec] = useState<number>(0);
  const [sessionCompletedNotice, setSessionCompletedNotice] = useState<string | null>(null);
  const [completedBreaths, setCompletedBreaths] = useState<number>(0);
  const prevStdPhaseRef = useRef<BreathPhase>(pacerState.phase);

  // --- LIVE HRV-ADAPTIVE BIOFEEDBACK AUTO-PACING ---
  const [biofeedbackOn, setBiofeedbackOn] = useState<boolean>(false);
  const [biofeedbackNote, setBiofeedbackNote] = useState<string>('Ready');
  const bioRef = useRef({
    epochBreaths: 0,
    cohSamples: [] as number[],
    prevMeanCoh: 0,
    nudgeDir: 1 as 1 | -1
  });

  // --- LEHRER & VASCHILLO RESONANT-FREQUENCY BIOFEEDBACK PANEL ---
  const [lehrerOpen, setLehrerOpen] = useState<boolean>(true);
  const [lehrerSpecSnap, setLehrerSpecSnap] = useState<{ f: number; p: number }[]>([]);
  const lehrerSpecLatestRef = useRef<{ f: number; p: number }[]>(spectrum);
  lehrerSpecLatestRef.current = spectrum;
  useEffect(() => {
    setLehrerSpecSnap(lehrerSpecLatestRef.current);
    const idTimer = window.setInterval(() => {
      setLehrerSpecSnap(lehrerSpecLatestRef.current);
    }, 1000);
    return () => window.clearInterval(idTimer);
  }, []);

  const lehrerRef = useRef({ rrIntervals, lehrerSpecSnap, pacerState, breathConfig, isDarkMode, isPacerRunning });
  lehrerRef.current = { rrIntervals, lehrerSpecSnap, pacerState, breathConfig, isDarkMode, isPacerRunning };

  const drawLehrerPanel = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const {
      rrIntervals: rrs,
      lehrerSpecSnap: spec,
      pacerState: ps,
      breathConfig: cfg,
      isDarkMode: dark
    } = lehrerRef.current;

    ctx.clearRect(0, 0, width, height);
    const padL = 34;
    const padR = 12;
    const padT = 16;
    const gap = 18;
    const padB = 18;
    const plotW = Math.max(10, width - padL - padR);
    const topH = Math.max(40, (height - padT - padB - gap) * 0.58);
    const botTop = padT + topH + gap;
    const botH = Math.max(30, height - botTop - padB);

    const muted = dark ? '#64748b' : '#64748b';
    const grid = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';

    // --- TOP: Synchronized Cardiotachometer + Asymmetric Resp Phase + Early-Expiration Baroreflex Gate ---
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, topH);

    const cycleSec = Math.max(4, cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut);
    const windowSec = 30;
    const inhaleFrac = cfg.inhale / cycleSec;
    const holdInFrac = cfg.holdIn / cycleSec;
    const exhaleFrac = cfg.exhale / cycleSec;

    // Shade early-expiration baroreflex gating windows (first 40% of each exhale phase)
    const nowPhaseOffset = ps.totalProgress * cycleSec;
    const numSteps = 120;
    ctx.beginPath();
    for (let i = 0; i <= numSteps; i++) {
      const frac = i / numSteps;
      const tAgo = (1 - frac) * windowSec;
      let cyclePos = ((nowPhaseOffset - tAgo) % cycleSec + cycleSec) % cycleSec;
      const phaseFrac = cyclePos / cycleSec;
      let lung = 0;
      if (phaseFrac < inhaleFrac) {
        lung = 0.5 - 0.5 * Math.cos(Math.PI * (phaseFrac / Math.max(0.01, inhaleFrac)));
      } else if (phaseFrac < inhaleFrac + holdInFrac) {
        lung = 1;
      } else if (phaseFrac < inhaleFrac + holdInFrac + exhaleFrac) {
        const exP = (phaseFrac - inhaleFrac - holdInFrac) / Math.max(0.01, exhaleFrac);
        lung = 0.5 + 0.5 * Math.cos(Math.PI * exP);
        if (exP >= 0 && exP <= 0.42) {
          const gx = padL + frac * plotW;
          ctx.fillStyle = dark ? 'rgba(45,212,191,0.07)' : 'rgba(13,148,136,0.08)';
          ctx.fillRect(gx, padT + 1, plotW / numSteps + 0.8, topH - 2);
        }
      } else {
        lung = 0;
      }
      const x = padL + frac * plotW;
      const y = padT + topH - (0.12 + lung * 0.76) * topH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = dark ? 'rgba(56,189,248,0.55)' : 'rgba(2,132,199,0.55)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Cardiotachometer (beat-to-beat instantaneous HR)
    const cleanRr = rrs.filter(r => r >= 320 && r <= 1800).slice(-60);
    if (cleanRr.length >= 3) {
      let acc = 0;
      const pts: { t: number; hr: number }[] = [];
      for (let i = cleanRr.length - 1; i >= 0; i--) {
        const hr = 60000 / cleanRr[i];
        pts.unshift({ t: -acc, hr });
        acc += cleanRr[i] / 1000;
        if (acc > windowSec) break;
      }
      const hrs = pts.map(p => p.hr);
      const minHr = Math.min(...hrs) - 2;
      const maxHr = Math.max(...hrs) + 2;
      const span = Math.max(8, maxHr - minHr);
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const x = padL + ((windowSec + p.t) / windowSec) * plotW;
        const y = padT + topH - ((p.hr - minHr) / span) * topH;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(maxHr)}`, padL - 4, padT + 8);
      ctx.fillText(`${Math.round(minHr)}`, padL - 4, padT + topH);
    } else {
      ctx.fillStyle = muted;
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Awaiting beat-to-beat cardiotachometer…', padL + plotW / 2, padT + topH / 2 + 3);
    }

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '9px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Cardiotachometer (teal) · Asymmetric breath phase (dashed) · Early-expiration baroreflex gate (shaded)', padL + 3, padT - 4);

    // --- BOTTOM: 1-Second Updating 0.005–0.40 Hz Moving Spectrum ---
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, botTop, plotW, botH);

    const fMin = 0.005;
    const fMax = 0.4;
    const mapFx = (f: number) => padL + ((Math.max(fMin, Math.min(fMax, f)) - fMin) / (fMax - fMin)) * plotW;

    // 0.10 Hz Lehrer resonance target marker
    const x010 = mapFx(0.1);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(251,191,36,0.7)';
    ctx.beginPath();
    ctx.moveTo(x010, botTop);
    ctx.lineTo(x010, botTop + botH);
    ctx.stroke();
    ctx.restore();

    const bandSpec = spec.filter(pt => pt.f >= fMin && pt.f <= fMax);
    if (bandSpec.length >= 2) {
      let maxP = 1e-6;
      let peakF = 0.1;
      for (const pt of bandSpec) {
        if (pt.p > maxP) {
          maxP = pt.p;
          peakF = pt.f;
        }
      }
      ctx.beginPath();
      bandSpec.forEach((pt, idx) => {
        const x = mapFx(pt.f);
        const y = botTop + botH - (pt.p / maxP) * (botH - 6);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.lineTo(mapFx(bandSpec[bandSpec.length - 1].f), botTop + botH);
      ctx.lineTo(mapFx(bandSpec[0].f), botTop + botH);
      ctx.closePath();
      ctx.fillStyle = dark ? 'rgba(56,189,248,0.16)' : 'rgba(2,132,199,0.14)';
      ctx.fill();

      ctx.fillStyle = '#fbbf24';
      ctx.font = '9px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`Peak ${peakF.toFixed(3)} Hz (${(peakF * 60).toFixed(1)} br/m)`, width - padR - 4, botTop + 11);
    }

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '9px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('1s Moving Spectrum (0.005–0.40 Hz) · Gold line = 0.10 Hz RF target', padL + 3, botTop - 4);
    ctx.textAlign = 'center';
    [0.04, 0.1, 0.15, 0.25, 0.4].forEach(f => {
      ctx.fillText(`${f.toFixed(2)}`, mapFx(f), height - 4);
    });
    ctx.textAlign = 'left';
  }, []);

  // --- COMPOSER & NAMED ROUTINES STATE ---
  const [blocks, setBlocks] = useState<BreathBlock[]>(() => {
    const loaded = loadJsonStorage<BreathBlock[]>(COMPOSER_STORAGE_KEY, INITIAL_BLOCKS);
    return Array.isArray(loaded) && loaded.length > 0 ? loaded : INITIAL_BLOCKS;
  });
  const [savedRoutines, setSavedRoutines] = useState<SavedBreathRoutine[]>(() =>
    loadJsonStorage<SavedBreathRoutine[]>(ROUTINES_STORAGE_KEY, [])
  );
  const [routineNameInput, setRoutineNameInput] = useState<string>('');
  const [showRoutineLibrary, setShowRoutineLibrary] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [undoStack, setUndoStack] = useState<BreathBlock[][]>([]);
  const [selectedType, setSelectedType] = useState<BreathType>('INHALE');
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [isComposerPlaying, setIsComposerPlaying] = useState<boolean>(false);
  const [composerPlayhead, setComposerPlayhead] = useState<number>(0);

  // --- GOLDEN CADUCEUS STATE ---
  const [goldenPhase, setGoldenPhase] = useState<GoldenPhase>('IDLE');
  const [goldenDirection, setGoldenDirection] = useState<GoldenDirection>('HOURGLASS');
  const [goldenIeMode, setGoldenIeMode] = useState<GoldenIEMode>('1:1');
  const [stillPointSec, setStillPointSec] = useState<number>(5);
  const [startFib, setStartFib] = useState<number>(13);
  const [measuredSeedSec, setMeasuredSeedSec] = useState<number | null>(null);
  const [isLooping, setIsLooping] = useState<boolean>(false);
  const [activeStepIdx, setActiveStepIdx] = useState<number>(-1);
  const [breathIndex, setBreathIndex] = useState<number>(0);

  // --- WIM HOF / BREATH-HOLD RETENTION STATE ---
  const [retPhase, setRetPhase] = useState<RetentionPhase>('IDLE');
  const [retChargeTarget, setRetChargeTarget] = useState<number>(30);
  const [retChargePaceSec, setRetChargePaceSec] = useState<number>(2.6); // full in+out cycle
  const [retRecoveryHoldSec, setRetRecoveryHoldSec] = useState<number>(15);
  const [retBreathCount, setRetBreathCount] = useState<number>(0);
  const [retRoundNum, setRetRoundNum] = useState<number>(1);
  const [retHoldElapsedSec, setRetHoldElapsedSec] = useState<number>(0);
  const [retentionLogs, setRetentionLogs] = useState<RetentionRoundRecord[]>(() =>
    loadJsonStorage<RetentionRoundRecord[]>(RETENTION_STORAGE_KEY, [])
  );

  // Remember non-zero tone/chime volumes for 1-click mute toggles
  const lastToneVolRef = useRef<number>(0.28);
  const lastChimeVolRef = useRef<number>(0.6);

  // Persist Composer blocks, saved routines, and retention logs
  useEffect(() => {
    try {
      window.localStorage.setItem(COMPOSER_STORAGE_KEY, JSON.stringify(blocks));
    } catch {
      // Ignore storage quota issues
    }
  }, [blocks]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ROUTINES_STORAGE_KEY, JSON.stringify(savedRoutines));
    } catch {
      // Ignore
    }
  }, [savedRoutines]);

  useEffect(() => {
    try {
      window.localStorage.setItem(RETENTION_STORAGE_KEY, JSON.stringify(retentionLogs));
    } catch {
      // Ignore
    }
  }, [retentionLogs]);

  const effectiveCaduceusSeed = measuredSeedSec ?? startFib;
  const caduceusSteps = useMemo(
    () => buildCaduceusSteps(effectiveCaduceusSeed, goldenDirection, goldenIeMode, stillPointSec),
    [effectiveCaduceusSeed, goldenDirection, goldenIeMode, stillPointSec]
  );

  const totalCaduceusSec = useMemo(
    () =>
      caduceusSteps.reduce(
        (sum, s) => sum + (s.kind === 'STILL' ? s.stillSec : s.inhaleSec + s.exhaleSec),
        0
      ),
    [caduceusSteps]
  );

  const bestRetentionSec = useMemo(
    () => retentionLogs.reduce((best, r) => Math.max(best, r.holdSec), 0),
    [retentionLogs]
  );

  // Refs for stable headless 60fps / 20fps loops
  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;
  const breathConfigRef = useRef(breathConfig);
  breathConfigRef.current = breathConfig;
  const audioConfigRef = useRef(audioConfig);
  audioConfigRef.current = audioConfig;
  const audioEnabledRef = useRef(audioEnabled);
  audioEnabledRef.current = audioEnabled;
  const isDarkModeRef = useRef(isDarkMode);
  isDarkModeRef.current = isDarkMode;
  const isIntuitiveRef = useRef(isIntuitive);
  isIntuitiveRef.current = isIntuitive;
  const coherenceRef = useRef(coherenceScore);
  coherenceRef.current = coherenceScore;
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const studioModeRef = useRef(studioMode);
  studioModeRef.current = studioMode;
  const isPacerRunningRef = useRef(isPacerRunning);
  isPacerRunningRef.current = isPacerRunning;
  const isComposerPlayingRef = useRef(isComposerPlaying);
  isComposerPlayingRef.current = isComposerPlaying;
  const isLoopingRef = useRef(isLooping);
  isLoopingRef.current = isLooping;
  const goldenDirectionRef = useRef(goldenDirection);
  goldenDirectionRef.current = goldenDirection;
  const goldenIeModeRef = useRef(goldenIeMode);
  goldenIeModeRef.current = goldenIeMode;
  const stillPointSecRef = useRef(stillPointSec);
  stillPointSecRef.current = stillPointSec;
  const caduceusStepsRef = useRef(caduceusSteps);
  caduceusStepsRef.current = caduceusSteps;
  const retConfigRef = useRef({
    chargeTarget: retChargeTarget,
    chargePaceSec: retChargePaceSec,
    recoveryHoldSec: retRecoveryHoldSec,
    roundNum: retRoundNum
  });
  retConfigRef.current = {
    chargeTarget: retChargeTarget,
    chargePaceSec: retChargePaceSec,
    recoveryHoldSec: retRecoveryHoldSec,
    roundNum: retRoundNum
  };

  // Shared live visual state updated by headless engine (read by BOTH CanvasStage AND Dock Pill!)
  const liveVisualRef = useRef({
    phaseLabel: 'Ready',
    targetScale: 0.45,
    countdownText: '0.0 s',
    subCaption: '6.0 BPM',
    accentHex: '#06b6d4',
    cycleFrac: 0,
    progress: 0
  });

  const engineRef = useRef({
    composerStartMs: 0,
    composerTimeSec: 0,
    goldenPhase: 'IDLE' as GoldenPhase,
    goldenStartMs: 0,
    goldenDuration: 0,
    goldenBreathCount: 0,
    goldenStepIdx: -1,
    goldenSteps: [] as CaduceusStep[],
    retPhase: 'IDLE' as RetentionPhase,
    retStartMs: 0,
    retBreathNum: 0,
    retHoldSec: 0,
    lastUiSyncMs: 0
  });

  const orbAnimRef = useRef({
    scale: 0.45,
    scaleVel: 0,
    r: 6,
    g: 182,
    b: 212,
    coherenceGlow: 0
  });

  const isAnyRunning =
    (studioMode === 'STANDARD' && isPacerRunning) ||
    (studioMode === 'COMPOSER' && isComposerPlaying) ||
    (studioMode === 'CADUCEUS' && goldenPhase !== 'IDLE') ||
    (studioMode === 'RETENTION' && retPhase !== 'IDLE');

  const stopAllLocalEngines = useCallback(() => {
    setIsComposerPlaying(false);
    setComposerPlayhead(0);
    engineRef.current.composerTimeSec = 0;
    engineRef.current.goldenPhase = 'IDLE';
    engineRef.current.goldenStepIdx = -1;
    engineRef.current.retPhase = 'IDLE';
    engineRef.current.retBreathNum = 0;
    engineRef.current.retHoldSec = 0;
    setGoldenPhase('IDLE');
    setActiveStepIdx(-1);
    setBreathIndex(0);
    setRetPhase('IDLE');
    setRetBreathCount(0);
    setRetHoldElapsedSec(0);
    if (!isPacerRunningRef.current) {
      breathAudioEngine.stop();
    }
  }, []);

  // Register with AudioArbiter & clean up dock bridge on unmount
  useEffect(() => {
    const unregister = audioArbiter.register('breath_studio', 'PACER', () => {
      stopAllLocalEngines();
      stopPacer();
      breathAudioEngine.stop();
    });
    return () => {
      unregister();
      breathSessionBridge.publish(null);
    };
  }, [stopAllLocalEngines, stopPacer]);

  // Keep shared breathAudioEngine started for Composer / Caduceus / Retention
  useEffect(() => {
    const localActive = isComposerPlaying || goldenPhase !== 'IDLE' || retPhase !== 'IDLE';
    if (localActive && audioEnabled && isPowered) {
      breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
    } else if (!localActive && !isPacerRunning) {
      breathAudioEngine.stop();
    }
  }, [audioEnabled, isPowered, isComposerPlaying, goldenPhase, retPhase, isPacerRunning]);

  // --- SESSION TIMER + 8-SECOND GENTLE FADE-OUT + CLOSING TIBETAN BOWL ---
  const sessionTargetSec = targetMinutes > 0 ? targetMinutes * 60 : null;
  const sessionRemainingSec =
    sessionTargetSec !== null ? Math.max(0, sessionTargetSec - sessionSec) : null;

  useEffect(() => {
    if (!isAnyRunning) {
      setSessionSec(0);
      setCompletedBreaths(0);
      breathAudioEngine.setSessionFade(1.0);
      return;
    }
    setSessionCompletedNotice(null);
    const timer = window.setInterval(() => {
      setSessionSec(s => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isAnyRunning]);

  useEffect(() => {
    if (!isAnyRunning || sessionTargetSec === null) {
      breathAudioEngine.setSessionFade(1.0);
      return;
    }
    const remaining = sessionTargetSec - sessionSec;
    if (remaining <= 8 && remaining > 0) {
      breathAudioEngine.setSessionFade(Math.max(0.02, remaining / 8));
    } else if (remaining <= 0) {
      if (audioEnabledRef.current) {
        breathAudioEngine.playClosingBowl(audioConfigRef.current);
      }
      stopAllLocalEngines();
      stopPacer();
      breathAudioEngine.stop();
      setSessionCompletedNotice(`${targetMinutes}-min session complete`);
    } else {
      breathAudioEngine.setSessionFade(1.0);
    }
  }, [sessionSec, sessionTargetSec, isAnyRunning, targetMinutes, stopAllLocalEngines, stopPacer]);

  // --- LIVE HRV BIOFEEDBACK AUTO-PACING (Standard Pacer) ---
  useEffect(() => {
    if (!isPacerRunning || studioMode !== 'STANDARD') {
      prevStdPhaseRef.current = pacerState.phase;
      bioRef.current.epochBreaths = 0;
      bioRef.current.cohSamples = [];
      return;
    }

    if (biofeedbackOn && coherenceScore > 0) {
      bioRef.current.cohSamples.push(coherenceScore);
      if (bioRef.current.cohSamples.length > 40) bioRef.current.cohSamples.shift();
    }

    if (prevStdPhaseRef.current !== 'Inhale' && pacerState.phase === 'Inhale') {
      setCompletedBreaths(n => n + 1);

      if (biofeedbackOn && coherenceScore > 0) {
        bioRef.current.epochBreaths += 1;
        // Evaluate every 2 full breath cycles (~20s) to give RSA baroreflex loop time to respond
        if (bioRef.current.epochBreaths >= 2) {
          const samples = bioRef.current.cohSamples;
          const meanCoh =
            samples.length > 0 ? samples.reduce((a, b) => a + b, 0) / samples.length : coherenceScore;
          const prev = bioRef.current.prevMeanCoh;
          const curCfg = breathConfigRef.current;
          const curCycle = curCfg.inhale + curCfg.holdIn + curCfg.exhale + curCfg.holdOut;

          if (prev > 0) {
            const delta = meanCoh - prev;
            if (Math.abs(delta) < 1.5 && meanCoh >= 72) {
              setBiofeedbackNote(`Locked · ${Math.round(meanCoh)}% Coh`);
            } else {
              if (delta < -1.0) {
                bioRef.current.nudgeDir = bioRef.current.nudgeDir === 1 ? -1 : 1;
              }
              const step = 0.25 * bioRef.current.nudgeDir;
              const nextCycle = curCycle + step * 2;
              // Keep safely within physiological baroreflex sweet spot (9.2s – 13.4s => 4.5–6.5 BPM)
              if (nextCycle >= 9.2 && nextCycle <= 13.4) {
                setBreathConfig(c => ({
                  ...c,
                  inhale: Math.max(3.5, Math.min(7.0, roundQuarter(c.inhale + step))),
                  exhale: Math.max(4.0, Math.min(8.0, roundQuarter(c.exhale + step)))
                }));
                setBiofeedbackNote(
                  delta >= 0
                    ? `Climbing (+${delta.toFixed(1)}% Coh)`
                    : `Exploring ${bioRef.current.nudgeDir > 0 ? 'slower' : 'faster'}`
                );
              } else {
                bioRef.current.nudgeDir = bioRef.current.nudgeDir === 1 ? -1 : 1;
                setBiofeedbackNote(`Sweet-spot bound (${Math.round(meanCoh)}%)`);
              }
            }
          } else {
            setBiofeedbackNote(`Baseline ${Math.round(meanCoh)}% Coh`);
          }
          bioRef.current.prevMeanCoh = meanCoh;
          bioRef.current.epochBreaths = 0;
          bioRef.current.cohSamples = [];
        }
      }
    }
    prevStdPhaseRef.current = pacerState.phase;
  }, [pacerState.phase, isPacerRunning, studioMode, biofeedbackOn, coherenceScore, setBreathConfig]);

  // --- STANDARD HELPERS ---
  const cycleSeconds =
    breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut;
  const targetBpm = cycleSeconds > 0 ? 60 / cycleSeconds : 6.0;
  const ieRatio = breathConfig.inhale > 0 ? breathConfig.exhale / breathConfig.inhale : 1.0;
  const inSweetSpot = targetBpm >= 4.5 && targetBpm <= 6.5;

  const activePresetId = useMemo(() => {
    const found = STANDARD_PRESETS.find(
      p =>
        Math.abs(p.inhale - breathConfig.inhale) < 0.05 &&
        Math.abs(p.holdIn - breathConfig.holdIn) < 0.05 &&
        Math.abs(p.exhale - breathConfig.exhale) < 0.05 &&
        Math.abs(p.holdOut - breathConfig.holdOut) < 0.05
    );
    return found?.id ?? null;
  }, [breathConfig]);

  const syncToResonantFreq = () => {
    const halfCycle = Math.round(((60 / Math.max(4, Math.min(8, resonantFreq))) / 2) * 2) / 2;
    setBreathConfig({ inhale: halfCycle, holdIn: 0, exhale: halfCycle, holdOut: 0 });
  };

  // --- MODE SWITCHING ---
  const handleModeSwitch = (nextMode: StudioMode) => {
    stopAllLocalEngines();
    stopPacer();
    setStudioMode(nextMode);
  };

  // --- SEND TO COMPOSER (from Standard OR Caduceus!) ---
  const sendStandardToComposer = () => {
    stopAllLocalEngines();
    stopPacer();
    const next: BreathBlock[] = [];
    let t = 0;
    for (let i = 0; i < 2; i++) {
      if (breathConfig.inhale > 0) {
        next.push({ id: `std_i_${i}_${Date.now()}`, type: 'INHALE', startTime: roundHalf(t), duration: roundHalf(breathConfig.inhale) });
        t += roundHalf(breathConfig.inhale);
      }
      if (breathConfig.holdIn > 0) {
        next.push({ id: `std_hf_${i}_${Date.now()}`, type: 'HOLD_FULL', startTime: roundHalf(t), duration: roundHalf(breathConfig.holdIn) });
        t += roundHalf(breathConfig.holdIn);
      }
      if (breathConfig.exhale > 0) {
        next.push({ id: `std_e_${i}_${Date.now()}`, type: 'EXHALE', startTime: roundHalf(t), duration: roundHalf(breathConfig.exhale) });
        t += roundHalf(breathConfig.exhale);
      }
      if (breathConfig.holdOut > 0) {
        next.push({ id: `std_he_${i}_${Date.now()}`, type: 'HOLD_EMPTY', startTime: roundHalf(t), duration: roundHalf(breathConfig.holdOut) });
        t += roundHalf(breathConfig.holdOut);
      }
    }
    commitBlocks(() => next);
    setStudioMode('COMPOSER');
  };

  const sendCaduceusToComposer = () => {
    stopAllLocalEngines();
    stopPacer();
    const next: BreathBlock[] = [];
    let t = 0;
    caduceusSteps.forEach((step, idx) => {
      if (step.kind === 'STILL') {
        const d = Math.max(0.5, roundHalf(step.stillSec));
        next.push({ id: `cad_st_${idx}_${Date.now()}`, type: 'HOLD_EMPTY', startTime: roundHalf(t), duration: d });
        t += d;
      } else {
        const inD = Math.max(0.5, roundHalf(step.inhaleSec));
        const exD = Math.max(0.5, roundHalf(step.exhaleSec));
        next.push({ id: `cad_in_${idx}_${Date.now()}`, type: 'INHALE', startTime: roundHalf(t), duration: inD });
        t += inD;
        next.push({ id: `cad_ex_${idx}_${Date.now()}`, type: 'EXHALE', startTime: roundHalf(t), duration: exD });
        t += exD;
      }
    });
    commitBlocks(() => next);
    setStudioMode('COMPOSER');
  };

  // --- COMPOSER INTERACTION ---
  const pushUndoSnapshot = useCallback((snapshot: BreathBlock[]) => {
    setUndoStack(stack => [...stack.slice(-14), snapshot]);
  }, []);

  const commitBlocks = useCallback((updater: (prev: BreathBlock[]) => BreathBlock[]) => {
    setBlocks(prev => {
      const next = updater(prev);
      setUndoStack(stack => [...stack.slice(-14), prev]);
      return next;
    });
  }, []);

  const loopDurationSeconds = useMemo(() => {
    const maxEnd = blocks.reduce((acc, b) => Math.max(acc, b.startTime + b.duration), 0);
    return Math.max(4, roundHalf(maxEnd));
  }, [blocks]);

  const composerStats = useMemo(() => {
    const inhaleCount = blocks.filter(b => b.type === 'INHALE').length;
    const totalInhaleSec = blocks.filter(b => b.type === 'INHALE').reduce((s, b) => s + b.duration, 0);
    const totalExhaleSec = blocks.filter(b => b.type === 'EXHALE').reduce((s, b) => s + b.duration, 0);
    const avgBpm = loopDurationSeconds > 0 && inhaleCount > 0 ? (inhaleCount / loopDurationSeconds) * 60 : 0;
    const ie = totalInhaleSec > 0 ? totalExhaleSec / totalInhaleSec : 1;
    return { inhaleCount, avgBpm, ie };
  }, [blocks, loopDurationSeconds]);

  const selectedBlock = useMemo(
    () => blocks.find(b => b.id === selectedBlockId) ?? null,
    [blocks, selectedBlockId]
  );

  const handleScrubComposer = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(loopDurationSeconds, sec));
      setComposerPlayhead(clamped);
      engineRef.current.composerTimeSec = clamped;
      engineRef.current.composerStartMs = performance.now() - clamped * 1000;
    },
    [loopDurationSeconds]
  );

  const appendBlockToEnd = () => {
    const end = roundHalf(blocks.reduce((acc, b) => Math.max(acc, b.startTime + b.duration), 0));
    const created: BreathBlock = {
      id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type: selectedType,
      startTime: end,
      duration: 4
    };
    commitBlocks(prev => [...prev, created]);
    setSelectedBlockId(created.id);
  };

  const packBlocksGapless = () => {
    commitBlocks(prev => {
      let cursor = 0;
      return [...prev]
        .sort((a, b) => a.startTime - b.startTime)
        .map(b => {
          const packed = { ...b, startTime: roundHalf(cursor) };
          cursor += b.duration;
          return packed;
        });
    });
  };

  const duplicateSequence = () => {
    if (blocks.length === 0) return;
    const end = roundHalf(blocks.reduce((acc, b) => Math.max(acc, b.startTime + b.duration), 0));
    if (end > 90) return;
    commitBlocks(prev => [
      ...prev,
      ...prev.map((b, i) => ({
        ...b,
        id: `dup_${Date.now()}_${i}`,
        startTime: roundHalf(b.startTime + end)
      }))
    ]);
  };

  const undoBlocks = () => {
    setUndoStack(stack => {
      if (stack.length === 0) return stack;
      const last = stack[stack.length - 1];
      setBlocks(last);
      setSelectedBlockId(null);
      return stack.slice(0, -1);
    });
  };

  const adjustSelectedDuration = (delta: number) => {
    if (!selectedBlockId) return;
    commitBlocks(prev => {
      const sorted = [...prev].sort((a, b) => a.startTime - b.startTime);
      const idx = sorted.findIndex(b => b.id === selectedBlockId);
      if (idx < 0) return prev;
      const target = sorted[idx];
      const nextDur = Math.max(SNAP_SEC, Math.min(30, roundHalf(target.duration + delta)));
      const diff = nextDur - target.duration;
      return sorted.map((b, i) => {
        if (i === idx) return { ...b, duration: nextDur };
        if (i > idx && diff > 0) return { ...b, startTime: roundHalf(b.startTime + diff) };
        return b;
      });
    });
  };

  const loadComposerPreset = (preset: 'COHERENT' | 'SIGH' | 'BOX' | '478' | 'RAMP' | 'WIMHOF') => {
    setIsComposerPlaying(false);
    setComposerPlayhead(0);
    setSelectedBlockId(null);
    const next: BreathBlock[] = [];
    let t = 0;

    if (preset === 'COHERENT') {
      for (let i = 0; i < 2; i++) {
        next.push({ id: `coh_i_${i}`, type: 'INHALE', startTime: t, duration: 5.5 });
        t += 5.5;
        next.push({ id: `coh_e_${i}`, type: 'EXHALE', startTime: t, duration: 5.5 });
        t += 5.5;
      }
    } else if (preset === 'SIGH') {
      for (let i = 0; i < 2; i++) {
        next.push({ id: `sigh_i1_${i}`, type: 'INHALE', startTime: t, duration: 2.5 });
        t += 2.5;
        next.push({ id: `sigh_i2_${i}`, type: 'INHALE', startTime: t, duration: 1.5 });
        t += 1.5;
        next.push({ id: `sigh_e_${i}`, type: 'EXHALE', startTime: t, duration: 7.0 });
        t += 7.0;
        next.push({ id: `sigh_h_${i}`, type: 'HOLD_EMPTY', startTime: t, duration: 1.0 });
        t += 1.0;
      }
    } else if (preset === 'WIMHOF') {
      // 10-breath rapid charge preview + 20s empty retention + 15s recovery hold
      for (let i = 0; i < 10; i++) {
        next.push({ id: `wh_i_${i}`, type: 'INHALE', startTime: t, duration: 1.5 });
        t += 1.5;
        next.push({ id: `wh_e_${i}`, type: 'EXHALE', startTime: t, duration: 1.0 });
        t += 1.0;
      }
      next.push({ id: `wh_ret`, type: 'HOLD_EMPTY', startTime: t, duration: 20 });
      t += 20;
      next.push({ id: `wh_rec_in`, type: 'INHALE', startTime: t, duration: 2.5 });
      t += 2.5;
      next.push({ id: `wh_rec_hold`, type: 'HOLD_FULL', startTime: t, duration: 15 });
      t += 15;
      next.push({ id: `wh_rec_out`, type: 'EXHALE', startTime: t, duration: 3 });
    } else if (preset === 'BOX') {
      for (let i = 0; i < 2; i++) {
        next.push({ id: `box_i_${i}`, type: 'INHALE', startTime: t, duration: 4 });
        t += 4;
        next.push({ id: `box_hf_${i}`, type: 'HOLD_FULL', startTime: t, duration: 4 });
        t += 4;
        next.push({ id: `box_e_${i}`, type: 'EXHALE', startTime: t, duration: 4 });
        t += 4;
        next.push({ id: `box_he_${i}`, type: 'HOLD_EMPTY', startTime: t, duration: 4 });
        t += 4;
      }
    } else if (preset === '478') {
      for (let i = 0; i < 2; i++) {
        next.push({ id: `r478_i_${i}`, type: 'INHALE', startTime: t, duration: 4 });
        t += 4;
        next.push({ id: `r478_h_${i}`, type: 'HOLD_FULL', startTime: t, duration: 7 });
        t += 7;
        next.push({ id: `r478_e_${i}`, type: 'EXHALE', startTime: t, duration: 8 });
        t += 8;
      }
    } else {
      const steps: [number, number][] = [
        [4, 4],
        [4, 6],
        [5, 7],
        [5, 8]
      ];
      steps.forEach(([inDur, exDur], i) => {
        next.push({ id: `ramp_i_${i}`, type: 'INHALE', startTime: t, duration: inDur });
        t += inDur;
        next.push({ id: `ramp_e_${i}`, type: 'EXHALE', startTime: t, duration: exDur });
        t += exDur;
      });
    }
    commitBlocks(() => next);
  };

  // --- NAMED SAVED ROUTINES + EXPORT / IMPORT JSON ---
  const handleSaveRoutine = () => {
    const cleanName = routineNameInput.trim();
    if (!cleanName || blocks.length === 0) return;
    const routine: SavedBreathRoutine = {
      id: `rt_${Date.now()}`,
      name: cleanName,
      blocks: blocks.map(b => ({ ...b })),
      createdAt: Date.now()
    };
    setSavedRoutines(prev => [routine, ...prev.slice(0, 19)]);
    setRoutineNameInput('');
  };

  const handleExportRoutinesJson = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      currentTimeline: blocks,
      savedRoutines
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `breath-routines-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportRoutinesJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const validTypes = new Set<BreathType>(['INHALE', 'EXHALE', 'HOLD_FULL', 'HOLD_EMPTY']);
        const sanitizeBlocks = (arr: unknown): BreathBlock[] => {
          if (!Array.isArray(arr)) return [];
          return arr
            .filter(
              (item): item is BreathBlock =>
                item &&
                typeof item === 'object' &&
                validTypes.has(item.type) &&
                typeof item.startTime === 'number' &&
                typeof item.duration === 'number' &&
                item.duration >= 0.5
            )
            .map((b, i) => ({
              id: b.id || `imp_${Date.now()}_${i}`,
              type: b.type,
              startTime: Math.max(0, roundHalf(b.startTime)),
              duration: Math.max(0.5, Math.min(60, roundHalf(b.duration)))
            }));
        };

        if (Array.isArray(parsed)) {
          const imported = sanitizeBlocks(parsed);
          if (imported.length === 0) throw new Error('No valid breath blocks found.');
          commitBlocks(() => imported);
        } else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.currentTimeline)) {
            const imported = sanitizeBlocks(parsed.currentTimeline);
            if (imported.length > 0) commitBlocks(() => imported);
          }
          if (Array.isArray(parsed.savedRoutines)) {
            const routines: SavedBreathRoutine[] = parsed.savedRoutines
              .filter((r: any) => r && typeof r.name === 'string' && Array.isArray(r.blocks))
              .map((r: any, i: number) => ({
                id: `imp_rt_${Date.now()}_${i}`,
                name: r.name.slice(0, 40),
                blocks: sanitizeBlocks(r.blocks),
                createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now()
              }))
              .filter((r: SavedBreathRoutine) => r.blocks.length > 0);
            if (routines.length > 0) {
              setSavedRoutines(prev => [...routines, ...prev].slice(0, 25));
            }
          }
        } else {
          throw new Error('Invalid JSON structure.');
        }
      } catch (err: any) {
        setImportError(err?.message || 'Could not import JSON file.');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const toggleComposerPlayback = useCallback(() => {
    if (isComposerPlayingRef.current) {
      setIsComposerPlaying(false);
      setComposerPlayhead(0);
      breathAudioEngine.stop();
    } else {
      if (blocksRef.current.length === 0) return;
      stopPacer();
      engineRef.current.composerStartMs = performance.now() - engineRef.current.composerTimeSec * 1000;
      setIsComposerPlaying(true);
      if (audioEnabledRef.current) {
        breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
      }
    }
  }, [stopPacer]);

  // DAW Composer keyboard shortcuts: Cmd/Ctrl+Z undo, Space play/pause
  useEffect(() => {
    if (studioMode !== 'COMPOSER' || isMinimized || isPacerDocked || !isPowered) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setUndoStack(stack => {
          if (stack.length === 0) return stack;
          const last = stack[stack.length - 1];
          setBlocks(last);
          setSelectedBlockId(null);
          return stack.slice(0, -1);
        });
      } else if (e.code === 'Space' && tag !== 'BUTTON') {
        e.preventDefault();
        toggleComposerPlayback();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studioMode, isMinimized, isPacerDocked, isPowered, toggleComposerPlayback]);

  // --- GOLDEN CADUCEUS CONTROLS ---
  const handleSelectGoldenDirection = (dir: GoldenDirection) => {
    setGoldenDirection(dir);
    setMeasuredSeedSec(null);
    if (dir === 'UP' && startFib > 8) setStartFib(3);
    else if (dir !== 'UP' && startFib < 5) setStartFib(13);
  };

  const startGoldenCascade = useCallback(
    (customSteps?: CaduceusStep[], startAtPhase: 'INHALE' | 'EXHALE' = 'INHALE') => {
      stopPacer();
      const steps = customSteps ?? caduceusStepsRef.current;
      if (steps.length === 0) return;
      const first = steps[0];
      const now = performance.now();
      engineRef.current.goldenSteps = steps;
      engineRef.current.goldenStepIdx = 0;
      engineRef.current.goldenStartMs = now;
      engineRef.current.goldenBreathCount = first.kind === 'BREATH' ? 1 : 0;

      if (first.kind === 'STILL') {
        engineRef.current.goldenPhase = 'HOLD';
        engineRef.current.goldenDuration = first.stillSec;
        setGoldenPhase('HOLD');
      } else if (startAtPhase === 'EXHALE') {
        engineRef.current.goldenPhase = 'EXHALE';
        engineRef.current.goldenDuration = first.exhaleSec;
        setGoldenPhase('EXHALE');
      } else {
        engineRef.current.goldenPhase = 'INHALE';
        engineRef.current.goldenDuration = first.inhaleSec;
        setGoldenPhase('INHALE');
      }
      setActiveStepIdx(0);
      setBreathIndex(1);
      if (audioEnabledRef.current) {
        breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
      }
    },
    [stopPacer]
  );

  const beginFreestyleInhale = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (engineRef.current.goldenPhase !== 'IDLE') return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    stopPacer();
    const now = performance.now();
    engineRef.current.goldenPhase = 'USER_INHALE';
    engineRef.current.goldenStartMs = now;
    engineRef.current.goldenDuration = 0;
    engineRef.current.goldenBreathCount = 1;
    engineRef.current.goldenStepIdx = 0;
    setGoldenPhase('USER_INHALE');
    setActiveStepIdx(0);
    setBreathIndex(1);
    if (audioEnabledRef.current) {
      breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
    }
  };

  const releaseFreestyleInhale = (e?: React.PointerEvent<HTMLButtonElement>) => {
    if (engineRef.current.goldenPhase !== 'USER_INHALE') return;
    if (e) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    const now = performance.now();
    const measured = roundTenth(
      Math.max(2.0, Math.min(24, (now - engineRef.current.goldenStartMs) / 1000))
    );
    setMeasuredSeedSec(measured);
    const customSteps = buildCaduceusSteps(
      measured,
      goldenDirectionRef.current,
      goldenIeModeRef.current,
      stillPointSecRef.current
    );
    startGoldenCascade(customSteps, 'EXHALE');
  };

  // --- WIM HOF / RETENTION BUILDER CONTROLS ---
  const startRetentionRound = useCallback(() => {
    stopPacer();
    const now = performance.now();
    engineRef.current.retPhase = 'CHARGE_IN';
    engineRef.current.retStartMs = now;
    engineRef.current.retBreathNum = 1;
    engineRef.current.retHoldSec = 0;
    setRetPhase('CHARGE_IN');
    setRetBreathCount(1);
    setRetHoldElapsedSec(0);
    if (audioEnabledRef.current) {
      breathAudioEngine.ensureStarted(audioConfigRef.current.noiseType || 'brown');
    }
  }, [stopPacer]);

  const enterRetentionNow = useCallback(() => {
    if (engineRef.current.retPhase === 'IDLE') return;
    const now = performance.now();
    engineRef.current.retPhase = 'RETENTION';
    engineRef.current.retStartMs = now;
    engineRef.current.retHoldSec = 0;
    setRetPhase('RETENTION');
    setRetHoldElapsedSec(0);
  }, []);

  const triggerRecoveryBreath = useCallback(() => {
    if (engineRef.current.retPhase !== 'RETENTION') return;
    const now = performance.now();
    const held = Math.max(1, Math.round((now - engineRef.current.retStartMs) / 1000));
    engineRef.current.retHoldSec = held;
    engineRef.current.retPhase = 'RECOVERY_IN';
    engineRef.current.retStartMs = now;
    setRetHoldElapsedSec(held);
    setRetPhase('RECOVERY_IN');
  }, []);

  // --- AUDIO QUICK TOGGLES ---
  const isToneOn = (audioConfig.toneVolume ?? 0) > 0.01;
  const isChimeOn = (audioConfig.chimeVolume ?? 0) > 0.01;

  const toggleTone = () => {
    if (isToneOn) {
      lastToneVolRef.current = Math.max(0.15, audioConfig.toneVolume ?? 0.28);
      setAudioConfig(prev => ({ ...prev, toneVolume: 0 }));
    } else {
      setAudioConfig(prev => ({ ...prev, toneVolume: lastToneVolRef.current || 0.28 }));
    }
  };

  const toggleChime = () => {
    if (isChimeOn) {
      lastChimeVolRef.current = Math.max(0.25, audioConfig.chimeVolume ?? 0.6);
      setAudioConfig(prev => ({ ...prev, chimeVolume: 0 }));
    } else {
      setAudioConfig(prev => ({ ...prev, chimeVolume: lastChimeVolRef.current || 0.6 }));
    }
  };

  const selectNoiseColor = (color: NoiseColor) => {
    setAudioConfig(prev => ({ ...prev, noiseType: color }));
    if (color !== 'off' && !audioEnabled) {
      toggleAudio();
    } else if (audioEnabled && isAnyRunning) {
      breathAudioEngine.setNoiseColor(color);
    }
  };

  // --- HEADLESS ENGINE + DOCK PILL BRIDGE (Stays alive even when docked!) ---
  useEffect(() => {
    let rafId = 0;
    let lastTick = 0;

    const stepEngine = (perfNow: number) => {
      rafId = requestAnimationFrame(stepEngine);
      if (perfNow - lastTick < 45) return; // ~22fps headless state + audio driver
      lastTick = perfNow;

      const modeNow = studioModeRef.current;
      const eng = engineRef.current;
      const lv = liveVisualRef.current;

      if (modeNow === 'STANDARD') {
        const ps = pacerStateRef.current;
        const cfg = breathConfigRef.current;
        const cSec = cfg.inhale + cfg.holdIn + cfg.exhale + cfg.holdOut;
        const rate = cSec > 0 ? 60 / cSec : 6;
        const ie = cfg.inhale > 0 ? cfg.exhale / cfg.inhale : 1;

        if (isPacerRunningRef.current) {
          const p = Math.max(0, Math.min(1, ps.progress));
          let scale = 0.45;
          let hex = '#06b6d4';
          if (ps.phase === 'Inhale') {
            scale = 0.30 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.70;
            hex = '#06b6d4';
          } else if (ps.phase === 'Hold (Full)') {
            scale = 1.0;
            hex = '#f59e0b';
          } else if (ps.phase === 'Exhale') {
            scale = 0.30 + (0.5 + 0.5 * Math.cos(Math.PI * p)) * 0.70;
            hex = '#10b981';
          } else {
            scale = 0.30;
            hex = '#a855f7';
          }
          lv.phaseLabel = ps.phase;
          lv.targetScale = scale;
          lv.countdownText = `${Math.max(0, ps.timeLeft).toFixed(1)} s`;
          lv.subCaption = isIntuitiveRef.current
            ? `${rate.toFixed(1)} breaths/min`
            : `${rate.toFixed(1)} BPM · ${(rate / 60).toFixed(3)} Hz`;
          lv.accentHex = hex;
          lv.cycleFrac = Math.max(0, Math.min(1, ps.totalProgress));
          lv.progress = p;
        } else {
          lv.phaseLabel = isIntuitiveRef.current ? 'Ready to Breathe' : 'Ready';
          lv.targetScale = 0.46;
          lv.countdownText = `${cSec.toFixed(1)} s`;
          lv.subCaption = isIntuitiveRef.current
            ? `${rate.toFixed(1)} breaths/min`
            : `${rate.toFixed(1)} BPM · 1:${ie.toFixed(1)} I:E`;
          lv.accentHex = '#06b6d4';
          lv.cycleFrac = 0;
          lv.progress = 0;
        }

        breathSessionBridge.publish({
          mode: 'STANDARD',
          modeLabel: 'Standard',
          isRunning: isPacerRunningRef.current,
          phaseLabel: lv.phaseLabel,
          orbScale: lv.targetScale,
          progress: lv.progress,
          timeText: lv.countdownText,
          metaText: `${rate.toFixed(1)}/m`,
          rateBpm: rate,
          accentHex: lv.accentHex,
          sessionRemainingSec,
          fadeFactor: 1,
          onToggleRun: togglePacer,
          onSetRateBpm: (nextRate: number, startIfStopped?: boolean) => {
            const clamped = Math.max(3.5, Math.min(12, nextRate));
            const cycle = 60 / clamped;
            const inh = Math.round(cycle * 0.42 * 10) / 10;
            const exh = Math.round((cycle - inh) * 10) / 10;
            setBreathConfig(prev => ({
              ...prev,
              inhale: Math.max(1.5, inh),
              holdIn: 0,
              exhale: Math.max(1.5, exh),
              holdOut: 0
            }));
            if (startIfStopped && !isPacerRunningRef.current) {
              togglePacer();
            }
          },
          secondaryAction: null
        });
        return;
      }

      if (modeNow === 'COMPOSER') {
        const curBlocks = blocksRef.current;
        const total = Math.max(4, curBlocks.reduce((a, b) => Math.max(a, b.startTime + b.duration), 0));

        if (isComposerPlayingRef.current && curBlocks.length > 0) {
          const t = ((perfNow - eng.composerStartMs) / 1000) % total;
          eng.composerTimeSec = t;
          if (perfNow - eng.lastUiSyncMs > 70) {
            eng.lastUiSyncMs = perfNow;
            setComposerPlayhead(t);
          }

          const blk = curBlocks.find(b => t >= b.startTime && t < b.startTime + b.duration);
          if (blk) {
            const p = Math.max(0, Math.min(1, (t - blk.startTime) / blk.duration));
            const rem = blk.duration - (t - blk.startTime);
            lv.phaseLabel = BLOCK_META[blk.type].label;
            lv.accentHex = BLOCK_META[blk.type].color;
            lv.countdownText = `${rem.toFixed(1)} s`;
            lv.subCaption = `Loop ${t.toFixed(1)} / ${total.toFixed(1)} s`;
            lv.cycleFrac = t / total;
            lv.progress = p;
            if (blk.type === 'INHALE') lv.targetScale = 0.30 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.70;
            else if (blk.type === 'HOLD_FULL') lv.targetScale = 1.0;
            else if (blk.type === 'EXHALE') lv.targetScale = 0.30 + (0.5 + 0.5 * Math.cos(Math.PI * p)) * 0.70;
            else lv.targetScale = 0.30;

            if (audioEnabledRef.current) {
              breathAudioEngine.update(blk.type, p, audioConfigRef.current);
            }
          } else {
            lv.phaseLabel = 'Rest Gap';
            lv.targetScale = 0.30;
            lv.accentHex = '#64748b';
            lv.countdownText = `${t.toFixed(1)} s`;
            lv.subCaption = `Loop ${total.toFixed(1)} s`;
            lv.cycleFrac = t / total;
            lv.progress = 0;
            if (audioEnabledRef.current) {
              breathAudioEngine.update('IDLE', 0, audioConfigRef.current);
            }
          }
        } else {
          lv.phaseLabel = isIntuitiveRef.current ? 'Custom Rhythm' : 'Composer Idle';
          lv.targetScale = 0.44;
          lv.accentHex = '#06b6d4';
          lv.countdownText = `${total.toFixed(1)} s`;
          lv.subCaption = `${curBlocks.length} blocks`;
          lv.cycleFrac = 0;
          lv.progress = 0;
        }

        breathSessionBridge.publish({
          mode: 'COMPOSER',
          modeLabel: 'Composer',
          isRunning: isComposerPlayingRef.current,
          phaseLabel: lv.phaseLabel,
          orbScale: lv.targetScale,
          progress: lv.progress,
          timeText: lv.countdownText,
          metaText: `Composer · ${total.toFixed(0)}s`,
          accentHex: lv.accentHex,
          sessionRemainingSec,
          fadeFactor: 1,
          onToggleRun: toggleComposerPlayback,
          secondaryAction: null
        });
        return;
      }

      if (modeNow === 'CADUCEUS') {
        const gPhase = eng.goldenPhase;
        const elSec = (perfNow - eng.goldenStartMs) / 1000;

        if (gPhase === 'USER_INHALE') {
          const p = Math.min(1, elSec / 12);
          lv.targetScale = 0.30 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.70;
          lv.phaseLabel = 'Measuring Inhale';
          lv.accentHex = '#06b6d4';
          lv.countdownText = `${elSec.toFixed(1)} s`;
          lv.subCaption = 'Release to begin Φ cascade';
          lv.cycleFrac = p;
          lv.progress = p;
          if (audioEnabledRef.current) {
            breathAudioEngine.update('USER_INHALE', p, audioConfigRef.current);
          }
        } else if (gPhase !== 'IDLE') {
          const steps = eng.goldenSteps;
          const curStep = steps[eng.goldenStepIdx];
          const dur = Math.max(0.5, eng.goldenDuration);
          const p = Math.min(1, elSec / dur);
          const rem = Math.max(0, dur - elSec);
          lv.cycleFrac = steps.length > 0 ? (eng.goldenStepIdx + p) / steps.length : p;
          lv.progress = p;

          if (gPhase === 'INHALE') {
            lv.targetScale = 0.30 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.70;
            lv.phaseLabel = 'Inhale';
            lv.accentHex = '#06b6d4';
          } else if (gPhase === 'EXHALE') {
            lv.targetScale = 0.30 + (0.5 + 0.5 * Math.cos(Math.PI * p)) * 0.70;
            lv.phaseLabel = 'Exhale';
            lv.accentHex = '#10b981';
          } else {
            lv.targetScale = 0.30;
            lv.phaseLabel = 'Still Point';
            lv.accentHex = '#f59e0b';
          }

          lv.countdownText = `${rem.toFixed(1)} s`;
          const legLabel = curStep?.leg === 'STILL' ? 'Zero Point' : curStep?.leg === 'UP' ? '× Φ' : '÷ Φ';
          lv.subCaption = `Step ${eng.goldenStepIdx + 1}/${Math.max(1, steps.length)} · ${legLabel}`;

          if (audioEnabledRef.current) {
            breathAudioEngine.update(gPhase, p, audioConfigRef.current);
          }

          if (elSec >= dur) {
            if (gPhase === 'INHALE' && curStep && curStep.kind === 'BREATH') {
              eng.goldenPhase = 'EXHALE';
              eng.goldenStartMs = perfNow;
              eng.goldenDuration = curStep.exhaleSec;
              setGoldenPhase('EXHALE');
            } else {
              const nextIdx = eng.goldenStepIdx + 1;
              if (nextIdx < steps.length) {
                const nextStep = steps[nextIdx];
                eng.goldenStepIdx = nextIdx;
                eng.goldenStartMs = perfNow;
                setActiveStepIdx(nextIdx);
                if (nextStep.kind === 'STILL') {
                  eng.goldenPhase = 'HOLD';
                  eng.goldenDuration = nextStep.stillSec;
                  setGoldenPhase('HOLD');
                } else {
                  eng.goldenPhase = 'INHALE';
                  eng.goldenDuration = nextStep.inhaleSec;
                  eng.goldenBreathCount += 1;
                  setGoldenPhase('INHALE');
                  setBreathIndex(eng.goldenBreathCount);
                }
              } else if (isLoopingRef.current && steps.length > 0) {
                const first = steps[0];
                eng.goldenStepIdx = 0;
                eng.goldenStartMs = perfNow;
                eng.goldenBreathCount = 1;
                setActiveStepIdx(0);
                setBreathIndex(1);
                if (first.kind === 'STILL') {
                  eng.goldenPhase = 'HOLD';
                  eng.goldenDuration = first.stillSec;
                  setGoldenPhase('HOLD');
                } else {
                  eng.goldenPhase = 'INHALE';
                  eng.goldenDuration = first.inhaleSec;
                  setGoldenPhase('INHALE');
                }
              } else {
                eng.goldenPhase = 'IDLE';
                eng.goldenStepIdx = -1;
                setGoldenPhase('IDLE');
                setActiveStepIdx(-1);
                setBreathIndex(0);
                breathAudioEngine.stop();
              }
            }
          }
        } else {
          lv.phaseLabel = isIntuitiveRef.current ? 'Golden Wave' : 'Caduceus Ready';
          lv.targetScale = 0.45;
          lv.accentHex = '#a855f7';
          lv.countdownText = `${effectiveCaduceusSeed.toFixed(effectiveCaduceusSeed % 1 === 0 ? 0 : 1)} s`;
          lv.subCaption = `${caduceusStepsRef.current.length} steps · Φ = ${PHI.toFixed(3)}`;
          lv.cycleFrac = 0;
          lv.progress = 0;
        }

        breathSessionBridge.publish({
          mode: 'CADUCEUS',
          modeLabel: 'Φ Caduceus',
          isRunning: gPhase !== 'IDLE',
          phaseLabel: lv.phaseLabel,
          orbScale: lv.targetScale,
          progress: lv.progress,
          timeText: lv.countdownText,
          metaText: gPhase !== 'IDLE' ? `Φ ${eng.goldenStepIdx + 1}/${Math.max(1, eng.goldenSteps.length)}` : 'Φ Caduceus',
          accentHex: lv.accentHex,
          sessionRemainingSec,
          fadeFactor: 1,
          onToggleRun: () => {
            if (eng.goldenPhase === 'IDLE') startGoldenCascade();
            else stopAllLocalEngines();
          },
          secondaryAction: null
        });
        return;
      }

      // RETENTION (Wim Hof Charge -> Empty-Lung Hold Stopwatch -> Recovery Hold)
      const rPhase = eng.retPhase;
      const rCfg = retConfigRef.current;
      const elSec = (perfNow - eng.retStartMs) / 1000;

      if (rPhase === 'CHARGE_IN') {
        const dur = rCfg.chargePaceSec * 0.56;
        const p = Math.min(1, elSec / dur);
        lv.phaseLabel = `Charge In`;
        lv.targetScale = 0.32 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.68;
        lv.accentHex = '#06b6d4';
        lv.countdownText = `${eng.retBreathNum} / ${rCfg.chargeTarget}`;
        lv.subCaption = `Round ${rCfg.roundNum} · Deep nasal/mouth charge`;
        lv.cycleFrac = eng.retBreathNum / Math.max(1, rCfg.chargeTarget);
        lv.progress = p;
        if (audioEnabledRef.current) breathAudioEngine.update('CHARGE_IN', p, audioConfigRef.current);

        if (elSec >= dur) {
          eng.retPhase = 'CHARGE_OUT';
          eng.retStartMs = perfNow;
          setRetPhase('CHARGE_OUT');
        }
      } else if (rPhase === 'CHARGE_OUT') {
        const dur = rCfg.chargePaceSec * 0.44;
        const p = Math.min(1, elSec / dur);
        lv.phaseLabel = `Let Go`;
        lv.targetScale = 0.36 + (0.5 + 0.5 * Math.cos(Math.PI * p)) * 0.64;
        lv.accentHex = '#10b981';
        lv.countdownText = `${eng.retBreathNum} / ${rCfg.chargeTarget}`;
        lv.subCaption = `Round ${rCfg.roundNum} · Relax exhale`;
        lv.cycleFrac = eng.retBreathNum / Math.max(1, rCfg.chargeTarget);
        lv.progress = p;
        if (audioEnabledRef.current) breathAudioEngine.update('CHARGE_OUT', p, audioConfigRef.current);

        if (elSec >= dur) {
          if (eng.retBreathNum >= rCfg.chargeTarget) {
            eng.retPhase = 'RETENTION';
            eng.retStartMs = perfNow;
            eng.retHoldSec = 0;
            setRetPhase('RETENTION');
            setRetHoldElapsedSec(0);
          } else {
            eng.retBreathNum += 1;
            eng.retPhase = 'CHARGE_IN';
            eng.retStartMs = perfNow;
            setRetBreathCount(eng.retBreathNum);
            setRetPhase('CHARGE_IN');
          }
        }
      } else if (rPhase === 'RETENTION') {
        const held = Math.floor(elSec);
        if (perfNow - eng.lastUiSyncMs > 200) {
          eng.lastUiSyncMs = perfNow;
          setRetHoldElapsedSec(held);
        }
        lv.phaseLabel = 'Empty Hold';
        lv.targetScale = 0.30;
        lv.accentHex = '#a855f7';
        lv.countdownText = formatTimer(elSec);
        lv.subCaption = `Round ${rCfg.roundNum} · Tap Recovery when ready`;
        lv.cycleFrac = Math.min(1, elSec / 180);
        lv.progress = (elSec % 60) / 60;
        if (audioEnabledRef.current) breathAudioEngine.update('RETENTION', 0, audioConfigRef.current);
      } else if (rPhase === 'RECOVERY_IN') {
        const dur = 2.6;
        const p = Math.min(1, elSec / dur);
        lv.phaseLabel = 'Recovery Inhale';
        lv.targetScale = 0.30 + (0.5 - 0.5 * Math.cos(Math.PI * p)) * 0.70;
        lv.accentHex = '#06b6d4';
        lv.countdownText = `${Math.max(0, dur - elSec).toFixed(1)} s`;
        lv.subCaption = 'Fill lungs fully';
        lv.cycleFrac = p;
        lv.progress = p;
        if (audioEnabledRef.current) breathAudioEngine.update('RECOVERY_IN', p, audioConfigRef.current);

        if (elSec >= dur) {
          eng.retPhase = 'RECOVERY_HOLD';
          eng.retStartMs = perfNow;
          setRetPhase('RECOVERY_HOLD');
        }
      } else if (rPhase === 'RECOVERY_HOLD') {
        const dur = rCfg.recoveryHoldSec;
        const p = Math.min(1, elSec / dur);
        const rem = Math.max(0, dur - elSec);
        lv.phaseLabel = 'Recovery Hold';
        lv.targetScale = 1.0;
        lv.accentHex = '#f59e0b';
        lv.countdownText = `${rem.toFixed(1)} s`;
        lv.subCaption = `Hold full · Held ${formatTimer(eng.retHoldSec)}`;
        lv.cycleFrac = p;
        lv.progress = p;
        if (audioEnabledRef.current) breathAudioEngine.update('RECOVERY_HOLD', p, audioConfigRef.current);

        if (elSec >= dur) {
          const rec: RetentionRoundRecord = {
            id: `ret_${Date.now()}`,
            round: rCfg.roundNum,
            chargeBreaths: Math.max(1, eng.retBreathNum),
            holdSec: eng.retHoldSec,
            recoverySec: dur,
            timestamp: Date.now()
          };
          setRetentionLogs(prev => [rec, ...prev.slice(0, 19)]);
          setRetRoundNum(r => r + 1);
          if (audioEnabledRef.current) breathAudioEngine.playClosingBowl(audioConfigRef.current);
          eng.retPhase = 'IDLE';
          setRetPhase('IDLE');
          breathAudioEngine.stop();
        }
      } else {
        lv.phaseLabel = 'Retention Ready';
        lv.targetScale = 0.45;
        lv.accentHex = '#f97316';
        lv.countdownText = `${rCfg.chargeTarget} br`;
        lv.subCaption = `Round ${rCfg.roundNum} · Charge → Hold → ${rCfg.recoveryHoldSec}s`;
        lv.cycleFrac = 0;
        lv.progress = 0;
      }

      breathSessionBridge.publish({
        mode: 'RETENTION',
        modeLabel: 'Retention',
        isRunning: rPhase !== 'IDLE',
        phaseLabel: lv.phaseLabel,
        orbScale: lv.targetScale,
        progress: lv.progress,
        timeText: lv.countdownText,
        metaText: rPhase !== 'IDLE' ? `R${rCfg.roundNum} · ${rPhase === 'RETENTION' ? 'Hold' : `${eng.retBreathNum}/${rCfg.chargeTarget}`}` : 'Retention',
        accentHex: lv.accentHex,
        sessionRemainingSec,
        fadeFactor: 1,
        onToggleRun: () => {
          if (eng.retPhase === 'IDLE') startRetentionRound();
          else stopAllLocalEngines();
        },
        secondaryAction:
          rPhase === 'RETENTION'
            ? { label: 'Recover', onClick: triggerRecoveryBreath }
            : null
      });
    };

    rafId = requestAnimationFrame(stepEngine);
    return () => cancelAnimationFrame(rafId);
  }, [
    sessionRemainingSec,
    effectiveCaduceusSeed,
    togglePacer,
    toggleComposerPlayback,
    startGoldenCascade,
    stopAllLocalEngines,
    startRetentionRound,
    triggerRecoveryBreath
  ]);

  // --- SUPERFLUID 60 FPS COSINE-EASED BREATH ORB RENDERER (pure visual consumer!) ---
  const drawBreathOrb = useCallback(({ ctx, width, height, elapsed, dt }: CanvasDrawContext) => {
    const dark = isDarkModeRef.current;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));
    const modeNow = studioModeRef.current;
    const anim = orbAnimRef.current;
    const lv = liveVisualRef.current;

    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height * 0.48;
    const maxR = Math.min(width, height) * 0.36;
    const minR = maxR * 0.30;

    const isIdle =
      (modeNow === 'STANDARD' && !isPacerRunningRef.current) ||
      (modeNow === 'COMPOSER' && !isComposerPlayingRef.current) ||
      (modeNow === 'CADUCEUS' && engineRef.current.goldenPhase === 'IDLE') ||
      (modeNow === 'RETENTION' && engineRef.current.retPhase === 'IDLE');

    const targetScale = isIdle
      ? lv.targetScale + Math.sin(elapsed * 1.1) * 0.03
      : lv.targetScale;

    // Critically-damped spring for liquid-smooth 60fps expansion/contraction
    const omega = 9.0;
    const acc = omega * omega * (targetScale - anim.scale) - 2 * omega * anim.scaleVel;
    anim.scaleVel += acc * safeDt;
    anim.scale = Math.max(0.24, Math.min(1.06, anim.scale + anim.scaleVel * safeDt));

    // Smooth RGB color crossfade
    const [tr, tg, tb] = hexToRgb(lv.accentHex);
    const colEase = 1 - Math.exp(-5.0 * safeDt);
    anim.r += (tr - anim.r) * colEase;
    anim.g += (tg - anim.g) * colEase;
    anim.b += (tb - anim.b) * colEase;
    const rc = Math.round(anim.r);
    const gc = Math.round(anim.g);
    const bc = Math.round(anim.b);
    const colRgb = `rgb(${rc}, ${gc}, ${bc})`;

    const targetCohGlow = Math.max(0, Math.min(1, (coherenceRef.current - 55) / 35));
    anim.coherenceGlow += (targetCohGlow - anim.coherenceGlow) * (1 - Math.exp(-2.5 * safeDt));

    // Outer calibration + cycle progress ring
    const ringColor = dark ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.12)';
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR + 6, 0, Math.PI * 2);
    ctx.stroke();

    if (lv.cycleFrac > 0.002) {
      ctx.beginPath();
      ctx.arc(cx, cy, maxR + 6, -Math.PI / 2, -Math.PI / 2 + lv.cycleFrac * Math.PI * 2);
      ctx.strokeStyle = `rgba(${rc}, ${gc}, ${bc}, 0.72)`;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Inner Phi reference ring
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, maxR / PHI, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Subtle golden spiral petals in Caduceus mode
    if (modeNow === 'CADUCEUS') {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(elapsed * 0.22);
      ctx.strokeStyle = dark ? 'rgba(168,85,247,0.22)' : 'rgba(126,34,206,0.18)';
      ctx.lineWidth = 1;
      for (let arm = 0; arm < 2; arm++) {
        ctx.beginPath();
        for (let i = 0; i <= 80; i++) {
          const theta = (i / 80) * Math.PI * 3 + arm * Math.PI;
          const sr = Math.min(maxR, 4 * Math.exp(0.19 * (i / 80) * Math.PI * 3));
          const x = Math.cos(theta) * sr;
          const y = Math.sin(theta) * sr;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Subtle HRV Coherence golden halo
    const r = Math.max(minR, anim.scale * maxR);
    if (anim.coherenceGlow > 0.05) {
      const haloR = r + 18;
      const hGrad = ctx.createRadialGradient(cx, cy, r * 0.75, cx, cy, haloR);
      hGrad.addColorStop(0, `rgba(251, 191, 36, ${(0.18 * anim.coherenceGlow).toFixed(3)})`);
      hGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = hGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Concentric soft ocean-wave breath rings
    for (let w = 1; w <= 2; w++) {
      const wr = r * (1 - w * 0.22);
      if (wr > 12) {
        ctx.beginPath();
        ctx.arc(cx, cy, wr, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rc}, ${gc}, ${bc}, ${(0.22 - w * 0.06).toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Liquid active breath orb
    const grad = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    grad.addColorStop(0, `rgba(${rc}, ${gc}, ${bc}, 0.42)`);
    grad.addColorStop(0.68, `rgba(${rc}, ${gc}, ${bc}, 0.16)`);
    grad.addColorStop(1, `rgba(${rc}, ${gc}, ${bc}, 0.04)`);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = colRgb;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Center typography
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
    ctx.font = '600 22px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(lv.countdownText, cx, cy - 8);

    ctx.fillStyle = colRgb;
    ctx.font = '600 11px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(lv.phaseLabel.toUpperCase(), cx, cy + 13);

    ctx.fillStyle = dark ? '#94a3b8' : '#64748b';
    ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(lv.subCaption, cx, cy + maxR + 20);
  }, []);

  const activeNoiseMeta =
    NOISE_PROFILE_MAP[audioConfig.noiseType || 'brown'] || NOISE_PROFILE_MAP.brown;

  const coachingText = useMemo(() => {
    if (sessionCompletedNotice) {
      return `${sessionCompletedNotice} — ocean waves faded gently with a closing Tibetan bowl. Notice the warmth and stillness in your chest.`;
    }
    if (studioMode === 'RETENTION') {
      if (retPhase === 'RETENTION') {
        return 'Relax completely on empty lungs. Stay calm and watch the timer — tap Take Recovery Breath whenever you feel the first gentle urge.';
      }
      return isIntuitive
        ? 'Practice seated or lying down (never in water or driving). Complete the rhythmic breaths, exhale softly, and relax into the empty hold.'
        : 'Hyperventilation-retention protocol lowers PaCO2 transiently to extend empty-lung apnea, followed by a 15s full-lung recovery squeeze. Practice seated/supine only.';
    }
    if (isAnyRunning) {
      if (coherenceScore >= 70) {
        return isIntuitive
          ? `Beautiful rhythm — your heart calm is at ${Math.round(coherenceScore)}%. Keep breathing softly with the ${activeNoiseMeta.shortLabel.toLowerCase()} wave.`
          : `Strong baroreflex entrainment (${Math.round(coherenceScore)}% HRV coherence at ${targetBpm.toFixed(1)} BPM); maintain unforced nasal transitions.`;
      }
      return isIntuitive
        ? 'Breathe smoothly through your nose as the circle opens; let the exhale fall out like a receding ocean wave.'
        : `Pacing at ${targetBpm.toFixed(1)} BPM (${(targetBpm / 60).toFixed(3)} Hz · I:E 1:${ieRatio.toFixed(1)}); allow 60–90 seconds for vagal RSA amplitude to build.`;
    }
    return isIntuitive
      ? 'Pick a calm pace, choose your ocean wave color (Brown, Green, Pink, Blue…), set a fade-out timer if desired, or dock to the floating pill anytime.'
      : `Target 4.5–6.5 BPM (0.075–0.11 Hz) for arterial baroreflex resonance, enable HRV Auto-Pace to optimize live, or compose custom multi-phase routines.`;
  }, [
    sessionCompletedNotice,
    studioMode,
    retPhase,
    isAnyRunning,
    coherenceScore,
    activeNoiseMeta.shortLabel,
    targetBpm,
    ieRatio,
    isIntuitive
  ]);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={isIntuitive ? 'Guided Breath Pacer' : 'Unified Breath Studio'}
      subtitle={
        isIntuitive
          ? 'Follow the glowing breath wave & colored ocean noise to sync heart and lungs'
          : studioMode === 'STANDARD'
            ? 'Resonant Baroreflex Pacer · HRV Auto-Pace · Ocean-Wave Soundscape'
            : studioMode === 'COMPOSER'
              ? 'Interactive Breath Timeline Composer & Routine Library'
              : studioMode === 'CADUCEUS'
                ? 'Golden Φ Caduceus Envelope'
                : 'Charge & Empty-Lung Retention Builder'
      }
      icon={<Wind className="text-cyan-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        !isPacerDocked ? (
          <HeaderStatusReadout
            label={
              studioMode === 'STANDARD'
                ? 'Pace'
                : studioMode === 'COMPOSER'
                  ? 'Loop'
                  : studioMode === 'CADUCEUS'
                    ? 'Φ'
                    : 'Hold'
            }
            value={
              studioMode === 'STANDARD'
                ? `${targetBpm.toFixed(1)}/m`
                : studioMode === 'COMPOSER'
                  ? `${loopDurationSeconds}s`
                  : studioMode === 'CADUCEUS'
                    ? breathIndex > 0
                      ? `S${activeStepIdx + 1}`
                      : `${effectiveCaduceusSeed}s`
                    : retPhase === 'RETENTION'
                      ? formatTimer(retHoldElapsedSec)
                      : bestRetentionSec > 0
                        ? `PB ${formatTimer(bestRetentionSec)}`
                        : `R${retRoundNum}`
            }
            accentColor={isAnyRunning ? '#22d3ee' : '#94a3b8'}
          />
        ) : undefined
      }
      coachingPrefix={isIntuitive ? 'Breath Guide' : 'Respiratory Entrainment'}
      coachingAccentColor="#22d3ee"
      coachingCue={coachingText}
      audioOverride={{
        active: audioEnabled,
        onToggle: toggleAudio,
        reportInRail: audioEnabled && isAnyRunning,
        profileLabel: `${activeNoiseMeta.label} Ocean Wave & Chimes`,
        tuningSummary: isAnyRunning
          ? `${activeNoiseMeta.shortLabel} wave · ${studioMode.toLowerCase()}`
          : isIntuitive ? 'Ready · press Start to hear the ocean breath sound' : 'Armed · Press Start to hear ocean breath waves'
      }}
    >
      {isPacerDocked ? (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-4 rounded-lg border border-dashed ${
            isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs">
            <Wind size={16} className="text-cyan-400 shrink-0" />
            <span>
              Breath Studio ({studioMode === 'STANDARD' ? `${targetBpm.toFixed(1)}/m` : studioMode}) is docked to the floating bottom pill ({activeNoiseMeta.label}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsPacerDocked(false)}
            className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-colors ${
              isDarkMode
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-300 hover:bg-slate-100 text-slate-900'
            }`}
          >
            Restore Full Studio
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Primary Action Bar: 4 Mode Tabs + Sound/Tone/Chime/Mixer/Dock/Start */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className={`inline-flex flex-wrap p-0.5 rounded-lg border ${
                isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
              }`}
              role="tablist"
              aria-label={isIntuitive ? 'Breathing style' : 'Breath studio mode'}
            >
              {(
                [
                  { id: 'STANDARD', label: isIntuitive ? 'Guided' : 'Standard' },
                  { id: 'COMPOSER', label: isIntuitive ? 'Custom' : 'Composer' },
                  { id: 'CADUCEUS', label: isIntuitive ? 'Golden Φ' : 'Φ Caduceus' },
                  { id: 'RETENTION', label: isIntuitive ? 'Breath hold' : 'Retention' }
                ] as { id: StudioMode; label: string }[]
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={studioMode === tab.id}
                  onClick={() => handleModeSwitch(tab.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    studioMode === tab.id
                      ? isDarkMode
                        ? 'bg-slate-800 text-cyan-300'
                        : 'bg-white text-slate-900 shadow-sm'
                      : isDarkMode
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={toggleAudio}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  audioEnabled
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                      : 'border-slate-200 bg-white text-slate-600'
                }`}
                title={audioEnabled ? 'Mute ocean-wave audio' : 'Enable ocean-wave audio'}
              >
                {audioEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
                <span>{audioEnabled ? 'Sound On' : 'Sound Off'}</span>
              </button>

              <button
                type="button"
                onClick={toggleTone}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isToneOn
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-500 hover:text-slate-300'
                      : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
                }`}
                title={
                  isToneOn
                    ? 'Mute gliding harmonic tone (Shepard-like sweep)'
                    : 'Enable gliding harmonic tone (off by default)'
                }
                aria-pressed={isToneOn}
              >
                <AudioWaveform size={12} />
                <span>{isToneOn ? 'Tone On' : 'Tone Off'}</span>
              </button>

              <button
                type="button"
                onClick={toggleChime}
                className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isChimeOn
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-500 hover:text-slate-300'
                      : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
                }`}
                title={isChimeOn ? 'Mute phase chimes' : 'Enable phase chimes'}
                aria-pressed={isChimeOn}
              >
                {isChimeOn ? <Bell size={12} /> : <BellOff size={12} />}
              </button>

              <button
                type="button"
                onClick={() => setShowAudioSettings(!showAudioSettings)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showAudioSettings
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
                title={isIntuitive ? 'Adjust the ocean sound, voice and chimes' : 'Ocean Wave Noise, Voice Cues & Chime Mixer'}
                aria-pressed={showAudioSettings}
              >
                <Sliders size={12} />
                <span>{isIntuitive ? 'Sounds' : 'Mixer'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsPacerDocked(true)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-cyan-300 hover:border-cyan-500/40'
                    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:border-slate-300'
                }`}
                title={isIntuitive ? 'Shrink to a small bar at the bottom of the screen' : 'Dock as a floating pill along the bottom of the screen'}
              >
                <Minimize2 size={12} />
                <span>{isIntuitive ? 'Shrink' : 'Dock Pill'}</span>
              </button>

              {(studioMode === 'STANDARD' || studioMode === 'COMPOSER') && (
                <button
                  type="button"
                  onClick={studioMode === 'STANDARD' ? togglePacer : toggleComposerPlayback}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isAnyRunning
                      ? 'bg-rose-600 hover:bg-rose-500 text-white'
                      : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                  }`}
                >
                  {isAnyRunning ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
                  {isAnyRunning ? 'Stop' : isIntuitive ? 'Start Breathing' : 'Start Session'}
                </button>
              )}
            </div>
          </div>

          {/* Ocean-Wave Colored Noise Quick Selector + Session Fade-Out Timer */}
          <div
            className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${
              isDarkMode ? 'bg-slate-900/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1 text-[11px] font-medium text-slate-400 mr-1">
                <Waves size={13} style={{ color: activeNoiseMeta.colorHex }} />
                <span>Ocean Wave:</span>
              </div>
              {NOISE_PROFILES.map(n => {
                const active = (audioConfig.noiseType || 'brown') === n.id;
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => selectNoiseColor(n.id)}
                    title={`${n.label} — ${n.vibe}`}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? isDarkMode
                          ? 'bg-slate-800 border-cyan-500/50 text-white'
                          : 'bg-slate-900 border-slate-900 text-white'
                        : isDarkMode
                          ? 'border-slate-800/90 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: n.colorHex }} />
                    <span>{n.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {/* Session Countdown & Gentle Fade-Out Timer */}
            <div className="flex items-center gap-1">
              <Timer size={12} className="text-amber-400 mr-0.5 shrink-0" />
              {SESSION_TIMER_OPTIONS.map(opt => {
                const active = targetMinutes === opt.minutes;
                return (
                  <button
                    key={opt.minutes}
                    type="button"
                    onClick={() => setTargetMinutes(opt.minutes)}
                    title={
                      opt.minutes === 0
                        ? 'Open-ended session (no timer)'
                        : `${opt.minutes}-minute session with 8s gentle wave fade-out & closing Tibetan bowl`
                    }
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono transition-colors ${
                      active
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                        : isDarkMode
                          ? 'border-slate-800 text-slate-500 hover:text-slate-300'
                          : 'border-slate-200 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Collapsible Audio, Voice, Haptics & Chime Mixer */}
          {showAudioSettings && (
            <div
              className={`rounded-lg border p-3 space-y-3 ${
                isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Ocean Wave</span>
                    <span className="font-mono tabular-nums">{Math.round(audioConfig.waveVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioConfig.waveVolume}
                    onChange={e => setAudioConfig(p => ({ ...p, waveVolume: parseFloat(e.target.value) }))}
                    className="w-full h-1.5 accent-cyan-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Glide Tone</span>
                    <span className="font-mono tabular-nums">{Math.round((audioConfig.toneVolume ?? 0) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioConfig.toneVolume ?? 0}
                    onChange={e => {
                      const val = parseFloat(e.target.value);
                      if (val > 0) lastToneVolRef.current = val;
                      setAudioConfig(p => ({ ...p, toneVolume: val }));
                    }}
                    className="w-full h-1.5 accent-emerald-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Phase Chime</span>
                    <span className="font-mono tabular-nums">{Math.round(audioConfig.chimeVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioConfig.chimeVolume}
                    onChange={e => {
                      const val = parseFloat(e.target.value);
                      if (val > 0) lastChimeVolRef.current = val;
                      setAudioConfig(p => ({ ...p, chimeVolume: val }));
                    }}
                    className="w-full h-1.5 accent-amber-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Chime Voice</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['bowl', 'bell', 'chime'] as BellType[]).map(bt => (
                      <button
                        key={bt}
                        type="button"
                        onClick={() => setAudioConfig(p => ({ ...p, bellType: bt }))}
                        className={`py-1 rounded border text-[10px] font-medium capitalize transition-colors ${
                          audioConfig.bellType === bt
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                            : isDarkMode
                              ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                              : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        {bt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Voice Whisper Phase Cues + Haptics + Optional Pitch Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/60">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAudioConfig(p => ({ ...p, voiceCues: !p.voiceCues }))}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                      audioConfig.voiceCues
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                          : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    <Mic size={11} />
                    <span>Whisper Voice Cues {audioConfig.voiceCues ? 'On' : 'Off'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAudioConfig(p => ({ ...p, hapticCues: !p.hapticCues }))}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                      audioConfig.hapticCues
                        ? 'border-purple-500/50 bg-purple-500/15 text-purple-300'
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                          : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    <Smartphone size={11} />
                    <span>Haptic Pulse {audioConfig.hapticCues ? 'On' : 'Off'}</span>
                  </button>
                </div>

                {!isIntuitive && (
                  <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
                    <label className="flex items-center gap-1.5">
                      <span>In {audioConfig.inhalePitch}Hz</span>
                      <input
                        type="range"
                        min={110}
                        max={440}
                        step={5}
                        value={audioConfig.inhalePitch}
                        onChange={e => setAudioConfig(p => ({ ...p, inhalePitch: parseFloat(e.target.value) }))}
                        className="w-16 h-1 accent-cyan-500"
                      />
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span>Ex {audioConfig.exhalePitch}Hz</span>
                      <input
                        type="range"
                        min={110}
                        max={528}
                        step={5}
                        value={audioConfig.exhalePitch}
                        onChange={e => setAudioConfig(p => ({ ...p, exhalePitch: parseFloat(e.target.value) }))}
                        className="w-16 h-1 accent-cyan-500"
                      />
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Main Asymmetric Split: Superfluid 60 FPS Breath Orb + Mode Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Left: Superfluid 60 FPS Cosine-Eased Breath Orb */}
            <div
              className={`${
                studioMode === 'COMPOSER' ? 'lg:col-span-4' : 'lg:col-span-5'
              } rounded-lg border relative overflow-hidden min-h-[256px] ${
                isDarkMode ? 'bg-[#070b14] border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <CanvasStage
                onDraw={drawBreathOrb}
                isMinimized={isMinimized}
                isPowered={isPowered}
                maxFps={60}
                ariaLabel={isIntuitive ? 'Glowing ball that grows as you breathe in and shrinks as you breathe out' : 'Superfluid cosine-eased breath pacing orb'}
              />

              {/* Top Overlay: Elapsed/Remaining Timer + Live HR/Coherence */}
              {isAnyRunning && (
                <div className="absolute top-2.5 left-3 right-3 flex items-center justify-between text-[10px] font-mono tabular-nums pointer-events-none">
                  <span className="text-slate-400">
                    {sessionRemainingSec !== null
                      ? `-${formatTimer(sessionRemainingSec)}`
                      : formatTimer(sessionSec)}
                    {studioMode === 'STANDARD' && completedBreaths > 0 ? ` · ${completedBreaths} br` : ''}
                  </span>
                  {bpm > 0 && (
                    <span className={coherenceScore >= 65 ? 'text-amber-300' : 'text-slate-400'}>
                      {Math.round(bpm)} HR · {Math.round(coherenceScore)}% {isIntuitive ? 'Calm' : 'Coh'}
                    </span>
                  )}
                </div>
              )}

              {sessionCompletedNotice && !isAnyRunning && (
                <div className="absolute top-2.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono whitespace-nowrap">
                  <CheckCircle2 size={11} />
                  <span>{sessionCompletedNotice}</span>
                </div>
              )}
            </div>

            {/* Right: Mode-Specific Controls */}
            <div
              className={`${
                studioMode === 'COMPOSER' ? 'lg:col-span-8' : 'lg:col-span-7'
              } flex flex-col justify-between gap-3`}
            >
              {/* === MODE 1: STANDARD PACER === */}
              {studioMode === 'STANDARD' && (
                <div className="space-y-3">
                  {/* Presets + Resonance Sync + HRV Biofeedback Auto-Pacer + Send to Composer */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {STANDARD_PRESETS.map(p => {
                      const isActive = activePresetId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            setBreathConfig({
                              inhale: p.inhale,
                              holdIn: p.holdIn,
                              exhale: p.exhale,
                              holdOut: p.holdOut
                            })
                          }
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                            isActive
                              ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300'
                              : isDarkMode
                                ? 'bg-slate-900 border-slate-800 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-cyan-400'
                          }`}
                        >
                          {isIntuitive ? p.intuitiveLabel : p.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={syncToResonantFreq}
                      className="px-2.5 py-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-400 text-[11px] font-medium hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0"
                    >
                      Sync {resonantFreq.toFixed(1)}/m
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBiofeedbackOn(v => !v);
                        setBiofeedbackNote('Listening…');
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        biofeedbackOn
                          ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                          : isDarkMode
                            ? 'bg-slate-900 border-slate-800 text-slate-400 hover:text-amber-300'
                            : 'bg-white border-slate-200 text-slate-600'
                      }`}
                      title={isIntuitive ? 'Gently adjusts your breathing pace to find where your heart is calmest' : 'Automatically nudges inhale/exhale ±0.25s within 4.5–6.5 BPM to chase your highest live HRV coherence'}
                    >
                      <Sparkles size={11} />
                      <span>{isIntuitive ? 'Find my pace' : 'HRV Auto-Pace'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={sendStandardToComposer}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-cyan-300 hover:border-cyan-500/40'
                          : 'border-slate-200 text-slate-600 hover:text-slate-900'
                      }`}
                      title={isIntuitive ? 'Open this pattern in Custom to change single breaths' : 'Send this breath pattern to Timeline Composer to customize individual breaths'}
                    >
                      <span>{isIntuitive ? 'Edit in Custom' : 'To Composer'}</span>
                      <ArrowRight size={11} />
                    </button>
                  </div>

                  {/* 4 Phase Sliders */}
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        { key: 'inhale', label: 'Inhale', min: 1, max: 12, color: '#06b6d4' },
                        { key: 'holdIn', label: 'Hold (Full)', min: 0, max: 12, color: '#f59e0b' },
                        { key: 'exhale', label: 'Exhale', min: 1, max: 14, color: '#10b981' },
                        { key: 'holdOut', label: 'Hold (Empty)', min: 0, max: 12, color: '#a855f7' }
                      ] as const
                    ).map(item => (
                      <div
                        key={item.key}
                        className={`p-2.5 rounded-lg border ${
                          isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex justify-between text-[11px] mb-1.5">
                          <span className="text-slate-400">{item.label}</span>
                          <span className="font-mono tabular-nums font-semibold" style={{ color: item.color }}>
                            {breathConfig[item.key].toFixed(2).replace(/\.00$/, '.0')} s
                          </span>
                        </div>
                        <input
                          type="range"
                          min={item.min}
                          max={item.max}
                          step={0.5}
                          value={breathConfig[item.key]}
                          onChange={e =>
                            setBreathConfig(prev => ({ ...prev, [item.key]: parseFloat(e.target.value) }))
                          }
                          className="w-full h-1.5 rounded-lg cursor-pointer"
                          style={{ accentColor: item.color }}
                        />
                      </div>
                    ))}
                  </div>

                  {/* Cycle Telemetry Summary + Biofeedback / Sweet Spot Badge */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-400 px-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        Cycle <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>{cycleSeconds.toFixed(1)} s</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Rate <strong className="text-cyan-400">{targetBpm.toFixed(2)}/m</strong>
                        {!isIntuitive && ` (${(targetBpm / 60).toFixed(3)} Hz)`}
                      </span>
                      {!isIntuitive && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            I:E <strong className="text-emerald-400">1 : {ieRatio.toFixed(2)}</strong>
                          </span>
                        </>
                      )}
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded border ${
                        biofeedbackOn
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : inSweetSpot
                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                            : 'bg-slate-800/60 border-slate-700 text-slate-400'
                      }`}
                    >
                      {biofeedbackOn
                        ? `Biofeedback: ${biofeedbackNote}`
                        : inSweetSpot
                          ? isIntuitive
                            ? 'Heart-Sync Sweet Spot'
                            : 'Baroreflex Zone (0.08–0.11 Hz)'
                          : 'Custom Pace'}
                    </span>
                  </div>
                </div>
              )}

              {/* === MODE 2: TIMELINE COMPOSER === */}
              {studioMode === 'COMPOSER' && (
                <div className="space-y-2.5">
                  {/* Presets & Editing Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {(
                        [
                          { id: 'COHERENT', label: '5.5s Sync' },
                          { id: 'SIGH', label: 'Physio Sigh' },
                          { id: 'BOX', label: 'Box 4s' },
                          { id: '478', label: '4-7-8' },
                          { id: 'RAMP', label: 'Vagal Ramp' },
                          { id: 'WIMHOF', label: 'Wim Hof' }
                        ] as const
                      ).map(preset => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => loadComposerPreset(preset.id)}
                          className={`px-2 py-1 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
                            isDarkMode
                              ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowRoutineLibrary(v => !v)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors ${
                          showRoutineLibrary
                            ? 'border-purple-500/50 bg-purple-500/15 text-purple-300'
                            : isDarkMode
                              ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                              : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                        title="Saved routines & JSON export/import"
                      >
                        <Bookmark size={11} />
                        <span>Routines{savedRoutines.length > 0 ? ` (${savedRoutines.length})` : ''}</span>
                      </button>
                      <button
                        type="button"
                        onClick={appendBlockToEnd}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-cyan-500/40 bg-cyan-500/10 text-cyan-400 text-[11px] font-medium hover:bg-cyan-500/20"
                        title="Append selected phase block"
                      >
                        <Plus size={11} /> Add
                      </button>
                      <button
                        type="button"
                        onClick={packBlocksGapless}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                          isDarkMode
                            ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                            : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                        title="Remove gaps and pack blocks end-to-end"
                      >
                        <AlignHorizontalJustifyStart size={11} /> Pack
                      </button>
                      <button
                        type="button"
                        onClick={duplicateSequence}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                          isDarkMode
                            ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                            : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                        title="Repeat sequence (×2)"
                      >
                        <Copy size={11} /> ×2
                      </button>
                      <button
                        type="button"
                        onClick={undoBlocks}
                        disabled={undoStack.length === 0}
                        className={`p-1.5 rounded border transition-colors ${
                          undoStack.length > 0
                            ? isDarkMode
                              ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                              : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                            : 'border-slate-800/50 text-slate-600 cursor-not-allowed'
                        }`}
                        title="Undo"
                      >
                        <Undo2 size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsComposerPlaying(false);
                          setSelectedBlockId(null);
                          commitBlocks(() => []);
                        }}
                        className="p-1.5 rounded border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                        title="Clear timeline"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>

                  {/* Collapsible Named Saved Routines + Export/Import JSON */}
                  {showRoutineLibrary && (
                    <div
                      className={`rounded-lg border p-2.5 space-y-2 ${
                        isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          value={routineNameInput}
                          onChange={e => setRoutineNameInput(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleSaveRoutine();
                          }}
                          placeholder="Name current routine (e.g. Pre-Sleep Downshift)..."
                          className={`flex-1 min-w-[160px] px-2.5 py-1 rounded border text-xs outline-none ${
                            isDarkMode
                              ? 'bg-slate-950 border-slate-700 text-slate-200 placeholder:text-slate-500'
                              : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={handleSaveRoutine}
                          disabled={!routineNameInput.trim() || blocks.length === 0}
                          className="px-2.5 py-1 rounded bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white text-xs font-medium"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={handleExportRoutinesJson}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                            isDarkMode
                              ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                              : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                          title="Export routines as JSON"
                        >
                          <Download size={11} /> Export
                        </button>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                            isDarkMode
                              ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                              : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                          title="Import JSON routine file"
                        >
                          <Upload size={11} /> Import
                        </button>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".json,application/json"
                          onChange={handleImportRoutinesJson}
                          className="hidden"
                        />
                      </div>

                      {importError && <p className="text-[11px] text-rose-400">{importError}</p>}

                      {savedRoutines.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {savedRoutines.map(r => (
                            <div
                              key={r.id}
                              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] ${
                                isDarkMode
                                  ? 'bg-slate-950 border-slate-800 text-slate-200'
                                  : 'bg-white border-slate-200 text-slate-800'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setIsComposerPlaying(false);
                                  setComposerPlayhead(0);
                                  commitBlocks(() => r.blocks.map(b => ({ ...b })));
                                }}
                                className="hover:text-cyan-400 font-medium"
                              >
                                {r.name}
                              </button>
                              <span className="text-[10px] font-mono text-slate-500">
                                {r.blocks.length}b
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSavedRoutines(prev => prev.filter(item => item.id !== r.id))
                                }
                                className="text-slate-500 hover:text-rose-400"
                                title="Delete saved routine"
                              >
                                <Trash2 size={10} />
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500">
                          No saved routines yet — name your timeline above to save or import a JSON routine.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Phase Brush Selector + Selected Block Inspector */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['INHALE', 'HOLD_FULL', 'EXHALE', 'HOLD_EMPTY'] as BreathType[]).map(t => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setSelectedType(t)}
                          className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                            selectedType === t ? 'opacity-100' : 'opacity-55 hover:opacity-85'
                          }`}
                          style={{
                            borderColor: BLOCK_META[t].color,
                            color: BLOCK_META[t].color,
                            backgroundColor: selectedType === t ? `${BLOCK_META[t].color}18` : 'transparent'
                          }}
                        >
                          {BLOCK_META[t].label}
                        </button>
                      ))}
                    </div>

                    {selectedBlock && (
                      <div
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-mono ${
                          isDarkMode
                            ? 'bg-slate-900 border-slate-700 text-slate-200'
                            : 'bg-white border-slate-300 text-slate-800'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: BLOCK_META[selectedBlock.type].color }}
                        />
                        <span>{BLOCK_META[selectedBlock.type].shortLabel}</span>
                        <button
                          type="button"
                          onClick={() => adjustSelectedDuration(-0.5)}
                          className="px-1.5 rounded bg-slate-800 text-slate-200 hover:bg-slate-700"
                        >
                          −
                        </button>
                        <span className="tabular-nums font-semibold">{selectedBlock.duration.toFixed(1)}s</span>
                        <button
                          type="button"
                          onClick={() => adjustSelectedDuration(0.5)}
                          className="px-1.5 rounded bg-slate-800 text-slate-200 hover:bg-slate-700"
                        >
                          +
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            commitBlocks(prev => prev.filter(b => b.id !== selectedBlock.id));
                            setSelectedBlockId(null);
                          }}
                          className="text-rose-400 hover:text-rose-300 pl-0.5"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Interactive DAW Piano-Roll Breath Timeline */}
                  <BreathDawTimeline
                    blocks={blocks}
                    onChangeBlocks={setBlocks}
                    onPushUndo={pushUndoSnapshot}
                    playheadSec={composerPlayhead}
                    isPlaying={isComposerPlaying}
                    onScrub={handleScrubComposer}
                    selectedBlockId={selectedBlockId}
                    onSelectBlock={setSelectedBlockId}
                    onSelectType={setSelectedType}
                    isDarkMode={isDarkMode}
                  />

                  <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono px-0.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                    <span>
                      Loop <strong className={isDarkMode ? 'text-slate-200' : 'text-slate-900'}>{loopDurationSeconds.toFixed(1)}s</strong>
                      {composerStats.avgBpm > 0 && (
                        <>
                          {' · '}
                          <strong className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>{composerStats.avgBpm.toFixed(1)}/m</strong>
                        </>
                      )}
                      {!isIntuitive && composerStats.inhaleCount > 0 && (
                        <>
                          {' · I:E '}
                          <strong className={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}>1:{composerStats.ie.toFixed(1)}</strong>
                        </>
                      )}
                    </span>
                    <span className="font-sans text-slate-500">
                      Drag lanes to draw · Move 2D across phases · Alt+Drag copy · Right-click/Del erase · Space play · ⌘Z undo
                    </span>
                  </div>
                </div>
              )}

              {/* === MODE 3: GOLDEN Φ CADUCEUS === */}
              {studioMode === 'CADUCEUS' && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      className={`inline-flex p-0.5 rounded-lg border ${
                        isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={goldenPhase !== 'IDLE'}
                        onClick={() => handleSelectGoldenDirection('DOWN')}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                          goldenDirection === 'DOWN' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <ArrowDown size={11} /> Implode
                      </button>
                      <button
                        type="button"
                        disabled={goldenPhase !== 'IDLE'}
                        onClick={() => handleSelectGoldenDirection('HOURGLASS')}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                          goldenDirection === 'HOURGLASS' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <ArrowDownUp size={11} /> Hourglass
                      </button>
                      <button
                        type="button"
                        disabled={goldenPhase !== 'IDLE'}
                        onClick={() => handleSelectGoldenDirection('UP')}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                          goldenDirection === 'UP' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <ArrowUp size={11} /> Expand
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={sendCaduceusToComposer}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                          isDarkMode
                            ? 'border-slate-800 text-slate-300 hover:text-cyan-300 hover:border-cyan-500/40'
                            : 'border-slate-300 text-slate-700'
                        }`}
                        title={isIntuitive ? 'Open this golden pattern in Custom to change single breaths' : 'Materialize this exact Φ cascade into Timeline Composer to tweak individual breaths'}
                      >
                        <span>{isIntuitive ? 'Edit in Custom' : 'To Composer'}</span>
                        <ArrowRight size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsLooping(l => !l)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                          isLooping
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                            : isDarkMode
                              ? 'border-slate-800 text-slate-400'
                              : 'border-slate-300 text-slate-600'
                        }`}
                      >
                        <InfinityIcon size={12} />
                        {isLooping ? 'Loop' : '1×'}
                      </button>
                    </div>
                  </div>

                  {/* Seed + I:E Ratio + Still Point */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5">
                      <div className="text-[10px] text-slate-400 mb-1 flex justify-between">
                        <span>{goldenDirection === 'UP' ? 'Start Seed' : 'Peak Fibonacci Seed'}</span>
                        {measuredSeedSec !== null && (
                          <span className="text-cyan-400 font-mono">{measuredSeedSec.toFixed(1)}s</span>
                        )}
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {(goldenDirection === 'UP' ? [2, 3, 5, 8] : [5, 8, 13, 21]).map(sec => (
                          <button
                            key={sec}
                            type="button"
                            disabled={goldenPhase !== 'IDLE'}
                            onClick={() => {
                              setMeasuredSeedSec(null);
                              setStartFib(sec);
                            }}
                            className={`py-1.5 rounded-md border font-mono text-[11px] font-semibold transition-colors ${
                              measuredSeedSec === null && startFib === sec
                                ? 'border-purple-500 bg-purple-500/15 text-purple-300'
                                : isDarkMode
                                  ? 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                                  : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="sm:col-span-4">
                      <div className="text-[10px] text-slate-400 mb-1">Inhale : Exhale</div>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          disabled={goldenPhase !== 'IDLE'}
                          onClick={() => setGoldenIeMode('1:1')}
                          className={`py-1.5 rounded-md border font-mono text-[11px] font-medium transition-colors ${
                            goldenIeMode === '1:1'
                              ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300'
                              : isDarkMode
                                ? 'border-slate-800 bg-slate-900/60 text-slate-400'
                                : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          1 : 1
                        </button>
                        <button
                          type="button"
                          disabled={goldenPhase !== 'IDLE'}
                          onClick={() => setGoldenIeMode('PHI')}
                          className={`py-1.5 rounded-md border font-mono text-[11px] font-medium transition-colors ${
                            goldenIeMode === 'PHI'
                              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                              : isDarkMode
                                ? 'border-slate-800 bg-slate-900/60 text-slate-400'
                                : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          1 : Φ
                        </button>
                      </div>
                    </div>

                    <div className="sm:col-span-3">
                      <div className="text-[10px] text-slate-400 mb-1">Still Point</div>
                      <div className="grid grid-cols-4 gap-1">
                        {[3, 5, 8, 13].map(sp => (
                          <button
                            key={sp}
                            type="button"
                            disabled={goldenPhase !== 'IDLE'}
                            onClick={() => setStillPointSec(sp)}
                            className={`py-1.5 rounded-md border font-mono text-[10px] font-semibold transition-colors ${
                              stillPointSec === sp
                                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                                : isDarkMode
                                  ? 'border-slate-800 bg-slate-900/60 text-slate-400'
                                  : 'border-slate-200 bg-white text-slate-600'
                            }`}
                          >
                            {sp}s
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Visual WYSIWYG Φ Cascade Sequence Preview */}
                  <div
                    className={`rounded-lg border p-2.5 ${
                      isDarkMode ? 'bg-slate-950/70 border-slate-800/90' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-2">
                      <span>Φ Cascade Preview ({caduceusSteps.length} steps)</span>
                      <span className="tabular-nums">
                        Total {Math.round(totalCaduceusSec)}s ({(totalCaduceusSec / 60).toFixed(1)} min)
                      </span>
                    </div>
                    <div className="flex items-end gap-1 h-12">
                      {caduceusSteps.map((step, i) => {
                        const maxDur = Math.max(
                          ...caduceusSteps.map(s => (s.kind === 'STILL' ? s.stillSec : s.exhaleSec)),
                          8
                        );
                        const durVal = step.kind === 'STILL' ? step.stillSec : step.exhaleSec;
                        const hPct = Math.max(22, Math.round((durVal / maxDur) * 100));
                        const isActive = activeStepIdx === i;
                        const isPast = activeStepIdx > i;
                        const barColor =
                          step.kind === 'STILL' ? '#f59e0b' : step.leg === 'UP' ? '#a855f7' : '#06b6d4';
                        return (
                          <div
                            key={step.idx}
                            className="flex-1 flex flex-col items-center justify-end gap-1 h-full min-w-0"
                            title={
                              step.kind === 'STILL'
                                ? `Still Point Hold: ${step.stillSec}s`
                                : `Inhale ${step.inhaleSec}s · Exhale ${step.exhaleSec}s`
                            }
                          >
                            <div
                              className="w-full rounded-t transition-all duration-200"
                              style={{
                                height: `${hPct}%`,
                                backgroundColor: barColor,
                                opacity: isActive ? 1 : isPast ? 0.3 : 0.65,
                                boxShadow: isActive ? `0 0 10px ${barColor}99` : undefined
                              }}
                            />
                            <span
                              className={`text-[9px] font-mono tabular-nums truncate ${
                                isActive
                                  ? isDarkMode ? 'text-white font-semibold' : 'text-slate-900 font-semibold'
                                  : 'text-slate-500'
                              }`}
                            >
                              {step.kind === 'STILL'
                                ? `✦${step.stillSec}`
                                : durVal >= 10
                                  ? Math.round(durVal)
                                  : durVal.toFixed(1)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Start Cascade + Pointer-Captured Freestyle Inhale */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (goldenPhase === 'IDLE') startGoldenCascade();
                        else stopAllLocalEngines();
                      }}
                      className={`py-2.5 px-4 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                        goldenPhase === 'IDLE'
                          ? 'bg-purple-600 hover:bg-purple-500 text-white'
                          : 'bg-rose-600 hover:bg-rose-500 text-white'
                      }`}
                    >
                      {goldenPhase === 'IDLE' ? (
                        <>
                          <Play size={13} fill="currentColor" /> Start {effectiveCaduceusSeed}s{' '}
                          {goldenDirection === 'HOURGLASS' ? 'Hourglass' : goldenDirection === 'UP' ? 'Expand' : 'Implode'}
                        </>
                      ) : (
                        <>
                          <RotateCcw size={13} /> Stop Cascade
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onPointerDown={beginFreestyleInhale}
                      onPointerUp={releaseFreestyleInhale}
                      onPointerCancel={releaseFreestyleInhale}
                      disabled={goldenPhase !== 'IDLE' && goldenPhase !== 'USER_INHALE'}
                      className={`py-2.5 px-4 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 select-none touch-none transition-colors ${
                        goldenPhase === 'USER_INHALE'
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                          : goldenPhase === 'IDLE'
                            ? isDarkMode
                              ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/50'
                              : 'border-slate-300 bg-white text-slate-800 hover:border-cyan-500'
                            : 'opacity-45 border-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <Fingerprint size={14} />
                      {goldenPhase === 'USER_INHALE' ? 'Release to Begin Cascade...' : 'Hold to Measure Inhale'}
                    </button>
                  </div>
                </div>
              )}

              {/* === MODE 4: WIM HOF / BREATH-HOLD RETENTION BUILDER === */}
              {studioMode === 'RETENTION' && (
                <div className="space-y-3">
                  {/* Charge Breaths + Pace + Recovery Hold Config */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div
                      className={`p-2 rounded-lg border ${
                        isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="text-[10px] text-slate-400 mb-1">Charge Breaths</div>
                      <div className="grid grid-cols-3 gap-1">
                        {[20, 30, 40].map(n => (
                          <button
                            key={n}
                            type="button"
                            disabled={retPhase !== 'IDLE'}
                            onClick={() => setRetChargeTarget(n)}
                            className={`py-1 rounded border font-mono text-[11px] font-semibold ${
                              retChargeTarget === n
                                ? 'border-orange-500/60 bg-orange-500/15 text-orange-300'
                                : isDarkMode
                                  ? 'border-slate-800 text-slate-400'
                                  : 'border-slate-200 text-slate-600'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div
                      className={`p-2 rounded-lg border ${
                        isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="text-[10px] text-slate-400 mb-1">Charge Tempo</div>
                      <div className="grid grid-cols-3 gap-1">
                        {[
                          { label: 'Fast', sec: 2.2 },
                          { label: 'Std', sec: 2.6 },
                          { label: 'Slow', sec: 3.2 }
                        ].map(opt => (
                          <button
                            key={opt.label}
                            type="button"
                            disabled={retPhase !== 'IDLE'}
                            onClick={() => setRetChargePaceSec(opt.sec)}
                            className={`py-1 rounded border text-[11px] font-medium ${
                              Math.abs(retChargePaceSec - opt.sec) < 0.05
                                ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300'
                                : isDarkMode
                                  ? 'border-slate-800 text-slate-400'
                                  : 'border-slate-200 text-slate-600'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div
                      className={`p-2 rounded-lg border ${
                        isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="text-[10px] text-slate-400 mb-1">Recovery Hold</div>
                      <div className="grid grid-cols-2 gap-1">
                        {[15, 20].map(sec => (
                          <button
                            key={sec}
                            type="button"
                            disabled={retPhase !== 'IDLE'}
                            onClick={() => setRetRecoveryHoldSec(sec)}
                            className={`py-1 rounded border font-mono text-[11px] font-semibold ${
                              retRecoveryHoldSec === sec
                                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                                : isDarkMode
                                  ? 'border-slate-800 text-slate-400'
                                  : 'border-slate-200 text-slate-600'
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Interactive Retention Stage Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {retPhase === 'IDLE' ? (
                      <button
                        type="button"
                        onClick={startRetentionRound}
                        className="sm:col-span-2 py-2.5 px-4 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                      >
                        <Flame size={14} />
                        <span>Start Round {retRoundNum} ({retChargeTarget} Charge Breaths)</span>
                      </button>
                    ) : retPhase === 'CHARGE_IN' || retPhase === 'CHARGE_OUT' ? (
                      <>
                        <button
                          type="button"
                          onClick={enterRetentionNow}
                          className="py-2.5 px-4 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition-colors"
                        >
                          Skip to Empty Hold ({retBreathCount}/{retChargeTarget})
                        </button>
                        <button
                          type="button"
                          onClick={stopAllLocalEngines}
                          className="py-2.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors"
                        >
                          Stop Round
                        </button>
                      </>
                    ) : retPhase === 'RETENTION' ? (
                      <>
                        <button
                          type="button"
                          onClick={triggerRecoveryBreath}
                          className="py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors"
                        >
                          Take Recovery Breath ({formatTimer(retHoldElapsedSec)})
                        </button>
                        <button
                          type="button"
                          onClick={stopAllLocalEngines}
                          className="py-2.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors"
                        >
                          Cancel Round
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={stopAllLocalEngines}
                        className="sm:col-span-2 py-2.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors"
                      >
                        Stop Recovery Hold
                      </button>
                    )}
                  </div>

                  {/* Retention History & Personal Best Log */}
                  <div
                    className={`rounded-lg border p-2.5 space-y-1.5 ${
                      isDarkMode ? 'bg-slate-950/70 border-slate-800/90' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="inline-flex items-center gap-1.5 text-amber-300 font-semibold">
                        <Trophy size={12} />
                        Personal Best: {bestRetentionSec > 0 ? formatTimer(bestRetentionSec) : '--:--'}
                      </span>
                      {retentionLogs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setRetentionLogs([]);
                            setRetRoundNum(1);
                          }}
                          className="text-[10px] text-slate-500 hover:text-rose-400"
                        >
                          Reset Log
                        </button>
                      )}
                    </div>
                    {retentionLogs.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {retentionLogs.slice(0, 8).map(log => (
                          <span
                            key={log.id}
                            className={`px-2 py-0.5 rounded border text-[10px] font-mono tabular-nums ${
                              log.holdSec === bestRetentionSec
                                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                                : isDarkMode
                                  ? 'border-slate-800 bg-slate-900 text-slate-300'
                                  : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            R{log.round}: {formatTimer(log.holdSec)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Complete a Charge → Empty-Lung Hold → {retRecoveryHoldSec}s Recovery round to log your hold times.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Lehrer & Vaschillo Resonant-Frequency Biofeedback Deck */}
          <div
            className={`rounded-xl border p-3 flex flex-col gap-2.5 ${
              isDarkMode ? 'bg-slate-950/60 border-slate-800/90' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-teal-400">
                  {isIntuitive ? 'Live Heart–Breath Sync Scope' : 'Lehrer & Vaschillo Resonant-Frequency Biofeedback'}
                </div>
                <div className="text-[11px] text-slate-400">
                  {isIntuitive
                    ? 'Watch your heartbeat rise on inhale and drop cleanly during early exhale'
                    : 'Cardiotachometer + asymmetric respiratory phase (42/58) + 1s moving 0.005–0.40 Hz spectrum'}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const targetPeriod = resonantFreq > 0 ? 60 / Math.max(4.5, Math.min(7.0, resonantFreq)) : 10.0;
                    const inh = Math.round(targetPeriod * 0.42 * 10) / 10;
                    const exh = Math.round(targetPeriod * 0.58 * 10) / 10;
                    setBreathConfig({ inhale: inh, holdIn: 0, exhale: exh, holdOut: 0 });
                    setStudioMode('STANDARD');
                  }}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    isDarkMode
                      ? 'bg-teal-500/15 border-teal-500/40 text-teal-200 hover:bg-teal-500/25'
                      : 'bg-teal-50 border-teal-300 text-teal-800 hover:bg-teal-100'
                  }`}
                >
                  Apply 42/58 RF ({(resonantFreq || 6.0).toFixed(1)} br/m)
                </button>
                <button
                  type="button"
                  onClick={() => setLehrerOpen(v => !v)}
                  className={`px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    isDarkMode
                      ? 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {lehrerOpen ? 'Hide Scope' : 'Show Scope'}
                </button>
              </div>
            </div>

            {lehrerOpen && (
              <div className="flex flex-col gap-2">
                <div
                  className={`w-full h-56 rounded-lg border overflow-hidden ${
                    isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'
                  }`}
                >
                  <CanvasStage
                    mode="continuous"
                    maxFps={24}
                    onDraw={drawLehrerPanel}
                    isMinimized={isMinimized}
                    isPowered={isPowered}
                    ariaLabel="Lehrer and Vaschillo resonant frequency biofeedback cardiotachometer and moving spectrum"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                  <span>
                    Phase: <strong className="text-slate-200">{pacerState.phase}</strong> · In/Ex{' '}
                    <strong className="text-slate-200">
                      {breathConfig.inhale.toFixed(1)}s / {breathConfig.exhale.toFixed(1)}s
                    </strong>
                  </span>
                  <span>
                    Baroreflex Gate:{' '}
                    <strong className={pacerState.phase === 'Exhale' && pacerState.progress <= 0.42 ? 'text-teal-400' : 'text-slate-300'}>
                      {pacerState.phase === 'Exhale' && pacerState.progress <= 0.42 ? 'Early-Expiration Peak' : 'Transition / Inhale'}
                    </strong>
                  </span>
                </div>
              </div>
            )}
          </div>

          <DualLensPanel
            classicalTitle="Baroreflex Respiratory Pacing, Lehrer RF & Mechanical Stretch"
            classicalBody="Slow asymmetric breathing (42% inhale / 58% exhale) near 4.5–6.5 breaths/min synchronizes thoracic pressure with the ~10-second arterial baroreflex loop (0.10 Hz), maximizing RSA amplitude and early-expiration vagal gating (Lehrer & Vaschillo). Alongside vagal outflow, mechanical sinoatrial node stretch from venous return adds a +90° phase-lead RSA component proportional to lung-volume rate of change (Saul & Bernardi)."
            classicalFormula="f_resp = 1 / (T_in + T_hold1 + T_ex + T_hold2) · Optimal Resonance ≈ 0.08–0.11 Hz · 42/58 Inhale/Exhale"
            frontierTitle="Golden Ratio Caduceus Envelope"
            frontierBody="In the Hourglass Caduceus protocol, consecutive breath periods scale by Φ = 1.61803 into a central Still Point and mirror back out, modeling phase-conjugate wave compression without harmonic clashing."
            frontierCitation="Lehrer & Vaschillo (2000) · Saul & Bernardi · Oschman & Oschman (2015)"
            isDarkMode={isDarkMode}
          />
        </div>
      )}
    </ModuleWrapper>
  );
};
