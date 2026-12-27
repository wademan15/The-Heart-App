import React, { useContext, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, HelpCircle } from 'lucide-react';
import { ModuleFocusContext, ModuleIdContext } from '../ModuleWrapper';
import { getModuleLaymanExplanation } from '../../data/moduleLaymanExplanations';
import { useCalmReadout } from '../../hooks/useCalmReadout';
import { useSteadyHeight } from '../../hooks/useSteadyHeight';

export type { ScienceLens, GlobalLensContextValue, LensText } from './lens';
export { GlobalLensContext, normalizeLens, pickLens, useLens } from './lens';
import { GlobalLensContext, normalizeLens, ScienceLens } from './lens';
import { readableInk } from '../../services/themeRuntime';

interface DualLensSwitchProps {
  lens: ScienceLens;
  onChange: (lens: ScienceLens) => void;
  laymanLabel?: string;
  classicalLabel?: string;
  /** @deprecated Frontier is now merged into the unified Empirical lens. */
  frontierLabel?: string;
  isDarkMode?: boolean;
}

/**
 * Clean 2-way segmented control toggling between Intuitive plain-English
 * and unified Empirical (clinical DSP, math & frontier biophysics) lenses.
 */
export const DualLensSwitch: React.FC<DualLensSwitchProps> = ({
  lens,
  onChange,
  laymanLabel = 'Intuitive',
  classicalLabel = 'Empirical',
  isDarkMode = true
}) => {
  const normalized = normalizeLens(lens);
  return (
    <div
      className={`inline-flex flex-wrap items-center p-0.5 rounded-lg border max-w-full ${
        isDarkMode
          ? 'bg-slate-900/90 border-slate-800'
          : 'bg-slate-100 border-slate-200'
      }`}
      role="tablist"
      aria-label="Analysis lens selector"
    >
      <button
        type="button"
        role="tab"
        aria-selected={normalized === 'INTUITIVE'}
        onClick={(e) => {
          e.stopPropagation();
          onChange('INTUITIVE');
        }}
        className={`px-2 sm:px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
          normalized === 'INTUITIVE'
            ? isDarkMode
              ? 'bg-slate-800 text-emerald-300'
              : 'bg-white text-emerald-700 shadow-sm'
            : isDarkMode
              ? 'text-slate-400 hover:text-slate-200'
              : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        {laymanLabel}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={normalized === 'CLASSICAL'}
        onClick={(e) => {
          e.stopPropagation();
          onChange('CLASSICAL');
        }}
        className={`px-2 sm:px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
          normalized === 'CLASSICAL'
            ? isDarkMode
              ? 'bg-slate-800 text-cyan-300'
              : 'bg-white text-slate-900 shadow-sm'
            : isDarkMode
              ? 'text-slate-400 hover:text-slate-200'
              : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        {classicalLabel}
      </button>
    </div>
  );
};

export type MetricProvenance = 'MEASURED' | 'MODEL' | 'EXPLORATORY';

const PROVENANCE_META: Record<
  MetricProvenance,
  { label: string; title: string; dark: string; light: string; dot: string }
> = {
  MEASURED: {
    label: 'Measured',
    title: 'Computed directly from live Polar H10 ECG / RR / ACC or microphone measurements.',
    dark: 'text-emerald-400/85',
    light: 'text-emerald-700',
    dot: 'bg-emerald-400'
  },
  MODEL: {
    label: 'Modeled',
    title: 'Forward biophysical or statistical model driven by live sensor inputs with stated hardware assumptions.',
    dark: 'text-cyan-400/85',
    light: 'text-cyan-700',
    dot: 'bg-cyan-400'
  },
  EXPLORATORY: {
    label: 'Exploratory',
    title: 'Speculative / exploratory hypothesis or sub-ceiling proxy with no clinical reference standard.',
    dark: 'text-amber-400/85',
    light: 'text-amber-700',
    dot: 'bg-amber-400'
  }
};

interface MetricReadoutProps {
  label: string;
  value: string | number;
  unit?: string;
  sublabel?: string;
  /** Optional plain-language micro-explanation surfaced on hover/focus. */
  tooltip?: string;
  /** Optional transparent provenance tag distinguishing measured telemetry from models/exploratory indices. */
  provenance?: MetricProvenance;
  accentColor?: string;
  isDarkMode?: boolean;
  onClick?: () => void;
}

/**
 * Precision scientific telemetry readout (zero-pill, tabular-nums, separated SI unit,
 * responsive mobile sizing so values never overflow narrow columns). The number, its line below
 * and its colour turn over together, at most once every two seconds.
 */
export const MetricReadout: React.FC<MetricReadoutProps> = ({
  tooltip,
  provenance,
  isDarkMode = true,
  onClick,
  ...live
}) => {
  const { label, value, unit, sublabel, accentColor } = useCalmReadout(live);
  const lineBelow = useSteadyHeight<HTMLDivElement>(sublabel);
  const Tag = onClick ? 'button' : 'div';
  const prov = provenance ? PROVENANCE_META[provenance] : null;
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={tooltip}
      className={`text-left p-2.5 sm:p-3.5 rounded-lg border transition-colors min-w-0 break-words heart-inner-well ${
        isDarkMode
          ? 'border-[rgb(var(--ht-border-rgb)/0.7)]'
          : 'border-[rgb(var(--ht-border-rgb)/0.75)]'
      } ${onClick ? 'hover:border-cyan-500/50 cursor-pointer' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-medium text-slate-400 tracking-wide">
        <span className="leading-snug break-words">{label}</span>
        <span className="flex items-center gap-1.5 shrink-0">
          {prov && (
            <span
              title={prov.title}
              className={`inline-flex items-center gap-1 text-[9px] font-mono uppercase tracking-wider ${
                isDarkMode ? prov.dark : prov.light
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${prov.dot} opacity-80`} aria-hidden="true" />
              {prov.label}
            </span>
          )}
          {tooltip && (
            <HelpCircle
              size={11}
              className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
              aria-label={tooltip}
            />
          )}
        </span>
      </div>
      <div className="mt-1 flex items-baseline min-w-0 flex-wrap gap-x-1">
        <span
          className={`text-lg sm:text-2xl font-mono font-semibold tabular-nums tracking-tight leading-tight break-words ${
            isDarkMode ? 'text-slate-100' : 'text-slate-900'
          }`}
          style={accentColor ? { color: readableInk(accentColor) } : undefined}
        >
          {value}
        </span>
        {unit && (
          <span className="text-[11px] sm:text-xs font-mono text-slate-400 shrink-0">
            {unit}
          </span>
        )}
      </div>
      {sublabel && (
        <div ref={lineBelow} className="mt-1 text-[10px] sm:text-[11px] font-mono text-slate-500 leading-snug break-words">
          {sublabel}
        </div>
      )}
    </Tag>
  );
};

interface DualLensPanelProps {
  classicalTitle: string;
  classicalBody: string;
  classicalFormula?: string;
  frontierTitle: string;
  frontierBody: string;
  frontierCitation?: string;
  /** Optional explicit plain-English overrides (auto-resolved from ModuleIdContext when omitted). */
  laymanTitle?: string;
  laymanBody?: string;
  laymanTakeaway?: string;
  moduleId?: string;
  isDarkMode?: boolean;
  defaultLens?: ScienceLens;
  defaultExpanded?: boolean;
}

/**
 * Collapsible Dual-Lens scientific accordion (Intuitive / Empirical)
 * synced to GlobalLensContext. Empirical combines clinical physiology,
 * DSP formulas, and frontier biophysical perspectives in one view.
 */
export const DualLensPanel: React.FC<DualLensPanelProps> = ({
  classicalTitle,
  classicalBody,
  classicalFormula,
  frontierTitle,
  frontierBody,
  frontierCitation,
  laymanTitle,
  laymanBody,
  laymanTakeaway,
  moduleId: moduleIdProp,
  isDarkMode = true,
  defaultLens,
  defaultExpanded
}) => {
  const { globalLens, lensVersion } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const ctxModuleId = useContext(ModuleIdContext);
  const resolvedModuleId = moduleIdProp ?? ctxModuleId;
  const inFocusTheater = focusedModuleId !== null;

  const [lens, setLens] = useState<'INTUITIVE' | 'CLASSICAL'>(() =>
    normalizeLens(defaultLens ?? globalLens)
  );
  const [expanded, setExpanded] = useState<boolean>(defaultExpanded ?? inFocusTheater);
  // Strictly collapsed by default so speculative/exploratory hypotheses never contaminate Empirical readouts
  const [exploratoryOpen, setExploratoryOpen] = useState<boolean>(false);

  useEffect(() => {
    if (lensVersion > 0) {
      setLens(normalizeLens(globalLens));
    }
  }, [globalLens, lensVersion]);

  useEffect(() => {
    if (inFocusTheater) {
      setExpanded(true);
    }
  }, [inFocusTheater]);

  const layman = React.useMemo(
    () =>
      getModuleLaymanExplanation(resolvedModuleId, {
        title: laymanTitle,
        body: laymanBody,
        takeaway: laymanTakeaway
      }),
    [resolvedModuleId, laymanTitle, laymanBody, laymanTakeaway]
  );

  const isIntuitive = lens === 'INTUITIVE';
  const lensBadgeLabel = isIntuitive ? 'Intuitive' : 'Empirical';

  const lensBadgeColor = isIntuitive
    ? isDarkMode
      ? 'text-emerald-400'
      : 'text-emerald-700'
    : isDarkMode
      ? 'text-cyan-400'
      : 'text-cyan-700';

  const activeTitle = isIntuitive ? layman.title : classicalTitle;
  const activeBody = isIntuitive ? layman.body : classicalBody;
  const hasFrontier = Boolean(frontierBody && frontierBody.trim().length > 0);

  return (
    <div
      className="rounded-lg border transition-colors heart-inner-well border-[rgb(var(--ht-border-rgb)/0.7)]"
    >
      {/* Compact Header / Accordion Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
        <button
          type="button"
          onClick={() => setExpanded(e => !e)}
          aria-expanded={expanded}
          className="flex items-start gap-2 text-left min-w-[min(200px,100%)] flex-1 group"
        >
          <span className={`text-[10px] font-mono shrink-0 mt-0.5 ${lensBadgeColor}`}>
            {lensBadgeLabel}
          </span>
          <span className="text-slate-600 shrink-0 mt-0.5" aria-hidden="true">·</span>
          <span
            className={`text-xs font-medium leading-snug break-words ${
              isDarkMode
                ? 'text-slate-200 group-hover:text-white'
                : 'text-slate-800 group-hover:text-slate-950'
            }`}
          >
            {activeTitle}
          </span>
          <span className="text-slate-500 shrink-0 ml-auto sm:ml-1 mt-0.5">
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </span>
        </button>

        {expanded && (
          <DualLensSwitch
            lens={lens}
            onChange={(nextLens) => {
              setLens(normalizeLens(nextLens));
              setExpanded(true);
            }}
            laymanLabel="Intuitive"
            classicalLabel="Empirical"
            isDarkMode={isDarkMode}
          />
        )}
      </div>

      {/* Expandable Scientific / Intuitive Body */}
      {expanded && (
        <div
          className={`px-3 pb-3 pt-1 border-t ${
            isDarkMode ? 'border-slate-800/50' : 'border-slate-200/80'
          }`}
        >
          <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
            {activeBody}
          </p>

          {isIntuitive && layman.takeaway && (
            <div
              className={`mt-2.5 pt-2 border-t text-[11px] font-medium break-words ${
                isDarkMode
                  ? 'border-slate-800/60 text-emerald-300/90'
                  : 'border-slate-200/80 text-emerald-800'
              }`}
            >
              {layman.takeaway}
            </div>
          )}
          {!isIntuitive && classicalFormula && (
            <div
              className={`mt-2.5 pt-2 border-t text-[11px] font-mono break-words ${
                isDarkMode
                  ? 'border-slate-800/60 text-cyan-400/90'
                  : 'border-slate-200/80 text-cyan-800'
              }`}
            >
              {classicalFormula}
            </div>
          )}
          {!isIntuitive && hasFrontier && (
            <div
              className={`mt-2.5 pt-2 border-t ${
                isDarkMode ? 'border-slate-800/70' : 'border-slate-200/80'
              }`}
            >
              <button
                type="button"
                onClick={() => setExploratoryOpen(o => !o)}
                aria-expanded={exploratoryOpen}
                className="w-full flex items-center justify-between gap-2 text-left py-0.5 group"
              >
                <span className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span
                    className={`text-[11px] font-medium truncate ${
                      isDarkMode
                        ? 'text-cyan-300/80 group-hover:text-cyan-200'
                        : 'text-cyan-800 group-hover:text-cyan-950'
                    }`}
                  >
                    {frontierTitle || 'Frontier Biophysics Perspective'}
                  </span>
                </span>
                <span className="text-slate-500 shrink-0">
                  {exploratoryOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </span>
              </button>

              {exploratoryOpen && (
                <div
                  className={`mt-2 p-2.5 rounded-md border space-y-1.5 ${
                    isDarkMode
                      ? 'border-slate-800/80 bg-slate-900/40'
                      : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-slate-300/90' : 'text-slate-700'}`}>
                    {frontierBody}
                  </p>
                  {frontierCitation && (
                    <div
                      className={`pt-1 text-[11px] font-mono break-words ${
                        isDarkMode ? 'text-cyan-400/80' : 'text-cyan-800'
                      }`}
                    >
                      {frontierCitation}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
