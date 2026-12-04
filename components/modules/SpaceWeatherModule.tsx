import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Download,
  Globe,
  Headphones,
  NotebookPen,
  RefreshCw,
  ShieldAlert,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import type { AlphaMetrics, BreathPhase, SpectralMetrics } from '../../types';
import {
  ActionRangeControl,
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  fetchLiveSpaceWeather,
  getSimulatedSpaceWeather,
  type GeomagneticState,
  SPACE_WEATHER_CACHE_TTL_MS,
  type SpaceWeatherScenario,
  type SpaceWeatherSnapshot
} from '../../services/spaceWeather';
import {
  appendGeoHrvEntry,
  clearGeoHrvJournal,
  deleteGeoHrvEntry,
  type GeoHrvEntry,
  geoHrvJournalToCsv,
  loadGeoHrvJournal,
  subscribeGeoHrvJournal,
  summarizeByKpBand,
  updateGeoHrvNote
} from '../../services/spaceWeatherJournal';
import { audioArbiter } from '../../services/audioArbiter';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import {
  getPersonalResonanceProfile,
  subscribePersonalResonanceProfile
} from '../../services/resonanceProfileStore';
import { spaceWeatherAudio } from '../../services/space_weatherAudio';
import {
  AUTO_LOG_GAP_MS,
  computeObservedGeoDelta,
  computeRecommendedBreathGuidance,
  computeSettledHrvWindow,
  computeSpaceWeatherProvenance,
  evaluateSpaceWeatherGuard,
  HRV_SAMPLE_MS,
  HRV_SETTLE_MS,
  type HrvSettleSample,
  type HrvWindowEvaluation,
  kpColorFor,
  SIGNAL_STALE_MS
} from '../../services/space_weatherDsp';
import { ObservatoryView, SpaceWeatherObservatory } from './SpaceWeatherObservatory';

interface SpaceWeatherModuleProps {
  id: string;
  index: number;
  spectral: SpectralMetrics;
  alpha: AlphaMetrics;
  /** Live RMSSD (ms) for the Geo-HRV journal; optional. */
  rmssd?: number;
  /** Live RR intervals (ms) used for empty-buffer resets and signal freshness; optional. */
  rrIntervals?: number[];
  /** Epoch ms timestamp of the latest detected heartbeat; optional. */
  lastBeatTime?: number;
  /** True when a real BLE/hardware sensor is connected; explicit false strictly blocks persistence. */
  isConnected?: boolean;
  /** When true (ODE simulator active), blocks journal auto-logging and manual saves to protect localStorage correlations. */
  isSimulating?: boolean;
  /** True when the RR sanitizer rejected the current epoch for excessive noise/contact loss. */
  epochRejected?: boolean;
  /** Fraction [0..1] of rejected/artifactual beats in the current epoch (>0.20 pauses HRV settle & logging). */
  artifactRate?: number;
  /** Linked central Breath Pacer state & controls (SpaceWeather never runs a duplicate internal pacer). */
  pacerState?: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  isPacerRunning?: boolean;
  onSetPacerRate?: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onStopPacer?: () => void;
  onOpenBreathPacer?: () => void;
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

const AUTO_LOG_PREF_KEY = 'heart_app_geo_hrv_autolog_v1';

const EMPTY_HRV_WINDOW: HrvWindowEvaluation = {
  prunedSamples: [],
  sampleCount: 0,
  spanMs: 0,
  warmupPct: 0,
  warmupRemainingSec: Math.ceil(HRV_SETTLE_MS / 1000),
  isSettled: false,
  settledAvg: null
};

const SCENARIO_OPTIONS: {
  id: SpaceWeatherScenario;
  intuitive: string;
  classical: string;
}[] = [
  { id: 'LIVE_NOAA', intuitive: 'Live', classical: 'Live NOAA' },
  { id: 'QUIET_MIN', intuitive: 'Pretend: calm', classical: 'Sim: Quiet' },
  { id: 'UNSETTLED', intuitive: 'Pretend: restless', classical: 'Sim: Unsettled' },
  { id: 'G2_STORM', intuitive: 'Pretend: storm', classical: 'Sim: G2 Storm' },
  { id: 'G4_SEVERE', intuitive: 'Pretend: big storm', classical: 'Sim: G4 Severe' }
];

const VIEW_OPTIONS: {
  id: ObservatoryView;
  intuitive: string;
  classical: string;
}[] = [
  { id: 'KP', intuitive: 'Past week + outlook', classical: 'Kp 7d + Forecast' },
  { id: 'WIND', intuitive: 'Solar wind (2 h)', classical: 'L1 Wind & Bz (2 h)' },
  { id: 'HRV', intuitive: 'You vs space weather', classical: 'Personal HRV vs Kp' }
];

const STATE_WORDS: Record<'INTUITIVE' | 'CLASSICAL', Record<GeomagneticState, string>> = {
  INTUITIVE: { QUIET: 'Calm', UNSETTLED: 'A bit restless', ACTIVE: 'Active', STORM: 'Storm' },
  CLASSICAL: { QUIET: 'Quiet', UNSETTLED: 'Unsettled', ACTIVE: 'Active', STORM: 'Storm' }
};

interface SpaceWeatherLensCopy {
  headerMetric: string;
  headerSimMetric: string;
  bedOn: string;
  bedOff: string;
  bedTitleOn: string;
  bedTitleOff: string;
  audioProfileLabel: string;
  briefingLabel: string;
  briefingTitle: string;
  pacerStart: (rate: number) => string;
  pacerStop: string;
  pacerStudio: string;
  refreshing: string;
  refresh: string;
  refreshTitle: string;
  kpCardLabel: string;
  windCardLabel: string;
  windUnit: string;
  bzCardLabel: string;
  deltaCardLabel: string;
  imfPrefix: string;
  kpLegend: string;
  journalTitle: (n: number) => string;
  autoLogLabel: string;
  saveBtnLabel: string;
  entriesLabel: string;
  exportCsvLabel: string;
  clearAllLabel: string;
  confirmClearLabel: (n: number) => string;
  emptyJournal: string;
  notePlaceholder: string;
  simWeatherBanner: string;
  simHeartBanner: string;
  offlineSensorBanner: string;
  sqiBanner: (pct: number) => string;
  staleBanner: string;
  loadingBanner: string;
  mutedAudioNotice: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', SpaceWeatherLensCopy> = {
  INTUITIVE: {
    headerMetric: 'Activity',
    headerSimMetric: 'Pretend activity',
    bedOn: 'Earth hum on',
    bedOff: 'Earth hum (off)',
    bedTitleOn: 'Turn the soft Earth hum off',
    bedTitleOff: 'Play a soft 7.83 Hz reference hum (best with headphones)',
    audioProfileLabel: 'Earth Hum Reference (7.83 Hz)',
    briefingLabel: 'Read it to me',
    briefingTitle: 'Hear a short plain-language space weather summary',
    pacerStart: rate => `Slow breath (${rate.toFixed(1)}/m)`,
    pacerStop: 'Stop pacer',
    pacerStudio: 'Breath Guide',
    refreshing: 'Getting...',
    refresh: 'Update',
    refreshTitle: 'Get the newest data now (also updates every 5 minutes)',
    kpCardLabel: 'Magnetic activity',
    windCardLabel: 'Solar wind',
    windUnit: 'km/s',
    bzCardLabel: 'Solar field direction',
    deltaCardLabel: 'Your storm vs calm shift',
    imfPrefix: "Sun's field",
    kpLegend: 'Solid bars = measured · faded = best guess · outlined = outlook · 5+ = magnetic storm',
    journalTitle: n => `Your space weather diary · ${n} saved`,
    autoLogLabel: 'Auto-save',
    saveBtnLabel: 'Save reading',
    entriesLabel: 'Saved readings',
    exportCsvLabel: 'Save as spreadsheet',
    clearAllLabel: 'Delete all...',
    confirmClearLabel: n => `Yes, delete all ${n}`,
    emptyJournal: 'Nothing saved yet.',
    notePlaceholder: 'add a note',
    simWeatherBanner:
      'Pretend space weather. This is not what space is doing right now, and nothing gets saved to your diary.',
    simHeartBanner:
      'Demo mode active. Your diary and personal calm baseline stay protected while demo heartbeats are running.',
    offlineSensorBanner:
      'Heart strap not connected. Space weather is live, and diary saving turns on once a real heart sensor connects.',
    sqiBanner: pct =>
      `Heart signal is noisy right now (${pct}% glitches). Hold still or moisten the strap — diary averaging is paused until clean beats return.`,
    staleBanner:
      'No new heartbeats received recently. Diary averaging is paused until the live stream resumes.',
    loadingBanner: 'Getting the latest space weather...',
    mutedAudioNotice: 'Global app audio is muted. Unmute master audio to hear the Earth hum or spoken summary.'
  },
  CLASSICAL: {
    headerMetric: 'Kp',
    headerSimMetric: 'Sim Kp',
    bedOn: '7.83 Hz Bed On',
    bedOff: '7.83 Hz Bed (Off)',
    bedTitleOn: 'Stop constant 7.83 Hz Schumann binaural reference bed',
    bedTitleOff: 'Start opt-in 7.83 Hz Schumann binaural reference bed (headphones)',
    audioProfileLabel: 'Schumann 7.83 Hz Reference Bed',
    briefingLabel: 'Spoken Briefing',
    briefingTitle: 'Speak a concise NOAA SWPC geomagnetic telemetry summary',
    pacerStart: rate => `Pace ${rate.toFixed(1)} BPM`,
    pacerStop: 'Stop Pacer',
    pacerStudio: 'Breath Studio',
    refreshing: 'Fetching...',
    refresh: 'Refresh',
    refreshTitle: 'Fetch fresh NOAA SWPC feeds now (auto-refreshes every 5 minutes)',
    kpCardLabel: 'Planetary Kp',
    windCardLabel: 'Solar Wind (L1)',
    windUnit: 'km/s',
    bzCardLabel: 'IMF Bz / Bt',
    deltaCardLabel: 'Personal Kp-Band HRV Delta',
    imfPrefix: 'IMF',
    kpLegend: 'Solid = observed · faded = 1m/est · outlined = NOAA 3d forecast · G1-G5 = storm scale',
    journalTitle: n => `Geo-HRV Empirical Journal · ${n} entries`,
    autoLogLabel: 'Auto-log',
    saveBtnLabel: 'Log Reading',
    entriesLabel: 'Entries',
    exportCsvLabel: 'Export CSV',
    clearAllLabel: 'Clear all...',
    confirmClearLabel: n => `Confirm: delete ${n} entries`,
    emptyJournal: 'No real-hardware entries logged yet.',
    notePlaceholder: 'context note',
    simWeatherBanner:
      'Simulated NOAA scenario active. Synthetic geomagnetic conditions are never logged to your personal Geo-HRV journal.',
    simHeartBanner:
      'Heart simulator active. Geo-HRV sampling and localStorage journal writes are strictly blocked to protect empirical baselines.',
    offlineSensorBanner:
      'Hardware sensor disconnected. Live NOAA telemetry remains active; connect a Polar H10 or BLE strap to log verified Geo-HRV entries.',
    sqiBanner: pct =>
      `SQI gate active (${pct}% beat artifacts or rejected epoch). Rolling 2-min HRV settle and journal logging are paused until clean NN returns.`,
    staleBanner:
      'Heartbeat feed stalled (>10 s since last beat). Rolling 2-min settle paused until live RR intervals resume.',
    loadingBanner: 'Fetching live NOAA SWPC feeds...',
    mutedAudioNotice: 'Master audio is muted. Unmute global app audio to enable the 7.83 Hz reference bed or spoken briefing.'
  }
};

const fmtAge = (t: number | null, now: number): string => {
  if (t === null) return 'n/a';
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return 'just now';
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

function coachingFor(lens: 'INTUITIVE' | 'CLASSICAL', s: SpaceWeatherSnapshot, recRateBpm: number): string {
  if (s.kpIndex === null) {
    return lens === 'INTUITIVE'
      ? 'Cannot reach NOAA right now. Try again later, or explore a pretend scenario.'
      : 'No current NOAA Kp available; geomagnetic context unknown.';
  }
  const high = s.kpIndex >= 4;
  const south = s.imfBzNt !== null && s.imfBzNt < -4;
  if (lens === 'INTUITIVE') {
    if (high) {
      return `Earth's magnetic field is stirred up right now. Slow breathing near ${recRateBpm.toFixed(1)} per minute with a longer out-breath is a good fit today.`;
    }
    if (south) {
      return 'The solar wind is starting to couple with Earth. Activity may rise over the next few hours.';
    }
    return "Earth's magnetic field is calm today — a clean window to record your normal baseline.";
  }
  const bz = s.imfBzNt !== null ? `Bz ${s.imfBzNt.toFixed(1)} nT` : 'Bz n/a';
  const v = s.solarWindSpeedKmS !== null ? `${s.solarWindSpeedKmS} km/s` : 'wind n/a';
  return `Kp ${s.kpIndex.toFixed(1)} (G${s.gScale ?? 0}), ${bz}, ${v}. ${
    high
      ? `Elevated geomagnetic load; published HRV shifts are small and individual, so compare against your quiet-day baseline and pace near ${recRateBpm.toFixed(1)} BPM if desired.`
      : 'Quiet geomagnetic conditions; ideal for logging your resting quiet-day HRV baseline.'
  }`;
}

export const SpaceWeatherModule: React.FC<SpaceWeatherModuleProps> = ({
  id,
  index,
  spectral,
  alpha,
  rmssd,
  rrIntervals,
  lastBeatTime,
  isConnected,
  isSimulating = false,
  epochRejected = false,
  artifactRate = 0,
  pacerState,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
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
  theme,
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  const isIntuitive = globalLens === 'INTUITIVE';
  const lens: 'INTUITIVE' | 'CLASSICAL' = isIntuitive ? 'INTUITIVE' : 'CLASSICAL';
  const copy = LENS_COPY[lens];

  const dockedBreath = useDockedBreathSnapshot();
  const [savedRfBpm, setSavedRfBpm] = useState<number | null>(
    () => getPersonalResonanceProfile()?.rateBpm ?? null
  );

  const [scenario, setScenario] = useState<SpaceWeatherScenario>('LIVE_NOAA');
  const [snapshot, setSnapshot] = useState<SpaceWeatherSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [schumannBedOn, setSchumannBedOn] = useState<boolean>(() => spaceWeatherAudio.isActive());
  const [masterMuted, setMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [masterVolume, setMasterVolume] = useState<number>(
    () => sensoryCueEngine.getConfig().masterVolume
  );
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [view, setView] = useState<ObservatoryView>('KP');
  const [journal, setJournal] = useState<GeoHrvEntry[]>(() => loadGeoHrvJournal());
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [autoLog, setAutoLog] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_LOG_PREF_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const [now, setNow] = useState(() => Date.now());
  const [feedStaleFlag, setFeedStaleFlag] = useState(false);
  const [hrvWindow, setHrvWindow] = useState<HrvWindowEvaluation>(EMPTY_HRV_WINDOW);

  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);
  const audioNoticeTimerRef = useRef<number | null>(null);
  const spokeRef = useRef(false);
  const samplesRef = useRef<HrvSettleSample[]>([]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (audioNoticeTimerRef.current !== null) {
        window.clearTimeout(audioNoticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => subscribeGeoHrvJournal(setJournal), []);

  useEffect(() => {
    return subscribePersonalResonanceProfile(profile => {
      setSavedRfBpm(profile?.rateBpm ?? null);
    });
  }, []);

  // Sync audio state with SpaceWeatherAudioEngine, AudioArbiter mute, and SensoryCueEngine masterVolume
  useEffect(() => spaceWeatherAudio.subscribe(setSchumannBedOn), []);
  useEffect(() => audioArbiter.subscribeMute(setMasterMuted), []);
  useEffect(() => {
    return sensoryCueEngine.subscribe(cfg => {
      const vol = Number.isFinite(cfg.masterVolume) ? Math.max(0, Math.min(1, cfg.masterVolume)) : 0.65;
      setMasterVolume(vol);
    });
  }, []);

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current !== null) {
      window.clearTimeout(audioNoticeTimerRef.current);
    }
    audioNoticeTimerRef.current = window.setTimeout(() => {
      audioNoticeTimerRef.current = null;
      setAudioNotice(null);
    }, 4500);
  }, []);

  // Stop & suspend audio immediately when hidden, powered off, or unmounted
  useEffect(() => {
    if (isHidden || !isPowered) {
      spaceWeatherAudio.stop();
      if (spokeRef.current) {
        sensoryCueEngine.cancelSpeech();
        spokeRef.current = false;
      }
    }
    return () => {
      spaceWeatherAudio.stop();
      if (spokeRef.current) {
        sensoryCueEngine.cancelSpeech();
        spokeRef.current = false;
      }
    };
  }, [isHidden, isPowered]);

  // Slow clock for relative timestamps (paused whenever hidden or powered off)
  useEffect(() => {
    if (isHidden || !isPowered) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, [isHidden, isPowered]);

  const loadLive = useCallback(async (force = false) => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    const data = await fetchLiveSpaceWeather(force);
    if (!mountedRef.current || seq !== fetchSeqRef.current) return;
    setSnapshot(data);
    setNow(Date.now());
    setLoading(false);
  }, []);

  const snapshotRef = useRef<SpaceWeatherSnapshot | null>(snapshot);
  snapshotRef.current = snapshot;

  // Fetch NOAA live data or synthesize preset when active (paused while hidden or powered off)
  useEffect(() => {
    if (!isPowered || isHidden) return;
    if (scenario === 'LIVE_NOAA') {
      const current = snapshotRef.current;
      const needsFetch =
        !current ||
        current.source === 'SIMULATED' ||
        Date.now() - current.fetchedAt >= SPACE_WEATHER_CACHE_TTL_MS;
      if (needsFetch) {
        if (current?.source === 'SIMULATED') setSnapshot(null);
        loadLive(false);
      }
    } else {
      fetchSeqRef.current++;
      setLoading(false);
      setSnapshot(getSimulatedSpaceWeather(scenario));
    }
  }, [scenario, isPowered, isHidden, loadLive]);

  // Auto-refresh every 5 minutes while powered, visible, live, and tab active
  useEffect(() => {
    if (!isPowered || isHidden || scenario !== 'LIVE_NOAA') return;
    const tick = () => {
      if (document.visibilityState === 'visible') loadLive(false);
    };
    const t = window.setInterval(tick, SPACE_WEATHER_CACHE_TTL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [isPowered, isHidden, scenario, loadLive]);

  // ---------------------------------------------------------------- Audio controls
  const stopBed = useCallback(() => {
    spaceWeatherAudio.stop();
  }, []);

  const toggleBed = useCallback(() => {
    if (spaceWeatherAudio.isActive()) {
      spaceWeatherAudio.stop();
      return;
    }
    const started = spaceWeatherAudio.start();
    if (!started) {
      flashAudioNotice(copy.mutedAudioNotice);
    }
  }, [copy.mutedAudioNotice, flashAudioNotice]);

  const speakBriefing = useCallback(() => {
    if (audioArbiter.isMuted()) {
      flashAudioNotice(copy.mutedAudioNotice);
      return;
    }
    spokeRef.current = true;
    if (!snapshot || snapshot.kpIndex === null) {
      sensoryCueEngine.speak('Space weather data is not available right now.', {
        interrupt: true,
        force: true
      });
      return;
    }
    const s = snapshot;
    if (lens === 'INTUITIVE') {
      const plainParts = [
        s.source === 'SIMULATED' ? 'This is pretend data.' : '',
        `Earth's magnetic weather is ${STATE_WORDS.INTUITIVE[s.geomagneticState ?? 'QUIET'].toLowerCase()}, ${s.kpIndex.toFixed(0)} out of 9.`,
        s.solarWindSpeedKmS !== null
          ? `The solar wind is blowing at ${s.solarWindSpeedKmS} kilometers a second.`
          : '',
        s.imfBzNt !== null
          ? s.imfBzNt < 0
            ? "The Sun's field points south, so more energy is getting in."
            : "The Sun's field points north, so Earth is well shielded."
          : ''
      ];
      sensoryCueEngine.speak(plainParts.filter(Boolean).join(' '), {
        interrupt: true,
        force: true
      });
      return;
    }
    const parts = [
      s.source === 'SIMULATED' ? 'Simulated scenario.' : '',
      `Geomagnetic conditions ${STATE_WORDS[lens][s.geomagneticState ?? 'QUIET'].toLowerCase()}.`,
      `Planetary K index ${s.kpIndex.toFixed(1)}.`,
      s.solarWindSpeedKmS !== null
        ? `Solar wind ${s.solarWindSpeedKmS} kilometers per second.`
        : '',
      s.imfBzNt !== null
        ? `I M F B z ${s.imfBzNt.toFixed(1)} nanotesla${s.imfBzNt < 0 ? ', southward' : ', northward'}.`
        : ''
    ];
    sensoryCueEngine.speak(parts.filter(Boolean).join(' '), { interrupt: true, force: true });
  }, [copy.mutedAudioNotice, flashAudioNotice, lens, snapshot]);

  // ---------------------------------------------------------------- Live signal & HRV settle window
  const rrCount = rrIntervals !== undefined ? rrIntervals.length : null;
  const hasSpectralSignal =
    Number.isFinite(spectral.totalPower) &&
    spectral.totalPower > 0 &&
    Number.isFinite(spectral.coherenceScore) &&
    spectral.coherenceScore > 0;
  const hasSignal = hasSpectralSignal && (rrCount === null || rrCount > 0);
  const isFeedStale =
    typeof lastBeatTime === 'number' &&
    lastBeatTime > 0 &&
    (feedStaleFlag || now - lastBeatTime > SIGNAL_STALE_MS);

  // Clear stale flag immediately whenever a fresh beat timestamp arrives
  useEffect(() => {
    if (typeof lastBeatTime === 'number' && lastBeatTime > 0) {
      setFeedStaleFlag(Date.now() - lastBeatTime > SIGNAL_STALE_MS);
    } else {
      setFeedStaleFlag(false);
    }
  }, [lastBeatTime]);

  const guard = useMemo(
    () =>
      evaluateSpaceWeatherGuard({
        isSimulating,
        isConnected,
        epochRejected,
        artifactRate,
        isFeedStale,
        hasSignal,
        snapshotSource: snapshot?.source ?? null,
        kpIndex: snapshot?.kpIndex ?? null,
        isSettled: hrvWindow.isSettled,
        warmupPct: hrvWindow.warmupPct,
        warmupRemainingSec: hrvWindow.warmupRemainingSec
      }),
    [
      isSimulating,
      isConnected,
      epochRejected,
      artifactRate,
      isFeedStale,
      hasSignal,
      snapshot?.source,
      snapshot?.kpIndex,
      hrvWindow.isSettled,
      hrvWindow.warmupPct,
      hrvWindow.warmupRemainingSec
    ]
  );

  // Flush rolling HRV buffer immediately on source switch, empty RR buffer, disconnect, or demo mode
  const prevSourceKeyRef = useRef(`${isSimulating}|${isConnected ?? 'u'}`);
  useEffect(() => {
    const nextKey = `${isSimulating}|${isConnected ?? 'u'}`;
    if (
      nextKey !== prevSourceKeyRef.current ||
      isSimulating ||
      isConnected === false ||
      rrCount === 0 ||
      !hasSpectralSignal
    ) {
      prevSourceKeyRef.current = nextKey;
      samplesRef.current = [];
      setHrvWindow(EMPTY_HRV_WINDOW);
    }
  }, [isSimulating, isConnected, rrCount, hasSpectralSignal]);

  const liveRef = useRef({
    spectral,
    alpha,
    rmssd,
    rrCount,
    lastBeatTime,
    isSimulating,
    isConnected,
    epochRejected,
    artifactRate
  });
  liveRef.current = {
    spectral,
    alpha,
    rmssd,
    rrCount,
    lastBeatTime,
    isSimulating,
    isConnected,
    epochRejected,
    artifactRate
  };

  // 5-second HRV settle accumulator (strictly real hardware only, clean SQI, paused when hidden/off)
  useEffect(() => {
    if (!isPowered || isHidden || isSimulating || isConnected === false) {
      if (!isPowered || isSimulating || isConnected === false) {
        samplesRef.current = [];
        setHrvWindow(EMPTY_HRV_WINDOW);
      }
      return;
    }

    const sampleOnce = () => {
      const cur = liveRef.current;
      const nowMs = Date.now();
      const stale =
        typeof cur.lastBeatTime === 'number' &&
        cur.lastBeatTime > 0 &&
        nowMs - cur.lastBeatTime > SIGNAL_STALE_MS;
      const noisy =
        Boolean(cur.epochRejected) ||
        (Number.isFinite(cur.artifactRate) && cur.artifactRate > 0.2);
      const validSignal =
        !cur.isSimulating &&
        cur.isConnected !== false &&
        (cur.rrCount === null || cur.rrCount > 0) &&
        cur.spectral.totalPower > 0 &&
        cur.spectral.coherenceScore > 0;

      if (!validSignal || stale) {
        setFeedStaleFlag(stale);
        samplesRef.current = [];
        setHrvWindow(EMPTY_HRV_WINDOW);
        return;
      }
      setFeedStaleFlag(false);

      // On SQI artifact spike, pause accumulation without logging contaminated samples
      if (noisy) {
        const evalOnly = computeSettledHrvWindow(
          samplesRef.current,
          nowMs,
          HRV_SETTLE_MS,
          HRV_SAMPLE_MS
        );
        samplesRef.current = evalOnly.prunedSamples;
        setHrvWindow(evalOnly);
        return;
      }

      // Avoid duplicate sample burst when rapidly toggling minimize / Focus Theater
      const prevSample = samplesRef.current[samplesRef.current.length - 1];
      if (!prevSample || nowMs - prevSample.t >= HRV_SAMPLE_MS - 500) {
        samplesRef.current.push({
          t: nowMs,
          coherence: cur.spectral.coherenceScore,
          rmssd:
            typeof cur.rmssd === 'number' && Number.isFinite(cur.rmssd) && cur.rmssd > 0
              ? cur.rmssd
              : null,
          vlfPct: Math.round(
            Math.max(0, Math.min(1, cur.spectral.vlfPower / cur.spectral.totalPower)) * 100
          ),
          schumann: cur.alpha.schumannScore
        });
      }

      const nextEval = computeSettledHrvWindow(
        samplesRef.current,
        nowMs,
        HRV_SETTLE_MS,
        HRV_SAMPLE_MS
      );
      samplesRef.current = nextEval.prunedSamples;
      setHrvWindow(nextEval);
    };

    sampleOnce();
    const t = window.setInterval(sampleOnce, HRV_SAMPLE_MS);
    return () => window.clearInterval(t);
  }, [isPowered, isHidden, isSimulating, isConnected]);

  const settledAvg = hrvWindow.settledAvg;

  const logEntry = useCallback(
    (auto: boolean) => {
      if (!guard.canLogJournal || !snapshot || snapshot.kpIndex === null || !settledAvg) return;
      if (snapshot.source !== 'NOAA_LIVE' && snapshot.source !== 'CACHED') return;
      appendGeoHrvEntry({
        t: Date.now(),
        kp: snapshot.kpIndex,
        gScale: snapshot.gScale ?? 0,
        bz: snapshot.imfBzNt,
        windSpeed: snapshot.solarWindSpeedKmS,
        coherence: settledAvg.coherence,
        rmssd: settledAvg.rmssd,
        vlfPct: settledAvg.vlfPct,
        schumann: settledAvg.schumann,
        source: snapshot.source,
        auto
      });
    },
    [guard.canLogJournal, snapshot, settledAvg]
  );

  // Hands-free auto-log: strictly real hardware + clean SQI + live/cached NOAA + 2-min settled, max once / 3 h
  useEffect(() => {
    if (!autoLog || !guard.canLogJournal || isHidden || !isPowered) return;
    const last = journal.length ? journal[journal.length - 1].t : 0;
    if (Date.now() - last >= AUTO_LOG_GAP_MS) {
      logEntry(true);
    }
  }, [autoLog, guard.canLogJournal, isHidden, isPowered, journal, logEntry]);

  const toggleAutoLog = () => {
    setAutoLog(v => {
      const next = !v;
      // Only persist preference to localStorage outside demo/disconnected guard
      if (!isSimulating && isConnected !== false) {
        try {
          localStorage.setItem(AUTO_LOG_PREF_KEY, next ? 'on' : 'off');
        } catch {
          // ignore storage errors
        }
      }
      return next;
    });
  };

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 6000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  const exportCsv = () => {
    const blob = new Blob([geoHrvJournalToCsv(journal)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `geo-hrv-journal-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // ---------------------------------------------------------------- Unified Breath Pacer Linkage
  const breathGuidance = useMemo(
    () =>
      computeRecommendedBreathGuidance(
        snapshot?.kpIndex ?? null,
        snapshot?.imfBzNt ?? null,
        savedRfBpm
      ),
    [snapshot?.kpIndex, snapshot?.imfBzNt, savedRfBpm]
  );

  const unifiedPacerRunning = Boolean(isPacerRunning || dockedBreath?.isRunning);
  const canControlPacer = Boolean(
    onSetPacerRate ||
      onStopPacer ||
      dockedBreath?.onSetRateBpm ||
      dockedBreath?.onToggleRun ||
      onOpenBreathPacer
  );

  const handleToggleUnifiedPacer = useCallback(() => {
    if (unifiedPacerRunning) {
      if (onStopPacer) onStopPacer();
      else dockedBreath?.onToggleRun?.();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(breathGuidance.rateBpm, true, breathGuidance.inhaleFrac);
    } else if (dockedBreath?.onSetRateBpm) {
      dockedBreath.onSetRateBpm(breathGuidance.rateBpm, true, breathGuidance.inhaleFrac);
    } else if (dockedBreath?.onToggleRun) {
      dockedBreath.onToggleRun();
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [
    unifiedPacerRunning,
    onStopPacer,
    onSetPacerRate,
    dockedBreath,
    breathGuidance.rateBpm,
    breathGuidance.inhaleFrac,
    onOpenBreathPacer
  ]);

  // ---------------------------------------------------------------- Derived telemetry & provenance
  const bandStats = useMemo(() => summarizeByKpBand(journal), [journal]);

  const observedGeoDelta = useMemo(
    () =>
      computeObservedGeoDelta(
        bandStats,
        spectral.vlfPower,
        spectral.totalPower,
        guard.canShowLiveHrv
      ),
    [bandStats, spectral.vlfPower, spectral.totalPower, guard.canShowLiveHrv]
  );

  const provenance = useMemo(
    () =>
      computeSpaceWeatherProvenance({
        source: snapshot?.source ?? null,
        kpIndex: snapshot?.kpIndex ?? null,
        solarWindSpeedKmS: snapshot?.solarWindSpeedKmS ?? null,
        imfBzNt: snapshot?.imfBzNt ?? null,
        isHardwareLive: guard.isHardwareLive,
        signalNoisy: guard.signalNoisy
      }),
    [
      snapshot?.source,
      snapshot?.kpIndex,
      snapshot?.solarWindSpeedKmS,
      snapshot?.imfBzNt,
      guard.isHardwareLive,
      guard.signalNoisy
    ]
  );

  const s = snapshot;
  const isSimWeather = s?.source === 'SIMULATED';
  const kp = s?.kpIndex ?? null;
  const accent = kp !== null ? kpColorFor(kp, isDarkMode) : isDarkMode ? '#94a3b8' : '#64748b';
  const stateLabel = s?.geomagneticState
    ? STATE_WORDS[lens][s.geomagneticState]
    : loading
      ? isIntuitive
        ? 'Checking'
        : 'Loading'
      : 'No data';

  const bzDir =
    s?.imfBzNt == null
      ? 'n/a'
      : s.imfBzNt < -4
        ? isIntuitive
          ? 'Pointing south, lets energy in'
          : 'Strongly southward'
        : s.imfBzNt < 0
          ? isIntuitive
            ? 'Pointing slightly south'
            : 'Mildly southward'
          : isIntuitive
            ? 'Pointing north, shields us'
            : 'Northward';

  const sourceLabel = !s
    ? isIntuitive
      ? 'Getting latest data'
      : 'Fetching NOAA'
    : s.source === 'NOAA_LIVE'
      ? isIntuitive
        ? 'Live data'
        : 'Live NOAA'
      : s.source === 'CACHED'
        ? isIntuitive
          ? `Saved ${fmtAge(s.fetchedAt, now)}`
          : `Cached NOAA · ${fmtAge(s.fetchedAt, now)}`
        : s.source === 'SIMULATED'
          ? isIntuitive
            ? 'Pretend scenario'
            : 'Simulated preset'
          : isIntuitive
            ? 'Data unavailable'
            : 'NOAA unavailable';

  const liveHrvMarker = useMemo(() => {
    if (!guard.canShowLiveHrv || !guard.isNoaaLoggable || kp === null) return null;
    const coh = settledAvg ? settledAvg.coherence : spectral.coherenceScore;
    if (!Number.isFinite(coh) || coh <= 0) return null;
    return { kp, coherence: Math.round(coh) };
  }, [guard.canShowLiveHrv, guard.isNoaaLoggable, kp, settledAvg, spectral.coherenceScore]);

  const artifactPct = Math.round(Math.max(0, Math.min(1, artifactRate)) * 100);

  // Dark + Light high-contrast styling helpers
  const panelCls = `p-3.5 rounded-xl border min-w-0 ${
    isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50/95 border-slate-200'
  }`;
  const btnIdle = isDarkMode
    ? 'border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white hover:border-slate-700'
    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300';
  const btnActive = isDarkMode
    ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/45'
    : 'bg-cyan-50 text-cyan-800 border-cyan-400';
  const amberBanner = isDarkMode
    ? 'text-amber-200 bg-amber-950/30 border-amber-500/35'
    : 'text-amber-900 bg-amber-50 border-amber-300';
  const roseBanner = isDarkMode
    ? 'text-rose-200 bg-rose-950/30 border-rose-500/40'
    : 'text-rose-900 bg-rose-50 border-rose-300';
  const mutedBanner = isDarkMode
    ? 'text-slate-300 bg-slate-900/50 border-slate-800'
    : 'text-slate-700 bg-slate-100/80 border-slate-200';
  const subTextCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  const scenarioOptionsForLens = useMemo(
    () =>
      SCENARIO_OPTIONS.map(opt => ({
        value: opt.id,
        label: isIntuitive ? opt.intuitive : opt.classical
      })),
    [isIntuitive]
  );

  const viewOptionsForLens = useMemo(
    () =>
      VIEW_OPTIONS.map(opt => ({
        value: opt.id,
        label: isIntuitive ? opt.intuitive : opt.classical
      })),
    [isIntuitive]
  );

  const activePacerSummary = useMemo(() => {
    if (!unifiedPacerRunning) return null;
    const phaseText = dockedBreath?.phaseLabel || pacerState?.phase || 'Active';
    const rate = dockedBreath?.rateBpm;
    return rate ? `${phaseText} · ${rate.toFixed(1)}/m` : phaseText;
  }, [unifiedPacerRunning, dockedBreath?.phaseLabel, dockedBreath?.rateBpm, pacerState?.phase]);

  const logDisabledReason = useMemo(() => {
    switch (guard.reason) {
      case 'SIMULATION_ACTIVE':
        return isIntuitive
          ? 'Demo heartbeats are never saved'
          : 'Simulator active — synthetic HRV is never logged';
      case 'SENSOR_OFFLINE':
        return isIntuitive
          ? 'Connect your heart strap to save readings'
          : 'Connect Polar H10 / BLE sensor to log verified readings';
      case 'SQI_REJECTED':
        return isIntuitive
          ? 'Paused while heart signal is noisy'
          : 'SQI gate active — waiting for clean NN intervals';
      case 'FEED_STALE':
        return isIntuitive
          ? 'Waiting for fresh heartbeats'
          : 'Heartbeat stream stalled — waiting for live RR intervals';
      case 'SIMULATED_WEATHER':
        return isIntuitive
          ? 'Pretend space weather is never saved'
          : 'Simulated space-weather presets are never logged';
      case 'NO_NOAA_DATA':
        return isIntuitive
          ? 'Needs live or saved space weather data'
          : 'Needs live or cached NOAA Kp telemetry';
      case 'NO_SIGNAL':
        return isIntuitive
          ? 'Waiting for a steady heart signal'
          : 'Waiting for valid HRV spectral signal';
      case 'WARMING_UP':
        return isIntuitive
          ? `Warming up (${guard.warmupRemainingSec}s left before saving)`
          : `Settling 2-min HRV window (${guard.warmupRemainingSec}s remaining)`;
      case 'READY':
      default:
        return isIntuitive
          ? "Save your 2-minute average with today's space weather"
          : 'Log 2-minute real-hardware HRV average with current NOAA conditions';
    }
  }, [guard.reason, guard.warmupRemainingSec, isIntuitive]);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Space Weather & You',
        empirical: 'Live Space-Weather & Geomagnetic Coupler'
      }}
      subtitle={
        isIntuitive
          ? `Earth's magnetic weather: ${stateLabel} · ${sourceLabel}`
          : `NOAA SWPC · ${kp !== null ? `Kp ${kp.toFixed(1)} (${stateLabel})` : stateLabel} · ${sourceLabel}`
      }
      icon={<Globe className="w-4 h-4 text-cyan-400" />}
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
      headerContent={
        <HeaderStatusReadout
          label={isSimWeather ? copy.headerSimMetric : copy.headerMetric}
          value={kp !== null ? kp.toFixed(1) : '--'}
          accentColor={accent}
        />
      }
      audioOverride={{
        active: schumannBedOn,
        onToggle: toggleBed,
        onStop: stopBed,
        onPreempt: stopBed,
        profileLabel: copy.audioProfileLabel,
        tuningSummary: '128 / 135.83 Hz · 7.83 Hz beat'
      }}
      coachingPrefix={stateLabel.toUpperCase()}
      coachingAccentColor={accent}
      coachingCue={
        s
          ? coachingFor(lens, s, breathGuidance.rateBpm)
          : copy.loadingBanner
      }
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Layer 2 Unified Action Strip: Opt-In Audio, Spoken Briefing & Single Unified Breath Pacer */}
        <ModuleActionStrip
          left={
            <>
              <ActionToggleButton
                active={schumannBedOn}
                onClick={toggleBed}
                icon={schumannBedOn ? <VolumeX size={12} /> : <Headphones size={12} />}
                label={schumannBedOn ? copy.bedOn : copy.bedOff}
                accent="amber"
                isDarkMode={isDarkMode}
                title={schumannBedOn ? copy.bedTitleOn : copy.bedTitleOff}
              />
              <ActionToggleButton
                active={false}
                onClick={speakBriefing}
                icon={<Volume2 size={12} />}
                label={copy.briefingLabel}
                accent="cyan"
                isDarkMode={isDarkMode}
                title={copy.briefingTitle}
              />
              {schumannBedOn && (
                <ActionRangeControl
                  label={isIntuitive ? 'Volume' : 'Vol'}
                  value={masterVolume}
                  min={0}
                  max={1}
                  step={0.05}
                  valueLabel={`${Math.round(masterVolume * 100)}%`}
                  onChange={v => sensoryCueEngine.updateConfig({ masterVolume: v })}
                  accent="amber"
                  isDarkMode={isDarkMode}
                />
              )}
            </>
          }
          right={
            canControlPacer ? (
              <>
                <ActionToggleButton
                  active={unifiedPacerRunning}
                  onClick={handleToggleUnifiedPacer}
                  icon={unifiedPacerRunning ? <Square size={10} fill="currentColor" /> : <Wind size={12} />}
                  label={
                    unifiedPacerRunning
                      ? activePacerSummary
                        ? `${copy.pacerStop} (${activePacerSummary})`
                        : copy.pacerStop
                      : copy.pacerStart(breathGuidance.rateBpm)
                  }
                  accent={unifiedPacerRunning ? 'rose' : 'emerald'}
                  isDarkMode={isDarkMode}
                  title={
                    unifiedPacerRunning
                      ? 'Stop the unified central Breath Pacer'
                      : `Start the unified central Breath Pacer at ${breathGuidance.rateBpm.toFixed(1)} breaths/min (${Math.round(breathGuidance.inhaleFrac * 100)}/${Math.round(breathGuidance.exhaleFrac * 100)} inhale/exhale)`
                  }
                />
                {onOpenBreathPacer && (
                  <button
                    type="button"
                    onClick={onOpenBreathPacer}
                    className={`h-8 sm:h-7 px-2 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${btnIdle}`}
                    title="Jump to the Breath Pacer Studio"
                  >
                    {copy.pacerStudio}
                  </button>
                )}
              </>
            ) : undefined
          }
        />

        {/* Master mute / audio feedback notice */}
        {(audioNotice || (masterMuted && schumannBedOn)) && (
          <div
            role="status"
            className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border break-words ${amberBanner}`}
          >
            {audioNotice ?? copy.mutedAudioNotice}
          </div>
        )}

        {/* Source selector & NOAA refresh */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="Space weather data source"
              options={scenarioOptionsForLens}
              value={scenario}
              onChange={setScenario}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          }
          right={
            scenario === 'LIVE_NOAA' ? (
              <button
                type="button"
                disabled={loading}
                onClick={() => loadLive(true)}
                className={`h-8 sm:h-7 inline-flex items-center gap-1.5 px-2.5 rounded-lg border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${btnIdle} disabled:opacity-50`}
                title={copy.refreshTitle}
              >
                <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
                <span>{loading ? copy.refreshing : copy.refresh}</span>
              </button>
            ) : undefined
          }
        />

        {/* Explicit Protection & Data Status Banners */}
        {isSimulating && (
          <div
            role="status"
            className={`flex flex-wrap items-start gap-2 text-[11px] leading-snug rounded-lg px-3 py-2 border break-words ${amberBanner}`}
          >
            <ShieldAlert size={14} className="shrink-0 mt-0.5" />
            <span className="min-w-0 flex-1">{copy.simHeartBanner}</span>
          </div>
        )}

        {!isSimulating && isConnected === false && (
          <div
            role="status"
            className={`flex flex-wrap items-start gap-2 text-[11px] leading-snug rounded-lg px-3 py-2 border break-words ${mutedBanner}`}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5 opacity-80" />
            <span className="min-w-0 flex-1">{copy.offlineSensorBanner}</span>
          </div>
        )}

        {!isSimulating && isConnected !== false && guard.signalNoisy && (
          <div
            role="status"
            className={`flex flex-wrap items-start gap-2 text-[11px] leading-snug rounded-lg px-3 py-2 border break-words ${roseBanner}`}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span className="min-w-0 flex-1">{copy.sqiBanner(artifactPct)}</span>
          </div>
        )}

        {!isSimulating && isConnected !== false && !guard.signalNoisy && isFeedStale && (
          <div
            role="status"
            className={`flex flex-wrap items-start gap-2 text-[11px] leading-snug rounded-lg px-3 py-2 border break-words ${amberBanner}`}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span className="min-w-0 flex-1">{copy.staleBanner}</span>
          </div>
        )}

        {isSimWeather && (
          <div
            role="status"
            className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border break-words ${amberBanner}`}
          >
            {copy.simWeatherBanner}
          </div>
        )}

        {!s && (
          <div className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border ${mutedBanner}`}>
            {copy.loadingBanner}
          </div>
        )}

        {s && s.source === 'CACHED' && s.errorNote && (
          <div className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border break-words ${amberBanner}`}>
            {isIntuitive
              ? `No connection. Showing the last data saved ${fmtAge(s.fetchedAt, now)}.`
              : `Offline. Showing cached NOAA telemetry from ${fmtAge(s.fetchedAt, now)}.`}
          </div>
        )}

        {s && s.source === 'UNAVAILABLE' && (
          <div className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border break-words ${roseBanner}`}>
            {s.errorNote}{' '}
            {isIntuitive
              ? 'Pick a pretend option above to explore the chart.'
              : 'Select a Sim scenario above to inspect the instrument.'}
          </div>
        )}

        {s && s.source === 'NOAA_LIVE' && s.errorNote && (
          <div className={`text-[11px] font-mono rounded-lg px-3 py-1 break-words ${subTextCls}`}>
            {s.errorNote}
          </div>
        )}

        {/* Observatory 60 fps Viewport */}
        <div className={panelCls}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2 min-w-0">
            <ActionSegmentedControl
              ariaLabel="Observatory chart view"
              options={viewOptionsForLens}
              value={view}
              onChange={setView}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
            <span className={`text-[10px] font-mono break-words ${subTextCls}`}>
              {copy.imfPrefix}: {bzDir}
            </span>
          </div>

          <SpaceWeatherObservatory
            view={view}
            kpHistory={s?.kpHistory ?? []}
            windTrend={s?.windTrend ?? []}
            journal={journal}
            isDarkMode={isDarkMode}
            isMinimized={isHidden}
            isPowered={isPowered}
            simulated={!!isSimWeather}
            plain={isIntuitive}
            lens={lens}
            liveHrvPoint={liveHrvMarker}
          />

          {view === 'KP' && (
            <div className={`mt-1.5 text-[10px] font-mono leading-snug break-words ${subTextCls}`}>
              {copy.kpLegend}
            </div>
          )}

          {view === 'WIND' && (
            <div className={`mt-1.5 text-[10px] font-mono leading-snug break-words ${subTextCls}`}>
              {isIntuitive
                ? 'Smooth curve shows real spacecraft measurements · blank breaks mean the spacecraft had a gap (never filled in)'
                : 'Monotone spline across valid 1-min L1 samples · telemetry gaps remain unbridged · hover to inspect values'}
            </div>
          )}

          {view === 'HRV' && (
            <div className={`mt-1.5 text-[10px] font-mono leading-snug break-words ${subTextCls}`}>
              {bandStats
                .map(b =>
                  b.comparable && b.coherenceMean !== null
                    ? isIntuitive
                      ? `${b.label} days: calm ${Math.round(b.coherenceMean)}% (+/-${Math.round(b.coherenceSd ?? 0)}%, n=${b.n})`
                      : `${b.label}: ${Math.round(b.coherenceMean)} +/- ${Math.round(b.coherenceSd ?? 0)}% coh${
                          b.rmssdMean !== null
                            ? ` · ${Math.round(b.rmssdMean)}${b.rmssdSd !== null ? ` +/- ${Math.round(b.rmssdSd)}` : ''} ms`
                            : ''
                        } (n=${b.n})`
                    : `${b.label}: n=${b.n}/3`
                )
                .join('  ·  ')}
            </div>
          )}
        </div>

        {/* Telemetry Readouts (Explicit Provenance & Tri-Lens Parity) */}
        <div className="grid grid-cols-1 min-[440px]:grid-cols-2 lg:grid-cols-4 gap-2.5 min-w-0">
          <MetricReadout
            label={copy.kpCardLabel}
            value={kp !== null ? kp.toFixed(1) : '--'}
            sublabel={
              kp === null
                ? loading
                  ? isIntuitive
                    ? 'Checking NOAA...'
                    : 'Fetching...'
                  : 'n/a'
                : isIntuitive
                  ? `${stateLabel} · ${fmtAge(s?.kpAt ?? null, now)}`
                  : `G${s?.gScale ?? 0} · ${s?.kpIsEstimate ? '1m est.' : '3h obs.'} · ${fmtAge(s?.kpAt ?? null, now)}`
            }
            tooltip={
              isIntuitive
                ? "A 0 to 9 score for how stirred up Earth's magnetic field is. 5 or more is a storm."
                : 'Planetary K-index (0-9). Kp >= 5 marks a NOAA G1-G5 geomagnetic storm.'
            }
            provenance={provenance.kp}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.windCardLabel}
            value={s?.solarWindSpeedKmS ?? '--'}
            unit={s?.solarWindSpeedKmS != null ? copy.windUnit : undefined}
            sublabel={
              s?.solarWindSpeedKmS == null
                ? 'n/a'
                : isIntuitive
                  ? `updated ${fmtAge(s.windAt, now)}`
                  : `${s.solarWindDensity !== null ? `${s.solarWindDensity} p/cm3 · ` : ''}${fmtAge(s.windAt, now)}`
            }
            tooltip={
              isIntuitive
                ? 'How fast the stream of solar particles is moving, measured by a spacecraft upstream of Earth.'
                : 'Bulk proton speed of the solar wind at L1 (active DSCOVR or ACE spacecraft).'
            }
            provenance={provenance.wind}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.bzCardLabel}
            value={
              s?.imfBzNt != null
                ? `${s.imfBzNt > 0 ? '+' : ''}${s.imfBzNt.toFixed(1)}`
                : '--'
            }
            unit={s?.imfBzNt != null && !isIntuitive ? 'nT' : undefined}
            sublabel={
              s?.imfBzNt == null
                ? 'n/a'
                : isIntuitive
                  ? `${bzDir} · ${fmtAge(s.magAt, now)}`
                  : `Bt ${s.imfBtNt?.toFixed(1) ?? 'n/a'} · ${fmtAge(s.magAt, now)}${s.spacecraft ? ` · ${s.spacecraft}` : ''}`
            }
            tooltip={
              isIntuitive
                ? "When the Sun's magnetic field points south (negative), more solar energy enters Earth's field."
                : "Negative (southward) GSM IMF Bz drives dayside magnetic reconnection into Earth's magnetosphere."
            }
            provenance={provenance.bz}
            accentColor={
              s?.imfBzNt != null && s.imfBzNt < -4
                ? isDarkMode
                  ? '#f43f5e'
                  : '#e11d48'
                : isDarkMode
                  ? '#22d3ee'
                  : '#0891b2'
            }
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.deltaCardLabel}
            value={
              observedGeoDelta.ready && observedGeoDelta.cohDelta !== null
                ? `${observedGeoDelta.cohDelta >= 0 ? '+' : ''}${observedGeoDelta.cohDelta.toFixed(1)}`
                : '--'
            }
            unit={observedGeoDelta.ready ? (isIntuitive ? '% calm' : '% coh') : undefined}
            sublabel={
              observedGeoDelta.ready
                ? `${observedGeoDelta.bandLabel} (n=${observedGeoDelta.nCompare} vs ${observedGeoDelta.nQuiet})${
                    observedGeoDelta.rmssdDelta !== null
                      ? ` · dRMSSD ${observedGeoDelta.rmssdDelta >= 0 ? '+' : ''}${observedGeoDelta.rmssdDelta.toFixed(0)} ms`
                      : ''
                  }`
                : `Quiet ${observedGeoDelta.nQuiet}/3 · Active ${observedGeoDelta.nActive}/3 · Storm ${observedGeoDelta.nStorm}/3${
                    observedGeoDelta.vlfPct !== null
                      ? ` · VLF ${Math.round(observedGeoDelta.vlfPct * 100)}%`
                      : ''
                  }`
            }
            tooltip={
              isIntuitive
                ? 'Real difference between your saved calm scores on quiet days vs active or storm days (needs at least 3 saved readings in each).'
                : 'Empirical personal HRV delta between your logged Storm/Active and Quiet Kp bands (n >= 3 per band). Zero synthetic storm penalty.'
            }
            provenance={provenance.personalDelta}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Geo-HRV Personal Journal */}
        <div className={panelCls}>
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className={`flex items-center gap-2 text-[11px] font-mono min-w-0 break-words ${subTextCls}`}>
              <NotebookPen size={12} className="shrink-0" />
              <span>{copy.journalTitle(journal.length)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={toggleAutoLog}
                aria-pressed={autoLog}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  autoLog ? btnActive : btnIdle
                }`}
                title={
                  isIntuitive
                    ? 'Save automatically after 2 steady minutes on your real heart strap, at most every 3 hours (live data only)'
                    : 'Auto-log once per 3 hours after 2 steady minutes of clean real-hardware HRV (live/cached NOAA only)'
                }
              >
                {copy.autoLogLabel} {autoLog ? 'on' : 'off'}
              </button>
              <button
                type="button"
                disabled={!guard.canLogJournal}
                onClick={() => logEntry(false)}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${btnIdle} disabled:opacity-40 disabled:cursor-not-allowed`}
                title={logDisabledReason}
              >
                {copy.saveBtnLabel}
              </button>
              <button
                type="button"
                onClick={() => setLedgerOpen(o => !o)}
                aria-expanded={ledgerOpen}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] whitespace-nowrap shrink-0 transition-colors ${btnIdle}`}
              >
                <span>{copy.entriesLabel}</span>
                <ChevronDown size={11} className={`transition-transform ${ledgerOpen ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>

          {/* Explicit Warmup / Readiness Status Row */}
          <div className={`mt-2 text-[10px] font-mono leading-snug break-words ${subTextCls}`}>
            {guard.reason === 'SIMULATION_ACTIVE' ? (
              <span className={isDarkMode ? 'text-amber-300' : 'text-amber-800'}>
                {isIntuitive
                  ? 'Demo mode active — diary paused so pretend heartbeats never mix with your real history.'
                  : 'Simulator active — journal paused (synthetic HRV is never logged to your real Kp-HRV baseline).'}
              </span>
            ) : guard.reason === 'SENSOR_OFFLINE' ? (
              <span>
                {isIntuitive
                  ? 'Connect your real heart strap to start the 2-minute calm average.'
                  : 'Real hardware disconnected — connect Polar H10 / BLE sensor to begin 2-minute settle.'}
              </span>
            ) : guard.reason === 'SQI_REJECTED' ? (
              <span className={isDarkMode ? 'text-rose-300' : 'text-rose-700'}>
                {isIntuitive
                  ? `Paused for noisy signal (${artifactPct}% glitches) — waiting for clean heartbeats.`
                  : `SQI gate active (${artifactPct}% artifacts) — settle window paused until clean NN returns.`}
              </span>
            ) : guard.reason === 'FEED_STALE' ? (
              <span className={isDarkMode ? 'text-amber-300' : 'text-amber-800'}>
                {isIntuitive
                  ? 'Heartbeat feed paused — waiting for fresh beats.'
                  : 'Heartbeat feed stalled (>10 s) — waiting for live RR stream.'}
              </span>
            ) : settledAvg ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className={isDarkMode ? 'text-emerald-300' : 'text-emerald-700'}>
                  {isIntuitive
                    ? `Ready · 2-min average: calm ${settledAvg.coherence}%`
                    : `Settled 2-min avg: coherence ${settledAvg.coherence}%${settledAvg.rmssd ? ` · RMSSD ${settledAvg.rmssd} ms` : ''} · VLF ${settledAvg.vlfPct}% (n=${settledAvg.sampleCount})`}
                </span>
                {guard.reason === 'SIMULATED_WEATHER' && (
                  <span className={isDarkMode ? 'text-amber-300' : 'text-amber-800'}>
                    · {isIntuitive ? 'Switch to Live to save' : 'Switch to Live NOAA to log'}
                  </span>
                )}
              </div>
            ) : guard.canAccumulateHrv ? (
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {isIntuitive
                      ? `Settling your 2-minute baseline: ${guard.warmupPct}% (${guard.warmupRemainingSec}s left)`
                      : `Warmup settle window: ${guard.warmupPct}% · ${guard.warmupRemainingSec}s remaining (${hrvWindow.sampleCount} samples)`}
                  </span>
                </div>
                <div
                  className={`w-full h-1.5 rounded-full overflow-hidden ${
                    isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
                  }`}
                >
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.max(4, guard.warmupPct)}%`,
                      backgroundColor: isDarkMode ? '#22d3ee' : '#0891b2'
                    }}
                  />
                </div>
              </div>
            ) : (
              <span>
                {isIntuitive
                  ? 'Waiting for a steady live heart signal to begin the 2-minute baseline.'
                  : 'Waiting for steady real-hardware HRV signal before 2-minute settle begins.'}
              </span>
            )}
          </div>

          {ledgerOpen && (
            <div className="mt-3 flex flex-col gap-2">
              {journal.length === 0 ? (
                <div className={`text-[11px] ${subTextCls}`}>{copy.emptyJournal}</div>
              ) : (
                <div className="max-h-64 overflow-y-auto flex flex-col gap-1.5">
                  {[...journal].reverse().slice(0, 100).map(e => (
                    <div
                      key={e.id}
                      className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono px-2.5 py-1.5 rounded-lg border min-w-0 ${
                        isDarkMode
                          ? 'border-slate-800 bg-slate-900/40 text-slate-200'
                          : 'border-slate-200 bg-white text-slate-800'
                      }`}
                    >
                      <span className={`min-w-[7.5rem] shrink-0 ${subTextCls}`}>
                        {new Date(e.t).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                      <span className="font-semibold shrink-0" style={{ color: kpColorFor(e.kp, isDarkMode) }}>
                        {isIntuitive ? 'Activity' : 'Kp'} {e.kp.toFixed(1)}
                      </span>
                      <span className="shrink-0">
                        {isIntuitive ? 'calm' : 'coh'} {e.coherence}%
                      </span>
                      {e.rmssd !== null && !isIntuitive && <span className="shrink-0">{e.rmssd} ms</span>}
                      {e.bz !== null && !isIntuitive && (
                        <span className={`shrink-0 ${subTextCls}`}>Bz {e.bz}</span>
                      )}
                      {e.auto && (
                        <span className={`shrink-0 ${subTextCls}`}>
                          {isIntuitive ? 'auto-saved' : 'auto'}
                        </span>
                      )}
                      <input
                        defaultValue={e.note ?? ''}
                        placeholder={copy.notePlaceholder}
                        onBlur={ev => {
                          if ((ev.target.value || '') !== (e.note ?? '')) {
                            updateGeoHrvNote(e.id, ev.target.value);
                          }
                        }}
                        className={`flex-1 min-w-[7rem] bg-transparent border-b text-[11px] outline-none ${
                          isDarkMode
                            ? 'border-slate-800 text-slate-200 placeholder:text-slate-600'
                            : 'border-slate-200 text-slate-800 placeholder:text-slate-400'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => deleteGeoHrvEntry(e.id)}
                        className={`${subTextCls} hover:text-rose-500 transition-colors shrink-0`}
                        title={isIntuitive ? 'Delete this reading' : 'Delete this entry'}
                        aria-label={isIntuitive ? 'Delete reading' : 'Delete entry'}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={journal.length === 0}
                  onClick={exportCsv}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] whitespace-nowrap shrink-0 transition-colors ${btnIdle} disabled:opacity-40`}
                >
                  <Download size={11} />
                  <span>{copy.exportCsvLabel}</span>
                </button>

                {!confirmClear ? (
                  <button
                    type="button"
                    disabled={journal.length === 0}
                    onClick={() => setConfirmClear(true)}
                    className={`px-2.5 py-1 rounded-md border text-[11px] whitespace-nowrap shrink-0 transition-colors ${btnIdle} disabled:opacity-40`}
                  >
                    {copy.clearAllLabel}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        clearGeoHrvJournal();
                        setConfirmClear(false);
                      }}
                      className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 ${roseBanner}`}
                    >
                      {copy.confirmClearLabel(journal.length)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className={`px-2.5 py-1 rounded-md border text-[11px] whitespace-nowrap shrink-0 ${btnIdle}`}
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        <DualLensPanel
          laymanTitle="How Earth's Magnetic Weather Pairs With Your Calm"
          laymanBody="Streams of charged particles from the Sun constantly brush against Earth's magnetic field, occasionally causing magnetic storms (scored from 0 to 9). This observatory pulls live space weather from NOAA and lets you save 2-minute real-sensor snapshots on calm days and stormy days so you can test for yourself whether your own body shifts — without guessing or mixing in pretend demo data."
          laymanTakeaway="Plain cue: Green low numbers mean quiet magnetic skies; red 5+ means a storm. Save readings across several quiet and active days to see your own pattern."
          classicalTitle="NOAA SWPC Magnetospheric Telemetry & HRV Chronobiology"
          classicalBody="Live public NOAA Space Weather Prediction Center feeds: the 3-hour Planetary Kp index (with NOAA's 3-day forecast and the 1-minute estimated Kp), plus real-time solar wind speed, proton density, and GSM IMF Bz/Bt from the active L1 spacecraft (DSCOVR or ACE). Published chronobiology studies report small, individual, and sometimes opposite-direction associations between geomagnetic activity and HRV, so the rigorous comparison is strictly against your own logged quiet-day baseline (>= 3 verified sessions per Kp band)."
          classicalFormula="NOAA G-scale: Kp 5 = G1 · 6 = G2 · 7 = G3 · 8 = G4 · 9 = G5 · Southward IMF Bz < 0 nT enhances magnetospheric coupling"
          frontierTitle="Heart Rhythms & the Planetary Magnetic Environment"
          frontierBody="HeartMath's Global Coherence Initiative investigates whether human autonomic rhythms weakly synchronize with geomagnetic field-line resonances and the ~7.83 Hz Schumann cavity. Treat this as an empirical hypothesis to test on yourself: pairing verified real-hardware HRV windows with live NOAA telemetry shows whether your coherence or RMSSD shifts on storm days."
          frontierCitation="Alabdulgader et al. (2018) Sci Rep 8:2663 · McCraty et al. (2017) IJERPH 14:770 · NOAA SWPC"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
