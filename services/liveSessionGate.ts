/**
 * Shared "a session is live" signal.
 *
 * Anything that would interrupt a person mid-session (page reloads, app updates)
 * must ask this gate first and wait until it is off. Each caller owns one reason;
 * the gate is live while at least one reason is on.
 */

export type LiveSessionListener = (live: boolean) => void;

export class LiveSessionGate {
  private readonly reasons = new Set<string>();
  private readonly listeners = new Set<LiveSessionListener>();

  set(reason: string, on: boolean): void {
    const before = this.isLive();
    if (on) {
      this.reasons.add(reason);
    } else {
      this.reasons.delete(reason);
    }
    const after = this.isLive();
    if (after === before) return;
    for (const listener of [...this.listeners]) {
      try {
        listener(after);
      } catch (err) {
        console.error('liveSessionGate listener failed', err);
      }
    }
  }

  isLive(): boolean {
    return this.reasons.size > 0;
  }

  /** Called only when the gate flips. Returns the unsubscribe function. */
  subscribe(listener: LiveSessionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const liveSessionGate = new LiveSessionGate();
