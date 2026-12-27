import React, { useCallback, useRef } from 'react';
import { getChartColors, setChartFont } from '../../../services/chartColors';
import type { EarthFieldSnapshot } from '../../../services/earthField';
import { MIN_COUPLING_SEC } from '../../../services/earthFieldDsp';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import type { ScienceLens } from '../../shared/DualLensCard';
import { IntuitiveBentoCard, getIntuitiveBentoSurface } from '../vagalHub/IntuitiveBentoPrimitives';

export type EarthStripHeart = 'live' | 'demo' | 'none';

interface Props {
  field: EarthFieldSnapshot;
  lens: ScienceLens;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  /** Leave out to show the field alone. */
  heart?: EarthStripHeart;
}

const TRACE_SEC = 1800;
const MIN_COUPLING_MIN = MIN_COUPLING_SEC / 60;

const ago = (sec: number) => (sec < 90 ? `${sec} seconds ago` : `${Math.round(sec / 60)} minutes ago`);
const size = (nT: number) => (nT >= 10 ? nT.toFixed(0) : nT >= 1 ? nT.toFixed(1) : nT.toFixed(2));

function drawTrace({ ctx, width, height }: CanvasDrawContext, field: EarthFieldSnapshot, dark: boolean): void {
  void dark;
  const c = getChartColors();
  ctx.clearRect(0, 0, width, height);
  const { nT, periodSec } = field;
  const first = Math.max(0, nT.length - Math.floor(TRACE_SEC / periodSec) - 1);
  let min = Infinity;
  let max = -Infinity;
  for (let i = first; i < nT.length; i++) {
    const v = nT[i];
    if (v === null) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min)) return;
  const top = 20;
  const bottom = height - 20;
  const left = 8;
  const right = width - 8;
  const span = Math.max(max - min, 0.05);
  const mid = (max + min) / 2;
  const y = (v: number) => (top + bottom) / 2 - ((v - mid) / span) * (bottom - top);
  const x = (i: number) => right - (((nT.length - 1 - i) * periodSec) / TRACE_SEC) * (right - left);

  ctx.strokeStyle = c.grid;
  ctx.lineWidth = 1;
  for (const m of [30, 20, 10, 0]) {
    const gx = Math.round(right - (m / 30) * (right - left)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(gx, top);
    ctx.lineTo(gx, bottom);
    ctx.stroke();
  }

  ctx.strokeStyle = c.heartSoft;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  let pen = false;
  for (let i = first; i < nT.length; i++) {
    const v = nT[i];
    if (v === null) {
      pen = false;
      continue;
    }
    if (pen) ctx.lineTo(x(i), y(v));
    else ctx.moveTo(x(i), y(v));
    pen = true;
  }
  ctx.stroke();

  ctx.fillStyle = c.muted;
  setChartFont(ctx, 10, 'body', 500);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillText(`${size(max - min)} nT from low to high`, left, 13);
  setChartFont(ctx, 10, 'number', 500);
  ctx.fillText('30 min ago', left, height - 6);
  ctx.textAlign = 'right';
  setChartFont(ctx, 10, 'body', 500);
  ctx.fillText(field.source === 'GOES_1M' ? 'newest reading' : 'now', right, height - 6);
}

interface Tile {
  title: string;
  value: string;
  sub: string;
}

function rippleTile(field: EarthFieldSnapshot, intuitive: boolean): Tile {
  const p = field.pulsations.strongest;
  const title = intuitive ? 'Strongest ripple' : 'Strongest pulsation';
  if (!p && field.pulsations.bands.length > 0) {
    return { title, value: 'Still', sub: intuitive ? 'The field is almost flat right now.' : 'No pulsation above 0.02 nT.' };
  }
  if (!p) return { title, value: '--', sub: intuitive ? 'Needs a longer unbroken stretch of field.' : 'Gap inside the analysis window.' };
  const every = 1000 / p.mHz;
  return intuitive
    ? {
        title,
        value: every < 90 ? `Every ${Math.round(every)} s` : `Every ${(every / 60).toFixed(1)} min`,
        sub: `A slow wave in the field, ${size(p.nT)} nanotesla high.`
      }
    : {
        title,
        value: `${p.mHz.toFixed(1)} mHz`,
        sub: `${size(p.nT)} nT amplitude, ${p.band === 'PC5' ? 'Pc5' : p.band === 'PC4' ? 'Pc4' : 'Pc3'} band.`
      };
}

function heartTile(field: EarthFieldSnapshot, heart: EarthStripHeart, lens: ScienceLens): Tile {
  const intuitive = lens === 'INTUITIVE';
  const title = intuitive ? 'Heart and Earth together' : lens === 'CLASSICAL' ? 'RR-field coherence' : 'Heart-Earth coupling';
  if (field.source === 'GOES_1M') {
    return {
      title,
      value: '--',
      sub: intuitive
        ? 'Needs a ground station. The satellite reads too slowly to follow a heartbeat.'
        : 'Needs 1 s ground data. GOES samples at 60 s, below the 10-100 mHz band.'
    };
  }
  if (heart !== 'live') {
    return {
      title,
      value: '--',
      sub: heart === 'demo' ? 'Uses your own beats, not the demo.' : 'Connect a heart sensor to compare your beats with this field.'
    };
  }
  const c = field.coupling;
  if (!c) {
    return {
      title,
      value: `${Math.min(MIN_COUPLING_MIN, Math.floor(field.overlapMin))} of ${MIN_COUPLING_MIN} min`,
      sub: intuitive ? 'Listening to your heart and the field side by side.' : 'Unbroken overlap of beats and 1 s field data.'
    };
  }
  const beaten = Math.round(c.beatsShare * c.copies);
  const mins = Math.floor(c.minutes);
  return intuitive
    ? {
        title,
        value: `${beaten} of ${c.copies}`,
        sub: `Over ${mins} minutes, your heart moved with the field more closely than ${beaten} of ${c.copies} scrambled copies of itself.`
      }
    : {
        title,
        value: c.coherence.toFixed(3),
        sub: `Mean MSC 10-100 mHz over ${mins} min. Above ${beaten} of ${c.copies} phase-randomized surrogates.`
      };
}

/** The Earth's magnetic field measured now, its strongest ripple, and how the heart moves with it. */
export const EarthFieldStrip: React.FC<Props> = ({ field, lens, isDarkMode, isHidden, isPowered, heart }) => {
  const intuitive = lens === 'INTUITIVE';
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const stateRef = useRef({ field, isDarkMode });
  stateRef.current = { field, isDarkMode };
  const onDraw = useCallback(
    (frame: CanvasDrawContext) => drawTrace(frame, stateRef.current.field, stateRef.current.isDarkMode),
    []
  );

  const live = field.source === 'USGS_1S' || field.source === 'GOES_1M';
  const measuredBy = field.source === 'GOES_1M' ? `the ${field.station} satellite` : field.station;
  const caption = !live
    ? undefined
    : intuitive
      ? `Measured by ${field.source === 'GOES_1M' ? measuredBy : `the station in ${measuredBy}`}, ${ago(field.lagSec ?? 0)}.`
      : field.source === 'GOES_1M'
        ? `NOAA ${field.station}, Hp, 1 min samples. Newest ${ago(field.lagSec ?? 0)}.`
        : `USGS ${field.station}, H, 1 s samples. Newest ${ago(field.lagSec ?? 0)}.`;

  const tiles = live ? [rippleTile(field, intuitive), ...(heart ? [heartTile(field, heart, lens)] : [])] : [];

  return (
    <IntuitiveBentoCard
      title={intuitive ? "Earth's magnetic field, live" : 'Geomagnetic field, live'}
      caption={caption}
      isDarkMode={isDarkMode}
    >
      {!live ? (
        <p role="status" className={`text-xs leading-snug ${subtleText}`}>
          {field.source === 'LOADING'
            ? 'Reaching the nearest magnetic station.'
            : 'The magnetic stations cannot be reached right now. Trying again every minute.'}
        </p>
      ) : (
        <div className={`grid grid-cols-1 gap-3 min-w-0 ${heart ? 'md:grid-cols-[1fr_minmax(220px,300px)]' : ''}`}>
          <div className={`h-[132px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
            <CanvasStage
              themed
              mode="ondemand"
              redrawKey={`${field.source}-${field.startSec}-${field.nT.length}-${isDarkMode}`}
              onDraw={onDraw}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Earth's magnetic field over the last 30 minutes"
            />
          </div>
          <div className={`grid gap-3 min-w-0 ${heart ? 'grid-cols-2 md:grid-cols-1' : 'grid-cols-1'}`}>
            {tiles.map(t => (
              <div key={t.title} className="min-w-0">
                <div className={`text-[11px] ${subtleText}`}>{t.title}</div>
                <div className={`text-xl font-bold tabular-nums leading-tight ${headingText}`}>{t.value}</div>
                <p className={`text-[11px] leading-snug ${subtleText}`}>{t.sub}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </IntuitiveBentoCard>
  );
};
