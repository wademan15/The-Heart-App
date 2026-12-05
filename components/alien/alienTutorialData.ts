/**
 * Curated Cinematic Alien-to-English Visual Tutorial Beats
 * Steady rock-solid label anchors paired with 60 fps 3D/DOM-projected moving laser beams
 * and directional arrowheads tracking every live element.
 */

import type { AlienChamberId, AlienLookIndex } from './alienTypes.ts';

export type AlienTutorialTargetKey =
  | 'future_arc'
  | 'hr_scattered'
  | 'now_star'
  | 'past_gold'
  | 'audio_btn';

export interface AlienTutorialBeat {
  id: string;
  targetKey: AlienTutorialTargetKey;
  transmissionTag: string;
  alienGlyphs: string;
  label: string;
  decodedText: string;
  subHint: string;
  tagDesktop: { xPct: number; yPct: number };
  tagMobile: { xPct: number; yPct: number };
  anchorDesktop: { xPct: number; yPct: number };
  anchorMobile: { xPct: number; yPct: number };
  demoState: {
    coherence: number;
    mayerLock: number;
    pastGoldFill: number;
    breathRateBpm: number;
  };
  durationMs: number;
}

export const ALIEN_TUTORIALS: Partial<
  Record<AlienChamberId, Partial<Record<AlienLookIndex, AlienTutorialBeat[]>>>
> = {
  horizon: {
    0: [
      {
        id: 'ia_future_arc',
        targetKey: 'future_arc',
        transmissionTag: 'TRANSMISSION 01 / 05',
        alienGlyphs: '⟐ 〰 ◌ ⟡ ◈',
        label: 'FUTURE BREATH ARC',
        decodedText: 'THE DOTTED ARC IS THE BREATH TO COME — THE PATH OF THE STAR.',
        subHint: 'Inhale gently as the wave climbs. Soften into exhale as it descends.',
        tagDesktop: { xPct: 76, yPct: 19 },
        tagMobile: { xPct: 68, yPct: 20 },
        anchorDesktop: { xPct: 83, yPct: 48 },
        anchorMobile: { xPct: 79, yPct: 48 },
        demoState: {
          coherence: 0.56,
          mayerLock: 0.56,
          pastGoldFill: 0.24,
          breathRateBpm: 5.5
        },
        durationMs: 6500
      },
      {
        id: 'ia_scattered',
        targetKey: 'hr_scattered',
        transmissionTag: 'TRANSMISSION 02 / 05',
        alienGlyphs: '∿ ⌬ ⫼ ◌ ⟁',
        label: 'YOUR HEART · PLASMA CURRENT',
        decodedText:
          'YOU ARE THE PLASMA CURRENT. WHEN THOUGHT SCATTERS, YOUR STREAM DRIFTS OUTSIDE THE BREATH IN COLD CYAN.',
        subHint:
          'A cramped cyan current outside the hollow sapphire breath channel reveals rhythm fighting your breath.',
        tagDesktop: { xPct: 26, yPct: 19 },
        tagMobile: { xPct: 38, yPct: 20 },
        anchorDesktop: { xPct: 33, yPct: 50 },
        anchorMobile: { xPct: 30, yPct: 50 },
        demoState: {
          coherence: 0.14,
          mayerLock: 0.12,
          pastGoldFill: 0.0,
          breathRateBpm: 5.5
        },
        durationMs: 7500
      },
      {
        id: 'ia_crucible',
        targetKey: 'now_star',
        transmissionTag: 'TRANSMISSION 03 / 05',
        alienGlyphs: '◈ ⊹ ◎ ⟐ ⟡',
        label: 'THE STAR · NOW',
        decodedText:
          'THIS STAR IS NOW — YOUR BREATH IN THE PRESENT MOMENT. CHASE IT SMOOTHLY.',
        subHint:
          'As your plasma current approaches the breath conduit, gravity gathers around the Star.',
        tagDesktop: { xPct: 58, yPct: 18 },
        tagMobile: { xPct: 52, yPct: 19 },
        anchorDesktop: { xPct: 68, yPct: 50 },
        anchorMobile: { xPct: 68, yPct: 50 },
        demoState: {
          coherence: 0.66,
          mayerLock: 0.68,
          pastGoldFill: 0.18,
          breathRateBpm: 5.5
        },
        durationMs: 7000
      },
      {
        id: 'ia_transmutation',
        targetKey: 'past_gold',
        transmissionTag: 'TRANSMISSION 04 / 05',
        alienGlyphs: '◈ ⟡ ∞ ⟐ ◈',
        label: 'PLASMA DIFFUSION & GOLD',
        decodedText:
          'WHEN YOUR CURRENT MERGES INTO THE BREATH, PLASMA DIFFUSES INTO THE OPEN SPACE AND IGNITES — POURING MOLTEN GOLD BACKWARD TO HEAL YOUR PAST.',
        subHint:
          'Double-helix Birkeland currents fill the unified glass chamber and awaken the void.',
        tagDesktop: { xPct: 38, yPct: 18 },
        tagMobile: { xPct: 44, yPct: 19 },
        anchorDesktop: { xPct: 48, yPct: 47 },
        anchorMobile: { xPct: 46, yPct: 47 },
        demoState: {
          coherence: 0.94,
          mayerLock: 0.95,
          pastGoldFill: 1.0,
          breathRateBpm: 5.5
        },
        durationMs: 8500
      },
      {
        id: 'ia_eyes_closed',
        targetKey: 'audio_btn',
        transmissionTag: 'TRANSMISSION 05 / 05',
        alienGlyphs: '◎ 〰 ⊹ ⟡ ◌',
        label: 'EYES-CLOSED AUDIO & PACE',
        decodedText:
          'WHEN THE GOLDEN CHORD OPENS, CLOSE YOUR EYES. THE TIDE AND CHIME WILL GUIDE YOU ON ANY SPEAKER.',
        subHint:
          'Tap the Soundwave glyph below for mono- and headphone-ready audio; tap the Aperture to tune pace.',
        tagDesktop: { xPct: 80, yPct: 84 },
        tagMobile: { xPct: 76, yPct: 80 },
        anchorDesktop: { xPct: 58, yPct: 91 },
        anchorMobile: { xPct: 66, yPct: 91 },
        demoState: {
          coherence: 0.92,
          mayerLock: 0.94,
          pastGoldFill: 0.94,
          breathRateBpm: 5.5
        },
        durationMs: 7500
      }
    ]
  }
};

export function getTutorialForLook(
  chamber: AlienChamberId,
  look: AlienLookIndex
): AlienTutorialBeat[] | null {
  return ALIEN_TUTORIALS[chamber]?.[look] ?? null;
}
