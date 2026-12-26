---
trigger: always_on
description: Reglas Obligatorias y Anti-Patrones — HeArt App
---
# Reglas Obligatorias del Proyecto (HeArt App)
Estas reglas han sido registradas en Obsidian Second Brain y son de OBLIGATORIO CUMPLIMIENTO en cada intervencion del agente en este workspace:
## Condiciones y Flujo de Trabajo
- **[Heart App] Deployment & Preview Workflow (MANDATORY):** Never spin up localhost dev servers for previews. Always commit, push to `main`, wait for GitHub Actions Pages deploy to finish, and preview/verify on the live GitHub Pages HTTPS URL (`https://wademan15.github.io/The-Heart-App/`).
- **[Heart App] Auto-Open Preview Browser on Turn 1 (PRE-APPROVED):** On the first turn of every new chat in `HeArt App` when the user's request relates to HeArt App (skip for unrelated Obsidian/meta chats), immediately open `https://wademan15.github.io/The-Heart-App/` in the built-in preview browser unless a tab for that URL is already open.
- **Zero Clinical Scolding UI:** Keep all DSP safeguards silent under the hood; never plaster "guardrails" or "hardware gates" banners across the main UI.
- **Universal Audio Biofeedback:** Never segregate "Eyes-Closed" into separate modules, chapters, or presets; audio-only meditative biofeedback belongs across every chamber and console.
- **Clean Naming & Dual-Lens Defaults:** Use clean natural product labels (never reference song/artist names). Default to human-readable Intuitive language; keep technical acronyms/equations inside Empirical mode.

## Anti-Patrones y Trampas Prohibidas (Errores Recurrentes)
- **PROHIBIDO:** [PERF] Never use `powerPreference: high-performance` on `WebGLRenderer` (causes Optimus PCIe stalls), never allocate 2D bloom canvases `< 264x264 px` (triggers `glReadPixels` CPU fallback), never stack `EffectComposer`+`UnrealBloomPass` in Alien stages, and never load `cdn.tailwindcss.com` at runtime.
- **PROHIBIDO:** [LM-001/LM-002] Never mount popovers or menus inside `overflow-hidden` visualizer cards, never wrap self-scrolling dialogs (like `AlienAudioMixerPopover`) inside a second `overflow-y-auto` container, and never duplicate global header audio controls inside visualizer canvas toolbars.
- **PROHIBIDO:** [LM-003/LM-004] Never pair `flex-1` (without explicit height bounds) with a full-size `<canvas>` inside a `flex-col` card (causes `2:1` intrinsic canvas aspect-ratio height bloat overriding `h-48`/`h-60`), and never ship interactive popovers without Playwright open-state bounding-box verification against ancestor overflow clipping across `390px`, `960px`, and `1280px`.
- **PROHIBIDO:** [LM-005a] Never set positive `Q > 0 dB` on Web Audio `lowpass`/`highpass` filters inside feedback loops (`Q` is in dB; use `-3.0103 dB` Butterworth or `-3.5 dB` overdamped), and never let dual-bank delay crossfades share an internal feedback summing node.
- **PROHIBIDO:** [LM-005b] Never wire cross-coupled `N x N` `DelayNode` FDN cycles in native Web Audio (Blink DFS 128-sample cycle back-edge shifts break Hadamard orthogonality and cause ~234 Hz self-oscillation); use decoupled `1x1` Moorer damped combs with passive `DAMPED_LOOP_Q_DB` (`-3.5 dB`) filters and gate all per-voice wet/shimmer/tape sends on channel mute.
- **PROHIBIDO:** [LM-006] Never place primary Start/Stop/Pacer/Sweep action buttons or mode switchers in a bottom dock below charts (off-screen below the viewport fold); always anchor primary controls above visuals in a top command bar (`rect.bottom <= viewportHeight - 24` across `390px`, `960px`, `1280px`) and break 2-column Intuitive Bento visuals at `md:` (`768px`) rather than `lg:` (`1024px`).
- **PROHIBIDO:** [LM-007] Never render multi-letter words with descenders (`Ready`, `Standby`, `Tuning`) at digit font sizes or stack 3 lines inside circular dial canvases: strictly render max 2 lines (digits/`%` or `--` above, uppercase label below with `>= 8px` gap and chord-bounded `maxWidth`), put tier badges in card `rightHeader`, enforce `tests/intuitiveDialTextGeometry.test.ts`, and inspect 1:1 native dial element crops in Playwright QA.
