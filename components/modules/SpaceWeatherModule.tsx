import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Download, Globe, Headphones, NotebookPen, RefreshCw, Trash2, Volume2, VolumeX } from 'lucide-react';
import { AlphaMetrics, SpectralMetrics } from '../../types';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { ModuleWrapper } from '../ModuleWrapper';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import { SensoryCueControls } from '../shared/SensoryCueControls';
import {
  fetchLiveSpaceWeather,
  getSimulatedSpaceWeather,
  GeomagneticState,
  SPACE_WEATHER_CACHE_TTL_MS,
  SpaceWeatherScenario,
  SpaceWeatherSnapshot
} from '../../services/spaceWeather';
import {
  appendGeoHrvEntry,
  clearGeoHrvJournal,
  deleteGeoHrvEntry,
  GeoHrvEntry,
  geoHrvJournalToCsv,
  loadGeoHrvJournal,
  subscribeGeoHrvJournal,
  summarizeByKpBand,
  updateGeoHrvNote
} from '../../services/spaceWeatherJournal';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { kpColor, ObservatoryView, SpaceWeatherObservatory } from './SpaceWeatherObservatory';

interface SpaceWeatherModuleProps {
  id: string;
  index: number;
  spectral: SpectralMetrics;
  alpha: AlphaMetrics;
  /** Live RMSSD (ms) for the Geo-HRV journal; optional. */
  rmssd?: number;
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

const SCENARIO_OPTIONS: { id: SpaceWeatherScenario; label: string; plain: string }[] = [
  { id: 'LIVE_NOAA', label: 'Live NOAA', plain: 'Live' },
  { id: 'QUIET_MIN', label: 'Sim: Quiet', plain: 'Pretend: calm' },
  { id: 'UNSETTLED', label: 'Sim: Unsettled', plain: 'Pretend: restless' },
  { id: 'G2_STORM', label: 'Sim: G2 Storm', plain: 'Pretend: storm' },
  { id: 'G4_SEVERE', label: 'Sim: G4 Severe', plain: 'Pretend: big storm' }
];

const VIEW_OPTIONS: { id: ObservatoryView; label: string; plain: string }[] = [
  { id: 'KP', label: 'Kp 7 days + forecast', plain: 'Past week + forecast' },
  { id: 'WIND', label: 'Solar wind & Bz (2 h)', plain: 'Solar wind (last 2 hours)' },
  { id: 'HRV', label: 'Your HRV vs Kp', plain: 'You vs space weather' }
];

const SAMPLE_MS = 5000;
const SETTLE_MS = 2 * 60 * 1000;
const AUTO_LOG_GAP_MS = 3 * 60 * 60 * 1000;
const AUTO_LOG_PREF_KEY = 'heart_app_geo_hrv_autolog_v1';

interface HrvSample {
  t: number;
  coherence: number;
  rmssd: number | null;
  vlfPct: number;
  schumann: number;
}

const fmtAge = (t: number | null, now: number): string => {
  if (t === null) return 'n/a';
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return 'just now';
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

const STATE_WORDS: Record<ScienceLens, Record<GeomagneticState, string>> = {
  INTUITIVE: { QUIET: 'Calm', UNSETTLED: 'A bit restless', ACTIVE: 'Active', STORM: 'Storm' },
  CLASSICAL: { QUIET: 'Quiet', UNSETTLED: 'Unsettled', ACTIVE: 'Active', STORM: 'Storm' },
  FRONTIER: { QUIET: 'Quiet field', UNSETTLED: 'Stirring field', ACTIVE: 'Charged field', STORM: 'Storm field' }
};

function coachingFor(lens: ScienceLens, s: SpaceWeatherSnapshot): string {
  if (s.kpIndex === null) {
    return lens === 'INTUITIVE'
      ? "We can't reach NOAA right now. Try again later, or explore a simulated scenario."
      : 'No current NOAA Kp available; geomagnetic context unknown.';
  }
  const high = s.kpIndex >= 4;
  const south = s.imfBzNt !== null && s.imfBzNt < -4;
  if (lens === 'INTUITIVE') {
    if (high) return "Earth's magnetic field is stirred up right now. Slow, long exhales are a good fit today.";
    if (south) return 'The solar wind is starting to couple with Earth. Things may get more active in the next hours.';
    return "Earth's magnetic field is calm today. A good day to record your normal baseline.";
  }
  if (lens === 'CLASSICAL') {
    const bz = s.imfBzNt !== null ? `Bz ${s.imfBzNt.toFixed(1)} nT` : 'Bz n/a';
    const v = s.solarWindSpeedKmS !== null ? `${s.solarWindSpeedKmS} km/s` : 'wind n/a';
    return `Kp ${s.kpIndex.toFixed(1)} (G${s.gScale ?? 0}), ${bz}, ${v}. ${
      high ? 'Elevated activity; published HRV correlations are small and individual, so compare against your own log.' : 'Quiet conditions; useful for baseline logging.'
    }`;
  }
  return high
    ? 'Geomagnetic field lines are energized; a slow resonant breath is a way to explore your own coupling under load.'
    : 'A quiet magnetosphere; a clean window to log your resting rhythm against the planetary background.';
}

export const SpaceWeatherModule: React.FC<SpaceWeatherModuleProps> = ({
  id,
  index,
  spectral,
  alpha,
  rmssd,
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
  const [scenario, setScenario] = useState<SpaceWeatherScenario>('LIVE_NOAA');
  const [snapshot, setSnapshot] = useState<SpaceWeatherSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [schumannBedOn, setSchumannBedOn] = useState(false);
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
  const [settledAvg, setSettledAvg] = useState<HrvSample | null>(null);

  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => subscribeGeoHrvJournal(setJournal), []);

  // Slow clock for "x min ago" labels (text only, once every 30 s).
  useEffect(() => {
    if (!isPowered) return;
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, [isPowered]);

  const loadLive = useCallback(async (force = false) => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    const data = await fetchLiveSpaceWeather(force);
    if (!mountedRef.current || seq !== fetchSeqRef.current) return;
    setSnapshot(data);
    setNow(Date.now());
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isPowered) return;
    if (scenario === 'LIVE_NOAA') {
      setSnapshot(null);
      loadLive(false);
    } else {
      fetchSeqRef.current++; // Invalidate any in-flight NOAA request so it cannot overwrite the preset
      setLoading(false);
      setSnapshot(getSimulatedSpaceWeather(scenario));
    }
  }, [scenario, isPowered, loadLive]);

  // Auto-refresh every 5 minutes while powered, live, and the tab is visible.
  useEffect(() => {
    if (!isPowered || scenario !== 'LIVE_NOAA') return;
    const tick = () => {
      if (document.visibilityState === 'visible') loadLive(false);
    };
    const t = window.setInterval(tick, SPACE_WEATHER_CACHE_TTL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [isPowered, scenario, loadLive]);

  // ---------------------------------------------------------------- audio
  // Ambient 7.83 Hz bed (off by default). Bz nudges the beat by at most ±0.28 Hz, retuned smoothly.
  const bzForAudio = snapshot?.imfBzNt ?? 0;
  useEffect(() => {
    if (!schumannBedOn || !isPowered) return;
    const bzShift = Math.max(-0.28, Math.min(0.28, bzForAudio * 0.015));
    sensoryCueEngine.startOrUpdateBinaural('space-weather', 128, +(7.83 + bzShift).toFixed(2));
  }, [schumannBedOn, bzForAudio, isPowered]);

  useEffect(() => {
    if (!isPowered && schumannBedOn) {
      sensoryCueEngine.stopBinaural('space-weather');
      setSchumannBedOn(false);
    }
  }, [isPowered, schumannBedOn]);

  useEffect(() => () => sensoryCueEngine.stopBinaural('space-weather'), []);

  const toggleBed = () => {
    if (schumannBedOn) {
      sensoryCueEngine.stopBinaural('space-weather');
      setSchumannBedOn(false);
    } else {
      setSchumannBedOn(true);
    }
  };

  const speakBriefing = () => {
    if (!snapshot || snapshot.kpIndex === null) {
      sensoryCueEngine.speak('Space weather data is not available right now.', { interrupt: true });
      return;
    }
    const s = snapshot;
    if (globalLens === 'INTUITIVE') {
      const plainParts = [
        s.source === 'SIMULATED' ? 'This is pretend data.' : '',
        `Earth's magnetic weather is ${STATE_WORDS.INTUITIVE[s.geomagneticState ?? 'QUIET'].toLowerCase()}, ${s.kpIndex.toFixed(0)} out of 9.`,
        s.solarWindSpeedKmS !== null ? `The solar wind is blowing at ${s.solarWindSpeedKmS} kilometers a second.` : '',
        s.imfBzNt !== null ? (s.imfBzNt < 0 ? "The Sun's field points south, so more energy is getting in." : "The Sun's field points north, so Earth is well shielded.") : ''
      ];
      sensoryCueEngine.speak(plainParts.filter(Boolean).join(' '), { interrupt: true });
      return;
    }
    const parts = [
      s.source === 'SIMULATED' ? 'Simulated scenario.' : '',
      `Geomagnetic conditions ${STATE_WORDS.INTUITIVE[s.geomagneticState ?? 'QUIET'].toLowerCase()}.`,
      `Planetary K index ${s.kpIndex.toFixed(1)}.`,
      s.solarWindSpeedKmS !== null ? `Solar wind ${s.solarWindSpeedKmS} kilometers per second.` : '',
      s.imfBzNt !== null ? `I M F B z ${s.imfBzNt.toFixed(1)} nanotesla${s.imfBzNt < 0 ? ', southward' : ', northward'}.` : ''
    ];
    sensoryCueEngine.speak(parts.filter(Boolean).join(' '), { interrupt: true });
  };

  // ---------------------------------------------------------------- HRV rolling average
  const liveRef = useRef({ spectral, alpha, rmssd });
  liveRef.current = { spectral, alpha, rmssd };
  const samplesRef = useRef<HrvSample[]>([]);

  useEffect(() => {
    if (!isPowered) {
      samplesRef.current = [];
      setSettledAvg(null);
      return;
    }
    const t = window.setInterval(() => {
      const { spectral: sp, alpha: al, rmssd: rm } = liveRef.current;
      const nowMs = Date.now();
      const hasSignal = sp.totalPower > 0 && sp.coherenceScore > 0;
      if (!hasSignal) {
        samplesRef.current = [];
        setSettledAvg(null);
        return;
      }
      samplesRef.current.push({
        t: nowMs,
        coherence: sp.coherenceScore,
        rmssd: typeof rm === 'number' && rm > 0 ? rm : null,
        vlfPct: Math.round(Math.min(1, sp.vlfPower / sp.totalPower) * 100),
        schumann: al.schumannScore
      });
      samplesRef.current = samplesRef.current.filter(s => nowMs - s.t <= SETTLE_MS);
      const arr = samplesRef.current;
      if (arr.length < 3 || nowMs - arr[0].t < SETTLE_MS - SAMPLE_MS * 2) {
        setSettledAvg(null);
        return;
      }
      const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
      const rms = arr.map(s => s.rmssd).filter((x): x is number => x !== null);
      setSettledAvg({
        t: nowMs,
        coherence: Math.round(mean(arr.map(s => s.coherence))),
        rmssd: rms.length ? Math.round(mean(rms)) : null,
        vlfPct: Math.round(mean(arr.map(s => s.vlfPct))),
        schumann: Math.round(mean(arr.map(s => s.schumann)))
      });
    }, SAMPLE_MS);
    return () => window.clearInterval(t);
  }, [isPowered]);

  const canLog =
    !!snapshot &&
    snapshot.kpIndex !== null &&
    (snapshot.source === 'NOAA_LIVE' || snapshot.source === 'CACHED') &&
    !!settledAvg;

  const logEntry = useCallback(
    (auto: boolean) => {
      if (!snapshot || snapshot.kpIndex === null || !settledAvg) return;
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
    [snapshot, settledAvg]
  );

  // Hands-free: once the signal has been steady for 2 min, log at most once every 3 h.
  useEffect(() => {
    if (!autoLog || !canLog) return;
    const last = journal.length ? journal[journal.length - 1].t : 0;
    if (Date.now() - last >= AUTO_LOG_GAP_MS) logEntry(true);
  }, [autoLog, canLog, journal, logEntry]);

  const toggleAutoLog = () => {
    setAutoLog(v => {
      const next = !v;
      try {
        localStorage.setItem(AUTO_LOG_PREF_KEY, next ? 'on' : 'off');
      } catch {
        // ignore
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

  // ---------------------------------------------------------------- derived
  const couplingMetrics = useMemo(() => {
    const vlfRatio = spectral.totalPower > 0 ? Math.min(1, spectral.vlfPower / spectral.totalPower) : null;
    if (!snapshot || snapshot.kpIndex === null) return { vlfPct: vlfRatio, index: null as number | null };
    const stormLoad = Math.min(1, snapshot.kpIndex / 9 + Math.max(0, -(snapshot.imfBzNt ?? 0)) / 25);
    const schumannNorm = Math.max(0, Math.min(1, alpha.schumannScore / 100));
    const index = Math.round(
      Math.max(0, Math.min(100, (1 - stormLoad * 0.45) * (spectral.coherenceScore * 0.65 + schumannNorm * 35)))
    );
    return { vlfPct: vlfRatio, index };
  }, [spectral, alpha.schumannScore, snapshot]);

  const bandStats = useMemo(() => summarizeByKpBand(journal), [journal]);

  const s = snapshot;
  const lens = globalLens;
  const isIntuitive = lens === 'INTUITIVE';
  const lbl = (intuitive: string, empirical: string) => (isIntuitive ? intuitive : empirical);
  const isSim = s?.source === 'SIMULATED';
  const kp = s?.kpIndex ?? null;
  const accent = kp !== null ? kpColor(kp) : '#64748b';
  const stateLabel = s?.geomagneticState ? STATE_WORDS[lens][s.geomagneticState] : loading ? 'Loading' : 'No data';
  const bzDir =
    s?.imfBzNt == null
      ? 'n/a'
      : s.imfBzNt < -4
        ? lbl('Pointing south, lets lots of energy in', 'Strongly southward')
        : s.imfBzNt < 0
          ? lbl('Pointing a little south', 'Mildly southward')
          : lbl('Pointing north, shields us', 'Northward');
  const sourceLabel = !s
    ? lbl('Getting the latest data', 'Fetching NOAA')
    : s.source === 'NOAA_LIVE'
      ? lbl('Live data', 'Live NOAA')
      : s.source === 'CACHED'
        ? lbl(`Saved data from ${fmtAge(s.fetchedAt, now)}`, `Saved NOAA data, fetched ${fmtAge(s.fetchedAt, now)}`)
        : s.source === 'SIMULATED'
          ? lbl('Pretend data', 'Simulated scenario')
          : lbl('Data not available', 'NOAA unavailable');

  const btnIdle = isDarkMode
    ? 'border-slate-800 text-slate-400 hover:text-slate-200'
    : 'border-slate-200 text-slate-600 hover:text-slate-900';
  const btnOn = 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40';
  const panel = `p-3.5 rounded-xl border ${isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'}`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Space Weather & You', empirical: 'Live Space-Weather & Geomagnetic Coupler' }}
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
      headerContent={
        <HeaderStatusReadout label={isIntuitive ? (isSim ? 'Pretend activity' : 'Activity') : isSim ? 'Sim Kp' : 'Kp'} value={kp !== null ? kp.toFixed(1) : '--'} accentColor={accent} />
      }
      coachingPrefix={stateLabel.toUpperCase()}
      coachingAccentColor={accent}
      coachingCue={s ? coachingFor(lens, s) : lbl('Getting the latest space weather…', 'Fetching live NOAA space-weather data…')}
    >
      <div className="flex flex-col gap-4">
        {/* Audio: bed off by default, 1-click on/off with clear state */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleBed}
            aria-pressed={schumannBedOn}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-[11px] font-medium ${
              schumannBedOn ? 'bg-amber-500/15 text-amber-300 border-amber-500/40' : btnIdle
            }`}
            title={
              schumannBedOn
                ? lbl('Turn the Earth hum off', 'Mute the 7.83 Hz bed')
                : lbl('Play a soft Earth hum (best with headphones)', 'Play a soft 7.83 Hz binaural bed (headphones)')
            }
          >
            {schumannBedOn ? <VolumeX size={12} /> : <Headphones size={12} />}
            <span>{schumannBedOn ? lbl('Earth hum on (tap to mute)', 'Mute 7.83 Hz bed') : lbl('Earth hum (off)', '7.83 Hz bed (off)')}</span>
          </button>
          <button
            type="button"
            onClick={speakBriefing}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-[11px] font-medium ${btnIdle}`}
            title={lbl('Hear a short space weather summary', 'Speak a short space-weather briefing')}
          >
            <Volume2 size={12} />
            <span>{lbl('Read it to me', 'Spoken briefing')}</span>
          </button>
        </div>
        <SensoryCueControls isDarkMode={isDarkMode} />

        {/* Source selector & refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {SCENARIO_OPTIONS.map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScenario(opt.id)}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  scenario === opt.id ? btnOn : btnIdle
                }`}
              >
                {isIntuitive ? opt.plain : opt.label}
              </button>
            ))}
          </div>
          {scenario === 'LIVE_NOAA' && (
            <button
              type="button"
              disabled={loading}
              onClick={() => loadLive(true)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-mono ${btnIdle} disabled:opacity-50`}
              title={lbl('Get the newest data now (it also updates every 5 minutes)', 'Fetch fresh NOAA data now (auto-refreshes every 5 minutes)')}
            >
              <RefreshCw size={11} />
              <span>{loading ? lbl('Getting…', 'Fetching…') : lbl('Update', 'Refresh')}</span>
            </button>
          )}
        </div>

        {/* Honest status banners */}
        {isSim && (
          <div className="text-[11px] font-mono text-amber-300 bg-amber-950/25 border border-amber-500/30 rounded-lg px-3 py-1.5">
            {lbl(
              'Pretend data. This is not what space is doing right now, and nothing gets saved to your journal.',
              'Simulated scenario. These are not real conditions, and readings are not logged to your journal.'
            )}
          </div>
        )}
        {!s && (
          <div className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border ${isDarkMode ? 'text-slate-400 border-slate-800' : 'text-slate-600 border-slate-200'}`}>
            {lbl('Getting the latest space weather…', 'Fetching live NOAA data…')}
          </div>
        )}
        {s && s.source === 'CACHED' && s.errorNote && (
          <div className="text-[11px] font-mono text-amber-300 bg-amber-950/25 border border-amber-500/30 rounded-lg px-3 py-1.5">
            {lbl(`No connection. Showing the last data we saved, from ${fmtAge(s.fetchedAt, now)}.`, `Offline. Showing last NOAA data from ${fmtAge(s.fetchedAt, now)}.`)}
          </div>
        )}
        {s && s.source === 'UNAVAILABLE' && (
          <div className="text-[11px] font-mono text-rose-300 bg-rose-950/25 border border-rose-500/30 rounded-lg px-3 py-1.5">
            {s.errorNote} {lbl('Pick a pretend option above to try it out.', 'Pick a Sim scenario to explore the instrument.')}
          </div>
        )}
        {s && s.source === 'NOAA_LIVE' && s.errorNote && (
          <div className="text-[11px] font-mono text-slate-400 rounded-lg px-3 py-1">{s.errorNote}</div>
        )}

        {/* Observatory */}
        <div className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex flex-wrap gap-1">
              {VIEW_OPTIONS.map(v => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setView(v.id)}
                  className={`px-2 py-0.5 rounded border text-[10px] font-medium ${view === v.id ? btnOn : btnIdle}`}
                >
                  {isIntuitive ? v.plain : v.label}
                </button>
              ))}
            </div>
            <span className="text-[10px] font-mono text-slate-500">{lbl('Sun’s field', 'IMF')}: {bzDir}</span>
          </div>
          <SpaceWeatherObservatory
            view={view}
            kpHistory={s?.kpHistory ?? []}
            windTrend={s?.windTrend ?? []}
            journal={journal}
            isDarkMode={isDarkMode}
            isMinimized={isMinimized}
            isPowered={isPowered}
            simulated={!!isSim}
            plain={isIntuitive}
          />
          {view === 'KP' && (
            <div className="mt-1 text-[10px] font-mono text-slate-500">
              {lbl(
                'Solid bars = measured · faded = best guess · outlined = forecast · 5 or more = magnetic storm',
                'Solid bars observed · faded bars estimated · outlined bars NOAA forecast · G1–G5 = storm levels'
              )}
            </div>
          )}
          {view === 'HRV' && (
            <div className="mt-1 text-[10px] font-mono text-slate-500">
              {bandStats
                .map(b =>
                  isIntuitive
                    ? `${b.label} days: ${b.n ? `calm ${Math.round(b.coherenceMean ?? 0)}% (${b.n} readings)` : 'nothing yet'}`
                    : `${b.label}: ${b.n ? `${Math.round(b.coherenceMean ?? 0)}% coh${b.rmssdMean ? ` · ${Math.round(b.rmssdMean)} ms` : ''} (n=${b.n})` : 'no data'}`
                )
                .join('  ·  ')}
            </div>
          )}
        </div>

        {/* Telemetry readouts */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label={lens === 'INTUITIVE' ? 'Magnetic activity' : 'Planetary Kp'}
            value={kp !== null ? kp.toFixed(1) : '--'}
            sublabel={
              kp === null
                ? 'n/a'
                : lens === 'CLASSICAL'
                  ? `G${s?.gScale ?? 0} · ${s?.kpIsEstimate ? 'est.' : 'obs.'} ${fmtAge(s?.kpAt ?? null, now)}`
                  : `${stateLabel} · ${fmtAge(s?.kpAt ?? null, now)}`
            }
            tooltip={lbl('A 0 to 9 score for how stirred up Earth’s magnetic field is. 5 or more is a storm.', 'Kp runs 0–9. 5 or more is a geomagnetic storm (G1–G5).')}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Solar wind"
            value={s?.solarWindSpeedKmS ?? '--'}
            unit={lbl('km per sec', 'km/s')}
            sublabel={
              s?.solarWindSpeedKmS == null
                ? 'n/a'
                : isIntuitive
                  ? `updated ${fmtAge(s.windAt, now)}`
                  : `${s.solarWindDensity !== null ? `${s.solarWindDensity} p/cm³ · ` : ''}${fmtAge(s.windAt, now)}`
            }
            tooltip={lbl(
              'How fast the stream of particles from the Sun is moving, measured by a spacecraft between us and the Sun.',
              'Speed of charged particles streaming from the Sun, measured at L1 (DSCOVR or ACE).'
            )}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={lens === 'INTUITIVE' ? 'Solar field direction' : 'IMF Bz / Bt'}
            value={s?.imfBzNt != null ? `${s.imfBzNt > 0 ? '+' : ''}${s.imfBzNt.toFixed(1)}` : '--'}
            unit={isIntuitive ? undefined : 'nT'}
            sublabel={
              s?.imfBzNt == null
                ? 'n/a'
                : lens === 'INTUITIVE'
                  ? `${bzDir} · ${fmtAge(s.magAt, now)}`
                  : `Bt ${s.imfBtNt?.toFixed(1) ?? 'n/a'} · ${fmtAge(s.magAt, now)}${s.spacecraft ? ` · ${s.spacecraft}` : ''}`
            }
            tooltip={lbl(
              'When the Sun’s magnetic field points south (a minus number), more solar energy gets into Earth’s field.',
              "Negative (southward) Bz lets solar wind energy couple into Earth's magnetic field."
            )}
            accentColor={s?.imfBzNt != null && s.imfBzNt < -4 ? '#f43f5e' : '#06b6d4'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={lens === 'INTUITIVE' ? 'Your calm under load' : 'Coherence-under-load index'}
            value={couplingMetrics.index ?? '--'}
            sublabel={
              isIntuitive
                ? 'a rough score, not a medical test'
                : `Index, not a measurement · VLF ${couplingMetrics.vlfPct !== null ? Math.round(couplingMetrics.vlfPct * 100) : '--'}%`
            }
            tooltip={lbl(
              'How calm and steady your heart rhythm is, marked down a bit when space weather is stormy. Good for comparing your own days, not a medical score.',
              'A blended index: your live coherence and Schumann score, discounted by current Kp and southward Bz. Useful for your own comparisons, not a validated clinical metric.'
            )}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Geo-HRV journal */}
        <div className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
              <NotebookPen size={12} />
              <span>{lbl(`Your space weather diary · ${journal.length} saved`, `Geo-HRV journal · ${journal.length} entries`)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={toggleAutoLog}
                aria-pressed={autoLog}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${autoLog ? btnOn : btnIdle}`}
                title={lbl(
                  'Save a reading by itself after 2 steady minutes, at most every 3 hours (live data only)',
                  'Log automatically after 2 steady minutes, at most once every 3 hours (live NOAA only)'
                )}
              >
                {lbl('Auto-save', 'Auto-log')} {autoLog ? 'on' : 'off'}
              </button>
              <button
                type="button"
                disabled={!canLog}
                onClick={() => logEntry(false)}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${btnIdle} disabled:opacity-40`}
                title={
                  canLog
                    ? lbl('Save your last 2 minutes with today’s space weather', 'Log your 2-minute average with current NOAA conditions')
                    : isSim
                      ? lbl('Pretend data is never saved', 'Simulated data is never logged')
                      : lbl('Needs live data and 2 steady minutes from your sensor', 'Needs live NOAA data and 2 minutes of steady signal')
                }
              >
                {lbl('Save reading', 'Log reading')}
              </button>
              <button
                type="button"
                onClick={() => setLedgerOpen(o => !o)}
                aria-expanded={ledgerOpen}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] ${btnIdle}`}
              >
                <span>{lbl('Saved readings', 'Entries')}</span>
                <ChevronDown size={11} className={ledgerOpen ? 'rotate-180' : ''} />
              </button>
            </div>
          </div>
          <div className="mt-1.5 text-[10px] font-mono text-slate-500">
            {settledAvg
              ? isIntuitive
                ? `Last 2 minutes: calm ${settledAvg.coherence}%`
                : `2-min average: coherence ${settledAvg.coherence}%${settledAvg.rmssd ? ` · RMSSD ${settledAvg.rmssd} ms` : ''}`
              : lbl('Waiting for 2 steady minutes before you can save a reading.', 'Waiting for 2 minutes of steady signal before a reading can be logged.')}
          </div>

          {ledgerOpen && (
            <div className="mt-3 flex flex-col gap-2">
              {journal.length === 0 ? (
                <div className="text-[11px] text-slate-500">{lbl('Nothing saved yet.', 'No entries yet.')}</div>
              ) : (
                <div className="max-h-64 overflow-y-auto flex flex-col gap-1">
                  {[...journal].reverse().slice(0, 100).map(e => (
                    <div
                      key={e.id}
                      className={`flex flex-wrap items-center gap-2 text-[11px] font-mono px-2 py-1 rounded border ${
                        isDarkMode ? 'border-slate-800' : 'border-slate-200'
                      }`}
                    >
                      <span className="text-slate-500 w-32 shrink-0">
                        {new Date(e.t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span style={{ color: kpColor(e.kp) }}>{lbl('Activity', 'Kp')} {e.kp.toFixed(1)}</span>
                      <span>{lbl('calm', 'coh')} {e.coherence}%</span>
                      {e.rmssd !== null && !isIntuitive && <span>{e.rmssd} ms</span>}
                      {e.bz !== null && !isIntuitive && <span className="text-slate-500">Bz {e.bz}</span>}
                      {e.auto && <span className="text-slate-500">{lbl('auto-saved', 'auto')}</span>}
                      <input
                        defaultValue={e.note ?? ''}
                        placeholder={lbl('add a note', 'note')}
                        onBlur={ev => {
                          if ((ev.target.value || '') !== (e.note ?? '')) updateGeoHrvNote(e.id, ev.target.value);
                        }}
                        className={`flex-1 min-w-[6rem] bg-transparent border-b text-[11px] outline-none ${
                          isDarkMode ? 'border-slate-800 text-slate-300' : 'border-slate-200 text-slate-700'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => deleteGeoHrvEntry(e.id)}
                        className="text-slate-500 hover:text-rose-400"
                        title={lbl('Delete this reading', 'Delete this entry')}
                        aria-label={lbl('Delete reading', 'Delete entry')}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={journal.length === 0}
                  onClick={exportCsv}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] ${btnIdle} disabled:opacity-40`}
                >
                  <Download size={11} />
                  <span>{lbl('Save as spreadsheet', 'Export CSV')}</span>
                </button>
                {!confirmClear ? (
                  <button
                    type="button"
                    disabled={journal.length === 0}
                    onClick={() => setConfirmClear(true)}
                    className={`px-2.5 py-1 rounded-md border text-[11px] ${btnIdle} disabled:opacity-40`}
                  >
                    {lbl('Delete all…', 'Clear all…')}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        clearGeoHrvJournal();
                        setConfirmClear(false);
                      }}
                      className="px-2.5 py-1 rounded-md border text-[11px] border-rose-500/50 text-rose-300 bg-rose-950/30"
                    >
                      {lbl(`Yes, delete all ${journal.length}`, `Confirm: delete ${journal.length} entries`)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className={`px-2.5 py-1 rounded-md border text-[11px] ${btnIdle}`}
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
          classicalTitle="NOAA SWPC Magnetospheric Telemetry & HRV Chronobiology"
          classicalBody="Live public NOAA Space Weather Prediction Center feeds: the 3-hour Planetary Kp index (with NOAA's 3-day forecast and the 1-minute estimated Kp), plus real-time solar wind speed, density and IMF Bz/Bt from the active L1 spacecraft (DSCOVR or ACE). Long-term cohort studies report small, individual and sometimes opposite-direction associations between geomagnetic activity and HRV, so the meaningful comparison is against your own logged quiet-day baseline."
          classicalFormula="NOAA G-scale: Kp 5 = G1 · 6 = G2 · 7 = G3 · 8 = G4 · 9 = G5 · Southward Bz < 0 nT increases coupling"
          frontierTitle="Heart Rhythms & the Planetary Magnetic Environment"
          frontierBody="HeartMath's Global Coherence Initiative explores whether human autonomic rhythms weakly synchronize with geomagnetic field-line resonances and the ~7.83 Hz Schumann cavity. Treat this as a hypothesis to explore: pairing NOAA data with your own HRV journal lets you see whether your rhythm actually shifts on storm days."
          frontierCitation="Alabdulgader et al. (2018) Sci Rep 8:2663 · McCraty et al. (2017) IJERPH 14:770 · NOAA SWPC"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
