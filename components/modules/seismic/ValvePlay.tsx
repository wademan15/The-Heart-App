import React, { Suspense, lazy, useState } from 'react';
import { Play, RotateCcw, Square, VolumeX } from 'lucide-react';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { valveSession } from '../../../services/valveSession';
import { SpokenLine } from '../vagalHub/IntuitiveBentoPrimitives';
import { ValveHeartStage } from './ValveHeartStage';
import { mmss } from './valveCanvas';
import { spokenTime } from './valveGuide';
import type { ValveModel } from './valveModel';

/** The private copy only: a demo person who moves first, then settles. */
const DemoMove = import.meta.env.VITE_DIAL_IN === '1' ? lazy(() => import('./DemoMove')) : null;

const big =
  'min-h-14 min-w-44 px-8 inline-flex items-center justify-center gap-2.5 rounded-full bg-white text-lg font-semibold text-black transition-opacity hover:opacity-90';
const small =
  'min-h-11 px-5 inline-flex items-center justify-center gap-2 rounded-full border border-white/30 bg-black/40 text-sm font-medium text-white hover:bg-black/60';

/** The whole game: be still, and the heart comes through. One line, one button, one bar. */
export const ValvePlay: React.FC<{ v: ValveModel; className: string; simple?: boolean }> = ({ v, className, simple = false }) => {
  const [playing, setPlaying] = useState(valveSession.begun);
  const [ended, setEnded] = useState<number | null>(null);
  const sentence = useCalmReadout(v.sentence);
  const goal = mmss(v.goalSec);

  const start = () => {
    valveSession.begin(Date.now());
    setEnded(null);
    setPlaying(true);
    if (v.soundOn && !v.listening) v.onListen();
  };
  const stop = () => {
    setEnded(valveSession.quietSec);
    setPlaying(false);
    valveSession.pause();
    if (v.listening) v.onListen();
  };


  return (
    <ValveHeartStage view={v.view} names={playing && !simple} low={0.1} isHidden={v.isHidden} isPowered={v.isPowered} className={className}>
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-gradient-to-t from-black via-black/75 to-transparent px-5 pb-5 pt-24 text-center text-white">
        {playing ? (
          <>
            <SpokenLine
              text={sentence}
              className={`text-xl sm:text-2xl font-semibold leading-tight tracking-tight transition-colors duration-1000 ${v.atGoal ? 'text-amber-200' : 'text-white'}`}
            />
            <div className="flex w-full max-w-md items-center gap-3" role="progressbar" aria-label="Time still" aria-valuemin={0} aria-valuemax={Math.round(v.goalSec)} aria-valuenow={Math.floor(v.quietSec)}>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/20">
                <div
                  className={`h-full rounded-full transition-all duration-700 ease-linear ${v.atGoal ? 'bg-amber-300' : 'bg-white'}`}
                  style={{ width: `${Math.min(100, (100 * v.quietSec) / Math.max(1, v.goalSec))}%` }}
                />
              </div>
              {!simple && <span className="text-sm tabular-nums text-white/85">{v.quietSec < v.goalSec ? `${mmss(v.quietSec)} of ${goal} still` : `${mmss(v.quietSec)} still`}</span>}
            </div>
            <button type="button" onClick={stop} className={small}>
              <Square size={12} fill="currentColor" aria-hidden="true" />
              Stop
            </button>
          </>
        ) : ended !== null ? (
          <>
            <h3 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              {ended >= 1 ? `You were still for ${spokenTime(ended)}` : 'Your heart is here when you want it'}
            </h3>
            <button type="button" onClick={start} className={big}>
              <RotateCcw size={18} aria-hidden="true" />
              Again
            </button>
          </>
        ) : (
          <>
            <h3 className="text-2xl sm:text-3xl font-semibold tracking-tight">Be still. Hear your heart.</h3>
            {!simple && (
              <p className="max-w-[34ch] text-base leading-snug text-white/85">
                Moving makes static. Being still clears it. Your goal is {spokenGoal(v.goalSec)}.
              </p>
            )}
            <button type="button" onClick={start} className={big}>
              <Play size={18} fill="currentColor" aria-hidden="true" />
              Start
            </button>
          </>
        )}
        {v.silent && (
          <button type="button" onClick={v.onTurnSoundOn} className={small}>
            <VolumeX size={15} aria-hidden="true" />
            Sound is off. Turn it on
          </button>
        )}
        {DemoMove && (
          <Suspense fallback={null}>
            <DemoMove settles={playing} />
          </Suspense>
        )}
        {v.notice && <p className="text-sm text-white/85" role="status">{v.notice}</p>}
      </div>
    </ValveHeartStage>
  );
};

const spokenGoal = (sec: number) => (Math.round(sec) === 60 ? 'one still minute' : `${mmss(sec)} of stillness`);
