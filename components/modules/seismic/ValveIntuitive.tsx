import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { pictureFromReal } from '../../../services/valvePlayhead';
import { IntuitiveBentoCard, getIntuitiveBentoSurface } from '../vagalHub/IntuitiveBentoPrimitives';
import { ValvePlay } from './ValvePlay';
import { drawKeptBeats, drawOneBeat, stripTimeAt } from './valveCanvas';
import { insideNow } from './valveGuide';
import type { ValveModel } from './valveModel';

/** The same heart and the same game, and underneath it one heartbeat to look inside. */
export const ValveIntuitive: React.FC<{ v: ValveModel }> = ({ v }) => {
  const { isDarkMode } = v;
  const { headingText } = getIntuitiveBentoSurface(isDarkMode);
  const [inside, setInside] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);

  const live = useCallback(() => {
    v.view.current.speed = 'real';
    setInside(null);
  }, [v.view]);
  // Every mode starts live
  useEffect(() => live, [live]);

  const holdAt = (ms: number) => {
    v.view.current.ms = Math.max(-180, Math.min(770, ms));
    v.view.current.speed = 'hold';
    setInside(insideNow(v.view.current.ms));
  };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!strip.current || !v.beat.current) return;
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = strip.current.getBoundingClientRect();
    holdAt(pictureFromReal(stripTimeAt(e.clientX - box.left, box.width, v.beat.current.times), v.beat.current.times));
  };
  const nudge = (e: React.KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 15 : e.key === 'ArrowLeft' ? -15 : 0;
    if (!by) return;
    e.preventDefault();
    holdAt(v.view.current.ms + by);
  };

  const drawStrip = useCallback(
    (frame: CanvasDrawContext) =>
      drawOneBeat(frame, { beat: v.beat.current, calm: null, ms: v.view.current.ms, held: v.view.current.speed !== 'real' }),
    [v.beat, v.view]
  );
  const drawKept = useCallback((frame: CanvasDrawContext) => drawKeptBeats(frame, { kept: v.kept }), [v.kept]);

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      <ValvePlay v={v} className="h-[calc(100dvh-22rem)] min-h-[420px] max-h-[640px] rounded-2xl md:h-[calc(100dvh-19rem)]" />

      <IntuitiveBentoCard title="Inside one heartbeat" isDarkMode={isDarkMode}>
        <div className="flex min-h-9 items-center justify-between gap-3">
          <p className={`text-sm ${headingText}`}>{inside ?? 'Slide your finger across to stop time and look inside.'}</p>
          {inside !== null && (
            <button
              type="button"
              onClick={live}
              className={`h-9 shrink-0 rounded-lg border px-3 text-xs font-medium ${
                isDarkMode ? 'border-slate-700/80 bg-slate-900/70 text-slate-200' : 'border-slate-300 bg-white text-slate-800'
              }`}
            >
              Back to live
            </button>
          )}
        </div>
        <div
          ref={strip}
          role="slider"
          tabIndex={0}
          aria-label="Moment of the beat"
          aria-valuemin={-180}
          aria-valuemax={770}
          aria-valuenow={Math.round(v.view.current.ms)}
          aria-valuetext={inside ?? 'live'}
          onPointerDown={drag}
          onPointerMove={drag}
          onKeyDown={nudge}
          className="h-36 w-full cursor-ew-resize touch-pan-y overflow-hidden rounded-xl"
        >
          <CanvasStage themed onDraw={drawStrip} isMinimized={v.isHidden} isPowered={v.isPowered} ariaLabel="Your averaged beat, with the lub and the dub" />
        </div>
      </IntuitiveBentoCard>

      {v.kept.length > 1 && (
        <IntuitiveBentoCard title="Your heartbeat on each visit" isDarkMode={isDarkMode}>
          <div className="h-32">
            <CanvasStage themed mode="ondemand" redrawKey={`${v.kept.length}-${Math.floor(v.kept[v.kept.length - 1]?.quietSec ?? 0)}`} onDraw={drawKept} ariaLabel="One averaged beat from each visit" />
          </div>
        </IntuitiveBentoCard>
      )}
    </div>
  );
};
