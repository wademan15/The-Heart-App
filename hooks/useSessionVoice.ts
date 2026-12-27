import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { BreathPhase } from '../types';
import { trainingEngine } from '../services/coherenceTraining';
import { sessionVoice, type SessionVoiceState } from '../services/sessionVoice';
import { trainingProgram, type ProgramState } from '../services/trainingProgram';

const LOST_AFTER_MS = 5000;

export interface SessionVoiceFeedInput {
  cycleStartMs: number;
  sessionStartMs: number | null;
  protocolEndsAtMs: number | null;
  breathConfig: { inhale: number; holdIn: number; exhale: number; holdOut: number };
  /** True only when a real sensor (chest strap or fingertip camera) is streaming, never demo or replay. */
  measured: boolean;
}

export function useSessionVoice(): SessionVoiceState {
  return useSyncExternalStore(sessionVoice.subscribe, sessionVoice.getState);
}

export function useTrainingProgram(): ProgramState {
  return useSyncExternalStore(trainingProgram.subscribe, trainingProgram.getState);
}

/**
 * Mount once in App: feeds the spoken guide every 100 ms while a standard session runs,
 * and unlocks mobile speech synthesis on the first user tap while the spoken guide is on.
 */
export function useSessionVoiceFeed(
  read: () => SessionVoiceFeedInput,
  running: boolean
): void {
  const readRef = useRef(read);
  readRef.current = read;

  const voiceState = useSessionVoice();
  const unlockedRef = useRef(false);

  // Mobile browsers only allow speechSynthesis after a direct user tap.
  useEffect(() => {
    if (!voiceState.on || !voiceState.available || unlockedRef.current || typeof window === 'undefined') {
      return;
    }
    const unlock = () => {
      unlockedRef.current = true;
      try {
        if ('speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined') {
          const silent = new SpeechSynthesisUtterance('');
          silent.volume = 0;
          window.speechSynthesis.speak(silent);
        }
      } catch {
        // Ignore blocked speech unlock
      }
    };
    window.addEventListener('click', unlock, { once: true, capture: true });
    return () => {
      window.removeEventListener('click', unlock, { capture: true });
    };
  }, [voiceState.on, voiceState.available]);

  useEffect(() => {
    if (!running) {
      sessionVoice.end();
      return;
    }

    let prevPhase: BreathPhase | null = null;
    let cycle = 0;
    let lostSinceMs: number | null = null;

    const step = () => {
      const s = readRef.current();
      const { inhale, holdIn, exhale, holdOut } = s.breathConfig;
      const cycleSec = inhale + holdIn + exhale + holdOut;
      if (cycleSec <= 0) return;

      const now = Date.now();
      const cycleDurMs = cycleSec * 1000;
      const inCycleMs = (((now - s.cycleStartMs) % cycleDurMs) + cycleDurMs) % cycleDurMs;

      let phase: BreathPhase = 'Inhale';
      let phaseSec = inhale;
      if (inCycleMs < inhale * 1000) {
        phase = 'Inhale';
        phaseSec = inhale;
      } else if (inCycleMs < (inhale + holdIn) * 1000) {
        phase = 'Hold (Full)';
        phaseSec = holdIn;
      } else if (inCycleMs < (inhale + holdIn + exhale) * 1000) {
        phase = 'Exhale';
        phaseSec = exhale;
      } else {
        phase = 'Hold (Empty)';
        phaseSec = holdOut;
      }

      const phaseChanged = prevPhase === null || phase !== prevPhase;
      if (phaseChanged) {
        if (prevPhase !== null && phase === 'Inhale') {
          cycle += 1;
        }
        prevPhase = phase;
      }

      const elapsedSec = s.sessionStartMs !== null ? Math.max(0, (now - s.sessionStartMs) / 1000) : 0;
      const remainingSec =
        s.protocolEndsAtMs !== null ? Math.max(0, (s.protocolEndsAtMs - now) / 1000) : null;

      const ts = trainingEngine.getState();
      const measured = s.measured;
      const settling = measured && ts.settling;
      // A single noisy second is not a lost signal.
      const quiet = measured && ts.paused && !ts.settling;
      lostSinceMs = quiet ? lostSinceMs ?? now : null;
      const lost = lostSinceMs !== null && now - lostSinceMs >= LOST_AFTER_MS;
      const zone = measured && !settling && !quiet ? ts.zone : null;

      sessionVoice.tick({
        elapsedSec,
        remainingSec,
        cycle,
        phase,
        phaseChanged,
        cycleSec,
        phaseSec,
        heart: {
          measured,
          settling,
          lost,
          zone
        }
      });
    };

    step();
    const id = window.setInterval(step, 100);
    return () => {
      window.clearInterval(id);
      sessionVoice.end();
    };
  }, [running]);
}
