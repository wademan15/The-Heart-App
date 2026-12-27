import type { ModuleHowToGuide } from './moduleHowToGuides';

/**
 * Plain everyday-language copy for the module frame (title, rail name and
 * How-to guide) shown when the global lens is Intuitive.
 *
 * Modules still own the text inside their body; this file covers the shared
 * frame so every module reads in plain words without per-module wiring.
 * Rule of thumb: no acronyms, no units a non-scientist would not use, no
 * author names. Say what the person sees and what to do.
 */
export interface ModuleIntuitiveCopy {
  /** Card header title in Intuitive. */
  title: string;
  /** Short name used in the instrument rail and command palette. */
  shortTitle: string;
  /** Plain How-to guide. Replaces the technical guide in Intuitive. */
  howTo: Pick<ModuleHowToGuide, 'summary' | 'target' | 'steps'> & { tips?: string[]; sensorNote?: string };
}

export const MODULE_INTUITIVE_COPY: Record<string, ModuleIntuitiveCopy> = {
  // ── 01. EYES-CLOSED SANCTUARY ─────────────────────────────────────────────
  bentov_wave: {
    title: 'Chest Pulse Echo',
    shortTitle: 'Chest Pulse Echo',
    howTo: {
      summary: 'Pairs an Echo Clarity dial with a locked 4-cycle chest wave, spectrum mountain, and 3D heart view to guide soft out-breath pauses.',
      target: 'A clear, steady pulse echo inside the 6.8 to 7.5 Hz sweet spot',
      sensorNote: 'Chest strap or demo mode',
      steps: [
        'Sit upright and still, pick a comfortable 10s, 15s, or 20s pause cap in the top bar, and press Start Guided Practice.',
        'Switch between Echo Wave, Spectrum Mountain, and 3D Heart & Artery right from the top bar.',
        'Press Spacebar or Breathe Now the moment you want air, then save settled rounds to your Calm Journal.'
      ],
      tips: ['Keep every out-breath pause soft and effortless. Turn on Echo Tone or Voice & Chimes for eyes-closed practice.']
    }
  },
  time_dilation: {
    title: 'Time Perception',
    shortTitle: 'Time Perception',
    howTo: {
      summary: 'Pairs an Inner Clock Pace dial with a visual time-feel horizon to check whether calm breathing makes time feel wider or faster.',
      target: 'Compare normal baseline checks with calm 1-minute breathing prep runs',
      steps: [
        'Choose Stillness Timer (15s, 30s, or 60s) or 10s Watch Drill in the top bar and press Start Time Check.',
        'Close your eyes without counting and press Spacebar when the goal feels complete.',
        'Compare your calm checks against everyday baseline checks in the horizon fan and trend curve.'
      ],
      tips: ['Pause the breathing guide before starting a blind check so steady pacing does not act like a clock.']
    }
  },
  interoception_lab: {
    title: 'Heartbeat Sense',
    shortTitle: 'Heartbeat Sense',
    howTo: {
      summary: 'Pairs an Inner Pulse Sense dial with a blind-safe heartbeat ring to train how clearly you feel your own pulse from the inside.',
      target: 'Closer beat counts and sharper sync detection with practice',
      steps: [
        'Pick Silent Count (25s, 35s, or 45s) or Sync or Delayed in the top bar and press Start right above the ring.',
        'Keep your hands away from your wrist and neck while heart rate stays automatically hidden during blind rounds.',
        'Try Out-Breath Focus with the 6/min Breath guide to compare clarity on out-breaths versus in-breaths.'
      ],
      tips: ['Use wired headphones or built-in speakers for the 8-beep Sync or Delayed test so sound timing stays crisp.']
    }
  },
  zeropoint: {
    title: 'Rest Stillness',
    shortTitle: 'Rest Stillness',
    howTo: {
      summary: 'Pairs a live Rest Stillness Score dial with your Stillness Pond and 90-second calm curve to track the quiet pause between beats.',
      target: 'Deep Stillness (82% or higher) with a wide, calm pause between heartbeats',
      steps: [
        'Start the 5.5/m Slow Breath guide in the top bar to gently widen each resting pause.',
        'Watch the Stillness Pond ripples flatten into calm concentric circles as your chest settles.',
        'Open Sounds in the top bar anytime for optional Stillness Hum, Lock Shimmer, or spoken milestones.'
      ],
      tips: ['Long, unhurried out-breaths naturally widen the quiet pause between beats.']
    }
  },
  pacer: {
    title: 'Breath Studio',
    shortTitle: 'Breath Studio',
    howTo: {
      summary: 'A living breath guide with Guided, Custom, Smooth Taper, and Breath Hold styles paired with your live heart-breath calm sync.',
      target: 'Smooth, unforced breaths near 5 to 6 per minute',
      steps: [
        'Pick a breathing style (Guided, Custom, Smooth Taper, or Breath Hold) and choose a preset pace or drag the timing sliders.',
        'Press Start Breathing and follow the rising and softening orb.',
        'Use the top bar to turn on ocean waves, glide tones, chimes, or a gentle fade-out timer.'
      ],
      tips: [
        'Breathe in softly through your nose. Smooth matters more than deep.',
        'Breath Hold shows how far your heart slows in each hold. Sit or lie down on dry land, and tap the moment you breathe.'
      ]
    }
  },
  resonance_suite: {
    title: 'Resonance & Breath Suite',
    shortTitle: 'Resonance & Breath Suite',
    howTo: {
      summary: 'Four breathing instruments: 10-Second Wave (with Breath sync inside), Pace Finder, Rhythm Equalizer, and Breath Studio.',
      target: 'A heart that rises and falls with your breath',
      steps: [
        'Tap the instrument name to move between your 10-second wave, your best breathing pace, and the Rhythm Equalizer.',
        'In 10-Second Wave, open Breath sync to fold your heart and lungs into one repeating oval loop.',
        'Open Breath Studio anytime for guided breathing with optional ocean waves and fade-out timers.'
      ]
    }
  },
  coherence_memory: {
    title: 'Calm Journal',
    shortTitle: 'Calm Journal',
    howTo: {
      summary: 'Saves short snapshots of your sessions on this device so you can compare today with your own normal.',
      target: 'Save 3 or more sessions at different times of day',
      steps: [
        'Do a calm session for a minute or two until the 15-second average settles.',
        'Tap Log Calm Snapshot in the top bar to save it privately on this device.',
        'Switch between Progress Curve, Time of Day, and Best Pace Map as your baseline grows.'
      ],
      tips: ['Saving at similar times each day gives you the clearest personal baseline.']
    }
  },

  // ── 02. FRONTIER BIOPHYSICS ───────────────────────────────────────────────
  hvmb_heart: {
    title: '3D Twisting Heart',
    shortTitle: '3D Twisting Heart',
    howTo: {
      summary: 'A 3D heart band that twists and untwists with your beat, paired with a Spiral Rhythm dial and live view switcher.',
      target: 'A smooth, steady twisting rhythm with clean sensor contact',
      steps: [
        'Choose 3D Ribbon, Fiber Map, or Twist Loop in the top command bar and drag the heart to inspect any angle.',
        'Switch between Resting, Calm Breath, and Active Flow or Pause Motion to examine squeeze and release.',
        'Breathe smoothly near 6 breaths per minute and watch the Spiral Rhythm dial settle higher.'
      ]
    }
  },
  dyadic_sync: {
    title: 'Two-Heart Sync',
    shortTitle: 'Two-Heart Sync',
    howTo: {
      summary: 'Shows how closely two people’s heart rhythms move together.',
      target: 'Both hearts moving in step',
      sensorNote: 'Two heart straps, someone far away, or demo partner',
      steps: [
        'Tap Connect Partner Strap for a second strap, or practice with Partner Demo.',
        'Tap Invite Someone Far Away and send the link. Your heartbeats go directly between your devices, and stop when you leave.',
        'With three or more people, Circle Sync shows how closely all the hearts rise and fall together.',
        'Tap Breathe Together in the top bar and breathe slowly at the same pace.',
        'Switch between Heart Waves, 3D Twin Field, and Sync Compass to watch your link build.'
      ]
    }
  },
  bioinfo_carrier: {
    title: 'Four Heart Views',
    shortTitle: 'Four Heart Views',
    howTo: {
      summary: 'Stacks four synchronized views of one heartbeat (Spark, Chest Tap, modeled Heart Twist, and Finger Pulse) with a View Alignment dial.',
      target: 'All active real sensor tracks aligned clearly without modeled inflation',
      steps: [
        'Use the top bar to toggle individual tracks, switch between 4 Live Tracks and One-Beat Sequence, or Pause & Inspect.',
        'Start the 6/min breath guide and save a rest reference once four clean heartbeats settle.',
        'Watch Sensor Track Clarity and Beat-to-Beat Timing Lock rise while hovering the scope to inspect beat intervals.'
      ],
      tips: ['If a track gets jumpy, sit softly still and confirm chest strap moisture and fingertip pressure.']
    }
  },
  mcg_dipole: {
    title: 'Magnetic Field',
    shortTitle: 'Magnetic Field',
    howTo: {
      summary: 'Visualizes your heartbeat magnetic field in 3D, tracks how rapidly strength fades with distance, and scores close-zone presence on a Field Reach dial.',
      target: 'A calm, steady pulse wave near the chest',
      steps: [
        'Toggle 3D Field, Distance Fade, or Live Pulse in the top bar and pick a distance preset from At Chest to Across Room.',
        'Drag the 3D view or switch on Field Tone to follow the modeled pulse wave smoothly.',
        'Breathe slowly near 6 breaths per minute and watch the near-field pulse steadiness hold evenly.'
      ]
    }
  },
  space_weather: {
    title: 'Space Weather',
    shortTitle: 'Space Weather',
    howTo: {
      summary: 'Shows today’s activity from the Sun and Earth’s magnetic field next to how calm your heart is.',
      target: 'Compare quiet days with stormy days',
      steps: [
        'Check Earth Sky Calm and the 7-Day Outlook chart at the top.',
        'Tap Slow Breath to settle for 2 minutes on your real heart strap.',
        'Tap Save Reading on quiet and active sky days to compare your personal calm shift.'
      ],
      tips: ['Tap Update if you leave the app open for hours, or try Calm Demo and Storm Demo to explore.']
    }
  },
  prestimulus_lab: {
    title: 'Heart Experiments',
    shortTitle: 'Heart Experiments',
    howTo: {
      summary: 'A sealed, fair coin-flip picture game that checks whether your heart shifts in the 5-second waiting window before calm or startling scenes appear.',
      target: 'Complete all 10, 20, or 30 rounds with results sealed until the end',
      steps: [
        'Pick 10, 20, or 30 rounds in the top bar with Keep Sealed enabled and press Start Hunch Check.',
        'Stay relaxed and still on the Picture Screen while each picture is chosen by a fair coin flip right as it appears.',
        'Review the unsealed Reaction Curve and 10,000-shuffle chance check when all rounds finish.',
        'Watch Evidence So Far grow with each session. Save Record carries it to your other devices.',
        'Switch to Field to aim a stream of random bits up or down while your heart stays steady.'
      ],
      tips: ['Avoid moving, talking, or changing your breathing rhythm mid-round so every waiting window stays fair.']
    }
  },
  nonlinear_suite: {
    title: 'Resilience & Phase Patterns',
    shortTitle: 'Resilience & Phase Patterns',
    howTo: {
      summary:
        'Two instruments: Adaptability (time scales, order, spread) and Rhythm Shape (beat cloud, 3D shape, echoes).',
      target: 'Rich multi-scale patterns, repeating breath stripes, and calm heartbeat room',
      steps: [
        'Start in Adaptability to check how rich and flexible your heartbeat stays from single beats out to minute waves.',
        'Open Rhythm Shape and try 3D shape and Echoes while following the 6/min Breath Guide to watch smooth looping stripes emerge.',
        'In Adaptability, open Spread and Order to track relaxed timing room and sweet-spot organized flow.'
      ]
    }
  },
  syntropy_wave: {
    title: 'Order vs. Chaos',
    shortTitle: 'Order vs. Chaos',
    howTo: {
      summary: 'Shows an Organized Flow Score dial, Order vs. Scatter balance bar, and live Dual-Wave Flow Field.',
      target: 'Sweet-Spot Flow between rigid lock and scattered drift',
      steps: [
        'Wait briefly for steady heartbeats to fill the Organized Flow dial.',
        'Watch the Dual-Wave Flow Field settle as breathing guides your heart smoothly.',
        'Use Save Moment in the top bar anytime you want to note a calm check-in.'
      ]
    }
  },
  heart_dna: {
    title: 'Harmonic Braid',
    shortTitle: 'Harmonic Braid',
    howTo: {
      summary: 'Pairs a 3D rhythm braid with repeating echo peaks, repeat pulse tracking, and a Braid Harmony dial driven by your slow breathing.',
      target: 'Bright blue even echoes rising smoothly in step with 6/min breathing',
      steps: [
        'Tap Start 6/min Breath Guide in the top bar and switch between 3D Braid, Echo Peaks, Repeat Pulse, and 5-Min Trend.',
        'Toggle Glow Shell or Slow Spin while dragging the 3D braid to inspect all 22 rhythm rungs.',
        'Use Save Moment once the Braid Harmony dial settles to keep a snapshot of your calm rhythm.'
      ]
    }
  },

  // ── 03. CLINICAL ECG & HRV ────────────────────────────────────────────────
  clinical_ecg_suite: {
    title: 'Live Heartbeat & Rhythm',
    shortTitle: 'Live Heartbeat & Rhythm',
    howTo: {
      summary: 'Four heartbeat instruments: Heartbeat Trace (with Loop and Breath envelope inside), Pulse & Rhythm, Beat Steadiness, and Signal Layers & Body Clock.',
      target: 'Clear, steady signals across every heartbeat and rhythm view',
      steps: [
        'Start in Heartbeat Trace or Pulse & Rhythm to confirm your chest strap has clean, steady contact.',
        'Check Beat Steadiness and the Loop inside Heartbeat Trace to see how evenly each heartbeat fires and recovers.',
        'Explore Breath envelope and Signal Layers & Body Clock to watch breathing waves and daily rhythm patterns.'
      ]
    }
  },
  ecg: {
    title: 'Heartbeat Trace',
    shortTitle: 'Heartbeat Trace',
    howTo: {
      summary: 'Shows each heartbeat spark on a smooth live trace alongside your averaged single beat shape and signal clarity bar.',
      target: 'Clear trace with steady beat spacing',
      steps: [
        'Check that the clarity gauge sits in the steady range.',
        'Tap Pause & Measure anytime to drag across two beats and check spacing.',
        'Use Small, Normal, or Big height pills to frame your beat comfortably.'
      ],
      tips: ['This view is for personal rhythm exploration, not medical diagnosis.']
    }
  },
  pulse: {
    title: 'Pulse & Rhythm',
    shortTitle: 'Pulse & Rhythm',
    howTo: {
      summary: 'Pairs a live Breath-to-Pulse Swing dial with your beat-by-beat pulse wave and resting floor.',
      target: 'Smooth, rolling waves moving gently with your breathing',
      steps: [
        'Start the 6/min Breath Guide to watch your pulse rise on inhale and soften on exhale.',
        'Toggle between Heart Rate and Beat Gap views and pick 30, 60, or 120 beats.',
        'Save your calm normal average once it settles for 30 steady seconds.'
      ]
    }
  },
  spectral: {
    title: 'Rhythm Equalizer',
    shortTitle: 'Rhythm Equalizer',
    howTo: {
      summary: 'Pairs a 3-band Heart Rhythm Equalizer (Slow Drift, Calm Breath Zone, Fast Breath) with a live Smooth Coherence Mountain.',
      target: 'One tall peak inside the Calm Sweet Spot (4.5 to 7.5 breaths/min)',
      steps: [
        'Watch the mountain gather as you breathe steadily for about a minute.',
        'Aim to bring the peak into the shaded 4.5 to 7.5 breaths/min Calm Zone.',
        'Use the 6/min Breath Guide in the top bar to lift your single-wave calm share.'
      ]
    }
  },
  mayer: {
    title: '10-Second Wave',
    shortTitle: '10-Second Wave',
    howTo: {
      summary: 'Pairs a live 10-Second Wave Lock orb and sync bar with your 90-second heart and breath wave curve.',
      target: 'Breathing smoothly in step with your 10-second wave',
      steps: [
        'Start the breathing guide near 5 seconds in and 5 seconds out.',
        'Watch the solid heart line and the dashed breath curve rise and fall together.',
        'Use Find My Pace to test several slow rhythms and save your best one.'
      ]
    }
  },
  poincare: {
    title: 'Beat Scatter Map',
    shortTitle: 'Beat Scatter Map',
    howTo: {
      summary:
        'Turns every pair of heartbeats into a live cloud showing Beat Flexibility %, cloud shape, and slowing vs. speeding balance.',
      target: 'Open live oval matching or widening past your Saved Calm Oval',
      steps: [
        'Watch the Live Spread oval open outward as each breath gives your heart more beat-to-beat room.',
        'Save a calm baseline to draw the dashed Saved Calm Oval behind your live rhythm.',
        'Slow 6-breaths/min exhales smoothly widen flexibility and tip the slowing-vs-speeding balance toward calm rest.'
      ]
    }
  },
  vagal_dynamics: {
    title: 'Vagal Brake',
    shortTitle: 'Vagal Brake',
    howTo: {
      summary:
        'Combines a Living Breath-Heart Orb, a labeled Exhale Drop goal bar (-12 goal), your 4-Breath Exhale Curve, and your live Calm Reserve.',
      target: 'Smooth Exhale Drop crossing the -12 goal marker',
      steps: [
        'Breathe with the orb: it expands as you breathe in and settles as you breathe out, while showing your high-to-low heart swing.',
        'Watch the Exhale Drop bar beneath the orb cross the -12 goal marker as each out-breath dips into the calm floor.',
        'Pick Resonance, Deep Brake, or Steady in the top bar and tap Start to add a gentle progress rim around the orb.'
      ]
    }
  },
  vagal_age: {
    title: 'Vagal Age',
    shortTitle: 'Vagal Age',
    howTo: {
      summary:
        'Pairs a live Calm Age dial with an interactive comparison map and 7-day trend showing how young your resting recovery reads.',
      target: 'Steady calm reading younger than or matching your calendar age',
      steps: [
        'Confirm your age and peer group in the top bar, then sit calmly for 30 seconds while your heart settles.',
        'Tap Start reading for a settled 2, 3, or 5 minute calm check and switch between Age map, 7-day curve, and Live 60s.',
        'Compare weekly mornings for the cleanest picture of your resting progress.'
      ]
    }
  },
  polyvagal: {
    title: 'Autonomic Compass',
    shortTitle: 'Autonomic Compass',
    howTo: {
      summary:
        'A live nervous-system compass with calm-vs-drive balance and safety zone cues instead of clinical jargon.',
      target: 'Needle resting smoothly in Safe & Engaged',
      steps: [
        'Check whether the compass rests in Safe & Engaged, Fired Up, or Conserve Mode.',
        'Use the Calm vs Drive bar and Recovery Strength vs Focus Tension tiles to see what moves your needle.',
        'Slow, unhurried out-breaths gently guide the compass back into Safe & Engaged.'
      ]
    }
  },
  vascular: {
    title: 'Pulse Travel',
    shortTitle: 'Pulse Travel',
    howTo: {
      summary: 'Pairs a live Vessel Relaxation & Ease dial with your fingertip pulse wave and 60-beat travel trend.',
      target: 'A clear pulse wave and gently slower arrival time from your session start',
      steps: [
        'Tap Start Fingertip Camera and rest one fingertip lightly over the rear lens and flash.',
        'Switch between Live Pulse Wave and 60-Beat Travel Trend to watch your arrival shift soften.',
        'Open Match to Cuff in the top bar anytime you want to pair a same-session cuff reading.'
      ],
      tips: ['Do not press hard on the lens; gentle contact keeps the pulse wave tall and clear.']
    }
  },
  alternans: {
    title: 'Beat Steadiness',
    shortTitle: 'Beat Steadiness',
    howTo: {
      summary: 'Compares even and odd heartbeat recovery hills with a concentric harmony dial and 0-100% steadiness trend.',
      target: 'Twin rings aligned smoothly at 88% or higher',
      steps: [
        'Check that your chest strap is snug and sit still while clean beats collect.',
        'Watch the Even and Odd recovery hills overlap cleanly into one smooth curve.',
        'Try the 6/min Breath Guide for the clearest check away from breathing overlap.'
      ]
    }
  },
  cardiopulmonary: {
    title: 'Breath-Heart Sync',
    shortTitle: 'Breath-Heart Sync',
    howTo: {
      summary: 'Pairs a live Breath-Heart Sync dial with a smooth comet loop showing how closely your heartbeat follows your breathing.',
      target: 'A clean, repeating oval loop in step with your goal',
      steps: [
        'Breathe at a steady, slow pace with smooth turns at the top and bottom.',
        'Watch the twin markers line up on the dial and the loop form a clean oval.',
        'Save settled real-strap readings to your Calm Journal.'
      ]
    }
  },
  telemetry: {
    title: 'Strap & Signal Quality',
    shortTitle: 'Strap & Signal Quality',
    howTo: {
      summary: 'Checks your chest strap connection at a glance: signal clarity, skin contact, battery, and 60-second wireless flow.',
      target: '80% or higher signal clarity with firm skin contact and zero dropouts',
      steps: [
        'Tap Run 30s Strap Check in the top bar while wearing a live chest strap to verify your signal before practice.',
        'Watch the 60s Signal Wave to confirm your green clarity line stays smoothly above the 80% good line.',
        'If clarity dips, moisten the strap pads, snug the band just below your chest, and sit still briefly.'
      ]
    }
  },

  // ── 04. NONLINEAR & PHASE ─────────────────────────────────────────────────
  lorenz: {
    title: '3D Rhythm Shape',
    shortTitle: '3D Rhythm Shape',
    howTo: {
      summary: 'Pairs a Rhythm Loop Clarity dial with your interactive 3D heart rhythm ribbon and flat next-beat slice.',
      target: 'A smooth, repeating breathing ring',
      steps: [
        'Start the 6/min Breath Guide in the top bar and watch the shape fold into a smooth ring.',
        'Drag the 3D view to inspect from any angle, or switch to Flat Slice for a quick side view.',
        'Tap Keep Outline when relaxed to compare future breaths against your calm loop.'
      ]
    }
  },
  distribution: {
    title: 'Spread & Calm',
    shortTitle: 'Spread & Calm',
    howTo: {
      summary: 'Shows a positive Calm Comfort Score dial beside your live Heartbeat Spread Hill.',
      target: 'A wide, gentle hill with high Calm Comfort',
      steps: [
        'Look at the hill shape: wider and gentler means more relaxed room between heartbeats.',
        'Use Save Calm Outline to compare future sessions against your resting curve.',
        'Try slow 6/min exhales and watch Calm Comfort climb as the hill widens.'
      ]
    }
  },
  recurrence: {
    title: 'Pattern Echoes',
    shortTitle: 'Pattern Echoes',
    howTo: {
      summary: 'Pairs a Rhythm Echo Harmony dial and Flowing vs. Stuck meter with a smooth Rhythm Echo Weave tapestry.',
      target: 'Parallel breathing stripes with few lingering blocks',
      steps: [
        'Spotlight All Echoes, Flowing Stripes, or Stuck Blocks directly from the top bar.',
        'Hover over any ribbon on the weave to see how many beats apart your rhythm matches.',
        'Switch to 5-Min Flow Trend to watch echo harmony evolve through your session.'
      ]
    }
  },
  resilience: {
    title: 'Adaptability',
    shortTitle: 'Adaptability',
    howTo: {
      summary: 'Scores how rich and flexible your heartbeat stays across 5 time scales from single beats out to minute waves.',
      target: 'Strong curve arching cleanly above the grey Random Shuffled Band',
      steps: [
        'Stay still while clean heartbeats build all 5 zoom scales.',
        'Compare your live curve with the shaded Random Shuffled Band below it.',
        'Pin a Calm Reference on a rested day to compare your adaptability over time.'
      ]
    }
  },
  hysteresis: {
    title: 'Recovery Loop',
    shortTitle: 'Recovery Loop',
    howTo: {
      summary:
        'Tracks a live Bounce-Back Score alongside an effort-to-cool-down loop so you can see how cleanly your heart returns to calm.',
      target: 'Tight, narrow loop returning smoothly into your calm zone',
      steps: [
        'Let the loop learn your calm baseline first, then tap Start Effort or climb stairs for 20-40 seconds.',
        'Stop effort or tap Start Cool-down and breathe gently using the Slow Breath Guide.',
        'Check 1-Min Heart Drop, Calm Refill Speed, and compare against Past bounce-backs.'
      ]
    }
  },
  lens: {
    title: 'Beat Smoothness',
    shortTitle: 'Beat Smoothness',
    howTo: {
      summary:
        'Shows positive 0-99% Wave Smoothness, a 72-beat halo ring, and a Genuine Calm Check so you know variability flows smoothly.',
      target: 'High smoothness percentage with Genuine Calm Waves',
      steps: [
        'Watch the 72-Beat Halo: smooth waves hug the main ring while single-beat flip steps lift outward.',
        'Check Avg Wave Length (3+ beats/wave) and Genuine Calm Check to verify restful breath waves.',
        'If waves look choppy, check chest-strap contact first or try slow 6/min nasal breathing.'
      ]
    }
  },
  strata: {
    title: 'Signal Layers & Body Clock',
    shortTitle: 'Signal Layers & Body Clock',
    howTo: {
      summary: 'Separates your heartbeat into four live layers alongside a 24-hour Daily Body Clock showing when calm recovery peaks.',
      target: 'Strong heart spark with quiet chest and shoulder muscles',
      steps: [
        'Spotlight Heart Spark, Recovery, Breath Tide, or Muscle Static using the top layer pills.',
        'Relax your shoulders if Muscle Static rises so the purity bar climbs into the clear zone.',
        'Switch to Daily Body Clock to explore your 24-hour calm curve and save real-strap check-ins.'
      ]
    }
  },
  neuro: {
    title: 'Focus Reserve',
    shortTitle: 'Focus Reserve',
    howTo: {
      summary:
        'Pairs a live 0-100 Brain Battery dial with a 5-minute charge wave and an optional 3-minute mental focus & recharge check.',
      target: 'Steady, well-charged battery above your low line',
      steps: [
        'Check your Brain Battery before and after deep focus work.',
        'Use Breath Recharge (6/min) whenever the battery dips below your low line.',
        'Run the 3-minute Stroop or Math brain test to measure effort drop and recovery rebound.'
      ]
    }
  },
  reflex_battery: {
    title: '5-Min Reflex Check',
    shortTitle: '5-Min Reflex Check',
    howTo: {
      summary:
        'Walks you through 5 brief guided checks — deep breathing, gentle breath-hold release, standing up, cool face reflex, and lying down.',
      target: 'Smooth heart speed shifts and clean bounce-back across each step',
      steps: [
        'Follow the Live Action Coach ring on each 45-60s step and stop anytime if uncomfortable.',
        'Watch your Live Heart Response Curve trace how quickly your pulse responds and settles.',
        'Review your non-diagnostic Reflex Check scorecard to spot rested vs fatigued mornings.'
      ]
    }
  },
  master_vagal_hub: {
    title: 'Vagal & Nervous System Hub',
    shortTitle: 'Vagal & Nervous System Hub',
    howTo: {
      summary:
        'Seven instruments: Vagal Brake, Autonomic Compass, Beat Smoothness, Recovery Loop, Vagal Age, Focus Reserve, and 5-Min Reflex Check.',
      target: 'A nervous system that settles quickly and recovers well',
      steps: [
        'Tap the instrument name to move between brake strength, balance, smoothness, recovery, vagal age, reserve, and the guided check.',
        'Use the shared Slow Breath Guide anytime to practice slow, unhurried recovery.',
        'Toggle the top header lens whenever you want underlying equations and empirical clinical benchmarks.'
      ]
    }
  },
  loop: {
    title: 'Heart Loop',
    shortTitle: 'Heart Loop',
    howTo: {
      summary: 'Folds each heartbeat into a repeating loop with a circular match gauge to show beat-to-beat shape consistency.',
      target: 'Tightly overlapping loops',
      steps: [
        'Switch between Last 8 Loops and Live Ribbon to watch each beat trace its orbit.',
        'Use Spark & recovery to highlight the main spark versus the recovery hill.',
        'Save a calm loop at rest so future beats compare against your own baseline.'
      ]
    }
  },

  // ── 05. ACOUSTIC & SOMATIC ────────────────────────────────────────────────
  carrier: {
    title: 'Breath Envelope',
    shortTitle: 'Breath Envelope',
    howTo: {
      summary: 'Tracks how your breathing gently lifts and softens each heartbeat with a live clarity dial and breath wave overlay.',
      target: 'Smooth, steady breath wave riding inside your normal range',
      steps: [
        'Toggle Normal Range and Breath Wave in the top bar to highlight your breathing swell.',
        'Start the 6/min Breath Guide to boost Breath-Heart Sync.',
        'Open Sounds anytime for optional Calm Breath Hum or Clear Contact Chime feedback.'
      ]
    }
  },
  seismic: {
    title: 'Valve Motion',
    shortTitle: 'Valve Motion',
    howTo: {
      summary: 'Grow still, and your heart opens. You see and hear its valves shut with every beat, straight from the tiny movements of your chest.',
      target: 'Quiet time: the seconds your heart stays open. It adds up over the visit and never starts over',
      steps: [
        'Wear the strap snug under your chest and sit back. Let your arms go heavy.',
        'Tap Listen and close your eyes. The warm static is your own movement. As you grow still it tunes in, and your heartbeat comes through.',
        'Stay. The dub finds its own voice, then you hear the blood between the two sounds. Hearing it clearly is how you know you are there.'
      ],
      tips: [
        'Drag the beat under the heart to stop time and look inside.',
        'After 30 quiet seconds one beat of the visit is kept. Three visits teach it your calm beat.'
      ]
    }
  },
  spark: {
    title: 'Spark-to-Beat Delay',
    shortTitle: 'Spark-to-Beat Delay',
    howTo: {
      summary: 'Pairs a Relaxed Pacing Score dial with your averaged Electrical Spark and Chest Beat waves so you can see the calm gap between them.',
      target: 'An unhurried, steady gap that gently lengthens during slow out-breaths',
      steps: [
        'Confirm both heart wave and chest motion are streaming steadily from your strap.',
        'Switch between Averaged Beat, Live Dual Wave, and 5-Min Trend in the top bar.',
        'Tap Learn My Rest for a quiet 60-second personal reference to compare future sessions.'
      ],
      tips: ['Long, easy exhales gently lengthen the calm gap between spark and beat.']
    }
  },
  biomechanical: {
    title: 'Posture & Motion',
    shortTitle: 'Posture & Motion',
    howTo: {
      summary: 'Pairs an Upright Stillness Score dial with your live Posture Level bullseye, Chest Breath curve, and Body Sway halo.',
      target: 'Tall, soft alignment resting smoothly inside your upright zone',
      steps: [
        'Sit comfortably and tap Set Upright in the top bar to lock your neutral center.',
        'Pick 1m, 2m, or 5m and tap Start Stillness Hold right at the top to run a quiet check-in.',
        'Switch between Posture Level, Chest Breath, and Body Sway while breathing softly.'
      ],
      tips: ['Turn on Posture Hum or Drift Chimes in the top bar for eyes-closed alignment practice.']
    }
  },
  sonic: {
    title: 'Voice Mirror',
    shortTitle: 'Voice Mirror',
    howTo: {
      summary: 'Pairs a live Hum Steadiness dial with a 20-second Pitch Trail and Voice Wave to guide relaxed, steady humming on long out-breaths.',
      target: 'Steady and Smooth (75% or higher) right inside the On Note band',
      steps: [
        'Tap Start Microphone in the top bar and pick a comfortable target note.',
        'Start the 6/min Exhale Guide and hum softly through each long out-breath.',
        'Switch between Pitch Trail and Voice Wave to watch your hum settle in tune.'
      ],
      tips: ['Use Headphones mode if you play a reference note continuously, or Speakers mode for a short fading cue.']
    }
  },
  resonance: {
    title: 'Pace Finder',
    shortTitle: 'Pace Finder',
    howTo: {
      summary: 'Guides you through several slow breathing paces with a live Pace Coach orb and response curve to find your calmest rhythm.',
      target: 'Identify and sync your personal best calming pace',
      steps: [
        'Pick a sweep length (Quick, Standard, or Deep) and press Start Sweep.',
        'Stay seated and follow the breathing guide comfortably at each speed.',
        'Tap Use This Pace at the end to sync your winning rhythm across the app.'
      ]
    }
  },
  tuner: {
    title: 'Harmonic Drone',
    shortTitle: 'Harmonic Drone',
    howTo: {
      summary: 'Pairs a Harmonic Alignment dial with a heart Tuning Line and a 60-second drift path tuned to calm mood soundscapes.',
      target: 'In Tune alignment with slow, steady breathing and stereo headphones',
      steps: [
        'Put on stereo headphones, choose Earth Calm, Warm Fifths, Golden Flow, or Bright Air, and tap Start Harmonic Drone.',
        'Start the 6/min Breath guide in the top bar to gently steer your heart tempo into harmony.',
        'Use Fade (5m, 10m, or 20m) or 60 BPM Preview whenever you want a quiet, effortless sound bath.'
      ]
    }
  },
  harmonics: {
    title: 'Heart Music',
    shortTitle: 'Heart Music',
    howTo: {
      summary: 'Pairs a Harmony Sweetness dial with a live Harmony Orbit and Note Steps curve that turn beat-to-beat timing into gentle music.',
      target: 'Sweet Chord harmony with relaxed, breathing-led swings between beats',
      steps: [
        'Tap Play Heart Music in the top bar and optionally enable Beat Pluck to hear each heartbeat.',
        'Choose Pure Harmony, Open Fifths, Warm Classic, or Modern Piano and start the 6/min Breath guide.',
        'Switch between Harmony Orbit and Note Steps as slow out-breaths soften your rhythm into sweet chords.'
      ]
    }
  },
  diagnostics: {
    title: 'All Raw Numbers',
    shortTitle: 'All Raw Numbers',
    howTo: {
      summary: 'Shows every background calculation, rhythm wave spectrum, and export tool in plain language when you want to inspect or save your numbers.',
      target: 'Clean signal readiness with one-tap CSV or JSON saving whenever needed',
      steps: [
        'Use Save CSV Snapshot or Hold Numbers in the top bar to save or freeze every active reading at once.',
        'Switch between Live Wave Spectrum and Rhythm Waterfall, or tap a category pill to browse specific numbers.',
        'Open Browse All Background Numbers below and tap any row to read a plain-English explanation.'
      ]
    }
  },
  // ── CONSOLIDATED SUITES ───────────────────────────────────────────────────
  holistic_dashboard: {
    title: 'Holistic Biofeedback Console',
    shortTitle: 'Holistic Biofeedback Console',
    howTo: {
      summary: 'Your calm home view with a live heart-and-breath wave, three simple biofeedback gauges, and one-tap jumps to every suite.',
      target: 'Smooth rolling waves in step with easy slow breathing',
      steps: [
        'Sit comfortably and press Start Breathing Guide to pace your breath gently.',
        'Watch the live wave smooth out as your heart and breathing align.',
        'Tap any suite card below to explore a specific view in more depth.'
      ]
    }
  },
  mechanics_somatic_suite: {
    title: 'Heart Valves, Pulse & Posture',
    shortTitle: 'Heart Valves, Pulse & Posture',
    howTo: {
      summary: 'Five body-and-pulse instruments: Valve Motion, Spark-to-Beat Delay, Pulse Travel, Posture & Motion, and Rest Stillness.',
      target: 'Steady sitting posture, calm chest motion, and quiet pauses between beats',
      steps: [
        'Check Valve Motion and Spark-to-Beat Delay while sitting still with a snug chest strap.',
        'Use Pulse Travel with your camera to watch your fingertip pulse wave.',
        'Review Posture & Motion and Rest Stillness to settle into easy, upright calm.'
      ]
    }
  },
  acoustic_harmonic_suite: {
    title: 'Voice & Sound Biofeedback',
    shortTitle: 'Voice & Sound Biofeedback',
    howTo: {
      summary: 'Three unified sound-and-voice instruments: Voice Mirror, Harmonic Drone, and Heart Music.',
      target: 'Steady humming, in-tune ambient sound baths, and sweet breathing-led harmony',
      steps: [
        'Use Voice Mirror with the 6/min Exhale Guide to practice smooth humming on long out-breaths.',
        'Open Harmonic Drone with stereo headphones for a mood-tuned sound bath paced by your heart.',
        'Listen to Heart Music to hear natural beat-to-beat calm turn into pleasant chords.'
      ]
    }
  },
  contemplative_lab_suite: {
    title: 'Contemplative & Inner Sense',
    shortTitle: 'Contemplative & Inner Sense',
    howTo: {
      summary: 'Four top-first inner-awareness instruments: Chest Pulse Echo, Heartbeat Sense, Time Perception, and Heart Experiments.',
      target: 'Still, effortless attention with consistent Intuitive Bento dials across all 4 awareness practices',
      steps: [
        'Start in Chest Pulse Echo for a guided gentle-pause practice with live wave and spectrum feedback.',
        'Use Heartbeat Sense and Time Perception for blind-safe heartbeat awareness and inner-clock checks.',
        'Open Heart Experiments for the sealed coin-flip Hunch game and the Heart Field test, both checked against fair chance.'
      ]
    }
  },
  frontier_3d_suite: {
    title: '3D Heart & Field Visuals',
    shortTitle: '3D Heart & Field Visuals',
    howTo: {
      summary: 'Four interactive visualizers with top-first controls and clear dials: 3D Twisting Heart, Magnetic Field, Harmonic Braid, and Four Heart Views.',
      target: 'Smooth, aligned visual rhythms moving in step with calm breathing',
      steps: [
        'Start in 3D Twisting Heart or Harmonic Braid with the top command bar to guide slow breathing near 6/min.',
        'Use Magnetic Field presets to see how rapidly the heart field fades away from the chest.',
        'Open Four Heart Views to compare Spark, Chest Tap, modeled Heart Twist, and Finger Pulse together.'
      ]
    }
  },
  dyadic_memory_suite: {
    title: 'Memory, Partner Sync & Solar',
    shortTitle: 'Memory, Partner Sync & Solar',
    howTo: {
      summary: 'Three tracking views: Calm Journal, Two-Heart Sync, and Space Weather.',
      target: 'Consistent snapshots across rested days, calm partner sessions, and quiet skies',
      steps: [
        'Save settled sessions in Calm Journal to build your personal normal range.',
        'Use Two-Heart Sync to breathe in step with a second strap or demo partner.',
        'Check Space Weather to compare today’s solar activity with your heart calm.'
      ]
    }
  },
  diagnostics_telemetry_suite: {
    title: 'Signal Quality & Raw Data',
    shortTitle: 'Signal Quality & Raw Data',
    howTo: {
      summary: 'Two setup and inspection tabs: Strap & Signal Quality and All Raw Numbers.',
      target: 'Clean strap contact with steady incoming heartbeats and zero dropouts',
      steps: [
        'Open Strap & Signal Quality anytime to check battery, contact, and signal flow.',
        'Use All Raw Numbers only when you want to inspect or export background readings.'
      ]
    }
  }
};

export function getModuleIntuitiveCopy(moduleId: string | null | undefined): ModuleIntuitiveCopy | undefined {
  return moduleId ? MODULE_INTUITIVE_COPY[moduleId] : undefined;
}
