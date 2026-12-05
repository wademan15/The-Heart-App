---
trigger: always_on
description: Mandatory project rules for HeArt App
---

# Project Rules — HeArt App

- **[Heart App] Deployment & Preview Workflow (MANDATORY):** Never spin up localhost dev servers for previews. Always commit, push to `main`, wait for GitHub Actions Pages deploy to finish, and preview/verify on the live GitHub Pages HTTPS URL (`https://wademan15.github.io/The-Heart-App/`).
- **[Heart App] Auto-Open Preview Browser on Turn 1 (PRE-APPROVED):** On the first turn of every new chat in `HeArt App`, immediately open `https://wademan15.github.io/The-Heart-App/` in the built-in Antigravity preview browser (`browser` subagent) unless a preview tab for that URL is already open. This read-only preview action is pre-approved and exempt from the Plan-First gate.
- **Zero Clinical Scolding UI:** Keep all DSP safeguards silent under the hood; never plaster "guardrails" or "hardware gates" banners across the main UI.
- **Universal Audio Biofeedback:** Never segregate "Eyes-Closed" into separate modules, chapters, or presets; audio-only meditative biofeedback belongs across every chamber and console.
- **Performance Contract (MANDATORY):** Strictly obey every invariant in [docs/PERFORMANCE_CONTRACT.md](docs/PERFORMANCE_CONTRACT.md) (no `powerPreference: 'high-performance'`, no `UnrealBloomPass`/`EffectComposer` in `components/alien/`, unified master rAF via `renderStepRef`, 2D bloom backing `>= 264x264`, `THREE.DynamicDrawUsage` on animated buffers, `<= 360`-beat stationary window & slimmed Worker IPC, and build-time Tailwind CSS). Run `npm test` (including `tests/performanceGuardrails.test.ts`), `npm run typecheck`, and `npm run build` before committing any edit.
