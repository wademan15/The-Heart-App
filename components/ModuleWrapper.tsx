import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import {
    Maximize2,
    Minimize2,
    Power,
    Info,
    GripVertical,
    Expand,
    X,
    Headphones,
    MessageSquare,
    Volume2,
    VolumeX,
    Square
} from 'lucide-react';
import { StyleContext, DEFAULT_UI_CONFIG } from './system/StyleEditor';
import { moduleAudioEngine, ModuleAudioState } from '../services/moduleAudioEngine';
import { sensoryCueEngine, SensoryCueConfig } from '../services/sensoryCueEngine';

export interface ModuleFocusContextValue {
    focusedModuleId: string | null;
    setFocusedModuleId: (id: string | null) => void;
    dimMode: boolean;
    isDarkMode: boolean;
}

export const ModuleFocusContext = createContext<ModuleFocusContextValue>({
    focusedModuleId: null,
    setFocusedModuleId: () => {},
    dimMode: false,
    isDarkMode: true
});

interface ThemeProps {
    mode: {
        text: string;
        muted: string;
        iconBg: string;
        modalBorder: string;
    };
    isDarkMode?: boolean;
}

interface ModuleWrapperProps extends ThemeProps {
    id: string;
    title: string;
    subtitle?: string;
    icon?: ReactNode;
    children?: ReactNode;
    isMinimized: boolean;
    isPowered: boolean;
    onToggleMinimize: (id: string) => void;
    onTogglePower?: (id: string) => void;
    onOpenInfo: () => void;
    onDragStart?: (e: React.DragEvent, index: number) => void;
    onDragOver?: (e: React.DragEvent, index: number) => void;
    onDrop?: (e: React.DragEvent, index: number) => void;
    index: number;
    isDragOver?: boolean;
    headerContent?: ReactNode;
    customControls?: ReactNode;
}

export const ModuleWrapper: React.FC<ModuleWrapperProps> = ({
    id, title, subtitle, icon, children, isMinimized, isPowered,
    onToggleMinimize, onTogglePower, onOpenInfo,
    index, isDragOver,
    onDragStart, onDragOver: onDragOverProp, onDrop,
    headerContent, customControls,
    isDarkMode: isDarkModeProp
}) => {
    const uiConfig = useContext(StyleContext) || DEFAULT_UI_CONFIG;
    const {
        focusedModuleId,
        setFocusedModuleId,
        dimMode,
        isDarkMode: ctxDarkMode
    } = useContext(ModuleFocusContext);

    const isDarkMode = isDarkModeProp ?? ctxDarkMode;
    const isFocused = focusedModuleId === id;

    const [audioState, setAudioState] = useState<ModuleAudioState>(() => moduleAudioEngine.getState());
    const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());

    useEffect(() => moduleAudioEngine.subscribe(setAudioState), []);
    useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);

    const isAudioPlaying = isPowered && audioState.activeModuleId === id;

    // Automatically stop this module's audio if the instrument is powered off
    useEffect(() => {
        if (!isPowered && audioState.activeModuleId === id) {
            moduleAudioEngine.stop();
        }
    }, [isPowered, audioState.activeModuleId, id]);

    const borderRgb = uiConfig.borderRgb || (isDarkMode ? '148, 163, 184' : '15, 23, 42');
    const borderColor = isDragOver
        ? uiConfig.primaryColor
        : isAudioPlaying
            ? 'rgba(245, 158, 11, 0.45)'
            : dimMode
                ? 'rgba(148, 163, 184, 0.08)'
                : `rgba(${borderRgb}, ${uiConfig.borderOpacity})`;

    const bgColor = dimMode ? '#04060a' : `rgba(${uiConfig.cardRgb}, ${uiConfig.bgOpacity})`;
    const headerBgColor = dimMode ? '#05070c' : `rgba(${uiConfig.cardRgb}, ${uiConfig.headerOpacity})`;

    const shadow = isDragOver
        ? `0 0 18px ${uiConfig.primaryColor}40`
        : isAudioPlaying && cueCfg.visualPulseEnabled
            ? '0 0 22px rgba(245, 158, 11, 0.14)'
            : uiConfig.glowIntensity > 0
                ? `0 4px ${20 * uiConfig.glowIntensity}px rgba(0,0,0,${0.25 * uiConfig.glowIntensity})`
                : 'none';

    let textureStyle = {};
    if (!dimMode && uiConfig.texture === 'GRID') {
        textureStyle = { backgroundImage: `radial-gradient(${uiConfig.primaryColor}30 1px, transparent 1px)`, backgroundSize: '20px 20px', opacity: uiConfig.textureOpacity };
    } else if (!dimMode && uiConfig.texture === 'DOTS') {
        textureStyle = { backgroundImage: `radial-gradient(${uiConfig.secondaryColor}40 1px, transparent 1px)`, backgroundSize: '10px 10px', opacity: uiConfig.textureOpacity };
    } else if (!dimMode && uiConfig.texture === 'SCANLINE') {
        textureStyle = { backgroundImage: `linear-gradient(to bottom, transparent 50%, ${uiConfig.primaryColor}20 50%)`, backgroundSize: '100% 4px', opacity: uiConfig.textureOpacity };
    } else if (!dimMode && uiConfig.texture === 'NOISE') {
        textureStyle = { backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)' opacity='0.5'/%3E%3C/svg%3E")`, opacity: uiConfig.textureOpacity * 2 };
    }

    const animDuration = uiConfig.animationSpeed === 'BREATH' ? '6s' : uiConfig.animationSpeed === 'PULSE' ? '2s' : uiConfig.animationSpeed === 'HYPER' ? '0.5s' : '0s';
    const animName = uiConfig.animationSpeed !== 'STILL' ? 'breathe-border' : 'none';

    const fontFamily = uiConfig.fontTheme === 'SPIRITUAL' ? '"Cinzel", serif'
                     : uiConfig.fontTheme === 'CYBER' ? '"JetBrains Mono", ui-monospace, monospace'
                     : '"Plus Jakarta Sans", system-ui, sans-serif';

    const wrapperStyle = {
        borderWidth: '1px',
        borderStyle: 'solid',
        borderColor,
        backgroundColor: bgColor,
        backdropFilter: !dimMode && uiConfig.backdropBlur > 0 ? `blur(${uiConfig.backdropBlur}px)` : undefined,
        borderRadius: `${uiConfig.borderRadius}px`,
        boxShadow: shadow,
        opacity: isPowered ? 1 : 0.58,
        filter: isPowered ? 'none' : 'grayscale(100%)',
        transition: 'border-color 0.2s ease, opacity 0.2s ease, background-color 0.25s ease, box-shadow 0.3s ease',
        animation: animName !== 'none' ? `${animName} ${animDuration} infinite ease-in-out alternate` : 'none',
        fontFamily,
        '--mw-border-color': borderColor,
        '--mw-shadow': shadow,
        '--mw-primary-border': `${uiConfig.primaryColor}60`,
        '--mw-primary-glow': `${uiConfig.primaryColor}40`
    } as React.CSSProperties;

    const headerStyle: React.CSSProperties = {
        borderColor,
        backgroundColor: headerBgColor
    };

    const ctrlBtnClass = `h-8 w-8 sm:h-7 sm:w-7 flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
        isDarkMode
            ? 'border-slate-800/90 bg-slate-900/70 text-slate-400 hover:text-slate-100 hover:border-slate-700'
            : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:border-slate-300'
    }`;

    return (
        <div
            id={isFocused ? undefined : `module-${id}`}
            className="relative flex flex-col overflow-hidden group scroll-mt-20 md:scroll-mt-32 h-full w-full max-w-full"
            style={wrapperStyle}
            onDragOver={(e) => onDragOverProp && onDragOverProp(e, index)}
            onDrop={(e) => onDrop && onDrop(e, index)}
        >
            {/* HOLO-TEXTURE LAYER */}
            {!dimMode && uiConfig.texture !== 'NONE' && (
                <div className="absolute inset-0 pointer-events-none z-0" style={textureStyle} />
            )}

            {/* INSTRUMENT HEADER */}
            <div
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 select-none border-b transition-colors relative z-10 min-w-0"
                style={headerStyle}
            >
                <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
                    {!isFocused && (
                        <div
                            draggable
                            onDragStart={(e) => onDragStart && onDragStart(e, index)}
                            className={`hidden sm:flex cursor-grab active:cursor-grabbing p-1 -ml-1 rounded transition-colors shrink-0 ${
                                isDarkMode ? 'hover:bg-white/5 text-slate-600 hover:text-slate-400' : 'hover:bg-slate-900/5 text-slate-400'
                            }`}
                            title="Drag to reorder instrument"
                        >
                            <GripVertical size={13} />
                        </div>
                    )}

                    {icon && (
                        <div className="flex items-center justify-center shrink-0" style={{ color: uiConfig.primaryColor }}>
                            {icon}
                        </div>
                    )}

                    <div className="flex flex-col min-w-0 flex-1">
                        <h2
                            className={`text-[13px] font-semibold tracking-tight truncate ${
                                isDarkMode ? 'text-slate-100' : 'text-slate-900'
                            }`}
                        >
                            {title}
                        </h2>
                        {subtitle && (
                            <span
                                className={`text-[10px] sm:text-[11px] font-mono truncate ${
                                    isDarkMode ? 'text-slate-400' : 'text-slate-500'
                                }`}
                            >
                                {subtitle}
                            </span>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 ml-auto max-w-full flex-wrap justify-end">
                    {isPowered && headerContent && (
                        <div className="mr-1 hidden md:block">
                            {headerContent}
                        </div>
                    )}

                    {isPowered && customControls && (
                        <div className={`flex items-center gap-1.5 mr-1 border-r pr-1.5 ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
                            {customControls}
                        </div>
                    )}

                    {/* UNIVERSAL AUDIO MODE TOGGLE (Coherent across all 44 modules) */}
                    {isPowered && (
                        <button
                            type="button"
                            onClick={() => moduleAudioEngine.toggle(id)}
                            className={`h-8 sm:h-7 px-2 inline-flex items-center gap-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                isAudioPlaying
                                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                                    : isDarkMode
                                        ? 'border-slate-800/90 bg-slate-900/70 text-slate-400 hover:text-slate-100 hover:border-slate-700'
                                        : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:border-slate-300'
                            }`}
                            title={isAudioPlaying ? 'Stop Instrument Audio Mode' : 'Start Live Biophysical Audio Mode'}
                            aria-label={isAudioPlaying ? `Stop audio mode for ${title}` : `Start audio mode for ${title}`}
                            aria-pressed={isAudioPlaying}
                        >
                            <Headphones size={12} />
                            <span className="hidden min-[420px]:inline">{isAudioPlaying ? 'Audio On' : 'Audio'}</span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => setFocusedModuleId(isFocused ? null : id)}
                        className={`${ctrlBtnClass} ${isFocused ? (isDarkMode ? '!text-cyan-300 !border-cyan-500/40' : '!text-cyan-700 !border-cyan-400') : ''}`}
                        title={isFocused ? 'Exit Focus Theater (Esc)' : 'Open in Focus Theater'}
                        aria-label={isFocused ? 'Exit Focus Theater' : 'Open in Focus Theater'}
                    >
                        {isFocused ? <X size={13} /> : <Expand size={12} />}
                    </button>

                    <button
                        type="button"
                        onClick={onOpenInfo}
                        className={ctrlBtnClass}
                        title="Instrument Documentation"
                        aria-label="Instrument Documentation"
                    >
                        <Info size={13} />
                    </button>

                    {!isFocused && (
                        <button
                            type="button"
                            onClick={() => onToggleMinimize(id)}
                            className={ctrlBtnClass}
                            title={isMinimized ? 'Expand Instrument' : 'Minimize Instrument'}
                            aria-label={isMinimized ? 'Expand Instrument' : 'Minimize Instrument'}
                        >
                            {isMinimized ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
                        </button>
                    )}

                    {onTogglePower && (
                        <button
                            type="button"
                            onClick={() => onTogglePower(id)}
                            className="h-8 w-8 sm:h-7 sm:w-7 flex items-center justify-center rounded-lg border transition-colors shrink-0"
                            style={{
                                backgroundColor: isPowered ? `${uiConfig.primaryColor}14` : 'rgba(239, 68, 68, 0.12)',
                                borderColor: isPowered ? `${uiConfig.primaryColor}40` : 'rgba(239, 68, 68, 0.35)',
                                color: isPowered ? uiConfig.primaryColor : '#f87171'
                            }}
                            title={isPowered ? 'Power Off Instrument' : 'Power On Instrument'}
                            aria-label={isPowered ? 'Power Off Instrument' : 'Power On Instrument'}
                        >
                            <Power size={12} />
                        </button>
                    )}
                </div>
            </div>

            {/* ACTIVE AUDIO MODE CONTROL STRIP (Clean, appears only when this module's Audio Mode is active) */}
            {isAudioPlaying && (!isMinimized || isFocused) && (
                <div
                    className={`relative z-10 px-3 sm:px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${
                        isDarkMode
                            ? 'bg-amber-950/20 border-amber-500/25 text-slate-200'
                            : 'bg-amber-50/80 border-amber-200 text-slate-800'
                    }`}
                >
                    <div className="flex items-center gap-2 min-w-0 font-mono text-[11px]">
                        <Headphones size={12} className="text-amber-400 shrink-0" />
                        <span className="truncate font-medium text-amber-300">
                            {audioState.profileLabel}
                        </span>
                        <span className="hidden sm:inline text-slate-500" aria-hidden="true">·</span>
                        <span className="hidden sm:inline text-slate-400 tabular-nums shrink-0">
                            {audioState.tuningSummary}
                        </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                const next = !cueCfg.voiceEnabled;
                                sensoryCueEngine.updateConfig({ voiceEnabled: next });
                                if (next) sensoryCueEngine.speak('Voice on', { interrupt: true });
                            }}
                            className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                                cueCfg.voiceEnabled
                                    ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                                    : isDarkMode
                                        ? 'border-slate-800 bg-slate-900/70 text-slate-400'
                                        : 'border-slate-300 bg-white text-slate-500'
                            }`}
                        >
                            <MessageSquare size={11} />
                            <span>Voice {cueCfg.voiceEnabled ? 'On' : 'Off'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                const next = !cueCfg.chimesEnabled;
                                sensoryCueEngine.updateConfig({ chimesEnabled: next });
                                if (next) sensoryCueEngine.playChime('crystal', { force: true, gainScale: 0.7 });
                            }}
                            className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                                cueCfg.chimesEnabled
                                    ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                                    : isDarkMode
                                        ? 'border-slate-800 bg-slate-900/70 text-slate-400'
                                        : 'border-slate-300 bg-white text-slate-500'
                            }`}
                        >
                            {cueCfg.chimesEnabled ? <Volume2 size={11} /> : <VolumeX size={11} />}
                            <span>Cues {cueCfg.chimesEnabled ? 'On' : 'Off'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => moduleAudioEngine.stop()}
                            className="h-7 px-2 inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 text-[11px] font-medium transition-colors whitespace-nowrap"
                            title="Stop Audio Mode"
                        >
                            <Square size={9} fill="currentColor" />
                            <span>Stop</span>
                        </button>
                    </div>
                </div>
            )}

            {/* CONTENT BODY */}
            {(!isMinimized || isFocused) && (
                <div className="relative min-h-[160px] z-10 flex-1 p-3 sm:p-5 min-w-0 overflow-x-clip">
                    {isPowered ? (
                        <div className="min-w-0 w-full">
                            {children}
                        </div>
                    ) : (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                            <span className="text-xs font-mono text-slate-400 flex items-center gap-2">
                                <Power size={13} /> Instrument Standby
                            </span>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
