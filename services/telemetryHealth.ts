/**
 * Telemetry Health Bus
 * Lightweight store fed directly by the BLE Heart Rate Measurement (0x2A37) parser.
 * Tracks strap skin-contact status (flags bits 1–2), HRM packet cadence, and
 * real R–R beat arrivals so the Hardware Telemetry module can show measured
 * transport health without extra App-level wiring.
 */

export type ContactStatus = 'good' | 'poor' | 'unsupported' | 'unknown';

export interface TelemetryHealthSnapshot {
  contact: ContactStatus;
  /** Timestamp (ms) of the last HRM packet received, 0 if none */
  lastPacketAt: number;
  /** Timestamp (ms) of the last packet that carried at least one valid R–R interval */
  lastRrAt: number;
  /** HRM notifications received in the last 1 s window */
  hrmPacketsPerSec: number;
  /** Valid R–R beats received in the last 60 s */
  beatsLast60s: number;
  /** R–R intervals rejected by the sanitizer as out-of-range in the last 60 s */
  rejectedLast60s: number;
}

type Listener = (snap: TelemetryHealthSnapshot) => void;

const WINDOW_MS = 60_000;

class TelemetryHealthBus {
  private contact: ContactStatus = 'unknown';
  private lastPacketAt = 0;
  private lastRrAt = 0;
  private packetTimes: number[] = [];
  private beatTimes: number[] = [];
  private rejectTimes: number[] = [];
  private listeners = new Set<Listener>();

  /** Decode contact flags from a raw 0x2A37 flags byte. */
  static decodeContact(flags: number): ContactStatus {
    const supported = (flags & 0x04) !== 0;
    if (!supported) return 'unsupported';
    return (flags & 0x02) !== 0 ? 'good' : 'poor';
  }

  notePacket(flags: number, validRr: number, rejectedRr: number, now: number = Date.now()): void {
    this.contact = TelemetryHealthBus.decodeContact(flags);
    this.lastPacketAt = now;
    this.packetTimes.push(now);
    for (let i = 0; i < validRr; i++) this.beatTimes.push(now);
    for (let i = 0; i < rejectedRr; i++) this.rejectTimes.push(now);
    if (validRr > 0) this.lastRrAt = now;
    this.prune(now);
    this.emit();
  }

  reset(): void {
    this.contact = 'unknown';
    this.lastPacketAt = 0;
    this.lastRrAt = 0;
    this.packetTimes = [];
    this.beatTimes = [];
    this.rejectTimes = [];
    this.emit();
  }

  getSnapshot(now: number = Date.now()): TelemetryHealthSnapshot {
    this.prune(now);
    let pps = 0;
    for (let i = this.packetTimes.length - 1; i >= 0 && now - this.packetTimes[i] <= 1000; i--) pps++;
    return {
      contact: this.contact,
      lastPacketAt: this.lastPacketAt,
      lastRrAt: this.lastRrAt,
      hrmPacketsPerSec: pps,
      beatsLast60s: this.beatTimes.length,
      rejectedLast60s: this.rejectTimes.length
    };
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private prune(now: number): void {
    const cutoff = now - WINDOW_MS;
    const trim = (arr: number[]) => {
      let k = 0;
      while (k < arr.length && arr[k] < cutoff) k++;
      if (k > 0) arr.splice(0, k);
    };
    trim(this.packetTimes);
    trim(this.beatTimes);
    trim(this.rejectTimes);
  }

  private emit(): void {
    if (this.listeners.size === 0) return;
    const snap = this.getSnapshot();
    this.listeners.forEach(fn => fn(snap));
  }
}

export const telemetryHealth = new TelemetryHealthBus();
export const decodeHrmContact = TelemetryHealthBus.decodeContact;
