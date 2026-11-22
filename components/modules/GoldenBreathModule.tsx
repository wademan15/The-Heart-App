import React, { useState, useEffect, useRef } from 'react';
import { Fingerprint, ArrowUp, ArrowDown, Infinity, X, Wind } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  mode: any;
  theme: any;
  isDarkMode: boolean;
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

type BreathPhase = 'IDLE' | 'USER_INHALE' | 'INHALE' | 'EXHALE' | 'HOLD';
type Direction = 'UP' | 'DOWN';

const PHI = 1.61803398875;

// Helper to prevent Canvas crashes
const safe = (n: number) => Number.isFinite(n) ? n : 0;

export const GoldenBreathModule: React.FC<Props> = ({
  mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  // --- STATE ---
  const [phase, setPhase] = useState<BreathPhase>('IDLE');
  const [direction, setDirection] = useState<Direction>('DOWN');
  const [currentDuration, setCurrentDuration] = useState(0); 
  const [breathCount, setBreathCount] = useState(0); 
  
  // --- REFS ---
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscRef = useRef<{ osc: OscillatorNode, g: GainNode } | null>(null);
  
  // Physics Refs (for Loop)
  const stateRef = useRef({
      phase: 'IDLE' as BreathPhase,
      startTime: 0,
      duration: 0,
      direction: 'DOWN' as Direction,
      breathCount: 0
  });

  // Sync State to Refs
  useEffect(() => {
      stateRef.current.phase = phase;
      stateRef.current.direction = direction;
      // Duration and StartTime are managed by the loop mostly, but we sync back for UI
  }, [phase, direction]);

  // --- AUDIO ENGINE ---
  const initAudio = () => {
      if (audioCtxRef.current) return;
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioContextClass();
      audioCtxRef.current = ctx;

      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);

      const osc = ctx.createOscillator();
      osc.type = 'triangle'; // Softer, breath-like
      osc.frequency.value = 100;
      osc.connect(gain);
      osc.start();

      oscRef.current = { osc, g: gain };
  };

  const updateAudio = (progress: number, phase: BreathPhase) => {
      if (!oscRef.current || !audioCtxRef.current) return;
      const now = audioCtxRef.current.currentTime;
      const { osc, g } = oscRef.current;
      
      // Smooth audio transitions
      g.gain.cancelScheduledValues(now);
      osc.frequency.cancelScheduledValues(now);

      if (phase === 'USER_INHALE' || phase === 'INHALE') {
          // Rise: 100Hz -> 300Hz
          const targetFreq = 100 + (progress * 200);
          g.gain.setTargetAtTime(0.4, now, 0.1);
          osc.frequency.linearRampToValueAtTime(targetFreq, now + 0.1);
      } else if (phase === 'EXHALE') {
          // Fall: 300Hz -> 100Hz
          const targetFreq = 300 - (progress * 200);
          g.gain.setTargetAtTime(0.4, now, 0.1);
          osc.frequency.linearRampToValueAtTime(targetFreq, now + 0.1);
      } else {
          // Silence
          g.gain.setTargetAtTime(0, now, 0.2);
      }
  };

  const cleanupAudio = () => {
      if (oscRef.current) {
          oscRef.current.osc.stop();
          oscRef.current.osc.disconnect();
          oscRef.current = null;
      }
      if (audioCtxRef.current) {
          audioCtxRef.current.close();
          audioCtxRef.current = null;
      }
  };

  useEffect(() => {
      return () => cleanupAudio();
  }, []);

  // --- LOGIC CONTROL ---
  const handlePress = () => {
      if (phase !== 'IDLE') return;
      initAudio();
      if (audioCtxRef.current?.state === 'suspended') audioCtxRef.current.resume();
      
      const now = Date.now();
      setPhase('USER_INHALE');
      stateRef.current.startTime = now;
      stateRef.current.duration = 0; // Unknown yet
      stateRef.current.breathCount = 1;
      setBreathCount(1);
  };

  const handleRelease = () => {
      if (phase !== 'USER_INHALE') return;
      
      const now = Date.now();
      const dur = (now - stateRef.current.startTime) / 1000;
      const safeDur = Math.max(1.0, dur); // Min 1 second
      
      // Transition to Auto Exhale
      setPhase('EXHALE');
      stateRef.current.phase = 'EXHALE';
      stateRef.current.startTime = now;
      stateRef.current.duration = safeDur; // First exhale matches inhale
      setCurrentDuration(safeDur);
  };

  const stopSequence = () => {
      setPhase('IDLE');
      stateRef.current.phase = 'IDLE';
      setCurrentDuration(0);
      setBreathCount(0);
      cleanupAudio();
  };

  // --- PHYSICS LOOP ---
  useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      let frameId: number;

      const loop = () => {
          // 1. Setup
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
          const cx = w/2, cy = h/2;

          ctx.clearRect(0, 0, w, h);

          // 2. Logic Update
          const now = Date.now();
          const { phase: currPhase, startTime, duration, direction, breathCount } = stateRef.current;
          let elapsed = (now - startTime) / 1000;
          let progress = 0;

          if (currPhase === 'USER_INHALE') {
              // User controls duration
              progress = Math.min(1, elapsed / 10); // Visual cap at 10s for filling
              setCurrentDuration(elapsed);
          } else if (currPhase !== 'IDLE' && currPhase !== 'HOLD') {
              // Auto Sequence
              progress = Math.min(1, elapsed / duration);
              
              if (elapsed >= duration) {
                  // PHASE SWITCH
                  if (currPhase === 'INHALE') {
                      // Inhale -> Exhale (Same duration for symmetry within cycle)
                      setPhase('EXHALE');
                      stateRef.current.phase = 'EXHALE';
                      stateRef.current.startTime = now;
                      // Duration stays same for exhale
                  } else if (currPhase === 'EXHALE') {
                      // Exhale -> Next Inhale (Scaled)
                      // Scaling Logic: Down = Divide by Phi. Up = Multiply by Phi.
                      const nextDur = direction === 'DOWN' ? duration / PHI : duration * PHI;
                      
                      // Check Limits
                      if ((direction === 'DOWN' && nextDur < 1.0) || breathCount >= 5) {
                          // End Sequence
                          setPhase('IDLE');
                          stateRef.current.phase = 'IDLE';
                          setBreathCount(0);
                      } else {
                          setPhase('INHALE');
                          stateRef.current.phase = 'INHALE';
                          stateRef.current.startTime = now;
                          stateRef.current.duration = nextDur;
                          setCurrentDuration(nextDur);
                          setBreathCount(breathCount + 1);
                      }
                  }
              }
          }

          // Audio Sync
          updateAudio(progress, currPhase);

          // 3. Render Visuals
          const maxR = Math.min(w, h) * 0.35;
          let r = 0;
          let color = '#64748b'; // Idle Grey

          if (currPhase === 'IDLE') {
              r = maxR; // Static ring
              ctx.setLineDash([5, 5]);
          } else if (currPhase === 'USER_INHALE' || currPhase === 'INHALE') {
              r = progress * maxR;
              color = '#2dd4bf'; // Cyan
              ctx.setLineDash([]);
          } else if (currPhase === 'EXHALE') {
              r = (1 - progress) * maxR;
              color = '#f43f5e'; // Rose
              ctx.setLineDash([]);
          }

          // Base Circle
          ctx.beginPath();
          ctx.arc(cx, cy, safe(maxR), 0, Math.PI * 2);
          ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
          ctx.lineWidth = 1;
          ctx.stroke();

          // Active Circle
          if (currPhase !== 'IDLE') {
              ctx.beginPath();
              ctx.arc(cx, cy, safe(Math.max(2, r)), 0, Math.PI * 2);
              ctx.fillStyle = color;
              ctx.shadowColor = color;
              ctx.shadowBlur = 20;
              ctx.fill();
              
              // Core
              ctx.beginPath();
              ctx.arc(cx, cy, 4, 0, Math.PI * 2);
              ctx.fillStyle = '#fff';
              ctx.fill();
          }

          // Text Overlay
          if (currPhase !== 'IDLE') {
              ctx.fillStyle = isDarkMode ? '#fff' : '#0f172a';
              ctx.font = '24px monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              // Calculate Time Left
              const timeLeft = currPhase === 'USER_INHALE' ? elapsed : Math.max(0, duration - elapsed);
              ctx.fillText(timeLeft.toFixed(1) + 's', cx, cy);
              
              ctx.font = '10px monospace';
              ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)';
              ctx.fillText(currPhase.replace('_', ' '), cx, cy + 20);
          }

          frameId = requestAnimationFrame(loop);
      };

      frameId = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(frameId);
  }, [phase, direction, isDarkMode]); // Dependencies minimal to avoid re-binding loop too often

  return (
    <ModuleWrapper
      id={id} index={index} title="Golden Breath" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
        <div className="flex items-center gap-2">
            <span className={`text-[9px] font-bold uppercase tracking-widest ${phase === 'IDLE' ? 'text-slate-500' : 'text-white'}`}>
                {phase === 'IDLE' ? 'READY' : `BREATH ${breathCount}/5`}
            </span>
        </div>
      }
    >
      <div className="flex justify-between items-center mb-4">
        <div className="flex items-center gap-3">
          <Infinity style={{ color: direction === 'UP' ? '#f472b6' : '#2dd4bf' }} size={18} />
          <div className="flex flex-col">
            <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black`}>Golden Breath</span>
            <span className={`text-[8px] ${mode.muted} uppercase tracking-wider`}>Caduceus Protocol</span>
          </div>
        </div>
        
        {/* DIRECTION TOGGLE */}
        <div className="flex bg-black/20 rounded-lg p-0.5 border border-white/5">
            <button 
                onClick={() => setDirection('DOWN')}
                disabled={phase !== 'IDLE'}
                className={`flex items-center gap-1 px-3 py-1 rounded text-[9px] font-bold transition-all ${direction === 'DOWN' ? 'bg-teal-500 text-black' : 'text-slate-500 hover:text-white'}`}
            >
                <ArrowDown size={10} strokeWidth={3} />
                IMPLODE
            </button>
            <button 
                onClick={() => setDirection('UP')}
                disabled={phase !== 'IDLE'}
                className={`flex items-center gap-1 px-3 py-1 rounded text-[9px] font-bold transition-all ${direction === 'UP' ? 'bg-pink-500 text-white' : 'text-slate-500 hover:text-white'}`}
            >
                EXPAND
                <ArrowUp size={10} strokeWidth={3} />
            </button>
        </div>
      </div>

      {/* MAIN VISUALIZER */}
      <div className={`relative h-64 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-50'} rounded-xl border ${mode.modalBorder} overflow-hidden shadow-inner flex flex-col items-center justify-center`}>
          <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />
          
          {phase === 'IDLE' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none opacity-50">
                  <Fingerprint size={48} className="text-slate-500 mb-2" />
                  <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      Press & Hold to Inhale
                  </span>
              </div>
          )}
          
          {/* STOP BUTTON OVERLAY */}
          {phase !== 'IDLE' && phase !== 'USER_INHALE' && (
              <button 
                  onClick={stopSequence}
                  className="absolute bottom-4 right-4 p-2 rounded-full bg-slate-800 text-slate-400 hover:text-white border border-slate-700 z-10"
              >
                  <X size={16} />
              </button>
          )}
      </div>

      {/* CONTROL BUTTON */}
      <div className="mt-4">
          <button
            onMouseDown={handlePress}
            onMouseUp={handleRelease}
            onMouseLeave={handleRelease}
            onTouchStart={(e) => { e.preventDefault(); handlePress(); }}
            onTouchEnd={(e) => { e.preventDefault(); handleRelease(); }}
            disabled={phase !== 'IDLE' && phase !== 'USER_INHALE'}
            className={`
                w-full py-4 rounded-xl border font-bold uppercase tracking-[0.2em] text-xs transition-all duration-200
                flex items-center justify-center gap-3 shadow-lg select-none
                ${phase === 'IDLE' 
                    ? `bg-slate-800 border-slate-700 text-slate-300 hover:border-${direction === 'UP' ? 'pink' : 'teal'}-500 hover:text-white cursor-pointer active:scale-95` 
                    : phase === 'USER_INHALE'
                        ? `bg-${direction === 'UP' ? 'pink' : 'teal'}-500 text-black border-transparent scale-95`
                        : `bg-black/20 border-slate-800 text-slate-600 cursor-not-allowed`
                }
            `}
          >
              {phase === 'IDLE' ? (
                  <>
                    <Fingerprint size={16} />
                    HOLD TO INHALE
                  </>
              ) : phase === 'USER_INHALE' ? (
                  <>
                    <Wind size={16} className="animate-pulse" />
                    RECORDING BASELINE...
                  </>
              ) : (
                  <>
                    <div className="w-2 h-2 rounded-full bg-white animate-ping mr-2" />
                    SEQUENCE ACTIVE
                  </>
              )}
          </button>
      </div>

    </ModuleWrapper>
  );
};