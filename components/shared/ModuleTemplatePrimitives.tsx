import React from 'react';
import { useCalmAdvice, useCalmReadout } from '../../hooks/useCalmReadout';
import { useSteadyHeight } from '../../hooks/useSteadyHeight';
import { readableInk } from '../../services/themeRuntime';

export type ActionAccent = 'cyan' | 'amber' | 'emerald' | 'rose' | 'violet';

const ACCENT_ACTIVE_DARK: Record<ActionAccent, string> = {
  cyan: 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300',
  amber: 'border-amber-500/50 bg-amber-500/15 text-amber-300',
  emerald: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300',
  rose: 'border-rose-500/50 bg-rose-500/15 text-rose-300',
  violet: 'border-violet-500/50 bg-violet-500/15 text-violet-300'
};

const ACCENT_ACTIVE_LIGHT: Record<ActionAccent, string> = {
  cyan: 'border-cyan-400 bg-cyan-50 text-cyan-800',
  amber: 'border-amber-400 bg-amber-50 text-amber-800',
  emerald: 'border-emerald-400 bg-emerald-50 text-emerald-800',
  rose: 'border-rose-400 bg-rose-50 text-rose-800',
  violet: 'border-violet-400 bg-violet-50 text-violet-800'
};

const SEGMENT_ACTIVE_DARK: Record<ActionAccent, string> = {
  cyan: 'bg-slate-800 text-cyan-300',
  amber: 'bg-slate-800 text-amber-300',
  emerald: 'bg-slate-800 text-emerald-300',
  rose: 'bg-slate-800 text-rose-300',
  violet: 'bg-slate-800 text-violet-300'
};

const SEGMENT_ACTIVE_LIGHT: Record<ActionAccent, string> = {
  cyan: 'bg-white text-cyan-700 shadow-sm',
  amber: 'bg-white text-amber-700 shadow-sm',
  emerald: 'bg-white text-emerald-700 shadow-sm',
  rose: 'bg-white text-rose-700 shadow-sm',
  violet: 'bg-white text-violet-700 shadow-sm'
};

const RANGE_ACCENT_HEX: Record<ActionAccent, string> = {
  cyan: '#06b6d4',
  amber: '#f59e0b',
  emerald: '#10b981',
  rose: '#f43f5e',
  violet: '#a855f7'
};

interface HeaderStatusReadoutProps {
  label?: string;
  value: string | number;
  unit?: string;
  accentColor?: string;
}

/**
 * Layer 1 Canonical Header Live Readout.
 * Single compact tabular-nums value for the instrument header bar (desktop md+).
 */
export const HeaderStatusReadout: React.FC<HeaderStatusReadoutProps> = live => {
  const { label, value, unit, accentColor } = useCalmReadout(live);
  return (
    <div className="inline-flex items-baseline gap-1 text-[11px] font-mono tabular-nums whitespace-nowrap">
      {label && <span className="text-slate-500">{label}</span>}
      <span className="font-semibold" style={accentColor ? { color: readableInk(accentColor) } : undefined}>
        {value}
      </span>
      {unit && <span className="text-slate-400">{unit}</span>}
    </div>
  );
};

interface ModuleActionStripProps {
  left?: React.ReactNode;
  right?: React.ReactNode;
  children?: React.ReactNode;
}

/**
 * Layer 2 Canonical Tactile Action Strip.
 * Mobile-safe wrapping toolbar housing mode switches, freeze/baseline controls, or inline parameters.
 */
export const ModuleActionStrip: React.FC<ModuleActionStripProps> = ({
  left,
  right,
  children
}) => {
  if (children) {
    return (
      <div data-module-action-strip="true" className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        {children}
      </div>
    );
  }
  return (
    <div data-module-action-strip="true" className="flex flex-wrap items-center justify-between gap-2 min-w-0">
      <div className="flex flex-wrap items-center gap-1.5 min-w-0">{left}</div>
      {right && <div className="flex flex-wrap items-center gap-1.5 min-w-0">{right}</div>}
    </div>
  );
};

interface ActionToggleButtonProps {
  active?: boolean;
  onClick: () => void;
  icon?: React.ReactNode;
  label: string;
  accent?: ActionAccent;
  isDarkMode?: boolean;
  title?: string;
  disabled?: boolean;
}

/**
 * Uniform touch-safe tactile toggle button for Layer 2 module action strips.
 */
export const ActionToggleButton: React.FC<ActionToggleButtonProps> = ({
  active = false,
  onClick,
  icon,
  label,
  accent = 'cyan',
  isDarkMode = true,
  title,
  disabled = false
}) => {
  const activeCls = isDarkMode ? ACCENT_ACTIVE_DARK[accent] : ACCENT_ACTIVE_LIGHT[accent];
  const inactiveCls = isDarkMode
    ? 'border-[rgb(var(--ht-border-rgb)/0.72)] bg-[rgb(var(--ht-card-inner-rgb)/0.72)] text-slate-300 hover:text-white hover:border-[rgb(var(--ht-metallic-trim-rgb)/0.55)]'
    : 'border-[rgb(var(--ht-border-rgb)/0.75)] bg-[rgb(var(--ht-card-rgb)/0.85)] text-slate-700 hover:text-slate-950 hover:border-[rgb(var(--ht-metallic-trim-rgb)/0.65)]';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      title={title}
      className={`h-8 sm:h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
        active ? activeCls : inactiveCls
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
};

interface SegmentOption<T extends string | number> {
  value: T;
  label: string;
}

interface ActionSegmentedControlProps<T extends string | number> {
  options: SegmentOption<NoInfer<T>>[];
  value: T;
  onChange: (value: NoInfer<T>) => void;
  accent?: ActionAccent;
  isDarkMode?: boolean;
  ariaLabel?: string;
}

/**
 * Uniform segmented selector for window duration, view lens, or analysis scale.
 */
export function ActionSegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  accent = 'cyan',
  isDarkMode = true,
  ariaLabel = 'Mode selector'
}: ActionSegmentedControlProps<T>) {
  const activeCls = isDarkMode ? SEGMENT_ACTIVE_DARK[accent] : SEGMENT_ACTIVE_LIGHT[accent];
  const inactiveCls = isDarkMode
    ? 'text-slate-400 hover:text-slate-200'
    : 'text-slate-600 hover:text-slate-900';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex flex-wrap items-center p-0.5 rounded-lg border max-w-full ${
        isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'
      }`}
    >
      {options.map(opt => {
        const selected = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(opt.value)}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              selected ? activeCls : inactiveCls
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface ActionRangeControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  valueLabel: string;
  onChange: (value: number) => void;
  accent?: ActionAccent;
  isDarkMode?: boolean;
}

/**
 * Compact precision range parameter slider with tabular monospace readout.
 */
export const ActionRangeControl: React.FC<ActionRangeControlProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  valueLabel,
  onChange,
  accent = 'cyan',
  isDarkMode = true
}) => {
  return (
    <div
      className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border min-w-0 ${
        isDarkMode
          ? 'bg-slate-900/60 border-slate-800 text-slate-300'
          : 'bg-slate-50 border-slate-200 text-slate-700'
      }`}
    >
      <span className={`text-[11px] whitespace-nowrap shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
        aria-label={label}
        className="w-20 sm:w-24 h-1.5 cursor-pointer"
        style={{ accentColor: RANGE_ACCENT_HEX[accent] }}
      />
      <span className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${isDarkMode ? 'text-slate-200' : 'text-slate-900'}`}>
        {valueLabel}
      </span>
    </div>
  );
};

interface CoachingCueBarProps {
  text: string;
  prefix?: string;
  accentColor?: string;
  isDarkMode?: boolean;
}

/**
 * Layer 6 Canonical Single-Line Mechanistic Coaching Cue.
 * Explains the live physical mechanism in one calm, readable sentence.
 */
export const CoachingCueBar: React.FC<CoachingCueBarProps> = ({ isDarkMode = true, ...live }) => {
  const { text, prefix, accentColor } = useCalmAdvice(live);
  const bar = useSteadyHeight<HTMLDivElement>(text);
  return (
    <div
      ref={bar}
      className={`text-xs leading-relaxed pt-2.5 border-t ${
        isDarkMode ? 'border-slate-800/70 text-slate-400' : 'border-slate-200 text-slate-600'
      }`}
    >
      {prefix && (
        <span
          className="text-[11px] font-mono font-semibold mr-1.5"
          style={accentColor ? { color: readableInk(accentColor) } : undefined}
        >
          {prefix} ·
        </span>
      )}
      <span>{text}</span>
    </div>
  );
};
