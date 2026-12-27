/**
 * Distilled is the third way to look at an instrument: one living picture and nothing else. Only
 * instruments that have such a picture offer it, and only while they are open.
 */
type Listener = () => void;

class DistilledView {
  private offered: string | null = null;
  private wanted = false;
  private listeners = new Set<Listener>();

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  /** The open instrument has a Distilled picture. Returns the call that takes the offer back. */
  offer(id: string): () => void {
    this.offered = id;
    this.emit();
    return () => {
      if (this.offered !== id) return;
      this.offered = null;
      this.emit();
    };
  }

  isOffered = (): boolean => this.offered !== null;
  isOn = (): boolean => this.wanted && this.offered !== null;

  set(on: boolean): void {
    if (this.wanted === on) return;
    this.wanted = on;
    this.emit();
  }

  private emit(): void {
    this.listeners.forEach(fn => fn());
  }
}

export const distilledView = new DistilledView();
