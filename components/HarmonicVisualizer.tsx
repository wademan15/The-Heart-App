
import React, { useRef, useEffect } from 'react';

interface Props {
  ratio: number; // e.g., 1.5 for a Perfect Fifth
  consonance: number; // 0 to 1 (Brightness/Stability)
  isDarkMode: boolean;
}

const safe = (n: number) => Number.isFinite(n) ? n : 0;

export const HarmonicVisualizer: React.FC<Props> = ({ ratio, consonance, isDarkMode }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // Refs
  const ratioRef = useRef(ratio);
  const consonanceRef = useRef(consonance);

  useEffect(() => { ratioRef.current = ratio; }, [ratio]);
  useEffect(() => { consonanceRef.current = consonance; }, [consonance]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId: number;
    let phase = 0;
    let smoothRatio = ratioRef.current;

    const render = () => {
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
      
      const width = safe(canvas.width / (window.devicePixelRatio || 1));
      const height = safe(canvas.height / (window.devicePixelRatio || 1));
      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(width, height) * 0.35;

      ctx.fillStyle = isDarkMode ? 'rgba(2, 6, 23, 0.2)' : 'rgba(255, 255, 255, 0.2)';
      ctx.fillRect(0, 0, width, height);

      // Access Refs
      const currentRatio = safe(ratioRef.current);
      const currentConsonance = safe(consonanceRef.current);

      smoothRatio += (currentRatio - smoothRatio) * 0.05;
      const rotationSpeed = 0.002 + ((1 - currentConsonance) * 0.01);
      phase += rotationSpeed;

      ctx.beginPath();
      const resolution = 600; 
      const loops = 40; 
      
      const isLocked = currentConsonance > 0.85;
      const hue = isLocked ? 45 : 180;
      const sat = isLocked ? 100 : 70;
      const lit = isDarkMode ? 60 : 40;
      const alpha = isLocked ? 0.8 : 0.5;
      
      ctx.strokeStyle = `hsla(${hue}, ${sat}%, ${lit}%, ${alpha})`;
      ctx.lineWidth = isLocked ? 3 : 1.5;
      ctx.shadowBlur = isLocked ? 20 : 5;
      ctx.shadowColor = `hsla(${hue}, ${sat}%, ${lit}%, ${alpha})`;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      for (let i = 0; i <= resolution; i++) {
          const t = (i / resolution) * (Math.PI * 2 * loops);
          const x = Math.sin(t * smoothRatio + phase) * radius;
          const y = Math.sin(t) * radius;
          const screenX = cx + x;
          const screenY = cy + y;

          if (i === 0) ctx.moveTo(safe(screenX), safe(screenY));
          else ctx.lineTo(safe(screenX), safe(screenY));
      }
      
      ctx.stroke();
      ctx.shadowBlur = 0;

      frameId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(frameId);
  }, [isDarkMode]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
};
