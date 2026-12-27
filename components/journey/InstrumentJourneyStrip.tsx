import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { INSTRUMENT_JOURNEYS } from '../../config/instrumentJourneys';
import { useInstrumentJourney } from '../../hooks/useInstrumentJourney';
import { MIN_VISIT_SEC, formatJourneyValue, viewJourney } from '../../services/instrumentJourney';
import { useLens } from '../shared/lens';
import { InstrumentJourneyDetail } from './InstrumentJourneyDetail';

const clock = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** Small "Step 2 of 5" in the title row; it brings the journey under the picture into view. */
export const JourneyStepChip: React.FC<{ id: string; isDarkMode: boolean }> = ({ id, isDarkMode }) => {
  const journey = useInstrumentJourney();
  const spec = INSTRUMENT_JOURNEYS[id];
  if (!spec) return null;
  const view = viewJourney(spec, journey.visitsOf(id));
  const place = Math.min(view.current + 1, view.steps.length);
  return (
    <button
      type="button"
      onClick={() => document.getElementById(`journey-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
      aria-label={`Your journey: step ${place} of ${view.steps.length}`}
      title="Show your journey"
      className={`text-[11px] tabular-nums whitespace-nowrap underline-offset-2 hover:underline ${
        isDarkMode ? 'text-slate-400' : 'text-slate-600'
      }`}
    >
      {`Step ${place}/${view.steps.length}`}
    </button>
  );
};

/** The open instrument's own journey: where you are, what moves you on, and the visit running now. */
export const InstrumentJourneyStrip: React.FC<{ id: string; isDarkMode: boolean; color: string }> = ({
  id,
  isDarkMode,
  color
}) => {
  const journey = useInstrumentJourney();
  const { isIntuitive } = useLens();
  const [open, setOpen] = useState(false);
  const spec = INSTRUMENT_JOURNEYS[id];
  if (!spec) return null;

  const visits = journey.visitsOf(id);
  const view = viewJourney(spec, visits);
  const live = journey.getLive();
  const running = live.id === id && live.value !== null;
  const measure = isIntuitive ? spec.label.plain : spec.label.exact;
  const step = view.steps[view.current];
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strong = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  const now = !running
    ? null
    : !live.willSave
      ? 'Demo, not saved'
      : live.atGoal
        ? 'At your goal'
        : spec.mode === 'result'
          ? null
          : live.cleanSec < MIN_VISIT_SEC
            ? `${clock(live.cleanSec)} of ${clock(MIN_VISIT_SEC)}`
            : `Saved, ${clock(live.cleanSec)}`;

  return (
    <section
      id={`journey-${id}`}
      data-instrument-journey={id}
      aria-label="Your journey"
      className={`rounded-xl border p-3 space-y-2.5 min-w-0 ${
        isDarkMode
          ? 'border-[rgb(var(--ht-border-rgb)/0.6)] bg-[rgb(var(--ht-card-inner-rgb)/0.5)]'
          : 'border-[rgb(var(--ht-border-rgb)/0.75)] bg-[rgb(var(--ht-card-rgb)/0.8)]'
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="w-full min-h-[40px] flex items-center justify-between gap-3 text-left"
      >
        <span className="min-w-0">
          <span className={`block text-xs font-semibold ${strong}`}>
            {`Your journey: ${measure}${view.level > 1 ? `, level ${view.level}` : ''}`}
          </span>
          <span className={`block text-xs leading-snug ${muted}`}>
            {step
              ? `${step.title}. ${step.detail}`
              : spec.direction === 'range'
                ? 'You know your range. Each visit keeps it current.'
                : 'Level done. Your next visit starts a new goal.'}
          </span>
        </span>
        <span className="flex items-center gap-2 shrink-0">
          {now && (
            <span
              className={`text-[11px] tabular-nums whitespace-nowrap ${live.atGoal ? 'font-semibold' : muted}`}
              style={live.atGoal && live.willSave ? { color } : undefined}
            >
              {now}
            </span>
          )}
          <ChevronDown size={15} aria-hidden="true" className={`${muted} transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>

      <div className="flex gap-1" aria-hidden="true">
        {view.steps.map(s => (
          <span key={s.title} className={`h-1.5 flex-1 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <span className="block h-full rounded-full" style={{ width: `${s.progress * 100}%`, backgroundColor: color }} />
          </span>
        ))}
      </div>

      {open && (
        <InstrumentJourneyDetail id={id} spec={spec} view={view} visits={visits} color={color} isDarkMode={isDarkMode} measure={measure} />
      )}
      {!open && view.goal !== null && (
        <p className={`text-[11px] ${muted}`}>
          {`${view.normal === null ? 'First goal' : 'Your goal'}: ${formatJourneyValue(spec, view.goal)} ${spec.direction === 'down' ? 'or lower' : 'or higher'}`}
        </p>
      )}
    </section>
  );
};
