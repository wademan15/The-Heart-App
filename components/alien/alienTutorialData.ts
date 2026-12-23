/**
 * Curated Cinematic Alien-to-English Visual Tutorial Beats
 * Steady rock-solid label anchors paired with 60 fps 3D/DOM-projected moving laser beams
 * and directional arrowheads tracking every live element.
 */

import type { AlienChamberId, AlienLookIndex } from './alienTypes.ts';
import { shaganSeal } from './shaganLanguage.ts';
import { ALIEN_CODEX } from './alienCodexData.ts';

export type AlienTutorialTargetKey =
  | 'future_arc'
  | 'hr_scattered'
  | 'now_star'
  | 'past_gold'
  | 'ib_breath_pearl'
  | 'ib_hr_pearl'
  | 'ib_bridge'
  | 'ib_halo_rings'
  | 'ic_outer_strings'
  | 'ic_gold_pillar'
  | 'ic_kiss_blade'
  | 'ic_acoustic_rings'
  | 'id_eclipse_breath'
  | 'id_river_stream'
  | 'id_canyon_strata'
  | 'id_golden_highway'
  | 'ie_orbiter_pearl'
  | 'ie_knot_loop'
  | 'ie_crossover_heart'
  | 'ie_ghost_echoes'
  | 'audio_btn';

export interface AlienTutorialBeat {
  id: string;
  targetKey: AlienTutorialTargetKey;
  transmissionTag: string;
  alienGlyphs: string;
  alienReading: string;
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

const BEAT_SEAL_AUDIO = shaganSeal([['IGI', 'SILIM'], ['SHIR', 'ZI']]);
const BEAT_SEAL_IA_1 = shaganSeal([['U', 'KUR'], ['ZI', 'AN']]);
const BEAT_SEAL_IA_2 = shaganSeal([['SHAG', 'A'], ['KUR', 'NE']]);
const BEAT_SEAL_IA_3 = shaganSeal([['AN', 'U'], ['SHAG', 'KU']]);
const BEAT_SEAL_IA_4 = shaganSeal([['KU', 'A'], ['GUR', 'GAL']]);

const BEAT_SEAL_IB_1 = shaganSeal([['GUR', 'ZI'], ['KI', 'KU']]);
const BEAT_SEAL_IB_2 = shaganSeal([['SHAG', 'NE'], ['A', 'KUR']]);
const BEAT_SEAL_IB_3 = shaganSeal([['DIM', 'KUR'], ['NE', 'KU']]);
const BEAT_SEAL_IB_4 = shaganSeal([['GUR', 'AN'], ['KU', 'GAL']]);

const BEAT_SEAL_IC_1 = shaganSeal([['SHIR', 'DIM'], ['KUR', 'NE']]);
const BEAT_SEAL_IC_2 = shaganSeal([['DIM', 'GAL'], ['ZI', 'KU']]);
const BEAT_SEAL_IC_3 = shaganSeal([['NE', 'KU'], ['SHIR', 'AN']]);
const BEAT_SEAL_IC_4 = shaganSeal([['GUR', 'SHIR'], ['GAL', 'KU']]);

const BEAT_SEAL_ID_1 = shaganSeal([['KUR', 'AN'], ['ZI', 'GUR']]);
const BEAT_SEAL_ID_2 = shaganSeal([['SHAG', 'A'], ['KUR', 'SHIR']]);
const BEAT_SEAL_ID_3 = shaganSeal([['KUR', 'KI'], ['A', 'KU']]);
const BEAT_SEAL_ID_4 = shaganSeal([['AN', 'U'], ['A', 'KU']]);

const BEAT_SEAL_IE_1 = shaganSeal([['GUR', 'ZI'], ['NE', 'KU']]);
const BEAT_SEAL_IE_2 = shaganSeal([['ME', 'GUR'], ['ZI', 'SHAG']]);
const BEAT_SEAL_IE_3 = shaganSeal([['KU', 'GUR'], ['AN', 'NE']]);
const BEAT_SEAL_IE_4 = shaganSeal([['SHIR', 'U'], ['GUR', 'SILIM']]);

const makeEyesClosedBeat = (id: string, subHint?: string): AlienTutorialBeat => ({
  id,
  targetKey: 'audio_btn',
  transmissionTag: 'TRANSMISSION 05 / 05',
  alienGlyphs: BEAT_SEAL_AUDIO.glyphs,
  alienReading: BEAT_SEAL_AUDIO.reading,
  label: 'EYES-CLOSED AUDIO & PACE',
  decodedText:
    'WHEN HEART AND BREATH CONVERGE, THE TIDE AND CHIMES ANSWER BY EAR — DRIFTING THROUGH SUSPENDED MIST WHEN SCATTERED AND BLOOMING INTO LUMINOUS HARMONY IN SYNC.',
  subHint:
    subHint ??
    'Tap Soundwave below to open the Sound Mixer: choose Ambient Music loops, nature soundscapes, or breath tides—every voice listens directly to your body.',
  tagDesktop: { xPct: 74, yPct: 54 },
  tagMobile: { xPct: 68, yPct: 50 },
  anchorDesktop: { xPct: 58, yPct: 91 },
  anchorMobile: { xPct: 66, yPct: 91 },
  demoState: {
    coherence: 0.94,
    mayerLock: 0.95,
    pastGoldFill: 1.0,
    breathRateBpm: 5.5
  },
  durationMs: 7500
});

export const ALIEN_TUTORIALS: Partial<
  Record<AlienChamberId, Partial<Record<AlienLookIndex, AlienTutorialBeat[]>>>
> = {
  horizon: {
    0: [
      {
        id: 'ia_future_arc',
        targetKey: 'future_arc',
        transmissionTag: 'TRANSMISSION 01 / 05',
        alienGlyphs: BEAT_SEAL_IA_1.glyphs,
        alienReading: BEAT_SEAL_IA_1.reading,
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
        alienGlyphs: BEAT_SEAL_IA_2.glyphs,
        alienReading: BEAT_SEAL_IA_2.reading,
        label: 'YOUR HEART · SCATTERED',
        decodedText:
          'YOU ARE THE HEART WAVE. WHEN OFF-PACE, YOUR CYAN RIBBON MISSES THE STAR.',
        subHint:
          'A cyan wave shows heart rhythm drifting above or below your breath.',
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
        alienGlyphs: BEAT_SEAL_IA_3.glyphs,
        alienReading: BEAT_SEAL_IA_3.reading,
        label: 'THE STAR · NOW',
        decodedText:
          'WHEN YOUR HEART WAVE CATCHES THIS STAR IN THE PRESENT MOMENT, GOLD IGNITES.',
        subHint:
          'Match the breath curve smoothly until your ribbon tip kisses straight into the Star.',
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
        alienGlyphs: BEAT_SEAL_IA_4.glyphs,
        alienReading: BEAT_SEAL_IA_4.reading,
        label: 'BRAIDED GOLD & RESONANCE',
        decodedText:
          'SUSTAIN PHASE LOCK TO POUR LIQUID GOLD BACKWARD ALONG THE RIBBON AND LAUNCH RINGS.',
        subHint:
          'Every coherent breath scrolls earned 24k gold backward into your recent timeline.',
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
      makeEyesClosedBeat('ia_eyes_closed')
    ],
    1: [
      {
        id: 'ib_breath_pearl',
        targetKey: 'ib_breath_pearl',
        transmissionTag: 'TRANSMISSION 01 / 05',
        alienGlyphs: BEAT_SEAL_IB_1.glyphs,
        alienReading: BEAT_SEAL_IB_1.reading,
        label: 'OUTER BREATH PEARL',
        decodedText:
          'THE SAPPHIRE CRYSTAL ORBITS THE OUTER RING IN TIME WITH YOUR BREATH CYCLE.',
        subHint:
          '12 o’clock marks peak inhale; 6 o’clock marks the calm bottom of exhale.',
        tagDesktop: { xPct: 22, yPct: 22 },
        tagMobile: { xPct: 32, yPct: 20 },
        anchorDesktop: { xPct: 62, yPct: 68 },
        anchorMobile: { xPct: 62, yPct: 68 },
        demoState: {
          coherence: 0.56,
          mayerLock: 0.58,
          pastGoldFill: 0.25,
          breathRateBpm: 5.5
        },
        durationMs: 6500
      },
      {
        id: 'ib_hr_pearl',
        targetKey: 'ib_hr_pearl',
        transmissionTag: 'TRANSMISSION 02 / 05',
        alienGlyphs: BEAT_SEAL_IB_2.glyphs,
        alienReading: BEAT_SEAL_IB_2.reading,
        label: 'INNER HEART MARBLE',
        decodedText:
          'THE INNER JEWEL TRACKS YOUR HEARTBEAT ACCELERATION. SCATTERED BREATH LEAVES IT IN COLD CYAN.',
        subHint:
          'When heart and breath drift out of phase, the two pearls wander on separate clock angles.',
        tagDesktop: { xPct: 76, yPct: 24 },
        tagMobile: { xPct: 68, yPct: 20 },
        anchorDesktop: { xPct: 42, yPct: 58 },
        anchorMobile: { xPct: 42, yPct: 58 },
        demoState: {
          coherence: 0.14,
          mayerLock: 0.12,
          pastGoldFill: 0.0,
          breathRateBpm: 5.5
        },
        durationMs: 7500
      },
      {
        id: 'ib_bridge',
        targetKey: 'ib_bridge',
        transmissionTag: 'TRANSMISSION 03 / 05',
        alienGlyphs: BEAT_SEAL_IB_3.glyphs,
        alienReading: BEAT_SEAL_IB_3.reading,
        label: 'RADIAL TANDEM BRIDGE',
        decodedText:
          'ALIGN BOTH PEARLS SIDE-BY-SIDE ON THE SAME RADIUS TO IGNITE THE MOLTEN PLASMA BRIDGE.',
        subHint:
          'A faint filament shimmers as phase closes inside 45° — full alignment locks the golden beam.',
        tagDesktop: { xPct: 77, yPct: 56 },
        tagMobile: { xPct: 68, yPct: 52 },
        anchorDesktop: { xPct: 56, yPct: 64 },
        anchorMobile: { xPct: 56, yPct: 64 },
        demoState: {
          coherence: 0.88,
          mayerLock: 0.90,
          pastGoldFill: 0.85,
          breathRateBpm: 5.5
        },
        durationMs: 7500
      },
      {
        id: 'ib_halo_rings',
        targetKey: 'ib_halo_rings',
        transmissionTag: 'TRANSMISSION 04 / 05',
        alienGlyphs: BEAT_SEAL_IB_4.glyphs,
        alienReading: BEAT_SEAL_IB_4.reading,
        label: 'GOLDEN ASTROLABE BLOOM',
        decodedText:
          'HOLD TANDEM LOCK TO SEND GOLDEN BEAT WAVES RIPPLING OUT THROUGH ALL NINE ASTROLABE RINGS.',
        subHint:
          'Outer hairline halos warm from slate-blue to radiant 24k gold on sustained resonance.',
        tagDesktop: { xPct: 22, yPct: 56 },
        tagMobile: { xPct: 34, yPct: 50 },
        anchorDesktop: { xPct: 50, yPct: 16 },
        anchorMobile: { xPct: 50, yPct: 20 },
        demoState: {
          coherence: 0.94,
          mayerLock: 0.95,
          pastGoldFill: 1.0,
          breathRateBpm: 5.5
        },
        durationMs: 7500
      },
      makeEyesClosedBeat('ib_eyes_closed')
    ],
    2: [
      {
        id: 'ic_outer_strings',
        targetKey: 'ic_outer_strings',
        transmissionTag: 'TRANSMISSION 01 / 05',
        alienGlyphs: BEAT_SEAL_IC_1.glyphs,
        alienReading: BEAT_SEAL_IC_1.reading,
        label: 'SPECTRUM STRESS STRINGS',
        decodedText:
          'EACH OUTER FILAMENT MAPS A REAL HRV FREQUENCY BAND. SCATTERED BREATH EXCITES THE SIDE STRINGS.',
        subHint:
          'Bright cyan shimmer on the outer strings reveals fragmented low- or high-frequency energy.',
        tagDesktop: { xPct: 20, yPct: 22 },
        tagMobile: { xPct: 34, yPct: 20 },
        anchorDesktop: { xPct: 25, yPct: 48 },
        anchorMobile: { xPct: 24, yPct: 48 },
        demoState: {
          coherence: 0.14,
          mayerLock: 0.12,
          pastGoldFill: 0.0,
          breathRateBpm: 5.5
        },
        durationMs: 7000
      },
      {
        id: 'ic_gold_pillar',
        targetKey: 'ic_gold_pillar',
        transmissionTag: 'TRANSMISSION 02 / 05',
        alienGlyphs: BEAT_SEAL_IC_2.glyphs,
        alienReading: BEAT_SEAL_IC_2.reading,
        label: 'RESONANCE PILLARS · 0.10 HZ',
        decodedText:
          'AS BREATH SETTLES NEAR 5.5–6 BPM, ALL SPECTRAL POWER DRAINS INWARD TO SWELL THE TWIN GLASS PILLARS.',
        subHint:
          'Outer strings go obsidian-still while the molten-gold and sapphire helixes expand with every breath.',
        tagDesktop: { xPct: 22, yPct: 56 },
        tagMobile: { xPct: 36, yPct: 52 },
        anchorDesktop: { xPct: 47, yPct: 48 },
        anchorMobile: { xPct: 46, yPct: 48 },
        demoState: {
          coherence: 0.68,
          mayerLock: 0.70,
          pastGoldFill: 0.45,
          breathRateBpm: 5.5
        },
        durationMs: 7500
      },
      {
        id: 'ic_kiss_blade',
        targetKey: 'ic_kiss_blade',
        transmissionTag: 'TRANSMISSION 03 / 05',
        alienGlyphs: BEAT_SEAL_IC_3.glyphs,
        alienReading: BEAT_SEAL_IC_3.reading,
        label: 'HARMONIC KISS NEEDLE',
        decodedText:
          'AT PURE RESONANCE, A VERTICAL WHITE-GOLD LIGHT BLADE IGNITES BETWEEN THE TWO PILLARS.',
        subHint:
          'It lengthens with your inhale and flashes softly on each coherent heartbeat.',
        tagDesktop: { xPct: 78, yPct: 24 },
        tagMobile: { xPct: 68, yPct: 20 },
        anchorDesktop: { xPct: 50, yPct: 50 },
        anchorMobile: { xPct: 50, yPct: 50 },
        demoState: {
          coherence: 0.94,
          mayerLock: 0.95,
          pastGoldFill: 1.0,
          breathRateBpm: 5.5
        },
        durationMs: 7000
      },
      {
        id: 'ic_acoustic_rings',
        targetKey: 'ic_acoustic_rings',
        transmissionTag: 'TRANSMISSION 04 / 05',
        alienGlyphs: BEAT_SEAL_IC_4.glyphs,
        alienReading: BEAT_SEAL_IC_4.reading,
        label: 'ACOUSTIC RINGS',
        decodedText:
          'WHEN NOISE COLLAPSES INTO ONE GOLDEN CHORD, THE BACKGROUND RINGS WARM AND PULSE OUTWARD.',
        subHint:
          'The quiet obsidian outer harp lets you confirm pure 0.10 Hz focus at a glance.',
        tagDesktop: { xPct: 78, yPct: 56 },
        tagMobile: { xPct: 68, yPct: 52 },
        anchorDesktop: { xPct: 67, yPct: 36 },
        anchorMobile: { xPct: 66, yPct: 36 },
        demoState: {
          coherence: 0.94,
          mayerLock: 0.95,
          pastGoldFill: 1.0,
          breathRateBpm: 5.5
        },
        durationMs: 7500
      },
      makeEyesClosedBeat('ic_eyes_closed')
    ],
    3: [
      {
        id: 'id_eclipse_breath',
        targetKey: 'id_eclipse_breath',
        transmissionTag: 'TRANSMISSION 01 / 05',
        alienGlyphs: BEAT_SEAL_ID_1.glyphs,
        alienReading: BEAT_SEAL_ID_1.reading,
        label: 'HORIZON BREATH APERTURE',
        decodedText:
          'FOLLOW THE LUMINOUS RING AROUND THE ECLIPSE — IT EXPANDS AS YOU INHALE AND SOFTENS AS YOU EXHALE.',
        subHint:
          'Let your chest rise and fall with the canyon horizon tide at ~5.5 breaths per minute.',
        tagDesktop: { xPct: 50, yPct: 18 },
        tagMobile: { xPct: 50, yPct: 19 },
        anchorDesktop: { xPct: 50, yPct: 34 },
        anchorMobile: { xPct: 50, yPct: 35 },
        demoState: {
          coherence: 0.56,
          mayerLock: 0.58,
          pastGoldFill: 0.25,
          breathRateBpm: 5.5
        },
        durationMs: 6500
      },
      {
        id: 'id_river_stream',
        targetKey: 'id_river_stream',
        transmissionTag: 'TRANSMISSION 02 / 05',
        alienGlyphs: BEAT_SEAL_ID_2.glyphs,
        alienReading: BEAT_SEAL_ID_2.reading,
        label: 'TURBULENT HEART STREAM',
        decodedText:
          'WHEN OUT OF SYNC, YOUR HEART SPLITS THE RIVER INTO CHOPPY COLD-CYAN THREADS.',
        subHint:
          'Smooth rhythmic breathing calms the side-to-side heart-rate jitter along the canyon floor.',
        tagDesktop: { xPct: 23, yPct: 24 },
        tagMobile: { xPct: 36, yPct: 20 },
        anchorDesktop: { xPct: 50, yPct: 76 },
        anchorMobile: { xPct: 50, yPct: 74 },
        demoState: {
          coherence: 0.14,
          mayerLock: 0.12,
          pastGoldFill: 0.0,
          breathRateBpm: 5.5
        },
        durationMs: 7500
      },
      {
        id: 'id_canyon_strata',
        targetKey: 'id_canyon_strata',
        transmissionTag: 'TRANSMISSION 03 / 05',
        alienGlyphs: BEAT_SEAL_ID_3.glyphs,
        alienReading: BEAT_SEAL_ID_3.reading,
        label: 'BLOWN-GLASS CANYON STRATA',
        decodedText:
          'TWENTY-EIGHT OBSIDIAN WAVE WALLS SWELL WITH YOUR BREATH AND CATCH WARM GOLD AS LOCK BUILDS.',
        subHint:
          'Notice jagged ripples smoothing into sleek, mirror-like dark crystal ridges.',
        tagDesktop: { xPct: 21, yPct: 56 },
        tagMobile: { xPct: 34, yPct: 52 },
        anchorDesktop: { xPct: 28, yPct: 54 },
        anchorMobile: { xPct: 26, yPct: 56 },
        demoState: {
          coherence: 0.66,
          mayerLock: 0.68,
          pastGoldFill: 0.45,
          breathRateBpm: 5.5
        },
        durationMs: 7000
      },
      {
        id: 'id_golden_highway',
        targetKey: 'id_golden_highway',
        transmissionTag: 'TRANSMISSION 04 / 05',
        alienGlyphs: BEAT_SEAL_ID_4.glyphs,
        alienReading: BEAT_SEAL_ID_4.reading,
        label: 'UNIFIED GOLDEN HORIZON',
        decodedText:
          'AT SUSTAINED COHERENCE, ALL SIX RIVER THREADS FUSE INTO A BLAZING MOLTEN-GOLD HIGHWAY TO THE SUN.',
        subHint:
          'The eclipse corona opens wide and bathes every inner obsidian canyon ridge in 24k gold.',
        tagDesktop: { xPct: 78, yPct: 54 },
        tagMobile: { xPct: 66, yPct: 50 },
        anchorDesktop: { xPct: 50, yPct: 56 },
        anchorMobile: { xPct: 50, yPct: 56 },
        demoState: {
          coherence: 0.94,
          mayerLock: 0.95,
          pastGoldFill: 1.0,
          breathRateBpm: 5.5
        },
        durationMs: 7500
      },
      makeEyesClosedBeat('id_eyes_closed')
    ],
    4: [
      {
        id: 'ie_orbiter_pearl',
        targetKey: 'ie_orbiter_pearl',
        transmissionTag: 'TRANSMISSION 01 / 05',
        alienGlyphs: BEAT_SEAL_IE_1.glyphs,
        alienReading: BEAT_SEAL_IE_1.reading,
        label: 'MOLTEN BREATH ORBITER',
        decodedText:
          'THIS INCANDESCENT ORB TRAVELS THE FIGURE-8 IN PHASE WITH EVERY INHALE AND EXHALE.',
        subHint:
          'Follow its smooth figure-8 cadence — rising through the crossover and gliding through each loop.',
        tagDesktop: { xPct: 23, yPct: 56 },
        tagMobile: { xPct: 36, yPct: 52 },
        anchorDesktop: { xPct: 30, yPct: 68 },
        anchorMobile: { xPct: 30, yPct: 68 },
        demoState: {
          coherence: 0.56,
          mayerLock: 0.58,
          pastGoldFill: 0.25,
          breathRateBpm: 5.5
        },
        durationMs: 6500
      },
      {
        id: 'ie_knot_loop',
        targetKey: 'ie_knot_loop',
        transmissionTag: 'TRANSMISSION 02 / 05',
        alienGlyphs: BEAT_SEAL_IE_2.glyphs,
        alienReading: BEAT_SEAL_IE_2.reading,
        label: 'PHASE-PORTRAIT KNOT',
        decodedText:
          'YOUR LIVE BREATH-TO-HEART RATIO SCULPTS THIS TUBE. DISCORD WARPS THE LOOP IN COOL CYAN.',
        subHint:
          'As rhythm aligns, tangled torsion collapses into a crisp, symmetrical infinity knot.',
        tagDesktop: { xPct: 77, yPct: 22 },
        tagMobile: { xPct: 68, yPct: 20 },
        anchorDesktop: { xPct: 78, yPct: 48 },
        anchorMobile: { xPct: 78, yPct: 48 },
        demoState: {
          coherence: 0.14,
          mayerLock: 0.12,
          pastGoldFill: 0.0,
          breathRateBpm: 5.5
        },
        durationMs: 7500
      },
      {
        id: 'ie_crossover_heart',
        targetKey: 'ie_crossover_heart',
        transmissionTag: 'TRANSMISSION 03 / 05',
        alienGlyphs: BEAT_SEAL_IE_3.glyphs,
        alienReading: BEAT_SEAL_IE_3.reading,
        label: 'CROSSOVER RESONANCE LOCK',
        decodedText:
          'WHEN THE LOOP SNAPS CLEAN, GOLDEN RINGS AND A STAR FLARE BLOOM AT THE CENTER CROSSING.',
        subHint:
          'Hold balanced coherence to awaken the central harmonic rings and unify both inner streams.',
        tagDesktop: { xPct: 50, yPct: 18 },
        tagMobile: { xPct: 50, yPct: 19 },
        anchorDesktop: { xPct: 50, yPct: 50 },
        anchorMobile: { xPct: 50, yPct: 50 },
        demoState: {
          coherence: 0.94,
          mayerLock: 0.95,
          pastGoldFill: 1.0,
          breathRateBpm: 5.5
        },
        durationMs: 7500
      },
      {
        id: 'ie_ghost_echoes',
        targetKey: 'ie_ghost_echoes',
        transmissionTag: 'TRANSMISSION 04 / 05',
        alienGlyphs: BEAT_SEAL_IE_4.glyphs,
        alienReading: BEAT_SEAL_IE_4.reading,
        label: 'HARMONIC GHOST ECHOES',
        decodedText:
          'BEHIND THE GLASS KNOT, NINE HAIRLINE HARMONICS ALIGN INTO RADIANT GOLD AS YOUR STILLNESS DEEPENS.',
        subHint:
          'Every breath cycle settles the outer ghost lines into razor symmetry.',
        tagDesktop: { xPct: 22, yPct: 22 },
        tagMobile: { xPct: 34, yPct: 20 },
        anchorDesktop: { xPct: 25, yPct: 28 },
        anchorMobile: { xPct: 25, yPct: 30 },
        demoState: {
          coherence: 0.94,
          mayerLock: 0.95,
          pastGoldFill: 1.0,
          breathRateBpm: 5.5
        },
        durationMs: 7000
      },
      makeEyesClosedBeat('ie_eyes_closed')
    ]
  }
};

const CODEX_TUTORIAL_CACHE = new Map<string, AlienTutorialBeat[]>();

export function getTutorialForLook(
  chamber: AlienChamberId,
  look: AlienLookIndex
): AlienTutorialBeat[] | null {
  const curated = ALIEN_TUTORIALS[chamber]?.[look];
  if (curated) return curated;

  const key = `${chamber}:${look}`;
  const cached = CODEX_TUTORIAL_CACHE.get(key);
  if (cached) return cached;

  const chamberCodex = ALIEN_CODEX[chamber];
  const lookCodex = chamberCodex?.looks[look];
  if (!chamberCodex || !lookCodex) return null;

  const beats: AlienTutorialBeat[] = [
    {
      id: `${chamber}_${look}_visual`,
      targetKey: 'now_star',
      transmissionTag: 'TRANSMISSION 01 / 04',
      alienGlyphs: lookCodex.alienGlyphs,
      alienReading: lookCodex.alienReading,
      label: lookCodex.name.toUpperCase(),
      decodedText: lookCodex.visualGuide.toUpperCase(),
      subHint: lookCodex.transmission,
      tagDesktop: { xPct: 50, yPct: 24 },
      tagMobile: { xPct: 50, yPct: 24 },
      anchorDesktop: { xPct: 50, yPct: 44 },
      anchorMobile: { xPct: 50, yPct: 44 },
      demoState: { coherence: 0.72, mayerLock: 0.74, pastGoldFill: 0.65, breathRateBpm: 5.5 },
      durationMs: 7500
    },
    {
      id: `${chamber}_${look}_practice`,
      targetKey: 'future_arc',
      transmissionTag: 'TRANSMISSION 02 / 04',
      alienGlyphs: BEAT_SEAL_IA_2.glyphs,
      alienReading: BEAT_SEAL_IA_2.reading,
      label: 'HOW TO PRACTICE',
      decodedText: lookCodex.practiceCue.toUpperCase(),
      subHint: chamberCodex.goal,
      tagDesktop: { xPct: 52, yPct: 24 },
      tagMobile: { xPct: 50, yPct: 24 },
      anchorDesktop: { xPct: 52, yPct: 54 },
      anchorMobile: { xPct: 52, yPct: 54 },
      demoState: { coherence: 0.85, mayerLock: 0.86, pastGoldFill: 0.82, breathRateBpm: 5.5 },
      durationMs: 7500
    },
    {
      id: `${chamber}_${look}_sound`,
      targetKey: 'past_gold',
      transmissionTag: 'TRANSMISSION 03 / 04',
      alienGlyphs: BEAT_SEAL_AUDIO.glyphs,
      alienReading: BEAT_SEAL_AUDIO.reading,
      label: 'SOUND & HARMONY',
      decodedText: lookCodex.audioGuide.toUpperCase(),
      subHint: chamberCodex.chamberAudioOverview,
      tagDesktop: { xPct: 48, yPct: 24 },
      tagMobile: { xPct: 50, yPct: 24 },
      anchorDesktop: { xPct: 48, yPct: 48 },
      anchorMobile: { xPct: 48, yPct: 48 },
      demoState: { coherence: 0.92, mayerLock: 0.92, pastGoldFill: 0.95, breathRateBpm: 5.5 },
      durationMs: 7500
    },
    {
      ...makeEyesClosedBeat(`${chamber}_${look}_audio`),
      transmissionTag: 'TRANSMISSION 04 / 04'
    }
  ];

  CODEX_TUTORIAL_CACHE.set(key, beats);
  return beats;
}
