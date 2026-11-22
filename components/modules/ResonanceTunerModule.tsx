
import React, { useState, useEffect, useRef } from 'react';
import { Scan, Wind, CheckCircle2, Radio, Volume2, VolumeX, Sliders, Square, RotateCcw, Info } from 'lucide-react';
import { useResonanceScan } from '../../hooks/useResonanceScan';
import { ModuleWrapper } from '../ModuleWrapper';
import { BellType } from '../../types';

interface Props {
  bpm: number;
  rrIntervals: number[];
  onLockFrequency: (freq: number) => void;
  // Audio Props
  audioConfig: {
    waveVolume: number;
    chimeVolume: number;
    inhalePitch: number;
    exhalePitch: number;
    noiseType: 'brown' | 'white';
    bellType: BellType;
  };
  setAudioConfig: React.Dispatch<React.SetStateAction<any>>;
  audioEnabled: boolean;
  toggleAudio: () => void;
  playChime: (pitch: number) => void;
  playOceanWave: (direction: 'In' | 'Out', duration: number) => void;
  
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

// Pacer Animation Component
const BreathingPacer = ({ freq, color }: { freq: number, color: string }) => {
  const duration = (60 / freq) * 1000;
  return (
    <div className="relative flex items-center justify-center w-32 h-32">
        <div 
            className="w-full h-full rounded-full border-4 animate-ping absolute opacity-20"
            style={{ 
                borderColor: color,
                animationDuration: `${duration}ms` 
            }} 
        />
        <div 
            className="w-16 h-16 rounded-full flex items-center justify-center backdrop-blur-sm transition-all duration-1000 border-2"
            style={{ 
                borderColor: color,
                backgroundColor: `${color}20`,
                animation: `breathe-${freq.toString().replace('.','-')} ${duration}ms infinite ease-in-out`
            }}
        >
            <span className="text-xl font-bold" style={{ color }}>{freq}</span>
        </div>
        <div className="absolute -bottom-6 text-[10px] font-mono uppercase tracking-widest" style={{ color }}>
            BPM Target
        </div>
        <style>{`
          @keyframes breathe-${freq.toString().replace('.','-')} {
            0%, 100% { transform: scale(0.8); opacity: 0.5; }
            50% { transform: scale(1.2); opacity: 1; }
          }
        `}</style>
    </div>
  );
};

export const ResonanceTunerModule: React.FC<Props> = ({
  bpm, rrIntervals, onLockFrequency, 
  audioConfig, setAudioConfig, audioEnabled, toggleAudio, playChime, playOceanWave,
  mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const { status, currentFreq, progress, results, bestFreq, startScan, stopScan, currentAmplitude } = useResonanceScan(bpm, rrIntervals);
  const [showSettings, setShowSettings] = useState(false);
  const [activeOverlay, setActiveOverlay] = useState<number | null>(null);

  // --- AUDIO LOOP FOR PACER ---
  useEffect(() => {
      if (status !== 'SCANNING' || !audioEnabled) return;

      const cycleSeconds = 60 / currentFreq;
      const phaseDuration = cycleSeconds / 2; // Equal Inhale/Exhale for Scan
      
      let timer: any;
      let phase: 'In' | 'Out' = 'In';

      const playPhase = () => {
          if (phase === 'In') {
              playChime(audioConfig.inhalePitch);
              playOceanWave('In', phaseDuration);
              phase = 'Out';
          } else {
              playChime(audioConfig.exhalePitch);
              playOceanWave('Out', phaseDuration);
              phase = 'In';
          }
          timer = setTimeout(playPhase, phaseDuration * 1000);
      };

      // Start immediately
      playPhase();

      return () => clearTimeout(timer);
  }, [status, currentFreq, audioEnabled, audioConfig, playChime, playOceanWave]);

  const getOverlayContent = () => {
      if (activeOverlay === null) return null;
      const result = results.find(r => r.frequency === activeOverlay);
      if (!result) return null;

      return {
          title: `${activeOverlay} BPM`,
          value: `${result.rsaAmplitude.toFixed(1)} BPM`,
          desc: "Respiratory Sinus Arrhythmia (RSA) Amplitude at this frequency.",
          insight: `At ${activeOverlay} breaths per minute, your heart rate swings by ${result.rsaAmplitude.toFixed(1)} BPM. Higher is better (Resonance).`,
          color: activeOverlay === bestFreq ? '#10b981' : '#f472b6'
      };
  };

  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Resonance Tuner" 
      subtitle="Frequency Calibration"
      icon={<Radio className="text-pink-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
          <div className="flex items-center gap-2">
              <span className={`text-[9px] font-bold uppercase tracking-widest ${status === 'SCANNING' ? 'text-pink-400 animate-pulse' : 'text-slate-500'}`}>
                  {status === 'SCANNING' ? `Scanning ${currentFreq} BPM` : status}
              </span>
          </div>
      }
      customControls={
            <div className="flex gap-2">
                <button 
                    onClick={(e) => { e.stopPropagation(); setShowSettings(!showSettings); }}
                    className={`p-1.5 rounded-full border ${mode.modalBorder} ${showSettings ? 'bg-pink-500 text-white' : 'text-slate-500 hover:text-slate-300'}`}
                >
                    <Sliders size={12} />
                </button>
                <button 
                    onClick={(e) => { e.stopPropagation(); toggleAudio(); }}
                    className={`p-1.5 rounded-full border ${mode.modalBorder} ${audioEnabled ? 'bg-pink-500 text-white' : 'text-slate-500 hover:text-slate-300'}`}
                >
                    {audioEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
                </button>
            </div>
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
                   <span className="text-3xl font-mono font-bold mb-3" style={{ color: overlay.color }}>{overlay.value}</span>
                   <p className="text-xs text-white leading-relaxed mb-2 max-w-[240px]">{overlay.desc}</p>
                   <div className="h-px w-10 bg-white/10 my-2" />
                   <p className="text-[9px] font-medium opacity-80 max-w-[200px]" style={{ color: overlay.color }}>{overlay.insight}</p>
                   <span className="absolute bottom-4 text-[8px] text-slate-600 uppercase tracking-widest">Tap to Close</span>
               </div>
           )}

          <div className="flex flex-col md:flex-row h-full gap-6 mt-2">
            
            {/* SECTION 1: THE PACER (Active Test) */}
            <div className={`flex-1 flex flex-col items-center justify-center py-6 rounded-xl border ${mode.modalBorder} bg-white/5 relative overflow-hidden`}>
                
                {showSettings && (
                    <div className="absolute inset-0 bg-black/90 z-20 p-4 flex flex-col gap-4 animate-in fade-in">
                        <div className="flex justify-between items-center text-pink-400">
                            <span className="text-[10px] font-bold uppercase tracking-widest">Audio Config</span>
                            <button onClick={() => setShowSettings(false)} className="text-[9px] hover:text-white">CLOSE</button>
                        </div>
                        <div>
                            <div className="flex justify-between text-[8px] text-slate-400 mb-1"><span>Wave Vol</span><span>{(audioConfig.waveVolume * 100).toFixed(0)}%</span></div>
                            <input type="range" min="0" max="1" step="0.1" value={audioConfig.waveVolume} onChange={e => setAudioConfig((p: any) => ({ ...p, waveVolume: parseFloat(e.target.value) }))} className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-pink-500" />
                        </div>
                        <div>
                            <div className="flex justify-between text-[8px] text-slate-400 mb-1"><span>Chime Vol</span><span>{(audioConfig.chimeVolume * 100).toFixed(0)}%</span></div>
                            <input type="range" min="0" max="1" step="0.1" value={audioConfig.chimeVolume} onChange={e => setAudioConfig((p: any) => ({ ...p, chimeVolume: parseFloat(e.target.value) }))} className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-pink-500" />
                        </div>
                        <div>
                            <div className="flex justify-between text-[8px] text-slate-400 mb-1"><span>In Pitch</span><span>{audioConfig.inhalePitch}Hz</span></div>
                            <input type="range" min="100" max="600" step="5" value={audioConfig.inhalePitch} onChange={e => setAudioConfig((p: any) => ({ ...p, inhalePitch: parseFloat(e.target.value) }))} className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-pink-500" />
                        </div>
                        <div>
                            <div className="flex justify-between text-[8px] text-slate-400 mb-1"><span>Out Pitch</span><span>{audioConfig.exhalePitch}Hz</span></div>
                            <input type="range" min="100" max="600" step="5" value={audioConfig.exhalePitch} onChange={e => setAudioConfig((p: any) => ({ ...p, exhalePitch: parseFloat(e.target.value) }))} className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-pink-500" />
                        </div>
                    </div>
                )}

                {status === 'SCANNING' ? (
                    <>
                        <BreathingPacer freq={currentFreq} color="#ec4899" />
                        <div className="mt-4 w-32 h-1 bg-slate-800 rounded-full overflow-hidden">
                            <div className="h-full bg-pink-500 transition-all duration-300" style={{ width: `${progress}%` }} />
                        </div>
                        {/* Live RSA Amplitude Feedback */}
                        {currentAmplitude > 0 && (
                            <div className="absolute top-2 right-2 flex flex-col items-end">
                                <span className="text-[9px] font-bold text-pink-400">RSA Delta</span>
                                <span className="text-xl font-mono font-bold text-white">{currentAmplitude.toFixed(0)}</span>
                            </div>
                        )}
                    </>
                ) : status === 'COMPLETE' && bestFreq ? (
                    <div className="flex flex-col items-center gap-4 animate-in fade-in slide-in-from-bottom-2">
                        <CheckCircle2 size={48} className="text-emerald-400" />
                        <div className="text-center">
                            <span className="block text-[10px] uppercase tracking-widest text-slate-500">Resonant Frequency</span>
                            <span className="block text-4xl font-black text-white">{bestFreq} BPM</span>
                            <span className="block text-[10px] text-slate-400 mt-1">{(60/bestFreq).toFixed(1)}s Cycle</span>
                        </div>
                        <button 
                            onClick={() => onLockFrequency(bestFreq)}
                            className="px-6 py-2 bg-emerald-500 hover:bg-emerald-400 text-black font-bold uppercase text-xs tracking-widest rounded-full transition-colors"
                        >
                            Lock System
                        </button>
                        <button 
                            onClick={startScan} 
                            className="text-[10px] text-slate-500 hover:text-white uppercase font-bold flex items-center gap-1"
                        >
                            <RotateCcw size={10} /> Retest
                        </button>
                    </div>
                ) : (
                    <div className="flex flex-col items-center gap-4 opacity-60">
                        <Scan size={48} className="text-pink-500/50" />
                        <div className="text-center max-w-[200px]">
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Calibration Required</p>
                            <p className="text-[9px] text-slate-500 leading-relaxed">
                                We will scan frequencies from 6.5 to 4.5 BPM to find your unique resonance point.
                            </p>
                        </div>
                        <button 
                            onClick={startScan}
                            className="px-6 py-2 border border-pink-500/50 text-pink-400 hover:bg-pink-500/10 font-bold uppercase text-xs tracking-widest rounded-full transition-colors"
                        >
                            Start Scan
                        </button>
                    </div>
                )}
            </div>

            {/* SECTION 2: RESULTS GRID */}
            <div className="flex-1 flex flex-col gap-2">
                <div className="flex items-center gap-2 mb-2 text-slate-500">
                    <Wind size={12} />
                    <span className="text-[9px] font-bold uppercase tracking-widest">Sweep Results</span>
                </div>
                
                {results.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center border border-dashed border-slate-800 rounded-xl bg-slate-900/50">
                        <span className="text-[9px] text-slate-600 font-mono">NO DATA RECORDED</span>
                    </div>
                ) : (
                    <div className="flex-1 flex flex-col gap-2">
                        {results.map((res, i) => (
                            <div 
                                key={i} 
                                onClick={() => setActiveOverlay(res.frequency)}
                                className={`flex items-center justify-between p-3 rounded-lg border transition-all cursor-pointer ${bestFreq === res.frequency && status === 'COMPLETE' ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-white/5 border-white/5 hover:bg-white/10'}`}
                            >
                                <div className="flex items-center gap-3">
                                    <div className={`w-2 h-2 rounded-full ${bestFreq === res.frequency && status === 'COMPLETE' ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                                    <span className="text-xs font-bold text-white font-mono">{res.frequency} BPM</span>
                                </div>
                                <div className="flex flex-col items-end">
                                    <span className={`text-[10px] font-bold uppercase tracking-wider ${bestFreq === res.frequency && status === 'COMPLETE' ? 'text-emerald-400' : 'text-slate-400'}`}>
                                        {res.rsaAmplitude.toFixed(1)} BPM
                                    </span>
                                    <div className="w-16 h-1 bg-slate-800 rounded-full overflow-hidden mt-1">
                                        <div 
                                            className={`h-full ${bestFreq === res.frequency && status === 'COMPLETE' ? 'bg-emerald-500' : 'bg-slate-500'}`} 
                                            style={{ width: `${Math.min(100, res.rsaAmplitude * 4)}%` }} 
                                        />
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

          </div>
      </div>
    </ModuleWrapper>
  );
};
