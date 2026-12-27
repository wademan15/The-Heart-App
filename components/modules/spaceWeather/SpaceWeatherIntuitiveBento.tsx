import React, { useCallback, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Headphones,
  RefreshCw,
  Save,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import type { KpPoint, SolarWindPoint, SpaceWeatherScenario } from '../../../services/spaceWeather';
import type { GeoHrvEntry } from '../../../services/spaceWeatherJournal';
import { kpColorFor } from '../../../services/space_weatherDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { SpaceWeatherObservatory, type LiveHrvMarker, type ObservatoryView } from '../SpaceWeatherObservatory';
import {
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  drawSpaceWeatherDialCanvas,
  type SpaceWeatherIntuitiveSummary,
  type SpaceWeatherLiveCoaching
} from './spaceWeatherIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface SpaceWeatherIntuitiveBentoProps {
  earthStrip: React.ReactNode;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  scenario: SpaceWeatherScenario;
  setScenario: (s: SpaceWeatherScenario) => void;
  view: ObservatoryView;
  setView: (v: ObservatoryView) => void;
  loading: boolean;
  onRefreshLive: () => void;
  simulated: boolean;
  kpHistory: KpPoint[];
  windTrend: SolarWindPoint[];
  journal: GeoHrvEntry[];
  liveHrvMarker: LiveHrvMarker | null;
  kpLabel: string;
  sourceLabel: string;
  canControlPacer: boolean;
  unifiedPacerRunning: boolean;
  recommendedRateBpm: number;
  onToggleUnifiedPacer: () => void;
  canLogJournal: boolean;
  logDisabledReason: string;
  onLogEntry: () => void;
  autoLog: boolean;
  onToggleAutoLog: () => void;
  schumannBedOn: boolean;
  masterMuted: boolean;
  masterVolume: number;
  onToggleBed: () => void;
  onChangeVolume: (vol: number) => void;
  onSpeakBriefing: () => void;
  audioNotice: string | null;
  confirmClear: boolean;
  setConfirmClear: (v: boolean) => void;
  onUpdateNote: (id: string, note: string) => void;
  onDeleteEntry: (id: string) => void;
  onClearJournal: () => void;
  onExportCsv: () => void;
  summary: SpaceWeatherIntuitiveSummary;
  coaching: SpaceWeatherLiveCoaching;
}

const SOURCE_PILLS: Array<{ id: SpaceWeatherScenario; label: string }> = [
  { id: 'LIVE_NOAA', label: 'Live Sky' },
  { id: 'QUIET_MIN', label: 'Calm Demo' },
  { id: 'UNSETTLED', label: 'Restless Demo' },
  { id: 'G2_STORM', label: 'Storm Demo' },
  { id: 'G4_SEVERE', label: 'Big Storm' }
];

const VIEW_PILLS: Array<{ id: ObservatoryView; label: string }> = [
  { id: 'KP', label: '7-Day Outlook' },
  { id: 'WIND', label: 'Solar Wind (2h)' },
  { id: 'HRV', label: 'You vs Sky' }
];

export const SpaceWeatherIntuitiveBento: React.FC<SpaceWeatherIntuitiveBentoProps> = ({
  earthStrip,
  isDarkMode,
  isHidden,
  isPowered,
  scenario,
  setScenario,
  view,
  setView,
  loading,
  onRefreshLive,
  simulated,
  kpHistory,
  windTrend,
  journal,
  liveHrvMarker,
  kpLabel,
  sourceLabel,
  canControlPacer,
  unifiedPacerRunning,
  recommendedRateBpm,
  onToggleUnifiedPacer,
  canLogJournal,
  logDisabledReason,
  onLogEntry,
  autoLog,
  onToggleAutoLog,
  schumannBedOn,
  masterMuted,
  masterVolume,
  onToggleBed,
  onChangeVolume,
  onSpeakBriefing,
  audioNotice,
  confirmClear,
  setConfirmClear,
  onUpdateNote,
  onDeleteEntry,
  onClearJournal,
  onExportCsv,
  summary: liveSummary,
  coaching
}) => {
  const summary = useCalmReadout(liveSummary);
  const [diaryOpen, setDiaryOpen] = useState(false);
  const phaseRef = useRef(0);
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const dialRef = useRef({ summary, isDarkMode });
  dialRef.current = { summary, isDarkMode };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark } = dialRef.current;
    drawSpaceWeatherDialCanvas(ctx, width, height, {
      pct: cur.skyCalmPct,
      caption: cur.dialCaption,
      tierTone: cur.tierTone,
      active: cur.skyCalmPct !== null,
      isDarkMode: dark,
      phaseSec: phaseRef.current
    });
  }, []);

  const pillGroupClass = isDarkMode
    ? 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-700/80 bg-slate-900/70 p-0.5'
    : 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-300 bg-slate-100 p-0.5';

  const activePillClass = isDarkMode
    ? 'bg-teal-500/20 text-teal-200 border border-teal-500/40'
    : 'bg-white text-teal-800 border border-teal-400/70 shadow-2xs';

  const idlePillClass = isDarkMode
    ? 'text-slate-400 hover:text-slate-200 border border-transparent'
    : 'text-slate-600 hover:text-slate-900 border border-transparent';

  const stageTitle =
    view === 'KP'
      ? '7-DAY MAGNETIC SKY & 3-DAY OUTLOOK'
      : view === 'WIND'
        ? 'SOLAR WIND & FIELD (LAST 2 HOURS)'
        : 'YOUR CALM VS MAGNETIC SKY';

  const stageCaption =
    view === 'KP'
      ? 'Solid bars show measured sky activity; outlined bars show NOAA 3-day outlook. 5+ marks a storm.'
      : view === 'WIND'
        ? 'Blank breaks mean the spacecraft had a gap and are never filled in.'
        : 'Compares your saved 2-minute strap calm readings across quiet, active, and stormy days.';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            {canControlPacer && (
              <button data-breath-twin="true"
                type="button"
                onClick={onToggleUnifiedPacer}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  unifiedPacerRunning
                    ? isDarkMode
                      ? 'bg-rose-500/20 border border-rose-500/45 text-rose-200'
                      : 'bg-rose-50 border border-rose-300 text-rose-800'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                }`}
              >
                {unifiedPacerRunning ? <Square size={10} fill="currentColor" /> : <Wind size={12} />}
                <span>
                  {unifiedPacerRunning
                    ? 'Stop Breath Guide'
                    : `Slow Breath (${recommendedRateBpm.toFixed(1)}/m)`}
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={!canLogJournal}
              onClick={onLogEntry}
              title={logDisabledReason}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                isDarkMode
                  ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                  : 'border-cyan-400 bg-cyan-50 text-cyan-900 hover:bg-cyan-100'
              }`}
            >
              <Save size={12} />
              <span>Save Reading</span>
            </button>

            <div role="group" aria-label="Space weather chart view" className={pillGroupClass}>
              {VIEW_PILLS.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={view === opt.id}
                  onClick={() => setView(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    view === opt.id ? activePillClass : idlePillClass
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </>
        }
        controls={
          <>
            <div role="group" aria-label="Space weather data source" className={pillGroupClass}>
              {SOURCE_PILLS.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={scenario === opt.id}
                  onClick={() => setScenario(opt.id)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                    scenario === opt.id ? activePillClass : idlePillClass
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {scenario === 'LIVE_NOAA' && (
              <button
                type="button"
                disabled={loading}
                onClick={onRefreshLive}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap disabled:opacity-45 ${
                  isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
                <span>{loading ? 'Updating...' : 'Update'}</span>
              </button>
            )}
          </>
        }
        utilities={
          <>
            <button
              type="button"
              aria-pressed={autoLog}
              onClick={onToggleAutoLog}
              className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                autoLog
                  ? isDarkMode
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-400 text-emerald-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              Auto-Save {autoLog ? 'On' : 'Off'}
            </button>

            <button
              type="button"
              aria-pressed={schumannBedOn}
              onClick={onToggleBed}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                schumannBedOn && !masterMuted
                  ? isDarkMode
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-amber-50 border-amber-400 text-amber-900'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              {schumannBedOn && !masterMuted ? <VolumeX size={11} /> : <Headphones size={11} />}
              <span>Earth Hum</span>
            </button>

            <button
              type="button"
              onClick={onSpeakBriefing}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                  : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              <Volume2 size={11} />
              <span>Read Summary</span>
            </button>
          </>
        }
      />

      {schumannBedOn && !masterMuted && (
        <div
          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-3 text-xs ${
            isDarkMode ? 'bg-[#0b1220]/90 border-slate-800/80' : 'bg-white border-slate-200'
          }`}
        >
          <span className={subtleText}>Earth Hum Volume (7.83 Hz)</span>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={masterVolume}
              onChange={e => onChangeVolume(parseFloat(e.target.value))}
              aria-label="Earth hum volume"
              className="w-28 accent-amber-500 cursor-pointer"
            />
            <span className={`font-semibold tabular-nums w-9 text-right ${headingText}`}>
              {Math.round(masterVolume * 100)}%
            </span>
          </div>
        </div>
      )}

      {audioNotice && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-1.5 text-xs ${
            isDarkMode ? 'bg-amber-950/30 border-amber-500/35 text-amber-200' : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          {audioNotice}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 items-stretch min-w-0">
        {/* Left Hero Dial Card */}
        <IntuitiveBentoCard
          title="EARTH SKY CALM"
          caption="Combines planetary magnetic quietness and live solar wind steadiness."
          rightHeader={
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                summary.tierTone === 'teal'
                  ? isDarkMode
                    ? 'border-teal-500/40 bg-teal-500/15 text-teal-200'
                    : 'border-teal-500/60 bg-teal-50 text-teal-800'
                  : summary.tierTone === 'rose'
                    ? isDarkMode
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                      : 'border-rose-400 bg-rose-50 text-rose-800'
                    : summary.tierTone === 'amber'
                      ? isDarkMode
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                        : 'border-amber-400 bg-amber-50 text-amber-900'
                      : isDarkMode
                        ? 'border-slate-700 bg-slate-800/70 text-slate-300'
                        : 'border-slate-300 bg-slate-100 text-slate-700'
              }`}
            >
              {summary.tierLabel}
            </span>
          }
          isDarkMode={isDarkMode}
        >
          <div className="h-[184px] sm:h-[200px] w-full relative">
            <CanvasStage
              mode="ondemand"
              redrawKey={`${summary.skyCalmPct}-${summary.dialCaption}-${summary.tierTone}-${isDarkMode}`}
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Earth sky calmness circular gauge"
            />
          </div>

          <div className="flex flex-col gap-2 mt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Solar Wind Calm</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.windCalmPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-sky-400' : 'bg-sky-600'
                  }`}
                  style={{ width: `${summary.windCalmPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Your 2-Min Heart Calm</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.yourCalmPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                  }`}
                  style={{ width: `${summary.yourCalmPct}%` }}
                />
              </div>
            </div>

            <div className="pt-1">
              <SegmentedReserveBar
                pct={summary.skyCalmPct}
                isDarkMode={isDarkMode}
                ariaLabel="Earth sky calmness reserve segments"
              />
            </div>
          </div>
        </IntuitiveBentoCard>

        {/* Right Primary Observatory & Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title={stageTitle}
            caption={stageCaption}
            rightHeader={
              <span className={`text-[11px] font-medium tabular-nums ${subtleText}`}>
                {sourceLabel} · {kpLabel}
              </span>
            }
            isDarkMode={isDarkMode}
          >
            <div className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
              <SpaceWeatherObservatory
                view={view}
                kpHistory={kpHistory}
                windTrend={windTrend}
                journal={journal}
                isDarkMode={isDarkMode}
                isMinimized={isHidden}
                isPowered={isPowered}
                simulated={simulated}
                plain
                lens="INTUITIVE"
                liveHrvPoint={liveHrvMarker}
                heightClass="h-full"
              />
            </div>
          </IntuitiveBentoCard>

          {earthStrip}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="MAGNETIC SKY & SOLAR WIND" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.skyDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.skySub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="YOUR STORM VS QUIET SHIFT" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.shiftDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.shiftSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {/* Collapsible Saved Sky Diary */}
      <div
        className={`rounded-2xl border min-w-0 ${
          isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200/95 shadow-xs'
        }`}
      >
        <button
          type="button"
          onClick={() => setDiaryOpen(v => !v)}
          aria-expanded={diaryOpen}
          className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left"
        >
          <span className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
            Saved Sky Diary ({journal.length})
          </span>
          {diaryOpen ? <ChevronUp size={15} className={subtleText} /> : <ChevronDown size={15} className={subtleText} />}
        </button>

        {diaryOpen && (
          <div className="px-4 pb-3.5 flex flex-col gap-3">
            {journal.length === 0 ? (
              <p className={`text-xs ${subtleText}`}>
                Nothing saved yet. Wait for a 2-minute real-strap reading during Live Sky and tap Save Reading.
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto flex flex-col gap-1.5">
                {[...journal].reverse().slice(0, 60).map(e => (
                  <div
                    key={e.id}
                    className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs px-2.5 py-1.5 rounded-lg border ${innerSurface}`}
                  >
                    <span className={`shrink-0 ${subtleText}`}>
                      {new Date(e.t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="font-semibold shrink-0" style={{ color: kpColorFor(e.kp, isDarkMode) }}>
                      Activity {e.kp.toFixed(1)}
                    </span>
                    <span className={`shrink-0 ${headingText}`}>{e.coherence}% calm</span>
                    <input
                      defaultValue={e.note ?? ''}
                      placeholder="Add a note"
                      onBlur={ev => {
                        if ((ev.target.value || '') !== (e.note ?? '')) {
                          onUpdateNote(e.id, ev.target.value);
                        }
                      }}
                      className={`flex-1 min-w-[110px] bg-transparent border-b text-xs outline-none ${
                        isDarkMode
                          ? 'border-slate-700 text-slate-200 placeholder:text-slate-500'
                          : 'border-slate-300 text-slate-800 placeholder:text-slate-400'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => onDeleteEntry(e.id)}
                      className="text-slate-500 hover:text-rose-500 shrink-0"
                      aria-label="Delete reading"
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
                onClick={onExportCsv}
                className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-lg border text-[11px] disabled:opacity-40 ${
                  isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
                }`}
              >
                <Download size={11} />
                <span>Save Spreadsheet</span>
              </button>

              {journal.length > 0 &&
                (!confirmClear ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className={`h-7 px-2.5 rounded-lg border text-[11px] ${
                      isDarkMode ? 'border-rose-500/35 text-rose-300' : 'border-rose-300 text-rose-700'
                    }`}
                  >
                    Delete All
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onClearJournal}
                      className="h-7 px-2.5 rounded-lg bg-rose-600 text-white text-[11px] font-medium"
                    >
                      Yes, delete all {journal.length}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className={`h-7 px-2 rounded-lg border text-[11px] ${
                        isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
                      }`}
                    >
                      Cancel
                    </button>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
