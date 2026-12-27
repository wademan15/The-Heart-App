import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  HeartPulse,
  MessageSquare,
  Palette,
  Sliders,
  Vibrate,
  VolumeX
} from 'lucide-react';
import { HEART_THEMES } from '../../config/themes';
import { LAB_INSTRUMENT_COUNT, LAB_SUITE_COUNT } from '../../config/instrumentMap';
import { useMasterMute } from '../../hooks/useSettled';
import { sensoryCueEngine, type SensoryCueConfig } from '../../services/sensoryCueEngine';
import { heartbeatAudioEngine, type HeartbeatSoundConfig } from '../../services/heartbeatAudioEngine';
import { VoiceCustomizerPanel } from '../shared/VoiceCustomizerPanel';
import { HeartbeatSoundEditor } from '../shared/HeartbeatSoundEditor';
import { ModuleAudioPopover } from '../shared/ModuleAudioPopover';
import { InstallAppCard } from '../shared/InstallAppCard';
import { TrainingCueToggle } from '../shared/TrainingCueToggle';
import type { ScienceLens } from '../shared/DualLensCard';
import { CalmMotionToggle } from '../shared/CalmMotionToggle';

/**
 * You answers one question: how do I set this up my way?
 *  - Sound: the one home for sound, voice, cues, heartbeat sound and haptics.
 *  - Look: the one home for themes and appearance.
 *  - Guide: how the app is organized, and the full guide.
 * Signal sources live in the header's Signal menu. Lens, day or night and mute live in the header.
 */
export type YouSubTab = 'sound' | 'look' | 'guide';

export const YOU_SECTIONS: { id: YouSubTab; label: string }[] = [
  { id: 'sound', label: 'Sound' },
  { id: 'look', label: 'Look' },
  { id: 'guide', label: 'Guide' }
];

interface YouHubViewProps {
  section: YouSubTab;
  onChangeSection: (section: YouSubTab) => void;
  activeThemeId: string;
  onSelectTheme: (themeId: string) => void;
  onOpenThemeGallery: () => void;
  onToggleStyleEditor: () => void;
  globalLens: ScienceLens;
  palmHapticsEnabled: boolean;
  onTogglePalmHaptics: () => void;
  onOpenGuide: () => void;
  primaryColor: string;
  isDarkMode: boolean;
}

export const YouHubView: React.FC<YouHubViewProps> = ({
  section,
  onChangeSection,
  activeThemeId,
  onSelectTheme,
  onOpenThemeGallery,
  onToggleStyleEditor,
  globalLens,
  palmHapticsEnabled,
  onTogglePalmHaptics,
  onOpenGuide,
  primaryColor,
  isDarkMode
}) => {
  const [masterMuted] = useMasterMute();
  const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [hbCfg, setHbCfg] = useState<HeartbeatSoundConfig>(() => heartbeatAudioEngine.getConfig());
  // Yours first, then the first few; the gallery holds them all
  const upFrontThemes = [
    ...HEART_THEMES.filter(t => t.id === activeThemeId),
    ...HEART_THEMES.filter(t => t.id !== activeThemeId)
  ].slice(0, 6);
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
            Set it up your way: sound, look and guide.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="You sections"
          className={`inline-flex items-center p-0.5 rounded-lg border ${
            isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}
        >
          {YOU_SECTIONS.map(opt => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={section === opt.id}
              onClick={() => onChangeSection(opt.id)}
              className={`h-10 sm:h-8 px-3.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                section === opt.id
                  ? isDarkMode
                    ? 'bg-slate-800 text-cyan-200'
                    : 'bg-white text-slate-900 shadow-sm'
                  : mutedCls
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {section === 'look' && (
        <div className="space-y-3">
          <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardCls}`}>
            <div className="min-w-0 flex-1 basis-56">
              <div className="text-sm font-semibold">Motion</div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Calm Motion holds pulses, drifting cameras and particles still. Live traces and the breathing guide keep
                moving. Until you choose here, it follows your device's Reduce Motion setting.
              </p>
            </div>
            <CalmMotionToggle isDarkMode={isDarkMode} />
          </div>
          <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palette size={15} style={{ color: primaryColor }} />
                <span className="text-sm font-semibold">Theme</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenThemeGallery}
                  className={`h-8 px-2.5 rounded-lg border text-xs font-medium ${btnCls}`}
                >
                  {`All ${HEART_THEMES.length} themes`}
                </button>
                <button
                  type="button"
                  onClick={onToggleStyleEditor}
                  className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${btnCls}`}
                >
                  <Sliders size={12} />
                  <span>Fine-Tune</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {upFrontThemes.map(t => {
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
                      <span className="ml-auto text-[10px] text-slate-500">{t.mode === 'dark' ? 'Night' : 'Day'}</span>
                    </div>
                    <div className="text-[11px] font-medium truncate">{t.name}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {section === 'sound' && (
        <div className="space-y-3">
          <div className={`rounded-2xl border p-4 space-y-3 ${cardCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">Sound, Voice &amp; Haptics</div>
              <ModuleAudioPopover
                mode="sound_studio"
                isDarkMode={isDarkMode}
                globalLens={globalLens}
              />
            </div>

            {masterMuted && (
              <p className={`text-xs inline-flex items-center gap-1.5 ${mutedCls}`}>
                <VolumeX size={13} className="shrink-0" />
                <span>All sound is muted right now. The speaker button in the header turns it back on.</span>
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                <span className="text-[10px]">{palmHapticsEnabled ? 'ON' : 'OFF'}</span>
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
                <span className="text-[10px]">{hbCfg.enabled ? 'ON' : 'OFF'}</span>
              </button>

              <TrainingCueToggle isDarkMode={isDarkMode} />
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

      {section === 'guide' && (
        <div className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${cardCls}`}>
          <div className="text-sm font-semibold">How the app is organized</div>
          <p className={`text-xs leading-relaxed ${mutedCls}`}>
            Every control has one home. Five tabs, each answering one question.
          </p>
          <ul className={`space-y-2 text-xs leading-relaxed ${mutedCls}`}>
            <li>
              <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>Home: my heart right now.</strong>{' '}
              The Heart &amp; Breath Wave and the Overall Balance dial.
            </li>
            <li>
              <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>Alien: go inside it.</strong>{' '}
              Five chambers of light and sound driven by your heartbeat. Leaving returns you to the tab you came from.
            </li>
            <li>
              <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>Lab: every instrument.</strong>{' '}
              {`${LAB_INSTRUMENT_COUNT} instruments in ${LAB_SUITE_COUNT} suites. The button at the top left opens the map of all of them.`}
            </li>
            <li>
              <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>Journey: how I change.</strong>{' '}
              Progress over time, every finished breath session, and raw recordings you can save and replay.
            </li>
            <li>
              <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>You: set it up my way.</strong>{' '}
              Sound, look and this guide.
            </li>
            <li>
              <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>Always at the top.</strong>{' '}
              The breath pacer, your live heart rate, the Signal menu that chooses where your heartbeat comes from, plain or scientific wording, day or night, and mute.
            </li>
          </ul>
          <p className={`text-xs leading-relaxed ${mutedCls}`}>
            The training score was checked on{' '}
            <a
              href="https://doi.org/10.5281/zenodo.23820925"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2"
            >
              208 public recordings
            </a>{' '}
            of 35 people breathing with a guide.
          </p>
          <button
            type="button"
            onClick={onOpenGuide}
            className={`h-10 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${btnCls}`}
          >
            <BookOpen size={13} />
            <span>Open the full guide</span>
          </button>
        </div>
      )}

      <InstallAppCard />
    </div>
  );
};
