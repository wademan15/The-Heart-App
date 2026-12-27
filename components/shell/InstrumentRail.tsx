import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, Headphones, Search, X } from 'lucide-react';
import {
  doorOf,
  INSTRUMENT_MAP,
  LAB_INSTRUMENT_COUNT,
  LAB_SUITE_COUNT,
  type InstrumentMapEntry
} from '../../config/instrumentMap';
import type { ScienceLens } from '../shared/DualLensCard';
import { moduleAudioEngine, type ModuleAudioState } from '../../services/moduleAudioEngine';
import { getModuleIntuitiveCopy } from '../../data/moduleIntuitiveCopy';
import { scoreEverydayMatch } from '../../services/everydaySearch';

/**
 * Instrument Map: the sidebar has one purpose, finding an instrument.
 *
 * It lists the ten Lab suites with their instruments nested inside, exactly the
 * way they open. It holds no settings: signal lives in the header's Signal menu,
 * recordings in Journey, sound, look and guide in You.
 */
interface InstrumentRailProps {
  isOpen: boolean;
  onCloseMobile: () => void;
  onJumpToModule: (id: string) => void;
  /** Suite that is open right now (Lab), if any. */
  currentSuiteId?: string | null;
  /** Instrument tab that is open inside the current suite, if any. */
  currentInstrumentId?: string | null;
  globalLens: ScienceLens;
  primaryColor: string;
  isDarkMode: boolean;
}

function matches(query: string, entry: InstrumentMapEntry): boolean {
  const plain = getModuleIntuitiveCopy(entry.id);
  return (
    scoreEverydayMatch(query, [
      entry.intuitiveTitle,
      `${entry.title} ${plain?.shortTitle ?? ''}`,
      entry.keywords.join(' ')
    ]) > 0
  );
}

export const InstrumentRail: React.FC<InstrumentRailProps> = ({
  isOpen,
  onCloseMobile,
  onJumpToModule,
  currentSuiteId = null,
  currentInstrumentId = null,
  globalLens,
  primaryColor,
  isDarkMode
}) => {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [audioState, setAudioState] = useState<ModuleAudioState>(() => moduleAudioEngine.getState());

  useEffect(() => moduleAudioEngine.subscribe(setAudioState), []);
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && window.innerWidth < 1024) {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCloseMobile]);

  const q = query.trim();
  const visible = useMemo(() => {
    if (!q) return INSTRUMENT_MAP.map(suite => ({ suite, instruments: suite.doors }));
    // A search names each view, so "loop" lands on the loop itself.
    return INSTRUMENT_MAP.map(suite => {
      const hits = suite.instruments.filter(inst => matches(q, inst));
      // A suite that matches by its own name shows all of its instruments.
      return { suite, instruments: hits.length > 0 ? hits : matches(q, suite) ? suite.doors : [] };
    }).filter(group => group.instruments.length > 0);
  }, [q]);
  const matchCount = visible.reduce((n, group) => n + group.instruments.length, 0);

  if (!isOpen) return null;

  const isIntuitive = globalLens === 'INTUITIVE';
  const railBg = isDarkMode
    ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.88)] backdrop-blur-xl border-[rgb(var(--ht-border-rgb)/0.68)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.90)] backdrop-blur-xl border-[rgb(var(--ht-border-rgb)/0.72)]';
  const borderCls = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const rowIdleCls = isDarkMode
    ? 'text-slate-300 hover:text-white hover:bg-slate-800/70'
    : 'text-slate-700 hover:text-slate-950 hover:bg-slate-100';
  const rowHereCls = isDarkMode ? 'text-slate-50 bg-white/[0.07]' : 'text-slate-950 bg-black/[0.05]';

  const hereDoorId = currentInstrumentId ? doorOf(currentInstrumentId)?.id : undefined;
  const go = (id: string) => {
    onJumpToModule(id);
    onCloseMobile();
  };

  const content = (
    <div className={`flex flex-col h-full overflow-hidden ${railBg}`}>
      {/* Map header: filter + close */}
      <div className={`p-3 border-b ${borderCls} flex items-center gap-2 shrink-0`}>
        <div className="relative flex-1 min-w-0">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Find an instrument..."
            aria-label="Find an instrument"
            className={`w-full pl-8 pr-3 h-10 lg:h-9 rounded-lg border text-xs focus:outline-none ${
              isDarkMode
                ? 'bg-slate-900/90 border-slate-800 text-slate-200 placeholder:text-slate-500 focus:border-cyan-500/50'
                : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-cyan-500'
            }`}
          />
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className={`lg:hidden min-w-[40px] min-h-[40px] h-10 w-10 inline-flex items-center justify-center rounded-lg border shrink-0 ${
            isDarkMode
              ? 'border-slate-800 text-slate-300 hover:text-white'
              : 'border-slate-200 text-slate-600 hover:text-slate-900'
          }`}
          aria-label="Close sidebar menu"
        >
          <X size={16} />
        </button>
      </div>

      {/* Scrollable body: suites with their instruments nested */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-4">
        {visible.length === 0 ? (
          <p className={`px-1.5 text-xs leading-relaxed ${mutedCls}`}>
            Nothing matches that yet. Try a plainer word, like calm, breath, rhythm or sound.
          </p>
        ) : (
          <ul className="space-y-1" aria-label="Instrument map">
            {visible.map(({ suite, instruments }) => {
              const isHereSuite = currentSuiteId === suite.id;
              const isOpenGroup = Boolean(q) || (expanded[suite.id] ?? isHereSuite);
              const suiteTitle = isIntuitive ? suite.intuitiveTitle : suite.title;
              const suiteAudio =
                audioState.activeModuleId === suite.id ||
                suite.instruments.some(inst => inst.id === audioState.activeModuleId);
              return (
                <li key={suite.id}>
                  <div className="flex items-stretch gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setExpanded(prev => ({ ...prev, [suite.id]: true }));
                        go(suite.id);
                      }}
                      aria-current={isHereSuite ? 'page' : undefined}
                      className={`flex-1 min-w-0 min-h-[40px] flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-[13px] font-semibold leading-snug transition-colors ${
                        isHereSuite ? rowHereCls : rowIdleCls
                      }`}
                      style={isHereSuite ? { boxShadow: `inset 2px 0 0 ${primaryColor}` } : undefined}
                    >
                      <span className="min-w-0 break-words">{suiteTitle}</span>
                      {suiteAudio && <Headphones size={12} className="text-amber-700 dark:text-amber-400 shrink-0" aria-label="Sound is on here" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpanded(prev => ({ ...prev, [suite.id]: !isOpenGroup }))}
                      aria-expanded={isOpenGroup}
                      aria-label={`${isOpenGroup ? 'Hide' : 'Show'} the ${suite.doors.length} instruments in ${suiteTitle}`}
                      disabled={Boolean(q)}
                      className={`min-w-[40px] min-h-[40px] inline-flex items-center justify-center gap-0.5 rounded-lg text-[10.5px] font-mono tabular-nums transition-colors disabled:opacity-60 ${rowIdleCls} ${mutedCls}`}
                    >
                      <span>{instruments.length}</span>
                      {isOpenGroup ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    </button>
                  </div>

                  {isOpenGroup && (
                    <ul className={`mt-0.5 ml-2.5 pl-2 border-l space-y-0.5 ${borderCls}`}>
                      {instruments.map(inst => {
                        const isHere = isHereSuite && (q ? currentInstrumentId === inst.id : hereDoorId === inst.id);
                        const audioId = audioState.activeModuleId;
                        const hasAudio = Boolean(audioId) && (q ? audioId === inst.id : doorOf(audioId as string)?.id === inst.id);
                        return (
                          <li key={inst.id}>
                            <button
                              type="button"
                              onClick={() => go(inst.id)}
                              aria-current={isHere ? 'page' : undefined}
                              className={`w-full min-h-[36px] flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs leading-snug transition-colors ${
                                isHere ? rowHereCls : rowIdleCls
                              }`}
                              style={isHere ? { color: primaryColor } : undefined}
                            >
                              <span className="min-w-0 break-words">
                                {isIntuitive ? inst.intuitiveTitle : inst.title}
                              </span>
                              {hasAudio && <Headphones size={11} className="text-amber-700 dark:text-amber-400 shrink-0" aria-label="Sound is on here" />}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Footer: how big the instrument is, or what the filter found */}
      <div className={`px-3.5 py-2.5 border-t text-[11px] text-slate-500 shrink-0 ${borderCls}`}>
        {q
          ? `${matchCount} ${matchCount === 1 ? 'match' : 'matches'}`
          : `${LAB_INSTRUMENT_COUNT} instruments in ${LAB_SUITE_COUNT} suites`}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Rail */}
      <aside className={`hidden lg:block w-72 shrink-0 border-r sticky top-[var(--shell-header-h,58px)] h-[calc(100vh-var(--shell-header-h,58px)-58px)] ${borderCls}`}>
        {content}
      </aside>

      {/* Mobile / Tablet Slide-Over Drawer (portaled to body to escape workspace stacking context) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div className="lg:hidden fixed inset-0 z-[70] flex">
            <div className="fixed inset-0 bg-black/70" onClick={onCloseMobile} />
            <aside className={`relative z-10 w-[300px] max-w-[86vw] h-full border-r shadow-2xl ${borderCls}`}>
              {content}
            </aside>
          </div>,
          document.body
        )}
    </>
  );
};
