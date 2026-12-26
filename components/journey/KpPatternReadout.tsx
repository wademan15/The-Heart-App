import React, { useEffect, useMemo, useState } from 'react';
import { loadCalmJournal, subscribeCalmJournal } from '../../services/calmSessionJournal';
import { loadDailyReadings, subscribeDailyReadings } from '../../services/dailyReading';
import { buildSamples, findPatterns, MIN_PATTERN_N } from '../../services/sessionPatterns';
import { useLens } from '../shared/lens';

/** "Your Kp pattern" inside Space Weather. Uses daily readings, or sessions while readings are still few. */
export const KpPatternReadout: React.FC<{ isDarkMode: boolean }> = ({ isDarkMode }) => {
  const { isIntuitive, t } = useLens();
  const [sessions, setSessions] = useState(loadCalmJournal);
  const [readings, setReadings] = useState(loadDailyReadings);
  useEffect(() => subscribeCalmJournal(setSessions), []);
  useEffect(() => subscribeDailyReadings(setReadings), []);

  const { result, fromReadings, best } = useMemo(() => {
    const withKp = (outcome: 'reading_ln_rmssd' | 'session_balance') =>
      buildSamples(outcome, sessions, readings).filter(s => typeof s.context?.kp === 'number');
    const r = withKp('reading_ln_rmssd');
    const s = withKp('session_balance');
    const useReadings = r.length >= MIN_PATTERN_N || r.length >= s.length;
    const samples = useReadings ? r : s;
    return {
      result: findPatterns(samples.map(x => ({ ...x, tags: undefined }))).find(p => p.factor === 'kp') ?? null,
      fromReadings: useReadings,
      best: samples.length
    };
  }, [sessions, readings]);

  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const noun = fromReadings ? 'daily readings' : 'sessions';
  const what = fromReadings ? t('beat-to-beat change', 'ln RMSSD') : t('balance', 'after-session balance');

  let line: string;
  if (!result) {
    line = best >= MIN_PATTERN_N
      ? `${best} ${noun} so far, all at the same level. It appears once the level changes.`
      : `${best} of ${MIN_PATTERN_N} ${noun} with a live magnetic level so far.`;
  } else if (Math.abs(result.effect) < 0.005) {
    line = `Your ${what} stays the same when the magnetic field is stirred up.`;
  } else {
    line = `Your ${what} runs ${result.effect > 0 ? 'higher' : 'lower'} when the magnetic field is stirred up.`;
  }

  return (
    <div
      className={`mt-3 rounded-xl border px-3 py-2.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 ${
        isDarkMode ? 'border-slate-800 bg-slate-950/50' : 'border-slate-200 bg-white'
      }`}
    >
      <div className="min-w-0">
        <div className={`text-xs font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
          {t('Your magnetic pattern', 'Your Kp pattern')}
        </div>
        <div className={`text-xs ${muted}`}>{line}</div>
      </div>
      {result && (
        <div className={`text-[11px] tabular-nums ${muted}`}>
          {isIntuitive
            ? `${result.n} ${noun}`
            : `Spearman rho ${result.effect.toFixed(2)} · p ${result.p < 0.001 ? '< 0.001' : result.p.toFixed(3)} · n ${result.n}`}
        </div>
      )}
    </div>
  );
};
