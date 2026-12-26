/** Breath retention history on this device. Only sessions measured on a real strap are written. */
import { appendCalmEntry } from './calmSessionJournal.ts';
import { getPhoneHeartKind } from './phoneHeartSource.ts';
import { captureCosmicContext } from './cosmicContext.ts';
import { canPersistHardwareRetention } from './pacerDsp.ts';
import type { RetentionProgram, RetentionSession } from './retentionDsp.ts';

export const RETENTION_SESSIONS_KEY = 'bio_breath_retention_sessions_v2';
/** Hold times from before heart data was recorded. Read only. */
export const RETENTION_LEGACY_KEY = 'bio_breath_retention_log_v1';
export const MAX_RETENTION_SESSIONS = 300;

export const RETENTION_PROGRAM_LABEL: Record<RetentionProgram, string> = {
  ROUNDS: 'Rounds',
  SHORTER_RESTS: 'Shorter Rests',
  LONGER_HOLDS: 'Longer Holds'
};

function readArray(key: string): unknown[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Newest first. */
export function loadRetentionSessions(): RetentionSession[] {
  return readArray(RETENTION_SESSIONS_KEY).filter((s): s is RetentionSession => {
    const r = s as RetentionSession | null;
    return (
      Boolean(r) &&
      typeof r === 'object' &&
      typeof r?.id === 'string' &&
      Number.isFinite(r.startedAt) &&
      Array.isArray(r.holds) &&
      r.holds.every(h => Boolean(h) && Number.isFinite(h.holdSec))
    );
  });
}

export function loadLegacyBestSec(): number {
  return readArray(RETENTION_LEGACY_KEY).reduce<number>((best, r) => {
    const sec = (r as { holdSec?: unknown } | null)?.holdSec;
    return typeof sec === 'number' && Number.isFinite(sec) ? Math.max(best, sec) : best;
  }, 0);
}

export function saveRetentionSession(
  session: RetentionSession,
  source: { isConnected: boolean; isSimulating: boolean }
): { saved: boolean; sessions: RetentionSession[] } {
  const existing = loadRetentionSessions();
  if (!canPersistHardwareRetention(source) || session.holds.length === 0) {
    return { saved: false, sessions: existing };
  }
  const sessions = [session, ...existing.filter(s => s.id !== session.id)].slice(0, MAX_RETENTION_SESSIONS);
  try {
    localStorage.setItem(RETENTION_SESSIONS_KEY, JSON.stringify(sessions));
  } catch {
    return { saved: false, sessions: existing };
  }
  if (session.completed) {
    appendCalmEntry({
      kind: 'retention',
      timestamp: session.startedAt + session.durationSec * 1000,
      durationSec: session.durationSec,
      protocolId: `retention_${session.program.toLowerCase()}`,
      protocolLabel: `Breath Hold: ${RETENTION_PROGRAM_LABEL[session.program]}`,
      cadenceBpm: 0,
      source: getPhoneHeartKind() ?? 'hardware',
      beforeBpm: session.baseline?.hr ?? 0,
      afterBpm: session.closing?.hr ?? 0,
      beforeBalance: 0,
      afterBalance: 0,
      beforeHrvMs: session.baseline?.rmssd ?? 0,
      afterHrvMs: session.closing?.rmssd ?? 0,
      context: captureCosmicContext()
    });
  }
  return { saved: true, sessions };
}

export function clearRetentionHistory(): void {
  try {
    localStorage.removeItem(RETENTION_SESSIONS_KEY);
    localStorage.removeItem(RETENTION_LEGACY_KEY);
  } catch {
    // Storage restricted; nothing was kept
  }
}

const CSV_HOLD_COLUMNS = [
  'lung',
  'holdSec',
  'targetSec',
  'endedBy',
  'chargeBreaths',
  'cleanPct',
  'startHr',
  'lowestHr',
  'lowestAtSec',
  'dropBpm',
  'dropPct',
  'slowingPer10s',
  'endHr',
  'reboundHr',
  'reboundAtSec',
  'settleSec',
  'holdRmssd'
] as const;

/** One row per hold. */
export function retentionToCsv(sessions: readonly RetentionSession[]): string {
  const header = [
    'sessionId',
    'startedAt',
    'program',
    'hold',
    ...CSV_HOLD_COLUMNS,
    'baselineHr',
    'baselineRmssd',
    'closingHr',
    'closingRmssd'
  ];
  const rows = sessions.flatMap(s =>
    s.holds.map(h =>
      [
        s.id,
        new Date(s.startedAt).toISOString(),
        s.program,
        h.index + 1,
        ...CSV_HOLD_COLUMNS.map(c => h[c] ?? ''),
        s.baseline?.hr ?? '',
        s.baseline?.rmssd ?? '',
        s.closing?.hr ?? '',
        s.closing?.rmssd ?? ''
      ].join(',')
    )
  );
  return [header.join(','), ...rows].join('\n');
}
