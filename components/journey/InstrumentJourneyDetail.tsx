import React, { useMemo } from 'react';
import { Check } from 'lucide-react';
import type { InstrumentJourneySpec } from '../../config/instrumentJourneys';
import { loadCalmJournal } from '../../services/calmSessionJournal';
import { sessionEnding, type SessionEnding } from '../../services/sessionEnding';
import { isSessionReplay } from '../../services/sessionReplay';
import { ReplayThumb } from './SessionReplayView';
import { formatJourneyValue, type JourneyView, type JourneyVisit } from '../../services/instrumentJourney';

const W = 300;
const H = 64;
const PAD = 6;

interface HistoryLineProps {
  spec: InstrumentJourneySpec;
  view: JourneyView;
  visits: JourneyVisit[];
  color: string;
  isDarkMode: boolean;
}

/** Every saved visit in order, with the goal as a dashed line. */
export const JourneyHistoryLine: React.FC<HistoryLineProps> = ({ spec, view, visits, color, isDarkMode }) => {
  const shown = visits.slice(-40);
  if (shown.length < 2) return null;
  const all = shown.map(v => v.value).concat(view.goal ?? []);
  const lo = Math.min(...all);
  const span = Math.max(Math.max(...all) - lo, spec.minStep);
  const x = (i: number) => PAD + (i / (shown.length - 1)) * (W - PAD * 2);
  const y = (v: number) => H - PAD - ((v - lo) / span) * (H - PAD * 2);
  const day = (at: number) => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const first = shown[0];
  const last = shown[shown.length - 1];
  return (
    <div className="space-y-1 min-w-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="w-full h-16 block"
        role="img"
        aria-label={`${shown.length} visits, from ${formatJourneyValue(spec, first.value)} to ${formatJourneyValue(spec, last.value)}`}
      >
        {view.goal !== null && (
          <line
            x1={PAD}
            x2={W - PAD}
            y1={y(view.goal)}
            y2={y(view.goal)}
            stroke={isDarkMode ? '#94a3b8' : '#64748b'}
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
        )}
        <polyline
          points={shown.map((v, i) => `${x(i)},${y(v.value)}`).join(' ')}
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className={`flex justify-between gap-2 text-[11px] tabular-nums ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
        <span>{`${day(first.at)}: ${formatJourneyValue(spec, first.value)}`}</span>
        <span>{`${day(last.at)}: ${formatJourneyValue(spec, last.value)}`}</span>
      </div>
    </div>
  );
};

/** The newest visit with a replay. A breath session done here keeps its replay in its own entry. */
function lastReplayOf(id: string, visits: JourneyVisit[]): SessionEnding | null {
  const last = [...visits].reverse().find(v => v.replay || v.sessionId);
  if (!last) return null;
  if (last.replay) {
    return { kind: 'visit', id, label: '', durationSec: last.sec, replay: last.replay, source: 'hardware', isPast: true };
  }
  const entry = loadCalmJournal().find(e => e.id === last.sessionId);
  if (!entry || !isSessionReplay(entry.replay)) return null;
  return { kind: 'breath', id: entry.id, label: entry.protocolLabel, durationSec: entry.durationSec, replay: entry.replay, source: entry.source, isPast: true };
}

interface DetailProps extends HistoryLineProps {
  id: string;
  measure: string;
}

/** Start, best, latest and goal, the history, and the steps. Shared by the instrument and the Journey tab. */
export const InstrumentJourneyDetail: React.FC<DetailProps> = ({ id, spec, view, visits, color, isDarkMode, measure }) => {
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strong = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const lastReplay = useMemo(() => lastReplayOf(id, visits), [id, visits]);
  const show = (v: number | null) => (v === null ? 'Not yet' : formatJourneyValue(spec, v));
  const facts: [string, string][] =
    spec.direction === 'range'
      ? [
          ['First', show(visits[0]?.value ?? null)],
          ['Latest', show(view.latest?.value ?? null)],
          ['Your usual range', view.range ? `${view.range[0].toFixed(spec.decimals)} to ${formatJourneyValue(spec, view.range[1])}` : 'Not yet']
        ]
      : [
          ['First', show(visits[0]?.value ?? null)],
          ['Latest', show(view.latest?.value ?? null)],
          ['Best', show(view.best)],
          [view.normal === null ? 'First goal' : 'Your goal', show(view.goal)]
        ];
  return (
    <div className="space-y-3 min-w-0">
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className={`text-[11px] ${muted}`}>{label}</dt>
            <dd className={`text-sm font-semibold tabular-nums ${strong}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <JourneyHistoryLine spec={spec} view={view} visits={visits} color={color} isDarkMode={isDarkMode} />
      {lastReplay && (
        <div className="flex items-center justify-between gap-3">
          <span className={`text-xs ${muted}`}>What your heart did last time</span>
          <ReplayThumb replay={lastReplay.replay} name="your last visit" isDarkMode={isDarkMode} onOpen={() => sessionEnding.open(lastReplay)} />
        </div>
      )}
      <ol className="space-y-1.5" aria-label={`Steps for ${measure}`}>
        {view.steps.map((s, i) => (
          <li key={s.title} className="flex items-start gap-2 text-xs leading-snug">
            <span
              className={`mt-px h-4 w-4 rounded-full border inline-flex items-center justify-center shrink-0 text-[10px] tabular-nums ${
                s.done ? '' : isDarkMode ? 'border-slate-600 text-slate-400' : 'border-slate-300 text-slate-600'
              }`}
              style={s.done ? { borderColor: color, color } : undefined}
            >
              {s.done ? <Check size={10} aria-label="Done" /> : i + 1}
            </span>
            <span className={i === view.current ? strong : muted}>
              <span className="font-medium">{s.title}</span>
              {i === view.current && <span className={muted}>{` ${s.detail}`}</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
};
