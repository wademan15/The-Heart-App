import React, { useState, useRef, useEffect } from 'react';
import {
  Play,
  Square,
  Volume2,
  VolumeX,
  Maximize2,
  Waves,
  X,
  AudioWaveform,
  Timer
} from 'lucide-react';
import { BreathAudioConfig, BreathPhase, NoiseColor } from '../../types';
import { NOISE_PROFILES, NOISE_PROFILE_MAP } from '../../services/breathAudioEngine';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';

interface BreathPacerDockPillProps {
  pacerState: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  breathConfig: {
    inhale: number;
    holdIn: number;
    exhale: number;
    holdOut: number;
  };
  audioConfig: BreathAudioConfig;
  setAudioConfig: React.Dispatch<React.SetStateAction<BreathAudioConfig>>;
  isPacerRunning: boolean;
  togglePacer: () => void;
  audioEnabled: boolean;
  toggleAudio: () => void;
  onRestore: () => void;
  isDarkMode: boolean;
}

const PHASE_ACCENT: Record<BreathPhase, { hex: string; text: string }> = {
  Inhale: { hex: '#06b6d4', text: 'text-cyan-400' },
  'Hold (Full)': { hex: '#f59e0b', text: 'text-amber-400' },
  Exhale: { hex: '#10b981', text: 'text-emerald-400' },
  'Hold (Empty)': { hex: '#a855f7', text: 'text-purple-400' }
};

function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

/**
 * Floating docked bottom breath pill:
 * Mirrors Standard Pacer, Timeline Composer, Golden Φ Caduceus, AND Retention Hold
 * with live cosine-eased mini orb, session countdown, noise color picker, and 1-click tone mute.
 */
export const BreathPacerDockPill: React.FC<BreathPacerDockPillProps> = ({
  pacerState,
  breathConfig,
  audioConfig,
  setAudioConfig,
  isPacerRunning,
  togglePacer,
  audioEnabled,
  toggleAudio,
  onRestore,
  isDarkMode
}) => {
  const [noiseMenuOpen, setNoiseMenuOpen] = useState(false);
  const lastToneVolRef = useRef<number>(0.28);
  const containerRef = useRef<HTMLDivElement>(null);
  const bridgeSnap = useDockedBreathSnapshot();

  useEffect(() => {
    if (!noiseMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setNoiseMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNoiseMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [noiseMenuOpen]);

  // Compute Standard Pacer fallback values
  const cycleSec =
    breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut;
  const bpm = cycleSec > 0 ? 60 / cycleSec : 6.0;
  const stdProgress = Math.max(0, Math.min(1, pacerState.progress));

  let stdOrbScale = 0.42;
  if (isPacerRunning) {
    if (pacerState.phase === 'Inhale') {
      stdOrbScale = 0.30 + (0.5 - 0.5 * Math.cos(Math.PI * stdProgress)) * 0.70;
    } else if (pacerState.phase === 'Hold (Full)') {
      stdOrbScale = 1.0;
    } else if (pacerState.phase === 'Exhale') {
      stdOrbScale = 0.30 + (0.5 + 0.5 * Math.cos(Math.PI * stdProgress)) * 0.70;
    } else {
      stdOrbScale = 0.30;
    }
  }
  const stdAccent = PHASE_ACCENT[pacerState.phase] || PHASE_ACCENT.Inhale;

  // Prefer live bridge snapshot when Composer, Caduceus, or Retention is active (or idle in that mode)
  const useBridge = Boolean(bridgeSnap && bridgeSnap.mode !== 'STANDARD');

  const isRunning = useBridge ? bridgeSnap!.isRunning : isPacerRunning;
  const accentHex = useBridge ? bridgeSnap!.accentHex : stdAccent.hex;
  const orbScale = useBridge ? bridgeSnap!.orbScale : stdOrbScale;
  const progress = useBridge ? bridgeSnap!.progress : stdProgress;
  const phaseLabel = useBridge
    ? bridgeSnap!.phaseLabel
    : isPacerRunning
      ? pacerState.phase
      : 'Breath Pacer';
  const timeText = useBridge
    ? bridgeSnap!.timeText
    : isPacerRunning
      ? `${Math.max(0, pacerState.timeLeft).toFixed(1)}s`
      : `${cycleSec.toFixed(1)}s`;
  const metaText = useBridge ? bridgeSnap!.metaText : `${bpm.toFixed(1)}/m`;
  const sessionRemainingSec = bridgeSnap?.sessionRemainingSec ?? null;
  const handleToggleRun =
    useBridge && bridgeSnap?.onToggleRun ? bridgeSnap.onToggleRun : togglePacer;
  const secondaryAction = useBridge ? bridgeSnap?.secondaryAction : null;

  const activeNoise = NOISE_PROFILE_MAP[audioConfig.noiseType || 'brown'] || NOISE_PROFILE_MAP.brown;
  const isToneOn = (audioConfig.toneVolume ?? 0) > 0.01;

  const toggleTone = () => {
    if (isToneOn) {
      lastToneVolRef.current = Math.max(0.15, audioConfig.toneVolume ?? 0.28);
      setAudioConfig(prev => ({ ...prev, toneVolume: 0 }));
    } else {
      setAudioConfig(prev => ({ ...prev, toneVolume: lastToneVolRef.current || 0.28 }));
    }
  };

  const selectNoise = (color: NoiseColor) => {
    setAudioConfig(prev => ({ ...prev, noiseType: color }));
    if (color !== 'off' && !audioEnabled) {
      toggleAudio();
    }
    setNoiseMenuOpen(false);
  };

  return (
    <div ref={containerRef} className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[45] max-w-[calc(100vw-1rem)]">
      {/* Compact noise color popover above the pill */}
      {noiseMenuOpen && (
        <div
          className={`mb-2 max-h-[30vh] overflow-y-auto px-2 py-1.5 sm:p-2 rounded-2xl border shadow-2xl flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 ${
            isDarkMode
              ? 'bg-[#0b1120] border-slate-700/90 text-slate-200'
              : 'bg-white border-slate-200 text-slate-800'
          }`}
        >
          {NOISE_PROFILES.map(n => {
            const active = (audioConfig.noiseType || 'brown') === n.id;
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => selectNoise(n.id)}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[11px] font-medium border transition-colors ${
                  active
                    ? isDarkMode
                      ? 'bg-slate-800 border-cyan-400/60 text-white'
                      : 'bg-slate-900 border-slate-900 text-white'
                    : isDarkMode
                      ? 'border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      : 'border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: n.colorHex }}
                />
                <span>{n.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setNoiseMenuOpen(false)}
            className={isDarkMode ? 'p-1 text-slate-400 hover:text-slate-200' : 'p-1 text-slate-500 hover:text-slate-900'}
            aria-label="Close noise menu"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* Floating Bottom Breath Pill */}
      <div
        className={`flex flex-wrap items-center justify-center gap-x-1.5 sm:gap-x-3 gap-y-1 sm:gap-y-1.5 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-2xl sm:rounded-full border shadow-2xl transition-colors ${
          isDarkMode
            ? 'bg-[#090e1a] border-slate-700/90 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
        style={
          isRunning
            ? { borderColor: `${accentHex}66`, boxShadow: `0 10px 30px -8px ${accentHex}33` }
            : undefined
        }
      >
        {/* Smooth Cosine-Eased Mini Breath Orb */}
        <div className="relative w-8 h-8 flex items-center justify-center shrink-0">
          <div
            className="absolute inset-0 rounded-full border opacity-30"
            style={{ borderColor: accentHex }}
          />
          <div
            className="w-full h-full rounded-full transition-transform duration-75 ease-out"
            style={{
              backgroundColor: accentHex,
              opacity: isRunning ? 0.65 : 0.28,
              transform: `scale(${orbScale.toFixed(3)})`
            }}
          />
        </div>

        {/* Phase + Countdown + Mode / Rate */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex flex-col leading-tight">
            <div className="flex items-center gap-1.5 text-[11px] font-mono whitespace-nowrap">
              <span className="font-semibold" style={{ color: accentHex }}>
                {phaseLabel}
              </span>
              <span className="text-slate-500">·</span>
              <span className={isDarkMode ? 'text-slate-400 tabular-nums' : 'text-slate-600 tabular-nums'}>{metaText}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-mono font-semibold tabular-nums whitespace-nowrap">
                {timeText}
              </span>
              {isRunning && (
                <div className={`hidden sm:block w-14 h-1 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className="h-full rounded-full transition-all duration-75"
                    style={{
                      width: `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`,
                      backgroundColor: accentHex
                    }}
                  />
                </div>
              )}
              {sessionRemainingSec !== null && isRunning && (
                <span className={`hidden md:inline-flex items-center gap-1 text-[10px] font-mono tabular-nums ${isDarkMode ? 'text-amber-300' : 'text-amber-700'}`}>
                  <Timer size={10} />
                  {formatCountdown(sessionRemainingSec)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Secondary Contextual Action (e.g. "Recover" during Retention Hold) */}
        {secondaryAction && (
          <button
            type="button"
            onClick={secondaryAction.onClick}
            className="px-2.5 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            {secondaryAction.label}
          </button>
        )}

        {/* Divider */}
        <div className={`h-5 w-px ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} />

        {/* Quick Ocean Noise Color Button */}
        <button
          type="button"
          onClick={() => setNoiseMenuOpen(v => !v)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
            noiseMenuOpen
              ? isDarkMode
                ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-300'
                : 'border-cyan-500 bg-cyan-50 text-cyan-800'
              : isDarkMode
                ? 'border-slate-800 bg-slate-900/80 text-slate-300 hover:border-slate-700'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
          }`}
          title="Select ocean-wave noise color"
        >
          <Waves size={12} style={{ color: activeNoise.colorHex }} />
          <span className="hidden sm:inline">{activeNoise.shortLabel}</span>
        </button>

        {/* 1-Click Gliding Tone Mute/Unmute */}
        <button
          type="button"
          onClick={toggleTone}
          className={`w-8 h-8 flex items-center justify-center rounded-full border transition-colors shrink-0 ${
            isToneOn
              ? isDarkMode
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-emerald-50 border-emerald-400 text-emerald-800'
              : isDarkMode
                ? 'border-slate-800 bg-slate-900 text-slate-500 hover:text-slate-200'
                : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-900'
          }`}
          title={isToneOn ? 'Mute gliding tone' : 'Enable gliding tone (off)'}
        >
          <AudioWaveform size={12} />
        </button>

        {/* Audio Mute / Unmute */}
        <button
          type="button"
          onClick={toggleAudio}
          className={`w-8 h-8 flex items-center justify-center rounded-full border transition-colors shrink-0 ${
            audioEnabled
              ? isDarkMode
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                : 'bg-cyan-50 border-cyan-400 text-cyan-800'
              : isDarkMode
                ? 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-900'
          }`}
          title={audioEnabled ? 'Mute all breath sound' : 'Enable breath sound'}
        >
          {audioEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
        </button>

        {/* Play / Stop */}
        <button
          type="button"
          onClick={handleToggleRun}
          className={`w-8 h-8 flex items-center justify-center rounded-full border transition-colors shrink-0 ${
            isRunning
              ? 'bg-rose-500 border-rose-400 text-white hover:bg-rose-400'
              : 'bg-cyan-500 border-cyan-400 text-slate-950 hover:bg-cyan-400'
          }`}
          title={isRunning ? 'Stop session' : 'Start session'}
        >
          {isRunning ? <Square size={11} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
        </button>

        {/* Undock / Restore Full Panel */}
        <button
          type="button"
          onClick={onRestore}
          className={`w-8 h-8 flex items-center justify-center rounded-full border transition-colors shrink-0 ${
            isDarkMode
              ? 'border-slate-800 bg-slate-900 text-slate-400 hover:text-white'
              : 'border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900'
          }`}
          title="Restore full Breath Pacer panel"
        >
          <Maximize2 size={12} />
        </button>
      </div>
    </div>
  );
};
