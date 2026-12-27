import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  MIN_CHART_FONT_PX,
  chartIssueKey,
  installChartTextRecorder,
  readChartTextIssues
} from './chartTextAudit.mjs';
import { evaluateMobilePictureFit, isExpectedNoPicture } from './mobilePictureFit.mjs';

const require = createRequire(import.meta.url);

function parseArgs(argv) {
  const opts = {
    url: 'https://wademan15.github.io/The-Heart-App/',
    mode: 'quick',
    theme: 'day',
    viewport: '390x844',
    warm: 60,
    warmSet: false,
    build: '',
    out: path.join(os.tmpdir(), 'heart-live-qa')
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url' && argv[i + 1]) opts.url = argv[++i];
    else if (a === '--mode' && argv[i + 1]) opts.mode = argv[++i];
    else if (a === '--theme' && argv[i + 1]) opts.theme = argv[++i];
    else if (a === '--viewport' && argv[i + 1]) opts.viewport = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (a === '--warm' && argv[i + 1]) {
      opts.warm = Number(argv[++i]);
      opts.warmSet = true;
    } else if (a === '--build' && argv[i + 1]) opts.build = path.resolve(argv[++i]);
  }
  const [wStr, hStr] = opts.viewport.split('x');
  opts.width = Math.max(320, Number(wStr) || 390);
  opts.height = Math.max(480, Number(hStr) || 844);
  return opts;
}

function loadPlaywright() {
  try {
    return require('playwright');
  } catch {
    const roots = [];
    if (process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, 'npm-cache', '_npx'));
    roots.push(path.join(os.homedir(), '.npm', '_npx'));
    for (const root of roots) {
      if (!fs.existsSync(root)) continue;
      for (const entry of fs.readdirSync(root)) {
        const candidate = path.join(root, entry, 'node_modules', 'playwright');
        if (fs.existsSync(candidate)) return require(candidate);
      }
    }
  }
  console.error('Playwright not found. Install locally (`npm i -D playwright`) or run `npx playwright --version` once.');
  process.exit(1);
}

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_BIN,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

async function analyzeFrames(page, b64Frames, makeStrip, theme) {
  return page.evaluate(
    async ({ frames, stripMode, themeMode }) => {
      const W = 96;
      const H = 54;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      const bitmaps = [];
      const imgs = [];

      for (const b64 of frames) {
        const img = new Image();
        img.src = 'data:image/png;base64,' + b64;
        await new Promise((res, rej) => {
          img.onload = res;
          img.onerror = rej;
        });
        imgs.push(img);
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(img, 0, 0, W, H);
        bitmaps.push(new Uint8ClampedArray(ctx.getImageData(0, 0, W, H).data));
      }

      const b0 = bitmaps[0];
      const corners = [0, (W - 1) * 4, (H - 1) * W * 4, ((H - 1) * W + W - 1) * 4];
      let bgR = 0;
      let bgG = 0;
      let bgB = 0;
      for (const ci of corners) {
        bgR += b0[ci];
        bgG += b0[ci + 1];
        bgB += b0[ci + 2];
      }
      bgR /= 4;
      bgG /= 4;
      bgB /= 4;
      const bgLum = Math.round(0.299 * bgR + 0.587 * bgG + 0.114 * bgB);

      const distance = (frame, i) =>
        Math.abs(frame[i] - bgR) + Math.abs(frame[i + 1] - bgG) + Math.abs(frame[i + 2] - bgB);
      let strongest = 0;
      for (let i = 0; i < b0.length; i += 4) strongest = Math.max(strongest, distance(b0, i));
      // The height is that of the picture itself, not of faint guide lines that come and go in so small a copy
      const ink = Math.max(45, 0.3 * strongest);

      const diffs = [];
      const maxColDeltas = [];
      const ySpans = [];
      for (let f = 0; f < bitmaps.length; f++) {
        const cur = bitmaps[f];
        let minY = H;
        let maxY = -1;
        for (let y = 4; y < H - 4; y++) {
          let rowInk = 0;
          for (let x = 4; x < W - 4; x++) {
            const i = (y * W + x) * 4;
            if (distance(cur, i) > ink) rowInk++;
          }
          if (rowInk >= 2) {
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
        ySpans.push(maxY >= minY ? (maxY - minY) / H : 0);

        if (f > 0) {
          const prev = bitmaps[f - 1];
          let sumDiff = 0;
          let maxCol = 0;
          for (let x = 2; x < W - 2; x++) {
            let colChanged = 0;
            for (let y = 2; y < H - 2; y++) {
              const i = (y * W + x) * 4;
              const d =
                (Math.abs(cur[i] - prev[i]) + Math.abs(cur[i + 1] - prev[i + 1]) + Math.abs(cur[i + 2] - prev[i + 2])) /
                765;
              sumDiff += d;
              if (d > 0.08) colChanged++;
            }
            if (colChanged / (H - 4) > maxCol) maxCol = colChanged / (H - 4);
          }
          diffs.push(sumDiff / ((W - 4) * (H - 4)));
          maxColDeltas.push(maxCol);
        }
      }

      const sorted = [...diffs].sort((a, b) => a - b);
      const medianDiff = sorted[Math.floor(sorted.length / 2)] || 0;
      const meanDiff = diffs.reduce((a, b) => a + b, 0) / Math.max(1, diffs.length);
      const maxDiff = Math.max(0, ...diffs);
      const spikeRatio = maxDiff / Math.max(medianDiff, 0.0008);
      const valid = ySpans.filter(s => s > 0);
      const ySpanRange = valid.length ? Math.max(...valid) - Math.min(...valid) : 0;
      let ySpanMaxStep = 0;
      for (let i = 1; i < ySpans.length; i++) {
        ySpanMaxStep = Math.max(ySpanMaxStep, Math.abs(ySpans[i] - ySpans[i - 1]));
      }
      const maxColJump = Math.max(0, ...maxColDeltas);

      const flags = [];
      if (themeMode === 'day' && bgLum < 38) flags.push('DARK_IN_DAY');
      if (maxDiff < 0.0003) flags.push('FROZEN');
      if (ySpanMaxStep >= 0.09 || ySpanRange >= 0.22) flags.push('SCALE_PUMP');
      // On a still dial a number that turns over changes up to 1.9 % of the picture; a ring that flips its color 2 to 4 %
      if (spikeRatio >= 2.8 && maxDiff >= 0.02) flags.push('JUMP_SPIKE');
      if (maxColJump >= 0.55 && maxDiff >= 0.01) flags.push('VERTICAL_CLIFF');

      let stripB64 = null;
      if (stripMode === 'force' || (stripMode === 'auto' && flags.length > 0)) {
        const picks = [0, Math.floor(imgs.length / 3), Math.floor((2 * imgs.length) / 3), imgs.length - 1];
        const sw = 240;
        const sh = Math.max(90, Math.round((imgs[0].height / Math.max(1, imgs[0].width)) * sw));
        const sc = document.createElement('canvas');
        sc.width = sw * 4 + 12;
        sc.height = sh + 18;
        const sctx = sc.getContext('2d');
        sctx.fillStyle = '#0f172a';
        sctx.fillRect(0, 0, sc.width, sc.height);
        picks.forEach((idx, k) => {
          sctx.drawImage(imgs[idx], k * (sw + 4), 16, sw, sh);
          sctx.fillStyle = '#e2e8f0';
          sctx.font = '11px monospace';
          sctx.fillText(`f${idx}`, k * (sw + 4) + 4, 12);
        });
        stripB64 = sc.toDataURL('image/png').split(',')[1];
      }

      return {
        bgLum,
        meanDiff: +meanDiff.toFixed(4),
        maxDiff: +maxDiff.toFixed(4),
        spikeRatio: +spikeRatio.toFixed(2),
        ySpanRange: +ySpanRange.toFixed(3),
        ySpanMaxStep: +ySpanMaxStep.toFixed(3),
        maxColJump: +maxColJump.toFixed(2),
        flags,
        stripB64
      };
    },
    { frames: b64Frames, stripMode: makeStrip, themeMode: theme }
  );
}

async function auditLayout(page) {
  return page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    const isMobile = window.innerWidth < 640;
    const squishedHeaders = [];
    for (const h2 of document.querySelectorAll('h2')) {
      const hr = h2.getBoundingClientRect();
      // Skip hidden or sr-only headings (1x1 clipped elements)
      if (hr.width <= 2 || hr.height <= 2) continue;
      const cs = getComputedStyle(h2);
      if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)') continue;
      const header = h2.closest('div.border-b');
      const btnRow = header && header.children.length > 1 ? header.children[1] : null;
      const br = btnRow ? btnRow.getBoundingClientRect() : null;
      // A short title that fits on its line is fine, however narrow it is
      const cutOff = h2.scrollWidth > h2.clientWidth + 1;
      const wraps = hr.height > 1.5 * (parseFloat(getComputedStyle(h2).lineHeight) || hr.height);
      const underButtons = br && br.width > 0 && br.top < hr.bottom - 2;
      if (isMobile && (cutOff || (wraps && hr.width < 190) || underButtons)) {
        squishedHeaders.push({
          title: h2.textContent?.trim(),
          titleWidth: Math.round(hr.width),
          titleBottom: Math.round(hr.bottom),
          btnRowTop: br ? Math.round(br.top) : null
        });
      }
    }
    const clippedTablists = [];
    for (const tl of document.querySelectorAll('[role="tablist"]')) {
      const r = tl.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (tl.scrollWidth > tl.clientWidth + 1) {
        clippedTablists.push({
          label: tl.getAttribute('aria-label'),
          scrollWidth: tl.scrollWidth,
          clientWidth: tl.clientWidth
        });
      }
    }
    return { docOverflow, squishedHeaders, clippedTablists };
  });
}

async function sampleCanvas(page, locator, { numFrames, intervalMs, stripMode, slug, outDir, theme }) {
  await locator.scrollIntoViewIfNeeded({ timeout: 3000 });
  await page.waitForTimeout(150);
  const ys = [];
  const b64s = [];
  for (let i = 0; i < numFrames; i++) {
    const box = await locator.boundingBox();
    if (box) ys.push(Math.round(box.y));
    b64s.push((await locator.screenshot({ type: 'png', timeout: 5000 })).toString('base64'));
    if (i < numFrames - 1) await page.waitForTimeout(intervalMs);
  }
  const metrics = await analyzeFrames(page, b64s, stripMode, theme);
  if (metrics.stripB64) {
    fs.writeFileSync(path.join(outDir, `${slug}.png`), Buffer.from(metrics.stripB64, 'base64'));
  }
  delete metrics.stripB64;
  return {
    canvasYDriftPx: ys.length ? Math.max(...ys) - Math.min(...ys) : 0,
    ...metrics
  };
}

async function openSuiteFromSidebar(page, nameMatcher) {
  // On a wide screen the menu stays open after a choice
  const closed = page.locator('button[aria-label="Open instrument menu sidebar"]:visible').first();
  if (await closed.count()) {
    await closed.click();
    await page.waitForTimeout(450);
  }
  const liBtn = page.locator('aside li button:visible').filter({ hasText: nameMatcher }).first();
  const btn = (await liBtn.count()) > 0
    ? liBtn
    : page.locator('aside button:visible').filter({ hasText: nameMatcher }).first();
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  await page.waitForTimeout(900);
}

async function openLabSuiteList(page) {
  await page.locator('nav[aria-label="Primary app navigation"] button:visible').filter({ hasText: /^Lab$/ }).click();
  const suitesPill = page.locator('button:visible').filter({ hasText: /^\d+ Suites$/ }).first();
  const backToLab = page.locator('button:visible:not(nav button)').filter({ hasText: /^Lab$/ }).first();
  await suitesPill.or(backToLab).first().waitFor({ state: 'visible', timeout: 10000 });
  if (!(await suitesPill.count())) await backToLab.click();
  await suitesPill.click({ timeout: 10000 });
  return suitesPill;
}

async function resolveSuiteSelector(page, fallbackName) {
  const tl = page.locator('[role="tablist"]:has(~ [role="tabpanel"]):visible').first();
  const picker = page.locator('button[data-suite-picker="true"]:visible').first();
  await tl.or(picker).first().waitFor({ state: 'visible', timeout: 15000 });

  if (await picker.count()) {
    const suiteName = (await picker.getAttribute('data-suite-label')) || fallbackName;
    await picker.click({ timeout: 15000 });
    const list = page.locator('[data-suite-picker-list="true"]:visible').first();
    await list.waitFor({ state: 'visible', timeout: 10000 });
    const options = list.locator('button[data-suite-picker-option]');
    const nDoors = await options.count();
    const tabNames = [];
    const tabIds = [];
    const tabDoors = [];
    for (let k = 0; k < nDoors; k++) {
      const opt = options.nth(k);
      const raw = ((await opt.textContent()) || `tab_${k}`).trim().replace(/\s+/g, ' ');
      // Look-alike instruments share a door: visit every view inside it
      const viewIds = ((await opt.getAttribute('data-view-ids')) || '').split(' ').filter(Boolean);
      for (const viewId of viewIds) {
        tabNames.push(`${raw.replace(/^\d+\.\s*/, '')}${viewIds.length > 1 ? ` [${viewId}]` : ''}`);
        tabIds.push(viewId);
        tabDoors.push(k);
      }
    }
    const nTabs = tabIds.length;
    await page.keyboard.press('Escape');
    await list.waitFor({ state: 'hidden', timeout: 5000 });
    return { kind: 'picker', picker, suiteName, nTabs, nDoors, tabNames, tabIds, tabDoors };
  }

  const suiteName = (await tl.getAttribute('aria-label')) || fallbackName;
  const tabs = tl.locator('button[role="tab"]');
  const nTabs = await tabs.count();
  const tabNames = [];
  const tabIds = [];
  for (let k = 0; k < nTabs; k++) {
    const tab = tabs.nth(k);
    tabNames.push(((await tab.textContent()) || `tab_${k}`).trim().replace(/\s+/g, ' '));
    tabIds.push((await tab.getAttribute('data-suite-tab-id')) || '');
  }
  return { kind: 'tablist', tl, suiteName, nTabs, tabNames, tabIds };
}

/**
 * Opens every module tab of every Lab suite (via the mobile suite picker on phones or the
 * tablist on wider screens). The expected totals come from the page itself (the "N Suites"
 * pill and each card's "N instruments" badge), so a suite or tab that stops rendering is
 * reported as a failure instead of silently shrinking the sweep.
 */
async function sweepLabModules(page, visitModule, ownsSuite = () => true) {
  const checks = [];
  const pill = await openLabSuiteList(page);
  // The pill shows the number of Lab suites (the Home console is the Home tab, not a Lab card)
  const expectedSuites = parseInt((await pill.textContent()) || '', 10) || 0;
  const suiteCards = page.locator('button[data-lab-suite]:visible');
  await suiteCards.first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  const nSuites = await suiteCards.count();
  const labCounts = await suiteCards.evaluateAll(els => els.map(el => Number(el.dataset.instruments)));
  const expectedModules = labCounts.filter((_, s) => ownsSuite(s)).reduce((a, b) => a + b, 0);
  let openedModules = 0;

  let inHub = true;
  for (let s = 0; s < nSuites; s++) {
    if (!ownsSuite(s)) continue;
    let suiteName = `Suite ${s + 1}`;
    try {
      if (!inHub) await openLabSuiteList(page);
      inHub = false;
      await suiteCards.nth(s).click({ timeout: 5000 });
      const suiteHandle = await resolveSuiteSelector(page, suiteName);
      suiteName = suiteHandle.suiteName;
      if (suiteHandle.nTabs !== labCounts[s]) {
        checks.push({ view: suiteName, error: `expected ${labCounts[s]} modules, found ${suiteHandle.nTabs}` });
      }
      for (let k = 0; k < suiteHandle.nTabs; k++) {
        const tabName = suiteHandle.tabNames[k] || `tab_${k}`;
        const view = `${suiteName} :: ${tabName}`;
        try {
          checks.push({ view, ...(await visitModule(suiteHandle, k, view)) });
          openedModules++;
        } catch (err) {
          checks.push({ view, error: String(err.message || err).split('\n')[0] });
        }
      }
    } catch (err) {
      checks.push({ view: suiteName, error: String(err.message || err).split('\n')[0] });
    }
  }

  const complete = nSuites > 0 && nSuites === expectedSuites && openedModules > 0 && openedModules === expectedModules;
  checks.push({
    view: 'Lab module coverage',
    openedSuites: nSuites,
    expectedSuites,
    openedModules,
    expectedModules,
    ...(complete ? {} : { error: 'lab_sweep_incomplete' })
  });
  return checks;
}

async function openLabModule(page, suiteHandle, tabIndex) {
  let panel;
  if (suiteHandle.kind === 'picker') {
    await page.evaluate(() => window.scrollTo(0, 0));
    await suiteHandle.picker.scrollIntoViewIfNeeded({ timeout: 20000 });
    await suiteHandle.picker.click({ timeout: 20000 });
    const list = page.locator('[data-suite-picker-list="true"]:visible').first();
    await list.waitFor({ state: 'visible', timeout: 10000 });
    const opt = list.locator('button[data-suite-picker-option]').nth(suiteHandle.tabDoors[tabIndex]);
    await opt.scrollIntoViewIfNeeded({ timeout: 10000 });
    await opt.click({ timeout: 20000 });
    await list.waitFor({ state: 'hidden', timeout: 10000 });
    panel = page.locator('[role="tabpanel"]:visible').first();
    const viewBtn = panel.locator(`button[data-door-view="${suiteHandle.tabIds[tabIndex]}"]`);
    if (await viewBtn.count()) await viewBtn.click({ timeout: 20000 });
    await panel
      .locator('h2, h3:visible')
      .first()
      .waitFor({ state: 'attached', timeout: 15000 });
    await page.waitForTimeout(850);
    const pickerText = ((await suiteHandle.picker.textContent()) || '').trim();
    const expectedPlace = `${suiteHandle.tabDoors[tabIndex] + 1} of ${suiteHandle.nDoors}`;
    if (!pickerText.includes(expectedPlace)) {
      throw new Error(`picker did not select ${expectedPlace} (got "${pickerText}")`);
    }
  } else {
    const tabBtn = suiteHandle.tl.locator('button[role="tab"]').nth(tabIndex);
    // Software-rendered 3D scenes can hold the page for several seconds
    await tabBtn.scrollIntoViewIfNeeded({ timeout: 20000 });
    await tabBtn.click({ timeout: 20000 });
    panel = suiteHandle.tl.locator('xpath=following-sibling::div[@role="tabpanel"][1]');
    // The module heading appears once its lazy chunk has loaded and rendered
    await panel.locator('h2:visible, h3:visible').first().waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(850);
    if ((await tabBtn.getAttribute('aria-selected')) !== 'true') throw new Error('tab did not open');
  }
  const crash = panel.locator('h3').filter({ hasText: /System Failure|New Build Available/i });
  if (await crash.count()) throw new Error(`module crashed: ${(await crash.first().textContent())?.trim()}`);
  return panel;
}

async function checkMobilePictureFit(page, { expectNoPicture = false } = {}) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(120);
  const measured = await page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Primary app navigation"]');
    const footerTop = nav ? nav.getBoundingClientRect().top : null;
    const panel = document.querySelector('[role="tabpanel"]');
    if (!panel) return { footerTop, candidates: [], commandBarTop: null };

    const bar = panel.querySelector('[data-intuitive-command-bar="true"]');
    let commandBarTop = null;
    if (bar) {
      const bcs = getComputedStyle(bar);
      const br = bar.getBoundingClientRect();
      if (
        bcs.display !== 'none' &&
        bcs.visibility !== 'hidden' &&
        parseFloat(bcs.opacity || '1') > 0 &&
        br.width > 0 &&
        br.height > 0
      ) {
        commandBarTop = br.top;
      }
    }

    const candidates = [];
    for (const el of panel.querySelectorAll('canvas, svg')) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const visible =
        cs.display !== 'none' &&
        cs.visibility !== 'hidden' &&
        parseFloat(cs.opacity || '1') > 0 &&
        r.width > 0 &&
        r.height > 0;
      candidates.push({
        tag: el.tagName.toLowerCase(),
        visible,
        top: r.top,
        width: r.width,
        height: r.height
      });
    }
    return { footerTop, candidates, commandBarTop };
  });
  return evaluateMobilePictureFit({ ...measured, expectNoPicture });
}

async function checkLabModule(page, suiteHandle, tabIndex, view, opts) {
  const panel = await openLabModule(page, suiteHandle, tabIndex);
  const layout = await auditLayout(page);
  const canvas = panel.locator('canvas:visible').first();
  const motion = (await canvas.count())
    ? await sampleCanvas(page, canvas, {
        numFrames: 8,
        intervalMs: 220,
        stripMode: 'auto',
        slug: view.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 90),
        outDir: opts.out,
        theme: opts.theme
      })
    : { status: 'SVG_ONLY' };
  return { ...layout, ...motion };
}

const LABEL_DWELL_MS = 8000;
const LABEL_VIEWPORTS = [
  [390, 844],
  [1440, 900]
];
const LABEL_LENSES = ['Intuitive', 'Empirical'];
const LABEL_PAGES_PER_SCREEN = 2;

/** Watches one instrument for 8 s, then walks down the page so charts below the fold draw too. */
async function checkChartLabels(page, suiteHandle, tabIndex) {
  await openLabModule(page, suiteHandle, tabIndex);
  const found = new Map();
  let labelCount = 0;
  const read = async () => {
    const res = await page.evaluate(readChartTextIssues, MIN_CHART_FONT_PX);
    labelCount = Math.max(labelCount, res.labelCount);
    for (const f of res.issues) if (!found.has(chartIssueKey(f))) found.set(chartIssueKey(f), f);
  };
  for (let ms = 0; ms < LABEL_DWELL_MS; ms += 1000) {
    await read();
    await page.waitForTimeout(1000);
  }
  const charts = page.locator('[role="tabpanel"] canvas:visible, [role="tabpanel"] svg:has(text):visible');
  for (let i = 0; i < (await charts.count()); i++) {
    await charts.nth(i).scrollIntoViewIfNeeded({ timeout: 20000 });
    // Charts start drawing once on screen, which can lag while several pages render at once
    await page
      .waitForFunction(el => el.tagName !== 'CANVAS' || window.__chartText.has(el), await charts.nth(i).elementHandle(), {
        timeout: 2500
      })
      .catch(() => {});
    await page.waitForTimeout(350);
    await read();
  }
  return { labelCount, labelIssues: [...found.values()] };
}

/** Every Lab instrument, both lenses, phone and desktop. */
async function sweepChartLabels(browser, opts, pageErrors) {
  const runs = [];
  for (const [width, height] of LABEL_VIEWPORTS) {
    for (const lens of LABEL_LENSES) {
      for (let part = 0; part < LABEL_PAGES_PER_SCREEN; part++) runs.push({ width, height, lens, part });
    }
  }
  const results = await Promise.all(
    runs.map(async ({ width, height, lens, part }) => {
      const screen = `${lens} ${width}x${height}`;
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
      await context.addInitScript(installChartTextRecorder);
      const page = await openSite(context, opts);
      page.on('pageerror', err => pageErrors.push(err.message));
      const toggle = page.locator('header button:visible').filter({ hasText: /^(Intuitive|Empirical)$/ });
      // Desktop shows both lens names; a phone shows only the current one and flips on tap
      if ((await toggle.count()) > 1) await toggle.filter({ hasText: lens }).click();
      else if ((await toggle.textContent())?.trim() !== lens) await toggle.click();
      await page.waitForTimeout(opts.warm * 1000);
      const checks = await sweepLabModules(
        page,
        (suiteHandle, tabIndex) => checkChartLabels(page, suiteHandle, tabIndex),
        s => s % LABEL_PAGES_PER_SCREEN === part
      );
      await context.close();
      return checks.map(c => ({ ...c, view: `Chart labels, ${screen} :: ${c.view}` }));
    })
  );
  return results.flat();
}

/** Checks every Lab instrument at 390x844 in both lenses (one page per lens in parallel) for first-screen picture fit. */
async function sweepMobilePictures(browser, opts, pageErrors) {
  const warmMs = (opts.warmSet ? opts.warm : 3) * 1000;
  const results = await Promise.all(
    LABEL_LENSES.map(async lens => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2
      });
      const page = await openSite(context, opts);
      page.on('pageerror', err => pageErrors.push(err.message));

      const mainBtn = page.locator('button[title*="Return to Main Setup"], button:has-text("Main")').first();
      await mainBtn.waitFor({ state: 'visible', timeout: 1500 }).catch(() => {});
      if (await mainBtn.count()) {
        await mainBtn.click();
        await page.waitForTimeout(450);
      }

      const toggle = page.locator('header button:visible').filter({ hasText: /^(Intuitive|Empirical)$/ });
      await toggle.first().waitFor({ state: 'visible', timeout: 10000 });
      if ((await toggle.count()) > 1) await toggle.filter({ hasText: lens }).click();
      else if ((await toggle.textContent())?.trim() !== lens) await toggle.click();

      if (warmMs > 0) await page.waitForTimeout(warmMs);

      const checks = await sweepLabModules(page, async (suiteHandle, tabIndex) => {
        await openLabModule(page, suiteHandle, tabIndex);
        const tabId = suiteHandle.tabIds?.[tabIndex] || '';
        return checkMobilePictureFit(page, {
          expectNoPicture: isExpectedNoPicture(lens, tabId)
        });
      });
      await context.close();
      return checks.map(c => ({ ...c, view: `Picture fit, ${lens} 390x844 :: ${c.view}` }));
    })
  );
  return results.flat();
}

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg'
};

/** Opens the site. With --build, its files come from that folder instead of the deployed copy. */
async function openSite(context, opts) {
  if (opts.build) {
    await context.route(`${opts.url}**`, route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.slice(new URL(opts.url).pathname.length));
      const file = path.join(opts.build, rel || 'index.html');
      if (!fs.existsSync(file)) return route.fulfill({ status: 404 });
      return route.fulfill({ path: file, contentType: MIME[path.extname(file)] || 'application/octet-stream' });
    });
  }
  const page = await context.newPage();
  await page.goto(opts.url, { waitUntil: 'networkidle', timeout: 45000 });
  return page;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(opts.out, { recursive: true });
  const { chromium } = loadPlaywright();
  const executablePath = findBrowserExecutable();

  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=angle', '--use-angle=swiftshader']
  });

  const pageErrors = [];
  if (opts.mode === 'labels') {
    const checks = await sweepChartLabels(browser, opts, pageErrors);
    await browser.close();
    report(opts, checks, pageErrors);
    return;
  }
  if (opts.mode === 'picture') {
    const checks = await sweepMobilePictures(browser, opts, pageErrors);
    await browser.close();
    report(opts, checks, pageErrors);
    return;
  }

  const context = await browser.newContext({
    viewport: { width: opts.width, height: opts.height },
    deviceScaleFactor: 2
  });
  const page = await openSite(context, opts);
  page.on('pageerror', err => pageErrors.push(err.message));
  const mainBtn = page.locator('button[title*="Return to Main Setup"], button:has-text("Main")').first();
  await mainBtn.waitFor({ state: 'visible', timeout: 1500 }).catch(() => {});
  if (await mainBtn.count()) {
    await mainBtn.click();
    await page.waitForSelector('canvas', { state: 'visible', timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(900);
  }

  const wantedThemeLabel = opts.theme === 'night' ? 'Night' : 'Day';
  const themeBtn = page.locator(`button:has-text("${wantedThemeLabel}"):visible`).first();
  if (await themeBtn.count()) {
    await themeBtn.click();
    await page.waitForTimeout(450);
  }

  await page.waitForTimeout(12000);

  const checks = [];

  // 1. Holistic Biofeedback Console (Heart & Breath Wave)
  const consoleLayout = await auditLayout(page);
  const hc0 = page.locator('canvas:visible').first();
  const holisticMotion = (await hc0.count())
    ? await sampleCanvas(page, hc0, {
        numFrames: 14,
        intervalMs: 240,
        stripMode: 'force',
        slug: 'holistic_console',
        outDir: opts.out,
        theme: opts.theme
      })
    : { error: 'no_canvas' };
  checks.push({ view: 'Holistic Biofeedback Console', ...consoleLayout, ...holisticMotion });

  if (opts.mode === 'quick') {
    await openSuiteFromSidebar(page, /Contemplative & Inner Sense|Contemplative & Psychophysics Lab/i);
    checks.push({ view: 'Contemplative Lab', ...(await auditLayout(page)) });

    await openSuiteFromSidebar(page, /Heart Valves, Pulse & Posture|Cardiac Mechanics, Vascular & Somatic Suite/i);
    const sc0 = page.locator('[role="tabpanel"] canvas:visible').first();
    const seismicMotion = (await sc0.count())
      ? await sampleCanvas(page, sc0, {
          numFrames: 10,
          intervalMs: 240,
          stripMode: 'force',
          slug: 'seismic_valve',
          outDir: opts.out,
          theme: opts.theme
        })
      : { error: 'no_canvas' };
    checks.push({ view: 'Valve Motion (Seismic)', ...(await auditLayout(page)), ...seismicMotion });

    await openSuiteFromSidebar(page, /Vagal & Nervous System Hub|Master Vagal & Autonomic Hub/i);
    checks.push({ view: 'Master Vagal Hub', ...(await auditLayout(page)) });
  } else {
    checks.push(
      ...(await sweepLabModules(page, (suiteHandle, tabIndex, view) =>
        checkLabModule(page, suiteHandle, tabIndex, view, opts)
      ))
    );
    await page.goto('about:blank');
    checks.push(...(await sweepMobilePictures(browser, opts, pageErrors)));
    checks.push(...(await sweepChartLabels(browser, opts, pageErrors)));
  }

  // Desktop & tablet canvas-height + open Sound Mixer geometry & clipping gate
  for (const [vw, vh] of [
    [960, 900],
    [1280, 900]
  ]) {
    const dCtx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 2 });
    const dPage = await openSite(dCtx, opts);
    dPage.on('pageerror', err => pageErrors.push(err.message));
    const dMain = dPage.locator('button[title*="Return to Main Setup"], button:has-text("Main")').first();
    await dMain.waitFor({ state: 'visible', timeout: 1500 }).catch(() => {});
    if (await dMain.count()) {
      await dMain.click();
      await dPage.waitForSelector('canvas', { state: 'visible', timeout: 10000 }).catch(() => {});
      await dPage.waitForTimeout(800);
    }
    const waveBox = await dPage.locator('canvas:visible').first().boundingBox();
    const chev = dPage.locator('[aria-label="Open Sound Studio Mixer"]').first();
    await chev.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    if (await chev.count()) await chev.click();
    await dPage.waitForTimeout(250);
    const popoverAudit = await dPage.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"][aria-label="Sound Mixer"]');
      if (!dlg) return { missingDialog: true, clippingAncestors: [] };
      const r = dlg.getBoundingClientRect();
      const clippingAncestors = [];
      let p = dlg.parentElement;
      while (p && p !== document.body) {
        const cs = getComputedStyle(p);
        if (
          ['hidden', 'clip', 'auto', 'scroll'].some(v => cs.overflowX === v || cs.overflowY === v)
        ) {
          clippingAncestors.push(`${p.tagName.toLowerCase()}(${cs.overflowX}/${cs.overflowY})`);
        }
        p = p.parentElement;
      }
      return {
        missingDialog: false,
        rect: {
          x: Math.round(r.x),
          y: Math.round(r.y),
          width: Math.round(r.width),
          height: Math.round(r.height),
          right: Math.round(r.right),
          bottom: Math.round(r.bottom)
        },
        clippingAncestors
      };
    });
    const dFlags = [];
    if (!waveBox || waveBox.height > 260) {
      dFlags.push(`CANVAS_HEIGHT_BLOAT(${waveBox ? Math.round(waveBox.height) : 'none'})`);
    }
    if (popoverAudit.missingDialog) {
      dFlags.push('MISSING_SOUND_MIXER');
    } else {
      const r = popoverAudit.rect;
      if (r.x < 4 || r.right > vw - 4) dFlags.push(`POPOVER_X_OUT_OF_BOUNDS(${r.x}..${r.right})`);
      if (r.bottom > vh - 4) dFlags.push(`POPOVER_BOTTOM_CLIPPED(${r.bottom}>${vh - 4})`);
      if (popoverAudit.clippingAncestors.length) {
        dFlags.push(`CLIPPING_ANCESTORS(${popoverAudit.clippingAncestors.join(',')})`);
      }
    }
    checks.push({
      view: `Desktop UI & Sound Mixer (${vw}x${vh})`,
      waveHeightPx: waveBox ? Math.round(waveBox.height) : null,
      popoverRect: popoverAudit.rect || null,
      flags: dFlags
    });
    await dCtx.close();
  }

  await browser.close();
  report(opts, checks, pageErrors);
}

function report(opts, checks, pageErrors) {
  const failures = checks.filter(c => {
    if (c.error || c.docOverflow || c.labelIssues?.length) return true;
    if (c.squishedHeaders?.length || c.clippedTablists?.length) return true;
    if (c.flags?.includes('DARK_IN_DAY')) return true;
    if (c.view === 'Holistic Biofeedback Console' && c.flags?.length) return true;
    if (c.view.startsWith('Desktop UI & Sound Mixer') && c.flags?.length) return true;
    if (c.view === 'Valve Motion (Seismic)' && c.canvasYDriftPx > 0) return true;
    return false;
  });

  const summary = {
    url: opts.url,
    mode: opts.mode,
    theme: opts.theme,
    viewport: `${opts.width}x${opts.height}`,
    outDir: opts.out,
    pageErrors,
    totalChecks: checks.length,
    failureCount: failures.length,
    checks
  };

  fs.writeFileSync(path.join(opts.out, 'report.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  process.exit(pageErrors.length > 0 || failures.length > 0 ? 1 : 0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
