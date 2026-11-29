/**
 * Live Space-Weather & Geomagnetic Telemetry Service
 *
 * Fetches public, keyless, CORS-enabled NOAA SWPC JSON feeds with a polite 5-minute cache.
 *
 * Correctness rules:
 * - Every feed is sorted by its own `time_tag` before use, so we never depend on file order
 *   (the RTSW files are newest-first, the Kp files oldest-first).
 * - RTSW rows are filtered to the currently `active` spacecraft (DSCOVR or ACE) so the two
 *   are never mixed.
 * - Nothing is ever invented. Missing values are `null`; when NOAA is unreachable and no cache
 *   exists the snapshot is explicitly `UNAVAILABLE`. Simulated presets are labeled `SIMULATED`.
 */

export type SpaceWeatherScenario = 'LIVE_NOAA' | 'QUIET_MIN' | 'UNSETTLED' | 'G2_STORM' | 'G4_SEVERE';

export type GeomagneticState = 'QUIET' | 'UNSETTLED' | 'ACTIVE' | 'STORM';
export type SnapshotSource = 'NOAA_LIVE' | 'CACHED' | 'SIMULATED' | 'UNAVAILABLE';
export type KpPointKind = 'observed' | 'estimated' | 'predicted';

export interface KpPoint {
  /** Start of the 3-hour Kp interval (epoch ms, UTC). */
  t: number;
  kp: number;
  kind: KpPointKind;
}

export interface SolarWindPoint {
  t: number;
  speed: number | null;
  density: number | null;
  bz: number | null;
  bt: number | null;
}

export interface SpaceWeatherSnapshot {
  kpIndex: number | null;
  /** Timestamp of the Kp value shown (epoch ms). */
  kpAt: number | null;
  /** True when kpIndex comes from the 1-minute estimated Kp feed. */
  kpIsEstimate: boolean;
  solarWindSpeedKmS: number | null;
  solarWindDensity: number | null;
  windAt: number | null;
  imfBzNt: number | null;
  imfBtNt: number | null;
  magAt: number | null;
  /** Spacecraft providing RTSW data (e.g. DSCOVR / ACE). */
  spacecraft: string | null;
  geomagneticState: GeomagneticState | null;
  /** NOAA G-scale derived from Kp (0 = none, 1–5 = G1–G5). */
  gScale: number | null;
  source: SnapshotSource;
  fetchedAt: number;
  /** ~7 days of 3-hour Kp plus up to 3 days of NOAA forecast. */
  kpHistory: KpPoint[];
  /** Last ~2 hours of 1-minute solar wind + IMF. */
  windTrend: SolarWindPoint[];
  errorNote?: string;
}

const CACHE_KEY = 'heart_app_noaa_swpc_cache_v2';
export const SPACE_WEATHER_CACHE_TTL_MS = 5 * 60 * 1000;
const WIND_TREND_MS = 2 * 60 * 60 * 1000;
const KP_HISTORY_MS = 7 * 24 * 60 * 60 * 1000;
const THREE_H = 3 * 60 * 60 * 1000;

const NOAA = 'https://services.swpc.noaa.gov';
const URLS = {
  kp1m: `${NOAA}/json/planetary_k_index_1m.json`,
  kp3h: `${NOAA}/products/noaa-planetary-k-index.json`,
  kpForecast: `${NOAA}/products/noaa-planetary-k-index-forecast.json`,
  mag: `${NOAA}/json/rtsw/rtsw_mag_1m.json`,
  wind: `${NOAA}/json/rtsw/rtsw_wind_1m.json`
};

export function classifyKp(kp: number): GeomagneticState {
  if (kp >= 5.0) return 'STORM';
  if (kp >= 4.0) return 'ACTIVE';
  if (kp >= 3.0) return 'UNSETTLED';
  return 'QUIET';
}

/** NOAA G-scale: Kp 5 = G1, 6 = G2, 7 = G3, 8 = G4, 9 = G5. */
export function kpToGScale(kp: number): number {
  if (kp >= 9) return 5;
  if (kp >= 8) return 4;
  if (kp >= 7) return 3;
  if (kp >= 6) return 2;
  if (kp >= 5) return 1;
  return 0;
}

// ---------------------------------------------------------------------------
// Parsing helpers (exported for testing)
// ---------------------------------------------------------------------------

/** Parse a NOAA time_tag ("2026-11-28 21:00:00.000" or "2026-11-28T21:00:00") as UTC. */
export function parseNoaaTime(tag: unknown): number | null {
  if (typeof tag !== 'string' || tag.length < 10) return null;
  let s = tag.trim().replace(' ', 'T');
  if (!/[zZ]|[+-]\d\d:?\d\d$/.test(s)) s += 'Z';
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

/** Accept either an array of objects or a header-row array-of-arrays (NOAA "products" format). */
export function toRecords(json: unknown): Record<string, unknown>[] {
  if (!Array.isArray(json) || json.length === 0) return [];
  if (Array.isArray(json[0])) {
    const header = (json[0] as unknown[]).map(h => String(h));
    return (json.slice(1) as unknown[][]).filter(Array.isArray).map(row => {
      const rec: Record<string, unknown> = {};
      header.forEach((h, i) => {
        rec[h] = row[i];
      });
      return rec;
    });
  }
  return (json as unknown[]).filter(
    (r): r is Record<string, unknown> => !!r && typeof r === 'object'
  );
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

type TimedRecord = Record<string, unknown> & { _t: number };

const withTime = (rows: Record<string, unknown>[]): TimedRecord[] =>
  rows
    .map(r => Object.assign({}, r, { _t: parseNoaaTime(r.time_tag) ?? NaN }) as TimedRecord)
    .filter(r => Number.isFinite(r._t));

/** Sort RTSW rows by time ascending and keep only the active spacecraft when flagged. */
export function selectActiveRtsw(rows: Record<string, unknown>[]): TimedRecord[] {
  const timed = withTime(rows);
  const hasActiveFlag = timed.some(r => typeof r.active === 'boolean');
  const active = hasActiveFlag ? timed.filter(r => r.active === true) : timed;
  const use = active.length > 0 ? active : timed;
  return use.sort((a, b) => a._t - b._t);
}

function latestWhere<T extends { _t: number }>(rows: T[], ok: (r: T) => boolean): T | null {
  for (let i = rows.length - 1; i >= 0; i--) if (ok(rows[i])) return rows[i];
  return null;
}

function parseKp3h(json: unknown, now: number): KpPoint[] {
  return toRecords(json)
    .map(r => {
      const t = parseNoaaTime(r.time_tag);
      const kp = num(r.Kp ?? r.kp ?? r.kp_index);
      return t !== null && kp !== null ? { t, kp: round1(kp), kind: 'observed' as KpPointKind } : null;
    })
    .filter((p): p is KpPoint => !!p && p.t >= now - KP_HISTORY_MS)
    .sort((a, b) => a.t - b.t);
}

function parseKpForecast(json: unknown): KpPoint[] {
  return toRecords(json)
    .map(r => {
      const t = parseNoaaTime(r.time_tag);
      const kp = num(r.kp ?? r.Kp);
      const obs = String(r.observed ?? '').toLowerCase();
      const kind: KpPointKind = obs === 'predicted' ? 'predicted' : obs === 'estimated' ? 'estimated' : 'observed';
      return t !== null && kp !== null ? { t, kp: round1(kp), kind } : null;
    })
    .filter((p): p is KpPoint => !!p)
    .sort((a, b) => a.t - b.t);
}

/** Merge observed 3-hour history with forecast (forecast wins for estimated/predicted slots). */
export function mergeKpSeries(history: KpPoint[], forecast: KpPoint[], now: number): KpPoint[] {
  const map = new Map<number, KpPoint>();
  history.forEach(p => map.set(p.t, p));
  forecast.forEach(p => {
    if (p.t < now - KP_HISTORY_MS) return;
    const existing = map.get(p.t);
    // Keep confirmed observed history; fill gaps and the future from the forecast product.
    if (!existing || existing.kind !== 'observed') map.set(p.t, p);
  });
  return [...map.values()].sort((a, b) => a.t - b.t);
}

// ---------------------------------------------------------------------------
// Simulated presets (clearly labeled SIMULATED, deterministic)
// ---------------------------------------------------------------------------

export function getSimulatedSpaceWeather(
  scenario: Exclude<SpaceWeatherScenario, 'LIVE_NOAA'>,
  now = Date.now()
): SpaceWeatherSnapshot {
  const presets: Record<
    Exclude<SpaceWeatherScenario, 'LIVE_NOAA'>,
    { kp: number; speed: number; density: number; bz: number; bt: number; base: number; swing: number }
  > = {
    QUIET_MIN: { kp: 1.7, speed: 345, density: 4.1, bz: 1.8, bt: 4.6, base: 1.4, swing: 0.5 },
    UNSETTLED: { kp: 3.3, speed: 485, density: 7.4, bz: -3.2, bt: 7.8, base: 2.8, swing: 0.8 },
    G2_STORM: { kp: 6.0, speed: 620, density: 14.2, bz: -10.4, bt: 14.5, base: 3.5, swing: 2.2 },
    G4_SEVERE: { kp: 8.0, speed: 790, density: 22.8, bz: -18.6, bt: 24.2, base: 4.0, swing: 3.8 }
  };
  const p = presets[scenario];
  const slotNow = Math.floor(now / THREE_H) * THREE_H;
  const kpHistory: KpPoint[] = [];
  // 7 days back, 3 days forward. Ramp the storm into the final 24 h so it reads like an event.
  for (let i = -56; i <= 24; i++) {
    const t = slotNow + i * THREE_H;
    const ramp = i <= -8 ? 0 : i <= 0 ? (i + 8) / 8 : Math.max(0, 1 - i / 10);
    const ripple = Math.sin(i * 1.7) * 0.35 + Math.cos(i * 0.6) * 0.25;
    const kp = Math.max(0, Math.min(9, p.base + ripple + ramp * (p.kp - p.base)));
    kpHistory.push({ t, kp: Math.round(kp * 3) / 3, kind: i < 0 ? 'observed' : i === 0 ? 'estimated' : 'predicted' });
  }
  const windTrend: SolarWindPoint[] = [];
  for (let m = 120; m >= 0; m--) {
    const k = 120 - m;
    windTrend.push({
      t: now - m * 60000,
      speed: Math.round(p.speed + Math.sin(k / 9) * p.speed * 0.03),
      density: round1(p.density + Math.cos(k / 7) * p.density * 0.12),
      bz: round1(p.bz + Math.sin(k / 5) * Math.max(1.2, Math.abs(p.bz) * 0.25)),
      bt: round1(p.bt + Math.cos(k / 6) * 0.6)
    });
  }
  return {
    kpIndex: p.kp,
    kpAt: slotNow,
    kpIsEstimate: false,
    solarWindSpeedKmS: p.speed,
    solarWindDensity: p.density,
    windAt: now,
    imfBzNt: p.bz,
    imfBtNt: p.bt,
    magAt: now,
    spacecraft: 'SIMULATED',
    geomagneticState: classifyKp(p.kp),
    gScale: kpToGScale(p.kp),
    source: 'SIMULATED',
    fetchedAt: now,
    kpHistory,
    windTrend
  };
}

// ---------------------------------------------------------------------------
// Live fetch
// ---------------------------------------------------------------------------

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<unknown> {
  const ctrl = new AbortController();
  const id = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(id);
  }
}

function readCache(): SpaceWeatherSnapshot | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpaceWeatherSnapshot;
    return parsed && typeof parsed.fetchedAt === 'number' && Array.isArray(parsed.kpHistory) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCache(s: SpaceWeatherSnapshot) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(s));
  } catch {
    // Ignore quota / private-mode errors
  }
}

export function emptySnapshot(note?: string): SpaceWeatherSnapshot {
  return {
    kpIndex: null,
    kpAt: null,
    kpIsEstimate: false,
    solarWindSpeedKmS: null,
    solarWindDensity: null,
    windAt: null,
    imfBzNt: null,
    imfBtNt: null,
    magAt: null,
    spacecraft: null,
    geomagneticState: null,
    gScale: null,
    source: 'UNAVAILABLE',
    fetchedAt: Date.now(),
    kpHistory: [],
    windTrend: [],
    errorNote: note
  };
}

/** Build a snapshot from raw NOAA payloads (pure; exported for testing). */
export function buildSnapshotFromFeeds(
  feeds: { kp1m?: unknown; kp3h?: unknown; kpForecast?: unknown; mag?: unknown; wind?: unknown },
  now = Date.now()
): SpaceWeatherSnapshot | null {
  // Current Kp: newest 1-minute estimate, else newest 3-hour value.
  const kp1mRows = withTime(toRecords(feeds.kp1m)).sort((a, b) => a._t - b._t);
  const kp1mLatest = latestWhere(kp1mRows, r => num(r.estimated_kp ?? r.kp_index) !== null);

  const history = mergeKpSeries(parseKp3h(feeds.kp3h, now), parseKpForecast(feeds.kpForecast), now);
  const lastPast = [...history].reverse().find(p => p.t <= now && p.kind !== 'predicted') ?? null;

  let kpIndex: number | null = null;
  let kpAt: number | null = null;
  let kpIsEstimate = false;
  if (kp1mLatest) {
    kpIndex = round1(num(kp1mLatest.estimated_kp ?? kp1mLatest.kp_index) as number);
    kpAt = kp1mLatest._t;
    kpIsEstimate = true;
  } else if (lastPast) {
    kpIndex = lastPast.kp;
    kpAt = lastPast.t;
    kpIsEstimate = lastPast.kind !== 'observed';
  }

  const magRows = selectActiveRtsw(toRecords(feeds.mag));
  const windRows = selectActiveRtsw(toRecords(feeds.wind));
  const magLatest = latestWhere(magRows, r => num(r.bz_gsm) !== null);
  const windLatest = latestWhere(windRows, r => (num(r.proton_speed) ?? 0) > 100);

  // 2-hour trend keyed by minute
  const since = now - WIND_TREND_MS;
  const trend = new Map<number, SolarWindPoint>();
  const slot = (t: number) => Math.floor(t / 60000) * 60000;
  windRows.forEach(r => {
    if (r._t < since) return;
    const k = slot(r._t);
    const p = trend.get(k) ?? { t: k, speed: null, density: null, bz: null, bt: null };
    const spd = num(r.proton_speed);
    p.speed = spd !== null && spd > 100 ? Math.round(spd) : p.speed;
    const den = num(r.proton_density);
    p.density = den !== null && den >= 0 ? round1(den) : p.density;
    trend.set(k, p);
  });
  magRows.forEach(r => {
    if (r._t < since) return;
    const k = slot(r._t);
    const p = trend.get(k) ?? { t: k, speed: null, density: null, bz: null, bt: null };
    const bz = num(r.bz_gsm);
    const bt = num(r.bt);
    p.bz = bz !== null ? round1(bz) : p.bz;
    p.bt = bt !== null ? round1(bt) : p.bt;
    trend.set(k, p);
  });

  if (kpIndex === null && !magLatest && !windLatest && history.length === 0) return null;

  const src = String((windLatest ?? magLatest)?.source ?? '').trim();
  return {
    kpIndex,
    kpAt,
    kpIsEstimate,
    solarWindSpeedKmS: windLatest ? Math.round(num(windLatest.proton_speed) as number) : null,
    solarWindDensity: windLatest && num(windLatest.proton_density) !== null ? round1(num(windLatest.proton_density) as number) : null,
    windAt: windLatest?._t ?? null,
    imfBzNt: magLatest ? round1(num(magLatest.bz_gsm) as number) : null,
    imfBtNt: magLatest && num(magLatest.bt) !== null ? round1(num(magLatest.bt) as number) : null,
    magAt: magLatest?._t ?? null,
    spacecraft: src || null,
    geomagneticState: kpIndex !== null ? classifyKp(kpIndex) : null,
    gScale: kpIndex !== null ? kpToGScale(kpIndex) : null,
    source: 'NOAA_LIVE',
    fetchedAt: now,
    kpHistory: history,
    windTrend: [...trend.values()].sort((a, b) => a.t - b.t)
  };
}

export async function fetchLiveSpaceWeather(forceRefresh = false): Promise<SpaceWeatherSnapshot> {
  const cached = readCache();
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < SPACE_WEATHER_CACHE_TTL_MS) {
    return { ...cached, source: 'CACHED', errorNote: undefined };
  }

  const keys = Object.keys(URLS) as (keyof typeof URLS)[];
  const results = await Promise.allSettled(keys.map(k => fetchJsonWithTimeout(URLS[k])));
  const feeds: Record<string, unknown> = {};
  const failed: string[] = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') feeds[keys[i]] = r.value;
    else failed.push(keys[i]);
  });

  const snap = failed.length < keys.length ? buildSnapshotFromFeeds(feeds) : null;
  if (snap) {
    if (failed.length > 0) snap.errorNote = `Some NOAA feeds did not respond (${failed.join(', ')}).`;
    writeCache(snap);
    return snap;
  }

  if (cached) {
    return { ...cached, source: 'CACHED', errorNote: 'NOAA unreachable. Showing your last saved NOAA data.' };
  }
  return emptySnapshot('NOAA SWPC is unreachable from this network and no saved data exists yet.');
}
