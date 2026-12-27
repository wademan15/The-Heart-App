import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Check, Play, Square } from 'lucide-react';
import { useTrainingProgram } from '../../../hooks/useSessionVoice';
import { toDateKey, type CalmPracticeEntry } from '../../../services/calmSessionJournal';
import { loadDailyReadings, subscribeDailyReadings } from '../../../services/dailyReading';
import {
  cancelDailyReading,
  getReadingRun,
  startDailyReading,
  subscribeReadingRun
} from '../../../services/dailyReadingRunner';
import { getLiveHeart, subscribeLiveHeart } from '../../../services/liveHeart';
import { subscribePersonalResonanceProfile } from '../../../services/resonanceProfileStore';
import {
  describeToday,
  getPersonalPace,
  suggestToday,
  type SkippableKind
} from '../../../services/todaySuggestion';
import { STOP_TEXT, fmtClock } from '../../journey/DailyReadingCard';

interface TodayCardProps {
  isDarkMode: boolean;
  /** Demo heart or replay: a session can run, but it never counts. */
  isDemo: boolean;
  isReplaying: boolean;
  journal: readonly CalmPracticeEntry[];
  onStartProgramSession: () => void;
  onOpenSweetSpot: () => void;
  onStartAtPace: (rateBpm: number) => void;
}

/** Kept outside React so leaving Home and coming back does not ask again. */
let skippedOn: { dayKey: string; kinds: SkippableKind[] } = { dayKey: '', kinds: [] };

/** Home, right under the living wave: what to do today, in one line and one button. */
export const TodayCard: React.FC<TodayCardProps> = ({
  isDarkMode,
  isDemo,
  isReplaying,
  journal,
  onStartProgramSession,
  onOpenSweetSpot,
  onStartAtPace
}) => {
  const program = useTrainingProgram();
  const run = useSyncExternalStore(subscribeReadingRun, getReadingRun);
  const hasSensor = useSyncExternalStore(subscribeLiveHeart, () => getLiveHeart().source !== null);
  const [readings, setReadings] = useState(loadDailyReadings);
  useEffect(() => subscribeDailyReadings(setReadings), []);
  const [personalPace, setPersonalPace] = useState(getPersonalPace);
  useEffect(() => subscribePersonalResonanceProfile(() => setPersonalPace(getPersonalPace())), []);
  const [skips, setSkips] = useState(0);

  const todayKey = toDateKey(Date.now());
  const suggestion = useMemo(
    () =>
      suggestToday({
        todayKey,
        program,
        readings,
        journal,
        hasSensor,
        personalPace,
        skipped: skippedOn.dayKey === todayKey ? skippedOn.kinds : []
      }),
    [todayKey, program, readings, journal, hasSensor, personalPace, skips]
  );
  const words = describeToday(suggestion);

  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strong = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const card = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.80)]';

  const act = () => {
    if (suggestion.kind === 'reading') startDailyReading();
    else if (suggestion.kind === 'pace') onOpenSweetSpot();
    else if (suggestion.kind === 'session') onStartProgramSession();
    else if (suggestion.kind === 'breathe') onStartAtPace(suggestion.rateBpm);
  };

  const skip = (kind: SkippableKind) => {
    const kinds = skippedOn.dayKey === todayKey ? skippedOn.kinds : [];
    skippedOn = { dayKey: todayKey, kinds: [...kinds, kind] };
    setSkips(n => n + 1);
  };

  const why =
    suggestion.kind === 'reading' && run.stopped
      ? STOP_TEXT[run.stopped]
      : suggestion.kind === 'session' && isDemo
        ? isReplaying
          ? "A session won't count while a recording plays."
          : "Try it with the demo heart. To make it count, turn the demo off first."
        : words.why;

  return (
    <section
      aria-label="Today"
      data-today-suggestion={run.running ? 'reading' : suggestion.kind}
      className={`rounded-2xl border p-4 sm:px-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 ${card}`}
    >
      <div className="flex-1 basis-[200px] min-w-0 space-y-0.5">
        <h2 className={`text-xs font-medium ${muted}`}>
          {suggestion.kind === 'session' && !run.running
            ? `Today · Week ${suggestion.step.week}, session ${suggestion.step.session}`
            : 'Today'}
        </h2>
        <div className={`text-sm font-semibold ${strong}`}>
          {run.running ? 'Your daily reading' : words.title}
          {!run.running && words.minutes !== null && (
            <span className={`ml-2 text-xs font-normal tabular-nums ${muted}`}>{`${words.minutes} min`}</span>
          )}
        </div>
        <p className={`text-xs leading-snug ${muted}`}>
          {run.running ? 'Sit still and breathe as you normally do.' : why}
        </p>
      </div>

      {run.running ? (
        <div className="flex items-center gap-3 shrink-0">
          <span className={`text-xl font-mono font-bold tabular-nums ${strong}`}>{fmtClock(run.remainingSec)}</span>
          <button
            type="button"
            onClick={cancelDailyReading}
            className={`h-11 px-4 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${
              isDarkMode ? 'border-slate-800 text-slate-300' : 'border-slate-200 text-slate-700'
            }`}
          >
            <Square size={10} fill="currentColor" />
            <span>Stop</span>
          </button>
        </div>
      ) : words.action ? (
        <div className="flex items-center gap-3 shrink-0">
          {(suggestion.kind === 'reading' || suggestion.kind === 'pace') && (
            <button
              type="button"
              onClick={() => skip(suggestion.kind)}
              className={`h-11 px-1 text-xs font-medium hover:underline ${muted}`}
            >
              Not today
            </button>
          )}
          <button
            type="button"
            onClick={act}
            className="h-11 px-5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--ht-primary)', color: 'var(--ht-primary-on)' }}
          >
            <Play size={12} fill="currentColor" />
            <span>{words.action}</span>
          </button>
        </div>
      ) : (
        <Check size={18} aria-hidden="true" className={`shrink-0 ${muted}`} />
      )}
    </section>
  );
};
