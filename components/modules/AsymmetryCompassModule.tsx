
import React, { useRef, useEffect, useState } from 'react';
import { Compass, Info, Navigation, Wind } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  porta: number; // Count Asymmetry
  guzik: number; // Amplitude Asymmetry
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

export const AsymmetryCompassModule: React.FC<Props> = ({
  porta, guzik, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'PORTA' | 'GUZIK' | null>(null);

  // Physics State for Needle (2nd Order System)
  const physics = useRef({
      angle: 0,
      velocity: 0,
      ghostAngle: 0, // Slow moving average
      wobblePhase: 0
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId: number;
    
    const render = () => {
        // --- 1. SETUP ---
        const parent = canvas.parentElement;
        if (parent) {
            const dpr = window.devicePixelRatio || 1;
            canvas.width = parent.clientWidth * dpr;
            canvas.height = parent.clientHeight * dpr;
            ctx.scale(dpr, dpr);
        }
        const w = safe(canvas.width / (window.devicePixelRatio || 1));
        const h = safe(canvas.height / (window.devicePixelRatio || 1));
        const cx = w / 2;
        const cy = h / 2;
        const radius = Math.min(w, h) * 0.4;

        ctx.clearRect(0, 0, w, h);

        // --- 2. PHYSICS ENGINE ---
        // Target: Map Porta Index (0-100) to Angle (-90 to +90 degrees relative to North)
        // 50% = 0 deg (North)
        // 100% = +60 deg (Right/East-ish) - Vagal
        // 0% = -60 deg (Left/West-ish) - Sympathetic
        const safePorta = safeNum(porta, 50);
        
        // Clamp mapping to prevent spinning
        const targetAngle = ((safePorta - 50) / 50) * (Math.PI / 3); // +/- 60 degrees range
        
        // Spring Physics parameters (Heavy oil damping)
        const tension = 0.03;  // Lower = Lazier spring
        const damping = 0.92;  // Higher = More glide, Lower = Thick fluid
        
        // Add subtle "life" wobble
        physics.current.wobblePhase += 0.02;
        const noise = Math.sin(physics.current.wobblePhase) * 0.02;

        const force = (targetAngle - physics.current.angle) * tension;
        physics.current.velocity += force;
        physics.current.velocity *= damping;
        physics.current.angle += physics.current.velocity + (noise * 0.05);

        // Ghost Needle (Simple Exponential Smoothing)
        physics.current.ghostAngle += (physics.current.angle - physics.current.ghostAngle) * 0.02;

        // --- 3. RENDER DIAL ---
        
        // Outer Rim
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.lineWidth = 4;
        ctx.strokeStyle = isDarkMode ? '#1e293b' : '#e2e8f0';
        ctx.stroke();

        // Ticks
        ctx.lineWidth = 2;
        for (let i = -60; i <= 60; i += 10) {
            const rad = (i * Math.PI) / 180 - (Math.PI / 2); // Start from top
            const isMajor = i % 30 === 0;
            const len = isMajor ? 8 : 4;
            const rIn = radius - 15;
            const rOut = rIn + len;
            
            const x1 = cx + Math.cos(rad) * rIn;
            const y1 = cy + Math.sin(rad) * rIn;
            const x2 = cx + Math.cos(rad) * rOut;
            const y2 = cy + Math.sin(rad) * rOut;

            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            // Color coding zones
            if (i < -10) ctx.strokeStyle = '#ef4444'; // Red
            else if (i > 10) ctx.strokeStyle = '#2dd4bf'; // Teal
            else ctx.strokeStyle = isDarkMode ? '#64748b' : '#94a3b8'; // Neutral
            ctx.stroke();
        }

        // Labels
        ctx.font = '9px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        
        // Vagal Label
        const vRad = (60 * Math.PI / 180) - (Math.PI / 2);
        ctx.fillStyle = '#2dd4bf';
        ctx.fillText("VAGAL", cx + Math.cos(vRad) * (radius + 15), cy + Math.sin(vRad) * (radius + 15));
        
        // Symp Label
        const sRad = (-60 * Math.PI / 180) - (Math.PI / 2);
        ctx.fillStyle = '#ef4444';
        ctx.fillText("SYMP", cx + Math.cos(sRad) * (radius + 15), cy + Math.sin(sRad) * (radius + 15));

        // --- 4. RENDER GHOST NEEDLE (Trend) ---
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(physics.current.ghostAngle);
        
        ctx.beginPath();
        ctx.moveTo(0, -radius * 0.7);
        ctx.lineTo(0, radius * 0.2);
        ctx.lineWidth = 4;
        ctx.strokeStyle = isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)';
        ctx.lineCap = 'round';
        ctx.stroke();
        
        ctx.restore();

        // --- 5. RENDER MAIN NEEDLE ---
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(physics.current.angle);

        // Needle Shadow
        ctx.shadowBlur = 5;
        ctx.shadowColor = 'rgba(0,0,0,0.5)';

        // North (Pointer)
        ctx.beginPath();
        ctx.moveTo(0, -radius * 0.85);
        ctx.lineTo(4, 0);
        ctx.lineTo(-4, 0);
        ctx.closePath();
        
        // Dynamic Color based on position
        const angleDeg = (physics.current.angle * 180) / Math.PI;
        const needleColor = angleDeg > 5 ? '#2dd4bf' : angleDeg < -5 ? '#ef4444' : '#94a3b8';
        ctx.fillStyle = needleColor;
        ctx.fill();

        // South (Counterweight)
        ctx.beginPath();
        ctx.moveTo(0, radius * 0.25);
        ctx.lineTo(2, 0);
        ctx.lineTo(-2, 0);
        ctx.closePath();
        ctx.fillStyle = isDarkMode ? '#475569' : '#cbd5e1';
        ctx.fill();

        // Center Cap
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(0, 0, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fillStyle = isDarkMode ? '#000' : '#fff';
        ctx.fill();

        ctx.restore();

        // --- 6. GLASS REFLECTION (The Polish) ---
        const grad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
        grad.addColorStop(0, 'rgba(255,255,255,0.05)');
        grad.addColorStop(0.5, 'rgba(255,255,255,0)');
        grad.addColorStop(1, 'rgba(255,255,255,0.02)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();

        frameId = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(frameId);
  }, [porta, guzik, isDarkMode]);

  const safePorta = safeNum(porta);
  const safeGuzik = safeNum(guzik);
  const state = safePorta > 50 ? 'RESTORATIVE' : 'ACTIVATING';
  const color = safePorta > 50 ? 'text-teal-400' : 'text-red-400';
  
  // Lock logic
  const isLocked = Math.abs(safePorta - 50) < 5;
  const isVagalLock = safePorta > 60;

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'PORTA') return {
          title: "Porta's Index",
          value: `${safePorta.toFixed(1)}%`,
          desc: "Percentage of heartbeats that are decelerations (longer than previous). Higher = Vagal Dominance.",
          insight: safePorta > 50 ? "Restorative Bias. System is prioritizing recovery." : "Activation Bias. System is prioritizing output.",
          color: color.replace('text-', '#').replace('teal-400', '2dd4bf').replace('red-400', 'ef4444')
      };
      if (activeOverlay === 'GUZIK') return {
          title: "Guzik's Index",
          value: `${safeGuzik.toFixed(1)}%`,
          desc: "Percentage of total spectral power contributed by decelerations. A robust measure of vagal tone.",
          insight: "Consistent high Guzik scores correlate with long-term resilience.",
          color: "#2dd4bf"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Asymmetry Compass" 
      subtitle="Time Irreversibility"
      icon={<Navigation className={safePorta > 50 ? "text-teal-400" : "text-red-400"} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
          <div className="flex items-center gap-2">
              <Compass size={10} className={isVagalLock ? "text-teal-400 animate-pulse" : "text-slate-500"} />
              <span className={`text-[9px] font-bold uppercase tracking-widest whitespace-nowrap ${color}`}>{state}</span>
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

          <div className={`h-40 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden mb-4 shadow-inner`}>
              <canvas ref={canvasRef} className="w-full h-full block" />
              <div className="absolute top-2 left-2 flex items-center gap-1 opacity-60">
                  <Wind size={8} className={isDarkMode ? "text-slate-300" : "text-slate-600"} />
                  <span className="text-[8px] font-mono font-bold uppercase tracking-wider text-slate-500">
                      {isLocked ? "BALANCED" : safePorta > 50 ? "RESTING" : "ACTIVE"}
                  </span>
              </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('PORTA')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all group`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted} group-hover:text-white transition-colors`}>Porta's Index</span>
                      <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                  <span className={`text-xl font-mono font-bold ${color}`}>{safePorta.toFixed(1)}%</span>
              </div>
              <div onClick={() => setActiveOverlay('GUZIK')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all group`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted} group-hover:text-white transition-colors`}>Guzik's Index</span>
                      <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-teal-400`}>{safeGuzik.toFixed(1)}%</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
