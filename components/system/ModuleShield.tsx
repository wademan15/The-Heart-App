import React, { Component, ErrorInfo, ReactNode } from 'react';
import { ShieldAlert, RotateCcw, RefreshCw } from 'lucide-react';
import { forceChunkSkewReload, isChunkLoadError } from '../../utils/lazyWithReload';

interface Props {
    id: string;
    children?: ReactNode;
}

interface ShieldState {
    hasError: boolean;
    error: Error | null;
}

export class ModuleShield extends Component<Props, ShieldState> {
    state: ShieldState = { hasError: false, error: null };

    static getDerivedStateFromError(error: Error): ShieldState {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        console.error(`[MODULE SHIELD] Containment Breach in ${this.props.id}:`, error, errorInfo);
    }

    handleReset = () => {
        this.setState({ hasError: false, error: null });
    };

    render() {
        if (this.state.hasError) {
            if (isChunkLoadError(this.state.error)) {
                return (
                    <div className="w-full h-full min-h-[200px] flex flex-col items-center justify-center p-6 bg-slate-950/60 border border-cyan-500/30 rounded-3xl text-center backdrop-blur-xl">
                        <div className="w-12 h-12 rounded-full bg-cyan-500/10 flex items-center justify-center mb-4 border border-cyan-500/20">
                            <RefreshCw className="text-cyan-400" size={22} />
                        </div>
                        <h3 className="text-cyan-300 font-bold uppercase tracking-widest text-xs mb-2">
                            New Build Available
                        </h3>
                        <p className="text-slate-300/75 text-[11px] font-sans mb-6 max-w-[280px] leading-relaxed">
                            A newer version of The HeART App was deployed. Reload once to sync all modules.
                        </p>
                        <button
                            onClick={() => forceChunkSkewReload()}
                            className="flex items-center gap-2 px-6 py-2 bg-cyan-500 text-slate-950 text-[10px] font-bold uppercase tracking-widest rounded-full shadow-lg shadow-cyan-900/20 hover:bg-cyan-400 transition-all active:scale-95"
                        >
                            <RotateCcw size={12} /> Reload App
                        </button>
                    </div>
                );
            }

            return (
                <div className="w-full h-full min-h-[200px] flex flex-col items-center justify-center p-6 bg-red-950/20 border border-red-500/30 rounded-3xl text-center backdrop-blur-xl">
                    <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center mb-4 border border-red-500/20 animate-pulse">
                        <ShieldAlert className="text-red-500" size={24} />
                    </div>
                    <h3 className="text-red-400 font-bold uppercase tracking-widest text-xs mb-2">
                        System Failure: {this.props.id}
                    </h3>
                    <p className="text-red-500/60 text-[10px] font-mono mb-6 max-w-[250px] break-words">
                        {this.state.error?.message || "Unknown Runtime Exception"}
                    </p>
                    <button 
                        onClick={this.handleReset}
                        className="flex items-center gap-2 px-6 py-2 bg-red-500 text-white text-[10px] font-bold uppercase tracking-widest rounded-full shadow-lg shadow-red-900/20 hover:bg-red-600 transition-all active:scale-95"
                    >
                        <RotateCcw size={12} /> Reboot Module
                    </button>
                </div>
            );
        }

        return this.props.children;
    }
}