import React, { useEffect, useRef } from 'react';

export interface SpectrumPoint {
  f: number;
  p: number;
  pLog?: number;
}

interface Props {
  spectrum: SpectrumPoint[];
  isDarkMode?: boolean;
  isActive?: boolean;
}

/**
 * Continuous perceptual thermal colormap (deep indigo -> cyan -> amber -> white-gold)
 * for high-contrast spectral waterfall legibility in both dark and light themes.
 */
function sampleSpectrogramColor(norm: number, isDarkMode: boolean): [number, number, number] {
  const t = Math.max(0, Math.min(1, norm));
  if (isDarkMode) {
    if (t < 0.25) {
      const k = t / 0.25;
      return [Math.round(8 + k * 14), Math.round(14 + k * 42), Math.round(28 + k * 78)];
    }
    if (t < 0.55) {
      const k = (t - 0.25) / 0.3;
      return [Math.round(22 + k * 24), Math.round(56 + k * 138), Math.round(106 + k * 96)];
    }
    if (t < 0.82) {
      const k = (t - 0.55) / 0.27;
      return [Math.round(46 + k * 199), Math.round(194 - k * 28), Math.round(202 - k * 160)];
    }
    const k = (t - 0.82) / 0.18;
    return [Math.round(245 + k * 10), Math.round(166 + k * 84), Math.round(42 + k * 178)];
  }
  // Light-mode scientific colormap (clean slate-white -> teal -> cobalt -> crimson-amber)
  if (t < 0.25) {
    const k = t / 0.25;
    return [Math.round(244 - k * 34), Math.round(247 - k * 15), Math.round(252 - k * 8)];
  }
  if (t < 0.55) {
    const k = (t - 0.25) / 0.3;
    return [Math.round(210 - k * 178), Math.round(232 - k * 86), Math.round(244 - k * 56)];
  }
  if (t < 0.82) {
    const k = (t - 0.55) / 0.27;
    return [Math.round(32 + k * 190), Math.round(146 - k * 62), Math.round(188 - k * 130)];
  }
  const k = (t - 0.82) / 0.18;
  return [Math.round(222 + k * 18), Math.round(84 - k * 42), Math.round(58 - k * 28)];
}

export const DiagnosticsSpectrogram: React.FC<Props> = ({
  spectrum,
  isDarkMode = true,
  isActive = true,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bufferRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const prevDarkRef = useRef<boolean>(isDarkMode);

  // Maintain offscreen waterfall canvas & ResizeObserver cleanly without DPR scale accumulation
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(120, Math.floor(rect.width));
      const h = Math.max(96, Math.floor(rect.height));
      if (w === sizeRef.current.w && h === sizeRef.current.h) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);

      // Create or preserve offscreen 1:1 waterfall buffer
      const nextBuf = document.createElement('canvas');
      nextBuf.width = w;
      nextBuf.height = h;
      const bCtx = nextBuf.getContext('2d');
      if (bCtx) {
        bCtx.fillStyle = isDarkMode ? '#060a12' : '#f8fafc';
        bCtx.fillRect(0, 0, w, h);
        if (bufferRef.current && sizeRef.current.w > 0 && sizeRef.current.h > 0) {
          bCtx.drawImage(bufferRef.current, 0, 0, w, h);
        }
      }
      bufferRef.current = nextBuf;
      sizeRef.current = { w, h };
    };

    let resizeRafId = 0;
    const scheduleResize = () => {
      if (resizeRafId) return;
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        resize();
      });
    };

    resize();
    const ro = new ResizeObserver(scheduleResize);
    ro.observe(container);
    return () => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      ro.disconnect();
    };
  }, [isDarkMode]);

  // Clear buffer cleanly when theme flips so contrast stays uniform
  useEffect(() => {
    if (prevDarkRef.current !== isDarkMode && bufferRef.current) {
      prevDarkRef.current = isDarkMode;
      const bCtx = bufferRef.current.getContext('2d');
      if (bCtx) {
        bCtx.fillStyle = isDarkMode ? '#060a12' : '#f8fafc';
        bCtx.fillRect(0, 0, bufferRef.current.width, bufferRef.current.height);
      }
    }
  }, [isDarkMode]);

  // Push one new vertical spectral slice per update (scrolling left-to-right -> newest at right edge)
  useEffect(() => {
    if (!isActive || !spectrum || spectrum.length === 0) return;
    const canvas = canvasRef.current;
    const buf = bufferRef.current;
    if (!canvas || !buf) return;

    const { w, h } = sizeRef.current;
    if (w <= 0 || h <= 0) return;

    const bCtx = buf.getContext('2d');
    const ctx = canvas.getContext('2d');
    if (!bCtx || !ctx) return;

    const stepPx = 2;
    // Shift existing waterfall left by stepPx
    bCtx.drawImage(buf, stepPx, 0, w - stepPx, h, 0, 0, w - stepPx, h);

    // Filter to HRV physiological band 0.00 - 0.50 Hz
    const maxFreq = 0.5;
    let peak = 0.0001;
    for (let i = 0; i < spectrum.length; i++) {
      if (spectrum[i].f <= maxFreq && spectrum[i].p > peak) {
        peak = spectrum[i].p;
      }
    }
    const logPeak = Math.log10(peak + 1e-6);
    const logFloor = logPeak - 2.6; // ~26 dB dynamic range

    // Draw new vertical column at right edge
    const xStart = w - stepPx;
    const colImg = bCtx.createImageData(stepPx, h);
    const data = colImg.data;

    for (let y = 0; y < h; y++) {
      // Top = 0.50 Hz, Bottom = 0.00 Hz
      const targetFreq = ((h - 1 - y) / Math.max(1, h - 1)) * maxFreq;
      // Find nearest bin
      let bestP = 0;
      let minDist = Infinity;
      for (let i = 0; i < spectrum.length; i++) {
        const d = Math.abs(spectrum[i].f - targetFreq);
        if (d < minDist) {
          minDist = d;
          bestP = spectrum[i].p;
        }
      }
      const logVal = Math.log10(bestP + 1e-6);
      const norm = Math.max(0, Math.min(1, (logVal - logFloor) / (logPeak - logFloor)));
      const [r, g, b] = sampleSpectrogramColor(norm, isDarkMode);

      for (let dx = 0; dx < stepPx; dx++) {
        const idx = (y * stepPx + dx) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    bCtx.putImageData(colImg, xStart, 0);

    // Render to visible DPR canvas using setTransform (zero scale accumulation)
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(buf, 0, 0, w, h);

    // Draw reference physiological frequency bands
    const markers = [
      { f: 0.40, label: '0.40 Hz HF', color: isDarkMode ? 'rgba(56,189,248,0.45)' : 'rgba(2,132,199,0.55)' },
      { f: 0.15, label: '0.15 Hz LF/HF', color: isDarkMode ? 'rgba(148,163,184,0.4)' : 'rgba(71,85,105,0.45)' },
      { f: 0.10, label: '0.10 Hz Mayer', color: isDarkMode ? 'rgba(251,191,36,0.7)' : 'rgba(217,119,6,0.75)' },
      { f: 0.04, label: '0.04 Hz VLF', color: isDarkMode ? 'rgba(148,163,184,0.35)' : 'rgba(71,85,105,0.4)' },
    ];

    ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'bottom';
    for (const m of markers) {
      const yPos = Math.round(h - (m.f / maxFreq) * h) + 0.5;
      ctx.strokeStyle = m.color;
      ctx.lineWidth = m.f === 0.10 ? 1.25 : 0.75;
      ctx.setLineDash(m.f === 0.10 ? [] : [3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, yPos);
      ctx.lineTo(w, yPos);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = isDarkMode ? 'rgba(226,232,240,0.85)' : 'rgba(15,23,42,0.85)';
      ctx.fillText(m.label, 6, Math.max(11, yPos - 2));
    }
  }, [spectrum, isDarkMode, isActive]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-36 rounded-xl overflow-hidden border ${
        isDarkMode ? 'bg-[#060a12] border-slate-800' : 'bg-slate-50 border-slate-200'
      }`}
    >
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />
      <div
        className={`absolute top-2 right-2.5 px-2 py-0.5 rounded text-[9px] font-mono tabular-nums tracking-wider uppercase border ${
          isDarkMode
            ? 'bg-slate-950/80 text-slate-300 border-slate-700/70'
            : 'bg-white/90 text-slate-700 border-slate-300'
        }`}
      >
        STFT Waterfall · 0–0.50 Hz
      </div>
    </div>
  );
};
