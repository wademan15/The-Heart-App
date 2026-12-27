import React from 'react';
import { Activity, Box, Camera, RotateCw, Snowflake, Spline, Square, Wind } from 'lucide-react';
import { ThreeSceneHandles, ThreeStage } from '../../shared/ThreeStage';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import { MIN_ANALYSIS_BEATS, TakensState, TakensWindow, TauSetting, SurrogateResult } from '../../../services/takensAnalytics';
import type {
  LorenzColorMode,
  LorenzCurveTab,
  LorenzGhostBaseline,
  LorenzPointCloud,
  LorenzVerdict,
  LorenzViewMode
} from '../../../services/lorenzDsp';
import type { TakensInfoFlowMetrics } from '../../../types';

const VERDICT_TOOLTIP =
  'One-sided rank test comparing nonlinear prediction error against 19 IAAFT linear surrogates (p = 1/20 = 0.05 when rank #1). Confirmed only after two consecutive passes.';

export interface LorenzEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isConnected?: boolean;
  quality: {
    sqiGated: boolean;
    effectiveArtifactRate: number;
    isStale: boolean;
    hasSignal: boolean;
    beatsRemaining: number;
    beatsAvailable: number;
    warmupPct: number;
    canFreezeBaseline: boolean;
  };
  summary: {
    ready: boolean;
    beatsAvailable: number;
    beatsUsed: number;
    tau: number;
    tauMethod: string;
    d2: number | null;
    d2R2: number;
    npe: number;
    predictability: number;
    lle: number | null;
    state: TakensState;
  };
  statusNotice: { text: string; tone: 'cyan' | 'amber' } | null;
  linkedPacerRunning: boolean;
  linkedPhaseLabel: string | null;
  linkedRateBpm: number | null;
  stageWrapRef: React.RefObject<HTMLDivElement | null>;
  view: LorenzViewMode;
  onChangeView: (v: LorenzViewMode) => void;
  windowBeats: TakensWindow;
  onChangeWindowBeats: (w: TakensWindow) => void;
  tauSetting: TauSetting;
  onChangeTauSetting: (t: TauSetting) => void;
  colorMode: LorenzColorMode;
  onChangeColorMode: (c: LorenzColorMode) => void;
  showRibbon: boolean;
  onToggleRibbon: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  showCurves: boolean;
  onToggleCurves: () => void;
  autoOrbit: boolean;
  onToggleAutoOrbit: () => void;
  ghost: LorenzGhostBaseline | null;
  onFreeze: () => void;
  onSnapshot: () => void;
  onToggleLinkedPacer: () => void;
  curveTab: LorenzCurveTab;
  onChangeCurveTab: (t: LorenzCurveTab) => void;
  onInit3D: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
  onDraw2D: (frame: CanvasDrawContext) => void;
  onDrawCurves: (frame: CanvasDrawContext) => void;
  on2DPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  on2DPointerLeave: () => void;
  specLabel: string;
  pal: Record<string, string>;
  pointCloud: LorenzPointCloud;
  empiricalProv: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  modelProv: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  exploratoryProv: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  d2Text: string;
  tauDisplayVal: string | number;
  tauUnit?: string;
  tauMethodLabel: string;
  verdict: LorenzVerdict;
  verdictValue: string;
  verdictSub: string;
  verdictAccent: string;
  surrogate: SurrogateResult | null;
  accent: string;
  localInfoFlow: TakensInfoFlowMetrics;
}

export const LorenzEmpiricalBento: React.FC<LorenzEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isConnected,
  quality,
  summary,
  statusNotice,
  linkedPacerRunning,
  linkedPhaseLabel,
  linkedRateBpm,
  stageWrapRef,
  view,
  onChangeView,
  windowBeats,
  onChangeWindowBeats,
  tauSetting,
  onChangeTauSetting,
  colorMode,
  onChangeColorMode,
  showRibbon,
  onToggleRibbon,
  showGrid,
  onToggleGrid,
  showCurves,
  onToggleCurves,
  autoOrbit,
  onToggleAutoOrbit,
  ghost,
  onFreeze,
  onSnapshot,
  onToggleLinkedPacer,
  curveTab,
  onChangeCurveTab,
  onInit3D,
  onDraw2D,
  onDrawCurves,
  on2DPointerMove,
  on2DPointerLeave,
  specLabel,
  pal,
  pointCloud,
  empiricalProv,
  modelProv,
  exploratoryProv,
  d2Text,
  tauDisplayVal,
  tauUnit,
  tauMethodLabel,
  verdictValue,
  verdictSub,
  verdictAccent,
  surrogate,
  accent,
  localInfoFlow
}) => {
  const legendMuted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const swatch = (hex: string) => (
    <span
      className="inline-block w-2 h-2 rounded-full align-middle mr-1 shrink-0"
      style={{ backgroundColor: hex }}
      aria-hidden="true"
    />
  );

  const infoAccentViolet = isDarkMode ? '#a78bfa' : '#7c3aed';
  const infoAccentCyan = isDarkMode ? '#22d3ee' : '#0891b2';
  const infoAccentRose = isDarkMode ? '#fb7185' : '#e11d48';
  const infoAccentTeal = isDarkMode ? '#2dd4bf' : '#0d9488';

  return (
    <div className="flex flex-col gap-3 min-w-0">
      {quality.sqiGated && isConnected && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="font-medium leading-snug break-words">
            Signal quality gate active (&gt;20% beat artifacts or epoch rejected) — state transitions, IAAFT surrogate checks, and hardware baseline saves are paused until clean NN returns.
          </span>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {quality.effectiveArtifactRate > 0 ? `${Math.round(quality.effectiveArtifactRate * 100)}% artifacts` : 'Epoch gated'}
          </span>
        </div>
      )}

      {quality.isStale && !quality.sqiGated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
            isDarkMode
              ? 'border-slate-700 bg-slate-900/75 text-slate-300'
              : 'border-slate-300 bg-slate-100 text-slate-700'
          }`}
        >
          <span className="leading-snug break-words">
            Heartbeat feed stalled (&gt;8 s without new RR interval) — state transitions and baseline saves paused.
          </span>
          <span className="font-mono text-[10px] shrink-0">Stale stream</span>
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className={`rounded-lg border px-3 py-1.5 text-[11px] leading-snug break-words ${
            statusNotice.tone === 'amber'
              ? isDarkMode
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
              : isDarkMode
                ? 'border-cyan-500/35 bg-cyan-950/25 text-cyan-200'
                : 'border-cyan-400 bg-cyan-50 text-cyan-900'
          }`}
        >
          {statusNotice.text}
        </div>
      )}

      {quality.hasSignal && !summary.ready && !quality.sqiGated && (
        <div
          className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${
            isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={`font-medium ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              Calibrating Takens embedding — {quality.beatsRemaining} beats remaining for D2, auto-tau, lambda1 &amp; IAAFT test
            </span>
            <span className={`font-mono tabular-nums text-[10px] shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              {Math.min(quality.beatsAvailable, MIN_ANALYSIS_BEATS)} / {MIN_ANALYSIS_BEATS} beats
            </span>
          </div>
          <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="h-full bg-cyan-500 transition-all duration-500" style={{ width: `${Math.max(4, quality.warmupPct)}%` }} />
          </div>
        </div>
      )}

      {linkedPacerRunning && (
        <div
          className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-emerald-500/35 bg-emerald-950/20 text-emerald-200'
              : 'border-emerald-400/70 bg-emerald-50 text-emerald-900'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
            <Wind size={12} className="shrink-0" />
            <span className="font-semibold">Linked Breath Pacer</span>
            {linkedPhaseLabel && <span className="font-mono">{linkedPhaseLabel}</span>}
            {linkedRateBpm !== null && <span className="font-mono tabular-nums">{linkedRateBpm.toFixed(1)} /min</span>}
          </div>
          <span className="text-[10px] opacity-80">Driving respiratory entrainment toward a 1D limit cycle</span>
        </div>
      )}

      <div ref={stageWrapRef} className="min-w-0">
        {view === '3d' ? (
          <ThreeStage
            onInit={onInit3D}
            cameraPosition={[3.4, 2.5, 3.8]}
            cameraTarget={[0, 0, 0]}
            autoRotate={false}
            autoRotateSpeed={0.25}
            isMinimized={isHidden}
            isPowered={isPowered}
            heightClass="h-80"
            specLabel={specLabel}
          />
        ) : (
          <div className={`rounded-xl overflow-hidden border ${isDarkMode ? 'border-slate-800/80 bg-[#07090e]' : 'border-slate-200 bg-slate-50'}`}>
            <div
              className={`px-3 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${
                isDarkMode ? 'border-slate-800/80 bg-[#0b0e17] text-slate-300' : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <span>{view === 'xz' ? '2D Delay Slice · RRn vs RRn+2tau' : '2D Delay Slice · RRn vs RRn+tau'}</span>
              <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>{specLabel} · Hover vector to inspect</span>
            </div>
            <div
              className="relative w-full h-72 cursor-crosshair"
              onPointerMove={on2DPointerMove}
              onPointerLeave={on2DPointerLeave}
            >
              <CanvasStage
                onDraw={onDraw2D}
                mode="continuous"
                maxFps={60}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel="Two-dimensional slice of the Takens delay embedding"
              />
            </div>
          </div>
        )}
      </div>

      <ModuleActionStrip
        left={
          <>
            <ActionSegmentedControl<LorenzViewMode>
              options={[
                { value: '3d', label: '3D' },
                { value: 'xy', label: 'RRn x RRn+tau' },
                { value: 'xz', label: 'RRn x RRn+2tau' }
              ]}
              value={view}
              onChange={onChangeView}
              isDarkMode={isDarkMode}
              ariaLabel="Phase-space projection"
            />
            <ActionSegmentedControl<TakensWindow>
              options={[
                { value: 64, label: '64' },
                { value: 128, label: '128' },
                { value: 256, label: '256 beats' }
              ]}
              value={windowBeats}
              onChange={onChangeWindowBeats}
              isDarkMode={isDarkMode}
              ariaLabel="Window length in beats"
            />
            <ActionSegmentedControl<TauSetting>
              options={[
                { value: 'auto', label: 'tau auto' },
                { value: 1, label: '1' },
                { value: 2, label: '2' },
                { value: 3, label: '3' }
              ]}
              value={tauSetting}
              onChange={onChangeTauSetting}
              isDarkMode={isDarkMode}
              ariaLabel="Embedding delay in beats"
            />
            <ActionSegmentedControl<LorenzColorMode>
              options={[
                { value: 'infoFlow', label: 'Markov Flow' },
                { value: 'scalingAlpha', label: 'Scaling Alpha' },
                { value: 'age', label: 'Age' },
                { value: 'accel', label: 'Accel' }
              ]}
              value={colorMode}
              onChange={onChangeColorMode}
              isDarkMode={isDarkMode}
              ariaLabel="Point colouring"
            />
          </>
        }
        right={
          <>
            <ActionToggleButton
              active={linkedPacerRunning}
              onClick={onToggleLinkedPacer}
              icon={linkedPacerRunning ? <Square size={10} fill="currentColor" /> : <Wind size={12} />}
              label={linkedPacerRunning ? 'Stop Pacer' : '6/m Pacer'}
              accent="emerald"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton active={showRibbon} onClick={onToggleRibbon} icon={<Spline size={12} />} label="Path" isDarkMode={isDarkMode} />
            <ActionToggleButton active={showGrid} onClick={onToggleGrid} icon={<Box size={12} />} label="Frame" isDarkMode={isDarkMode} />
            <ActionToggleButton active={showCurves} onClick={onToggleCurves} icon={<Activity size={12} />} label="Diagnostics" accent="cyan" isDarkMode={isDarkMode} />
            {view === '3d' && (
              <ActionToggleButton active={autoOrbit} onClick={onToggleAutoOrbit} icon={<RotateCw size={12} />} label="Slow orbit" accent="amber" isDarkMode={isDarkMode} />
            )}
            <ActionToggleButton
              active={Boolean(ghost)}
              onClick={onFreeze}
              icon={<Snowflake size={12} />}
              label={ghost ? 'Clear baseline' : 'Freeze baseline'}
              accent="violet"
              disabled={!ghost && !quality.canFreezeBaseline}
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton onClick={onSnapshot} icon={<Camera size={12} />} label="PNG" isDarkMode={isDarkMode} />
          </>
        }
      />

      <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] ${legendMuted}`}>
        {colorMode === 'infoFlow' ? (
          <>
            <span>{swatch(pal.creationHi)}creation (+perturbation)</span>
            <span>{swatch(pal.dissipHi)}dissipation (-relaxation)</span>
            <span>{swatch(pal.neutralHi)}neutral</span>
          </>
        ) : colorMode === 'scalingAlpha' ? (
          <>
            <span>{swatch(pal.alphaCore)}sinus core (high alpha)</span>
            <span>{swatch(pal.alphaEdge)}edge manifold</span>
            <span>{swatch(pal.alphaEctopicLo)}ectopic / sparse cluster (&lt;0.85)</span>
          </>
        ) : colorMode === 'age' ? (
          <>
            <span>{swatch(pal.old)}older</span>
            <span>{swatch(pal.mid)}recent</span>
            <span>{swatch(pal.fresh)}newest</span>
          </>
        ) : (
          <>
            <span>{swatch(pal.accel)}heart speeding up</span>
            <span>{swatch(pal.decel)}heart slowing down</span>
            <span>{swatch(pal.steady)}steady</span>
          </>
        )}
        {ghost && (
          <span>
            {swatch(pal.ghost)}
            {ghost.persisted ? 'saved baseline' : 'session baseline'}
            {ghost.d2 !== null ? ` (D2 ${ghost.d2.toFixed(2)})` : ''}
          </span>
        )}
        {pointCloud.outlierCount > 0 && (
          <span>
            {swatch(pal.outlier)}
            {pointCloud.outlierCount} far-out points compressed
          </span>
        )}
      </div>

      {showCurves && (
        <div className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 ${isDarkMode ? 'border-slate-800/80 bg-[#070a10]' : 'border-slate-200 bg-slate-50/90'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <span className={`text-[11px] font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              Takens Embedding Diagnostic Curves
            </span>
            <ActionSegmentedControl<LorenzCurveTab>
              options={[
                { value: 'gp', label: 'G-P Scaling D2' },
                { value: 'ami', label: 'AMI Delay tau' },
                { value: 'lle', label: 'Divergence lambda1' }
              ]}
              value={curveTab}
              onChange={onChangeCurveTab}
              isDarkMode={isDarkMode}
              ariaLabel="Diagnostic curve selector"
            />
          </div>
          <div className="h-28 w-full rounded-lg overflow-hidden">
            <CanvasStage onDraw={onDrawCurves} mode="continuous" maxFps={60} isMinimized={isHidden} isPowered={isPowered} ariaLabel="Live phase-space diagnostic curve" />
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 min-w-0">
        <MetricReadout
          label="Correlation dim D2"
          value={d2Text}
          provenance={empiricalProv}
          sublabel={summary.ready ? `G-P fit R2 ${summary.d2R2.toFixed(2)} · N = ${summary.beatsUsed}` : `Grassberger-Procaccia · min ${MIN_ANALYSIS_BEATS} beats`}
          accentColor={accent}
          isDarkMode={isDarkMode}
        />
        <MetricReadout label="Delay tau" value={tauDisplayVal} unit={tauUnit} provenance={tauSetting === 'auto' ? empiricalProv : modelProv} sublabel={tauMethodLabel} isDarkMode={isDarkMode} />
        <MetricReadout
          label="Prediction error"
          value={summary.ready ? summary.npe.toFixed(2) : '--'}
          unit={summary.ready ? '/ SD' : undefined}
          provenance={modelProv}
          sublabel="k-NN · 1 beat ahead"
          isDarkMode={isDarkMode}
        />
        <MetricReadout label="Surrogate test" value={verdictValue} provenance={modelProv} sublabel={verdictSub} tooltip={VERDICT_TOOLTIP} accentColor={verdictAccent} isDarkMode={isDarkMode} />
        <MetricReadout
          label="Divergence lambda1"
          value={summary.ready && summary.lle !== null ? summary.lle.toFixed(2) : '--'}
          unit={summary.ready && summary.lle !== null ? '/ beat' : undefined}
          provenance={exploratoryProv}
          sublabel="Rosenstein · noise also reads > 0"
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Surrogate D2"
          value={summary.ready && surrogate && surrogate.surrogateD2Mean > 0 ? surrogate.surrogateD2Mean.toFixed(2) : '--'}
          provenance={modelProv}
          sublabel={summary.ready && surrogate && surrogate.surrogateD2Mean > 0 ? `+/- ${surrogate.surrogateD2Sd.toFixed(2)} · real ${surrogate.realD2.toFixed(2)}` : 'mean of look-alike series'}
          isDarkMode={isDarkMode}
        />
      </div>

      {localInfoFlow.ready && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 min-w-0">
          <MetricReadout label="Scaling Index alpha" value={localInfoFlow.meanAlpha.toFixed(2)} provenance={modelProv} sublabel={`spread ${localInfoFlow.deltaAlpha.toFixed(2)} · ${localInfoFlow.ectopicClusterCount} sparse`} accentColor={infoAccentViolet} isDarkMode={isDarkMode} />
          <MetricReadout label="Net Info Flow" value={`${localInfoFlow.netInfoFlow >= 0 ? '+' : ''}${localInfoFlow.netInfoFlow.toFixed(2)}`} unit="bits" provenance={exploratoryProv} sublabel={localInfoFlow.netInfoFlow > 0.05 ? 'net perturbation' : localInfoFlow.netInfoFlow < -0.05 ? 'net attractor relaxation' : 'in balance (within 0.05)'} accentColor={localInfoFlow.netInfoFlow > 0.05 ? infoAccentRose : infoAccentTeal} isDarkMode={isDarkMode} />
          <MetricReadout label="Creation / Dissipation" value={`+${localInfoFlow.creationFlow.toFixed(1)} / -${localInfoFlow.dissipationFlow.toFixed(1)}`} unit="bits" provenance={exploratoryProv} sublabel="3D Markov transitions" accentColor={infoAccentCyan} isDarkMode={isDarkMode} />
          <MetricReadout label="40 ms State Cells" value={localInfoFlow.occupiedCells} provenance={empiricalProv} sublabel={`${localInfoFlow.cellSizeMs} ms coarse-grained cube`} isDarkMode={isDarkMode} />
        </div>
      )}

      <DualLensPanel
        classicalTitle="3D Takens Embedding, Schmidt-Morfill Scaling Index & Markov Net Info Flow"
        classicalBody="Delay vectors reconstruct cardiac phase space from Kamath-sanitized NN intervals. Pointwise Scaling Index estimates local crowd density around every vector, separating healthy sinus cores from isolated ectopic clusters. Coarse-graining the 3D space into 40 ms cells computes Markov transition irreversibility in bits."
        classicalFormula="X(n) = [RR_n, RR_{n+tau}, RR_{n+2tau}] · alpha_i = d ln N_i(r)/d ln r · 40 ms Markov irreversibility"
        frontierTitle="Attractor Geometry & Thermodynamic Information Flow"
        frontierBody="Slow paced breathing near 6 breaths/min collapses the diffuse resting cloud toward a low-dimensional limit cycle, while positive creation versus negative dissipation on the 3D manifold shows where perturbations inject entropy and where vagal feedback dissipates it."
        frontierCitation="Takens (1981) · Schmidt & Morfill (1995) · Grassberger & Procaccia (1983) · Schreiber & Schmitz (1996)"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
