/**
 * Shell routes: one address for every screen, so the browser Back button works,
 * a reload returns to the same place, and any screen can be linked.
 *
 *   #/home
 *   #/alien
 *   #/lab                      the ten suites
 *   #/lab/all                  every instrument on one page
 *   #/lab/<suiteId>            a suite
 *   #/lab/<suiteId>/<tabId>    an instrument inside a suite
 *   #/journey/<section>        progress | sessions | recordings
 *   #/you/<section>            sound | look | guide
 *
 * Only hashes that start with "#/" belong to the shell. Anything else (for example an
 * invite link such as #circle=CODE) is left alone for its owner to read.
 */

export type JourneyRouteSection = 'progress' | 'sessions' | 'recordings';
export type YouRouteSection = 'sound' | 'look' | 'guide';

export type ShellRoute =
  | { tab: 'home' }
  | { tab: 'alien' }
  | { tab: 'lab'; view: 'suites' | 'all'; suiteId?: string; instrumentId?: string }
  | { tab: 'journey'; section: JourneyRouteSection }
  | { tab: 'you'; section: YouRouteSection };

const JOURNEY_SECTIONS: readonly JourneyRouteSection[] = ['progress', 'sessions', 'recordings'];
const YOU_SECTIONS: readonly YouRouteSection[] = ['sound', 'look', 'guide'];
const ID_PATTERN = /^[a-z0-9_]+$/;

export function isShellHash(hash: string): boolean {
  return hash.startsWith('#/');
}

/** Returns null for anything that is not a well-formed shell route. */
export function parseShellRoute(hash: string): ShellRoute | null {
  if (!isShellHash(hash)) return null;
  const parts = hash
    .slice(2)
    .split('/')
    .map(p => p.trim())
    .filter(Boolean);
  const [tab, a, b] = parts;
  switch (tab) {
    case 'home':
      return { tab: 'home' };
    case 'alien':
      return { tab: 'alien' };
    case 'lab':
      if (!a) return { tab: 'lab', view: 'suites' };
      if (a === 'all') return { tab: 'lab', view: 'all' };
      if (!ID_PATTERN.test(a)) return null;
      if (b && !ID_PATTERN.test(b)) return null;
      return b
        ? { tab: 'lab', view: 'suites', suiteId: a, instrumentId: b }
        : { tab: 'lab', view: 'suites', suiteId: a };
    case 'journey':
      if (!a) return { tab: 'journey', section: 'progress' };
      return (JOURNEY_SECTIONS as readonly string[]).includes(a)
        ? { tab: 'journey', section: a as JourneyRouteSection }
        : null;
    case 'you':
      if (!a) return { tab: 'you', section: 'sound' };
      return (YOU_SECTIONS as readonly string[]).includes(a) ? { tab: 'you', section: a as YouRouteSection } : null;
    default:
      return null;
  }
}

export function formatShellRoute(route: ShellRoute): string {
  switch (route.tab) {
    case 'home':
      return '#/home';
    case 'alien':
      return '#/alien';
    case 'lab':
      if (route.suiteId) {
        return route.instrumentId ? `#/lab/${route.suiteId}/${route.instrumentId}` : `#/lab/${route.suiteId}`;
      }
      return route.view === 'all' ? '#/lab/all' : '#/lab';
    case 'journey':
      return `#/journey/${route.section}`;
    case 'you':
      return `#/you/${route.section}`;
  }
}

/**
 * The "page" a route belongs to. Moving between pages adds a Back step; moving inside a
 * page (another instrument tab of the same suite, another section) replaces the address.
 */
export function shellRoutePageKey(route: ShellRoute): string {
  if (route.tab === 'lab') return route.suiteId ? `lab/${route.suiteId}` : `lab:${route.view}`;
  return route.tab;
}
