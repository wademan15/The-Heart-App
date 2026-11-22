
import React, { useMemo, useState } from 'react';
import { Layers, Info, ShieldAlert, ZapOff, Loader2 } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, ReferenceLine, CartesianGrid, ReferenceArea } from 'recharts';
import { ModuleWrapper } from '../ModuleWrapper';
import { CepstrumMetrics } from '../../types';

interface Props {
  metrics: CepstrumMetrics;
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

export const CepstrumModule: React.FC<Props> = ({
  metrics, mode, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'GAM' | 'QUEF' | null>(null);

  const isStandby = metrics.gamitude === 0;
  const isWeakSignal = !isStandby && metrics.gamitude < 0.04;
  const isImplosive = metrics.gamitude > 0.12;

  const biologicalMax = useMemo(() => {
    if (!metrics.graphData || metrics.graphData.length === 0) return 0.2;
    const visibleData = metrics.graphData.filter(p => p.q >= 0.4 && p.q <= 1.0);
    const maxA = visibleData.length > 0 ? Math.max(...visibleData.map(p => p.a)) : 0;
    return maxA > 0 ? maxA * 1.15 : 0.2;
  }, [metrics.graphData]);

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'GAM') return {
          title: "Gamnitude Index",
          value: metrics.gamitude.toFixed(4),
          unit: "mag",
          desc: "The amplitude of the Cepstral peak. It measures how strongly your heart rhythm is repeating itself (echo strength).",
          insight: isImplosive 
              ? "High Gamnitude (>0.12) indicates a powerful, self-sustaining standing wave in the autonomic system."
              : "Low Gamnitude indicates scattered rhythm or noise.",
          color: isImplosive ? "#eab308" : "#a855f7"
      };
      if (activeOverlay === 'QUEF') return {
          title: "Peak Quefrency",
          value: metrics.dominantQuefrency.toFixed(2),
          unit: "sec",
          desc: "The 'frequency of the frequency'. Measured in seconds, this is the time lag of the strongest echo.",
          insight: "A stable quefrency means the body has found a consistent metabolic rhythm.",
          color: "#a855f7"
      };
      return null;
  };

  const overlay = getOverlayContent();

  const iconColor = isStandby ? "text-slate-500" : isWeakSignal ? "text-slate-500" : isImplosive ? "text-yellow-400" : "text-purple-400";

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Internal Coherence" 
      subtitle="Coherence Dynamics"
      icon={<Layers className={iconColor} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
         <div className={`px-3 py-1 bg-purple-500/10 border border-purple-500/20 rounded-full text-[8px] font-bold uppercase tracking-widest transition-colors duration-500 ${isStandby ? 'text-slate-500 border-slate-500/20' : isWeakSignal ? 'text-slate-500 border-slate-500/20' : isImplosive ? 'text-yellow-400 border-yellow-500/40' : 'text-purple-400'}`}>
            {isStandby ? 'BUFFERING' : metrics.state}
         </div>
      }
    >
      <div className="relative pt-2">
          {/* OVERLAY POPUP */}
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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-6">
              {/* Metrics Column */}
              <div className="space-y-6 flex flex-col justify-center">
                  <div className="flex justify-between items-end">
                    <div 
                        onClick={() => !isStandby && setActiveOverlay('GAM')}
                        className={`flex flex-col group cursor-pointer p-2 -m-2 rounded-lg hover:bg-white/5 transition-all`}
                    >
                        <span className={`text-4xl font-bold ${isStandby ? 'text-slate-600' : isWeakSignal ? mode.text : isImplosive ? 'text-yellow-400' : 'text-purple-400'} tracking-tighter mb-1 transition-colors duration-500`}>
                            {isStandby ? '--' : metrics.gamitude.toFixed(4)}
                        </span>
                        <div className="flex items-center gap-2">
                            <span className={`text-[8px] ${mode.subtext} font-bold uppercase tracking-widest`}>Gamnitude Index</span>
                            {!isStandby && <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                        </div>
                    </div>
                    <div 
                        onClick={() => !isStandby && setActiveOverlay('QUEF')}
                        className={`flex flex-col items-end group cursor-pointer p-2 -m-2 rounded-lg hover:bg-white/5 transition-all`}
                    >
                          <span className={`text-2xl font-bold ${isStandby ? 'text-slate-600' : mode.text} font-mono tracking-tighter mb-1`}>
                            {isStandby ? '--' : metrics.dominantQuefrency.toFixed(2)}s
                        </span>
                        <div className="flex items-center gap-2 justify-end">
                            {!isStandby && <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                            <span className={`text-[8px] ${mode.subtext} font-bold uppercase tracking-widest`}>Peak Quefrency</span>
                        </div>
                    </div>
                  </div>

                  <div className={`p-4 rounded-xl border ${isStandby ? 'border-slate-800 bg-slate-900/50' : isImplosive ? 'border-yellow-500/20 bg-yellow-500/5' : isWeakSignal ? 'border-slate-500/10 bg-black/10' : 'border-purple-500/20 bg-purple-500/5'} flex items-start gap-3 transition-colors duration-500`}>
                    <Info size={14} className={`${isStandby ? 'text-slate-600' : isImplosive ? 'text-yellow-400' : 'text-purple-400'} mt-0.5 shrink-0`} />
                    <div className="space-y-1">
                        <span className={`text-[9px] font-bold uppercase tracking-widest ${isStandby ? 'text-slate-500' : isImplosive ? 'text-yellow-500' : 'text-purple-400'}`}>Emotional Quality</span>
                        <p className={`text-[10px] ${mode.subtext} leading-relaxed font-medium`}>{isStandby ? "Awaiting signal buffer..." : metrics.description}</p>
                    </div>
                  </div>
              </div>

              {/* Visualization Column */}
              <div className="relative">
                <div className="mb-2 flex justify-between items-end">
                    <span className={`text-[9px] ${mode.muted} uppercase tracking-widest font-bold`}>Power Cepstrum</span>
                    <span className={`text-[8px] ${mode.muted} font-mono uppercase tracking-tighter`}>0.4s <span className="opacity-30">───────────</span> 1.0s</span>
                </div>
                
                <div className={`h-40 w-full ${isDarkMode ? 'bg-[#05070a]' : 'bg-slate-50'} rounded-xl border ${mode.modalBorder} relative overflow-hidden shadow-inner flex items-center justify-center`}>
                    {isStandby ? (
                        <div className="flex flex-col items-center gap-2 opacity-30">
                            <Loader2 size={24} className="animate-spin text-purple-400" />
                            <span className="text-[8px] font-bold uppercase tracking-widest text-slate-500">Calculating Cepstrum</span>
                        </div>
                    ) : (
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={metrics.graphData} margin={{ top: 15, right: 15, bottom: 0, left: 0 }}>
                            <defs>
                                <linearGradient id="colorCepstrum" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor={isImplosive ? "#eab308" : "#a855f7"} stopOpacity={0.5}/>
                                  <stop offset="95%" stopColor={isImplosive ? "#eab308" : "#a855f7"} stopOpacity={0}/>
                                </linearGradient>
                            </defs>
                            <CartesianGrid stroke="#334155" strokeDasharray="3 3" opacity={0.1} />
                            <XAxis 
                                dataKey="q" 
                                type="number"
                                domain={[0.4, 1.0]}
                                ticks={[0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0]}
                                tick={{ fill: '#64748b', fontSize: 9, fontWeight: 'bold' }}
                                tickFormatter={(val) => `${val.toFixed(1)}s`}
                                allowDataOverflow
                                axisLine={false}
                                tickLine={false}
                            />
                            <YAxis hide domain={[0, biologicalMax]} />
                            <Tooltip 
                                contentStyle={{ 
                                    backgroundColor: isDarkMode ? 'rgba(15, 23, 42, 0.9)' : '#fff', 
                                    border: '1px solid #334155', 
                                    borderRadius: '8px', 
                                    fontSize: '9px',
                                    backdropFilter: 'blur(4px)'
                                }}
                                itemStyle={{ color: isImplosive ? '#eab308' : '#a855f7' }}
                                labelFormatter={(v) => `Quefrency: ${v}s`}
                                formatter={(v: number) => [v.toFixed(5), 'Gamnitude']}
                            />
                            
                            {!isWeakSignal && metrics.dominantQuefrency >= 0.4 && metrics.dominantQuefrency <= 1.0 && (
                              <ReferenceLine 
                                x={metrics.dominantQuefrency} 
                                stroke={isImplosive ? "#eab308" : "#a855f7"} 
                                strokeDasharray="4 4" 
                                strokeWidth={1}
                              />
                            )}
                            
                            <Area 
                              type="monotone" 
                              dataKey="a" 
                              stroke={isImplosive ? "#eab308" : "#a855f7"} 
                              strokeWidth={2} 
                              fill="url(#colorCepstrum)" 
                              isAnimationActive={false} 
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                    )}
                </div>
                
                {!isStandby && (
                    <div className="mt-2 flex items-center gap-2 opacity-40">
                        <div className={`w-1.5 h-1.5 rounded-full ${isImplosive ? 'bg-yellow-400' : 'bg-purple-500'}`} />
                        <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>
                          Goal: Stable peak at Phi (0.618)
                        </span>
                    </div>
                )}
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
