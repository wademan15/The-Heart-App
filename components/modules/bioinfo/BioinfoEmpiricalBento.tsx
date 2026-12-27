import React from 'react';
import {
  AlertTriangle,
  Bookmark,
  Download,
  Headphones,
  Pause,
  Play,
  VolumeX,
  Wind,
  X
} from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout, type MetricProvenance } from '../../shared/DualLensCard';
import { ActionToggleButton, ModuleActionStrip } from '../../shared/ModuleTemplatePrimitives';
import { CalmText } from '../../shared/CalmText';
import type {
  CarrierBaselineSnapshot,
  ChannelId,
  ChannelProvenance,
  SourceMode
} from '../../../services/bioinfo_carrierDsp';
import type { BioinfoChannelChip, BioinfoTimelineMarkView } from './BioinfoIntuitiveBento';
import { readableInk } from '../../../services/themeRuntime';

export type BioinfoMatrixCellView =
  | { kind: 'diag' }
  | { kind: 'off' }
  | { kind: 'warming'; have: number; need: number }
  | { kind: 'na' }
  | { kind: 'val'; stability: number; lagMs: number; jitterMs: number; n: number; model?: boolean };

export interface BioinfoEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isFrozen: boolean;
  isHardwareMode: boolean;
  sourceMode: SourceMode;
  sqiSignalNoisy: boolean;
  sqiArtifactPct: number;
  audioNotice: string | null;
  baselineNotice: string | null;
  channels: BioinfoChannelChip[];
  activeIdsCount: number;
  sensorLiveCount: number;
  compositeQuality: number | null;
  warmingUp: boolean;
  warmupPct: number;
  beatsCount: number;
  beatsNeeded: number;
  rrMeanMs: number | null;
  rrSdMs: number | null;
  bpm: number;
  pttMeanMs: number | null;
  pttSdMs: number | null;
  pttPairedCount: number;
  pttProvenance: MetricProvenance;
  kpiProvenance: MetricProvenance;
  couplingStability: number | null;
  weakestSummary: string | null;
  activeBaseline: CarrierBaselineSnapshot | null;
  deltaPepMs: number | null;
  deltaPttMs: number | null;
  canControlPacer: boolean;
  pacerRunning: boolean;
  pacerLabel: string;
  chestRespBpm?: number;
  audioOn: boolean;
  scgLiveForNote: boolean;
  timelineMarks: (BioinfoTimelineMarkView & { ms: number; spread: number })[];
  matrix: BioinfoMatrixCellView[][];
  copy: {
    sqiBanner: string;
    simNotice: string;
    timelineHeading: string;
    matrixHeading: string;
    matrixFormula: string;
    compositeLabel: string;
    pttLabel: string;
    couplingLabel: string;
    weakestPrefix: string;
  };
  onDismissNotice: () => void;
  onToggleChannel: (id: ChannelId) => void;
  onShowAllChannels: () => void;
  onTogglePacer: () => void;
  onToggleAudio: () => void;
  onToggleFreeze: () => void;
  onExportCsv: () => void;
  onCaptureBaseline: () => void;
  onClearBaseline: () => void;
  onPointerMoveScope: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerLeaveScope: () => void;
  onDrawScope: (ctx: CanvasDrawContext) => void;
}

const renderEmpiricalProvBadge = (p: ChannelProvenance, isDarkMode: boolean) => {
  const map: Record<ChannelProvenance, { text: string; cls: string }> = {
    MEASURED: {
      text: 'measured',
      cls: isDarkMode
        ? 'text-emerald-300 border-emerald-700/80 bg-emerald-950/30'
        : 'text-emerald-800 border-emerald-300 bg-emerald-50'
    },
    SIMULATED: {
      text: 'simulated',
      cls: isDarkMode
        ? 'text-sky-300 border-sky-700/80 bg-sky-950/30'
        : 'text-sky-800 border-sky-300 bg-sky-50'
    },
    SCHEMATIC: {
      text: 'beat times',
      cls: isDarkMode
        ? 'text-cyan-300 border-cyan-700/80 bg-cyan-950/30'
        : 'text-cyan-800 border-cyan-300 bg-cyan-50'
    },
    MODEL: {
      text: 'model',
      cls: isDarkMode
        ? 'text-amber-300 border-amber-700/80 bg-amber-950/30'
        : 'text-amber-800 border-amber-300 bg-amber-50'
    },
    WARMING_UP: {
      text: 'warmup',
      cls: isDarkMode
        ? 'text-violet-300 border-violet-700/80 bg-violet-950/30'
        : 'text-violet-800 border-violet-300 bg-violet-50'
    },
    UNAVAILABLE: {
      text: 'unavailable',
      cls: isDarkMode
        ? 'text-slate-400 border-slate-700 bg-slate-900/50'
        : 'text-slate-500 border-slate-300 bg-slate-100'
    }
  };
  const item = map[p];
  return (
    <span className={`px-1.5 py-0.5 rounded border text-[9px] leading-none font-mono ${item.cls}`}>
      {item.text}
    </span>
  );
};

export const BioinfoEmpiricalBento: React.FC<BioinfoEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isFrozen,
  isHardwareMode,
  sourceMode,
  sqiSignalNoisy,
  sqiArtifactPct,
  audioNotice,
  baselineNotice,
  channels,
  activeIdsCount,
  sensorLiveCount,
  compositeQuality,
  warmingUp,
  warmupPct,
  beatsCount,
  beatsNeeded,
  rrMeanMs,
  rrSdMs,
  bpm,
  pttMeanMs,
  pttSdMs,
  pttPairedCount,
  pttProvenance,
  kpiProvenance,
  couplingStability,
  weakestSummary,
  activeBaseline,
  deltaPepMs,
  deltaPttMs,
  canControlPacer,
  pacerRunning,
  pacerLabel,
  chestRespBpm,
  audioOn,
  scgLiveForNote,
  timelineMarks,
  matrix,
  copy,
  onDismissNotice,
  onToggleChannel,
  onShowAllChannels,
  onTogglePacer,
  onToggleAudio,
  onToggleFreeze,
  onExportCsv,
  onCaptureBaseline,
  onClearBaseline,
  onPointerMoveScope,
  onPointerLeaveScope,
  onDrawScope
}) => {
  const panelCls = isDarkMode
    ? 'bg-slate-900/45 border-slate-800/85'
    : 'bg-slate-50 border-slate-200';
  const mutedTextCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const subtleTextCls = 'text-slate-500';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {sqiSignalNoisy && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
            isDarkMode
              ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
              : 'border-amber-400 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
            <span className="font-medium leading-snug break-words">{copy.sqiBanner}</span>
          </div>
          <span className="font-mono text-[10px] shrink-0">
            {sqiArtifactPct > 0 ? `${sqiArtifactPct}% artifacts` : 'Epoch gated'}
          </span>
        </div>
      )}

      {sourceMode === 'SIMULATOR' && (
        <div
          className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
            isDarkMode
              ? 'border-sky-500/35 bg-sky-950/25 text-sky-200'
              : 'border-sky-300 bg-sky-50 text-sky-900'
          }`}
        >
          <span className="leading-snug break-words">{copy.simNotice}</span>
          <span className="font-mono text-[10px] uppercase tracking-wider shrink-0 opacity-85">
            SIMULATED
          </span>
        </div>
      )}

      {(audioNotice || baselineNotice) && (
        <div
          role="status"
          className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
            isDarkMode
              ? 'border-cyan-500/35 bg-cyan-950/25 text-cyan-200'
              : 'border-cyan-300 bg-cyan-50 text-cyan-900'
          }`}
        >
          <span className="leading-snug break-words">{audioNotice || baselineNotice}</span>
          <button
            type="button"
            onClick={onDismissNotice}
            aria-label="Dismiss notice"
            className="p-0.5 rounded opacity-75 hover:opacity-100 shrink-0"
          >
            <X size={12} />
          </button>
        </div>
      )}

      <ModuleActionStrip
        left={
          <>
            {channels.map(ch => (
              <button
                key={ch.id}
                type="button"
                aria-pressed={ch.enabled}
                onClick={() => onToggleChannel(ch.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                  ch.enabled
                    ? isDarkMode
                      ? 'bg-slate-800/90 text-slate-100 border-slate-700'
                      : 'bg-white text-slate-900 border-slate-300 shadow-sm'
                    : isDarkMode
                      ? 'bg-slate-900/40 text-slate-500 border-slate-800/70'
                      : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-sm shrink-0"
                  style={{ backgroundColor: ch.enabled ? ch.color : '#64748b' }}
                />
                <span>{ch.label}</span>
                {renderEmpiricalProvBadge(ch.prov, isDarkMode)}
              </button>
            ))}
            {activeIdsCount < 4 && (
              <button
                type="button"
                onClick={onShowAllChannels}
                className={`text-[11px] font-mono px-2 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                    : 'border-slate-200 text-slate-700 hover:text-slate-950 hover:border-slate-300'
                }`}
              >
                Show all 4
              </button>
            )}
          </>
        }
        right={
          <>
            {canControlPacer ? (
              <ActionToggleButton
                active={pacerRunning}
                onClick={onTogglePacer}
                icon={<Wind size={11} />}
                label={pacerLabel}
                accent="violet"
                isDarkMode={isDarkMode}
                title="Link to the app's unified Breath Pacer (never starts a duplicate pacer)"
              />
            ) : chestRespBpm && chestRespBpm >= 3 && chestRespBpm <= 30 ? (
              <span
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono whitespace-nowrap shrink-0 ${panelCls} ${mutedTextCls}`}
              >
                <Wind size={11} />
                Chest {chestRespBpm.toFixed(1)}/m
              </span>
            ) : null}

            <ActionToggleButton
              active={audioOn}
              onClick={onToggleAudio}
              icon={audioOn ? <Headphones size={11} /> : <VolumeX size={11} />}
              label={audioOn ? 'Carrier Audio On' : 'Carrier Audio'}
              accent="cyan"
              isDarkMode={isDarkMode}
              title="Opt-in stereo 128 Hz carrier bed synced to master volume and mute"
            />

            <ActionToggleButton
              active={isFrozen}
              onClick={onToggleFreeze}
              icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
              label={isFrozen ? 'Resume' : 'Freeze'}
              accent="amber"
              isDarkMode={isDarkMode}
            />

            <ActionToggleButton
              active={false}
              onClick={onExportCsv}
              disabled={beatsCount === 0}
              icon={<Download size={11} />}
              label="CSV"
              accent="cyan"
              isDarkMode={isDarkMode}
              title="Export multi-channel beat timing ledger to CSV"
            />
          </>
        }
      />

      <div
        onPointerMove={onPointerMoveScope}
        onPointerLeave={onPointerLeaveScope}
        className={`w-full h-72 rounded-xl border overflow-hidden cursor-crosshair ${
          isDarkMode ? 'bg-[#070a11] border-slate-800/85' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <CanvasStage
          mode="continuous"
          maxFps={60}
          onDraw={onDrawScope}
          isMinimized={isHidden}
          isPowered={isPowered}
          ariaLabel="Four-lane 60 fps cardiac signal scope: ECG, thoracic SCG, modeled LV torsion, and optical PPG"
        />
      </div>

      <div className={`rounded-lg border p-3 min-w-0 ${panelCls}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 text-[11px] font-mono">
          <span className={mutedTextCls}>{copy.timelineHeading}</span>
          <div className="flex flex-wrap items-center gap-2">
            <span className={subtleTextCls}>
              <CalmText>
                {`${beatsCount} beats${
                  rrMeanMs !== null && rrSdMs !== null
                    ? ` · RR ${Math.round(rrMeanMs)}±${Math.round(rrSdMs)} ms`
                    : bpm > 0
                      ? ` · ${Math.round(bpm)} bpm`
                      : ''
                }`}
              </CalmText>
            </span>
            <button
              type="button"
              onClick={onCaptureBaseline}
              disabled={sqiSignalNoisy || beatsCount < beatsNeeded}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                isDarkMode
                  ? 'border-slate-700 bg-slate-900/70 text-slate-200 hover:border-cyan-500/60'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-cyan-500'
              }`}
              title={
                isHardwareMode
                  ? 'Save current resting intervals to local hardware baseline'
                  : 'Capture session-only baseline (never persisted in demo mode)'
              }
            >
              <Bookmark size={10} />
              <span>{activeBaseline ? 'Update Baseline' : 'Set Baseline'}</span>
            </button>
            {activeBaseline && (
              <button
                type="button"
                onClick={onClearBaseline}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono whitespace-nowrap ${
                  isDarkMode
                    ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                    : 'border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {beatsCount < beatsNeeded ? (
          <div className="py-2 space-y-1.5">
            <div className={`flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono ${mutedTextCls}`}>
              <span>
                {beatsCount === 0
                  ? 'Awaiting clean beats with QRS / R-AO / PAT timing...'
                  : `Warming up beat ledger (${beatsCount}/${beatsNeeded} clean beats)...`}
              </span>
              <span className="tabular-nums">{warmupPct}%</span>
            </div>
            <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full rounded-full bg-cyan-500 transition-all duration-300"
                style={{ width: `${warmupPct}%` }}
              />
            </div>
          </div>
        ) : timelineMarks.length <= 1 ? (
          <div className={`text-[11px] font-mono py-2 ${subtleTextCls}`}>
            Beats detected -- awaiting QRS/QT, SCG R-AO, or optical PAT fiducials.
          </div>
        ) : (
          <div className="relative h-24 mx-1">
            <div className={`absolute left-0 right-0 top-[45px] h-px ${isDarkMode ? 'bg-slate-700' : 'bg-slate-300'}`} />
            {timelineMarks.map(m => {
              const transformCls =
                m.align === 'left'
                  ? 'translate-x-0'
                  : m.align === 'right'
                    ? '-translate-x-full'
                    : '-translate-x-1/2';
              return (
                <React.Fragment key={m.key}>
                  {m.bandWidthPct > 0 && (
                    <div
                      className="absolute top-[39px] h-3 rounded-sm"
                      style={{
                        left: `${m.bandLeftPct}%`,
                        width: `${m.bandWidthPct}%`,
                        backgroundColor: m.color,
                        opacity: 0.2,
                        transition: 'left 0.6s ease, width 0.6s ease'
                      }}
                    />
                  )}
                  <div
                    className="absolute top-[40px] w-2.5 h-2.5 -ml-[5px] rounded-full border"
                    style={{
                      left: `${m.pctPos}%`,
                      backgroundColor: m.isModel ? 'transparent' : m.color,
                      borderColor: m.color,
                      transition: 'left 0.6s ease'
                    }}
                  />
                  <div
                    className={`absolute text-[10px] font-mono whitespace-nowrap ${transformCls} ${
                      m.row === 'top'
                        ? m.lane === 0
                          ? 'top-[18px]'
                          : 'top-[2px]'
                        : m.lane === 0
                          ? 'top-[56px]'
                          : 'top-[72px]'
                    }`}
                    style={{
                      left: `${m.pctPos}%`,
                      color: readableInk(m.color),
                      transition: 'left 0.6s ease'
                    }}
                  >
                    {m.label}
                    {m.ms > 0 ? ` ${Math.round(m.ms)}` : ''}
                    {m.spread > 0 ? `±${Math.round(m.spread)}` : ''}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        )}

        {activeBaseline && (
          <div
            className={`mt-2 pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono ${
              isDarkMode ? 'border-slate-800/80 text-slate-300' : 'border-slate-200 text-slate-700'
            }`}
          >
            <span className={subtleTextCls}>
              {isHardwareMode ? 'Hardware baseline' : 'Session baseline (unsaved)'}:
              {activeBaseline.pepMs !== null ? ` R-AO ${activeBaseline.pepMs} ms` : ''}
              {activeBaseline.pttMs !== null ? ` · PTT ${activeBaseline.pttMs} ms` : ''}
              {activeBaseline.compositeQuality !== null
                ? ` · Clarity ${activeBaseline.compositeQuality}%`
                : ''}
            </span>
            {(deltaPepMs !== null || deltaPttMs !== null) && (
              <span className={isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}>
                {deltaPepMs !== null ? `dR-AO ${deltaPepMs >= 0 ? '+' : ''}${deltaPepMs} ms` : ''}
                {deltaPepMs !== null && deltaPttMs !== null ? ' · ' : ''}
                {deltaPttMs !== null ? `dPTT ${deltaPttMs >= 0 ? '+' : ''}${deltaPttMs} ms` : ''}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 min-w-0">
        <div className="grid grid-cols-2 md:grid-cols-1 gap-2.5 min-w-0">
          <MetricReadout
            label={copy.compositeLabel}
            value={
              compositeQuality !== null
                ? compositeQuality
                : warmingUp
                  ? 'Warmup'
                  : '--'
            }
            unit={compositeQuality !== null ? '%' : ''}
            sublabel={
              warmingUp && compositeQuality === null
                ? `${beatsCount}/${beatsNeeded} beats · torsion excluded`
                : sourceMode === 'SIMULATOR'
                  ? `${sensorLiveCount} sim channel(s) · torsion excluded`
                  : `${sensorLiveCount} sensor channel(s) · torsion excluded`
            }
            tooltip="Mean signal quality across enabled measured/simulated sensor channels (ECG, SCG, PPG). Forward HVMB torsion model is excluded."
            provenance={kpiProvenance}
            accentColor={
              compositeQuality !== null && compositeQuality >= 70
                ? isDarkMode
                  ? '#34d399'
                  : '#059669'
                : undefined
            }
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.pttLabel}
            value={pttMeanMs !== null ? pttMeanMs : '--'}
            unit={pttMeanMs !== null ? 'ms' : ''}
            sublabel={
              pttMeanMs !== null
                ? pttSdMs !== null && pttPairedCount >= 2
                  ? `±${Math.round(pttSdMs)} ms across ${pttPairedCount} paired beats`
                  : 'paired PAT - R-AO'
                : 'requires live SCG + optical PPG'
            }
            tooltip="Per-beat arterial Pulse Transit Time (PAT - R-AO) isolating vascular wave transit from the delay before the valve opens."
            provenance={pttProvenance}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.couplingLabel}
            value={couplingStability !== null ? couplingStability : '--'}
            unit={couplingStability !== null ? '%' : ''}
            sublabel={weakestSummary ?? 'mean non-model sensor pair stability'}
            tooltip="Mean beat-to-beat lag stability across active non-model sensor pairs (ECG-SCG, ECG-PPG, SCG-PPG)."
            provenance={kpiProvenance}
            isDarkMode={isDarkMode}
          />
        </div>

        <div className={`md:col-span-2 rounded-lg border p-3 min-w-0 ${panelCls}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px] font-mono">
            <span className={mutedTextCls}>{copy.matrixHeading}</span>
            <span className={subtleTextCls}>{copy.matrixFormula}</span>
          </div>

          <div className="grid grid-cols-5 gap-1 text-[10px] font-mono tabular-nums text-center min-w-0">
            <div />
            {channels.map(c => (
              <div
                key={c.id}
                className="leading-tight break-words py-1 font-medium"
                style={{ color: readableInk(c.enabled ? c.color : '#64748b') }}
              >
                {c.label}
              </div>
            ))}
            {channels.map((rowCh, rIdx) => (
              <React.Fragment key={rowCh.id}>
                <div
                  className="text-left py-1.5 leading-tight break-words font-medium"
                  style={{ color: rowCh.enabled ? rowCh.color : '#64748b' }}
                >
                  {rowCh.label}
                </div>
                {matrix[rIdx].map((cell, cIdx) => {
                  const base = `py-1 px-0.5 rounded border min-h-[2.5rem] flex flex-col items-center justify-center min-w-0 ${
                    isDarkMode
                      ? 'border-slate-800/80 text-slate-100'
                      : 'border-slate-200 text-slate-900'
                  }`;
                  if (cell.kind === 'diag') {
                    return (
                      <div
                        key={cIdx}
                        className={base}
                        style={{
                          backgroundColor: isDarkMode
                            ? 'rgba(148,163,184,0.08)'
                            : 'rgba(15,23,42,0.05)'
                        }}
                      />
                    );
                  }
                  if (cell.kind === 'off') {
                    return (
                      <div key={cIdx} className={`${base} ${subtleTextCls}`} title="Channel disabled">
                        ·
                      </div>
                    );
                  }
                  if (cell.kind === 'warming') {
                    return (
                      <div
                        key={cIdx}
                        className={`${base} ${isDarkMode ? 'text-violet-300' : 'text-violet-700'}`}
                        title={`Warming up: ${cell.have} of ${cell.need} clean beats`}
                      >
                        <span className="text-[9px]">
                          {cell.have}/{cell.need}
                        </span>
                      </div>
                    );
                  }
                  if (cell.kind === 'na') {
                    return (
                      <div
                        key={cIdx}
                        className={`${base} ${subtleTextCls}`}
                        title="Channel unavailable or insufficient paired beats"
                      >
                        --
                      </div>
                    );
                  }
                  const op = Math.max(0.08, (cell.stability / 100) * (isDarkMode ? 0.36 : 0.24));
                  return (
                    <div
                      key={cIdx}
                      className={base}
                      title={`Lag ${cell.lagMs} ms, SD ±${cell.jitterMs} ms across ${cell.n} beats${
                        cell.model ? ' (includes HVMB torsion model)' : ''
                      }`}
                      style={{
                        backgroundColor: isDarkMode
                          ? `rgba(6, 182, 212, ${op.toFixed(2)})`
                          : `rgba(8, 145, 178, ${op.toFixed(2)})`,
                        transition: 'background-color 0.6s ease'
                      }}
                    >
                      <span className="font-semibold">
                        {cell.stability}
                        {cell.model ? '*' : ''}
                      </span>
                      <span className={`text-[9px] ${mutedTextCls}`}>
                        {cell.lagMs > 0 ? '+' : ''}
                        {cell.lagMs}ms
                      </span>
                    </div>
                  );
                })}
              </React.Fragment>
            ))}
          </div>

          <div className={`mt-2.5 text-[10px] font-mono leading-relaxed break-words ${subtleTextCls}`}>
            {`* torsion lag is ${
              scgLiveForNote ? 'SCG-anchored (R-AO + 0.78*LVET)' : 'QT-modeled (0.9*QT)'
            }. Lag = column event - row event. Requires >=${beatsNeeded} clean beats with both channels; SQI-rejected beats are excluded.`}
          </div>
        </div>
      </div>

      <DualLensPanel
        laymanTitle="Four Live Tracks of One Heartbeat"
        laymanBody="Every heartbeat fires an electrical spark, makes a physical thump in your chest, twists the heart muscle like wringing a towel, and sends a pulse wave to your fingertip. Stacking all four tracks side by side shows which sensors are truly measuring you right now, which one is a computer model, and how steadily they stay in step."
        laymanTakeaway="Intuitive cue: Keep still and breathe smoothly around 6 breaths per minute; watch real sensor clarity stay high and pairwise lag numbers settle steadily."
        classicalTitle="Multi-Modal Cardiac Electromechanical Coupling"
        classicalBody="Each cardiac cycle generates phase-locked signatures in strict physiological order: electrical depolarization (ECG R-peak), aortic valve opening on the chest motion (SCG R-AO), and peripheral pulse foot arrival (optical PPG PAT). True per-beat PTT = PAT - (R-AO) isolates arterial transit from electromechanical delay. Beat-to-beat lag SD quantifies coupling steadiness, while LV apical torsion is rendered explicitly as an HVMB forward model excluded from composite sensor quality."
        classicalFormula="PTT = PAT - (R-AO) · Stability = 100 * exp(-sigma_lag / 20 ms)"
        frontierTitle="Cardiac Bioinformation Reference Carrier Hypothesis"
        frontierBody="Burleson & Schwartz (2005, Fig. 2) proposed that helical myocardial torsion, electromagnetic dipole radiation, acoustic valve recoil, and arterial pressure waves act together as a synchronized systemic reference carrier providing a coherent timing scaffold across peripheral tissues. The heuristic dB carrier index in this lens is an exploratory transform of composite sensor quality rather than a calibrated physical SNR."
        frontierCitation="Burleson & Schwartz (2005) Medical Hypotheses 64:1109-1116, Fig. 2"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
