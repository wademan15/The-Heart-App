import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { Search, ArrowRight, Layers, Compass, Moon, Sun, Bluetooth, Play, ImageDown, MessageSquare, Volume2, Palette } from 'lucide-react';
import { CHAPTER_META, MODULE_CATALOG, SUITE_CATALOG } from '../../config/moduleCatalog';
import { HEART_THEMES, THEME_CATEGORIES } from '../../config/themes';
import { ScienceLens } from '../shared/DualLensCard';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { alienAudioEngine } from '../../services/alienAudioEngine';
import { QUICK_MIX_PRESETS } from '../alien/AlienAudioMixerPopover';
import {
  ALL_SOUND_MIX_PRESETS,
  applyPresetToConfig,
  loadCustomMixPresets
} from '../../services/soundMixPresets';
import { getModuleIntuitiveCopy } from '../../data/moduleIntuitiveCopy';
import { POPULAR_SEARCH_SUGGESTIONS, scoreEverydayMatch } from '../../services/everydaySearch';

interface CommandItem {
  id: string;
  label: string;
  sublabel: string;
  desktopHint?: string;
  category: 'Workspace' | 'Action' | 'Instrument';
  score?: number;
  onSelect: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  /** Go to a shell route such as #/lab or #/you/look. */
  onNavigate: (route: string) => void;
  onToggleCamera: () => void;
  onTogglePulseTap: () => void;
  onToggleRecordSession: () => void;
  isRecordingSession: boolean;
  onJumpToModule: (id: string) => void;
  onFocusModule: (id: string) => void;
  themeMode: 'day' | 'night';
  onToggleDayNight: () => void;
  globalLens: ScienceLens;
  onChangeGlobalLens: (lens: ScienceLens) => void;
  onConnectBluetooth: () => void;
  onToggleSim: () => void;
  onExportSessionPng: () => void;
  onSelectTheme?: (themeId: string) => void;
  onOpenThemeGallery?: () => void;
  isSimulating: boolean;
  isDarkMode: boolean;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onNavigate,
  onToggleCamera,
  onTogglePulseTap,
  onToggleRecordSession,
  isRecordingSession,
  onJumpToModule,
  onFocusModule,
  themeMode,
  onToggleDayNight,
  globalLens,
  onChangeGlobalLens,
  onConnectBluetooth,
  onToggleSim,
  onExportSessionPng,
  onSelectTheme,
  onOpenThemeGallery,
  isSimulating,
  isDarkMode
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const popup = useDialogFocus();

  // Clear and focus in the same commit that opens search. Done later (a timer or a passive effect),
  // a busy page loses the first typed keys or adds them to the last search, and phones only raise
  // the keyboard when the focus happens inside the tap.
  useLayoutEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIdx(0);
    inputRef.current?.focus();
  }, [isOpen]);

  // Escape closes search wherever the focus is. The listener exists only while search is open.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isOpen]);

  const items = useMemo<CommandItem[]>(() => {
    if (!isOpen) return [];
    const q = query.trim().toLowerCase();
    const list: CommandItem[] = [];

    const pushScored = (item: CommandItem, fields: Array<string | undefined | null>) => {
      if (!q) {
        list.push({ ...item, score: 1 });
        return;
      }
      const s = scoreEverydayMatch(q, fields);
      if (s > 0) {
        list.push({ ...item, score: s });
      }
    };

    // Destinations: the five tabs and their sections, in the same route language as the address bar
    const destinations: Array<{ route: string; label: string; sublabel: string; keywords: string }> = [
      { route: '#/home', label: 'Home', sublabel: 'Your heart right now', keywords: 'home calm sanctuary console balance wave default stress relax breath' },
      { route: '#/alien', label: 'Alien', sublabel: 'Go inside the signal: five chambers of light and sound', keywords: '3d immersion alien temple chambers zen visual sleep' },
      { route: '#/lab', label: 'Lab', sublabel: 'Every instrument, in ten suites', keywords: 'lab suites instruments science clinical frontier observatory' },
      { route: '#/lab/all', label: 'Lab: all instruments', sublabel: 'Every instrument on one page', keywords: 'all instruments everything grand unification full deck' },
      { route: '#/journey/progress', label: 'Journey: progress', sublabel: 'Sweet spot, weekly momentum and comfort band', keywords: 'journey progress trend history momentum sweet spot' },
      { route: '#/journey/sessions', label: 'Journey: sessions', sublabel: 'Every finished breath session, before and after', keywords: 'sessions journal log history practice' },
      { route: '#/journey/recordings', label: 'Journey: recordings', sublabel: 'Record, load and replay raw sessions, save a snapshot', keywords: 'record recording replay load json export png capture file' },
      { route: '#/you/sound', label: 'You: sound', sublabel: 'Sound, voice, cues, heartbeat sound and haptics', keywords: 'settings audio sound voice cues heartbeat haptics volume' },
      { route: '#/you/look', label: 'You: look', sublabel: 'Themes and appearance', keywords: 'settings themes appearance colors style look' },
      { route: '#/you/guide', label: 'You: guide', sublabel: 'How the app is organized, and the full guide', keywords: 'help guide manual how organized install offline' }
    ];
    for (const dest of destinations) {
      pushScored(
        {
          id: `go-${dest.route}`,
          label: dest.label,
          sublabel: dest.sublabel,
          category: 'Workspace',
          onSelect: () => {
            onNavigate(dest.route);
            onClose();
          }
        },
        [dest.label, dest.sublabel, dest.keywords]
      );
    }

    // Quick Actions
    const actions: Array<{ item: CommandItem; keywords: string }> = [
      {
        item: {
          id: 'act-camera',
          label: 'Use the Fingertip Camera',
          sublabel: 'Read your pulse from a fingertip over the camera lens, no strap needed',
          category: 'Action',
          onSelect: () => {
            onToggleCamera();
            onClose();
          }
        },
        keywords: 'no strap no gear without strap fingertip camera phone optical ppg signal'
      },
      {
        item: {
          id: 'act-pulse-tap',
          label: 'Use Pulse Tap',
          sublabel: 'Tap along with your pulse on Home, no gear needed',
          category: 'Action',
          onSelect: () => {
            onTogglePulseTap();
            onNavigate('#/home');
            onClose();
          }
        },
        keywords: 'no strap no gear without strap pulse tap wrist signal'
      },
      {
        item: {
          id: 'act-record',
          label: isRecordingSession ? 'Stop and Save the Raw Recording' : 'Start a Raw Recording',
          sublabel: 'Save everything your sensor sends into one file you keep',
          category: 'Action',
          onSelect: () => {
            onToggleRecordSession();
            onClose();
          }
        },
        keywords: 'record recording capture raw session save file json'
      },
      {
        item: {
          id: 'act-theme-gallery',
          label: 'Open Theme Gallery (20 Themes)',
          sublabel: 'Browse Grounding, Warmth & Love, Supernatural, and Atelier environments',
          category: 'Action',
          onSelect: () => {
            onOpenThemeGallery?.();
            onClose();
          }
        },
        keywords: 'theme themes gallery color palette day night dark light appearance style'
      },
      {
        item: {
          id: 'act-theme',
          label: themeMode === 'day' ? 'Switch to Night Mode (Dark)' : 'Switch to Day Mode (Light)',
          sublabel: themeMode === 'day' ? 'Switch to your last dark sanctuary theme' : 'Switch to your last warm daylight theme',
          category: 'Action',
          onSelect: () => {
            onToggleDayNight();
            onClose();
          }
        },
        keywords: 'dark light day night mode theme contrast brightness'
      },
      ...(globalLens !== 'INTUITIVE'
        ? [
            {
              item: {
                id: 'act-lens-intuitive',
                label: 'Switch All Cards to Intuitive Lens',
                sublabel: 'Show approachable everyday explanations & simplified cues across all 44 modules',
                category: 'Action' as const,
                onSelect: () => {
                  onChangeGlobalLens('INTUITIVE');
                  onClose();
                }
              },
              keywords: 'intuitive simple plain english beginner easy calm lens'
            }
          ]
        : []),
      ...(globalLens === 'INTUITIVE'
        ? [
            {
              item: {
                id: 'act-lens-classical',
                label: 'Switch All Cards to Empirical Lens',
                sublabel: 'Show clinical physiology, DSP math & frontier biophysics across all 44 modules',
                category: 'Action' as const,
                onSelect: () => {
                  onChangeGlobalLens('CLASSICAL');
                  onClose();
                }
              },
              keywords: 'empirical science lab clinical math equations metrics advanced lens'
            }
          ]
        : []),
      {
        item: {
          id: 'act-ble',
          label: 'Connect Polar H10 / BLE Heart Rate Strap',
          sublabel: 'Web Bluetooth 130 Hz ECG, 200 Hz ACC & RR stream',
          category: 'Action',
          onSelect: () => {
            onConnectBluetooth();
            onClose();
          }
        },
        keywords: 'connect bluetooth polar h10 h9 wahoo garmin strap sensor heart rate'
      },
      {
        item: {
          id: 'act-sim',
          label: isSimulating ? 'Pause Live ODE Demo Simulator' : 'Start Live ODE Demo Simulator',
          sublabel: 'Synthetic cardiac & aortic waveform generator for exploring without a strap',
          category: 'Action',
          onSelect: () => {
            onToggleSim();
            onClose();
          }
        },
        keywords: 'demo simulator preview no strap test synthetic pause start'
      },
      {
        item: {
          id: 'act-voice',
          label: sensoryCueEngine.getConfig().voiceEnabled ? 'Turn Voice Prompts Off' : 'Turn Voice Prompts On',
          sublabel: 'Toggle spoken eyes-closed guidance across all 44 instruments',
          category: 'Action',
          onSelect: () => {
            const next = !sensoryCueEngine.getConfig().voiceEnabled;
            sensoryCueEngine.updateConfig({ voiceEnabled: next });
            if (next) sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
            onClose();
          }
        },
        keywords: 'voice spoken prompt eyes closed audio mute silence'
      },
      {
        item: {
          id: 'act-sound-studio',
          label: alienAudioEngine.isActive() ? 'Stop Sound Studio' : 'Start Sound Studio',
          sublabel: 'Unified generative music, acoustic chimes, heartbeat & nature soundscape',
          category: 'Action',
          onSelect: () => {
            alienAudioEngine.toggle('horizon');
            onClose();
          }
        },
        keywords: 'sound studio music audio ambient chime nature ocean mute'
      },
      ...(!q
        ? QUICK_MIX_PRESETS.slice(0, 4).map((preset) => ({
            item: {
              id: `act-mix-${preset.id}`,
              label: `Sound Mix: ${preset.label}`,
              sublabel: 'Apply Sound Studio starting mix and activate audio biofeedback',
              category: 'Action' as const,
              onSelect: () => {
                alienAudioEngine.updateConfig(preset.patch);
                if (!alienAudioEngine.isActive()) alienAudioEngine.start('horizon');
                onClose();
              }
            },
            keywords: preset.label
          }))
        : []),
      {
        item: {
          id: 'act-cues',
          label: sensoryCueEngine.getConfig().chimesEnabled ? 'Turn Audio Cues Off' : 'Turn Audio Cues On',
          sublabel: 'Toggle harmonic chimes and module sonification cues globally',
          category: 'Action',
          onSelect: () => {
            const next = !sensoryCueEngine.getConfig().chimesEnabled;
            sensoryCueEngine.updateConfig({ chimesEnabled: next });
            if (next) sensoryCueEngine.playChime('crystal', { gainScale: 0.7 });
            onClose();
          }
        },
        keywords: 'chimes cues bells sound audio feedback'
      },
      {
        item: {
          id: 'act-png',
          label: 'Export Session Summary Card (PNG)',
          sublabel: 'Download a theme-matched 1200x675 session summary card',
          category: 'Action',
          onSelect: () => {
            onExportSessionPng();
            onClose();
          }
        },
        keywords: 'export download share card png image summary save report'
      }
    ];
    for (const { item, keywords } of actions) {
      pushScored(item, [item.label, item.sublabel, keywords]);
    }

    if (q) {
      for (const preset of ALL_SOUND_MIX_PRESETS) {
        pushScored(
          {
            id: `mix-preset-${preset.id}`,
            label: `Sound Mix: ${preset.label}`,
            sublabel: `${preset.category.toUpperCase()} · ${preset.subtitle}`,
            category: 'Action',
            onSelect: () => {
              alienAudioEngine.updateConfig(applyPresetToConfig(alienAudioEngine.getConfig(), preset));
              if (!alienAudioEngine.isActive()) alienAudioEngine.start('horizon');
              onClose();
            }
          },
          [preset.label, preset.subtitle, `${preset.category} ${preset.tags.join(' ')} sound mix`]
        );
      }
      for (const custom of loadCustomMixPresets()) {
        pushScored(
          {
            id: `mix-custom-${custom.id}`,
            label: `Saved Mix: ${custom.label}`,
            sublabel: 'User saved Sound Studio mix',
            category: 'Action',
            onSelect: () => {
              alienAudioEngine.updateConfig({ ...custom.config, activePresetId: custom.id });
              if (!alienAudioEngine.isActive()) alienAudioEngine.start('horizon');
              onClose();
            }
          },
          [custom.label, 'saved custom mix']
        );
      }
    }

    if (q && onSelectTheme) {
      for (const theme of HEART_THEMES) {
        const catLabel = THEME_CATEGORIES.find(c => c.id === theme.category)?.label ?? theme.category;
        pushScored(
          {
            id: `theme-${theme.id}`,
            label: `Theme: ${theme.name}`,
            sublabel: `${catLabel} · ${theme.mode === 'light' ? 'Day' : 'Night'} · ${theme.tagline}`,
            category: 'Action',
            onSelect: () => {
              onSelectTheme(theme.id);
              onClose();
            }
          },
          [theme.name, theme.tagline, `${catLabel} ${theme.mode} theme`]
        );
      }
    }

    // 11 Consolidated Suites
    for (const suite of SUITE_CATALOG) {
      const plain = getModuleIntuitiveCopy(suite.id);
      const displayLabel = (globalLens === 'INTUITIVE' && plain?.title) || suite.title;
      pushScored(
        {
          id: `suite-${suite.id}`,
          label: displayLabel,
          sublabel: 'CONSOLIDATED SUITE · Jump to suite',
          category: 'Instrument',
          onSelect: () => {
            onJumpToModule(suite.id);
            onClose();
          }
        },
        [displayLabel, `${suite.title} ${suite.shortTitle} ${plain?.shortTitle ?? ''}`, suite.keywords.join(' ')]
      );
    }

    // All 44 Instruments (deep-links directly to suite tab or standalone lab)
    for (const mod of MODULE_CATALOG) {
      const plain = getModuleIntuitiveCopy(mod.id);
      const ch = CHAPTER_META.find(c => c.id === mod.chapter);
      const chapterLabel = ch ? (globalLens === 'INTUITIVE' ? ch.intuitiveLabel : ch.label) : mod.chapter;
      const displayLabel = (globalLens === 'INTUITIVE' && plain?.title) || mod.shortTitle;
      pushScored(
        {
          id: `mod-${mod.id}`,
          label: displayLabel,
          sublabel: `${chapterLabel} · Jump to instrument`,
          desktopHint: 'Shift+Enter: Focus',
          category: 'Instrument',
          onSelect: () => {
            onJumpToModule(mod.id);
            onClose();
          }
        },
        [displayLabel, `${mod.title} ${mod.shortTitle} ${plain?.title ?? ''} ${plain?.shortTitle ?? ''}`, `${chapterLabel} ${mod.keywords.join(' ')}`]
      );
    }

    if (q) {
      list.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    }

    return list.slice(0, 18);
  }, [
    isOpen,
    query,
    themeMode,
    globalLens,
    isSimulating,
    onNavigate,
    onToggleCamera,
    onTogglePulseTap,
    onToggleRecordSession,
    isRecordingSession,
    onJumpToModule,
    onToggleDayNight,
    onChangeGlobalLens,
    onConnectBluetooth,
    onToggleSim,
    onExportSessionPng,
    onSelectTheme,
    onOpenThemeGallery,
    onClose
  ]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx(i => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx(i => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[selectedIdx]) {
      e.preventDefault();
      const chosen = items[selectedIdx];
      if (e.shiftKey && chosen.id.startsWith('mod-')) {
        onFocusModule(chosen.id.replace('mod-', ''));
        onClose();
      } else {
        chosen.onSelect();
      }
    }
  };

  return (
    <div
      data-heart-chrome="true"
      className="fixed inset-0 z-[120] flex items-start justify-center pt-[6vh] sm:pt-[12vh] px-3 sm:px-4 bg-black/75"
      onClick={onClose}
      ref={popup}
      role="dialog"
      aria-modal="true"
      aria-label="Search"
    >
      <div
        className={`w-full max-w-xl rounded-xl border shadow-2xl overflow-hidden backdrop-blur-xl heart-card-elevated ${
          isDarkMode
            ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.92)] border-[rgb(var(--ht-border-rgb)/0.8)] text-slate-100'
            : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.8)] text-slate-900'
        }`}
        onClick={e => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className={`flex items-center gap-3 px-3.5 sm:px-4 py-3 border-b ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
          <Search size={16} className="text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search breathe, stress, 3D heart, no strap, export..."
            className="flex-1 min-w-0 bg-transparent text-sm focus:outline-none placeholder:text-slate-500"
          />
          <kbd className="hidden sm:inline-block text-[10px] font-mono text-slate-500 shrink-0">ESC</kbd>
          <button
            type="button"
            onClick={onClose}
            className={`sm:hidden min-h-[34px] px-2.5 rounded-lg border text-xs font-medium shrink-0 ${
              isDarkMode ? 'border-slate-700 text-slate-200' : 'border-slate-300 text-slate-700'
            }`}
          >
            Close
          </button>
        </div>

        <div className="max-h-[62vh] sm:max-h-[56vh] overflow-y-auto p-2 space-y-0.5">
          {items.length === 0 ? (
            <div className="py-7 px-3 text-center space-y-3">
              <div className={`text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                No exact match — try one of these starting points:
              </div>
              <div className="flex flex-wrap justify-center gap-1.5">
                {POPULAR_SEARCH_SUGGESTIONS.map(sug => (
                  <button
                    key={sug.label}
                    type="button"
                    onClick={() => {
                      setQuery(sug.query);
                      inputRef.current?.focus();
                    }}
                    className={`min-h-[34px] px-3 rounded-full border text-xs font-medium transition-colors ${
                      isDarkMode
                        ? 'border-cyan-500/40 bg-cyan-500/12 text-cyan-200 hover:bg-cyan-500/20'
                        : 'border-cyan-500/50 bg-cyan-50 text-cyan-900 hover:bg-cyan-100'
                    }`}
                  >
                    {sug.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === selectedIdx;
              const Icon =
                item.category === 'Workspace'
                  ? Layers
                  : item.id === 'act-theme-gallery' || item.id.startsWith('theme-')
                    ? Palette
                    : item.id === 'act-theme'
                    ? themeMode === 'day' ? Moon : Sun
                    : item.id === 'act-ble'
                        ? Bluetooth
                        : item.id === 'act-sim'
                          ? Play
                          : item.id === 'act-voice'
                            ? MessageSquare
                            : item.id === 'act-cues'
                              ? Volume2
                              : item.id === 'act-png'
                                ? ImageDown
                                : Compass;

              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={item.onSelect}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${
                    selected
                      ? isDarkMode
                        ? 'bg-slate-800/90 text-white'
                        : 'bg-slate-100 text-slate-950'
                      : isDarkMode
                        ? 'text-slate-300 hover:bg-slate-900'
                        : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon size={14} className={selected ? 'text-cyan-700 dark:text-cyan-400 shrink-0' : 'text-slate-500 shrink-0'} />
                    <div className="min-w-0">
                      <div className="text-xs font-medium leading-snug break-words">{item.label}</div>
                      <div className="text-[11px] font-mono text-slate-500 leading-snug break-words">
                        {item.sublabel}
                        {item.desktopHint && (
                          <span className="hidden sm:inline">{` (${item.desktopHint})`}</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[10px] font-mono text-slate-500">
                    <span>{item.category}</span>
                    {selected && <ArrowRight size={12} className="text-cyan-700 dark:text-cyan-400" />}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
