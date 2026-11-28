import { useEffect, useState, RefObject } from 'react';

/**
 * Tracks whether a module viewport is actually visible and active.
 * Automatically pauses animation loops when:
 *  - module is minimized
 *  - module is powered off
 *  - browser tab is hidden (document.hidden)
 *  - container is scrolled completely outside the viewport (IntersectionObserver)
 */
export function useVisibilityPause(
  containerRef: RefObject<HTMLElement | null>,
  isMinimized?: boolean,
  isPowered?: boolean,
  rootMargin: string = '120px 0px'
): boolean {
  const [inViewport, setInViewport] = useState(
    typeof IntersectionObserver === 'undefined'
  );
  const [tabVisible, setTabVisible] = useState(
    typeof document !== 'undefined' ? !document.hidden : true
  );

  useEffect(() => {
    const onVisChange = () => setTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInViewport(true);
      return;
    }

    // Immediate synchronous geometry check so above-the-fold stages activate on frame 1
    // while far off-screen modules stay dormant until scrolled near.
    const marginPx = parseInt(rootMargin, 10) || 120;
    const rect = el.getBoundingClientRect();
    const vh = window.innerHeight || 900;
    const initiallyNear =
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom >= -marginPx &&
      rect.top <= vh + marginPx;
    setInViewport(initiallyNear);

    const observer = new IntersectionObserver(
      entries => {
        if (entries[0]) {
          setInViewport(entries[0].isIntersecting);
        }
      },
      { rootMargin }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [containerRef, rootMargin]);

  return Boolean(!isMinimized && isPowered !== false && tabVisible && inViewport);
}
