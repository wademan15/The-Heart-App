import React, { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  Search,
  PanelLeft,
  Sliders,
  BookOpen,
  Moon,
  Sun,
  Volume2,
  VolumeX,
  LayoutGrid,
  Rows3,
  Play,
  Square,
  Bell,
  MessageSquare,
  Eye,
  Unplug,
  ImageDown,
  ChevronDown,
  SlidersHorizontal,
  BellOff,
  HeartPulse
} from 'lucide-react';
import { WORKSPACE_PRESETS } from '../../config/moduleCatalog';
import { ScienceLens } from '../shared/DualLensCard';
import { SimPreset } from '../../types';
import { PolarPmdStats } from '../../services/polarPmd';
import { HeartLinkState } from '../../services/heartLink';
import { sensoryCueEngine, SensoryCueConfig } from '../../services/sensoryCueEngine';
import {
  heartbeatAudioEngine,
  HeartbeatSoundConfig,
  HEARTBEAT_PRESETS
} from '../../services/heartbeatAudioEngine';
import { VoiceCustomizerPanel } from '../shared/VoiceCustomizerPanel';
import { HeartbeatSoundEditor } from '../shared/HeartbeatSoundEditor';
import { useMasterMute } from '../../hooks/useSettled';

const SIM_PRESET_OPTIONS: { id: SimPreset; label: string }[] = [
  { id: 'RESONANCE_FLOW', label: 'Resonance Flow' },
  { id: 'SYMPATHETIC_SURGE', label: 'Sympathetic Surge' },
  { id: 'VAGAL_RECOVERY', label: 'Vagal Recovery' },
  { id: 'DEEP_SYNTROPY', label: 'Deep Syntropy' },
  { id: 'DONG_CHIRP_BENCHMARK', label: 'Dong Chirp Benchmark' },
  { id: 'PVC_ECTOPIC_STRESS', label: 'PVC & Ectopic Stress' }
];

interface WorkspaceHeaderProps {
  activeLayoutId: string;
  onSelectLayout: (id: string) => void;
  isConnected: boolean;
  isConnecting: boolean;
  btState?: HeartLinkState;
  isSimulating: boolean;
  simPreset: SimPreset;
  onSelectSimPreset: (preset: SimPreset) => void;
  onConnectBluetooth: () => void;
  onDisconnect: () => void;
  onToggleSim: () => void;
  pmdStats: PolarPmdStats | null;
  bpm: number;
  coherenceScore: number;
  rmssd: number;
  globalLens: ScienceLens;
  onChangeGlobalLens: (lens: ScienceLens) => void;
  gridMode: 'bento' | 'stack';
  onToggleGridMode: () => void;
  themeMode: 'day' | 'night';
  onToggleDayNight: () => void;
  railOpen: boolean;
  onToggleRail: () => void;
  onOpenSearch: () => void;
  onExportSessionPng: () => void;
  onToggleStyleEditor: () => void;
  onCloseStyleEditor?: () => void;
  showStyleEditor: boolean;
  onOpenGuide: () => void;
  primaryColor: string;
  isDarkMode: boolean;
}

/**
 * Calm, Uncluttered Sticky Shell:
 * - Row 1 (<header>, always sticky, 56px):
 *     Left: Permanently available Menu Sidebar toggle + Brand wordmark
 *     Center: 5 single-line Workspace links on md+, quiet unboxed BPM · Coh% readout on mobile
 *     Right: Single primary Hardware CTA (Connect Polar H10 / Disconnect)
 * - Row 2 (Desktop-only md+ Studio Ribbon, 44px):
 *     Clean single-line telemetry, demo regime, Cmd+K, Global Dual-Lens, Bento/Stack, Dim, Audio, PNG, Style, Guide.
 *     (On mobile <md, these live spaciously inside the always-available Sidebar drawer—eliminating all top clutter!)
 */
export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  activeLayoutId,
  onSelectLayout,
  isConnected,
  isConnecting,
  btState = 'idle',
  isSimulating,
  simPreset,
  onSelectSimPreset,
  onConnectBluetooth,
  onDisconnect,
  onToggleSim,
  pmdStats,
  bpm,
  coherenceScore,
  rmssd,
  globalLens,
  onChangeGlobalLens,
  gridMode,
  onToggleGridMode,
  themeMode,
  onToggleDayNight,
  railOpen,
  onToggleRail,
  onOpenSearch,
  onExportSessionPng,
  onToggleStyleEditor,
  onCloseStyleEditor,
  showStyleEditor,
  onOpenGuide,
  primaryColor,
  isDarkMode
}) => {
  const [audioPopoverOpen, setAudioPopoverOpen] = useState(false);
  const [voicePopoverOpen, setVoicePopoverOpen] = useState(false);
  const [heartbeatPopoverOpen, setHeartbeatPopoverOpen] = useState(false);
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [hbCfg, setHbCfg] = useState<HeartbeatSoundConfig>(() => heartbeatAudioEngine.getConfig());
  const [hbPulseFlash, setHbPulseFlash] = useState(false);
  const [masterMuted, setMasterMuted] = useMasterMute();
  const shellHeaderRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const voicePopoverRef = useRef<HTMLDivElement>(null);
  const heartbeatPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = shellHeaderRef.current;
    if (!el || typeof window === 'undefined') return;
    const syncHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty('--shell-header-h', `${h}px`);
      }
    };
    syncHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, []);

  useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);
  useEffect(() => heartbeatAudioEngine.subscribe(setHbCfg), []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = heartbeatAudioEngine.subscribePulse(() => {
      setHbPulseFlash(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setHbPulseFlash(false), 160);
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!audioPopoverOpen && !voicePopoverOpen && !heartbeatPopoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (audioPopoverOpen && popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setAudioPopoverOpen(false);
      }
      if (voicePopoverOpen && voicePopoverRef.current && !voicePopoverRef.current.contains(e.target as Node)) {
        setVoicePopoverOpen(false);
      }
      if (
        heartbeatPopoverOpen &&
        heartbeatPopoverRef.current &&
        !heartbeatPopoverRef.current.contains(e.target as Node)
      ) {
        setHeartbeatPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAudioPopoverOpen(false);
        setVoicePopoverOpen(false);
        setHeartbeatPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [audioPopoverOpen, voicePopoverOpen, heartbeatPopoverOpen]);

  const closeAllPopovers = () => {
    setAudioPopoverOpen(false);
    setVoicePopoverOpen(false);
    setHeartbeatPopoverOpen(false);
  };

  const surfaceBg = isDarkMode
    ? 'bg-[#070a11]/95 border-slate-800/80'
    : 'bg-white/95 border-slate-200';

  const toolbarBg = isDarkMode
    ? 'bg-[#05070c]/95 border-slate-800/70'
    : 'bg-slate-50/95 border-slate-200';

  const iconBtn = `h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
    isDarkMode
      ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-700'
      : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
  }`;

  return (
    <div ref={shellHeaderRef} className="sticky top-0 z-[60] w-full">
      {/* ALWAYS-STICKY TOP BAR (Sidebar Menu Permanently Accessible) */}
      <header className={`w-full border-b ${surfaceBg} transition-colors`}>
        <div className="max-w-[1600px] mx-auto px-3 sm:px-4 lg:px-6 min-h-14 py-1.5 flex items-center justify-between gap-2.5 md:gap-4 lg:gap-6">
          {/* Zone 1: Permanent Sidebar Trigger + Brand Wordmark */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleRail}
              aria-label={railOpen ? 'Close instrument menu sidebar' : 'Open instrument menu sidebar'}
              aria-expanded={railOpen}
              title="Instrument & Studio Sidebar"
              className={`h-9 w-9 inline-flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
                railOpen
                  ? isDarkMode
                    ? 'border-cyan-500/45 bg-cyan-500/10 text-cyan-300'
                    : 'border-cyan-500 bg-cyan-50 text-cyan-700'
                  : isDarkMode
                    ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950'
              }`}
            >
              <PanelLeft size={16} />
            </button>

            <button
              type="button"
              onClick={() => onSelectLayout('holistic_biofeedback')}
              className={`text-[15px] sm:text-base font-bold tracking-tight whitespace-nowrap shrink-0 transition-opacity hover:opacity-85 ${
                isDarkMode ? 'text-slate-100' : 'text-slate-900'
              }`}
            >
              <span style={{ color: primaryColor }}>The He</span>ART App
            </button>
          </div>

          {/* Zone 2: Desktop Workspace Links OR Mobile Quiet Vitals */}
          <nav
            aria-label="Workspace presets"
            className="hidden md:flex flex-wrap items-center justify-center gap-x-4 lg:gap-x-6 gap-y-1 min-w-0"
          >
            {WORKSPACE_PRESETS.map(preset => {
              const active = activeLayoutId === preset.id;
              const isAlien = preset.id === 'alien_temple';
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectLayout(preset.id)}
                  className={
                    isAlien
                      ? `px-3 py-1 rounded-full border text-xs font-semibold tracking-wide whitespace-nowrap shrink-0 transition-all ${
                          active
                            ? 'border-amber-300/70 bg-amber-400/20 text-amber-100 shadow-[0_0_12px_rgba(251,191,36,0.3)]'
                            : isDarkMode
                              ? 'border-amber-400/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 hover:border-amber-300/60'
                              : 'border-amber-500/50 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        }`
                      : `relative py-2.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                          active
                            ? isDarkMode
                              ? 'text-white'
                              : 'text-slate-950'
                            : isDarkMode
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-slate-600 hover:text-slate-900'
                        }`
                  }
                >
                  {preset.shortName}
                  {active && !isAlien && (
                    <span
                      className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full"
                      style={{ backgroundColor: primaryColor }}
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Mobile-Only Quiet Live Telemetry (Zero boxes, instant glanceable HR & Coherence) */}
          <div className="md:hidden flex items-center gap-1.5 text-xs font-mono tabular-nums min-w-0">
            <span className={isDarkMode ? 'text-slate-100 font-semibold' : 'text-slate-900 font-semibold'}>
              {bpm > 0 ? Math.round(bpm) : '--'}
              <span className="text-[10px] text-slate-500 font-normal ml-0.5">BPM</span>
            </span>
            <span className={isDarkMode ? 'text-slate-700' : 'text-slate-300'} aria-hidden="true">·</span>
            <span
              className={
                coherenceScore >= 70
                  ? isDarkMode
                    ? 'text-emerald-400 font-semibold'
                    : 'text-emerald-700 font-semibold'
                  : isDarkMode
                    ? 'text-slate-300'
                    : 'text-slate-700'
              }
            >
              {Math.round(coherenceScore)}%
            </span>
          </div>

          {/* Zone 3: Single Primary Hardware Action */}
          <div className="flex items-center shrink-0">
            {isConnected ? (
              <button
                type="button"
                onClick={onDisconnect}
                className={`h-9 inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                    : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                }`}
              >
                <Unplug size={13} />
                <span className="hidden sm:inline">Disconnect Sensor</span>
                <span className="sm:hidden">Disconnect</span>
              </button>
            ) : btState === 'reconnecting' ? (
              <button
                type="button"
                onClick={onDisconnect}
                title="Cancel automatic reconnection"
                className={`h-9 inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'border-amber-500/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100'
                }`}
              >
                <Bluetooth size={13} />
                <span className="hidden sm:inline">Reconnecting... (Cancel)</span>
                <span className="sm:hidden">Reconnecting...</span>
              </button>
            ) : btState === 'connecting' ? (
              <button
                type="button"
                onClick={onDisconnect}
                title="Cancel connection attempt"
                className={`h-9 inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                    : 'border-cyan-400 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                }`}
              >
                <Bluetooth size={13} />
                <span className="hidden sm:inline">Connecting... (Cancel)</span>
                <span className="sm:hidden">Connecting...</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onConnectBluetooth}
                disabled={isConnecting}
                className={`h-9 inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 rounded-lg text-xs font-semibold transition-all hover:brightness-110 disabled:opacity-60 whitespace-nowrap shrink-0 ${
                  isDarkMode ? 'text-slate-950' : 'text-white'
                }`}
                style={{ backgroundColor: primaryColor }}
              >
                <Bluetooth size={13} />
                <span className="hidden sm:inline">
                  {isConnecting ? 'Choosing Sensor...' : 'Connect Polar H10'}
                </span>
                <span className="sm:hidden">
                  {isConnecting ? 'Choosing...' : 'Polar H10'}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* DESKTOP-ONLY TELEMETRY & UTILITY RIBBON (Wraps cleanly so controls never overlap) */}
      <div className={`hidden md:block w-full border-b ${toolbarBg} transition-colors`}>
        <div className="max-w-[1600px] mx-auto px-4 lg:px-6 min-h-11 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          {/* Left: Live Unboxed Telemetry Readout + Source / Sim Controls */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 shrink-0 max-w-full">
            <div className="flex items-center gap-2.5 text-xs font-mono tabular-nums whitespace-nowrap shrink-0">
              <span className={isDarkMode ? 'text-slate-100 font-semibold' : 'text-slate-900 font-semibold'}>
                {bpm > 0 ? Math.round(bpm) : '--'} <span className="text-slate-500 font-normal">BPM</span>
              </span>
              <span className={isDarkMode ? 'text-slate-700' : 'text-slate-300'} aria-hidden="true">·</span>
              <span
                className={
                  coherenceScore >= 70
                    ? isDarkMode
                      ? 'text-emerald-400 font-semibold'
                      : 'text-emerald-700 font-semibold'
                    : isDarkMode
                      ? 'text-slate-200'
                      : 'text-slate-800'
                }
              >
                {Math.round(coherenceScore)}% <span className="text-slate-500 font-normal">Coherence</span>
              </span>
              <span className={`${isDarkMode ? 'text-slate-700' : 'text-slate-300'} hidden xl:inline`} aria-hidden="true">·</span>
              <span className={`hidden xl:inline ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                {Math.round(rmssd)} <span className="text-slate-500">ms RMSSD</span>
              </span>
            </div>

            {!isConnected && (
              <div className={`flex items-center gap-1.5 border-l pl-3 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
                <button
                  type="button"
                  onClick={onToggleSim}
                  className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                    isSimulating
                      ? isDarkMode
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                        : 'border-emerald-400 bg-emerald-50 text-emerald-800'
                      : isDarkMode
                        ? 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                        : 'border-slate-300 bg-white text-slate-600 hover:text-slate-900'
                  }`}
                  title={isSimulating ? 'Pause live ODE simulator' : 'Start live ODE simulator'}
                >
                  {isSimulating ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
                  <span>{isSimulating ? 'Live Demo' : 'Start Demo'}</span>
                </button>

                {isSimulating && (
                  <select
                    aria-label="Simulation physiological state"
                    value={simPreset}
                    onChange={e => onSelectSimPreset(e.target.value as SimPreset)}
                    className={`h-7 px-2 rounded-md border text-[11px] font-mono focus:outline-none shrink-0 w-auto ${
                      isDarkMode
                        ? 'bg-slate-900/90 border-slate-800 text-cyan-300'
                        : 'bg-white border-slate-300 text-slate-800'
                    }`}
                  >
                    {SIM_PRESET_OPTIONS.map(opt => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {isConnected && (
              <div className={`hidden lg:flex items-center gap-2 text-[11px] font-mono border-l pl-3 whitespace-nowrap shrink-0 ${isDarkMode ? 'text-cyan-400 border-slate-800/80' : 'text-cyan-700 border-slate-200'}`}>
                <span>
                  {pmdStats?.ecgActive
                    ? `${pmdStats.deviceName || 'Polar H10'} · ${pmdStats.ecgSampleRate || 130} Hz ECG`
                    : `${pmdStats?.deviceName || 'BLE HRM'} · RR Stream`}
                </span>
                {pmdStats?.batteryLevel !== null && pmdStats?.batteryLevel !== undefined && (
                  <>
                    <span className="text-slate-500">·</span>
                    <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>Batt {pmdStats.batteryLevel}%</span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Right: Command Jump, Global Lens, Bento Density, Eyes-Closed Dim, Audio Popover, PNG Card, Style, Guide */}
          <div className="flex flex-wrap items-center gap-1.5 max-w-full">
            <button
              type="button"
              onClick={onOpenSearch}
              className={iconBtn}
              title="Quick Jump & Commands (Ctrl/Cmd + K)"
              aria-label="Search instruments"
            >
              <Search size={13} />
              <span className="hidden lg:inline text-slate-400">Jump</span>
              <kbd className="hidden xl:inline text-[10px] font-mono text-slate-500 ml-0.5">⌘K</kbd>
            </button>

            <div
              className={`inline-flex items-center p-0.5 rounded-lg border ${
                isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'
              }`}
              role="group"
              aria-label="Global science lens"
            >
              <button
                type="button"
                onClick={() => onChangeGlobalLens('INTUITIVE')}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  globalLens === 'INTUITIVE'
                    ? isDarkMode
                      ? 'bg-slate-800 text-emerald-300'
                      : 'bg-white text-emerald-700 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Intuitive
              </button>
              <button
                type="button"
                onClick={() => onChangeGlobalLens('CLASSICAL')}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  globalLens !== 'INTUITIVE'
                    ? isDarkMode
                      ? 'bg-slate-800 text-cyan-300'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Empirical
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleGridMode}
              className={`hidden xl:inline-flex ${iconBtn}`}
              title={gridMode === 'bento' ? 'Switch to 1-Column Stack' : 'Switch to 2-Column Bento Grid'}
            >
              {gridMode === 'bento' ? <LayoutGrid size={13} /> : <Rows3 size={13} />}
            </button>

            {/* Direct 1-Tap Audible Heartbeat Toggle + Heartbeat Sound Editor Popover */}
            <div className="relative inline-flex items-center" ref={heartbeatPopoverRef}>
              <button
                type="button"
                onClick={() => {
                  const next = !hbCfg.enabled;
                  heartbeatAudioEngine.updateConfig({ enabled: next });
                  if (next && !masterMuted) {
                    heartbeatAudioEngine.previewBeat(bpm > 35 ? bpm : 68);
                  }
                }}
                aria-pressed={hbCfg.enabled}
                className={`${iconBtn} rounded-r-none border-r-0 ${
                  hbCfg.enabled
                    ? isDarkMode
                      ? '!border-rose-500/45 !bg-rose-500/15 !text-rose-300'
                      : '!border-rose-400 !bg-rose-50 !text-rose-700'
                    : ''
                }`}
                title={hbCfg.enabled ? 'Turn Audible Heartbeat Off' : 'Make Heartbeat Audible'}
              >
                <HeartPulse
                  size={13}
                  className={`transition-transform duration-150 motion-reduce:transition-none ${
                    hbCfg.enabled && hbPulseFlash ? 'scale-115' : 'scale-100'
                  }`}
                />
                <span>Beat {hbCfg.enabled ? 'On' : 'Off'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const opening = !heartbeatPopoverOpen;
                  if (opening) onCloseStyleEditor?.();
                  setAudioPopoverOpen(false);
                  setVoicePopoverOpen(false);
                  setHeartbeatPopoverOpen(o => !o);
                }}
                aria-expanded={heartbeatPopoverOpen}
                aria-label="Customize heartbeat sound"
                title="Customize Heartbeat Sound (Preset, Pitch, Timbre, Lub-Dub)"
                className={`h-8 px-1.5 inline-flex items-center justify-center rounded-r-lg border text-xs transition-colors shrink-0 ${
                  heartbeatPopoverOpen || hbCfg.enabled
                    ? isDarkMode
                      ? 'border-rose-500/45 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                      : 'border-rose-400 bg-rose-50 text-rose-700 hover:bg-rose-100'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white hover:border-slate-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-950 hover:border-slate-300'
                }`}
              >
                <ChevronDown
                  size={12}
                  className={`transition-transform ${heartbeatPopoverOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {heartbeatPopoverOpen && (
                <div
                  className={`absolute right-0 top-full mt-2 w-[340px] max-w-[92vw] max-h-[82vh] overflow-y-auto rounded-xl border p-3.5 shadow-2xl z-50 ${
                    isDarkMode
                      ? 'bg-[#0b0f17] border-slate-800 text-slate-200'
                      : 'bg-white border-slate-200 text-slate-800'
                  }`}
                >
                  <HeartbeatSoundEditor
                    isDarkMode={isDarkMode}
                    showEnableToggle
                    liveBpm={bpm}
                  />
                </div>
              )}
            </div>

            {/* Direct 1-Tap Voice Guidance Toggle + Voice Customizer Popover */}
            <div className="relative inline-flex items-center" ref={voicePopoverRef}>
              <button
                type="button"
                onClick={() => {
                  const next = !cueCfg.voiceEnabled;
                  sensoryCueEngine.updateConfig({ voiceEnabled: next });
                  if (next) sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                }}
                aria-pressed={cueCfg.voiceEnabled}
                className={`${iconBtn} rounded-r-none border-r-0 ${
                  cueCfg.voiceEnabled
                    ? isDarkMode
                      ? '!border-amber-500/45 !bg-amber-500/15 !text-amber-300'
                      : '!border-amber-400 !bg-amber-50 !text-amber-800'
                    : ''
                }`}
                title={cueCfg.voiceEnabled ? 'Turn Voice Prompts Off' : 'Turn Voice Prompts On'}
              >
                <MessageSquare size={13} />
                <span>Voice {cueCfg.voiceEnabled ? 'On' : 'Off'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const opening = !voicePopoverOpen;
                  if (opening) onCloseStyleEditor?.();
                  setAudioPopoverOpen(false);
                  setHeartbeatPopoverOpen(false);
                  setVoicePopoverOpen(o => !o);
                }}
                aria-expanded={voicePopoverOpen}
                aria-label="Customize voice settings"
                title="Customize Voice (Speaker, Speed, Pitch, Level)"
                className={`h-8 px-1.5 inline-flex items-center justify-center rounded-r-lg border text-xs transition-colors shrink-0 ${
                  voicePopoverOpen || cueCfg.voiceEnabled
                    ? isDarkMode
                      ? 'border-amber-500/45 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                      : 'border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white hover:border-slate-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-950 hover:border-slate-300'
                }`}
              >
                <ChevronDown
                  size={12}
                  className={`transition-transform ${voicePopoverOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {voicePopoverOpen && (
                <div
                  className={`absolute right-0 top-full mt-2 w-80 max-w-[92vw] max-h-[min(78vh,calc(100dvh-6rem))] overflow-y-auto rounded-xl border p-3.5 shadow-2xl z-50 ${
                    isDarkMode
                      ? 'bg-[#0b0f17] border-slate-800 text-slate-200'
                      : 'bg-white border-slate-200 text-slate-800'
                  }`}
                >
                  <VoiceCustomizerPanel isDarkMode={isDarkMode} showEnableToggle />
                </div>
              )}
            </div>

            {/* App-wide Master Mute: silences every chime, voice prompt and audio engine */}
            <button
              type="button"
              onClick={() => setMasterMuted(!masterMuted)}
              aria-pressed={masterMuted}
              className={`${iconBtn} ${
                masterMuted
                  ? isDarkMode
                    ? '!border-rose-500/50 !bg-rose-500/15 !text-rose-300'
                    : '!border-rose-400 !bg-rose-50 !text-rose-700'
                  : ''
              }`}
              title={masterMuted ? 'Unmute all sound' : 'Mute all sound (chimes, voice, tones)'}
            >
              {masterMuted ? <BellOff size={13} /> : <Bell size={13} />}
              <span>{masterMuted ? 'Muted' : 'Mute All'}</span>
            </button>

            {/* Direct 1-Tap Audio Cues Toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !cueCfg.chimesEnabled;
                sensoryCueEngine.updateConfig({ chimesEnabled: next });
                if (next) sensoryCueEngine.playChime('crystal', { gainScale: 0.7 });
              }}
              aria-pressed={cueCfg.chimesEnabled}
              className={`${iconBtn} ${
                cueCfg.chimesEnabled
                  ? isDarkMode
                    ? '!border-cyan-500/45 !bg-cyan-500/15 !text-cyan-300'
                    : '!border-cyan-400 !bg-cyan-50 !text-cyan-800'
                  : '!text-slate-500'
              }`}
              title={cueCfg.chimesEnabled ? 'Turn Audio Cues Off' : 'Turn Audio Cues On'}
            >
              {cueCfg.chimesEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
              <span>Cues {cueCfg.chimesEnabled ? 'On' : 'Off'}</span>
            </button>

            {/* Compact Volume & Halo Mixer Popover */}
            <div className="relative" ref={popoverRef}>
              <button
                type="button"
                onClick={() => {
                  const opening = !audioPopoverOpen;
                  if (opening) onCloseStyleEditor?.();
                  setVoicePopoverOpen(false);
                  setHeartbeatPopoverOpen(false);
                  setAudioPopoverOpen(o => !o);
                }}
                className={`${iconBtn} ${
                  audioPopoverOpen
                    ? isDarkMode
                      ? '!border-amber-500/40 !text-amber-300'
                      : '!border-amber-400 !bg-amber-50 !text-amber-800'
                    : ''
                }`}
                title="Audio Volume & Peripheral Halo Settings"
                aria-label="Audio Volume & Peripheral Halo Settings"
              >
                <Bell size={13} />
              </button>

              {audioPopoverOpen && (
                <div
                  className={`absolute right-0 top-full mt-2 w-64 max-h-[min(78vh,calc(100dvh-6rem))] overflow-y-auto rounded-xl border p-3.5 shadow-2xl z-50 ${
                    isDarkMode
                      ? 'bg-[#0b0f17] border-slate-800 text-slate-200'
                      : 'bg-white border-slate-200 text-slate-800'
                  }`}
                >
                  <div className="text-xs font-semibold mb-2.5">Audio & Eyes-Closed Mixer</div>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !hbCfg.enabled;
                        heartbeatAudioEngine.updateConfig({ enabled: next });
                        if (next && !masterMuted) {
                          heartbeatAudioEngine.previewBeat(bpm > 35 ? bpm : 68);
                        }
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs ${
                        hbCfg.enabled
                          ? isDarkMode
                            ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                            : 'bg-rose-50 border-rose-300 text-rose-800'
                          : isDarkMode
                            ? 'border-slate-800 text-slate-400'
                            : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2"><HeartPulse size={13} /> Audible Heartbeat</span>
                      <span className="font-mono text-[10px]">{hbCfg.enabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => sensoryCueEngine.updateConfig({ voiceEnabled: !cueCfg.voiceEnabled })}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs ${
                        cueCfg.voiceEnabled
                          ? isDarkMode
                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                            : 'bg-amber-50 border-amber-300 text-amber-800'
                          : isDarkMode
                            ? 'border-slate-800 text-slate-400'
                            : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2"><MessageSquare size={13} /> Voice Prompts</span>
                      <span className="font-mono text-[10px]">{cueCfg.voiceEnabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => sensoryCueEngine.updateConfig({ chimesEnabled: !cueCfg.chimesEnabled })}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs ${
                        cueCfg.chimesEnabled
                          ? isDarkMode
                            ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                            : 'bg-cyan-50 border-cyan-300 text-cyan-800'
                          : isDarkMode
                            ? 'border-slate-800 text-slate-400'
                            : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2"><Bell size={13} /> Audio Cues & Chimes</span>
                      <span className="font-mono text-[10px]">{cueCfg.chimesEnabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        sensoryCueEngine.updateConfig({ visualPulseEnabled: !cueCfg.visualPulseEnabled })
                      }
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs ${
                        cueCfg.visualPulseEnabled
                          ? isDarkMode
                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                            : 'bg-amber-50 border-amber-300 text-amber-800'
                          : isDarkMode
                            ? 'border-slate-800 text-slate-400'
                            : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2"><Eye size={13} /> Peripheral Halo</span>
                      <span className="font-mono text-[10px]">{cueCfg.visualPulseEnabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <div className={`pt-2 mt-1 border-t space-y-2 ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
                      <div>
                        <div className={`flex items-center justify-between text-[11px] font-mono mb-1 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                          <span>Master Volume</span>
                          <span>{Math.round(cueCfg.masterVolume * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={cueCfg.masterVolume}
                          onChange={e =>
                            sensoryCueEngine.updateConfig({ masterVolume: parseFloat(e.target.value) })
                          }
                          className="w-full accent-amber-400 cursor-pointer"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onCloseStyleEditor?.();
                          setAudioPopoverOpen(false);
                          setHeartbeatPopoverOpen(true);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                          isDarkMode
                            ? 'border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                            : 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <HeartPulse size={12} /> Heartbeat Sound
                        </span>
                        <span className="font-mono text-[10px] tabular-nums">
                          {(HEARTBEAT_PRESETS.find(p => p.id === hbCfg.preset)?.label ?? 'Custom')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onCloseStyleEditor?.();
                          setAudioPopoverOpen(false);
                          setVoicePopoverOpen(true);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                          isDarkMode
                            ? 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                            : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <SlidersHorizontal size={12} /> Customize Voice
                        </span>
                        <span className="font-mono text-[10px] tabular-nums">
                          {cueCfg.voiceRate.toFixed(2)}× · P{cueCfg.voicePitch.toFixed(1)}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Day / Night Mode Toggle */}
            <button
              type="button"
              onClick={onToggleDayNight}
              className={`${iconBtn} ${
                themeMode === 'day'
                  ? '!border-amber-400 !bg-amber-50 !text-amber-800'
                  : ''
              }`}
              title={themeMode === 'day' ? 'Switch to Night Mode (Dark)' : 'Switch to Day Mode (Light)'}
              aria-label={themeMode === 'day' ? 'Switch to Night Mode' : 'Switch to Day Mode'}
            >
              {themeMode === 'day' ? <Sun size={13} /> : <Moon size={13} />}
              <span className="hidden lg:inline">{themeMode === 'day' ? 'Day' : 'Night'}</span>
            </button>

            <button
              type="button"
              onClick={onExportSessionPng}
              className={iconBtn}
              title="Download PNG Session Summary Card"
              aria-label="Download PNG Session Summary Card"
            >
              <ImageDown size={13} />
            </button>

            <button
              type="button"
              onClick={() => {
                closeAllPopovers();
                onToggleStyleEditor();
              }}
              className={`${iconBtn} ${
                showStyleEditor
                  ? isDarkMode
                    ? '!border-cyan-500/40 !text-cyan-300'
                    : '!border-cyan-500 !bg-cyan-50 !text-cyan-800'
                  : ''
              }`}
              title="Appearance & Style Console"
              aria-label="Appearance & Style Console"
            >
              <Sliders size={13} />
            </button>

            <button
              type="button"
              onClick={() => {
                closeAllPopovers();
                onOpenGuide();
              }}
              className={iconBtn}
              title="Scientific User Guide"
              aria-label="Scientific User Guide"
            >
              <BookOpen size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
