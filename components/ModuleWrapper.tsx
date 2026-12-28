import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { createPortal } from 'react-dom';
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
    Square,
    ChevronDown,
    BookOpen
} from 'lucide-react';
import { StyleContext, DEFAULT_UI_CONFIG } from './system/StyleEditor';
import { moduleAudioEngine, ModuleAudioState } from '../services/moduleAudioEngine';
import { sensoryCueEngine, SensoryCueConfig } from '../services/sensoryCueEngine';
import { CoachingCueBar } from './shared/ModuleTemplatePrimitives';
import { CalmText } from './shared/CalmText';
import { VoiceCustomizerPanel } from './shared/VoiceCustomizerPanel';
import { ModuleHowToDrawer } from './shared/ModuleHowToDrawer';
import { getModuleHowToGuide, ModuleHowToGuide } from '../data/moduleHowToGuides';
import { getModuleIntuitiveCopy } from '../data/moduleIntuitiveCopy';
import { MODULE_MAP } from '../config/moduleCatalog';
import { GlobalLensContext, LensText, pickLens } from './shared/lens';
import { ModuleAudioPopover } from './shared/ModuleAudioPopover';
import { InstrumentJourneyStrip, JourneyGoalChip } from './journey/InstrumentJourneyStrip';
import { journeySpecOf } from '../config/instrumentJourneys';
import { instrumentJourney } from '../services/instrumentJourney';
import { alienAudioEngine } from '../services/alienAudioEngine';
import { InstrumentMoreMenu } from './shared/InstrumentMoreMenu';

export interface ModuleFocusContextValue {
    focusedModuleId: string | null;
    setFocusedModuleId: (id: string | null) => void;
    isDarkMode: boolean;
}

export const ModuleFocusContext = createContext<ModuleFocusContextValue>({
    focusedModuleId: null,
    setFocusedModuleId: () => {},
    isDarkMode: true
});

/** Broadcasts the enclosing module's catalog ID to shared child panels (e.g., DualLensPanel). */
export const ModuleIdContext = createContext<string | null>(null);

/** When true, ModuleWrapper strips outer card borders, drag grip, minimize & power buttons for clean suite-tab embedding. */
export const EmbeddedInSuiteContext = createContext<boolean>(false);

/**
 * Portal slots in the one title row of an open Lab instrument, at every screen size:
 * the instrument's name (which opens the list of its suite), its one live number, and its
 * Audio, Guide, Info and Full Screen controls.
 */
export const SuiteHeaderTitleSlotContext = createContext<HTMLDivElement | null>(null);
export const SuiteHeaderReadoutSlotContext = createContext<HTMLDivElement | null>(null);
export const SuiteHeaderActionsSlotContext = createContext<HTMLDivElement | null>(null);

/**
 * True while a consolidated suite is shown as its own Lab page. The suite's outer card
 * then drops its header (the Lab page bar carries Back, the suite name and its guide),
 * so an instrument sits under one header instead of three.
 */
export const SuitePageContext = createContext<boolean>(false);

interface ThemeProps {
    mode: {
        text: string;
        muted: string;
        iconBg: string;
        modalBorder: string;
    };
    isDarkMode?: boolean;
}

export interface ModuleAudioOverride {
    active: boolean;
    onToggle: () => void;
    onStop?: () => void;
    /** Report this module as actively emitting audio in the InstrumentRail sidebar (defaults to active). */
    reportInRail?: boolean;
    /** Optional callback invoked if another module's audio starts and should preempt this native synth. */
    onPreempt?: () => void;
    buttonLabel?: string;
    profileLabel: string;
    tuningSummary?: string;
}

interface ModuleWrapperProps extends ThemeProps {
    id: string;
    /** Plain string, or one string per lens. In Intuitive the plain title from data/moduleIntuitiveCopy wins. */
    title: string | LensText;
    subtitle?: string | LensText;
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
    /** Binds the single unified header Audio button to a module's native synth/chime engine instead of the universal drone. */
    audioOverride?: ModuleAudioOverride;
    /** Accepted for call-site compatibility; modules spread `theme` in, but the wrapper styles itself from `mode`. */
    theme?: unknown;
    /** Optional 1-line mechanistic coaching cue rendered cleanly at the base of the instrument. */
    coachingCue?: string | LensText;
    coachingPrefix?: string | LensText;
    coachingAccentColor?: string;
    /** Optional custom accent hex or normalized 0..1 intensity for the automatic Eyes-Closed peripheral halo. */
    haloAccentHex?: string;
    haloIntensity?: number;
    /** Optional per-module override or enrichment for the collapsible inline "How to Use" quick-start drawer. */
    howToUse?: Partial<ModuleHowToGuide>;
    /** The instrument's own number for its journey (config/instrumentJourneys.ts); null while it has none. */
    journeyValue?: number | null;
    /** The journey this view follows, when it is not the instrument's own (VIEW_JOURNEYS). */
    journeyId?: string;
    /** The instrument carries its own goal, sound button and Stop, so the shell's sound strip and journey strip stay away. */
    bare?: boolean;
    /** Distilled: no guide, info and full screen menu either. */
    hideMoreMenu?: boolean;
    /** Hide the outer universal Audio button (used by tabbed suite shells whose active sub-module provides its own Audio control). */
    hideAudioButton?: boolean;
    /** On mobile (<sm), omit Minimize/Power chrome and label Audio/Guide for primary single-card consoles. */
    hideMobileWindowControls?: boolean;
}

export const ModuleWrapper: React.FC<ModuleWrapperProps> = ({
    id, title: titleProp, subtitle: subtitleProp, icon, children, isMinimized, isPowered,
    onToggleMinimize, onTogglePower, onOpenInfo,
    index, isDragOver,
    onDragStart, onDragOver: onDragOverProp, onDrop,
    headerContent, customControls,
    audioOverride,
    coachingCue: coachingCueProp,
    coachingPrefix: coachingPrefixProp,
    coachingAccentColor,
    haloAccentHex,
    haloIntensity: haloIntensityProp,
    howToUse,
    journeyValue,
    journeyId = id,
    bare = false,
    hideMoreMenu = false,
    hideAudioButton = false,
    hideMobileWindowControls = false,
    isDarkMode: isDarkModeProp
}) => {
    const uiConfig = useContext(StyleContext) || DEFAULT_UI_CONFIG;
    const {
        focusedModuleId,
        setFocusedModuleId,
        isDarkMode: ctxDarkMode
    } = useContext(ModuleFocusContext);

    const isDarkMode = isDarkModeProp ?? ctxDarkMode;
    const isEmbedded = useContext(EmbeddedInSuiteContext);
    const isSuitePage = useContext(SuitePageContext);
    const suiteActionsSlot = useContext(SuiteHeaderActionsSlotContext);
    const suiteReadoutSlot = useContext(SuiteHeaderReadoutSlotContext);

    // ── Lens-aware frame copy ──────────────────────────────────────────────
    const { globalLens } = useContext(GlobalLensContext);
    const isIntuitive = globalLens === 'INTUITIVE';
    const intuitiveCopy = getModuleIntuitiveCopy(id);
    const resolveText = (v: string | LensText | undefined): string | undefined =>
        v === undefined ? undefined : typeof v === 'string' ? v : pickLens(globalLens, v);
    const catalogEntry = MODULE_MAP[id];
    const title = isIntuitive
        ? intuitiveCopy?.title || resolveText(titleProp) || ''
        : globalLens === 'FRONTIER' && typeof titleProp === 'object' && titleProp.frontier
          ? resolveText(titleProp) || ''
          : catalogEntry?.shortTitle || resolveText(titleProp) || '';
    const subtitle = resolveText(subtitleProp);
    const coachingCue = resolveText(coachingCueProp);
    const coachingPrefix = resolveText(coachingPrefixProp);
    const isFocused = focusedModuleId === id;

    const [audioState, setAudioState] = useState<ModuleAudioState>(() => moduleAudioEngine.getState());
    const [cueCfg, setCueCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
    const [showVoiceStudio, setShowVoiceStudio] = useState<boolean>(false);
    const [showHowTo, setShowHowTo] = useState<boolean>(false);

    const resolvedHowToGuide = React.useMemo(() => {
        const base = getModuleHowToGuide(id, howToUse);
        if (!isIntuitive || !intuitiveCopy) return base;
        // Intuitive: plain guide replaces the technical one (keeps colour and eyes-closed badge).
        return {
            ...base,
            ...intuitiveCopy.howTo,
            sensorNote: intuitiveCopy.howTo.sensorNote ?? 'Heart strap or demo mode',
            tips: intuitiveCopy.howTo.tips,
            shortcuts: undefined
        };
    }, [id, howToUse, isIntuitive, intuitiveCopy]);

    const handleToggleHowTo = () => {
        if (isMinimized && !isFocused) {
            onToggleMinimize(id);
            setShowHowTo(true);
            return;
        }
        setShowHowTo(prev => !prev);
    };

    useEffect(() => moduleAudioEngine.subscribe(setAudioState), []);
    useEffect(() => sensoryCueEngine.subscribe(setCueCfg), []);

    const isUniversalAudioPlaying =
        !audioOverride && isPowered && !audioState.isNativeOverride && audioState.activeModuleId === id;
    const isAudioPlaying = audioOverride
        ? isPowered && audioOverride.active
        : isUniversalAudioPlaying;

    // ── The instrument's own journey ───────────────────────────────────────
    const journeySpec = journeySpecOf(journeyId);
    const isJourneyOpen = Boolean(journeySpec) && isPowered && (isFocused || (isEmbedded && isSuitePage));

    useEffect(() => {
        if (isJourneyOpen && journeyValue !== undefined) instrumentJourney.report(journeyId, journeyValue);
    }, [journeyId, isJourneyOpen, journeyValue]);

    useEffect(() => {
        if (!isJourneyOpen) return;
        instrumentJourney.open(journeyId);
        return () => instrumentJourney.close(journeyId);
    }, [journeyId, isJourneyOpen]);

    // Arriving at the instrument's own goal sounds once, in the person's chosen key
    useEffect(() => {
        if (!isJourneyOpen || !isAudioPlaying || journeySpec.ownCue) return;
        return instrumentJourney.onGoal(goalId => {
            if (goalId === journeyId) alienAudioEngine.playKeyLockedCue('lock', 0.9);
        });
    }, [journeyId, isJourneyOpen, isAudioPlaying, journeySpec]);

    const haloActive =
        isPowered && cueCfg.visualPulseEnabled && (isAudioPlaying || isFocused);
    const [liveHalo, setLiveHalo] = useState<number>(() => moduleAudioEngine.getHaloIntensity());

    useEffect(() => {
        if (!haloActive || haloIntensityProp !== undefined) return;
        return moduleAudioEngine.subscribeHalo(setLiveHalo);
    }, [haloActive, haloIntensityProp]);

    const effectiveHalo = Math.max(0, Math.min(1, haloIntensityProp ?? liveHalo));
    const haloHex = haloAccentHex || (isAudioPlaying ? '#f59e0b' : uiConfig.primaryColor || '#06b6d4');

    const audioProfileLabel = audioOverride ? audioOverride.profileLabel : audioState.profileLabel;
    const audioTuningSummary = audioOverride
        ? audioOverride.tuningSummary || ''
        : audioState.tuningSummary;

    const audioPreemptRef = React.useRef(audioOverride?.onPreempt);
    audioPreemptRef.current = audioOverride?.onPreempt;

    const shouldReportInRail = audioOverride
        ? isPowered && (audioOverride.reportInRail ?? audioOverride.active)
        : false;

    // Sync native audio modules with the global sidebar indicator (without triggering feedback loops)
    useEffect(() => {
        if (!audioOverride) return;
        moduleAudioEngine.setNativeActive(id, shouldReportInRail, {
            profileLabel: audioOverride.profileLabel,
            tuningSummary: audioOverride.tuningSummary,
            onPreempt: audioPreemptRef.current ? () => audioPreemptRef.current?.() : undefined
        });
        return () => {
            moduleAudioEngine.setNativeActive(id, false);
        };
    }, [id, !!audioOverride, shouldReportInRail, audioOverride?.profileLabel, audioOverride?.tuningSummary]);

    // Automatically stop universal module audio if the instrument is powered off
    useEffect(() => {
        if (!isPowered && !audioState.isNativeOverride && audioState.activeModuleId === id) {
            moduleAudioEngine.stop();
        }
    }, [isPowered, audioState.activeModuleId, audioState.isNativeOverride, id]);

    const handleAudioToggle = () => {
        if (audioOverride) {
            // Ensure any running universal drone stops quietly before starting a native synth
            if (!audioOverride.active && audioState.activeModuleId && !audioState.isNativeOverride) {
                moduleAudioEngine.stopQuiet();
            }
            audioOverride.onToggle();
        } else {
            moduleAudioEngine.toggle(id);
        }
    };

    const handleAudioStop = () => {
        if (audioOverride) {
            if (audioOverride.onStop) audioOverride.onStop();
            else if (audioOverride.active) audioOverride.onToggle();
        } else {
            moduleAudioEngine.stop();
        }
    };

    const borderRgb = uiConfig.borderRgb || (isDarkMode ? '148, 163, 184' : '15, 23, 42');
    const borderColor = isDragOver
        ? uiConfig.primaryColor
        : isAudioPlaying
            ? 'rgba(245, 158, 11, 0.45)'
            : haloActive && isFocused
                ? `${haloHex}55`
                : `rgba(${borderRgb}, ${uiConfig.borderOpacity})`;

    const bgColor = `rgba(${uiConfig.cardRgb}, ${uiConfig.bgOpacity})`;
    const headerBgColor = `rgba(${uiConfig.cardRgb}, ${uiConfig.headerOpacity})`;

    const haloAlphaHex = (a: number) =>
        Math.round(Math.max(0, Math.min(1, a)) * 255)
            .toString(16)
            .padStart(2, '0');

    const eyesClosedHaloShadow = haloActive
        ? `inset 0 0 ${Math.round(14 + effectiveHalo * 24)}px ${haloHex}${haloAlphaHex(
              0.08 + effectiveHalo * 0.18
          )}, 0 0 ${Math.round(14 + effectiveHalo * 22)}px ${haloHex}${haloAlphaHex(
              0.08 + effectiveHalo * 0.16
          )}`
        : null;

    const shadow = isDragOver
        ? `0 0 18px ${uiConfig.primaryColor}40`
        : eyesClosedHaloShadow
            ? eyesClosedHaloShadow
            : `inset 0 1px 0 var(--ht-card-rim), var(--ht-surface-shadow)`;

    let textureStyle = {};
    if (uiConfig.texture === 'GRID') {
        textureStyle = { backgroundImage: `radial-gradient(${uiConfig.primaryColor}30 1px, transparent 1px)`, backgroundSize: '20px 20px', opacity: uiConfig.textureOpacity };
    } else if (uiConfig.texture === 'DOTS') {
        textureStyle = { backgroundImage: `radial-gradient(${uiConfig.secondaryColor}40 1px, transparent 1px)`, backgroundSize: '10px 10px', opacity: uiConfig.textureOpacity };
    } else if (uiConfig.texture === 'SCANLINE') {
        textureStyle = { backgroundImage: `linear-gradient(to bottom, transparent 50%, ${uiConfig.primaryColor}20 50%)`, backgroundSize: '100% 4px', opacity: uiConfig.textureOpacity };
    } else if (uiConfig.texture === 'NOISE') {
        textureStyle = { backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)' opacity='0.5'/%3E%3C/svg%3E")`, opacity: uiConfig.textureOpacity * 2 };
    }

    const animDuration = uiConfig.animationSpeed === 'BREATH' ? '6s' : uiConfig.animationSpeed === 'PULSE' ? '2s' : uiConfig.animationSpeed === 'HYPER' ? '0.5s' : '0s';
    const animName = uiConfig.animationSpeed !== 'STILL' ? 'breathe-border' : 'none';

    const fontFamily = uiConfig.fontTheme === 'SPIRITUAL' ? '"Cinzel", serif'
                     : uiConfig.fontTheme === 'CYBER' ? '"JetBrains Mono", ui-monospace, monospace'
                     : 'var(--ht-font-body, "Plus Jakarta Sans", system-ui, sans-serif)';

    const wrapperStyle = isEmbedded
        ? ({
            borderWidth: '0px',
            backgroundColor: 'transparent',
            borderRadius: '0px',
            boxShadow: 'none',
            opacity: 1,
            filter: 'none',
            fontFamily,
            '--mw-border-color': borderColor,
            '--mw-shadow': 'none',
            '--mw-primary-border': `${uiConfig.primaryColor}60`,
            '--mw-primary-glow': `${uiConfig.primaryColor}40`
        } as React.CSSProperties)
        : ({
            borderWidth: '1px',
            borderStyle: 'solid',
            borderColor,
            backgroundColor: bgColor,
            backdropFilter: uiConfig.backdropBlur > 0 ? `blur(${uiConfig.backdropBlur}px)` : undefined,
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
        } as React.CSSProperties);

    const headerStyle: React.CSSProperties = isEmbedded
        ? {
            borderColor,
            backgroundColor: 'rgb(var(--ht-card-inner-rgb) / 0.52)'
        }
        : {
            borderColor,
            backgroundColor: headerBgColor
        };

    const ctrlBtnClass = `h-8 w-8 sm:h-7 sm:w-7 flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
        isDarkMode
            ? 'border-slate-800/90 bg-slate-900/70 text-slate-400 hover:text-slate-100 hover:border-slate-700'
            : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:border-slate-300'
    }`;

    const hasSuiteHeaderRow = Boolean(isEmbedded && !isFocused && suiteActionsSlot);
    const isGuideOpen = showHowTo && (!isMinimized || isFocused);

    if (isSuitePage && !isEmbedded && !isFocused) {
        return (
            <div id={`module-${id}`} className="relative w-full max-w-full min-w-0">
                <ModuleIdContext.Provider value={id}>
                    <div className="min-w-0 w-full space-y-3">{children}</div>
                </ModuleIdContext.Provider>
            </div>
        );
    }

    return (
        <div
            id={isFocused ? undefined : `module-${id}`}
            className={`relative flex flex-col overflow-hidden group scroll-mt-20 md:scroll-mt-32 h-full w-full max-w-full ${isEmbedded ? '' : 'heart-module-card'}`}
            style={wrapperStyle}
            onDragOver={(e) => onDragOverProp && onDragOverProp(e, index)}
            onDrop={(e) => onDrop && onDrop(e, index)}
        >
            {/* HOLO-TEXTURE LAYER */}
            {uiConfig.texture !== 'NONE' && (
                <div className="absolute inset-0 pointer-events-none z-0" style={textureStyle} />
            )}

            {/* OPEN LAB INSTRUMENT: its number and controls sit in the page's one title row */}
            {hasSuiteHeaderRow && <h2 className="sr-only">{title}</h2>}
            {hasSuiteHeaderRow &&
                suiteReadoutSlot &&
                isPowered &&
                headerContent !== undefined &&
                createPortal(
                    isJourneyOpen ? <JourneyGoalChip id={journeyId} isDarkMode={isDarkMode} readout={headerContent} /> : headerContent,
                    suiteReadoutSlot
                )}
            {hasSuiteHeaderRow &&
                suiteActionsSlot &&
                createPortal(
                    <>
                        {isPowered && !hideAudioButton && (
                            <ModuleAudioPopover
                                mode="module"
                                simple={bare}
                                iconOnlyButton
                                moduleId={id}
                                moduleTitle={title}
                                isAudioPlaying={isAudioPlaying}
                                onToggleAudio={handleAudioToggle}
                                onStopAudio={handleAudioStop}
                                buttonLabel={audioOverride?.buttonLabel}
                                profileLabel={audioOverride?.profileLabel || audioProfileLabel || 'Live Biophysical Audio Mode'}
                                tuningSummary={audioTuningSummary}
                                isDarkMode={isDarkMode}
                                globalLens={globalLens}
                            />
                        )}
                        {!hideMoreMenu && <InstrumentMoreMenu
                            title={title}
                            isDarkMode={isDarkMode}
                            isGuideOpen={isGuideOpen}
                            guideId={`howto-${id}`}
                            onToggleGuide={handleToggleHowTo}
                            onOpenInfo={onOpenInfo}
                            onFullScreen={() => setFocusedModuleId(id)}
                        />}
                    </>,
                    suiteActionsSlot
                )}

            {/* INSTRUMENT HEADER */}
            <div
                className={`${hasSuiteHeaderRow ? 'hidden' : 'flex'} flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-start sm:justify-between gap-x-3 gap-y-2 ${
                    isEmbedded ? 'px-3 py-2' : 'px-3 sm:px-4 py-2.5'
                } select-none border-b transition-colors relative z-10 min-w-0`}
                style={headerStyle}
            >
                <div className="flex items-start gap-2 sm:gap-2.5 w-full sm:w-auto sm:min-w-[min(220px,100%)] sm:flex-1">
                    {!isFocused && !isEmbedded && (
                        <div
                            draggable
                            onDragStart={(e) => onDragStart && onDragStart(e, index)}
                            className={`hidden sm:flex cursor-grab active:cursor-grabbing p-1 -ml-1 mt-0.5 rounded transition-colors shrink-0 ${
                                isDarkMode ? 'hover:bg-white/5 text-slate-600 hover:text-slate-400' : 'hover:bg-slate-900/5 text-slate-400'
                            }`}
                            title="Drag to reorder instrument"
                        >
                            <GripVertical size={13} />
                        </div>
                    )}

                    {icon && (
                        <div className="flex items-center justify-center shrink-0 mt-0.5" style={{ color: uiConfig.primaryColor }}>
                            {icon}
                        </div>
                    )}

                    <div className="flex flex-col min-w-0 flex-1">
                        <h2
                            title={subtitle}
                            className={`heart-instrument-title text-[15px] font-semibold tracking-tight leading-snug break-words ${
                                isDarkMode ? 'text-slate-100' : 'text-slate-900'
                            }`}
                        >
                            {title}
                        </h2>
                    </div>
                </div>

                <div className="flex items-center gap-1.5 max-w-full flex-wrap w-full sm:w-auto sm:ml-auto justify-start sm:justify-end">
                    {isPowered && headerContent && (
                        <div className="mr-1 hidden md:block">
                            {headerContent}
                        </div>
                    )}

                    {isPowered && customControls && (
                        <div className={`flex flex-wrap items-center gap-1.5 mr-1 border-r pr-1.5 ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
                            {customControls}
                        </div>
                    )}

                    {/* UNIFIED PER-MODULE AUDIO SPLIT BUTTON + PORTAL POPOVER */}
                    {isPowered && !hideAudioButton && (
                        <ModuleAudioPopover
                            mode="module"
                            simple={bare}
                            moduleId={id}
                            moduleTitle={title}
                            isAudioPlaying={isAudioPlaying}
                            onToggleAudio={handleAudioToggle}
                            onStopAudio={handleAudioStop}
                            buttonLabel={audioOverride?.buttonLabel}
                            profileLabel={audioOverride?.profileLabel || audioProfileLabel || 'Live Biophysical Audio Mode'}
                            tuningSummary={audioTuningSummary}
                            isDarkMode={isDarkMode}
                            globalLens={globalLens}
                            compactOnMobile={hideMobileWindowControls}
                        />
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
                        onClick={handleToggleHowTo}
                        className={`h-8 sm:h-7 px-2 inline-flex items-center gap-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                            showHowTo && (!isMinimized || isFocused)
                                ? isDarkMode
                                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                                    : 'border-cyan-500 bg-cyan-50 text-cyan-800'
                                : isDarkMode
                                    ? 'border-slate-800/90 bg-slate-900/70 text-slate-400 hover:text-slate-100 hover:border-slate-700'
                                    : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:border-slate-300'
                        }`}
                        title={showHowTo ? 'Hide How to Use Guide' : 'Show Quick-Start How to Use Guide'}
                        aria-label={showHowTo ? `Hide how to use guide for ${title}` : `Show how to use guide for ${title}`}
                        aria-expanded={showHowTo && (!isMinimized || isFocused)}
                        aria-controls={`howto-${id}`}
                    >
                        <BookOpen size={12} />
                        <span className="md:hidden">Guide</span>
                        <span className="hidden md:inline">How to Use</span>
                    </button>

                    <button
                        type="button"
                        onClick={onOpenInfo}
                        className={ctrlBtnClass}
                        title="Full Physics & Theory Documentation"
                        aria-label="Full Physics and Theory Documentation"
                    >
                        <Info size={13} />
                    </button>

                    {!isFocused && !isEmbedded && (
                        <button
                            type="button"
                            onClick={() => onToggleMinimize(id)}
                            className={ctrlBtnClass.replace('flex ', 'hidden sm:flex ')}
                            title={isMinimized ? 'Expand Instrument' : 'Minimize Instrument'}
                            aria-label={isMinimized ? 'Expand Instrument' : 'Minimize Instrument'}
                        >
                            {isMinimized ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
                        </button>
                    )}

                    {onTogglePower && !isEmbedded && (
                        <button
                            type="button"
                            onClick={() => onTogglePower(id)}
                            className="h-8 w-8 sm:h-7 sm:w-7 hidden sm:flex items-center justify-center rounded-lg border transition-colors shrink-0"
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
            {isAudioPlaying && !bare && (!isMinimized || isFocused) && (
                <div
                    className={`${hasSuiteHeaderRow ? 'order-2 ' : ''}relative z-10 px-3 sm:px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${
                        isDarkMode
                            ? 'bg-amber-950/20 border-amber-500/25 text-slate-200'
                            : 'bg-amber-50/80 border-amber-200 text-slate-800'
                    }`}
                >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 font-mono text-[11px]">
                        <Headphones size={12} className={isDarkMode ? 'text-amber-400 shrink-0' : 'text-amber-600 shrink-0'} />
                        <span className={`leading-snug break-words font-medium ${isDarkMode ? 'text-amber-300' : 'text-amber-800'}`}>
                            {audioProfileLabel}
                        </span>
                        {audioTuningSummary && (
                            <>
                                <span className="hidden sm:inline text-slate-500" aria-hidden="true">·</span>
                                <span className={`hidden sm:inline tabular-nums shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                                    {audioTuningSummary}
                                </span>
                            </>
                        )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        <div className="inline-flex items-center">
                            <button
                                type="button"
                                onClick={() => {
                                    const next = !cueCfg.voiceEnabled;
                                    sensoryCueEngine.updateConfig({ voiceEnabled: next });
                                    if (next) sensoryCueEngine.speak('Voice on', { interrupt: true });
                                }}
                                className={`h-7 px-2 inline-flex items-center gap-1 rounded-l-md border border-r-0 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                    cueCfg.voiceEnabled
                                        ? isDarkMode
                                            ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                                            : 'border-amber-400 bg-amber-100/80 text-amber-900'
                                        : isDarkMode
                                            ? 'border-slate-800 bg-slate-900/70 text-slate-400'
                                            : 'border-slate-300 bg-white text-slate-600'
                                }`}
                            >
                                <MessageSquare size={11} />
                                <span>Voice {cueCfg.voiceEnabled ? 'On' : 'Off'}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowVoiceStudio(v => !v)}
                                aria-expanded={showVoiceStudio}
                                aria-label="Customize voice settings"
                                title="Customize Voice"
                                className={`h-7 px-1.5 inline-flex items-center justify-center rounded-r-md border text-[11px] transition-colors ${
                                    showVoiceStudio || cueCfg.voiceEnabled
                                        ? isDarkMode
                                            ? 'border-amber-500/45 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                                            : 'border-amber-400 bg-amber-100/80 text-amber-900 hover:bg-amber-200/70'
                                        : isDarkMode
                                            ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                                            : 'border-slate-300 bg-white text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                <ChevronDown
                                    size={11}
                                    className={`transition-transform ${showVoiceStudio ? 'rotate-180' : ''}`}
                                />
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={() => {
                                const next = !cueCfg.chimesEnabled;
                                sensoryCueEngine.updateConfig({ chimesEnabled: next });
                                if (next) sensoryCueEngine.playChime('crystal', { gainScale: 0.7 });
                            }}
                            className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                                cueCfg.chimesEnabled
                                    ? isDarkMode
                                        ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
                                        : 'border-cyan-400 bg-cyan-50 text-cyan-800'
                                    : isDarkMode
                                        ? 'border-slate-800 bg-slate-900/70 text-slate-400'
                                        : 'border-slate-300 bg-white text-slate-600'
                            }`}
                        >
                            {cueCfg.chimesEnabled ? <Volume2 size={11} /> : <VolumeX size={11} />}
                            <span>Cues {cueCfg.chimesEnabled ? 'On' : 'Off'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleAudioStop}
                            className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                                isDarkMode
                                    ? 'border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                                    : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                            }`}
                            title="Stop Audio Mode"
                        >
                            <Square size={9} fill="currentColor" />
                            <span>Stop</span>
                        </button>
                    </div>
                </div>
            )}

            {/* INLINE VOICE CUSTOMIZER DRAWER (Opened from Active Audio Mode Strip) */}
            {isAudioPlaying && !bare && showVoiceStudio && (!isMinimized || isFocused) && (
                <div
                    className={`${hasSuiteHeaderRow ? 'order-3 sm:order-none ' : ''}relative z-10 px-3 sm:px-4 py-3 border-b ${
                        isDarkMode
                            ? 'bg-[#090d15] border-slate-800/80 text-slate-200'
                            : 'bg-slate-50 border-slate-200 text-slate-800'
                    }`}
                >
                    <VoiceCustomizerPanel isDarkMode={isDarkMode} compact />
                </div>
            )}

            {/* REUSABLE COLLAPSIBLE "HOW TO USE" QUICK-START DRAWER */}
            {showHowTo && (!isMinimized || isFocused) && (
                <ModuleHowToDrawer
                    id={id}
                    title={title}
                    guide={resolvedHowToGuide}
                    isDarkMode={isDarkMode}
                    accentColor={coachingAccentColor || resolvedHowToGuide.accentColor || uiConfig.primaryColor}
                    onClose={() => setShowHowTo(false)}
                    onOpenFullInfo={onOpenInfo}
                />
            )}

            {/* CONTENT BODY */}
            {(!isMinimized || isFocused) && (
                <ModuleIdContext.Provider value={id}>
                    <div
                        className={`${hasSuiteHeaderRow ? 'order-1 ' : ''}relative min-h-[160px] z-10 flex-1 ${
                            isEmbedded && !isFocused ? 'p-2.5 sm:p-5' : 'p-3 sm:p-5'
                        } min-w-0 overflow-x-clip`}
                    >
                        {isPowered ? (
                            <div
                                data-suite-instrument-body={isEmbedded && !isFocused ? 'true' : undefined}
                                className="min-w-0 w-full space-y-3"
                            >
                                {children}
                                {isJourneyOpen && !bare && (
                                    <InstrumentJourneyStrip id={journeyId} isDarkMode={isDarkMode} color={uiConfig.primaryColor} />
                                )}
                                {coachingCue && (
                                    <CoachingCueBar
                                        text={coachingCue}
                                        prefix={coachingPrefix}
                                        accentColor={coachingAccentColor}
                                        isDarkMode={isDarkMode}
                                    />
                                )}
                            </div>
                        ) : (
                            <div className={`absolute inset-0 flex items-center justify-center ${isDarkMode ? 'bg-black/20' : 'bg-slate-100/75'}`}>
                                <span className={`text-xs font-mono flex items-center gap-2 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                                    <Power size={13} /> Instrument Standby
                                </span>
                            </div>
                        )}
                    </div>
                </ModuleIdContext.Provider>
            )}
        </div>
    );
};
