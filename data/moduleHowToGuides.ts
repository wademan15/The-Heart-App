import { MODULE_MAP, type ModuleChapter } from '../config/moduleCatalog';

const CHAPTER_FALLBACK_ACCENT: Record<ModuleChapter, string> = {
  SANCTUARY: '#a78bfa',
  FRONTIER: '#22d3ee',
  CLINICAL: '#10b981',
  NONLINEAR: '#f59e0b',
  SOMATIC: '#fb7185'
};

export interface HowToShortcut {
  key: string;
  action: string;
}

export interface ModuleHowToGuide {
  /** One-sentence plain-language overview of what this instrument measures or trains. */
  summary: string;
  /** Target zone or ideal session goal displayed as a concise badge. */
  target: string;
  /** 2–4 concise, action-oriented steps ("Do this, watch that"). */
  steps: string[];
  /** Optional practical tips or safety notes. */
  tips?: string[];
  /** Optional keyboard shortcuts, gestures, or primary interaction hints. */
  shortcuts?: HowToShortcut[];
  /** Optional hardware / simulator signal requirement label. */
  sensorNote?: string;
  /** Accent hex color for step badges and highlights. */
  accentColor?: string;
  /** Marks instruments designed for eyes-closed audio/sensory practice. */
  eyesClosedReady?: boolean;
}

/**
 * Curated, practical "How to Use" quick-start guides for all 44 instruments.
 * Every module also inherits its ModuleInfo record and can pass a per-module
 * `howToUse` override prop to `ModuleWrapper`.
 */
export const MODULE_HOW_TO_GUIDES: Record<string, ModuleHowToGuide> = {
  // ── 01. EYES-CLOSED SANCTUARY ─────────────────────────────────────────────
  bentov_wave: {
    summary:
      'Measures your thoracic 6.5–7.8 Hz aortic standing-wave resonance during a calm breath-pause protocol, paired with a live standing-wave scope, 3D LV vortex, and smooth binaural audio lock.',
    target: 'Effortless 10–20 s Pause · ~3× Amplitude Gain · High Q',
    sensorNote: 'Polar H10 200 Hz ACC · Full Simulator Support',
    eyesClosedReady: true,
    accentColor: '#f59e0b',
    steps: [
      'Sit still with an upright spine. Choose your preferred Exhale-Pause cap (10–20 s) and Carrier Base (136.1 / 216 / 256 Hz) if using headphones.',
      'Press "Start 3-Stage" (or toggle "Audio" in the header for Binaural Lock) and follow the spoken cues: 15 s Baseline → gentle Exhale-Pause → 25 s Calm Shallow Sustain.',
      'Watch the filtered 6.5–7.8 Hz standing-wave oscilloscope tighten into a clean sine wave as the spectrum peak rises near ~7 Hz and Resonator Q increases.',
      'After the protocol completes, review your settled Gain & Rest Pts/s summary and optionally save the peak directly to Coherence Memory.'
    ],
    tips: [
      'Never strain or force a breath hold—press Spacebar or "Release Early" the moment you feel any urge to breathe.',
      'Keep your torso still so skeletal motion does not mask the milligravity aortic recoil.'
    ],
    shortcuts: [
      { key: 'Space', action: 'End exhale-pause early & enter Sustain' },
      { key: 'Drag 3D', action: 'Orbit LV vortex & aortic bifurcation' },
      { key: 'Audio', action: 'Toggle live binaural beat lock' }
    ]
  },

  time_dilation: {
    summary:
      'Tests whether deep meditative coherence shifts your subjective sense of time using blind 15 s, 30 s, or 60 s eyes-closed interval estimation trials (or 10 s Analog watch-hand laps).',
    target: 'Blind Eyes-Closed Trials · Compare Calm vs. Baseline',
    sensorNote: 'HRV + ACC Stream · Keyboard / Tap Input',
    eyesClosedReady: true,
    accentColor: '#a855f7',
    steps: [
      'Select a target interval (15 s, 30 s, or 60 s) and close your eyes once you press "Start Test".',
      'Do not count seconds mentally—rest in open bodily awareness until the target duration feels complete.',
      'Press Spacebar (or tap the button) to end the trial and log the elapsed clock time alongside your live HRV coherence and ~7 Hz standing-wave state.',
      'Run 3–5 trials across baseline and deep breath states to compare your subjective dilation ratio and ψ-angle trend.'
    ],
    tips: [
      'Enable header Audio or Voice cues so you hear the start chime without looking at the screen.'
    ],
    shortcuts: [
      { key: 'Space', action: 'Mark end of subjective time interval' }
    ]
  },

  interoception_lab: {
    summary:
      'Calibrates how accurately you feel your own heartbeat inside your chest using Schandry heartbeat counting and Whitehead R-peak tone discrimination.',
    target: 'Schandry IAcc > 75% · Whitehead d′ > 1.0',
    sensorNote: 'Polar H10 ECG / RR Stream · Simulator Ready',
    eyesClosedReady: true,
    accentColor: '#ec4899',
    steps: [
      'Choose a mode: "Schandry Counting" (count silently felt heartbeats over a blind window) or "Whitehead Sync" (judge whether 8 R-peak tones are synchronous or delayed).',
      'Keep your hands off your pulse and rest attention silently on your chest or throat.',
      'Press Start, close your eyes on the start chime, and submit your beat count or synchronous/delayed judgment when prompted.',
      'Repeat across 3+ windows to track your Interoceptive Accuracy (IAcc) and perceptual sensitivity (d′).'
    ],
    tips: [
      'Sit quietly and loosen tight clothing around the chest; avoid estimating beats from memory of your usual heart rate.'
    ],
    shortcuts: [
      { key: 'Audio', action: 'Enable spoken prompts & R-peak chimes' }
    ]
  },

  zeropoint: {
    summary:
      'Tracks diastolic mechanical stillness between heartbeats—highlighting the quiet isoelectric rest window when cardiac muscle and torso motion reach near-zero velocity.',
    target: 'High Stillness Index · Low Mechanical Noise',
    sensorNote: 'Polar H10 ECG + ACC · Simulator Ready',
    eyesClosedReady: true,
    accentColor: '#38bdf8',
    steps: [
      'Relax your shoulders, jaw, and pelvic floor while breathing gently so your heart rate settles into a calm rhythm.',
      'Watch the diastolic rest window expand between beats and note the Zero-Point stillness readout climb.',
      'Toggle Audio Mode in the header if you want eyes-closed acoustic feedback that softens as mechanical stillness deepens.'
    ],
    tips: [
      'Longer, unhurried exhalations widen diastole and lengthen the quiet pause between beats.'
    ]
  },

  pacer: {
    summary:
      'Guides resonant slow breathing with custom breath-block timing or Golden Ratio (φ) exhale pacing to synchronize heart rate with the 0.10 Hz baroreflex loop.',
    target: 'Smooth 4.5–6.5 BPM Cadence · Phase Lock',
    sensorNote: 'Optional HRV Sensor for Live Sync',
    eyesClosedReady: true,
    accentColor: '#06b6d4',
    steps: [
      'Pick a preset cadence (e.g., 5.5 BPM Resonant, Box, or Golden Ratio φ) or drag the breath timeline blocks to sculpt your own inhale/hold/exhale pattern.',
      'Press Play and breathe smoothly through your nose following the rising and falling visual guide.',
      'Turn on the header Audio button for eyes-closed harmonic breath cues and gentle phase transition chimes.'
    ],
    tips: [
      'Keep inhales effortless (70–80% capacity) rather than gasping—smoothness matters more than volume.'
    ],
    shortcuts: [
      { key: 'Audio', action: 'Play breath-synced harmonic guidance' }
    ]
  },

  coherence_memory: {
    summary:
      'Saves session snapshots locally to compute your personal circadian baselines, z-scores, and multi-day coherence progress.',
    target: 'Log 3+ Sessions Across Different Times of Day',
    sensorNote: 'Local Browser Storage · JSON Export',
    eyesClosedReady: true,
    accentColor: '#10b981',
    steps: [
      'Run a breath, meditation, or baseline session for at least 1–2 minutes until your live HRV metrics stabilize.',
      'Click "Log Snapshot" (or save directly from the Bentov Lab summary) to archive your coherence, RMSSD, and circadian timestamp.',
      'Review your personal z-score trend and time-of-day baseline comparisons as sessions accumulate.',
      'Use JSON Export anytime to back up your local session history.'
    ],
    tips: [
      'Logging at consistent morning and evening times builds a much sharper personal baseline.'
    ]
  },

  // ── 02. FRONTIER BIOPHYSICS ───────────────────────────────────────────────
  hvmb_heart: {
    summary:
      'Visualizes Torrent-Guasp’s 3D Helical Ventricular Myocardial Band (HVMB) wringing and untwisting in real time with your heartbeat and vagal coherence.',
    target: 'Phase-Conjugate Torsion Flow (> 72%)',
    sensorNote: 'Live ECG / RR Stream · WebGL 3D',
    accentColor: '#f43f5e',
    steps: [
      'Drag the 3D viewport to inspect the ascending and descending helical myocardial loops from any angle.',
      'Switch between anatomical / torsion views or lens controls to see systolic wringing versus diastolic untwisting.',
      'Shift into slow ~6 BPM coherent breathing and watch the helical phase-conjugation flow score climb above 72%.'
    ],
    shortcuts: [
      { key: 'Drag 3D', action: 'Orbit 3D helical heart model' },
      { key: 'Scroll', action: 'Zoom in/out on apex & vortex' }
    ]
  },

  dyadic_sync: {
    summary:
      'Measures real-time heart-rate phase locking (PLV) and autonomic coupling between two people—with two sensors in one room, a partner far away on their own device, or a simulated dyad.',
    target: 'Phase Locking Value (PLV) > 0.70',
    sensorNote: 'Primary Sensor + Partner BLE / Remote Partner / Simulated Dyad',
    eyesClosedReady: true,
    accentColor: '#ec4899',
    steps: [
      'Connect a second Polar sensor, or use the built-in partner simulator to test the coupling field.',
      'For a partner far away, tap Invite Remote Partner and send the link. Beats travel directly between the two devices, and lead/lag appears once their clocks are matched.',
      'Align both participants on a shared slow breathing rhythm (~5.5–6 BPM) and maintain relaxed posture.',
      'Watch the dual-torus 3D field bridge brighten as Phase Locking Value (PLV) rises past 0.70.',
      'Enable Audio Mode to hear dyadic harmonic consonance lock in as both heart rhythms synchronize.'
    ],
    shortcuts: [
      { key: 'Drag 3D', action: 'Orbit dual-heart interference field' },
      { key: 'Audio', action: 'Hear dyadic consonance audio' }
    ]
  },

  bioinfo_carrier: {
    summary:
      'Displays all four physiological signal channels (ECG, SCG/ACC, PPG/Pulse, and Torsion envelope) side by side to measure cross-channel carrier coherence and SNR.',
    target: 'Carrier Coherence > 70% · Positive SNR (dB)',
    sensorNote: 'Multi-Channel ECG + ACC + RR Stream',
    accentColor: '#06b6d4',
    steps: [
      'Confirm that all active channels show crisp, low-artifact traces in the synchronized 4-channel oscilloscope.',
      'Switch window or channel lens options to compare electrical timing (ECG) against mechanical recoil (SCG).',
      'Use slow coherent breathing to align envelope modulation across channels and lift the carrier SNR.'
    ],
    tips: [
      'If SCG noise spikes, sit still and make sure the chest strap sits snugly below the sternum.'
    ]
  },

  mcg_dipole: {
    summary:
      'Simulates the 3D cardio-magnetic dipole field and vector potential geometry generated by your live cardiac electrical axis and instantaneous R-wave amplitude.',
    target: 'Clean Dipole Geometry · Stable Field Axis',
    sensorNote: 'Live ECG / Heart Rate · WebGL 3D',
    accentColor: '#38bdf8',
    steps: [
      'Drag the 3D scene to inspect the toroidal magnetic flux lines and dipole orientation around the heart.',
      'Use the layer and distance/probe controls to explore how field strength falls off with distance from the chest.',
      'Compare resting vs. coherent breathing states to watch rhythmic modulation of the cardiac field.'
    ],
    shortcuts: [
      { key: 'Drag 3D', action: 'Orbit magnetic dipole torus' },
      { key: 'Scroll', action: 'Adjust camera distance' }
    ]
  },

  space_weather: {
    summary:
      'Couples live NOAA geomagnetic telemetry (Kp index, solar wind speed, IMF Bz) with your autonomic HRV state to track physiological resilience across quiet and storm conditions.',
    target: 'Track HRV Stability Across Quiet & Storm Kp',
    sensorNote: 'Live NOAA Feed (Auto-Fallback Offline)',
    accentColor: '#8b5cf6',
    steps: [
      'Check the current planetary Kp index, solar wind speed, and IMF Bz polarity at the top of the panel.',
      'Compare your live HRV coherence and vagal tone against the current geomagnetic activity tier.',
      'Log periodic snapshots during both quiet (Kp ≤ 2) and active/storm (Kp ≥ 4) days to spot personal sensitivity.'
    ],
    tips: [
      'Refresh feed manually if you leave the observatory open for several hours.'
    ]
  },

  prestimulus_lab: {
    summary:
      'Runs blinded Calm vs. Arousing pre-stimulus trials (independent crypto coin flip at reveal) with beat-accurate ΔHR, Welch t / Cohen\'s d / permutation statistics, and a point-process next-beat forecaster scored against a naive guess.',
    target: '10, 20 or 30 Sealed Trials per Session',
    sensorNote: 'Live RR Stream (chest strap / ECG)',
    accentColor: '#f59e0b',
    steps: [
      'Connect your heart sensor, then pick the planned trial count (10/20/30) and baseline length (6/8/10 s). Keep Sealed on.',
      'Optionally turn on Sounds (off by default) for eyes-closed runs; the header speaker icon mutes in one click.',
      'Press "Start Protocol" and stay still through Baseline → 5 s blind window → 3 s reveal → jittered cooldown.',
      'Results unseal when all planned trials finish. Compare the Calm vs. Arousing average curve, d with its CI, and the permutation p.',
      'Cumulative Evidence pools every completed, sealed session. Save Record moves the whole ledger to another device.',
      'Field mode: lock an aim (Up/Down) and 5/10/20 min, then test coherence against a 200 bit/s random stream with an exact fair-bit null.'
    ],
    tips: [
      'Avoid moving, talking, or sudden breaths mid-trial; trials with poor beat coverage are excluded automatically.',
      'Every started session stays in the ledger. Aborted and unsealed ones are counted but never pooled.'
    ]
  },

  syntropy_wave: {
    summary:
      'Contrasts entropic disorder against syntropic (negentropic) fractal order using DFA α1 scaling and time-irreversibility metrics (Porta & Guzik indices).',
    target: 'Syntropic Attractor · DFA α1 ≈ 1.0 · Net > +10',
    sensorNote: 'Continuous RR Interval Stream (≥ 60 beats)',
    accentColor: '#10b981',
    steps: [
      'Allow 60–90 seconds of clean heartbeats to accumulate so DFA α1 and entropy estimates settle.',
      'Observe the balance between pink-noise fractal resilience (α1 ≈ 1.0) and rigid or erratic dynamics.',
      'Practice effortless, unforced breathing and watch the net syntropy wave shift smoothly into positive territory.'
    ]
  },

  heart_dna: {
    summary:
      'Maps your live cardiac harmonic spectrum and golden-ratio (φ) cepstral peaks onto an interactive 3D double-helix braid visualizer.',
    target: '0.100 Hz Fundamental + Coupling > 65%',
    sensorNote: 'Live HRV / Spectral Stream · WebGL 3D',
    accentColor: '#a855f7',
    steps: [
      'Breathe near 0.10 Hz (~6 breaths/min) to generate crisp harmonic overtones in your heart-rate spectrum.',
      'Watch the harmonic coupling score and golden-ratio alignment brighten and tighten the 3D helix braid.',
      'Orbit the 3D braid or toggle Audio Mode to hear the harmonic interval cascade.'
    ],
    shortcuts: [
      { key: 'Drag 3D', action: 'Orbit 3D harmonic helix braid' },
      { key: 'Audio', action: 'Sonify live harmonic coupling' }
    ]
  },

  // ── 03. CLINICAL ECG & HRV ────────────────────────────────────────────────
  ecg: {
    summary:
      'Renders a live 130 Hz Lead-I electrocardiogram oscilloscope so you can inspect P-QRS-T morphology, R-peak detection markers, and strap contact quality.',
    target: 'Crisp Baseline · Clean P-QRS-T Complexes',
    sensorNote: 'Polar H10 130 Hz ECG · Simulator Ready',
    accentColor: '#22c55e',
    steps: [
      'Check that the heartbeat trace has a flat baseline with sharp, upright R-peaks and clean T-waves.',
      'Use the timebase / gain / freeze controls to inspect individual P-QRS-T complexes closely.',
      'If you see baseline wander or jagged 50/60 Hz noise, moisten the Polar H10 strap electrodes and sit still.'
    ],
    tips: [
      'For diagnostic medical concerns, always consult a clinician—this display is a research & biofeedback instrument.'
    ]
  },

  pulse: {
    summary:
      'Displays instantaneous heart rate (BPM) and the rolling beat-to-beat RR tachogram so you can see respiratory sinus arrhythmia (RSA) waves immediately.',
    target: 'Smooth Sinusoidal RSA Wave · Calm Resting BPM',
    sensorNote: 'Any Heart Rate / RR Stream · Simulator Ready',
    accentColor: '#f43f5e',
    steps: [
      'Watch the rolling tachogram climb on each inhale and drop smoothly on each exhale.',
      'Aim for smooth, wide, symmetrical waves rather than jagged or flat-line intervals.',
      'Compare average BPM and peak-to-trough swing as you adjust your breathing pace.'
    ]
  },

  spectral: {
    summary:
      'Breaks heart-rate variability into VLF, LF (0.04–0.15 Hz), and HF (0.15–0.40 Hz) Welch power bands to measure spectral coherence and resonant peak concentration.',
    target: 'Coherence > 50% · Narrow Peak near 0.10 Hz',
    sensorNote: 'Rolling RR Buffer (Best after 60+ s)',
    accentColor: '#06b6d4',
    steps: [
      'Wait ~45–60 seconds of steady breathing for the Welch power spectral density curve to stabilize.',
      'Look for energy consolidating into a single sharp spike near 0.08–0.12 Hz (the LF baroreflex corridor).',
      'Track Coherence % and LF/HF ratio as you fine-tune breath smoothness.'
    ]
  },

  mayer: {
    summary:
      'Isolates the ~0.10 Hz arterial blood-pressure Mayer wave to show when your breathing locks in phase with the baroreflex loop.',
    target: 'Dominant Peak at 0.08–0.12 Hz · Lock > 70%',
    sensorNote: 'Live RR Stream · Best after 60 s Steady Breath',
    accentColor: '#fbbf24',
    steps: [
      'Start a gentle 10-second breath cycle (~5 s inhale, ~5 s exhale, 6 breaths/min).',
      'Watch the dominant spectral peak slide into the highlighted 0.10 Hz Mayer corridor.',
      'Adjust your breath slightly slower (5.5 BPM) or faster (6.5 BPM) until the Baroreflex Lock indicator says Locked.'
    ]
  },

  poincare: {
    summary:
      'Plots each heartbeat interval RR(n) against the next RR(n+1) to visualize short-term vagal tone (SD1 width) versus long-term variability (SD2 length).',
    target: 'Balanced Torpedo / Fan Cloud · Healthy SD1',
    sensorNote: 'Continuous RR Stream (50+ Beats)',
    accentColor: '#38bdf8',
    steps: [
      'Watch the scatter points form an ellipse along the diagonal line of identity.',
      'Focus on SD1 (crosswise width) for beat-to-beat parasympathetic vagal reactivity and SD2 (length) for total rhythmic range.',
      'A tight dot indicates stress or rigidity; a wide comet/fan indicates supple autonomic flexibility.'
    ]
  },

  vagal_dynamics: {
    summary:
      'Pairs live Bauer PRSA Deceleration/Acceleration Capacity curves with a continuous beat-to-beat RR/BPM tachogram, RMSSD, and Kiviniemi V_index saturation handling.',
    target: 'Clear PRSA DC separation · Strong RSA deceleration',
    sensorNote: 'Continuous RR Interval Stream',
    accentColor: '#10b981',
    steps: [
      'Inspect Bauer PRSA DC (solid) vs AC (dashed) side-by-side with the beat-to-beat RR/BPM tachogram and per-breath deceleration drops.',
      'Toggle Pacer or start a timed 1m/2m/5m protocol in the bottom dock to overlay unified exhale corridors onto live RSA cycles.',
      'Compare RMSSD against Kiviniemi V_index when high tonic vagal saturation compresses beat-to-beat differences.'
    ]
  },

  vagal_age: {
    summary:
      'Compares your resting RMSSD and autonomic variability against age-stratified population norms to estimate functional vagal bio-age.',
    target: 'Rejuvenation Zone (Above Age Median)',
    sensorNote: 'Resting Seated Baseline (≥ 2 min)',
    accentColor: '#10b981',
    steps: [
      'Set your chronological age if prompted, then sit calmly with normal resting breathing for 1–2 minutes.',
      'Read your estimated Autonomic Bio-Age and percentile position against the reference curve.',
      'Measure under consistent resting conditions (e.g., morning seated) rather than mid-exercise for fair trends.'
    ]
  },

  polyvagal: {
    summary:
      'Maps your real-time autonomic state across Ventral Vagal (safe & social), Play (energized but safe), Sympathetic (mobilized), and Dorsal Vagal (freeze/conserve) zones.',
    target: 'Settled Ventral Vagal Quadrant',
    sensorNote: 'Live HR + HRV Stream',
    accentColor: '#06b6d4',
    steps: [
      'Sit still and tap Capture baseline (60s) once to build your personal map, or use the age-norm thresholds.',
      'Watch where the dot sits: Ventral (top-left), Play (top-right), Sympathetic (bottom-right), or Dorsal (bottom-left).',
      'If mobilized (high HR, low HRV), use slow exhales or soft humming to glide the dot back toward Ventral. Track your bounce-back time.'
    ]
  },

  vascular: {
    summary:
      'Uses your webcam optical photoplethysmography (PPG) alongside ECG to estimate Pulse Transit Time (PTT) and peripheral arterial elasticity.',
    target: 'Longer Elastic PTT Gap (> 200 ms) · Clean PPG Wave',
    sensorNote: 'Webcam / Camera PPG + ECG Sensor',
    accentColor: '#f43f5e',
    steps: [
      'Enable the optical camera gate and hold a fingertip gently over the lens (or position your face in steady, bright lighting).',
      'Wait for the finger pulse wave (PPG) to stabilize with clear systolic peaks.',
      'Compare the ECG R-peak to optical pulse arrival delay (PTT)—longer transit time generally reflects more relaxed, elastic vessels.'
    ],
    tips: [
      'Avoid pressing too hard on the camera lens, which blanches capillary blood flow and flattens the PPG wave.'
    ]
  },

  alternans: {
    summary:
      'Monitors microvolt beat-to-beat T-wave amplitude alternation (TWA) on the 130 Hz ECG as a research metric of ventricular repolarization stability.',
    target: 'Stable Low Alternans (< 5 µV) · Clean ECG',
    sensorNote: 'Polar H10 130 Hz ECG Required',
    accentColor: '#f59e0b',
    steps: [
      'Ensure a clean, artifact-free 130 Hz ECG trace before reading microvolt alternans values.',
      'Sit still for at least 32–64 consecutive beats so even/odd T-wave templates average accurately.',
      'Track the microvolt readout while keeping breathing calm and motion minimal.'
    ],
    tips: [
      'Motion or loose strap contact inflates apparent microvolt alternans—always verify ECG quality first.'
    ]
  },

  cardiopulmonary: {
    summary:
      'Measures Cardiopulmonary Coupling (CPC) between respiration and heart rate, plotting a live Lissajous phase orbit to show breath-heart phase lock.',
    target: 'CPC > 65% · Clean Elliptical Phase Orbit',
    sensorNote: 'ECG / RR + ACC Derived Respiration',
    accentColor: '#8b5cf6',
    steps: [
      'Breathe rhythmically at a steady cadence (5–7 breaths/min) with smooth transitions at the top and bottom of each breath.',
      'Watch the phase orbit round out into a clean, repeatable ellipse rather than a tangled scribble.',
      'Monitor CPC % rising above 65% as respiratory sinus arrhythmia locks tightly to thoracic motion.'
    ]
  },

  telemetry: {
    summary:
      'Reports live Polar H10 Bluetooth GATT/PMD connection health, battery level, sampling rates (130 Hz ECG / 200 Hz ACC), and signal quality index (SQI).',
    target: 'SQI > 90% · Stable Packet Rate · Batt > 20%',
    sensorNote: 'Polar H10 BLE / Simulator Telemetry',
    accentColor: '#38bdf8',
    steps: [
      'Verify that ECG (130 Hz) and ACC (200 Hz) streams are active with zero packet stalls.',
      'Watch the Signal Quality Index (SQI) and artifact rejection counter before starting precision labs.',
      'If SQI drops, wet the electrode strap, tighten fit snugly, or reduce Bluetooth interference.'
    ]
  },

  diagnostics: {
    summary:
      'Exposes the raw real-time DSP telemetry matrix, worker latencies, and every underlying physiological variable for power-user inspection and troubleshooting.',
    target: 'Zero Dropped Frames · Clean Metric Pipeline',
    sensorNote: 'All Active Engine Streams',
    accentColor: '#94a3b8',
    steps: [
      'Use the diagnostic tables and spectrogram to audit raw RR intervals, frequency bands, and nonlinear indices directly.',
      'Click the Info (i) icon to open the searchable Glossary & Equation Reference covering every metric in the observatory.',
      'Keep this module minimized during meditative sessions and expand it whenever calibrating sensors or debugging signal artifacts.'
    ]
  },

  // ── 04. NONLINEAR & PHASE DYNAMICS ────────────────────────────────────────
  lorenz: {
    summary:
      'Plots each heartbeat interval against the ones that follow it (RR[n], RR[n+τ], RR[n+2τ]) so the shape of your rhythm becomes visible, then measures how loop-like or cloud-like that shape is.',
    target: 'A clean loop during slow, even breathing',
    sensorNote: 'Continuous RR Stream · 64+ beats · WebGL 3D',
    accentColor: '#06b6d4',
    steps: [
      'Sit still for about a minute. The readouts start once 64 heartbeats have been collected.',
      'Breathe slowly and evenly, around six breaths a minute, and watch the cloud draw itself into a loop.',
      'Tap Freeze baseline before you change your breathing, then compare the live shape against the faint ghost.',
      'Switch to the flat RRₙ × RRₙ₊τ view to read the intervals in milliseconds.'
    ],
    tips: [
      'The picture only moves when a new beat arrives, and the state label waits a few seconds before it changes.',
      'Hidden order "Yes" means the rhythm is more predictable than filtered noise. A steady breathing rhythm counts; it is not proof of chaos.'
    ],
    shortcuts: [
      { key: 'Drag 3D', action: 'Rotate the phase portrait' },
      { key: 'Scroll', action: 'Zoom' }
    ]
  },

  distribution: {
    summary:
      'Charts the RR-interval histogram alongside Baevsky’s Stress Index (SI), Triangular Index (HTI), TINN, skewness, and kurtosis.',
    target: 'Baevsky SI < 150 · HTI > 15 · Broad Bell Curve',
    sensorNote: 'Continuous RR Stream (60+ Beats)',
    accentColor: '#f59e0b',
    steps: [
      'Inspect the histogram width: a narrow tall spike means high sympathetic tone (high Baevsky SI), while a wide bell reflects calm adaptability.',
      'Track HTI and TINN rising as your breath deepens and heart-rate intervals explore a wider healthy range.',
      'Watch Baevsky Stress Index drop below 150 as recovery engages.'
    ]
  },

  recurrence: {
    summary:
      'Builds a 2D Recurrence Quantification Analysis (RQA) plot showing when your cardiac trajectory revisits similar dynamical states.',
    target: 'Structured Diagonal Lines · Balanced Determinism',
    sensorNote: 'Rolling RR Buffer (map at 39 beats, state label at ~100)',
    accentColor: '#14b8a6',
    steps: [
      'Sit still. The map appears after about 39 beats and refreshes calmly every 5 seconds; the state label follows at about 100 beats.',
      'Look for long diagonal stripes during slow, even breathing. Read "DET vs surrogate" rather than raw DET: raw DET is near 90% even for random beats, so only the distance above the shuffled copies shows real order.',
      'Solid blocks (high Laminarity, long Trapping Time) mean the rhythm is lingering or drifting instead of cycling.',
      'Hover or tap any cell to compare two moments. Open Settings to change embedding, threshold mode, Theiler window or line minimums; "Kubios defaults" restores the standard.'
    ]
  },

  resilience: {
    summary:
      'Evaluates Multiscale Sample Entropy (MSE) across fast and slow time scales to distinguish rich, adaptable biological complexity from rigidity or random noise.',
    target: 'Complexity Index (CI) > 5.0 With Real Structure (Not Noise)',
    sensorNote: 'Continuous RR Stream (5–8 min for All 5 Scales)',
    accentColor: '#10b981',
    steps: [
      'Sit still for several minutes. The score appears only once all five scales have enough clean beats (up to 500); scales still short on data show n/a, not zero.',
      'Compare your curve with the grey shuffled-beats band: a real rhythm sits below it at τ1 and falls more slowly across scales.',
      'Read the Complexity Index curve: healthy resilient systems maintain rich entropy across both short and longer scales.',
      'Use this panel to compare baseline adaptability over multi-minute rest vs. focused work.'
    ]
  },

  hysteresis: {
    summary:
      'Plots the autonomic recovery hysteresis loop to show how elastically your heart rate returns to baseline after an inhale peak or mild stressor.',
    target: 'Tight, Elastic Recovery Loop',
    sensorNote: 'Continuous HR / HRV Stream',
    accentColor: '#38bdf8',
    steps: [
      'Take a deliberate deep breath or brief mild effort, then relax completely into slow breathing.',
      'Watch the loop trace upward during activation and curve back down during recovery.',
      'A narrower enclosed loop area indicates rapid, elastic vagal recovery with minimal lag.'
    ]
  },

  lens: {
    summary:
      'Measures Heart Rate Fragmentation (PIP / PAS) to distinguish smooth, genuine vagal modulation from choppy beat-to-beat inflection artifacts.',
    target: 'Low Fragmentation · Smooth Inflection Runs',
    sensorNote: 'Continuous RR Interval Stream',
    accentColor: '#a855f7',
    steps: [
      'Watch the fragmentation percentage (PIP/PAS): lower percentages mean heart-rate accelerations and decelerations flow smoothly over multiple beats.',
      'If RMSSD looks high but fragmentation is also very high, check strap fit or ectopic beats—true vagal tone is smooth, not jagged.',
      'Slow nasal breathing typically lowers fragmentation and clarifies the lens.'
    ]
  },

  strata: {
    summary:
      'Splits the last ~4 s of raw ECG into wavelet layers (Surface/EMG, QRS core, QRS–T slope, slow baseline) so you can see how cleanly your heartbeat stands out above muscle and motion noise.',
    target: 'Strong QRS Core + Quiet Surface Layer',
    sensorNote: 'Raw ECG (Polar H10 130 Hz or simulator)',
    accentColor: '#3b82f6',
    steps: [
      'Start in Strata Stack: the 60 s trend shows each layer’s share of signal energy, updated gently once per second.',
      'If the Surface layer grows, relax your shoulders, jaw and chest; if the slow baseline layer dominates, sit still and snug the strap.',
      'Switch to Scalogram and tap a layer to isolate it and see that layer rebuilt on top of the ECG window.'
    ]
  },

  neuro: {
    summary:
      'Estimates Neuro-Cardiac Capacitance—an integrated gauge of cognitive autonomic reserve combining vagal tone, coherence stability, and stress load.',
    target: 'High Charge / Thick Capacitance Reserve',
    sensorNote: 'Live HRV + Coherence Stream',
    accentColor: '#06b6d4',
    steps: [
      'Check the capacitance gauge before and after focused cognitive tasks to see how much autonomic reserve you hold.',
      'Use 2–3 minutes of calm coherent breathing to recharge the gauge when cognitive load is high.',
      'Track stability rather than chasing single-second jumps.'
    ]
  },

  loop: {
    summary:
      'Constructs a Vectorcardiogram (VCG) phase loop from your live ECG signal and its time derivative (V vs. dV/dt) to visualize electrical depolarization geometry.',
    target: 'Consistent, Smooth Overlapping QRS & T Loops',
    sensorNote: 'Polar H10 130 Hz ECG · Simulator Ready',
    accentColor: '#22c55e',
    steps: [
      'Watch each heartbeat carve a crisp outer QRS loop and smaller inner T-wave loop.',
      'Look for beat-to-beat loop consistency—clean overlapping orbits confirm steady electrode contact and stable electrical conduction.',
      'Freeze or adjust display persistence if you want to compare individual cycle shapes.'
    ]
  },

  carrier: {
    summary:
      'Extracts the amplitude modulation (AM) envelope riding atop your cardiac electrical carrier wave to reveal respiratory and autonomic modulation depth.',
    target: 'Smooth Sinusoidal Envelope · High Integrity',
    sensorNote: '130 Hz ECG / Envelope Stream',
    accentColor: '#06b6d4',
    steps: [
      'Watch the slow respiratory envelope smoothly rise and fall over the high-frequency cardiac carrier.',
      'Deepen and slow your breath to maximize clean envelope modulation without clipping or motion distortion.',
      'Use the integrity readout to verify clean strap contact.'
    ]
  },

  // ── 05. ACOUSTIC & SOMATIC ────────────────────────────────────────────────
  seismic: {
    summary:
      'Times the mitral and aortic valves from chest-wall acceleration (SCG), averaged over up to 24 beats lined up on the ECG R peak.',
    target: 'Narrow error on PEP and LVET · time still adding up',
    sensorNote: 'Polar H10 ECG + 200 Hz ACC',
    accentColor: '#f59e0b',
    steps: [
      'Sit still with the strap snug. Markers appear once the averaged beat stands clear of its own error.',
      'Read MC, AO and AC on the averaged beat and the intervals under it. The table gives each one with its 95% error, against your calm beat and the published value.',
      'Split the average into faster and slower beats to see how filling time changes the push. Export CSV for your own analysis.'
    ]
  },

  spark: {
    summary:
      'Measures Electromechanical Coupling / Pre-Ejection Period (PEP)—the millisecond delay between the electrical start of the beat on the ECG ("spark") and mechanical aortic valve opening ("thud").',
    target: 'Calm Resting PEP > 100 ms · Low Sympathetic Drive',
    sensorNote: 'Synchronized Polar H10 ECG + ACC',
    accentColor: '#f97316',
    steps: [
      'Confirm both ECG and 200 Hz ACC streams are active so electrical-to-mechanical latency computes accurately.',
      'Watch the PEP latency readout: shorter PEP indicates stronger sympathetic contractility; longer PEP reflects calm parasympathetic rest.',
      'Observe how a gentle sigh or slow exhalation gradually lengthens PEP over 30–60 seconds.'
    ]
  },

  biomechanical: {
    summary:
      'Tracks thoracic posture tilt, micro-sway, somatic stillness, and accelerometer-derived breathing tide in real time.',
    target: 'Upright Aligned Spine · Smooth 5–7 BPM Tide',
    sensorNote: 'Polar H10 200 Hz 3-Axis ACC',
    accentColor: '#14b8a6',
    steps: [
      'Sit or stand comfortably and calibrate/center your upright posture so tilt reads near 0°.',
      'Watch the somatic sway indicator settle as you release tension in your neck, shoulders, and torso.',
      'Follow the derived thoracic breathing tide to verify smooth, rhythmic diaphragmatic motion.'
    ]
  },

  sonic: {
    summary:
      'Analyzes your live voice or humming through the microphone—measuring pitch stability, formant resonance, jitter, shimmer, and harmonics-to-noise ratio (HNR).',
    target: 'Steady Resonant Hum · High HNR · Low Jitter',
    sensorNote: 'Device Microphone Required',
    accentColor: '#ec4899',
    steps: [
      'Click the Microphone toggle to grant audio input access in a quiet room.',
      'Inhale gently and sustain a relaxed, low resonant hum ("mmm" or "voo") on a long exhale.',
      'Watch the spectral peaks sharpen and HNR climb as vocal tension drops and vagal stimulation engages.'
    ],
    tips: [
      'Use headphones if also running Audio Mode so the microphone does not pick up speaker feedback.'
    ]
  },

  resonance: {
    summary:
      'Sweeps slowly across breathing cadences (4.5 to 7.0 breaths/min) to empirically discover your personal resonance frequency where HRV amplitude peaks.',
    target: 'Lock Personal Peak Cadence (Typically 5.0–6.5 BPM)',
    sensorNote: 'Live HRV Stream + Guided Breath Sweep',
    accentColor: '#06b6d4',
    steps: [
      'Press "Start Sweep" and breathe smoothly along with each step of the guided cadence protocol.',
      'Stay seated and consistent across every test rate so each cadence gets a fair HRV amplitude comparison.',
      'When the sweep finishes, note your highest-scoring BPM and apply it in the Breath Pacer Studio.'
    ]
  },

  tuner: {
    summary:
      'Generates harmonic planetary and Schumann-resonance (7.83 Hz) acoustic drones modulated by your live heart coherence for eyes-closed entrainment.',
    target: 'Open Harmonic Aperture · Immersive Entrainment',
    sensorNote: 'Headphones Recommended · Web Audio Synth',
    eyesClosedReady: true,
    accentColor: '#8b5cf6',
    steps: [
      'Put on stereo headphones and select a planetary or Schumann harmonic preset.',
      'Toggle the header Audio button (or Play control) to start the live acoustic drone.',
      'Adjust volume, harmonic depth, or binaural spread—then close your eyes and let your breathing settle into the sound field.'
    ],
    shortcuts: [
      { key: 'Audio', action: 'Start / stop planetary drone engine' }
    ]
  },

  harmonics: {
    summary:
      'Translates consecutive beat-to-beat cardiac interval ratios into musical consonance (Just Intonation & Pythagorean intervals) with optional live synth sonification.',
    target: 'Consonance > 80% · Pure Octave / Fifth Ratios',
    sensorNote: 'Live RR Stream · Optional Audio Mode',
    eyesClosedReady: true,
    accentColor: '#a855f7',
    steps: [
      'Watch consecutive heartbeat ratios map onto harmonic musical intervals and consonance scores in real time.',
      'Click "Audio" in the header to hear your heartbeat intervals play as resonant harmonic tones.',
      'Smooth your breathing rhythm to shift dissonant irregular ratios into pure, consonant chords.'
    ],
    shortcuts: [
      { key: 'Audio', action: 'Sonify cardiac harmonic intervals' }
    ]
  }
};

/**
 * Resolves the complete "How to Use" guide for any module ID.
 * Priority: per-module override prop > curated MODULE_HOW_TO_GUIDES > ModuleInfo fallback > catalog fallback.
 */
export function getModuleHowToGuide(
  moduleId: string,
  override?: Partial<ModuleHowToGuide>
): ModuleHowToGuide {
  const curated = MODULE_HOW_TO_GUIDES[moduleId];
  const meta = MODULE_MAP[moduleId];
  const fallbackAccent = (meta && CHAPTER_FALLBACK_ACCENT[meta.chapter]) || '#06b6d4';

  const base: ModuleHowToGuide = curated
    ? {
        ...curated,
        accentColor: curated.accentColor ?? fallbackAccent,
        eyesClosedReady: curated.eyesClosedReady ?? Boolean(meta?.eyesClosed)
      }
    : {
        summary: `Live biophysical observatory suite for ${meta?.title ?? moduleId}.`,
        target: 'Steady Signal · Calm Resting Baseline',
        steps: buildFallbackSteps(meta?.has3D, meta?.eyesClosed),
        sensorNote: meta?.has3D ? 'Live Stream · Interactive WebGL 3D' : 'Live Sensor or Simulator',
        accentColor: fallbackAccent,
        eyesClosedReady: Boolean(meta?.eyesClosed)
      };

  if (!override) return base;

  return {
    ...base,
    ...override,
    steps: override.steps && override.steps.length > 0 ? override.steps : base.steps,
    tips: override.tips ?? base.tips,
    shortcuts: override.shortcuts ?? base.shortcuts
  };
}

function buildFallbackSteps(
  has3D?: boolean,
  eyesClosed?: boolean
): string[] {
  const steps: string[] = [
    'Ensure your Polar H10 strap or built-in simulator is running and wait for the live trace to stabilize.'
  ];
  if (has3D) {
    steps.push('Drag inside the 3D viewport to orbit the model and scroll to zoom.');
  }
  if (eyesClosed) {
    steps.push('Toggle the Audio button in the module header for eyes-closed acoustic feedback.');
  }
  steps.push('Open the Info (i) icon anytime to inspect the full physical equations and system architecture.');
  return steps.slice(0, 4);
}
