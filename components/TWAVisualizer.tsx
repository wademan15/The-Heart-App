
import React, { useRef, useEffect } from 'react';

// --- UTILS ---
const safe = (n: number) => Number.isFinite(n) ? n : 0;

interface TWAVisualizerProps {
  alternansMicrovolts: number;
  isDarkMode: boolean;
}

export const TWAVisualizer: React.FC<TWAVisualizerProps> = ({ alternansMicrovolts, isDarkMode }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // Animation State
  const state = useRef({
      phase: 0,
      currentDeviation: 0, // Smooth transition of the split
      warningPulse: 0
  });

  useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      let frameId: number;

      const render = () => {
          // Setup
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

          // Clear
          ctx.fillStyle = isDarkMode ? '#020617' : '#ffffff';
          ctx.fillRect(0, 0, w, h);

          // --- PHYSICS LOGIC ---
          // 1. Smoothly interpolate the deviation based on input uV
          // Dynamic scaling: Limit deviation to 25% of total height to prevent clipping
          const maxAllowedDeviation = h * 0.25;
          const targetDeviation = Math.min(maxAllowedDeviation, (alternansMicrovolts / 20) * (h * 0.2)); 
          
          state.current.currentDeviation += (targetDeviation - state.current.currentDeviation) * 0.1;
          
          const deviation = state.current.currentDeviation;
          const isDanger = alternansMicrovolts > 10;
          const isWarning = alternansMicrovolts > 5;

          // 2. Pulse for Danger Zone
          state.current.phase += 0.05;
          if (isWarning) {
              state.current.warningPulse += 0.1;
          } else {
              state.current.warningPulse = 0;
          }

          // --- DRAWING ---

          // Colors
          let baseColor = { r: 16, g: 185, b: 129 }; // Emerald (Safe)
          let altColor = { r: 16, g: 185, b: 129 };  
          let gapColor = 'rgba(0,0,0,0)';

          if (isDanger) {
              baseColor = { r: 255, g: 255, b: 255 }; // White center
              altColor = { r: 239, g: 68, b: 68 };    // Red Ghost
              const opacity = 0.3 + Math.sin(state.current.warningPulse) * 0.2;
              gapColor = `rgba(239, 68, 68, ${opacity})`; // Glowing field
          } else if (isWarning) {
              baseColor = { r: 255, g: 255, b: 255 };
              altColor = { r: 245, g: 158, b: 11 };   // Amber Ghost
              gapColor = `rgba(245, 158, 11, 0.2)`;
          } else {
              // Safe state: Use teal/emerald mix
              baseColor = { r: 45, g: 212, b: 191 }; 
              altColor = { r: 45, g: 212, b: 191 };
          }

          // Draw The T-Waves
          // Use proportional geometry to stay in bounds
          const waveWidth = w * 0.7; // 70% of width
          const startX = cx - waveWidth/2;
          const endX = cx + waveWidth/2;
          
          const baselineY = h * 0.8; // Bottom 20%
          const peakY = h * 0.3;     // Top 30%
          
          // 1. THE "GAP" (Fill between the lines)
          if (deviation > 1) {
              ctx.beginPath();
              // Top Curve (Even Beat - Higher Amplitude usually, or just separated)
              // We simulate the split by offsetting peakY
              ctx.moveTo(startX, baselineY);
              ctx.bezierCurveTo(
                  cx - (w * 0.15), baselineY, 
                  cx - (w * 0.05), peakY - deviation, 
                  cx, peakY - deviation
              );
              ctx.bezierCurveTo(
                  cx + (w * 0.05), peakY - deviation, 
                  cx + (w * 0.15), baselineY, 
                  endX, baselineY
              );
              // Bottom Curve (Odd Beat) reverse direction to close shape
              ctx.bezierCurveTo(
                  cx + (w * 0.15), baselineY,
                  cx + (w * 0.05), peakY + deviation,
                  cx, peakY + deviation
              );
              ctx.bezierCurveTo(
                  cx - (w * 0.05), peakY + deviation,
                  cx - (w * 0.15), baselineY,
                  startX, baselineY
              );
              
              ctx.fillStyle = gapColor;
              ctx.fill();
          }

          // 2. THE EVEN BEAT (Line A - Top)
          drawWave(ctx, startX, endX, baselineY, peakY - deviation, baseColor);

          // 3. THE ODD BEAT (Line B - The Ghost - Bottom)
          // If deviation is small, make it fade out so it looks like one clean line
          const ghostAlpha = Math.min(1.0, Math.max(0.2, deviation / 10));
          // Only draw distinct second line if there's actual separation
          if (deviation > 0.5) {
             drawWave(ctx, startX, endX, baselineY, peakY + deviation, altColor, ghostAlpha);
          }

          // --- CENTRAL DELTA MARKER ---
          if (deviation > 5) {
              // Draw vertical arrow showing the gap
              const midTop = peakY - deviation;
              const midBot = peakY + deviation;
              
              ctx.beginPath();
              ctx.moveTo(cx, midTop + 10);
              ctx.lineTo(cx, midBot - 10);
              ctx.strokeStyle = isDanger ? '#ef4444' : '#f59e0b';
              ctx.lineWidth = 1;
              ctx.setLineDash([2, 2]);
              ctx.stroke();
              ctx.setLineDash([]);
              
              // End caps
              ctx.fillStyle = isDanger ? '#ef4444' : '#f59e0b';
              ctx.beginPath(); ctx.arc(cx, midTop + 10, 2, 0, Math.PI*2); ctx.fill();
              ctx.beginPath(); ctx.arc(cx, midBot - 10, 2, 0, Math.PI*2); ctx.fill();
          }

          frameId = requestAnimationFrame(render);
      };
      render();
      return () => cancelAnimationFrame(frameId);
  }, [alternansMicrovolts, isDarkMode]);

  return (
      <div className="relative w-full h-full flex items-center justify-center">
          <canvas ref={canvasRef} className="block w-full h-full" />
      </div>
  );
};

// Helper to draw the smooth T-Wave shape
function drawWave(
  ctx: CanvasRenderingContext2D,
  startX: number, endX: number,
  baseY: number, peakY: number,
  color: {r:number, g:number, b:number},
  alpha: number = 1.0
) {
  const cx = (startX + endX) / 2;
  const width = endX - startX;
  
  ctx.beginPath();
  ctx.moveTo(startX, baseY);

  // Smooth T-Wave Bell Curve using Cubic Bezier
  ctx.bezierCurveTo(
      cx - (width * 0.25), baseY, 
      cx - (width * 0.1), peakY, 
      cx, peakY
  );
  ctx.bezierCurveTo(
      cx + (width * 0.1), peakY, 
      cx + (width * 0.25), baseY, 
      endX, baseY
  );

  ctx.strokeStyle = `rgba(${color.r},${color.g},${color.b}, ${alpha})`;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Glow
  if (alpha > 0.5) {
      ctx.shadowBlur = 15;
      ctx.shadowColor = `rgba(${color.r},${color.g},${color.b}, ${alpha * 0.4})`;
      ctx.stroke();
      ctx.shadowBlur = 0;
  }
}
