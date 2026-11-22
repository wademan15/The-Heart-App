
import React, { useEffect, useRef, useState } from 'react';
import { Activity, Zap, Sliders, Hexagon, Move, Info, Loader2 } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { SomaticMetrics } from '../../types';

// --- TOROIDAL PHYSICS ---
const MAJOR_RADIUS = 55; // Distance from center to tube center
const MINOR_RADIUS = 25; // Radius of the tube itself
const SEGMENTS = 60;     // Resolution of the coil
const ROTATION_SPEED = 0.002;

// Safety First
const safe = (n: number) => Number.isFinite(n) ? n : 0;

interface AccData {
    total: number;
    x: number;
    y: number;
    z: number;
    swayFreq: number;
    mechResp: number;
    contractility: number;
}

interface Props {
  latestRrIntervals: number[]; 
  somaticMetrics?: SomaticMetrics; 
  accData?: AccData; 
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

export const SomaticModule: React.FC<Props> = ({
  somaticMetrics, accData, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [readiness, setReadiness] = useState(100); 
  const [manualReadiness, setManualReadiness] = useState<number | null>(null);
  const manualReadinessRef = useRef<number | null>(null);
  const [activeOverlay, setActiveOverlay] = useState<'SCORE' | 'GEO' | 'KINETIC' | null>(null);

  // PHYSICS STATE
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rotation = useRef(0);
  const coilPhase = useRef(0);
  const merkabaRotation = useRef({ x: 0, y: 0 });
  
  const currentTension = useRef(0); 
  const impulse = useRef(0); 
  const lastUiUpdate = useRef(0);

  const somaticMetricsRef = useRef(somaticMetrics);
  const accDataRef = useRef(accData);

  useEffect(() => {
      manualReadinessRef.current = manualReadiness;
  }, [manualReadiness]);

  useEffect(() => {
      somaticMetricsRef.current = somaticMetrics;
      if (manualReadinessRef.current === null && somaticMetrics) {
          currentTension.current = somaticMetrics.internal.tension;
      }
  }, [somaticMetrics]);

  useEffect(() => {
      accDataRef.current = accData;
  }, [accData]);

  // 2. SACRED GEOMETRY RENDER LOOP
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    let animationFrame: number;

    const simulate = () => {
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

      const w = safe(canvas.width / (window.devicePixelRatio || 1));
      const h = safe(canvas.height / (window.devicePixelRatio || 1));
      const cx = w / 2;
      const cy = h / 2;

      ctx.clearRect(0, 0, w, h); // No background fill, purely transparent

      // ADDITIVE BLENDING
      ctx.globalCompositeOperation = 'lighter';

      const acc = accDataRef.current;
      const isIdle = !acc;

      if (manualReadinessRef.current === null && acc) {
          if (acc.total > 0.02) {
              impulse.current = Math.max(impulse.current, acc.total * 2);
          }
          coilPhase.current += acc.swayFreq * 0.1;
      } else if (isIdle) {
          impulse.current = Math.max(0.05, Math.sin(Date.now()/2000)*0.1);
      }

      if (manualReadinessRef.current !== null) {
          const targetTension = 1 - (manualReadinessRef.current / 100);
          currentTension.current += (targetTension - currentTension.current) * 0.1;
          if (targetTension > 0.5 && Math.random() > 0.9) {
              impulse.current = targetTension * 0.5;
          }
      }

      const t = isIdle ? 0 : currentTension.current;
      rotation.current += ROTATION_SPEED * (1 + t * 4); 
      coilPhase.current += 0.02 + (t * 0.05);
      impulse.current *= 0.92;
      
      merkabaRotation.current.y += 0.01 + (t * 0.05);
      merkabaRotation.current.x += 0.005 + (t * 0.02);

      const now = Date.now();
      if (now - lastUiUpdate.current > 150) {
          const metrics = somaticMetricsRef.current;
          const displayVal = manualReadinessRef.current !== null 
                ? manualReadinessRef.current 
                : metrics ? metrics.score : 100;
          setReadiness(Math.max(0, Math.min(100, displayVal)));
          lastUiUpdate.current = now;
      }

      const r = Math.floor(0 + (255 - 0) * t);
      const g = Math.floor(229 + (0 - 229) * t);
      const b = Math.floor(255 + (85 - 255) * t);
      const colorBase = `rgba(${safe(r)}, ${safe(g)}, ${safe(b)}`;
      const hexColor = t > 0.5 ? '#ff0055' : '#00e5ff';

      if (t < 0.6) { 
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(-rotation.current * 0.5);
          ctx.strokeStyle = isDarkMode ? `rgba(255, 255, 255, 0.03)` : `rgba(0, 0, 0, 0.03)`;
          ctx.lineWidth = 1;
          const flowerR = 80 + (impulse.current * 20);
          for (let i = 0; i < 6; i++) {
              const angle = (i / 6) * Math.PI * 2;
              const fx = Math.cos(angle) * flowerR * 0.5;
              const fy = Math.sin(angle) * flowerR * 0.5;
              ctx.beginPath();
              ctx.arc(safe(fx), safe(fy), safe(flowerR * 0.5), 0, Math.PI * 2);
              ctx.stroke();
          }
          ctx.restore();
      }

      const drawMerkaba = () => {
          const size = 18 + (impulse.current * 10);
          const vertices = [
              {x: 1, y: 1, z: 1}, {x: 1, y: 1, z: -1}, {x: 1, y: -1, z: 1}, {x: 1, y: -1, z: -1},
              {x: -1, y: 1, z: 1}, {x: -1, y: 1, z: -1}, {x: -1, y: -1, z: 1}, {x: -1, y: -1, z: -1}
          ];
          const rx = merkabaRotation.current.x;
          const ry = merkabaRotation.current.y;
          const rotatedVertices = vertices.map(v => {
              let x = v.x * Math.cos(ry) - v.z * Math.sin(ry);
              let z = v.z * Math.cos(ry) + v.x * Math.sin(ry);
              let y = v.y;
              let y2 = y * Math.cos(rx) - z * Math.sin(rx);
              let z2 = z * Math.cos(rx) + y * Math.sin(rx);
              return { x: x, y: y2, z: z2 };
          });
          const t1Indices = [0, 6, 5, 3];
          const t2Indices = [7, 1, 2, 4];
          const drawTetra = (indices: number[], color: string) => {
              ctx.strokeStyle = color;
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              for(let i=0; i<indices.length; i++) {
                  for(let j=i+1; j<indices.length; j++) {
                      const p1 = rotatedVertices[indices[i]];
                      const p2 = rotatedVertices[indices[j]];
                      ctx.moveTo(safe(cx + p1.x * size), safe(cy + p1.y * size));
                      ctx.lineTo(safe(cx + p2.x * size), safe(cy + p2.y * size));
                  }
              }
              ctx.stroke();
          };
          ctx.shadowBlur = 10 + (impulse.current * 20);
          ctx.shadowColor = hexColor;
          drawTetra(t1Indices, isDarkMode ? `rgba(255, 255, 255, 0.8)` : `rgba(0,0,0,0.5)`); 
          drawTetra(t2Indices, `${colorBase}, 0.8)`); 
          ctx.shadowBlur = 0;
      };
      drawMerkaba();

      const segments = SEGMENTS; 
      for (let i = 0; i < segments; i++) {
          const theta = (i / segments) * Math.PI * 2 + rotation.current;
          const breath = Math.sin(Date.now() / 2000) * 5 * (1 - t); 
          const currentMajorR = MAJOR_RADIUS + (impulse.current * 10) + breath;
          const segmentX = cx + Math.cos(theta) * currentMajorR;
          const segmentY = cy + Math.sin(theta) * currentMajorR;
          let segmentR = MINOR_RADIUS + (impulse.current * 5);
          if (t > 0.1) {
              const noise = Math.sin(i * 10 + coilPhase.current * 5) * (t * 15);
              segmentR += noise;
          }
          ctx.beginPath();
          ctx.arc(safe(segmentX), safe(segmentY), Math.max(1, safe(segmentR)), 0, Math.PI * 2);
          const alpha = 0.1 + (impulse.current * 0.2);
          ctx.strokeStyle = `${colorBase}, ${safe(alpha)})`;
          ctx.lineWidth = 1 + (t * 2);
          ctx.stroke();
      }

      if (t < 0.5) {
          ctx.beginPath();
          for (let i = 0; i < segments; i++) {
              const theta = (i / segments) * Math.PI * 2 + rotation.current;
              const currentMajorR = MAJOR_RADIUS + (impulse.current * 10);
              const x = cx + Math.cos(theta) * currentMajorR;
              const y = cy + Math.sin(theta) * currentMajorR;
              if (i === 0) ctx.moveTo(safe(x), safe(y));
              else ctx.lineTo(safe(x), safe(y));
          }
          ctx.closePath();
          ctx.strokeStyle = `${colorBase}, 0.05)`;
          ctx.lineWidth = 1;
          ctx.stroke();
      }

      ctx.globalCompositeOperation = 'source-over';
      animationFrame = requestAnimationFrame(simulate);
    };

    simulate();
    return () => cancelAnimationFrame(animationFrame);
  }, [isDarkMode]);

  const stateColor = readiness < 50 ? '#f87171' : '#22d3ee';

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'SCORE') return {
          title: "Somatic Score",
          value: `${readiness.toFixed(0)}%`,
          desc: "The integration of physical stillness and autonomic flow. 100% means perfect 'Tuned' state.",
          insight: readiness < 50 ? "High tension detected. Shake out the limbs and reset posture." : "Body is in a flow state. Maintain stillness.",
          color: stateColor
      };
      if (activeOverlay === 'GEO') return {
          title: "Merkaba Spin",
          value: accData ? `${(accData.total * 100).toFixed(0)}%` : '0%',
          desc: "The rotational speed of your energy field, driven by physical acceleration.",
          insight: "A stable spin indicates groundedness. Erratic spin indicates fidgeting.",
          color: stateColor
      };
      if (activeOverlay === 'KINETIC') return {
          title: "Spinal Sway",
          value: accData ? `${accData.swayFreq.toFixed(2)} Hz` : '0.00 Hz',
          desc: "The natural resonant oscillation of the spine during breathing.",
          insight: "Target 0.10Hz sway to match the primary respiratory rhythm.",
          color: '#fb923c'
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="Somatic Core" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
         <div className="flex items-center gap-2">
             {accData && (
                 <div className="flex items-center gap-1 bg-black/20 px-2 py-0.5 rounded">
                     <span className={`text-[8px] font-mono ${accData.total > 0.1 ? 'text-orange-400' : 'text-slate-500'}`}>
                         {accData.total.toFixed(2)}g
                     </span>
                 </div>
             )}
             <span className={`text-[9px] font-bold uppercase tracking-widest ${readiness < 50 ? 'text-red-400' : 'text-cyan-400'}`}>
                {readiness < 50 ? 'HIGH TENSION' : 'FLOW STATE'}
             </span>
         </div>
      }
    >
      <div className="flex justify-between items-center mb-8">
        <div className="flex items-center gap-3">
          <Hexagon className={readiness < 50 ? "text-red-400" : "text-cyan-400"} size={18} />
          <div className="flex flex-col">
            <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black`}>Somatic Core</span>
            <span className={`text-[8px] ${mode.muted} uppercase tracking-wider`}>Toroidal Merkaba Field</span>
          </div>
        </div>
        <div 
          className="px-3 py-1 rounded-full text-[8px] font-bold uppercase tracking-widest border transition-colors duration-500"
          style={{ 
            color: stateColor, 
            borderColor: readiness < 50 ? 'rgba(248, 113, 113, 0.4)' : 'rgba(34, 211, 238, 0.4)', 
            backgroundColor: readiness < 50 ? 'rgba(248, 113, 113, 0.1)' : 'rgba(34, 211, 238, 0.1)' 
          }}
        >
          {readiness}% INTEGRITY
        </div>
      </div>

      <div className="flex flex-col gap-4 relative">
          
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

          {/* VISUALIZER ROW */}
          <div className="flex gap-4 h-64">
              <div 
                  onClick={() => setActiveOverlay('SCORE')}
                  className={`flex-1 h-full rounded-xl relative overflow-hidden group flex items-center justify-center cursor-pointer`}
              >
                  <canvas 
                    ref={canvasRef}
                    className="absolute inset-0 w-full h-full"
                  />
                  
                  {/* ACCELEROMETER OVERLAY */}
                  {accData ? (
                      <div className="absolute bottom-2 left-2 text-[7px] font-mono text-slate-500 flex flex-col gap-0.5 pointer-events-none">
                          <span>X: {accData.x.toFixed(2)}</span>
                          <span>Y: {accData.y.toFixed(2)}</span>
                          <span>Z: {accData.z.toFixed(2)}</span>
                      </div>
                  ) : (
                      <div className="absolute bottom-2 left-2 flex items-center gap-1 opacity-50">
                          <Loader2 size={8} className="animate-spin text-slate-500" />
                          <span className="text-[7px] font-mono text-slate-500 uppercase">SCANNING SENSORS</span>
                      </div>
                  )}
              </div>

              <div className="w-8 h-full flex flex-col items-center justify-between py-1">
                  <span className={`text-[8px] font-bold uppercase tracking-widest [writing-mode:vertical-rl] rotate-180 ${mode.muted} opacity-50`}>
                      Field Coherence
                  </span>
                  
                  <div className={`w-1.5 flex-1 my-2 ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'} rounded-full overflow-hidden relative shadow-inner`}>
                       <div 
                          className="absolute bottom-0 left-0 right-0 transition-all duration-300 ease-out rounded-full"
                          style={{ 
                              height: `${readiness}%`,
                              backgroundColor: stateColor,
                              boxShadow: `0 0 15px ${stateColor}`
                          }}
                       />
                  </div>

                  <span className={`text-[9px] font-mono font-bold tracking-tighter opacity-80`} style={{ color: stateColor }}>
                      {readiness}
                  </span>
              </div>
          </div>
      
          {/* Footer Info (Clickable) */}
          <div className="grid grid-cols-2 gap-4">
              <div 
                  onClick={() => setActiveOverlay('GEO')}
                  className={`p-4 rounded-xl border border-white/5 bg-white/5 flex items-start gap-3 cursor-pointer hover:bg-white/10 transition-all`}
              >
                  <Zap size={14} className={readiness < 50 ? "text-red-400" : "text-cyan-400"} />
                  <div className="flex flex-col flex-1">
                      <div className="flex justify-between items-center">
                          <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Sacred Geometry</span>
                          <Info size={8} className="opacity-0 group-hover:opacity-100 transition-opacity text-slate-500" />
                      </div>
                      <span className={`text-[9px] ${mode.subtext} font-mono mt-1`}>Merkaba Spin: {accData ? (accData.total * 100).toFixed(0) : 0}%</span>
                  </div>
              </div>
              <div 
                  onClick={() => setActiveOverlay('KINETIC')}
                  className={`p-4 rounded-xl border border-white/5 bg-white/5 flex items-start gap-3 cursor-pointer hover:bg-white/10 transition-all`}
              >
                  <Move size={14} className="text-orange-400" />
                  <div className="flex flex-col flex-1">
                      <div className="flex justify-between items-center">
                          <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Kinematics</span>
                          <Info size={8} className="opacity-0 group-hover:opacity-100 transition-opacity text-slate-500" />
                      </div>
                      <span className={`text-[9px] ${mode.subtext} font-mono mt-1`}>Sway: {accData ? accData.swayFreq.toFixed(2) : 0} Hz</span>
                  </div>
              </div>
          </div>

          {/* Testing Slider */}
          <div className={`w-full p-4 rounded-xl border border-white/5 bg-white/5`}>
                <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                        <Sliders size={12} className={mode.muted} />
                        <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>
                            Somatic Sim {manualReadiness !== null ? '(Active)' : '(Passthrough)'}
                        </span>
                    </div>
                    {manualReadiness !== null && (
                        <button 
                            onClick={() => setManualReadiness(null)}
                            className="text-[9px] text-red-400 hover:text-red-300 uppercase font-bold tracking-wider"
                        >
                            Reset to Live
                        </button>
                    )}
                </div>
                
                <input 
                    type="range" 
                    min="0" 
                    max="100" 
                    step="1" 
                    value={manualReadiness !== null ? manualReadiness : readiness}
                    onChange={(e) => setManualReadiness(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                />
          </div>
      </div>

    </ModuleWrapper>
  );
};
