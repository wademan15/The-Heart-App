import React from 'react';
import { Pause, Play, Square, Volume2, VolumeX, X } from 'lucide-react';
import { formatLength } from '../../utils/formatLength';

/**
 * SessionStrip: the single home for anything that is live and global.
 *
 * It only exists while it has something to say:
 *  - a raw recording is running (timer + Stop & Save),
 *  - a saved recording is replaying (pause, speed, scrub, exit),
 *  - a guided breath session finished away from Home, or an instrument was just left (link + dismiss),
 *  - the app has a short notice to show (saved a file, could not find a camera).
 *
 * It lives inside the sticky header shell so the measured --shell-header-h
 * grows with it, and floats as a compact pill inside full-bleed worlds.
 */

export interface SessionStripProps {
  isDarkMode: boolean;
  /** 'docked' sits under the header; 'floating' is a centered pill for full-bleed worlds. */
  variant?: 'docked' | 'floating';
  isRecordingSession?: boolean;
  recordingElapsedSec?: number;
  onToggleRecordSession?: () => void;
  isReplaying?: boolean;
  isReplayPaused?: boolean;
  replayProgressMs?: number;
  replayDurationMs?: number;
  replaySpeed?: 1 | 2;
  onToggleReplay?: () => void;
  onStopReplay?: () => void;
  onSeekReplay?: (ms: number) => void;
  onToggleReplaySpeed?: () => void;
  completedSessionMessage?: string | null;
  onSeeCompletedSummary?: () => void;
  seeCompletedLabel?: string;
  onDismissCompletedSession?: () => void;
  notice?: string | null;
  onDismissNotice?: () => void;
  voiceActive?: boolean;
  voiceOn?: boolean;
  voiceAvailable?: boolean;
  voiceTitle?: string | null;
  voiceCaption?: string | null;
  onToggleVoice?: () => void;
  onEndVoiceSession?: () => void;
}

export const SessionStrip: React.FC<SessionStripProps> = ({
  isDarkMode,
  variant = 'docked',
  isRecordingSession = false,
  recordingElapsedSec = 0,
  onToggleRecordSession,
  isReplaying = false,
  isReplayPaused = false,
  replayProgressMs = 0,
  replayDurationMs = 0,
  replaySpeed = 1,
  onToggleReplay,
  onStopReplay,
  onSeekReplay,
  onToggleReplaySpeed,
  completedSessionMessage = null,
  onSeeCompletedSummary,
  seeCompletedLabel = 'See summary',
  onDismissCompletedSession,
  notice = null,
  onDismissNotice,
  voiceActive = false,
  voiceOn = false,
  voiceAvailable = false,
  voiceTitle = null,
  voiceCaption = null,
  onToggleVoice,
  onEndVoiceSession
}) => {
  const hasVoice = Boolean(voiceActive && (voiceOn || voiceTitle));
  const hasCompleted = Boolean(completedSessionMessage);
  const hasNotice = Boolean(notice);
  if (!hasVoice && !isRecordingSession && !isReplaying && !hasCompleted && !hasNotice) return null;

  const isFloating = variant === 'floating';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strongCls = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const btnCls = `h-10 sm:h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900/80 text-slate-200 hover:text-white hover:border-slate-600'
      : 'border-slate-300 bg-white text-slate-800 hover:text-slate-950 hover:border-slate-400'
  }`;
  const iconBtnCls = `h-10 w-10 sm:h-8 sm:w-8 rounded-lg border inline-flex items-center justify-center shrink-0 transition-colors ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900/80 text-slate-300 hover:text-white hover:border-slate-600'
      : 'border-slate-300 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-400'
  }`;

  const shellCls = isFloating
    ? `pointer-events-auto w-[min(94vw,640px)] rounded-2xl border shadow-2xl backdrop-blur-xl ${
        isDarkMode
          ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.92)] border-[rgb(var(--ht-border-rgb)/0.7)]'
          : 'bg-[rgb(var(--ht-card-rgb)/0.96)] border-[rgb(var(--ht-border-rgb)/0.8)]'
      }`
    : `w-full border-b backdrop-blur-xl ${
        isDarkMode
          ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.92)] border-[rgb(var(--ht-border-rgb)/0.65)]'
          : 'bg-[rgb(var(--ht-card-rgb)/0.95)] border-[rgb(var(--ht-border-rgb)/0.72)]'
      }`;
  const rowCls = `flex items-center gap-2 px-3 sm:px-4 py-1.5 ${isFloating ? '' : 'max-w-[1600px] mx-auto'}`;
  const dividerCls = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';

  return (
    <div data-testid="session-strip" data-heart-chrome="true" className={shellCls}>
      {hasVoice && (
        <div
          data-testid="session-voice-strip"
          className={`${rowCls} h-[52px] sm:h-11`}
          role="region"
          aria-label="Spoken guide"
        >
          {voiceTitle && (
            <span
              className={`${
                voiceCaption ? 'hidden sm:inline' : 'inline'
              } text-xs font-semibold shrink-0 max-w-[200px] truncate ${strongCls}`}
            >
              {voiceTitle}
            </span>
          )}
          <span
            aria-live={voiceOn ? 'off' : 'polite'}
            className={`text-xs leading-4 line-clamp-2 min-w-0 flex-1 ${strongCls}`}
          >
            {voiceCaption ?? ''}
          </span>
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            {voiceAvailable && onToggleVoice && (
              <button
                type="button"
                aria-pressed={voiceOn}
                onClick={onToggleVoice}
                className={btnCls}
              >
                {voiceOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
                <span>{voiceOn ? 'Voice on' : 'Voice off'}</span>
              </button>
            )}
            {onEndVoiceSession && (
              <button
                type="button"
                onClick={onEndVoiceSession}
                className={btnCls}
              >
                End
              </button>
            )}
          </div>
        </div>
      )}

      {isRecordingSession && (
        <div
          className={`${rowCls} ${hasVoice ? `border-t ${dividerCls}` : ''}`}
          role="status"
          aria-label="Raw recording in progress"
        >
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-rose-500 shrink-0" />
          <span className={`text-xs font-semibold ${strongCls}`}>Recording</span>
          <span className={`text-xs font-mono tabular-nums ${mutedCls}`}>
            {formatLength(recordingElapsedSec * 1000)}
          </span>
          <span className={`hidden sm:inline text-xs truncate min-w-0 ${mutedCls}`}>
            Every beat and raw sample is being saved.
          </span>
          <button
            type="button"
            onClick={onToggleRecordSession}
            className={`ml-auto h-10 sm:h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              isDarkMode
                ? 'border-rose-500/60 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                : 'border-rose-400 bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            <Square size={10} fill="currentColor" />
            <span>Stop &amp; Save</span>
          </button>
        </div>
      )}

      {isReplaying && (
        <div
          className={`${rowCls} ${hasVoice || isRecordingSession ? `border-t ${dividerCls}` : ''}`}
          role="group"
          aria-label="Replay controls"
        >
          <button
            type="button"
            onClick={onToggleReplay}
            aria-label={isReplayPaused ? 'Resume replay' : 'Pause replay'}
            className={iconBtnCls}
          >
            {isReplayPaused ? <Play size={13} fill="currentColor" /> : <Pause size={13} fill="currentColor" />}
          </button>
          <span className={`hidden sm:inline text-xs font-semibold ${strongCls}`}>Replay</span>
          <input
            type="range"
            min={0}
            max={Math.max(100, replayDurationMs)}
            value={Math.min(replayDurationMs, Math.max(0, replayProgressMs))}
            onChange={e => onSeekReplay?.(Number(e.target.value))}
            aria-label="Replay timeline"
            className="flex-1 min-w-0 cursor-pointer"
            style={{ accentColor: 'var(--ht-primary)' }}
          />
          <span className={`text-xs font-mono tabular-nums whitespace-nowrap ${mutedCls}`}>
            {`${formatLength(replayProgressMs)} / ${formatLength(replayDurationMs)}`}
          </span>
          <button
            type="button"
            onClick={onToggleReplaySpeed}
            aria-label={`Replay speed ${replaySpeed}x, tap to change`}
            className={`${btnCls} font-mono`}
          >
            {`${replaySpeed}x`}
          </button>
          <button type="button" onClick={onStopReplay} aria-label="Exit replay" className={iconBtnCls}>
            <X size={14} />
          </button>
        </div>
      )}

      {hasCompleted && (
        <div
          data-testid="session-complete-strip"
          className={`${rowCls} ${hasVoice || isRecordingSession || isReplaying ? `border-t ${dividerCls}` : ''}`}
          role="status"
          aria-live="polite"
        >
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
          <span className={`text-xs leading-snug min-w-0 flex-1 ${strongCls}`}>
            {completedSessionMessage}
          </span>
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            {onSeeCompletedSummary && (
              <button
                type="button"
                onClick={onSeeCompletedSummary}
                className={`h-10 sm:h-8 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap shrink-0 transition-colors ${
                  isDarkMode
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    : 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                {seeCompletedLabel}
              </button>
            )}
            {onDismissCompletedSession && (
              <button
                type="button"
                onClick={onDismissCompletedSession}
                aria-label="Dismiss session summary"
                className={iconBtnCls}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      {hasNotice && (
        <div
          className={`${rowCls} ${hasVoice || isRecordingSession || isReplaying || hasCompleted ? `border-t ${dividerCls}` : ''}`}
          role="status"
          aria-live="polite"
        >
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: 'var(--ht-primary)' }}
          />
          <span className={`text-xs leading-snug min-w-0 ${strongCls}`}>{notice}</span>
          {onDismissNotice && (
            <button
              type="button"
              onClick={onDismissNotice}
              aria-label="Dismiss notice"
              className={`${iconBtnCls} ml-auto`}
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
