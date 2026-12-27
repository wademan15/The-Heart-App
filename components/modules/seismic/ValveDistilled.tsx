import React, { useCallback, useState } from 'react';
import { Headphones, Wind } from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { valveSession } from '../../../services/valveSession';
import { SpokenLine } from '../vagalHub/IntuitiveBentoPrimitives';
import { ValveHeartStage } from './ValveHeartStage';
import { drawKeptBeats, mmss } from './valveCanvas';
import { spokenTime } from './valveGuide';
import type { ValveModel } from './valveModel';

const button =
  'min-h-11 px-4 inline-flex items-center justify-center gap-2 rounded-xl border text-sm font-medium transition-colors border-white/25 bg-black/40 text-white hover:bg-black/60';
const buttonOn = 'aria-pressed:border-teal-400/60 aria-pressed:bg-teal-500/25 aria-pressed:text-teal-100';
const quiet = 'min-h-11 px-3 text-sm text-white/75 hover:text-white';

/** One heart, one sentence. Nothing to read, nothing to choose. */
export const ValveDistilled: React.FC<{ v: ValveModel; onSeeMore: () => void; onDone: () => void }> = ({ v, onSeeMore, onDone }) => {
  const [ended, setEnded] = useState<{ quietSec: number; longestSec: number } | null>(null);
  const sentence = useCalmReadout(v.sentence);
  const drawKept = useCallback((frame: CanvasDrawContext) => drawKeptBeats(frame, { kept: v.kept }), [v.kept]);
  const named = v.kept.length === 0 && v.quietSec < 26;

  return (
    <ValveHeartStage
      view={v.view}
      names={named && !ended}
      low={0.075}
      isHidden={v.isHidden}
      isPowered={v.isPowered}
      className="h-[calc(100dvh-13rem)] min-h-[460px] max-h-[860px] rounded-2xl"
    >
      {!ended && (
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3.5 bg-gradient-to-t from-black/85 via-black/60 to-transparent px-4 pb-5 pt-20 text-center">
          <SpokenLine
            text={sentence}
            className={`text-xl sm:text-2xl font-semibold leading-tight tracking-tight transition-colors duration-1000 ${v.atGoal ? 'text-amber-200' : 'text-white'}`}
          />
          {v.notice && <p className="text-sm text-white/80" role="status">{v.notice}</p>}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" onClick={v.onListen} aria-pressed={v.listening} className={`${button} ${buttonOn}`}>
              <Headphones size={16} aria-hidden="true" />
              {v.listening ? 'Listening' : 'Listen'}
            </button>
            {v.onBreathe && (
              <button data-breath-twin="true" type="button" onClick={v.onBreathe} aria-pressed={v.breathing} className={`${button} ${buttonOn}`}>
                <Wind size={16} aria-hidden="true" />
                Breathe with it
              </button>
            )}
            <button type="button" onClick={onSeeMore} className={quiet}>See more</button>
            <button
              type="button"
              className={quiet}
              onClick={() => {
                setEnded({ quietSec: valveSession.quietSec, longestSec: valveSession.longestSec });
                onDone();
              }}
            >
              I’m done
            </button>
          </div>
        </div>
      )}
      {ended && (
        <div className="absolute inset-0 grid content-center justify-items-center gap-3 overflow-y-auto bg-black/85 p-6 text-center text-white">
          <h3 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            {ended.quietSec >= 1 ? spokenTime(ended.quietSec) : 'Your heart is here when you want it'}
          </h3>
          <p className="max-w-[44ch] text-base text-white/75">
            {ended.quietSec < 30
              ? 'From 30 quiet seconds on, one beat of the visit is kept.'
              : v.saves
                ? `Longest stretch ${mmss(ended.longestSec)}. This visit’s beat is kept beside your others.`
                : `Longest stretch ${mmss(ended.longestSec)}. This is the demo heart, so nothing is saved. With your strap on, the beat is kept.`}
          </p>
          {v.kept.length > 0 && (
            <div className="h-40 w-full max-w-xl overflow-hidden rounded-xl">
              <CanvasStage themed mode="ondemand" redrawKey={v.kept.length} onDraw={drawKept} ariaLabel="One averaged beat from each visit" />
            </div>
          )}
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <button type="button" className={button} onClick={() => setEnded(null)}>Stay a little longer</button>
            <button type="button" className={quiet} onClick={onSeeMore}>See your beat</button>
          </div>
        </div>
      )}
    </ValveHeartStage>
  );
};
