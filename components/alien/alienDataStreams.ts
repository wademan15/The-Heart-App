/**
 * Complete 44-Module Live Data-Stream Registry for The Alien Temple (5 Chambers x 5 Looks).
 * Maps every look's exact visual and eyes-closed audio biofeedback bindings to the
 * 44 instruments in MODULE_CATALOG so users can inspect active data streams and
 * jump straight into any underlying lab from the Info (Codex) overlay.
 */

import {
  ALIEN_CHAMBERS,
  type AlienChamberId,
  type AlienLookIndex
} from './alienTypes.ts';
import {
  MODULE_CATALOG,
  type ModuleMeta
} from '../../config/moduleCatalog.ts';

export type DataStreamRole = 'visual' | 'audio' | 'both';

export interface LookDataStreamBinding {
  moduleId: string;
  signal: string;
  role: DataStreamRole;
}

export type ModuleStreamStatus = 'active_look' | 'chamber_family' | 'other_chamber';

export interface ModuleDataStreamEntry {
  module: ModuleMeta;
  status: ModuleStreamStatus;
  binding?: LookDataStreamBinding;
  homeChamber: {
    id: AlienChamberId;
    roman: string;
    name: string;
  };
}

export interface LookDataStreamReport {
  chamber: AlienChamberId;
  look: AlienLookIndex;
  totalModules: number;
  activeInLookCount: number;
  activeInChamberCount: number;
  entries: ModuleDataStreamEntry[];
}

/**
 * Exact code-grounded live data streams consumed by each of the 25 Alien Temple visualizers
 * and their paired eyes-closed meditative audio synthesis channels.
 */
export const LOOK_DATA_STREAMS: Record<
  AlienChamberId,
  [
    LookDataStreamBinding[],
    LookDataStreamBinding[],
    LookDataStreamBinding[],
    LookDataStreamBinding[],
    LookDataStreamBinding[]
  ]
> = {
  horizon: [
    // I-A: Phase-Lock Ribbon Surfer
    [
      {
        moduleId: 'pacer',
        signal: 'Breath phase angle (breathPhaseRad), breath volume tide & target cadence (bpm)',
        role: 'both'
      },
      {
        moduleId: 'pulse',
        signal: 'Live smoothed HR tachogram ribbon (waveformSmooth), beat pulse & BPM numeral',
        role: 'both'
      },
      {
        moduleId: 'mayer',
        signal: '0.1 Hz Mayer baroreflex phase lock driving cyan-to-gold morph & launched resonance rings',
        role: 'both'
      },
      {
        moduleId: 'spectral',
        signal: 'HRV coherence score blending HR ribbon convergence and stereo harmonic overtone bloom',
        role: 'both'
      },
      {
        moduleId: 'vagal_dynamics',
        signal: 'RMSSD vagal amplitude scaling the vertical swell of the blown-glass horizon wave',
        role: 'visual'
      },
      {
        moduleId: 'cardiopulmonary',
        signal: 'Cardiopulmonary RSA coupling aligning HR crest rise on inhale & softening on exhale',
        role: 'both'
      },
      {
        moduleId: 'tuner',
        signal: '136.1 Hz Earth-year fundamental drone & stereo ocean breath tide synthesizer',
        role: 'audio'
      }
    ],
    // I-B: Orbital Phase-Sync Astrolabe
    [
      {
        moduleId: 'pacer',
        signal: 'Full 360-degree breath cycle phase driving the outer sapphire pearl & comet wake',
        role: 'both'
      },
      {
        moduleId: 'pulse',
        signal: 'Instantaneous HR cycle position & slope driving the inner golden pearl orbit & pulse',
        role: 'both'
      },
      {
        moduleId: 'mayer',
        signal: '0.1 Hz Mayer phase-lock gating the radial plasma bridge & flanking lock bridges',
        role: 'both'
      },
      {
        moduleId: 'cardiopulmonary',
        signal: 'Heart-breath phase discrepancy measuring tandem orbital alignment between the two rings',
        role: 'visual'
      },
      {
        moduleId: 'spectral',
        signal: 'Coherence score warming the inner smoked-glass torus & fifth-interval shimmer',
        role: 'both'
      },
      {
        moduleId: 'tuner',
        signal: '136.1 Hz temple pad & fifth-overtone chorus shimmering on radial tandem alignment',
        role: 'audio'
      }
    ],
    // I-C: Resonant Spectral Harp
    [
      {
        moduleId: 'spectral',
        signal: 'Live 12-band HRV power spectrum (0.04–0.36 Hz) exciting all 12 optical harp filaments',
        role: 'both'
      },
      {
        moduleId: 'mayer',
        signal: '0.10 Hz Mayer resonance concentration sculpting the twin molten-gold & sapphire ribbons',
        role: 'both'
      },
      {
        moduleId: 'resonance',
        signal: 'Target breath cadence (4.5–6.5 bpm) biasing dominant power across the 0.10 Hz center pair',
        role: 'visual'
      },
      {
        moduleId: 'pacer',
        signal: 'Breath tide modulating the 15 concentric brushed-gold acoustic ripple rings & ocean audio',
        role: 'both'
      },
      {
        moduleId: 'pulse',
        signal: 'Live heartbeat impulse pulsing the vertical white-gold harmonic kiss blade',
        role: 'both'
      },
      {
        moduleId: 'tuner',
        signal: '136.1 Hz harmonic bed focusing from diffuse shimmer into a resonant cathedral chord',
        role: 'audio'
      }
    ],
    // I-D: Tidal Wave-Canyon
    [
      {
        moduleId: 'pacer',
        signal: 'Live breath volume lifting/lowering the 28 blown-glass wave strata & camera glide height',
        role: 'both'
      },
      {
        moduleId: 'vagal_dynamics',
        signal: 'Vagal coherence smoothing choppy stress strata turbulence into glassy horizon swells',
        role: 'visual'
      },
      {
        moduleId: 'mayer',
        signal: 'Mayer lock warming the solar eclipse ring, mirror floor & 6-strand river to liquid gold',
        role: 'both'
      },
      {
        moduleId: 'polyvagal',
        signal: 'Autonomic calm vs stress balance governing canyon wave chop & corridor openness',
        role: 'visual'
      },
      {
        moduleId: 'pulse',
        signal: 'Heartbeat pulse shimmering across the eclipse corona and inner golden glass ribs',
        role: 'both'
      },
      {
        moduleId: 'tuner',
        signal: 'Deep stereo pink-noise ocean breath tide blended with 136.1 Hz harmonic drone',
        role: 'audio'
      }
    ],
    // I-E: Harmonic Lissajous Knot
    [
      {
        moduleId: 'cardiopulmonary',
        signal: 'Breath-vs-heart phase coupling untangling scribbled cyan loops into a symmetric figure-8',
        role: 'both'
      },
      {
        moduleId: 'pacer',
        signal: 'Breath phase driving the incandescent phase pearl & dual comet wakes along the glass knot',
        role: 'both'
      },
      {
        moduleId: 'mayer',
        signal: '0.1 Hz phase lock collapsing multi-harmonic chaos & warming core veins from cyan to gold',
        role: 'both'
      },
      {
        moduleId: 'spectral',
        signal: 'Coherence score stabilizing concentric ghost harmonic hairlines & audio consonance',
        role: 'both'
      },
      {
        moduleId: 'pulse',
        signal: 'Cardiac beat pulse illuminating the incandescent pearl halo & glass specular shimmer',
        role: 'both'
      },
      {
        moduleId: 'tuner',
        signal: '136.1 Hz consonant overtone swell confirming symmetry closure eyes-closed',
        role: 'audio'
      }
    ]
  ],

  cymatic: [
    // II-A: Chladni Standing-Wave Plate
    [
      { moduleId: 'syntropy_wave', signal: 'DDFA alpha scaling & 1/f pink fractality score driving Chladni modal geometry', role: 'both' },
      { moduleId: 'distribution', signal: 'Distribution entropy (DistEn) governing petal richness vs stark rigidity', role: 'both' },
      { moduleId: 'lens', signal: 'Heart-rate fragmentation (PIP) triggering scattered violet spark bursts', role: 'both' },
      { moduleId: 'pacer', signal: 'Breath tide modulating gentle golden-petal rotation & breath-filtered shimmer', role: 'both' },
      { moduleId: 'pulse', signal: 'Heartbeat pulse rippling across standing-wave nodal lines', role: 'visual' },
      { moduleId: 'tuner', signal: '144 Hz Just-Intonation polyphonic shimmer synth', role: 'audio' }
    ],
    // II-B: Living 1/f Dendritic Tree
    [
      { moduleId: 'syntropy_wave', signal: 'Fractal criticality (alphaT & spectral beta) growing 4 recursive canopy tiers', role: 'both' },
      { moduleId: 'resilience', signal: 'Multiscale complexity sustaining balanced self-similar branching depth', role: 'visual' },
      { moduleId: 'lens', signal: 'Fragmentation (PIP) introducing jitter/fray on high-stress twigs', role: 'visual' },
      { moduleId: 'pacer', signal: 'Breath volume swaying the luminous dendritic canopy gently', role: 'both' },
      { moduleId: 'tuner', signal: '144 Hz singing-bowl modal chimes sparkling in the hall reverb tail', role: 'audio' }
    ],
    // II-C: 3D Strange Attractor Loom
    [
      { moduleId: 'lorenz', signal: '3D Takens / Lorenz phase-space trajectory coordinates (lorenzPoints)', role: 'visual' },
      { moduleId: 'poincare', signal: 'Beat-to-beat return dispersion expanding the silky attractor wings', role: 'visual' },
      { moduleId: 'recurrence', signal: 'RQA determinism (rqaDet) weaving glowing recurrence chord filaments', role: 'visual' },
      { moduleId: 'hysteresis', signal: 'Autonomic elasticity sustaining wide unfragmented phase orbits', role: 'visual' },
      { moduleId: 'syntropy_wave', signal: '1/f fractal stability warming the attractor core & polyphonic glide', role: 'both' },
      { moduleId: 'tuner', signal: '144 Hz polyphonic overtone glide', role: 'audio' }
    ],
    // II-D: Multiscale Entropy Iris
    [
      { moduleId: 'resilience', signal: '5-scale Multiscale Entropy vector (mdeScales tau 1..5) illuminating 5 nested rings', role: 'visual' },
      { moduleId: 'distribution', signal: 'Distribution entropy weighting multi-scale complexity glow', role: 'both' },
      { moduleId: 'syntropy_wave', signal: '1/f pink balance tuning ring harmony from cold blue to golden aquamarine', role: 'both' },
      { moduleId: 'pacer', signal: 'Breath cycle expanding and contracting the five iris rings', role: 'both' },
      { moduleId: 'tuner', signal: '5-voice stacked 144 Hz harmonic choir mirroring the five temporal rings', role: 'audio' }
    ],
    // II-E: Edge-of-Chaos Horizon
    [
      { moduleId: 'syntropy_wave', signal: 'Live DDFA alpha position along the Rigid (1.5) <-> 1/f Golden (1.0) <-> Chaotic (0.5) axis', role: 'both' },
      { moduleId: 'lens', signal: 'Fragmentation index (PIP) pulling marker right into chaotic sparks', role: 'both' },
      { moduleId: 'distribution', signal: 'Distribution entropy focusing the central golden criticality lens', role: 'both' },
      { moduleId: 'poincare', signal: 'Short- vs long-term HRV spread modulating horizon balance', role: 'visual' },
      { moduleId: 'tuner', signal: '144 Hz balance bed shifting between stark tone, dissonance, and warm choir', role: 'audio' }
    ]
  ],

  vessel: [
    // III-A: Crystal Heart & Double-Torus
    [
      { moduleId: 'hvmb_heart', signal: 'Live helical ventricular myocardial twist angle (hvmbTwistDeg) & contraction phase', role: 'visual' },
      { moduleId: 'mcg_dipole', signal: 'Toroidal magnetocardiographic dipole field lines surrounding the crystal heart', role: 'visual' },
      { moduleId: 'pulse', signal: 'Cardiac cycle phase (beatPhase) & beat pulse synchronizing systolic wring', role: 'both' },
      { moduleId: 'biomechanical', signal: 'Somatic stillness index calming the surrounding double-torus aura', role: 'both' },
      { moduleId: 'tuner', signal: '108 Hz grounding somatic drone & low-passed cardiac sub-pulse', role: 'audio' }
    ],
    // III-B: Mirror-Still Liquid Pool
    [
      { moduleId: 'zeropoint', signal: 'Diastolic stillness & resting smoothness turning the obsidian pool mirror-calm', role: 'both' },
      { moduleId: 'bentov_wave', signal: '7 Hz aortic standing-wave harmonic reflections rippling across the water mirror', role: 'both' },
      { moduleId: 'biomechanical', signal: 'Postural sway & stillness score governing surface ripple agitation', role: 'both' },
      { moduleId: 'pulse', signal: 'Each heartbeat launching soft circular surface waves across the pool', role: 'both' },
      { moduleId: 'tuner', signal: '108 Hz deep somatic resonance with gentle 7 Hz binaural stillness bed', role: 'audio' }
    ],
    // III-C: Four-Wave Cascade Totem
    [
      { moduleId: 'ecg', signal: 'Raw 130 Hz ECG tail driving the top electrical spark wave', role: 'visual' },
      { moduleId: 'hvmb_heart', signal: 'Myocardial helical torsion driving the second mechanical twist wave', role: 'visual' },
      { moduleId: 'seismic', signal: 'Seismocardiogram valve crispness driving the third acoustic valve pulse', role: 'visual' },
      { moduleId: 'vascular', signal: 'Pulse Transit Time (pttMs) driving the bottom vascular pressure wave', role: 'visual' },
      { moduleId: 'bioinfo_carrier', signal: '4-channel electromechanical cascade timing alignment across all four layers', role: 'visual' },
      { moduleId: 'spark', signal: 'Pre-ejection electromechanical latency coupling ECG to valve closure', role: 'visual' },
      { moduleId: 'tuner', signal: '108 Hz somatic pulse synchronization bed', role: 'audio' }
    ],
    // III-D: Precision Somatic Gyroscope
    [
      { moduleId: 'biomechanical', signal: '3-axis thoracic posture angle (postureAngleDeg) & somatic stillness index', role: 'both' },
      { moduleId: 'bentov_wave', signal: '7 Hz cranial-aortic standing-wave halo lighting when gimbal aligns upright', role: 'visual' },
      { moduleId: 'zeropoint', signal: 'Mechanical stillness stability quieting inner gyroscope rings', role: 'both' },
      { moduleId: 'pulse', signal: 'Live cardiac pulse breathing through the central somatic plumb line', role: 'both' },
      { moduleId: 'tuner', signal: '108 Hz grounding drone widening when posture holds effortless center', role: 'audio' }
    ],
    // III-E: Glassmorphic Heart-Aorta
    [
      { moduleId: 'hvmb_heart', signal: 'Helical ventricular contraction wringing the glassmorphic myocardial bands', role: 'visual' },
      { moduleId: 'ecg', signal: 'Septal depolarization spark & 130 Hz electrical waveform trace', role: 'visual' },
      { moduleId: 'bentov_wave', signal: 'Golden aortic standing-wave pulse surging up the ascending arch', role: 'visual' },
      { moduleId: 'alternans', signal: 'Repolarization stability shaping clean diastolic recovery glow', role: 'visual' },
      { moduleId: 'loop', signal: 'Vectorcardiogram phase loop geometry inside the cardiac core', role: 'visual' },
      { moduleId: 'carrier', signal: 'ECG amplitude envelope modulating the luminous aortic shimmer', role: 'visual' },
      { moduleId: 'tuner', signal: '108 Hz intimate cardiac sub-pulse & warm hall resonance', role: 'audio' }
    ]
  ],

  mind: [
    // IV-A: Interoceptive Liquid Sphere
    [
      { moduleId: 'interoception_lab', signal: 'Tap-to-heartbeat accuracy arcs (interoStars, interoArcFlash) & blind-feel calibration', role: 'visual' },
      { moduleId: 'pulse', signal: 'Live heartbeat timing reference & liquid-sphere pulse', role: 'both' },
      { moduleId: 'vagal_age', signal: 'Vagal tone vitality warming the inner starlight brilliance', role: 'visual' },
      { moduleId: 'tuner', signal: '162 Hz crystalline listening drone with chime confirmation on accurate felt beats', role: 'audio' }
    ],
    // IV-B: Radial Just-Intonation Harp
    [
      { moduleId: 'harmonics', signal: 'Beat-to-beat cardiac harmonic ratio (harmonicRatio) & Just-Intonation consonance', role: 'both' },
      { moduleId: 'heart_dna', signal: 'Phi-harmonic braid resonance lighting laser chords across the 12 radial ratio nodes', role: 'visual' },
      { moduleId: 'strata', signal: 'Wavelet rhythm bands energizing radial harmonic nodes', role: 'visual' },
      { moduleId: 'pulse', signal: 'Beat impulse plucking each active ratio chord', role: 'both' },
      { moduleId: 'tuner', signal: '162 Hz Just-Intonation chord synthesizer tracking live cardiac intervals', role: 'audio' }
    ],
    // IV-C: Time-Horizon Aperture
    [
      { moduleId: 'time_dilation', signal: 'Hold-sphere duration & felt-vs-clock ratio (holdDurationSec, lastHoldRatio)', role: 'visual' },
      { moduleId: 'prestimulus_lab', signal: 'Anticipatory beat hazard / oracle phase mist (oraclePhase)', role: 'visual' },
      { moduleId: 'pulse', signal: 'Cardiac interval rhythm pacing the luminous aperture horizon', role: 'both' },
      { moduleId: 'tuner', signal: '162 Hz timeless contemplative drone & resonant mist chime', role: 'audio' }
    ],
    // IV-D: Dual-Halo Voice Interferometer
    [
      { moduleId: 'sonic', signal: 'Live microphone voice amplitude (voiceLevel) & formant tuning (voiceFormant)', role: 'visual' },
      { moduleId: 'harmonics', signal: 'Voice-to-heart consonance fusing the two luminous interference halos', role: 'both' },
      { moduleId: 'pulse', signal: 'Cardiac pulse halo interlocking with your vocal overtone halo', role: 'both' },
      { moduleId: 'tuner', signal: '162 Hz reference hum tone for effortless vocal entrainment', role: 'audio' }
    ],
    // IV-E: Photonic Reserve Core
    [
      { moduleId: 'neuro', signal: 'Neuro-cardiac capacitance reserve (neuroCap) lighting 5 concentric photonic shells', role: 'both' },
      { moduleId: 'vagal_age', signal: 'Autonomic reserve depth sustaining luminous outer capacitance rings', role: 'visual' },
      { moduleId: 'pacer', signal: 'Breath tide gently inflating the 5 photonic reserve layers', role: 'both' },
      { moduleId: 'tuner', signal: '162 Hz crystalline choir expanding as neuro-cardiac capacitance fills', role: 'audio' }
    ]
  ],

  peace: [
    // V-A: Twin-Torus & Peace Constellation
    [
      { moduleId: 'dyadic_sync', signal: 'Measured two-heart phase lock (dyadicPlv) turning the twin tori gold where they cross; each keeps its own color while you are alone', role: 'both' },
      { moduleId: 'coherence_memory', signal: 'Saved persistent calm-session stars (peaceStars) orbiting the sanctuary constellation', role: 'visual' },
      { moduleId: 'spectral', signal: 'Live coherence brightening the constellation web', role: 'both' },
      { moduleId: 'telemetry', signal: 'Hardware sensor status distinguishing verified H10 stars from simulated stars', role: 'visual' },
      { moduleId: 'tuner', signal: '128 Hz planetary octave pad & 7.83 Hz Schumann binaural carrier', role: 'audio' }
    ],
    // V-B: Circadian Peace Galaxy
    [
      { moduleId: 'coherence_memory', signal: 'Full 24-hour circadian archive of saved sessions plotted by time-of-day & coherence', role: 'visual' },
      { moduleId: 'telemetry', signal: 'Live signal quality & hardware provenance tagging each archived star', role: 'visual' },
      { moduleId: 'diagnostics', signal: 'Aggregated session coherence & DSP quality verification', role: 'visual' },
      { moduleId: 'pacer', signal: 'Breath tide pulsing the golden galactic core', role: 'both' },
      { moduleId: 'tuner', signal: '128 Hz calm sanctuary shimmer', role: 'audio' }
    ],
    // V-C: Two-Heart Interference Bridge
    [
      { moduleId: 'dyadic_sync', signal: 'Measured two-heart phase lock (dyadicPlv) building the golden bridge once a second heart joins your circle', role: 'both' },
      { moduleId: 'pulse', signal: 'Your beat pulsing through your own heart sphere', role: 'both' },
      { moduleId: 'spectral', signal: 'Your coherence brightening the waves your heart sends out & the harmonic chorus', role: 'both' },
      { moduleId: 'tuner', signal: '128 Hz dual-sphere stereo harmonic chorus', role: 'audio' }
    ],
    // V-D: Planetary Schumann Horizon
    [
      { moduleId: 'space_weather', signal: 'Live NOAA geomagnetic Kp index & solar wind speed (km/s) driving polar aurora waves', role: 'visual' },
      { moduleId: 'coherence_memory', signal: 'Personal coherence baseline coupling your rhythm to the planetary horizon', role: 'visual' },
      { moduleId: 'pacer', signal: 'Breath tide gently undulating the dark-side Earth limb atmosphere', role: 'both' },
      { moduleId: 'tuner', signal: '128 Hz planetary pad modulated by 7.83 Hz Schumann resonance', role: 'audio' }
    ],
    // V-E: Global Peace Ripple Dome
    [
      { moduleId: 'coherence_memory', signal: 'Coherent breath milestones launching persistent global peace ripples across Earth', role: 'visual' },
      { moduleId: 'space_weather', signal: 'Geomagnetic Kp backdrop tinting the upper planetary magnetosphere', role: 'visual' },
      { moduleId: 'dyadic_sync', signal: 'Collective synchronization resonance amplifying ripple reach', role: 'both' },
      { moduleId: 'pacer', signal: 'Every coherent exhale launching a luminous meridian ring across the globe', role: 'both' },
      { moduleId: 'tuner', signal: '128 Hz planetary peace choir & soft chime on every launched ripple', role: 'audio' }
    ]
  ]
};

const HOME_CHAMBER_BY_MODULE: Record<string, { id: AlienChamberId; roman: string; name: string }> = {};
for (const ch of ALIEN_CHAMBERS) {
  for (const modId of ch.underlyingModules) {
    HOME_CHAMBER_BY_MODULE[modId] = { id: ch.id, roman: ch.roman, name: ch.name };
  }
}

/**
 * Produces a complete, exact 44-module audit for the inspected Chamber + Look,
 * showing every module actively feeding live visual/audio streams, every chamber-family
 * instrument, and where the remaining instruments live across the 5 Chambers.
 */
export function getLookDataStreamReport(
  chamber: AlienChamberId,
  look: AlienLookIndex
): LookDataStreamReport {
  const bindings = LOOK_DATA_STREAMS[chamber][look];
  const bindingMap = new Map<string, LookDataStreamBinding>();
  for (const b of bindings) {
    bindingMap.set(b.moduleId, b);
  }

  const chamberSpec = ALIEN_CHAMBERS.find((c) => c.id === chamber) ?? ALIEN_CHAMBERS[0];
  const chamberModuleSet = new Set(chamberSpec.underlyingModules);
  // Also include every module used by ANY look in this chamber as active in this chamber
  const chamberActiveSet = new Set<string>(chamberSpec.underlyingModules);
  for (const lkBindings of LOOK_DATA_STREAMS[chamber]) {
    for (const b of lkBindings) chamberActiveSet.add(b.moduleId);
  }

  let activeInLookCount = 0;
  let activeInChamberCount = 0;

  const entries: ModuleDataStreamEntry[] = MODULE_CATALOG.map((mod) => {
    const binding = bindingMap.get(mod.id);
    const homeChamber = HOME_CHAMBER_BY_MODULE[mod.id] ?? {
      id: 'peace',
      roman: 'V',
      name: 'The Planetary Peace Loom'
    };

    let status: ModuleStreamStatus = 'other_chamber';
    if (binding) {
      status = 'active_look';
      activeInLookCount++;
      activeInChamberCount++;
    } else if (chamberModuleSet.has(mod.id) || chamberActiveSet.has(mod.id)) {
      status = 'chamber_family';
      activeInChamberCount++;
    }

    return {
      module: mod,
      status,
      binding,
      homeChamber
    };
  });

  // Sort deterministically: active_look first, then chamber_family, then other_chamber
  const orderRank: Record<ModuleStreamStatus, number> = {
    active_look: 0,
    chamber_family: 1,
    other_chamber: 2
  };
  entries.sort((a, b) => orderRank[a.status] - orderRank[b.status]);

  return {
    chamber,
    look,
    totalModules: MODULE_CATALOG.length,
    activeInLookCount,
    activeInChamberCount,
    entries
  };
}
