import React, { useContext, useEffect, useState } from 'react';
import {
  Volume2,
  VolumeX,
  Headphones,
  Eye,
  EyeOff,
  MessageSquare,
  SlidersHorizontal,
  ChevronDown
} from 'lucide-react';
import { sensoryCueEngine, SensoryCueConfig } from '../../services/sensoryCueEngine';
import { ModuleFocusContext } from '../ModuleWrapper';
import { VoiceCustomizerPanel } from './VoiceCustomizerPanel';

interface SensoryCueControlsProps {
  isDarkMode?: boolean;
  /** Optional custom binaural toggle handler if the host module owns the beat frequency */
  onToggleBinaural?: () => void;
  binauralActive?: boolean;
  binauralLabel?: string;
  compact?: boolean;
}

/**
 * Unified Eyes-Closed Audio & Voice Guidance Bar.
 * Exposes direct 1-tap Voice On/Off, Audio Cues On/Off, and any lab-specific Binaural toggle
 * right on the primary row, with optional Halo & Volume mixer disclosure.
 */
export const SensoryCueControls: React.FC<SensoryCueControlsProps> = ({
  isDarkMode = true,
  onToggleBinaural,
  binauralActive,
  binauralLabel = 'Binaural'
}) => {
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const inFocusTheater = focusedModuleId !== null;

  const [cfg, setCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [showMixer, setShowMixer] = useState<boolean>(inFocusTheater);
  const [showVoiceStudio, setShowVoiceStudio] = useState<boolean>(false);

  useEffect(() => sensoryCueEngine.subscribe(setCfg), []);

  useEffect(() => {
    if (inFocusTheater) setShowMixer(true);
  }, [inFocusTheater]);

  const effectiveBinaural = binauralActive ?? cfg.binauralEnabled;

  const btnBase = `inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 border`;
  const amberActive = isDarkMode
    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
    : 'bg-amber-50 text-amber-800 border-amber-300';
  const cyanActive = isDarkMode
    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
    : 'bg-cyan-50 text-cyan-800 border-cyan-300';
  const inactiveCls = isDarkMode
    ? 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
    : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900 hover:border-slate-300';

  return (
    <div
      className={`rounded-lg border transition-colors ${
        isDarkMode ? 'bg-slate-900/45 border-slate-800/80' : 'bg-slate-50 border-slate-200'
      }`}
    >
      {/* Primary Row: Direct 1-Tap Voice, Audio Cues & Lab Binaural */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = !cfg.voiceEnabled;
              sensoryCueEngine.updateConfig({ voiceEnabled: next });
              if (next) sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
            }}
            aria-pressed={cfg.voiceEnabled}
            className={`${btnBase} ${cfg.voiceEnabled ? amberActive : inactiveCls}`}
            title="Turn spoken voice prompts on or off"
          >
            <MessageSquare size={12} />
            <span>Voice {cfg.voiceEnabled ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !cfg.chimesEnabled;
              sensoryCueEngine.updateConfig({ chimesEnabled: next });
              if (next) sensoryCueEngine.playChime('crystal', { gainScale: 0.7 });
            }}
            aria-pressed={cfg.chimesEnabled}
            className={`${btnBase} ${cfg.chimesEnabled ? cyanActive : inactiveCls}`}
            title="Turn harmonic audio cues and chimes on or off"
          >
            {cfg.chimesEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
            <span>Audio Cues {cfg.chimesEnabled ? 'On' : 'Off'}</span>
          </button>

          {onToggleBinaural && (
            <button
              type="button"
              onClick={onToggleBinaural}
              aria-pressed={effectiveBinaural}
              className={`${btnBase} ${effectiveBinaural ? amberActive : inactiveCls}`}
              title="Toggle stereo binaural beat feedback (headphones recommended)"
            >
              <Headphones size={12} />
              <span>{binauralLabel}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowVoiceStudio(v => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
              showVoiceStudio
                ? amberActive
                : isDarkMode
                  ? 'border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                  : 'border-slate-200 text-slate-600 hover:text-slate-900 hover:border-slate-300'
            }`}
            aria-expanded={showVoiceStudio}
            title="Customize voice speaker, speed, pitch, and volume"
          >
            <span>Voice Style</span>
            <ChevronDown
              size={11}
              className={`transition-transform ${showVoiceStudio ? 'rotate-180' : ''}`}
            />
          </button>

          <button
            type="button"
            onClick={() => setShowMixer(v => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showMixer
                ? isDarkMode
                  ? 'text-amber-300 bg-amber-500/10'
                  : 'text-amber-700 bg-amber-50'
                : isDarkMode
                  ? 'text-slate-400 hover:text-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
            aria-expanded={showMixer}
          >
            <SlidersHorizontal size={11} />
            <span>{showMixer ? 'Hide Mixer' : 'Mixer'}</span>
          </button>
        </div>
      </div>

      {/* Expandable Voice Customizer Drawer */}
      {showVoiceStudio && (
        <div
          className={`px-3 py-3 border-t ${
            isDarkMode ? 'border-slate-800/70 bg-slate-950/35' : 'border-slate-200 bg-white/70'
          }`}
        >
          <VoiceCustomizerPanel isDarkMode={isDarkMode} compact />
        </div>
      )}

      {/* Expandable Mixer Row: Peripheral Halo & Master Volume */}
      {showMixer && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t ${
            isDarkMode ? 'border-slate-800/70' : 'border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={() =>
              sensoryCueEngine.updateConfig({ visualPulseEnabled: !cfg.visualPulseEnabled })
            }
            className={`${btnBase} ${cfg.visualPulseEnabled ? amberActive : inactiveCls}`}
            title="Toggle low-glare perimeter visual luminance pulse for closed eyelids"
          >
            {cfg.visualPulseEnabled ? <Eye size={12} /> : <EyeOff size={12} />}
            <span>Visual Halo {cfg.visualPulseEnabled ? 'On' : 'Off'}</span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] font-mono text-slate-400">
              Vol {Math.round(cfg.masterVolume * 100)}%
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={cfg.masterVolume}
              onChange={e => sensoryCueEngine.updateConfig({ masterVolume: parseFloat(e.target.value) })}
              aria-label="Sensory cue master volume"
              className="w-24 accent-amber-400 cursor-pointer"
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface EyesClosedPulseFrameProps {
  /** Normalized intensity 0..1 driving subtle peripheral glow legible through closed eyelids */
  intensity: number;
  accentHex?: string;
  active?: boolean;
  isDarkMode?: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * Wraps a protocol viewport with a gentle, non-jarring peripheral luminance pulse
 * so users working with eyes closed in a dim room can sense phase/lock shifts.
 */
export const EyesClosedPulseFrame: React.FC<EyesClosedPulseFrameProps> = ({
  intensity,
  accentHex = '#f59e0b',
  active = false,
  isDarkMode = true,
  className = '',
  children
}) => {
  const [visualEnabled, setVisualEnabled] = useState(
    () => sensoryCueEngine.getConfig().visualPulseEnabled
  );

  useEffect(() => {
    return sensoryCueEngine.subscribe(c => setVisualEnabled(c.visualPulseEnabled));
  }, []);

  const clamped = Math.max(0, Math.min(1, intensity));
  const glowOpacity = active && visualEnabled ? 0.14 + clamped * 0.34 : 0;

  return (
    <div
      className={`relative rounded-xl border transition-shadow duration-300 overflow-hidden ${
        isDarkMode ? 'border-slate-800/80' : 'border-slate-200'
      } ${className}`}
      style={{
        boxShadow:
          glowOpacity > 0
            ? `inset 0 0 ${Math.round(18 + clamped * 28)}px ${accentHex}${Math.round(glowOpacity * 255)
                .toString(16)
                .padStart(2, '0')}, 0 0 ${Math.round(12 + clamped * 20)}px ${accentHex}${Math.round(
                glowOpacity * 0.65 * 255
              )
                .toString(16)
                .padStart(2, '0')}`
            : undefined
      }}
    >
      {children}
    </div>
  );
};
