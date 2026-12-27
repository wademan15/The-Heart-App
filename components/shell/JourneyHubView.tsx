import React, { useMemo, useRef } from 'react';
import {
  ArrowRight,
  Circle,
  Compass,
  ImageDown,
  RotateCcw,
  Square,
  Trash2,
  Upload
} from 'lucide-react';
import {
  computeComfortBand,
  computeRhythmPath,
  type CalmPracticeEntry
} from '../../services/calmSessionJournal';
import { computeOptimalResonance, loadCoherenceSessions } from '../../services/coherenceMemory';
import { getPersonalResonanceProfile, isPaceCheckDue } from '../../services/resonanceProfileStore';
import { MODULE_MAP } from '../../config/moduleCatalog';
import { getModuleIntuitiveCopy } from '../../data/moduleIntuitiveCopy';
import type { StoredRecording } from '../../services/recordingVault';
import { formatLength } from '../../utils/formatLength';
import type { ScienceLens } from '../shared/DualLensCard';
import { DailyReadingCard } from '../journey/DailyReadingCard';
import { InstrumentJourneysCard } from '../journey/InstrumentJourneysCard';
import { instrumentJourney } from '../../services/instrumentJourney';
import { ReplayThumb } from '../journey/SessionReplayView';
import { sessionEnding } from '../../services/sessionEnding';
import { isSessionReplay } from '../../services/sessionReplay';
import { PatternsCard } from '../journey/PatternsCard';
import { ProgramCard } from '../journey/ProgramCard';
import { formatZoneTime, swingLine } from '../../services/coherenceTraining';
import { TrainingPathCard } from '../journey/TrainingPathCard';
import { RecordingsCard } from './RecordingsCard';

/**
 * Journey answers one question: how am I changing over time?
 *  - Progress: the long view (sweet spot, weekly momentum, comfort band).
 *  - Sessions: every finished breath session, before and after.
 *  - Recordings: the one home for raw capture, loading, replay and snapshot export.
 *    While a recording or replay is running, its live controls sit in the session strip under the header.
 */
export type JourneySubTab = 'progress' | 'sessions' | 'recordings';

export const JOURNEY_SECTIONS: { id: JourneySubTab; label: string }[] = [
  { id: 'progress', label: 'Progress' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'recordings', label: 'Recordings' }
];

interface JourneyHubViewProps {
  section: JourneySubTab;
  onChangeSection: (section: JourneySubTab) => void;
  calmJournal: CalmPracticeEntry[];
  onUndoEntry: (id: string) => void;
  onOpenSweetSpot: () => void;
  onOpenCoherenceMemory: () => void;
  onOpenInstrument: (id: string) => void;
  onExportSessionPng: () => void;
  isPacerRunning: boolean;
  onStartProgramSession: () => void;
  isConnected: boolean;
  isSimulating: boolean;
  isRecordingSession: boolean;
  recordingElapsedSec: number;
  onToggleRecordSession: () => void;
  hasLoadedRecording: boolean;
  isReplaying: boolean;
  onToggleReplay: () => void;
  onLoadRecordingFile: (file: File) => void;
  onReplayRecording: (rec: StoredRecording) => Promise<void>;
  onSaveRecordingReport: (rec: StoredRecording) => Promise<void>;
  onSaveRecordingEdf: (rec: StoredRecording) => Promise<void>;
  onSaveRecordingFile: (rec: StoredRecording) => Promise<void>;
  globalLens: ScienceLens;
  primaryColor: string;
  isDarkMode: boolean;
}

export const JourneyHubView: React.FC<JourneyHubViewProps> = ({
  section,
  onChangeSection,
  calmJournal,
  onUndoEntry,
  onOpenSweetSpot,
  onOpenCoherenceMemory,
  onOpenInstrument,
  onExportSessionPng,
  isPacerRunning,
  onStartProgramSession,
  isConnected,
  isSimulating,
  isRecordingSession,
  recordingElapsedSec,
  onToggleRecordSession,
  hasLoadedRecording,
  isReplaying,
  onToggleReplay,
  onLoadRecordingFile,
  onReplayRecording,
  onSaveRecordingReport,
  onSaveRecordingEdf,
  onSaveRecordingFile,
  globalLens,
  primaryColor,
  isDarkMode
}) => {
  const fileRef = useRef<HTMLInputElement>(null);

  const rhythm = useMemo(() => computeRhythmPath(calmJournal, Date.now(), instrumentJourney.allDayKeys()), [calmJournal, section]);
  const comfort = useMemo(() => computeComfortBand(calmJournal), [calmJournal]);
  const personalProfile = useMemo(() => getPersonalResonanceProfile(), [calmJournal.length]);
  const optimalRec = useMemo(() => {
    try {
      return computeOptimalResonance(loadCoherenceSessions());
    } catch {
      return null;
    }
  }, [calmJournal.length]);

  // Only a rate this person's own heart produced counts. A default is never shown as personal.
  const sweetSpotRate =
    personalProfile?.rateBpm ||
    (optimalRec && optimalRec.hasEnoughData && optimalRec.recommendedCadenceBpm > 0
      ? optimalRec.recommendedCadenceBpm
      : null);
  const hasSignal = isConnected || isSimulating;
  const memoryTitle =
    (globalLens === 'INTUITIVE' ? getModuleIntuitiveCopy('coherence_memory')?.title : undefined) ||
    MODULE_MAP['coherence_memory']?.title ||
    'Coherence Memory';

  const cardCls = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.80)]';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const titleCls = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const btnCls = isDarkMode
    ? 'border-slate-800 bg-slate-900/75 text-slate-300 hover:text-white hover:border-slate-700'
    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300';
  const actionBtnCls = `h-10 px-3.5 rounded-lg border text-xs font-medium inline-flex items-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed transition-colors ${btnCls}`;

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
          role="tablist"
          aria-label="Journey sections"
          className={`inline-flex items-center p-0.5 rounded-lg border ${
            isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}
        >
          {JOURNEY_SECTIONS.map(opt => {
            const isActive = section === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onChangeSection(opt.id)}
                className={`h-10 sm:h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                  isActive
                    ? isDarkMode
                      ? 'bg-slate-800 text-cyan-200'
                      : 'bg-white text-slate-900 shadow-sm'
                    : mutedCls
                }`}
              >
                {opt.id === 'sessions' ? `Sessions (${calmJournal.length})` : opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {section === 'progress' && (
        <div className="space-y-3">
          <DailyReadingCard isDarkMode={isDarkMode} primaryColor={primaryColor} />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className={`rounded-2xl border p-4 space-y-1.5 ${cardCls}`}>
              <div className={`text-xs font-medium ${mutedCls}`}>{personalProfile ? 'Your Best Pace' : 'Personal Sweet Spot'}</div>
              <div className="text-2xl font-bold tabular-nums" style={{ color: primaryColor }}>
                {sweetSpotRate ? `${sweetSpotRate.toFixed(1)} / min` : 'Not found yet'}
              </div>
              <div className={`text-xs leading-snug ${mutedCls}`}>
                {sweetSpotRate
                  ? personalProfile
                    ? `Where your heart swung widest on ${new Date(personalProfile.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}. ${
                        isPaceCheckDue(personalProfile) ? 'It moves over time, so find today\'s.' : 'It moves a little from day to day.'
                      }`
                    : 'The breathing pace where your own heart rhythm swings widest.'
                  : 'A five minute guided sweep finds the pace your heart answers to most.'}
              </div>
              <button
                type="button"
                onClick={onOpenSweetSpot}
                className="text-xs font-medium inline-flex items-center gap-1 hover:underline"
                style={{ color: primaryColor }}
              >
                <Compass size={12} />
                <span>{sweetSpotRate ? (isPaceCheckDue(personalProfile) ? 'Find my pace today (5 min)' : 'Measure again (5 min)') : 'Find my best pace (5 min)'}</span>
              </button>
            </div>

            <div className={`rounded-2xl border p-4 space-y-1.5 ${cardCls}`}>
              <div className={`text-xs font-medium ${mutedCls}`}>7-Day Momentum</div>
              <div className={`text-2xl font-bold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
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
              <div className={`text-2xl font-bold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                {comfort.count7d >= 2 ? `${comfort.low}-${comfort.high}` : `${calmJournal.length} logged`}
              </div>
              <div className={`text-xs leading-snug ${mutedCls}`}>{comfort.summaryText}</div>
            </div>
          </div>

          <ProgramCard
            isDarkMode={isDarkMode}
            primaryColor={primaryColor}
            hasPersonalPace={Boolean(sweetSpotRate)}
            isPacerRunning={isPacerRunning}
            onStartProgramSession={onStartProgramSession}
            onOpenSweetSpot={onOpenSweetSpot}
          />

          <TrainingPathCard isDarkMode={isDarkMode} primaryColor={primaryColor} />

          <InstrumentJourneysCard
            isDarkMode={isDarkMode}
            primaryColor={primaryColor}
            onOpenInstrument={onOpenInstrument}
          />

          <PatternsCard isDarkMode={isDarkMode} primaryColor={primaryColor} />

          <button
            type="button"
            onClick={onOpenCoherenceMemory}
            className={`w-full rounded-2xl border p-4 flex items-center justify-between gap-3 text-left transition-colors ${cardCls} ${
              isDarkMode ? 'hover:border-cyan-500/40' : 'hover:border-cyan-500/60'
            }`}
          >
            <div className="min-w-0 space-y-0.5">
              <div className={`text-sm font-semibold ${titleCls}`}>
                {`Long-term trends: open ${memoryTitle}`}
              </div>
              <p className={`text-xs ${mutedCls}`}>
                Your own normal over weeks and months, how it shifts through the day, and full data export.
              </p>
            </div>
            <ArrowRight size={16} className="shrink-0" style={{ color: primaryColor }} />
          </button>
        </div>
      )}

      {section === 'recordings' && (
        <div className="space-y-3">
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

          <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
            <div className="space-y-0.5">
              <div className={`text-sm font-semibold ${titleCls}`}>Record a raw session</div>
              <p className={`text-xs leading-snug ${mutedCls}`}>
                Keeps everything your sensor sends, beat by beat. It is stored as it runs, so a closed tab or an empty
                battery costs a few seconds, not the session. Nothing leaves this device.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onToggleRecordSession}
                disabled={!isRecordingSession && !hasSignal}
                className={`h-10 px-3.5 rounded-lg border text-xs font-medium inline-flex items-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed transition-colors ${
                  isRecordingSession
                    ? isDarkMode
                      ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                      : 'border-rose-400 bg-rose-50 text-rose-700'
                    : btnCls
                }`}
              >
                {isRecordingSession ? (
                  <>
                    <Square size={10} fill="currentColor" />
                    <span>{`Stop & Save ${formatLength(recordingElapsedSec * 1000)}`}</span>
                  </>
                ) : (
                  <>
                    <Circle size={10} fill="currentColor" className="text-rose-700 dark:text-rose-500" />
                    <span>Start recording</span>
                  </>
                )}
              </button>
              {!isRecordingSession && !hasSignal && (
                <span className={`text-xs ${mutedCls}`}>
                  {isReplaying ? 'Exit the replay to record a live signal.' : 'Choose a signal in the header first.'}
                </span>
              )}
              {isRecordingSession && (
                <span className={`text-xs ${mutedCls}`}>
                  Keep exploring. The recording follows you, and Stop stays at the top of every screen.
                </span>
              )}
            </div>
          </div>

          <RecordingsCard
            onReplay={onReplayRecording}
            onSaveReport={onSaveRecordingReport}
            onSaveEdf={onSaveRecordingEdf}
            onSaveFile={onSaveRecordingFile}
            globalLens={globalLens}
            isReplaying={isReplaying}
            cardCls={cardCls}
            titleCls={titleCls}
            mutedCls={mutedCls}
            buttonCls={actionBtnCls}
          />

          <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
            <div className="space-y-0.5">
              <div className={`text-sm font-semibold ${titleCls}`}>Replay a file</div>
              <p className={`text-xs leading-snug ${mutedCls}`}>
                Load a recording file from anywhere and every instrument plays it back as if it were happening now.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => fileRef.current?.click()} className={actionBtnCls}>
                <Upload size={13} />
                <span>Load a recording file</span>
              </button>
              {hasLoadedRecording && !isReplaying && (
                <button type="button" onClick={onToggleReplay} className={actionBtnCls}>
                  <RotateCcw size={13} />
                  <span>Replay it again</span>
                </button>
              )}
              {isReplaying && (
                <span className={`text-xs ${mutedCls}`}>
                  Replaying now. Pause, speed and the timeline are at the top of every screen.
                </span>
              )}
            </div>
          </div>

          <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
            <div className="space-y-0.5">
              <div className={`text-sm font-semibold ${titleCls}`}>Save a snapshot</div>
              <p className={`text-xs leading-snug ${mutedCls}`}>
                A picture of this moment: your live numbers on one card, in your current theme.
              </p>
            </div>
            <button type="button" onClick={onExportSessionPng} className={actionBtnCls}>
              <ImageDown size={13} />
              <span>Save picture</span>
            </button>
          </div>
        </div>
      )}

      {section === 'sessions' && (
        <div className="space-y-3">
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
                      {`${new Date(entry.timestamp).toLocaleString()} · ${formatLength(entry.durationSec * 1000)}${entry.kind === 'retention' ? '' : ` · ${entry.cadenceBpm.toFixed(1)}/m`}`}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                      {entry.beforeBpm > 0 && entry.afterBpm > 0 && (
                        <span className={`px-2 py-0.5 rounded-full border font-mono ${isDarkMode ? 'border-slate-800 text-slate-300' : 'border-slate-200 text-slate-700'}`}>
                          {`${entry.beforeBpm} -> ${entry.afterBpm} BPM`}
                        </span>
                      )}
                      {entry.guideScore !== undefined && entry.zoneSec && (
                        <span className={`px-2 py-0.5 rounded-full border font-mono ${isDarkMode ? 'border-cyan-500/35 text-cyan-300' : 'border-cyan-500 text-cyan-800'}`}>
                          {`In sync ${formatZoneTime(entry.zoneSec.high)}, score ${entry.guideScore}`}
                        </span>
                      )}
                      {swingLine(entry.swingBpm) && (
                        <span className={`px-2 py-0.5 rounded-full border ${isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-700'}`}>
                          {`${Math.round(entry.swingBpm!)} beats of swing with each breath`}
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

                  <div className="flex items-center gap-2 ml-auto">
                  {isSessionReplay(entry.replay) && (
                    <ReplayThumb
                      replay={entry.replay}
                      name={entry.protocolLabel}
                      isDarkMode={isDarkMode}
                      onOpen={() =>
                        sessionEnding.open({
                          kind: 'breath',
                          id: entry.id,
                          label: entry.protocolLabel,
                          durationSec: entry.durationSec,
                          replay: entry.replay!,
                          source: entry.source,
                          isPast: true
                        })
                      }
                    />
                  )}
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
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
