import React from 'react';
export interface IntuitiveLiveCoaching {
  text: string;
  tone: 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';
}

export interface IntuitiveBentoSurface {
  cardSurface: string;
  innerSurface: string;
  subtleText: string;
  headingText: string;
}

export function getIntuitiveBentoSurface(isDarkMode: boolean): IntuitiveBentoSurface {
  return {
    cardSurface: isDarkMode
      ? 'bg-[#0b1220]/95 border-slate-800/85'
      : 'bg-white border-slate-200/95 shadow-xs',
    innerSurface: isDarkMode
      ? 'bg-[#070d18] border-slate-800/90'
      : 'bg-slate-50 border-slate-200',
    subtleText: isDarkMode ? 'text-slate-400' : 'text-slate-600',
    headingText: isDarkMode ? 'text-slate-100' : 'text-slate-900'
  };
}

export const IntuitiveCoachingBanner: React.FC<{
  coaching: IntuitiveLiveCoaching;
  isDarkMode: boolean;
}> = ({ coaching, isDarkMode }) => {
  const bannerStyles =
    coaching.tone === 'amber'
      ? isDarkMode
        ? 'border-amber-500/35 bg-amber-950/20 text-amber-100'
        : 'border-amber-300 bg-amber-50 text-amber-950'
      : coaching.tone === 'rose'
        ? isDarkMode
          ? 'border-rose-500/35 bg-rose-950/20 text-rose-100'
          : 'border-rose-300 bg-rose-50 text-rose-950'
        : coaching.tone === 'sky'
          ? isDarkMode
            ? 'border-sky-500/35 bg-sky-950/20 text-sky-100'
            : 'border-sky-300 bg-sky-50 text-sky-950'
          : coaching.tone === 'teal'
            ? isDarkMode
              ? 'border-teal-500/30 bg-teal-950/20 text-teal-100'
              : 'border-teal-300 bg-teal-50/75 text-teal-950'
            : isDarkMode
              ? 'border-slate-800 bg-slate-900/60 text-slate-200'
              : 'border-slate-200 bg-slate-50 text-slate-800';

  const dotColor =
    coaching.tone === 'amber'
      ? isDarkMode
        ? 'bg-amber-400'
        : 'bg-amber-600'
      : coaching.tone === 'rose'
        ? isDarkMode
          ? 'bg-rose-400'
          : 'bg-rose-600'
        : coaching.tone === 'sky'
          ? isDarkMode
            ? 'bg-sky-400'
            : 'bg-sky-600'
          : coaching.tone === 'teal'
            ? isDarkMode
              ? 'bg-teal-400'
              : 'bg-teal-600'
            : isDarkMode
              ? 'bg-slate-400'
              : 'bg-slate-500';

  return (
    <div
      role="status"
      className={`rounded-xl border px-3.5 py-2.5 flex items-center gap-2.5 text-xs leading-snug min-w-0 ${bannerStyles}`}
    >
      <span aria-hidden="true" className={`h-2 w-2 rounded-full shrink-0 ${dotColor}`} />
      <span className="min-w-0 break-words">{coaching.text}</span>
    </div>
  );
};

export const IntuitiveAudioNotice: React.FC<{
  notice: string | null;
  onDismiss: () => void;
  isDarkMode: boolean;
}> = ({ notice, onDismiss, isDarkMode }) => {
  if (!notice) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs min-w-0 ${
        isDarkMode
          ? 'border-amber-500/35 bg-amber-950/20 text-amber-200'
          : 'border-amber-300 bg-amber-50 text-amber-900'
      }`}
    >
      <span className="min-w-0 break-words">{notice}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="text-[11px] font-mono shrink-0 hover:underline"
      >
        Dismiss
      </button>
    </div>
  );
};

export const IntuitiveBentoCard: React.FC<{
  title?: string;
  caption?: string;
  rightHeader?: React.ReactNode;
  isDarkMode: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ title, caption, rightHeader, isDarkMode, className = '', children }) => {
  const { cardSurface, subtleText } = getIntuitiveBentoSurface(isDarkMode);
  return (
    <div className={`rounded-2xl border p-3.5 sm:p-4 flex flex-col gap-2 min-w-0 ${cardSurface} ${className}`}>
      {(title || caption || rightHeader) && (
        <div className="flex flex-col gap-0.5 min-w-0">
          {(title || rightHeader) && (
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              {title && (
                <span className={`text-[11px] font-semibold tracking-wider uppercase ${subtleText}`}>
                  {title}
                </span>
              )}
              {rightHeader}
            </div>
          )}
          {caption && (
            <p className={`text-[11px] leading-snug ${subtleText}`}>{caption}</p>
          )}
        </div>
      )}
      {children}
    </div>
  );
};

export const SegmentedReserveBar: React.FC<{
  pct: number | null;
  isDarkMode: boolean;
  ariaLabel?: string;
}> = ({ pct, isDarkMode, ariaLabel = 'Segmented reserve gauge' }) => {
  const filledSegs = pct !== null ? Math.max(1, Math.round(Math.max(0, Math.min(100, pct)) / 10)) : 0;
  return (
    <div className="grid grid-cols-10 gap-1.5" aria-label={ariaLabel}>
      {Array.from({ length: 10 }, (_, idx) => {
        const lit = idx < filledSegs;
        return (
          <div
            key={idx}
            className={`h-6 rounded-md transition-colors duration-300 ${
              lit
                ? idx >= 6
                  ? isDarkMode
                    ? 'bg-teal-400'
                    : 'bg-teal-600'
                  : isDarkMode
                    ? 'bg-sky-400'
                    : 'bg-sky-600'
                : isDarkMode
                  ? 'bg-slate-800/80'
                  : 'bg-slate-200'
            }`}
          />
        );
      })}
    </div>
  );
};

export const IntuitiveMicroDock: React.FC<{
  left?: React.ReactNode;
  center?: React.ReactNode;
  right?: React.ReactNode;
  hint: string;
  isDarkMode: boolean;
}> = ({ left, center, right, hint, isDarkMode }) => {
  const { cardSurface } = getIntuitiveBentoSurface(isDarkMode);
  return (
    <div className={`rounded-2xl border px-3 py-2.5 flex flex-col gap-2 min-w-0 ${cardSurface}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        {left && <div className="flex flex-wrap items-center gap-2 min-w-0">{left}</div>}
        {center && <div className="flex flex-wrap items-center gap-2 min-w-0">{center}</div>}
        {right && <div className="flex flex-wrap items-center gap-2 ml-auto">{right}</div>}
      </div>
      <div
        className={`pt-2 border-t text-[11px] leading-snug ${
          isDarkMode ? 'border-slate-800/75 text-slate-400' : 'border-slate-200 text-slate-600'
        }`}
      >
        {hint}
      </div>
    </div>
  );
};
