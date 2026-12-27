import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { moduleAudioFocus } from '../../services/moduleAudioFocus';
import { Globe } from 'lucide-react';
import type { AlphaMetrics, BreathPhase, SpectralMetrics } from '../../types';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { GlobalLensContext } from '../shared/DualLensCard';
import { KpPatternReadout } from '../journey/KpPatternReadout';
import { useEarthField } from '../../hooks/useEarthField';
import { EarthFieldStrip } from './planetary/EarthFieldStrip';
import { SpaceWeatherIntuitiveBento } from './spaceWeather/SpaceWeatherIntuitiveBento';
import { SpaceWeatherEmpiricalBento } from './spaceWeather/SpaceWeatherEmpiricalBento';
import {
  buildSpaceWeatherIntuitiveCoaching,
  computeSpaceWeatherIntuitiveSummary
} from './spaceWeather/spaceWeatherIntuitiveCanvas';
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
import type { ObservatoryView } from './SpaceWeatherObservatory';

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
  // The ground station's own reading, beside NOAA's planet-wide index. Never shown in a pretend scenario.
  const showEarthField = scenario === 'LIVE_NOAA';
  const earthField = useEarthField(showEarthField && !isHidden && isPowered);
  const earthStrip = showEarthField ? (
    <EarthFieldStrip field={earthField} lens={lens} isDarkMode={isDarkMode} isHidden={isHidden} isPowered={isPowered} />
  ) : null;
  const isInitialLiveCheck = scenario === 'LIVE_NOAA' && snapshot === null;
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
    : loading || isInitialLiveCheck
      ? isIntuitive
        ? 'Checking...'
        : 'Checking...'
      : 'Unavailable';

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
      ? 'Checking live NOAA feed...'
      : 'Checking live NOAA feed...'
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

  const swSummary = useMemo(
    () =>
      computeSpaceWeatherIntuitiveSummary({
        kp,
        windSpeedKmS: s?.solarWindSpeedKmS ?? null,
        imfBzNt: s?.imfBzNt ?? null,
        settledCoherence: settledAvg ? settledAvg.coherence : null,
        canAccumulateHrv: guard.canAccumulateHrv,
        warmupPct: guard.warmupPct,
        previewCoherence: isSimulating && spectral.coherenceScore > 0 ? spectral.coherenceScore : null,
        deltaReady: observedGeoDelta.ready,
        cohDelta: observedGeoDelta.cohDelta,
        bandLabel: observedGeoDelta.bandLabel,
        nQuiet: observedGeoDelta.nQuiet,
        nActive: observedGeoDelta.nActive,
        nStorm: observedGeoDelta.nStorm
      }),
    [kp, s?.solarWindSpeedKmS, s?.imfBzNt, settledAvg, guard.canAccumulateHrv, guard.warmupPct, isSimulating, spectral.coherenceScore, observedGeoDelta]
  );

  const swCoaching = useMemo(
    () =>
      buildSpaceWeatherIntuitiveCoaching({
        kp,
        snapshotSource: s?.source ?? null,
        fetchedAgeLabel: fmtAge(s?.fetchedAt ?? null, now),
        guardReason: guard.reason,
        warmupRemainingSec: guard.warmupRemainingSec
      }),
    [kp, s?.source, s?.fetchedAt, now, guard.reason, guard.warmupRemainingSec]
  );

  // The day's measured field colors this instrument's sound; the outlook and the simulator never do
  useEffect(() => {
    if (kp === null || isSimWeather || !isPowered) return;
    const push = () => moduleAudioFocus.pushModuleModulation('space_weather', { geomagneticKpNorm: kp / 9 });
    push();
    const timer = window.setInterval(push, 2000);
    return () => window.clearInterval(timer);
  }, [kp, isSimWeather, isPowered]);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Space Weather',
        empirical: 'Live Space-Weather & Geomagnetic Coupler'
      }}
      subtitle={
        isIntuitive
          ? `Earth's magnetic weather: ${stateLabel} · ${sourceLabel}`
          : `NOAA SWPC · ${kp !== null ? `Kp ${kp.toFixed(1)} (${stateLabel})` : stateLabel} · ${sourceLabel}`
      }
      icon={<Globe className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />}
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
        buttonLabel: masterMuted ? 'Muted' : schumannBedOn ? 'Hum On' : 'Audio',
        profileLabel: copy.audioProfileLabel,
        tuningSummary: '128 / 135.83 Hz · 7.83 Hz beat'
      }}
      coachingPrefix={isIntuitive ? undefined : stateLabel.toUpperCase()}
      coachingAccentColor={accent}
      coachingCue={
        isIntuitive
          ? undefined
          : s
            ? coachingFor(lens, s, breathGuidance.rateBpm)
            : copy.loadingBanner
      }
    >
      {isIntuitive ? (
        <SpaceWeatherIntuitiveBento
          earthStrip={earthStrip}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          scenario={scenario}
          setScenario={setScenario}
          view={view}
          setView={setView}
          loading={loading}
          onRefreshLive={() => loadLive(true)}
          simulated={Boolean(isSimWeather)}
          kpHistory={s?.kpHistory ?? []}
          windTrend={s?.windTrend ?? []}
          journal={journal}
          liveHrvMarker={liveHrvMarker}
          kpLabel={kp !== null ? `Kp ${kp.toFixed(1)}` : 'Kp --'}
          sourceLabel={sourceLabel}
          canControlPacer={canControlPacer}
          unifiedPacerRunning={unifiedPacerRunning}
          recommendedRateBpm={breathGuidance.rateBpm}
          onToggleUnifiedPacer={handleToggleUnifiedPacer}
          canLogJournal={guard.canLogJournal}
          logDisabledReason={logDisabledReason}
          onLogEntry={() => logEntry(false)}
          autoLog={autoLog}
          onToggleAutoLog={toggleAutoLog}
          schumannBedOn={schumannBedOn}
          masterMuted={masterMuted}
          masterVolume={masterVolume}
          onToggleBed={toggleBed}
          onChangeVolume={v => sensoryCueEngine.updateConfig({ masterVolume: v })}
          onSpeakBriefing={speakBriefing}
          audioNotice={audioNotice ?? (masterMuted && schumannBedOn ? copy.mutedAudioNotice : null)}
          confirmClear={confirmClear}
          setConfirmClear={setConfirmClear}
          onUpdateNote={updateGeoHrvNote}
          onDeleteEntry={deleteGeoHrvEntry}
          onClearJournal={() => {
            clearGeoHrvJournal();
            setConfirmClear(false);
          }}
          onExportCsv={exportCsv}
          summary={swSummary}
          coaching={swCoaching}
        />
      ) : (
        <SpaceWeatherEmpiricalBento
          earthStrip={earthStrip}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          isIntuitive={isIntuitive}
          isSimulating={isSimulating}
          isConnected={isConnected}
          isFeedStale={isFeedStale}
          isSimWeather={Boolean(isSimWeather)}
          lens={lens}
          copy={copy}
          s={s}
          kp={kp}
          now={now}
          loading={loading}
          accent={accent}
          stateLabel={stateLabel}
          bzDir={bzDir}
          scenario={scenario}
          setScenario={setScenario}
          scenarioOptionsForLens={scenarioOptionsForLens}
          view={view}
          setView={setView}
          viewOptionsForLens={viewOptionsForLens}
          schumannBedOn={schumannBedOn}
          masterMuted={masterMuted}
          masterVolume={masterVolume}
          audioNotice={audioNotice}
          onChangeMasterVolume={v => sensoryCueEngine.updateConfig({ masterVolume: v })}
          canControlPacer={canControlPacer}
          unifiedPacerRunning={unifiedPacerRunning}
          activePacerSummary={activePacerSummary}
          breathGuidance={breathGuidance}
          handleToggleUnifiedPacer={handleToggleUnifiedPacer}
          onOpenBreathPacer={onOpenBreathPacer}
          toggleBed={toggleBed}
          speakBriefing={speakBriefing}
          loadLive={loadLive}
          guard={guard}
          artifactPct={artifactPct}
          journal={journal}
          bandStats={bandStats}
          liveHrvMarker={liveHrvMarker}
          provenance={provenance}
          observedGeoDelta={observedGeoDelta}
          autoLog={autoLog}
          toggleAutoLog={toggleAutoLog}
          logDisabledReason={logDisabledReason}
          logEntry={logEntry}
          ledgerOpen={ledgerOpen}
          setLedgerOpen={setLedgerOpen}
          settledAvg={settledAvg}
          hrvWindowSampleCount={hrvWindow.sampleCount}
          updateGeoHrvNote={updateGeoHrvNote}
          deleteGeoHrvEntry={deleteGeoHrvEntry}
          clearGeoHrvJournal={clearGeoHrvJournal}
          exportCsv={exportCsv}
          confirmClear={confirmClear}
          setConfirmClear={setConfirmClear}
          panelCls={panelCls}
          btnIdle={btnIdle}
          btnActive={btnActive}
          amberBanner={amberBanner}
          roseBanner={roseBanner}
          mutedBanner={mutedBanner}
          subTextCls={subTextCls}
        />
      )}
      <KpPatternReadout isDarkMode={isDarkMode} />
        </ModuleWrapper>
  );
};
