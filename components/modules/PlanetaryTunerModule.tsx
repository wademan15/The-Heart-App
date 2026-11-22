
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Volume2, VolumeX, Activity, ChevronDown, ChevronRight, Headphones,
  Save, Play, Trash2, Anchor, Globe, Settings2, Power, Radio, MoreHorizontal, Sparkles, Sliders, Lock, Unlock, Check, Waves, Aperture,
  Zap, Music, Wind, Speaker
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { AlphaMetrics } from '../../types';

interface Props {
  metrics: AlphaMetrics;
  bpm: number;
  coherence: number; 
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

type LatticeType = 'EARTH' | 'COSMIC' | 'FLOW' | 'INSIGHT' | 'HEART';

interface HarmonicChannel {
  id: string;
  type: LatticeType;
  name: string;
  freq: number;
  multiplier?: number;
  binauralBeat?: number;
  defaultVol: number;
}

interface KickConfig {
    waveType: 'sine' | 'triangle';
    baseFreq: number; 
    pitchStart: number;
    pitchDecay: number;
    ampAttack: number; 
    ampDecay: number; 
    clickLevel: number; 
    lpfCutoff: number; 
    saturation: number; 
}

interface KickPreset {
  id: string;
  name: string;
  config: KickConfig;
}

interface ReverbConfig {
    decay: number; 
    preDelay: number;
    diffusion: number;
    damping: number;
    modulation: number;
    wetness: number;
}

interface ReverbPreset {
    id: string;
    name: string;
    config: ReverbConfig;
}

interface Preset {
  id: string;
  name: string;
  volumes: Record<string, number>;
  mutes: Record<string, boolean>;
  reverbConfig?: ReverbConfig; 
  attackTime?: number;
  releaseTime?: number;
  timestamp: number;
  binauralFreqs?: Record<string, number>;
  kickConfig?: KickConfig; 
}

const BASE_FREQ = 7.83; 
const HEADROOM_SCALER = 0.12; 

const createChannel = (
  type: LatticeType, 
  index: number, 
  freq: number, 
  beatDerivation: (f: number) => number, 
  volCap: number
): HarmonicChannel => ({
  id: `${type}_${index}`,
  type,
  name: `${type} MODE ${index + 1}`,
  freq,
  multiplier: freq / BASE_FREQ,
  binauralBeat: beatDerivation(freq),
  defaultVol: volCap
});

const SCHUMANN_CHANNELS = [7.83, 14.3, 20.8, 27.3, 33.8].map((f, i) => 
  createChannel('EARTH', i, f, (f) => 7.83, 0.8)
);

const FIFTHS_CHANNELS = Array.from({ length: 5 }).map((_, i) => {
  const f = BASE_FREQ * Math.pow(1.5, i);
  return createChannel('COSMIC', i, f, (f) => 1.566, 0.8);
});

const PHI_CHANNELS = Array.from({ length: 5 }).map((_, i) => {
  const f = BASE_FREQ * Math.pow(1.618, i);
  return createChannel('FLOW', i, f, (f) => 9.96, 0.5); 
});

const OVERTONE_CHANNELS = Array.from({ length: 5 }).map((_, i) => {
  const f = BASE_FREQ * (i + 1);
  return createChannel('INSIGHT', i, f, (f) => 39.15, 0.4);
});

const HEART_CHANNELS: HarmonicChannel[] = [{
    id: `HEART_KICK`,
    type: 'HEART',
    name: 'CARDIAC KICK DRUM',
    freq: 50.0,
    defaultVol: 0.8
}];

const LATTICE_CHANNELS = [
  ...SCHUMANN_CHANNELS,
  ...FIFTHS_CHANNELS,
  ...PHI_CHANNELS,
  ...OVERTONE_CHANNELS
];

const ALL_CHANNELS = [...LATTICE_CHANNELS];

const DEFAULT_KICK_CONFIG: KickConfig = {
    waveType: 'sine',
    baseFreq: 50,
    pitchStart: 150,
    pitchDecay: 0.08,
    ampAttack: 0.005,
    ampDecay: 0.4,
    clickLevel: 0.1,
    lpfCutoff: 1200,
    saturation: 20
};

const DEFAULT_KICK_PRESETS: KickPreset[] = [
    { id: 'default_kick', name: 'Cardiac Thud (Default)', config: { ...DEFAULT_KICK_CONFIG } },
    { id: '808_boom', name: '808 Deep Boom', config: { waveType: 'sine', baseFreq: 45, pitchStart: 120, pitchDecay: 0.15, ampAttack: 0.01, ampDecay: 0.8, clickLevel: 0.05, lpfCutoff: 800, saturation: 40 } },
    { id: 'clicky_tech', name: 'Tech Transient', config: { waveType: 'triangle', baseFreq: 55, pitchStart: 400, pitchDecay: 0.05, ampAttack: 0.001, ampDecay: 0.2, clickLevel: 0.4, lpfCutoff: 3000, saturation: 10 } },
    { id: 'soft_pulse', name: 'Soft Pulse', config: { waveType: 'sine', baseFreq: 50, pitchStart: 60, pitchDecay: 0.1, ampAttack: 0.05, ampDecay: 0.4, clickLevel: 0.0, lpfCutoff: 400, saturation: 0 } }
];

const DEFAULT_REVERB_CONFIG: ReverbConfig = {
    decay: 3.5,
    preDelay: 20,
    diffusion: 0.8,
    damping: 4000,
    modulation: 0.2,
    wetness: 0.4
};

const DEFAULT_REVERB_PRESETS: ReverbPreset[] = [
    { id: 'deep_space', name: 'Deep Space (Default)', config: { ...DEFAULT_REVERB_CONFIG } },
    { id: 'nebula', name: 'Nebula Cloud', config: { decay: 8.0, preDelay: 50, diffusion: 1.0, damping: 2000, modulation: 0.6, wetness: 0.6 } },
    { id: 'small_room', name: 'Meditation Room', config: { decay: 1.2, preDelay: 10, diffusion: 0.6, damping: 8000, modulation: 0.0, wetness: 0.2 } },
    { id: 'shimmer', name: 'Cosmic Shimmer', config: { decay: 5.0, preDelay: 30, diffusion: 0.4, damping: 12000, modulation: 0.8, wetness: 0.5 } }
];

const GENTLE_EARTH_PRESET: Preset = {
    id: 'default_gentle_earth',
    name: 'Gentle Earth (Default)',
    volumes: {
        'HEART_KICK': 0.85,
        'EARTH_0': 0.8, 'EARTH_1': 0.6, 'EARTH_2': 0.4, 'EARTH_3': 0.2, 'EARTH_4': 0.1,
        'COSMIC_0': 0.0, 'FLOW_0': 0.0, 'INSIGHT_0': 0.0
    },
    mutes: {
        'COSMIC_0': true, 'COSMIC_1': true, 'COSMIC_2': true, 'COSMIC_3': true, 'COSMIC_4': true,
        'FLOW_0': true, 'FLOW_1': true, 'FLOW_2': true, 'FLOW_3': true, 'FLOW_4': true,
        'INSIGHT_0': true, 'INSIGHT_1': true, 'INSIGHT_2': true, 'INSIGHT_3': true, 'INSIGHT_4': true,
        'EARTH_0': false, 'EARTH_1': false, 'EARTH_2': false, 'EARTH_3': false, 'EARTH_4': false,
        'HEART_KICK': false
    },
    reverbConfig: DEFAULT_REVERB_CONFIG,
    attackTime: 0.1,
    releaseTime: 0.5,
    timestamp: 0,
    binauralFreqs: { EARTH: 7.83, COSMIC: 1.566, FLOW: 9.96, INSIGHT: 39.15, HEART: 0 },
    kickConfig: DEFAULT_KICK_CONFIG
};

const safe = (n: number) => Number.isFinite(n) ? n : 0;
const formatFreq = (n: number) => n.toFixed(2);

interface FaderProps {
  value: number;
  onChange: (val: number) => void;
  min?: number;
  max?: number;
  step?: number;
  color: string;
  disabled?: boolean;
}

const Fader = ({ value, onChange, min = 0, max = 1, step = 0.01, color, disabled = false }: FaderProps) => {
  const [isDragging, setIsDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);

  const percent = Math.min(1, Math.max(0, (value - min) / (max - min)));

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!isDragging || !trackRef.current || disabled) return;
      e.preventDefault();
      const rect = trackRef.current.getBoundingClientRect();
      const width = rect.width;
      if (width === 0) return;
      let rawP = (e.clientX - rect.left) / width;
      if (rawP < 0) rawP = 0; if (rawP > 1) rawP = 1;
      let newVal = min + (rawP * (max - min));
      if (step > 0) newVal = Math.round(newVal / step) * step;
      newVal = Math.min(max, Math.max(min, newVal));
      onChangeRef.current(newVal);
    };
    const handlePointerUp = () => {
      if (isDragging) { setIsDragging(false); document.body.style.cursor = ''; document.body.style.userSelect = ''; }
    };
    if (isDragging) {
      document.body.style.userSelect = 'none';
      window.addEventListener('pointermove', handlePointerMove, { passive: false });
      window.addEventListener('pointerup', handlePointerUp);
    }
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isDragging, min, max, step, disabled]); 

  return (
    <div className={`h-8 flex items-center relative w-full select-none touch-none ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
      <div ref={trackRef} className="absolute left-0 right-0 h-1.5 bg-slate-800 rounded-full overflow-hidden">
        <div className={`h-full transition-all duration-75 ease-out`} style={{ width: `${percent * 100}%`, backgroundColor: color }} />
      </div>
      <div 
        className="absolute h-6 w-6 -ml-3 bg-slate-200 rounded-full shadow-lg flex items-center justify-center transform transition-transform active:scale-110 border border-slate-400 z-10 cursor-grab active:cursor-grabbing hover:bg-white"
        style={{ left: `${percent * 100}%` }}
        onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); setIsDragging(true); document.body.style.cursor = 'grabbing'; }}
      >
        <div className="w-0.5 h-3 bg-slate-400 mx-0.5" />
        <div className="w-0.5 h-3 bg-slate-400 mx-0.5" />
      </div>
    </div>
  );
};

interface ReverbDesignerProps {
    config: ReverbConfig;
    onChange: (cfg: ReverbConfig) => void;
    presets: ReverbPreset[];
    activePresetId: string;
    onSelectPreset: (preset: ReverbPreset) => void;
    onSavePreset: () => void;
    onDeletePreset: (id: string) => void;
}

const ReverbDesigner = ({ config, onChange, presets, activePresetId, onSelectPreset, onSavePreset, onDeletePreset }: ReverbDesignerProps) => {
    const update = (key: keyof ReverbConfig, val: any) => {
        onChange({ ...config, [key]: val });
    };

    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const activePreset = presets.find(p => p.id === activePresetId) || presets[0];
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1;
        ctx.beginPath();
        
        const points = 100;
        const preDelayPoints = Math.floor((config.preDelay / 1000) * 20); 
        
        ctx.moveTo(0, h/2);
        
        for(let i=0; i<points; i++) {
            const x = (i / points) * w;
            if (i < preDelayPoints) {
                ctx.lineTo(x, h/2);
            } else {
                const n = (i - preDelayPoints) / (points - preDelayPoints);
                const decay = Math.pow(1 - n, 3);
                const noise = (Math.random() * 2 - 1) * decay * (config.diffusion * 0.8 + 0.2);
                const y = (h/2) + (noise * (h/2) * 0.9);
                ctx.lineTo(x, y);
            }
        }
        ctx.stroke();

    }, [config]);

    return (
        <div className="bg-black/20 p-3 rounded-lg border border-white/5 space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-white/5">
                <span className="text-[10px] font-bold text-slate-500 uppercase px-1 shrink-0">Reverb</span>
                <div className="relative flex-1">
                    <button onClick={() => setIsMenuOpen(!isMenuOpen)} className="w-full flex items-center justify-between bg-slate-800/50 rounded-md px-2 py-1 border border-slate-700 hover:border-slate-500 text-[10px] text-white font-mono transition-colors">
                        <span>{activePreset ? activePreset.name : 'Custom'}</span>
                        <ChevronDown size={10} className={`transition-transform ${isMenuOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {isMenuOpen && (
                        <>
                            <div className="fixed inset-0 z-30" onClick={() => setIsMenuOpen(false)} />
                            <div className="absolute top-full left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-md shadow-xl z-40 max-h-32 overflow-y-auto">
                                {presets.map(p => (
                                    <div key={p.id} className="flex items-center justify-between hover:bg-white/5 group px-1">
                                        <button onClick={() => { onSelectPreset(p); setIsMenuOpen(false); }} className="flex-1 text-left py-1.5 px-2 text-[10px] font-mono text-slate-300 hover:text-white truncate">
                                            {p.name}
                                        </button>
                                        {!DEFAULT_REVERB_PRESETS.find(dp => dp.id === p.id) && (
                                            <button onClick={(e) => { e.stopPropagation(); onDeletePreset(p.id); }} className="p-1 text-slate-600 hover:text-red-400 transition-colors">
                                                <Trash2 size={10} />
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
                <button onClick={onSavePreset} className="p-1 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/20" title="Save Reverb Preset"><Save size={12} /></button>
            </div>

            <div className="flex items-center gap-3 mb-2">
                <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider w-12">Wetness</span>
                <div className="flex-1">
                    <Fader value={config.wetness} onChange={(v) => update('wetness', v)} color="#22d3ee" />
                </div>
                <span className="text-[10px] font-mono font-bold text-white w-8 text-right">{(config.wetness * 100).toFixed(0)}%</span>
            </div>

            <div className="grid grid-cols-3 gap-2">
                <div className="p-2 bg-white/5 rounded border border-white/5 flex flex-col gap-2">
                    <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500 uppercase tracking-widest"><ClockIcon size={10} /> Time</div>
                    <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Decay</span><span className="font-mono">{config.decay.toFixed(1)}s</span></div>
                        <Fader value={config.decay} min={0.1} max={10.0} step={0.1} onChange={(v) => update('decay', v)} color="#22d3ee" />
                    </div>
                    <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Pre-Delay</span><span className="font-mono">{config.preDelay.toFixed(0)}ms</span></div>
                        <Fader value={config.preDelay} min={0} max={200} step={5} onChange={(v) => update('preDelay', v)} color="#22d3ee" />
                    </div>
                </div>

                <div className="p-2 bg-white/5 rounded border border-white/5 flex flex-col gap-2">
                    <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500 uppercase tracking-widest"><Speaker size={10} /> Tone</div>
                    <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Damping</span><span className="font-mono">{(config.damping/1000).toFixed(1)}k</span></div>
                        <Fader value={config.damping} min={1000} max={20000} step={500} onChange={(v) => update('damping', v)} color="#facc15" />
                    </div>
                    <div className="h-8 flex items-center justify-center">
                        <canvas ref={canvasRef} width={80} height={32} className="w-full h-full opacity-50" />
                    </div>
                </div>

                <div className="p-2 bg-white/5 rounded border border-white/5 flex flex-col gap-2">
                    <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500 uppercase tracking-widest"><Wind size={10} /> Texture</div>
                    <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Diffusion</span><span className="font-mono">{(config.diffusion*100).toFixed(0)}%</span></div>
                        <Fader value={config.diffusion} min={0} max={1.0} step={0.05} onChange={(v) => update('diffusion', v)} color="#a855f7" />
                    </div>
                    <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Modulation</span><span className="font-mono">{(config.modulation*100).toFixed(0)}%</span></div>
                        <Fader value={config.modulation} min={0} max={1.0} step={0.05} onChange={(v) => update('modulation', v)} color="#f472b6" />
                    </div>
                </div>
            </div>
        </div>
    );
};

const ClockIcon = ({ size }: { size: number }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10"></circle>
        <polyline points="12 6 12 12 16 14"></polyline>
    </svg>
);

interface KickDesignerProps {
    config: KickConfig;
    onChange: (cfg: KickConfig) => void;
    volume: number;
    onVolumeChange: (vol: number) => void;
    isMuted: boolean;
    onMuteToggle: () => void;
    onTestKick: () => void;
    presets: KickPreset[];
    activePresetId: string;
    onSelectPreset: (preset: KickPreset) => void;
    onSavePreset: () => void;
    onDeletePreset: (id: string) => void;
}

const KickDesigner = ({ config, onChange, volume, onVolumeChange, isMuted, onMuteToggle, onTestKick, presets, activePresetId, onSelectPreset, onSavePreset, onDeletePreset }: KickDesignerProps) => {
    const update = (key: keyof KickConfig, val: any) => {
        onChange({ ...config, [key]: val });
    };

    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const activePreset = presets.find(p => p.id === activePresetId) || presets[0];

    return (
        <div className="bg-black/20 p-3 rounded-lg border border-white/5 space-y-4">
            
            <div className="flex items-center gap-2 pb-2 border-b border-white/5">
                <span className="text-[10px] font-bold text-slate-500 uppercase px-1 shrink-0">Kick</span>
                <div className="relative flex-1">
                    <button onClick={() => setIsMenuOpen(!isMenuOpen)} className="w-full flex items-center justify-between bg-slate-800/50 rounded-md px-2 py-1 border border-slate-700 hover:border-slate-500 text-[10px] text-white font-mono transition-colors">
                        <span>{activePreset ? activePreset.name : 'Custom'}</span>
                        <ChevronDown size={10} className={`transition-transform ${isMenuOpen ? 'rotate-180' : ''}`} />
                    </button>
                    
                    {isMenuOpen && (
                        <>
                            <div className="fixed inset-0 z-30" onClick={() => setIsMenuOpen(false)} />
                            <div className="absolute top-full left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-md shadow-xl z-40 max-h-32 overflow-y-auto">
                                {presets.map(p => (
                                    <div key={p.id} className="flex items-center justify-between hover:bg-white/5 group px-1">
                                        <button onClick={() => { onSelectPreset(p); setIsMenuOpen(false); }} className="flex-1 text-left py-1.5 px-2 text-[10px] font-mono text-slate-300 hover:text-white truncate">
                                            {p.name}
                                        </button>
                                        {!['default_kick', '808_boom', 'clicky_tech', 'soft_pulse'].includes(p.id) && ( 
                                            <button onClick={(e) => { e.stopPropagation(); onDeletePreset(p.id); }} className="p-1 text-slate-600 hover:text-red-400 transition-colors">
                                                <Trash2 size={10} />
                                            </button> 
                                        )}
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
                <button onClick={onSavePreset} className="p-1 rounded bg-rose-500/10 text-rose-400 border border-rose-500/30 hover:bg-rose-500/20" title="Save Kick Preset"><Save size={12} /></button>
            </div>

            <div className="flex items-center gap-3 mb-2">
                <button 
                    onClick={onMuteToggle}
                    className={`p-1.5 rounded ${isMuted ? 'text-red-400 bg-red-500/10' : 'text-slate-400 hover:text-white'}`}
                >
                    {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
                <div className="flex-1">
                    <div className="flex justify-between mb-1 text-[10px] font-bold text-rose-400 uppercase tracking-wider">
                        <span>Kick Master</span>
                        <span>{(volume * 100).toFixed(0)}%</span>
                    </div>
                    <Fader value={volume} onChange={onVolumeChange} color="#fb7185" />
                </div>
                <button 
                    onClick={onTestKick}
                    className="px-3 py-1.5 bg-rose-500/20 text-rose-400 hover:bg-rose-500 hover:text-white border border-rose-500/50 rounded text-[10px] font-bold uppercase transition-all"
                >
                    TEST
                </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
                <div className="p-2 bg-white/5 rounded border border-white/5 flex flex-col gap-2">
                    <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500 uppercase tracking-widest"><Waves size={10} /> Tone</div>
                    
                    <div className="flex gap-1">
                        <button onClick={() => update('waveType', 'sine')} className={`flex-1 py-1 text-[9px] rounded border ${config.waveType === 'sine' ? 'bg-rose-500 text-white border-rose-500' : 'border-slate-700 text-slate-500'}`}>SINE</button>
                        <button onClick={() => update('waveType', 'triangle')} className={`flex-1 py-1 text-[9px] rounded border ${config.waveType === 'triangle' ? 'bg-rose-500 text-white border-rose-500' : 'border-slate-700 text-slate-500'}`}>TRI</button>
                    </div>

                    <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Tune</span><span className="font-mono">{config.baseFreq}Hz</span></div>
                        <Fader value={config.baseFreq} min={30} max={80} step={1} onChange={(v) => update('baseFreq', v)} color="#fb7185" />
                    </div>
                </div>

                <div className="p-2 bg-white/5 rounded border border-white/5 flex flex-col gap-2">
                    <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500 uppercase tracking-widest"><Activity size={10} /> Shape</div>
                    
                    <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Punch</span><span className="font-mono">{(config.pitchDecay * 1000).toFixed(0)}ms</span></div>
                        <Fader value={config.pitchDecay} min={0.01} max={0.3} step={0.01} onChange={(v) => update('pitchDecay', v)} color="#fb7185" />
                    </div>
                    
                    <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Boom</span><span className="font-mono">{(config.ampDecay * 1000).toFixed(0)}ms</span></div>
                        <Fader value={config.ampDecay} min={0.1} max={1.5} step={0.05} onChange={(v) => update('ampDecay', v)} color="#fb7185" />
                    </div>
                </div>

                <div className="p-2 bg-white/5 rounded border border-white/5 flex flex-col gap-2">
                    <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500 uppercase tracking-widest"><Zap size={10} /> Color</div>
                    
                    <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Click</span><span className="font-mono">{(config.clickLevel * 100).toFixed(0)}%</span></div>
                        <Fader value={config.clickLevel} min={0} max={0.5} step={0.01} onChange={(v) => update('clickLevel', v)} color="#e2e8f0" />
                    </div>

                    <div>
                        <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Warmth</span><span className="font-mono">{config.saturation.toFixed(0)}%</span></div>
                        <Fader value={config.saturation} min={0} max={100} step={1} onChange={(v) => update('saturation', v)} color="#fbbf24" />
                    </div>
                </div>
            </div>
            
            <div className="px-1">
                <div className="flex justify-between text-[10px] text-slate-400 mb-0.5"><span>Smoothing Filter (LPF)</span><span className="font-mono">{config.lpfCutoff.toFixed(0)} Hz</span></div>
                <Fader value={config.lpfCutoff} min={100} max={5000} step={50} onChange={(v) => update('lpfCutoff', v)} color="#38bdf8" />
            </div>
        </div>
    );
};

interface ChannelRowProps {
  ch: HarmonicChannel;
  volume: number;
  isMuted: boolean;
  isActive: boolean;
  isHeartPulse: boolean;
  onVolumeChange: (id: string, val: number) => void;
  onMuteToggle: (id: string) => void;
}

const ChannelRow = React.memo(({ ch, volume, isMuted, isActive, isHeartPulse, onVolumeChange, onMuteToggle }: ChannelRowProps) => (
    <div className={`flex items-center gap-3 py-1 px-2 rounded hover:bg-white/5 transition-colors ${isActive ? 'bg-white/5 border-l-2 border-cyan-400' : ''}`}>
        <button 
            onClick={() => onMuteToggle(ch.id)}
            className={`shrink-0 p-1.5 rounded-full ${isMuted ? 'bg-red-500/10 text-red-400' : isActive ? 'text-cyan-400' : 'text-slate-500 hover:text-slate-300'}`}
        >
            {isMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
        </button>
        
        <div className="flex-1">
            <div className="flex justify-between items-end mb-1">
                <span className={`text-[9px] font-bold uppercase tracking-wider ${isActive ? 'text-white' : 'text-slate-500'}`}>
                    {ch.name}
                </span>
                <span className="text-[9px] font-mono text-slate-600">
                    {ch.freq.toFixed(2)} Hz
                </span>
            </div>
            <Fader value={volume} onChange={(v) => onVolumeChange(ch.id, v)} color={isActive ? '#22d3ee' : '#64748b'} disabled={isMuted} />
        </div>
    </div>
));

interface AccordionProps {
  type: string;
  color: string;
  title: string;
  channels: HarmonicChannel[];
  isExpanded: boolean;
  isStackMuted: boolean;
  onToggleExpand: (type: string) => void;
  onToggleStackMute: (type: string) => void;
  volumes: Record<string, number>;
  mutes: Record<string, boolean>;
  activeId: string | null;
  onVolumeChange: (id: string, v: number) => void;
  onMuteToggle: (id: string) => void;
  isSimulating: boolean;
  hasSignal: boolean;
  binauralFreq: number;
  isBinauralLocked: boolean;
  onBinauralChange: (val: number) => void;
  onBinauralLockToggle: () => void;
  // KICK PROPS
  kickConfig?: KickConfig;
  onKickConfigChange?: (cfg: KickConfig) => void;
  onTestKick?: () => void;
  // KICK PRESETS
  kickPresets?: KickPreset[];
  activeKickPresetId?: string;
  onSelectKickPreset?: (preset: KickPreset) => void;
  onSaveKickPreset?: () => void;
  onDeleteKickPreset?: (id: string) => void;
}

const Accordion = React.memo(({ 
  type, color, title, channels, 
  isExpanded, isStackMuted, onToggleExpand, onToggleStackMute,
  volumes, mutes, activeId, onVolumeChange, onMuteToggle, isSimulating, hasSignal,
  binauralFreq, isBinauralLocked, onBinauralChange, onBinauralLockToggle,
  kickConfig, onKickConfigChange, onTestKick,
  kickPresets, activeKickPresetId, onSelectKickPreset, onSaveKickPreset, onDeleteKickPreset
}: AccordionProps) => (
    <div className="border-b border-white/5 last:border-0">
      <div className="flex items-center justify-between p-3 bg-black/20 hover:bg-black/30 transition-colors">
        <button 
            onClick={() => onToggleExpand(type)}
            className="flex items-center gap-2 flex-1 text-left"
        >
            <div className={`w-1 h-6 rounded-full`} style={{ backgroundColor: color }} />
            <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-300">{title}</div>
            </div>
            {isExpanded ? <ChevronDown size={12} className="text-slate-500" /> : <ChevronRight size={12} className="text-slate-500" />}
        </button>
        
        <button 
             onClick={() => onToggleStackMute(type)}
             className={`px-2 py-0.5 rounded border text-[9px] ${
                 isStackMuted 
                 ? 'border-red-500/50 text-red-400 bg-red-500/10' 
                 : 'border-slate-700 text-slate-500 hover:border-slate-500'
             }`}
        >
            {isStackMuted ? 'MUTED' : 'ACTIVE'}
        </button>
      </div>
      
      {isExpanded && (
        <div className="p-2 bg-black/40 space-y-1">
            {type === 'HEART' && kickConfig && onKickConfigChange && onTestKick && kickPresets && activeKickPresetId && onSelectKickPreset && onSaveKickPreset && onDeleteKickPreset ? (
                <KickDesigner 
                    config={kickConfig} 
                    onChange={onKickConfigChange} 
                    volume={volumes['HEART_KICK'] ?? 0.8}
                    onVolumeChange={(v) => onVolumeChange('HEART_KICK', v)}
                    isMuted={!!mutes['HEART_KICK']}
                    onMuteToggle={() => onMuteToggle('HEART_KICK')}
                    onTestKick={onTestKick}
                    presets={kickPresets}
                    activePresetId={activeKickPresetId}
                    onSelectPreset={onSelectKickPreset}
                    onSavePreset={onSaveKickPreset}
                    onDeletePreset={onDeleteKickPreset}
                />
            ) : (
                <>
                    {type !== 'HEART' && (
                        <div className="mb-3 p-3 bg-white/5 rounded border border-white/5">
                            <div className="flex items-center justify-between mb-2">
                                <div className="flex items-center gap-2">
                                    <Headphones size={12} className={isBinauralLocked ? "text-slate-500" : "text-cyan-400"} />
                                    <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Binaural Entrainment</span>
                                </div>
                                <button 
                                    onClick={onBinauralLockToggle}
                                    className={`flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-bold border transition-all ${isBinauralLocked ? 'border-slate-600 text-slate-500' : 'border-cyan-500 text-cyan-400 bg-cyan-900/20'}`}
                                >
                                    {isBinauralLocked ? <Lock size={8} /> : <Unlock size={8} />}
                                    {isBinauralLocked ? "LOCKED" : "TUNING"}
                                </button>
                            </div>
                            <div className="flex justify-between items-center mb-1 px-1">
                                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Beat Frequency</span>
                                <span className={`text-[11px] font-mono font-bold ${isBinauralLocked ? "text-slate-500" : "text-cyan-400"}`}>
                                    {binauralFreq.toFixed(2)} Hz
                                </span>
                            </div>
                            <div className={`mt-1 transition-all duration-300 ${isBinauralLocked ? 'opacity-50 pointer-events-none grayscale' : 'opacity-100'}`}>
                                 <Fader value={binauralFreq} min={0.1} max={40} step={0.01} onChange={onBinauralChange} color={isBinauralLocked ? "#64748b" : "#22d3ee"} />
                                 <div className="flex justify-between text-[9px] text-slate-600 font-mono mt-1">
                                     <span>0.1 Hz (Delta)</span>
                                     <span>40.0 Hz (Gamma)</span>
                                 </div>
                            </div>
                            <div className="mt-2 text-[9px] font-mono text-slate-600 bg-black/20 px-2 py-1 rounded border border-white/5 text-center flex justify-between">
                                 <span>Carrier (L)</span>
                                 <span>+</span>
                                 <span className="text-cyan-600">{binauralFreq.toFixed(2)}Hz</span>
                                 <span>=</span>
                                 <span>Signal (R)</span>
                            </div>
                        </div>
                    )}
                    {channels.map((ch) => (
                        <ChannelRow 
                            key={ch.id} ch={ch} volume={volumes[ch.id] ?? ch.defaultVol}
                            isMuted={!!mutes[ch.id]} isActive={activeId === ch.id}
                            isHeartPulse={false}
                            onVolumeChange={onVolumeChange} onMuteToggle={onMuteToggle}
                        />
                    ))}
                </>
            )}
        </div>
      )}
    </div>
));

interface ControlSectionProps {
  title: string;
  icon: React.ReactNode;
  isExpanded: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
  headerAction?: React.ReactNode;
}

const ControlSection = ({ title, icon, isExpanded, onToggle, children, headerAction }: ControlSectionProps) => (
    <div className="border-b border-white/5 last:border-0 bg-black/20">
        <div 
            className="flex items-center justify-between p-3 hover:bg-white/5 transition-colors cursor-pointer select-none" 
            onClick={onToggle}
        >
            <div className="flex items-center gap-2">
                {icon}
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-300">{title}</span>
            </div>
            <div className="flex items-center gap-3">
                {headerAction && (
                    <div onClick={(e) => e.stopPropagation()}>
                        {headerAction}
                    </div>
                )}
                {isExpanded ? <ChevronDown size={12} className="text-slate-500" /> : <ChevronRight size={12} className="text-slate-500" />}
            </div>
        </div>
        
        {isExpanded && (
            <div className="px-3 pb-3 pt-0 animate-in slide-in-from-top-1 duration-200">
                <div className="mt-2">
                    {children}
                </div>
            </div>
        )}
    </div>
);

export const PlanetaryTunerModule: React.FC<Props> = ({
  metrics, bpm: externalBpm, coherence, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false); 
  const [localBpm, setLocalBpm] = useState(60); 
  const [activeId, setActiveId] = useState<string | null>(null);
  const [currentAperture, setCurrentAperture] = useState(0); 
  const [isApertureActive, setIsApertureActive] = useState(true); 
  
  const [volumes, setVolumes] = useState<Record<string, number>>(GENTLE_EARTH_PRESET.volumes);
  const [mutes, setMutes] = useState<Record<string, boolean>>(GENTLE_EARTH_PRESET.mutes);
  
  const [kickConfig, setKickConfig] = useState<KickConfig>(DEFAULT_KICK_CONFIG);
  const [kickPresets, setKickPresets] = useState<KickPreset[]>(DEFAULT_KICK_PRESETS);
  const [activeKickPresetId, setActiveKickPresetId] = useState<string>('default_kick');
  const [showKickSaveModal, setShowKickSaveModal] = useState(false);
  const [newKickPresetName, setNewKickPresetName] = useState('');
  const [isKickSaveDefault, setIsKickSaveDefault] = useState(false);

  const [reverbConfig, setReverbConfig] = useState<ReverbConfig>(DEFAULT_REVERB_CONFIG);
  const [reverbPresets, setReverbPresets] = useState<ReverbPreset[]>(DEFAULT_REVERB_PRESETS);
  const [activeReverbPresetId, setActiveReverbPresetId] = useState<string>('deep_space');
  const [showReverbSaveModal, setShowReverbSaveModal] = useState(false);
  const [newReverbPresetName, setNewReverbPresetName] = useState('');
  const [isReverbSaveDefault, setIsReverbSaveDefault] = useState(false);

  const [stackMutes, setStackMutes] = useState<Record<string, boolean>>({
    EARTH: false, HEART: false, COSMIC: true, FLOW: true, INSIGHT: true 
  });
  
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    HEART: true, EARTH: true, COSMIC: false, FLOW: false, INSIGHT: false,
    ADSR: true, APERTURE: true, REVERB: true
  });

  const [attackTime, setAttackTime] = useState(GENTLE_EARTH_PRESET.attackTime ?? 0.1);
  const [releaseTime, setReleaseTime] = useState(GENTLE_EARTH_PRESET.releaseTime ?? 0.5);

  const [binauralFreqs, setBinauralFreqs] = useState<Record<string, number>>(GENTLE_EARTH_PRESET.binauralFreqs || {
      EARTH: 7.83, COSMIC: 1.566, FLOW: 9.96, INSIGHT: 39.15, HEART: 0
  });
  const [binauralLocks, setBinauralLocks] = useState<Record<string, boolean>>({
      EARTH: true, COSMIC: true, FLOW: true, INSIGHT: true, HEART: true
  });

  const [presets, setPresets] = useState<Preset[]>([GENTLE_EARTH_PRESET]);
  const [activePresetId, setActivePresetId] = useState<string>(GENTLE_EARTH_PRESET.id);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [isPresetMenuOpen, setIsPresetMenuOpen] = useState(false);
  const [isSaveDefault, setIsSaveDefault] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscillatorsRef = useRef<Map<string, { l: OscillatorNode, r: OscillatorNode, g: GainNode }>>(new Map());
  const reverbNodeRef = useRef<ConvolverNode | null>(null);
  const reverbModLfoRef = useRef<OscillatorNode | null>(null); 
  const reverbDelayRef = useRef<DelayNode | null>(null);       
  
  const filterRef = useRef<BiquadFilterNode | null>(null); 
  const wetGainNodeRef = useRef<GainNode | null>(null);
  const dryGainNodeRef = useRef<GainNode | null>(null); 
  const limiterRef = useRef<DynamicsCompressorNode | null>(null); 
  const masterBusRef = useRef<GainNode | null>(null);
  
  const noiseBufferRef = useRef<AudioBuffer | null>(null);

  const lastBeatTimeRef = useRef<number>(0);
  const animationRef = useRef<number>(0);
  
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const loopDataRef = useRef({
      volumes: GENTLE_EARTH_PRESET.volumes,
      mutes: GENTLE_EARTH_PRESET.mutes,
      stackMutes: { EARTH: false, COSMIC: true, FLOW: true, INSIGHT: true, HEART: false } as Record<string, boolean>,
      isSimulating: false,
      localBpm: 60,
      externalBpm: 0,
      attackTime: 0.1,
      releaseTime: 0.5,
      coherence: 0,
      isApertureActive: true,
      kickConfig: DEFAULT_KICK_CONFIG
  });

  useEffect(() => {
      loopDataRef.current = {
          volumes, mutes, stackMutes, isSimulating, localBpm, externalBpm,
          attackTime, releaseTime, coherence: coherence, isApertureActive, kickConfig
      };
  }, [volumes, mutes, stackMutes, isSimulating, localBpm, externalBpm, attackTime, releaseTime, coherence, isApertureActive, kickConfig]);

  const handleVolumeChange = useCallback((id: string, val: number) => { setVolumes(prev => ({ ...prev, [id]: val })); }, []);
  const handleMuteToggle = useCallback((id: string) => { setMutes(prev => ({ ...prev, [id]: !prev[id] })); }, []);
  const handleToggleExpand = useCallback((type: string) => { setExpanded(prev => ({ ...prev, [type]: !prev[type] })); }, []);
  const handleToggleStackMute = useCallback((type: string) => { setStackMutes(prev => ({ ...prev, [type]: !prev[type] })); }, []);
  const handleBinauralChange = useCallback((type: string, val: number) => { setBinauralFreqs(prev => ({ ...prev, [type]: val })); }, []);
  const handleToggleBinauralLock = useCallback((type: string) => { setBinauralLocks(prev => ({ ...prev, [type]: !prev[type] })); }, []);

  useEffect(() => {
    const saved = localStorage.getItem('ppl_presets');
    const defaultId = localStorage.getItem('ppl_default_id');
    let loadedPresets = [GENTLE_EARTH_PRESET];
    if (saved) {
        try { 
            const parsed = JSON.parse(saved);
            const others = parsed.filter((p: Preset) => p.id !== 'default_gentle_earth');
            loadedPresets = [GENTLE_EARTH_PRESET, ...others];
        } catch (e) { console.error(e); }
    }
    setPresets(loadedPresets);
    if (defaultId) {
        const def = loadedPresets.find(p => p.id === defaultId);
        if (def) loadPreset(def);
    }

    const savedKicks = localStorage.getItem('ppl_kick_presets');
    const defaultKickId = localStorage.getItem('ppl_kick_default_id');
    if (savedKicks) {
        try {
            const parsedKicks = JSON.parse(savedKicks);
            setKickPresets(parsedKicks);
            if (defaultKickId) {
                const defKick = parsedKicks.find((p: KickPreset) => p.id === defaultKickId) 
                                || DEFAULT_KICK_PRESETS.find(p => p.id === defaultKickId);
                if (defKick) {
                    setKickConfig(defKick.config);
                    setActiveKickPresetId(defKick.id);
                }
            }
        } catch(e) {}
    } else if (defaultKickId) {
        const defKick = DEFAULT_KICK_PRESETS.find(p => p.id === defaultKickId);
        if (defKick) {
            setKickConfig(defKick.config);
            setActiveKickPresetId(defKick.id);
        }
    }

    const savedReverbs = localStorage.getItem('ppl_reverb_presets');
    const defaultReverbId = localStorage.getItem('ppl_reverb_default_id');
    if (savedReverbs) {
        try {
            const parsedReverbs = JSON.parse(savedReverbs);
            setReverbPresets(parsedReverbs);
            if (defaultReverbId) {
                const defRev = parsedReverbs.find((p: ReverbPreset) => p.id === defaultReverbId)
                               || DEFAULT_REVERB_PRESETS.find(p => p.id === defaultReverbId);
                if (defRev) {
                    setReverbConfig(defRev.config);
                    setActiveReverbPresetId(defRev.id);
                }
            }
        } catch(e) {}
    } else if (defaultReverbId) {
        const defRev = DEFAULT_REVERB_PRESETS.find(p => p.id === defaultReverbId);
        if (defRev) {
            setReverbConfig(defRev.config);
            setActiveReverbPresetId(defRev.id);
        }
    }
  }, []);

  const savePreset = () => {
    if (!newPresetName) return;
    const newPreset: Preset = {
      id: Date.now().toString(),
      name: newPresetName,
      volumes: { ...volumes }, mutes: { ...mutes }, 
      reverbConfig: reverbConfig,
      attackTime, releaseTime,
      timestamp: Date.now(), binauralFreqs: { ...binauralFreqs },
      kickConfig: kickConfig 
    };
    const updated = [...presets, newPreset];
    setPresets(updated);
    localStorage.setItem('ppl_presets', JSON.stringify(updated));
    if (isSaveDefault) localStorage.setItem('ppl_default_id', newPreset.id);
    setActivePresetId(newPreset.id);
    setNewPresetName('');
    setIsSaveDefault(false);
    setShowSaveModal(false);
  };

  const loadPreset = (p: Preset) => {
    setVolumes(prev => ({...prev, ...p.volumes}));
    setMutes(prev => {
        const next = { ...prev };
        ALL_CHANNELS.forEach(ch => {
            if (p.mutes && p.mutes[ch.id] !== undefined) next[ch.id] = p.mutes[ch.id];
            else if (next[ch.id] === undefined) next[ch.id] = false; 
        });
        if (p.mutes && p.mutes['HEART_KICK'] !== undefined) next['HEART_KICK'] = p.mutes['HEART_KICK'];
        return next;
    });
    if (p.id === 'default_gentle_earth') {
        setStackMutes({ EARTH: false, COSMIC: true, FLOW: true, INSIGHT: true, HEART: false });
    } else {
        setStackMutes({ EARTH: false, COSMIC: false, FLOW: false, INSIGHT: false, HEART: false });
    }
    
    if (p.reverbConfig) setReverbConfig(p.reverbConfig);
    if (p.attackTime !== undefined) setAttackTime(p.attackTime);
    if (p.releaseTime !== undefined) setReleaseTime(p.releaseTime);
    if (p.binauralFreqs) setBinauralFreqs(p.binauralFreqs);
    if (p.kickConfig) setKickConfig(p.kickConfig); 
    
    setActivePresetId(p.id);
    setIsPresetMenuOpen(false);
  };

  const deletePreset = (presetId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (presetId === 'default_gentle_earth') return;
    const updated = presets.filter(p => p.id !== presetId);
    setPresets(updated);
    localStorage.setItem('ppl_presets', JSON.stringify(updated));
    if (activePresetId === presetId) loadPreset(GENTLE_EARTH_PRESET);
    const currentDefault = localStorage.getItem('ppl_default_id');
    if (currentDefault === presetId) localStorage.removeItem('ppl_default_id');
  };

  const handleSaveKickPreset = () => {
      if (!newKickPresetName) return;
      const newPreset: KickPreset = {
          id: `kick_${Date.now()}`,
          name: newKickPresetName,
          config: { ...kickConfig }
      };
      const updated = [...kickPresets, newPreset];
      setKickPresets(updated);
      setActiveKickPresetId(newPreset.id);
      localStorage.setItem('ppl_kick_presets', JSON.stringify(updated));
      if (isKickSaveDefault) localStorage.setItem('ppl_kick_default_id', newPreset.id);
      setNewKickPresetName('');
      setIsKickSaveDefault(false);
      setShowKickSaveModal(false);
  };

  const handleDeleteKickPreset = (id: string) => {
      const updated = kickPresets.filter(p => p.id !== id);
      setKickPresets(updated);
      const currentDefault = localStorage.getItem('ppl_kick_default_id');
      if (currentDefault === id) localStorage.removeItem('ppl_kick_default_id');
      if (activeKickPresetId === id) {
          const fallback = updated[0] || DEFAULT_KICK_PRESETS[0];
          setActiveKickPresetId(fallback.id);
          setKickConfig(fallback.config);
      }
      localStorage.setItem('ppl_kick_presets', JSON.stringify(updated));
  };

  const handleSelectKickPreset = (preset: KickPreset) => {
      setKickConfig(preset.config);
      setActiveKickPresetId(preset.id);
  };

  const handleSaveReverbPreset = () => {
      if (!newReverbPresetName) return;
      const newPreset: ReverbPreset = {
          id: `reverb_${Date.now()}`,
          name: newReverbPresetName,
          config: { ...reverbConfig }
      };
      const updated = [...reverbPresets, newPreset];
      setReverbPresets(updated);
      setActiveReverbPresetId(newPreset.id);
      localStorage.setItem('ppl_reverb_presets', JSON.stringify(updated));
      if (isReverbSaveDefault) localStorage.setItem('ppl_reverb_default_id', newPreset.id);
      setNewReverbPresetName('');
      setIsReverbSaveDefault(false);
      setShowReverbSaveModal(false);
  };

  const handleDeleteReverbPreset = (id: string) => {
      const updated = reverbPresets.filter(p => p.id !== id);
      setReverbPresets(updated);
      const currentDefault = localStorage.getItem('ppl_reverb_default_id');
      if (currentDefault === id) localStorage.removeItem('ppl_reverb_default_id');
      if (activeReverbPresetId === id) {
          const fallback = updated[0] || DEFAULT_REVERB_PRESETS[0];
          setActiveReverbPresetId(fallback.id);
          setReverbConfig(fallback.config);
      }
      localStorage.setItem('ppl_reverb_presets', JSON.stringify(updated));
  };

  const handleSelectReverbPreset = (preset: ReverbPreset) => {
      setReverbConfig(preset.config);
      setActiveReverbPresetId(preset.id);
  };

  useEffect(() => {
    if (audioEnabled && isPowered) initAudio();
    else closeAudio();
    return () => closeAudio();
  }, [audioEnabled, isPowered]);

  useEffect(() => {
      if (audioCtxRef.current && reverbNodeRef.current) {
          reverbNodeRef.current.buffer = createReverbImpulse(audioCtxRef.current, reverbConfig);
      }
      
      if (audioCtxRef.current && reverbModLfoRef.current && wetGainNodeRef.current) {
          const now = audioCtxRef.current.currentTime;
          wetGainNodeRef.current.gain.setTargetAtTime(reverbConfig.wetness, now, 0.1);
      }
  }, [reverbConfig]);

  useEffect(() => {
      if (!audioCtxRef.current) return;
      oscillatorsRef.current.forEach((nodes, id) => {
          const type = id.split('_')[0];
          const channel = ALL_CHANNELS.find(c => c.id === id);
          if (channel && binauralFreqs[type] !== undefined) {
               const base = channel.freq * 32;
               const beat = binauralFreqs[type];
               nodes.r.frequency.setTargetAtTime(base + beat, audioCtxRef.current!.currentTime, 0.1);
          }
      });
  }, [binauralFreqs, audioEnabled]);

  const createReverbImpulse = (ctx: AudioContext, config: ReverbConfig) => {
      const rate = ctx.sampleRate;
      const length = Math.floor(rate * (config.decay + (config.preDelay / 1000)));
      const impulse = ctx.createBuffer(2, length, rate);
      const left = impulse.getChannelData(0);
      const right = impulse.getChannelData(1);
      
      const startSample = Math.floor((config.preDelay / 1000) * rate);

      let l1 = 0, r1 = 0;
      const dt = 1 / rate;
      const rc = 1 / (2 * Math.PI * config.damping);
      const alpha = dt / (rc + dt);

      for (let i = 0; i < length; i++) {
          if (i < startSample) {
              left[i] = 0;
              right[i] = 0;
              continue;
          }
          
          const n = (i - startSample) / (length - startSample); 
          const env = Math.pow(1 - n, 3); 

          const density = Math.max(0.02, config.diffusion); 
          let valL = 0, valR = 0;

          if (Math.random() < density) {
               valL = (Math.random() * 2 - 1) * env;
               valR = (Math.random() * 2 - 1) * env;
          }

          l1 = l1 + alpha * (valL - l1);
          r1 = r1 + alpha * (valR - r1);

          left[i] = l1;
          right[i] = r1;
      }
      return impulse;
  };

  const makeDistortionCurve = (amount: number) => {
      const k = typeof amount === 'number' ? amount : 50;
      const n_samples = 44100;
      const curve = new Float32Array(n_samples);
      const deg = Math.PI / 180;
      for (let i = 0; i < n_samples; ++i) {
          const x = (i * 2) / n_samples - 1;
          curve[i] = (3 + k) * x * 20 * deg / (Math.PI + k * Math.abs(x));
      }
      return curve;
  };

  const createWhiteNoiseBuffer = (ctx: AudioContext) => {
      const bufferSize = ctx.sampleRate * 2; 
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
          data[i] = Math.random() * 2 - 1;
      }
      return buffer;
  };

  const initAudio = () => {
    if (audioCtxRef.current) return;
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AudioContextClass();
    audioCtxRef.current = ctx;

    if (!noiseBufferRef.current) {
        noiseBufferRef.current = createWhiteNoiseBuffer(ctx);
    }

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6; limiter.knee.value = 12; limiter.ratio.value = 12; limiter.attack.value = 0.003; limiter.release.value = 0.25; 
    limiter.connect(ctx.destination);
    limiterRef.current = limiter;

    const masterBus = ctx.createGain();
    masterBus.gain.value = 1.0; 
    
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 200; 
    filter.Q.value = 0.7; 
    filterRef.current = filter;

    masterBus.connect(filter);
    filter.connect(limiter);
    masterBusRef.current = masterBus;

    const reverbNode = ctx.createConvolver();
    reverbNode.buffer = createReverbImpulse(ctx, reverbConfig);
    reverbNodeRef.current = reverbNode;
    
    const modDelay = ctx.createDelay();
    modDelay.delayTime.value = 0.01; 
    
    const modLfo = ctx.createOscillator();
    modLfo.type = 'sine';
    modLfo.frequency.value = 0.5; 
    
    const modLfoGain = ctx.createGain();
    modLfoGain.gain.value = reverbConfig.modulation * 0.005; 
    
    modLfo.connect(modLfoGain);
    modLfoGain.connect(modDelay.delayTime);
    modLfo.start();
    
    reverbModLfoRef.current = modLfo;
    reverbDelayRef.current = modDelay;

    const dryGain = ctx.createGain(); 
    dryGain.gain.value = 0.6; 
    dryGain.connect(masterBus);
    dryGainNodeRef.current = dryGain; 

    const wetGain = ctx.createGain(); 
    wetGain.gain.value = reverbConfig.wetness;
    
    reverbNode.connect(modDelay);
    modDelay.connect(wetGain);
    wetGain.connect(masterBus);
    wetGainNodeRef.current = wetGain;

    LATTICE_CHANNELS.forEach(ch => {
        const gain = ctx.createGain();
        gain.gain.value = 0;

        const oscL = ctx.createOscillator();
        const oscR = ctx.createOscillator();
        oscL.type = 'sine'; oscR.type = 'sine';

        const beat = binauralFreqs[ch.type] || (ch.binauralBeat || 0);
        oscL.frequency.value = ch.freq * 32;
        oscR.frequency.value = (ch.freq * 32) + beat;

        const panner = ctx.createStereoPanner();
        panner.pan.value = 0; 

        oscL.connect(gain);
        oscR.connect(gain);
        gain.connect(panner);
        panner.connect(dryGain); 
        panner.connect(reverbNode); 

        oscL.start();
        oscR.start();
        oscillatorsRef.current.set(ch.id, { l: oscL, r: oscR, g: gain });
    });
  };

  const closeAudio = () => {
    oscillatorsRef.current.forEach(v => {
        try { v.l.stop(); v.r.stop(); } catch(e){}
    });
    oscillatorsRef.current.clear();
    
    try {
        reverbModLfoRef.current?.stop();
    } catch(e) {}

    if (audioCtxRef.current) {
        audioCtxRef.current.close();
        audioCtxRef.current = null;
    }
  };

  const triggerHeartPulse = (time: number) => {
      if (!audioCtxRef.current || !dryGainNodeRef.current || !reverbNodeRef.current) return;
      const { stackMutes, mutes, volumes, kickConfig } = loopDataRef.current;
      if (stackMutes['HEART']) return;
      if (mutes['HEART_KICK']) return; 

      const ctx = audioCtxRef.current;
      const masterVol = (volumes['HEART_KICK'] ?? 0.8) * 0.8; 
      
      const osc = ctx.createOscillator();
      osc.type = kickConfig.waveType;
      
      const oscGain = ctx.createGain();
      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = kickConfig.lpfCutoff;
      lpf.Q.value = 1.0;

      const shaper = ctx.createWaveShaper();
      shaper.curve = makeDistortionCurve(kickConfig.saturation);
      shaper.oversample = '4x';

      osc.connect(oscGain);
      oscGain.connect(lpf);
      lpf.connect(shaper);
      
      const kickOut = ctx.createGain();
      kickOut.gain.value = 1.0; 
      shaper.connect(kickOut);
      
      kickOut.connect(dryGainNodeRef.current);
      kickOut.connect(reverbNodeRef.current);

      osc.frequency.setValueAtTime(kickConfig.pitchStart, time);
      osc.frequency.exponentialRampToValueAtTime(kickConfig.baseFreq, time + kickConfig.pitchDecay);

      oscGain.gain.setValueAtTime(0, time);
      oscGain.gain.linearRampToValueAtTime(masterVol, time + kickConfig.ampAttack);
      oscGain.gain.exponentialRampToValueAtTime(0.001, time + kickConfig.ampDecay);

      osc.start(time);
      osc.stop(time + kickConfig.ampDecay + 0.1);

      if (kickConfig.clickLevel > 0.01 && noiseBufferRef.current) {
          const noiseSrc = ctx.createBufferSource();
          noiseSrc.buffer = noiseBufferRef.current;
          
          const noiseFilter = ctx.createBiquadFilter();
          noiseFilter.type = 'highpass';
          noiseFilter.frequency.value = 1000; 

          const noiseGain = ctx.createGain();
          
          noiseSrc.connect(noiseFilter);
          noiseFilter.connect(noiseGain);
          
          noiseGain.connect(dryGainNodeRef.current);
          noiseGain.connect(reverbNodeRef.current);

          const clickVol = kickConfig.clickLevel * masterVol * 0.5;
          noiseGain.gain.setValueAtTime(clickVol, time);
          noiseGain.gain.exponentialRampToValueAtTime(0.001, time + 0.02); 

          noiseSrc.start(time);
          noiseSrc.stop(time + 0.05);
      }
  };

  useEffect(() => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const handleResize = () => {
          const dpr = window.devicePixelRatio || 1;
          const rect = container.getBoundingClientRect();
          canvas.style.width = `${rect.width}px`;
          canvas.style.height = `${rect.height}px`;
          canvas.width = rect.width * dpr;
          canvas.height = rect.height * dpr;
          ctx.scale(dpr, dpr);
      };
      handleResize();
      const resizeObserver = new ResizeObserver(() => handleResize());
      resizeObserver.observe(container);

      const loop = () => {
          const { isSimulating, localBpm, externalBpm, mutes, stackMutes, volumes, attackTime, releaseTime, coherence, isApertureActive } = loopDataRef.current;

          if (!audioCtxRef.current && audioEnabled) return;
          const now = audioCtxRef.current ? audioCtxRef.current.currentTime : Date.now()/1000;

          if (now < lastBeatTimeRef.current) lastBeatTimeRef.current = now;

          const normalizedCoh = Math.max(0, Math.min(1, coherence / 100));
          
          let targetCutoff = 22000; 
          
          if (isApertureActive) {
              targetCutoff = 300 + (Math.pow(normalizedCoh, 3) * 14700);
          }
          
          if (audioEnabled && audioCtxRef.current && filterRef.current) {
              filterRef.current.frequency.setTargetAtTime(targetCutoff, now, 0.8);
          }
          
          if (Math.random() > 0.9) {
              if (!isApertureActive) {
                  setCurrentAperture(100);
              } else {
                  setCurrentAperture(Math.round(normalizedCoh * 100));
              }
          }

          const effectiveBpm = isSimulating ? localBpm : (externalBpm || 0);
          const hasSignal = effectiveBpm > 0;

          if (!hasSignal) {
              if (audioCtxRef.current) {
                  oscillatorsRef.current.forEach((node) => {
                      try { node.g.gain.setTargetAtTime(0, now, 0.5); } catch(e) {}
                  });
              }
              setActiveId(null);
              const w = canvas.width / (window.devicePixelRatio || 1);
              const h = canvas.height / (window.devicePixelRatio || 1);
              renderVisuals(ctx, w, h, null, 0, false, effectiveBpm, stackMutes);
              animationRef.current = requestAnimationFrame(loop);
              return;
          }

          const beatInterval = 60 / effectiveBpm;
          if (now - lastBeatTimeRef.current >= beatInterval) {
              lastBeatTimeRef.current = now;
              if (audioEnabled && audioCtxRef.current) triggerHeartPulse(now);
          }

          const exciterFreq = effectiveBpm / 60;
          let winnerId: string | null = null;
          const hits: { id: string, type: LatticeType }[] = [];

          LATTICE_CHANNELS.forEach(ch => {
              if (mutes[ch.id]) return;
              if (stackMutes[ch.type]) return;
              const ratio = ch.freq / exciterFreq;
              if (Math.abs(ratio - Math.round(ratio)) < 0.05) hits.push({ id: ch.id, type: ch.type });
          });

          if (hits.length > 0) {
              const priority = ['EARTH', 'COSMIC', 'FLOW', 'INSIGHT'];
              for (const p of priority) {
                  const found = hits.find(h => h.type === p);
                  if (found) { winnerId = found.id; break; }
              }
          }
          setActiveId(winnerId);

          if (audioEnabled && audioCtxRef.current) {
              oscillatorsRef.current.forEach((node, id) => {
                  const isWinner = id === winnerId;
                  const rawVol = volumes[id] || 0;
                  const safeVol = rawVol * HEADROOM_SCALER;
                  node.g.gain.setTargetAtTime(isWinner ? safeVol : 0, now, isWinner ? attackTime : releaseTime);
              });
          }

          const timeDelta = Math.max(0, now - lastBeatTimeRef.current);
          const w = canvas.width / (window.devicePixelRatio || 1);
          const h = canvas.height / (window.devicePixelRatio || 1);
          renderVisuals(ctx, w, h, winnerId, timeDelta, true, effectiveBpm, stackMutes);

          animationRef.current = requestAnimationFrame(loop);
      };

      const renderVisuals = (ctx: CanvasRenderingContext2D, w: number, h: number, winnerId: string | null, timeSinceBeat: number, active: boolean, bpm: number, stacks: Record<string, boolean>) => {
          const safeW = safe(w); const safeH = safe(h); if (safeW === 0 || safeH === 0) return;
          const cx = safeW / 2; const cy = safeH / 2;
          ctx.fillStyle = 'rgba(10, 10, 12, 0.2)'; ctx.fillRect(0, 0, safeW, safeH);

          if (active && !stacks['HEART']) {
              const beatProgress = safe(timeSinceBeat / (60 / bpm)); 
              if (beatProgress >= 0 && beatProgress < 1) {
                  for(let i=0; i<3; i++) {
                      ctx.beginPath();
                      const radius = beatProgress * (Math.min(safeW, safeH)/2) * (1 - i*0.1);
                      ctx.arc(cx, cy, Math.max(0, radius), 0, Math.PI * 2);
                      ctx.strokeStyle = `rgba(251, 113, 133, ${ (1 - beatProgress) * 0.5 })`;
                      ctx.lineWidth = 2; ctx.stroke();
                  }
              }
          }

          const maxFreq = 55; const maxRadius = Math.min(safeW, safeH) / 2 * 0.9;
          LATTICE_CHANNELS.forEach(ch => {
              const r = (ch.freq / maxFreq) * maxRadius;
              const isActive = ch.id === winnerId;
              let color = '#ffffff';
              if (ch.type === 'EARTH') color = '#2dd4bf'; if (ch.type === 'COSMIC') color = '#a855f7';
              if (ch.type === 'FLOW') color = '#facc15'; if (ch.type === 'INSIGHT') color = '#f8fafc';

              ctx.beginPath(); ctx.arc(cx, cy, Math.max(0, safe(r)), 0, Math.PI * 2);
              if (isActive) {
                  ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.shadowBlur = 15; ctx.shadowColor = color; ctx.setLineDash([]); ctx.stroke();
                  ctx.beginPath(); const wobble = Math.sin(Date.now() / 100) * 5; ctx.arc(cx, cy, Math.max(0, safe(r + wobble)), 0, Math.PI * 2); ctx.lineWidth = 1; ctx.stroke();
              } else {
                  if (stacks[ch.type]) return;
                  ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.shadowBlur = 0; ctx.globalAlpha = 0.15;
                  if (ch.type === 'EARTH') ctx.setLineDash([5, 5]); else if (ch.type === 'COSMIC') ctx.setLineDash([2, 8]); else if (ch.type === 'FLOW') ctx.setLineDash([1, 4]); else ctx.setLineDash([]);
                  ctx.stroke(); ctx.globalAlpha = 1.0;
              }
              ctx.setLineDash([]); ctx.shadowBlur = 0;
          });

          const time = Date.now() / 1000; const earthRadius = 14;
          const earthGrad = ctx.createRadialGradient(cx - 5, cy - 5, 2, cx, cy, earthRadius);
          earthGrad.addColorStop(0, '#60a5fa'); earthGrad.addColorStop(0.4, '#2563eb'); earthGrad.addColorStop(1, '#1e3a8a');   
          ctx.beginPath(); ctx.arc(cx, cy, earthRadius, 0, Math.PI * 2); ctx.fillStyle = earthGrad; ctx.shadowBlur = 25; ctx.shadowColor = '#3b82f6'; ctx.fill(); ctx.shadowBlur = 0;
          ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, earthRadius, 0, Math.PI * 2); ctx.clip(); ctx.fillStyle = '#15803d'; ctx.globalAlpha = 0.85;
          const numLands = 3;
          for(let i=0; i<numLands; i++) {
              const offset = i * ((Math.PI * 2) / numLands); const rotation = (time * 0.25) + offset; 
              const xPos = Math.sin(rotation) * (earthRadius * 0.9); const yPos = Math.cos(rotation * 0.7) * (earthRadius * 0.35);
              const landSize = earthRadius * 0.65; ctx.beginPath(); ctx.arc(cx + xPos, cy + yPos, landSize, 0, Math.PI*2); ctx.fill();
          }
          ctx.restore();
          ctx.beginPath(); ctx.arc(cx - 4, cy - 4, earthRadius * 0.25, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255, 255, 255, 0.2)'; ctx.filter = 'blur(1px)'; ctx.fill(); ctx.filter = 'none';
      };

      loop();
      return () => { cancelAnimationFrame(animationRef.current); resizeObserver.disconnect(); };
  }, [audioEnabled, isPowered]);

  const displayBpm = isSimulating ? localBpm : (externalBpm || 0);
  const hasSignal = displayBpm > 0;
  const currentPresetName = presets.find(p => p.id === activePresetId)?.name || 'Custom';

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Planetary Phase Lock" 
      subtitle="Protocol v4.3 (Signal Switch)"
      icon={<Globe className="text-cyan-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      customControls={
          <button 
              onClick={(e) => { e.stopPropagation(); setAudioEnabled(!audioEnabled); }}
              className={`w-6 h-6 flex items-center justify-center rounded-full border ${mode.modalBorder} ${audioEnabled ? 'bg-cyan-500 text-white border-cyan-500' : 'text-slate-500 hover:text-white'}`}
          >
              {audioEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
          </button>
      }
      headerContent={
          <div className="flex items-center gap-2">
              <Anchor size={10} className="text-cyan-400 animate-pulse" />
              <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400">Harmonic Console</span>
          </div>
      }
    >
        <div ref={containerRef} className={`h-64 w-full rounded-t-xl border-x border-t ${mode.modalBorder} bg-black relative overflow-hidden shadow-inner flex items-center justify-center`}>
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />
            <div className="absolute bottom-4 left-0 right-0 text-center pointer-events-none px-4">
                 <p className="text-[8px] text-slate-500 tracking-[0.2em] uppercase font-bold">
                     {!hasSignal ? "SYSTEM IDLE. WAITING FOR SIGNAL..." : activeId ? `LOCKED: ${LATTICE_CHANNELS.find(c => c.id === activeId)?.name}` : "Drifting... Tune your heart to the lattice."}
                 </p>
            </div>
        </div>

        <div className={`rounded-b-xl border-x border-b border-t ${mode.modalBorder} bg-[#050505] flex flex-col relative`}>
            
            <div className="flex items-center gap-2 p-3 bg-black/40 border-b border-white/5 relative z-20">
                <span className="text-[9px] font-bold text-slate-500 uppercase px-2 shrink-0">Presets</span>
                <div className="relative flex-1">
                    <button onClick={() => setIsPresetMenuOpen(!isPresetMenuOpen)} className="w-full flex items-center justify-between bg-slate-800/50 rounded-lg px-3 py-1.5 border border-slate-700 hover:border-slate-500 text-[10px] text-white font-mono">
                        <span>{currentPresetName}</span>
                        <ChevronDown size={12} className={`transition-transform ${isPresetMenuOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {isPresetMenuOpen && (
                        <>
                            <div className="fixed inset-0 z-30" onClick={() => setIsPresetMenuOpen(false)} />
                            <div className="absolute top-full left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl z-40 max-h-48 overflow-y-auto">
                                {presets.map(p => (
                                    <div key={p.id} className="flex items-center justify-between hover:bg-white/5 group px-2">
                                        <button onClick={() => loadPreset(p)} className="flex-1 text-left py-2 px-2 text-[10px] font-mono text-slate-300 hover:text-white">{p.name}</button>
                                        {p.id !== 'default_gentle_earth' && ( <button onClick={(e) => deletePreset(p.id, e)} className="p-1.5 text-slate-600 hover:text-red-400 transition-colors"><Trash2 size={12} /></button> )}
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
                <button onClick={() => setShowSaveModal(true)} className="p-1.5 rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 hover:bg-cyan-500/20" title="Save Current Settings"><Save size={14} /></button>
            </div>

            <div className="p-3 border-b border-white/5 bg-slate-900/30">
                 <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                        {isSimulating ? <Activity size={12} className="text-rose-400" /> : <Radio size={12} className="text-emerald-400" />}
                        <span className={`text-[10px] font-bold uppercase tracking-wider ${isSimulating ? 'text-rose-400' : 'text-emerald-400'}`}>
                            {isSimulating ? 'Simulator' : 'Live Source'}
                        </span>
                    </div>
                    {!hasSignal && !isSimulating && ( <span className="text-[9px] font-bold text-rose-500 uppercase tracking-widest border border-rose-500/50 px-1.5 py-0.5 rounded bg-rose-500/10">NO SIGNAL</span> )}
                    {hasSignal && !isSimulating && ( <span className="text-[9px] font-bold text-emerald-500 uppercase tracking-widest border border-emerald-500/50 px-1.5 py-0.5 rounded bg-emerald-500/10">LIVE FEED</span> )}
                    <button onClick={() => setIsSimulating(!isSimulating)} className={`w-6 h-6 flex items-center justify-center rounded-full transition-all ${isSimulating ? 'bg-rose-500 text-white shadow-[0_0_10px_rgba(244,63,94,0.5)]' : 'bg-slate-800 text-slate-500 hover:text-white'}`} title={isSimulating ? "Stop Simulator (Use Live)" : "Start Simulator"}><Power size={10} /></button>
                 </div>
                 <div className={`flex items-center gap-3 transition-all duration-300 ${isSimulating ? 'opacity-100' : 'opacity-60 grayscale'}`}>
                     <div className="flex-1"><Fader value={localBpm} min={40} max={100} step={0.1} onChange={setLocalBpm} color="#fb7185" disabled={!isSimulating} /></div>
                     <div className="flex flex-col items-end min-w-[3rem]"><span className={`text-base font-mono font-bold leading-none ${isSimulating ? 'text-white' : 'text-emerald-400'}`}>{displayBpm.toFixed(1)}</span><span className="text-[9px] text-slate-500 font-bold uppercase">BPM</span></div>
                 </div>
            </div>

            <div className="flex-1">
                <div className="p-3 border-b border-white/5 bg-black/20 flex items-center gap-2">
                    <Settings2 size={12} className="text-slate-400" />
                    <span className="text-[10px] font-bold uppercase tracking-widest text-slate-300">Additive Synthesis Engine</span>
                </div>
                
                <Accordion type="HEART" color="#fb7185" title="CARDIAC KICK (50Hz)" channels={HEART_CHANNELS} isExpanded={expanded['HEART']} isStackMuted={stackMutes['HEART']} onToggleExpand={handleToggleExpand} onToggleStackMute={handleToggleStackMute} volumes={volumes} mutes={mutes} activeId={activeId} onVolumeChange={handleVolumeChange} onMuteToggle={handleMuteToggle} isSimulating={isSimulating} hasSignal={hasSignal} binauralFreq={binauralFreqs['HEART']} isBinauralLocked={binauralLocks['HEART']} onBinauralChange={(val) => handleBinauralChange('HEART', val)} onBinauralLockToggle={() => handleToggleBinauralLock('HEART')} 
                    kickConfig={kickConfig} onKickConfigChange={setKickConfig} onTestKick={() => { if(audioEnabled && audioCtxRef.current) triggerHeartPulse(audioCtxRef.current.currentTime); }}
                    kickPresets={kickPresets} activeKickPresetId={activeKickPresetId} onSelectKickPreset={handleSelectKickPreset} onSaveKickPreset={() => setShowKickSaveModal(true)} onDeleteKickPreset={handleDeleteKickPreset}
                />
                <Accordion type="EARTH" color="#2dd4bf" title="EARTH (Theta 7.83Hz)" channels={SCHUMANN_CHANNELS} isExpanded={expanded['EARTH']} isStackMuted={stackMutes['EARTH']} onToggleExpand={handleToggleExpand} onToggleStackMute={handleToggleStackMute} volumes={volumes} mutes={mutes} activeId={activeId} onVolumeChange={handleVolumeChange} onMuteToggle={handleMuteToggle} isSimulating={isSimulating} hasSignal={hasSignal} binauralFreq={binauralFreqs['EARTH']} isBinauralLocked={binauralLocks['EARTH']} onBinauralChange={(val) => handleBinauralChange('EARTH', val)} onBinauralLockToggle={() => handleToggleBinauralLock('EARTH')} />
                <Accordion type="COSMIC" color="#a855f7" title="COSMIC (Delta 1.5Hz)" channels={FIFTHS_CHANNELS} isExpanded={expanded['COSMIC']} isStackMuted={stackMutes['COSMIC']} onToggleExpand={handleToggleExpand} onToggleStackMute={handleToggleStackMute} volumes={volumes} mutes={mutes} activeId={activeId} onVolumeChange={handleVolumeChange} onMuteToggle={handleMuteToggle} isSimulating={isSimulating} hasSignal={hasSignal} binauralFreq={binauralFreqs['COSMIC']} isBinauralLocked={binauralLocks['COSMIC']} onBinauralChange={(val) => handleBinauralChange('COSMIC', val)} onBinauralLockToggle={() => handleToggleBinauralLock('COSMIC')} />
                <Accordion type="FLOW" color="#facc15" title="FLOW (Alpha 9.96Hz)" channels={PHI_CHANNELS} isExpanded={expanded['FLOW']} isStackMuted={stackMutes['FLOW']} onToggleExpand={handleToggleExpand} onToggleStackMute={handleToggleStackMute} volumes={volumes} mutes={mutes} activeId={activeId} onVolumeChange={handleVolumeChange} onMuteToggle={handleMuteToggle} isSimulating={isSimulating} hasSignal={hasSignal} binauralFreq={binauralFreqs['FLOW']} isBinauralLocked={binauralLocks['FLOW']} onBinauralChange={(val) => handleBinauralChange('FLOW', val)} onBinauralLockToggle={() => handleToggleBinauralLock('FLOW')} />
                <Accordion type="INSIGHT" color="#f8fafc" title="INSIGHT (Gamma 39Hz)" channels={OVERTONE_CHANNELS} isExpanded={expanded['INSIGHT']} isStackMuted={stackMutes['INSIGHT']} onToggleExpand={handleToggleExpand} onToggleStackMute={handleToggleStackMute} volumes={volumes} mutes={mutes} activeId={activeId} onVolumeChange={handleVolumeChange} onMuteToggle={handleMuteToggle} isSimulating={isSimulating} hasSignal={hasSignal} binauralFreq={binauralFreqs['INSIGHT']} isBinauralLocked={binauralLocks['INSIGHT']} onBinauralChange={(val) => handleBinauralChange('INSIGHT', val)} onBinauralLockToggle={() => handleToggleBinauralLock('INSIGHT')} />
                
                <ControlSection 
                    title="Envelope Dynamics (ADSR)" 
                    icon={<Activity size={12} className="text-emerald-400" />}
                    isExpanded={expanded['ADSR']}
                    onToggle={() => handleToggleExpand('ADSR')}
                >
                    <div className="flex gap-4 pt-1">
                        <div className="flex-1">
                             <div className="flex justify-between mb-1"><span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Attack</span><span className="text-[9px] font-mono font-bold text-emerald-400">{attackTime.toFixed(2)}s</span></div>
                             <Fader value={attackTime} min={0.01} max={2.0} step={0.01} onChange={setAttackTime} color="#34d399" />
                        </div>
                        <div className="flex-1">
                             <div className="flex justify-between mb-1"><span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Release</span><span className="text-[9px] font-mono font-bold text-emerald-400">{releaseTime.toFixed(2)}s</span></div>
                             <Fader value={releaseTime} min={0.1} max={5.0} step={0.1} onChange={setReleaseTime} color="#34d399" />
                        </div>
                    </div>
                </ControlSection>

                <ControlSection 
                    title="Aural Aperture (Coherence Gate)" 
                    icon={<Aperture size={12} className={isApertureActive ? "text-cyan-400" : "text-slate-500"} />}
                    isExpanded={expanded['APERTURE']}
                    onToggle={() => handleToggleExpand('APERTURE')}
                    headerAction={
                        <button 
                            onClick={() => setIsApertureActive(!isApertureActive)}
                            className={`px-2 py-0.5 rounded text-[9px] font-bold border transition-colors ${isApertureActive ? 'bg-cyan-900/30 text-cyan-400 border-cyan-500/50' : 'bg-slate-800 text-slate-400 border-slate-600'}`}
                        >
                            {isApertureActive ? "AUTO" : "BYPASS"}
                        </button>
                    }
                >
                    <div className="flex items-center gap-4 pt-1">
                        <div className="flex-1 bg-slate-800 h-2 rounded-full overflow-hidden relative">
                            <div 
                                className={`h-full transition-all duration-300 ${!isApertureActive ? 'bg-slate-400' : 'bg-cyan-400 shadow-[0_0_10px_#22d3ee]'}`} 
                                style={{ width: `${currentAperture}%` }} 
                            />
                        </div>
                        <div className="flex flex-col items-end min-w-[3rem]">
                            <span className={`text-sm font-mono font-bold ${!isApertureActive ? 'text-slate-400' : currentAperture > 80 ? 'text-cyan-400' : currentAperture > 40 ? 'text-yellow-400' : 'text-slate-500'}`}>
                                {currentAperture.toFixed(0)}%
                            </span>
                            <span className="text-[9px] text-slate-500 font-bold uppercase">{!isApertureActive ? "BYPASSED" : "OPEN"}</span>
                        </div>
                    </div>
                    <div className="flex justify-between text-[9px] text-slate-500 mt-1 uppercase font-bold tracking-wider">
                        <span>Muffled (Low Coherence)</span>
                        <span>Clear (High Coherence)</span>
                    </div>
                </ControlSection>

                <ControlSection 
                    title="Acoustic Space" 
                    icon={<Sparkles size={12} className="text-cyan-400" />}
                    isExpanded={expanded['REVERB']}
                    onToggle={() => handleToggleExpand('REVERB')}
                >
                    <ReverbDesigner 
                        config={reverbConfig} 
                        onChange={setReverbConfig} 
                        presets={reverbPresets}
                        activePresetId={activeReverbPresetId}
                        onSelectPreset={handleSelectReverbPreset}
                        onSavePreset={() => setShowReverbSaveModal(true)}
                        onDeletePreset={handleDeleteReverbPreset}
                    />
                </ControlSection>
            </div>

            {showSaveModal && (
                <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex justify-center items-start pt-4 z-50 rounded-b-xl">
                    <div className="bg-[#1a1a1e] p-4 rounded-xl border border-white/10 w-64 shadow-2xl">
                        <h3 className="text-white text-xs font-bold mb-3 uppercase tracking-wider">Save Profile</h3>
                        <input type="text" placeholder="e.g. Deep Meditation" className="w-full bg-black/50 border border-white/20 rounded p-2 text-white text-xs mb-3 focus:outline-none focus:border-cyan-400" value={newPresetName} onChange={(e) => setNewPresetName(e.target.value)} autoFocus />
                        <div className="flex items-center gap-2 mb-4 cursor-pointer group" onClick={() => setIsSaveDefault(!isSaveDefault)}>
                            <div className={`w-3 h-3 rounded border flex items-center justify-center transition-colors ${isSaveDefault ? 'bg-cyan-500 border-cyan-500' : 'border-slate-600 group-hover:border-slate-400'}`}>{isSaveDefault && <Check size={8} className="text-black stroke-[3]" />}</div>
                            <span className={`text-[9px] font-bold uppercase tracking-wider ${isSaveDefault ? 'text-cyan-400' : 'text-slate-500 group-hover:text-slate-300'}`}>Set as startup default</span>
                        </div>
                        <div className="flex justify-end gap-2"><button onClick={() => setShowSaveModal(false)} className="px-3 py-1.5 text-slate-400 hover:text-white text-[10px] uppercase font-bold">Cancel</button><button onClick={savePreset} className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-[10px] uppercase font-bold">Save</button></div>
                    </div>
                </div>
            )}

            {showKickSaveModal && (
                <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex justify-center items-center z-50 rounded-b-xl">
                    <div className="bg-[#1a1a1e] p-4 rounded-xl border border-white/10 w-64 shadow-2xl">
                        <h3 className="text-white text-xs font-bold mb-3 uppercase tracking-wider">Save Kick Preset</h3>
                        <input type="text" placeholder="e.g. Custom Thump" className="w-full bg-black/50 border border-white/20 rounded p-2 text-white text-xs mb-3 focus:outline-none focus:border-rose-400" value={newKickPresetName} onChange={(e) => setNewKickPresetName(e.target.value)} autoFocus />
                        
                        <div className="flex items-center gap-2 mb-4 cursor-pointer group" onClick={() => setIsKickSaveDefault(!isKickSaveDefault)}>
                            <div className={`w-3 h-3 rounded border flex items-center justify-center transition-colors ${isKickSaveDefault ? 'bg-rose-500 border-rose-500' : 'border-slate-600 group-hover:border-slate-400'}`}>{isKickSaveDefault && <Check size={8} className="text-black stroke-[3]" />}</div>
                            <span className={`text-[9px] font-bold uppercase tracking-wider ${isKickSaveDefault ? 'text-rose-400' : 'text-slate-500 group-hover:text-slate-300'}`}>Set as default kick</span>
                        </div>

                        <div className="flex justify-end gap-2"><button onClick={() => setShowKickSaveModal(false)} className="px-3 py-1.5 text-slate-400 hover:text-white text-[10px] uppercase font-bold">Cancel</button><button onClick={handleSaveKickPreset} className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded text-[10px] uppercase font-bold">Save</button></div>
                    </div>
                </div>
            )}

            {showReverbSaveModal && (
                <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex justify-center items-center z-50 rounded-b-xl">
                    <div className="bg-[#1a1a1e] p-4 rounded-xl border border-white/10 w-64 shadow-2xl">
                        <h3 className="text-white text-xs font-bold mb-3 uppercase tracking-wider">Save Reverb Preset</h3>
                        <input type="text" placeholder="e.g. Cathedral" className="w-full bg-black/50 border border-white/20 rounded p-2 text-white text-xs mb-3 focus:outline-none focus:border-cyan-400" value={newReverbPresetName} onChange={(e) => setNewReverbPresetName(e.target.value)} autoFocus />
                        
                        <div className="flex items-center gap-2 mb-4 cursor-pointer group" onClick={() => setIsReverbSaveDefault(!isReverbSaveDefault)}>
                            <div className={`w-3 h-3 rounded border flex items-center justify-center transition-colors ${isReverbSaveDefault ? 'bg-cyan-500 border-cyan-500' : 'border-slate-600 group-hover:border-slate-400'}`}>{isReverbSaveDefault && <Check size={8} className="text-black stroke-[3]" />}</div>
                            <span className={`text-[9px] font-bold uppercase tracking-wider ${isReverbSaveDefault ? 'text-cyan-400' : 'text-slate-500 group-hover:text-slate-300'}`}>Set as default space</span>
                        </div>

                        <div className="flex justify-end gap-2"><button onClick={() => setShowReverbSaveModal(false)} className="px-3 py-1.5 text-slate-400 hover:text-white text-[10px] uppercase font-bold">Cancel</button><button onClick={handleSaveReverbPreset} className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-[10px] uppercase font-bold">Save</button></div>
                    </div>
                </div>
            )}
        </div>

    </ModuleWrapper>
  );
};
