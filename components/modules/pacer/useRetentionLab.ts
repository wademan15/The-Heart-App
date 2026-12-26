import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  appendRrPacket,
  bestHoldSec,
  buildSessionPlan,
  cleanHoldBeats,
  liveHoldHr,
  measureHold,
  measureRest,
  summarizeRetention,
  threeBeatHr,
  type HoldLung,
  type HoldPlan,
  type HoldResult,
  type HrPoint,
  type RestResult,
  type RetentionProgram,
  type RetentionProgress,
  type RetentionSession
} from '../../../services/retentionDsp';
import { RetentionEngine, type RetentionEvent, type RetentionPhase } from '../../../services/retentionEngine';
import {
  clearRetentionHistory,
  loadLegacyBestSec,
  loadRetentionSessions,
  saveRetentionSession
} from '../../../services/retentionStore';
import type { BeatSample } from '../../../services/prestimulusStats';
import { liveSessionGate } from '../../../services/liveSessionGate';

export interface RetentionChartData {
  startMs: number;
  endMs: number;
  points: HrPoint[];
  holds: { startMs: number; endMs: number; lowest: { t: number; hr: number } | null }[];
}

export interface RetentionOrbView {
  phase: RetentionPhase;
  label: string;
  scale: number;
  accentHex: string;
  countdown: string;
  caption: string;
  frac: number;
  /** Phase name for the shared breath sound engine; IDLE is silent. */
  audioPhase: string;
}

interface RetentionLabOptions {
  rrIntervals: number[];
  isConnected: boolean;
  isSimulating: boolean;
  isIntuitive: boolean;
  /** Vibration cues are on */
  hapticCues: boolean;
  /** Rings the closing bowl if sound is on */
  onChime: () => void;
}

type Origin = 'strap' | 'demo' | 'none';

const KEEP_BEATS_MS = 180000;
const EMPTY_CHART: RetentionChartData = { startMs: 0, endMs: 1, points: [], holds: [] };

export const formatHoldTime = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const ease = (p: number) => 0.5 - 0.5 * Math.cos(Math.PI * p);

function pulse(on: boolean) {
  if (!on || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(40);
  } catch {
    // Vibration unavailable
  }
}

/** Session, measurements and history behind Breath Studio's Breath Hold mode. */
export function useRetentionLab(options: RetentionLabOptions) {
  const optRef = useRef(options);
  optRef.current = options;
  const { rrIntervals, isConnected, isSimulating } = options;

  const [program, setProgram] = useState<RetentionProgram>('ROUNDS');
  const [rounds, setRounds] = useState(3);
  const [chargeBreaths, setChargeBreaths] = useState(30);
  const [chargePaceSec, setChargePaceSec] = useState(2.6);
  const [recoveryHoldSec, setRecoveryHoldSec] = useState(15);

  const [phase, setPhase] = useState<RetentionPhase>('IDLE');
  const [holdIndex, setHoldIndex] = useState(0);
  const [plan, setPlan] = useState<HoldPlan[]>([]);
  const [holds, setHolds] = useState<HoldResult[]>([]);
  const [rest, setRest] = useState<{ baseline: RestResult | null; closing: RestResult | null }>({
    baseline: null,
    closing: null
  });
  const [liveHr, setLiveHr] = useState<{ hr: number; startHr: number | null } | null>(null);
  const [holdElapsedSec, setHoldElapsedSec] = useState(0);
  const [chartVersion, setChartVersion] = useState(0);
  const chartRef = useRef<RetentionChartData>(EMPTY_CHART);

  const [stored, setStored] = useState<RetentionSession[]>(loadRetentionSessions);
  const [legacyBestSec, setLegacyBestSec] = useState(loadLegacyBestSec);
  const [unsaved, setUnsaved] = useState<{ origin: Origin; session: RetentionSession }[]>([]);

  const engineRef = useRef<RetentionEngine | null>(null);
  const originRef = useRef<Origin>('none');
  const measuringRef = useRef(false);
  const beatsRef = useRef<BeatSample[]>([]);
  const prevRrRef = useRef<readonly number[]>([]);
  const lastPacketMsRef = useRef(0);

  // Beats keep arriving outside a session too, so a baseline is ready when one starts
  useEffect(() => {
    const now = performance.now();
    if (rrIntervals.length === 0) {
      prevRrRef.current = rrIntervals;
      if (!engineRef.current?.running) beatsRef.current = [];
      return;
    }
    const { timeline, added } = appendRrPacket({
      timeline: beatsRef.current,
      prevRr: prevRrRef.current,
      currRr: rrIntervals,
      nowMs: now,
      lastPacketMs: lastPacketMsRef.current
    });
    prevRrRef.current = rrIntervals;
    if (added === 0) return;
    lastPacketMsRef.current = now;
    beatsRef.current = engineRef.current?.running ? timeline : timeline.filter(b => b.t > now - KEEP_BEATS_MS);
  }, [rrIntervals]);

  // Switching between strap and demo mid-session: that session is no longer all strap data
  useEffect(() => {
    if (engineRef.current?.running && isSimulating) originRef.current = 'demo';
    else if (!engineRef.current?.running) {
      beatsRef.current = [];
      prevRrRef.current = [];
    }
  }, [isSimulating]);

  const sessions = useMemo(
    () =>
      isSimulating
        ? unsaved.filter(u => u.origin === 'demo').map(u => u.session)
        : [...unsaved.filter(u => u.origin === 'none').map(u => u.session), ...stored],
    [isSimulating, unsaved, stored]
  );
  const bestEmptySec = Math.max(bestHoldSec(sessions, 'empty'), isSimulating ? 0 : legacyBestSec);
  const bestFullSec = bestHoldSec(sessions, 'full');
  const lung: HoldLung = program === 'ROUNDS' ? 'empty' : 'full';
  const progress: RetentionProgress = useMemo(() => summarizeRetention(sessions, lung), [sessions, lung]);

  /** Recomputes the session's numbers from the beats so far. Runs once a second, never while drawing. */
  const refresh = useCallback((nowMs: number) => {
    const eng = engineRef.current;
    if (!eng) return null;
    const beats = cleanHoldBeats(beatsRef.current);
    const until = eng.running ? nowMs : eng.endedMs;
    const baseline =
      eng.baselineEndMs === null ? null : measureRest(beats, eng.baselineEndMs - 60000, eng.baselineEndMs);
    const closing = eng.closingStartMs === null ? null : measureRest(beats, eng.closingStartMs, until);
    const results = eng.marks.map(m => measureHold(beats, m, baseline?.hr ?? null));
    const startMs = eng.startedMs;
    chartRef.current = {
      startMs,
      endMs: Math.max(startMs + 60000, until),
      points: threeBeatHr(beats, startMs, until),
      holds: [
        ...eng.marks.map((m, i) => {
          const { lowestHr, lowestAtSec } = results[i];
          return {
            startMs: m.startMs,
            endMs: m.endMs,
            lowest:
              lowestHr === null || lowestAtSec === null ? null : { t: m.startMs + lowestAtSec * 1000, hr: lowestHr }
          };
        }),
        ...(eng.phase === 'HOLD' ? [{ startMs: eng.phaseStartMs, endMs: nowMs, lowest: null }] : [])
      ]
    };
    setChartVersion(v => v + 1);
    setHoldElapsedSec(eng.phase === 'HOLD' ? Math.round((nowMs - eng.phaseStartMs) / 1000) : 0);
    setHolds(results);
    setRest({ baseline, closing });
    setLiveHr(eng.phase === 'HOLD' ? liveHoldHr(beats, eng.phaseStartMs, nowMs) : null);
    return { results, baseline, closing };
  }, []);

  const finishSession = useCallback(
    (completed: boolean) => {
      const eng = engineRef.current;
      if (!eng) return;
      const measured = refresh(eng.endedMs);
      if (!measured || measured.results.length === 0) return;
      const durationSec = Math.round((eng.endedMs - eng.startedMs) / 1000);
      const startedAt = Date.now() - durationSec * 1000;
      const session: RetentionSession = {
        id: `ret_${startedAt}`,
        startedAt,
        durationSec,
        program: programRef.current,
        measuring: measuringRef.current,
        completed,
        holds: measured.results,
        baseline: measured.baseline,
        closing: measured.closing
      };
      const origin = originRef.current;
      const { saved, sessions: next } = saveRetentionSession(session, {
        isConnected: origin === 'strap',
        isSimulating: origin === 'demo'
      });
      if (saved) setStored(next);
      else setUnsaved(prev => [{ origin, session }, ...prev].slice(0, 30));
    },
    [refresh]
  );

  const programRef = useRef(program);
  const handle = useCallback(
    (events: RetentionEvent[], nowMs: number) => {
      const eng = engineRef.current;
      if (!eng || events.length === 0) return;
      for (const ev of events) {
        if (ev.type === 'minute') pulse(optRef.current.hapticCues);
        else if (ev.type === 'target') {
          pulse(optRef.current.hapticCues);
          optRef.current.onChime();
        } else if (ev.type === 'phase') {
          setPhase(ev.phase);
          setHoldIndex(eng.holdIndex);
          if (ev.phase === 'HOLD') pulse(optRef.current.hapticCues);
          if (ev.phase !== 'CHARGE_IN' && ev.phase !== 'CHARGE_OUT') refresh(nowMs);
        } else {
          setPhase('IDLE');
          liveSessionGate.set('breath-hold', false);
          finishSession(ev.completed);
          if (ev.completed) optRef.current.onChime();
        }
      }
    },
    [finishSession, refresh]
  );

  const configRef = useRef({ rounds, chargeBreaths, chargePaceSec, recoveryHoldSec, bestEmptySec, bestFullSec });
  configRef.current = { rounds, chargeBreaths, chargePaceSec, recoveryHoldSec, bestEmptySec, bestFullSec };

  const selectProgram = useCallback((next: RetentionProgram) => {
    if (engineRef.current?.running) return;
    programRef.current = next;
    setProgram(next);
  }, []);

  const start = useCallback(
    (measureFull = false) => {
      if (engineRef.current?.running) return;
      const cfg = configRef.current;
      const { isConnected: strap, isSimulating: demo } = optRef.current;
      originRef.current = demo ? 'demo' : strap ? 'strap' : 'none';
      const isTable = programRef.current !== 'ROUNDS';
      measuringRef.current = isTable && (measureFull || !(cfg.bestFullSec > 0));
      const nextPlan = buildSessionPlan({ program: programRef.current, measureFull, ...cfg });
      const eng = new RetentionEngine(nextPlan, cfg);
      engineRef.current = eng;
      setPlan(nextPlan);
      liveSessionGate.set('breath-hold', true);
      const now = performance.now();
      handle(eng.start(now), now);
    },
    [handle]
  );

  const act = useCallback(
    (run: (eng: RetentionEngine, now: number) => RetentionEvent[]) => {
      const eng = engineRef.current;
      if (!eng) return;
      const now = performance.now();
      handle(run(eng, now), now);
    },
    [handle]
  );
  const breathe = useCallback(() => act((eng, now) => eng.breathe(now)), [act]);
  const skipToHold = useCallback(() => act((eng, now) => eng.skipToHold(now)), [act]);
  const stop = useCallback(() => act((eng, now) => eng.stop(now)), [act]);

  const running = phase !== 'IDLE';

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => refresh(performance.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running, refresh]);

  // During a hold the space bar or Enter works like the breath button, so eyes can stay closed
  const canBreathe = phase === 'HOLD' || phase === 'RECOVERY_HOLD';
  useEffect(() => {
    if (!canBreathe) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      if ((e.key !== ' ' && e.key !== 'Enter') || e.repeat || el?.closest('input, textarea, select, button')) return;
      e.preventDefault();
      breathe();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canBreathe, breathe]);

  // Leaving the module ends the session and keeps the finished holds
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => () => stopRef.current(), []);

  /** Advances the session clock and describes the orb for this moment. */
  const step = useCallback(
    (nowMs: number): RetentionOrbView => {
      const eng = engineRef.current;
      if (eng?.running) handle(eng.step(nowMs), nowMs);
      const plain = optRef.current.isIntuitive;
      if (!eng?.running) {
        const cfg = configRef.current;
        const isRounds = programRef.current === 'ROUNDS';
        return {
          phase: 'IDLE',
          label: 'Ready',
          scale: 0.45,
          accentHex: '#f97316',
          countdown: isRounds ? `${cfg.rounds} x ${cfg.chargeBreaths}` : cfg.bestFullSec > 0 ? '8 holds' : '1 hold',
          caption: isRounds
            ? plain
              ? 'Breathe, let go, hold, breathe in'
              : `Charge / hold / ${cfg.recoveryHoldSec}s recovery`
            : plain
              ? 'Rest, one breath in, hold'
              : 'Rest / full inhale / hold',
          frac: 0,
          audioPhase: 'IDLE'
        };
      }
      const el = Math.max(0, (nowMs - eng.phaseStartMs) / 1000);
      const total = eng.phaseSec();
      const p = total > 0 ? Math.min(1, el / total) : 0;
      const left = Math.max(0, total - el);
      const cur = eng.current;
      const count = `${cur.charge ? 'Round' : 'Hold'} ${eng.holdIndex + 1} of ${eng.plan.length}`;
      const breaths = `${eng.breath} / ${eng.config.chargeBreaths}`;
      const base = { phase: eng.phase, frac: p };
      switch (eng.phase) {
        case 'REST':
        case 'CLOSING':
          return {
            ...base,
            label: eng.phase === 'CLOSING' ? (plain ? 'Rest' : 'Closing rest') : plain ? 'Breathe easy' : 'Rest',
            scale: 0.5 + 0.12 * Math.sin((el * 2 * Math.PI) / 10),
            accentHex: '#14b8a6',
            countdown: formatHoldTime(Math.ceil(left)),
            caption: eng.phase === 'CLOSING' ? 'Lie still, breathe normally' : `Next: ${count.toLowerCase()}`,
            audioPhase: 'IDLE'
          };
        case 'CHARGE_IN':
          return {
            ...base,
            label: plain ? 'Breathe in' : 'Charge in',
            scale: 0.32 + ease(p) * 0.68,
            accentHex: '#06b6d4',
            countdown: breaths,
            caption: count,
            frac: eng.breath / Math.max(1, eng.config.chargeBreaths),
            audioPhase: 'CHARGE_IN'
          };
        case 'CHARGE_OUT':
          return {
            ...base,
            label: 'Let go',
            scale: 0.36 + ease(1 - p) * 0.64,
            accentHex: '#10b981',
            countdown: breaths,
            caption: count,
            frac: eng.breath / Math.max(1, eng.config.chargeBreaths),
            audioPhase: 'CHARGE_OUT'
          };
        case 'INHALE':
        case 'RECOVERY_IN':
          return {
            ...base,
            label: plain ? 'Breathe in' : eng.phase === 'INHALE' ? 'Full inhale' : 'Recovery inhale',
            scale: 0.3 + ease(p) * 0.7,
            accentHex: '#06b6d4',
            countdown: `${left.toFixed(1)} s`,
            caption: 'Fill all the way up',
            audioPhase: 'RECOVERY_IN'
          };
        case 'HOLD':
          return {
            ...base,
            label: cur.lung === 'empty' ? 'Empty hold' : 'Full hold',
            scale: cur.lung === 'empty' ? 0.55 : 1,
            accentHex: '#a855f7',
            countdown: cur.charge || eng.plan.length === 1 ? formatHoldTime(el) : formatHoldTime(Math.ceil(left)),
            caption: 'Breathe any time, then tap',
            audioPhase: cur.lung === 'empty' ? 'RETENTION' : 'HOLD_FULL'
          };
        default:
          return {
            ...base,
            label: plain ? 'Full hold' : 'Recovery hold',
            scale: 1,
            accentHex: '#f59e0b',
            countdown: `${Math.ceil(left)} s`,
            caption: 'Then let it all go',
            audioPhase: 'RECOVERY_HOLD'
          };
      }
    },
    [handle]
  );

  const clearHistory = useCallback(() => {
    clearRetentionHistory();
    setStored([]);
    setLegacyBestSec(0);
    setUnsaved([]);
  }, []);

  return {
    program, selectProgram,
    rounds, setRounds,
    chargeBreaths, setChargeBreaths,
    chargePaceSec, setChargePaceSec,
    recoveryHoldSec, setRecoveryHoldSec,
    phase, running, canBreathe, holdIndex, plan,
    holds, baseline: rest.baseline, closing: rest.closing, liveHr, holdElapsedSec,
    chartRef, chartVersion,
    sessions, progress, lung, bestEmptySec, bestFullSec,
    bestSec: lung === 'empty' ? bestEmptySec : bestFullSec,
    hasHeart: rrIntervals.length > 0,
    isDemo: isSimulating,
    isStrap: isConnected && !isSimulating,
    start, stop, breathe, skipToHold, step, clearHistory
  };
}

export type RetentionLab = ReturnType<typeof useRetentionLab>;
