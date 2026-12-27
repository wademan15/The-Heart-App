import React from 'react';
import { AlertTriangle, Award, Compass, Play, RotateCcw, Square, Volume2, VolumeX, Wind } from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionRangeControl,
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import type {
  BiomechProvenance,
  BiomechQualityState,
  PersistBlockReason,
  StillnessLedgerSummary
} from '../../../services/biomechanicalDsp';
import type { BiomechSnapshot, StillnessSessionRecord } from '../../../services/biomechanicsTracker';
import type { BiomechFieldView } from './BiomechanicalIntuitiveBento';
import { CalmText } from '../../shared/CalmText';

export interface BiomechanicalEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  sourceBadgeCls: string;
  sourceDotCls: string;
  sourceLabel: string;
  pacerActive: boolean;
  pacerRateBpm: number;
  pacerPhaseLabel: string;
  canControlPacer: boolean;
  onToggleUnifiedPacer: () => void;
  quality: BiomechQualityState;
  epochRejected: boolean;
  audioNotice: string | null;
  view: BiomechFieldView;
  onChangeView: (v: BiomechFieldView) => void;
  referenced: boolean;
  onCalibrate: () => void;
  onClearRef: () => void;
  cuesArmed: boolean;
  onToggleCues: () => void;
  toleranceDeg: number;
  onChangeToleranceDeg: (v: number) => void;
  onDraw: (frame: CanvasDrawContext) => void;
  pitch: number | null;
  roll: number | null;
  tilt: number | null;
  moving: boolean;
  isDrifting: boolean;
  isStale: boolean;
  isSimulating: boolean;
  effectiveSnap: BiomechSnapshot | null;
  breath: BiomechSnapshot['breath'] | undefined;
  sway: BiomechSnapshot['sway'] | undefined;
  swaySpecMeta: { peakHz: number | null; mayerBandFraction: number; confident: boolean };
  postureProvenance: BiomechProvenance;
  breathProvenance: BiomechProvenance;
  swayProvenance: BiomechProvenance;
  tremorProvenance: BiomechProvenance;
  breathSub: string;
  swaySub: string;
  tremorSub: string;
  pal: { slate: string; amber: string; teal: string; cyan: string; violet: string; sky: string };
  sessionLenMin: number;
  onChangeSessionLenMin: (m: number) => void;
  sessionRemaining: number | null;
  sessionPausedBySqi: boolean;
  fmtCountdown: (sec: number) => string;
  onStartSession: () => void;
  onStopSession: () => void;
  lastResult: { record: StillnessSessionRecord; persisted: boolean; blockReason: PersistBlockReason } | null;
  blockReasonText: (r: PersistBlockReason) => string;
  ledgerSummary: StillnessLedgerSummary;
  baseline: number | null;
}

const fmtSigned = (v: number, d = 1): string => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;

export const BiomechanicalEmpiricalBento: React.FC<BiomechanicalEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  sourceBadgeCls,
  sourceDotCls,
  sourceLabel,
  pacerActive,
  pacerRateBpm,
  pacerPhaseLabel,
  canControlPacer,
  onToggleUnifiedPacer,
  quality,
  epochRejected,
  audioNotice,
  view,
  onChangeView,
  referenced,
  onCalibrate,
  onClearRef,
  cuesArmed,
  onToggleCues,
  toleranceDeg,
  onChangeToleranceDeg,
  onDraw,
  pitch,
  roll,
  tilt,
  moving,
  isDrifting,
  isStale,
  isSimulating,
  effectiveSnap,
  breath,
  sway,
  swaySpecMeta,
  postureProvenance,
  breathProvenance,
  swayProvenance,
  tremorProvenance,
  breathSub,
  swaySub,
  tremorSub,
  pal,
  sessionLenMin,
  onChangeSessionLenMin,
  sessionRemaining,
  sessionPausedBySqi,
  fmtCountdown,
  onStartSession,
  onStopSession,
  lastResult,
  blockReasonText,
  ledgerSummary,
  baseline
}) => {
  const tiltLabel = referenced ? 'Tilt Delta' : 'Tilt Delta (abs)';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-mono leading-snug break-words ${sourceBadgeCls}`}>
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${sourceDotCls}`} aria-hidden="true" />
            <span>{sourceLabel}</span>
          </span>
          {pacerActive && (
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-mono leading-snug ${isDarkMode ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300' : 'border-emerald-300 bg-emerald-50 text-emerald-800'}`}>
              <Wind size={11} className="shrink-0" />
              <span>Unified Pacer {pacerRateBpm.toFixed(1)} br/m{pacerPhaseLabel ? ` · ${pacerPhaseLabel}` : ''}</span>
            </span>
          )}
        </div>
        {canControlPacer && (
          <ActionToggleButton
            active={pacerActive}
            accent="emerald"
            isDarkMode={isDarkMode}
            onClick={onToggleUnifiedPacer}
            icon={<Wind size={12} />}
            label={pacerActive ? 'Stop Unified Pacer' : 'Link Pacer (6.0 br/m)'}
          />
        )}
      </div>

      {quality.sqiDegraded && (
        <div role="status" className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-snug ${isDarkMode ? 'border-amber-500/45 bg-amber-950/30 text-amber-200' : 'border-amber-400 bg-amber-50 text-amber-900'}`}>
          <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-500" />
            <span className="break-words">
              SQI gate active ({Math.round(quality.effectiveArtifactRate * 100)}% artifacts{epochRejected ? ' · epoch rejected' : ''}). Stillness session scoring and baseline writes are paused.
            </span>
          </div>
        </div>
      )}

      {audioNotice && (
        <div role="status" className={`rounded-lg border px-3 py-1.5 text-[11px] leading-snug ${isDarkMode ? 'border-amber-500/35 bg-amber-950/25 text-amber-200' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
          {audioNotice}
        </div>
      )}

      <ModuleActionStrip
        left={
          <>
            <ActionSegmentedControl
              value={view}
              onChange={v => onChangeView(v as BiomechFieldView)}
              options={[
                { value: 'POSTURE' as const, label: 'Posture' },
                { value: 'BREATH' as const, label: 'Breath Tide' },
                { value: 'SWAY' as const, label: 'Sway Map' }
              ]}
              accent="cyan"
              isDarkMode={isDarkMode}
              ariaLabel="Biomechanical view"
            />
            <ActionToggleButton
              active={referenced}
              accent="amber"
              isDarkMode={isDarkMode}
              disabled={!quality.streamActive}
              onClick={onCalibrate}
              icon={<Compass size={12} />}
              label={referenced ? 'Recalibrate' : 'Calibrate Upright'}
            />
            {referenced && (
              <ActionToggleButton accent="rose" isDarkMode={isDarkMode} onClick={onClearRef} icon={<RotateCcw size={11} />} label="Clear Ref" />
            )}
          </>
        }
        right={
          <>
            <ActionToggleButton
              active={cuesArmed}
              accent="emerald"
              isDarkMode={isDarkMode}
              onClick={onToggleCues}
              icon={cuesArmed ? <Volume2 size={12} /> : <VolumeX size={12} />}
              label={cuesArmed ? 'Cues On' : 'Cues Off'}
            />
            <ActionRangeControl
              label="Gate"
              value={toleranceDeg}
              min={3}
              max={20}
              step={1}
              valueLabel={`+/-${toleranceDeg} deg`}
              onChange={onChangeToleranceDeg}
              accent="amber"
              isDarkMode={isDarkMode}
            />
          </>
        }
      />

      <div className={`w-full rounded-xl border overflow-hidden ${isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
        <div className="w-full h-56 sm:h-64">
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={onDraw}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Real-time posture level, chest-wall breathing spline, and 95% slow sway map with Hann PSD"
          />
        </div>

        <div className={`px-3 py-1.5 border-t flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-mono leading-snug ${isDarkMode ? 'border-slate-800/80 bg-slate-950/60 text-slate-400' : 'border-slate-200 bg-white/80 text-slate-600'}`}>
          {view === 'POSTURE' ? (
            <>
              <span className="break-words">
                <CalmText>
                  {quality.postureReady && pitch !== null && roll !== null
                    ? `${referenced ? 'Ref: Neutral' : 'Ref: Sensor vertical'} · pitch ${fmtSigned(pitch)} deg · roll ${fmtSigned(roll)} deg`
                    : quality.streamActive
                      ? `Settling posture level (${Math.round(quality.postureWarmupPct)}%)`
                      : 'Awaiting ACC stream'}
                </CalmText>
              </span>
              {quality.streamActive && effectiveSnap && (
                <span className="tabular-nums shrink-0">
                  <CalmText>{`|a-g| ${effectiveSnap.motionMg.toFixed(1)} mG`}</CalmText>
                </span>
              )}
            </>
          ) : view === 'BREATH' ? (
            <>
              <span className="break-words">
                <CalmText>
                  {quality.breathReady && breath
                    ? `${breath.rateBpm!.toFixed(1)} br/m · depth ${breath.depthMg!.toFixed(1)} mG · regularity ${Math.round(breath.regularity! * 100)}%`
                    : quality.streamActive
                      ? 'Settling: requires ~20 s of quiet breathing (0.08-0.60 Hz)'
                      : 'Awaiting ACC stream'}
                </CalmText>
              </span>
              {pacerActive && (
                <span className={`tabular-nums shrink-0 ${isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}`}>
                  Pacer {pacerRateBpm.toFixed(1)} br/m
                </span>
              )}
            </>
          ) : (
            <>
              <span className="break-words">
                {quality.swayReady && sway
                  ? `Area ${sway.areaDeg2!.toFixed(2)} deg^2 · path ${sway.pathDegPerSec!.toFixed(2)} deg/s${swaySpecMeta.peakHz ? ` · PSD peak ${swaySpecMeta.peakHz.toFixed(3)} Hz` : ''}`
                  : quality.streamActive
                    ? 'Settling: requires ~30 s stillness (<0.15 Hz slow sway)'
                    : 'Awaiting ACC stream'}
              </span>
              {swaySpecMeta.confident && (
                <span className="tabular-nums shrink-0">0.08-0.12 Hz: {Math.round(swaySpecMeta.mayerBandFraction * 100)}%</span>
              )}
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
        <MetricReadout
          label={tiltLabel}
          value={quality.postureReady && tilt !== null ? tilt.toFixed(1) : '--'}
          unit={quality.postureReady ? 'deg' : undefined}
          provenance={postureProvenance}
          sublabel={!quality.streamActive ? (isStale ? 'ACC stalled' : 'Offline / No ACC') : !quality.postureReady ? `Warming ${Math.round(quality.postureWarmupPct)}%` : moving ? 'Moving' : isDrifting ? `Beyond +/-${toleranceDeg} deg` : `Within +/-${toleranceDeg} deg`}
          accentColor={!quality.streamActive || !quality.postureReady ? pal.slate : isDrifting ? pal.amber : pal.teal}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Chest-Wall Resp"
          value={quality.breathReady && breath?.rateBpm != null ? breath.rateBpm.toFixed(1) : '--'}
          unit={quality.breathReady ? 'br/m' : undefined}
          provenance={breathProvenance}
          sublabel={breathSub}
          accentColor={quality.breathReady ? pal.cyan : pal.slate}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Sway Area (95%)"
          value={quality.swayReady && sway?.areaDeg2 != null ? sway.areaDeg2.toFixed(2) : '--'}
          unit={quality.swayReady ? 'deg^2' : undefined}
          provenance={swayProvenance}
          sublabel={swaySub}
          accentColor={quality.swayReady ? pal.violet : pal.slate}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Tremor 4-12 Hz"
          value={quality.tremorReady && effectiveSnap?.tremorMg != null ? effectiveSnap.tremorMg.toFixed(1) : '--'}
          unit={quality.tremorReady ? 'mG' : undefined}
          provenance={tremorProvenance}
          sublabel={tremorSub}
          accentColor={quality.tremorReady ? pal.sky : pal.slate}
          isDarkMode={isDarkMode}
        />
      </div>

      <div className={`rounded-xl border p-3 flex flex-col gap-2.5 min-w-0 ${isDarkMode ? 'border-slate-800/80 bg-slate-900/40' : 'border-slate-200 bg-white'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className={`text-[11px] font-semibold uppercase tracking-wider ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              Stillness session
            </span>
            {!quality.canPersistHardware && (
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${isDarkMode ? 'border-slate-700 bg-slate-900 text-slate-400' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>
                {isSimulating ? 'Demo mode · no localStorage write' : 'Hardware required to save'}
              </span>
            )}
            {sessionPausedBySqi && sessionRemaining !== null && (
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${isDarkMode ? 'border-amber-500/40 bg-amber-950/30 text-amber-300' : 'border-amber-300 bg-amber-50 text-amber-800'}`}>
                SQI paused
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ActionSegmentedControl
              value={sessionLenMin}
              onChange={v => sessionRemaining === null && onChangeSessionLenMin(v)}
              options={[1, 2, 3, 5].map(m => ({ value: m, label: `${m}m` }))}
              accent="violet"
              isDarkMode={isDarkMode}
              ariaLabel="Stillness session length"
            />
            {sessionRemaining === null ? (
              <ActionToggleButton accent="violet" isDarkMode={isDarkMode} disabled={!quality.streamActive} onClick={onStartSession} icon={<Play size={11} />} label="Start" />
            ) : (
              <ActionToggleButton active accent="rose" isDarkMode={isDarkMode} onClick={onStopSession} icon={<Square size={11} />} label={`Stop · ${fmtCountdown(sessionRemaining)}`} />
            )}
          </div>
        </div>

        {lastResult && (
          <div className="flex flex-col gap-1.5">
            <div className={`grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              <div><span className="opacity-65">Score </span><span className="font-mono font-semibold">{lastResult.record.score}</span></div>
              <div><span className="opacity-65">Posture hold </span><span className="font-mono font-semibold">{lastResult.record.postureHoldPct}%</span></div>
              <div><span className="opacity-65">Still </span><span className="font-mono font-semibold">{lastResult.record.stillPct}%</span></div>
              <div><span className="opacity-65">Sway </span><span className="font-mono font-semibold">{lastResult.record.swayAreaDeg2 !== null ? `${lastResult.record.swayAreaDeg2.toFixed(2)} deg^2` : '--'}</span></div>
            </div>
            {!lastResult.persisted && (
              <div className={`text-[10px] font-mono leading-snug ${isDarkMode ? 'text-amber-300/90' : 'text-amber-700'}`}>
                {blockReasonText(lastResult.blockReason)}
              </div>
            )}
          </div>
        )}

        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] leading-snug ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
          <span className="break-words">
            {ledgerSummary.count > 0
              ? `${ledgerSummary.count} hardware session${ledgerSummary.count === 1 ? '' : 's'} saved${baseline ? ` · sway baseline ${baseline.toFixed(2)} deg^2` : ' · baseline after 2 hardware sessions'}`
              : 'Verified Polar H10 sessions save locally to build your personal sway baseline (Demo/disconnected sessions are blocked).'}
          </span>
          {ledgerSummary.bestScore !== null && (
            <span className="inline-flex items-center gap-1.5 font-mono shrink-0">
              <Award size={11} className={isDarkMode ? 'text-amber-400' : 'text-amber-600'} />
              <span>Best {ledgerSummary.bestScore}{ledgerSummary.calmestSwayDeg2 !== null ? ` · Min sway ${ledgerSummary.calmestSwayDeg2.toFixed(2)}` : ''}</span>
            </span>
          )}
        </div>
      </div>

      <DualLensPanel
        laymanTitle="Posture Balance, Chest Breathing & Quiet Stillness"
        laymanBody="Your chest strap doubles as a gentle carpenter's level. It tracks leaning forward or sideways from your saved upright, traces the rise and fall of your ribs as you breathe, and maps how much your torso slowly sways over 30 seconds. Keeping your spine tall and shoulders soft calms the body and improves heart-signal quality."
        laymanTakeaway="Intuitive cue: Tap Set my upright when sitting comfortably, soften your shoulders, and let the breathing curve move smoothly."
        classicalTitle="Chest Accelerometry: Posture, Respiration, Slow Sway & Diastolic Tremor"
        classicalBody="The raw chest ACC stream is bin-averaged to 25 Hz. Cascaded 0.3 Hz low-pass poles extract gravity for signed pitch and roll relative to your calibrated neutral. A 0.08-0.60 Hz band projected onto its principal covariance axis yields the chest-wall respiratory waveform and median peak-interval rate. Slow sway (<0.15 Hz) has synchronous chest-wall respiration orthogonalized out before estimating the 95% confidence-ellipse area and Hann-windowed 0.02-0.15 Hz PSD. Micro-tremor uses the 15th percentile of 200 ms diastolic-resolving 4-12 Hz RMS windows (requiring >=30 Hz ACC) to minimize heartbeat SCG bleed. Breath and sway estimates are gated above 40 mG gross motion."
        classicalFormula="tilt = acos(g_hat · g_ref)  |  A_95 = pi · chi^2_0.95(2) · sqrt(det Sigma)  |  PSD(f) = Hann-windowed DFT (0.02-0.15 Hz)"
        frontierTitle="Somatic Tensegrity & Slow Postural Rhythms"
        frontierBody="Quiet axial alignment reduces tonic postural effort and myofascial micro-noise. Slow postural sway occasionally exhibits a narrow peak near 0.10 Hz in the cardiovascular Mayer-wave corridor; because paced slow breathing can mechanically enter the same band, respiration is regressed out before flagging exploratory 0.10 Hz alignment. This is an observational hypothesis, not a clinical finding."
        frontierCitation="Oschman (2015), Connective Tissue Tensegrity & Mechanotransduction; Prieto et al. (1996), Stabilogram Measures"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
