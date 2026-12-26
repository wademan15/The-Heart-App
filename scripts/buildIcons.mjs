/**
 * Renders the ribbon heart to every icon size in public/icons/.
 * Run by hand after the mark changes: node scripts/buildIcons.mjs
 * Needs Playwright available to Node (it is not a project dependency).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public/icons');

const wordmark = fs.readFileSync(path.join(root, 'components/shell/BrandWordmark.tsx'), 'utf8');
const pathOf = (name) => {
  const match = wordmark.match(new RegExp(`${name} =\\s*'([^']+)'`));
  if (!match) throw new Error(`${name} not found in BrandWordmark.tsx`);
  return match[1];
};

const GROUND = '#130b08';
const BRASS = '#E6A547';
const CREAM = '#F6EFE6';
const MARK_W = 116;
const MARK_H = 100;
const mark =
  `<path d="${pathOf('RIBBON_HEART_PRIMARY_PATH')}" fill="${BRASS}" fill-rule="evenodd"/>` +
  `<path d="${pathOf('RIBBON_HEART_CONTRAST_PATH')}" fill="${CREAM}" fill-rule="evenodd"/>`;

/** Square icon with the mark centered at `fill` of the width. */
function iconSvg(fill, radius = 0) {
  const scale = (100 * fill) / MARK_W;
  const x = (100 - MARK_W * scale) / 2;
  const y = (100 - MARK_H * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="${radius}" fill="${GROUND}"/><g transform="translate(${x.toFixed(3)} ${y.toFixed(3)}) scale(${scale.toFixed(5)})">${mark}</g></svg>`;
}

const fontData = fs.readFileSync(path.join(root, 'public/fonts/plus-jakarta-sans-latin.woff2')).toString('base64');
const shareHtml = `<style>
@font-face{font-family:Jakarta;font-weight:400 800;src:url(data:font/woff2;base64,${fontData}) format('woff2')}
body{margin:0;width:1200px;height:630px;background:${GROUND};color:${CREAM};font-family:Jakarta;display:flex;align-items:center;justify-content:center;gap:64px}
h1{margin:0;font-size:88px;line-height:1;letter-spacing:-.03em;font-weight:400}h1 b{font-weight:800}h1 span{color:${BRASS}}
p{margin:28px 0 0;font-size:32px;line-height:1.35;opacity:.8}
</style><svg width="380" viewBox="0 0 ${MARK_W} ${MARK_H}">${mark}</svg><div><h1><span>The <b>He</b></span><b>ART</b> App</h1><p>See, hear and train<br>your heartbeat, live.</p></div>`;

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'favicon.svg'), `${iconSvg(0.8, 22)}\n`);

const browser = await chromium.launch();
const page = await browser.newPage();
async function render(name, width, height, html) {
  await page.setViewportSize({ width, height });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(outDir, name), omitBackground: true });
  console.log(name, `${width}x${height}`);
}
const square = (svg) => `<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`;

await render('icon-192.png', 192, 192, square(iconSvg(0.76, 22)));
await render('icon-512.png', 512, 512, square(iconSvg(0.76, 22)));
// Launchers crop maskable icons to a circle, so the mark keeps a 20 percent margin
await render('maskable-512.png', 512, 512, square(iconSvg(0.6)));
await render('apple-touch-icon-180.png', 180, 180, square(iconSvg(0.7)));
await render('og-1200x630.png', 1200, 630, shareHtml);
await browser.close();
