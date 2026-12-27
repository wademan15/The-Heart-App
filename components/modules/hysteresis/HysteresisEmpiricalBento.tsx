import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Flag,
  Ghost,
  Navigation,
  Pause,
  Play,
  ShieldAlert,
  Square,
  Trash2,
  TrendingDown,
  Wind
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import { ActionToggleButton, ModuleActionStrip } from '../../shared/ModuleTemplatePrimitives';
import { HrCorrectionToggleStrip } from '../research/ResearchTelemetryStrips';
import {
  MAX_EPISODES,
  type Baseline,
  type EpisodeMetrics,
  type HysteresisEpisode,
  type HysteresisPhase
} from '../../../services/hysteresisEngine';
import { HYSTERESIS_CALIBRATE_MS, type HysteresisQualityState } from '../../../services/hysteresisDsp';
import type { CimvaCsdMetrics, DiagnosticsMetrics } from '../../../types';
import { CalmText } from '../../shared/CalmText';
import { useCalmSnapshot } from '../../../hooks/useCalmReadout';
import { useChartColors } from '../../../hooks/useChartColors';

interface HysteresisEmpiricalBentoProps {
  quality: HysteresisQualityState;
  isConnected?: boolean;
  isSimulating: boolean;
  hardwarePersistAllowed: boolean;
  statusNotice: { text: string; tone: 'amber' | 'cyan' } | null;
  phase: HysteresisPhase;
  viewPhase: HysteresisPhase;
  frozen: boolean;
  trajLen: number;
  restPoolLen: number;
  showArrows: boolean;
  canControlPacer: boolean;
  linkedPacerRunning: boolean;
  linkedPhaseLabel: string | null;
  linkedRateBpm: number | null;
  shownMetrics: EpisodeMetrics | null;
  baseline: Baseline | null;
  metricSrcLabel: string;
  chestRespBpm?: number;
  cimvaCsd?: CimvaCsdMetrics;
  diagnostics?: DiagnosticsMetrics;
  episodes: ReadonlyArray<HysteresisEpisode & { persisted: boolean }>;
  sessionEpisodeCount: number;
  trend: ReadonlyArray<HysteresisEpisode & { persisted: boolean }>;
  ghostId: string | null;
  confirmClear: boolean;
  directProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  modelProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  exploratoryProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  elasticityStateFor: (e: number | null) => { label: string; color: string };
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onPhaseAction: () => void;
  onTogglePacer: () => void;
  onToggleArrows: () => void;
  onToggleFreeze: () => void;
  onDrawLoop: (frame: CanvasDrawContext) => void;
  onCanvasPointerMove: (e: React.MouseEvent<HTMLDivElement>) => void;
  onCanvasPointerLeave: () => void;
  onToggleGhost: (epId: string) => void;
  onDeleteEpisode: (epId: string, persisted: boolean) => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onClearEpisodes: () => void;
  formatTime: (t: number) => string;
}

const fmt = (v: number | null | undefined, d = 0) =>
  v == null || !Number.isFinite(v) ? '--' : v.toFixed(d);

export const HysteresisEmpiricalBento: React.FC<HysteresisEmpiricalBentoProps> = ({
  quality,
  isConnected,
  isSimulating,
  hardwarePersistAllowed,
  statusNotice,
  phase,
  viewPhase,
  frozen,
  trajLen,
  restPoolLen,
  showArrows,
  canControlPacer,
  linkedPacerRunning,
  linkedPhaseLabel,
  linkedRateBpm,
  shownMetrics,
  baseline,
  metricSrcLabel,
  chestRespBpm,
  cimvaCsd: liveCimvaCsd,
  diagnostics,
  episodes,
  sessionEpisodeCount,
  trend,
  ghostId,
  confirmClear,
  directProvenance,
  modelProvenance,
  exploratoryProvenance,
  elasticityStateFor,
  isDarkMode,
  isHidden,
  isPowered,
  onPhaseAction,
  onTogglePacer,
  onToggleArrows,
  onToggleFreeze,
  onDrawLoop,
  onCanvasPointerMove,
  onCanvasPointerLeave,
  onToggleGhost,
  onDeleteEpisode,
  onExportCsv,
  onExportJson,
  onClearEpisodes,
  formatTime
}) => {
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const chart = useChartColors();
  const cimvaCsd = useCalmSnapshot(liveCimvaCsd);
  const multiscaleHra = useCalmSnapshot(diagnostics?.multiscaleHra);

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const heading = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const panel = isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-white border-slate-200';
  const btn = `inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
    isDarkMode
      ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
      : 'border-slate-300 text-slate-700 hover:bg-slate-100'
  }`;

  const phaseBtn =
    phase === 'LOAD'
      ? { label: 'Start Recovery', icon: <TrendingDown className="w-3.5 h-3.5" />, accent: 'cyan' as const }
      : phase === 'RECOVERY'
        ? { label: 'End Episode', icon: <Square className="w-3.5 h-3.5" />, accent: 'cyan' as const }
        : { label: 'Start Load', icon: <Flag className="w-3.5 h-3.5" />, accent: 'amber' as const };

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {quality.sqiGated && isConnected && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-medium leading-snug">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>
              Signal quality gate active (&gt;20% beat artifacts or epoch rejected) — baseline
              calibration and episode persistence paused until clean NN returns.
            </span>
          </span>
          <span className="font-mono text-[10px] shrink-0">
            {quality.effectiveArtifactRate > 0
              ? `${Math.round(quality.effectiveArtifactRate * 100)}% artifacts`
              : 'Epoch gated'}
          </span>
        </div>
      )}

      {quality.isStale && !quality.sqiGated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-slate-700 bg-slate-900/70 text-slate-300'
              : 'border-slate-300 bg-slate-100 text-slate-700'
          }`}
        >
          <span>
            Telemetry stale (&gt;8 s since last HR/RMSSD sample) — episode persistence paused until
            stream resumes.
          </span>
          <span className="text-[10px] font-medium shrink-0">STALE</span>
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-1.5 text-[11px] ${
            statusNotice.tone === 'amber'
              ? isDarkMode
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
              : isDarkMode
                ? 'border-cyan-500/40 bg-cyan-950/25 text-cyan-200'
                : 'border-cyan-400 bg-cyan-50 text-cyan-900'
          }`}
        >
          {statusNotice.text}
        </div>
      )}

      <ModuleActionStrip
        left={
          <>
            <ActionToggleButton
              active={phase === 'LOAD' || phase === 'RECOVERY'}
              onClick={onPhaseAction}
              icon={phaseBtn.icon}
              label={phaseBtn.label}
              accent={phaseBtn.accent}
              isDarkMode={isDarkMode}
              disabled={frozen || trajLen < 3 || quality.sqiGated}
              title="Mark the episode phase manually (auto-detection also runs)"
            />
            {canControlPacer && (
              <ActionToggleButton
                active={linkedPacerRunning}
                onClick={onTogglePacer}
                icon={<Wind className="w-3.5 h-3.5" />}
                label={
                  linkedPacerRunning
                    ? `Pacer: ${linkedPhaseLabel ?? 'On'}${linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''}`
                    : 'Recovery Pace (6/m)'
                }
                accent="cyan"
                isDarkMode={isDarkMode}
                title="Links to the central Breath Pacer at 6.0 breaths/min (38/62 extended exhale) for vagal recovery"
              />
            )}
          </>
        }
        right={
          <>
            <ActionToggleButton
              active={showArrows}
              onClick={onToggleArrows}
              icon={<Navigation className="w-3.5 h-3.5" />}
              label="Vectors"
              accent="cyan"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton
              active={frozen}
              onClick={onToggleFreeze}
              icon={frozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              label={frozen ? 'Resume' : 'Freeze'}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </>
        }
      />

      {quality.isCalibrating && !frozen && (
        <div
          className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${
            isDarkMode ? 'border-slate-800/90 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={`font-medium ${heading}`}>
              Calibrating resting HR x RMSSD baseline · ~{quality.warmupRemainingSec}s remaining
            </span>
            <span className={`font-mono tabular-nums text-[10px] ${subtle}`}>
              <CalmText>{`${quality.warmupPct}% · ${restPoolLen} pts / ${Math.round(HYSTERESIS_CALIBRATE_MS / 1000)}s`}</CalmText>
            </span>
          </div>
          <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="h-full bg-cyan-500 transition-all duration-500" style={{ width: `${Math.max(4, quality.warmupPct)}%` }} />
          </div>
        </div>
      )}

      <div
        onMouseMove={onCanvasPointerMove}
        onMouseLeave={onCanvasPointerLeave}
        className={`w-full h-64 rounded-xl border overflow-hidden cursor-crosshair ${
          isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
        }`}
      >
        <CanvasStage
          themed
          mode="continuous"
          maxFps={60}
          onDraw={onDrawLoop}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel="60 fps heart rate versus RMSSD hysteresis loop with resting baseline zone and smooth load and recovery splines"
        />
      </div>

      <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] ${subtle} -mt-1.5`}>
        <span className="leading-snug break-words">
          Metrics: {metricSrcLabel}
          {baseline && (
            <>
              {' '}
              · baseline {fmt(baseline.hr)} bpm / {fmt(baseline.hrv)} ms
            </>
          )}
          {chestRespBpm != null && Number.isFinite(chestRespBpm) && chestRespBpm > 0 && (
            <> · chest resp {chestRespBpm.toFixed(1)}/m</>
          )}
        </span>
        {!hardwarePersistAllowed && (
          <span className={`text-[10px] ${isDarkMode ? 'text-amber-400/90' : 'text-amber-700'}`}>
            {isSimulating ? 'SIMULATION · hardware ledger read-only' : 'OFFLINE · hardware ledger read-only'}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
        <MetricReadout
          label="Elasticity"
          value={fmt(shownMetrics?.elasticity, 2)}
          provenance={modelProvenance}
          sublabel={
            shownMetrics?.elasticity != null
              ? elasticityStateFor(shownMetrics.elasticity).label
              : viewPhase === 'LOAD'
                ? 'withheld during load'
                : quality.isCalibrating
                  ? 'warming up baseline'
                  : 'needs an episode'
          }
          tooltip="0-1. Half from how far HR fell in 60 s vs. how far it rose, half from how much RMSSD has returned to baseline."
          accentColor={shownMetrics?.elasticity != null ? elasticityStateFor(shownMetrics.elasticity).color : undefined}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="HRR60"
          value={fmt(shownMetrics?.hrr60)}
          unit={shownMetrics?.hrr60 != null ? 'bpm' : undefined}
          provenance={directProvenance}
          sublabel={`30 s: ${fmt(shownMetrics?.hrr30)} bpm`}
          tooltip="Heart-rate recovery: drop from peak HR 60 s after the peak (Cole et al. 1999)."
          accentColor={chart.heart}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="RMSSD Recovery"
          value={shownMetrics?.hrvRecovery != null ? fmt(shownMetrics.hrvRecovery * 100) : '--'}
          unit={shownMetrics?.hrvRecovery != null ? '%' : undefined}
          provenance={directProvenance}
          sublabel={`nadir ${fmt(shownMetrics?.nadirHrv)} ms`}
          tooltip="Share of the RMSSD drop regained toward resting baseline (withheld during LOAD or deficit <= 2 ms)."
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="RMSSD tau63"
          value={fmt(shownMetrics?.hrvTau)}
          unit={shownMetrics?.hrvTau != null ? 's' : undefined}
          provenance={directProvenance}
          sublabel={`HR tau ${fmt(shownMetrics?.hrTau)} s`}
          tooltip="Time to regain 63% of the RMSSD deficit (and of the HR rise)."
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Lag Index"
          value={fmt(shownMetrics?.lagIndex)}
          unit={shownMetrics?.lagIndex != null ? '/100' : undefined}
          provenance={exploratoryProvenance}
          sublabel="load-vs-recovery integral"
          tooltip="Interpolated integral between load and recovery branches in normalized HR x RMSSD space."
          accentColor={chart.heartSoft}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="HR Rise"
          value={fmt(shownMetrics?.rise)}
          unit={shownMetrics?.rise != null ? 'bpm' : undefined}
          provenance={directProvenance}
          sublabel={`peak ${fmt(shownMetrics?.peakHr)} bpm`}
          tooltip="Peak heart-rate elevation above the resting baseline during the loading branch."
          isDarkMode={isDarkMode}
        />
      </div>

      {cimvaCsd?.ready && (
        <div className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${panel}`}>
          <span className={subtle}>
            Weber Split (<span className="font-mono tabular-nums">35.5 ms</span>):{' '}
            <strong className={cimvaCsd.weberFastRecovery ? (isDarkMode ? 'text-teal-400' : 'text-teal-700') : (isDarkMode ? 'text-amber-400' : 'text-amber-700')}>
              {cimvaCsd.weberFastRecovery ? 'Fast Post-Stress Recovery' : 'Slow Recovery Cohort'}
            </strong>
          </span>
          <span className={subtle}>
            CSD State:{' '}
            <strong
              className={
                cimvaCsd.csdRiskLevel === 'TIPPING_RISK'
                  ? isDarkMode ? 'text-amber-400' : 'text-amber-700'
                  : cimvaCsd.csdRiskLevel === 'EARLY_WARNING'
                    ? isDarkMode ? 'text-amber-400' : 'text-amber-700'
                    : isDarkMode ? 'text-teal-400' : 'text-teal-700'
              }
            >
              {cimvaCsd.csdRiskLevel.replace(/_/g, ' ')}
            </strong>{' '}
            · Lag-1 AC <span className="font-mono tabular-nums">{cimvaCsd.lag1Autocorr.toFixed(2)}</span> · Rec Rate <span className="font-mono tabular-nums">{cimvaCsd.postPerturbationRecoveryRate.toFixed(1)}%</span>
          </span>
        </div>
      )}

      {multiscaleHra && (
        <div className={`rounded-xl border p-3 space-y-2.5 ${panel}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={`uppercase tracking-wider font-semibold ${isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}`}>
              Multiscale HRA (Porta PI · Guzik GI · Ehlers EI)
            </span>
            <span className={subtle}>
              RR Decel/Accel Ramp Ratio:{' '}
              <strong className={`font-mono tabular-nums ${isDarkMode ? 'text-teal-300' : 'text-teal-700'}`}>
                {multiscaleHra.ready ? multiscaleHra.baroreflexHysteresisRatio.toFixed(2) : '--'}
              </strong>
              {multiscaleHra.ready && (
                <>
                  {' '}· Decel <span className="font-mono tabular-nums">{multiscaleHra.pressorGainSlope.toFixed(1)}</span> / Accel <span className="font-mono tabular-nums">{multiscaleHra.depressorGainSlope.toFixed(1)}</span> ms
                </>
              )}
            </span>
          </div>
          {multiscaleHra.ready ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
              <div className="overflow-x-auto min-w-0">
                <div className={`text-[10px] uppercase tracking-wider mb-1 ${subtle}`}>By Beat Lag (m = 1..4)</div>
                <table className="w-full font-mono tabular-nums">
                  <thead className={subtle}>
                    <tr className="text-left">
                      <th className="py-0.5 pr-2 font-normal">Lag</th>
                      <th className="py-0.5 pr-2 font-normal">PI%</th>
                      <th className="py-0.5 pr-2 font-normal">GI%</th>
                      <th className="py-0.5 font-normal">EI</th>
                    </tr>
                  </thead>
                  <tbody className={isDarkMode ? 'text-slate-200' : 'text-slate-700'}>
                    {multiscaleHra.byLag.map(row => (
                      <tr key={`lag-${row.lagOrScale}`} className={isDarkMode ? 'border-t border-slate-800/70' : 'border-t border-slate-200'}>
                        <td className={`py-0.5 pr-2 ${subtle}`}>m={row.lagOrScale}</td>
                        <td className="py-0.5 pr-2">{row.portaPi.toFixed(1)}%</td>
                        <td className={`py-0.5 pr-2 ${isDarkMode ? 'text-teal-400' : 'text-teal-700'}`}>{row.guzikGi.toFixed(1)}%</td>
                        <td className={`py-0.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>{row.ehlersEi >= 0 ? '+' : ''}{row.ehlersEi.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="overflow-x-auto min-w-0">
                <div className={`text-[10px] uppercase tracking-wider mb-1 ${subtle}`}>Coarse-Grained Scales (tau = 1..4)</div>
                <table className="w-full font-mono tabular-nums">
                  <thead className={subtle}>
                    <tr className="text-left">
                      <th className="py-0.5 pr-2 font-normal">Scale</th>
                      <th className="py-0.5 pr-2 font-normal">PI%</th>
                      <th className="py-0.5 pr-2 font-normal">GI%</th>
                      <th className="py-0.5 font-normal">EI</th>
                    </tr>
                  </thead>
                  <tbody className={isDarkMode ? 'text-slate-200' : 'text-slate-700'}>
                    {multiscaleHra.byScale.map(row => (
                      <tr key={`scale-${row.lagOrScale}`} className={isDarkMode ? 'border-t border-slate-800/70' : 'border-t border-slate-200'}>
                        <td className={`py-0.5 pr-2 ${subtle}`}>tau={row.lagOrScale}</td>
                        <td className="py-0.5 pr-2">{row.portaPi.toFixed(1)}%</td>
                        <td className={`py-0.5 pr-2 ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>{row.guzikGi.toFixed(1)}%</td>
                        <td className={`py-0.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>{row.ehlersEi >= 0 ? '+' : ''}{row.ehlersEi.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className={`text-[11px] ${subtle}`}>Gathering beats for multiscale HRA & decel/accel ramp asymmetry...</div>
          )}
        </div>
      )}

      {diagnostics && <HrCorrectionToggleStrip metrics={diagnostics} compact />}

      <div className={`rounded-xl border ${panel}`}>
        <button
          type="button"
          onClick={() => setLedgerOpen(o => !o)}
          className={`w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12px] font-medium ${heading}`}
        >
          <span>Episode ledger ({episodes.length}/{MAX_EPISODES})</span>
          <span className="flex items-center gap-3 shrink-0">
            {(() => {
              const validTrend = trend.filter(e => e.metrics.elasticity != null);
              if (validTrend.length < 2) return null;
              return (
                <svg width="84" height="20" viewBox="0 0 84 20" aria-label="Elasticity trend across episodes">
                  <polyline
                    fill="none"
                    stroke={chart.heart}
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={validTrend.map((e, i) => `${(i / (validTrend.length - 1)) * 80 + 2},${18 - (e.metrics.elasticity ?? 0) * 16}`).join(' ')}
                  />
                </svg>
              );
            })()}
            {ledgerOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        {ledgerOpen && (
          <div className="px-3 pb-3 flex flex-col gap-2">
            {episodes.length === 0 ? (
              <div className={`text-[11px] ${subtle}`}>
                No episodes yet. Completed real-hardware load and recovery episodes are saved automatically.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] tabular-nums">
                  <thead className={subtle}>
                    <tr className="text-left">
                      <th className="py-1 pr-2 font-normal">When</th>
                      <th className="py-1 pr-2 font-normal">Peak</th>
                      <th className="py-1 pr-2 font-normal">HRR60</th>
                      <th className="py-1 pr-2 font-normal">RMSSD</th>
                      <th className="py-1 pr-2 font-normal">Elast</th>
                      <th className="py-1 pr-2 font-normal">Lag</th>
                      <th className="py-1 font-normal" />
                    </tr>
                  </thead>
                  <tbody className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>
                    {episodes.map(e => (
                      <tr key={e.id} className={isDarkMode ? 'border-t border-slate-800' : 'border-t border-slate-200'}>
                        <td className="py-1 pr-2 whitespace-nowrap">
                          {formatTime(e.startedAt)}
                          {e.manual ? ' ·m' : ''}
                          {!e.persisted && (
                            <span className={`ml-1.5 text-[10px] uppercase ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
                              session
                            </span>
                          )}
                        </td>
                        <td className="py-1 pr-2">{fmt(e.metrics.peakHr)}</td>
                        <td className="py-1 pr-2">{fmt(e.metrics.hrr60)}</td>
                        <td className="py-1 pr-2">{e.metrics.hrvRecovery != null ? `${fmt(e.metrics.hrvRecovery * 100)}%` : '--'}</td>
                        <td className="py-1 pr-2 font-medium" style={{ color: elasticityStateFor(e.metrics.elasticity).color }}>
                          {fmt(e.metrics.elasticity, 2)}
                        </td>
                        <td className="py-1 pr-2">{fmt(e.metrics.lagIndex)}</td>
                        <td className="py-1 whitespace-nowrap text-right">
                          <button
                            type="button"
                            onClick={() => onToggleGhost(e.id)}
                            title="Overlay this episode as a ghost reference"
                            className={`p-1 rounded ${ghostId === e.id ? (isDarkMode ? 'text-cyan-400' : 'text-cyan-700') : subtle}`}
                            aria-pressed={ghostId === e.id}
                          >
                            <Ghost className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEpisode(e.id, e.persisted)}
                            title={!e.persisted || hardwarePersistAllowed ? 'Delete this episode' : 'Connect live hardware to edit saved ledger'}
                            className={`p-1 rounded ${subtle} hover:text-amber-400`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={onExportCsv} disabled={!episodes.length}>
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
                <button type="button" className={btn} onClick={onExportJson} disabled={!episodes.length}>
                  <Download className="w-3.5 h-3.5" /> JSON
                </button>
                <button
                  type="button"
                  className={`${btn} ${confirmClear ? '!border-amber-500 !text-amber-700 dark:!text-amber-400' : ''}`}
                  onClick={onClearEpisodes}
                  disabled={hardwarePersistAllowed ? !episodes.length : !sessionEpisodeCount}
                >
                  <Trash2 className="w-3.5 h-3.5" />{' '}
                  {confirmClear ? 'Tap again to confirm' : hardwarePersistAllowed ? 'Clear' : 'Clear session'}
                </button>
              </div>
              {!hardwarePersistAllowed && (
                <span className={`text-[10px] ${subtle}`}>
                  Saved real-sensor episodes are never overwritten in demo or offline mode.
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      <DualLensPanel
        laymanTitle="How Cleanly Does Your Heart Bounce Back?"
        laymanBody="Think of stretching a fresh rubber band versus a worn-out one: a fresh band snaps right back along the same path without sagging. This smooth loop watches your heart speed up during effort and slow back down during rest to see how quickly your calm signal catches up."
        laymanTakeaway="Intuitive cue: A tighter, narrower loop with a higher bounce-back score means faster, low-lag recovery back into your calm zone."
        classicalTitle="Heart-Rate Recovery & Vagal Reactivation Lag"
        classicalBody="Plots smoothed heart rate against RMSSD on a 60 fps centripetal phase spline. During load (outgoing branch) HR climbs while RMSSD falls; during recovery (return branch) HR usually drops faster than vagal tone returns, so the return path sits below the outbound one and the two enclose a loop. The module detects episodes against your resting ±2σ baseline, gates out epochs exceeding 20% beat artifacts, and reports HRR30/60, 63% recovery time constants, RMSSD restoration share, and a normalized branch-separation integral."
        classicalFormula="Elasticity = 1/2 * min(1, HRR60 / dHR) + 1/2 * min(1, dRMSSD_regained / dRMSSD_lost) · Lag = 200 * integral|y_load - y_rec| dx"
        frontierTitle="Autonomic Stress-Strain Work Loop"
        frontierBody="Read as a viscoelastic stress-strain curve, the loading and unloading branches enclose autonomic work dissipated rather than elastically returned. A narrow loop closing cleanly back into the ±2σ equilibrium manifold behaves like an elastic system; a wide loop stopping short suggests residual allostatic strain (fatigue, heat, or sleep debt)."
        frontierCitation="Cole et al. (1999) NEJM HRR · Imai et al. (1994) JACC vagal reactivation · Stanley et al. (2013) Sports Med"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
