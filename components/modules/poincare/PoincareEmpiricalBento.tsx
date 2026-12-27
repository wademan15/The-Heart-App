import React from 'react';
import { Bookmark, Eye, EyeOff, Pause, Play, Square, Wind } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import {
  POINCARE_MIN_ELLIPSE_PAIRS,
  POINCARE_MIN_EXTENDED_PAIRS,
  type PoincareEnrichment,
  type PoincareQualityState
} from '../../../services/poincareDsp';
import type { PoincareBaseline, PoincareStats } from '../../../services/poincareAnalysis';
import type { PoincareExtendedMetrics } from '../../../types';
import { CalmText } from '../../shared/CalmText';

type TrailWindow = 30 | 60 | 120;
type CompareMode = 'off' | 'rest' | 'last';
type PoincareViewMode = 'MULTILAG_HRVF' | 'CLASSIC';

interface PoincareEmpiricalBentoProps {
  quality: PoincareQualityState;
  statusNotice: { text: string; tone: 'amber' | 'cyan' } | null;
  viewMode: PoincareViewMode;
  trailWindow: TrailWindow;
  showArtifacts: boolean;
  frozen: boolean;
  compare: CompareMode;
  activeRestBaseline: PoincareBaseline | null;
  sessionRest: boolean;
  hasLastBaseline: boolean;
  canStartLinkedPacer: boolean;
  linkedPacerRunning: boolean;
  linkedPhaseLabel: string | null;
  linkedRateBpm: number | null;
  confirmOverwrite: boolean;
  hasLocal: boolean;
  stats: PoincareStats;
  showWarmupStrip: boolean;
  warmupStripPct: number;
  artifactPct: number;
  reference: PoincareBaseline | null;
  refName: string;
  sd1: number;
  sd2: number;
  ratio: number;
  cvi: number;
  csi: number;
  dSd1: number | null;
  dSd2: number | null;
  ext: PoincareExtendedMetrics;
  morphInfo: { label: string; description: string };
  enrichment: PoincareEnrichment;
  geoProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  modelProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  exploratoryProvenance: 'MEASURED' | 'MODEL' | 'EXPLORATORY';
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  onDismissNotice: () => void;
  onChangeViewMode: (m: PoincareViewMode) => void;
  onChangeTrailWindow: (w: TrailWindow) => void;
  onToggleArtifacts: () => void;
  onToggleFreeze: () => void;
  onChangeCompare: (c: CompareMode) => void;
  onTogglePacer: () => void;
  onOpenBreathPacer?: () => void;
  onSaveRest: () => void;
  onDrawMain: (frame: CanvasDrawContext) => void;
  onDrawTrend: (frame: CanvasDrawContext) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerLeave: () => void;
  onTrendPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
}

const fmtPct = (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v)}%`;

export const PoincareEmpiricalBento: React.FC<PoincareEmpiricalBentoProps> = ({
  quality,
  statusNotice,
  viewMode,
  trailWindow,
  showArtifacts,
  frozen,
  compare,
  activeRestBaseline,
  sessionRest,
  hasLastBaseline,
  canStartLinkedPacer,
  linkedPacerRunning,
  linkedPhaseLabel,
  linkedRateBpm,
  confirmOverwrite,
  hasLocal,
  stats,
  showWarmupStrip,
  warmupStripPct,
  artifactPct,
  reference,
  refName,
  sd1,
  sd2,
  ratio,
  cvi,
  csi,
  dSd1,
  dSd2,
  ext,
  morphInfo,
  enrichment,
  geoProvenance,
  modelProvenance,
  exploratoryProvenance,
  isDarkMode,
  isHidden,
  isPowered,
  onDismissNotice,
  onChangeViewMode,
  onChangeTrailWindow,
  onToggleArtifacts,
  onToggleFreeze,
  onChangeCompare,
  onTogglePacer,
  onOpenBreathPacer,
  onSaveRest,
  onDrawMain,
  onDrawTrend,
  onPointerMove,
  onPointerLeave,
  onTrendPointerMove,
  onTrendPointerLeave
}) => {
  const panelBg = isDarkMode ? 'bg-slate-900/50 border-slate-800/90' : 'bg-slate-50 border-slate-200';
  const subtleText = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {quality.sqiGated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="font-medium leading-snug break-words min-w-0">
            SQI gate active (&gt;20% beat artifacts or epoch rejected) — session trend & baseline persistence paused until clean NN intervals return.
          </span>
          <span className="font-mono text-[10px] shrink-0 tabular-nums">
            {quality.effectiveArtifactRate > 0 ? `${Math.round(quality.effectiveArtifactRate * 100)}% artifacts` : 'Epoch gated'}
          </span>
        </div>
      )}

      {quality.isStale && !quality.sqiGated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode ? 'border-slate-700 bg-slate-900/70 text-slate-300' : 'border-slate-300 bg-slate-100 text-slate-700'
          }`}
        >
          <span className="leading-snug break-words min-w-0">
            Beat stream paused (&gt;8 s since last RR interval) — trend & baseline saving suspended.
          </span>
          <span className="font-mono text-[10px] shrink-0">Stale</span>
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            statusNotice.tone === 'amber'
              ? isDarkMode ? 'border-amber-500/40 bg-amber-950/25 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-900'
              : isDarkMode ? 'border-cyan-500/35 bg-cyan-950/20 text-cyan-200' : 'border-cyan-300 bg-cyan-50 text-cyan-900'
          }`}
        >
          <span className="leading-snug break-words min-w-0">{statusNotice.text}</span>
          <button type="button" onClick={onDismissNotice} className="text-[10px] font-mono underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      <ModuleActionStrip
        left={
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <ActionSegmentedControl<PoincareViewMode>
              ariaLabel="Poincare display mode"
              options={[
                { value: 'MULTILAG_HRVF', label: 'Multi-Lag + HRVF' },
                { value: 'CLASSIC', label: 'Classic Map' }
              ]}
              value={viewMode}
              onChange={onChangeViewMode}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
            <ActionSegmentedControl<TrailWindow>
              ariaLabel="Poincare beat window"
              options={[
                { value: 30, label: '30 beats' },
                { value: 60, label: '60 beats' },
                { value: 120, label: '120 beats' }
              ]}
              value={trailWindow}
              onChange={onChangeTrailWindow}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </div>
        }
        right={
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {viewMode === 'CLASSIC' && (
              <ActionToggleButton
                active={showArtifacts}
                onClick={onToggleArtifacts}
                icon={showArtifacts ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                label="Artifacts"
                accent="rose"
                isDarkMode={isDarkMode}
                title="Show rejected (ectopic / out-of-range) beat pairs as faint rings"
              />
            )}
            <ActionToggleButton
              active={frozen}
              onClick={onToggleFreeze}
              icon={frozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              label={frozen ? 'Resume' : 'Freeze'}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </div>
        }
      />

      <ModuleActionStrip
        left={
          <ActionSegmentedControl<CompareMode>
            ariaLabel="Compare against baseline"
            options={[
              { value: 'off', label: 'No compare' },
              {
                value: 'rest',
                label: activeRestBaseline ? (sessionRest ? 'Rest (session)' : 'Rest') : 'Rest (none)'
              },
              {
                value: 'last',
                label: hasLastBaseline ? 'Last session' : 'Last (none)'
              }
            ]}
            value={compare}
            onChange={onChangeCompare}
            accent="amber"
            isDarkMode={isDarkMode}
          />
        }
        right={
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {(canStartLinkedPacer || linkedPacerRunning) && (
              <ActionToggleButton
                active={linkedPacerRunning}
                onClick={onTogglePacer}
                icon={linkedPacerRunning ? <Square className="w-3 h-3" /> : <Wind className="w-3.5 h-3.5" />}
                label={
                  linkedPacerRunning
                    ? `${linkedPhaseLabel ?? 'Pacer'}${linkedRateBpm ? ` · ${linkedRateBpm.toFixed(1)}/m` : ''} · Stop`
                    : 'Pace 6.0/m'
                }
                accent="emerald"
                isDarkMode={isDarkMode}
                title={
                  linkedPacerRunning
                    ? 'Stop the unified central Breath Pacer'
                    : 'Start the unified central Breath Pacer at 6.0 breaths/min (42/58 exhale bias) to widen SD1'
                }
              />
            )}
            {onOpenBreathPacer && (
              <button
                type="button"
                onClick={onOpenBreathPacer}
                className={`text-[11px] font-medium px-1.5 py-1 hover:underline shrink-0 ${subtleText}`}
              >
                Breath Studio -&gt;
              </button>
            )}
            <ActionToggleButton
              active={confirmOverwrite}
              onClick={onSaveRest}
              icon={<Bookmark className="w-3.5 h-3.5" />}
              label={
                confirmOverwrite
                  ? 'Tap again to overwrite'
                  : activeRestBaseline
                    ? 'Update rest'
                    : 'Save rest baseline'
              }
              accent="amber"
              isDarkMode={isDarkMode}
              disabled={!quality.canSaveBaseline}
            />
          </div>
        }
      />

      {showWarmupStrip && (
        <div className={`rounded-lg border px-3 py-2 flex flex-col gap-1.5 ${panelBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={isDarkMode ? 'text-slate-200 font-medium' : 'text-slate-800 font-medium'}>
              {!hasLocal
                ? `Warming up SD1/SD2 ellipse (${stats.validCount}/${POINCARE_MIN_ELLIPSE_PAIRS} clean pairs)`
                : `Warming up 16x16 HRVF & Multi-Lag m=1..8 (${stats.validCount}/${POINCARE_MIN_EXTENDED_PAIRS} clean pairs)`}
            </span>
            <span className={`font-mono text-[10px] tabular-nums ${subtleText}`}>{Math.round(warmupStripPct)}%</span>
          </div>
          <div className={`h-1 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="h-full bg-cyan-500 transition-all duration-500" style={{ width: `${Math.max(4, warmupStripPct)}%` }} />
          </div>
        </div>
      )}

      <div
        className={`w-full h-80 sm:h-72 rounded-xl border overflow-hidden cursor-crosshair ${
          isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
        }`}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
      >
        <CanvasStage
          mode="continuous"
          maxFps={60}
          onDraw={onDrawMain}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel={
            viewMode === 'MULTILAG_HRVF'
              ? '16x16 HRVF density heatmap and multi-lag m=1..8 SD1 and SD2 curves'
              : 'Poincare RR_n versus RR_n+1 return map with SD1 and SD2 ellipse'
          }
        />
      </div>

      <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-mono ${subtleText} -mt-1.5`}>
        {viewMode === 'MULTILAG_HRVF' ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${isDarkMode ? 'bg-cyan-400' : 'bg-cyan-700'}`} />
              low-density bin
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${isDarkMode ? 'bg-amber-400' : 'bg-amber-700'}`} />
              modal 3x3 peak
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={`w-3 h-0.5 ${isDarkMode ? 'bg-teal-400' : 'bg-teal-700'}`} />
              SD1 (m=1..8)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={`w-3 h-0.5 border-t border-dashed ${isDarkMode ? 'border-amber-400' : 'border-amber-700'}`} />
              SD2 (m=1..8)
            </span>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${isDarkMode ? 'bg-cyan-400' : 'bg-cyan-700'}`} />
              clean beats
            </span>
            {showArtifacts && (
              <span className="inline-flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full border ${isDarkMode ? 'border-pink-400' : 'border-rose-700'}`} />
                artifacts ({artifactPct.toFixed(0)}%)
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${isDarkMode ? 'bg-amber-400' : 'bg-amber-700'}`} />
              latest
            </span>
            {reference && (
              <span className="inline-flex items-center gap-1.5">
                <span className={`w-3 h-0.5 border-t border-dashed ${isDarkMode ? 'border-amber-400' : 'border-amber-700'}`} />
                {refName}
              </span>
            )}
            <span>ellipse +/-2 SD</span>
          </>
        )}
      </div>

      <div
        className={`w-full h-20 rounded-lg border overflow-hidden cursor-crosshair ${panelBg}`}
        onPointerMove={onTrendPointerMove}
        onPointerLeave={onTrendPointerLeave}
      >
        <CanvasStage
          mode="continuous"
          maxFps={60}
          onDraw={onDrawTrend}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel="Session trend of SD1 and SD1/SD2 ratio over time"
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
        <MetricReadout
          label="SD1 (Short-Term)"
          value={hasLocal ? sd1.toFixed(1) : '--'}
          unit={hasLocal ? 'ms' : undefined}
          provenance={geoProvenance}
          sublabel={!hasLocal ? `Collecting ${stats.validCount}/${POINCARE_MIN_ELLIPSE_PAIRS} pairs` : dSd1 !== null ? `${fmtPct(dSd1)} vs ${refName}` : 'Transverse · Vagal'}
          accentColor={isDarkMode ? '#2dd4bf' : '#0d9488'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="SD2 (Long-Term)"
          value={hasLocal ? sd2.toFixed(1) : '--'}
          unit={hasLocal ? 'ms' : undefined}
          provenance={geoProvenance}
          sublabel={!hasLocal ? `Collecting ${stats.validCount}/${POINCARE_MIN_ELLIPSE_PAIRS} pairs` : dSd2 !== null ? `${fmtPct(dSd2)} vs ${refName}` : 'Longitudinal · Overall'}
          accentColor={isDarkMode ? '#fbbf24' : '#b45309'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="SD1 / SD2 Ratio"
          value={hasLocal ? ratio.toFixed(2) : '--'}
          provenance={geoProvenance}
          sublabel="Autonomic balance"
          accentColor={isDarkMode ? '#22d3ee' : '#0284c7'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="CVI (Toichi)"
          value={hasLocal && cvi > 0 ? cvi.toFixed(2) : '--'}
          provenance={modelProvenance}
          sublabel={`CSI ${hasLocal && csi > 0 ? csi.toFixed(2) : '--'}`}
          tooltip="Toichi Cardiac Vagal Index: log10(16 * SD1 * SD2), paired with Sympathetic Index CSI = SD2 / SD1."
          isDarkMode={isDarkMode}
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
        <MetricReadout
          label="Esperer Shape"
          value={quality.hasExtended ? morphInfo.label : '--'}
          provenance={modelProvenance}
          sublabel={quality.hasExtended ? morphInfo.description : `Collecting ${stats.validCount}/${POINCARE_MIN_EXTENDED_PAIRS} pairs`}
          accentColor={isDarkMode ? '#38bdf8' : '#0369a1'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="3D HRVF"
          value={quality.hasExtended ? (ext.hrvf * 100).toFixed(1) : '--'}
          unit={quality.hasExtended ? '%' : undefined}
          provenance={geoProvenance}
          sublabel={quality.hasExtended ? '16x16 (0.1s) 3D density' : `Warming up (${stats.validCount}/${POINCARE_MIN_EXTENDED_PAIRS})`}
          accentColor={isDarkMode ? '#2dd4bf' : '#0d9488'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Lag Slope"
          value={quality.hasExtended ? ext.curvilinearitySlope.toFixed(2) : '--'}
          provenance={modelProvenance}
          sublabel={!quality.hasExtended ? `Warming up (${stats.validCount}/${POINCARE_MIN_EXTENDED_PAIRS})` : ext.curvilinearitySlope < 0.08 ? 'flattened (uncoupled)' : 'healthy curved memory'}
          accentColor={!quality.hasExtended ? undefined : ext.curvilinearitySlope < 0.08 ? (isDarkMode ? '#fbbf24' : '#b45309') : (isDarkMode ? '#22d3ee' : '#0284c7')}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="SD1/SD2 (m1->m8)"
          value={quality.hasExtended && ext.lags.length >= 8 ? `${ext.lags[0].sd12.toFixed(2)} -> ${ext.lags[7].sd12.toFixed(2)}` : '--'}
          provenance={geoProvenance}
          sublabel="multi-lag aspect ratio"
          isDarkMode={isDarkMode}
        />
      </div>

      <div className={`rounded-lg border p-3 flex flex-col gap-3 min-w-0 ${panelBg}`}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
          <MetricReadout
            label="Guzik GI (HRA)"
            value={enrichment.guzikGi !== null ? enrichment.guzikGi.toFixed(0) : '--'}
            unit={enrichment.guzikGi !== null ? '%' : undefined}
            provenance={geoProvenance}
            sublabel={enrichment.hraDefined ? 'Deceleration share · ~50% symmetric' : `Needs ${POINCARE_MIN_ELLIPSE_PAIRS}+ non-flat pairs`}
            tooltip="Share of off-identity squared distance from beats that lengthen (above the identity line)."
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Porta PI (HRA)"
            value={enrichment.portaPi !== null ? enrichment.portaPi.toFixed(0) : '--'}
            unit={enrichment.portaPi !== null ? '%' : undefined}
            provenance={geoProvenance}
            sublabel={enrichment.hraDefined ? 'Acceleration count share' : `Needs ${POINCARE_MIN_ELLIPSE_PAIRS}+ non-flat pairs`}
            tooltip="Percentage of off-identity beat pairs below the identity line (beats that shorten)."
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Ehlers EI (Skew)"
            value={enrichment.ehlersEi !== null ? enrichment.ehlersEi.toFixed(2) : '--'}
            provenance={exploratoryProvenance}
            sublabel={
              enrichment.asymmetryBias === 'DECELERATION'
                ? 'Deceleration-dominant'
                : enrichment.asymmetryBias === 'ACCELERATION'
                  ? 'Acceleration-dominant'
                  : enrichment.asymmetryBias === 'SYMMETRIC'
                    ? 'Near-symmetric delta-RR'
                    : 'Awaiting asymmetry spread'
            }
            tooltip="Third-moment skewness of beat-to-beat delta-RR intervals characterizing temporal irreversibility."
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Ellipse Area (S)"
            value={hasLocal && enrichment.ellipseAreaMs2 > 0 ? enrichment.ellipseAreaMs2.toFixed(0) : '--'}
            unit={hasLocal && enrichment.ellipseAreaMs2 > 0 ? 'ms^2' : undefined}
            provenance={geoProvenance}
            sublabel="pi * SD1 * SD2 phase footprint"
            isDarkMode={isDarkMode}
          />
        </div>

        <div className="flex flex-col gap-1 min-w-0">
          <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono ${subtleText}`}>
            <span>Acceleration (below line)</span>
            <span>
              <CalmText>
                {enrichment.guzikGi !== null
                  ? `Guzik GI ${enrichment.guzikGi.toFixed(1)}% · ${enrichment.offIdentityCount} off-diagonal pairs`
                  : 'Collecting off-diagonal pairs for HRA balance'}
              </CalmText>
            </span>
            <span>Deceleration (above line)</span>
          </div>
          <div className={`relative h-2 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-slate-400/70 z-10" aria-hidden="true" />
            {enrichment.guzikGi !== null && (
              <div
                className={`h-full transition-all duration-500 ${isDarkMode ? 'bg-teal-400/75' : 'bg-teal-600/75'}`}
                style={{ width: `${Math.max(2, Math.min(98, enrichment.guzikGi))}%` }}
              />
            )}
          </div>
        </div>
      </div>

      <DualLensPanel
        classicalTitle="Multi-Lag Poincare (m=1..8), 3D HRVF & Esperer Morphology"
        classicalBody="Extending lag-1 Brennan ellipses across lags m = 1..8 reveals autonomic curvilinearity — healthy vagal-baroreflex coupling curves SD1/SD2 across lags, whereas uncoupled rhythms flatten. The 16x16 (0.1 s) 3D density grid computes Malik & Sosnowski's HRV Fraction (HRVF), and Esperer's 10-class taxonomy classifies scatter geometry."
        classicalFormula="SD1(m) = SD((RR_{n+m} - RR_n)/sqrt(2)) · S = pi * SD1 * SD2 · HRVF = 1 - (3x3 modal peak / N)"
        frontierTitle="Phase-Space Elasticity & Heart-Rate Asymmetry"
        frontierBody="Accelerations and decelerations are not mirror images: Guzik's index measures how much of the off-diagonal variance comes from lengthening beats, Porta's index counts shortening beats, and Ehlers' skewness quantifies time-irreversibility."
        frontierCitation="Brennan (2001) · Malik & Sosnowski · Esperer (2008) · Guzik (2006) · Porta (2008) · Ehlers (1998)"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
