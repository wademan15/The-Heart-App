
import React, { useRef, useEffect, useState } from 'react';
import { Compass, Heart, Activity, Navigation, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { usePolyvagalLogic } from '../../hooks/usePolyvagalLogic';

interface Props {
  bpm: number;
  rmssd: number;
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

export const AutonomicCompassModule: React.FC<Props> = ({
  bpm, rmssd, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  // Use hook to get raw target coordinates and state classification
  const { x: rawTargetX, y: rawTargetY, state } = usePolyvagalLogic(bpm, rmssd);
  const [activeOverlay, setActiveOverlay] = useState<'STATE' | 'BPM' | 'HRV' | null>(null);
  
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // PHYSICS STATE (The Smoother)
  const physics = useRef({
    currentX: 50, // Start center
    currentY: 50,
    trail: [] as {x: number, y: number, opacity: number}[]
  });

  const isStandby = bpm === 0 || rmssd === 0;

  // Colors based on State
  const stateConfig = {
    VENTRAL: { color: '#10b981', label: 'VENTRAL VAGAL', desc: 'Safety & Flow' }, // Emerald
    SYMPATHETIC: { color: '#f43f5e', label: 'SYMPATHETIC', desc: 'Fight / Flight' }, // Rose
    DORSAL: { color: '#64748b', label: 'DORSAL VAGAL', desc: 'Freeze / Shutdown' }, // Slate
    MIXED: { color: '#facc15', label: 'MIXED STATE', desc: 'Transitioning' }, // Gold
    CALIBRATING: { color: '#94a3b8', label: 'CALIBRATING', desc: 'Acquiring Signal' }
  };

  const currentConfig = stateConfig[isStandby ? 'CALIBRATING' : state];

  // Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId: number;

    const render = () => {
        // 1. Setup Canvas
        const parent = canvas.parentElement;
        if (parent) {
            const dpr = window.devicePixelRatio || 1;
            // Force square aspect ratio logic if needed, or rely on CSS
            const size = Math.min(parent.clientWidth, parent.clientHeight);
            if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
                canvas.width = size * dpr;
                canvas.height = size * dpr;
                ctx.scale(dpr, dpr);
                canvas.style.width = `${size}px`;
                canvas.style.height = `${size}px`;
            }
        }

        const size = safe(canvas.width / (window.devicePixelRatio || 1));
        const w = size;
        const h = size;
        
        ctx.clearRect(0, 0, w, h);

        // --- 2. PHYSICS INTERPOLATION ---
        
        // If Standby, target is center
        const tX = isStandby ? 50 : rawTargetX;
        const tY = isStandby ? 50 : rawTargetY;

        const targetScreenX = (tX / 100) * w;
        const targetScreenY = h - ((tY / 100) * h);

        // Lerp towards target (The "Liquid" feel)
        // 0.05 factor = smooth drag.
        physics.current.currentX += (targetScreenX - physics.current.currentX) * 0.05;
        physics.current.currentY += (targetScreenY - physics.current.currentY) * 0.05;

        const curX = physics.current.currentX;
        const curY = physics.current.currentY;

        // Update Trail (High Frequency Sampling)
        physics.current.trail.push({ x: curX, y: curY, opacity: 1.0 });
        
        // Decay Trail
        // Limit length to ~150 frames (2.5 seconds)
        if (physics.current.trail.length > 150) physics.current.trail.shift();
        
        // --- 3. DRAW ZONES (The Map) ---
        // We draw these *before* the trail so the trail is on top
        
        // SYMPATHETIC (Top Left: High BPM, Low HRV)
        const gradSym = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.9);
        gradSym.addColorStop(0, 'rgba(244, 63, 94, 0.15)');
        gradSym.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gradSym;
        ctx.fillRect(0, 0, w, h);

        // DORSAL (Bottom Left: Low BPM, Low HRV)
        const gradDor = ctx.createRadialGradient(0, h, 0, 0, h, w * 0.7);
        gradDor.addColorStop(0, 'rgba(100, 116, 139, 0.15)');
        gradDor.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gradDor;
        ctx.fillRect(0, 0, w, h);

        // VENTRAL (Bottom Right: Low BPM, High HRV)
        const gradVen = ctx.createRadialGradient(w, h, 0, w, h, w * 1.0);
        gradVen.addColorStop(0, 'rgba(16, 185, 129, 0.15)');
        gradVen.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gradVen;
        ctx.fillRect(0, 0, w, h);

        // Grid Lines (Subtle)
        ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        // Crosshairs
        ctx.moveTo(w/2, 0); ctx.lineTo(w/2, h);
        ctx.moveTo(0, h/2); ctx.lineTo(w, h/2);
        // Diagonals (The Polyvagal Triangle Boundaries)
        ctx.moveTo(0, h); ctx.lineTo(w, 0);
        ctx.stroke();

        // Labels
        ctx.font = '9px monospace';
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(244, 63, 94, 0.5)'; ctx.fillText('FIGHT', 10, 20); 
        ctx.fillStyle = 'rgba(148, 163, 184, 0.5)'; ctx.fillText('FREEZE', 10, h-10);
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(16, 185, 129, 0.5)'; ctx.fillText('FLOW', w-10, h-10);

        // --- 4. DRAW TRAIL (The Neon Lasso) ---
        if (physics.current.trail.length > 2) {
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            
            const trail = physics.current.trail;
            
            // Draw segment by segment for gradient opacity
            for (let i = 1; i < trail.length; i++) {
                const p1 = trail[i-1];
                const p2 = trail[i];
                
                const progress = i / trail.length;
                const alpha = Math.pow(progress, 3); // Cubic fade for smoother tail
                
                ctx.beginPath();
                ctx.moveTo(safe(p1.x), safe(p1.y));
                ctx.lineTo(safe(p2.x), safe(p2.y));
                
                // Dynamic color based on current state color
                ctx.strokeStyle = currentConfig.color;
                ctx.globalAlpha = alpha;
                ctx.lineWidth = 2 + (progress * 2); // Tapering width
                
                // Add glow to the leading edge
                if (i > trail.length - 10) {
                    ctx.shadowBlur = 10;
                    ctx.shadowColor = currentConfig.color;
                } else {
                    ctx.shadowBlur = 0;
                }
                
                ctx.stroke();
            }
            ctx.globalAlpha = 1.0;
            ctx.shadowBlur = 0;
        }

        // --- 5. DRAW CURSOR HEAD ---
        const time = Date.now() / 500;
        const pulse = 1 + Math.sin(time) * 0.15;

        // Ghost Target (Where the raw data is) - helps user see the lag/smoothing
        if (!isStandby) {
            ctx.beginPath();
            ctx.arc(safe(targetScreenX), safe(targetScreenY), 3, 0, Math.PI * 2);
            ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.1)';
            ctx.fill();
        }

        // Main Cursor
        ctx.beginPath();
        ctx.arc(safe(curX), safe(curY), 6 * pulse, 0, Math.PI * 2);
        ctx.fillStyle = currentConfig.color;
        ctx.shadowBlur = 20;
        ctx.shadowColor = currentConfig.color;
        ctx.fill();
        
        ctx.beginPath();
        ctx.arc(safe(curX), safe(curY), 2, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.shadowBlur = 0;
        ctx.fill();

        // Connector line from Ghost to Cursor (Spring visualization)
        if (!isStandby) {
            ctx.beginPath();
            ctx.moveTo(safe(targetScreenX), safe(targetScreenY));
            ctx.lineTo(safe(curX), safe(curY));
            ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
            ctx.setLineDash([2, 4]);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        frameId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(frameId);
  }, [bpm, rmssd, state, isDarkMode]); // Dependencies trigger updates but logic handles smoothing

  // OVERLAY CONTENT
  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'STATE') {
          return {
              title: currentConfig.label,
              value: "Current Zone",
              desc: currentConfig.desc,
              insight: isStandby ? "Acquiring physiological signal..." : state === 'VENTRAL' 
                  ? "Optimal state. High HRV and relaxed Heart Rate indicate social engagement and restoration." 
                  : state === 'SYMPATHETIC' 
                      ? "Mobilization state. High Heart Rate and Low HRV indicate fight or flight." 
                      : state === 'DORSAL' 
                          ? "Shutdown state. Low Heart Rate and Low HRV indicate freeze or collapse."
                          : "Transition zone. Navigating between states.",
              color: currentConfig.color
          };
      }
      if (activeOverlay === 'BPM') return {
          title: "Arousal (BPM)",
          value: Math.round(bpm).toString(),
          desc: "The Y-Axis coordinate. Represents activation energy.",
          insight: "Higher BPM moves you North (Sympathetic). Lower BPM moves you South (Ventral/Dorsal).",
          color: "#f43f5e"
      };
      if (activeOverlay === 'HRV') return {
          title: "Safety (HRV)",
          value: Math.round(rmssd).toString() + " ms",
          desc: "The X-Axis coordinate. Represents the safety signal.",
          insight: "Higher HRV moves you East (Ventral). Lower HRV moves you West (Defense).",
          color: "#10b981"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="Autonomic Compass" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
        <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: currentConfig.color }}>
            {currentConfig.label}
        </span>
      }
    >
      <div className="relative">
          {/* OVERLAY POPUP */}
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

          <div className="flex justify-between items-center mb-6">
            <div className="flex items-center gap-3">
              <Navigation size={18} style={{ color: currentConfig.color }} />
              <div className="flex flex-col">
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black`}>Autonomic Compass</span>
                <span className={`text-[8px] ${mode.muted} uppercase tracking-wider`}>Polyvagal State Map</span>
              </div>
            </div>
            <div 
              className="px-3 py-1 rounded-full text-[8px] font-bold uppercase tracking-widest border transition-colors duration-500"
              style={{ 
                color: currentConfig.color, 
                borderColor: `${currentConfig.color}40`, 
                backgroundColor: `${currentConfig.color}10` 
              }}
            >
              {isStandby ? 'CALIBRATING' : state}
            </div>
          </div>

          <div className="flex flex-col md:flex-row gap-6 h-full">
            
            {/* THE MAP (Aspect Square Container) */}
            <div className={`relative aspect-square h-64 w-full md:w-auto ${isDarkMode ? 'bg-[#0b0e14]' : 'bg-slate-50'} rounded-xl border ${mode.modalBorder} overflow-hidden flex items-center justify-center shadow-inner`}>
                 <canvas ref={canvasRef} className="w-full h-full block" />
                 
                 {/* Axis Labels */}
                 <div className="absolute top-2 left-2 text-[8px] text-slate-500 font-mono font-bold whitespace-nowrap pointer-events-none flex items-center gap-1 z-10 opacity-70">
                     <Heart size={8} /> <span>BPM</span>
                 </div>
                 <div className="absolute bottom-2 right-2 text-[8px] text-slate-500 font-mono font-bold whitespace-nowrap pointer-events-none flex items-center gap-1 z-10 opacity-70">
                     <Activity size={8} /> <span>HRV</span>
                 </div>
            </div>

            {/* THE LEGEND / STATS */}
            <div className="flex-1 flex flex-col justify-center gap-6">
                
                {/* Current State Card (Clickable) */}
                <div 
                    onClick={() => setActiveOverlay('STATE')}
                    className={`p-4 rounded-xl border-l-4 ${isDarkMode ? 'bg-white/5' : 'bg-slate-100'} transition-all duration-300 cursor-pointer hover:bg-white/10`} 
                    style={{ borderLeftColor: currentConfig.color }}
                >
                    <div className="flex justify-between items-center mb-1">
                        <div className="text-[9px] text-slate-500 uppercase tracking-widest font-bold">Current State</div>
                        <Info size={10} className="text-slate-500 opacity-50" />
                    </div>
                    <div className={`text-lg font-black ${mode.text} uppercase tracking-wide`}>{currentConfig.desc}</div>
                </div>

                {/* Coordinates */}
                <div className="space-y-4">
                    {/* Arousal (BPM) */}
                    <div className="cursor-pointer group" onClick={() => !isStandby && setActiveOverlay('BPM')}>
                        <div className="flex justify-between text-[9px] mb-1">
                            <div className="flex items-center gap-2">
                                <Heart size={10} className="text-rose-500" />
                                <span className="text-slate-500 font-bold uppercase tracking-wider group-hover:text-rose-400 transition-colors">Arousal (BPM)</span>
                            </div>
                            <span className="font-mono text-slate-300 font-bold">{Math.round(bpm)}</span>
                        </div>
                        {/* Visual Bar */}
                        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                            <div className="h-full bg-rose-500 transition-all duration-500" style={{ width: `${Math.min(100, (bpm/120)*100)}%` }} />
                        </div>
                    </div>

                    {/* Tone (HRV) */}
                    <div className="cursor-pointer group" onClick={() => !isStandby && setActiveOverlay('HRV')}>
                        <div className="flex justify-between text-[9px] mb-1">
                            <div className="flex items-center gap-2">
                                <Activity size={10} className="text-emerald-500" />
                                <span className="text-slate-500 font-bold uppercase tracking-wider group-hover:text-emerald-400 transition-colors">Tone (RMSSD)</span>
                            </div>
                            <span className="font-mono text-slate-300 font-bold">{Math.round(rmssd)}</span>
                        </div>
                        {/* Visual Bar */}
                        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                            <div className="h-full bg-emerald-500 transition-all duration-500" style={{ width: `${Math.min(100, (rmssd/100)*100)}%` }} />
                        </div>
                    </div>
                </div>

            </div>

          </div>
      </div>
    </ModuleWrapper>
  );
};
