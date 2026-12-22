import React, { createContext, useState, useEffect } from 'react';
import { Sliders, X, RotateCcw, Palette, Save, Trash2, Check, Grid, Type, Eye, Aperture, Pipette, Sun, Moon, LayoutGrid } from 'lucide-react';
import {
    DEFAULT_DARK_THEME_ID,
    DEFAULT_LIGHT_THEME_ID,
    HEART_THEMES,
    THEME_CATEGORIES,
    getHeartThemeById,
    type ThemeUIConfigValues
} from '../../config/themes';

export type UIConfig = ThemeUIConfigValues;

export interface UIPreset {
    id: string;
    name: string;
    config: UIConfig;
    isFactory?: boolean;
    category?: string;
    mode?: 'dark' | 'light';
}

export const DEFAULT_UI_CONFIG: UIConfig = {
    ...getHeartThemeById(DEFAULT_DARK_THEME_ID).uiConfig
};

export const DAY_UI_CONFIG: UIConfig = {
    ...getHeartThemeById(DEFAULT_LIGHT_THEME_ID).uiConfig
};

export const FACTORY_PRESETS: UIPreset[] = HEART_THEMES.map(theme => ({
    id: theme.id,
    name: theme.name,
    category: THEME_CATEGORIES.find(c => c.id === theme.category)?.label ?? theme.category,
    mode: theme.mode,
    isFactory: true,
    config: { ...theme.uiConfig }
}));

const PALETTE_COLORS = [
    // Deep & mineral neutrals
    "#0b0c0e", "#110d0b", "#14100a", "#130b10", "#090c18", "#0b110e", "#1e293b", "#352922", "#523344", "#a89683", "#f5efe6", "#fbf8f2",
    // Warmth & golds
    "#b54c32", "#dc7b52", "#e38b5b", "#e6a957", "#f0bc5c", "#efb040", "#d9be8b", "#e8929d", "#a8425c",
    // Botanical & celestial
    "#216952", "#266b5c", "#68c998", "#4ce0b6", "#3ed6d6", "#1c6a6c", "#1c628a", "#6ab3f5", "#5146a3", "#c094f7"
];

const COLOR_SLOTS = [
    { key: 'appBgColor', label: 'Background' },
    { key: 'primaryColor', label: 'Primary' },
    { key: 'secondaryColor', label: 'Secondary' },
    { key: 'textColor', label: 'Text' },
    { key: 'cardRgb', label: 'Card Base', isRgb: true },
    { key: 'borderRgb', label: 'Borders', isRgb: true },
];

export const StyleContext = createContext<UIConfig>(DEFAULT_UI_CONFIG);

interface Props {
    config: UIConfig;
    onChange: (c: UIConfig) => void;
    onClose: () => void;
    onReset: () => void;
    isDarkMode?: boolean;
    themeMode?: 'day' | 'night';
    onSetThemeMode?: (mode: 'day' | 'night') => void;
    activeThemeId?: string;
    onSelectTheme?: (themeId: string) => void;
    onOpenThemeGallery?: () => void;
}

export const StyleEditor: React.FC<Props> = ({
    config,
    onChange,
    onClose,
    onReset,
    isDarkMode = true,
    themeMode = isDarkMode ? 'night' : 'day',
    onSetThemeMode,
    activeThemeId,
    onSelectTheme,
    onOpenThemeGallery
}) => {
    const [activeTab, setActiveTab] = useState<'EDIT' | 'PRESETS' | 'MIXER'>('EDIT');
    const [presets, setPresets] = useState<UIPreset[]>(FACTORY_PRESETS);
    const [newPresetName, setNewPresetName] = useState('');
    const [defaultPresetId, setDefaultPresetId] = useState<string | null>(null);
    const [activeColorSlot, setActiveColorSlot] = useState<string>('primaryColor');

    useEffect(() => {
        const savedPresets = localStorage.getItem('ui_presets');
        const savedDefault = localStorage.getItem('heart_theme_id') || localStorage.getItem('ui_default_id');
        let loaded = [...FACTORY_PRESETS];

        if (savedPresets) {
            try {
                const parsed = JSON.parse(savedPresets);
                if (Array.isArray(parsed)) {
                    loaded = [...FACTORY_PRESETS, ...parsed];
                }
            } catch (e) { console.error(e); }
        }
        setPresets(loaded);
        if (savedDefault) setDefaultPresetId(savedDefault);
    }, [activeThemeId]);

    const update = (key: keyof UIConfig, val: any) => {
        onChange({ ...config, [key]: val });
    };

    const hexToRgbString = (hex: string) => {
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}` : '0,0,0';
    };

    const handleColorPick = (hex: string) => {
        const slot = COLOR_SLOTS.find(s => s.key === activeColorSlot);
        if (!slot) return;

        if (slot.isRgb) {
            update(activeColorSlot as keyof UIConfig, hexToRgbString(hex));
        } else {
            update(activeColorSlot as keyof UIConfig, hex);
        }
    };

    const rgbToHex = (rgbStr: string | undefined) => {
        if (!rgbStr) return '#000000';
        const parts = rgbStr.split(',').map(n => parseInt(n.trim(), 10));
        if (parts.length < 3 || parts.some(isNaN)) return '#000000';
        const [r, g, b] = parts;
        const toHex = (c: number) => {
            const hex = Math.max(0, Math.min(255, c)).toString(16);
            return hex.length === 1 ? "0" + hex : hex;
        };
        return "#" + toHex(r) + toHex(g) + toHex(b);
    };

    const savePreset = () => {
        if (!newPresetName.trim()) return;
        const newPreset: UIPreset = { id: Date.now().toString(), name: newPresetName, config: { ...config } };
        const currentCustom = presets.filter(p => !p.isFactory);
        const updatedCustom = [...currentCustom, newPreset];
        localStorage.setItem('ui_presets', JSON.stringify(updatedCustom));

        setPresets([...FACTORY_PRESETS, ...updatedCustom]);
        setNewPresetName('');
    };

    const loadPreset = (preset: UIPreset) => {
        if (preset.isFactory && onSelectTheme) {
            onSelectTheme(preset.id);
            return;
        }
        onChange(preset.config);
    };

    const deletePreset = (id: string) => {
        const currentCustom = presets.filter(p => !p.isFactory && p.id !== id);
        localStorage.setItem('ui_presets', JSON.stringify(currentCustom));
        setPresets([...FACTORY_PRESETS, ...currentCustom]);

        if (defaultPresetId === id) {
            setDefaultPresetId(null);
            localStorage.removeItem('ui_default_id');
        }
    };

    const setAsDefault = (id: string) => {
        const newId = defaultPresetId === id ? null : id;
        setDefaultPresetId(newId);
        if (newId) {
            localStorage.setItem('ui_default_id', newId);
            if (HEART_THEMES.some(t => t.id === newId)) {
                localStorage.setItem('heart_theme_id', newId);
                onSelectTheme?.(newId);
            }
        } else {
            localStorage.removeItem('ui_default_id');
        }
    };

    const getSlotColor = (slot: typeof COLOR_SLOTS[0]) => {
        const val = config[slot.key as keyof UIConfig] as string;
        if (slot.isRgb) return rgbToHex(val);
        return val;
    };

    const panelCls = isDarkMode
        ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.97)] border-slate-700/80 text-slate-200'
        : 'bg-[rgb(var(--ht-card-rgb)/0.99)] border-slate-200 text-slate-800';
    const headerCls = isDarkMode
        ? 'border-slate-800 bg-slate-900/60'
        : 'border-slate-200 bg-slate-50';
    const dividerCls = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';
    const tabBarCls = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';
    const labelCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';

    return (
        <div
            data-heart-chrome="true"
            className={`fixed bottom-3 left-3 right-3 sm:bottom-4 sm:left-auto sm:right-4 z-[80] sm:w-80 border rounded-2xl shadow-2xl animate-in slide-in-from-right-10 duration-300 overflow-hidden flex flex-col max-h-[82vh] heart-card-elevated ${panelCls}`}
        >
            <div className={`flex items-center justify-between p-3.5 border-b shrink-0 ${headerCls}`}>
                <div className="flex items-center gap-2" style={{ color: config.primaryColor }}>
                    <Sliders size={15} />
                    <span className="text-xs font-bold uppercase tracking-widest">UI Console</span>
                </div>
                <div className="flex gap-1.5">
                    <button
                        type="button"
                        onClick={onReset}
                        title="Reset to default"
                        className={`p-1 rounded transition-colors ${isDarkMode ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'}`}
                    >
                        <RotateCcw size={14} />
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        title="Close UI Console"
                        aria-label="Close UI Console"
                        className={`p-1 rounded transition-colors ${isDarkMode ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'}`}
                    >
                        <X size={14} />
                    </button>
                </div>
            </div>

            {/* Quick Theme Strip: Day / Night + Browse All 20 Themes */}
            {(onSetThemeMode || onOpenThemeGallery) && (
                <div className={`px-3.5 py-2.5 border-b shrink-0 space-y-2 ${dividerCls}`}>
                    {onSetThemeMode && (
                        <div className="grid grid-cols-2 gap-1.5">
                            <button
                                type="button"
                                onClick={() => onSetThemeMode('day')}
                                aria-pressed={themeMode === 'day'}
                                className={`h-8 px-2 inline-flex items-center justify-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                                    themeMode === 'day'
                                        ? 'border-cyan-500 bg-cyan-50 text-cyan-800'
                                        : isDarkMode
                                            ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white'
                                            : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                <Sun size={12} />
                                <span>Day Mode</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => onSetThemeMode('night')}
                                aria-pressed={themeMode === 'night'}
                                className={`h-8 px-2 inline-flex items-center justify-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                                    themeMode === 'night'
                                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                                        : isDarkMode
                                            ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white'
                                            : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                <Moon size={12} />
                                <span>Night Mode</span>
                            </button>
                        </div>
                    )}
                    {onOpenThemeGallery && (
                        <button
                            type="button"
                            onClick={onOpenThemeGallery}
                            className="w-full h-8 px-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap"
                            style={{
                                borderColor: `${config.primaryColor}55`,
                                backgroundColor: `${config.primaryColor}1a`,
                                color: isDarkMode ? config.primaryColor : config.primaryColor
                            }}
                        >
                            <LayoutGrid size={12} />
                            <span>Browse All 20 Themes</span>
                        </button>
                    )}
                </div>
            )}

            <div className={`flex border-b shrink-0 ${tabBarCls}`}>
                <button type="button" onClick={() => setActiveTab('EDIT')} className={`flex-1 py-2 text-[9px] font-bold uppercase tracking-widest transition-colors ${activeTab === 'EDIT' ? (isDarkMode ? 'bg-white/10' : 'bg-slate-100') : (isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-900')}`} style={activeTab === 'EDIT' ? { color: config.primaryColor } : {}}>Controls</button>
                <button type="button" onClick={() => setActiveTab('MIXER')} className={`flex-1 py-2 text-[9px] font-bold uppercase tracking-widest transition-colors ${activeTab === 'MIXER' ? (isDarkMode ? 'bg-white/10' : 'bg-slate-100') : (isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-900')}`} style={activeTab === 'MIXER' ? { color: config.primaryColor } : {}}>Mixer</button>
                <button type="button" onClick={() => setActiveTab('PRESETS')} className={`flex-1 py-2 text-[9px] font-bold uppercase tracking-widest transition-colors ${activeTab === 'PRESETS' ? (isDarkMode ? 'bg-white/10' : 'bg-slate-100') : (isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-900')}`} style={activeTab === 'PRESETS' ? { color: config.primaryColor } : {}}>Presets</button>
            </div>

            {activeTab === 'EDIT' && (
                <div className="p-4 space-y-6 overflow-y-auto custom-scrollbar flex-1">
                    <div className="space-y-4">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 flex items-center gap-2"><Sliders size={10} /> Dimensions &amp; Shadows</span>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Border Opacity</span><span style={{ color: config.primaryColor }}>{(config.borderOpacity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.01" value={config.borderOpacity} onChange={(e) => update('borderOpacity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Corner Radius</span><span style={{ color: config.primaryColor }}>{config.borderRadius}px</span></div><input type="range" min="0" max="48" step="2" value={config.borderRadius} onChange={(e) => update('borderRadius', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Inner Padding</span><span style={{ color: config.primaryColor }}>{config.padding}px</span></div><input type="range" min="0" max="60" step="2" value={config.padding} onChange={(e) => update('padding', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Grid Gap</span><span style={{ color: config.primaryColor }}>{config.gap}px</span></div><input type="range" min="0" max="64" step="4" value={config.gap} onChange={(e) => update('gap', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Shadow Opacity</span><span style={{ color: config.primaryColor }}>{(config.shadowOpacity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.05" value={config.shadowOpacity} onChange={(e) => update('shadowOpacity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                    </div>

                    <div className={`space-y-4 pt-4 border-t ${dividerCls}`}>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 flex items-center gap-2"><Palette size={10} /> Quick Themes (20)</span>

                        <div className="grid grid-cols-5 gap-2">
                            {HEART_THEMES.map(theme => {
                                const isSelected = activeThemeId
                                    ? activeThemeId === theme.id
                                    : config.appBgColor.toLowerCase() === theme.surfaces.bg.toLowerCase() &&
                                      config.primaryColor.toLowerCase() === theme.accents.primary.toLowerCase();
                                return (
                                    <button
                                        key={theme.id}
                                        type="button"
                                        onClick={() => (onSelectTheme ? onSelectTheme(theme.id) : onChange({ ...theme.uiConfig }))}
                                        aria-pressed={isSelected}
                                        className="relative w-full aspect-square rounded-full border shadow-sm transition-transform hover:scale-110 active:scale-95"
                                        style={{
                                            backgroundColor: theme.surfaces.bg,
                                            borderColor: isSelected
                                                ? theme.accents.primary
                                                : isDarkMode
                                                    ? 'rgba(255,255,255,0.2)'
                                                    : 'rgba(15,23,42,0.22)',
                                            boxShadow: isSelected ? `0 0 0 2px ${theme.accents.primary}` : undefined
                                        }}
                                        title={`${theme.name} (${theme.mode === 'light' ? 'Day' : 'Night'})`}
                                    >
                                        <span
                                            className="absolute inset-0 m-auto w-2.5 h-2.5 rounded-full"
                                            style={{ backgroundColor: theme.accents.primary }}
                                        />
                                    </button>
                                );
                            })}
                        </div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Glass Opacity</span><span style={{ color: config.primaryColor }}>{(config.bgOpacity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.01" value={config.bgOpacity} onChange={(e) => update('bgOpacity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Header Opacity</span><span style={{ color: config.primaryColor }}>{(config.headerOpacity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.01" value={config.headerOpacity} onChange={(e) => update('headerOpacity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Glow Intensity</span><span style={{ color: config.primaryColor }}>{(config.glowIntensity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.05" value={config.glowIntensity} onChange={(e) => update('glowIntensity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Blur Radius</span><span style={{ color: config.primaryColor }}>{config.backdropBlur}px</span></div><input type="range" min="0" max="60" step="1" value={config.backdropBlur} onChange={(e) => update('backdropBlur', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Saturation</span><span style={{ color: config.primaryColor }}>{(config.saturation * 100).toFixed(0)}%</span></div><input type="range" min="0" max="2" step="0.1" value={config.saturation} onChange={(e) => update('saturation', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Reflection</span><span style={{ color: config.primaryColor }}>{(config.glassReflection * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.05" value={config.glassReflection} onChange={(e) => update('glassReflection', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                    </div>

                    <div className={`space-y-4 pt-4 border-t ${dividerCls}`}>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 flex items-center gap-2"><Grid size={10} /> Texture &amp; Typography</span>
                        <div className="space-y-1">
                            <span className="text-[8px] uppercase font-bold text-slate-500 block">Surface Texture</span>
                            <div className="grid grid-cols-5 gap-1">
                                {['NONE', 'GRID', 'DOTS', 'SCANLINE', 'NOISE'].map(t => (
                                    <button
                                        key={t}
                                        type="button"
                                        onClick={() => update('texture', t)}
                                        className={`h-6 rounded border text-[8px] font-bold ${config.texture === t ? '' : isDarkMode ? 'bg-slate-800 text-slate-400 border-slate-700' : 'bg-slate-100 text-slate-600 border-slate-200'}`}
                                        style={config.texture === t ? { backgroundColor: `${config.primaryColor}22`, color: config.primaryColor, borderColor: config.primaryColor } : {}}
                                    >
                                        {t.substring(0, 4)}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Texture Opacity</span><span style={{ color: config.primaryColor }}>{(config.textureOpacity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="0.5" step="0.01" value={config.textureOpacity} onChange={(e) => update('textureOpacity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Chromatic Aberration</span><span style={{ color: config.primaryColor }}>{config.chromaticAberration}px</span></div><input type="range" min="0" max="10" step="1" value={config.chromaticAberration} onChange={(e) => update('chromaticAberration', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Noise Grain</span><span style={{ color: config.primaryColor }}>{(config.noiseIntensity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="0.5" step="0.01" value={config.noiseIntensity} onChange={(e) => update('noiseIntensity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1">
                            <div className="flex justify-between items-center mb-1">
                                <span className="text-[8px] uppercase font-bold text-slate-500 flex items-center gap-2"><Type size={8} /> Typography</span>
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                                {['SCIENTIFIC', 'SPIRITUAL', 'CYBER'].map(f => (
                                    <button
                                        key={f}
                                        type="button"
                                        onClick={() => update('fontTheme', f)}
                                        className={`h-6 rounded border text-[7px] font-bold ${config.fontTheme === f ? '' : isDarkMode ? 'bg-slate-800 text-slate-400 border-slate-700' : 'bg-slate-100 text-slate-600 border-slate-200'}`}
                                        style={config.fontTheme === f ? { backgroundColor: `${config.primaryColor}22`, color: config.primaryColor, borderColor: config.primaryColor } : {}}
                                    >
                                        {f}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="pt-2">
                            <button
                                type="button"
                                onClick={() => update('zenMode', !config.zenMode)}
                                className={`w-full py-2 rounded border text-[9px] font-bold uppercase transition-colors flex items-center justify-center gap-2 ${config.zenMode ? '' : isDarkMode ? 'bg-slate-800 border-slate-700 text-slate-400' : 'bg-slate-100 border-slate-200 text-slate-600'}`}
                                style={config.zenMode ? { backgroundColor: `${config.primaryColor}22`, color: config.primaryColor, borderColor: config.primaryColor } : {}}
                            >
                                {config.zenMode ? <Eye size={12} /> : <Aperture size={12} />}
                                Zen Mode (HUD Toggle)
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {activeTab === 'MIXER' && (
                <div className="p-4 space-y-6 overflow-y-auto custom-scrollbar flex-1">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 flex items-center gap-2"><Pipette size={10} /> Color Mixer</span>

                    <div className="grid grid-cols-3 gap-3">
                        {COLOR_SLOTS.map(slot => (
                            <div
                                key={slot.key}
                                onClick={() => setActiveColorSlot(slot.key)}
                                className={`flex flex-col gap-1 items-center p-2 rounded border cursor-pointer transition-all ${
                                    activeColorSlot === slot.key
                                        ? isDarkMode ? 'bg-white/5' : 'bg-slate-100'
                                        : isDarkMode ? 'border-white/5 hover:bg-white/5' : 'border-slate-200 hover:bg-slate-50'
                                }`}
                                style={{ borderColor: activeColorSlot === slot.key ? config.primaryColor : undefined }}
                            >
                                <div className={`w-6 h-6 rounded-full border shadow-sm ${isDarkMode ? 'border-white/20' : 'border-slate-300'}`} style={{ backgroundColor: getSlotColor(slot) }} />
                                <span className={`text-[8px] font-bold uppercase ${activeColorSlot === slot.key ? '' : 'text-slate-500'}`} style={activeColorSlot === slot.key ? { color: config.primaryColor } : {}}>{slot.label}</span>
                            </div>
                        ))}
                    </div>

                    <div className={`border-t pt-4 ${dividerCls}`}>
                        <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 block mb-3">Curated Palette</span>
                        <div className="grid grid-cols-6 gap-2">
                            {PALETTE_COLORS.map((hex, i) => (
                                <button
                                    key={i}
                                    type="button"
                                    onClick={() => handleColorPick(hex)}
                                    className={`w-full aspect-square rounded-md border hover:scale-110 transition-transform shadow-sm ${isDarkMode ? 'border-white/10' : 'border-slate-300'}`}
                                    style={{ backgroundColor: hex }}
                                    title={hex}
                                />
                            ))}
                        </div>
                    </div>

                    <div className="text-[9px] text-slate-500 text-center pt-2">
                        Editing: <span className="font-bold uppercase" style={{ color: config.primaryColor }}>{COLOR_SLOTS.find(s => s.key === activeColorSlot)?.label}</span>
                    </div>
                </div>
            )}

            {activeTab === 'PRESETS' && (
                <div className="p-4 flex flex-col flex-1 gap-4 overflow-hidden">
                    <div className="flex gap-2">
                        <input
                            type="text"
                            placeholder="New Preset..."
                            value={newPresetName}
                            onChange={(e) => setNewPresetName(e.target.value)}
                            className={`flex-1 border rounded px-2 py-1 text-xs focus:outline-none ${
                                isDarkMode
                                    ? 'bg-white/5 border-white/10 text-white placeholder:text-slate-500'
                                    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                            }`}
                            style={{ borderColor: newPresetName ? config.primaryColor : undefined }}
                        />
                        <button type="button" onClick={savePreset} disabled={!newPresetName.trim()} className="p-2 rounded hover:opacity-90 disabled:opacity-50" style={{ backgroundColor: `${config.primaryColor}25`, color: config.primaryColor }}><Save size={14} /></button>
                    </div>
                    <div className="flex-1 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
                        {presets.map(p => {
                            const isCurrent = activeThemeId === p.id;
                            return (
                                <div
                                    key={p.id}
                                    className={`border rounded-lg p-2 flex items-center justify-between group transition-all ${
                                        isCurrent
                                            ? isDarkMode ? 'bg-white/10 border-white/30' : 'bg-slate-100 border-slate-400'
                                            : isDarkMode
                                                ? 'bg-white/5 border-white/10 hover:border-white/20'
                                                : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                                    }`}
                                >
                                    <div className="flex-1 cursor-pointer flex items-center gap-2.5 min-w-0" onClick={() => loadPreset(p)}>
                                        <span
                                            className="w-5 h-5 rounded-full border shrink-0 flex items-center justify-center"
                                            style={{ backgroundColor: p.config.appBgColor, borderColor: `${p.config.primaryColor}88` }}
                                        >
                                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.config.primaryColor }} />
                                        </span>
                                        <div className="flex flex-col min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className={`text-xs font-bold truncate ${isDarkMode ? 'text-slate-200 group-hover:text-white' : 'text-slate-800 group-hover:text-slate-950'}`}>{p.name}</span>
                                                {defaultPresetId === p.id && <span className="text-[8px] px-1.5 rounded uppercase font-bold shrink-0" style={{ backgroundColor: `${config.primaryColor}25`, color: config.primaryColor }}>Default</span>}
                                            </div>
                                            {p.isFactory && (
                                                <span className="text-[8px] text-slate-500 font-mono uppercase">
                                                    {p.category ? `${p.category} · ${p.mode === 'light' ? 'Day' : 'Night'}` : 'FACTORY'}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <button type="button" onClick={() => setAsDefault(p.id)} className="p-1.5 transition-colors" style={{ color: defaultPresetId === p.id ? config.primaryColor : '#64748b' }} title="Set as Startup"><Check size={12} /></button>
                                        {!p.isFactory && <button type="button" onClick={() => deletePreset(p.id)} className="p-1.5 text-slate-500 hover:text-red-400"><Trash2 size={12} /></button>}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};
