/**
 * The phone camera as a heart source. Beats leave here as standard Bluetooth heart-rate packets,
 * so they enter the app through the same door as a strap's.
 */
import type { CameraBeat } from './cameraPulse.ts';
import type { HeartLinkState } from './heartLink.ts';

export type PhoneHeartKind = 'camera';

let liveKind: PhoneHeartKind | null = null;

/** Which phone sensor is feeding the instruments right now. Null for a strap, the demo or nothing. */
export const getPhoneHeartKind = (): PhoneHeartKind | null => liveKind;

export function getPhoneHeartLabel(technical = false): string | null {
  if (!liveKind) return null;
  return technical ? 'CAMERA PPG' : 'Fingertip camera';
}

/** Standard Heart Rate Measurement packet: flags, 8-bit rate, intervals in 1/1024 s. */
export function encodeHeartRatePacket(p: { bpm: number; rrMs: readonly number[] }): DataView {
  const view = new DataView(new ArrayBuffer(2 + p.rrMs.length * 2));
  view.setUint8(0, 0x10 | 0x06); // intervals present, contact supported and detected
  view.setUint8(1, Math.max(0, Math.min(255, Math.round(p.bpm))));
  p.rrMs.forEach((rr, i) => view.setUint16(2 + i * 2, Math.round((rr * 1024) / 1000), true));
  return view;
}

/** Every beat is delivered this long after it happened, so the spacing between beats is kept. */
export const PHONE_BEAT_DELAY_MS = 500;
const SETTLE_BEATS = 6;
const SETTLE_TOLERANCE = 0.3;
const PAUSE_AFTER_MS = 3000;

export type PhoneSourcePhase = 'idle' | 'settling' | 'live' | 'paused';

export interface PhoneSourceInputs {
  cameraOn: boolean;
  strapState: HeartLinkState;
  connected: boolean;
}

export interface PhoneSourceCallbacks {
  goLive: () => void;
  goIdle: () => void;
  stopCamera: () => void;
  deliver: (beatMs: number, packet: DataView) => void;
}

export interface CameraStrapAgreement {
  medianDiffMs: number;
  beats: number;
}

const strapOwns = (s: HeartLinkState) => s !== 'idle' && s !== 'failed';

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length === 0 ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Decides when the camera is the live sensor. Pure: the hook supplies time, inputs and callbacks. */
export class PhoneHeartController {
  private live = false;
  private sawConnected = false;
  private inputs: PhoneSourceInputs = { cameraOn: false, strapState: 'idle', connected: false };
  private lastBeatAt = 0;
  private recentRr: number[] = [];
  private readonly cb: PhoneSourceCallbacks;

  constructor(cb: PhoneSourceCallbacks) {
    this.cb = cb;
  }

  phase(nowMs: number): PhoneSourcePhase {
    if (!this.inputs.cameraOn) return 'idle';
    if (!this.live) return 'settling';
    return nowMs - this.lastBeatAt > PAUSE_AFTER_MS ? 'paused' : 'live';
  }

  isLive(): boolean {
    return this.live;
  }

  /** Accepted camera intervals, newest last. Kept while a strap is live so the two can be compared. */
  getRecentRr(): readonly number[] {
    return this.recentRr;
  }

  setInputs(next: PhoneSourceInputs): void {
    this.inputs = next;
    if (!next.cameraOn) {
      this.recentRr = [];
      if (this.live) {
        this.leave();
        // A strap that is taking over keeps the connection state it just set.
        if (!strapOwns(next.strapState)) this.cb.goIdle();
      }
      return;
    }
    if (!this.live) return;
    if (strapOwns(next.strapState)) {
      this.leave();
    } else if (next.connected) {
      this.sawConnected = true;
    } else if (this.sawConnected) {
      // Disconnected, demo or replay chosen elsewhere: the person is done with the camera.
      this.leave();
      this.cb.stopCamera();
    }
  }

  onBeat(beat: CameraBeat, quality: number): void {
    if (!this.inputs.cameraOn) return;
    if (beat.rrMs === null) {
      if (!this.live) this.recentRr = [];
      this.lastBeatAt = beat.tMs;
      return;
    }
    this.lastBeatAt = beat.tMs;
    this.recentRr.push(beat.rrMs);
    if (this.recentRr.length > 90) this.recentRr.shift();
    if (strapOwns(this.inputs.strapState)) return;

    if (!this.live) {
      const run = this.recentRr.slice(-(SETTLE_BEATS - 1)); // six beats make five intervals
      const mid = median(run);
      const steady =
        run.length === SETTLE_BEATS - 1 &&
        quality >= 0.6 &&
        run.every(rr => Math.abs(rr - mid) <= mid * SETTLE_TOLERANCE);
      if (!steady) return;
      this.live = true;
      this.sawConnected = false;
      liveKind = 'camera';
      this.cb.goLive();
    }
    const bpm = 60_000 / median(this.recentRr.slice(-8));
    this.cb.deliver(beat.tMs, encodeHeartRatePacket({ bpm, rrMs: [beat.rrMs] }));
  }

  dispose(): void {
    if (this.live) this.leave();
  }

  private leave(): void {
    this.live = false;
    this.sawConnected = false;
    liveKind = null;
  }
}

/**
 * How closely the camera's intervals match the strap's. The strap reports its beats a few seconds
 * late, so the two runs are slid against each other and the best overlap is the match.
 */
export function compareCameraToStrap(
  cameraRr: readonly number[],
  strapRr: readonly number[]
): CameraStrapAgreement | null {
  const cam = cameraRr.slice(-60);
  const strap = strapRr.slice(-80);
  const need = 20;
  let best: CameraStrapAgreement | null = null;
  for (let shift = -(cam.length - need); shift <= strap.length - need; shift++) {
    const diffs: number[] = [];
    for (let i = 0; i < cam.length; i++) {
      const s = strap[i + shift];
      if (s !== undefined) diffs.push(Math.abs(cam[i] - s));
    }
    if (diffs.length < need) continue;
    const m = median(diffs);
    if (!best || m < best.medianDiffMs) best = { medianDiffMs: m, beats: diffs.length };
  }
  return best;
}
