import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Circle,
  Compass,
  ImageDown,
  Pause,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import {
  computeComfortBand,
  computeRhythmPath,
  type CalmPracticeEntry
} from '../../services/calmSessionJournal';
import { computeOptimalResonance, loadCoherenceSessions } from '../../services/coherenceMemory';
import { getPersonalResonanceProfile } from '../../services/resonanceProfileStore';

export type JourneySubTab = 'progress' | 'sessions';

interface JourneyHubViewProps {
  calmJournal: CalmPracticeEntry[];
  onUndoEntry: (id: string) => void;
  onOpenSweetSpot: () => void;
  onOpenCoherenceMemory: () => void;
  onExportSessionPng: () => void;
  isConnected: boolean;
  isSimulating: boolean;
  isRecordingSession: boolean;
  recordingElapsedSec: number;
  onToggleRecordSession: () => void;
  hasLoadedRecording: boolean;
  isReplaying: boolean;
  isReplayPaused: boolean;
  replayProgressMs: number;
  replayDurationMs: number;
  replaySpeed: 1 | 2;
  onToggleReplay: () => void;
  onStopReplay: () => void;
  onSeekReplay: (ms: number) => void;
  onToggleReplaySpeed: () => void;
  onLoadRecordingFile: (file: File) => void;
  primaryColor: string;
  isDarkMode: boolean;
}

function fmtMmSs(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${sec % 60 < 10 ? '0' : ''}${sec % 60}`;
}

export const JourneyHubView: React.FC<JourneyHubViewProps> = ({
  calmJournal,
  onUndoEntry,
  onOpenSweetSpot,
  onOpenCoherenceMemory,
  onExportSessionPng,
  isConnected,
  isSimulating,
  isRecordingSession,
  recordingElapsedSec,
  onToggleRecordSession,
  hasLoadedRecording,
  isReplaying,
  isReplayPaused,
  replayProgressMs,
  replayDurationMs,
  replaySpeed,
  onToggleReplay,
  onStopReplay,
  onSeekReplay,
  onToggleReplaySpeed,
  onLoadRecordingFile,
  primaryColor,
  isDarkMode
}) => {
  const [subTab, setSubTab] = useState<JourneySubTab>('progress');
  const fileRef = useRef<HTMLInputElement>(null);

  const rhythm = useMemo(() => computeRhythmPath(calmJournal), [calmJournal]);
  const comfort = useMemo(() => computeComfortBand(calmJournal), [calmJournal]);
  const personalProfile = useMemo(() => getPersonalResonanceProfile(), [calmJournal.length]);
  const optimalRec = useMemo(() => {
    try {
      return computeOptimalResonance(loadCoherenceSessions());
    } catch {
      return null;
    }
  }, [calmJournal.length]);

  const sweetSpotRate =
    personalProfile?.rateBpm ||
    (optimalRec && optimalRec.recommendedCadenceBpm > 0 ? optimalRec.recommendedCadenceBpm : null);

  const cardCls = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.80)]';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const btnCls = isDarkMode
    ? 'border-slate-800 bg-slate-900/75 text-slate-300 hover:text-white hover:border-slate-700'
    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300';

  return (
    <div className="max-w-[980px] w-full mx-auto space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={`text-xl sm:text-2xl font-bold tracking-tight ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
            Journey
          </h1>
          <p className={`text-xs mt-0.5 ${mutedCls}`}>
            {rhythm.statusLabel}
          </p>
        </div>

        <div
          className={`inline-flex items-center p-0.5 rounded-lg border ${
            isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={() => setSubTab('progress')}
            className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
              subTab === 'progress'
                ? isDarkMode
                  ? 'bg-slate-800 text-cyan-200'
                  : 'bg-white text-slate-900 shadow-sm'
                : mutedCls
            }`}
          >
            Progress
          </button>
          <button
            type="button"
            onClick={() => setSubTab('sessions')}
            className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
              subTab === 'sessions'
                ? isDarkMode
                  ? 'bg-slate-800 text-cyan-200'
                  : 'bg-white text-slate-900 shadow-sm'
                : mutedCls
            }`}
          >
            {`Sessions (${calmJournal.length})`}
          </button>
        </div>
      </div>

      {subTab === 'progress' ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className={`rounded-2xl border p-4 space-y-1.5 ${cardCls}`}>
              <div className={`text-xs font-medium ${mutedCls}`}>Personal Sweet Spot</div>
              <div className="text-2xl font-mono font-bold tabular-nums" style={{ color: primaryColor }}>
                {sweetSpotRate ? `${sweetSpotRate.toFixed(1)}/m` : 'Find'}
              </div>
              <button
                type="button"
                onClick={onOpenSweetSpot}
                className="text-xs font-medium inline-flex items-center gap-1 hover:underline"
                style={{ color: primaryColor }}
              >
                <Compass size={12} />
                <span>{sweetSpotRate ? 'Recalibrate (5m)' : 'Find Sweet Spot (5m)'}</span>
              </button>
            </div>

            <div className={`rounded-2xl border p-4 space-y-1.5 ${cardCls}`}>
              <div className={`text-xs font-medium ${mutedCls}`}>7-Day Momentum</div>
              <div className={`text-2xl font-mono font-bold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                {`${rhythm.activeDays7d} / 7 days`}
              </div>
              <div className={`text-xs ${mutedCls}`}>
                {rhythm.chainDays > 0
                  ? `${rhythm.chainDays}-day rhythm${rhythm.restDayProtected ? ' (rest day saved)' : ''}`
                  : 'Start a paced session anytime'}
              </div>
            </div>

            <div className={`rounded-2xl border p-4 space-y-1.5 ${cardCls}`}>
              <div className={`text-xs font-medium ${mutedCls}`}>Comfort Band</div>
              <div className={`text-2xl font-mono font-bold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                {comfort.count7d >= 2 ? `${comfort.low}-${comfort.high}` : `${calmJournal.length} logged`}
              </div>
              <div className={`text-xs leading-snug ${mutedCls}`}>{comfort.summaryText}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenCoherenceMemory}
            className={`w-full rounded-2xl border p-4 flex items-center justify-between gap-3 text-left transition-colors ${cardCls} ${
              isDarkMode ? 'hover:border-cyan-500/40' : 'hover:border-cyan-500/60'
            }`}
          >
            <div className="min-w-0 space-y-0.5">
              <div className={`text-sm font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                Adaptive Coherence Memory &amp; Trends
              </div>
              <p className={`text-xs ${mutedCls}`}>
                Long-term baselines, circadian z-scores, and CSV / JSON archive inside Lab.
              </p>
            </div>
            <ArrowRight size={16} className="shrink-0" style={{ color: primaryColor }} />
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Flight Recorder & Export */}
          <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className={`text-sm font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                  Session Capture &amp; Replay
                </div>
                <div className={`text-xs ${mutedCls}`}>
                  Record raw ECG/ACC/RR streams (.json), replay saved files, or export a PNG summary card.
                </div>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (f) onLoadRecordingFile(f);
                  e.target.value = '';
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onToggleRecordSession}
                disabled={!isRecordingSession && !isConnected && !isSimulating}
                className={`h-9 px-3 rounded-lg border text-xs font-mono inline-flex items-center gap-1.5 disabled:opacity-45 ${
                  isRecordingSession
                    ? isDarkMode
                      ? 'border-rose-500/60 bg-rose-500/20 text-rose-300'
                      : 'border-rose-400 bg-rose-50 text-rose-700'
                    : btnCls
                }`}
              >
                {isRecordingSession ? (
                  <>
                    <Square size={9} fill="currentColor" />
                    <span>{`Stop & Save ${fmtMmSs(recordingElapsedSec * 1000)}`}</span>
                  </>
                ) : (
                  <>
                    <Circle size={9} fill="currentColor" className="text-rose-500" />
                    <span>Rec Raw</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className={`h-9 px-3 rounded-lg border text-xs font-mono inline-flex items-center gap-1.5 ${btnCls}`}
              >
                <Upload size={12} />
                <span>Load .json</span>
              </button>

              {hasLoadedRecording && !isReplaying && (
                <button
                  type="button"
                  onClick={onToggleReplay}
                  className={`h-9 px-3 rounded-lg border text-xs font-mono inline-flex items-center gap-1.5 ${btnCls}`}
                >
                  <RotateCcw size={12} />
                  <span>Replay</span>
                </button>
              )}

              <button
                type="button"
                onClick={onExportSessionPng}
                className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${btnCls}`}
              >
                <ImageDown size={13} />
                <span>PNG Card</span>
              </button>
            </div>

            {isReplaying && (
              <div className={`p-3 rounded-xl border space-y-2 ${isDarkMode ? 'border-cyan-500/35 bg-cyan-500/10' : 'border-cyan-300 bg-cyan-50/70'}`}>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleReplay}
                    className={`h-8 px-2.5 rounded-lg border text-xs font-mono inline-flex items-center gap-1 ${btnCls}`}
                  >
                    {isReplayPaused ? <Play size={11} fill="currentColor" /> : <Pause size={11} fill="currentColor" />}
                    <span>{isReplayPaused ? 'Resume' : 'Pause'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggleReplaySpeed}
                    className={`h-8 px-2 rounded-lg border text-xs font-mono ${btnCls}`}
                  >
                    {`${replaySpeed}x`}
                  </button>
                  <span className={`text-xs font-mono tabular-nums ml-auto ${mutedCls}`}>
                    {`${fmtMmSs(replayProgressMs)} / ${fmtMmSs(replayDurationMs)}`}
                  </span>
                  <button
                    type="button"
                    onClick={onStopReplay}
                    aria-label="Exit replay"
                    className={`h-8 w-8 rounded-lg border inline-flex items-center justify-center ${btnCls}`}
                  >
                    <X size={13} />
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(100, replayDurationMs)}
                  value={Math.min(replayDurationMs, Math.max(0, replayProgressMs))}
                  onChange={e => onSeekReplay(Number(e.target.value))}
                  aria-label="Replay timeline"
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>
            )}
          </div>

          {/* Logged Practice Sessions */}
          {calmJournal.length === 0 ? (
            <div className={`rounded-2xl border p-6 text-center space-y-1 ${cardCls}`}>
              <div className={`text-sm font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                No sessions logged yet
              </div>
              <p className={`text-xs ${mutedCls}`}>
                Start a timed breath session from the header pacer pill and finish it to see before-and-after changes here.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {calmJournal.map(entry => (
                <div
                  key={entry.id}
                  className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${cardCls}`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className={`text-sm font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                      {entry.protocolLabel}
                    </div>
                    <div className={`text-[11px] font-mono tabular-nums ${mutedCls}`}>
                      {`${new Date(entry.timestamp).toLocaleString()} · ${fmtMmSs(entry.durationSec * 1000)} · ${entry.cadenceBpm.toFixed(1)}/m`}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                      {entry.beforeBpm > 0 && entry.afterBpm > 0 && (
                        <span className={`px-2 py-0.5 rounded-full border font-mono ${isDarkMode ? 'border-slate-800 text-slate-300' : 'border-slate-200 text-slate-700'}`}>
                          {`${entry.beforeBpm} -> ${entry.afterBpm} BPM`}
                        </span>
                      )}
                      {entry.beforeBalance > 0 && entry.afterBalance > 0 && (
                        <span className={`px-2 py-0.5 rounded-full border font-mono ${isDarkMode ? 'border-emerald-500/35 text-emerald-300' : 'border-emerald-400 text-emerald-800'}`}>
                          {`Balance ${entry.beforeBalance} -> ${entry.afterBalance}`}
                        </span>
                      )}
                      {entry.feeling && (
                        <span className={`px-2 py-0.5 rounded-full border ${isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-700'}`}>
                          {entry.feeling}
                        </span>
                      )}
                      {entry.contextTag && (
                        <span className={`px-2 py-0.5 rounded-full border ${isDarkMode ? 'border-slate-700 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
                          {entry.contextTag}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onUndoEntry(entry.id)}
                    aria-label="Remove session entry"
                    title="Remove session"
                    className={`h-8 w-8 rounded-lg border inline-flex items-center justify-center shrink-0 ${btnCls}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
