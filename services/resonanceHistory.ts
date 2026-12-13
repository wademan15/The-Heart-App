/**
 * Resonance sweep ledger — private localStorage history of completed sweeps,
 * with a tiny pub/sub so every open view stays in sync, plus JSON/CSV export.
 */

export interface ResonanceSweepStep {
  frequency: number;
  pass: 'sweep' | 'refine';
  rsaAmplitude: number;
  lfPower: number;
  phaseDeg: number;
  rmssd: number;
  quality: number;
  score: number;
  valid: boolean;
}

export interface ResonanceSweepRecord {
  id: string;
  timestamp: number;
  protocol: string;
  stepSec: number;
  bestFreq: number;
  refinedFreq: number;
  confidence: number;
  meanHr: number;
  steps: ResonanceSweepStep[];
}

const KEY = 'heart_resonance_sweeps_v1';
const MAX = 100;

type Listener = (records: ResonanceSweepRecord[]) => void;
const listeners = new Set<Listener>();

export function loadResonanceSweeps(): ResonanceSweepRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter(
          (r): r is ResonanceSweepRecord =>
            Boolean(r) &&
            typeof r === 'object' &&
            typeof r.bestFreq === 'number' &&
            Number.isFinite(r.bestFreq) &&
            typeof r.timestamp === 'number' &&
            Number.isFinite(r.timestamp) &&
            r.timestamp >= 0 &&
            r.timestamp <= 8.64e15 &&
            typeof r.confidence === 'number' &&
            Number.isFinite(r.confidence) &&
            typeof r.meanHr === 'number' &&
            Number.isFinite(r.meanHr) &&
            Array.isArray(r.steps)
        )
      : [];
  } catch {
    return [];
  }
}

function save(records: ResonanceSweepRecord[]): ResonanceSweepRecord[] {
  const trimmed = records.slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(trimmed));
  } catch {
    /* storage unavailable: keep in-memory only */
  }
  listeners.forEach((l) => l(trimmed));
  return trimmed;
}

export function subscribeResonanceSweeps(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function appendResonanceSweep(rec: Omit<ResonanceSweepRecord, 'id' | 'timestamp'>): ResonanceSweepRecord[] {
  const now = Date.now();
  return save([{ ...rec, id: `${now}-${Math.random().toString(36).slice(2, 7)}`, timestamp: now }, ...loadResonanceSweeps()]);
}

export function deleteResonanceSweep(id: string): ResonanceSweepRecord[] {
  return save(loadResonanceSweeps().filter((r) => r.id !== id));
}

export function clearResonanceSweeps(): ResonanceSweepRecord[] {
  return save([]);
}

export function buildResonanceCsv(records: ResonanceSweepRecord[]): string {
  const head = 'timestamp,protocol,step_sec,best_bpm,refined_bpm,confidence,mean_hr,step_bpm,pass,rsa_bpm,lf_ms2,phase_deg,rmssd_ms,quality,score,valid';
  const rows: string[] = [head];
  for (const r of records) {
    if (!r || !Array.isArray(r.steps)) continue;
    const iso =
      Number.isFinite(r.timestamp) && r.timestamp >= -8.64e15 && r.timestamp <= 8.64e15
        ? new Date(r.timestamp).toISOString()
        : '';
    for (const s of r.steps) {
      if (!s) continue;
      const nOr = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
      rows.push(
        [
          iso,
          r.protocol || '',
          nOr(r.stepSec),
          nOr(r.bestFreq),
          nOr(r.refinedFreq, nOr(r.bestFreq)),
          nOr(r.confidence).toFixed(2),
          nOr(r.meanHr).toFixed(1),
          nOr(s.frequency),
          nOr(s.pass),
          nOr(s.rsaAmplitude).toFixed(2),
          nOr(s.lfPower).toFixed(0),
          nOr(s.phaseDeg).toFixed(0),
          nOr(s.rmssd).toFixed(1),
          nOr(s.quality).toFixed(2),
          nOr(s.score).toFixed(3),
          s.valid ? 1 : 0
        ].join(',')
      );
    }
  }
  return rows.join('\n');
}

export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
