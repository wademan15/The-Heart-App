
import React, { useRef, useEffect } from 'react';

interface Props {
  orbitRadius: number;
  phase: 'IDLE' | 'REFRACTORY' | 'MEASURING';
  isDarkMode: boolean;
  lastBeatTimestamp: number;
  bpm: number;
  refractionScore: number; // 0 (Silence) to 100 (Noise)
}

// Anti-NaN Safety
const safe = (n: number) => Number.isFinite(n) ? n : 0;

export const GravityWell: React.FC<Props> = ({ orbitRadius, phase, isDarkMode, refractionScore }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number | null>(null);

  // Mutable Refs for Loop Access
  const orbitRadiusRef = useRef(orbitRadius);
  const phaseRef = useRef(phase);
  const refractionScoreRef = useRef(refractionScore);

  // Sync Refs
  useEffect(() => {
      orbitRadiusRef.current = orbitRadius;
      phaseRef.current = phase;
      refractionScoreRef.current = refractionScore;
  }, [orbitRadius, phase, refractionScore]);

  // Physics State
  const state = useRef({
    angle: 0,
    smoothRadius: 100,
    pulseRingScale: 0,
    pulseRingOpacity: 0
  });

  const prevPhase = useRef(phase);
  const trail = useRef<{x: number, y: number}[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const animate = () => {
      // 1. Setup Canvas
      const parent = canvas.parentElement;
      if (parent) {
          const dpr = window.devicePixelRatio || 1;
          if (canvas.width !== parent.clientWidth * dpr || canvas.height !== parent.clientHeight * dpr) {
              canvas.width = parent.clientWidth * dpr;
              canvas.height = parent.clientHeight * dpr;
              ctx.scale(dpr, dpr);
              canvas.style.width = `${parent.clientWidth}px`;
              canvas.style.height = `${parent.clientHeight}px`;
          }
      }
      
      const width = safe(canvas.width / (window.devicePixelRatio || 1));
      const height = safe(canvas.height / (window.devicePixelRatio || 1));
      const cx = width / 2;
      const cy = height / 2;
      const maxRadius = Math.min(width, height) * 0.40; 

      // 2. Pulse Trigger
      const currentPhase = phaseRef.current;
      if (currentPhase === 'REFRACTORY' && prevPhase.current !== 'REFRACTORY') {
          state.current.pulseRingScale = 0.1;
          state.current.pulseRingOpacity = 1.0;
      }
      prevPhase.current = currentPhase;

      // 3. Physics (Smoothing)
      const targetRadius = Math.min(maxRadius, (orbitRadiusRef.current / 100) * maxRadius);
      const lerpSpeed = 0.05;
      state.current.smoothRadius += (targetRadius - state.current.smoothRadius) * lerpSpeed;

      const r = state.current.smoothRadius;
      const normalizedDist = r / (maxRadius || 1); // Avoid div zero
      
      // Speed (Conservation of Angular Momentum)
      const speedMult = 1.0 + (1.0 - normalizedDist) * 4.0; 
      state.current.angle += 0.02 * speedMult;

      const x = cx + Math.cos(state.current.angle) * r;
      const y = cy + Math.sin(state.current.angle) * r;

      if (Number.isFinite(x) && Number.isFinite(y)) {
          trail.current.push({x, y});
      }
      if (trail.current.length > 25) trail.current.shift();

      // 4. Render
      ctx.clearRect(0, 0, width, height);

      // A. Background Rings
      const ringCount = 4;
      ctx.lineWidth = 1;
      for (let i = 1; i <= ringCount; i++) {
          const ringR = (maxRadius / ringCount) * i;
          ctx.beginPath();
          ctx.arc(cx, cy, safe(ringR), 0, Math.PI * 2);
          let opacity = 0.03 + (i * 0.02);
          ctx.strokeStyle = isDarkMode ? `rgba(255, 255, 255, ${opacity})` : `rgba(0, 0, 0, ${opacity})`;
          ctx.stroke();
      }

      // B. Pulse Ring
      if (state.current.pulseRingOpacity > 0.01) {
          ctx.beginPath();
          ctx.arc(cx, cy, safe(state.current.pulseRingScale * maxRadius), 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(239, 68, 68, ${state.current.pulseRingOpacity})`;
          ctx.lineWidth = 2;
          ctx.stroke();
          state.current.pulseRingScale += 0.05;
          state.current.pulseRingOpacity *= 0.9;
      }

      // C. Singularity (Goal)
      const currentRefraction = refractionScoreRef.current;
      const isCentered = currentRefraction < 10;
      if (isCentered) {
          const time = Date.now() / 400;
          const pulse = 1 + Math.sin(time) * 0.15;
          ctx.beginPath();
          ctx.arc(cx, cy, 12 * pulse, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.2)'; // Gold
          ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, 2, 0, Math.PI * 2);
      ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.4)';
      ctx.fill();

      // D. Trail
      if (trail.current.length > 1) {
          ctx.beginPath();
          ctx.moveTo(safe(trail.current[0].x), safe(trail.current[0].y));
          for (let i = 1; i < trail.current.length; i++) {
              ctx.lineTo(safe(trail.current[i].x), safe(trail.current[i].y));
          }
          // CRITICAL: SANITIZE GRADIENT ARGS
          const gX1 = safe(trail.current[0].x);
          const gY1 = safe(trail.current[0].y);
          const gX2 = safe(x);
          const gY2 = safe(y);
          
          const gradient = ctx.createLinearGradient(gX1, gY1, gX2, gY2);
          if (isCentered) {
               gradient.addColorStop(1, '#facc15'); 
               gradient.addColorStop(0, 'rgba(250, 204, 21, 0)');
          } else if (normalizedDist > 0.8) {
               gradient.addColorStop(1, '#ef4444');
               gradient.addColorStop(0, 'rgba(239, 68, 68, 0)');
          } else {
               gradient.addColorStop(1, '#2dd4bf');
               gradient.addColorStop(0, 'rgba(45, 212, 191, 0)');
          }
          ctx.strokeStyle = gradient;
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';
          ctx.stroke();
      }

      // E. Particle
      ctx.beginPath();
      ctx.arc(safe(x), safe(y), isCentered ? 6 : 5, 0, Math.PI * 2);
      if (isCentered) {
           ctx.fillStyle = '#facc15';
           ctx.shadowColor = '#facc15';
           ctx.shadowBlur = 15;
      } else if (normalizedDist > 0.8) {
           ctx.fillStyle = '#ef4444';
           ctx.shadowColor = '#ef4444';
           ctx.shadowBlur = 10;
      } else {
           ctx.fillStyle = '#2dd4bf';
           ctx.shadowColor = '#2dd4bf';
           ctx.shadowBlur = 10;
      }
      ctx.fill();
      ctx.shadowBlur = 0;

      // F. Status Text
      const textY = cy + maxRadius + 25;
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      if (isCentered) {
          ctx.fillStyle = '#facc15';
          ctx.fillText("ZERO POINT LOCK", cx, textY);
      } else if (normalizedDist > 0.8) {
          ctx.fillStyle = '#ef4444';
          ctx.fillText("TURBULENCE", cx, textY);
      } else {
          ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.3)';
          ctx.fillText("DRIFTING", cx, textY);
      }

      // --- G. MIRRORED BAR ---
      const barWidth = 6;
      const barRightMargin = 16;
      const barX = width - barRightMargin;
      const trackTop = height * 0.15;
      const trackBottom = height * 0.85;
      const trackHeight = trackBottom - trackTop;

      const fillPct = Math.min(1, Math.max(0, currentRefraction / 100));
      const fillH = trackHeight * fillPct;
      const fillY = trackBottom - fillH;

      ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
      ctx.fillRect(barX, trackTop, barWidth, trackHeight);

      if (fillPct > 0) {
          if (fillPct < 0.3) ctx.fillStyle = '#2dd4bf'; // Low Noise (Teal)
          else if (fillPct < 0.7) ctx.fillStyle = '#facc15'; // Med Noise (Gold)
          else ctx.fillStyle = '#ef4444'; // High Noise (Red)
          
          ctx.fillRect(barX, fillY, barWidth, fillH);
      }

      ctx.save();
      ctx.translate(barX + 14, (trackTop + trackBottom) / 2);
      ctx.rotate(Math.PI / 2);
      ctx.textAlign = "center";
      ctx.font = "8px monospace";
      ctx.fillStyle = isDarkMode ? "rgba(255,255,255,0.5)" : "rgba(0,0,0,0.5)";
      ctx.fillText("REFRACTION", 0, 0); 
      ctx.restore();

      requestRef.current = requestAnimationFrame(animate);
    };

    requestRef.current = requestAnimationFrame(animate);
    return () => { if (requestRef.current) cancelAnimationFrame(requestRef.current); };
  }, [isDarkMode]);

  return <canvas ref={canvasRef} className="w-full h-full block rounded-xl" />;
};
