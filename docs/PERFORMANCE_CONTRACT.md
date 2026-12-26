# HeArt App Performance Contract

**Rule:** ZERO visual fidelity regressions AND ZERO frame-time, GPU-compositor, Worker IPC, or runtime-CSS regressions on any future commit. Every rule below is automatically enforced by `tests/performanceGuardrails.test.ts` on `npm test`.

---

## 1. WebGL Contexts & Optimus Hybrid-GPU Policy
- **Never specify `powerPreference: 'high-performance'`** in any `new THREE.WebGLRenderer(...)` call. On Hybrid/Optimus gaming laptops (Intel/AMD iGPU driving the display panel + NVIDIA RTX dGPU), requesting `'high-performance'` forces ANGLE onto the dGPU while Chromium Viz composites on the iGPU, stalling every frame on cross-adapter PCIe copies and `IDXGIKeyedMutex`. Always use `powerPreference: 'default'`.
- **Disable swapchain MSAA on post-processed WebGL stages** (`antialias: false`) when compositing via `FastHdrBloomPipeline`. Hardware MSAA backbuffers only receive a flat 2-triangle composite quad and waste full-res MSAA resolve bandwidth.
- **No `EffectComposer` + `UnrealBloomPass` + `OutputPass` stacks in `components/alien/`**. Use `FastHdrBloomPipeline` (`components/alien/fastHdrBloom.ts`), which renders once into an `RGBA16F` target (`stencilBuffer: false`), computes a 4-mip Dual-Kawase downsample + 3-mip tent upsample, and fuses HDR + bloom composition with Three r182 `ACESFilmicToneMapping` and sRGB encoding directly onto the default framebuffer.
- **Precompile & lazy-load optional geometry:** Call `renderer.compile(scene, camera)` after scene construction and lazy-initialize hidden toggles (such as `dtTracts` / `biventricular` fiber overlays) only when toggled on.

## 2. Single Unified `requestAnimationFrame` & 120 FPS Pacing
- `AlienTempleStage` owns the **single master `requestAnimationFrame(tick)` loop**, capped at `120 FPS` (`MIN_FRAME_INTERVAL_MS = 6.2` ms) so 240 Hz displays never saturate ANGLE's swapchain queue (`maxFrameLatency`).
- Active 3D stages (`AlienHorizonGlass3D`, `AlienGlassHeart3D`) MUST accept `renderStepRef` and surrender standalone rAF loops when mounted inside `AlienTempleStage`.
- Mutate a single persistent `frameObjRef` in place each tick instead of allocating a 52-field `AlienRenderFrame` object every frame; keep `createFrameClock` checking `(f === lastFrame && f.nowSec === lastNowSec)`.
- Shrink the hidden 2D canvas to `1x1` while a 3D stage is active, and drive SVG glyphs via GPU compositor `style.transform = scale(...)` instead of DOM attribute mutations (`setAttribute('r', ...)`). Throttle HUD pointer wake events (`>= 250` ms).

## 3. 2D Canvas GPU-Resident Bloom Floor
- Every offscreen canvas inside `OpticalBloomPass` (`components/alien/renderers/alienBloom.ts`) MUST allocate `>= 264x264` pixels (`>= 69,696` px > Chromium Blink's `65,792` px GPU-acceleration threshold) and use `imageSmoothingQuality = 'low'` bilinear filtering. Never allow tiny canvases that trigger synchronous `glReadPixels` GPU-to-CPU readbacks.

## 4. Dynamic WebGL Buffer Contracts
- Every `THREE.BufferAttribute` mutated in per-frame animations (`position`, `normal`) MUST call `.setUsage(THREE.DynamicDrawUsage)`.
- Concentric tubes and shells (e.g., Look I-A glass + core, `moltenHelix` + `auraMesh`) share Bishop parallel-transport centerlines or GPU vertex-shader offsets (`uAuraExpand`) rather than recomputing redundant geometry on the CPU.

## 5. Worker IPC Payload & Stationary Solver Bounds
- All O(N^2) / high-cost stationary nonlinear solvers in `services/beatPipeline.ts` (`computeResilienceMSE`, `computeMbdCplFromRr`, `computeIciPrecisionTfd`, `computeCgsa`, `computeAdvancedComplexity`, `computeMaestriNonlinear`, `computeDistAndRateEntropy`, `computeTakensInfoFlow`) MUST operate on `stationaryNn = cleanNn.slice(-360)`.
- Under `slimVisualArrays: true`, `runBeatPipeline` strips unused 2D/3D matrices (`rqa.matrix`, `mbdCpl.surface`, `poincareExtended.grid16x16`, `lorenz.points`), clears `rawSignal`, clears `vagalVisuals` unless `vagal_age`/`master_vagal_hub` is active, and caps `signal` (`1200` for `strata`, `260` for `holistic_dashboard`/`mayer`, `0` otherwise).
- Closed UI panels (`CommandPalette` when `!isOpen`) must short-circuit memoized list derivation, and unused React state (`EMPTY_WAVEFORM`, `EMPTY_VAGAL_VISUALS`) must preserve reference identity.

## 6. Build-Time CSS (Zero Runtime Tailwind CDN)
- Tailwind CSS MUST be compiled at build time (`tailwind.config.js`, `postcss.config.js`, `index.css` imported in `index.tsx`).
- Never reintroduce `<script src="https://cdn.tailwindcss.com">` or an external `<script type="importmap">` in `index.html`.

## 7. Offline Shell & Update Safety
- `build/heartPwaPlugin.ts` writes the list of files stored at install (HTML, JS, CSS, fonts, icons, the default backdrop). **That list MUST NOT include audio.** Audio and other backdrops are stored on first use, keyed by content.
- `services/pwa/sw.ts` MUST NOT call `skipWaiting()` outside its `SKIP_WAITING` message handler. A new version always waits for the page to let it in.
- **An update MUST NOT reload the page while `liveSessionGate` (`services/liveSessionGate.ts`) is on.** Any new kind of session that a reload would interrupt sets its own reason on the gate.
- Fonts come from `public/fonts/` through `styles/fonts.css`. Never reintroduce a third-party font host.
- After a deploy, a browser that already had the app shows the old build for a few seconds, then refreshes itself once when idle. The footer commit is the truth. A fresh browser context always gets the newest build. Opening the site with `?nosw` removes the offline copy.
- `tests/pwaOfflineShell.test.ts` enforces this section.
