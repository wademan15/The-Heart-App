import type { CanvasDrawContext } from '../../shared/CanvasStage';
import { fade, getChartColors, setChartFont, type ChartColors } from '../../../services/chartColors';
import { fillWrappedCentered } from '../../../services/canvasText';
import {
  SEISMIC_ENS_POINTS,
  SEISMIC_ENS_PRE_MS,
  SEISMIC_ENS_STEP_MS,
  type SeismicHistoryPoint,
  type SeismicRawSnapshot
} from '../../../services/seismicDsp';
import { averagedBeatStandardError } from '../../../services/beatAverage';
import { splitByGap, type ValveErrors } from '../../../services/valveStats';
import { PICTURE_END, PICTURE_START, realMs, type ValveTimes } from '../../../services/valvePlayhead';
import type { CalmBeat, KeptBeat } from '../../../services/valveBeats';

export const mmss = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** A beat good enough to look at slowly: the last clean average and its valve times. */
export interface SteadyBeat {
  ensemble: Float32Array;
  times: ValveTimes;
}

const ensMs = (k: number): number => k * SEISMIC_ENS_STEP_MS - SEISMIC_ENS_PRE_MS;

function wait(frame: CanvasDrawContext, c: ChartColors, text: string): void {
  const { ctx, width, height } = frame;
  setChartFont(ctx, 12, 'body', 500);
  ctx.fillStyle = c.muted;
  ctx.textAlign = 'center';
  fillWrappedCentered(ctx, text, width / 2, height / 2, Math.max(90, width - 40));
}

function clear(frame: CanvasDrawContext, c: ChartColors): void {
  frame.ctx.fillStyle = c.surface;
  frame.ctx.fillRect(0, 0, frame.width, frame.height);
}

const STRIP_PAD = 14;
/** The strip shows the picture's whole beat, in real time from the R peak. */
export const stripSpan = (times: ValveTimes): [number, number] => [realMs(PICTURE_START, times), realMs(PICTURE_END, times)];

export function drawOneBeat(
  frame: CanvasDrawContext,
  { beat, calm, ms, held }: { beat: SteadyBeat | null; calm: CalmBeat | null; ms: number; held: boolean }
): void {
  const { ctx, width: w, height: h } = frame;
  const c = getChartColors();
  clear(frame, c);
  if (!beat) return wait(frame, c, 'Your beat appears here after a few still seconds');
  const { times, ensemble } = beat;
  const [from, to] = stripSpan(times);
  const x = (t: number) => STRIP_PAD + ((t - from) / (to - from)) * (w - 2 * STRIP_PAD);
  const floor = h - 24;
  const mid = 26 + (floor - 26) * 0.52;
  let top = 1e-9;
  for (let k = 0; k < ensemble.length; k++) top = Math.max(top, Math.abs(ensemble[k]));
  const y = (v: number) => mid - v * (floor - 26) * 0.44;
  const at = realMs(ms, times);

  ctx.fillStyle = fade(c.ink, 0.05);
  ctx.fillRect(x(times.mc), 0, x(times.ac) - x(times.mc), floor);
  const parts: [number, number, string][] = [
    [from, times.mc, w < 460 ? 'Top up' : 'Topping up'],
    [times.mc, times.ac, 'Pushing out'],
    [times.ac, to, 'Filling again']
  ];
  setChartFont(ctx, 12, 'body', 500);
  ctx.textAlign = 'center';
  for (const [a, b, name] of parts) {
    ctx.fillStyle = held && at >= a && at < b ? c.ink : c.muted;
    ctx.fillText(name, (x(a) + x(b)) / 2, h - 8);
  }

  const line = (value: (k: number) => number, points: number, color: string, thick: number, dash: number[]) => {
    ctx.beginPath();
    for (let k = 0; k < points; k++) {
      const t = ensMs(k) + times.ao;
      if (t < from || t > to) continue;
      ctx.lineTo(x(t), y(value(k)));
    }
    ctx.setLineDash(dash);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = thick;
    ctx.stroke();
    ctx.setLineDash([]);
  };
  if (calm) line(k => calm.shape[k], calm.shape.length, c.neutral, 1.5, [5, 4]);
  line(k => ensemble[k] / top, ensemble.length, c.heart, 2.4, []);

  setChartFont(ctx, 14, 'body', 600);
  ctx.fillStyle = c.ink;
  ctx.fillText('Lub', x(times.mc) + 4, 18);
  ctx.fillText('Dub', x(times.ac), 18);
  if (calm && w > 460) {
    setChartFont(ctx, 11, 'body', 500);
    ctx.fillStyle = c.muted;
    ctx.textAlign = 'right';
    ctx.fillText('dashed: your calm beat', w - STRIP_PAD, 18);
  }
  const k = Math.max(0, Math.min(ensemble.length - 1, Math.round((at - times.ao + SEISMIC_ENS_PRE_MS) / SEISMIC_ENS_STEP_MS)));
  const inside = at - times.ao >= -SEISMIC_ENS_PRE_MS && k < ensemble.length - 1;
  ctx.strokeStyle = c.cursor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x(at), 26);
  ctx.lineTo(x(at), floor);
  ctx.stroke();
  ctx.fillStyle = c.ink;
  ctx.beginPath();
  ctx.arc(x(at), y(inside ? ensemble[k] / top : 0), held ? 7 : 5, 0, Math.PI * 2);
  ctx.fill();
}

/** Real milliseconds after the R peak under a finger on the strip. */
export function stripTimeAt(px: number, width: number, times: ValveTimes): number {
  const [from, to] = stripSpan(times);
  return from + Math.max(0, Math.min(1, (px - STRIP_PAD) / (width - 2 * STRIP_PAD))) * (to - from);
}

export function drawQuietDial(
  frame: CanvasDrawContext,
  { sec, goal, atGoal, quiet }: { sec: number; goal: number; atGoal: boolean; quiet: boolean }
): void {
  const { ctx, width: w, height: h } = frame;
  const c = getChartColors();
  clear(frame, c);
  const r = Math.min(w, h) / 2 - 14;
  const cx = w / 2;
  const cy = h / 2 + 6;
  const from = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(9, r * 0.14);
  ctx.strokeStyle = c.track;
  ctx.beginPath();
  ctx.arc(cx, cy, r, from, from + sweep);
  ctx.stroke();
  const share = Math.min(1, sec / Math.max(1, goal));
  if (share > 0.004) {
    ctx.strokeStyle = atGoal ? c.goal : quiet ? c.heart : c.heartSoft;
    ctx.beginPath();
    ctx.arc(cx, cy, r, from, from + sweep * share);
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  setChartFont(ctx, 24, 'number', 600);
  ctx.fillStyle = c.ink;
  ctx.fillText(mmss(sec), cx, cy + 4);
  setChartFont(ctx, 12, 'body', 500);
  ctx.fillStyle = atGoal ? c.goalText : c.muted;
  ctx.fillText(atGoal ? 'goal reached' : `of ${mmss(goal)}`, cx, cy + 24);
}

/** One averaged beat from each visit, side by side, oldest first. Height above is its quiet time. */
export function drawKeptBeats(frame: CanvasDrawContext, { kept }: { kept: readonly KeptBeat[] }): void {
  const { ctx, width: w, height: h } = frame;
  const c = getChartColors();
  clear(frame, c);
  if (kept.length === 0) return wait(frame, c, 'Your first beat is kept here after 30 quiet seconds with the strap on');
  const fits = Math.max(1, Math.min(kept.length, Math.floor((w - 24) / 62)));
  const shown = kept.slice(-fits);
  const step = Math.min(110, (w - 24) / fits);
  shown.forEach((beat, i) => {
    const x0 = 12 + i * step;
    const mid = h * 0.46;
    const newest = i === shown.length - 1;
    ctx.beginPath();
    beat.shape.forEach((v, k) => ctx.lineTo(x0 + 4 + (k / (beat.shape.length - 1)) * (step - 12), mid - v * h * 0.27));
    ctx.strokeStyle = newest ? c.heart : c.heartSoft;
    ctx.lineWidth = newest ? 2.2 : 1.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.textAlign = 'center';
    setChartFont(ctx, 11, 'number', newest ? 600 : 500);
    ctx.fillStyle = newest ? c.ink : c.muted;
    ctx.fillText(mmss(beat.quietSec), x0 + step / 2 - 2, h - 22);
    setChartFont(ctx, 10, 'body', 500);
    ctx.fillStyle = c.muted;
    const day = new Date(beat.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    ctx.fillText(newest ? 'latest' : day, x0 + step / 2 - 2, h - 8);
  });
}

// ---------------------------------------------------------------------------
// Empirical
// ---------------------------------------------------------------------------

interface Axes {
  x: (v: number) => number;
  y: (v: number) => number;
  box: [number, number, number, number];
}

function axes(
  frame: CanvasDrawContext,
  c: ChartColors,
  box: [number, number, number, number],
  xr: [number, number],
  yr: [number, number],
  xt: [number, string][],
  yt: [number, string][]
): Axes {
  const { ctx } = frame;
  const [left, top, w, h] = box;
  const x = (v: number) => left + ((v - xr[0]) / (xr[1] - xr[0])) * w;
  const y = (v: number) => top + h - ((v - yr[0]) / (yr[1] - yr[0])) * h;
  ctx.strokeStyle = c.grid;
  ctx.lineWidth = 1;
  setChartFont(ctx, 10, 'number', 500);
  ctx.fillStyle = c.muted;
  ctx.textAlign = 'right';
  for (const [v, label] of yt) {
    ctx.beginPath();
    ctx.moveTo(left, y(v));
    ctx.lineTo(left + w, y(v));
    ctx.stroke();
    ctx.fillText(label, left - 5, y(v) + 3);
  }
  ctx.textAlign = 'center';
  for (const [v, label] of xt) ctx.fillText(label, x(v), top + h + 14);
  return { x, y, box };
}

/** A round step that splits a range into about `parts`. */
function roundStep(range: number, parts: number): number {
  const raw = range / parts;
  const unit = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map(k => k * unit).find(s => s >= raw) ?? raw;
}

export type BeatSplit = 'all' | 'rate';

export function drawAveragedBeat(
  frame: CanvasDrawContext,
  o: {
    snap: SeismicRawSnapshot;
    errors: ValveErrors;
    split: BeatSplit;
    calm: CalmBeat | null;
    hoverX: number | null;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const c = getChartColors();
  clear(frame, c);
  const { snap, errors } = o;
  if (!snap.ensemble || snap.beatTraces.length < 4) return wait(frame, c, 'Averaging beats (4 needed)');
  const mean = snap.ensemble;
  const se = averagedBeatStandardError(snap.beatTraces, mean);
  const groups = o.split === 'rate' ? splitByGap(snap.beatTraces, snap.beatGapsMs) : null;
  let top = 1;
  for (let k = 0; k < SEISMIC_ENS_POINTS; k++) top = Math.max(top, (Math.abs(mean[k]) + 1.96 * se[k]) * 1000);
  const bars = 58;
  const box: Axes['box'] = [42, 26, w - 54, h - 26 - 20 - bars];
  const step = roundStep(top * 2, 5);
  const yt: [number, string][] = [];
  for (let v = -Math.floor(top / step) * step; v <= top; v += step) yt.push([v, String(Math.round(v))]);
  const lead = snap.ecgGatedReady && snap.pepMs !== null ? snap.pepMs : 0;
  const xt = [-100, 0, 100, 200, 300, 400, 500, 600]
    .filter(v => v - lead >= -SEISMIC_ENS_PRE_MS && v - lead <= 600 && (w > 460 || v % 200 === 0))
    .map(v => [v - lead, String(v)] as [number, string]);
  const a = axes(frame, c, box, [-SEISMIC_ENS_PRE_MS, 600], [-top * 1.08, top * 1.08], xt, yt);

  ctx.textAlign = 'left';
  setChartFont(ctx, 11, 'body', 500);
  ctx.fillStyle = c.muted;
  ctx.fillText(`mG · ms from ${snap.ecgGatedReady ? 'the R peak' : 'aortic opening'}`, 10, 15);

  ctx.save();
  ctx.beginPath();
  ctx.rect(...box);
  ctx.clip();
  const trace = (y: ArrayLike<number>, color: string, thick: number, dash: number[] = [], scale = 1000) => {
    ctx.beginPath();
    for (let k = 0; k < y.length; k++) ctx.lineTo(a.x(ensMs(k)), a.y(y[k] * scale));
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.lineWidth = thick;
    ctx.stroke();
    ctx.setLineDash([]);
  };
  if (groups) {
    trace(groups.faster.mean, c.attention, 1.8);
    trace(groups.slower.mean, c.heart, 1.8);
  } else {
    ctx.beginPath();
    for (let k = 0; k < mean.length; k++) ctx.lineTo(a.x(ensMs(k)), a.y((mean[k] + 1.96 * se[k]) * 1000));
    for (let k = mean.length - 1; k >= 0; k--) ctx.lineTo(a.x(ensMs(k)), a.y((mean[k] - 1.96 * se[k]) * 1000));
    ctx.closePath();
    ctx.fillStyle = fade(c.heart, 0.22);
    ctx.fill();
    if (o.calm) {
      let high = 1e-9;
      for (let k = 0; k < mean.length; k++) high = Math.max(high, Math.abs(mean[k]));
      trace(o.calm.shape, c.neutral, 1.3, [5, 4], high * 1000);
    }
    trace(mean, c.heart, 1.9);
  }
  ctx.restore();

  const marks: [keyof SeismicRawSnapshot['markers'], string][] = [['mc', 'MC'], ['ao', 'AO'], ['ac', 'AC']];
  ctx.textAlign = 'center';
  for (const [key, name] of marks) {
    const at = snap.markers[key];
    if (at === null) continue;
    const px = a.x(ensMs(at));
    ctx.strokeStyle = c.gridStrong;
    ctx.beginPath();
    ctx.moveTo(px, box[1]);
    ctx.lineTo(px, box[1] + box[3]);
    ctx.stroke();
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillStyle = c.ink;
    ctx.fillText(name, px, box[1] + 11);
  }

  // The intervals as bars under the wave, each with its 95% interval
  const ao = snap.markers.ao === null ? null : ensMs(snap.markers.ao);
  const rows: [string, number | null, number | null, number | null, string, number][] = [
    ['PEP', ao !== null && snap.pepMs !== null ? ao - snap.pepMs : null, snap.pepMs, errors.pep, c.neutral, 0],
    ['LVET', ao, snap.lvetMs, errors.lvet, c.heart, 0],
    ['IVCT', ao !== null && snap.ivctMs !== null ? ao - snap.ivctMs : null, snap.ivctMs, errors.ivct, c.heartSoft, 1]
  ];
  const under = box[1] + box[3] + 22;
  for (const [name, from, ms, error, color, row] of rows) {
    if (from === null || ms === null) continue;
    const left = Math.max(box[0], a.x(from));
    const right = a.x(from + ms);
    const y = under + row * 26;
    ctx.fillStyle = fade(color, 0.32);
    ctx.fillRect(left, y, right - left - 1, 20);
    setChartFont(ctx, 11, 'number', 600);
    ctx.fillStyle = c.ink;
    const text = `${name} ${ms}${error !== null && w > 520 ? ` ±${error}` : ''}`;
    if (right - left > ctx.measureText(text).width + 8) {
      ctx.textAlign = 'center';
      ctx.fillText(text, (left + right) / 2, y + 14);
    } else {
      ctx.textAlign = 'left';
      ctx.fillText(text, row === 1 ? right + 5 : left, y + 14);
    }
  }
  if (groups) {
    ctx.textAlign = 'right';
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillStyle = c.attentionText;
    ctx.fillText(`${groups.faster.count} faster beats, ${Math.round(60000 / groups.gapMs[0])} bpm`, w - 12, 15);
    ctx.fillStyle = c.heartText;
    ctx.fillText(`${groups.slower.count} slower beats, ${Math.round(60000 / groups.gapMs[1])} bpm`, w - 12, under + 40);
  } else if (o.split === 'rate') {
    ctx.textAlign = 'right';
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 11, 'body', 500);
    ctx.fillText('Needs 10 beats to split', w - 12, 15);
  }

  if (o.hoverX !== null && o.hoverX > box[0] && o.hoverX < box[0] + box[2]) {
    const t = ((o.hoverX - box[0]) / box[2]) * (600 + SEISMIC_ENS_PRE_MS) - SEISMIC_ENS_PRE_MS;
    const k = Math.max(0, Math.min(mean.length - 1, Math.round((t + SEISMIC_ENS_PRE_MS) / SEISMIC_ENS_STEP_MS)));
    ctx.strokeStyle = c.cursor;
    ctx.beginPath();
    ctx.moveTo(o.hoverX, box[1]);
    ctx.lineTo(o.hoverX, box[1] + box[3]);
    ctx.stroke();
    const text = `${Math.round(ensMs(k) + lead)} ms  ${(mean[k] * 1000).toFixed(1)} ±${(1.96 * se[k] * 1000).toFixed(1)} mG`;
    setChartFont(ctx, 11, 'number', 500);
    const tw = ctx.measureText(text).width + 12;
    const tx = Math.min(w - tw - 6, o.hoverX + 8);
    ctx.fillStyle = c.tipBg;
    ctx.fillRect(tx, box[1] + 18, tw, 20);
    ctx.strokeStyle = c.tipBorder;
    ctx.strokeRect(tx, box[1] + 18, tw, 20);
    ctx.fillStyle = c.ink;
    ctx.textAlign = 'left';
    ctx.fillText(text, tx + 6, box[1] + 32);
  }
}

/** Several short plots under each other that share their time axis. */
function stack(
  frame: CanvasDrawContext,
  rows: { name: string; color: string; values: (number | null)[]; digits?: number }[],
  xLabels: [number, string][],
  empty: string,
  joined: boolean
): void {
  const { ctx, width: w, height: h } = frame;
  const c = getChartColors();
  clear(frame, c);
  const live = rows.filter(r => r.values.some(v => v !== null));
  if (live.length === 0) return wait(frame, c, empty);
  const each = (h - 20) / live.length;
  live.forEach((row, i) => {
    const known = row.values.filter((v): v is number => v !== null);
    const s = [...known].sort((p, q) => p - q);
    const middle = s[s.length >> 1];
    const digits = row.digits ?? 0;
    const least = digits ? 0.05 : 12;
    const reach = Math.max(least, middle - s[0], s[s.length - 1] - middle) * 1.2;
    const last = i === live.length - 1;
    const a = axes(
      frame,
      c,
      [42, i * each + 20, w - 54, each - 28],
      [-0.5, Math.max(1, row.values.length - 0.5)],
      [middle - reach, middle + reach],
      last ? xLabels : [],
      [[middle - reach * 0.8, (middle - reach * 0.8).toFixed(digits)], [middle, middle.toFixed(digits)], [middle + reach * 0.8, (middle + reach * 0.8).toFixed(digits)]]
    );
    ctx.textAlign = 'left';
    setChartFont(ctx, 11, 'body', 600);
    ctx.fillStyle = c.ink;
    ctx.fillText(row.name, 10, i * each + 13);
    ctx.fillStyle = row.color;
    ctx.strokeStyle = row.color;
    ctx.lineWidth = 1.6;
    if (joined) {
      ctx.beginPath();
      let pen = false;
      row.values.forEach((v, k) => {
        if (v === null) pen = false;
        else if (pen) ctx.lineTo(a.x(k), a.y(v));
        else {
          ctx.moveTo(a.x(k), a.y(v));
          pen = true;
        }
      });
      ctx.stroke();
    }
    row.values.forEach((v, k) => {
      if (v === null) return;
      ctx.beginPath();
      ctx.arc(a.x(k), a.y(v), row.values.length > 60 ? 1.4 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    });
  });
}

export function drawIntervalTrend(frame: CanvasDrawContext, { history }: { history: readonly SeismicHistoryPoint[] }): void {
  const c = getChartColors();
  const n = history.length;
  const ago = n > 1 ? (history[n - 1].tMs - history[0].tMs) / 1000 : 0;
  stack(
    frame,
    [
      { name: 'LVET, ms', color: c.heart, values: history.map(p => p.lvetMs) },
      { name: 'PEP, ms', color: c.neutral, values: history.map(p => p.pepMs) },
      { name: 'Heart rate, bpm', color: c.heartSoft, values: history.map(p => p.bpm) }
    ],
    n > 1 ? [[2, `-${mmss(ago)}`], [n - 1, 'now']] : [],
    'The intervals of this visit collect here, one point every 2 seconds',
    true
  );
}

export function drawVisits(frame: CanvasDrawContext, { kept }: { kept: readonly KeptBeat[] }): void {
  const c = getChartColors();
  const n = kept.length;
  const day = (b: KeptBeat) => new Date(b.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  stack(
    frame,
    [
      { name: 'LVET index, ms (LVET + 1.7 x HR)', color: c.heart, values: kept.map(b => (b.lvetMs !== null && b.bpm !== null ? b.lvetMs + 1.7 * b.bpm : null)) },
      { name: 'PEP, ms', color: c.neutral, values: kept.map(b => b.pepMs) },
      { name: 'Quiet time, s', color: c.heartSoft, values: kept.map(b => b.quietSec) }
    ],
    n > 1 ? [[0, day(kept[0])], [n - 1, day(kept[n - 1])]] : n === 1 ? [[0, day(kept[0])]] : [],
    'One point per visit, kept after 30 quiet seconds on the strap',
    true
  );
}
