import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { HeartLink } from '../services/heartLink.ts';
import type { HeartLinkOptions, HeartLinkStatus } from '../services/heartLink.ts';
import { GattQueue, LinkLostError, LinkSession } from '../services/gattLink.ts';
import {
  POLAR_PMD_SERVICE,
  POLAR_PMD_CP,
  POLAR_PMD_DATA,
  buildStartCommandFromSettings
} from '../services/polarPmd.ts';

const tick = (ms = 0) => new Promise<void>(r => setTimeout(r, ms));

/** Waits for a condition instead of a guessed time, so a busy computer only makes the test slower. */
async function until(what: string, ready: () => boolean, limitMs = 5000) {
  const end = Date.now() + limitMs;
  while (!ready()) {
    assert.ok(Date.now() < end, `timed out waiting for: ${what}`);
    await tick(5);
  }
}

/** A failed test must not leave its search running: that keeps the whole run from ending. */
const openLinks = new Set<HeartLink>();
afterEach(() => {
  openLinks.forEach(link => link.disconnect());
  openLinks.clear();
});

class Emitter {
  listeners: Record<string, Set<(ev: any) => void>> = {};
  addEventListener(type: string, fn: (ev: any) => void) {
    (this.listeners[type] ||= new Set()).add(fn);
  }
  removeEventListener(type: string, fn: (ev: any) => void) {
    this.listeners[type]?.delete(fn);
  }
  emit(type: string, ev: any = {}) {
    for (const fn of [...(this.listeners[type] || [])]) fn(ev);
  }
  count(type: string) {
    return this.listeners[type]?.size || 0;
  }
}

interface StrapOptions {
  /** Drop the link when the ECG start command is written, for the first N connections. */
  dropOnEcgStart?: number;
  /** Drop the link when the ACC start command is written, for the first N connections. */
  dropOnAccStart?: number;
  pmd?: boolean;
  /** The strap still holds an ECG stream from an earlier link: start answers "already in state" until stopped. */
  staleEcg?: boolean;
  /** Accept the first N ECG starts but send no data until the stream is stopped and started again. */
  silentEcgStarts?: number;
  /** Reject 200 Hz ACC with invalid sample rate (0x08) to verify 50 Hz fallback. */
  rejectAcc200Hz?: boolean;
  /** Battery characteristic only supports read (notify: false). */
  batteryReadOnly?: boolean;
  opDelayMs?: number;
}

/**
 * Fake H10. Like a real Web Bluetooth device it rejects any GATT operation
 * started while another is pending ("GATT operation already in progress").
 */
class FakeStrap extends Emitter {
  name = 'Polar H10 TEST';
  connected = false;
  connections = 0;
  busy = false;
  overlaps = 0;
  writes: number[][] = [];
  gatt: any;
  opt: StrapOptions;
  private epoch = 0;
  private streams: ReturnType<typeof setInterval>[] = [];

  constructor(opt: StrapOptions = {}) {
    super();
    this.opt = { pmd: true, opDelayMs: 2, ...opt };
    this.gatt = {
      connect: () => this.connect(),
      disconnect: () => this.drop(),
      get connected() {
        return false;
      }
    };
    Object.defineProperty(this.gatt, 'connected', { get: () => this.connected });
  }

  private async op<T>(epoch: number | null, fn: () => T): Promise<T> {
    if (this.busy) {
      this.overlaps++;
      throw new Error('GATT operation already in progress.');
    }
    this.busy = true;
    try {
      await tick(this.opt.opDelayMs);
      if (epoch !== null && (!this.connected || epoch !== this.epoch)) {
        throw new Error('GATT Server is disconnected. Cannot perform GATT operations.');
      }
      return fn();
    } finally {
      this.busy = false;
    }
  }

  drop() {
    if (!this.connected) return;
    this.connected = false;
    this.streams.forEach(clearInterval);
    this.streams = [];
    setTimeout(() => this.emit('gattserverdisconnected'), 0);
  }

  private connect() {
    return this.op(null, () => {
      this.connected = true;
      this.connections++;
      const epoch = ++this.epoch;
      const connection = this.connections;
      return this.makeServer(epoch, connection);
    });
  }

  private makeChar(epoch: number, onWrite?: (bytes: number[], self: Emitter) => void) {
    const char: any = new Emitter();
    char.startNotifications = () => this.op(epoch, () => char);
    char.stopNotifications = () => this.op(epoch, () => char);
    char.readValue = () => this.op(epoch, () => new DataView(new Uint8Array([87, 0]).buffer));
    char.writeValueWithResponse = (data: Uint8Array) =>
      this.op(epoch, () => {
        const bytes = [...data];
        this.writes.push(bytes);
        onWrite?.(bytes, char);
      });
    return char;
  }

  private makeServer(epoch: number, connection: number) {
    const self = this;
    const hr = this.makeChar(epoch);
    const battery = this.makeChar(epoch);
    if (this.opt.batteryReadOnly) {
      battery.properties = { read: true, notify: false };
      battery.startNotifications = () => {
        throw new Error('NotSupportedError: battery notify not supported');
      };
    }
    const data = this.makeChar(epoch);
    const cp = this.makeChar(epoch, (bytes, cpChar) => {
      if (bytes[0] === 0x01) {
        setTimeout(() => {
          const view = new DataView(new Uint8Array([0xf0, 0x01, bytes[1], 0x00, 0x00]).buffer);
          cpChar.emit('characteristicvaluechanged', { target: { value: view } });
        }, 1);
        return;
      }
      const reply = (op: number, code: number) =>
        setTimeout(() => {
          if (!self.connected || epoch !== self.epoch) return;
          const view = new DataView(new Uint8Array([0xf0, op, bytes[1], code]).buffer);
          cpChar.emit('characteristicvaluechanged', { target: { value: view } });
        }, 1);
      if (bytes[0] === 0x03) {
        if (bytes[1] === 0x00) this.opt.staleEcg = false;
        return reply(0x03, 0x00);
      }
      if (bytes[0] !== 0x02) return;
      const type = bytes[1];
      if (type === 0x00 && this.opt.staleEcg) return reply(0x02, 0x06);
      if (type === 0x00 && (this.opt.silentEcgStarts || 0) > 0) {
        this.opt.silentEcgStarts!--;
        return reply(0x02, 0x00);
      }
      if (type === 0x00 && connection <= (this.opt.dropOnEcgStart || 0)) return this.drop();
      if (type === 0x02 && connection <= (this.opt.dropOnAccStart || 0)) return this.drop();
      if (type === 0x02 && this.opt.rejectAcc200Hz && bytes[4] === 0xc8 && bytes[5] === 0x00) {
        return reply(0x02, 0x08); // invalid sample rate -> client should retry at 50 Hz
      }
      setTimeout(() => {
        if (!self.connected || epoch !== self.epoch) return;
        const view = new DataView(new Uint8Array([0xf0, 0x02, type, 0x00]).buffer);
        cpChar.emit('characteristicvaluechanged', { target: { value: view } });
        const packet = new Uint8Array(type === 0x00 ? 10 + 6 : 10 + 12);
        packet[0] = type;
        packet[9] = type === 0x00 ? 0x00 : 0x01;
        const send = () => data.emit('characteristicvaluechanged', { target: { value: new DataView(packet.buffer) } });
        send();
        self.streams.push(setInterval(send, 20));
      }, 2);
    });
    const services: Record<string, Record<string, any>> = {
      heart_rate: { heart_rate_measurement: hr },
      battery_service: { battery_level: battery }
    };
    if (this.opt.pmd) services[POLAR_PMD_SERVICE] = { [POLAR_PMD_CP]: cp, [POLAR_PMD_DATA]: data };
    const server: any = {
      get connected() {
        return self.connected && epoch === self.epoch;
      },
      getPrimaryService: (id: string) =>
        this.op(epoch, () => {
          const chars = services[id];
          if (!chars) {
            const e: any = new Error(`No Services matching UUID ${id} found in Device.`);
            e.name = 'NotFoundError';
            throw e;
          }
          return {
            getCharacteristic: (cid: string) => this.op(epoch, () => chars[cid])
          };
        })
    };
    return server;
  }
}

function harness(strap: FakeStrap, options: HeartLinkOptions = {}) {
  const statuses: HeartLinkStatus[] = [];
  let ecgSamples = 0;
  let accSamples = 0;
  let lastStats: any = null;
  const link = new HeartLink(
    {
      onHeartRate: () => {},
      onEcgBatch: s => {
        ecgSamples += s.length;
      },
      onAccBatch: s => {
        accSamples += s.length;
      },
      onPmdStats: s => {
        lastStats = s;
      },
      onStatus: s => statuses.push(s)
    },
    { backoffMs: [5, 5, 5, 5, 5], settleMs: 1, disconnectSettleMs: 5, rawProbationMs: 200, ...options }
  );
  openLinks.add(link);
  return {
    link,
    statuses,
    last: () => statuses[statuses.length - 1],
    stats: () => lastStats,
    ecg: () => ecgSamples,
    acc: () => accSamples
  };
}

test('GattQueue runs operations one at a time, in order', async () => {
  const q = new GattQueue();
  let active = 0;
  let maxActive = 0;
  const order: number[] = [];
  const job = (n: number) => async () => {
    active++;
    maxActive = Math.max(maxActive, active);
    await tick(3);
    order.push(n);
    active--;
    if (n === 2) throw new Error('boom');
    return n;
  };
  const results = await Promise.allSettled([q.run(job(1)), q.run(job(2)), q.run(job(3))]);
  assert.equal(maxActive, 1);
  assert.deepEqual(order, [1, 2, 3]);
  assert.equal(results[1].status, 'rejected');
  assert.equal(results[2].status, 'fulfilled');
});

test('LinkSession fails fast once killed and times out stalled operations', async () => {
  const s = new LinkSession(new GattQueue(), 20);
  s.setPhase('hr-notify');
  await assert.rejects(s.op(() => new Promise(() => {})), (e: any) => e instanceof LinkLostError && e.timedOut && e.phase === 'hr-notify');
  assert.equal(s.alive(), false);
  await assert.rejects(s.op(async () => 1), LinkLostError);
  await assert.rejects(s.wait(1), LinkLostError);
});

test('connects with heart rate, ECG and motion, with no overlapping GATT operations', async () => {
  const strap = new FakeStrap();
  const h = harness(strap);
  await h.link.connect(strap);
  assert.equal(h.last().state, 'connected');
  assert.equal(h.last().message, null);
  assert.equal(h.stats().pmdStatus, 'ok');
  assert.equal(strap.overlaps, 0);
  assert.equal(strap.connections, 1);
  await tick(50);
  assert.ok(h.ecg() > 0 && h.acc() > 0);
  h.link.disconnect();
  // The goodbye to the strap takes longer on a busy computer
  for (let waited = 0; strap.connected && waited < 2000; waited += 20) await tick(20);
  assert.equal(strap.connected, false);
});

test('a second connect call while connecting does not start a second attempt', async () => {
  const strap = new FakeStrap();
  const h = harness(strap);
  await Promise.all([h.link.connect(strap), h.link.connect(strap), h.link.connect(strap)]);
  assert.equal(strap.connections, 1);
  assert.equal(strap.overlaps, 0);
  assert.equal(strap.count('gattserverdisconnected'), 1);
  h.link.disconnect();
});

test('one drop at ECG start: a single retry chain reconnects and gets full streams', async () => {
  const strap = new FakeStrap({ dropOnEcgStart: 1 });
  const h = harness(strap);
  await h.link.connect(strap);
  assert.equal(h.last().state, 'connected');
  assert.equal(h.last().rawMode, 'full');
  assert.equal(strap.connections, 2);
  assert.equal(strap.overlaps, 0);
  await tick(60);
  assert.equal(strap.connections, 2, 'no stray reconnect chains keep running');
  h.link.disconnect();
});

test('link keeps dropping at ECG start: falls back to heart rate only and stays connected', async () => {
  const strap = new FakeStrap({ dropOnEcgStart: 99 });
  const h = harness(strap);
  await h.link.connect(strap);
  assert.equal(h.last().state, 'connected');
  assert.equal(h.last().rawMode, 'hr-only');
  assert.match(h.last().message || '', /Heart rate and RR are live.*paired/);
  assert.equal(strap.connections, 3, 'two raw attempts, then heart rate only');
  assert.equal(strap.overlaps, 0);
  const ecgStarts = strap.writes.filter(w => w[0] === 0x02 && w[1] === 0x00).length;
  assert.equal(ecgStarts, 2);
  await tick(80);
  assert.equal(strap.connected, true);
  assert.equal(strap.connections, 3);
  assert.equal(strap.count('gattserverdisconnected'), 1, 'disconnect listener attached once');
  h.link.disconnect();
});

test('drop at motion start: reconnects with ECG only', async () => {
  const strap = new FakeStrap({ dropOnAccStart: 99 });
  const h = harness(strap);
  await h.link.connect(strap);
  assert.equal(h.last().state, 'connected');
  assert.equal(h.last().rawMode, 'ecg-only');
  assert.equal(h.stats().ecgActive, true);
  assert.equal(h.stats().accActive, false);
  assert.equal(strap.connections, 2);
  assert.equal(strap.overlaps, 0);
  h.link.disconnect();
});

test('plain heart-rate strap without PMD connects quietly', async () => {
  const strap = new FakeStrap({ pmd: false });
  strap.name = 'HRM-Dual';
  const h = harness(strap);
  await h.link.connect(strap);
  assert.equal(h.last().state, 'connected');
  assert.equal(h.last().message, null);
  assert.equal(h.stats().pmdStatus, 'unavailable');
  h.link.disconnect();
});

test('unexpected drop while streaming reconnects once; user disconnect stops everything', async () => {
  const strap = new FakeStrap();
  const h = harness(strap);
  await h.link.connect(strap);
  await tick(250); // past raw probation: the drop is not blamed on raw streams
  strap.drop();
  await tick(900);
  assert.equal(h.last().state, 'connected');
  assert.equal(h.last().rawMode, 'full');
  assert.equal(strap.connections, 2);
  assert.equal(strap.overlaps, 0);
  assert.ok(h.statuses.some(s => s.state === 'reconnecting'));

  h.link.disconnect();
  await tick(60);
  assert.equal(h.last().state, 'idle');
  assert.equal(strap.connected, false);
  assert.equal(strap.connections, 2, 'no reconnect after a user disconnect');
});

/** Out of reach: every connect fails until `inReach` is true. */
function loseStrap(strap: FakeStrap) {
  const connect = strap.gatt.connect;
  const reach = { inReach: false, tries: 0 };
  strap.gatt.connect = async () => {
    reach.tries++;
    if (reach.inReach) return connect();
    throw new Error('Connection attempt failed.');
  };
  strap.drop();
  return reach;
}

test('a strap lost for longer than the quick retries comes back without a tap', async () => {
  const strap = new FakeStrap();
  const h = harness(strap, { lookEveryMs: 10, keepLookingMs: 5000, maxFlaps: 99 });
  await h.link.connect(strap);
  await tick(250);
  const reach = loseStrap(strap);
  await tick(300);
  assert.ok(reach.tries > 6, `${reach.tries} tries, past the quick ones`);
  assert.equal(h.last().state, 'reconnecting');
  assert.equal(h.statuses.filter(s => s.state === 'reconnecting').length, 1, 'said once, not with every try');

  const before = h.ecg();
  reach.inReach = true;
  for (let i = 0; i < 100 && h.ecg() === before; i++) await tick(20);
  h.link.disconnect();
  assert.ok(h.ecg() > before, 'the raw ECG runs again');
  assert.ok(h.statuses.slice(-3).some(s => s.state === 'connected'));
});

test('the search ends after its time, but not while a recording needs it', async () => {
  const strap = new FakeStrap();
  let recording = true;
  const h = harness(strap, { lookEveryMs: 10, keepLookingMs: 1, maxFlaps: 5, mustKeepLooking: () => recording });
  await h.link.connect(strap);
  await tick(250);
  const reach = loseStrap(strap);
  await until('more than 8 tries', () => reach.tries > 8);
  assert.equal(h.last().state, 'reconnecting');

  recording = false;
  await until('the search to end', () => h.last().state === 'failed');
  const tries = reach.tries;
  await tick(60);
  assert.equal(reach.tries, tries);
});

test('choosing the strap again during the slow search tries at once', async () => {
  const strap = new FakeStrap();
  const h = harness(strap, { lookEveryMs: 1000, maxFlaps: 99 });
  await h.link.connect(strap);
  await tick(250);
  const reach = loseStrap(strap);
  await tick(200);
  const tries = reach.tries;
  reach.inReach = true;
  await h.link.connect(strap);
  assert.equal(h.last().state, 'connected');
  assert.equal(reach.tries, tries + 1);
  assert.equal(strap.overlaps, 0);
  h.link.disconnect();
});

test('disconnecting ends the search at once', async () => {
  const strap = new FakeStrap();
  const h = harness(strap, { lookEveryMs: 10, maxFlaps: 99 });
  await h.link.connect(strap);
  await tick(250);
  const reach = loseStrap(strap);
  await tick(100);
  h.link.disconnect();
  const tries = reach.tries;
  await tick(60);
  assert.equal(h.last().state, 'idle');
  assert.ok(reach.tries <= tries + 1);
});

test('strap that never stays up gives up cleanly instead of looping forever', async () => {
  const strap = new FakeStrap();
  const realMakeServer = (strap as any).makeServer.bind(strap);
  (strap as any).makeServer = (epoch: number, connection: number) => {
    const server = realMakeServer(epoch, connection);
    setTimeout(() => strap.drop(), 1);
    return server;
  };
  const h = harness(strap);
  await h.link.connect(strap);
  assert.equal(h.last().state, 'failed');
  assert.equal(strap.connections, 6);
  assert.equal(strap.overlaps, 0);
  await tick(60);
  assert.equal(strap.connections, 6);
});

test('stream left running by an earlier link ("already in state") is stopped and restarted', async () => {
  const strap = new FakeStrap({ staleEcg: true });
  const h = harness(strap);
  await h.link.connect(strap);
  assert.equal(h.last().state, 'connected');
  assert.equal(h.stats().ecgActive, true);
  assert.equal(h.stats().pmdStatus, 'ok');
  assert.ok(strap.writes.some(w => w[0] === 0x03 && w[1] === 0x00), 'sent stop ECG');
  assert.equal(strap.overlaps, 0);
  h.link.disconnect();
});

test('start accepted but no data: stop and start again gets the stream', async () => {
  const strap = new FakeStrap({ silentEcgStarts: 1 });
  const h = harness(strap);
  await h.link.connect(strap);
  assert.equal(h.stats().ecgActive, true);
  assert.equal(strap.connections, 1);
  assert.equal(strap.overlaps, 0);
  h.link.disconnect();
});

test('user disconnect stops the raw streams before closing the link', async () => {
  const strap = new FakeStrap();
  const h = harness(strap);
  await h.link.connect(strap);
  strap.writes.length = 0;
  h.link.disconnect();
  assert.equal(h.last().state, 'idle');
  await tick(80);
  assert.deepEqual(strap.writes, [[0x03, 0x00], [0x03, 0x02]]);
  assert.equal(strap.connected, false);
  assert.equal(strap.overlaps, 0);
  assert.equal(strap.connections, 1, 'no reconnect after a user disconnect');
});

test('buildStartCommandFromSettings picks preferred strap-advertised values', () => {
  // Response: [0xF0, 0x01, 0x02(ACC), 0x00(OK), 0x00(more),
  //   type=0x00(rate), len=2, 50Hz(0x32,0x00), 200Hz(0xc8,0x00),
  //   type=0x01(res), len=1, 16bit(0x10,0x00),
  //   type=0x02(range), len=2, 2G(0x02,0x00), 8G(0x08,0x00)]
  const resp = new Uint8Array([
    0xf0, 0x01, 0x02, 0x00, 0x00,
    0x00, 0x02, 0x32, 0x00, 0xc8, 0x00,
    0x01, 0x01, 0x10, 0x00,
    0x02, 0x02, 0x02, 0x00, 0x08, 0x00
  ]);
  const built = buildStartCommandFromSettings(0x02, resp, { 0x00: 200, 0x01: 16, 0x02: 8 });
  assert.ok(built);
  assert.deepEqual([...built.cmd], [
    0x02, 0x02,
    0x00, 0x01, 0xc8, 0x00,
    0x01, 0x01, 0x10, 0x00,
    0x02, 0x01, 0x08, 0x00
  ]);
  assert.equal(built.chosen[0x00], 200);
});

test('ACC falls back to 50 Hz when 200 Hz is rejected with invalid sample rate', async () => {
  const strap = new FakeStrap({ rejectAcc200Hz: true });
  const h = harness(strap);
  await h.link.connect(strap);
  assert.equal(h.last().state, 'connected');
  assert.equal(h.stats().ecgActive, true);
  assert.equal(h.stats().accActive, true);
  assert.ok(strap.writes.some(w => w[0] === 0x02 && w[1] === 0x02 && w[4] === 0x32), 'retried ACC at 50 Hz');
  assert.equal(strap.overlaps, 0);
  h.link.disconnect();
});

test('read-only battery characteristic skips startNotifications without stalling', async () => {
  const strap = new FakeStrap({ batteryReadOnly: true });
  const h = harness(strap);
  await h.link.connect(strap);
  assert.equal(h.last().state, 'connected');
  assert.equal(h.stats().batteryLevel, 87);
  assert.equal(h.stats().ecgActive, true);
  assert.equal(strap.overlaps, 0);
  h.link.disconnect();
});

test('drop during combined ECG+ACC probation sheds ACC first so ECG survives', async () => {
  const strap = new FakeStrap();
  const h = harness(strap);
  try {
    await h.link.connect(strap);
    assert.equal(h.last().rawMode, 'full');
    // Drop immediately inside rawProbationMs (200 ms) while both ECG & ACC are running
    strap.drop();
    await tick(900);
    assert.equal(h.last().state, 'connected');
    assert.equal(h.last().rawMode, 'ecg-only');
    assert.equal(h.stats().ecgActive, true);
    assert.equal(h.stats().accActive, false);
    assert.equal(strap.overlaps, 0);
  } finally {
    h.link.disconnect();
  }
});

test('rapid disconnect followed by reconnect does not overlap GATT ops or break link', async () => {
  const strap = new FakeStrap();
  const h = harness(strap);
  await h.link.connect(strap);
  h.link.disconnect();
  // Immediately reconnect before graceful stopStreams finishes
  await h.link.connect(strap);
  assert.equal(h.last().state, 'connected');
  assert.equal(h.stats().ecgActive, true);
  assert.equal(strap.connected, true);
  assert.equal(strap.overlaps, 0);
  h.link.disconnect();
});

