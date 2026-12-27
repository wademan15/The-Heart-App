import { useCallback, useRef, type MutableRefObject } from 'react';

const STOPS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open popups, oldest first. Only the one on top holds the keyboard. */
const open: HTMLElement[] = [];

/**
 * Ref for a popup's outer element. While it is open the focus moves in and Tab goes round inside it,
 * and when it closes the control that opened it has the focus again. `also` gets the element too.
 */
export function useDialogFocus<T extends HTMLElement = HTMLDivElement>(
  also?: MutableRefObject<T | null>
): (popup: T | null) => void {
  const leave = useRef<(() => void) | null>(null);
  return useCallback((popup: T | null) => {
    if (also) also.current = popup;
    leave.current?.();
    leave.current = null;
    if (!popup) return;

    const opener = document.activeElement;
    open.push(popup);
    if (!popup.contains(opener)) {
      popup.tabIndex = -1;
      popup.style.outline = 'none';
      popup.focus({ preventScroll: true });
    }

    const keepInside = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || open[open.length - 1] !== popup) return;
      const stops = [...popup.querySelectorAll<HTMLElement>(STOPS)].filter(el => el.getClientRects().length > 0);
      if (stops.length === 0) return;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const leaving = e.shiftKey ? at <= 0 : at === -1 || at === stops.length - 1;
      if (!leaving) return;
      e.preventDefault();
      stops[e.shiftKey ? stops.length - 1 : 0].focus();
    };
    document.addEventListener('keydown', keepInside);

    leave.current = () => {
      document.removeEventListener('keydown', keepInside);
      open.splice(open.indexOf(popup), 1);
      window.setTimeout(() => {
        const lost = !document.activeElement || document.activeElement === document.body;
        if (lost && opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
      });
    };
  }, [also]);
}
