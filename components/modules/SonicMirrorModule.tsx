
import React, { useRef, useEffect, useState } from 'react';
import { Mic2, MicOff, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { VoiceMetrics } from '../../types';
import { VoiceAnalyzer } from '../../services/signalProcessing';

interface Props {
  mode: any; theme: any; isDarkMode: boolean;
  id: string; index: number; isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
  onAnalysis?: (metrics: VoiceMetrics) => void;
}

const safe = (n: number) => Number.isFinite(n) ? n : 0;

export const SonicMirrorModule: React.FC<Props> = ({
  mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered,
  onAnalysis
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onAnalysisRef = useRef(onAnalysis);
  onAnalysisRef.current = onAnalysis;

  const [isMicActive, setIsMicActive] = useState(false);
  const [pitch, setPitch] = useState(0);
  const [resonance, setResonance] = useState(0);
  const [activeOverlay, setActiveOverlay] = useState<'PITCH' | 'RES' | null>(null);

  const stopMic = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    analyserRef.current = null;
  };

  useEffect(() => {
    return () => {
      stopMic();
    };
  }, []);

  const toggleMic = async () => {
    if (isMicActive) {
      stopMic();
      setIsMicActive(false);
      setPitch(0);
      setResonance(0);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        source.connect(analyser);
        analyserRef.current = analyser;
        setIsMicActive(true);
      } catch (e) {
        console.error('Mic Error', e);
      }
    }
  };

  useEffect(() => {
    if (!isMicActive || isMinimized || isPowered === false) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx || !canvas || !analyserRef.current) return;

    let rafId = 0;
    let lastEmit = 0;
    const bufferLength = analyserRef.current.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    const timeDomain = new Float32Array(analyserRef.current.fftSize);

    const render = (perfNow: number) => {
      if (!analyserRef.current || !audioCtxRef.current) return;
      analyserRef.current.getByteFrequencyData(dataArray);

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const barWidth = (w / bufferLength) * 2.5;
      let x = 0;
      let maxVal = 0;
      let maxIndex = 0;

      for (let i = 0; i < bufferLength; i++) {
        const val = dataArray[i];
        if (val > maxVal) { maxVal = val; maxIndex = i; }
        const barHeight = val / 2;
        ctx.fillStyle = `rgb(${barHeight + 100}, 255, 100)`;
        ctx.fillRect(safe(x), safe(h - barHeight), safe(barWidth), safe(barHeight));
        x += barWidth + 1;
      }

      // Throttle React state + VoiceAnalyzer computation to 5Hz
      if (perfNow - lastEmit >= 200) {
        lastEmit = perfNow;
        analyserRef.current.getFloatTimeDomainData(timeDomain);
        const voice = VoiceAnalyzer.analyze(timeDomain, audioCtxRef.current.sampleRate);

        const nyquist = audioCtxRef.current.sampleRate / 2;
        const detectedFreq = maxIndex * (nyquist / bufferLength);
        setPitch(maxVal > 80 ? detectedFreq : 0);
        setResonance(voice.formantTuning);

        if (onAnalysisRef.current) {
          onAnalysisRef.current(voice);
        }
      }

      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [isMicActive, isMinimized, isPowered]);

  const getOverlayContent = () => {
      if (!activeOverlay) return null;
      if (activeOverlay === 'PITCH') return {
          title: "Fundamental Pitch",
          value: `${pitch.toFixed(0)} Hz`,
          desc: "The dominant frequency of your voice.",
          insight: "Lower frequencies (~100-130Hz) stimulate the vagus nerve.",
          color: "#22c55e"
      };
      if (activeOverlay === 'RES') return {
          title: "Resonance",
          value: `${resonance.toFixed(0)}%`,
          desc: "Harmonics-to-Noise Ratio (signal purity).",
          insight: "Higher purity indicates focused vocalization.",
          color: "#22c55e"
      };
      return null;
  };
  const overlay = getOverlayContent();

  return (
    <ModuleWrapper
      id={id} index={index} title="The Sonic Mirror" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={<button onClick={(e) => { e.stopPropagation(); toggleMic(); }} className="text-[9px] font-bold text-green-400 border border-green-500/50 px-2 py-1 rounded hover:bg-green-500/20">{isMicActive ? "MIC ON" : "ENABLE MIC"}</button>}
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

          <div className="flex justify-between items-center mb-4">
            <div className="flex items-center gap-3">
              <Mic2 className="text-green-400" size={18} />
              <div className="flex flex-col">
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>Sonic Mirror</span>
                <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>Vocal Entrainment</span>
              </div>
            </div>
          </div>

          <div className={`h-32 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden flex items-center justify-center mb-4`}>
              {isMicActive ? (
                  <canvas ref={canvasRef} width={300} height={100} className="w-full h-full block" />
              ) : (
                  <div className="text-slate-600 flex flex-col items-center gap-2">
                      <MicOff size={24} />
                      <span className="text-[9px] font-bold uppercase tracking-widest">Microphone Disabled</span>
                  </div>
              )}
          </div>

          <div className="grid grid-cols-2 gap-4">
              <div onClick={() => setActiveOverlay('PITCH')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Fund. Pitch</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-green-400`}>{pitch.toFixed(0)} Hz</span>
              </div>
              <div onClick={() => setActiveOverlay('RES')} className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} cursor-pointer hover:bg-white/5 transition-all`}>
                  <div className="flex justify-between items-center mb-1">
                      <span className={`text-[8px] font-bold uppercase tracking-widest ${mode.muted}`}>Resonance</span>
                      <Info size={10} className="text-slate-500 opacity-50" />
                  </div>
                  <span className={`text-xl font-mono font-bold text-green-400`}>{resonance.toFixed(0)}%</span>
              </div>
          </div>
      </div>
    </ModuleWrapper>
  );
};
