import React, { useCallback, useRef, useState } from 'react';
import { Download, Flame, Play, RotateCcw, Square, Trash2, Wind } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { getIntuitiveBentoSurface } from '../vagalHub/IntuitiveBentoPrimitives';
import {
  HOLD_CEILING_SEC,
  buildHoldTable,
  nextHoldLimitSec,
  type HoldResult,
  type RetentionProgram,
  type RetentionSession
} from '../../../services/retentionDsp';
import { retentionToCsv } from '../../../services/retentionStore';
import { drawRetentionProgress, drawRetentionSession } from './retentionCanvas';
import { formatHoldTime, type RetentionLab } from './useRetentionLab';

interface RetentionPanelsProps {
  lab: RetentionLab;
  isIntuitive: boolean;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
}

const PROGRAMS: { id: RetentionProgram; label: string }[] = [
  { id: 'ROUNDS', label: 'Rounds' },
  { id: 'SHORTER_RESTS', label: 'Shorter Rests' },
  { id: 'LONGER_HOLDS', label: 'Longer Holds' }
];

const r0 = (v: number) => Math.round(v);
const signed = (v: number) => `${v > 0 ? '+' : ''}${v}`;

function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const exportName = (ext: string) => `breath-holds-${new Date().toISOString().slice(0, 10)}.${ext}`;
const exportJson = (s: readonly RetentionSession[]) =>
  download(exportName('json'), 'application/json', JSON.stringify(s, null, 2));
const exportCsv = (s: readonly RetentionSession[]) => download(exportName('csv'), 'text/csv', retentionToCsv(s));

/** What the heart did, in the words of the current lens. */
function holdLines(h: HoldResult, plain: boolean): string[] {
  if (h.startHr === null || h.lowestHr === null || h.dropBpm === null || h.lowestAtSec === null) {
    return [plain ? 'No heart data for this hold' : `No heart data (${h.cleanPct}% clean beats)`];
  }
  const out: string[] = [];
  if (plain) {
    out.push(
      h.dropBpm >= 1
        ? `Heart slowed ${r0(h.startHr) - r0(h.lowestHr)} beats a minute in ${r0(h.lowestAtSec)} seconds (${r0(h.startHr)} to ${r0(h.lowestHr)})`
        : `Heart held steady around ${r0(h.startHr)}`
    );
    if (h.reboundHr !== null) out.push(`Rebound to ${r0(h.reboundHr)}`);
    if (h.settleSec !== null) out.push(`Calm again after ${h.settleSec} seconds`);
    return out;
  }
  out.push(`HR ${h.startHr} to nadir ${h.lowestHr} bpm at ${h.lowestAtSec} s`);
  out.push(`Bradycardia ${h.dropPct}%`);
  if (h.slowingPer10s !== null) out.push(`Slope ${signed(-h.slowingPer10s)} bpm/10 s`);
  if (h.endHr !== null) out.push(`End ${h.endHr}`);
  if (h.reboundHr !== null) out.push(`Rebound ${h.reboundHr} at ${h.reboundAtSec} s`);
  if (h.settleSec !== null) out.push(`Settled ${h.settleSec} s`);
  if (h.holdRmssd !== null) out.push(`RMSSD ${h.holdRmssd} ms`);
  return out;
}

export const RetentionPanels: React.FC<RetentionPanelsProps> = ({ lab, isIntuitive, isDarkMode, isHidden, isPowered }) => {
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  const [confirmErase, setConfirmErase] = useState(false);
  const { running, phase, program, progress } = lab;
  const isRounds = program === 'ROUNDS';
  const needsBest = !isRounds && !(lab.bestFullSec > 0);

  const darkRef = useRef(isDarkMode);
  darkRef.current = isDarkMode;
  const { chartRef } = lab;
  const drawSession = useCallback(
    (frame: CanvasDrawContext) => drawRetentionSession(frame, chartRef.current, darkRef.current),
    [chartRef]
  );
  const pointsRef = useRef(progress.points);
  pointsRef.current = progress.points;
  const drawProgress = useCallback(
    (frame: CanvasDrawContext) => drawRetentionProgress(frame, pointsRef.current, darkRef.current),
    []
  );

  const card = `rounded-xl border p-2.5 min-w-0 ${innerSurface}`;
  const heading = `text-[11px] font-semibold ${headingText}`;
  const pick = (on: boolean) =>
    `py-1.5 px-2 rounded-md border text-[11px] font-semibold transition-colors disabled:opacity-50 ${
      on
        ? isDarkMode
          ? 'border-teal-500/50 bg-teal-950/40 text-teal-300'
          : 'border-teal-500 bg-teal-50 text-teal-800'
        : isDarkMode
          ? 'border-slate-800 text-slate-400'
          : 'border-slate-200 bg-white text-slate-700'
    }`;
  const quiet = `inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
    isDarkMode ? 'border-slate-700 text-slate-200' : 'border-slate-300 bg-white text-slate-700'
  }`;

  const choices = (
    label: string,
    options: { label: string; value: number }[],
    value: number,
    set: (v: number) => void
  ) => (
    <div className={card}>
      <div className={`text-[10px] mb-1 ${subtleText}`}>{label}</div>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(o => (
          <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => set(o.value)} className={pick(o.value === value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );

  const limit = formatHoldTime(nextHoldLimitSec(lab.bestSec));
  const table = !isRounds && !needsBest ? buildHoldTable(program, lab.bestFullSec) : null;
  const steps = isRounds
    ? [
        'Sit or lie down on dry land, back supported.',
        `Take ${lab.chargeBreaths} full breaths, letting each one fall out.`,
        `Let the air out and rest in the empty hold, up to ${limit} today.`,
        `The moment you want air, breathe in and tap. Hold that breath ${lab.recoveryHoldSec} seconds, then breathe easy.`
      ]
    : needsBest
      ? [
          'Sit or lie down on dry land, back supported.',
          'Breathe normally for a minute, then take one full breath in.',
          `Hold up to ${limit}. The moment you want air, breathe and tap. That time sets your table.`
        ]
      : [
          'Sit or lie down on dry land, back supported.',
          'Breathe normally through each rest, then take one full breath in.',
          'Hold to the chime. The moment you want air, breathe and tap.'
        ];

  const liveLine = (() => {
    if (phase !== 'HOLD') return null;
    if (!lab.liveHr) return lab.hasHeart ? 'Reading your heart' : 'Timing only: no heart signal';
    const hr = r0(lab.liveHr.hr);
    if (lab.liveHr.startHr === null) return `Heart ${hr}`;
    const from = r0(lab.liveHr.startHr);
    return hr <= from ? `Heart ${hr}, down ${from - hr} from ${from}` : `Heart ${hr}, up ${hr - from} from ${from}`;
  })();

  const showSession = running || lab.holds.length > 0;

  return (
    <div className="space-y-2.5 min-w-0">
      <div className={`grid grid-cols-3 p-0.5 rounded-lg border ${innerSurface}`} role="group" aria-label="Breath hold program">
        {PROGRAMS.map(p => (
          <button
            key={p.id}
            type="button"
            disabled={running}
            aria-pressed={program === p.id}
            onClick={() => lab.selectProgram(p.id)}
            className={`px-1.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors ${
              program === p.id ? 'bg-teal-600 text-white' : `${subtleText} ${running ? 'opacity-50' : ''}`
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {!running && (
        <>
          {isRounds && (
            <div className="grid grid-cols-2 gap-2">
              {choices('Rounds', [3, 4, 5].map(n => ({ label: String(n), value: n })), lab.rounds, lab.setRounds)}
              {choices(isIntuitive ? 'Breaths before each hold' : 'Charge breaths', [20, 30, 40].map(n => ({ label: String(n), value: n })), lab.chargeBreaths, lab.setChargeBreaths)}
              {choices(isIntuitive ? 'Breathing speed' : 'Charge period', [
                { label: isIntuitive ? 'Fast' : '2.2 s', value: 2.2 },
                { label: isIntuitive ? 'Mid' : '2.6 s', value: 2.6 },
                { label: isIntuitive ? 'Slow' : '3.2 s', value: 3.2 }
              ], lab.chargePaceSec, lab.setChargePaceSec)}
              {choices(isIntuitive ? 'Full breath after' : 'Recovery hold', [15, 20].map(n => ({ label: `${n}s`, value: n })), lab.recoveryHoldSec, lab.setRecoveryHoldSec)}
            </div>
          )}
          <div className={card}>
            <ol className={`list-decimal pl-4 space-y-0.5 text-[11px] leading-snug ${subtleText}`}>
              {steps.map(s => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            {table && (
              <div className="mt-2 grid grid-cols-4 sm:grid-cols-8 gap-1">
                {table.map((row, i) => (
                  <div key={i} className={`rounded-md border px-1 py-1 text-center text-[10px] font-mono tabular-nums ${innerSurface}`}>
                    <div className={subtleText}>{`rest ${formatHoldTime(row.restBeforeSec)}`}</div>
                    <div className={`font-semibold ${headingText}`}>{`hold ${formatHoldTime(row.targetSec)}`}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {!isIntuitive && (
              <button
                type="button"
                onClick={() => lab.start()}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white px-4 py-2 text-xs font-semibold"
              >
                {isRounds ? <Flame size={13} /> : <Play size={13} />} Start session
              </button>
            )}
            {!isRounds && !needsBest && lab.bestFullSec < HOLD_CEILING_SEC && (
              <button type="button" onClick={() => lab.start(true)} className={quiet}>
                <RotateCcw size={12} /> {`Measure my best again (${formatHoldTime(lab.bestFullSec)})`}
              </button>
            )}
          </div>
        </>
      )}

      {running && (
        <div className={`${card} space-y-2`}>
          <div className={`flex items-center justify-between gap-2 text-[11px] ${subtleText}`}>
            <span className={`font-semibold ${headingText}`}>
              {phase === 'CLOSING'
                ? 'Closing rest'
                : `${isRounds ? 'Round' : 'Hold'} ${lab.holdIndex + 1} of ${lab.plan.length}`}
            </span>
            <span className="font-mono tabular-nums">
              {phase !== 'CLOSING' && lab.plan[lab.holdIndex]
                ? `${isRounds || lab.plan.length === 1 ? 'up to ' : ''}${formatHoldTime(lab.plan[lab.holdIndex].targetSec)}`
                : ''}
            </span>
          </div>
          {lab.canBreathe ? (
            <button
              type="button"
              onClick={lab.breathe}
              className="w-full min-h-[64px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-bold"
            >
              <Wind size={16} />
              {phase === 'RECOVERY_HOLD'
                ? 'Let It Go'
                : `${isRounds ? 'Take Recovery Breath' : 'Breathe Now'} (${formatHoldTime(lab.holdElapsedSec)})`}
            </button>
          ) : (
            <p className={`min-h-[64px] flex items-center text-xs leading-snug ${subtleText}`}>
              {phase === 'CLOSING'
                ? 'Stay where you are and breathe normally. Your heart is being read one last time.'
                : phase === 'REST'
                  ? 'Stay seated or lying down and breathe normally.'
                  : phase === 'CHARGE_IN' || phase === 'CHARGE_OUT'
                    ? 'Follow the circle: full breath in, let it fall out.'
                    : 'Fill all the way up.'}
            </p>
          )}
          {liveLine && (
            <p className={`text-xs font-mono tabular-nums ${headingText}`}>{liveLine}</p>
          )}
          <div className="flex gap-2">
            {(phase === 'CHARGE_IN' || phase === 'CHARGE_OUT') && (
              <button type="button" onClick={lab.skipToHold} className={quiet}>
                Hold now
              </button>
            )}
            {!isIntuitive && (
              <button type="button" onClick={lab.stop} className={quiet}>
                <Square size={11} /> Stop session
              </button>
            )}
          </div>
        </div>
      )}

      {showSession && (
        <div className={`${card} space-y-2`}>
          <div className={heading}>{running ? 'This session' : 'Last session'}</div>
          {lab.hasHeart && (
            <>
              <div className="w-full h-[130px]">
                <CanvasStage
                  mode="ondemand"
                  redrawKey={`${lab.chartVersion}-${isDarkMode}`}
                  onDraw={drawSession}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Heart rate across the session with breath holds shaded and each lowest point marked"
                  themed
                />
              </div>
              <p className={`text-[10px] ${subtleText}`}>
                {isIntuitive ? 'Your heartbeats a minute. Shaded: breath held. Dot: slowest point.' : 'HR (bpm, 3-beat median). Shaded: apnea. Dot: nadir.'}
              </p>
            </>
          )}
          {lab.holds.length > 0 && (
            <ul className="space-y-1.5">
              {lab.holds.map(h => (
                <li key={h.index} className="flex gap-3 text-[11px] leading-snug min-w-0">
                  <span className={`font-mono font-semibold tabular-nums shrink-0 ${headingText}`}>{formatHoldTime(h.holdSec)}</span>
                  <span className={`min-w-0 ${subtleText}`}>{holdLines(h, isIntuitive).join(' · ')}</span>
                </li>
              ))}
            </ul>
          )}
          {lab.baseline && lab.closing && (
            <p className={`text-[11px] ${subtleText}`}>
              {isIntuitive
                ? `Resting heart ${r0(lab.baseline.hr)} before, ${r0(lab.closing.hr)} after`
                : `Baseline ${lab.baseline.hr} bpm, RMSSD ${lab.baseline.rmssd ?? '--'} ms (${lab.baseline.seconds} s) · closing ${lab.closing.hr} bpm, RMSSD ${lab.closing.rmssd ?? '--'} ms (${lab.closing.seconds} s)`}
            </p>
          )}
        </div>
      )}

      {!running && (lab.bestSec > 0 || lab.sessions.length > 0) && (
        <div className={`${card} space-y-2`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={heading}>{lab.lung === 'empty' ? 'Empty-lung holds' : 'Full-lung holds'}</span>
            {lab.isDemo && (
              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${isDarkMode ? 'border-amber-500/40 text-amber-300' : 'border-amber-400 text-amber-800'}`}>
                DEMO, not saved
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'Best', value: lab.bestSec > 0 ? formatHoldTime(lab.bestSec) : '--' },
              { label: isIntuitive ? 'Usual hold' : 'Median, 10 sessions', value: progress.medianHoldSec !== null ? formatHoldTime(progress.medianHoldSec) : '--' },
              { label: isIntuitive ? 'Usual slowing' : 'Median HR drop', value: progress.typicalDropBpm !== null ? `${r0(progress.typicalDropBpm)} ${isIntuitive ? 'beats' : 'bpm'}` : '--' }
            ].map(k => (
              <div key={k.label} className="min-w-0">
                <div className={`text-[10px] ${subtleText}`}>{k.label}</div>
                <div className={`text-sm font-mono font-bold tabular-nums ${headingText}`}>{k.value}</div>
              </div>
            ))}
          </div>
          {progress.points.length > 1 && (
            <>
              <div className="w-full h-[92px]">
                <CanvasStage
                  mode="ondemand"
                  redrawKey={`${lab.lung}-${progress.sessions}-${progress.points[progress.points.length - 1].startedAt}-${isDarkMode}`}
                  onDraw={drawProgress}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Longest hold and heart slowing for each session"
                  themed
                />
              </div>
              <p className={`text-[10px] ${subtleText}`}>
                {isIntuitive ? 'Bars: longest hold in seconds. Dots: how many beats your heart slowed.' : 'Bars: longest hold (s). Dots: median HR drop (bpm).'}
                {progress.holdTrendSec !== null &&
                  ` ${progress.points.length} sessions, ${signed(progress.holdTrendSec)} s${progress.dropTrendBpm !== null ? ` and ${signed(progress.dropTrendBpm)} ${isIntuitive ? 'beats of slowing' : 'bpm drop'}` : ''} per session.`}
              </p>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {lab.sessions.length > 0 && (
              <>
                <button type="button" onClick={() => exportCsv(lab.sessions)} className={quiet}>
                  <Download size={11} /> CSV
                </button>
                <button type="button" onClick={() => exportJson(lab.sessions)} className={quiet}>
                  <Download size={11} /> JSON
                </button>
              </>
            )}
            {!lab.isDemo && (
              <button
                type="button"
                onBlur={() => setConfirmErase(false)}
                onClick={() => {
                  if (confirmErase) lab.clearHistory();
                  setConfirmErase(!confirmErase);
                }}
                className={quiet}
              >
                <Trash2 size={11} /> {confirmErase ? 'Tap again to erase every hold' : 'Erase'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
