
import React, { useRef, useEffect, useState } from 'react';
import { History, Square, Save, Volume2, VolumeX, Mountain, Map, Footprints, Flag, Sun, Play, Terminal, Cpu, Info, Wind, Sliders } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';

interface Props {
  alpha2: number; // Current instantaneous metric
  rawSignal: number[]; // Passed from App (the main RR buffer)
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

type SessionStatus = 'SETUP' | 'RECORDING' | 'FINISHED';
type TerrainType = 'HILLS' | 'PLATEAU' | 'PEAKS';

interface TerrainSegment {
    id: number;
    alpha: number;
    type: TerrainType;
    height: number; // 0-1 normalized
    color: string;
    roughness: number; // For noise generation
}

interface AnalystLogEntry {
    time: string;
    message: string;
    type: 'FLOW' | 'ENTROPY' | 'RIGID' | 'SYSTEM';
}

// Helper to prevent Canvas crashes
const safe = (n: number) => Number.isFinite(n) ? n : 0;

// --- AUDIO PHYSICS ENGINE (Zero-Dependency) ---
class HorizonAudioEngine {
    ctx: AudioContext;
    masterGain: GainNode;
    windGain: GainNode;
    riverGain: GainNode;
    oceanGain: GainNode;
    
    windSource: AudioBufferSourceNode | null = null;
    riverSource: AudioBufferSourceNode | null = null;
    oceanSource: AudioBufferSourceNode | null = null;
    lfoOcean: OscillatorNode | null = null;

    constructor() {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        this.ctx = new AudioContextClass();
        this.masterGain = this.ctx.createGain();
        this.masterGain.connect(this.ctx.destination);
        this.masterGain.gain.value = 0; 

        this.windGain = this.ctx.createGain();
        this.riverGain = this.ctx.createGain();
        this.oceanGain = this.ctx.createGain();

        this.windGain.connect(this.masterGain);
        this.riverGain.connect(this.masterGain);
        this.oceanGain.connect(this.masterGain);

        this.windGain.gain.value = 0;
        this.riverGain.gain.value = 0;
        this.oceanGain.gain.value = 0;
    }

    createNoiseBuffer(type: 'white' | 'pink' | 'brown') {
        const bufferSize = this.ctx.sampleRate * 2; 
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const output = buffer.getChannelData(0);
        let lastOut = 0;
        for (let i = 0; i < bufferSize; i++) {
            const white = Math.random() * 2 - 1;
            if (type === 'white') {
                output[i] = white;
            } else if (type === 'pink') {
                output[i] = (lastOut + (0.02 * white)) / 1.02;
                lastOut = output[i];
                output[i] *= 3.5; 
            } else if (type === 'brown') {
                lastOut = (lastOut + (0.02 * white)) / 1.02;
                output[i] = lastOut * 3.5; 
            }
        }
        return buffer;
    }

    start() {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        this.masterGain.gain.setTargetAtTime(0.6, this.ctx.currentTime, 1);
        const t = this.ctx.currentTime;

        // WIND (White -> Bandpass)
        const windNoise = this.ctx.createBufferSource();
        windNoise.buffer = this.createNoiseBuffer('white');
        windNoise.loop = true;
        const windFilter = this.ctx.createBiquadFilter();
        windFilter.type = 'bandpass';
        windFilter.frequency.value = 600;
        windNoise.connect(windFilter).connect(this.windGain);
        windNoise.start(t);
        this.windSource = windNoise;

        // RIVER (Pink -> Lowpass)
        const riverNoise = this.ctx.createBufferSource();
        riverNoise.buffer = this.createNoiseBuffer('pink');
        riverNoise.loop = true;
        const riverFilter = this.ctx.createBiquadFilter();
        riverFilter.type = 'lowpass';
        riverFilter.frequency.value = 800;
        riverNoise.connect(riverFilter).connect(this.riverGain);
        riverNoise.start(t);
        this.riverSource = riverNoise;

        // OCEAN (Brown -> Lowpass + LFO)
        const oceanNoise = this.ctx.createBufferSource();
        oceanNoise.buffer = this.createNoiseBuffer('brown');
        oceanNoise.loop = true;
        const oceanFilter = this.ctx.createBiquadFilter();
        oceanFilter.type = 'lowpass';
        oceanFilter.frequency.value = 300;
        
        const lfoGain = this.ctx.createGain();
        lfoGain.gain.value = 0.5;
        this.lfoOcean = this.ctx.createOscillator();
        this.lfoOcean.frequency.value = 0.15; 
        this.lfoOcean.connect(lfoGain.gain);
        
        oceanNoise.connect(oceanFilter).connect(lfoGain).connect(this.oceanGain);
        oceanNoise.start(t);
        this.lfoOcean.start(t);
        this.oceanSource = oceanNoise;
    }

    updateMix(alpha2: number) {
        const t = this.ctx.currentTime;
        const ramp = 0.5;

        let targetWind = 0;
        let targetRiver = 0;
        let targetOcean = 0;

        if (alpha2 < 0.75) {
            // ENTROPY: Windy, thin
            targetWind = 0.8;
            targetRiver = 0.2;
        } else if (alpha2 >= 0.85 && alpha2 <= 1.15) {
            // FLOW: River/Ocean mix (Pink Noise)
            targetRiver = 0.8;
            targetOcean = 0.4;
        } else {
            // RIGIDITY: Deep rumble (Brown)
            targetOcean = 0.9;
            targetRiver = 0.1;
        }

        this.windGain.gain.setTargetAtTime(targetWind, t, ramp);
        this.riverGain.gain.setTargetAtTime(targetRiver, t, ramp);
        this.oceanGain.gain.setTargetAtTime(targetOcean, t, ramp);
    }

    stop() {
        const t = this.ctx.currentTime;
        this.masterGain.gain.setTargetAtTime(0, t, 0.2);
        setTimeout(() => {
            this.windSource?.stop();
            this.riverSource?.stop();
            this.oceanSource?.stop();
            this.lfoOcean?.stop();
            this.ctx.close();
        }, 300);
    }
}

const SCALE_OPTIONS = [
    { label: "Short Hike", minutes: 5, desc: "Quick Reset", icon: Footprints },
    { label: "Ridge Walk", minutes: 10, desc: "Standard", icon: Mountain },
    { label: "The Horizon", minutes: 20, desc: "Deep Immersion", icon: Map },
];

export const MemoryHorizonModule: React.FC<Props> = ({
  alpha2, rawSignal, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  
  // --- SESSION STATE ---
  const [status, setStatus] = useState<SessionStatus>('SETUP');
  const [durationMinutes, setDurationMinutes] = useState(10);
  const [timeLeft, setTimeLeft] = useState(0);
  const [startTime, setTimeStart] = useState(0);
  const [isSonicFeedback, setIsSonicFeedback] = useState(false);
  
  // --- BREATH ENGINE STATE ---
  const [breathConfig, setBreathConfig] = useState({
      inhale: 5.0,
      holdIn: 0.0,
      exhale: 5.0,
      holdOut: 0.0
  });

  // --- ANALYST STATE ---
  const [analystLog, setAnalystLog] = useState<AnalystLogEntry[]>([]);
  const [finalSummary, setFinalSummary] = useState<string>('');
  const logContainerRef = useRef<HTMLDivElement>(null);
  
  // LANDSCAPE STATE
  const landscapeRef = useRef<TerrainSegment[]>([]);
  const segmentAccumulator = useRef<number[]>([]);
  const lastSegmentTime = useRef(0);
  const lastLogTime = useRef(0);
  const breathConfigRef = useRef(breathConfig);

  useEffect(() => {
      breathConfigRef.current = breathConfig;
  }, [breathConfig]);
  
  // Audio Engine
  const audioRef = useRef<HorizonAudioEngine | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const addLogEntry = (message: string, type: AnalystLogEntry['type']) => {
      const now = new Date();
      const timeStr = `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}:${now.getSeconds().toString().padStart(2,'0')}`;
      setAnalystLog(prev => [{ time: timeStr, message, type }, ...prev].slice(0, 20));
  };

  // --- RECORDING LOGIC ---
  useEffect(() => {
      let interval: any;
      if (status === 'RECORDING') {
          interval = setInterval(() => {
              const now = Date.now();
              const elapsed = (now - startTime) / 1000;
              const totalSeconds = durationMinutes * 60;
              const remaining = Math.max(0, totalSeconds - elapsed);
              setTimeLeft(remaining);
              if (remaining <= 0) stopSession();
          }, 1000);
      }
      return () => clearInterval(interval);
  }, [status, startTime, durationMinutes]);

  // Data Ingestion & Terrain Construction Loop
  useEffect(() => {
      if (status === 'RECORDING' && rawSignal.length > 0) {
          const now = Date.now();
          segmentAccumulator.current.push(alpha2);

          // Every 15 seconds, check for analyst commentary
          if (now - lastLogTime.current > 15000) {
              lastLogTime.current = now;
              if (alpha2 < 0.75) {
                  addLogEntry("System entering entropic drift. High signal complexity detected.", 'ENTROPY');
              } else if (alpha2 > 1.25) {
                  addLogEntry("Biometric rigidity peaking. System nearing deterministic limit.", 'RIGID');
              } else if (alpha2 >= 0.9 && alpha2 <= 1.1) {
                  addLogEntry("Phase lock achieved. Fractal scaling optimized.", 'FLOW');
              } else {
                  addLogEntry("Monitoring baseline fluctuations. Grid stability within norms.", 'SYSTEM');
              }
          }

          // Every 30 seconds, bake a new segment
          if (now - lastSegmentTime.current > 30000) {
              const avgAlpha = segmentAccumulator.current.reduce((a,b)=>a+b,0) / segmentAccumulator.current.length || 1.0;
              
              let type: TerrainType = 'HILLS';
              let color = '#22d3ee'; // Cyan (Flow)
              let height = 0.5;
              let roughness = 0.5;

              if (avgAlpha < 0.8) {
                  type = 'PLATEAU';
                  color = '#f472b6'; // Neon Pink (Entropy)
                  height = 0.2;
                  roughness = 0.9; // Jittery
                  addLogEntry("Terrain shift: Plateau formation detected. Vagal tone decreasing.", 'ENTROPY');
              } else if (avgAlpha > 1.2) {
                  type = 'PEAKS';
                  color = '#fbbf24'; // Neon Amber (Rigid)
                  height = 0.8;
                  roughness = 0.1; // Rigid
                  addLogEntry("Terrain shift: Peaks rising. Parasympathetic brake tightening.", 'RIGID');
              } else {
                  addLogEntry("Terrain shift: Rolling hills stabilized. Homeostasis confirmed.", 'FLOW');
              }

              landscapeRef.current.push({
                  id: Date.now(),
                  alpha: avgAlpha,
                  type,
                  height,
                  color,
                  roughness
              });

              segmentAccumulator.current = [];
              lastSegmentTime.current = now;
          }
      }
      
      // Update Audio Mix
      if (isSonicFeedback && audioRef.current) {
          audioRef.current.updateMix(alpha2);
      }

  }, [rawSignal, status, alpha2, isSonicFeedback]);

  const toggleSonicFeedback = () => {
      if (!isSonicFeedback) {
          audioRef.current = new HorizonAudioEngine();
          audioRef.current.start();
          setIsSonicFeedback(true);
          addLogEntry("Audio feedback initialized. Sonifying the grid.", 'SYSTEM');
      } else {
          audioRef.current?.stop();
          audioRef.current = null;
          setIsSonicFeedback(false);
          addLogEntry("Audio feedback terminated.", 'SYSTEM');
      }
  };

  const generateSummary = () => {
      const segments = landscapeRef.current;
      if (segments.length === 0) return "Session too short for valid synthesis.";
      
      const avgAlpha = segments.reduce((a,b) => a + b.alpha, 0) / segments.length;
      const types = segments.map(s => s.type);
      const flowCount = types.filter(t => t === 'HILLS').length;
      const flowPct = (flowCount / segments.length) * 100;
      
      let summary = `DIAMOND MIND REPORT: Session sustained for ${durationMinutes} minutes. `;
      summary += `Overall fractal coefficient (α2) averaged ${avgAlpha.toFixed(2)}, indicating a `;
      
      if (avgAlpha > 1.1) summary += "deterministic and focused state. Your nervous system was biased toward rigidity, showing strong willpower but potential for over-concentration. ";
      else if (avgAlpha < 0.9) summary += "highly complex and non-linear state. This suggests significant creative flow, though perhaps at the cost of rhythmic stability. ";
      else summary += "perfect balance of predictability and novelty. This is the 'Resonance Zone' where biological energy is most efficiently stored. ";

      summary += `\n\nGRID ANALYSIS: Your landscape was ${flowPct.toFixed(0)}% composed of rolling Flow Hills. `;
      if (flowPct > 80) summary += "This is a master-level result, showing profound autonomic control and scale-free stability.";
      else if (flowPct > 50) summary += "Solid performance. You managed to maintain coherence despite periodic intrusions of entropy.";
      else summary += "The landscape was fragmented. This indicates 'Autonomic Storms'—frequent transitions between focus and distraction. Focus on the lengthening the exhale.";

      setFinalSummary(summary);
  };

  const startSession = (minutes: number) => {
      setDurationMinutes(minutes);
      landscapeRef.current = []; 
      segmentAccumulator.current = [];
      setAnalystLog([]);
      
      landscapeRef.current.push({
          id: Date.now(),
          alpha: 1.0,
          type: 'HILLS',
          height: 0.5,
          color: '#22d3ee', 
          roughness: 0.5
      });

      setTimeStart(Date.now());
      lastSegmentTime.current = Date.now();
      lastLogTime.current = Date.now();
      setTimeLeft(minutes * 60);
      setStatus('RECORDING');
      addLogEntry(`Protocol initiated. Targeting ${minutes}min horizon.`, 'SYSTEM');
  };

  const stopSession = () => {
      generateSummary();
      setStatus('FINISHED');
      if (audioRef.current) {
          audioRef.current.stop();
          audioRef.current = null;
          setIsSonicFeedback(false);
      }
      addLogEntry("Protocol finished. Synthesizing data...", 'SYSTEM');
  };

  const resetSession = () => {
      setStatus('SETUP');
      landscapeRef.current = [];
      setAnalystLog([]);
      setFinalSummary('');
  };

  // --- VISUALIZER LOOP ---
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId: number;
    
    // Starfield gen
    const stars: {x: number, y: number, b: number}[] = [];
    for(let i=0; i<80; i++) stars.push({x: Math.random(), y: Math.random() * 0.6, b: Math.random()});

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
        const cx = w/2;
        const cy = h * 0.6; // Horizon Line at 60% down

        // 2. Background (Synthwave Sky)
        const skyGrad = ctx.createLinearGradient(0, 0, 0, cy);
        skyGrad.addColorStop(0, '#1e1b4b');   // Indigo 950 (Top)
        skyGrad.addColorStop(0.4, '#4c1d95'); // Violet 900
        skyGrad.addColorStop(0.8, '#be185d'); // Pink 700
        skyGrad.addColorStop(1, '#fbcfe8');   // Pink 200 (Horizon Glow)
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, w, cy);

        // 3. Stars (Twinkling)
        ctx.fillStyle = '#fff';
        stars.forEach(s => {
            const twinkle = Math.random() > 0.98 ? 0 : s.b;
            ctx.globalAlpha = twinkle;
            ctx.beginPath(); 
            ctx.arc(safe(s.x * w), safe(s.y * cy), Math.random() > 0.9 ? 1.5 : 1, 0, Math.PI*2); 
            ctx.fill();
        });
        ctx.globalAlpha = 1;

        // 4. THE SUN (Retro Gradient)
        const time = Date.now();
        
        // SYNC GLOW TO USER BREATH CONFIG
        const config = breathConfigRef.current;
        const totalCycleSeconds = config.inhale + config.holdIn + config.exhale + config.holdOut;
        const totalBreathMs = (totalCycleSeconds > 0 ? totalCycleSeconds : 10) * 1000;
        
        // Dramatic breathing pulse: cycle speed tuned to user's breath engine
        const breathOsc = Math.sin(time / totalBreathMs * Math.PI * 2);
        const glowFactor = (breathOsc + 1) / 2; // 0 to 1
        
        const baseRadius = (h * 0.25);
        const sunRadius = baseRadius; // RADIUS IS NOW STATIC - DR. ARIS DIRECTIVE
        const sunY = cy - (baseRadius * 0.5); // Sitting above horizon

        // Sun Gradient (Yellow Top -> Pink Bottom)
        const sunGrad = ctx.createLinearGradient(safe(cx), safe(sunY - sunRadius), safe(cx), safe(sunY + sunRadius));
        sunGrad.addColorStop(0, '#facc15'); // Yellow 400
        sunGrad.addColorStop(0.5, '#f43f5e'); // Rose 500
        sunGrad.addColorStop(1, '#ec4899'); // Pink 500
        
        ctx.save();
        // Dramatic Glow Pulse (Glow only, no size change)
        ctx.shadowBlur = 10 + (glowFactor * 75); 
        ctx.shadowColor = '#f43f5e';
        ctx.globalAlpha = 0.8 + (glowFactor * 0.2); // Subtle intensity shift
        
        ctx.beginPath();
        ctx.arc(safe(cx), safe(sunY), safe(sunRadius), 0, Math.PI*2);
        ctx.fillStyle = sunGrad;
        ctx.fill();
        ctx.restore();

        // 5. THE WATER SURFACE (Base)
        const waterGrad = ctx.createLinearGradient(0, safe(cy), 0, h);
        waterGrad.addColorStop(0, '#312e81'); // Indigo 900
        waterGrad.addColorStop(1, '#0f172a'); // Slate 900
        ctx.fillStyle = waterGrad;
        ctx.fillRect(0, safe(cy), w, h-cy);

        // --- BIO-FEEDBACK WATER RIPPLES ---
        const flowState = Math.max(0, Math.min(2, alpha2 || 1.0));
        const waveAmp = flowState < 0.8 ? 8 : (flowState > 1.2 ? 2 : 5);
        const waveSpeed = flowState < 0.8 ? 0.005 : 0.002;
        
        // Grid Physics Parameters
        const GRID_LINES = 14;
        const gridCycle = 3000;
        const gridPhase = (time % gridCycle) / gridCycle; // 0 to 1 linear ramp

        // --- TERRAIN UTILS FOR REFLECTION ---
        const totalDurationMs = durationMinutes * 60 * 1000;
        const segmentWidth = w / ((durationMinutes * 60) / 30); 
        const elapsedMs = status === 'RECORDING' ? Date.now() - startTime : (status === 'FINISHED' ? totalDurationMs : 0);
        const cursorX = (elapsedMs / totalDurationMs) * w;

        const getHeightAt = (targetX: number) => {
            const segments = landscapeRef.current;
            const segIdx = Math.floor(targetX / segmentWidth);
            const seg = segments[segIdx];
            if (!seg) {
                if (status === 'RECORDING' && targetX <= cursorX) {
                     return (1 - (alpha2 < 0.8 ? 0.3 : alpha2 > 1.2 ? 0.8 : 0.5)) * (h * 0.25);
                }
                return 0;
            }
            const noise = Math.sin((targetX % segmentWidth) * 0.2 + seg.id) * (seg.roughness * 8);
            const rawH = (1 - seg.height) * (h * 0.25); 
            return rawH + noise;
        };

        // --- 6. 3D REFLECTION SIMULATION (LOCKED TO SINE WAVES) ---
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, safe(cy), w, h-cy);
        ctx.clip(); // Clip to water area

        // Soft vaporwave glow for reflection
        ctx.filter = 'blur(1.5px)';

        // Reflection Colors: Inverted Mirror of Sun
        const reflectGrad = ctx.createLinearGradient(0, safe(cy), 0, safe(cy + baseRadius * 2.5));
        reflectGrad.addColorStop(0, '#ec4899'); // Pink
        reflectGrad.addColorStop(0.5, '#f43f5e'); // Rose
        reflectGrad.addColorStop(1, '#facc15'); // Yellow
        
        const REFLECTION_ALPHA_CAP = 0.22; 
        const SHIMMER_FLOOR = 0.45;        
        const SHIMMER_PEAK_RATIO = 0.25;   
        const activeColor = landscapeRef.current[landscapeRef.current.length-1]?.color || '#22d3ee';

        // SYNC LOOP: This now handles BOTH Sun and Mountain reflections 1 to 1
        for (let i = 0; i < GRID_LINES; i++) {
            const p = (i + gridPhase) / GRID_LINES;
            const base_y = cy + (Math.pow(p, 3) * (h-cy)); 
            const distFromHorizon = base_y - cy;
            const mirroredSkyY = cy - distFromHorizon;

            ctx.beginPath();
            const resolution = 5; // Higher res for locking
            for (let x = 0; x <= w; x += resolution) {
                const perspectiveAmp = waveAmp * Math.pow(p, 2) * 1.5; 
                const wave1 = Math.sin(x * 0.02 + time * waveSpeed * 2);
                const wave2 = Math.sin(x * 0.05 - time * waveSpeed);
                const offset = (wave1 + wave2 * 0.5) * perspectiveAmp;
                
                const alphaWobble = (wave1 + wave2) * waveAmp * (0.1 + (flowState * 0.2));
                const drawX = x + alphaWobble;
                const drawY = base_y + offset;

                // 6a. MOUNTAIN REFLECTION CHECK (Directly in loop)
                const mountainH = getHeightAt(x);
                if (distFromHorizon <= mountainH) {
                    ctx.save();
                    // Draw wireframe bits for reflected mountains
                    ctx.globalAlpha = 0.15 * p;
                    ctx.strokeStyle = activeColor;
                    ctx.lineWidth = 0.5 + (p * 2);
                    ctx.beginPath();
                    ctx.moveTo(safe(drawX), safe(base_y)); // Vertical anchor
                    ctx.lineTo(safe(drawX), safe(drawY));
                    ctx.stroke();
                    ctx.restore();
                }

                // 6b. SUN REFLECTION CHECK
                if (mirroredSkyY >= sunY - baseRadius && mirroredSkyY <= sunY + baseRadius) {
                    const dy = Math.abs(mirroredSkyY - sunY);
                    const sunHalfWidth = Math.sqrt(Math.max(0, baseRadius * baseRadius - dy * dy));
                    const xDistFromCenter = Math.abs(drawX - cx);

                    if (xDistFromCenter < sunHalfWidth) {
                        const slopeRaw = Math.max(0, (wave1 + wave2) / 2); 
                        const highlightStrength = SHIMMER_FLOOR + (slopeRaw * SHIMMER_PEAK_RATIO); 
                        ctx.globalAlpha = Math.min(REFLECTION_ALPHA_CAP, p * 1.2) * highlightStrength;
                        ctx.strokeStyle = reflectGrad;
                        ctx.lineWidth = 1.5 + (p * 5); 
                        if (x === 0) ctx.moveTo(safe(drawX), safe(drawY));
                        else ctx.lineTo(safe(drawX), safe(drawY));
                    } else {
                        ctx.moveTo(safe(drawX), safe(drawY));
                    }
                } else {
                    ctx.moveTo(safe(drawX), safe(drawY));
                }
            }
            ctx.stroke();
        }
        ctx.restore();

        // --- 7. WIREFRAME MOUNTAINS ENGINE (SKY LAYER) ---
        const drawTerrain = () => {
            const segments = landscapeRef.current;
            if (segments.length === 0 && status === 'SETUP') return;

            // Gather horizontal points for solid silhouette mask
            const horizontalPoints: {x: number, y: number}[] = [];
            for (let x = 0; x <= cursorX; x += 2) {
                const height = getHeightAt(x);
                horizontalPoints.push({x, y: cy - height});
            }

            // 4. Fill Silhouette FIRST (OPAQUE MASK - DR. ARIS DIRECTIVE)
            // This prevents the sun from bleeding through the mountains
            ctx.beginPath();
            ctx.moveTo(0, cy);
            horizontalPoints.forEach(p => ctx.lineTo(safe(p.x), safe(p.y)));
            ctx.lineTo(safe(cursorX), cy);
            ctx.closePath();
            ctx.fillStyle = '#0f172a'; // Solid Slate-900
            ctx.fill();

            // 1. Draw Main Ridge Wireframe (ON TOP OF MASK)
            ctx.beginPath();
            ctx.moveTo(0, cy);
            horizontalPoints.forEach((p, i) => {
                if (i === 0) ctx.moveTo(safe(p.x), safe(p.y));
                else ctx.lineTo(safe(p.x), safe(p.y));
            });

            const ridgeColor = segments[segments.length-1]?.color || '#22d3ee';
            ctx.strokeStyle = ridgeColor;
            ctx.lineWidth = 2;
            
            ctx.save();
            ctx.shadowBlur = 10;
            ctx.shadowColor = ridgeColor;
            ctx.stroke();
            ctx.restore();

            // 2. Draw Vertical Ribs
            ctx.save();
            const RIB_SPACING = 10;
            ctx.lineWidth = 0.5;
            ctx.globalAlpha = 0.4;
            ctx.strokeStyle = ridgeColor;

            for (let x = 0; x <= cursorX; x += RIB_SPACING) {
                const height = getHeightAt(x);
                let py = cy - height;
                ctx.beginPath();
                ctx.moveTo(safe(x), safe(cy));
                ctx.lineTo(safe(x), safe(py));
                ctx.stroke();
            }

            // 3. Draw Horizontal Contour Lines
            const NUM_CONTOURS = 4;
            for (let c = 1; c <= NUM_CONTOURS; c++) {
                const level = c / (NUM_CONTOURS + 1);
                ctx.beginPath();
                for (let x = 0; x <= cursorX; x += 10) {
                    const height = getHeightAt(x) * level;
                    let py = cy - height;
                    if (x === 0) ctx.moveTo(safe(x), safe(py)); else ctx.lineTo(safe(x), safe(py));
                }
                ctx.stroke();
            }
            ctx.restore();
        };

        // 8. WATER GRID (Overlay)
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, safe(cy), w, h-cy);
        ctx.clip();
        ctx.strokeStyle = 'rgba(232, 121, 249, 0.2)'; 
        ctx.lineWidth = 1;
        for(let i=0; i<GRID_LINES; i++) {
            const p = (i + gridPhase) / GRID_LINES;
            const base_y = cy + (Math.pow(p, 3) * (h-cy)); 
            ctx.beginPath();
            for (let x = 0; x <= w; x += 10) {
                const pAmp = waveAmp * Math.pow(p, 2) * 1.5; 
                const offset = (Math.sin(x * 0.02 + time * waveSpeed * 2) + Math.sin(x * 0.05 - time * waveSpeed) * 0.5) * pAmp;
                const y = base_y + offset;
                if (x === 0) ctx.moveTo(safe(x), safe(y)); else ctx.lineTo(safe(x), safe(y));
            }
            ctx.globalAlpha = Math.pow(p, 0.5); 
            ctx.stroke();
        }
        ctx.restore();

        // 9. Main Terrain (Sky Layer)
        drawTerrain();

        // 10. Cursor
        if (status === 'RECORDING') {
            const elapsedMs = Date.now() - startTime;
            const markerX = (elapsedMs / totalDurationMs) * w;
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 1;
            ctx.setLineDash([2, 4]);
            ctx.beginPath(); ctx.moveTo(safe(markerX), 0); ctx.lineTo(safe(markerX), h); ctx.stroke();
            ctx.setLineDash([]);
        }

        frameId = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(frameId);
  }, [status, alpha2, isDarkMode, landscapeRef.current.length, durationMinutes, startTime]);

  // --- RENDER UI ---
  const getHighPeak = () => {
      if (landscapeRef.current.length === 0) return 0;
      return Math.max(...landscapeRef.current.map(s => s.alpha));
  };

  const getDominantTerrain = () => {
      const counts = { HILLS: 0, PLATEAU: 0, PEAKS: 0 };
      landscapeRef.current.forEach(s => counts[s.type]++);
      if (counts.HILLS > counts.PLATEAU && counts.HILLS > counts.PEAKS) return "NEON HILLS (Flow)";
      if (counts.PLATEAU > counts.HILLS && counts.PLATEAU > counts.PEAKS) return "STATIC PLAINS (Disengaged)";
      return "GLITCH PEAKS (Rigid)";
  };

  const handleBreathChange = (key: string, val: string) => {
      const num = parseFloat(val);
      if (!isNaN(num)) setBreathConfig(prev => ({ ...prev, [key]: num }));
  };

  return (
    <ModuleWrapper
      id={id} index={index} title="Horizon of Memory" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      customControls={
        <button
            onClick={(e) => { e.stopPropagation(); toggleSonicFeedback(); }}
            className={`flex items-center justify-center w-6 h-6 rounded-full border ${mode.modalBorder} transition-all duration-300 ${isSonicFeedback ? 'bg-cyan-500 text-white border-cyan-500 shadow-[0_0_10px_#22d3ee]' : `${mode.muted} hover:bg-slate-800`}`}
            title="Sonic Feedback"
        >
            {isSonicFeedback ? <Volume2 size={12} /> : <VolumeX size={12} />}
        </button>
      }
      headerContent={
          <span className={`text-[9px] font-bold ${status === 'RECORDING' ? 'text-pink-400 animate-pulse' : 'text-slate-500'}`}>
              {status === 'RECORDING' ? 'RECORDING GRID...' : status}
          </span>
      }
    >
        <div className={`relative h-[320px] w-full rounded-xl overflow-hidden border border-slate-500/20 bg-black shadow-inner group mb-4`}>
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />
            
            {status === 'SETUP' && (
                <div className="absolute inset-0 bg-black/80 backdrop-blur-[4px] flex flex-col items-center justify-center z-10 p-6 overflow-y-auto">
                    <h3 className="text-xl font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-purple-500 uppercase tracking-[0.2em] mb-4 drop-shadow-[0_0_10px_rgba(34,211,238,0.5)]">
                        Memory Horizon
                    </h3>
                    
                    {/* --- BREATH PACER CONFIG --- */}
                    <div className="w-full max-w-sm mb-8 space-y-4">
                        <div className="flex items-center gap-2 mb-2 text-cyan-400/80">
                            <Wind size={14} />
                            <span className="text-[9px] font-bold uppercase tracking-widest">Breath Architecture</span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 rounded-xl bg-white/5 border border-white/10">
                            {[
                                { key: 'inhale', label: 'Inhale', color: 'text-cyan-400' },
                                { key: 'holdIn', label: 'Hold (Full)', color: 'text-purple-400' },
                                { key: 'exhale', label: 'Exhale', color: 'text-cyan-400' },
                                { key: 'holdOut', label: 'Hold (Empty)', color: 'text-purple-400' },
                            ].map(item => (
                                <div key={item.key}>
                                    <div className="flex justify-between mb-1">
                                        <span className="text-[8px] uppercase tracking-wider text-slate-500">{item.label}</span>
                                        <span className={`text-[8px] font-mono ${(breathConfig as any)[item.key] > 0 ? item.color : 'text-slate-600'}`}>{(breathConfig as any)[item.key].toFixed(1)}s</span>
                                    </div>
                                    <input 
                                        type="range" min="0" max="10" step="0.5" 
                                        value={(breathConfig as any)[item.key]}
                                        onChange={(e) => handleBreathChange(item.key, e.target.value)}
                                        className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                                    />
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 w-full max-w-sm">
                        {SCALE_OPTIONS.map((opt) => (
                            <button
                                key={opt.minutes}
                                onClick={() => startSession(opt.minutes)}
                                className="relative group p-3 rounded-lg border border-cyan-500/30 bg-black/40 hover:bg-cyan-500/10 hover:border-cyan-400 transition-all flex flex-col items-center gap-2 overflow-hidden"
                            >
                                <div className="absolute inset-0 bg-gradient-to-t from-cyan-500/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                                <opt.icon size={18} className="text-cyan-400 group-hover:drop-shadow-[0_0_5px_#22d3ee] transition-all" />
                                <div className="relative z-10 text-center">
                                    <span className="block text-[9px] font-bold text-white uppercase tracking-widest">{opt.minutes}m</span>
                                    <span className="block text-[7px] text-cyan-200/50">{opt.label}</span>
                                </div>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {status === 'RECORDING' && (
                <>
                    <div className="absolute top-4 left-4 z-10 flex flex-col gap-1">
                        <span className="text-[9px] font-bold uppercase tracking-widest text-cyan-500/70 drop-shadow-sm">Elapsed</span>
                        <span className="text-xl font-mono font-bold text-white tabular-nums drop-shadow-[0_0_5px_rgba(0,0,0,0.8)]">
                            {Math.floor((Date.now() - startTime)/1000/60)}:
                            {Math.floor(((Date.now() - startTime)/1000)%60).toString().padStart(2,'0')}
                        </span>
                    </div>

                    <div className="absolute top-4 right-4 z-10 flex flex-col items-end gap-1">
                        <span className="text-[9px] font-bold uppercase tracking-widest text-purple-500/70 drop-shadow-sm">Alpha-2</span>
                        <div className="flex items-baseline gap-1">
                            <span className={`text-2xl font-bold tracking-tighter drop-shadow-[0_0_10px_rgba(0,0,0,1)] ${alpha2 >= 0.85 && alpha2 <= 1.15 ? 'text-cyan-400' : 'text-pink-500'}`}>
                                {alpha2.toFixed(2)}
                            </span>
                        </div>
                    </div>

                    <div className="absolute bottom-4 right-4 z-10">
                        <button 
                            onClick={stopSession}
                            className="p-3 bg-red-500/20 hover:bg-red-500/40 border border-red-500/50 rounded-full text-red-200 backdrop-blur-sm transition-colors shadow-[0_0_15px_rgba(239,68,68,0.4)]"
                        >
                            <Square size={14} fill="currentColor" />
                        </button>
                    </div>
                </>
            )}
        </div>

        {/* --- ANALYST CONSOLE BLOCK --- */}
        {(status === 'RECORDING' || status === 'FINISHED') && (
            <div className={`p-4 rounded-xl border ${mode.modalBorder} bg-slate-950 shadow-inner flex flex-col gap-3 animate-in fade-in duration-500`}>
                <div className="flex items-center justify-between border-b border-white/5 pb-2">
                    <div className="flex items-center gap-2">
                        <Terminal size={14} className="text-cyan-400" />
                        <span className={`text-[10px] font-black uppercase tracking-[0.2em] ${mode.subtext}`}>Dr. Aris Analyst Console</span>
                    </div>
                    {status === 'RECORDING' && (
                        <div className="flex items-center gap-2">
                            <div className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                            <span className="text-[8px] font-mono text-red-500 uppercase tracking-widest">Live Uplink</span>
                        </div>
                    )}
                </div>

                <div 
                    ref={logContainerRef}
                    className={`h-32 overflow-y-auto font-mono text-[9px] space-y-1.5 pr-2 scrollbar-thin scrollbar-thumb-slate-800`}
                >
                    {status === 'FINISHED' ? (
                        <div className="space-y-4 text-cyan-200/90 leading-relaxed whitespace-pre-wrap">
                            <div className="flex items-center gap-2 text-purple-400 border-b border-purple-500/20 pb-2 mb-2">
                                <Cpu size={14} />
                                <span className="font-bold uppercase tracking-widest text-[10px]">Session Synthesis</span>
                            </div>
                            {finalSummary}
                        </div>
                    ) : (
                        analystLog.length > 0 ? analystLog.map((entry, i) => (
                            <div key={i} className={`flex gap-3 animate-in slide-in-from-left-2 duration-300`}>
                                <span className="text-slate-600 shrink-0">[{entry.time}]</span>
                                <span className={`
                                    ${entry.type === 'FLOW' ? 'text-cyan-400' : 
                                      entry.type === 'ENTROPY' ? 'text-pink-400' : 
                                      entry.type === 'RIGID' ? 'text-yellow-400' : 'text-slate-400'}
                                `}>
                                    {entry.message}
                                </span>
                            </div>
                        )) : (
                            <div className="h-full flex items-center justify-center text-slate-700 animate-pulse">
                                Initializing analyst sub-routine...
                            </div>
                        )
                    )}
                </div>
            </div>
        )}

        {status === 'FINISHED' && (
            <div className="flex flex-col gap-4 mt-4 animate-in fade-in slide-in-from-bottom-4">
                <div className="grid grid-cols-2 gap-4">
                    <div className={`p-4 rounded-xl border ${mode.modalBorder} bg-slate-900/50 flex flex-col gap-2`}>
                        <span className={`text-[8px] font-bold uppercase tracking-widest text-slate-500`}>Landscape</span>
                        <span className={`text-xs font-bold text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-purple-400`}>
                            {getDominantTerrain()}
                        </span>
                    </div>
                    <div className={`p-4 rounded-xl border ${mode.modalBorder} bg-slate-900/50 flex flex-col gap-2`}>
                        <span className={`text-[8px] font-bold uppercase tracking-widest text-slate-500`}>Max Coherence</span>
                        <div className="flex items-center gap-2">
                            <Flag size={12} className="text-cyan-400" />
                            <span className={`text-xs font-bold text-white`}>α {getHighPeak().toFixed(2)}</span>
                        </div>
                    </div>
                </div>

                <div className="flex gap-3">
                    <button 
                        onClick={resetSession}
                        className={`flex-1 py-3 rounded-xl border ${mode.modalBorder} bg-slate-900 text-[10px] font-bold uppercase tracking-widest text-slate-400 hover:text-white transition-colors`}
                    >
                        Discard
                    </button>
                    <button 
                        className="flex-1 py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-purple-600 hover:from-cyan-500 hover:to-purple-500 text-white text-[10px] font-bold uppercase tracking-widest shadow-[0_0_20px_rgba(168,85,247,0.3)] flex items-center justify-center gap-2"
                    >
                        <Save size={14} /> Save to Grid
                    </button>
                </div>
            </div>
        )}
    </ModuleWrapper>
  );
};
