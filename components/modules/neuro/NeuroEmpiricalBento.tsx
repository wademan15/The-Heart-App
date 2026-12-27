import React from 'react';
import { Bookmark, Play, ShieldAlert, Square, Wind, X } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionRangeControl,
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import { useChartColors } from '../../../hooks/useChartColors';
import {
  NEURO_CALIBRATION_MIN,
  type DrillPrompt,
  type LoadTestResult,
  type NeuroProvenance,
  type NeuroQualityState,
  type TaskMode,
  type TestPhase
} from '../../../services/neuroDsp';

interface NeuroEmpiricalBentoProps {
  cap: number;
  reserveGate: number;
  baselineAnchor: number | null;
  calibrating: boolean;
  isOffline: boolean;
  isSimulating: boolean;
  isConnected?: boolean;
  isRealHardware: boolean;
  quality: NeuroQualityState;
  validCount: number;
  accentColor: string;
  loadLabel: string;
  stateWord: string;
  trendLabel: string;
  trendPerMin: number;
  deltaCap: number | null;
  motionFactor: number;
  slowRsaActive: boolean;
  postureFactor: number;
  effectiveRespBpm: number;
  liveRmssd: number | null;
  liveRsaShare: number | null;
  zScore: number;
  baselineTag: string;
  personalRfBpm: number;
  linkedPacerRunning: boolean;
  canDrivePacer: boolean;
  taskMode: TaskMode;
  testPhase: TestPhase;
  phaseLabel: string;
  phaseElapsed: number;
  phaseDur: number;
  phaseRemaining: number;
  drillPrompt: DrillPrompt;
  drillStats: { correct: number; total: number; streak: number; rtSumMs: number; lastOk: boolean | null };
  lastTest: (LoadTestResult & { persisted?: boolean }) | null;
  displayTests: (LoadTestResult & { persisted?: boolean })[];
  testNotice: string | null;
  audioNotice: string | null;
  compositeProvenance: NeuroProvenance;
  directProvenance: NeuroProvenance;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onUpdateGate: (g: number) => void;
  onSelectTaskMode: (m: TaskMode) => void;
  onTogglePacer: () => void;
  onToggleAnchor: () => void;
  onStartTest: () => void;
  onCancelTest: () => void;
  onAnswerDrill: (id: string) => void;
  onDismissAudioNotice: () => void;
  onDismissTestNotice: () => void;
  onDraw: (frame: CanvasDrawContext) => void;
  onCanvasPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onCanvasPointerLeave: () => void;
}

export const NeuroEmpiricalBento: React.FC<NeuroEmpiricalBentoProps> = ({
  cap,
  reserveGate,
  baselineAnchor,
  calibrating,
  isOffline,
  isSimulating,
  isRealHardware,
  quality,
  validCount,
  accentColor,
  loadLabel,
  stateWord,
  trendLabel,
  trendPerMin,
  deltaCap,
  motionFactor,
  slowRsaActive,
  postureFactor,
  effectiveRespBpm,
  liveRmssd,
  liveRsaShare,
  zScore,
  baselineTag,
  personalRfBpm,
  linkedPacerRunning,
  canDrivePacer,
  taskMode,
  testPhase,
  phaseLabel,
  phaseElapsed,
  phaseDur,
  phaseRemaining,
  drillPrompt,
  drillStats,
  lastTest,
  displayTests,
  testNotice,
  audioNotice,
  compositeProvenance,
  directProvenance,
  isDarkMode,
  isHidden,
  isPowered,
  onUpdateGate,
  onSelectTaskMode,
  onTogglePacer,
  onToggleAnchor,
  onStartTest,
  onCancelTest,
  onAnswerDrill,
  onDismissAudioNotice,
  onDismissTestNotice,
  onDraw,
  onCanvasPointerMove,
  onCanvasPointerLeave
}) => {
  const chart = useChartColors();
  const panelBg = isDarkMode ? 'heart-bento-card border-slate-800/80' : 'bg-slate-50 border-slate-200';
  const canvasWellBorder = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';
  const dimText = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const strongText = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const isConnectedHw = isRealHardware;

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {/* SQI Protection Banner */}
      {quality.sqiGated && isConnectedHw && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-medium leading-snug break-words min-w-0">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            Signal quality gate active (&gt;20% beat artifacts or epoch rejected) - personal baseline updates and Load Test recording paused until clean NN returns.
          </span>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {quality.effectiveArtifactRate > 0
              ? `${Math.round(quality.effectiveArtifactRate * 100)}% artifacts`
              : 'Epoch gated'}
          </span>
        </div>
      )}

      {/* Demo Mode Isolation Notice */}
      {isSimulating && (
        <div
          className={`rounded-xl border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] min-w-0 ${
            isDarkMode
              ? 'border-cyan-500/30 bg-cyan-950/20 text-cyan-200'
              : 'border-cyan-300 bg-cyan-50/80 text-cyan-900'
          }`}
        >
          <span className="leading-snug break-words">
            Simulator active - live values are modeled and isolated from your saved real-hardware baseline and test history.
          </span>
          <span className="shrink-0 uppercase tracking-wider opacity-85">Unsaved session</span>
        </div>
      )}

      {/* Audio Mute Feedback Notice */}
      {audioNotice && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="leading-snug break-words">{audioNotice}</span>
          <button type="button" onClick={onDismissAudioNotice} className="text-[10px] underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Action Strip */}
      <ModuleActionStrip
        left={
          <ActionRangeControl
            label="Gate"
            value={reserveGate}
            min={40}
            max={80}
            step={5}
            valueLabel={`${reserveGate}`}
            onChange={onUpdateGate}
            accent="cyan"
            isDarkMode={isDarkMode}
          />
        }
        right={
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {testPhase === 'idle' && (
              <ActionSegmentedControl<TaskMode>
                options={[
                  { value: 'STROOP', label: 'Stroop' },
                  { value: 'MATH', label: 'Math' }
                ]}
                value={taskMode}
                onChange={onSelectTaskMode}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel="Select cognitive stressor drill"
              />
            )}
            {canDrivePacer && (
              <ActionToggleButton
                active={linkedPacerRunning}
                onClick={onTogglePacer}
                icon={<Wind className="w-3.5 h-3.5" />}
                label={linkedPacerRunning ? 'Stop Pacer' : `Pacer ${personalRfBpm.toFixed(1)}/m`}
                title="Link to the single unified Breath Pacer for vagal reserve recharge"
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            )}
            <ActionToggleButton
              active={baselineAnchor !== null}
              disabled={(calibrating || quality.sqiGated) && baselineAnchor === null}
              onClick={onToggleAnchor}
              icon={baselineAnchor !== null ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
              label={baselineAnchor !== null ? `Clear ${Math.round(baselineAnchor)}` : 'Anchor'}
              title={
                isRealHardware
                  ? 'Save current reserve as a persistent reference mark'
                  : 'Set an in-session reference mark (persists only with real hardware connected)'
              }
              accent="amber"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton
              active={testPhase !== 'idle'}
              disabled={(calibrating || quality.sqiGated) && testPhase === 'idle'}
              onClick={testPhase === 'idle' ? onStartTest : onCancelTest}
              icon={testPhase === 'idle' ? <Play className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
              label={testPhase === 'idle' ? 'Load Test' : 'Stop Test'}
              title="4-minute cognitive load test: 60 s rest, 90 s Stroop or Mental Math drill, 90 s recovery."
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </div>
        }
      />

      {/* Warmup Progress Strip */}
      {!isOffline && !quality.sqiGated && quality.isCalibrating && (
        <div className="flex flex-col gap-1 px-0.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={`font-medium ${strongText}`}>
              Calibrating vagal capacitance window - {quality.warmupRemainingSec} s until initial reading
            </span>
            <span className={`font-mono tabular-nums text-[10px] ${dimText}`}>
              {Math.min(validCount, NEURO_CALIBRATION_MIN)} / {NEURO_CALIBRATION_MIN} s
            </span>
          </div>
          <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div
              className="h-full bg-sky-500 transition-all duration-500"
              style={{ width: `${Math.max(4, quality.warmupPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* 60 FPS Fluid Gauge + 5-Minute Monotone Spline Trace */}
      <div
        className={`w-full h-64 sm:h-72 rounded-xl border overflow-hidden cursor-crosshair ${canvasWellBorder}`}
        onPointerMove={onCanvasPointerMove}
        onPointerLeave={onCanvasPointerLeave}
      >
        <CanvasStage
          themed
          mode="continuous"
          maxFps={60}
          onDraw={onDraw}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel="Neuro-capacitance 60 fps gauge with personal baseline band and five-minute monotone reserve trace"
        />
      </div>

      {/* Active Load Test Panel */}
      {testPhase !== 'idle' && (
        <div className={`rounded-xl border px-3.5 py-3 flex flex-col gap-2.5 min-w-0 ${panelBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px]">
            <span className={strongText}>Load test · {phaseLabel}</span>
            <span className={`font-mono tabular-nums ${dimText}`}>
              {Math.floor(phaseRemaining / 60)}:{String(phaseRemaining % 60).padStart(2, '0')}
            </span>
          </div>
          <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div
              className="h-full rounded-full bg-cyan-400/80 transition-[width] duration-1000 ease-linear"
              style={{ width: `${(phaseElapsed / phaseDur) * 100}%` }}
            />
          </div>

          {testPhase === 'task' && (
            <div
              className={`mt-1 pt-2.5 border-t flex flex-col items-center gap-3 ${
                isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
              }`}
            >
              <div className="w-full flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10px] text-slate-400">
                <span>
                  {taskMode === 'STROOP' ? 'Tap the INK COLOR (ignore the word)' : 'Select the exact answer'}
                </span>
                <span className="font-mono tabular-nums">
                  {drillStats.total > 0
                    ? `${Math.round((drillStats.correct / drillStats.total) * 100)}% · ${Math.round(
                        drillStats.rtSumMs / drillStats.total
                      )} ms · ${drillStats.total} trials`
                    : 'Ready'}
                </span>
              </div>
              <div
                className="text-2xl sm:text-3xl font-bold tracking-wider select-none py-1 tabular-nums"
                style={{ color: drillPrompt.inkHex ?? chart.ink }}
              >
                {drillPrompt.text}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
                {drillPrompt.options.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onAnswerDrill(opt.id)}
                    className={`py-2 px-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      isDarkMode
                        ? 'bg-slate-900 border-slate-700 text-slate-100 hover:bg-slate-800 hover:border-slate-500'
                        : 'bg-white border-slate-300 text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {testPhase === 'recovery' && canDrivePacer && !linkedPacerRunning && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
              <span className={dimText}>
                Use slow extended exhales ({personalRfBpm.toFixed(1)}/min) to accelerate rebound.
              </span>
              <button
                type="button"
                onClick={onTogglePacer}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  isDarkMode
                    ? 'border-teal-500/50 bg-teal-500/15 text-teal-300 hover:bg-teal-500/25'
                    : 'border-teal-500 bg-teal-50 text-teal-800 hover:bg-teal-100'
                }`}
              >
                <Wind className="w-3.5 h-3.5" />
                Start Unified Breath Pacer ({personalRfBpm.toFixed(1)}/m)
              </button>
            </div>
          )}
        </div>
      )}

      {/* Load Test Completion Notice */}
      {testNotice && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode ? 'border-slate-700 bg-slate-900/70 text-slate-300' : 'border-slate-300 bg-slate-100 text-slate-700'
          }`}
        >
          <span className="leading-snug break-words">{testNotice}</span>
          <button type="button" onClick={onDismissTestNotice} className="text-[10px] underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* 6 Balanced Provenance-Tagged Telemetry Cards */}
      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 gap-2.5">
        <MetricReadout
          label="Capacitance Index"
          value={isOffline ? '--' : calibrating ? `${quality.warmupPct}%` : Math.round(cap)}
          unit={isOffline || calibrating ? '' : '/100'}
          sublabel={
            deltaCap !== null
              ? `Delta ${deltaCap >= 0 ? '+' : ''}${deltaCap} vs anchor`
              : isSimulating
                ? `${loadLabel} · demo`
                : loadLabel
          }
          tooltip="45% ln(RMSSD), 25% personal z-score, 20% RSA share (uses coherence during <8.5 br/min slow breathing), 10% coherence, adjusted for movement and upright orthostatic load."
          provenance={compositeProvenance}
          accentColor={accentColor}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Cognitive State"
          value={stateWord}
          sublabel={`Gate ${reserveGate}${motionFactor < 0.95 ? ` · motion -${Math.round((1 - motionFactor) * 100)}%` : ''}`}
          tooltip="Reserve tier relative to your configurable gate (HIGH >= gate, MID >= 60% of gate, LOW < 60% of gate)."
          provenance={compositeProvenance}
          accentColor={accentColor}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Reserve Trend"
          value={calibrating ? '--' : trendLabel}
          sublabel={
            calibrating ? 'Least-squares 60 s slope' : `${trendPerMin >= 0 ? '+' : ''}${trendPerMin.toFixed(1)} / min`
          }
          tooltip="60-second least-squares trend of the smoothed capacitance index (recharging > +3%/min, draining < -3%/min)."
          provenance="MODEL"
          accentColor={calibrating ? undefined : accentColor}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="T1/2 Recovery"
          value={lastTest ? (lastTest.halfRecoverySec === null ? '>90' : lastTest.halfRecoverySec) : '--'}
          unit={lastTest ? 's' : ''}
          sublabel={
            lastTest
              ? `Drop ${lastTest.drop}${
                  lastTest.accuracyPct !== undefined
                    ? ` · ${lastTest.accuracyPct}% · ${lastTest.meanRtMs}ms`
                    : ` (${lastTest.restMean}->${lastTest.taskMin})`
                }${!lastTest.persisted ? ' · unsaved' : ''}`
              : 'Run a Load Test'
          }
          tooltip="Modeled half-recovery time (T1/2) in seconds after the Stroop or Mental Math drill until capacitance regains half of its drop."
          provenance="MODEL"
          accentColor={chart.heartSoft}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Vagal RMSSD"
          value={isOffline || liveRmssd === null ? '--' : liveRmssd.toFixed(0)}
          unit={isOffline || liveRmssd === null ? '' : 'ms'}
          sublabel={isOffline ? 'Waiting for beat stream' : `z ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)} · ${baselineTag}`}
          tooltip={
            isRealHardware
              ? 'Live beat-to-beat RMSSD measured from connected sensor hardware, paired with personal ln(RMSSD) z-score.'
              : 'Simulated RMSSD input driving the neuro-cardiac reserve model (isolated from saved hardware baselines).'
          }
          provenance={directProvenance}
          accentColor={chart.heart}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="RSA & Posture"
          value={isOffline || liveRsaShare === null ? '--' : Math.round(liveRsaShare)}
          unit={isOffline || liveRsaShare === null ? '' : '%'}
          sublabel={
            isOffline
              ? 'Waiting for spectral input'
              : `${slowRsaActive ? 'Slow-breath RSA' : 'HFnu share'}${
                  effectiveRespBpm > 2 ? ` · ${effectiveRespBpm.toFixed(1)}/m` : ''
                }${postureFactor > 1.005 ? ` · Upright +${Math.round((postureFactor - 1) * 100)}%` : ''}`
          }
          tooltip="Vagal respiratory share (switches to max(HFnu, coherence) below 8.5 breaths/min so resonance breathing is not penalized) plus upright orthostatic posture compensation."
          provenance={directProvenance}
          accentColor={chart.breath}
          isDarkMode={isDarkMode}
        />
      </div>

      {/* Load Test Ledger */}
      {displayTests.length > 0 && (
        <div className={`rounded-xl border px-3 py-2.5 min-w-0 ${panelBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <span className={`text-[10px] uppercase tracking-wider ${dimText}`}>
              Load test history (last {Math.min(5, displayTests.length)})
            </span>
            {!isRealHardware && (
              <span className={`text-[10px] ${dimText}`}>Real hardware ledger read-only</span>
            )}
          </div>
          <div className="flex flex-col gap-1">
            {displayTests
              .slice(-5)
              .reverse()
              .map(t => (
                <div
                  key={`${t.ts}-${t.persisted ? 'hw' : 'mem'}`}
                  className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[11px] min-w-0 ${strongText}`}
                >
                  <span className={`${dimText} break-words`}>
                    {new Date(t.ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    {t.taskMode ? ` · ${t.taskMode === 'STROOP' ? 'Stroop' : 'Math'}` : ''}
                    {!t.persisted ? ' · unsaved' : ''}
                  </span>
                  <span className="font-mono tabular-nums break-words">
                    drop {t.drop} · T1/2 {t.halfRecoverySec === null ? '>90' : t.halfRecoverySec}s
                    {t.accuracyPct !== undefined ? ` · ${t.accuracyPct}% (${t.meanRtMs}ms)` : ''}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}

      <DualLensPanel
        classicalTitle="Thayer Neurovisceral Integration Model"
        classicalBody="Prefrontal executive networks regulate sinoatrial firing through the vagus nerve. Sustained cognitive load produces vagal withdrawal (falling RMSSD and RSA share); a fast rebound after load ends reflects preserved prefrontal-autonomic flexibility. The Load Test pairs resting and recovery baselines with either a Stroop color-word interference or serial-subtraction arithmetic stressor, gated by beat-level SQI."
        classicalFormula="C = (0.45*A(ln RMSSD) + 0.25*Z(ln RMSSD|base) + 0.20*RSA_share + 0.10*Coh) * M(motion) * P(tilt), EMA tau = 10 s (SQI <= 20%)"
        frontierTitle="Bioelectric Membrane Headroom"
        frontierBody="Treat the autonomic baseline as a biological capacitor: a coherent parasympathetic field stores charge and absorbs attentional spikes without collapsing into sympathetic noise. The half-recharge time (T1/2) after the Load Test quantifies the field's recovery time constant."
        frontierCitation="Thayer et al. (2009) Ann. Behav. Med. - Neurovisceral Integration; Laborde et al. (2017) Front. Psychol. - HRV and cardiac vagal tone"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
