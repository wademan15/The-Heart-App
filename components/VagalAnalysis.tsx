
import React, { useMemo, useState } from 'react';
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
import { Brain, Info } from 'lucide-react';
import { VagalMetrics, VagalVisuals } from '../types';

interface Props {
  metrics: VagalMetrics;
  visuals: VagalVisuals;
  userAge: number;
  setUserAge: (age: number) => void;
  isDarkMode: boolean;
  theme: any;
  mode: any;
}

const safeNum = (n: number, fallback = 0) => Number.isFinite(n) && !isNaN(n) ? n : fallback;

export const VagalAnalysis: React.FC<Props> = ({ 
  metrics, 
  visuals, 
  userAge, 
  setUserAge, 
  isDarkMode,
  theme,
  mode
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'AGE' | 'SCORE' | null>(null);

  // SANITIZATION
  const physioAge = safeNum(metrics.physioAge, 30);
  const zScore = safeNum(metrics.zScore, 0);
  const rmssd = safeNum(metrics.rmssd, 0);
  const sd1 = safeNum(metrics.sd1, 0);
  const chronologicalAge = safeNum(metrics.chronologicalAge, 30);

  const bellCurveData = useMemo(() => {
    const data = [];
    for (let x = -3.5; x <= 3.5; x += 0.1) {
      const y = Math.exp(-0.5 * x * x);
      data.push({ x, y });
    }
    return data;
  }, []);

  const stateColor = zScore > 0.5 ? '#2dd4bf' : zScore > -0.5 ? '#facc15' : '#ef4444';
  
  const safeState = metrics.state || 'CALIBRATING';
  const displayState = safeState.includes('(') ? safeState.split('(')[0] : safeState;

  // OVERLAY CONTENT
  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'AGE') return {
          title: "Physiological Age",
          value: physioAge.toFixed(1),
          unit: "yrs",
          desc: "An estimate of your biological age based on Vagal Tone (HRV). Higher vagal tone correlates with younger physiology.",
          insight: physioAge < userAge 
              ? `You are testing ${ (userAge - physioAge).toFixed(1) } years younger than your calendar age.`
              : `You are testing ${ (physioAge - userAge).toFixed(1) } years older. Needs recovery.`,
          color: stateColor
      };
      if (activeOverlay === 'SCORE') return {
          title: "Z-Score (Deviation)",
          value: zScore > 0 ? `+${zScore.toFixed(2)}` : zScore.toFixed(2),
          unit: "σ",
          desc: "How far you are from the population average for your age group.",
          insight: zScore > 0.5 
              ? "Elite Status: Top 30% of population." 
              : zScore < -0.5 
                  ? "Below Average: Indication of accumulated stress load."
                  : "Average range.",
          color: stateColor
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <div className={`${mode.card} backdrop-blur-xl border p-8 rounded-[2rem] shadow-2xl transition-all duration-500 relative`}>
      
      {/* LOCAL OVERLAY */}
      {overlay && (
           <div 
               className="absolute inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in zoom-in-95 duration-200 cursor-pointer rounded-[2rem]"
               onClick={(e) => { e.stopPropagation(); setActiveOverlay(null); }}
           >
               <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 mb-2">{overlay.title}</span>
               <div className="flex items-baseline gap-2 mb-3">
                   <span className="text-3xl font-mono font-bold" style={{ color: overlay.color }}>{overlay.value}</span>
                   <span className="text-xs font-bold text-slate-500">{overlay.unit}</span>
               </div>
               <p className="text-xs text-white leading-relaxed mb-2 max-w-[240px]">{overlay.desc}</p>
               <div className="h-px w-10 bg-white/10 my-2" />
               <p className="text-[9px] font-medium opacity-80 max-w-[200px]" style={{ color: overlay.color }}>{overlay.insight}</p>
               <span className="absolute bottom-4 text-[8px] text-slate-600 uppercase tracking-widest">Tap to Close</span>
           </div>
       )}

      {/* Header */}
      <div className="flex justify-between items-center mb-8">
        <div className="flex items-center gap-3">
          <Brain className="text-teal-400" size={18} />
          <div className="flex flex-col">
            <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black`}>Vagal Analysis</span>
            <span className={`text-[8px] ${mode.muted} uppercase tracking-wider`}>Pop. Norms (Umetani et al.)</span>
          </div>
        </div>
        <div className={`px-3 py-1 bg-teal-500/10 border border-teal-500/20 rounded-full text-[8px] ${safeState.includes('ELITE') ? 'text-teal-400' : 'text-slate-400'} font-bold uppercase tracking-widest`}>
          {displayState}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
        {/* Left Column: Biological Age & Calibration */}
        <div className="space-y-6">
          {/* Main Age Display (Clickable) */}
          <div 
            onClick={() => setActiveOverlay('AGE')}
            className="flex flex-col group cursor-pointer p-2 -m-2 rounded-lg hover:bg-white/5 transition-all"
          >
              <div className="flex items-baseline gap-3 mb-1">
                 <span className={`text-6xl font-bold tracking-tighter transition-colors duration-500 ${physioAge < chronologicalAge ? 'text-teal-400 drop-shadow-[0_0_8px_rgba(45,212,191,0.5)]' : physioAge > chronologicalAge ? 'text-red-400' : mode.text}`}>
                    {physioAge.toFixed(1)}
                 </span>
                 <span className={`text-sm ${mode.subtext} font-bold uppercase tracking-widest`}>Yrs</span>
                 <Info size={12} className="opacity-0 group-hover:opacity-100 text-slate-500 transition-opacity" />
              </div>
              <span className={`text-[9px] ${mode.subtext} font-bold uppercase tracking-widest`}>Physiological Age</span>
              <span className={`text-[8px] ${mode.muted} mt-1`}>
                 {physioAge < chronologicalAge 
                    ? `Rejuvenation: -${(chronologicalAge - physioAge).toFixed(1)} Years` 
                    : physioAge > chronologicalAge 
                        ? `Aging: +${(physioAge - chronologicalAge).toFixed(1)} Years` 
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

        {/* Right Column: Gaussian Z-Score Distribution (Clickable) */}
        <div 
            onClick={() => setActiveOverlay('SCORE')}
            className="h-48 relative group cursor-pointer"
        >
           <div className="absolute top-0 right-0 z-10 flex flex-col items-end pointer-events-none group-hover:pointer-events-none">
               <div className="flex items-center gap-2">
                   <Info size={12} className="opacity-0 group-hover:opacity-100 text-slate-500 transition-opacity" />
                   <span className={`text-3xl font-mono font-bold tracking-tighter ${zScore > 0 ? 'text-teal-400' : 'text-red-400'}`}>
                       {zScore > 0 ? '+' : ''}{zScore.toFixed(2)} σ
                   </span>
               </div>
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
                  x={Math.max(-3.4, Math.min(3.4, zScore))} 
                  stroke={zScore > 0 ? '#2dd4bf' : '#ef4444'} 
                  strokeDasharray="3 3"
                  strokeWidth={2}
                  label={{ 
                    position: 'top', 
                    value: 'YOU', 
                    fill: zScore > 0 ? '#2dd4bf' : '#ef4444',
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
          {/* Left: RSA Wave (Time Domain) */}
          <div>
            <div className="mb-2 flex justify-between items-end">
                <span className={`text-[9px] ${mode.muted} uppercase tracking-widest font-bold`}>Vagal Wave (RSA)</span>
                <span className={`text-[9px] font-mono ${theme.primary}`}>{rmssd.toFixed(0)} ms</span>
            </div>
            <div className={`h-32 w-full ${isDarkMode ? 'bg-[#0b0e14]' : 'bg-slate-50'} rounded-xl border ${mode.modalBorder} relative overflow-hidden`}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={visuals.rsaWave} margin={{ top: 5, right: 0, bottom: 0, left: 0 }}>
                    <defs>
                        <linearGradient id="colorVagal" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#2dd4bf" stopOpacity={0.4}/>
                          <stop offset="95%" stopColor="#2dd4bf" stopOpacity={0}/>
                        </linearGradient>
                    </defs>
                    <YAxis hide domain={['dataMin - 5', 'dataMax + 5']} />
                    <Area type="monotone" dataKey="bpm" stroke="#2dd4bf" strokeWidth={2} fill="url(#colorVagal)" isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
            </div>
          </div>

          {/* Right: Poincaré Plot (Non-Linear) */}
          <div>
            <div className="mb-2 flex justify-between items-end">
                <span className={`text-[9px] ${mode.muted} uppercase tracking-widest font-bold`}>Poincaré (SD1: {sd1.toFixed(1)})</span>
            </div>
            <div className={`h-32 w-full ${isDarkMode ? 'bg-[#0b0e14]' : 'bg-slate-50'} rounded-xl border ${mode.modalBorder} relative overflow-hidden`}>
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 10, right: 10, bottom: 10, left: 10 }}>
                    <CartesianGrid stroke="#334155" strokeDasharray="3 3" opacity={0.2} />
                    <XAxis type="number" dataKey="x" hide domain={['auto', 'auto']} />
                    <YAxis type="number" dataKey="y" hide domain={['auto', 'auto']} />
                    <ZAxis range={[30, 30]} />
                    {visuals.avgRr > 0 && <ReferenceLine x={visuals.avgRr} stroke="#64748b" strokeDasharray="3 3" opacity={0.3} />}
                    {visuals.avgRr > 0 && <ReferenceLine y={visuals.avgRr} stroke="#64748b" strokeDasharray="3 3" opacity={0.3} />}
                    <Scatter name="Beats" data={visuals.poincare} fill="#2dd4bf" fillOpacity={0.6} isAnimationActive={false} />
                  </ScatterChart>
                </ResponsiveContainer>
            </div>
          </div>
      </div>
    </div>
  );
};
