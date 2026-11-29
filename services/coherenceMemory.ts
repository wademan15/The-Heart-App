/**
 * On-Device Adaptive Coherence Memory & Circadian Baseline Engine
 * Private local browser storage (localStorage ledger with JSON/CSV export/import),
 * reactive cross-module pub/sub bus, circadian window z-scoring, and contextual
 * cadence resonance optimization.
 */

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

export interface CoherenceSessionRecord {
  id: string;
  timestamp: number;
  circadianBucket: CircadianBucket;
  bpm: number;
  rmssd: number;
  coherenceScore: number;
  syntropyIndex: number;
  breathCadenceBpm: number;
  tag?: SessionContextTag;
  captureMode?: CaptureMode;
  note?: string;
}

export interface CircadianStats {
  bucket: CircadianBucket;
  count: number;
  meanCoherence: number;
  sdCoherence: number;
  meanRmssd: number;
  sdRmssd: number;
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

export function loadCoherenceSessions(): CoherenceSessionRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r: unknown): r is CoherenceSessionRecord =>
        Boolean(r) &&
        typeof (r as CoherenceSessionRecord).timestamp === 'number' &&
        typeof (r as CoherenceSessionRecord).coherenceScore === 'number' &&
        typeof (r as CoherenceSessionRecord).rmssd === 'number'
    );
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
        meanBpm: 0,
        bestCadenceBpm: null
      };
      continue;
    }

    const meanCoh = sub.reduce((a, b) => a + b.coherenceScore, 0) / sub.length;
    const meanR = sub.reduce((a, b) => a + b.rmssd, 0) / sub.length;
    const validBpms = sub.filter(r => r.bpm > 0);
    const meanBpm =
      validBpms.length > 0
        ? validBpms.reduce((a, b) => a + b.bpm, 0) / validBpms.length
        : 0;
    const varCoh =
      sub.reduce((a, b) => a + Math.pow(b.coherenceScore - meanCoh, 2), 0) / sub.length;
    const varR = sub.reduce((a, b) => a + Math.pow(b.rmssd - meanR, 2), 0) / sub.length;

    // Best cadence observed within this window
    const binMap = new Map<number, { scoreSum: number; count: number }>();
    sub.forEach(r => {
      const bin = Math.round(Math.max(4.0, Math.min(8.0, r.breathCadenceBpm || 6.0)) * 2) / 2;
      const reward = r.coherenceScore * 0.65 + r.syntropyIndex * 0.35;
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
      count: sub.length,
      meanCoherence: +meanCoh.toFixed(1),
      sdCoherence: +Math.max(4, Math.sqrt(varCoh)).toFixed(1),
      meanRmssd: +meanR.toFixed(1),
      sdRmssd: +Math.max(5, Math.sqrt(varR)).toFixed(1),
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
  const rmssdZ = +(
    (live.rmssd - stats.meanRmssd) /
    Math.max(5, stats.sdRmssd)
  ).toFixed(2);
  return { coherenceZ, rmssdZ };
}

export function computeCadenceSplit(cadenceBpm: number): {
  inhaleSec: number;
  exhaleSec: number;
} {
  const clamped = Math.max(4.0, Math.min(8.0, cadenceBpm));
  const cycleSec = 60 / clamped;
  // Slightly extended exhale (45/55 split) enhances vagal RSA brake
  const inhaleSec = +(Math.round(cycleSec * 0.45 * 2) / 2).toFixed(1);
  const exhaleSec = +(Math.round(cycleSec * 0.55 * 2) / 2).toFixed(1);
  return { inhaleSec, exhaleSec };
}

/**
 * Lightweight on-device contextual optimizer (exponentially recency-weighted cadence reward model).
 * Evaluates recorded breath cadences against achieved coherence & syntropy to recommend optimal pacing.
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

  let globalMean = 0;
  records.forEach((r, idx) => {
    const recencyWeight = Math.exp(-idx * 0.04); // Newer sessions weigh slightly more
    const reward = r.coherenceScore * 0.65 + r.syntropyIndex * 0.35;
    globalMean += reward;
    const bin = Math.round(Math.max(4.0, Math.min(8.0, r.breathCadenceBpm || 6.0)) * 2) / 2;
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
      cohSum: prev.cohSum + r.coherenceScore,
      rmssdSum: prev.rmssdSum + r.rmssd,
      count: prev.count + 1
    });
  });
  if (records.length > 0) {
    globalMean /= records.length;
  }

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

  if (records.length < 3) {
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
      recommendedInhaleSec: 5.0,
      recommendedExhaleSec: 5.0,
      expectedCoherenceGain: 0,
      bestCircadianWindow: bestWindow,
      windowRecommendedCadenceBpm: null,
      trendDeltaCoherence,
      trendDeltaRmssd,
      cadenceBins: partialBins,
      rationale:
        'Record at least 3 snapshots across your day to personalize your circadian resonance cadence.',
      intuitiveRationale:
        'Save at least 3 snapshots at different times of day so the app can learn which breathing speed calms your heart best.'
    };
  }

  let bestCadence = 6.0;
  let bestMeanScore = -1;
  const shrunkByBin = new Map<number, number>();
  binStats.forEach((st, cadence) => {
    // Upper-confidence shrinkage toward global mean so single lucky points don't overfit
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
    records.length >= 12 && binStats.size >= 2
      ? 'HIGH'
      : records.length >= 5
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
    rationale: `Learned from ${records.length} local sessions (${confidence.toLowerCase()} confidence): ${bestCadence.toFixed(1)} BPM (${inhaleSec}s in / ${exhaleSec}s out) yields your strongest composite coherence + syntropy reward${expectedGain > 0 ? ` (+${expectedGain} pts vs. mean)` : ''}.`,
    intuitiveRationale: `From your ${records.length} saved sessions, breathing around ${bestCadence.toFixed(1)} breaths/min (${inhaleSec}s in, ${exhaleSec}s out) produces your smoothest, calmest heart rhythm.`
  };
}

function escapeCsvCell(val: string | number | undefined): string {
  const s = val === undefined ? '' : String(val);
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
    'tag',
    'capture_mode',
    'note'
  ].join(',');

  const rows = records.map(r =>
    [
      new Date(r.timestamp).toISOString(),
      r.circadianBucket,
      Math.round(r.coherenceScore),
      r.rmssd.toFixed(1),
      Math.round(r.bpm),
      Math.round(r.syntropyIndex),
      r.breathCadenceBpm.toFixed(1),
      r.tag || '',
      r.captureMode || '',
      r.note || ''
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [header, ...rows].join('\n');
}
