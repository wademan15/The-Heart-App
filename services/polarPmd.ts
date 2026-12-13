// Polar H10 Measurement Data (PMD) GATT Protocol Decoder
// Supports 130 Hz 24-bit signed little-endian raw ECG (0x00)
// and 200 Hz (or negotiated rate) 8/16/24-bit raw + delta-compressed 3-axis Accelerometer (0x02)
// with shared onboard crystal clock alignment, dynamic ±2G/±4G/±8G SCG range control,
// BLE transport latency telemetry, and standard BLE Battery Service readout.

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

// Request Stream Settings (op 0x01, type 0x00 = ECG / 0x02 = ACC).
const CMD_GET_ECG_SETTINGS = new Uint8Array([0x01, 0x00]);
const CMD_GET_ACC_SETTINGS = new Uint8Array([0x01, 0x02]);

const CMD_STOP_ECG = new Uint8Array([0x03, 0x00]);
const CMD_STOP_ACC = new Uint8Array([0x03, 0x02]);

const hex = (view: DataView | Uint8Array): string => {
  const bytes = view instanceof Uint8Array ? view : new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  return Array.from(bytes.subarray(0, 64), b => b.toString(16).padStart(2, '0')).join(' ');
};

export type PolarAccRangeG = 2 | 4 | 8;

function buildAccStartCommand(sampleRateHz: number, rangeG: PolarAccRangeG, resolutionBits = 16): Uint8Array {
  return new Uint8Array([
    0x02, 0x02,
    0x00, 0x01, sampleRateHz & 0xff, (sampleRateHz >> 8) & 0xff,
    0x01, 0x01, resolutionBits & 0xff, (resolutionBits >> 8) & 0xff,
    0x02, 0x01, rangeG & 0xff, (rangeG >> 8) & 0xff
  ]);
}

// ACC default: 200Hz (0x00C8), 16bit (0x0010), ±2G for resting SCG valve-vibration resolution
const CMD_START_ACC = buildAccStartCommand(200, 2, 16);

// Safer lower-bandwidth ACC fallback: 50Hz (0x0032), 16bit (0x0010), ±8G
const CMD_START_ACC_50HZ = buildAccStartCommand(50, 8, 16);

export interface PolarEcgSample {
  v: number; // mV
  t: number; // clock-aligned host ms epoch
  hwT?: number; // onboard H10 crystal elapsed ms (shared with ACC)
}

export interface PolarAccSample {
  t: number; // clock-aligned host ms epoch
  x: number; // G
  y: number; // G
  z: number; // G
  hwT?: number; // onboard H10 crystal elapsed ms (shared with ECG)
}

export interface PolarClockSnapshot {
  locked: boolean;
  clockOffsetMs: number;
  bleLatencyMs: number;
  bleJitterMs: number;
  lastPacketHwMs: number;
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
  /** Active accelerometer G-range (2, 4, or 8G). */
  accRangeG?: number;
  /** Count of ACC samples in the last second hitting >= 97% of active G-range. */
  accClippedSamples?: number;
  /** True once ECG & ACC are locked to the H10's shared onboard crystal timestamp. */
  hwClockLocked?: boolean;
  /** Host epoch offset such that hostMs ≈ hwMs + clockOffsetMs. */
  clockOffsetMs?: number;
  /** Estimated BLE packet queueing/transport delay above minimum transit (ms). */
  bleLatencyMs?: number;
  /** Running EWMA of BLE arrival jitter (ms). */
  bleJitterMs?: number;
  /** Most recent onboard H10 crystal timestamp (ms since stream anchor). */
  lastPacketHwMs?: number;
  /** Count of lost/dropped PMD packets detected via hardware crystal gaps in the last second. */
  pmdDroppedPackets?: number;
  /** ok: ECG+ACC streaming; partial: one of them; failed: PMD present but would not start; unavailable: no PMD service. */
  pmdStatus?: 'ok' | 'partial' | 'failed' | 'unavailable';
  /** Plain-language note when raw streams are degraded. */
  pmdMessage?: string;
}

export interface PolarPmdCallbacks {
  onEcgBatch: (samples: PolarEcgSample[]) => void;
  onAccBatch: (samples: PolarAccSample[]) => void;
  onStatsUpdate?: (stats: PolarPmdStats) => void;
}

/**
 * Read 64-bit unsigned little-endian Polar PMD hardware timestamp (bytes 1..8) in nanoseconds.
 * Uses two 32-bit reads into BigInt for universal browser support and zero precision loss.
 */
export function readPolarTimestampNs(view: DataView): bigint {
  if (view.byteLength < 9) return 0n;
  const lo = BigInt(view.getUint32(1, true));
  const hi = BigInt(view.getUint32(5, true));
  return (hi << 32n) | lo;
}

/**
 * Shared Hardware-to-Host Clock Synchronizer.
 *
 * Polar H10 stamps both ECG (0x00) and ACC (0x02) packets with the same onboard
 * nanosecond crystal clock (timestamp of the final sample in each packet).
 * Tracking the lower envelope of (hostArrivalMs - hwElapsedMs) strips BLE
 * transport jitter while preserving sub-millisecond relative alignment between
 * ECG R-peaks and ACC sternum SCG vibrations.
 */
// Shared singleton crystal-to-host offset so EcgProcessor and SeismicAnalyzer
// align identical Polar H10 hwT crystal timestamps to the exact same host ms
// regardless of module mount order or BLE packet arrival jitter.
let sharedHwOffsetMs: number | null = null;
let sharedHwLastT = -Infinity;

export function resetSharedHwTime(): void {
  sharedHwOffsetMs = null;
  sharedHwLastT = -Infinity;
}

export function alignSharedHwTime(hwT: number, hostT: number): number {
  if (!Number.isFinite(hwT) || !Number.isFinite(hostT)) return hostT;
  const candidate = hostT - hwT;
  if (sharedHwOffsetMs === null || hwT < sharedHwLastT - 5000 || Math.abs(candidate - sharedHwOffsetMs) > 2000) {
    sharedHwOffsetMs = candidate;
  } else {
    const dtSec = hwT > sharedHwLastT ? (hwT - sharedHwLastT) / 1000 : 0;
    const err = candidate - sharedHwOffsetMs;
    if (err < 0) {
      sharedHwOffsetMs = candidate;
    } else if (dtSec > 0 && err < 250) {
      sharedHwOffsetMs += Math.min(0.002 * err, dtSec * 0.02 + 0.01);
    }
  }
  if (hwT > sharedHwLastT) sharedHwLastT = hwT;
  return hwT + sharedHwOffsetMs;
}

export class PolarClockSync {
  private originHwNs: bigint | null = null;
  private lastHwNs: bigint | null = null;
  private lastHwElapsedMs = 0;
  private clockOffsetMs = 0;
  private bleLatencyMs = 0;
  private bleJitterMs = 0;
  private lastPacketHwMs = 0;
  private locked = false;

  reset(): void {
    this.originHwNs = null;
    this.lastHwNs = null;
    this.lastHwElapsedMs = 0;
    this.clockOffsetMs = 0;
    this.bleLatencyMs = 0;
    this.bleJitterMs = 0;
    this.lastPacketHwMs = 0;
    this.locked = false;
    resetSharedHwTime();
  }

  /**
   * Align a packet's hardware timestamp (ns) to the host epoch (ms).
   * Returns both the aligned host timestamp for the packet's final sample and
   * the exact onboard crystal elapsed time in ms.
   */
  align(hwNs: bigint, receiveTimeMs: number): { hostEndMs: number; hwEndMs: number } | null {
    if (hwNs <= 0n) return null;
    if (!Number.isFinite(receiveTimeMs)) {
      return this.locked
        ? { hostEndMs: this.clockOffsetMs + this.lastHwElapsedMs, hwEndMs: this.lastHwElapsedMs }
        : null;
    }

    if (this.originHwNs === null) {
      this.originHwNs = hwNs;
      this.lastHwNs = hwNs;
      this.lastHwElapsedMs = 0;
      this.clockOffsetMs = receiveTimeMs;
      this.lastPacketHwMs = 0;
      this.bleLatencyMs = 0;
      this.bleJitterMs = 0;
      this.locked = true;
      return { hostEndMs: receiveTimeMs, hwEndMs: 0 };
    }

    const hwElapsedMs = Number(hwNs - this.originHwNs) / 1e6;
    const rawOffsetMs = receiveTimeMs - hwElapsedMs;

    // Reset timeline ONLY on genuine device crystal reset (>5 s backward jump), never on
    // interleaved ECG (0x00) vs ACC (0x02) packet reordering or host tab stalls.
    const isCrystalReset =
      !Number.isFinite(hwElapsedMs) ||
      hwElapsedMs < -5000 ||
      (this.lastHwNs !== null && hwNs + 5_000_000_000n < this.lastHwNs);
    if (isCrystalReset) {
      this.originHwNs = hwNs;
      this.lastHwNs = hwNs;
      this.lastHwElapsedMs = 0;
      this.clockOffsetMs = receiveTimeMs;
      this.lastPacketHwMs = 0;
      this.bleLatencyMs = 0;
      this.bleJitterMs = 0;
      this.locked = true;
      return { hostEndMs: receiveTimeMs, hwEndMs: 0 };
    }

    // Causal lower-envelope tracking: packets can be delayed by BLE queueing, never arrive early.
    // Snap immediately downward on lower-latency packets; re-anchor on large host jump (>5s sleep/wake);
    // cap small upward drift tracking <= 60 ppm on forward packets.
    const isOutOfOrder = this.lastHwNs !== null && hwNs < this.lastHwNs;
    const err = rawOffsetMs - this.clockOffsetMs;
    if (err < 0) {
      this.clockOffsetMs = rawOffsetMs;
    } else if (!isOutOfOrder && err > 5000) {
      this.clockOffsetMs = rawOffsetMs;
    } else if (!isOutOfOrder) {
      const dtHwSec = Math.max(0, (hwElapsedMs - this.lastHwElapsedMs) / 1000);
      const maxUpStepMs = dtHwSec * 0.06 + 0.02;
      this.clockOffsetMs += Math.min(0.002 * err, maxUpStepMs);
    }

    const hostEndMs = this.clockOffsetMs + hwElapsedMs;
    const instantDelay = Math.max(0, receiveTimeMs - hostEndMs);
    const jitterDelta = Math.abs(instantDelay - this.bleLatencyMs);
    this.bleLatencyMs = this.bleLatencyMs * 0.9 + instantDelay * 0.1;
    this.bleJitterMs = this.bleJitterMs * 0.9 + jitterDelta * 0.1;
    if (this.lastHwNs === null || hwNs > this.lastHwNs) {
      this.lastHwNs = hwNs;
      this.lastHwElapsedMs = hwElapsedMs;
    }
    this.lastPacketHwMs = Math.max(this.lastPacketHwMs, hwElapsedMs);

    return { hostEndMs, hwEndMs: hwElapsedMs };
  }

  snapshot(): PolarClockSnapshot {
    return {
      locked: this.locked,
      clockOffsetMs: this.clockOffsetMs,
      bleLatencyMs: this.bleLatencyMs,
      bleJitterMs: this.bleJitterMs,
      lastPacketHwMs: this.lastPacketHwMs
    };
  }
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
 * Payload: packed 24-bit signed LE integers in microvolts (µV) at `sampleRateHz` (default 130 Hz).
 */
export function parsePolarEcgPacket(
  view: DataView,
  receiveTimeMs: number,
  sampleRateHz = 130,
  clock?: PolarClockSync,
  prevPacketHwNs?: bigint | null
): PolarEcgSample[] {
  if (view.byteLength < 13) return [];
  const frameType = view.getUint8(9);
  if (frameType !== 0x00) {
    // Polar H10 sends uncompressed 0x00 ECG; guard against unknown compressed/invalid ECG frame types.
    return [];
  }

  const safeRateHz = Number.isFinite(sampleRateHz) && sampleRateHz > 0 ? sampleRateHz : 130;
  const safeReceiveMs = Number.isFinite(receiveTimeMs) ? receiveTimeMs : Date.now();
  const payloadBytes = view.byteLength - 10;
  const sampleCount = Math.floor(payloadBytes / 3);
  if (sampleCount <= 0) return [];

  const nominalDtMs = 1000 / Math.max(1, safeRateHz);
  const hwNs = clock ? readPolarTimestampNs(view) : 0n;
  const aligned = clock ? clock.align(hwNs, safeReceiveMs) : null;
  let dtMs = nominalDtMs;
  if (clock && hwNs > 0n && prevPacketHwNs !== undefined && prevPacketHwNs !== null && hwNs > prevPacketHwNs) {
    const deltaMs = Number(hwNs - prevPacketHwNs) / 1e6;
    const nominalSpanMs = sampleCount * nominalDtMs;
    if (deltaMs >= nominalSpanMs * 0.72 && deltaMs <= nominalSpanMs * 1.32) {
      dtMs = deltaMs / sampleCount;
    }
  }
  const endHostMs = aligned ? aligned.hostEndMs : safeReceiveMs;
  const startHostMs = endHostMs - (sampleCount - 1) * dtMs;
  const startHwMs = aligned ? aligned.hwEndMs - (sampleCount - 1) * dtMs : undefined;

  const samples: PolarEcgSample[] = new Array(sampleCount);

  for (let i = 0; i < sampleCount; i++) {
    const uV = readInt24LE(view, 10 + i * 3);
    const sample: PolarEcgSample = {
      v: uV / 1000, // Convert µV -> mV
      t: startHostMs + i * dtMs
    };
    if (startHwMs !== undefined) sample.hwT = startHwMs + i * dtMs;
    samples[i] = sample;
  }
  return samples;
}

function readAccAxisValue(view: DataView, offset: number, baseType: number): number {
  if (baseType === 0x00) return view.getInt8(offset);
  if (baseType === 0x02) return readInt24LE(view, offset);
  return view.getInt16(offset, true); // 0x01 (default 16-bit LE)
}

function accBytesPerAxis(baseType: number): number {
  if (baseType === 0x00) return 1;
  if (baseType === 0x02) return 3;
  return 2;
}

/**
 * Decode Polar PMD Accelerometer Packet (Type 0x02).
 * Supports raw uncompressed frames (frameType 0x00: 8-bit, 0x01: 16-bit, 0x02: 24-bit LE per axis)
 * and delta-compressed frames (frameType bit7 set, including deltaSize === 0 zero-change runs).
 */
const MAX_PMD_ACC_SAMPLES = 512;

export function parsePolarAccPacket(
  view: DataView,
  receiveTimeMs: number,
  sampleRateHz = 200,
  clock?: PolarClockSync,
  prevPacketHwNs?: bigint | null
): PolarAccSample[] {
  if (view.byteLength < 13) return [];
  const frameType = view.getUint8(9);
  const isCompressed = (frameType & 0x80) !== 0;
  const baseType = frameType & 0x7f;
  if (baseType > 0x02) return [];
  const axisBytes = accBytesPerAxis(baseType);
  const sampleBytes = axisBytes * 3;
  if (view.byteLength < 10 + sampleBytes) return [];

  const safeRateHz = Number.isFinite(sampleRateHz) && sampleRateHz > 0 ? sampleRateHz : 200;
  const safeReceiveMs = Number.isFinite(receiveTimeMs) ? receiveTimeMs : Date.now();
  const nominalDtMs = 1000 / Math.max(1, safeRateHz);
  const rawSamples: { x: number; y: number; z: number }[] = [];

  if (isCompressed) {
    // Delta-compressed frame: reference sample (3 axes in mG)
    // followed by delta chunks: [deltaSizeBits (1B), sampleCount (1B), packed bits...]
    let refX = readAccAxisValue(view, 10, baseType);
    let refY = readAccAxisValue(view, 10 + axisBytes, baseType);
    let refZ = readAccAxisValue(view, 10 + axisBytes * 2, baseType);
    rawSamples.push({ x: refX / 1000, y: refY / 1000, z: refZ / 1000 });

    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    let offset = 10 + sampleBytes;

    while (offset + 2 <= bytes.length && rawSamples.length < MAX_PMD_ACC_SAMPLES) {
      const deltaSize = bytes[offset];
      const sampleCount = bytes[offset + 1];
      offset += 2;
      if (deltaSize > 24 || sampleCount === 0) break;

      if (deltaSize === 0) {
        // Zero-bit delta chunk: repeat current reference sampleCount times (0 payload bytes), capped to packet limit.
        const gx = refX / 1000;
        const gy = refY / 1000;
        const gz = refZ / 1000;
        const repeat = Math.min(sampleCount, MAX_PMD_ACC_SAMPLES - rawSamples.length);
        for (let i = 0; i < repeat; i++) {
          rawSamples.push({ x: gx, y: gy, z: gz });
        }
        continue;
      }

      const totalBits = deltaSize * 3 * sampleCount;
      const totalBytes = Math.ceil(totalBits / 8);
      if (offset + totalBytes > bytes.length) break;

      const chunk = bytes.subarray(offset, offset + totalBytes);
      let bitPos = 0;
      const cappedCount = Math.min(sampleCount, MAX_PMD_ACC_SAMPLES - rawSamples.length);
      for (let i = 0; i < cappedCount; i++) {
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
    // Uncompressed signed LE (in mG)
    const sampleCount = Math.min(MAX_PMD_ACC_SAMPLES, Math.floor((view.byteLength - 10) / sampleBytes));
    for (let i = 0; i < sampleCount; i++) {
      const base = 10 + i * sampleBytes;
      const x = readAccAxisValue(view, base, baseType) / 1000;
      const y = readAccAxisValue(view, base + axisBytes, baseType) / 1000;
      const z = readAccAxisValue(view, base + axisBytes * 2, baseType) / 1000;
      rawSamples.push({ x, y, z });
    }
  }

  if (rawSamples.length === 0) return [];
  const hwNs = clock ? readPolarTimestampNs(view) : 0n;
  const aligned = clock ? clock.align(hwNs, safeReceiveMs) : null;
  let dtMs = nominalDtMs;
  if (clock && hwNs > 0n && prevPacketHwNs !== undefined && prevPacketHwNs !== null && hwNs > prevPacketHwNs) {
    const deltaMs = Number(hwNs - prevPacketHwNs) / 1e6;
    const nominalSpanMs = rawSamples.length * nominalDtMs;
    if (deltaMs >= nominalSpanMs * 0.72 && deltaMs <= nominalSpanMs * 1.32) {
      dtMs = deltaMs / rawSamples.length;
    }
  }
  const endHostMs = aligned ? aligned.hostEndMs : safeReceiveMs;
  const startHostMs = endHostMs - (rawSamples.length - 1) * dtMs;
  const startHwMs = aligned ? aligned.hwEndMs - (rawSamples.length - 1) * dtMs : undefined;

  return rawSamples.map((s, idx) => {
    const out: PolarAccSample = {
      t: startHostMs + idx * dtMs,
      x: s.x,
      y: s.y,
      z: s.z
    };
    if (startHwMs !== undefined) out.hwT = startHwMs + idx * dtMs;
    return out;
  });
}

function pmdSettingFieldBytes(settingType: number): number {
  switch (settingType) {
    case 0x00: // SAMPLE_RATE
    case 0x01: // RESOLUTION
    case 0x02: // RANGE
    case 0x09: // SOURCE_MEASUREMENT_SAMPLE_RATE
      return 2;
    case 0x04: // CHANNELS
    case 0x07: // DERIVED_MEASUREMENT_METHOD
    case 0x08: // SOURCE_MEASUREMENT_TYPE
    case 0x0c: // DERIVED_MEASUREMENT_SETTINGS_GROUP_ID
      return 1;
    case 0x03: // RANGE_MILLIUNIT
    case 0x05: // FACTOR (read-only)
    case 0x0a: // SOURCE_MEASUREMENT_RANGE (read-only)
    case 0x0b: // DERIVED_MEASUREMENT_TIME_WINDOW
      return 4;
    case 0x06: // SECURITY
      return 16;
    default:
      return 2;
  }
}

/**
 * Parse TLV settings payload from a Polar PMD Get Settings (0x01) response:
 * Response format: [0xF0, 0x01, measType, errCode, moreFrames, ...TLV]
 * Respects Polar PmdSetting.kt type-dependent field widths (1B CHANNELS,
 * 2B SAMPLE_RATE/RESOLUTION/RANGE, 4B RANGE_MILLIUNIT/FACTOR, 16B SECURITY).
 */
export function buildStartCommandFromSettings(
  measType: number,
  responseBytes: Uint8Array | null,
  preferred: Record<number, number>
): { cmd: Uint8Array; chosen: Record<number, number> } | null {
  if (!responseBytes || responseBytes.length < 7) return null;
  if (responseBytes[0] === 0xf0 && responseBytes[3] !== 0) return null;
  // Byte 4 is the "more frames" flag; TLV entries start at byte 5.
  const entries: { type: number; fieldSize: number; values: number[] }[] = [];
  let offset = 5;
  while (offset + 2 <= responseBytes.length) {
    const settingType = responseBytes[offset];
    const count = responseBytes[offset + 1];
    offset += 2;
    const fieldSize = pmdSettingFieldBytes(settingType);
    if (count === 0 || offset + count * fieldSize > responseBytes.length) break;
    if (fieldSize === 16) {
      offset += count * 16;
      continue;
    }
    const values: number[] = [];
    for (let i = 0; i < count; i++) {
      let val = 0;
      for (let b = 0; b < fieldSize; b++) {
        val |= responseBytes[offset + b] << (8 * b);
      }
      if (fieldSize === 4) val = val >>> 0;
      values.push(val);
      offset += fieldSize;
    }
    entries.push({ type: settingType, fieldSize, values });
  }
  if (entries.length === 0) return null;

  const chosen: Record<number, number> = {};
  const out: number[] = [0x02, measType];
  for (const entry of entries) {
    // FACTOR (0x05) and SOURCE_MEASUREMENT_RANGE (0x0A) are response-only per Polar PMD spec.
    if (entry.type === 0x05 || entry.type === 0x0a) continue;
    const pref = preferred[entry.type];
    let picked = entry.values[entry.values.length - 1];
    if (pref !== undefined) {
      if (entry.values.includes(pref)) {
        picked = pref;
      } else {
        picked = entry.values.reduce((best, v) =>
          Math.abs(v - pref) < Math.abs(best - pref) ? v : best
        );
      }
    }
    chosen[entry.type] = picked;
    out.push(entry.type, 0x01);
    for (let b = 0; b < entry.fieldSize; b++) {
      out.push((picked >>> (8 * b)) & 0xff);
    }
  }
  if (out.length <= 2) return null;
  return { cmd: new Uint8Array(out), chosen };
}

// PMD control-point response: [0xF0, opCode, measurementType, errorCode, ...]
const PMD_CP_RESPONSE = 0xf0;
const PMD_ERR_INVALID_PARAM = 5;
const PMD_ERR_ALREADY_IN_STATE = 6;
const PMD_ERR_INVALID_SAMPLE_RATE = 8;
const PMD_ERR_INVALID_MTU = 10;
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

interface CpReply {
  code: number | null;
  bytes: Uint8Array | null;
}

interface PendingCp {
  op: number;
  type: number;
  resolve: (reply: CpReply) => void;
}

export interface PmdAttachOptions {
  /** Request the raw 130 Hz ECG stream. */
  ecg: boolean;
  /** Request the 200 Hz accelerometer stream. */
  acc: boolean;
  /** Preferred ACC G-range (2 = highest SCG sensitivity at rest, 8 = exercise/rebounding). Defaults to 2. */
  accRangeG?: PolarAccRangeG;
}

/**
 * One PolarPmdClient serves exactly one LinkSession (one BLE connection).
 * Every GATT call goes through session.op(), so nothing here can overlap
 * another GATT operation, and a dropped link surfaces as LinkLostError
 * (thrown out of attach) instead of being swallowed.
 */
export class PolarPmdClient {
  // Retain GATT server and service references strongly so Chromium's GC cannot
  // sweep parent objects and silently drop characteristicvaluechanged events.
  private serverRef: any = null;
  private pmdServiceRef: any = null;
  private cpChar: any = null;
  private dataChar: any = null;
  private batteryChar: any = null;
  private callbacks: PolarPmdCallbacks;
  private boundDataHandler: ((ev: any) => void) | null = null;
  private boundBatteryHandler: ((ev: any) => void) | null = null;
  private boundCpHandler: ((ev: any) => void) | null = null;
  private pendingCp: PendingCp | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private detached = false;
  /** Strap firmware version (Device Information service), once read. */
  public firmware: string | null = null;

  private clockSync = new PolarClockSync();
  private lastAccSettingsReply: Uint8Array | null = null;

  private ecgNominalHz = 130;
  private accNominalHz = 200;
  private measuredEcgHz = 130;
  private measuredAccHz = 200;
  private lastEcgPacketWallMs = 0;
  private lastAccPacketWallMs = 0;
  private accRangeG: PolarAccRangeG = 2;
  private packetCounter = 0;
  private ecgSampleCounter = 0;
  private accSampleCounter = 0;
  private accClippedCounter = 0;
  private ecgPacketsTotal = 0;
  private accPacketsTotal = 0;
  private prevEcgHwNs: bigint | null = null;
  private prevAccHwNs: bigint | null = null;
  private droppedPacketsCounter = 0;
  /** Every notification on the data characteristic, whatever its content. */
  private dataEvents = 0;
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
      accRangeG: 2,
      accClippedSamples: 0,
      hwClockLocked: false,
      clockOffsetMs: 0,
      bleLatencyMs: 0,
      bleJitterMs: 0,
      lastPacketHwMs: 0,
      pmdDroppedPackets: 0,
      pmdStatus: 'unavailable'
    };
  }

  constructor(callbacks: PolarPmdCallbacks) {
    this.callbacks = callbacks;
  }

  /** Expose shared H10 hardware-to-host clock state for predictive cardiac-phase gating. */
  public getClockSnapshot(): PolarClockSnapshot {
    return this.clockSync.snapshot();
  }

  /**
   * Write one control-point command and wait for the matching indication
   * `[0xF0, opCode, measType, errorCode, ...]`.
   *
   * Registers the listener BEFORE writing (so fast indications arriving during
   * the write are captured), but starts the response timeout AFTER the write
   * resolves so slow BLE writes or OS pairing prompts never prematurely expire
   * the indication window.
   */
  private async cpCommand(
    session: LinkSession,
    cp: any,
    cmd: Uint8Array,
    timeoutMs = 3000
  ): Promise<CpReply> {
    const op = cmd[0];
    const type = cmd[1];
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let entry: PendingCp | null = null;

    const promise = new Promise<CpReply>(resolve => {
      entry = {
        op,
        type,
        resolve: reply => {
          if (settled) return;
          settled = true;
          if (timer !== undefined) clearTimeout(timer);
          if (this.pendingCp === entry) this.pendingCp = null;
          resolve(reply);
        }
      };
      this.pendingCp = entry;
    });

    const cancel = () => {
      entry?.resolve({ code: null, bytes: null });
    };

    try {
      await session.op(() =>
        cp.writeValueWithResponse ? cp.writeValueWithResponse(cmd) : cp.writeValue(cmd)
      );
      if (!settled) {
        timer = setTimeout(() => {
          entry?.resolve({ code: null, bytes: null });
        }, timeoutMs);
      }
      return await Promise.race([promise, session.lost]);
    } catch (e) {
      cancel();
      throw e;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /**
   * Start one stream and confirm it by real packets. The strap keeps a stream
   * "started" across a dropped link (Polar: streams must be stopped by the
   * app), so a start can be answered "already in state" or be accepted and
   * still deliver nothing to this connection. In both cases the stream is
   * stopped and started again. Throws LinkLostError if the link drops.
   */
  private async startStream(
    session: LinkSession,
    cp: any,
    startCmd: Uint8Array,
    stopCmd: Uint8Array,
    label: string,
    packets: () => number
  ): Promise<{ ok: boolean; reason?: string; code?: number | null }> {
    let lastReason = 'no response';
    let lastCode: number | null = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      let code: number | null;
      const beforeCount = packets();
      try {
        const reply = await this.cpCommand(session, cp, startCmd);
        code = reply.code;
        lastCode = code;
      } catch (e: any) {
        if (e instanceof LinkLostError) throw e;
        lastReason = e?.message || String(e);
        console.warn(`[PolarPMD] ${label} start attempt ${attempt} failed: ${lastReason}`);
        await session.wait(400);
        continue;
      }
      const answer =
        code === null
          ? 'no answer'
          : code === 0
            ? 'accepted'
            : PMD_ERROR_TEXT[code] ||
              (code === PMD_ERR_ALREADY_IN_STATE ? 'already running' : `error code ${code}`);
      console.log(`[PolarPMD] ${label} start attempt ${attempt}: ${answer}`);

      if (code !== null && code !== 0 && code !== PMD_ERR_ALREADY_IN_STATE && code !== PMD_ERR_INVALID_STATE) {
        // Parameter errors will not fix themselves on retry with the same command.
        return { ok: false, reason: answer, code };
      }
      const newPackets = () => packets() - beforeCount;
      if (code === null || code === 0) {
        if (attempt === 1) {
          if (await this.waitForPackets(session, newPackets, 3000)) {
            console.log(`[PolarPMD] ${label} data is flowing`);
            return { ok: true, code };
          }
        } else {
          // On retry, wait 1.5s; if still silent while accepted, toggle data
          // notifications while the stream is actively running on the strap so
          // a fresh CCCD write binds the active stream to this host.
          if (await this.waitForPackets(session, newPackets, 1500)) {
            console.log(`[PolarPMD] ${label} data is flowing`);
            return { ok: true, code };
          }
          if (this.dataEvents === 0) {
            await this.resubscribeDataChannel(session, false);
            if (await this.waitForPackets(session, newPackets, 1500)) {
              console.log(`[PolarPMD] ${label} data is flowing after live CCCD refresh`);
              return { ok: true, code };
            }
          }
        }
        lastReason =
          code === null
            ? 'strap did not answer and no data arrived'
            : 'start accepted but no data arrived';
      } else {
        lastReason = answer;
      }
      if (attempt === 2) break;
      // Clear whatever state the strap is holding, then ask again.
      console.warn(`[PolarPMD] ${label}: ${lastReason}. Stopping the stream and starting it again.`);
      try {
        const stopReply = await this.cpCommand(session, cp, stopCmd, 1500);
        const stopCode = stopReply.code;
        console.log(
          `[PolarPMD] ${label} stop: ${
            stopCode === null ? 'no answer' : stopCode === 0 ? 'ok' : PMD_ERROR_TEXT[stopCode] || `code ${stopCode}`
          }`
        );
      } catch (e: any) {
        if (e instanceof LinkLostError) throw e;
      }
      if (code === 0 || code === null) {
        // Accepted but silent: re-subscribe the data characteristic (and re-fetch
        // its wrapper from the service when possible) before the retry.
        await this.resubscribeDataChannel(session, true);
      }
      await session.wait(300);
    }
    console.warn(
      `[PolarPMD] ${label} gave up: ${lastReason}. Notifications seen on the data channel so far: ${this.dataEvents}`
    );
    return { ok: false, reason: lastReason, code: lastCode };
  }

  private async resubscribeDataChannel(session: LinkSession, refetch: boolean): Promise<void> {
    const oldData = this.dataChar;
    if (!oldData || !this.boundDataHandler) return;
    try {
      await session.op(() => oldData.stopNotifications());
      await session.wait(200);
      let target = oldData;
      if (refetch && this.pmdServiceRef?.getCharacteristic) {
        try {
          const fresh: any = await session.op(() => this.pmdServiceRef.getCharacteristic(POLAR_PMD_DATA));
          if (fresh && fresh !== oldData) {
            try {
              oldData.removeEventListener('characteristicvaluechanged', this.boundDataHandler);
            } catch {
              // Ignore
            }
            fresh.addEventListener('characteristicvaluechanged', this.boundDataHandler);
            this.dataChar = fresh;
            target = fresh;
          }
        } catch (e) {
          if (e instanceof LinkLostError) throw e;
        }
      }
      await session.op(() => target.startNotifications());
      await session.wait(150);
      console.log('[PolarPMD] data channel re-subscribed');
    } catch (e: any) {
      if (e instanceof LinkLostError) throw e;
      console.warn('[PolarPMD] data channel re-subscribe failed:', e?.message || e);
    }
  }

  /**
   * Dynamically switch ACC range (e.g., ±2G for resting SCG/PEP vs. ±8G for movement/rebounding)
   * without dropping the ECG stream or BLE link.
   */
  public async reconfigureAcc(
    session: LinkSession,
    rangeG: PolarAccRangeG,
    sampleRateHz = this.accNominalHz
  ): Promise<boolean> {
    const cp = this.cpChar;
    if (this.detached || !cp) return false;
    try {
      await this.cpCommand(session, cp, CMD_STOP_ACC, 1200);
    } catch (e) {
      if (e instanceof LinkLostError) throw e;
    }
    await session.wait(150);

    let cmd = buildAccStartCommand(sampleRateHz, rangeG, 16);
    let chosenHz = sampleRateHz;
    let chosenRange: PolarAccRangeG = rangeG;
    if (this.lastAccSettingsReply) {
      const built = buildStartCommandFromSettings(0x02, this.lastAccSettingsReply, {
        0x00: sampleRateHz,
        0x01: 16,
        0x02: rangeG
      });
      if (built) {
        cmd = built.cmd;
        if (built.chosen[0x00]) chosenHz = built.chosen[0x00];
        if (built.chosen[0x02] === 2 || built.chosen[0x02] === 4 || built.chosen[0x02] === 8) {
          chosenRange = built.chosen[0x02];
        }
      }
    }

    const prevHz = this.accNominalHz;
    const prevMeasuredHz = this.measuredAccHz;
    const prevRange = this.accRangeG;
    this.accNominalHz = chosenHz;
    this.measuredAccHz = chosenHz;
    this.accRangeG = chosenRange;
    this.stats.accRangeG = chosenRange;
    this.prevAccHwNs = null;

    const res = await this.startStream(
      session,
      cp,
      cmd,
      CMD_STOP_ACC,
      `ACC-${chosenHz}Hz-${chosenRange}G`,
      () => this.accPacketsTotal
    );
    if (res.ok) {
      this.stats.accActive = true;
      this.stats.accSampleRate = Math.round(this.measuredAccHz);
      this.emitStats();
      return true;
    }
    this.accNominalHz = prevHz;
    this.measuredAccHz = prevMeasuredHz;
    this.accRangeG = prevRange;
    this.stats.accRangeG = prevRange;
    return false;
  }

  /**
   * Tell the strap to stop its raw streams. Best effort, called before a
   * deliberate disconnect: Polar documents that the H10 keeps a stream (and
   * itself) running until the app stops it.
   */
  public async stopStreams(session: LinkSession): Promise<void> {
    const cp = this.cpChar;
    if (!cp) return;
    const cmds: Uint8Array[] = [];
    if (this.stats.ecgActive || (!this.stats.ecgActive && !this.stats.accActive)) cmds.push(CMD_STOP_ECG);
    if (this.stats.accActive || (!this.stats.ecgActive && !this.stats.accActive)) cmds.push(CMD_STOP_ACC);
    for (const cmd of cmds) {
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
    options: PmdAttachOptions = { ecg: true, acc: true, accRangeG: 2 }
  ): Promise<PolarPmdStats> {
    this.clockSync.reset();
    this.prevEcgHwNs = null;
    this.prevAccHwNs = null;
    this.measuredEcgHz = 130;
    this.measuredAccHz = 200;
    this.lastEcgPacketWallMs = 0;
    this.lastAccPacketWallMs = 0;
    this.droppedPacketsCounter = 0;
    this.lastAccSettingsReply = null;
    this.stats = PolarPmdClient.emptyStats();
    this.stats.deviceName = deviceName || 'Polar Sensor';
    this.accRangeG = options.accRangeG ?? 2;
    this.stats.accRangeG = this.accRangeG;
    this.serverRef = server;

    // 1. Optional Battery Service (read once; avoid consuming an extra Android BLE notify slot)
    session.setPhase('battery');
    try {
      const battService: any = await session.op(() => server.getPrimaryService(BLE_BATTERY_SERVICE));
      const batteryChar: any = await session.op(() => battService.getCharacteristic(BLE_BATTERY_LEVEL_CHAR));
      this.batteryChar = batteryChar;
      const val: any = await session.op(() => batteryChar.readValue());
      this.stats.batteryLevel = val.getUint8(0);
    } catch (e) {
      if (e instanceof LinkLostError) throw e;
      // Battery is optional.
    }

    // 1b. Optional firmware version. Polar firmware 4.1.10+ demands a paired
    // (encrypted) link, so the version matters when raw streams are refused.
    session.setPhase('device-info');
    try {
      const dis: any = await session.op(() => server.getPrimaryService('device_information'));
      const fwChar: any = await session.op(() => dis.getCharacteristic('firmware_revision_string'));
      const fw: any = await session.op(() => fwChar.readValue());
      const text = new TextDecoder()
        .decode(new Uint8Array(fw.buffer, fw.byteOffset, fw.byteLength))
        .replace(/\0/g, '')
        .trim();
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
    let pmdService: any;
    let cp: any;
    let data: any;
    try {
      pmdService = await session.op(() => server.getPrimaryService(POLAR_PMD_SERVICE));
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
    this.pmdServiceRef = pmdService;
    this.cpChar = cp;
    this.dataChar = data;

    this.boundDataHandler = (ev: any) => {
      const view: DataView | undefined = ev?.target?.value;
      this.dataEvents++;
      if (this.detached || !view || view.byteLength < 10) return;
      const now = Date.now();
      if (this.packetCounter === 0 && this.ecgPacketsTotal + this.accPacketsTotal === 0) {
        console.log(`[PolarPMD] first data packet: ${hex(view)}`);
      }
      this.packetCounter++;

      const type = view.getUint8(0);
      const hwNs = readPolarTimestampNs(view);
      if (type === 0x00) {
        this.ecgPacketsTotal++;
        const prevHw = this.prevEcgHwNs;
        const samples = parsePolarEcgPacket(view, now, this.ecgNominalHz, this.clockSync, prevHw);
        if (samples.length > 0) {
          this.lastEcgPacketWallMs = now;
          if (prevHw !== null && hwNs > prevHw) {
            const deltaMs = Number(hwNs - prevHw) / 1e6;
            const nominalSpanMs = (samples.length * 1000) / Math.max(1, this.ecgNominalHz);
            if (deltaMs >= nominalSpanMs * 0.72 && deltaMs <= nominalSpanMs * 1.32) {
              const instHz = (samples.length * 1000) / deltaMs;
              this.measuredEcgHz = this.measuredEcgHz * 0.85 + instHz * 0.15;
            }
            const expectedNs = (BigInt(samples.length) * 1_000_000_000n) / BigInt(Math.max(1, this.ecgNominalHz));
            if (hwNs - prevHw > (expectedNs * 165n) / 100n) {
              this.droppedPacketsCounter++;
            }
          }
          if (hwNs > 0n) this.prevEcgHwNs = hwNs;
          this.ecgSampleCounter += samples.length;
          this.callbacks.onEcgBatch(samples);
        }
      } else if (type === 0x02) {
        this.accPacketsTotal++;
        const prevHw = this.prevAccHwNs;
        const samples = parsePolarAccPacket(view, now, this.accNominalHz, this.clockSync, prevHw);
        if (samples.length > 0) {
          this.lastAccPacketWallMs = now;
          if (prevHw !== null && hwNs > prevHw) {
            const deltaMs = Number(hwNs - prevHw) / 1e6;
            const nominalSpanMs = (samples.length * 1000) / Math.max(1, this.accNominalHz);
            if (deltaMs >= nominalSpanMs * 0.72 && deltaMs <= nominalSpanMs * 1.32) {
              const instHz = (samples.length * 1000) / deltaMs;
              this.measuredAccHz = this.measuredAccHz * 0.85 + instHz * 0.15;
            }
            const expectedNs = (BigInt(samples.length) * 1_000_000_000n) / BigInt(Math.max(1, this.accNominalHz));
            if (hwNs - prevHw > (expectedNs * 165n) / 100n) {
              this.droppedPacketsCounter++;
            }
          }
          if (hwNs > 0n) this.prevAccHwNs = hwNs;
          this.accSampleCounter += samples.length;
          const clipLimit = this.accRangeG * 0.97;
          for (let i = 0; i < samples.length; i++) {
            const s = samples[i];
            if (Math.abs(s.x) >= clipLimit || Math.abs(s.y) >= clipLimit || Math.abs(s.z) >= clipLimit) {
              this.accClippedCounter++;
            }
          }
          this.callbacks.onAccBatch(samples);
        }
      }
    };
    this.boundCpHandler = (ev: any) => {
      const view: DataView | undefined = ev?.target?.value;
      if (!view || view.byteLength < 4 || view.getUint8(0) !== PMD_CP_RESPONSE) return;
      console.log(`[PolarPMD] control point says: ${hex(view)}`);
      const opCode = view.getUint8(1);
      const measType = view.getUint8(2);
      const code = view.getUint8(3);
      if (this.pendingCp && this.pendingCp.op === opCode && this.pendingCp.type === measType) {
        const p = this.pendingCp;
        this.pendingCp = null;
        const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
        p.resolve({ code, bytes });
      }
    };

    session.setPhase('pmd-notify');
    // Match Polar BLE SDK sequence with explicit cooldowns between CCCD writes
    // for Android's strict single-threaded BluetoothGatt queue:
    //   1) Enable PMD Control Point (fb005c81) indications
    //   2) Read PMD feature bitmask from Control Point
    //   3) Enable PMD Data (fb005c82) notifications
    try {
      cp.addEventListener('characteristicvaluechanged', this.boundCpHandler);
      await session.op(() => cp.startNotifications());
    } catch (e) {
      if (e instanceof LinkLostError) throw e;
      // Proceed even if CP indications are rejected; the stream check decides.
    }
    await session.wait(150);

    // Inspect PMD feature bitmask (when formatted per Polar spec: byte 0 = 0x0F).
    let ecgSupported = true;
    let accSupported = true;
    session.setPhase('pmd-ecg-settings');
    try {
      const features: DataView = await session.op(() => cp.readValue());
      console.log(`[PolarPMD] features: ${hex(features)}`);
      if (features && features.byteLength >= 2 && features.getUint8(0) === 0x0f) {
        const mask = features.getUint8(1);
        ecgSupported = (mask & 0x01) !== 0;
        accSupported = (mask & 0x04) !== 0;
      }
    } catch (e) {
      if (e instanceof LinkLostError) throw e;
    }
    await session.wait(100);

    session.setPhase('pmd-notify');
    try {
      data.addEventListener('characteristicvaluechanged', this.boundDataHandler);
      await session.op(() => data.startNotifications());
      if (typeof server?.maxWriteWithoutResponseSize === 'number') {
        console.log(`[PolarPMD] link maxWriteWithoutResponseSize=${server.maxWriteWithoutResponseSize}`);
      }
    } catch (e: any) {
      if (e instanceof LinkLostError) throw e;
      this.stats.pmdStatus = 'failed';
      this.stats.pmdMessage = `Raw ECG/ACC channel would not open (${e?.message || e}). Heart rate and RR only.`;
      console.warn('[PolarPMD]', this.stats.pmdMessage);
      return this.finishAttach(session);
    }
    await session.wait(150);

    // Start ECG (130 Hz), then ACC (200 Hz at requested G-range, with 50 Hz fallback). One CP op at a time.
    let ecg: { ok: boolean; reason?: string; code?: number | null } = {
      ok: false,
      reason: options.ecg ? 'not supported by sensor' : 'switched off'
    };
    let acc: { ok: boolean; reason?: string; code?: number | null } = {
      ok: false,
      reason: options.acc ? 'not supported by sensor' : 'switched off'
    };

    if (options.ecg && ecgSupported) {
      session.setPhase('pmd-ecg-settings');
      let ecgCmd = CMD_START_ECG;
      try {
        const reply = await this.cpCommand(session, cp, CMD_GET_ECG_SETTINGS, 2000);
        const code = reply.code;
        console.log(
          `[PolarPMD] ECG settings query: ${
            code === null ? 'no answer' : code === 0 ? 'ok' : PMD_ERROR_TEXT[code] || `error code ${code}`
          }`
        );
        if (code === 0 && reply.bytes) {
          const built = buildStartCommandFromSettings(0x00, reply.bytes, { 0x00: 130, 0x01: 14 });
          if (built) {
            ecgCmd = built.cmd;
            if (built.chosen[0x00]) this.ecgNominalHz = built.chosen[0x00];
          }
        }
      } catch (e: any) {
        if (e instanceof LinkLostError) throw e;
        console.warn('[PolarPMD] ECG settings query failed:', e?.message || e);
      }
      session.setPhase('pmd-ecg-start');
      ecg = await this.startStream(session, cp, ecgCmd, CMD_STOP_ECG, 'ECG', () => this.ecgPacketsTotal);
    }

    if (options.acc && accSupported) {
      session.setPhase('pmd-acc-start');
      await session.wait(150);
      const preferredRange = this.accRangeG;
      let accCmd = preferredRange === 2 ? CMD_START_ACC : buildAccStartCommand(200, preferredRange, 16);
      try {
        const reply = await this.cpCommand(session, cp, CMD_GET_ACC_SETTINGS, 2000);
        if (reply.code === 0 && reply.bytes) {
          this.lastAccSettingsReply = reply.bytes;
          const built = buildStartCommandFromSettings(0x02, reply.bytes, {
            0x00: 200,
            0x01: 16,
            0x02: preferredRange
          });
          if (built) {
            accCmd = built.cmd;
            if (built.chosen[0x00]) this.accNominalHz = built.chosen[0x00];
            if (built.chosen[0x02] === 2 || built.chosen[0x02] === 4 || built.chosen[0x02] === 8) {
              this.accRangeG = built.chosen[0x02];
              this.stats.accRangeG = this.accRangeG;
            }
          }
        }
      } catch (e: any) {
        if (e instanceof LinkLostError) throw e;
      }
      acc = await this.startStream(session, cp, accCmd, CMD_STOP_ACC, 'ACC', () => this.accPacketsTotal);
      // If 200 Hz ACC failed due to sample rate, MTU, or parameter mismatch, fall back to 50 Hz.
      if (
        !acc.ok &&
        accCmd !== CMD_START_ACC_50HZ &&
        (acc.code === PMD_ERR_INVALID_SAMPLE_RATE ||
          acc.code === PMD_ERR_INVALID_MTU ||
          acc.code === PMD_ERR_INVALID_PARAM)
      ) {
        console.warn(`[PolarPMD] ACC rejected (${acc.reason}); retrying at 50 Hz`);
        this.accNominalHz = 50;
        this.accRangeG = 8;
        this.stats.accRangeG = 8;
        acc = await this.startStream(
          session,
          cp,
          CMD_START_ACC_50HZ,
          CMD_STOP_ACC,
          'ACC-50Hz',
          () => this.accPacketsTotal
        );
      }
    }

    this.stats.ecgActive = ecg.ok;
    this.stats.accActive = acc.ok;
    this.measuredEcgHz = this.ecgNominalHz;
    this.measuredAccHz = this.accNominalHz;
    this.stats.ecgSampleRate = ecg.ok ? this.ecgNominalHz : 0;
    this.stats.accSampleRate = acc.ok ? this.accNominalHz : 0;

    if (ecg.ok && acc.ok) {
      this.stats.pmdStatus = 'ok';
    } else if (ecg.ok || acc.ok) {
      this.stats.pmdStatus = 'partial';
      this.stats.pmdMessage = ecg.ok
        ? options.acc && accSupported
          ? `Motion sensor did not start (${acc.reason}). ECG and heart rate are live.`
          : undefined
        : options.ecg && ecgSupported
          ? `Raw ECG did not start (${ecg.reason}). Motion and heart rate are live.`
          : undefined;
    } else {
      this.stats.pmdStatus = 'failed';
      if (this.dataEvents === 0 && (ecg.code === 0 || acc.code === 0)) {
        this.stats.pmdMessage =
          'Heart rate and RR are live, but the H10 sent no raw ECG/ACC packets after accepting the start command. ' +
          'Close Polar Flow, Polar Beat, or any other device connected to the strap (only one connection can stream raw ECG) ' +
          'and reconnect, or remove the H10 battery for 10 seconds to reset a stuck stream.';
      } else {
        this.stats.pmdMessage = `Raw ECG/ACC did not start (${ecg.reason}). Heart rate and RR only.`;
      }
    }
    if (this.stats.pmdMessage) console.warn('[PolarPMD]', this.stats.pmdMessage);
    return this.finishAttach(session);
  }

  /** True once at least one packet of a stream has arrived (waits up to `maxMs`). */
  private async waitForPackets(session: LinkSession, count: () => number, maxMs = 3000): Promise<boolean> {
    const steps = Math.max(1, Math.ceil(maxMs / 100));
    for (let i = 0; i < steps; i++) {
      if (count() > 0) return true;
      await session.wait(100);
    }
    return count() > 0;
  }

  private finishAttach(session: LinkSession): PolarPmdStats {
    session.check();
    if (this.detached) return { ...this.stats };
    // Start 1 Hz throughput & clock-alignment telemetry reporter
    if (this.statsTimer !== null) clearInterval(this.statsTimer);
    this.statsTimer = setInterval(() => {
      const clk = this.clockSync.snapshot();
      const nowMs = Date.now();
      const ecgFlowing =
        this.ecgSampleCounter > 0 || (this.lastEcgPacketWallMs > 0 && nowMs - this.lastEcgPacketWallMs <= 1600);
      const accFlowing =
        this.accSampleCounter > 0 || (this.lastAccPacketWallMs > 0 && nowMs - this.lastAccPacketWallMs <= 1600);
      this.stats.packetsPerSec = this.packetCounter;
      this.stats.ecgSampleRate = ecgFlowing ? Math.round(this.measuredEcgHz) : 0;
      this.stats.accSampleRate = accFlowing ? Math.round(this.measuredAccHz) : 0;
      this.stats.accRangeG = this.accRangeG;
      this.stats.accClippedSamples = this.accClippedCounter;
      this.stats.hwClockLocked = clk.locked;
      this.stats.clockOffsetMs = clk.clockOffsetMs;
      this.stats.bleLatencyMs = clk.bleLatencyMs;
      this.stats.bleJitterMs = clk.bleJitterMs;
      this.stats.lastPacketHwMs = clk.lastPacketHwMs;
      this.stats.pmdDroppedPackets = this.droppedPacketsCounter;
      this.packetCounter = 0;
      this.ecgSampleCounter = 0;
      this.accSampleCounter = 0;
      this.accClippedCounter = 0;
      this.droppedPacketsCounter = 0;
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
    if (this.pendingCp) {
      const p = this.pendingCp;
      this.pendingCp = null;
      p.resolve({ code: null, bytes: null });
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
    this.clockSync.reset();
    this.prevEcgHwNs = null;
    this.prevAccHwNs = null;
    this.lastEcgPacketWallMs = 0;
    this.lastAccPacketWallMs = 0;
    this.droppedPacketsCounter = 0;
    this.lastAccSettingsReply = null;
    this.serverRef = null;
    this.pmdServiceRef = null;
    this.cpChar = null;
    this.dataChar = null;
    this.batteryChar = null;
    this.boundDataHandler = null;
    this.boundCpHandler = null;
    this.boundBatteryHandler = null;
  }
}
