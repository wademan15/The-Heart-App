import { useEffect, useRef, useState } from 'react';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { useMasterMute } from '../../../hooks/useSettled';
import { sensoryCueEngine } from '../../../services/sensoryCueEngine';
import { GOAL_LINE, VALVE_VOICE_LINES, valveVoice } from './valveGuide';

/** The same line is not said again sooner than this: a restless minute is never nagged. */
const SAY_AGAIN_MS = 20_000;
/** None of these lines is tied to a moment, so on a slow phone they may come a little late. */
const WAIT_MS = 6_000;

/** Reads the guide aloud, in the voice picked under the headphone button, each time the sentence changes. */
export function useValveVoice(sentence: string, goalSec: number, open: boolean, on: boolean): void {
  const line = useCalmReadout(sentence);
  const saidRef = useRef(new Map<string, number>());
  const [voice, setVoice] = useState('');
  const [muted] = useMasterMute();

  // The chosen voice is loaded ahead, so its first line is not lost while the heart is still loading
  useEffect(() => sensoryCueEngine.subscribe(c => setVoice(c.voiceEnabled ? c.voiceId : '')), []);
  useEffect(() => {
    if (open && voice) void sensoryCueEngine.preloadSpeech([...VALVE_VOICE_LINES, valveVoice(GOAL_LINE, goalSec) ?? '']);
  }, [open, voice, goalSec]);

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
    const text = on && !muted && voice ? valveVoice(line, goalSec) : null;
    if (!text) return;
    const now = Date.now();
    if (now - (saidRef.current.get(text) ?? -Infinity) < SAY_AGAIN_MS) return;
    saidRef.current.set(text, now);
    sensoryCueEngine.speak(text, { interrupt: false, leadIn: false, waitMs: WAIT_MS });
  }, [line, goalSec, on, muted, voice]);
}
