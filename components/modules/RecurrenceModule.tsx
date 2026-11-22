
import React, { useRef, useEffect } from 'react';
import { Grid, GitCommit, Radar } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { RQAMetrics } from '../../types';

interface Props {
  metrics: RQAMetrics;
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

export const RecurrenceModule: React.FC<Props> = ({
  metrics, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const render = () => {
        const parent = canvas.parentElement;
        if (parent) {
            const dpr = window.devicePixelRatio || 1;
            canvas.width = parent.clientWidth * dpr;
            canvas.height = parent.clientHeight * dpr;
            ctx.scale(dpr, dpr);
        }
        const w = safe(canvas.width / (window.devicePixelRatio || 1));
        const h = safe(canvas.height / (window.devicePixelRatio || 1));

        ctx.clearRect(0, 0, w, h);

        const hasData = metrics && metrics.matrix && metrics.matrix.length > 5;

        if (!hasData) {
            // IDLE STATE: Radar Scan
            const time = Date.now() / 1000;
            const scanLine = (time % 2) / 2 * h;
            
            // Draw Grid
            ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
            ctx.lineWidth = 1;
            for(let i=0; i<w; i+=20) { ctx.beginPath(); ctx.moveTo(safe(i), 0); ctx.lineTo(safe(i), h); ctx.stroke(); }
            for(let j=0; j<h; j+=20) { ctx.beginPath(); ctx.moveTo(0, safe(j)); ctx.lineTo(w, safe(j)); ctx.stroke(); }
            
            // Scan Bar
            ctx.fillStyle = `rgba(45, 212, 191, 0.1)`;
            ctx.fillRect(0, safe(scanLine), w, 20);
            ctx.strokeStyle = '#2dd4bf';
            ctx.beginPath(); ctx.moveTo(0, safe(scanLine+20)); ctx.lineTo(w, safe(scanLine+20)); ctx.stroke();
            
            return;
        }

        const N = metrics.matrix.length;
        const cellW = w / N;
        const cellH = h / N;

        // Draw Matrix
        for(let i=0; i<N; i++) {
            if (!metrics.matrix[i]) continue;
            
            for(let j=0; j<N; j++) {
                if(metrics.matrix[i][j] === 1) {
                    // Color Logic based on State
                    if (i===j) {
                        ctx.fillStyle = '#fff'; // Identity Line (White)
                    } else if (metrics.state === 'LAMINAR') {
                        ctx.fillStyle = '#facc15'; // Yellow blocks (Stuck)
                    } else if (metrics.state === 'PERIODIC') {
                        ctx.fillStyle = '#2dd4bf'; // Teal diagonals (Rhythm)
                    } else {
                        ctx.fillStyle = isDarkMode ? '#475569' : '#94a3b8'; // Scattered (Chaos)
                    }
                    
                    // Optimization: Draw slightly larger to avoid sub-pixel gaps
                    ctx.fillRect(safe(i * cellW), safe(h - ((j+1) * cellH)), safe(cellW + 0.5), safe(cellH + 0.5));
                }
            }
        }
    };
    render();
  }, [metrics, isDarkMode]);

  // Safety fallbacks
  const rec = metrics?.rec || 0;
  const det = metrics?.det || 0;
  const state = metrics?.state || 'CALIBRATING';
  
  const stateColor = state === 'PERIODIC' ? 'text-teal-400' : state === 'LAMINAR' ? 'text-yellow-400' : 'text-slate-500';

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Recurrence Texture" 
      subtitle="Memory & Determinism"
      icon={<Grid className={stateColor.replace('text-','text-')} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={<span className={`text-[9px] font-bold ${stateColor}`}>{state}</span>}
    >
      <div className={`h-64 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden flex items-center justify-center`}>
          <canvas ref={canvasRef} className="w-full h-full block image-pixelated" style={{imageRendering: 'pixelated'}} />
          {(!metrics || !metrics.matrix || metrics.matrix.length <= 5) && (
              <div className="absolute bottom-4 left-4 text-[9px] font-mono text-teal-500/80 animate-pulse flex items-center gap-2">
                  <Radar size={12} />
                  <span>SCANNING TOPOLOGY...</span>
              </div>
          )}
      </div>

      <div className="grid grid-cols-2 gap-4 mt-4">
          <div className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col items-center`}>
              <span className={`text-[8px] font-bold uppercase ${mode.muted}`}>Recurrence Rate</span>
              <span className={`text-xl font-bold ${mode.text}`}>{rec.toFixed(1)}%</span>
          </div>
          <div className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col items-center`}>
              <span className={`text-[8px] font-bold uppercase ${mode.muted}`}>Determinism</span>
              <span className={`text-xl font-bold ${mode.text}`}>{det.toFixed(1)}%</span>
          </div>
      </div>
    </ModuleWrapper>
  );
};
