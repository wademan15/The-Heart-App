
import { useMemo } from 'react';

export type AutonomicState = 'VENTRAL' | 'SYMPATHETIC' | 'DORSAL' | 'CALIBRATING' | 'MIXED';

export const usePolyvagalLogic = (bpm: number, rmssd: number) => {
  return useMemo(() => {
    // Basic signal check
    if (bpm <= 0 || rmssd <= 0) return { x: 50, y: 50, state: 'CALIBRATING' as AutonomicState };

    // 1. Normalize Inputs (Clamped 0-100)
    // HRV (X-Axis): 10ms (Low) to 100ms (High)
    // Range = 90
    const normRMSSD = Math.min(100, Math.max(0, ((rmssd - 10) / 90) * 100));
    
    // HR (Y-Axis): 40bpm (Low) to 120bpm (High)
    // Range = 80
    const normBPM = Math.min(100, Math.max(0, ((bpm - 40) / 80) * 100));

    // 2. Map Coordinates
    const x = normRMSSD;
    const y = normBPM;

    // 3. Determine State (Triangle Logic)
    let state: AutonomicState = 'MIXED';

    // Top-Left Zone: Low HRV (<40%), High HR (>50%) -> Sympathetic (Fight/Flight)
    if (x < 40 && y > 50) {
        state = 'SYMPATHETIC';
    }
    // Bottom-Left Zone: Low HRV (<30%), Low HR (<40%) -> Dorsal (Freeze/Burnout)
    else if (x < 30 && y < 40) {
        state = 'DORSAL';
    }
    // Bottom-Right Zone: High HRV (>40%), Low/Mid HR (<70%) -> Ventral (Flow/Safety)
    else if (x > 40 && y < 70) {
        state = 'VENTRAL';
    }
    
    return { x, y, state };
  }, [bpm, rmssd]);
};
