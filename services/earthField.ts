/**
 * Live Earth field: the ground magnetometer nearest the person (USGS, one reading a second), or
 * the GOES satellite magnetometer (NOAA, one reading a minute) when no ground station is within
 * reach. Nothing is ever filled in: with no fresh reading the snapshot is `UNAVAILABLE`.
 */
import { getBeatTimes, startBeatClock } from './beatClock.ts';
import { getTimezoneLongitude, loadSkyLocation, noteEarthField, type SkyLocation } from './cosmicContext.ts';
import {
  fillShortGaps,
  findPulsations,
  heartEarthCouplingSteps,
  longestSharedRun,
  resampleBeats,
  type EarthPulsations,
  type HeartEarthCoupling
} from './earthFieldDsp.ts';
import { getLiveHeart } from './liveHeart.ts';
import { parseNoaaTime, toRecords } from './spaceWeather.ts';

export type EarthFieldSource = 'USGS_1S' | 'GOES_1M' | 'UNAVAILABLE';

export interface EarthFieldSnapshot {
  /** LOADING only until the first answer. */
  source: EarthFieldSource | 'LOADING';
  /** Place name of the ground station, or the satellite's name. */
  station: string | null;
  /** Age of the newest reading when it was fetched. */
  lagSec: number | null;
  periodSec: number;
  /** UTC second of the first reading. */
  startSec: number;
  nT: (number | null)[];
  pulsations: EarthPulsations;
  /** Null until 10 unbroken minutes of real beats and field overlap. */
  coupling: HeartEarthCoupling | null;
  /** Unbroken minutes of overlap so far. */
  overlapMin: number;
}

export interface Observatory extends SkyLocation {
  code: string;
  place: string;
}

/** USGS observatories that publish one-second data. */
export const OBSERVATORIES: readonly Observatory[] = [
  { code: 'BOU', place: 'Boulder, Colorado', lat: 40.1, lon: -105.2 },
  { code: 'FRD', place: 'Fredericksburg, Virginia', lat: 38.2, lon: -77.4 },
  { code: 'FRN', place: 'Fresno, California', lat: 37.1, lon: -119.7 },
  { code: 'TUC', place: 'Tucson, Arizona', lat: 32.2, lon: -110.7 },
  { code: 'BSL', place: 'Stennis, Mississippi', lat: 30.4, lon: -89.6 },
  { code: 'NEW', place: 'Newport, Washington', lat: 48.3, lon: -117.1 },
  { code: 'SJG', place: 'San Juan, Puerto Rico', lat: 18.1, lon: -66.2 },
  { code: 'HON', place: 'Honolulu, Hawaii', lat: 21.3, lon: -158 },
  { code: 'GUA', place: 'Guam', lat: 13.6, lon: 144.9 },
  { code: 'SIT', place: 'Sitka, Alaska', lat: 57.1, lon: -135.3 },
  { code: 'SHU', place: 'Shumagin, Alaska', lat: 55.3, lon: -160.5 },
  { code: 'CMO', place: 'College, Alaska', lat: 64.9, lon: -147.9 },
  { code: 'DED', place: 'Deadhorse, Alaska', lat: 70.4, lon: -148.8 },
  { code: 'BRW', place: 'Utqiagvik, Alaska', lat: 71.3, lon: -156.6 }
];

const POLL_MS = 60_000;
const KEEP_SEC = 3600;
const FRESH_SEC = 15 * 60;
const STATIONS_TO_TRY = 3;
const GROUND_RETRY_MS = 10 * 60_000;
const OVERLAP_REFETCH_SEC = 60;
/** Latitude assumed when only the time zone is known. */
const DEFAULT_LAT = 40;

const USGS_URL = 'https://geomag.usgs.gov/ws/data/';
const GOES_URL = 'https://services.swpc.noaa.gov/json/goes/primary/magnetometers-6-hour.json';

export function rankObservatories(from: SkyLocation): Observatory[] {
  const rad = Math.PI / 180;
  const closeness = (o: Observatory) =>
    Math.sin(from.lat * rad) * Math.sin(o.lat * rad) +
    Math.cos(from.lat * rad) * Math.cos(o.lat * rad) * Math.cos((from.lon - o.lon) * rad);
  return [...OBSERVATORIES].sort((a, b) => closeness(b) - closeness(a));
}

const isoSec = (sec: number) => new Date(sec * 1000).toISOString().replace('.000Z', 'Z');

export function buildUsgsUrl(code: string, fromSec: number, toSec: number): string {
  const q = new URLSearchParams({
    id: code,
    type: 'variation',
    elements: 'H',
    sampling_period: '1',
    format: 'json',
    starttime: isoSec(fromSec),
    endtime: isoSec(toSec)
  });
  return `${USGS_URL}?${q}`;
}

export interface FieldReading {
  sec: number;
  nT: number | null;
}

const reading = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 90_000 ? v : null;

/** USGS timeseries JSON: `times` plus one `values` entry per element. */
export function parseUsgs(json: unknown): FieldReading[] {
  const doc = json as { times?: unknown; values?: unknown } | null;
  if (!doc || !Array.isArray(doc.times) || !Array.isArray(doc.values)) return [];
  const series = (doc.values as { id?: unknown; values?: unknown }[]).find(v => v?.id === 'H') ?? doc.values[0];
  if (!series || !Array.isArray(series.values)) return [];
  const out: FieldReading[] = [];
  doc.times.forEach((tag, i) => {
    const t = parseNoaaTime(tag);
    if (t !== null) out.push({ sec: Math.round(t / 1000), nT: reading(series.values[i]) });
  });
  return out;
}

/** NOAA GOES one-minute rows. The northward part (Hp) is used; readings taken while a thruster fired are dropped. */
export function parseGoes(json: unknown): { satellite: string; readings: FieldReading[] } {
  let satellite = 'GOES';
  const readings: FieldReading[] = [];
  for (const row of toRecords(json)) {
    const t = parseNoaaTime(row.time_tag);
    if (t === null) continue;
    if (Number.isFinite(Number(row.satellite)) && row.satellite !== null) satellite = `GOES-${row.satellite}`;
    readings.push({ sec: Math.round(t / 1000), nT: row.arcjet_flag === true ? null : reading(row.Hp) });
  }
  readings.sort((a, b) => a.sec - b.sec);
  return { satellite, readings };
}

export interface FieldBuffer {
  source: 'USGS_1S' | 'GOES_1M';
  station: string;
  periodSec: number;
  startSec: number;
  nT: (number | null)[];
}

/** Adds readings on the buffer's own time grid, ends it at the newest real one, keeps the last hour. */
export function mergeReadings(buffer: FieldBuffer, readings: readonly FieldReading[]): FieldBuffer {
  const p = buffer.periodSec;
  const map = new Map<number, number>();
  buffer.nT.forEach((v, i) => v !== null && map.set(buffer.startSec + i * p, v));
  readings.forEach(r => r.nT !== null && map.set(Math.round(r.sec / p) * p, r.nT));
  if (map.size === 0) return { ...buffer, nT: [] };
  const end = Math.max(...map.keys());
  const start = Math.max(Math.min(...map.keys()), end - KEEP_SEC + p);
  const nT = Array.from({ length: (end - start) / p + 1 }, (_, i) => map.get(start + i * p) ?? null);
  return { ...buffer, startSec: start, nT };
}

const lastSec = (b: FieldBuffer) => b.startSec + (b.nT.length - 1) * b.periodSec;
const isFresh = (b: FieldBuffer | null, nowSec: number): b is FieldBuffer =>
  b !== null && b.nT.length > 1 && nowSec - lastSec(b) <= FRESH_SEC;

export type FetchJson = (url: string) => Promise<unknown>;

const fetchJson: FetchJson = async url => {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(id);
  }
};

/** One round of asking: the ground station in use or the nearest ones, then the satellite. */
export async function updateField(
  current: FieldBuffer | null,
  opts: { nowMs: number; from: SkyLocation; tryGround: boolean; get?: FetchJson }
): Promise<FieldBuffer | null> {
  const get = opts.get ?? fetchJson;
  const nowSec = Math.floor(opts.nowMs / 1000);
  const ground = current?.source === 'USGS_1S' && isFresh(current, nowSec) ? current : null;
  if (opts.tryGround || ground) {
    const ranked = rankObservatories(opts.from).slice(0, STATIONS_TO_TRY);
    const stations = ground ? OBSERVATORIES.filter(o => o.place === ground.station) : ranked;
    for (const o of stations) {
      const base = ground ?? { source: 'USGS_1S' as const, station: o.place, periodSec: 1, startSec: nowSec, nT: [] };
      const since = ground ? lastSec(ground) - OVERLAP_REFETCH_SEC : nowSec - KEEP_SEC;
      try {
        const next = mergeReadings(base, parseUsgs(await get(buildUsgsUrl(o.code, since, nowSec))));
        if (isFresh(next, nowSec)) return next;
      } catch {
        // This station did not answer: the next one gets its turn
      }
    }
    if (ground) return ground;
  }
  try {
    const { satellite, readings } = parseGoes(await get(GOES_URL));
    const next = mergeReadings(
      { source: 'GOES_1M', station: satellite, periodSec: 60, startSec: nowSec, nT: [] },
      readings
    );
    if (isFresh(next, nowSec)) return next;
  } catch {
    // Neither source answered
  }
  return isFresh(current, nowSec) ? current : null;
}

/** Drone level for the Earth notes: 0.4 in a still field, full at a 10 nT ripple. */
export function earthDroneLevel(snapshot: EarthFieldSnapshot): number {
  const nT = snapshot.pulsations.strongest?.nT;
  if (!nT) return 1;
  const level = 0.7 + 0.3 * Math.log10(nT);
  return Math.round(Math.max(0.4, Math.min(1, level)) * 20) / 20;
}

// ---------------------------------------------------------------------------
// Live store: one poll a minute while an instrument that shows the field is open
// ---------------------------------------------------------------------------

const NO_PULSATIONS: EarthPulsations = { bands: [], strongest: null };

const EMPTY: EarthFieldSnapshot = {
  source: 'LOADING',
  station: null,
  lagSec: null,
  periodSec: 1,
  startSec: 0,
  nT: [],
  pulsations: NO_PULSATIONS,
  coupling: null,
  overlapMin: 0
};

let snapshot: EarthFieldSnapshot = EMPTY;
let buffer: FieldBuffer | null = null;
let viewers = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;
let groundTriedAt = -Infinity;
let polledAt = -Infinity;
const listeners = new Set<() => void>();

const publish = (next: EarthFieldSnapshot) => {
  snapshot = next;
  listeners.forEach(fn => fn());
};

const pause = () => new Promise<void>(done => setTimeout(done, 0));

/** Runs the scrambled copies in short slices so the screen never waits for them. */
async function runCoupling(heart: (number | null)[], b: FieldBuffer): Promise<HeartEarthCoupling | null> {
  const steps = heartEarthCouplingSteps(heart, b.nT, b.startSec);
  for (;;) {
    const until = performance.now() + 4;
    do {
      const r = steps.next();
      if (r.done) return r.value;
    } while (performance.now() < until);
    await pause();
  }
}

async function poll(): Promise<void> {
  if (busy || (typeof document !== 'undefined' && document.hidden)) return;
  busy = true;
  polledAt = Date.now();
  try {
    const nowMs = polledAt;
    const tryGround = nowMs - groundTriedAt >= GROUND_RETRY_MS;
    if (tryGround) groundTriedAt = nowMs;
    const from = loadSkyLocation() ?? { lat: DEFAULT_LAT, lon: getTimezoneLongitude(nowMs) };
    buffer = await updateField(buffer, { nowMs, from, tryGround });
    if (!buffer) {
      groundTriedAt = -Infinity;
      publish({ ...EMPTY, source: 'UNAVAILABLE' });
      noteEarthField(null);
      return;
    }
    const b = buffer;
    let coupling: HeartEarthCoupling | null = null;
    let overlapMin = 0;
    if (b.source === 'USGS_1S' && getLiveHeart().source !== null) {
      const heart = resampleBeats(getBeatTimes(), b.startSec, b.nT.length);
      overlapMin = longestSharedRun(fillShortGaps(heart, 5), fillShortGaps(b.nT, 5)).length / 60;
      coupling = await runCoupling(heart, b);
      // The sensor may have stopped while the copies ran
      if (getLiveHeart().source === null) {
        coupling = null;
        overlapMin = 0;
      }
    }
    const pulsations = findPulsations(b.nT, b.periodSec);
    publish({
      source: b.source,
      station: b.station,
      lagSec: Math.max(0, Math.round(nowMs / 1000 - lastSec(b))),
      periodSec: b.periodSec,
      startSec: b.startSec,
      nT: b.nT,
      pulsations,
      coupling,
      overlapMin
    });
    noteEarthField({
      at: nowMs,
      pulsationMhz: pulsations.strongest?.mHz ?? null,
      pulsationNt: pulsations.strongest?.nT ?? null,
      heartCoherence: coupling?.coherence ?? null,
      heartMinutes: coupling?.minutes ?? null
    });
  } finally {
    busy = false;
  }
}

const onVisible = () => {
  if (!document.hidden && Date.now() - polledAt >= POLL_MS) void poll();
};

/** Keeps the field live while at least one instrument shows it. Returns the stop function. */
export function watchEarthField(): () => void {
  viewers++;
  if (viewers === 1) {
    startBeatClock();
    if (Date.now() - polledAt >= POLL_MS) void poll();
    timer = setInterval(() => void poll(), POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
  }
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    viewers--;
    if (viewers > 0) return;
    if (timer) clearInterval(timer);
    timer = null;
    document.removeEventListener('visibilitychange', onVisible);
  };
}

export const getEarthField = (): EarthFieldSnapshot => snapshot;

export function subscribeEarthField(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
