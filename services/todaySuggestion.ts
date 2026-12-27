/**
 * "What should I do today?" in one answer.
 *
 * The four-week program decides the session, so Home and the Journey tab can never disagree. A person who
 * takes daily readings is asked for today's first, because it needs the breath and heart still untouched,
 * and week 2 opens by finding the pace it is about.
 */
import type { CalmPracticeEntry } from './calmSessionJournal.ts';
import { computeOptimalResonance, loadCoherenceSessions } from './coherenceMemory.ts';
import { computeNormalRange, dayIndex, type DailyReading } from './dailyReading.ts';
import { getPersonalResonanceProfile } from './resonanceProfileStore.ts';
import { programToday, type ProgramState, type ProgramStep } from './trainingProgram.ts';

/** A reading this recent means the person keeps the habit. */
export const READING_HABIT_DAYS = 14;
/** Free breathing this long is a day's practice, the same length as the program's first sessions. */
export const FREE_PRACTICE_SEC = 180;

export type SkippableKind = 'reading' | 'pace';

export type TodaySuggestion =
  | { kind: 'reading'; next: ProgramStep | null }
  | { kind: 'pace' }
  | { kind: 'session'; step: ProgramStep; why: string }
  | { kind: 'breathe'; rateBpm: number }
  | { kind: 'done'; next: ProgramStep | null };

export interface TodayInput {
  todayKey: string;
  program: ProgramState;
  readings: readonly DailyReading[];
  journal: readonly Pick<CalmPracticeEntry, 'dateKey' | 'durationSec' | 'source'>[];
  /** True while a real sensor sends beats. Demo and replay are not. */
  hasSensor: boolean;
  personalPace: number | null;
  skipped?: readonly SkippableKind[];
}

const paceText = (rate: number): string => (Number.isInteger(rate) ? String(rate) : rate.toFixed(1));

/** A pace this person's own heart produced, or null. A default is never called personal. */
export function getPersonalPace(): number | null {
  const profile = getPersonalResonanceProfile();
  if (profile && profile.rateBpm > 0) return profile.rateBpm;
  try {
    const opt = computeOptimalResonance(loadCoherenceSessions());
    return opt.hasEnoughData && opt.recommendedCadenceBpm > 0 ? opt.recommendedCadenceBpm : null;
  } catch {
    return null;
  }
}

function sessionWhy(step: ProgramStep, reading: DailyReading | undefined, readings: readonly DailyReading[]): string {
  const state = reading ? computeNormalRange(readings, reading)?.state : undefined;
  if (state === 'below') return 'Your reading is below your normal today, so keep each breath small and easy.';
  if (state === 'above') return 'Your reading is above your normal today. Let the breath stay just as easy.';
  return step.aim;
}

export function suggestToday(input: TodayInput): TodaySuggestion {
  const { todayKey, readings, hasSensor, personalPace, skipped = [] } = input;
  const program = programToday(input.program, todayKey);
  const today = dayIndex(todayKey);

  const practisedFreely = input.journal.some(
    e => e.dateKey === todayKey && e.source !== 'demo' && e.durationSec >= FREE_PRACTICE_SEC
  );
  if (program.status === 'running' ? program.doneToday : program.doneToday || practisedFreely) {
    return { kind: 'done', next: program.status === 'running' ? program.next : null };
  }

  const todaysReading = readings.find(r => r.dateKey === todayKey);
  const keepsReadings = readings.some(r => {
    const ago = today - dayIndex(r.dateKey);
    return ago > 0 && ago <= READING_HABIT_DAYS;
  });
  const next = program.status === 'running' || program.status === 'new' ? program.next : null;

  if (hasSensor && keepsReadings && !todaysReading && !skipped.includes('reading')) return { kind: 'reading', next };
  if (!next) return { kind: 'breathe', rateBpm: personalPace ?? 6 };
  if (hasSensor && next.week >= 2 && personalPace === null && !skipped.includes('pace')) return { kind: 'pace' };
  return { kind: 'session', step: next, why: sessionWhy(next, todaysReading, readings) };
}

export interface SuggestionWords {
  title: string;
  /** Minutes, or null when the person decides. */
  minutes: number | null;
  why: string;
  action: string | null;
}

const stepName = (s: ProgramStep): string => `week ${s.week}, session ${s.session}`;

export function describeToday(s: TodaySuggestion): SuggestionWords {
  switch (s.kind) {
    case 'reading':
      return {
        title: 'Your daily reading',
        minutes: 2,
        why: `Sit still and breathe as you normally do.${s.next ? ` Then comes ${stepName(s.next)}.` : ''}`,
        action: 'Start reading'
      };
    case 'pace':
      return {
        title: 'Find your best pace',
        minutes: 5,
        why: 'Your next sessions use the pace your own heart answers to most.',
        action: 'Find my pace'
      };
    case 'session':
      return {
        title: s.step.title,
        minutes: Math.round(s.step.durationSec / 60),
        why: s.why,
        action: 'Start'
      };
    case 'breathe':
      return {
        title: 'Breathe at your own pace',
        minutes: null,
        why: `${paceText(s.rateBpm)} breaths a minute, for as long as you like.`,
        action: 'Start'
      };
    case 'done':
      return {
        title: 'Done for today',
        minutes: null,
        why: s.next
          ? `Next time: ${s.next.title}, ${Math.round(s.next.durationSec / 60)} min.`
          : 'Come back tomorrow, or breathe again whenever you like.',
        action: null
      };
  }
}
