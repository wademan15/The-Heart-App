import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Headphones, Square, Wind } from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { compareTaps, readTaps, type TapReading } from '../../../services/valveStats';
import { pictureFromReal } from '../../../services/valvePlayhead';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { ValveHeartStage, type ValveView } from './ValveHeartStage';
import { drawKeptBeats, drawOneBeat, drawQuietDial, mmss, stripTimeAt } from './valveCanvas';
import { insideNow, pushAgainstCalm } from './valveGuide';
import type { ValveModel } from './valveModel';

const SPEEDS: { id: ValveView['speed']; label: string }[] = [
  { id: 'real', label: 'Live' },
  { id: 'slow', label: 'Slow' },
  { id: 'hold', label: 'Hold' }
];

const USUAL_SEC = 25;
const SLOW_SEC = 40;

type Test =
  | { step: 'idle' }
  | { step: 'usual' | 'slow'; left: number }
  | { step: 'done'; text: string };

/** Averages the taps while the person breathes as usual, then again on the breath guide. */
function useBreathTest(v: ValveModel) {
  const [test, setTest] = useState<Test>({ step: 'idle' });
  const live = useRef(v);
  live.current = v;
  const running = test.step === 'usual' || test.step === 'slow';

  const start = () => {
    if (v.breathing) v.onBreathe?.();
    setTest({ step: 'usual', left: USUAL_SEC });
  };

  useEffect(() => {
    if (!running) return;
    let fromMs = live.current.snap.latestSampleMs;
    let step: 'usual' | 'slow' = 'usual';
    let left = USUAL_SEC;
    let startedGuide = false;
    let before: TapReading | null = null;
    const read = (since: number): TapReading | null => {
      const { snap, evaluation } = live.current;
      if (!evaluation.fiducialsValid) return null;
      return readTaps(snap.beatTraces.filter((_, i) => snap.beatTimesMs[i] >= since), snap.bpm);
    };
    const timer = window.setInterval(() => {
      left -= 1;
      if (left > 0) {
        setTest({ step, left });
        return;
      }
      if (step === 'usual') {
        before = read(fromMs);
        if (!before) {
          setTest({ step: 'done', text: 'There was too much movement to compare. Settle for a moment and try again.' });
          return;
        }
        step = 'slow';
        left = SLOW_SEC;
        if (!live.current.breathing) {
          live.current.onBreathe?.();
          startedGuide = true;
        }
        // The first slow breaths are for finding the pace
        fromMs = live.current.snap.latestSampleMs + 12_000;
        setTest({ step, left });
        return;
      }
      const after = read(fromMs);
      if (!after || !before) {
        setTest({ step: 'done', text: 'There was too much movement to compare. Settle for a moment and try again.' });
        return;
      }
      const taps = {
        stronger: 'Your taps got stronger with slow breaths.',
        softer: 'Your taps got softer with slow breaths.',
        same: 'Your taps stayed about the same with slow breaths.'
      }[compareTaps(before, after)];
      const rate =
        before.bpm !== null && after.bpm !== null && Math.abs(after.bpm - before.bpm) >= 2
          ? ` Your heart went from ${before.bpm} to ${after.bpm} beats a minute.`
          : ' Your heart kept its pace.';
      setTest({ step: 'done', text: taps + rate });
    }, 1000);
    return () => {
      window.clearInterval(timer);
      if (startedGuide && live.current.breathing) live.current.onBreathe?.();
    };
  }, [running]);

  return { test, start, stop: () => setTest({ step: 'idle' }) };
}

export const ValveIntuitive: React.FC<{ v: ValveModel }> = ({ v }) => {
  const { isDarkMode, snap } = v;
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const [speed, setSpeed] = useState<ValveView['speed']>('real');
  const [inside, setInside] = useState('');
  const strip = useRef<HTMLDivElement>(null);
  const breath = useBreathTest(v);

  // Other modes always start live
  useEffect(() => {
    const { view } = v;
    return () => {
      view.current.speed = 'real';
    };
  }, [v.view]);

  const choose = (next: ValveView['speed']) => {
    v.view.current.speed = next;
    setSpeed(next);
    setInside(next === 'real' ? '' : insideNow(v.view.current.ms));
  };

  useEffect(() => {
    if (speed === 'real') return;
    const timer = window.setInterval(() => setInside(insideNow(v.view.current.ms)), 150);
    return () => window.clearInterval(timer);
  }, [speed, v.view]);

  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!strip.current || !v.beat.current) return;
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = strip.current.getBoundingClientRect();
    v.view.current.ms = pictureFromReal(stripTimeAt(e.clientX - box.left, box.width, v.beat.current.times), v.beat.current.times);
    if (speed !== 'hold') choose('hold');
  };

  const nudge = (e: React.KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 15 : e.key === 'ArrowLeft' ? -15 : 0;
    if (!by) return;
    e.preventDefault();
    v.view.current.ms = Math.max(-180, Math.min(770, v.view.current.ms + by));
    choose('hold');
  };

  const drawStrip = useCallback(
    (frame: CanvasDrawContext) =>
      drawOneBeat(frame, {
        beat: v.beat.current,
        calm: v.calm,
        ms: v.view.current.ms,
        held: v.view.current.speed !== 'real'
      }),
    [v.beat, v.calm, v.view]
  );
  const drawDial = useCallback(
    (frame: CanvasDrawContext) => drawQuietDial(frame, { sec: v.quietSec, goal: v.goalSec, atGoal: v.atGoal, quiet: v.open >= 0.72 }),
    [v.quietSec, v.goalSec, v.atGoal, v.open]
  );
  const drawKept = useCallback((frame: CanvasDrawContext) => drawKeptBeats(frame, { kept: v.kept }), [v.kept]);

  const shown = useCalmReadout({
    still: snap.hasData ? snap.stillness : null,
    alike: v.evaluation.fiducialsValid ? snap.consistency : null,
    push: v.evaluation.fiducialsValid && snap.lvetMs !== null ? `${snap.lvetMs} ms` : '--',
    pushSub: pushAgainstCalm(v.evaluation.fiducialsValid ? snap : { lvetMs: null, bpm: null }, v.calm)
  });

  const primary = `h-9 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
    isDarkMode ? 'bg-teal-500 text-slate-950 hover:bg-teal-400' : 'bg-teal-600 text-white hover:bg-teal-700'
  }`;
  const plain = `h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
    isDarkMode ? 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-600' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
  }`;
  const { test } = breath;

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={{ text: v.sentence, tone: v.open >= 0.72 ? 'teal' : 'sky' }}
        primary={
          <>
            <button type="button" onClick={v.onListen} aria-pressed={v.listening} className={primary}>
              {v.listening ? <Square size={11} fill="currentColor" /> : <Headphones size={13} />}
              <span>{v.listening ? 'Stop sound' : 'Listen'}</span>
            </button>
            {v.onBreathe && (
              <button data-breath-twin="true" type="button" onClick={v.onBreathe} aria-pressed={v.breathing} className={plain}>
                <Wind size={13} />
                <span>{v.breathing ? 'Stop breath guide' : 'Breathe with it'}</span>
              </button>
            )}
          </>
        }
      />
      <IntuitiveAudioNotice notice={v.notice} onDismiss={v.onDismissNotice} isDarkMode={isDarkMode} />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_290px] gap-3.5 min-w-0 items-start">
        <IntuitiveBentoCard isDarkMode={isDarkMode} mobilePrimaryPicture>
          <ValveHeartStage view={v.view} names isHidden={v.isHidden} isPowered={v.isPowered} className="h-[340px] sm:h-[430px] rounded-xl" />
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <p className={`min-h-6 text-sm font-semibold ${headingText}`} aria-live="off">
              {speed === 'real' ? 'Your last beats, averaged into one. Drag to look inside.' : inside}
            </p>
            <div role="group" aria-label="Speed of the heart" className={`inline-flex items-center gap-1 p-0.5 rounded-xl border ${innerSurface}`}>
              {SPEEDS.map(s => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={speed === s.id}
                  onClick={() => choose(s.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors ${
                    speed === s.id
                      ? isDarkMode
                        ? 'bg-teal-500/20 text-teal-200 border-teal-400/50'
                        : 'bg-teal-50 text-teal-900 border-teal-500'
                      : `border-transparent ${subtleText}`
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <div
            ref={strip}
            role="slider"
            tabIndex={0}
            aria-label="Moment of the beat"
            aria-valuemin={-180}
            aria-valuemax={770}
            aria-valuenow={Math.round(v.view.current.ms)}
            aria-valuetext={inside || 'live'}
            onPointerDown={drag}
            onPointerMove={drag}
            onKeyDown={nudge}
            className="h-36 w-full cursor-ew-resize overflow-hidden rounded-xl touch-pan-y"
          >
            <CanvasStage themed onDraw={drawStrip} isMinimized={v.isHidden} isPowered={v.isPowered} ariaLabel="Your averaged beat, with the lub and the dub" />
          </div>
        </IntuitiveBentoCard>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3.5 min-w-0">
          <IntuitiveBentoCard title="Quiet time" isDarkMode={isDarkMode}>
            <div className="h-44">
              <CanvasStage
                themed
                mode="ondemand"
                redrawKey={`${Math.floor(v.quietSec)}-${v.goalSec}-${v.atGoal}-${v.open >= 0.72}`}
                onDraw={drawDial}
                isMinimized={v.isHidden}
                isPowered={v.isPowered}
                ariaLabel={`Quiet time ${mmss(v.quietSec)} of ${mmss(v.goalSec)}`}
              />
            </div>
            {[
              { label: 'Stillness', pct: shown.still },
              { label: 'Beats alike', pct: shown.alike }
            ].map(bar => (
              <div key={bar.label} className="grid grid-cols-[76px_1fr_36px] items-center gap-2 text-xs">
                <span className={subtleText}>{bar.label}</span>
                <div className={`h-2 overflow-hidden rounded-full ${isDarkMode ? 'bg-slate-800/90' : 'bg-slate-200'}`}>
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${isDarkMode ? 'bg-teal-400' : 'bg-teal-600'}`}
                    style={{ width: `${bar.pct ?? 0}%` }}
                  />
                </div>
                <span className={`text-right font-mono tabular-nums ${subtleText}`}>{bar.pct === null ? '--' : `${bar.pct}%`}</span>
              </div>
            ))}
            <p className={`text-xs ${subtleText}`}>Longest stretch {mmss(v.longestSec)}</p>
          </IntuitiveBentoCard>
          <IntuitiveBentoCard title="Your push" isDarkMode={isDarkMode}>
            <div className={`text-2xl font-bold tracking-tight ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>{shown.push}</div>
            <p className={`text-xs ${subtleText}`}>{shown.pushSub}</p>
          </IntuitiveBentoCard>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-3.5 min-w-0">
        {v.onBreathe && (
          <IntuitiveBentoCard title="Try it: does slow breathing change your taps?" isDarkMode={isDarkMode}>
            <p className={`text-sm leading-snug ${test.step === 'done' ? headingText : subtleText}`} role="status">
              {test.step === 'idle' && 'Breathe as usual, then along with the breath guide. About a minute.'}
              {test.step === 'usual' && 'Breathe as you usually do.'}
              {test.step === 'slow' && 'Now follow the breath guide.'}
              {test.step === 'done' && test.text}
            </p>
            {test.step === 'usual' || test.step === 'slow' ? (
              <div className="flex items-center gap-3">
                <div className={`h-2 flex-1 overflow-hidden rounded-full ${isDarkMode ? 'bg-slate-800/90' : 'bg-slate-200'}`}>
                  <div
                    className={`h-full transition-all duration-1000 ease-linear ${isDarkMode ? 'bg-teal-400' : 'bg-teal-600'}`}
                    style={{ width: `${(100 * (USUAL_SEC + SLOW_SEC - (test.step === 'usual' ? test.left + SLOW_SEC : test.left))) / (USUAL_SEC + SLOW_SEC)}%` }}
                  />
                </div>
                <button type="button" onClick={breath.stop} className={plain}>Stop</button>
              </div>
            ) : (
              <div>
                <button type="button" onClick={breath.start} disabled={v.open < 0.5} className={`${plain} disabled:opacity-45`}>
                  {test.step === 'done' ? 'Try again' : 'Start'}
                </button>
              </div>
            )}
          </IntuitiveBentoCard>
        )}
        <IntuitiveBentoCard title="A beat from every visit" isDarkMode={isDarkMode}>
          <div className="h-32">
            <CanvasStage themed mode="ondemand" redrawKey={`${v.kept.length}-${Math.floor(v.kept[v.kept.length - 1]?.quietSec ?? 0)}`} onDraw={drawKept} ariaLabel="One averaged beat from each visit" />
          </div>
        </IntuitiveBentoCard>
      </div>
    </div>
  );
};
