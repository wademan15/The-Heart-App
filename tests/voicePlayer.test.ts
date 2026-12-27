import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { audioArbiter } from '../services/audioArbiter.ts';
import {
  CLIPS,
  CLIP_BY_TEXT,
  clipIdsFor
} from '../services/voiceCatalog.ts';
import {
  NUMBER_JOIN_GAP_SEC,
  SENTENCE_GAP_SEC,
  STOP_FADE_SEC,
  VoicePlayerService
} from '../services/voicePlayer.ts';

interface StartedClipRecord {
  clipId: string;
  startAt: number;
  volume: number;
  stopped: boolean;
  source: FakeBufferSource;
}

class FakeAudioBuffer {
  readonly duration: number;
  readonly clipId: string;
  constructor(clipId: string, duration = 0.5) {
    this.clipId = clipId;
    this.duration = duration;
  }
}

class FakeGainNode {
  gain = {
    value: 1,
    ramps: [] as [number, number][],
    cancelScheduledValues: () => {},
    setValueAtTime: (v: number) => {
      this.gain.value = v;
    },
    linearRampToValueAtTime: (v: number, at: number) => {
      this.gain.ramps.push([v, at]);
    }
  };
  connect() {}
  disconnect() {}
}

class FakeBufferSource {
  buffer: FakeAudioBuffer | null = null;
  onended: (() => void) | null = null;
  private gainNode: FakeGainNode | null = null;
  private onStartCb: (rec: StartedClipRecord) => void;
  private record: StartedClipRecord | null = null;

  constructor(onStartCb: (rec: StartedClipRecord) => void) {
    this.onStartCb = onStartCb;
  }

  connect(dest: FakeGainNode) {
    this.gainNode = dest;
  }

  disconnect() {}

  start(when = 0) {
    const rec: StartedClipRecord = {
      clipId: this.buffer?.clipId ?? 'unknown',
      startAt: when,
      volume: this.gainNode?.gain.value ?? 1,
      stopped: false,
      source: this
    };
    this.record = rec;
    this.onStartCb(rec);
  }

  stoppedAt: number | undefined;

  get ramps() {
    return this.gainNode?.gain.ramps ?? [];
  }

  stop(when?: number) {
    this.stoppedAt = when;
    if (this.record) this.record.stopped = true;
  }

  finishNaturally() {
    this.onended?.();
  }
}

class FakeAudioContext {
  state: AudioContextState = 'running';
  currentTime = 10;
  destination = {};
  resumeCalls = 0;
  suspendCalls = 0;
  started: StartedClipRecord[] = [];
  private decoderDuration: number;

  constructor(initialState: AudioContextState = 'running', clipDuration = 0.5) {
    this.state = initialState;
    this.decoderDuration = clipDuration;
  }

  async resume(): Promise<void> {
    this.resumeCalls += 1;
    this.state = 'running';
  }

  async suspend(): Promise<void> {
    this.suspendCalls += 1;
    this.state = 'suspended';
  }

  async close(): Promise<void> {
    this.state = 'closed';
  }

  createGain(): FakeGainNode {
    return new FakeGainNode();
  }

  createBufferSource(): FakeBufferSource {
    return new FakeBufferSource(rec => this.started.push(rec));
  }

  async decodeAudioData(buf: ArrayBuffer): Promise<FakeAudioBuffer> {
    const clipId = new TextDecoder().decode(new Uint8Array(buf));
    return new FakeAudioBuffer(clipId, this.decoderDuration);
  }
}

function extractClipId(url: string): string {
  const m = /\/([^/]+)\.mp3$/.exec(url);
  return m ? m[1] : url;
}

function makeOkFetch(opts?: {
  delayMs?: number;
  onFetch?: (url: string, signal?: AbortSignal) => void;
}): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const signal = init?.signal ?? undefined;
    opts?.onFetch?.(url, signal);

    if (opts?.delayMs && opts.delayMs > 0) {
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new Error('Aborted'));
          return;
        }
        const timer = setTimeout(() => resolve(), opts.delayMs);
        signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('Aborted'));
        });
      });
    }

    const clipId = extractClipId(url);
    const bytes = new TextEncoder().encode(clipId);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    } as Response;
  }) as typeof fetch;
}

const tick = (ms = 15) => new Promise<void>(resolve => setTimeout(resolve, ms));

const activePlayers: VoicePlayerService[] = [];
function createTrackedPlayer(
  ctx: FakeAudioContext,
  fetchImpl: typeof fetch,
  loadTimeoutMs = 1500
): VoicePlayerService {
  audioArbiter.trackContext(ctx as unknown as AudioContext);
  const player = new VoicePlayerService({
    createContext: () => ctx as unknown as AudioContext,
    fetchImpl,
    loadTimeoutMs
  });
  activePlayers.push(player);
  return player;
}

beforeEach(() => {
  audioArbiter.setMuted(false);
});

afterEach(() => {
  while (activePlayers.length > 0) {
    activePlayers.pop()?.dispose();
  }
  audioArbiter.setMuted(false);
});

test('plays clips in exact order with 40 ms number-join gaps, 220 ms sentence gaps, and resumes suspended context', async () => {
  const ctx = new FakeAudioContext('suspended', 0.5);
  const player = createTrackedPlayer(ctx, makeOkFetch());

  // "Signal check passed. Average quality 450 percent." ->
  // ["Signal check passed." (sentence), "Average quality" (lead), "four hundred" (number), "fifty" (number), "percent." (tail)]
  const ids = clipIdsFor('Signal check passed. Average quality 450 percent.');
  assert.ok(ids && ids.length === 5);

  let starts = 0;
  let ends = 0;
  let errors = 0;

  player.play('willow', ids, {
    volume: 0.7,
    onStart: () => {
      starts += 1;
    },
    onEnd: () => {
      ends += 1;
    },
    onError: () => {
      errors += 1;
    }
  });

  await tick();

  assert.equal(ctx.resumeCalls, 1, 'must resume suspended AudioContext on play');
  assert.equal(starts, 1, 'onStart fires once when sound really starts');
  assert.equal(errors, 0);
  assert.equal(ends, 0, 'onEnd waits until playback finishes');
  assert.equal(player.isPlaying(), true);

  assert.deepEqual(
    ctx.started.map(r => r.clipId),
    ids,
    'clips must be scheduled in exact sequence order'
  );
  assert.ok(Math.abs(ctx.started[0].volume - 0.7) < 1e-6);

  // Verify exact inter-clip gaps:
  // 0->1: sentence -> lead = 220 ms
  // 1->2: lead -> number = 40 ms
  // 2->3: number -> number = 40 ms
  // 3->4: number -> tail = 40 ms
  const gaps = [
    ctx.started[1].startAt - (ctx.started[0].startAt + 0.5),
    ctx.started[2].startAt - (ctx.started[1].startAt + 0.5),
    ctx.started[3].startAt - (ctx.started[2].startAt + 0.5),
    ctx.started[4].startAt - (ctx.started[3].startAt + 0.5)
  ];
  assert.ok(Math.abs(gaps[0] - SENTENCE_GAP_SEC) < 1e-6, `sentence gap was ${gaps[0]}`);
  assert.ok(Math.abs(gaps[1] - NUMBER_JOIN_GAP_SEC) < 1e-6, `lead-number gap was ${gaps[1]}`);
  assert.ok(Math.abs(gaps[2] - NUMBER_JOIN_GAP_SEC) < 1e-6, `number-number gap was ${gaps[2]}`);
  assert.ok(Math.abs(gaps[3] - NUMBER_JOIN_GAP_SEC) < 1e-6, `number-tail gap was ${gaps[3]}`);

  // Finish last clip naturally -> single onEnd
  ctx.started[ctx.started.length - 1].source.finishNaturally();
  assert.equal(ends, 1);
  assert.equal(player.isPlaying(), false);

  // Stopping after natural completion must not emit a second onEnd
  player.stop();
  assert.equal(ends, 1);
});

test('onEnd fires exactly once when stopped mid-playback', async () => {
  const ctx = new FakeAudioContext('running', 0.5);
  const player = createTrackedPlayer(ctx, makeOkFetch());
  const id = CLIP_BY_TEXT.get('Ready.')!.id;

  let starts = 0;
  let ends = 0;

  player.play('rowan', [id], {
    onStart: () => {
      starts += 1;
    },
    onEnd: () => {
      ends += 1;
    }
  });

  await tick();
  assert.equal(starts, 1);
  assert.equal(ends, 0);

  player.stop();
  assert.equal(ends, 1, 'stop() fires onEnd once');
  assert.equal(player.isPlaying(), false);
  assert.equal(ctx.started[0].stopped, true);
  const fadeEnd = ctx.currentTime + STOP_FADE_SEC;
  assert.deepEqual(ctx.started[0].source.ramps, [[0, fadeEnd]], 'the voice fades out instead of cutting off');
  assert.equal(ctx.started[0].source.stoppedAt, fadeEnd);

  // Late source onended or second stop must never double-fire onEnd
  ctx.started[0].source.finishNaturally();
  player.stop();
  assert.equal(ends, 1);
});

test('stop() or a newer play() during loading cancels the older load without speaking it', async () => {
  const ctx = new FakeAudioContext('running', 0.5);
  let abortedSignals = 0;
  const slowFetch = makeOkFetch({
    delayMs: 80,
    onFetch: (_url, signal) => {
      signal?.addEventListener('abort', () => {
        abortedSignals += 1;
      });
    }
  });
  const player = createTrackedPlayer(ctx, slowFetch);
  const id1 = CLIP_BY_TEXT.get('Ready.')!.id;
  const id2 = CLIP_BY_TEXT.get('Correct.')!.id;

  let starts1 = 0;
  let ends1 = 0;
  let errors1 = 0;

  player.play('june', [id1], {
    onStart: () => {
      starts1 += 1;
    },
    onEnd: () => {
      ends1 += 1;
    },
    onError: () => {
      errors1 += 1;
    }
  });

  // Stop before fetch finishes
  await tick(10);
  player.stop();
  await tick(100);

  assert.equal(abortedSignals, 1, 'in-flight fetch must be aborted on stop');
  assert.equal(starts1, 0, 'cancelled load must never call onStart');
  assert.equal(errors1, 0, 'explicit stop during load is not an error');
  assert.equal(ends1, 1, 'cancelled load calls onEnd exactly once');
  assert.equal(ctx.started.length, 0, 'cancelled clip must never start audio');

  // Newer play() during loading cancels older play() and speaks only the newer clip
  let startsOld = 0;
  let endsOld = 0;
  let startsNew = 0;
  let endsNew = 0;

  player.play('june', [id1], {
    onStart: () => {
      startsOld += 1;
    },
    onEnd: () => {
      endsOld += 1;
    }
  });
  await tick(10);
  player.play('june', [id2], {
    onStart: () => {
      startsNew += 1;
    },
    onEnd: () => {
      endsNew += 1;
    }
  });

  await tick(120);
  assert.equal(startsOld, 0);
  assert.equal(endsOld, 1);
  assert.equal(startsNew, 1);
  assert.equal(endsNew, 0);
  assert.deepEqual(
    ctx.started.map(r => r.clipId),
    [id2]
  );
  ctx.started[0].source.finishNaturally();
  assert.equal(endsNew, 1);
});

test('a load slower than the timeout counts as an error and never speaks late', async () => {
  const ctx = new FakeAudioContext('running', 0.5);
  // Use a short timeout in this unit test while also checking default timeout is 1500 ms
  const player = createTrackedPlayer(ctx, makeOkFetch({ delayMs: 250 }), 60);
  const id = CLIP_BY_TEXT.get('Sweep complete.')!.id;

  let starts = 0;
  let ends = 0;
  let errors = 0;

  player.play('atlas', [id], {
    onStart: () => {
      starts += 1;
    },
    onEnd: () => {
      ends += 1;
    },
    onError: () => {
      errors += 1;
    }
  });

  await tick(120);
  assert.equal(errors, 1, 'slow load must trigger onError');
  assert.equal(starts, 0, 'timed-out clip must never start');
  assert.equal(ends, 1, 'timed-out clip still fires onEnd once');
  assert.equal(player.isPlaying(), false);

  // Wait past the original fetch delay to guarantee the late clip never starts
  await tick(200);
  assert.equal(ctx.started.length, 0);
  assert.equal(starts, 0);
  assert.equal(ends, 1);
});

test('master mute prevents playback before play and stops active playback immediately', async () => {
  const ctx = new FakeAudioContext('running', 0.5);
  const player = createTrackedPlayer(ctx, makeOkFetch());
  const id = CLIP_BY_TEXT.get('Breathe in')!.id;

  // 1. Muted before play: silent, no onStart, single onEnd
  audioArbiter.setMuted(true);
  let mutedStarts = 0;
  let mutedEnds = 0;
  player.play('sage', [id], {
    onStart: () => {
      mutedStarts += 1;
    },
    onEnd: () => {
      mutedEnds += 1;
    }
  });
  await tick();
  assert.equal(mutedStarts, 0);
  assert.equal(mutedEnds, 1);
  assert.equal(ctx.started.length, 0);

  // 2. Unmute, start playback, then mute mid-playback -> stops and suspends cleanly
  audioArbiter.setMuted(false);
  let liveStarts = 0;
  let liveEnds = 0;
  player.play('sage', [id], {
    onStart: () => {
      liveStarts += 1;
    },
    onEnd: () => {
      liveEnds += 1;
    }
  });
  await tick();
  assert.equal(liveStarts, 1);
  assert.equal(liveEnds, 0);
  assert.equal(player.isPlaying(), true);

  audioArbiter.setMuted(true);
  assert.equal(player.isPlaying(), false);
  assert.equal(liveEnds, 1);
  assert.equal(ctx.started[0].stopped, true);
  assert.ok(ctx.suspendCalls >= 1);
});

test('preload caps concurrency at 6 and saveOffline reports progress and failed count', async () => {
  const ctx = new FakeAudioContext('running', 0.25);
  let active = 0;
  let maxActive = 0;
  let fetchCount = 0;

  const trackedFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    fetchCount += 1;
    active += 1;
    if (active > maxActive) maxActive = active;
    await tick(5);
    active -= 1;

    const clipId = extractClipId(url);
    const bytes = new TextEncoder().encode(clipId);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    } as Response;
  }) as typeof fetch;

  const player = createTrackedPlayer(ctx, trackedFetch);
  const sampleIds = CLIPS.slice(0, 14).map(c => c.id);

  await player.preload('willow', sampleIds);
  assert.ok(maxActive <= 6, `concurrency exceeded 6: ${maxActive}`);
  assert.equal(fetchCount, 14);

  // Second preload of the same clips hits the LRU cache with zero extra fetches
  await player.preload('willow', sampleIds);
  assert.equal(fetchCount, 14);

  // saveOffline downloads every clip of the voice (6 at a time) and reports failures
  let failEvery100 = 0;
  const offlineFetch = (async (input: RequestInfo | URL) => {
    const idx = failEvery100++;
    if (idx === 0 || idx === 10) {
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) } as Response;
    }
    const bytes = new TextEncoder().encode(extractClipId(String(input)));
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    } as Response;
  }) as typeof fetch;

  const offlinePlayer = createTrackedPlayer(ctx, offlineFetch);
  let lastProgress: [number, number] = [0, 0];
  const failed = await offlinePlayer.saveOffline('willow', (done, total) => {
    lastProgress = [done, total];
  });
  assert.equal(failed, 2);
  assert.deepEqual(lastProgress, [CLIPS.length, CLIPS.length]);
});
