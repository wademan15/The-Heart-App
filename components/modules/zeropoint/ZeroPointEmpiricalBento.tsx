import React from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  Bell,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wind,
  Zap
} from 'lucide-react';
import { CanvasDrawContext, CanvasStage } from '../../shared/CanvasStage';
import { DualLensPanel, MetricProvenance, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import {
  ZP_LOCK_ENTER,
  ZP_WARMUP_BEATS,
  isInBentovRestBand,
  type ZeroPointEvaluation,
  type ZeroPointPersonalRecords,
  type ZeroPointProvenance,
  type ZeroPointSessionSummary
} from '../../../services/zeropointDsp';
import type { ZeroPointAudioPrefs } from './ZeroPointIntuitiveBento';
import { readableInk } from '../../../services/themeRuntime';

export type ZeroPointViewMode = 'FOCUS' | 'LAB';

export interface ZeroPointEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  viewMode: ZeroPointViewMode;
  onChangeViewMode: (vm: ZeroPointViewMode) => void;
  provenance: ZeroPointProvenance;
  evalState: ZeroPointEvaluation;
  stateBadge: { label: string; cls: string; accent: string };
  manualRefraction: number | null;
  onChangeManualRefraction: (v: number | null) => void;
  streakSec: number;
  bestDisplayStreak: number;
  fmtDuration: (sec: number) => string;
  canControlPacer: boolean;
  linkedPacerRunning: boolean;
  bridgePhaseLabel?: string;
  hasOpenBreathPacer: boolean;
  onToggleLinkedPacer: () => void;
  showAudioDrawer: boolean;
  onToggleAudioDrawer: () => void;
  audioPrefs: ZeroPointAudioPrefs;
  activeAudioCount: number;
  isMasterMuted: boolean;
  onUpdateAudioPrefs: (patch: Partial<ZeroPointAudioPrefs>) => void;
  onSilenceAllAudio: () => void;
  onPreviewChime: () => void;
  onPreviewVoice: () => void;
  isFrozen: boolean;
  onToggleFreeze: () => void;
  cueNotice: { title: string; detail: string; tone: 'amber' | 'teal' | 'slate' } | null;
  onDismissCueNotice: () => void;
  onDrawHero: (frame: CanvasDrawContext) => void;
  onDrawTrend: (frame: CanvasDrawContext) => void;
  onDrawSpectrum: (frame: CanvasDrawContext) => void;
  onDrawEcgGate: (frame: CanvasDrawContext) => void;
  onTrendPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onTrendPointerLeave: () => void;
  mechStats: { hasAcc: boolean; restPointsPerSec: number; peakFreqHz: number; purity: number; bandAmplitudeMg: number };
  sessionSummary: ZeroPointSessionSummary;
  displayNumericReady: boolean;
  ecgReadoutProvenance: MetricProvenance;
  exploratoryOrModelProvenance: MetricProvenance;
  hasEcgBuffer: boolean;
  phaseLabel: string;
  records: ZeroPointPersonalRecords;
  onResetRecords: () => void;
  pal: {
    bgCard: string;
    bgCanvas: string;
    heading: string;
    muted: string;
    gold: string;
    teal: string;
    sky: string;
  };
}

export const ZeroPointEmpiricalBento: React.FC<ZeroPointEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  viewMode,
  onChangeViewMode,
  provenance,
  evalState,
  stateBadge,
  manualRefraction,
  onChangeManualRefraction,
  streakSec,
  bestDisplayStreak,
  fmtDuration,
  canControlPacer,
  linkedPacerRunning,
  bridgePhaseLabel,
  hasOpenBreathPacer,
  onToggleLinkedPacer,
  showAudioDrawer,
  onToggleAudioDrawer,
  audioPrefs,
  activeAudioCount,
  isMasterMuted,
  onUpdateAudioPrefs,
  onSilenceAllAudio,
  onPreviewChime,
  onPreviewVoice,
  isFrozen,
  onToggleFreeze,
  cueNotice,
  onDismissCueNotice,
  onDrawHero,
  onDrawTrend,
  onDrawSpectrum,
  onDrawEcgGate,
  onTrendPointerMove,
  onTrendPointerLeave,
  mechStats,
  sessionSummary,
  displayNumericReady,
  ecgReadoutProvenance,
  exploratoryOrModelProvenance,
  hasEcgBuffer,
  phaseLabel,
  records,
  onResetRecords,
  pal
}) => (
  <div className="flex flex-col gap-3.5 min-w-0">
    {provenance.sourceMode === 'RR_ONLY_UNSUPPORTED' && (
      <div role="status" className={`px-3 py-2 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${isDarkMode ? 'bg-amber-950/35 border-amber-500/45 text-amber-200' : 'bg-amber-50 border-amber-400 text-amber-900'}`}>
        <span className="flex items-start gap-2 min-w-0">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span className="leading-snug break-words">
            Raw 130 Hz PMD ECG required (Polar H10) - standard BLE HRS straps send beat-to-beat RR intervals without diastolic TP-segment voltage.
          </span>
        </span>
        <span className="font-mono text-[10px] shrink-0">RR-Only BLE HRS</span>
      </div>
    )}

    {provenance.sourceMode === 'DEMO_SIMULATOR' && (
      <div role="status" className={`px-3 py-2 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${isDarkMode ? 'bg-sky-950/30 border-sky-500/40 text-sky-200' : 'bg-sky-50 border-sky-300 text-sky-900'}`}>
        <span className="leading-snug break-words">
          Demo Mode (McSharry-Clifford 130 Hz ODE Simulator) - telemetry is marked Model and personal records are not persisted to local storage.
        </span>
        <span className="font-mono text-[10px] shrink-0">Simulated · Model</span>
      </div>
    )}

    {provenance.sourceMode === 'LIVE_PMD_ECG_ONLY' && (
      <div role="status" className={`px-3 py-2 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${isDarkMode ? 'bg-slate-900/70 border-cyan-500/35 text-cyan-200' : 'bg-cyan-50 border-cyan-300 text-cyan-900'}`}>
        <span className="leading-snug break-words">
          Polar H10 PMD ECG live (ACC inactive) - TP-segment electrical stillness is measured; mechanical stillness awaits 3-axis ACC.
        </span>
        <span className="font-mono text-[10px] shrink-0">ECG Only</span>
      </div>
    )}

    {provenance.sourceMode === 'DISCONNECTED' && (
      <div role="status" className={`px-3 py-2 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${isDarkMode ? 'bg-slate-900/60 border-slate-700 text-slate-300' : 'bg-slate-100 border-slate-300 text-slate-700'}`}>
        <span className="leading-snug break-words">
          Sensor disconnected - connect Polar H10 PMD (130 Hz ECG + 200 Hz ACC) for measured diastolic stillness, or open Lab Inspector for Sandbox Preview.
        </span>
        <span className="font-mono text-[10px] shrink-0">Standby</span>
      </div>
    )}

    {provenance.isSqiGated && manualRefraction === null && (
      <div role="status" className={`px-3 py-2 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${isDarkMode ? 'bg-amber-950/35 border-amber-500/45 text-amber-200' : 'bg-amber-50 border-amber-400 text-amber-900'}`}>
        <span className="flex items-start gap-2 min-w-0">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span className="font-medium leading-snug break-words">
            SQI gate active (&gt;20% beat artifacts or rejected epoch) - stillness streaks, lock chimes &amp; PR recording paused.
          </span>
        </span>
        <span className="font-mono text-[10px] shrink-0">
          {provenance.artifactPct > 0 ? `${provenance.artifactPct}% artifacts` : 'Epoch gated'}
        </span>
      </div>
    )}

    <ModuleActionStrip
      left={
        <div className="flex flex-wrap items-center gap-2">
          <ActionSegmentedControl
            ariaLabel="Zero-Point instrument view mode"
            value={viewMode}
            onChange={onChangeViewMode}
            accent="amber"
            isDarkMode={isDarkMode}
            options={[
              { value: 'FOCUS', label: 'Focus' },
              { value: 'LAB', label: 'Lab Inspector' }
            ]}
          />
          <span className={`inline-flex items-center px-2 py-1 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap ${stateBadge.cls}`}>
            {stateBadge.label}
          </span>
          {manualRefraction !== null && (
            <span className={`inline-flex items-center px-2 py-1 rounded-md border text-[10px] font-mono whitespace-nowrap ${isDarkMode ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300' : 'bg-cyan-50 border-cyan-400 text-cyan-800'}`}>
              Sandbox Preview
            </span>
          )}
          {(streakSec > 0 || bestDisplayStreak > 0) && (
            <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums whitespace-nowrap ${streakSec > 0 ? (isDarkMode ? 'bg-amber-500/15 border-amber-500/40 text-amber-300' : 'bg-amber-50 border-amber-400 text-amber-800') : (isDarkMode ? 'bg-slate-900/50 border-slate-800 text-slate-400' : 'bg-slate-100 border-slate-200 text-slate-700')}`}>
              <Award size={11} />
              <span>{streakSec > 0 ? `Locked ${fmtDuration(streakSec)}` : `Best Lock ${fmtDuration(bestDisplayStreak)}`}</span>
            </span>
          )}
        </div>
      }
      right={
        <div className="flex flex-wrap items-center gap-1.5">
          {(canControlPacer || linkedPacerRunning || hasOpenBreathPacer) && (
            <ActionToggleButton
              active={linkedPacerRunning}
              onClick={onToggleLinkedPacer}
              icon={linkedPacerRunning ? <Square size={10} /> : <Wind size={11} />}
              label={linkedPacerRunning ? (bridgePhaseLabel ? `Pacer · ${bridgePhaseLabel}` : 'Stop Pacer') : 'Exhale Pacer 5.5/m'}
              accent="violet"
              isDarkMode={isDarkMode}
            />
          )}
          <ActionToggleButton
            active={showAudioDrawer || activeAudioCount > 0}
            onClick={onToggleAudioDrawer}
            icon={isMasterMuted || activeAudioCount === 0 ? <VolumeX size={11} /> : <Volume2 size={11} />}
            label={isMasterMuted ? 'Audio (Muted)' : activeAudioCount > 0 ? `Audio (${activeAudioCount})` : 'Audio'}
            accent="amber"
            isDarkMode={isDarkMode}
          />
          <ActionToggleButton
            active={isFrozen}
            onClick={onToggleFreeze}
            icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
            label={isFrozen ? 'Resume' : 'Freeze'}
            accent="cyan"
            isDarkMode={isDarkMode}
          />
        </div>
      }
    />

    {cueNotice && (
      <div role="status" aria-live="polite" className={`px-3 py-2 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${cueNotice.tone === 'amber' ? (isDarkMode ? 'bg-amber-950/30 border-amber-500/40 text-amber-200' : 'bg-amber-50 border-amber-400 text-amber-900') : (isDarkMode ? 'bg-slate-900/70 border-slate-700 text-slate-200' : 'bg-slate-50 border-slate-300 text-slate-800')}`}>
        <span className="leading-snug break-words"><strong className="font-semibold">{cueNotice.title}</strong> · {cueNotice.detail}</span>
        <button type="button" onClick={onDismissCueNotice} className="text-[10px] font-mono underline shrink-0">Dismiss</button>
      </div>
    )}

    {showAudioDrawer && (
      <div className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] ${pal.bgCard}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col min-w-0">
            <span className={`font-semibold ${pal.heading}`}>Opt-In Biofeedback Audio Layers</span>
            <span className={`text-[10px] leading-snug ${pal.muted}`}>All layers start silent on load and respect global app mute unconditionally.</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {activeAudioCount > 0 && (
              <button type="button" onClick={onSilenceAllAudio} className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] ${isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'}`}>
                <VolumeX size={11} /> Silence All
              </button>
            )}
            <button type="button" onClick={onToggleAudioDrawer} className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] ${isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'}`}>
              Done
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {[
            { key: 'stillnessDrone' as const, title: '108 Hz Stillness Drone', desc: 'Softens as diastolic stillness locks.', label: audioPrefs.stillnessDrone ? 'Stop' : 'Start', onPreview: () => onUpdateAudioPrefs({ stillnessDrone: !audioPrefs.stillnessDrone }) },
            { key: 'lockChime' as const, title: '528 Hz Lock Chime', desc: `Plays crystal chime >= ${ZP_LOCK_ENTER}%.`, label: 'Hear', onPreview: onPreviewChime },
            { key: 'spokenCues' as const, title: 'Voice Callouts', desc: 'Announces lock onset & milestones.', label: 'Hear', onPreview: onPreviewVoice }
          ].map(item => (
            <div key={item.key} className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 min-w-0 ${isDarkMode ? 'border-slate-800 bg-slate-950/50' : 'border-slate-200 bg-slate-50'}`}>
              <label className="flex items-start gap-2 cursor-pointer min-w-0">
                <input type="checkbox" checked={audioPrefs[item.key]} onChange={e => onUpdateAudioPrefs({ [item.key]: e.target.checked })} className="mt-0.5 accent-amber-500 shrink-0" />
                <span className="flex flex-col min-w-0">
                  <span className={`font-semibold leading-snug ${pal.heading}`}>{item.title}</span>
                  <span className={`text-[10px] leading-snug ${pal.muted}`}>{item.desc}</span>
                </span>
              </label>
              <button type="button" onClick={item.onPreview} className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-mono shrink-0 ${isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'}`}>
                {item.key === 'lockChime' ? <Bell size={10} /> : <Headphones size={10} />}
                {item.label}
              </button>
            </div>
          ))}
        </div>
      </div>
    )}

    {evalState.isWarmingUp && provenance.canMeasureEcg && (
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className={`font-medium ${pal.heading}`}>Sampling consecutive R-peaks for TP-segment baseline · {evalState.warmupBeatsRemaining} beats remaining</span>
          <span className={`font-mono tabular-nums text-[10px] ${pal.muted}`}>{ZP_WARMUP_BEATS - evalState.warmupBeatsRemaining} / {ZP_WARMUP_BEATS} beats</span>
        </div>
        <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
          <div className="h-full bg-amber-500 transition-all duration-300" style={{ width: `${Math.max(8, Math.round(evalState.warmupProgress * 100))}%` }} />
        </div>
      </div>
    )}

    <div className={`w-full h-56 sm:h-60 rounded-xl border overflow-hidden max-sm:order-[-20] ${pal.bgCanvas}`}>
      <CanvasStage mode="continuous" maxFps={60} onDraw={onDrawHero} isMinimized={isHidden} isPowered={isPowered} ariaLabel="Superfluid 60 fps diastolic zero-point stillness well and Bentov mechanical rest-point visualizer" />
    </div>

    <div className={`rounded-xl border p-2.5 flex flex-col gap-1.5 ${pal.bgCard}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px]">
        <span className={`font-medium ${pal.heading}`}>Diastolic Stillness &amp; TP Floor History (90 s)</span>
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums">
          <span style={{ color: readableInk(pal.gold) }}>Composite</span>
          <span style={{ color: readableInk(pal.teal) }}>TP Quiet</span>
          {mechStats.hasAcc && <span className={pal.muted}>ACC</span>}
          {sessionSummary.validCount > 0 && <span className={pal.muted}>Lock {Math.round(sessionSummary.timeInLockPct)}%</span>}
          {isFrozen && <span style={{ color: pal.gold }}>Frozen</span>}
        </div>
      </div>
      <div className="w-full h-24 cursor-crosshair" onPointerMove={onTrendPointerMove} onPointerLeave={onTrendPointerLeave}>
        <CanvasStage mode="continuous" maxFps={60} onDraw={onDrawTrend} isMinimized={isHidden} isPowered={isPowered} ariaLabel="Rolling 90-second diastolic stillness history graph" />
      </div>
    </div>

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
      <MetricReadout
        label="Composite Stillness"
        value={!displayNumericReady ? '--' : Math.round(evalState.vacuumScore)}
        unit={!displayNumericReady ? undefined : '%'}
        sublabel={stateBadge.label}
        provenance={exploratoryOrModelProvenance}
        accentColor={stateBadge.accent}
        isDarkMode={isDarkMode}
      />
      <MetricReadout
        label="Diastolic Floor (TP RMS)"
        value={!displayNumericReady ? '--' : evalState.noiseUv.toFixed(1)}
        unit={!displayNumericReady ? undefined : 'uV'}
        sublabel={displayNumericReady ? `+${evalState.excessNoiseUv.toFixed(1)} uV over ${evalState.afeFloorUv.toFixed(0)} uV AFE floor` : 'Bazett TP-segment RMS'}
        provenance={ecgReadoutProvenance}
        isDarkMode={isDarkMode}
      />
      <MetricReadout
        label="Thoracic Rest Points"
        value={mechStats.hasAcc ? mechStats.restPointsPerSec.toFixed(1) : '--'}
        unit={mechStats.hasAcc ? '/s' : undefined}
        sublabel={mechStats.hasAcc ? `Peak ${mechStats.peakFreqHz.toFixed(2)} Hz · Purity ${Math.round(mechStats.purity)}%` : 'Awaiting thoracic ACC'}
        provenance={mechStats.hasAcc ? provenance.accProvenance : 'MODEL'}
        accentColor={mechStats.hasAcc && isInBentovRestBand(mechStats.restPointsPerSec) ? pal.gold : undefined}
        isDarkMode={isDarkMode}
      />
      <MetricReadout
        label="Diastole TP Window"
        value={displayNumericReady && evalState.diastoleMs > 0 ? evalState.diastoleMs : '--'}
        unit={displayNumericReady && evalState.diastoleMs > 0 ? 'ms' : undefined}
        sublabel={displayNumericReady && evalState.diastoleMs > 0 ? `${evalState.diastoleDutyPct.toFixed(0)}% of beat · Drift ${Math.round(evalState.refraction)}%` : `Gate ${phaseLabel}`}
        provenance={ecgReadoutProvenance}
        accentColor={stateBadge.accent}
        isDarkMode={isDarkMode}
      />
    </div>

    {viewMode === 'LAB' && (
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className={`rounded-xl border p-3 flex flex-col gap-2 min-w-0 ${pal.bgCard}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-semibold flex items-center gap-1.5 ${pal.heading}`}>
                <Activity size={12} style={{ color: pal.gold }} />
                <span>Thoracic ACC Narrowband Spectrum (4.5-9.5 Hz)</span>
              </span>
              <span className={`font-mono text-[10px] tabular-nums ${pal.muted}`}>
                {mechStats.hasAcc ? `${mechStats.bandAmplitudeMg.toFixed(2)} mG · 6.5-7.8 Hz band` : 'ACC Offline'}
              </span>
            </div>
            <div className={`w-full h-36 rounded-lg border overflow-hidden ${pal.bgCanvas}`}>
              <CanvasStage mode="continuous" maxFps={60} onDraw={onDrawSpectrum} isMinimized={isHidden} isPowered={isPowered} ariaLabel="Thoracic accelerometer narrowband spectrum across 4.5 to 9.5 Hz" />
            </div>
          </div>

          <div className={`rounded-xl border p-3 flex flex-col gap-2 min-w-0 ${pal.bgCard}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-semibold flex items-center gap-1.5 ${pal.heading}`}>
                <Zap size={12} style={{ color: hasEcgBuffer ? pal.sky : pal.teal }} />
                <span>{hasEcgBuffer ? '130 Hz PMD ECG & Shaded TP-Segment Gates (3 s)' : 'Thoracic ACC Oscillation & Rest Points (1.5 s)'}</span>
              </span>
              <span className={`font-mono text-[10px] tabular-nums ${pal.muted}`}>
                {hasEcgBuffer ? (displayNumericReady ? `${Math.round(evalState.liveBpm)} BPM · TP ${evalState.diastoleMs} ms` : 'Awaiting PMD ECG') : (mechStats.hasAcc ? `${mechStats.restPointsPerSec.toFixed(1)}/s turning points` : 'Awaiting ACC')}
              </span>
            </div>
            <div className={`w-full h-36 rounded-lg border overflow-hidden ${pal.bgCanvas}`}>
              <CanvasStage mode="continuous" maxFps={60} onDraw={onDrawEcgGate} isMinimized={isHidden} isPowered={isPowered} ariaLabel={hasEcgBuffer ? 'Live 3-second ECG trace with shaded Bazett diastolic TP-segment measurement gates' : 'Bandpassed thoracic acceleration trace with highlighted zero-velocity mechanical rest points'} />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className={`rounded-xl border p-3 flex flex-col gap-2.5 min-w-0 ${pal.bgCard}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-semibold flex items-center gap-1.5 ${pal.heading}`}>
                <SlidersHorizontal size={12} style={{ color: pal.gold }} />
                <span>Refraction Sandbox Preview</span>
              </span>
              {manualRefraction !== null ? (
                <button type="button" onClick={() => onChangeManualRefraction(null)} className={`inline-flex items-center gap-1 text-[11px] font-mono ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>
                  <RotateCcw size={11} /> Return to Live
                </button>
              ) : (
                <span className={`text-[10px] font-mono ${pal.muted}`}>Following live sensor</span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <input type="range" min={0} max={100} step={1} aria-label="Simulated refraction percentage" value={Math.round(evalState.refraction)} onChange={e => onChangeManualRefraction(parseFloat(e.target.value))} className="flex-1 accent-amber-500 cursor-pointer" />
              <span className={`font-mono text-xs tabular-nums shrink-0 ${pal.heading}`}>{Math.round(evalState.refraction)}% drift</span>
            </div>
          </div>

          <div className={`rounded-xl border p-3 flex flex-col gap-2.5 min-w-0 ${pal.bgCard}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-semibold flex items-center gap-1.5 ${pal.heading}`}>
                <ShieldCheck size={12} style={{ color: pal.teal }} />
                <span>Hardware Personal Records</span>
              </span>
              <div className="flex items-center gap-2">
                <span className={`font-mono text-[10px] ${provenance.canPersistRecords ? (isDarkMode ? 'text-emerald-400' : 'text-emerald-700') : pal.muted}`}>
                  {provenance.canPersistRecords ? 'Saving live Polar H10' : 'Live hardware only'}
                </span>
                {(records.bestStreakSec > 0 || records.totalLockedSec > 0) && (
                  <button type="button" onClick={onResetRecords} className={`inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border ${isDarkMode ? 'border-slate-700 text-slate-400' : 'border-slate-300 text-slate-600'}`}>
                    <Trash2 size={10} /> Reset
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
              <div className={`rounded-lg border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-950/50' : 'border-slate-200 bg-slate-50'}`}>
                <div className={`text-[9px] uppercase ${pal.muted}`}>Best Lock</div>
                <div className={`text-sm font-semibold ${pal.heading}`}>{records.bestStreakSec > 0 ? fmtDuration(records.bestStreakSec) : '--'}</div>
              </div>
              <div className={`rounded-lg border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-950/50' : 'border-slate-200 bg-slate-50'}`}>
                <div className={`text-[9px] uppercase ${pal.muted}`}>Total Lock</div>
                <div className={`text-sm font-semibold ${pal.heading}`}>{records.totalLockedSec > 0 ? fmtDuration(records.totalLockedSec) : '--'}</div>
              </div>
              <div className={`rounded-lg border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-950/50' : 'border-slate-200 bg-slate-50'}`}>
                <div className={`text-[9px] uppercase ${pal.muted}`}>Lowest Floor</div>
                <div className={`text-sm font-semibold ${pal.heading}`}>{records.lowestNoiseUv !== null ? `${records.lowestNoiseUv.toFixed(1)} uV` : '--'}</div>
              </div>
              <div className={`rounded-lg border p-2 ${isDarkMode ? 'border-slate-800 bg-slate-950/50' : 'border-slate-200 bg-slate-50'}`}>
                <div className={`text-[9px] uppercase ${pal.muted}`}>Max Diastole</div>
                <div className={`text-sm font-semibold ${pal.heading}`}>{records.longestDiastoleMs > 0 ? `${records.longestDiastoleMs} ms` : '--'}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    )}

    <DualLensPanel
      moduleId="zeropoint"
      classicalTitle="TP-Segment Electrical Stillness & Thoracic Turning Points"
      classicalBody="Combines linearly detrended, 50/60 Hz mains notch-filtered ventricular diastolic ECG RMS (rate-adapted Bazett TP-segment between T-wave end and next P-wave onset; Polar H10 AFE hardware floor ~8 uV) with 4.5-9.5 Hz thoracic accelerometer zero-velocity turning points. Residual diastolic microvolts distinguish thoracic EMG, strap electrode-skin contact noise, and ambient interference. Requires raw 130 Hz PMD ECG; standard BLE HRS straps do not carry ECG voltage."
      classicalFormula="Stillness = (100 - Drift_TP) * (100 - Noise_ACC) / 100 · QT = 390 * sqrt(RR) · Duty = TP / RR"
      frontierTitle="Bentov Mechanical Rest-Point & Isoelectric Ground State"
      frontierBody="In Itzhak Bentov's pendulum mechanics (Ch. 3), a pure ~7 Hz aortic standing wave brings the body-brain system to instantaneous zero velocity roughly 14 times per second at each turning point. Pairing diastolic electrical quietness with rhythmic mechanical rest points models the synchronous stillness window explored in contemplative biofeedback."
      frontierCitation="Bentov (1977) Ch. 3 · Oschman & Oschman (2015) Ground-State Stillness"
      isDarkMode={isDarkMode}
    />
  </div>
);
