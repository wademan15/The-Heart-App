import React, { useMemo, useState } from 'react';
import { useTrainingState } from '../../hooks/useTraining';
import {
  formatZoneTime,
  highSecByDay,
  PERSONAL_AFTER_SESSIONS,
  SESSIONS_PER_LEVEL,
  settledScoresOf
} from '../../services/coherenceTraining';
import { useLens } from '../shared/lens';

interface TrainingPathCardProps {
  isDarkMode: boolean;
  primaryColor: string;
}

const PLOT_H = 72;

const dayLabel = (dateKey: string): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/** Journey, Progress: the level, what the next one takes, today's goal, and two weeks of time in sync. */
export const TrainingPathCard: React.FC<TrainingPathCardProps> = ({ isDarkMode, primaryColor }) => {
  const { isIntuitive } = useLens();
  const { record, thresholds, targetMin, todayHighSec } = useTrainingState();
  const [picked, setPicked] = useState<number | null>(null);
  const days = useMemo(() => highSecByDay(record.sessions, Date.now()), [record.sessions, todayHighSec]);

  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strong = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const cardCls = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.80)]';
  const zoneName = isIntuitive ? 'in sync' : 'in the high zone';
  const maxSec = Math.max(targetMin * 60, ...days.map(d => d.highSec));
  const shown = days[picked ?? days.length - 1];
  const settledCount = settledScoresOf(record).length;

  return (
    <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className={`text-xs font-medium ${muted}`}>Training Path</div>
          <div className="text-2xl font-bold" style={{ color: primaryColor }}>{`Level ${record.level}`}</div>
        </div>
        <div className="text-right space-y-0.5">
          <div className={`text-xs font-medium ${muted}`}>Today</div>
          <div className={`text-sm font-semibold tabular-nums ${strong}`}>
            {`${formatZoneTime(todayHighSec)} of ${targetMin}:00 ${zoneName}`}
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex gap-1" aria-hidden="true">
          {Array.from({ length: SESSIONS_PER_LEVEL }, (_, i) => (
            <span
              key={i}
              className={`h-1.5 flex-1 rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}
              style={i < record.streak ? { backgroundColor: primaryColor } : undefined}
            />
          ))}
        </div>
        <p className={`text-xs leading-snug ${muted}`}>
          {`${record.streak} of ${SESSIONS_PER_LEVEL} sessions toward level ${record.level + 1}. `}
          {isIntuitive
            ? 'Each one lasts 3 minutes or longer, with most of it (60%) in sync, three in a row.'
            : `Goal: 3 min or longer, 60% of counted time at a guide score of ${thresholds.high} or above, three in a row.`}
        </p>
      </div>

      {record.sessions.length > 0 ? (
        <div className="space-y-1">
          <div className={`flex items-baseline justify-between gap-2 text-xs ${muted}`}>
            <span>{isIntuitive ? 'Time in sync, last 14 days' : 'High-zone time, last 14 days'}</span>
            <span className={`tabular-nums ${strong}`}>{`${dayLabel(shown.dateKey)}: ${formatZoneTime(shown.highSec)}`}</span>
          </div>
          <div className="relative" style={{ height: PLOT_H }} onPointerLeave={() => setPicked(null)}>
            <div
              className={`absolute inset-x-0 border-t border-dashed ${isDarkMode ? 'border-slate-600' : 'border-slate-400'}`}
              style={{ bottom: `${((targetMin * 60) / maxSec) * 100}%` }}
            />
            <div className={`absolute inset-0 flex items-end border-b ${isDarkMode ? 'border-slate-700' : 'border-slate-300'}`}>
              {days.map((d, i) => (
                <button
                  key={d.dateKey}
                  type="button"
                  aria-label={`${dayLabel(d.dateKey)}: ${formatZoneTime(d.highSec)} ${zoneName}`}
                  onPointerEnter={() => setPicked(i)}
                  onFocus={() => setPicked(i)}
                  onBlur={() => setPicked(null)}
                  onClick={() => setPicked(i)}
                  className="flex-1 h-full flex items-end justify-center px-px"
                >
                  <span
                    className="block w-full max-w-[20px] rounded-t"
                    style={{
                      height: d.highSec > 0 ? `max(2px, ${(d.highSec / maxSec) * 100}%)` : 0,
                      backgroundColor: primaryColor,
                      opacity: picked === null || picked === i ? 1 : 0.55
                    }}
                  />
                </button>
              ))}
            </div>
          </div>
          <div className={`flex justify-between text-[11px] ${muted}`}>
            <span>{dayLabel(days[0].dateKey)}</span>
            <span>{`Dashed line: today's goal, ${targetMin} min`}</span>
            <span>Today</span>
          </div>
        </div>
      ) : (
        <p className={`text-xs leading-snug ${muted}`}>
          Finish a guided breath with your heart sensor on and your first day appears here.
        </p>
      )}

      <p className={`text-xs leading-snug ${muted}`}>
        {thresholds.personal
          ? isIntuitive
            ? 'Your zones are set from your own recent sessions.'
            : `Zone limits from your last ${Math.min(30, settledCount)} sessions: mid ${thresholds.mid} (median), high ${thresholds.high} (75th percentile plus level step).`
          : `${settledCount} of ${PERSONAL_AFTER_SESSIONS} sessions until your zones are set from your own heart.`}
      </p>
    </div>
  );
};
