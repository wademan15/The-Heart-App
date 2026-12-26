# HANDOFF — Antigravity (Hermes) to Claude

- **Branch:** `antigravity-sync` (branched from `main` at `0fe2352`)
- **Date:** 2026-12-26
- **Remote:** `https://github.com/wademan15/The-Heart-App.git` (`HEAD...origin/main`: `0 ahead / 0 behind`; `git fetch origin` updated only `origin/gh-pages` `bcff735...ffe8f7c`)
- **Verified Baseline (pre-commit on this branch):**
  - `npm run typecheck`: exit `0` (`0` TypeScript errors)
  - `npm test`: exit `0` (`738/738` passing, `0` failures)
  - `npm run build`: exit `0` (Vite production build in `10.56s`)
- **Sync Safety Contracts:** Read [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md), [docs/PERFORMANCE_CONTRACT.md](docs/PERFORMANCE_CONTRACT.md), and [docs/DSP_AND_HARDWARE_CONTRACT.md](docs/DSP_AND_HARDWARE_CONTRACT.md) before modifying matching subsystems so `PERF` and `LM-001` through `LM-007` invariants do not regress.

---

## 1. What Changed Since Nov 29, 2026

Span: `48f3f94` (2026-11-29) -> `0fe2352` (2026-12-25), **138 commits** on `main`, plus updated project rule files on `antigravity-sync`.

- **GitHub Pages CI & 3D Alien Mode / 5-Chamber Temple (`8b1bb02`..`844bc4d`, Dec 4-6):**
  - Added GitHub Pages auto-deploy workflow (`48f3f94`, `8b1bb02`) targeting `https://wademan15.github.io/The-Heart-App/`.
  - Built 5-Chamber Temple (25 looks): Chamber I blown-glass & molten-gold WebGL visualizers (`1c9750c`, `366c9a0`, `647925f`, `125482d`), Chamber III optical glassmorphic Buckberg/Torrent-Guasp HVMB heart (`f8a8bd7`, `2a5816d`), 2.5D analytical `smin` SDF optimization (`a194f97`, `6efa51d`), Horizon Harp 1:1 trail sync (`07f8641`, `844bc4d`).
  - Added performance guardrails (`db1f33e`, `d572eb0`, `21e8d94`, [docs/PERFORMANCE_CONTRACT.md](docs/PERFORMANCE_CONTRACT.md)) eliminating Optimus `high-performance` stalls, `< 264px` 2D bloom CPU readbacks, stacked `EffectComposer`+`UnrealBloomPass`, and post-deploy chunk skew.
- **Universal Audio Biofeedback & Sound Studio (`570d8f9`..`9131bce`, Dec 5-10):**
  - Added 50 CC0 acoustic/nature/animal assets, 50 presets, physiological Bio-Routing DSP, and unified Sound Studio across all modules (`4458c87`, `4a313b1`, `9ea851a`).
  - Fixed Web Audio `LM-005` stability bugs (`d4af1ba`, `8dd5068`, `c7b20fb`): removed positive `Q > 0 dB` feedback resonance on `lowpass`/`highpass` filters (using `-3.0103 dB` Butterworth / `-3.5 dB` overdamped) and replaced cross-coupled `4x4` `DelayNode` FDN cycles with decoupled `1x1` Moorer damped combs with channel-mute-gated FX sends.
- **Polar H10 BLE/PMD Protocol & Full 87-File Mathematical DSP Verification (`f932214`, `15c5722`, `bd7568d`, `d07df4e`, `c7b20fb`, `0944131`, `a133bcd`, `44fa152`, Dec 8-13):**
  - Completed full-repository Polar H10 PMD protocol and 87-file HRV/spectral/nonlinear/ECG/SCG audit (documented in [docs/DSP_AND_HARDWARE_CONTRACT.md](docs/DSP_AND_HARDWARE_CONTRACT.md)).
  - Added raw Polar H10 session flight recorder with live replay (`services/sessionRecorder.ts`, `tests/sessionRecorder.test.ts`, `44fa152`).
  - Hardened CSV exporters against invalid timestamps, `NaN`, and formula injection (`0944131`, `a133bcd`).
  - Added reusable Playwright mobile/motion live QA script (`scripts/live-qa.mjs`, `.agents/skills/heart-live-qa/SKILL.md`, `c98f18a`).
- **Visualizer Smoothness, 45/45 Intuitive Bento UX & 20 Materiality-First Luxury Themes (`fe5d12e`..`befc48b`, Dec 8-22):**
  - Fixed zero-drop `WaveformFluid` interpolation, RR-ms to BPM conversion, continuous breath phase accumulators, damped Y-auto-scaling, and zero SCG bounce (`5a8e14e`, `860189c`).
  - Upgraded all `45/45` tabs across `11/11` suites to top-first Intuitive Bento with `LM-006` above-the-fold command bars and `md:` 2-column grids (`6c39bb8`..`346141a`), plus `LM-007` circular dial geometry guard (`45f2c84`, `tests/intuitiveDialTextGeometry.test.ts`).
  - Shipped `20` curated materiality-first luxury themes (`253eab4`, `befc48b`) with WebP backdrops, 9 material classes, polychromatic waves, sculpted dials, and `--ht-*` CSS tokens.
- **Onboarding UX Overhaul & 5-Footer-Tab Shell Redesign (`367e51c`..`0fe2352`, Dec 22-25):**
  - Shipped Stages 1-3 UX polish (`367e51c`, `c238462`, `9166b8b`, `388523b`, `56f8f50`): calm front door, honest sensor states, Sweet-Spot wizard, session complete journal, unified mute, 5-chamber guides, everyday search, instant mobile 3D, and blind trial BPM mask.
  - Note: unapproved design-intuition passes 1-5 (`33a4d7d`..`e323bd1`) were reverted in `61fe4ef` back to `56f8f50`.
  - Shipped 5-footer-tab shell (`c4a85b7`): `components/shell/AppFooterNav.tsx`, `components/shell/JourneyHubView.tsx`, `components/shell/LabHubView.tsx`, `components/shell/YouHubView.tsx`, quiet header Breath Pacer popover (`components/shared/HeaderBreathPacerPopover.tsx`), and portal per-module audio (`components/shared/ModuleAudioPopover.tsx`).
  - Clamped Breath Pacer and Sound Studio popovers above footer nav (`4556845`), vertically centered header wordmark on desktop/mobile (`41c602e`), added chord-bound balance dial captions (`services/dialCaption.ts`) while restoring Home live feedback/tips/How-to-Use (`24b63b5`), and bound header Breath Pacer pill and shell popovers to `--ht-*` theme tokens (`0fe2352`).
- **Workspace Rules Sync Included on `antigravity-sync`:**
  - Updated `AGENTS.md` (baseline refreshed from `568/568` to `723/723` / `d21046f` and scoped Turn-1 preview auto-open rule to HeArt App requests).
  - Updated `.agents/rules/project-rules.md` (added Workflow section and tagged anti-patterns with `[PERF]` and `[LM-001]`..`[LM-007]`).

---

## 2. How the Polar H10 Fix Works

Primary commits: `f932214`, `15c5722`, `c7b20fb`, `44fa152`. Full contract: [docs/DSP_AND_HARDWARE_CONTRACT.md](docs/DSP_AND_HARDWARE_CONTRACT.md).

- **Shared Onboard Crystal Clock Lock (`services/polarPmd.ts`):**
  - `readPolarTimestampNs` reads 64-bit unsigned little-endian PMD timestamps (bytes 1..8) into `BigInt` via two 32-bit reads.
  - `PolarClockSync.align` and `alignSharedHwTime` / `resetSharedHwTime` lock ECG (`0x00`, 130 Hz 24-bit signed LE) and ACC (`0x02`, 200 Hz `+/-2G` default for resting SCG valve vibration, 50 Hz `+/-8G` fallback) to one shared H10 crystal epoch regardless of module mount order or BLE queue jitter.
- **Packet-1 Anchor & Finite Non-Positive `hwT`:**
  - Packet 1's final sample anchors at `hwEndMs === 0`, so Packet-1 samples span `[-553.85..0] ms`.
  - Out-of-order ECG/ACC interleaving `< 5 s` does not reset `originHwNs`; only genuine `> 5 s` backward crystal reboots reset it.
  - All consumers (`services/ecgDsp.ts`, `services/seismicDsp.ts`, `alignSharedHwTime`, `SeismicAnalyzer.lastHwT`) check `typeof hwT === 'number' && Number.isFinite(hwT)` instead of `hwT > 0`.
- **Contiguous Inter-Frame Timing & Crystal Rates:**
  - `parsePolarEcgPacket` and `parsePolarAccPacket` distribute samples across exact inter-frame `dtMs = deltaMs / sampleCount` (matching Polar `PmdTimeStampUtils`).
  - Reports crystal-derived `measuredEcgHz` (~130 Hz) and `measuredAccHz` (~200 Hz) rather than packet-boundary counters, plus `pmdDroppedPackets`, `bleLatencyMs`, and `bleJitterMs`.
- **Variable-Width PMD TLV Control Point (`buildStartCommandFromSettings`, `reconfigureAcc`):**
  - Encodes `1B` `CHANNELS (0x04)`, `2B` rate/resolution/range, `4B` `RANGE_MILLIUNIT (0x03)`, and skips read-only `4B` `FACTOR (0x05, 0x0A)` and `16B` `SECURITY (0x06)`.
  - Applies rate/range settings before `startStream` inside `reconfigureAcc`.
- **R-Peak, ECG Zero-Lag & 3D Chest Orientation (`services/ecgDsp.ts`, `services/seismicDsp.ts`, `services/ppgBus.ts`, `services/opticalGate.ts`, `components/modules/spark/sparkPepEngine.ts`):**
  - Enforces `220 ms` refractory R-peak deduplication in `pushRPeak` and `emitRPeak`.
  - Never feeds `1 Hz` `BLE_HRS` packet-arrival timestamps into SCG PEP (`kinematic.notifyRPeak`) or optical PPG PTT.
  - Keeps zero-lag `tOut = tIn` on crystal-clocked ECG with adaptive `estDtMs` PLL fallback on host timestamps, plus multi-beat QRS polarity lock in `SparkPepEngine`.
  - Anchors 3D SCG/Bentov PCA to sternal `+Z` outward polarity across upright, forward-lean, and supine postures, keeping non-mutating gravity-compensated stillness and the `ECG_GATED` `R -> AO` (`RJ`) PEP contract.
  - Guards optical `start()` / `stop()` races with `startToken` and explicit `MediaStreamTrack.stop()`.
- **Worker Epoch Isolation, Reconnect Hygiene & Strict Hardware Persistence (`hooks/useBioEngine.ts`, `services/bio.worker.ts`, `App.tsx`):**
  - `engineEpochRef` increments on `resetEngine()` and echoes `epoch` on `PROCESS_BEAT`, `PROCESS_BENTOV`, `RESET_ENGINES`, `RESULTS_READY`, `BENTOV_READY`, and `RESET_COMPLETE`.
  - Checks `epoch !== engineEpochRef.current` before clearing `isWorkerBusyRef` / `isBentovBusyRef`, preventing stale post-reset worker payloads from leaking across epochs.
  - Resets cleanly on `> 12 s` BLE reconnect gaps, disconnect/idle/failed transitions, and simulator toggles; replays active `ecgBufferRef` on main-thread fallback.
  - Silent `canPersist*` and `resolve*Provenance` guards block baseline/journal writes during simulation, disconnect, warmup, `> 8 s` staleness, epoch rejection, or `> 20%` artifact epochs without clinical scolding banners on the UI.
- **Flight Recorder & Regression Coverage:**
  - `services/sessionRecorder.ts` captures raw Polar H10 sessions for offline replay (`tests/sessionRecorder.test.ts`).
  - Guarded by `tests/polarEcgUpgrade.test.ts`, `tests/polarH10AccuracyUpgrade.test.ts`, `tests/seismicDsp.test.ts`, `tests/bentovDsp.test.ts`, and `tests/fullRepoDspVerification.test.ts`.

---

## 3. What's Broken / Known Open Issues

- **Pending Physical Hardware Verification:** A 5-minute live session wearing a physical Polar H10 chest strap on `https://wademan15.github.io/The-Heart-App/` has not yet been completed to validate real skin-contact electrode recovery, breath cadence convergence, and resting sternum SCG stillness.
- **390px Mobile Warm-Up Canvas Text Grazing:** In `components/modules/PrimaryBiofeedbackDashboard.tsx`, before the first beat wave arrives on `390px` mobile viewports, the warm-up canvas text string slightly grazes left/right edges (needs shortening or wrapping).
- **Time Perception Narrow-Canvas Label Overlap (~440px):** Spoke labels (`+ Time Stretched` / `- Time Flew By`) overlap `2.0x` / `0.7x` ticks at ~`440px` canvas width.
- **Two-Heart Sync Desktop Header Truncation:** `rightHeader` truncates the `In step 3% cal` readout on desktop.
- **Calm Journal Progress Curve Overlap:** Saved Calm Progress Curve bottom-right timestamp (`05:30 PM`) overlaps the `SIM` badge.
- **Intermittent Test Flake:** `tests/heartLink.test.ts` occasionally exhibits a timer flake under parallel load (passes cleanly on rerun; passed `738/738` on this verification run).
- **Important Note for Merging:** Keep all `PERF` invariants (no `powerPreference: high-performance`, 2D bloom canvas `>= 264x264 px`, no `EffectComposer`+`UnrealBloomPass` in Alien stages, no `cdn.tailwindcss.com`) and `LM-001`..`LM-007` invariants intact (including `tests/intuitiveDialTextGeometry.test.ts` and `tests/performanceGuardrails.test.ts`).

---

## 4. What Antigravity (Hermes) Is Working On Now

- Just completed the 5-footer-tab shell redesign (`c4a85b7`), popover footer clamping (`4556845`), header wordmark vertical centering (`41c602e`), chord-bound balance dial captions & restored Home live feedback/tips/How-to-Use (`24b63b5`), and `--ht-*` token binding on the header Breath Pacer pill and shell popovers (`0fe2352`).
- Publishing this `antigravity-sync` handoff branch so Claude can review and integrate cleanly without pushing directly to `main`.
- Next up after sync:
  1. Run the 5-minute physical Polar H10 chest-strap session on live GitHub Pages.
  2. Fix the four minor narrow-viewport UI overlaps listed in Section 3.
