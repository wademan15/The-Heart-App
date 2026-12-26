/** Knows whether this device can install the app, and how. */

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState =
  /** Running as an installed app. */
  | 'installed'
  /** The browser offers its own install dialog. */
  | 'can-install'
  /** iPhone or iPad Safari, where the person adds it from the Share menu. */
  | 'share-menu'
  | 'unavailable';

export interface InstallFacts {
  standalone: boolean;
  promptReady: boolean;
  userAgent: string;
  maxTouchPoints: number;
}

export function isAppleTouchSafari(userAgent: string, maxTouchPoints: number): boolean {
  // iPadOS reports itself as a Mac, and a real Mac has no touch points
  const appleTouch = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  return appleTouch && /Safari\//.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\//.test(userAgent);
}

export function resolveInstallState(facts: InstallFacts): InstallState {
  if (facts.standalone) return 'installed';
  if (facts.promptReady) return 'can-install';
  return isAppleTouchSafari(facts.userAgent, facts.maxTouchPoints) ? 'share-menu' : 'unavailable';
}

let promptEvent: BeforeInstallPromptEvent | null = null;
let watching = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Call early: browsers fire the install event once, soon after load. */
export function watchInstallPrompt(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.addEventListener('beforeinstallprompt', (event) => {
    promptEvent = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    promptEvent = null;
    notify();
  });
  window.matchMedia('(display-mode: standalone)').addEventListener?.('change', notify);
}

export function getInstallState(): InstallState {
  if (typeof window === 'undefined') return 'unavailable';
  return resolveInstallState({
    standalone: isStandalone(),
    promptReady: promptEvent !== null,
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0
  });
}

export function subscribeInstallState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Opens the browser's own install dialog. Must run inside a tap or click. */
export async function promptInstall(): Promise<void> {
  const event = promptEvent;
  if (!event) return;
  // The browser accepts one prompt() per event and sends a new event if it can be asked again
  promptEvent = null;
  await event.prompt();
  await event.userChoice;
  notify();
}
