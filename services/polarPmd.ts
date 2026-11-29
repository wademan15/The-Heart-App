// Polar H10 Measurement Data (PMD) GATT Protocol Decoder
// Supports 130 Hz 24-bit signed little-endian raw ECG (0x00)
// and 200 Hz 16-bit raw + delta-compressed 3-axis Accelerometer (0x02)
// plus standard BLE Battery Service readout.

export const POLAR_PMD_SERVICE = 'fb005c80-02e7-f387-1cad-8acd2d8df0c8';
export const POLAR_PMD_CP = 'fb005c81-02e7-f387-1cad-8acd2d8df0c8';
export const POLAR_PMD_DATA = 'fb005c82-02e7-f387-1cad-8acd2d8df0c8';
export const BLE_BATTERY_SERVICE = 'battery_service';
export const BLE_BATTERY_LEVEL_CHAR = 'battery_level';

import { LinkLostError } from './gattLink.ts';
import type { LinkSession } from './gattLink.ts';

// Start Measurement Commands (Polar BLE SDK PMD Spec)
// ECG: type=0x00, sampleRate=130Hz (0x0082), resolution=14bit (0x000E)
const CMD_START_ECG = new Uint8Array([
  0x02, 0x00,
  0x00, 0x01, 0x82, 0x00,
  0x01, 0x01, 0x0e, 0x00
]);

// ACC: type=0x02, sampleRate=200Hz (0x00C8), resolution=16bit (0x0010), range=8G (0x0008)
// Request Stream Settings for ECG (op 0x01, type 0x00). Polar's own SDK asks
// for settings before every start; it is also the first write to the control
// point, so a link drop here vs. at the start command tells the two apart.
const CMD_GET_ECG_SETTINGS = new Uint8Array([0x01, 0x00]);

const CMD_STOP_ECG = new Uint8Array([0x03, 0x00]);
const CMD_STOP_ACC = new Uint8Array([0x03, 0x02]);

const hex = (view: DataView | Uint8Array): string => {
  const bytes = view instanceof Uint8Array ? view : new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  return Array.from(bytes.subarray(0, 24), b => b.toString(16).padStart(2, '0')).join(' ');
};

const CMD_START_ACC = new Uint8Array([
  0x02, 0x02,
  0x00, 0x01, 0xc8, 0x00,
  0x01, 0x01, 0x10, 0x00,
  0x02, 0x01, 0x08, 0x00
]);

export interface PolarEcgSample {
  v: number; // mV
  t: number; // ms epoch
}

export interface PolarAccSample {
  t: number; // ms epoch
  x: number; // G
  y: number; // G
  z: number; // G
}

export interface PolarPmdStats {
  ecgActive: boolean;
  accActive: boolean;
  batteryLevel: number | null;
  ecgSampleRate: number;
  accSampleRate: number;
  packetsPerSec: number;
  deviceName: string;
  /** Strap firmware version, when the strap reports it. */
  firmware?: string;
  /** ok: ECG+ACC streaming; partial: one of them; failed: PMD present but would not start; unavailable: no PMD service. */
  /** starting: the strap accepted a stream and its first data has not arrived yet. */
  pmdStatus?: 'ok' | 'partial' | 'starting' | 'failed' | 'unavailable';
  /** Plain-language note when raw streams are degraded. */
  pmdMessage?: string;
}

export interface PolarPmdCallbacks {
  onEcgBatch: (samples: PolarEcgSample[]) => void;
  onAccBatch: (samples: PolarAccSample[]) => void;
  onStatsUpdate?: (stats: PolarPmdStats) => void;
}

/**
 * Decode 24-bit signed little-endian integer from DataView.
 */
function readInt24LE(view: DataView, offset: number): number {
  const b0 = view.getUint8(offset);
  const b1 = view.getUint8(offset + 1);
  const b2 = view.getUint8(offset + 2);
  let val = b0 | (b1 << 8) | (b2 << 16);
  if (val & 0x800000) val |= ~0xffffff;
  return val;
}

/**
 * Extract signed bit-packed delta value from a Uint8Array bitstream (LSB first).
 */
function readSignedBits(bytes: Uint8Array, bitOffset: number, bitWidth: number): number {
  let result = 0;
  for (let i = 0; i < bitWidth; i++) {
    const byteIdx = (bitOffset + i) >> 3;
    const bitIdx = (bitOffset + i) & 7;
    if (byteIdx < bytes.length && ((bytes[byteIdx] >> bitIdx) & 1)) {
      result |= 1 << i;
    }
  }
  const signBit = 1 << (bitWidth - 1);
  if (bitWidth > 0 && (result & signBit)) {
    result |= ~(signBit - 1);
  }
  return result;
}

/**
 * Decode Polar PMD ECG Packet (Type 0x00).
 * Header: 1 byte type + 8 bytes timestamp (ns) + 1 byte frameType = 10 bytes.
 * Payload: packed 24-bit signed LE integers in microvolts (µV) at 130 Hz.
 */
export function parsePolarEcgPacket(view: DataView, receiveTimeMs: number): PolarEcgSample[] {
  if (view.byteLength < 13) return [];
  const payloadBytes = view.byteLength - 10;
  const sampleCount = Math.floor(payloadBytes / 3);
  if (sampleCount <= 0) return [];

  const dtMs = 1000 / 130;
  const startTimeMs = receiveTimeMs - (sampleCount - 1) * dtMs;
  const samples: PolarEcgSample[] = new Array(sampleCount);

  for (let i = 0; i < sampleCount; i++) {
    const uV = readInt24LE(view, 10 + i * 3);
    samples[i] = {
      v: uV / 1000, // Convert µV -> mV
      t: startTimeMs + i * dtMs
    };
  }
  return samples;
}

/**
 * Decode Polar PMD Accelerometer Packet (Type 0x02).
 * Supports both raw uncompressed frames (frameType 0x01: 16-bit LE per axis)
 * and delta-compressed frames (frameType 0x80 / bit7 set).
 */
export function parsePolarAccPacket(view: DataView, receiveTimeMs: number): PolarAccSample[] {
  if (view.byteLength < 16) return [];
  const frameType = view.getUint8(9);
  const dtMs = 1000 / 200;
  const rawSamples: { x: number; y: number; z: number }[] = [];

  if ((frameType & 0x80) !== 0) {
    // Delta-compressed frame: 6-byte reference (Int16LE x, y, z in mG)
    // followed by delta chunks: [deltaSizeBits (1B), sampleCount (1B), packed bits...]
    let refX = view.getInt16(10, true);
    let refY = view.getInt16(12, true);
    let refZ = view.getInt16(14, true);
    rawSamples.push({ x: refX / 1000, y: refY / 1000, z: refZ / 1000 });

    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    let offset = 16;

    while (offset + 2 <= bytes.length) {
      const deltaSize = bytes[offset];
      const sampleCount = bytes[offset + 1];
      offset += 2;
      if (deltaSize === 0 || deltaSize > 24 || sampleCount === 0) break;

      const totalBits = deltaSize * 3 * sampleCount;
      const totalBytes = Math.ceil(totalBits / 8);
      if (offset + totalBytes > bytes.length) break;

      const chunk = bytes.subarray(offset, offset + totalBytes);
      let bitPos = 0;
      for (let i = 0; i < sampleCount; i++) {
        const dx = readSignedBits(chunk, bitPos, deltaSize);
        bitPos += deltaSize;
        const dy = readSignedBits(chunk, bitPos, deltaSize);
        bitPos += deltaSize;
        const dz = readSignedBits(chunk, bitPos, deltaSize);
        bitPos += deltaSize;
        refX += dx;
        refY += dy;
        refZ += dz;
        rawSamples.push({ x: refX / 1000, y: refY / 1000, z: refZ / 1000 });
      }
      offset += totalBytes;
    }
  } else {
    // Uncompressed 16-bit signed LE (6 bytes per sample, in mG)
    const sampleCount = Math.floor((view.byteLength - 10) / 6);
    for (let i = 0; i < sampleCount; i++) {
      const base = 10 + i * 6;
      const x = view.getInt16(base, true) / 1000;
      const y = view.getInt16(base + 2, true) / 1000;
      const z = view.getInt16(base + 4, true) / 1000;
      rawSamples.push({ x, y, z });
    }
  }

  if (rawSamples.length === 0) return [];
  const startTimeMs = receiveTimeMs - (rawSamples.length - 1) * dtMs;
  return rawSamples.map((s, idx) => ({
    t: startTimeMs + idx * dtMs,
    x: s.x,
    y: s.y,
    z: s.z
  }));
}

// PMD control-point response: [0xF0, opCode, measurementType, errorCode, ...]
const PMD_CP_RESPONSE = 0xf0;
const PMD_ERR_ALREADY_IN_STATE = 6;
const PMD_ERR_INVALID_STATE = 12;
const PMD_ERROR_TEXT: Record<number, string> = {
  1: 'invalid op code',
  2: 'invalid measurement type',
  3: 'not supported',
  4: 'invalid length',
  5: 'invalid parameter',
  7: 'invalid resolution',
  8: 'invalid sample rate',
  9: 'invalid range',
  10: 'invalid MTU',
  11: 'invalid number of channels',
  12: 'invalid state',
  13: 'device is charging'
};

type StreamState = 'off' | 'refused' | 'waiting' | 'live';

/** How long an accepted stream may stay silent before the user is told. Data is still accepted after this. */
export const PMD_SLOW_NOTICE_MS = 30000;

export interface PmdAttachOptions {
  /** Request the raw 130 Hz ECG stream. */
  ecg: boolean;
  /** Request the 200 Hz accelerometer stream. */
  acc: boolean;
}

/**
 * One PolarPmdClient serves exactly one LinkSession (one BLE connection).
 * Every GATT call goes through session.op(), so nothing here can overlap
 * another GATT operation, and a dropped link surfaces as LinkLostError
 * (thrown out of attach) instead of being swallowed.
 */
export class PolarPmdClient {
  private cpChar: any = null;
  private dataChar: any = null;
  private batteryChar: any = null;
  private callbacks: PolarPmdCallbacks;
  private boundDataHandler: ((ev: any) => void) | null = null;
  private boundBatteryHandler: ((ev: any) => void) | null = null;
  private boundCpHandler: ((ev: any) => void) | null = null;
  private pendingCp: { type: number; resolve: (code: number | null) => void } | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private detached = false;
  /** Strap firmware version (Device Information service), once read. */
  public firmware: string | null = null;

  private packetCounter = 0;
  private ecgSampleCounter = 0;
  private accSampleCounter = 0;
  private ecgPacketsTotal = 0;
  private accPacketsTotal = 0;
  /** Per-stream progress: accepted streams stay 'waiting' until their first packet arrives. */
  private ecgState: StreamState = 'off';
  private accState: StreamState = 'off';
  private ecgReason = 'switched off';
  private accReason = 'switched off';
  private accRequested = false;
  /** Set when accepted streams are still silent well after the start. */
  private slow = false;
  private slowTimer: ReturnType<typeof setTimeout> | null = null;
  private stats: PolarPmdStats = PolarPmdClient.emptyStats();

  private static emptyStats(): PolarPmdStats {
    return {
      ecgActive: false,
      accActive: false,
      batteryLevel: null,
      ecgSampleRate: 0,
      accSampleRate: 0,
      packetsPerSec: 0,
      deviceName: '',
      pmdStatus: 'unavailable'
    };
  }

  constructor(callbacks: PolarPmdCallbacks) {
    this.callbacks = callbacks;
  }

  /** Wait for the control-point indication answering a start for `type`. */
  private waitCpResponse(type: number, timeoutMs: number): { promise: Promise<number | null>; cancel: () => void } {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let entry: { type: number; resolve: (code: number | null) => void } | null = null;
    const promise = new Promise<number | null>(resolve => {
      entry = {
        type,
        resolve: code => {
          if (timer !== undefined) clearTimeout(timer);
          resolve(code);
        }
      };
      this.pendingCp = entry;
      timer = setTimeout(() => {
        if (this.pendingCp === entry) this.pendingCp = null;
        resolve(null); // no indication: the stream check below decides
      }, timeoutMs);
    });
    const cancel = () => {
      if (this.pendingCp === entry) this.pendingCp = null;
      entry?.resolve(null);
    };
    return { promise, cancel };
  }

  /** Write one control-point command and return the strap's error code (null if it never answered). */
  private async cpCommand(session: LinkSession, cp: any, cmd: Uint8Array, timeoutMs = 2000): Promise<number | null> {
    const response = this.waitCpResponse(cmd[1], timeoutMs);
    try {
      await session.op(() => (cp.writeValueWithResponse ? cp.writeValueWithResponse(cmd) : cp.writeValue(cmd)));
      return await Promise.race([response.promise, session.lost]);
    } catch (e) {
      response.cancel();
      throw e;
    }
  }

  /**
   * Ask the strap to start one stream. An accepted start is final: the stream
   * is never stopped or restarted because data is slow to appear (on Windows
   * the first notification can take 15+ seconds). The only restart is for a
   * strap that says the stream is already running from an earlier link.
   * Throws LinkLostError if the link drops.
   */
  private async startStream(
    session: LinkSession,
    cp: any,
    startCmd: Uint8Array,
    stopCmd: Uint8Array,
    label: string
  ): Promise<{ accepted: boolean; reason: string }> {
    let reason = 'no response';
    for (let attempt = 1; attempt <= 2; attempt++) {
      let code: number | null;
      try {
        code = await this.cpCommand(session, cp, startCmd);
      } catch (e: any) {
        if (e instanceof LinkLostError) throw e;
        reason = e?.message || String(e);
        console.warn(`[PolarPMD] ${label} start attempt ${attempt} failed: ${reason}`);
        await session.wait(400);
        continue;
      }
      reason = code === null ? 'no answer' : code === 0 ? 'accepted' : PMD_ERROR_TEXT[code] || (code === PMD_ERR_ALREADY_IN_STATE ? 'already running' : `error code ${code}`);
      console.log(`[PolarPMD] ${label} start attempt ${attempt}: ${reason}`);
      // No answer still counts: the write itself succeeded, and data decides.
      if (code === null || code === 0) return { accepted: true, reason };
      if (code !== PMD_ERR_ALREADY_IN_STATE && code !== PMD_ERR_INVALID_STATE) return { accepted: false, reason };
      if (attempt === 2) break;
      // Left running by an earlier link: stop it once, then start it for this one.
      try {
        await this.cpCommand(session, cp, stopCmd, 1500);
      } catch (e: any) {
        if (e instanceof LinkLostError) throw e;
      }
      await session.wait(500);
    }
    return { accepted: false, reason };
  }

  /** Derive the public status from the per-stream states. */
  private refreshStatus() {
    const { ecgState, accState } = this;
    this.stats.ecgActive = ecgState === 'live';
    this.stats.accActive = accState === 'live';
    // A requested stream that has not been asked for yet is still on its way.
    const waiting = ecgState === 'waiting' || accState === 'waiting' || (this.accRequested && accState === 'off');
    const ecgDone = ecgState === 'live';
    const accDone = accState === 'live' || !this.accRequested;
    let message: string | undefined;
    if (ecgState === 'refused' && accState !== 'live' && accState !== 'waiting') {
      this.stats.pmdStatus = 'failed';
      message = `Raw ECG/ACC did not start (${this.ecgReason}). Heart rate and RR only.`;
    } else if (ecgDone && accDone) {
      this.stats.pmdStatus = this.accRequested || accState === 'live' ? 'ok' : 'partial';
    } else if (waiting) {
      this.stats.pmdStatus = ecgState === 'live' || accState === 'live' ? 'partial' : 'starting';
      if (this.slow) {
        message =
          'The strap accepted raw ECG but has not sent any yet. Heart rate and RR are live, and raw data switches on by itself when it arrives.';
      }
    } else if (ecgState === 'live') {
      this.stats.pmdStatus = 'partial';
      message = `Motion sensor did not start (${this.accReason}). ECG and heart rate are live.`;
    } else if (accState === 'live') {
      this.stats.pmdStatus = 'partial';
      message = `Raw ECG did not start (${this.ecgReason}). Motion and heart rate are live.`;
    } else {
      this.stats.pmdStatus = 'failed';
      message = `Raw ECG/ACC did not start (${this.ecgReason}). Heart rate and RR only.`;
    }
    this.stats.pmdMessage = message;
  }

  /**
   * Tell the strap to stop its raw streams. Best effort, called before a
   * deliberate disconnect: Polar documents that the H10 keeps a stream (and
   * itself) running until the app stops it.
   */
  public async stopStreams(session: LinkSession): Promise<void> {
    const cp = this.cpChar;
    if (!cp) return;
    for (const cmd of [CMD_STOP_ECG, CMD_STOP_ACC]) {
      try {
        await this.cpCommand(session, cp, cmd, 600);
      } catch {
        return; // link gone or busy: nothing more to do
      }
    }
  }

  /**
   * Discover battery + PMD and start the requested streams.
   * Returns stats describing what is live. Throws LinkLostError if the BLE
   * link drops (session.phase says where); never throws for a strap that
   * simply refuses or lacks PMD.
   */
  public async attach(
    server: any,
    deviceName: string,
    session: LinkSession,
    options: PmdAttachOptions = { ecg: true, acc: true }
  ): Promise<PolarPmdStats> {
    this.stats = PolarPmdClient.emptyStats();
    this.stats.deviceName = deviceName || 'Polar Sensor';

    // 1. Optional Battery Service
    session.setPhase('battery');
    try {
      const battService: any = await session.op(() => server.getPrimaryService(BLE_BATTERY_SERVICE));
      const batteryChar: any = await session.op(() => battService.getCharacteristic(BLE_BATTERY_LEVEL_CHAR));
      this.batteryChar = batteryChar;
      const val: any = await session.op(() => batteryChar.readValue());
      this.stats.batteryLevel = val.getUint8(0);
      this.boundBatteryHandler = (ev: any) => {
        const level = ev?.target?.value?.getUint8?.(0);
        if (typeof level === 'number') {
          this.stats.batteryLevel = level;
          this.emitStats();
        }
      };
      batteryChar.addEventListener('characteristicvaluechanged', this.boundBatteryHandler);
      await session.op(() => batteryChar.startNotifications());
    } catch (e) {
      if (e instanceof LinkLostError) throw e;
      // Battery is optional (and its notifications are optional on some straps).
    }

    // 1b. Optional firmware version. Polar firmware 4.1.10+ demands a paired
    // (encrypted) link, so the version matters when raw streams are refused.
    try {
      const dis: any = await session.op(() => server.getPrimaryService('device_information'));
      const fwChar: any = await session.op(() => dis.getCharacteristic('firmware_revision_string'));
      const fw: any = await session.op(() => fwChar.readValue());
      const text = new TextDecoder().decode(new Uint8Array(fw.buffer, fw.byteOffset, fw.byteLength)).replace(/\0/g, '').trim();
      if (text) {
        this.firmware = text;
        this.stats.firmware = text;
        console.log(`[PolarPMD] Strap firmware ${text}`);
      }
    } catch (e) {
      if (e instanceof LinkLostError) throw e;
      // Not exposed on this strap or blocked by the browser.
    }

    if (!options.ecg && !options.acc) {
      this.stats.pmdStatus = 'failed';
      return this.finishAttach(session);
    }

    // 2. Polar PMD Service (Raw 130 Hz ECG + 200 Hz ACC)
    session.setPhase('pmd-discover');
    let cp: any;
    let data: any;
    try {
      const pmdService: any = await session.op(() => server.getPrimaryService(POLAR_PMD_SERVICE));
      cp = await session.op(() => pmdService.getCharacteristic(POLAR_PMD_CP));
      data = await session.op(() => pmdService.getCharacteristic(POLAR_PMD_DATA));
    } catch (e: any) {
      if (e instanceof LinkLostError) throw e;
      // Standard BLE HRM sensor (or PMD blocked): heart rate + RR still work.
      this.stats.pmdStatus = 'unavailable';
      this.stats.pmdMessage = 'Raw ECG/ACC not available on this sensor. Heart rate and RR only.';
      console.info('[PolarPMD] PMD service not found:', e?.message || e);
      return this.finishAttach(session);
    }
    this.cpChar = cp;
    this.dataChar = data;

    this.boundDataHandler = (ev: any) => {
      const view: DataView | undefined = ev?.target?.value;
      if (this.detached || !view || view.byteLength < 10) return;
      const now = Date.now();
      if (this.packetCounter === 0 && this.ecgPacketsTotal + this.accPacketsTotal === 0) {
        console.log(`[PolarPMD] first data packet: ${hex(view)}`);
      }
      this.packetCounter++;

      const type = view.getUint8(0);
      if (type === 0x00) {
        if (this.ecgPacketsTotal++ === 0) this.streamWentLive('ECG');
        const samples = parsePolarEcgPacket(view, now);
        if (samples.length > 0) {
          this.ecgSampleCounter += samples.length;
          this.callbacks.onEcgBatch(samples);
        }
      } else if (type === 0x02) {
        if (this.accPacketsTotal++ === 0) this.streamWentLive('ACC');
        const samples = parsePolarAccPacket(view, now);
        if (samples.length > 0) {
          this.accSampleCounter += samples.length;
          this.callbacks.onAccBatch(samples);
        }
      }
    };
    this.boundCpHandler = (ev: any) => {
      const view: DataView | undefined = ev?.target?.value;
      if (!view || view.byteLength < 4 || view.getUint8(0) !== PMD_CP_RESPONSE) return;
      console.log(`[PolarPMD] control point says: ${hex(view)}`);
      const measType = view.getUint8(2);
      const code = view.getUint8(3);
      if (this.pendingCp && this.pendingCp.type === measType) {
        const p = this.pendingCp;
        this.pendingCp = null;
        p.resolve(code);
      }
    };

    session.setPhase('pmd-notify');
    // Data notifications first, then control-point indications: the order the
    // app used before the connection rewrite.
    try {
      data.addEventListener('characteristicvaluechanged', this.boundDataHandler);
      await session.op(() => data.startNotifications());
    } catch (e: any) {
      if (e instanceof LinkLostError) throw e;
      this.stats.pmdStatus = 'failed';
      this.stats.pmdMessage = `Raw ECG/ACC channel would not open (${e?.message || e}). Heart rate and RR only.`;
      console.warn('[PolarPMD]', this.stats.pmdMessage);
      return this.finishAttach(session);
    }
    try {
      cp.addEventListener('characteristicvaluechanged', this.boundCpHandler);
      await session.op(() => cp.startNotifications());
    } catch (e) {
      if (e instanceof LinkLostError) throw e;
      // Proceed even if CP indications are rejected; the stream check decides.
    }

    // Start ECG (130 Hz), then ACC (200 Hz). One control-point op at a time.
    this.accRequested = options.acc;
    if (options.ecg) {
      session.setPhase('pmd-ecg-settings');
      try {
        const features: any = await session.op(() => cp.readValue());
        console.log(`[PolarPMD] features: ${hex(features)}`);
      } catch (e) {
        if (e instanceof LinkLostError) throw e;
      }
      try {
        const code = await this.cpCommand(session, cp, CMD_GET_ECG_SETTINGS, 1500);
        console.log(`[PolarPMD] ECG settings query: ${code === null ? 'no answer' : code === 0 ? 'ok' : PMD_ERROR_TEXT[code] || `error code ${code}`}`);
      } catch (e: any) {
        if (e instanceof LinkLostError) throw e;
        console.warn('[PolarPMD] ECG settings query failed:', e?.message || e);
      }
      session.setPhase('pmd-ecg-start');
      const ecg = await this.startStream(session, cp, CMD_START_ECG, CMD_STOP_ECG, 'ECG');
      this.ecgReason = ecg.reason;
      // A packet may already have arrived while the answer was being handled.
      if (this.ecgState !== 'live') this.ecgState = ecg.accepted ? 'waiting' : 'refused';
    }
    if (options.acc) {
      session.setPhase('pmd-acc-start');
      await session.wait(150);
      const acc = await this.startStream(session, cp, CMD_START_ACC, CMD_STOP_ACC, 'ACC');
      this.accReason = acc.reason;
      if (this.accState !== 'live') this.accState = acc.accepted ? 'waiting' : 'refused';
    }
    this.refreshStatus();
    if (this.stats.pmdMessage) console.warn('[PolarPMD]', this.stats.pmdMessage);
    if (this.ecgState === 'waiting' || this.accState === 'waiting') {
      console.log('[PolarPMD] waiting for the first raw data packets (this can take a while on Windows)');
      this.slowTimer = setTimeout(() => {
        this.slowTimer = null;
        if (this.detached || (this.ecgState !== 'waiting' && this.accState !== 'waiting')) return;
        this.slow = true;
        this.refreshStatus();
        console.warn('[PolarPMD]', this.stats.pmdMessage);
        this.emitStats();
      }, PMD_SLOW_NOTICE_MS);
    }
    return this.finishAttach(session);
  }

  /** First packet of a stream arrived, however late: switch that stream on. */
  private streamWentLive(label: 'ECG' | 'ACC') {
    if (label === 'ECG') this.ecgState = 'live';
    else this.accState = 'live';
    console.log(`[PolarPMD] ${label} data is flowing`);
    if (this.slowTimer !== null && this.ecgState !== 'waiting' && this.accState !== 'waiting') {
      clearTimeout(this.slowTimer);
      this.slowTimer = null;
    }
    this.refreshStatus();
    this.emitStats();
  }

  private finishAttach(session: LinkSession): PolarPmdStats {
    session.check();
    if (this.detached) return { ...this.stats };
    // Start 1 Hz throughput telemetry reporter
    if (this.statsTimer !== null) clearInterval(this.statsTimer);
    this.statsTimer = setInterval(() => {
      this.stats.packetsPerSec = this.packetCounter;
      this.stats.ecgSampleRate = this.ecgSampleCounter;
      this.stats.accSampleRate = this.accSampleCounter;
      this.packetCounter = 0;
      this.ecgSampleCounter = 0;
      this.accSampleCounter = 0;
      this.emitStats();
    }, 1000);

    this.emitStats();
    return { ...this.stats };
  }

  private emitStats() {
    if (this.detached) return;
    this.callbacks.onStatsUpdate?.({ ...this.stats });
  }

  /**
   * Local cleanup only: no GATT traffic. The owner always closes the BLE link
   * when it lets go of a client, and the strap stops its streams on disconnect,
   * so there is nothing to write (and nothing that could collide with the next
   * connection's setup).
   */
  public detach(): void {
    this.detached = true;
    if (this.statsTimer !== null) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    if (this.slowTimer !== null) {
      clearTimeout(this.slowTimer);
      this.slowTimer = null;
    }
    if (this.pendingCp) {
      const p = this.pendingCp;
      this.pendingCp = null;
      p.resolve(null);
    }
    const pairs: [any, ((ev: any) => void) | null][] = [
      [this.cpChar, this.boundCpHandler],
      [this.dataChar, this.boundDataHandler],
      [this.batteryChar, this.boundBatteryHandler]
    ];
    for (const [char, handler] of pairs) {
      if (!char || !handler) continue;
      try {
        char.removeEventListener('characteristicvaluechanged', handler);
      } catch {
        // Ignore: the characteristic may already be invalid
      }
    }
    this.cpChar = null;
    this.dataChar = null;
    this.batteryChar = null;
    this.boundDataHandler = null;
    this.boundCpHandler = null;
    this.boundBatteryHandler = null;
  }
}
