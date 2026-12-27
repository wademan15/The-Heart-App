import React from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Download,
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
import type { SpaceWeatherScenario, SpaceWeatherSnapshot } from '../../../services/spaceWeather';
import type { GeoHrvEntry, KpBandStats } from '../../../services/spaceWeatherJournal';
import { kpColorFor, type SpaceWeatherGuardResult, type SpaceWeatherProvenanceMap } from '../../../services/space_weatherDsp';
import { SpaceWeatherObservatory, type LiveHrvMarker, type ObservatoryView } from '../SpaceWeatherObservatory';
import {
  ActionRangeControl,
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import { DualLensPanel, MetricReadout, type ScienceLens } from '../../shared/DualLensCard';

const fmtAge = (t: number | null, now: number): string => {
  if (t === null || !Number.isFinite(t)) return 'n/a';
  const mins = Math.max(0, Math.floor((now - t) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
};

export interface SpaceWeatherEmpiricalBentoProps {
  earthStrip: React.ReactNode;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isIntuitive: boolean;
  isSimulating: boolean;
  isConnected?: boolean;
  isFeedStale: boolean;
  isSimWeather: boolean;
  lens: ScienceLens;
  copy: any;
  s: SpaceWeatherSnapshot | null;
  kp: number | null;
  now: number;
  loading: boolean;
  accent: string;
  stateLabel: string;
  bzDir: string;
  scenario: SpaceWeatherScenario;
  setScenario: (sc: SpaceWeatherScenario) => void;
  scenarioOptionsForLens: Array<{ value: SpaceWeatherScenario; label: string }>;
  view: ObservatoryView;
  setView: (v: ObservatoryView) => void;
  viewOptionsForLens: Array<{ value: ObservatoryView; label: string }>;
  schumannBedOn: boolean;
  masterMuted: boolean;
  masterVolume: number;
  audioNotice: string | null;
  onChangeMasterVolume: (vol: number) => void;
  canControlPacer: boolean;
  unifiedPacerRunning: boolean;
  activePacerSummary: string | null;
  breathGuidance: { rateBpm: number; inhaleFrac: number; exhaleFrac: number };
  handleToggleUnifiedPacer: () => void;
  onOpenBreathPacer?: () => void;
  toggleBed: () => void;
  speakBriefing: () => void;
  loadLive: (force?: boolean) => void;
  guard: SpaceWeatherGuardResult;
  artifactPct: number;
  journal: GeoHrvEntry[];
  bandStats: KpBandStats[];
  liveHrvMarker: LiveHrvMarker | null;
  provenance: SpaceWeatherProvenanceMap;
  observedGeoDelta: {
    ready: boolean;
    cohDelta: number | null;
    bandLabel: string;
    nCompare: number;
    nQuiet: number;
    nActive: number;
    nStorm: number;
    rmssdDelta: number | null;
    vlfPct: number | null;
  };
  autoLog: boolean;
  toggleAutoLog: () => void;
  logDisabledReason: string;
  logEntry: (auto?: boolean) => void;
  ledgerOpen: boolean;
  setLedgerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  settledAvg: { coherence: number; rmssd: number | null; vlfPct: number; sampleCount: number } | null;
  hrvWindowSampleCount: number;
  updateGeoHrvNote: (id: string, note: string) => void;
  deleteGeoHrvEntry: (id: string) => void;
  clearGeoHrvJournal: () => void;
  exportCsv: () => void;
  confirmClear: boolean;
  setConfirmClear: (v: boolean) => void;
  panelCls: string;
  btnIdle: string;
  btnActive: string;
  amberBanner: string;
  roseBanner: string;
  mutedBanner: string;
  subTextCls: string;
}

export const SpaceWeatherEmpiricalBento: React.FC<SpaceWeatherEmpiricalBentoProps> = ({
  earthStrip,
  isDarkMode,
  isHidden,
  isPowered,
  isIntuitive,
  isSimulating,
  isConnected,
  isFeedStale,
  isSimWeather,
  lens,
  copy,
  s,
  kp,
  now,
  loading,
  accent,
  stateLabel,
  bzDir,
  scenario,
  setScenario,
  scenarioOptionsForLens,
  view,
  setView,
  viewOptionsForLens,
  schumannBedOn,
  masterMuted,
  masterVolume,
  audioNotice,
  onChangeMasterVolume,
  canControlPacer,
  unifiedPacerRunning,
  activePacerSummary,
  breathGuidance,
  handleToggleUnifiedPacer,
  onOpenBreathPacer,
  toggleBed,
  speakBriefing,
  loadLive,
  guard,
  artifactPct,
  journal,
  bandStats,
  liveHrvMarker,
  provenance,
  observedGeoDelta,
  autoLog,
  toggleAutoLog,
  logDisabledReason,
  logEntry,
  ledgerOpen,
  setLedgerOpen,
  settledAvg,
  hrvWindowSampleCount,
  updateGeoHrvNote,
  deleteGeoHrvEntry,
  clearGeoHrvJournal,
  exportCsv,
  confirmClear,
  setConfirmClear,
  panelCls,
  btnIdle,
  btnActive,
  amberBanner,
  roseBanner,
  mutedBanner,
  subTextCls
}) => {
  const sensoryCueEngine = { updateConfig: (p: { masterVolume: number }) => onChangeMasterVolume(p.masterVolume) };
  const hrvWindow = { sampleCount: hrvWindowSampleCount };
  return (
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
                : 'Monotone spline across valid 1-min L1 samples · telemetry gaps remain unbridged · point or touch to inspect values'}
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

        {earthStrip}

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
  );
};
