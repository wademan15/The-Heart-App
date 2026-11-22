
import React from 'react';
import { Heart } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  bpm: number;
  mode: any;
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

export const PulseModule: React.FC<Props> = ({
  bpm, mode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  
  const beatDuration = bpm > 0 ? 60 / Math.max(1, bpm) : 0;

  const textStyle = {
      animation: bpm > 0 ? `pulse-text ${beatDuration}s ease-in-out infinite` : 'none',
      textShadow: bpm > 0 ? '0 0 20px rgba(239, 68, 68, 0.6)' : 'none'
  };

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Pulse Rate" 
      subtitle="Ventricular Rhythm"
      icon={<Heart className="text-red-500" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        isMinimized ? (
            <span className="text-[9px] font-bold text-red-500 uppercase tracking-widest">
                {bpm > 0 ? `${bpm} BPM` : '--'}
            </span>
        ) : null
      }
    >
        <style>{`
            @keyframes pulse-text {
                0%, 100% { transform: scale(1); opacity: 1; }
                50% { transform: scale(1.05); opacity: 0.9; text-shadow: 0 0 30px rgba(239, 68, 68, 0.8); }
            }
        `}</style>

        <div className="flex flex-col items-center justify-center relative overflow-hidden min-h-[160px]">
            
            <div className="relative z-10 flex items-baseline gap-3" style={textStyle}>
                <span className={`text-7xl font-bold ${mode.text} tracking-tighter tabular-nums`}>
                    {bpm > 0 ? bpm : '--'}
                </span>
                <span className={`text-sm text-red-500 font-bold uppercase tracking-widest`}>BPM</span>
            </div>
            
            {bpm > 0 && (
                <div className="mt-4 flex items-center gap-2 px-3 py-1 bg-red-500/10 rounded-full border border-red-500/20">
                    <div className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                    <span className="text-[9px] font-mono text-red-400 uppercase tracking-wider font-bold">Live Signal</span>
                </div>
            )}
        </div>
    </ModuleWrapper>
  );
};
