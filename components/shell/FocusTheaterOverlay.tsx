import React, { useEffect, useRef, useState } from 'react';
import { Moon, Sun, X, MessageSquare, VolumeX, ChevronDown, Headphones } from 'lucide-react';
import { sensoryCueEngine, SensoryCueConfig } from '../../services/sensoryCueEngine';
import { alienAudioEngine } from '../../services/alienAudioEngine';
import { VoiceCustomizerPanel } from '../shared/VoiceCustomizerPanel';
import { SoundStudioPopover, useSoundStudioState } from '../shared/SoundStudioPopover';

interface FocusTheaterOverlayProps {
  moduleId: string | null;
  bpm: number;
  coherenceScore: number;
  rmssd: number;
  themeMode: 'day' | 'night';
  onToggleDayNight: () => void;
  onClose: () => void;
  isDarkMode: boolean;
  children: React.ReactNode;
}

/**
 * Single-Lab Focus Theater.
 * Includes direct 1-tap Voice On/Off, Audio Cues On/Off, and Day/Night toggles
 * so focused sessions stay effortless without leaving Focus Theater.
 */
export const FocusTheaterOverlay: React.FC<FocusTheaterOverlayProps> = ({
  moduleId,
  bpm,
  coherenceScore,
  rmssd,
  themeMode,
  onToggleDayNight,
  onClose,
  isDarkMode,
  children
}) => {
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const soundState = useSoundStudioState();
  const [voicePopoverOpen, setVoicePopoverOpen] = useState(false);
  const [soundPopoverOpen, setSoundPopoverOpen] = useState(false);
  const voicePopoverRef = useRef<HTMLDivElement>(null);
  const soundPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);

  useEffect(() => {
    if (!voicePopoverOpen && !soundPopoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (voicePopoverOpen && voicePopoverRef.current && !voicePopoverRef.current.contains(e.target as Node)) {
        setVoicePopoverOpen(false);
      }
      if (soundPopoverOpen && soundPopoverRef.current && !soundPopoverRef.current.contains(e.target as Node)) {
        setSoundPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [voicePopoverOpen, soundPopoverOpen]);

  useEffect(() => {
    if (!moduleId) {
      setVoicePopoverOpen(false);
      setSoundPopoverOpen(false);
    }
  }, [moduleId]);

  useEffect(() => {
    if (!moduleId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moduleId, onClose]);

  if (!moduleId) return null;

  const idleBtn = isDarkMode
    ? 'border-slate-800 bg-slate-900/80 text-slate-300 hover:text-white hover:border-slate-700'
    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300';

  return (
    <div
      className={`fixed inset-0 z-[90] overflow-y-auto transition-colors duration-300 ${
        isDarkMode ? 'bg-[#05070c]/96' : 'bg-slate-50/98'
      }`}
    >
      <div className="max-w-5xl mx-auto px-3 sm:px-4 lg:px-8 py-4 sm:py-5 flex flex-col gap-3 sm:gap-4 min-h-screen">
        {/* Minimal Theater Bar with Direct Voice, Audio Cue & Day/Night Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums min-w-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
            <span className={isDarkMode ? 'text-slate-200 font-semibold' : 'text-slate-900 font-semibold'}>Focus Theater</span>
            <span aria-hidden="true">·</span>
            <span>{bpm > 0 ? Math.round(bpm) : '--'} BPM</span>
            <span aria-hidden="true">·</span>
            <span className={coherenceScore >= 70 ? (isDarkMode ? 'text-emerald-400' : 'text-emerald-700 font-semibold') : ''}>
              {Math.round(coherenceScore)}% Coh
            </span>
            <span className="hidden sm:inline" aria-hidden="true">·</span>
            <span className="hidden sm:inline">{Math.round(rmssd)} ms RMSSD</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <div className="relative inline-flex items-center" ref={voicePopoverRef}>
              <button
                type="button"
                onClick={() => {
                  const next = !cueCfg.voiceEnabled;
                  sensoryCueEngine.updateConfig({ voiceEnabled: next });
                  if (next) sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                }}
                aria-pressed={cueCfg.voiceEnabled}
                className={`h-9 sm:h-8 px-2.5 inline-flex items-center gap-1.5 rounded-l-lg border border-r-0 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  cueCfg.voiceEnabled
                    ? isDarkMode
                      ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                      : 'border-amber-400 bg-amber-50 text-amber-800'
                    : idleBtn
                }`}
              >
                <MessageSquare size={12} />
                <span>Voice {cueCfg.voiceEnabled ? 'On' : 'Off'}</span>
              </button>
              <button
                type="button"
                onClick={() => setVoicePopoverOpen(o => !o)}
                aria-expanded={voicePopoverOpen}
                aria-label="Customize voice settings"
                title="Customize Voice (Speaker, Speed, Pitch, Level)"
                className={`h-9 sm:h-8 px-1.5 inline-flex items-center justify-center rounded-r-lg border text-xs transition-colors shrink-0 ${
                  voicePopoverOpen || cueCfg.voiceEnabled
                    ? isDarkMode
                      ? 'border-amber-500/45 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                      : 'border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100'
                    : idleBtn
                }`}
              >
                <ChevronDown
                  size={12}
                  className={`transition-transform ${voicePopoverOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {voicePopoverOpen && (
                <div
                  className={`absolute right-0 top-full mt-2 w-80 max-w-[92vw] rounded-xl border p-3.5 shadow-2xl z-[100] ${
                    isDarkMode
                      ? 'bg-[#0b0f17] border-slate-800 text-slate-200'
                      : 'bg-white border-slate-200 text-slate-800'
                  }`}
                >
                  <VoiceCustomizerPanel isDarkMode={isDarkMode} showEnableToggle />
                </div>
              )}
            </div>

            <div className="relative inline-flex items-center" ref={soundPopoverRef}>
              <button
                type="button"
                onClick={() => alienAudioEngine.toggle('horizon')}
                aria-pressed={soundState.active}
                className={`h-9 sm:h-8 px-2.5 inline-flex items-center gap-1.5 rounded-l-lg border border-r-0 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  soundState.active
                    ? isDarkMode
                      ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                    : idleBtn
                }`}
                title={soundState.active ? 'Pause Sound Studio' : 'Start Sound Studio Biofeedback'}
              >
                {soundState.active ? <Headphones size={12} /> : <VolumeX size={12} />}
                <span>Sound {soundState.active ? 'On' : 'Off'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setVoicePopoverOpen(false);
                  setSoundPopoverOpen(o => !o);
                }}
                aria-expanded={soundPopoverOpen}
                aria-label="Open Sound Studio Mixer"
                className={`h-9 sm:h-8 px-1.5 inline-flex items-center justify-center rounded-r-lg border text-xs transition-colors shrink-0 ${
                  soundPopoverOpen || soundState.active
                    ? isDarkMode
                      ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                    : idleBtn
                }`}
              >
                <ChevronDown
                  size={12}
                  className={`transition-transform ${soundPopoverOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {soundPopoverOpen && (
                <div className="absolute right-0 top-full mt-2 max-w-[95vw] max-h-[min(78vh,calc(100dvh-6rem))] overflow-y-auto z-[100]">
                  <SoundStudioPopover
                    isDarkMode={isDarkMode}
                    onClose={() => setSoundPopoverOpen(false)}
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleDayNight}
              className={`h-9 sm:h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                themeMode === 'day'
                  ? 'border-amber-400 bg-amber-50 text-amber-800'
                  : idleBtn
              }`}
              title={themeMode === 'day' ? 'Switch to Night Mode' : 'Switch to Day Mode'}
            >
              {themeMode === 'day' ? <Sun size={13} /> : <Moon size={13} />}
              <span>{themeMode === 'day' ? 'Day' : 'Night'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className={`h-9 sm:h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${idleBtn}`}
            >
              <X size={13} />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* Focused Instrument Stage */}
        <div className="flex-1 min-w-0">{children}</div>
      </div>
    </div>
  );
};
