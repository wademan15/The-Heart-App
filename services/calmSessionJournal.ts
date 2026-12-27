import { appendCoherenceSession } from './coherenceMemory.ts';
import type { AlienChamberId, AlienLookIndex } from '../components/alien/alienTypes.ts';
import type { CosmicContext } from './cosmicContext.ts';
import type { QuickBreathProtocolId } from './workspacePrefs.ts';
import type { SessionReplay } from './sessionReplay.ts';

export type HowIFeelTag = 'Lighter' | 'Steady' | 'Focused' | 'Rested';
export type PracticeContextTag = 'Work Reset' | 'Morning' | 'Caffeine' | 'Pre-Sleep';
export type SessionDurationSec = 0 | 120 | 180 | 300 | 600; // 0 = Open-ended
export type PracticeSource = 'hardware' | 'camera' | 'pulse_tap' | 'demo';

/** Sessions measured by a real sensor, as opposed to the demo or a hand tap. */
export const isMeasuredSource = (s: PracticeSource): boolean => s === 'hardware' || s === 'camera';

export interface CalmPracticeEntry {
  id: string;
  timestamp: number;
  dateKey: string;
  durationSec: number;
  protocolId: string;
  protocolLabel: string;
  cadenceBpm: number;
  source: PracticeSource;
  beforeBpm: number;
  afterBpm: number;
  beforeBalance: number;
  afterBalance: number;
  beforeHrvMs: number;
  afterHrvMs: number;
  feeling?: HowIFeelTag;
  contextTag?: PracticeContextTag;
  /** Breath-hold sessions count as practice days but carry no balance score. */
  kind?: 'retention';
  context?: CosmicContext;
  tags?: string[];
  zoneSec?: { low: number; mid: number; high: number };
  trainingLevel?: number;
  /** Average score while the guide ran: how much of the heart's movement followed it, 0 to 100. */
  guideScore?: number;
  /** Beats a minute the heart swung with each guided breath. */
  swingBpm?: number;
  /** `beforeBalance` and `afterBalance` both come from the resting formula. Older entries mix two scales. */
  restBalance?: true;
  /** What the heart did, drawn from the session's own beats. */
  replay?: SessionReplay;
}

export interface RhythmPathSummary {
  activeDays7d: number;
  activeDays14d: number;
  chainDays: number;
  restDayProtected: boolean;
  statusLabel: 'Steady Momentum' | 'Building Rhythm' | 'Ready Whenever You Are';
}

export interface ComfortBandSummary {
  count7d: number;
  low: number;
  high: number;
  mean: number;
  summaryText: string;
}

export interface TimeOfDaySuggestion {
  periodLabel: 'Morning' | 'Midday' | 'Evening';
  protocolId: QuickBreathProtocolId;
  headline: string;
}

export interface DailySpotlightSpec {
  chamberId: AlienChamberId;
  roman: string;
  name: string;
  hook: string;
  lookIndex: AlienLookIndex;
}

export const CALM_JOURNAL_STORAGE_KEY = 'heartapp_calm_journal_v1';
const MAX_ENTRIES = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

export const HOW_I_FEEL_TAGS: readonly HowIFeelTag[] = ['Lighter', 'Steady', 'Focused', 'Rested'];
export const PRACTICE_CONTEXT_TAGS: readonly PracticeContextTag[] = [
  'Work Reset',
  'Morning',
  'Caffeine',
  'Pre-Sleep'
];

const SPOTLIGHT_ROTATION: readonly DailySpotlightSpec[] = [
  {
    chamberId: 'horizon',
    roman: 'I',
    name: 'The Horizon Harp',
    hook: 'Surf the golden heart-breath ribbon',
    lookIndex: 0
  },
  {
    chamberId: 'cymatic',
    roman: 'II',
    name: 'The Cymatic Vessel',
    hook: 'Watch calm rhythms bloom into mandala rings',
    lookIndex: 0
  },
  {
    chamberId: 'vessel',
    roman: 'III',
    name: 'The Living Vessel',
    hook: 'Orbit the sculpted 3D beating heart',
    lookIndex: 0
  },
  {
    chamberId: 'mind',
    roman: 'IV',
    name: 'The Harmonic Mind Sphere',
    hook: 'Tap along with each felt heartbeat',
    lookIndex: 0
  },
  {
    chamberId: 'peace',
    roman: 'V',
    name: 'The Planetary Peace Loom',
    hook: 'Anchor a calm star in your sky',
    lookIndex: 0
  }
];

type JournalListener = (entries: CalmPracticeEntry[]) => void;
const listeners = new Set<JournalListener>();

function notify(entries: CalmPracticeEntry[]): void {
  listeners.forEach(cb => {
    try {
      cb(entries);
    } catch {
      // Isolate listener errors
    }
  });
}

export function toDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function loadCalmJournal(): CalmPracticeEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CALM_JOURNAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e: unknown): e is CalmPracticeEntry =>
          Boolean(e) &&
          typeof e === 'object' &&
          typeof (e as CalmPracticeEntry).id === 'string' &&
          typeof (e as CalmPracticeEntry).timestamp === 'number' &&
          Number.isFinite((e as CalmPracticeEntry).timestamp)
      )
      .slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

function saveCalmJournal(entries: CalmPracticeEntry[]): CalmPracticeEntry[] {
  const trimmed = entries.slice(0, MAX_ENTRIES);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CALM_JOURNAL_STORAGE_KEY, JSON.stringify(trimmed));
    }
  } catch {
    // Storage restricted; continue cleanly in memory
  }
  notify(trimmed);
  return trimmed;
}

export function subscribeCalmJournal(listener: JournalListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

type CalmEntryInput = Omit<CalmPracticeEntry, 'id' | 'timestamp' | 'dateKey'> & { timestamp?: number };

/** A finished session as an entry, without saving it. A demo ends here. */
export function makeCalmEntry(input: CalmEntryInput): CalmPracticeEntry {
  const ts = typeof input.timestamp === 'number' && Number.isFinite(input.timestamp) ? input.timestamp : Date.now();
  return {
    ...input,
    id: `calm-${ts}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: ts,
    dateKey: toDateKey(ts),
    beforeBpm: Math.round(Number.isFinite(input.beforeBpm) ? input.beforeBpm : 0),
    afterBpm: Math.round(Number.isFinite(input.afterBpm) ? input.afterBpm : 0),
    beforeBalance: Math.round(Number.isFinite(input.beforeBalance) ? input.beforeBalance : 0),
    afterBalance: Math.round(Number.isFinite(input.afterBalance) ? input.afterBalance : 0),
    beforeHrvMs: Math.round(Number.isFinite(input.beforeHrvMs) ? input.beforeHrvMs : 0),
    afterHrvMs: Math.round(Number.isFinite(input.afterHrvMs) ? input.afterHrvMs : 0)
  };
}

export function appendCalmEntry(input: CalmEntryInput): { entry: CalmPracticeEntry; entries: CalmPracticeEntry[] } {
  const entry = makeCalmEntry(input);

  // STRICT HARDWARE ISOLATION: only mirror sessions from a real sensor (strap or camera) into Coherence Memory
  if (isMeasuredSource(entry.source) && entry.kind !== 'retention') {
    try {
      appendCoherenceSession({
        bpm: entry.afterBpm,
        rmssd: entry.afterHrvMs,
        coherenceScore: entry.guideScore ?? entry.afterBalance,
        syntropyIndex: 0,
        breathCadenceBpm: entry.cadenceBpm,
        sourceMetricType: 'SPECTRAL',
        tag: 'Breathwork',
        captureMode: 'settled',
        note: entry.source === 'camera' ? `${entry.protocolLabel} (fingertip camera)` : entry.protocolLabel
      });
    } catch {
      // Ignore coherenceMemory storage failures
    }
  }

  const entries = saveCalmJournal([entry, ...loadCalmJournal()]);
  return { entry, entries };
}

export function updateCalmEntryMeta(
  id: string,
  patch: { feeling?: HowIFeelTag; contextTag?: PracticeContextTag; tags?: string[] }
): CalmPracticeEntry[] {
  const updated = loadCalmJournal().map(item =>
    item.id === id ? { ...item, ...patch } : item
  );
  return saveCalmJournal(updated);
}

export function undoCalmEntry(id: string): CalmPracticeEntry[] {
  const updated = loadCalmJournal().filter(item => item.id !== id);
  return saveCalmJournal(updated);
}

function dayNumberFromKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.floor(Date.UTC(y || 1970, (m || 1) - 1, d || 1) / DAY_MS);
}

export function computeRhythmPath(
  entries: CalmPracticeEntry[],
  nowMs: number = Date.now(),
  /** Days with a saved instrument visit. A day counts once, whatever was done on it. */
  instrumentDayKeys: readonly string[] = []
): RhythmPathSummary {
  const realEntries = entries.filter(e => e.source !== 'demo');
  const todayNum = dayNumberFromKey(toDateKey(nowMs));
  const activeDayNums = new Set<number>();
  for (const e of realEntries) {
    activeDayNums.add(dayNumberFromKey(e.dateKey || toDateKey(e.timestamp)));
  }

  for (const key of instrumentDayKeys) activeDayNums.add(dayNumberFromKey(key));

  let activeDays7d = 0;
  let activeDays14d = 0;
  for (const d of activeDayNums) {
    const diff = todayNum - d;
    if (diff >= 0 && diff < 7) activeDays7d += 1;
    if (diff >= 0 && diff < 14) activeDays14d += 1;
  }

  // Compassionate chain: allow a single rest day gap without breaking momentum
  let chainDays = 0;
  let restDayProtected = false;
  let cursor = todayNum;
  let missesInRow = 0;

  // Check if today has an entry; if not, check yesterday (grace window)
  if (!activeDayNums.has(cursor)) {
    if (activeDayNums.has(cursor - 1)) {
      restDayProtected = true;
      cursor -= 1;
    } else if (activeDayNums.has(cursor - 2)) {
      restDayProtected = true;
      cursor -= 2;
    }
  }

  if (activeDayNums.has(cursor)) {
    let safety = 0;
    while (safety < 365) {
      safety += 1;
      if (activeDayNums.has(cursor)) {
        chainDays += 1;
        missesInRow = 0;
        cursor -= 1;
      } else {
        missesInRow += 1;
        if (missesInRow === 1 && activeDayNums.has(cursor - 1)) {
          restDayProtected = true;
          cursor -= 1;
        } else {
          break;
        }
      }
    }
  }

  const statusLabel: RhythmPathSummary['statusLabel'] =
    chainDays >= 3 || activeDays7d >= 4
      ? 'Steady Momentum'
      : activeDays7d >= 1 || activeDayNums.size > 0
        ? 'Building Rhythm'
        : 'Ready Whenever You Are';

  return { activeDays7d, activeDays14d, chainDays, restDayProtected, statusLabel };
}

export function computeComfortBand(
  entries: CalmPracticeEntry[],
  latestBalance?: number,
  nowMs: number = Date.now()
): ComfortBandSummary {
  const cutoff = nowMs - 7 * DAY_MS;
  const recent = entries.filter(
    e => e.timestamp >= cutoff && e.afterBalance > 0 && e.kind !== 'retention'
  );
  if (recent.length === 0) {
    return {
      count7d: 0,
      low: 0,
      high: 0,
      mean: 0,
      summaryText: 'Complete two sessions to form your gentle 7-day comfort band.'
    };
  }
  const vals = recent.map(e => e.afterBalance);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const variance =
    vals.length > 1
      ? vals.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (vals.length - 1)
      : 0;
  const sd = Math.sqrt(variance);
  const spread = Math.max(5, sd);
  const low = Math.round(Math.max(0, mean - spread));
  const high = Math.round(Math.min(100, mean + spread));
  const roundedMean = Math.round(mean);

  let summaryText = `Your calm baseline settles around ${roundedMean} (${low}-${high}).`;
  if (typeof latestBalance === 'number' && latestBalance > 0 && recent.length >= 2) {
    if (latestBalance > high) {
      summaryText = `Resting above your usual 7-day band (${low}-${high}) — deeply settled.`;
    } else if (latestBalance < low) {
      summaryText = `A gentler day compared to your ${low}-${high} band — keep breaths soft and unhurried.`;
    } else {
      summaryText = `Right inside your steady 7-day comfort band (${low}-${high}).`;
    }
  }

  return {
    count7d: recent.length,
    low,
    high,
    mean: roundedMean,
    summaryText
  };
}

export function getTimeOfDaySuggestion(now: Date = new Date()): TimeOfDaySuggestion {
  const h = now.getHours();
  if (h >= 5 && h < 12) {
    return {
      periodLabel: 'Morning',
      protocolId: 'heart_resonance',
      headline: 'Morning Heart Resonance (3m)'
    };
  }
  if (h >= 12 && h < 18) {
    return {
      periodLabel: 'Midday',
      protocolId: 'clear_focus',
      headline: 'Midday Clear Focus (3m)'
    };
  }
  return {
    periodLabel: 'Evening',
    protocolId: 'sleep_winddown',
    headline: 'Evening Sleep Wind-Down (5m)'
  };
}

export function getDaily3DSpotlight(now: Date = new Date()): DailySpotlightSpec {
  const startOfYear = Date.UTC(now.getUTCFullYear(), 0, 0);
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dayOfYear = Math.max(0, Math.floor((todayUtc - startOfYear) / DAY_MS));
  return SPOTLIGHT_ROTATION[dayOfYear % SPOTLIGHT_ROTATION.length];
}
