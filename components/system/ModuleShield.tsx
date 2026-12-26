import React, { Component, ErrorInfo, ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { forceChunkSkewReload, isChunkLoadError } from '../../utils/lazyWithReload';
import { liveSessionGate } from '../../services/liveSessionGate';

interface Props {
    id: string;
    children?: ReactNode;
}

interface ShieldState {
    hasError: boolean;
    error: Error | null;
}

/** Keeps one broken instrument from taking the rest of the app down. */
export class ModuleShield extends Component<Props, ShieldState> {
    state: ShieldState = { hasError: false, error: null };

    static getDerivedStateFromError(error: Error): ShieldState {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        console.error(`[ModuleShield] ${this.props.id} stopped:`, error, errorInfo);
    }

    handleReset = () => {
        this.setState({ hasError: false, error: null });
    };

    render() {
        if (!this.state.hasError) return this.props.children;

        const isNewVersion = isChunkLoadError(this.state.error);
        return (
            <div
                role="status"
                className="w-full min-h-[200px] flex flex-col items-center justify-center gap-2 p-6 rounded-2xl border border-[rgb(var(--ht-border-rgb)/0.8)] bg-[rgb(var(--ht-card-rgb)/0.9)] text-[var(--ht-text)] text-center"
            >
                <h3 className="text-sm font-semibold">
                    {isNewVersion ? 'This instrument has a new version' : 'This instrument stopped'}
                </h3>
                <p className="text-xs leading-relaxed max-w-[320px]">
                    {!isNewVersion
                        ? 'Everything else keeps running.'
                        : liveSessionGate.isLive()
                          ? 'It opens after a reload. Your session is still running, and a reload ends it, so reload when you are done.'
                          : 'It opens after a reload.'}
                </p>
                {!isNewVersion && this.state.error?.message && (
                    <p className="text-xs font-mono max-w-[320px] break-words opacity-80">{this.state.error.message}</p>
                )}
                <button
                    type="button"
                    onClick={isNewVersion ? () => forceChunkSkewReload() : this.handleReset}
                    className="mt-3 h-10 px-4 rounded-lg border border-[rgb(var(--ht-border-rgb)/0.9)] text-xs font-medium inline-flex items-center gap-2"
                >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>{isNewVersion ? 'Reload the app' : 'Open it again'}</span>
                </button>
            </div>
        );
    }
}
