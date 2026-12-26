/**
 * Invite links of the form https://…/The-Heart-App/#circle=CODE. The code stays in the
 * part of the address that browsers never send to a server, and is removed once read.
 */

import { formatCircleCode, parseCircleCode } from './circleProtocol.ts';

const APP_URL = 'https://wademan15.github.io/The-Heart-App/';

export const circleInviteLink = (code: string): string => `${APP_URL}#circle=${formatCircleCode(code)}`;

export function readInviteHash(hash: string): string | null {
  const match = /^#circle=([^&]+)$/.exec(hash);
  return match ? parseCircleCode(match[1]) : null;
}

let pending: string | null = null;
const listeners = new Set<() => void>();

const setPending = (code: string | null): void => {
  pending = code;
  listeners.forEach(cb => cb());
};

function takeFromAddressBar(): void {
  const code = readInviteHash(window.location.hash);
  if (!code) return;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  setPending(code);
}

export const circleInvite = {
  getPending: (): string | null => pending,
  clear: (): void => setPending(null),
  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  }
};

if (typeof window !== 'undefined') {
  takeFromAddressBar();
  window.addEventListener('hashchange', takeFromAddressBar);
}
