import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLIGHT_RECORDING_SCHEMA,
  FlightReplayController,
  SessionFlightRecorder,
  buildRecordingFilename,
  joinRecording,
  parseFlightRecordingJson,
  recordingFileParts,
  type HeartFlightRecordingV1,
  type RecordingPiece,
  type RecordingStart
} from '../services/sessionRecorder.ts';
import { appendAcc, appendEcg, type EcgBufferSample } from '../services/rawSampleBuffers.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';
import type { PolarAccSample, PolarEcgSample, PolarPmdStats } from '../services/polarPmd.ts';
import { syntheticEcg } from './helpers/syntheticEcg.ts';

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

/** Records the way the app does: what leaves the recorder is all there is at the end. */
function startRecording(rec: SessionFlightRecorder, meta: RecordingStart) {
  const pieces: RecordingPiece[] = [];
  rec.start(meta, piece => pieces.push(piece));
  return {
    pieces,
    stop: (endedAtMs: number): HeartFlightRecordingV1 => joinRecording(rec.stop(endedAtMs)!, pieces)
  };
}

describe('SessionFlightRecorder & FlightReplayController', () => {
  it('records HR/RR, 130 Hz ECG (with hwT), 200 Hz ACC, PMD upgrades, and pacer events accurately', () => {
    const t0 = Date.now();
    const rec = new SessionFlightRecorder();
    assert.equal(rec.isActive, false);

    const session = startRecording(rec, {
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

    const out = session.stop(t0 + 2000);
    assert.equal(rec.isActive, false);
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
    const session = startRecording(rec, {
      startedAtMs: now,
      deviceName: 'Polar H10 Live',
      source: 'POLAR_H10_PMD',
      pmdStats: makePmdStats({ deviceName: 'Polar H10 Live' })
    });

    rec.recordHr({ timestampMs: now + 500, bpm: 62, rrMs: [967.74], rrFlagPresent: true });
    rec.recordHr({ timestampMs: now + 1468, bpm: 63, rrMs: [952.38], rrFlagPresent: true });
    rec.recordEcgBatch([{ v: 0.912, t: now + 600, hwT: 50_000 }], now + 610);
    rec.recordAccBatch([{ t: now + 605, x: 0.02, y: 0.01, z: 1.0, hwT: 50_005 }], now + 615);

    const saved = session.stop(now + 1800);
    assert.equal(saved.summary.hrPackets, 2);
    assert.equal(saved.summary.rrBeats, 2);

    const reparsed = parseFlightRecordingJson(recordingFileParts(saved, session.pieces).join(''));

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
    const session = startRecording(recorder, {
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

    const recording = session.stop(baseMs + 1000);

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

  it('lets go of the data every few seconds, and the pieces make the whole file again', () => {
    const { recording, pieces, sent } = recordHeart(30);
    assert.ok(pieces.length >= 6, `30 s left in ${pieces.length} pieces`);
    const longest = Math.max(...pieces.map(p => JSON.parse(`[${p.ecg}]`).length));
    assert.ok(longest <= 10, `a piece holds ${longest} packets of 0.56 s`);

    assert.equal(recording.ecg.flatMap(b => b.v).length, sent.length);
    assert.deepEqual(parseFlightRecordingJson(recordingFileParts(recording, pieces).join('')), recording);
  });

  it('fills the raw buffers and measures the same heart at 1x and 2x', () => {
    const { recording, sent } = recordHeart(40);
    const once = watchReplay(recording, 1);
    const twice = watchReplay(recording, 2);

    for (const { ecg, volts } of [once, twice]) {
      assert.ok(ecg.length > 1000, `the ECG panels hold ${ecg.length} samples`);
      assert.equal(volts.length, ecg.length);
      assert.equal(ecg.at(-1)!.v, sent.at(-1)!.v);
    }
    assert.ok(once.beats.length > 25, `${once.beats.length} beats in the reader's last 30 s`);
    assert.equal(twice.beats.length, once.beats.length);
    twice.beats.forEach((rr, i) => assert.ok(Math.abs(rr - once.beats[i]) < 2, `beat ${i}: ${rr} against ${once.beats[i]} ms`));
  });

  it('keeps one clock through speed changes and pauses: never backwards, never late', () => {
    const { recording } = recordHeart(40);
    const times: number[] = [];
    let wall = 7_000_000;
    const ctrl = new FlightReplayController(recording, {
      onHrEvent: () => {},
      onEcgBatch: batch => {
        times.push(...batch.map(s => s.t));
        assert.ok(batch.at(-1)!.t > wall - 100, 'the newest sample is never behind the wall clock');
      },
      onAccBatch: () => {}
    });
    const run = (ms: number) => {
      for (let i = 0; i < ms; i += 20) ctrl.step((wall += 20));
    };
    ctrl.play(wall);
    run(5000);
    ctrl.setSpeed(2);
    run(5000);
    ctrl.setSpeed(1);
    run(3000);
    ctrl.pause();
    run(30_000);
    ctrl.play(wall);
    run(4000);

    const steps = times.slice(1).map((t, i) => t - times[i]);
    assert.ok(Math.min(...steps) > 7, `smallest step ${Math.min(...steps)} ms`);
    assert.equal(steps.filter(step => step > 9).length, 1, 'the only jump is the pause');
  });

  it('marks the first beats after a long silence, so nothing is measured across it', () => {
    const start = 1_700_000_000_000;
    const recorder = new SessionFlightRecorder();
    const session = startRecording(recorder, { startedAtMs: start, deviceName: 'H10', source: 'BLE_HRM', pmdStats: null });
    for (const at of [1000, 2000, 3000, 63_000, 64_000]) {
      recorder.recordHr({ timestampMs: start + at, bpm: 60, rrMs: [1000], rrFlagPresent: true });
    }
    const marks: boolean[] = [];
    const ctrl = new FlightReplayController(session.stop(start + 65_000), {
      onHrEvent: ev => marks.push(ev.afterGap),
      onEcgBatch: () => {},
      onAccBatch: () => {}
    });
    let wall = 1000;
    ctrl.play(wall);
    while (ctrl.isPlaying) ctrl.step((wall += 200));
    assert.deepEqual(marks, [false, false, false, true, false]);
  });
});

function recordHeart(seconds: number) {
  const { samples } = syntheticEcg({ beats: Math.ceil(seconds / 0.9), rrMs: b => 880 + 40 * (b % 3) });
  const sent: PolarEcgSample[] = samples.map(s => ({ t: s.i, v: s.v, hwT: s.hwT }));
  const start = sent[0].t - 10;
  const recorder = new SessionFlightRecorder();
  const session = startRecording(recorder, { startedAtMs: start, deviceName: 'H10', source: 'POLAR_H10_PMD', pmdStats: null });
  for (let i = 0; i < sent.length; i += 73) {
    const packet = sent.slice(i, i + 73);
    recorder.recordEcgBatch(packet, packet.at(-1)!.t + 30);
  }
  return { recording: session.stop(sent.at(-1)!.t + 50), pieces: session.pieces, sent };
}

/** Plays a recording into the buffers every instrument reads, and lets the ECG reader follow them. */
function watchReplay(recording: HeartFlightRecordingV1, speed: 1 | 2) {
  const ecg: EcgBufferSample[] = [];
  const volts: number[] = [];
  const acc: PolarAccSample[] = [];
  const reader = new EcgProcessor();
  const ctrl = new FlightReplayController(recording, {
    onHrEvent: () => {},
    onEcgBatch: batch => {
      appendEcg(batch.map(({ t, v }) => ({ t, v })), ecg, volts); // without the strap's own clock, spacing is all there is
      reader.ingest(ecg);
    },
    onAccBatch: batch => appendAcc(batch, acc)
  });
  ctrl.setSpeed(speed);
  let wall = 5_000_000;
  ctrl.play(wall);
  while (ctrl.isPlaying) ctrl.step((wall += 20));
  const times = reader.peaks.map(p => p.trueT ?? p.t);
  return { ecg, volts, beats: times.slice(1).map((t, i) => t - times[i]) };
}
