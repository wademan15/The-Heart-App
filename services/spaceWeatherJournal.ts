/**
 * Geo-HRV Journal: local, reactive log pairing NOAA geomagnetic conditions with the user's
 * own HRV so quiet days and storm days can be compared over time.
 * Stored only in this browser (localStorage); never sent anywhere.
 */

export interface GeoHrvEntry {
  id: string;
  t: number;
  kp: number;
  gScale: number;
  bz: number | null;
  windSpeed: number | null;
  /** Rolling-average spectral coherence (0–100). */
  coherence: number;
  rmssd: number | null;
  vlfPct: number | null;
  schumann: number | null;
  source: 'NOAA_LIVE' | 'CACHED';
  auto: boolean;
  note?: string;
}

const KEY = 'heart_app_geo_hrv_journal_v1';
const MAX_ENTRIES = 2000;
type Listener = (entries: GeoHrvEntry[]) => void;
const listeners = new Set<Listener>();

let memo: GeoHrvEntry[] | null = null;

export function loadGeoHrvJournal(): GeoHrvEntry[] {
  if (memo) return memo;
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    memo = Array.isArray(parsed)
      ? parsed.filter(
          (e): e is GeoHrvEntry =>
            Boolean(e) &&
            typeof e === 'object' &&
            typeof e.t === 'number' &&
            Number.isFinite(e.t) &&
            e.t >= 0 &&
            e.t <= 8.64e15 &&
            typeof e.kp === 'number' &&
            Number.isFinite(e.kp)
        )
      : [];
  } catch {
    memo = [];
  }
  return memo;
}

function save(entries: GeoHrvEntry[]) {
  memo = entries.slice(-MAX_ENTRIES);
  try {
    localStorage.setItem(KEY, JSON.stringify(memo));
  } catch {
    // Ignore storage quota errors; in-memory copy still updates
  }
  listeners.forEach(fn => fn(memo as GeoHrvEntry[]));
}

export function subscribeGeoHrvJournal(fn: Listener): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      memo = null;
      fn(loadGeoHrvJournal());
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

export function appendGeoHrvEntry(entry: Omit<GeoHrvEntry, 'id'>): GeoHrvEntry {
  const full: GeoHrvEntry = { ...entry, id: `${entry.t.toString(36)}-${Math.random().toString(36).slice(2, 7)}` };
  save([...loadGeoHrvJournal(), full].sort((a, b) => a.t - b.t));
  return full;
}

export function deleteGeoHrvEntry(id: string) {
  save(loadGeoHrvJournal().filter(e => e.id !== id));
}

export function updateGeoHrvNote(id: string, note: string) {
  save(loadGeoHrvJournal().map(e => (e.id === id ? { ...e, note: note.trim() || undefined } : e)));
}

export function clearGeoHrvJournal() {
  save([]);
}

export function geoHrvJournalToCsv(entries: GeoHrvEntry[]): string {
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s.trim())) {
      s = `'${s}`;
    }
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['timestamp_utc', 'kp', 'g_scale', 'imf_bz_nt', 'wind_km_s', 'coherence', 'rmssd_ms', 'vlf_pct', 'schumann', 'source', 'auto', 'note'];
  const rows = entries.map(e => {
    const iso =
      Number.isFinite(e.t) && e.t >= -8.64e15 && e.t <= 8.64e15 ? new Date(e.t).toISOString() : '';
    return [iso, e.kp, e.gScale, e.bz, e.windSpeed, e.coherence, e.rmssd, e.vlfPct, e.schumann, e.source, e.auto, e.note]
      .map(esc)
      .join(',');
  });
  return [header.join(','), ...rows].join('\n');
}

export const MIN_KP_BAND_SAMPLES = 3;

export interface KpBandStats {
  label: string;
  n: number;
  coherenceMean: number | null;
  /** Sample standard deviation (n - 1 denominator) of coherence in this Kp band. */
  sd: number | null;
  coherenceSd: number | null;
  rmssdMean: number | null;
  rmssdSd: number | null;
  /** True only when n >= MIN_KP_BAND_SAMPLES (3) for meaningful band comparisons. */
  comparable: boolean;
}

/** Compare HRV on quiet (Kp < 4), active (4 <= Kp < 5) and storm (Kp >= 5) entries. */
export function summarizeByKpBand(entries: GeoHrvEntry[]): KpBandStats[] {
  const bands: { label: string; test: (kp: number) => boolean }[] = [
    { label: 'Quiet', test: kp => kp < 4 },
    { label: 'Active', test: kp => kp >= 4 && kp < 5 },
    { label: 'Storm', test: kp => kp >= 5 }
  ];
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const sampleSd = (xs: number[], m: number | null) => {
    if (m === null || xs.length < 2) return null;
    const varSum = xs.reduce((acc, v) => acc + (v - m) * (v - m), 0);
    return Math.sqrt(varSum / (xs.length - 1));
  };
  return bands.map(b => {
    const sel = entries.filter(e => e && typeof e.kp === 'number' && Number.isFinite(e.kp) && b.test(e.kp));
    const cohs = sel
      .map(e => e.coherence)
      .filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
    const rmssds = sel
      .map(e => e.rmssd)
      .filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0);
    const coherenceMean = mean(cohs);
    const coherenceSd = sampleSd(cohs, coherenceMean);
    const rmssdMean = mean(rmssds);
    const rmssdSd = sampleSd(rmssds, rmssdMean);
    return {
      label: b.label,
      n: sel.length,
      coherenceMean,
      sd: coherenceSd,
      coherenceSd,
      rmssdMean,
      rmssdSd,
      comparable: sel.length >= MIN_KP_BAND_SAMPLES
    };
  });
}
