import type { BreathPhase } from '../types';
import type { PolarAccSample, PolarEcgSample, PolarPmdStats } from './polarPmd';

export const FLIGHT_RECORDING_SCHEMA = 'heart-flight-recording-v1' as const;
/** One file holds at most this much. A longer session runs on into the next part. */
export const MAX_RECORDING_DURATION_MS = 2 * 60 * 60 * 1000;
export const MAX_ECG_SAMPLES = 1_000_000;
export const MAX_ACC_SAMPLES = 1_600_000;
/** How often what has arrived leaves memory for safekeeping */
export const PIECE_MS = 5000;

export type FlightRecordingSource = 'POLAR_H10_PMD' | 'BLE_HRM' | 'SIMULATOR';

export interface RecordedHrPacket {
  dt: number;
  bpm: number;
  rrMs: number[];
  rrFlagPresent: boolean;
}

export interface RecordedEcgBatch {
  dt: number;
  t: number[];
  v: number[];
  hwT?: (number | null)[];
}

export interface RecordedAccBatch {
  dt: number;
  t: number[];
  x: number[];
  y: number[];
  z: number[];
  hwT?: (number | null)[];
}

export interface RecordedPacerEvent {
  dt: number;
  running: boolean;
  rateBpm: number;
  phase: BreathPhase;
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
}

/** What a recording is, without its samples */
export interface RecordingInfo {
  recordedAtIso: string;
  startedAtMs: number;
  durationMs: number;
  deviceName: string;
  source: FlightRecordingSource;
  pmdStats: PolarPmdStats | null;
  summary: {
    hrPackets: number;
    rrBeats: number;
    ecgSamples: number;
    accSamples: number;
  };
}

interface RecordingStreams {
  hr: RecordedHrPacket[];
  ecg: RecordedEcgBatch[];
  acc: RecordedAccBatch[];
  pacer: RecordedPacerEvent[];
}

export interface HeartFlightRecordingV1 extends RecordingInfo, RecordingStreams {
  schema: typeof FLIGHT_RECORDING_SCHEMA;
}

/** A few seconds of each stream as JSON list items, exactly as they stand in the file */
export type RecordingPiece = Record<keyof RecordingStreams, string>;

const STREAMS = ['hr', 'ecg', 'acc', 'pacer'] as const;
const emptyStreams = (): RecordingStreams => ({ hr: [], ecg: [], acc: [], pacer: [] });

const round1 = (v: number): number => Math.round(v * 10) / 10;
const round2 = (v: number): number => Math.round(v * 100) / 100;
const round4 = (v: number): number => Math.round(v * 10000) / 10000;
const clampDt = (dt: number): number =>
  Number.isFinite(dt) ? Math.max(0, Math.min(MAX_RECORDING_DURATION_MS + 60_000, round1(dt))) : 0;

function sanitizeOptionalNum(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function sanitizePmdStats(raw: unknown): PolarPmdStats | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return {
    ecgActive: Boolean(r.ecgActive),
    accActive: Boolean(r.accActive),
    batteryLevel:
      typeof r.batteryLevel === 'number' && Number.isFinite(r.batteryLevel)
        ? Math.max(0, Math.min(100, Math.round(r.batteryLevel)))
        : null,
    ecgSampleRate: Math.max(0, sanitizeOptionalNum(r.ecgSampleRate, 0)),
    accSampleRate: Math.max(0, sanitizeOptionalNum(r.accSampleRate, 0)),
    packetsPerSec: Math.max(0, sanitizeOptionalNum(r.packetsPerSec, 0)),
    deviceName: typeof r.deviceName === 'string' ? r.deviceName.slice(0, 80) : 'Heart Sensor',
    firmware: typeof r.firmware === 'string' ? r.firmware.slice(0, 40) : undefined,
    accRangeG: typeof r.accRangeG === 'number' && Number.isFinite(r.accRangeG) ? r.accRangeG : undefined,
    hwClockLocked: typeof r.hwClockLocked === 'boolean' ? r.hwClockLocked : undefined,
    clockOffsetMs:
      typeof r.clockOffsetMs === 'number' && Number.isFinite(r.clockOffsetMs) ? r.clockOffsetMs : undefined,
    pmdStatus:
      r.pmdStatus === 'ok' ||
      r.pmdStatus === 'partial' ||
      r.pmdStatus === 'failed' ||
      r.pmdStatus === 'unavailable'
        ? r.pmdStatus
        : undefined
  };
}

export interface RecordingStart {
  startedAtMs?: number;
  deviceName: string;
  source: FlightRecordingSource;
  pmdStats: PolarPmdStats | null;
}

/**
 * Captures raw PMD ECG (130 Hz), ACC (200 Hz), BLE 0x2A37 HR/RR packets and breath pacer changes.
 * It holds only the last few seconds: every `PIECE_MS` of incoming data goes to `onPiece`. Arriving
 * data sets the pace, not a timer, because browsers slow the timers of a hidden page.
 */
export class SessionFlightRecorder {
  private recording = false;
  private startedAtMs = 0;
  private deviceName = 'No Sensor';
  private source: FlightRecordingSource = 'BLE_HRM';
  private pmdStats: PolarPmdStats | null = null;
  private held = emptyStreams();
  private onPiece: (piece: RecordingPiece) => void = () => {};
  private lastPieceMs = 0;
  private lastEventDt = 0;
  private hrPackets = 0;
  private rrBeats = 0;
  private ecgSamples = 0;
  private accSamples = 0;

  public get isActive(): boolean {
    return this.recording;
  }

  public start(meta: RecordingStart, onPiece: (piece: RecordingPiece) => void): void {
    const startMs =
      typeof meta.startedAtMs === 'number' && Number.isFinite(meta.startedAtMs)
        ? meta.startedAtMs
        : Date.now();
    this.recording = true;
    this.startedAtMs = startMs;
    this.deviceName = (meta.deviceName || 'Heart Sensor').slice(0, 80);
    this.source = meta.source;
    this.pmdStats = sanitizePmdStats(meta.pmdStats);
    this.held = emptyStreams();
    this.onPiece = onPiece;
    this.lastPieceMs = startMs;
    this.lastEventDt = 0;
    this.hrPackets = 0;
    this.rrBeats = 0;
    this.ecgSamples = 0;
    this.accSamples = 0;
  }

  private keep<K extends keyof RecordingStreams>(stream: K, item: RecordingStreams[K][number], nowMs: number): void {
    (this.held[stream] as RecordingStreams[K][number][]).push(item);
    this.lastEventDt = Math.max(this.lastEventDt, item.dt);
    if (nowMs - this.lastPieceMs >= PIECE_MS) this.flush(nowMs);
  }

  /** Hands over whatever is still in memory. */
  public flush(nowMs = Date.now()): void {
    if (!this.recording) return;
    const held = this.held;
    this.held = emptyStreams();
    this.lastPieceMs = nowMs;
    const items = (list: unknown[]) => JSON.stringify(list).slice(1, -1);
    this.onPiece({ hr: items(held.hr), ecg: items(held.ecg), acc: items(held.acc), pacer: items(held.pacer) });
  }

  public updatePmdStats(stats: PolarPmdStats | null): void {
    if (!this.recording || !stats) return;
    this.pmdStats = sanitizePmdStats(stats);
    if (stats.deviceName) {
      this.deviceName = stats.deviceName.slice(0, 80);
    }
    if (stats.ecgActive || stats.accActive) {
      this.source = 'POLAR_H10_PMD';
    }
  }

  public getElapsedMs(nowMs = Date.now()): number {
    if (!this.recording) return 0;
    return Math.max(0, nowMs - this.startedAtMs);
  }

  public isCapReached(nowMs = Date.now()): boolean {
    if (!this.recording) return false;
    return (
      this.getElapsedMs(nowMs) >= MAX_RECORDING_DURATION_MS ||
      this.ecgSamples >= MAX_ECG_SAMPLES ||
      this.accSamples >= MAX_ACC_SAMPLES
    );
  }

  public recordHr(pkt: {
    timestampMs?: number;
    bpm: number;
    rrMs: readonly number[];
    rrFlagPresent: boolean;
  }): void {
    if (!this.recording) return;
    const rawT =
      typeof pkt.timestampMs === 'number' && Number.isFinite(pkt.timestampMs)
        ? pkt.timestampMs
        : Date.now();
    const dt = clampDt(rawT - this.startedAtMs);
    const bpm = Number.isFinite(pkt.bpm) ? Math.max(0, round1(pkt.bpm)) : 0;
    const rrMs: number[] = [];
    for (let i = 0; i < pkt.rrMs.length; i++) {
      const rr = pkt.rrMs[i];
      if (typeof rr === 'number' && Number.isFinite(rr) && rr > 0) {
        rrMs.push(round2(rr));
      }
    }
    this.hrPackets += 1;
    this.rrBeats += rrMs.length;
    this.keep('hr', { dt, bpm, rrMs, rrFlagPresent: Boolean(pkt.rrFlagPresent) }, rawT);
  }

  public recordEcgBatch(samples: readonly PolarEcgSample[], arrivalMs = Date.now()): void {
    if (!this.recording || !samples || samples.length === 0) return;
    if (this.ecgSamples >= MAX_ECG_SAMPLES) return;

    const dt = clampDt(arrivalMs - this.startedAtMs);
    const remaining = MAX_ECG_SAMPLES - this.ecgSamples;
    const take = Math.min(samples.length, remaining);
    const t: number[] = [];
    const v: number[] = [];
    const hwT: (number | null)[] = [];
    let hasHwT = false;

    for (let i = 0; i < take; i++) {
      const s = samples[i];
      if (!s || !Number.isFinite(s.t) || !Number.isFinite(s.v)) continue;
      t.push(round1(s.t - this.startedAtMs));
      v.push(round4(s.v));
      if (typeof s.hwT === 'number' && Number.isFinite(s.hwT)) {
        hwT.push(round2(s.hwT));
        hasHwT = true;
      } else {
        hwT.push(null);
      }
    }
    if (t.length === 0) return;
    this.ecgSamples += t.length;
    this.keep('ecg', hasHwT ? { dt, t, v, hwT } : { dt, t, v }, arrivalMs);
  }

  public recordAccBatch(samples: readonly PolarAccSample[], arrivalMs = Date.now()): void {
    if (!this.recording || !samples || samples.length === 0) return;
    if (this.accSamples >= MAX_ACC_SAMPLES) return;

    const dt = clampDt(arrivalMs - this.startedAtMs);
    const remaining = MAX_ACC_SAMPLES - this.accSamples;
    const take = Math.min(samples.length, remaining);
    const t: number[] = [];
    const x: number[] = [];
    const y: number[] = [];
    const z: number[] = [];
    const hwT: (number | null)[] = [];
    let hasHwT = false;

    for (let i = 0; i < take; i++) {
      const s = samples[i];
      if (
        !s ||
        !Number.isFinite(s.t) ||
        !Number.isFinite(s.x) ||
        !Number.isFinite(s.y) ||
        !Number.isFinite(s.z)
      ) {
        continue;
      }
      t.push(round1(s.t - this.startedAtMs));
      x.push(round4(s.x));
      y.push(round4(s.y));
      z.push(round4(s.z));
      if (typeof s.hwT === 'number' && Number.isFinite(s.hwT)) {
        hwT.push(round2(s.hwT));
        hasHwT = true;
      } else {
        hwT.push(null);
      }
    }
    if (t.length === 0) return;
    this.accSamples += t.length;
    this.keep('acc', hasHwT ? { dt, t, x, y, z, hwT } : { dt, t, x, y, z }, arrivalMs);
  }

  public recordPacer(ev: Omit<RecordedPacerEvent, 'dt'>, nowMs = Date.now()): void {
    if (!this.recording) return;
    this.keep(
      'pacer',
      {
        dt: clampDt(nowMs - this.startedAtMs),
        running: Boolean(ev.running),
        rateBpm: Number.isFinite(ev.rateBpm) ? round2(ev.rateBpm) : 6,
        phase: ev.phase,
        inhale: Number.isFinite(ev.inhale) ? round2(ev.inhale) : 4.2,
        holdIn: Number.isFinite(ev.holdIn) ? round2(ev.holdIn) : 0,
        exhale: Number.isFinite(ev.exhale) ? round2(ev.exhale) : 5.8,
        holdOut: Number.isFinite(ev.holdOut) ? round2(ev.holdOut) : 0
      },
      nowMs
    );
  }

  /** The recording so far */
  public info(nowMs = Date.now()): RecordingInfo {
    const lengthMs = Math.max(nowMs - this.startedAtMs, this.lastEventDt);
    return {
      recordedAtIso: new Date(this.startedAtMs).toISOString(),
      startedAtMs: Math.round(this.startedAtMs),
      durationMs: Math.max(100, Math.min(MAX_RECORDING_DURATION_MS + 60_000, round1(lengthMs))),
      deviceName: this.deviceName,
      source: this.source,
      pmdStats: this.pmdStats,
      summary: {
        hrPackets: this.hrPackets,
        rrBeats: this.rrBeats,
        ecgSamples: this.ecgSamples,
        accSamples: this.accSamples
      }
    };
  }

  /** Hands over the last piece and ends the recording. */
  public stop(endedAtMs = Date.now()): RecordingInfo | null {
    if (!this.recording) return null;
    this.flush(endedAtMs);
    this.recording = false;
    return this.info(endedAtMs);
  }
}

/** The recording file as a list of texts to join, so a long one never has to exist as one giant string. */
export function recordingFileParts(info: RecordingInfo, pieces: readonly RecordingPiece[]): string[] {
  const { recordedAtIso, startedAtMs, durationMs, deviceName, source, pmdStats, summary } = info;
  const head = { schema: FLIGHT_RECORDING_SCHEMA, recordedAtIso, startedAtMs, durationMs, deviceName, source, pmdStats, summary };
  const parts = [JSON.stringify(head).slice(0, -1)];
  for (const stream of STREAMS) {
    parts.push(`,"${stream}":[`);
    let first = true;
    for (const piece of pieces) {
      if (!piece[stream]) continue;
      if (!first) parts.push(',');
      parts.push(piece[stream]);
      first = false;
    }
    parts.push(']');
  }
  parts.push('}');
  return parts;
}

/** Puts the pieces of a stored recording back together for replay. */
export function joinRecording(info: RecordingInfo, pieces: readonly RecordingPiece[]): HeartFlightRecordingV1 {
  const streams = emptyStreams();
  for (const piece of pieces) {
    for (const stream of STREAMS) {
      const items = JSON.parse(`[${piece[stream]}]`) as { dt: number }[];
      for (const item of items) (streams[stream] as { dt: number }[]).push(item);
    }
  }
  for (const stream of STREAMS) (streams[stream] as { dt: number }[]).sort((a, b) => a.dt - b.dt);
  const { recordedAtIso, startedAtMs, durationMs, deviceName, source, pmdStats, summary } = info;
  return { schema: FLIGHT_RECORDING_SCHEMA, recordedAtIso, startedAtMs, durationMs, deviceName, source, pmdStats, summary, ...streams };
}

const VALID_PHASES = new Set<BreathPhase>(['Inhale', 'Hold (Full)', 'Exhale', 'Hold (Empty)']);

export function parseFlightRecordingJson(raw: string): HeartFlightRecordingV1 {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('Recording file is empty.');
  }
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid recording JSON structure.');
  }
  if (parsed.schema !== FLIGHT_RECORDING_SCHEMA) {
    throw new Error(`Unsupported recording schema: ${String(parsed.schema ?? 'missing')}`);
  }
  const durationMs = Number(parsed.durationMs);
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_RECORDING_DURATION_MS + 60_000) {
    throw new Error('Recording duration is missing or out of bounds.');
  }
  const startedAtMs =
    typeof parsed.startedAtMs === 'number' && Number.isFinite(parsed.startedAtMs)
      ? parsed.startedAtMs
      : Date.now();
  const recordedAtIso =
    typeof parsed.recordedAtIso === 'string' && parsed.recordedAtIso.length > 0
      ? parsed.recordedAtIso
      : new Date(startedAtMs).toISOString();
  const source: FlightRecordingSource =
    parsed.source === 'POLAR_H10_PMD' || parsed.source === 'BLE_HRM' || parsed.source === 'SIMULATOR'
      ? parsed.source
      : 'BLE_HRM';
  const deviceName =
    typeof parsed.deviceName === 'string' && parsed.deviceName.trim()
      ? parsed.deviceName.trim().slice(0, 80)
      : 'Recorded Session';
  const pmdStats = sanitizePmdStats(parsed.pmdStats);

  const hrIn = Array.isArray(parsed.hr) ? parsed.hr : [];
  const hr: RecordedHrPacket[] = [];
  let rrBeats = 0;
  for (let i = 0; i < hrIn.length; i++) {
    const item = hrIn[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const dt = clampDt(Number(item.dt));
    const bpm = Number.isFinite(Number(item.bpm)) ? Math.max(0, Number(item.bpm)) : 0;
    const rawRrs = Array.isArray(item.rrMs) ? item.rrMs : [];
    const rrMs: number[] = [];
    for (let k = 0; k < rawRrs.length; k++) {
      const r = Number(rawRrs[k]);
      if (Number.isFinite(r) && r > 0) rrMs.push(r);
    }
    rrBeats += rrMs.length;
    hr.push({ dt, bpm, rrMs, rrFlagPresent: Boolean(item.rrFlagPresent) });
  }
  hr.sort((a, b) => a.dt - b.dt);

  const ecgIn = Array.isArray(parsed.ecg) ? parsed.ecg : [];
  const ecg: RecordedEcgBatch[] = [];
  let ecgSamples = 0;
  for (let i = 0; i < ecgIn.length && ecgSamples < MAX_ECG_SAMPLES; i++) {
    const item = ecgIn[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const dt = clampDt(Number(item.dt));
    const rawT = Array.isArray(item.t) ? item.t : [];
    const rawV = Array.isArray(item.v) ? item.v : [];
    const rawHwT = Array.isArray(item.hwT) ? item.hwT : null;
    const n = Math.min(rawT.length, rawV.length, MAX_ECG_SAMPLES - ecgSamples);
    const t: number[] = [];
    const v: number[] = [];
    const hwT: (number | null)[] = [];
    let hasHwT = false;
    for (let k = 0; k < n; k++) {
      const tk = Number(rawT[k]);
      const vk = Number(rawV[k]);
      if (!Number.isFinite(tk) || !Number.isFinite(vk)) continue;
      t.push(tk);
      v.push(vk);
      if (rawHwT && k < rawHwT.length) {
        const hk = rawHwT[k] === null ? Number.NaN : Number(rawHwT[k]);
        if (Number.isFinite(hk)) {
          hwT.push(hk);
          hasHwT = true;
        } else {
          hwT.push(null);
        }
      }
    }
    if (t.length > 0) {
      ecgSamples += t.length;
      ecg.push(hasHwT ? { dt, t, v, hwT } : { dt, t, v });
    }
  }
  ecg.sort((a, b) => a.dt - b.dt);

  const accIn = Array.isArray(parsed.acc) ? parsed.acc : [];
  const acc: RecordedAccBatch[] = [];
  let accSamples = 0;
  for (let i = 0; i < accIn.length && accSamples < MAX_ACC_SAMPLES; i++) {
    const item = accIn[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const dt = clampDt(Number(item.dt));
    const rawT = Array.isArray(item.t) ? item.t : [];
    const rawX = Array.isArray(item.x) ? item.x : [];
    const rawY = Array.isArray(item.y) ? item.y : [];
    const rawZ = Array.isArray(item.z) ? item.z : [];
    const rawHwT = Array.isArray(item.hwT) ? item.hwT : null;
    const n = Math.min(rawT.length, rawX.length, rawY.length, rawZ.length, MAX_ACC_SAMPLES - accSamples);
    const t: number[] = [];
    const x: number[] = [];
    const y: number[] = [];
    const z: number[] = [];
    const hwT: (number | null)[] = [];
    let hasHwT = false;
    for (let k = 0; k < n; k++) {
      const tk = Number(rawT[k]);
      const xk = Number(rawX[k]);
      const yk = Number(rawY[k]);
      const zk = Number(rawZ[k]);
      if (!Number.isFinite(tk) || !Number.isFinite(xk) || !Number.isFinite(yk) || !Number.isFinite(zk)) continue;
      t.push(tk);
      x.push(xk);
      y.push(yk);
      z.push(zk);
      if (rawHwT && k < rawHwT.length) {
        const hk = rawHwT[k] === null ? Number.NaN : Number(rawHwT[k]);
        if (Number.isFinite(hk)) {
          hwT.push(hk);
          hasHwT = true;
        } else {
          hwT.push(null);
        }
      }
    }
    if (t.length > 0) {
      accSamples += t.length;
      acc.push(hasHwT ? { dt, t, x, y, z, hwT } : { dt, t, x, y, z });
    }
  }
  acc.sort((a, b) => a.dt - b.dt);

  const pacerIn = Array.isArray(parsed.pacer) ? parsed.pacer : [];
  const pacer: RecordedPacerEvent[] = [];
  for (let i = 0; i < pacerIn.length; i++) {
    const item = pacerIn[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const phase = VALID_PHASES.has(item.phase as BreathPhase) ? (item.phase as BreathPhase) : 'Inhale';
    pacer.push({
      dt: clampDt(Number(item.dt)),
      running: Boolean(item.running),
      rateBpm: Number.isFinite(Number(item.rateBpm)) ? Number(item.rateBpm) : 6,
      phase,
      inhale: Number.isFinite(Number(item.inhale)) ? Math.max(0.5, Number(item.inhale)) : 4.2,
      holdIn: Number.isFinite(Number(item.holdIn)) ? Math.max(0, Number(item.holdIn)) : 0,
      exhale: Number.isFinite(Number(item.exhale)) ? Math.max(0.5, Number(item.exhale)) : 5.8,
      holdOut: Number.isFinite(Number(item.holdOut)) ? Math.max(0, Number(item.holdOut)) : 0
    });
  }
  pacer.sort((a, b) => a.dt - b.dt);

  if (hr.length === 0 && ecg.length === 0 && acc.length === 0) {
    throw new Error('Recording contains zero telemetry samples.');
  }

  return {
    schema: FLIGHT_RECORDING_SCHEMA,
    recordedAtIso,
    startedAtMs,
    durationMs,
    deviceName,
    source,
    pmdStats,
    summary: {
      hrPackets: hr.length,
      rrBeats,
      ecgSamples,
      accSamples
    },
    hr,
    ecg,
    acc,
    pacer
  };
}

export function buildRecordingFilename(rec: Pick<RecordingInfo, 'startedAtMs'>, ext = 'json'): string {
  const d = new Date(Number.isFinite(rec.startedAtMs) ? rec.startedAtMs : Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `heart-session-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;
}

/** Triggers a browser download from raw blob parts and returns the file name. */
export function downloadFile(parts: BlobPart[], type: string, filename: string): string {
  const blob = new Blob(parts, { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return filename;
}

/** Saves the recording file to the person's downloads and returns its name. */
export function downloadRecording(info: RecordingInfo, pieces: readonly RecordingPiece[]): string {
  return downloadFile(
    recordingFileParts(info, pieces),
    'application/json;charset=utf-8',
    buildRecordingFilename(info)
  );
}

/** After a gap this long the ECG and motion start afresh. The beats are kept up to `KEEP_BEATS_MS` (timedBeats.ts). */
export const BEAT_GAP_MS = 12_000;

export interface FlightReplayCallbacks {
  /** `afterGap` marks the first beats after the sensor had been silent for longer than `BEAT_GAP_MS`. */
  onHrEvent: (ev: { bpm: number; rrMs: number[]; timestampMs: number; rrFlagPresent: boolean; afterGap: boolean; gapMs: number }) => void;
  onEcgBatch: (samples: PolarEcgSample[]) => void;
  onAccBatch: (samples: PolarAccSample[]) => void;
  onPacerEvent?: (ev: RecordedPacerEvent) => void;
  onResetAnchor?: () => void;
  onComplete?: () => void;
}

/**
 * Tick-driven playback of a `HeartFlightRecordingV1`. Samples keep the recording's own spacing at every
 * speed, so a QT interval or a beat measures the same at 2x as live. Their clock follows the wall clock,
 * runs ahead of it at 2x, never falls behind it and never runs backwards. `hwT` passes through untouched.
 */
export class FlightReplayController {
  public readonly recording: HeartFlightRecordingV1;
  private cb: FlightReplayCallbacks;
  private playheadMs = 0;
  private hrIdx = 0;
  private ecgIdx = 0;
  private accIdx = 0;
  private pacerIdx = 0;
  private speed: 1 | 2 = 1;
  private playing = false;
  private lastStepWallMs = 0;
  private clockMs = 0;
  private lastBeatDt = -1;

  constructor(recording: HeartFlightRecordingV1, callbacks: FlightReplayCallbacks) {
    this.recording = recording;
    this.cb = callbacks;
  }

  public get isPlaying(): boolean {
    return this.playing;
  }

  public get currentPlayheadMs(): number {
    return this.playheadMs;
  }

  public get currentSpeed(): 1 | 2 {
    return this.speed;
  }

  public play(wallNowMs = Date.now()): void {
    if (this.playheadMs >= this.recording.durationMs) {
      this.seek(0, wallNowMs);
    }
    this.playing = true;
    this.lastStepWallMs = wallNowMs;
  }

  public pause(): void {
    this.playing = false;
  }

  public setSpeed(speed: 1 | 2): void {
    this.speed = speed;
  }

  public seek(targetMs: number, wallNowMs = Date.now()): void {
    const clamped = Math.max(0, Math.min(this.recording.durationMs, targetMs));
    this.playheadMs = clamped;
    this.lastStepWallMs = wallNowMs;
    this.hrIdx = lowerBoundByDt(this.recording.hr, clamped);
    this.ecgIdx = lowerBoundByDt(this.recording.ecg, clamped);
    this.accIdx = lowerBoundByDt(this.recording.acc, clamped);
    this.pacerIdx = lowerBoundByDt(this.recording.pacer, clamped);
    this.lastBeatDt = -1;
    this.cb.onResetAnchor?.();
    // Apply the most recent pacer state at or before targetMs on seek
    if (this.pacerIdx > 0 && this.cb.onPacerEvent) {
      this.cb.onPacerEvent(this.recording.pacer[this.pacerIdx - 1]);
    }
  }

  public step(wallNowMs = Date.now()): number {
    if (!this.playing) return this.playheadMs;

    const rawDelta = this.lastStepWallMs > 0 ? wallNowMs - this.lastStepWallMs : 20;
    this.lastStepWallMs = wallNowMs;
    const boundedDelta = Math.max(0, Math.min(250, rawDelta)) * this.speed;
    const nextPlayhead = Math.min(this.recording.durationMs, this.playheadMs + boundedDelta);
    this.clockMs = Math.max(this.clockMs + (nextPlayhead - this.playheadMs), wallNowMs);
    this.playheadMs = nextPlayhead;
    const clockAt = (recordedMs: number) => this.clockMs - (nextPlayhead - recordedMs);

    const rec = this.recording;

    while (this.pacerIdx < rec.pacer.length && rec.pacer[this.pacerIdx].dt <= nextPlayhead) {
      this.cb.onPacerEvent?.(rec.pacer[this.pacerIdx]);
      this.pacerIdx++;
    }

    while (this.ecgIdx < rec.ecg.length && rec.ecg[this.ecgIdx].dt <= nextPlayhead) {
      const b = rec.ecg[this.ecgIdx];
      const out: PolarEcgSample[] = new Array(b.t.length);
      for (let i = 0; i < b.t.length; i++) {
        const t = clockAt(b.t[i]);
        const hwRaw = b.hwT ? b.hwT[i] : undefined;
        out[i] =
          typeof hwRaw === 'number' && Number.isFinite(hwRaw)
            ? { v: b.v[i], t, hwT: hwRaw }
            : { v: b.v[i], t };
      }
      this.cb.onEcgBatch(out);
      this.ecgIdx++;
    }

    while (this.accIdx < rec.acc.length && rec.acc[this.accIdx].dt <= nextPlayhead) {
      const b = rec.acc[this.accIdx];
      const out: PolarAccSample[] = new Array(b.t.length);
      for (let i = 0; i < b.t.length; i++) {
        const t = clockAt(b.t[i]);
        const hwRaw = b.hwT ? b.hwT[i] : undefined;
        out[i] =
          typeof hwRaw === 'number' && Number.isFinite(hwRaw)
            ? { t, x: b.x[i], y: b.y[i], z: b.z[i], hwT: hwRaw }
            : { t, x: b.x[i], y: b.y[i], z: b.z[i] };
      }
      this.cb.onAccBatch(out);
      this.accIdx++;
    }

    while (this.hrIdx < rec.hr.length && rec.hr[this.hrIdx].dt <= nextPlayhead) {
      const pkt = rec.hr[this.hrIdx];
      const hasBeats = pkt.rrMs.length > 0;
      const gapMs = hasBeats && this.lastBeatDt >= 0 ? pkt.dt - this.lastBeatDt : 0;
      this.cb.onHrEvent({
        bpm: pkt.bpm,
        rrMs: pkt.rrMs,
        timestampMs: clockAt(pkt.dt),
        rrFlagPresent: pkt.rrFlagPresent,
        afterGap: gapMs > BEAT_GAP_MS,
        gapMs
      });
      if (hasBeats) this.lastBeatDt = pkt.dt;
      this.hrIdx++;
    }

    if (nextPlayhead >= rec.durationMs) {
      this.playing = false;
      this.cb.onComplete?.();
    }

    return this.playheadMs;
  }
}

function lowerBoundByDt<T extends { dt: number }>(arr: readonly T[], targetMs: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid].dt < targetMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
