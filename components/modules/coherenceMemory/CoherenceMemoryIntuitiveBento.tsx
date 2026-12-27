import React, { useCallback, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  FileSpreadsheet,
  ImageDown,
  NotebookPen,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import {
  CIRCADIAN_BUCKET_META,
  SESSION_CONTEXT_TAGS,
  type CircadianBucket,
  type CoherenceSessionRecord,
  type SessionContextTag
} from '../../../services/coherenceMemory';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import {
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  drawCalmJournalDialCanvas,
  type CalmJournalIntuitiveSummary,
  type CalmJournalLiveCoaching,
  type CalmJournalStageView
} from './coherenceMemoryIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export interface CoherenceMemoryIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  stageView: CalmJournalStageView;
  setStageView: (v: CalmJournalStageView) => void;
  filterBucket: 'ALL' | CircadianBucket;
  setFilterBucket: (b: 'ALL' | CircadianBucket) => void;
  currentBucketLabel: string;
  captureSettled: boolean;
  onToggleCaptureSettled: () => void;
  autoIntervalMin: 0 | 3 | 5 | 10;
  onCycleAutoInterval: () => void;
  audioCuesEnabled: boolean;
  masterMuted: boolean;
  onToggleAudioCues: () => void;
  canPersistSnapshot: boolean;
  recordDisabledTitle?: string;
  onRecordSnapshot: () => void;
  actionCadenceBpm: number;
  inhaleSec: number;
  exhaleSec: number;
  onApplyCadence: (cadenceBpm: number, inhaleSec: number, exhaleSec: number) => void;
  selectedTag: SessionContextTag | undefined;
  setSelectedTag: React.Dispatch<React.SetStateAction<SessionContextTag | undefined>>;
  draftNote: string;
  setDraftNote: (v: string) => void;
  statusMessage: string | null;
  inspectorText: string;
  records: CoherenceSessionRecord[];
  filteredLedgerNewest: CoherenceSessionRecord[];
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  editingNoteText: string;
  setEditingNoteText: (v: string) => void;
  confirmClear: boolean;
  setConfirmClear: (v: boolean) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onExportPngCard: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onImportJson: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSaveEditedNote: (id: string) => void;
  onDeleteRow: (id: string) => void;
  onConfirmClearAll: () => void;
  onStagePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onStagePointerLeave: () => void;
  onStageClick: (e: React.MouseEvent<HTMLDivElement>) => void;
  drawStage: (ctx: CanvasDrawContext) => void;
  stageRedrawKey: string;
  summary: CalmJournalIntuitiveSummary;
  coaching: CalmJournalLiveCoaching;
}

const BUCKET_FILTERS: Array<{ id: 'ALL' | CircadianBucket; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'MORNING', label: 'Morn' },
  { id: 'AFTERNOON', label: 'Aftn' },
  { id: 'EVENING', label: 'Eve' },
  { id: 'NIGHT', label: 'Night' }
];

const formatShortDateTime = (ts: number): string =>
  new Date(ts).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

export const CoherenceMemoryIntuitiveBento: React.FC<CoherenceMemoryIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  stageView,
  setStageView,
  filterBucket,
  setFilterBucket,
  currentBucketLabel,
  captureSettled,
  onToggleCaptureSettled,
  autoIntervalMin,
  onCycleAutoInterval,
  audioCuesEnabled,
  masterMuted,
  onToggleAudioCues,
  canPersistSnapshot,
  recordDisabledTitle,
  onRecordSnapshot,
  actionCadenceBpm,
  inhaleSec,
  exhaleSec,
  onApplyCadence,
  selectedTag,
  setSelectedTag,
  draftNote,
  setDraftNote,
  statusMessage,
  inspectorText,
  records,
  filteredLedgerNewest,
  editingId,
  setEditingId,
  editingNoteText,
  setEditingNoteText,
  confirmClear,
  setConfirmClear,
  fileInputRef,
  onExportPngCard,
  onExportCsv,
  onExportJson,
  onImportJson,
  onSaveEditedNote,
  onDeleteRow,
  onConfirmClearAll,
  onStagePointerMove,
  onStagePointerLeave,
  onStageClick,
  drawStage,
  stageRedrawKey,
  summary: liveSummary,
  coaching
}) => {
  const summary = useCalmReadout(liveSummary);
  const [showNoteDrawer, setShowNoteDrawer] = useState(false);
  const [showLedger, setShowLedger] = useState(false);
  const phaseRef = useRef(0);
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const dialRef = useRef({ summary, isDarkMode });
  dialRef.current = { summary, isDarkMode };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark } = dialRef.current;
    drawCalmJournalDialCanvas(ctx, width, height, {
      pct: cur.settledCalmPct,
      caption: cur.dialCaption,
      tierTone: cur.tierTone,
      active: cur.settledCalmPct !== null,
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
    stageView === 'TREND'
      ? 'SAVED CALM PROGRESS CURVE'
      : stageView === 'CIRCADIAN'
        ? 'TIME-OF-DAY NORMAL RANGE'
        : 'BREATHING SWEET-SPOT MAP';

  const stageCaption =
    stageView === 'TREND'
      ? 'Smooth curve of your saved calm snapshots over time.'
      : stageView === 'CIRCADIAN'
        ? `Compares morning, afternoon, evening, and night (${currentBucketLabel} active).`
        : 'Click any bar to load that breathing pace into your breath guide.';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json"
        onChange={onImportJson}
        className="hidden"
      />
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            <button
              type="button"
              disabled={!canPersistSnapshot}
              onClick={onRecordSnapshot}
              title={recordDisabledTitle}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Save size={12} />
              <span>Log Calm Snapshot</span>
            </button>

            <button
              type="button"
              onClick={() => onApplyCadence(actionCadenceBpm, inhaleSec, exhaleSec)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                isDarkMode
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
              }`}
            >
              <Sparkles size={12} />
              <span>Use {actionCadenceBpm.toFixed(1)}/min Pace</span>
            </button>

            <div role="group" aria-label="Calm journal chart view" className={pillGroupClass}>
              {(
                [
                  { id: 'TREND', label: 'Progress Curve' },
                  { id: 'CIRCADIAN', label: 'Time of Day' },
                  { id: 'CADENCE', label: 'Best Pace Map' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={stageView === opt.id}
                  onClick={() => setStageView(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    stageView === opt.id ? activePillClass : idlePillClass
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
            {stageView === 'TREND' && (
              <div role="group" aria-label="Filter by time of day" className={pillGroupClass}>
                {BUCKET_FILTERS.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={filterBucket === opt.id}
                    onClick={() => setFilterBucket(opt.id)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                      filterBucket === opt.id ? activePillClass : idlePillClass
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              aria-pressed={captureSettled}
              onClick={onToggleCaptureSettled}
              className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                captureSettled
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              {captureSettled ? '15s Smoothed' : 'Instant Snapshot'}
            </button>

            <button
              type="button"
              onClick={onCycleAutoInterval}
              className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                autoIntervalMin > 0
                  ? isDarkMode
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-400 text-emerald-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              Auto-Save: {autoIntervalMin === 0 ? 'Off' : `${autoIntervalMin}m`}
            </button>
          </>
        }
        utilities={
          <>
            <button
              type="button"
              onClick={() => setShowNoteDrawer(v => !v)}
              aria-expanded={showNoteDrawer}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                showNoteDrawer || selectedTag || draftNote
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              <NotebookPen size={11} />
              <span>Add Note</span>
            </button>

            <button
              type="button"
              aria-pressed={audioCuesEnabled && !masterMuted}
              onClick={onToggleAudioCues}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                audioCuesEnabled && !masterMuted
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300'
                    : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              {audioCuesEnabled && !masterMuted ? <Bell size={11} /> : <BellOff size={11} />}
              <span>Chime</span>
            </button>

            <button
              type="button"
              onClick={onExportPngCard}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                  : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              <ImageDown size={11} />
              <span>Share Card</span>
            </button>

            <button
              type="button"
              disabled={records.length === 0}
              onClick={onExportCsv}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap disabled:opacity-40 ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                  : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              <FileSpreadsheet size={11} />
              <span>CSV</span>
            </button>

            <button
              type="button"
              disabled={records.length === 0}
              onClick={onExportJson}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap disabled:opacity-40 ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                  : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              <Download size={11} />
              <span>JSON</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                  : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              <Upload size={11} />
              <span>Import</span>
            </button>
          </>
        }
      />

      {showNoteDrawer && (
        <div
          className={`rounded-2xl border p-3 flex flex-wrap items-center gap-2 text-xs ${
            isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200 shadow-xs'
          }`}
        >
          <div className="flex flex-wrap items-center gap-1">
            {SESSION_CONTEXT_TAGS.map(tag => {
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(prev => (prev === tag ? undefined : tag))}
                  className={`px-2 py-1 rounded-lg text-[11px] border whitespace-nowrap ${
                    active ? activePillClass : idlePillClass
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
          <input
            type="text"
            value={draftNote}
            onChange={e => setDraftNote(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && canPersistSnapshot) onRecordSnapshot();
            }}
            maxLength={140}
            placeholder="Add a short note (e.g. quiet morning, after walk)..."
            className={`flex-1 min-w-[180px] h-8 px-2.5 rounded-lg border text-xs bg-transparent outline-none ${
              isDarkMode
                ? 'border-slate-700 text-slate-100 placeholder:text-slate-500'
                : 'border-slate-300 text-slate-900 placeholder:text-slate-400'
            }`}
          />
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-1.5 text-xs ${
            isDarkMode
              ? 'bg-emerald-950/30 border-emerald-500/35 text-emerald-200'
              : 'bg-emerald-50 border-emerald-300 text-emerald-900'
          }`}
        >
          {statusMessage}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 items-stretch min-w-0">
        {/* Left Hero Dial Card */}
        <IntuitiveBentoCard
          title="TODAY VS YOUR NORMAL"
          caption="Compares your live or latest calm reading against your saved personal baseline."
          rightHeader={
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                summary.tierTone === 'teal'
                  ? isDarkMode
                    ? 'border-teal-500/40 bg-teal-500/15 text-teal-200'
                    : 'border-teal-500/60 bg-teal-50 text-teal-800'
                  : summary.tierTone === 'sky'
                    ? isDarkMode
                      ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                      : 'border-sky-400 bg-sky-50 text-sky-900'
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
              redrawKey={`${summary.settledCalmPct}-${summary.dialCaption}-${summary.tierTone}-${isDarkMode}`}
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Settled calm score circular gauge"
            />
          </div>

          <div className="flex flex-col gap-2 mt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>vs. {currentBucketLabel} Normal</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.normalMatchPct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-sky-400' : 'bg-sky-600'
                  }`}
                  style={{ width: `${summary.normalMatchPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Sweet-Spot Confidence</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.paceConfidencePct}%</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
                  }`}
                  style={{ width: `${summary.paceConfidencePct}%` }}
                />
              </div>
            </div>

            <div className="pt-1">
              <SegmentedReserveBar
                pct={summary.settledCalmPct}
                isDarkMode={isDarkMode}
                ariaLabel="Calm journal baseline reserve segments"
              />
            </div>
          </div>
        </IntuitiveBentoCard>

        {/* Right Stage & Twin Tiles */}
        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title={stageTitle}
            caption={stageCaption}
            rightHeader={
              <span className={`text-[11px] font-medium tabular-nums ${subtleText}`}>
                {records.length} snapshot{records.length === 1 ? '' : 's'}
              </span>
            }
            isDarkMode={isDarkMode}
          >
            <div
              className={`h-[212px] sm:h-[232px] w-full relative rounded-xl border overflow-hidden ${innerSurface} ${
                stageView === 'CADENCE' ? 'cursor-pointer' : 'cursor-crosshair'
              }`}
              onPointerMove={onStagePointerMove}
              onPointerLeave={onStagePointerLeave}
              onClick={onStageClick}
            >
              <CanvasStage
                onDraw={drawStage}
                mode="continuous"
                maxFps={60}
                redrawKey={stageRedrawKey}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Calm journal progress and baseline chart"
              />
            </div>
            <div className={`text-[11px] leading-snug min-h-[32px] pt-0.5 ${subtleText}`}>{inspectorText}</div>
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="YOUR SWEET-SPOT PACE" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.paceDisplay.replace(' breaths/min', '')}
                {summary.paceDisplay.endsWith(' breaths/min') && (
                  <span className="text-sm font-semibold"> breaths/min</span>
                )}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.paceSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="JOURNAL & BEST TIME" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.journalDisplay}
              </div>
              <p className={`text-xs leading-snug ${subtleText}`}>{summary.journalSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {/* Collapsible Saved Journal Entries & Portability */}
      <div
        className={`rounded-2xl border min-w-0 ${
          isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200/95 shadow-xs'
        }`}
      >
        <button
          type="button"
          onClick={() => setShowLedger(v => !v)}
          aria-expanded={showLedger}
          className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left"
        >
          <span className={`text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
            Saved Journal Entries ({records.length})
          </span>
          {showLedger ? <ChevronUp size={15} className={subtleText} /> : <ChevronDown size={15} className={subtleText} />}
        </button>

        {showLedger && (
          <div className="px-4 pb-3.5 flex flex-col gap-3">
            {filteredLedgerNewest.length === 0 ? (
              <p className={`text-xs ${subtleText}`}>
                Nothing saved here yet. Connect your chest strap and tap Log Calm Snapshot after settling.
              </p>
            ) : (
              <div className={`max-h-60 overflow-y-auto divide-y ${isDarkMode ? 'divide-slate-800/60' : 'divide-slate-200'}`}>
                {filteredLedgerNewest.slice(0, 40).map(rec => {
                  const isEditing = editingId === rec.id;
                  return (
                    <div key={rec.id} className="py-2 flex flex-col gap-1.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={headingText}>{formatShortDateTime(rec.timestamp)}</span>
                          <span className={subtleText}>{CIRCADIAN_BUCKET_META[rec.circadianBucket].shortLabel}</span>
                          {rec.tag && (
                            <span className={isDarkMode ? 'text-teal-300' : 'text-teal-700'}>{rec.tag}</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 tabular-nums">
                          <span className={`font-semibold ${isDarkMode ? 'text-emerald-300' : 'text-emerald-700'}`}>
                            {Math.round(rec.coherenceScore)}% calm
                          </span>
                          <span className={subtleText}>
                            {Math.round(rec.bpm)} bpm
                          </span>
                          <span className={subtleText}>
                            {rec.breathCadenceBpm !== null ? `${rec.breathCadenceBpm.toFixed(1)}/min` : 'Natural'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(rec.id);
                              setEditingNoteText(rec.note || '');
                            }}
                            className={subtleText}
                            aria-label="Edit note"
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteRow(rec.id)}
                            className="text-slate-500 hover:text-rose-500"
                            aria-label="Delete snapshot"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            value={editingNoteText}
                            onChange={e => setEditingNoteText(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') onSaveEditedNote(rec.id);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            maxLength={200}
                            autoFocus
                            className={`flex-1 min-w-[140px] h-7 px-2 rounded-lg border text-xs bg-transparent outline-none ${
                              isDarkMode ? 'border-slate-700 text-slate-100' : 'border-slate-300 text-slate-900'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => onSaveEditedNote(rec.id)}
                            className="h-7 px-2 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <Check size={11} />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className={`h-7 px-2 rounded-lg border text-[11px] ${
                              isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
                            }`}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ) : (
                        rec.note && <p className={`text-[11px] ${subtleText}`}>{rec.note}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={records.length === 0}
                  onClick={onExportCsv}
                  className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-lg border text-[11px] disabled:opacity-40 ${
                    isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
                  }`}
                >
                  <FileSpreadsheet size={11} />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  disabled={records.length === 0}
                  onClick={onExportJson}
                  className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-lg border text-[11px] disabled:opacity-40 ${
                    isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
                  }`}
                >
                  <Download size={11} />
                  <span>JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-lg border text-[11px] ${
                    isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
                  }`}
                >
                  <Upload size={11} />
                  <span>Import</span>
                </button>
              </div>

              {records.length > 0 &&
                (confirmClear ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onConfirmClearAll}
                      className="h-7 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium"
                    >
                      Yes, delete all {records.length}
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
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-lg border text-[11px] ${
                      isDarkMode ? 'border-rose-500/35 text-rose-300' : 'border-rose-300 text-rose-700'
                    }`}
                  >
                    <Trash2 size={11} />
                    <span>Clear All</span>
                  </button>
                ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
