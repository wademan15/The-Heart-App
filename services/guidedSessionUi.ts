import { formatZoneTime } from './coherenceTraining.ts';

export type PopoverBreathAction = 'toggle' | 'preset' | 'rate' | 'config';

/**
 * True only when a popover control starts a session that was stopped.
 * Stopping, or changing pattern/pace/sound while already running, never closes the panel.
 */
export function didPopoverActionStartSession(
  wasRunning: boolean,
  action: PopoverBreathAction,
  startIfStopped = false
): boolean {
  if (wasRunning) return false;
  if (action === 'toggle') return true;
  return Boolean(startIfStopped);
}

/** Only Home scrolls the heart wave into view after starting from the header popover. */
export function shouldScrollHomeWaveOnStart(activeTab: string | undefined): boolean {
  return activeTab === 'home';
}

export function resolveScrollBehavior(motionCalm: boolean): ScrollBehavior {
  return motionCalm ? 'auto' : 'smooth';
}

export interface ScrollBelowHeaderInput {
  elementTop: number;
  elementBottom: number;
  scrollY: number;
  viewportHeight: number;
  headerHeight: number;
  bottomInset?: number;
  gap?: number;
}

/**
 * Target scrollY to place an element cleanly below the sticky header, or null if
 * the element is already fully visible between the sticky header and bottom nav.
 */
export function computeScrollTargetBelowHeader(input: ScrollBelowHeaderInput): number | null {
  const gap = input.gap ?? 12;
  const bottomInset = input.bottomInset ?? 0;
  const visibleTop = input.headerHeight;
  const visibleBottom = input.viewportHeight - bottomInset;
  if (input.elementTop >= visibleTop && input.elementBottom <= visibleBottom) {
    return null;
  }
  const target = Math.max(0, Math.round(input.scrollY + input.elementTop - input.headerHeight - gap));
  if (Math.abs(target - input.scrollY) <= 1) {
    return null;
  }
  return target;
}

export function scrollElementBelowHeader(
  elementId: string,
  headerEl: HTMLElement | null,
  motionCalm: boolean
): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  const targetEl = document.getElementById(elementId);
  if (!targetEl) return false;
  const rect = targetEl.getBoundingClientRect();
  const measuredHeader = headerEl?.getBoundingClientRect().height ?? 0;
  const cssHeaderRaw =
    measuredHeader > 0
      ? measuredHeader
      : typeof getComputedStyle === 'function'
        ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--shell-header-h'))
        : 0;
  const headerHeight = Number.isFinite(cssHeaderRaw) && cssHeaderRaw > 0 ? cssHeaderRaw : 0;
  const footerNav = document.querySelector<HTMLElement>('nav[aria-label="Primary app navigation"]');
  const bottomInset = footerNav ? footerNav.getBoundingClientRect().height : 0;
  const top = computeScrollTargetBelowHeader({
    elementTop: rect.top,
    elementBottom: rect.bottom,
    scrollY: window.scrollY,
    viewportHeight: window.innerHeight,
    headerHeight,
    bottomInset
  });
  if (top === null) return false;
  window.scrollTo({ top, behavior: resolveScrollBehavior(motionCalm) });
  return true;
}

/**
 * Whole minutes read "2 minutes" and "1 minute"; under a minute "45 seconds";
 * otherwise "2 minutes 30 seconds".
 */
export function formatSessionDurationWords(durationSec: number): string {
  const total = Number.isFinite(durationSec) ? Math.max(0, Math.round(durationSec)) : 0;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins === 0) {
    return `${secs} ${secs === 1 ? 'second' : 'seconds'}`;
  }
  const minPart = `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
  if (secs === 0) return minPart;
  return `${minPart} ${secs} ${secs === 1 ? 'second' : 'seconds'}`;
}

export interface CompletedSessionMessageInput {
  durationSec: number;
  highZoneSec?: number | null;
  isIntuitive: boolean;
}

/**
 * Builds the strip sentence for a finished guided session, e.g.
 * "Done. 2 minutes, 1:38 in sync." or "Done. 2 minutes, 1:38 in the high zone."
 * Omits the zone clause when there is no high-zone time.
 */
export function formatCompletedSessionMessage(input: CompletedSessionMessageInput): string {
  const duration = formatSessionDurationWords(input.durationSec);
  const highSec =
    typeof input.highZoneSec === 'number' && Number.isFinite(input.highZoneSec)
      ? Math.floor(input.highZoneSec)
      : 0;
  if (highSec > 0) {
    const zoneLabel = input.isIntuitive ? 'in sync' : 'in the high zone';
    return `Done. ${duration}, ${formatZoneTime(highSec)} ${zoneLabel}.`;
  }
  return `Done. ${duration}.`;
}

export function nextCompletedBannerIdOnFinish(entryId: string, activeTab: string): string | null {
  return activeTab === 'home' ? null : entryId;
}

export function shouldShowCompletedSessionStrip(args: {
  completedEntryId: string | null;
  bannerEntryId: string | null;
  activeTab: string;
}): boolean {
  return Boolean(
    args.completedEntryId &&
    args.bannerEntryId &&
    args.completedEntryId === args.bannerEntryId &&
    args.activeTab !== 'home'
  );
}
