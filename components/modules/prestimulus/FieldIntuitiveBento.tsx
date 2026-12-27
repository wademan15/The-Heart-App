import React from 'react';
import { ArrowDown, ArrowUp, Play, Square } from 'lucide-react';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import type { FieldAim } from '../../../services/fieldExperimentDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import {
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  getIntuitiveBentoSurface,
  type IntuitiveLiveCoaching
} from '../vagalHub/IntuitiveBentoPrimitives';
import { formatClock, type FieldPlainText } from './fieldIntuitiveCanvas';

export type FieldMinutes = 5 | 10 | 20;

/** Everything both lens views of the Heart Field share. */
export interface FieldViewProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  experimentSwitch: React.ReactNode;
  recordActions: React.ReactNode;
  isRunning: boolean;
  canStart: boolean;
  startTitle: string;
  aim: FieldAim;
  minutes: FieldMinutes;
  elapsedSec: number;
  onAim: (aim: FieldAim) => void;
  onMinutes: (minutes: FieldMinutes) => void;
  onStart: () => void;
  onStop: () => void;
  drawField: (ctx: CanvasDrawContext) => void;
  isRevealing: boolean;
  fieldRedrawKey: string;
  /** Null until at least one strap run counts */
  drawEvidence: ((ctx: CanvasDrawContext) => void) | null;
  evidenceRedrawKey: string;
}

interface FieldIntuitiveBentoProps extends FieldViewProps {
  coaching: IntuitiveLiveCoaching;
  thisRun: FieldPlainText;
  soFar: FieldPlainText;
}

export const FieldIntuitiveBento: React.FC<FieldIntuitiveBentoProps> = props => {
  const { isDarkMode, isRunning, aim, minutes, elapsedSec } = props;
  // The results turn over together; only the time left counts every second
  const { thisRun, soFar } = useCalmReadout({ thisRun: props.thisRun, soFar: props.soFar });
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const groupClass = `inline-flex items-center gap-0.5 rounded-xl border p-0.5 ${
    isDarkMode ? 'border-slate-700/80 bg-slate-900/70' : 'border-slate-300 bg-slate-100'
  }`;
  const pillClass = (on: boolean) =>
    `inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap border disabled:opacity-60 ${
      on
        ? isDarkMode
          ? 'bg-teal-500/20 text-teal-200 border-teal-500/40'
          : 'bg-white text-teal-800 border-teal-400/70 shadow-2xs'
        : isDarkMode
          ? 'text-slate-400 hover:text-slate-200 border-transparent'
          : 'text-slate-600 hover:text-slate-900 border-transparent'
    }`;

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={props.coaching}
        primary={
          <>
            {props.experimentSwitch}
            {isRunning ? (
              <button
                type="button"
                onClick={props.onStop}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium whitespace-nowrap tabular-nums ${
                  isDarkMode
                    ? 'bg-rose-500/15 border-rose-500/45 text-rose-200 hover:bg-rose-500/25'
                    : 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                }`}
              >
                <Square size={10} fill="currentColor" />
                <span>Stop ({formatClock(minutes * 60 - elapsedSec)} left)</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!props.canStart}
                onClick={props.onStart}
                title={props.startTitle}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Play size={12} fill="currentColor" />
                <span>Start Field Run</span>
              </button>
            )}
          </>
        }
        controls={
          <>
            <div role="group" aria-label="Which way to aim the bits" className={groupClass}>
              {(['up', 'down'] as const).map(a => (
                <button
                  key={a}
                  type="button"
                  disabled={isRunning}
                  aria-pressed={aim === a}
                  title={a === 'up' ? 'Aim for more ones' : 'Aim for more zeros'}
                  onClick={() => props.onAim(a)}
                  className={pillClass(aim === a)}
                >
                  {a === 'up' ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
                  {a === 'up' ? 'Up' : 'Down'}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Run length" className={groupClass}>
              {([5, 10, 20] as const).map(m => (
                <button
                  key={m}
                  type="button"
                  disabled={isRunning}
                  aria-pressed={minutes === m}
                  onClick={() => props.onMinutes(m)}
                  className={pillClass(minutes === m)}
                >
                  {m} min
                </button>
              ))}
            </div>
          </>
        }
      />

      <IntuitiveBentoCard
        title="HEART FIELD"
        className="!order-[-20]"
        caption="A stream of random bits, 200 every second. Aim them up or down with a steady heart, and see if they follow."
        isDarkMode={isDarkMode}
      >
        <div className={`h-[240px] sm:h-[280px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
          <CanvasStage
            onDraw={props.drawField}
            mode={props.isRevealing ? 'continuous' : 'ondemand'}
            redrawKey={props.fieldRedrawKey}
            isMinimized={props.isHidden}
            isPowered={props.isPowered}
            ariaLabel="Path of the random bits, with your heart steadiness under it"
          />
        </div>
      </IntuitiveBentoCard>

      <div className="flex flex-col md:grid md:grid-cols-2 gap-3.5 min-w-0">
        <IntuitiveBentoCard title="THIS RUN" isDarkMode={isDarkMode}>
          <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>{thisRun.headline}</div>
          <p className={`text-xs leading-snug ${subtleText}`}>{thisRun.detail}</p>
        </IntuitiveBentoCard>
        <IntuitiveBentoCard title="EVIDENCE SO FAR" isDarkMode={isDarkMode}>
          <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>{soFar.headline}</div>
          <p className={`text-xs leading-snug ${subtleText}`}>{soFar.detail}</p>
          {props.drawEvidence && (
            <div className={`h-[110px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
              <CanvasStage
                onDraw={props.drawEvidence}
                mode="ondemand"
                redrawKey={props.evidenceRedrawKey}
                isMinimized={props.isHidden}
                isPowered={props.isPowered}
                ariaLabel="How the result moved after each run"
              />
            </div>
          )}
          {props.recordActions}
        </IntuitiveBentoCard>
      </div>
    </div>
  );
};
