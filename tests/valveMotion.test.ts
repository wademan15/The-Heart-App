import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { INSTRUMENT_JOURNEYS } from '../config/instrumentJourneys.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';
import { InstrumentJourneyService, formatJourneyValue, viewJourney, type JourneyVisit } from '../services/instrumentJourney.ts';
import { SeismicAnalyzer, computeEnsembleConsistency, evaluateSeismicState, resolveSeismicProvenance } from '../services/seismicDsp.ts';
import { BioSimEngine } from '../services/simulationEngine.ts';
import { calmBeat, keepBeat, loadBeats, parseBeats, pepFromQrsMs, shapeOf, type KeptBeat } from '../services/valveBeats.ts';
import {
  AC,
  clarityOf,
  AO,
  MC,
  MO,
  QUIET_FROM,
  REST_MS,
  StreamClock,
  easeOpen,
  openTarget,
  pictureFromReal,
  pictureMs,
  realMs,
  valveSounds,
  valveTimesOf
} from '../services/valvePlayhead.ts';
import { ValveSession } from '../services/valveSession.ts';
import { splitByGap, valveErrors } from '../services/valveStats.ts';
import { heartMotion } from '../services/heartMotion.ts';
import { existsSync } from 'node:fs';
import { VOICES, clipIdsFor } from '../services/voiceCatalog.ts';
import { insideNow, spokenTime, valveGuide, valveVoice } from '../components/modules/seismic/valveGuide.ts';
import { distilledView } from '../services/distilledView.ts';
import { VoicePlayerService } from '../services/voicePlayer.ts';
import { withSeed } from './helpers/seededRandom.ts';

const times = { mc: 30, ao: 74, ac: 380 };
const beats = [1000, 1900, 2850, 3700];

test('Each valve moves on the picture at the moment it was measured', () => {
  assert.equal(Math.round(pictureMs(1900, beats, times)), 0);
  assert.equal(Math.round(pictureMs(1900 + times.mc, beats, times)), MC);
  assert.equal(Math.round(pictureMs(1900 + times.ao, beats, times)), AO);
  assert.equal(Math.round(pictureMs(1900 + times.ac, beats, times)), AC);
});

test('The picture runs forward through every beat and wraps continuously at fast and slow rates', () => {
  for (const gap of [400, 429, 500, 600, 900, 1400]) {
    const bpm = 60000 / gap;
    const run = Array.from({ length: 6 }, (_, i) => 1000 + i * gap);
    const tFor = { mc: 25, ao: 65, ac: 65 + (413 - 1.7 * Math.max(40, Math.min(150, bpm))) };
    let last = pictureMs(1000 + gap, run, tFor);
    let turns = 0;
    for (let t = 1000 + gap + 2; t < 1000 + 5 * gap; t += 2) {
      const now = pictureMs(t, run, tFor);
      if (now < last - 1) {
        turns++;
        assert.ok(last >= 750, `${gap} ms apart wrapped early from ${last.toFixed(1)} to ${now.toFixed(1)}`);
      }
      assert.ok(now >= -181 && now <= 771, `${gap}: ${now}`);
      last = now;
    }
    assert.ok(turns <= Math.ceil((4 * gap) / gap), `${gap} ms apart: ${turns} turns`);
  }
});

test('Without a new beat the picture comes to rest instead of making one up', () => {
  assert.equal(pictureMs(3700 + 5000, beats, times), REST_MS);
  assert.equal(pictureMs(500, [], times), REST_MS);
});

test('The strip and the picture agree both ways', () => {
  for (const ms of [-150, 0, 28, 50, 200, 371, 400, 600]) {
    assert.ok(Math.abs(pictureFromReal(realMs(ms, times), times) - ms) < 0.01, String(ms));
  }
});

test('Lub and dub fall on the closing valves, and each sounds once', () => {
  const heard: number[] = [];
  for (let t = 900; t < 4200; t += 100) heard.push(...valveSounds(t, t + 100, beats, times).map(s => s.at));
  assert.deepEqual(heard, beats.flatMap(b => [b + times.mc, b + times.ac]));
});

test('Missing measurements fall back to the usual time for the heart rate', () => {
  const usual = valveTimesOf({ bpm: 60, pepMs: null, ivctMs: null, lvetMs: null });
  assert.equal(usual.ac - usual.ao, 413 - 1.7 * 60);
  assert.deepEqual(valveTimesOf({ bpm: 60, pepMs: 74, ivctMs: 44, lvetMs: 306 }), times);
});

test('The heart opens with stillness, slowly, and never on an unclear signal', () => {
  assert.equal(openTarget(100, false), 0);
  assert.equal(openTarget(30, true), 0);
  assert.equal(openTarget(80, true), 1);
  let open = 0;
  for (let i = 0; i < 10; i++) open = easeOpen(open, 1, 0.1);
  assert.ok(open > 0.3 && open < 0.5, `after one second ${open}`);
  assert.ok(easeOpen(0, 1, 60) < 0.2, 'a long pause must not throw it open');
});

test('The clock follows packets smoothly and holds when they stop', () => {
  const clock = new StreamClock();
  let latest = 100_000;
  let last = clock.at(0, latest);
  for (let wall = 16; wall < 8000; wall += 16) {
    if (wall % 480 === 0) latest += 480;
    const now = clock.at(wall, latest);
    assert.ok(now >= last && now - last < 40, `step ${now - last}`);
    last = now;
  }
  assert.ok(clock.at(60_000, latest) <= latest - 150);
});

function demoVisit(seconds: number, moveFrom = Infinity, moveTo = Infinity) {
  const heart = new BioSimEngine(200);
  heart.warmUp(30);
  const ecg = new EcgProcessor(130);
  const chest = new SeismicAnalyzer();
  const session = new ValveSession();
  const start = 1_700_000_000_000;
  const ring: { i: number; v: number }[] = [];
  const log: { open: number; quiet: number }[] = [];
  let sent = 0;
  session.begin(start);
  let motion: { t: number; x: number; y: number; z: number }[] = [];
  for (let i = 0; i < 200 * seconds; i++) {
    const t = start + i * 5;
    const s = heart.nextSample(1 / 200);
    const sec = i / 200;
    const shake = sec >= moveFrom && sec < moveTo ? 0.18 * Math.sin(i * 0.11) + 0.1 * Math.sin(i * 0.31) : 0;
    motion.push({ t, x: s.acc.x + shake, y: s.acc.y + shake, z: s.acc.z + shake });
    if (i * 5 >= sent * (1000 / 130)) {
      ring.push({ i: t, v: s.voltage });
      sent++;
    }
    if (i % 20 !== 19) continue;
    if (ring.length > 1300) ring.splice(0, 300);
    ecg.ingest(ring);
    chest.ingest(motion);
    motion = [];
    const peaks = ecg.peaks.map(p => p.trueT ?? p.t);
    if (i % 100 === 99) {
      chest.updateSpectrogram(1);
      const snap = chest.updateEnsemble('ECG_GATED', peaks);
      const state = evaluateSeismicState(
        snap,
        resolveSeismicProvenance({ hasAccData: true, isConnected: false, isSimulating: true, isAccActive: true, epochRejected: false, artifactRate: 0, lastSampleWallMs: t, nowWallMs: t })
      );
      session.read(state.snapshot, state.fiducialsValid && snap.bandSupported);
    }
    session.tick(t, t, peaks);
    if (i % 200 === 199) log.push({ open: session.open, quiet: session.quietSec });
  }
  return { log, session, snap: chest.snapshot };
}

test('Going still opens the heart; moving closes it, and quiet time waits instead of starting over', () => {
  const { log, session } = withSeed(3, () => demoVisit(75, 40, 52));
  assert.ok(log[34].open > QUIET_FROM, `open while still: ${log[34].open}`);
  assert.ok(log[50].open < 0.4, `closed while moving: ${log[50].open}`);
  assert.ok(log[53].quiet >= log[39].quiet, 'quiet time is never taken away');
  assert.ok(log[74].quiet > log[53].quiet, `opens again: ${JSON.stringify(log.slice(52, 75).map(l => l.open.toFixed(2)))}`);
  assert.ok(session.longestSec <= session.quietSec);
});

test('Leaving briefly goes on with the visit; a long break starts a new one', () => {
  const s = new ValveSession();
  s.enter(1_000_000);
  s.quietSec = 40;
  s.enter(1_010_000);
  assert.equal(s.quietSec, 40);
  s.enter(1_100_000);
  assert.equal(s.quietSec, 0);
});

test('Jackknife errors are small for beats alike, include total and ratio, and grow with noise', () => {
  const { snap } = withSeed(5, () => demoVisit(40));
  const clean = valveErrors(snap.beatTraces, snap.bpm, 'ECG_GATED', snap.pepMs);
  assert.ok(clean.lvet !== null && clean.lvet < 20, `lvet ${clean.lvet}`);
  assert.ok(clean.total !== null && clean.total < 20, `total ${clean.total}`);
  assert.ok(clean.ratio !== null && clean.ratio > 0, `ratio ${clean.ratio}`);
  const noisy = withSeed(9, () =>
    snap.beatTraces.map(tr => Float32Array.from(tr, v => v + (Math.random() - 0.5) * 0.012))
  );
  const loud = valveErrors(noisy, snap.bpm, 'ECG_GATED', snap.pepMs);
  assert.ok((loud.lvet ?? 0) >= (clean.lvet ?? 0), `loud ${loud.lvet} vs clean ${clean.lvet}`);
  assert.equal(valveErrors(snap.beatTraces.slice(0, 4), 60, 'ECG_GATED', 70).lvet, null);
  const split = splitByGap(snap.beatTraces, snap.beatGapsMs);
  if (split) assert.ok(split.gapMs[0] <= split.gapMs[1]);
});

const kept = (at: number, lvetMs: number): KeptBeat => ({
  at,
  quietSec: 60,
  ...shapeOf(Float32Array.from({ length: 161 }, (_, k) => Math.sin(k / 6) * 0.02)),
  bpm: 62,
  pepMs: 80,
  ivctMs: 40,
  lvetMs,
  beats: 20
});

test('One beat per visit is kept, and the calm beat needs three', () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  keepBeat(kept(1, 300), storage);
  keepBeat(kept(1, 304), storage);
  keepBeat(kept(2, 310), storage);
  assert.equal(loadBeats(storage).length, 2);
  assert.equal(calmBeat(loadBeats(storage)), null);
  keepBeat(kept(3, 320), storage);
  assert.equal(calmBeat(loadBeats(storage))?.lvetMs, 310);
  assert.deepEqual(parseBeats('{broken'), []);
  assert.deepEqual(parseBeats('[{"at":1}]'), []);
});

test('Quiet time adds up: a visit is worth its last total, from 30 seconds on', () => {
  let now = 1_700_000_000_000;
  const data = new Map<string, string>();
  const spec = INSTRUMENT_JOURNEYS.seismic;
  const run = (total: number) => {
    const service = new InstrumentJourneyService({
      now: () => now,
      storage: { getItem: k => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
    });
    service.open('seismic');
    for (let i = 0; i <= total; i++) {
      now += 1000;
      service.report('seismic', i);
      service.tick();
    }
    service.close('seismic');
    return service.visitsOf('seismic');
  };
  assert.equal(formatJourneyValue(spec, 75), '1:15');
  assert.equal(run(90).length, 0, 'without a heart signal nothing is saved');
  const day = 86_400_000;
  const visit = (i: number, value: number): JourneyVisit => ({ at: now + i * day, sec: value, value, holdSec: 0, measure: 1 });
  assert.equal(viewJourney(spec, []).goal, 60);
  const view = viewJourney(spec, [visit(0, 60), visit(1, 80), visit(2, 100)]);
  assert.ok(view.goal !== null && view.goal > 80 && view.goal <= 100, `goal ${view.goal}`);
  assert.match(view.steps[4].detail, /Five still minutes/);
  assert.equal(viewJourney(spec, [visit(0, 60), visit(1, 80), visit(2, 100), visit(3, 300)]).steps[4].done, true);
});

test('The voice only says lines recorded in every voice, and leaves the rest to the heart', () => {
  const lines = ['Finding your heartbeat.', 'That static is you moving. Let it settle.', 'Static again. Soften, and it comes back.', 'There it is. Your heart.', 'That’s it. You reached your goal.'];
  for (const line of lines) {
    const said = valveVoice(line, 60);
    assert.ok(said, `silent: ${line}`);
    const ids = clipIdsFor(said);
    assert.ok(ids, said);
    for (const voice of VOICES)
      for (const id of ids) assert.ok(existsSync(new URL(`../public/audio/voices/${voice.id}/${id}.mp3`, import.meta.url)), `${voice.id} ${said}`);
  }
  assert.equal(valveVoice('That’s it. You reached your goal.', 60), 'That is 1 minute.');
  assert.equal(valveVoice('Nothing to do. Just listen.', 60), null);
  assert.equal(valveVoice('', 60), null);
});

test('The guide speaks plainly in every state and never scolds', () => {
  const states = ['DISCONNECTED', 'STALE', 'SQI_GATED', 'LOW_RATE', 'WARMUP', 'NO_CLEAR_BEAT', 'MOTION_ARTIFACT', 'TRACKING', 'CRISP_VALVES'] as const;
  for (const opState of states)
    for (const open of [0.1, 0.9])
      for (const quietSec of [0, 10, 200]) {
        const line = valveGuide({ opState, open, stillness: open * 100, quietSec, atGoal: quietSec > 60, sinceGoalSec: null, firstVisit: true });
        assert.ok(line.length > 8 && line.length < 72, line);
        assert.doesNotMatch(line, /\b(LVET|IVCT|SCG|AO|AC|PEP|SQI|fail|bad|wrong|warning)\b|!/i);
      }
  const still = { opState: 'TRACKING', open: 1, stillness: 100, atGoal: false, sinceGoalSec: null, firstVisit: true, simple: true } as const;
  assert.equal(valveGuide({ ...still, quietSec: 5 }), 'There it is. Your heart.');
  assert.equal(valveGuide({ ...still, quietSec: 20 }), '', 'Distilled goes silent once the heart is clear');
  assert.match(valveGuide({ ...still, simple: false, quietSec: 60, atGoal: true }), /reached your goal/, 'the goal line comes the moment it is reached');
  assert.match(insideNow(200), /Blood is leaving/);
  assert.equal(spokenTime(60), 'one minute');
  assert.equal(spokenTime(192), '3:12');
});

test('Distilled is offered only while its instrument is open', () => {
  assert.equal(distilledView.isOffered(), false);
  const leave = distilledView.offer('seismic');
  distilledView.set(true);
  assert.equal(distilledView.isOn(), true);
  leave();
  assert.equal(distilledView.isOn(), false);
  distilledView.set(false);
});

test('Intuitive and Distilled hold no specialist words', () => {
  for (const file of ['ValvePlay', 'ValveIntuitive', 'ValveDistilled']) {
    const src = fs.readFileSync(new URL(`../components/modules/seismic/${file}.tsx`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\b(LVET|IVCT|SCG|AO|AC|MC|MO|PSD|EMD|SQI|PMD)\b/);
  }
});

test('Moving puts the heart out of tune at once; stillness brings it in', () => {
  assert.equal(clarityOf(150, 1), 0);
  assert.equal(clarityOf(8, 1), 1);
  assert.equal(clarityOf(8, 0), 0);
  assert.ok(clarityOf(60, 1) < 0.25);
  let last = 1;
  for (let mg = 10; mg <= 160; mg += 5) {
    assert.ok(clarityOf(mg, 1) <= last);
    last = clarityOf(mg, 1);
  }
});

test('The sound marks no goal and no failure: only clarity speaks', () => {
  const src = fs.readFileSync(new URL('../services/valveSound.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /arrive|chord|\.mp3/);
});

test('The lub and dub are the recording, never a made-up tone, and every take starts and ends in silence', () => {
  const src = fs.readFileSync(new URL('../services/valveSound.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /createOscillator/);
  const wav = fs.readFileSync(new URL('../public/heart/beats.wav', import.meta.url));
  const rate = wav.readUInt32LE(24);
  const samples = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length));
  const slot = 0.3 * rate;
  assert.equal(samples.length, 16 * slot);
  const peak = (from: number, to: number) => samples.slice(from, to).reduce((m, v) => Math.max(m, Math.abs(v)), 0) / 32768;
  for (let take = 0; take < 16; take++) {
    const at = take * slot;
    assert.ok(peak(at, at + slot) > 0.3, `take ${take} can be heard`);
    assert.ok(peak(at, at + 0.005 * rate) < 0.01, `take ${take} eases in`);
    assert.ok(peak(at + slot - 0.02 * rate, at + slot) < 0.01, `take ${take} fades out`);
  }
});

test('The dial-in copy stays out of every other build', () => {
  const module = fs.readFileSync(new URL('../components/modules/SeismicModule.tsx', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(module, /const DIAL_IN = import\.meta\.env\.VITE_DIAL_IN === '1'/);
  assert.match(module, /const DemoMove = DIAL_IN \? lazy\(\(\) => import\('\.\/seismic\/DemoMove'\)\) : null/);
  assert.match(app, /if \(import\.meta\.env\.VITE_DIAL_IN === '1'\) void import\('\.\/services\/dialIn'\)/);
});

test('The goal grows once it is easy, up to the last step', () => {
  const day = 86_400_000;
  const visits = [40, 50, 60, 120, 150, 180].map((value, i) => ({ at: 1_700_000_000_000 + i * day, sec: value, value, holdSec: 0, measure: 1 }));
  const goal = viewJourney(INSTRUMENT_JOURNEYS.seismic, visits).goal ?? 0;
  assert.equal(goal, 165);
});

/** A chest whose heart taps once a second, with a steady shake of its own and one bump. */
function tappedChest(shakeG: number, bumpAt = -1, mode: 'ECG_GATED' | 'TEMPLATE' = 'ECG_GATED') {
  const chest = new SeismicAnalyzer();
  const start = 1_700_000_000_000;
  const peaks = Array.from({ length: 28 }, (_, i) => start + 500 + i * 1000);
  const samples = Array.from({ length: 200 * 28 }, (_, i) => {
    const t = start + i * 5;
    const since = (t - start + 500) % 1000;
    const tap = (at: number, g: number) => g * Math.exp(-(((since - at) / 9) ** 2)) * Math.cos((since - at) / 7);
    const bump = bumpAt >= 0 && Math.abs(t - peaks[bumpAt] - 300) < 90 ? 0.07 * Math.sin((t - peaks[bumpAt]) / 9) : 0;
    return { t, x: 0, y: 0, z: 1 + tap(75, 0.015) + tap(380, 0.008) + shakeG * Math.sin((2 * Math.PI * 1.37 * i) / 200) + bump };
  });
  for (let i = 0; i < samples.length; i += 100) {
    chest.ingest(samples.slice(i, i + 100));
    chest.updateEnsemble(mode, mode === 'ECG_GATED' ? peaks.filter(p => p <= samples[Math.min(samples.length - 1, i + 99)].t) : null);
  }
  return chest;
}

test('A chest that rests a little louder is still called still, a restless one is not', () => {
  assert.ok(tappedChest(0.026).snapshot.stillness >= 90, 'about 18 mG at rest');
  assert.ok(tappedChest(0.12).snapshot.stillness < 45, 'about 85 mG is movement, however steady');
});

test('One bumped beat stays out of the average in both ECG_GATED and TEMPLATE modes', () => {
  for (const mode of ['ECG_GATED', 'TEMPLATE'] as const) {
    const calm = tappedChest(0, -1, mode).snapshot;
    const bumped = tappedChest(0, 18, mode).snapshot;
    assert.ok(bumped.beats < calm.beats, `${mode}: ${bumped.beats} of ${calm.beats}`);
    const off = Math.max(...Array.from(bumped.ensemble ?? [], (v, k) => Math.abs(v - (calm.ensemble?.[k] ?? 0))));
    assert.ok(off < 0.001, `${mode}: the average moved by ${off}`);
  }
});

test('Leave-one-out ensemble consistency reports near zero for pure white noise at n=4', () => {
  let sum = 0;
  withSeed(12, () => {
    for (let trial = 0; trial < 40; trial++) {
      const traces = Array.from({ length: 4 }, () => Float32Array.from({ length: 161 }, () => Math.random() * 2 - 1));
      const mean = new Float32Array(161);
      for (const tr of traces) for (let k = 0; k < 161; k++) mean[k] += tr[k] / 4;
      sum += computeEnsembleConsistency(traces, mean);
    }
  });
  assert.ok(sum / 40 < 15, `expected near-zero noise consistency, got ${(sum / 40).toFixed(1)}%`);
});

test('KeptBeat preserves detectionMode and normalizes mixed calm PEPs to QRS onset', () => {
  const b1 = { ...kept(1, 300), pepMs: 68, detectionMode: 'ECG_GATED' as const };
  const b2 = { ...kept(2, 310), pepMs: 108, detectionMode: 'TEMPLATE' as const };
  const b3 = { ...kept(3, 320), pepMs: 68, detectionMode: 'ECG_GATED' as const };
  const parsed = parseBeats(JSON.stringify([b1, b2, b3]));
  assert.equal(parsed[1].detectionMode, 'TEMPLATE');
  assert.equal(pepFromQrsMs(68, 'ECG_GATED'), 108);
  assert.equal(pepFromQrsMs(108, 'TEMPLATE'), 108);
  const calm = calmBeat(parsed);
  assert.equal(calm?.pepQrsMs, 108);
  assert.equal(calm?.pepMs, 68);
});

test('VoicePlayer preload concurrency leaves slots open for live playback on slow networks', async () => {
  const releasePreloads: Array<() => void> = [];
  let holdPreloads = true;
  let liveStarted = false;
  const fakeCtx = {
    state: 'running',
    currentTime: 0,
    destination: {},
    decodeAudioData: async () => ({ duration: 0.2 }),
    createGain: () => ({ gain: { value: 1, setValueAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} }),
    createBufferSource: () => ({ buffer: null, onended: null, connect() {}, disconnect() {}, start() {}, stop() {} }),
    resume: async () => {}
  } as unknown as AudioContext;
  const player = new VoicePlayerService({
    createContext: () => fakeCtx,
    loadTimeoutMs: 500,
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes('live_clip')) {
        liveStarted = true;
        return new Response(new Uint8Array(8), { status: 200 });
      }
      if (holdPreloads) await new Promise<void>(resolve => releasePreloads.push(resolve));
      return new Response(new Uint8Array(8), { status: 200 });
    }
  });
  const preloadPromise = player.preload('willow', ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(releasePreloads.length, 2, 'preload should cap at 2 concurrent slots');
  let err: unknown = null;
  await new Promise<void>(resolve => {
    player.play('willow', ['live_clip'], { onStart: () => resolve(), onError: e => { err = e; resolve(); } });
  });
  assert.equal(err, null);
  assert.equal(liveStarted, true);
  holdPreloads = false;
  while (releasePreloads.length > 0) releasePreloads.shift()!();
  await preloadPromise;
  player.dispose();
});

test('A phone shows every way to look at an instrument, Distilled included', () => {
  const src = fs.readFileSync(new URL('../components/shell/WorkspaceHeader.tsx', import.meta.url), 'utf8');
  const phone = src.slice(src.indexOf('<div className="md:hidden'));
  assert.match(phone, /\{offersDistilled && viewSwitch\(true\)\}/);
  assert.match(phone, /\{!offersDistilled && \(/);
});

test('Nothing counts before Start, and Stop keeps the time', () => {
  const s = new ValveSession();
  s.enter(1_000_000);
  s.open = 1;
  const run = (from: number, sec: number) => {
    for (let i = 1; i <= sec; i++) s.tick(from + i * 1000, from + i * 1000, []);
  };
  run(1_000_000, 5);
  assert.equal(s.quietSec, 0);
  s.begin(1_006_000);
  s.open = 1;
  s.read({ ...new SeismicAnalyzer().snapshot, stillness: 100 }, true);
  run(1_006_000, 2);
  const counted = s.quietSec;
  assert.ok(counted > 0);
  s.pause();
  run(1_009_000, 5);
  assert.equal(s.quietSec, counted);
});

test('The heart narrows, wrings short, then untwists and lengthens before it fills', () => {
  const deg = (rad: number) => (rad * 180) / Math.PI;
  const at = (ms: number) => heartMotion(ms);
  // The base takes hold first, turning the first way, before the heart shortens
  assert.ok(at(55).narrow > 0.35 && at(55).shorten < 0.02 && deg(at(50).base) > 1.5);
  // Then the tip turns one way, the base the other, and the peak comes just before the aortic valve shuts
  const twist = (ms: number) => deg(at(ms).tip - at(ms).base);
  const moments = Array.from({ length: 170 }, (_, i) => i * 5);
  const peak = moments.reduce((best, ms) => (twist(ms) > twist(best) ? ms : best));
  assert.ok(peak > AO + 200 && peak < AC, `peak ${peak}`);
  assert.ok(twist(peak) > 21 && twist(peak) < 25, `twist ${twist(peak)}`);
  // Both ways shut: it is already untwisting and lengthening while the walls still hold
  assert.ok(twist(MO) < 0.8 * twist(peak) && twist(MO) > 0.5 * twist(peak));
  assert.ok(at(MO).shorten < 0.7 && at(MO).narrow > 0.95);
  // At rest nothing is left over, and nothing ever jumps
  for (const v of Object.values({ ...at(REST_MS), atria: 0 })) assert.ok(Math.abs(v) < 1e-6);
  for (let ms = -180; ms < 770; ms += 5) assert.ok(Math.abs(at(ms + 5).shorten - at(ms).shorten) < 0.12);
});
