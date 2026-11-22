
import React, { useRef, useEffect } from 'react';

interface Props {
  beatTimestamp: number;
  bpm: number;
  noiseLevelMv: number;
  isDarkMode: boolean;
}

// Anti-NaN Safety
const safe = (n: number) => Number.isFinite(n) ? n : 0;

export const PerfusionBridge: React.FC<Props> = ({ beatTimestamp, bpm, noiseLevelMv, isDarkMode }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number | null>(null);
  
  // State Memory for Physics (The Failure Latch)
  const state = useRef({
      hasFailed: false,       // The Latch
      lastBeatTime: 0,        // To detect new beat
      dropX: 0,               // Position where it fell
      dropY: 0,
      dropVelocity: 0,        // Gravity accumulator
      wobblePhase: Math.random() * 10 // Random start phase for wobble
  });

  // 1. Reset Logic on New Beat
  useEffect(() => {
    if (beatTimestamp > state.current.lastBeatTime) {
        state.current.hasFailed = false; // Reset Latch
        state.current.lastBeatTime = beatTimestamp;
        state.current.dropVelocity = 0;
        state.current.dropX = 0;
        state.current.dropY = 0;
    }
  }, [beatTimestamp]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const animate = () => {
        // --- 1. Dimensions & Setup ---
        const parent = canvas.parentElement;
        if (parent) {
            const dpr = window.devicePixelRatio || 1;
            canvas.width = parent.clientWidth * dpr;
            canvas.height = 200 * dpr; 
            ctx.scale(dpr, dpr);
            canvas.style.width = `${parent.clientWidth}px`;
            canvas.style.height = `200px`;
        }
        
        const width = safe(canvas.width / (window.devicePixelRatio || 1));
        const height = safe(canvas.height / (window.devicePixelRatio || 1));

        // --- 2. Time Physics ---
        const now = Date.now();
        const safeBpm = bpm > 0 ? bpm : 60;
        const rrInterval = 60000 / safeBpm;
        const timeInBeat = now - beatTimestamp;
        // Clamp progress to 1.0 (waiting at the end of the bridge if interval is long)
        const progress = Math.min(1.0, Math.max(0, timeInBeat / rrInterval));

        // --- 3. Noise & Wobble Physics ---
        // Convert mV to uV for easier thresholds. 1mV = 1000uV.
        // Baseline noise is ~5-10uV. Tension is >20uV.
        const uV = noiseLevelMv * 1000;
        // Chaos factor: 0 at 10uV, 1 at 20uV, etc.
        const chaosFactor = Math.max(0, (uV - 10) / 10); 
        
        // Wobble Calculation
        state.current.wobblePhase += 0.05 + (chaosFactor * 0.02);
        const baseWobble = Math.sin(state.current.wobblePhase) * Math.min(60, chaosFactor * 10);
        // Add some jitter
        const jitter = (Math.random() - 0.5) * chaosFactor * 5;
        const wobble = baseWobble + jitter;

        // Bridge Control Points
        const startY = height * 0.5;
        const endY = height * 0.5;
        const midX = width * 0.5;
        const midY = startY + wobble;

        // --- 4. Render Background ---
        ctx.clearRect(0, 0, width, height);

        // --- 5. Render Bridge ---
        // CRITICAL: Wrap coords in safe()
        const gradient = ctx.createLinearGradient(0, 0, safe(width), 0);
        if (state.current.hasFailed) {
             gradient.addColorStop(0, '#ef4444');
             gradient.addColorStop(1, '#7f1d1d');
        } else {
             gradient.addColorStop(0, '#2dd4bf'); // Teal
             gradient.addColorStop(0.5, chaosFactor > 2 ? '#f59e0b' : '#2dd4bf'); // Amber center if shaky
             gradient.addColorStop(1, '#2dd4bf');
        }
        
        ctx.beginPath();
        ctx.moveTo(0, startY);
        // Quadratic Bezier: Start, Control, End
        ctx.quadraticCurveTo(midX, midY, width, endY);
        
        ctx.strokeStyle = gradient;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.shadowBlur = chaosFactor > 2 ? 15 : 5;
        ctx.shadowColor = state.current.hasFailed ? '#ef4444' : '#2dd4bf';
        ctx.stroke();
        ctx.shadowBlur = 0;

        // --- 6. Ball Physics (The Latch Logic) ---
        
        // Calculate theoretical bridge position B(t)
        // Linear X approximation for smooth traversal
        const ballX = progress * width;
        
        // Calculate Y on the quadratic curve at t=progress
        // B(t) = (1-t)^2 P0 + 2(1-t)t P1 + t^2 P2
        const t = progress;
        const curveY = (1 - t) * (1 - t) * startY + 2 * (1 - t) * t * midY + t * t * endY;

        // LATCH CHECK
        if (!state.current.hasFailed) {
            // We are currently ON the bridge. Check if we should fall.
            // Danger Zone: 30% to 70% of the bridge
            const inDangerZone = t > 0.3 && t < 0.7;
            // Failure Threshold: Wobble > 25px offset
            const isUnstable = Math.abs(wobble) > 25; 

            if (inDangerZone && isUnstable) {
                // FAIL! Lock the latch.
                state.current.hasFailed = true;
                state.current.dropX = ballX;
                state.current.dropY = curveY;
                state.current.dropVelocity = 2; // Initial push downwards
            }
        }

        // --- 7. Render Ball ---
        let renderX, renderY;

        if (state.current.hasFailed) {
            // FALL ANIMATION
            state.current.dropVelocity += 0.6; // Gravity
            state.current.dropY += state.current.dropVelocity;
            
            // Maintain slight forward momentum
            state.current.dropX += 1.5; 

            renderX = state.current.dropX;
            renderY = state.current.dropY;

            // Draw "TURBULENCE" warning
            if (renderY < height - 20) {
                ctx.fillStyle = '#ef4444';
                ctx.font = 'bold 12px monospace';
                ctx.textAlign = 'center';
                ctx.fillText("TURBULENCE DETECTED", width/2, 40);
                ctx.fillStyle = 'rgba(239, 68, 68, 0.7)';
                ctx.font = '10px monospace';
                ctx.fillText("PERFUSION INTEGRITY LOST", width/2, 55);
            }
        } else {
            // BRIDGE ANIMATION
            renderX = ballX;
            renderY = curveY;
        }

        // Only draw if within bounds
        if (renderY < height + 40) {
            ctx.beginPath();
            ctx.arc(safe(renderX), safe(renderY), 8, 0, Math.PI * 2);
            
            if (state.current.hasFailed) {
                 ctx.fillStyle = '#ef4444';
                 ctx.shadowColor = '#ef4444';
            } else {
                 ctx.fillStyle = '#ffffff';
                 ctx.shadowColor = '#2dd4bf';
            }
            
            ctx.shadowBlur = 10;
            ctx.fill();
        }

        // Anchors
        ctx.fillStyle = '#64748b';
        ctx.fillRect(0, startY - 4, 15, 8);
        ctx.fillRect(width - 15, endY - 4, 15, 8);
        
        // Info Overlays
        if (!state.current.hasFailed) {
             ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.4)';
             ctx.font = '10px monospace';
             ctx.textAlign = 'right';
             ctx.fillText(`CYCLE: ${(progress * 100).toFixed(0)}%`, width - 10, height - 10);
             
             ctx.textAlign = 'left';
             const tensionLabel = chaosFactor > 2 ? "HIGH TENSION" : "FLOW STATE";
             ctx.fillStyle = chaosFactor > 2 ? '#f59e0b' : '#2dd4bf';
             ctx.fillText(tensionLabel, 10, height - 10);
        }

        requestRef.current = requestAnimationFrame(animate);
    };
    
    requestRef.current = requestAnimationFrame(animate);
    return () => {
        if (requestRef.current !== null) {
            cancelAnimationFrame(requestRef.current);
        }
    };
  }, [beatTimestamp, bpm, noiseLevelMv, isDarkMode]);

  return <canvas ref={canvasRef} className="w-full h-[200px] block rounded-xl bg-gradient-to-b from-transparent to-black/5" />;
};
