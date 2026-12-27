import { buildResonanceProtocolConfig, type BreathPatternConfig } from './workspacePrefs.ts';

export type ProgramVoiceLevel = 'full' | 'some' | 'light';

export interface ProgramSessionSpec {
  title: string;
  tips: readonly [string, string, string];
}

export interface ProgramWeekSpec {
  week: number;
  title: string;
  aim: string;
  durationSec: number;
  voice: ProgramVoiceLevel;
  sessions: readonly ProgramSessionSpec[];
}

export interface ProgramStep {
  index: number;
  week: number;
  session: number;
  title: string;
  tips: readonly string[];
  durationSec: number;
  voice: ProgramVoiceLevel;
  weekTitle: string;
  aim: string;
}

export interface ProgramDone {
  entryId: string;
  dateKey: string;
  step: number;
  durationSec: number;
  measured: boolean;
  highSec: number | null;
  countedSec: number | null;
  score: number | null;
}

export interface ProgramState {
  startedKey: string | null;
  done: readonly ProgramDone[];
}

export interface WeekResult {
  sessions: number;
  minutes: number;
  highShare: number | null;
  score: number | null;
}

export const SESSIONS_PER_WEEK = 5;
export const PROGRAM_LENGTH = 20;
export const PROGRAM_STORAGE_KEY = 'heartapp_program_v1';

export const PROGRAM_WEEKS: readonly ProgramWeekSpec[] = [
  {
    week: 1,
    title: 'Learn the rhythm',
    aim: 'Get comfortable with six slow breaths a minute and a soft out-breath.',
    durationSec: 180,
    voice: 'full',
    sessions: [
      {
        title: 'Easy start',
        tips: [
          'Let your shoulders drop away from your ears.',
          'Breathe in through your nose without pulling hard.',
          'Let the exhale fall out at its own smooth speed.'
        ]
      },
      {
        title: 'Soft belly',
        tips: [
          'Rest one hand on your belly and feel it gently rise.',
          'Keep your chest quiet while the lower ribs widen.',
          'Let the belly soften back as the air leaves.'
        ]
      },
      {
        title: 'Loose jaw',
        tips: [
          'Unclench your back teeth and let your tongue rest low.',
          'Soften the space between your eyebrows as you breathe out.',
          'Keep your lips lightly closed on the way in.'
        ]
      },
      {
        title: 'Small breaths',
        tips: [
          'There is no need to take big or heavy breaths.',
          'Draw in just enough air to feel comfortable and light.',
          'Let the breath stay quiet enough that nobody nearby could hear.'
        ]
      },
      {
        title: 'Gentle exhale',
        tips: [
          'Picture breathing out slowly as if through a narrow straw.',
          'Keep the out-breath smooth from start to finish.',
          'Let the end of the exhale turn softly into the next breath.'
        ]
      }
    ]
  },
  {
    week: 2,
    title: 'Find your own pace',
    aim: 'Learn which pace your heart answers to most, then practise at it.',
    durationSec: 300,
    voice: 'some',
    sessions: [
      {
        title: 'Your own tempo',
        tips: [
          'Notice how this pace feels across your ribs and belly.',
          'Stay with the rhythm without rushing the turn at the top.',
          'Let the shoulders stay heavy all the way through.'
        ]
      },
      {
        title: 'Quiet corners',
        tips: [
          'Pause lightly at the top without locking your throat.',
          'Make the turn from inhale to exhale round, not sharp.',
          'Rest your hands open in your lap or at your sides.'
        ]
      },
      {
        title: 'Nose and throat',
        tips: [
          'Feel the cool air entering just inside your nostrils.',
          'Notice the warmer air on the way back out.',
          'Keep the back of your throat wide and relaxed.'
        ]
      },
      {
        title: 'Weight in the seat',
        tips: [
          'Feel the chair or floor holding your weight right now.',
          'Let your hips and thighs settle a little deeper.',
          'Sit tall enough for an easy breath, with nothing stiff.'
        ]
      },
      {
        title: 'Returning attention',
        tips: [
          'When a thought pulls you away, simply notice it.',
          'Come back to the feel of the next breath without fuss.',
          'Every return is part of the practice.'
        ]
      }
    ]
  },
  {
    week: 3,
    title: 'Stay with it',
    aim: 'Hold a relaxed, unforced rhythm for ten minutes while the mind settles.',
    durationSec: 600,
    voice: 'some',
    sessions: [
      {
        title: 'Longer stillness',
        tips: [
          'Give yourself permission to do nothing else for ten minutes.',
          'Keep the breath effortless so you can stay with it easily.',
          'Notice the calm stretch at the bottom of each exhale.'
        ]
      },
      {
        title: 'Softening effort',
        tips: [
          'If the breath feels tight, make it a touch smaller.',
          'Check your neck and let any small tension go.',
          'Ride the rhythm instead of pulling it along.'
        ]
      },
      {
        title: 'Listening inward',
        tips: [
          'Let outside sounds pass by like traffic in the distance.',
          'Keep your attention resting on the slow rise and fall.',
          'Feel the air move with no hurry at all.'
        ]
      },
      {
        title: 'Open ribs',
        tips: [
          'Sense your side ribs gently expanding to the left and right.',
          'Let your upper back soften as you breathe out.',
          'Stay curious about the quiet feeling between breaths.'
        ]
      },
      {
        title: 'Steady middle',
        tips: [
          'Check that your jaw and hands are still soft.',
          'Let each breath look much like the one before it.',
          'No need to chase a special feeling; just keep breathing.'
        ]
      }
    ]
  },
  {
    week: 4,
    title: 'On your own',
    aim: 'Keep the rhythm for fifteen minutes while the guide says very little.',
    durationSec: 900,
    voice: 'light',
    sessions: [
      {
        title: 'Light touch',
        tips: [
          'Let the guide stay in the background while you breathe.',
          'Trust the pace your body already knows.',
          'Keep your eyes soft or gently closed.'
        ]
      },
      {
        title: 'Without counting',
        tips: [
          'Try feeling the length of the breath without counting seconds.',
          'Let the body sense when the exhale is ready to end.',
          'Stay loose across your forehead, cheeks, and chin.'
        ]
      },
      {
        title: 'Wandering mind',
        tips: [
          'On a longer sit, the mind will wander more than once.',
          'Meet each distraction quietly and step back into the breath.',
          'Keep the inhale smooth, low, and unhurried.'
        ]
      },
      {
        title: 'Quiet anchor',
        tips: [
          'Choose one spot, like the nostrils or belly, as your anchor.',
          'Stay with that single sensation from breath to breath.',
          'Let the exhale carry away any leftover stiffness.'
        ]
      },
      {
        title: 'Making it yours',
        tips: [
          'Notice how easily you can drop into this rhythm now.',
          'Carry this quiet way of breathing into the rest of your day.',
          'Stay soft, and let the breath look after itself.'
        ]
      }
    ]
  }
];

export function programStep(index: number): ProgramStep | null {
  if (!Number.isInteger(index) || index < 0 || index >= PROGRAM_LENGTH) return null;
  const weekIdx = Math.floor(index / SESSIONS_PER_WEEK);
  const sessionIdx = index % SESSIONS_PER_WEEK;
  const weekSpec = PROGRAM_WEEKS[weekIdx];
  const sessionSpec = weekSpec?.sessions[sessionIdx];
  if (!weekSpec || !sessionSpec) return null;
  return {
    index,
    week: weekSpec.week,
    session: sessionIdx + 1,
    title: sessionSpec.title,
    tips: sessionSpec.tips,
    durationSec: weekSpec.durationSec,
    voice: weekSpec.voice,
    weekTitle: weekSpec.title,
    aim: weekSpec.aim
  };
}

export interface ProgramToday {
  /** new: never started. left: stopped partway. running: a session is waiting. complete: all twenty done. */
  status: 'new' | 'left' | 'running' | 'complete';
  next: ProgramStep | null;
  doneToday: boolean;
}

/** Where the program stands today. Every screen that names a next session reads it here. */
export function programToday(state: ProgramState, todayKey: string): ProgramToday {
  const next = programStep(state.done.length);
  const doneToday = state.done.some(d => d.dateKey === todayKey);
  const status = !next ? 'complete' : state.startedKey !== null ? 'running' : state.done.length > 0 ? 'left' : 'new';
  return { status, next, doneToday };
}

export function programConfig(
  step: Pick<ProgramStep, 'week'>,
  personalRate: number | null
): BreathPatternConfig {
  if (step.week <= 1) return buildResonanceProtocolConfig(6);
  const rate =
    personalRate !== null && Number.isFinite(personalRate) && personalRate > 0 ? personalRate : 6;
  return buildResonanceProtocolConfig(rate);
}

/** The breathing itself is the practice, so a session counts with or without a sensor once it ran to its end. */
export function countsForProgram(input: { durationSec: number; stepSec: number }): boolean {
  if (!Number.isFinite(input.durationSec) || !Number.isFinite(input.stepSec) || input.stepSec <= 0) {
    return false;
  }
  return input.durationSec >= 0.9 * input.stepSec;
}

export function weekResult(done: readonly ProgramDone[], week: number): WeekResult {
  if (!Number.isInteger(week) || week < 1) {
    return { sessions: 0, minutes: 0, highShare: null, score: null };
  }
  const start = (week - 1) * SESSIONS_PER_WEEK;
  const slice = done.slice(start, start + SESSIONS_PER_WEEK);
  const sessions = slice.length;
  const totalSec = slice.reduce((sum, item) => sum + item.durationSec, 0);
  const minutes = Math.round(totalSec / 60);

  const measuredItems = slice.filter(item => item.measured);
  if (measuredItems.length === 0) {
    return { sessions, minutes, highShare: null, score: null };
  }

  let sumHigh = 0;
  let sumCounted = 0;
  const scores: number[] = [];

  for (const item of measuredItems) {
    if (
      item.highSec !== null &&
      item.countedSec !== null &&
      Number.isFinite(item.highSec) &&
      Number.isFinite(item.countedSec) &&
      item.countedSec > 0
    ) {
      sumHigh += item.highSec;
      sumCounted += item.countedSec;
    }
    if (item.score !== null && Number.isFinite(item.score)) {
      scores.push(item.score);
    }
  }

  const highShare = sumCounted > 0 ? sumHigh / sumCounted : null;
  const score =
    scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;

  return { sessions, minutes, highShare, score };
}

const isNonNegativeFinite = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0;

const isNullableMetric = (v: unknown): v is number | null =>
  v === null || isNonNegativeFinite(v);

function validateProgramDone(raw: unknown): ProgramDone | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.entryId !== 'string' || obj.entryId.length === 0) return null;
  if (typeof obj.dateKey !== 'string' || obj.dateKey.length === 0) return null;
  if (
    typeof obj.step !== 'number' ||
    !Number.isInteger(obj.step) ||
    obj.step < 0 ||
    obj.step >= PROGRAM_LENGTH
  ) {
    return null;
  }
  if (!isNonNegativeFinite(obj.durationSec)) return null;
  if (typeof obj.measured !== 'boolean') return null;

  if (!obj.measured) {
    if (obj.highSec !== null && obj.highSec !== undefined) return null;
    if (obj.countedSec !== null && obj.countedSec !== undefined) return null;
    if (obj.score !== null && obj.score !== undefined) return null;
    return {
      entryId: obj.entryId,
      dateKey: obj.dateKey,
      step: obj.step,
      durationSec: obj.durationSec,
      measured: false,
      highSec: null,
      countedSec: null,
      score: null
    };
  }

  if (!isNullableMetric(obj.highSec)) return null;
  if (!isNullableMetric(obj.countedSec)) return null;
  if (!isNullableMetric(obj.score)) return null;

  return {
    entryId: obj.entryId,
    dateKey: obj.dateKey,
    step: obj.step,
    durationSec: obj.durationSec,
    measured: true,
    highSec: obj.highSec,
    countedSec: obj.countedSec,
    score: obj.score
  };
}

function emptyProgramState(): ProgramState {
  return { startedKey: null, done: [] };
}

function loadProgramState(): ProgramState {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return emptyProgramState();
    const raw = storage.getItem(PROGRAM_STORAGE_KEY);
    if (!raw) return emptyProgramState();
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return emptyProgramState();
    }
    const obj = parsed as Record<string, unknown>;
    const startedKey =
      typeof obj.startedKey === 'string' && obj.startedKey.length > 0 ? obj.startedKey : null;
    const rawDone = Array.isArray(obj.done) ? obj.done : [];
    const seen = new Set<string>();
    const done: ProgramDone[] = [];
    for (const item of rawDone) {
      if (done.length >= PROGRAM_LENGTH) break;
      const clean = validateProgramDone(item);
      if (!clean || seen.has(clean.entryId)) continue;
      seen.add(clean.entryId);
      done.push(clean);
    }
    return { startedKey, done };
  } catch {
    return emptyProgramState();
  }
}

function saveProgramState(state: ProgramState): void {
  try {
    globalThis.localStorage?.setItem(PROGRAM_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage restricted; keep state in memory
  }
}

function todayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export class TrainingProgram {
  private state: ProgramState;
  private readonly listeners = new Set<() => void>();

  constructor() {
    this.state = loadProgramState();
  }

  getState = (): ProgramState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  start(todayKey: string = todayDateKey()): void {
    const key = typeof todayKey === 'string' && todayKey.length > 0 ? todayKey : todayDateKey();
    if (this.state.startedKey !== null) return;
    this.commit({ startedKey: key, done: this.state.done });
  }

  restart(todayKey: string = todayDateKey()): void {
    const key = typeof todayKey === 'string' && todayKey.length > 0 ? todayKey : todayDateKey();
    this.commit({ startedKey: key, done: [] });
  }

  leave(): void {
    if (this.state.startedKey === null) return;
    this.commit({ startedKey: null, done: this.state.done });
  }

  complete(done: ProgramDone): boolean {
    if (this.state.startedKey === null) return false;
    if (this.state.done.length >= PROGRAM_LENGTH) return false;
    const normalizedInput: ProgramDone = done.measured
      ? {
          entryId: done.entryId,
          dateKey: done.dateKey,
          step: done.step,
          durationSec: done.durationSec,
          measured: true,
          highSec: done.highSec,
          countedSec: done.countedSec,
          score: done.score
        }
      : {
          entryId: done.entryId,
          dateKey: done.dateKey,
          step: done.step,
          durationSec: done.durationSec,
          measured: false,
          highSec: null,
          countedSec: null,
          score: null
        };
    const clean = validateProgramDone(normalizedInput);
    if (!clean) return false;
    if (this.state.done.some(item => item.entryId === clean.entryId)) return false;
    this.commit({
      startedKey: this.state.startedKey,
      done: [...this.state.done, clean]
    });
    return true;
  }

  removeEntry(entryId: string): void {
    const nextDone = this.state.done.filter(item => item.entryId !== entryId);
    if (nextDone.length === this.state.done.length) return;
    this.commit({
      startedKey: this.state.startedKey,
      done: nextDone
    });
  }

  private commit(next: ProgramState): void {
    this.state = next;
    saveProgramState(next);
    this.listeners.forEach(fn => {
      try {
        fn();
      } catch {
        // Isolate subscriber errors
      }
    });
  }
}

export const trainingProgram = new TrainingProgram();
