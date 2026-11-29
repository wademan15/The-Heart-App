import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  Check,
  Download,
  Eye,
  EyeOff,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  Save,
  Square,
  Target,
  Volume2,
  VolumeX,
  Waves,
  Wind
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { MayerWaveMetrics, TvArPoleMetrics } from '../../types';
import { SpectrumPoint } from '../DiagnosticsSpectrogram';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import {
  analyzeMayerBand,
  detrend,
  EMPTY_BAND_ANALYSIS,
  estimateBreathRate,
  fitSinusoid,
  heartBreathPhaseDeg,
  heartRateSwing,
  MayerBandAnalysis,
  pacedBreathVolume,
  rrToInstantHr,
  shortWindowPsd,
  sinusoidalHrSwing,
  welchMayerPsd
} from '../../services/mayerDsp';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { mayerHarmonicAudio } from '../../services/mayerAudio';
import { MayerResonanceDeck } from './mayer/MayerResonanceDeck';

interface Props {
  metrics: MayerWaveMetrics;
  spectrum: SpectrumPoint[];
  waveform: { i: number; v: number }[];
  bpm?: number;
  rmssd?: number;
  coherenceScore?: number;
  syntropyIndex?: number;
  tvArPoles?: TvArPoleMetrics;
  id: string;
  index: number;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, i: number) => void;
  onDragOver: (e: React.DragEvent, i: number) => void;
  onDrop: (e: React.DragEvent, i: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

type ViewMode = 'FOCUS' | 'LAB';
type TelemetryDisplayMode = 'VISUAL' | 'NUMBERS';
type MayerBandMode = 'NARROW' | 'WIDE' | 'PERSONAL';
type TraceUnits = 'BPM' | 'RR';
type SweepPreset = 'QUICK' | 'FULL';

// ---------- constants ----------
const FS = 4; // worker resamples RR at 4 Hz
const TRACE_SEC = 90;
const SWING_SEC = 60;
const WARMUP_SEC = 48; // minimum seconds before first Welch PSD lock reading
const SHORT_PSD_SEC = 64;
const HISTORY_SLOTS = 150; // 150 × 2 s = 5 min
const HISTORY_EVERY_TICKS = 2;
const LOCK_ENTER = 60;
const LOCK_EXIT = 45;
const LOCK_CONFIRM_TICKS = 3;
const EMA_ALPHA = 1 - Math.exp(-1 / 4); // ~4 s time-constant at 1 Hz UI tick
const BLIND_FLIGHT_ENGAGE_SEC = 30;
const INHALE_FRAC = 0.42; // 42% inhale / 58% exhale (Lehrer & Gevirtz HRVB standard)

const SWEEP_PRESETS: Record<SweepPreset, { label: string; durationLabel: string; rates: number[] }> = {
  QUICK: { label: 'Quick Sweep', durationLabel: '6 min · 3 paces', rates: [6.0, 5.5, 5.0] },
  FULL: { label: 'Clinical Sweep', durationLabel: '10 min · 5 paces', rates: [6.5, 6.0, 5.5, 5.0, 4.5] }
};
const FINDER_STEP_SEC = 120;
const FINDER_SETTLE_SEC = 45;

const PROFILE_KEY = 'heart.mayer.resonanceProfile.v1';
const RECORDS_KEY = 'heart.mayer.records.v1';
const AUDIO_PREFS_KEY = 'heart.mayer.audioPrefs.v2';

/** Strictly opt-in audio layers: EVERYTHING starts off so no sound ever plays unexpectedly. */
interface AudioPrefs {
  harmonicHum: boolean;
  spokenGuide: boolean;
  milestoneChimes: boolean;
  breathTicks: boolean;
}

const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  harmonicHum: false,
  spokenGuide: false,
  milestoneChimes: false,
  breathTicks: false
};

interface CueNotice {
  soundLabel: string;
  reason: string;
  tone: 'emerald' | 'amber' | 'violet';
  at: number;
}

interface MasteryTier {
  id: string;
  label: string;
  plainLabel: string;
  minSec: number;
}

const MASTERY_TIERS: MasteryTier[] = [
  { id: 'seeking', label: 'Calibrating', plainLabel: 'Settling In', minSec: 0 },
  { id: 'spark', label: 'Spark', plainLabel: 'First Wave', minSec: 30 },
  { id: 'harmonic', label: 'Harmonic', plainLabel: 'Steady Groove', minSec: 120 },
  { id: 'standing', label: 'Standing Wave', plainLabel: 'Deep Rhythm', minSec: 300 },
  { id: 'mastery', label: 'Baroreflex Mastery', plainLabel: 'Wave Master', minSec: 600 }
];

interface HistorySample {
  t: number;
  locked: boolean;
  score: number;
  peakHz: number;
  swingBpm: number;
  breathBpm: number;
  phaseDeg: number | null;
}

interface FinderStepResult {
  rateBpm: number;
  swingBpm: number;
  lockScore: number;
  lfPower: number;
  samples: number;
  composite: number;
}

interface ResonanceProfile {
  rateBpm: number;
  timestamp: number;
  steps: FinderStepResult[];
}

interface PersonalRecords {
  bestSwingBpm: number;
  longestStreakSec: number;
  bestUnassistedSec: number;
  totalLockedSec: number;
}

interface SessionRecap {
  kind: 'PRACTICE' | 'SWEEP';
  durationSec: number;
  timeInLockPct: number;
  longestStreakSec: number;
  meanSwingBpm: number;
  peakSwingBpm: number;
  discoveredRateBpm?: number;
  sweepSteps?: FinderStepResult[];
  earnedNewBest: boolean;
}

interface FinderState {
  active: boolean;
  rates: number[];
  stepIdx: number;
  stepStart: number;
  results: FinderStepResult[];
  acc: { swing: number; lock: number; lf: number; n: number };
}

interface TrainerState {
  active: boolean;
  rateBpm: number;
  startMs: number;
}

interface UiState {
  tick: number;
  dataSec: number;
  peakHz: number;
  isPeakInBand: boolean;
  power: number;
  lock: number;
  q: number;
  swing: number;
  locked: boolean;
  breathBpm: number;
  breathSource: 'PACER' | 'FINDER' | 'TRAINER' | null;
  phaseDeg: number | null;
  sessionTicks: number;
  lockedTicks: number;
  currentStreakSec: number;
  longestStreakSec: number;
  unassistedStreakSec: number;
  swingMean: number;
  swingPeak: number;
  welchSegments: number;
  hasData: boolean;
  finderElapsedSec: number;
  finderLiveSwing: number;
  finderLiveLock: number;
  newBestFlags: { swing: boolean; streak: boolean; unassisted: boolean };
}

const INITIAL_UI: UiState = {
  tick: 0,
  dataSec: 0,
  peakHz: 0,
  isPeakInBand: false,
  power: 0,
  lock: 0,
  q: 0,
  swing: 0,
  locked: false,
  breathBpm: 0,
  breathSource: null,
  phaseDeg: null,
  sessionTicks: 0,
  lockedTicks: 0,
  currentStreakSec: 0,
  longestStreakSec: 0,
  unassistedStreakSec: 0,
  swingMean: 0,
  swingPeak: 0,
  welchSegments: 0,
  hasData: false,
  finderElapsedSec: 0,
  finderLiveSwing: 0,
  finderLiveLock: 0,
  newBestFlags: { swing: false, streak: false, unassisted: false }
};

const EMPTY_RECORDS: PersonalRecords = {
  bestSwingBpm: 0,
  longestStreakSec: 0,
  bestUnassistedSec: 0,
  totalLockedSec: 0
};

const loadProfile = (): ResonanceProfile | null => {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && Number.isFinite(p.rateBpm) ? (p as ResonanceProfile) : null;
  } catch {
    return null;
  }
};

const saveProfile = (p: ResonanceProfile) => {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    // storage unavailable
  }
};

const loadRecords = (): PersonalRecords => {
  try {
    const raw = localStorage.getItem(RECORDS_KEY);
    if (!raw) return { ...EMPTY_RECORDS };
    const r = JSON.parse(raw);
    return {
      bestSwingBpm: Number.isFinite(r?.bestSwingBpm) ? r.bestSwingBpm : 0,
      longestStreakSec: Number.isFinite(r?.longestStreakSec) ? r.longestStreakSec : 0,
      bestUnassistedSec: Number.isFinite(r?.bestUnassistedSec) ? r.bestUnassistedSec : 0,
      totalLockedSec: Number.isFinite(r?.totalLockedSec) ? r.totalLockedSec : 0
    };
  } catch {
    return { ...EMPTY_RECORDS };
  }
};

const saveRecords = (r: PersonalRecords) => {
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(r));
  } catch {
    // storage unavailable
  }
};

/** Audio never auto-starts harmonic oscillator on load; only remembers spoken/chime/tick opt-ins as off by default unless chosen. */
const loadAudioPrefs = (): AudioPrefs => {
  try {
    const raw = localStorage.getItem(AUDIO_PREFS_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_PREFS };
    const p = JSON.parse(raw);
    return {
      harmonicHum: false, // Never auto-start continuous audio on mount
      spokenGuide: typeof p?.spokenGuide === 'boolean' ? p.spokenGuide : false,
      milestoneChimes: typeof p?.milestoneChimes === 'boolean' ? p.milestoneChimes : false,
      breathTicks: typeof p?.breathTicks === 'boolean' ? p.breathTicks : false
    };
  } catch {
    return { ...DEFAULT_AUDIO_PREFS };
  }
};

const saveAudioPrefs = (a: AudioPrefs) => {
  try {
    const { harmonicHum: _omit, ...rest } = a;
    localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(rest));
  } catch {
    // storage unavailable
  }
};

const ema = (prev: number, next: number, primed: boolean) =>
  primed ? prev + (next - prev) * EMA_ALPHA : next;

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const tierForStreak = (sec: number): { current: MasteryTier; next: MasteryTier | null; pct: number } => {
  let idx = 0;
  for (let i = MASTERY_TIERS.length - 1; i >= 0; i--) {
    if (sec >= MASTERY_TIERS[i].minSec) {
      idx = i;
      break;
    }
  }
  const current = MASTERY_TIERS[idx];
  const next = idx + 1 < MASTERY_TIERS.length ? MASTERY_TIERS[idx + 1] : null;
  const pct = next
    ? Math.max(0, Math.min(100, ((sec - current.minSec) / (next.minSec - current.minSec)) * 100))
    : 100;
  return { current, next, pct };
};

// ---------- lens copy ----------
interface LensCopy {
  power: string;
  peak: string;
  lock: string;
  stateOn: string;
  stateOff: string;
  swing: string;
  phase: string;
  prefixOn: string;
  prefixOff: string;
  coachingOn: (band: string, lock: number) => string;
  coachingOff: (peak: number, targetBpm: number) => string;
}

const LENS_COPY: Record<ScienceLens, LensCopy> = {
  INTUITIVE: {
    power: '10-Second Wave Strength',
    peak: 'Your Wave Rhythm',
    lock: 'Wave Steadiness',
    stateOn: 'In the Groove',
    stateOff: 'Seeking',
    swing: 'Heart-Rate Swing',
    phase: 'Breath ↔ Heart Timing',
    prefixOn: 'In the Groove',
    prefixOff: '10-Second Rhythm',
    coachingOn: (_b, lock) =>
      `Heart rate and breath are riding one smooth slow wave (${lock.toFixed(0)}% steady). Let breathing feel effortless.`,
    coachingOff: (peak, targetBpm) =>
      peak > 0
        ? `Your dominant heart rhythm is every ${(1 / Math.max(0.01, peak)).toFixed(1)} s. Breathe softly with the orb near ${targetBpm.toFixed(1)} per minute.`
        : `Follow the breathing orb smoothly near ${targetBpm.toFixed(1)} breaths per minute with a slightly longer exhale.`
  },
  CLASSICAL: {
    power: 'Mayer Band Power',
    peak: 'Dominant Peak',
    lock: 'Lock Score',
    stateOn: 'Locked',
    stateOff: 'Open',
    swing: 'HR Peak–Trough',
    phase: 'HR–Resp Phase',
    prefixOn: 'Baroreflex Locked',
    prefixOff: '0.10 Hz Loop',
    coachingOn: (band, lock) =>
      `True dominant peak is locked inside ${band} Hz (${lock.toFixed(0)}% Welch lock). RSA and the baroreflex loop are oscillating in phase.`,
    coachingOff: (peak, targetBpm) =>
      `Dominant HRV peak sits at ${peak.toFixed(3)} Hz. Smooth 42/58 breathing near ${targetBpm.toFixed(1)} /min (${(targetBpm / 60).toFixed(3)} Hz) drives baroreflex resonance.`
  },
  FRONTIER: {
    power: 'Standing-Wave Energy',
    peak: 'Resonant Mode',
    lock: 'Phase-Lock Index',
    stateOn: 'Coherent',
    stateOff: 'Seeking',
    swing: 'Pressure-Wave Amplitude',
    phase: 'Cardio-Respiratory Phase',
    prefixOn: 'Standing Wave Coherent',
    prefixOff: 'Seeking Resonant Mode',
    coachingOn: (_b, lock) =>
      `The vascular tree is ringing in one coherent slow mode (${lock.toFixed(0)}% phase-lock). Baroreflex feedback and vagal outflow add constructively.`,
    coachingOff: (peak, targetBpm) =>
      `Dominant mode is at ${peak.toFixed(3)} Hz. Slow breathing near ${(targetBpm / 60).toFixed(3)} Hz couples the respiratory pump to the arterial standing wave.`
  }
};

// ---------- component ----------
export const MayerModule: React.FC<Props> = ({
  metrics,
  spectrum,
  waveform,
  bpm,
  rmssd,
  coherenceScore,
  syntropyIndex,
  tvArPoles,
  isDarkMode = true,
  ...props
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const copy = LENS_COPY[globalLens] ?? LENS_COPY.CLASSICAL;
  const plain = globalLens === 'INTUITIVE';
  const plainRef = useRef(plain);
  plainRef.current = plain;

  const [viewMode, setViewMode] = useState<ViewMode>('FOCUS');
  const [telemetryDisplay, setTelemetryDisplay] = useState<TelemetryDisplayMode>('VISUAL');
  const [profile, setProfile] = useState<ResonanceProfile | null>(() => loadProfile());
  const [records, setRecords] = useState<PersonalRecords>(() => loadRecords());
  const [bandMode, setBandMode] = useState<MayerBandMode>(() => (loadProfile() ? 'PERSONAL' : 'NARROW'));
  const [traceUnits, setTraceUnits] = useState<TraceUnits>('BPM');
  const [isFrozen, setIsFrozen] = useState(false);
  const [showRefSine, setShowRefSine] = useState(true);
  const [showBreathOverlay, setShowBreathOverlay] = useState(true);
  const [blindFlightOn, setBlindFlightOn] = useState(false);

  // Unified opt-in audio drawer (zero surprise sounds)
  const [audioPrefs, setAudioPrefs] = useState<AudioPrefs>(() => loadAudioPrefs());
  const [showAudioDrawer, setShowAudioDrawer] = useState(false);
  const [cueNotice, setCueNotice] = useState<CueNotice | null>(null);
  const cueNoticeTimerRef = useRef<number | null>(null);

  // Pre-flight Sweep selector + End-of-Session Recap
  const [showSweepPreflight, setShowSweepPreflight] = useState(false);
  const [sweepPreset, setSweepPreset] = useState<SweepPreset>('QUICK');
  const [recap, setRecap] = useState<SessionRecap | null>(null);

  const [ui, setUi] = useState<UiState>(INITIAL_UI);
  const [finderView, setFinderView] = useState<{
    active: boolean;
    rates: number[];
    stepIdx: number;
    results: FinderStepResult[];
  }>({
    active: false,
    rates: SWEEP_PRESETS.FULL.rates,
    stepIdx: 0,
    results: []
  });
  const [trainerView, setTrainerView] = useState<{ active: boolean; rateBpm: number }>({
    active: false,
    rateBpm: loadProfile()?.rateBpm ?? 6.0
  });
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [hoveredHistory, setHoveredHistory] = useState<HistorySample | null>(null);

  const uiRef = useRef(ui);
  uiRef.current = ui;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const audioPrefsRef = useRef(audioPrefs);
  audioPrefsRef.current = audioPrefs;
  const blindFlightRef = useRef(blindFlightOn);
  blindFlightRef.current = blindFlightOn;
  const traceUnitsRef = useRef(traceUnits);
  traceUnitsRef.current = traceUnits;
  const showBreathRef = useRef(showBreathOverlay);
  showBreathRef.current = showBreathOverlay;

  const updateAudioPrefs = useCallback((patch: Partial<AudioPrefs>) => {
    setAudioPrefs(prev => {
      const next = { ...prev, ...patch };
      audioPrefsRef.current = next;
      saveAudioPrefs(next);
      if (patch.harmonicHum !== undefined) {
        if (patch.harmonicHum) mayerHarmonicAudio.start();
        else mayerHarmonicAudio.stop();
      }
      return next;
    });
  }, []);

  const muteAllAudio = useCallback(() => {
    mayerHarmonicAudio.stop();
    sensoryCueEngine.cancelSpeech();
    updateAudioPrefs({
      harmonicHum: false,
      spokenGuide: false,
      milestoneChimes: false,
      breathTicks: false
    });
  }, [updateAudioPrefs]);

  // Keep harmonicHum state synced if AudioArbiter preempts our drone
  useEffect(() => {
    return mayerHarmonicAudio.subscribe(active => {
      setAudioPrefs(prev => {
        if (prev.harmonicHum === active) return prev;
        const next = { ...prev, harmonicHum: active };
        audioPrefsRef.current = next;
        return next;
      });
    });
  }, []);

  useEffect(() => {
    if (props.isMinimized || !props.isPowered) {
      mayerHarmonicAudio.stop();
    }
    return () => {
      mayerHarmonicAudio.stop();
      if (cueNoticeTimerRef.current) window.clearTimeout(cueNoticeTimerRef.current);
    };
  }, [props.isMinimized, props.isPowered]);

  const flashCueNotice = useCallback((soundLabel: string, reason: string, tone: CueNotice['tone'] = 'emerald') => {
    setCueNotice({ soundLabel, reason, tone, at: Date.now() });
    if (cueNoticeTimerRef.current) window.clearTimeout(cueNoticeTimerRef.current);
    cueNoticeTimerRef.current = window.setTimeout(() => setCueNotice(null), 5000);
  }, []);

  const triggerEventCue = useCallback(
    (
      kind: 'lock' | 'milestone' | 'sweepStep' | 'breathInhale' | 'breathExhale',
      opts?: { reason?: string; spoken?: string; tierIdx?: number; preview?: boolean }
    ) => {
      const cfg = audioPrefsRef.current;

      if (kind === 'breathInhale' || kind === 'breathExhale') {
        if (opts?.preview || cfg.breathTicks) {
          const isIn = kind === 'breathInhale';
          sensoryCueEngine.playChime('crystal', {
            freqHz: isIn ? 440 : 330,
            gainScale: 0.14,
            force: true
          });
          if (opts?.preview) {
            flashCueNotice(
              isIn ? 'Higher tick (Inhale)' : 'Lower tick (Exhale)',
              isIn ? 'Soft cue to start breathing in' : 'Soft cue to start breathing out',
              'amber'
            );
          }
        }
        return;
      }

      const playChime = opts?.preview || cfg.milestoneChimes;
      const playVoice = !opts?.preview && cfg.spokenGuide && Boolean(opts?.spoken);

      if (kind === 'lock') {
        if (playChime) {
          sensoryCueEngine.playChime('lock', { gainScale: 0.32, force: true });
          flashCueNotice('Rising chord', opts?.reason ?? 'Wave locked inside target zone (≥ 60%)', 'emerald');
        } else if (playVoice) {
          flashCueNotice('Spoken guide', opts?.reason ?? 'Wave locked inside target zone', 'emerald');
        }
        if (playVoice && opts?.spoken) {
          sensoryCueEngine.speak(opts.spoken, { interrupt: true, force: true });
        }
        return;
      }

      if (kind === 'milestone') {
        if (playChime) {
          const idx = opts?.tierIdx ?? 1;
          sensoryCueEngine.playChime('bowl', { freqHz: 216 + idx * 36, gainScale: 0.36, force: true });
          flashCueNotice('Singing bowl', opts?.reason ?? 'Lock streak milestone reached', 'emerald');
        } else if (playVoice) {
          flashCueNotice('Spoken guide', opts?.reason ?? 'Lock streak milestone reached', 'emerald');
        }
        if (playVoice && opts?.spoken) {
          sensoryCueEngine.speak(opts.spoken, { interrupt: true, force: true });
        }
        return;
      }

      if (kind === 'sweepStep') {
        if (playChime) {
          sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.26, force: true });
          window.setTimeout(() => {
            sensoryCueEngine.playChime('crystal', { freqHz: 660, gainScale: 0.26, force: true });
          }, 140);
          flashCueNotice('Double chime', opts?.reason ?? 'Sweep advancing to next pace', 'violet');
        } else if (playVoice) {
          flashCueNotice('Spoken guide', opts?.reason ?? 'Sweep advancing to next pace', 'violet');
        }
        if (playVoice && opts?.spoken) {
          sensoryCueEngine.speak(opts.spoken, { interrupt: true, force: true });
        }
      }
    },
    [flashCueNotice]
  );

  // Active target corridor (auto-centers around active Sweep step or saved Personal RF)
  const targetRateBpm = finderView.active
    ? finderView.rates[finderView.stepIdx] ?? 6.0
    : trainerView.active
    ? trainerView.rateBpm
    : profile?.rateBpm ?? 6.0;
  const targetHz = targetRateBpm / 60;
  const targetHzRef = useRef(targetHz);
  targetHzRef.current = targetHz;

  const bandBounds: [number, number] = useMemo(() => {
    if (finderView.active) {
      const f = (finderView.rates[finderView.stepIdx] ?? 6.0) / 60;
      return [Math.max(0.04, f - 0.025), Math.min(0.16, f + 0.025)];
    }
    if (bandMode === 'PERSONAL' && profile) {
      const f = profile.rateBpm / 60;
      return [Math.max(0.04, f - 0.02), Math.min(0.16, f + 0.02)];
    }
    return bandMode === 'WIDE' ? [0.05, 0.15] : [0.08, 0.12];
  }, [bandMode, profile, finderView.active, finderView.rates, finderView.stepIdx]);

  const bandRef = useRef(bandBounds);
  bandRef.current = bandBounds;

  // ---- live data refs ----
  const waveRef = useRef<number[]>([]);
  const waveTimeRef = useRef(0);
  const specFreqRef = useRef<number[]>([]);
  const specPsdRef = useRef<number[]>([]);
  const welchPsdRef = useRef<{ freqs: number[]; psd: number[]; segments: number }>({ freqs: [], psd: [], segments: 0 });
  const frozenRef = useRef(isFrozen);
  frozenRef.current = isFrozen;

  const traceHoverRef = useRef<number | null>(null);
  const psdHoverRef = useRef<number | null>(null);

  useEffect(() => {
    if (frozenRef.current || !waveform || waveform.length === 0) return;
    const vals = new Array<number>(waveform.length);
    for (let i = 0; i < waveform.length; i++) {
      const v = waveform[i].v;
      vals[i] = Number.isFinite(v) ? v : 0;
    }
    waveRef.current = vals;
    waveTimeRef.current = performance.now();
  }, [waveform]);

  useEffect(() => {
    if (frozenRef.current || !spectrum || spectrum.length === 0) return;
    const pts = spectrum.filter(p => p.f >= 0.01 && p.f <= 0.4);
    const freqs = pts.map(p => p.f);
    const psd = pts.map(p => Math.max(0, Number.isFinite(p.p) ? p.p : 0));
    const prev = specPsdRef.current;
    if (prev.length === psd.length && specFreqRef.current[0] === freqs[0]) {
      for (let i = 0; i < psd.length; i++) psd[i] = prev[i] + (psd[i] - prev[i]) * 0.35;
    }
    specFreqRef.current = freqs;
    specPsdRef.current = psd;
  }, [spectrum]);

  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;

  // ---- breath buffer (finder, inline trainer, or Breath Studio bridge), 4 Hz ----
  const breathBufRef = useRef<{ t: number; v: number }[]>([]);
  const breathMetaRateRef = useRef(0);
  const lastPacerPhaseRef = useRef<'INHALE' | 'EXHALE' | null>(null);
  const finderRef = useRef<FinderState>({
    active: false,
    rates: SWEEP_PRESETS.FULL.rates,
    stepIdx: 0,
    stepStart: 0,
    results: [],
    acc: { swing: 0, lock: 0, lf: 0, n: 0 }
  });
  const trainerRef = useRef<TrainerState>({
    active: false,
    rateBpm: profile?.rateBpm ?? 6.0,
    startMs: 0
  });

  const sampleInternalPacer = (now: number): { volume: number; phase: 'INHALE' | 'EXHALE'; rateBpm: number } | null => {
    const f = finderRef.current;
    if (f.active) {
      const rate = f.rates[f.stepIdx] ?? 6.0;
      const st = pacedBreathVolume((now - f.stepStart) / 1000, rate, INHALE_FRAC);
      return { volume: st.volume, phase: st.phase, rateBpm: rate };
    }
    const tr = trainerRef.current;
    if (tr.active) {
      const st = pacedBreathVolume((now - tr.startMs) / 1000, tr.rateBpm, INHALE_FRAC);
      return { volume: st.volume, phase: st.phase, rateBpm: tr.rateBpm };
    }
    return null;
  };

  useEffect(() => {
    const id = window.setInterval(() => {
      if (frozenRef.current) return;
      const now = performance.now();
      const buf = breathBufRef.current;
      let v: number | null = null;

      const internal = sampleInternalPacer(now);
      if (internal) {
        v = internal.volume;
        breathMetaRateRef.current = internal.rateBpm;
        if (lastPacerPhaseRef.current && lastPacerPhaseRef.current !== internal.phase) {
          triggerEventCue(internal.phase === 'INHALE' ? 'breathInhale' : 'breathExhale');
        }
        lastPacerPhaseRef.current = internal.phase;
      } else {
        lastPacerPhaseRef.current = null;
        const snap = breathSessionBridge.getSnapshot();
        if (snap && snap.isRunning && Number.isFinite(snap.orbScale)) {
          v = Math.max(0, Math.min(1, (snap.orbScale - 0.28) / 0.72));
          if (typeof snap.rateBpm === 'number' && Number.isFinite(snap.rateBpm) && snap.rateBpm > 0) {
            breathMetaRateRef.current = snap.rateBpm;
          } else {
            const m = /([\d.]+)\s*\/m/.exec(snap.metaText || '');
            breathMetaRateRef.current = m ? parseFloat(m[1]) : 0;
          }
        }
      }

      if (v === null) {
        if (buf.length && now - buf[buf.length - 1].t > 5000) breathBufRef.current = [];
        return;
      }
      buf.push({ t: now, v });
      const cutoff = now - TRACE_SEC * 1000;
      while (buf.length && buf[0].t < cutoff) buf.shift();

      if (mayerHarmonicAudio.isActive()) {
        mayerHarmonicAudio.update(uiRef.current.lock, uiRef.current.phaseDeg, v);
      }
    }, 1000 / FS);
    return () => window.clearInterval(id);
  }, [triggerEventCue]);

  // ---- 1 Hz analysis tick ----
  const historyRef = useRef<HistorySample[]>([]);
  const smoothRef = useRef({ peak: 0, power: 0, lock: 0, q: 0, swing: 0, primed: false });
  const lockStateRef = useRef({ locked: false, pending: 0 });
  const sessionRef = useRef({
    ticks: 0,
    lockedTicks: 0,
    streak: 0,
    longest: 0,
    unassistedStreak: 0,
    swingSum: 0,
    swingN: 0,
    swingPeak: 0,
    highestTierIdx: 0,
    newBestSwing: false,
    newBestStreak: false,
    newBestUnassisted: false
  });
  const practiceSnapRef = useRef<{
    startTick: number;
    startLocked: number;
    bestStreak: number;
    peakSwing: number;
    swingSum: number;
    swingN: number;
  }>({ startTick: 0, startLocked: 0, bestStreak: 0, peakSwing: 0, swingSum: 0, swingN: 0 });

  const tickRef = useRef(0);
  const psdFluidRef = useRef(new SpectrumFluid({ floor: 0 }));
  const psdXsRef = useRef(new Float32Array(0));
  const psdYsRef = useRef(new Float32Array(0));
  const peakGlideRef = useRef(0);
  const breathGlideRef = useRef(0);
  const traceScaleRef = useRef(0);

  const runTick = useCallback(() => {
    const now = performance.now();
    const band = bandRef.current;
    const wave = waveRef.current;
    const frozen = frozenRef.current;
    const dataSec = wave.length / FS;

    // 1. Welch-averaged PSD directly on 4 Hz RR buffer once >= 48 s available
    let a: MayerBandAnalysis = EMPTY_BAND_ANALYSIS;
    let welchSegments = 0;
    if (wave.length >= FS * WARMUP_SEC) {
      const wp = welchMayerPsd(wave.slice(-300 * FS), FS, 64, 0.02, 0.40);
      if (wp.freqs.length >= 8) {
        const prev = welchPsdRef.current;
        if (prev.psd.length === wp.psd.length && prev.freqs[0] === wp.freqs[0]) {
          for (let i = 0; i < wp.psd.length; i++) {
            wp.psd[i] = prev.psd[i] + (wp.psd[i] - prev.psd[i]) * 0.35;
          }
        }
        welchPsdRef.current = wp;
        welchSegments = wp.segments;
        a = analyzeMayerBand(wp.freqs, wp.psd, band);
      }
    } else if (specFreqRef.current.length > 8) {
      a = analyzeMayerBand(specFreqRef.current, specPsdRef.current, band);
    } else if (wave.length >= 128) {
      const sp = shortWindowPsd(wave.slice(-SHORT_PSD_SEC * FS), FS);
      a = analyzeMayerBand(sp.freqs, sp.psd, band);
    } else {
      const m = metricsRef.current;
      a = {
        ...EMPTY_BAND_ANALYSIS,
        power: Number.isFinite(m.power) ? m.power : 0,
        peakFreq: Number.isFinite(m.peakFreq) ? m.peakFreq : 0,
        isPeakInBand: m.peakFreq >= band[0] && m.peakFreq <= band[1],
        lockScore: Number.isFinite(m.lockScore ?? NaN) ? (m.lockScore as number) : 0
      };
    }

    // 2. Breath rate & lag-compensated phase estimation
    const breathBuf = breathBufRef.current;
    const finder = finderRef.current;
    const trainer = trainerRef.current;
    let breathBpm = 0;
    let phaseDeg: number | null = null;
    const breathSource: UiState['breathSource'] = finder.active
      ? 'FINDER'
      : trainer.active
      ? 'TRAINER'
      : breathBuf.length
      ? 'PACER'
      : null;

    if (breathBuf.length >= FS * 16) {
      breathBpm =
        breathMetaRateRef.current > 0
          ? breathMetaRateRef.current
          : estimateBreathRate(
              breathBuf.map(b => b.v),
              FS
            );

      if (breathBpm > 0 && wave.length >= FS * 25) {
        const n = Math.min(SWING_SEC * FS, wave.length);
        const hr: number[] = [];
        const br: number[] = [];
        const tEnd = waveTimeRef.current;
        let rrSum = 0;
        let rrCnt = 0;
        let bi = 0;
        for (let k = 0; k < n; k++) {
          const tk = tEnd - (n - 1 - k) * (1000 / FS);
          if (tk < breathBuf[0].t || tk > breathBuf[breathBuf.length - 1].t) continue;
          while (bi < breathBuf.length - 2 && breathBuf[bi + 1].t < tk) bi++;
          const b0 = breathBuf[bi];
          const b1 = breathBuf[Math.min(bi + 1, breathBuf.length - 1)];
          const frac = b1.t > b0.t ? (tk - b0.t) / (b1.t - b0.t) : 0;
          const rr = wave[wave.length - n + k];
          if (!(rr > 250 && rr < 2500)) continue;
          rrSum += rr;
          rrCnt++;
          hr.push(60000 / rr);
          br.push(b0.v + (b1.v - b0.v) * Math.max(0, Math.min(1, frac)));
        }
        const meanRrSec = rrCnt > 0 ? rrSum / rrCnt / 1000 : 0.85;
        const lagCompSec = meanRrSec * 0.5 + 0.12;
        phaseDeg = heartBreathPhaseDeg(hr, br, FS, breathBpm / 60, lagCompSec);
      }
    }

    // 3. Cycle-adaptive, spike-resistant HR swing
    const activeTargetHz =
      breathBpm > 0
        ? breathBpm / 60
        : a.peakFreq >= 0.045 && a.peakFreq <= 0.25
        ? a.peakFreq
        : targetHzRef.current;
    const activeCycleSec = Math.max(4, Math.min(18, 1 / Math.max(0.05, activeTargetHz)));
    const swingSlice = wave.slice(-SWING_SEC * FS);
    const robustCycleSwing = heartRateSwing(swingSlice, FS, activeCycleSec);
    const fundamentalSwing = sinusoidalHrSwing(swingSlice, FS, activeTargetHz);
    const swingRaw =
      robustCycleSwing > 0 && fundamentalSwing > 0
        ? 0.6 * robustCycleSwing + 0.4 * fundamentalSwing
        : Math.max(robustCycleSwing, fundamentalSwing);

    // 4. Short-window (64 s) step-centered analysis for Sweep
    let shortA: MayerBandAnalysis = EMPTY_BAND_ANALYSIS;
    if (finder.active && wave.length >= 128) {
      const stepHz = (finder.rates[finder.stepIdx] ?? 6.0) / 60;
      const stepBand: [number, number] = [Math.max(0.04, stepHz - 0.025), Math.min(0.16, stepHz + 0.025)];
      const sp = shortWindowPsd(wave.slice(-SHORT_PSD_SEC * FS), FS);
      shortA = analyzeMayerBand(sp.freqs, sp.psd, stepBand);
    }

    const hasData = a.peakFreq > 0 || wave.length > 16;

    // 5. Smoothed values
    const s = smoothRef.current;
    if (hasData) {
      s.peak = ema(s.peak, a.peakFreq, s.primed);
      s.power = ema(s.power, a.power, s.primed);
      s.lock = ema(s.lock, a.lockScore, s.primed);
      s.q = ema(s.q, a.q, s.primed);
      s.swing = ema(s.swing, swingRaw, s.primed);
      s.primed = true;
    }

    // 6. Hysteresis lock state
    const ls = lockStateRef.current;
    const inBand = a.isPeakInBand && s.peak >= band[0] && s.peak <= band[1];
    const wantLock = ls.locked ? !(s.lock < LOCK_EXIT || !inBand) : s.lock >= LOCK_ENTER && inBand;
    if (wantLock !== ls.locked) {
      ls.pending += 1;
      if (ls.pending >= LOCK_CONFIRM_TICKS) {
        const prevLocked = ls.locked;
        ls.locked = wantLock;
        ls.pending = 0;
        if (!prevLocked && ls.locked) {
          triggerEventCue('lock', {
            reason: `Wave locked inside ${band[0].toFixed(2)}–${band[1].toFixed(2)} Hz (${s.lock.toFixed(0)}%)`,
            spoken: plainRef.current ? 'In the groove. Stay relaxed.' : 'Baroreflex locked.'
          });
        }
      }
    } else {
      ls.pending = 0;
    }

    if (mayerHarmonicAudio.isActive()) {
      mayerHarmonicAudio.update(s.lock, phaseDeg, null);
    }

    // 7. Session stats, Practice recap accumulators, Mastery tiers & Personal Records
    const ss = sessionRef.current;
    const ps = practiceSnapRef.current;
    let recordsMutated = false;
    const rec = { ...recordsRef.current };

    if (!frozen && hasData) {
      ss.ticks += 1;
      if (ls.locked) {
        ss.lockedTicks += 1;
        ss.streak += 1;
        ss.longest = Math.max(ss.longest, ss.streak);
        if (trainer.active) ps.bestStreak = Math.max(ps.bestStreak, ss.streak);
        rec.totalLockedSec += 1;
        recordsMutated = true;

        const isBlindEngaged =
          (blindFlightRef.current && ss.streak >= BLIND_FLIGHT_ENGAGE_SEC) || breathSource === null;
        if (isBlindEngaged) {
          ss.unassistedStreak += 1;
          if (ss.unassistedStreak > rec.bestUnassistedSec) {
            rec.bestUnassistedSec = ss.unassistedStreak;
            ss.newBestUnassisted = true;
          }
        }

        if (ss.streak > rec.longestStreakSec) {
          rec.longestStreakSec = ss.streak;
          ss.newBestStreak = true;
        }

        const tierIdx = MASTERY_TIERS.reduce((best, t, idx) => (ss.streak >= t.minSec ? idx : best), 0);
        if (tierIdx > ss.highestTierIdx) {
          ss.highestTierIdx = tierIdx;
          if (tierIdx >= 1) {
            const tier = MASTERY_TIERS[tierIdx];
            triggerEventCue('milestone', {
              tierIdx,
              reason: `Milestone: ${plainRef.current ? tier.plainLabel : tier.label} (${fmtDuration(tier.minSec)} lock)`,
              spoken: `${plainRef.current ? tier.plainLabel : tier.label} milestone reached.`
            });
          }
        }
      } else {
        ss.streak = 0;
        ss.unassistedStreak = 0;
      }

      if (swingRaw > 0) {
        ss.swingSum += swingRaw;
        ss.swingN += 1;
        ss.swingPeak = Math.max(ss.swingPeak, s.swing);
        if (trainer.active) {
          ps.swingSum += swingRaw;
          ps.swingN += 1;
          ps.peakSwing = Math.max(ps.peakSwing, s.swing);
        }
        if (s.swing > rec.bestSwingBpm && ss.ticks >= 25 && s.swing < 55) {
          rec.bestSwingBpm = s.swing;
          ss.newBestSwing = true;
          recordsMutated = true;
        }
      }
    }

    if (recordsMutated) {
      recordsRef.current = rec;
      if (ss.ticks % 5 === 0 || ss.newBestSwing || ss.newBestStreak || ss.newBestUnassisted) {
        saveRecords(rec);
        setRecords(rec);
      }
    }

    // 8. History ribbon
    tickRef.current += 1;
    if (!frozen && hasData && tickRef.current % HISTORY_EVERY_TICKS === 0) {
      const h = historyRef.current;
      h.push({
        t: Date.now(),
        locked: ls.locked,
        score: s.lock,
        peakHz: s.peak,
        swingBpm: s.swing,
        breathBpm,
        phaseDeg
      });
      if (h.length > HISTORY_SLOTS) h.splice(0, h.length - HISTORY_SLOTS);
    }

    // 9. Resonance Sweep progression
    let finderElapsedSec = 0;
    let finderLiveSwing = 0;
    let finderLiveLock = 0;
    if (finder.active && !frozen) {
      const elapsed = (now - finder.stepStart) / 1000;
      finderElapsedSec = elapsed;
      if (elapsed >= FINDER_SETTLE_SEC && wave.length >= 128) {
        finder.acc.swing += swingRaw;
        finder.acc.lock += shortA.lockScore;
        finder.acc.lf += shortA.power;
        finder.acc.n += 1;
      }
      finderLiveSwing = finder.acc.n > 0 ? finder.acc.swing / finder.acc.n : swingRaw;
      finderLiveLock = finder.acc.n > 0 ? finder.acc.lock / finder.acc.n : shortA.lockScore;

      if (elapsed >= FINDER_STEP_SEC) {
        const n = Math.max(1, finder.acc.n);
        const swing = finder.acc.swing / n;
        const lock = finder.acc.lock / n;
        finder.results = [
          ...finder.results,
          {
            rateBpm: finder.rates[finder.stepIdx],
            swingBpm: swing,
            lockScore: lock,
            lfPower: finder.acc.lf / n,
            samples: finder.acc.n,
            composite: swing * (0.6 + 0.4 * (lock / 100))
          }
        ];
        finder.acc = { swing: 0, lock: 0, lf: 0, n: 0 };

        if (finder.stepIdx + 1 < finder.rates.length) {
          finder.stepIdx += 1;
          finder.stepStart = now;
          const nextRate = finder.rates[finder.stepIdx];
          triggerEventCue('sweepStep', {
            reason: `Sweep Step ${finder.stepIdx + 1}/${finder.rates.length}: slowing to ${nextRate.toFixed(1)} breaths/min`,
            spoken: `Next pace: ${nextRate.toFixed(1)} breaths per minute.`
          });
        } else {
          finder.active = false;
          const scored = finder.results.filter(r => r.samples > 0);
          let discovered: number | undefined;
          if (scored.length) {
            const best = scored.reduce((x, y) => (y.composite > x.composite ? y : x));
            discovered = best.rateBpm;
            const p: ResonanceProfile = { rateBpm: best.rateBpm, timestamp: Date.now(), steps: finder.results };
            saveProfile(p);
            setProfile(p);
            setBandMode('PERSONAL');
            setTrainerView(tv => ({ ...tv, rateBpm: best.rateBpm }));
            triggerEventCue('sweepStep', {
              reason: `Sweep complete — your best pace is ${best.rateBpm.toFixed(1)} breaths/min`,
              spoken: `Sweep complete. Your best resonance pace is ${best.rateBpm.toFixed(1)} breaths per minute.`
            });
          }
          const peakStepSwing = finder.results.reduce((m, r) => Math.max(m, r.swingBpm), 0);
          const meanStepSwing = finder.results.length
            ? finder.results.reduce((sum, r) => sum + r.swingBpm, 0) / finder.results.length
            : 0;
          setRecap({
            kind: 'SWEEP',
            durationSec: finder.rates.length * FINDER_STEP_SEC,
            timeInLockPct: ss.ticks > 0 ? (ss.lockedTicks / ss.ticks) * 100 : 0,
            longestStreakSec: ss.longest,
            meanSwingBpm: meanStepSwing,
            peakSwingBpm: peakStepSwing,
            discoveredRateBpm: discovered,
            sweepSteps: finder.results,
            earnedNewBest: ss.newBestSwing || ss.newBestStreak
          });
        }
        setFinderView({ active: finder.active, rates: finder.rates, stepIdx: finder.stepIdx, results: finder.results });
      }
    }

    setUi({
      tick: tickRef.current,
      dataSec,
      peakHz: s.peak,
      isPeakInBand: inBand,
      power: s.power,
      lock: s.lock,
      q: s.q,
      swing: s.swing,
      locked: ls.locked,
      breathBpm,
      breathSource,
      phaseDeg,
      sessionTicks: ss.ticks,
      lockedTicks: ss.lockedTicks,
      currentStreakSec: ss.streak,
      longestStreakSec: ss.longest,
      unassistedStreakSec: ss.unassistedStreak,
      swingMean: ss.swingN ? ss.swingSum / ss.swingN : 0,
      swingPeak: ss.swingPeak,
      welchSegments,
      hasData,
      finderElapsedSec,
      finderLiveSwing,
      finderLiveLock,
      newBestFlags: {
        swing: ss.newBestSwing,
        streak: ss.newBestStreak,
        unassisted: ss.newBestUnassisted
      }
    });
  }, [triggerEventCue]);

  useEffect(() => {
    if (props.isMinimized || !props.isPowered) return;
    const id = window.setInterval(runTick, 1000);
    return () => window.clearInterval(id);
  }, [runTick, props.isMinimized, props.isPowered]);

  // ---- actions ----
  const handleToggleFreeze = () => setIsFrozen(v => !v);

  const resetSession = () => {
    sessionRef.current = {
      ticks: 0,
      lockedTicks: 0,
      streak: 0,
      longest: 0,
      unassistedStreak: 0,
      swingSum: 0,
      swingN: 0,
      swingPeak: 0,
      highestTierIdx: 0,
      newBestSwing: false,
      newBestStreak: false,
      newBestUnassisted: false
    };
    historyRef.current = [];
    setHoveredHistory(null);
    setRecap(null);
    setUi(u => ({
      ...u,
      sessionTicks: 0,
      lockedTicks: 0,
      currentStreakSec: 0,
      longestStreakSec: 0,
      unassistedStreakSec: 0,
      swingMean: 0,
      swingPeak: 0,
      newBestFlags: { swing: false, streak: false, unassisted: false }
    }));
  };

  const startFinder = (preset: SweepPreset) => {
    const rates = SWEEP_PRESETS[preset].rates;
    setShowSweepPreflight(false);
    setRecap(null);
    trainerRef.current.active = false;
    setTrainerView(v => ({ ...v, active: false }));
    finderRef.current = {
      active: true,
      rates,
      stepIdx: 0,
      stepStart: performance.now(),
      results: [],
      acc: { swing: 0, lock: 0, lf: 0, n: 0 }
    };
    breathBufRef.current = [];
    setFinderView({ active: true, rates, stepIdx: 0, results: [] });
  };

  const stopFinder = () => {
    const f = finderRef.current;
    f.active = false;
    breathBufRef.current = [];
    setFinderView(v => ({ ...v, active: false }));
    if (f.results.length > 0) {
      const peakStepSwing = f.results.reduce((m, r) => Math.max(m, r.swingBpm), 0);
      const meanStepSwing = f.results.reduce((sum, r) => sum + r.swingBpm, 0) / f.results.length;
      const ss = sessionRef.current;
      setRecap({
        kind: 'SWEEP',
        durationSec: f.results.length * FINDER_STEP_SEC,
        timeInLockPct: ss.ticks > 0 ? (ss.lockedTicks / ss.ticks) * 100 : 0,
        longestStreakSec: ss.longest,
        meanSwingBpm: meanStepSwing,
        peakSwingBpm: peakStepSwing,
        sweepSteps: f.results,
        earnedNewBest: ss.newBestSwing || ss.newBestStreak
      });
    }
  };

  const startPersonalTrainer = (rateOverride?: number) => {
    const rate = rateOverride ?? profileRef.current?.rateBpm ?? 6.0;
    setShowSweepPreflight(false);
    setRecap(null);
    finderRef.current.active = false;
    setFinderView(v => ({ ...v, active: false }));
    trainerRef.current = {
      active: true,
      rateBpm: rate,
      startMs: performance.now()
    };
    const ss = sessionRef.current;
    practiceSnapRef.current = {
      startTick: ss.ticks,
      startLocked: ss.lockedTicks,
      bestStreak: 0,
      peakSwing: 0,
      swingSum: 0,
      swingN: 0
    };
    breathBufRef.current = [];
    setTrainerView({ active: true, rateBpm: rate });
    if (profileRef.current) setBandMode('PERSONAL');
  };

  const finishPersonalTrainer = () => {
    const tr = trainerRef.current;
    const elapsedSec = tr.startMs > 0 ? Math.round((performance.now() - tr.startMs) / 1000) : 0;
    tr.active = false;
    breathBufRef.current = [];
    setTrainerView(v => ({ ...v, active: false }));

    if (elapsedSec >= 15) {
      const ss = sessionRef.current;
      const ps = practiceSnapRef.current;
      const dTicks = Math.max(1, ss.ticks - ps.startTick);
      const dLocked = Math.max(0, ss.lockedTicks - ps.startLocked);
      setRecap({
        kind: 'PRACTICE',
        durationSec: elapsedSec,
        timeInLockPct: (dLocked / dTicks) * 100,
        longestStreakSec: ps.bestStreak,
        meanSwingBpm: ps.swingN > 0 ? ps.swingSum / ps.swingN : uiRef.current.swing,
        peakSwingBpm: ps.peakSwing || uiRef.current.swing,
        earnedNewBest: ss.newBestSwing || ss.newBestStreak || ss.newBestUnassisted
      });
    }
  };

  const syncToBreathStudio = (rateBpm: number) => {
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.onSetRateBpm) {
      trainerRef.current.active = false;
      setTrainerView(v => ({ ...v, active: false }));
      snap.onSetRateBpm(rateBpm, true);
      setSavedNote(`Breath Studio tuned to ${rateBpm.toFixed(1)}/min`);
      window.setTimeout(() => setSavedNote(null), 3500);
    } else {
      startPersonalTrainer(rateBpm);
    }
  };

  const timeInLockPct = ui.sessionTicks > 0 ? (ui.lockedTicks / ui.sessionTicks) * 100 : 0;

  const saveSnapshot = () => {
    const wave = waveRef.current;
    const meanRr = wave.length ? wave.reduce((x, y) => x + y, 0) / wave.length : 0;
    const derivedBpm = meanRr > 0 ? 60000 / meanRr : 0;
    appendCoherenceSession({
      bpm: bpm && bpm > 0 ? bpm : Math.round(derivedBpm),
      rmssd: rmssd ?? 0,
      coherenceScore: coherenceScore ?? Math.round(ui.lock),
      syntropyIndex: syntropyIndex ?? 0,
      breathCadenceBpm: ui.breathBpm || profile?.rateBpm || 0,
      captureMode: 'instant',
      note: `Mayer: peak ${ui.peakHz.toFixed(3)} Hz · lock ${ui.lock.toFixed(0)}% · swing ${ui.swing.toFixed(1)} bpm · time-in-lock ${timeInLockPct.toFixed(0)}% · streak ${fmtDuration(ui.longestStreakSec)}${
        profile ? ` · RF ${profile.rateBpm.toFixed(1)}/min` : ''
      }`
    });
    setSavedNote(plain ? 'Saved to Calm Journal' : 'Saved to Coherence Memory');
    window.setTimeout(() => setSavedNote(null), 4000);
  };

  const exportCsv = () => {
    const lines = ['section,timestamp_iso,peak_hz,lock_score,locked,hr_swing_bpm,breath_bpm,hr_breath_phase_deg'];
    historyRef.current.forEach(h => {
      lines.push(
        [
          'history',
          new Date(h.t).toISOString(),
          h.peakHz.toFixed(4),
          h.score.toFixed(1),
          h.locked ? 1 : 0,
          h.swingBpm.toFixed(2),
          h.breathBpm ? h.breathBpm.toFixed(2) : '',
          h.phaseDeg !== null ? h.phaseDeg.toFixed(0) : ''
        ].join(',')
      );
    });
    const steps = finderView.results.length ? finderView.results : profile?.steps ?? [];
    if (steps.length) {
      lines.push('');
      lines.push('section,rate_bpm,hr_swing_bpm,lock_score,lf_power_ms2,samples,composite');
      steps.forEach(r =>
        lines.push(
          ['finder', r.rateBpm, r.swingBpm.toFixed(2), r.lockScore.toFixed(1), r.lfPower.toFixed(1), r.samples, r.composite.toFixed(3)].join(',')
        )
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mayer-session-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // ---- palette ----
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            axis: '#64748b',
            grid: 'rgba(148,163,184,0.12)',
            text: '#94a3b8',
            textStrong: '#e2e8f0',
            wave: '#38bdf8',
            ref: 'rgba(251,191,36,0.48)',
            psd: '#fbbf24',
            psdFill: 'rgba(251,191,36,0.16)',
            band: 'rgba(251,191,36,0.10)',
            breath: '#a78bfa',
            breathFill: 'rgba(16,185,129,0.15)',
            ghostPb: 'rgba(16,185,129,0.34)',
            lock: '#10b981',
            open: '#f59e0b',
            empty: 'rgba(148,163,184,0.10)',
            probeBg: 'rgba(15,23,42,0.94)',
            probeBorder: 'rgba(148,163,184,0.28)'
          }
        : {
            axis: '#94a3b8',
            grid: 'rgba(71,85,105,0.12)',
            text: '#475569',
            textStrong: '#0f172a',
            wave: '#0284c7',
            ref: 'rgba(217,119,6,0.55)',
            psd: '#d97706',
            psdFill: 'rgba(217,119,6,0.14)',
            band: 'rgba(217,119,6,0.10)',
            breath: '#7c3aed',
            breathFill: 'rgba(5,150,105,0.13)',
            ghostPb: 'rgba(5,150,105,0.38)',
            lock: '#059669',
            open: '#d97706',
            empty: 'rgba(71,85,105,0.10)',
            probeBg: 'rgba(255,255,255,0.95)',
            probeBorder: 'rgba(100,116,139,0.28)'
          },
    [isDarkMode]
  );

  // ---- canvas draws ----
  const drawTrace = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const padL = 38;
      const padR = 10;
      const padT = 12;
      const padB = 18;
      const w = width - padL - padR;
      const h = height - padT - padB;
      const n = TRACE_SEC * FS;
      const rawRr = waveRef.current.slice(-n);

      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = pal.text;
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;

      for (let s = 0; s <= TRACE_SEC; s += 10) {
        const x = padL + w - (s / TRACE_SEC) * w;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + h);
        ctx.stroke();
        if (s % 30 === 0) {
          ctx.textAlign = 'center';
          ctx.fillText(s === 0 ? 'now' : plainRef.current ? `${s}s ago` : `-${s}s`, x, height - 4);
        }
      }

      if (rawRr.length < 16) {
        ctx.textAlign = 'center';
        ctx.fillText(plainRef.current ? 'Waiting for your heartbeat…' : 'Awaiting RR oscillation…', padL + w / 2, padT + h / 2);
        return;
      }

      const isBpm = traceUnitsRef.current === 'BPM';
      const series = isBpm ? rrToInstantHr(rawRr) : rawRr;
      const x = detrend(series);
      let mx = isBpm ? 2 : 12;
      for (let i = 0; i < x.length; i++) mx = Math.max(mx, Math.abs(x[i]));

      const prev = traceScaleRef.current;
      const targetScale = mx * 1.18;
      const scale =
        prev <= 0 || Math.abs(Math.log(Math.max(1e-3, targetScale) / Math.max(1e-3, prev))) > 1.2
          ? targetScale
          : targetScale > prev
          ? targetScale
          : prev + (targetScale - prev) * 0.08;
      traceScaleRef.current = scale;

      const yOf = (v: number) => padT + h / 2 - (v / scale) * (h / 2);
      const xOf = (i: number) => padL + w - ((x.length - 1 - i) / n) * w;

      ctx.strokeStyle = pal.grid;
      ctx.beginPath();
      ctx.moveTo(padL, yOf(0));
      ctx.lineTo(padL + w, yOf(0));
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.text;
      ctx.fillText(`+${isBpm ? scale.toFixed(1) : scale.toFixed(0)}`, padL - 5, padT + 9);
      ctx.fillText(`-${isBpm ? scale.toFixed(1) : scale.toFixed(0)}`, padL - 5, padT + h);
      ctx.fillText(isBpm ? 'Δbpm' : 'ms', padL - 5, yOf(0) + 3);

      // Ghost Personal Best swing envelope in BPM mode
      const pbSwing = recordsRef.current.bestSwingBpm;
      if (isBpm && pbSwing >= 4 && pbSwing / 2 < scale * 0.96) {
        const yHi = yOf(pbSwing / 2);
        const yLo = yOf(-pbSwing / 2);
        ctx.save();
        ctx.setLineDash([2, 4]);
        ctx.strokeStyle = pal.ghostPb;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, yHi);
        ctx.lineTo(padL + w, yHi);
        ctx.moveTo(padL, yLo);
        ctx.lineTo(padL + w, yLo);
        ctx.stroke();
        ctx.fillStyle = pal.ghostPb;
        ctx.textAlign = 'left';
        ctx.fillText(`PB ${pbSwing.toFixed(1)} bpm`, padL + 4, Math.max(padT + 9, yHi - 3));
        ctx.restore();
      }

      // Live Breath Overlay ("Wave Surfing")
      const breathBuf = breathBufRef.current;
      const tEnd = waveTimeRef.current;
      const breathPts: { px: number; py: number; yWave: number }[] = [];
      if (showBreathRef.current && breathBuf.length >= 4 && tEnd > 0) {
        const bAmp = scale * 0.72;
        let bi = 0;
        for (let i = 0; i < x.length; i++) {
          const ti = tEnd - (x.length - 1 - i) * (1000 / FS);
          if (ti < breathBuf[0].t || ti > breathBuf[breathBuf.length - 1].t) continue;
          while (bi < breathBuf.length - 2 && breathBuf[bi + 1].t < ti) bi++;
          const b0 = breathBuf[bi];
          const b1 = breathBuf[Math.min(bi + 1, breathBuf.length - 1)];
          const frac = b1.t > b0.t ? Math.max(0, Math.min(1, (ti - b0.t) / (b1.t - b0.t))) : 0;
          const vNorm = (b0.v + (b1.v - b0.v) * frac) * 2 - 1;
          const bVal = (isBpm ? 1 : -1) * vNorm * bAmp;
          breathPts.push({ px: xOf(i), py: yOf(bVal), yWave: yOf(x[i]) });
        }

        const inSync = uiRef.current.locked && (uiRef.current.phaseDeg === null || Math.abs(uiRef.current.phaseDeg) <= 35);
        if (inSync && breathPts.length >= 4) {
          ctx.save();
          ctx.fillStyle = pal.breathFill;
          ctx.beginPath();
          ctx.moveTo(breathPts[0].px, breathPts[0].yWave);
          for (let i = 1; i < breathPts.length; i++) ctx.lineTo(breathPts[i].px, breathPts[i].yWave);
          for (let i = breathPts.length - 1; i >= 0; i--) ctx.lineTo(breathPts[i].px, breathPts[i].py);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        if (breathPts.length >= 2) {
          ctx.save();
          ctx.strokeStyle = pal.breath;
          ctx.globalAlpha = 0.74;
          ctx.lineWidth = 1.6;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(breathPts[0].px, breathPts[0].py);
          for (let i = 1; i < breathPts.length; i++) ctx.lineTo(breathPts[i].px, breathPts[i].py);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Adaptive reference sinusoid
      if (showRefSine) {
        const refHz = targetHzRef.current || 0.1;
        const fit = fitSinusoid(x, FS, refHz);
        if (fit.amp > 0) {
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = pal.ref;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          for (let i = 0; i < x.length; i++) {
            const v = fit.amp * Math.cos((2 * Math.PI * refHz * i) / FS - fit.phase);
            if (i === 0) ctx.moveTo(xOf(i), yOf(v));
            else ctx.lineTo(xOf(i), yOf(v));
          }
          ctx.stroke();
          ctx.restore();
        }
      }

      // Primary HR / RR wave
      ctx.strokeStyle = uiRef.current.locked ? pal.lock : pal.wave;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < x.length; i++) {
        if (i === 0) ctx.moveTo(xOf(i), yOf(x[i]));
        else ctx.lineTo(xOf(i), yOf(x[i]));
      }
      ctx.stroke();

      // Leading live pulse dot at "now"
      const lastX = xOf(x.length - 1);
      const lastY = yOf(x[x.length - 1]);
      ctx.fillStyle = uiRef.current.locked ? pal.lock : pal.wave;
      ctx.beginPath();
      ctx.arc(lastX, lastY, 3, 0, Math.PI * 2);
      ctx.fill();

      // Interactive Crosshair Probe
      const hx = traceHoverRef.current;
      if (hx !== null && hx >= 0 && hx <= 1) {
        const px = padL + hx * w;
        const secAgo = (1 - hx) * TRACE_SEC;
        const sampleFromEnd = Math.round(secAgo * FS);
        const idx = x.length - 1 - sampleFromEnd;
        if (idx >= 0 && idx < x.length) {
          const val = x[idx];
          const py = yOf(val);
          ctx.save();
          ctx.strokeStyle = pal.axis;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(px, padT);
          ctx.lineTo(px, padT + h);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = uiRef.current.locked ? pal.lock : pal.wave;
          ctx.beginPath();
          ctx.arc(px, py, 3.5, 0, Math.PI * 2);
          ctx.fill();

          const label = `-${secAgo.toFixed(0)}s · ${val >= 0 ? '+' : ''}${isBpm ? val.toFixed(1) : val.toFixed(0)} ${isBpm ? 'bpm' : 'ms'}`;
          const tw = ctx.measureText(label).width + 12;
          const bx = Math.min(padL + w - tw - 2, Math.max(padL + 2, px + 8));
          const by = padT + 4;
          ctx.fillStyle = pal.probeBg;
          ctx.strokeStyle = pal.probeBorder;
          ctx.fillRect(bx, by, tw, 18);
          ctx.strokeRect(bx, by, tw, 18);
          ctx.fillStyle = pal.textStrong;
          ctx.textAlign = 'left';
          ctx.fillText(label, bx + 6, by + 12);
          ctx.restore();
        }
      }
    },
    [pal, showRefSine]
  );

  const drawPsd = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const padL = 10;
      const padR = 10;
      const padT = 12;
      const padB = 18;
      const w = width - padL - padR;
      const h = height - padT - padB;
      const fMin = 0.02;
      const fMax = 0.30;
      const xOf = (f: number) => padL + ((f - fMin) / (fMax - fMin)) * w;
      const band = bandRef.current;

      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = pal.band;
      ctx.fillRect(xOf(band[0]), padT, xOf(band[1]) - xOf(band[0]), h);

      ctx.fillStyle = pal.text;
      ctx.textAlign = 'center';
      [0.05, 0.1, 0.15, 0.2, 0.25].forEach(f =>
        ctx.fillText(plainRef.current ? `${(1 / f).toFixed(0)}s` : f.toFixed(2), xOf(f), height - 4)
      );

      const centerHz = Math.max(fMin, Math.min(fMax, targetHzRef.current || 0.1));
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = pal.psd;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.moveTo(xOf(centerHz), padT);
      ctx.lineTo(xOf(centerHz), padT + h);
      ctx.stroke();
      ctx.restore();

      let freqs = welchPsdRef.current.freqs;
      let psd = welchPsdRef.current.psd;
      if (freqs.length < 8) {
        freqs = specFreqRef.current;
        psd = specPsdRef.current;
      }
      if (freqs.length < 8) {
        ctx.fillStyle = pal.text;
        ctx.fillText(
          plainRef.current ? 'Collecting heartbeats for your wave spectrum…' : 'Computing Welch baroreflex spectrum…',
          padL + w / 2,
          padT + h / 2
        );
        return;
      }

      const fluid = psdFluidRef.current;
      fluid.step(freqs, psd, dt);
      const mx = Math.max(1e-6, fluid.maxIn(fMin, fMax));
      const scale = fluid.stepCeiling(mx * 1.12, dt);
      const yOf = (p: number) => padT + h - Math.min(1, Math.max(0, p / scale)) * h;

      const fv = fluid.values;
      const ff = fluid.freqs;
      const xs = psdXsRef.current.length >= ff.length ? psdXsRef.current : (psdXsRef.current = new Float32Array(ff.length));
      const ys = psdYsRef.current.length >= ff.length ? psdYsRef.current : (psdYsRef.current = new Float32Array(ff.length));
      let cnt = 0;
      for (let i = 0; i < ff.length; i++) {
        if (ff[i] < fMin || ff[i] > fMax) continue;
        xs[cnt] = xOf(ff[i]);
        ys[cnt] = yOf(fv[i]);
        cnt++;
      }
      if (cnt >= 2) {
        ctx.beginPath();
        ctx.moveTo(xs[0], padT + h);
        traceMonotoneSpline(ctx, xs, ys, cnt, true);
        ctx.lineTo(xs[cnt - 1], padT + h);
        ctx.closePath();
        ctx.fillStyle = pal.psdFill;
        ctx.fill();

        ctx.strokeStyle = pal.psd;
        ctx.lineWidth = 1.75;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, cnt);
        ctx.stroke();
      }

      const bBpm = uiRef.current.breathBpm;
      if (bBpm > 0) {
        breathGlideRef.current = breathGlideRef.current > 0 ? glide(breathGlideRef.current, bBpm / 60, 5, dt) : bBpm / 60;
        const bf = breathGlideRef.current;
        if (bf >= fMin && bf <= fMax) {
          ctx.strokeStyle = pal.breath;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(xOf(bf), padT + h);
          ctx.lineTo(xOf(bf), padT + h - 12);
          ctx.stroke();
          ctx.fillStyle = pal.breath;
          ctx.textAlign = 'center';
          ctx.fillText(plainRef.current ? 'breath' : `${bf.toFixed(2)}`, xOf(bf), padT + h - 15);
        }
      }

      const pkTarget = uiRef.current.peakHz;
      if (pkTarget >= fMin && pkTarget <= fMax) {
        peakGlideRef.current = peakGlideRef.current > 0 ? glide(peakGlideRef.current, pkTarget, 5, dt) : pkTarget;
        const pk = peakGlideRef.current;
        const pd = fluid.sampleAt(pk);
        const px = xOf(pk);
        const py = yOf(pd);
        ctx.fillStyle = uiRef.current.locked ? pal.lock : pal.psd;
        ctx.beginPath();
        ctx.arc(px, py, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.textAlign = px > padL + w - 70 ? 'right' : 'left';
        ctx.fillText(
          plainRef.current ? `every ${(1 / Math.max(0.01, pkTarget)).toFixed(1)} s` : `${pkTarget.toFixed(3)} Hz`,
          px + (ctx.textAlign === 'right' ? -7 : 7),
          Math.max(padT + 10, py - 4)
        );
      }

      const hx = psdHoverRef.current;
      if (hx !== null && hx >= 0 && hx <= 1) {
        const f = fMin + hx * (fMax - fMin);
        const px = xOf(f);
        const pd = fluid.sampleAt(f);
        const py = yOf(pd);
        ctx.save();
        ctx.strokeStyle = pal.axis;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(px, padT);
        ctx.lineTo(px, padT + h);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = pal.textStrong;
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.fill();

        const bpmEq = (f * 60).toFixed(1);
        const label = plainRef.current
          ? `${(1 / f).toFixed(1)}s (${bpmEq}/min)`
          : `${f.toFixed(3)} Hz (${bpmEq}/m) · ${pd.toFixed(0)} ms²/Hz`;
        const tw = ctx.measureText(label).width + 12;
        const bx = Math.min(padL + w - tw - 2, Math.max(padL + 2, px + 8));
        const by = padT + 2;
        ctx.fillStyle = pal.probeBg;
        ctx.strokeStyle = pal.probeBorder;
        ctx.fillRect(bx, by, tw, 18);
        ctx.strokeRect(bx, by, tw, 18);
        ctx.fillStyle = pal.textStrong;
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 6, by + 12);
        ctx.restore();
      }
    },
    [pal]
  );

  const drawRibbon = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const hist = historyRef.current;
      const slotW = width / HISTORY_SLOTS;

      const yThresh = height * (1 - LOCK_ENTER / 100);
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, yThresh);
      ctx.lineTo(width, yThresh);
      ctx.stroke();

      for (let i = 0; i < HISTORY_SLOTS; i++) {
        const sample = hist[hist.length - HISTORY_SLOTS + i];
        const x = i * slotW;
        const bw = Math.max(1, slotW - 0.6);
        if (!sample) {
          ctx.fillStyle = pal.empty;
          ctx.fillRect(x, height - 3, bw, 3);
        } else {
          const barH = Math.max(3, (Math.min(100, sample.score) / 100) * height);
          ctx.fillStyle = sample.locked ? pal.lock : pal.open;
          ctx.globalAlpha = sample.locked ? 0.85 : 0.48;
          ctx.fillRect(x, height - barH, bw, barH);
          ctx.globalAlpha = 1;
        }
      }
    },
    [pal]
  );

  // Unified Hero Breathing Orb (renders idle preview, Breath Studio live mirror, Trainer, or Sweep countdown)
  const drawHeroOrb = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const now = performance.now();
      const f = finderRef.current;
      const tr = trainerRef.current;
      const cx = width / 2;
      const cy = height / 2;
      const rOuter = Math.min(width, height) / 2 - 10;
      const rBreathMax = rOuter - 10;

      // Outer subtle track
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
      ctx.stroke();

      const snap = breathSessionBridge.getSnapshot();
      const usingStudio = !f.active && !tr.active && Boolean(snap && snap.isRunning);

      if (!f.active && !tr.active && !usingStudio) {
        // Serene idle breathing invitation (subtle 6 bpm ambient pulse)
        const idleVol = 0.5 - 0.5 * Math.cos((now / 1000) * ((2 * Math.PI) / 10));
        const r = rBreathMax * (0.48 + 0.28 * idleVol);
        ctx.fillStyle = isDarkMode ? 'rgba(56,189,248,0.08)' : 'rgba(2,132,199,0.07)';
        ctx.strokeStyle = uiRef.current.locked ? pal.lock : pal.wave;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.globalAlpha = 1;

        ctx.fillStyle = pal.textStrong;
        ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(uiRef.current.locked ? 'Locked' : 'Free Observe', cx, cy - 2);
        ctx.fillStyle = pal.text;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const rateShow = profileRef.current ? `${profileRef.current.rateBpm.toFixed(1)}/m saved` : '6.0/m target';
        ctx.fillText(rateShow, cx, cy + 14);
        return;
      }

      let vol = 0.5;
      let phaseLabel = 'Inhale';
      let subLabel = '';
      let ringOpacity = 1;

      if (f.active) {
        const rate = f.rates[f.stepIdx] ?? 6.0;
        const elapsedSec = (now - f.stepStart) / 1000;
        const st = pacedBreathVolume(elapsedSec, rate, INHALE_FRAC);
        vol = st.volume;
        phaseLabel = st.phase === 'INHALE' ? 'Inhale' : 'Exhale';
        subLabel = fmtDuration(Math.max(0, FINDER_STEP_SEC - elapsedSec));

        const progress = Math.min(1, elapsedSec / FINDER_STEP_SEC);
        const isScoring = elapsedSec >= FINDER_SETTLE_SEC;
        ctx.strokeStyle = isScoring ? pal.lock : pal.open;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
        ctx.stroke();
      } else if (tr.active) {
        const elapsedSec = (now - tr.startMs) / 1000;
        const st = pacedBreathVolume(elapsedSec, tr.rateBpm, INHALE_FRAC);
        vol = st.volume;
        phaseLabel = st.phase === 'INHALE' ? 'Inhale' : 'Exhale';
        subLabel = `${tr.rateBpm.toFixed(1)}/m`;

        if (blindFlightRef.current && uiRef.current.currentStreakSec >= BLIND_FLIGHT_ENGAGE_SEC) {
          const over = uiRef.current.currentStreakSec - BLIND_FLIGHT_ENGAGE_SEC;
          ringOpacity = Math.max(0.12, 1 - (over / 15) * 0.88);
        }

        const lockFrac = Math.min(1, uiRef.current.lock / 100);
        ctx.strokeStyle = uiRef.current.locked ? pal.lock : pal.breath;
        ctx.lineWidth = 2.8;
        ctx.globalAlpha = Math.max(0.25, ringOpacity);
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, -Math.PI / 2, -Math.PI / 2 + lockFrac * Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (usingStudio && snap) {
        vol = Math.max(0, Math.min(1, (snap.orbScale - 0.28) / 0.72));
        phaseLabel = snap.phaseLabel || 'Breathing';
        subLabel = snap.metaText || 'Studio';
        ctx.strokeStyle = uiRef.current.locked ? pal.lock : pal.breath;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, -Math.PI / 2, -Math.PI / 2 + Math.min(1, uiRef.current.lock / 100) * Math.PI * 2);
        ctx.stroke();
      }

      // Soft resonance aura when locked
      if (uiRef.current.locked) {
        const auraGrad = ctx.createRadialGradient(cx, cy, rBreathMax * 0.25, cx, cy, rOuter);
        auraGrad.addColorStop(0, isDarkMode ? 'rgba(16,185,129,0.20)' : 'rgba(5,150,105,0.14)');
        auraGrad.addColorStop(1, 'rgba(16,185,129,0)');
        ctx.fillStyle = auraGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
        ctx.fill();
      }

      const r = rBreathMax * (0.38 + 0.62 * vol);
      ctx.save();
      ctx.globalAlpha = ringOpacity;
      ctx.fillStyle = uiRef.current.locked
        ? isDarkMode
          ? 'rgba(16,185,129,0.16)'
          : 'rgba(5,150,105,0.12)'
        : isDarkMode
        ? 'rgba(167,139,250,0.15)'
        : 'rgba(124,58,237,0.10)';
      ctx.strokeStyle = uiRef.current.locked ? pal.lock : pal.breath;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = pal.textStrong;
      ctx.font = '600 13px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(phaseLabel, cx, cy);
      ctx.fillStyle = pal.text;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(subLabel, cx, cy + 16);
      ctx.restore();

      if (tr.active && ringOpacity < 0.3) {
        ctx.fillStyle = pal.lock;
        ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('Blind Flight', cx, cy + 4);
      }
    },
    [pal, isDarkMode]
  );

  // ---- hover handlers ----
  const handleTracePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 38;
    const padR = 10;
    const w = rect.width - padL - padR;
    if (w <= 0) return;
    const rel = (e.clientX - rect.left - padL) / w;
    traceHoverRef.current = rel >= 0 && rel <= 1 ? rel : null;
  };

  const handlePsdPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 10;
    const padR = 10;
    const w = rect.width - padL - padR;
    if (w <= 0) return;
    const rel = (e.clientX - rect.left - padL) / w;
    psdHoverRef.current = rel >= 0 && rel <= 1 ? rel : null;
  };

  const handleRibbonPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - rect.left) / Math.max(1, rect.width);
    const slot = Math.floor(rel * HISTORY_SLOTS);
    const hist = historyRef.current;
    const idx = hist.length - HISTORY_SLOTS + slot;
    setHoveredHistory(idx >= 0 && idx < hist.length ? hist[idx] : null);
  };

  // ---- derived display ----
  const bandLabel = `${bandBounds[0].toFixed(2)}–${bandBounds[1].toFixed(2)}`;
  const accent = ui.locked ? '#10b981' : '#fbbf24';
  const finderStepRate = finderView.rates[finderView.stepIdx] ?? 0;
  const finderIsScoring = ui.finderElapsedSec >= FINDER_SETTLE_SEC;
  const finderRemSec = Math.max(0, FINDER_STEP_SEC - ui.finderElapsedSec);
  const mastery = tierForStreak(ui.currentStreakSec);

  const isWarmingUp = ui.dataSec < WARMUP_SEC;
  const warmupPct = Math.min(100, (ui.dataSec / WARMUP_SEC) * 100);
  const warmupLeftSec = Math.max(0, Math.ceil(WARMUP_SEC - ui.dataSec));

  const activeAudioCount =
    (audioPrefs.harmonicHum ? 1 : 0) +
    (audioPrefs.spokenGuide ? 1 : 0) +
    (audioPrefs.milestoneChimes ? 1 : 0) +
    (audioPrefs.breathTicks ? 1 : 0);

  const audioButtonLabel =
    activeAudioCount === 0
      ? 'Audio: Silent'
      : activeAudioCount === 1
      ? audioPrefs.harmonicHum
        ? 'Audio: Hum'
        : audioPrefs.spokenGuide
        ? 'Audio: Voice'
        : audioPrefs.milestoneChimes
        ? 'Audio: Chimes'
        : 'Audio: Ticks'
      : `Audio: ${activeAudioCount} on`;

  // Serene context-aware whisper right inside the hero stage
  const heroWhisper = useMemo(() => {
    if (!ui.hasData) return 'Waiting for heartbeat signal…';
    if (finderView.active) {
      return finderIsScoring
        ? `Step ${finderView.stepIdx + 1}/${finderView.rates.length} (${finderStepRate.toFixed(1)}/min) · Scoring your heart-rate swing (${ui.finderLiveSwing.toFixed(1)} bpm)`
        : `Step ${finderView.stepIdx + 1}/${finderView.rates.length} (${finderStepRate.toFixed(1)}/min) · Settling in — let your exhale lengthen naturally`;
    }
    if (isWarmingUp) {
      return trainerView.active
        ? `Breathe gently with the orb — listening to your rhythm (${warmupLeftSec} s until first lock reading)`
        : `Listening to your heart rhythm — ${warmupLeftSec} s until first full wave reading`;
    }
    if (ui.locked) {
      if (blindFlightOn && trainerView.active && ui.currentStreakSec >= BLIND_FLIGHT_ENGAGE_SEC) {
        return `Blind Flight active (${fmtDuration(ui.unassistedStreakSec)} unassisted) — ride the wave purely by feel`;
      }
      if (ui.phaseDeg !== null && Math.abs(ui.phaseDeg) <= 30) {
        return plain
          ? 'In the groove — heart rate and breath are rising and falling together. Stay effortless.'
          : `Baroreflex locked (${ui.lock.toFixed(0)}%) · Phase ${ui.phaseDeg > 0 ? '+' : ''}${ui.phaseDeg.toFixed(0)}° (in resonance)`;
      }
      return plain
        ? `Steady slow wave (${ui.lock.toFixed(0)}%) — keep breathing smoothly.`
        : `Baroreflex locked (${ui.lock.toFixed(0)}%) inside ${bandLabel} Hz`;
    }
    if (trainerView.active || ui.breathSource === 'PACER') {
      return ui.lock >= 42
        ? 'Waves are aligning — keep the exhale slightly longer and unforced.'
        : 'Surf the violet breath line with your heart wave — relax your shoulders and breathe softly.';
    }
    return plain
      ? `Start Practice (${(profile?.rateBpm ?? 6.0).toFixed(1)}/min) to overlay your breathing guide onto your heart wave.`
      : `Dominant peak at ${ui.peakHz.toFixed(3)} Hz. Start Practice or Find My Pace to drive baroreflex resonance.`;
  }, [
    ui.hasData,
    ui.locked,
    ui.lock,
    ui.phaseDeg,
    ui.peakHz,
    ui.breathSource,
    ui.currentStreakSec,
    ui.unassistedStreakSec,
    ui.finderLiveSwing,
    finderView.active,
    finderView.stepIdx,
    finderView.rates.length,
    finderIsScoring,
    finderStepRate,
    isWarmingUp,
    warmupLeftSec,
    trainerView.active,
    blindFlightOn,
    bandLabel,
    plain,
    profile
  ]);

  const phaseLabel =
    ui.phaseDeg === null
      ? '--'
      : `${ui.phaseDeg > 0 ? '+' : ''}${ui.phaseDeg.toFixed(0)}`;
  const phaseSub =
    ui.phaseDeg === null
      ? ui.breathSource
        ? plain ? 'Watching a few breaths…' : 'Collecting breath cycles…'
        : plain ? 'Start Practice to measure' : 'Start Practice or Breath Studio'
      : Math.abs(ui.phaseDeg) <= 30
      ? plain ? 'Waves moving together' : 'Near 0° · in resonance'
      : ui.phaseDeg > 0
      ? plain ? 'Heart leads slightly' : 'HR leads breath'
      : plain ? 'Heart lags slightly' : 'HR lags breath';

  const finderResults = finderView.results.length ? finderView.results : profile?.steps ?? [];
  const maxComposite =
    finderResults.reduce((m, r) => Math.max(m, r.composite), 0) ||
    Math.max(1, ui.finderLiveSwing * (0.6 + 0.4 * (ui.finderLiveLock / 100)));

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const heading = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const panelClass = isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50';
  const btnClass = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
  }`;
  const primaryBtnClass = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-emerald-500/60 bg-emerald-950/60 text-emerald-300 hover:border-emerald-400 hover:bg-emerald-900/60'
      : 'border-emerald-600/60 bg-emerald-50 text-emerald-800 hover:border-emerald-600 hover:bg-emerald-100/70'
  }`;

  const corridorOptions: { value: MayerBandMode; label: string }[] = profile
    ? [
        { value: 'PERSONAL', label: plain ? `My Pace (${profile.rateBpm.toFixed(1)}/m)` : `Personal (${(profile.rateBpm / 60).toFixed(2)} Hz)` },
        { value: 'NARROW', label: plain ? 'Strict 0.10' : '0.08–0.12 Hz' },
        { value: 'WIDE', label: plain ? 'Wide' : '0.05–0.15 Hz' }
      ]
    : [
        { value: 'NARROW', label: plain ? 'Strict 0.10' : '0.08–0.12 Hz Strict' },
        { value: 'WIDE', label: plain ? 'Relaxed' : '0.05–0.15 Hz Wide LF' }
      ];

  const breathStudioAvailable = Boolean(breathSessionBridge.getSnapshot()?.onSetRateBpm);
  const isGuidedActive = trainerView.active || finderView.active;

  return (
    <ModuleWrapper
      title={plain ? 'Your 10-Second Heart Rhythm' : 'Mayer Wave & 0.10 Hz Baroreflex Loop'}
      subtitle={plain ? 'Surf your heart rate into a calm slow wave' : 'Arterial Baroreflex Resonance · Welch PSD'}
      icon={<Activity size={16} />}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          value={
            isWarmingUp
              ? `${Math.round(warmupPct)}`
              : ui.peakHz > 0
              ? plain
                ? (1 / Math.max(0.01, ui.peakHz)).toFixed(1)
                : ui.peakHz.toFixed(3)
              : '--'
          }
          unit={isWarmingUp ? '% cal' : plain ? 's' : 'Hz'}
          accentColor={isWarmingUp ? '#94a3b8' : accent}
        />
      }
      coachingPrefix={ui.locked ? copy.prefixOn : copy.prefixOff}
      coachingAccentColor={accent}
      coachingCue={ui.locked ? copy.coachingOn(bandLabel, ui.lock) : copy.coachingOff(ui.peakHz, targetRateBpm)}
      {...props}
    >
      <div className="flex flex-col gap-3.5">
        {/* Clean Top Action Bar — Only View Mode, Unified Audio, and Pause */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="Mayer instrument view mode"
              value={viewMode}
              onChange={setViewMode}
              accent="emerald"
              isDarkMode={isDarkMode}
              options={[
                { value: 'FOCUS', label: plain ? 'Focus View' : 'Focus' },
                { value: 'LAB', label: plain ? 'Full Science' : 'Lab Inspector' }
              ]}
            />
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5">
              <ActionToggleButton
                active={showAudioDrawer || activeAudioCount > 0}
                onClick={() => setShowAudioDrawer(v => !v)}
                icon={activeAudioCount > 0 ? <Volume2 size={11} /> : <VolumeX size={11} />}
                label={audioButtonLabel}
                accent="emerald"
                isDarkMode={isDarkMode}
                title="Choose optional audio layers — everything stays silent until you explicitly turn it on"
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={handleToggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : plain ? 'Pause' : 'Freeze'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
            </div>
          }
        />

        {/* Unified Opt-In Audio Drawer (Zero Mystery Sounds) */}
        {showAudioDrawer && (
          <div
            className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] ${
              isDarkMode ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className={`font-semibold ${heading}`}>Optional Audio Feedback</span>
                <span className={`text-[10px] ${subtle}`}>
                  Everything starts silent. Turn on only the sound layers you want—click Hear to preview any sound first.
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {activeAudioCount > 0 && (
                  <button type="button" onClick={muteAllAudio} className={btnClass}>
                    <VolumeX size={11} /> Silence All
                  </button>
                )}
                <button type="button" onClick={() => setShowAudioDrawer(false)} className={btnClass}>
                  Done
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                {
                  key: 'harmonicHum' as const,
                  title: 'Harmonic Hum',
                  sound: 'Continuous warm drone (no bells)',
                  when: 'Gets warmer and richer as your heart & breath lock in. Best for eyes-closed flow.',
                  preview: () => {
                    if (audioPrefs.harmonicHum) {
                      updateAudioPrefs({ harmonicHum: false });
                    } else {
                      updateAudioPrefs({ harmonicHum: true });
                      flashCueNotice('Harmonic hum active', 'Drone warms as lock & phase align (no bells)', 'emerald');
                    }
                  },
                  previewLabel: audioPrefs.harmonicHum ? 'Stop' : 'Start'
                },
                {
                  key: 'spokenGuide' as const,
                  title: 'Spoken Callouts',
                  sound: 'Calm voice announcements',
                  when: 'Plainly says when you lock in, hit a milestone, or change Sweep pace—nothing to decode.',
                  preview: () => {
                    sensoryCueEngine.speak('In the groove. Stay relaxed.', { interrupt: true, force: true });
                    flashCueNotice('Spoken guide', 'Preview: calm voice announces lock & pace changes', 'emerald');
                  },
                  previewLabel: 'Hear'
                },
                {
                  key: 'milestoneChimes' as const,
                  title: 'Lock & Milestone Chimes',
                  sound: 'Chord on lock · Bowl on milestones',
                  when: 'Plays once on lock (≥ 60%), at 0:30 / 2:00 / 5:00 streaks, and on Sweep step change.',
                  preview: () => triggerEventCue('lock', { preview: true, reason: 'Preview: Rising chord means Wave Locked (≥ 60%)' }),
                  previewLabel: 'Hear'
                },
                {
                  key: 'breathTicks' as const,
                  title: 'Breath In / Out Ticks',
                  sound: 'High note (in) · Low note (out)',
                  when: 'Gentle pace marker on each inhale and exhale during Practice or Sweep.',
                  preview: () => {
                    triggerEventCue('breathInhale', { preview: true });
                    window.setTimeout(() => triggerEventCue('breathExhale', { preview: true }), 550);
                  },
                  previewLabel: 'Hear'
                }
              ].map(item => (
                <div
                  key={item.key}
                  className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                    audioPrefs[item.key]
                      ? isDarkMode
                        ? 'border-emerald-500/40 bg-emerald-950/20'
                        : 'border-emerald-600/35 bg-emerald-50/40'
                      : isDarkMode
                      ? 'border-slate-800 bg-slate-950/50'
                      : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <label className="flex items-start gap-2 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={audioPrefs[item.key]}
                      onChange={e => updateAudioPrefs({ [item.key]: e.target.checked })}
                      className="mt-0.5 accent-emerald-500"
                    />
                    <span className="flex flex-col min-w-0">
                      <span className={`font-semibold ${heading}`}>
                        {item.title} <span className={`font-normal ${subtle}`}>· {item.sound}</span>
                      </span>
                      <span className={`text-[10px] leading-snug ${subtle}`}>{item.when}</span>
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={item.preview}
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-mono shrink-0 transition-colors ${
                      isDarkMode
                        ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                        : 'border-slate-300 text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <Headphones size={10} /> {item.previewLabel}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* UNIFIED HERO STAGE — Breathing Orb + Wave Surfing Side-by-Side (Zero Eye-Darting) */}
        <div
          className={`rounded-xl border p-3.5 flex flex-col gap-3 transition-colors duration-500 ${
            ui.locked
              ? isDarkMode
                ? 'border-emerald-500/45 bg-slate-950/75'
                : 'border-emerald-500/50 bg-emerald-50/25'
              : panelClass
          }`}
        >
          {/* Warmup progress strip during first 48 s so user is never left guessing */}
          {isWarmingUp && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={`font-medium ${heading}`}>
                  {ui.dataSec < 4
                    ? 'Waiting for heartbeats…'
                    : `Calibrating your slow wave · ${warmupLeftSec} s until first full lock score`}
                </span>
                <span className={`font-mono tabular-nums text-[10px] ${subtle}`}>
                  {Math.min(WARMUP_SEC, Math.floor(ui.dataSec))} / {WARMUP_SEC} s
                </span>
              </div>
              <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className="h-full bg-sky-500 transition-all duration-700"
                  style={{ width: `${Math.max(4, warmupPct)}%` }}
                />
              </div>
            </div>
          )}

          {/* Side-by-side Breathing Anchor + 90 s Wave Surfing Canvas */}
          <div className="grid grid-cols-1 md:grid-cols-[204px_1fr] gap-3.5 items-stretch">
            {/* Left Anchor: Breathing Orb & Clear Session Controls */}
            <div
              className={`rounded-lg border p-2.5 flex flex-col items-center justify-between gap-2 ${
                isDarkMode ? 'border-slate-800/80 bg-slate-900/40' : 'border-slate-200/90 bg-white/80'
              }`}
            >
              <div className="h-40 w-40 shrink-0">
                <CanvasStage
                  mode="continuous"
                  maxFps={30}
                  onDraw={drawHeroOrb}
                  isMinimized={props.isMinimized}
                  isPowered={props.isPowered}
                  ariaLabel="Interactive breathing pace orb"
                />
              </div>

              {/* Direct, clear action buttons right under the orb */}
              <div className="w-full flex flex-col gap-1.5">
                {!isGuidedActive ? (
                  <>
                    <button
                      type="button"
                      className={`${primaryBtnClass} w-full`}
                      onClick={() => startPersonalTrainer(profile?.rateBpm ?? 6.0)}
                    >
                      <Wind size={12} />
                      {profile ? `Practice ${profile.rateBpm.toFixed(1)}/m` : 'Practice 6.0/m'}
                    </button>
                    <button
                      type="button"
                      className={`${btnClass} w-full`}
                      onClick={() => setShowSweepPreflight(v => !v)}
                    >
                      <Target size={12} />
                      {profile ? 'Re-find My Pace' : 'Find My Pace'}
                    </button>
                    {profile && breathStudioAvailable && (
                      <button
                        type="button"
                        className={`text-[10px] font-medium text-center py-0.5 hover:underline ${subtle}`}
                        onClick={() => syncToBreathStudio(profile.rateBpm)}
                      >
                        Send {profile.rateBpm.toFixed(1)}/m to Breath Studio
                      </button>
                    )}
                  </>
                ) : trainerView.active ? (
                  <>
                    <div className="flex items-center gap-1.5 w-full">
                      <button
                        type="button"
                        onClick={() => setBlindFlightOn(v => !v)}
                        className={`${blindFlightOn ? primaryBtnClass : btnClass} flex-1`}
                        title="After 30 s of lock, softly fades the orb so you surf purely by body feel"
                        aria-pressed={blindFlightOn}
                      >
                        {blindFlightOn ? <EyeOff size={11} /> : <Eye size={11} />}
                        Blind
                      </button>
                      <button
                        type="button"
                        className={`${btnClass} flex-1`}
                        onClick={finishPersonalTrainer}
                      >
                        <Square size={11} /> Finish
                      </button>
                    </div>
                    <span className={`text-[10px] text-center font-mono ${subtle}`}>
                      42% in · 58% out
                    </span>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-[10px] font-mono tabular-nums px-0.5">
                      <span className={finderIsScoring ? 'text-emerald-500 font-semibold' : 'text-amber-500 font-semibold'}>
                        {finderIsScoring ? '● Scoring' : '○ Settling'}
                      </span>
                      <span className={subtle}>
                        {finderView.stepIdx + 1}/{finderView.rates.length} · {fmtDuration(finderRemSec)}
                      </span>
                    </div>
                    <button type="button" className={`${btnClass} w-full`} onClick={stopFinder}>
                      <Square size={11} /> End Sweep
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Right Focal Viewport: 90 s Wave Surfing Canvas */}
            <div className="flex flex-col justify-between gap-2 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <span className={`text-[12px] font-semibold ${heading}`}>
                  {traceUnits === 'BPM'
                    ? plain
                      ? 'Wave Surfing · Match Your Heart Wave to the Breath Curve'
                      : 'Instantaneous Heart Rate & Breath Coupling · last 90 s'
                    : 'Detrended RR Interval & Breath Coupling · last 90 s'}
                </span>
                <span className={`text-[10px] font-mono tabular-nums ${subtle}`}>
                  <span className={ui.locked ? 'text-emerald-500 font-semibold' : isDarkMode ? 'text-sky-400' : 'text-sky-700'}>
                    {traceUnits === 'BPM' ? 'Heart' : 'RR'}
                  </span>
                  {showBreathOverlay && (
                    <>
                      {' · '}
                      <span className={isDarkMode ? 'text-violet-400' : 'text-violet-700'}>Breath</span>
                    </>
                  )}
                  {showRefSine && (
                    <>
                      {' · '}
                      <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>{targetHz.toFixed(2)} Hz</span>
                    </>
                  )}
                </span>
              </div>

              <div
                className="h-52 w-full cursor-crosshair"
                onPointerMove={handleTracePointer}
                onPointerLeave={() => {
                  traceHoverRef.current = null;
                }}
              >
                <CanvasStage
                  mode="continuous"
                  maxFps={30}
                  onDraw={drawTrace}
                  isMinimized={props.isMinimized}
                  isPowered={props.isPowered}
                  ariaLabel="Heart-rate wave and breathing curve over the last 90 seconds"
                />
              </div>

              {/* Live Whisper Guidance + Live Cue Explanation */}
              <div className="flex flex-col gap-1 px-0.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className={ui.locked ? 'text-emerald-500 font-medium' : subtle}>{heroWhisper}</span>
                  {isFrozen && <span className="text-[10px] font-mono text-amber-500 shrink-0">Paused</span>}
                </div>
                {cueNotice && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`flex items-center justify-between gap-2 pt-1 border-t text-[11px] ${
                      isDarkMode ? 'border-slate-800/80' : 'border-slate-200/80'
                    }`}
                  >
                    <span className="truncate">
                      <strong className={heading}>{cueNotice.soundLabel}</strong>
                      <span className={subtle}> · {cueNotice.reason}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setCueNotice(null)}
                      className={`text-[10px] font-mono shrink-0 hover:underline ${subtle}`}
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Pre-flight Resonance Sweep Selector (Clear expectations before starting!) */}
          {showSweepPreflight && !finderView.active && (
            <div
              className={`rounded-lg border p-3 flex flex-col gap-2.5 ${
                isDarkMode ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col">
                  <span className={`text-[12px] font-semibold ${heading}`}>Find Your Personal Resonance Pace</span>
                  <span className={`text-[11px] ${subtle}`}>
                    Follow the orb for 2 minutes per pace (45 s to settle, 75 s scored). We pick the pace that gives your smoothest, widest heart-rate wave.
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ActionSegmentedControl
                  ariaLabel="Resonance sweep length"
                  value={sweepPreset}
                  onChange={setSweepPreset}
                  accent="amber"
                  isDarkMode={isDarkMode}
                  options={[
                    { value: 'QUICK', label: `${SWEEP_PRESETS.QUICK.label} (${SWEEP_PRESETS.QUICK.durationLabel})` },
                    { value: 'FULL', label: `${SWEEP_PRESETS.FULL.label} (${SWEEP_PRESETS.FULL.durationLabel})` }
                  ]}
                />
                <div className="flex items-center gap-1.5">
                  <button type="button" className={btnClass} onClick={() => setShowSweepPreflight(false)}>
                    Cancel
                  </button>
                  <button type="button" className={primaryBtnClass} onClick={() => startFinder(sweepPreset)}>
                    <Play size={11} /> Begin Sweep
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Live Sweep Progress Bars (shown inline right inside Hero during active sweep) */}
          {finderView.active && (
            <div className={`flex flex-col gap-1.5 pt-2 border-t ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200/80'}`}>
              {finderView.results.map(r => (
                <div key={r.rateBpm} className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                  <span className={`w-14 ${subtle}`}>{r.rateBpm.toFixed(1)}/m</span>
                  <div className={`flex-1 h-2 rounded ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                    <div
                      className={`h-2 rounded ${isDarkMode ? 'bg-violet-400/75' : 'bg-violet-500/75'}`}
                      style={{ width: `${Math.max(3, (r.composite / maxComposite) * 100)}%` }}
                    />
                  </div>
                  <span className={`w-36 text-right ${subtle}`}>
                    {r.swingBpm.toFixed(1)} bpm · lock {r.lockScore.toFixed(0)}%
                  </span>
                </div>
              ))}
              <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                <span className={`w-14 font-semibold ${finderIsScoring ? 'text-emerald-500' : 'text-amber-500'}`}>
                  {finderStepRate.toFixed(1)}/m
                </span>
                <div className={`flex-1 h-2 rounded overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className={`h-2 rounded transition-all duration-500 ${finderIsScoring ? 'bg-emerald-500/80' : 'bg-amber-500/60'}`}
                    style={{
                      width: `${Math.max(
                        4,
                        ((ui.finderLiveSwing * (0.6 + 0.4 * (ui.finderLiveLock / 100))) / maxComposite) * 100
                      )}%`
                    }}
                  />
                </div>
                <span className={`w-36 text-right ${finderIsScoring ? 'text-emerald-500' : 'text-amber-500'}`}>
                  {ui.finderLiveSwing.toFixed(1)} bpm · {finderIsScoring ? 'scoring' : 'settling'}
                </span>
              </div>
            </div>
          )}

          {/* Hero 3-Metric Summary Strip + Mastery Progress (Unboxed, Scannable) */}
          <div className={`pt-2.5 border-t flex flex-col gap-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200/80'}`}>
            <div className="grid grid-cols-3 gap-3">
              <div className="flex flex-col">
                <span className={`text-[10px] font-medium ${subtle}`}>{copy.lock}</span>
                <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span className={`text-lg font-semibold ${ui.locked ? 'text-emerald-500' : heading}`}>
                    {ui.hasData && ui.lock > 0 ? `${ui.lock.toFixed(0)}%` : '--'}
                  </span>
                  <span className={`text-[10px] ${ui.locked ? 'text-emerald-500' : subtle}`}>
                    {ui.locked
                      ? `● ${copy.stateOn}${isWarmingUp ? ' · prelim' : ''}`
                      : isWarmingUp
                      ? 'calibrating'
                      : `○ ${copy.stateOff}`}
                  </span>
                </div>
              </div>

              <div className="flex flex-col">
                <span className={`text-[10px] font-medium ${subtle}`}>{copy.swing}</span>
                <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span className={`text-lg font-semibold ${ui.newBestFlags.swing ? 'text-emerald-500' : heading}`}>
                    {ui.swing > 0 ? ui.swing.toFixed(1) : '--'}
                  </span>
                  <span className={`text-[10px] ${subtle}`}>
                    bpm{records.bestSwingBpm > 0 ? ` · best ${records.bestSwingBpm.toFixed(1)}` : ''}
                  </span>
                </div>
              </div>

              <div className="flex flex-col">
                <span className={`text-[10px] font-medium ${subtle}`}>
                  {plain ? mastery.current.plainLabel : mastery.current.label}
                </span>
                <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span className={`text-lg font-semibold ${ui.locked ? 'text-emerald-500' : heading}`}>
                    {fmtDuration(ui.currentStreakSec)}
                  </span>
                  <span className={`text-[10px] truncate ${subtle}`}>
                    {mastery.next ? `→ ${fmtDuration(mastery.next.minSec)}` : 'top tier'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className={`flex-1 h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full transition-all duration-500 ${ui.locked ? 'bg-emerald-500' : isDarkMode ? 'bg-amber-400/70' : 'bg-amber-500/80'}`}
                  style={{ width: `${Math.max(ui.locked ? 4 : 0, mastery.pct)}%` }}
                />
              </div>
              <span className={`text-[10px] font-mono tabular-nums whitespace-nowrap ${subtle}`}>
                Best {records.longestStreakSec > 0 ? fmtDuration(records.longestStreakSec) : '--'} · Unassisted{' '}
                {records.bestUnassistedSec > 0 ? fmtDuration(records.bestUnassistedSec) : '--'} · {(records.totalLockedSec / 60).toFixed(1)}m total
              </span>
            </div>
          </div>
        </div>

        {/* Calm End-of-Session Recap Card */}
        {recap && (
          <div
            className={`rounded-xl border p-3 flex flex-col gap-2.5 ${
              isDarkMode ? 'border-emerald-500/40 bg-emerald-950/20' : 'border-emerald-600/35 bg-emerald-50/50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award size={14} className="text-emerald-500 shrink-0" />
                <span className={`text-[12px] font-semibold ${heading}`}>
                  {recap.kind === 'SWEEP'
                    ? recap.discoveredRateBpm
                      ? `Sweep Complete — Personal Pace: ${recap.discoveredRateBpm.toFixed(1)} breaths/min`
                      : 'Resonance Sweep Summary'
                    : `Practice Complete · ${fmtDuration(recap.durationSec)}`}
                </span>
                {recap.earnedNewBest && (
                  <span className="text-[11px] font-semibold text-emerald-500">· New Personal Best</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setRecap(null)}
                className={`text-[10px] font-mono hover:underline ${subtle}`}
              >
                Dismiss
              </button>
            </div>

            <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums ${subtle}`}>
              <span>
                In groove <strong className={heading}>{recap.timeInLockPct.toFixed(0)}%</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Longest streak <strong className={heading}>{fmtDuration(recap.longestStreakSec)}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Peak swing <strong className={heading}>{recap.peakSwingBpm.toFixed(1)} bpm</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Mean swing <strong className={heading}>{recap.meanSwingBpm.toFixed(1)} bpm</strong>
              </span>
            </div>

            {recap.sweepSteps && recap.sweepSteps.length > 0 && (
              <div className="flex flex-col gap-1">
                {recap.sweepSteps.map(r => {
                  const isWinner = recap.discoveredRateBpm === r.rateBpm;
                  const topComp = recap.sweepSteps!.reduce((m, s) => Math.max(m, s.composite), 0) || 1;
                  return (
                    <div key={r.rateBpm} className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                      <span className={`w-14 ${isWinner ? 'text-emerald-500 font-semibold' : subtle}`}>
                        {r.rateBpm.toFixed(1)}/m
                      </span>
                      <div className={`flex-1 h-2 rounded ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                        <div
                          className={`h-2 rounded ${isWinner ? 'bg-emerald-500' : isDarkMode ? 'bg-violet-400/70' : 'bg-violet-500/70'}`}
                          style={{ width: `${Math.max(3, (r.composite / topComp) * 100)}%` }}
                        />
                      </div>
                      <span className={`w-36 text-right ${isWinner ? 'text-emerald-500 font-semibold' : subtle}`}>
                        {r.swingBpm.toFixed(1)} bpm · lock {r.lockScore.toFixed(0)}%{isWinner ? ' ★' : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {recap.discoveredRateBpm && (
                <button
                  type="button"
                  className={primaryBtnClass}
                  onClick={() => startPersonalTrainer(recap.discoveredRateBpm)}
                >
                  <Check size={12} /> Practice at {recap.discoveredRateBpm.toFixed(1)}/m
                </button>
              )}
              <button type="button" className={btnClass} onClick={saveSnapshot}>
                <Save size={12} /> {plain ? 'Save to Calm Journal' : 'Save to Coherence Memory'}
              </button>
              <button type="button" className={btnClass} onClick={exportCsv}>
                <Download size={12} /> Export CSV
              </button>
              {savedNote && <span className="text-[11px] text-emerald-500 font-medium">{savedNote}</span>}
            </div>
          </div>
        )}

        {/* Quiet Footer Actions in Focus Mode */}
        {viewMode === 'FOCUS' && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" className={btnClass} onClick={saveSnapshot}>
                <Save size={12} /> {plain ? 'Save Snapshot' : 'Save to Memory'}
              </button>
              <button type="button" className={btnClass} onClick={resetSession}>
                <RotateCcw size={12} /> Reset
              </button>
              {savedNote && <span className="text-[11px] text-emerald-500 font-medium">{savedNote}</span>}
            </div>
            <button
              type="button"
              onClick={() => setViewMode('LAB')}
              className={`text-[11px] font-medium hover:underline ${subtle}`}
            >
              {plain ? 'Show spectrum & full details →' : 'Open Lab Inspector (Welch PSD, 6-KPI, Timeline, CSV) →'}
            </button>
          </div>
        )}

        {/* LAB INSPECTOR — Full Scientific Workbench (Progressive Disclosure) */}
        {viewMode === 'LAB' && (
          <div className="flex flex-col gap-3.5">
            {/* Lab Controls Strip */}
            <div className={`rounded-xl border p-2.5 flex flex-wrap items-center justify-between gap-2 ${panelClass}`}>
              <ActionSegmentedControl
                ariaLabel="Mayer target corridor width"
                value={bandMode}
                onChange={setBandMode}
                accent="amber"
                isDarkMode={isDarkMode}
                options={corridorOptions}
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <ActionSegmentedControl
                  ariaLabel="Telemetry visualization mode"
                  value={telemetryDisplay}
                  onChange={setTelemetryDisplay}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  options={[
                    { value: 'VISUAL', label: 'Visual Dials' },
                    { value: 'NUMBERS', label: 'Numeric Cards' }
                  ]}
                />
                <ActionSegmentedControl
                  ariaLabel="Waveform vertical units"
                  value={traceUnits}
                  onChange={setTraceUnits}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  options={[
                    { value: 'BPM', label: 'HR bpm' },
                    { value: 'RR', label: 'RR ms' }
                  ]}
                />
                <ActionToggleButton
                  active={showBreathOverlay}
                  onClick={() => setShowBreathOverlay(v => !v)}
                  icon={<Wind size={11} />}
                  label="Breath"
                  accent="amber"
                  isDarkMode={isDarkMode}
                />
                <ActionToggleButton
                  active={showRefSine}
                  onClick={() => setShowRefSine(v => !v)}
                  icon={<Waves size={11} />}
                  label={`${targetHz.toFixed(2)} Hz Ref`}
                  accent="amber"
                  isDarkMode={isDarkMode}
                />
              </div>
            </div>

            {/* Live Visual Instrument Deck (Default) OR Optional 6-Card Numeric Readout */}
            {telemetryDisplay === 'VISUAL' ? (
              <MayerResonanceDeck
                power={ui.power}
                peakHz={ui.peakHz}
                isPeakInBand={ui.isPeakInBand}
                lock={ui.lock}
                locked={ui.locked}
                q={ui.q}
                swing={ui.swing}
                bestSwingBpm={records.bestSwingBpm}
                breathBpm={ui.breathBpm}
                breathSource={ui.breathSource}
                phaseDeg={ui.phaseDeg}
                bandBounds={bandBounds}
                targetHz={targetHz}
                welchSegments={ui.welchSegments}
                isWarmingUp={isWarmingUp}
                warmupLeftSec={warmupLeftSec}
                hasData={ui.hasData}
                plain={plain}
                isDarkMode={isDarkMode}
                isMinimized={props.isMinimized}
                isPowered={props.isPowered}
                waveRef={waveRef}
                waveTimeRef={waveTimeRef}
                breathBufRef={breathBufRef}
                historyRef={historyRef}
              />
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <MetricReadout
                  label={copy.power}
                  value={ui.power.toFixed(0)}
                  unit={plain ? '' : 'ms²'}
                  sublabel={
                    plain
                      ? 'strength of your slow wave'
                      : `${bandLabel} Hz · ${ui.welchSegments > 0 ? `${ui.welchSegments} Welch segs` : 'warming up'}`
                  }
                  accentColor={isDarkMode ? '#fbbf24' : '#b45309'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={copy.peak}
                  value={ui.peakHz > 0 ? (plain ? (1 / Math.max(0.01, ui.peakHz)).toFixed(1) : ui.peakHz.toFixed(3)) : '--'}
                  unit={plain ? 's' : 'Hz'}
                  sublabel={
                    ui.peakHz > 0
                      ? ui.isPeakInBand
                        ? `● In corridor · ${(1 / ui.peakHz).toFixed(1)} s`
                        : `○ Outside ${bandLabel} Hz`
                      : `Target: ${(1 / targetHz).toFixed(1)} s`
                  }
                  accentColor={ui.isPeakInBand ? '#10b981' : isDarkMode ? '#22d3ee' : '#0e7490'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={copy.lock}
                  value={ui.hasData && ui.lock > 0 ? ui.lock.toFixed(0) : '--'}
                  unit={ui.hasData && ui.lock > 0 ? '%' : ''}
                  sublabel={`${ui.locked ? '●' : '○'} ${ui.locked ? copy.stateOn : copy.stateOff} · Q ${ui.q.toFixed(1)}${isWarmingUp ? ' · prelim' : ''}`}
                  tooltip="50% Mayer band fraction + 25% sharpness (Q) + 25% prominence, gated on true dominant peak falling inside the target corridor. Locks at 60%, releases below 45%."
                  accentColor={ui.locked ? '#10b981' : '#94a3b8'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={copy.swing}
                  value={ui.swing > 0 ? ui.swing.toFixed(1) : '--'}
                  unit="bpm"
                  sublabel={records.bestSwingBpm > 0 ? `Best ${records.bestSwingBpm.toFixed(1)} bpm · cycle-adaptive` : 'Cycle-adaptive peak–trough'}
                  accentColor={isDarkMode ? '#38bdf8' : '#0369a1'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={plain ? 'Breathing Pace' : 'Breath Rate'}
                  value={ui.breathBpm > 0 ? ui.breathBpm.toFixed(1) : '--'}
                  unit="/min"
                  sublabel={
                    ui.breathSource === 'FINDER'
                      ? 'Resonance Sweep · 42/58'
                      : ui.breathSource === 'TRAINER'
                      ? `RF Trainer · ${(ui.breathBpm / 60).toFixed(3)} Hz`
                      : ui.breathSource === 'PACER'
                      ? `Breath Studio · ${(ui.breathBpm / 60).toFixed(3)} Hz`
                      : 'Free Observe (no pacer)'
                  }
                  accentColor={isDarkMode ? '#a78bfa' : '#6d28d9'}
                  isDarkMode={isDarkMode}
                />
                <MetricReadout
                  label={copy.phase}
                  value={phaseLabel}
                  unit={ui.phaseDeg === null ? undefined : '°'}
                  sublabel={phaseSub}
                  tooltip="Lag-compensated phase of instantaneous HR relative to breathing volume at the breathing frequency. Near 0° indicates peak baroreflex resonance."
                  accentColor={ui.phaseDeg !== null && Math.abs(ui.phaseDeg) <= 30 ? '#10b981' : '#94a3b8'}
                  isDarkMode={isDarkMode}
                />
              </div>
            )}

            {/* DeBoer-Karemaker-Saul Closed-Loop Delay & Early-Expiration Baroreflex Gating + TV-AR Pole Strip */}
            <div className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${panelClass}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className={`font-semibold ${heading}`}>DeBoer Closed-Loop Model</span>
                <span className="text-cyan-400">Vagal delay &lt;0.5 s</span>
                <span className={subtle} aria-hidden="true">·</span>
                <span className="text-amber-400">Vascular delay ~3.0 s → 10 s Mayer resonance</span>
                <span className={subtle} aria-hidden="true">·</span>
                <span className="text-emerald-400">Peak baroreflex gating: Early Expiration</span>
              </div>
              {tvArPoles?.dominantPole && (
                <div className="flex items-center gap-2">
                  <span className={subtle}>TV-AR Pole</span>
                  <span className={tvArPoles.dampingLossFlag ? 'text-rose-400 font-semibold' : 'text-cyan-300 font-semibold'}>
                    |z|={tvArPoles.dominantPole.radius.toFixed(3)} · {tvArPoles.dominantPole.freqHz.toFixed(3)} Hz
                  </span>
                </div>
              )}
            </div>

            {/* Welch Mayer Spectrum */}
            <div className={`rounded-xl border p-2.5 flex flex-col gap-1.5 ${panelClass}`}>
              <div className="flex items-center justify-between px-1">
                <span className={`text-[11px] font-semibold ${heading}`}>
                  {plain ? 'Which wave is strongest' : 'Welch Mayer Resonance Spectrum'}
                </span>
                <span className={`text-[10px] font-mono tabular-nums ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
                  {bandLabel} Hz corridor · center {targetHz.toFixed(3)} Hz
                </span>
              </div>
              <div
                className="h-44 w-full cursor-crosshair"
                onPointerMove={handlePsdPointer}
                onPointerLeave={() => {
                  psdHoverRef.current = null;
                }}
              >
                <CanvasStage
                  mode="continuous"
                  maxFps={60}
                  onDraw={drawPsd}
                  isMinimized={props.isMinimized}
                  isPowered={props.isPowered}
                  ariaLabel="Welch power spectrum of heart-rate variability with Mayer target corridor highlighted"
                />
              </div>
            </div>

            {/* Interactive 5-min Lock History + Export */}
            <div className={`rounded-xl border p-2.5 flex flex-col gap-2 ${panelClass}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span className={`text-[11px] font-semibold ${heading}`}>
                  {plain ? 'Groove timeline · last 5 minutes' : 'Lock Score Timeline · last 5 min'}
                </span>
                <span className={`text-[10px] font-mono tabular-nums ${subtle}`}>
                  {hoveredHistory ? (
                    <>
                      {new Date(hoveredHistory.t).toLocaleTimeString([], { minute: '2-digit', second: '2-digit' })} · lock{' '}
                      {hoveredHistory.score.toFixed(0)}% · {hoveredHistory.peakHz.toFixed(3)} Hz · swing{' '}
                      {hoveredHistory.swingBpm.toFixed(1)} bpm
                      {hoveredHistory.phaseDeg !== null ? ` · phase ${hoveredHistory.phaseDeg > 0 ? '+' : ''}${hoveredHistory.phaseDeg.toFixed(0)}°` : ''}
                    </>
                  ) : (
                    <>
                      Time in lock {timeInLockPct.toFixed(0)}% · longest {fmtDuration(ui.longestStreakSec)} · mean swing{' '}
                      {ui.swingMean.toFixed(1)} bpm
                    </>
                  )}
                </span>
              </div>
              <div
                className="h-7 w-full rounded overflow-hidden cursor-crosshair"
                onPointerMove={handleRibbonPointer}
                onPointerLeave={() => setHoveredHistory(null)}
              >
                <CanvasStage
                  mode="ondemand"
                  redrawKey={`${Math.floor(ui.tick / HISTORY_EVERY_TICKS)}-${isDarkMode}`}
                  onDraw={drawRibbon}
                  isMinimized={props.isMinimized}
                  isPowered={props.isPowered}
                  ariaLabel="Baroreflex lock score history over the last 5 minutes"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" className={btnClass} onClick={saveSnapshot}>
                  <Save size={12} /> {plain ? 'Save to Calm Journal' : 'Save to Coherence Memory'}
                </button>
                <button type="button" className={btnClass} onClick={exportCsv}>
                  <Download size={12} /> Export CSV
                </button>
                <button type="button" className={btnClass} onClick={resetSession}>
                  <RotateCcw size={12} /> Reset Session
                </button>
                {savedNote && <span className="text-[11px] text-emerald-500 font-medium">{savedNote}</span>}
              </div>
            </div>

            {/* Saved Resonance Profile Comparison (if available) */}
            {profile && profile.steps.length > 0 && !finderView.active && (
              <div className={`rounded-xl border p-3 flex flex-col gap-2 ${panelClass}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`text-[11px] font-semibold ${heading}`}>
                    Saved Resonance Profile · {profile.rateBpm.toFixed(1)} breaths/min ({(profile.rateBpm / 60).toFixed(3)} Hz)
                  </span>
                  <span className={`text-[10px] font-mono ${subtle}`}>
                    {new Date(profile.timestamp).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  {profile.steps.map(r => {
                    const best = profile.rateBpm === r.rateBpm;
                    const topComp = profile.steps.reduce((m, s) => Math.max(m, s.composite), 0) || 1;
                    return (
                      <div key={r.rateBpm} className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                        <span className={`w-14 ${best ? 'text-emerald-500 font-semibold' : subtle}`}>
                          {r.rateBpm.toFixed(1)}/m
                        </span>
                        <div className={`flex-1 h-2 rounded ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                          <div
                            className={`h-2 rounded ${best ? 'bg-emerald-500' : isDarkMode ? 'bg-violet-400/70' : 'bg-violet-500/70'}`}
                            style={{ width: `${Math.max(3, (r.composite / topComp) * 100)}%` }}
                          />
                        </div>
                        <span className={`w-36 text-right ${best ? 'text-emerald-500 font-semibold' : subtle}`}>
                          {r.swingBpm.toFixed(1)} bpm · lock {r.lockScore.toFixed(0)}%{best ? ' ★' : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <DualLensPanel
              isDarkMode={isDarkMode}
              classicalTitle="0.10 Hz Arterial Baroreflex Resonance"
              classicalBody="Mayer waves are spontaneous ~10-second (0.10 Hz) oscillations in arterial blood pressure driven by the delay in the sympathetic vasomotor baroreflex loop. An RR/HRV sensor observes the heart's baroreflex response to this wave rather than arterial pressure directly. Breathing at your personal resonance rate (4.5–6.5 breaths/min, slightly longer exhale) aligns respiratory sinus arrhythmia at ~0° phase with heart rate and maximizes heart-rate swing. Spectrum power uses overlapping 64 s Welch Hann segments, global peak verification, and cycle-adaptive swing."
              classicalFormula="f_res ≈ 1 / (T_delay,baro + T_resp) ≈ 0.075–0.11 Hz · Lock = 50%·P_band/P_total + focus·(25%·Q/6.5 + 25%·log₁₀(prom)/2)"
              frontierTitle="Macro-Scale Vascular Standing Wave"
              frontierBody="At personal resonance lock, arterial pressure reflections and vagal outflow enter constructive phase alignment (~0° HR–breath coupling), turning the cardiovascular tree into a single low-dissipation standing wave."
              frontierCitation="Julien (2006) Cardiovasc. Res. · Vaschillo et al. (2006) · Lehrer & Gevirtz (2014)"
            />
          </div>
        )}
      </div>
    </ModuleWrapper>
  );
};
