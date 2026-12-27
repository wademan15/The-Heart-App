import React, { useCallback, useContext, useEffect, useId, useReducer, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';
import { EmbeddedInSuiteContext, ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { GlobalLensContext, LensText, pickLens } from '../shared/lens';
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
  const resolvedTab = tabs.find(t => t.id === activeTabId) || tabs[0];
  const resolvedIndex = Math.max(
    0,
    tabs.findIndex(t => t.id === resolvedTab?.id)
  );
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
  const activeTabLabel = resolvedTab ? resolveLabel(resolvedTab.label) : '';
  const pickerButtonText = formatSuitePickerLabel(activeTabLabel, resolvedIndex, tabs.length);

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

  // Return focus to the mobile picker button after choice, Escape, or outside tap
  useEffect(() => {
    if (pickerState.returnFocusSeq === lastFocusSeqRef.current) return;
    lastFocusSeqRef.current = pickerState.returnFocusSeq;
    const rafId = window.requestAnimationFrame(() => {
      const btn = pickerTriggerRef.current;
      if (btn && btn.isConnected) btn.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [pickerState.returnFocusSeq]);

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
        {topBanner && <div className="min-w-0 order-3 sm:order-none">{topBanner}</div>}

        {/* Phone (<sm): single instrument picker button opening a portaled list */}
        <button
          ref={pickerTriggerRef}
          type="button"
          data-suite-picker="true"
          data-suite-label={suiteAriaLabel}
          aria-haspopup="dialog"
          aria-expanded={pickerOpen}
          aria-controls={pickerOpen ? pickerDialogId : undefined}
          onClick={() => dispatchPicker({ type: 'TOGGLE' })}
          className={`sm:hidden order-1 w-full min-h-[44px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 min-w-0 transition-colors ${
            isDarkMode
              ? 'border-cyan-500/40 bg-slate-900/75 text-slate-100 hover:border-cyan-400/60'
              : 'border-cyan-500/55 bg-white text-slate-900 hover:border-cyan-600'
          }`}
        >
          <span className="text-[13px] font-semibold leading-snug truncate min-w-0">
            {pickerButtonText}
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={`shrink-0 transition-transform ${pickerOpen ? 'rotate-180' : ''}`}
          />
        </button>

        {/* Tablet/Desktop (sm+): full suite tablist */}
        <div
          role="tablist"
          aria-label={suiteAriaLabel}
          className={`hidden sm:flex flex-wrap items-center gap-1.5 pb-2 border-b ${
            isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
          }`}
        >
          {tabs.map(tab => {
            const active = resolvedTab?.id === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-suite-tab-id={tab.id}
                aria-selected={active}
                onClick={() => onSelectTab(tab.id)}
                className={`min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-lg border text-[11.5px] sm:text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center gap-1.5 max-w-full ${
                  active
                    ? isDarkMode
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-900'
                    : isDarkMode
                      ? 'border-slate-800/80 bg-slate-900/50 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                <span>{resolveLabel(tab.label)}</span>
                {tab.badge && (
                  <span
                    className={`hidden sm:inline-block text-[10px] font-mono px-1.5 py-0.2 rounded ${
                      active
                        ? isDarkMode
                          ? 'bg-cyan-500/20 text-cyan-300'
                          : 'bg-cyan-100 text-cyan-800'
                        : isDarkMode
                          ? 'bg-slate-800 text-slate-400'
                          : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Active Sub-Instrument Viewport */}
        {resolvedTab && (
          <div role="tabpanel" className="min-w-0 flex flex-col gap-2.5 sm:gap-3 order-2 sm:order-none">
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
                  className="rounded-xl border overflow-hidden min-w-0 heart-inner-well border-[rgb(var(--ht-border-rgb)/0.65)]"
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

      {/* Portaled mobile suite instrument picker (never clipped by card overflow) */}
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
                    {`${tabs.length} instruments`}
                  </div>
                </div>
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
                {tabs.map((tab, tabIdx) => {
                  const active = resolvedTab?.id === tab.id;
                  const label = resolveLabel(tab.label);
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-suite-picker-option={tab.id}
                      aria-current={active ? 'true' : undefined}
                      onClick={() => handleSelectFromPicker(tab.id)}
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
                          {tabIdx + 1}.
                        </span>
                        <span className="text-[13px] leading-snug break-words min-w-0">
                          {label}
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
