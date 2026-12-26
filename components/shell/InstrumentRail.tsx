import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Expand,
  Search,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Plus,
  Play,
  Square,
  Moon,
  Sun,
  ImageDown,
  Sliders,
  BookOpen,
  MessageSquare,
  Bell,
  Eye,
  Volume2,
  VolumeX,
  Headphones,
  SlidersHorizontal,
  HeartPulse,
  Sparkles,
  Wind,
  Circle,
  Upload,
  RotateCcw,
  Pause,
  Palette,
  Bluetooth,
  Camera,
  Hand,
  LayoutGrid,
  Rows3
} from 'lucide-react';
import { getHeartThemeById } from '../../config/themes';
import {
  CHAPTER_META,
  MODULE_CATALOG,
  ModuleChapter,
  SUITE_CATALOG,
  WORKSPACE_PRESETS
} from '../../config/moduleCatalog';
import { ScienceLens } from '../shared/DualLensCard';
import { SimPreset } from '../../types';
import { sensoryCueEngine, SensoryCueConfig } from '../../services/sensoryCueEngine';
import {
  heartbeatAudioEngine,
  HeartbeatSoundConfig,
  HEARTBEAT_PRESETS
} from '../../services/heartbeatAudioEngine';
import { moduleAudioEngine, ModuleAudioState } from '../../services/moduleAudioEngine';
import { alienAudioEngine } from '../../services/alienAudioEngine';
import { VoiceCustomizerPanel } from '../shared/VoiceCustomizerPanel';
import { HeartbeatSoundEditor } from '../shared/HeartbeatSoundEditor';
import { QUICK_MIX_PRESETS, isPresetMatched } from '../alien/AlienAudioMixerPopover';
import { useSoundStudioState } from '../shared/SoundStudioPopover';
import { getModuleIntuitiveCopy } from '../../data/moduleIntuitiveCopy';
import { getParentSuiteId } from '../../services/engineCapabilities';
import { scoreEverydayMatch } from '../../services/everydaySearch';
import { useMasterMute } from '../../hooks/useSettled';

const SIM_PRESET_OPTIONS: { id: SimPreset; label: string }[] = [
  { id: 'RESONANCE_FLOW', label: 'Resonance Flow' },
  { id: 'SYMPATHETIC_SURGE', label: 'Sympathetic Surge' },
  { id: 'VAGAL_RECOVERY', label: 'Vagal Recovery' },
  { id: 'DEEP_SYNTROPY', label: 'Deep Syntropy' },
  { id: 'DONG_CHIRP_BENCHMARK', label: 'Dong Chirp Benchmark' },
  { id: 'PVC_ECTOPIC_STRESS', label: 'PVC & Ectopic Stress' }
];

interface InstrumentRailProps {
  isOpen: boolean;
  onCloseMobile: () => void;
  activeModuleIds: string[];
  suiteActiveTabs?: Record<string, string>;
  poweredModules: Record<string, boolean>;
  onJumpToModule: (id: string) => void;
  onFocusModule: (id: string) => void;
  // Studio controls (rendered cleanly inside the mobile sidebar so the top bar stays uncluttered)
  activeLayoutId: string;
  onSelectLayout: (id: string) => void;
  isConnected: boolean;
  isSimulating: boolean;
  simPreset: SimPreset;
  onSelectSimPreset: (preset: SimPreset) => void;
  onToggleSim: () => void;
  onOpenSearch?: () => void;
  onConnectBluetooth?: () => void;
  isCameraActive?: boolean;
  onToggleCamera?: () => void;
  isPulseTapMode?: boolean;
  onTogglePulseTap?: () => void;
  gridMode?: 'bento' | 'stack';
  onToggleGridMode?: () => void;
  globalLens: ScienceLens;
  onChangeGlobalLens: (lens: ScienceLens) => void;
  themeMode: 'day' | 'night';
  onToggleDayNight: () => void;
  onExportSessionPng: () => void;
  onToggleStyleEditor: () => void;
  onOpenThemeGallery?: () => void;
  activeThemeId?: string;
  onOpenGuide: () => void;
  primaryColor: string;
  isDarkMode: boolean;
  // Unified Breath Pacer + Raw Session Recorder/Replay
  breathConfig: { inhale: number; holdIn: number; exhale: number; holdOut: number };
  isPacerRunning: boolean;
  onTogglePacer: () => void;
  onSetPacerRate: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  isRecordingSession: boolean;
  recordingElapsedSec: number;
  onToggleRecordSession: () => void;
  hasLoadedRecording: boolean;
  isReplaying: boolean;
  isReplayPaused: boolean;
  replayProgressMs: number;
  replayDurationMs: number;
  replaySpeed: 1 | 2;
  onToggleReplay: () => void;
  onStopReplay: () => void;
  onSeekReplay: (ms: number) => void;
  onToggleReplaySpeed: () => void;
  onLoadRecordingFile: (file: File) => void;
}

/**
 * Always-Accessible 5-Chapter Instrument Navigator & Mobile Studio Drawer.
 * Desktop (lg+): Sticky 264px left sidebar anchored directly under the top bar.
 * Mobile/Tablet (<lg): Full-height slide-over drawer accessible anytime from the sticky top-left menu icon,
 * housing workspaces, simulator regime, science lens, audio cues, tools, and all 44 instruments.
 */
export const InstrumentRail: React.FC<InstrumentRailProps> = ({
  isOpen,
  onCloseMobile,
  activeModuleIds,
  suiteActiveTabs,
  poweredModules,
  onJumpToModule,
  onFocusModule,
  activeLayoutId,
  onSelectLayout,
  isConnected,
  isSimulating,
  simPreset,
  onSelectSimPreset,
  onToggleSim,
  onOpenSearch,
  onConnectBluetooth,
  isCameraActive = false,
  onToggleCamera,
  isPulseTapMode = false,
  onTogglePulseTap,
  gridMode = 'stack',
  onToggleGridMode,
  globalLens,
  onChangeGlobalLens,
  themeMode,
  onToggleDayNight,
  onExportSessionPng,
  onToggleStyleEditor,
  onOpenThemeGallery,
  activeThemeId,
  onOpenGuide,
  primaryColor,
  isDarkMode,
  breathConfig,
  isPacerRunning,
  onTogglePacer,
  onSetPacerRate,
  isRecordingSession,
  recordingElapsedSec,
  onToggleRecordSession,
  hasLoadedRecording,
  isReplaying,
  isReplayPaused,
  replayProgressMs,
  replayDurationMs,
  replaySpeed,
  onToggleReplay,
  onStopReplay,
  onSeekReplay,
  onToggleReplaySpeed,
  onLoadRecordingFile
}) => {
  const railFileInputRef = React.useRef<HTMLInputElement>(null);
  const railCycleSec =
    breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut;
  const railRateBpm = railCycleSec > 0 ? Math.round((60 / railCycleSec) * 10) / 10 : 6.0;
  const railRates = [4.5, 5.0, 5.5, 6.0, 6.5, 7.0];
  const railCadenceOptions = railRates.includes(railRateBpm)
    ? railRates
    : [...railRates, railRateBpm].sort((a, b) => a - b);
  const fmtRailTime = (ms: number) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${s % 60 < 10 ? '0' : ''}${s % 60}`;
  };
  const [query, setQuery] = useState('');
  const [collapsedChapters, setCollapsedChapters] = useState<Record<string, boolean>>({});
  const [showLegacyLabs, setShowLegacyLabs] = useState(true);
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [hbCfg, setHbCfg] = useState<HeartbeatSoundConfig>(() => heartbeatAudioEngine.getConfig());
  const [audioState, setAudioState] = useState<ModuleAudioState>(() => moduleAudioEngine.getState());
  const [showVoiceCustomizer, setShowVoiceCustomizer] = useState(false);
  const [showHeartbeatEditor, setShowHeartbeatEditor] = useState(false);
  const [audioSectionOpen, setAudioSectionOpen] = useState(false);
  const soundState = useSoundStudioState();
  const [masterMuted, setMasterMuted] = useMasterMute();

  useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);
  useEffect(() => heartbeatAudioEngine.subscribe(setHbCfg), []);
  useEffect(() => moduleAudioEngine.subscribe(setAudioState), []);
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && window.innerWidth < 1024) {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCloseMobile]);

  const activeSet = useMemo(() => new Set(activeModuleIds), [activeModuleIds]);

  const filteredSuites = useMemo(() => {
    const q = query.trim();
    if (!q) return SUITE_CATALOG;
    return SUITE_CATALOG.filter(s => {
      const plain = getModuleIntuitiveCopy(s.id);
      return scoreEverydayMatch(q, [
        plain?.title ?? s.title,
        `${s.title} ${s.shortTitle} ${plain?.shortTitle ?? ''}`,
        s.keywords.join(' ')
      ]) > 0;
    });
  }, [query]);

  const filteredByChapter = useMemo(() => {
    const q = query.trim();
    const map: Record<ModuleChapter, typeof MODULE_CATALOG> = {
      SANCTUARY: [],
      FRONTIER: [],
      CLINICAL: [],
      NONLINEAR: [],
      SOMATIC: []
    };
    for (const m of MODULE_CATALOG) {
      const plain = getModuleIntuitiveCopy(m.id);
      if (
        q &&
        scoreEverydayMatch(q, [
          plain?.title ?? m.title,
          `${m.title} ${m.shortTitle} ${plain?.shortTitle ?? ''}`,
          m.keywords.join(' ')
        ]) === 0
      ) {
        continue;
      }
      map[m.chapter].push(m);
    }
    return map;
  }, [query]);

  if (!isOpen) return null;

  const railBg = isDarkMode
    ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.88)] backdrop-blur-xl border-[rgb(var(--ht-border-rgb)/0.68)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.90)] backdrop-blur-xl border-[rgb(var(--ht-border-rgb)/0.72)]';
  const activeTheme = getHeartThemeById(activeThemeId);

  const borderCls = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';
  const sectionLabelCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const idleBtnCls = isDarkMode
    ? 'border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white'
    : 'border-slate-200 bg-slate-50 text-slate-700 hover:text-slate-950 hover:border-slate-300';

  const content = (
    <div className={`flex flex-col h-full overflow-hidden ${railBg}`}>
      {/* Drawer Header / Search Filter */}
      <div className={`p-3 border-b ${borderCls} flex items-center gap-2 shrink-0`}>
        <div className="relative flex-1 min-w-0">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Filter 44 instruments..."
            className={`w-full pl-8 pr-3 py-2 lg:py-1.5 rounded-lg border text-xs focus:outline-none ${
              isDarkMode
                ? 'bg-slate-900/90 border-slate-800 text-slate-200 placeholder:text-slate-500 focus:border-cyan-500/50'
                : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-cyan-500'
            }`}
          />
        </div>
        {onOpenSearch && (
          <button
            type="button"
            onClick={() => {
              onOpenSearch();
              onCloseMobile();
            }}
            title="Quick Jump & Commands (Cmd/Ctrl+K)"
            className={`hidden lg:inline-flex h-8 px-2 items-center rounded-lg border text-[10px] font-mono shrink-0 ${idleBtnCls}`}
          >
            Cmd+K
          </button>
        )}
        <button
          type="button"
          onClick={onCloseMobile}
          className={`lg:hidden min-w-[40px] min-h-[40px] h-10 w-10 inline-flex items-center justify-center rounded-lg border shrink-0 ${
            isDarkMode
              ? 'border-slate-800 text-slate-300 hover:text-white'
              : 'border-slate-200 text-slate-600 hover:text-slate-900'
          }`}
          aria-label="Close sidebar menu"
        >
          <X size={16} />
        </button>
      </div>

      {/* Scrollable Body: Studio Control Center + 5-Chapter 44-Instrument Navigator */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-4">
        {/* STUDIO CONTROL CENTER (Visible on both Desktop & Mobile when Sidebar is open) */}
        <div className={`space-y-3 pb-4 border-b ${borderCls}`}>
          {/* Signal Sources: Polar H10 | Camera | Pulse Tap */}
          {(onConnectBluetooth || onToggleCamera || onTogglePulseTap) && (
            <div>
              <div className={`text-[11px] font-semibold mb-1.5 px-0.5 ${sectionLabelCls}`}>Signal Sources</div>
              <div className="grid grid-cols-3 gap-1.5">
                {onConnectBluetooth && (
                  <button
                    type="button"
                    onClick={() => {
                      onConnectBluetooth();
                      onCloseMobile();
                    }}
                    className={`h-8 px-1.5 inline-flex items-center justify-center gap-1 rounded-lg border text-[10.5px] font-medium whitespace-nowrap ${
                      isConnected
                        ? isDarkMode
                          ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300'
                          : 'border-emerald-500 bg-emerald-50 text-emerald-800'
                        : idleBtnCls
                    }`}
                  >
                    <Bluetooth size={11} />
                    <span>H10</span>
                  </button>
                )}
                {onToggleCamera && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleCamera();
                      onCloseMobile();
                    }}
                    aria-pressed={isCameraActive}
                    className={`h-8 px-1.5 inline-flex items-center justify-center gap-1 rounded-lg border text-[10.5px] font-medium whitespace-nowrap ${
                      isCameraActive
                        ? isDarkMode
                          ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                          : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                        : idleBtnCls
                    }`}
                  >
                    <Camera size={11} />
                    <span>Camera</span>
                  </button>
                )}
                {onTogglePulseTap && (
                  <button
                    type="button"
                    onClick={() => {
                      onTogglePulseTap();
                      onCloseMobile();
                    }}
                    aria-pressed={isPulseTapMode}
                    className={`h-8 px-1.5 inline-flex items-center justify-center gap-1 rounded-lg border text-[10.5px] font-medium whitespace-nowrap ${
                      isPulseTapMode
                        ? isDarkMode
                          ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                          : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                        : idleBtnCls
                    }`}
                  >
                    <Hand size={11} />
                    <span>Tap</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Workspaces */}
          <div>
            <div className={`text-[11px] font-semibold mb-1.5 px-0.5 ${sectionLabelCls}`}>Workspaces</div>
            <div className="grid grid-cols-2 gap-1.5">
              {WORKSPACE_PRESETS.map(ws => {
                const active = activeLayoutId === ws.id;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => {
                      onSelectLayout(ws.id);
                      onCloseMobile();
                    }}
                    className={`px-2.5 py-2 rounded-lg border text-left text-xs font-medium leading-snug break-words transition-colors ${
                      active
                        ? isDarkMode
                          ? 'border-cyan-500/45 bg-cyan-500/12 text-cyan-300'
                          : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                        : idleBtnCls
                    }`}
                  >
                    {ws.shortName}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Demo Signal & Regime */}
          {!isConnected && !isReplaying && (
            <div>
              <div className={`text-[11px] font-semibold mb-1.5 px-0.5 ${sectionLabelCls}`}>Signal Source</div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleSim}
                  className={`h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-mono shrink-0 ${
                    isSimulating
                      ? isDarkMode
                        ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                        : 'border-emerald-400 bg-emerald-50 text-emerald-800'
                      : idleBtnCls
                  }`}
                >
                  {isSimulating ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
                  <span>{isSimulating ? 'Demo' : 'Start'}</span>
                </button>
                {isSimulating && (
                  <select
                    aria-label="Simulation physiological state"
                    value={simPreset}
                    onChange={e => onSelectSimPreset(e.target.value as SimPreset)}
                    className={`flex-1 min-w-0 h-9 px-2.5 rounded-lg border text-xs font-mono focus:outline-none ${
                      isDarkMode
                        ? 'bg-slate-900 border-slate-800 text-cyan-300'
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
            </div>
          )}

          {/* Breath Pacer & Session Recorder / Replay */}
          <div className="space-y-2">
            <div className={`text-[11px] font-semibold px-0.5 ${sectionLabelCls}`}>Breath Guide & Session Capture</div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onTogglePacer}
                aria-pressed={isPacerRunning}
                className={`flex-1 h-9 px-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-medium ${
                  isPacerRunning
                    ? isDarkMode
                      ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                    : idleBtnCls
                }`}
              >
                {isPacerRunning ? <Square size={10} fill="currentColor" /> : <Wind size={13} />}
                <span>{isPacerRunning ? 'Stop Pacer' : 'Pace Breath'}</span>
              </button>
              <select
                aria-label="Mobile breath pacer cadence"
                value={railRateBpm}
                onChange={e => onSetPacerRate(Number(e.target.value), isPacerRunning, 0.42)}
                className={`h-9 px-2 rounded-lg border text-xs font-mono focus:outline-none shrink-0 ${
                  isDarkMode
                    ? 'bg-slate-900 border-slate-800 text-slate-200'
                    : 'bg-white border-slate-300 text-slate-800'
                }`}
              >
                {railCadenceOptions.map(rate => (
                  <option key={rate} value={rate}>
                    {`${rate.toFixed(1)}/m`}
                  </option>
                ))}
              </select>
            </div>

            <input
              ref={railFileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0];
                if (f) onLoadRecordingFile(f);
                e.target.value = '';
              }}
            />

            {isReplaying ? (
              <div className={`p-2 rounded-lg border space-y-2 ${isDarkMode ? 'border-cyan-500/35 bg-cyan-500/10' : 'border-cyan-300 bg-cyan-50/70'}`}>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleReplay}
                    className={`flex-1 h-8 px-2 inline-flex items-center justify-center gap-1 rounded-md border text-xs font-mono ${
                      isDarkMode ? 'border-cyan-500/45 bg-slate-900 text-cyan-300' : 'border-cyan-500 bg-white text-cyan-800'
                    }`}
                  >
                    {isReplayPaused ? <Play size={10} fill="currentColor" /> : <Pause size={10} fill="currentColor" />}
                    <span>{isReplayPaused ? 'Resume' : 'Pause'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggleReplaySpeed}
                    className={`h-8 px-2 rounded-md border text-xs font-mono ${idleBtnCls}`}
                  >
                    {replaySpeed}x
                  </button>
                  <button
                    type="button"
                    onClick={onStopReplay}
                    aria-label="Exit mobile session replay"
                    className={`h-8 px-2 rounded-md border text-xs ${idleBtnCls}`}
                  >
                    <X size={12} />
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(100, replayDurationMs)}
                  value={Math.min(replayDurationMs, Math.max(0, replayProgressMs))}
                  onChange={e => onSeekReplay(Number(e.target.value))}
                  aria-label="Mobile replay timeline"
                  className="w-full h-1.5 accent-cyan-400 cursor-pointer"
                />
                <div className="text-[10px] font-mono text-right text-slate-400">
                  {fmtRailTime(replayProgressMs)} / {fmtRailTime(replayDurationMs)}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleRecordSession}
                  disabled={!isRecordingSession && !isConnected && !isSimulating}
                  className={`flex-1 h-9 px-2 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-mono disabled:opacity-45 ${
                    isRecordingSession
                      ? isDarkMode
                        ? 'border-rose-500/60 bg-rose-500/20 text-rose-300'
                        : 'border-rose-400 bg-rose-50 text-rose-700'
                      : idleBtnCls
                  }`}
                >
                  {isRecordingSession ? (
                    <>
                      <Square size={9} fill="currentColor" />
                      <span>{`Save ${fmtRailTime(recordingElapsedSec * 1000)}`}</span>
                    </>
                  ) : (
                    <>
                      <Circle size={9} fill="currentColor" className="text-rose-500" />
                      <span>Rec Raw</span>
                    </>
                  )}
                </button>
                {hasLoadedRecording && !isRecordingSession && (
                  <button
                    type="button"
                    onClick={onToggleReplay}
                    className={`h-9 px-2.5 inline-flex items-center gap-1 rounded-lg border text-xs font-mono ${idleBtnCls}`}
                  >
                    <RotateCcw size={11} />
                    <span>Replay</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => railFileInputRef.current?.click()}
                  className={`h-9 px-2.5 inline-flex items-center gap-1 rounded-lg border text-xs font-mono ${idleBtnCls}`}
                >
                  <Upload size={11} />
                  <span>Load</span>
                </button>
              </div>
            )}
          </div>

          {/* Global Science Lens */}
          <div>
            <div className={`text-[11px] font-semibold mb-1.5 px-0.5 ${sectionLabelCls}`}>Analysis Lens</div>
            <div
              className={`grid grid-cols-2 p-0.5 rounded-lg border ${
                isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => onChangeGlobalLens('INTUITIVE')}
                className={`min-h-[36px] py-1.5 text-[11px] font-medium rounded-md transition-colors ${
                  globalLens === 'INTUITIVE'
                    ? isDarkMode
                      ? 'bg-slate-800 text-emerald-300'
                      : 'bg-white text-emerald-700 shadow-sm'
                    : isDarkMode ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                Intuitive
              </button>
              <button
                type="button"
                onClick={() => onChangeGlobalLens('CLASSICAL')}
                className={`min-h-[36px] py-1.5 text-[11px] font-medium rounded-md transition-colors ${
                  globalLens !== 'INTUITIVE'
                    ? isDarkMode
                      ? 'bg-slate-800 text-cyan-300'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDarkMode ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                Empirical
              </button>
            </div>
          </div>

          {/* Collapsible Sound Studio & Voice Control Block */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setAudioSectionOpen(v => !v)}
              aria-expanded={audioSectionOpen}
              className={`w-full h-9 px-2.5 inline-flex items-center justify-between rounded-lg border text-xs font-semibold transition-colors ${
                audioSectionOpen || soundState.active || cueCfg.voiceEnabled || masterMuted
                  ? isDarkMode
                    ? 'border-slate-700 bg-slate-900/75 text-slate-100'
                    : 'border-slate-300 bg-slate-100 text-slate-900'
                  : idleBtnCls
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {masterMuted ? <VolumeX size={13} className="text-rose-400" /> : <Headphones size={13} />}
                <span>Sound Studio &amp; Voice</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-slate-400">
                <span>{masterMuted ? 'MUTED' : soundState.active ? 'ON' : 'OFF'}</span>
                <ChevronDown size={13} className={`transition-transform ${audioSectionOpen ? 'rotate-180' : ''}`} />
              </span>
            </button>

            {audioSectionOpen && (
              <div className="space-y-2">
            <button
              type="button"
              onClick={() => setMasterMuted(!masterMuted)}
              aria-pressed={masterMuted}
              className={`w-full min-h-[36px] px-2.5 inline-flex items-center justify-between rounded-lg border text-xs font-semibold transition-colors ${
                masterMuted
                  ? isDarkMode
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                    : 'border-rose-400 bg-rose-50 text-rose-700'
                  : idleBtnCls
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {masterMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                <span>{masterMuted ? 'All Audio Muted' : 'Mute All Audio'}</span>
              </span>
              <span className="font-mono text-[10px]">{masterMuted ? 'MUTED' : 'LIVE'}</span>
            </button>
            <div className={`p-2 rounded-lg border space-y-2 ${isDarkMode ? 'border-slate-800/90 bg-slate-900/40' : 'border-slate-200 bg-slate-50'}`}>
              <button
                type="button"
                onClick={() => {
                  if (masterMuted) {
                    setMasterMuted(false);
                    if (!soundState.active) alienAudioEngine.start('horizon');
                  } else {
                    alienAudioEngine.toggle('horizon');
                  }
                }}
                aria-pressed={soundState.active && !masterMuted}
                className={`w-full h-9 px-2.5 inline-flex items-center justify-between rounded-lg border text-xs font-semibold transition-colors ${
                  soundState.active && !masterMuted
                    ? isDarkMode
                      ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                    : idleBtnCls
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles size={13} />
                  <span>Sound Studio</span>
                </span>
                <span className="font-mono text-[10px]">{masterMuted ? 'MUTED' : soundState.active ? 'ON' : 'OFF'}</span>
              </button>
              <div className="flex flex-wrap gap-1">
                {QUICK_MIX_PRESETS.slice(0, 4).map((preset) => {
                  const matched = isPresetMatched(soundState.config, preset);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={matched}
                      onClick={() => {
                        alienAudioEngine.updateConfig(preset.patch);
                        if (!soundState.active) alienAudioEngine.start('horizon');
                      }}
                      className={`min-h-[34px] px-2.5 py-1 inline-flex items-center rounded-full text-[10.5px] border transition-colors ${
                        matched
                          ? isDarkMode
                            ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                            : 'border-cyan-500 bg-cyan-100 text-cyan-900'
                          : isDarkMode
                            ? 'border-slate-700/70 bg-slate-900/60 text-slate-300 hover:border-cyan-400/50'
                            : 'border-slate-300 bg-white text-slate-700 hover:border-cyan-500'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (masterMuted) {
                    setMasterMuted(false);
                    sensoryCueEngine.updateConfig({ voiceEnabled: true });
                    sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                  } else {
                    const next = !cueCfg.voiceEnabled;
                    sensoryCueEngine.updateConfig({ voiceEnabled: next });
                    if (next) sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
                  }
                }}
                aria-pressed={cueCfg.voiceEnabled && !masterMuted}
                className={`h-9 px-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-medium ${
                  cueCfg.voiceEnabled && !masterMuted
                    ? isDarkMode
                      ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                      : 'border-amber-400 bg-amber-50 text-amber-800'
                    : idleBtnCls
                }`}
              >
                <MessageSquare size={13} />
                <span>{masterMuted ? 'Voice Muted' : `Voice ${cueCfg.voiceEnabled ? 'On' : 'Off'}`}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (masterMuted) {
                    setMasterMuted(false);
                    sensoryCueEngine.updateConfig({ chimesEnabled: true });
                    sensoryCueEngine.playChime('crystal', { gainScale: 0.7 });
                  } else {
                    const next = !cueCfg.chimesEnabled;
                    sensoryCueEngine.updateConfig({ chimesEnabled: next });
                    if (next) sensoryCueEngine.playChime('crystal', { gainScale: 0.7 });
                  }
                }}
                aria-pressed={cueCfg.chimesEnabled && !masterMuted}
                className={`h-9 px-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-medium ${
                  cueCfg.chimesEnabled && !masterMuted
                    ? isDarkMode
                      ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                      : 'border-cyan-400 bg-cyan-50 text-cyan-800'
                    : idleBtnCls
                }`}
              >
                {cueCfg.chimesEnabled && !masterMuted ? <Volume2 size={13} /> : <VolumeX size={13} />}
                <span>{masterMuted ? 'Cues Muted' : `Cues ${cueCfg.chimesEnabled ? 'On' : 'Off'}`}</span>
              </button>
            </div>

            <div className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg border ${
              isDarkMode ? 'border-slate-800/90 bg-slate-900/40' : 'border-slate-200 bg-slate-50'
            }`}>
              <button
                type="button"
                onClick={() =>
                  sensoryCueEngine.updateConfig({ visualPulseEnabled: !cueCfg.visualPulseEnabled })
                }
                className={`min-h-[34px] px-1.5 inline-flex items-center gap-1 text-[11px] font-medium shrink-0 ${
                  cueCfg.visualPulseEnabled
                    ? isDarkMode ? 'text-amber-300' : 'text-amber-700'
                    : 'text-slate-500'
                }`}
                title="Toggle Peripheral Visual Halo"
              >
                <Eye size={12} />
                <span>Halo</span>
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={cueCfg.masterVolume}
                onChange={e => sensoryCueEngine.updateConfig({ masterVolume: parseFloat(e.target.value) })}
                aria-label="Master audio volume"
                className="flex-1 min-w-0 accent-amber-400 cursor-pointer"
              />
              <span className={`text-[10px] font-mono tabular-nums shrink-0 w-7 text-right ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                {Math.round(cueCfg.masterVolume * 100)}%
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                const next = !hbCfg.enabled;
                heartbeatAudioEngine.updateConfig({ enabled: next });
                if (next) heartbeatAudioEngine.previewBeat();
              }}
              aria-pressed={hbCfg.enabled}
              className={`w-full h-9 px-2.5 inline-flex items-center justify-between rounded-lg border text-xs font-medium transition-colors ${
                hbCfg.enabled
                  ? isDarkMode
                    ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                    : 'border-rose-400 bg-rose-50 text-rose-800'
                  : idleBtnCls
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <HeartPulse size={13} />
                <span>Audible Heartbeat</span>
              </span>
              <span className="font-mono text-[10px]">{hbCfg.enabled ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowHeartbeatEditor(v => !v)}
              aria-expanded={showHeartbeatEditor}
              className={`w-full h-9 px-2.5 inline-flex items-center justify-between rounded-lg border text-xs font-medium transition-colors ${
                showHeartbeatEditor
                  ? isDarkMode
                    ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                    : 'border-rose-400 bg-rose-50 text-rose-800'
                  : idleBtnCls
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal size={12} />
                <span>Heartbeat Sound Editor</span>
              </span>
              <span className={`inline-flex items-center gap-1 font-mono text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                {HEARTBEAT_PRESETS.find(p => p.id === hbCfg.preset)?.label ?? 'Custom'}
                <ChevronDown
                  size={12}
                  className={`transition-transform ${showHeartbeatEditor ? 'rotate-180' : ''}`}
                />
              </span>
            </button>

            {showHeartbeatEditor && (
              <div className={`p-2.5 rounded-lg border ${isDarkMode ? 'border-slate-800/90 bg-slate-950/60' : 'border-slate-200 bg-slate-50'}`}>
                <HeartbeatSoundEditor isDarkMode={isDarkMode} compact />
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowVoiceCustomizer(v => !v)}
              aria-expanded={showVoiceCustomizer}
              className={`w-full h-9 px-2.5 inline-flex items-center justify-between rounded-lg border text-xs font-medium transition-colors ${
                showVoiceCustomizer
                  ? isDarkMode
                    ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                    : 'border-amber-400 bg-amber-50 text-amber-800'
                  : idleBtnCls
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal size={12} />
                <span>Customize Voice</span>
              </span>
              <span className={`inline-flex items-center gap-1 font-mono text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                {cueCfg.voiceRate.toFixed(2)}×
                <ChevronDown
                  size={12}
                  className={`transition-transform ${showVoiceCustomizer ? 'rotate-180' : ''}`}
                />
              </span>
            </button>

            {showVoiceCustomizer && (
              <div className={`p-2.5 rounded-lg border ${isDarkMode ? 'border-slate-800/90 bg-slate-950/60' : 'border-slate-200 bg-slate-50'}`}>
                <VoiceCustomizerPanel isDarkMode={isDarkMode} compact />
              </div>
            )}
              </div>
            )}

            {/* Studio Tools: Day/Night, PNG, Style */}
            <div className="grid grid-cols-3 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={onToggleDayNight}
                title={themeMode === 'day' ? 'Switch to Night Mode' : 'Switch to Day Mode'}
                aria-label={themeMode === 'day' ? 'Switch to Night Mode' : 'Switch to Day Mode'}
                className={`h-9 min-h-[36px] px-2 inline-flex items-center justify-center gap-1 rounded-lg border text-[11px] font-medium ${
                  themeMode === 'day'
                    ? 'border-amber-400 bg-amber-50 text-amber-800'
                    : idleBtnCls
                }`}
              >
                {themeMode === 'day' ? <Moon size={12} /> : <Sun size={12} />}
                <span>{themeMode === 'day' ? 'Night' : 'Day'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onExportSessionPng();
                  onCloseMobile();
                }}
                className={`h-9 px-2 inline-flex items-center justify-center gap-1 rounded-lg border text-[11px] font-medium ${idleBtnCls}`}
              >
                <ImageDown size={12} />
                <span>PNG</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleStyleEditor();
                  onCloseMobile();
                }}
                className={`h-9 px-2 inline-flex items-center justify-center gap-1 rounded-lg border text-[11px] font-medium ${idleBtnCls}`}
              >
                <Sliders size={12} />
                <span>Style</span>
              </button>
            </div>

            {onOpenThemeGallery && (
              <button
                type="button"
                onClick={() => {
                  onOpenThemeGallery();
                  onCloseMobile();
                }}
                className={`w-full h-9 px-3 inline-flex items-center justify-between gap-2 rounded-lg border text-xs font-medium ${idleBtnCls}`}
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Palette size={13} style={{ color: activeTheme.accents.primary }} className="shrink-0" />
                  <span className="truncate">{`Themes (20) · ${activeTheme.name}`}</span>
                </span>
                <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
                  {activeTheme.swatch.map((hex, idx) => (
                    <span
                      key={idx}
                      className="w-2.5 h-2.5 rounded-full border border-black/15"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </span>
              </button>
            )}

            {onToggleGridMode && (
              <button
                type="button"
                onClick={onToggleGridMode}
                className={`hidden xl:inline-flex w-full h-8 px-3 items-center justify-center gap-1.5 rounded-lg border text-[11px] font-medium ${idleBtnCls}`}
              >
                {gridMode === 'bento' ? <LayoutGrid size={12} /> : <Rows3 size={12} />}
                <span>{gridMode === 'bento' ? 'Layout: 2-Column Bento' : 'Layout: 1-Column Stack'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onOpenGuide();
                onCloseMobile();
              }}
              className={`w-full h-9 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-medium ${idleBtnCls}`}
            >
              <BookOpen size={13} />
              <span>Scientific User Guide</span>
            </button>
          </div>
        </div>

        {/* 00. Consolidated Suites (11 Unified Instruments) */}
        {filteredSuites.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() =>
                setCollapsedChapters(prev => ({ ...prev, __suites: !prev.__suites }))
              }
              className={`w-full flex items-center justify-between px-1.5 py-1 text-[11px] font-semibold tracking-wide transition-colors ${
                isDarkMode ? 'text-cyan-400 hover:text-cyan-300' : 'text-cyan-700 hover:text-cyan-900'
              }`}
            >
              <span>Consolidated Suites</span>
              <span className="flex items-center gap-1 font-mono text-[10px] text-slate-500">
                {filteredSuites.length}
                {!query && collapsedChapters.__suites ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              </span>
            </button>

            {(query || !collapsedChapters.__suites) && (
              <ul className="mt-1 space-y-0.5">
                {filteredSuites.map(item => {
                  const inDeck = activeSet.has(item.id);
                  const powered = poweredModules[item.id] !== false;
                  const displayTitle =
                    (globalLens === 'INTUITIVE' && getModuleIntuitiveCopy(item.id)?.shortTitle) ||
                    item.shortTitle;
                  return (
                    <li key={item.id} className="group flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToModule(item.id);
                          onCloseMobile();
                        }}
                        className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-2 lg:py-1.5 rounded-lg text-left text-xs transition-colors ${
                          inDeck
                            ? isDarkMode
                              ? 'text-slate-100 bg-cyan-500/8 hover:bg-slate-800/70'
                              : 'text-slate-900 bg-cyan-50/70 hover:bg-slate-100'
                            : isDarkMode
                              ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/70'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                        }`}
                      >
                        <span className="break-words font-medium leading-snug">{displayTitle}</span>
                        <span className="text-[10px] font-mono shrink-0 text-slate-500">
                          {inDeck ? (
                            powered ? (
                              <span style={{ color: primaryColor }}>Active</span>
                            ) : (
                              'Off'
                            )
                          ) : (
                            <Plus size={11} className="opacity-60 group-hover:opacity-100" />
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onFocusModule(item.id);
                          onCloseMobile();
                        }}
                        className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center opacity-70 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 p-2 lg:p-1.5 rounded-md text-slate-400 hover:text-cyan-400 transition-opacity shrink-0"
                        title={`Open ${displayTitle} in Focus Theater`}
                        aria-label={`Focus ${displayTitle}`}
                      >
                        <Expand size={11} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* Explicit toggle hiding 44 legacy deep-link labs by default unless searching or expanded */}
        {!query.trim() && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowLegacyLabs(v => !v)}
              aria-expanded={showLegacyLabs}
              className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                isDarkMode
                  ? 'border-slate-800/80 bg-slate-900/40 text-slate-400 hover:text-slate-200'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>All 44 Individual Labs</span>
              <span className="flex items-center gap-1 font-mono text-[10px] text-slate-500">
                {showLegacyLabs ? 'Hide' : 'Show'}
                {showLegacyLabs ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </span>
            </button>
          </div>
        )}

        {/* 5 Editorial Chapters (All 44 Deep-Link Labs) */}
        {(Boolean(query.trim()) || showLegacyLabs) &&
          CHAPTER_META.map(chapter => {
          const items = filteredByChapter[chapter.id];
          if (items.length === 0) return null;
          const isCollapsed = !query && !!collapsedChapters[chapter.id];

          return (
            <div key={chapter.id}>
              <button
                type="button"
                onClick={() =>
                  setCollapsedChapters(prev => ({ ...prev, [chapter.id]: !prev[chapter.id] }))
                }
                className={`w-full flex items-center justify-between px-1.5 py-1 text-[11px] font-semibold tracking-wide transition-colors ${
                  isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{globalLens === 'INTUITIVE' ? chapter.intuitiveLabel : chapter.label}</span>
                <span className="flex items-center gap-1 font-mono text-[10px] text-slate-500">
                  {items.length}
                  {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                </span>
              </button>

              {!isCollapsed && (
                <ul className="mt-1 space-y-0.5">
                  {items.map(item => {
                    const parentSuite = getParentSuiteId(item.id);
                    const inDeck =
                      activeSet.has(item.id) ||
                      Boolean(parentSuite && activeSet.has(parentSuite) && suiteActiveTabs?.[parentSuite] === item.id);
                    const powered = poweredModules[item.id] !== false;
                    const isAudioHere = audioState.activeModuleId === item.id;
                    const displayTitle =
                      (globalLens === 'INTUITIVE' && getModuleIntuitiveCopy(item.id)?.shortTitle) ||
                      item.shortTitle;
                    return (
                      <li key={item.id} className="group flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onJumpToModule(item.id);
                            onCloseMobile();
                          }}
                          className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-2 lg:py-1.5 rounded-lg text-left text-xs transition-colors ${
                            inDeck
                              ? isDarkMode
                                ? 'text-slate-200 hover:bg-slate-800/70'
                                : 'text-slate-800 hover:bg-slate-100'
                              : isDarkMode
                                ? 'text-slate-500 hover:text-slate-300 hover:bg-slate-900/70'
                                : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                          }`}
                        >
                          <span className="inline-flex items-start gap-1.5 min-w-0 leading-snug">
                            {isAudioHere && <Headphones size={11} className="text-amber-400 shrink-0 mt-0.5" />}
                            <span className="break-words">{displayTitle}</span>
                          </span>
                          <span className="text-[10px] font-mono shrink-0 text-slate-500">
                            {isAudioHere ? (
                              <span className="text-amber-400">Audio</span>
                            ) : inDeck ? (
                              powered ? (
                                <span style={{ color: primaryColor }}>Active</span>
                              ) : (
                                'Off'
                              )
                            ) : (
                              <Plus size={11} className="opacity-60 group-hover:opacity-100" />
                            )}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onFocusModule(item.id);
                            onCloseMobile();
                          }}
                          className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center opacity-70 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 p-2 lg:p-1.5 rounded-md text-slate-400 hover:text-cyan-400 transition-opacity shrink-0"
                          title={`Open ${displayTitle} in Focus Theater`}
                          aria-label={`Focus ${displayTitle}`}
                        >
                          <Expand size={11} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer Summary */}
      <div className={`px-3.5 py-2.5 border-t text-[11px] font-mono text-slate-500 shrink-0 ${borderCls}`}>
        {(() => {
          const activeSuiteCount = SUITE_CATALOG.filter(s => activeSet.has(s.id)).length;
          if (activeSuiteCount > 0) {
            return `${activeSuiteCount} of ${SUITE_CATALOG.length} suites active`;
          }
          const activeLabCount = MODULE_CATALOG.filter(m => activeSet.has(m.id)).length;
          return `${activeLabCount} of ${MODULE_CATALOG.length} instruments active`;
        })()}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Rail */}
      <aside className={`hidden lg:block w-72 shrink-0 border-r sticky top-[var(--shell-header-h,58px)] h-[calc(100vh-var(--shell-header-h,58px)-58px)] ${borderCls}`}>
        {content}
      </aside>

      {/* Mobile / Tablet Slide-Over Drawer (portaled to body to escape workspace stacking context) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div className="lg:hidden fixed inset-0 z-[70] flex">
            <div className="fixed inset-0 bg-black/70" onClick={onCloseMobile} />
            <aside className={`relative z-10 w-[300px] max-w-[86vw] h-full border-r shadow-2xl ${borderCls}`}>
              {content}
            </aside>
          </div>,
          document.body
        )}
    </>
  );
};
