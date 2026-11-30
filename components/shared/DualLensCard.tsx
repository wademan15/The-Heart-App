import React, { useContext, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, HelpCircle } from 'lucide-react';
import { ModuleFocusContext, ModuleIdContext } from '../ModuleWrapper';
import { getModuleLaymanExplanation } from '../../data/moduleLaymanExplanations';

export type { ScienceLens, GlobalLensContextValue, LensText } from './lens';
export { GlobalLensContext, pickLens, useLens } from './lens';
import { GlobalLensContext, ScienceLens } from './lens';

interface DualLensSwitchProps {
  lens: ScienceLens;
  onChange: (lens: ScienceLens) => void;
  laymanLabel?: string;
  classicalLabel?: string;
  frontierLabel?: string;
  isDarkMode?: boolean;
}

/**
 * Clean 3-way segmented control toggling between Intuitive plain-English,
 * Empirical DSP/Physiology, and Frontier Biophysics theoretical lenses.
 */
export const DualLensSwitch: React.FC<DualLensSwitchProps> = ({
  lens,
  onChange,
  laymanLabel = 'Intuitive',
  classicalLabel = 'Empirical',
  frontierLabel = 'Frontier',
  isDarkMode = true
}) => {
  return (
    <div
      className={`inline-flex items-center p-0.5 rounded-lg border max-w-full ${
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
        aria-selected={lens === 'INTUITIVE'}
        onClick={(e) => {
          e.stopPropagation();
          onChange('INTUITIVE');
        }}
        className={`px-2 sm:px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
          lens === 'INTUITIVE'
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
        aria-selected={lens === 'CLASSICAL'}
        onClick={(e) => {
          e.stopPropagation();
          onChange('CLASSICAL');
        }}
        className={`px-2 sm:px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
          lens === 'CLASSICAL'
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
      <button
        type="button"
        role="tab"
        aria-selected={lens === 'FRONTIER'}
        onClick={(e) => {
          e.stopPropagation();
          onChange('FRONTIER');
        }}
        className={`px-2 sm:px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
          lens === 'FRONTIER'
            ? isDarkMode
              ? 'bg-slate-800 text-amber-300'
              : 'bg-white text-amber-700 shadow-sm'
            : isDarkMode
              ? 'text-slate-400 hover:text-slate-200'
              : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        {frontierLabel}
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
    label: 'Model',
    title: 'Forward biophysical or statistical model driven by live sensor inputs.',
    dark: 'text-cyan-400/85',
    light: 'text-cyan-700',
    dot: 'bg-cyan-400'
  },
  EXPLORATORY: {
    label: 'Exploratory',
    title: 'Theoretical / frontier biophysical index with no clinical reference standard.',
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
 * responsive mobile sizing so values never overflow narrow columns).
 */
export const MetricReadout: React.FC<MetricReadoutProps> = ({
  label,
  value,
  unit,
  sublabel,
  tooltip,
  provenance,
  accentColor,
  isDarkMode = true,
  onClick
}) => {
  const Tag = onClick ? 'button' : 'div';
  const prov = provenance ? PROVENANCE_META[provenance] : null;
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={tooltip}
      className={`text-left p-2.5 sm:p-3.5 rounded-lg border transition-colors min-w-0 overflow-hidden ${
        isDarkMode
          ? 'bg-slate-900/50 border-slate-800/90'
          : 'bg-slate-50 border-slate-200'
      } ${onClick ? 'hover:border-cyan-500/50 cursor-pointer' : ''}`}
    >
      <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-slate-400 tracking-wide">
        <span className="truncate">{label}</span>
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
          className={`text-lg sm:text-2xl font-mono font-semibold tabular-nums tracking-tight truncate ${
            isDarkMode ? 'text-slate-100' : 'text-slate-900'
          }`}
          style={accentColor ? { color: accentColor } : undefined}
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
        <div className="mt-1 text-[10px] sm:text-[11px] font-mono text-slate-500 truncate">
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
 * Collapsible Tri-Lens scientific accordion (Intuitive / Empirical / Frontier)
 * synced to GlobalLensContext. Starts collapsed on multi-card decks to keep
 * instrument viewports airy, and auto-expands inside Focus Theater for deep reading.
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

  const [lens, setLens] = useState<ScienceLens>(defaultLens ?? globalLens);
  const [expanded, setExpanded] = useState<boolean>(defaultExpanded ?? inFocusTheater);

  useEffect(() => {
    if (lensVersion > 0) {
      setLens(globalLens);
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

  const lensBadgeLabel =
    lens === 'INTUITIVE' ? 'Intuitive' : lens === 'CLASSICAL' ? 'Empirical' : 'Frontier';

  const lensBadgeColor =
    lens === 'INTUITIVE'
      ? isDarkMode
        ? 'text-emerald-400'
        : 'text-emerald-700'
      : lens === 'CLASSICAL'
        ? isDarkMode
          ? 'text-cyan-400'
          : 'text-cyan-700'
        : isDarkMode
          ? 'text-amber-400'
          : 'text-amber-700';

  const activeTitle =
    lens === 'INTUITIVE'
      ? layman.title
      : lens === 'CLASSICAL'
        ? classicalTitle
        : frontierTitle;

  const activeBody =
    lens === 'INTUITIVE'
      ? layman.body
      : lens === 'CLASSICAL'
        ? classicalBody
        : frontierBody;

  return (
    <div
      className={`rounded-lg border transition-colors ${
        isDarkMode
          ? 'bg-[#070a10] border-slate-800/80'
          : 'bg-slate-50/90 border-slate-200'
      }`}
    >
      {/* Compact Header / Accordion Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
        <button
          type="button"
          onClick={() => setExpanded(e => !e)}
          aria-expanded={expanded}
          className="flex items-center gap-2 text-left min-w-0 flex-1 group"
        >
          <span className={`text-[10px] font-mono shrink-0 ${lensBadgeColor}`}>
            {lensBadgeLabel}
          </span>
          <span className="text-slate-600 shrink-0" aria-hidden="true">·</span>
          <span
            className={`text-xs font-medium truncate ${
              isDarkMode
                ? 'text-slate-200 group-hover:text-white'
                : 'text-slate-800 group-hover:text-slate-950'
            }`}
          >
            {activeTitle}
          </span>
          <span className="text-slate-500 shrink-0 ml-auto sm:ml-1">
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </span>
        </button>

        {expanded && (
          <DualLensSwitch
            lens={lens}
            onChange={(nextLens) => {
              setLens(nextLens);
              setExpanded(true);
            }}
            laymanLabel="Intuitive"
            classicalLabel="Empirical"
            frontierLabel="Frontier"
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

          {lens === 'INTUITIVE' && layman.takeaway && (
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
          {lens === 'CLASSICAL' && classicalFormula && (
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
          {lens === 'FRONTIER' && frontierCitation && (
            <div
              className={`mt-2.5 pt-2 border-t text-[11px] font-mono break-words ${
                isDarkMode
                  ? 'border-slate-800/60 text-amber-400/85'
                  : 'border-slate-200/80 text-amber-800'
              }`}
            >
              {frontierCitation}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
