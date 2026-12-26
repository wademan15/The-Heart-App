import { MODULE_MAP } from '../config/moduleCatalog';

export interface ModuleLaymanExplanation {
  /** Plain-English title shown in the Layman's lens header. */
  title: string;
  /** Jargon-free 2–3 sentence explanation using everyday analogies. */
  body: string;
  /** One-line memorable rule of thumb shown in the footer strip. */
  takeaway: string;
}

/**
 * Curated plain-English ("Layman's") explanations for all 44 observatory modules.
 * Automatically consumed by DualLensPanel via ModuleIdContext so every module
 * supports Layman's alongside Empirical and Frontier lenses.
 */
export const MODULE_LAYMAN_EXPLANATIONS: Record<string, ModuleLaymanExplanation> = {
  // ── 01. EYES-CLOSED SANCTUARY ─────────────────────────────────────────────
  bentov_wave: {
    title: 'Your Chest’s Built-In 7-Pulse Echo',
    body: 'Every time your heart pumps blood down your main artery, a tiny pressure ripple bounces off the lower fork near your hips and reflects back up like an echo in a hallway. When you pause gently after an exhale and stay still, your chest stops masking that bounce and the echo rings cleanly about seven times per second.',
    takeaway: 'Intuitive cue: A taller, cleaner peak near 7 Hz means your body is still enough for your natural pulse echo to ring clearly.'
  },

  time_dilation: {
    title: 'Does Deep Calm Stretch Your Sense of Time?',
    body: 'When your mind is racing, seconds fly by or feel jagged; when you settle into deep, steady breathing, time often feels wider and slower. This lab lets you close your eyes and tap when 15, 30, or 60 seconds "feel" done, then compares your gut feeling against the real clock and your heart rhythm.',
    takeaway: 'Intuitive cue: It measures whether a calmer heartbeat actually changes how fast or slow time feels to you.'
  },

  interoception_lab: {
    title: 'How Well Can You Feel Your Own Heartbeat?',
    body: 'Your brain is constantly receiving quiet signals from your heart, even when you never notice them. This test checks how accurately you can sense your own pulse from the inside—without touching your wrist or neck—either by counting beats silently or judging whether soft beeps match your real heartbeat.',
    takeaway: 'Intuitive cue: Higher accuracy means a clearer mind-to-body connection, like turning up the volume on your inner radar.'
  },

  zeropoint: {
    title: 'The Quiet Pause Between Heartbeats',
    body: 'Your heart does not squeeze nonstop—between every beat there is a brief moment of complete rest where the heart relaxes and your chest stops moving. The calmer your breathing and nervous system get, the longer and quieter that resting pause becomes.',
    takeaway: 'Intuitive cue: Higher stillness means your heart is getting more true rest between beats.'
  },

  pacer: {
    title: 'Finding Your Body’s Sweet-Spot Breathing Rhythm',
    body: 'Just like pushing a playground swing at the exact right moment sends it higher with less effort, breathing at around 5 to 6 slow breaths per minute matches your heart’s natural rhythm. Following the moving guide helps your lungs, heart, and blood pressure fall into one smooth wave.',
    takeaway: 'Intuitive cue: Slow, smooth, unforced breaths sync your heart and lungs like gears clicking into place.'
  },

  coherence_memory: {
    title: 'Your Personal Heart-Calm Journal Over Time',
    body: 'Everyone’s nervous system has its own daily rhythm—your morning baseline is naturally different from late evening. This tool saves snapshots of your sessions privately in your browser so you can compare today’s calm against your own personal normal instead of generic averages.',
    takeaway: 'Intuitive cue: Save a few sessions at different times of day to build a personal map of what "your best" looks like.'
  },

  // ── 02. FRONTIER BIOPHYSICS ───────────────────────────────────────────────
  hvmb_heart: {
    title: 'Your Heart Squeezes Like Wringing Out a Wet Towel',
    body: 'Rather than simply inflating and deflating like a balloon, your heart muscle is wrapped in a continuous spiral band. On every beat it twists tight like wringing out a towel to launch blood in a smooth whirlpool, then springs back open to pull fresh blood in effortlessly.',
    takeaway: 'Intuitive cue: Higher torsion flow means your heart’s twisting and untwisting rhythm is smooth, elastic, and efficient.'
  },

  dyadic_sync: {
    title: 'When Two Hearts Fall Into Step Together',
    body: 'When two people share a slow breathing rhythm, side by side or far apart, their heart-rate waves can begin rising and falling in sync—like two pendulum clocks mounted on the same wall. This lab measures how closely two heart rhythms lock into phase in real time.',
    takeaway: 'Intuitive cue: A higher PLV score means both heart-rate waves are cresting and relaxing at the same time.'
  },

  bioinfo_carrier: {
    title: 'Four Live Cameras on the Same Heartbeat',
    body: 'Every heartbeat sends out multiple signals at once: an electrical spark, a physical chest thump, a blood-flow wave, and a twisting motion. Showing all four tracks stacked together lets you see how cleanly your body’s electrical spark turns into smooth physical motion.',
    takeaway: 'Intuitive cue: When all four lines move cleanly together with little static, your heart signal is crisp and well-coordinated.'
  },

  mcg_dipole: {
    title: 'The Invisible Magnetic Bubble Around Your Heart',
    body: 'Any time electricity flows through a wire—or through your beating heart muscle—it creates a tiny magnetic field around it. This 3D view illustrates the donut-shaped magnetic pattern produced by your heart’s electrical pulse and how its strength fades with distance from your chest.',
    takeaway: 'Intuitive cue: Your heartbeat is an electrical engine, and this shows the gentle magnetic field that naturally wraps around it.'
  },

  space_weather: {
    title: 'Does Solar Activity Show Up in Your Stress Levels?',
    body: 'Streams of charged particles from the Sun constantly brush against Earth’s magnetic field, sometimes causing geomagnetic storms (measured by the Kp index). This instrument pulls live space-weather data next to your live HRV so you can observe for yourself whether stormy days affect your calm or sleep.',
    takeaway: 'Intuitive cue: Green low Kp means quiet skies; higher Kp means solar wind is shaking Earth’s magnetic field.'
  },

  prestimulus_lab: {
    title: 'Does Your Body React Before an Image Even Appears?',
    body: 'This experiment shows a completely random mix of calm and startling pictures—picked by a coin flip at the last second—while recording your heartbeat a few seconds beforehand. Over 10, 20 or 30 rounds, it checks statistically whether your heart shifts early or stays purely random.',
    takeaway: 'Intuitive cue: Think of it as a blind coin-flip test for gut intuition—keep still and finish all trials for a fair result.'
  },

  syntropy_wave: {
    title: 'Healthy Complexity vs. Stressful Rigidity or Chaos',
    body: 'A healthy heart is neither a stiff metronome nor frantic static—it sits in a lively sweet spot with rich, natural flow, like a gently winding river. This view tracks whether your heartbeat pattern is moving toward organized adaptability (syntropy) or slipping into rigid stress or random noise.',
    takeaway: 'Intuitive cue: Positive syntropy means your rhythm is flexible, alive, and well-organized—not frozen and not chaotic.'
  },

  heart_dna: {
    title: 'Seeing Your Heart’s Hidden Musical Harmonics',
    body: 'When you breathe slowly and calmly, your heart-rate rhythm stops sounding like flat noise and starts producing clean, evenly spaced musical overtones—much like a plucked guitar string. Each rung of the 3D helix is one slice of that rhythm: the colored rungs light up when your overtones are strong, and the app checks them against random ratios so you know the harmony is real.',
    takeaway: 'Intuitive cue: Bright colored rungs and a "Yes" on Beats random? mean your heartbeat rhythm has clean, musical harmony.'
  },

  // ── 03. CLINICAL ECG & HRV ────────────────────────────────────────────────
  ecg: {
    title: 'Your Heart’s Live Electrical Spark Line',
    body: 'Before your heart muscle squeezes, a tiny electrical wave sweeps across it—that is the familiar sharp spike you see on hospital monitors. This live graph draws that exact electrical voltage 130 times per second so you can check both your rhythm and strap contact quality.',
    takeaway: 'Intuitive cue: Tall, crisp spikes on a flat baseline mean a strong, clean sensor signal.'
  },

  pulse: {
    title: 'Watching Your Heart Speed Up and Slow Down With Each Breath',
    body: 'Even at rest, a healthy heart does not beat like a robot—it speeds up slightly when you breathe in and slows down smoothly when you breathe out. This rolling wave shows that beat-to-beat rise and fall live.',
    takeaway: 'Intuitive cue: Smooth, rolling hills mean a relaxed nervous system; a flat or jagged line usually means tension.'
  },

  spectral: {
    title: 'A Heart Rhythm Equalizer & Coherence Mountain',
    body: 'Just like a stereo equalizer splits music into slow, middle, and fast bars, this view splits your heart-rate swings into Slow Drift, Calm Breath Zone, and Fast Breath. When you breathe calmly around 6 breaths a minute, scattered energy gathers into one tall, smooth mountain inside the shaded Calm Zone.',
    takeaway: 'Intuitive cue: One tall, clean mountain between 4.5 and 7.5 breaths per minute means strong heart-breath calm.'
  },

  mayer: {
    title: 'Syncing Your Breath to Your Blood Pressure’s 10-Second Wave',
    body: 'Your blood pressure naturally rises and falls in a gentle 10-second wave (about six cycles per minute) as your body balances vessel tension. When you breathe at that same 10-second pace, your breath and blood pressure lock together and boost calming signals to your brain.',
    takeaway: 'Intuitive cue: Breathe roughly 5 seconds in and 5 seconds out to lock onto your body’s natural 10-second calm wave.'
  },

  poincare: {
    title: 'A Live Flexibility Cloud of Your Heartbeat Shifts',
    body: 'Each dot plots one heartbeat alongside the very next beat. The teal Live Spread oval opens wider when your nervous system pivots effortlessly between slowing and speeding beats, while comparing it against your Saved Calm Oval shows today’s room to relax.',
    takeaway: 'Intuitive cue: A higher Beat Flexibility % and open teal oval mean strong moment-to-moment calming flexibility.'
  },

  vagal_dynamics: {
    title: 'Testing Your Body’s Built-In Calming Brake Pedal',
    body: 'Your vagus nerve acts like a fast, gentle brake pedal that slows your heart down on every exhale so you do not stay stuck in fight-or-flight. The Breath-Heart Orb shows your real-time heart swing from inhale peak to exhale low, while the Exhale Drop bar tracks how cleanly each out-breath crosses the calm goal.',
    takeaway: 'Intuitive cue: Smooth out-breaths past the -12 goal steadily recharge your Calm Reserve.'
  },

  vagal_age: {
    title: 'How Youthful Is Your Nervous System’s Flexibility?',
    body: 'Heart-rate recovery naturally softens with age, yet restful sleep, aerobic conditioning, and unhurried breathing keep your nervous system reading younger. Sit quietly for a settled 2-to-5 minute reading to compare your resting calm against typical peers your age.',
    takeaway: 'Intuitive cue: Track calm readings on rested mornings for the cleanest view of your 7-day trend.'
  },

  polyvagal: {
    title: 'A Live Calm-vs-Drive Compass for Your Nervous System',
    body: 'Your nervous system naturally glides between calm and socially connected rest, revved-up alertness for challenges, and a quiet energy-saving state. This compass shows which gear your body is leaning toward right now and how evenly your calm reserve balances daily drive.',
    takeaway: 'Intuitive cue: Slow, unhurried out-breaths steadily guide the compass needle toward Safe & Engaged.'
  },

  vascular: {
    title: 'How Fast Does Each Pulse Wave Reach Your Fingertip?',
    body: 'After your heart fires electrically, it takes a split second for the physical blood-pressure wave to travel through your arteries to your finger or face camera. Relaxed, flexible arteries let that wave travel gently (a longer travel time), while stiff or tense vessels make it snap down faster.',
    takeaway: 'Intuitive cue: A slightly longer pulse travel gap usually points to softer, more relaxed blood vessels.'
  },

  alternans: {
    title: 'Checking How Evenly Your Heart Recharges Between Beats',
    body: 'After every squeeze, your heart muscle electrically resets itself—shown as the small rounded bump (T-wave) after each spike on an ECG. This detector checks whether that recharge bump stays super steady from beat to beat or alternates slightly in height.',
    takeaway: 'Intuitive cue: Low, steady numbers mean every heartbeat is recharging consistently and smoothly.'
  },

  cardiopulmonary: {
    title: 'Are Your Lungs and Heart Dancing in Step?',
    body: 'When your breathing and heart rate work in harmony, plotting them against each other draws a smooth, clean oval loop—like a well-balanced spinning top. When breathing is irregular or stressed, the loop turns into a tangled scribble.',
    takeaway: 'Intuitive cue: A clean, steady oval and higher coupling score mean your heart and lungs are locked in sync.'
  },

  telemetry: {
    title: 'Sensor Signal Strength & Battery Check',
    body: 'Before trusting any fine measurement, you want to know your chest strap or simulator is sending clean data without dropouts. This dashboard acts like the Wi-Fi bars and battery icon for your heart sensor.',
    takeaway: 'Intuitive cue: High signal quality (90%+) means the numbers across all other panels are trustworthy.'
  },

  diagnostics: {
    title: 'Under-the-Hood Engine Room & Full Metric Glossary',
    body: 'This panel pops open the hood of the entire observatory, listing every raw number being calculated in the background at once. You do not need it for relaxation practice—it is here when you want to double-check raw numbers, export data, or look up any term.',
    takeaway: 'Intuitive cue: Think of this as the mechanic’s readout screen; tap the Info (i) button here for a searchable glossary.'
  },

  // ── 04. NONLINEAR & PHASE DYNAMICS ────────────────────────────────────────
  lorenz: {
    title: 'A 3D Portrait of Your Heart Rhythm',
    body: 'Each dot is three heartbeats in a row, used as left-right, up-down and front-back positions. When your breathing leads your heart in a slow, steady rhythm the dots line up into a loop. At ordinary rest they spread into a soft cloud, which is normal. The instrument also checks whether your rhythm is more predictable than scrambled look-alike copies of itself.',
    takeaway: 'Intuitive cue: Breathe slow and even, and watch the cloud gather into a loop.'
  },

  distribution: {
    title: 'How Wide Is Your Heart’s Comfort Zone?',
    body: 'This bar chart counts how often your heartbeat lands at different speeds over the last couple of minutes. When you are stressed, beats pile into one tall, skinny tower (high stress index); when you are relaxed, they spread out into a wide, easygoing bell curve.',
    takeaway: 'Intuitive cue: Wider bell curve + lower Stress Index = a more relaxed, adaptable body.'
  },

  recurrence: {
    title: 'A Visual Quilt of Repeating Heart Patterns',
    body: 'Every dot on this grid marks two moments in time when your heartbeat behaved almost identically. Neat diagonal stripes appear when your breathing creates steady, repeating cycles, while scattered dust appears when your rhythm is choppy or erratic.',
    takeaway: 'Intuitive cue: Crisp diagonal stripes mean smooth, predictable rhythmic flow.'
  },

  resilience: {
    title: 'Measuring Deep Adaptability Across Short & Long Time Scales',
    body: 'True health isn’t just one smooth wave—it’s the ability to adapt across seconds and minutes without getting stuck. This graph checks whether your heartbeat keeps healthy richness whether you zoom in closely or step back to look at longer stretches.',
    takeaway: 'Intuitive cue: Higher Complexity Index means a resilient nervous system that handles surprises gracefully.'
  },

  hysteresis: {
    title: 'How Cleanly Does Your Heart Bounce Back?',
    body: 'Think of stretching a fresh rubber band versus a tired one: a fresh band snaps right back smoothly without sagging. This bounce-back loop watches your heart speed up during effort and curve back into your calm zone as you rest.',
    takeaway: 'Intuitive cue: A tighter, narrower loop with a higher Bounce-Back Score means fast, clean recovery.'
  },

  lens: {
    title: 'Wave Smoothness: Genuine Calm vs. Jittery Steps',
    body: 'A genuinely calm heart speeds up and slows down across several breaths in smooth, rolling waves. Sometimes variability looks big only because beats jitter back and forth step-by-step; the 72-Beat Halo and Genuine Calm Check separate smooth waves from jittery flips.',
    takeaway: 'Intuitive cue: Higher Wave Smoothness % and 3+ beats per wave confirm genuine breath-linked calm.'
  },

  strata: {
    title: 'Peeling Your Heartbeat Signal into Layers',
    body: 'Your ECG is a mix of things happening at different speeds: the sharp electrical spike of each beat, the softer shape around it, slow drift from breathing and movement, and fast buzz from tense muscles. This module separates those layers so you can see how much of the signal is really your heart.',
    takeaway: 'Intuitive cue: A big orange heartbeat layer with a thin grey muscle layer means a clean, relaxed reading.'
  },

  neuro: {
    title: 'Your Brain-Heart Mental Battery Gauge',
    body: 'Mental focus, decision-making, and emotional steadiness all draw from the same nervous-system reserve. This gauge blends your heart’s recovery strength and steadiness into a simple battery-style readout of how much calm bandwidth you have right now.',
    takeaway: 'Intuitive cue: Think of it as your mental reserve tank—2 minutes of slow breathing helps top it back up.'
  },

  loop: {
    title: 'The Electrical Loop Shape of Every Single Heartbeat',
    body: 'Instead of drawing your ECG as a flat scrolling line, this folds each heartbeat into a spinning loop showing both signal height and how fast it changes. Healthy, steady beats trace nearly identical loops right on top of each other.',
    takeaway: 'Intuitive cue: Clean, overlapping loops confirm both a steady heart spark and good chest-strap contact.'
  },

  carrier: {
    title: 'How Your Breath Rides Piggyback on Your Heart Signal',
    body: 'Just like an AM radio station packs music inside a steady radio wave, your breathing gently raises and lowers the size of your heartbeat signal as your lungs expand and relax. This panel traces that slow breathing wave riding on top of your pulse.',
    takeaway: 'Intuitive cue: A smooth outer wave confirms deep, steady breathing and clean sensor contact.'
  },

  // ── 05. ACOUSTIC & SOMATIC ────────────────────────────────────────────────
  seismic: {
    title: 'Listening to the Tiny Chest Vibrations of Your Heart Valves',
    body: 'Every time your heart’s inner valves snap shut—making the classic "lub-dub" sound—they send tiny tremors through your ribcage. Using the motion sensor inside your chest strap, this turns those micro-vibrations into a live heat map.',
    takeaway: 'Intuitive cue: Crisp, evenly spaced vertical bursts show clean mechanical valve beats with little body motion.'
  },

  spark: {
    title: 'The Split-Second Gap Between Heart Spark and Blood Launch',
    body: 'First your heart gets the electrical "go" signal (the spark), and a fraction of a second later the aortic valve snaps open to push blood out (the thud). When adrenaline is high, your heart snaps faster (shorter gap); when you are calm, it pumps gently with a longer, unhurried gap.',
    takeaway: 'Intuitive cue: A slightly longer delay (> 100 ms) usually means lower adrenaline and a calmer resting heart.'
  },

  biomechanical: {
    title: 'Posture Balance, Stillness & Chest Breathing Motion',
    body: 'Your chest sensor doubles as a tiny carpenter’s level that notices leaning, fidgeting, and the gentle rise and fall of your ribcage as you breathe. Keeping your spine tall and shoulders relaxed helps every other heart sensor read more cleanly.',
    takeaway: 'Intuitive cue: Aim for an upright, relaxed posture with a smooth, gentle breathing tide.'
  },

  sonic: {
    title: 'How Steady and Soothing Does Your Hum or Voice Sound?',
    body: 'Low, relaxed humming gently vibrates the throat and stimulates the calming vagus nerve. Using your microphone, this mirror shows whether your voice or hum is steady, smooth, and resonant versus tight or shaky.',
    takeaway: 'Intuitive cue: A warm, effortless low hum sharpens the main tone peak and calms your nervous system.'
  },

  resonance: {
    title: 'A Personal Speed Test to Find Your Best Breathing Pace',
    body: 'Not everyone relaxes best at the exact same breathing speed—some bodies love 5 breaths per minute, others love 6. This guided sweep tries several slow speeds in a row and highlights the exact pace that gives your heart the biggest calm wave.',
    takeaway: 'Intuitive cue: Run this once to discover your personal magic breathing speed, then use it in the Breath Pacer.'
  },

  tuner: {
    title: 'Relaxing Soundscapes Tuned to Your Live Heart Calm',
    body: 'Put on headphones and this synthesizer plays warm, humming ambient tones—including gentle Earth-rhythm frequencies—that subtly open up and soften as your heart rhythm grows calmer.',
    takeaway: 'Intuitive cue: Close your eyes, breathe slowly, and let the sound field guide your nervous system into rest.'
  },

  harmonics: {
    title: 'Turning Your Heartbeat Rhythm Into Live Music',
    body: 'When two consecutive heartbeats have a smooth, simple timing ratio, they form the same pleasant ratios musicians use for pure octaves and chords. This module translates your pulse ratios into musical consonance you can see and optionally hear.',
    takeaway: 'Intuitive cue: Higher consonance means your heart rhythm is flowing like harmonious music instead of clashing notes.'
  },

  reflex_battery: {
    title: 'Five Short Everyday Checks on Your Heart’s Agility',
    body: 'Rather than only sitting still, these 5 short guided maneuvers test how quickly your heart pivots between effort, gentle breathing, posture shifts, and calm settle. Educational wellness feedback — perform comfortably and stop anytime.',
    takeaway: 'Intuitive cue: Watch how smoothly your Live Heart Curve responds to each cue and settles back down.'
  },

  master_vagal_hub: {
    title: 'All Eight Nervous-System & Recovery Instruments Together',
    body: 'Brings your Calming Brake, Autonomic Compass, Brain Battery, Calm Age, Bounce-Back Loop, Beat Scatter, Rhythm Smoothness, and 5-Min Reflex Check into one organized hub.',
    takeaway: 'Intuitive cue: Switch tabs smoothly to see both live nervous-system calm and long-term recovery flexibility.'
  },

  resonance_suite: {
    title: 'All Five Breathing & Rhythm Instruments Together',
    body: 'Combines your 10-Second Wave, Personal Pace Finder, Heart Rhythm Equalizer, Breath-Heart Sync, and Breath Studio into one unified workspace.',
    takeaway: 'Intuitive cue: Find your best slow pace once, then practice smoothly across every view.'
  }
};

/**
 * Returns the plain-English Layman's explanation for any module ID,
 * with clean fallback synthesis and optional per-panel prop overrides.
 */
export function getModuleLaymanExplanation(
  moduleId: string | null | undefined,
  overrides?: {
    title?: string;
    body?: string;
    takeaway?: string;
  }
): ModuleLaymanExplanation {
  const curated = moduleId ? MODULE_LAYMAN_EXPLANATIONS[moduleId] : undefined;
  const meta = moduleId ? MODULE_MAP[moduleId] : undefined;

  const base: ModuleLaymanExplanation = curated ?? {
    title: meta ? `${meta.shortTitle} — Intuitive Overview` : 'Intuitive Overview',
    body:
      'This instrument translates live signals from your heart and breathing into an easy-to-read visual guide so you can notice how stillness, posture, and calm breathing affect your body in real time.',
    takeaway: 'Intuitive cue: Smoother, steadier patterns generally reflect a calmer, more balanced nervous system.'
  };

  return {
    title: overrides?.title || base.title,
    body: overrides?.body || base.body,
    takeaway: overrides?.takeaway || base.takeaway
  };
}
