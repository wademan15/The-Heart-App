import React from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Download,
  FileJson,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Trash2,
  VolumeX,
  Wind,
  X
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import { ActionToggleButton, ModuleActionStrip } from '../../shared/ModuleTemplatePrimitives';
import {
  ALPHA1_MIN_BEATS,
  ALPHA2_MIN_BEATS,
  CORE_MIN_BEATS,
  SAMPEN_MIN_BEATS,
  SURROGATE_MIN_BEATS,
  type SyntropyBreathPacing,
  type SyntropyHorizonEntry,
  type SyntropyRegime,
  type SyntropySessionStats,
  type SyntropySignalState,
  type SyntropyTrendPoint
} from '../../../services/syntropy_waveDsp';
import type { ReadinessMetrics, SyntropyMetrics, TakensInfoFlowMetrics } from '../../../types';
import { CalmText } from '../../shared/CalmText';

export interface SyntropyWaveEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isSimulating: boolean;
  signalState: SyntropySignalState;
  audioNotice: string | null;
  onDismissAudioNotice: () => void;
  isStill: boolean;
  onToggleStill: () => void;
  hasPacerControl: boolean;
  pacerActive: boolean;
  breathPacing: SyntropyBreathPacing;
  onToggleLinkedPacer: () => void;
  canReset: boolean;
  onReset: () => void;
  display: {
    syn: number;
    net: number;
    mi: number;
    regime: SyntropyRegime;
    currentStreakSec: number;
    longestStreakSec: number;
  };
  regimeLabels: Record<SyntropyRegime, string>;
  regimeColor: string;
  warmingUp: boolean;
  beatCount: number;
  warmupMilestones: Array<{ label: string; min: number; met: boolean }>;
  onDrawInterference: (frame: CanvasDrawContext) => void;
  onDrawTrend: (frame: CanvasDrawContext) => void;
  onTrendPointerMove: (e: React.MouseEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
  trendRedrawKey: string;
  hoveredPoint: SyntropyTrendPoint | null;
  trendStats: SyntropySessionStats;
  syntropy: SyntropyMetrics;
  readiness: ReadinessMetrics;
  alpha1: number;
  alpha2: number;
  sampEn: number;
  takensInfoFlow?: TakensInfoFlowMetrics;
  measuredProv: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  breathDirProv: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  breathDirLive: boolean;
  snapshots: SyntropyHorizonEntry[];
  settledCapture: boolean;
  onToggleSettledCapture: (v: boolean) => void;
  canCaptureSnapshot: boolean;
  onSaveSnapshot: () => void;
  persistenceHint: string | null;
  noteDraft: string;
  onChangeNoteDraft: (v: string) => void;
  ledgerOpen: boolean;
  onToggleLedger: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  confirmClear: boolean;
  onClearSnapshots: () => void;
  onDeleteSnapshot: (id: string) => void;
}

const fmtNet = (v: number): string => (v > 0 ? `+${v}` : `${v}`);
const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${String(rem).padStart(2, '0')}s` : `${rem}s`;
};

export const SyntropyWaveEmpiricalBento: React.FC<SyntropyWaveEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isSimulating,
  signalState,
  audioNotice,
  onDismissAudioNotice,
  isStill,
  onToggleStill,
  hasPacerControl,
  pacerActive,
  breathPacing,
  onToggleLinkedPacer,
  canReset,
  onReset,
  display,
  regimeLabels,
  regimeColor,
  warmingUp,
  beatCount,
  warmupMilestones,
  onDrawInterference,
  onDrawTrend,
  onTrendPointerMove,
  onTrendPointerLeave,
  trendRedrawKey,
  hoveredPoint,
  trendStats,
  syntropy,
  readiness,
  alpha1,
  alpha2,
  sampEn,
  takensInfoFlow,
  measuredProv,
  breathDirProv,
  breathDirLive,
  snapshots,
  settledCapture,
  onToggleSettledCapture,
  canCaptureSnapshot,
  onSaveSnapshot,
  persistenceHint,
  noteDraft,
  onChangeNoteDraft,
  ledgerOpen,
  onToggleLedger,
  onExportCsv,
  onExportJson,
  confirmClear,
  onClearSnapshots,
  onDeleteSnapshot
}) => {
  const ready = syntropy.inputsReady;
  const notReady = (flag: boolean | undefined) => ready !== undefined && !flag;
  const cardBorder = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';
  const subtleBg = isDarkMode ? 'bg-slate-900/60' : 'bg-slate-50';
  const btnNeutral = isDarkMode
    ? 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
    : 'bg-white border-slate-200 text-slate-700 hover:text-slate-950 hover:border-slate-300';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const primaryText = isDarkMode ? 'text-slate-200' : 'text-slate-900';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {signalState.signalNoisy && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode ? 'border-amber-500/45 bg-amber-950/30 text-amber-200' : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span className="font-medium leading-snug break-words">
              Signal quality gate active (&gt;20% beat artifacts or epoch rejection) — EMA smoothing, attractor streaks, and snapshot persistence paused until clean NN intervals return.
            </span>
          </div>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {signalState.artifactPct > 0 ? `${signalState.artifactPct}% artifacts` : 'Epoch gated'}
          </span>
        </div>
      )}

      {audioNotice && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode ? 'border-amber-500/40 bg-amber-950/25 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-center gap-2 min-w-[min(210px,100%)] flex-1">
            <VolumeX size={13} className="shrink-0" />
            <span>{audioNotice}</span>
          </div>
          <button type="button" onClick={onDismissAudioNotice} className="p-0.5 rounded opacity-75 hover:opacity-100 shrink-0" aria-label="Dismiss audio notice">
            <X size={12} />
          </button>
        </div>
      )}

      <ModuleActionStrip
        left={
          <>
            <ActionToggleButton active={isStill} onClick={onToggleStill} icon={isStill ? <Play size={11} /> : <Pause size={11} />} label={isStill ? 'Resume' : 'Still'} accent="amber" isDarkMode={isDarkMode} />
            {hasPacerControl && (
              <ActionToggleButton
                active={pacerActive}
                onClick={onToggleLinkedPacer}
                icon={<Wind size={11} />}
                label={pacerActive ? `Pacer ${breathPacing.bpm.toFixed(1)}/m` : 'Link Pacer 6.0/m'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            )}
            <ActionToggleButton active={false} onClick={onReset} disabled={!canReset} icon={<RotateCcw size={11} />} label="Reset Trend" accent="cyan" isDarkMode={isDarkMode} />
          </>
        }
        right={
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            {isSimulating && (
              <span className={`px-2 py-0.5 rounded-md border text-[10px] ${isDarkMode ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' : 'border-amber-300 bg-amber-50 text-amber-800'}`}>
                Simulated · Model Provenance
              </span>
            )}
            {!isSimulating && signalState.isHardwareLive && (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] ${isDarkMode ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300' : 'border-emerald-300 bg-emerald-50 text-emerald-800'}`}>
                <ShieldCheck size={11} />
                <span>Hardware Live</span>
              </span>
            )}
            {display.longestStreakSec >= 5 && (
              <span className={`tabular-nums text-[10px] ${mutedText}`}>
                Attractor <strong className={primaryText}>{fmtDuration(display.currentStreakSec)}</strong> · peak <strong className={primaryText}>{fmtDuration(display.longestStreakSec)}</strong>
              </span>
            )}
          </div>
        }
      />

      {warmingUp && !signalState.signalNoisy && (
        <div className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 text-[11px] ${cardBorder} ${subtleBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
            <span className={mutedText}>
              <CalmText>
                {signalState.warmupStage === 'WAITING'
                  ? 'Awaiting live RR interval buffer'
                  : signalState.warmupStage === 'CALIBRATING'
                    ? `Core warmup (${Math.min(beatCount, CORE_MIN_BEATS)}/${CORE_MIN_BEATS} beats)`
                    : `Preliminary horizon · DFA alpha2 stabilizes at ${ALPHA2_MIN_BEATS} beats (${beatCount}/${ALPHA2_MIN_BEATS})`}
              </CalmText>
            </span>
            <span className={`tabular-nums font-semibold ${primaryText}`}>
              <CalmText>{`${signalState.warmupPct}%`}</CalmText>
            </span>
          </div>
          <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${signalState.warmupPct}%`, backgroundColor: isDarkMode ? '#22d3ee' : '#0891b2' }} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {warmupMilestones.map(m => (
              <span
                key={m.label}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                  m.met
                    ? isDarkMode
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-500'
                      : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                {m.label} {m.min}b
              </span>
            ))}
          </div>
        </div>
      )}

      <div className={`relative w-full h-64 sm:h-72 rounded-xl overflow-hidden border ${cardBorder}`}>
        <CanvasStage
          onDraw={onDrawInterference}
          mode={isStill ? 'ondemand' : 'continuous'}
          redrawKey={isStill ? trendRedrawKey : undefined}
          maxFps={60}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel="Syntropy converging wave versus entropy diverging wave interference field"
        />
      </div>

      <div className="flex flex-col gap-1 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
          <span className={mutedText}>
            {hoveredPoint
              ? `${new Date(hoveredPoint.t).toLocaleTimeString()} · Syntropy ${hoveredPoint.syn.toFixed(0)}% · Net ${fmtNet(Math.round(hoveredPoint.net))} · ${regimeLabels[hoveredPoint.regime]}`
              : '30-Min Smoothed Session Trend (point or touch to inspect)'}
          </span>
          {trendStats.sampleCount >= 2 && trendStats.meanSyn !== null && (
            <span className={`tabular-nums ${mutedText}`}>
              Mean <strong className={primaryText}>{trendStats.meanSyn.toFixed(0)}%</strong> · Max <strong className={primaryText}>{trendStats.peakSyn?.toFixed(0)}%</strong> · Attractor <strong className={primaryText}>{trendStats.timeInAttractorPct}%</strong>
            </span>
          )}
        </div>
        <div className={`w-full h-28 sm:h-32 rounded-xl overflow-hidden border ${cardBorder}`} onMouseMove={onTrendPointerMove} onMouseLeave={onTrendPointerLeave}>
          <CanvasStage onDraw={onDrawTrend} mode={isStill ? 'ondemand' : 'continuous'} redrawKey={trendRedrawKey} maxFps={60} isMinimized={isHidden} isPowered={isPowered} ariaLabel="Session trend of syntropy index and net negentropy" />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <MetricReadout label="Syntropy Index" value={display.regime === 'CALIBRATING' ? '--' : display.syn} unit="%" sublabel="15 s EMA composite" provenance="EXPLORATORY" accentColor={regimeColor} isDarkMode={isDarkMode} />
        <MetricReadout label="Net Negentropy" value={display.regime === 'CALIBRATING' ? '--' : fmtNet(display.net)} unit="delta" sublabel="Order vs dispersion" provenance="EXPLORATORY" isDarkMode={isDarkMode} />
        <MetricReadout label="Lag-1 MI" value={display.regime === 'CALIBRATING' ? '--' : display.mi.toFixed(2)} unit="nats" sublabel={syntropy.surrogateCount && syntropy.surrogateCount > 0 ? `z ${(syntropy.miZScore ?? 0) >= 0 ? '+' : ''}${(syntropy.miZScore ?? 0).toFixed(1)}` : 'Predictability'} provenance={measuredProv} accentColor={isDarkMode ? '#22d3ee' : '#0891b2'} isDarkMode={isDarkMode} />
        <MetricReadout label="SampEn" value={display.regime === 'CALIBRATING' || notReady(ready?.sampEn) || !(sampEn > 0) ? '--' : sampEn.toFixed(2)} unit="nats" sublabel={notReady(ready?.sampEn) ? `needs ${SAMPEN_MIN_BEATS} beats` : `Dispersion ${syntropy.entropyDispersion.toFixed(0)}%`} provenance={measuredProv} isDarkMode={isDarkMode} />
        <MetricReadout label="DFA alpha1" value={display.regime === 'CALIBRATING' || notReady(ready?.alpha1) || !(alpha1 > 0) ? '--' : alpha1.toFixed(2)} unit="slope" sublabel={notReady(ready?.alpha1) ? `needs ${ALPHA1_MIN_BEATS} beats` : '1/f ideal near 1.00'} provenance={measuredProv} accentColor={isDarkMode ? '#34d399' : '#059669'} isDarkMode={isDarkMode} />
        <MetricReadout label="DFA alpha2" value={display.regime === 'CALIBRATING' || notReady(ready?.alpha2) || !(alpha2 > 0) ? '--' : alpha2.toFixed(2)} unit="slope" sublabel={notReady(ready?.alpha2) ? `needs ${ALPHA2_MIN_BEATS} beats` : `Asym ${syntropy.timeAsymmetryBias.toFixed(1)}%`} provenance={measuredProv} isDarkMode={isDarkMode} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <MetricReadout
          label="IAAFT Time Asymmetry"
          value={!syntropy.surrogateCount || display.regime === 'CALIBRATING' ? '--' : `${(syntropy.asymZScore ?? 0) >= 0 ? '+' : ''}${(syntropy.asymZScore ?? 0).toFixed(2)} sigma`}
          sublabel={!syntropy.surrogateCount || display.regime === 'CALIBRATING' ? `needs ${SURROGATE_MIN_BEATS} beats (99x IAAFT null)` : `p = ${(syntropy.asymPValue ?? 1).toFixed(2)} · ${syntropy.asymSignificant ? 'nonlinear asymmetry confirmed' : 'within linear IAAFT null'}`}
          provenance="MODEL"
          accentColor={syntropy.asymSignificant ? (isDarkMode ? '#34d399' : '#059669') : isDarkMode ? '#94a3b8' : '#64748b'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Breath-Heart Causality"
          value={
            display.regime === 'CALIBRATING'
              ? '--'
              : syntropy.breathHeartDirection === 'BREATH_TO_HEART'
                ? 'BREATH TO HEART'
                : syntropy.breathHeartDirection === 'HEART_TO_BREATH'
                  ? 'HEART TO BREATH'
                  : syntropy.breathHeartDirection === 'BALANCED'
                    ? 'BALANCED'
                    : 'Calibrating'
          }
          sublabel={breathDirLive && display.regime !== 'CALIBRATING' ? `Phase-slope ${syntropy.breathHeartStrength ?? 0}%` : 'awaiting live causality'}
          provenance={breathDirProv}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Shuffled MI Null Test"
          value={!syntropy.surrogateCount || display.regime === 'CALIBRATING' ? '--' : `${(syntropy.miZScore ?? 0) >= 0 ? '+' : ''}${(syntropy.miZScore ?? 0).toFixed(1)} sigma`}
          sublabel={!syntropy.surrogateCount || display.regime === 'CALIBRATING' ? `needs ${SURROGATE_MIN_BEATS} beats` : (syntropy.miZScore ?? 0) >= 2 ? 'linear lag-1 RSA memory above noise' : 'weak linear memory'}
          provenance="MODEL"
          isDarkMode={isDarkMode}
        />
      </div>

      {takensInfoFlow?.ready && display.regime !== 'CALIBRATING' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout label="Markov Net Info Flow" value={`${takensInfoFlow.netInfoFlow >= 0 ? '+' : ''}${takensInfoFlow.netInfoFlow.toFixed(2)}`} unit="bits" sublabel={takensInfoFlow.netInfoFlow > 0.05 ? 'perturbation dominant' : takensInfoFlow.netInfoFlow < -0.05 ? 'relaxation dominant' : 'in balance (within 0.05)'} provenance="MODEL" isDarkMode={isDarkMode} />
          <MetricReadout label="Creation Flow" value={`+${takensInfoFlow.creationFlow.toFixed(2)}`} unit="bits" sublabel="active divergence" provenance="MODEL" isDarkMode={isDarkMode} />
          <MetricReadout label="Dissipation Flow" value={`-${takensInfoFlow.dissipationFlow.toFixed(2)}`} unit="bits" sublabel="return-to-attractor" provenance="MODEL" isDarkMode={isDarkMode} />
          <MetricReadout label="Alpha Spread" value={takensInfoFlow.deltaAlpha.toFixed(2)} sublabel={`mean alpha ${takensInfoFlow.meanAlpha.toFixed(2)} · ${takensInfoFlow.occupiedCells} cells`} provenance="MODEL" isDarkMode={isDarkMode} />
        </div>
      )}

      <div className="flex flex-col gap-2 pt-1 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={`text-[11px] font-mono ${mutedText}`}>Horizon Snapshots ({snapshots.length} entries)</div>
          <div className="flex flex-wrap items-center gap-2">
            <label className={`flex items-center gap-1.5 text-[11px] font-mono cursor-pointer select-none ${mutedText}`}>
              <input type="checkbox" checked={settledCapture} onChange={e => onToggleSettledCapture(e.target.checked)} className="accent-cyan-500" />
              15 s average
            </label>
            <button type="button" onClick={onSaveSnapshot} disabled={!canCaptureSnapshot} className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-mono transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${isDarkMode ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300' : 'bg-cyan-50 border-cyan-400 text-cyan-800'}`}>
              <BookmarkPlus size={12} />
              <span>{isSimulating ? 'Pin Session Note' : 'Record Snapshot'}</span>
            </button>
          </div>
        </div>
        {persistenceHint && <div className={`text-[10px] font-mono ${mutedText}`}>{persistenceHint}</div>}
        <input
          type="text"
          value={noteDraft}
          onChange={e => onChangeNoteDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && canCaptureSnapshot) onSaveSnapshot();
          }}
          maxLength={120}
          placeholder="Optional note for the next snapshot (e.g. after breathwork)"
          className={`w-full px-2.5 py-1.5 rounded-lg border text-[11px] font-mono focus:outline-none ${isDarkMode ? 'bg-slate-900/60 border-slate-800 text-slate-200 placeholder:text-slate-600' : 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400'}`}
        />
      </div>

      {snapshots.length > 0 && (
        <div className="flex flex-col gap-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={onToggleLedger} className={`flex items-center gap-1 text-[11px] font-mono ${isDarkMode ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-950'}`} aria-expanded={ledgerOpen}>
              {ledgerOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              {ledgerOpen ? 'Hide all snapshots' : `Show all ${snapshots.length} snapshots`}
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={onExportCsv} className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-mono ${btnNeutral}`}><Download size={12} /><span>CSV</span></button>
              <button type="button" onClick={onExportJson} className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-mono ${btnNeutral}`}><FileJson size={12} /><span>JSON</span></button>
              <button type="button" onClick={onClearSnapshots} className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono ${confirmClear ? (isDarkMode ? 'bg-rose-500/15 border-rose-400/40 text-rose-300' : 'bg-rose-50 border-rose-400 text-rose-700') : btnNeutral}`}>
                <Trash2 size={12} />
                {confirmClear && <span>Confirm clear all</span>}
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            {(ledgerOpen ? snapshots : snapshots.slice(0, 3)).map(s => (
              <div key={s.id} className={`px-3 py-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${subtleBg} ${cardBorder}`}>
                <div className="min-w-[min(210px,100%)] flex-1">
                  <div className={`font-semibold tabular-nums ${primaryText}`}>
                    Syntropy {s.syntropyIndex}% · a1 {s.alpha1} / a2 {s.alpha2} · SampEn {s.sampEn}
                  </div>
                  <div className={`text-[10px] ${mutedText}`}>
                    {new Date(s.timestamp).toLocaleString()} · {regimeLabels[s.regime] ?? s.regime.replace(/_/g, ' ')}
                    {s.windowSec ? ` · ${s.windowSec}s avg` : ''}
                    {s.note ? ` · ${s.note}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`tabular-nums font-semibold ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>{fmtNet(s.netNegentropy)}</span>
                  <button type="button" onClick={() => onDeleteSnapshot(s.id)} className={`p-1 rounded ${isDarkMode ? 'text-slate-500 hover:text-rose-400' : 'text-slate-400 hover:text-rose-600'}`} aria-label="Delete this snapshot">
                    <X size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <DualLensPanel
        laymanTitle="Healthy Complexity vs. Stressful Rigidity or Chaos"
        laymanBody="A healthy heart is neither a stiff metronome nor frantic static — it sits in a lively, organized sweet spot."
        classicalTitle="Empirical Nonlinear HRV & Temporal Irreversibility"
        classicalBody="Quantifies physiological complexity across lag-1 Gaussian mutual information, DFA alpha1/alpha2, Sample Entropy, and Porta/Guzik time-irreversibility tested against 99 IAAFT surrogates."
        classicalFormula="I(X_t; X_{t+1}) = -0.5 ln(1 - r1^2) | 1/f Optimal Criticality: alpha1 ~ 1.00 | Time Symmetry Center: 50%"
        frontierTitle="Fantappie & Szent-Gyorgyi Dual-Wave Syntropy Model"
        frontierBody="Maps living negentropic organization as an exploratory balance between coherent fractal order and entropic dispersion."
        frontierCitation="Fantappie L (1941) · Di Corpo U & Vannini A · Oschman & Oschman (2015), J Vortex Sci Technol 2:121"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
