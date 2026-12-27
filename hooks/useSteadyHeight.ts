import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Keeps a line of live text as tall as it has been. Words that wrap one moment and fit the next
 * would otherwise push the whole page below them up and down. Give it the text (or anything that
 * changes with it); a new width, such as a turned phone, starts over.
 */
export function useSteadyHeight<T extends HTMLElement>(content: unknown): RefObject<T> {
  const box = useRef<T>(null);
  const tallest = useRef({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    const width = el?.offsetWidth ?? 0;
    if (!el || width === 0) return;
    if (Math.abs(width - tallest.current.width) > 1) {
      el.style.minHeight = '';
      tallest.current = { width, height: 0 };
    }
    // The exact height: offsetHeight is rounded, and the page would still move by a pixel
    const height = parseFloat(getComputedStyle(el).height) || el.offsetHeight;
    tallest.current.height = Math.max(tallest.current.height, height);
    el.style.minHeight = `${tallest.current.height}px`;
  }, [content]);
  return box;
}
