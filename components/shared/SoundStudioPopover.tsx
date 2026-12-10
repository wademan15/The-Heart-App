import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  alienAudioEngine,
  type AlienAudioMixerConfig,
  type SoundscapeLoadingState
} from '../../services/alienAudioEngine';
import { AlienAudioMixerPopover } from '../alien/AlienAudioMixerPopover';
import type { ScienceLens } from './DualLensCard';

export interface SoundStudioState {
  active: boolean;
  config: AlienAudioMixerConfig;
  loadingState: SoundscapeLoadingState;
}

export function useSoundStudioState(): SoundStudioState {
  const [active, setActive] = useState<boolean>(() => alienAudioEngine.isActive());
  const [config, setConfig] = useState<AlienAudioMixerConfig>(() => alienAudioEngine.getConfig());
  const [loadingState, setLoadingState] = useState<SoundscapeLoadingState>(() =>
    alienAudioEngine.getLoadingState()
  );

  useEffect(() => {
    const unsubCfg = alienAudioEngine.subscribeConfig((cfg, isOn) => {
      setConfig(cfg);
      setActive(isOn);
    });
    const unsubLoad = alienAudioEngine.subscribeLoading((st) => {
      setLoadingState(st);
    });
    return () => {
      unsubCfg();
      unsubLoad();
    };
  }, []);

  return { active, config, loadingState };
}

interface SoundStudioPopoverProps {
  isDarkMode?: boolean;
  globalLens?: ScienceLens;
  onClose: () => void;
  onBeforeMutate?: () => void;
}

export const SoundStudioPopover: React.FC<SoundStudioPopoverProps> = ({
  isDarkMode = true,
  globalLens = 'INTUITIVE',
  onClose,
  onBeforeMutate
}) => {
  const { active, config, loadingState } = useSoundStudioState();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const shiftRef = useRef(0);
  const [shiftX, setShiftX] = useState(0);

  useLayoutEffect(() => {
    const clampToViewport = () => {
      const el = wrapRef.current;
      if (!el || typeof window === 'undefined') return;
      const rect = el.getBoundingClientRect();
      const baseLeft = rect.left - shiftRef.current;
      const baseRight = rect.right - shiftRef.current;
      const vw = window.innerWidth;
      let next = 0;
      if (baseLeft < 8) next = 8 - baseLeft;
      else if (baseRight > vw - 8) next = vw - 8 - baseRight;
      const rounded = Math.round(next);
      if (rounded !== shiftRef.current) {
        shiftRef.current = rounded;
        setShiftX(rounded);
      }
    };
    clampToViewport();
    window.addEventListener('resize', clampToViewport);
    return () => window.removeEventListener('resize', clampToViewport);
  }, []);

  return (
    <div ref={wrapRef} style={shiftX ? { transform: `translateX(${shiftX}px)` } : undefined}>
      <AlienAudioMixerPopover
        active={active}
        config={config}
        loadingState={loadingState}
        isDarkMode={isDarkMode}
        showWorkspaceExtras
        globalLens={globalLens}
        onToggleActive={() => {
          onBeforeMutate?.();
          alienAudioEngine.toggle('horizon');
        }}
        onUpdateConfig={(partial) => {
          onBeforeMutate?.();
          alienAudioEngine.updateConfig(partial);
        }}
        onReset={() => {
          onBeforeMutate?.();
          alienAudioEngine.resetConfig();
        }}
        onAudition={(ch) => {
          onBeforeMutate?.();
          alienAudioEngine.audition(ch);
        }}
        onClose={onClose}
      />
    </div>
  );
};
