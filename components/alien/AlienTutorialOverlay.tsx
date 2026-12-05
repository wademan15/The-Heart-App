/**
 * Cinematic Non-Blocking Visual Tutorial Overlay
 * Locks delicate laser target reticles onto live moving 3D stage zones while
 * decoding Alien glyph transmissions into crisp English subtitles.
 */

import React, { useEffect, useState } from 'react';
import type { AlienChamberId, AlienLookIndex } from './alienTypes';
import type { AlienTutorialBeat } from './alienTutorialData';
import { AlienDecodeText } from './AlienDecodeText';

export interface AlienTutorialOverlayProps {
  isOpen: boolean;
  chamber: AlienChamberId;
  look: AlienLookIndex;
  beats: AlienTutorialBeat[];
  beatIndex: number;
  onChangeBeat: (nextIndex: number) => void;
  onClose: () => void;
}

export const AlienTutorialOverlay: React.FC<AlienTutorialOverlayProps> = ({
  isOpen,
  chamber,
  look,
  beats,
  beatIndex,
  onChangeBeat,
  onClose
}) => {
  const [paused, setPaused] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const check = () => setIsMobile(typeof window !== 'undefined' && window.innerWidth < 640);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    if (!isOpen) setPaused(false);
  }, [isOpen]);

  const safeIdx = Math.max(0, Math.min(beats.length - 1, beatIndex));
  const beat = beats[safeIdx];

  // Auto-advance timer (paused when user toggles Pause)
  useEffect(() => {
    if (!isOpen || paused || !beat) return;
    const timer = window.setTimeout(() => {
      if (safeIdx < beats.length - 1) {
        onChangeBeat(safeIdx + 1);
      } else {
        setPaused(true);
      }
    }, beat.durationMs);
    return () => window.clearTimeout(timer);
  }, [isOpen, paused, beat, safeIdx, beats.length, onChangeBeat]);

  // Keyboard navigation while tutorial is open
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        if (safeIdx < beats.length - 1) onChangeBeat(safeIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        if (safeIdx > 0) onChangeBeat(safeIdx - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, safeIdx, beats.length, onChangeBeat, onClose]);

  if (!isOpen || !beat) return null;

  const anchor = isMobile ? beat.anchorMobile : beat.anchorDesktop;
  const labelLeft = anchor.xPct > 55;
  const leaderEndX = labelLeft ? Math.max(10, anchor.xPct - 10) : Math.min(90, anchor.xPct + 10);
  const leaderEndY = anchor.yPct > 72 ? anchor.yPct - 12 : Math.max(18, anchor.yPct - 11);
  const isLast = safeIdx >= beats.length - 1;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-30 overflow-hidden"
      role="region"
      aria-label="Alien Visual Biofeedback Tutorial"
    >
      {/* Delicate Hairline Laser Reticle & Leader Callout over live 3D sculpture */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 w-full h-full"
        aria-hidden="true"
      >
        <line
          x1={anchor.xPct}
          y1={anchor.yPct}
          x2={leaderEndX}
          y2={leaderEndY}
          stroke="rgba(251, 191, 36, 0.55)"
          strokeWidth="0.16"
          strokeDasharray="0.7 0.55"
        />
      </svg>

      {/* Concentric Pulsing Target Reticle */}
      <div
        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-700 ease-out"
        style={{ left: `${anchor.xPct}%`, top: `${anchor.yPct}%` }}
        aria-hidden="true"
      >
        <div className="relative w-12 h-12 flex items-center justify-center">
          <span className="absolute inset-0 rounded-full border border-amber-300/55 animate-ping opacity-40" />
          <span className="absolute inset-1.5 rounded-full border border-cyan-300/65" />
          <span className="w-1.5 h-1.5 rounded-full bg-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.95)]" />
        </div>
      </div>

      {/* Sleek Target Tag at Leader End */}
      <div
        className={`pointer-events-none absolute -translate-y-1/2 transition-all duration-700 ease-out ${
          labelLeft ? '-translate-x-full' : ''
        }`}
        style={{ left: `${leaderEndX}%`, top: `${leaderEndY}%` }}
      >
        <div className="px-2.5 py-1 rounded-full border border-amber-300/40 bg-[#03060f]/82 backdrop-blur-md text-[9px] sm:text-[10px] uppercase tracking-[0.2em] text-amber-100 whitespace-nowrap shadow-[0_0_24px_rgba(0,0,0,0.75)]">
          {beat.label}
        </div>
      </div>

      {/* Bottom Cinematic Alien-to-English Subtitle Card */}
      <div className="pointer-events-none absolute inset-x-0 bottom-24 sm:bottom-28 flex justify-center px-3 sm:px-6">
        <div className="pointer-events-auto w-full max-w-xl rounded-2xl border border-amber-300/28 bg-[#03060f]/84 backdrop-blur-xl shadow-[0_0_50px_rgba(0,0,0,0.88)] px-4 sm:px-5 py-3.5 sm:py-4 text-slate-100">
          {/* Top Alien Glyph Header & Progress Dots */}
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs tracking-[0.24em] text-amber-300/90 font-light">
                {beat.alienGlyphs}
              </span>
              <span className="text-[9px] uppercase tracking-[0.22em] text-cyan-200/75 truncate">
                {beat.transmissionTag}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {beats.map((b, i) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onChangeBeat(i)}
                  aria-label={`Jump to step ${i + 1}`}
                  className={`h-1.5 rounded-full transition-all ${
                    i === safeIdx
                      ? 'w-5 bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.85)]'
                      : i < safeIdx
                        ? 'w-2 bg-cyan-300/60'
                        : 'w-2 bg-slate-600/60 hover:bg-slate-400/70'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Hero Alien-to-English Decoded Subtitle */}
          <div className="min-h-[2.75rem] flex items-center">
            <AlienDecodeText
              text={beat.decodedText}
              activeKey={`${chamber}-${look}-${beat.id}`}
              className="text-[13px] sm:text-[15px] tracking-[0.07em] font-light uppercase leading-relaxed"
            />
          </div>

          {/* Concise Practical Sub-Hint */}
          <p className="mt-1.5 text-[11px] sm:text-xs text-slate-300/80 font-light leading-relaxed">
            {beat.subHint}
          </p>

          {/* Compact Navigation Controls */}
          <div className="mt-3 pt-2.5 border-t border-slate-700/45 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safeIdx === 0}
                onClick={() => onChangeBeat(Math.max(0, safeIdx - 1))}
                className="px-2.5 py-1 rounded-full border border-slate-600/45 bg-slate-900/60 text-[10px] uppercase tracking-[0.16em] text-slate-200 disabled:opacity-35 hover:border-cyan-300/50 transition-colors"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className="px-2.5 py-1 rounded-full border border-slate-600/45 bg-slate-900/60 text-[10px] uppercase tracking-[0.16em] text-slate-200 hover:border-amber-300/50 transition-colors"
              >
                {paused ? 'Play' : 'Pause'}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onClose}
                className="px-2.5 py-1 rounded-full border border-slate-700/50 bg-slate-950/60 text-[10px] uppercase tracking-[0.16em] text-slate-400 hover:text-slate-200 transition-colors"
              >
                Skip
              </button>
              {isLast ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1 rounded-full border border-amber-300/65 bg-amber-400/20 text-[10px] uppercase tracking-[0.18em] text-amber-100 hover:bg-amber-400/30 transition-colors"
                >
                  Begin Practice
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onChangeBeat(safeIdx + 1)}
                  className="px-3 py-1 rounded-full border border-cyan-300/55 bg-cyan-400/15 text-[10px] uppercase tracking-[0.18em] text-cyan-100 hover:bg-cyan-400/25 transition-colors"
                >
                  Next
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
