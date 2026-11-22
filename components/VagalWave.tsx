
import React, { useEffect, useRef } from 'react';

interface Props {
  rrIntervals: number[];
  isDarkMode: boolean;
  stateColor: string;
}

const safe = (n: number) => Number.isFinite(n) ? n : 0;

export const VagalWave: React.FC<Props> = ({ rrIntervals, isDarkMode, stateColor }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offsetRef = useRef(0);
  
  // Refs for Loop Access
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
        // 1. Dimensions
        const parent = canvas.parentElement;
        if (parent) {
            const dpr = window.devicePixelRatio || 1;
            canvas.width = parent.clientWidth * dpr;
            canvas.height = parent.clientHeight * dpr;
            ctx.scale(dpr, dpr);
        }
        const w = safe(canvas.width / (window.devicePixelRatio || 1));
        const h = safe(canvas.height / (window.devicePixelRatio || 1));

        ctx.clearRect(0, 0, w, h);
        offsetRef.current += 0.02; // Animate Ghost Wave

        // 2. Data Prep (Last 60 beats approx)
        const history = historyRef.current.slice(-60);
        if (history.length < 2) {
             frameId = requestAnimationFrame(render);
             return;
        }

        // Convert RR (ms) to BPM for Y-Axis
        const bpms = history.map(rr => 60000 / (safe(rr) || 1000));
        
        // Auto Scale Y
        const minBpm = Math.min(...bpms) - 5;
        const maxBpm = Math.max(...bpms) + 5;
        const range = maxBpm - minBpm || 1;

        // 3. Draw GHOST WAVE (The Target)
        ctx.beginPath();
        ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);

        const ghostPoints = 100;
        for (let i = 0; i <= ghostPoints; i++) {
            const x = (i / ghostPoints) * w;
            const normalizedX = (i / ghostPoints) * (Math.PI * 4); // Show 2 cycles
            const ghostYVal = Math.sin(normalizedX - offsetRef.current); 
            const screenY = (h/2) + (ghostYVal * (h * 0.3));
            if (i === 0) ctx.moveTo(safe(x), safe(screenY));
            else ctx.lineTo(safe(x), safe(screenY));
        }
        ctx.stroke();
        ctx.setLineDash([]); 

        // 4. Draw REAL WAVE
        const currentColor = colorRef.current;
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        
        let fillColor = `${currentColor}40`;
        if (currentColor.startsWith('rgb')) {
             fillColor = currentColor.replace('rgb', 'rgba').replace(')', ', 0.25)');
        }
        
        try {
            grad.addColorStop(0, fillColor);
            grad.addColorStop(1, 'transparent');
        } catch (e) {
            grad.addColorStop(0, isDarkMode ? 'rgba(45, 212, 191, 0.25)' : 'rgba(0,0,0,0.1)');
            grad.addColorStop(1, 'transparent');
        }

        ctx.beginPath();
        const step = w / (history.length - 1);
        
        for (let i = 0; i < history.length; i++) {
            const x = i * step;
            const y = h - ((bpms[i] - minBpm) / range) * h; 
            
            if (i === 0) {
                ctx.moveTo(safe(x), safe(y));
            } else {
                const prevX = (i - 1) * step;
                const prevY = h - ((bpms[i-1] - minBpm) / range) * h;
                const midX = (prevX + x) / 2;
                const midY = (prevY + y) / 2;
                ctx.quadraticCurveTo(safe(prevX), safe(prevY), safe(midX), safe(midY));
            }
        }
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        for (let i = 0; i < history.length; i++) {
            const x = i * step;
            const y = h - ((bpms[i] - minBpm) / range) * h; 
            if (i === 0) ctx.moveTo(safe(x), safe(y));
            else {
                 const prevX = (i - 1) * step;
                 const prevY = h - ((bpms[i-1] - minBpm) / range) * h;
                 const midX = (prevX + x) / 2;
                 const midY = (prevY + y) / 2;
                 ctx.quadraticCurveTo(safe(prevX), safe(prevY), safe(midX), safe(midY));
            }
        }
        ctx.strokeStyle = currentColor;
        ctx.lineWidth = 3;
        ctx.shadowColor = currentColor;
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.shadowBlur = 0;

        frameId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(frameId);
  }, [isDarkMode]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
};
