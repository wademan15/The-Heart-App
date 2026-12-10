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
    title: 'Bentov Pulse Echo & Heart Wave',
    shortTitle: 'Pulse Echo',
    howTo: {
      summary: 'Listens for the gentle echo your heartbeat makes in your chest, which rings more clearly when you sit still and pause softly after breathing out.',
      target: 'A short, easy pause after each out-breath',
      sensorNote: 'Chest strap or demo mode',
      steps: [
        'Sit upright and still. If you use headphones, pick the tone you like.',
        'Press Start Guided Practice and follow the voice: settle, a gentle pause, then quiet breathing.',
        'Watch the wave get smoother and the echo grow stronger as you stay still.',
        'At the end, look at your summary and save it to your journal if you want.'
      ],
      tips: ['Never hold your breath hard. Press Spacebar or Breathe Now the moment you want air.']
    }
  },
  time_dilation: {
    title: 'How Calm Changes Your Sense of Time',
    shortTitle: 'Time Sense',
    howTo: {
      summary: 'Checks whether feeling calm makes time seem to pass faster or slower, by asking you to guess when a few seconds have gone by with your eyes closed.',
      target: 'A few guesses while calm and while normal',
      steps: [
        'Pick how long to guess (15, 30 or 60 seconds) and press Start, then close your eyes.',
        'Don’t count. Just rest, and press Spacebar when it feels like the time is up.',
        'Try a few rounds, some normal and some after slow breathing, and compare.'
      ],
      tips: ['Turn on sound so you hear the start chime without looking.']
    }
  },
  interoception_lab: {
    title: 'Can You Feel Your Own Heartbeat?',
    shortTitle: 'Feel Your Heartbeat',
    howTo: {
      summary: 'Tests how well you can feel your heartbeat from the inside, without touching your wrist or neck.',
      target: 'Get closer to your real heartbeat each round',
      steps: [
        'Choose a game: count your heartbeats silently, or judge whether beeps match your heart.',
        'Keep your hands away from your pulse and rest your attention on your chest.',
        'Press Start, close your eyes, and give your answer when asked.',
        'Play a few rounds to see your score improve.'
      ],
      tips: ['Don’t guess from what you think your heart rate usually is. Just feel.']
    }
  },
  zeropoint: {
    title: 'The Quiet Pause Between Heartbeats',
    shortTitle: 'Quiet Pause',
    howTo: {
      summary: 'Shows the short moment of rest between heartbeats, which gets longer and stiller as you relax.',
      target: 'A long, quiet rest between beats',
      steps: [
        'Relax your shoulders and jaw and breathe gently.',
        'Watch the rest window between beats get wider and the stillness score rise.',
        'Turn on sound if you want to practice with your eyes closed.'
      ],
      tips: ['Long, slow out-breaths make the pause longer.']
    }
  },
  pacer: {
    title: 'Breathing Guide',
    shortTitle: 'Breathing Guide',
    howTo: {
      summary: 'A moving guide that helps you breathe slowly and smoothly at a pace that calms your heart.',
      target: 'About 5 to 6 slow breaths a minute',
      steps: [
        'Pick a breathing pattern, or drag the blocks to make your own.',
        'Press Play and breathe in and out with the rising and falling guide.',
        'Turn on sound if you want to breathe with your eyes closed.'
      ],
      tips: ['Breathe in gently, not all the way. Smooth matters more than deep.']
    }
  },
  coherence_memory: {
    title: 'Your Calm Journal',
    shortTitle: 'Calm Journal',
    howTo: {
      summary: 'Saves short snapshots of your sessions on this device so you can compare today with your own normal.',
      target: 'Save 3 or more sessions at different times of day',
      steps: [
        'Do a calm session for a minute or two until the numbers settle.',
        'Press Log Snapshot to save it.',
        'Come back over the days to see how you compare with your usual self.'
      ],
      tips: ['Saving at the same times each day gives you the clearest picture.']
    }
  },

  // ── 02. FRONTIER BIOPHYSICS ───────────────────────────────────────────────
  hvmb_heart: {
    title: 'Your Heart’s Twisting Squeeze',
    shortTitle: 'Twisting Heart',
    howTo: {
      summary: 'A 3D heart that twists and untwists with your real heartbeat, like wringing out a towel.',
      target: 'A smooth, steady twist',
      steps: [
        'Drag the 3D heart to look at it from any side.',
        'Switch views to see the squeeze and the release.',
        'Breathe slowly and watch the twisting flow get smoother.'
      ]
    }
  },
  dyadic_sync: {
    title: 'Two Hearts in Step',
    shortTitle: 'Two Hearts',
    howTo: {
      summary: 'Shows how closely two people’s heart rhythms move together.',
      target: 'Both hearts moving in step',
      sensorNote: 'Two heart straps, or demo partner',
      steps: [
        'Connect a second heart strap, or turn on the demo partner.',
        'Breathe slowly together at the same pace and stay relaxed.',
        'Watch the link between the two hearts get stronger as you fall into step.'
      ]
    }
  },
  bioinfo_carrier: {
    title: 'Four Views of One Heartbeat',
    shortTitle: 'Four Heart Views',
    howTo: {
      summary: 'Shows four views of the same heartbeat side by side: its electrical spark, the chest tap, the pulse and the twist.',
      target: 'All four views moving together cleanly',
      steps: [
        'Check that each line looks clean and steady.',
        'Compare when the electrical spark happens versus when the chest moves.',
        'Breathe slowly and watch the four views line up more closely.'
      ],
      tips: ['If a line gets jumpy, sit still and make sure the strap is snug.']
    }
  },
  mcg_dipole: {
    title: 'Your Heart’s Magnetic Field',
    shortTitle: 'Heart Field',
    howTo: {
      summary: 'Shows the tiny magnetic field your heart makes with each beat, and how quickly it fades with distance.',
      target: 'A steady field shape',
      steps: [
        'Drag the 3D view to look at the field around the heart.',
        'Move the distance slider to see how fast the field gets weaker away from the chest.',
        'Compare normal breathing with slow, calm breathing.'
      ]
    }
  },
  space_weather: {
    title: 'Space Weather & You',
    shortTitle: 'Space Weather',
    howTo: {
      summary: 'Shows today’s activity from the Sun and Earth’s magnetic field next to how calm your heart is.',
      target: 'Compare quiet days with stormy days',
      steps: [
        'Check today’s space weather at the top: quiet or stormy.',
        'Compare it with how calm your heart is right now.',
        'Save snapshots on quiet and stormy days to see if you are sensitive to it.'
      ],
      tips: ['Refresh the feed if you leave the app open for hours.']
    }
  },
  prestimulus_lab: {
    title: 'Does Your Heart Sense What’s Coming?',
    shortTitle: 'Heart Hunch Test',
    howTo: {
      summary: 'A fair, hidden-picture test that checks whether your heart reacts a moment before you see a calm or exciting image.',
      target: 'Finish all 10 or 20 rounds without stopping',
      steps: [
        'Choose 10 or 20 rounds.',
        'Press Start and stay relaxed and still through every round.',
        'Wait until all rounds are done before reading the result.',
        'Save the results if you want to share them.'
      ],
      tips: ['Try not to move, talk or change your breathing during a round.']
    }
  },
  syntropy_wave: {
    title: 'Order vs. Disorder in Your Heartbeat',
    shortTitle: 'Order & Disorder',
    howTo: {
      summary: 'Shows whether your heartbeat pattern is healthily organized, too rigid or too random.',
      target: 'Balanced: not rigid, not random',
      steps: [
        'Wait a minute or so for enough heartbeats to collect.',
        'Watch where the wave sits between too rigid and too random.',
        'Breathe easily and see it move toward the balanced middle.'
      ]
    }
  },
  heart_dna: {
    title: 'Heart Rhythm Braid',
    shortTitle: 'Heart Braid',
    howTo: {
      summary: 'Turns the patterns in your heartbeat into a 3D braid that gets tighter and brighter when your rhythm is smooth.',
      target: 'A tight, bright braid',
      steps: [
        'Breathe slowly, about 6 breaths a minute.',
        'Watch the braid tighten and the match score rise.',
        'Drag the braid to spin it, or turn on sound to hear it.'
      ]
    }
  },

  // ── 03. CLINICAL ECG & HRV ────────────────────────────────────────────────
  ecg: {
    title: 'Live Heartbeat Trace',
    shortTitle: 'Heartbeat Trace',
    howTo: {
      summary: 'Shows the electrical signal of each heartbeat as a moving line, the same kind of trace a doctor’s monitor shows.',
      target: 'A flat, clean line with sharp spikes',
      steps: [
        'Check that the line is flat between beats with one tall spike per beat.',
        'Use freeze and zoom to look closely at a single beat.',
        'If the line is fuzzy or wanders, wet the strap and sit still.'
      ],
      tips: ['This is for exploring, not for medical diagnosis. See a doctor about any health worry.']
    }
  },
  pulse: {
    title: 'Your Pulse, Beat by Beat',
    shortTitle: 'Pulse',
    howTo: {
      summary: 'Shows your heart rate and how it speeds up when you breathe in and slows down when you breathe out.',
      target: 'Smooth, gentle waves',
      steps: [
        'Watch the line rise as you breathe in and fall as you breathe out.',
        'Aim for smooth, wide waves rather than jagged or flat ones.',
        'Try breathing slower and see the waves get bigger.'
      ]
    }
  },
  spectral: {
    title: 'Heart Rhythm Calm Meter',
    shortTitle: 'Calm Meter',
    howTo: {
      summary: 'Shows whether your heart rhythm has settled into one smooth, calm wave.',
      target: 'One tall, narrow peak',
      steps: [
        'Breathe steadily for about a minute so the chart can settle.',
        'Look for one tall peak to form in the middle zone.',
        'Make your breathing smoother and watch the calm score rise.'
      ]
    }
  },
  mayer: {
    title: 'Your Blood-Pressure Wave',
    shortTitle: 'Pressure Wave',
    howTo: {
      summary: 'Shows the slow natural wave in your blood pressure and when your breathing falls in step with it.',
      target: 'Breathing in step with the wave',
      steps: [
        'Breathe in for about 5 seconds and out for about 5 seconds.',
        'Watch the peak slide into the highlighted zone.',
        'Breathe a little slower or faster until the lock light turns green.'
      ]
    }
  },
  poincare: {
    title: 'Heartbeat Pattern Map',
    shortTitle: 'Beat Map',
    howTo: {
      summary: 'Places a dot for every pair of heartbeats, so you can see how flexible your rhythm is.',
      target: 'A wide, relaxed cloud of dots',
      steps: [
        'Let about 50 heartbeats collect into a cloud of dots.',
        'A wider cloud means your heart adjusts easily from beat to beat.',
        'A tight little clump suggests stress. Slow breathing usually opens it up.'
      ]
    }
  },
  vagal_dynamics: {
    title: 'Your Heart’s Calming Brake',
    shortTitle: 'Calming Brake',
    howTo: {
      summary:
        'Combines a Living Breath-Heart Orb, a labeled Exhale Drop goal bar (-12 goal), your 4-Breath Exhale Curve, and your live Calm Reserve.',
      target: 'Smooth Exhale Drop crossing the -12 goal marker',
      steps: [
        'Breathe with the orb: it warms and expands on inhale, then settles cool emerald-teal on exhale while showing your high-to-low heart swing.',
        'Watch the Exhale Drop bar beneath the orb cross the -12 goal marker as each out-breath dips into the calm floor.',
        'Pick Resonance, Deep Brake, or Steady in the bottom dock and tap Start to add a gentle progress rim around the orb.'
      ]
    }
  },
  vagal_age: {
    title: 'Your Heart’s Calm Age',
    shortTitle: 'Calm Age',
    howTo: {
      summary: 'Compares how relaxed your heart rhythm is with people your age to give a rough “calm age”.',
      target: 'Younger than your real age',
      steps: [
        'Enter your age if asked, then sit calmly and breathe normally for 1 to 2 minutes.',
        'Read your calm age and how you compare with others your age.',
        'Measure at the same time and position each day for a fair comparison.'
      ]
    }
  },
  polyvagal: {
    title: 'Your Nervous System Compass',
    shortTitle: 'Calm Compass',
    howTo: {
      summary: 'A compass that shows whether your body feels safe and calm, revved up, or shut down.',
      target: 'Needle resting in the calm, safe zone',
      steps: [
        'See where the needle points: calm, revved up or shut down.',
        'If revved up, try slow out-breaths or a soft hum.',
        'Notice how posture, thoughts and breathing move the needle.'
      ]
    }
  },
  vascular: {
    title: 'Pulse Travel Time',
    shortTitle: 'Pulse Travel',
    howTo: {
      summary: 'Uses your camera to see your pulse in your fingertip and measures how long each heartbeat takes to get there.',
      target: 'A clear pulse wave and a longer travel time',
      steps: [
        'Turn on the camera and rest a fingertip lightly over the lens.',
        'Wait for a clear, repeating pulse wave.',
        'A longer travel time usually means relaxed, flexible blood vessels.'
      ],
      tips: ['Don’t press hard on the lens. It squeezes the blood out and flattens the wave.']
    }
  },
  alternans: {
    title: 'Heartbeat Recovery Steadiness',
    shortTitle: 'Beat Steadiness',
    howTo: {
      summary: 'Checks whether the recovery part of each heartbeat stays the same size from one beat to the next.',
      target: 'Steady, matching beats',
      steps: [
        'Make sure the heartbeat trace is clean first.',
        'Sit still for about a minute so enough beats can be compared.',
        'Watch the steadiness reading while you breathe calmly.'
      ],
      tips: ['Moving or a loose strap can make beats look uneven. Check the trace first.']
    }
  },
  cardiopulmonary: {
    title: 'Breath & Heart Lock',
    shortTitle: 'Breath-Heart Lock',
    howTo: {
      summary: 'Shows how closely your heartbeat follows your breathing, drawn as a looping shape.',
      target: 'A clean, repeating loop',
      steps: [
        'Breathe at a steady, slow pace with smooth turns at the top and bottom.',
        'Watch the shape become a clean, repeating oval.',
        'See the lock score rise as heart and breath move together.'
      ]
    }
  },
  telemetry: {
    title: 'Sensor Connection Check',
    shortTitle: 'Sensor Check',
    howTo: {
      summary: 'Shows whether your heart strap is connected well: battery, signal and data flow.',
      target: 'Good signal, no dropouts',
      steps: [
        'Check that both heart and motion signals are flowing.',
        'Look at the signal quality before starting a session.',
        'If quality drops, wet the strap, tighten it, or move closer to the device.'
      ]
    }
  },

  // ── 04. NONLINEAR & PHASE ─────────────────────────────────────────────────
  lorenz: {
    title: '3D Heartbeat Pattern',
    shortTitle: '3D Pattern',
    howTo: {
      summary: 'Draws your heartbeats as a 3D path so you can see whether your rhythm is tangled or flowing.',
      target: 'A smooth, looping path',
      steps: [
        'Let about 40 heartbeats draw the path.',
        'Drag the 3D view to see if it is a tight knot or an open loop.',
        'Breathe slowly and watch the scribble fold into a smooth ring.'
      ]
    }
  },
  distribution: {
    title: 'Heartbeat Spread & Stress',
    shortTitle: 'Beat Spread',
    howTo: {
      summary: 'Shows how widely your heartbeat timing varies, and turns that into a simple stress reading.',
      target: 'A wide, gentle hill and low stress',
      steps: [
        'Look at the shape: a tall narrow spike means stress, a wide hill means calm.',
        'Breathe slowly and watch the hill get wider.',
        'Watch the stress reading drop as you recover.'
      ]
    }
  },
  recurrence: {
    title: 'Heartbeat Repeat Patterns',
    shortTitle: 'Repeat Patterns',
    howTo: {
      summary: 'A picture that lights up whenever your heart rhythm repeats a pattern it had before.',
      target: 'Clear diagonal stripes',
      steps: [
        'Watch the square picture fill in as beats arrive.',
        'Clean diagonal stripes mean a smooth, repeating rhythm. Dust means scattered.',
        'Big solid blocks mean the rhythm got stuck, which is not ideal either.'
      ]
    }
  },
  resilience: {
    title: 'How Adaptable Is Your Heart?',
    shortTitle: 'Adaptability',
    howTo: {
      summary: 'Checks how rich and flexible your heart rhythm is across short and longer stretches of time.',
      target: 'Rich patterns at every time scale',
      steps: [
        'Sit still for a few minutes. The score appears once enough clean beats are collected.',
        'Compare your line with the grey shuffled band. A real, healthy rhythm sits apart from it.',
        'Compare rest with focused work to see how your adaptability changes.'
      ]
    }
  },
  hysteresis: {
    title: 'How Fast You Bounce Back',
    shortTitle: 'Bounce Back',
    howTo: {
      summary: 'Shows how quickly your heart rate returns to calm after a deep breath or a small effort.',
      target: 'A small, tight loop',
      steps: [
        'Take one deep breath or do a small effort, then relax into slow breathing.',
        'Watch the loop go up as you activate and come back down as you recover.',
        'A smaller loop means you bounce back quickly.'
      ]
    }
  },
  lens: {
    title: 'Heartbeat Smoothness',
    shortTitle: 'Smoothness',
    howTo: {
      summary: 'Checks whether your heart speeds up and slows down smoothly or in a choppy way.',
      target: 'Low choppiness',
      steps: [
        'Watch the choppiness reading. Lower means smoother.',
        'If the reading is very high, check the strap fit first.',
        'Slow breathing through the nose usually makes it smoother.'
      ]
    }
  },
  strata: {
    title: 'Heartbeat Layers',
    shortTitle: 'Beat Layers',
    howTo: {
      summary: 'Splits your heartbeat signal into layers, from fast ripples to slow tides, so you can see each one on its own.',
      target: 'Calm middle layers, quiet fast layer',
      steps: [
        'Look at the stacked layers, fastest at the top and slowest at the bottom.',
        'Slow breathing should light up the middle layers smoothly.',
        'Use the layers to spot changes before they show in your heart rate.'
      ]
    }
  },
  neuro: {
    title: 'Brain Battery',
    shortTitle: 'Brain Battery',
    howTo: {
      summary: 'A battery gauge that shows how much calm mental energy you have in reserve.',
      target: 'A steady, well-charged battery',
      steps: [
        'Check the battery before and after focused work.',
        'Recharge with 2 to 3 minutes of calm, slow breathing.',
        'Watch the trend, not every small jump.'
      ]
    }
  },
  loop: {
    title: 'Heartbeat Loop Shape',
    shortTitle: 'Beat Loop',
    howTo: {
      summary: 'Draws each heartbeat as a loop, so you can see whether every beat has the same shape.',
      target: 'Loops that sit neatly on top of each other',
      steps: [
        'Watch each beat draw a big loop and a smaller one.',
        'Loops that overlap neatly mean steady beats and good strap contact.',
        'Freeze the view to compare single beats.'
      ]
    }
  },

  // ── 05. ACOUSTIC & SOMATIC ────────────────────────────────────────────────
  carrier: {
    title: 'Heartbeat Strength & Breathing',
    shortTitle: 'Beat Strength',
    howTo: {
      summary: 'Shows how the size of each heartbeat signal rises and falls with your breathing.',
      target: 'A smooth, gentle rise and fall',
      steps: [
        'Watch the slow wave rise and fall over your heartbeats.',
        'Breathe slower and deeper to make it smoother.',
        'Check the signal reading to make sure the strap is in good contact.'
      ]
    }
  },
  seismic: {
    title: 'Heart Valve Taps',
    shortTitle: 'Valve Taps',
    howTo: {
      summary: 'Picks up the tiny taps in your chest each time your heart valves close.',
      target: 'Two clear taps per heartbeat',
      steps: [
        'Sit still with the strap snug on your chest.',
        'Watch for two clear taps with every heartbeat.',
        'Try a short, gentle breath pause to make the taps stand out.'
      ]
    }
  },
  spark: {
    title: 'Spark to Squeeze Delay',
    shortTitle: 'Spark to Squeeze',
    howTo: {
      summary: 'Measures the short delay between your heart’s electrical spark and the moment it pushes blood out.',
      target: 'A longer, relaxed delay',
      steps: [
        'Make sure both the heart and motion signals are on.',
        'A shorter delay means your body is revved up. A longer one means it is resting.',
        'Breathe out slowly and watch the delay grow over a minute.'
      ]
    }
  },
  biomechanical: {
    title: 'Posture, Sway & Breathing',
    shortTitle: 'Posture & Sway',
    howTo: {
      summary: 'Shows how you are sitting, how much you sway and how your chest moves when you breathe.',
      target: 'Upright, still and breathing smoothly',
      steps: [
        'Sit comfortably and set your upright position as the center.',
        'Relax your neck and shoulders and watch the sway settle.',
        'Follow the breathing line to check your breaths are smooth.'
      ]
    }
  },
  sonic: {
    title: 'Hum & Voice Mirror',
    shortTitle: 'Hum Mirror',
    howTo: {
      summary: 'Listens to your hum or voice and shows how steady and clear it is.',
      target: 'A steady, clear hum',
      steps: [
        'Turn on the microphone in a quiet room.',
        'Breathe in gently and hum a relaxed, low “mmm” on a long out-breath.',
        'Watch the readings get steadier as your voice relaxes.'
      ],
      tips: ['Use headphones if sound is on, so the microphone doesn’t hear the speakers.']
    }
  },
  resonance: {
    title: 'Find Your Best Breathing Pace',
    shortTitle: 'Best Breath Pace',
    howTo: {
      summary: 'Tries a few slow breathing paces one after another to find the one your heart likes best.',
      target: 'Find your best pace',
      steps: [
        'Press Start and breathe along with each pace.',
        'Stay seated and relaxed the same way for every pace.',
        'At the end, note your best pace and use it in the Breathing Guide.'
      ]
    }
  },
  tuner: {
    title: 'Earth & Planet Sound Bath',
    shortTitle: 'Sound Bath',
    howTo: {
      summary: 'Plays a calm sound tuned to Earth and planet rhythms that follows your heartbeat.',
      target: 'Eyes closed, settled breathing',
      steps: [
        'Put on headphones and choose a sound.',
        'Press play to start.',
        'Adjust the volume, then close your eyes and let your breathing settle.'
      ]
    }
  },
  harmonics: {
    title: 'Your Heartbeat as Music',
    shortTitle: 'Heart Music',
    howTo: {
      summary: 'Turns the timing between your heartbeats into musical notes, which sound sweeter when your rhythm is smooth.',
      target: 'Sweet, pleasant chords',
      steps: [
        'Watch your heartbeats turn into musical notes.',
        'Turn on sound to hear them.',
        'Breathe smoothly and hear clashing notes turn into pleasant chords.'
      ]
    }
  },
  diagnostics: {
    title: 'Behind the Scenes',
    shortTitle: 'Behind the Scenes',
    howTo: {
      summary: 'Shows every number the app is working out in the background. You don’t need it for practice.',
      target: 'Only for checking or saving data',
      steps: [
        'Open it when you want to check a number or save your data.',
        'Tap the info icon to look up any word you don’t know.',
        'Keep it closed during calm practice.'
      ]
    }
  }
};

export function getModuleIntuitiveCopy(moduleId: string | null | undefined): ModuleIntuitiveCopy | undefined {
  return moduleId ? MODULE_INTUITIVE_COPY[moduleId] : undefined;
}
