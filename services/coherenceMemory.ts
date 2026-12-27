/**
 * On-Device Adaptive Coherence Memory & Circadian Baseline Engine
 * Private local browser storage (localStorage ledger with JSON/CSV export/import),
 * reactive cross-module pub/sub bus, circadian window z-scoring, and contextual
 * cadence resonance optimization.
 */

import { MAX_GUIDED_RESONANCE_CADENCE_BPM } from './rhythmSmoothness.ts';

export type CircadianBucket = 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT';

export type SessionContextTag =
  | 'Breathwork'
  | 'Meditation'
  | 'Morning Check-in'
  | 'Rest'
  | 'Post-Exercise'
  | 'Auto'
  | 'Dyadic';

export type CaptureMode = 'settled' | 'instant' | 'auto';

export type CoherenceSourceMetricType =
  | 'SPECTRAL'
  | 'RESONANCE_SCAN'
  | 'MAYER'
  | 'CPC'
  | 'DYADIC';

export interface CoherenceSessionRecord {
  id: string;
  timestamp: number;
  circadianBucket: CircadianBucket;
  bpm: number;
  rmssd: number;
  coherenceScore: number;
  /** 0 where the screen that saved the session does not measure it. */
  syntropyIndex: number;
  breathCadenceBpm: number | null;
  sourceMetricType?: CoherenceSourceMetricType;
  tag?: SessionContextTag;
  captureMode?: CaptureMode;
  note?: string;
}

/** What a session says for its breathing pace: its coherence, and its order score where that was measured. */
function paceReward(r: CoherenceSessionRecord): number {
  const num = (v: number) => (Number.isFinite(v) ? v : 0);
  const coherence = num(r.coherenceScore);
  return num(r.syntropyIndex) > 0 ? coherence * 0.65 + r.syntropyIndex * 0.35 : coherence;
}

export interface CircadianStats {
  bucket: CircadianBucket;
  count: number;
  meanCoherence: number;
  sdCoherence: number;
  meanRmssd: number;
  sdRmssd: number;
  meanLnRmssd: number | null;
  sdLnRmssd: number | null;
  meanBpm: number;
  bestCadenceBpm: number | null;
}

export interface CadenceBinStat {
  cadenceBpm: number;
  count: number;
  rawMeanReward: number;
  shrunkReward: number;
  meanCoherence: number;
  meanRmssd: number;
  isRecommended: boolean;
}

export interface ResonanceRecommendation {
  hasEnoughData: boolean;
  confidence: 'LOW' | 'BUILDING' | 'HIGH';
  recommendedCadenceBpm: number;
  recommendedInhaleSec: number;
  recommendedExhaleSec: number;
  expectedCoherenceGain: number;
  bestCircadianWindow: CircadianBucket | null;
  windowRecommendedCadenceBpm: number | null;
  trendDeltaCoherence: number | null;
  trendDeltaRmssd: number | null;
  cadenceBins: CadenceBinStat[];
  rationale: string;
  intuitiveRationale: string;
}

export interface PersonalZScores {
  coherenceZ: number | null;
  rmssdZ: number | null;
}

export const CIRCADIAN_BUCKETS: CircadianBucket[] = [
  'MORNING',
  'AFTERNOON',
  'EVENING',
  'NIGHT'
];

export const CIRCADIAN_BUCKET_META: Record<
  CircadianBucket,
  { label: string; shortLabel: string; hoursLabel: string }
> = {
  MORNING: { label: 'Morning', shortLabel: 'Morn', hoursLabel: '05:00–11:00' },
  AFTERNOON: { label: 'Afternoon', shortLabel: 'Aftn', hoursLabel: '11:00–17:00' },
  EVENING: { label: 'Evening', shortLabel: 'Eve', hoursLabel: '17:00–22:00' },
  NIGHT: { label: 'Night', shortLabel: 'Night', hoursLabel: '22:00–05:00' }
};

export const SESSION_CONTEXT_TAGS: SessionContextTag[] = [
  'Breathwork',
  'Meditation',
  'Morning Check-in',
  'Rest',
  'Post-Exercise'
];

const STORAGE_KEY = 'heart_app_coherence_memory_v1';
const MAX_RECORDS = 200;

type SessionListener = (records: CoherenceSessionRecord[]) => void;
const listeners = new Set<SessionListener>();
let storageListenerAttached = false;

function notifyListeners(records: CoherenceSessionRecord[]): void {
  listeners.forEach(fn => {
    try {
      fn(records);
    } catch {
      // Isolate listener errors
    }
  });
}

function ensureStorageListener(): void {
  if (storageListenerAttached || typeof window === 'undefined') return;
  storageListenerAttached = true;
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      notifyListeners(loadCoherenceSessions());
    }
  });
}

export function subscribeCoherenceSessions(listener: SessionListener): () => void {
  ensureStorageListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCircadianBucket(date: Date = new Date()): CircadianBucket {
  const h = date.getHours();
  if (h >= 5 && h < 11) return 'MORNING';
  if (h >= 11 && h < 17) return 'AFTERNOON';
  if (h >= 17 && h < 22) return 'EVENING';
  return 'NIGHT';
}

function sanitizePacedCadence(val: number | null | undefined): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  // Spontaneous/unpaced breathing (> 8.5 BPM guided ceiling) or invalid rates (< 3.5 BPM) remain null
  if (val < 3.5 || val > MAX_GUIDED_RESONANCE_CADENCE_BPM) return null;
  return +val.toFixed(1);
}

export function loadCoherenceSessions(): CoherenceSessionRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (r: unknown): r is CoherenceSessionRecord =>
          Boolean(r) &&
          typeof r === 'object' &&
          typeof (r as CoherenceSessionRecord).timestamp === 'number' &&
          Number.isFinite((r as CoherenceSessionRecord).timestamp) &&
          (r as CoherenceSessionRecord).timestamp >= 0 &&
          (r as CoherenceSessionRecord).timestamp <= 8.64e15 &&
          typeof (r as CoherenceSessionRecord).coherenceScore === 'number' &&
          Number.isFinite((r as CoherenceSessionRecord).coherenceScore) &&
          typeof (r as CoherenceSessionRecord).rmssd === 'number' &&
          Number.isFinite((r as CoherenceSessionRecord).rmssd)
      )
      .map(r => ({
        ...r,
        bpm: typeof r.bpm === 'number' && Number.isFinite(r.bpm) ? r.bpm : 0,
        syntropyIndex:
          typeof r.syntropyIndex === 'number' && Number.isFinite(r.syntropyIndex) ? r.syntropyIndex : 0,
        breathCadenceBpm: sanitizePacedCadence(r.breathCadenceBpm)
      }));
  } catch {
    return [];
  }
}

export function saveCoherenceSessions(records: CoherenceSessionRecord[]): void {
  const trimmed = records.slice(0, MAX_RECORDS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota issues
  }
  notifyListeners(trimmed);
}

export function appendCoherenceSession(
  record: Omit<CoherenceSessionRecord, 'id' | 'timestamp' | 'circadianBucket'>
): CoherenceSessionRecord[] {
  const now = new Date();
  const next: CoherenceSessionRecord = {
    ...record,
    breathCadenceBpm: sanitizePacedCadence(record.breathCadenceBpm),
    id: `${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now.getTime(),
    circadianBucket: getCircadianBucket(now)
  };
  const updated = [next, ...loadCoherenceSessions()].slice(0, MAX_RECORDS);
  saveCoherenceSessions(updated);
  return updated;
}

export function deleteCoherenceSession(id: string): CoherenceSessionRecord[] {
  const updated = loadCoherenceSessions().filter(r => r.id !== id);
  saveCoherenceSessions(updated);
  return updated;
}

export function updateCoherenceSessionNote(
  id: string,
  note: string,
  tag?: SessionContextTag
): CoherenceSessionRecord[] {
  const cleanNote = note.trim().slice(0, 200);
  const updated = loadCoherenceSessions().map(r => {
    if (r.id !== id) return r;
    return {
      ...r,
      note: cleanNote || undefined,
      tag: tag !== undefined ? tag : r.tag
    };
  });
  saveCoherenceSessions(updated);
  return updated;
}

export function computeCircadianBaselines(
  records: CoherenceSessionRecord[]
): Record<CircadianBucket, CircadianStats> {
  const out = {} as Record<CircadianBucket, CircadianStats>;

  for (const bucket of CIRCADIAN_BUCKETS) {
    const sub = records.filter(r => r.circadianBucket === bucket);
    if (sub.length === 0) {
      out[bucket] = {
        bucket,
        count: 0,
        meanCoherence: 0,
        sdCoherence: 0,
        meanRmssd: 0,
        sdRmssd: 0,
        meanLnRmssd: null,
        sdLnRmssd: null,
        meanBpm: 0,
        bestCadenceBpm: null
      };
      continue;
    }

    const n = sub.length;
    const numOr = (v: unknown, fb = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
    const meanCoh = sub.reduce((a, b) => a + numOr(b.coherenceScore), 0) / n;
    const meanR = sub.reduce((a, b) => a + numOr(b.rmssd), 0) / n;
    const validBpms = sub.filter(r => typeof r.bpm === 'number' && Number.isFinite(r.bpm) && r.bpm > 0);
    const meanBpm =
      validBpms.length > 0
        ? validBpms.reduce((a, b) => a + b.bpm, 0) / validBpms.length
        : 0;

    // Sample standard deviation (Bessel correction n - 1)
    const denom = n > 1 ? n - 1 : 1;
    const varCoh =
      n > 1
        ? sub.reduce((a, b) => a + Math.pow(numOr(b.coherenceScore) - meanCoh, 2), 0) / denom
        : 0;
    const varR =
      n > 1 ? sub.reduce((a, b) => a + Math.pow(numOr(b.rmssd) - meanR, 2), 0) / denom : 0;

    // Log-transformed RMSSD stats for skew-corrected Z-scores
    const lnRmssds = sub.filter(r => typeof r.rmssd === 'number' && Number.isFinite(r.rmssd) && r.rmssd > 0).map(r => Math.log(r.rmssd));
    let meanLnRmssd: number | null = null;
    let sdLnRmssd: number | null = null;
    if (lnRmssds.length > 0) {
      meanLnRmssd = lnRmssds.reduce((a, b) => a + b, 0) / lnRmssds.length;
      if (lnRmssds.length > 1) {
        const varLn =
          lnRmssds.reduce((a, b) => a + Math.pow(b - meanLnRmssd!, 2), 0) / (lnRmssds.length - 1);
        sdLnRmssd = +Math.max(0.15, Math.sqrt(varLn)).toFixed(4);
      } else {
        sdLnRmssd = 0.25;
      }
      meanLnRmssd = +meanLnRmssd.toFixed(4);
    }

    // Best paced cadence observed within this window (exclude unpaced / > 8.5 BPM)
    const binMap = new Map<number, { scoreSum: number; count: number }>();
    sub.forEach(r => {
      const cad = sanitizePacedCadence(r.breathCadenceBpm);
      if (cad === null) return;
      const bin = Math.round(Math.max(4.0, Math.min(8.0, cad)) * 2) / 2;
      const reward = paceReward(r);
      const prev = binMap.get(bin) || { scoreSum: 0, count: 0 };
      binMap.set(bin, { scoreSum: prev.scoreSum + reward, count: prev.count + 1 });
    });

    let bestCadence: number | null = null;
    let bestScore = -1;
    binMap.forEach((st, cad) => {
      const mean = st.scoreSum / st.count;
      if (mean > bestScore) {
        bestScore = mean;
        bestCadence = cad;
      }
    });

    out[bucket] = {
      bucket,
      count: n,
      meanCoherence: +meanCoh.toFixed(1),
      sdCoherence: +Math.max(4, Math.sqrt(varCoh)).toFixed(1),
      meanRmssd: +meanR.toFixed(1),
      sdRmssd: +Math.max(5, Math.sqrt(varR)).toFixed(1),
      meanLnRmssd,
      sdLnRmssd,
      meanBpm: +meanBpm.toFixed(1),
      bestCadenceBpm: bestCadence
    };
  }
  return out;
}

export function computePersonalZScores(
  live: { coherenceScore: number; rmssd: number },
  stats: CircadianStats
): PersonalZScores {
  if (stats.count < 2) {
    return { coherenceZ: null, rmssdZ: null };
  }
  const coherenceZ = +(
    (live.coherenceScore - stats.meanCoherence) /
    Math.max(4, stats.sdCoherence)
  ).toFixed(2);

  let rmssdZ: number | null = null;
  if (live.rmssd > 0 && stats.meanLnRmssd !== null && stats.sdLnRmssd !== null) {
    rmssdZ = +(
      (Math.log(live.rmssd) - stats.meanLnRmssd) /
      Math.max(0.15, stats.sdLnRmssd)
    ).toFixed(2);
  } else if (live.rmssd > 0) {
    rmssdZ = +(
      (live.rmssd - stats.meanRmssd) /
      Math.max(5, stats.sdRmssd)
    ).toFixed(2);
  }

  return { coherenceZ, rmssdZ };
}

export function computeCadenceSplit(cadenceBpm: number): {
  inhaleSec: number;
  exhaleSec: number;
} {
  const clamped = Math.max(4.0, Math.min(8.0, cadenceBpm));
  const cycleSec = Math.round((60 / clamped) * 10) / 10;
  // Slightly extended exhale (45/55 split) enhances vagal RSA brake while preserving exact 60/bpm cycle
  const inhaleSec = +(Math.round(cycleSec * 0.45 * 10) / 10).toFixed(1);
  const exhaleSec = +(cycleSec - inhaleSec).toFixed(1);
  return { inhaleSec, exhaleSec };
}

const COMPARABLE_PACED_METRICS = new Set<CoherenceSourceMetricType>([
  'SPECTRAL',
  'RESONANCE_SCAN',
  'MAYER'
]);

/**
 * Lightweight on-device contextual optimizer (elapsed-day recency-weighted cadence reward model).
 * Evaluates recorded paced breath cadences against achieved coherence & syntropy with
 * Empirical-Bayes shrinkage to recommend optimal pacing.
 */
export function computeOptimalResonance(
  records: CoherenceSessionRecord[],
  activeBucket?: CircadianBucket
): ResonanceRecommendation {
  const binStats = new Map<
    number,
    {
      weightSum: number;
      scoreSum: number;
      rawScoreSum: number;
      cohSum: number;
      rmssdSum: number;
      count: number;
    }
  >();

  // Filter strictly to paced records (exclude null and spontaneous > 8.5 BPM)
  const pacedAll = records.filter(r => sanitizePacedCadence(r.breathCadenceBpm) !== null);
  // Prioritize comparable paced-coherence entries (SPECTRAL / RESONANCE_SCAN / MAYER / legacy untagged)
  const comparablePaced = pacedAll.filter(
    r => !r.sourceMetricType || COMPARABLE_PACED_METRICS.has(r.sourceMetricType)
  );
  const optRecords = comparablePaced.length >= 3 ? comparablePaced : pacedAll;

  const nowMs = Date.now();
  let globalWeightedSum = 0;
  let globalWeightTotal = 0;

  optRecords.forEach(r => {
    const cad = sanitizePacedCadence(r.breathCadenceBpm);
    if (cad === null) return;
    const ts = typeof r.timestamp === 'number' && Number.isFinite(r.timestamp) ? r.timestamp : nowMs;
    const cohVal = typeof r.coherenceScore === 'number' && Number.isFinite(r.coherenceScore) ? r.coherenceScore : 0;
    const rmssdVal = typeof r.rmssd === 'number' && Number.isFinite(r.rmssd) ? r.rmssd : 0;
    const ageDays = Math.max(0, (nowMs - ts) / 86_400_000);
    const recencyWeight = Math.exp(-ageDays / 14);
    const reward = paceReward(r);
    globalWeightedSum += reward * recencyWeight;
    globalWeightTotal += recencyWeight;
    const bin = Math.round(Math.max(4.0, Math.min(8.0, cad)) * 2) / 2;
    const prev = binStats.get(bin) || {
      weightSum: 0,
      scoreSum: 0,
      rawScoreSum: 0,
      cohSum: 0,
      rmssdSum: 0,
      count: 0
    };
    binStats.set(bin, {
      weightSum: prev.weightSum + recencyWeight,
      scoreSum: prev.scoreSum + reward * recencyWeight,
      rawScoreSum: prev.rawScoreSum + reward,
      cohSum: prev.cohSum + cohVal,
      rmssdSum: prev.rmssdSum + rmssdVal,
      count: prev.count + 1
    });
  });

  const globalMean = globalWeightTotal > 0 ? globalWeightedSum / globalWeightTotal : 0;

  // Rolling momentum: recent 5 vs prior 5 (or split halves when 4..9 records)
  let trendDeltaCoherence: number | null = null;
  let trendDeltaRmssd: number | null = null;
  if (records.length >= 4) {
    const span = Math.min(5, Math.floor(records.length / 2));
    const recent = records.slice(0, span);
    const prior = records.slice(span, span * 2);
    const recentCoh = recent.reduce((a, b) => a + b.coherenceScore, 0) / recent.length;
    const priorCoh = prior.reduce((a, b) => a + b.coherenceScore, 0) / prior.length;
    const recentRmssd = recent.reduce((a, b) => a + b.rmssd, 0) / recent.length;
    const priorRmssd = prior.reduce((a, b) => a + b.rmssd, 0) / prior.length;
    trendDeltaCoherence = +(recentCoh - priorCoh).toFixed(1);
    trendDeltaRmssd = +(recentRmssd - priorRmssd).toFixed(1);
  }

  const baselines = computeCircadianBaselines(records);
  let bestWindow: CircadianBucket | null = null;
  let bestWindowCoh = -1;
  CIRCADIAN_BUCKETS.forEach(b => {
    if (baselines[b].count > 0 && baselines[b].meanCoherence > bestWindowCoh) {
      bestWindowCoh = baselines[b].meanCoherence;
      bestWindow = b;
    }
  });

  if (optRecords.length < 3 || binStats.size === 0) {
    const partialBins: CadenceBinStat[] = [];
    for (let c = 4.0; c <= 8.01; c += 0.5) {
      const bin = +c.toFixed(1);
      const st = binStats.get(bin);
      partialBins.push({
        cadenceBpm: bin,
        count: st ? st.count : 0,
        rawMeanReward: st ? +(st.rawScoreSum / st.count).toFixed(1) : 0,
        shrunkReward: st ? +(st.rawScoreSum / st.count).toFixed(1) : 0,
        meanCoherence: st ? +(st.cohSum / st.count).toFixed(1) : 0,
        meanRmssd: st ? +(st.rmssdSum / st.count).toFixed(1) : 0,
        isRecommended: bin === 6.0
      });
    }
    return {
      hasEnoughData: false,
      confidence: 'LOW',
      recommendedCadenceBpm: 6.0,
      recommendedInhaleSec: 4.5,
      recommendedExhaleSec: 5.5,
      expectedCoherenceGain: 0,
      bestCircadianWindow: bestWindow,
      windowRecommendedCadenceBpm: null,
      trendDeltaCoherence,
      trendDeltaRmssd,
      cadenceBins: partialBins,
      rationale:
        'Record at least 3 paced snapshots (4.0-8.5 BPM) to personalize your resonance cadence via Empirical-Bayes shrinkage.',
      intuitiveRationale:
        'Save at least 3 guided breathing snapshots at different paces so the app can learn which breathing speed calms your heart best.'
    };
  }

  let bestCadence = 6.0;
  let bestMeanScore = -1;
  const shrunkByBin = new Map<number, number>();
  binStats.forEach((st, cadence) => {
    // Empirical-Bayes shrinkage toward global mean so single lucky points do not overfit
    const shrunk = (st.scoreSum + globalMean * 0.8) / (st.weightSum + 0.8);
    shrunkByBin.set(cadence, shrunk);
    if (shrunk > bestMeanScore) {
      bestMeanScore = shrunk;
      bestCadence = cadence;
    }
  });

  const cadenceBins: CadenceBinStat[] = [];
  for (let c = 4.0; c <= 8.01; c += 0.5) {
    const bin = +c.toFixed(1);
    const st = binStats.get(bin);
    cadenceBins.push({
      cadenceBpm: bin,
      count: st ? st.count : 0,
      rawMeanReward: st ? +(st.rawScoreSum / st.count).toFixed(1) : 0,
      shrunkReward: st ? +(shrunkByBin.get(bin) ?? 0).toFixed(1) : 0,
      meanCoherence: st ? +(st.cohSum / st.count).toFixed(1) : 0,
      meanRmssd: st ? +(st.rmssdSum / st.count).toFixed(1) : 0,
      isRecommended: bin === bestCadence
    });
  }

  const { inhaleSec, exhaleSec } = computeCadenceSplit(bestCadence);
  const expectedGain = Math.max(0, Math.round(bestMeanScore - globalMean));
  const confidence: 'LOW' | 'BUILDING' | 'HIGH' =
    optRecords.length >= 12 && binStats.size >= 2
      ? 'HIGH'
      : optRecords.length >= 5
        ? 'BUILDING'
        : 'LOW';

  const windowStats = activeBucket ? baselines[activeBucket] : null;
  const windowRecommendedCadenceBpm =
    windowStats && windowStats.count >= 3 ? windowStats.bestCadenceBpm : null;

  return {
    hasEnoughData: true,
    confidence,
    recommendedCadenceBpm: bestCadence,
    recommendedInhaleSec: inhaleSec,
    recommendedExhaleSec: exhaleSec,
    expectedCoherenceGain: expectedGain,
    bestCircadianWindow: bestWindow,
    windowRecommendedCadenceBpm,
    trendDeltaCoherence,
    trendDeltaRmssd,
    cadenceBins,
    rationale: `Empirical-Bayes shrinkage over ${optRecords.length} paced sessions (${confidence.toLowerCase()} confidence): ${bestCadence.toFixed(1)} BPM (${inhaleSec}s in / ${exhaleSec}s out) yields your strongest recency-weighted coherence + syntropy reward${expectedGain > 0 ? ` (+${expectedGain} pts vs. mean)` : ''}.`,
    intuitiveRationale: `From your ${optRecords.length} paced sessions, breathing around ${bestCadence.toFixed(1)} breaths/min (${inhaleSec}s in, ${exhaleSec}s out) produces your smoothest, calmest heart rhythm.`
  };
}

function escapeCsvCell(val: string | number | undefined): string {
  if (val === undefined) return '';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '';
  let s = String(val);
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s.trim())) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCoherenceCsv(records: CoherenceSessionRecord[]): string {
  const header = [
    'timestamp_iso',
    'circadian_window',
    'coherence_pct',
    'rmssd_ms',
    'bpm',
    'syntropy_index',
    'breath_cadence_bpm',
    'source_metric_type',
    'tag',
    'capture_mode',
    'note'
  ].join(',');

  const rows = records.map(r => {
    const iso =
      Number.isFinite(r.timestamp) && r.timestamp >= -8.64e15 && r.timestamp <= 8.64e15
        ? new Date(r.timestamp).toISOString()
        : '';
    return [
      iso,
      r.circadianBucket,
      Number.isFinite(r.coherenceScore) ? Math.round(r.coherenceScore) : 0,
      Number.isFinite(r.rmssd) ? r.rmssd.toFixed(1) : '0.0',
      Number.isFinite(r.bpm) ? Math.round(r.bpm) : 0,
      r.syntropyIndex > 0 ? Math.round(r.syntropyIndex) : '',
      r.breathCadenceBpm !== null && Number.isFinite(r.breathCadenceBpm)
        ? r.breathCadenceBpm.toFixed(1)
        : '',
      r.sourceMetricType || '',
      r.tag || '',
      r.captureMode || '',
      r.note || ''
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [header, ...rows].join('\n');
}
