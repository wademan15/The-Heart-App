import React, { useState, useEffect, useRef } from 'react';
import { Play, Square, RotateCcw, Download, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { DiagnosticsMetrics } from '../../../types';

interface ReflexStepDef {
  id: 'deep_breath' | 'valsalva' | 'stand_30_15' | 'cold_face' | 'bellavere_sl';
  title: string;
  durationSec: number;
  targetArm: string;
  normalRule: string;
  instruction: string;
}

const REFLEX_STEPS: ReflexStepDef[] = [
  {
    id: 'deep_breath',
    title: '1. Deep Breath Test (6 BPM)',
    durationSec: 60,
    targetArm: 'Vagal Efferent',
    normalRule: 'ΔHR > 15 bpm',
    instruction: 'Breathe smoothly at 5s inhale / 5s exhale (6 breaths/min) for 60s. Maximal E:I heart-rate swing indexes parasympathetic reserve.'
  },
  {
    id: 'valsalva',
    title: '2. 4-Phase Valsalva Maneuver',
    durationSec: 60,
    targetArm: 'Baroreflex (Phases I–IV)',
    normalRule: 'Valsalva Ratio > 1.20',
    instruction: 'Rest 10s (Baseline) → Exhale gently against closed glottis 15s (Phases I–II) → Release & breathe normally 35s (Phases III–IV overshoot).'
  },
  {
    id: 'stand_30_15',
    title: '3. Lying-to-Standing 30:15',
    durationSec: 60,
    targetArm: 'Vagal Orthostatic Reflex',
    normalRule: '30:15 Ratio > 1.04',
    instruction: 'Begin supine for 15s, then stand briskly at t=15s. Tracks shortest RR near beat 15 (tachycardia peak) vs longest RR near beat 30 (vagal rebound).'
  },
  {
    id: 'cold_face',
    title: '4. Cold Face Diving Reflex',
    durationSec: 45,
    targetArm: 'Trigeminal-Vagal',
    normalRule: 'HR Drop >= 6 bpm',
    instruction: 'Rest 10s (Baseline) -> Apply cool compress to forehead/cheeks without breath-holding strain for 25s (Stressor) -> Remove for 10s recovery.'
  },
  {
    id: 'bellavere_sl',
    title: '5. Bellavere Standing-to-Lying (S/L)',
    durationSec: 60,
    targetArm: 'Sympathetic Withdrawal',
    normalRule: 'S/L Ratio > 1.10',
    instruction: 'Stand quietly 15s, then lie flat smoothly at t=15s. Ratio of longest RR in beats 20–25 to shortest RR in beats 1–5 isolates sympathetic withdrawal.'
  }
];

interface TimestampedBeat {
  rrMs: number;
  hrBpm: number;
  tSec: number;
}

export interface ReflexStepOutcome {
  id: ReflexStepDef['id'];
  title: string;
  value: number;
  unit: string;
  normalRule: string;
  status: 'NORMAL' | 'BORDERLINE' | 'IMPAIRED';
  detail: string;
}

interface Props {
  metrics: DiagnosticsMetrics;
  rrIntervals: number[];
  bpm: number;
}

export const ProvocativeReflexBattery: React.FC<Props> = ({ metrics, rrIntervals, bpm }) => {
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<string, ReflexStepOutcome>>({});
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const capturedBeatsRef = useRef<TimestampedBeat[]>([]);
  const prevRrArrayRef = useRef<number[] | null>(null);
  const stepStartMsRef = useRef<number>(0);
  const lastIngestMsRef = useRef<number>(0);
  const scoringLockRef = useRef<boolean>(false);

  const step = REFLEX_STEPS[activeIdx];
  const hasLiveSignal = bpm > 0 && rrIntervals.length > 0;

  // Record real beats monotonically using array length / ring-buffer shift (never dropping identical consecutive RR values)
  useEffect(() => {
    if (!running) {
      prevRrArrayRef.current = rrIntervals;
      return;
    }
    if (rrIntervals.length === 0) return;
    const prev = prevRrArrayRef.current;
    if (rrIntervals === prev) return;
    prevRrArrayRef.current = rrIntervals;

    const nowMs = performance.now();
    const tSec = Math.max(0, (nowMs - stepStartMsRef.current) / 1000);
    let fresh: number[] = [];

    if (!prev || prev.length === 0) {
      fresh = [rrIntervals[rrIntervals.length - 1]];
    } else if (rrIntervals.length > prev.length) {
      fresh = rrIntervals.slice(prev.length);
    } else if (rrIntervals.length === prev.length) {
      // Rolling capped buffer: detect shift k in 1..5
      const len = rrIntervals.length;
      let shiftK = 0;
      for (let k = 1; k <= Math.min(5, len - 1); k++) {
        let match = true;
        for (let j = 0; j < len - k; j++) {
          if (prev[j + k] !== rrIntervals[j]) {
            match = false;
            break;
          }
        }
        if (match) {
          shiftK = k;
          break;
        }
      }
      if (shiftK > 0) {
        // Distinguish true beat shift from spurious array clone with identical content
        let exactSame = true;
        for (let j = 0; j < len; j++) {
          if (prev[j] !== rrIntervals[j]) {
            exactSame = false;
            break;
          }
        }
        const latest = rrIntervals[len - 1];
        if (!exactSame || nowMs - lastIngestMsRef.current >= Math.max(250, 0.85 * latest)) {
          fresh = rrIntervals.slice(len - shiftK);
        }
      } else {
        fresh = [rrIntervals[len - 1]];
      }
    } else {
      // Buffer reset / shortened
      fresh = [rrIntervals[rrIntervals.length - 1]];
    }

    for (const rr of fresh) {
      if (Number.isFinite(rr) && rr > 300 && rr < 2000) {
        capturedBeatsRef.current.push({ rrMs: rr, hrBpm: 60000 / rr, tSec });
        lastIngestMsRef.current = nowMs;
      }
    }
  }, [running, rrIntervals]);

  const scoreCurrentStep = () => {
    if (scoringLockRef.current) return;
    scoringLockRef.current = true;
    setRunning(false);

    const beats = capturedBeatsRef.current;
    if (beats.length < 6) {
      setStatusNotice(`Insufficient live beats captured (${beats.length}/6 minimum). Keep sensor connected and retry.`);
      scoringLockRef.current = false;
      return;
    }
    setStatusNotice(null);

    const rrs = beats.map(b => b.rrMs);
    const hrs = beats.map(b => b.hrBpm);

    let outcome: ReflexStepOutcome;
    if (step.id === 'deep_breath') {
      const sorted = [...hrs].sort((a, b) => a - b);
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
      const p05 = sorted[Math.floor(sorted.length * 0.05)];
      const deltaHr = Math.max(0, p95 - p05);
      const status = deltaHr > 15 ? 'NORMAL' : deltaHr >= 10 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(deltaHr.toFixed(1)),
        unit: 'bpm',
        normalRule: step.normalRule,
        status,
        detail: `Max ${p95.toFixed(0)} / Min ${p05.toFixed(0)} bpm across ${beats.length} real beats`
      };
    } else if (step.id === 'valsalva') {
      // Wall-clock phases: Baseline 0-10s, Strain (Phases I-II) 10-25s, Release (Phases III-IV) >=25s
      const strainBeats = beats.filter(b => b.tSec >= 10 && b.tSec < 25);
      const releaseBeats = beats.filter(b => b.tSec >= 25);
      if (strainBeats.length < 2 || releaseBeats.length < 2) {
        setStatusNotice('Valsalva requires beats across both Strain (10-25s) and Release (>=25s) phases.');
        scoringLockRef.current = false;
        return;
      }
      const strainMinRr = Math.min(...strainBeats.map(b => b.rrMs));
      const releaseMaxRr = Math.max(...releaseBeats.map(b => b.rrMs));
      const ratio = strainMinRr > 0 ? releaseMaxRr / strainMinRr : 1.0;
      const status = ratio > 1.2 ? 'NORMAL' : ratio >= 1.11 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(ratio.toFixed(2)),
        unit: 'ratio',
        normalRule: step.normalRule,
        status,
        detail: `Strain (10-25s) min RR ${strainMinRr.toFixed(0)} ms -> Release (>=25s) max RR ${releaseMaxRr.toFixed(0)} ms`
      };
    } else if (step.id === 'stand_30_15') {
      // Wall-clock phases: Supine 0-15s, Standing >=15s
      const postStand = beats.filter(b => b.tSec >= 15).map(b => b.rrMs);
      if (postStand.length < 15) {
        setStatusNotice(`Lying-to-Standing requires >=15 post-stand beats after t=15s (captured ${postStand.length}).`);
        scoringLockRef.current = false;
        return;
      }
      const around15 = postStand.slice(Math.min(postStand.length - 1, 10), Math.min(postStand.length, 20));
      const around30 = postStand.slice(Math.min(postStand.length - 1, 24), Math.min(postStand.length, 36));
      const rr15 = around15.length ? Math.min(...around15) : Math.min(...postStand);
      const rr30 = around30.length ? Math.max(...around30) : Math.max(...postStand);
      const ratio = rr15 > 0 ? rr30 / rr15 : 1.0;
      const status = ratio > 1.04 ? 'NORMAL' : ratio >= 1.01 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(ratio.toFixed(2)),
        unit: '30:15',
        normalRule: step.normalRule,
        status,
        detail: `Post-stand beat ~15 nadir ${rr15.toFixed(0)} ms -> beat ~30 rebound ${rr30.toFixed(0)} ms (${postStand.length} post-stand beats)`
      };
    } else if (step.id === 'cold_face') {
      // Wall-clock phases: Baseline 0-10s, Cold Compress Stressor 10-35s, Recovery 35-45s
      const baseBeats = beats.filter(b => b.tSec < 10);
      const stressorBeats = beats.filter(b => b.tSec >= 10 && b.tSec < 35);
      const baseSlice = baseBeats.length >= 2 ? baseBeats : beats.slice(0, Math.min(3, beats.length));
      const stressSlice = stressorBeats.length >= 2 ? stressorBeats : beats.slice(baseSlice.length);
      if (baseSlice.length === 0 || stressSlice.length === 0) {
        setStatusNotice('Cold Face requires beats in both Baseline (0-10s) and Stressor (10-35s) phases.');
        scoringLockRef.current = false;
        return;
      }
      const baseHr = baseSlice.reduce((sum, b) => sum + b.hrBpm, 0) / baseSlice.length;
      const minHr = Math.min(...stressSlice.map(b => b.hrBpm));
      const drop = Math.max(0, baseHr - minHr);
      const status = drop >= 6 ? 'NORMAL' : drop >= 3 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(drop.toFixed(1)),
        unit: 'bpm drop',
        normalRule: step.normalRule,
        status,
        detail: `Baseline (0-10s, n=${baseSlice.length}) ${baseHr.toFixed(0)} -> Stressor nadir ${minHr.toFixed(0)} bpm`
      };
    } else {
      // Bellavere's Standing-to-Lying (S/L) Reverse Maneuver:
      // Wall-clock phases: Standing 0-15s, Lying >=15s -> Longest RR in beats 20-25 / Shortest RR in beats 1-5
      const postLie = beats.filter(b => b.tSec >= 15).map(b => b.rrMs);
      if (postLie.length < 10) {
        setStatusNotice(`Bellavere S/L requires >=10 post-lying beats after t=15s (captured ${postLie.length}).`);
        scoringLockRef.current = false;
        return;
      }
      const early1to5 = postLie.slice(0, Math.min(5, postLie.length));
      const late20to25 =
        postLie.length >= 20
          ? postLie.slice(19, Math.min(25, postLie.length))
          : postLie.slice(Math.max(0, postLie.length - 6));
      const shortest1to5 = Math.min(...early1to5);
      const longest20to25 = Math.max(...late20to25);
      const slRatio = shortest1to5 > 0 ? longest20to25 / shortest1to5 : 1.0;
      const status = slRatio > 1.1 ? 'NORMAL' : slRatio >= 1.04 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(slRatio.toFixed(2)),
        unit: 'S/L',
        normalRule: step.normalRule,
        status,
        detail: `Post-lie beats 1-5 min ${shortest1to5.toFixed(0)} ms -> beats 20-25 max ${longest20to25.toFixed(0)} ms (${rrs.length} total beats)`
      };
    }

    setOutcomes(prev => ({ ...prev, [step.id]: outcome }));
    scoringLockRef.current = false;
  };

  // Wall-clock timer: cleanly outside state updaters, never injects synthetic beats
  const scoreRef = useRef(scoreCurrentStep);
  scoreRef.current = scoreCurrentStep;
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const elapsed = (performance.now() - stepStartMsRef.current) / 1000;
      if (elapsed >= step.durationSec) {
        window.clearInterval(id);
        setElapsedSec(step.durationSec);
        scoreRef.current();
      } else {
        setElapsedSec(elapsed);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [running, step]);

  const startStep = (idx = activeIdx) => {
    if (!hasLiveSignal) {
      setStatusNotice('Live heart-rate and RR stream required before starting a provocative reflex maneuver.');
      return;
    }
    setActiveIdx(idx);
    setStatusNotice(null);
    capturedBeatsRef.current = [];
    prevRrArrayRef.current = rrIntervals;
    stepStartMsRef.current = performance.now();
    lastIngestMsRef.current = 0;
    scoringLockRef.current = false;
    setElapsedSec(0);
    setRunning(true);
  };

  const exportBattery = () => {
    const payload = {
      protocol: 'Guided 5-Minute Provocative Autonomic Reflex Battery',
      timestamp: new Date().toISOString(),
      restingPrsaDcMs: metrics.shortTermPrsa?.dcMs ?? metrics.decelerationCapacity,
      restingPrsaAcMs: metrics.shortTermPrsa?.acMs ?? metrics.accelerationCapacity,
      outcomes: Object.values(outcomes)
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reflex-battery-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Visual phase cue for active maneuver
  const phaseCue = (() => {
    if (!running) return 'READY — Press Start Maneuver';
    if (step.id === 'deep_breath') {
      const cyc = elapsedSec % 10;
      return cyc < 5 ? `INHALE (${(5 - cyc).toFixed(1)}s)` : `EXHALE (${(10 - cyc).toFixed(1)}s)`;
    }
    if (step.id === 'valsalva') {
      if (elapsedSec < 10) return `BASELINE REST (${(10 - elapsedSec).toFixed(0)}s)`;
      if (elapsedSec < 25) return `PHASE I–II STRAIN (${(25 - elapsedSec).toFixed(0)}s)`;
      return `PHASE III–IV RELEASE & OVERSHOOT (${(60 - elapsedSec).toFixed(0)}s)`;
    }
    if (step.id === 'stand_30_15') {
      return elapsedSec < 15
        ? `STAY SUPINE (${(15 - elapsedSec).toFixed(0)}s)`
        : `STAND UPRIGHT — TRACKING 30:15 (${(60 - elapsedSec).toFixed(0)}s)`;
    }
    if (step.id === 'cold_face') {
      if (elapsedSec < 10) return `BASELINE REST (${(10 - elapsedSec).toFixed(0)}s)`;
      if (elapsedSec < 35) return `COLD COMPRESS ON FOREHEAD (${(35 - elapsedSec).toFixed(0)}s)`;
      return `REMOVE COMPRESS — RECOVERY (${(45 - elapsedSec).toFixed(0)}s)`;
    }
    return elapsedSec < 15
      ? `STAY STANDING (${(15 - elapsedSec).toFixed(0)}s)`
      : `LIE FLAT — BELLAVERE S/L BEATS 1–5 vs 20–25 (${(60 - elapsedSec).toFixed(0)}s)`;
  })();

  const progressPct = Math.min(100, (elapsedSec / step.durationSec) * 100);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
            Guided 5-Minute Provocative Reflex Battery
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Dynamic autonomic challenges including Bellavere&apos;s Standing-to-Lying (S/L) sympathetic withdrawal maneuver.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportBattery}
            disabled={Object.keys(outcomes).length === 0}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:border-cyan-500 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export Scorecard
          </button>
          <button
            type="button"
            onClick={() => {
              setRunning(false);
              setElapsedSec(0);
              setOutcomes({});
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-400"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Step selector strip */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {REFLEX_STEPS.map((s, idx) => {
          const done = outcomes[s.id];
          const isCur = idx === activeIdx;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setRunning(false);
                setElapsedSec(0);
                setActiveIdx(idx);
              }}
              className={`text-left p-2.5 rounded border transition-colors ${
                isCur
                  ? 'border-cyan-500 bg-cyan-50/70 dark:bg-cyan-950/30'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-slate-400 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                <span>{s.durationSec}s</span>
                {done ? (
                  <span
                    className={
                      done.status === 'NORMAL'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : done.status === 'BORDERLINE'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    ● {done.value}
                  </span>
                ) : (
                  <span>—</span>
                )}
              </div>
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100 mt-1 leading-snug">
                {s.title}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{s.targetArm}</div>
            </button>
          );
        })}
      </div>

      {/* Active maneuver runner */}
      <div className="p-4 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
              {step.targetArm} · Normal: {step.normalRule}
            </div>
            <div className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {step.title}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!running ? (
              <button
                type="button"
                onClick={() => startStep(activeIdx)}
                disabled={!hasLiveSignal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-semibold rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 disabled:cursor-not-allowed text-white"
              >
                <Play className="w-3.5 h-3.5" />
                {hasLiveSignal ? 'Start Maneuver' : 'No Live Signal'}
              </button>
            ) : (
              <button
                type="button"
                onClick={scoreCurrentStep}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-semibold rounded bg-amber-600 hover:bg-amber-500 text-white"
              >
                <Square className="w-3.5 h-3.5" />
                Finish &amp; Score Now
              </button>
            )}
          </div>
        </div>

        {!hasLiveSignal && (
          <div className="px-2.5 py-1.5 rounded border border-amber-500/40 bg-amber-950/20 text-[11px] font-mono text-amber-400">
            NO SIGNAL — Connect a live chest strap (Polar H10 / BLE HRM) or enable the simulator before running reflex challenges.
          </div>
        )}

        {statusNotice && (
          <div className="px-2.5 py-1.5 rounded border border-rose-500/40 bg-rose-950/20 text-[11px] font-mono text-rose-400">
            {statusNotice}
          </div>
        )}

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{step.instruction}</p>

        {/* Live cue + progress bar */}
        <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{phaseCue}</span>
            <span className="text-slate-500 dark:text-slate-400">
              {elapsedSec.toFixed(1)}s / {step.durationSec}s · Live HR {bpm ? `${bpm.toFixed(0)} bpm` : '—'}
            </span>
          </div>
          <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded mt-2 overflow-hidden">
            <div
              className="h-full bg-cyan-500 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Completed scorecard table */}
        {Object.keys(outcomes).length > 0 && (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead className="bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-[11px] uppercase">
                <tr>
                  <th className="text-left py-2 px-3">Maneuver</th>
                  <th className="text-right py-2 px-3">Measured</th>
                  <th className="text-left py-2 px-3">Reference</th>
                  <th className="text-left py-2 px-3">Status</th>
                  <th className="text-left py-2 px-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {REFLEX_STEPS.map(def => {
                  const res = outcomes[def.id];
                  if (!res) return null;
                  return (
                    <tr key={def.id} className="text-slate-800 dark:text-slate-200">
                      <td className="py-2 px-3 font-sans font-medium">{res.title}</td>
                      <td className="py-2 px-3 text-right font-semibold">
                        {res.value} <span className="text-slate-400">{res.unit}</span>
                      </td>
                      <td className="py-2 px-3 text-slate-500 dark:text-slate-400">{res.normalRule}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`inline-flex items-center gap-1 ${
                            res.status === 'NORMAL'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : res.status === 'BORDERLINE'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {res.status === 'NORMAL' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          )}
                          {res.status}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-500 dark:text-slate-400 font-sans text-[11px]">
                        {res.detail}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
