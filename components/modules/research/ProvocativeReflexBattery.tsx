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
    targetArm: 'Trigeminal–Vagal',
    normalRule: 'HR Drop ≥ 6 bpm',
    instruction: 'Apply cool compress to forehead/cheeks without breath-holding strain for 30s, then remove for 15s recovery.'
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

  const capturedRrRef = useRef<number[]>([]);
  const capturedHrRef = useRef<number[]>([]);
  const prevRrTailRef = useRef<number | null>(null);

  const step = REFLEX_STEPS[activeIdx];

  // Record beats while running
  useEffect(() => {
    if (!running || rrIntervals.length === 0) return;
    const latest = rrIntervals[rrIntervals.length - 1];
    if (latest > 300 && latest < 2000 && latest !== prevRrTailRef.current) {
      prevRrTailRef.current = latest;
      capturedRrRef.current.push(latest);
      capturedHrRef.current.push(60000 / latest);
    }
  }, [running, rrIntervals]);

  // Also sample BPM at 2 Hz in case simulator updates identically
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setElapsedSec(prev => {
        const next = prev + 0.5;
        if (bpm > 30 && bpm < 220 && capturedHrRef.current.length < Math.floor(next * 1.2)) {
          capturedHrRef.current.push(bpm);
          capturedRrRef.current.push(60000 / bpm);
        }
        if (next >= step.durationSec) {
          scoreCurrentStep();
          return step.durationSec;
        }
        return next;
      });
    }, 500);
    return () => window.clearInterval(id);
  }, [running, step, bpm]);

  const scoreCurrentStep = () => {
    setRunning(false);
    const rrs = capturedRrRef.current.length >= 6 ? capturedRrRef.current : rrIntervals.slice(-45);
    const hrs =
      capturedHrRef.current.length >= 6
        ? capturedHrRef.current
        : rrs.map(r => (r > 250 ? 60000 / r : bpm || 70));

    let outcome: ReflexStepOutcome;
    if (step.id === 'deep_breath') {
      const sorted = [...hrs].sort((a, b) => a - b);
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 75;
      const p05 = sorted[Math.floor(sorted.length * 0.05)] ?? 65;
      const deltaHr = Math.max(0, p95 - p05);
      const status = deltaHr > 15 ? 'NORMAL' : deltaHr >= 10 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(deltaHr.toFixed(1)),
        unit: 'bpm',
        normalRule: step.normalRule,
        status,
        detail: `Max ${p95.toFixed(0)} / Min ${p05.toFixed(0)} bpm across ${rrs.length} beats`
      };
    } else if (step.id === 'valsalva') {
      const mid = Math.max(4, Math.floor(rrs.length * 0.45));
      const strainMinRr = Math.min(...rrs.slice(0, mid));
      const releaseMaxRr = Math.max(...rrs.slice(mid));
      const ratio = strainMinRr > 0 ? releaseMaxRr / strainMinRr : 1.0;
      const status = ratio > 1.2 ? 'NORMAL' : ratio >= 1.11 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(ratio.toFixed(2)),
        unit: 'ratio',
        normalRule: step.normalRule,
        status,
        detail: `Phase II min RR ${strainMinRr.toFixed(0)} ms → Phase IV max RR ${releaseMaxRr.toFixed(0)} ms`
      };
    } else if (step.id === 'stand_30_15') {
      const offset = Math.max(0, Math.floor(rrs.length * 0.25));
      const postStand = rrs.slice(offset);
      const around15 = postStand.slice(Math.min(postStand.length - 1, 10), Math.min(postStand.length, 20));
      const around30 = postStand.slice(Math.min(postStand.length - 1, 24), Math.min(postStand.length, 36));
      const rr15 = around15.length ? Math.min(...around15) : Math.min(...rrs);
      const rr30 = around30.length ? Math.max(...around30) : Math.max(...rrs);
      const ratio = rr15 > 0 ? rr30 / rr15 : 1.0;
      const status = ratio > 1.04 ? 'NORMAL' : ratio >= 1.01 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(ratio.toFixed(2)),
        unit: '30:15',
        normalRule: step.normalRule,
        status,
        detail: `Beat ~15 nadir ${rr15.toFixed(0)} ms → Beat ~30 rebound ${rr30.toFixed(0)} ms`
      };
    } else if (step.id === 'cold_face') {
      const baseHr = hrs.slice(0, Math.max(3, Math.floor(hrs.length * 0.25))).reduce((a, b) => a + b, 0) / Math.max(1, Math.floor(hrs.length * 0.25));
      const minHr = Math.min(...hrs);
      const drop = Math.max(0, baseHr - minHr);
      const status = drop >= 6 ? 'NORMAL' : drop >= 3 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(drop.toFixed(1)),
        unit: 'bpm drop',
        normalRule: step.normalRule,
        status,
        detail: `Baseline ${baseHr.toFixed(0)} → Nadir ${minHr.toFixed(0)} bpm`
      };
    } else {
      // Bellavere's Standing-to-Lying (S/L) Reverse Maneuver:
      // Longest RR in beats 20-25 / Shortest RR in beats 1-5 after lying down
      const lieStart = Math.max(0, Math.floor(rrs.length * 0.25));
      const postLie = rrs.slice(lieStart);
      const early1to5 = postLie.slice(0, Math.min(5, postLie.length));
      const late20to25 =
        postLie.length >= 20
          ? postLie.slice(19, Math.min(25, postLie.length))
          : postLie.slice(Math.max(0, postLie.length - 6));
      const shortest1to5 = early1to5.length ? Math.min(...early1to5) : Math.min(...rrs);
      const longest20to25 = late20to25.length ? Math.max(...late20to25) : Math.max(...rrs);
      const slRatio = shortest1to5 > 0 ? longest20to25 / shortest1to5 : 1.0;
      const status = slRatio > 1.1 ? 'NORMAL' : slRatio >= 1.04 ? 'BORDERLINE' : 'IMPAIRED';
      outcome = {
        id: step.id,
        title: step.title,
        value: Number(slRatio.toFixed(2)),
        unit: 'S/L',
        normalRule: step.normalRule,
        status,
        detail: `Beats 1–5 min ${shortest1to5.toFixed(0)} ms → Beats 20–25 max ${longest20to25.toFixed(0)} ms (Sympathetic withdrawal)`
      };
    }

    setOutcomes(prev => ({ ...prev, [step.id]: outcome }));
  };

  const startStep = (idx = activeIdx) => {
    setActiveIdx(idx);
    capturedRrRef.current = [];
    capturedHrRef.current = [];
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
      return elapsedSec < 30
        ? `COLD COMPRESS ON FOREHEAD (${(30 - elapsedSec).toFixed(0)}s)`
        : `REMOVE COMPRESS — RECOVERY (${(45 - elapsedSec).toFixed(0)}s)`;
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-semibold rounded bg-cyan-600 hover:bg-cyan-500 text-white"
              >
                <Play className="w-3.5 h-3.5" />
                Start Maneuver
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
