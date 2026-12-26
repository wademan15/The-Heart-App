import { useEffect } from 'react';
import type { HRMData } from '../types';
import { circleLink } from '../services/circleLink';
import { getPhoneHeartKind } from '../services/phoneHeartSource';

/**
 * Hands this device's own beats to the heart circle from every screen, so a circle
 * stays alive while the person moves around the app. The link sends nothing until
 * the person creates or joins a circle.
 */
export function useCircleBridge(params: {
  hrmData: HRMData;
  coherenceScore: number;
  isDemo: boolean;
  isConnected: boolean;
}): void {
  const { hrmData, coherenceScore, isDemo, isConnected } = params;
  useEffect(() => {
    circleLink.publishSelf({
      source: isDemo ? 'demo' : isConnected ? getPhoneHeartKind() ?? 'strap' : 'none',
      bpm: Number.isFinite(hrmData.bpm) ? Math.max(0, Math.min(260, hrmData.bpm)) : 0,
      coherence01: Number.isFinite(coherenceScore) ? Math.max(0, Math.min(1, coherenceScore / 100)) : 0,
      rrIntervals: hrmData.rrIntervals,
      lastBeatWallMs: hrmData.timestamp
    });
  }, [hrmData, coherenceScore, isDemo, isConnected]);
}
