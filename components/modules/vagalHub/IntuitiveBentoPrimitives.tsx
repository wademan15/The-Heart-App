import React, { useContext, useEffect, useId, useRef, useState } from 'react';
import { adviceNamesAction } from '../../../utils/adviceNamesAction';
import { ChevronDown } from 'lucide-react';
import { useCalmAdvice, useCalmReadout, useSpokenLine } from '../../../hooks/useCalmReadout';
import { useInstrumentJourney } from '../../../hooks/useInstrumentJourney';
import { useSteadyHeight } from '../../../hooks/useSteadyHeight';
import { getActiveThemeCanvasPalette } from '../../../services/themeRuntime';
import { ModuleIdContext } from '../../ModuleWrapper';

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
    cardSurface: 'heart-bento-card border-[rgb(var(--ht-border-rgb)/0.78)]',
    innerSurface: 'heart-inner-well border-[rgb(var(--ht-border-rgb)/0.72)]',
    subtleText: isDarkMode ? 'text-slate-400' : 'text-slate-600',
    headingText: isDarkMode ? 'text-slate-100' : 'text-slate-900'
  };
}

function getCoachingToneClasses(tone: IntuitiveLiveCoaching['tone'], isDarkMode: boolean): {
  banner: string;
  text: string;
  dot: string;
} {
  if (tone === 'amber') {
    return {
      banner: isDarkMode ? 'border-amber-500/35 bg-amber-950/20 text-amber-100' : 'border-amber-300 bg-amber-50 text-amber-950',
      text: isDarkMode ? 'text-amber-200' : 'text-amber-900',
      dot: isDarkMode ? 'bg-amber-400' : 'bg-amber-600'
    };
  }
  if (tone === 'rose') {
    return {
      banner: isDarkMode ? 'border-rose-500/35 bg-rose-950/20 text-rose-100' : 'border-rose-300 bg-rose-50 text-rose-950',
      text: isDarkMode ? 'text-rose-200' : 'text-rose-900',
      dot: isDarkMode ? 'bg-rose-400' : 'bg-rose-600'
    };
  }
  if (tone === 'sky') {
    return {
      banner: isDarkMode ? 'border-sky-500/35 bg-sky-950/20 text-sky-100' : 'border-sky-300 bg-sky-50 text-sky-950',
      text: isDarkMode ? 'text-sky-200' : 'text-sky-900',
      dot: isDarkMode ? 'bg-sky-400' : 'bg-sky-600'
    };
  }
  if (tone === 'teal') {
    return {
      banner: isDarkMode ? 'border-teal-500/30 bg-teal-950/20 text-teal-100' : 'border-teal-300 bg-teal-50/75 text-teal-950',
      text: isDarkMode ? 'text-teal-200' : 'text-teal-900',
      dot: isDarkMode ? 'bg-teal-400' : 'bg-teal-600'
    };
  }
  return {
    banner: isDarkMode ? 'border-slate-800 bg-slate-900/60 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-800',
    text: isDarkMode ? 'text-slate-300' : 'text-slate-700',
    dot: isDarkMode ? 'bg-slate-400' : 'bg-slate-500'
  };
}

/** A live line: shown with its numbers, read out by a screen reader again only when its words change. */
export const SpokenLine: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => {
  const spoken = useSpokenLine(text);
  return (
    <>
      <span aria-hidden="true" className={className}>
        {text}
      </span>
      <span role="status" className="sr-only">
        {spoken}
      </span>
    </>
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
  mobilePrimaryPicture?: boolean;
  children: React.ReactNode;
}> = ({
  title: liveTitle,
  caption: liveCaption,
  rightHeader,
  isDarkMode,
  className = '',
  mobilePrimaryPicture = false,
  children
}) => {
  const { cardSurface, subtleText } = getIntuitiveBentoSurface(isDarkMode);
  const { title, caption } = useCalmReadout({ title: liveTitle, caption: liveCaption });
  return (
    <div
      data-intuitive-bento-card="true"
      data-mobile-primary-picture={mobilePrimaryPicture ? 'true' : undefined}
      className={`rounded-2xl border p-3.5 sm:p-4 flex flex-col gap-2 min-w-0 ${cardSurface} ${className}`}
    >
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

/**
 * One quiet line for a card's own score. It stays in the breath colour however high it reads.
 * Only a line that shows the journey's own number (showsJourney) turns gold, while the open
 * instrument is at its goal (config/instrumentJourneys.ts).
 */
export const SegmentedReserveBar: React.FC<{
  pct: number | null;
  isDarkMode: boolean;
  ariaLabel?: string;
  showsJourney?: boolean;
}> = ({ pct: livePct, isDarkMode, ariaLabel = 'Score', showsJourney = false }) => {
  const pct = useCalmReadout(livePct);
  const live = useInstrumentJourney().getLive();
  const id = useContext(ModuleIdContext);
  const atGoal = showsJourney && live.atGoal && live.id === id;
  const palette = getActiveThemeCanvasPalette();
  return (
    <div
      className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800/75' : 'bg-slate-200/85'}`}
      role="img"
      aria-label={pct === null ? ariaLabel : `${ariaLabel}, ${Math.round(pct)} percent`}
    >
      <div
        className="h-full rounded-full transition-[width,background-color] duration-700"
        style={{
          width: `${pct === null ? 0 : Math.max(0, Math.min(100, pct))}%`,
          backgroundColor: atGoal ? palette.goal : palette.breathLine
        }}
      />
    </div>
  );
};

export const IntuitiveRrOnlyFallbackCard: React.FC<{
  featureTitle: string;
  deviceName?: string;
  isDarkMode: boolean;
  onOpenPulse?: () => void;
}> = ({ featureTitle, deviceName, isDarkMode, onOpenPulse }) => {
  const { cardSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  return (
    <div
      className={`rounded-2xl border p-5 flex flex-col items-center justify-center text-center gap-2.5 min-h-[212px] min-w-0 ${cardSurface}`}
    >
      <span
        className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[10px] font-semibold tracking-wide ${
          isDarkMode
            ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
            : 'border-amber-400 bg-amber-50 text-amber-900'
        }`}
      >
        Beat-Timing Sensor Connected
      </span>
      <h4 className={`text-sm font-semibold leading-snug ${headingText}`}>
        {featureTitle} needs a Polar H10 electrical wave
      </h4>
      <p className={`text-xs leading-relaxed max-w-md ${subtleText}`}>
        {deviceName ? `${deviceName} sends` : 'Your connected sensor sends'} beat-to-beat timing rather than the full
        electrical heartbeat wave, so this view stays paused instead of guessing. Your live heart rate and breathing
        swing work right now in Pulse &amp; Rhythm.
      </p>
      {onOpenPulse && (
        <button
          type="button"
          onClick={onOpenPulse}
          className={`mt-1 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            isDarkMode
              ? 'bg-teal-500 hover:bg-teal-400 text-slate-950'
              : 'bg-teal-600 hover:bg-teal-700 text-white'
          }`}
        >
          Open Pulse &amp; Rhythm
        </button>
      )}
    </div>
  );
};

export const IntuitiveDerivedRrNoticeCard: React.FC<{
  featureTitle: string;
  isDarkMode: boolean;
}> = ({ featureTitle, isDarkMode }) => {
  const { cardSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  return (
    <div
      className={`rounded-2xl border p-5 flex flex-col items-center justify-center text-center gap-2.5 min-h-[204px] min-w-0 ${cardSurface}`}
    >
      <span
        className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[10px] font-semibold tracking-wide ${
          isDarkMode
            ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
            : 'border-amber-400 bg-amber-50 text-amber-900'
        }`}
      >
        True Beat-Timing Sensor Needed
      </span>
      <h4 className={`text-sm font-semibold leading-snug ${headingText}`}>
        {featureTitle} needs beat-to-beat timing
      </h4>
      <p className={`text-xs leading-relaxed max-w-md ${subtleText}`}>
        Your sensor sends averaged heart speed rather than individual beat-to-beat timing, so pattern scoring stays
        paused instead of guessing. Connect a Polar H10 or beat-timing chest strap, or try the 6/min Breath Guide.
      </p>
    </div>
  );
};

export const IntuitiveSensorFallbackCard: React.FC<{
  badgeLabel: string;
  title: string;
  description: string;
  isDarkMode: boolean;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ badgeLabel, title, description, isDarkMode, actionLabel, onAction }) => {
  const { cardSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  return (
    <div
      className={`rounded-2xl border p-5 flex flex-col items-center justify-center text-center gap-2.5 min-h-[208px] min-w-0 ${cardSurface}`}
    >
      <span
        className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[10px] font-semibold tracking-wide ${
          isDarkMode
            ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
            : 'border-amber-400 bg-amber-50 text-amber-900'
        }`}
      >
        {badgeLabel}
      </span>
      <h4 className={`text-sm font-semibold leading-snug ${headingText}`}>{title}</h4>
      <p className={`text-xs leading-relaxed max-w-md ${subtleText}`}>{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className={`mt-1 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            isDarkMode
              ? 'bg-teal-500 hover:bg-teal-400 text-slate-950'
              : 'bg-teal-600 hover:bg-teal-700 text-white'
          }`}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};

export const IntuitiveCommandBar: React.FC<{
  primary?: React.ReactNode;
  controls?: React.ReactNode;
  utilities?: React.ReactNode;
  coaching?: IntuitiveLiveCoaching;
  isDarkMode: boolean;
}> = ({ primary, controls, utilities, coaching: liveCoaching, isDarkMode }) => {
  const { cardSurface } = getIntuitiveBentoSurface(isDarkMode);
  const coaching = useCalmAdvice(liveCoaching);
  const adviceRow = useSteadyHeight<HTMLDivElement>(coaching?.text);
  // A phone shows the sentence and the main action; the rest is one tap deeper
  const [showMore, setShowMore] = useState(false);
  const moreId = useId();
  const extras = useRef<HTMLDivElement | null>(null);
  // The sentence never points at a button the phone has tucked away: that one comes out
  const [namesExtra, setNamesExtra] = useState(false);
  const advice = coaching?.text ?? '';
  useEffect(() => {
    let found = false;
    extras.current?.querySelectorAll<HTMLButtonElement>('[data-more-actions] button').forEach(b => {
      const named = adviceNamesAction(advice, b.textContent ?? '');
      b.toggleAttribute('data-named', named);
      found = found || named;
    });
    setNamesExtra(found);
  }, [advice]);
  const moreCls = showMore
    ? ''
    : namesExtra
      ? 'max-sm:contents max-sm:[&_button:not([data-named])]:hidden'
      : 'max-sm:hidden';
  const coachingStyles = coaching ? getCoachingToneClasses(coaching.tone, isDarkMode) : null;
  return (
    <div
      data-intuitive-command-bar="true"
      className={`rounded-2xl border px-3 py-2 flex flex-col gap-2 min-w-0 ${cardSurface}`}
    >
      <div ref={extras} id={moreId} className="flex flex-wrap items-center justify-between max-sm:justify-start gap-2 min-w-0">
        {primary && (
          <div data-intuitive-primary="true" className="flex max-sm:contents flex-wrap items-center gap-2 min-w-0">
            {primary}
          </div>
        )}
        {(controls || utilities) && (
          <button
            type="button"
            onClick={() => setShowMore(v => !v)}
            aria-expanded={showMore}
            aria-controls={moreId}
            className={`sm:hidden ml-auto h-9 px-2.5 inline-flex items-center gap-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
              isDarkMode ? 'text-slate-300' : 'text-slate-700'
            }`}
          >
            <span>{showMore ? 'Less' : 'More'}</span>
            <ChevronDown size={13} aria-hidden="true" className={showMore ? 'rotate-180' : ''} />
          </button>
        )}
        {controls && <div data-more-actions="true" className={`flex flex-wrap items-center gap-2 min-w-0 ${moreCls}`}>{controls}</div>}
        {utilities && <div data-more-actions="true" className={`flex flex-wrap items-center gap-2 ml-auto ${moreCls}`}>{utilities}</div>}
      </div>
      {coaching && coachingStyles && (
        <div
          ref={adviceRow}
          className={`relative max-sm:order-first sm:pt-1.5 sm:border-t max-sm:text-sm flex items-center gap-2 text-xs leading-snug min-w-0 ${
            isDarkMode ? 'border-slate-800/75' : 'border-slate-200'
          } ${coachingStyles.text}`}
        >
          <span aria-hidden="true" className={`h-2 w-2 rounded-full shrink-0 ${coachingStyles.dot}`} />
          <SpokenLine text={coaching.text} className="min-w-0 break-words" />
        </div>
      )}
    </div>
  );
};
