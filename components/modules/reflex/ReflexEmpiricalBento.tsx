import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Play,
  RotateCcw,
  Square
} from 'lucide-react';
import { DualLensPanel } from '../../shared/DualLensCard';
import type { ReflexStepId } from './reflexIntuitiveCanvas';
import { CalmText } from '../../shared/CalmText';

export interface EmpiricalReflexStepDef {
  id: ReflexStepId;
  title: string;
  durationSec: number;
  targetArm: string;
  normalRule: string;
  instruction: string;
}

export interface EmpiricalReflexOutcome {
  id: ReflexStepId;
  title: string;
  value: number;
  unit: string;
  normalRule: string;
  status: 'NORMAL' | 'BORDERLINE' | 'IMPAIRED';
  detail: string;
}

interface ReflexEmpiricalBentoProps {
  steps: readonly EmpiricalReflexStepDef[];
  activeIdx: number;
  running: boolean;
  elapsedSec: number;
  hasLiveSignal: boolean;
  bpm: number;
  phaseCue: string;
  statusNotice: string | null;
  outcomes: Record<string, EmpiricalReflexOutcome>;
  isDarkMode: boolean;
  onSelectStep: (idx: number) => void;
  onStartStep: (idx: number) => void;
  onFinishNow: () => void;
  onResetAll: () => void;
  onExportBattery: () => void;
}

export const ReflexEmpiricalBento: React.FC<ReflexEmpiricalBentoProps> = ({
  steps,
  activeIdx,
  running,
  elapsedSec,
  hasLiveSignal,
  bpm,
  phaseCue,
  statusNotice,
  outcomes,
  isDarkMode,
  onSelectStep,
  onStartStep,
  onFinishNow,
  onResetAll,
  onExportBattery
}) => {
  const step = steps[activeIdx] ?? steps[0];
  const progressPct = Math.min(100, (elapsedSec / step.durationSec) * 100);

  const heading = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const card = isDarkMode ? 'border-slate-800 bg-[#0c1119]' : 'border-slate-200 bg-white';
  const inner = isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50';
  const btn = isDarkMode
    ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
    : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400';

  return (
    <div className="space-y-4 min-w-0">
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b pb-3 ${
          isDarkMode ? 'border-slate-800' : 'border-slate-200'
        }`}
      >
        <div>
          <h3 className={`text-sm font-semibold tracking-tight ${heading}`}>
            Guided 5-Minute Provocative Reflex Battery
          </h3>
          <p className={`text-xs ${subtle}`}>
            Dynamic autonomic challenges including Bellavere&apos;s Standing-to-Lying (S/L)
            sympathetic withdrawal maneuver.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExportBattery}
            disabled={Object.keys(outcomes).length === 0}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono border rounded disabled:opacity-40 transition-colors ${btn}`}
          >
            <Download className="w-3.5 h-3.5" />
            Export Scorecard
          </button>
          <button
            type="button"
            onClick={onResetAll}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono border rounded transition-colors ${btn}`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Step selector strip */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {steps.map((s, idx) => {
          const done = outcomes[s.id];
          const isCur = idx === activeIdx;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectStep(idx)}
              className={`text-left p-2.5 rounded border transition-colors ${
                isCur
                  ? isDarkMode
                    ? 'border-cyan-500 bg-cyan-950/30'
                    : 'border-cyan-500 bg-cyan-50/70'
                  : isDarkMode
                    ? 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                    : 'border-slate-200 bg-slate-50/70 hover:border-slate-400'
              }`}
            >
              <div className={`flex items-center justify-between gap-1 text-[11px] font-mono ${subtle}`}>
                <span>{s.durationSec}s</span>
                {done ? (
                  <span
                    className={`inline-flex items-center gap-1 ${
                      done.status === 'NORMAL'
                        ? isDarkMode
                          ? 'text-emerald-400'
                          : 'text-emerald-600'
                        : done.status === 'BORDERLINE'
                          ? isDarkMode
                            ? 'text-amber-400'
                            : 'text-amber-600'
                          : isDarkMode
                            ? 'text-rose-400'
                            : 'text-rose-600'
                    }`}
                  >
                    <span
                      className={`inline-block w-1.5 h-1.5 rounded-full ${
                        done.status === 'NORMAL'
                          ? 'bg-emerald-500'
                          : done.status === 'BORDERLINE'
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                      }`}
                      aria-hidden="true"
                    />
                    {done.value}
                  </span>
                ) : (
                  <span>--</span>
                )}
              </div>
              <div className={`text-xs font-medium mt-1 leading-snug ${heading}`}>{s.title}</div>
              <div className={`text-[11px] mt-0.5 ${subtle}`}>{s.targetArm}</div>
            </button>
          );
        })}
      </div>

      {/* Active maneuver runner */}
      <div className={`p-4 rounded border space-y-3 ${card}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div
              className={`text-xs font-mono uppercase tracking-wider ${
                isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
              }`}
            >
              {step.targetArm} · Normal: {step.normalRule}
            </div>
            <div className={`text-base font-semibold mt-0.5 ${heading}`}>{step.title}</div>
          </div>
          <div className="flex items-center gap-2">
            {!running ? (
              <button
                type="button"
                onClick={() => onStartStep(activeIdx)}
                disabled={!hasLiveSignal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-semibold rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 disabled:cursor-not-allowed text-white"
              >
                <Play className="w-3.5 h-3.5" />
                {hasLiveSignal ? 'Start Maneuver' : 'No Live Signal'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onFinishNow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-semibold rounded bg-amber-600 hover:bg-amber-500 text-white"
              >
                <Square className="w-3.5 h-3.5" />
                Finish &amp; Score Now
              </button>
            )}
          </div>
        </div>

        {!hasLiveSignal && (
          <div
            className={`px-2.5 py-1.5 rounded border text-[11px] font-mono ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-950/20 text-amber-300'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            NO SIGNAL — Connect a live chest strap (Polar H10 / BLE HRM) or enable the simulator before running reflex challenges.
          </div>
        )}

        {statusNotice && (
          <div
            className={`px-2.5 py-1.5 rounded border text-[11px] font-mono ${
              isDarkMode
                ? 'border-rose-500/40 bg-rose-950/20 text-rose-300'
                : 'border-rose-400 bg-rose-50 text-rose-800'
            }`}
          >
            {statusNotice}
          </div>
        )}

        <p className={`text-xs leading-relaxed ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
          {step.instruction}
        </p>

        <div className={`p-3 rounded border ${inner}`}>
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span className={`font-semibold ${heading}`}>{phaseCue}</span>
            <span className={subtle}>
              {elapsedSec.toFixed(1)}s / {step.durationSec}s · Live HR <CalmText>{bpm ? `${bpm.toFixed(0)} bpm` : '--'}</CalmText>
            </span>
          </div>
          <div className={`h-1.5 w-full rounded mt-2 overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="h-full bg-cyan-500 transition-all duration-300" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        {Object.keys(outcomes).length > 0 && (
          <div className={`overflow-x-auto border rounded ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
            <table className="w-full text-xs font-mono tabular-nums">
              <thead
                className={`text-[11px] uppercase ${
                  isDarkMode ? 'bg-slate-900 text-slate-400' : 'bg-slate-100 text-slate-600'
                }`}
              >
                <tr>
                  <th className="text-left py-2 px-3">Maneuver</th>
                  <th className="text-right py-2 px-3">Measured</th>
                  <th className="text-left py-2 px-3">Reference</th>
                  <th className="text-left py-2 px-3">Status</th>
                  <th className="text-left py-2 px-3">Notes</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDarkMode ? 'divide-slate-800' : 'divide-slate-200'}`}>
                {steps.map(def => {
                  const res = outcomes[def.id];
                  if (!res) return null;
                  return (
                    <tr key={def.id} className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                      <td className="py-2 px-3 font-sans font-medium">{res.title}</td>
                      <td className="py-2 px-3 text-right font-semibold">
                        {res.value} <span className={subtle}>{res.unit}</span>
                      </td>
                      <td className={`py-2 px-3 ${subtle}`}>{res.normalRule}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`inline-flex items-center gap-1 ${
                            res.status === 'NORMAL'
                              ? isDarkMode
                                ? 'text-emerald-400'
                                : 'text-emerald-600'
                              : res.status === 'BORDERLINE'
                                ? isDarkMode
                                  ? 'text-amber-400'
                                  : 'text-amber-600'
                                : isDarkMode
                                  ? 'text-rose-400'
                                  : 'text-rose-600'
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
                      <td className={`py-2 px-3 font-sans text-[11px] ${subtle}`}>{res.detail}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DualLensPanel
        laymanTitle="Five Quick Checks on Your Reflex Range"
        laymanBody="Instead of only sitting still, these 5 brief maneuvers ask your heart to speed up or settle smoothly on cue. Healthy autonomic nerves pivot cleanly between action and recovery."
        laymanTakeaway="Perform seated or beside a chair, stop if dizzy, and treat this as educational feedback rather than a diagnosis."
        classicalTitle="Ewing Classical Provocative Reflex Battery & Bellavere S/L"
        classicalBody="Combines the 6-BPM deep-breathing E:I heart-rate swing, 4-phase Valsalva ratio (release overshoot max RR / strain nadir min RR), 30:15 active-stand rebound ratio, trigeminal cold-face diving bradycardia, and Bellavere standing-to-lying sympathetic withdrawal ratio."
        classicalFormula="Valsalva = maxRR_III-IV / minRR_I-II · 30:15 = RR_b30 / RR_b15 · S/L = RR_20-25 / RR_1-5"
        frontierTitle="Dynamic Autonomic Transfer Gain"
        frontierBody="Provocative challenges test closed-loop baroreflex and trigeminal-vagal gain outside quiet baseline equilibrium, exposing blunted overshoot or delayed withdrawal."
        frontierCitation="Ewing et al. (1985) Diabetes Care · Bellavere et al. · Task Force 1996"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
