
import React, { useRef, useEffect, useState } from 'react';
import * as Tone from 'tone';
import { Play, Square, Save, Trash2, Plus, Minus, Info, Edit3, Grid, Volume2, VolumeX, Download } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { BreathBlock, BreathType, BreathSession } from '../../types';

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
}

const PX_PER_SEC = 40;
const TRACK_HEIGHT = 160;
const LANE_HEIGHT = TRACK_HEIGHT / 4;

const safe = (n: number) => Number.isFinite(n) ? n : 0;

export const BreathComposerModule: React.FC<Props> = ({
  mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [blocks, setBlocks] = useState<BreathBlock[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackTime, setPlaybackTime] = useState(0);
  const [selectedTool, setSelectedTool] = useState<'DRAW' | 'DELETE'>('DRAW');
  const [selectedType, setSelectedType] = useState<BreathType>('INHALE');
  const [isAudioEnabled, setIsAudioEnabled] = useState(false);
  const [totalDuration, setTotalDuration] = useState(60); // 1 min default view

  const scrollRef = useRef<HTMLDivElement>(null);
  const synthRef = useRef<Tone.PolySynth | null>(null);
  const filterRef = useRef<Tone.Filter | null>(null);
  
  // --- AUDIO ENGINE ---
  const initAudio = async () => {
    if (synthRef.current) return;
    await Tone.start();
    
    const filter = new Tone.Filter(1000, "lowpass").toDestination();
    const synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "sawtooth" },
      envelope: { attack: 0.1, decay: 0.1, sustain: 0.8, release: 1 }
    }).connect(filter);
    
    synthRef.current = synth;
    filterRef.current = filter;
    setIsAudioEnabled(true);
  };

  const stopAudio = () => {
    Tone.Transport.stop();
    Tone.Transport.cancel();
    setIsPlaying(false);
    setPlaybackTime(0);
  };

  const togglePlayback = async () => {
    if (!isAudioEnabled) await initAudio();

    if (isPlaying) {
      stopAudio();
    } else {
      // Schedule
      Tone.Transport.cancel();
      
      blocks.forEach(block => {
        Tone.Transport.schedule((time) => {
          triggerSound(block.type, time, block.duration);
        }, block.startTime);
      });

      // Loop limit
      const end = Math.max(...blocks.map(b => b.startTime + b.duration)) || 10;
      Tone.Transport.setLoopPoints(0, end + 2);
      Tone.Transport.loop = true;
      
      Tone.Transport.start();
      setIsPlaying(true);
    }
  };

  const triggerSound = (type: BreathType, time: number, duration: number) => {
    if (!synthRef.current || !filterRef.current) return;
    
    const synth = synthRef.current;
    const filter = filterRef.current;

    // Pitch & Timbre mapping
    if (type === 'INHALE') {
      // Rising Filter
      filter.frequency.setValueAtTime(200, time);
      filter.frequency.linearRampToValueAtTime(2000, time + duration);
      synth.triggerAttackRelease("C3", duration, time);
    } else if (type === 'EXHALE') {
      // Falling Filter
      filter.frequency.setValueAtTime(2000, time);
      filter.frequency.linearRampToValueAtTime(200, time + duration);
      synth.triggerAttackRelease("G2", duration, time);
    } else if (type === 'HOLD_FULL') {
      filter.frequency.setValueAtTime(2000, time);
      synth.triggerAttackRelease("C4", duration, time);
    } else { // HOLD_EMPTY
      filter.frequency.setValueAtTime(200, time);
      synth.triggerAttackRelease("C2", duration, time);
    }
  };

  // Sync Playhead
  useEffect(() => {
    let interval: any;
    if (isPlaying) {
      interval = setInterval(() => {
        setPlaybackTime(Tone.Transport.seconds);
      }, 50); // 20fps UI update
    }
    return () => clearInterval(interval);
  }, [isPlaying]);

  // --- INTERACTION ---
  const handleGridClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (selectedTool === 'DELETE') return;
    
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left + (scrollRef.current?.scrollLeft || 0);
    const time = Math.floor(x / PX_PER_SEC); // Snap to second
    
    // Check collision
    const collision = blocks.find(b => b.startTime === time); // Simple check
    if (collision) return;

    const newBlock: BreathBlock = {
      id: Date.now().toString(),
      type: selectedType,
      startTime: time,
      duration: 2 // Default 2s
    };
    
    setBlocks(prev => [...prev, newBlock].sort((a,b) => a.startTime - b.startTime));
  };

  const handleBlockClick = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (selectedTool === 'DELETE') {
      setBlocks(prev => prev.filter(b => b.id !== id));
    }
  };

  // Colors
  const getColor = (type: BreathType) => {
    switch(type) {
      case 'INHALE': return '#22d3ee'; // Cyan
      case 'HOLD_FULL': return '#facc15'; // Gold
      case 'EXHALE': return '#10b981'; // Emerald
      case 'HOLD_EMPTY': return '#a855f7'; // Purple
    }
  };

  const getY = (type: BreathType) => {
    switch(type) {
      case 'INHALE': return 0;
      case 'HOLD_FULL': return LANE_HEIGHT;
      case 'EXHALE': return LANE_HEIGHT * 2;
      case 'HOLD_EMPTY': return LANE_HEIGHT * 3;
    }
  };

  // Helper for presets
  const loadPreset = (preset: 'BOX' | '478' | 'RAMP') => {
    stopAudio();
    let newBlocks: BreathBlock[] = [];
    let t = 0;
    
    if (preset === 'BOX') {
        for(let i=0; i<4; i++) { // 4 cycles
            newBlocks.push({ id: `b${t}`, type: 'INHALE', startTime: t, duration: 4 }); t+=4;
            newBlocks.push({ id: `b${t}`, type: 'HOLD_FULL', startTime: t, duration: 4 }); t+=4;
            newBlocks.push({ id: `b${t}`, type: 'EXHALE', startTime: t, duration: 4 }); t+=4;
            newBlocks.push({ id: `b${t}`, type: 'HOLD_EMPTY', startTime: t, duration: 4 }); t+=4;
        }
    } else if (preset === '478') {
        for(let i=0; i<4; i++) {
            newBlocks.push({ id: `b${t}`, type: 'INHALE', startTime: t, duration: 4 }); t+=4;
            newBlocks.push({ id: `b${t}`, type: 'HOLD_FULL', startTime: t, duration: 7 }); t+=7;
            newBlocks.push({ id: `b${t}`, type: 'EXHALE', startTime: t, duration: 8 }); t+=8;
        }
    }
    
    setBlocks(newBlocks);
    setTotalDuration(Math.max(60, t + 10));
  };

  return (
    <ModuleWrapper
      id={id} index={index} title="Breath Composer" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
          <div className="flex items-center gap-2">
              <span className={`text-[9px] font-bold uppercase tracking-widest ${isPlaying ? 'text-green-400 animate-pulse' : 'text-slate-500'}`}>
                  {isPlaying ? 'SEQUENCER ACTIVE' : 'EDIT MODE'}
              </span>
          </div>
      }
    >
      <div className="flex flex-col gap-4">
          
          {/* TOOLBAR */}
          <div className="flex justify-between items-center bg-black/20 p-2 rounded-xl border border-white/5">
              <div className="flex gap-2">
                  <button onClick={togglePlayback} className={`p-2 rounded-lg ${isPlaying ? 'bg-red-500/20 text-red-400' : 'bg-green-500/20 text-green-400'} border border-white/5`}>
                      {isPlaying ? <Square size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                  </button>
                  <div className="w-px h-8 bg-white/10 mx-1" />
                  <button onClick={() => loadPreset('BOX')} className="px-3 py-1 text-[9px] font-bold uppercase bg-slate-800 rounded hover:bg-slate-700">Box (4-4-4-4)</button>
                  <button onClick={() => loadPreset('478')} className="px-3 py-1 text-[9px] font-bold uppercase bg-slate-800 rounded hover:bg-slate-700">Relax (4-7-8)</button>
                  <button onClick={() => setBlocks([])} className="p-2 text-slate-500 hover:text-red-400"><Trash2 size={14} /></button>
              </div>
              <div className="flex gap-2">
                  <button onClick={() => setSelectedTool('DRAW')} className={`p-2 rounded ${selectedTool === 'DRAW' ? 'bg-cyan-500/20 text-cyan-400' : 'text-slate-500'}`}><Edit3 size={16} /></button>
                  <button onClick={() => setSelectedTool('DELETE')} className={`p-2 rounded ${selectedTool === 'DELETE' ? 'bg-red-500/20 text-red-400' : 'text-slate-500'}`}><Trash2 size={16} /></button>
              </div>
          </div>

          {/* PALETTE */}
          <div className="flex gap-2 justify-center">
              {(['INHALE', 'HOLD_FULL', 'EXHALE', 'HOLD_EMPTY'] as BreathType[]).map(t => (
                  <button 
                    key={t}
                    onClick={() => setSelectedType(t)}
                    className={`px-4 py-2 rounded-full text-[9px] font-bold uppercase border-2 transition-all ${selectedType === t ? 'scale-105 shadow-lg' : 'opacity-50 grayscale'}`}
                    style={{ borderColor: getColor(t), color: getColor(t), backgroundColor: `${getColor(t)}10` }}
                  >
                      {t.replace('_', ' ')}
                  </button>
              ))}
          </div>

          {/* SEQUENCER */}
          <div 
            className={`w-full overflow-x-auto rounded-xl border ${mode.modalBorder} bg-slate-950 relative custom-scrollbar`} 
            ref={scrollRef}
            style={{ height: TRACK_HEIGHT + 40 }}
          >
              <div className="absolute top-0 left-0 bottom-0 pointer-events-none z-10 border-r border-white/20 transition-all" style={{ left: `${playbackTime * PX_PER_SEC}px` }} />
              
              <svg 
                width={totalDuration * PX_PER_SEC} 
                height={TRACK_HEIGHT} 
                className="cursor-crosshair"
                onClick={handleGridClick}
              >
                  {/* Grid Lines */}
                  {Array.from({ length: totalDuration }).map((_, i) => (
                      <g key={i}>
                          <line x1={i * PX_PER_SEC} y1={0} x2={i * PX_PER_SEC} y2={TRACK_HEIGHT} stroke="#333" strokeDasharray="2 2" />
                          <text x={i * PX_PER_SEC + 4} y={12} fontSize="9" fill="#555" fontFamily="monospace">{i}s</text>
                      </g>
                  ))}
                  
                  {/* Lanes */}
                  {[0, 1, 2, 3].map(i => (
                      <rect key={i} x={0} y={i * LANE_HEIGHT} width="100%" height={LANE_HEIGHT} fill={i % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'transparent'} pointerEvents="none" />
                  ))}

                  {/* Blocks */}
                  {blocks.map(block => (
                      <rect
                          key={block.id}
                          x={block.startTime * PX_PER_SEC}
                          y={getY(block.type) + 4}
                          width={Math.max(10, block.duration * PX_PER_SEC - 2)}
                          height={LANE_HEIGHT - 8}
                          fill={getColor(block.type)}
                          rx={4}
                          onClick={(e) => handleBlockClick(e, block.id)}
                          className="hover:brightness-125 transition-all cursor-pointer"
                          opacity={0.8}
                      />
                  ))}
              </svg>
          </div>
          
          <div className="flex justify-between text-[9px] text-slate-500 font-mono px-2">
              <span>0s</span>
              <span>Timeline: {totalDuration}s</span>
          </div>

      </div>
    </ModuleWrapper>
  );
};
