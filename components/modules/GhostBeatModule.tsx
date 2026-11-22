
import React, { useEffect, useRef } from 'react';
import { ModuleWrapper } from '../ModuleWrapper';
import { Eye, Zap } from 'lucide-react';

interface Props {
    lastBeatTime: number; // Timestamp of the last real beat
    predictedNextRR: number; // The Oracle's prediction (e.g., 850ms)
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

const safe = (n: number) => Number.isFinite(n) ? n : 0;

export const GhostBeatModule: React.FC<Props> = ({ 
    lastBeatTime, predictedNextRR, mode, theme, isDarkMode,
    id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered 
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let frameId: number;
        
        const render = () => {
            // Setup Canvas
            const parent = canvas.parentElement;
            if (parent) {
                const dpr = window.devicePixelRatio || 1;
                const rect = parent.getBoundingClientRect();
                if (canvas.width !== rect.width * dpr || canvas.height !== rect.height * dpr) {
                    canvas.width = rect.width * dpr;
                    canvas.height = rect.height * dpr;
                    ctx.scale(dpr, dpr);
                }
            }
            
            const w = safe(canvas.width / (window.devicePixelRatio || 1));
            const h = safe(canvas.height / (window.devicePixelRatio || 1));
            const cx = w / 2;
            const cy = h / 2;

            ctx.clearRect(0, 0, w, h);
            
            const now = Date.now();
            const timeSinceBeat = now - lastBeatTime;
            
            // Calculate Progress to the Ghost Beat (0.0 to 1.0)
            const progress = Math.min(1, Math.max(0, timeSinceBeat / predictedNextRR));
            
            // 1. THE REAL BEAT (Expanding Ripple)
            // Fades out as it expands
            if (timeSinceBeat < 600) {
                const rippleR = timeSinceBeat * 0.15;
                const alpha = 1 - Math.min(1, timeSinceBeat/600);
                
                ctx.beginPath();
                ctx.arc(cx, cy, safe(rippleR), 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(34, 211, 238, ${safe(alpha)})`;
                ctx.lineWidth = 2;
                ctx.stroke();
            }

            // 2. THE GHOST BEAT (Contracting Target)
            // This ring starts large and shrinks to the center.
            // It hits the center EXACTLY when the Oracle predicts the beat should happen.
            
            const maxRadius = Math.min(w, h) * 0.4;
            const ghostRadius = maxRadius * (1 - progress); // Shrinks from max to 0
            
            // Only draw ghost ring if within logical bounds
            if (progress < 1.0) {
                ctx.beginPath();
                ctx.arc(cx, cy, safe(ghostRadius), 0, Math.PI * 2);
                
                // Color shifts: Blue (Early) -> Gold (Perfect timing)
                const isClose = progress > 0.9;
                ctx.strokeStyle = isClose ? '#fbbf24' : isDarkMode ? 'rgba(255, 255, 255, 0.2)' : 'rgba(0, 0, 0, 0.2)';
                ctx.lineWidth = isClose ? 3 : 1;
                
                if (isClose) {
                    ctx.shadowBlur = 10;
                    ctx.shadowColor = '#fbbf24';
                } else {
                    ctx.shadowBlur = 0;
                    ctx.setLineDash([2, 4]); // Dashed "Ghost" line
                }
                
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.shadowBlur = 0;
            } else {
                // If progress > 1.0, the beat is late! (Wait state)
                // Pulse a small red ring
                const pulse = Math.sin(now / 100) * 2 + 6;
                ctx.beginPath();
                ctx.arc(cx, cy, safe(pulse), 0, Math.PI * 2);
                ctx.strokeStyle = 'rgba(239, 68, 68, 0.5)';
                ctx.stroke();
            }
            
            // Center Dot
            ctx.beginPath();
            ctx.arc(cx, cy, 2, 0, Math.PI * 2);
            ctx.fillStyle = isDarkMode ? '#fff' : '#000';
            ctx.fill();

            frameId = requestAnimationFrame(render);
        };
        render();
        return () => cancelAnimationFrame(frameId);
    }, [lastBeatTime, predictedNextRR, isDarkMode]);

    return (
        <ModuleWrapper
          id={id} index={index} title="The Oracle" isMinimized={isMinimized}
          onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
          onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
          icon={<Eye className="text-yellow-400" size={18} />}
          headerContent={<span className="text-[9px] font-bold text-yellow-400">LSTM PREDICTION</span>}
        >
            <div className="relative flex flex-col h-48 w-full items-center justify-center bg-transparent">
                <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />
                
                <div className="absolute bottom-4 flex flex-col items-center pointer-events-none">
                    <span className="text-[8px] font-bold uppercase tracking-widest text-slate-500">Next Beat Target</span>
                    <span className="text-lg font-mono font-bold text-white tabular-nums">
                        {predictedNextRR.toFixed(0)} <span className="text-xs text-slate-500">ms</span>
                    </span>
                </div>
            </div>
        </ModuleWrapper>
    );
};
