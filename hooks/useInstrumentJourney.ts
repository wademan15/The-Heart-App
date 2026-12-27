import { useSyncExternalStore } from 'react';
import { instrumentJourney } from '../services/instrumentJourney';

/** Re-renders when a visit is saved or the open instrument's live second changes. */
export function useInstrumentJourney() {
  useSyncExternalStore(instrumentJourney.subscribe, instrumentJourney.getVersion);
  return instrumentJourney;
}
