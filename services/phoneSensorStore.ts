/** What the camera sensor is doing right now, for the few places that show it. */
import type { CameraPulseState } from './cameraPulse.ts';
import type { CameraStrapAgreement, PhoneSourcePhase } from './phoneHeartSource.ts';

export interface PhoneSensorSnapshot {
  cameraOn: boolean;
  strapLive: boolean;
  source: PhoneSourcePhase;
  camera: CameraPulseState | null;
  agreement: CameraStrapAgreement | null;
  cardOpen: boolean;
}

let snapshot: PhoneSensorSnapshot = {
  cameraOn: false,
  strapLive: false,
  source: 'idle',
  camera: null,
  agreement: null,
  cardOpen: false
};
const listeners = new Set<() => void>();

export const getPhoneSensorSnapshot = (): PhoneSensorSnapshot => snapshot;

export function updatePhoneSensor(patch: Partial<PhoneSensorSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach(fn => fn());
}

export function subscribePhoneSensor(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export const openCameraCard = (): void => updatePhoneSensor({ cardOpen: true });
export const closeCameraCard = (): void => updatePhoneSensor({ cardOpen: false });
