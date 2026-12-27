import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { Moon, Sun, X, MessageSquare, VolumeX, ChevronDown, Headphones } from 'lucide-react';
import { sensoryCueEngine, SensoryCueConfig } from '../../services/sensoryCueEngine';
import { alienAudioEngine } from '../../services/alienAudioEngine';
import { audioArbiter } from '../../services/audioArbiter';
import { VoiceCustomizerPanel } from '../shared/VoiceCustomizerPanel';
import { SoundStudioPopover, useSoundStudioState } from '../shared/SoundStudioPopover';
import { useShownHeartRate } from '../../hooks/useSettled';

interface FocusTheaterOverlayProps {
  moduleId: string | null;
  bpm: number;
  coherenceScore: number;
  coherenceReady?: boolean;
  rmssd: number;
  vagalReady?: boolean;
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
  coherenceReady = true,
  rmssd,
  vagalReady = true,
  themeMode,
  onToggleDayNight,
  onClose,
  isDarkMode,
  children
}) => {
  const popup = useDialogFocus();
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const soundState = useSoundStudioState();
  const [blindLocked, setBlindLocked] = useState<boolean>(() => audioArbiter.isBlindTrialLocked());
  useEffect(() => audioArbiter.subscribeBlindLock(setBlindLocked), []);
  const [voicePopoverOpen, setVoicePopoverOpen] = useState(false);
  const [soundPopoverOpen, setSoundPopoverOpen] = useState(false);
  const voicePopoverRef = useRef<HTMLDivElement>(null);
  const voicePanelRef = useRef<HTMLDivElement>(null);
  const voiceShiftRef = useRef(0);
  const [voiceShiftX, setVoiceShiftX] = useState(0);
  const soundPopoverRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!voicePopoverOpen) {
      if (voiceShiftRef.current !== 0) {
        voiceShiftRef.current = 0;
        setVoiceShiftX(0);
      }
      return;
    }
    const clampVoicePanel = () => {
      const el = voicePanelRef.current;
      if (!el || typeof window === 'undefined') return;
      const rect = el.getBoundingClientRect();
      const baseLeft = rect.left - voiceShiftRef.current;
      const baseRight = rect.right - voiceShiftRef.current;
      const vw = window.innerWidth;
      let next = 0;
      if (baseLeft < 8) next = 8 - baseLeft;
      else if (baseRight > vw - 8) next = vw - 8 - baseRight;
      const rounded = Math.round(next);
      if (rounded !== voiceShiftRef.current) {
        voiceShiftRef.current = rounded;
        setVoiceShiftX(rounded);
      }
    };
    clampVoicePanel();
    window.addEventListener('resize', clampVoicePanel);
    return () => window.removeEventListener('resize', clampVoicePanel);
  }, [voicePopoverOpen]);

  const shownBpm = useShownHeartRate(bpm);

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
      if (e.key !== 'Escape') return;
      if (voicePopoverOpen || soundPopoverOpen) {
        e.stopPropagation();
        setVoicePopoverOpen(false);
        setSoundPopoverOpen(false);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moduleId, onClose, voicePopoverOpen, soundPopoverOpen]);

  if (!moduleId) return null;

  const idleBtn = isDarkMode
    ? 'border-slate-800 bg-slate-900/80 text-slate-300 hover:text-white hover:border-slate-700'
    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300';

  const showCoherence = !blindLocked && coherenceReady && bpm > 0;
  const showVagal = !blindLocked && vagalReady && bpm > 0;

  return (
    <div
      data-heart-chrome="true"
      ref={popup}
      role="dialog"
      aria-modal="true"
      aria-label="Focus Theater"
      className={`fixed inset-0 z-[90] flex flex-col overflow-hidden transition-colors duration-300 backdrop-blur-xl ${
        isDarkMode ? 'bg-[rgb(var(--ht-bg-rgb)/0.86)]' : 'bg-[rgb(var(--ht-bg-rgb)/0.88)]'
      }`}
    >
      {/* Minimal Theater Bar sits outside scroll container so SoundStudioPopover has zero overflow-y-auto ancestors */}
      <div className="shrink-0 relative z-[100] w-full max-w-5xl mx-auto px-3 sm:px-4 lg:px-8 pt-4 sm:pt-5 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums min-w-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
            <span className={isDarkMode ? 'text-slate-200 font-semibold' : 'text-slate-900 font-semibold'}>Focus Theater</span>
            <span aria-hidden="true">·</span>
            <span>{blindLocked ? '-- BPM · BLIND' : `${shownBpm ?? '--'} BPM`}</span>
            <span aria-hidden="true">·</span>
            <span className={showCoherence && coherenceScore >= 70 ? (isDarkMode ? 'text-emerald-400' : 'text-emerald-700 font-semibold') : ''}>
              {showCoherence ? `${Math.round(coherenceScore)}%` : '--'} Coh
            </span>
            <span className="hidden sm:inline" aria-hidden="true">·</span>
            <span className="hidden sm:inline">{showVagal ? Math.round(rmssd) : '--'} ms RMSSD</span>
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
                onClick={() => {
                  setSoundPopoverOpen(false);
                  setVoicePopoverOpen(o => !o);
                }}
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
                  ref={voicePanelRef}
                  style={voiceShiftX ? { transform: `translateX(${voiceShiftX}px)` } : undefined}
                  className={`absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-1rem)] max-h-[min(78vh,calc(100dvh-6rem))] overflow-y-auto rounded-xl border p-3.5 shadow-2xl z-[100] ${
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
                <div className="absolute right-0 top-full mt-2 z-[100]">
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
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto w-full">
        <div className="max-w-5xl mx-auto px-3 sm:px-4 lg:px-8 pb-6 min-w-0">{children}</div>
      </div>
    </div>
  );
};
