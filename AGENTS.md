# Project Rules — HeArt App

- **Current Verified Baseline:** Live at `https://wademan15.github.io/The-Heart-App/` (commit `d21046f`, 2026-12-22). Full 87-file Polar H10 BLE/PMD + mathematical DSP audit, visualizer smoothness/mobile Day-Night overhaul, breath-locked CC0 acoustic audio, `45/45` Intuitive Bento tabs across `11/11` suites, and `20` curated selectable themes are complete and passing (`723/723` unit tests, `0` TS errors, clean Vite build, `225/225` LM-006 sweep). Next live check: 5-minute physical Polar H10 chest-strap session.
- **[Heart App] Deployment & Preview Workflow (MANDATORY):** Never spin up localhost dev servers for previews. Always commit, push to `main`, wait for GitHub Actions Pages deploy to finish, and preview/verify on `https://wademan15.github.io/The-Heart-App/`.
- **[Heart App] Auto-Open Preview Browser on Turn 1 (PRE-APPROVED):** On the first turn of every new Antigravity chat in `HeArt App` when the user's request relates to HeArt App (skip for unrelated Obsidian/meta chats), immediately open `https://wademan15.github.io/The-Heart-App/` in the built-in preview browser unless a tab for that URL is already open.
- **Discuss Before Editing:** On design questions or planning discussions, reply concisely first and wait for explicit approval before editing code or deploying.
- **Pre-Commit Verification Gate (MANDATORY):** Run `npm run typecheck`, `npm test`, and `npm run build` cleanly (`exit 0`) before committing any edit.
- **Product, Language & Audio Standards:**
  - Default to calm, human-readable Intuitive language with rich live visuals; keep technical equations and acronyms inside Empirical mode.
  - Keep all DSP safeguards silent under the hood; never place "guardrails" or "hardware gates" banners on the main UI.
  - Use clean product naming; never name presets, modes, or UI features after reference songs, artists, or inspiration examples.
  - Keep audio-only meditative biofeedback universal across every chamber and console (never isolate "Eyes-Closed" into separate modules or presets).
  - Keep formatting strictly emoji-free across code, docs, commits, and responses.
- **Domain Contracts (Read Before Editing Matching Files):**
  - WebGL, Three.js, `components/alien/`, Canvas bloom, `beatPipeline.ts` IPC, or Tailwind CSS: obey [docs/PERFORMANCE_CONTRACT.md](docs/PERFORMANCE_CONTRACT.md).
  - Polar H10 BLE/PMD, ECG/SCG/ACC, HRV/spectral/nonlinear DSP, Web Worker resets, simulator/hardware isolation, or visualizer motion: obey [docs/DSP_AND_HARDWARE_CONTRACT.md](docs/DSP_AND_HARDWARE_CONTRACT.md).
  - UI, CSS, header, tab, theme, or visualizer changes: verify live after deploy via [.agents/skills/heart-live-qa/SKILL.md](.agents/skills/heart-live-qa/SKILL.md) (`node scripts/live-qa.mjs`).
