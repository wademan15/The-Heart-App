
import React, { useEffect, useRef, useState } from 'react';
import { Triangle, Activity, Info, Loader2 } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { BaevskyMetrics } from '../../types';

// --- BAEVSKY VISUALIZER CONSTANTS ---
const BIN_SIZE = 50;     // Resolution (50ms bins)
const MIN_RR = 400;      // 150 BPM (Fastest visual cap)
const MAX_RR = 1500;     // 40 BPM (Slowest visual cap for deep meditators)
const BIN_COUNT = Math.ceil((MAX_RR - MIN_RR) / BIN_SIZE);

// COLORS
const COLOR_STRESS = '#ff2a6d'; // Neon Red (High Load)
const COLOR_LOAD = '#fbbf24';   // Amber
const COLOR_FLOW = '#05d9e8';   // Cyan (Readiness)
const COLOR_ATHLETE = '#a855f7'; // Violet (Deep Parasympathetic)

interface Props {
  latestRrIntervals: number[];
  metrics: BaevskyMetrics;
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

export const BaevskyModule: React.FC<Props> = ({
  latestRrIntervals, metrics, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'SI' | 'AMO' | 'MXDM' | null>(null);
  
  // REFS (Performance)
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const currentShape = useRef(new Array(BIN_COUNT).fill(0)); // For animation smoothing
  const visualBuffer = useRef<number[]>([]); 

  // 1. VISUAL DATA INGESTION
  useEffect(() => {
    if (latestRrIntervals.length > 0) {
        latestRrIntervals.forEach(rr => {
            if (rr > 300 && rr < 2000) {
                visualBuffer.current.push(rr);
            }
        });
        // Keep visual buffer short (50 beats) for responsive geometry animation
        while (visualBuffer.current.length > 50) {
            visualBuffer.current.shift();
        }
    }
  }, [latestRrIntervals]);

  // 2. THE GEOMETRY LOOP (60FPS)
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    let animationFrame: number;

    const render = () => {
      if (!ctx || !canvas) return;
      
      const parent = canvas.parentElement;
      if (parent) {
          const dpr = window.devicePixelRatio || 1;
          if (canvas.width !== parent.clientWidth * dpr || canvas.height !== parent.clientHeight * dpr) {
              canvas.width = parent.clientWidth * dpr;
              canvas.height = parent.clientHeight * dpr;
              ctx.scale(dpr, dpr);
          }
      }

      const w = canvas.width / (window.devicePixelRatio || 1);
      const h = canvas.height / (window.devicePixelRatio || 1);

      ctx.clearRect(0, 0, w, h);

      // A. CALCULATE TARGET SHAPE (Visual Histogram)
      const targetShape = new Array(BIN_COUNT).fill(0);
      const hasData = visualBuffer.current.length > 10;
      
      if (hasData) {
        visualBuffer.current.forEach(rr => {
           const clamped = Math.max(MIN_RR, Math.min(MAX_RR, rr));
           const binIndex = Math.floor((clamped - MIN_RR) / BIN_SIZE);
           if (binIndex < BIN_COUNT) targetShape[binIndex]++;
        });
      }

      // B. PHYSICS LERP (Morph the Prism)
      for (let i = 0; i < BIN_COUNT; i++) {
        currentShape.current[i] += (targetShape[i] - currentShape.current[i]) * 0.1;
      }

      // Dynamic Color based on the OFFICIAL METRIC zone
      const activeColor = metrics.zone === 'STRESS' ? COLOR_STRESS : 
                          metrics.zone === 'LOAD' ? COLOR_LOAD : 
                          metrics.zone === 'ATHLETE' ? COLOR_ATHLETE : COLOR_FLOW;

      // Draw Polygon
      ctx.beginPath();
      ctx.moveTo(0, h);

      for (let i = 0; i < BIN_COUNT; i++) {
         const x = (i / (BIN_COUNT - 1)) * w;
         const binVal = currentShape.current[i];
         const maxExpectedBin = 20; 
         const normalizedHeight = (binVal / maxExpectedBin) * (h * 0.9);
         const y = h - normalizedHeight;
         ctx.lineTo(x, y);
      }
      
      ctx.lineTo(w, h);
      ctx.closePath();

      // FILL
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, activeColor);
      grad.addColorStop(0.5, activeColor + '40');
      grad.addColorStop(1, 'transparent');
      
      ctx.fillStyle = grad;
      ctx.fill();

      // EDGE GLOW
      ctx.shadowBlur = 30;
      ctx.shadowColor = activeColor;
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.shadowBlur = 0;

      animationFrame = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(animationFrame);
  }, [metrics.zone]); 

  // UI Helper for Zone Display
  const zoneDisplay = {
      'STRESS': { label: 'SYMPATHETIC STORM', color: COLOR_STRESS },
      'LOAD': { label: 'FUNCTIONAL LOAD', color: COLOR_LOAD },
      'READY': { label: 'READY STATE', color: COLOR_FLOW },
      'ATHLETE': { label: 'PARASYMPATHETIC DEPTH', color: COLOR_ATHLETE }
  }[metrics.zone] || { label: 'READY STATE', color: COLOR_FLOW };

  const isIdle = metrics.si === 0;

  // OVERLAY LOGIC
  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'SI') return {
          title: "Stress Index (SI)",
          value: metrics.si.toFixed(0),
          desc: "A measure of cardiac rigidity derived from histogram geometry.",
          insight: metrics.si > 150 ? "High rigidity. Sympathetic nervous system is overdriving the pacemaker." : "Low rigidity. System is flexible and adaptive.",
          color: zoneDisplay.color
      };
      if (activeOverlay === 'AMO') return {
          title: "Amplitude of Mode (AMo)",
          value: `${metrics.amo.toFixed(0)}%`,
          desc: "The height of the histogram peak. Represents the stabilizing influence of the sympathetic nervous system.",
          insight: "High AMo means the heart is beating at a very consistent rate (Stress).",
          color: '#fbbf24'
      };
      if (activeOverlay === 'MXDM') return {
          title: "Variation Range (MxDM)",
          value: `${metrics.mxdm.toFixed(3)} s`,
          desc: "The width of the histogram base. Represents the range of Vagal modulation.",
          insight: "Wide base = High Vagal Tone. Narrow base = Stress.",
          color: '#2dd4bf'
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="The Baevsky Prism" 
      subtitle="Stress Index (Geometric)"
      icon={<Triangle className="text-cyan-400" size={18} style={{ color: zoneDisplay.color }} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        <div 
            className="px-3 py-1 rounded-full text-[8px] font-bold uppercase tracking-widest border transition-colors duration-500"
            style={{ 
            color: zoneDisplay.color, 
            borderColor: `${zoneDisplay.color}40`, 
            backgroundColor: `${zoneDisplay.color}10` 
            }}
        >
            {isIdle ? 'BUFFERING' : zoneDisplay.label}
        </div>
      }
    >
      <div className="relative pt-2">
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

          <div className={`w-full h-48 rounded-xl relative overflow-hidden group flex items-center justify-center`}>
              {/* CANVAS LAYER */}
              <canvas 
                ref={canvasRef}
                className="absolute inset-0 w-full h-full"
              />
              
              {/* HUD LAYER */}
              <div className="absolute top-4 left-4 z-10 pointer-events-none">
                 <div className="flex items-baseline gap-2 pointer-events-auto cursor-pointer" onClick={() => setActiveOverlay('SI')}>
                    <span className={`text-4xl font-bold tracking-tighter transition-colors duration-500`} style={{ color: zoneDisplay.color }}>
                       {metrics.si}
                    </span>
                    <span className={`text-[10px] font-mono ${mode.muted}`}>SI</span>
                    <Info size={10} className="text-slate-500 opacity-50" />
                 </div>
                 <div className="flex gap-4 mt-1 text-[8px] font-mono text-slate-500 pointer-events-auto">
                     <span className="cursor-pointer hover:text-white transition-colors" onClick={() => setActiveOverlay('AMO')}>AMo: {metrics.amo}%</span>
                     <span className="cursor-pointer hover:text-white transition-colors" onClick={() => setActiveOverlay('MXDM')}>MxDM: {Number.isFinite(metrics.mxdm) ? metrics.mxdm.toFixed(3) : 0}s</span>
                 </div>
              </div>
              
              {isIdle && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center opacity-50 pointer-events-none">
                      <Loader2 className="animate-spin text-slate-500 mb-2" />
                      <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest">Building Histogram</span>
                  </div>
              )}
              
              {/* AXIS LABELS */}
              <div className="absolute bottom-2 w-full flex justify-between px-4 text-[9px] text-slate-600 font-mono pointer-events-none font-bold">
                 <span>400ms</span>
                 <span>1500ms</span>
              </div>

              {/* Grid Lines */}
              <div className="absolute inset-0 pointer-events-none opacity-20">
                  <div className="w-full h-1/2 border-b border-slate-500 border-dashed absolute top-0"></div>
                  <div className="h-full w-1/2 border-r border-slate-500 border-dashed absolute left-0"></div>
              </div>
          </div>
          
          <div className="grid grid-cols-2 gap-4 mt-4">
              <div className={`p-3 rounded-xl border border-white/5 bg-white/5`}>
                 <div className="flex items-center gap-2 mb-1">
                    <Activity size={12} className={mode.muted} />
                    <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Target State</span>
                 </div>
                 <p className={`text-[10px] ${mode.subtext}`}>Broad, flat distribution (Pancake) indicates readiness.</p>
              </div>
              <div className={`p-3 rounded-xl border border-white/5 bg-white/5`}>
                 <div className="flex items-center gap-2 mb-1">
                    <Triangle size={12} className={mode.muted} />
                    <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Warning Sign</span>
                 </div>
                 <p className={`text-[10px] ${mode.subtext}`}>Narrow, sharp peak (Needle) indicates stress load.</p>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
