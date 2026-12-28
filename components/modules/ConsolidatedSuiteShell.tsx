import React, { useCallback, useContext, useEffect, useId, useReducer, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Info, X } from 'lucide-react';
import {
  EmbeddedInSuiteContext,
  ModuleFocusContext,
  ModuleWrapper,
  SuiteHeaderTitleSlotContext
} from '../ModuleWrapper';
import { GlobalLensContext, LensText, pickLens } from '../shared/lens';
import { doorOf, INSTRUMENT_MAP } from '../../config/instrumentMap';
import { DoorViewSwitch } from '../shell/DoorViewSwitch';
import { distilledView } from '../../services/distilledView';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import {
  INITIAL_SUITE_PICKER_STATE,
  formatSuitePickerLabel,
  suitePickerReducer
} from './suitePickerHelpers';

export interface SuiteTabDefinition {
  id: string;
  label: string | LensText;
  badge?: string;
  render: () => React.ReactNode;
  footer?: () => React.ReactNode;
}

export interface ConsolidatedSuiteShellProps {
  id: string;
  title: string | LensText;
  subtitle: string | LensText;
  icon?: React.ReactNode;
  tabs: SuiteTabDefinition[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  /** Optional persistent telemetry / clinical strip rendered above the tab bar */
  topBanner?: React.ReactNode;
  headerContent?: React.ReactNode;
  // Standard ModuleWrapper shell props
  index: number;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart?: (e: React.DragEvent, index: number) => void;
  onDragOver?: (e: React.DragEvent, index: number) => void;
  onDrop?: (e: React.DragEvent, index: number) => void;
  isDragOver?: boolean;
  mode: any;
  theme?: any;
  isDarkMode: boolean;
}

/**
 * Unified Tabbed Super-Instrument Shell.
 *
 * Mounts only the active tab's full Gold-Standard instrument (zero background
 * WebGL/Canvas contention across consolidated modules) inside EmbeddedInSuiteContext
 * so nested ModuleWrapper cards seamlessly become clean sub-instrument panes.
 */
export const ConsolidatedSuiteShell: React.FC<ConsolidatedSuiteShellProps> = ({
  id,
  title,
  subtitle,
  icon,
  tabs,
  activeTabId,
  onSelectTab,
  topBanner,
  headerContent,
  index,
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
  isDarkMode
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId, setFocusedModuleId } = useContext(ModuleFocusContext);
  const titleSlot = useContext(SuiteHeaderTitleSlotContext);
  const distilled = useSyncExternalStore(distilledView.subscribe, distilledView.isOn);
  const resolvedTab = tabs.find(t => t.id === activeTabId) || tabs[0];
  const doors = INSTRUMENT_MAP.find(s => s.id === id)?.doors ?? [];
  const activeDoor = doorOf(resolvedTab.id);
  const resolvedIndex = Math.max(
    0,
    doors.findIndex(d => d.id === activeDoor?.id)
  );
  // A door opens on the view it was left on
  const lastViewRef = useRef<Record<string, string>>({});
  if (activeDoor) lastViewRef.current[activeDoor.id] = resolvedTab.id;
  const isTabFocusedInOverlay = Boolean(resolvedTab && focusedModuleId === resolvedTab.id);

  const [pickerState, dispatchPicker] = useReducer(
    suitePickerReducer,
    INITIAL_SUITE_PICKER_STATE
  );
  const pickerOpen = pickerState.open;
  const pickerDialogId = useId();
  const pickerTriggerRef = useRef<HTMLButtonElement>(null);
  const pickerDialogFocusRef = useDialogFocus<HTMLDivElement>();
  const lastFocusSeqRef = useRef(0);

  const resolveLabel = (v: string | LensText) =>
    typeof v === 'string' ? v : pickLens(globalLens, v);

  const suiteTitleLabel = resolveLabel(title);
  const suiteAriaLabel = typeof title === 'string' ? title : title.empirical;
  const isIntuitive = globalLens === 'INTUITIVE';
  const activeTabLabel = activeDoor
    ? isIntuitive
      ? activeDoor.intuitiveTitle
      : activeDoor.title
    : resolveLabel(resolvedTab.label);
  const doorCountText = `${doors.length} ${doors.length === 1 ? 'instrument' : 'instruments'}`;
  const pickerButtonText = formatSuitePickerLabel(activeTabLabel, resolvedIndex, doors.length);

  const handleSelectFromPicker = useCallback(
    (tabId: string) => {
      onSelectTab(tabId);
      dispatchPicker({ type: 'SELECT' });
    },
    [onSelectTab]
  );

  // Close picker on Escape
  useEffect(() => {
    if (!pickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dispatchPicker({ type: 'ESCAPE' });
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [pickerOpen]);

  // Return focus to the picker button after choice, Escape, or outside tap
  useEffect(() => {
    if (pickerState.returnFocusSeq === lastFocusSeqRef.current) return;
    lastFocusSeqRef.current = pickerState.returnFocusSeq;
    const rafId = window.requestAnimationFrame(() => {
      const btn = pickerTriggerRef.current;
      if (btn && btn.isConnected) btn.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [pickerState.returnFocusSeq]);

  // Distilled is one instrument and nothing else: its name is only a name, and the back arrow leads to the rest
  const pickerButton = distilled ? (
    <span className={`min-h-[40px] inline-flex items-center min-w-0 max-w-full ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
      <span className="heart-instrument-title text-[15px] sm:text-[17px] font-semibold tracking-tight leading-tight line-clamp-2 break-words min-w-0">
        {activeTabLabel}
      </span>
    </span>
  ) : (
    <button
      ref={pickerTriggerRef}
      type="button"
      data-suite-picker="true"
      data-suite-label={suiteAriaLabel}
      aria-haspopup="dialog"
      aria-expanded={pickerOpen}
      aria-controls={pickerOpen ? pickerDialogId : undefined}
      aria-label={pickerButtonText}
      title={`${suiteTitleLabel}: ${doorCountText}`}
      onClick={() => dispatchPicker({ type: 'TOGGLE' })}
      className={`min-h-[40px] rounded-lg text-left inline-flex items-center gap-1.5 min-w-0 max-w-full transition-colors ${
        isDarkMode ? 'text-slate-100 hover:bg-white/5' : 'text-slate-900 hover:bg-slate-900/5'
      }`}
    >
      <span className="heart-instrument-title text-[15px] sm:text-[17px] font-semibold tracking-tight leading-tight line-clamp-2 break-words min-w-0">
        {activeTabLabel}
      </span>
      <ChevronDown
        size={16}
        aria-hidden="true"
        className={`shrink-0 opacity-70 transition-transform ${pickerOpen ? 'rotate-180' : ''}`}
      />
      <span className="sr-only">{`, ${resolvedIndex + 1} of ${doors.length}`}</span>
    </button>
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={title}
      subtitle={subtitle}
      icon={icon}
      headerContent={headerContent}
      hideAudioButton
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
    >
      <div className="flex flex-col gap-2 sm:gap-3 min-w-0">
        {topBanner && <div className="min-w-0 order-3">{topBanner}</div>}

        {/* The instrument's name is the title, and opens the list of its suite. On a Lab page
            it sits in the page's one title row; anywhere else it heads this card. */}
        {titleSlot ? createPortal(pickerButton, titleSlot) : pickerButton}

        {/* Active Sub-Instrument Viewport */}
        {resolvedTab && (
          <div role="tabpanel" className="min-w-0 flex flex-col gap-2.5 sm:gap-3 order-2">
            {activeDoor && !distilled && (
              <DoorViewSwitch
                door={activeDoor}
                activeId={resolvedTab.id}
                onSelect={onSelectTab}
                isDarkMode={isDarkMode}
                className={titleSlot ? 'px-1 -mb-2.5 sm:-mb-3' : ''}
              />
            )}
            {isTabFocusedInOverlay ? (
              <div
                className={`rounded-xl border p-6 text-center text-xs font-mono flex flex-col items-center gap-2 ${
                  isDarkMode
                    ? 'border-cyan-500/30 bg-slate-900/50 text-slate-300'
                    : 'border-cyan-300 bg-cyan-50/50 text-slate-700'
                }`}
              >
                <span>Active tab is open in Focus Theater (background canvas paused).</span>
                <button
                  type="button"
                  onClick={() => setFocusedModuleId(null)}
                  className="px-3 py-1 rounded-lg border border-cyan-500/50 text-cyan-700 dark:text-cyan-500 hover:bg-cyan-500/10"
                >
                  Return to Suite Deck
                </button>
              </div>
            ) : (
              <EmbeddedInSuiteContext.Provider value={true}>
                <div
                  className={titleSlot ? 'min-w-0' : 'rounded-xl border overflow-hidden min-w-0 heart-inner-well border-[rgb(var(--ht-border-rgb)/0.65)]'}
                >
                  {resolvedTab.render()}
                </div>
              </EmbeddedInSuiteContext.Provider>
            )}

            {resolvedTab.footer && !isTabFocusedInOverlay && (
              <div className="min-w-0">{resolvedTab.footer()}</div>
            )}
          </div>
        )}
      </div>

      {/* Portaled suite instrument picker (never clipped by card overflow) */}
      {pickerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-suite-picker-backdrop="true"
            onClick={e => {
              if (e.target === e.currentTarget) dispatchPicker({ type: 'OUTSIDE_TAP' });
            }}
            className="fixed inset-0 z-[74] bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-3"
          >
            <div
              ref={pickerDialogFocusRef}
              id={pickerDialogId}
              role="dialog"
              aria-modal="true"
              aria-label={`${suiteTitleLabel} instruments`}
              data-suite-picker-list="true"
              className={`w-full max-w-[390px] max-h-[min(78dvh,560px)] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${
                isDarkMode
                  ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.98)] border-[rgb(var(--ht-border-rgb)/0.88)] text-slate-100'
                  : 'bg-[rgb(var(--ht-card-rgb)/0.99)] border-[rgb(var(--ht-border-rgb)/0.88)] text-slate-900'
              }`}
            >
              <div
                className={`flex items-center justify-between gap-2 px-3.5 py-2.5 border-b shrink-0 ${
                  isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{suiteTitleLabel}</div>
                  <div className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                    {doorCountText}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    dispatchPicker({ type: 'CLOSE' });
                    onOpenInfo();
                  }}
                  aria-label={`About ${suiteTitleLabel}`}
                  title={`About ${suiteTitleLabel}`}
                  className={`h-10 w-10 ml-auto rounded-lg border inline-flex items-center justify-center shrink-0 transition-colors ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:text-white'
                      : 'border-slate-200 text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <Info size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => dispatchPicker({ type: 'CLOSE' })}
                  aria-label="Close instrument list"
                  className={`h-10 w-10 rounded-lg border inline-flex items-center justify-center shrink-0 transition-colors ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:text-white'
                      : 'border-slate-200 text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="overflow-y-auto overflow-x-hidden p-2 space-y-1">
                {doors.map((door, doorIdx) => {
                  const active = activeDoor?.id === door.id;
                  const label = isIntuitive ? door.intuitiveTitle : door.title;
                  return (
                    <button
                      key={door.id}
                      type="button"
                      data-suite-picker-option={door.id}
                      data-view-ids={door.views.map(v => v.id).join(' ')}
                      aria-current={active ? 'true' : undefined}
                      onClick={() => handleSelectFromPicker(lastViewRef.current[door.id] ?? door.id)}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 min-w-0 transition-colors ${
                        active
                          ? isDarkMode
                            ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-100 font-semibold'
                            : 'border-cyan-500 bg-cyan-50 text-cyan-950 font-semibold'
                          : isDarkMode
                            ? 'border-slate-800/75 bg-slate-900/45 text-slate-200 hover:border-slate-700'
                            : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-xs font-mono tabular-nums shrink-0 ${
                            active
                              ? isDarkMode
                                ? 'text-cyan-300'
                                : 'text-cyan-700'
                              : isDarkMode
                                ? 'text-slate-500'
                                : 'text-slate-500'
                          }`}
                        >
                          {doorIdx + 1}.
                        </span>
                        <span className="text-[13px] leading-snug break-words min-w-0">
                          {label}
                          {door.views.length > 1 && (
                            <span className={`block text-[11px] font-normal ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                              {door.views.map(v => (isIntuitive ? v.viewTitle.plain : v.viewTitle.exact)).join(', ')}
                            </span>
                          )}
                        </span>
                      </span>
                      {active && (
                        <Check
                          size={16}
                          aria-hidden="true"
                          className={`shrink-0 ${isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </ModuleWrapper>
  );
};
