---
name: heart-live-qa
description: Verify HeArt App mobile layout, Day/Night contrast, and live canvas motion smoothness on https://wademan15.github.io/The-Heart-App/. Use after deploying UI, CSS, header, tab, or visualizer changes, or when auditing visual or motion regressions.
---

Run live post-deploy verification against `https://wademan15.github.io/The-Heart-App/` using `scripts/live-qa.mjs`.

## Steps

1. Confirm the latest commit finished deploying (`Deploy app to GitHub Pages` and `pages build and deployment` both `completed` + `success`) and the live HTML serves the updated `index-*.js` hash.
2. Run the live QA script (pass a scratch output directory outside the repo so no untracked PNGs enter git):
   - Fast regression check (~35s, default after routine UI/visualizer deploys):
     `node scripts/live-qa.mjs --mode quick --out "<scratchDir>"`
   - Full Lab sweep (~10 min, opens every module tab in every Lab suite; use for broad visual or theme audits):
     `node scripts/live-qa.mjs --mode full --out "<scratchDir>"`
   - Full mode also reads every chart label in both lenses at 390 and 1440 px and fails on any that is cut off, overlapping another or under 9 px. Run only that part (~6 min) with `--mode labels`.
   - Before a push, add `--build dist` to check a local build with no server (build it with `BASE_PATH=/The-Heart-App/`).
   - Add `--theme night` when verifying Dark Mode changes.
3. Inspect the JSON output and view every saved filmstrip PNG in `<scratchDir>` with `read_file`.
4. Confirm every gate is green before reporting done:
   - `pageErrors` is empty.
   - `docOverflow` is `false`, `squishedHeaders` is `0`, `clippedTablists` is `0`.
   - In full mode, `Lab module coverage` has `openedModules` equal to `expectedModules` (the run fails if a suite or module is missing, crashes, or none are found).
   - Every `Chart labels` view has an empty `labelIssues`.
   - `Heart & Breath Wave` has `flags: []` and visually renders smooth unclipped sine waves.
   - `Valve Motion` has `canvasYDriftPx: 0` (zero vertical layout bounce).
   - No unintended `DARK_IN_DAY`, `SCALE_PUMP`, `JUMP_SPIKE`, or `VERTICAL_CLIFF` flags remain on touched visualizers.
