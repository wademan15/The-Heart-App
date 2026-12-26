import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PolarClockSync,
  readPolarTimestampNs,
  parsePolarEcgPacket,
  parsePolarAccPacket
} from '../services/polarPmd.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';

function writeUint64LE(view: DataView, offset: number, value: bigint) {
  view.setUint32(offset, Number(value & 0xffffffffn), true);
  view.setUint32(offset + 4, Number((value >> 32n) & 0xffffffffn), true);
}

function writeInt24LE(view: DataView, offset: number, val: number) {
  view.setUint8(offset, val & 0xff);
  view.setUint8(offset + 1, (val >> 8) & 0xff);
  view.setUint8(offset + 2, (val >> 16) & 0xff);
}

test('PolarClockSync aligns ECG and ACC packets to shared 64-bit H10 crystal despite BLE jitter', () => {
  const clock = new PolarClockSync();
  const baseHwNs = 5_000_000_000_000n; // > 2^32 to exercise hi 32-bit word

  // ECG packet: 10 samples at 130 Hz, hw timestamp = baseHwNs, host arrival = 10000 ms
  const ecgBuf = new Uint8Array(10 + 10 * 3);
  const ecgView = new DataView(ecgBuf.buffer);
  ecgView.setUint8(0, 0x00);
  writeUint64LE(ecgView, 1, baseHwNs);
  ecgView.setUint8(9, 0x00);
  for (let i = 0; i < 10; i++) writeInt24LE(ecgView, 10 + i * 3, 1000);

  assert.equal(readPolarTimestampNs(ecgView), baseHwNs);
  const ecgSamples = parsePolarEcgPacket(ecgView, 10_000, 130, clock);
  assert.equal(ecgSamples.length, 10);
  assert.equal(ecgSamples[9].hwT, 0);
  assert.equal(ecgSamples[9].t, 10_000);

  // ACC packet: 10 samples at 200 Hz, hw timestamp = baseHwNs + 100 ms,
  // but arrives 75 ms late due to BLE jitter (host = 10175 ms).
  const accBuf = new Uint8Array(10 + 10 * 6);
  const accView = new DataView(accBuf.buffer);
  accView.setUint8(0, 0x02);
  writeUint64LE(accView, 1, baseHwNs + 100_000_000n);
  accView.setUint8(9, 0x01); // uncompressed 16-bit
  for (let i = 0; i < 10; i++) {
    accView.setInt16(10 + i * 6, 100, true);
    accView.setInt16(10 + i * 6 + 2, -200, true);
    accView.setInt16(10 + i * 6 + 4, 1000, true);
  }

  const accSamples = parsePolarAccPacket(accView, 10_175, 200, clock);
  assert.equal(accSamples.length, 10);
  // Hardware relative alignment is exact (100 ms), host timestamp strips almost all of the 75 ms jitter.
  assert.ok(Math.abs((accSamples[9].hwT ?? -1) - 100) < 1e-6);
  assert.ok(Math.abs(accSamples[9].t - 10_100) < 1.0, `expected aligned t near 10100, got ${accSamples[9].t}`);
  assert.equal(clock.snapshot().locked, true);
  assert.ok(clock.snapshot().bleLatencyMs > 0);
});

test('parsePolarAccPacket decodes deltaSize === 0 zero-change runs and 8/16/24-bit frame types', () => {
  // Compressed 16-bit frame (0x81):
  // ref = (100, -50, 980) mG, followed by:
  //   chunk 1: deltaSize=0, sampleCount=3 (repeats ref 3 times, 0 payload bytes)
  //   chunk 2: deltaSize=4, sampleCount=1, dx=+2, dy=-1, dz=+3 (12 bits -> 2 bytes)
  // Bit layout LSB first: dx=0010 (2), dy=1111 (-1), dz=0011 (3)
  // byte 0 = 0b1111_0010 = 0xF2, byte 1 = 0b0000_0011 = 0x03
  const comp = new Uint8Array(10 + 6 + 2 + 2 + 2);
  const compView = new DataView(comp.buffer);
  compView.setUint8(0, 0x02);
  compView.setUint8(9, 0x81);
  compView.setInt16(10, 100, true);
  compView.setInt16(12, -50, true);
  compView.setInt16(14, 980, true);
  // Zero-delta chunk
  comp[16] = 0;
  comp[17] = 3;
  // 4-bit delta chunk
  comp[18] = 4;
  comp[19] = 1;
  comp[20] = 0xf2;
  comp[21] = 0x03;

  const decoded = parsePolarAccPacket(compView, 5000, 200);
  assert.equal(decoded.length, 5);
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(decoded[i].x - 0.1) < 1e-6);
    assert.ok(Math.abs(decoded[i].y - -0.05) < 1e-6);
    assert.ok(Math.abs(decoded[i].z - 0.98) < 1e-6);
  }
  assert.ok(Math.abs(decoded[4].x - 0.102) < 1e-6);
  assert.ok(Math.abs(decoded[4].y - -0.051) < 1e-6);
  assert.ok(Math.abs(decoded[4].z - 0.983) < 1e-6);

  // Uncompressed 8-bit (0x00)
  const raw8 = new Uint8Array(10 + 3);
  const v8 = new DataView(raw8.buffer);
  v8.setUint8(0, 0x02);
  v8.setUint8(9, 0x00);
  v8.setInt8(10, 50);
  v8.setInt8(11, -25);
  v8.setInt8(12, 100);
  const d8 = parsePolarAccPacket(v8, 5000, 200);
  assert.equal(d8.length, 1);
  assert.ok(Math.abs(d8[0].x - 0.05) < 1e-6);
  assert.ok(Math.abs(d8[0].y - -0.025) < 1e-6);
  assert.ok(Math.abs(d8[0].z - 0.1) < 1e-6);

  // Uncompressed 24-bit (0x02)
  const raw24 = new Uint8Array(10 + 9);
  const v24 = new DataView(raw24.buffer);
  v24.setUint8(0, 0x02);
  v24.setUint8(9, 0x02);
  writeInt24LE(v24, 10, 1234);
  writeInt24LE(v24, 13, -567);
  writeInt24LE(v24, 16, 1000);
  const d24 = parsePolarAccPacket(v24, 5000, 200);
  assert.equal(d24.length, 1);
  assert.ok(Math.abs(d24[0].x - 1.234) < 1e-6);
  assert.ok(Math.abs(d24[0].y - -0.567) < 1e-6);
  assert.ok(Math.abs(d24[0].z - 1.0) < 1e-6);
});

function synthEcgSample(tSec: number, rrSec: number, respHz: number): number {
  const phase = (tSec % rrSec);
  const mod = 1 + 0.25 * Math.sin(2 * Math.PI * respHz * tSec);
  // Synthetic P-QRS-T complex centered with R at 0.30 s into each beat
  const rDt = phase - 0.30;
  const qDt = phase - 0.275;
  const sDt = phase - 0.32;
  const pDt = phase - 0.15;
  const tDt = phase - 0.56;
  const r = 1.4 * mod * Math.exp(-0.5 * (rDt / 0.011) ** 2);
  const q = -0.25 * mod * Math.exp(-0.5 * (qDt / 0.008) ** 2);
  const s = -0.35 * mod * Math.exp(-0.5 * (sDt / 0.009) ** 2);
  const p = 0.15 * Math.exp(-0.5 * (pDt / 0.028) ** 2);
  const tw = 0.32 * Math.exp(-0.5 * (tDt / 0.055) ** 2);
  return p + q + r + s + tw;
}

test('EcgProcessor computes group-delay trueT, preserves strip across 560ms BLE gap, and extracts EDR & phase prediction', () => {
  const fs = 130;
  const dt = 1000 / fs;
  const proc = new EcgProcessor(fs);
  const rrSec = 0.85; // ~70.6 BPM
  const respHz = 0.2; // 12 breaths/min

  const buf: { i: number; v: number }[] = [];
  const totalSec = 24;
  const totalSamples = Math.floor(totalSec * fs);

  for (let k = 0; k < totalSamples; k++) {
    const tMs = 1_000_000 + k * dt;
    // Drop one 560 ms H10 packet around t = 12.0 s..12.56 s
    const elapsedSec = (k * dt) / 1000;
    if (elapsedSec > 12.0 && elapsedSec < 12.56) continue;
    buf.push({ i: tMs, v: synthEcgSample(elapsedSec, rrSec, respHz) });
  }

  proc.ingest(buf);
  const analysis = proc.analyze();

  // History should NOT have been wiped by the 560 ms dropout
  assert.ok(proc.t.length > totalSamples * 0.9, `expected preserved strip, got ${proc.t.length}`);
  assert.ok(proc.peaks.length >= 18, `expected >= 18 beats, got ${proc.peaks.length}`);

  // Group delay compensation should place trueT ~4..9 ms before filtered t at 130 Hz
  assert.ok(analysis.filterGroupDelayMs && analysis.filterGroupDelayMs > 3 && analysis.filterGroupDelayMs < 12);
  const samplePeak = proc.peaks[proc.peaks.length - 1];
  assert.ok(samplePeak.trueT !== undefined);
  assert.ok(samplePeak.t - samplePeak.trueT! > 3);

  // Parabolic RR intervals should match ~850 ms accurately
  const rrs = proc.getRecentRrIntervals(10);
  assert.ok(rrs.length >= 5);
  for (const r of rrs) {
    assert.ok(Math.abs(r.rrMs - 850) < 15, `unexpected RR ${r.rrMs}`);
  }

  // EDR should detect ~12 BPM respiratory modulation
  assert.ok(analysis.edr && analysis.edr.breathingRateBpm !== null);
  assert.ok(
    Math.abs(analysis.edr.breathingRateBpm! - 12) < 2.0,
    `expected EDR near 12 BPM, got ${analysis.edr.breathingRateBpm}`
  );
  assert.ok(analysis.edr.reading && analysis.edr.reading.evidence > 2);

  // Phase prediction should return valid systolic and diastolic windows
  assert.ok(analysis.phasePrediction);
  assert.ok(analysis.phasePrediction.systoleWindowMs[1] > analysis.phasePrediction.systoleWindowMs[0]);
  assert.ok(analysis.phasePrediction.diastoleWindowMs[1] > analysis.phasePrediction.diastoleWindowMs[0]);
  assert.ok(analysis.phasePrediction.confidence > 0.7);
});
