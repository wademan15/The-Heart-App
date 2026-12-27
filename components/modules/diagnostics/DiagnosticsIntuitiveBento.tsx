import React, { useCallback, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Download,
  FileSpreadsheet,
  Info,
  Lock,
  Search,
  Square,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import type { MbdCplMetrics } from '../../../types';
import type { DiagnosticsSpectrumSummary } from '../../../services/diagnosticsDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { DiagnosticsSpectrogram, type SpectrumPoint } from '../../DiagnosticsSpectrogram';
import {
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  drawDiagnosticsDialCanvas,
  type DiagnosticsIntuitiveSummary,
  type DiagnosticsLiveCoaching
} from './diagnosticsIntuitiveCanvas';
import { decorDt } from '../../../services/motionPreference';

export type IntuitiveDiagCategory =
  | 'all'
  | 'autonomic'
  | 'spectral'
  | 'electrophysiology'
  | 'biomechanics'
  | 'frontier';

export type IntuitiveSpectralView = 'LIVE_PSD' | 'WATERFALL';

export interface IntuitiveDiagRow {
  key: string;
  label: string;
  val: string;
  unit?: string;
  desc: string;
  tone?: 'default' | 'cyan' | 'emerald' | 'amber' | 'violet' | 'rose';
  glossaryId?: string;
  hasGlossary: boolean;
  isWarmup: boolean;
  noSource: boolean;
  status: 'low' | 'typical' | 'high' | 'none';
}

export interface IntuitiveDiagSection {
  id: string;
  title: string;
  rows: IntuitiveDiagRow[];
}

export interface DiagnosticsIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isActiveView: boolean;
  isOffline: boolean;
  isHeld: boolean;
  onToggleHold: () => void;
  spectralView: IntuitiveSpectralView;
  onChangeSpectralView: (v: IntuitiveSpectralView) => void;
  spectrogramResetKey: number;
  visualizerData: SpectrumPoint[];
  mbdCpl?: MbdCplMetrics;
  spectrumSummary: DiagnosticsSpectrumSummary;
  onSpecPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onSpecPointerLeave: () => void;
  drawLiveSpectrum: (ctx: CanvasDrawContext) => void;
  activeCategory: IntuitiveDiagCategory;
  onSelectCategory: (cat: IntuitiveDiagCategory) => void;
  searchQuery: string;
  onChangeSearch: (q: string) => void;
  outOfRangeOnly: boolean;
  onToggleOutOfRangeOnly: () => void;
  outOfRangeCount: number;
  showInactive: boolean;
  onToggleShowInactive: () => void;
  inactiveCount: number;
  filteredSections: IntuitiveDiagSection[];
  totalVisibleMetrics: number;
  onSelectMetricId: (id: string) => void;
  isRecording: boolean;
  onToggleRecording: () => void;
  recordEverySec: number;
  onChangeRecordInterval: (sec: number) => void;
  recordCount: number;
  onExportCsv: () => void;
  onExportJson: () => void;
  onExportRecording: (kind: 'csv' | 'json') => void;
  onClearRecording: () => void;
  copiedJson: boolean;
  onCopyJson: () => void;
  isSpeaking: boolean;
  masterMuted: boolean;
  onSpeakSummary: () => void;
  audioNotice: string | null;
  stageRightCaption: string;
  summary: DiagnosticsIntuitiveSummary;
  coaching: DiagnosticsLiveCoaching;
}

const CATEGORY_PILLS: Array<{ id: IntuitiveDiagCategory; label: string }> = [
  { id: 'all', label: 'All Numbers' },
  { id: 'autonomic', label: 'Calm & Stress' },
  { id: 'spectral', label: 'Rhythm Waves' },
  { id: 'electrophysiology', label: 'Heartbeat' },
  { id: 'biomechanics', label: 'Body & Voice' },
  { id: 'frontier', label: 'Big Ideas' }
];

const toneText = (tone: IntuitiveDiagRow['tone'], isDarkMode: boolean): string => {
  if (tone === 'cyan') return isDarkMode ? 'text-cyan-300' : 'text-cyan-700';
  if (tone === 'emerald') return isDarkMode ? 'text-emerald-300' : 'text-emerald-700';
  if (tone === 'amber') return isDarkMode ? 'text-amber-300' : 'text-amber-700';
  if (tone === 'violet') return isDarkMode ? 'text-violet-300' : 'text-violet-700';
  if (tone === 'rose') return isDarkMode ? 'text-rose-300' : 'text-rose-700';
  return isDarkMode ? 'text-slate-100' : 'text-slate-900';
};

function getTierBadgeClasses(tone: DiagnosticsIntuitiveSummary['tierTone'], isDarkMode: boolean): string {
  if (tone === 'teal') {
    return isDarkMode
      ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
      : 'border-teal-500/45 bg-teal-50 text-teal-800';
  }
  if (tone === 'sky') {
    return isDarkMode
      ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
      : 'border-sky-500/45 bg-sky-50 text-sky-800';
  }
  if (tone === 'amber') {
    return isDarkMode
      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
      : 'border-amber-500/45 bg-amber-50 text-amber-800';
  }
  return isDarkMode
    ? 'border-slate-700 bg-slate-800/70 text-slate-300'
    : 'border-slate-300 bg-slate-100 text-slate-700';
}

export const DiagnosticsIntuitiveBento: React.FC<DiagnosticsIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isActiveView,
  isOffline,
  isHeld,
  onToggleHold,
  spectralView,
  onChangeSpectralView,
  spectrogramResetKey,
  visualizerData,
  mbdCpl,
  spectrumSummary,
  onSpecPointerMove,
  onSpecPointerLeave,
  drawLiveSpectrum,
  activeCategory,
  onSelectCategory,
  searchQuery,
  onChangeSearch,
  outOfRangeOnly,
  onToggleOutOfRangeOnly,
  outOfRangeCount,
  showInactive,
  onToggleShowInactive,
  inactiveCount,
  filteredSections,
  totalVisibleMetrics,
  onSelectMetricId,
  isRecording,
  onToggleRecording,
  recordEverySec,
  onChangeRecordInterval,
  recordCount,
  onExportCsv,
  onExportJson,
  onExportRecording,
  onClearRecording,
  copiedJson,
  onCopyJson,
  isSpeaking,
  masterMuted,
  onSpeakSummary,
  audioNotice,
  stageRightCaption,
  summary: liveSummary,
  coaching
}) => {
  const summary = useCalmReadout(liveSummary);
  const [showRecordDrawer, setShowRecordDrawer] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const phaseRef = useRef(0);
  const { cardSurface, innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const dialRef = useRef({ summary, isDarkMode });
  dialRef.current = { summary, isDarkMode };

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark } = dialRef.current;
    drawDiagnosticsDialCanvas(ctx, width, height, {
      pct: cur.readinessPct,
      caption: cur.dialCaption,
      tierTone: cur.tierTone,
      active: cur.readinessPct !== null,
      isDarkMode: dark,
      phaseSec: phaseRef.current
    });
  }, []);

  const pillBtn = (active: boolean, accent: 'cyan' | 'emerald' | 'amber' | 'rose' = 'cyan') => {
    if (!active) {
      return isDarkMode
        ? 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-600'
        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
    }
    if (accent === 'emerald') {
      return isDarkMode
        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
        : 'border-emerald-500 bg-emerald-50 text-emerald-900';
    }
    if (accent === 'amber') {
      return isDarkMode
        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
        : 'border-amber-500 bg-amber-50 text-amber-900';
    }
    if (accent === 'rose') {
      return isDarkMode
        ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
        : 'border-rose-500 bg-rose-50 text-rose-900';
    }
    return isDarkMode
      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
      : 'border-cyan-500 bg-cyan-50 text-cyan-900';
  };

  const barFill =
    summary.tierTone === 'amber'
      ? isDarkMode ? 'bg-amber-400' : 'bg-amber-500'
      : summary.tierTone === 'sky'
        ? isDarkMode ? 'bg-sky-400' : 'bg-sky-600'
        : isDarkMode ? 'bg-teal-400' : 'bg-teal-600';

  const handleCategoryClick = (cat: IntuitiveDiagCategory) => {
    onSelectCategory(cat);
    setBrowseOpen(true);
  };

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        primary={
          <>
            <button
              type="button"
              onClick={onExportCsv}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                isDarkMode
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              <FileSpreadsheet size={13} />
              Save CSV Snapshot
            </button>

            <button
              type="button"
              onClick={onToggleHold}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${pillBtn(isHeld, 'amber')}`}
            >
              {isHeld ? <Lock size={12} /> : <Unlock size={12} />}
              {isHeld ? 'Live Updates' : 'Hold Numbers'}
            </button>

            <div
              role="group"
              aria-label="Rhythm wave view switcher"
              className={`inline-flex flex-wrap max-w-full items-center gap-1 rounded-xl border p-0.5 ${
                isDarkMode ? 'border-slate-800 bg-slate-950/70' : 'border-slate-200 bg-slate-100'
              }`}
            >
              {(
                [
                  { id: 'LIVE_PSD', label: 'Live Wave Spectrum' },
                  { id: 'WATERFALL', label: 'Rhythm Waterfall' }
                ] as Array<{ id: IntuitiveSpectralView; label: string }>
              ).map(opt => {
                const active = spectralView === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeSpectralView(opt.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? isDarkMode
                          ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/45'
                          : 'bg-white text-cyan-900 border border-cyan-400 shadow-xs'
                        : isDarkMode
                          ? 'text-slate-400 hover:text-slate-200 border border-transparent'
                          : 'text-slate-600 hover:text-slate-900 border border-transparent'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </>
        }
        controls={
          <div
            role="group"
            aria-label="Reading category filter"
            className={`inline-flex flex-wrap max-w-full items-center gap-1 rounded-xl border p-0.5 ${
              isDarkMode ? 'border-slate-800 bg-slate-950/70' : 'border-slate-200 bg-slate-100'
            }`}
          >
            {CATEGORY_PILLS.map(cat => {
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleCategoryClick(cat.id)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? isDarkMode
                        ? 'bg-teal-500/20 text-teal-200 border border-teal-500/45'
                        : 'bg-white text-teal-900 border border-teal-400 shadow-xs'
                      : isDarkMode
                        ? 'text-slate-400 hover:text-slate-200 border border-transparent'
                        : 'text-slate-600 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        }
        utilities={
          <>
            <button
              type="button"
              aria-expanded={showRecordDrawer}
              onClick={() => setShowRecordDrawer(v => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${pillBtn(showRecordDrawer || isRecording, 'rose')}`}
            >
              {isRecording ? <Square size={11} /> : <Circle size={11} />}
              {isRecording ? `Recording (${recordCount})` : 'Record Session'}
            </button>
            <button
              type="button"
              onClick={onCopyJson}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${pillBtn(copiedJson, 'emerald')}`}
            >
              {copiedJson ? <Check size={12} /> : <Copy size={12} />}
              {copiedJson ? 'Copied' : 'Copy Data'}
            </button>
            <button
              type="button"
              onClick={onSpeakSummary}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${pillBtn(isSpeaking, masterMuted ? 'amber' : 'cyan')}`}
            >
              {masterMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
              {isSpeaking ? 'Stop Voice' : masterMuted ? 'Muted' : 'Read Summary'}
            </button>
          </>
        }
        coaching={{
          text: audioNotice ?? coaching.text,
          tone: audioNotice ? 'amber' : coaching.tone
        }}
      />

      {showRecordDrawer && (
        <div className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs min-w-0 ${cardSurface}`}>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onToggleRecording}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap ${pillBtn(isRecording, 'rose')}`}
            >
              {isRecording ? <Square size={11} /> : <Circle size={11} />}
              {isRecording ? 'Stop Recording' : 'Start Recording'}
            </button>

            <div
              role="group"
              aria-label="Recording interval"
              className={`inline-flex flex-wrap max-w-full items-center gap-1 rounded-xl border p-0.5 ${
                isDarkMode ? 'border-slate-800 bg-slate-950/70' : 'border-slate-200 bg-slate-100'
              }`}
            >
              {[5, 15, 60].map(sec => (
                <button
                  key={sec}
                  type="button"
                  aria-pressed={recordEverySec === sec}
                  onClick={() => onChangeRecordInterval(sec)}
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-mono ${
                    recordEverySec === sec
                      ? isDarkMode
                        ? 'bg-rose-500/20 text-rose-200 border border-rose-500/45'
                        : 'bg-white text-rose-900 border border-rose-400'
                      : isDarkMode
                        ? 'text-slate-400 border border-transparent'
                        : 'text-slate-600 border border-transparent'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>

            <span className={`font-mono text-[11px] tabular-nums ${subtleText}`}>
              {recordCount} saved
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={recordCount === 0}
              onClick={() => onExportRecording('csv')}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium disabled:opacity-45 ${pillBtn(false)}`}
            >
              <FileSpreadsheet size={11} />
              Save Session CSV
            </button>
            <button
              type="button"
              disabled={recordCount === 0}
              onClick={() => onExportRecording('json')}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium disabled:opacity-45 ${pillBtn(false)}`}
            >
              <Download size={11} />
              Save Session JSON
            </button>
            <button
              type="button"
              onClick={onExportJson}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${pillBtn(false)}`}
            >
              <Download size={11} />
              Save Snapshot JSON
            </button>
            <button
              type="button"
              disabled={recordCount === 0 || isRecording}
              onClick={onClearRecording}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium disabled:opacity-45 ${pillBtn(false)}`}
            >
              <Trash2 size={11} />
              Clear
            </button>
          </div>
        </div>
      )}

      {/* 2-Column Responsive Bento Grid (breaks at md: 768px per LM-006) */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,330px)_minmax(0,1fr)] gap-3.5 items-stretch min-w-0">
        <IntuitiveBentoCard
          title="Data & Signal Readiness"
          caption="Tracks signal cleanliness and how many background calculations have finished warming up."
          isDarkMode={isDarkMode}
          rightHeader={
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${getTierBadgeClasses(summary.tierTone, isDarkMode)}`}
            >
              {summary.tierLabel}
            </span>
          }
        >
          <div className="relative w-full h-[184px] sm:h-[200px]">
            <CanvasStage
              onDraw={drawDial}
              mode="continuous"
              maxFps={30}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={`Data readiness dial: ${summary.readinessPct !== null ? `${summary.readinessPct}%` : 'offline'} ${summary.dialCaption}`}
            />
          </div>

          <div className="flex flex-col gap-2.5 pt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Signal Cleanliness</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.cleanPct}%</span>
              </div>
              <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${barFill}`}
                  style={{ width: `${summary.cleanPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={subtleText}>Readings Unlocked</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.unlockedPct}%</span>
              </div>
              <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${barFill}`}
                  style={{ width: `${summary.unlockedPct}%` }}
                />
              </div>
            </div>

            <SegmentedReserveBar
              pct={summary.readinessPct}
              isDarkMode={isDarkMode}
              ariaLabel="Data readiness segments"
            />
          </div>
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title={spectralView === 'LIVE_PSD' ? 'Live Rhythm Wave Spectrum' : 'Rhythm Wave Waterfall'}
            caption="Shows how your heartbeat variation spreads across slow drift, the 10-second calm wave, and breathing."
            isDarkMode={isDarkMode}
            className="flex-1"
            rightHeader={
              <span className={`text-[11px] font-mono tabular-nums ${subtleText}`}>
                {stageRightCaption}
              </span>
            }
          >
            {spectralView === 'LIVE_PSD' ? (
              <div
                className={`relative w-full h-[212px] sm:h-[232px] rounded-xl border overflow-hidden cursor-crosshair select-none ${innerSurface}`}
                onPointerMove={onSpecPointerMove}
                onPointerLeave={onSpecPointerLeave}
              >
                <CanvasStage
                  mode="continuous"
                  maxFps={60}
                  onDraw={drawLiveSpectrum}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Live rhythm wave spectrum"
                />
              </div>
            ) : (
              <DiagnosticsSpectrogram
                key={`diag-int-spec-${spectrogramResetKey}`}
                spectrum={visualizerData}
                mbdCpl={mbdCpl}
                isDarkMode={isDarkMode}
                isActive={isActiveView}
                isMinimized={isHidden}
                isPowered={isPowered}
                heightClass="h-[212px] sm:h-[232px]"
                plain
              />
            )}

            {!isOffline && spectrumSummary.ready ? (
              <div className="flex flex-col gap-1.5 pt-0.5">
                <div className={`flex h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div style={{ width: `${spectrumSummary.vlfPct}%` }} className="bg-slate-400" />
                  <div style={{ width: `${spectrumSummary.lfPct}%` }} className="bg-amber-400" />
                  <div style={{ width: `${spectrumSummary.hfPct}%` }} className="bg-cyan-400" />
                </div>
                <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${subtleText}`}>
                  <span>Slow Drift {spectrumSummary.vlfPct.toFixed(0)}%</span>
                  <span className={isDarkMode ? 'text-amber-300' : 'text-amber-700'}>
                    10s Wave {spectrumSummary.lfPct.toFixed(0)}%
                  </span>
                  <span className={isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}>
                    Breath {spectrumSummary.hfPct.toFixed(0)}%
                  </span>
                </div>
              </div>
            ) : (
              <div className={`text-[11px] ${subtleText}`}>
                {isOffline
                  ? 'Connect your strap or start Demo to see live rhythm waves.'
                  : 'Gathering heartbeats to fill in the wave share bar.'}
              </div>
            )}
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <IntuitiveBentoCard title="Core Heart Snapshot" isDarkMode={isDarkMode}>
              <div className={`text-xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.snapshotDisplay}
              </div>
              <div className={`text-[11px] leading-snug ${subtleText}`}>
                {summary.snapshotSub}
              </div>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="Active Readings & Ranges" isDarkMode={isDarkMode}>
              <div className={`text-xl font-bold tabular-nums leading-tight ${headingText}`}>
                {summary.readingsDisplay}
              </div>
              <div className={`text-[11px] leading-snug ${subtleText}`}>
                {summary.readingsSub}
              </div>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>

      {/* Collapsible Searchable Background Numbers Drawer */}
      <div className={`rounded-2xl border min-w-0 ${cardSurface}`}>
        <button
          type="button"
          aria-expanded={browseOpen}
          onClick={() => setBrowseOpen(v => !v)}
          className={`w-full flex items-center justify-between gap-2 px-4 py-3 text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}
        >
          <span className="inline-flex items-center gap-2">
            <Search size={13} />
            Browse All Background Numbers ({totalVisibleMetrics})
          </span>
          {browseOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {browseOpen && (
          <div className={`px-4 pb-4 pt-3 border-t flex flex-col gap-3 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[180px] max-w-sm">
                <Search
                  size={13}
                  className={`absolute left-2.5 top-1/2 -translate-y-1/2 ${subtleText}`}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => onChangeSearch(e.target.value)}
                  placeholder="Search readings..."
                  className={`w-full pl-8 pr-7 py-1.5 rounded-xl text-xs border outline-none ${
                    isDarkMode
                      ? 'bg-slate-950 border-slate-800 text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/60'
                      : 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-cyan-600'
                  }`}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onChangeSearch('')}
                    aria-label="Clear search"
                    className={`absolute right-2 top-1/2 -translate-y-1/2 ${subtleText}`}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleOutOfRangeOnly}
                  className={`rounded-xl border px-2.5 py-1 text-[11px] font-medium ${pillBtn(outOfRangeOnly, 'amber')}`}
                >
                  Unusual Only ({outOfRangeCount})
                </button>
                <button
                  type="button"
                  onClick={onToggleShowInactive}
                  className={`rounded-xl border px-2.5 py-1 text-[11px] font-medium ${pillBtn(showInactive, 'cyan')}`}
                >
                  {showInactive ? `Showing Inactive (${inactiveCount})` : `Show Inactive (${inactiveCount})`}
                </button>
                <button
                  type="button"
                  onClick={onExportJson}
                  className={`rounded-xl border px-2.5 py-1 text-[11px] font-medium ${pillBtn(false)}`}
                >
                  Save JSON
                </button>
              </div>
            </div>

            {filteredSections.length === 0 ? (
              <div className={`rounded-xl border p-6 text-center text-xs ${innerSurface} ${subtleText}`}>
                {searchQuery
                  ? `No readings match "${searchQuery}".`
                  : isOffline
                    ? 'Connect your strap or start Demo mode to populate background readings.'
                    : 'No readings match your current filter.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
                {filteredSections.map(section => (
                  <div
                    key={section.id}
                    className={`rounded-xl border p-3 flex flex-col gap-1 min-w-0 ${innerSurface}`}
                  >
                    <div className={`flex items-center justify-between gap-2 pb-1.5 mb-0.5 border-b ${
                      isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
                    }`}>
                      <span className={`text-[11px] font-semibold uppercase tracking-wider ${headingText}`}>
                        {section.title}
                      </span>
                      <span className={`text-[10px] font-mono tabular-nums ${subtleText}`}>
                        {section.rows.length}
                      </span>
                    </div>

                    {section.rows.map(row => (
                      <div
                        key={row.key}
                        onClick={() => {
                          if (row.hasGlossary && row.glossaryId) onSelectMetricId(row.glossaryId);
                        }}
                        className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5 px-1.5 rounded-lg border-b last:border-b-0 ${
                          row.noSource ? 'opacity-50' : ''
                        } ${isDarkMode ? 'border-slate-800/50' : 'border-slate-200/70'} ${
                          row.hasGlossary
                            ? isDarkMode
                              ? 'cursor-pointer hover:bg-slate-800/50'
                              : 'cursor-pointer hover:bg-slate-100'
                            : ''
                        }`}
                      >
                        <div className="min-w-[140px] flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className={`text-xs font-medium ${headingText}`}>{row.label}</span>
                            {row.hasGlossary && <Info size={11} className={`${subtleText} shrink-0`} />}
                          </div>
                          <div className={`text-[10px] leading-snug ${subtleText}`}>{row.desc}</div>
                        </div>

                        <div className="flex flex-wrap items-baseline justify-end gap-1.5 font-mono tabular-nums">
                          <span className={`text-xs font-bold ${toneText(row.tone, isDarkMode)}`}>
                            {row.val}
                          </span>
                          {row.unit && <span className={`text-[10px] ${subtleText}`}>{row.unit}</span>}
                          {row.isWarmup ? (
                            <span className={`px-1.5 py-px rounded text-[9px] uppercase border ${
                              isDarkMode ? 'border-sky-500/35 text-sky-300' : 'border-sky-300 text-sky-700'
                            }`}>
                              warming up
                            </span>
                          ) : row.status !== 'none' ? (
                            <span className={`px-1.5 py-px rounded text-[9px] uppercase border ${
                              row.status === 'typical'
                                ? isDarkMode ? 'border-emerald-500/30 text-emerald-300' : 'border-emerald-300 text-emerald-700'
                                : isDarkMode ? 'border-amber-500/40 text-amber-300' : 'border-amber-300 text-amber-800'
                            }`}>
                              {row.status === 'typical' ? 'usual' : 'outside usual'}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
