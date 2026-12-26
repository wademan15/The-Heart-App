import { useSyncExternalStore } from 'react';
import { motionPreference } from '../services/motionPreference';

const subscribe = (fn: () => void) => motionPreference.subscribe(fn);
const isCalm = () => motionPreference.isCalm();

/** True while decoration should hold still (the in-app switch, or the device's Reduce Motion). */
export const useMotionCalm = (): boolean => useSyncExternalStore(subscribe, isCalm, () => false);
