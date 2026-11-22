import React, { Component, ErrorInfo, ReactNode } from 'react';
import { ShieldAlert, RotateCcw } from 'lucide-react';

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