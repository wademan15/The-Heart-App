/**
 * Cosmic context: what the sky and the Earth were doing at one moment.
 *
 * Moon, sidereal and solar values are computed on the device from standard low-precision
 * formulas (Meeus, Astronomical Algorithms). Kp and solar wind come only from a real NOAA
 * snapshot that is still fresh. Anything without a live value is null.
 */
import { startBeatClock } from './beatClock.ts';
import { fetchLiveSpaceWeather, type SpaceWeatherSnapshot } from './spaceWeather.ts';

export interface CosmicContext {
  /** Moment described (epoch ms). */
  at: number;
  kp: number | null;
  kpAt: number | null;
  windSpeedKmS: number | null;
  windDensity: number | null;
  windAt: number | null;
  bzNt: number | null;
  bzAt: number | null;
  /** Moon phase angle: 0 new, 90 first quarter, 180 full, 270 last quarter. */
  moonPhaseDeg: number;
  /** Lit share of the disc, 0 to 1. */
  moonIllumination: number;
  moonAgeDays: number;
  siderealHours: number;
  solarHours: number;
  /** null until a location is stored, because it needs a latitude. */
  sunUp: boolean | null;
  longitudeFrom: 'timezone' | 'location';
  /** Strongest ripple in the measured field. Set only when an Earth field instrument was open. */
  earthPulsationMhz?: number;
  earthPulsationNt?: number;
  /** Coherence between the heart and the field, and the minutes it rests on. */
  heartEarthCoherence?: number;
  heartEarthMinutes?: number;
}

export interface SkyLocation {
  lat: number;
  lon: number;
}

export const SKY_LOCATION_STORAGE_KEY = 'heartapp_sky_location_v1';
const HOUR_MS = 3600_000;
const MAX_SNAPSHOT_AGE_MS = 3 * HOUR_MS;
/** The 3-hour Kp value carries the start of its interval, so it can be up to 6 hours back. */
const MAX_KP_AGE_MS = 6 * HOUR_MS;
const REFRESH_MS = 15 * 60_000;
const SYNODIC_MONTH_DAYS = 29.530588861;

const RAD = Math.PI / 180;
const wrap = (x: number, period: number) => ((x % period) + period) % period;
const sin = (deg: number) => Math.sin(deg * RAD);
const cos = (deg: number) => Math.cos(deg * RAD);
const round = (x: number, digits: number) => Number(x.toFixed(digits));

const daysSinceJ2000 = (ms: number) => ms / 86400_000 + 2440587.5 - 2451545.0;

function sunPosition(d: number) {
  const meanLon = wrap(280.46646 + 0.98564736 * d, 360);
  const anomaly = wrap(357.52911 + 0.98560028 * d, 360);
  const lon = meanLon + 1.914602 * sin(anomaly) + 0.019993 * sin(2 * anomaly);
  const tilt = 23.439291 - 0.0000003563 * d;
  const ra = Math.atan2(cos(tilt) * sin(lon), cos(lon)) / RAD;
  const dec = Math.asin(sin(tilt) * sin(lon)) / RAD;
  return { meanLon, anomaly, lon, ra, dec };
}

/** Moon phase from the angle between the Moon and the Sun (largest periodic terms, Meeus ch. 47). */
export function getMoon(ms: number): { phaseDeg: number; illumination: number; ageDays: number } {
  const d = daysSinceJ2000(ms);
  const sun = sunPosition(d);
  const L = 218.3164477 + 13.17639648 * d;
  const D = 297.8501921 + 12.19074912 * d;
  const Mm = 134.9633964 + 13.06499295 * d;
  const F = 93.272095 + 13.22935024 * d;
  const M = sun.anomaly;
  const lon =
    L +
    6.288774 * sin(Mm) +
    1.274027 * sin(2 * D - Mm) +
    0.658314 * sin(2 * D) +
    0.213618 * sin(2 * Mm) -
    0.185116 * sin(M) -
    0.114332 * sin(2 * F) +
    0.058793 * sin(2 * D - 2 * Mm) +
    0.057066 * sin(2 * D - M - Mm) +
    0.053322 * sin(2 * D + Mm) +
    0.045758 * sin(2 * D - M);
  const lat = 5.128122 * sin(F) + 0.280602 * sin(Mm + F) + 0.277693 * sin(Mm - F) + 0.173237 * sin(2 * D - F);
  const phaseDeg = wrap(lon - sun.lon, 360);
  const illumination = (1 - cos(lat) * cos(phaseDeg)) / 2;
  return { phaseDeg, illumination, ageDays: (phaseDeg / 360) * SYNODIC_MONTH_DAYS };
}

/** Local mean sidereal time in hours. */
export function getSiderealHours(ms: number, longitudeDeg: number): number {
  return wrap(280.46061837 + 360.98564736629 * daysSinceJ2000(ms) + longitudeDeg, 360) / 15;
}

/** Local apparent solar time in hours: the Sun crosses the meridian at 12. */
export function getSolarHours(ms: number, longitudeDeg: number): number {
  const { ra } = sunPosition(daysSinceJ2000(ms));
  return wrap(getSiderealHours(ms, longitudeDeg) - ra / 15 + 12, 24);
}

/** True when the Sun is above the horizon, counting refraction and its half width. */
export function isSunUp(ms: number, loc: SkyLocation): boolean {
  const { dec } = sunPosition(daysSinceJ2000(ms));
  const hourAngle = (getSolarHours(ms, loc.lon) - 12) * 15;
  const altitude = Math.asin(sin(loc.lat) * sin(dec) + cos(loc.lat) * cos(dec) * cos(hourAngle)) / RAD;
  return altitude > -0.833;
}

/** Longitude the time zone sits on, using standard time so summer time does not shift the sky. */
export function getTimezoneLongitude(ms: number): number {
  const year = new Date(ms).getFullYear();
  const standard = Math.max(
    new Date(year, 0, 1).getTimezoneOffset(),
    new Date(year, 6, 1).getTimezoneOffset()
  );
  const lon = (-standard / 60) * 15;
  return lon > 180 ? lon - 360 : lon;
}

const NO_SPACE_WEATHER = {
  kp: null,
  kpAt: null,
  windSpeedKmS: null,
  windDensity: null,
  windAt: null,
  bzNt: null,
  bzAt: null
};

/** NOAA values fit to stamp at `ms`, or nulls. Simulated and stale snapshots never pass. */
export function pickSpaceWeather(ms: number, snap: SpaceWeatherSnapshot | null) {
  if (!snap || (snap.source !== 'NOAA_LIVE' && snap.source !== 'CACHED')) return NO_SPACE_WEATHER;
  if (Math.abs(ms - snap.fetchedAt) > MAX_SNAPSHOT_AGE_MS) return NO_SPACE_WEATHER;
  const fresh = (t: number | null, maxAge: number): t is number => t !== null && Math.abs(ms - t) <= maxAge;
  const kpOk = snap.kpIndex !== null && fresh(snap.kpAt, MAX_KP_AGE_MS);
  const windOk = fresh(snap.windAt, MAX_SNAPSHOT_AGE_MS);
  const bzOk = snap.imfBzNt !== null && fresh(snap.magAt, MAX_SNAPSHOT_AGE_MS);
  return {
    kp: kpOk ? snap.kpIndex : null,
    kpAt: kpOk ? snap.kpAt : null,
    windSpeedKmS: windOk ? snap.solarWindSpeedKmS : null,
    windDensity: windOk ? snap.solarWindDensity : null,
    windAt: windOk ? snap.windAt : null,
    bzNt: bzOk ? snap.imfBzNt : null,
    bzAt: bzOk ? snap.magAt : null
  };
}

export function getCosmicContext(
  timestampMs: number,
  longitudeDeg: number,
  opts: { latitudeDeg?: number | null; snapshot?: SpaceWeatherSnapshot | null } = {}
): CosmicContext {
  const moon = getMoon(timestampMs);
  const lat = opts.latitudeDeg ?? null;
  return {
    at: timestampMs,
    ...pickSpaceWeather(timestampMs, opts.snapshot ?? null),
    moonPhaseDeg: round(moon.phaseDeg, 1),
    moonIllumination: round(moon.illumination, 3),
    moonAgeDays: round(moon.ageDays, 2),
    siderealHours: round(getSiderealHours(timestampMs, longitudeDeg), 3),
    solarHours: round(getSolarHours(timestampMs, longitudeDeg), 3),
    sunUp: lat === null ? null : isSunUp(timestampMs, { lat, lon: longitudeDeg }),
    longitudeFrom: lat === null ? 'timezone' : 'location'
  };
}

// ---------------------------------------------------------------------------
// Stored location (optional) and the live snapshot used at save time
// ---------------------------------------------------------------------------

export function loadSkyLocation(): SkyLocation | null {
  try {
    const p = JSON.parse(localStorage.getItem(SKY_LOCATION_STORAGE_KEY) || 'null');
    return p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180
      ? { lat: p.lat, lon: p.lon }
      : null;
  } catch {
    return null;
  }
}

/** Keeps the location on this device only, rounded to 0.1 degrees. */
export function saveSkyLocation(lat: number, lon: number): SkyLocation {
  const loc = { lat: round(lat, 1), lon: round(lon, 1) };
  try {
    localStorage.setItem(SKY_LOCATION_STORAGE_KEY, JSON.stringify(loc));
  } catch {
    // Storage restricted: sky time keeps using the time zone
  }
  return loc;
}

let liveSnapshot: SpaceWeatherSnapshot | null = null;

/** Keeps a recent NOAA snapshot in memory while a real sensor runs. Returns the stop function. */
export function keepSpaceWeatherFresh(): () => void {
  startBeatClock();
  let stopped = false;
  const refresh = () => {
    void fetchLiveSpaceWeather()
      .then(snap => {
        if (!stopped && snap.source !== 'UNAVAILABLE') liveSnapshot = snap;
      })
      .catch(() => {});
  };
  refresh();
  const id = setInterval(refresh, REFRESH_MS);
  return () => {
    stopped = true;
    clearInterval(id);
  };
}

export interface EarthFieldStamp {
  at: number;
  pulsationMhz: number | null;
  pulsationNt: number | null;
  heartCoherence: number | null;
  heartMinutes: number | null;
}

const MAX_EARTH_AGE_MS = 5 * 60_000;
let earthStamp: EarthFieldStamp | null = null;

/** The live Earth field service leaves its newest measured values here. */
export function noteEarthField(stamp: EarthFieldStamp | null): void {
  earthStamp = stamp;
}

/** Measured Earth values fit to stamp at `ms`. Missing ones are left out, never null. */
export function pickEarthField(ms: number, stamp: EarthFieldStamp | null): Partial<CosmicContext> {
  if (!stamp || Math.abs(ms - stamp.at) > MAX_EARTH_AGE_MS) return {};
  const out: Partial<CosmicContext> = {};
  if (stamp.pulsationMhz !== null) out.earthPulsationMhz = round(stamp.pulsationMhz, 1);
  if (stamp.pulsationNt !== null) out.earthPulsationNt = round(stamp.pulsationNt, 3);
  if (stamp.heartCoherence !== null) out.heartEarthCoherence = round(stamp.heartCoherence, 3);
  if (stamp.heartMinutes !== null) out.heartEarthMinutes = round(stamp.heartMinutes, 1);
  return out;
}

/** The stamp for something finishing now. */
export function captureCosmicContext(nowMs: number = Date.now()): CosmicContext {
  const loc = loadSkyLocation();
  return {
    ...getCosmicContext(nowMs, loc?.lon ?? getTimezoneLongitude(nowMs), {
      latitudeDeg: loc?.lat ?? null,
      snapshot: liveSnapshot
    }),
    ...pickEarthField(nowMs, earthStamp)
  };
}
