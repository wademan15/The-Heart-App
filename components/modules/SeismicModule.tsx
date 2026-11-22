
import React, { useRef, useEffect, useState } from 'react';
import { Activity, Waves, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { SeismicMetrics } from '../../types';
import { fftRadix2 } from '../../services/signalProcessing';

interface Props {
  metrics: SeismicMetrics;
  accBuffer: React.MutableRefObject<{ t: number, x: number, y: number, z: number }[]>;
  mode: any; theme: any; isDarkMode: boolean;
  id: string; index: number; isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

const safe = (n: number) => Number.isFinite(n) ? n : 0;
const safeNum = (n: number, fallback = 0) => Number.isFinite(n) && !isNaN(n) ? n : fallback;

export const SeismicModule: React.FC<Props> = ({
  metrics, accBuffer, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fftHistoryRef = useRef<number[][]>([]);
  const [activeOverlay, setActiveOverlay] = useState<'CRISP' | 'MURMUR' | null>(null);

  useEffect(() => {
    if (isMinimized || isPowered === false) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const N = 64;
    const re = new Float64Array(N);
    const im = new Float64Array(N);
    const hann = new Float64Array(N);
    for (let i = 0; i < N; i++) {
        hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
    }

    let frameId: number;
    let lastDraw = 0;

    const render = (now: number) => {
        frameId = requestAnimationFrame(render);
        if (now - lastDraw < 66) return; // ~15fps spectrogram update
        lastDraw = now;

        const parent = canvas.parentElement;
        const dpr = window.devicePixelRatio || 1;
        if (parent) {
            const targetW = Math.round(parent.clientWidth * dpr);
            const targetH = Math.round(parent.clientHeight * dpr);
            if (targetW > 0 && targetH > 0 && (canvas.width !== targetW || canvas.height !== targetH)) {
                canvas.width = targetW;
                canvas.height = targetH;
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            }
        }
        const w = safe(canvas.width / dpr);
        const h = safe(canvas.height / dpr);

        const currentFrame = new Array<number>(32);

        if (!accBuffer.current || accBuffer.current.length < N) {
            for (let k = 0; k < 32; k++) currentFrame[k] = 0.01;
        } else {
            const buf = accBuffer.current;
            const start = buf.length - N;
            let sumZ = 0;
            let maxAbs = 0;
            for (let i = 0; i < N; i++) {
                const z = buf[start + i].z;
                sumZ += z;
                const az = Math.abs(z);
                if (az > maxAbs) maxAbs = az;
            }
            const meanZ = sumZ / N;
            // Normalize Polar H10 mG (~1000 = 1G) vs G (~1 = 1G)
            const unitScale = maxAbs > 20 ? 1 / 1000 : 1;

            for (let i = 0; i < N; i++) {
                re[i] = (buf[start + i].z - meanZ) * unitScale * hann[i];
                im[i] = 0;
            }
            fftRadix2(re, im);

            for (let k = 0; k < 32; k++) {
                const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]) / N;
                currentFrame[k] = Math.min(1, mag * 35);
            }
        }

        fftHistoryRef.current.push(currentFrame);
        if (fftHistoryRef.current.length > 200) fftHistoryRef.current.shift();

        ctx.clearRect(0, 0, w, h);
        const cellW = w / 200;
        const cellH = h / 32;

        const hist = fftHistoryRef.current;
        for (let x = 0; x < hist.length; x++) {
            const col = hist[x];
            const px = safe(x * cellW);
            for (let y = 0; y < 32; y++) {
                const intensity = Math.min(1, col[y]);
                if (intensity < 0.02) continue;
                if (intensity < 0.05) {
                    ctx.fillStyle = isDarkMode ? `rgba(50,50,50,${safe(intensity * 2)})` : `rgba(200,200,200,${safe(intensity * 2)})`;
                } else {
                    const r = Math.round(intensity * 255);
                    const g = Math.round(intensity * intensity * 200);
                    const b = Math.round(intensity * intensity * intensity * intensity * 100);
                    ctx.fillStyle = `rgb(${r},${g},${b})`;
                }
                ctx.fillRect(px, safe(h - ((y + 1) * cellH)), safe(cellW + 1), safe(cellH + 1));
            }
        }
        
        ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = 1; ctx.beginPath();
        for (let i = 0; i < 4; i++) { const y = i * (h / 4); ctx.moveTo(0, safe(y)); ctx.lineTo(w, safe(y)); }
        ctx.stroke();
    };
    frameId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frameId);
  }, [accBuffer, isDarkMode, isMinimized, isPowered]);

  const crispness = safeNum(metrics.valveCrispness);
  const murmur = safeNum(metrics.murmurIndex);

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'CRISP') return {
          title: "Valve Crispness",
          value: crispness.toFixed(2),
          desc: "High-frequency energy in Z-axis (S1/S2 sharpness).",
          insight: "Higher is better. Indicates sharp valve closure.",
          color: "#f97316"
      };
      if (activeOverlay === 'MURMUR') return {
          title: "Murmur Index",
          value: murmur.toFixed(2),
          desc: "Noise energy between beats.",
          insight: "Lower is better. High values indicate turbulence.",
          color: "#f97316"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="Seismic Spectrogram" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={<span className="text-[9px] font-bold text-orange-500">Z-AXIS RESONANCE</span>}
    >
      <div className="relative">
          {overlay && (
               <div 
                   className="absolute inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in zoom-in-95 duration-200 cursor-pointer rounded-xl border border-white/10"
                   onClick={(e) => { e.stopPropagation(); setActiveOverlay(null); }}
               >
                   <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 mb-2">{overlay.title}</span>
                   <span className="text-3xl font-mono font-bold mb-3" style={{ color: overlay.color }}>{overlay.value}</span>
                   <p className="text-xs text-white leading-relaxed mb-2 max-w-[240px]">{overlay.desc}</p>
                   <div className="h-px w-10 bg-white/10 my-2" />
                   <p className="text-[9px] font-medium opacity-80 max-w-[200px]" style={{ color: overlay.color }}>{overlay.insight}</p>
                   <span className="absolute bottom-4 text-[8px] text-slate-600 uppercase tracking-widest">Tap to Close</span>
               </div>
           )}

          <div className="flex justify-between items-center mb-4">
            <div className="flex items-center gap-3">
              <Activity className="text-orange-500" size={18} />
              <div className="flex flex-col">
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>Seismic Spectrogram</span>
                <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>Heart Sound & Valve Vibration</span>
              </div>
            </div>
          </div>

          <div className={`h-40 w-full rounded-xl border border-white/10 relative overflow-hidden mb-4 bg-transparent`}>
              <canvas ref={canvasRef} width={400} height={100} className="w-full h-full block" />
              <div className="absolute bottom-1 right-2 text-[8px] text-white/50 font-mono">0Hz</div>
              <div className="absolute top-1 right-2 text-[8px] text-white/50 font-mono">65Hz</div>
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('CRISP')} className={`p-3 rounded-xl border border-white/10 bg-white/5 cursor-pointer hover:bg-white/10 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Valve Crispness</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-orange-400`}>{crispness.toFixed(2)}</span>
              </div>
              <div onClick={() => setActiveOverlay('MURMUR')} className={`p-3 rounded-xl border border-white/10 bg-white/5 cursor-pointer hover:bg-white/10 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Murmur Index</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-orange-400`}>{murmur.toFixed(2)}</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
