/**
 * The end of a session, on whichever screen it happens. A breath session opens its replay at
 * once; a visit to an instrument ends by walking away from it, so that one is only offered.
 */
import type { SessionReplay } from './sessionReplay.ts';
import type { PracticeSource } from './calmSessionJournal.ts';

export interface SessionEnding {
  kind: 'breath' | 'visit';
  /** Journal entry id, or the instrument id for a visit. */
  id: string;
  /** Name of the breath session. A visit is named by its instrument. */
  label: string;
  durationSec: number;
  replay: SessionReplay;
  source: PracticeSource;
  /** Opened from the Journey tab, so nothing just ended. */
  isPast?: boolean;
}

interface EndingState {
  open: SessionEnding | null;
  offered: SessionEnding | null;
}

export const OFFER_MS = 20_000;

export class SessionEndingStore {
  private state: EndingState = { open: null, offered: null };
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();

  getState = (): EndingState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  open(ending: SessionEnding): void {
    this.set({ open: ending, offered: null });
  }

  /** One line for a while, then gone. The replay stays in the journey. */
  offer(ending: SessionEnding): void {
    this.set({ ...this.state, offered: ending });
    this.timer = setTimeout(() => this.dropOffer(), OFFER_MS);
  }

  dropOffer = (): void => {
    if (this.state.offered) this.set({ ...this.state, offered: null });
  };

  openOffer = (): void => {
    if (this.state.offered) this.open(this.state.offered);
  };

  close = (): void => {
    if (this.state.open) this.set({ ...this.state, open: null });
  };

  private set(next: EndingState): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.state = next;
    this.listeners.forEach(fn => fn());
  }
}

export const sessionEnding = new SessionEndingStore();
