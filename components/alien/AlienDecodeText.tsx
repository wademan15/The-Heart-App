/**
 * Alien-to-English Live Decode Text Engine
 * Characters enter as Neo-Sumerian Shag-An cuneiform wedges, shimmer through
 * an amber-gold wavefront, and lock left-to-right into crisp English.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { encodeDecodeBuffer, getWavefrontShaganGlyph } from './shaganLanguage.ts';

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
  const [fontReady, setFontReady] = useState<boolean>(() => {
    try {
      return typeof document !== 'undefined' && Boolean(document.fonts?.check?.('12px ShaganCuneiform'));
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (fontReady || typeof document === 'undefined' || !document.fonts?.load) return;
    let alive = true;
    document.fonts
      .load('12px ShaganCuneiform')
      .then(() => {
        if (alive && document.fonts?.check?.('12px ShaganCuneiform')) {
          setFontReady(true);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [fontReady]);

  const encodedGlyphs = useMemo(() => encodeDecodeBuffer(text), [text]);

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
        ch: fontReady ? getWavefrontShaganGlyph(i, cycleTick + Math.floor(cursor)) : src,
        state: 'wavefront'
      });
    } else {
      slots.push({
        ch: fontReady
          ? (encodedGlyphs[i] ?? getWavefrontShaganGlyph(i, Math.floor(cycleTick / 2)))
          : '.',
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
              className={
                fontReady
                  ? 'font-shagan text-amber-200 [text-shadow:0_0_10px_rgba(251,191,36,0.92)]'
                  : 'text-amber-200 [text-shadow:0_0_10px_rgba(251,191,36,0.92)]'
              }
            >
              {slot.ch}
            </span>
          );
        }
        return (
          <span
            key={idx}
            aria-hidden="true"
            className={fontReady ? 'font-shagan text-cyan-300/70' : 'text-cyan-300/60'}
          >
            {slot.ch}
          </span>
        );
      })}
    </span>
  );
};
