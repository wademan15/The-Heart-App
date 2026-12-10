---
trigger: always_on
description: Reglas Obligatorias y Anti-Patrones — HeArt App
---
# Reglas Obligatorias del Proyecto (HeArt App)
Estas reglas han sido registradas en Obsidian Second Brain y son de OBLIGATORIO CUMPLIMIENTO en cada intervencion del agente en este workspace:
## Anti-Patrones y Trampas Prohibidas (Errores Recurrentes)
- **PROHIBIDO:** Never use powerPreference: high-performance on WebGLRenderer (causes Optimus PCIe stalls), never allocate 2D bloom canvases < 264x264 px (triggers glReadPixels CPU fallback), never stack EffectComposer+UnrealBloomPass in Alien stages, and never load cdn.tailwindcss.com at runtime.
- **PROHIBIDO:** Never mount popovers or menus inside overflow-hidden visualizer cards, never wrap self-scrolling dialogs (like AlienAudioMixerPopover) inside a second overflow-y-auto container, and never duplicate global header audio controls inside visualizer canvas toolbars.
- **PROHIBIDO:** Never pair flex-1 (without explicit height bounds) with a full-size <canvas> inside a flex-col card (causes 2:1 intrinsic canvas aspect-ratio height bloat overriding h-48/h-60), and never ship interactive popovers without Playwright open-state bounding-box verification against ancestor overflow clipping and desktop/mobile viewports.
