/**
 * The Alien Codex — Poetic Cosmic Transmission & 5x5 Biofeedback Field Guide
 * Every Chamber (I–V) and Look (A–E) pairs an ornamental Alien Script transmission
 * with its poetic English translation plus exact Visual, Eyes-Closed Audio, and Practice guides.
 */

import type { AlienChamberId, AlienLookIndex } from './alienTypes.ts';
import { shaganSeal } from './shaganLanguage.ts';

export interface AlienLookCodex {
  index: AlienLookIndex;
  code: string;
  name: string;
  alienGlyphs: string;
  alienReading: string;
  transmission: string;
  visualGuide: string;
  audioGuide: string;
  practiceCue: string;
}

export interface AlienChamberCodex {
  id: AlienChamberId;
  roman: string;
  name: string;
  goal: string;
  alienTitle: string;
  alienReading: string;
  chamberTransmission: string;
  chamberAudioOverview: string;
  looks: [AlienLookCodex, AlienLookCodex, AlienLookCodex, AlienLookCodex, AlienLookCodex];
}

const SEAL_H = shaganSeal([['KUR', 'AN'], ['ZI', 'SHAG', 'KU']]);
const SEAL_H_A = shaganSeal([['A', 'ZI'], ['SHAG', 'KU', 'GUR']]);
const SEAL_H_B = shaganSeal([['GUR', 'ZI'], ['SHAG', 'KU']]);
const SEAL_H_C = shaganSeal([['SHIR', 'DIM'], ['GAL', 'KU']]);
const SEAL_H_D = shaganSeal([['KUR', 'A'], ['ZI', 'KU']]);
const SEAL_H_E = shaganSeal([['GUR', 'ME'], ['ZI', 'SHAG', 'KU']]);

const SEAL_C = shaganSeal([['ME', 'DIM'], ['SHIR', 'KU']]);
const SEAL_C_A = shaganSeal([['SHIR', 'ME'], ['DIM', 'KU']]);
const SEAL_C_B = shaganSeal([['DIM', 'ZI'], ['ME', 'GAL']]);
const SEAL_C_C = shaganSeal([['GUR', 'NE'], ['ME', 'KU']]);
const SEAL_C_D = shaganSeal([['U', 'ME'], ['GUR', 'IGI']]);
const SEAL_C_E = shaganSeal([['KUR', 'ME'], ['SILIM', 'KU']]);

const SEAL_V = shaganSeal([['KI', 'SHAG'], ['SILIM', 'NE', 'KU']]);
const SEAL_V_A = shaganSeal([['KI', 'KU'], ['GUR', 'DIM']]);
const SEAL_V_B = shaganSeal([['A', 'SILIM'], ['IGI', 'AN']]);
const SEAL_V_C = shaganSeal([['NE', 'DIM'], ['SHIR', 'A']]);
const SEAL_V_D = shaganSeal([['KI', 'GUR'], ['SILIM', 'U']]);
const SEAL_V_E = shaganSeal([['SHAG', 'KU'], ['NE', 'GAL']]);

const SEAL_M = shaganSeal([['IGI', 'SHIR'], ['U', 'GUR']]);
const SEAL_M_A = shaganSeal([['IGI', 'SHAG'], ['AN', 'KU']]);
const SEAL_M_B = shaganSeal([['SHIR', 'ME'], ['NE', 'KU']]);
const SEAL_M_C = shaganSeal([['U', 'GAL'], ['IGI', 'ZI']]);
const SEAL_M_D = shaganSeal([['SHIR', 'ZI'], ['GUR', 'SHAG']]);
const SEAL_M_E = shaganSeal([['GUR', 'ME'], ['SILIM', 'KU']]);

const SEAL_P = shaganSeal([['KI', 'SILIM'], ['AN', 'GUR']]);
const SEAL_P_A = shaganSeal([['GUR', 'AN'], ['KI', 'SILIM']]);
const SEAL_P_B = shaganSeal([['U', 'GUR'], ['IGI', 'AN']]);
const SEAL_P_C = shaganSeal([['SHAG', 'DIM'], ['KUR', 'SHIR']]);
const SEAL_P_D = shaganSeal([['KI', 'KUR'], ['AN', 'SHIR']]);
const SEAL_P_E = shaganSeal([['ZI', 'A'], ['GUR', 'SILIM']]);

export const ALIEN_CODEX: Record<AlienChamberId, AlienChamberCodex> = {
  horizon: {
    id: 'horizon',
    roman: 'I',
    name: 'The Horizon Harp',
    goal: 'Coherence & Breath Lock',
    alienTitle: SEAL_H.glyphs,
    alienReading: SEAL_H.reading,
    chamberTransmission:
      'Before a star can sing to another star, its tide and its pulse must remember they are one wave. Breathe slowly until your heart rides the crest of your lungs, and the void will answer in gold.',
    chamberAudioOverview:
      'Every sound in the Soundwave Mixer responds directly to your body: Breath Sound rises on inhale and softens on exhale, Breath Turnarounds mark each peak and valley, and both Coherence Bed and Sync Chime bloom warmer whenever heart rate locks rhythm with your breath so you can surf entirely with eyes closed.',
    looks: [
      {
        index: 0,
        code: 'I-A',
        name: 'Phase-Lock Ribbon Surfer',
        alienGlyphs: SEAL_H_A.glyphs,
        alienReading: SEAL_H_A.reading,
        transmission:
          'Watch the silver tide of air meet the electric river of blood. Where their crests embrace, rings of light are born.',
        visualGuide:
          'A translucent sapphire horizon rises on inhale and settles on exhale while your live heart-rate ribbon glides across it. Scattered rhythm stays cool cyan; when heart rate rises cleanly with each inhale and softens on each exhale, the ribbon turns liquid gold and launches concentric resonance rings.',
        audioGuide:
          '136.1 Hz warm drone widens in stereo as phase lock climbs, while the soft ocean breath tide cues each inhale and exhale without needing to look at the screen.',
        practiceCue:
          'Tap the Breath Aperture (P) to set a 5.5 bpm tide, then let your exhale lengthen until the cyan ribbon warms to continuous gold.'
      },
      {
        index: 1,
        code: 'I-B',
        name: 'Orbital Phase-Sync Astrolabe',
        alienGlyphs: SEAL_H_B.glyphs,
        alienReading: SEAL_H_B.reading,
        transmission:
          'Two moons share one gravity: the lung turns the outer ring, the heart turns the inner jewel.',
        visualGuide:
          'Concentric orbital rings map a full 360-degree breath cycle. Your breathing phase bead orbits the sapphire rim while your heart-rate phase bead orbits within. When both beads travel in tandem lock, golden radial bridges ignite between the rings.',
        audioGuide:
          'Gentle harmonic fifth overtones shimmer brighter whenever the two orbital beads align, rewarding steady rhythmic coupling.',
        practiceCue:
          'Follow the sapphire bead smoothly around the circle; avoid holding rigidly at the top or bottom so the inner golden bead glides beside it.'
      },
      {
        index: 2,
        code: 'I-C',
        name: 'Resonant Spectral Harp',
        alienGlyphs: SEAL_H_C.glyphs,
        alienReading: SEAL_H_C.reading,
        transmission:
          'Every scattered thought plucks a different string. Gather your breath into one frequency and all twelve strings bow to a single golden pillar.',
        visualGuide:
          'Twelve suspended optical plasma filaments represent your live HRV frequency spectrum. Stress spreads energy thinly across noisy high and low strings; slow resonant breathing gathers the energy into one tall, incandescent golden filament near 0.10 Hz.',
        audioGuide:
          'The 136.1 Hz harmonic bed shifts from diffuse shimmer to a focused, resonant cathedral chord as spectral coherence concentrates into the central peak.',
        practiceCue:
          'Experiment with 5.0, 5.5, or 6.0 breaths/min via the Breath Aperture hover menu to discover which pace builds your tallest golden string.'
      },
      {
        index: 3,
        code: 'I-D',
        name: 'Tidal Wave-Canyon',
        alienGlyphs: SEAL_H_D.glyphs,
        alienReading: SEAL_H_D.reading,
        transmission:
          'Step inside the wave itself. Calmness is not standing still—it is gliding through infinite water without friction.',
        visualGuide:
          'A first-person optic-flow corridor of luminous horizon waves rolls calmly toward you. Your breath lifts and lowers the canyon tide, while rising vagal coherence smooths the wave geometry and bathes the distant horizon in warm liquid gold.',
        audioGuide:
          'Stereo ocean breath noise blends deeply with the 136.1 Hz temple pad, creating an immersive eyes-closed floating sensation.',
        practiceCue:
          'Soften your gaze toward the center vanishing point, or close your eyes and let the audio tide carry your breathing effortlessly.'
      },
      {
        index: 4,
        code: 'I-E',
        name: 'Harmonic Lissajous Knot',
        alienGlyphs: SEAL_H_E.glyphs,
        alienReading: SEAL_H_E.reading,
        transmission:
          'When breath and heart speak the same geometry, chaos folds itself into a single unbroken golden loop.',
        visualGuide:
          'Plots live breath phase on one axis against live heart-rate oscillation on the other. Disjointed breathing scribbles tangled cyan loops; true cardio-pulmonary lock sculpts a clean, glowing golden figure-eight or ellipse repeating smoothly over itself.',
        audioGuide:
          'Harmonic consonance swells as the Lissajous trace stabilizes, letting you hear when the knot closes into symmetry.',
        practiceCue:
          'Breathe evenly with soft, unforced turnarounds at peak inhale and empty exhale to open the knot into a wide, luminous loop.'
      }
    ]
  },

  cymatic: {
    id: 'cymatic',
    roman: 'II',
    name: 'The Cymatic Loom',
    goal: '1/f Pink Fractality',
    alienTitle: SEAL_C.glyphs,
    alienReading: SEAL_C.reading,
    chamberTransmission:
      'Life is neither frozen crystal nor shattered dust—it blooms at the razor-thin golden shore between order and wildness. Neither force your heart into a metronome nor surrender it to static; become a living fractal.',
    chamberAudioOverview:
      'Guided by the Soundwave Mixer in your chosen root key: Breath Sound paces your breathing, Coherence Bed rises with steadiness, and harmonic extensions unfold cleanly without jarring clashes inside healthy multi-scale 1/f rhythm.',
    looks: [
      {
        index: 0,
        code: 'II-A',
        name: 'Chladni Standing-Wave Plate',
        alienGlyphs: SEAL_C_A.glyphs,
        alienReading: SEAL_C_A.reading,
        transmission:
          'Sound carves sand into sacred architecture. Let your heart find the 1/f golden mean and watch the geometry awaken.',
        visualGuide:
          'A circular Chladni light table reads your real-time fractal scaling (DDFA alpha and distribution entropy). Too rigid freezes into a stark cold-blue ring; too erratic scatters into jagged violet sparks; true 1/f criticality crystallizes into nested golden-turquoise geometric petals rotating in phi symmetry.',
        audioGuide:
          '144 Hz crystalline shimmer morphs directly with the plate: thin when cold-blue, jagged when violet, and rich shimmering Just-Intonation chords when golden petals bloom.',
        practiceCue:
          'Release micro-control—breathe naturally and effortlessly rather than forcing stiff mechanical breaths so healthy multi-scale variability returns.'
      },
      {
        index: 1,
        code: 'II-B',
        name: 'Living 1/f Dendritic Tree',
        alienGlyphs: SEAL_C_B.glyphs,
        alienReading: SEAL_C_B.reading,
        transmission:
          'Rivers, lightning, lungs, and star-clusters share one secret law: the small branch mirrors the great trunk.',
        visualGuide:
          'A four-scale recursive light tree branches organically from your live fractal power. Rigid states stunt the canopy into sparse stiff lines; chaotic states twitch and fray; balanced 1/f fractality grows lush, self-similar golden-teal branches swaying gently with your breath.',
        audioGuide:
          'Delicate modal singing-bowl chimes sparkle softly in the reverb tail as deeper fractal branches unfurl.',
        practiceCue:
          'Cultivate relaxed alertness—neither sleepy rigidity nor anxious tension—to watch all four recursive tiers illuminate together.'
      },
      {
        index: 2,
        code: 'II-C',
        name: '3D Strange Attractor Loom',
        alienGlyphs: SEAL_C_C.glyphs,
        alienReading: SEAL_C_C.reading,
        transmission:
          'A healthy heart never repeats the exact same path twice, yet never loses its home. Behold the orbit of living freedom.',
        visualGuide:
          'Projects your beat-to-beat Lorenz and Poincare phase-space trajectory in luminous 3D ribbons, threaded with subtle recurrence chords. High stress collapses or scatters the wings; resilient 1/f dynamics weave wide, silky butterfly orbits glowing warm gold at the core.',
        audioGuide:
          'Polyphonic overtones glide smoothly as the attractor wings stay wide and unfragmented.',
        practiceCue:
          'Watch the wings open wider as your vagal tone deepens; gentle sighs or slow nasal exhales expand the attractor volume.'
      },
      {
        index: 3,
        code: 'II-D',
        name: 'Multiscale Entropy Iris',
        alienGlyphs: SEAL_C_D.glyphs,
        alienReading: SEAL_C_D.reading,
        transmission:
          'Time speaks in five concentric echoes—from a single heartbeat to the arc of many breaths.',
        visualGuide:
          'Five nested luminous rings encode complexity across five temporal scales (tau 1 through 5). When only one scale is active, outer rings dim; true 1/f pink fractality lights all five concentric iris rings in harmonious gold and aquamarine.',
        audioGuide:
          'Five stacked harmonic voices mirror the five rings, filling out a complete resonant spectrum when multi-scale complexity is high.',
        practiceCue:
          'Stay present across several minutes—multi-scale fractality deepens naturally after 2 to 3 minutes of unhurried breathing.'
      },
      {
        index: 4,
        code: 'II-E',
        name: 'Edge-of-Chaos Horizon',
        alienGlyphs: SEAL_C_E.glyphs,
        alienReading: SEAL_C_E.reading,
        transmission:
          'To the left lies frozen stone; to the right lies howling storm. Walk the luminous golden ridge between them.',
        visualGuide:
          'A spatial balance lens places cold rigidity on the left and scattered violet chaos on the right, with a golden 1/f criticality aperture at center. Your live complexity orb glides smoothly toward the center golden lens as your nervous system finds adaptive poise.',
        audioGuide:
          'Stereo balance and harmonic purity center cleanly in your head when you hold the golden middle corridor.',
        practiceCue:
          'Use this as a gentle compass: if the orb drifts left (too stiff), soften your shoulders; if right (too restless), lengthen your exhale.'
      }
    ]
  },

  vessel: {
    id: 'vessel',
    roman: 'III',
    name: 'The Living Vessel',
    goal: 'Somatic Stillness & Heart-Body Unity',
    alienTitle: SEAL_V.glyphs,
    alienReading: SEAL_V.reading,
    chamberTransmission:
      'Your heart is not a simple pump—it is a single continuous helical ribbon folded into a vortex of living torsion. Quiet the outer body until the smoked crystal turns mirror-still and every beat rings like a temple bell.',
    chamberAudioOverview:
      'Pair your chosen Breath Sound and Coherence Bed with the optional Heartbeat Pulse in the Soundwave Mixer to feel and hear systolic rhythm, calm respiratory sinus arrhythmia, and deep physical stillness.',
    looks: [
      {
        index: 0,
        code: 'III-A',
        name: 'Crystal Heart & Double-Torus',
        alienGlyphs: SEAL_V_A.glyphs,
        alienReading: SEAL_V_A.reading,
        transmission:
          'Around the twisting helix of flesh spins an invisible double-torus of light. Still the body, and turbulence becomes glass.',
        visualGuide:
          'Full 3D smoked obsidian-crystal Buckberg helical heart suspended inside a 3D aquamarine-and-gold double-torus plasma field and sapphire breath ring. Body tension ripples the torus; somatic stillness smooths the streamlines while the molten-gold double helix wrings and untwists with every real beat.',
        audioGuide:
          '108 Hz grounding pad + cardiac sub-pulse + 7.83 Hz binaural stillness bed that clears into velvet silence as your chest steadies.',
        practiceCue:
          'Drag to orbit 360 degrees (double-tap to reset). Tap Unfold Helix to watch Torrent-Guasp’s single continuous band unroll, or ±60° Fibers to inspect internal tracts.'
      },
      {
        index: 1,
        code: 'III-B',
        name: 'Mirror-Still Liquid Pool',
        alienGlyphs: SEAL_V_B.glyphs,
        alienReading: SEAL_V_B.reading,
        transmission:
          'Only when the pond forgets the wind can it reflect the stars—and the quiet 7 Hz hum of your resting heart.',
        visualGuide:
          'A dark obsidian water mirror responds to every heartbeat with 3D specular S1/S2 surface ripples while delicate 7 Hz aquamarine standing-wave cones hover and reflect in the glass surface as somatic stillness deepens.',
        audioGuide:
          'Soft sub-harmonic lub-dub resonance drops gently into the 4.2-second hall reverb, letting you listen for the quiet pause between beats.',
        practiceCue:
          'Rest your hands effortlessly and let your jaw and diaphragm soften until the hovering cyan reflections stand tall and steady.'
      },
      {
        index: 2,
        code: 'III-C',
        name: 'Four-Wave Cascade Totem',
        alienGlyphs: SEAL_V_C.glyphs,
        alienReading: SEAL_V_C.reading,
        transmission:
          'First comes the spark, then the twist, then the valve’s whisper, then the river’s tide—four octaves of one heartbeat.',
        visualGuide:
          'Four stacked translucent glass bands align along a vertical golden beam: top ECG spark, aquamarine HVMB twist ribbon, emerald valve acoustic ring, and coral vascular pulse wave, cascading downward in real electromechanical timing.',
        audioGuide:
          'Each beat triggers a warm grounded sub-pulse aligned with the vertical cascade while the 108 Hz drone anchors the body.',
        practiceCue:
          'Watch the golden alignment orbs flow smoothly from top to bottom—steady, unhurried heart rates keep the electromechanical delay crisp.'
      },
      {
        index: 3,
        code: 'III-D',
        name: 'Precision Somatic Gyroscope',
        alienGlyphs: SEAL_V_D.glyphs,
        alienReading: SEAL_V_D.reading,
        transmission:
          'Balance the three axes of the vessel and the horizon locks into zero-point grace.',
        visualGuide:
          'Calibrated champagne-gold gimbal rings track your posture stability and somatic micro-motion around a glowing central crystal heart, flanked by twin stereo columns of 7 Hz aquamarine standing waves.',
        audioGuide:
          'The 7.83 Hz binaural bed locks clearest when the inner gimbal hoops align smoothly with minimal wobble.',
        practiceCue:
          'Find an upright, effortless spine where your head floats lightly over your heart—notice the stereo standing waves brighten symmetrically.'
      },
      {
        index: 4,
        code: 'III-E',
        name: 'Glassmorphic Heart-Aorta',
        alienGlyphs: SEAL_V_E.glyphs,
        alienReading: SEAL_V_E.reading,
        transmission:
          'Inside dark smoked crystal coils liquid gold: the basal collar narrows, the apical vortex wrings, and sunlight ascends the arch.',
        visualGuide:
          'Hero full-3D blown smoked-crystal anatomical heart modeled on Buckberg (2002) JTCVS: seamless ventricles, atria, SVC, Pulmonary Trunk, and 3-branch Aortic Arch enclosing the glowing molten champagne-gold double helix, open apical vortex curl, golden aortic surge, and 24k epicardial coronary filigree.',
        audioGuide:
          'Deep 108 Hz somatic resonance + warm cardiac sub-pulse synced precisely to systolic wringing and diastolic recoil.',
        practiceCue:
          'Drag 360° or pinch-zoom to inspect the apical vortex from below and the 3 aortic trunks above. Use Unfold Helix and ±60° Fibers below the top-right bar.'
      }
    ]
  },

  mind: {
    id: 'mind',
    roman: 'IV',
    name: 'The Harmonic Mind Sphere',
    goal: 'Inner Sense & Acoustic Flow',
    alienTitle: SEAL_M.glyphs,
    alienReading: SEAL_M.reading,
    chamberTransmission:
      'Turn your gaze inward until you can hear the silent drum inside your own chest without looking. When inner perception, voice, and heartbeat tune to just ratios, time itself expands.',
    chamberAudioOverview:
      'Built for inward listening: Coherence Bed rewards steady lock, Sync Chime marks moments of resonance, and optional Heartbeat Pulse + interoceptive chimes respond directly to inner beat awareness and voice toning.',
    looks: [
      {
        index: 0,
        code: 'IV-A',
        name: 'Interoceptive Liquid Sphere',
        alienGlyphs: SEAL_M_A.glyphs,
        alienReading: SEAL_M_A.reading,
        transmission:
          'Close your eyes or dim the ripples, feel the quiet knock within your ribs, and strike a star into orbit.',
        visualGuide:
          'An iridescent liquid-glass sphere radiates acoustic ripples on every heartbeat. Tap Space (or tap the sphere) the instant you feel your own beat—accurate timing ignites orbiting golden star-nodes around the glass orb. Use the Blind-Feel eye button to hide visual ripples for pure inner sensing.',
        audioGuide:
          '162 Hz harmonic sphere hums softly; accurate felt-beat taps reward you with pure Just-Intonation singing-bowl chimes.',
        practiceCue:
          'Toggle the Blind-Feel eye icon, close your eyes, feel your pulse in your chest or fingertips, and tap Space to build a golden halo of stars.'
      },
      {
        index: 1,
        code: 'IV-B',
        name: 'Radial Just-Intonation Harp',
        alienGlyphs: SEAL_M_B.glyphs,
        alienReading: SEAL_M_B.reading,
        transmission:
          'Beat-to-beat intervals are secret music—small whole-number ratios weave geometric chords of laser light.',
        visualGuide:
          'Twelve harmonic ratio nodes encircle the sphere; each live heartbeat interval connects consonant ratios with luminous golden-cyan laser chords whose brightness tracks real-time harmonic consonance.',
        audioGuide:
          'Translates your live beat-to-beat ratios into evolving Just-Intonation harmonic intervals suspended in cathedral reverb.',
        practiceCue:
          'Listen with eyes closed as smooth, coherent heart rhythms naturally resolve into warmer, more consonant harmonic chords.'
      },
      {
        index: 2,
        code: 'IV-C',
        name: 'Time-Horizon Aperture',
        alienGlyphs: SEAL_M_C.glyphs,
        alienReading: SEAL_M_C.reading,
        transmission:
          'A hurried mind shrinks the second; a calm heart stretches a single breath into eternity.',
        visualGuide:
          'An atmospheric oracle mist pulses softly with your predicted next-beat window. Press and hold the sphere for what feels like a calm interval, then release to see your felt-time expansion ripple outward.',
        audioGuide:
          'Spacious 162 Hz pad slows subjective tempo, inviting deep present-moment stillness.',
        practiceCue:
          'Press and hold the center orb while exhaling slowly; notice how felt duration expands as your heart rate settles.'
      },
      {
        index: 3,
        code: 'IV-D',
        name: 'Dual-Halo Voice Interferometer',
        alienGlyphs: SEAL_M_D.glyphs,
        alienReading: SEAL_M_D.reading,
        transmission:
          'Humming awakens the vagus nerve from within. Weave the ring of your voice into the ring of your heart.',
        visualGuide:
          'Two concentric luminous halos—your heartbeat harmonic ring and your live microphone vocal resonance ring—interlace into glowing interference petals when you hum or tone steadily.',
        audioGuide:
          'Provides a steady 162 Hz reference drone you can comfortably hum with (or harmonize a fifth/octave above) during long exhales.',
        practiceCue:
          'Take a slow breath and hum gently on the exhale (like a soft bee hum); watch the vocal halo fuse seamlessly with your heart ring.'
      },
      {
        index: 4,
        code: 'IV-E',
        name: 'Photonic Reserve Core',
        alienGlyphs: SEAL_M_E.glyphs,
        alienReading: SEAL_M_E.reading,
        transmission:
          'Calm is not emptiness—it is stored radiance, five nested shells of nervous-system reserve.',
        visualGuide:
          'Five concentric translucent photonic shells expand and brighten with your live neuro-capacitance and autonomic reserve, glowing warmest pearl-gold when both vagal tone and stability are high.',
        audioGuide:
          'Warm layered overtones thicken smoothly as inner reserve shells illuminate.',
        practiceCue:
          'Rest quietly and observe how sustained 5-minute coherence sessions gradually inflate all five light shells.'
      }
    ]
  },

  peace: {
    id: 'peace',
    roman: 'V',
    name: 'The Planetary Peace Loom',
    goal: 'Shared Sync & World Peace',
    alienTitle: SEAL_P.glyphs,
    alienReading: SEAL_P.reading,
    chamberTransmission:
      'No heart beats alone. Every moment of quiet coherence you anchor writes a permanent star into the sky and ripples gently across the living magnetic field of Earth.',
    chamberAudioOverview:
      'Open the Soundwave Mixer to pair Breath Sound, Coherence Bed, Sync Chime, and Breath Turnarounds across musical tones or natural ocean, rain, birdsong, and whale recordings while saving sessions to your sky map.',
    looks: [
      {
        index: 0,
        code: 'V-A',
        name: 'Twin-Torus & Peace Constellation',
        alienGlyphs: SEAL_P_A.glyphs,
        alienReading: SEAL_P_A.reading,
        transmission:
          'Two interlocking tori weave around the blue-gold planet, surrounded by every moment of peace you have ever kept.',
        visualGuide:
          'Twin luminous toroidal rings orbit a planetary magnetosphere core framed by your persistent Peace Constellation—every saved coherent session glows as a star positioned by its 24-hour circadian angle (hardware-verified sessions gleam brightest gold).',
        audioGuide:
          '128 Hz deep planetary chorus blooms warmer as coherence and shared phase-locking climb.',
        practiceCue:
          'Once you settle into high coherence, tap the Star button below the top-right bar to anchor your current calm state permanently into the sky map.'
      },
      {
        index: 1,
        code: 'V-B',
        name: 'Circadian Peace Galaxy',
        alienGlyphs: SEAL_P_B.glyphs,
        alienReading: SEAL_P_B.reading,
        transmission:
          'Across the 24-hour wheel of day and night, your calmest hours gather into a spiral galaxy of memory.',
        visualGuide:
          'Maps your entire local Coherence Memory archive onto a 360-degree 24-hour cosmic clock, letting you see at a glance which hours of the day your heart naturally enters its deepest coherence.',
        audioGuide:
          'Serene 128 Hz cosmic bed with soft harmonic shimmer reflecting your live coherence against your personal archive.',
        practiceCue:
          'Anchor sessions across morning, afternoon, and night to watch your personal circadian galaxy fill in.'
      },
      {
        index: 2,
        code: 'V-C',
        name: 'Two-Heart Interference Bridge',
        alienGlyphs: SEAL_P_C.glyphs,
        alienReading: SEAL_P_C.reading,
        transmission:
          'When two hearts share one calm rhythm, the space between them stops dividing and begins to sing.',
        visualGuide:
          'Two opposing luminous heart spheres radiate concentric waves toward one another; as phase-locking rises, a shimmering golden interference bridge weaves directly between the two spheres.',
        audioGuide:
          'Twin harmonic voices converge toward pure unison as dyadic phase-locking strengthens.',
        practiceCue:
          'Breathe alongside a partner—or align solo with the guided Breath Horizon—and watch the golden bridge solidify between both orbs.'
      },
      {
        index: 3,
        code: 'V-D',
        name: 'Planetary Schumann Horizon',
        alienGlyphs: SEAL_P_D.glyphs,
        alienReading: SEAL_P_D.reading,
        transmission:
          'Above the dark limb of Earth, solar wind paints the polar aurora while the ionosphere hums in silent resonance.',
        visualGuide:
          'Renders the curved dark-side Earth horizon bathed in live NOAA geomagnetic Kp index and solar-wind aurora ribbons, weaving your live heart coherence wave along the planetary atmosphere.',
        audioGuide:
          'Deep 128 Hz Earth-octave harmonic chorus tuned for expansive, eyes-closed planetary meditation.',
        practiceCue:
          'Breathe slowly with the aurora horizon—let your exhale feel as wide as the curved rim of the planet.'
      },
      {
        index: 4,
        code: 'V-E',
        name: 'Global Peace Ripple Dome',
        alienGlyphs: SEAL_P_E.glyphs,
        alienReading: SEAL_P_E.reading,
        transmission:
          'One steady exhale is a stone dropped into the planetary sea; its golden rings travel farther than sight.',
        visualGuide:
          'A luminous Earth dome radiates expanding golden-aquamarine peace waves across the globe with every calm breath and every gentle tap on the canvas.',
        audioGuide:
          'Warm 128 Hz harmonic choir with subtle singing-bowl overtones accompanying each outward peace ripple.',
        practiceCue:
          'Tap the canvas on the peak of a calm exhale—or simply breathe steadily—to send concentric waves of stillness across the planet.'
      }
    ]
  }
};
