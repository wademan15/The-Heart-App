import React from 'react';
import { Pause, Play, Square, X } from 'lucide-react';

/**
 * SessionStrip: the single home for anything that is live and global.
 *
 * It only exists while it has something to say:
 *  - a raw recording is running (timer + Stop & Save),
 *  - a saved recording is replaying (pause, speed, scrub, exit),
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
  notice?: string | null;
  onDismissNotice?: () => void;
}

function fmtMmSs(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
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
  notice = null,
  onDismissNotice
}) => {
  const hasNotice = Boolean(notice);
  if (!isRecordingSession && !isReplaying && !hasNotice) return null;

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
      {isRecordingSession && (
        <div className={rowCls} role="status" aria-label="Raw recording in progress">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-rose-500 shrink-0" />
          <span className={`text-xs font-semibold ${strongCls}`}>Recording</span>
          <span className={`text-xs font-mono tabular-nums ${mutedCls}`}>
            {fmtMmSs(recordingElapsedSec * 1000)}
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
          className={`${rowCls} ${isRecordingSession ? `border-t ${dividerCls}` : ''}`}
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
            {`${fmtMmSs(replayProgressMs)} / ${fmtMmSs(replayDurationMs)}`}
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

      {hasNotice && (
        <div
          className={`${rowCls} ${isRecordingSession || isReplaying ? `border-t ${dividerCls}` : ''}`}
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
