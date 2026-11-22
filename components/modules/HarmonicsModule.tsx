
import React, { useState, useEffect, useRef } from 'react';
import { Music, Mic2, ChevronDown, Compass, BadgeCheck, Activity, Volume2, VolumeX, Info, Loader2 } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { HarmonicMetrics, TuningSystem } from '../../types';
import { HarmonicVisualizer } from '../HarmonicVisualizer';

interface Props {
  metrics: HarmonicMetrics;
  onSetTuningSystem: (system: TuningSystem) => void;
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

// --- AUDIO PHYSICS UTILS ---
const createReverbBuffer = (ctx: AudioContext, duration: number = 3.0, decay: number = 2.0) => {
    const rate = ctx.sampleRate;
    const length = rate * duration;
    const impulse = ctx.createBuffer(2, length, rate);
    const left = impulse.getChannelData(0);
    const right = impulse.getChannelData(1);

    for (let i = 0; i < length; i++) {
        const n = i / length;
        // Exponential decay noise for reverb tail
        const env = Math.pow(1 - n, decay);
        left[i] = (Math.random() * 2 - 1) * env;
        right[i] = (Math.random() * 2 - 1) * env;
    }
    return impulse;
};

export const HarmonicsModule: React.FC<Props> = ({
  metrics, onSetTuningSystem, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isAudioActive, setIsAudioActive] = useState(false);
  const [activeOverlay, setActiveOverlay] = useState<'RATIO' | 'CENTS' | 'CONSONANCE' | null>(null);
  
  // --- AUDIO ENGINE REFS (The Synth) ---
  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscRootRef = useRef<OscillatorNode | null>(null);
  const oscRootSubRef = useRef<OscillatorNode | null>(null); // Added for warmth/bass
  const oscHarmonicRef = useRef<OscillatorNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const reverbNodeRef = useRef<ConvolverNode | null>(null);

  const current = metrics.currentInterval;
  const isStandby = !current;
  
  // Consonance (0 to 1)
  const consonance = metrics.consonanceScore / 100;
  const isPerfect = consonance > 0.9;
  
  // Color logic
  const accentColor = isPerfect ? '#facc15' : consonance > 0.6 ? '#10b981' : '#22d3ee';

  // Tuning System Display Name
  const formatTuningName = (s: string) => s ? s.replace(/_/g, ' ').replace('12 TET', '12-TET').replace('19 EDO', '19-EDO') : '--';

  const handleSelection = (system: TuningSystem) => {
    onSetTuningSystem(system);
    setIsMenuOpen(false);
  };

  const toggleAudio = () => {
    if (isAudioActive) {
        // Shutdown Sequence
        if (gainNodeRef.current && audioCtxRef.current) {
            gainNodeRef.current.gain.setTargetAtTime(0, audioCtxRef.current.currentTime, 0.1);
        }
        setTimeout(() => {
            oscRootRef.current?.stop();
            oscRootSubRef.current?.stop();
            oscHarmonicRef.current?.stop();
            audioCtxRef.current?.close();
            audioCtxRef.current = null;
        }, 200);
        setIsAudioActive(false);
    } else {
        // Startup Sequence
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioContextClass();
        audioCtxRef.current = ctx;

        // 1. Master Output Gain
        const masterGain = ctx.createGain();
        masterGain.gain.value = 0; // Start silent
        masterGain.connect(ctx.destination);
        gainNodeRef.current = masterGain;

        // 2. Reverb (Space)
        const reverb = ctx.createConvolver();
        reverb.buffer = createReverbBuffer(ctx, 3.5, 2.5); // 3.5s Hall Reverb
        // Create a wet/dry mix. 
        const reverbGain = ctx.createGain();
        reverbGain.gain.value = 0.4; // 40% Wet
        reverb.connect(reverbGain);
        reverbGain.connect(masterGain);

        // 3. Oscillators
        const t = ctx.currentTime;

        // Voice 1: Root Fundamental (Triangle for body)
        const osc1 = ctx.createOscillator(); 
        osc1.type = 'triangle';
        osc1.frequency.value = 200; 

        // Voice 2: Root Sub-Octave (Sine for foundation/warmth)
        const osc1Sub = ctx.createOscillator();
        osc1Sub.type = 'sine';
        osc1Sub.frequency.value = 100;

        // Voice 3: Harmonic Interval (Sine for purity/glassy top end)
        const osc2 = ctx.createOscillator(); 
        osc2.type = 'sine'; 
        osc2.frequency.value = 300;

        // Connect Oscillators -> Master & Reverb
        // We use individual gains to balance the timbre
        const g1 = ctx.createGain(); g1.gain.value = 0.3;
        const g1Sub = ctx.createGain(); g1Sub.gain.value = 0.4;
        const g2 = ctx.createGain(); g2.gain.value = 0.25;

        osc1.connect(g1);
        osc1Sub.connect(g1Sub);
        osc2.connect(g2);

        // Connect voices to both Dry (Master) and Wet (Reverb) paths
        [g1, g1Sub, g2].forEach(g => {
            g.connect(masterGain); // Dry
            g.connect(reverb);     // Wet
        });

        osc1.start(t);
        osc1Sub.start(t);
        osc2.start(t);

        oscRootRef.current = osc1;
        oscRootSubRef.current = osc1Sub;
        oscHarmonicRef.current = osc2;
        reverbNodeRef.current = reverb;

        // Fade In Master
        masterGain.gain.setTargetAtTime(0.5, t, 1.0); // Slow fade in
        
        setIsAudioActive(true);
    }
  };

  // --- AUDIO UPDATE LOOP ---
  useEffect(() => {
      if (!isAudioActive || !audioCtxRef.current || !oscRootRef.current || !oscHarmonicRef.current || !oscRootSubRef.current) return;

      const ctx = audioCtxRef.current;
      const t = ctx.currentTime;
      
      const OCTAVE_SHIFT = 256;
      
      const baseHz = Math.max(0.5, metrics.currentInterval?.baseHz || 1.0);
      const ratio = Math.max(1.0, metrics.currentInterval?.ratio || 1.0); // Safety clamp

      const targetRootFreq = baseHz * OCTAVE_SHIFT;
      const targetHarmonicFreq = targetRootFreq * ratio;

      oscRootRef.current.frequency.setTargetAtTime(targetRootFreq, t, 0.2);
      oscRootSubRef.current.frequency.setTargetAtTime(targetRootFreq * 0.5, t, 0.2); 
      oscHarmonicRef.current.frequency.setTargetAtTime(targetHarmonicFreq, t, 0.2);
      
  }, [metrics.currentInterval?.baseHz, metrics.currentInterval?.ratio, isAudioActive]);

  useEffect(() => {
      return () => {
          if (audioCtxRef.current) {
              audioCtxRef.current.close();
          }
      };
  }, []);

  const getOverlayContent = () => {
      if (!activeOverlay || !current) return null;
      
      if (activeOverlay === 'RATIO') {
          return {
              title: "Harmonic Ratio",
              value: `${current.ratio.toFixed(4)} : 1`,
              desc: "The frequency relationship between two consecutive heartbeats.",
              insight: isPerfect 
                  ? "Perfect Integer Ratio. Your heart is beating in Just Intonation." 
                  : "Complex Ratio. Your rhythm is dissonant or transitioning.",
              color: accentColor
          };
      }
      if (activeOverlay === 'CENTS') {
          return {
              title: "Cents Deviation",
              value: `${current.cents.toFixed(1)} ¢`,
              desc: "The micro-tuning error from a perfect musical interval.",
              insight: Math.abs(current.cents) < 10 
                  ? "Highly Tuned. Less than 10 cents deviation is considered 'In Tune' by musical standards."
                  : "Detuned. Significant drift from harmonic alignment.",
              color: Math.abs(current.cents) < 10 ? '#facc15' : '#64748b'
          };
      }
      if (activeOverlay === 'CONSONANCE') {
          return {
              title: "Consonance Score",
              value: `${metrics.consonanceScore.toFixed(0)}%`,
              desc: "A composite measure of harmonic stability and purity.",
              insight: metrics.consonanceScore > 80 
                  ? "Resonant State. Biological harmonics are constructive." 
                  : "Dissonant State. Harmonics are interfering destructively.",
              color: accentColor
          };
      }
      return null;
  };

  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Bio-Harmonics" 
      subtitle="Phase-Interferometry"
      icon={<Music style={{ color: accentColor }} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      customControls={
        <button
            onClick={(e) => {
                e.stopPropagation();
                toggleAudio();
            }}
            className={`flex items-center justify-center w-6 h-6 rounded-full border border-white/10 transition-all duration-300 ${isAudioActive ? 'bg-emerald-500 text-white border-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.4)]' : `${mode.muted} hover:${mode.text} hover:bg-slate-800`}`}
            title={isAudioActive ? "Mute Sonification" : "Enable Audio Feedback"}
        >
            {isAudioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
        </button>
      }
      headerContent={
         <div className="flex items-center gap-2">
             <div className="relative">
                 <button 
                    onClick={() => setIsMenuOpen(!isMenuOpen)}
                    className={`flex items-center gap-1 text-[8px] font-bold uppercase tracking-widest ${mode.muted} hover:${mode.text} transition-colors border border-white/10 rounded-full px-2 py-0.5`}
                 >
                     {formatTuningName(metrics.tuningSystem)}
                     <ChevronDown size={8} className={`transition-transform duration-200 ${isMenuOpen ? 'rotate-180' : ''}`} />
                 </button>
                 
                 {isMenuOpen && (
                   <>
                     <div className="fixed inset-0 z-40" onClick={() => setIsMenuOpen(false)} />
                     <div className="absolute right-0 top-full mt-2 w-48 bg-slate-900 border border-slate-700 rounded-xl shadow-xl overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-200 flex flex-col p-1">
                         <span className="text-[7px] font-bold uppercase tracking-widest text-slate-500 px-3 py-2 border-b border-slate-800">Historical & Pure</span>
                         <button onClick={() => handleSelection('JUST_INTONATION')} className="text-left px-3 py-2 text-[9px] font-bold text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors">Just Intonation (Pure)</button>
                         <button onClick={() => handleSelection('PYTHAGOREAN')} className="text-left px-3 py-2 text-[9px] font-bold text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors">Pythagorean (5ths)</button>
                         <button onClick={() => handleSelection('MEANTONE')} className="text-left px-3 py-2 text-[9px] font-bold text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors">Meantone (1/4 Comma)</button>
                         
                         <span className="text-[7px] font-bold uppercase tracking-widest text-slate-500 px-3 py-2 border-b border-slate-800 mt-1">Tempered</span>
                         <button onClick={() => handleSelection('WELL_TEMPERED')} className="text-left px-3 py-2 text-[9px] font-bold text-yellow-400 hover:bg-slate-800 rounded-lg transition-colors">Werckmeister III (Well)</button>
                         <button onClick={() => handleSelection('12_TET')} className="text-left px-3 py-2 text-[9px] font-bold text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors">12-TET (Modern)</button>
                         
                         <span className="text-[7px] font-bold uppercase tracking-widest text-slate-500 px-3 py-2 border-b border-slate-800 mt-1">Microtonal</span>
                         <button onClick={() => handleSelection('19_EDO')} className="text-left px-3 py-2 text-[9px] font-bold text-cyan-400 hover:bg-slate-800 rounded-lg transition-colors">19-EDO (Microtonal)</button>
                     </div>
                   </>
                 )}
             </div>
         </div>
      }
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

          <div className={`relative w-full h-[280px] rounded-2xl border border-white/10 bg-transparent overflow-hidden shadow-inner flex items-center justify-center group`}>
               
               {isStandby && (
                   <div className="absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none opacity-60">
                       <Loader2 size={32} className="text-slate-500 animate-spin mb-3" />
                       <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Waiting for Interval...</span>
                   </div>
               )}

               {!isStandby && (
                   <div className={`absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 text-[120px] font-black opacity-5 pointer-events-none select-none ${mode.text}`}>
                       {metrics.rootNote}
                   </div>
               )}

               <div className="absolute inset-0 z-10">
                   <HarmonicVisualizer 
                      ratio={current?.ratio || 1.0} 
                      consonance={consonance} 
                      isDarkMode={isDarkMode} 
                   />
               </div>

               {isPerfect && (
                   <div className="absolute top-4 right-4 z-20 flex items-center gap-2 animate-in fade-in zoom-in duration-500">
                       <div className="bg-yellow-500/10 border border-yellow-500/40 text-yellow-500 px-3 py-1 rounded-full flex items-center gap-1.5 shadow-[0_0_15px_rgba(250,204,21,0.2)]">
                           <BadgeCheck size={10} />
                           <span className="text-[8px] font-bold uppercase tracking-widest">Perfect Tuning</span>
                       </div>
                   </div>
               )}

               <div 
                  className="absolute bottom-4 left-4 z-20 space-y-1 cursor-pointer group/ratio"
                  onClick={() => !isStandby && setActiveOverlay('RATIO')}
               >
                   <div className="flex items-center gap-2">
                       <Compass size={12} className={mode.muted} />
                       <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Current Ratio</span>
                       {!isStandby && <Info size={8} className="opacity-0 group-hover/ratio:opacity-100 text-slate-500 transition-opacity" />}
                   </div>
                   <div className="flex items-baseline gap-2">
                       <span className={`text-2xl font-mono font-bold ${mode.text} tracking-tighter`}>
                           {current?.ratio.toFixed(4) || '--'}
                       </span>
                       <span className={`text-[10px] font-bold uppercase tracking-widest ${isPerfect ? 'text-yellow-500' : 'text-cyan-500'}`}>
                           {current?.name || ''}
                       </span>
                   </div>
                   <div 
                      className="text-[8px] font-mono text-slate-500 hover:text-white transition-colors cursor-pointer"
                      onClick={(e) => { e.stopPropagation(); !isStandby && setActiveOverlay('CENTS'); }}
                   >
                       Dev: {current?.cents.toFixed(1) || 0} cents
                   </div>
               </div>

               <div 
                  className="absolute bottom-4 right-4 z-20 text-right cursor-pointer group/score"
                  onClick={() => !isStandby && setActiveOverlay('CONSONANCE')}
               >
                    <div className="flex items-center justify-end gap-1">
                        <Info size={8} className="opacity-0 group-hover/score:opacity-100 text-slate-500 transition-opacity" />
                        <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted} block mb-1`}>Signal Purity</span>
                    </div>
                    <span className={`text-xl font-bold font-mono`} style={{ color: accentColor }}>
                        {metrics.consonanceScore.toFixed(0)}%
                    </span>
               </div>

          </div>
      </div>

    </ModuleWrapper>
  );
};
