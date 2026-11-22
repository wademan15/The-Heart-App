
import React, { useRef, useEffect } from 'react';

interface Props {
  rrIntervals: number[];
  sd1: number;
  sd2: number;
  isDarkMode: boolean;
}

export const PoincareVisualizer: React.FC<Props> = ({ rrIntervals, sd1, sd2, isDarkMode }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // Physics State for Auto-Scaling
  const scaleRef = useRef({
      min: 400,
      max: 1200
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || rrIntervals.length < 2) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const render = () => {
        // 1. Setup Canvas
        const parent = canvas.parentElement;
        if (parent) {
            const dpr = window.devicePixelRatio || 1;
            const size = Math.min(parent.clientWidth, parent.clientHeight);
            if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
                canvas.width = size * dpr;
                canvas.height = size * dpr;
                ctx.scale(dpr, dpr);
                canvas.style.width = `${size}px`;
                canvas.style.height = `${size}px`;
            }
        }
        
        const size = canvas.width / (window.devicePixelRatio || 1);
        ctx.clearRect(0, 0, size, size);

        // 2. Dynamic Auto-Scaling Logic
        // We calculate the actual bounds of the current history window
        // and smoothly interpolate the camera towards them.
        const history = rrIntervals.slice(-300); // Last 300 beats
        
        let targetMin = 9999;
        let targetMax = 0;
        
        if (history.length > 10) {
            history.forEach(rr => {
                if (rr < targetMin) targetMin = rr;
                if (rr > targetMax) targetMax = rr;
            });
            // Add padding (breathing room)
            const padding = (targetMax - targetMin) * 0.2; // 20% padding
            targetMin = Math.max(0, targetMin - padding);
            targetMax = targetMax + padding;
            
            // Ensure minimum visual range of 400ms to prevent extreme zoom on flatline
            if (targetMax - targetMin < 400) {
                const center = (targetMax + targetMin) / 2;
                targetMin = center - 200;
                targetMax = center + 200;
            }
        } else {
            // Default Bounds
            targetMin = 400;
            targetMax = 1200;
        }

        // Smooth Lerp
        scaleRef.current.min += (targetMin - scaleRef.current.min) * 0.05;
        scaleRef.current.max += (targetMax - scaleRef.current.max) * 0.05;

        const currentMin = scaleRef.current.min;
        const currentMax = scaleRef.current.max;
        const range = currentMax - currentMin;

        const mapVal = (val: number) => {
            return ((val - currentMin) / range) * size;
        };

        // 3. Draw Background Grid (Identity Line x=y)
        ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
        ctx.lineWidth = 1;
        
        // Diagonal Identity Line
        ctx.beginPath();
        // Point (min, min) maps to (0, size) because Y is inverted
        ctx.moveTo(0, size); 
        ctx.lineTo(size, 0); 
        ctx.stroke();

        // 4. Draw The Cloud
        history.forEach((rr, i) => {
            if (i === 0) return;
            const prevRR = history[i-1];
            const currRR = history[i];

            const xVal = mapVal(prevRR); 
            const yVal = size - mapVal(currRR); // Invert Y
            
            // Safety check
            if (!Number.isFinite(xVal) || !Number.isFinite(yVal)) return;

            const alpha = (i / history.length); 
            
            ctx.beginPath();
            const pointSize = i === history.length - 1 ? 6 : 2; 
            ctx.arc(xVal, yVal, pointSize, 0, Math.PI * 2);
            
            const isSlowing = currRR > prevRR; // Deceleration
            
            if (i === history.length - 1) {
                // Current Beat (The Spark)
                ctx.fillStyle = '#ffffff';
                ctx.shadowBlur = 15;
                ctx.shadowColor = isSlowing ? '#2dd4bf' : '#f43f5e';
            } else {
                ctx.fillStyle = isSlowing 
                    ? `rgba(45, 212, 191, ${alpha * 0.8})` // Cyan
                    : `rgba(244, 63, 94, ${alpha * 0.8})`; // Red
                ctx.shadowBlur = 0;
            }
                
            ctx.fill();
        });
        
        // 5. Draw Axes Labels (Dynamic)
        ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)';
        ctx.font = '9px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(Math.round(currentMin).toString(), 5, size - 5);
        ctx.textAlign = 'right';
        ctx.fillText(Math.round(currentMax).toString(), size - 5, 10);
    };

    render();
    window.addEventListener('resize', render);
    return () => window.removeEventListener('resize', render);

  }, [rrIntervals, sd1, sd2, isDarkMode]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
};
