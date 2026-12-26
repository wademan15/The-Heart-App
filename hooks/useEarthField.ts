import { useEffect, useSyncExternalStore } from 'react';
import { getEarthField, subscribeEarthField, watchEarthField, type EarthFieldSnapshot } from '../services/earthField';

/** The live Earth field. Polls once a minute, only while `active`. */
export function useEarthField(active: boolean): EarthFieldSnapshot {
  useEffect(() => (active ? watchEarthField() : undefined), [active]);
  return useSyncExternalStore(subscribeEarthField, getEarthField);
}
