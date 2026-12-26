import React, { useEffect, useState } from 'react';
import {
  Bluetooth,
  BookOpen,
  Camera,
  ChevronDown,
  Hand,
  HeartPulse,
  MessageSquare,
  Moon,
  Palette,
  Play,
  Sliders,
  Square,
  Sun,
  Unplug,
  Vibrate,
  Volume2,
  VolumeX
} from 'lucide-react';
import { HEART_THEMES } from '../../config/themes';
import { useMasterMute } from '../../hooks/useSettled';
import { sensoryCueEngine, type SensoryCueConfig } from '../../services/sensoryCueEngine';
import { heartbeatAudioEngine, type HeartbeatSoundConfig } from '../../services/heartbeatAudioEngine';
import { VoiceCustomizerPanel } from '../shared/VoiceCustomizerPanel';
import { HeartbeatSoundEditor } from '../shared/HeartbeatSoundEditor';
import { ModuleAudioPopover } from '../shared/ModuleAudioPopover';
import type { ScienceLens } from '../shared/DualLensCard';
import type { SimPreset } from '../../types';

export type YouSubTab = 'appearance' | 'devices' | 'guide';

const SIM_OPTIONS: { id: SimPreset; label: string }[] = [
  { id: 'RESONANCE_FLOW', label: 'Calm Flow (Resonance)' },
  { id: 'SYMPATHETIC_SURGE', label: 'High Alert (Sympathetic)' },
  { id: 'VAGAL_RECOVERY', label: 'Deep Unwind (Recovery)' },
  { id: 'DEEP_SYNTROPY', label: 'Steady Sync (Syntropy)' },
  { id: 'DONG_CHIRP_BENCHMARK', label: 'Rising Pace (Chirp)' },
  { id: 'PVC_ECTOPIC_STRESS', label: 'Skip Beat Test (PVC)' }
];

interface YouHubViewProps {
  themeMode: 'day' | 'night';
  onToggleDayNight: () => void;
  activeThemeId: string;
  onSelectTheme: (themeId: string) => void;
  onOpenThemeGallery: () => void;
  onOpenStyleEditor: () => void;
  globalLens: ScienceLens;
  onChangeGlobalLens: (lens: ScienceLens) => void;
  isConnected: boolean;
  isConnecting: boolean;
  onConnectBluetooth: () => void;
  onDisconnect: () => void;
  isCameraActive: boolean;
  onToggleCamera: () => void;
  isPulseTapMode: boolean;
  onTogglePulseTap: () => void;
  isSimulating: boolean;
  simPreset: SimPreset;
  onSelectSimPreset: (preset: SimPreset) => void;
  onToggleSim: () => void;
  palmHapticsEnabled: boolean;
  onTogglePalmHaptics: () => void;
  onOpenGuide: () => void;
  primaryColor: string;
  isDarkMode: boolean;
}

export const YouHubView: React.FC<YouHubViewProps> = ({
  themeMode,
  onToggleDayNight,
  activeThemeId,
  onSelectTheme,
  onOpenThemeGallery,
  onOpenStyleEditor,
  globalLens,
  onChangeGlobalLens,
  isConnected,
  isConnecting,
  onConnectBluetooth,
  onDisconnect,
  isCameraActive,
  onToggleCamera,
  isPulseTapMode,
  onTogglePulseTap,
  isSimulating,
  simPreset,
  onSelectSimPreset,
  onToggleSim,
  palmHapticsEnabled,
  onTogglePalmHaptics,
  onOpenGuide,
  primaryColor,
  isDarkMode
}) => {
  const [subTab, setSubTab] = useState<YouSubTab>('appearance');
  const [masterMuted, setMasterMuted] = useMasterMute();
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [hbCfg, setHbCfg] = useState<HeartbeatSoundConfig>(() => heartbeatAudioEngine.getConfig());
  const [showVoice, setShowVoice] = useState(false);
  const [showHeartbeat, setShowHeartbeat] = useState(false);

  useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);
  useEffect(() => heartbeatAudioEngine.subscribe(setHbCfg), []);

  const cardCls = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.80)]';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const btnCls = isDarkMode
    ? 'border-slate-800 bg-slate-900/75 text-slate-300 hover:text-white hover:border-slate-700'
    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300';

  return (
    <div className="max-w-[980px] w-full mx-auto space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={`text-xl sm:text-2xl font-bold tracking-tight ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
            You
          </h1>
          <p className={`text-xs mt-0.5 ${mutedCls}`}>
            Themes, sensors, audio preferences, and guide
          </p>
        </div>

        <div
          className={`inline-flex items-center p-0.5 rounded-lg border ${
            isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}
        >
          {(
            [
              ['appearance', 'Appearance'],
              ['devices', 'Audio & Devices'],
              ['guide', 'Guide']
            ] as [YouSubTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                subTab === id
                  ? isDarkMode
                    ? 'bg-slate-800 text-cyan-200'
                    : 'bg-white text-slate-900 shadow-sm'
                  : mutedCls
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'appearance' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${cardCls}`}>
              <div>
                <div className="text-sm font-semibold">Mode</div>
                <div className={`text-xs ${mutedCls}`}>
                  {themeMode === 'day' ? 'Day Mode active' : 'Night Mode active'}
                </div>
              </div>
              <button
                type="button"
                onClick={onToggleDayNight}
                className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${btnCls}`}
              >
                {themeMode === 'day' ? <Moon size={13} /> : <Sun size={13} />}
                <span>{themeMode === 'day' ? 'Switch to Night' : 'Switch to Day'}</span>
              </button>
            </div>

            <div className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${cardCls}`}>
              <div>
                <div className="text-sm font-semibold">Default Lens</div>
                <div className={`text-xs ${mutedCls}`}>
                  {globalLens === 'INTUITIVE' ? 'Plain-language visuals' : 'Technical metrics & equations'}
                </div>
              </div>
              <div className={`inline-flex p-0.5 rounded-lg border ${isDarkMode ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-100'}`}>
                <button
                  type="button"
                  onClick={() => onChangeGlobalLens('INTUITIVE')}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-medium ${
                    globalLens === 'INTUITIVE'
                      ? isDarkMode
                        ? 'bg-slate-800 text-emerald-300'
                        : 'bg-white text-emerald-700 shadow-sm'
                      : mutedCls
                  }`}
                >
                  Intuitive
                </button>
                <button
                  type="button"
                  onClick={() => onChangeGlobalLens('CLASSICAL')}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-medium ${
                    globalLens !== 'INTUITIVE'
                      ? isDarkMode
                        ? 'bg-slate-800 text-cyan-300'
                        : 'bg-white text-slate-900 shadow-sm'
                      : mutedCls
                  }`}
                >
                  Empirical
                </button>
              </div>
            </div>
          </div>

          <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palette size={15} style={{ color: primaryColor }} />
                <span className="text-sm font-semibold">{`Themes (${HEART_THEMES.length})`}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenThemeGallery}
                  className={`h-8 px-2.5 rounded-lg border text-xs font-medium ${btnCls}`}
                >
                  Full Gallery
                </button>
                <button
                  type="button"
                  onClick={onOpenStyleEditor}
                  className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${btnCls}`}
                >
                  <Sliders size={12} />
                  <span>Fine-Tune</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2">
              {HEART_THEMES.map(t => {
                const selected = activeThemeId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelectTheme(t.id)}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      selected
                        ? isDarkMode
                          ? 'border-cyan-400/70 bg-cyan-500/12'
                          : 'border-cyan-600 bg-cyan-50'
                        : isDarkMode
                          ? 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                          : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-1 mb-1.5">
                      {t.swatch.slice(0, 3).map((hex, i) => (
                        <span
                          key={i}
                          className="h-2.5 w-2.5 rounded-full border border-black/15"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                      <span className="ml-auto text-[9px] uppercase text-slate-500">
                        {t.mode === 'dark' ? 'N' : 'D'}
                      </span>
                    </div>
                    <div className="text-[11px] font-medium truncate">{t.name}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {subTab === 'devices' && (
        <div className="space-y-3">
          <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
            <div className="text-sm font-semibold">Signal Sources</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={isConnected ? onDisconnect : onConnectBluetooth}
                className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                  isConnected
                    ? isDarkMode
                      ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                      : 'border-rose-300 bg-rose-50 text-rose-700'
                    : btnCls
                }`}
              >
                {isConnected ? <Unplug size={13} /> : <Bluetooth size={13} />}
                <span>{isConnected ? 'Disconnect H10' : isConnecting ? 'Connecting...' : 'Polar H10'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleCamera}
                aria-pressed={isCameraActive}
                className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                  isCameraActive
                    ? isDarkMode
                      ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                    : btnCls
                }`}
              >
                <Camera size={13} />
                <span>{isCameraActive ? 'Camera Active' : 'Fingertip Camera'}</span>
              </button>

              <button
                type="button"
                onClick={onTogglePulseTap}
                aria-pressed={isPulseTapMode}
                className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                  isPulseTapMode
                    ? isDarkMode
                      ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                    : btnCls
                }`}
              >
                <Hand size={13} />
                <span>{isPulseTapMode ? 'Pulse Tap On' : 'Pulse Tap'}</span>
              </button>
            </div>

            {!isConnected && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onToggleSim}
                  className={`h-9 px-3 rounded-lg border text-xs font-mono inline-flex items-center gap-1.5 ${
                    isSimulating
                      ? isDarkMode
                        ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300'
                        : 'border-emerald-400 bg-emerald-50 text-emerald-800'
                      : btnCls
                  }`}
                >
                  {isSimulating ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
                  <span>{isSimulating ? 'Pause Demo' : 'Start Demo'}</span>
                </button>
                <select
                  aria-label="Demo physiological state"
                  value={simPreset}
                  onChange={e => onSelectSimPreset(e.target.value as SimPreset)}
                  className={`h-9 px-2.5 rounded-lg border text-xs font-mono flex-1 min-w-[200px] ${
                    isDarkMode
                      ? 'bg-slate-900 border-slate-800 text-cyan-300'
                      : 'bg-white border-slate-300 text-slate-800'
                  }`}
                >
                  {SIM_OPTIONS.map(o => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">Audio, Voice &amp; Haptics</div>
              <ModuleAudioPopover
                mode="sound_studio"
                isDarkMode={isDarkMode}
                globalLens={globalLens}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setMasterMuted(!masterMuted)}
                aria-pressed={masterMuted}
                className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-between ${
                  masterMuted
                    ? isDarkMode
                      ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                      : 'border-rose-400 bg-rose-50 text-rose-700'
                    : btnCls
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {masterMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  <span>Master Audio</span>
                </span>
                <span className="font-mono text-[10px]">{masterMuted ? 'MUTED' : 'LIVE'}</span>
              </button>

              <button
                type="button"
                onClick={onTogglePalmHaptics}
                aria-pressed={palmHapticsEnabled}
                className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-between ${
                  palmHapticsEnabled
                    ? isDarkMode
                      ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                      : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                    : btnCls
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Vibrate size={13} />
                  <span>Palm Haptics</span>
                </span>
                <span className="font-mono text-[10px]">{palmHapticsEnabled ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !hbCfg.enabled;
                  heartbeatAudioEngine.updateConfig({ enabled: next });
                  if (next) heartbeatAudioEngine.previewBeat();
                }}
                aria-pressed={hbCfg.enabled}
                className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-between ${
                  hbCfg.enabled
                    ? isDarkMode
                      ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                      : 'border-rose-400 bg-rose-50 text-rose-700'
                    : btnCls
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <HeartPulse size={13} />
                  <span>Heartbeat Audio</span>
                </span>
                <span className="font-mono text-[10px]">{hbCfg.enabled ? 'ON' : 'OFF'}</span>
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowVoice(v => !v)}
                className={`w-full h-9 px-3 rounded-lg border text-xs font-medium flex items-center justify-between ${btnCls}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <MessageSquare size={13} />
                  <span>{`Voice Guidance (${cueCfg.voiceEnabled ? 'On' : 'Off'})`}</span>
                </span>
                <ChevronDown size={13} className={`transition-transform ${showVoice ? 'rotate-180' : ''}`} />
              </button>
              {showVoice && (
                <div className={`p-3 rounded-xl border ${isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50'}`}>
                  <VoiceCustomizerPanel isDarkMode={isDarkMode} showEnableToggle compact />
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowHeartbeat(v => !v)}
                className={`w-full h-9 px-3 rounded-lg border text-xs font-medium flex items-center justify-between ${btnCls}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <HeartPulse size={13} />
                  <span>Heartbeat Sound Editor</span>
                </span>
                <ChevronDown size={13} className={`transition-transform ${showHeartbeat ? 'rotate-180' : ''}`} />
              </button>
              {showHeartbeat && (
                <div className={`p-3 rounded-xl border ${isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50'}`}>
                  <HeartbeatSoundEditor isDarkMode={isDarkMode} compact />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'guide' && (
        <div className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${cardCls}`}>
          <div className="text-sm font-semibold">How The HeART App Is Organized</div>
          <ul className={`space-y-2 text-xs leading-relaxed ${mutedCls}`}>
            <li>
              <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>Header Breath Pacer:</strong>{' '}
              Tap the left side to start or pause guided breathing anywhere. Tap the chevron to open the full Breath Pacer Studio (patterns, timing sliders, timer, noise colors, bell, voice, and Sweet Spot Finder).
            </li>
            <li>
              <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>Home:</strong>{' '}
              Focused Heart &amp; Breath Wave and Overall Balance dial. Switch to Empirical in the header to reveal live spectrum and autonomic drive cards below.
            </li>
            <li>
              <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>Alien:</strong>{' '}
              Full-bleed visual and acoustic immersion across 5 chambers. Exiting returns to the tab you came from.
            </li>
            <li>
              <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>Lab:</strong>{' '}
              All 11 Consolidated Suites and 44 live instruments grouped together, each with its own per-module Audio control.
            </li>
            <li>
              <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>Journey &amp; You:</strong>{' '}
              Track momentum, sweet-spot rate, session history, raw .json capture/replay, themes, sensors, and audio settings.
            </li>
          </ul>
          <button
            type="button"
            onClick={onOpenGuide}
            className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${btnCls}`}
          >
            <BookOpen size={13} />
            <span>Open Full Scientific User Guide</span>
          </button>
        </div>
      )}
    </div>
  );
};
