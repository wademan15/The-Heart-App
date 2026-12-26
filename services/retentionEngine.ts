/**
 * Breath retention session clock: walks a plan of holds and marks when each began and ended.
 * Driven by `step(nowMs)`; every hold ends at the person's tap or at its target, whichever is first.
 */
import {
  CLOSING_REST_SEC,
  RECOVERY_INHALE_SEC,
  TABLE_INHALE_SEC,
  type HoldMark,
  type HoldPlan
} from './retentionDsp.ts';

export type RetentionPhase =
  | 'IDLE'
  | 'REST'
  | 'CHARGE_IN'
  | 'CHARGE_OUT'
  | 'INHALE'
  | 'HOLD'
  | 'RECOVERY_IN'
  | 'RECOVERY_HOLD'
  | 'CLOSING';

export type RetentionEvent =
  | { type: 'phase'; phase: RetentionPhase }
  | { type: 'minute'; minute: number }
  | { type: 'target' }
  | { type: 'finished'; completed: boolean };

export interface RetentionEngineConfig {
  chargeBreaths: number;
  chargePaceSec: number;
  recoveryHoldSec: number;
}

const INHALE_SHARE = 0.56;
/** The page was asleep this long past the target, so nobody heard the chime: the time is unknown. */
const MISSED_TARGET_MS = 3000;

export class RetentionEngine {
  phase: RetentionPhase = 'IDLE';
  phaseStartMs = 0;
  startedMs = 0;
  endedMs = 0;
  breath = 0;
  holdIndex = 0;
  marks: HoldMark[] = [];
  /** The rest that serves as the baseline ends here: the first charge breath or first inhale. */
  baselineEndMs: number | null = null;
  closingStartMs: number | null = null;
  private lastMinute = 0;

  readonly plan: readonly HoldPlan[];
  readonly config: RetentionEngineConfig;

  constructor(plan: readonly HoldPlan[], config: RetentionEngineConfig) {
    this.plan = plan;
    this.config = config;
  }

  get current(): HoldPlan {
    return this.plan[Math.min(this.holdIndex, this.plan.length - 1)];
  }

  get running(): boolean {
    return this.phase !== 'IDLE';
  }

  /** Planned length of the current phase in seconds. */
  phaseSec(): number {
    switch (this.phase) {
      case 'REST':
        return this.current.restBeforeSec;
      case 'CHARGE_IN':
        return this.config.chargePaceSec * INHALE_SHARE;
      case 'CHARGE_OUT':
        return this.config.chargePaceSec * (1 - INHALE_SHARE);
      case 'INHALE':
        return TABLE_INHALE_SEC;
      case 'HOLD':
        return this.current.targetSec;
      case 'RECOVERY_IN':
        return RECOVERY_INHALE_SEC;
      case 'RECOVERY_HOLD':
        return this.config.recoveryHoldSec;
      case 'CLOSING':
        return CLOSING_REST_SEC;
      default:
        return 0;
    }
  }

  start(nowMs: number): RetentionEvent[] {
    this.startedMs = nowMs;
    return this.beginHoldCycle(nowMs);
  }

  step(nowMs: number): RetentionEvent[] {
    if (!this.running) return [];
    const elapsed = nowMs - this.phaseStartMs;
    const due = elapsed >= this.phaseSec() * 1000;
    switch (this.phase) {
      case 'REST':
        return due ? this.beginBreathing(nowMs) : [];
      case 'CHARGE_IN':
        return due ? this.enter('CHARGE_OUT', nowMs) : [];
      case 'CHARGE_OUT':
        if (!due) return [];
        if (this.breath >= this.config.chargeBreaths) return this.beginHold(nowMs);
        this.breath += 1;
        return this.enter('CHARGE_IN', nowMs);
      case 'INHALE':
        return due ? this.beginHold(nowMs) : [];
      case 'HOLD': {
        if (due) {
          const missed = elapsed - this.phaseSec() * 1000 > MISSED_TARGET_MS;
          return [
            { type: 'target' },
            ...this.finishHold(nowMs, this.phaseStartMs + this.phaseSec() * 1000, 'target', !missed)
          ];
        }
        const minute = Math.floor(elapsed / 60000);
        if (minute > this.lastMinute) {
          this.lastMinute = minute;
          return [{ type: 'minute', minute }];
        }
        return [];
      }
      case 'RECOVERY_IN':
        return due ? this.enter('RECOVERY_HOLD', nowMs) : [];
      case 'RECOVERY_HOLD':
        return due ? this.afterHold(nowMs) : [];
      case 'CLOSING':
        return due ? this.finish(nowMs, true) : [];
      default:
        return [];
    }
  }

  /** Leave the charge breaths early and go to the hold. */
  skipToHold(nowMs: number): RetentionEvent[] {
    return this.phase === 'CHARGE_IN' || this.phase === 'CHARGE_OUT' ? this.beginHold(nowMs) : [];
  }

  /** The person is breathing: ends whichever hold is running, at once. */
  breathe(nowMs: number): RetentionEvent[] {
    if (this.phase === 'HOLD') return this.finishHold(nowMs, nowMs, 'tap', true);
    if (this.phase === 'RECOVERY_HOLD') return this.afterHold(nowMs);
    return [];
  }

  /** Ends the session now. A hold still running is dropped, finished holds stay. */
  stop(nowMs: number): RetentionEvent[] {
    return this.running ? this.finish(nowMs, false) : [];
  }

  private enter(phase: RetentionPhase, nowMs: number): RetentionEvent[] {
    this.phase = phase;
    this.phaseStartMs = nowMs;
    return [{ type: 'phase', phase }];
  }

  private beginHoldCycle(nowMs: number): RetentionEvent[] {
    return this.current.restBeforeSec > 0 ? this.enter('REST', nowMs) : this.beginBreathing(nowMs);
  }

  private beginBreathing(nowMs: number): RetentionEvent[] {
    if (this.baselineEndMs === null) this.baselineEndMs = nowMs;
    this.closeLastMark(nowMs);
    this.breath = this.current.charge ? 1 : 0;
    return this.enter(this.current.charge ? 'CHARGE_IN' : 'INHALE', nowMs);
  }

  private beginHold(nowMs: number): RetentionEvent[] {
    this.lastMinute = 0;
    return this.enter('HOLD', nowMs);
  }

  private finishHold(nowMs: number, endMs: number, endedBy: 'tap' | 'target', keep: boolean): RetentionEvent[] {
    // Under a second is a stray tap, not a hold
    if (keep && endMs - this.phaseStartMs >= 1000) {
      this.marks.push({
        index: this.holdIndex,
        lung: this.current.lung,
        startMs: this.phaseStartMs,
        endMs,
        targetSec: this.current.targetSec,
        endedBy,
        chargeBreaths: this.breath,
        nextMs: null
      });
    }
    return this.current.charge ? this.enter('RECOVERY_IN', nowMs) : this.afterHold(nowMs);
  }

  private afterHold(nowMs: number): RetentionEvent[] {
    if (this.holdIndex + 1 >= this.plan.length) {
      this.closingStartMs = nowMs;
      return this.enter('CLOSING', nowMs);
    }
    this.holdIndex += 1;
    return this.beginHoldCycle(nowMs);
  }

  private closeLastMark(nowMs: number): void {
    const last = this.marks[this.marks.length - 1];
    if (last && last.nextMs === null) last.nextMs = nowMs;
  }

  private finish(nowMs: number, completed: boolean): RetentionEvent[] {
    this.closeLastMark(nowMs);
    this.endedMs = nowMs;
    this.phase = 'IDLE';
    this.phaseStartMs = nowMs;
    return [{ type: 'finished', completed }];
  }
}
