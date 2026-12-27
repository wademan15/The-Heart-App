import React from 'react';
import { ArrowLeft, Headphones, LayoutGrid, Rows3, Search, VolumeX } from 'lucide-react';
import { CHAPTER_META, MODULE_MAP } from '../../config/moduleCatalog';
import { INSTRUMENT_MAP, LAB_INSTRUMENT_COUNT, LAB_SUITE_COUNT } from '../../config/instrumentMap';
import { type ConsolidatedSuiteId } from '../../services/engineCapabilities';
import { moduleAudioEngine, type ModuleAudioState } from '../../services/moduleAudioEngine';
import {
  SuiteHeaderActionsSlotContext,
  SuiteHeaderReadoutSlotContext,
  SuiteHeaderTitleSlotContext,
  SuitePageContext
} from '../ModuleWrapper';
import type { ScienceLens } from '../shared/DualLensCard';
import { useCalmReadout } from '../../hooks/useCalmReadout';

/**
 * Lab answers one question: which instrument do I want?
 *  - Suites: the ten suites, each opening as one page with its instruments as tabs.
 *  - All instruments: every instrument on one long page, grouped by chapter.
 * An open instrument has one title row, like Home: Back, its name (which opens the list of
 * its suite), one live number, and its controls. The live picture comes right after.
 */
export type LabSubView = 'suites' | 'all44';

export interface LabHubViewProps {
  selectedSuiteId: ConsolidatedSuiteId | null;
  onSelectSuite: (id: ConsolidatedSuiteId | null) => void;
  labSubView: LabSubView;
  onChangeLabSubView: (v: LabSubView) => void;
  globalLens: ScienceLens;
  isDarkMode: boolean;
  primaryColor: string;
  onOpenSearch: () => void;
  gridMode: 'bento' | 'stack';
  onToggleGridMode: () => void;
  activeModuleIds: string[];
  suiteMetrics?: Partial<Record<ConsolidatedSuiteId, string>>;
  renderSuite: (id: ConsolidatedSuiteId) => React.ReactNode;
  renderAll44: () => React.ReactNode;
  onJumpToChapterModule: (moduleId: string) => void;
}

export const LabHubView: React.FC<LabHubViewProps> = ({
  selectedSuiteId,
  onSelectSuite,
  labSubView,
  onChangeLabSubView,
  globalLens,
  isDarkMode,
  primaryColor,
  onOpenSearch,
  gridMode,
  onToggleGridMode,
  activeModuleIds,
  suiteMetrics: liveSuiteMetrics = {},
  renderSuite,
  renderAll44,
  onJumpToChapterModule
}) => {
  const isIntuitive = globalLens === 'INTUITIVE';
  const suiteMetrics = useCalmReadout(liveSuiteMetrics);
  const [audioState, setAudioState] = React.useState<ModuleAudioState>(() => moduleAudioEngine.getState());
  const [titleSlot, setTitleSlot] = React.useState<HTMLDivElement | null>(null);
  const [readoutSlot, setReadoutSlot] = React.useState<HTMLDivElement | null>(null);
  const [actionsSlot, setActionsSlot] = React.useState<HTMLDivElement | null>(null);

  React.useEffect(() => moduleAudioEngine.subscribe(setAudioState), []);

  const surfaceCls = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.80)]';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const titleCls = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const btnCls = isDarkMode
    ? 'border-slate-800 bg-slate-900/75 text-slate-300 hover:text-white hover:border-slate-700'
    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300';

  if (selectedSuiteId) {
    const suite = INSTRUMENT_MAP.find(s => s.id === selectedSuiteId);
    const displayTitle = suite ? (isIntuitive ? suite.intuitiveTitle : suite.title) : selectedSuiteId;

    return (
      <div className="max-w-[1320px] w-full mx-auto min-w-0">
        <h1 className="sr-only">{displayTitle}</h1>
        <div className={`rounded-2xl border overflow-hidden min-w-0 ${surfaceCls}`}>
          <div
            data-instrument-title-row="true"
            className="flex items-center gap-2 sm:gap-3 px-2 sm:px-3 py-1.5 sm:py-2 border-b border-[rgb(var(--ht-border-rgb)/0.55)] min-w-0"
          >
            <button
              type="button"
              onClick={() => onSelectSuite(null)}
              aria-label="Back to Lab"
              title="Back to Lab"
              className={`h-10 w-10 rounded-lg border inline-flex items-center justify-center shrink-0 transition-colors ${btnCls}`}
            >
              <ArrowLeft size={15} />
            </button>

            <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-3">
              <div ref={setTitleSlot} data-instrument-title-slot="true" className="min-w-0 flex" />
              <div
                ref={setReadoutSlot}
                data-instrument-readout-slot="true"
                className="min-w-0 overflow-hidden empty:hidden flex items-center gap-2.5 max-sm:-mt-1 max-sm:pb-1"
              />
            </div>

            <div ref={setActionsSlot} data-instrument-actions-slot="true" className="flex items-center gap-1.5 shrink-0" />
          </div>

          <SuitePageContext.Provider value={true}>
            <SuiteHeaderTitleSlotContext.Provider value={titleSlot}>
              <SuiteHeaderReadoutSlotContext.Provider value={readoutSlot}>
                <SuiteHeaderActionsSlotContext.Provider value={actionsSlot}>
                  {titleSlot && readoutSlot && actionsSlot && (
                    <div className="min-w-0 w-full">{renderSuite(selectedSuiteId)}</div>
                  )}
                </SuiteHeaderActionsSlotContext.Provider>
              </SuiteHeaderReadoutSlotContext.Provider>
            </SuiteHeaderTitleSlotContext.Provider>
          </SuitePageContext.Provider>
        </div>
      </div>
    );
  }

  const viewOptions: { id: LabSubView; label: string }[] = [
    { id: 'suites', label: `${LAB_SUITE_COUNT} Suites` },
    { id: 'all44', label: `All ${LAB_INSTRUMENT_COUNT} instruments` }
  ];

  return (
    <div className="max-w-[1200px] w-full mx-auto space-y-4 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className={`text-xl sm:text-2xl font-bold tracking-tight ${titleCls}`}>Lab</h1>
          <p className={`text-xs mt-0.5 ${mutedCls}`}>
            {`${LAB_INSTRUMENT_COUNT} instruments in ${LAB_SUITE_COUNT} suites, all reading the same live heart.`}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenSearch}
          className={`h-10 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${btnCls}`}
        >
          <Search size={13} />
          <span>Search</span>
        </button>
      </div>

      {/* Two ways to see the Lab */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5" role="group" aria-label="Lab view">
          {viewOptions.map(opt => {
            const active = labSubView === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeLabSubView(opt.id)}
                className={`h-10 px-3.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? isDarkMode
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                    : btnCls
                }`}
                style={active ? { borderColor: `${primaryColor}80`, color: isDarkMode ? primaryColor : undefined } : undefined}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {labSubView === 'all44' && (
          <button
            type="button"
            onClick={onToggleGridMode}
            aria-pressed={gridMode === 'bento'}
            title={gridMode === 'bento' ? 'Show one instrument per row' : 'Show instruments side by side'}
            className={`hidden xl:inline-flex h-10 px-3 rounded-lg border text-xs font-medium items-center gap-1.5 ${btnCls}`}
          >
            {gridMode === 'bento' ? <Rows3 size={13} /> : <LayoutGrid size={13} />}
            <span>{gridMode === 'bento' ? 'One per row' : 'Side by side'}</span>
          </button>
        )}
      </div>

      {labSubView === 'all44' ? (
        <div className="space-y-3.5 min-w-0">
          <div
            role="navigation"
            aria-label="Jump to lab chapter"
            className={`px-2.5 py-2 rounded-xl border flex flex-wrap items-center gap-1.5 sticky top-[var(--shell-header-h,58px)] z-20 backdrop-blur-md ${surfaceCls}`}
          >
            <span className={`text-[10.5px] font-semibold uppercase tracking-wider px-1 ${mutedCls}`}>
              Jump to:
            </span>
            {CHAPTER_META.map(ch => {
              const firstId = activeModuleIds.find(mId => MODULE_MAP[mId]?.chapter === ch.id);
              if (!firstId) return null;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => onJumpToChapterModule(firstId)}
                  className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${btnCls}`}
                >
                  {isIntuitive ? ch.intuitiveLabel : ch.label}
                </button>
              );
            })}
          </div>
          {renderAll44()}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {INSTRUMENT_MAP.map(suite => {
            const title = isIntuitive ? suite.intuitiveTitle : suite.title;
            const subtitle = isIntuitive ? suite.intuitiveSubtitle : suite.subtitle;
            const isAudioOn = audioState.activeModuleId === suite.id;
            const metric = suiteMetrics[suite.id];

            return (
              <div
                key={suite.id}
                className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-colors group ${surfaceCls} ${
                  isDarkMode ? 'hover:border-cyan-500/40' : 'hover:border-cyan-500/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectSuite(suite.id)}
                  className="text-left flex-1 min-w-0 space-y-1.5 focus:outline-none"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className={`text-sm font-semibold leading-snug ${isDarkMode ? 'text-slate-100 group-hover:text-cyan-200' : 'text-slate-900 group-hover:text-cyan-800'}`}>
                      {title}
                    </div>
                    {metric && (
                      <span className="text-[11px] font-mono tabular-nums shrink-0" style={{ color: primaryColor }}>
                        {metric}
                      </span>
                    )}
                  </div>
                  <p className={`text-xs leading-relaxed line-clamp-2 ${mutedCls}`}>{subtitle}</p>
                </button>

                <div className={`flex items-center justify-between gap-2 pt-2 border-t ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200/80'}`}>
                  <span className={`px-2 py-0.5 rounded-full border text-[10.5px] font-mono ${isDarkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
                    {`${suite.instruments.length} instruments`}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => moduleAudioEngine.toggle(suite.id)}
                      aria-label={isAudioOn ? `Stop sound for ${title}` : `Start sound for ${title}`}
                      title={isAudioOn ? 'Stop this suite sounding' : 'Hear this suite'}
                      className={`h-9 w-9 rounded-lg border inline-flex items-center justify-center transition-colors ${
                        isAudioOn
                          ? isDarkMode
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                            : 'border-amber-400 bg-amber-50 text-amber-800'
                          : btnCls
                      }`}
                    >
                      {isAudioOn ? <Headphones size={13} /> : <VolumeX size={13} />}
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectSuite(suite.id)}
                      className={`h-9 px-3 rounded-lg border text-[11px] font-medium transition-colors ${btnCls}`}
                    >
                      Open
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
