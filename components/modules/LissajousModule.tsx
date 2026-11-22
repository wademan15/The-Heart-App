
import React, { useRef, useEffect, useState } from 'react';
import { Infinity, Wind, Heart, Zap } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  accBuffer: React.MutableRefObject<{ t: number, x: number, y: number, z: number }[]>;
  rr: number; 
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

export const LissajousModule: React.FC<Props> = ({
  accBuffer, rr, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // PHYSICS STATE
  const physics = useRef({
    smoothRR: rr, // Interpolated continuous value
    smoothBreath: 0, // Smoothed accelerometer
    history: [] as {x: number, y: number}[], // Normalized 0-1 trajectory
    lockScore: 0, // 0 to 100
    
    // Rolling History Buffers for Auto-Scaling (10s window @ 60fps ~ 600 frames)
    breathHistory: [] as number[],
    rrHistory: [] as number[]
  });
  
  // React State for UI
  const [displayLock, setDisplayLock] = useState(0);
  const [isLocked, setIsLocked] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId: number;
    let lastUpdateTime = 0;

    const render = (time: number) => {
        // 1. Resize & Setup
        const parent = canvas.parentElement;
        if (parent) {
            const dpr = window.devicePixelRatio || 1;
            // Only resize if dimensions change to prevent context reset flickering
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
        const cx = w / 2;
        const cy = h / 2;
        // Radius tuned to fit within container with 2.2x scale factor
        const radius = Math.min(w, h) * 0.35;

        // 2. Signal Interpolation (The Smoother)
        // Breath (X): Get raw X from buffer (Tilt/Expansion)
        let rawBreath = 0;
        if (accBuffer && accBuffer.current && accBuffer.current.length > 0) {
            // We use the latest sample directly
            rawBreath = accBuffer.current[accBuffer.current.length-1].x; 
        }
        
        // Apply Heavy Smoothing to Breath to remove jitter
        physics.current.smoothBreath += (rawBreath - physics.current.smoothBreath) * 0.1;

        // Heart (Y): Lerp towards the latest discrete RR target
        // This turns the "step" into a "slope"
        const targetRR = rr > 200 ? rr : 800; // Safety clamp
        physics.current.smoothRR += (targetRR - physics.current.smoothRR) * 0.05;

        // 3. Adaptive Normalization (The Frame)
        const { breathHistory, rrHistory } = physics.current;
        breathHistory.push(physics.current.smoothBreath);
        rrHistory.push(physics.current.smoothRR);
        
        // Maintain 10s window (approx 600 frames)
        if(breathHistory.length > 600) breathHistory.shift();
        if(rrHistory.length > 600) rrHistory.shift();
        
        // Calculate Auto-Scale Bounds
        // CRITICAL FIX: Iterate ALL samples to ensure current value is captured
        // Previous optimization (i+=10) caused clipping if peak occurred between samples
        let minB = 99999, maxB = -99999;
        let minR = 99999, maxR = -99999;
        
        for(let i=0; i<breathHistory.length; i++) {
            const v = breathHistory[i];
            if(v < minB) minB = v;
            if(v > maxB) maxB = v;
        }
        for(let i=0; i<rrHistory.length; i++) {
            const v = rrHistory[i];
            if(v < minR) minR = v;
            if(v > maxR) maxR = v;
        }
        
        // Safety Padding prevents divide-by-zero on flatline
        if (maxB - minB < 10) { maxB += 50; minB -= 50; }
        if (maxR - minR < 50) { maxR += 100; minR -= 100; }

        // Map to 0..1
        const normX = (physics.current.smoothBreath - minB) / (maxB - minB);
        // Invert Y logic depending on preference, here standard mapping
        const normY = (physics.current.smoothRR - minR) / (maxR - minR);

        // 4. Update Trail
        physics.current.history.push({ x: normX, y: normY });
        // Keep 150 frames (approx 2.5s tail)
        if (physics.current.history.length > 150) physics.current.history.shift();

        // 5. Lock Logic (Circularity check)
        const dx = normX - 0.5;
        const dy = normY - 0.5;
        const dist = Math.sqrt(dx*dx + dy*dy);
        const deviation = Math.abs(dist - 0.35); // Ideal normalized radius ~0.35
        
        if (deviation < 0.1) physics.current.lockScore = Math.min(100, physics.current.lockScore + 0.5);
        else physics.current.lockScore = Math.max(0, physics.current.lockScore - 0.5);

        // UI Update Throttle
        if (time - lastUpdateTime > 200) {
            setDisplayLock(Math.round(physics.current.lockScore));
            setIsLocked(physics.current.lockScore > 60);
            lastUpdateTime = time;
        }

        // --- RENDER ---
        ctx.clearRect(0, 0, w, h);
        
        // A. Ghost Target (The Ideal Path)
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 6]);
        ctx.stroke();
        ctx.setLineDash([]);

        // B. Axis Crosshairs
        ctx.beginPath();
        ctx.moveTo(cx, cy - 10); ctx.lineTo(cx, cy + 10);
        ctx.moveTo(cx - 10, cy); ctx.lineTo(cx + 10, cy);
        ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
        ctx.stroke();

        // C. The Neon Lasso
        const trail = physics.current.history;
        if (trail.length > 2) {
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            
            // Draw segment by segment for gradient opacity
            for (let i = 1; i < trail.length; i++) {
                const p1 = trail[i-1];
                const p2 = trail[i];
                
                // Map normalized coords to screen space
                // SCALING FACTOR: 2.2 (Reduced from 2.5 to provide safety padding)
                // This ensures even max values (1.0) stay within bounds
                const x1 = cx + (p1.x - 0.5) * 2.2 * radius;
                const y1 = cy - (p1.y - 0.5) * 2.2 * radius; 
                const x2 = cx + (p2.x - 0.5) * 2.2 * radius;
                const y2 = cy - (p2.y - 0.5) * 2.2 * radius;

                const progress = i / trail.length;
                const alpha = Math.pow(progress, 3); 
                
                ctx.beginPath();
                ctx.moveTo(safe(x1), safe(y1));
                ctx.lineTo(safe(x2), safe(y2));
                
                ctx.lineWidth = 2 + (progress * 3);
                
                if (isLocked) {
                    ctx.strokeStyle = `rgba(250, 204, 21, ${alpha})`; // Gold
                    ctx.shadowColor = '#facc15';
                } else {
                    ctx.strokeStyle = `rgba(34, 211, 238, ${alpha})`; // Cyan
                    ctx.shadowColor = '#22d3ee';
                }
                
                ctx.shadowBlur = progress * 15;
                ctx.stroke();
                ctx.shadowBlur = 0;
            }
            
            // Draw Head Spark
            const last = trail[trail.length-1];
            const hx = cx + (last.x - 0.5) * 2.2 * radius;
            const hy = cy - (last.y - 0.5) * 2.2 * radius;
            
            ctx.beginPath();
            ctx.arc(safe(hx), safe(hy), 4, 0, Math.PI * 2);
            ctx.fillStyle = '#fff';
            ctx.shadowColor = '#fff';
            ctx.shadowBlur = 20;
            ctx.fill();
            ctx.shadowBlur = 0;
        }

        frameId = requestAnimationFrame(() => render(Date.now()));
    };

    frameId = requestAnimationFrame(() => render(Date.now()));
    return () => cancelAnimationFrame(frameId);
  }, [rr, isDarkMode, isLocked]); 

  return (
    <ModuleWrapper
      id={id} index={index} title="Phase-Lock Lissajous" 
      subtitle="Cardio-Pulmonary Coupling"
      icon={<Infinity className={isLocked ? "text-yellow-400" : "text-cyan-400"} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
          <div className="flex items-center gap-2">
              <span className={`text-[9px] font-bold uppercase tracking-widest ${isLocked ? 'text-yellow-400' : 'text-slate-500'}`}>
                  {isLocked ? 'PHASE LOCKED' : 'ALIGNING'}
              </span>
              <div className={`w-1.5 h-1.5 rounded-full ${isLocked ? 'bg-yellow-400 animate-pulse' : 'bg-slate-600'}`} />
          </div>
      }
    >
      <div className={`aspect-square w-full ${isDarkMode ? 'bg-[#0b0e14]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden shadow-inner flex items-center justify-center`}>
          <canvas ref={canvasRef} className="w-full h-full block" />
          
          {/* AXIS ICONS */}
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 opacity-50 pointer-events-none">
              <span className="text-[8px] font-bold text-cyan-500 uppercase tracking-widest">Breath (X)</span>
              <Wind size={12} className="text-cyan-500" />
          </div>
          
          <div className="absolute left-2 top-1/2 -translate-y-1/2 flex flex-col items-center gap-1 opacity-50 pointer-events-none">
              <Heart size={12} className={isLocked ? "text-yellow-500" : "text-slate-400"} />
              <span className={`text-[8px] font-bold uppercase tracking-widest [writing-mode:vertical-rl] rotate-180 ${isLocked ? "text-yellow-500" : "text-slate-400"}`}>Heart (Y)</span>
          </div>

          {/* LOCK INDICATOR */}
          {isLocked && (
              <div className="absolute top-4 right-4 flex items-center gap-1.5 px-3 py-1 bg-yellow-500/10 border border-yellow-500/30 rounded-full animate-in fade-in zoom-in duration-300 pointer-events-none">
                  <Zap size={10} className="text-yellow-400 fill-yellow-400" />
                  <span className="text-[8px] font-bold text-yellow-400 uppercase tracking-widest">Resonant</span>
              </div>
          )}
          
          {/* COHERENCE SCORE HUD */}
          <div className="absolute top-4 left-4 flex flex-col items-start pointer-events-none">
                <span className={`text-2xl font-mono font-bold tracking-tighter ${isLocked ? 'text-yellow-400' : 'text-slate-400'}`}>
                    {displayLock}%
                </span>
                <span className="text-[7px] uppercase tracking-widest text-slate-500 font-bold">Coherence</span>
            </div>
      </div>
    </ModuleWrapper>
  );
};
