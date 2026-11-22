
import React, { useMemo, useEffect, useState, useRef } from 'react';
import { 
  ResponsiveContainer, 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  Tooltip, 
  ReferenceLine,
  ScatterChart,
  Scatter,
  ZAxis,
  CartesianGrid
} from 'recharts';
import { Brain, Star, Waves } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { VagalMetrics, VagalVisuals } from '../../types';
import { VagalNebula } from '../VagalNebula';
import { VagalWave } from '../VagalWave';

interface Props {
  metrics: VagalMetrics;
  visuals: VagalVisuals;
  history: number[]; // Raw RR history passed from App
  userAge: number;
  setUserAge: (age: number) => void;
  isDarkMode: boolean;
  theme: any;
  mode: any;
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

export const VagalModule: React.FC<Props> = ({
  metrics, visuals, history, userAge, setUserAge, isDarkMode, theme, mode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  
  // --- 1. DYNAMIC AGE ANIMATION ---
  const [displayAge, setDisplayAge] = useState(metrics.physioAge);
  const ageTargetRef = useRef(metrics.physioAge);

  useEffect(() => {
    ageTargetRef.current = metrics.physioAge;
  }, [metrics.physioAge]);

  useEffect(() => {
    // Animation Loop for Age Ticking
    const interval = setInterval(() => {
        setDisplayAge(current => {
            if (isNaN(current) || isNaN(ageTargetRef.current)) return ageTargetRef.current || 30;
            if (Math.abs(current - ageTargetRef.current) < 0.1) return ageTargetRef.current;
            // Tick down fast (reward), Tick up slow (warning)
            const diff = ageTargetRef.current - current;
            const step = diff < 0 ? 0.2 : 0.05; // Drop fast, climb slow
            return current + (diff * step);
        });
    }, 50);
    return () => clearInterval(interval);
  }, []);

  // --- 2. Z-Score Gaussian Curve ---
  const bellCurveData = useMemo(() => {
    const data = [];
    for (let x = -3.5; x <= 3.5; x += 0.1) {
      const y = Math.exp(-0.5 * x * x);
      data.push({ x, y });
    }
    return data;
  }, []);

  // --- 3. Colors ---
  // If Z-Score > 0, we are in FLOW (Cyan/Teal). If < 0, we are STRESSED (Red/Orange).
  const isElite = metrics.zScore > 0.5;
  const isGood = metrics.zScore > -0.5;
  
  const stateColor = isElite ? '#2dd4bf' : isGood ? '#facc15' : '#ef4444';
  const stateHex = isElite ? 'rgb(45, 212, 191)' : isGood ? 'rgb(250, 204, 21)' : 'rgb(239, 68, 68)';

  return (
    <ModuleWrapper
      id={id} index={index} title="Bio-Age (Vagal)" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
         <div 
           className="px-3 py-1 rounded-full text-[8px] font-bold uppercase tracking-widest border"
           style={{ color: stateColor, borderColor: `${stateColor}40`, backgroundColor: `${stateColor}10` }}
         >
           {metrics.state.split('(')[0]}
         </div>
      }
    >
      {/* Header */}
      <div className="flex justify-between items-center mb-8">
        <div className="flex items-center gap-3">
          <Brain style={{ color: stateColor }} size={18} />
          <div className="flex flex-col">
            <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black`}>Bio-Age (Vagal)</span>
            <span className={`text-[8px] ${mode.muted} uppercase tracking-wider`}>Pop. Norms (Umetani et al.)</span>
          </div>
        </div>
        <div 
           className="px-3 py-1 rounded-full text-[8px] font-bold uppercase tracking-widest border transition-colors duration-500"
           style={{ color: stateColor, borderColor: `${stateColor}40`, backgroundColor: `${stateColor}10` }}
        >
          {metrics.state.split('(')[0]}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
        {/* Left Column: Biological Age & Calibration */}
        <div className="space-y-6">
          {/* Main Age Display */}
          <div className="flex flex-col">
              <div className="flex items-baseline gap-3 mb-1">
                 {/* ANIMATED AGE */}
                 <span className={`text-6xl font-bold tracking-tighter transition-colors duration-500 tabular-nums ${displayAge < metrics.chronologicalAge ? 'text-teal-400 drop-shadow-[0_0_8px_rgba(45,212,191,0.5)]' : displayAge > metrics.chronologicalAge ? 'text-red-400' : mode.text}`}>
                    {isNaN(displayAge) ? '--' : displayAge.toFixed(1)}
                 </span>
                 <span className={`text-sm ${mode.subtext} font-bold uppercase tracking-widest`}>Yrs</span>
              </div>
              <span className={`text-[9px] ${mode.subtext} font-bold uppercase tracking-widest`}>Physiological Age</span>
              <span className={`text-[8px] ${mode.muted} mt-1`}>
                 {metrics.physioAge < metrics.chronologicalAge 
                    ? `Rejuvenation: -${(metrics.chronologicalAge - metrics.physioAge).toFixed(0)} Years` 
                    : metrics.physioAge > metrics.chronologicalAge 
                        ? `Aging: +${(metrics.physioAge - metrics.chronologicalAge).toFixed(0)} Years` 
                        : "Match"}
              </span>
          </div>

          {/* Age Calibration Slider */}
          <div className={`p-4 rounded-xl ${mode.iconBg} border ${mode.modalBorder}`}>
             <div className="flex justify-between items-center mb-2">
                 <span className={`text-[9px] ${mode.muted} font-bold uppercase tracking-widest`}>Chronological Age</span>
                 <span className={`text-[10px] ${theme.primary} font-mono font-bold`}>{userAge} Years</span>
             </div>
             <input 
                type="range" 
                min="18" 
                max="90" 
                step="1" 
                value={userAge}
                onChange={(e) => setUserAge(parseInt(e.target.value))}
                className="w-full h-1 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-teal-500"
             />
          </div>
        </div>

        {/* Right Column: Gaussian Z-Score Distribution */}
        <div className="h-48 relative">
           <div className="absolute top-0 right-0 z-10 flex flex-col items-end pointer-events-none">
               <span className={`text-3xl font-mono font-bold tracking-tighter transition-colors duration-300`} style={{ color: stateColor }}>
                   {metrics.zScore > 0 ? '+' : ''}{metrics.zScore.toFixed(2)} σ
               </span>
               <span className={`text-[8px] ${mode.subtext} font-bold uppercase tracking-widest`}>Z-Score</span>
           </div>
           
           <ResponsiveContainer width="100%" height="100%">
             <AreaChart data={bellCurveData} margin={{ top: 20, right: 0, bottom: 0, left: 0 }}>
               <defs>
                 <linearGradient id="bellGradient" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#ef4444" stopOpacity={0.4} /> {/* -3.5 */}
                    <stop offset="28%" stopColor="#f59e0b" stopOpacity={0.4} /> {/* -1.5 */}
                    <stop offset="42%" stopColor="#94a3b8" stopOpacity={0.4} /> {/* -0.5 */}
                    <stop offset="57%" stopColor="#2dd4bf" stopOpacity={0.4} /> {/* 0.5 */}
                    <stop offset="71%" stopColor="#10b981" stopOpacity={0.4} /> {/* 1.5 */}
                    <stop offset="100%" stopColor="#10b981" stopOpacity={0.4} /> {/* 3.5 */}
                 </linearGradient>
               </defs>
               <XAxis type="number" dataKey="x" hide domain={[-3.5, 3.5]} />
               <YAxis hide />
               <Tooltip 
                  cursor={{ stroke: '#64748b', strokeWidth: 1, strokeDasharray: '3 3' }}
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const d = payload[0].payload;
                      return (
                        <div className={`p-2 rounded-lg border ${mode.modalBorder} ${isDarkMode ? 'bg-slate-900' : 'bg-white'} text-[9px]`}>
                          <span className="font-bold">σ: {d.x.toFixed(1)}</span>
                        </div>
                      );
                    }
                    return null;
                  }}
               />
               <Area 
                 type="monotone" 
                 dataKey="y" 
                 stroke="#64748b" 
                 strokeWidth={1} 
                 fill="url(#bellGradient)" 
                 fillOpacity={1}
                 isAnimationActive={false}
               />
               <ReferenceLine 
                  // CRITICAL FIX: Clamp x position to prevent SVG errors if Z-Score exceeds chart domain
                  x={Math.max(-3.4, Math.min(3.4, metrics.zScore))} 
                  stroke={stateColor} 
                  strokeDasharray="3 3"
                  strokeWidth={2}
                  label={{ 
                    position: 'top', 
                    value: 'YOU', 
                    fill: stateColor,
                    fontSize: 9,
                    fontWeight: 'bold'
                  }}
               />
             </AreaChart>
           </ResponsiveContainer>
        </div>
      </div>

      {/* Visualizers Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6 border-t border-slate-500/10">
          
          {/* Left: RESONANCE TUNNEL (RSA Wave) */}
          <div>
            <div className="mb-2 flex justify-between items-end">
                <div className="flex items-center gap-2">
                    <Waves size={12} style={{ color: stateColor }} />
                    <span className={`text-[9px] ${mode.muted} uppercase tracking-widest font-bold`}>Resonance Tunnel (RSA)</span>
                </div>
                <span className={`text-[9px] font-mono ${theme.primary}`}>{metrics.rmssd} ms</span>
            </div>
            <div className={`h-40 w-full ${isDarkMode ? 'bg-[#050505]' : 'bg-slate-50'} rounded-xl border ${mode.modalBorder} relative overflow-hidden group shadow-inner`}>
                <VagalWave 
                    rrIntervals={history}
                    isDarkMode={isDarkMode}
                    stateColor={stateHex}
                />
                
                {/* Overlay Hint */}
                <div className="absolute top-2 left-3 opacity-0 group-hover:opacity-60 transition-opacity text-[8px] font-mono text-white bg-black/50 px-2 py-1 rounded">
                    Target: Match Ghost Wave (0.1Hz)
                </div>
            </div>
          </div>

          {/* Right: VAGAL NEBULA (Poincaré) */}
          <div>
            <div className="mb-2 flex justify-between items-end">
                <div className="flex items-center gap-2">
                    <Star size={12} style={{ color: stateColor }} />
                    <span className={`text-[9px] ${mode.muted} uppercase tracking-widest font-bold`}>Vagal Nebula (Phase Space)</span>
                </div>
                <span className={`text-[9px] font-mono uppercase tracking-widest ${isElite ? 'text-teal-400' : 'text-slate-500'}`}>
                    {isElite ? 'COHERENT' : 'SCATTERED'}
                </span>
            </div>
            <div className={`h-40 w-full ${isDarkMode ? 'bg-[#050505]' : 'bg-slate-50'} rounded-xl border ${mode.modalBorder} relative overflow-hidden shadow-inner`}>
                <VagalNebula 
                    rrIntervals={history}
                    isDarkMode={isDarkMode}
                    stateColor={stateHex}
                />
            </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
