/**
 * Replays a real Polar H10 recording through the app's own strap path:
 * CSV -> Polar PMD / Heart Rate Service packets -> HeartLink + PolarPmdClient
 * -> the shipped bio.worker (bundled as is), under a virtual clock.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { HeartLink } from '../../services/heartLink.ts';
import { sanitizeHeartRate } from '../../services/dataSanitizer.ts';
import {
  POLAR_PMD_CP,
  POLAR_PMD_DATA,
  POLAR_PMD_SERVICE,
  type PolarEcgSample,
  type PolarPmdStats
} from '../../services/polarPmd.ts';

export interface H10Recording {
  /** Epoch nanoseconds of every ECG sample. */
  tNs: bigint[];
  uV: Int32Array;
  /** RR intervals the strap itself reported, with the time each was reported. */
  strapRr: { tMs: number; rrMs: number }[];
}

/** An H10 ECG notification carries 73 samples: 10 header bytes + 73 x 3. */
export const SAMPLES_PER_PACKET = 73;
/** Polar straps count time from 2000-01-01, not from 1970. */
const POLAR_EPOCH_NS = 946_684_800_000_000_000n;

export function loadH10Recording(name: string): H10Recording {
  const path = fileURLToPath(new URL(`../fixtures/polar-h10/${name}.csv.gz`, import.meta.url));
  const rows = gunzipSync(readFileSync(path)).toString('utf8').trim().split('\n').slice(1);
  const tNs: bigint[] = [];
  const uV = new Int32Array(rows.length);
  const strapRr: H10Recording['strapRr'] = [];
  rows.forEach((row, i) => {
    const [t, ecg, , rr] = row.split(',');
    tNs.push(BigInt(t));
    uV[i] = Math.round(Number(ecg) * 1000);
    if (rr) strapRr.push({ tMs: Number(BigInt(t) / 1000n) / 1000, rrMs: Number(rr) });
  });
  return { tNs, uV, strapRr };
}

export function encodeEcgPacket(rec: H10Recording, start: number, count: number): DataView {
  const view = new DataView(new ArrayBuffer(10 + count * 3));
  view.setUint8(0, 0x00);
  view.setBigUint64(1, rec.tNs[start + count - 1] - POLAR_EPOCH_NS, true);
  view.setUint8(9, 0x00);
  for (let i = 0; i < count; i++) {
    const v = rec.uV[start + i];
    view.setUint8(10 + i * 3, v & 0xff);
    view.setUint8(11 + i * 3, (v >> 8) & 0xff);
    view.setUint8(12 + i * 3, (v >> 16) & 0xff);
  }
  return view;
}

/** Heart Rate Measurement (0x2A37): UINT8 bpm + RR in 1/1024 s ticks. */
export function encodeHrPacket(bpm: number, rrMs: number[]): DataView {
  const view = new DataView(new ArrayBuffer(2 + rrMs.length * 2));
  view.setUint8(0, rrMs.length ? 0x10 : 0x00);
  view.setUint8(1, Math.round(bpm));
  rrMs.forEach((rr, i) => view.setUint16(2 + i * 2, Math.round(rr * 1.024), true));
  return view;
}

function characteristic(onWrite?: (bytes: Uint8Array, self: any) => void) {
  const listeners = new Set<(ev: any) => void>();
  const char: any = {
    addEventListener: (_: string, fn: any) => listeners.add(fn),
    removeEventListener: (_: string, fn: any) => listeners.delete(fn),
    startNotifications: async () => char,
    stopNotifications: async () => char,
    readValue: async () => new DataView(new Uint8Array([0x0f, 0x01]).buffer),
    writeValueWithResponse: async (bytes: Uint8Array) => onWrite?.(bytes, char),
    notify: (value: DataView) => [...listeners].forEach(fn => fn({ target: { value } }))
  };
  return char;
}

/** The shipped worker, bundled the way Vite does and run in this process. */
function startWorker(onMessage: (msg: any) => void) {
  const entry = fileURLToPath(new URL('../../services/bio.worker.ts', import.meta.url));
  const out = buildSync({ entryPoints: [entry], bundle: true, write: false, format: 'iife', logLevel: 'silent' });
  const scope: any = { postMessage: onMessage };
  new Function('self', out.outputFiles[0].text)(scope);
  return (type: string, payload?: unknown) =>
    scope.onmessage({ data: { type, payload: structuredClone(payload), epoch: 1 } });
}

export interface ReplayResult {
  /** ECG samples as PolarPmdClient delivered them. */
  ecg: PolarEcgSample[];
  /** Heartbeat times the worker reported to the screen. */
  rPeaks: number[];
  /** Worker output after every heart-rate packet that carried RR. */
  outputs: { rr: number[]; result: any }[];
  stats: PolarPmdStats | null;
  /** Anything the app logged as an error. */
  errors: string[];
}

export async function replayThroughApp(
  rec: H10Recording,
  opts: { everyNthBeat?: number } = {}
): Promise<ReplayResult> {
  const everyNth = opts.everyNthBeat ?? 1;
  const realNow = Date.now;
  const realLog = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  const errors: string[] = [];
  console.log = console.info = console.warn = () => {};
  console.error = (...a: unknown[]) => errors.push(a.map(String).join(' '));

  // The first packet can only arrive after its last sample was taken.
  let now = Number(rec.tNs[SAMPLES_PER_PACKET - 1] / 1_000_000n) + 40;
  let rrBuffer: number[] = [];
  const res: ReplayResult = { ecg: [], rPeaks: [], outputs: [], stats: null, errors };
  const send = startWorker(msg => {
    if (msg.type === 'R_PEAK_DETECTED') res.rPeaks.push(msg.payload.time);
    if (msg.type === 'RESULTS_READY') res.outputs.push({ rr: rrBuffer, result: msg.payload });
  });

  // The same raw ECG window App.tsx keeps.
  let rawEcg: number[] = [];
  let beats = 0;
  const hr = characteristic();
  const data = characteristic();
  let nextPacket = 0;
  const sendEcgPacket = () => {
    const count = Math.min(SAMPLES_PER_PACKET, rec.uV.length - nextPacket);
    data.notify(encodeEcgPacket(rec, nextPacket, count));
    nextPacket += count;
  };
  const cp = characteristic((bytes, self) => {
    const reply = (...b: number[]) => self.notify(new DataView(new Uint8Array(b).buffer));
    if (bytes[0] === 0x01) {
      // Settings the H10 advertises for ECG: 130 Hz, 14 bit.
      setTimeout(() => reply(0xf0, 0x01, 0x00, 0x00, 0x00, 0x00, 0x01, 0x82, 0x00, 0x01, 0x01, 0x0e, 0x00), 0);
    } else if (bytes[0] === 0x02) {
      setTimeout(() => {
        reply(0xf0, 0x02, bytes[1], 0x00, 0x00);
        if (nextPacket === 0) sendEcgPacket();
      }, 0);
    } else {
      setTimeout(() => reply(0xf0, bytes[0], bytes[1], 0x00), 0);
    }
  });
  const services: Record<string, Record<string, any>> = {
    heart_rate: { heart_rate_measurement: hr },
    [POLAR_PMD_SERVICE]: { [POLAR_PMD_CP]: cp, [POLAR_PMD_DATA]: data }
  };
  const device: any = {
    name: 'Polar H10 REPLAY',
    addEventListener: () => {},
    gatt: {
      connected: false,
      connect: async () => {
        device.gatt.connected = true;
        return {
          getPrimaryService: async (id: string) => {
            if (!services[id]) throw Object.assign(new Error('no service'), { name: 'NotFoundError' });
            return { getCharacteristic: async (c: string) => services[id][c] };
          }
        };
      },
      disconnect: () => {
        device.gatt.connected = false;
      }
    }
  };

  const onHeartRate = (event: any) => {
    const clean = sanitizeHeartRate(event.target.value, now);
    if (!clean || clean.rrIntervals.length === 0) return;
    rrBuffer = [...rrBuffer, ...clean.rrIntervals].slice(-1500);
    if (beats++ % everyNth !== 0) return;
    const live = Boolean(res.stats?.ecgActive);
    send('PROCESS_BEAT', {
      rrBuffer,
      bpm: clean.bpm,
      userAge: 35,
      tuningSystem: 'WELL_TEMPERED',
      rawEcgBuffer: rawEcg.slice(-1300),
      voiceMetrics: {},
      accSnapshot: [],
      poweredModules: {},
      telemetryMeta: {
        source: live ? 'POLAR_H10_PMD' : 'BLE_HRM',
        deviceName: device.name,
        ecgSampleRate: live ? res.stats!.ecgSampleRate || 130 : 0,
        accSampleRate: 0
      }
    });
  };

  const link = new HeartLink(
    {
      onHeartRate,
      onEcgBatch: samples => {
        for (const s of samples) {
          res.ecg.push(s);
          rawEcg.push(s.v);
        }
        if (rawEcg.length > 1400) rawEcg = rawEcg.slice(-1300);
        send('PROCESS_ECG', samples);
      },
      onAccBatch: () => {},
      onPmdStats: stats => {
        if (stats) res.stats = stats;
      },
      onStatus: () => {}
    },
    { settleMs: 1, disconnectSettleMs: 0 }
  );

  try {
    Date.now = () => now;
    // The strap reports heart rate before the raw stream starts, so the app must cope with that order.
    let nextRr = 0;
    const strapRr = rec.strapRr;
    const connecting = link.connect(device);
    await new Promise(r => setTimeout(r, 5));
    const first = strapRr[nextRr++];
    hr.notify(encodeHrPacket(60000 / first.rrMs, [first.rrMs]));
    await connecting;

    let lastRr = first.rrMs;
    let nextHrAt = now + 1000;
    while (nextPacket < rec.uV.length) {
      const endIdx = Math.min(nextPacket + SAMPLES_PER_PACKET, rec.uV.length) - 1;
      // 35-95 ms of repeatable Bluetooth delay.
      const arrival = Number(rec.tNs[endIdx] / 1000n) / 1000 + 35 + ((nextPacket / SAMPLES_PER_PACKET) * 37) % 60;
      while (nextHrAt <= arrival) {
        now = nextHrAt;
        const rrs: number[] = [];
        while (nextRr < strapRr.length && strapRr[nextRr].tMs <= now) rrs.push(strapRr[nextRr++].rrMs);
        if (rrs.length) lastRr = rrs[rrs.length - 1];
        hr.notify(encodeHrPacket(60000 / lastRr, rrs));
        nextHrAt += 1000;
      }
      now = arrival;
      sendEcgPacket();
    }
  } finally {
    link.disconnect();
    Date.now = realNow;
    Object.assign(console, realLog);
  }
  return res;
}
