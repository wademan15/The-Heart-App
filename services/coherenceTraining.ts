/**
 * Coherence training levels.
 *
 * During a guided breath session the score, how much of the heart's movement follows the guide
 * (services/guideLock.ts), is sorted into three zones once a second. Time in the top zone earns the
 * next level, and after ten real sessions the zone limits come from the person's own scores. Only real
 * sensor sessions are ever stored.
 */
import {
  loadCalmJournal,
  subscribeCalmJournal,
  toDateKey,
  type CalmPracticeEntry,
  type PracticeSource
} from './calmSessionJournal.ts';
import { GUIDE_MIN_SEC } from './guideLock.ts';

export type TrainingZone = 'low' | 'mid' | 'high';
export type TrainingCue = 'high' | 'low';

/** Seconds spent in each zone. */
export interface ZoneSeconds {
  low: number;
  mid: number;
  high: number;
}

export interface ZoneThresholds {
  mid: number;
  high: number;
  /** True once the limits come from the person's own sessions. */
  personal: boolean;
}

export interface TrainingSession {
  id: string;
  timestamp: number;
  dateKey: string;
  durationSec: number;
  level: number;
  zoneSec: ZoneSeconds;
  longestHighSec: number;
  /** Median score after the first minute; null when the session was too short to settle. */
  settledScore: number | null;
  /** Set when the score was the guide lock. Sessions from before then used another scale. */
  guideScored?: true;
  leveledUp: boolean;
  levelBefore: number;
  streakBefore: number;
}

export interface TrainingRecord {
  level: number;
  /** Qualifying sessions in a row that met the goal. */
  streak: number;
  firstDayKey: string | null;
  cuesEnabled: boolean;
  /** Newest first. */
  sessions: TrainingSession[];
}

export const TRAINING_STORAGE_KEY = 'heartapp_training_v1';
export const HOLD_MS = 3000;
export const SESSIONS_PER_LEVEL = 3;
export const PERSONAL_AFTER_SESSIONS = 10;
export const MIN_SESSION_SEC = 180;
export const HIGH_SHARE_GOAL = 0.6;

const MAX_SESSIONS = 400;
/** Personal limits follow the most recent sessions, so they keep moving with the person. */
const PERSONAL_WINDOW = 30;
/** A session with more than a quarter of the minimum lost to dropouts proves nothing either way. */
const MIN_COUNTED_SEC = (MIN_SESSION_SEC - GUIDE_MIN_SEC) * 0.75;
/** Scores begin after 45 s of guided breathing; from here on they are past the first minute. */
const SETTLE_SEC = 60 - GUIDE_MIN_SEC;
const LEVEL_STEP = 2;
const MAX_HIGH = 90;
const MIN_ZONE_GAP = 5;
/** Longer gaps between ticks mean the page slept, so nothing was measured. */
const MAX_TICK_GAP_MS = 2500;
const LOW_CUE_AFTER_SEC = 10;

/**
 * Starting limits. In 208 public recordings of 35 people, those who followed the guide were at 60 or
 * above 83 to 87% of the time, and 0.6% of the time when they breathed freely.
 */
const FIXED_THRESHOLDS: readonly { mid: number; high: number }[] = [
  { mid: 40, high: 60 },
  { mid: 45, high: 70 },
  { mid: 50, high: 80 },
  { mid: 55, high: 85 }
];

const RANK: Record<TrainingZone, number> = { low: 0, mid: 1, high: 2 };

export function quantile(values: number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** `settledScores` newest first. */
export function thresholdsFor(level: number, settledScores: number[]): ZoneThresholds {
  if (settledScores.length < PERSONAL_AFTER_SESSIONS) {
    const fixed = FIXED_THRESHOLDS[Math.min(FIXED_THRESHOLDS.length, Math.max(1, level)) - 1];
    return { ...fixed, personal: false };
  }
  const own = settledScores.slice(0, PERSONAL_WINDOW);
  const high = Math.min(MAX_HIGH, Math.round(quantile(own, 0.75) + LEVEL_STEP * (level - 1)));
  const mid = Math.min(high - MIN_ZONE_GAP, Math.round(quantile(own, 0.5)));
  return { mid, high, personal: true };
}

/** A zone is reached at its limit and lost only this many points below it, so the bar does not flicker. */
const ZONE_KEEP = 3;

export function rawZone(score: number, t: ZoneThresholds, current: TrainingZone | null = null): TrainingZone {
  const limit = (zone: TrainingZone, at: number) => (current !== null && RANK[current] >= RANK[zone] ? at - ZONE_KEEP : at);
  return score >= limit('high', t.high) ? 'high' : score >= limit('mid', t.mid) ? 'mid' : 'low';
}

/** Changes zone only after three seconds on the far side of a limit. */
export class ZoneClassifier {
  zone: TrainingZone | null = null;
  private readonly thresholds: ZoneThresholds;
  private direction = 0;
  private sinceMs = 0;
  private reached: TrainingZone = 'low';

  constructor(thresholds: ZoneThresholds) {
    this.thresholds = thresholds;
  }

  update(score: number, nowMs: number): TrainingZone {
    const raw = rawZone(score, this.thresholds, this.zone);
    if (this.zone === null) {
      this.zone = raw;
      return raw;
    }
    const direction = Math.sign(RANK[raw] - RANK[this.zone]);
    if (direction === 0) {
      this.direction = 0;
      return this.zone;
    }
    if (direction !== this.direction) {
      this.direction = direction;
      this.sinceMs = nowMs;
      this.reached = raw;
    } else if ((RANK[raw] - RANK[this.reached]) * direction < 0) {
      // Move only as far as the score stayed for the whole hold.
      this.reached = raw;
    }
    if (nowMs - this.sinceMs >= HOLD_MS) {
      this.zone = this.reached;
      this.direction = 0;
    }
    return this.zone;
  }

  /** A dropout restarts the hold; the zone itself stays. */
  interrupt(): void {
    this.direction = 0;
  }
}

/** Zone times of one running session. */
export class ZoneTally {
  readonly thresholds: ZoneThresholds;
  readonly level: number;
  readonly zoneSec: ZoneSeconds = { low: 0, mid: 0, high: 0 };
  longestHighSec = 0;
  paused = true;
  private readonly classifier: ZoneClassifier;
  private readonly scores: number[] = [];
  private readonly swings: number[] = [];
  private lastMs: number | null = null;
  private highRunSec = 0;
  private lowRunSec = 0;

  constructor(level: number, thresholds: ZoneThresholds) {
    this.level = level;
    this.thresholds = thresholds;
    this.classifier = new ZoneClassifier(thresholds);
  }

  get zone(): TrainingZone | null {
    return this.classifier.zone;
  }

  get countedSec(): number {
    return this.zoneSec.low + this.zoneSec.mid + this.zoneSec.high;
  }

  /** `score` is null whenever there is no trustworthy reading: the count pauses. */
  tick(score: number | null, nowMs: number, swingBpm: number | null = null): TrainingCue | null {
    if (score === null || !Number.isFinite(score)) {
      this.pause();
      return null;
    }
    const gapMs = this.lastMs === null ? 0 : nowMs - this.lastMs;
    this.lastMs = nowMs;
    this.paused = false;
    if (gapMs > MAX_TICK_GAP_MS || gapMs < 0) {
      this.classifier.interrupt();
      this.highRunSec = 0;
      this.lowRunSec = 0;
    }
    const before = this.classifier.zone;
    const zone = this.classifier.update(score, nowMs);
    this.scores.push(score);
    if (swingBpm !== null) this.swings.push(swingBpm);
    const sec = gapMs > 0 && gapMs <= MAX_TICK_GAP_MS ? gapMs / 1000 : 0;
    this.zoneSec[zone] += sec;

    this.highRunSec = zone === 'high' ? this.highRunSec + sec : 0;
    this.longestHighSec = Math.max(this.longestHighSec, this.highRunSec);
    const lowBefore = this.lowRunSec;
    this.lowRunSec = zone === 'low' ? this.lowRunSec + sec : 0;

    if (zone === 'high' && before !== null && before !== 'high') return 'high';
    if (lowBefore < LOW_CUE_AFTER_SEC && this.lowRunSec >= LOW_CUE_AFTER_SEC) return 'low';
    return null;
  }

  settledScore(): number | null {
    if (this.scores.length <= SETTLE_SEC) return null;
    return Math.round(quantile(this.scores.slice(SETTLE_SEC), 0.5));
  }

  averageScore(): number | null {
    return this.scores.length === 0 ? null : Math.round(this.scores.reduce((a, b) => a + b, 0) / this.scores.length);
  }

  /** The middle swing of the session, in beats a minute with each breath. */
  middleSwing(): number | null {
    return this.swings.length === 0 ? null : Math.round(quantile(this.swings, 0.5));
  }

  private pause(): void {
    this.paused = true;
    this.lastMs = null;
    this.highRunSec = 0;
    this.lowRunSec = 0;
    this.classifier.interrupt();
  }
}

export function emptyTrainingRecord(): TrainingRecord {
  return { level: 1, streak: 0, firstDayKey: null, cuesEnabled: false, sessions: [] };
}

export function settledScoresOf(record: TrainingRecord): number[] {
  return record.sessions.flatMap(s => (s.settledScore === null || !s.guideScored ? [] : [s.settledScore]));
}

export type FinishedTraining = Pick<
  TrainingSession,
  'id' | 'timestamp' | 'dateKey' | 'durationSec' | 'level' | 'zoneSec' | 'longestHighSec' | 'settledScore' | 'guideScored'
>;

/** True or false for a session that counts toward the next level, null for one too short to count. */
export function meetsLevelGoal(s: Pick<FinishedTraining, 'durationSec' | 'zoneSec'>): boolean | null {
  const counted = s.zoneSec.low + s.zoneSec.mid + s.zoneSec.high;
  if (s.durationSec < MIN_SESSION_SEC || counted < MIN_COUNTED_SEC) return null;
  return s.zoneSec.high / counted >= HIGH_SHARE_GOAL;
}

export function applySession(record: TrainingRecord, s: FinishedTraining): TrainingRecord {
  const met = meetsLevelGoal(s);
  let { level, streak } = record;
  if (met !== null) streak = met ? streak + 1 : 0;
  const leveledUp = streak >= SESSIONS_PER_LEVEL;
  if (leveledUp) {
    level += 1;
    streak = 0;
  }
  const session: TrainingSession = { ...s, leveledUp, levelBefore: record.level, streakBefore: record.streak };
  return {
    ...record,
    level,
    streak,
    firstDayKey: record.firstDayKey ?? s.dateKey,
    sessions: [session, ...record.sessions].slice(0, MAX_SESSIONS)
  };
}

/** Undoing the newest session also takes back what it earned. Older ones only lose their minutes. */
export function removeSession(record: TrainingRecord, id: string): TrainingRecord {
  const index = record.sessions.findIndex(s => s.id === id);
  if (index < 0) return record;
  const gone = record.sessions[index];
  const sessions = record.sessions.filter(s => s.id !== id);
  return {
    ...record,
    sessions,
    firstDayKey: sessions.length === 0 ? null : record.firstDayKey,
    ...(index === 0 ? { level: gone.levelBefore, streak: gone.streakBefore } : {})
  };
}

function dayNumber(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** 3, 5 and 10 minutes for the first three weeks, then 15. */
export function dailyTargetMin(firstDayKey: string | null, todayKey: string): number {
  if (!firstDayKey) return 3;
  const week = Math.floor(Math.max(0, dayNumber(todayKey) - dayNumber(firstDayKey)) / 7);
  return [3, 5, 10][week] ?? 15;
}

/** Oldest first, one row per day, today last. */
export function highSecByDay(
  sessions: TrainingSession[],
  nowMs: number,
  days = 14
): { dateKey: string; highSec: number }[] {
  const sums = new Map<string, number>();
  for (const s of sessions) sums.set(s.dateKey, (sums.get(s.dateKey) ?? 0) + s.zoneSec.high);
  const now = new Date(nowMs);
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1 - i), 12);
    const dateKey = toDateKey(day.getTime());
    return { dateKey, highSec: sums.get(dateKey) ?? 0 };
  });
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function isTrainingSession(v: unknown): v is TrainingSession {
  const s = v as TrainingSession | null;
  return Boolean(
    s &&
      typeof s === 'object' &&
      typeof s.id === 'string' &&
      typeof s.dateKey === 'string' &&
      isCount(s.timestamp) &&
      isCount(s.levelBefore) &&
      isCount(s.streakBefore) &&
      (s.settledScore === null || isCount(s.settledScore)) &&
      s.zoneSec &&
      isCount(s.zoneSec.low) &&
      isCount(s.zoneSec.mid) &&
      isCount(s.zoneSec.high)
  );
}

export function loadTrainingRecord(): TrainingRecord {
  const empty = emptyTrainingRecord();
  try {
    const p = JSON.parse(globalThis.localStorage?.getItem(TRAINING_STORAGE_KEY) ?? 'null');
    if (!p || typeof p !== 'object') return empty;
    return {
      level: isCount(p.level) ? Math.max(1, Math.floor(p.level)) : 1,
      streak: isCount(p.streak) ? Math.min(SESSIONS_PER_LEVEL - 1, Math.floor(p.streak)) : 0,
      firstDayKey: typeof p.firstDayKey === 'string' ? p.firstDayKey : null,
      cuesEnabled: p.cuesEnabled === true,
      sessions: Array.isArray(p.sessions) ? p.sessions.filter(isTrainingSession) : []
    };
  } catch {
    return empty;
  }
}

function saveTrainingRecord(record: TrainingRecord): void {
  try {
    globalThis.localStorage?.setItem(TRAINING_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Storage restricted; the record stays in memory for this visit
  }
}

export interface TrainingFeed {
  running: boolean;
  /** Changes when a new session starts. */
  sessionKey: number | null;
  /** What the score is measured from right now; null while nothing is streaming. */
  source: PracticeSource | null;
  /** Null while the reading cannot be trusted. */
  score: number | null;
  swingBpm?: number | null;
  /** The first 45 s of a guide, before there is a score. */
  settling?: boolean;
}

/** What the last finished session did, for its summary card. Demo sessions appear here and nowhere else. */
export interface TrainingSummary {
  entryId: string;
  isDemo: boolean;
  level: number;
  zoneSec: ZoneSeconds;
  longestHighSec: number;
  leveledUp: boolean;
  averageScore: number | null;
  swingBpm: number | null;
}

export interface TrainingState {
  record: TrainingRecord;
  thresholds: ZoneThresholds;
  running: boolean;
  paused: boolean;
  /** The guide has not run long enough for a score yet. */
  settling: boolean;
  isDemo: boolean;
  zone: TrainingZone | null;
  zoneSec: ZoneSeconds;
  /** Saved top-zone seconds today, plus the running session when it is real. */
  todayHighSec: number;
  targetMin: number;
  lastSummary: TrainingSummary | null;
}

const isReal = (source: PracticeSource | null): boolean => source === 'hardware' || source === 'camera';

export class TrainingEngine {
  /** Set by the sound layer. */
  onCue: ((cue: TrainingCue) => void) | null = null;
  private record = loadTrainingRecord();
  private tally: ZoneTally | null = null;
  private tallySource: PracticeSource | null = null;
  private sessionKey: number | null = null;
  private running = false;
  private settling = false;
  private pending: ZoneTally | null = null;
  private lastSummary: TrainingSummary | null = null;
  private journalIds = new Set(loadCalmJournal().map(e => e.id));
  private readonly listeners = new Set<() => void>();
  private state = this.buildState(Date.now());

  constructor() {
    subscribeCalmJournal(entries => this.followJournal(entries));
  }

  getState = (): TrainingState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Call once a second. */
  tick(feed: TrainingFeed, nowMs: number): void {
    const wasRunning = this.running;
    this.running = feed.running;
    this.settling = feed.running && Boolean(feed.settling);
    if (!feed.running) {
      if (wasRunning) this.publish(nowMs);
      return;
    }
    const sourceChanged = feed.source !== null && this.tallySource !== null && feed.source !== this.tallySource;
    if (!this.tally || feed.sessionKey !== this.sessionKey || sourceChanged) {
      this.tally = new ZoneTally(this.record.level, this.currentThresholds());
      this.tallySource = null;
      this.sessionKey = feed.sessionKey;
    }
    if (feed.source !== null) this.tallySource = feed.source;
    const cue = this.tally.tick(feed.source === null ? null : feed.score, nowMs, feed.swingBpm ?? null);
    if (cue && this.record.cuesEnabled) this.onCue?.(cue);
    this.publish(nowMs);
  }

  /** Ends the running count. Returns the journal fields, which are empty unless a real sensor was used. */
  finish(source: PracticeSource): Pick<CalmPracticeEntry, 'zoneSec' | 'trainingLevel' | 'guideScore' | 'swingBpm'> {
    const tally = this.tally;
    this.tally = null;
    this.running = false;
    this.pending = tally && tally.countedSec >= 1 && this.tallySource === source ? tally : null;
    this.tallySource = null;
    if (!this.pending || !isReal(source)) return {};
    return {
      zoneSec: roundZones(this.pending.zoneSec),
      trainingLevel: this.pending.level,
      guideScore: this.pending.averageScore() ?? undefined,
      swingBpm: this.pending.middleSwing() ?? undefined
    };
  }

  /** Books the finished count against its saved journal entry. */
  commit(entry: CalmPracticeEntry): void {
    const tally = this.pending;
    this.pending = null;
    this.lastSummary = null;
    if (tally) {
      const zoneSec = roundZones(tally.zoneSec);
      const longestHighSec = Math.round(tally.longestHighSec);
      const real = isReal(entry.source);
      if (real) {
        this.setRecord(
          applySession(this.record, {
            id: entry.id,
            timestamp: entry.timestamp,
            dateKey: entry.dateKey,
            durationSec: entry.durationSec,
            level: tally.level,
            zoneSec,
            longestHighSec,
            settledScore: tally.settledScore(),
            guideScored: true
          })
        );
      }
      this.lastSummary = {
        entryId: entry.id,
        isDemo: !real,
        level: tally.level,
        zoneSec,
        longestHighSec,
        leveledUp: real && this.record.sessions[0].leveledUp,
        averageScore: tally.averageScore(),
        swingBpm: tally.middleSwing()
      };
    }
    this.publish(Date.now());
  }

  /** The last session's training result, if it belongs to this journal entry. */
  summaryFor(entryId: string | undefined): TrainingSummary | undefined {
    return this.lastSummary && this.lastSummary.entryId === entryId ? this.lastSummary : undefined;
  }

  setCuesEnabled(on: boolean): void {
    this.setRecord({ ...this.record, cuesEnabled: on });
    this.publish(Date.now());
  }

  private setRecord(next: TrainingRecord): void {
    this.record = next;
    saveTrainingRecord(next);
  }

  private currentThresholds(): ZoneThresholds {
    return thresholdsFor(this.record.level, settledScoresOf(this.record));
  }

  /** One entry removed by the person takes its training time with it. The journal's own trimming does not. */
  private followJournal(entries: CalmPracticeEntry[]): void {
    const ids = new Set(entries.map(e => e.id));
    const removed = [...this.journalIds].filter(id => !ids.has(id));
    const isUndo = removed.length === 1 && ids.size === this.journalIds.size - 1;
    this.journalIds = ids;
    if (!isUndo) return;
    const next = removeSession(this.record, removed[0]);
    if (next === this.record) return;
    this.setRecord(next);
    this.publish(Date.now());
  }

  private buildState(nowMs: number): TrainingState {
    const todayKey = toDateKey(nowMs);
    const saved = this.record.sessions.reduce((sum, s) => (s.dateKey === todayKey ? sum + s.zoneSec.high : sum), 0);
    const live = this.running && isReal(this.tallySource) ? this.tally?.zoneSec.high ?? 0 : 0;
    return {
      record: this.record,
      thresholds: this.tally?.thresholds ?? this.currentThresholds(),
      running: this.running,
      paused: this.tally?.paused ?? true,
      settling: this.settling,
      isDemo: this.tallySource !== null && !isReal(this.tallySource),
      zone: this.running ? this.tally?.zone ?? null : null,
      zoneSec: this.running && this.tally ? { ...this.tally.zoneSec } : { low: 0, mid: 0, high: 0 },
      todayHighSec: saved + live,
      targetMin: dailyTargetMin(this.record.firstDayKey, todayKey),
      lastSummary: this.lastSummary
    };
  }

  private publish(nowMs: number): void {
    this.state = this.buildState(nowMs);
    this.listeners.forEach(fn => fn());
  }
}

function roundZones(z: ZoneSeconds): ZoneSeconds {
  return { low: Math.round(z.low), mid: Math.round(z.mid), high: Math.round(z.high) };
}

export function formatZoneTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const ZONE_NAMES: Record<TrainingZone, string> = { low: 'Settling', mid: 'Steady', high: 'In sync' };

/** "Your heart swings 19 beats with each breath", or null when there is nothing to say. */
export const swingLine = (swingBpm: number | null | undefined): string | null =>
  swingBpm && Math.round(swingBpm) > 1 ? `Your heart swings ${Math.round(swingBpm)} beats with each breath` : null;

export const trainingEngine = new TrainingEngine();
