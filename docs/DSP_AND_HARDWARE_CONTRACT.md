# HeArt App DSP, Hardware & Biofeedback Contract

**Rule:** Maintain zero protocol, mathematical, clock-sync, epoch-isolation, or motion-smoothness regressions across all future commits. Every invariant below was verified across all 87 DSP, BLE/PMD, Worker, and hook files against primary literature and `polarofficial/polar-ble-sdk`, and is guarded by deterministic unit tests.

---

## Current Verified Baseline

- **Commit Baseline:** `15c5722` (building on `f932214` DSP pass, `c98f18a` live QA, `5a8e14e` / `860189c` visualizer smoothness, `463500a` / `a2949d6` mobile Day/Night parity, and `5d524ab` CC0 breath-locked audio).
- **Automated Verification:** `npm run typecheck` (`0` errors), `npm test` (`568/568` passing, `0` failures), `npm run build` clean, and `node scripts/live-qa.mjs --mode quick` on `https://wademan15.github.io/The-Heart-App/` (`0` failures, `pageErrors: []`).
- **Next Physical Validation Milestone:** Run a 5-minute live session wearing a physical Polar H10 chest strap to validate real electrode skin contact, breath cadence convergence, and sternum SCG stillness under resting posture.

---

## 1. Polar H10 BLE/PMD Protocol & Shared Crystal Clock

- **Single Shared Onboard Crystal Lock (`services/polarPmd.ts`):** `alignSharedHwTime` / `resetSharedHwTime` keeps ECG (`0x00`) and ACC (`0x02`) aligned to the exact same host epoch regardless of module mount order or BLE queue jitter.
- **Packet-1 Anchor & Interleaved Order (`PolarClockSync.align`):** Anchor Packet 1's final sample at `hwEndMs === 0`. Tolerate `< 5 s` out-of-order ECG/ACC interleaving without resetting `originHwNs`; reset only on genuine `> 5 s` backward crystal reboots (`hwNs + 5_000_000_000n < lastHwNs` or `hwElapsedMs < -5000`).
- **Finite Non-Positive Packet-1 `hwT` Support:** Consumers (`ecgDsp.ts`, `seismicDsp.ts`, `alignSharedHwTime`, including `SeismicAnalyzer.lastHwT`) MUST check `typeof hwT === 'number' && Number.isFinite(hwT)` rather than `hwT > 0`, because Packet-1 samples span `[-553.85..0] ms` relative to Packet-1 end.
- **Contiguous Inter-Frame Timing & Crystal Rates:** `parsePolarEcgPacket` and `parsePolarAccPacket` space samples across exact inter-frame `dtMs = deltaMs / sampleCount` matching Polar `PmdTimeStampUtils`, and report true crystal-derived `measuredEcgHz` (~130 Hz) and `measuredAccHz` (~200 Hz) rather than packet-boundary counters.
- **Variable-Width PMD TLV Commands (`buildStartCommandFromSettings`, `reconfigureAcc`):** Encode `1B` `CHANNELS (0x04)`, `2B` rate/resolution/range, `4B` `RANGE_MILLIUNIT (0x03)`, and skip read-only `4B` `FACTOR (0x05, 0x0A)` and `16B` `SECURITY (0x06)`. Apply rate/range settings before `startStream` in `reconfigureAcc`.
- **Clean R-Peak & Camera Lifecycle (`services/ppgBus.ts`, `services/opticalGate.ts`, `services/bio.worker.ts`):** Enforce `220 ms` refractory R-peak deduplication in `pushRPeak` and `emitRPeak`. Never feed `1 Hz` `BLE_HRS` packet-arrival timestamps into `kinematic.notifyRPeak` (SCG PEP) or optical PPG PTT. Guard optical `start()` / `stop()` races with `startToken` and explicit `MediaStreamTrack.stop()` teardown.

---

## 2. Mathematical & Statistical DSP Invariants

- **HRF & Quantization (`services/advancedNeurocardiologyDsp.ts`):** Preserve Costa (2017) exact denominators (`totalSteps - 1` for PIP, `totalSteps` for IALS/PSS), merge `1.05 ms` deadband `0`-steps inside same-sign ramps while preserving `0`-breaks in PAS.
- **Point Process & TFD (`services/advancedNeurocardiologyDsp.ts`, `services/beatPipeline.ts`, `services/beatReconstruction.ts`):** Keep one-sided factor of `2` in `computeHdigPointProcess` AR PSD; keep `N` noise FFT normalization and consistent sinusoidal amplitude units in `computeIciPrecisionTfd`; expand `ecgRrForXval` to `getRecentRrIntervals(320)` with tail indexing in Kamath cross-validation; pass beat-matched `pairedRrPtt` into `computeBaselliClosedLoop`.
- **Spectral, Harmonics & Pacing (`services/signalProcessing.ts`, `services/holisticDashboardDsp.ts`, `services/resonanceAnalysis.ts`, `services/resonanceDsp.ts`):**
  - Apply Tarvainen $(\sqrt{2} + 1)$ `-3 dB` cutoff factor in `smoothnessPriorsDetrend` and preserve linearly-detrended VLF (`< 0.04 Hz`) when `useTarvainen` is enabled.
  - Keep full 12-degree tuning-aware nearest chromatic interval cents in `HarmonicAnalyzer.analyze`.
  - Keep holistic detuning direction true to physics (`detuningMHz > 0` prompts brisker breathing toward the higher peak; `detuningMHz < 0` prompts slower breathing).
  - Preserve fencepost-safe cycle counting in `analyzeStep` and constant-tail beat emission in `diffNewRrIntervals`.
  - The scan's confidence is the share of redraws that name the same rate, each step moved within the scatter of its own breaths (`pickResonance`). A flat curve must come out low; signal quality and the margin over the runner-up are not confidence.
- **Deep Breathing Is Not an Artifact (`services/beatSwing.ts`):** At 6 breaths a minute a relaxed heart may swing from 46 to 78 bpm within ten seconds, so its slowest and fastest beats stand more than 20 % from the middle of their neighbours. Any filter with such a rule asks `inSmoothSwing` before it drops a beat, and joins the list in `tests/beatSwing.test.ts`. A fit heart at rest has only four or five beats to a breath and turns sharply at each end of it; those turns pass as long as the rhythm rises and falls in breaths.
- **Mild Early Beats (`services/beatSwing.ts` `earlyBeats`):** a beat 10 to 20 % early hides inside every tolerance, and four in a hundred triple the RMSSD of a calm heart. Every filter that feeds a shown RMSSD takes them out by their jump there and back, against this heart's usual step (Lipponen and Tarvainen 2019).
- **Chest Breathing Down to 4 a Minute (`services/biomechanicsTracker.ts`):** a rate takes three breaths, however long they are. Printed posture is the mean of one whole breath (`posture`); the level, the hum and the chime follow the live angle.
- **Nonlinear & Geometric Distributional Edge Cases:**
  - Keep Shaw stationary-density `log2((pI + eps) / (pJ + eps))` in `computeTakensInfoFlow` (`services/takensAnalytics.ts`).
  - Never modulo-wrap late diastole (`% ibiMs`) in `classifyCardiacPhase` (`services/time_dilationDsp.ts`), and require contiguous valid beats before stimulus classification in `buildLabTrial` (`services/prestimulus_labDsp.ts`).
  - Pool non-bridging cross-segment templates (`RESILIENCE_MIN_MATCHES = 20`) with segment-length-matched surrogates in `calculateRCMSE` / `analyzeResilience` (`services/complexity.ts`).
  - Extend padded outer flanks on histograms for Task Force TINN in `GeometricAnalyzer` and `distributionTopology.ts`.
  - Include segment-terminal `y` beats in `analyzePoincare` `meanRr`, default flat/tied asymmetries to neutral `50%`, and preserve `0%` Porta/Guzik bias via `Number.isFinite` / `>= 0` guards (`services/poincareAnalysis.ts`, `services/frontierMetrics.ts`, `services/syntropy_waveDsp.ts`).

---

## 3. 3D Chest Orientation, SCG & ECG Physics

- **Body-Fixed 3D Orientation Anchors (`services/seismicDsp.ts`, `services/bentovDsp.ts`, `services/biomechanicsTracker.ts`, `services/mcg_dipoleDsp.ts`, `services/signalProcessing.ts`):**
  - Anchor 3D SCG/Bentov PCA to sternal `+Z` outward polarity across upright, forward-lean, and supine postures; guard Bentov parabolic peak fit against non-concave flanks (`denom < -1e-9`).
  - Keep `SeismicAnalyzer` stillness non-mutating with `dcEstimate` gravity compensation, preserve `ECG_GATED` `R -> AO` (`RJ`) PEP contract, rebuild calibrated orientation basis on `BiomechanicsTracker.reset()`, and use 15 s ACC baseline in `computeRespiratoryAxisTiltRad`.
  - Clear `KinematicAnalyzer` on `> 5 s` forward gaps and compute 12 s high-pass 3D respiration PCA with DC-centered `respDcX/Y/Z` and matched 20 s `rsaGain`.
- **ECG Zero-Lag Lock & EDR (`services/ecgDsp.ts`, `components/modules/spark/sparkPepEngine.ts`):**
  - Keep zero-lag `tOut = tIn` on crystal-clocked samples, adaptive `estDtMs` PLL on host timestamps, and zero-phase RSA-anchored forward-wrapping EDR. In `SparkPepEngine`, R is whichever way the taller deflection points over the last few beats; never lock it on the first waves seen, which put R on the S-wave in half of all starts.
- **No Made-Up Intervals**: a sensor that sends heart rate without RR intervals sets `hrmData.heartRateOnly`; `rrIntervals` stays empty and every HRV, spectral and nonlinear reading stays off. `60000 / bpm` may only pace the pulse animation and its sound.
- **The Worker Always Answers**: every `PROCESS_BEAT` gets `RESULTS_READY` or `BEAT_FAILED`. Without an answer the app never sends the next beat and all numbers freeze.
- **Coherence Is the Last Minute**: `spectral.coherenceScore` (and its alias `diagnostics.coherence60s`) is the share of power within 0.015 Hz of the tallest peak between 0.04 and 0.26 Hz over the last 60 s, and reads 0 until 60 s of beats are in. Band powers, LF/HF and the drawn spectrum keep the full window. Never compute it over the full window: it then falls for two minutes after slow breathing starts. `evaluateRhythmSmoothness` may lower it only for patterns that run through the whole series (alternation, square steps, one-sided ramps), never for one sharp beat.
- **One Heart Age**: `vagal.physioAge` is `vagalAgeFromLn` read at the measured RMSSD, after 60 s of beats. It is 0 (hidden) for a flat or alternating rhythm. No other factor may change it.
- **The Balance Score Uses Its Whole Range (`services/holisticDashboardDsp.ts`, `services/vagalAgeNorms.ts`)**: at rest it is `vagalReservePct` (measured RMSSD against the norm for the person's age) held back by up to a quarter when the rhythm is choppy. With the pacer on it is 55% coherence, 20% resonance lock and 25% reserve. Signal quality only caps the score, it never adds points: points for a clean signal kept even a flat heart above 40. Never correct RMSSD for heart rate here, because stress is exactly a faster heart with less variation. The score waits for the first 60 s of beats and is held while `diagnostics.isExercising`. Readiness and the cognitive reserve read the same `vagalReservePct`.
- **Effort Zones Need Effort (`services/beatPipeline.ts`, `services/frontier2026Dsp.ts`)**: `isExercising` is a heart rate above 60% of `208 - 0.7 x age` over the last 20 beats, or above 50% with 60 steps a minute. Otherwise `ddfa.hrvtZone` is `RESTING` and no strain warning may show, because the DDFA limits come from exercise tests.
- **Slow Hearts Turn Often (`services/rhythmSmoothness.ts`, `services/beatReconstruction.ts`)**: below 4.2 beats per breath (`turnsAreBreaths`) PIP and PSS are high in a healthy athlete, so only alternation counts as fragmentation. A repeat every two or three beats is an early-beat pattern only when beats also jump by more than 13% of the interval.
- **An Early Warning Means Slowing Recovery (`services/criticalityCimva.ts`)**: after slow drift is removed, the newer half must show both clearly more memory (lag-1, Fisher z above 3) and more spread than the older half, and must not be a wave. White noise, plain rest and slow breathing must stay `STABLE`.
- **One Averaged Beat for QRS, QTc and Breathing (`services/ecgDsp.ts`, `services/beatPipeline.ts`, `services/breathRate.ts`):**
  - Measure waves only on the raw strip filtered forward and backward (`undistorted()`). The live causal filters push the T wave about 90 ms late and bend it below the baseline, which read QTc near 580 ms on a healthy resting recording.
  - Stop the T-wave search before the next beat, so a fast heart rate cannot hand it the next QRS.
  - `EcgProcessor.analyze()` is the only source of QRS width and QTc. Never add a single-beat estimate beside it.
  - ECG breathing is the one rhythm that explains four beat-shape marks and the beat timing together. Noise the marks share counts once, and every reading carries `evidence`, the log of how unlikely noise is to look like that. Below 9 breaths/min the timing is no evidence, because blood-pressure waves imitate breathing, but it must swing along, because drifting contact does not make it. Show `diagnostics.ecgBreathBpm` (from `BreathTracker`) and never a single reading. Order of trust: chest motion while still, then ECG, then beat timing alone.
- **The Strap Filters Before It Sends (`services/strapFilter.ts`):** the H10 takes slow drift out with a one-pole high-pass near 0.5 Hz, which makes T waves a third smaller and ends them 20 ms early. Undo it with `StrapFilterUndo` before measuring anything slower than the QRS. The corner comes from real recordings: the line from T to the next P is flat once it is undone. The demo heart sends its ECG through `StrapFilter`, so both look alike to the app.
- **QT of Every Beat (`services/qtTracker.ts`):** each beat's ST segment and T wave is stretched onto one fixed reference wave. Keep that reference fixed while it fits: drawing a new average every update adds its own wobble to QT. The noise error of each beat is taken off the variance, and QTVI is not ready while the heart's part is under twice the noise or above 100 bpm. `EcgProcessor.getQtHistory()` is the only source, and `describeQtSteadiness()` the only wording.
- **An Every-Other-Beat Pattern Holds (`services/twaAnalyzer.ts`):** the biggest gap between even and odd beats is always above zero, so one high K score is luck. `DETECTED` needs K of 4 and twice the noise floor for 16 beats at the same place in the wave. When R waves alternate too it is `WHOLE_BEAT`: the chest moves on every second beat.
- **Noise Is What Is Between Beats (`assessQuality`):** measure it in each of the last five gaps between two found beats and take the middle one. The newest R wave is not found yet, and counted as noise it called a clean resting recording noisy every few seconds. A verdict clears only at 80 % of its limit.
- **A Beat Is Odd by Its Shape (`countOddShapes`, `services/loopDsp.ts`):** the yardstick is `commonBeat`, the middle of the largest group of beats that look alike, and never the beats that came first. `strapPolarity` gives one direction for all beats: on a run, noise makes the S wave of single beats deeper than R, and turning those over counted them as odd. This is the only count of odd beats.
- **The 3D Heart's Score Is Measured (`BeatTemplate.cancelled`, `computeHvmbMetrics`):** `scalarCancellationIndex` is how much of a beat disappears when the averaged beat is taken away, and 0 means there is no ECG. `spiralFlow` is its mean with the coherence. Twist and ejection time stay models and are labelled so.
- **The Forecast Is Scored (`services/oracle.ts`):** every forecast sees only the beats before it. Its window is as wide as the last 32 misses, and must hold about nine beats in ten on the real recordings. Without beats there is no forecast, never a typical one.
- **Voice Wobble Is Matched, Not Picked (`measurePerturbation`):** each cycle is laid on the next and slid until they fit. Timing the highest sample of each cycle turned breath noise into jitter and shimmer.
- **Beat Detection on Real Skin Contact:** halve both `spki` and `npki` when no beat is found for 2.5 s, keep the R-peak listener on the pipeline state so rebuilding the detector never drops it, and judge electrode noise against beat height, never in absolute mV.
- **Nothing Timed From Noise (`services/beatAverage.ts`):** Valve opening, valve closing, PEP and ejection time come from the beat-averaged motion, and only where it stands at least `BEAT_STANDS_OUT_SE` standard errors above zero. Beats lined up on their own peak must also repeat more than 60 ms away from it. Never time a single beat. When nothing stands out the state is `NO_CLEAR_BEAT` and every timing is blank. With ECG beats at hand, the direction to look along comes from the motion that repeats after each R peak, so a tremor or a sway on another axis cannot turn it.
  - Two timings, never mixed: `valveDelayMs` runs from the R peak and is what comes off the pulse arrival time; `pepLatency` starts with the QRS, some 40 ms sooner, and is what the stress axis and the ejection model read.
- **Cuff-Matched Pressure (`HemodynamicAnalyzer`):**
  - Lock and track on pulse arrival time (PAT), never on PTT. A measured PEP is held and taken off the whole transit trend at once, so the trend never switches between two quantities.
  - An arrival step of 25 ms or more between two beats that then holds is a camera or Bluetooth clock slip. Take it out and carry on.
  - Pressure follows `2 / gamma * ln(PAT0 / PAT)` with `gamma = 0.017` per mmHg.

---

## 4. Worker Epoch Isolation, Reconnect Hygiene & Persistence Guards

- **Reset Epoch Gating (`hooks/useBioEngine.ts`, `services/bio.worker.ts`):** Increment `engineEpochRef` in `resetEngine()` and attach `epoch` to `PROCESS_BEAT`, `PROCESS_BENTOV`, and `RESET_ENGINES`, echoed back on `RESULTS_READY`, `BENTOV_READY`, and `RESET_COMPLETE`. Check `epoch !== engineEpochRef.current` BEFORE clearing `isWorkerBusyRef` / `isBentovBusyRef`, and guard `RESET_COMPLETE` so queued post-reset beats are never clobbered.
- **Hardware vs Simulator Isolation (`App.tsx`, `hooks/useBioEngine.ts`):** Call `resetEngine()` and reset health/warmup timers across `> 12 s` BLE reconnect gaps, disconnect/idle/failed transitions, and `handleToggleSim` switches. Replay active `ecgBufferRef` and mirror optical/BP state when falling back to main-thread execution.
- **Recordings Are Stored as They Run (`services/recordingVault.ts`, `services/sessionRecorder.ts`):** the recorder holds at most the last 5 s; every piece goes to IndexedDB `heart-recordings`, paced by arriving data because browsers slow the timers of a hidden page. A Web Lock held by the recording page tells a running recording from one whose page died. A piece the browser refuses stays in memory and goes with the next one. One file holds 2 hours; a longer session runs on into the next part without losing a sample.
- **A Replay Is the Strap Again (`services/rawSampleBuffers.ts`, `FlightReplayController`):** replay and strap fill the same raw buffers through `appendEcg` / `appendAcc`. Samples keep the recording's own spacing at 2x, on a clock that never runs backwards and never falls behind the wall clock, so intervals measure the same at both speeds. Beats after a silence of more than `BEAT_GAP_MS` start over, live and in replay.
- **A Lost Strap Is Looked For (`services/heartLink.ts`):** only a first connect gives up after six tries. A strap that was up and drops out is tried every 12 s for 20 minutes, and for as long as a recording runs.
- **Nothing Reloads a Live Session (`services/liveSessionGate.ts`, `utils/lazyWithReload.ts`):** when a new build has replaced a file this page still needs, `ModuleShield` offers the reload instead.
- **Strict Real-Hardware Persistence:** Keep all `canPersist*` and `resolve*Provenance` guards strictly blocking writes during simulation, disconnect, warmup, `> 8 s` staleness, epoch rejection, or `> 20%` artifact epochs, while keeping safeguard logic silent under the hood (zero clinical scolding UI).

---

## 5. Visualizer Motion Smoothness, Mobile Layout & Audio

- **Smooth Waves (`WaveformFluid`, `Seismic`, Breath Phases):** Convert RR `ms` cleanly to BPM, extrapolate/glide seamlessly with zero drops across inter-beat pauses, advance breath via continuous phase accumulators, apply damped Y-auto-scaling without viewport jumps, and keep `Valve Motion` `canvasYDriftPx: 0`.
- **Two Clocks:** What carries information (traces, needles, the breathing guide) advances with the frame's `dt`. What only decorates (halos, glows, orbits, drifting cameras) uses `elapsed`, or `nowSec` in Alien, which stands still while motion is calm (`services/motionPreference.ts`: You, Look, or the device's Reduce Motion). A new animation picks one of the two; none reads `prefers-reduced-motion` itself.
- **Speeds That Change Are Added Up:** Never multiply a running clock by a speed that follows the heart or the breath: every change of speed then leaps, further the longer the page is open. Add `speed x dt` frame by frame (`createTravel` in Alien).
- **What Beats, Beats With the Heart:** Rings and halos that pulse read `beatGlow()` (`services/beatGlow.ts`), which swells on each beat the app receives. No pulse runs on a timer of its own.
- **One Steady Heart Rate:** Every displayed heart rate goes through `useShownHeartRate`: whole beats per minute, at most one change every two seconds, a dash without a heart. The demo heart reports its rate as a real H10 does, a 10 s running average (`services/strapHeartRate.ts`, checked against the recordings).
- **Numbers Turn Over Together (`services/calmReadout.ts`):** Digits on a screen change at most once every two seconds, all on the same tick, and at once while the person touches the app. Words change at once, but one that hovers on a boundary stands 2 s before it goes back, and a line of advice 6 s. The shared cards (`MetricReadout`, `CoachingCueBar`, `IntuitiveBentoCard`, `IntuitiveCommandBar`) do this themselves. Any other printed number goes through `useCalmReadout`, `CalmText` or `useCalmSnapshot`, and a number drawn in a chart through `calm(key, text)`. Traces, needles, countdowns and breathing cues are never held. A line that may wrap keeps its height with `useSteadyHeight`.
- **A Trace Keeps Its Scale (`services/steadyFrame.ts`):** The frame of a live trace moves only when the curve reaches its edge or has become much smaller, never a little with each breath.
- **Alien Shows the Heart That Is There:** The ribbon is the rate of each beat (middle one of the last three, from the ECG's R-peaks while they run), never the strap's 10 s average, which flattens the breath's swing. The star follows the pacer, or else the breath read from the beats (`breathPhase` in `services/breathRate.ts`), by hurrying or lingering. The formula heart (`computeDemoHeartRateBpm`) belongs to the guide and the tuner alone: with nobody connected the ribbon lies flat, nothing beats and nothing glows. A Peace Star keeps only measured values.
- **Mobile Day/Night Parity & Universal Audio:** Preserve non-overlapping mobile (`390x844`) headers/tabs with full Day and Night contrast parity and universal breath-locked ambient + CC0 acoustic multi-sample biofeedback across every chamber.

---

## 6. Guarded Regression Suites

- [tests/realH10Replay.test.ts](../tests/realH10Replay.test.ts) — Real Polar H10 recordings (rest, sleep, run, poor contact) replayed through the strap path and the shipped worker.
- [tests/cameraPulse.test.ts](../tests/cameraPulse.test.ts) & [tests/phoneHeartSource.test.ts](../tests/phoneHeartSource.test.ts) — Fingertip camera beats: timed on the video frame clock, dropped rather than filled in, delivered as BLE heart-rate packets. `isConnected` may mean camera; ask `getPhoneHeartKind()`. The camera never supplies ECG or chest motion.
- [tests/fullRepoDspVerification.test.ts](../tests/fullRepoDspVerification.test.ts) — Stages 1–4 end-to-end polar protocol, HRF/spectral/resonance, 3D orientation/SCG, and nonlinear/distributional invariants.
- [tests/polarEcgUpgrade.test.ts](../tests/polarEcgUpgrade.test.ts) & [tests/polarH10AccuracyUpgrade.test.ts](../tests/polarH10AccuracyUpgrade.test.ts) — Packet-1 anchoring, PMD bit-unpacking, QRS polarity, SQI gating, and HRV estimators.
- [tests/chestMotionTiming.test.ts](../tests/chestMotionTiming.test.ts) — No valve timing, PEP or heart rate from a strap that feels nothing; steady cuff-matched pressure through sensor changes.
- [tests/strapFilter.test.ts](../tests/strapFilter.test.ts), [tests/qtTracker.test.ts](../tests/qtTracker.test.ts), [tests/twaPattern.test.ts](../tests/twaPattern.test.ts) & [tests/breathRate.test.ts](../tests/breathRate.test.ts) — Known waves and real recordings: right QT for flat T waves, and no pattern, unsteady QT or breath made out of noise.
- [tests/demoHeart.test.ts](../tests/demoHeart.test.ts) — The demo heart read by the app's own instruments has natural PR, QRS, QTc and valve timing in every preset.
- [tests/seismicDsp.test.ts](../tests/seismicDsp.test.ts) & [tests/bentovDsp.test.ts](../tests/bentovDsp.test.ts) — SCG valve detection, Weissler LVET windows, and Bentov thoracic resonance.
- [tests/recordingVault.test.ts](../tests/recordingVault.test.ts), [tests/sessionRecorder.test.ts](../tests/sessionRecorder.test.ts) & [tests/heartLink.test.ts](../tests/heartLink.test.ts) — A recording outlives its page and a full disk, replays the same heart at 1x and 2x, and a lost strap comes back without a tap.
- [tests/alienLiveHeart.test.ts](../tests/alienLiveHeart.test.ts) — Alien's ribbon swings as far as the heart does, and the breath's place is found on the demo heart and on real recordings.
- [tests/calmMotion.test.ts](../tests/calmMotion.test.ts) — Calm motion, halos on real beats, flows that never leap, and a demo heart rate that matches a real strap's own reports.
- [tests/beatSwing.test.ts](../tests/beatSwing.test.ts) — Every beat filter keeps all beats of deep, slow breathing and still takes out early ones.
- [tests/calmReadout.test.ts](../tests/calmReadout.test.ts) & [tests/steadyFrame.test.ts](../tests/steadyFrame.test.ts) — Numbers that turn over on one tick, words that do not flicker, and a trace whose scale stands still.
- [tests/performanceGuardrails.test.ts](../tests/performanceGuardrails.test.ts) — Performance invariants in [PERFORMANCE_CONTRACT.md](PERFORMANCE_CONTRACT.md).
