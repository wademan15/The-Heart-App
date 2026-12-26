import React from 'react';
import {
  ArrowLeft,
  Circle,
  Expand,
  Headphones,
  Search,
  Square,
  Upload,
  VolumeX
} from 'lucide-react';
import { CHAPTER_META, MODULE_MAP, SUITE_CATALOG, WORKSPACE_PRESETS } from '../../config/moduleCatalog';
import { getModuleIntuitiveCopy } from '../../data/moduleIntuitiveCopy';
import { CONSOLIDATED_SUITE_SPECS, type ConsolidatedSuiteId } from '../../services/engineCapabilities';
import { moduleAudioEngine, type ModuleAudioState } from '../../services/moduleAudioEngine';
import type { ScienceLens } from '../shared/DualLensCard';

export type LabSubView = 'suites' | 'clinical' | 'art_sound' | 'frontier' | 'all44';

export interface LabHubViewProps {
  selectedSuiteId: ConsolidatedSuiteId | null;
  onSelectSuite: (id: ConsolidatedSuiteId | null) => void;
  labSubView: LabSubView;
  onChangeLabSubView: (v: LabSubView) => void;
  globalLens: ScienceLens;
  isDarkMode: boolean;
  primaryColor: string;
  onOpenSearch: () => void;
  isConnected: boolean;
  isSimulating: boolean;
  isRecordingSession: boolean;
  recordingElapsedSec: number;
  onToggleRecordSession: () => void;
  onLoadRecordingFile: (file: File) => void;
  onFocusModule: (id: string) => void;
  activeModuleIds: string[];
  suiteMetrics?: Partial<Record<ConsolidatedSuiteId, string>>;
  renderSuite: (id: ConsolidatedSuiteId) => React.ReactNode;
  renderAll44: () => React.ReactNode;
  onJumpToChapterModule: (moduleId: string) => void;
}

const SUB_VIEW_OPTIONS: { id: LabSubView; label: string; presetId?: string }[] = [
  { id: 'suites', label: 'Suites' },
  { id: 'clinical', label: 'Clinical', presetId: 'clinical_hrv' },
  { id: 'art_sound', label: '3D & Sound', presetId: 'art_sound_3d' },
  { id: 'frontier', label: 'Frontier', presetId: 'frontier_lab' },
  { id: 'all44', label: 'All 44' }
];

function fmtMmSs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${s % 60 < 10 ? '0' : ''}${s % 60}`;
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
  isConnected,
  isSimulating,
  isRecordingSession,
  recordingElapsedSec,
  onToggleRecordSession,
  onLoadRecordingFile,
  onFocusModule,
  activeModuleIds,
  suiteMetrics = {},
  renderSuite,
  renderAll44,
  onJumpToChapterModule
}) => {
  const isIntuitive = globalLens === 'INTUITIVE';
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [audioState, setAudioState] = React.useState<ModuleAudioState>(() => moduleAudioEngine.getState());

  React.useEffect(() => moduleAudioEngine.subscribe(setAudioState), []);

  const surfaceCls = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.80)]';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const btnCls = isDarkMode
    ? 'border-slate-800 bg-slate-900/75 text-slate-300 hover:text-white hover:border-slate-700'
    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300';

  if (selectedSuiteId) {
    const suiteMeta = MODULE_MAP[selectedSuiteId];
    const intuitiveTitle = getModuleIntuitiveCopy(selectedSuiteId)?.title;
    const displayTitle = isIntuitive
      ? intuitiveTitle || suiteMeta?.shortTitle || selectedSuiteId
      : suiteMeta?.shortTitle || selectedSuiteId;

    return (
      <div className="max-w-[1320px] w-full mx-auto space-y-3 min-w-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onSelectSuite(null)}
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${btnCls}`}
          >
            <ArrowLeft size={14} />
            <span>Lab</span>
          </button>

          <div className={`text-sm font-semibold truncate flex-1 text-center ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
            {displayTitle}
          </div>

          <button
            type="button"
            onClick={() => onFocusModule(selectedSuiteId)}
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors shrink-0 ${btnCls}`}
            title="Open in Focus Theater"
          >
            <Expand size={13} />
            <span className="hidden sm:inline">Focus</span>
          </button>
        </div>

        <div className="min-w-0 w-full">{renderSuite(selectedSuiteId)}</div>
      </div>
    );
  }

  const allSpecializedSuites = SUITE_CATALOG.filter(s => s.id !== 'holistic_dashboard');
  const activeOption = SUB_VIEW_OPTIONS.find(o => o.id === labSubView);
  const presetFilterIds = activeOption?.presetId
    ? new Set(
        (WORKSPACE_PRESETS.find(p => p.id === activeOption.presetId)?.modules || []).filter(
          id => id !== 'holistic_dashboard'
        )
      )
    : null;

  const visibleSuites = presetFilterIds
    ? allSpecializedSuites.filter(s => presetFilterIds.has(s.id))
    : allSpecializedSuites;

  return (
    <div className="max-w-[1200px] w-full mx-auto space-y-4 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className={`text-xl sm:text-2xl font-bold tracking-tight ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
            Lab
          </h1>
          <p className={`text-xs mt-0.5 ${mutedCls}`}>
            11 Consolidated Suites · 44 Live Instruments
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={e => {
              const f = e.target.files?.[0];
              if (f) onLoadRecordingFile(f);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={onOpenSearch}
            className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${btnCls}`}
          >
            <Search size={13} />
            <span>Search 44</span>
          </button>

          <button
            type="button"
            onClick={onToggleRecordSession}
            disabled={!isRecordingSession && !isConnected && !isSimulating}
            className={`h-8 px-2.5 rounded-lg border text-xs font-mono inline-flex items-center gap-1.5 disabled:opacity-45 ${
              isRecordingSession
                ? isDarkMode
                  ? 'border-rose-500/60 bg-rose-500/20 text-rose-300'
                  : 'border-rose-400 bg-rose-50 text-rose-700'
                : btnCls
            }`}
          >
            {isRecordingSession ? (
              <>
                <Square size={9} fill="currentColor" />
                <span>{fmtMmSs(recordingElapsedSec)}</span>
              </>
            ) : (
              <>
                <Circle size={9} fill="currentColor" className="text-rose-500" />
                <span>Rec</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className={`h-8 px-2.5 rounded-lg border text-xs font-mono inline-flex items-center gap-1.5 ${btnCls}`}
          >
            <Upload size={12} />
            <span>Load .json</span>
          </button>
        </div>
      </div>

      {/* Sub-view Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {SUB_VIEW_OPTIONS.map(opt => {
          const active = labSubView === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeLabSubView(opt.id)}
              className={`h-8 px-2 sm:px-3 rounded-lg border text-[11px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? isDarkMode
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                    : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                  : btnCls
              }`}
              style={active ? { borderColor: `${primaryColor}80`, color: isDarkMode ? primaryColor : undefined } : undefined}
            >
              {opt.id === 'suites' ? `${allSpecializedSuites.length + 1} Suites` : opt.label}
            </button>
          );
        })}
      </div>

      {labSubView === 'all44' ? (
        <div className="space-y-3.5 min-w-0">
          <div
            role="navigation"
            aria-label="Jump to lab chapter"
            className={`px-2.5 py-2 rounded-xl border flex flex-wrap items-center gap-1.5 sticky top-[var(--shell-header-h,58px)] z-20 backdrop-blur-md ${surfaceCls}`}
          >
            <span className={`text-[10.5px] font-semibold uppercase tracking-wider px-1 ${mutedCls}`}>
              Chapters:
            </span>
            {CHAPTER_META.map(ch => {
              const firstId = activeModuleIds.find(mId => MODULE_MAP[mId]?.chapter === ch.id);
              if (!firstId) return null;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => onJumpToChapterModule(firstId)}
                  className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${btnCls}`}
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
          {visibleSuites.map(suite => {
            const spec = CONSOLIDATED_SUITE_SPECS.find(sp => sp.id === suite.id);
            const copy = getModuleIntuitiveCopy(suite.id);
            const title = isIntuitive ? copy?.title || suite.shortTitle : suite.shortTitle;
            const subtitle = isIntuitive
              ? copy?.howTo.summary || spec?.subtitle || ''
              : spec?.subtitle || '';
            const labCount = (spec?.memberModuleIds.length || 0) + (spec?.extraTabIds?.length || 0);
            const suiteId = suite.id as ConsolidatedSuiteId;
            const isAudioOn = audioState.activeModuleId === suite.id;
            const metric = suiteMetrics[suiteId];

            return (
              <div
                key={suite.id}
                className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-colors group ${surfaceCls} ${
                  isDarkMode ? 'hover:border-cyan-500/40' : 'hover:border-cyan-500/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectSuite(suiteId)}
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
                  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-mono ${isDarkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
                    {`${labCount} labs`}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => moduleAudioEngine.toggle(suite.id)}
                      aria-label={isAudioOn ? `Stop audio for ${title}` : `Start audio for ${title}`}
                      title={isAudioOn ? 'Stop suite audio' : 'Start suite audio'}
                      className={`h-7 w-7 rounded-lg border inline-flex items-center justify-center transition-colors ${
                        isAudioOn
                          ? isDarkMode
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                            : 'border-amber-400 bg-amber-50 text-amber-800'
                          : btnCls
                      }`}
                    >
                      {isAudioOn ? <Headphones size={12} /> : <VolumeX size={12} />}
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectSuite(suiteId)}
                      className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium transition-colors ${btnCls}`}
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
