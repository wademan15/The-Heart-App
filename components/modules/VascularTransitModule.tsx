
import React, { useRef, useEffect, useState } from 'react';
import { Activity, Droplet, Gauge, HeartPulse, Camera, Flame, Info, Sliders, Play, Lock, Brain, Network, Loader2 } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { HemodynamicMetrics } from '../../types';

interface Props {
  metrics: HemodynamicMetrics;
  mode: any; theme: any; isDarkMode: boolean;
  id: string; index: number; isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
  customControls?: React.ReactNode;
  isCameraActive?: boolean; 
  mlConfidence?: number;
  onCalibrate?: (sys: number, dia: number) => void;
}

const safe = (n: number) => Number.isFinite(n) ? n : 0;
const safeNum = (n: number, fallback = 0) => Number.isFinite(n) && !isNaN(n) ? n : fallback;

export const VascularTransitModule: React.FC<Props> = ({
  metrics, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered,
  customControls, isCameraActive, mlConfidence = 0, onCalibrate
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeOverlay, setActiveOverlay] = useState<'PAT' | 'STIFFNESS' | 'PRESSURE' | 'CALIBRATE' | 'ML' | null>(null);
  const [calSys, setCalSys] = useState(120);
  const [calDia, setCalDia] = useState(80);

  // SANITIZATION
  const pat = safeNum(metrics.patMs);
  const ptt = safeNum(metrics.pttMs);
  const sys = safeNum(metrics.estSys, 120);
  const dia = safeNum(metrics.estDia, 80);
  const isIdle = pat === 0;
  
  // Camera State Logic
  const cameraStatus = metrics.cameraState || 'OFF';

  // Haptic Pulse
  useEffect(() => {
    if (metrics.patMs > 0 && isCameraActive && navigator.vibrate) {
        navigator.vibrate(5);
    }
  }, [metrics.patMs]);

  const liveRef = useRef({ ppgBuffer: metrics.ppgBuffer, cameraStatus });
  liveRef.current = { ppgBuffer: metrics.ppgBuffer, cameraStatus };

  // --- RENDER LOOP ---
  useEffect(() => {
    if (isMinimized || isPowered === false) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId: number;

    const render = () => {
      // 1. SETUP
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
      const cx = w / 2;
      const cy = h / 2;

      ctx.clearRect(0, 0, w, h);

      // --- 2. CAMERA STATE RENDERING ---
      if (!isCameraActive) {
          // IDLE SCAN
          const t = Date.now() / 1000;
          ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
          ctx.lineWidth = 1;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.arc(cx, cy, 40, 0, Math.PI * 2);
          ctx.stroke();
          
          ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
          const scanY = cy + Math.sin(t * 2) * 40;
          ctx.fillRect(cx - 30, scanY, 60, 2);
          
          ctx.setLineDash([]);
          frameId = requestAnimationFrame(render);
          return;
      }

      // ACTIVE PROCESSING
      const { ppgBuffer, cameraStatus: status } = liveRef.current;
      
      let min = 999999;
      let max = -999999;
      
      const displayData = ppgBuffer.slice(-120);
      
      if (displayData.length > 10) {
           for (let v of displayData) {
               if (v < min) min = v;
               if (v > max) max = v;
           }
           const range = max - min || 1;
           min -= range * 0.1;
           max += range * 0.1;
           
           const traceColor = status === 'MEASURING' ? '#ef4444' : '#facc15'; 
           
           ctx.beginPath();
           ctx.strokeStyle = traceColor;
           ctx.lineWidth = 3;
           ctx.lineJoin = 'round';
           
           const stepX = w / (displayData.length - 1);
           
           for (let i = 0; i < displayData.length; i++) {
               const val = displayData[i];
               const x = i * stepX;
               const normalizedY = (val - min) / (max - min); 
               const y = h - ((1 - normalizedY) * h); 
               
               if (i === 0) ctx.moveTo(x, y);
               else ctx.lineTo(x, y);
           }
           ctx.stroke();
           
           ctx.shadowBlur = 10;
           ctx.shadowColor = traceColor;
           ctx.stroke();
           ctx.shadowBlur = 0;
           
           ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
           ctx.lineWidth = 1;
           ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
           
      } else {
          ctx.fillStyle = '#64748b';
          ctx.textAlign = 'center';
          ctx.fillText("BUFFERING...", cx, cy);
      }

      ctx.fillStyle = '#fff';
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      
      if (status === 'SEARCHING') {
          ctx.fillStyle = '#facc15';
          ctx.fillText("ADJUSTING...", w - 10, h - 10);
      } else if (status === 'MEASURING') {
          ctx.fillStyle = '#2dd4bf';
          ctx.fillText("SIGNAL LOCKED", w - 10, h - 10);
      }

      frameId = requestAnimationFrame(render);
    };
    
    frameId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frameId);
  }, [isDarkMode, isCameraActive, isMinimized, isPowered]);

  // --- HUD & STATUS LOGIC ---
  const isCooling = metrics.thermalState === 'COOLING';

  const getStatusColor = (val: number) => {
    if (val === 0) return '#64748b'; 
    if (val < 150) return '#f97316'; 
    if (val < 200) return '#facc15'; 
    return '#2dd4bf'; 
  };
  const statusColor = getStatusColor(pat);

  const getPressureConfig = (s: number, d: number) => {
      if (isIdle) return { label: "WAITING", color: '#64748b' };
      if (s > 140 || d > 90) return { label: "HIGH RANGE", color: '#ef4444' };
      if (s > 120 || d > 80) return { label: "ELEVATED", color: '#facc15' };
      return { label: "OPTIMAL", color: '#38bdf8' }; 
  };
  const pressureConfig = getPressureConfig(sys, dia);

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'PAT') {
          return {
              title: "Pulse Transit Time (PTT)",
              value: `${ptt.toFixed(0)} ms`,
              desc: "True vascular transit time (PAT - PEP). Measures arterial elasticity independent of heart contractility.",
              insight: ptt < 140 ? "Fast transit indicates arterial stiffness or stress." : "Slow transit indicates elastic vessels and relaxation.",
              color: statusColor
          };
      }
      if (activeOverlay === 'PRESSURE') {
          return {
              title: "Estimated Pressure",
              value: `${sys.toFixed(0)} / ${dia.toFixed(0)}`,
              desc: "Cuffless estimation derived from PTT. Requires calibration for absolute accuracy.",
              insight: "Trends correlate with BP changes. Relaxing increases PTT and lowers BP.",
              color: '#38bdf8'
          };
      }
      if (activeOverlay === 'ML') {
          return {
              title: "Hybrid CNN-LSTM Confidence",
              value: `${safeNum(mlConfidence).toFixed(0)}%`,
              desc: "Neural Network Certainty. Based on Signal Quality (SQI) and Temporal Consistency.",
              insight: "The model weighs beats based on Attention scores. Higher confidence means cleaner data.",
              color: '#a855f7'
          };
      }
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="Vascular Transit" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
          <div className="flex items-center gap-2">
              <Camera size={10} className={`text-red-400 ${isCameraActive ? 'animate-pulse' : ''}`} />
              <span className={`text-[9px] font-bold uppercase tracking-widest`} style={{ color: statusColor }}>
                  {isIdle ? 'NO SIGNAL' : (isCooling ? 'COOLING' : `${sys.toFixed(0)}/${dia.toFixed(0)}`)}
              </span>
          </div>
      }
      customControls={customControls}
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

          {activeOverlay === 'CALIBRATE' && (
              <div className="absolute inset-0 z-50 bg-slate-950/95 backdrop-blur-xl p-6 flex flex-col items-center justify-center rounded-2xl animate-in fade-in zoom-in-95">
                  <div className="flex items-center gap-2 text-yellow-400 mb-4">
                      <Sliders size={18} />
                      <h3 className="text-sm font-bold uppercase tracking-widest">Calibrate Pressure</h3>
                  </div>
                  
                  <div className="w-full space-y-4 mb-6">
                      <div>
                          <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Systolic (Top)</label>
                          <input type="number" min={70} max={220} value={calSys} onChange={e => setCalSys(parseInt(e.target.value, 10) || 0)} className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-white font-mono text-center" />
                      </div>
                      <div>
                          <label className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Diastolic (Bottom)</label>
                          <input type="number" min={40} max={140} value={calDia} onChange={e => setCalDia(parseInt(e.target.value, 10) || 0)} className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-white font-mono text-center" />
                      </div>
                  </div>
                  
                  <div className="flex gap-2 w-full">
                      <button onClick={() => setActiveOverlay(null)} className="flex-1 py-2 rounded bg-slate-800 text-slate-400 text-xs font-bold uppercase">Cancel</button>
                      <button
                          onClick={() => {
                              if (calSys >= 70 && calSys <= 220 && calDia >= 40 && calDia <= 140 && calSys > calDia) {
                                  onCalibrate?.(calSys, calDia);
                              }
                              setActiveOverlay(null);
                          }}
                          className="flex-1 py-2 rounded bg-yellow-500 text-black text-xs font-bold uppercase"
                      >
                          Set Anchor
                      </button>
                  </div>
              </div>
          )}

          <div className="flex justify-between items-center mb-6">
            <div className="flex items-center gap-3">
              <Droplet className="text-red-400" size={18} />
              <div className="flex flex-col">
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black`}>Vascular Transit</span>
                <span className={`text-[8px] ${mode.muted} uppercase tracking-wider`}>CNN-LSTM Hybrid Model</span>
              </div>
            </div>
            
            {isCooling ? (
                <div className="flex items-center gap-2 px-3 py-1 rounded-full border border-blue-500/30 bg-blue-500/10">
                    <Flame size={10} className="text-blue-400 animate-pulse" />
                    <span className="text-[8px] font-bold text-blue-400 uppercase tracking-widest">COOLING DOWN</span>
                </div>
            ) : (
                <button 
                    onClick={() => setActiveOverlay('CALIBRATE')}
                    className={`px-3 py-1 rounded-full text-[8px] font-bold border transition-colors flex items-center gap-1 ${metrics.calibrationStatus === 'CALIBRATED' ? 'text-emerald-400 border-emerald-500/30' : 'text-slate-500 border-slate-700 hover:text-white'}`}
                >
                    {metrics.calibrationStatus === 'CALIBRATED' ? <Lock size={8} /> : <Sliders size={8} />}
                    {metrics.calibrationStatus}
                </button>
            )}
          </div>

          <div className={`h-64 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden mb-4 flex items-center justify-center`}>
              <canvas ref={canvasRef} className="w-full h-full block absolute inset-0" />
              
              {isCameraActive && !isIdle && metrics.cameraState === 'MEASURING' && (
                  <div 
                    onClick={() => setActiveOverlay('ML')}
                    className="absolute top-4 left-4 flex items-center gap-2 bg-black/40 backdrop-blur-md px-3 py-1.5 rounded-full border border-purple-500/30 cursor-pointer hover:bg-purple-500/10 transition-colors"
                  >
                      <Brain size={10} className="text-purple-400" />
                      <div className="flex flex-col">
                          <span className="text-[7px] font-bold text-slate-400 uppercase leading-none">Hybrid Model</span>
                          <span className="text-[9px] font-mono font-bold text-purple-300 leading-none">{safeNum(mlConfidence).toFixed(0)}% Conf</span>
                      </div>
                  </div>
              )}
          </div>

          {/* PAT METRIC CARD */}
          <div 
              onClick={() => !isIdle && setActiveOverlay('PAT')}
              className={`p-4 mb-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex items-center justify-between transition-all ${isIdle ? 'opacity-50 cursor-default' : 'cursor-pointer hover:bg-white/5 active:scale-[0.98]'} ${activeOverlay === 'PAT' ? 'ring-1 ring-white/20' : ''}`}
          >
              <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-1.5">
                      <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>True Transit Time (PTT)</span>
                      {!isIdle && <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                  </div>
                  <div className="flex items-baseline gap-1">
                      <span className="text-3xl font-mono font-bold tracking-tighter" style={{ color: statusColor }}>
                          {isIdle ? '--' : ptt.toFixed(0)}
                      </span>
                      <span className="text-xs text-slate-500 font-bold">ms</span>
                  </div>
              </div>
              
              <div className="flex flex-col items-end">
                  <div className="flex items-center gap-1 text-[8px] text-slate-500 mb-1">
                     <span>PEP: {safeNum(metrics.pepMs).toFixed(0)}ms</span>
                  </div>
                  <div className={`px-3 py-1.5 rounded-lg border text-[9px] font-bold uppercase tracking-widest text-center shadow-sm`}
                       style={{ color: statusColor, borderColor: `${statusColor}40`, backgroundColor: `${statusColor}10` }}>
                      {ptt < 140 ? 'STIFF' : 'ELASTIC'}
                  </div>
              </div>
          </div>

          {/* PRESSURE CARD */}
          <div 
              onClick={() => !isIdle && setActiveOverlay('PRESSURE')}
              className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col justify-between min-h-[100px] transition-all ${isIdle ? 'opacity-50 cursor-default' : 'cursor-pointer hover:bg-white/5 active:scale-[0.98]'} ${activeOverlay === 'PRESSURE' ? 'ring-1 ring-white/20' : ''}`}
          >
              <div>
                  <div className="flex items-center gap-2 mb-1">
                      <HeartPulse size={12} className="text-pink-400" />
                      <span className={`text-[8px] font-bold uppercase ${mode.muted}`}>Est. Pressure</span>
                      {!isIdle && <Info size={8} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                  </div>
                  <span className={`text-2xl font-bold ${mode.text} tracking-tighter`}>
                      {isIdle ? '-- / --' : `${sys.toFixed(0)} / ${dia.toFixed(0)}`}
                  </span>
                  <div className="text-[8px] text-slate-500">mmHg (Cuffless)</div>
              </div>

              <div className={`mt-2 px-2 py-1 rounded border text-[8px] font-bold uppercase tracking-widest text-center shadow-sm w-full`}
                   style={{ color: pressureConfig.color, borderColor: `${pressureConfig.color}40`, backgroundColor: `${pressureConfig.color}10` }}>
                  {pressureConfig.label}
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
