
import React, { useRef, useEffect } from 'react';
import { RecursionMetrics } from '../types';

interface Props {
  metrics: RecursionMetrics;
  isDarkMode: boolean;
  color: string;
}

const safe = (n: number) => Number.isFinite(n) ? n : 0;

export const PhiSpiral: React.FC<Props> = ({ metrics, isDarkMode, color }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // Refs
  const metricsRef = useRef(metrics);
  const colorRef = useRef(color);

  useEffect(() => { metricsRef.current = metrics; }, [metrics]);
  useEffect(() => { colorRef.current = color; }, [color]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const PHI = 1.61803398875;
    const b_ideal = 0.3063489; 
    let rotation = 0;
    let pulseVal = 0;
    let frameId: number;

    const render = () => {
        // 1. Setup
        const parent = canvas.parentElement;
        if (parent) {
            const dpr = window.devicePixelRatio || 1;
            if (canvas.width !== parent.clientWidth * dpr || canvas.height !== parent.clientHeight * dpr) {
                canvas.width = parent.clientWidth * dpr;
                canvas.height = parent.clientHeight * dpr;
                ctx.scale(dpr, dpr);
            }
        }
        const w = safe(canvas.width / (window.devicePixelRatio || 1));
        const h = safe(canvas.height / (window.devicePixelRatio || 1));
        const cx = w / 2;
        const cy = h / 2;

        ctx.clearRect(0, 0, w, h);

        // 2. Physics via Refs
        const currentMetrics = metricsRef.current;
        const currentColor = colorRef.current;

        const rotSpeed = currentMetrics.isCoherent ? 0.002 : 0.005;
        rotation += rotSpeed;
        
        pulseVal += 0.05;
        const pulse = 1 + Math.sin(pulseVal) * 0.05 * (currentMetrics.recursionScore || 0);

        // 3. Draw Ideal
        ctx.beginPath();
        const maxIter = 500;
        const a = 2; 
        
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rotation);

        ctx.beginPath();
        for (let i = 0; i < maxIter; i++) {
            const angle = 0.1 * i;
            const r = a * Math.exp(b_ideal * angle) * pulse;
            const x = r * Math.cos(angle);
            const y = r * Math.sin(angle);
            if (r > Math.max(w, h)) break; 
            if (i === 0) ctx.moveTo(safe(x), safe(y));
            else ctx.lineTo(safe(x), safe(y));
        }
        ctx.strokeStyle = isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // 4. Draw Measured
        let measuredRatio = currentMetrics.internal.phiRatio;
        if (!Number.isFinite(measuredRatio) || measuredRatio < 1.01) measuredRatio = 1.01; 
        if (measuredRatio > 3.0) measuredRatio = 3.0;

        const b_measured = Math.log(measuredRatio) / (Math.PI / 2);

        ctx.beginPath();
        for (let i = 0; i < maxIter; i++) {
            const angle = 0.1 * i;
            const r = a * Math.exp(b_measured * angle) * pulse;
            const x = r * Math.cos(angle);
            const y = r * Math.sin(angle);
            if (r > Math.max(w, h)) break;
            if (i === 0) ctx.moveTo(safe(x), safe(y));
            else ctx.lineTo(safe(x), safe(y));
        }

        const deviation = Math.abs(measuredRatio - PHI);
        const isAligned = deviation < 0.1;
        
        let strokeColor = currentColor;
        if (!isAligned) {
            strokeColor = isDarkMode ? '#ef4444' : '#dc2626';
        } else {
            strokeColor = isDarkMode ? '#facc15' : '#d97706';
        }

        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = isAligned ? 3 : 1.5;
        ctx.shadowBlur = isAligned ? 15 : 0;
        ctx.shadowColor = strokeColor;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.shadowBlur = 0;

        // 5. Harmonic Nodes
        for (let n = 0; n <= 5; n++) {
            const angle = n * (Math.PI / 2);
            
            const r_ideal = a * Math.exp(b_ideal * angle) * pulse;
            const x_ideal = r_ideal * Math.cos(angle);
            const y_ideal = r_ideal * Math.sin(angle);

            const r_meas = a * Math.exp(b_measured * angle) * pulse;
            const x_meas = r_meas * Math.cos(angle);
            const y_meas = r_meas * Math.sin(angle);

            if (r_meas > Math.max(w, h)/1.5) break;

            if (n > 0) { 
                ctx.beginPath();
                ctx.moveTo(safe(x_ideal), safe(y_ideal));
                ctx.lineTo(safe(x_meas), safe(y_meas));
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
                ctx.lineWidth = 1;
                ctx.setLineDash([2, 2]);
                ctx.stroke();
                ctx.setLineDash([]);
            }

            ctx.beginPath();
            ctx.arc(safe(x_meas), safe(y_meas), 4 + (n * 1), 0, Math.PI * 2);
            ctx.fillStyle = isAligned ? '#facc15' : '#a855f7'; 
            if (!currentMetrics.isCoherent) ctx.fillStyle = '#64748b'; 
            ctx.fill();
            
            if (n > 0) {
                ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)';
                ctx.font = '9px monospace';
                ctx.fillText(`Φ^${n}`, safe(x_meas + 10), safe(y_meas));
            }
        }

        ctx.restore();
        frameId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(frameId);
  }, [isDarkMode]);

  return <canvas ref={canvasRef} className="w-full h-full block rounded-xl" />;
};
