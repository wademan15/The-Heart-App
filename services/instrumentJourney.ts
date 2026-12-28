/**
 * One journey per Lab instrument. While an instrument is open, its own number is followed once
 * a second; a visit with enough clean, really measured seconds becomes one entry. The steps,
 * the personal normal and the goal are all worked out from those entries, so nothing else is
 * stored. The instrument and the Journey tab read the same record.
 *
 * Demo and replay move the live needle but are never saved.
 */
import { journeySpecOf, type InstrumentJourneySpec } from '../config/instrumentJourneys.ts';
import type { DiagnosticsMetrics } from '../types.ts';
import { toDateKey } from './calmSessionJournal.ts';
import { getLiveHeart } from './liveHeart.ts';
import { isSessionReplay, type SessionReplay } from './sessionReplay.ts';

export interface JourneyVisit {
  at: number;
  /** Clean measured seconds (0 for a finished test). */
  sec: number;
  /** Median of the visit, or the test's result. */
  value: number;
  /** Longest unbroken time at the goal of that day. */
  holdSec: number;
  /** What the heart did during the visit. Kept for the newest few visits. */
  replay?: SessionReplay;
  /** A breath session finished during the visit; its journal entry holds the replay, so it is saved once. */
  sessionId?: string;
  /** Which number was followed, when the instrument's own has been replaced since the first one. */
  measure?: number;
}

/** A visit that was just left and saved. */
export interface EndedVisit {
  id: string;
  visit: JourneyVisit & { replay: SessionReplay };
}

export interface JourneyStep {
  title: string;
  detail: string;
  done: boolean;
  /** 0..1 toward this step. */
  progress: number;
}

export interface JourneyView {
  level: number;
  steps: JourneyStep[];
  /** Index of the step being worked on; steps.length when all are done. */
  current: number;
  normal: number | null;
  goal: number | null;
  /** Usual low and high, once there are three days. */
  range: [number, number] | null;
  best: number | null;
  latest: JourneyVisit | null;
  days: number;
}

export interface JourneyLive {
  id: string | null;
  value: number | null;
  /** 0..1 on the way from the usual level to the goal. */
  progress: number | null;
  atGoal: boolean;
  cleanSec: number;
  willSave: boolean;
}

export const JOURNEY_STORAGE_KEY = 'heart.instrumentJourneys.v1';
export const MIN_VISIT_SEC = 120;
export const NORMAL_DAYS = 3;
export const HOLD_GOAL_SEC = 300;
export const GOAL_VISITS = 3;
const ARRIVE_SEC = 5;
const CUE_GAP_MS = 60_000;
const RESUME_MS = 20_000;
const MAX_VISITS = 150;
const MAX_REPLAYS = 5;
/** Moving between an instrument and its full screen closes and reopens it; that is not an ending. */
const LEFT_MS = 1500;

const median = (values: number[]): number => {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const quantile = (values: number[], q: number): number => {
  const s = [...values].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (i - lo);
};

export const daysOf = (visits: JourneyVisit[]): number => new Set(visits.map(v => toDateKey(v.at))).size;

export function reaches(spec: InstrumentJourneySpec, value: number, goal: number): boolean {
  return spec.direction === 'down' ? value <= goal : value >= goal;
}

/** The goal a small, real step past the person's own normal. */
export function goalFrom(spec: InstrumentJourneySpec, normalVisits: JourneyVisit[]): number | null {
  if (spec.direction === 'range' || normalVisits.length === 0) return null;
  const normal = median(normalVisits.map(v => v.value));
  const spread = median(normalVisits.map(v => Math.abs(v.value - normal)));
  const step = Math.max(spec.minStep, spread, Math.abs(normal) * 0.06);
  if (spec.direction === 'down') return Math.max(0, normal - step);
  // A percentage has a ceiling; close to it the step becomes half of what is left
  return spec.unit === '%' ? Math.min(normal + step, normal + (100 - normal) / 2) : normal + step;
}

/** Units that only mean something to a specialist; plain wording leaves them out. */
const EXPERT_UNITS = new Set(['ratio', 'SI', 'D2']);

const clock = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export function formatJourneyValue(spec: InstrumentJourneySpec, value: number, plain = false): string {
  if (spec.total) return clock(value);
  const n = value.toFixed(spec.decimals);
  if (plain && EXPERT_UNITS.has(spec.unit)) return n;
  return spec.unit === '%' ? `${n}%` : `${n} ${spec.unit}`;
}

/** The goal as one short phrase; an instrument with no better direction names its usual range. */
export function goalInWords(
  spec: InstrumentJourneySpec,
  goal: number | null,
  range: [number, number] | null,
  plain = false
): string {
  if (goal !== null) return `Goal ${spec.direction === 'down' ? 'under ' : ''}${formatJourneyValue(spec, goal, plain)}`;
  return range
    ? `Usual ${range[0].toFixed(spec.decimals)} to ${formatJourneyValue(spec, range[1], plain)}`
    : 'No range yet';
}

/** The first visits that cover enough different days, and how many entries that took. */
function takeNormal(visits: JourneyVisit[]): number | null {
  const days = new Set<string>();
  for (let i = 0; i < visits.length; i += 1) {
    days.add(toDateKey(visits[i].at));
    if (days.size >= NORMAL_DAYS) return i + 1;
  }
  return null;
}

export function viewJourney(spec: InstrumentJourneySpec, visits: JourneyVisit[]): JourneyView {
  const latest = visits.length ? visits[visits.length - 1] : null;
  const days = daysOf(visits);
  const values = visits.map(v => v.value);
  const range: [number, number] | null =
    days >= NORMAL_DAYS ? [quantile(values, 0.1), quantile(values, 0.9)] : null;
  const step = (title: string, detail: string, have: number, need: number): JourneyStep => ({
    title,
    detail,
    done: have >= need,
    progress: Math.max(0, Math.min(1, have / need))
  });
  const minVisit = spec.total?.keepDetail ?? (spec.mode === 'live' ? `Stay ${MIN_VISIT_SEC / 60} minutes with a clean signal.` : 'Finish one test.');
  const firstSteps = (count: number, dayCount: number): JourneyStep[] => [
    step('First reading', minVisit, count, 1),
    step('Find your normal', `Measure on ${NORMAL_DAYS} different days: ${Math.min(dayCount, NORMAL_DAYS)} of ${NORMAL_DAYS}.`, dayCount, NORMAL_DAYS)
  ];
  const finish = (steps: JourneyStep[], level: number, normal: number | null, goal: number | null, best: number | null): JourneyView => {
    const open = steps.findIndex(s => !s.done);
    return { level, steps, current: open < 0 ? steps.length : open, normal, goal, range, best, latest, days };
  };

  if (spec.direction === 'range') {
    return finish(
      [
        ...firstSteps(visits.length, days),
        step('A full week', `Measure on 7 different days: ${Math.min(days, 7)} of 7.`, days, 7),
        step('Know your range', `Measure on 14 different days: ${Math.min(days, 14)} of 14.`, days, 14)
      ],
      1,
      days >= NORMAL_DAYS ? median(values) : null,
      null,
      null
    );
  }

  const best = values.length ? (spec.direction === 'down' ? Math.min(...values) : Math.max(...values)) : null;
  let level = 1;
  let rest = visits;
  for (;;) {
    const cut = takeNormal(rest);
    if (cut === null) {
      return finish(
        [
          ...firstSteps(rest.length, daysOf(rest)),
          step('Reach your goal', 'It is set from your own normal.', 0, 1),
          step('Do it again', `Reach it on ${GOAL_VISITS} visits.`, 0, GOAL_VISITS),
          step('Make it last', spec.total?.last.detail ?? (spec.mode === 'live' ? 'Hold it 5 minutes in a row.' : `Reach it on ${GOAL_VISITS} different days.`), 0, 1)
        ],
        level,
        null,
        spec.firstGoal ?? null,
        best
      );
    }
    const base = rest.slice(0, cut);
    const after = rest.slice(cut);
    const goal = goalFrom(spec, base) as number;
    const goalText = formatJourneyValue(spec, goal);
    const count = (list: JourneyVisit[]) => list.filter(v => reaches(spec, v.value, goal));
    const lasts = (list: JourneyVisit[]) =>
      spec.total ? Math.max(0, ...list.map(v => v.value)) : spec.mode === 'live' ? Math.max(0, ...list.map(v => v.holdSec)) : daysOf(count(list));
    const lastNeed = spec.total ? spec.total.last.need : spec.mode === 'live' ? HOLD_GOAL_SEC : GOAL_VISITS;
    const completeAt = after.findIndex((_, i) => {
      const upTo = after.slice(0, i + 1);
      return count(upTo).length >= GOAL_VISITS && lasts(upTo) >= lastNeed;
    });
    if (completeAt >= 0 && after.length > completeAt + 1) {
      // The next visit after a finished level starts learning the new normal
      level += 1;
      rest = after.slice(completeAt + 1);
      continue;
    }
    const hits = count(after).length;
    const held = lasts(after);
    // Time that adds up has no ceiling of its own: once the first goal is easy, the next one grows with the person
    const nextGoal =
      spec.total && hits >= GOAL_VISITS
        ? Math.max(goal, Math.min(lastNeed, Math.round((median(after.slice(-3).map(v => v.value)) + spec.minStep) / 5) * 5))
        : goal;
    return finish(
      [
        ...firstSteps(base.length, NORMAL_DAYS),
        step(
          'Reach your goal',
          spec.total
            ? `Reach ${goalText} in one visit.`
            : `Average ${goalText} ${spec.direction === 'down' ? 'or lower' : 'or higher'} over one visit.`,
          hits,
          1
        ),
        step('Do it again', `Reach it on ${GOAL_VISITS} visits: ${Math.min(hits, GOAL_VISITS)} of ${GOAL_VISITS}.`, hits, GOAL_VISITS),
        step(
          'Make it last',
          spec.total
            ? `${spec.total.last.detail} Longest so far: ${clock(held)}.`
            : spec.mode === 'live'
            ? `Hold it 5 minutes in a row. Longest so far: ${clock(held)}.`
            : `Reach it on ${GOAL_VISITS} different days: ${Math.min(held, GOAL_VISITS)} of ${GOAL_VISITS}.`,
          held,
          lastNeed
        )
      ],
      level,
      median(base.map(v => v.value)),
      nextGoal,
      best
    );
  }
}

type Store = Record<string, JourneyVisit[]>;

function isVisit(v: unknown): v is JourneyVisit {
  const o = v as JourneyVisit;
  return Boolean(o) && [o.at, o.sec, o.value, o.holdSec].every(n => typeof n === 'number' && Number.isFinite(n));
}

function readVisit(v: JourneyVisit): JourneyVisit {
  if (v.replay === undefined || isSessionReplay(v.replay)) return v;
  const { replay: _broken, ...rest } = v;
  return rest;
}

export function parseJourneyStore(raw: string | null): Store {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as { visits?: Record<string, unknown> };
    const out: Store = {};
    for (const [id, list] of Object.entries(parsed.visits ?? {})) {
      if (journeySpecOf(id) && Array.isArray(list)) out[id] = list.filter(isVisit).map(readVisit).slice(-MAX_VISITS);
    }
    return out;
  } catch {
    return {};
  }
}

interface OpenVisit {
  id: string;
  spec: InstrumentJourneySpec;
  startedAt: number;
  values: number[];
  holdRun: number;
  holdBest: number;
  goalRun: number;
  armed: boolean;
  closedAt: number | null;
  saved: boolean;
  /** What a result instrument showed when it was opened: old news, not a new result. */
  firstResult: number | null | undefined;
  sessionId?: string;
  announced: boolean;
}

interface JourneyDeps {
  now?: () => number;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

export class InstrumentJourneyService {
  private store: Store | null = null;
  private visit: OpenVisit | null = null;
  private reported: { id: string; value: number | null } | null = null;
  private readSignal: (() => { diagnostics: DiagnosticsMetrics; noisy: boolean }) | null = null;
  private listeners = new Set<() => void>();
  private goalListeners = new Set<(id: string) => void>();
  private endListeners = new Set<(ended: EndedVisit | null) => void>();
  private readReplay: ((startedAt: number, endedAt: number) => SessionReplay | null) | null = null;
  private lastCueAt = 0;
  private version = 0;
  private live: JourneyLive = { id: null, value: null, progress: null, atGoal: false, cleanSec: 0, willSave: false };
  private now: () => number;
  private storageOverride: JourneyDeps['storage'];

  constructor(deps: JourneyDeps = {}) {
    this.now = deps.now ?? (() => Date.now());
    this.storageOverride = deps.storage;
  }

  private storage(): Pick<Storage, 'getItem' | 'setItem'> | null {
    if (this.storageOverride !== undefined) return this.storageOverride;
    try {
      return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
      return null;
    }
  }

  private load(): Store {
    if (!this.store) {
      let raw: string | null = null;
      try {
        raw = this.storage()?.getItem(JOURNEY_STORAGE_KEY) ?? null;
      } catch {
        raw = null;
      }
      this.store = parseJourneyStore(raw);
    }
    return this.store;
  }

  private persist(): void {
    try {
      this.storage()?.setItem(JOURNEY_STORAGE_KEY, JSON.stringify({ visits: this.load() }));
    } catch {
      // Storage full or blocked: the visit still shows until the page closes
    }
  }

  private emit(): void {
    this.version += 1;
    this.listeners.forEach(fn => fn());
  }

  getVersion = (): number => this.version;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  /** Fires once when the open instrument arrives at its goal, then rests at least a minute. */
  onGoal(fn: (id: string) => void): () => void {
    this.goalListeners.add(fn);
    return () => {
      this.goalListeners.delete(fn);
    };
  }

  setSignalReader(read: (() => { diagnostics: DiagnosticsMetrics; noisy: boolean }) | null): void {
    this.readSignal = read;
  }

  setReplayReader(read: ((startedAt: number, endedAt: number) => SessionReplay | null) | null): void {
    this.readReplay = read;
  }

  /** Fires with a saved visit once it was left, and with null when the person comes straight back to it. */
  onVisitEnd(fn: (ended: EndedVisit | null) => void): () => void {
    this.endListeners.add(fn);
    return () => {
      this.endListeners.delete(fn);
    };
  }

  /** A measured breath session finished while an instrument was open: the visit points to it. */
  noteSession(entryId: string): void {
    if (this.visit && this.visit.closedAt === null) this.visit.sessionId = entryId;
  }

  /** The visits that followed the number the instrument follows today. */
  visitsOf(id: string): JourneyVisit[] {
    const measure = journeySpecOf(id)?.measure;
    return (this.load()[id] ?? []).filter(v => v.measure === measure);
  }

  allDayKeys(): string[] {
    return [...new Set(Object.values(this.load()).flatMap(list => list.map(v => toDateKey(v.at))))];
  }

  getLive(): JourneyLive {
    return this.live;
  }

  /** The one test for gold in an instrument's picture: it is open and at the person's current goal. */
  isAtGoal(id: string): boolean {
    return this.live.id === id && this.live.atGoal;
  }

  /** How close the open instrument is to its goal, for the sound that follows it. */
  goalProgress(id: string | null): number | null {
    return id !== null && this.live.id === id ? this.live.progress : null;
  }

  open(id: string): void {
    const spec = journeySpecOf(id);
    if (!spec) return;
    const now = this.now();
    const v = this.visit;
    if (v && v.id === id && (v.closedAt === null || now - v.closedAt < RESUME_MS)) {
      v.closedAt = null;
      if (v.announced) {
        v.announced = false;
        this.endListeners.forEach(fn => fn(null));
      }
      return;
    }
    this.finishVisit();
    this.visit = {
      id,
      spec,
      startedAt: now,
      values: [],
      holdRun: 0,
      holdBest: 0,
      goalRun: 0,
      armed: true,
      closedAt: null,
      saved: false,
      firstResult: undefined,
      announced: false
    };
    this.live = { id, value: null, progress: null, atGoal: false, cleanSec: 0, willSave: false };
    this.emit();
  }

  close(id: string): void {
    if (this.visit?.id !== id) return;
    this.visit.closedAt = this.now();
    this.saveVisit();
  }

  /** The number the instrument itself shows. Null while it has none to stand behind. */
  report(id: string, value: number | null | undefined): void {
    this.reported = { id, value: typeof value === 'number' && Number.isFinite(value) ? value : null };
  }

  /** One second of the open instrument. */
  tick(): void {
    const v = this.visit;
    if (!v) return;
    const now = this.now();
    if (v.closedAt !== null) {
      if (now - v.closedAt >= LEFT_MS) this.announceEnd(v);
      if (now - v.closedAt >= RESUME_MS) this.finishVisit();
      return;
    }
    const spec = v.spec;
    const signal = this.readSignal?.() ?? null;
    const heart = getLiveHeart();
    const measured = spec.ownSensor || (heart.source !== null && now - heart.rrAt < 8000);

    let value: number | null = null;
    if (this.reported?.id === v.id) value = this.reported.value;
    else if (spec.read && signal && !signal.noisy) {
      const read = spec.read(signal.diagnostics);
      value = typeof read === 'number' && Number.isFinite(read) ? read : null;
    }

    if (spec.mode === 'result') {
      this.tickResult(v, spec, value, measured);
      return;
    }

    const view = viewJourney(spec, this.visitsOf(v.id));
    const atGoal = value !== null && view.goal !== null && reaches(spec, value, view.goal);
    if (value !== null && measured) {
      v.values.push(value);
      v.holdRun = atGoal ? v.holdRun + 1 : 0;
      v.holdBest = Math.max(v.holdBest, v.holdRun);
      if (this.isWorthKeeping(v, spec) && v.values.length % 30 === 0) this.saveVisit();
    } else {
      v.holdRun = 0;
    }
    v.goalRun = atGoal ? v.goalRun + 1 : 0;
    if (!atGoal) v.armed = true;
    if (v.goalRun === ARRIVE_SEC) this.arrive(v, now);

    this.live = {
      id: v.id,
      value,
      progress: value === null ? null : this.progressOf(spec, view, value),
      atGoal: v.goalRun >= ARRIVE_SEC,
      cleanSec: v.values.length,
      willSave: measured
    };
    this.emit();
  }

  private tickResult(v: OpenVisit, spec: InstrumentJourneySpec, value: number | null, measured: boolean): void {
    if (v.firstResult === undefined) v.firstResult = value;
    const fresh = value !== null && value !== v.firstResult;
    if (fresh) {
      const goal = viewJourney(spec, this.visitsOf(v.id)).goal;
      const isNew = v.values[v.values.length - 1] !== value;
      if (isNew) {
        if (measured) {
          v.values = [value as number];
          this.saveVisit();
        }
        if (goal !== null && reaches(spec, value as number, goal)) this.arrive(v, this.now());
      }
    }
    const next: JourneyLive = {
      id: v.id,
      value,
      progress: null,
      atGoal: false,
      cleanSec: v.values.length ? MIN_VISIT_SEC : 0,
      willSave: measured
    };
    const old = this.live;
    if (old.value !== next.value || old.cleanSec !== next.cleanSec || old.willSave !== next.willSave) {
      this.live = next;
      this.emit();
    }
  }

  private arrive(v: OpenVisit, now: number): void {
    if (!v.armed || now - this.lastCueAt < CUE_GAP_MS) return;
    v.armed = false;
    this.lastCueAt = now;
    this.goalListeners.forEach(fn => fn(v.id));
  }

  private progressOf(spec: InstrumentJourneySpec, view: JourneyView, value: number): number | null {
    if (view.goal === null) return null;
    const step = Math.max(spec.minStep, Math.abs(view.goal) * 0.12);
    const from = view.normal !== null && view.normal !== view.goal
      ? view.normal - (view.goal - view.normal)
      : spec.direction === 'down' ? view.goal + step * 3 : view.goal - step * 3;
    return Math.max(0, Math.min(1, (value - from) / (view.goal - from)));
  }

  private isWorthKeeping(v: OpenVisit, spec: InstrumentJourneySpec): boolean {
    if (spec.total) return (v.values[v.values.length - 1] ?? 0) >= spec.total.keepFrom;
    return v.values.length >= (spec.mode === 'live' ? MIN_VISIT_SEC : 1);
  }

  private saveVisit(): void {
    const v = this.visit;
    if (!v) return;
    const spec = v.spec;
    if (!this.isWorthKeeping(v, spec)) return;
    const entry: JourneyVisit = {
      at: v.startedAt,
      sec: spec.mode === 'live' ? v.values.length : 0,
      value: Number((spec.total ? v.values[v.values.length - 1] : median(v.values)).toFixed(spec.decimals + 1)),
      holdSec: v.holdBest
    };
    if (spec.measure !== undefined) entry.measure = spec.measure;
    if (v.sessionId !== undefined) entry.sessionId = v.sessionId;
    else if (v.closedAt !== null && spec.mode === 'live') {
      const replay = this.readReplay?.(v.startedAt, v.closedAt);
      if (replay) entry.replay = replay;
    }
    const store = this.load();
    const list = store[v.id] ?? [];
    // The running visit is one entry that grows, so a closed tab loses half a minute at most
    const kept = v.saved ? list.slice(0, -1) : list;
    const next = [...kept, entry].slice(-MAX_VISITS);
    store[v.id] = next.map((old, i) => {
      if (old.replay === undefined || i >= next.length - MAX_REPLAYS) return old;
      const { replay: _past, ...rest } = old;
      return rest;
    });
    v.saved = true;
    this.persist();
    this.emit();
  }

  private announceEnd(v: OpenVisit): void {
    if (v.announced || !v.saved) return;
    v.announced = true;
    const { replay, ...visit } = this.visitsOf(v.id).slice(-1)[0];
    if (replay) this.endListeners.forEach(fn => fn({ id: v.id, visit: { ...visit, replay } }));
  }

  private finishVisit(): void {
    if (!this.visit) return;
    // Going straight to another instrument also ends this one
    this.visit.closedAt ??= this.now();
    this.saveVisit();
    this.announceEnd(this.visit);
    this.visit = null;
    this.live = { id: null, value: null, progress: null, atGoal: false, cleanSec: 0, willSave: false };
    this.emit();
  }
}

export const instrumentJourney = new InstrumentJourneyService();
