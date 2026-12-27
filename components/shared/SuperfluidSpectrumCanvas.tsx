import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CanvasStage, CanvasDrawContext } from './CanvasStage';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { getActiveHeartTheme, getActiveThemeCanvasPalette, subscribeActiveTheme } from '../../services/themeRuntime';

export interface SpectrumPoint {
  f: number;
  p: number;
}

export interface SuperfluidSpectrumCanvasProps {
  /** Current frequency spectrum bins sorted ascending by frequency `f`. */
  spectrum: SpectrumPoint[];
  /** Frequency domain [minHz, maxHz] rendered across the horizontal axis. */
  domainMin: number;
  domainMax: number;
  /** Optional shaded target resonance corridor [minHz, maxHz]. */
  targetBand?: [number, number];
  /** Optional secondary reference vertical line (e.g. 7.83 Hz Schumann). */
  referenceLine?: { hz: number; label: string; color?: string };
  /** Live dominant peak frequency (Hz) for the gliding peak line & crest bead. */
  peakFreqHz: number;
  /** Whether the live peak sits inside the target resonance zone. */
  inTargetZone?: boolean;
  /** Primary stroke & gradient accent hex color (default amber '#f59e0b'). */
  accentHex?: string;
  /** Tooltip value label (e.g. 'Echo Strength' or 'Compensated Peak'). */
  valueLabel?: string;
  /** Unit suffix for Y values (default 'mG'). */
  unit?: string;
  /** Minimum Y-axis ceiling so quiet signals don't amplify noise visually. */
  minYCeiling?: number;
  isDarkMode?: boolean;
  isMinimized?: boolean;
  isPowered?: boolean;
  heightClass?: string;
  ariaLabel?: string;
}

/**
 * Reusable 60 FPS "Superfluid" Spectrum Visualizer.
 * Uses per-bin critically-damped spring physics + smoothly damped Y-axis scaling +
 * smooth spline Bezier rendering on a Retina CanvasStage so live spectral updates
 * flow like water instead of snapping discretely on every DSP packet.
 */
export const SuperfluidSpectrumCanvas: React.FC<SuperfluidSpectrumCanvasProps> = React.memo(
  ({
    spectrum,
    domainMin,
    domainMax,
    targetBand,
    referenceLine,
    peakFreqHz,
    inTargetZone = false,
    accentHex = '#f59e0b',
    valueLabel = 'Amplitude',
    unit = 'mG',
    minYCeiling = 2.4,
    isDarkMode = true,
    isMinimized = false,
    isPowered = true,
    heightClass = 'h-56',
    ariaLabel = 'Live smooth frequency spectrum'
  }) => {
    const latestPropsRef = useRef({
      spectrum,
      domainMin,
      domainMax,
      targetBand,
      referenceLine,
      peakFreqHz,
      inTargetZone,
      accentHex,
      unit,
      minYCeiling,
      isDarkMode
    });
    latestPropsRef.current = {
      spectrum,
      domainMin,
      domainMax,
      targetBand,
      referenceLine,
      peakFreqHz,
      inTargetZone,
      accentHex,
      unit,
      minYCeiling,
      isDarkMode
    };

    // Persistent 60fps fluid simulation state (zero allocations in rAF)
    const fluidRef = useRef({
      spec: new SpectrumFluid({ omega: 6.2, floor: 0 }),
      tmpF: new Float32Array(0),
      tmpV: new Float32Array(0),
      xs: new Float32Array(0),
      ys: new Float32Array(0),
      smoothPeakHz: peakFreqHz || (domainMin + domainMax) / 2,
      smoothZoneGlow: 0,
      hoverNormX: null as number | null
    });

    const [hoverReadout, setHoverReadout] = useState<{
      xPct: number;
      hz: number;
      val: number;
    } | null>(null);
    const [, setThemeTick] = useState(0);

    useEffect(() => {
      return subscribeActiveTheme(() => setThemeTick(t => t + 1));
    }, []);

    const drawFluidSpectrum = useCallback(({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
      const {
        spectrum: spec,
        domainMin: minF,
        domainMax: maxF,
        targetBand: band,
        referenceLine: refLine,
        peakFreqHz: targetPeakHz,
        inTargetZone: inZone,
        accentHex: accent,
        unit: yUnit,
        minYCeiling: floorY,
        isDarkMode: dark
      } = latestPropsRef.current;

      const fluid = fluidRef.current;
      const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));

      const padL = 36;
      const padR = 14;
      const padT = 22;
      const padB = 24;
      const plotW = Math.max(10, width - padL - padR);
      const plotH = Math.max(10, height - padT - padB);
      const spanF = Math.max(0.001, maxF - minF);

      const xForHz = (hz: number) => padL + ((hz - minF) / spanF) * plotW;

      // Clear background cleanly (explicit dark fill for OLED hybrid theme)
      const cp = getActiveThemeCanvasPalette();
      if (cp.wellStyle === 'oled') {
        ctx.fillStyle = cp.canvasBg;
        ctx.fillRect(0, 0, width, height);
      } else {
        ctx.clearRect(0, 0, width, height);
      }

      // Sync & advance critically-damped fluid spring per frequency bin
      const n = spec ? spec.length : 0;
      if (n >= 2) {
        if (fluid.tmpF.length < n) {
          fluid.tmpF = new Float32Array(n);
          fluid.tmpV = new Float32Array(n);
          fluid.xs = new Float32Array(n);
          fluid.ys = new Float32Array(n);
        }
        for (let i = 0; i < n; i++) {
          fluid.tmpF[i] = spec[i].f;
          fluid.tmpV[i] = Math.max(0, spec[i].p);
        }
        fluid.spec.step(fluid.tmpF.subarray(0, n), fluid.tmpV.subarray(0, n), safeDt);
        const frameMax = fluid.spec.maxIn(minF, maxF);
        fluid.spec.stepCeiling(Math.max(floorY, frameMax * 1.18), safeDt, 5.5, 2.1);
      }

      // Smoothly glide peak frequency & zone luminance
      const clampedPeak = Math.max(minF, Math.min(maxF, targetPeakHz || (minF + maxF) / 2));
      fluid.smoothPeakHz = glide(fluid.smoothPeakHz, clampedPeak, 7.5, safeDt);
      fluid.smoothZoneGlow = glide(fluid.smoothZoneGlow, inZone ? 1 : 0, 4.5, safeDt);

      const yCeiling = Math.max(0.5, fluid.spec.ceiling || floorY);
      const yForVal = (val: number) => padT + plotH - Math.min(1, Math.max(0, val / yCeiling)) * plotH;

      // 1. Subtle horizontal gridlines & Y-axis ticks
      const yTickCount = 4;
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let t = 0; t <= yTickCount; t++) {
        const frac = t / yTickCount;
        const y = padT + plotH * (1 - frac);
        const val = frac * yCeiling;

        ctx.strokeStyle = cp.gridLine;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = cp.axisText;
        ctx.fillText(val.toFixed(1), padL - 6, y);
      }

      // 2. Shaded Target Resonance Corridor with gentle living breath glow
      if (band && band[1] > band[0]) {
        const bx1 = Math.max(padL, xForHz(band[0]));
        const bx2 = Math.min(padL + plotW, xForHz(band[1]));
        if (bx2 > bx1) {
          const bandGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          bandGrad.addColorStop(0, cp.calmZoneStartRgba);
          bandGrad.addColorStop(1, cp.calmZoneEndRgba);
          ctx.fillStyle = bandGrad;
          ctx.fillRect(bx1, padT, bx2 - bx1, plotH);

          // Soft corridor edges
          ctx.strokeStyle = `rgba(${cp.calmZoneRgb}, ${(0.22 + fluid.smoothZoneGlow * 0.22).toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(bx1, padT);
          ctx.lineTo(bx1, padT + plotH);
          ctx.moveTo(bx2, padT);
          ctx.lineTo(bx2, padT + plotH);
          ctx.stroke();
        }
      }

      // 3. Optional Secondary Reference Line (e.g. 7.83 Hz Schumann)
      if (refLine && refLine.hz >= minF && refLine.hz <= maxF) {
        const rx = xForHz(refLine.hz);
        const refColor = refLine.color || '#06b6d4';
        ctx.save();
        ctx.strokeStyle = refColor;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(rx, padT);
        ctx.lineTo(rx, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = refColor;
        ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(refLine.label, rx, padT - 4);
        ctx.restore();
      }

      // 4. Smooth Fluid Spline Area & Luminous Water-Surface Crest
      const m = fluid.spec.freqs.length;
      if (m >= 2 && fluid.spec.ready) {
        if (fluid.xs.length < m) {
          fluid.xs = new Float32Array(m);
          fluid.ys = new Float32Array(m);
        }
        const xs = fluid.xs;
        const ys = fluid.ys;
        for (let i = 0; i < m; i++) {
          xs[i] = xForHz(fluid.spec.freqs[i]);
          ys[i] = yForVal(fluid.spec.values[i]);
        }

        // Layered liquid fill gradient (monotone spline passes through every peak bin)
        ctx.beginPath();
        ctx.moveTo(xs[0], padT + plotH);
        traceMonotoneSpline(ctx, xs, ys, m, true);
        ctx.lineTo(xs[m - 1], padT + plotH);
        ctx.closePath();

        const ridgeGrad = ctx.createLinearGradient(padL, 0, padL + plotW, 0);
        ridgeGrad.addColorStop(0, cp.waveStops[0]);
        ridgeGrad.addColorStop(0.52, cp.waveStops[1]);
        ridgeGrad.addColorStop(1, cp.waveStops[2]);

        const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        fillGrad.addColorStop(0, cp.fillTopRgba);
        fillGrad.addColorStop(0.55, cp.fillMidRgba);
        fillGrad.addColorStop(1, 'rgba(0, 0, 0, 0.01)');
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // Outer soft water-glow stroke
        ctx.save();
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, m);
        ctx.strokeStyle = ridgeGrad;
        ctx.globalAlpha = 0.26 + fluid.smoothZoneGlow * 0.18;
        ctx.lineWidth = 6;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();

        // Crisp luminous top crest
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, m);
        ctx.strokeStyle = ridgeGrad;
        ctx.globalAlpha = 0.96;
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.restore();

        // 5. Gliding Peak Frequency Marker & Luminous Crest Dot
        const px = xForHz(fluid.smoothPeakHz);
        const peakVal = fluid.spec.sampleAt(fluid.smoothPeakHz);
        const py = yForVal(peakVal);

        ctx.save();
        ctx.strokeStyle = cp.waveStops[2];
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        // Soft pulsing halo around crest dot
        const haloR = 6.5 + Math.sin(elapsed * 4.0) * 1.4;
        ctx.fillStyle = `rgba(${cp.waveSparkRgb}, 0.30)`;
        ctx.beginPath();
        ctx.arc(px, py, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = cp.isDark ? '#ffffff' : cp.waveSparkHex;
        ctx.strokeStyle = cp.waveStops[2];
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(px, py, 3.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // 6. Interactive Hover Crosshair
        if (fluid.hoverNormX !== null) {
          const hx = padL + fluid.hoverNormX * plotW;
          const hoverHz = minF + fluid.hoverNormX * spanF;
          const hoverVal = fluid.spec.sampleAt(hoverHz);
          const hy = yForVal(hoverVal);

          ctx.save();
          ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(15, 23, 42, 0.3)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hx, padT);
          ctx.lineTo(hx, padT + plotH);
          ctx.stroke();

          ctx.fillStyle = dark ? '#ffffff' : '#0f172a';
          ctx.beginPath();
          ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 7. Crisp X-axis baseline & numeric frequency ticks
      ctx.strokeStyle = cp.cursorLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, padT + plotH);
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.stroke();

      const stepHz = spanF <= 6 ? 0.5 : 1.0;
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      ctx.fillStyle = cp.axisText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let hz = Math.ceil(minF / stepHz) * stepHz; hz <= maxF + 1e-4; hz += stepHz) {
        const x = xForHz(hz);
        ctx.fillText(hz.toFixed(1), x, padT + plotH + 6);
      }

      // Subtle Y-axis unit tag top-left
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = cp.axisText;
      ctx.fillText(yUnit, 4, padT - 4);
    }, []);

    const handlePointerMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const padL = 36;
      const padR = 14;
      const plotW = Math.max(10, rect.width - padL - padR);
      const localX = e.clientX - rect.left - padL;
      const normX = Math.max(0, Math.min(1, localX / plotW));
      fluidRef.current.hoverNormX = normX;

      const { domainMin: minF, domainMax: maxF } = latestPropsRef.current;
      const hz = minF + normX * (maxF - minF);
      const val = fluidRef.current.spec.ready ? fluidRef.current.spec.sampleAt(hz) : 0;
      setHoverReadout({ xPct: normX * 100, hz, val });
    }, []);

    const handlePointerLeave = useCallback(() => {
      fluidRef.current.hoverNormX = null;
      setHoverReadout(null);
    }, []);

    const isOled = getActiveHeartTheme().oledCharts;
    return (
      <div
        data-live-picture="spectrum"
        className={`relative w-full ${heightClass} select-none ${isOled ? 'heart-oled-well rounded-xl overflow-hidden' : ''}`}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
      >
        <CanvasStage
          mode="continuous"
          maxFps={60}
          onDraw={drawFluidSpectrum}
          isMinimized={isMinimized}
          isPowered={isPowered}
          ariaLabel={ariaLabel}
        />

        {hoverReadout && (
          <div
            className={`pointer-events-none absolute top-2 px-2.5 py-1.5 rounded-md border text-[11px] font-mono shadow-lg transition-opacity ${
              isDarkMode
                ? 'bg-slate-900/95 border-slate-700 text-slate-200'
                : 'bg-white/95 border-slate-300 text-slate-800'
            }`}
            style={{
              left: hoverReadout.xPct > 65 ? undefined : `calc(${hoverReadout.xPct}% + 12px)`,
              right: hoverReadout.xPct > 65 ? `calc(${100 - hoverReadout.xPct}% + 12px)` : undefined
            }}
          >
            <div className="text-amber-700 dark:text-amber-400 font-semibold">{hoverReadout.hz.toFixed(2)} Hz</div>
            <div className="text-[10px] opacity-85">
              {valueLabel}: {hoverReadout.val.toFixed(2)} {unit}
            </div>
          </div>
        )}
      </div>
    );
  }
);
SuperfluidSpectrumCanvas.displayName = 'SuperfluidSpectrumCanvas';
