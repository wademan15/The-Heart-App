
import React, { useContext, ReactNode } from 'react';
import { Maximize2, Minimize2, Power, Info, GripVertical } from 'lucide-react';
import { StyleContext, DEFAULT_UI_CONFIG } from './system/StyleEditor';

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
    mode, index, isDragOver, 
    onDragStart, onDragOver: onDragOverProp, onDrop,
    headerContent, customControls,
    isDarkMode
}) => {
    // Connect to the UI Frequency
    const uiConfig = useContext(StyleContext) || DEFAULT_UI_CONFIG;

    // --- DYNAMIC STYLE CONSTRUCTION ---

    // 1. Color & Shadow
    const borderColor = isDragOver 
            ? uiConfig.primaryColor 
            : `rgba(${isDarkMode ? '255, 255, 255' : '0, 0, 0'}, ${uiConfig.borderOpacity})`;

    const bgColor = `rgba(${uiConfig.cardRgb}, ${uiConfig.bgOpacity})`;
    const headerBgColor = `rgba(${uiConfig.cardRgb}, ${uiConfig.headerOpacity})`; 
        
    const shadow = isDragOver
        ? `0 0 20px ${uiConfig.primaryColor}50`
        : uiConfig.glowIntensity > 0 
            ? `0 4px ${20 * uiConfig.glowIntensity}px rgba(0,0,0,${0.2 * uiConfig.glowIntensity})`
            : 'none';

    // 2. Texture Generator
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

    // 3. Animation Logic
    const animDuration = uiConfig.animationSpeed === 'BREATH' ? '6s' : uiConfig.animationSpeed === 'PULSE' ? '2s' : uiConfig.animationSpeed === 'HYPER' ? '0.5s' : '0s';
    const animName = uiConfig.animationSpeed !== 'STILL' ? 'breathe-border' : 'none';

    // 4. Typography
    const fontFamily = uiConfig.fontTheme === 'SPIRITUAL' ? '"Cinzel", serif' 
                     : uiConfig.fontTheme === 'CYBER' ? '"Share Tech Mono", monospace' 
                     : '"Space Grotesk", sans-serif';

    const wrapperStyle = {
        borderWidth: '1px',
        borderStyle: 'solid',
        borderColor: borderColor,
        backgroundColor: bgColor,
        backdropFilter: `blur(${uiConfig.backdropBlur}px)`,
        borderRadius: `${uiConfig.borderRadius}px`,
        boxShadow: shadow,
        opacity: isPowered ? 1 : 0.6,
        filter: isPowered ? 'none' : 'grayscale(100%)',
        transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
        animation: animName !== 'none' ? `${animName} ${animDuration} infinite ease-in-out alternate` : 'none',
        fontFamily: fontFamily,
        '--mw-border-color': borderColor,
        '--mw-shadow': shadow,
        '--mw-primary-border': `${uiConfig.primaryColor}60`,
        '--mw-primary-glow': `${uiConfig.primaryColor}40`
    } as React.CSSProperties;

    const headerStyle: React.CSSProperties = {
        borderColor: borderColor,
        backgroundColor: headerBgColor, 
        paddingLeft: `${uiConfig.padding + 4}px`, 
        paddingRight: `${uiConfig.padding + 4}px`,
        paddingTop: `${Math.max(8, uiConfig.padding - 4)}px`,
        paddingBottom: `${Math.max(8, uiConfig.padding - 4)}px`
    };

    return (
        <div 
            className={`relative flex flex-col overflow-hidden group`}
            style={wrapperStyle}
            onDragOver={(e) => onDragOverProp && onDragOverProp(e, index)}
            onDrop={(e) => onDrop && onDrop(e, index)}
        >

            {/* HOLO-TEXTURE LAYER */}
            {uiConfig.texture !== 'NONE' && (
                <div className="absolute inset-0 pointer-events-none z-0" style={textureStyle} />
            )}

            {/* HEADER */}
            <div 
                className={`flex items-center justify-between select-none border-b transition-colors relative z-10`}
                style={headerStyle}
            >
                <div className="flex items-center gap-3">
                     <div 
                        draggable
                        onDragStart={(e) => onDragStart && onDragStart(e, index)}
                        className="cursor-grab active:cursor-grabbing p-1 hover:bg-white/5 rounded transition-colors"
                     >
                        <GripVertical size={14} className={mode.muted} />
                     </div>

                    {icon && (
                        <div className={`flex items-center justify-center`} style={{ color: uiConfig.primaryColor }}>
                            {icon}
                        </div>
                    )}

                    <div className="flex flex-col">
                        <span className={`text-[10px] font-black uppercase tracking-[0.2em] ${mode.text}`}>
                            {title}
                        </span>
                        {subtitle && (
                            <span className={`text-[8px] ${mode.muted} uppercase tracking-wider font-medium`}>{subtitle}</span>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {isPowered && headerContent && (
                        <div className="mr-2 hidden sm:block animate-in fade-in duration-300">
                            {headerContent}
                        </div>
                    )}

                    {isPowered && customControls && (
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
                                backgroundColor: isPowered ? `${uiConfig.primaryColor}15` : 'rgba(239, 68, 68, 0.1)',
                                color: isPowered ? uiConfig.primaryColor : '#ef4444' 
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
                    {isPowered ? (
                        <div className="animate-in fade-in duration-500">
                            {children}
                        </div>
                    ) : (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/5 backdrop-blur-[1px]">
                            <span className={`text-[10px] font-bold uppercase tracking-widest ${mode.muted} flex items-center gap-2`}>
                                <Power size={12} /> System Offline
                            </span>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
