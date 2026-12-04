import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { loadContextTags } from '../services/chronobiologyStore';
import type { DdfaMetrics } from '../types';

interface ReadinessOrbProps {
  alphaValue: number;
  ddfa?: DdfaMetrics;
  size?: number;
  showLabel?: boolean;
}

export const ReadinessOrb: React.FC<ReadinessOrbProps> = ({ alphaValue, ddfa, size = 180, showLabel = true }) => {
  const postExerciseActive = useMemo(() => {
    const ex = loadContextTags().lastExercise;
    return ex !== null && (Date.now() - ex.timestampMs) / 3600000 <= 48;
  }, [alphaValue]);

  const state = useMemo(() => {
    // Clamp alpha for safety
    const val = Math.max(0.2, Math.min(1.6, alphaValue));
    
    // Visual Mapping based on Application Logic & Prompt Styling
    // 1. Fractal Flow (0.75 - 1.1) -> Cyan/Teal (Ready/Coherent)
    // 2. Peak / Stiffness (> 1.1) -> Amber (Threshold/Warning)
    // 3. Noise (< 0.75) -> Red (Fatigue/Entropy)

    let color = '#2dd4bf'; // Teal-400 (Fractal Flow)
    let glowColor = 'rgba(45, 212, 191, 0.5)';
    let coreColor = '#ccfbf1';
    let label = 'FRACTAL FLOW';
    
    // Animation Params
    let pulseDuration = 6;
    let jitter = 0;
    let blur = 0;
    let deform = 0;

    if (val >= 0.75 && val <= 1.1) {
       // --- COHERENT STATE (Target) ---
       color = '#2dd4bf'; // Teal
       glowColor = 'rgba(45, 212, 191, 0.6)';
       coreColor = '#ccfbf1';
       label = 'COHERENT';
       pulseDuration = 6; // Deep, slow breath
       jitter = 0;
       blur = 0; // Crystal clear
       deform = 0;
    } else if (val > 1.1) {
       // --- RIGID STATE (Amber) ---
       color = '#fbbf24'; // Amber
       glowColor = 'rgba(251, 191, 36, 0.5)';
       coreColor = '#fef3c7';
       label = 'STIFFNESS';
       pulseDuration = 4; // Slower, heavier pulse
       jitter = 0.5; // Very subtle vibration
       blur = 2; // Slightly soft edges
       deform = 2; // Minor shape tension
    } else {
       // --- NOISE STATE (Red) ---
       color = '#f472b6'; // Pink/Red
       glowColor = 'rgba(244, 114, 182, 0.5)';
       coreColor = '#fce7f3';
       label = 'ENTROPY';
       pulseDuration = 5; // Slow, drifting breath (calm)
       jitter = 0.5; // Minimal movement ("laid back")
       blur = 6; // Deeply out of focus ("come into focus when in zone")
       deform = 3; // Amorphous shape
    }

    return { color, glowColor, coreColor, label, pulseDuration, jitter, blur, deform };
  }, [alphaValue]);

  return (
    <div className="flex flex-col items-center justify-center gap-4">
        <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
            
            {/* Outer Glow Ring (Breathing) */}
            <motion.div
                className="absolute inset-0 rounded-full border-2 opacity-30"
                style={{ borderColor: state.color }}
                animate={{ 
                    scale: [0.9, 1.3], 
                    opacity: [0.4, 0] 
                }}
                transition={{ 
                    duration: state.pulseDuration, 
                    repeat: Infinity, 
                    ease: "easeOut" 
                }}
            />

            {/* Core Orb */}
            <motion.div
                className="rounded-full relative z-10 flex items-center justify-center transition-all duration-1000"
                style={{
                    width: size * 0.65,
                    height: size * 0.65,
                    backgroundColor: state.color,
                    boxShadow: `0 0 50px ${state.glowColor}, inset 0 0 20px ${state.coreColor}`,
                    filter: `blur(${state.blur}px)` // Smooth transition via CSS transition class above? No, motion handles props, but filter might need explicit handling or just CSS transition. Added transition-all to className.
                }}
                animate={{
                    // Breathing Scale
                    scale: [1, 1.05, 1],
                    // Jitter (Chaos)
                    x: state.jitter > 0 ? [0, -state.jitter, state.jitter, -state.jitter*0.5, state.jitter*0.5, 0] : 0,
                    y: state.jitter > 0 ? [0, state.jitter, -state.jitter, state.jitter*0.5, -state.jitter*0.5, 0] : 0,
                    // Deform (Wobble) via border-radius
                    borderRadius: state.deform > 0 ? [
                        "50% 50% 50% 50%", 
                        "55% 45% 50% 50%", 
                        "50% 50% 55% 45%", 
                        "50% 50% 50% 50%"
                    ] : "50%"
                }}
                transition={{
                    scale: {
                        duration: state.pulseDuration,
                        repeat: Infinity,
                        ease: "easeInOut"
                    },
                    x: {
                        duration: 0.5, // Much slower jitter
                        repeat: state.jitter > 0 ? Infinity : 0,
                        repeatType: "mirror"
                    },
                    y: {
                        duration: 0.6, // Much slower jitter
                        repeat: state.jitter > 0 ? Infinity : 0,
                        repeatType: "mirror"
                    },
                    borderRadius: {
                        duration: 4,
                        repeat: Infinity,
                        ease: "easeInOut"
                    }
                }}
            >
                {/* Optional Inner Shine */}
                <div className="absolute top-1/4 left-1/4 w-1/4 h-1/4 bg-white/40 blur-md rounded-full" />
            </motion.div>
        </div>

        {showLabel && (
            <div className="text-center space-y-1">
                <div className="text-4xl font-bold font-mono tabular-nums tracking-tighter transition-colors duration-500" style={{ color: state.color }}>
                    {alphaValue.toFixed(2)}
                </div>
                <div className="text-[10px] font-bold uppercase tracking-[0.3em] opacity-70 transition-colors duration-500" style={{ color: state.color }}>
                    {state.label}
                </div>
                {ddfa?.ready && (
                    <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-mono">
                        <span className="px-2 py-0.5 rounded border border-cyan-500/35 bg-cyan-500/10 text-cyan-300">
                            DDFA {ddfa.alphaT.toFixed(2)} · {ddfa.hrvtZone.replace(/_/g, ' ')}
                        </span>
                        <span className="text-slate-400">
                            {ddfa.alphaSlopePerMin >= 0 ? '+' : ''}{ddfa.alphaSlopePerMin.toFixed(2)}/m
                        </span>
                        {ddfa.pemOverexertionRisk && (
                            <span className="px-1.5 py-0.5 rounded border border-rose-500/40 bg-rose-500/10 text-rose-400">
                                VT1 PACE ALERT
                            </span>
                        )}
                    </div>
                )}
                {postExerciseActive && (
                    <div className="mt-1.5 px-2.5 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-[10px] font-mono text-amber-400 max-w-[220px] mx-auto leading-tight">
                        24-48h POST-EXERCISE LF LAG: Elevated sympathetic spectrum reflects recovery, not dysfunction
                    </div>
                )}
            </div>
        )}
    </div>
  );
};
