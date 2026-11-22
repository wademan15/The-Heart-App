import React, { useContext } from 'react';
import { motion } from 'framer-motion';
import { StyleContext, DEFAULT_UI_CONFIG } from '../system/StyleEditor';
import { CustomHeart } from './CustomHeart';

interface Props {
    mode: any;
}

const VariantContainer = ({ label, children, mode }: { label: string, mode: any } & React.PropsWithChildren) => (
    <div className={`flex flex-col items-center gap-4 p-8 rounded-3xl border border-dashed ${mode.modalBorder} hover:bg-white/5 transition-colors group relative`}>
        <div className="absolute top-4 left-4 text-[10px] font-mono text-slate-500 uppercase tracking-widest opacity-50 group-hover:opacity-100">{label}</div>
        {children}
    </div>
);

export const LogoShowcase: React.FC<Props> = ({ mode }) => {
    const uiConfig = useContext(StyleContext) || DEFAULT_UI_CONFIG;
    const color = uiConfig.primaryColor;

    // Helper for generating 10 hearts
    const hearts = Array.from({ length: 10 });

    return (
        <div className="w-full max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
            
            {/* OPTION 1: THE ISOMETRIC DECK */}
            <VariantContainer label="Option 1: The Isometric Deck" mode={mode}>
                <div className="relative w-32 h-32 flex items-center justify-center perspective-[500px]">
                    {hearts.map((_, i) => (
                        <motion.div
                            key={i}
                            className="absolute"
                            initial={{ y: 0, opacity: 0 }}
                            animate={{ y: i * -4, opacity: 1 - (i * 0.05), z: i * 10 }}
                            transition={{ delay: i * 0.1 }}
                            style={{ 
                                zIndex: 10 - i,
                                transform: `translateY(${i * -4}px) translateZ(${i * -5}px) rotateX(45deg) rotateZ(-15deg)`,
                                filter: `drop-shadow(0 4px 6px ${color}40)`
                            }}
                        >
                            <CustomHeart style={{ height: 48, width: 'auto', color: color, fill: i === 0 ? `${color}` : `${color}20` }} />
                        </motion.div>
                    ))}
                </div>
                <h1 className={`text-3xl font-black tracking-tight ${mode.text}`}>The <span style={{ color }}>HeArt</span></h1>
            </VariantContainer>

            {/* OPTION 2: THE CONCENTRIC TUNNEL */}
            <VariantContainer label="Option 2: The Quantum Tunnel" mode={mode}>
                <div className="relative w-32 h-32 flex items-center justify-center">
                    {hearts.map((_, i) => (
                        <div
                            key={i}
                            className="absolute"
                            style={{ 
                                transform: `scale(${1 - (i * 0.08)})`,
                                opacity: 1 - (i * 0.08),
                                zIndex: 10 - i
                            }}
                        >
                            <CustomHeart style={{ height: 64, width: 'auto', color: color, fill: 'transparent', strokeWidth: 1 + (i * 0.5) }} />
                        </div>
                    ))}
                    <div className="absolute z-20"><CustomHeart style={{ height: 24, width: 'auto', color: '#fff', fill: color }} /></div>
                </div>
                <h1 className={`text-3xl font-black tracking-tight ${mode.text} uppercase`}>He<span style={{ color }}>Art</span></h1>
            </VariantContainer>

            {/* OPTION 3: THE VERTICAL TOTEM */}
            <VariantContainer label="Option 3: The Totem" mode={mode}>
                <div className="relative w-20 h-48 flex flex-col items-center justify-center -space-y-4">
                    {hearts.map((_, i) => (
                        <div
                            key={i}
                            className="transition-transform hover:scale-110"
                            style={{ 
                                opacity: 0.2 + ((i / 9) * 0.8),
                                transform: `scale(${0.5 + (i/9) * 0.5})`
                            }}
                        >
                            <CustomHeart style={{ height: 32, width: 'auto', color: color, fill: `${color}40` }} />
                        </div>
                    ))}
                </div>
                <h1 className={`text-3xl font-black tracking-tight ${mode.text}`}>The <span style={{ color }}>Stack</span></h1>
            </VariantContainer>

            {/* OPTION 4: THE SPIRAL HELIX */}
            <VariantContainer label="Option 4: The Golden Helix" mode={mode}>
                <div className="relative w-32 h-40 flex items-center justify-center">
                    {hearts.map((_, i) => (
                        <motion.div
                            key={i}
                            className="absolute"
                            animate={{ rotate: 360 }}
                            transition={{ duration: 10, repeat: Infinity, ease: "linear", delay: i * -0.5 }}
                            style={{ 
                                transformOrigin: '50% 150%',
                                opacity: 1 - (i * 0.09),
                                top: i * 5
                            }}
                        >
                             <div style={{ transform: `rotate(${i * 36}deg) translateY(-40px)` }}>
                                <CustomHeart style={{ height: 24, width: 'auto', color: color, fill: i === 0 ? color : 'none' }} />
                             </div>
                        </motion.div>
                    ))}
                </div>
                <h1 className={`text-3xl font-black tracking-tight ${mode.text}`}>He<span style={{ color }}>Art</span></h1>
            </VariantContainer>

            {/* OPTION 5: THE GLOW CORE */}
            <VariantContainer label="Option 5: The Fusion Core" mode={mode}>
                <div className="relative w-32 h-32 flex items-center justify-center">
                    {hearts.map((_, i) => (
                        <div
                            key={i}
                            className="absolute inset-0 flex items-center justify-center animate-pulse"
                            style={{ 
                                animationDelay: `${i * 0.1}s`,
                                animationDuration: '3s',
                                filter: `blur(${i * 2}px)`,
                                opacity: 0.1
                            }}
                        >
                            <CustomHeart style={{ height: 48 + (i*4), width: 'auto', color: color, fill: color }} />
                        </div>
                    ))}
                    <div className="relative z-10"><CustomHeart style={{ height: 48, width: 'auto', color: '#fff', fill: 'none', strokeWidth: 2 }} /></div>
                </div>
                <h1 className={`text-3xl font-black tracking-widest ${mode.text} uppercase`}>Core</h1>
            </VariantContainer>

            {/* OPTION 6: THE FAN */}
            <VariantContainer label="Option 6: The Royal Fan" mode={mode}>
                <div className="relative w-48 h-32 flex items-end justify-center pb-4">
                    {hearts.map((_, i) => {
                        const angle = (i - 4.5) * 10;
                        return (
                            <div
                                key={i}
                                className="absolute origin-bottom"
                                style={{ 
                                    transform: `rotate(${angle}deg) translateY(${Math.abs(angle) * -0.5}px)`,
                                    zIndex: i,
                                    opacity: 0.6 + (i%2 === 0 ? 0.4 : 0)
                                }}
                            >
                                <div className="bg-slate-900 border border-slate-700 p-2 rounded-lg shadow-lg">
                                    <CustomHeart style={{ height: 24, width: 'auto', color: color, fill: `${color}20` }} />
                                </div>
                            </div>
                        );
                    })}
                </div>
                <h1 className={`text-3xl font-black tracking-tight ${mode.text}`}>The <span style={{ color }}>Deal</span></h1>
            </VariantContainer>

            {/* OPTION 7: THE ECHO TRAIL */}
            <VariantContainer label="Option 7: The Motion Trail" mode={mode}>
                <div className="relative w-64 h-24 flex items-center justify-start pl-8">
                    {hearts.map((_, i) => (
                        <div
                            key={i}
                            className="absolute"
                            style={{ 
                                left: i * 15 + 20,
                                opacity: (i + 1) / 10,
                                transform: `scale(${0.5 + (i/20)})`,
                                zIndex: i
                            }}
                        >
                            <CustomHeart style={{ height: 42, width: 'auto', color: i === 9 ? '#fff' : color, fill: i === 9 ? color : 'none' }} />
                        </div>
                    ))}
                </div>
                <h1 className={`text-3xl font-black tracking-tight ${mode.text} italic`}>Velocity</h1>
            </VariantContainer>

            {/* OPTION 8: THE DIGITAL RAIN */}
            <VariantContainer label="Option 8: The Matrix Fall" mode={mode}>
                <div className="relative w-32 h-40 flex items-center justify-center overflow-hidden">
                    {hearts.map((_, i) => (
                        <motion.div
                            key={i}
                            className="absolute"
                            animate={{ y: [0, 100] }}
                            transition={{ duration: 2 + (i%3), repeat: Infinity, ease: "linear", delay: i * 0.5 }}
                            style={{ 
                                left: (i % 3) * 30 + 10,
                                top: -30,
                                opacity: 0.3 + (Math.random() * 0.7)
                            }}
                        >
                             <CustomHeart style={{ height: 20, width: 'auto', color: color, fill: `${color}40` }} />
                        </motion.div>
                    ))}
                    <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black to-transparent z-10" />
                </div>
                <h1 className={`text-3xl font-mono font-bold tracking-tighter ${mode.text}`}>SYSTEM</h1>
            </VariantContainer>

            {/* OPTION 9: THE PYRAMID */}
            <VariantContainer label="Option 9: The Power Pyramid" mode={mode}>
                <div className="flex flex-col items-center gap-1">
                    <div className="flex justify-center"><CustomHeart style={{ height: 20, width: 'auto', color: color, fill: color }} /></div>
                    <div className="flex justify-center gap-1">
                        <CustomHeart style={{ height: 20, width: 'auto', color: color, fill: `${color}80` }} />
                        <CustomHeart style={{ height: 20, width: 'auto', color: color, fill: `${color}80` }} />
                    </div>
                    <div className="flex justify-center gap-1">
                        <CustomHeart style={{ height: 20, width: 'auto', color: color, fill: `${color}60` }} />
                        <CustomHeart style={{ height: 20, width: 'auto', color: color, fill: `${color}60` }} />
                        <CustomHeart style={{ height: 20, width: 'auto', color: color, fill: `${color}60` }} />
                    </div>
                    <div className="flex justify-center gap-1">
                        <CustomHeart style={{ height: 20, width: 'auto', color: color, fill: `${color}40` }} />
                        <CustomHeart style={{ height: 20, width: 'auto', color: color, fill: `${color}40` }} />
                        <CustomHeart style={{ height: 20, width: 'auto', color: color, fill: `${color}40` }} />
                        <CustomHeart style={{ height: 20, width: 'auto', color: color, fill: `${color}40` }} />
                    </div>
                </div>
                <h1 className={`text-3xl font-black tracking-tight ${mode.text}`}>Base</h1>
            </VariantContainer>

             {/* OPTION 10: THE CHAOS CLOUD */}
             <VariantContainer label="Option 10: The Entropy Cloud" mode={mode}>
                <div className="relative w-32 h-32 flex items-center justify-center">
                    {hearts.map((_, i) => (
                        <motion.div
                            key={i}
                            className="absolute"
                            animate={{ 
                                x: [0, Math.random()*40 - 20, 0],
                                y: [0, Math.random()*40 - 20, 0],
                                rotate: [0, Math.random()*20 - 10, 0]
                            }}
                            transition={{ duration: 4 + i, repeat: Infinity, ease: "easeInOut" }}
                            style={{ 
                                opacity: 0.5
                            }}
                        >
                            <CustomHeart style={{ height: 32, width: 'auto', color: i===0 ? '#fff' : color, fill: i===0 ? color : 'none' }} />
                        </motion.div>
                    ))}
                </div>
                <h1 className={`text-3xl font-black tracking-tight ${mode.text} blur-[1px]`}>Chaos</h1>
            </VariantContainer>

        </div>
    );
};