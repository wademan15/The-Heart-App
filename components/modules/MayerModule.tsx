import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Pause,
  Play,
  Bell,
  BellOff,
  Download,
  RotateCcw,
  Save,
  Target,
  Square,
  Waves
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { MayerWaveMetrics } from '../../types';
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
  shortWindowPsd
} from '../../services/mayerDsp';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';

interface Props {
  metrics: MayerWaveMetrics;
  spectrum: SpectrumPoint[];
  waveform: { i: number; v: number }[];
  bpm?: number;
  rmssd?: number;
  coherenceScore?: number;
  syntropyIndex?: number;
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

type MayerBandMode = 'NARROW' | 'WIDE';

// ---------- constants ----------
const FS = 4; // worker resamples RR at 4 Hz
const TRACE_SEC = 90;
const SWING_SEC = 60;
const SHORT_PSD_SEC = 64;
const HISTORY_SLOTS = 150; // 150 × 2 s = 5 min
const HISTORY_EVERY_TICKS = 2;
const LOCK_ENTER = 60;
const LOCK_EXIT = 45;
const LOCK_CONFIRM_TICKS = 3;
const EMA_ALPHA = 1 - Math.exp(-1 / 4); // ~4 s time-constant at 1 Hz UI tick

const FINDER_RATES = [6.5, 6.0, 5.5, 5.0, 4.5];
const FINDER_STEP_SEC = 120;
const FINDER_SETTLE_SEC = 45;
const PROFILE_KEY = 'heart.mayer.resonanceProfile.v1';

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

interface FinderState {
  active: boolean;
  stepIdx: number;
  stepStart: number;
  results: FinderStepResult[];
  acc: { swing: number; lock: number; lf: number; n: number };
}

interface UiState {
  tick: number;
  peakHz: number;
  power: number;
  lock: number;
  q: number;
  swing: number;
  locked: boolean;
  breathBpm: number;
  breathSource: 'PACER' | 'FINDER' | null;
  phaseDeg: number | null;
  sessionTicks: number;
  lockedTicks: number;
  longestStreakSec: number;
  swingMean: number;
  hasData: boolean;
}

const INITIAL_UI: UiState = {
  tick: 0,
  peakHz: 0,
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
  longestStreakSec: 0,
  swingMean: 0,
  hasData: false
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
    // storage unavailable — profile stays in memory only
  }
};

const ema = (prev: number, next: number, primed: boolean) =>
  primed ? prev + (next - prev) * EMA_ALPHA : next;

// ---------- lens copy ----------
interface LensCopy {
  power: string;
  peak: string;
  lock: string;
  state: string;
  stateOn: string;
  stateOff: string;
  swing: string;
  phase: string;
  coachingOn: (band: string, lock: number) => string;
  coachingOff: (peak: number) => string;
  prefixOn: string;
  prefixOff: string;
}

const LENS_COPY: Record<ScienceLens, LensCopy> = {
  INTUITIVE: {
    power: '10-Second Wave Strength',
    peak: 'Your Wave Rhythm',
    lock: 'Wave Steadiness',
    state: 'Body Rhythm',
    stateOn: 'IN THE GROOVE',
    stateOff: 'SEARCHING',
    swing: 'Heart-Rate Swing',
    phase: 'Breath ↔ Heart Timing',
    prefixOn: 'In the Groove',
    prefixOff: '10-Second Wave',
    coachingOn: (_b, lock) =>
      `Your heart and blood pressure are riding one smooth 10-second wave (${lock.toFixed(0)}% steady). Keep breathing just like this.`,
    coachingOff: peak =>
      peak > 0
        ? `Your body's slow wave is at ${(1 / Math.max(0.01, peak)).toFixed(1)} s. Try slow, even breaths: about 5 s in and 5 s out.`
        : 'Settle in and breathe slowly: about 5 s in and 5 s out.'
  },
  CLASSICAL: {
    power: 'Mayer Band Power',
    peak: 'LF Peak',
    lock: 'Lock Score',
    state: 'Baroreflex Loop',
    stateOn: 'LOCKED',
    stateOff: 'OPEN',
    swing: 'HR Peak–Trough',
    phase: 'HR–Resp Phase',
    prefixOn: 'Baroreflex Locked',
    prefixOff: '0.10 Hz Loop',
    coachingOn: (band, lock) =>
      `Dominant LF peak is inside the ${band} Hz corridor with a ${lock.toFixed(0)}% lock score (band fraction, Q and prominence). RSA and the baroreflex are in resonance.`,
    coachingOff: peak =>
      `LF peak is at ${peak.toFixed(3)} Hz. Paced breathing near 6 breaths/min (0.10 Hz) drives RSA onto the baroreflex resonance.`
  },
  FRONTIER: {
    power: 'Standing-Wave Energy',
    peak: 'Resonant Mode',
    lock: 'Phase-Lock Index',
    state: 'Field State',
    stateOn: 'COHERENT',
    stateOff: 'DISSIPATIVE',
    swing: 'Pressure-Wave Amplitude',
    phase: 'Cardio-Respiratory Phase',
    prefixOn: 'Standing Wave Coherent',
    prefixOff: 'Seeking 0.10 Hz Mode',
    coachingOn: (_b, lock) =>
      `The vascular tree is ringing in one macro-scale 0.10 Hz mode (${lock.toFixed(0)}% phase-lock). Pressure reflections and vagal outflow add constructively.`,
    coachingOff: peak =>
      `Resonant mode is at ${peak.toFixed(3)} Hz. Slow breathing near 0.10 Hz couples the respiratory pump to the arterial standing wave.`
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
  isDarkMode = true,
  ...props
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const copy = LENS_COPY[globalLens] ?? LENS_COPY.CLASSICAL;
  const plain = globalLens === 'INTUITIVE';
  const plainRef = useRef(plain);
  plainRef.current = plain;

  const [bandMode, setBandMode] = useState<MayerBandMode>('NARROW');
  const [isFrozen, setIsFrozen] = useState(false);
  const [showRefSine, setShowRefSine] = useState(true);
  const [chimeOn, setChimeOn] = useState(false);
  const [ui, setUi] = useState<UiState>(INITIAL_UI);
  const [finderView, setFinderView] = useState<{ active: boolean; stepIdx: number; results: FinderStepResult[] }>({
    active: false,
    stepIdx: 0,
    results: []
  });
  const [profile, setProfile] = useState<ResonanceProfile | null>(() => loadProfile());
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const uiRef = useRef(ui);
  uiRef.current = ui;

  const bandBounds: [number, number] = bandMode === 'NARROW' ? [0.08, 0.12] : [0.05, 0.15];
  const bandRef = useRef(bandBounds);
  bandRef.current = bandBounds;
  const chimeRef = useRef(chimeOn);
  chimeRef.current = chimeOn;

  // ---- live data refs (frozen = stop ingesting) ----
  const waveRef = useRef<number[]>([]);
  const waveTimeRef = useRef(0);
  const specFreqRef = useRef<number[]>([]);
  const specPsdRef = useRef<number[]>([]);
  const frozenRef = useRef(isFrozen);
  frozenRef.current = isFrozen;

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
      // Gentle per-bin EMA so the spectrum glides instead of jumping each beat
      for (let i = 0; i < psd.length; i++) psd[i] = prev[i] + (psd[i] - prev[i]) * 0.35;
    }
    specFreqRef.current = freqs;
    specPsdRef.current = psd;
  }, [spectrum]);

  // Fallback to worker metrics until the module has its own spectrum
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;

  // ---- breath buffer (pacer bridge or finder ring), 4 Hz ----
  const breathBufRef = useRef<{ t: number; v: number }[]>([]);
  const breathMetaRateRef = useRef(0);
  const finderRef = useRef<FinderState>({
    active: false,
    stepIdx: 0,
    stepStart: 0,
    results: [],
    acc: { swing: 0, lock: 0, lf: 0, n: 0 }
  });

  const finderVolume = (now: number): number => {
    const f = finderRef.current;
    const rate = FINDER_RATES[f.stepIdx] ?? 6;
    const t = (now - f.stepStart) / 1000;
    return 0.5 - 0.5 * Math.cos((2 * Math.PI * rate * t) / 60);
  };

  useEffect(() => {
    const id = window.setInterval(() => {
      if (frozenRef.current) return;
      const now = performance.now();
      const buf = breathBufRef.current;
      const f = finderRef.current;
      let v: number | null = null;
      if (f.active) {
        v = finderVolume(now);
        breathMetaRateRef.current = FINDER_RATES[f.stepIdx] ?? 0;
      } else {
        const snap = breathSessionBridge.getSnapshot();
        if (snap && snap.isRunning && Number.isFinite(snap.orbScale)) {
          v = snap.orbScale;
          const m = /([\d.]+)\s*\/m/.exec(snap.metaText || '');
          breathMetaRateRef.current = m ? parseFloat(m[1]) : 0;
        }
      }
      if (v === null) {
        if (buf.length && now - buf[buf.length - 1].t > 5000) breathBufRef.current = [];
        return;
      }
      buf.push({ t: now, v });
      const cutoff = now - TRACE_SEC * 1000;
      while (buf.length && buf[0].t < cutoff) buf.shift();
    }, 1000 / FS);
    return () => window.clearInterval(id);
  }, []);

  // ---- 1 Hz analysis tick ----
  const historyRef = useRef<HistorySample[]>([]);
  const smoothRef = useRef({ peak: 0, power: 0, lock: 0, q: 0, swing: 0, primed: false });
  const lockStateRef = useRef({ locked: false, pending: 0 });
  const sessionRef = useRef({ ticks: 0, lockedTicks: 0, streak: 0, longest: 0, swingSum: 0, swingN: 0 });
  const tickRef = useRef(0);
  const psdFluidRef = useRef(new SpectrumFluid({ floor: 0 }));
  const psdXsRef = useRef(new Float32Array(0));
  const psdYsRef = useRef(new Float32Array(0));
  const peakGlideRef = useRef(0);
  const breathGlideRef = useRef(0);
  const shortPsdRef = useRef<{ tick: number; freqs: number[]; psd: number[] } | null>(null);
  const traceScaleRef = useRef(0);

  const runTick = useCallback(() => {
    const now = performance.now();
    const band = bandRef.current;
    const wave = waveRef.current;
    const frozen = frozenRef.current;

    // Band-aware long-window analysis (worker PSD, smoothed)
    let a: MayerBandAnalysis = EMPTY_BAND_ANALYSIS;
    if (specFreqRef.current.length > 8) {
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
        lockScore: Number.isFinite(m.lockScore ?? NaN) ? (m.lockScore as number) : 0
      };
    }

    // Short-window (64 s) analysis for the Resonance Finder
    let shortA: MayerBandAnalysis = EMPTY_BAND_ANALYSIS;
    if (wave.length >= 128) {
      const sp = shortWindowPsd(wave.slice(-SHORT_PSD_SEC * FS), FS);
      shortA = analyzeMayerBand(sp.freqs, sp.psd, [0.04, 0.15]);
    }

    const swingRaw = heartRateSwing(wave.slice(-SWING_SEC * FS), FS, 10);
    const hasData = a.peakFreq > 0 || wave.length > 16;

    // Smoothed display values
    const s = smoothRef.current;
    if (hasData) {
      s.peak = ema(s.peak, a.peakFreq, s.primed);
      s.power = ema(s.power, a.power, s.primed);
      s.lock = ema(s.lock, a.lockScore, s.primed);
      s.q = ema(s.q, a.q, s.primed);
      s.swing = ema(s.swing, swingRaw, s.primed);
      s.primed = true;
    }

    // Hysteresis lock state
    const ls = lockStateRef.current;
    const inBand = s.peak >= band[0] && s.peak <= band[1];
    const wantLock = ls.locked ? !(s.lock < LOCK_EXIT || !inBand) : s.lock >= LOCK_ENTER && inBand;
    if (wantLock !== ls.locked) {
      ls.pending += 1;
      if (ls.pending >= LOCK_CONFIRM_TICKS) {
        ls.locked = wantLock;
        ls.pending = 0;
      }
    } else {
      ls.pending = 0;
    }

    // Breath rate & phase
    const breathBuf = breathBufRef.current;
    let breathBpm = 0;
    let phaseDeg: number | null = null;
    const finder = finderRef.current;
    const breathSource: UiState['breathSource'] = finder.active ? 'FINDER' : breathBuf.length ? 'PACER' : null;
    if (breathBuf.length >= FS * 20) {
      breathBpm =
        breathMetaRateRef.current > 0
          ? breathMetaRateRef.current
          : estimateBreathRate(
              breathBuf.map(b => b.v),
              FS
            );
      if (breathBpm > 0 && wave.length >= FS * 30) {
        const n = Math.min(SWING_SEC * FS, wave.length);
        const hr: number[] = [];
        const br: number[] = [];
        const tEnd = waveTimeRef.current;
        let bi = 0;
        for (let k = 0; k < n; k++) {
          const tk = tEnd - (n - 1 - k) * (1000 / FS);
          if (tk < breathBuf[0].t || tk > breathBuf[breathBuf.length - 1].t) continue;
          while (bi < breathBuf.length - 2 && breathBuf[bi + 1].t < tk) bi++;
          const b0 = breathBuf[bi];
          const b1 = breathBuf[Math.min(bi + 1, breathBuf.length - 1)];
          const frac = b1.t > b0.t ? (tk - b0.t) / (b1.t - b0.t) : 0;
          const rr = wave[wave.length - n + k];
          if (!(rr > 250)) continue;
          hr.push(60000 / rr);
          br.push(b0.v + (b1.v - b0.v) * Math.max(0, Math.min(1, frac)));
        }
        phaseDeg = heartBreathPhaseDeg(hr, br, FS, breathBpm / 60);
      }
    }

    // Session stats (paused while frozen)
    const ss = sessionRef.current;
    if (!frozen && hasData) {
      ss.ticks += 1;
      if (ls.locked) {
        ss.lockedTicks += 1;
        ss.streak += 1;
        ss.longest = Math.max(ss.longest, ss.streak);
      } else {
        ss.streak = 0;
      }
      if (swingRaw > 0) {
        ss.swingSum += swingRaw;
        ss.swingN += 1;
      }
    }

    // History ribbon (every 2 s)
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

    // Resonance Finder progression
    if (finder.active && !frozen) {
      const elapsed = (now - finder.stepStart) / 1000;
      if (elapsed >= FINDER_SETTLE_SEC && wave.length >= 128) {
        finder.acc.swing += swingRaw;
        finder.acc.lock += shortA.lockScore;
        finder.acc.lf += shortA.power;
        finder.acc.n += 1;
      }
      if (elapsed >= FINDER_STEP_SEC) {
        const n = Math.max(1, finder.acc.n);
        const swing = finder.acc.swing / n;
        const lock = finder.acc.lock / n;
        finder.results = [
          ...finder.results,
          {
            rateBpm: FINDER_RATES[finder.stepIdx],
            swingBpm: swing,
            lockScore: lock,
            lfPower: finder.acc.lf / n,
            samples: finder.acc.n,
            composite: swing * (0.6 + 0.4 * (lock / 100))
          }
        ];
        finder.acc = { swing: 0, lock: 0, lf: 0, n: 0 };
        if (chimeRef.current) sensoryCueEngine.playChime('bowl', { gainScale: 0.45, force: true });
        if (finder.stepIdx + 1 < FINDER_RATES.length) {
          finder.stepIdx += 1;
          finder.stepStart = now;
        } else {
          finder.active = false;
          const scored = finder.results.filter(r => r.samples > 0);
          if (scored.length) {
            const best = scored.reduce((x, y) => (y.composite > x.composite ? y : x));
            const p: ResonanceProfile = { rateBpm: best.rateBpm, timestamp: Date.now(), steps: finder.results };
            saveProfile(p);
            setProfile(p);
          }
        }
        setFinderView({ active: finder.active, stepIdx: finder.stepIdx, results: finder.results });
      }
    }

    setUi({
      tick: tickRef.current,
      peakHz: s.peak,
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
      longestStreakSec: ss.longest,
      swingMean: ss.swingN ? ss.swingSum / ss.swingN : 0,
      hasData
    });
  }, []);

  useEffect(() => {
    if (props.isMinimized || !props.isPowered) return;
    const id = window.setInterval(runTick, 1000);
    return () => window.clearInterval(id);
  }, [runTick, props.isMinimized, props.isPowered]);

  // ---- actions ----
  const handleToggleFreeze = () => setIsFrozen(v => !v);

  const resetSession = () => {
    sessionRef.current = { ticks: 0, lockedTicks: 0, streak: 0, longest: 0, swingSum: 0, swingN: 0 };
    historyRef.current = [];
    setUi(u => ({ ...u, sessionTicks: 0, lockedTicks: 0, longestStreakSec: 0, swingMean: 0 }));
  };

  const startFinder = () => {
    finderRef.current = {
      active: true,
      stepIdx: 0,
      stepStart: performance.now(),
      results: [],
      acc: { swing: 0, lock: 0, lf: 0, n: 0 }
    };
    breathBufRef.current = [];
    setFinderView({ active: true, stepIdx: 0, results: [] });
  };

  const stopFinder = () => {
    finderRef.current.active = false;
    breathBufRef.current = [];
    setFinderView(v => ({ ...v, active: false }));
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
      note: `Mayer: peak ${ui.peakHz.toFixed(3)} Hz · lock ${ui.lock.toFixed(0)}% · swing ${ui.swing.toFixed(1)} bpm · time-in-lock ${timeInLockPct.toFixed(0)}%${
        profile ? ` · RF ${profile.rateBpm.toFixed(1)}/min` : ''
      }`
    });
    setSavedNote('Saved to Coherence Memory');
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
            wave: '#38bdf8',
            ref: 'rgba(251,191,36,0.55)',
            psd: '#fbbf24',
            psdFill: 'rgba(251,191,36,0.18)',
            band: 'rgba(251,191,36,0.10)',
            breath: '#a78bfa',
            lock: '#10b981',
            open: '#f59e0b',
            empty: 'rgba(148,163,184,0.10)'
          }
        : {
            axis: '#94a3b8',
            grid: 'rgba(71,85,105,0.12)',
            text: '#475569',
            wave: '#0284c7',
            ref: 'rgba(217,119,6,0.6)',
            psd: '#d97706',
            psdFill: 'rgba(217,119,6,0.15)',
            band: 'rgba(217,119,6,0.10)',
            breath: '#7c3aed',
            lock: '#059669',
            open: '#d97706',
            empty: 'rgba(71,85,105,0.10)'
          },
    [isDarkMode]
  );

  // ---- canvas draws ----
  const drawTrace = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const padL = 34;
      const padR = 8;
      const padT = 8;
      const padB = 16;
      const w = width - padL - padR;
      const h = height - padT - padB;
      const n = TRACE_SEC * FS;
      const raw = waveRef.current.slice(-n);

      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = pal.text;
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;

      // 10 s gridlines
      for (let s = 0; s <= TRACE_SEC; s += 10) {
        const x = padL + w - (s / TRACE_SEC) * w;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + h);
        ctx.stroke();
        if (s % 30 === 0) {
          ctx.textAlign = 'center';
          ctx.fillText(s === 0 ? 'now' : plainRef.current ? `${s}s ago` : `-${s}s`, x, height - 3);
        }
      }

      if (raw.length < 16) {
        ctx.textAlign = 'center';
        ctx.fillText(plainRef.current ? 'Waiting for your heartbeat…' : 'Awaiting RR oscillation…', padL + w / 2, padT + h / 2);
        return;
      }

      const x = detrend(raw);
      let mx = 1;
      for (let i = 0; i < x.length; i++) mx = Math.max(mx, Math.abs(x[i]));
      // Slowly adapting scale (grows fast, shrinks slowly) to avoid jumpy axes
      const prev = traceScaleRef.current;
      const scale = prev <= 0 ? mx * 1.15 : mx * 1.15 > prev ? mx * 1.15 : prev + (mx * 1.15 - prev) * 0.08;
      traceScaleRef.current = scale;

      const yOf = (v: number) => padT + h / 2 - (v / scale) * (h / 2);
      const xOf = (i: number) => padL + w - ((x.length - 1 - i) / n) * w;

      // zero line + axis labels
      ctx.strokeStyle = pal.grid;
      ctx.beginPath();
      ctx.moveTo(padL, yOf(0));
      ctx.lineTo(padL + w, yOf(0));
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.text;
      ctx.fillText(`+${scale.toFixed(0)}`, padL - 4, padT + 8);
      ctx.fillText(`-${scale.toFixed(0)}`, padL - 4, padT + h);
      ctx.fillText('ms', padL - 4, yOf(0) + 3);

      // 0.10 Hz reference sinusoid fitted to the window
      if (showRefSine) {
        const fit = fitSinusoid(x, FS, 0.1);
        if (fit.amp > 0) {
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = pal.ref;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          for (let i = 0; i < x.length; i++) {
            const v = fit.amp * Math.cos((2 * Math.PI * 0.1 * i) / FS - fit.phase);
            if (i === 0) ctx.moveTo(xOf(i), yOf(v));
            else ctx.lineTo(xOf(i), yOf(v));
          }
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.strokeStyle = pal.wave;
      ctx.lineWidth = 1.75;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < x.length; i++) {
        if (i === 0) ctx.moveTo(xOf(i), yOf(x[i]));
        else ctx.lineTo(xOf(i), yOf(x[i]));
      }
      ctx.stroke();
    },
    [pal, showRefSine]
  );

  const drawPsd = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const padL = 8;
      const padR = 8;
      const padT = 10;
      const padB = 16;
      const w = width - padL - padR;
      const h = height - padT - padB;
      const fMin = 0.02;
      const fMax = 0.3;
      const xOf = (f: number) => padL + ((f - fMin) / (fMax - fMin)) * w;
      const band = bandRef.current;

      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';

      // band corridor
      ctx.fillStyle = pal.band;
      ctx.fillRect(xOf(band[0]), padT, xOf(band[1]) - xOf(band[0]), h);

      // axis ticks
      ctx.fillStyle = pal.text;
      ctx.textAlign = 'center';
      [0.05, 0.1, 0.15, 0.2, 0.25].forEach(f => ctx.fillText(plainRef.current ? `${(1 / f).toFixed(0)}s` : f.toFixed(2), xOf(f), height - 3));

      // 0.10 Hz target line
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = pal.psd;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(xOf(0.1), padT);
      ctx.lineTo(xOf(0.1), padT + h);
      ctx.stroke();
      ctx.restore();

      let freqs = specFreqRef.current;
      let psd = specPsdRef.current;
      if (freqs.length < 8 && waveRef.current.length >= 128) {
        // Early short-window estimate, recomputed once per analysis tick (not per frame)
        const cache = shortPsdRef.current;
        if (!cache || cache.tick !== uiRef.current.tick) {
          const sp = shortWindowPsd(waveRef.current.slice(-SHORT_PSD_SEC * FS), FS);
          shortPsdRef.current = { tick: uiRef.current.tick, freqs: sp.freqs, psd: sp.psd };
        }
        freqs = shortPsdRef.current!.freqs;
        psd = shortPsdRef.current!.psd;
      }
      if (freqs.length < 8) {
        ctx.fillStyle = pal.text;
        ctx.fillText(plainRef.current ? 'Collecting about a minute of heartbeats…' : 'Computing baroreflex spectrum…', padL + w / 2, padT + h / 2);
        return;
      }

      // Superfluid: each bin springs toward the latest spectrum, the ceiling breathes,
      // and the curve is a monotone spline through the bins (no invented peaks).
      const fluid = psdFluidRef.current;
      fluid.step(freqs, psd, dt);
      const mx = Math.max(1e-6, fluid.maxIn(fMin, fMax));
      const scale = fluid.stepCeiling(mx * 1.1, dt);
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

      // breath frequency marker
      const bBpm = uiRef.current.breathBpm;
      if (bBpm > 0) {
        breathGlideRef.current = breathGlideRef.current > 0 ? glide(breathGlideRef.current, bBpm / 60, 5, dt) : bBpm / 60;
        const bf = breathGlideRef.current;
        if (bf >= fMin && bf <= fMax) {
          ctx.strokeStyle = pal.breath;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(xOf(bf), padT + h);
          ctx.lineTo(xOf(bf), padT + h - 10);
          ctx.stroke();
          ctx.fillStyle = pal.breath;
          ctx.textAlign = 'center';
          ctx.fillText(plainRef.current ? 'your breathing' : 'breath', xOf(bf), padT + h - 13);
        }
      }

      // smoothed peak marker (glides between ticks)
      const pkTarget = uiRef.current.peakHz;
      if (pkTarget >= fMin && pkTarget <= fMax) {
        peakGlideRef.current = peakGlideRef.current > 0 ? glide(peakGlideRef.current, pkTarget, 5, dt) : pkTarget;
        const pk = peakGlideRef.current;
        const pd = fluid.sampleAt(pk);
        const px = xOf(pk);
        const py = yOf(pd);
        ctx.fillStyle = uiRef.current.locked ? pal.lock : pal.psd;
        ctx.beginPath();
        ctx.arc(px, py, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.textAlign = px > padL + w - 50 ? 'right' : 'left';
        ctx.fillText(plainRef.current ? `every ${(1 / Math.max(0.01, pkTarget)).toFixed(1)} s` : `${pkTarget.toFixed(3)} Hz`, px + (ctx.textAlign === 'right' ? -6 : 6), Math.max(padT + 8, py - 4));
      }
    },
    [pal]
  );

  const drawRibbon = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const hist = historyRef.current;
      const slotW = width / HISTORY_SLOTS;
      for (let i = 0; i < HISTORY_SLOTS; i++) {
        const sample = hist[hist.length - HISTORY_SLOTS + i];
        const x = i * slotW;
        if (!sample) {
          ctx.fillStyle = pal.empty;
        } else {
          ctx.fillStyle = sample.locked ? pal.lock : pal.open;
          ctx.globalAlpha = 0.25 + 0.6 * Math.min(1, sample.score / 100);
        }
        ctx.fillRect(x, 0, Math.max(1, slotW - 0.5), height);
        ctx.globalAlpha = 1;
      }
    },
    [pal]
  );

  const drawFinderRing = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const f = finderRef.current;
      if (!f.active) return;
      const now = performance.now();
      const vol = finderVolume(now);
      const rate = FINDER_RATES[f.stepIdx] ?? 6;
      const cyc = ((now - f.stepStart) / 1000) * (rate / 60);
      const inhale = cyc - Math.floor(cyc) < 0.5;
      const cx = width / 2;
      const cy = height / 2;
      const rMax = Math.min(width, height) / 2 - 6;
      const r = rMax * (0.42 + 0.58 * vol);
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, rMax, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = isDarkMode ? 'rgba(167,139,250,0.14)' : 'rgba(124,58,237,0.10)';
      ctx.strokeStyle = pal.breath;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.text;
      ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(inhale ? 'Inhale' : 'Exhale', cx, cy + 4);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pal, isDarkMode]
  );

  // ---- derived display ----
  const bandLabel = `${bandBounds[0].toFixed(2)}–${bandBounds[1].toFixed(2)}`;
  const accent = ui.locked ? '#10b981' : '#fbbf24';
  const finderStepRate = FINDER_RATES[finderView.stepIdx] ?? 0;
  const phaseLabel =
    ui.phaseDeg === null
      ? '--'
      : `${ui.phaseDeg > 0 ? '+' : ''}${ui.phaseDeg.toFixed(0)}`;
  const phaseSub =
    ui.phaseDeg === null
      ? ui.breathSource
        ? plain ? 'Watching a few breaths…' : 'Collecting breath cycles…'
        : plain ? 'Start the Breathing Guide or pace finder' : 'Start the Breath Pacer or Finder'
      : Math.abs(ui.phaseDeg) <= 30
      ? plain ? 'Moving together' : 'Near 0°: resonance'
      : ui.phaseDeg > 0
      ? plain ? 'Heart is a bit early' : 'HR leads breath'
      : plain ? 'Heart is a bit late' : 'HR lags breath';

  const finderResults = finderView.results.length ? finderView.results : profile?.steps ?? [];
  const maxComposite = finderResults.reduce((m, r) => Math.max(m, r.composite), 0) || 1;

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const panelClass = isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50';
  const btnClass = `inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
  }`;

  return (
    <ModuleWrapper
      title={plain ? 'Your Blood-Pressure Wave' : 'Mayer Wave & 0.10 Hz Baroreflex Loop'}
      subtitle={plain ? 'A slow natural wave about every 10 seconds' : 'Arterial Pressure Resonance'}
      icon={<Activity size={16} />}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout value={ui.peakHz > 0 ? (plain ? (1 / Math.max(0.01, ui.peakHz)).toFixed(1) : ui.peakHz.toFixed(3)) : '--'} unit={plain ? 's' : 'Hz'} accentColor={accent} />
      }
      coachingPrefix={ui.locked ? copy.prefixOn : copy.prefixOff}
      coachingAccentColor={accent}
      coachingCue={ui.locked ? copy.coachingOn(bandLabel, ui.lock) : copy.coachingOff(ui.peakHz)}
      {...props}
    >
      <div className="flex flex-col gap-3.5">
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="Mayer target corridor width"
              value={bandMode}
              onChange={setBandMode}
              accent="amber"
              isDarkMode={isDarkMode}
              options={[
                { value: 'NARROW', label: plain ? 'Strict' : '0.08–0.12 Hz Strict' },
                { value: 'WIDE', label: plain ? 'Relaxed' : '0.05–0.15 Hz Wide LF' }
              ]}
            />
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5">
              <ActionToggleButton
                active={showRefSine}
                onClick={() => setShowRefSine(v => !v)}
                icon={<Waves size={11} />}
                label={plain ? 'Guide wave' : '0.1 Hz Ref'}
                accent="amber"
                isDarkMode={isDarkMode}
                title={plain ? 'Show a perfect 10-second wave to compare with' : 'Show the fitted 0.10 Hz reference wave'}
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

        {/* KPI strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <MetricReadout
            label={copy.power}
            value={ui.power.toFixed(0)}
            unit={plain ? '' : 'ms²'}
            sublabel={plain ? 'how big the 10-second wave is' : `${bandLabel} Hz band`}
            accentColor={isDarkMode ? '#fbbf24' : '#b45309'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.peak}
            value={ui.peakHz > 0 ? (plain ? (1 / Math.max(0.01, ui.peakHz)).toFixed(1) : ui.peakHz.toFixed(3)) : '--'}
            unit={plain ? 's' : 'Hz'}
            sublabel={plain ? 'one wave every… (aim for 10 s)' : ui.peakHz > 0 ? `${(1 / Math.max(0.01, ui.peakHz)).toFixed(1)} s period` : 'Target: 10.0 s'}
            accentColor={isDarkMode ? '#22d3ee' : '#0e7490'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.lock}
            value={ui.lock.toFixed(0)}
            unit="%"
            sublabel={plain ? (ui.locked ? copy.stateOn : copy.stateOff) : `Q ${ui.q.toFixed(1)} · ${ui.locked ? copy.stateOn : copy.stateOff}`}
            tooltip={plain ? 'How clean and steady your 10-second wave is. Above 60 means you’re in the groove.' : 'Half band-power fraction, quarter peak sharpness (Q), quarter peak prominence. Locks at 60, releases below 45.'}
            accentColor={ui.locked ? '#10b981' : '#94a3b8'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.swing}
            value={ui.swing > 0 ? ui.swing.toFixed(1) : '--'}
            unit={plain ? 'beats/min' : 'bpm'}
            sublabel={plain ? 'how much your heart rate rises and falls' : 'Mean peak–trough per 10 s'}
            accentColor={isDarkMode ? '#38bdf8' : '#0369a1'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={plain ? 'Breathing Pace' : 'Breath Rate'}
            value={ui.breathBpm > 0 ? ui.breathBpm.toFixed(1) : '--'}
            unit="/min"
            sublabel={
              ui.breathSource === 'FINDER'
                ? plain ? 'from the pace finder' : 'Resonance Finder'
                : ui.breathSource === 'PACER'
                ? plain ? 'from the Breathing Guide' : `Breath Pacer · ${(ui.breathBpm / 60).toFixed(3)} Hz`
                : plain ? 'Breathing Guide is off' : 'Pacer not running'
            }
            accentColor={isDarkMode ? '#a78bfa' : '#6d28d9'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.phase}
            value={phaseLabel}
            unit={ui.phaseDeg === null ? undefined : '°'}
            sublabel={phaseSub}
            tooltip={plain ? 'Whether your heart rate rises at the same moment you breathe in. Near 0 means they move together.' : 'Estimated phase of heart rate against the breathing guide at the breathing frequency. At resonance they move together (near 0°).'}
            accentColor={ui.phaseDeg !== null && Math.abs(ui.phaseDeg) <= 30 ? '#10b981' : '#94a3b8'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Observatory */}
        <div className={`rounded-xl border p-2.5 flex flex-col gap-1.5 ${panelClass}`}>
          <div className="flex items-center justify-between px-1">
            <span className={`text-[11px] font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              {plain ? 'Your heart-rate wave · last 90 seconds' : 'Detrended RR Oscillation · last 90 s'}
            </span>
            <span className={`text-[10px] font-mono ${isDarkMode ? 'text-sky-400' : 'text-sky-700'}`}>
              {isFrozen ? (plain ? 'Paused' : 'Frozen snapshot') : plain ? 'lines every 10 s' : '10 s grid'}
            </span>
          </div>
          <div className="h-44 w-full">
            <CanvasStage
              mode="ondemand"
              redrawKey={`${ui.tick}-${showRefSine}-${isDarkMode}-${plain}`}
              onDraw={drawTrace}
              isMinimized={props.isMinimized}
              isPowered={props.isPowered}
              ariaLabel="Detrended RR interval oscillation over the last 90 seconds"
            />
          </div>
        </div>

        <div className={`rounded-xl border p-2.5 flex flex-col gap-1.5 ${panelClass}`}>
          <div className="flex items-center justify-between px-1">
            <span className={`text-[11px] font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              {plain ? 'Which wave is strongest' : 'Mayer Resonance Spectrum'}
            </span>
            <span className={`text-[10px] font-mono ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
              {plain ? 'shaded = target zone' : `${bandLabel} Hz corridor`}
            </span>
          </div>
          <div className="h-40 w-full">
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={drawPsd}
              isMinimized={props.isMinimized}
              isPowered={props.isPowered}
              ariaLabel="Power spectrum of heart-rate variability with the Mayer band highlighted"
            />
          </div>
        </div>

        {/* Lock history + session */}
        <div className={`rounded-xl border p-2.5 flex flex-col gap-2 ${panelClass}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <span className={`text-[11px] font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              {plain ? 'Time in the groove · last 5 minutes' : 'Lock History · last 5 min'}
            </span>
            <span className={`text-[10px] font-mono tabular-nums ${subtle}`}>
              {plain ? 'In the groove' : 'Time in lock'} {timeInLockPct.toFixed(0)}% · longest {Math.floor(ui.longestStreakSec / 60)}:
              {String(ui.longestStreakSec % 60).padStart(2, '0')} · {plain ? 'average swing' : 'mean swing'} {ui.swingMean.toFixed(1)} {plain ? 'beats/min' : 'bpm'}
            </span>
          </div>
          <div className="h-3 w-full rounded overflow-hidden">
            <CanvasStage
              mode="ondemand"
              redrawKey={`${Math.floor(ui.tick / HISTORY_EVERY_TICKS)}-${isDarkMode}`}
              onDraw={drawRibbon}
              isMinimized={props.isMinimized}
              isPowered={props.isPowered}
              ariaLabel="Baroreflex lock history ribbon"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" className={btnClass} onClick={saveSnapshot}>
              <Save size={12} /> {plain ? 'Save to Calm Journal' : 'Save to Coherence Memory'}
            </button>
            <button type="button" className={btnClass} onClick={exportCsv}>
              <Download size={12} /> {plain ? 'Save spreadsheet' : 'Export CSV'}
            </button>
            <button type="button" className={btnClass} onClick={resetSession}>
              <RotateCcw size={12} /> {plain ? 'Start over' : 'Reset Session'}
            </button>
            {savedNote && <span className="text-[11px] text-emerald-500">{savedNote}</span>}
          </div>
        </div>

        {/* Resonance Frequency Finder */}
        <div className={`rounded-xl border p-3 flex flex-col gap-2.5 ${panelClass}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col">
              <span className={`text-[12px] font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                {plain ? 'Find Your Best Breathing Pace' : 'Resonance Frequency Finder'}
              </span>
              <span className={`text-[11px] ${subtle}`}>
                {profile
                  ? `${plain ? 'Your best pace' : 'Your resonance rate'}: ${profile.rateBpm.toFixed(1)} breaths/min (${new Date(profile.timestamp).toLocaleDateString()})`
                  : plain
                  ? 'Tries 5 slow breathing paces for 2 minutes each and finds the one your heart likes best.'
                  : '5 steps × 2 min (6.5 → 4.5 breaths/min). Scores heart-rate swing at each pace.'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setChimeOn(v => !v)}
                className={btnClass}
                title={chimeOn ? (plain ? 'Chime on (tap to mute)' : 'Step chime on (click to mute)') : plain ? 'Chime off (tap to turn on)' : 'Step chime muted (click to enable)'}
                aria-pressed={chimeOn}
              >
                {chimeOn ? <Bell size={12} /> : <BellOff size={12} />}
                {chimeOn ? 'Chime On' : 'Muted'}
              </button>
              {finderView.active ? (
                <button type="button" className={btnClass} onClick={stopFinder}>
                  <Square size={12} /> Stop
                </button>
              ) : (
                <button type="button" className={btnClass} onClick={startFinder}>
                  <Target size={12} /> {plain ? (profile ? 'Try again' : 'Find my pace') : profile ? 'Re-run Finder' : 'Start Finder'}
                </button>
              )}
            </div>
          </div>

          {finderView.active && (
            <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-3 items-center">
              <div className="h-40 w-full">
                <CanvasStage
                  mode="continuous"
                  maxFps={30}
                  onDraw={drawFinderRing}
                  isMinimized={props.isMinimized}
                  isPowered={props.isPowered}
                  ariaLabel="Slow breathing guide ring"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className={`text-[12px] font-semibold ${isDarkMode ? 'text-violet-300' : 'text-violet-700'}`}>
                  {plain ? 'Pace' : 'Step'} {finderView.stepIdx + 1} of {FINDER_RATES.length}: {finderStepRate.toFixed(1)} breaths/min
                </span>
                <span className={`text-[11px] ${subtle}`}>
                  {plain
                    ? 'Follow the ring: breathe in as it grows, out as it shrinks. You can close your eyes; the chime marks each new pace.'
                    : `Follow the ring: breathe in as it grows, out as it shrinks. Scoring starts after the first ${FINDER_SETTLE_SEC} s of each step. Eyes can close; the optional chime marks each new step.`}
                </span>
              </div>
            </div>
          )}

          {finderResults.length > 0 && (
            <div className="flex flex-col gap-1">
              {finderResults.map(r => {
                const best = profile && !finderView.active && profile.rateBpm === r.rateBpm;
                return (
                  <div key={r.rateBpm} className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                    <span className={`w-14 ${best ? 'text-emerald-500 font-semibold' : subtle}`}>
                      {r.rateBpm.toFixed(1)}/m
                    </span>
                    <div className={`flex-1 h-2 rounded ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                      <div
                        className={`h-2 rounded ${best ? 'bg-emerald-500' : isDarkMode ? 'bg-violet-400/70' : 'bg-violet-500/70'}`}
                        style={{ width: `${Math.max(2, (r.composite / maxComposite) * 100)}%` }}
                      />
                    </div>
                    <span className={`w-36 text-right ${subtle}`}>
                      {r.swingBpm.toFixed(1)} {plain ? 'beats/min swing' : 'bpm'} · {plain ? 'steady' : 'lock'} {r.lockScore.toFixed(0)}%
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <DualLensPanel
          isDarkMode={isDarkMode}
          classicalTitle="0.10 Hz Arterial Baroreflex Resonance"
          classicalBody="Mayer waves are spontaneous ~10-second (0.10 Hz) oscillations in arterial blood pressure set by the delay in the sympathetic vasomotor baroreflex loop. Breathing at your personal resonance rate (usually 4.5–6.5 breaths/min) puts respiratory sinus arrhythmia in phase with this loop, which maximizes heart-rate swing. The lock score combines band-power fraction, peak sharpness (Q) and prominence, with hysteresis so the state does not flicker."
          classicalFormula="f_res ≈ 1 / (T_delay,baro + T_resp-coupling) ≈ 0.10 Hz · Lock = 50%·P_band/P_total + 25%·Q/8 + 25%·log₁₀(prominence)/2"
          frontierTitle="Macro-Scale Vascular Standing Wave"
          frontierBody="At 0.10 Hz lock, pressure-pulse reflections and vagal outflow enter constructive phase alignment, maximizing whole-body electromechanical coherence and minimizing dissipative autonomic drag."
          frontierCitation="Julien (2006) Cardiovasc. Res. · Vaschillo et al. (2006) · Lehrer & Gevirtz (2014)"
        />
      </div>
    </ModuleWrapper>
  );
};
