
import React, { useRef, useEffect, useState } from 'react';
import { Clock, ShieldCheck, HeartPulse, Activity, Info, Power } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  qtc: number; // ms
  qrs?: number; // ms (Depolarization)
  lastBeatTime: number; // Timestamp of last R-peak
  bpm: number; // Heart Rate for cycle scaling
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

// --- CONFIGURATION TYPES ---
interface SimConfig {
    innerColor: string;
    outerColor: string;
    opacity: number;
    torsionStrength: number;
    flowSpeed: number;
    particleCount: number;
}

// Settings locked from user screenshot
const DEFAULT_CONFIG: SimConfig = {
    innerColor: '#b30000', 
    outerColor: '#610000', 
    opacity: 0.6,
    torsionStrength: 10.0,
    flowSpeed: 2.8,
    particleCount: 460
};

// SHARED COLOR LOGIC
const getQtcColorParams = (qtc: number) => {
    let hVal = 145; // Green (Safe)
    let sVal = 70;
    let lVal = 50;
    
    if (qtc > 450) {
        // BIG JUMP: Start at Yellow (45), Fade to Red (0) as we approach 550
        const range = 100; 
        const progress = Math.min(1, Math.max(0, (qtc - 450) / range));
        hVal = 45 * (1 - progress); 
        sVal = 90; // Intense saturation for warning
        lVal = 50;
    }
    return { h: hVal, s: sVal, l: lVal };
};

const getQrsColorParams = (qrs: number) => {
    let hVal = 145; // Green (Safe < 100ms)
    let sVal = 70;
    let lVal = 50;
    
    if (qrs > 100) {
        // Warning Zone: 100ms (Yellow) to 120ms (Red)
        const range = 20; 
        const progress = Math.min(1, Math.max(0, (qrs - 100) / range));
        hVal = 45 * (1 - progress); // 45 (Yellow) -> 0 (Red)
        sVal = 90;
        lVal = 50;
    }
    return { h: hVal, s: sVal, l: lVal };
};

// --- THE REPOLARIZATION CYCLOTRON (with Reciprocal Spiral Core) ---
interface CyclotronProps {
    qtc: number;          // Corrected QT Interval
    lastBeatTime: number; // Timestamp of last R-Peak
    isDarkMode: boolean;
    config: SimConfig;
    isStandby: boolean;
}

const RepolarizationCyclotron: React.FC<CyclotronProps> = ({ qtc, lastBeatTime, isDarkMode, config, isStandby }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    
    // Animation State (Gauge)
    const animState = useRef({
        flashIntensity: 0,    // For the beat impact
        currentFill: 0,       // Animated value of QTc arc
        standbyPulse: 0       // Pulse for standby mode
    });

    // Physics State (Spirals)
    const physics = useRef({
        torsion: 0,       // 0.0 (Relaxed) to 1.0 (Coiled)
        particles: [] as { 
            r: number;        // Radius (0 to 1 normalized)
            theta: number;    // Base Angle
            speed: number;    // Flow speed
            layer: 'ENDO' | 'EPI'; // Endocardial vs Epicardial fibers
            life: number;
        }[]
    });

    // Re-Init Particles if Count Changes
    useEffect(() => {
        // Only rebuild if count changed significantly or empty
        if (physics.current.particles.length !== config.particleCount) {
            const newParticles = [];
            for (let i = 0; i < config.particleCount; i++) {
                newParticles.push({
                    r: Math.random(),
                    theta: Math.random() * Math.PI * 2,
                    speed: 0.002 + Math.random() * 0.003,
                    layer: Math.random() > 0.5 ? 'ENDO' : 'EPI' as const,
                    life: Math.random()
                });
            }
            physics.current.particles = newParticles;
        }
    }, [config.particleCount]);

    // 2. Physics Engine
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let frameId: number;

        const render = () => {
            // --- SETUP ---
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
            const cx = w / 2;
            const cy = h / 2;
            const radius = Math.min(w, h) * 0.35; // Size of the ring

            // Clear
            ctx.clearRect(0, 0, w, h);

            // --- TIME LOGIC ---
            const now = Date.now();
            const timeSinceBeat = now - lastBeatTime;

            // Trigger Flash on Beat (Only if not standby)
            if (!isStandby && timeSinceBeat < 100) {
                animState.current.flashIntensity = 1.0;
            }
            // Decay Flash
            animState.current.flashIntensity *= 0.9;

            // Animate Fill (Gauge)
            // Scale so that 450ms is at 75% (9 o'clock) if start is 12 o'clock (-90deg)
            // 600ms = 100% circle. 450/600 = 0.75.
            const targetRatio = isStandby ? 0 : Math.min(qtc, 600) / 600;
            animState.current.currentFill += (targetRatio - animState.current.currentFill) * 0.1;

            // Standby Pulse
            if (isStandby) {
                animState.current.standbyPulse += 0.05;
            }

            // Spiral Torsion Logic (Coiling)
            let targetTorsion = 0;
            if (!isStandby) {
                if (timeSinceBeat < 120) {
                    targetTorsion = 1.0; // Max Coiling
                } else if (timeSinceBeat < qtc) {
                    // Relaxation phase
                    const progress = (timeSinceBeat - 120) / (qtc - 120);
                    targetTorsion = 1.0 - Math.min(1, Math.max(0, progress));
                }
            }
            physics.current.torsion += (targetTorsion - physics.current.torsion) * 0.1;
            const T = physics.current.torsion;

            // --- COLOR LOGIC (THE FADE & JUMP) ---
            let baseColor = '#64748b'; // Default Slate
            if (!isStandby) {
                const { h: hVal, s: sVal, l: lVal } = getQtcColorParams(qtc);
                baseColor = `hsl(${hVal}, ${sVal}%, ${lVal}%)`;
            }
            
            const trackColor = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
            
            // --- DRAWING ---

            // 1. RECIPROCAL SPIRALS (The Core Sim)
            const spiralMaxR = radius * 0.85; 
            if (isDarkMode) ctx.globalCompositeOperation = 'lighter';
            else ctx.globalCompositeOperation = 'multiply';

            const hexToRgb = (hex: string) => {
                const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
                return result ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}` : '255,255,255';
            };
            const innerRGB = isStandby ? '100, 116, 139' : hexToRgb(config.innerColor);
            const outerRGB = isStandby ? '71, 85, 105' : hexToRgb(config.outerColor);

            physics.current.particles.forEach(p => {
                // If standby, particles drift slowly
                const speedMult = isStandby ? 0.2 : (1 + T * 2);
                p.r -= p.speed * config.flowSpeed * speedMult; 
                
                if (p.r <= 0) {
                    p.r = 1.0;
                    p.theta = Math.random() * Math.PI * 2;
                }

                let spiralTheta = p.theta;
                if (p.layer === 'ENDO') {
                    spiralTheta += T * config.torsionStrength * (1 - p.r);
                    ctx.fillStyle = `rgba(${innerRGB}, ${p.r * (isStandby ? 0.3 : config.opacity)})`; 
                } else {
                    spiralTheta -= T * config.torsionStrength * (1 - p.r);
                    ctx.fillStyle = `rgba(${outerRGB}, ${p.r * (isStandby ? 0.3 : config.opacity)})`; 
                }

                const px = cx + Math.cos(spiralTheta) * (p.r * spiralMaxR);
                const py = cy + Math.sin(spiralTheta) * (p.r * spiralMaxR);
                const size = (1 - p.r) * 2.5 + 0.5;

                ctx.beginPath();
                ctx.arc(safe(px), safe(py), safe(size), 0, Math.PI * 2);
                ctx.fill();
            });

            ctx.globalCompositeOperation = 'source-over';

            // 2. Background Track (Ring)
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.strokeStyle = trackColor;
            ctx.lineWidth = 4;
            ctx.stroke();

            // 3. THE GOAL LINE (450ms)
            const startAngle = -Math.PI / 2; // 12 o'clock
            const goalRatio = 450 / 600;
            const goalAngle = startAngle + (goalRatio * Math.PI * 2);
            
            ctx.save();
            // Line
            const innerR = radius - 8;
            const outerR = radius + 8;
            const mx1 = cx + Math.cos(goalAngle) * innerR;
            const my1 = cy + Math.sin(goalAngle) * innerR;
            const mx2 = cx + Math.cos(goalAngle) * outerR;
            const my2 = cy + Math.sin(goalAngle) * outerR;
            
            ctx.beginPath();
            ctx.moveTo(mx1, my1);
            ctx.lineTo(mx2, my2);
            ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.6)';
            ctx.lineWidth = 2;
            ctx.setLineDash([2, 2]); // Dashed goal line
            ctx.stroke();
            
            // Label
            const lx = cx + Math.cos(goalAngle) * (radius + 20);
            const ly = cy + Math.sin(goalAngle) * (radius + 20);
            ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)';
            ctx.font = 'bold 9px monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('450', lx, ly);
            ctx.restore();

            // 4. The Plasma Arc (QTc Value)
            if (!isStandby) {
                const endAngle = startAngle + (animState.current.currentFill * Math.PI * 2);
                ctx.beginPath();
                ctx.arc(cx, cy, radius, startAngle, endAngle);
                ctx.strokeStyle = baseColor;
                ctx.lineWidth = 6;
                ctx.shadowBlur = 15;
                ctx.shadowColor = baseColor;
                ctx.stroke();
                ctx.shadowBlur = 0; 
            } else {
                // Standby Pulse Arc
                const pulseOp = 0.1 + Math.sin(animState.current.standbyPulse) * 0.05;
                ctx.beginPath();
                ctx.arc(cx, cy, radius, 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(148, 163, 184, ${pulseOp})`;
                ctx.lineWidth = 4;
                ctx.stroke();
            }

            // 5. Center Readout
            ctx.fillStyle = isDarkMode ? '#fff' : '#000';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            
            ctx.font = 'bold 24px monospace';
            ctx.fillStyle = isStandby ? '#64748b' : baseColor;
            ctx.fillText(isStandby ? "STANDBY" : Math.round(qtc).toString(), cx, cy - 5);
            
            if (!isStandby) {
                ctx.font = '10px sans-serif';
                ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)';
                ctx.fillText(qtc > 450 ? "RISK" : "SAFE", cx, cy + 15);
            }

            // 6. Impact Flash
            if (animState.current.flashIntensity > 0.01) {
                ctx.beginPath();
                ctx.arc(cx, cy, radius * 0.9, 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(255, 255, 255, ${animState.current.flashIntensity})`;
                ctx.lineWidth = 2;
                ctx.stroke();
            }

            frameId = requestAnimationFrame(render);
        };
        render();
        return () => cancelAnimationFrame(frameId);
    }, [qtc, lastBeatTime, isDarkMode, config, isStandby]); 

    return (
        <div className="relative w-full h-full flex items-center justify-center">
            <canvas ref={canvasRef} className="block w-full h-full" />
        </div>
    );
};

export const RepolarizationTimerModule: React.FC<Props> = ({
  qtc, qrs, lastBeatTime, bpm, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'QTC' | 'QRS' | 'SAFETY' | null>(null);
  const simConfig = DEFAULT_CONFIG;

  const safeQtc = safeNum(qtc);
  const safeQrs = safeNum(qrs, 0); 
  const isBuffering = safeQtc === 0;
  
  // Dynamic Color Calculation (QTc)
  const { h: hQtc, s: sQtc, l: lQtc } = getQtcColorParams(safeQtc);
  const qtcColor = isBuffering ? '#64748b' : `hsl(${hQtc}, ${sQtc}%, ${lQtc}%)`;
  const qtcBg = `hsla(${hQtc}, ${sQtc}%, ${lQtc}%, 0.1)`;
  const qtcBorder = `hsla(${hQtc}, ${sQtc}%, ${lQtc}%, 0.3)`;

  // Dynamic Color Calculation (QRS)
  const { h: hQrs, s: sQrs, l: lQrs } = getQrsColorParams(safeQrs);
  const qrsColor = isBuffering ? '#64748b' : `hsl(${hQrs}, ${sQrs}%, ${lQrs}%)`;
  const qrsIconColor = isBuffering ? '#64748b' : `hsl(${hQrs}, ${sQrs}%, ${lQrs}%)`; // Icon matches value

  const isDanger = safeQtc > 450;
  const statusText = isBuffering ? 'STANDBY' : isDanger ? 'PROLONGED (RISK)' : 'NORMAL RANGE';

  // Derived Metrics
  const safetyMargin = isBuffering ? 0 : 450 - safeQtc;

  // --- OVERLAY CONTENT GENERATOR ---
  const getOverlayContent = () => {
      if (!activeOverlay || isBuffering) return null;
      
      if (activeOverlay === 'QTC') {
          return {
              title: "Corrected QT Interval (QTc)",
              value: `${safeQtc.toFixed(0)} ms`,
              desc: "The time it takes for your heart's electrical system to recharge between beats, corrected for heart rate.",
              insight: isDanger 
                  ? "Values > 450ms indicate delayed repolarization. This is a risk factor for arrhythmia. Cooling down helps." 
                  : "Your recharge speed is within the safe zone (<440ms). Electrical stability is high.",
              color: qtcColor
          };
      }
      if (activeOverlay === 'QRS') {
          const isWide = safeQrs > 100;
          return {
              title: "QRS Duration",
              value: `${safeQrs.toFixed(0)} ms`,
              desc: "The duration of ventricular depolarization (the electrical activation pulse).",
              insight: !isWide 
                  ? "A narrow QRS (< 100ms) indicates fast, efficient conduction through the His-Purkinje system."
                  : "Broader QRS (> 100ms) suggests slight conduction delay or ventricular strain.",
              color: qrsColor
          };
      }
      if (activeOverlay === 'SAFETY') {
          const isSafe = safetyMargin > 0;
          return {
              title: "Safety Margin",
              value: `${isSafe ? '+' : ''}${safetyMargin.toFixed(0)} ms`,
              desc: "The buffer zone between your current recharge time and the clinical risk threshold (450ms).",
              insight: isSafe 
                  ? "Positive margin protects against 'R-on-T' phenomenon and Torsades de Pointes."
                  : "Negative margin. Your heart is taking too long to reset. Reduce intensity immediately.",
              color: qtcColor
          };
      }
      return null;
  };

  const overlay = getOverlayContent();
  
  return (
    <ModuleWrapper
      id={id} index={index} title="Repolarization Timer" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
        <div className="flex gap-2">
            <span className={`text-[9px] font-bold uppercase tracking-widest whitespace-nowrap pt-1`} style={{ color: qtcColor }}>
                {isBuffering ? '--' : safeQtc.toFixed(0)} ms
            </span>
        </div>
      }
    >
      <div className="flex justify-between items-center mb-4">
        <div className="flex items-center gap-3">
          <Activity style={{ color: qtcColor }} size={18} />
          <div className="flex flex-col">
            <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>Repolarization Timer</span>
            <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>Ion Channel Kinetics</span>
          </div>
        </div>
        <div 
            className={`px-2 py-1 rounded border text-[8px] font-bold uppercase`}
            style={{ 
                color: qtcColor,
                borderColor: qtcBorder,
                backgroundColor: qtcBg
            }}
        >
            {statusText}
        </div>
      </div>

      <div className="flex flex-col gap-4">
          
          {/* VISUALIZER STAGE */}
          <div className={`relative h-72 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} overflow-hidden shadow-inner flex items-center justify-center`}>
              
              {/* MAIN SIM */}
              <RepolarizationCyclotron 
                qtc={safeQtc} 
                lastBeatTime={lastBeatTime} 
                isDarkMode={isDarkMode} 
                config={simConfig} 
                isStandby={isBuffering}
              />
              
              <div className="absolute top-2 left-2 flex items-center gap-1 opacity-50 pointer-events-none mix-blend-difference text-white">
                  <Clock size={10} />
                  <span className="text-[8px] font-mono uppercase">Cyclotron Engine</span>
              </div>
              
              <div className="absolute top-2 right-2 flex items-center gap-1 opacity-80 pointer-events-none text-right">
                  <span className="text-[8px] font-bold uppercase tracking-widest" style={{ color: qtcColor }}>
                      {isBuffering ? '--' : `${safeQtc.toFixed(0)} MS`}
                  </span>
                  <div className={`w-1 h-4 rounded-full`} style={{ backgroundColor: qtcColor }} />
              </div>

              {/* OVERLAY POPUP */}
              {overlay && (
                   <div 
                       className="absolute inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in zoom-in-95 duration-200 cursor-pointer"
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
          </div>

          {/* QTc CARD (Clickable) */}
          <div 
              onClick={() => !isBuffering && setActiveOverlay(activeOverlay === 'QTC' ? null : 'QTC')}
              className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex items-center justify-between transition-all ${isBuffering ? 'opacity-50 cursor-default' : 'cursor-pointer hover:bg-white/5 active:scale-[0.98]'} ${activeOverlay === 'QTC' ? 'ring-1 ring-white/20' : ''}`}
          >
              <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-1.5">
                      <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>QTc (Bazett)</span>
                      <Info size={8} className={mode.muted} />
                  </div>
                  <div className="flex items-baseline gap-1">
                      <span className={`text-3xl font-mono font-bold tracking-tighter`} style={{ color: qtcColor }}>
                          {isBuffering ? '--' : safeQtc.toFixed(0)}
                      </span>
                      <span className="text-xs text-slate-500 font-bold">ms</span>
                  </div>
              </div>
              <div className={`px-3 py-1.5 rounded-lg border text-[9px] font-bold uppercase tracking-widest text-center shadow-sm`}
                   style={{ 
                       color: qtcColor, 
                       borderColor: qtcBorder,
                       backgroundColor: qtcBg
                   }}>
                  {statusText}
              </div>
          </div>

          {/* METRICS GRID */}
          <div className="grid grid-cols-2 gap-4">
              
              {/* QRS CARD (Clickable) */}
              <div 
                  onClick={() => !isBuffering && setActiveOverlay(activeOverlay === 'QRS' ? null : 'QRS')}
                  className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col justify-between min-h-[100px] transition-all ${isBuffering ? 'opacity-50 cursor-default' : 'cursor-pointer hover:bg-white/5 active:scale-[0.98]'} ${activeOverlay === 'QRS' ? 'ring-1 ring-white/20' : ''}`}
              >
                  <div>
                      <div className="flex items-center gap-2 mb-1">
                          <HeartPulse size={12} style={{ color: qrsIconColor }} />
                          <span className={`text-[8px] font-bold uppercase ${mode.muted}`}>QRS Duration</span>
                      </div>
                      <span className={`text-2xl font-bold tracking-tighter`} style={{ color: qrsColor }}>
                          {safeQrs > 0 ? safeQrs.toFixed(0) : '--'} <span className="text-[9px] text-slate-500 font-normal">ms</span>
                      </span>
                  </div>
                  <div className="mt-2 text-[8px] font-bold uppercase tracking-widest text-slate-500">
                      Depolarization
                  </div>
              </div>

              {/* SAFETY MARGIN CARD (Clickable) */}
              <div 
                  onClick={() => !isBuffering && setActiveOverlay(activeOverlay === 'SAFETY' ? null : 'SAFETY')}
                  className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex flex-col justify-between min-h-[100px] transition-all ${isBuffering ? 'opacity-50 cursor-default' : 'cursor-pointer hover:bg-white/5 active:scale-[0.98]'} ${activeOverlay === 'SAFETY' ? 'ring-1 ring-white/20' : ''}`}
              >
                  <div>
                      <div className="flex items-center gap-2 mb-1">
                          <ShieldCheck size={12} style={{ color: qtcColor }} />
                          <span className={`text-[8px] font-bold uppercase ${mode.muted}`}>Safety Margin</span>
                      </div>
                      <span className={`text-2xl font-bold tracking-tighter`} style={{ color: qtcColor }}>
                          {isBuffering ? '--' : safetyMargin > 0 ? `+${safetyMargin.toFixed(0)}` : safetyMargin.toFixed(0)} <span className="text-[9px] text-slate-500 font-normal">ms</span>
                      </span>
                  </div>
                  <div className="mt-2 text-[8px] font-bold uppercase tracking-widest text-slate-500">
                      Risk Buffer (450ms Cap)
                  </div>
              </div>
          </div>

      </div>
    </ModuleWrapper>
  );
};
