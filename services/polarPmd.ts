// Polar H10 Measurement Data (PMD) GATT Protocol Decoder
// Supports 130 Hz 24-bit signed little-endian raw ECG (0x00)
// and 200 Hz 16-bit raw + delta-compressed 3-axis Accelerometer (0x02)
// plus standard BLE Battery Service readout.

export const POLAR_PMD_SERVICE = 'fb005c80-02e7-f387-1cad-8acd2d8df0c8';
export const POLAR_PMD_CP = 'fb005c81-02e7-f387-1cad-8acd2d8df0c8';
export const POLAR_PMD_DATA = 'fb005c82-02e7-f387-1cad-8acd2d8df0c8';
export const BLE_BATTERY_SERVICE = 'battery_service';
export const BLE_BATTERY_LEVEL_CHAR = 'battery_level';

// Start Measurement Commands (Polar BLE SDK PMD Spec)
// ECG: type=0x00, sampleRate=130Hz (0x0082), resolution=14bit (0x000E)
const CMD_START_ECG = new Uint8Array([
  0x02, 0x00,
  0x00, 0x01, 0x82, 0x00,
  0x01, 0x01, 0x0e, 0x00
]);

// ACC: type=0x02, sampleRate=200Hz (0x00C8), resolution=16bit (0x0010), range=8G (0x0008)
const CMD_START_ACC = new Uint8Array([
  0x02, 0x02,
  0x00, 0x01, 0xc8, 0x00,
  0x01, 0x01, 0x10, 0x00,
  0x02, 0x01, 0x08, 0x00
]);

const CMD_STOP_ECG = new Uint8Array([0x03, 0x00]);
const CMD_STOP_ACC = new Uint8Array([0x03, 0x02]);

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

export class PolarPmdClient {
  private cpChar: any = null;
  private dataChar: any = null;
  private batteryChar: any = null;
  private callbacks: PolarPmdCallbacks;
  private boundDataHandler: ((ev: any) => void) | null = null;
  private boundBatteryHandler: ((ev: any) => void) | null = null;
  private statsTimer: number | null = null;

  private packetCounter = 0;
  private ecgSampleCounter = 0;
  private accSampleCounter = 0;
  private stats: PolarPmdStats = {
    ecgActive: false,
    accActive: false,
    batteryLevel: null,
    ecgSampleRate: 0,
    accSampleRate: 0,
    packetsPerSec: 0,
    deviceName: ''
  };

  constructor(callbacks: PolarPmdCallbacks) {
    this.callbacks = callbacks;
  }

  public async attach(server: any, deviceName: string): Promise<PolarPmdStats> {
    this.stats.deviceName = deviceName || 'Polar Sensor';

    // 1. Optional Battery Service
    try {
      const battService = await server.getPrimaryService(BLE_BATTERY_SERVICE);
      this.batteryChar = await battService.getCharacteristic(BLE_BATTERY_LEVEL_CHAR);
      const val = await this.batteryChar.readValue();
      this.stats.batteryLevel = val.getUint8(0);
      this.boundBatteryHandler = (ev: any) => {
        const level = ev?.target?.value?.getUint8?.(0);
        if (typeof level === 'number') {
          this.stats.batteryLevel = level;
          this.emitStats();
        }
      };
      try {
        await this.batteryChar.startNotifications();
        this.batteryChar.addEventListener('characteristicvaluechanged', this.boundBatteryHandler);
      } catch {
        // Battery notifications optional on some straps
      }
    } catch {
      this.stats.batteryLevel = null;
    }

    // 2. Polar PMD Service (Raw 130 Hz ECG + 200 Hz ACC)
    try {
      const pmdService = await server.getPrimaryService(POLAR_PMD_SERVICE);
      this.cpChar = await pmdService.getCharacteristic(POLAR_PMD_CP);
      this.dataChar = await pmdService.getCharacteristic(POLAR_PMD_DATA);

      this.boundDataHandler = (ev: any) => {
        const view: DataView | undefined = ev?.target?.value;
        if (!view || view.byteLength < 10) return;
        const now = Date.now();
        this.packetCounter++;

        const type = view.getUint8(0);
        if (type === 0x00) {
          const samples = parsePolarEcgPacket(view, now);
          if (samples.length > 0) {
            this.ecgSampleCounter += samples.length;
            this.callbacks.onEcgBatch(samples);
          }
        } else if (type === 0x02) {
          const samples = parsePolarAccPacket(view, now);
          if (samples.length > 0) {
            this.accSampleCounter += samples.length;
            this.callbacks.onAccBatch(samples);
          }
        }
      };

      await this.dataChar.startNotifications();
      this.dataChar.addEventListener('characteristicvaluechanged', this.boundDataHandler);

      // Start Control Point indications if supported
      try {
        await this.cpChar.startNotifications();
      } catch {
        // Proceed even if CP indications are rejected
      }

      // Start ECG Stream (130 Hz)
      try {
        await this.cpChar.writeValue(CMD_START_ECG);
        this.stats.ecgActive = true;
      } catch (e) {
        console.warn('[PolarPMD] ECG stream rejected:', e);
      }

      // Brief delay between GATT writes for Polar H10 firmware stability
      await new Promise(r => setTimeout(r, 120));

      // Start ACC Stream (200 Hz)
      try {
        await this.cpChar.writeValue(CMD_START_ACC);
        this.stats.accActive = true;
      } catch (e) {
        console.warn('[PolarPMD] ACC stream rejected:', e);
      }
    } catch {
      // Standard BLE HRM sensor without Polar PMD service
      this.stats.ecgActive = false;
      this.stats.accActive = false;
    }

    // Start 1 Hz throughput telemetry reporter
    if (this.statsTimer !== null) window.clearInterval(this.statsTimer);
    this.statsTimer = window.setInterval(() => {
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
    this.callbacks.onStatsUpdate?.({ ...this.stats });
  }

  public async detach(): Promise<void> {
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    try {
      if (this.cpChar && this.stats.ecgActive) {
        await this.cpChar.writeValue(CMD_STOP_ECG).catch(() => {});
      }
      if (this.cpChar && this.stats.accActive) {
        await this.cpChar.writeValue(CMD_STOP_ACC).catch(() => {});
      }
    } catch {
      // Ignore write errors during disconnect
    }

    if (this.dataChar && this.boundDataHandler) {
      try {
        this.dataChar.removeEventListener('characteristicvaluechanged', this.boundDataHandler);
        await this.dataChar.stopNotifications().catch(() => {});
      } catch {
        // Ignore
      }
    }
    if (this.batteryChar && this.boundBatteryHandler) {
      try {
        this.batteryChar.removeEventListener('characteristicvaluechanged', this.boundBatteryHandler);
        await this.batteryChar.stopNotifications().catch(() => {});
      } catch {
        // Ignore
      }
    }

    this.cpChar = null;
    this.dataChar = null;
    this.batteryChar = null;
    this.boundDataHandler = null;
    this.boundBatteryHandler = null;
    this.stats = {
      ecgActive: false,
      accActive: false,
      batteryLevel: null,
      ecgSampleRate: 0,
      accSampleRate: 0,
      packetsPerSec: 0,
      deviceName: ''
    };
  }
}
