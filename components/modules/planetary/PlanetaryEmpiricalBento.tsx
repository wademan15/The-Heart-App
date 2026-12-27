import React from 'react';
import {
  AlertTriangle,
  Drum,
  Headphones,
  Power,
  RotateCcw,
  Save,
  Square,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
  Waves,
  Wind
} from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout, type ScienceLens } from '../../shared/DualLensCard';
import { useChartColors } from '../../../hooks/useChartColors';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import {
  MAX_LOCK_HARMONIC,
  TUNER_WARMUP_BEATS,
  harmonicOrder,
  octaveFoldCarrier,
  type TunerLockRecords,
  type TunerOperationalEval,
  type TunerProvenance
} from '../../../services/tunerDsp';
import {
  DEFAULT_KICK_PRESETS,
  DEFAULT_REVERB_PRESETS,
  GENTLE_EARTH_PRESET,
  LATTICE_META,
  type HarmonicChannel,
  type KickConfig,
  type KickPreset,
  type LatticeType,
  type PlanetaryPreset,
  type ReverbConfig,
  type ReverbPreset
} from './planetaryTypes';
import {
  KickDesignerPanel,
  LatticeStackPanel,
  PrecisionSlider,
  ReverbDesignerPanel
} from './PlanetarySubPanels';

export interface PlanetaryLabRow {
  ch: HarmonicChannel;
  carrierHz: number;
  beatHz: number;
  routing: string;
  order: number;
  dev: number;
  qualPct: number;
  isWinner: boolean;
}

export interface PlanetaryEmpiricalBentoProps {
  earthStrip: React.ReactNode;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  lens: ScienceLens;
  viewMode: 'FOCUS' | 'LAB';
  onChangeViewMode: (m: 'FOCUS' | 'LAB') => void;
  activeTab: 'LATTICE' | 'KICK' | 'SPACE';
  onChangeActiveTab: (t: 'LATTICE' | 'KICK' | 'SPACE') => void;
  opEval: TunerOperationalEval;
  provenance: TunerProvenance;
  audioEnabled: boolean;
  masterMuted: boolean;
  audioNotice: string | null;
  onDismissAudioNotice: () => void;
  onToggleAudio: () => void;
  droneMuted: boolean;
  onToggleDroneMuted: () => void;
  kickMuted: boolean;
  onToggleKickMuted: () => void;
  fadeMinutes: 0 | 5 | 10 | 20;
  fadeRemainingMin: number | null;
  onChangeFadeMinutes: (m: 0 | 5 | 10 | 20) => void;
  presets: PlanetaryPreset[];
  activePresetId: string;
  onApplyPreset: (p: PlanetaryPreset) => void;
  showPresetSave: boolean;
  onTogglePresetSave: () => void;
  presetDraftName: string;
  onChangePresetDraftName: (v: string) => void;
  onSaveMasterPreset: () => void;
  onDeleteMasterPreset: (id: string) => void;
  isSimulatingBpm: boolean;
  onToggleSimulatingBpm: () => void;
  localBpm: number;
  onChangeLocalBpm: (bpm: number) => void;
  exciterBpm: number;
  exciterHz: number;
  rrDriven: boolean;
  validRrCount: number;
  cleanRrCount: number;
  sourceBadge: { label: string; cls: string };
  lockQualityPct: number;
  activeChannel: HarmonicChannel | null;
  qualityChannel: HarmonicChannel | null;
  selectedRing: HarmonicChannel | null;
  schumannRef: { score: number; bestLockType: string; targetFreq: number; deviationHz: number } | null;
  coachText: string;
  labChannelRows: PlanetaryLabRow[];
  linkedPacerRunning: boolean;
  linkedPacerRateBpm: number | null;
  linkedPacerPhaseLabel: string | null;
  validChestRespBpm: number | null;
  canControlUnifiedPacer: boolean;
  onStartUnifiedPacer: () => void;
  onStopUnifiedPacer: () => void;
  onOpenBreathPacer?: () => void;
  lockStreakSec: number;
  sessionBestStreakSec: number;
  records: TunerLockRecords;
  mostLockedChannel: HarmonicChannel | null;
  onResetRecords: () => void;
  drawLattice: (ctx: CanvasDrawContext) => void;
  drawExciterTrace: (ctx: CanvasDrawContext) => void;
  drawLabSpectrum: (ctx: CanvasDrawContext) => void;
  handleStageClick: (e: React.MouseEvent<HTMLDivElement>) => void;
  handleStageMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  handleStageLeave: () => void;
  handleTraceMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  handleTraceLeave: () => void;
  handleSpecMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  handleSpecLeave: () => void;
  selectedLattice: Exclude<LatticeType, 'HEART'>;
  onSelectLattice: (t: Exclude<LatticeType, 'HEART'>) => void;
  stackMutes: Record<string, boolean>;
  onToggleStackMute: (t: LatticeType) => void;
  volumes: Record<string, number>;
  mutes: Record<string, boolean>;
  binauralFreqs: Record<string, number>;
  binauralLocks: Record<string, boolean>;
  onVolumeChange: (chId: string, val: number) => void;
  onMuteToggle: (chId: string) => void;
  onBinauralChange: (t: LatticeType, val: number) => void;
  onToggleBinauralLock: (t: LatticeType) => void;
  kickConfig: KickConfig;
  onChangeKickConfig: (c: KickConfig) => void;
  onTestKick: () => void;
  kickPresets: KickPreset[];
  activeKickPresetId: string;
  onSelectKickPreset: (p: KickPreset) => void;
  onSaveKickPreset: (name: string) => void;
  onDeleteKickPreset: (id: string) => void;
  onToggleKickMuteFromPanel: () => void;
  reverbConfig: ReverbConfig;
  onChangeReverbConfig: (c: ReverbConfig) => void;
  reverbPresets: ReverbPreset[];
  activeReverbPresetId: string;
  onSelectReverbPreset: (p: ReverbPreset) => void;
  onSaveReverbPreset: (name: string) => void;
  onDeleteReverbPreset: (id: string) => void;
  attackTime: number;
  releaseTime: number;
  onAttackChange: (v: number) => void;
  onReleaseChange: (v: number) => void;
  isApertureActive: boolean;
  onToggleAperture: () => void;
  coherence: number;
  fmtDuration: (sec: number) => string;
}

export const PlanetaryEmpiricalBento: React.FC<PlanetaryEmpiricalBentoProps> = (props) => {
  const { isDarkMode, isHidden, isPowered, lens, opEval, provenance } = props;
  const chart = useChartColors();
  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const heading = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const lensLabel = lens === 'CLASSICAL' ? 'Empirical' : 'Frontier';

  return (
    <div className="space-y-3.5 min-w-0">
      {opEval.state === 'SQI_GATED' && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="inline-flex items-start gap-1.5 font-medium min-w-[min(210px,100%)] flex-1">
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
            <span className="leading-snug break-words">
              Signal quality gate active (&gt;20% beat artifacts or epoch rejected) — harmonic lock acquisition, voice gates, and PR recording paused until clean NN returns.
            </span>
          </span>
          <span className="font-mono text-[10px] shrink-0">
            {provenance.artifactPct > 0 ? `${provenance.artifactPct}% artifacts` : 'Epoch rejected'}
          </span>
        </div>
      )}

      {opEval.state === 'STALE' && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="font-medium leading-snug break-words">
            Heartbeat feed stalled (&gt;8 s without fresh RR intervals). Harmonic lock and records paused.
          </span>
        </div>
      )}

      {opEval.state === 'WARMUP' && (
        <div
          className={`rounded-lg border px-3 py-2 space-y-1.5 ${
            isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className={`font-medium ${heading}`}>
              Calibrating median NN exciter ({Math.min(TUNER_WARMUP_BEATS, props.validRrCount)}/{TUNER_WARMUP_BEATS} clean beats)
            </span>
            <span className={`font-mono tabular-nums text-[10px] ${subtle}`}>
              {Math.round(opEval.warmupProgress * 100)}%
            </span>
          </div>
          <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div
              className="h-full bg-cyan-500 transition-all duration-300"
              style={{ width: `${Math.max(8, Math.round(opEval.warmupProgress * 100))}%` }}
            />
          </div>
        </div>
      )}

      <ModuleActionStrip
        left={
          <ActionSegmentedControl
            ariaLabel="Planetary tuner view mode"
            value={props.viewMode}
            onChange={props.onChangeViewMode}
            accent="cyan"
            isDarkMode={isDarkMode}
            options={[
              { value: 'FOCUS', label: 'Focus' },
              { value: 'LAB', label: 'Lab Inspector' }
            ]}
          />
        }
        right={
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <ActionToggleButton
              active={props.audioEnabled && !props.masterMuted}
              onClick={props.onToggleAudio}
              icon={props.audioEnabled && !props.masterMuted ? <Volume2 size={12} /> : <VolumeX size={12} />}
              label={props.masterMuted ? 'Master Muted' : props.audioEnabled ? 'Sound On' : 'Sound Off'}
              accent="cyan"
              isDarkMode={isDarkMode}
              title={
                props.masterMuted
                  ? 'Global app master mute is active — unmute app audio to enable sound'
                  : props.audioEnabled
                    ? 'Stop tuner synth and suspend AudioContext'
                    : 'Start opt-in planetary lattice synth'
              }
            />
            <ActionToggleButton
              active={!props.droneMuted}
              onClick={props.onToggleDroneMuted}
              icon={<Waves size={12} />}
              label={props.droneMuted ? 'Drone Muted' : 'Drone'}
              accent="cyan"
              isDarkMode={isDarkMode}
              title="Toggle binaural/AM lattice drone"
            />
            <ActionToggleButton
              active={!props.kickMuted}
              onClick={props.onToggleKickMuted}
              icon={<Drum size={12} />}
              label={props.kickMuted ? 'Kick Muted' : 'Kick'}
              accent="cyan"
              isDarkMode={isDarkMode}
              title="Toggle cardiac kick trigger"
            />
            <label className={`inline-flex items-center gap-1.5 text-xs shrink-0 ${subtle}`}>
              <Timer size={12} className="shrink-0" />
              <select
                value={props.fadeMinutes}
                onChange={e => props.onChangeFadeMinutes(Number(e.target.value) as 0 | 5 | 10 | 20)}
                className={`h-8 sm:h-7 rounded-lg border px-1.5 text-[11px] ${
                  isDarkMode ? 'bg-slate-900 border-slate-800 text-slate-200' : 'bg-white border-slate-300 text-slate-900'
                }`}
                aria-label="Session fade-out timer"
              >
                <option value={0}>No fade</option>
                <option value={5}>Fade 5m</option>
                <option value={10}>Fade 10m</option>
                <option value={20}>Fade 20m</option>
              </select>
              {props.fadeRemainingMin !== null && (
                <span className="font-mono text-[11px] tabular-nums">{props.fadeRemainingMin}m</span>
              )}
            </label>
          </div>
        }
      />

      {(props.masterMuted || props.audioNotice) && (
        <div
          role="status"
          className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode ? 'border-amber-500/35 bg-amber-950/25 text-amber-200' : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="leading-snug break-words">
            {props.audioNotice || 'Global AudioArbiter master mute is active — all oscillators stay stopped and AudioContext suspended.'}
          </span>
          {props.audioNotice && (
            <button type="button" onClick={props.onDismissAudioNotice} className="text-[10px] underline shrink-0">
              Dismiss
            </button>
          )}
        </div>
      )}

      {props.earthStrip}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 min-w-0">
        <div className="md:col-span-6 flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
          <select
            value={props.activePresetId}
            onChange={e => {
              const found = props.presets.find(p => p.id === e.target.value);
              if (found) props.onApplyPreset(found);
            }}
            aria-label="Master synth sound patch"
            className={`flex-1 min-w-[140px] rounded-lg border px-2.5 py-1.5 text-xs ${
              isDarkMode ? 'bg-slate-900 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            {props.presets.map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={props.onTogglePresetSave}
            className={`p-1.5 rounded-lg border shrink-0 ${
              isDarkMode ? 'border-slate-700 text-slate-300 hover:border-cyan-500/50' : 'border-slate-300 text-slate-700 hover:border-slate-400'
            }`}
            title="Save synth sound patch"
            aria-label="Save synth sound patch"
          >
            <Save size={13} />
          </button>
          {props.activePresetId !== GENTLE_EARTH_PRESET.id && (
            <button
              type="button"
              onClick={() => props.onDeleteMasterPreset(props.activePresetId)}
              className={`p-1.5 rounded-lg border shrink-0 ${
                isDarkMode ? 'border-amber-500/30 text-amber-400 hover:bg-amber-500/10' : 'border-amber-300 text-amber-700 hover:bg-amber-50'
              }`}
              title="Delete synth sound patch"
              aria-label="Delete synth sound patch"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>

        <div className="md:col-span-6 flex flex-wrap sm:flex-nowrap items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={props.onToggleSimulatingBpm}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              props.isSimulatingBpm
                ? isDarkMode
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                  : 'border-amber-400 bg-amber-50 text-amber-800'
                : isDarkMode
                  ? 'border-teal-500/40 bg-teal-500/10 text-teal-300'
                  : 'border-teal-400 bg-teal-50 text-teal-800'
            }`}
          >
            <Power size={12} />
            {props.isSimulatingBpm ? 'Manual BPM' : props.rrDriven ? 'Live RR Beats' : 'Live HR Feed'}
          </button>
          <div className="flex-1 min-w-[140px]">
            <PrecisionSlider
              label="Exciter"
              valueLabel={props.exciterBpm > 0 ? `${props.exciterBpm.toFixed(1)} BPM` : '--'}
              value={props.isSimulatingBpm ? props.localBpm : Math.max(40, Math.min(100, props.exciterBpm || 60))}
              min={40}
              max={100}
              step={0.1}
              accentColor={props.isSimulatingBpm ? chart.attention : chart.heart}
              disabled={!props.isSimulatingBpm}
              isDarkMode={isDarkMode}
              onChange={props.onChangeLocalBpm}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0">
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] ${props.sourceBadge.cls}`}>
          {props.sourceBadge.label}
        </span>
        <span className={`inline-flex items-center gap-1.5 leading-snug break-words ${subtle}`}>
          <Headphones size={12} className="shrink-0" />
          <span>Stereo headphones required for binaural beats (&lt;=30 Hz); &gt;30 Hz uses isochronic AM</span>
        </span>
      </div>

      {props.showPresetSave && (
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <input
            type="text"
            value={props.presetDraftName}
            onChange={e => props.onChangePresetDraftName(e.target.value)}
            placeholder="Synth patch name (e.g. Deep Schumann)..."
            className={`flex-1 min-w-[160px] rounded-lg border px-3 py-1.5 text-xs ${
              isDarkMode ? 'bg-slate-950 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
            }`}
          />
          <button
            type="button"
            onClick={props.onSaveMasterPreset}
            className="px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold shrink-0"
          >
            Save Sound Patch
          </button>
        </div>
      )}

      {props.viewMode === 'FOCUS' && (
        <div className="space-y-3 min-w-0">
          <div
            className={`h-64 w-full rounded-lg border overflow-hidden cursor-pointer ${
              isDarkMode ? 'border-slate-800' : 'border-slate-200'
            }`}
            onClick={props.handleStageClick}
            onPointerMove={props.handleStageMove}
            onPointerLeave={props.handleStageLeave}
          >
            <CanvasStage
              themed
              onDraw={props.drawLattice}
              isMinimized={isHidden}
              isPowered={isPowered}
              maxFps={60}
              ariaLabel="Concentric log-frequency harmonic lattice with cardiac integer harmonics n=1 to 8"
            />
          </div>

          <div
            className={`heart-bento-card rounded-lg border p-2.5 space-y-1.5 min-w-0 ${
              isDarkMode ? 'border-slate-800' : 'border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-0.5">
              <span className={`font-semibold leading-snug break-words ${heading}`}>
                {lens === 'CLASSICAL'
                  ? 'Beat-to-Beat Cardiac Exciter vs. Harmonic Lock Corridors · 60 s'
                  : 'Cardiac Oscillator Trajectory Across Cavity Lock Bands · 60 s'}
              </span>
              <span className={`text-[10px] ${subtle}`}>
                {props.isSimulatingBpm ? 'Manual model line' : props.rrDriven ? `${props.cleanRrCount} clean NN beats` : 'Live HR feed'}
              </span>
            </div>
            <div
              className="h-36 w-full rounded-md overflow-hidden cursor-crosshair"
              onPointerMove={props.handleTraceMove}
              onPointerLeave={props.handleTraceLeave}
            >
              <CanvasStage
                themed
                onDraw={props.drawExciterTrace}
                isMinimized={isHidden}
                isPowered={isPowered}
                maxFps={60}
                ariaLabel="Live beat-to-beat heart rate gliding across harmonic lock corridors over 60 seconds"
              />
            </div>
          </div>
        </div>
      )}

      {props.viewMode === 'LAB' && (
        <div className="space-y-3 min-w-0">
          <div
            className={`heart-bento-card rounded-lg border p-2.5 space-y-1.5 min-w-0 ${
              isDarkMode ? 'border-slate-800' : 'border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-0.5">
              <span className={`font-semibold leading-snug break-words ${heading}`}>
                Cardiac Harmonic Comb (n = 1..8) vs. Log-Frequency Cavity Lattice (6.5–60 Hz)
              </span>
              <span className={`text-[10px] ${subtle}`}>EXPLORATORY · Point or touch to probe</span>
            </div>
            <div
              className="h-52 w-full rounded-md overflow-hidden cursor-crosshair"
              onPointerMove={props.handleSpecMove}
              onPointerLeave={props.handleSpecLeave}
            >
              <CanvasStage
                themed
                onDraw={props.drawLabSpectrum}
                isMinimized={isHidden}
                isPowered={isPowered}
                maxFps={60}
                ariaLabel="Log-frequency harmonic alignment spectrum from 6.5 to 60 Hz"
              />
            </div>
          </div>

          <div
            className={`rounded-lg border p-3 space-y-2 min-w-0 ${
              isDarkMode ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className={`font-semibold ${heading}`}>
                Audible Modes · Carrier Folding &amp; Entrainment Routing
              </span>
              <span className={`text-[10px] ${subtle}`}>
                {props.labChannelRows.length} active · carrier cap &lt;= 440 Hz
              </span>
            </div>
            {props.labChannelRows.length === 0 ? (
              <p className={`text-xs ${subtle}`}>All lattice modes are currently muted.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {props.labChannelRows.map(row => {
                  const tone = LATTICE_META[row.ch.type as Exclude<LatticeType, 'HEART'>]?.tone ?? 'heart';
                  const color = chart[tone];
                  return (
                    <div
                      key={row.ch.id}
                      className={`rounded-md border px-2.5 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 min-w-0 ${
                        row.isWinner
                          ? isDarkMode
                            ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
                            : 'border-cyan-400 bg-cyan-50 text-cyan-900'
                          : isDarkMode
                            ? 'border-slate-800 bg-slate-950/50 text-slate-300'
                            : 'border-slate-200 bg-slate-50 text-slate-800'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
                        <span className="font-semibold">{row.ch.name}</span>
                        <span className={`font-mono tabular-nums ${subtle}`}>{row.ch.freq.toFixed(2)} Hz</span>
                      </span>
                      <span className="font-mono text-[10px] tabular-nums shrink-0">
                        fc {row.carrierHz.toFixed(0)} Hz · {row.routing} ({row.beatHz.toFixed(1)} Hz)
                        {opEval.canLock && row.order >= 1 && row.order <= MAX_LOCK_HARMONIC
                          ? ` · n=${row.order} (${row.qualPct}%)`
                          : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <MetricReadout
          label="Cardiac Exciter"
          value={props.exciterBpm > 0 ? props.exciterBpm.toFixed(1) : '--'}
          unit={props.exciterBpm > 0 ? 'BPM' : undefined}
          sublabel={
            props.exciterBpm > 0
              ? `${props.exciterHz.toFixed(3)} Hz · ${
                  provenance.sourceMode === 'LIVE_HARDWARE'
                    ? props.rrDriven
                      ? 'Live NN'
                      : 'Live HR'
                    : provenance.sourceMode === 'MANUAL_EXCITER'
                      ? 'Manual model'
                      : provenance.sourceMode === 'DEMO_SIMULATOR'
                        ? 'Demo simulator'
                        : 'Unverified stream'
                }`
              : opEval.state === 'WARMUP'
                ? `Warming up (${Math.min(TUNER_WARMUP_BEATS, props.validRrCount)}/${TUNER_WARMUP_BEATS})`
                : 'No active exciter'
          }
          provenance={provenance.exciterProvenance}
          accentColor={props.isSimulatingBpm ? chart.attention : chart.heart}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Harmonic Lock (n <= 8)"
          value={opEval.canLock ? `${props.lockQualityPct}` : '--'}
          unit={opEval.canLock ? '%' : undefined}
          sublabel={
            opEval.state === 'SQI_GATED'
              ? 'Paused by SQI gate'
              : opEval.state === 'WARMUP'
                ? 'Waiting for 4 clean beats'
                : props.activeChannel
                  ? `${props.activeChannel.name} (${props.activeChannel.freq.toFixed(2)} Hz · n=${harmonicOrder(props.activeChannel.freq, props.exciterHz)})`
                  : props.qualityChannel
                    ? `Nearest: ${props.qualityChannel.name}`
                    : 'No low-order lock (n <= 8)'
          }
          provenance="EXPLORATORY"
          accentColor={chart.heart}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label="Schumann Tuning"
          value={props.schumannRef ? Math.round(props.schumannRef.score) : '--'}
          unit={props.schumannRef ? '/100' : undefined}
          sublabel={
            props.schumannRef
              ? `${props.schumannRef.bestLockType} ${props.schumannRef.targetFreq.toFixed(2)} Hz · d=${props.schumannRef.deviationHz.toFixed(3)} Hz`
              : 'Textbook cavity constants (7.83 Hz base)'
          }
          provenance="EXPLORATORY"
          accentColor={chart.heart}
          isDarkMode={isDarkMode}
        />
      </div>

      <div
        className={`rounded-lg border p-3 space-y-2.5 min-w-0 ${
          isDarkMode ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs min-w-0">
          <span className={`font-medium leading-snug break-words ${heading}`}>
            Low-order harmonic lock quality
            {opEval.canLock && props.qualityChannel ? ` · ${props.qualityChannel.name}` : ''}
          </span>
          <span className={`font-mono tabular-nums shrink-0 ${subtle}`}>
            {opEval.canLock ? `${props.lockQualityPct}%` : '--'}
          </span>
        </div>
        <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
          <div
            className="h-full bg-cyan-500 transition-[width] duration-500 ease-out"
            style={{ width: `${opEval.canLock ? props.lockQualityPct : 0}%` }}
          />
        </div>

        <p className={`text-xs leading-relaxed break-words ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
          {props.coachText}
        </p>

        {props.selectedRing && (
          <p className={`text-[11px] leading-snug break-words ${heading}`}>
            {props.selectedRing.name} · {props.selectedRing.freq.toFixed(2)} Hz ·{' '}
            {LATTICE_META[props.selectedRing.type as Exclude<LatticeType, 'HEART'>].label}
            {opEval.canLock &&
            props.exciterHz > 0.3 &&
            harmonicOrder(props.selectedRing.freq, props.exciterHz) >= 1 &&
            harmonicOrder(props.selectedRing.freq, props.exciterHz) <= MAX_LOCK_HARMONIC
              ? ` · ratio ${(props.selectedRing.freq / props.exciterHz).toFixed(2)} · nearest lock at ${(
                  (props.selectedRing.freq * 60) /
                  Math.max(1, harmonicOrder(props.selectedRing.freq, props.exciterHz))
                ).toFixed(1)} BPM · carrier ${octaveFoldCarrier(props.selectedRing.freq).toFixed(0)} Hz`
              : opEval.canLock && props.exciterHz > 0.3
                ? ` · harmonic order n=${harmonicOrder(props.selectedRing.freq, props.exciterHz)} exceeds cap (n <= ${MAX_LOCK_HARMONIC})`
                : ` · carrier ${octaveFoldCarrier(props.selectedRing.freq).toFixed(0)} Hz`}
          </p>
        )}

        <div
          className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
            isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
            <Wind size={12} className={`shrink-0 ${props.linkedPacerRunning ? 'text-sky-700 dark:text-sky-400' : subtle}`} />
            {props.linkedPacerRunning ? (
              <span className={`leading-snug break-words ${isDarkMode ? 'text-sky-300' : 'text-sky-800'}`}>
                Linked Breath Pacer
                {props.linkedPacerRateBpm ? ` · ${props.linkedPacerRateBpm.toFixed(1)}/min` : ''}
                {props.linkedPacerPhaseLabel ? ` · ${props.linkedPacerPhaseLabel}` : ''}
              </span>
            ) : (
              <span className={`leading-snug break-words ${subtle}`}>
                {props.validChestRespBpm
                  ? `Chest ACC resp ${props.validChestRespBpm.toFixed(1)}/min · link unified Breath Pacer to steer HR`
                  : 'Unified Breath Pacer idle — pace at 6.0 /min to modulate RSA toward harmonic lock.'}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {props.linkedPacerRunning ? (
              <button
                type="button"
                onClick={props.onStopUnifiedPacer}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${
                  isDarkMode ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                }`}
              >
                <Square size={10} />
                Stop Pacer
              </button>
            ) : (
              props.canControlUnifiedPacer && (
                <button
                  type="button"
                  onClick={props.onStartUnifiedPacer}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${
                    isDarkMode ? 'border-sky-500/45 bg-sky-500/15 text-sky-300 hover:border-sky-400' : 'border-sky-400 bg-sky-50 text-sky-800 hover:bg-sky-100'
                  }`}
                >
                  <Wind size={11} />
                  Start Pacer 6.0/m
                </button>
              )
            )}
            {props.onOpenBreathPacer && (
              <button type="button" onClick={props.onOpenBreathPacer} className={`text-[10px] underline whitespace-nowrap ${subtle}`}>
                Breath Studio
              </button>
            )}
          </div>
        </div>

        <div
          className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[10px] min-w-0 ${
            isDarkMode ? 'border-slate-800/80 text-slate-400' : 'border-slate-200 text-slate-600'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
            <span>
              Streak <strong className={`font-mono tabular-nums ${heading}`}>{props.fmtDuration(props.lockStreakSec)}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Session Best <strong className={`font-mono tabular-nums ${heading}`}>{props.fmtDuration(props.sessionBestStreakSec)}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              HW Best{' '}
              <strong className={`font-mono tabular-nums ${heading}`}>
                {props.records.bestLockStreakSec > 0 ? props.fmtDuration(props.records.bestLockStreakSec) : '--'}
              </strong>
            </span>
            {props.records.totalLockedSec > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  HW Total <strong className={`font-mono tabular-nums ${heading}`}>{(props.records.totalLockedSec / 60).toFixed(1)}m</strong>
                  {props.mostLockedChannel ? ` (${props.mostLockedChannel.name})` : ''}
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!provenance.canPersistRecords && (
              <span className={isDarkMode ? 'text-amber-400/90' : 'text-amber-700'}>
                {provenance.sourceMode === 'LIVE_HARDWARE'
                  ? 'Waiting for clean settled lock'
                  : 'Hardware-only PRs (not saving in Demo/Manual/Standby)'}
              </span>
            )}
            {props.records.totalLockedSec > 0 && (
              <button
                type="button"
                onClick={props.onResetRecords}
                className="inline-flex items-center gap-1 hover:underline"
                title="Clear saved hardware lock records"
              >
                <RotateCcw size={10} />
                Reset HW PRs
              </button>
            )}
          </div>
        </div>

        <p className={`text-[10px] leading-snug break-words ${subtle}`}>
          {lensLabel} lens · Schumann modes are textbook cavity constants; lock capped at n &lt;= {MAX_LOCK_HARMONIC}; carriers &lt;= 440 Hz with hard L/R stereo isolation (&lt;= 30 Hz binaural, &gt; 30 Hz isochronic AM).
        </p>
      </div>

      <ActionSegmentedControl
        ariaLabel="Synthesizer console section"
        value={props.activeTab}
        onChange={props.onChangeActiveTab}
        accent="cyan"
        isDarkMode={isDarkMode}
        options={[
          { value: 'LATTICE', label: 'Harmonic Lattice' },
          { value: 'KICK', label: 'Cardiac Kick' },
          { value: 'SPACE', label: 'Aperture & Reverb' }
        ]}
      />

      {props.activeTab === 'LATTICE' && (
        <LatticeStackPanel
          selectedLattice={props.selectedLattice}
          onSelectLattice={props.onSelectLattice}
          stackMutes={props.stackMutes}
          onToggleStackMute={props.onToggleStackMute}
          volumes={props.volumes}
          mutes={props.mutes}
          activeChannelId={props.activeChannel?.id ?? null}
          binauralFreqs={props.binauralFreqs}
          binauralLocks={props.binauralLocks}
          onVolumeChange={props.onVolumeChange}
          onMuteToggle={props.onMuteToggle}
          onBinauralChange={props.onBinauralChange}
          onToggleBinauralLock={props.onToggleBinauralLock}
          isDarkMode={isDarkMode}
          lens={lens}
        />
      )}

      {props.activeTab === 'KICK' && (
        <KickDesignerPanel
          config={props.kickConfig}
          onChange={props.onChangeKickConfig}
          volume={props.volumes['HEART_KICK'] ?? 0.8}
          onVolumeChange={val => props.onVolumeChange('HEART_KICK', val)}
          isMuted={!!props.mutes['HEART_KICK'] || !!props.stackMutes['HEART']}
          onMuteToggle={props.onToggleKickMuteFromPanel}
          onTestKick={props.onTestKick}
          masterMuted={props.masterMuted}
          presets={props.kickPresets}
          activePresetId={props.activeKickPresetId}
          onSelectPreset={props.onSelectKickPreset}
          onSavePreset={props.onSaveKickPreset}
          onDeletePreset={props.onDeleteKickPreset}
          isDarkMode={isDarkMode}
          lens={lens}
        />
      )}

      {props.activeTab === 'SPACE' && (
        <ReverbDesignerPanel
          config={props.reverbConfig}
          onChange={props.onChangeReverbConfig}
          presets={props.reverbPresets}
          activePresetId={props.activeReverbPresetId}
          onSelectPreset={props.onSelectReverbPreset}
          onSavePreset={props.onSaveReverbPreset}
          onDeletePreset={props.onDeleteReverbPreset}
          attackTime={props.attackTime}
          releaseTime={props.releaseTime}
          onAttackChange={props.onAttackChange}
          onReleaseChange={props.onReleaseChange}
          isApertureActive={props.isApertureActive}
          onToggleAperture={props.onToggleAperture}
          coherence={props.coherence}
          isDarkMode={isDarkMode}
          lens={lens}
        />
      )}

      <DualLensPanel
        laymanTitle="Heart-paced tones against Earth's textbook cavity notes"
        laymanBody="Earth's atmosphere has well-known textbook electromagnetic resonance constants (the Schumann frequencies, starting near 7.83 Hz). These numbers are fixed reference constants here, not a live antenna reading. This tuner listens to your heart rate and plays a soft drone when a low whole-number multiple (up to 8x) lines up with one of those reference frequencies. With headphones, beats up to 30 Hz use separated left/right ear tones; higher Gamma presets use gentle volume pulsing."
        laymanTakeaway="Slow, steady breathing gently guides your heart rate; treat the lock bar as an exploratory acoustic exercise."
        classicalTitle="Coherence-Gated Binaural & Isochronic Synthesis"
        classicalBody="Maps smoothed cardiac frequency (median NN or HR/60 Hz) onto low-order integer-harmonic oscillator banks (n <= 8) with octave-folded carriers capped at <= 440 Hz. Beats <= 30 Hz use hard stereo separation (-1/+1 pan) bypassing shared convolver reverb to prevent L-R crosstalk; beats > 30 Hz switch to monaural/isochronic amplitude modulation because human superior olivary phase locking rolls off above ~30 Hz. Audio stays strictly opt-in, syncs to global master volume/mute, and suspends its AudioContext when idle."
        classicalFormula="Lock: n <= 8 & |f_mode / f_HR - n| < 0.045 · Carrier <= 440 Hz · f_c = 300 + C^2.5 * 14.7 kHz"
        frontierTitle="Earth-Ionosphere Cavity Resonance (Exploratory)"
        frontierBody="Explores low-order harmonic alignment between human cardiac rates and textbook Schumann cavity eigenmode constants (7.83, 14.3, 20.8, 27.3, 33.8 Hz) discussed in geomagnetic-cardiac synchronization hypotheses. Mode frequencies here are textbook constants; actual cavity modes vary modestly with ionospheric conditions."
        frontierCitation="Oschman & Oschman (2015) · McCraty et al. (2017) · Geomagnetic Resonance"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
