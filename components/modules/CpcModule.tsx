
import React, { useRef, useEffect, useState } from 'react';
import { Radar, Moon, Info, Ship, Hexagon, Orbit, Gamepad2, ArrowUp, ArrowDown, Sparkles } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  coherence: number; // 0-100%
  spectrum: number[]; // CPC Spectrum (Low to High Freq)
  mode: any; theme: any; isDarkMode: boolean;
  id: string; index: number; isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

const safe = (n: number) => Number.isFinite(n) ? n : 0;
const safeNum = (n: number, fallback = 0) => Number.isFinite(n) && !isNaN(n) ? n : fallback;

// --- GAME CONFIGURATION ---
type GameMode = 'ABYSS' | 'SONAR' | 'CRYSTAL' | 'ORBIT';

const GAME_CONFIGS = {
    ABYSS: { 
        label: 'Abyss Diver', 
        icon: Ship, 
        color: '#3b82f6', 
        goal: 'Sink to the bottom', 
        hint: "Breathe slowly to add weight to your submarine.",
        instruction: "Your exhalations make the submarine heavy. Long, slow breaths will make you sink into the deep blue. Short, fast breaths make you float back to the surface. Can you reach 1000m?"
    },
    SONAR: { 
        label: 'Signal Hunter', 
        icon: Radar, 
        color: '#10b981', 
        goal: 'Lock onto the signal', 
        hint: "Clear the noise by keeping your breath steady.",
        instruction: "Chaos in your heart rhythm creates 'snow' on the radar. Breathe rhythmically to clear the interference. When the screen is clean, you will lock onto the hidden signal."
    },
    CRYSTAL: { 
        label: 'Resonance Gem', 
        icon: Hexagon, 
        color: '#a855f7', 
        goal: 'Heal the crystal', 
        hint: "Smooth your rhythm to fix the cracks.",
        instruction: "Stress makes the crystal vibrate and crack. Smooth, round breathing heals the edges. Try to make the gem perfectly still and glowing purple."
    },
    ORBIT: { 
        label: 'Tidal Lock', 
        icon: Orbit, 
        color: '#facc15', 
        goal: 'Align the planets', 
        hint: "Sync your breath to stop the wobbling.",
        instruction: "The blue planet (Breath) wants to orbit the yellow sun (Heart). Irregular breathing pushes it out of orbit. Breathe in a perfect circle to lock them together."
    }
};

export const CpcModule: React.FC<Props> = ({
  coherence, spectrum, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameMode, setGameMode] = useState<GameMode>('SONAR');
  const [activeOverlay, setActiveOverlay] = useState<'SCORE' | 'DEPTH' | null>(null);
  
  // GAME STATE (Physics)
  const gameState = useRef({
      depth: 0,           // Abyss: Current Depth
      maxDepth: 0,        // Abyss: Record
      lockTimer: 0,       // Sonar: Time held in lock
      scanAngle: 0,       // Sonar: Sweep angle
      particles: [] as {x: number, y: number, s: number, a: number}[], // Abyss bubbles / Sonar noise
      crystalVertices: [] as {r: number, theta: number}[], // Crystal shape
      orbitAngle: 0,      // Orbit: Planet position
      orbitWobble: 0      // Orbit: Current chaos
  });

  // Init Particles & Geometry
  useEffect(() => {
      // Create initial pool
      for(let i=0; i<50; i++) {
          gameState.current.particles.push({
              x: Math.random(), 
              y: Math.random(), 
              s: 0.5 + Math.random(), 
              a: Math.random()
          });
      }
      // Init Crystal (Hexagon)
      for(let i=0; i<6; i++) {
          gameState.current.crystalVertices.push({ r: 1, theta: (i/6)*Math.PI*2 });
      }
  }, []);

  // --- RENDER LOOP ---
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId: number;

    const render = () => {
      // 1. SETUP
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
      const cx = w/2, cy = h/2;

      ctx.clearRect(0, 0, w, h);

      // --- GAME LOGIC ---
      const coh = safeNum(coherence, 0);
      const isGood = coh > 60; // Winning threshold
      
      // Update Game Vars
      if (gameMode === 'ABYSS') {
          // Sinking logic: High coherence = Sink (increase depth), Low = Float (decrease)
          if (coh > 50) gameState.current.depth += 0.1 * (coh/100);
          else gameState.current.depth = Math.max(0, gameState.current.depth - 0.2);
          
          if (gameState.current.depth > gameState.current.maxDepth) gameState.current.maxDepth = gameState.current.depth;
      }
      else if (gameMode === 'SONAR') {
          gameState.current.scanAngle += 0.05;
          if (isGood) gameState.current.lockTimer += 1;
          else gameState.current.lockTimer = Math.max(0, gameState.current.lockTimer - 2);
      }
      else if (gameMode === 'ORBIT') {
          gameState.current.orbitAngle += 0.02;
          const targetWobble = isGood ? 0 : (100 - coh) * 0.5;
          gameState.current.orbitWobble += (targetWobble - gameState.current.orbitWobble) * 0.05;
      }

      // --- VISUALIZERS ---

      // 1. ABYSS DIVER
      if (gameMode === 'ABYSS') {
          // Background Gradient (Darker as we go deeper)
          const depthAlpha = Math.min(0.95, gameState.current.depth / 500);
          const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
          bgGrad.addColorStop(0, `rgba(15, 23, 42, ${depthAlpha})`);
          bgGrad.addColorStop(1, `rgba(2, 6, 23, ${Math.min(1, depthAlpha + 0.1)})`);
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, w, h);

          // Particles (Bubbles) - Move UP to simulate sinking
          // Speed depends on coherence (Faster sinking = faster bubbles)
          const speed = 1 + (coh / 20); 
          ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
          gameState.current.particles.forEach(p => {
              p.y -= 0.005 * p.s * speed;
              if (p.y < 0) { p.y = 1; p.x = Math.random(); }
              const size = p.s * 3;
              ctx.beginPath();
              ctx.arc(safe(p.x * w), safe(p.y * h), size, 0, Math.PI*2);
              ctx.fill();
          });

          // The Submarine (Player)
          ctx.shadowBlur = 20;
          ctx.shadowColor = isGood ? '#3b82f6' : '#f43f5e';
          ctx.fillStyle = isGood ? '#3b82f6' : '#f43f5e';
          
          // Hull
          ctx.beginPath();
          ctx.ellipse(cx, cy, 20, 12, 0, 0, Math.PI*2);
          ctx.fill();
          // Periscope
          ctx.beginPath();
          ctx.moveTo(cx+5, cy-10);
          ctx.lineTo(cx+5, cy-18);
          ctx.lineTo(cx+12, cy-18);
          ctx.lineWidth = 3;
          ctx.strokeStyle = isGood ? '#3b82f6' : '#f43f5e';
          ctx.stroke();
          // Propeller
          const propOffset = Math.sin(Date.now() / 50) * 3;
          ctx.beginPath();
          ctx.moveTo(cx-20, cy);
          ctx.lineTo(cx-25, cy+propOffset);
          ctx.lineTo(cx-25, cy-propOffset);
          ctx.fill();
          
          // Light Cone (Headlight)
          ctx.shadowBlur = 0;
          const lightGrad = ctx.createRadialGradient(cx, cy + 20, 5, cx, cy + 100, 60);
          lightGrad.addColorStop(0, 'rgba(255, 255, 255, 0.4)');
          lightGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = lightGrad;
          ctx.beginPath();
          ctx.moveTo(cx + 15, cy + 5);
          ctx.lineTo(cx + 100, cy + 40);
          ctx.lineTo(cx + 100, cy - 30);
          ctx.fill();
      }

      // 2. SIGNAL HUNTER (SONAR)
      if (gameMode === 'SONAR') {
          // Radar Rings
          ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
          ctx.lineWidth = 1;
          for(let i=1; i<=4; i++) {
              ctx.beginPath(); ctx.arc(cx, cy, safe(Math.min(w,h)*0.4 * (i/4)), 0, Math.PI*2); ctx.stroke();
          }
          
          // Sweep Arm
          const r = Math.min(w,h) * 0.4;
          const angle = gameState.current.scanAngle;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, r, angle - 0.4, angle);
          ctx.lineTo(cx, cy);
          const sweepGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
          sweepGrad.addColorStop(0, 'rgba(16, 185, 129, 0)');
          sweepGrad.addColorStop(1, 'rgba(16, 185, 129, 0.2)');
          ctx.fillStyle = sweepGrad;
          ctx.fill();

          // Noise vs Signal
          const noiseLevel = 100 - coh;
          if (noiseLevel > 20) {
              // Draw Noise Blips (Clutter)
              ctx.fillStyle = '#ef4444';
              const numBlips = Math.floor(noiseLevel / 5);
              // Use particle pool for persistent positions to avoid flicker
              gameState.current.particles.slice(0, numBlips).forEach(p => {
                  // Only draw if sweep passed recently (fake persistence)
                  const pAngle = Math.atan2(p.y - 0.5, p.x - 0.5);
                  let diff = angle - pAngle;
                  while (diff < 0) diff += Math.PI*2;
                  diff = diff % (Math.PI*2);
                  
                  if (diff < 1.0) {
                      const alpha = 1.0 - diff;
                      ctx.globalAlpha = alpha;
                      const px = cx + (p.x - 0.5) * r * 1.8; 
                      const py = cy + (p.y - 0.5) * r * 1.8;
                      // Keep within circle
                      if (Math.hypot(px-cx, py-cy) < r) {
                          ctx.beginPath(); ctx.arc(px, py, 2, 0, Math.PI*2); ctx.fill();
                      }
                      ctx.globalAlpha = 1.0;
                  }
              });
          }

          // Central Target (The Goal)
          // Gets more solid as coherence rises
          const lockProgress = Math.min(100, gameState.current.lockTimer) / 100;
          ctx.beginPath();
          ctx.arc(cx, cy, 10 + (1-lockProgress)*20, 0, Math.PI*2);
          ctx.strokeStyle = isGood ? '#10b981' : '#ef4444';
          ctx.lineWidth = 2;
          ctx.setLineDash([2, 2]);
          ctx.stroke();
          ctx.setLineDash([]);

          if (lockProgress > 0.1) {
              // Locked Bracket Animation
              const size = 30 * (2 - lockProgress);
              ctx.strokeStyle = '#10b981';
              ctx.lineWidth = 2;
              const gap = 10;
              // Corners
              ctx.beginPath();
              ctx.moveTo(cx - size, cy - size + gap); ctx.lineTo(cx - size, cy - size); ctx.lineTo(cx - size + gap, cy - size);
              ctx.moveTo(cx + size, cy - size + gap); ctx.lineTo(cx + size, cy - size); ctx.lineTo(cx + size - gap, cy - size);
              ctx.moveTo(cx - size, cy + size - gap); ctx.lineTo(cx - size, cy + size); ctx.lineTo(cx - size + gap, cy + size);
              ctx.moveTo(cx + size, cy + size - gap); ctx.lineTo(cx + size, cy + size); ctx.lineTo(cx + size - gap, cy + size);
              ctx.stroke();
              
              // Core Glow
              ctx.fillStyle = `rgba(16, 185, 129, ${lockProgress * 0.5})`;
              ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI*2); ctx.fill();
          }
      }

      // 3. RESONANCE CRYSTAL
      if (gameMode === 'CRYSTAL') {
          const r = Math.min(w,h) * 0.35;
          
          // Draw Edges
          ctx.beginPath();
          gameState.current.crystalVertices.forEach((v, i) => {
              // Perturb vertices based on lack of coherence
              const stability = coh / 100;
              const noise = Math.sin(Date.now()/200 + i) * (1 - stability) * 30;
              const vr = r + noise;
              
              const vx = cx + Math.cos(v.theta) * vr;
              const vy = cy + Math.sin(v.theta) * vr;
              if (i===0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
          });
          ctx.closePath();
          
          // Fill Style
          const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
          if (isGood) {
              grad.addColorStop(0, '#e879f9');
              grad.addColorStop(1, '#a855f7');
              ctx.shadowColor = '#a855f7';
              ctx.shadowBlur = 20;
          } else {
              grad.addColorStop(0, '#94a3b8');
              grad.addColorStop(1, '#475569');
              ctx.shadowBlur = 0;
          }
          
          ctx.fillStyle = grad;
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#fff';
          ctx.stroke();
          ctx.shadowBlur = 0;
          
          // Inner Facets
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          gameState.current.crystalVertices.forEach((v, i) => {
              const stability = coh / 100;
              const noise = Math.sin(Date.now()/200 + i) * (1 - stability) * 30;
              const vr = r + noise;
              const vx = cx + Math.cos(v.theta) * vr;
              const vy = cy + Math.sin(v.theta) * vr;
              ctx.moveTo(cx, cy);
              ctx.lineTo(vx, vy);
          });
          ctx.lineWidth = 1;
          ctx.globalAlpha = 0.5;
          ctx.stroke();
          ctx.globalAlpha = 1;
      }

      // 4. TIDAL LOCK (ORBIT)
      if (gameMode === 'ORBIT') {
          const sunR = 30;
          const orbitR = Math.min(w,h) * 0.35;
          
          // Sun (Heart)
          ctx.beginPath();
          ctx.arc(cx, cy, sunR, 0, Math.PI*2);
          ctx.fillStyle = '#facc15';
          ctx.shadowColor = '#facc15';
          ctx.shadowBlur = 20;
          ctx.fill();
          ctx.shadowBlur = 0;
          
          // Orbit Path
          ctx.beginPath();
          // Deform orbit if low coherence
          const wobble = gameState.current.orbitWobble;
          for(let a=0; a<=Math.PI*2; a+=0.1) {
              const distortions = Math.sin(a * 5 + Date.now()/500) * wobble;
              const ox = cx + Math.cos(a) * (orbitR + distortions);
              const oy = cy + Math.sin(a) * (orbitR + distortions);
              if (a===0) ctx.moveTo(ox, oy); else ctx.lineTo(ox, oy);
          }
          ctx.closePath();
          ctx.strokeStyle = isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)';
          ctx.setLineDash([5, 5]);
          ctx.stroke();
          ctx.setLineDash([]);
          
          // Planet (Breath)
          const angle = gameState.current.orbitAngle;
          // Apply wobble to planet position too
          const planetDist = orbitR + (Math.sin(angle * 5 + Date.now()/500) * wobble);
          const px = cx + Math.cos(angle) * planetDist;
          const py = cy + Math.sin(angle) * planetDist;
          
          ctx.beginPath();
          ctx.arc(px, py, 15, 0, Math.PI*2);
          ctx.fillStyle = '#38bdf8';
          ctx.fill();
          
          // Tidal Locking Beam
          if (isGood) {
              ctx.beginPath();
              ctx.moveTo(cx, cy);
              ctx.lineTo(px, py);
              ctx.strokeStyle = 'rgba(250, 204, 21, 0.5)';
              ctx.lineWidth = 4;
              ctx.stroke();
          }
      }

      frameId = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(frameId);
  }, [spectrum, coherence, isDarkMode, gameMode]);

  const safeCoh = safeNum(coherence);
  const color = GAME_CONFIGS[gameMode].color;

  return (
    <ModuleWrapper
      id={id} index={index} 
      title="Deep Trance Sonar" 
      subtitle="Cardiopulmonary Coupling"
      icon={<Gamepad2 style={{ color }} size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={<span className={`text-[9px] font-bold`} style={{ color }}>{GAME_CONFIGS[gameMode].label}</span>}
    >
      <div className="relative flex flex-col gap-4">
          
          {/* HEADER & SWITCHER */}
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-3">
              <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black whitespace-nowrap`}>Game Mode</span>
              <span className={`text-[8px] ${mode.muted} uppercase tracking-wider whitespace-nowrap`}>{GAME_CONFIGS[gameMode].goal}</span>
            </div>
            
            <div className="flex bg-black/20 rounded-lg p-0.5 border border-white/5">
                {(Object.keys(GAME_CONFIGS) as GameMode[]).map(gm => {
                    const Icon = GAME_CONFIGS[gm].icon;
                    return (
                        <button 
                            key={gm}
                            onClick={() => setGameMode(gm)}
                            className={`p-1.5 rounded ${gameMode === gm ? 'bg-slate-700 text-white' : 'text-slate-500 hover:text-slate-300'}`}
                            title={GAME_CONFIGS[gm].label}
                        >
                            <Icon size={12} />
                        </button>
                    );
                })}
            </div>
          </div>

          {/* GAME VIEWPORT */}
          <div className={`h-64 w-full ${isDarkMode ? 'bg-[#020202]' : 'bg-slate-900'} rounded-xl border ${mode.modalBorder} relative overflow-hidden group shadow-inner flex flex-col items-center justify-center`}>
              <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />
              
              {/* COACH OVERLAY (Top Center) */}
              <div className="absolute top-4 px-4 py-2 bg-black/60 backdrop-blur-md rounded-full border border-white/10 text-center animate-in slide-in-from-top-4 duration-500">
                  <span className="text-[10px] font-bold text-white block uppercase tracking-widest mb-0.5">
                      {safeCoh > 60 ? "GREAT JOB!" : "ADJUST BREATH"}
                  </span>
                  <span className={`text-[9px] font-medium ${safeCoh > 60 ? 'text-emerald-400' : 'text-yellow-400'}`}>
                      {safeCoh > 60 ? "Hold this rhythm..." : GAME_CONFIGS[gameMode].hint}
                  </span>
              </div>

              {/* STATS OVERLAY (Bottom Corners) */}
              <div className="absolute bottom-4 left-4 flex flex-col">
                  <span className="text-[8px] font-bold text-slate-500 uppercase tracking-widest">Coherence</span>
                  <span className={`text-xl font-mono font-bold ${safeCoh > 50 ? 'text-emerald-400' : 'text-slate-400'}`}>
                      {safeCoh.toFixed(0)}%
                  </span>
              </div>

              {gameMode === 'ABYSS' && (
                  <div className="absolute bottom-4 right-4 flex flex-col items-end">
                      <span className="text-[8px] font-bold text-slate-500 uppercase tracking-widest">Depth</span>
                      <span className="text-xl font-mono font-bold text-blue-400">
                          {gameState.current.depth.toFixed(0)}m
                      </span>
                  </div>
              )}
              {gameMode === 'SONAR' && (
                  <div className="absolute bottom-4 right-4 flex flex-col items-end">
                      <span className="text-[8px] font-bold text-slate-500 uppercase tracking-widest">Lock Time</span>
                      <span className="text-xl font-mono font-bold text-emerald-400">
                          {(gameState.current.lockTimer / 60).toFixed(1)}s
                      </span>
                  </div>
              )}
          </div>

          {/* DYNAMIC INSTRUCTIONS FOOTER */}
          <div className={`p-3 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex items-start gap-3 animate-in fade-in slide-in-from-top-1`}>
              <div className="mt-0.5 p-1 rounded-full bg-white/10 shrink-0">
                  <Info size={10} className="text-slate-400" />
              </div>
              <div className="space-y-1">
                  <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>
                      How to Play: <span style={{ color: GAME_CONFIGS[gameMode].color }}>{GAME_CONFIGS[gameMode].label}</span>
                  </span>
                  <p className={`text-[10px] ${mode.subtext} leading-relaxed`}>
                      {GAME_CONFIGS[gameMode].instruction}
                  </p>
              </div>
          </div>

      </div>
    </ModuleWrapper>
  );
};
