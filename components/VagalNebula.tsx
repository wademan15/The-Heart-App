
import React, { useEffect, useRef } from 'react';

// TUNING
const MAX_HISTORY = 100;

interface Props {
  rrIntervals: number[]; // History of RR intervals
  isDarkMode: boolean;
  stateColor: string;
}

const safe = (n: number) => Number.isFinite(n) ? n : 0;

export const VagalNebula: React.FC<Props> = ({ rrIntervals, isDarkMode, stateColor }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // Refs
  const historyRef = useRef(rrIntervals);
  const colorRef = useRef(stateColor);

  useEffect(() => { historyRef.current = rrIntervals; }, [rrIntervals]);
  useEffect(() => { colorRef.current = stateColor; }, [stateColor]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx || !canvas) return;

    let frameId: number;

    const render = () => {
        // 1. Setup Dimensions
        const parent = canvas.parentElement;
        if (parent) {
            const dpr = window.devicePixelRatio || 1;
            canvas.width = parent.clientWidth * dpr;
            canvas.height = parent.clientHeight * dpr;
            ctx.scale(dpr, dpr);
        }
        const w = safe(canvas.width / (window.devicePixelRatio || 1));
        const h = safe(canvas.height / (window.devicePixelRatio || 1));

        // 2. Clear
        ctx.clearRect(0, 0, w, h);
        
        const subset = historyRef.current.slice(-MAX_HISTORY);
        if (subset.length < 2) {
             frameId = requestAnimationFrame(render);
             return;
        }

        // Auto-Scale
        let min = 600; 
        let max = 1200;
        const localMin = Math.min(...subset);
        const localMax = Math.max(...subset);
        if (localMin < min) min = localMin - 50;
        if (localMax > max) max = localMax + 50;
        
        const range = max - min || 1;
        const map = (val: number) => ((val - min) / range);

        // 4. Render
        ctx.globalCompositeOperation = isDarkMode ? 'lighter' : 'multiply';
        
        ctx.beginPath();
        const currentColor = colorRef.current;
        let strokeStyle = isDarkMode ? `${currentColor}30` : `${currentColor}40`;
        if (currentColor.startsWith('rgb')) {
            const alpha = isDarkMode ? 0.2 : 0.25;
            strokeStyle = currentColor.replace('rgb', 'rgba').replace(')', `, ${alpha})`);
        }
        
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = 1;
        
        for (let i = 0; i < subset.length - 1; i++) {
            const x1 = map(subset[i]) * w;
            const y1 = h - (map(subset[i+1]) * h); 
            if (i === 0) ctx.moveTo(safe(x1), safe(y1));
            else ctx.lineTo(safe(x1), safe(y1));
        }
        ctx.stroke();

        // Draw Stars
        for (let i = 0; i < subset.length - 1; i++) {
            const x = map(subset[i]) * w;
            const y = h - (map(subset[i+1]) * h);
            const age = i / (subset.length - 1);
            const size = 2 + (age * 4);
            const alpha = Math.pow(age, 3); 

            const grad = ctx.createRadialGradient(safe(x), safe(y), 0, safe(x), safe(y), safe(size));
            
            let colorStart = currentColor;
            if (colorStart.startsWith('rgb')) {
                 if (isDarkMode) {
                     const haloAlpha = alpha * 0.4;
                     colorStart = currentColor.replace('rgb', 'rgba').replace(')', `, ${haloAlpha})`);
                 } else {
                     colorStart = currentColor.replace('rgb', 'rgba').replace(')', `, ${alpha})`);
                 }
            } else {
                 colorStart = isDarkMode 
                    ? `${currentColor}${Math.floor(alpha * 0.4 * 255).toString(16).padStart(2,'0')}`
                    : `${currentColor}${Math.floor(alpha * 255).toString(16).padStart(2,'0')}`;
            }

            if (isDarkMode) {
                grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
                try { grad.addColorStop(0.4, colorStart); } catch(e) { grad.addColorStop(0.4, 'rgba(45, 212, 191, 0.2)'); }
                grad.addColorStop(1, 'transparent');
            } else {
                try { grad.addColorStop(0, colorStart); } catch(e) { grad.addColorStop(0, 'rgba(45, 212, 191, 0.8)'); }
                grad.addColorStop(1, 'transparent');
            }

            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(safe(x), safe(y), safe(size), 0, Math.PI * 2);
            ctx.fill();
        }
        
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = isDarkMode ? '#ffffff20' : '#00000010';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(0, h);
        ctx.lineTo(w, 0);
        ctx.stroke();

        frameId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(frameId);
  }, [isDarkMode]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
};
