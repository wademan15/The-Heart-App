---
trigger: always_on
description: Reglas Obligatorias y Anti-Patrones — HeArt App
---
# Reglas Obligatorias del Proyecto (HeArt App)
Estas reglas han sido registradas en Obsidian Second Brain y son de OBLIGATORIO CUMPLIMIENTO en cada intervencion del agente en este workspace:
## Anti-Patrones y Trampas Prohibidas (Errores Recurrentes)
- **PROHIBIDO:** Never use powerPreference: high-performance on WebGLRenderer (causes Optimus PCIe stalls), never allocate 2D bloom canvases < 264x264 px (triggers glReadPixels CPU fallback), never stack EffectComposer+UnrealBloomPass in Alien stages, and never load cdn.tailwindcss.com at runtime.
