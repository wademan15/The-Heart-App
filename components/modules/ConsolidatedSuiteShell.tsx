import React, { useContext, useEffect, useRef } from 'react';
import { EmbeddedInSuiteContext, ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { GlobalLensContext, LensText, pickLens } from '../shared/lens';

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
  const isTabFocusedInOverlay = Boolean(resolvedTab && focusedModuleId === resolvedTab.id);

  // Keep the open tab in view inside the one-row tab strip on phones.
  const tabListRef = useRef<HTMLDivElement>(null);
  const resolvedTabId = resolvedTab?.id;
  useEffect(() => {
    const list = tabListRef.current;
    const el = list?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!list || !el) return;
    const target = el.offsetLeft - (list.clientWidth - el.offsetWidth) / 2;
    list.scrollTo({ left: Math.max(0, target), behavior: 'auto' });
  }, [resolvedTabId]);

  const resolveLabel = (v: string | LensText) =>
    typeof v === 'string' ? v : pickLens(globalLens, v);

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
      <div className="flex flex-col gap-3 min-w-0">
        {topBanner && <div className="min-w-0">{topBanner}</div>}

        {/* Suite Tab Bar */}
        <div
          ref={tabListRef}
          role="tablist"
          aria-label={typeof title === 'string' ? title : title.empirical}
          className={`relative flex flex-nowrap sm:flex-wrap items-center gap-1.5 pb-2 border-b overflow-x-auto sm:overflow-visible no-scrollbar ${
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
                aria-selected={active}
                onClick={() => onSelectTab(tab.id)}
                className={`min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 sm:max-w-full ${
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
          <div role="tabpanel" className="min-w-0 flex flex-col gap-3">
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
                  className="px-3 py-1 rounded-lg border border-cyan-500/50 text-cyan-500 hover:bg-cyan-500/10"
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
    </ModuleWrapper>
  );
};
