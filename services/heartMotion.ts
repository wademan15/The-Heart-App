/**
 * How the heart moves through one beat, in the picture's own milliseconds from the R peak.
 *
 * The order is Buckberg's (Basic science review: The helix and the heart, 2002): the band wraps the base
 * and narrows it, then wrings the heart and shortens it, then untwists and lengthens it before any blood
 * comes in, then lets it widen. The rotation angles use healthy adult speckle-tracking values
 * (Kocabay et al. 2014, Rev Esp Cardiol 67(8):651-658, adults 18-80 yr; seen from the tip): apical rotation
 * +14.8 deg CCW, basal rotation -8.2 deg CW (net twist 23.0 deg). Early systolic basal CCW turn is ~2.5 deg
 * (Sengupta et al. 2008, JACC). Adult longitudinal descent (MAPSE) is 12-15 mm (Matos et al. 2012, JASE
 * 25(9):969-974; 14 mm in openHeartShaders.ts).
 */
import { AC, AO, MO, ramp } from './valvePlayhead.ts';

const DEG = Math.PI / 180;
/** Turns seen from the tip, counterclockwise positive (Kocabay et al. 2014, healthy adults). */
export const TIP_TURN = 14.8 * DEG;
export const BASE_TURN = -8.2 * DEG;
export const BASE_FIRST_TURN = 2.5 * DEG;

export interface HeartMotion {
  /** 0..1 how tightly the band around the base squeezes. */
  narrow: number;
  /** 0..1 how far the base has come down toward the tip. Below 0 the upper chambers have drawn it up a little further. */
  shorten: number;
  /** 0..1 how much the walls have thickened inward. */
  thicken: number;
  /** Radians, seen from the tip. */
  tip: number;
  base: number;
  /** -1..1 how full the upper chambers are. */
  atria: number;
}

export function heartMotion(t: number): HeartMotion {
  const peak = AO + 0.92 * (AC - AO);
  const wring = ramp(AO - 6, peak, t);
  // A fifth of the twist lets go before blood comes in, most of the rest in the first rush
  const unwring = 0.08 * ramp(peak, AC, t) + 0.24 * ramp(AC - 10, MO, t) + 0.58 * ramp(MO - 10, MO + 105, t) + 0.1 * ramp(MO + 90, 660, t);
  const twist = wring * (1 - unwring);
  const firstTurn = ramp(-6, AO - 12, t) * (1 - ramp(AO - 8, AO + 70, t));
  // It springs back first. Then blood on both sides of the open valve floor pushes harder on the wider side
  // below, so the floor keeps rising like a piston until the next beat (Maksuti et al. 2017, PMC5334655)
  const lengthen = 0.34 * ramp(AC - 14, MO, t) + 0.46 * ramp(MO - 10, MO + 125, t) + 0.2 * ramp(MO + 90, 695, t);
  const topUp = 0.1 * ramp(-165, -70, t) * (1 - ramp(-10, AO, t));
  return {
    narrow: 0.42 * ramp(-4, AO, t) + 0.58 * ramp(AO, AC - 30, t) - ramp(MO, MO + 170, t),
    shorten: ramp(AO, AC - 6, t) - lengthen - topUp,
    thicken: 0.12 * ramp(0, AO, t) + 0.88 * ramp(AO, AC - 10, t) - 0.18 * ramp(AC, MO, t) - 0.82 * ramp(MO, MO + 160, t),
    tip: TIP_TURN * twist,
    base: BASE_FIRST_TURN * firstTurn + BASE_TURN * twist,
    atria: t < AO ? 0.3 - 0.5 * ramp(-165, -70, t) : t < MO ? -0.2 + 1.2 * ramp(AO, MO, t) : 1 - 0.7 * ramp(MO, 620, t)
  };
}
