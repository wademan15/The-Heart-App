import { useSyncExternalStore } from 'react';
import { isCoarsePointer, subscribeCoarsePointer } from '../services/pointerInput';

const subscribe = (fn: () => void) => subscribeCoarsePointer(fn);
const getSnapshot = () => isCoarsePointer();

/** True on touch-primary devices (`(pointer: coarse)`), false on fine-pointer desktops. */
export const useCoarsePointer = (): boolean => useSyncExternalStore(subscribe, getSnapshot, () => false);
