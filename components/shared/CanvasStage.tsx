import React, { useRef, useEffect, useSyncExternalStore } from 'react';
import { useCalmLabels } from '../../hooks/useCalmReadout';
import { useVisibilityPause } from '../../hooks/useVisibilityPause';
import { decorDt } from '../../services/motionPreference';
import { getActiveHeartTheme, subscribeActiveTheme } from '../../services/themeRuntime';

export interface CanvasDrawContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  /** Seconds since the last frame: for traces, needles and anything that carries information. */
  dt: number;
  /** Clock for decoration only (halos, glows, orbits). It stands still while motion is calm. */
  elapsed: number;
  dpr: number;
  /**
   * What to print for a live number: pass a name for the label and the text it would read now.
   * Its digits turn over with every other number on the screen, at most once every two seconds.
   */
  calm: (key: string, text: string) => string;
}

const asItIs = (_key: string, text: string) => text;

interface CanvasStageProps {
  /** Called on each animation frame (or once on resize/dependency update when mode='ondemand') */
  onDraw: (frame: CanvasDrawContext) => void;
  /** 'continuous' runs rAF while visible; 'ondemand' draws once per redrawKey/resize */
  mode?: 'continuous' | 'ondemand';
  /** Trigger key for 'ondemand' redraws */
  redrawKey?: unknown;
  /** Optional target FPS cap (e.g. 30 for lower CPU usage); default 60 */
  maxFps?: number;
  isMinimized?: boolean;
  isPowered?: boolean;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  /** The picture draws with getChartColors(): its well follows the theme and it redraws on a theme change. */
  themed?: boolean;
}

/**
 * Shared, zero-leak, Retina-crisp 2D Canvas primitive.
 * - Uses ResizeObserver so canvas backing buffers are NEVER reallocated per frame.
 * - Applies ctx.setTransform(dpr, 0, 0, dpr, 0, 0) cleanly every frame (no scale accumulation).
 * - Stabilizes onDraw via ref so heartbeat prop updates NEVER tear down/restart rAF.
 * - Automatically pauses rendering when off-screen, hidden, minimized, or powered off.
 */
export const CanvasStage: React.FC<CanvasStageProps> = ({
  onDraw,
  mode = 'continuous',
  redrawKey,
  maxFps = 60,
  isMinimized = false,
  isPowered = true,
  className = 'w-full h-full block',
  style,
  ariaLabel,
  themed = false
}) => {
  const theme = useSyncExternalStore(subscribeActiveTheme, getActiveHeartTheme);
  const themeKey = themed ? theme : null;
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(onDraw);
  drawRef.current = onDraw;

  const calm = useCalmLabels();
  const sizeRef = useRef({ width: 0, height: 0, dpr: 1 });
  const isActive = useVisibilityPause(containerRef, isMinimized, isPowered);

  // Track container dimensions cleanly via ResizeObserver (deferred to rAF to avoid RO loops)
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let resizeRafId = 0;

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.max(1, Math.round(rect.width));
      const cssH = Math.max(1, Math.round(rect.height));
      const physW = Math.round(cssW * dpr);
      const physH = Math.round(cssH * dpr);

      if (canvas.width !== physW || canvas.height !== physH) {
        canvas.width = physW;
        canvas.height = physH;
      }
      sizeRef.current = { width: cssW, height: cssH, dpr };
    };

    const scheduleSync = () => {
      if (resizeRafId) return;
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        syncSize();
      });
    };

    syncSize();
    const ro = new ResizeObserver(scheduleSync);
    ro.observe(container);
    return () => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      ro.disconnect();
    };
  }, []);

  // Continuous animation loop (pauses when invisible/minimized/off)
  useEffect(() => {
    if (mode !== 'continuous' || !isActive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let decorSec = 0;
    const minInterval = maxFps > 0 ? 1000 / maxFps : 0;
    let lastFrameDrawn = 0;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (minInterval > 0 && now - lastFrameDrawn < minInterval - 1) return;

      const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      lastFrameDrawn = now;
      decorSec += decorDt(dt);

      const { width, height, dpr } = sizeRef.current;
      if (width <= 1 || height <= 1) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawRef.current({
        ctx,
        width,
        height,
        dt,
        elapsed: decorSec,
        dpr,
        calm
      });
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [mode, isActive, maxFps, calm]);

  // On-demand render pass (triggers on redrawKey or becoming visible)
  useEffect(() => {
    if (mode !== 'ondemand' || !isActive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rafId = requestAnimationFrame(() => {
      const { width, height, dpr } = sizeRef.current;
      if (width <= 1 || height <= 1) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Drawn once per change, so a label held back here would not get its next chance
      drawRef.current({ ctx, width, height, dt: 0, elapsed: 0, dpr, calm: asItIs });
    });
    return () => cancelAnimationFrame(rafId);
  }, [mode, isActive, redrawKey, themeKey]);

  return (
    <div
      ref={containerRef}
      data-live-picture="canvas"
      className={`relative w-full h-full min-h-[inherit] overflow-hidden rounded-xl ${
        themeKey?.oledCharts ? 'heart-oled-well' : 'heart-chart-well'
      }`}
    >
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 ${className}`}
        style={style}
        role={ariaLabel ? 'img' : undefined}
        aria-label={ariaLabel}
      />
    </div>
  );
};
