import React from 'react';
import { Compass, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { useSessionVoice, useTrainingProgram } from '../../hooks/useSessionVoice';
import { toDateKey } from '../../services/calmSessionJournal';
import { sessionVoice } from '../../services/sessionVoice';
import {
  PROGRAM_LENGTH,
  PROGRAM_WEEKS,
  SESSIONS_PER_WEEK,
  programStep,
  trainingProgram,
  weekResult,
  type ProgramDone
} from '../../services/trainingProgram';
import { useLens } from '../shared/lens';

export interface ProgramCardProps {
  isDarkMode: boolean;
  primaryColor: string;
  hasPersonalPace: boolean;
  isPacerRunning: boolean;
  onStartProgramSession: () => void;
  onOpenSweetSpot: () => void;
}

const renderWeekSummaryRow = (
  done: readonly ProgramDone[],
  weekNum: number,
  zoneName: string,
  isIntuitive: boolean,
  isDarkMode: boolean
) => {
  const res = weekResult(done, weekNum);
  const spec = PROGRAM_WEEKS[weekNum - 1];
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strong = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const rowBorder = isDarkMode ? 'border-slate-800/80' : 'border-slate-200/90';

  const parts: string[] = [`${res.minutes} min`];
  if (res.highShare !== null) {
    parts.push(`${Math.round(res.highShare * 100)}% ${zoneName}`);
  }
  if (res.score !== null) {
    parts.push(`${isIntuitive ? 'score' : 'guide score'} ${res.score}`);
  }

  return (
    <div
      key={weekNum}
      className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-xs ${rowBorder}`}
    >
      <span className={`font-medium ${strong}`}>{`Week ${weekNum}: ${spec?.title ?? ''}`}</span>
      <span className={`font-mono tabular-nums ${muted}`}>{parts.join(' · ')}</span>
    </div>
  );
};

/** Journey, Progress: the four-week guided breathing program, directly above TrainingPathCard. */
export const ProgramCard: React.FC<ProgramCardProps> = ({
  isDarkMode,
  primaryColor,
  hasPersonalPace,
  isPacerRunning,
  onStartProgramSession,
  onOpenSweetSpot
}) => {
  const { isIntuitive } = useLens();
  const program = useTrainingProgram();
  const voice = useSessionVoice();

  const todayKey = toDateKey(Date.now());
  const nextStep = programStep(program.done.length);
  const isComplete = program.done.length >= PROGRAM_LENGTH;
  const isRunning = program.startedKey !== null && !isComplete && nextStep !== null;

  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strong = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const cardCls = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.80)]';
  const subCls = isDarkMode
    ? 'border-slate-800 bg-slate-900/60'
    : 'border-slate-200 bg-slate-50';
  const btnCls = isDarkMode
    ? 'border-slate-800 bg-slate-900/75 text-slate-300 hover:text-white hover:border-slate-700'
    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300';
  const zoneName = isIntuitive ? 'in sync' : 'in the high zone';

  // Finished state
  if (isComplete) {
    const w1 = weekResult(program.done, 1);
    const w4 = weekResult(program.done, 4);
    const bothMeasured =
      (w1.highShare !== null && w4.highShare !== null) ||
      (w1.score !== null && w4.score !== null);

    const compareParts: string[] = [];
    if (w1.highShare !== null && w4.highShare !== null) {
      compareParts.push(
        `${Math.round(w1.highShare * 100)}% to ${Math.round(w4.highShare * 100)}% ${zoneName}`
      );
    }
    if (w1.score !== null && w4.score !== null) {
      compareParts.push(
        `${isIntuitive ? 'score' : 'mean guide score'} ${w1.score} to ${w4.score}`
      );
    }

    return (
      <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
        <div className="space-y-0.5">
          <div className={`text-xs font-medium ${muted}`}>Four-Week Program</div>
          <div className="text-xl font-bold" style={{ color: primaryColor }}>
            Program complete
          </div>
        </div>

        {bothMeasured && compareParts.length > 0 && (
          <p className={`text-xs leading-snug ${strong}`}>
            {`Week 1 to Week 4: ${compareParts.join(', ')}.`}
          </p>
        )}

        <div className="space-y-2">
          {[1, 2, 3, 4].map(w =>
            renderWeekSummaryRow(program.done, w, zoneName, isIntuitive, isDarkMode)
          )}
        </div>

        <button
          type="button"
          onClick={() => trainingProgram.restart(todayKey)}
          className={`h-10 px-4 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${btnCls}`}
        >
          <RotateCcw size={13} />
          <span>Go again</span>
        </button>
      </div>
    );
  }

  // Not started state
  if (!isRunning || !nextStep) {
    const resumeWeek = program.done.length > 0 && nextStep ? nextStep.week : null;
    return (
      <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
        <div className="space-y-1">
          <div className={`text-sm font-semibold ${strong}`}>Four-Week Program</div>
          <p className={`text-xs leading-relaxed ${muted}`}>
            Twenty guided sessions, from 3 minutes to 15. Do about five a week; a missed day costs nothing. With your heart sensor on, each week also shows how closely your heart followed the breath.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {PROGRAM_WEEKS.map(w => (
            <div
              key={w.week}
              className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${subCls}`}
            >
              <span className={`font-medium ${strong}`}>{`Week ${w.week}: ${w.title}`}</span>
              <span className={`font-mono tabular-nums shrink-0 ${muted}`}>
                {`${Math.round(w.durationSec / 60)} min`}
              </span>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => trainingProgram.start(todayKey)}
          className="h-10 px-4 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-opacity hover:opacity-90"
          style={{ backgroundColor: 'var(--ht-primary)', color: 'var(--ht-primary-on)' }}
        >
          <Play size={12} fill="currentColor" />
          <span>{resumeWeek ? `Resume week ${resumeWeek}` : 'Start week 1'}</span>
        </button>
      </div>
    );
  }

  // Running state
  const doneInWeek = nextStep.session - 1;
  const doneToday = program.done.some(d => d.dateKey === todayKey);
  const completedWeeks = Math.floor(program.done.length / SESSIONS_PER_WEEK);
  const stepMin = Math.round(nextStep.durationSec / 60);

  return (
    <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
      <div className="space-y-1">
        <div className={`text-xs font-medium ${muted}`}>Four-Week Program</div>
        <div className={`text-lg font-bold tracking-tight ${strong}`}>
          {`Week ${nextStep.week} of 4: ${nextStep.weekTitle}`}
        </div>
        <p className={`text-xs leading-snug ${muted}`}>{nextStep.aim}</p>
      </div>

      {/* 5 session dots for the active week */}
      <div className="flex items-center gap-2" aria-label={`${doneInWeek} of ${SESSIONS_PER_WEEK} sessions done this week`}>
        <div className="flex items-center gap-1.5" aria-hidden="true">
          {Array.from({ length: SESSIONS_PER_WEEK }, (_, i) => (
            <span
              key={i}
              className={`h-2.5 w-2.5 rounded-full ${
                i < doneInWeek
                  ? ''
                  : isDarkMode
                    ? 'bg-slate-800 border border-slate-700'
                    : 'bg-slate-200 border border-slate-300'
              }`}
              style={i < doneInWeek ? { backgroundColor: primaryColor } : undefined}
            />
          ))}
        </div>
        <span className={`text-xs tabular-nums ${muted}`}>
          {`${doneInWeek} of ${SESSIONS_PER_WEEK} this week`}
        </span>
      </div>

      {/* Next session title, length, and primary controls */}
      <div className={`rounded-xl border p-3 space-y-2.5 ${subCls}`}>
        <div className="space-y-0.5">
          {doneToday && (
            <div className={`text-xs font-semibold ${isDarkMode ? 'text-emerald-300' : 'text-emerald-700'}`}>
              Done for today.
            </div>
          )}
          <div className={`text-sm font-semibold ${strong}`}>
            {`Session ${nextStep.session}: ${nextStep.title}`}
            <span className={`ml-2 text-xs font-mono font-normal tabular-nums ${muted}`}>
              {`${stepMin} min`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isPacerRunning}
            onClick={onStartProgramSession}
            className="h-10 px-4 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--ht-primary)', color: 'var(--ht-primary-on)' }}
          >
            <Play size={12} fill="currentColor" />
            <span>
              {isPacerRunning
                ? 'A session is running.'
                : doneToday
                  ? 'Do the next one now'
                  : 'Start'}
            </span>
          </button>

          {voice.available && (
            <button
              type="button"
              aria-pressed={voice.on}
              onClick={() => sessionVoice.setOn(!voice.on)}
              className={`h-10 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                voice.on
                  ? isDarkMode
                    ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                    : 'border-cyan-600 bg-cyan-50 text-cyan-900'
                  : btnCls
              }`}
            >
              {voice.on ? <Volume2 size={14} /> : <VolumeX size={14} />}
              <span>{voice.on ? 'Spoken guide On' : 'Spoken guide Off'}</span>
            </button>
          )}
        </div>

        {nextStep.week >= 2 && !hasPersonalPace && (
          <div>
            <button
              type="button"
              onClick={onOpenSweetSpot}
              className="min-h-[40px] py-1 text-xs font-medium inline-flex items-center gap-1.5 hover:underline"
              style={{ color: primaryColor }}
            >
              <Compass size={13} />
              <span>Find my best pace first (5 min)</span>
            </button>
          </div>
        )}
      </div>

      {/* Finished weeks summary rows */}
      {completedWeeks > 0 && (
        <div className="space-y-2">
          {Array.from({ length: completedWeeks }, (_, idx) =>
            renderWeekSummaryRow(program.done, idx + 1, zoneName, isIntuitive, isDarkMode)
          )}
        </div>
      )}

      {/* Quiet leave button */}
      <div>
        <button
          type="button"
          onClick={() => trainingProgram.leave()}
          className={`min-h-[40px] text-xs font-medium hover:underline ${muted}`}
        >
          Leave the program
        </button>
      </div>
    </div>
  );
};
