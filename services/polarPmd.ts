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

/** Thrown when attach() is superseded by detach() or the GATT link drops mid-setup. */
class PmdAbortError extends Error {
  constructor() {
    super('PMD setup aborted (sensor disconnected)');
    this.name = 'PmdAbortError';
  }
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export class PolarPmdClient {
  private cpChar: any = null;
  private dataChar: any = null;
  private batteryChar: any = null;
  private callbacks: PolarPmdCallbacks;
  private boundDataHandler: ((ev: any) => void) | null = null;
  private boundBatteryHandler: ((ev: any) => void) | null = null;
  private boundCpHandler: ((ev: any) => void) | null = null;
  private pendingCp: { type: number; resolve: (code: number | null) => void } | null = null;
  private statsTimer: number | null = null;
  /** Bumped on every attach/detach so an in-flight attach can tell it has been cancelled. */
  private generation = 0;

  private packetCounter = 0;
  private ecgSampleCounter = 0;
  private accSampleCounter = 0;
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

  private guard(gen: number, server: any) {
    if (gen !== this.generation || (server && server.connected === false)) {
      throw new PmdAbortError();
    }
  }

  /** Wait for the control-point indication answering a start/stop for `type`. */
  private waitCpResponse(type: number, timeoutMs: number): Promise<number | null> {
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        if (this.pendingCp?.type === type) this.pendingCp = null;
        resolve(null); // no indication (CP notifications unsupported): treat as unknown
      }, timeoutMs);
      this.pendingCp = {
        type,
        resolve: code => {
          clearTimeout(timer);
          resolve(code);
        }
      };
    });
  }

  /**
   * Write a start command to the PMD control point, wait for its response and
   * retry transient GATT failures ("operation already in progress", NetworkError).
   */
  private async startStream(
    gen: number,
    server: any,
    cp: any,
    cmd: Uint8Array,
    label: string
  ): Promise<{ ok: boolean; reason?: string }> {
    const type = cmd[1];
    let lastReason = 'no response';
    for (let attempt = 1; attempt <= 3; attempt++) {
      this.guard(gen, server);
      try {
        const response = this.waitCpResponse(type, 1500);
        await (cp.writeValueWithResponse ? cp.writeValueWithResponse(cmd) : cp.writeValue(cmd));
        const code = await response;
        this.guard(gen, server);
        if (code === null || code === 0 || code === PMD_ERR_ALREADY_IN_STATE) {
          return { ok: true };
        }
        lastReason = PMD_ERROR_TEXT[code] || `error code ${code}`;
        // Parameter errors will not fix themselves on retry.
        if (code !== 12) return { ok: false, reason: lastReason };
      } catch (e: any) {
        if (e instanceof PmdAbortError) throw e;
        this.guard(gen, server);
        lastReason = e?.message || String(e);
      }
      console.warn(`[PolarPMD] ${label} start attempt ${attempt} failed: ${lastReason}`);
      await sleep(250 * attempt);
    }
    return { ok: false, reason: lastReason };
  }

  public async attach(server: any, deviceName: string): Promise<PolarPmdStats> {
    const gen = ++this.generation;
    this.stats = PolarPmdClient.emptyStats();
    this.stats.deviceName = deviceName || 'Polar Sensor';

    try {
      // 1. Optional Battery Service
      try {
        const battService = await server.getPrimaryService(BLE_BATTERY_SERVICE);
        const batteryChar = await battService.getCharacteristic(BLE_BATTERY_LEVEL_CHAR);
        this.guard(gen, server);
        this.batteryChar = batteryChar;
        const val = await batteryChar.readValue();
        this.stats.batteryLevel = val.getUint8(0);
        this.boundBatteryHandler = (ev: any) => {
          const level = ev?.target?.value?.getUint8?.(0);
          if (typeof level === 'number') {
            this.stats.batteryLevel = level;
            this.emitStats();
          }
        };
        try {
          await batteryChar.startNotifications();
          batteryChar.addEventListener('characteristicvaluechanged', this.boundBatteryHandler);
        } catch {
          // Battery notifications optional on some straps
        }
      } catch (e) {
        if (e instanceof PmdAbortError) throw e;
        this.stats.batteryLevel = null;
      }

      // 2. Polar PMD Service (Raw 130 Hz ECG + 200 Hz ACC)
      let pmdService: any;
      let cp: any;
      let data: any;
      try {
        pmdService = await server.getPrimaryService(POLAR_PMD_SERVICE);
        cp = await pmdService.getCharacteristic(POLAR_PMD_CP);
        data = await pmdService.getCharacteristic(POLAR_PMD_DATA);
      } catch (e: any) {
        this.guard(gen, server);
        // Standard BLE HRM sensor (or PMD blocked): heart rate + RR still work.
        this.stats.pmdStatus = 'unavailable';
        this.stats.pmdMessage = 'Raw ECG/ACC not available on this sensor. Heart rate and RR only.';
        console.info('[PolarPMD] PMD service not found:', e?.message || e);
        return this.finishAttach(gen);
      }
      this.guard(gen, server);
      if (!cp || !data) {
        this.stats.pmdStatus = 'failed';
        this.stats.pmdMessage = 'Polar data channel missing. Heart rate and RR only.';
        return this.finishAttach(gen);
      }
      this.cpChar = cp;
      this.dataChar = data;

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
      this.boundCpHandler = (ev: any) => {
        const view: DataView | undefined = ev?.target?.value;
        if (!view || view.byteLength < 4 || view.getUint8(0) !== PMD_CP_RESPONSE) return;
        const measType = view.getUint8(2);
        const code = view.getUint8(3);
        if (this.pendingCp && this.pendingCp.type === measType) {
          const p = this.pendingCp;
          this.pendingCp = null;
          p.resolve(code);
        }
      };

      // Control-point indications first so start responses are not missed.
      try {
        cp.addEventListener('characteristicvaluechanged', this.boundCpHandler);
        await cp.startNotifications();
      } catch (e) {
        if (e instanceof PmdAbortError) throw e;
        // Proceed even if CP indications are rejected; writes are then unconfirmed.
      }
      this.guard(gen, server);

      await data.startNotifications();
      data.addEventListener('characteristicvaluechanged', this.boundDataHandler);
      this.guard(gen, server);

      // Start ECG (130 Hz), then ACC (200 Hz). Sequential: H10 handles one CP op at a time.
      const ecg = await this.startStream(gen, server, cp, CMD_START_ECG, 'ECG');
      this.stats.ecgActive = ecg.ok;
      await sleep(150);
      this.guard(gen, server);
      const acc = await this.startStream(gen, server, cp, CMD_START_ACC, 'ACC');
      this.stats.accActive = acc.ok;

      if (ecg.ok && acc.ok) {
        this.stats.pmdStatus = 'ok';
      } else if (ecg.ok || acc.ok) {
        this.stats.pmdStatus = 'partial';
        this.stats.pmdMessage = ecg.ok
          ? `Motion sensor did not start (${acc.reason}). ECG and heart rate are live.`
          : `Raw ECG did not start (${ecg.reason}). Motion and heart rate are live.`;
      } else {
        this.stats.pmdStatus = 'failed';
        this.stats.pmdMessage = `Raw ECG/ACC did not start (${ecg.reason}). Heart rate and RR only.`;
      }
      if (this.stats.pmdMessage) console.warn('[PolarPMD]', this.stats.pmdMessage);
      return this.finishAttach(gen);
    } catch (e) {
      if (e instanceof PmdAbortError) {
        // Superseded by detach() or the link dropped: report a clean, inactive state.
        const aborted = PolarPmdClient.emptyStats();
        aborted.deviceName = this.stats.deviceName;
        aborted.pmdStatus = 'failed';
        aborted.pmdMessage = 'Sensor disconnected during setup.';
        return aborted;
      }
      throw e;
    }
  }

  private finishAttach(gen: number): PolarPmdStats {
    if (gen !== this.generation) return { ...this.stats };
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
    this.generation++;
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    if (this.pendingCp) {
      const p = this.pendingCp;
      this.pendingCp = null;
      p.resolve(null);
    }
    // Snapshot and clear first so a concurrent attach never sees half-torn-down state.
    const cp = this.cpChar;
    const data = this.dataChar;
    const battery = this.batteryChar;
    const dataHandler = this.boundDataHandler;
    const cpHandler = this.boundCpHandler;
    const batteryHandler = this.boundBatteryHandler;
    const { ecgActive, accActive } = this.stats;
    this.cpChar = null;
    this.dataChar = null;
    this.batteryChar = null;
    this.boundDataHandler = null;
    this.boundCpHandler = null;
    this.boundBatteryHandler = null;
    this.stats = PolarPmdClient.emptyStats();

    const connected = cp?.service?.device?.gatt?.connected !== false;
    if (cp && connected) {
      if (ecgActive) await cp.writeValue(CMD_STOP_ECG).catch(() => {});
      if (accActive) await cp.writeValue(CMD_STOP_ACC).catch(() => {});
    }
    if (cp && cpHandler) {
      try {
        cp.removeEventListener('characteristicvaluechanged', cpHandler);
      } catch {
        // Ignore
      }
    }
    if (data && dataHandler) {
      try {
        data.removeEventListener('characteristicvaluechanged', dataHandler);
        if (connected) await data.stopNotifications().catch(() => {});
      } catch {
        // Ignore
      }
    }
    if (battery && batteryHandler) {
      try {
        battery.removeEventListener('characteristicvaluechanged', batteryHandler);
        if (connected) await battery.stopNotifications().catch(() => {});
      } catch {
        // Ignore
      }
    }
  }
}
