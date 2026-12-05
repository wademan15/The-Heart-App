
import React, { createContext, useState, useEffect } from 'react';
import { Sliders, X, RotateCcw, Palette, Save, Trash2, Check, Grid, Type, Eye, Aperture, Pipette, Sun, Moon } from 'lucide-react';

export interface UIConfig {
    borderOpacity: number;
    bgOpacity: number;
    backdropBlur: number;
    shadowOpacity: number;
    borderRadius: number;
    padding: number;
    gap: number;
    glowIntensity: number;
    headerOpacity: number;
    // Visuals
    texture: 'NONE' | 'GRID' | 'DOTS' | 'SCANLINE' | 'NOISE';
    textureOpacity: number;
    animationSpeed: 'STILL' | 'BREATH' | 'PULSE' | 'HYPER';
    fontTheme: 'SCIENTIFIC' | 'SPIRITUAL' | 'CYBER';
    // Colors
    appBgColor: string; 
    textColor: string; 
    primaryColor: string;
    secondaryColor: string;
    cardRgb: string; 
    borderRgb?: string; 
    // New Effects
    chromaticAberration: number; 
    noiseIntensity: number; 
    zenMode: boolean; 
    glassReflection: number; 
    saturation: number; 
}

export interface UIPreset {
    id: string;
    name: string;
    config: UIConfig;
    isFactory?: boolean;
}

export const DEFAULT_UI_CONFIG: UIConfig = {
    borderOpacity: 0.12,
    bgOpacity: 0.96,
    backdropBlur: 0,
    shadowOpacity: 0,
    borderRadius: 14,
    padding: 18,
    gap: 20,
    glowIntensity: 0,
    headerOpacity: 0.98,
    texture: 'NONE',
    textureOpacity: 0,
    animationSpeed: 'STILL',
    fontTheme: 'SCIENTIFIC',
    appBgColor: '#05070c',
    textColor: '#f1f5f9',
    primaryColor: '#06b6d4',
    secondaryColor: '#f59e0b',
    cardRgb: '11, 15, 23',
    borderRgb: '148, 163, 184',
    chromaticAberration: 0,
    noiseIntensity: 0,
    zenMode: false,
    glassReflection: 0,
    saturation: 1.0
};

export const DAY_UI_CONFIG: UIConfig = {
    ...DEFAULT_UI_CONFIG,
    borderOpacity: 0.34,
    bgOpacity: 1.0,
    headerOpacity: 0.98,
    shadowOpacity: 0.04,
    appBgColor: '#f8fafc',
    textColor: '#0f172a',
    primaryColor: '#0e7490',
    secondaryColor: '#d97706',
    cardRgb: '255, 255, 255',
    borderRgb: '148, 163, 184'
};

export const FACTORY_PRESETS: UIPreset[] = [
    {
        id: 'obsidian_instrument', name: 'Obsidian Night', isFactory: true,
        config: DEFAULT_UI_CONFIG
    },
    {
        id: 'clinical_day', name: 'Clinical Day', isFactory: true,
        config: DAY_UI_CONFIG
    },
    {
        id: 'protocol_zero', name: 'Protocol Zero', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#020617', cardRgb: '10, 10, 10', bgOpacity: 0.35, borderOpacity: 0.12, backdropBlur: 12, borderRadius: 20, glowIntensity: 0.2, primaryColor: '#22d3ee', secondaryColor: '#a855f7' }
    },
    {
        id: 'midnight_oil', name: 'Midnight Oil', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#0f172a', textColor: '#e2e8f0', primaryColor: '#38bdf8', secondaryColor: '#818cf8', cardRgb: '30, 41, 59', borderRgb: '51, 65, 85', bgOpacity: 0.5, borderOpacity: 0.5, shadowOpacity: 0.3, glowIntensity: 0.3, texture: 'NOISE', textureOpacity: 0.05, backdropBlur: 10 }
    },
    {
        id: 'matrix_reloaded', name: 'The Matrix', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#000000', textColor: '#22c55e', primaryColor: '#22c55e', secondaryColor: '#15803d', cardRgb: '0, 20, 0', borderRgb: '0, 255, 0', bgOpacity: 0.1, borderOpacity: 0.3, shadowOpacity: 0, glowIntensity: 0.8, texture: 'SCANLINE', textureOpacity: 0.15, fontTheme: 'CYBER', borderRadius: 0 }
    },
    {
        id: 'cherry_blossom', name: 'Cherry Blossom', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#fff1f2', textColor: '#881337', primaryColor: '#fb7185', secondaryColor: '#fda4af', cardRgb: '255, 255, 255', borderRgb: '251, 113, 133', bgOpacity: 0.6, borderOpacity: 0.2, shadowOpacity: 0.1, glowIntensity: 0.1, texture: 'DOTS', textureOpacity: 0.1, borderRadius: 24, fontTheme: 'SPIRITUAL' }
    },
    {
        id: 'deep_space', name: 'Deep Space', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#020617', textColor: '#e2e8f0', primaryColor: '#6366f1', secondaryColor: '#a855f7', cardRgb: '15, 23, 42', borderRgb: '99, 102, 241', bgOpacity: 0.3, borderOpacity: 0.2, shadowOpacity: 0.5, glowIntensity: 0.6, texture: 'NOISE', textureOpacity: 0.08, backdropBlur: 10 }
    },
    {
        id: 'carbon_fiber', name: 'Carbon Fiber', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#171717', textColor: '#d4d4d4', primaryColor: '#f59e0b', secondaryColor: '#d97706', cardRgb: '23, 23, 23', borderRgb: '64, 64, 64', bgOpacity: 0.8, borderOpacity: 1, shadowOpacity: 0.2, glowIntensity: 0, texture: 'GRID', textureOpacity: 0.05, borderRadius: 4, fontTheme: 'SCIENTIFIC' }
    },
    {
        id: 'vapor_grid', name: 'Vapor Grid', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#2e0225', textColor: '#fae8ff', primaryColor: '#d946ef', secondaryColor: '#22d3ee', cardRgb: '60, 10, 60', borderRgb: '217, 70, 239', bgOpacity: 0.4, borderOpacity: 0.5, shadowOpacity: 0.4, glowIntensity: 0.8, texture: 'GRID', textureOpacity: 0.2, chromaticAberration: 2 }
    },
    {
        id: 'swiss_design', name: 'Swiss Design', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#ffffff', textColor: '#000000', primaryColor: '#ef4444', secondaryColor: '#171717', cardRgb: '245, 245, 245', borderRgb: '0, 0, 0', bgOpacity: 1, borderOpacity: 1, shadowOpacity: 0, glowIntensity: 0, texture: 'NONE', textureOpacity: 0, borderRadius: 0, fontTheme: 'SCIENTIFIC', padding: 24, gap: 12 }
    },
    {
        id: 'biolum', name: 'Bioluminescence', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#022c22', textColor: '#ecfdf5', primaryColor: '#34d399', secondaryColor: '#10b981', cardRgb: '6, 78, 59', borderRgb: '52, 211, 153', bgOpacity: 0.2, borderOpacity: 0.3, shadowOpacity: 0.4, glowIntensity: 1.0, texture: 'DOTS', textureOpacity: 0.15, backdropBlur: 15 }
    },
    {
        id: 'golden_hour', name: 'Golden Hour', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#292524', textColor: '#fef3c7', primaryColor: '#fbbf24', secondaryColor: '#d97706', cardRgb: '40, 37, 36', borderRgb: '251, 191, 36', bgOpacity: 0.5, borderOpacity: 0.3, shadowOpacity: 0.3, glowIntensity: 0.5, texture: 'NOISE', textureOpacity: 0.05, borderRadius: 16 }
    },
    {
        id: 'royal_amethyst', name: 'Royal Amethyst', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#1e1b4b', textColor: '#ede9fe', primaryColor: '#a855f7', secondaryColor: '#7c3aed', cardRgb: '49, 46, 129', borderRgb: '139, 92, 246', bgOpacity: 0.4, borderOpacity: 0.4, shadowOpacity: 0.4, glowIntensity: 0.5, texture: 'NONE', textureOpacity: 0, glassReflection: 0.3 }
    },
    {
        id: 'blueprint_tech', name: 'Blueprint Tech', isFactory: true,
        config: { ...DEFAULT_UI_CONFIG, appBgColor: '#1e3a8a', textColor: '#dbeafe', primaryColor: '#60a5fa', secondaryColor: '#93c5fd', cardRgb: '23, 37, 84', borderRgb: '96, 165, 250', bgOpacity: 0.8, borderOpacity: 0.5, shadowOpacity: 0, glowIntensity: 0.1, texture: 'GRID', textureOpacity: 0.15, fontTheme: 'SCIENTIFIC' }
    }
];

// Pre-defined color combinations that "just work"
const COLOR_SWATCHES = [
    { name: "Cyan Void", bg: "#020617", primary: "#22d3ee", card: "10, 10, 10", border: "255, 255, 255", text: "#ffffff" },
    { name: "Clinical Day", bg: "#f8fafc", primary: "#0e7490", card: "255, 255, 255", border: "148, 163, 184", text: "#0f172a" },
    { name: "Vaporwave", bg: "#2e0225", primary: "#d946ef", card: "40, 0, 40", border: "217, 70, 239", text: "#fdf4ff" },
    { name: "Bio-Hazard", bg: "#022c22", primary: "#34d399", card: "6, 78, 59", border: "52, 211, 153", text: "#ecfdf5" },
    { name: "Red Alert", bg: "#280510", primary: "#f43f5e", card: "60, 10, 30", border: "251, 113, 133", text: "#fff1f2" },
    { name: "Deep Sea", bg: "#082f49", primary: "#38bdf8", card: "12, 74, 110", border: "56, 189, 248", text: "#f0f9ff" },
    { name: "Golden Hour", bg: "#1c1917", primary: "#fbbf24", card: "41, 37, 36", border: "251, 191, 36", text: "#fffbeb" },
    { name: "Vantablack", bg: "#000000", primary: "#525252", card: "20, 20, 20", border: "64, 64, 64", text: "#a3a3a3" },
    { name: "Royal Blood", bg: "#1e1b4b", primary: "#c084fc", card: "49, 46, 129", border: "192, 132, 252", text: "#faf5ff" },
    { name: "Matrix", bg: "#020402", primary: "#22c55e", card: "0, 20, 0", border: "34, 197, 94", text: "#dcfce7" },
];

const PALETTE_COLORS = [
    // Monochromes
    "#000000", "#020617", "#0f172a", "#1e293b", "#334155", "#475569", "#64748b", "#94a3b8", "#cbd5e1", "#f1f5f9", "#ffffff",
    // Warm
    "#ef4444", "#f97316", "#f59e0b", "#eab308", "#facc15", "#fef08a",
    // Cool
    "#84cc16", "#22c55e", "#10b981", "#14b8a6", "#06b6d4", "#0ea5e9", "#3b82f6",
    // Deep
    "#6366f1", "#8b5cf6", "#a855f7", "#d946ef", "#ec4899", "#f43f5e", "#be123c"
];

// Color Slots Definition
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
}

export const StyleEditor: React.FC<Props> = ({
    config,
    onChange,
    onClose,
    onReset,
    isDarkMode = true,
    themeMode = isDarkMode ? 'night' : 'day',
    onSetThemeMode
}) => {
    const [activeTab, setActiveTab] = useState<'EDIT' | 'PRESETS' | 'MIXER'>('EDIT');
    const [presets, setPresets] = useState<UIPreset[]>(FACTORY_PRESETS);
    const [newPresetName, setNewPresetName] = useState('');
    const [defaultPresetId, setDefaultPresetId] = useState<string | null>(null);
    const [activeColorSlot, setActiveColorSlot] = useState<string>('primaryColor');

    useEffect(() => {
        const savedPresets = localStorage.getItem('ui_presets');
        const savedDefault = localStorage.getItem('ui_default_id');
        let loaded = [...FACTORY_PRESETS];
        
        if (savedPresets) {
            try {
                const parsed = JSON.parse(savedPresets);
                loaded = [...FACTORY_PRESETS, ...parsed];
            } catch (e) { console.error(e); }
        }
        setPresets(loaded);
        if (savedDefault) setDefaultPresetId(savedDefault);
    }, []);

    const update = (key: keyof UIConfig, val: any) => {
        onChange({ ...config, [key]: val });
    };

    const applySwatch = (s: typeof COLOR_SWATCHES[0]) => {
        onChange({
            ...config,
            appBgColor: s.bg,
            primaryColor: s.primary,
            cardRgb: s.card,
            borderRgb: s.border,
            textColor: s.text
        });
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

    const loadPreset = (preset: UIPreset) => onChange(preset.config);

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
        if (newId) localStorage.setItem('ui_default_id', newId);
        else localStorage.removeItem('ui_default_id');
    };

    const getSlotColor = (slot: typeof COLOR_SLOTS[0]) => {
        const val = config[slot.key as keyof UIConfig] as string;
        if (slot.isRgb) return rgbToHex(val);
        return val;
    };

    const panelCls = isDarkMode
        ? 'bg-[#090d15]/95 border-slate-800 text-slate-200'
        : 'bg-white/98 border-slate-200 text-slate-800';
    const headerCls = isDarkMode
        ? 'border-slate-800 bg-slate-900/60'
        : 'border-slate-200 bg-slate-50';
    const dividerCls = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';
    const tabBarCls = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';
    const labelCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';

    return (
        <div className={`fixed bottom-3 left-3 right-3 sm:bottom-4 sm:left-auto sm:right-4 z-[80] sm:w-80 border rounded-2xl shadow-2xl animate-in slide-in-from-right-10 duration-300 overflow-hidden flex flex-col max-h-[82vh] ${panelCls}`}>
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

            {/* Quick Theme Strip: Day / Night */}
            {onSetThemeMode && (
                <div className={`px-3.5 py-2.5 border-b shrink-0 ${dividerCls}`}>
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
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 flex items-center gap-2"><Sliders size={10} /> Dimensions & Shadows</span>
                        
                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Border Opacity</span><span style={{ color: config.primaryColor }}>{(config.borderOpacity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.01" value={config.borderOpacity} onChange={(e) => update('borderOpacity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                        
                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Corner Radius</span><span style={{ color: config.primaryColor }}>{config.borderRadius}px</span></div><input type="range" min="0" max="48" step="2" value={config.borderRadius} onChange={(e) => update('borderRadius', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                        
                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Inner Padding</span><span style={{ color: config.primaryColor }}>{config.padding}px</span></div><input type="range" min="0" max="60" step="2" value={config.padding} onChange={(e) => update('padding', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                        
                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Grid Gap</span><span style={{ color: config.primaryColor }}>{config.gap}px</span></div><input type="range" min="0" max="64" step="4" value={config.gap} onChange={(e) => update('gap', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Shadow Opacity</span><span style={{ color: config.primaryColor }}>{(config.shadowOpacity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.05" value={config.shadowOpacity} onChange={(e) => update('shadowOpacity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                    </div>

                    <div className={`space-y-4 pt-4 border-t ${dividerCls}`}>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 flex items-center gap-2"><Palette size={10} /> Quick Themes</span>
                        
                        <div className="grid grid-cols-5 gap-2">
                            {COLOR_SWATCHES.map((s, i) => (
                                <button
                                    key={i}
                                    type="button"
                                    onClick={() => applySwatch(s)}
                                    className="relative w-full aspect-square rounded-full border shadow-sm transition-transform hover:scale-110 active:scale-95 group"
                                    style={{ 
                                        backgroundColor: s.bg,
                                        borderColor: config.primaryColor === s.primary ? s.primary : isDarkMode ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.18)'
                                    }}
                                    title={s.name}
                                >
                                    <div 
                                        className="absolute inset-0 m-auto w-2.5 h-2.5 rounded-full"
                                        style={{ backgroundColor: s.primary }}
                                    />
                                </button>
                            ))}
                        </div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Glass Opacity</span><span style={{ color: config.primaryColor }}>{(config.bgOpacity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.01" value={config.bgOpacity} onChange={(e) => update('bgOpacity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                        
                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Header Opacity</span><span style={{ color: config.primaryColor }}>{(config.headerOpacity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.01" value={config.headerOpacity} onChange={(e) => update('headerOpacity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Glow Intensity</span><span style={{ color: config.primaryColor }}>{(config.glowIntensity * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.05" value={config.glowIntensity} onChange={(e) => update('glowIntensity', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>

                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Blur Radius</span><span style={{ color: config.primaryColor }}>{config.backdropBlur}px</span></div><input type="range" min="0" max="60" step="1" value={config.backdropBlur} onChange={(e) => update('backdropBlur', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                        
                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Saturation</span><span style={{ color: config.primaryColor }}>{(config.saturation * 100).toFixed(0)}%</span></div><input type="range" min="0" max="2" step="0.1" value={config.saturation} onChange={(e) => update('saturation', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                        <div className="space-y-1"><div className={`flex justify-between text-[10px] ${labelCls}`}><span>Reflection</span><span style={{ color: config.primaryColor }}>{(config.glassReflection * 100).toFixed(0)}%</span></div><input type="range" min="0" max="1" step="0.05" value={config.glassReflection} onChange={(e) => update('glassReflection', parseFloat(e.target.value))} className={`w-full h-1 rounded-lg appearance-none cursor-pointer ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`} style={{ accentColor: config.primaryColor }}/></div>
                    </div>

                    <div className={`space-y-4 pt-4 border-t ${dividerCls}`}>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 flex items-center gap-2"><Grid size={10} /> Texture & Glitch</span>
                         <div className="space-y-1">
                            <span className="text-[8px] uppercase font-bold text-slate-500 block">Holo-Texture</span>
                            <div className="grid grid-cols-5 gap-1">
                                {['NONE', 'GRID', 'DOTS', 'SCANLINE', 'NOISE'].map(t => (
                                    <button 
                                        key={t} 
                                        type="button"
                                        onClick={() => update('texture', t)} 
                                        className={`h-6 rounded border text-[8px] font-bold ${config.texture === t ? '' : isDarkMode ? 'bg-slate-800 text-slate-400 border-slate-700' : 'bg-slate-100 text-slate-600 border-slate-200'}`}
                                        style={config.texture === t ? { backgroundColor: `${config.primaryColor}22`, color: config.primaryColor, borderColor: config.primaryColor } : {}}
                                    >
                                        {t.substring(0,4)}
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
                    
                    {/* Active Slots */}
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
                        <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500 block mb-3">Palette</span>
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
                         {presets.map(p => (
                             <div key={p.id} className={`border rounded p-2 flex items-center justify-between group transition-all ${
                                 isDarkMode
                                     ? 'bg-white/5 border-white/10 hover:border-white/20'
                                     : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                             }`}>
                                 <div className="flex-1 cursor-pointer" onClick={() => loadPreset(p)}>
                                     <div className="flex flex-col">
                                         <div className="flex items-center gap-2">
                                            <span className={`text-xs font-bold ${isDarkMode ? 'text-slate-200 group-hover:text-white' : 'text-slate-800 group-hover:text-slate-950'}`}>{p.name}</span>
                                            {defaultPresetId === p.id && <span className="text-[8px] px-1.5 rounded uppercase font-bold" style={{ backgroundColor: `${config.primaryColor}25`, color: config.primaryColor }}>Default</span>}
                                         </div>
                                         {p.isFactory && <span className="text-[8px] text-slate-500 font-mono uppercase">FACTORY</span>}
                                     </div>
                                 </div>
                                 <div className="flex items-center gap-1">
                                     <button type="button" onClick={() => setAsDefault(p.id)} className="p-1.5 transition-colors" style={{ color: defaultPresetId === p.id ? config.primaryColor : '#64748b' }} title="Set as Startup"><Check size={12} /></button>
                                     {!p.isFactory && <button type="button" onClick={() => deletePreset(p.id)} className="p-1.5 text-slate-500 hover:text-red-400"><Trash2 size={12} /></button>}
                                 </div>
                             </div>
                         ))}
                    </div>
                </div>
            )}
        </div>
    );
};
