import type { HeartLinkState } from './heartLink.ts';
import { getPhoneHeartKind } from './phoneHeartSource.ts';

export type SignalSourceId = 'strap' | 'camera' | 'tap' | 'replay' | 'demo' | 'none';

export interface SignalState {
  isConnected: boolean;
  isConnecting: boolean;
  btState: HeartLinkState;
  isCameraActive: boolean;
  isPulseTapMode: boolean;
  isSimulating: boolean;
  isReplaying?: boolean;
}

/** Which source is feeding the instruments right now. The strap always wins; a live camera counts as connected. */
export function resolveActiveSignalSource(s: SignalState): SignalSourceId {
  if (s.isConnected) return getPhoneHeartKind() ?? 'strap';
  if (s.isCameraActive) return 'camera';
  if (s.isPulseTapMode) return 'tap';
  if (s.isReplaying) return 'replay';
  if (s.isSimulating) return 'demo';
  return 'none';
}

export function isStrapBusy(s: Pick<SignalState, 'isConnecting' | 'btState'>): boolean {
  return s.isConnecting || s.btState === 'connecting' || s.btState === 'reconnecting';
}

export function resolveHeaderSignalButtonLabel(
  signalSource: SignalSourceId,
  btState: HeartLinkState,
  strapBusy: boolean
): string | null {
  if (signalSource === 'strap') return 'H10 Live';
  if (btState === 'reconnecting') return 'Reconnecting...';
  if (strapBusy) return 'Connecting...';
  if (signalSource === 'camera') return 'Camera';
  if (signalSource === 'tap') return 'Pulse Tap';
  if (signalSource === 'replay') return 'Replay';
  return null;
}

export type HeaderStatusBadgeKind = 'BLIND' | 'TAP' | 'CAM' | 'REPLAY' | 'DEMO' | null;

export function resolveHeaderStatusBadge(args: {
  blindLocked: boolean;
  pulseTapActive: boolean;
  signalSource: SignalSourceId;
  isReplaying: boolean;
  isSimulating: boolean;
  isConnected: boolean;
}): HeaderStatusBadgeKind {
  if (args.blindLocked) return 'BLIND';
  if (args.pulseTapActive) return 'TAP';
  if (args.signalSource === 'camera') return 'CAM';
  if (args.isReplaying && !args.isConnected) return 'REPLAY';
  if (args.isSimulating && !args.isConnected) return 'DEMO';
  return null;
}

export function resolveHomeSourceLabel(args: {
  isConnected: boolean;
  isReplaying?: boolean;
  isSimulating: boolean;
  isIntuitive: boolean;
  phoneHeartLabel?: string | null;
}): string {
  if (args.isConnected) {
    return args.phoneHeartLabel ?? (args.isIntuitive ? 'Sensor Live' : 'LIVE HARDWARE');
  }
  if (args.isReplaying) {
    return args.isIntuitive ? 'Replay' : 'REPLAY';
  }
  if (args.isSimulating) {
    return args.isIntuitive ? 'Demo' : 'ODE SIM';
  }
  return 'Standby';
}

export function resolveTrainingDemoStatusText(isReplaying: boolean, isIntuitive: boolean): string {
  if (isReplaying) {
    return isIntuitive
      ? 'Replay run. Your own heart moves the level.'
      : 'Replay signal: level and history unchanged.';
  }
  return isIntuitive
    ? 'Demo run. Your own heart moves the level.'
    : 'Demo signal: level and history unchanged.';
}

export function resolveSessionCompleteDemoLabels(isReplaying: boolean): {
  sourceBadge: string;
  trainingNote: string;
} {
  if (isReplaying) {
    return {
      sourceBadge: 'Replay Preview · Saved Locally',
      trainingNote: 'Replay run, not saved'
    };
  }
  return {
    sourceBadge: 'Demo Preview · Saved Locally',
    trainingNote: 'Demo run, not saved'
  };
}
