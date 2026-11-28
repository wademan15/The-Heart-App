/**
 * On-Device Adaptive Coherence Memory & Circadian Baseline Engine
 * Private local browser storage (localStorage ledger with JSON export/import),
 * circadian window z-scoring, and lightweight contextual resonance optimization.
 */

export type CircadianBucket = 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT';

export interface CoherenceSessionRecord {
  id: string;
  timestamp: number;
  circadianBucket: CircadianBucket;
  bpm: number;
  rmssd: number;
  coherenceScore: number;
  syntropyIndex: number;
  breathCadenceBpm: number;
  note?: string;
}

export interface CircadianStats {
  bucket: CircadianBucket;
  count: number;
  meanCoherence: number;
  sdCoherence: number;
  meanRmssd: number;
  sdRmssd: number;
}

export interface ResonanceRecommendation {
  hasEnoughData: boolean;
  recommendedCadenceBpm: number;
  recommendedInhaleSec: number;
  recommendedExhaleSec: number;
  expectedCoherenceGain: number;
  bestCircadianWindow: CircadianBucket | null;
  rationale: string;
}

const STORAGE_KEY = 'heart_app_coherence_memory_v1';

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
      (r: any) =>
        r &&
        typeof r.timestamp === 'number' &&
        typeof r.coherenceScore === 'number' &&
        typeof r.rmssd === 'number'
    );
  } catch {
    return [];
  }
}

export function saveCoherenceSessions(records: CoherenceSessionRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, 200)));
  } catch {
    // Ignore storage quota issues
  }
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
  const updated = [next, ...loadCoherenceSessions()].slice(0, 200);
  saveCoherenceSessions(updated);
  return updated;
}

export function computeCircadianBaselines(records: CoherenceSessionRecord[]): Record<CircadianBucket, CircadianStats> {
  const buckets: CircadianBucket[] = ['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT'];
  const out = {} as Record<CircadianBucket, CircadianStats>;

  for (const bucket of buckets) {
    const sub = records.filter(r => r.circadianBucket === bucket);
    if (sub.length === 0) {
      out[bucket] = { bucket, count: 0, meanCoherence: 0, sdCoherence: 0, meanRmssd: 0, sdRmssd: 0 };
      continue;
    }
    const meanCoh = sub.reduce((a, b) => a + b.coherenceScore, 0) / sub.length;
    const meanR = sub.reduce((a, b) => a + b.rmssd, 0) / sub.length;
    const varCoh = sub.reduce((a, b) => a + Math.pow(b.coherenceScore - meanCoh, 2), 0) / sub.length;
    const varR = sub.reduce((a, b) => a + Math.pow(b.rmssd - meanR, 2), 0) / sub.length;

    out[bucket] = {
      bucket,
      count: sub.length,
      meanCoherence: +meanCoh.toFixed(1),
      sdCoherence: +Math.max(4, Math.sqrt(varCoh)).toFixed(1),
      meanRmssd: +meanR.toFixed(1),
      sdRmssd: +Math.max(5, Math.sqrt(varR)).toFixed(1)
    };
  }
  return out;
}

/**
 * Lightweight on-device contextual optimizer (exponentially recency-weighted cadence reward model).
 * Evaluates recorded breath cadences against achieved coherence & syntropy to recommend optimal pacing.
 */
export function computeOptimalResonance(records: CoherenceSessionRecord[]): ResonanceRecommendation {
  if (records.length < 3) {
    return {
      hasEnoughData: false,
      recommendedCadenceBpm: 6.0,
      recommendedInhaleSec: 5.0,
      recommendedExhaleSec: 5.0,
      expectedCoherenceGain: 0,
      bestCircadianWindow: null,
      rationale: 'Record at least 3 snapshots across your day to personalize your circadian resonance cadence.'
    };
  }

  // Group into 0.5 BPM cadence bins and score by weighted coherence + syntropy reward
  const binStats = new Map<number, { weightSum: number; scoreSum: number; count: number }>();
  let globalMean = 0;

  records.forEach((r, idx) => {
    const recencyWeight = Math.exp(-idx * 0.04); // Newer sessions weigh slightly more
    const reward = r.coherenceScore * 0.65 + r.syntropyIndex * 0.35;
    globalMean += reward;
    const bin = Math.round(Math.max(4.0, Math.min(8.0, r.breathCadenceBpm || 6.0)) * 2) / 2;
    const prev = binStats.get(bin) || { weightSum: 0, scoreSum: 0, count: 0 };
    binStats.set(bin, {
      weightSum: prev.weightSum + recencyWeight,
      scoreSum: prev.scoreSum + reward * recencyWeight,
      count: prev.count + 1
    });
  });
  globalMean /= records.length;

  let bestCadence = 6.0;
  let bestMeanScore = -1;
  binStats.forEach((st, cadence) => {
    // Upper-confidence shrinkage toward global mean so single lucky points don't overfit
    const shrunk = (st.scoreSum + globalMean * 0.8) / (st.weightSum + 0.8);
    if (shrunk > bestMeanScore) {
      bestMeanScore = shrunk;
      bestCadence = cadence;
    }
  });

  const cycleSec = 60 / bestCadence;
  // Slightly extended exhale (45/55 split) enhances vagal RSA brake
  const inhaleSec = +(Math.round(cycleSec * 0.45 * 2) / 2).toFixed(1);
  const exhaleSec = +(Math.round(cycleSec * 0.55 * 2) / 2).toFixed(1);

  const baselines = computeCircadianBaselines(records);
  let bestWindow: CircadianBucket | null = null;
  let bestWindowCoh = -1;
  (Object.keys(baselines) as CircadianBucket[]).forEach(b => {
    if (baselines[b].count > 0 && baselines[b].meanCoherence > bestWindowCoh) {
      bestWindowCoh = baselines[b].meanCoherence;
      bestWindow = b;
    }
  });

  const expectedGain = Math.max(0, Math.round(bestMeanScore - globalMean));

  return {
    hasEnoughData: true,
    recommendedCadenceBpm: bestCadence,
    recommendedInhaleSec: inhaleSec,
    recommendedExhaleSec: exhaleSec,
    expectedCoherenceGain: expectedGain,
    bestCircadianWindow: bestWindow,
    rationale: `Learned from ${records.length} local sessions: ${bestCadence.toFixed(1)} BPM (${inhaleSec}s in / ${exhaleSec}s out) yields your strongest composite coherence + syntropy reward.`
  };
}
