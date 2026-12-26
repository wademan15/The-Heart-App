import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CircleLink,
  type CircleTransport,
  type CircleTransportHandlers,
  type SelfFrame
} from '../services/circleLink.ts';
import { computeDyadicSync } from '../services/dyadicSync.ts';
import { isRealHardwareDyad } from '../services/dyadic_syncDsp.ts';
import { liveSessionGate } from '../services/liveSessionGate.ts';

const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

/** Virtual time and an in-memory network with one-way latency. */
class World {
  t = 1_800_000_000_000;
  sent = 0;
  relayOpen = true;
  private queue: Array<{ at: number; run: () => void }> = [];
  private rooms = new Map<string, Map<string, CircleTransportHandlers>>();
  private ids = 0;
  readonly latencyMs: number;
  constructor(latencyMs = 80) {
    this.latencyMs = latencyMs;
  }

  later(ms: number, run: () => void) {
    this.queue.push({ at: this.t + ms, run });
  }

  async advance(ms: number) {
    const end = this.t + ms;
    await settle();
    for (;;) {
      const next = this.queue.filter(e => e.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.queue.splice(this.queue.indexOf(next), 1);
      this.t = next.at;
      next.run();
      await settle();
    }
    this.t = end;
  }

  connect = async (code: string, handlers: CircleTransportHandlers): Promise<CircleTransport> => {
    const id = `peer${++this.ids}`;
    const room = this.rooms.get(code) ?? new Map<string, CircleTransportHandlers>();
    this.rooms.set(code, room);
    for (const [otherId, other] of room) {
      this.later(this.latencyMs, () => {
        other.onJoin(id);
        handlers.onJoin(otherId);
      });
    }
    room.set(id, handlers);
    const wire = <T>(x: T): T => JSON.parse(JSON.stringify(x));
    const send = (to: string, deliver: (h: CircleTransportHandlers) => void) => {
      this.sent++;
      this.later(this.latencyMs, () => {
        const h = room.get(to);
        if (h) deliver(h);
      });
    };
    const others = () => [...room.keys()].filter(k => k !== id);
    return {
      sendState: (s, to) => (to ? [to] : others()).forEach(o => send(o, h => h.onState(id, wire(s)))),
      sendBeats: b => others().forEach(o => send(o, h => h.onBeats(id, wire(b)))),
      request: (to, req) =>
        new Promise(resolve =>
          send(to, h => {
            const reply = h.onRequest(id, wire(req));
            this.later(this.latencyMs, () => resolve(wire(reply)));
          })
        ),
      relayOpen: () => this.relayOpen,
      leave: () => {
        room.delete(id);
        others().forEach(o => room.get(o)?.onLeave(id));
      }
    };
  };

  /** Handlers of everyone in the room, for sending raw junk. */
  handlers(code: string) {
    return [...this.rooms.get(code)!.entries()];
  }
}

class Device {
  readonly link: CircleLink;
  private rr: readonly number[] = [];
  private running = true;
  readonly world: World;
  readonly offsetMs: number;
  readonly source: SelfFrame['source'];
  constructor(world: World, offsetMs: number, source: SelfFrame['source'] = 'strap') {
    this.world = world;
    this.offsetMs = offsetMs;
    this.source = source;
    this.link = new CircleLink({
      createTransport: world.connect,
      now: () => world.t + offsetMs,
      wallNow: () => world.t + offsetMs,
      autoTick: false
    });
    const tick = () => {
      this.link.tick();
      world.later(1000, tick);
    };
    world.later(1000, tick);
  }

  /** Beats whose rate follows world time, as a chest strap would send them. */
  beat(rate: (sec: number) => number) {
    const next = () => {
      if (!this.running) return;
      const ms = 60000 / rate(this.world.t / 1000);
      this.world.later(ms, () => {
        if (!this.running) return;
        this.rr = [...this.rr, ms].slice(-1500);
        this.publish();
        next();
      });
    };
    next();
  }
  publish() {
    this.link.publishSelf({
      source: this.source,
      bpm: 64,
      coherence01: 0.5,
      rrIntervals: this.rr,
      lastBeatWallMs: this.world.t + this.offsetMs
    });
  }
  silence() {
    this.running = false;
  }
  get beats() {
    return this.rr;
  }
  get partner() {
    return this.link.getSnapshot().members[0];
  }
}

const wave = (phase = 0, mean = 64) => (t: number) => mean + 6 * Math.sin(2 * Math.PI * 0.1 * t + phase);

test('nothing leaves the device before joining or after leaving', async () => {
  const w = new World();
  const a = new Device(w, 0);
  a.beat(wave());
  await w.advance(5000);
  assert.equal(w.sent, 0);
  assert.equal(a.link.getSnapshot().status, 'off');

  const b = new Device(w, 0);
  b.beat(wave());
  const code = a.link.create();
  assert.equal(liveSessionGate.isLive(), true);
  assert.equal(b.link.join(code), true);
  await w.advance(5000);
  assert.ok(w.sent > 0);

  a.link.leave();
  assert.equal(liveSessionGate.isLive(), false);
  await w.advance(200);
  assert.equal(b.link.getSnapshot().members.length, 0);
  const before = w.sent;
  await w.advance(10_000);
  assert.equal(w.sent, before);
});

test('across 80 ms and a 5 s clock offset: exact beats, beat time within 60 ms, deep sync', async () => {
  const w = new World(80);
  const a = new Device(w, 0);
  const b = new Device(w, 5000);
  a.beat(wave());
  b.beat(wave(0, 70));
  await w.advance(90_000);
  b.link.join(a.link.create());
  await w.advance(3000);

  assert.equal(b.link.getSnapshot().status, 'linked');
  const seen = b.partner.rr;
  assert.ok(seen.length > 90, 'the past beats arrive on joining, so the window does not start empty');
  await w.advance(20_000);
  const mirrored = b.partner.rr;
  const sentRr = a.beats.slice(-mirrored.length - 1);
  assert.ok(
    mirrored.every((v, i) => v === sentRr[i + 1]) || mirrored.every((v, i) => v === sentRr[i]),
    'RR values are identical'
  );

  // A's true last beat on B's clock
  a.silence();
  await w.advance(200);
  const truth = b.partner.lastBeatAt;
  const aBeatWorld = (a.link as unknown as { self: { lastBeatAt: number } }).self.lastBeatAt;
  assert.ok(Math.abs(truth - (aBeatWorld + 5000)) <= 60, `error ${truth - (aBeatWorld + 5000)} ms`);
  assert.ok(b.partner.clockErrorMs! <= 80);
  assert.equal(b.partner.rttMs, 160);

  const m = computeDyadicSync(b.beats.slice(), b.partner.rr.slice(), {
    endTimeA: (b.link as unknown as { self: { lastBeatAt: number } }).self.lastBeatAt,
    endTimeB: b.partner.lastBeatAt
  });
  assert.equal(m.state, 'DEEP_SYNC');
  assert.equal(b.link.getSnapshot().pair.ready, true);
  assert.ok(b.link.getCircleSyncForVisuals().pairPlv > 0.8);
});

test('8 seconds of silence marks the member stale and blanks the numbers', async () => {
  const w = new World();
  const a = new Device(w, 0);
  const b = new Device(w, -3000);
  a.beat(wave());
  b.beat(wave());
  await w.advance(80_000);
  b.link.join(a.link.create());
  await w.advance(3000);
  assert.equal(b.partner.live, true);
  assert.equal(b.partner.bpm, 64);
  a.silence();
  await w.advance(9500);
  assert.equal(b.partner.live, false);
  assert.equal(b.partner.bpm, 0);
  assert.equal(b.link.getSnapshot().pair.ready, false);
  assert.deepEqual(b.link.getCircleSyncForVisuals(), { pairPlv: 0, groupSync: 0, liveMembers: 0 });
});

test('a demo heart is marked as one and cannot be saved or drive the visuals', async () => {
  const w = new World();
  const a = new Device(w, 0, 'demo');
  const b = new Device(w, 0);
  a.beat(wave());
  b.beat(wave());
  await w.advance(80_000);
  b.link.join(a.link.create());
  await w.advance(3000);
  assert.equal(b.partner.source, 'demo');
  assert.equal(b.link.getSnapshot().circle.ready, false);
  assert.equal(b.link.getCircleSyncForVisuals().pairPlv, 0);
  assert.equal(
    isRealHardwareDyad({
      isConnected: true,
      isSimulating: false,
      partnerSource: 'REMOTE_PEER',
      bleStatus: 'IDLE',
      subjectABeatCount: 90,
      remotePartnerSource: b.partner.source,
      remotePartnerLive: b.partner.live
    }),
    false
  );
});

test('malformed, oversized and replayed messages change nothing', async () => {
  const w = new World();
  const a = new Device(w, 0);
  const b = new Device(w, 0);
  a.beat(wave());
  b.beat(wave());
  await w.advance(30_000);
  const code = a.link.create();
  b.link.join(code);
  await w.advance(2000);
  a.silence();
  await w.advance(200);
  const [[aId], [, bHandlers]] = w.handlers(code);
  const before = b.partner.rr;
  const good = { v: 1, stream: 1e9, seq: 0, source: 'strap', lastBeatAt: w.t, rr: [800] };
  for (const junk of [null, 'x', 42, {}, { ...good, rr: [NaN] }, { ...good, rr: Array(500).fill(800) }]) {
    bHandlers.onBeats(aId, junk);
    bHandlers.onState(aId, junk);
    bHandlers.onRequest(aId, junk);
  }
  bHandlers.onBeats(aId, { ...good, stream: 0 });
  bHandlers.onBeats('stranger', good);
  assert.equal(b.partner.rr, before);
});

test('a strap that drops out and returns does not glue old and new beats together', async () => {
  const w = new World();
  const a = new Device(w, 0);
  const b = new Device(w, 0);
  a.beat(wave());
  b.beat(wave());
  await w.advance(30_000);
  b.link.join(a.link.create());
  await w.advance(3000);
  const long = b.partner.rr.length;
  a.silence();
  await w.advance(6000);
  (a as unknown as { running: boolean }).running = true;
  a.beat(wave());
  await w.advance(4000);
  assert.ok(b.partner.rr.length < 6 && long > 25, `${long} beats, then ${b.partner.rr.length}`);
});

test('three straps give one circle number, and the partner can be chosen', async () => {
  const w = new World();
  const devices = [new Device(w, 0), new Device(w, 2500), new Device(w, -40_000)];
  devices.forEach((d, i) => d.beat(wave(0, 60 + i * 5)));
  await w.advance(80_000);
  const code = devices[0].link.create();
  devices[1].link.join(code);
  devices[2].link.join(code);
  await w.advance(4000);
  for (const d of devices) {
    const s = d.link.getSnapshot();
    assert.equal(s.members.length, 2);
    assert.equal(s.circle.ready, true);
    assert.equal(s.circle.members, 3);
    assert.ok(s.circle.r > 0.95, `R ${s.circle.r}`);
  }
  const other = devices[0].link.getSnapshot().members[1].id;
  devices[0].link.choosePartner(other);
  assert.equal(devices[0].link.getSnapshot().partnerId, other);
});

test('status words follow the transport: finding, unreachable, back to finding', async () => {
  const w = new World();
  const a = new Device(w, 0);
  a.link.create();
  assert.equal(a.link.getSnapshot().status, 'finding');
  w.relayOpen = false;
  await w.advance(6000);
  assert.equal(a.link.getSnapshot().status, 'finding');
  await w.advance(4000);
  assert.equal(a.link.getSnapshot().status, 'unreachable');
  w.relayOpen = true;
  await w.advance(1500);
  assert.equal(a.link.getSnapshot().status, 'finding');
  assert.equal(a.link.join('not a code'), false);
  a.link.leave();
  assert.equal(a.link.getSnapshot().status, 'off');
});
