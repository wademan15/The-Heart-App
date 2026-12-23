import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, ArrowRight, Layers, Compass, Moon, Sun, Bluetooth, Play, ImageDown, MessageSquare, Volume2, Palette } from 'lucide-react';
import { CHAPTER_META, MODULE_CATALOG, SUITE_CATALOG, WORKSPACE_PRESETS } from '../../config/moduleCatalog';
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

interface CommandItem {
  id: string;
  label: string;
  sublabel: string;
  category: 'Workspace' | 'Action' | 'Instrument';
  onSelect: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectWorkspace: (id: string) => void;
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
  onSelectWorkspace,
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

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const items = useMemo<CommandItem[]>(() => {
    if (!isOpen) return [];
    const q = query.trim().toLowerCase();
    const list: CommandItem[] = [];

    // Workspaces
    for (const ws of WORKSPACE_PRESETS) {
      if (!q || ws.name.toLowerCase().includes(q) || ws.description.toLowerCase().includes(q)) {
        list.push({
          id: `ws-${ws.id}`,
          label: ws.name,
          sublabel: `${ws.modules.length} instruments · Switch workspace`,
          category: 'Workspace',
          onSelect: () => {
            onSelectWorkspace(ws.id);
            onClose();
          }
        });
      }
    }

    // Quick Actions
    const actions: CommandItem[] = [
      {
        id: 'act-theme-gallery',
        label: 'Open Theme Gallery (20 Themes)',
        sublabel: 'Browse Grounding, Warmth & Love, Supernatural, and Atelier environments',
        category: 'Action',
        onSelect: () => {
          onOpenThemeGallery?.();
          onClose();
        }
      },
      {
        id: 'act-theme',
        label: themeMode === 'day' ? 'Switch to Night Mode (Dark)' : 'Switch to Day Mode (Light)',
        sublabel: themeMode === 'day' ? 'Switch to your last dark sanctuary theme' : 'Switch to your last warm daylight theme',
        category: 'Action',
        onSelect: () => {
          onToggleDayNight();
          onClose();
        }
      },
      ...(globalLens !== 'INTUITIVE'
        ? [
            {
              id: 'act-lens-intuitive',
              label: 'Switch All Cards to Intuitive Lens',
              sublabel: 'Show approachable everyday explanations & simplified cues across all 44 modules',
              category: 'Action' as const,
              onSelect: () => {
                onChangeGlobalLens('INTUITIVE');
                onClose();
              }
            }
          ]
        : []),
      ...(globalLens === 'INTUITIVE'
        ? [
            {
              id: 'act-lens-classical',
              label: 'Switch All Cards to Empirical Lens',
              sublabel: 'Show clinical physiology, DSP math & frontier biophysics across all 44 modules',
              category: 'Action' as const,
              onSelect: () => {
                onChangeGlobalLens('CLASSICAL');
                onClose();
              }
            }
          ]
        : []),
      {
        id: 'act-ble',
        label: 'Connect Polar H10 / BLE Heart Rate Strap',
        sublabel: 'Web Bluetooth 130 Hz ECG, 200 Hz ACC & RR stream',
        category: 'Action',
        onSelect: () => {
          onConnectBluetooth();
          onClose();
        }
      },
      {
        id: 'act-sim',
        label: isSimulating ? 'Pause Live ODE Demo Simulator' : 'Start Live ODE Demo Simulator',
        sublabel: 'McSharry-Clifford synthetic cardiac & aortic waveform generator',
        category: 'Action',
        onSelect: () => {
          onToggleSim();
          onClose();
        }
      },
      {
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
      {
        id: 'act-sound-studio',
        label: alienAudioEngine.isActive() ? 'Stop Sound Studio' : 'Start Sound Studio',
        sublabel: 'Unified generative music, CC0 acoustic chimes, heartbeat & nature soundscape',
        category: 'Action',
        onSelect: () => {
          alienAudioEngine.toggle('horizon');
          onClose();
        }
      },
      ...(!q
        ? QUICK_MIX_PRESETS.slice(0, 4).map((preset) => ({
            id: `act-mix-${preset.id}`,
            label: `Sound Mix: ${preset.label}`,
            sublabel: 'Apply Sound Studio starting mix and activate audio biofeedback',
            category: 'Action' as const,
            onSelect: () => {
              alienAudioEngine.updateConfig(preset.patch);
              if (!alienAudioEngine.isActive()) alienAudioEngine.start('horizon');
              onClose();
            }
          }))
        : []),
      {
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
      {
        id: 'act-png',
        label: 'Export Session Summary Card (PNG)',
        sublabel: 'Download a 1200×675 Obsidian cardiac coherence report card',
        category: 'Action',
        onSelect: () => {
          onExportSessionPng();
          onClose();
        }
      }
    ];
    for (const act of actions) {
      if (!q || act.label.toLowerCase().includes(q) || act.sublabel.toLowerCase().includes(q)) {
        list.push(act);
      }
    }

    if (q) {
      for (const preset of ALL_SOUND_MIX_PRESETS) {
        const hay = `${preset.label} ${preset.subtitle} ${preset.category} ${preset.tags.join(' ')}`.toLowerCase();
        if (hay.includes(q)) {
          list.push({
            id: `mix-preset-${preset.id}`,
            label: `Sound Mix: ${preset.label}`,
            sublabel: `${preset.category.toUpperCase()} · ${preset.subtitle}`,
            category: 'Action',
            onSelect: () => {
              alienAudioEngine.updateConfig(applyPresetToConfig(alienAudioEngine.getConfig(), preset));
              if (!alienAudioEngine.isActive()) alienAudioEngine.start('horizon');
              onClose();
            }
          });
        }
      }
      for (const custom of loadCustomMixPresets()) {
        if (custom.label.toLowerCase().includes(q) || 'saved custom mix'.includes(q)) {
          list.push({
            id: `mix-custom-${custom.id}`,
            label: `Saved Mix: ${custom.label}`,
            sublabel: 'User saved Sound Studio mix',
            category: 'Action',
            onSelect: () => {
              alienAudioEngine.updateConfig({ ...custom.config, activePresetId: custom.id });
              if (!alienAudioEngine.isActive()) alienAudioEngine.start('horizon');
              onClose();
            }
          });
        }
      }
    }

    if (q && onSelectTheme) {
      for (const theme of HEART_THEMES) {
        const catLabel = THEME_CATEGORIES.find(c => c.id === theme.category)?.label ?? theme.category;
        const hay = `${theme.name} ${theme.tagline} ${catLabel} ${theme.mode} theme`.toLowerCase();
        if (hay.includes(q)) {
          list.push({
            id: `theme-${theme.id}`,
            label: `Theme: ${theme.name}`,
            sublabel: `${catLabel} · ${theme.mode === 'light' ? 'Day' : 'Night'} · ${theme.tagline}`,
            category: 'Action',
            onSelect: () => {
              onSelectTheme(theme.id);
              onClose();
            }
          });
        }
      }
    }

    // 11 Consolidated Suites
    for (const suite of SUITE_CATALOG) {
      const plain = getModuleIntuitiveCopy(suite.id);
      if (
        !q ||
        suite.title.toLowerCase().includes(q) ||
        suite.shortTitle.toLowerCase().includes(q) ||
        (plain?.title.toLowerCase().includes(q) ?? false) ||
        (plain?.shortTitle.toLowerCase().includes(q) ?? false) ||
        suite.keywords.some(k => k.includes(q))
      ) {
        list.push({
          id: `suite-${suite.id}`,
          label: (globalLens === 'INTUITIVE' && plain?.title) || suite.title,
          sublabel: `CONSOLIDATED SUITE · Jump to suite`,
          category: 'Instrument',
          onSelect: () => {
            onJumpToModule(suite.id);
            onClose();
          }
        });
      }
    }

    // All 44 Instruments (deep-links directly to suite tab or standalone lab)
    for (const mod of MODULE_CATALOG) {
      const plain = getModuleIntuitiveCopy(mod.id);
      const ch = CHAPTER_META.find(c => c.id === mod.chapter);
      const chapterLabel = ch ? (globalLens === 'INTUITIVE' ? ch.intuitiveLabel : ch.label) : mod.chapter;
      if (
        !q ||
        mod.title.toLowerCase().includes(q) ||
        (plain?.title.toLowerCase().includes(q) ?? false) ||
        (plain?.shortTitle.toLowerCase().includes(q) ?? false) ||
        mod.shortTitle.toLowerCase().includes(q) ||
        mod.keywords.some(k => k.includes(q))
      ) {
        list.push({
          id: `mod-${mod.id}`,
          label: (globalLens === 'INTUITIVE' && plain?.title) || mod.shortTitle,
          sublabel: `${chapterLabel} · Jump to instrument (Shift+Enter for Focus Theater)`,
          category: 'Instrument',
          onSelect: () => {
            onJumpToModule(mod.id);
            onClose();
          }
        });
      }
    }

    return list.slice(0, 18);
  }, [
    isOpen,
    query,
    themeMode,
    globalLens,
    isSimulating,
    onSelectWorkspace,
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
            placeholder="Jump to 44 instruments, workspaces, or commands..."
            className="flex-1 min-w-0 bg-transparent text-sm focus:outline-none placeholder:text-slate-500"
          />
          <kbd className="text-[10px] font-mono text-slate-500 shrink-0">ESC</kbd>
        </div>

        <div className="max-h-[62vh] sm:max-h-[56vh] overflow-y-auto p-2 space-y-0.5">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs font-mono text-slate-500">
              No matching instruments or commands.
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
                    <Icon size={14} className={selected ? 'text-cyan-400 shrink-0' : 'text-slate-500 shrink-0'} />
                    <div className="min-w-0">
                      <div className="text-xs font-medium leading-snug break-words">{item.label}</div>
                      <div className="text-[11px] font-mono text-slate-500 leading-snug break-words">{item.sublabel}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[10px] font-mono text-slate-500">
                    <span>{item.category}</span>
                    {selected && <ArrowRight size={12} className="text-cyan-400" />}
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
