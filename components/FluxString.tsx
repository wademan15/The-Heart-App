
import React, { useRef, useEffect } from 'react';

interface Props {
  alpha: number; // DFA Alpha-1
  color: string;
  bpm: number;
}

const safe = (n: number) => Number.isFinite(n) ? n : 0;

// Helper functions for smooth color transitions
const hexToRgb = (hex: string) => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : { r: 100, g: 116, b: 139 }; // Default slate-500
};

export const FluxString: React.FC<Props> = ({ alpha, color, bpm }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // Refs for animation loop access
  const alphaTargetRef = useRef(alpha);
  const colorTargetRef = useRef(color);
  const bpmRef = useRef(bpm);

  useEffect(() => {
    alphaTargetRef.current = alpha;
    colorTargetRef.current = color;
    bpmRef.current = bpm;
  }, [alpha, color, bpm]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId: number;
    let time = 0;
    
    // Physics State
    let currentAlpha = alphaTargetRef.current;
    let alphaVelocity = 0;
    let currentColor = hexToRgb(colorTargetRef.current);

    const resize = () => {
       const parent = canvas.parentElement;
       if (parent) {
           const dpr = window.devicePixelRatio || 1;
           canvas.width = parent.clientWidth * dpr;
           canvas.height = parent.clientHeight * dpr;
           ctx.scale(dpr, dpr);
       }
    };
    resize();
    window.addEventListener('resize', resize);

    const animate = () => {
       const w = safe(canvas.width / (window.devicePixelRatio || 1));
       const h = safe(canvas.height / (window.devicePixelRatio || 1));
       const centerY = h / 2;

       // Dynamic Time Step based on BPM
       // 60bpm = base speed. 120bpm = 2x speed.
       const safeBpm = bpmRef.current > 30 ? bpmRef.current : 60;
       const speedMult = safeBpm / 60;
       time += 0.04 * speedMult; 

       // --- 1. Physics-Based Smoothing ---
       const target = alphaTargetRef.current;
       const isRigidTransition = target > 1.0 || currentAlpha > 1.0;
       const tension = isRigidTransition ? 0.15 : 0.02; 
       const damping = isRigidTransition ? 0.80 : 0.92; 
       
       const force = (target - currentAlpha) * tension;
       alphaVelocity += force;
       alphaVelocity *= damping;
       currentAlpha += alphaVelocity;

       // --- 2. Color Interpolation ---
       const targetColorRGB = hexToRgb(colorTargetRef.current);
       const colorLerp = 0.05; 
       currentColor.r += (targetColorRGB.r - currentColor.r) * colorLerp;
       currentColor.g += (targetColorRGB.g - currentColor.g) * colorLerp;
       currentColor.b += (targetColorRGB.b - currentColor.b) * colorLerp;
       
       const strokeColor = `rgb(${Math.round(currentColor.r)}, ${Math.round(currentColor.g)}, ${Math.round(currentColor.b)})`;

       // --- 3. Wave Mixing Logic ---
       const distFromOne = Math.abs(currentAlpha - 1.0);
       let flowRaw = Math.max(0, 1.0 - distFromOne * 2.0); 
       let flowMix = flowRaw * flowRaw * (3 - 2 * flowRaw);

       let rigidRaw = 0;
       if (currentAlpha > 1.0) {
           rigidRaw = Math.min(1, (currentAlpha - 1.0) * 1.5);
       }
       let rigidMix = rigidRaw * rigidRaw * (3 - 2 * rigidRaw); 

       let chaosRaw = 0;
       if (currentAlpha < 1.0) {
           chaosRaw = Math.min(1, (1.0 - currentAlpha) * 1.5);
       } else {
           if (currentAlpha < 1.35) {
               const progress = (currentAlpha - 1.0) / 0.35; 
               chaosRaw = Math.sin(progress * Math.PI) * 0.4;
           }
       }
       let chaosMix = chaosRaw * chaosRaw * (3 - 2 * chaosRaw); 

       ctx.clearRect(0, 0, w, h);
       ctx.beginPath();
       ctx.strokeStyle = strokeColor;
       ctx.lineWidth = 3;
       ctx.lineCap = 'round';
       ctx.lineJoin = 'round';

       for (let px = 0; px <= w; px += 2) {
           const x = px / w; 
           let y = 0;
           const envelope = Math.sin(x * Math.PI);

           // FLOW
           if (flowMix > 0.001) {
                y += Math.sin(x * 4 * Math.PI - time * 2.5) * envelope * 0.9 * flowMix;
           }

           // RIGID
           if (rigidMix > 0.001) {
                const rigidityIntensity = Math.max(0, currentAlpha - 1.0);
                const freq = 20.0 + (rigidityIntensity * 300.0);
                const vibration = Math.sin(time * freq);
                const shape = Math.sin(x * Math.PI);
                y += shape * vibration * 0.10 * rigidMix;
           }

           // CHAOS
           if (chaosMix > 0.001) {
                const w1 = Math.sin(x * 3 * Math.PI + time * 1.5);
                const w2 = Math.sin(x * 5 * Math.PI - time * 1.2);
                y += (w1 * 0.5 + w2 * 0.5) * envelope * 0.65 * chaosMix;
           }

           const screenY = centerY + (y * (h * 0.25));
           if (px === 0) ctx.moveTo(safe(px), safe(screenY));
           else ctx.lineTo(safe(px), safe(screenY));
       }

       ctx.shadowBlur = 20;
       ctx.shadowColor = strokeColor;
       ctx.stroke();
       ctx.shadowBlur = 0;

       frameId = requestAnimationFrame(animate);
    };

    frameId = requestAnimationFrame(animate);

    return () => {
       cancelAnimationFrame(frameId);
       window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
};
