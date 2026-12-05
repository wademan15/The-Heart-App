/**
 * Alien-to-English Live Decode Text Engine
 * Characters enter as shimmering extraterrestrial geometric glyphs, then lock
 * left-to-right behind an incandescent amber-gold decode wavefront.
 */

import React, { useEffect, useState } from 'react';

const ALIEN_GLYPHS = ['◈', '⟐', '◌', '⊹', '⟡', '⟁', '⫼', '◎', '∿', '⌬', '⟠', '⌖', '◬', '⬡'];

export interface AlienDecodeTextProps {
  text: string;
  activeKey: string;
  className?: string;
  delayMs?: number;
  speedMs?: number;
  onDecoded?: () => void;
}

interface GlyphSlot {
  ch: string;
  state: 'decoded' | 'wavefront' | 'glyph';
}

function deterministicGlyph(pos: number, tick: number): string {
  const idx = Math.abs((pos * 7 + tick * 5 + 3) % ALIEN_GLYPHS.length);
  return ALIEN_GLYPHS[idx];
}

export const AlienDecodeText: React.FC<AlienDecodeTextProps> = ({
  text,
  activeKey,
  className = '',
  delayMs = 80,
  speedMs = 1150,
  onDecoded
}) => {
  const [progress, setProgress] = useState<number>(0);
  const [cycleTick, setCycleTick] = useState<number>(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setProgress(1);
      onDecoded?.();
      return;
    }

    setProgress(0);
    setCycleTick(0);

    let rafId = 0;
    const startMs = performance.now() + delayMs;
    let notified = false;
    let lastTickBucket = 0;

    const frame = (now: number) => {
      if (now < startMs) {
        rafId = requestAnimationFrame(frame);
        return;
      }
      const elapsed = now - startMs;
      const p = Math.min(1, elapsed / Math.max(250, speedMs));
      const tickBucket = Math.floor(elapsed / 55);
      setProgress(p);
      if (tickBucket !== lastTickBucket) {
        lastTickBucket = tickBucket;
        setCycleTick(tickBucket);
      }
      if (p < 1) {
        rafId = requestAnimationFrame(frame);
      } else if (!notified) {
        notified = true;
        onDecoded?.();
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [text, activeKey, delayMs, speedMs, onDecoded]);

  const len = text.length;
  const cursor = progress * (len + 3);
  const slots: GlyphSlot[] = [];

  for (let i = 0; i < len; i++) {
    const src = text[i];
    if (src === ' ' || src === '\n') {
      slots.push({ ch: src, state: 'decoded' });
      continue;
    }
    if (progress >= 1 || i < cursor - 3.2) {
      slots.push({ ch: src, state: 'decoded' });
    } else if (i < cursor) {
      slots.push({
        ch: deterministicGlyph(i, cycleTick + Math.floor(cursor)),
        state: 'wavefront'
      });
    } else {
      slots.push({
        ch: deterministicGlyph(i, Math.floor(cycleTick / 2)),
        state: 'glyph'
      });
    }
  }

  return (
    <span className={className} aria-label={text}>
      {slots.map((slot, idx) => {
        if (slot.state === 'decoded') {
          return (
            <span key={idx} className="text-slate-100">
              {slot.ch}
            </span>
          );
        }
        if (slot.state === 'wavefront') {
          return (
            <span
              key={idx}
              aria-hidden="true"
              className="text-amber-200 drop-shadow-[0_0_8px_rgba(251,191,36,0.92)]"
            >
              {slot.ch}
            </span>
          );
        }
        return (
          <span key={idx} aria-hidden="true" className="text-cyan-300/60">
            {slot.ch}
          </span>
        );
      })}
    </span>
  );
};
