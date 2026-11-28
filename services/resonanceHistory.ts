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
    return Array.isArray(parsed) ? parsed.filter((r) => r && typeof r.bestFreq === 'number') : [];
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
    for (const s of r.steps) {
      rows.push(
        [
          new Date(r.timestamp).toISOString(),
          r.protocol,
          r.stepSec,
          r.bestFreq,
          r.refinedFreq,
          r.confidence.toFixed(2),
          r.meanHr.toFixed(1),
          s.frequency,
          s.pass,
          s.rsaAmplitude.toFixed(2),
          s.lfPower.toFixed(0),
          s.phaseDeg.toFixed(0),
          s.rmssd.toFixed(1),
          s.quality.toFixed(2),
          s.score.toFixed(3),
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
