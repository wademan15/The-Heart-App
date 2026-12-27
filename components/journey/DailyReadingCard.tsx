import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { MapPin, Play, Square, Trash2 } from 'lucide-react';
import {
  computeNormalRange,
  computeReadingStreak,
  computeRollingMean,
  dayIndex,
  deleteDailyReading,
  loadDailyReadings,
  MIN_READINGS_FOR_RANGE,
  RANGE_DAYS,
  subscribeDailyReadings,
  updateDailyReadingTags,
  type DailyReading,
  type NormalRange,
  type RangeState
} from '../../services/dailyReading';
import {
  cancelDailyReading,
  getReadingRun,
  startDailyReading,
  subscribeReadingRun,
  type ReadingStop
} from '../../services/dailyReadingRunner';
import { toDateKey } from '../../services/calmSessionJournal';
import { loadSkyLocation, saveSkyLocation, type CosmicContext } from '../../services/cosmicContext';
import { getLiveHeart, subscribeLiveHeart } from '../../services/liveHeart';
import { useLens } from '../shared/lens';
import { SessionTagRow } from './SessionTagRow';
import { useWidth } from './useWidth';

interface DailyReadingCardProps {
  isDarkMode: boolean;
  primaryColor: string;
}

const STATE_TEXT: Record<RangeState, string> = {
  within: 'Within your normal',
  above: 'Above your normal',
  below: 'Below your normal'
};

export const STOP_TEXT: Record<ReadingStop, string> = {
  signal_lost: 'The signal dropped, so this reading was not saved. Check the sensor and start again.',
  paced: 'A guided breath started, so this reading was not saved. The daily reading uses your natural breath.',
  unclear: 'Too many beats were unclear, so this reading was not saved. Settle the sensor and start again.',
  storage: 'This browser would not store the reading. Free some space or leave private browsing, then start again.'
};

export const fmtClock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

function skyLine(c: CosmicContext, isIntuitive: boolean): string {
  const parts: string[] = [];
  if (c.kp !== null) parts.push(isIntuitive ? `Magnetic activity ${c.kp.toFixed(1)} of 9` : `Kp ${c.kp.toFixed(1)}`);
  if (c.windSpeedKmS !== null) parts.push(`Solar wind ${Math.round(c.windSpeedKmS)} km/s`);
  if (!isIntuitive && c.bzNt !== null) parts.push(`Bz ${c.bzNt.toFixed(1)} nT`);
  parts.push(`Moon ${Math.round(c.moonIllumination * 100)}% lit`);
  if (!isIntuitive) {
    const h = Math.floor(c.siderealHours);
    parts.push(`LST ${h}h ${String(Math.floor((c.siderealHours - h) * 60)).padStart(2, '0')}m`);
  }
  return parts.join(' · ');
}

const H = 170;
const PAD = { l: 38, r: 10, t: 12, b: 22 };

const TrendChart: React.FC<{
  readings: DailyReading[];
  range: NormalRange | null;
  isDarkMode: boolean;
  primaryColor: string;
  isIntuitive: boolean;
}> = ({ readings, range, isDarkMode, primaryColor, isIntuitive }) => {
  const [boxRef, W] = useWidth<HTMLElement>();
  const today = dayIndex(toDateKey(Date.now()));
  const shown = readings.filter(r => today - dayIndex(r.dateKey) <= RANGE_DAYS);
  const firstDay = Math.min(today - 13, ...shown.map(r => dayIndex(r.dateKey)));
  const values = shown.map(r => r.lnRmssd).concat(range ? [range.low, range.high] : []);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max(0.08, (max - min) * 0.15);
  const lo = min - pad;
  const hi = max + pad;
  const x = (day: number) => PAD.l + ((day - firstDay) / (today - firstDay)) * (W - PAD.l - PAD.r);
  const y = (v: number) => H - PAD.b - ((v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);

  // Spacing is even in ln RMSSD. Intuitive labels the same heights in milliseconds.
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad];
  const rolling = computeRollingMean(readings).filter(p => p.day >= firstDay);
  const text = isDarkMode ? '#94a3b8' : '#475569';
  const daysBack = today - firstDay;

  return (
    <figure ref={boxRef} className="space-y-1.5">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto block"
        role="img"
        aria-label={`Daily readings over the last ${daysBack} days`}
      >
        {range && (
          <rect
            x={PAD.l}
            width={W - PAD.l - PAD.r}
            y={y(range.high)}
            height={Math.max(1, y(range.low) - y(range.high))}
            fill={primaryColor}
            opacity={0.14}
          />
        )}
        {ticks.map(v => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke={text} strokeOpacity={0.18} />
            <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill={text}>
              {isIntuitive ? Math.round(Math.exp(v)) : v.toFixed(2)}
            </text>
          </g>
        ))}
        <polyline
          points={rolling.map(p => `${x(p.day)},${y(p.mean)}`).join(' ')}
          fill="none"
          stroke={primaryColor}
          strokeWidth={2}
          strokeLinejoin="round"
        />
        {shown.map(r => {
          const day = dayIndex(r.dateKey);
          return (
            <circle
              key={r.id}
              cx={x(day)}
              cy={y(r.lnRmssd)}
              r={day === today ? 5 : 3}
              fill={day === today ? primaryColor : text}
            >
              <title>{`${r.dateKey}: ${isIntuitive ? `${Math.round(r.rmssdMs)} ms` : `ln RMSSD ${r.lnRmssd.toFixed(2)}`}`}</title>
            </circle>
          );
        })}
        <text x={PAD.l} y={H - 5} fontSize={11} fill={text}>{`${daysBack} days ago`}</text>
        <text x={W - PAD.r} y={H - 5} fontSize={11} textAnchor="end" fill={text}>
          Today
        </text>
      </svg>
      <figcaption className={`flex flex-wrap gap-x-4 gap-y-1 text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
        <span>{isIntuitive ? 'Dots: each reading, ms' : 'Dots: ln RMSSD per day'}</span>
        <span>{isIntuitive ? 'Line: 7-day average' : 'Line: 7-day rolling mean'}</span>
        {range && (
          <span>{isIntuitive ? 'Shaded: your normal range' : `Shaded: ${RANGE_DAYS}-day mean ± 1 SD (n = ${range.n})`}</span>
        )}
      </figcaption>
    </figure>
  );
};

/** Journey, Progress, top. Self-contained: reads the live heart and its own storage. */
export const DailyReadingCard: React.FC<DailyReadingCardProps> = ({ isDarkMode, primaryColor }) => {
  const { isIntuitive, t } = useLens();
  const run = useSyncExternalStore(subscribeReadingRun, getReadingRun);
  // Only what changes the button is watched, so the card does not redraw on every beat.
  const signal = useSyncExternalStore(subscribeLiveHeart, () => {
    const h = getLiveHeart();
    return !h.source ? 'none' : h.isPaced ? 'paced' : 'ready';
  });
  const [readings, setReadings] = useState<DailyReading[]>(loadDailyReadings);
  useEffect(() => subscribeDailyReadings(setReadings), []);
  const [location, setLocation] = useState(loadSkyLocation);
  const [locationNote, setLocationNote] = useState<string | null>(null);

  const latest = readings[0];
  const isToday = latest?.dateKey === toDateKey(Date.now());
  const range = useMemo(() => (latest ? computeNormalRange(readings, latest) : null), [readings, latest]);
  const hasTrend = readings.filter(r => dayIndex(toDateKey(Date.now())) - dayIndex(r.dateKey) <= RANGE_DAYS).length >= 2;
  const streak = useMemo(() => computeReadingStreak(readings), [readings]);

  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const title = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const card = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.80)]';
  const btn = `h-10 px-3.5 rounded-lg border text-xs font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
    isDarkMode
      ? 'border-slate-800 bg-slate-900/75 text-slate-300 hover:text-white hover:border-slate-700'
      : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
  }`;

  const askLocation = () => {
    if (!navigator.geolocation) {
      setLocationNote('This browser does not share location.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      p => {
        setLocation(saveSkyLocation(p.coords.latitude, p.coords.longitude));
        setLocationNote(null);
      },
      () => setLocationNote('Location was not shared. Sky time keeps using your time zone.'),
      { maximumAge: 86400_000, timeout: 15_000 }
    );
  };

  const hint =
    signal === 'none'
      ? 'Connect your heart sensor to take a reading.'
      : signal === 'paced'
        ? 'Stop the guided breath first. This reading uses your natural breath.'
        : 'Sit still and breathe as you normally do.';

  return (
    <section aria-label="Daily reading" className={`rounded-2xl border p-4 space-y-3 ${card}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h2 className={`text-sm font-semibold ${title}`}>Daily reading</h2>
          <p className={`text-xs leading-snug ${muted}`}>
            Two quiet minutes a day, measured against your own normal.
          </p>
        </div>
        {streak > 0 && <span className={`text-xs font-medium ${muted}`}>{`${streak} ${streak === 1 ? 'day' : 'days'} in a row`}</span>}
      </div>

      {run.running ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-3xl font-mono font-bold tabular-nums" style={{ color: primaryColor }}>
            {fmtClock(run.remainingSec)}
          </span>
          <span className={`text-xs flex-1 min-w-[140px] ${muted}`}>Sit still and breathe as you normally do.</span>
          <button type="button" onClick={cancelDailyReading} className={btn}>
            <Square size={10} fill="currentColor" />
            <span>Stop</span>
          </button>
        </div>
      ) : (
        <>
          {latest && (
            <div className="space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-2xl font-bold" style={{ color: primaryColor }}>
                  {range ? STATE_TEXT[range.state] : `${Math.min(readings.length, MIN_READINGS_FOR_RANGE)} of ${MIN_READINGS_FOR_RANGE} readings`}
                </span>
                {!isToday && (
                  <span className={`text-xs ${muted}`}>{`Last reading ${new Date(latest.timestamp).toLocaleDateString()}`}</span>
                )}
              </div>
              <p className={`text-xs tabular-nums ${muted}`}>
                {t(
                  `Resting heart ${Math.round(latest.restingBpm)} beats a minute · Beat-to-beat change ${Math.round(latest.rmssdMs)} ms`,
                  `HR ${latest.restingBpm.toFixed(1)} bpm · RMSSD ${latest.rmssdMs.toFixed(1)} ms · ln RMSSD ${latest.lnRmssd.toFixed(2)} · SDNN ${latest.sdnnMs.toFixed(1)} ms · ${latest.beats} beats, ${(latest.repairedShare * 100).toFixed(1)}% repaired`
                )}
              </p>
              <p className={`text-xs tabular-nums ${muted}`}>{skyLine(latest.context, isIntuitive)}</p>
              {!range && (
                <p className={`text-xs ${muted}`}>
                  {`Your normal range appears at ${MIN_READINGS_FOR_RANGE} readings from the last ${RANGE_DAYS} days.`}
                </p>
              )}
            </div>
          )}

          {hasTrend && (
            <TrendChart
              readings={readings}
              range={range}
              isDarkMode={isDarkMode}
              primaryColor={primaryColor}
              isIntuitive={isIntuitive}
            />
          )}

          {latest && isToday && (
            <SessionTagRow tags={latest.tags} onChange={tags => updateDailyReadingTags(latest.id, tags)} isDarkMode={isDarkMode} />
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={startDailyReading} disabled={signal !== 'ready'} className={btn}>
              <Play size={11} fill="currentColor" />
              <span>{isToday ? "Replace today's reading" : 'Start reading (2 min)'}</span>
            </button>
            {latest && isToday && (
              <button type="button" onClick={() => deleteDailyReading(latest.id)} className={btn}>
                <Trash2 size={13} />
                <span>Remove</span>
              </button>
            )}
            <span className={`text-xs flex-1 min-w-[160px] ${muted}`}>{run.stopped ? STOP_TEXT[run.stopped] : hint}</span>
          </div>

          {!location && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={askLocation}
                className="min-h-[36px] text-xs font-medium inline-flex items-center gap-1 hover:underline"
                style={{ color: primaryColor }}
              >
                <MapPin size={12} />
                <span>Use my location for sky time</span>
              </button>
              {locationNote && <span className={`text-xs ${muted}`}>{locationNote}</span>}
            </div>
          )}
        </>
      )}
    </section>
  );
};
