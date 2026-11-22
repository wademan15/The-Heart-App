
import React, { useRef, useEffect, useState } from 'react';
import { Activity, Eye, Container, TrendingUp, LayoutGrid, ShieldCheck, Fuel, Play, Square, Award, Battery, Loader2, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  rrHistory: number[];   // For the Trace
  resonantFreq: number;  // For Ghost Trace
  rmssd: number;         // Reservoir
  brake: { dc: number }; // Torque
  vagalEfficiency: number; // Mileage
  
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

interface SessionStats {
    duration: number;
    maxStreak: number;
    avgTone: number;
    peakTone: number;
}

type VisualMode = 'TRACE' | 'IRIS' | 'TANK' | 'ALL';

// --- SAFETY UTILS ---
const safe = (n: number) => Number.isFinite(n) ? n : 0;
const safeNum = (n: number, fallback = 0) => Number.isFinite(n) && !isNaN(n) ? n : fallback;

// --- VISUALIZERS ---
const NeonTrace: React.FC<{ data: number[], isDarkMode: boolean, targetBpm: number }> = ({ data, isDarkMode, targetBpm }) => {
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
                const rect = parent.getBoundingClientRect();
                if (canvas.width !== rect.width * dpr || canvas.height !== rect.height * dpr) {
                    canvas.width = rect.width * dpr;
                    canvas.height = rect.height * dpr;
                    ctx.scale(dpr, dpr);
                }
            }
            const width = safe(canvas.width / (window.devicePixelRatio || 1));
            const height = safe(canvas.height / (window.devicePixelRatio || 1));

            ctx.clearRect(0, 0, width, height);

            // --- DATA WINDOWING ---
            const WINDOW_MS = 60000; 
            let accumulatedTime = 0;
            let startIndex = 0;
            
            for(let i=data.length-1; i>=0; i--) {
                accumulatedTime += data[i];
                if (accumulatedTime > WINDOW_MS) {
                    startIndex = i;
                    break;
                }
            }
            const windowData = data.slice(startIndex);

            if (windowData.length < 2) {
                // IDLE STATE
                ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
                ctx.setLineDash([5, 5]);
                ctx.beginPath();
                ctx.moveTo(0, height/2);
                ctx.lineTo(width, height/2);
                ctx.stroke();
                ctx.setLineDash([]);
                return;
            }

            const cleanRR = windowData.filter(r => r > 300 && r < 2000);
            const minRR = cleanRR.length > 0 ? Math.min(...cleanRR) - 50 : 600;
            const maxRR = cleanRR.length > 0 ? Math.max(...cleanRR) + 50 : 1200;
            const range = maxRR - minRR || 1;
            const padding = height * 0.2;

            const getY = (ms: number) => height - padding - ((ms - minRR) / range) * (height - 2 * padding);
            const stepX = width / (Math.max(windowData.length, 20) - 1);

            // --- GHOST TRACE ---
            const safeTarget = safeNum(targetBpm, 6);
            let visibleDurationMs = accumulatedTime;
            if (windowData.length < 20) {
                 visibleDurationMs += (20 - windowData.length) * (60000 / safeTarget);
            }
            const ghostCycles = (visibleDurationMs / 1000 / 60) * safeTarget;

            ctx.beginPath();
            for (let x = 0; x <= width; x += 5) {
                const normalizedX = (x / width) * (Math.PI * 2 * ghostCycles);
                const ghostY = (height / 2) + Math.sin(normalizedX) * (height * 0.35); 
                if (x === 0) ctx.moveTo(safe(x), safe(ghostY));
                else ctx.lineTo(safe(x), safe(ghostY));
            }
            ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 5]);
            ctx.stroke();
            ctx.setLineDash([]); 

            // 1. NEON CURTAIN
            const gradient = ctx.createLinearGradient(0, 0, 0, height);
            gradient.addColorStop(0, 'rgba(45, 212, 191, 0.2)'); 
            gradient.addColorStop(1, 'rgba(45, 212, 191, 0)');

            ctx.beginPath();
            ctx.moveTo(0, height);
            windowData.forEach((rr, i) => ctx.lineTo(safe(i * stepX), safe(getY(rr))));
            ctx.lineTo(safe((windowData.length - 1) * stepX), height);
            ctx.closePath();
            ctx.fillStyle = gradient;
            ctx.fill();

            // 2. THE LIVING FILAMENT
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            for (let i = 0; i < windowData.length - 1; i++) {
                const x1 = i * stepX;
                const y1 = getY(windowData[i]);
                const x2 = (i + 1) * stepX;
                const y2 = getY(windowData[i+1]);
                
                const delta = windowData[i+1] - windowData[i];
                const isBraking = delta > 5;
                const isGas = delta < -5;

                ctx.beginPath();
                ctx.moveTo(safe(x1), safe(y1));
                ctx.lineTo(safe(x2), safe(y2));

                if (isBraking) {
                    ctx.strokeStyle = '#2dd4bf'; 
                    ctx.lineWidth = 4;
                    ctx.shadowBlur = 15;
                    ctx.shadowColor = 'rgba(45, 212, 191, 0.8)';
                } else if (isGas) {
                    ctx.strokeStyle = '#f43f5e'; 
                    ctx.lineWidth = 2;
                    ctx.shadowBlur = 5;
                    ctx.shadowColor = 'rgba(244, 63, 94, 0.5)';
                } else {
                    ctx.strokeStyle = isDarkMode ? '#64748b' : '#94a3b8';
                    ctx.lineWidth = 2;
                    ctx.shadowBlur = 0;
                }
                ctx.stroke();
                ctx.shadowBlur = 0;
            }
        };
        render();
        window.addEventListener('resize', render);
        return () => window.removeEventListener('resize', render);
    }, [data, isDarkMode, targetBpm]);

    return <canvas ref={canvasRef} className="block w-full h-full" />;
};

const VagalAperture: React.FC<{ data: number[], isDarkMode: boolean }> = ({ data, isDarkMode }) => {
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
                const rect = parent.getBoundingClientRect();
                if (canvas.width !== rect.width * dpr || canvas.height !== rect.height * dpr) {
                    canvas.width = rect.width * dpr;
                    canvas.height = rect.height * dpr;
                    ctx.scale(dpr, dpr);
                }
            }
            const width = safe(canvas.width / (window.devicePixelRatio || 1));
            const height = safe(canvas.height / (window.devicePixelRatio || 1));
            const cx = width / 2;
            const cy = height / 2;

            ctx.clearRect(0, 0, width, height);
            
            let apertureSize = 0.5;
            let currentRadius = 0;
            let maxRadius = Math.min(width, height) * 0.45;
            let isBraking = false;

            if (data.length > 2) {
                const lastRR = data[data.length - 1];
                const prevRR = data[data.length - 2];
                const delta = lastRR - prevRR;
                const minRR = 600; const maxRR = 1200;
                const norm = Math.max(0, Math.min(1, (lastRR - minRR) / (maxRR - minRR)));
                apertureSize = 1.0 - (norm * 0.8);
                isBraking = delta > 0;
            } else {
                // Standby pulse
                const t = Date.now() / 1000;
                apertureSize = 0.5 + Math.sin(t) * 0.1;
            }
            
            currentRadius = maxRadius * apertureSize;
            const color = isBraking ? '#2dd4bf' : data.length < 2 ? '#64748b' : '#f43f5e';
            const glowColor = isBraking ? 'rgba(45, 212, 191, 0.6)' : data.length < 2 ? 'rgba(100, 116, 139, 0.2)' : 'rgba(244, 63, 94, 0.6)';

            // Ring
            ctx.beginPath();
            ctx.arc(safe(cx), safe(cy), safe(maxRadius + 2), 0, Math.PI * 2);
            ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
            ctx.lineWidth = 2;
            ctx.setLineDash([2, 4]);
            ctx.stroke();
            ctx.setLineDash([]);

            // Blades
            const blades = 12;
            ctx.fillStyle = isDarkMode ? '#1e293b' : '#94a3b8';
            for(let i=0; i<blades; i++) {
                const angle = (i / blades) * Math.PI * 2;
                const innerX = cx + Math.cos(angle + (1-apertureSize)) * currentRadius;
                const innerY = cy + Math.sin(angle + (1-apertureSize)) * currentRadius;
                const outerX = cx + Math.cos(angle) * maxRadius;
                const outerY = cy + Math.sin(angle) * maxRadius;
                
                ctx.beginPath();
                ctx.moveTo(safe(outerX), safe(outerY));
                ctx.lineTo(safe(innerX), safe(innerY));
                ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
                ctx.lineWidth = 1;
                ctx.stroke();
            }

            // Pupil
            ctx.beginPath();
            ctx.arc(safe(cx), safe(cy), safe(currentRadius), 0, Math.PI * 2);
            ctx.strokeStyle = color;
            ctx.lineWidth = 3;
            ctx.shadowBlur = 15;
            ctx.shadowColor = glowColor;
            ctx.stroke();
            ctx.shadowBlur = 0;

            if (isBraking) {
                ctx.beginPath();
                ctx.arc(safe(cx), safe(cy), 2, 0, Math.PI * 2);
                ctx.fillStyle = '#fff';
                ctx.shadowBlur = 10;
                ctx.shadowColor = '#fff';
                ctx.fill();
            }
        };
        render();
        window.addEventListener('resize', render);
        return () => window.removeEventListener('resize', render);
    }, [data, isDarkMode]);

    return <canvas ref={canvasRef} className="block w-full h-full" />;
};

const HydraulicTank: React.FC<{ data: number[], isDarkMode: boolean }> = ({ data, isDarkMode }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || data.length < 2) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const render = () => {
            const parent = canvas.parentElement;
            if (parent) {
                const dpr = window.devicePixelRatio || 1;
                const rect = parent.getBoundingClientRect();
                if (canvas.width !== rect.width * dpr || canvas.height !== rect.height * dpr) {
                    canvas.width = rect.width * dpr;
                    canvas.height = rect.height * dpr;
                    ctx.scale(dpr, dpr);
                }
            }
            const width = safe(canvas.width / (window.devicePixelRatio || 1));
            const height = safe(canvas.height / (window.devicePixelRatio || 1));

            ctx.clearRect(0, 0, width, height);

            const tankX = width * 0.15;
            const tankW = width * 0.7;
            const tankH = height * 0.9;
            const tankY = height * 0.05;

            if (data.length < 2) {
                // Empty Tank
                ctx.strokeStyle = isDarkMode ? '#475569' : '#94a3b8';
                ctx.lineWidth = 1;
                ctx.strokeRect(safe(tankX), safe(tankY), safe(tankW), safe(tankH));
                return;
            }

            const lastRR = data[data.length - 1];
            const prevRR = data[data.length - 2];
            const delta = lastRR - prevRR;

            const levelPct = Math.max(0, Math.min(1, (lastRR - 600) / 600));
            const fillHeight = tankH * levelPct;
            const fluidY = (tankY + tankH) - fillHeight;
            
            const isFilling = delta >= 0;
            const fluidColor = isFilling ? '#2dd4bf' : '#f43f5e';
            const fluidGlow = isFilling ? 'rgba(45, 212, 191, 0.5)' : 'rgba(244, 63, 94, 0.5)';

            ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
            ctx.fillRect(safe(tankX), safe(tankY), safe(tankW), safe(tankH));
            
            ctx.fillStyle = fluidColor;
            ctx.shadowBlur = 10;
            ctx.shadowColor = fluidGlow;
            ctx.fillRect(safe(tankX + 1), safe(fluidY), safe(tankW - 2), safe(fillHeight));
            ctx.shadowBlur = 0;

            ctx.strokeStyle = isDarkMode ? '#475569' : '#94a3b8';
            ctx.lineWidth = 1;
            ctx.strokeRect(safe(tankX), safe(tankY), safe(tankW), safe(tankH));
            
            ctx.beginPath();
            for(let i=0; i<=4; i++) {
                const markY = tankY + (tankH * (i/4));
                ctx.moveTo(safe(tankX - 2), safe(markY));
                ctx.lineTo(safe(tankX), safe(markY));
            }
            ctx.stroke();
        };
        render();
        window.addEventListener('resize', render);
        return () => window.removeEventListener('resize', render);
    }, [data, isDarkMode]);

    return <canvas ref={canvasRef} className="block w-full h-full" />;
};

const EfficiencyLiquidBar: React.FC<{ ve: number, isDarkMode: boolean }> = ({ ve, isDarkMode }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let time = 0;
        const bubbles: {x: number, y: number, r: number, s: number}[] = [];
        for(let i=0; i<10; i++) bubbles.push({x: Math.random(), y: Math.random(), r: Math.random(), s: Math.random()});

        let frameId: number;

        const render = () => {
            const parent = canvas.parentElement;
            if (parent) {
                const dpr = window.devicePixelRatio || 1;
                const rect = parent.getBoundingClientRect();
                if (canvas.width !== rect.width * dpr || canvas.height !== rect.height * dpr) {
                    canvas.width = rect.width * dpr;
                    canvas.height = rect.height * dpr;
                    ctx.scale(dpr, dpr);
                }
            }
            const w = safe(canvas.width / (window.devicePixelRatio || 1));
            const h = safe(canvas.height / (window.devicePixelRatio || 1));

            ctx.clearRect(0, 0, w, h);
            time += 0.05;

            const fillPct = Math.min(1, Math.max(0, (safeNum(ve) - 0.02) / 0.08));
            const r = Math.floor(255 - (fillPct * 255));
            const g = Math.floor(100 + (fillPct * 155));
            const b = Math.floor(fillPct * 255);
            const color = `rgba(${r},${g},${b},0.8)`;
            
            ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
            ctx.beginPath();
            ctx.roundRect(0, 0, w, h, 4);
            ctx.fill();

            const fillW = w * fillPct;
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(0, 0, safe(fillW), h, 4);
            ctx.clip();

            ctx.fillStyle = color;
            ctx.fillRect(0, 0, safe(fillW), h);

            ctx.fillStyle = 'rgba(255,255,255,0.3)';
            bubbles.forEach(b => {
                b.x += 0.005 * b.s;
                if (b.x > 1) b.x = 0;
                
                const bx = b.x * w;
                const by = h * 0.5 + Math.sin(time + b.x * 10) * (h*0.3);
                
                if (bx < fillW) {
                    ctx.beginPath();
                    ctx.arc(safe(bx), safe(by), b.r * 2, 0, Math.PI * 2);
                    ctx.fill();
                }
            });
            ctx.restore();

            frameId = requestAnimationFrame(render);
        };
        render();
        return () => cancelAnimationFrame(frameId);
    }, [ve, isDarkMode]);

    return <canvas ref={canvasRef} className="block w-full h-full rounded" />;
};


export const VagalDynamicsModule: React.FC<Props> = ({
  rrHistory, resonantFreq, rmssd, brake, vagalEfficiency,
  mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [visualMode, setVisualMode] = useState<VisualMode>('ALL');
  const [isRecording, setIsRecording] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [sessionStats, setSessionStats] = useState<SessionStats | null>(null);
  const [activeOverlay, setActiveOverlay] = useState<'RESERVOIR' | 'TORQUE' | 'MILEAGE' | null>(null);

  // --- ANALYST ENGINE ---
  const statsRef = useRef({
      startTime: 0,
      streak: 0,
      maxStreak: 0,
      sumRmssd: 0,
      peakRmssd: 0,
      count: 0
  });

  const toggleRecording = () => {
      if (isRecording) {
          const duration = (Date.now() - statsRef.current.startTime) / 1000;
          const avgTone = statsRef.current.count > 0 ? statsRef.current.sumRmssd / statsRef.current.count : 0;
          setSessionStats({
              duration,
              maxStreak: statsRef.current.maxStreak,
              avgTone,
              peakTone: statsRef.current.peakRmssd
          });
          setIsRecording(false);
          setShowReport(true);
      } else {
          statsRef.current = {
              startTime: Date.now(),
              streak: 0,
              maxStreak: 0,
              sumRmssd: 0,
              peakRmssd: 0,
              count: 0
          };
          setIsRecording(true);
          setShowReport(false);
      }
  };

  useEffect(() => {
      if (!isRecording || rrHistory.length < 2) return;
      
      const lastRR = rrHistory[rrHistory.length - 1];
      const prevRR = rrHistory[rrHistory.length - 2];
      const isBraking = lastRR > prevRR; 

      if (rmssd > statsRef.current.peakRmssd) statsRef.current.peakRmssd = rmssd;
      statsRef.current.sumRmssd += rmssd;
      statsRef.current.count += 1;

      if (isBraking) {
          statsRef.current.streak += 1; 
          if (statsRef.current.streak > statsRef.current.maxStreak) {
              statsRef.current.maxStreak = statsRef.current.streak;
          }
      } else {
          statsRef.current.streak = 0;
      }
  }, [rmssd, rrHistory, isRecording]);

  const getStatus = (val: number) => {
    if (val === 0) return { label: "READY", color: "#64748b" };
    if (val > 80) return { label: "ELITE", color: "#2dd4bf" };
    if (val > 50) return { label: "HEALTHY", color: "#38bdf8" };
    if (val > 25) return { label: "MODERATE", color: "#facc15" };
    return { label: "LOW / STRESS", color: "#ef4444" };
  };
  const status = getStatus(rmssd);
  
  // Safe Brake Access
  const safeDC = safeNum(brake?.dc, 0);
  const isBrakeBuffering = safeDC === 0;
  const brakeStatus = isBrakeBuffering ? 'FILLING...' : safeDC > 10 ? 'ELITE' : safeDC > 5 ? 'ACTIVE' : 'WEAK';
  const brakeColor = isBrakeBuffering ? 'text-slate-500' : safeDC > 10 ? 'text-teal-400' : safeDC > 5 ? 'text-yellow-400' : 'text-red-400';
  
  const safeVE = safeNum(vagalEfficiency, 0);
  const effStatus = safeVE > 6.0 ? 'HIGH' : safeVE > 4.0 ? 'MED' : 'LOW';
  const effColor = safeVE > 6.0 ? 'text-teal-400' : safeVE > 4.0 ? 'text-yellow-400' : 'text-orange-400';

  // --- HYDRAULIC TANK LOGIC (Vertical Bar) ---
  const last3 = rrHistory.slice(-3);
  const smoothRR = last3.length > 0 ? last3.sort((a,b)=>a-b)[Math.floor(last3.length/2)] : 0;
  
  const lastRR = rrHistory.length > 0 ? rrHistory[rrHistory.length - 1] : 0;
  const prevRR = rrHistory.length > 1 ? rrHistory[rrHistory.length - 2] : 0;
  const delta = lastRR - prevRR;
  
  const tankLevel = Math.min(100, Math.max(5, ((smoothRR - 500) / 700) * 100));
  const isFilling = delta >= 0;
  const tankColor = isFilling ? '#2dd4bf' : '#ef4444';
  const tankGlow = isFilling ? 'shadow-[0_0_15px_rgba(45,212,191,0.6)]' : 'shadow-[0_0_15px_rgba(239,68,68,0.6)]';

  // --- OVERLAY CONTENT ---
  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'RESERVOIR') return {
          title: "The Reservoir (Tone)",
          value: `${Math.round(rmssd)} ms`,
          desc: "Your raw capacity for stress regulation (RMSSD).",
          insight: "Think of this as the size of your battery. A larger battery absorbs more shock without depleting.",
          color: status.color
      };
      if (activeOverlay === 'TORQUE') return {
          title: "The Torque (Brake)",
          value: `${safeDC.toFixed(1)} ms`,
          desc: "Deceleration Capacity (DC). The actual stopping power of your vagus nerve on a beat-by-beat basis.",
          insight: "High torque means you can calm down instantly. Low torque means your brakes are fading.",
          color: brakeColor.replace('text-', '')
      };
      if (activeOverlay === 'MILEAGE') return {
          title: "The Mileage (Efficiency)",
          value: `${safeVE.toFixed(1)}`,
          desc: "Vagal Efficiency (VE). How much relaxation do you get for every heartbeat?",
          insight: "High mileage means you don't need to breathe deeply to get a big effect. You are metabolically efficient.",
          color: effColor.replace('text-', '')
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="Vagal Dynamics" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
        <div className="flex gap-2">
            {isRecording && <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse mt-1" />}
            <span className="text-[9px] font-bold uppercase tracking-widest pt-1 whitespace-nowrap" style={{ color: status.color }}>{status.label}</span>
        </div>
      }
    >
      <div className="flex flex-col gap-4 relative">
        
        {/* REPORT MODAL */}
        {showReport && sessionStats && (
            <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-md rounded-2xl flex flex-col items-center justify-center text-center p-6 animate-in fade-in zoom-in-95 duration-300">
                <Award size={32} className="text-yellow-400 mb-4 drop-shadow-[0_0_15px_rgba(250,204,21,0.5)]" />
                <h3 className="text-xl font-black uppercase tracking-[0.2em] text-white mb-1 whitespace-nowrap">Session Report</h3>
                <span className="text-[10px] font-mono text-slate-400 mb-6 whitespace-nowrap">{sessionStats.duration.toFixed(0)} Seconds Recorded</span>
                
                <div className="grid grid-cols-2 gap-4 w-full max-w-xs mb-6">
                    <div className="p-3 bg-white/5 rounded-lg border border-white/10">
                        <span className="text-[8px] font-bold uppercase text-slate-500 block mb-1 whitespace-nowrap">Golden Streak</span>
                        <span className={`text-2xl font-mono font-bold ${sessionStats.maxStreak > 20 ? 'text-teal-400' : 'text-yellow-400'}`}>
                            {sessionStats.maxStreak}
                        </span>
                        <span className="text-[8px] text-slate-500"> beats</span>
                    </div>
                    <div className="p-3 bg-white/5 rounded-lg border border-white/10">
                        <span className="text-[8px] font-bold uppercase text-slate-500 block mb-1 whitespace-nowrap">Avg Reservoir</span>
                        <span className="text-2xl font-mono font-bold text-white">
                            {sessionStats.avgTone.toFixed(0)}
                        </span>
                        <span className="text-[8px] text-slate-500"> ms</span>
                    </div>
                </div>

                <button 
                    onClick={() => setShowReport(false)}
                    className="mt-6 px-6 py-2 bg-white text-black font-bold uppercase text-xs tracking-widest rounded-full hover:bg-slate-200 transition-colors whitespace-nowrap"
                >
                    Dismiss
                </button>
            </div>
        )}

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

        {/* HEADER */}
        <div className="flex justify-between items-center">
            <div className="flex items-center gap-3">
                <Activity size={18} style={{ color: status.color }} />
                <div className="flex flex-col">
                    <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>Vagal Dynamics</span>
                    <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>Real-Time Physics</span>
                </div>
            </div>
            
            <div className="flex gap-2">
                <button 
                    onClick={toggleRecording}
                    className={`flex items-center gap-2 px-3 py-1 rounded-lg border ${mode.modalBorder} transition-all ${isRecording ? 'bg-red-500/10 border-red-500/50 text-red-400' : 'bg-black/20 text-slate-400 hover:text-white'}`}
                >
                    {isRecording ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
                    <span className="text-[9px] font-bold uppercase tracking-widest whitespace-nowrap">{isRecording ? "STOP" : "REC"}</span>
                </button>
            </div>
        </div>

        {/* MAIN VISUALIZER */}
        <div className={`relative h-48 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-50'} rounded-xl border ${mode.modalBorder} overflow-hidden shadow-inner group mb-4`}>
             <NeonTrace data={rrHistory} isDarkMode={isDarkMode} targetBpm={resonantFreq} />
             
             {/* VERTICAL HYDRAULIC TANK */}
             <div className="absolute top-4 bottom-4 right-4 w-4 bg-slate-900/90 rounded-full border border-slate-700/50 overflow-hidden shadow-xl backdrop-blur-md flex flex-col justify-end z-10">
                 <div className="absolute inset-0 flex flex-col justify-between py-2 px-1 opacity-30 pointer-events-none z-20">
                    {[...Array(10)].map((_, i) => <div key={i} className="h-px bg-white w-full" />)}
                 </div>
                 <div 
                    className={`w-full transition-all duration-300 ease-out relative ${tankGlow}`} 
                    style={{ 
                        height: `${tankLevel}%`, 
                        backgroundColor: tankColor,
                    }} 
                 >
                    <div className="absolute top-0 left-0 right-0 h-[2px] bg-white/50" />
                 </div>
             </div>
             
             <div className="absolute top-2 left-2 pointer-events-none">
                <span className={`text-[9px] ${mode.muted} font-mono uppercase opacity-50 whitespace-nowrap`}>
                   {rrHistory.length < 2 ? "WAITING FOR SIGNAL" : `RR INTERVAL (ms) • GHOST = ${resonantFreq} BPM TARGET`}
                </span>
             </div>
        </div>

        {/* METRICS TRIAD - NOW CLICKABLE */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* RESERVOIR */}
            <div 
                onClick={() => setActiveOverlay('RESERVOIR')}
                className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col justify-center relative overflow-hidden cursor-pointer hover:bg-white/5 transition-all active:scale-[0.98]`}
            >
                <div className="flex justify-between items-center mb-2 relative z-10">
                    <div className="flex items-center gap-2">
                        <Battery size={14} className={status.color.replace('text-', 'text-')} />
                        <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted} whitespace-nowrap group-hover:text-white`}>Reservoir (Tone)</span>
                    </div>
                    <span className={`text-[9px] font-bold whitespace-nowrap`} style={{ color: status.color }}>{status.label}</span>
                </div>
                <div className="flex items-end justify-between relative z-10">
                    <div className="flex items-baseline gap-1">
                        <span className={`text-2xl font-mono font-bold tracking-tighter whitespace-nowrap`} style={{ color: status.color }}>
                            {safeNum(Math.round(rmssd))}
                        </span>
                        <span className="text-xs text-slate-500">ms</span>
                    </div>
                    <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <div className="absolute bottom-0 left-0 h-1 bg-slate-800 w-full">
                    <div className="h-full transition-all duration-1000" style={{ width: `${Math.min(100, safeNum(rmssd))}%`, backgroundColor: status.color }} />
                </div>
            </div>

            {/* TORQUE (Brake) */}
            <div 
                onClick={() => setActiveOverlay('TORQUE')}
                className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col justify-center cursor-pointer hover:bg-white/5 transition-all active:scale-[0.98] group`}
            >
                <div className="flex justify-between items-center mb-2">
                    <div className="flex items-center gap-2">
                        <ShieldCheck size={14} className={brakeColor.replace('text-', 'text-')} />
                        <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted} whitespace-nowrap group-hover:text-white`}>Torque (Brake)</span>
                    </div>
                    <span className={`text-[9px] font-bold ${brakeColor} whitespace-nowrap`}>
                        {isBrakeBuffering ? (
                            <div className="flex items-center gap-1"><Loader2 size={8} className="animate-spin" /> FILLING</div>
                        ) : brakeStatus}
                    </span>
                </div>
                <div className="flex items-end justify-between">
                    {isBrakeBuffering ? (
                        <span className={`text-xs font-mono font-bold text-slate-500 uppercase tracking-widest py-1 whitespace-nowrap`}>BUFFERING...</span>
                    ) : (
                        <div className="flex items-baseline gap-1">
                            <span className={`text-2xl font-mono font-bold ${brakeColor} tracking-tighter whitespace-nowrap`}>{safeDC.toFixed(1)}</span>
                            <span className="text-xs text-slate-500">ms</span>
                        </div>
                    )}
                    <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity mb-1" />
                </div>
            </div>

            {/* MILEAGE */}
            <div 
                onClick={() => setActiveOverlay('MILEAGE')}
                className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col justify-center cursor-pointer hover:bg-white/5 transition-all active:scale-[0.98] group`}
            >
                <div className="flex justify-between items-center mb-2">
                    <div className="flex items-center gap-2">
                        <Fuel size={14} className={effColor.replace('text-', 'text-')} />
                        <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted} whitespace-nowrap group-hover:text-white`}>Mileage (VE)</span>
                    </div>
                    <span className={`text-[9px] font-bold ${effColor} whitespace-nowrap`}>{effStatus}</span>
                </div>
                <div className="flex items-center gap-3">
                    <span className={`text-2xl font-mono font-bold ${effColor} tracking-tighter whitespace-nowrap`}>{safeVE.toFixed(1)}</span>
                    <div className="h-6 flex-1 rounded overflow-hidden border border-white/5 relative">
                        <EfficiencyLiquidBar ve={safeVE / 100} isDarkMode={isDarkMode} /> 
                    </div>
                    <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
            </div>
        </div>

      </div>
    </ModuleWrapper>
  );
};
