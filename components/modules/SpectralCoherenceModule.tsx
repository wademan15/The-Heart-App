
import React, { useState } from 'react';
import { Activity, Anchor, Lock, Mic2, Sparkles, Eye, Info } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, CartesianGrid, XAxis, YAxis, Tooltip, Area, ReferenceLine, ReferenceArea, Label } from 'recharts';
import { ModuleWrapper } from '../ModuleWrapper';
import { SpectralMetrics, RecursionMetrics } from '../../types';

interface Props {
  metrics: SpectralMetrics;
  recursion: RecursionMetrics;
  visualizerData: any[];
  phiColors: string[];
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

export const SpectralCoherenceModule: React.FC<Props> = ({
  metrics, recursion, visualizerData, phiColors, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [activeOverlay, setActiveOverlay] = useState<'RATIO' | 'DOM' | 'COH' | null>(null);
  const isStandby = metrics.totalPower === 0;

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'RATIO') return {
          title: "LF/HF Ratio",
          value: metrics.lfHfRatio.toFixed(2),
          desc: "Sympathovagal Balance. Ratio of Low Frequency (Baroreflex) to High Frequency (Vagal) power.",
          insight: "Resonance breathing typically elevates this ratio as energy moves into the LF band.",
          color: metrics.stateColor
      };
      if (activeOverlay === 'DOM') return {
          title: "Dominant Frequency",
          value: metrics.dominantFreq.toFixed(3),
          unit: "Hz",
          desc: "The frequency with the highest energy peak. This is your primary driver.",
          insight: "Target: 0.10 Hz (Mayer Wave). This indicates systemic resonance.",
          color: "#facc15"
      };
      if (activeOverlay === 'COH') return {
          title: "Coherence Score",
          value: metrics.coherenceScore.toFixed(1),
          unit: "%",
          desc: "Percentage of total power concentrated in the dominant peak.",
          insight: "High coherence means all systems are synchronized to a single rhythm.",
          color: metrics.stateColor
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Spectral Coherence" 
      subtitle="Frequency Domain Power"
      icon={<Activity className="text-purple-400" size={18} style={{ color: metrics.stateColor }} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        <span 
          className="text-[9px] font-bold uppercase tracking-widest"
          style={{ color: isStandby ? '#64748b' : metrics.stateColor }}
        >
          {isStandby ? 'CALIBRATING' : metrics.spectralState}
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

           {/* Ambient glow matching state color */}
           <div 
              className="absolute top-0 right-0 w-64 h-64 rounded-full blur-3xl opacity-10 pointer-events-none transition-colors duration-1000"
              style={{ backgroundColor: isStandby ? '#00000000' : metrics.stateColor }}
           />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8 relative z-10">
              {/* Metric 1: LF/HF Ratio */}
              <div 
                  onClick={() => !isStandby && setActiveOverlay('RATIO')}
                  className={`p-4 rounded-xl border border-white/10 bg-white/5 flex flex-col justify-between cursor-pointer hover:bg-white/10 transition-all`}
              >
                    <div className="flex justify-between items-start mb-2">
                      <span className={`text-[9px] ${mode.muted} font-bold uppercase tracking-widest`}>LF/HF Ratio</span>
                      {!isStandby && <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                    </div>
                    <span className={`text-2xl font-bold tracking-tighter ${mode.text}`}>{isStandby ? '--' : metrics.lfHfRatio.toFixed(2)}</span>
                    <span className="text-[8px] text-slate-500">Target: {'>'} 1.5 (Resonance)</span>
              </div>

              {/* Metric 2: Dominant Freq */}
              <div 
                  onClick={() => !isStandby && setActiveOverlay('DOM')}
                  className={`p-4 rounded-xl border border-white/10 bg-white/5 flex flex-col justify-between cursor-pointer hover:bg-white/10 transition-all`}
              >
                    <div className="flex justify-between items-start mb-2">
                      <span className={`text-[9px] ${mode.muted} font-bold uppercase tracking-widest`}>Dominant Freq</span>
                      {!isStandby && <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className={`text-2xl font-bold tracking-tighter ${mode.text}`}>{isStandby ? '--' : metrics.dominantFreq.toFixed(3)}</span>
                      <span className="text-xs font-mono text-slate-500">Hz</span>
                    </div>
                    <span className="text-[8px] text-slate-500">Target: 0.10 Hz (Mayer)</span>
              </div>

              {/* Metric 3: Coherence Score */}
              <div 
                  onClick={() => !isStandby && setActiveOverlay('COH')}
                  className={`p-4 rounded-xl border border-white/10 bg-white/5 flex flex-col justify-between relative overflow-hidden cursor-pointer hover:bg-white/10 transition-all`}
              >
                    <div className="flex justify-between items-start mb-2 relative z-10">
                      <span className={`text-[9px] ${mode.muted} font-bold uppercase tracking-widest`}>Quality of Lock</span>
                      {!isStandby && <Info size={10} className="text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                    </div>
                    <div className="flex items-baseline gap-1 relative z-10">
                      <span className={`text-2xl font-bold tracking-tighter ${mode.text}`}>{isStandby ? '--' : metrics.coherenceScore.toFixed(1)}</span>
                      <span className="text-xs font-mono text-slate-500">%</span>
                    </div>
                    <div className={`h-1 w-full bg-slate-500/20 rounded-full mt-auto overflow-hidden`}>
                      <div 
                          className="h-full transition-all duration-700"
                          style={{ width: `${Math.min(100, metrics.coherenceScore)}%`, backgroundColor: metrics.stateColor }}
                      />
                    </div>
              </div>
          </div>

          {/* Voice / Interpretation */}
          <div className={`relative p-5 rounded-2xl border border-white/10 bg-white/5 flex gap-4 items-start mb-8`}>
                <div className={`p-2 rounded-full border ${mode.modalBorder} shrink-0`} style={{ backgroundColor: `${metrics.stateColor}10`, borderColor: `${metrics.stateColor}30` }}>
                  <Mic2 size={16} style={{ color: metrics.stateColor }} />
                </div>
                <div className="space-y-1">
                    <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Spectral Analyst</span>
                    <p className={`text-xs md:text-sm font-medium leading-relaxed ${mode.text} transition-all duration-300`}>
                      "{metrics.stateDescription}"
                    </p>
                </div>
          </div>

          {/* Internal Scan Visualizer */}
          <div className="border-t border-slate-500/10 pt-6">
            <div className="flex justify-between items-center mb-6">
              <div className="flex items-center gap-3">
                <Eye className="text-pink-400" size={18} />
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black`}>Spectral Scan</span>
              </div>
            </div>

            <div className="h-64 w-full relative overflow-hidden flex items-center justify-center">
                {!isStandby && visualizerData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={visualizerData} margin={{ top: 20, right: 20, bottom: 20, left: 10 }}>
                        <defs>
                            <linearGradient id="lfGradient" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#facc15" stopOpacity={0.1}/>
                                <stop offset="100%" stopColor="#facc15" stopOpacity={0.0}/>
                            </linearGradient>
                            <linearGradient id="hfGradient" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#2dd4bf" stopOpacity={0.1}/>
                                <stop offset="100%" stopColor="#2dd4bf" stopOpacity={0.0}/>
                            </linearGradient>
                        </defs>
                        <CartesianGrid stroke="#334155" strokeDasharray="3 3" opacity={0.2} />
                        <XAxis 
                          dataKey="f" 
                          type="number" 
                          domain={[0, 0.6]} 
                          ticks={[0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6]}
                          tick={{ fill: '#64748b', fontSize: 10 }}
                          tickFormatter={(val) => `${val.toFixed(1)}Hz`}
                          allowDataOverflow
                        />
                        <YAxis scale="log" domain={['auto', 'auto']} hide />
                        <Tooltip 
                          contentStyle={{ backgroundColor: isDarkMode ? '#0f172a' : '#fff', border: isDarkMode ? '1px solid #1e293b' : '1px solid #e2e8f0', borderRadius: '8px', fontSize: '9px' }}
                          itemStyle={{ color: '#22d3ee' }}
                          labelFormatter={(v) => `${v.toFixed(3)} Hz`}
                          formatter={(v: number) => [v.toFixed(5), 'Log Power']}
                        />
                        
                        {/* Visual Audit Zones */}
                        <ReferenceArea x1={0.04} x2={0.15} fill="url(#lfGradient)" strokeOpacity={0} label={{ value: "LF (Resonance)", position: 'insideTop', fill: '#facc15', fontSize: 9, dy: 10 }} />
                        <ReferenceArea x1={0.15} x2={0.40} fill="url(#hfGradient)" strokeOpacity={0} label={{ value: "HF (Vagal)", position: 'insideTop', fill: '#2dd4bf', fontSize: 9, dy: 10 }} />
                        
                        <ReferenceArea 
                          y1={0.0001} 
                          y2={Math.max(0.00011, metrics.noiseFloor)} 
                          fill="#94a3b8" 
                          fillOpacity={0.15} 
                          label={{ value: "Ignored Noise (0.1%)", position: 'insideBottomLeft', fill: '#64748b', fontSize: 9, dx: 10, dy: -5 }} 
                        />

                        <Area type="monotone" dataKey="pLog" stroke="#22d3ee" fill="#22d3ee" fillOpacity={0.2} strokeWidth={2} isAnimationActive={false} />
                        
                        {/* PHI MARKERS with LABELS */}
                        {recursion.fractalTargets.map((target, idx) => {
                           let label = "";
                           if (idx === 0) label = "Fund";
                           else label = `Φ^${idx}`;
                           
                           return (
                              <ReferenceLine 
                                key={idx} 
                                x={target} 
                                stroke={idx === 0 ? '#facc15' : phiColors[idx % phiColors.length]} 
                                strokeDasharray={idx === 0 ? "5 5" : "3 3"} 
                                strokeWidth={idx === 0 ? 2 : 1.5}
                                opacity={0.7}
                              >
                                 <Label 
                                   value={label} 
                                   position="top" 
                                   fill={idx === 0 ? '#facc15' : phiColors[idx % phiColors.length]} 
                                   fontSize={9} 
                                   fontWeight="bold"
                                 />
                              </ReferenceLine>
                           );
                        })}
                      </ComposedChart>
                    </ResponsiveContainer>
                ) : (
                    <div className="flex flex-col items-center justify-center opacity-40">
                         <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Waiting for Spectrum Data</span>
                    </div>
                )}
            </div>
            <div className={`mt-3 flex items-center justify-between text-[8px] ${mode.muted} uppercase tracking-widest font-bold`}>
              <div className="flex items-center gap-2">
                  <Sparkles size={10} />
                  <span>Goal: Harmonic Cascades aligning with Phi Markers</span>
              </div>
            </div>
          </div>
       </div>

    </ModuleWrapper>
  );
};
