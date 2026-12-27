/**
 * Measures recording facts from HR/RR + ECG timeline and builds a printable landscape PDF ECG report.
 * US Letter landscape (279.4 x 215.9 mm) with >= 14 mm side margins and >= 10 mm top/bottom margins
 * so the pages also print at actual size on A4 paper.
 */
import type { HeartFlightRecordingV1 } from './sessionRecorder.ts';
import { layOutEcg, type EcgTimeline } from './ecgTimeline.ts';
import { PdfDocument, type PdfCanvas, type PdfFormXObject } from './pdfDocument.ts';

const PAGE_W = 279.4;
const PAGE_H = 215.9;
const STRIP_W = 250;
const STRIP_H = 30;
const MARGIN_X = (PAGE_W - STRIP_W) / 2; // 14.7 mm left and right
const RIGHT_X = PAGE_W - MARGIN_X; // 264.7 mm
const STRIP_SEC = 10;
const MM_PER_SEC = 25;
const STRIPS_PER_CONT_PAGE = 4;
const SHORT_RECORDING_MAX_SEC = 240;
const LONG_EVEN_STRIPS = 22;

const MIN_RR_MS = 300;
const MAX_RR_MS = 2000;
const MEDIAN_TOLERANCE = 0.3;
const SILENCE_SLACK_MS = 4000;
const MIN_COUNTED_BEATS = 20;
const WINDOW_MS = 10_000;
/** The recording rarely ends on a full 10 s, and one or two beats are no average. */
const MIN_BIN_BEATS = 3;
const AUTO_HALF_GAIN_MV = 2.8;
const MIN_LOST_LABEL_MM = 15;

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export interface HrBin {
  /** Center time of the 10 s bin in seconds from ECG start. */
  tSec: number;
  bpm: number | null;
}

export interface CountedBeat {
  /** Beat time in ms relative to ECG start (timeline.startMs). */
  tMs: number;
  rrMs: number;
}

export interface EcgReportFacts {
  startMs: number;
  durationMs: number;
  ecgRecordedMs: number;
  ecgLostMs: number;
  sensorLabel: string;
  countedBeats: number;
  avgHrBpm: number | null;
  minHrBpm: number | null;
  /** Start time (seconds from ECG start) of the 10 s window with the lowest heart rate. */
  minHrAtSec: number | null;
  maxHrBpm: number | null;
  /** Start time (seconds from ECG start) of the 10 s window with the highest heart rate. */
  maxHrAtSec: number | null;
  rmssdMs: number | null;
  sdnnMs: number | null;
  hrSeries: HrBin[];
}

interface InternalBeat {
  tMs: number;
  rrMs: number;
  afterSilence: boolean;
  counted: boolean;
}

interface StripSpec {
  startSec: number;
  tag?: string;
}

function medianSorted(arr: readonly number[]): number {
  const n = arr.length;
  if (n === 0) return 0;
  const mid = n >> 1;
  return (n & 1) === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) * 0.5;
}

function formatLocalDate(epochMs: number): string {
  const d = new Date(epochMs);
  return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

function formatLocalDateTime(epochMs: number): string {
  const d = new Date(epochMs);
  const h24 = d.getHours();
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${formatLocalDate(epochMs)}, ${h12}:${min} ${ampm}`;
}

function formatDurationHuman(ms: number): string {
  if (ms <= 0) return '0 s';
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`;
  const totalSec = Math.round(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return s > 0 ? `${h} h ${m} min ${s} s` : `${h} h ${m} min`;
  if (m > 0) return s > 0 ? `${m} min ${s} s` : `${m} min`;
  return `${s} s`;
}

function formatClockSec(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Extracts beats from rec.hr[].rrMs, tags silences, and marks beats that count for averages. */
function extractBeats(
  rec: Pick<HeartFlightRecordingV1, 'startedAtMs' | 'hr'>,
  ecgStartMs: number
): InternalBeat[] {
  const packets = rec.hr;
  if (!packets || packets.length === 0) return [];

  const ecgShiftMs = ecgStartMs - rec.startedAtMs;
  const beats: InternalBeat[] = [];
  let prevPktDt = 0;
  let hasPrevPkt = false;

  for (let p = 0; p < packets.length; p++) {
    const pkt = packets[p];
    const rrs = pkt.rrMs;
    if (!rrs || rrs.length === 0) continue;

    let rrSum = 0;
    const validRrs: number[] = [];
    for (let i = 0; i < rrs.length; i++) {
      const rr = rrs[i];
      if (Number.isFinite(rr) && rr > 0) {
        validRrs.push(rr);
        rrSum += rr;
      }
    }
    if (validRrs.length === 0) continue;

    const afterSilence = hasPrevPkt && pkt.dt - prevPktDt - rrSum > SILENCE_SLACK_MS;
    prevPktDt = pkt.dt;
    hasPrevPkt = true;

    // The last beat of a packet sits at pkt.dt; earlier beats are counted back by later intervals.
    const times = new Array<number>(validRrs.length);
    let cursor = pkt.dt - ecgShiftMs;
    for (let i = validRrs.length - 1; i >= 0; i--) {
      times[i] = cursor;
      cursor -= validRrs[i];
    }

    for (let i = 0; i < validRrs.length; i++) {
      beats.push({
        tMs: times[i],
        rrMs: validRrs[i],
        afterSilence: i === 0 ? afterSilence : false,
        counted: false
      });
    }
  }

  // Mark beats that pass range [300, 2000] ms and lie within 30% of the median of the 11 beats around them.
  const winBuf: number[] = [];
  for (let i = 0; i < beats.length; i++) {
    const rr = beats[i].rrMs;
    if (rr < MIN_RR_MS || rr > MAX_RR_MS) continue;
    const lo = Math.max(0, i - 5);
    const hi = Math.min(beats.length - 1, i + 5);
    winBuf.length = 0;
    for (let j = lo; j <= hi; j++) {
      const rj = beats[j].rrMs;
      if (rj >= MIN_RR_MS && rj <= MAX_RR_MS) {
        winBuf.push(rj);
      }
    }
    winBuf.sort((a, b) => a - b);
    const med = medianSorted(winBuf);
    if (med > 0 && Math.abs(rr - med) <= med * MEDIAN_TOLERANCE) {
      beats[i].counted = true;
    }
  }

  return beats;
}

/** Computes all measured summary facts and 10-second heart rate chart bins for a recording. */
export function measureReport(rec: HeartFlightRecordingV1, timeline: EcgTimeline): EcgReportFacts {
  const durationMs = timeline.uV.length * timeline.dtMs;
  const ecgRecordedMs = timeline.measured * timeline.dtMs;
  const ecgLostMs = Math.max(0, durationMs - ecgRecordedMs);
  const sensorLabel =
    rec.source === 'SIMULATOR'
      ? 'Demo heart, simulated'
      : (rec.deviceName || 'Heart sensor').trim();

  const beats = extractBeats(rec, timeline.startMs);
  const counted: InternalBeat[] = [];
  for (let i = 0; i < beats.length; i++) {
    if (beats[i].counted) counted.push(beats[i]);
  }

  const countedBeats = counted.length;
  let avgHrBpm: number | null = null;
  let sdnnMs: number | null = null;
  let rmssdMs: number | null = null;
  let minHrBpm: number | null = null;
  let minHrAtSec: number | null = null;
  let maxHrBpm: number | null = null;
  let maxHrAtSec: number | null = null;

  if (countedBeats >= MIN_COUNTED_BEATS) {
    let rrSum = 0;
    for (let i = 0; i < countedBeats; i++) rrSum += counted[i].rrMs;
    const meanRr = rrSum / countedBeats;
    avgHrBpm = 60_000 / meanRr;

    let varSum = 0;
    for (let i = 0; i < countedBeats; i++) {
      const d = counted[i].rrMs - meanRr;
      varSum += d * d;
    }
    sdnnMs = Math.sqrt(varSum / (countedBeats - 1));

    // RMSSD over pairs of neighbouring counted beats with no silence between them.
    let diffSqSum = 0;
    let diffCount = 0;
    for (let i = 1; i < beats.length; i++) {
      if (beats[i].counted && beats[i - 1].counted && !beats[i].afterSilence) {
        const d = beats[i].rrMs - beats[i - 1].rrMs;
        diffSqSum += d * d;
        diffCount += 1;
      }
    }
    if (diffCount > 0) {
      rmssdMs = Math.sqrt(diffSqSum / diffCount);
    }

    // Lowest and highest 10 s heart rate over all contiguous segments of counted beats without silence.
    let segStart = 0;
    while (segStart < beats.length) {
      if (!beats[segStart].counted) {
        segStart += 1;
        continue;
      }
      let segEnd = segStart + 1;
      while (segEnd < beats.length && beats[segEnd].counted && !beats[segEnd].afterSilence) {
        segEnd += 1;
      }

      // Two-pointer scan of minimal >= 10 s windows within [segStart, segEnd).
      let winSum = 0;
      let right = segStart;
      for (let left = segStart; left < segEnd; left++) {
        while (right < segEnd && winSum < WINDOW_MS) {
          winSum += beats[right].rrMs;
          right += 1;
        }
        if (winSum < WINDOW_MS) break;
        const count = right - left;
        const bpm = (60_000 * count) / winSum;
        const winStartSec = Math.max(0, (beats[left].tMs - beats[left].rrMs) / 1000);
        if (minHrBpm === null || bpm < minHrBpm) {
          minHrBpm = bpm;
          minHrAtSec = winStartSec;
        }
        if (maxHrBpm === null || bpm > maxHrBpm) {
          maxHrBpm = bpm;
          maxHrAtSec = winStartSec;
        }
        winSum -= beats[left].rrMs;
      }
      segStart = segEnd;
    }
  }

  // 10-second heart rate chart bins across the whole recording.
  const totalSec = durationMs / 1000;
  const numBins = Math.max(1, Math.ceil(totalSec / STRIP_SEC));
  const binRrSum = new Float64Array(numBins);
  const binCount = new Int32Array(numBins);
  for (let i = 0; i < counted.length; i++) {
    const bin = Math.floor(counted[i].tMs / 10_000);
    if (bin >= 0 && bin < numBins) {
      binRrSum[bin] += counted[i].rrMs;
      binCount[bin] += 1;
    }
  }
  const hrSeries: HrBin[] = new Array(numBins);
  for (let b = 0; b < numBins; b++) {
    const centerSec = Math.min(totalSec, (b + 0.5) * STRIP_SEC);
    hrSeries[b] = {
      tSec: centerSec,
      bpm: binCount[b] >= MIN_BIN_BEATS ? (60_000 * binCount[b]) / binRrSum[b] : null
    };
  }

  return {
    startMs: timeline.startMs,
    durationMs,
    ecgRecordedMs,
    ecgLostMs,
    sensorLabel,
    countedBeats,
    avgHrBpm,
    minHrBpm,
    minHrAtSec,
    maxHrBpm,
    maxHrAtSec,
    rmssdMs,
    sdnnMs,
    hrSeries
  };
}

/** Fraction of a 10 s strip that has measured ECG samples (0..1). */
function stripMeasuredFraction(timeline: EcgTimeline, startSec: number): number {
  const idx0 = Math.max(0, Math.round((startSec * 1000) / timeline.dtMs));
  const idx1 = Math.min(timeline.uV.length, Math.round(((startSec + STRIP_SEC) * 1000) / timeline.dtMs));
  const span = idx1 - idx0;
  if (span <= 0) return 0;
  let measured = 0;
  for (let r = 0; r < timeline.runs.length; r++) {
    const run = timeline.runs[r];
    if (run.end <= idx0) continue;
    if (run.start >= idx1) break;
    measured += Math.min(run.end, idx1) - Math.max(run.start, idx0);
  }
  return measured / span;
}

/** Chooses which 10-second ECG strips to print, ordered by time. */
function selectStrips(timeline: EcgTimeline, facts: EcgReportFacts): StripSpec[] {
  const totalSec = facts.durationMs / 1000;
  if (totalSec <= SHORT_RECORDING_MAX_SEC) {
    const count = Math.max(1, Math.ceil(totalSec / STRIP_SEC));
    const strips: StripSpec[] = [];
    for (let i = 0; i < count; i++) {
      strips.push({ startSec: i * STRIP_SEC });
    }
    return strips;
  }

  const maxStart = Math.max(0, totalSec - STRIP_SEC);
  const clampStart = (t: number) => Math.max(0, Math.min(maxStart, t));
  const strips: StripSpec[] = [];

  if (facts.minHrAtSec !== null) {
    const s = clampStart(facts.minHrAtSec);
    if (stripMeasuredFraction(timeline, s) >= 0.5) {
      strips.push({ startSec: s, tag: 'Lowest heart rate' });
    }
  }
  if (facts.maxHrAtSec !== null) {
    const s = clampStart(facts.maxHrAtSec);
    if (stripMeasuredFraction(timeline, s) >= 0.5) {
      strips.push({ startSec: s, tag: 'Highest heart rate' });
    }
  }
  for (let k = 0; k < LONG_EVEN_STRIPS; k++) {
    const s = (k / (LONG_EVEN_STRIPS - 1)) * maxStart;
    if (stripMeasuredFraction(timeline, s) >= 0.5) {
      strips.push({ startSec: s });
    }
  }

  if (strips.length === 0) {
    strips.push({ startSec: 0 });
  }
  strips.sort((a, b) => a.startSec - b.startSec);
  return strips;
}

/** Creates the reusable 250 x 30 mm pink ECG paper grid Form XObject (1 mm minor, 5 mm major). */
function createEcgGrid(doc: PdfDocument): PdfFormXObject {
  return doc.createFormXObject(STRIP_W, STRIP_H, c => {
    // 1 mm minor grid lines
    c.setStrokeColor(0.95, 0.82, 0.84);
    c.setLineWidth(0.11);
    for (let x = 1; x < STRIP_W; x++) {
      if (x % 5 === 0) continue;
      c.line(x, 0, x, STRIP_H);
    }
    for (let y = 1; y < STRIP_H; y++) {
      if (y % 5 === 0) continue;
      c.line(0, y, STRIP_W, y);
    }

    // 5 mm major grid lines and border
    c.setStrokeColor(0.87, 0.58, 0.62);
    c.setLineWidth(0.24);
    for (let x = 0; x <= STRIP_W; x += 5) {
      c.line(x, 0, x, STRIP_H);
    }
    for (let y = 0; y <= STRIP_H; y += 5) {
      c.line(0, y, STRIP_W, y);
    }
  });
}

function drawFooter(page: PdfCanvas, dateLabel: string, pageNum: number, totalPages: number): void {
  page.setStrokeColor(0.84, 0.85, 0.87);
  page.setLineWidth(0.2);
  page.line(MARGIN_X, 198, RIGHT_X, 198);
  page.setFillColor(0.38, 0.4, 0.44);
  page.text(dateLabel, MARGIN_X, 203, 8.5);
  page.text(`Page ${pageNum} of ${totalPages}`, RIGHT_X, 203, 8.5, { align: 'right' });
}

function pickNiceStep(span: number, targetTicks: number): number {
  const raw = span / Math.max(1, targetTicks);
  const candidates = [0.25, 0.5, 1, 2, 5, 10, 15, 20, 30, 60];
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i] >= raw) return candidates[i];
  }
  return Math.ceil(raw / 30) * 30;
}

function drawHeartRateChart(page: PdfCanvas, facts: EcgReportFacts): void {
  const titleY = 66;
  const plotX = 27;
  const plotY = 70;
  const plotW = RIGHT_X - plotX;
  const plotH = 58;
  const plotBottom = plotY + plotH;

  page.setFillColor(0.12, 0.14, 0.17);
  page.text('Heart rate (10 s averages)', MARGIN_X, titleY, 9.5, { bold: true });

  // Compute Y bounds from measured 10 s bins.
  let minBpm = Infinity;
  let maxBpm = -Infinity;
  for (let i = 0; i < facts.hrSeries.length; i++) {
    const v = facts.hrSeries[i].bpm;
    if (v === null) continue;
    if (v < minBpm) minBpm = v;
    if (v > maxBpm) maxBpm = v;
  }

  const hasData = Number.isFinite(minBpm) && Number.isFinite(maxBpm);
  const yStep = hasData && maxBpm - minBpm > 80 ? 20 : 10;
  const yMin = hasData ? Math.max(20, Math.floor((minBpm - 6) / yStep) * yStep) : 40;
  const yMax = hasData ? Math.max(yMin + yStep * 2, Math.ceil((maxBpm + 6) / yStep) * yStep) : 120;

  // Frame and subtle horizontal grid lines.
  page.setStrokeColor(0.88, 0.89, 0.91);
  page.setLineWidth(0.2);
  page.setFillColor(0.38, 0.4, 0.44);
  for (let v = yMin; v <= yMax; v += yStep) {
    const y = plotBottom - ((v - yMin) / (yMax - yMin)) * plotH;
    page.line(plotX, y, plotX + plotW, y);
    page.text(String(v), plotX - 2, y + 1, 7.5, { align: 'right' });
  }
  page.text('bpm', MARGIN_X, plotY + 2.5, 7.5);

  // X-axis in minutes.
  const totalMin = Math.max(1 / 6, facts.durationMs / 60_000);
  const xStep = pickNiceStep(totalMin, 8);
  page.setStrokeColor(0.88, 0.89, 0.91);
  page.setLineWidth(0.2);
  for (let m = 0; m <= totalMin + 1e-6; m += xStep) {
    const x = plotX + (m / totalMin) * plotW;
    if (x > plotX + plotW + 0.1) break;
    page.line(x, plotY, x, plotBottom);
    const label = Number.isInteger(m) ? String(m) : m.toFixed(1).replace(/\.0$/, '');
    const align = x > RIGHT_X - 4 ? 'right' : 'center';
    page.text(label, Math.min(x, RIGHT_X), plotBottom + 4.2, 7.5, { align });
  }
  page.text('Minutes', plotX + plotW * 0.5, plotBottom + 8.4, 7.5, { align: 'center' });

  // Axis box outline.
  page.setStrokeColor(0.62, 0.65, 0.7);
  page.setLineWidth(0.25);
  page.rect(plotX, plotY, plotW, plotH, 'stroke');

  if (!hasData) {
    page.setFillColor(0.45, 0.47, 0.52);
    page.text('Not measured', plotX + plotW * 0.5, plotY + plotH * 0.5 + 1.5, 9, { align: 'center' });
    return;
  }

  // Plot 10-second averages, breaking the line wherever a bin has no beats.
  page.save();
  page.clipRect(plotX, plotY, plotW, plotH);
  page.setStrokeColor(0.11, 0.25, 0.45);
  page.setFillColor(0.11, 0.25, 0.45);
  page.setLineWidth(0.45);
  page.setLineJoin(1);

  const xs: number[] = [];
  const ys: number[] = [];
  const flushSegment = (): void => {
    if (xs.length >= 2) {
      page.polyline(xs, ys);
    } else if (xs.length === 1) {
      page.rect(xs[0] - 0.5, ys[0] - 0.5, 1, 1, 'fill');
    }
    xs.length = 0;
    ys.length = 0;
  };

  for (let i = 0; i < facts.hrSeries.length; i++) {
    const pt = facts.hrSeries[i];
    if (pt.bpm === null) {
      flushSegment();
      continue;
    }
    const x = plotX + (pt.tSec / (totalMin * 60)) * plotW;
    const y = plotBottom - ((pt.bpm - yMin) / (yMax - yMin)) * plotH;
    xs.push(x);
    ys.push(y);
  }
  flushSegment();
  page.restore();
}

/** Measures the mean heart rate (bpm) of counted beats inside [startSec, startSec + 10). */
function stripHeartRateBpm(countedBeats: readonly CountedBeat[], startSec: number): number | null {
  const startMs = startSec * 1000;
  const endMs = (startSec + STRIP_SEC) * 1000;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < countedBeats.length; i++) {
    const b = countedBeats[i];
    if (b.tMs >= startMs && b.tMs < endMs) {
      sum += b.rrMs;
      count += 1;
    }
  }
  return count >= 2 ? 60_000 / (sum / count) : null;
}

function drawEcgStrip(
  page: PdfCanvas,
  grid: PdfFormXObject,
  timeline: EcgTimeline,
  countedBeats: readonly CountedBeat[],
  spec: StripSpec,
  stripY: number
): void {
  const totalSec = (timeline.uV.length * timeline.dtMs) / 1000;
  const startSec = spec.startSec;
  const idx0 = Math.max(0, Math.floor((startSec * 1000) / timeline.dtMs));
  const idx1 = Math.min(timeline.uV.length, Math.ceil(((startSec + STRIP_SEC) * 1000) / timeline.dtMs));

  // Gather measured samples in this strip to compute median vertical centre and 0.5-99.5% range.
  let measuredCount = 0;
  for (let r = 0; r < timeline.runs.length; r++) {
    const run = timeline.runs[r];
    if (run.end <= idx0) continue;
    if (run.start >= idx1) break;
    measuredCount += Math.min(run.end, idx1) - Math.max(run.start, idx0);
  }

  let medianUV = 0;
  let gainMmPerMv = 10;
  if (measuredCount > 0) {
    const vals = new Int16Array(measuredCount);
    let pos = 0;
    for (let r = 0; r < timeline.runs.length; r++) {
      const run = timeline.runs[r];
      if (run.end <= idx0) continue;
      if (run.start >= idx1) break;
      const a = Math.max(run.start, idx0);
      const b = Math.min(run.end, idx1);
      vals.set(timeline.uV.subarray(a, b), pos);
      pos += b - a;
    }
    vals.sort();
    const mid = measuredCount >> 1;
    medianUV = (measuredCount & 1) === 1 ? vals[mid] : (vals[mid - 1] + vals[mid]) * 0.5;
    const p05 = vals[Math.floor((measuredCount - 1) * 0.005)];
    const p995 = vals[Math.floor((measuredCount - 1) * 0.995)];
    if ((p995 - p05) / 1000 > AUTO_HALF_GAIN_MV) {
      gainMmPerMv = 5;
    }
  }

  // Strip header label: time since start (+ optional tag), strip heart rate, and 5 mm/mV note when halved.
  const endSec = Math.min(totalSec, startSec + STRIP_SEC);
  const timeLabel = `${formatClockSec(startSec)} - ${formatClockSec(endSec)}`;
  page.setFillColor(0.12, 0.14, 0.17);
  page.text(spec.tag ? `${timeLabel}   ${spec.tag}` : timeLabel, MARGIN_X, stripY - 2.2, 8.5, {
    bold: Boolean(spec.tag)
  });

  const stripHr = stripHeartRateBpm(countedBeats, startSec);
  const rightParts: string[] = [];
  if (stripHr !== null) rightParts.push(`${Math.round(stripHr)} bpm`);
  if (gainMmPerMv === 5) rightParts.push('5 mm/mV');
  if (rightParts.length > 0) {
    page.setFillColor(0.25, 0.28, 0.33);
    page.text(rightParts.join('   |   '), RIGHT_X, stripY - 2.2, 8.5, { align: 'right' });
  }

  // Pink 1 mm / 5 mm grid Form XObject.
  page.drawXObject(grid, MARGIN_X, stripY);

  // Clipped near-black trace (0.25 mm) and "Signal lost" labels for gaps wider than 15 mm.
  page.save();
  page.clipRect(MARGIN_X, stripY, STRIP_W, STRIP_H);

  const centerY = stripY + STRIP_H * 0.5;
  const uVToMm = gainMmPerMv / 1000;
  page.setStrokeColor(0.08, 0.09, 0.11);
  page.setLineWidth(0.25);
  page.setLineJoin(1);

  for (let r = 0; r < timeline.runs.length; r++) {
    const run = timeline.runs[r];
    if (run.end <= idx0) continue;
    if (run.start >= idx1) break;
    const a = Math.max(run.start, idx0);
    const b = Math.min(run.end, idx1);
    const count = b - a;
    if (count < 2) continue;
    const xs = new Float64Array(count);
    const ys = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const g = a + i;
      xs[i] = MARGIN_X + ((g * timeline.dtMs) / 1000 - startSec) * MM_PER_SEC;
      ys[i] = centerY - (timeline.uV[g] - medianUV) * uVToMm;
    }
    page.polyline(xs, ys, count);
  }

  // Label every inter-run dropout overlapping this strip when the visible gap exceeds 15 mm.
  page.setFillColor(0.45, 0.35, 0.38);
  for (let r = 1; r < timeline.runs.length; r++) {
    const gapStart = timeline.runs[r - 1].end;
    const gapEnd = timeline.runs[r].start;
    if (gapEnd <= idx0) continue;
    if (gapStart >= idx1) break;
    const g0 = Math.max(gapStart, idx0);
    const g1 = Math.min(gapEnd, idx1);
    const x0 = MARGIN_X + Math.max(0, ((g0 * timeline.dtMs) / 1000 - startSec) * MM_PER_SEC);
    const x1 = MARGIN_X + Math.min(STRIP_W, ((g1 * timeline.dtMs) / 1000 - startSec) * MM_PER_SEC);
    if (x1 - x0 > MIN_LOST_LABEL_MM) {
      page.text('Signal lost', (x0 + x1) * 0.5, centerY + 1, 8, { align: 'center' });
    }
  }

  page.restore();
}

/** Builds a multi-page printable landscape PDF ECG report, or null if the recording has no ECG. */
export function buildEcgReport(rec: HeartFlightRecordingV1): Uint8Array<ArrayBuffer> | null {
  const timeline = layOutEcg(rec);
  if (!timeline) return null;

  const facts = measureReport(rec, timeline);
  const allBeats = extractBeats(rec, timeline.startMs);
  const countedBeats: CountedBeat[] = [];
  for (let i = 0; i < allBeats.length; i++) {
    if (allBeats[i].counted) {
      countedBeats.push({ tMs: allBeats[i].tMs, rrMs: allBeats[i].rrMs });
    }
  }

  const strips = selectStrips(timeline, facts);
  const totalPages = 1 + Math.ceil(Math.max(0, strips.length - 1) / STRIPS_PER_CONT_PAGE);
  const dateLabel = formatLocalDate(facts.startMs);

  const doc = new PdfDocument(`ECG report - ${dateLabel}`);
  const grid = createEcgGrid(doc);

  // Page 1: header, measured facts, heart rate chart, and the first ECG strip.
  const page1 = doc.addPage(PAGE_W, PAGE_H);
  page1.setFillColor(0.08, 0.1, 0.14);
  page1.text('ECG report', MARGIN_X, 16, 15, { bold: true });
  page1.setFillColor(0.35, 0.38, 0.43);
  page1.text('25 mm/s, 10 mm/mV unless marked', RIGHT_X, 16, 9, { align: 'right' });

  const metaLine = `${formatLocalDateTime(facts.startMs)}   |   Length: ${formatDurationHuman(facts.durationMs)}   |   Sensor: ${facts.sensorLabel}`;
  page1.setFillColor(0.25, 0.28, 0.33);
  page1.text(metaLine, MARGIN_X, 22, 9);

  page1.setStrokeColor(0.84, 0.85, 0.87);
  page1.setLineWidth(0.25);
  page1.line(MARGIN_X, 25.5, RIGHT_X, 25.5);

  const fmtBpm = (v: number | null): string => (v === null ? 'Not measured' : `${Math.round(v)} bpm`);
  const fmtMs = (v: number | null): string => (v === null ? 'Not measured' : `${Math.round(v)} ms`);

  const factRows: { label: string; value: string }[][] = [
    [
      { label: 'Average heart rate', value: fmtBpm(facts.avgHrBpm) },
      { label: 'Lowest heart rate (10 s)', value: fmtBpm(facts.minHrBpm) },
      { label: 'Highest heart rate (10 s)', value: fmtBpm(facts.maxHrBpm) },
      { label: 'Beats counted', value: String(facts.countedBeats) }
    ],
    [
      { label: 'Beat-to-beat variation (RMSSD)', value: fmtMs(facts.rmssdMs) },
      { label: 'Overall variation (SDNN)', value: fmtMs(facts.sdnnMs) },
      { label: 'ECG time recorded', value: formatDurationHuman(facts.ecgRecordedMs) },
      { label: 'ECG time lost', value: formatDurationHuman(facts.ecgLostMs) }
    ]
  ];

  const colW = STRIP_W / 4;
  for (let row = 0; row < factRows.length; row++) {
    const labelY = 32 + row * 14.5;
    const valueY = labelY + 5.6;
    for (let col = 0; col < factRows[row].length; col++) {
      const x = MARGIN_X + col * colW;
      const cell = factRows[row][col];
      page1.setFillColor(0.4, 0.43, 0.48);
      page1.text(cell.label, x, labelY, 8);
      page1.setFillColor(0.08, 0.1, 0.14);
      page1.text(cell.value, x, valueY, 11, { bold: true });
    }
  }

  page1.setStrokeColor(0.84, 0.85, 0.87);
  page1.setLineWidth(0.2);
  page1.line(MARGIN_X, 58, RIGHT_X, 58);

  drawHeartRateChart(page1, facts);
  drawEcgStrip(page1, grid, timeline, countedBeats, strips[0], 155);
  drawFooter(page1, dateLabel, 1, totalPages);

  // Continuation pages: 4 ECG strips per page.
  for (let p = 1; p < totalPages; p++) {
    const page = doc.addPage(PAGE_W, PAGE_H);
    page.setFillColor(0.08, 0.1, 0.14);
    page.text('ECG report', MARGIN_X, 15, 11, { bold: true });
    page.setFillColor(0.35, 0.38, 0.43);
    page.text('25 mm/s, 10 mm/mV unless marked', RIGHT_X, 15, 9, { align: 'right' });
    page.setStrokeColor(0.84, 0.85, 0.87);
    page.setLineWidth(0.2);
    page.line(MARGIN_X, 18, RIGHT_X, 18);

    const firstIdx = 1 + (p - 1) * STRIPS_PER_CONT_PAGE;
    for (let slot = 0; slot < STRIPS_PER_CONT_PAGE; slot++) {
      const stripIdx = firstIdx + slot;
      if (stripIdx >= strips.length) break;
      drawEcgStrip(page, grid, timeline, countedBeats, strips[stripIdx], 26 + slot * 42);
    }
    drawFooter(page, dateLabel, p + 1, totalPages);
  }

  return doc.toBytes();
}
