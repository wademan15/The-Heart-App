import { useSyncExternalStore } from 'react';
import { getActiveHeartTheme, subscribeActiveTheme } from '../services/themeRuntime';
import { getChartColors, type ChartColors, type ChartSurface } from '../services/chartColors';

/** The theme's chart colors for JSX. The component draws again when the theme changes. */
export function useChartColors(on: ChartSurface = 'card'): ChartColors {
  useSyncExternalStore(subscribeActiveTheme, getActiveHeartTheme);
  return getChartColors(on);
}
