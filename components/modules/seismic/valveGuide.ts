import type { SeismicOperationalState, SeismicRawSnapshot } from '../../../services/seismicDsp.ts';
import { QUIET_FROM } from '../../../services/valvePlayhead.ts';

export interface ValveGuideInput {
  opState: SeismicOperationalState;
  /** How far the heart is open, 0 to 1. */
  open: number;
  stillness: number;
  /** This quiet stretch and the whole visit, in seconds. */
  stretchSec: number;
  quietSec: number;
  atGoal: boolean;
  /** Seconds since the goal was reached. Null before. */
  sinceGoalSec: number | null;
  /** No beat has been kept yet: say what is on the screen. */
  firstVisit: boolean;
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
      return 'Your taps are faint. Lean back and let a long breath out.';
  }
  if (o.sinceGoalSec !== null && o.sinceGoalSec < 9) return 'There. You reached your quiet time.';
  if (o.stillness < 45) {
    if (o.quietSec > 3) return 'It’s closing a little. No hurry.';
    return o.firstVisit ? 'Sit back. Let your arms go heavy.' : 'Settle in. It opens when you’re still.';
  }
  if (o.open < QUIET_FROM) return o.quietSec > 3 ? 'Soften again. It’s right there.' : 'That’s it. It’s starting to open.';
  if (o.atGoal) return 'Stay as long as you like.';
  if (o.firstVisit && o.quietSec < 32) {
    if (o.stretchSec < 7) return 'This is a heart, open, beating with yours.';
    if (o.stretchSec < 15) return 'Lub: the doors in swing shut.';
    if (o.stretchSec < 23) return 'Dub: the doors out swing shut.';
    return 'Let each breath out be long and easy.';
  }
  return o.stretchSec < 12 ? 'It’s open. Both taps are clear.' : 'Nothing to do. Just stay.';
}

/** What is happening inside at a moment of the beat, for the strip under the heart. */
export function insideNow(ms: number): string {
  if (ms < -10) return 'The upper chambers give one last squeeze.';
  if (ms < 62) return 'Lub. The doors in shut, and pressure builds.';
  if (ms < 335) return 'The way out is open. Blood is leaving.';
  if (ms < 430) return 'Dub. The doors out shut.';
  return 'The doors in are open. Your heart is filling.';
}

export const spokenTime = (sec: number): string => {
  const s = Math.floor(sec);
  if (s < 60) return `${s} quiet second${s === 1 ? '' : 's'}`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  const minutes = `${m === 1 ? 'one' : m} quiet minute${m === 1 ? '' : 's'}`;
  return rest === 0 ? minutes : `${m}:${String(rest).padStart(2, '0')} quiet minutes`;
};

/** This visit's push against the person's calm beat. */
export function pushAgainstCalm(snap: Pick<SeismicRawSnapshot, 'lvetMs' | 'bpm'>, calm: { lvetMs: number | null; bpm: number | null } | null): string {
  if (snap.lvetMs === null) return 'How long each beat pushes blood out';
  if (!calm || calm.lvetMs === null) return 'How long each beat pushes blood out. Your usual is learned over three visits.';
  const change = snap.lvetMs - calm.lvetMs;
  if (Math.abs(change) < 8) return 'Same as your calm beat';
  const faster = snap.bpm !== null && calm.bpm !== null && snap.bpm > calm.bpm + 3;
  const slower = snap.bpm !== null && calm.bpm !== null && snap.bpm < calm.bpm - 3;
  const by = `${Math.abs(change)} ms ${change < 0 ? 'shorter' : 'longer'} than your calm beat`;
  if (change < 0 && faster) return `${by}. A faster heart pushes shorter.`;
  if (change > 0 && slower) return `${by}. A slower heart pushes longer.`;
  return by;
}
