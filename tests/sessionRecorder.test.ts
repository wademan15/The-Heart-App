import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLIGHT_RECORDING_SCHEMA,
  FlightReplayController,
  SessionFlightRecorder,
  buildRecordingFilename,
  parseFlightRecordingJson,
  serializeFlightRecording
} from '../services/sessionRecorder.ts';
import type { PolarAccSample, PolarEcgSample, PolarPmdStats } from '../services/polarPmd.ts';

function makePmdStats(overrides: Partial<PolarPmdStats> = {}): PolarPmdStats {
  return {
    ecgActive: true,
    accActive: true,
    batteryLevel: 88,
    ecgSampleRate: 130,
    accSampleRate: 200,
    packetsPerSec: 26,
    deviceName: 'Polar H10 A1B2C3',
    firmware: '3.2.0',
    accRangeG: 8,
    hwClockLocked: true,
    clockOffsetMs: 12.5,
    pmdStatus: 'ok',
    ...overrides
  };
}

describe('SessionFlightRecorder & FlightReplayController', () => {
  it('records HR/RR, 130 Hz ECG (with hwT), 200 Hz ACC, PMD upgrades, and pacer events accurately', () => {
    const t0 = Date.now();
    const rec = new SessionFlightRecorder();
    assert.equal(rec.isActive, false);

    rec.start({
      startedAtMs: t0,
      deviceName: 'Polar H10 A1B2C3',
      source: 'BLE_HRM',
      pmdStats: null
    });
    assert.equal(rec.isActive, true);

    rec.updatePmdStats(makePmdStats());
    rec.recordPacer(
      {
        running: true,
        rateBpm: 5.5,
        phase: 'Inhale',
        inhale: 4.58,
        holdIn: 0,
        exhale: 6.33,
        holdOut: 0
      },
      t0 + 250
    );

    const ecgSamples: PolarEcgSample[] = [
      { v: 0.1234, t: t0 + 100, hwT: 10_000.0 },
      { v: 1.045, t: t0 + 107.69, hwT: 10_007.69 }
    ];
    rec.recordEcgBatch(ecgSamples, t0 + 110);

    const accSamples: PolarAccSample[] = [
      { t: t0 + 120, x: 0.01, y: -0.02, z: 0.998, hwT: 10_020.0 },
      { t: t0 + 125, x: 0.012, y: -0.019, z: 0.997, hwT: 10_025.0 }
    ];
    rec.recordAccBatch(accSamples, t0 + 130);

    rec.recordHr(
      {
        timestampMs: t0 + 820,
        bpm: 64,
        rrMs: [937.5],
        rrFlagPresent: true
      }
    );

    // Explicitly supply wall-clock timestamps within the recorder window for recordHr?
    // When pkt.timestampMs is provided, recordHr uses it relative to startedAtMs unless getElapsedMs > max;
    // t0 is historical so getElapsedMs(Date.now()) could exceed MAX if Date.now() >> t0; verify startedAtMs near Date.now().
    const out = rec.stop(t0 + 2000);
    assert.equal(rec.isActive, false);
    assert.ok(out);
    assert.equal(out.schema, FLIGHT_RECORDING_SCHEMA);
    assert.equal(out.source, 'POLAR_H10_PMD');
    assert.equal(out.durationMs, 2000);
    assert.equal(out.summary.hrPackets, 1);
    assert.equal(out.summary.rrBeats, 1);
    assert.equal(out.summary.ecgSamples, 2);
    assert.equal(out.summary.accSamples, 2);
    assert.equal(out.pacer.length, 1);
    assert.equal(out.pacer[0].rateBpm, 5.5);
    assert.deepEqual(out.ecg[0].hwT, [10_000, 10_007.69]);
    assert.deepEqual(out.acc[0].hwT, [10_020, 10_025]);
  });

  it('records HR packets relative to active startedAtMs and enforces JSON round-trip validation', () => {
    const now = Date.now();
    const rec = new SessionFlightRecorder();
    rec.start({
      startedAtMs: now,
      deviceName: 'Polar H10 Live',
      source: 'POLAR_H10_PMD',
      pmdStats: makePmdStats({ deviceName: 'Polar H10 Live' })
    });

    rec.recordHr({ timestampMs: now + 500, bpm: 62, rrMs: [967.74], rrFlagPresent: true });
    rec.recordHr({ timestampMs: now + 1468, bpm: 63, rrMs: [952.38], rrFlagPresent: true });
    rec.recordEcgBatch([{ v: 0.912, t: now + 600, hwT: 50_000 }], now + 610);
    rec.recordAccBatch([{ t: now + 605, x: 0.02, y: 0.01, z: 1.0, hwT: 50_005 }], now + 615);

    const saved = rec.stop(now + 1800);
    assert.ok(saved);
    assert.equal(saved.summary.hrPackets, 2);
    assert.equal(saved.summary.rrBeats, 2);

    const json = serializeFlightRecording(saved);
    const reparsed = parseFlightRecordingJson(json);

    assert.equal(reparsed.schema, FLIGHT_RECORDING_SCHEMA);
    assert.equal(reparsed.deviceName, 'Polar H10 Live');
    assert.equal(reparsed.source, 'POLAR_H10_PMD');
    assert.equal(reparsed.summary.hrPackets, 2);
    assert.equal(reparsed.summary.rrBeats, 2);
    assert.equal(reparsed.summary.ecgSamples, 1);
    assert.equal(reparsed.summary.accSamples, 1);
    assert.equal(reparsed.hr[1].rrMs[0], 952.38);
    assert.equal(reparsed.ecg[0].hwT?.[0], 50_000);

    const filename = buildRecordingFilename(reparsed);
    assert.match(filename, /^heart-session-\d{4}-\d{2}-\d{2}-\d{6}\.json$/);

    assert.throws(() => parseFlightRecordingJson(''), /empty/i);
    assert.throws(() => parseFlightRecordingJson('{"schema":"wrong-v0","durationMs":1000}'), /Unsupported/);
    assert.throws(
      () => parseFlightRecordingJson(JSON.stringify({ ...saved, durationMs: -5 })),
      /duration/i
    );
  });

  it('replays streams deterministically at 1x/2x, preserves hwT, pauses, seeks with anchor reset, and completes', () => {
    const baseMs = Date.now();
    const recorder = new SessionFlightRecorder();
    recorder.start({
      startedAtMs: baseMs,
      deviceName: 'Polar H10 ReplayTest',
      source: 'POLAR_H10_PMD',
      pmdStats: makePmdStats({ deviceName: 'Polar H10 ReplayTest' })
    });
    recorder.recordPacer(
      { running: true, rateBpm: 6.0, phase: 'Inhale', inhale: 4.2, holdIn: 0, exhale: 5.8, holdOut: 0 },
      baseMs + 50
    );
    recorder.recordEcgBatch(
      [
        { v: 0.2, t: baseMs + 100, hwT: 1_000 },
        { v: 1.1, t: baseMs + 108, hwT: 1_008 }
      ],
      baseMs + 120
    );
    recorder.recordAccBatch(
      [{ t: baseMs + 250, x: 0, y: 0, z: 1, hwT: 1_150 }],
      baseMs + 260
    );
    recorder.recordHr({ timestampMs: baseMs + 400, bpm: 68, rrMs: [882.35], rrFlagPresent: true });
    recorder.recordHr({ timestampMs: baseMs + 900, bpm: 69, rrMs: [869.57], rrFlagPresent: true });

    const recording = recorder.stop(baseMs + 1000)!;

    const hrEvents: Array<{ bpm: number; rrMs: number[]; timestampMs: number }> = [];
    const ecgBatches: PolarEcgSample[][] = [];
    const accBatches: PolarAccSample[][] = [];
    const pacerRates: number[] = [];
    let resetCount = 0;
    let completedCount = 0;

    const ctrl = new FlightReplayController(recording, {
      onHrEvent: ev => hrEvents.push(ev),
      onEcgBatch: batch => ecgBatches.push(batch),
      onAccBatch: batch => accBatches.push(batch),
      onPacerEvent: ev => pacerRates.push(ev.rateBpm),
      onResetAnchor: () => {
        resetCount += 1;
      },
      onComplete: () => {
        completedCount += 1;
      }
    });

    const wall0 = 5_000_000;
    ctrl.play(wall0);
    assert.equal(ctrl.isPlaying, true);

    // Step 150ms at 1x -> delivers pacer (dt=50) and ecg (dt=120)
    ctrl.step(wall0 + 150);
    assert.equal(ctrl.currentPlayheadMs, 150);
    assert.equal(pacerRates.length, 1);
    assert.equal(ecgBatches.length, 1);
    assert.equal(ecgBatches[0][1].hwT, 1008);
    assert.ok(ecgBatches[0][1].t > ecgBatches[0][0].t);
    assert.equal(accBatches.length, 0);
    assert.equal(hrEvents.length, 0);

    // Pause should freeze playhead
    ctrl.pause();
    ctrl.step(wall0 + 300);
    assert.equal(ctrl.currentPlayheadMs, 150);

    // Resume at 2x speed: 200ms wall advances 400ms playhead (to 550ms -> delivers ACC + first HR)
    ctrl.setSpeed(2);
    ctrl.play(wall0 + 300);
    ctrl.step(wall0 + 500);
    assert.equal(ctrl.currentPlayheadMs, 550);
    assert.equal(accBatches.length, 1);
    assert.equal(accBatches[0][0].hwT, 1150);
    assert.equal(hrEvents.length, 1);
    assert.equal(hrEvents[0].bpm, 68);

    // Complete replay via 2x steps (remaining 450ms <= 225ms wall)
    ctrl.step(wall0 + 750);
    assert.equal(ctrl.currentPlayheadMs, recording.durationMs);
    assert.equal(hrEvents.length, 2);
    assert.equal(ctrl.isPlaying, false);
    assert.equal(completedCount, 1);

    // Seek backwards resets anchor and restores prior pacer event
    ctrl.seek(300, wall0 + 800);
    assert.equal(resetCount, 1);
    assert.equal(ctrl.currentPlayheadMs, 300);
    assert.equal(pacerRates[pacerRates.length - 1], 6.0);
  });
});
