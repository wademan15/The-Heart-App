import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { BreathPhase } from '../types.ts';

const mem = new Map<string, string>();
const localStorageStub = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear()
};

const fetchedUrls: string[] = [];
const playedClipIds: string[] = [];
let stopCount = 0;
let autoFinishSpeech = true;
const activeSources: FakeAudioBufferSourceNode[] = [];

class FakeAudioBuffer {
  readonly clipId: string;
  readonly duration = 0.4;
  constructor(clipId: string) {
    this.clipId = clipId;
  }
}

class FakeGainNode {
  gain = { value: 1, setValueAtTime: (v: number) => { this.gain.value = v; } };
  connect() {}
  disconnect() {}
}

class FakeAudioBufferSourceNode {
  buffer: FakeAudioBuffer | null = null;
  onended: (() => void) | null = null;
  private stopped = false;

  connect() {}
  disconnect() {}

  start() {
    const clipId = this.buffer?.clipId ?? '';
    playedClipIds.push(clipId);
    if (autoFinishSpeech) {
      queueMicrotask(() => {
        if (!this.stopped) this.onended?.();
      });
    } else {
      activeSources.push(this);
    }
  }

  stop() {
    if (!this.stopped) {
      this.stopped = true;
      stopCount += 1;
    }
  }
}

class FakeAudioContext {
  state: AudioContextState = 'running';
  currentTime = 0;
  destination = {};

  async resume(): Promise<void> {
    this.state = 'running';
  }
  async suspend(): Promise<void> {
    this.state = 'suspended';
  }
  async close(): Promise<void> {
    this.state = 'closed';
  }
  createGain(): FakeGainNode {
    return new FakeGainNode();
  }
  createBufferSource(): FakeAudioBufferSourceNode {
    return new FakeAudioBufferSourceNode();
  }
  async decodeAudioData(buf: ArrayBuffer): Promise<FakeAudioBuffer> {
    const clipId = new TextDecoder().decode(new Uint8Array(buf));
    return new FakeAudioBuffer(clipId);
  }
}

const fakeFetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  fetchedUrls.push(url);
  const m = /\/([^/]+)\.mp3$/.exec(url);
  const clipId = m ? m[1] : url;
  const bytes = new TextEncoder().encode(clipId);
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  } as Response;
}) as typeof fetch;

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: localStorageStub
});
Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  value: fakeFetch
});
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    localStorage: localStorageStub,
    AudioContext: FakeAudioContext
  }
});

const { audioArbiter } = await import('../services/audioArbiter.ts');
const { sensoryCueEngine } = await import('../services/sensoryCueEngine.ts');
const { voicePlayer } = await import('../services/voicePlayer.ts');
const { clipIdsFor } = await import('../services/voiceCatalog.ts');
const SV = await import('../services/sessionVoice.ts');
type VoiceHeartInput = import('../services/sessionVoice.ts').VoiceHeartInput;
type ProgramVoiceLevel = import('../services/trainingProgram.ts').ProgramVoiceLevel;

const flushAudio = () => new Promise<void>(resolve => setTimeout(resolve, 10));

const SAMPLE_TIPS = [
  'Let your shoulders drop away from your ears.',
  'Breathe in through your nose without pulling hard.',
  'Let the exhale fall out at its own smooth speed.'
];

const SAMPLE_OPENING = 'Week one, session one. Easy start.';

interface SimEvent {
  t: number;
  cycle: number;
  phase: BreathPhase;
  kind: 'word' | 'line';
  text: string;
}

function simulateSession(opts: {
  durationSec: number;
  voice: ProgramVoiceLevel;
  tips?: readonly string[];
  opening?: string;
  heartAt: (elapsedSec: number) => VoiceHeartInput;
  speakingAt?: (elapsedSec: number) => boolean;
  inhale?: number;
  holdIn?: number;
  exhale?: number;
  holdOut?: number;
}): SimEvent[] {
  const inhale = opts.inhale ?? 4.2;
  const holdIn = opts.holdIn ?? 0;
  const exhale = opts.exhale ?? 5.8;
  const holdOut = opts.holdOut ?? 0;
  const cycleSec = inhale + holdIn + exhale + holdOut;
  const cycleSteps = Math.round(cycleSec * 10);
  const planner = new SV.VoicePlanner({
    voice: opts.voice,
    tips: opts.tips ?? SAMPLE_TIPS,
    opening: opts.opening ?? SAMPLE_OPENING
  });

  const events: SimEvent[] = [];
  let prevPhase: BreathPhase | null = null;
  let cycle = 0;

  const totalSteps = Math.round(opts.durationSec * 10);
  for (let k = 0; k < totalSteps; k++) {
    const elapsedSec = k / 10;
    const remainingSec = (totalSteps - k) / 10;
    const inCycle = (k % cycleSteps) / 10;

    let phase: BreathPhase = 'Inhale';
    let phaseSec = inhale;
    if (inCycle < inhale - 1e-9) {
      phase = 'Inhale';
      phaseSec = inhale;
    } else if (inCycle < inhale + holdIn - 1e-9) {
      phase = 'Hold (Full)';
      phaseSec = holdIn;
    } else if (inCycle < inhale + holdIn + exhale - 1e-9) {
      phase = 'Exhale';
      phaseSec = exhale;
    } else {
      phase = 'Hold (Empty)';
      phaseSec = holdOut;
    }

    const phaseChanged = prevPhase === null || phase !== prevPhase;
    if (phaseChanged) {
      if (prevPhase !== null && phase === 'Inhale') {
        cycle += 1;
      }
      prevPhase = phase;
    }

    const out = planner.next({
      elapsedSec,
      remainingSec,
      cycle,
      phase,
      phaseChanged,
      cycleSec,
      phaseSec,
      speaking: opts.speakingAt ? opts.speakingAt(elapsedSec) : false,
      heart: opts.heartAt(elapsedSec)
    });
    if (out) {
      events.push({ t: elapsedSec, cycle, phase, kind: out.kind, text: out.text });
    }
  }
  return events;
}

const isTipLine = (text: string, tips: readonly string[]) => tips.includes(text);
const isHeartLine = (text: string, tips: readonly string[], opening: string) =>
  text !== opening && text !== 'Three more breaths.' && !isTipLine(text, tips);

beforeEach(() => {
  mem.clear();
  fetchedUrls.length = 0;
  playedClipIds.length = 0;
  activeSources.length = 0;
  stopCount = 0;
  autoFinishSpeech = true;
  sensoryCueEngine.cancelSpeech();
  voicePlayer.resetForTests();
  audioArbiter.setMuted(false);
  audioArbiter.stopAll();
  sensoryCueEngine.updateConfig({ voiceEnabled: true });
});

test('whole sessions of 180, 300, 600 and 900 s at 6 bpm follow opening, word cycles, spacing, alternation and closing cue', () => {
  const cases: Array<{ durationSec: number; voice: ProgramVoiceLevel; initialWords: number; minGap: number }> = [
    { durationSec: 180, voice: 'full', initialWords: 6, minGap: 45 },
    { durationSec: 300, voice: 'some', initialWords: 4, minGap: 80 },
    { durationSec: 600, voice: 'some', initialWords: 4, minGap: 80 },
    { durationSec: 900, voice: 'light', initialWords: 2, minGap: 180 }
  ];

  for (const c of cases) {
    const events = simulateSession({
      durationSec: c.durationSec,
      voice: c.voice,
      heartAt: t => ({
        measured: true,
        settling: t < 45,
        lost: false,
        zone: t < 45 ? null : 'high'
      })
    });

    assert.ok(events.length > 0, `${c.durationSec}s ${c.voice} must speak`);
    // Opening is first at cycle 0 inhale
    assert.deepEqual(events[0], {
      t: 0,
      cycle: 0,
      phase: 'Inhale',
      kind: 'line',
      text: SAMPLE_OPENING
    });

    // Initial word cycles 1..N get Breathe in and Breathe out
    for (let cyc = 1; cyc <= c.initialWords; cyc++) {
      const cycWords = events.filter(e => e.cycle === cyc && e.kind === 'word').map(e => e.text);
      assert.deepEqual(cycWords, ['Breathe in', 'Breathe out'], `${c.voice} cycle ${cyc}`);
    }

    // All lines occur only on Inhale
    const lines = events.filter(e => e.kind === 'line');
    for (const ln of lines) {
      assert.equal(ln.phase, 'Inhale');
    }

    // "Three more breaths." appears once and is the very last event
    const closingEvents = events.filter(e => e.text === 'Three more breaths.');
    assert.equal(closingEvents.length, 1);
    assert.equal(events[events.length - 1].text, 'Three more breaths.');

    // Line slot spacing between slots (excluding opening and closing cue)
    const slotLines = lines.slice(1, -1);
    assert.ok(slotLines.length >= 2, `${c.durationSec}s ${c.voice} should have slot lines`);
    for (let i = 1; i < slotLines.length; i++) {
      const gap = slotLines[i].t - slotLines[i - 1].t;
      assert.ok(gap >= c.minGap - 1e-6, `${c.voice} gap ${gap}s < ${c.minGap}s`);
    }

    // Never two heart lines in a row
    for (let i = 1; i < slotLines.length; i++) {
      const prevHeart = isHeartLine(slotLines[i - 1].text, SAMPLE_TIPS, SAMPLE_OPENING);
      const curHeart = isHeartLine(slotLines[i].text, SAMPLE_TIPS, SAMPLE_OPENING);
      assert.ok(!(prevHeart && curHeart), `two heart lines in a row in ${c.durationSec}s ${c.voice}`);
    }
  }
});

test('no heart lines when not measured or while settling; lost signal spoken at most twice', () => {
  const unmeasured = simulateSession({
    durationSec: 600,
    voice: 'some',
    heartAt: () => ({ measured: false, settling: false, lost: false, zone: 'high' })
  });
  const unmeasuredSlots = unmeasured.filter(e => e.kind === 'line').slice(1, -1);
  assert.deepEqual(unmeasuredSlots.map(e => e.text), SAMPLE_TIPS);

  const alwaysSettling = simulateSession({
    durationSec: 600,
    voice: 'some',
    heartAt: () => ({ measured: true, settling: true, lost: false, zone: 'high' })
  });
  const settlingSlots = alwaysSettling.filter(e => e.kind === 'line').slice(1, -1);
  assert.deepEqual(settlingSlots.map(e => e.text), SAMPLE_TIPS);

  const lostSignal = simulateSession({
    durationSec: 600,
    voice: 'some',
    heartAt: () => ({ measured: true, settling: false, lost: true, zone: null })
  });
  const lostLines = lostSignal.filter(
    e => e.text === 'Your heart signal is faint. Check that the sensor sits snug on your skin.'
  );
  assert.equal(lostLines.length, 2);
});

test('light speaks clearly less than full; short sessions skip closing cue; short phases skip words', () => {
  const full900 = simulateSession({
    durationSec: 900,
    voice: 'full',
    heartAt: t => ({ measured: true, settling: t < 45, lost: false, zone: 'high' })
  });
  const light900 = simulateSession({
    durationSec: 900,
    voice: 'light',
    heartAt: t => ({ measured: true, settling: t < 45, lost: false, zone: 'high' })
  });
  assert.ok(light900.length * 2 < full900.length, `light (${light900.length}) should speak clearly less than full (${full900.length})`);

  // Under 60 s: no "Three more breaths."
  const short45 = simulateSession({
    durationSec: 45,
    voice: 'full',
    heartAt: () => ({ measured: false, settling: false, lost: false, zone: null })
  });
  assert.equal(short45.some(e => e.text === 'Three more breaths.'), false);

  // Phases shorter than 1.2 s (holdIn = 1.0 s) get no word
  const sigh = simulateSession({
    durationSec: 40,
    voice: 'full',
    inhale: 3.0,
    holdIn: 1.0,
    exhale: 6.0,
    holdOut: 0,
    heartAt: () => ({ measured: false, settling: false, lost: false, zone: null })
  });
  assert.equal(sigh.some(e => e.text === 'Hold'), false);
  assert.ok(sigh.some(e => e.text === 'Breathe in'));
  assert.ok(sigh.some(e => e.text === 'Breathe out'));
});

test('nothing is returned while speaking is true', () => {
  const events = simulateSession({
    durationSec: 180,
    voice: 'full',
    speakingAt: () => true,
    heartAt: () => ({ measured: true, settling: false, lost: false, zone: 'high' })
  });
  assert.deepEqual(events, []);
});

test('closingLine formats exact singular, plural and optional highSec sentence with digits', () => {
  assert.equal(
    SV.closingLine({ durationSec: 300, highSec: 130 }),
    'That is 5 minutes. Your heart moved with your breath for 2 minutes and 10 seconds.'
  );
  assert.equal(
    SV.closingLine({ durationSec: 60, highSec: null }),
    'That is 1 minute.'
  );
  assert.equal(
    SV.closingLine({ durationSec: 61, highSec: 61 }),
    'That is 1 minute and 1 second. Your heart moved with your breath for 1 minute and 1 second.'
  );
  assert.equal(
    SV.closingLine({ durationSec: 180, highSec: 4 }),
    'That is 3 minutes.'
  );
  assert.equal(
    SV.closingLine({ durationSec: 180, highSec: 5 }),
    'That is 3 minutes. Your heart moved with your breath for 5 seconds.'
  );
  assert.equal(
    SV.closingLine({ durationSec: 59, highSec: 21 }),
    'That is 59 seconds. Your heart moved with your breath for 21 seconds.'
  );
});

test('SessionVoice is off by default, updates captions while off, preloads on begin/setOn, ducks while speaking, and distinguishes stop from master mute', async () => {
  const voice = new SV.SessionVoice();
  assert.equal(voice.isOn(), false);
  assert.equal(voice.isAvailable(), true);
  assert.equal(voice.getState().on, false);

  // Planner still produces captions while voice is off
  voice.begin({
    title: 'Week 1, session 1: Easy start',
    voice: 'full',
    tips: SAMPLE_TIPS,
    opening: SAMPLE_OPENING
  });
  assert.equal(voice.getState().active, true);
  voice.tick({
    elapsedSec: 0,
    remainingSec: 180,
    cycle: 0,
    phase: 'Inhale',
    phaseChanged: true,
    cycleSec: 10,
    phaseSec: 4.2,
    heart: { measured: false, settling: false, lost: false, zone: null }
  });
  await flushAudio();
  assert.equal(voice.getState().caption, SAMPLE_OPENING);
  assert.equal(playedClipIds.length, 0, 'must not speak while off');

  // Turning voice on re-enables sensoryCueEngine.voiceEnabled if it was off, preloads words, and announces itself
  sensoryCueEngine.updateConfig({ voiceEnabled: false });
  assert.equal(voice.isOn(), false);
  voice.setOn(true);
  await flushAudio();
  assert.equal(sensoryCueEngine.getConfig().voiceEnabled, true);
  assert.equal(voice.isOn(), true);
  assert.equal(playedClipIds[playedClipIds.length - 1], clipIdsFor('Spoken guide on.')![0]);
  const breatheInId = clipIdsFor('Breathe in')![0];
  assert.ok(
    fetchedUrls.some(u => u.endsWith(`/${breatheInId}.mp3`)),
    'setOn(true) should preload breath phase words'
  );

  // Starting a session while voice is on preloads opening, tips, zone lines, and closing cue
  fetchedUrls.length = 0;
  voicePlayer.resetForTests();
  voice.begin({
    title: 'Week 1, session 1: Easy start',
    voice: 'full',
    tips: SAMPLE_TIPS,
    opening: SAMPLE_OPENING
  });
  await flushAudio();
  const closingId = clipIdsFor('Three more breaths.')![0];
  const tipId = clipIdsFor(SAMPLE_TIPS[0])![0];
  assert.ok(fetchedUrls.some(u => u.endsWith(`/${closingId}.mp3`)), 'begin() while on should preload closing cue');
  assert.ok(fetchedUrls.some(u => u.endsWith(`/${tipId}.mp3`)), 'begin() while on should preload tips');

  // While speaking, soundscape ducks to 0.45 and clears when speech finishes
  autoFinishSpeech = false;
  voice.tick({
    elapsedSec: 0,
    remainingSec: 180,
    cycle: 0,
    phase: 'Inhale',
    phaseChanged: true,
    cycleSec: 10,
    phaseSec: 4.2,
    heart: { measured: false, settling: false, lost: false, zone: null }
  });
  await flushAudio();
  const openingIds = clipIdsFor(SAMPLE_OPENING)!;
  assert.deepEqual(playedClipIds.slice(-openingIds.length), openingIds);
  assert.equal(audioArbiter.isActive('session-voice'), true);
  assert.equal(audioArbiter.getSoundscapeDuckFactor(), 0.45);

  // Master mute cancels speech and releases duck, but keeps Spoken guide preference ON
  audioArbiter.setMuted(true);
  assert.equal(voice.isOn(), true, 'master mute must not turn off Spoken guide preference');
  assert.equal(audioArbiter.getSoundscapeDuckFactor(), 1);
  audioArbiter.setMuted(false);
  assert.equal(voice.isOn(), true);

  // Explicit arbiter stopChannel cancels speech AND turns Spoken guide preference OFF
  autoFinishSpeech = false;
  voice.tick({
    elapsedSec: 10,
    remainingSec: 170,
    cycle: 1,
    phase: 'Inhale',
    phaseChanged: true,
    cycleSec: 10,
    phaseSec: 4.2,
    heart: { measured: false, settling: false, lost: false, zone: null }
  });
  await flushAudio();
  assert.equal(audioArbiter.isActive('session-voice'), true);
  const stopsBefore = stopCount;
  audioArbiter.stopChannel('session-voice');
  assert.ok(stopCount > stopsBefore, 'stop callback should cancel own speech');
  assert.equal(voice.isOn(), false, 'stop callback must turn off Spoken guide when not muted');
  assert.equal(audioArbiter.getSoundscapeDuckFactor(), 1);

  voice.end();
  assert.equal(voice.getState().active, false);

  // Only cancels speech that this class started: external speech is left untouched
  autoFinishSpeech = false;
  sensoryCueEngine.speak('Sweep complete.', { interrupt: true, leadIn: false });
  await flushAudio();
  const stopsBeforeExternal = stopCount;
  voice.setOn(false);
  voice.end();
  assert.equal(stopCount, stopsBeforeExternal, 'must not cancel speech started by another caller');
  sensoryCueEngine.cancelSpeech();
});

test('heart zone lines rotate through every line in a zone before repeating', () => {
  const manyTips = Array.from({ length: 10 }, (_, i) => `Unique calm tip number ${i + 1}.`);
  const events = simulateSession({
    durationSec: 1200,
    voice: 'full',
    tips: manyTips,
    heartAt: () => ({ measured: true, settling: false, lost: false, zone: 'high' })
  });
  const heartLines = events
    .filter(e => e.kind === 'line' && isHeartLine(e.text, manyTips, SAMPLE_OPENING))
    .map(e => e.text);
  assert.ok(heartLines.length >= 5, `expected at least 5 high-zone lines, got ${heartLines.length}`);
  assert.equal(new Set(heartLines.slice(0, 4)).size, 4, 'first 4 high-zone lines must all differ');
  assert.equal(heartLines[4], heartLines[0], '5th line wraps back to 1st after all 4 were used');
});

test('once the tips are used up, slots lead one breath in words so closed eyes keep the pace', () => {
  const planner = new SV.VoicePlanner({ voice: 'some', tips: ['Only tip.'], opening: 'Hello.' });
  const said: { at: number; kind: string; text: string }[] = [];
  for (let cycle = 0; cycle < 57; cycle++) {
    for (const [phase, offset, phaseSec] of [['Inhale', 0, 4.2], ['Exhale', 4.2, 5.8]] as const) {
      const elapsedSec = cycle * 10 + offset;
      const u = planner.next({
        elapsedSec, remainingSec: 600 - elapsedSec, cycle, phase, phaseChanged: true, cycleSec: 10, phaseSec, speaking: false,
        heart: { measured: false, settling: false, lost: false, zone: null }
      });
      if (u) said.push({ at: elapsedSec, kind: u.kind, text: u.text });
    }
  }
  const afterTip = said.filter(u => u.at >= 140);
  assert.deepEqual(afterTip.slice(0, 4).map(u => [u.at, u.text]), [
    [140, 'Breathe in'],
    [144.2, 'Breathe out'],
    [220, 'Breathe in'],
    [224.2, 'Breathe out']
  ]);
  assert.ok(afterTip.every(u => u.kind === 'word'));
});

test('hush keeps the voice silent through a goal moment, and the line is said on a later breath', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const voice = new SV.SessionVoice();
  voice.setOn(true);
  voice.begin({ title: null, voice: 'full', tips: SAMPLE_TIPS, opening: SAMPLE_OPENING });
  const inhale = {
    elapsedSec: 0,
    remainingSec: 180,
    cycle: 0,
    phase: 'Inhale' as BreathPhase,
    phaseChanged: true,
    cycleSec: 10,
    phaseSec: 4.2,
    heart: { measured: false, settling: false, lost: false, zone: null }
  };
  voice.hush(8000);
  assert.equal(voice.tick(inhale), null);
  t.mock.timers.tick(8001);
  assert.equal(voice.tick(inhale)?.text, SAMPLE_OPENING);
  voice.setOn(false);
});

test('"Three more breaths." is dropped once it would no longer be true', () => {
  const planner = new SV.VoicePlanner({ voice: 'full', tips: [], opening: SAMPLE_OPENING });
  const at = (remainingSec: number, cycle: number, speaking: boolean) =>
    planner.next({
      elapsedSec: 180 - remainingSec,
      remainingSec,
      cycle,
      phase: 'Inhale',
      phaseChanged: true,
      cycleSec: 10,
      phaseSec: 4.2,
      speaking,
      heart: { measured: false, settling: false, lost: false, zone: null }
    });
  assert.equal(at(29.9, 15, true), null);
  assert.equal(at(19.9, 16, false), null);
  assert.equal(at(9.9, 17, false), null);
});
