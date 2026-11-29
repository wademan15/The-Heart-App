import React, { useState, useRef, useEffect, useCallback, useMemo, useContext } from 'react';
import {
  Eye,
  Play,
  Square,
  Download,
  Camera,
  CameraOff,
  Trash2,
  Headphones,
  Volume2,
  VolumeX,
  Lock,
  Unlock,
  FlaskConical,
  Image as ImageIcon
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionSegmentedControl
} from '../shared/ModuleTemplatePrimitives';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { createPreStimulusAudio, PreStimulusAudioEngine } from '../../services/prestimulusAudio';
import {
  BeatSample,
  classifyBeat,
  compareGroups,
  cryptoCoin,
  cryptoUniform,
  hrAt,
  mean,
  sampleVar,
  windowHr
} from '../../services/prestimulusStats';
import { OracleMetrics } from '../../types';
import { runCardiacPhaseSurrogateTest } from '../../services/advancedNeurocardiologyDsp';

interface PreStimulusLabModuleProps {
  id: string;
  index: number;
  bpm: number;
  rmssd: number;
  rrIntervals: number[];
  lastBeatTime: number;
  oracle: OracleMetrics;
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

type ProtocolPhase = 'IDLE' | 'BASELINE' | 'ANTICIPATION' | 'STIMULUS' | 'COOLDOWN' | 'COMPLETE';
type Valence = 'CALM' | 'AROUSING';

const ANTICIPATION_SEC = 5;
const STIMULUS_SEC = 3;
const COOLDOWN_MIN_SEC = 3;
const COOLDOWN_MAX_SEC = 7;
const STIMULUS_FADE_MS = 600;
const MIN_COVERAGE = 0.6;
const PERMUTATIONS = 10000;

/** Epoch grid relative to reveal: −9 s … +3 s in 0.5 s steps */
const EPOCH_START = -9;
const EPOCH_END = 3;
const EPOCH_STEP = 0.5;
const EPOCH_TIMES: number[] = Array.from(
  { length: Math.round((EPOCH_END - EPOCH_START) / EPOCH_STEP) + 1 },
  (_, i) => EPOCH_START + i * EPOCH_STEP
);

interface LabTrial {
  trialIndex: number;
  stimulusType: Valence;
  baselineHr: number;
  preHrDelta: number;
  postHrDelta: number;
  baselineCoverage: number;
  preCoverage: number;
  excluded: boolean;
  excludeReason?: string;
  /** HR minus baseline on EPOCH_TIMES grid (null = no clean beat coverage) */
  epoch: (number | null)[];
  pupilSlope?: number;
  cooldownSec: number;
  cardiacPhase?: 'SYSTOLE' | 'DIASTOLE';
  rOffsetMs?: number;
  timestamp: number;
}

interface LabSession {
  id: string;
  startedAt: number;
  plannedTrials: number;
  baselineSec: number;
  sealed: boolean;
  completed: boolean;
  trials: LabTrial[];
}

interface LabSettings {
  plannedTrials: 10 | 20 | 30;
  baselineSec: 6 | 8 | 10;
  sealed: boolean;
  audioOn: boolean;
  volume: number;
  cardiacPhaseGating: boolean;
}

const SESSIONS_KEY = 'prestimulus_lab_sessions_v1';
const SETTINGS_KEY = 'prestimulus_lab_settings_v1';

const DEFAULT_SETTINGS: LabSettings = {
  plannedTrials: 20,
  baselineSec: 8,
  sealed: true,
  audioOn: false,
  volume: 0.5,
  cardiacPhaseGating: false
};

function loadSessions(): LabSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSessions(sessions: LabSession[]) {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
  } catch {
    /* storage full or unavailable */
  }
}

function loadSettings(): LabSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const round = (v: number, d = 2) => Number(v.toFixed(d));
const signed = (v: number, d = 2) => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;
const fmtP = (p: number) => (p < 0.001 ? '<0.001' : p.toFixed(3));

interface EpochCurve {
  mean: (number | null)[];
  se: (number | null)[];
}

function averageEpochs(trials: LabTrial[]): EpochCurve {
  const meanArr: (number | null)[] = [];
  const seArr: (number | null)[] = [];
  EPOCH_TIMES.forEach((_, i) => {
    const vals = trials.map(t => t.epoch[i]).filter((v): v is number => v !== null && v !== undefined);
    if (vals.length === 0) {
      meanArr.push(null);
      seArr.push(null);
      return;
    }
    const m = mean(vals);
    meanArr.push(m);
    seArr.push(vals.length > 1 ? Math.sqrt(sampleVar(vals, m) / vals.length) : 0);
  });
  return { mean: meanArr, se: seArr };
}

export const PreStimulusLabModule: React.FC<PreStimulusLabModuleProps> = ({
  id,
  index,
  bpm,
  rmssd,
  rrIntervals,
  oracle,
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
  const isFrontier = globalLens === 'FRONTIER';

  // --- Settings (persisted) ---
  const [settings, setSettings] = useState<LabSettings>(() => loadSettings());
  const updateSettings = (patch: Partial<LabSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // --- Sessions ledger (persisted) ---
  const [sessions, setSessions] = useState<LabSession[]>(() => loadSessions());
  const [viewSessionId, setViewSessionId] = useState<string | null>(() => {
    const s = loadSessions();
    return s.length ? s[s.length - 1].id : null;
  });
  const [scope, setScope] = useState<'session' | 'all'>('session');
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const commitSessions = useCallback((updater: (prev: LabSession[]) => LabSession[]) => {
    setSessions(prev => {
      const next = updater(prev);
      saveSessions(next);
      return next;
    });
  }, []);

  // --- Protocol state ---
  const [phase, setPhase] = useState<ProtocolPhase>('IDLE');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [currentTrialIdx, setCurrentTrialIdx] = useState(0);
  const phaseRef = useRef<ProtocolPhase>('IDLE');
  const phaseEndRef = useRef(0);
  const revealAtRef = useRef(0);
  const revealTypeRef = useRef<Valence | null>(null);
  const cooldownSecRef = useRef(COOLDOWN_MIN_SEC);
  const trialIdxRef = useRef(0);
  const activeSessionIdRef = useRef<string | null>(null);
  const pupilSamplesRef = useRef<number[]>([]);
  const isRunning = phase !== 'IDLE' && phase !== 'COMPLETE';

  // --- Audio ---
  const audioRef = useRef<PreStimulusAudioEngine | null>(null);
  const getAudio = () => {
    if (!audioRef.current) audioRef.current = createPreStimulusAudio();
    audioRef.current.setVolume(settingsRef.current.volume);
    return audioRef.current;
  };
  useEffect(() => {
    audioRef.current?.setVolume(settings.volume);
  }, [settings.volume]);
  useEffect(() => {
    if (!settings.audioOn) {
      audioRef.current?.stopAll();
      sensoryCueEngine.cancelSpeech();
    }
  }, [settings.audioOn]);
  useEffect(() => () => audioRef.current?.dispose(), []);

  // --- Beat log (beat-accurate RR with arrival timestamps) ---
  const beatsRef = useRef<BeatSample[]>([]);
  const prevRrRef = useRef<number[]>([]);
  const oracleRef = useRef(oracle);
  oracleRef.current = oracle;
  const oracleErrRef = useRef<{ oracle: number; naive: number }[]>([]);
  const [oracleStats, setOracleStats] = useState<{
    lastErr: number | null;
    maeOracle: number;
    maeNaive: number;
    n: number;
  }>({ lastErr: null, maeOracle: 0, maeNaive: 0, n: 0 });

  useEffect(() => {
    const prev = prevRrRef.current;
    const cur = rrIntervals;
    if (cur === prev) return;
    prevRrRef.current = cur;
    if (cur.length === 0) return;

    let k = 0;
    if (cur.length > prev.length) {
      k = cur.length - prev.length;
    } else if (cur.length === prev.length) {
      // Rolling buffer at capacity: find the shift that aligns the old tail
      const len = cur.length;
      for (let shift = 1; shift <= 8 && shift < len; shift++) {
        let ok = true;
        const span = Math.min(16, len - shift);
        for (let i = 0; i < span; i++) {
          if (cur[len - 1 - shift - i] !== prev[len - 1 - i]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          k = shift;
          break;
        }
      }
    } else {
      // Buffer reset (reconnect)
      beatsRef.current = [];
      oracleErrRef.current = [];
      return;
    }
    if (k <= 0) return;

    const fresh = cur.slice(-k);
    const now = performance.now();
    // Back-date earlier beats in the packet by the RR of the beats that followed them
    const times: number[] = new Array(fresh.length);
    let t = now;
    for (let i = fresh.length - 1; i >= 0; i--) {
      times[i] = t;
      t -= fresh[i];
    }
    const log = beatsRef.current;
    let prevValid: number | null = null;
    for (let i = log.length - 1; i >= 0; i--) {
      if (log[i].valid) {
        prevValid = log[i].rr;
        break;
      }
    }
    fresh.forEach((rr, i) => {
      const valid = classifyBeat(rr, prevValid);
      if (valid) prevValid = rr;
      log.push({ t: times[i], rr, valid });
    });
    // Keep 3 minutes
    while (log.length && log[0].t < now - 180000) log.shift();

    // Oracle scoring: the prediction currently held was made for the first beat of this packet
    const firstIdx = cur.length - k;
    const predicted = oracleRef.current.nextBeatMs;
    if (firstIdx >= 1 && predicted > 0 && log[log.length - k]?.valid) {
      const actual = cur[firstIdx];
      const naive = cur[firstIdx - 1];
      const errs = oracleErrRef.current;
      errs.push({ oracle: predicted - actual, naive: naive - actual });
      if (errs.length > 60) errs.shift();
      setOracleStats({
        lastErr: predicted - actual,
        maeOracle: mean(errs.map(e => Math.abs(e.oracle))),
        maeNaive: mean(errs.map(e => Math.abs(e.naive))),
        n: errs.length
      });
    }
  }, [rrIntervals]);

  // --- Optional webcam "pupil" proxy (experimental) ---
  const [experimental, setExperimental] = useState(false);
  const [pupilActive, setPupilActive] = useState(false);
  const [pupilRadiusProxy, setPupilRadiusProxy] = useState<number | null>(null);
  const [pupilError, setPupilError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pupilCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pupilRafRef = useRef<number>(0);
  const latestPupilRef = useRef<number | null>(null);

  const stopPupillometry = useCallback(() => {
    cancelAnimationFrame(pupilRafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setPupilActive(false);
    setPupilRadiusProxy(null);
    latestPupilRef.current = null;
  }, []);

  const togglePupillometry = async () => {
    if (pupilActive) {
      stopPupillometry();
      return;
    }
    setPupilError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 160, height: 120, facingMode: 'user' },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setPupilActive(true);
      const offCanvas = pupilCanvasRef.current || document.createElement('canvas');
      offCanvas.width = 64;
      offCanvas.height = 48;
      pupilCanvasRef.current = offCanvas;
      const pCtx = offCanvas.getContext('2d', { willReadFrequently: true });
      let lastSample = 0;
      let lastUi = 0;
      const sampleLoop = (now: number) => {
        pupilRafRef.current = requestAnimationFrame(sampleLoop);
        if (now - lastSample < 100 || !videoRef.current || !pCtx) return;
        lastSample = now;
        pCtx.drawImage(videoRef.current, 0, 0, 64, 48);
        const img = pCtx.getImageData(16, 12, 32, 24).data;
        let dark = 0;
        for (let i = 0; i < img.length; i += 4) {
          const lum = 0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2];
          if (lum < 42) dark++;
        }
        const proxy = Math.sqrt(dark / (32 * 24)) * 100;
        latestPupilRef.current = proxy;
        // Throttle UI text to 1 Hz (no fast-changing numbers)
        if (now - lastUi > 1000) {
          lastUi = now;
          setPupilRadiusProxy(Math.round(proxy));
        }
      };
      pupilRafRef.current = requestAnimationFrame(sampleLoop);
    } catch {
      setPupilError('Webcam access denied or unavailable.');
      stopPupillometry();
    }
  };

  useEffect(() => () => stopPupillometry(), [stopPupillometry]);
  useEffect(() => {
    if (!experimental && pupilActive) stopPupillometry();
  }, [experimental, pupilActive, stopPupillometry]);

  // --- Protocol state machine ---
  const enterPhase = useCallback((next: ProtocolPhase, durationSec: number) => {
    phaseRef.current = next;
    phaseEndRef.current = performance.now() + durationSec * 1000;
    setPhase(next);
    setSecondsLeft(Math.ceil(durationSec));
  }, []);

  const startProtocol = () => {
    const s = settingsRef.current;
    const session: LabSession = {
      id: `ps-${Date.now().toString(36)}`,
      startedAt: Date.now(),
      plannedTrials: s.plannedTrials,
      baselineSec: s.baselineSec,
      sealed: s.sealed,
      completed: false,
      trials: []
    };
    activeSessionIdRef.current = session.id;
    commitSessions(prev => [...prev, session]);
    setViewSessionId(session.id);
    setScope('session');
    trialIdxRef.current = 0;
    setCurrentTrialIdx(0);
    revealTypeRef.current = null;
    pupilSamplesRef.current = [];
    enterPhase('BASELINE', s.baselineSec);
    if (s.audioOn) {
      sensoryCueEngine.speak(`Starting ${s.plannedTrials} trials. Relax, and keep still.`, { interrupt: true });
    }
  };

  const stopProtocol = useCallback(() => {
    phaseRef.current = 'IDLE';
    revealTypeRef.current = null;
    activeSessionIdRef.current = null;
    setPhase('IDLE');
    setSecondsLeft(0);
    audioRef.current?.stopAll();
    sensoryCueEngine.cancelSpeech();
  }, []);

  useEffect(() => {
    if (!isPowered && phaseRef.current !== 'IDLE' && phaseRef.current !== 'COMPLETE') stopProtocol();
  }, [isPowered, stopProtocol]);

  const finalizeTrial = useCallback(() => {
    const s = settingsRef.current;
    const sessionId = activeSessionIdRef.current;
    const type = revealTypeRef.current;
    if (!sessionId || !type) return;
    const beats = beatsRef.current;
    const revealAt = revealAtRef.current;
    const preStart = revealAt - ANTICIPATION_SEC * 1000;
    const baseStart = preStart - s.baselineSec * 1000;

    const base = windowHr(beats, baseStart, preStart);
    const pre = windowHr(beats, preStart, revealAt);
    const post = windowHr(beats, revealAt, revealAt + STIMULUS_SEC * 1000);

    let excludeReason: string | undefined;
    if (base.coverage < MIN_COVERAGE) excludeReason = 'Low baseline beat coverage';
    else if (pre.coverage < MIN_COVERAGE) excludeReason = 'Low pre-stimulus beat coverage';

    const epoch = EPOCH_TIMES.map(tau => {
      const hr = hrAt(beats, revealAt + tau * 1000);
      return hr !== null && base.coverage > 0 ? round(hr - base.mean) : null;
    });

    const pupils = pupilSamplesRef.current;
    // Tag cardiac-cycle phase relative to the latest clean R-peak before stimulus reveal
    let rOffsetMs = 0;
    for (let i = beats.length - 1; i >= 0; i--) {
      if (beats[i].t <= revealAt) {
        rOffsetMs = Math.max(0, Math.round(revealAt - beats[i].t));
        break;
      }
    }
    const cardiacPhase: 'SYSTOLE' | 'DIASTOLE' =
      rOffsetMs >= 180 && rOffsetMs <= 320 ? 'SYSTOLE' : 'DIASTOLE';

    const trial: LabTrial = {
      trialIndex: trialIdxRef.current + 1,
      stimulusType: type,
      baselineHr: round(base.mean, 1),
      preHrDelta: round(pre.mean - base.mean),
      postHrDelta: round(post.coverage > 0 ? post.mean - base.mean : 0),
      baselineCoverage: round(base.coverage),
      preCoverage: round(pre.coverage),
      excluded: !!excludeReason,
      excludeReason,
      epoch,
      pupilSlope: pupils.length >= 4 ? round(pupils[pupils.length - 1] - pupils[0]) : undefined,
      cooldownSec: round(cooldownSecRef.current, 1),
      cardiacPhase,
      rOffsetMs,
      timestamp: Date.now()
    };
    commitSessions(prev =>
      prev.map(sess => (sess.id === sessionId ? { ...sess, trials: [...sess.trials, trial] } : sess))
    );
  }, [commitSessions]);

  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      const now = performance.now();
      const ph = phaseRef.current;
      const remaining = Math.max(0, (phaseEndRef.current - now) / 1000);
      const whole = Math.ceil(remaining);
      setSecondsLeft(prev => (prev !== whole ? whole : prev));

      if (ph === 'ANTICIPATION' && latestPupilRef.current !== null) {
        pupilSamplesRef.current.push(latestPupilRef.current);
      }
      if (remaining > 0) return;

      const s = settingsRef.current;
      if (ph === 'BASELINE') {
        pupilSamplesRef.current = [];
        enterPhase('ANTICIPATION', ANTICIPATION_SEC);
        if (s.audioOn) getAudio().playAnchor();
      } else if (ph === 'ANTICIPATION') {
        // Valence is drawn by an independent crypto coin flip at the instant of reveal
        const type: Valence = cryptoCoin() ? 'AROUSING' : 'CALM';
        revealTypeRef.current = type;
        revealAtRef.current = now;
        enterPhase('STIMULUS', STIMULUS_SEC);
        if (s.audioOn) {
          if (type === 'CALM') getAudio().playCalm();
          else getAudio().playArousing();
        }
      } else if (ph === 'STIMULUS') {
        cooldownSecRef.current = cryptoUniform(COOLDOWN_MIN_SEC, COOLDOWN_MAX_SEC);
        enterPhase('COOLDOWN', cooldownSecRef.current);
      } else if (ph === 'COOLDOWN') {
        // Finalize after cooldown so late-arriving beats (strap packet latency) are included
        finalizeTrial();
        revealTypeRef.current = null;
        const nextIdx = trialIdxRef.current + 1;
        if (nextIdx >= s.plannedTrials) {
          const sessionId = activeSessionIdRef.current;
          commitSessions(prev => prev.map(sess => (sess.id === sessionId ? { ...sess, completed: true } : sess)));
          activeSessionIdRef.current = null;
          phaseRef.current = 'COMPLETE';
          setPhase('COMPLETE');
          setSecondsLeft(0);
          if (s.audioOn) {
            sensoryCueEngine.speak('Session complete. Results are unsealed.', { interrupt: true });
          }
        } else {
          trialIdxRef.current = nextIdx;
          setCurrentTrialIdx(nextIdx);
          enterPhase('BASELINE', s.baselineSec);
        }
      }
    }, 200);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning, enterPhase, finalizeTrial, commitSessions]);

  // --- Analysis scope ---
  const viewedSession = useMemo(
    () => sessions.find(s => s.id === viewSessionId) ?? sessions[sessions.length - 1] ?? null,
    [sessions, viewSessionId]
  );
  const completedSessions = useMemo(() => sessions.filter(s => s.completed), [sessions]);
  const scopeTrials = useMemo(() => {
    const raw = scope === 'all' ? completedSessions.flatMap(s => s.trials) : viewedSession?.trials ?? [];
    return raw;
  }, [scope, completedSessions, viewedSession]);
  const cleanTrials = useMemo(() => scopeTrials.filter(t => !t.excluded), [scopeTrials]);
  const excludedCount = scopeTrials.length - cleanTrials.length;

  // Sealed: hide valence-split results for the active session until planned N completes
  const hideResults =
    isRunning && scope === 'session' && !!viewedSession && !viewedSession.completed && viewedSession.sealed;

  const comparison = useMemo(() => {
    if (hideResults) return null;
    const arousing = cleanTrials.filter(t => t.stimulusType === 'AROUSING').map(t => t.preHrDelta);
    const calm = cleanTrials.filter(t => t.stimulusType === 'CALM').map(t => t.preHrDelta);
    // Skip the permutation pass while a session is running (recomputed when idle)
    return compareGroups(arousing, calm, isRunning ? 0 : PERMUTATIONS);
  }, [cleanTrials, hideResults, isRunning]);

  const curves = useMemo(() => {
    if (hideResults) return null;
    return {
      calm: averageEpochs(cleanTrials.filter(t => t.stimulusType === 'CALM')),
      arousing: averageEpochs(cleanTrials.filter(t => t.stimulusType === 'AROUSING')),
      nCalm: cleanTrials.filter(t => t.stimulusType === 'CALM').length,
      nArousing: cleanTrials.filter(t => t.stimulusType === 'AROUSING').length
    };
  }, [cleanTrials, hideResults]);

  const oracleSkill =
    oracleStats.n >= 10 && oracleStats.maeNaive > 0 ? 1 - oracleStats.maeOracle / oracleStats.maeNaive : null;

  // --- Exports ---
  const download = (content: string | Blob, filename: string, mime: string) => {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const stamp = () => new Date().toISOString().slice(0, 19).replace(/:/g, '-');

  const exportLog = (format: 'json' | 'csv') => {
    if (sessions.length === 0) return;
    if (format === 'json') {
      download(
        JSON.stringify(
          { protocol: 'Pre-Stimulus Anticipation Lab', version: 2, epochTimesSec: EPOCH_TIMES, sessions },
          null,
          2
        ),
        `prestimulus-lab-${stamp()}.json`,
        'application/json'
      );
      return;
    }
    const header =
      'sessionId,sessionStartedAt,plannedTrials,baselineSec,sealed,completed,trialIndex,stimulusType,baselineHr,preHrDelta,postHrDelta,baselineCoverage,preCoverage,excluded,excludeReason,pupilSlope,cooldownSec,timestamp';
    const rows = sessions.flatMap(sess =>
      sess.trials.map(t =>
        [
          sess.id,
          new Date(sess.startedAt).toISOString(),
          sess.plannedTrials,
          sess.baselineSec,
          sess.sealed,
          sess.completed,
          t.trialIndex,
          t.stimulusType,
          t.baselineHr,
          t.preHrDelta,
          t.postHrDelta,
          t.baselineCoverage,
          t.preCoverage,
          t.excluded,
          t.excludeReason ?? '',
          t.pupilSlope ?? '',
          t.cooldownSec,
          new Date(t.timestamp).toISOString()
        ].join(',')
      )
    );
    download([header, ...rows].join('\n'), `prestimulus-lab-${stamp()}.csv`, 'text/csv');
  };

  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const exportPng = () => {
    const canvas = chartWrapRef.current?.querySelector('canvas');
    if (!canvas) return;
    canvas.toBlob(blob => {
      if (blob) download(blob, `prestimulus-lab-curve-${stamp()}.png`, 'image/png');
    }, 'image/png');
  };

  // Two-step clear guard
  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);
  useEffect(() => {
    if (!confirmDeleteId) return;
    const t = window.setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => window.clearTimeout(t);
  }, [confirmDeleteId]);

  const clearAll = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    commitSessions(() => []);
    setViewSessionId(null);
  };

  const deleteSession = (sid: string) => {
    if (confirmDeleteId !== sid) {
      setConfirmDeleteId(sid);
      return;
    }
    setConfirmDeleteId(null);
    commitSessions(prev => prev.filter(s => s.id !== sid));
    if (viewSessionId === sid) setViewSessionId(null);
  };

  // --- Stage canvas: fixation ring + calm-safe still stimuli (single slow fade, no motion) ---
  const drawStage = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      const bg = isDarkMode ? '#070a10' : '#0f172a';
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);
      const cx = width * 0.5;
      const cy = height * 0.5;
      const ph = phaseRef.current;
      const type = revealTypeRef.current;

      if (ph === 'STIMULUS' && type) {
        const alpha = Math.min(1, (performance.now() - revealAtRef.current) / STIMULUS_FADE_MS);
        ctx.save();
        ctx.globalAlpha = alpha;
        if (type === 'CALM') {
          const sky = ctx.createLinearGradient(0, 0, 0, height);
          sky.addColorStop(0, '#0e3b4a');
          sky.addColorStop(0.58, '#1b6f7a');
          sky.addColorStop(0.6, '#0b4a52');
          sky.addColorStop(1, '#062a30');
          ctx.fillStyle = sky;
          ctx.fillRect(0, 0, width, height);
          ctx.strokeStyle = 'rgba(165, 243, 252, 0.45)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, height * 0.59);
          ctx.lineTo(width, height * 0.59);
          ctx.stroke();
          ctx.fillStyle = '#a5f3fc';
          ctx.font = '600 12px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(isIntuitive ? 'Calm picture' : 'CALM · STILL HORIZON', cx, height - 16);
        } else {
          // Static high-contrast diagonal hazard field (no flashing, no rotation)
          ctx.fillStyle = '#3b0a14';
          ctx.fillRect(0, 0, width, height);
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, width, height);
          ctx.clip();
          ctx.fillStyle = '#d97706';
          const stripe = 26;
          for (let x = -height; x < width + height; x += stripe * 2) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x + stripe, 0);
            ctx.lineTo(x + stripe + height, height);
            ctx.lineTo(x + height, height);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
          ctx.fillStyle = 'rgba(15, 5, 8, 0.72)';
          ctx.fillRect(cx - 130, height - 34, 260, 26);
          ctx.fillStyle = '#fecdd3';
          ctx.font = '700 12px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(isIntuitive ? 'Startling picture' : 'AROUSING · HIGH CONTRAST', cx, height - 16);
        }
        ctx.restore();
        return;
      }

      // Static fixation ring
      const ring = Math.min(width, height) * 0.14;
      ctx.beginPath();
      ctx.arc(cx, cy, ring, 0, Math.PI * 2);
      ctx.strokeStyle = ph === 'ANTICIPATION' ? 'rgba(245, 158, 11, 0.6)' : 'rgba(148, 163, 184, 0.4)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(203, 213, 225, 0.8)';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.font = '600 12px monospace';
      if (ph === 'IDLE') {
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(
          isIntuitive ? 'Rest your gaze on the dot (or close your eyes), then press Start' : 'Fixate the dot · press Start Protocol',
          cx,
          cy + ring + 22
        );
      } else if (ph === 'COMPLETE') {
        ctx.fillStyle = '#fcd34d';
        ctx.fillText(isIntuitive ? 'All done. Your results are below.' : 'Session complete · results unsealed', cx, cy + ring + 22);
      } else {
        const label =
          ph === 'BASELINE'
            ? isIntuitive ? 'Resting' : 'BASELINE'
            : ph === 'ANTICIPATION'
              ? isIntuitive ? 'Waiting for the picture' : 'PRE-STIMULUS (BLIND)'
              : isIntuitive ? 'Settling' : 'COOLDOWN';
        ctx.fillStyle = ph === 'ANTICIPATION' ? '#fcd34d' : '#cbd5e1';
        ctx.fillText(`${label} · ${secondsLeft}s`, cx, cy + ring + 22);
        ctx.fillStyle = '#64748b';
        ctx.font = '11px monospace';
        ctx.fillText(`${isIntuitive ? 'Picture' : 'Trial'} ${currentTrialIdx + 1} / ${settings.plannedTrials}`, cx, 20);
      }
    },
    [isDarkMode, isIntuitive, secondsLeft, currentTrialIdx, settings.plannedTrials]
  );

  // --- Epoch chart: average HR curve around reveal, Calm vs Arousing with ±SE bands ---
  const drawChart = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.fillStyle = isDarkMode ? '#070a10' : '#0f172a';
      ctx.fillRect(0, 0, width, height);
      const padL = 46;
      const padR = 14;
      const padT = 26;
      const padB = 28;
      const plotW = width - padL - padR;
      const plotH = height - padT - padB;
      const xOf = (tSec: number) => padL + ((tSec - EPOCH_START) / (EPOCH_END - EPOCH_START)) * plotW;

      ctx.textAlign = 'center';
      ctx.font = '12px monospace';
      if (hideResults) {
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(
          isIntuitive
            ? 'Results stay hidden until all pictures are done, so you can’t be swayed mid-run.'
            : `Sealed · results unlock at ${viewedSession?.plannedTrials ?? settings.plannedTrials}/${viewedSession?.plannedTrials ?? settings.plannedTrials} trials`,
          width / 2,
          height / 2
        );
        return;
      }
      if (!curves || curves.nCalm + curves.nArousing === 0) {
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(
          isIntuitive ? 'Run a session to see your average heart curve.' : 'No clean trials yet · run a session to build the epoch average',
          width / 2,
          height / 2
        );
        return;
      }

      // Y range
      let maxAbs = 1.5;
      [curves.calm, curves.arousing].forEach(c =>
        c.mean.forEach((m, i) => {
          if (m !== null) maxAbs = Math.max(maxAbs, Math.abs(m) + (c.se[i] ?? 0));
        })
      );
      const yMax = Math.ceil(maxAbs);
      const yOf = (v: number) => padT + plotH * 0.5 - (v / yMax) * (plotH * 0.5);

      // Phase shading
      ctx.fillStyle = 'rgba(245, 158, 11, 0.07)';
      ctx.fillRect(xOf(-ANTICIPATION_SEC), padT, xOf(0) - xOf(-ANTICIPATION_SEC), plotH);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.06)';
      ctx.fillRect(xOf(0), padT, xOf(EPOCH_END) - xOf(0), plotH);

      // Grid + zero line
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1;
      for (let s = EPOCH_START; s <= EPOCH_END; s += 3) {
        ctx.beginPath();
        ctx.moveTo(xOf(s), padT);
        ctx.lineTo(xOf(s), padT + plotH);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, yOf(0));
      ctx.lineTo(width - padR, yOf(0));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(252, 211, 77, 0.55)';
      ctx.beginPath();
      ctx.moveTo(xOf(0), padT);
      ctx.lineTo(xOf(0), padT + plotH);
      ctx.stroke();

      // Axis labels
      ctx.fillStyle = '#64748b';
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`+${yMax}`, padL - 6, padT + 8);
      ctx.fillText('0', padL - 6, yOf(0) + 3);
      ctx.fillText(`−${yMax}`, padL - 6, padT + plotH);
      ctx.save();
      ctx.translate(12, padT + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillText(isIntuitive ? 'heart change (bpm)' : 'ΔHR vs baseline (bpm)', 0, 0);
      ctx.restore();
      ctx.textAlign = 'center';
      for (let s = EPOCH_START; s <= EPOCH_END; s += 3) {
        ctx.fillText(`${s > 0 ? '+' : ''}${s}s`, xOf(s), height - 10);
      }
      ctx.fillStyle = '#fcd34d';
      ctx.fillText(isIntuitive ? 'picture' : 'reveal', xOf(0), padT - 8);
      ctx.fillStyle = '#b45309';
      ctx.fillText(isIntuitive ? 'waiting' : 'blind window', xOf(-ANTICIPATION_SEC / 2), padT - 8);

      const drawCurve = (c: EpochCurve, color: string, band: string) => {
        // SE band
        ctx.fillStyle = band;
        ctx.beginPath();
        let started = false;
        const pts: { x: number; lo: number; hi: number }[] = [];
        EPOCH_TIMES.forEach((tSec, i) => {
          const m = c.mean[i];
          const se = c.se[i];
          if (m === null || se === null) return;
          pts.push({ x: xOf(tSec), lo: yOf(m - se), hi: yOf(m + se) });
        });
        pts.forEach(p => {
          if (!started) {
            ctx.moveTo(p.x, p.hi);
            started = true;
          } else ctx.lineTo(p.x, p.hi);
        });
        for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, pts[i].lo);
        ctx.closePath();
        if (pts.length > 1) ctx.fill();
        // Mean line
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        started = false;
        EPOCH_TIMES.forEach((tSec, i) => {
          const m = c.mean[i];
          if (m === null) {
            started = false;
            return;
          }
          if (!started) {
            ctx.moveTo(xOf(tSec), yOf(m));
            started = true;
          } else ctx.lineTo(xOf(tSec), yOf(m));
        });
        ctx.stroke();
      };
      if (curves.nCalm > 0) drawCurve(curves.calm, '#22d3ee', 'rgba(34, 211, 238, 0.14)');
      if (curves.nArousing > 0) drawCurve(curves.arousing, '#fb7185', 'rgba(251, 113, 133, 0.14)');

      // Legend
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#22d3ee';
      ctx.fillText(isIntuitive ? `● Calm (${curves.nCalm})` : `● Calm n=${curves.nCalm}`, padL + 6, padT + 12);
      ctx.fillStyle = '#fb7185';
      ctx.fillText(isIntuitive ? `● Startling (${curves.nArousing})` : `● Arousing n=${curves.nArousing}`, padL + 96, padT + 12);
      ctx.fillStyle = '#64748b';
      ctx.fillText(isIntuitive ? 'shading = wiggle room' : 'band = ±1 SE', padL + 206, padT + 12);
    },
    [isDarkMode, isIntuitive, hideResults, curves, viewedSession, settings.plannedTrials]
  );

  // --- Lens-aware copy ---
  const hasStats = !!comparison;
  const headerValue = isRunning
    ? `${currentTrialIdx + 1}/${settings.plannedTrials}`
    : hasStats
      ? comparison!.cohenD.toFixed(2)
      : oracle.nextBeatMs > 0
        ? `${Math.round(oracle.nextBeatMs)} ms`
        : '--';
  const headerLabel = isRunning ? (isIntuitive ? 'Picture' : 'Trial') : hasStats ? (isIntuitive ? 'Effect' : "Cohen's d") : isIntuitive ? 'Next beat gap' : 'Next RR';

  const coachingCue = (() => {
    if (bpm <= 0 && !isRunning) {
      return isIntuitive
        ? 'Connect your heart sensor first. This test needs real beat-to-beat data.'
        : 'No live RR stream. Connect a chest strap / ECG source to run beat-accurate trials.';
    }
    if (phase === 'ANTICIPATION') {
      return isIntuitive
        ? 'Stay still. The picture has not been chosen yet; it is picked by a coin flip the instant it appears.'
        : `Trial ${currentTrialIdx + 1}/${settings.plannedTrials}: 5 s blind window. Valence is drawn by crypto coin flip at reveal.`;
    }
    if (isRunning) {
      return isIntuitive
        ? 'Breathe normally and keep still. Gaps between rounds vary so you can’t time the next picture.'
        : `Baseline ${settings.baselineSec} s → 5 s blind → 3 s reveal → jittered ${COOLDOWN_MIN_SEC}–${COOLDOWN_MAX_SEC} s cooldown. ${settings.sealed ? 'Results sealed until planned N.' : 'Unsealed run: beware optional stopping.'}`;
    }
    if (comparison) {
      if (isIntuitive) {
        const fluke = comparison.pPerm ?? comparison.pWelch;
        return fluke < 0.05
          ? `Your heart shifted differently before startling pictures than calm ones. A difference this big would happen by chance about ${Math.max(1, Math.round(fluke * 100))}% of the time. Repeat it before trusting it.`
          : 'So far your heart before each picture looks the same for calm and startling ones, which is what pure chance predicts.';
      }
      if (isFrontier) {
        return `Pre-stimulus ΔHR difference ${signed(comparison.diff)} bpm (d = ${comparison.cohenD.toFixed(2)}). Published presentiment meta-analyses report small effects (d ≈ 0.2–0.3); expect wide CIs at n < 100.`;
      }
      return `Welch t(${comparison.df.toFixed(1)}) = ${comparison.t.toFixed(2)}, p = ${fmtP(comparison.pWelch)}; permutation p = ${comparison.pPerm !== null ? fmtP(comparison.pPerm) : '--'}; d = ${comparison.cohenD.toFixed(2)} [${comparison.dCiLow.toFixed(2)}, ${comparison.dCiHigh.toFixed(2)}].`;
    }
    return isIntuitive
      ? 'Each round: rest, wait 5 seconds, then a calm or startling picture appears at random. We check if your heart reacts early.'
      : `Each trial: ${settings.baselineSec} s baseline, 5 s blind pre-stimulus window, 3 s reveal. ΔHR is computed from beat-accurate RR with ectopic rejection.`;
  })();

  const lbl = (intuitive: string, empirical: string) => (isIntuitive ? intuitive : empirical);
  const idle = !isRunning;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Gut-Feeling Test', empirical: 'Pre-Stimulus Anticipation Lab & Oracle' }}
      subtitle={{
        intuitive: 'Does your heart react before you see a surprise picture?',
        empirical: 'Blinded Coin-Flip Trials · Beat-Accurate ΔHR · Micro-LSTM Beat Predictor'
      }}
      icon={<Eye size={16} />}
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
        <div className="flex items-center gap-2">
          <HeaderStatusReadout
            label={headerLabel}
            value={headerValue}
            accentColor={isRunning ? '#f59e0b' : hasStats ? '#f59e0b' : '#22d3ee'}
          />
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              updateSettings({ audioOn: !settings.audioOn });
            }}
            className={`inline-flex items-center justify-center w-7 h-7 rounded-md border transition-colors ${
              settings.audioOn
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700 bg-slate-900/60 text-slate-400 hover:text-slate-200'
            }`}
            title={settings.audioOn ? lbl('Turn sounds off', 'Mute trial sounds') : lbl('Turn sounds on', 'Unmute trial sounds')}
            aria-label={settings.audioOn ? lbl('Turn sounds off', 'Mute trial sounds') : lbl('Turn sounds on', 'Unmute trial sounds')}
            aria-pressed={settings.audioOn}
          >
            {settings.audioOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
        </div>
      }
      coachingPrefix={isIntuitive ? 'Gut-Feeling Test' : 'Anticipatory HRV'}
      coachingAccentColor="#f59e0b"
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        {/* Protocol toolbar */}
        <ModuleActionStrip
          left={
            <>
              {idle ? (
                <ActionToggleButton
                  active
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={startProtocol}
                  disabled={bpm <= 0}
                  icon={<Play size={12} />}
                  label={phase === 'COMPLETE' ? lbl('Go again', 'New Session') : lbl('Start', 'Start Protocol')}
                  title={bpm <= 0 ? lbl('Connect your heart sensor first', 'Connect a heart sensor first') : lbl('Start a round of surprise pictures', 'Start a blinded session')}
                />
              ) : (
                <ActionToggleButton
                  active
                  accent="rose"
                  isDarkMode={isDarkMode}
                  onClick={stopProtocol}
                  icon={<Square size={11} />}
                  label={`${lbl('Stop', 'Abort')} ${currentTrialIdx + 1}/${settings.plannedTrials}`}
                  title={lbl('Stop now. This round is saved but left out of the totals.', 'Abort: partial sessions are kept but excluded from pooled stats')}
                />
              )}

              <ActionSegmentedControl
                value={settings.plannedTrials}
                onChange={v => idle && updateSettings({ plannedTrials: v })}
                options={[
                  { value: 10 as const, label: '10' },
                  { value: 20 as const, label: '20' },
                  { value: 30 as const, label: '30' }
                ]}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel={lbl('How many pictures', 'Planned trial count')}
              />

              <ActionSegmentedControl
                value={settings.baselineSec}
                onChange={v => idle && updateSettings({ baselineSec: v })}
                options={[
                  { value: 6 as const, label: '6s' },
                  { value: 8 as const, label: '8s' },
                  { value: 10 as const, label: '10s' }
                ]}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel={lbl('Rest time before each picture', 'Baseline duration')}
              />

              <ActionToggleButton
                active={settings.sealed}
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={!idle}
                onClick={() => updateSettings({ sealed: !settings.sealed })}
                icon={settings.sealed ? <Lock size={12} /> : <Unlock size={12} />}
                label={settings.sealed ? lbl('Results hidden', 'Sealed') : lbl('Results shown', 'Unsealed')}
                title={lbl('Hide results until the round is done, so you are not tempted to stop when it looks good', 'Sealed hides results until the planned number of trials is done (prevents stopping early when it looks good)')}
              />

              <ActionToggleButton
                active={settings.cardiacPhaseGating}
                accent="violet"
                isDarkMode={isDarkMode}
                onClick={() => updateSettings({ cardiacPhaseGating: !settings.cardiacPhaseGating })}
                icon={<FlaskConical size={12} />}
                label={settings.cardiacPhaseGating ? 'ec-Systole/Diastole On' : 'Cardiac-Phase Gate'}
                title="Tag reveal onset by cardiac phase (ec-Systole R+180–320 ms vs ec-Diastole) and run surrogate-heartbeat null permutations"
              />

              <ActionToggleButton
                active={settings.audioOn}
                accent="emerald"
                isDarkMode={isDarkMode}
                onClick={() => updateSettings({ audioOn: !settings.audioOn })}
                icon={<Headphones size={12} />}
                label={lbl('Sounds', 'Eyes-Closed Audio')}
                title={lbl('A soft swell for calm pictures, a quick whoosh for startling ones. Off by default.', 'Soft swell for Calm, short noise whoosh for Arousing. Off by default.')}
              />

              {settings.audioOn && (
                <label
                  className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-400 px-1"
                  onClick={e => e.stopPropagation()}
                >
                  {lbl('Volume', 'Vol')}
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(settings.volume * 100)}
                    onChange={e => updateSettings({ volume: Number(e.target.value) / 100 })}
                    className="w-20 accent-emerald-400"
                    aria-label={lbl('Sound volume', 'Trial sound volume')}
                  />
                </label>
              )}

              <ActionToggleButton
                active={experimental}
                accent="violet"
                isDarkMode={isDarkMode}
                onClick={() => setExperimental(v => !v)}
                icon={<FlaskConical size={12} />}
                label={lbl('Try the camera', 'Experimental')}
                title={lbl('Show a rough camera check of your eyes', 'Show experimental webcam pupil proxy')}
              />
              {experimental && (
                <ActionToggleButton
                  active={pupilActive}
                  accent="violet"
                  isDarkMode={isDarkMode}
                  onClick={togglePupillometry}
                  icon={pupilActive ? <CameraOff size={12} /> : <Camera size={12} />}
                  label={pupilActive ? `${lbl('Eye check', 'Pupil proxy')} ${pupilRadiusProxy ?? '--'}` : lbl('Eye check', 'Pupil proxy')}
                  title={lbl('Counts dark spots in the middle of the camera picture. A rough guess, not a real eye measurement.', 'Dark-pixel count in the centre of the webcam frame. Not a validated pupil measure.')}
                />
              )}
            </>
          }
          right={
            sessions.length > 0 ? (
              <>
                <ActionToggleButton accent="cyan" isDarkMode={isDarkMode} onClick={() => exportLog('csv')} icon={<Download size={12} />} label={lbl('Save table', 'CSV')} />
                <ActionToggleButton accent="cyan" isDarkMode={isDarkMode} onClick={() => exportLog('json')} icon={<Download size={12} />} label={lbl('Save data', 'JSON')} />
                <ActionToggleButton accent="cyan" isDarkMode={isDarkMode} onClick={exportPng} icon={<ImageIcon size={12} />} label={lbl('Save picture', 'PNG')} title={lbl('Save the chart as a picture', 'Save the average curve chart')} />
                <ActionToggleButton
                  accent="rose"
                  active={confirmClear}
                  isDarkMode={isDarkMode}
                  disabled={!idle}
                  onClick={clearAll}
                  icon={<Trash2 size={12} />}
                  label={confirmClear ? lbl('Really delete all?', 'Confirm clear all?') : lbl('Delete all', 'Clear')}
                  title={lbl('Delete every saved round (asks first)', 'Delete all saved sessions (asks to confirm)')}
                />
              </>
            ) : undefined
          }
        />

        {experimental && (
          <div className="text-[11px] font-mono text-violet-300/80 bg-violet-950/20 border border-violet-500/20 rounded-lg px-3 py-1.5">
            {lbl(
              'Just for fun: the eye check counts dark spots in the middle of the camera picture. Room light and hair throw it off a lot, so do not read much into it.',
              'Experimental: the pupil proxy counts dark pixels in the webcam frame centre. Lighting and hair dominate it; treat any slope as exploratory only.'
            )}
          </div>
        )}
        {pupilError && (
          <div className="text-xs font-mono text-rose-400 bg-rose-950/30 border border-rose-500/30 rounded-lg px-3 py-1.5">{pupilError}</div>
        )}
        <video ref={videoRef} className="hidden" muted playsInline />

        {/* Stimulus / fixation stage */}
        <div className="w-full h-44 rounded-xl overflow-hidden border border-slate-800/80">
          <CanvasStage
            onDraw={drawStage}
            mode={isRunning ? 'continuous' : 'ondemand'}
            redrawKey={`${phase}-${isIntuitive}-${isDarkMode}`}
            maxFps={20}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={lbl('Picture screen', 'Pre-stimulus fixation and stimulus viewport')}
          />
        </div>

        {/* Scope selector */}
        <div className="flex flex-wrap items-center gap-2">
          <ActionSegmentedControl
            value={scope}
            onChange={v => setScope(v)}
            options={[
              { value: 'session' as const, label: lbl('This session', 'Session') },
              { value: 'all' as const, label: lbl(`All finished (${completedSessions.length})`, `Pooled completed (${completedSessions.length})`) }
            ]}
            accent="amber"
            isDarkMode={isDarkMode}
            ariaLabel={lbl('Which rounds to count', 'Analysis scope')}
          />
          <span className="text-[11px] font-mono text-slate-500">
            {isIntuitive
              ? `${scopeTrials.length} pictures · ${excludedCount} skipped (bad sensor reading)`
              : `${scopeTrials.length} trials · ${excludedCount} excluded (artifact / low coverage)`}
          </span>
        </div>

        {/* Epoch average chart */}
        <div ref={chartWrapRef} className="w-full h-56 rounded-xl overflow-hidden border border-slate-800/80">
          <CanvasStage
            onDraw={drawChart}
            mode="ondemand"
            redrawKey={`${scopeTrials.length}-${hideResults}-${isIntuitive}-${isDarkMode}-${scope}-${viewedSession?.id}`}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={lbl('How your heart rate changed around each picture, calm versus startling', 'Average heart-rate change around stimulus reveal, calm versus arousing')}
          />
        </div>

        {/* Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <MetricReadout
            label={lbl('Early heart shift', 'Pre-ΔHR (A − C)')}
            value={comparison ? signed(comparison.diff) : hideResults ? lbl('hidden', 'sealed') : '--'}
            unit={lbl('beats/min', 'bpm')}
            sublabel={
              comparison
                ? lbl(`${comparison.nA} startling · ${comparison.nB} calm`, `n=${comparison.nA} A / ${comparison.nB} C`)
                : lbl('needs 2 of each kind', 'needs ≥2 of each')
            }
            tooltip={lbl(
              'How much more your heart sped up in the 5 seconds before a startling picture than before a calm one.',
              'Mean heart-rate change in the 5 s before Arousing reveals minus before Calm reveals.'
            )}
            accentColor="#f59e0b"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={lbl('Fluke chance', 'Welch t-test')}
            value={comparison ? fmtP(comparison.pWelch) : '--'}
            unit={isIntuitive ? undefined : 'p'}
            sublabel={
              isIntuitive
                ? 'lower = less likely luck'
                : comparison
                  ? `t=${comparison.t.toFixed(2)} · df=${comparison.df.toFixed(1)}`
                  : 'two-sided'
            }
            tooltip={lbl(
              'The chance you would see a gap this big by pure luck. Under 0.05 is usually called real.',
              'Welch two-sample t-test with Welch–Satterthwaite degrees of freedom.'
            )}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={lbl('Effect size', "Cohen's d")}
            value={comparison ? comparison.cohenD.toFixed(2) : '--'}
            sublabel={
              comparison
                ? lbl(
                    `likely between ${comparison.dCiLow.toFixed(2)} and ${comparison.dCiHigh.toFixed(2)}`,
                    `95% CI ${comparison.dCiLow.toFixed(2)} … ${comparison.dCiHigh.toFixed(2)}`
                  )
                : lbl('how big the gap is', 'pooled SD')
            }
            tooltip={lbl(
              'How big the difference is. If the likely range includes 0, there may be no difference at all.',
              'Standardised difference. If the CI crosses 0, the data are compatible with no effect.'
            )}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={lbl('Shuffle test', 'Permutation p')}
            value={comparison && comparison.pPerm !== null ? fmtP(comparison.pPerm) : '--'}
            unit={isIntuitive ? undefined : 'p'}
            sublabel={lbl(`${(PERMUTATIONS / 1000).toFixed(0)}k random reshuffles`, `${(PERMUTATIONS / 1000).toFixed(0)}k label shuffles`)}
            tooltip={lbl(
              'Mixes up which pictures were calm or startling 10,000 times to see how often luck alone gives a gap this big.',
              'Randomly reshuffles Calm/Arousing labels 10,000 times. Assumption-free check of the t-test.'
            )}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={lbl('Beat predictor', 'Oracle skill')}
            value={oracleSkill !== null ? `${oracleSkill >= 0 ? '+' : ''}${Math.round(oracleSkill * 100)}` : '--'}
            unit="%"
            sublabel={
              oracleStats.n > 0
                ? lbl(
                    `off by ${Math.round(oracleStats.maeOracle)} ms vs ${Math.round(oracleStats.maeNaive)} ms simple guess`,
                    `MAE ${Math.round(oracleStats.maeOracle)} vs naive ${Math.round(oracleStats.maeNaive)} ms`
                  )
                : lbl('vs guessing "same as last beat"', 'vs "next = last" guess')
            }
            tooltip={lbl(
              'A small learning program guesses when your next heartbeat will land. Above 0 means it beats just guessing the same gap as last time.',
              "Micro-LSTM next-beat forecast scored against the beat it actually predicted. Positive = beats the naive 'next beat equals last beat' guess."
            )}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={lbl('Heart rate', 'Live HR')}
            value={bpm > 0 ? bpm : '--'}
            unit={lbl('beats/min', 'bpm')}
            sublabel={lbl(`beat-to-beat wobble ${rmssd > 0 ? rmssd.toFixed(1) : '--'} ms`, `RMSSD ${rmssd > 0 ? rmssd.toFixed(1) : '--'} ms`)}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Trial log (hidden while sealed) */}
        {scopeTrials.length > 0 && !hideResults && (
          <div className="rounded-lg border border-slate-800/80 overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="bg-slate-900/80 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-1.5">#</th>
                  <th className="px-3 py-1.5">{lbl('Picture', 'Valence')}</th>
                  <th className="px-3 py-1.5">{lbl('Resting', 'Base HR')}</th>
                  <th className="px-3 py-1.5">{lbl('Before', 'Pre-ΔHR (5s)')}</th>
                  <th className="px-3 py-1.5">{lbl('After', 'Post-ΔHR')}</th>
                  <th className="px-3 py-1.5">{lbl('Signal', 'Coverage')}</th>
                  <th className="px-3 py-1.5">{lbl('Counted?', 'Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {scopeTrials
                  .slice(-8)
                  .reverse()
                  .map((t, i) => (
                    <tr key={`${t.timestamp}-${i}`} className={t.excluded ? 'text-slate-600' : 'text-slate-300'}>
                      <td className="px-3 py-1.5 tabular-nums text-slate-500">{t.trialIndex}</td>
                      <td className={`px-3 py-1.5 font-semibold ${t.stimulusType === 'AROUSING' ? 'text-rose-400' : 'text-cyan-400'}`}>
                        {isIntuitive ? (t.stimulusType === 'AROUSING' ? 'Startling' : 'Calm') : t.stimulusType}
                      </td>
                      <td className="px-3 py-1.5 tabular-nums">{t.baselineHr} bpm</td>
                      <td className="px-3 py-1.5 tabular-nums">{signed(t.preHrDelta)} bpm</td>
                      <td className="px-3 py-1.5 tabular-nums">{signed(t.postHrDelta)} bpm</td>
                      <td className="px-3 py-1.5 tabular-nums">{Math.round(Math.min(t.baselineCoverage, t.preCoverage) * 100)}%</td>
                      <td className="px-3 py-1.5">{t.excluded ? (isIntuitive ? 'skipped' : t.excludeReason) : isIntuitive ? 'yes' : 'ok'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Session ledger */}
        {sessions.length > 0 && (
          <div className="rounded-lg border border-slate-800/80 overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="bg-slate-900/80 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-1.5">{lbl('Round', 'Session')}</th>
                  <th className="px-3 py-1.5">{lbl('Pictures', 'Trials')}</th>
                  <th className="px-3 py-1.5">{lbl('Rest', 'Baseline')}</th>
                  <th className="px-3 py-1.5">{lbl('Results', 'Mode')}</th>
                  <th className="px-3 py-1.5">{lbl('State', 'Status')}</th>
                  <th className="px-3 py-1.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {sessions
                  .slice()
                  .reverse()
                  .slice(0, 12)
                  .map(sess => {
                    const isViewed = scope === 'session' && viewedSession?.id === sess.id;
                    const isActive = sess.id === activeSessionIdRef.current;
                    return (
                      <tr
                        key={sess.id}
                        className={`cursor-pointer ${isViewed ? 'bg-amber-500/5 text-slate-200' : 'text-slate-400 hover:text-slate-200'}`}
                        onClick={() => {
                          setViewSessionId(sess.id);
                          setScope('session');
                        }}
                      >
                        <td className="px-3 py-1.5">{new Date(sess.startedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</td>
                        <td className="px-3 py-1.5 tabular-nums">
                          {sess.trials.length}/{sess.plannedTrials}
                        </td>
                        <td className="px-3 py-1.5 tabular-nums">{sess.baselineSec}s</td>
                        <td className="px-3 py-1.5">{sess.sealed ? lbl('hidden', 'sealed') : lbl('shown', 'unsealed')}</td>
                        <td className={`px-3 py-1.5 ${sess.completed ? 'text-emerald-400' : 'text-slate-500'}`}>
                          {isActive
                            ? lbl('going now', 'running')
                            : sess.completed
                              ? lbl('done', 'complete')
                              : lbl('stopped early (not counted)', 'partial (not pooled)')}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          {!isActive && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                deleteSession(sess.id);
                              }}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                                confirmDeleteId === sess.id
                                  ? 'border-rose-500/50 text-rose-300 bg-rose-500/10'
                                  : 'border-transparent text-slate-500 hover:text-rose-300'
                              }`}
                              aria-label={lbl('Delete this round', 'Delete session')}
                            >
                              <Trash2 size={11} />
                              {confirmDeleteId === sess.id ? lbl('sure?', 'confirm') : ''}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}

        {/* Cardiac-Cycle Phase Gating (ec-Systole vs ec-Diastole) & Surrogate-Heartbeat Null Control */}
        {(() => {
          const tagged = scopeTrials.filter(t => t.cardiacPhase);
          const surr = runCardiacPhaseSurrogateTest(
            tagged.map(t => ({
              cardiacPhase: t.cardiacPhase!,
              metricDelta: t.preHrDelta,
              artifactClean: !t.excluded
            })),
            500,
            42
          );
          const cleanRate =
            scopeTrials.length > 0
              ? Math.round((scopeTrials.filter(t => !t.excluded).length / scopeTrials.length) * 100)
              : 100;
          return (
            <div
              className={`rounded-lg border p-3 space-y-2 ${
                isDarkMode ? 'bg-slate-950/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className={`text-xs font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                    Cardiac-Cycle Phase Gating (ec-Systole R+180–320 ms vs. ec-Diastole) &amp; Surrogate Null Control
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Tests baroreceptor afferent gating against 500 shuffled-heartbeat surrogate permutations (ECG coverage gate ≥ 60%).
                  </div>
                </div>
                <span
                  className={`font-mono text-xs ${
                    surr.validTrials < 4
                      ? 'text-slate-500'
                      : surr.passedNullControl
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                  }`}
                >
                  {surr.validTrials < 4
                    ? `NEED ≥4 PHASE-TAGGED TRIALS (${surr.validTrials})`
                    : surr.passedNullControl
                      ? `◆ PHASE EFFECT p=${surr.surrogatePValue.toFixed(3)}`
                      : `● NULL CONSISTENT p=${surr.surrogatePValue.toFixed(3)}`}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-xs">
                <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className="text-[10px] text-slate-500">ec-Systole ΔHR</div>
                  <div className="font-semibold text-rose-400">{surr.validTrials >= 2 ? `${signed(surr.systoleMean)} bpm` : '—'}</div>
                </div>
                <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className="text-[10px] text-slate-500">ec-Diastole ΔHR</div>
                  <div className="font-semibold text-cyan-400">{surr.validTrials >= 2 ? `${signed(surr.diastoleMean)} bpm` : '—'}</div>
                </div>
                <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className="text-[10px] text-slate-500">Observed vs Surrogate</div>
                  <div className="font-semibold text-slate-200">
                    {surr.validTrials >= 4
                      ? `${signed(surr.observedDiff)} / ${signed(surr.surrogateMeanDiff)}`
                      : '—'}
                  </div>
                </div>
                <div className={`p-2 rounded border ${isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className="text-[10px] text-slate-500">ECG Artifact Pass</div>
                  <div className="font-semibold text-emerald-400">{cleanRate}% clean</div>
                </div>
              </div>
            </div>
          );
        })()}

        <DualLensPanel
          classicalTitle="Empirical Design: Blinded Coin-Flip Trials & Online RNN Prediction"
          classicalBody={`Each trial records a ${settings.baselineSec} s resting baseline, a 5 s blind pre-stimulus window, a 3 s still-image (and optional sound) reveal, and a jittered ${COOLDOWN_MIN_SEC}–${COOLDOWN_MAX_SEC} s cooldown. Valence is drawn by an independent crypto coin flip at the instant of reveal, so the trial history carries no information about the next stimulus (avoids the expectation bias of balanced queues). HR is computed time-weighted from beat-accurate RR intervals with ectopic (>20% jump) rejection; trials with <60% clean coverage are excluded. Arousing vs Calm pre-stimulus ΔHR is compared with a Welch t-test, Cohen's d with 95% CI, and a 10,000-shuffle permutation test. Sealed mode hides results until the planned N, and only completed sessions are pooled. The Micro-LSTM next-beat forecast is scored against the beat it predicted and compared to a naive last-beat guess.`}
          classicalFormula="t = (μ_A − μ_C) / √(s²_A/n_A + s²_C/n_C) · df = Welch–Satterthwaite · d = (μ_A − μ_C)/s_pooled · skill = 1 − MAE_LSTM / MAE_naive"
          frontierTitle="Frontier: McCraty (2004), Radin & Mossbridge Presentiment Hypothesis"
          frontierBody="HeartMath (McCraty et al. 2004) and pupillometry/electrodermal studies (Radin; Mossbridge et al. 2012 meta-analysis) report small pre-stimulus physiological differences a few seconds before randomly selected arousing stimuli. Critics attribute such effects to expectation bias, optional stopping, and analysis flexibility. This lab removes those known artifacts by design (independent randomization, sealed planned N, pre-fixed windows, exportable raw data) so any residual effect you find is an honest one."
          frontierCitation="McCraty R, Atkinson M, Bradley RT (2004) J Altern Complement Med 10:133 · Mossbridge J, Tressoldi P, Utts J (2012) Front Psychol 3:390 · Oschman & Oschman (2015) J Vortex Sci Technol 2:121"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
