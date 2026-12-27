import React, { useCallback, useRef, useState } from 'react';
import { Bookmark, Headphones, Pause, Play, VolumeX, Wind } from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import {
  IntuitiveAudioNotice,
  IntuitiveBentoCard,
  IntuitiveCommandBar,
  SegmentedReserveBar,
  getIntuitiveBentoSurface
} from '../vagalHub/IntuitiveBentoPrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import {
  drawBioinfoAlignmentDialCanvas,
  type BioinfoCoachingTone,
  type BioinfoIntuitiveStageMode,
  type BioinfoIntuitiveSummary,
  type BioinfoLiveCoaching
} from './bioinfoIntuitiveCanvas';
import type { ChannelId, ChannelProvenance } from '../../../services/bioinfo_carrierDsp';
import { decorDt } from '../../../services/motionPreference';

export interface BioinfoChannelChip {
  id: ChannelId;
  label: string;
  color: string;
  enabled: boolean;
  prov: ChannelProvenance;
}

export interface BioinfoTimelineMarkView {
  key: string;
  label: string;
  color: string;
  pctPos: number;
  bandLeftPct: number;
  bandWidthPct: number;
  row: 'top' | 'bottom';
  lane: 0 | 1;
  align: 'left' | 'center' | 'right';
  isModel?: boolean;
}

export interface BioinfoIntuitiveBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isFrozen: boolean;
  canControlPacer: boolean;
  pacerRunning: boolean;
  pacerLabel: string;
  audioOn: boolean;
  notice: string | null;
  canCaptureBaseline: boolean;
  hasBaseline: boolean;
  beatsCount: number;
  beatsNeeded: number;
  warmupPct: number;
  activeChannelCount: number;
  channels: BioinfoChannelChip[];
  timelineMarks: BioinfoTimelineMarkView[];
  summary: BioinfoIntuitiveSummary;
  coaching: BioinfoLiveCoaching;
  onToggleFreeze: () => void;
  onTogglePacer: () => void;
  onToggleChannel: (id: ChannelId) => void;
  onShowAllChannels: () => void;
  onToggleAudio: () => void;
  onCaptureBaseline: () => void;
  onClearBaseline: () => void;
  onDismissNotice: () => void;
  onPointerMoveScope: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerLeaveScope: () => void;
  onDrawScope: (ctx: CanvasDrawContext) => void;
}

const badgeToneClass = (tone: BioinfoCoachingTone, isDarkMode: boolean): string => {
  if (tone === 'teal') {
    return isDarkMode
      ? 'border-teal-500/40 bg-teal-950/35 text-teal-200'
      : 'border-teal-400/70 bg-teal-50 text-teal-800';
  }
  if (tone === 'amber') {
    return isDarkMode
      ? 'border-amber-500/40 bg-amber-950/35 text-amber-200'
      : 'border-amber-400/70 bg-amber-50 text-amber-900';
  }
  if (tone === 'sky') {
    return isDarkMode
      ? 'border-sky-500/40 bg-sky-950/35 text-sky-200'
      : 'border-sky-400/70 bg-sky-50 text-sky-800';
  }
  return isDarkMode
    ? 'border-slate-700 bg-slate-900/70 text-slate-300'
    : 'border-slate-300 bg-slate-100 text-slate-700';
};

export const BioinfoIntuitiveBento: React.FC<BioinfoIntuitiveBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isFrozen,
  canControlPacer,
  pacerRunning,
  pacerLabel,
  audioOn,
  notice,
  canCaptureBaseline,
  hasBaseline,
  beatsCount,
  beatsNeeded,
  warmupPct,
  activeChannelCount,
  channels,
  timelineMarks,
  summary: liveSummary,
  coaching,
  onToggleFreeze,
  onTogglePacer,
  onToggleChannel,
  onShowAllChannels,
  onToggleAudio,
  onCaptureBaseline,
  onClearBaseline,
  onDismissNotice,
  onPointerMoveScope,
  onPointerLeaveScope,
  onDrawScope
}) => {
  const summary = useCalmReadout(liveSummary);
  const [stageMode, setStageMode] = useState<BioinfoIntuitiveStageMode>('tracks');
  const phaseRef = useRef(0);
  const dialRef = useRef({ summary, isDarkMode });
  dialRef.current = { summary, isDarkMode };

  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const drawDial = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    phaseRef.current += decorDt(dt);
    const { summary: cur, isDarkMode: dark } = dialRef.current;
    drawBioinfoAlignmentDialCanvas(ctx, width, height, {
      pct: cur.clarityPct,
      tierTone: cur.tierTone,
      active: cur.ready,
      isDarkMode: dark,
      phaseSec: phaseRef.current
    });
  }, []);

  const pillGroupClass = isDarkMode
    ? 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-700/80 bg-slate-900/70 p-0.5'
    : 'inline-flex flex-wrap max-w-full items-center gap-0.5 rounded-xl border border-slate-300 bg-slate-100 p-0.5';

  const activePillClass = isDarkMode
    ? 'bg-teal-500/20 text-teal-200 border border-teal-500/40'
    : 'bg-white text-teal-800 border border-teal-400/70 shadow-2xs';

  const idlePillClass = isDarkMode
    ? 'text-slate-400 hover:text-slate-200 border border-transparent'
    : 'text-slate-600 hover:text-slate-900 border border-transparent';

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <IntuitiveCommandBar
        isDarkMode={isDarkMode}
        coaching={coaching}
        primary={
          <>
            <button
              type="button"
              onClick={onToggleFreeze}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                isFrozen
                  ? isDarkMode
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : isDarkMode
                    ? 'bg-teal-500 hover:bg-teal-400 text-slate-950'
                    : 'bg-teal-600 hover:bg-teal-700 text-white'
              }`}
            >
              {isFrozen ? <Play size={12} fill="currentColor" /> : <Pause size={12} />}
              <span>{isFrozen ? 'Resume Live' : 'Pause & Inspect'}</span>
            </button>

            {canControlPacer && (
              <button data-breath-twin="true"
                type="button"
                onClick={onTogglePacer}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  pacerRunning
                    ? isDarkMode
                      ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                      : 'bg-violet-50 border-violet-400 text-violet-800'
                    : isDarkMode
                      ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
                }`}
              >
                <Wind size={11} />
                <span>{pacerLabel}</span>
              </button>
            )}

            <div role="group" aria-label="Heart view mode" className={pillGroupClass}>
              {(
                [
                  { id: 'tracks', label: '4 Live Tracks' },
                  { id: 'sequence', label: 'One-Beat Sequence' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={stageMode === opt.id}
                  onClick={() => setStageMode(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    stageMode === opt.id ? activePillClass : idlePillClass
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </>
        }
        controls={
          <div role="group" aria-label="Active heartbeat tracks" className={pillGroupClass}>
            {channels.map(ch => (
              <button
                key={ch.id}
                type="button"
                aria-pressed={ch.enabled}
                onClick={() => onToggleChannel(ch.id)}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  ch.enabled ? activePillClass : idlePillClass
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: ch.enabled ? ch.color : '#64748b' }}
                  aria-hidden="true"
                />
                <span>{ch.label}</span>
              </button>
            ))}
            {activeChannelCount < 4 && (
              <button
                type="button"
                onClick={onShowAllChannels}
                className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${idlePillClass}`}
              >
                All 4
              </button>
            )}
          </div>
        }
        utilities={
          <>
            <button
              type="button"
              onClick={onToggleAudio}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                audioOn
                  ? isDarkMode
                    ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                    : 'bg-teal-50 border-teal-400 text-teal-800'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              {audioOn ? <Headphones size={12} /> : <VolumeX size={12} />}
              <span>{audioOn ? 'Carrier Tone On' : 'Carrier Tone'}</span>
            </button>

            <button
              type="button"
              onClick={onCaptureBaseline}
              disabled={!canCaptureBaseline}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap disabled:opacity-45 ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
                  : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              <Bookmark size={11} />
              <span>{hasBaseline ? 'Update Rest Ref' : 'Save Rest Ref'}</span>
            </button>

            {hasBaseline && (
              <button
                type="button"
                onClick={onClearBaseline}
                className={`inline-flex items-center rounded-xl px-2 py-1.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  isDarkMode
                    ? 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-slate-200'
                    : 'bg-white border-slate-300 text-slate-600 hover:text-slate-950'
                }`}
              >
                Clear Ref
              </button>
            )}
          </>
        }
      />

      <IntuitiveAudioNotice
        notice={notice}
        onDismiss={onDismissNotice}
        isDarkMode={isDarkMode}
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(250px,315px)_1fr] gap-3.5 min-w-0">
        <IntuitiveBentoCard
          title="VIEW ALIGNMENT"
          caption="Average clarity across active real sensors. The modeled heart twist never inflates this score."
          isDarkMode={isDarkMode}
          rightHeader={
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${badgeToneClass(
                summary.tierTone,
                isDarkMode
              )}`}
            >
              {summary.tierLabel}
            </span>
          }
        >
          <div className="w-full h-[184px] sm:h-[200px]">
            <CanvasStage
              mode="continuous"
              maxFps={60}
              onDraw={drawDial}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="Four heart views alignment clarity dial"
            />
          </div>

          <div className="flex flex-col gap-2 text-[11px]">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className={subtleText}>Sensor Track Clarity</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.sensorClarityPct}%</span>
              </div>
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-all duration-300 ${isDarkMode ? 'bg-teal-400' : 'bg-teal-600'}`}
                  style={{ width: `${summary.sensorClarityPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className={subtleText}>Beat-to-Beat Timing Lock</span>
                <span className={`font-semibold tabular-nums ${headingText}`}>{summary.timingLockPct}%</span>
              </div>
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full transition-all duration-300 ${isDarkMode ? 'bg-sky-400' : 'bg-sky-600'}`}
                  style={{ width: `${summary.timingLockPct}%` }}
                />
              </div>
            </div>
          </div>

          <SegmentedReserveBar
            pct={summary.clarityPct}
            isDarkMode={isDarkMode}
            ariaLabel="Sensor view alignment reserve bar"
          />
        </IntuitiveBentoCard>

        <div className="flex flex-col gap-3.5 min-w-0">
          <IntuitiveBentoCard
            title={stageMode === 'tracks' ? 'FOUR STACKED HEARTBEAT VIEWS' : 'ONE-BEAT SEQUENCE'}
            caption={
              stageMode === 'tracks'
                ? 'Electrical spark, chest valve tap, modeled twist, and fingertip pulse moving together in real time.'
                : 'Shows the exact order events unfold inside one clean heartbeat from spark to fingertip arrival.'
            }
            isDarkMode={isDarkMode}
            rightHeader={
              <span className={`text-[11px] font-medium whitespace-nowrap ${subtleText}`}>
                {isFrozen ? 'Paused' : 'Live sync'}
              </span>
            }
          >
            {stageMode === 'tracks' ? (
              <div
                onPointerMove={onPointerMoveScope}
                onPointerLeave={onPointerLeaveScope}
                className={`w-full h-[224px] sm:h-[244px] rounded-xl border overflow-hidden cursor-crosshair ${innerSurface}`}
              >
                <CanvasStage
                  mode="continuous"
                  maxFps={60}
                  onDraw={onDrawScope}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="Four stacked heartbeat views scope"
                />
              </div>
            ) : (
              <div
                className={`w-full min-h-[224px] sm:min-h-[244px] rounded-xl border p-4 flex flex-col justify-center gap-4 ${innerSurface}`}
              >
                {beatsCount < beatsNeeded ? (
                  <div className="space-y-2">
                    <div className={`flex items-center justify-between text-xs ${subtleText}`}>
                      <span>
                        {beatsCount === 0
                          ? 'Waiting for heartbeats to map the sequence...'
                          : `Gathering clean heartbeats (${beatsCount} of ${beatsNeeded})...`}
                      </span>
                      <span className="tabular-nums font-medium">{warmupPct}%</span>
                    </div>
                    <div className={`h-2 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                      <div
                        className="h-full rounded-full bg-teal-500 transition-all duration-300"
                        style={{ width: `${warmupPct}%` }}
                      />
                    </div>
                  </div>
                ) : timelineMarks.length <= 1 ? (
                  <p className={`text-xs ${subtleText}`}>
                    Heartbeats arriving -- waiting for timing markers from active sensors.
                  </p>
                ) : (
                  <>
                    <div className="relative h-28 mx-2">
                      <div
                        className={`absolute left-0 right-0 top-[53px] h-px ${
                          isDarkMode ? 'bg-slate-700' : 'bg-slate-300'
                        }`}
                      />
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
                                className="absolute top-[47px] h-3 rounded-sm"
                                style={{
                                  left: `${m.bandLeftPct}%`,
                                  width: `${m.bandWidthPct}%`,
                                  backgroundColor: m.color,
                                  opacity: 0.22,
                                  transition: 'left 0.5s ease, width 0.5s ease'
                                }}
                              />
                            )}
                            <div
                              className="absolute top-[47px] w-3 h-3 -ml-[6px] rounded-full border-2"
                              style={{
                                left: `${m.pctPos}%`,
                                backgroundColor: m.isModel ? 'transparent' : m.color,
                                borderColor: m.color,
                                transition: 'left 0.5s ease'
                              }}
                            />
                            <div
                              className={`absolute text-[11px] font-medium whitespace-nowrap ${transformCls} ${
                                m.row === 'top'
                                  ? m.lane === 0
                                    ? 'top-[22px]'
                                    : 'top-[4px]'
                                  : m.lane === 0
                                    ? 'top-[66px]'
                                    : 'top-[84px]'
                              }`}
                              style={{
                                left: `${m.pctPos}%`,
                                color: m.color,
                                transition: 'left 0.5s ease'
                              }}
                            >
                              {m.label}
                            </div>
                          </React.Fragment>
                        );
                      })}
                    </div>
                    <p className={`text-[11px] leading-relaxed ${subtleText}`}>
                      Filled dots mark real or demo sensor events. An open amber ring marks the modeled heart twist.
                    </p>
                  </>
                )}
              </div>
            )}
          </IntuitiveBentoCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
            <IntuitiveBentoCard title="ACTIVE HEART TRACKS" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tracking-tight tabular-nums ${headingText}`}>
                {summary.activeTracksDisplay}
              </div>
              <p className={`text-[11px] leading-snug ${subtleText}`}>{summary.activeTracksSub}</p>
            </IntuitiveBentoCard>

            <IntuitiveBentoCard title="SPARK-TO-PULSE TIMING" isDarkMode={isDarkMode}>
              <div className={`text-2xl font-bold tracking-tight tabular-nums ${headingText}`}>
                {summary.transitDisplay}
              </div>
              <p className={`text-[11px] leading-snug ${subtleText}`}>{summary.transitSub}</p>
            </IntuitiveBentoCard>
          </div>
        </div>
      </div>
    </div>
  );
};
