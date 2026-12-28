import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  Eye,
  Headphones,
  HeartPulse,
  MessageSquare,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import { alienAudioEngine } from '../../services/alienAudioEngine';
import { sensoryCueEngine, type SensoryCueConfig } from '../../services/sensoryCueEngine';
import { heartbeatAudioEngine, type HeartbeatSoundConfig } from '../../services/heartbeatAudioEngine';
import { useMasterMute } from '../../hooks/useSettled';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { SoundStudioPopover, useSoundStudioState } from './SoundStudioPopover';
import { VoiceCustomizerPanel, VoicePicker } from './VoiceCustomizerPanel';
import type { ScienceLens } from './DualLensCard';

interface BaseProps {
  isDarkMode: boolean;
  globalLens: ScienceLens;
  onBeforeMutate?: () => void;
  compactOnMobile?: boolean;
}

interface SoundStudioModeProps extends BaseProps {
  mode: 'sound_studio';
}

interface ModuleModeProps extends BaseProps {
  mode: 'module';
  moduleId: string;
  moduleTitle: string;
  isAudioPlaying: boolean;
  onToggleAudio: () => void;
  onStopAudio: () => void;
  buttonLabel?: string;
  profileLabel: string;
  tuningSummary?: string;
  /** Compact 40x40 icon-only trigger button (used in the mobile suite title row). */
  iconOnlyButton?: boolean;
  /** Only what this instrument needs: its sound on or off, the voice on or off, which voice, and how loud. */
  simple?: boolean;
}

export type ModuleAudioPopoverProps = SoundStudioModeProps | ModuleModeProps;

function computePopoverRect(
  anchor: HTMLElement | null,
  desiredWidth: number,
  desiredHeight: number
): { left: number; top: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const popW = Math.min(desiredWidth, vw - 20);
  const popH = Math.min(desiredHeight, vh - 138);
  if (!anchor) {
    return {
      left: Math.max(10, Math.round((vw - popW) / 2)),
      top: Math.max(60, Math.round((vh - popH) / 2))
    };
  }
  const r = anchor.getBoundingClientRect();
  const left =
    vw < 640
      ? Math.max(10, Math.round((vw - popW) / 2))
      : Math.max(10, Math.min(Math.round(r.right - popW), vw - popW - 10));
  const preferredTop = Math.round(r.bottom + 8);
  const top = Math.max(60, Math.min(preferredTop, Math.max(60, vh - popH - 68)));
  return { left, top };
}

export const ModuleAudioPopover: React.FC<ModuleAudioPopoverProps> = (props) => {
  const { isDarkMode, globalLens, onBeforeMutate, compactOnMobile = false } = props;
  const [open, setOpen] = useState(false);
  const [showFullStudio, setShowFullStudio] = useState(props.mode === 'sound_studio');
  const [showVoicePanel, setShowVoicePanel] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const panelHeight = props.mode === 'module' && props.simple ? (showVoicePanel ? 680 : 264) : 460;
  const anchorRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const moduleDialogFocusRef = useDialogFocus<HTMLDivElement>();

  const soundState = useSoundStudioState();
  const [masterMuted, setMasterMuted] = useMasterMute();
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [hbCfg, setHbCfg] = useState<HeartbeatSoundConfig>(() => heartbeatAudioEngine.getConfig());

  useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);
  useEffect(() => heartbeatAudioEngine.subscribe(setHbCfg), []);

  useEffect(() => {
    if (!open) return;
    const isFull = props.mode === 'sound_studio' || showFullStudio;
    const sync = () => {
      setPos(computePopoverRect(anchorRef.current, isFull ? 672 : 340, isFull ? 660 : panelHeight));
    };
    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('scroll', sync, true);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('scroll', sync, true);
    };
  }, [open, props.mode, showFullStudio, panelHeight]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        (!anchorRef.current || !anchorRef.current.contains(target)) &&
        (!panelRef.current || !panelRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const isStudioMode = props.mode === 'sound_studio';
  const voiceOn = cueCfg.voiceEnabled && (props.mode !== 'module' || !props.simple || (props.isAudioPlaying && !masterMuted));
  const isPlaying = isStudioMode ? soundState.active && !masterMuted : props.isAudioPlaying && !masterMuted;

  const activeBorderCls = masterMuted
    ? isDarkMode
      ? 'border-rose-500/40 bg-rose-950/20 text-rose-300/90'
      : 'border-rose-300 bg-rose-50/70 text-rose-700'
    : isPlaying || open
      ? isDarkMode
        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
        : 'border-cyan-500 bg-cyan-50 text-cyan-800'
      : isDarkMode
        ? 'border-slate-800/90 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-700'
        : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300';

  const dividerBorderCls = masterMuted
    ? isDarkMode
      ? 'border-rose-500/35'
      : 'border-rose-300/80'
    : isPlaying || open
      ? isDarkMode
        ? 'border-cyan-500/35'
        : 'border-cyan-400/70'
      : isDarkMode
        ? 'border-slate-800/90'
        : 'border-slate-200';

  const handleToggleOpen = () => {
    const next = !open;
    if (next) {
      onBeforeMutate?.();
      setShowFullStudio(isStudioMode);
      const isFull = isStudioMode;
      setPos(computePopoverRect(anchorRef.current, isFull ? 672 : 340, isFull ? 660 : panelHeight));
    }
    setOpen(next);
  };

  const handleLeftClick = () => {
    onBeforeMutate?.();
    if (isStudioMode) {
      if (masterMuted) {
        setMasterMuted(false);
        if (!soundState.active) alienAudioEngine.toggle('horizon');
      } else {
        alienAudioEngine.toggle('horizon');
      }
    } else {
      if (masterMuted) setMasterMuted(false);
      props.onToggleAudio();
    }
  };

  const desktopStudioLabel = masterMuted
    ? 'Audio Muted'
    : `Audio: ${soundState.active ? 'On' : 'Off'}`;

  const moduleLeftLabel =
    props.mode === 'module'
      ? props.buttonLabel ?? (masterMuted ? 'Muted' : props.isAudioPlaying ? 'Audio On' : 'Audio')
      : desktopStudioLabel;

  const isRenderingFullStudio = isStudioMode || showFullStudio;
  const isIconOnlyTrigger = props.mode === 'module' && Boolean(props.iconOnlyButton);

  return (
    <div ref={anchorRef} className="inline-flex items-center shrink-0">
      {isIconOnlyTrigger ? (
        <button
          type="button"
          onClick={handleToggleOpen}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={`Audio controls for ${props.moduleTitle}`}
          title={`Audio controls for ${props.moduleTitle}`}
          className={`h-10 w-10 rounded-lg border inline-flex items-center justify-center shrink-0 transition-colors ${activeBorderCls}`}
        >
          {masterMuted ? (
            <VolumeX size={15} className="shrink-0" />
          ) : (
            <Headphones size={15} className="shrink-0" />
          )}
        </button>
      ) : (
        <div className={`inline-flex items-center rounded-lg border overflow-hidden transition-colors ${activeBorderCls}`}>
          <button
            type="button"
            onClick={handleLeftClick}
            aria-pressed={isPlaying}
            title={
              isStudioMode
                ? masterMuted
                  ? 'Unmute and start Sound Studio'
                  : soundState.active
                    ? 'Pause Sound Studio'
                    : 'Start Sound Studio'
                : props.isAudioPlaying
                  ? `Stop ${props.profileLabel || 'Instrument Audio'}`
                  : `Start ${props.profileLabel || 'Instrument Audio'}`
            }
            className={`h-8 sm:h-7 px-2 inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
              isDarkMode ? 'hover:bg-white/5' : 'hover:bg-black/5'
            }`}
          >
            {masterMuted || (!isPlaying && isStudioMode) ? (
              <VolumeX size={12} className="shrink-0" />
            ) : (
              <Headphones size={12} className="shrink-0" />
            )}
            {isStudioMode ? (
              <>
                <span className="sm:hidden">{masterMuted ? 'Muted' : 'Audio'}</span>
                <span className="hidden sm:inline">{desktopStudioLabel}</span>
              </>
            ) : (
              <span className={compactOnMobile ? 'hidden sm:inline' : ''}>{moduleLeftLabel}</span>
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleOpen}
            aria-expanded={open}
            aria-label={
              isStudioMode
                ? 'Open Sound Studio Mixer'
                : `Open audio controls for ${props.moduleTitle}`
            }
            title={isStudioMode ? 'Open Sound Studio Mixer' : `Audio controls for ${props.moduleTitle}`}
            className={`h-8 sm:h-7 w-6 inline-flex items-center justify-center border-l transition-colors ${dividerBorderCls} ${
              isDarkMode ? 'hover:bg-white/10' : 'hover:bg-black/5'
            }`}
          >
            <ChevronDown
              size={11}
              className={`transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      )}

      {open &&
        pos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            className="fixed z-[68]"
            style={{ left: pos.left, top: pos.top }}
          >
            {isRenderingFullStudio ? (
              <SoundStudioPopover
                isDarkMode={isDarkMode}
                globalLens={globalLens}
                onClose={() => setOpen(false)}
                onBeforeMutate={onBeforeMutate}
              />
            ) : (
              props.mode === 'module' && (
                <div
                  ref={moduleDialogFocusRef}
                  role="dialog"
                  aria-label={`Audio controls for ${props.moduleTitle}`}
                  className={`w-[min(340px,calc(100vw-20px))] max-h-[min(78vh,calc(100dvh-6rem))] overflow-y-auto rounded-2xl border p-3.5 shadow-2xl space-y-3 backdrop-blur-xl ${
                    isDarkMode
                      ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.97)] border-[rgb(var(--ht-border-rgb)/0.85)] text-slate-100'
                      : 'bg-[rgb(var(--ht-card-rgb)/0.98)] border-[rgb(var(--ht-border-rgb)/0.85)] text-slate-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{props.simple ? 'Sound' : `${props.moduleTitle} Audio`}</div>
                      <div className={`text-[11px] leading-snug mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                        {props.profileLabel}
                      </div>
                      {props.tuningSummary && !props.simple && (
                        <div className={`text-[10px] font-mono mt-0.5 ${isDarkMode ? 'text-slate-500' : 'text-slate-500'}`}>
                          {props.tuningSummary}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpen(false)}
                      aria-label="Close audio controls"
                      className={`h-7 w-7 rounded-lg border inline-flex items-center justify-center shrink-0 ${
                        isDarkMode
                          ? 'border-slate-700 text-slate-400 hover:text-white'
                          : 'border-slate-200 text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <X size={13} />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onBeforeMutate?.();
                        if (masterMuted) setMasterMuted(false);
                        // Unmuting is enough when the sound itself was never turned off
                        if (!props.simple || !masterMuted || !props.isAudioPlaying) props.onToggleAudio();
                      }}
                      aria-pressed={props.simple ? props.isAudioPlaying && !masterMuted : undefined}
                      className={`flex-1 h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                        props.isAudioPlaying && !masterMuted
                          ? isDarkMode
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                            : 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          : isDarkMode
                            ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                            : 'border-cyan-500 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                      }`}
                    >
                      {props.isAudioPlaying && !masterMuted ? (
                        <>
                          <Square size={10} fill="currentColor" />
                          <span>{props.simple ? 'Turn sound off' : 'Stop Module Audio'}</span>
                        </>
                      ) : (
                        <>
                          <Headphones size={13} />
                          <span>{props.simple ? 'Turn sound on' : 'Start Module Audio'}</span>
                        </>
                      )}
                    </button>
                    {!props.simple && (
                    <button
                      type="button"
                      onClick={() => setMasterMuted(!masterMuted)}
                      aria-pressed={masterMuted}
                      title={masterMuted ? 'Unmute all audio' : 'Mute all audio'}
                      className={`h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 shrink-0 ${
                        masterMuted
                          ? isDarkMode
                            ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                            : 'border-rose-400 bg-rose-50 text-rose-700'
                          : isDarkMode
                            ? 'border-slate-700 bg-slate-900/70 text-slate-300 hover:text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      {masterMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                      <span>{masterMuted ? 'Muted' : 'Mute'}</span>
                    </button>
                    )}
                  </div>

                  <div className={props.simple ? '' : 'grid grid-cols-2 gap-1.5'}>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !voiceOn;
                        sensoryCueEngine.updateConfig({ voiceEnabled: next });
                        if (next) {
                          if (masterMuted) setMasterMuted(false);
                          // The guide is heard with the sound, so asking for it turns the sound on as well
                          if (props.simple && !props.isAudioPlaying) props.onToggleAudio();
                          sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                        }
                      }}
                      aria-pressed={voiceOn && !masterMuted}
                      className={`${props.simple ? 'w-full h-9' : 'h-8'} px-2 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 ${
                        voiceOn && !masterMuted
                          ? isDarkMode
                            ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                            : 'border-amber-400 bg-amber-50 text-amber-800'
                          : isDarkMode
                            ? 'border-slate-800 bg-slate-900/60 text-slate-300'
                            : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      <MessageSquare size={12} />
                      <span>Voice {voiceOn ? 'On' : 'Off'}</span>
                    </button>

                    {!props.simple && (
                    <>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !cueCfg.chimesEnabled;
                        sensoryCueEngine.updateConfig({ chimesEnabled: next });
                        if (next) {
                          if (masterMuted) setMasterMuted(false);
                          sensoryCueEngine.playChime('crystal', { gainScale: 0.7 });
                        }
                      }}
                      aria-pressed={cueCfg.chimesEnabled && !masterMuted}
                      className={`h-8 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 ${
                        cueCfg.chimesEnabled && !masterMuted
                          ? isDarkMode
                            ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                            : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                          : isDarkMode
                            ? 'border-slate-800 bg-slate-900/60 text-slate-300'
                            : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      <Volume2 size={12} />
                      <span>Cues {cueCfg.chimesEnabled ? 'On' : 'Off'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        sensoryCueEngine.updateConfig({ visualPulseEnabled: !cueCfg.visualPulseEnabled })
                      }
                      aria-pressed={cueCfg.visualPulseEnabled}
                      className={`h-8 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 ${
                        cueCfg.visualPulseEnabled
                          ? isDarkMode
                            ? 'border-teal-500/45 bg-teal-500/15 text-teal-300'
                            : 'border-teal-500 bg-teal-50 text-teal-800'
                          : isDarkMode
                            ? 'border-slate-800 bg-slate-900/60 text-slate-300'
                            : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      <Eye size={12} />
                      <span>Halo {cueCfg.visualPulseEnabled ? 'On' : 'Off'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const next = !hbCfg.enabled;
                        heartbeatAudioEngine.updateConfig({ enabled: next });
                        if (next) heartbeatAudioEngine.previewBeat();
                      }}
                      aria-pressed={hbCfg.enabled}
                      className={`h-8 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 ${
                        hbCfg.enabled
                          ? isDarkMode
                            ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                            : 'border-rose-400 bg-rose-50 text-rose-800'
                          : isDarkMode
                            ? 'border-slate-800 bg-slate-900/60 text-slate-300'
                            : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      <HeartPulse size={12} />
                      <span>Beat {hbCfg.enabled ? 'On' : 'Off'}</span>
                    </button>
                    </>
                    )}
                  </div>

                  <div
                    className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg border ${
                      isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <span className={`text-[11px] font-medium shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                      {props.simple ? 'Volume' : 'Level'}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={cueCfg.masterVolume}
                      onChange={e => sensoryCueEngine.updateConfig({ masterVolume: parseFloat(e.target.value) })}
                      aria-label="Master audio volume"
                      className="flex-1 min-w-0 accent-cyan-400 cursor-pointer"
                    />
                    <span className={`text-[10px] font-mono tabular-nums w-8 text-right shrink-0 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      {Math.round(cueCfg.masterVolume * 100)}%
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowVoicePanel(v => !v)}
                    aria-expanded={showVoicePanel}
                    className={`w-full h-8 px-2.5 rounded-lg border text-[11px] font-medium flex items-center justify-between ${
                      isDarkMode
                        ? 'border-slate-800 bg-slate-900/50 text-slate-300 hover:text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <SlidersHorizontal size={12} />
                      <span>{props.simple ? 'Choose the voice' : 'Customize Voice'}</span>
                    </span>
                    <ChevronDown size={12} className={`transition-transform ${showVoicePanel ? 'rotate-180' : ''}`} />
                  </button>

                  {showVoicePanel && (
                    <div
                      className={`p-2.5 rounded-lg border ${
                        isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      {props.simple ? <VoicePicker isDarkMode={isDarkMode} /> : <VoiceCustomizerPanel isDarkMode={isDarkMode} compact />}
                    </div>
                  )}

                  {!props.simple && (
                  <button
                    type="button"
                    onClick={() => setShowFullStudio(true)}
                    className={`w-full h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      isDarkMode
                        ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
                        : 'border-cyan-500/60 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                    }`}
                  >
                    <Sparkles size={13} />
                    <span>Open Full Sound Studio</span>
                  </button>
                  )}
                </div>
              )
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
