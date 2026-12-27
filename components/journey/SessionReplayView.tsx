import React, { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { RotateCcw } from 'lucide-react';
import { motionPreference } from '../../services/motionPreference';
import { REPLAY_EDGE_SEC, describeReplay, type SessionReplay } from '../../services/sessionReplay';
import { getActiveThemeCanvasPalette, subscribeActiveTheme } from '../../services/themeRuntime';
import { useLens } from '../shared/lens';
import { useWidth } from './useWidth';

const PLAY_MS = 6000;
const PAD_X = 8;
const PAD_Y = 14;

/** The person's heart in light, the start of the guide in sapphire: the Alien world's own colors. */
const ALIEN_INK = {
  heart: 'rgb(241 245 249)',
  breath: 'rgb(96 165 250)',
  zone: 'rgb(148 163 184)',
  grid: 'rgb(148 163 184 / 0.25)'
};

function useReplayInk(isAlien: boolean) {
  const palette = useSyncExternalStore(subscribeActiveTheme, getActiveThemeCanvasPalette);
  return isAlien
    ? ALIEN_INK
    : { heart: palette.waveCore, breath: palette.breathLine, zone: palette.primaryHex, grid: palette.gridLine };
}

interface Drawing {
  x: (step: number) => number;
  y: (bpm: number) => number;
  path: string;
}

/** Slope of the smooth curve at a step; flat ends where a neighbor is missing. */
const slopeAt = (trace: number[], i: number): number => {
  const a = trace[i - 1] > 0 ? trace[i - 1] : trace[i];
  const b = trace[i + 1] > 0 ? trace[i + 1] : trace[i];
  return (b - a) / 2;
};

/** The curve between two steps, so the dot rides exactly on the drawn line. */
function bpmBetween(trace: number[], left: number, part: number): number {
  const right = Math.min(trace.length - 1, left + 1);
  const p2 = part * part;
  const p3 = p2 * part;
  return (
    (2 * p3 - 3 * p2 + 1) * trace[left] +
    (p3 - 2 * p2 + part) * slopeAt(trace, left) +
    (3 * p2 - 2 * p3) * trace[right] +
    (p3 - p2) * slopeAt(trace, right)
  );
}

/** A smooth line through the measured steps, with a gap wherever no beats came. */
function drawTrace(trace: number[], width: number, height: number, padX: number, padY: number): Drawing {
  const real = trace.filter(v => v > 0);
  const middle = (Math.min(...real) + Math.max(...real)) / 2;
  // At least 12 beats from bottom to top, so a steady heart looks steady
  const half = Math.max(6, (Math.max(...real) - Math.min(...real)) / 2);
  const x = (step: number) => padX + (step / (trace.length - 1)) * (width - padX * 2);
  const y = (bpm: number) => height / 2 - ((bpm - middle) / half) * (height / 2 - padY);
  const at = (step: number, bpm: number) => `${x(step).toFixed(1)} ${y(bpm).toFixed(1)}`;
  const parts = trace.map((bpm, i) => {
    if (bpm <= 0) return '';
    if (!(trace[i - 1] > 0)) return `M${at(i, bpm)}`;
    const from = at(i - 2 / 3, trace[i - 1] + slopeAt(trace, i - 1) / 3);
    const to = at(i - 1 / 3, bpm - slopeAt(trace, i) / 3);
    return `C${from} ${to} ${at(i, bpm)}`;
  });
  return { x, y, path: parts.join('') };
}

/** A small still picture of a saved replay; tapping it plays the replay. */
export const ReplayThumb: React.FC<{ replay: SessionReplay; onOpen: () => void; name: string; isDarkMode: boolean }> = ({
  replay,
  onOpen,
  name,
  isDarkMode
}) => {
  const ink = useReplayInk(false);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Replay ${name}`}
      title="Replay"
      className={`h-11 px-2 rounded-lg border inline-flex items-center shrink-0 transition-colors ${
        isDarkMode ? 'border-slate-700 hover:border-slate-500' : 'border-slate-300 hover:border-slate-400'
      }`}
    >
      <svg width={88} height={30} viewBox="0 0 88 30" aria-hidden="true">
        <path
          d={drawTrace(replay.trace, 88, 30, 2, 3).path}
          fill="none"
          stroke={ink.heart}
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
};

interface SessionReplayViewProps {
  replay: SessionReplay;
  isDarkMode: boolean;
  isAlien?: boolean;
}

/**
 * The session in six seconds: the heart's line draws itself from start to end, then the last
 * half minute appears beside the first. With Calm Motion on, all of it is there at once.
 */
export const SessionReplayView: React.FC<SessionReplayViewProps> = ({ replay, isDarkMode, isAlien = false }) => {
  const { isIntuitive, t } = useLens();
  const ink = useReplayInk(isAlien);
  const clipId = useId();
  const [boxRef, width] = useWidth<HTMLDivElement>(320);
  const clipRef = useRef<SVGRectElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const [run, setRun] = useState(0);
  const [done, setDone] = useState(false);

  const height = width < 420 ? 132 : 156;
  const { trace, stepSec, leadSec } = replay;
  const { x, y, path } = drawTrace(trace, width, height, PAD_X, PAD_Y);
  const edgeSteps = REPLAY_EDGE_SEC / stepSec;
  const lastStep = trace.length - 1;

  useEffect(() => {
    const show = (part: number) => {
      const at = part * lastStep;
      const left = Math.floor(at);
      const a = trace[left];
      const b = trace[Math.min(lastStep, left + 1)];
      clipRef.current?.setAttribute('width', String(part >= 1 ? width : x(at)));
      const dot = dotRef.current;
      if (!dot) return;
      dot.setAttribute('cx', String(x(at)));
      if (a > 0 && b > 0) dot.setAttribute('cy', String(y(bpmBetween(trace, left, at - left))));
      dot.setAttribute('opacity', part < 1 && a > 0 && b > 0 ? '1' : '0');
    };
    if (done || motionPreference.isCalm()) {
      show(1);
      setDone(true);
      return;
    }
    let frame = 0;
    let startedAt = 0;
    const tick = (now: number) => {
      startedAt ||= now;
      const part = Math.min(1, (now - startedAt) / PLAY_MS);
      show(part);
      if (part < 1) frame = requestAnimationFrame(tick);
      else setDone(true);
    };
    show(0);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // x and y follow from the replay and the width
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay, width, run, done]);

  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strong = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const rateLabel = t('Heartbeats a minute', 'Mean HR (bpm)');
  const swingLabel = t('Beats of swing', 'HR swing, 15 s (bpm)');
  const sides = [
    {
      name: 'Before',
      when: leadSec > 0 ? `${REPLAY_EDGE_SEC} seconds before you began` : `First ${REPLAY_EDGE_SEC} seconds`,
      moment: replay.before,
      shown: true
    },
    { name: 'After', when: `Last ${REPLAY_EDGE_SEC} seconds`, moment: replay.after, shown: done }
  ];

  return (
    <div data-session-replay={done ? 'done' : 'playing'} className="space-y-2.5 min-w-0">
      <div className="flex items-start justify-between gap-3 min-h-[40px]">
        <p className={`text-sm leading-snug font-medium transition-opacity duration-700 ${strong} ${done ? 'opacity-100' : 'opacity-0'}`}>
          {describeReplay(replay, isIntuitive)}
        </p>
        <button
          type="button"
          onClick={() => {
            setDone(false);
            setRun(n => n + 1);
          }}
          aria-label="Play the replay again"
          title="Play again"
          className={`h-10 w-10 rounded-lg border inline-flex items-center justify-center shrink-0 ${
            isDarkMode ? 'border-slate-700 text-slate-300 hover:text-white' : 'border-slate-300 text-slate-700 hover:text-slate-950'
          }`}
        >
          <RotateCcw size={14} />
        </button>
      </div>

      <div ref={boxRef} className={`w-full min-w-0 rounded-xl overflow-hidden ${isAlien ? '' : 'heart-chart-well'}`}>
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block"
          role="img"
          aria-label={`Your heart rate through the session. ${describeReplay(replay, isIntuitive)}`}
        >
          <clipPath id={clipId}>
            <rect ref={clipRef} x={0} y={0} width={0} height={height} />
          </clipPath>
          <line x1={PAD_X} x2={width - PAD_X} y1={height / 2} y2={height / 2} stroke={ink.grid} />
          <rect x={x(0)} y={0} width={x(edgeSteps) - x(0)} height={height} fill={ink.zone} opacity={0.08} />
          <rect
            x={x(lastStep - edgeSteps)}
            y={0}
            width={x(lastStep) - x(lastStep - edgeSteps)}
            height={height}
            fill={ink.zone}
            opacity={0.08}
          />
          {leadSec > 0 && (
            <line
              x1={x(leadSec / stepSec)}
              x2={x(leadSec / stepSec)}
              y1={0}
              y2={height}
              stroke={ink.breath}
              strokeDasharray="3 4"
              opacity={0.8}
            />
          )}
          <path
            d={path}
            clipPath={`url(#${clipId})`}
            fill="none"
            stroke={ink.heart}
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle ref={dotRef} r={4.5} fill={ink.heart} opacity={0} />
        </svg>
      </div>

      <dl className="grid grid-cols-2 gap-3">
        {sides.map(side => (
          <div key={side.name} className={`min-w-0 transition-opacity duration-700 ${side.shown ? 'opacity-100' : 'opacity-0'}`}>
            <dt className={`text-xs font-semibold ${strong}`}>{side.name}</dt>
            <dd className={`text-[11px] leading-snug ${muted}`}>{side.when}</dd>
            {[
              { label: rateLabel, value: String(Math.round(side.moment.bpm)) },
              { label: swingLabel, value: side.moment.swing.toFixed(isIntuitive ? 0 : 1) }
            ].map(row => (
              <dd key={row.label} className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
                <span className={`text-xl font-semibold font-mono tabular-nums ${strong}`}>{row.value}</span>
                <span className={`text-[11px] ${muted}`}>{row.label}</span>
              </dd>
            ))}
          </div>
        ))}
      </dl>
    </div>
  );
};
