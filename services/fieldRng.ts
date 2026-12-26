/**
 * Heart Field runner: draws 200 random bits on a fixed one-second grid and notes the live
 * coherence score beside them. While a run is on, nothing about the bits leaves this file
 * except through `runToSave`, so the result cannot feed back into the heart.
 */
import { hasSystemRandom } from './prestimulusStats.ts';
import { FIELD_PROTOCOL_V1, analyzeFieldRun, type FieldAim, type FieldAnalysis, type FieldRun } from './fieldExperimentDsp.ts';

export interface FieldState {
  status: 'idle' | 'running' | 'ended';
  aim: FieldAim | null;
  minutes: number;
  elapsedSec: number;
  /** Coherence score of each past second, null where there was no clean reading */
  coherence: readonly (number | null)[];
  /** The whole run and its numbers. Present only once the run has ended. */
  result: { run: FieldRun; analysis: FieldAnalysis } | null;
}

export interface FieldRunStart {
  id: string;
  aim: FieldAim;
  minutes: number;
  origin: FieldRun['origin'];
  readCoherence: () => number | null;
}

interface FieldRunnerDeps {
  /** Steady clock in ms */
  now: () => number;
  drawBytes: () => Uint8Array;
  schedule: (fn: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
}

const IDLE: FieldState = { status: 'idle', aim: null, minutes: 0, elapsedSec: 0, coherence: [], result: null };

export function countOnes(bytes: Uint8Array): number {
  let ones = 0;
  for (let b of bytes) for (; b; b &= b - 1) ones++;
  return ones;
}

const systemBytes = (): Uint8Array => {
  if (!hasSystemRandom()) throw new Error('No system random source');
  return crypto.getRandomValues(new Uint8Array(FIELD_PROTOCOL_V1.bitsPerSecond / 8));
};

export class FieldRunner {
  private readonly deps: FieldRunnerDeps;
  private readonly listeners = new Set<(state: FieldState) => void>();
  private state: FieldState = IDLE;
  private run: FieldRun | null = null;
  private readCoherence: () => number | null = () => null;
  private startedMs = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(deps: Partial<FieldRunnerDeps> = {}) {
    this.deps = {
      now: () => performance.now(),
      drawBytes: systemBytes,
      schedule: (fn, ms) => setTimeout(fn, ms),
      ...deps
    };
  }

  getState(): FieldState {
    return this.state;
  }

  /** Calls back on every change. Returns the unsubscribe function. */
  subscribe(listener: (state: FieldState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start({ readCoherence, ...setup }: FieldRunStart): void {
    if (this.run) return;
    const startedAt = Date.now();
    this.run = {
      ...setup,
      protocolVersion: FIELD_PROTOCOL_V1.version,
      source: 'system',
      startedAt,
      endedAt: startedAt,
      completed: false,
      ones: [],
      coherence: []
    };
    this.readCoherence = readCoherence;
    this.startedMs = this.deps.now();
    this.publish({ ...IDLE, status: 'running', aim: setup.aim, minutes: setup.minutes });
    this.scheduleNext();
  }

  /** Ends the run early. */
  stop(): FieldRun | null {
    return this.finish(false);
  }

  /** Takes the last result off the screen. */
  clear(): void {
    if (!this.run) this.publish(IDLE);
  }

  /** The run as it stands, bits included, for storage only. */
  runToSave(): FieldRun | null {
    return this.run && { ...this.run, ones: [...this.run.ones], coherence: [...this.run.coherence] };
  }

  /** Handles every second that has come due. A second noticed too late stays missing. */
  advance(): void {
    const run = this.run;
    if (!run) return;
    const total = run.minutes * 60;
    const now = this.deps.now();
    while (run.ones.length < total) {
      const due = this.startedMs + (run.ones.length + 1) * 1000;
      if (due > now) break;
      const onTime = now - due <= FIELD_PROTOCOL_V1.maxLateMs;
      run.ones.push(onTime ? countOnes(this.deps.drawBytes()) : null);
      run.coherence.push(onTime ? this.readCoherence() : null);
    }
    run.endedAt = Date.now();
    if (run.ones.length >= total) {
      this.finish(true);
      return;
    }
    this.publish({ ...this.state, elapsedSec: run.ones.length, coherence: [...run.coherence] });
    this.scheduleNext();
  }

  private scheduleNext(): void {
    const due = this.startedMs + (this.run!.ones.length + 1) * 1000;
    this.timer = this.deps.schedule(() => this.advance(), Math.max(0, due - this.deps.now()));
  }

  private finish(completed: boolean): FieldRun | null {
    if (!this.run) return null;
    clearTimeout(this.timer);
    const run: FieldRun = { ...this.run, completed, endedAt: Date.now() };
    this.run = null;
    this.publish({
      status: 'ended',
      aim: run.aim,
      minutes: run.minutes,
      elapsedSec: run.ones.length,
      coherence: run.coherence,
      result: { run, analysis: analyzeFieldRun(run) }
    });
    return run;
  }

  private publish(next: FieldState): void {
    this.state = next;
    for (const listener of [...this.listeners]) listener(next);
  }
}

export const fieldRunner = new FieldRunner();

/** Run state for other parts of the app: progress while it runs, the numbers once it has ended. */
export const subscribeFieldState = (listener: (state: FieldState) => void): (() => void) =>
  fieldRunner.subscribe(listener);
