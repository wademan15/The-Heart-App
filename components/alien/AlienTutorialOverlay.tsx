/**
 * Cinematic Non-Blocking Visual Tutorial Overlay
 * Renders rock-steady fixed label pills paired with a 60 fps moving dashed laser beam
 * and crisp unskewed directional arrowhead locked onto each live 3D or DOM target.
 */

import React, { useEffect, useRef, useState } from 'react';
import type { AlienChamberId, AlienLookIndex } from './alienTypes';
import type { AlienTutorialBeat } from './alienTutorialData';
import { AlienDecodeText } from './AlienDecodeText';

export interface AlienTutorialOverlayProps {
  isOpen: boolean;
  chamber: AlienChamberId;
  look: AlienLookIndex;
  beats: AlienTutorialBeat[];
  beatIndex: number;
  anchorsRef?: React.MutableRefObject<Record<string, { xPct: number; yPct: number }>>;
  onChangeBeat: (nextIndex: number) => void;
  onClose: () => void;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export const AlienTutorialOverlay: React.FC<AlienTutorialOverlayProps> = ({
  isOpen,
  chamber,
  look,
  beats,
  beatIndex,
  anchorsRef,
  onChangeBeat,
  onClose
}) => {
  const [paused, setPaused] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const reticleRef = useRef<HTMLDivElement | null>(null);
  const tagRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lineRef = useRef<SVGLineElement | null>(null);
  const arrowRef = useRef<SVGPolygonElement | null>(null);

  useEffect(() => {
    const check = () => setIsMobile(typeof window !== 'undefined' && window.innerWidth < 640);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const safeIdx = Math.max(0, Math.min(beats.length - 1, beatIndex));
  const beat = beats[safeIdx];

  const trackingPosRef = useRef<{ x: number; y: number; initialized: boolean; switchAtMs: number }>({
    x: beat?.anchorDesktop.xPct ?? 50,
    y: beat?.anchorDesktop.yPct ?? 50,
    initialized: false,
    switchAtMs: 0
  });

  useEffect(() => {
    if (!isOpen) {
      setPaused(false);
      trackingPosRef.current.initialized = false;
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      trackingPosRef.current.switchAtMs = performance.now();
    }
  }, [isOpen, safeIdx]);

  // Live 60 fps reticle + unskewed pixel-space beam & directional arrowhead (label stays rock-steady!)
  useEffect(() => {
    if (!isOpen || !beat) return;
    let rafId = 0;
    let prevMs = performance.now();

    const updatePosition = (nowMs: number) => {
      rafId = requestAnimationFrame(updatePosition);
      const dt = clamp((nowMs - prevMs) / 1000, 0.001, 0.05);
      prevMs = nowMs;

      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const mobile = vw < 640;

      let txPct = mobile ? beat.anchorMobile.xPct : beat.anchorDesktop.xPct;
      let tyPct = mobile ? beat.anchorMobile.yPct : beat.anchorDesktop.yPct;

      if (beat.targetKey === 'audio_btn' && typeof document !== 'undefined') {
        const el = document.querySelector('[data-tutorial-target="audio-btn"]');
        if (el) {
          const rect = el.getBoundingClientRect();
          txPct = clamp(((rect.left + rect.width * 0.5) / vw) * 100, 4, 96);
          tyPct = clamp(((rect.top + rect.height * 0.5) / vh) * 100, 4, 96);
        }
      } else {
        const liveAnchor = anchorsRef?.current?.[beat.targetKey];
        if (liveAnchor && Number.isFinite(liveAnchor.xPct) && Number.isFinite(liveAnchor.yPct)) {
          txPct = liveAnchor.xPct;
          tyPct = liveAnchor.yPct;
        }
      }

      const st = trackingPosRef.current;
      if (!st.initialized) {
        st.x = txPct;
        st.y = tyPct;
        st.initialized = true;
      } else {
        const sinceSwitch = nowMs - st.switchAtMs;
        // Glide smoothly on beat transition, then lock tightly onto live moving target!
        const rate = sinceSwitch < 320 ? 14 : 48;
        const k = 1 - Math.exp(-dt * rate);
        st.x += (txPct - st.x) * k;
        st.y += (tyPct - st.y) * k;
      }

      const cxPx = (st.x / 100) * vw;
      const cyPx = (st.y / 100) * vh;

      if (reticleRef.current) {
        reticleRef.current.style.left = `${cxPx.toFixed(1)}px`;
        reticleRef.current.style.top = `${cyPx.toFixed(1)}px`;
      }

      // Origin on the steady label pill's border facing the moving target
      let sxPx = ((mobile ? beat.tagMobile.xPct : beat.tagDesktop.xPct) / 100) * vw;
      let syPx = ((mobile ? beat.tagMobile.yPct : beat.tagDesktop.yPct) / 100) * vh;
      if (tagRef.current) {
        const rect = tagRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const rcx = (rect.left + rect.right) * 0.5;
          const rcy = (rect.top + rect.bottom) * 0.5;
          const hw = rect.width * 0.5 + 6;
          const hh = rect.height * 0.5 + 6;
          const dx0 = cxPx - rcx;
          const dy0 = cyPx - rcy;
          const tEdge = 1 / Math.max(Math.abs(dx0) / hw, Math.abs(dy0) / hh, 1);
          sxPx = rcx + dx0 * tEdge;
          syPx = rcy + dy0 * tEdge;
        }
      }

      const dx = cxPx - sxPx;
      const dy = cyPx - syPx;
      const dist = Math.hypot(dx, dy);

      if (svgRef.current) {
        svgRef.current.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
      }

      if (dist > 22) {
        const ux = dx / dist;
        const uy = dy / dist;
        // Arrowhead tip rests cleanly on outer edge of target reticle
        const tipX = cxPx - ux * 16;
        const tipY = cyPx - uy * 16;
        const baseX = tipX - ux * 9;
        const baseY = tipY - uy * 9;
        const px = -uy * 4.4;
        const py = ux * 4.4;

        if (lineRef.current) {
          lineRef.current.style.display = 'block';
          lineRef.current.setAttribute('x1', sxPx.toFixed(1));
          lineRef.current.setAttribute('y1', syPx.toFixed(1));
          lineRef.current.setAttribute('x2', baseX.toFixed(1));
          lineRef.current.setAttribute('y2', baseY.toFixed(1));
        }
        if (arrowRef.current) {
          arrowRef.current.style.display = 'block';
          arrowRef.current.setAttribute(
            'points',
            `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(baseX + px).toFixed(1)},${(baseY + py).toFixed(1)} ${(baseX - px).toFixed(1)},${(baseY - py).toFixed(1)}`
          );
        }
      } else {
        if (lineRef.current) lineRef.current.style.display = 'none';
        if (arrowRef.current) arrowRef.current.style.display = 'none';
      }
    };

    rafId = requestAnimationFrame(updatePosition);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, beat, anchorsRef]);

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

  const tagPos = isMobile ? beat.tagMobile : beat.tagDesktop;
  const isLast = safeIdx >= beats.length - 1;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-30 overflow-hidden"
      role="region"
      aria-label="Alien Visual Biofeedback Tutorial"
    >
      {/* True Pixel-Space SVG Laser Leader Beam + Crisp Unskewed Directional Arrowhead */}
      <svg
        ref={svgRef}
        className="pointer-events-none absolute inset-0 w-full h-full"
        aria-hidden="true"
      >
        <line
          ref={lineRef}
          x1={0}
          y1={0}
          x2={0}
          y2={0}
          stroke="rgba(251, 191, 36, 0.68)"
          strokeWidth={1.4}
          strokeDasharray="5 4"
        />
        <polygon ref={arrowRef} points="0,0 0,0 0,0" fill="rgba(253, 230, 138, 0.94)" />
      </svg>

      {/* Concentric Pulsing Target Reticle moving cleanly at 60 fps with live target */}
      <div
        ref={reticleRef}
        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 will-change-transform"
        style={{ left: `${beat.anchorDesktop.xPct}%`, top: `${beat.anchorDesktop.yPct}%` }}
        aria-hidden="true"
      >
        <div className="relative w-11 h-11 flex items-center justify-center">
          <span className="absolute inset-0 rounded-full border border-amber-300/55 animate-ping opacity-40" />
          <span className="absolute inset-1.5 rounded-full border border-cyan-300/75" />
          <span className="w-1.5 h-1.5 rounded-full bg-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.95)]" />
        </div>
      </div>

      {/* Rock-Steady Fixed Label Pill (ZERO jitter/bobbing!) */}
      <div
        ref={tagRef}
        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-opacity duration-300"
        style={{ left: `${tagPos.xPct}%`, top: `${tagPos.yPct}%` }}
      >
        <div className="px-3 py-1 rounded-full border border-amber-300/45 bg-[#03060f]/[0.94] text-[9px] sm:text-[10px] uppercase tracking-[0.2em] text-amber-100 whitespace-nowrap shadow-[0_0_24px_rgba(0,0,0,0.8)]">
          {beat.label}
        </div>
      </div>

      {/* Bottom Cinematic Alien-to-English Subtitle Card */}
      <div className="pointer-events-none absolute inset-x-0 bottom-[6.25rem] sm:bottom-28 flex justify-center px-3 sm:px-6">
        <div className="pointer-events-auto w-full max-w-xl rounded-2xl border border-amber-300/28 bg-[#03060f]/[0.94] shadow-[0_0_50px_rgba(0,0,0,0.88)] px-3.5 sm:px-5 py-2.5 sm:py-4 text-slate-100">
          {/* Top Alien Glyph Header & Progress Dots */}
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="font-shagan text-sm sm:text-base text-amber-300/95 leading-none shrink-0"
                title={beat.alienReading}
              >
                {beat.alienGlyphs}
              </span>
              <span className="text-[9px] uppercase tracking-[0.22em] text-cyan-200/75 truncate">
                {beat.alienReading} · {beat.transmissionTag}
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
