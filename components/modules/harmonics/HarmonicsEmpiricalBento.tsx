import React from 'react';
import {
  AlertTriangle,
  Award,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import {
  HARMONICS_ARTIFACT_CENTS,
  HARMONICS_LOCK_CENTS,
  HARMONICS_REFERENCE_C_HZ,
  HARMONICS_WARMUP_BEATS,
  type HarmonicSessionStats,
  type HarmonicsOperationalState,
  type HarmonicsPersonalRecords,
  type HarmonicsProvenance
} from '../../../services/harmonicsDsp';
import type { DiagnosticsMetrics, TuningSystem } from '../../../types';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import { CgsaSeparationPanel } from '../research/ResearchTelemetryStrips';
import { useCalmSnapshot } from '../../../hooks/useCalmReadout';

export interface HarmonicsEmpiricalCopy {
  temperamentLabel: string;
  dominant: string;
  consonance: string;
  lock: string;
  balance: string;
  root: string;
  artifacts: string;
  histTitle: string;
  timeTitle: string;
  devPrefix: string;
  devFallback: string;
  devFlat: string;
  devPure: string;
  devSharp: string;
  inTuneBadge: string;
  artifactTag: string;
  standbyHint: string;
  staleHint: string;
  sqiBanner: string;
  rigidBanner: (rmssd: number, unisonPct: number) => string;
  audioOn: string;
  audioOff: string;
  pluckLabel: string;
  pacerStart: string;
  pacerStop: string;
  pacerStudio: string;
  statePrefix: Record<HarmonicsOperationalState, string>;
  tierLabel: [string, string, string];
  tooltips: {
    dominant: string;
    consonance: string;
    lock: string;
    balance: string;
    root: string;
    artifacts: string;
  };
  warmupCue: (nValid: number) => string;
}

export interface HarmonicsEmpiricalBentoProps {
  id: string;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  tuning: TuningSystem;
  tuningOptions: ReadonlyArray<{ id: TuningSystem; label: string }>;
  onSetTuningSystem: (s: TuningSystem) => void;
  isFrozen: boolean;
  onToggleFreeze: () => void;
  linkedPacerActive: boolean;
  canControlPacer: boolean;
  onToggleLinkedPacer: () => void;
  onOpenBreathPacer?: () => void;
  isAudioActive: boolean;
  isMasterMuted: boolean;
  onToggleAudio: () => void;
  audioNotice: string | null;
  onDismissAudioNotice: () => void;
  volume: number;
  onChangeVolume: (v: number) => void;
  pluckOn: boolean;
  onTogglePluck: () => void;
  stats: HarmonicSessionStats;
  provenance: HarmonicsProvenance;
  opState: HarmonicsOperationalState;
  isSettled: boolean;
  accentColor: string;
  tier: 0 | 1 | 2;
  rootInfo: { ready: boolean; hz: number; note: string; raw: number };
  records: HarmonicsPersonalRecords;
  hasAnyRecord: boolean;
  onClearRecords: () => void;
  onResetSession: () => void;
  copy: HarmonicsEmpiricalCopy;
  drawInterferometer: (ctx: CanvasDrawContext) => void;
  drawHistogram: (ctx: CanvasDrawContext) => void;
  handleHistPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  handleHistPointerLeave: () => void;
  diagnostics?: DiagnosticsMetrics;
}

export const HarmonicsEmpiricalBento: React.FC<HarmonicsEmpiricalBentoProps> = (props) => {
  const { isDarkMode, isHidden, isPowered, stats, provenance, opState, isSettled, copy, rootInfo, records } = props;
  const subtleText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strongText = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const cardSurface = isDarkMode ? 'bg-slate-900/45 border-slate-800' : 'bg-slate-50/90 border-slate-200';
  // One beat with its name, its cents and its marker, all taken over on the tick
  const last = useCalmSnapshot(stats.last);
  const dev = last && !last.isArtifact ? last.deviation : 0;

  return (
    <div className="space-y-4 min-w-0">
      {provenance.signalNoisy && stats.n > 0 && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode ? 'border-amber-500/45 bg-amber-950/35 text-amber-200' : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1 font-medium leading-snug break-words">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>{copy.sqiBanner}</span>
          </span>
          <span className="font-mono text-[10px] shrink-0">
            {provenance.effectiveArtifactRate > 0 ? `${Math.round(provenance.effectiveArtifactRate * 100)}% artifacts` : 'Epoch gated'}
          </span>
        </div>
      )}

      {props.audioNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode ? 'border-amber-500/40 bg-amber-950/25 text-amber-200' : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="leading-snug break-words">{props.audioNotice}</span>
          <button type="button" onClick={props.onDismissAudioNotice} className={`text-[10px] font-mono shrink-0 hover:underline ${subtleText}`}>
            Dismiss
          </button>
        </div>
      )}

      <ModuleActionStrip
        left={
          <>
            <label className={`text-xs shrink-0 ${subtleText}`} htmlFor={`${props.id}-tuning`}>
              {copy.temperamentLabel}
            </label>
            <select
              id={`${props.id}-tuning`}
              value={props.tuning}
              onChange={e => props.onSetTuningSystem(e.target.value as TuningSystem)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-mono max-w-full min-w-0 ${
                isDarkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
              }`}
            >
              {props.tuningOptions.map(opt => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ActionToggleButton
              active={props.isFrozen}
              onClick={props.onToggleFreeze}
              icon={props.isFrozen ? <Play size={11} /> : <Pause size={11} />}
              label={props.isFrozen ? 'Resume' : 'Freeze'}
              accent="amber"
              isDarkMode={isDarkMode}
            />
          </>
        }
        right={
          <>
            {props.canControlPacer && (
              <ActionToggleButton
                active={props.linkedPacerActive}
                onClick={props.onToggleLinkedPacer}
                icon={<Wind size={12} />}
                label={props.linkedPacerActive ? copy.pacerStop : copy.pacerStart}
                accent="violet"
                isDarkMode={isDarkMode}
                title="Links directly to the app's single central Breath Pacer"
              />
            )}
            {props.onOpenBreathPacer && (
              <ActionToggleButton
                active={false}
                onClick={props.onOpenBreathPacer}
                label={copy.pacerStudio}
                accent="violet"
                isDarkMode={isDarkMode}
              />
            )}
            <ActionToggleButton
              active={props.isAudioActive}
              onClick={props.onToggleAudio}
              icon={props.isAudioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
              label={props.isAudioActive ? copy.audioOn : copy.audioOff}
              accent="emerald"
              isDarkMode={isDarkMode}
              title={
                props.isMasterMuted
                  ? 'Global app audio is muted — unmute master audio first'
                  : props.isAudioActive
                    ? 'Stop harmonic drone and suspend audio'
                    : 'Opt-in harmonic drone tuned to your heartbeat'
              }
            />
          </>
        }
      />

      {props.isAudioActive && (
        <div className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${cardSurface}`}>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className={subtleText}>Drone gain (x master)</span>
            <input
              type="range"
              min={0}
              max={0.8}
              step={0.01}
              value={props.volume}
              onChange={e => props.onChangeVolume(parseFloat(e.target.value))}
              aria-label="Drone volume"
              className="w-24 accent-emerald-500 cursor-pointer"
            />
            <span className={`tabular-nums ${strongText}`}>{Math.round((props.volume / 0.8) * 100)}%</span>
          </div>
          <label className={`flex items-center gap-1.5 cursor-pointer select-none ${strongText}`}>
            <input
              type="checkbox"
              checked={props.pluckOn}
              onChange={props.onTogglePluck}
              className="accent-emerald-500"
            />
            <span>{copy.pluckLabel}</span>
          </label>
        </div>
      )}

      {opState === 'WARMUP' && (
        <div className={`rounded-lg border px-3 py-2 space-y-1.5 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={`font-medium leading-snug break-words ${strongText}`}>{copy.warmupCue(stats.nValid)}</span>
            <span className={`font-mono tabular-nums text-[10px] shrink-0 ${subtleText}`}>
              {stats.nValid} / {HARMONICS_WARMUP_BEATS} beats
            </span>
          </div>
          <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="h-full bg-sky-500 transition-all duration-500" style={{ width: `${Math.max(8, stats.warmupPct)}%` }} />
          </div>
        </div>
      )}

      <div className={`h-56 w-full rounded-lg border overflow-hidden relative ${isDarkMode ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50'}`}>
        <CanvasStage
          onDraw={props.drawInterferometer}
          mode="continuous"
          isMinimized={isHidden}
          isPowered={isPowered}
          maxFps={60}
          ariaLabel="Lissajous phase orbit of the dominant heartbeat interval"
        />
        {(opState === 'STANDBY' || opState === 'STALE') && (
          <div className="absolute inset-0 flex items-center justify-center px-4 text-center pointer-events-none">
            <span
              className={`text-xs font-mono px-2.5 py-1 rounded-md border ${
                isDarkMode ? 'bg-slate-950/80 border-slate-800 text-slate-400' : 'bg-white/90 border-slate-200 text-slate-600'
              }`}
            >
              {opState === 'STALE' ? copy.staleHint : copy.standbyHint}
            </span>
          </div>
        )}
        {props.isFrozen && (
          <div className="absolute top-2 right-2 pointer-events-none">
            <span
              className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                isDarkMode ? 'bg-amber-950/80 border-amber-500/40 text-amber-300' : 'bg-amber-50 border-amber-400 text-amber-800'
              }`}
            >
              Paused
            </span>
          </div>
        )}
      </div>

      {stats.isRigidFlatRr && provenance.isFresh && !provenance.signalNoisy && (
        <div
          role="status"
          className={`rounded-lg border px-3 py-2 text-[11px] font-mono leading-relaxed break-words ${
            isDarkMode ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          {copy.rigidBanner(stats.effectiveRmssd ?? 0, stats.unisonPct)}
        </div>
      )}

      <div className={`rounded-lg border p-3 ${cardSurface}`}>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] font-mono mb-2 min-w-0">
          <span className={`leading-snug break-words ${subtleText}`}>
            {`${copy.devPrefix} ${last && !last.isArtifact ? last.degree.name : copy.devFallback}`}
          </span>
          <span className={`font-semibold tabular-nums shrink-0 ${strongText}`}>
            {!last || !provenance.isFresh
              ? '--'
              : last.isArtifact
                ? copy.artifactTag
                : `${dev >= 0 ? '+' : ''}${dev.toFixed(1)} c`}
            {last && !last.isArtifact && provenance.isFresh && Math.abs(dev) <= HARMONICS_LOCK_CENTS ? ` · ${copy.inTuneBadge}` : ''}
          </span>
        </div>
        <div className={`relative h-2 rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
          <div className="absolute top-0 bottom-0 bg-emerald-500/25 rounded" style={{ left: '40%', width: '20%' }} />
          <div className={`absolute top-0 bottom-0 left-1/2 w-px ${isDarkMode ? 'bg-slate-400/70' : 'bg-slate-500/70'}`} />
          {last && !last.isArtifact && provenance.isFresh && (
            <div
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full border-2 ${
                isDarkMode ? 'border-white' : 'border-slate-900'
              }`}
              style={{
                left: `${50 + Math.max(-50, Math.min(50, dev))}%`,
                backgroundColor: props.accentColor,
                transition: 'left 550ms ease-out, background-color 800ms ease'
              }}
            />
          )}
        </div>
        <div className={`flex justify-between text-[10px] font-mono mt-1 ${subtleText}`}>
          <span>{copy.devFlat}</span>
          <span>{copy.devPure}</span>
          <span>{copy.devSharp}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
        <MetricReadout
          label={copy.dominant}
          value={isSettled && stats.dominant ? stats.dominant.name : '--'}
          sublabel={
            isSettled && stats.dominant
              ? `${stats.dominant.cents.toFixed(0)} c · ${stats.dominant.ratioPair[0]}:${stats.dominant.ratioPair[1]}`
              : opState === 'WARMUP'
                ? `Warming up (${stats.nValid}/${HARMONICS_WARMUP_BEATS})`
                : copy.statePrefix[opState]
          }
          provenance={provenance.temperamentProvenance}
          tooltip={copy.tooltips.dominant}
          accentColor={isSettled ? props.accentColor : undefined}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.consonance}
          value={isSettled && !provenance.signalNoisy ? stats.consonance.toFixed(0) : '--'}
          unit={isSettled && !provenance.signalNoisy ? '%' : undefined}
          sublabel={
            !isSettled
              ? opState === 'WARMUP'
                ? `Calibrating (${stats.nValid}/${HARMONICS_WARMUP_BEATS})`
                : copy.statePrefix[opState]
              : provenance.signalNoisy
                ? 'Paused (SQI gate)'
                : stats.isRigidFlatRr
                  ? copy.statePrefix.RIGID_FLAT_RR
                  : copy.tierLabel[props.tier]
          }
          provenance={provenance.consonanceProvenance}
          tooltip={copy.tooltips.consonance}
          accentColor={isSettled ? props.accentColor : undefined}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.lock}
          value={isSettled && !provenance.signalNoisy ? stats.lockPct.toFixed(0) : '--'}
          unit={isSettled && !provenance.signalNoisy ? '%' : undefined}
          sublabel={
            !isSettled
              ? opState === 'WARMUP'
                ? `${stats.nValid} clean beats`
                : copy.statePrefix[opState]
              : provenance.signalNoisy
                ? 'Paused (SQI gate)'
                : stats.isRigidFlatRr
                  ? `Flat RR (RMSSD ${(stats.effectiveRmssd ?? 0).toFixed(0)} ms)`
                  : `${stats.nValid} beats · streak ${stats.currentPureLockStreakBeats}`
          }
          provenance={provenance.consonanceProvenance}
          tooltip={copy.tooltips.lock}
          accentColor={stats.isRigidFlatRr ? (isDarkMode ? '#f59e0b' : '#d97706') : undefined}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.balance}
          value={isSettled && stats.movedCount > 0 ? `${stats.slowPct.toFixed(0)} / ${stats.speedPct.toFixed(0)}` : '--'}
          unit={isSettled && stats.movedCount > 0 ? '%' : undefined}
          sublabel="lengthened / shortened"
          provenance={provenance.rrProvenance}
          tooltip={copy.tooltips.balance}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.root}
          value={!rootInfo.ready || !provenance.isFresh ? '--' : rootInfo.hz.toFixed(1)}
          unit={!rootInfo.ready || !provenance.isFresh ? undefined : 'Hz'}
          sublabel={!rootInfo.ready ? `C4 = ${HARMONICS_REFERENCE_C_HZ} Hz reference` : `${rootInfo.note} · raw ${rootInfo.raw.toFixed(1)} Hz`}
          provenance={provenance.temperamentProvenance}
          tooltip={copy.tooltips.root}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.artifacts}
          value={stats.n === 0 ? '--' : String(stats.artifacts)}
          sublabel={`ratio > 1.3 (${HARMONICS_ARTIFACT_CENTS} c) excluded`}
          provenance={provenance.rrProvenance}
          tooltip={copy.tooltips.artifacts}
          isDarkMode={isDarkMode}
        />
      </div>

      <div className={`rounded-lg border p-3 space-y-3 ${cardSurface}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <span className={`text-[11px] font-mono leading-snug break-words ${subtleText}`}>{copy.histTitle}</span>
          <button
            type="button"
            onClick={props.onResetSession}
            className={`inline-flex items-center gap-1 text-[11px] font-mono shrink-0 transition-colors ${
              isDarkMode ? 'text-slate-400 hover:text-slate-100' : 'text-slate-600 hover:text-slate-950'
            }`}
            title="Clear session history"
          >
            <RotateCcw size={12} /> Reset
          </button>
        </div>

        <div
          className={`h-32 w-full rounded border overflow-hidden cursor-crosshair ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}
          onPointerMove={props.handleHistPointerMove}
          onPointerLeave={props.handleHistPointerLeave}
        >
          <CanvasStage
            onDraw={props.drawHistogram}
            mode="continuous"
            maxFps={60}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Distribution of beat-to-beat intervals in cents with temperament degrees"
          />
        </div>

        <div>
          <div className={`text-[11px] font-mono mb-1.5 ${subtleText}`}>{copy.timeTitle}</div>
          {stats.occupancyList.length === 0 ? (
            <div className={`text-[11px] font-mono ${subtleText}`}>--</div>
          ) : (
            <div className="space-y-1.5">
              {stats.occupancyList.map(o => (
                <div key={o.name} className="flex flex-wrap sm:flex-nowrap items-center gap-2 text-[11px] font-mono min-w-0">
                  <span className={`min-w-[8rem] leading-snug break-words ${strongText}`}>{o.name}</span>
                  <div className={`flex-1 min-w-[4rem] h-1.5 rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                    <div
                      className={`h-full rounded-full ${isDarkMode ? 'bg-emerald-500/75' : 'bg-emerald-600/80'}`}
                      style={{ width: `${o.pct}%`, transition: 'width 650ms ease-out' }}
                    />
                  </div>
                  <span className={`w-10 text-right tabular-nums shrink-0 ${subtleText}`}>{o.pct.toFixed(0)}%</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div
          className={`pt-2.5 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${
            isDarkMode ? 'border-slate-800/80' : 'border-slate-200/90'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            <span className={`inline-flex items-center gap-1 font-medium ${strongText}`}>
              <Award size={12} className={isDarkMode ? 'text-amber-400' : 'text-amber-600'} />
              <span>Hardware Records</span>
            </span>
            {props.hasAnyRecord ? (
              <>
                <span className={subtleText}>
                  Best Consonance: <strong className={`tabular-nums ${strongText}`}>{records.bestConsonancePct}%</strong>
                </span>
                <span className={subtleText}>
                  Lock Streak: <strong className={`tabular-nums ${strongText}`}>{records.longestPureLockBeats} beats</strong>
                </span>
                <span className={subtleText}>
                  Clean Total: <strong className={`tabular-nums ${strongText}`}>{records.totalCleanBeats}</strong>
                </span>
              </>
            ) : (
              <span className={subtleText}>
                {provenance.isHardwareVerified ? 'Recording after 16 clean non-rigid beats' : 'Connect live sensor to record hardware bests'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded border ${
                provenance.isHardwareVerified
                  ? isDarkMode
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : 'border-emerald-500/50 bg-emerald-50 text-emerald-800'
                  : isDarkMode
                    ? 'border-slate-700 bg-slate-900 text-slate-400'
                    : 'border-slate-300 bg-white text-slate-600'
              }`}
            >
              {provenance.isSimulating ? 'Demo · Unsaved' : provenance.isHardwareVerified ? 'Live Hardware' : 'Hardware Only'}
            </span>
            {props.hasAnyRecord && (
              <button
                type="button"
                onClick={props.onClearRecords}
                className={`text-[10px] hover:underline ${subtleText}`}
                title="Clear stored hardware-only personal harmonic records"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Coarse-Graining Spectral Analysis (CGSA) stays strictly in Empirical mode */}
      {props.diagnostics && <CgsaSeparationPanel metrics={props.diagnostics} />}

      <DualLensPanel
        laymanTitle="Is your heart stepping in tune?"
        laymanBody="Each heartbeat is a little longer or shorter than the one before. We treat that step like a musical interval. Small, smooth steps land close to pure notes; jerky steps land between notes."
        laymanTakeaway="Slow, even breathing usually makes the steps smoother and the sound sweeter."
        classicalTitle="Beat-to-Beat RR Ratio in Cents"
        classicalBody="Each pair of consecutive artifact-cleaned RR intervals gives a signed ratio RR_n/RR_{n-1} in cents (+ = deceleration). Its magnitude is mapped to the nearest degree of the selected temperament. At rest the ratio lives within about +/-150 c, so unison, minor and major seconds dominate. Ratios above 1.3:1 are flagged as missed or ectopic beats instead of being scored as perfect intervals. Consonance is a 16-beat EMA of degree weight x tuning precision, and personal records persist strictly on live verified hardware during non-rigid, clean-SQI epochs."
        classicalFormula="delta_c = 1200 * log2(RR_n / RR_{n-1})  |  f_root = 256 * HR(Hz), snapped to C4 = 256 Hz temperament"
        frontierTitle="Autonomic Phase-Ratio Consonance"
        frontierBody="Treats the cardiac cycle as an oscillator whose successive periods trace closed, low-integer Lissajous orbits when autonomic coupling is stable, and open, drifting orbits when it is not. The temperament acts as the lattice of attractors, while the rigidity guard distinguishes collapsed 1:1 sympathetic lock from healthy harmonic phase coupling."
        frontierCitation="Harmonic ratio analysis · Just intonation, Pythagorean, meantone, Werckmeister III, 12-TET and 19-EDO lattices"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
