import React, { useEffect, useState } from 'react';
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

  return (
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
  );
};
