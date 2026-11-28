import React, { useCallback, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { CanvasStage, CanvasDrawContext } from './shared/CanvasStage';

export interface SpectrumPoint {
  f: number;
  p: number;
  pLog?: number;
}

interface Props {
  spectrum: SpectrumPoint[];
  isDarkMode?: boolean;
  isActive?: boolean;
  isMinimized?: boolean;
  isPowered?: boolean;
}

const MAX_FREQ = 0.5;
const STEP_PX = 2;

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

function nearestBin(spectrum: SpectrumPoint[], f: number): number {
  let best = 0;
  let minDist = Infinity;
  for (let i = 0; i < spectrum.length; i++) {
    const d = Math.abs(spectrum[i].f - f);
    if (d < minDist) {
      minDist = d;
      best = i;
    }
  }
  return best;
}

const bandName = (f: number) =>
  f < 0.04 ? 'VLF' : f < 0.15 ? 'LF · baroreflex' : f <= 0.4 ? 'HF · breathing' : 'above HF';

/**
 * STFT waterfall rendered through the shared CanvasStage (rAF-deferred resize, visibility pause).
 * One new 2 px column is pushed per spectrum update; hover shows frequency, power and band;
 * Pause freezes the waterfall without stopping upstream DSP.
 */
export const DiagnosticsSpectrogram: React.FC<Props> = ({
  spectrum,
  isDarkMode = true,
  isActive = true,
  isMinimized = false,
  isPowered = true
}) => {
  const bufferRef = useRef<HTMLCanvasElement | null>(null);
  const bufDarkRef = useRef<boolean>(isDarkMode);
  const lastPushedRef = useRef<SpectrumPoint[] | null>(null);
  const binCacheRef = useRef<{ h: number; len: number; f0: number; f1: number; idx: Int32Array } | null>(null);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number; h: number } | null>(null);

  // Bump a version counter whenever a new spectrum array arrives so CanvasStage redraws once.
  const specVersionRef = useRef(0);
  const lastSeenSpecRef = useRef<SpectrumPoint[] | null>(null);
  if (spectrum !== lastSeenSpecRef.current) {
    lastSeenSpecRef.current = spectrum;
    specVersionRef.current += 1;
  }

  const ensureBuffer = (w: number, h: number) => {
    const prev = bufferRef.current;
    if (prev && prev.width === w && prev.height === h && bufDarkRef.current === isDarkMode) return prev;
    const next = document.createElement('canvas');
    next.width = w;
    next.height = h;
    const bCtx = next.getContext('2d');
    if (bCtx) {
      bCtx.fillStyle = isDarkMode ? '#060a12' : '#f8fafc';
      bCtx.fillRect(0, 0, w, h);
      if (prev && bufDarkRef.current === isDarkMode) bCtx.drawImage(prev, 0, 0, w, h);
    }
    bufDarkRef.current = isDarkMode;
    bufferRef.current = next;
    return next;
  };

  const getBinIndex = (h: number): Int32Array => {
    const len = spectrum.length;
    const f0 = len ? spectrum[0].f : 0;
    const f1 = len ? spectrum[len - 1].f : 0;
    const c = binCacheRef.current;
    if (c && c.h === h && c.len === len && c.f0 === f0 && c.f1 === f1) return c.idx;
    const idx = new Int32Array(h);
    for (let y = 0; y < h; y++) {
      idx[y] = nearestBin(spectrum, ((h - 1 - y) / Math.max(1, h - 1)) * MAX_FREQ);
    }
    binCacheRef.current = { h, len, f0, f1, idx };
    return idx;
  };

  const onDraw = useCallback(
    ({ ctx, width: w, height: h }: CanvasDrawContext) => {
      const buf = ensureBuffer(w, h);
      const bCtx = buf.getContext('2d');
      if (!bCtx) return;

      const fresh = spectrum.length > 0 && spectrum !== lastPushedRef.current;
      if (isActive && !paused && fresh) {
        lastPushedRef.current = spectrum;
        bCtx.drawImage(buf, STEP_PX, 0, w - STEP_PX, h, 0, 0, w - STEP_PX, h);

        let peak = 0.0001;
        for (let i = 0; i < spectrum.length; i++) {
          if (spectrum[i].f <= MAX_FREQ && spectrum[i].p > peak) peak = spectrum[i].p;
        }
        const logPeak = Math.log10(peak + 1e-6);
        const logFloor = logPeak - 2.6;
        const idx = getBinIndex(h);
        const col = bCtx.createImageData(STEP_PX, h);
        const data = col.data;
        for (let y = 0; y < h; y++) {
          const p = spectrum[idx[y]]?.p ?? 0;
          const norm = (Math.log10(p + 1e-6) - logFloor) / (logPeak - logFloor);
          const [r, g, b] = sampleSpectrogramColor(norm, isDarkMode);
          for (let dx = 0; dx < STEP_PX; dx++) {
            const o = (y * STEP_PX + dx) * 4;
            data[o] = r;
            data[o + 1] = g;
            data[o + 2] = b;
            data[o + 3] = 255;
          }
        }
        bCtx.putImageData(col, w - STEP_PX, 0);
      }

      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(buf, 0, 0, w, h);

      // Faint LF / HF band shading on the left gutter
      const yOf = (f: number) => h - (f / MAX_FREQ) * h;
      ctx.fillStyle = isDarkMode ? 'rgba(251,191,36,0.10)' : 'rgba(217,119,6,0.10)';
      ctx.fillRect(0, yOf(0.15), 6, yOf(0.04) - yOf(0.15));
      ctx.fillStyle = isDarkMode ? 'rgba(56,189,248,0.10)' : 'rgba(2,132,199,0.10)';
      ctx.fillRect(0, yOf(0.4), 6, yOf(0.15) - yOf(0.4));

      const markers = [
        { f: 0.4, label: '0.40 Hz HF', color: isDarkMode ? 'rgba(56,189,248,0.45)' : 'rgba(2,132,199,0.55)' },
        { f: 0.15, label: '0.15 Hz LF/HF', color: isDarkMode ? 'rgba(148,163,184,0.4)' : 'rgba(71,85,105,0.45)' },
        { f: 0.1, label: '0.10 Hz Mayer', color: isDarkMode ? 'rgba(251,191,36,0.7)' : 'rgba(217,119,6,0.75)' },
        { f: 0.04, label: '0.04 Hz VLF', color: isDarkMode ? 'rgba(148,163,184,0.35)' : 'rgba(71,85,105,0.4)' }
      ];
      ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
      ctx.textBaseline = 'bottom';
      for (const m of markers) {
        const yPos = Math.round(yOf(m.f)) + 0.5;
        ctx.strokeStyle = m.color;
        ctx.lineWidth = m.f === 0.1 ? 1.25 : 0.75;
        ctx.setLineDash(m.f === 0.1 ? [] : [3, 3]);
        ctx.beginPath();
        ctx.moveTo(0, yPos);
        ctx.lineTo(w, yPos);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = isDarkMode ? 'rgba(226,232,240,0.85)' : 'rgba(15,23,42,0.85)';
        ctx.fillText(m.label, 10, Math.max(11, yPos - 2));
      }

      if (hover) {
        ctx.strokeStyle = isDarkMode ? 'rgba(226,232,240,0.35)' : 'rgba(15,23,42,0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, Math.round(hover.y) + 0.5);
        ctx.lineTo(w, Math.round(hover.y) + 0.5);
        ctx.stroke();
      }
    },
    [spectrum, isDarkMode, isActive, paused, hover]
  );

  const hoverInfo = (() => {
    if (!hover || spectrum.length === 0) return null;
    const f = Math.max(0, Math.min(MAX_FREQ, ((hover.h - hover.y) / Math.max(1, hover.h)) * MAX_FREQ));
    const p = spectrum[nearestBin(spectrum, f)]?.p ?? 0;
    return { f, p, band: bandName(f) };
  })();

  return (
    <div
      className={`relative w-full h-36 rounded-xl overflow-hidden border ${
        isDarkMode ? 'bg-[#060a12] border-slate-800' : 'bg-slate-50 border-slate-200'
      }`}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setHover({ x: e.clientX - r.left, y: e.clientY - r.top, h: r.height });
      }}
      onMouseLeave={() => setHover(null)}
    >
      <CanvasStage
        mode="ondemand"
        redrawKey={`${specVersionRef.current}-${paused}-${hover?.y ?? -1}-${isDarkMode}`}
        onDraw={onDraw}
        isMinimized={isMinimized}
        isPowered={isPowered}
        ariaLabel="HRV spectrogram waterfall, 0 to 0.5 Hz"
      />
      <div className="absolute top-2 right-2.5 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-pressed={paused}
          title={paused ? 'Resume waterfall' : 'Pause waterfall'}
          className={`h-5 px-1.5 inline-flex items-center gap-1 rounded text-[9px] font-mono uppercase border ${
            isDarkMode
              ? 'bg-slate-950/80 text-slate-300 border-slate-700/70 hover:text-white'
              : 'bg-white/90 text-slate-700 border-slate-300 hover:text-slate-950'
          }`}
        >
          {paused ? <Play size={9} /> : <Pause size={9} />}
          {paused ? 'Paused' : 'Pause'}
        </button>
        <div
          className={`px-2 py-0.5 rounded text-[9px] font-mono tabular-nums tracking-wider uppercase border ${
            isDarkMode
              ? 'bg-slate-950/80 text-slate-300 border-slate-700/70'
              : 'bg-white/90 text-slate-700 border-slate-300'
          }`}
        >
          STFT Waterfall · 0–0.50 Hz
        </div>
      </div>
      {hoverInfo && hover && (
        <div
          className={`pointer-events-none absolute px-2 py-1 rounded text-[10px] font-mono tabular-nums border ${
            isDarkMode
              ? 'bg-slate-950/90 text-slate-200 border-slate-700'
              : 'bg-white/95 text-slate-800 border-slate-300'
          }`}
          style={{
            left: Math.min(hover.x + 10, 9999),
            top: Math.max(4, Math.min(hover.y - 28, hover.h - 30)),
            transform: hover.x > 220 ? 'translateX(calc(-100% - 20px))' : undefined
          }}
        >
          {hoverInfo.f.toFixed(3)} Hz · {hoverInfo.p.toFixed(1)} ms²/Hz · {hoverInfo.band}
        </div>
      )}
    </div>
  );
};
