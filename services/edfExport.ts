/**
 * Exports a HeartFlightRecordingV1 as a standards-compliant EDF+C file with two signals:
 * "ECG" (integer microvolts, 130 samples per data record) and "EDF Annotations".
 */
import type { HeartFlightRecordingV1 } from './sessionRecorder.ts';
import { layOutEcg } from './ecgTimeline.ts';
import { STRAP_CORNER_HZ } from './strapFilter.ts';

const SAMPLES_PER_RECORD = 130;
const NUM_SIGNALS = 2;
const HEADER_BYTES = 256 + NUM_SIGNALS * 256;
const MONTHS_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;

interface EdfAnnotation {
  onsetUs: number;
  durationUs?: number;
  text: string;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Formats non-negative integer microseconds as seconds without trailing fractional zeros. */
function formatUs(us: number): string {
  const safe = Math.max(0, Math.round(us));
  const whole = Math.floor(safe / 1_000_000);
  const frac = safe - whole * 1_000_000;
  if (frac === 0) return String(whole);
  const fracStr = String(frac).padStart(6, '0').replace(/0+$/, '');
  return `${whole}.${fracStr}`;
}

/** Formats breathing guide rate with at most one decimal place. */
function formatGuideRate(rateBpm: number): string {
  const rounded = Math.round(rateBpm * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Sanitizes the device identifier for EDF+ local recording identification (no spaces or non-ASCII). */
function formatDeviceField(rec: Pick<HeartFlightRecordingV1, 'source' | 'deviceName'>): string {
  if (rec.source === 'SIMULATOR') return 'Demo_heart';
  const raw = (rec.deviceName || '').trim();
  if (!raw) return 'X';
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    out += code >= 0x21 && code <= 0x7e ? raw[i] : '_';
  }
  return out || 'X';
}

/** Writes an ASCII field space-padded (or truncated) to exact byte width. */
function writeAsciiField(buf: Uint8Array, offset: number, width: number, text: string): number {
  const len = Math.min(text.length, width);
  for (let i = 0; i < len; i++) {
    const c = text.charCodeAt(i);
    buf[offset + i] = c >= 0x20 && c <= 0x7e ? c : 0x20;
  }
  for (let i = len; i < width; i++) {
    buf[offset + i] = 0x20;
  }
  return offset + width;
}

/** Writes raw byte codes of an ASCII/TAL string into buf and returns the next offset. */
function writeRawBytes(buf: Uint8Array, offset: number, text: string): number {
  for (let i = 0; i < text.length; i++) {
    buf[offset + i] = text.charCodeAt(i) & 0xff;
  }
  return offset + text.length;
}

function formatTal(ann: EdfAnnotation): string {
  const onset = `+${formatUs(ann.onsetUs)}`;
  if (ann.durationUs !== undefined) {
    return `${onset}\x15${formatUs(ann.durationUs)}\x14${ann.text}\x14\x00`;
  }
  return `${onset}\x14${ann.text}\x14\x00`;
}

/**
 * Builds an EDF+C binary from a recording's ECG and pacer streams.
 * Returns null when the recording has no ECG samples.
 */
export function buildEdf(rec: HeartFlightRecordingV1): Uint8Array<ArrayBuffer> | null {
  const timeline = layOutEcg(rec);
  if (!timeline) return null;

  const gridLen = timeline.uV.length;
  const numRecords = Math.ceil(gridLen / SAMPLES_PER_RECORD);

  // Integer-microsecond clock keeps every data record onset exactly contiguous.
  const recordDurUs = Math.round(SAMPLES_PER_RECORD * timeline.dtMs * 1000);
  const totalStartUs = Math.round(timeline.startMs * 1000);
  const startSec = Math.floor(totalStartUs / 1_000_000);
  const startFracUs = totalStartUs - startSec * 1_000_000;
  const startDate = new Date(startSec * 1000);

  const gridIndexToOnsetUs = (gridIdx: number): number => {
    const recIdx = Math.floor(gridIdx / SAMPLES_PER_RECORD);
    const rem = gridIdx - recIdx * SAMPLES_PER_RECORD;
    return startFracUs + recIdx * recordDurUs + Math.round((rem * recordDurUs) / SAMPLES_PER_RECORD);
  };

  const annotationsByRecord = new Map<number, EdfAnnotation[]>();
  const addAnnotation = (onsetUs: number, text: string, durationUs?: number): void => {
    const relUs = Math.max(0, onsetUs - startFracUs);
    const recIdx = Math.min(numRecords - 1, Math.floor(relUs / recordDurUs));
    let list = annotationsByRecord.get(recIdx);
    if (!list) {
      list = [];
      annotationsByRecord.set(recIdx, list);
    }
    list.push(durationUs !== undefined ? { onsetUs, durationUs, text } : { onsetUs, text });
  };

  // 1. Dropout gaps between runs.
  for (let r = 1; r < timeline.runs.length; r++) {
    const gapStart = timeline.runs[r - 1].end;
    const gapEnd = timeline.runs[r].start;
    if (gapEnd <= gapStart) continue;
    const onsetUs = gridIndexToOnsetUs(gapStart);
    const endUs = gridIndexToOnsetUs(gapEnd);
    addAnnotation(onsetUs, 'Signal lost', Math.max(0, endUs - onsetUs));
  }

  // 2. Trailing zero-fill marker when the last data record is partially padded.
  const ecgEndOnsetUs = gridIndexToOnsetUs(gridLen);
  if (gridLen < numRecords * SAMPLES_PER_RECORD) {
    addAnnotation(ecgEndOnsetUs, 'Recording ends');
  }

  // 3. Breathing guide state changes from rec.pacer.
  if (rec.pacer && rec.pacer.length > 0) {
    const ecgStartRelMs = timeline.startMs - rec.startedAtMs;
    const ecgEndRelUs = ecgEndOnsetUs - startFracUs;
    const sortedPacer = rec.pacer.slice().sort((a, b) => a.dt - b.dt);
    let lastRunning = false;
    let lastRateText = '';
    let emittedAny = false;

    for (let i = 0; i < sortedPacer.length; i++) {
      const ev = sortedPacer[i];
      const relUs = Math.round((ev.dt - ecgStartRelMs) * 1000);
      if (relUs > ecgEndRelUs) continue;
      const onsetUs = startFracUs + Math.max(0, relUs);
      if (!ev.running) {
        if (!emittedAny || !lastRunning) continue;
        lastRunning = false;
        lastRateText = '';
        addAnnotation(onsetUs, 'Breathing guide off');
      } else {
        const rateText = formatGuideRate(ev.rateBpm);
        if (lastRunning && rateText === lastRateText) continue;
        lastRunning = true;
        lastRateText = rateText;
        emittedAny = true;
        addAnnotation(onsetUs, `Breathing guide ${rateText} a minute`);
      }
    }
  }

  // Sort annotations within each record and compute the even byte size needed for the annotation channel.
  const extraTalsByRecord = new Map<number, string>();
  for (const [recIdx, list] of annotationsByRecord) {
    list.sort((a, b) => a.onsetUs - b.onsetUs);
    let combined = '';
    for (let i = 0; i < list.length; i++) {
      combined += formatTal(list[i]);
    }
    extraTalsByRecord.set(recIdx, combined);
  }

  let maxAnnotBytes = 0;
  for (let k = 0; k < numRecords; k++) {
    const timeTalLen = `+${formatUs(startFracUs + k * recordDurUs)}\x14\x14\x00`.length;
    const extraLen = extraTalsByRecord.get(k)?.length ?? 0;
    const needed = timeTalLen + extraLen;
    if (needed > maxAnnotBytes) maxAnnotBytes = needed;
  }
  // EDF samples are 2-byte int16, so annotation channel byte width must be even.
  const annotBytesPerRecord = (maxAnnotBytes + 1) & ~1;
  const annotSamplesPerRecord = annotBytesPerRecord / 2;

  const ecgBytesPerRecord = SAMPLES_PER_RECORD * 2;
  const recordBytes = ecgBytesPerRecord + annotBytesPerRecord;
  const out = new Uint8Array(HEADER_BYTES + numRecords * recordBytes);

  // Format header dates and times in local time of startMs.
  const year = startDate.getFullYear();
  const month = startDate.getMonth();
  const day = startDate.getDate();
  const dd = pad2(day);
  const mm = pad2(month + 1);
  const yy = pad2(((year % 100) + 100) % 100);
  const yyyy = String(year).padStart(4, '0');
  const hh = pad2(startDate.getHours());
  const mi = pad2(startDate.getMinutes());
  const ss = pad2(startDate.getSeconds());

  const recordingId = `Startdate ${dd}-${MONTHS_EN[month]}-${yyyy} X X ${formatDeviceField(rec)}`;
  const startDateField = `${dd}.${mm}.${yy}`;
  const startTimeField = `${hh}.${mi}.${ss}`;
  const recordDurField = formatUs(recordDurUs);

  // Main EDF+ header (256 bytes).
  let pos = 0;
  pos = writeAsciiField(out, pos, 8, '0');
  pos = writeAsciiField(out, pos, 80, 'X X X X');
  pos = writeAsciiField(out, pos, 80, recordingId);
  pos = writeAsciiField(out, pos, 8, startDateField);
  pos = writeAsciiField(out, pos, 8, startTimeField);
  pos = writeAsciiField(out, pos, 8, String(HEADER_BYTES));
  pos = writeAsciiField(out, pos, 44, 'EDF+C');
  pos = writeAsciiField(out, pos, 8, String(numRecords));
  pos = writeAsciiField(out, pos, 8, recordDurField);
  pos = writeAsciiField(out, pos, 4, String(NUM_SIGNALS));

  // Signal headers (column-major across the 2 signals, 512 bytes total).
  const transducer = rec.source === 'SIMULATOR' ? 'Simulated' : 'Chest strap electrodes';
  const prefilter = `HP:${STRAP_CORNER_HZ}Hz`;

  pos = writeAsciiField(out, pos, 16, 'ECG');
  pos = writeAsciiField(out, pos, 16, 'EDF Annotations');
  pos = writeAsciiField(out, pos, 80, transducer);
  pos = writeAsciiField(out, pos, 80, '');
  pos = writeAsciiField(out, pos, 8, 'uV');
  pos = writeAsciiField(out, pos, 8, '');
  pos = writeAsciiField(out, pos, 8, '-32768');
  pos = writeAsciiField(out, pos, 8, '-1');
  pos = writeAsciiField(out, pos, 8, '32767');
  pos = writeAsciiField(out, pos, 8, '1');
  pos = writeAsciiField(out, pos, 8, '-32768');
  pos = writeAsciiField(out, pos, 8, '-32768');
  pos = writeAsciiField(out, pos, 8, '32767');
  pos = writeAsciiField(out, pos, 8, '32767');
  pos = writeAsciiField(out, pos, 80, prefilter);
  pos = writeAsciiField(out, pos, 80, '');
  pos = writeAsciiField(out, pos, 8, String(SAMPLES_PER_RECORD));
  pos = writeAsciiField(out, pos, 8, String(annotSamplesPerRecord));
  pos = writeAsciiField(out, pos, 32, '');
  pos = writeAsciiField(out, pos, 32, '');

  // Data records: 130 little-endian int16 ECG samples followed by the TAL annotation channel.
  const uV = timeline.uV;
  for (let k = 0; k < numRecords; k++) {
    const recOffset = HEADER_BYTES + k * recordBytes;
    const baseSample = k * SAMPLES_PER_RECORD;
    const count = Math.min(SAMPLES_PER_RECORD, gridLen - baseSample);
    for (let i = 0; i < count; i++) {
      const val = uV[baseSample + i];
      const p = recOffset + i * 2;
      out[p] = val & 0xff;
      out[p + 1] = (val >> 8) & 0xff;
    }

    const annotOffset = recOffset + ecgBytesPerRecord;
    const timeTal = `+${formatUs(startFracUs + k * recordDurUs)}\x14\x14\x00`;
    const nextPos = writeRawBytes(out, annotOffset, timeTal);
    const extra = extraTalsByRecord.get(k);
    if (extra) {
      writeRawBytes(out, nextPos, extra);
    }
  }

  return out;
}
