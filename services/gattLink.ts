// Low-level Web Bluetooth plumbing shared by the heart-rate link and the Polar PMD client.
//
// Web Bluetooth allows ONE GATT operation per device at a time; a second one
// started before the first settles rejects with "GATT operation already in
// progress". Everything that touches the strap therefore goes through a single
// GattQueue, and every connection attempt owns a LinkSession that dies the
// moment the link drops so stale work can never touch a newer connection.

/** The BLE link went away (or stalled) while `phase` was running. */
export class LinkLostError extends Error {
  phase: string;
  timedOut: boolean;
  constructor(phase: string, timedOut = false) {
    super(timedOut ? `Sensor stopped responding during ${phase}` : `Sensor link lost during ${phase}`);
    this.name = 'LinkLostError';
    this.phase = phase;
    this.timedOut = timedOut;
  }
}

/** Runs async operations strictly one after another, in call order. */
export class GattQueue {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(op: () => Promise<T>): Promise<T> {
    const next = this.tail.then(op, op);
    this.tail = next.catch(() => {});
    return next;
  }
}

/**
 * One connection attempt. All GATT work for the attempt goes through `op()`,
 * which serializes it on the device queue and fails fast with LinkLostError
 * once the session has been killed (link dropped, superseded, or timed out).
 */
export class LinkSession {
  phase = 'gatt-connect';
  /** Rejects with LinkLostError when the session dies. Never resolves. */
  readonly lost: Promise<never>;
  private dead = false;
  private rejectLost: (e: LinkLostError) => void = () => {};
  private queue: GattQueue;
  private opTimeoutMs: number;

  constructor(queue: GattQueue, opTimeoutMs = 12000) {
    this.queue = queue;
    this.opTimeoutMs = opTimeoutMs;
    this.lost = new Promise<never>((_, reject) => {
      this.rejectLost = reject;
    });
    this.lost.catch(() => {});
  }

  alive(): boolean {
    return !this.dead;
  }

  setPhase(phase: string) {
    this.phase = phase;
  }

  kill(timedOut = false) {
    if (this.dead) return;
    this.dead = true;
    this.rejectLost(new LinkLostError(this.phase, timedOut));
  }

  check() {
    if (this.dead) throw new LinkLostError(this.phase);
  }

  /** Run one GATT operation: queued, link-checked, and bounded by a timeout. */
  op<T>(fn: () => Promise<T>, timeoutMs = this.opTimeoutMs): Promise<T> {
    return this.queue.run(async () => {
      this.check();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          // The browser op is still pending, so nothing else may use this link.
          const err = new LinkLostError(this.phase, true);
          this.kill(true);
          reject(err);
        }, timeoutMs);
      });
      try {
        return await Promise.race([fn(), timeout, this.lost]);
      } catch (e) {
        if (e instanceof LinkLostError) throw e;
        if (this.dead) throw new LinkLostError(this.phase);
        throw e;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    });
  }

  /** Sleep that ends early (rejecting) if the link is lost. */
  async wait(ms: number): Promise<void> {
    this.check();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, ms);
        }),
        this.lost
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}
