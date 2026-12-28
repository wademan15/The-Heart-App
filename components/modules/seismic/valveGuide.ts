import type { SeismicOperationalState } from '../../../services/seismicDsp.ts';
import { closingLine } from '../../../services/sessionVoice.ts';
import { QUIET_FROM } from '../../../services/valvePlayhead.ts';
import { clipIdsFor } from '../../../services/voiceCatalog.ts';

export interface ValveGuideInput {
  opState: SeismicOperationalState;
  /** How far the heart is open, 0 to 1. */
  open: number;
  stillness: number;
  /** Seconds still, this visit. */
  quietSec: number;
  atGoal: boolean;
  /** Seconds since the goal was reached. Null before. */
  sinceGoalSec: number | null;
  /** Seconds since Start. */
  sinceStartSec?: number;
  /** No beat has been kept yet: say what is on the screen. */
  firstVisit: boolean;
  /** Distilled: speak only when something changes, then leave them with the heart. */
  simple?: boolean;
}

/** The one sentence. It answers the body, never a clock, and never scolds. */
export function valveGuide(o: ValveGuideInput): string {
  switch (o.opState) {
    case 'DISCONNECTED':
      return 'Put the strap on, and your heart appears here.';
    case 'STALE':
      return 'The signal paused. It picks up again by itself.';
    case 'SQI_GATED':
      return 'The strap lost its grip. Press it flat on your skin.';
    case 'LOW_RATE':
      return 'This sensor is too slow to feel your valves. A Polar H10 can.';
    case 'WARMUP':
      return 'Finding your heartbeat.';
    case 'NO_CLEAR_BEAT':
      if (o.sinceStartSec !== undefined && o.sinceStartSec < 25) return 'It’s clearing. Stay still.';
      return 'Your taps are faint. Lean back and let a long breath out.';
  }
  if (o.sinceGoalSec === null ? o.atGoal : o.sinceGoalSec < 9) return GOAL_LINE;
  if (o.stillness < 45) return o.quietSec > 3 ? 'Static again. Soften, and it comes back.' : 'That static is you moving. Let it settle.';
  if (o.open < QUIET_FROM) return 'It’s clearing. Stay still.';
  if (o.simple && o.quietSec >= 9) return '';
  if (o.atGoal) return 'Stay as long as you like.';
  if (o.quietSec < 7) return 'There it is. Your heart.';
  if (o.firstVisit) {
    if (o.quietSec < 15) return 'Lub: the way in shuts.';
    if (o.quietSec < 23) return 'Dub: the way out shuts.';
    if (o.quietSec >= 36 && o.quietSec < 46) return 'Between the two, blood leaves your heart.';
  }
  return 'Nothing to do. Just listen.';
}

export const GOAL_LINE = 'That’s it. You reached your goal.';

/** Lines recorded in all five voices that say the same as a sentence not recorded yet. */
const SAID_AS: Readonly<Record<string, string>> = {
  'Finding your heartbeat.': 'Relax, and keep still.',
  'That static is you moving. Let it settle.': 'Relax, and keep still.',
  'Static again. Soften, and it comes back.': 'Ease your shoulders and let the exhale take its time.',
  'Your taps are faint. Lean back and let a long breath out.': 'Ease your shoulders and let the exhale take its time.',
  'The strap lost its grip. Press it flat on your skin.': 'Check that the sensor sits snug on your skin.',
  'There it is. Your heart.': 'Stay right there.'
};

/** Every line the voice may need before the goal, to have them ready when they are due. */
export const VALVE_VOICE_LINES: readonly string[] = [...new Set(Object.values(SAID_AS))];

/** What the voice says for a sentence: the sentence itself once it is recorded. Null leaves them with the heart. */
export function valveVoice(sentence: string, goalSec: number): string | null {
  const exact = sentence.replace(/’/g, "'");
  if (exact && clipIdsFor(exact)) return exact;
  const said = sentence === GOAL_LINE ? closingLine({ durationSec: goalSec, highSec: null }) : SAID_AS[sentence];
  return said && clipIdsFor(said) ? said : null;
}

/** What is happening inside at a moment of the beat, for the strip under the heart. */
export function insideNow(ms: number): string {
  if (ms < -10) return 'The upper chambers give one last squeeze.';
  if (ms < 62) return 'Lub. The way in shuts.';
  if (ms < 335) return 'Blood is leaving for your body.';
  if (ms < 430) return 'Dub. The way out shuts.';
  return 'Your heart is filling again.';
}

export const spokenTime = (sec: number): string => {
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const rest = s % 60;
  const minutes = `${m === 1 ? 'one' : m} minute${m === 1 ? '' : 's'}`;
  if (m > 0) return rest === 0 ? minutes : `${m}:${String(rest).padStart(2, '0')}`;
  return `${s} second${s === 1 ? '' : 's'}`;
};
