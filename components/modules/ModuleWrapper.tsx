import React, { Component, ErrorInfo, ReactNode, useContext } from 'react';
import { 
    ShieldAlert, 
    RotateCcw, 
    Maximize2, 
    Minimize2, 
    Power, 
    Info, 
    GripVertical 
} from 'lucide-react';
import { StyleContext, DEFAULT_UI_CONFIG } from '../system/StyleEditor';

// Define the Theme/Mode types to match your App.tsx
interface ThemeProps {
    mode: {
        card: string;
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
    // Drag and Drop props
    onDragStart?: (e: React.DragEvent, index: number) => void;
    onDragOver?: (e: React.DragEvent, index: number) => void;
    onDrop?: (e: React.DragEvent, index: number) => void;
    index: number;
    isDragOver?: boolean;
    // Content Injection
    headerContent?: ReactNode;
    customControls?: ReactNode;
}

// Internal functional component for logic
const ModuleWrapperInner: React.FC<ModuleWrapperProps & { hasError: boolean, error: Error | null, resetError: () => void }> = ({
    id, title, subtitle, icon, children, isMinimized, isPowered, 
    onToggleMinimize, onTogglePower, onOpenInfo, 
    mode, index, isDragOver, 
    onDragStart, onDragOver: onDragOverProp, onDrop,
    headerContent, customControls,
    hasError, error, resetError,
    isDarkMode // Used in border color calculation
}) => {
    const uiConfig = useContext(StyleContext) || DEFAULT_UI_CONFIG;

    // Dynamic Styles based on state
    const primaryColor = uiConfig.primaryColor;
    
    // Fallback logic for border color:
    const fallbackRgb = isDarkMode ? '255, 255, 255' : '0, 0, 0';
    const borderRgb = uiConfig.borderRgb || fallbackRgb;
    
    // Construct RGBA.
    const borderColor = hasError 
        ? 'rgba(239,68,68,0.5)' 
        : isDragOver 
            ? primaryColor
            : `rgba(${borderRgb}, ${uiConfig.borderOpacity})`;

    const opacity = isPowered ? 'opacity-100' : 'opacity-60 grayscale';
    
    const bgColor = `rgba(${uiConfig.cardRgb}, ${uiConfig.bgOpacity})`;
    const headerBgColor = `rgba(${uiConfig.cardRgb}, ${uiConfig.headerOpacity})`;
    
    // Shadow Logic (using new shadowOpacity)
    // Scale shadow size with glowIntensity, but use shadowOpacity for alpha
    const shadowSize = 10 + (uiConfig.glowIntensity * 40);
    const shadow = isDragOver
        ? `0 0 20px ${primaryColor}50`
        : uiConfig.shadowOpacity > 0 
            ? `0 4px ${shadowSize}px rgba(0,0,0,${uiConfig.shadowOpacity})`
            : 'none';

    // Texture
    let textureStyle: React.CSSProperties = {};
    if (uiConfig.texture === 'GRID') {
        textureStyle = { backgroundImage: `radial-gradient(${primaryColor}30 1px, transparent 1px)`, backgroundSize: '20px 20px', opacity: uiConfig.textureOpacity };
    } else if (uiConfig.texture === 'DOTS') {
        textureStyle = { backgroundImage: `radial-gradient(${uiConfig.secondaryColor}40 1px, transparent 1px)`, backgroundSize: '10px 10px', opacity: uiConfig.textureOpacity };
    } else if (uiConfig.texture === 'SCANLINE') {
        textureStyle = { backgroundImage: `linear-gradient(to bottom, transparent 50%, ${primaryColor}20 50%)`, backgroundSize: '100% 4px', opacity: uiConfig.textureOpacity };
    } else if (uiConfig.texture === 'NOISE') {
        textureStyle = { backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)' opacity='0.5'/%3E%3C/svg%3E")`, opacity: uiConfig.textureOpacity * 2 };
    }

    // Noise Grain Overlay (Separate from Texture)
    let noiseOverlay: React.CSSProperties = {};
    if (uiConfig.noiseIntensity > 0) {
            noiseOverlay = {
                backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)' opacity='${uiConfig.noiseIntensity}'/%3E%3C/svg%3E")`,
                opacity: 1,
                pointerEvents: 'none'
            };
    }

    // Reflection LAYER
    const reflectionStyle: React.CSSProperties = uiConfig.glassReflection > 0 ? {
        background: `linear-gradient(135deg, rgba(255,255,255,${uiConfig.glassReflection * 0.1}) 0%, rgba(255,255,255,0) 40%, rgba(255,255,255,0) 100%)`,
        pointerEvents: 'none'
    } : {};

    // Chromatic Aberration (Glitch)
    const textShadow = uiConfig.chromaticAberration > 0 
        ? `${uiConfig.chromaticAberration}px 0 rgba(255,0,0,0.5), -${uiConfig.chromaticAberration}px 0 rgba(0,0,255,0.5)` 
        : 'none';
    
    // Saturation & Blur
    const blurFilter = uiConfig.backdropBlur > 0 ? `blur(${uiConfig.backdropBlur}px)` : '';
    const satFilter = `saturate(${uiConfig.saturation})`;
    const backdropFilter = `${blurFilter} ${satFilter}`.trim();

    const wrapperStyle: React.CSSProperties = {
        borderWidth: '1px',
        borderStyle: 'solid',
        borderColor: hasError ? 'rgba(239,68,68,0.5)' : borderColor,
        backgroundColor: bgColor,
        backdropFilter,
        WebkitBackdropFilter: backdropFilter, // Safari support
        borderRadius: `${uiConfig.borderRadius}px`,
        boxShadow: shadow,
        fontFamily: uiConfig.fontTheme === 'SPIRITUAL' ? '"Cinzel", serif' : uiConfig.fontTheme === 'CYBER' ? '"Share Tech Mono", monospace' : '"Space Grotesk", sans-serif',
        transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
    };

    const headerStyle: React.CSSProperties = {
        borderColor: hasError ? 'rgba(239,68,68,0.2)' : borderColor,
        backgroundColor: headerBgColor, 
        paddingLeft: `${uiConfig.padding + 4}px`, 
        paddingRight: `${uiConfig.padding + 4}px`,
        paddingTop: `${Math.max(8, uiConfig.padding - 4)}px`,
        paddingBottom: `${Math.max(8, uiConfig.padding - 4)}px`,
        // Zen Mode Logic: Hidden by default if enabled, shown on hover
        opacity: uiConfig.zenMode ? 0 : 1, 
        pointerEvents: uiConfig.zenMode ? 'none' : 'auto',
        transition: 'opacity 0.3s ease-in-out'
    };

    return (
        <div 
            className={`relative flex flex-col overflow-hidden group ${opacity} transition-all duration-300`}
            style={wrapperStyle}
            onDragOver={(e) => onDragOverProp && onDragOverProp(e, index)}
            onDrop={(e) => onDrop && onDrop(e, index)}
        >
            <style>{`
                @keyframes breathe-border {
                    0% { border-color: ${borderColor}; box-shadow: ${shadow}; }
                    100% { border-color: ${uiConfig.primaryColor}60; box-shadow: 0 0 15px ${uiConfig.primaryColor}40; }
                }
                /* Zen Mode Hover override */
                .group:hover > .module-header {
                    opacity: 1 !important;
                    pointer-events: auto !important;
                }
            `}</style>

            {/* HOLO-TEXTURE LAYER */}
            {uiConfig.texture !== 'NONE' && (
                <div className="absolute inset-0 pointer-events-none z-0" style={textureStyle} />
            )}

            {/* NOISE GRAIN LAYER */}
            {uiConfig.noiseIntensity > 0 && (
                <div className="absolute inset-0 pointer-events-none z-0 mix-blend-overlay" style={noiseOverlay} />
            )}

            {/* REFLECTION LAYER */}
            {uiConfig.glassReflection > 0 && (
                <div className="absolute inset-0 pointer-events-none z-0" style={reflectionStyle} />
            )}

            {/* HEADER (Always Visible, even during crash) */}
            <div 
                className={`module-header flex items-center justify-between select-none border-b transition-colors relative z-10`}
                style={headerStyle}
            >
                <div className="flex items-center gap-3">
                        {/* Drag Handle */}
                        <div 
                        draggable
                        onDragStart={(e) => onDragStart && onDragStart(e, index)}
                        className="cursor-grab active:cursor-grabbing p-1 hover:bg-white/5 rounded transition-colors"
                        >
                        <GripVertical size={14} className={mode.muted} />
                        </div>

                    {/* Module Icon */}
                    {icon && (
                        <div className={`flex items-center justify-center ${hasError ? 'text-red-500' : ''}`} style={{ color: !hasError ? primaryColor : undefined }}>
                            {icon}
                        </div>
                    )}

                    <div className="flex flex-col">
                        <span 
                            className={`text-[10px] font-black uppercase tracking-[0.2em] ${hasError ? 'text-red-500' : mode.text}`}
                            style={{ textShadow }}
                        >
                            {title}
                        </span>
                        {/* Subtitle */}
                        {!hasError && subtitle && (
                            <span className={`text-[8px] ${mode.muted} uppercase tracking-wider font-medium`}>{subtitle}</span>
                        )}
                        {hasError && <span className="text-[8px] text-red-500/60 font-mono">SYSTEM FAILURE</span>}
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {/* Header Content (BPM Badges etc) - Only show if healthy & powered */}
                    {isPowered && !hasError && headerContent && (
                        <div className="mr-2 hidden sm:block animate-in fade-in duration-300">
                            {headerContent}
                        </div>
                    )}

                    {/* Custom Controls (Audio toggles etc) */}
                    {isPowered && !hasError && customControls && (
                        <div className="flex items-center gap-2 mr-2 border-r border-white/10 pr-2">
                            {customControls}
                        </div>
                    )}

                    <button onClick={onOpenInfo} className={`p-2 rounded-full ${mode.iconBg} ${mode.muted} hover:text-white transition-colors`}>
                        <Info size={12} />
                    </button>
                    <button onClick={() => onToggleMinimize(id)} className={`p-2 rounded-full ${mode.iconBg} ${mode.muted} hover:text-white transition-colors`}>
                        {isMinimized ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
                    </button>
                    
                    {onTogglePower && (
                        <button 
                            onClick={() => onTogglePower(id)} 
                            className={`p-2 rounded-full transition-colors`}
                            style={{ 
                                backgroundColor: isPowered ? `${primaryColor}15` : 'rgba(239, 68, 68, 0.1)',
                                color: isPowered ? primaryColor : '#ef4444' 
                            }}
                            title={isPowered ? "Power Off Module" : "Power On Module"}
                        >
                            <Power size={12} />
                        </button>
                    )}
                </div>
            </div>

            {/* CONTENT BODY */}
            {!isMinimized && (
                <div 
                    className="relative min-h-[160px] z-10"
                    style={{ padding: `${uiConfig.padding}px` }}
                >
                    {hasError ? (
                        // === CRASH UI ===
                        <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-950/10 p-6 text-center animate-in fade-in duration-300 rounded-b-[inherit] z-50 backdrop-blur-sm">
                            <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center mb-4 border border-red-500/20">
                                <ShieldAlert className="text-red-500" size={24} />
                            </div>
                            <h3 className="text-red-400 font-bold uppercase tracking-widest text-xs mb-2">
                                Containment Breach
                            </h3>
                            <p className="text-red-500/60 text-[10px] font-mono mb-6 max-w-[250px] break-words">
                                {error?.message || "Unknown Runtime Exception"}
                            </p>
                            <button 
                                onClick={resetError}
                                className="flex items-center gap-2 px-6 py-2 bg-red-500 text-white text-[10px] font-bold uppercase tracking-widest rounded-full shadow-lg shadow-red-900/20 hover:bg-red-600 transition-all active:scale-95"
                            >
                                <RotateCcw size={12} /> Reboot System
                            </button>
                        </div>
                    ) : (
                        // === NORMAL UI ===
                        // Only render children if powered on to save resources
                        isPowered ? (
                            <div className="animate-in fade-in duration-500">
                                {children}
                            </div>
                        ) : (
                            <div className="absolute inset-0 flex items-center justify-center bg-black/5 backdrop-blur-[1px]">
                                <span className={`text-[10px] font-bold uppercase tracking-widest ${mode.muted} flex items-center gap-2`}>
                                    <Power size={12} /> System Offline
                                </span>
                            </div>
                        )
                    )}
                </div>
            )}
        </div>
    );
};

// Error Boundary Wrapper
interface State {
    hasError: boolean;
    error: Error | null;
}

export class ModuleWrapper extends Component<ModuleWrapperProps, State> {
    state: State = { hasError: false, error: null };

    static getDerivedStateFromError(error: Error): State {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        console.error(`[BLAST SHIELD] Module '${this.props.id}' containment breach:`, error, errorInfo);
    }

    handleReset = () => {
        this.setState({ hasError: false, error: null });
    };

    render() {
        return (
            <ModuleWrapperInner 
                {...this.props} 
                hasError={this.state.hasError} 
                error={this.state.error} 
                resetError={this.handleReset} 
            />
        );
    }
}