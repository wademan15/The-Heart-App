
import React, { useRef, useEffect } from 'react';
import { TrendingUp } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  ecgBuffer: React.MutableRefObject<{ i: number; v: number }[]>; // Raw Buffer Access
  isPolar: boolean;
  isSimulating: boolean;
  bpm: number;
  mode: any;
  theme: any;
  isDarkMode: boolean;
  // Wrapper Props
  id: string;
  index: number;
  isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

// Safety First
const safe = (n: number) => Number.isFinite(n) ? n : 0;

export const EcgModule: React.FC<Props> = ({
  ecgBuffer, isPolar, isSimulating, bpm, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId: number;

    const render = () => {
      if (!canvasRef.current || !ctx) return;

      const parent = canvas.parentElement;
      if (parent) {
        const dpr = window.devicePixelRatio || 1;
        const targetW = parent.clientWidth * dpr;
        const targetH = parent.clientHeight * dpr;
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
          ctx.scale(dpr, dpr);
        }
      }

      const w = safe(canvas.width / (window.devicePixelRatio || 1));
      const h = safe(canvas.height / (window.devicePixelRatio || 1));

      ctx.clearRect(0, 0, w, h);

      ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
      ctx.lineWidth = 1;
      const stepX = 50;
      for (let x = 0; x < w; x += stepX) {
        ctx.beginPath(); ctx.moveTo(safe(x), 0); ctx.lineTo(safe(x), h); ctx.stroke();
      }

      const data = ecgBuffer.current;
      if (!data || data.length < 2) {
        frameId = requestAnimationFrame(render);
        return;
      }

      ctx.beginPath();
      ctx.strokeStyle = theme.hex;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';

      const slice = data.slice(-300);
      const pointStep = w / (slice.length - 1);

      let minV = 999, maxV = -999;
      for(let i=0; i<slice.length; i++) {
          if (slice[i].v < minV) minV = slice[i].v;
          if (slice[i].v > maxV) maxV = slice[i].v;
      }
      if (minV === 999) { minV = -1; maxV = 1; }
      
      const range = (maxV - minV) || 1;
      const paddedMin = minV - (range * 0.1);
      const paddedRange = range * 1.2;

      for (let i = 0; i < slice.length; i++) {
        const x = i * pointStep;
        const y = h - ((slice[i].v - paddedMin) / paddedRange) * h;
        if (i === 0) ctx.moveTo(safe(x), safe(y));
        else ctx.lineTo(safe(x), safe(y));
      }

      ctx.shadowBlur = 10;
      ctx.shadowColor = theme.hex;
      ctx.stroke();
      ctx.shadowBlur = 0;

      const time = Date.now() / 2000;
      const scanX = (time % 1) * w;
      const grad = ctx.createLinearGradient(safe(scanX), 0, safe(scanX + 50), 0);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.1)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      frameId = requestAnimationFrame(render);
    };

    frameId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frameId);
  }, [isDarkMode, theme.hex, ecgBuffer]);

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="ECG" 
      subtitle={isPolar ? 'Polar H10' : isSimulating ? 'Synthesized' : 'Standby'}
      icon={<TrendingUp className={theme.primary} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        <div className={`px-3 py-1 ${theme.bg}/10 border ${theme.border}/20 rounded-full text-[8px] ${theme.primary} font-bold uppercase tracking-widest`}>
          {isPolar ? '130Hz LIVE' : (isSimulating ? `${bpm} BPM Sync` : 'Standby')}
        </div>
      }
    >
      <div className="h-48 w-full relative overflow-hidden">
        <canvas ref={canvasRef} className="block w-full h-full" />
        <div className="absolute top-2 right-3 text-[8px] font-mono text-slate-500 pointer-events-none">
            {isPolar ? 'SR: 130Hz' : 'SR: SIM'}
        </div>
      </div>
    </ModuleWrapper>
  );
};
