/**
 * Live Space-Weather & Geomagnetic Telemetry Service
 * Fetches public, keyless CORS-enabled NOAA SWPC JSON feeds with respectful 5-minute caching
 * and deterministic offline/simulated geomagnetic storm presets.
 */

export type SpaceWeatherScenario = 'LIVE_NOAA' | 'QUIET_MIN' | 'UNSETTLED' | 'G2_STORM' | 'G4_SEVERE';

export interface SpaceWeatherSnapshot {
  kpIndex: number;              // 0.0 - 9.0
  solarWindSpeedKmS: number;    // km/s (typical 300 - 800)
  solarWindDensity: number;     // protons/cm^3
  imfBzNt: number;              // nT (negative = southward magnetospheric coupling)
  imfBtNt: number;              // nT total IMF magnitude
  geomagneticState: 'QUIET' | 'UNSETTLED' | 'ACTIVE' | 'STORM';
  source: 'NOAA_LIVE' | 'CACHED' | 'SIMULATED';
  fetchedAt: number;
  kpHistory: { label: string; kp: number }[];
  errorNote?: string;
}

const CACHE_KEY = 'heart_app_noaa_swpc_cache_v1';
const CACHE_TTL_MS = 5 * 60 * 1000; // 5-minute polite cache

function classifyKp(kp: number): SpaceWeatherSnapshot['geomagneticState'] {
  if (kp >= 5.0) return 'STORM';
  if (kp >= 4.0) return 'ACTIVE';
  if (kp >= 3.0) return 'UNSETTLED';
  return 'QUIET';
}

export function getSimulatedSpaceWeather(scenario: Exclude<SpaceWeatherScenario, 'LIVE_NOAA'>): SpaceWeatherSnapshot {
  const presets: Record<
    Exclude<SpaceWeatherScenario, 'LIVE_NOAA'>,
    { kp: number; speed: number; density: number; bz: number; bt: number; curve: number[] }
  > = {
    QUIET_MIN: {
      kp: 1.7,
      speed: 345,
      density: 4.1,
      bz: +1.8,
      bt: 4.6,
      curve: [1.3, 1.7, 1.3, 2.0, 1.7, 1.3, 1.7, 1.7]
    },
    UNSETTLED: {
      kp: 3.3,
      speed: 485,
      density: 7.4,
      bz: -3.2,
      bt: 7.8,
      curve: [2.3, 2.7, 3.0, 3.3, 3.7, 3.3, 3.0, 3.3]
    },
    G2_STORM: {
      kp: 6.0,
      speed: 620,
      density: 14.2,
      bz: -10.4,
      bt: 14.5,
      curve: [3.7, 4.3, 5.0, 5.7, 6.3, 6.0, 5.7, 6.0]
    },
    G4_SEVERE: {
      kp: 8.0,
      speed: 790,
      density: 22.8,
      bz: -18.6,
      bt: 24.2,
      curve: [5.0, 6.3, 7.0, 7.7, 8.3, 8.0, 7.7, 8.0]
    }
  };

  const p = presets[scenario];
  return {
    kpIndex: p.kp,
    solarWindSpeedKmS: p.speed,
    solarWindDensity: p.density,
    imfBzNt: p.bz,
    imfBtNt: p.bt,
    geomagneticState: classifyKp(p.kp),
    source: 'SIMULATED',
    fetchedAt: Date.now(),
    kpHistory: p.curve.map((kp, i) => ({ label: `T-${(7 - i) * 3}h`, kp }))
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 6000): Promise<any> {
  const ctrl = new AbortController();
  const id = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(id);
  }
}

export async function fetchLiveSpaceWeather(forceRefresh = false): Promise<SpaceWeatherSnapshot> {
  // Check local 5-minute cache first
  if (!forceRefresh) {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SpaceWeatherSnapshot;
        if (parsed && Date.now() - parsed.fetchedAt < CACHE_TTL_MS) {
          return { ...parsed, source: 'CACHED' };
        }
      }
    } catch {
      // Ignore corrupt cache
    }
  }

  try {
    const [kpRes, magRes, windRes] = await Promise.allSettled([
      fetchJsonWithTimeout('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json'),
      fetchJsonWithTimeout('https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json'),
      fetchJsonWithTimeout('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json')
    ]);

    let kpIndex = 2.3;
    const kpHistory: { label: string; kp: number }[] = [];
    if (kpRes.status === 'fulfilled' && Array.isArray(kpRes.value) && kpRes.value.length > 0) {
      const arr = kpRes.value;
      const latest = arr[arr.length - 1];
      const parsedKp = Number(latest?.estimated_kp ?? latest?.kp_index ?? 2.3);
      if (Number.isFinite(parsedKp)) kpIndex = +parsedKp.toFixed(1);

      const step = Math.max(1, Math.floor(arr.length / 8));
      for (let i = Math.max(0, arr.length - step * 8); i < arr.length; i += step) {
        const v = Number(arr[i]?.estimated_kp ?? arr[i]?.kp_index ?? kpIndex);
        const tag = String(arr[i]?.time_tag || '').slice(11, 16) || `Pt ${kpHistory.length + 1}`;
        kpHistory.push({ label: tag, kp: +(Number.isFinite(v) ? v : kpIndex).toFixed(1) });
      }
    }

    let imfBzNt = -1.4;
    let imfBtNt = 5.2;
    if (magRes.status === 'fulfilled' && Array.isArray(magRes.value) && magRes.value.length > 0) {
      // Find newest entry with numeric bz_gsm
      for (let i = magRes.value.length - 1; i >= 0; i--) {
        const row = magRes.value[i];
        const bz = Number(row?.bz_gsm);
        const bt = Number(row?.bt);
        if (Number.isFinite(bz)) {
          imfBzNt = +bz.toFixed(1);
          if (Number.isFinite(bt)) imfBtNt = +bt.toFixed(1);
          break;
        }
      }
    }

    let solarWindSpeedKmS = 410;
    let solarWindDensity = 5.4;
    if (windRes.status === 'fulfilled' && Array.isArray(windRes.value) && windRes.value.length > 0) {
      for (let i = windRes.value.length - 1; i >= 0; i--) {
        const row = windRes.value[i];
        const spd = Number(row?.proton_speed);
        const den = Number(row?.proton_density);
        if (Number.isFinite(spd) && spd > 100) {
          solarWindSpeedKmS = Math.round(spd);
          if (Number.isFinite(den)) solarWindDensity = +den.toFixed(1);
          break;
        }
      }
    }

    const anyLive =
      kpRes.status === 'fulfilled' || magRes.status === 'fulfilled' || windRes.status === 'fulfilled';

    if (!anyLive) {
      throw new Error('NOAA SWPC unreachable from current network');
    }

    const snapshot: SpaceWeatherSnapshot = {
      kpIndex,
      solarWindSpeedKmS,
      solarWindDensity,
      imfBzNt,
      imfBtNt,
      geomagneticState: classifyKp(kpIndex),
      source: 'NOAA_LIVE',
      fetchedAt: Date.now(),
      kpHistory:
        kpHistory.length > 0
          ? kpHistory.slice(-8)
          : getSimulatedSpaceWeather('UNSETTLED').kpHistory
    };

    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota errors
    }
    return snapshot;
  } catch (err: any) {
    // Graceful fallback: return previous cache if available, else realistic Unsettled baseline
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SpaceWeatherSnapshot;
        return {
          ...parsed,
          source: 'CACHED',
          errorNote: 'Using last cached NOAA feed (offline fallback).'
        };
      }
    } catch {
      // Ignore
    }
    return {
      ...getSimulatedSpaceWeather('QUIET_MIN'),
      errorNote: err?.message || 'Offline fallback active (NOAA SWPC unavailable).'
    };
  }
}
