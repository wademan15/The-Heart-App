import { useCallback, useRef, useState } from 'react';
import {
  clearSeismicRecords,
  loadSeismicRecords,
  mergeSeismicRecord,
  saveSeismicRecords,
  type SeismicBaseline,
  type SeismicEvaluation,
  type SeismicPersonalRecords,
  type SeismicRawSnapshot
} from '../../../services/seismicDsp';

/** Intuitive: the quiet chest streak, the best values of a real strap, and the saved calm reference. */
export function useTapRecords() {
  const [records, setRecords] = useState<SeismicPersonalRecords>(loadSeismicRecords);
  const [sessionBaseline, setSessionBaseline] = useState<SeismicBaseline | null>(null);
  const [streakSec, setStreakSec] = useState(0);
  const latest = useRef(records);
  const streak = useRef(0);
  const lastTickMs = useRef(0);

  const keep = useCallback((next: SeismicPersonalRecords) => {
    latest.current = next;
    setRecords(next);
  }, []);

  /** Call with every look at the signal; it counts once a second. */
  const tick = useCallback(
    (snap: SeismicRawSnapshot, evaluation: SeismicEvaluation, now: number) => {
      const dt = lastTickMs.current > 0 ? (now - lastTickMs.current) / 1000 : 0;
      if (lastTickMs.current === 0) lastTickMs.current = now;
      if (dt < 0.95) return;
      lastTickMs.current = now;
      if (evaluation.streakEligible) {
        const sec = Math.min(2, Math.max(1, Math.round(dt)));
        streak.current += sec;
        if (evaluation.canPersistNow) {
          const merged = mergeSeismicRecord(
            latest.current,
            {
              valvePct: Math.round(snap.valveIndex * 100),
              consistency: snap.consistency,
              streakSec: streak.current,
              cleanTickDeltaSec: sec
            },
            true
          );
          if (merged.changed) {
            keep(merged.next);
            saveSeismicRecords(merged.next, true);
          }
        }
      } else if (['MOTION_ARTIFACT', 'SQI_GATED', 'DISCONNECTED', 'STALE'].includes(evaluation.opState)) {
        streak.current = 0;
      }
      setStreakSec(streak.current);
    },
    [keep]
  );

  const saveBaseline = useCallback(
    (snap: SeismicRawSnapshot, persist: boolean): SeismicBaseline => {
      const baseline: SeismicBaseline = {
        ivctMs: snap.ivctMs,
        lvetMs: snap.lvetMs,
        pepMs: snap.pepMs,
        pepLvetRatio: snap.pepLvetRatio,
        valvePct: Math.round(snap.valveIndex * 100),
        consistency: snap.consistency,
        stillness: snap.stillness,
        bpm: snap.bpm,
        detectionMode: snap.detectionMode,
        capturedAt: Date.now()
      };
      if (persist) {
        const next = { ...latest.current, baseline };
        keep(next);
        saveSeismicRecords(next, true);
      } else setSessionBaseline(baseline);
      return baseline;
    },
    [keep]
  );

  const clear = useCallback(() => {
    keep(clearSeismicRecords());
    setSessionBaseline(null);
  }, [keep]);

  /** The signal started over; `newSource` when it is another heart. */
  const restart = useCallback((newSource = false) => {
    streak.current = 0;
    lastTickMs.current = 0;
    setStreakSec(0);
    if (newSource) setSessionBaseline(null);
  }, []);

  return { streakSec, baseline: records.baseline ?? sessionBaseline, tick, saveBaseline, clear, restart };
}
