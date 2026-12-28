import { useEffect, useRef } from 'react';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { sensoryCueEngine } from '../../../services/sensoryCueEngine';
import { valveVoice } from './valveGuide';

/** The same line is not said again sooner than this: a restless minute is never nagged. */
const SAY_AGAIN_MS = 20_000;

/** Reads the guide aloud, in the voice picked under the headphone button, each time the sentence changes. */
export function useValveVoice(sentence: string, goalSec: number, on: boolean): void {
  const line = useCalmReadout(sentence);
  const saidRef = useRef(new Map<string, number>());

  useEffect(() => {
    if (!on) return;
    const said = saidRef.current;
    return () => {
      // Stopping the visit stops the voice, and the next visit starts fresh
      if (said.size > 0) sensoryCueEngine.cancelSpeech();
      said.clear();
    };
  }, [on]);

  useEffect(() => {
    const text = on ? valveVoice(line, goalSec) : null;
    if (!text) return;
    const now = Date.now();
    if (now - (saidRef.current.get(text) ?? -Infinity) < SAY_AGAIN_MS) return;
    saidRef.current.set(text, now);
    sensoryCueEngine.speak(text, { interrupt: false, leadIn: false });
  }, [line, goalSec, on]);
}
