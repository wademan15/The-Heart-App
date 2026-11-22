
import React, { useRef, useEffect } from 'react';
import { ModuleWrapper } from '../ModuleWrapper';
import { Box, HelpCircle } from 'lucide-react';

interface Props {
  meshData: Float32Array | null; // Raw vertex buffer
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

export const LivingStoneModule: React.FC<Props> = ({
  meshData, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rotationRef = useRef({ x: 0, y: 0 });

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

        if (!meshData) {
            ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
            ctx.textAlign = 'center';
            ctx.font = '10px monospace';
            ctx.fillText("WAITING FOR SIGNAL...", cx, cy);
            return;
        }

        // Auto-Rotate
        rotationRef.current.y += 0.005;
        const rotY = rotationRef.current.y;

        // 3D PROJECTION ENGINE
        const fov = 300;
        const viewerDist = 4;

        // Draw Points
        for (let i = 0; i < meshData.length; i += 3) {
            let x = meshData[i];
            let y = meshData[i + 1];
            let z = meshData[i + 2];

            // Rotation (Y-Axis)
            const cosY = Math.cos(rotY);
            const sinY = Math.sin(rotY);
            const rx = x * cosY - z * sinY;
            const rz = z * cosY + x * sinY;
            
            x = rx; 
            z = rz;

            // Project
            const scale = fov / (viewerDist + z);
            const screenX = cx + x * scale * 100; // Scale factor
            const screenY = cy + y * scale * 100;
            
            // Depth Cueing
            const size = Math.max(0.5, scale * 1.5);
            // Color Mapping: Teal/Cyan for smooth parts (low displacement), Red/Purple for spikes?
            // Since we don't have displacement data per vertex here easily without recalculating,
            // we stick to a unified spiritual aesthetic.
            
            const alpha = Math.min(1, Math.max(0.1, scale * 0.6));
            
            ctx.fillStyle = isDarkMode 
                ? `rgba(45, 212, 191, ${alpha})` // Teal
                : `rgba(13, 148, 136, ${alpha})`; // Darker Teal

            ctx.beginPath();
            ctx.arc(safe(screenX), safe(screenY), safe(size), 0, Math.PI * 2);
            ctx.fill();
        }
        
        frameId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(frameId);
  }, [meshData, isDarkMode]);

  return (
    <ModuleWrapper
      id={id} index={index} title="The Living Stone" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      icon={<Box className="text-teal-400" size={18} />}
      headerContent={<span className="text-[9px] font-bold text-teal-400">DIGITAL TWIN</span>}
    >
      <div className="relative h-64 w-full flex items-center justify-center bg-transparent">
          <canvas ref={canvasRef} className="w-full h-full block" />
          
          {!meshData && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <Box className="text-slate-700 animate-pulse" size={48} />
              </div>
          )}
          
          <div className="absolute bottom-4 left-4 text-[8px] font-mono text-slate-500 opacity-70">
              Vertex Count: {meshData ? meshData.length / 3 : 0}
          </div>
      </div>
    </ModuleWrapper>
  );
};
