
import type { HRMData } from '../types.ts';
import { telemetryHealth } from './telemetryHealth.ts';

/**
 * STRICT CUSTOMS CONTROL
 * Validates and sanitizes incoming Bluetooth Heart Rate Data.
 * Returns null if the packet is malformed or physiologically impossible.
 */
export const sanitizeHeartRate = (
    value: DataView, 
    currentTimestamp: number
): HRMData | null => {
    try {
        // 1. Structural Integrity Check
        if (!value || value.byteLength < 2) {
            console.warn("[SANITIZER] Packet too short/empty");
            return null;
        }

        // 2. Parse Flags (The standard BLE Protocol)
        const flags = value.getUint8(0);
        const rate16Bits = flags & 0x1;
        const rrPresent = flags & 0x10;
        
        // 3. Extract BPM
        let bpm = 0;
        let offset = 1;

        if (rate16Bits) {
            if (value.byteLength < offset + 2) return null; // Safety check
            bpm = value.getUint16(offset, true);
            offset += 2;
        } else {
            if (value.byteLength < offset + 1) return null; // Safety check
            bpm = value.getUint8(offset);
            offset += 1;
        }

        const safeTimestamp = Number.isFinite(currentTimestamp) ? currentTimestamp : Date.now();

        // 4. Physiological Reality Check (The "Air Gap")
        // Always report BLE transport/contact flags BEFORE rejecting bpm === 0 so skin-contact loss is tracked.
        if (bpm < 24 || bpm > 250) {
            telemetryHealth.notePacket(flags, 0, 0, safeTimestamp);
            console.warn(`[SANITIZER] Rejected Physiological Impossibility: BPM ${bpm}`);
            return null;
        }

        // 5. Handle Energy Expended (Skip if present)
        const energyPresent = flags & 0x8;
        if (energyPresent) {
            if (value.byteLength < offset + 2) return null;
            offset += 2;
        }

        // 6. Extract and Validate RR Intervals (cap single-packet RR burst <= 12)
        const rrs: number[] = [];
        let rejectedRr = 0;
        let extractedCount = 0;
        if (rrPresent) {
            while (offset + 1 < value.byteLength && extractedCount < 12) {
                const rrRaw = value.getUint16(offset, true);
                offset += 2;
                extractedCount++;
                
                // Convert 1024-tick units to Milliseconds
                const rrMs = (rrRaw / 1024.0) * 1000.0;

                // Preserve 150-3500 ms so downstream Kamath Type A (double-trigger) & Type B (missed-beat)
                // reconstruction can repair split/merged intervals instead of dropping half of a double trigger.
                if (rrMs > 150 && rrMs < 3500) {
                    rrs.push(rrMs);
                } else {
                    rejectedRr++;
                }
            }
        }

        // 7. Feed transport/contact health (flags bits 1-2 = skin-contact status)
        telemetryHealth.notePacket(flags, rrs.length, rejectedRr, safeTimestamp);

        // 8. Final Payload Construction
        return {
            bpm,
            rrIntervals: rrs,
            timestamp: safeTimestamp,
            rrFlagPresent: Boolean(rrPresent)
        };

    } catch (error) {
        console.error("[SANITIZER] CRITICAL PARSE FAILURE", error);
        return null;
    }
};

/**
 * ML INFERENCE GUARD
 * Prevents the ML engine from seeing NaN or Infinity
 */
export const sanitizeHemodynamicInput = (
    ppgBuffer: number[], 
    stiffness: number, 
    quality: number
) => {
    // If signal quality is trash, don't waste CPU on ML
    if (quality < 0.5) return null;
    if (!Number.isFinite(stiffness)) return null;
    if (ppgBuffer.some(v => !Number.isFinite(v))) return null;
    
    return {
        buffer: ppgBuffer,
        stiffness,
        quality
    };
};
