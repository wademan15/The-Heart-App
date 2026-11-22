
import React, { useRef, useEffect } from 'react';

interface Props {
  data: { f: number; p: number }[]; // Current Spectrum Frame
  isDarkMode: boolean;
  sampleRate?: number; // e.g. 4Hz
}

// Helper to prevent Canvas crashes
const safe = (n: number) => Number.isFinite(n) ? n : 0;

// HEATMAP GRADIENT (Magma/Inferno Style)
const getHeatColor = (intensity: number, isDarkMode: boolean) => {
    // Sigmoid curve to emphasize peaks
    const val = 1 / (1 + Math.exp(-10 * (intensity - 0.4)));
    
    // Magma-like colors: Black -> Purple -> Orange -> Yellow -> White
    const r = Math.min(255, val * 300);
    const g = Math.min(255, val * val * 255);
    const b = Math.min(255, val * 100 + 50);
    const a = Math.min(1, intensity * 2.5); // Boosted alpha for visibility

    if (isDarkMode) {
        return `rgba(${safe(r)}, ${safe(g)}, ${safe(b)}, ${safe(a)})`;
    } else {
        // Light Mode: Inverted to dark ink (Blue/Purple/Black)
        return `rgba(${safe(255-r)}, ${safe(255-g)}, ${safe(255-b)}, ${safe(a)})`;
    }
};

export const DiagnosticsSpectrogram: React.FC<Props> = ({ data, isDarkMode }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // Stores the history of spectrum slices. 
  const historyRef = useRef<Uint8Array[]>([]);
  const maxHistory = 300; // Resolution width

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    // --- 1. RESIZE & SETUP (Always Run) ---
    const parent = canvas.parentElement;
    if (parent) {
        const dpr = window.devicePixelRatio || 1;
        // Check dimensions to prevent flickering resets
        const targetW = parent.clientWidth * dpr;
        const targetH = parent.clientHeight * dpr;
        
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
            ctx.scale(dpr, dpr);
        }
    }

    const w = safe(canvas.width / (window.devicePixelRatio || 1));
    const h = safe(canvas.height / (window.devicePixelRatio || 1));

    // Clear Canvas
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    // --- 2. PROCESS DATA (If Available) ---
    if (data && data.length > 0) {
        // Filter for 0Hz to 0.5Hz (Biologic Band)
        const relevantData = data.filter(d => d.f <= 0.5);
        const height = relevantData.length;
        
        if (height > 0) {
            // Find local max for normalization stability
            const maxP = Math.max(...relevantData.map(d => d.p)) || 1;
            
            // Create column buffer
            const column = new Uint8Array(height);
            for (let i = 0; i < height; i++) {
                const p = relevantData[i].p;
                // Logarithmic scaling
                const norm = Math.log10(p + 1) / Math.log10(maxP + 1); 
                column[i] = Math.floor(Math.min(1, Math.max(0, norm)) * 255);
            }

            // Update History
            historyRef.current.push(column);
            if (historyRef.current.length > maxHistory) {
                historyRef.current.shift();
            }
        }
    }

    // --- 3. RENDER HISTORY ---
    // If history is empty, we just show the grid (below)
    const colWidth = w / maxHistory;
    
    historyRef.current.forEach((col, xIndex) => {
        const x = xIndex * colWidth;
        const numBins = col.length;
        const binHeight = h / numBins;

        for (let yIndex = 0; yIndex < numBins; yIndex++) {
            // Invert Y so 0Hz is at bottom
            const y = h - ((yIndex + 1) * binHeight);
            const intensity = col[yIndex] / 255;
            
            // Optimization: Only draw if visible
            if (intensity > 0.05) {
                ctx.fillStyle = getHeatColor(intensity, isDarkMode);
                // Draw slightly overlapping rects to prevent gaps
                ctx.fillRect(safe(x), safe(y), safe(colWidth + 0.5), safe(binHeight + 0.5));
            }
        }
    });

    // --- 4. DRAW AXIS OVERLAYS (Reference Grid) ---
    ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)';
    ctx.font = '9px monospace';
    
    // Frequency Lines
    // 0.10 Hz (Mayer)
    const yMayer = h - ((0.10 / 0.5) * h);
    if (yMayer > 0 && yMayer < h) {
        ctx.strokeStyle = isDarkMode ? 'rgba(251, 191, 36, 0.3)' : 'rgba(217, 119, 6, 0.3)'; // Amber
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath(); ctx.moveTo(0, safe(yMayer)); ctx.lineTo(w, safe(yMayer)); ctx.stroke();
        ctx.fillText("0.1Hz (Mayer)", w - 65, safe(yMayer - 2));
    }

    // 0.25 Hz (HF Start)
    const yHF = h - ((0.25 / 0.5) * h);
    if (yHF > 0 && yHF < h) {
        ctx.strokeStyle = isDarkMode ? 'rgba(34, 211, 238, 0.3)' : 'rgba(8, 145, 178, 0.3)'; // Cyan
        ctx.setLineDash([2, 2]);
        ctx.beginPath(); ctx.moveTo(0, safe(yHF)); ctx.lineTo(w, safe(yHF)); ctx.stroke();
        ctx.fillText("0.25Hz (Vagal)", w - 70, safe(yHF - 2));
    }

    // Time Arrow
    ctx.setLineDash([]);
    ctx.fillStyle = isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)';
    ctx.fillText("Time →", 10, h - 5);

  }, [data, isDarkMode]);

  return <canvas ref={canvasRef} className="w-full h-full block rounded-lg bg-black/10 dark:bg-black/40" />;
};
