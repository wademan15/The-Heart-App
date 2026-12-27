import React, { useCallback, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { CanvasStage, CanvasDrawContext } from './shared/CanvasStage';
import type { MbdCplMetrics } from '../types';

export interface SpectrumPoint {
  f: number;
  p: number;
  pLog?: number;
}

interface Props {
  spectrum: SpectrumPoint[];
  mbdCpl?: MbdCplMetrics;
  isDarkMode?: boolean;
  isActive?: boolean;
  isMinimized?: boolean;
  isPowered?: boolean;
  heightClass?: string;
  plain?: boolean;
}

type SpectrogramMode = 'MBD_CPL' | 'STFT';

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
  f < 0.04 ? 'VLF (excluded in MBD)' : f < 0.15 ? 'LF · baroreflex' : f <= 0.4 ? 'HF · breathing' : 'above HF';

/**
 * Dual-mode Time-Frequency Spectrogram:
 * - Primary: Modified B-Distribution (MBD, beta=0.015) + 10-Connected Component Linking (CPL)
 *   continuous LF & HF ridges (Dong et al. 2012), excluding VLF < 0.04 Hz.
 * - Fallback: Classic STFT Welch waterfall.
 */
export const DiagnosticsSpectrogram: React.FC<Props> = ({
  spectrum,
  mbdCpl,
  isDarkMode = true,
  isActive = true,
  isMinimized = false,
  isPowered = true,
  heightClass = 'h-36',
  plain = false
}) => {
  const bufferRef = useRef<HTMLCanvasElement | null>(null);
  const bufDarkRef = useRef<boolean>(isDarkMode);
  const lastPushedRef = useRef<SpectrumPoint[] | null>(null);
  const binCacheRef = useRef<{ h: number; len: number; f0: number; f1: number; idx: Int32Array } | null>(null);
  const [specMode, setSpecMode] = useState<SpectrogramMode>('MBD_CPL');
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number; h: number } | null>(null);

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
      const yOf = (f: number) => h - (f / MAX_FREQ) * h;

      if (specMode === 'MBD_CPL' && mbdCpl && mbdCpl.ready && mbdCpl.surface.length > 0 && mbdCpl.freqsHz.length > 1) {
        ctx.fillStyle = isDarkMode ? '#060a12' : '#f8fafc';
        ctx.fillRect(0, 0, w, h);

        const nT = mbdCpl.surface.length;
        const nF = mbdCpl.freqsHz.length;
        const colW = w / Math.max(1, nT);

        for (let t = 0; t < nT; t++) {
          const slice = mbdCpl.surface[t];
          const x = t * colW;
          for (let fi = 0; fi < nF; fi++) {
            const f = mbdCpl.freqsHz[fi];
            const fNext = fi + 1 < nF ? mbdCpl.freqsHz[fi + 1] : Math.min(MAX_FREQ, f + 0.01);
            const yTop = yOf(fNext);
            const yBot = yOf(f);
            const val = slice[fi] ?? 0;
            const [r, g, b] = sampleSpectrogramColor(Math.pow(Math.max(0, Math.min(1, val)), 0.72), isDarkMode);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(x, yTop, colW + 0.8, Math.max(1, yBot - yTop + 0.6));
          }
        }

        // Shade VLF (<0.04 Hz) excluded region clearly
        const vlfY = yOf(0.04);
        ctx.fillStyle = isDarkMode ? 'rgba(2, 6, 23, 0.82)' : 'rgba(226, 232, 240, 0.85)';
        ctx.fillRect(0, vlfY, w, h - vlfY);

        const t0 = mbdCpl.timesSec[0] ?? 0;
        const t1 = mbdCpl.timesSec[mbdCpl.timesSec.length - 1] ?? Math.max(1, nT - 1);
        const tSpan = Math.max(1e-6, t1 - t0);

        // Draw 10-Connected CPL Ridges (LF = amber, HF = cyan)
        const drawRidge = (pts: { tSec: number; freqHz: number }[], stroke: string) => {
          if (pts.length < 2) return;
          ctx.save();
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 2.2;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const x = ((pts[i].tSec - t0) / tSpan) * w;
            const y = yOf(pts[i].freqHz);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          const last = pts[pts.length - 1];
          ctx.fillStyle = stroke;
          ctx.beginPath();
          ctx.arc(((last.tSec - t0) / tSpan) * w, yOf(last.freqHz), 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        };

        drawRidge(mbdCpl.lfRidge, '#fbbf24');
        drawRidge(mbdCpl.hfRidge, '#22d3ee');
      } else {
        // Classic STFT Waterfall (or buffering fallback while MBD warms up)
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
      }

      // Faint LF / HF band shading on the left gutter
      ctx.fillStyle = isDarkMode ? 'rgba(251,191,36,0.12)' : 'rgba(217,119,6,0.12)';
      ctx.fillRect(0, yOf(0.15), 6, yOf(0.04) - yOf(0.15));
      ctx.fillStyle = isDarkMode ? 'rgba(56,189,248,0.12)' : 'rgba(2,132,199,0.12)';
      ctx.fillRect(0, yOf(0.4), 6, yOf(0.15) - yOf(0.4));

      const markers = plain
        ? [
            { f: 0.4, label: '0.40 Hz Breath', color: isDarkMode ? 'rgba(56,189,248,0.45)' : 'rgba(2,132,199,0.55)' },
            { f: 0.15, label: '0.15 Hz Split', color: isDarkMode ? 'rgba(148,163,184,0.4)' : 'rgba(71,85,105,0.45)' },
            { f: 0.1, label: '0.10 Hz 10s Wave', color: isDarkMode ? 'rgba(251,191,36,0.7)' : 'rgba(217,119,6,0.75)' },
            { f: 0.04, label: '0.04 Hz Slow Drift', color: isDarkMode ? 'rgba(148,163,184,0.4)' : 'rgba(71,85,105,0.45)' }
          ]
        : [
            { f: 0.4, label: '0.40 Hz HF', color: isDarkMode ? 'rgba(56,189,248,0.45)' : 'rgba(2,132,199,0.55)' },
            { f: 0.15, label: '0.15 Hz LF/HF', color: isDarkMode ? 'rgba(148,163,184,0.4)' : 'rgba(71,85,105,0.45)' },
            { f: 0.1, label: '0.10 Hz Mayer', color: isDarkMode ? 'rgba(251,191,36,0.7)' : 'rgba(217,119,6,0.75)' },
            {
              f: 0.04,
              label: specMode === 'MBD_CPL' ? '0.04 Hz VLF excl.' : '0.04 Hz VLF',
              color: isDarkMode ? 'rgba(148,163,184,0.4)' : 'rgba(71,85,105,0.45)'
            }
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
    [spectrum, mbdCpl, specMode, isDarkMode, isActive, paused, hover, plain]
  );

  const hoverInfo = (() => {
    if (!hover || spectrum.length === 0) return null;
    const f = Math.max(0, Math.min(MAX_FREQ, ((hover.h - hover.y) / Math.max(1, hover.h)) * MAX_FREQ));
    const p = spectrum[nearestBin(spectrum, f)]?.p ?? 0;
    return { f, p, band: bandName(f) };
  })();

  const showingMbd = specMode === 'MBD_CPL' && Boolean(mbdCpl?.ready);

  return (
    <div
      data-live-picture="spectrogram"
      className={`relative w-full ${heightClass} rounded-xl overflow-hidden border ${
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
        redrawKey={`${specVersionRef.current}-${specMode}-${mbdCpl?.currentLfHz ?? 0}-${mbdCpl?.currentHfHz ?? 0}-${paused}-${hover?.y ?? -1}-${isDarkMode}`}
        onDraw={onDraw}
        isMinimized={isMinimized}
        isPowered={isPowered}
        ariaLabel="HRV Modified B-Distribution and STFT spectrogram, 0 to 0.5 Hz"
      />
      {plain ? (
        <div className="absolute top-2 right-2.5 flex items-center gap-1.5">
          <div
            className={`px-2 py-0.5 rounded text-[9px] font-mono tabular-nums tracking-wider uppercase border ${
              isDarkMode
                ? 'bg-slate-950/80 text-slate-300 border-slate-700/70'
                : 'bg-white/90 text-slate-700 border-slate-300'
            }`}
          >
            Rhythm History · 0 to 0.50 Hz
          </div>
        </div>
      ) : (
        <div className="absolute top-2 right-2.5 flex items-center gap-1.5">
          <div
            className={`inline-flex flex-wrap items-center p-0.5 rounded border max-w-full text-[9px] font-mono ${
              isDarkMode ? 'bg-slate-950/85 border-slate-700/70' : 'bg-white/90 border-slate-300'
            }`}
          >
            <button
              type="button"
              onClick={() => setSpecMode('MBD_CPL')}
              className={`px-1.5 py-0.5 rounded transition-colors whitespace-nowrap shrink-0 ${
                specMode === 'MBD_CPL'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              MBD + CPL
            </button>
            <button
              type="button"
              onClick={() => setSpecMode('STFT')}
              className={`px-1.5 py-0.5 rounded transition-colors whitespace-nowrap shrink-0 ${
                specMode === 'STFT'
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Classic STFT
            </button>
          </div>

          {specMode === 'STFT' && (
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-pressed={paused}
              title={paused ? 'Resume waterfall' : 'Pause waterfall'}
              className={`h-5 px-1.5 inline-flex items-center gap-1 rounded text-[9px] font-mono uppercase border whitespace-nowrap shrink-0 ${
                isDarkMode
                  ? 'bg-slate-950/80 text-slate-300 border-slate-700/70 hover:text-white'
                  : 'bg-white/90 text-slate-700 border-slate-300 hover:text-slate-950'
              }`}
            >
              {paused ? <Play size={9} /> : <Pause size={9} />}
              {paused ? 'Paused' : 'Pause'}
            </button>
          )}

          <div
            className={`hidden sm:block px-2 py-0.5 rounded text-[9px] font-mono tabular-nums tracking-wider uppercase border ${
              isDarkMode
                ? 'bg-slate-950/80 text-slate-300 border-slate-700/70'
                : 'bg-white/90 text-slate-700 border-slate-300'
            }`}
          >
            {showingMbd
              ? `LF ${mbdCpl!.currentLfHz.toFixed(3)} · HF ${mbdCpl!.currentHfHz.toFixed(3)} Hz${mbdCpl!.tfpfApplied ? ' · TFPF' : ''}`
              : 'STFT Waterfall · 0–0.50 Hz'}
          </div>
        </div>
      )}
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
          {plain
            ? `${(hoverInfo.f * 60).toFixed(1)}/min (${hoverInfo.f.toFixed(2)} Hz) · ${hoverInfo.f < 0.04 ? 'Slow Drift' : hoverInfo.f < 0.15 ? '10s Wave' : 'Breath'}`
            : `${hoverInfo.f.toFixed(3)} Hz · ${hoverInfo.p.toFixed(1)} ms²/Hz · ${hoverInfo.band}`}
        </div>
      )}
    </div>
  );
};
