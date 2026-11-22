
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Wind, Play, Square, Sliders, Volume2, VolumeX, Minimize2, Fingerprint, Infinity, ArrowUp, ArrowDown, MousePointer2, ChevronRight, Edit3, Trash2, Plus, Grid, Save } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { BreathPhase, BellType, BreathBlock, BreathType } from '../../types';

interface Props {
  pacerState: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  breathConfig: {
    inhale: number;
    holdIn: number;
    exhale: number;
    holdOut: number;
  };
  setBreathConfig: React.Dispatch<React.SetStateAction<{
    inhale: number;
    holdIn: number;
    exhale: number;
    holdOut: number;
  }>>;
  audioConfig: {
    waveVolume: number;
    chimeVolume: number;
    inhalePitch: number;
    exhalePitch: number;
    noiseType: 'brown' | 'white';
    bellType: BellType;
  };
  setAudioConfig: React.Dispatch<React.SetStateAction<{
    waveVolume: number;
    chimeVolume: number;
    inhalePitch: number;
    exhalePitch: number;
    noiseType: 'brown' | 'white';
    bellType: BellType;
  }>>;
  isPacerRunning: boolean;
  togglePacer: () => void;
  audioEnabled: boolean;
  toggleAudio: () => void;
  showAudioSettings: boolean;
  setShowAudioSettings: (show: boolean) => void;
  isPacerDocked: boolean;
  setIsPacerDocked: (docked: boolean) => void;
  startGoldenSequence: (baseDuration: number, direction: 'UP' | 'DOWN') => void;
  stopPacer: () => void;
  theme: any;
  mode: any;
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

type PacerMode = 'STANDARD' | 'CADUCEUS' | 'COMPOSER';
type GoldenPhase = 'IDLE' | 'INHALE' | 'EXHALE' | 'HOLD';

// Physics Constant
const PHI = 1.61803398875;
const safe = (n: number) => Number.isFinite(n) ? n : 0;

// COMPOSER CONSTANTS
const PX_PER_SEC = 20; // Compressed for side panel
const TRACK_HEIGHT = 120;
const LANE_HEIGHT = TRACK_HEIGHT / 4;

export const BreathPacerModule: React.FC<Props> = ({
  pacerState, breathConfig, setBreathConfig, audioConfig, setAudioConfig,
  isPacerRunning, togglePacer, audioEnabled, toggleAudio,
  showAudioSettings, setShowAudioSettings, isPacerDocked, setIsPacerDocked,
  stopPacer,
  theme, mode, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  
  const [pacerMode, setPacerMode] = useState<PacerMode>('STANDARD');
  
  // --- GOLDEN BREATH STATE (Local Physics Engine) ---
  const [goldenPhase, setGoldenPhase] = useState<GoldenPhase>('IDLE');
  const [isLooping, setIsLooping] = useState(false);
  const [startFib, setStartFib] = useState(21);
  const [isFreestyling, setIsFreestyling] = useState(false);
  
  // --- COMPOSER STATE ---
  const [blocks, setBlocks] = useState<BreathBlock[]>([
      { id: '1', type: 'INHALE', startTime: 0, duration: 4 },
      { id: '2', type: 'HOLD_FULL', startTime: 4, duration: 4 },
      { id: '3', type: 'EXHALE', startTime: 8, duration: 4 },
      { id: '4', type: 'HOLD_EMPTY', startTime: 12, duration: 4 }
  ]);
  const [selectedTool, setSelectedTool] = useState<'DRAW' | 'DELETE'>('DRAW');
  const [selectedType, setSelectedType] = useState<BreathType>('INHALE');
  const [composerDuration, setComposerDuration] = useState(20);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [composerTime, setComposerTime] = useState(0);

  // Refs for Physics Loop
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const breathOscRef = useRef<{ osc: OscillatorNode, g: GainNode } | null>(null);
  
  const stateRef = useRef({
      phase: 'IDLE' as GoldenPhase,
      startTime: 0,
      duration: 0,
      freestyleStart: 0,
      elapsed: 0,
      composerStartTime: 0 // For composer playback sync
  });

  // Stabilize frequently changing props/state in refs to prevent rAF teardown
  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;
  const audioConfigRef = useRef(audioConfig);
  audioConfigRef.current = audioConfig;
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const isLoopingRef = useRef(isLooping);
  isLoopingRef.current = isLooping;
  const isFreestylingRef = useRef(isFreestyling);
  isFreestylingRef.current = isFreestyling;
  const startFibRef = useRef(startFib);
  startFibRef.current = startFib;
  const isDarkModeRef = useRef(isDarkMode);
  isDarkModeRef.current = isDarkMode;

  // Sync State to Refs for Animation Loop
  useEffect(() => {
      stateRef.current.phase = goldenPhase;
  }, [goldenPhase]);

  // --- AUDIO ENGINE (Shepard Tone) ---
  const initAudio = useCallback(() => {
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

      breathOscRef.current = { osc, g: gain };
  }, []);

  const updateAudio = useCallback((progress: number, phase: GoldenPhase | BreathPhase | BreathType, _duration: number) => {
      if (!breathOscRef.current || !audioCtxRef.current || !audioEnabled) return;
      const now = audioCtxRef.current.currentTime;
      const { osc, g } = breathOscRef.current;
      
      // Smooth transitions
      g.gain.cancelScheduledValues(now);
      osc.frequency.cancelScheduledValues(now);

      const vol = audioConfigRef.current.waveVolume * 0.6; // Scale by master setting

      if (phase === 'INHALE' || phase === 'Inhale') {
          // Rise: 100Hz -> 400Hz
          const targetFreq = 100 + (progress * 300);
          g.gain.setTargetAtTime(vol, now, 0.1);
          osc.frequency.linearRampToValueAtTime(targetFreq, now + 0.1);
      } else if (phase === 'EXHALE' || phase === 'Exhale') {
          // Fall: 400Hz -> 100Hz
          const targetFreq = 400 - (progress * 300);
          g.gain.setTargetAtTime(vol, now, 0.1);
          osc.frequency.linearRampToValueAtTime(targetFreq, now + 0.1);
      } else if (phase === 'HOLD' || phase === 'Hold (Full)' || phase === 'Hold (Empty)' || phase === 'HOLD_FULL' || phase === 'HOLD_EMPTY') {
          // Silence for the Void
          g.gain.setTargetAtTime(0, now, 0.5);
      } else {
          g.gain.setTargetAtTime(0, now, 0.1);
      }
  }, [audioEnabled]);

  const cleanupAudio = useCallback(() => {
      if (breathOscRef.current) {
          try {
            breathOscRef.current.osc.stop();
            breathOscRef.current.osc.disconnect();
          } catch(e) {}
          breathOscRef.current = null;
      }
      if (audioCtxRef.current) {
          audioCtxRef.current.close().catch(() => {});
          audioCtxRef.current = null;
      }
  }, []);

  // Ensure AudioContext is always closed on unmount
  useEffect(() => {
      return () => cleanupAudio();
  }, [cleanupAudio]);

  // --- LOGIC CONTROL ---
  const startFibBreath = (startVal: number) => {
      if (audioEnabled) {
          initAudio();
          if (audioCtxRef.current?.state === 'suspended') audioCtxRef.current.resume();
      }

      const now = Date.now();
      setGoldenPhase('INHALE');
      stateRef.current.phase = 'INHALE';
      stateRef.current.startTime = now;
      stateRef.current.duration = startVal;
      setIsFreestyling(false);
  };

  const startFreestyleHold = () => {
      if (audioEnabled) {
          initAudio();
          if (audioCtxRef.current?.state === 'suspended') audioCtxRef.current.resume();
      }
      
      const now = Date.now();
      setIsFreestyling(true);
      setGoldenPhase('INHALE');
      stateRef.current.phase = 'INHALE';
      stateRef.current.freestyleStart = now;
      stateRef.current.duration = 0; // Unknown
  };

  const releaseFreestyleHold = () => {
      if (goldenPhase !== 'INHALE' || !isFreestyling) return;

      const now = Date.now();
      const dur = (now - stateRef.current.freestyleStart) / 1000;
      const safeDur = Math.max(1.0, dur);
      
      setIsFreestyling(false);
      setGoldenPhase('EXHALE');
      stateRef.current.phase = 'EXHALE';
      stateRef.current.startTime = now;
      stateRef.current.duration = safeDur;
  };

  const stopSequence = () => {
      setGoldenPhase('IDLE');
      stateRef.current.phase = 'IDLE';
      setIsFreestyling(false);
      cleanupAudio();
  };
  
  // --- COMPOSER LOGIC ---
  const handleGridClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (selectedTool === 'DELETE') return;
    
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left + (scrollRef.current?.scrollLeft || 0);
    const time = Math.floor(x / PX_PER_SEC); 
    
    const collision = blocks.find(b => b.startTime === time); 
    if (collision) return;

    const newBlock: BreathBlock = {
      id: Date.now().toString(),
      type: selectedType,
      startTime: time,
      duration: 2
    };
    
    const newBlocks = [...blocks, newBlock].sort((a,b) => a.startTime - b.startTime);
    setBlocks(newBlocks);
    setComposerDuration(Math.max(20, Math.max(...newBlocks.map(b => b.startTime + b.duration)) + 2));
  };

  const handleBlockClick = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (selectedTool === 'DELETE') {
      setBlocks(prev => prev.filter(b => b.id !== id));
    }
  };

  const getComposerColor = (type: BreathType) => {
    switch(type) {
      case 'INHALE': return '#22d3ee';
      case 'HOLD_FULL': return '#facc15';
      case 'EXHALE': return '#10b981';
      case 'HOLD_EMPTY': return '#a855f7';
    }
  };

  const getComposerY = (type: BreathType) => {
    switch(type) {
      case 'INHALE': return 0;
      case 'HOLD_FULL': return LANE_HEIGHT;
      case 'EXHALE': return LANE_HEIGHT * 2;
      case 'HOLD_EMPTY': return LANE_HEIGHT * 3;
    }
  };

  const loadComposerPreset = (preset: 'BOX' | '478') => {
    let newBlocks: BreathBlock[] = [];
    let t = 0;
    if (preset === 'BOX') {
        for(let i=0; i<2; i++) { // 2 cycles for demo
            newBlocks.push({ id: `b${t}`, type: 'INHALE', startTime: t, duration: 4 }); t+=4;
            newBlocks.push({ id: `b${t}`, type: 'HOLD_FULL', startTime: t, duration: 4 }); t+=4;
            newBlocks.push({ id: `b${t}`, type: 'EXHALE', startTime: t, duration: 4 }); t+=4;
            newBlocks.push({ id: `b${t}`, type: 'HOLD_EMPTY', startTime: t, duration: 4 }); t+=4;
        }
    } else {
        for(let i=0; i<2; i++) {
            newBlocks.push({ id: `b${t}`, type: 'INHALE', startTime: t, duration: 4 }); t+=4;
            newBlocks.push({ id: `b${t}`, type: 'HOLD_FULL', startTime: t, duration: 7 }); t+=7;
            newBlocks.push({ id: `b${t}`, type: 'EXHALE', startTime: t, duration: 8 }); t+=8;
        }
    }
    setBlocks(newBlocks);
    setComposerDuration(t + 4);
  };

  // --- PACER LOOP (Refactored to handle Composer & Caduceus without resetting on pacerState ticks) ---
  const isCaduceusActive = pacerMode === 'CADUCEUS' && goldenPhase !== 'IDLE';

  useEffect(() => {
      const shouldRun = isPacerRunning || isCaduceusActive;
      if (!shouldRun) {
          if (audioCtxRef.current) cleanupAudio();
          return;
      }

      if (audioEnabled && !audioCtxRef.current) {
          initAudio();
      } else if (!audioEnabled && audioCtxRef.current) {
          cleanupAudio();
      }

      if (pacerMode === 'COMPOSER') {
          stateRef.current.composerStartTime = Date.now();
      }
      
      let frameId: number;
      let lastComposerSync = 0;

      const loop = () => {
          const now = Date.now();
          
          if (pacerMode === 'COMPOSER') {
              const currBlocks = blocksRef.current;
              const elapsed = (now - stateRef.current.composerStartTime) / 1000;
              const loopDuration = currBlocks.length > 0
                  ? Math.max(...currBlocks.map(b => b.startTime + b.duration)) || 10
                  : 10;
              const time = elapsed % loopDuration;

              if (now - lastComposerSync >= 50) {
                  lastComposerSync = now;
                  setComposerTime(time);
              }

              const activeBlock = currBlocks.find(b => time >= b.startTime && time < b.startTime + b.duration);
              if (activeBlock) {
                  const progress = (time - activeBlock.startTime) / activeBlock.duration;
                  updateAudio(progress, activeBlock.type, activeBlock.duration);
              } else {
                  updateAudio(0, 'IDLE', 0);
              }

          } else if (pacerMode === 'CADUCEUS') {
              const { phase: currPhase, startTime, duration, freestyleStart } = stateRef.current;
              let elapsed = 0;
              let progress = 0;

              if (isFreestylingRef.current && currPhase === 'INHALE') {
                  elapsed = (now - freestyleStart) / 1000;
                  progress = Math.min(1, elapsed / 10);
                  stateRef.current.duration = elapsed;
              } else if (currPhase !== 'IDLE') {
                  elapsed = (now - startTime) / 1000;
                  const safeDur = duration > 0 ? duration : 1;
                  progress = Math.min(1, elapsed / safeDur);

                  if (elapsed >= safeDur) {
                      if (currPhase === 'INHALE') {
                          stateRef.current.phase = 'EXHALE';
                          stateRef.current.startTime = now;
                          setGoldenPhase('EXHALE');
                      } else if (currPhase === 'EXHALE') {
                          const nextDur = duration / PHI;
                          if (nextDur < 1.0) {
                              stateRef.current.phase = 'HOLD';
                              stateRef.current.startTime = now;
                              stateRef.current.duration = 3.0;
                              setGoldenPhase('HOLD');
                          } else {
                              stateRef.current.phase = 'INHALE';
                              stateRef.current.startTime = now;
                              stateRef.current.duration = nextDur;
                              setGoldenPhase('INHALE');
                          }
                      } else if (currPhase === 'HOLD') {
                          if (isLoopingRef.current && !isFreestylingRef.current) {
                              stateRef.current.phase = 'INHALE';
                              stateRef.current.startTime = now;
                              stateRef.current.duration = startFibRef.current;
                              setGoldenPhase('INHALE');
                          } else {
                              stateRef.current.phase = 'IDLE';
                              setGoldenPhase('IDLE');
                              cleanupAudio();
                          }
                      }
                  }
              }
              stateRef.current.elapsed = elapsed;
              updateAudio(progress, stateRef.current.phase, stateRef.current.duration);
              renderCaduceus(progress, stateRef.current.phase, elapsed);
          } else {
              const ps = pacerStateRef.current;
              updateAudio(ps.progress, ps.phase, ps.timeLeft);
          }

          frameId = requestAnimationFrame(loop);
      };

      frameId = requestAnimationFrame(loop);
      return () => {
          cancelAnimationFrame(frameId);
      };
  }, [isPacerRunning, isCaduceusActive, pacerMode, audioEnabled, initAudio, updateAudio, cleanupAudio]);

  // CADUCEUS RENDERER (Moved out of effect for cleanliness)
  const renderCaduceus = (progress: number, currPhase: GoldenPhase, elapsed: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const parent = canvas.parentElement;
      const dpr = window.devicePixelRatio || 1;
      if (parent) {
          const targetW = Math.round(parent.clientWidth * dpr);
          const targetH = Math.round(parent.clientHeight * dpr);
          if (targetW > 0 && targetH > 0 && (canvas.width !== targetW || canvas.height !== targetH)) {
              canvas.width = targetW;
              canvas.height = targetH;
              ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          }
      }
      const w = safe(canvas.width / dpr);
      const h = safe(canvas.height / dpr);
      const cx = w / 2, cy = h / 2;

      ctx.clearRect(0, 0, w, h);
      
      const maxR = Math.min(w, h) / 3;
      const dark = isDarkModeRef.current;
      
      ctx.beginPath();
      ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      if (currPhase !== 'IDLE') {
          let r = 0;
          let color = '#fff';
          
          if (currPhase === 'INHALE') {
              r = progress * maxR;
              color = '#2dd4bf';
          } else if (currPhase === 'EXHALE') {
              r = (1 - progress) * maxR;
              color = '#fb7185';
          } else if (currPhase === 'HOLD') {
              r = 5 + (Math.random() * 5);
              color = '#facc15';
          }

          ctx.beginPath();
          ctx.arc(cx, cy, safe(r), 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.shadowBlur = 30;
          ctx.shadowColor = color;
          ctx.fill();

          ctx.fillStyle = dark ? '#fff' : '#0f172a';
          ctx.textAlign = 'center';
          ctx.font = '24px monospace';
          const label = currPhase === 'HOLD' ? "STILL POINT" : currPhase;
          ctx.fillText(label, cx, cy);
          
          ctx.font = '12px monospace';
          ctx.fillStyle = dark ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)';
          if (currPhase !== 'HOLD') {
              ctx.fillText(`${elapsed.toFixed(1)}s / ${stateRef.current.duration.toFixed(1)}s`, cx, cy + 30);
          }
      } 
  };


  // --- VISUAL SCALE CALCULATION ---
  // If in Composer mode, we need to calculate the cycle scale from the composer time
  let displayPhase = pacerState.phase;
  let displayTimeLeft = pacerState.timeLeft;
  let displayProgress = pacerState.progress;

  if (pacerMode === 'COMPOSER' && isPacerRunning) {
      const activeBlock = blocks.find(b => composerTime >= b.startTime && composerTime < b.startTime + b.duration);
      if (activeBlock) {
          if (activeBlock.type === 'INHALE') displayPhase = 'Inhale';
          else if (activeBlock.type === 'EXHALE') displayPhase = 'Exhale';
          else if (activeBlock.type === 'HOLD_FULL') displayPhase = 'Hold (Full)';
          else displayPhase = 'Hold (Empty)';
          
          displayProgress = (composerTime - activeBlock.startTime) / activeBlock.duration;
          displayTimeLeft = activeBlock.duration - (composerTime - activeBlock.startTime);
      } else {
          displayPhase = 'Hold (Empty)';
          displayTimeLeft = 0;
          displayProgress = 0;
      }
  }

  const cycleScale = 
    displayPhase === 'Inhale' ? 0.3 + (displayProgress * 0.7) :
    displayPhase === 'Hold (Full)' ? 1 :
    displayPhase === 'Exhale' ? 1 - (displayProgress * 0.7) :
    0.3;

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Breath Pacer" 
      subtitle={pacerMode === 'COMPOSER' ? "Sequence Mode" : pacerMode === 'CADUCEUS' ? "Resonant Driver" : "Standard Driver"}
      icon={<Wind className="text-blue-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
         !isPacerDocked && <span className={`text-[9px] font-bold uppercase tracking-widest ${pacerMode === 'CADUCEUS' ? 'text-purple-400' : theme.primary}`}>{pacerMode === 'CADUCEUS' ? 'GOLDEN RATIO' : displayPhase}</span>
      }
    >
        {isPacerDocked ? (
             <div className="flex items-center justify-center gap-4 text-slate-500 opacity-60 py-8 border-2 border-dashed border-slate-500/20 rounded-xl">
                 <Wind size={18} />
                 <span className="text-xs uppercase tracking-widest font-bold">Pacer Docked to Footer</span>
                 <button 
                    onClick={() => setIsPacerDocked(false)} 
                    className={`px-4 py-1.5 rounded-full border ${mode.modalBorder} text-[10px] hover:bg-slate-500/10 hover:text-white transition-colors`}
                 >
                     Restore
                 </button>
             </div>
        ) : (
            <div className="relative overflow-hidden w-full flex items-center justify-center min-h-[250px]">
                {/* Ambient Theme Glow */}
                <div className={`absolute top-0 right-0 w-64 h-64 ${pacerMode === 'CADUCEUS' ? 'bg-purple-500/5' : `${theme.bg}/5`} rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 pointer-events-none`} />

                {/* Main Content Row */}
                <div className="flex flex-col md:flex-row items-center justify-center gap-12 w-full max-w-2xl mx-auto px-4">
                    
                    {/* LEFT: VISUALIZER */}
                    {pacerMode === 'CADUCEUS' ? (
                        <div 
                            className={`relative h-64 w-64 rounded-xl border ${mode.modalBorder} overflow-hidden shadow-inner flex items-center justify-center bg-black/20 cursor-pointer active:scale-[0.98] transition-transform touch-none select-none`}
                            onMouseDown={startFreestyleHold}
                            onMouseUp={releaseFreestyleHold}
                            onMouseLeave={releaseFreestyleHold}
                            onTouchStart={(e) => { e.preventDefault(); startFreestyleHold(); }}
                            onTouchEnd={(e) => { e.preventDefault(); releaseFreestyleHold(); }}
                        >
                            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block pointer-events-none" />
                            {goldenPhase === 'IDLE' && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none opacity-50 animate-pulse">
                                    <Fingerprint size={64} className="text-slate-500 mb-4 opacity-50" />
                                    <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                                        Press & Hold
                                    </span>
                                    <span className="text-[8px] text-slate-600 font-mono mt-1">To Inhale Manually</span>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="flex flex-col items-center gap-6 shrink-0">
                            {/* Standard / Composer Sphere */}
                            <div className="relative flex flex-col items-center justify-center w-40 h-40">
                                <div 
                                    className={`absolute inset-0 rounded-full border-2 transition-all duration-75`}
                                    style={{ 
                                        borderColor: theme.border,
                                        opacity: 0.3,
                                        transform: `scale(${1 + (cycleScale * 0.15)})`
                                    }} 
                                />
                                <div className={`w-full h-full rounded-full border flex items-center justify-center relative overflow-hidden shadow-inner`} style={{ borderColor: `${theme.border}/50` }}>
                                    <div 
                                        className={`absolute inset-0 rounded-full transition-transform will-change-transform`}
                                        style={{ 
                                            backgroundColor: `${theme.bg}/20`,
                                            transform: `scale(${cycleScale})`,
                                            transitionDuration: '50ms' 
                                        }}
                                    />
                                    <div 
                                        className={`absolute inset-0 rounded-full blur-xl transition-opacity duration-300`}
                                        style={{ 
                                            backgroundColor: `${theme.bg}/10`,
                                            opacity: displayPhase === 'Hold (Full)' ? 1 : 0 
                                        }}
                                    />
                                </div>
                            </div>
                            <div className="flex flex-col items-center space-y-1">
                                <span className={`text-xs font-bold tracking-[0.25em] uppercase transition-all duration-300`} style={{ color: theme.hex }}>
                                    {displayPhase}
                                </span>
                                <span className={`text-5xl font-light tracking-tighter ${mode.text} tabular-nums`}>
                                    {displayTimeLeft.toFixed(1)}
                                    <span className={`text-sm ml-1 ${mode.muted} font-bold align-top mt-2 inline-block`}>s</span>
                                </span>
                            </div>
                        </div>
                    )}

                    {/* RIGHT: CONTROLS */}
                    <div className="flex-1 w-full max-w-sm relative z-10">
                        <div className="flex justify-between items-start mb-6">
                            <div>
                                <div className="flex items-center gap-2 mb-2">
                                    <Wind size={20} style={{ color: pacerMode === 'CADUCEUS' ? '#a855f7' : theme.hex }} />
                                    <span className={`text-sm font-bold ${mode.text} uppercase tracking-wider`}>
                                        {pacerMode === 'CADUCEUS' ? 'Golden Breath' : pacerMode === 'COMPOSER' ? 'Composer' : 'Standard Pacer'}
                                    </span>
                                </div>
                                <div className="flex gap-1.5">
                                    <button onClick={() => { setPacerMode('STANDARD'); stopSequence(); stopPacer(); }} className={`text-[8px] font-bold uppercase px-2 py-0.5 rounded border transition-colors ${pacerMode === 'STANDARD' ? `bg-${theme.hex} text-white border-${theme.hex}` : `text-slate-500 border-slate-700 hover:text-white`}`} style={{ backgroundColor: pacerMode === 'STANDARD' ? theme.hex : '' }}>Standard</button>
                                    <button onClick={() => { setPacerMode('COMPOSER'); stopSequence(); stopPacer(); }} className={`text-[8px] font-bold uppercase px-2 py-0.5 rounded border transition-colors ${pacerMode === 'COMPOSER' ? `bg-teal-500 text-white border-teal-500` : `text-slate-500 border-slate-700 hover:text-white`}`}>Composer</button>
                                    <button onClick={() => { setPacerMode('CADUCEUS'); stopPacer(); }} className={`text-[8px] font-bold uppercase px-2 py-0.5 rounded border transition-colors ${pacerMode === 'CADUCEUS' ? `text-white border-purple-500 bg-purple-500` : `text-slate-500 border-slate-700 hover:text-white`}`}>Caduceus</button>
                                </div>
                            </div>
                            
                            <div className="flex gap-2">
                                {(pacerMode === 'STANDARD' || pacerMode === 'COMPOSER') && (
                                    <button 
                                        onClick={togglePacer}
                                        className={`p-2 rounded-full ${mode.iconBg} ${isPacerRunning ? theme.primary : mode.muted} hover:${mode.text} border ${mode.modalBorder} transition-colors`}
                                        title={isPacerRunning ? "Stop" : "Play"}
                                    >
                                        {isPacerRunning ? <Square size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                                    </button>
                                )}

                                <button onClick={() => setShowAudioSettings(!showAudioSettings)} className={`p-2 rounded-full ${mode.iconBg} ${showAudioSettings ? theme.primary : mode.muted} hover:${mode.text} border ${mode.modalBorder} transition-colors`} title="Audio"><Sliders size={16} /></button>
                                <button onClick={toggleAudio} className={`p-2 rounded-full ${mode.iconBg} ${audioEnabled ? theme.primary : mode.muted} hover:${mode.text} border ${mode.modalBorder} transition-colors`} title="Mute">{audioEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}</button>
                                <button onClick={() => setIsPacerDocked(true)} className={`p-2 rounded-full ${mode.iconBg} ${mode.muted} hover:${mode.text} border ${mode.modalBorder} transition-colors`} title="Dock"><Minimize2 size={16} /></button>
                            </div>
                        </div>

                        {/* MODE: COMPOSER UI */}
                        {pacerMode === 'COMPOSER' && !showAudioSettings && (
                            <div className="space-y-4 animate-in fade-in slide-in-from-right-2">
                                {/* TOOLBAR */}
                                <div className="flex justify-between items-center bg-black/20 p-2 rounded-lg border border-white/5">
                                    <div className="flex gap-1">
                                        <button onClick={() => loadComposerPreset('BOX')} className="px-2 py-1 text-[8px] font-bold uppercase bg-slate-800 rounded hover:bg-slate-700">Box</button>
                                        <button onClick={() => loadComposerPreset('478')} className="px-2 py-1 text-[8px] font-bold uppercase bg-slate-800 rounded hover:bg-slate-700">4-7-8</button>
                                        <button onClick={() => setBlocks([])} className="p-1 text-slate-500 hover:text-red-400"><Trash2 size={12} /></button>
                                    </div>
                                    <div className="flex gap-1">
                                        <button onClick={() => setSelectedTool('DRAW')} className={`p-1.5 rounded ${selectedTool === 'DRAW' ? 'bg-cyan-500/20 text-cyan-400' : 'text-slate-500'}`}><Edit3 size={12} /></button>
                                        <button onClick={() => setSelectedTool('DELETE')} className={`p-1.5 rounded ${selectedTool === 'DELETE' ? 'bg-red-500/20 text-red-400' : 'text-slate-500'}`}><Trash2 size={12} /></button>
                                    </div>
                                </div>
                                
                                {/* PALETTE */}
                                <div className="flex gap-1 justify-center">
                                    {(['INHALE', 'HOLD_FULL', 'EXHALE', 'HOLD_EMPTY'] as BreathType[]).map(t => (
                                        <button key={t} onClick={() => setSelectedType(t)} className={`px-2 py-1 rounded text-[8px] font-bold uppercase border transition-all ${selectedType === t ? 'scale-105 shadow-sm' : 'opacity-50 grayscale'}`} style={{ borderColor: getComposerColor(t), color: getComposerColor(t), backgroundColor: `${getComposerColor(t)}10` }}>{t.replace('_', ' ')}</button>
                                    ))}
                                </div>

                                {/* SEQUENCER TIMELINE */}
                                <div 
                                    className={`w-full overflow-x-auto rounded-lg border ${mode.modalBorder} bg-slate-950 relative custom-scrollbar`} 
                                    ref={scrollRef}
                                    style={{ height: TRACK_HEIGHT + 20 }}
                                >
                                    {isPacerRunning && <div className="absolute top-0 left-0 bottom-0 pointer-events-none z-10 border-r border-white/20 transition-all" style={{ left: `${composerTime * PX_PER_SEC}px` }} />}
                                    
                                    <svg width={composerDuration * PX_PER_SEC} height={TRACK_HEIGHT} className="cursor-crosshair" onClick={handleGridClick}>
                                        {Array.from({ length: composerDuration }).map((_, i) => (
                                            <g key={i}>
                                                <line x1={i * PX_PER_SEC} y1={0} x2={i * PX_PER_SEC} y2={TRACK_HEIGHT} stroke="#333" strokeDasharray="2 2" />
                                                {i % 5 === 0 && <text x={i * PX_PER_SEC + 2} y={10} fontSize="8" fill="#555" fontFamily="monospace">{i}s</text>}
                                            </g>
                                        ))}
                                        {[0, 1, 2, 3].map(i => (
                                            <rect key={i} x={0} y={i * LANE_HEIGHT} width="100%" height={LANE_HEIGHT} fill={i % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'transparent'} pointerEvents="none" />
                                        ))}
                                        {blocks.map(block => (
                                            <rect
                                                key={block.id}
                                                x={block.startTime * PX_PER_SEC}
                                                y={getComposerY(block.type) + 4}
                                                width={Math.max(10, block.duration * PX_PER_SEC - 2)}
                                                height={LANE_HEIGHT - 8}
                                                fill={getComposerColor(block.type)}
                                                rx={2}
                                                onClick={(e) => handleBlockClick(e, block.id)}
                                                className="hover:brightness-125 transition-all cursor-pointer"
                                                opacity={0.8}
                                            />
                                        ))}
                                    </svg>
                                </div>
                            </div>
                        )}

                        {/* MODE: CADUCEUS CONTROLS */}
                        {pacerMode === 'CADUCEUS' && !showAudioSettings && (
                            <div className="space-y-4 animate-in fade-in slide-in-from-top-2">
                                <div className="grid grid-cols-4 gap-2 mb-4">
                                    {[8, 13, 21, 34].map(n => (
                                        <button key={n} onClick={() => { setStartFib(n); }} className={`py-2 rounded border text-[10px] font-bold transition-all ${startFib === n ? 'bg-purple-500 text-white border-purple-500' : 'border-slate-700 text-slate-500 hover:text-white'}`}>{n}s</button>
                                    ))}
                                </div>
                                <button onClick={() => { if (goldenPhase === 'IDLE') { startFibBreath(startFib); } else { stopSequence(); } }} className={`w-full py-6 rounded-xl border font-bold uppercase tracking-[0.2em] text-xs transition-all duration-200 flex items-center justify-center gap-3 shadow-lg select-none ${goldenPhase === 'IDLE' ? `bg-slate-800 border-slate-700 text-slate-300 hover:border-purple-500 hover:text-white cursor-pointer active:scale-95` : `bg-red-500/10 border-red-500/50 text-red-400 hover:bg-red-500/20`}`}>
                                    {goldenPhase === 'IDLE' ? <><Play size={16} fill="currentColor" /> START SEQUENCE</> : <><Square size={14} fill="currentColor" /> STOP SEQUENCE</>}
                                </button>
                                <div className="flex justify-between items-center px-1">
                                    <button onClick={() => setIsLooping(!isLooping)} className={`flex items-center gap-2 text-[9px] font-bold uppercase tracking-wider ${isLooping ? 'text-green-400' : 'text-slate-500'}`}><Infinity size={12} /> {isLooping ? 'LOOP ACTIVE' : 'ONE SHOT'}</button>
                                    <span className="text-[8px] text-slate-500 uppercase tracking-widest font-mono">Implosion Protocol</span>
                                </div>
                            </div>
                        )}

                        {/* MODE: STANDARD SLIDERS */}
                        {pacerMode === 'STANDARD' && !showAudioSettings && (
                            <div className="grid grid-cols-2 gap-x-6 gap-y-4 animate-in fade-in slide-in-from-top-2 pb-2">
                                {/* Inhale */}
                                <div>
                                    <div className="flex justify-between mb-1"><span className={`text-[9px] font-bold uppercase ${mode.muted}`}>Inhale</span><span className={`text-[9px] font-mono ${theme.primary}`}>{breathConfig.inhale.toFixed(1)}s</span></div>
                                    <input type="range" min="1" max="10" step="0.5" value={breathConfig.inhale} onChange={(e) => setBreathConfig(prev => ({ ...prev, inhale: parseFloat(e.target.value) }))} className="w-full h-1 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-current" style={{ color: theme.hex }} />
                                </div>
                                {/* Inhale Hold */}
                                <div>
                                    <div className="flex justify-between mb-1"><span className={`text-[9px] font-bold uppercase ${mode.muted}`}>Hold (In)</span><span className={`text-[9px] font-mono ${theme.primary}`}>{breathConfig.holdIn.toFixed(1)}s</span></div>
                                    <input type="range" min="0" max="10" step="0.5" value={breathConfig.holdIn} onChange={(e) => setBreathConfig(prev => ({ ...prev, holdIn: parseFloat(e.target.value) }))} className="w-full h-1 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-current" style={{ color: theme.hex }} />
                                </div>
                                {/* Exhale */}
                                <div>
                                    <div className="flex justify-between mb-1"><span className={`text-[9px] font-bold uppercase ${mode.muted}`}>Exhale</span><span className={`text-[9px] font-mono ${theme.primary}`}>{breathConfig.exhale.toFixed(1)}s</span></div>
                                    <input type="range" min="1" max="10" step="0.5" value={breathConfig.exhale} onChange={(e) => setBreathConfig(prev => ({ ...prev, exhale: parseFloat(e.target.value) }))} className="w-full h-1 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-current" style={{ color: theme.hex }} />
                                </div>
                                {/* Exhale Hold */}
                                <div>
                                    <div className="flex justify-between mb-1"><span className={`text-[9px] font-bold uppercase ${mode.muted}`}>Hold (Out)</span><span className={`text-[9px] font-mono ${theme.primary}`}>{breathConfig.holdOut.toFixed(1)}s</span></div>
                                    <input type="range" min="0" max="10" step="0.5" value={breathConfig.holdOut} onChange={(e) => setBreathConfig(prev => ({ ...prev, holdOut: parseFloat(e.target.value) }))} className="w-full h-1 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-current" style={{ color: theme.hex }} />
                                </div>
                            </div>
                        )}

                        {/* AUDIO SETTINGS (Shared) */}
                        {showAudioSettings && (
                            <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 bg-black/10 p-4 rounded-xl border border-white/5">
                                <h4 className="text-[10px] font-bold uppercase tracking-widest text-white/50 mb-2">Audio Feedback Editor</h4>
                                <div>
                                    <div className="flex justify-between mb-1"><span className={`text-[9px] font-bold uppercase ${mode.muted}`}>Wave Vol</span><span className={`text-[9px] font-mono ${theme.primary}`}>{Math.round(audioConfig.waveVolume * 100)}%</span></div>
                                    <input type="range" min="0" max="1" step="0.05" value={audioConfig.waveVolume} onChange={(e) => setAudioConfig(prev => ({ ...prev, waveVolume: parseFloat(e.target.value) }))} className="w-full h-1 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-current" style={{ color: theme.hex }} />
                                </div>
                                <div>
                                    <div className="flex justify-between mb-1"><span className={`text-[9px] font-bold uppercase ${mode.muted}`}>Bell Vol</span><span className={`text-[9px] font-mono ${theme.primary}`}>{Math.round(audioConfig.chimeVolume * 100)}%</span></div>
                                    <input type="range" min="0" max="1" step="0.05" value={audioConfig.chimeVolume} onChange={(e) => setAudioConfig(prev => ({ ...prev, chimeVolume: parseFloat(e.target.value) }))} className="w-full h-1 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-current" style={{ color: theme.hex }} />
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        )}
    </ModuleWrapper>
  );
};
