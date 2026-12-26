/**
 * Plain-language readouts and the canvas of the Heart Field experiment. Pure: every number
 * is worked out before drawing, and the draw functions only place it on the canvas.
 */
import { evidenceInWords } from '../../../services/experimentStats.ts';
import { aimedDeviation, type FieldAnalysis, type FieldEvidence, type FieldRun } from '../../../services/fieldExperimentDsp.ts';

/** How long the finished line takes to draw itself, once. */
export const FIELD_REVEAL_MS = 3000;

export const formatClock = (sec: number): string =>
  `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** How often fair bits would do at least this well, in words. */
const chanceShare = (p: number): string =>
  p < 0.001 ? 'fewer than 1 in 1,000' : p < 0.1 ? `1 in ${Math.round(1 / p)}` : `${Math.round(p * 100)} of 100`;

export interface FieldPlainText {
  headline: string;
  detail: string;
}

export function describeFieldRun(run: FieldRun | null, a: FieldAnalysis | null): FieldPlainText {
  if (!run || !a) return { headline: 'No run yet', detail: 'Pick an aim and a length, then start.' };
  if (!run.completed) return { headline: 'Stopped early', detail: 'A run counts when it reaches its full length.' };
  const side = run.aim === 'up' ? a.ones : a.bits - a.ones;
  const bits = `${side.toLocaleString('en-US')} of ${a.bits.toLocaleString('en-US')} bits landed your way.`;
  if (a.p === null) {
    return {
      headline: 'Could not be scored',
      detail:
        a.notScoreableBecause === 'too-short'
          ? `Only ${formatClock(a.validSec)} had a clean heart reading, and 4:00 is needed. ${bits}`
          : `Your heart score stayed level, so there were no steadier moments to compare. ${bits}`
    };
  }
  return {
    headline: a.p < 0.05 ? 'Bits followed your heart' : 'Bits went their own way',
    detail: `Pure chance links bits and steadiness this well in ${chanceShare(a.p)} runs. ${bits}`
  };
}

export function describeFieldEvidence(e: FieldEvidence | null): FieldPlainText {
  const runs = (n: number) => `${n} ${n === 1 ? 'run' : 'runs'}`;
  if (!e || e.counted + e.stopped + e.notScoreable === 0) {
    return { headline: 'No strap runs yet', detail: 'A run counts when it reaches its full length.' };
  }
  const parts = [`${runs(e.counted)} counted`, `${e.stopped} stopped early`];
  if (e.notScoreable > 0) parts.push(`${e.notScoreable} could not be scored`);
  return {
    headline:
      e.linkBf10 === null
        ? 'Not enough yet'
        : evidenceInWords(e.linkBf10, e.linkZ! >= 0 ? 'your aim' : 'the other way'),
    detail: parts.join(' · ')
  };
}

export interface FieldTrace {
  /** Running sum of the aimed deviation, one value per second */
  aimed: Float32Array;
  coherence: readonly (number | null)[];
  totalSec: number;
}

export function buildFieldTrace(run: FieldRun): FieldTrace {
  const aimed = new Float32Array(run.ones.length);
  let sum = 0;
  run.ones.forEach((count, i) => {
    if (count !== null) sum += aimedDeviation(count, run.aim);
    aimed[i] = sum;
  });
  return { aimed, coherence: run.coherence, totalSec: run.minutes * 60 };
}

export interface FieldCanvasOptions {
  /** Null while a run is on: the bits stay hidden until it ends */
  trace: FieldTrace | null;
  coherence: readonly (number | null)[];
  totalSec: number;
  /** Share of the finished line drawn so far, 0 to 1 */
  progress: number;
  message: string | null;
  labels: { withAim: string; against: string; band: string; coherence: string };
  isDarkMode: boolean;
}

export function drawFieldCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  o: FieldCanvasOptions
): void {
  ctx.clearRect(0, 0, width, height);
  const text = o.isDarkMode ? '#94a3b8' : '#475569';
  const split = height * 0.64;
  const xOf = (sec: number) => (sec / Math.max(1, o.totalSec)) * width;
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';

  if (o.trace) {
    const { aimed } = o.trace;
    let reach = 2.2 * Math.sqrt(aimed.length);
    for (const v of aimed) reach = Math.max(reach, Math.abs(v) * 1.1);
    const mid = split / 2;
    const yOf = (v: number) => mid - (v / reach) * (mid - 6);
    // Pure chance stays inside +/-1.96 sqrt(seconds) at any one moment 95% of the time
    ctx.fillStyle = o.isDarkMode ? 'rgba(148, 163, 184, 0.13)' : 'rgba(15, 23, 42, 0.07)';
    ctx.beginPath();
    ctx.moveTo(0, mid);
    const step = Math.max(1, Math.floor(aimed.length / 120));
    for (let i = 1; i <= aimed.length; i += step) ctx.lineTo(xOf(i), yOf(1.96 * Math.sqrt(i)));
    for (let i = aimed.length; i >= 1; i -= step) ctx.lineTo(xOf(i), yOf(-1.96 * Math.sqrt(i)));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = o.isDarkMode ? 'rgba(148, 163, 184, 0.38)' : 'rgba(15, 23, 42, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(width, mid);
    ctx.stroke();

    ctx.strokeStyle = o.isDarkMode ? '#fbbf24' : '#d97706';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    const shown = Math.floor(aimed.length * o.progress);
    for (let i = 0; i < shown; i++) ctx.lineTo(xOf(i + 1), yOf(aimed[i]));
    ctx.stroke();

    ctx.fillStyle = text;
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(o.labels.withAim, 8, 13);
    ctx.fillText(o.labels.against, 8, split - 5);
    ctx.textAlign = 'right';
    ctx.fillText(o.labels.band, width - 8, split - 5);
  } else if (o.message) {
    ctx.fillStyle = o.isDarkMode ? '#e2e8f0' : '#1e293b';
    ctx.font = `600 ${width < 360 ? 12 : 14}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(o.message, width / 2, split / 2 + 5, width - 24);
  }

  const base = height - 4;
  const yCoherence = (c: number) => base - (Math.max(0, Math.min(100, c)) / 100) * (height - split - 22);
  ctx.strokeStyle = o.isDarkMode ? 'rgba(148, 163, 184, 0.2)' : 'rgba(15, 23, 42, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, split + 0.5);
  ctx.lineTo(width, split + 0.5);
  ctx.stroke();
  ctx.fillStyle = o.isDarkMode ? 'rgba(45, 212, 191, 0.2)' : 'rgba(13, 148, 136, 0.16)';
  ctx.strokeStyle = o.isDarkMode ? '#2dd4bf' : '#0d9488';
  ctx.lineWidth = 1.8;
  // One ribbon per unbroken stretch of readings
  for (let i = 0; i < o.coherence.length; i++) {
    if (o.coherence[i] === null) continue;
    const from = i;
    ctx.beginPath();
    for (; i < o.coherence.length && o.coherence[i] !== null; i++) ctx.lineTo(xOf(i + 0.5), yCoherence(o.coherence[i]!));
    ctx.stroke();
    ctx.lineTo(xOf(i - 0.5), base);
    ctx.lineTo(xOf(from + 0.5), base);
    ctx.fill();
  }
  ctx.fillStyle = text;
  ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(o.labels.coherence, 8, split + 14);
}
