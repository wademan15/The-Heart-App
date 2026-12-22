import React from 'react';
import {
  AlertTriangle,
  Award,
  Camera,
  Download,
  Mic,
  Pause,
  Play,
  Square,
  Trash2,
  VolumeX,
  Waves,
  Wind
} from 'lucide-react';
import { ThreeStage, type ThreeSceneHandles } from '../../shared/ThreeStage';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout, type MetricProvenance } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import type {
  HeartDnaDataSource,
  HeartDnaLockState,
  HeartDnaPersonalRecords,
  HeartDnaReadiness,
  HeartDnaSqiGate,
  VoiceFoldResult
} from '../../../services/heart_dnaDsp';

export interface HeartDnaEmpiricalTile {
  id: string;
  label: string;
  value: string;
  unit: string;
  sub: string;
  tooltip: string;
  color: string;
  prov: MetricProvenance;
}

export interface HeartDnaEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isSimulating: boolean;
  chestRespBpm?: number;
  pacerPhase?: string;
  audioNotice: string | null;
  sqiGate: HeartDnaSqiGate;
  readiness: HeartDnaReadiness;
  sourceTag: HeartDnaDataSource;
  sourceBadgeLabel: string;
  canPersist: boolean;
  lockState: HeartDnaLockState;
  records: HeartDnaPersonalRecords;
  hasSavedRecords: boolean;
  showFieldShell: boolean;
  motionOn: boolean;
  viewMode: 'SPECTRUM' | 'CEPSTRUM' | 'BANDS';
  logScale: boolean;
  showVoiceOverlay: boolean;
  voiceFold: VoiceFoldResult | null;
  canControlPacer: boolean;
  pacerActive: boolean;
  activePacerBpm: number | null;
  specLabel: string;
  tiles: HeartDnaEmpiricalTile[];
  snapshotsCount: number;
  btnBase: string;
  btnIdle: string;
  copy: {
    helixCaption: string;
    helixMetaphorTag: string;
    spectrumLegend: string;
    trendTitle: string;
    intLabel: string;
    phiLabel: string;
    ctrlLabel: string;
    tabSpectrum: string;
    tabCepstrum: string;
    tabBands: string;
    logOn: string;
    logOff: string;
    shellBtn: string;
    motionOn: string;
    motionOff: string;
    sqiTitle: string;
    sqiBody: (reason: 'EPOCH_REJECTED' | 'HIGH_ARTIFACT' | 'NONE', pct: number) => string;
    pacerStart: string;
    pacerStop: string;
  };
  onDismissAudioNotice: () => void;
  onToggleFieldShell: () => void;
  onToggleMotion: () => void;
  onToggleUnifiedPacer: () => void;
  onToggleVoiceOverlay: () => void;
  onToggleLogScale: () => void;
  onSetViewMode: (vm: 'SPECTRUM' | 'CEPSTRUM' | 'BANDS') => void;
  onResetSavedRecords: () => void;
  onTakeSnapshot: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onClearSnapshots: () => void;
  onInitHelix: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
  onDrawSpectralPlot: (ctx: CanvasDrawContext) => void;
  onDrawTrend: (ctx: CanvasDrawContext) => void;
}

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const HeartDnaEmpiricalBento: React.FC<HeartDnaEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isSimulating,
  chestRespBpm,
  pacerPhase,
  audioNotice,
  sqiGate,
  readiness,
  sourceTag,
  sourceBadgeLabel,
  canPersist,
  lockState,
  records,
  hasSavedRecords,
  showFieldShell,
  motionOn,
  viewMode,
  logScale,
  showVoiceOverlay,
  voiceFold,
  canControlPacer,
  pacerActive,
  activePacerBpm,
  specLabel,
  tiles,
  snapshotsCount,
  btnBase,
  btnIdle,
  copy,
  onDismissAudioNotice,
  onToggleFieldShell,
  onToggleMotion,
  onToggleUnifiedPacer,
  onToggleVoiceOverlay,
  onToggleLogScale,
  onSetViewMode,
  onResetSavedRecords,
  onTakeSnapshot,
  onExportCsv,
  onExportJson,
  onClearSnapshots,
  onInitHelix,
  onDrawSpectralPlot,
  onDrawTrend
}) => (
  <div className="flex flex-col gap-3.5 min-w-0">
    {audioNotice && (
      <div
        role="status"
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
          isDarkMode
            ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
            : 'bg-amber-50 border-amber-300 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <VolumeX size={14} className="shrink-0" />
          <span className="leading-snug break-words">{audioNotice}</span>
        </div>
        <button
          type="button"
          onClick={onDismissAudioNotice}
          className="text-[11px] font-mono underline shrink-0"
        >
          Dismiss
        </button>
      </div>
    )}

    {sqiGate.gated && (
      <div
        role="alert"
        className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border text-xs ${
          isDarkMode
            ? 'bg-amber-950/40 border-amber-500/45 text-amber-200'
            : 'bg-amber-50 border-amber-300 text-amber-950'
        }`}
      >
        <AlertTriangle
          size={15}
          className={`shrink-0 mt-0.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}
        />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-semibold leading-snug break-words">{copy.sqiTitle}</div>
          <p className={`text-[11px] leading-relaxed break-words ${isDarkMode ? 'text-amber-200/85' : 'text-amber-900/90'}`}>
            {copy.sqiBody(sqiGate.reason, sqiGate.artifactPct)}
          </p>
        </div>
      </div>
    )}

    <ThreeStage
      onInit={onInitHelix}
      cameraPosition={[0, 0.2, 5.2]}
      cameraTarget={[0, 0, 0]}
      backgroundHex={0x070a10}
      fogDensity={0.035}
      isMinimized={isHidden}
      isPowered={isPowered}
      heightClass="h-[300px] sm:h-[320px]"
      specLabel={specLabel}
      controlsDock={
        <>
          <button
            type="button"
            onClick={onToggleFieldShell}
            className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md text-[11px] font-mono border transition-colors ${
              showFieldShell
                ? isDarkMode
                  ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                  : 'bg-cyan-50 border-cyan-500 text-cyan-900 font-semibold'
                : isDarkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                  : 'bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-950'
            }`}
          >
            <Waves size={12} />
            <span>{copy.shellBtn}</span>
          </button>
          <button
            type="button"
            onClick={onToggleMotion}
            className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md text-[11px] font-mono border transition-colors ${
              isDarkMode
                ? 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                : 'bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-950'
            }`}
            title="Pause or resume 3D helix rotation"
          >
            {motionOn ? <Pause size={12} /> : <Play size={12} />}
            <span>{motionOn ? copy.motionOn : copy.motionOff}</span>
          </button>
        </>
      }
    />

    <ModuleActionStrip
      left={
        <>
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] font-mono uppercase tracking-wider ${
              isDarkMode
                ? 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-800'
            }`}
            title="3D B-DNA conformational helix, Phi cascade ratios, and 7-band chakra overlay are exploratory visualizations without clinical reference standards."
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
            <span>{copy.helixMetaphorTag}</span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] font-mono ${
              sourceTag === 'POLAR_H10_LIVE'
                ? isDarkMode
                  ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : isDarkMode
                  ? 'bg-slate-900/80 border-slate-700 text-slate-300'
                  : 'bg-slate-100 border-slate-300 text-slate-700'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                sourceTag === 'POLAR_H10_LIVE' ? 'bg-emerald-400' : 'bg-cyan-400'
              }`}
              aria-hidden="true"
            />
            <span>{sourceBadgeLabel}</span>
          </span>

          {lockState.locked && readiness.isReady && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums ${
                isDarkMode
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-800'
              }`}
            >
              <Award size={11} />
              <span>Lock {fmtDuration(lockState.streakSec)}</span>
            </span>
          )}

          {typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm > 2 && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums ${
                isDarkMode
                  ? 'bg-slate-900/80 border-slate-800 text-slate-300'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <Wind size={11} />
              <span>ACC Resp {chestRespBpm.toFixed(1)}/m</span>
            </span>
          )}
        </>
      }
      right={
        canControlPacer ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {pacerActive && activePacerBpm !== null && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums ${
                  isDarkMode
                    ? 'bg-cyan-500/10 border-cyan-500/35 text-cyan-300'
                    : 'bg-cyan-50 border-cyan-300 text-cyan-800'
                }`}
              >
                <Wind size={11} />
                <span>
                  Pacer {activePacerBpm.toFixed(1)}/m{pacerPhase ? ` · ${pacerPhase}` : ''}
                </span>
              </span>
            )}
            <ActionToggleButton
              active={pacerActive}
              onClick={onToggleUnifiedPacer}
              icon={pacerActive ? <Square size={10} /> : <Wind size={12} />}
              label={pacerActive ? copy.pacerStop : copy.pacerStart}
              accent={pacerActive ? 'rose' : 'emerald'}
              isDarkMode={isDarkMode}
              title="Links directly to the unified Breath Studio pacer (never creates a duplicate pacer)."
            />
          </div>
        ) : undefined
      }
    />

    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono -mt-1.5 ${
        isDarkMode ? 'text-slate-400' : 'text-slate-600'
      }`}
    >
      <span className="leading-snug break-words">{copy.helixCaption}</span>
      <span className={`inline-flex items-center gap-1 ${isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}`}>
        <span className="inline-block w-2 h-2 rounded-sm bg-emerald-500 shrink-0" aria-hidden="true" />
        <span>f0</span>
      </span>
      <span className={`inline-flex items-center gap-1 ${isDarkMode ? 'text-sky-400' : 'text-sky-700'}`}>
        <span className="inline-block w-2 h-2 rounded-sm bg-sky-500 shrink-0" aria-hidden="true" />
        <span>2f0/3f0</span>
      </span>
      <span className={`inline-flex items-center gap-1 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
        <span className="inline-block w-2 h-2 rounded-sm bg-amber-500 shrink-0" aria-hidden="true" />
        <span>Phi*f0 / Phi2*f0</span>
      </span>
    </div>

    <ModuleActionStrip
      left={
        <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono min-w-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
          <span className="leading-snug break-words">{copy.spectrumLegend}</span>
          {voiceFold && showVoiceOverlay && (
            <span className={`inline-flex flex-wrap items-center gap-1.5 ${isDarkMode ? 'text-fuchsia-300' : 'text-fuchsia-700'}`}>
              <span>
                {`Voice ${voiceFold.voiceF0Hz.toFixed(1)} Hz / 2^${voiceFold.octaves} -> ${voiceFold.subHz.toFixed(3)} Hz`}
                {voiceFold.matchPct !== null ? ` (${voiceFold.matchPct}% match)` : ''}
              </span>
              <span
                title="Exploratory aesthetic octave-folding (10-octave pitch projection for harmonic play; not biophysical resonance)."
                className={`px-1.5 py-0.5 rounded border text-[9px] uppercase tracking-wider ${
                  isDarkMode
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-amber-400 bg-amber-50 text-amber-800'
                }`}
              >
                EXPLORATORY
              </span>
            </span>
          )}
        </div>
      }
      right={
        <div className="flex flex-wrap items-center gap-1.5">
          {viewMode === 'SPECTRUM' && voiceFold && (
            <ActionToggleButton
              active={showVoiceOverlay}
              onClick={onToggleVoiceOverlay}
              icon={<Mic size={11} />}
              label="Voice Fold (Exploratory)"
              accent="violet"
              isDarkMode={isDarkMode}
              title="Exploratory aesthetic overlay: folds live vocal pitch by ~10 octaves onto the HRV spectrum."
            />
          )}
          {viewMode === 'SPECTRUM' && (
            <ActionToggleButton
              active={logScale}
              onClick={onToggleLogScale}
              label={logScale ? copy.logOn : copy.logOff}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          )}
          <ActionSegmentedControl<'SPECTRUM' | 'CEPSTRUM' | 'BANDS'>
            value={viewMode}
            onChange={onSetViewMode}
            isDarkMode={isDarkMode}
            accent="cyan"
            ariaLabel="Spectral analysis view mode"
            options={[
              { value: 'SPECTRUM', label: copy.tabSpectrum },
              { value: 'CEPSTRUM', label: copy.tabCepstrum },
              { value: 'BANDS', label: copy.tabBands }
            ]}
          />
        </div>
      }
    />

    <div className={`w-full h-52 rounded-xl overflow-hidden border ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
      <CanvasStage
        onDraw={onDrawSpectralPlot}
        mode="continuous"
        maxFps={60}
        isMinimized={isHidden}
        isPowered={isPowered}
        ariaLabel="Live HRV FFT harmonic spectrum comparing integer overtones, exploratory golden ratio cascade, and control ratios"
      />
    </div>

    <div className="flex flex-col gap-1.5 min-w-0">
      <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
        <span>{copy.trendTitle}</span>
        <div className="flex flex-wrap items-center gap-3">
          <span className={`inline-flex items-center gap-1.5 ${isDarkMode ? 'text-sky-400' : 'text-sky-700'}`}>
            <span className="inline-block w-3 h-0.5 bg-current rounded-full" aria-hidden="true" />
            <span>{copy.intLabel}</span>
          </span>
          <span className={`inline-flex items-center gap-1.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
            <span className="inline-block w-3 h-0.5 bg-current rounded-full" aria-hidden="true" />
            <span>{copy.phiLabel}</span>
          </span>
          <span className={`inline-flex items-center gap-1.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            <span className="inline-block w-3 border-t border-dashed border-current" aria-hidden="true" />
            <span>{copy.ctrlLabel}</span>
          </span>
        </div>
      </div>
      <div className={`w-full h-28 rounded-xl overflow-hidden border ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
        <CanvasStage
          onDraw={onDrawTrend}
          mode="continuous"
          maxFps={60}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel="Five minute rolling trend of integer, exploratory golden ratio, and control harmonic lock"
        />
      </div>
    </div>

    <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 gap-2.5 min-w-0">
      {tiles.map(t => (
        <MetricReadout
          key={t.id}
          label={t.label}
          value={t.value}
          unit={t.unit}
          sublabel={t.sub}
          tooltip={t.tooltip}
          provenance={t.prov}
          accentColor={t.color}
          isDarkMode={isDarkMode}
        />
      ))}
    </div>

    <div
      className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-[11px] font-mono ${
        isDarkMode
          ? 'bg-slate-900/50 border-slate-800/80 text-slate-300'
          : 'bg-slate-50 border-slate-200 text-slate-700'
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
        <span className={`inline-flex items-center gap-1 font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
          <Award size={12} className={isDarkMode ? 'text-amber-400' : 'text-amber-600'} />
          <span>Polar H10 Bests</span>
        </span>
        {hasSavedRecords ? (
          <>
            <span className="tabular-nums">Peak Coupling {records.bestCoupling.toFixed(0)}%</span>
            <span className="tabular-nums">Peak 2f/3f {records.bestIntegerLock.toFixed(0)}%</span>
            <span className="tabular-nums">Best Streak {fmtDuration(records.longestStreakSec)}</span>
          </>
        ) : (
          <span className={isDarkMode ? 'text-slate-400' : 'text-slate-500'}>
            {canPersist
              ? 'Recording verified hardware session bests...'
              : isSimulating
                ? 'Simulator active -- hardware records are never overwritten by demo data.'
                : 'Connect live hardware to record persistent personal bests.'}
          </span>
        )}
      </div>
      {hasSavedRecords && (
        <button
          type="button"
          onClick={onResetSavedRecords}
          className={`text-[10px] underline shrink-0 ${
            isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          Reset Bests
        </button>
      )}
    </div>

    <div className="flex flex-wrap items-center gap-2 min-w-0">
      <button
        type="button"
        onClick={onTakeSnapshot}
        className={`${btnBase} ${btnIdle}`}
        disabled={!readiness.isReady || sqiGate.gated}
        title={
          sqiGate.gated
            ? 'Snapshot disabled while SQI artifact gate is active'
            : !readiness.isReady
              ? 'Wait for warmup before capturing snapshot'
              : 'Capture current spectral telemetry snapshot'
        }
      >
        <Camera size={12} />
        <span>Snapshot</span>
      </button>
      <button
        type="button"
        onClick={onExportCsv}
        className={`${btnBase} ${btnIdle}`}
        disabled={snapshotsCount === 0}
      >
        <Download size={12} />
        <span>CSV</span>
      </button>
      <button
        type="button"
        onClick={onExportJson}
        className={`${btnBase} ${btnIdle}`}
        disabled={snapshotsCount === 0}
      >
        <Download size={12} />
        <span>JSON</span>
      </button>
      {snapshotsCount > 0 && (
        <button
          type="button"
          onClick={onClearSnapshots}
          className={`${btnBase} ${btnIdle}`}
          title="Clear this session's snapshots"
        >
          <Trash2 size={12} />
          <span>Clear</span>
        </button>
      )}
      <span className={`text-[11px] font-mono ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
        {snapshotsCount} snapshot{snapshotsCount === 1 ? '' : 's'} this session
      </span>
    </div>

    <DualLensPanel
      laymanTitle="Seeing Your Heart's Repeating Echoes (Exploratory Visual)"
      laymanBody="When you breathe slowly and calmly near 6 breaths a minute, your heartbeat rhythm stops looking like flat noise and forms clean repeating echoes -- like harmonics on a guitar string. Each rung on the 3D braid shows one rhythm speed, and the app tests golden-ratio echoes against 199 random ratios so you can tell real structure from chance. The 3D DNA braid and golden-ratio score are exploratory visuals, not medical measurements."
      laymanTakeaway="Intuitive cue: Bright blue rungs mean clean even echoes; 'Yes' on Clears chance? means golden echoes currently rise above the random baseline."
      classicalTitle="Empirical Spectral Overtones vs. 1/f-Detrended Null Baseline"
      classicalBody="Each target frequency (2f0, 3f0, and exploratory Phi*f0, Phi^2*f0) is scored by its peak power above the local flanking-bin median background ([f - 0.045, f + 0.045] Hz excluding +/-0.012 Hz, with global 1/f^beta fallback) inside non-overlapping windows so pink-noise slope cannot bias lower frequencies. The same local-SNR score is evaluated across fixed control ratios (1.30, 1.85, 2.30 x f0) and a 199-draw spectral null ensemble (p resolution 0.005). Phi structure is flagged only as an exploratory candidate when p < 0.05, z >= 1.65, and Phi exceeds control by >= 15 points. Cepstral quefrency reveals hidden periodic echoes."
      classicalFormula="Lock(f) = clamp(log10(P_peak(f) / P_flank(f)), 0, 1) · Integer: 2f0, 3f0 · Exploratory Phi: Phi*f0, Phi^2*f0 · C(q) = |IFFT(log|FFT(RR)|)|"
      frontierTitle="Rein & McCraty Heart-DNA & Liquid-Crystalline Resonance (Exploratory)"
      frontierBody="Oschman & Oschman (2015) discuss Rein & McCraty's UV-spectroscopy experiments exploring whether coherent ~0.10 Hz cardiac rhythms correlate with conformational winding changes in DNA samples via liquid-crystalline or non-classical coupling hypotheses (Mae-Wan Ho). These remain unestablished exploratory hypotheses rather than validated human physiology. This instrument renders the B-DNA braid strictly as an exploratory visual metaphor alongside empirical Fourier overtone, cepstral, and 199-draw surrogate null checks."
      frontierCitation="Rein G & McCraty R (1993-2003), HeartMath Research · Ho MW (2008) · Oschman & Oschman (2015), J Vortex Sci Technol 2:121"
      isDarkMode={isDarkMode}
    />
  </div>
);
