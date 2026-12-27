/**
 * Coarse-pointer detection and touch-friendly instruction copy.
 * Phones and tablets report `(pointer: coarse)`; desktop mice report fine pointers.
 */

export type MatchMediaLike = (query: string) => {
  matches: boolean;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

const COARSE_QUERY = '(pointer: coarse)';

export function isCoarsePointer(matchMediaFn?: MatchMediaLike | null): boolean {
  const fn =
    matchMediaFn !== undefined
      ? matchMediaFn
      : typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia.bind(window)
        : null;
  if (!fn) return false;
  try {
    return Boolean(fn(COARSE_QUERY)?.matches);
  } catch {
    return false;
  }
}

export function subscribeCoarsePointer(
  listener: () => void,
  matchMediaFn?: MatchMediaLike | null
): () => void {
  const fn =
    matchMediaFn !== undefined
      ? matchMediaFn
      : typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia.bind(window)
        : null;
  if (!fn) return () => {};
  try {
    const mq = fn(COARSE_QUERY);
    if (!mq?.addEventListener) return () => {};
    mq.addEventListener('change', listener);
    return () => {
      mq.removeEventListener?.('change', listener);
    };
  } catch {
    return () => {};
  }
}

/**
 * Adapts desktop "Hover" instructions to "Touch" on coarse-pointer (touch) devices.
 */
export function adaptPointerInstruction(text: string, isCoarse: boolean): string {
  if (!isCoarse || !text) return text;
  return text
    .replace(/\bHover or tap\b/g, 'Touch')
    .replace(/\bhover or tap\b/g, 'touch')
    .replace(/\bHover over\b/g, 'Touch')
    .replace(/\bhover over\b/g, 'touch')
    .replace(/\bHover\b/g, 'Touch')
    .replace(/\bhovering\b/g, 'touching')
    .replace(/\bHovering\b/g, 'Touching')
    .replace(/\bhover\b/g, 'touch');
}
