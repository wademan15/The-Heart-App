
import React, { useState } from 'react';
import { Radio, Waves, TrendingUp, Activity, Info, AlertTriangle } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, YAxis, ComposedChart, CartesianGrid, XAxis, Tooltip, ReferenceArea, ReferenceLine } from 'recharts';
import { ModuleWrapper } from '../ModuleWrapper';
import { MayerWaveMetrics } from '../../types';

interface Props {
  metrics: MayerWaveMetrics;
  spectrum: any[];
  waveform: any[];
  mode: any;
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

export const MayerModule: React.FC<Props> = ({
  metrics, spectrum, waveform, mode, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'POWER' | 'FREQ' | 'PURITY' | null>(null);
  const isStandby = metrics.power === 0;

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'POWER') return {
          title: "Mayer Power",
          value: Math.round(metrics.power).toLocaleString(),
          unit: "ms²",
          desc: "The raw energy in the 0.10Hz frequency band. This measures the strength of the baroreflex feedback loop.",
          insight: "High power means your blood pressure regulation system is resonating strongly. This maximizes oxygen delivery efficiency.",
          color: "#f97316"
      };
      if (activeOverlay === 'FREQ') return {
          title: "Peak Frequency",
          value: metrics.peakFreq.toFixed(3),
          unit: "Hz",
          desc: "The dominant speed of your heart's oscillation. The 'Sweet Spot' for humans is exactly 0.10 Hz (6 breaths per minute).",
          insight: "If > 0.10Hz, breathe slower. If < 0.10Hz, breathe slightly faster to lock the resonance.",
          color: "#f97316"
      };
      if (activeOverlay === 'PURITY') return {
          title: "Resonance Purity",
          value: metrics.resonanceScore.toFixed(1),
          unit: "%",
          desc: "The percentage of Low Frequency (LF) power that is concentrated exactly in the Mayer Wave band.",
          insight: "A score > 80% means your system is singing a pure note, not a messy chord.",
          color: "#f97316"
      };
      return null;
  };

  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Mayer Wave" 
      subtitle="0.10Hz Resonance"
      icon={<Radio className="text-orange-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
         <span className={`text-[9px] font-mono font-bold ${isStandby ? 'text-slate-500' : 'text-orange-400'}`}>
           {isStandby ? 'STANDBY' : `${metrics.peakFreq.toFixed(3)} Hz`}
         </span>
      }
    >
      <div className="relative">
          {/* OVERLAY */}
          {overlay && (
               <div 
                   className="absolute inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in zoom-in-95 duration-200 cursor-pointer rounded-xl border border-white/10"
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

          {/* Analysis Section */}
          <div className="mb-12">
              
              <div className="grid grid-cols-2 gap-8">
                {/* Power Card */}
                <div 
                    onClick={() => !isStandby && setActiveOverlay('POWER')}
                    className={`flex flex-col group cursor-pointer rounded-lg p-2 -m-2 hover:bg-white/5 transition-all ${activeOverlay === 'POWER' ? 'bg-white/5' : ''}`}
                >
                  <span className={`text-4xl font-bold ${isStandby ? 'text-slate-600' : mode.text} tracking-tighter mb-2 group-hover:text-orange-400 transition-colors`}>
                    {Math.round(metrics.power).toLocaleString()}
                  </span>
                  <div className="flex items-center gap-2">
                      <span className={`text-[8px] ${mode.subtext} font-bold uppercase tracking-widest`}>Mayer Power (ms²)</span>
                      {!isStandby && <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                  </div>
                </div>

                {/* Freq Card */}
                <div 
                    onClick={() => !isStandby && setActiveOverlay('FREQ')}
                    className={`flex flex-col text-right group cursor-pointer rounded-lg p-2 -m-2 hover:bg-white/5 transition-all ${activeOverlay === 'FREQ' ? 'bg-white/5' : ''}`}
                >
                  <span className={`text-4xl font-bold ${isStandby ? 'text-slate-600' : mode.text} tracking-tighter mb-2 group-hover:text-orange-400 transition-colors`}>
                    {metrics.peakFreq.toFixed(3)}
                  </span>
                  <div className="flex items-center gap-2 justify-end">
                      {!isStandby && <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                      <span className={`text-[8px] ${mode.subtext} font-bold uppercase tracking-widest`}>Peak Frequency (Hz)</span>
                  </div>
                </div>
              </div>
              
              {/* Resonance Bar */}
              <div className={`mt-6 h-1 w-full bg-white/10 rounded-full overflow-hidden`}>
                 <div 
                   className="h-full bg-orange-500 transition-all duration-1000"
                   style={{ 
                     width: isStandby ? '0%' : `${Math.min(100, Math.max(0, 100 - (Math.abs(metrics.peakFreq - 0.10) * 1000)))}%` 
                   }}
                 />
              </div>
              <div className={`mt-2 flex justify-between text-[8px] ${mode.muted} uppercase tracking-widest font-bold`}>
                 <span>Resonance Lock</span>
                 <span>Target: 0.10Hz</span>
              </div>

              {/* RESONANCE QUALITY GAUGE (Clickable) */}
              <div 
                  onClick={() => !isStandby && setActiveOverlay('PURITY')}
                  className="mt-6 cursor-pointer group rounded-lg p-2 -m-2 hover:bg-white/5 transition-all"
              >
                 <div className="flex justify-between items-end mb-2">
                     <div className="flex items-center gap-2">
                         <Activity size={12} className="text-orange-400" />
                         <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted} group-hover:text-white transition-colors`}>Resonance Quality</span>
                     </div>
                     <div className="flex items-center gap-2">
                         <span className={`text-[10px] font-bold font-mono ${isStandby ? 'text-slate-600' : 'text-orange-400'}`}>{metrics.resonanceScore.toFixed(1)}%</span>
                         {!isStandby && <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                     </div>
                 </div>
                 <div className={`h-2 w-full bg-white/10 rounded-full overflow-hidden relative`}>
                     <div 
                        className="h-full bg-orange-400 transition-all duration-1000"
                        style={{ width: isStandby ? '0%' : `${metrics.resonanceScore}%` }}
                     />
                 </div>
              </div>
          </div>

          {/* Visualizer Section */}
          <div className="pt-8 border-t border-slate-500/10">
              <div className="flex justify-between items-center mb-6">
                <div className="flex items-center gap-3">
                  <Waves className="text-cyan-400" size={18} />
                  <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black`}>Mayer Wave Visualizer</span>
                </div>
                {!isStandby && (
                    <div className="flex gap-2">
                       <div className="px-2 py-1 bg-cyan-500/10 border border-cyan-500/20 rounded-md text-[8px] text-cyan-400 font-bold uppercase">Time Domain</div>
                       <div className="px-2 py-1 bg-cyan-500/10 border border-cyan-500/20 rounded-md text-[8px] text-cyan-400 font-bold uppercase">Freq Domain</div>
                    </div>
                )}
              </div>

              {/* Time Domain */}
              <div className="mb-6">
                  <div className="mb-2 flex justify-between items-end">
                      <span className={`text-[9px] ${mode.muted} uppercase tracking-widest font-bold`}>RR Intervals (Time)</span>
                  </div>
                  <div className="h-32 w-full relative overflow-hidden flex items-center justify-center">
                     {isStandby ? (
                         <span className="text-[9px] font-bold text-slate-600 uppercase tracking-widest">Waiting for Signal...</span>
                     ) : (
                         <ResponsiveContainer width="100%" height="100%">
                           <AreaChart data={waveform.slice(-200)} margin={{ top: 5, right: 0, bottom: 0, left: 0 }}>
                              <defs>
                                  <linearGradient id="colorRr" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#00d4ff" stopOpacity={0.3}/>
                                  <stop offset="95%" stopColor="#00d4ff" stopOpacity={0}/>
                                  </linearGradient>
                              </defs>
                              <YAxis hide domain={['dataMin - 50', 'dataMax + 50']} />
                              <Area type="monotone" dataKey="v" stroke="#00d4ff" strokeWidth={1.5} fill="url(#colorRr)" isAnimationActive={false} />
                           </AreaChart>
                         </ResponsiveContainer>
                     )}
                  </div>
                  {!isStandby && (
                      <div className={`mt-2 flex items-center gap-2 text-[8px] ${mode.muted} uppercase tracking-widest font-bold`}>
                        <TrendingUp size={10} />
                        <span>Goal: Smooth Sinusoidal Rhythm</span>
                      </div>
                  )}
              </div>

              {/* Freq Domain */}
              <div>
                  <div className="mb-2 flex justify-between items-end">
                      <span className={`text-[9px] ${mode.muted} uppercase tracking-widest font-bold`}>Mayer Band PSD (0.04 - 0.15Hz)</span>
                       <span className="text-[9px] text-yellow-500 font-mono">{metrics.peakFreq.toFixed(3)} Hz</span>
                  </div>
                  <div className="h-48 w-full relative overflow-hidden flex items-center justify-center">
                     {isStandby ? (
                         <div className="flex flex-col items-center gap-2 opacity-40">
                             <AlertTriangle size={24} className="text-orange-400" />
                             <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest">Spectral Data Empty</span>
                         </div>
                     ) : (
                         <ResponsiveContainer width="100%" height="100%">
                           <ComposedChart data={spectrum.filter(s => s.f <= 0.3)} margin={{ top: 10, right: 10, bottom: 0, left: 0 }}>
                              <CartesianGrid stroke="#334155" strokeDasharray="3 3" opacity={0.2} />
                              <XAxis 
                                  dataKey="f" 
                                  type="number" 
                                  domain={[0, 0.3]}
                                  ticks={[0, 0.1, 0.2, 0.3]}
                                  tick={{ fill: '#64748b', fontSize: 9 }}
                                  tickFormatter={(val) => val.toFixed(1)}
                              />
                              <YAxis hide />
                              <Tooltip 
                                  contentStyle={{ backgroundColor: isDarkMode ? '#0f172a' : '#fff', border: isDarkMode ? '1px solid #1e293b' : '1px solid #e2e8f0', borderRadius: '8px', fontSize: '9px' }}
                                  itemStyle={{ color: '#00d4ff' }}
                                  labelFormatter={(v) => `${v.toFixed(3)} Hz`}
                                  formatter={(v: number) => [v.toFixed(2), 'Power']}
                              />
                              <ReferenceArea x1={0.04} x2={0.15} fill="#fbbf24" fillOpacity={0.1} />
                              {metrics.peakFreq > 0 && metrics.peakFreq <= 0.3 && (
                                  <ReferenceLine x={metrics.peakFreq} stroke="#fbbf24" strokeDasharray="3 3" />
                              )}
                              <Area type="monotone" dataKey="p" stroke="#00d4ff" strokeWidth={2} fill="#00d4ff" fillOpacity={0.2} isAnimationActive={false} />
                           </ComposedChart>
                         </ResponsiveContainer>
                     )}
                  </div>
                  {!isStandby && (
                      <div className={`mt-2 flex items-center gap-2 text-[8px] ${mode.muted} uppercase tracking-widest font-bold`}>
                        <Radio size={10} />
                        <span>Goal: Single Dominant Peak at 0.10Hz</span>
                      </div>
                  )}
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
