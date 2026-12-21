import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODULES_DIR = path.resolve(__dirname, '../components/modules');

function findIntuitiveBentoFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findIntuitiveBentoFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('IntuitiveBento.tsx')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

test('All Intuitive Bento modules obey LM-006 top-first action hierarchy and md 2-column grid', () => {
  const files = findIntuitiveBentoFiles(MODULES_DIR);
  assert.ok(files.length >= 19, `Expected at least 19 IntuitiveBento files, found ${files.length}`);

  const forbiddenSymbols = /[\u25CF\u25CB\u2605\u25C6\u26A1\u2713\u2192\u03A6\u0394\u00D7]/;
  const emojiPattern = /\p{Extended_Pictographic}/u;

  for (const filePath of files) {
    const rel = path.relative(path.resolve(__dirname, '..'), filePath).replace(/\\/g, '/');
    const src = fs.readFileSync(filePath, 'utf8');

    assert.equal(
      src.includes('IntuitiveMicroDock'),
      false,
      `${rel} must not use deprecated bottom IntuitiveMicroDock (LM-006)`
    );
    assert.equal(
      src.includes('lg:grid-cols-[minmax('),
      false,
      `${rel} must break 2-column Bento grids at md: (768px) instead of lg: (1024px) (LM-006)`
    );

    const commandBarIdx = src.indexOf('<IntuitiveCommandBar');
    const canvasIdx = src.indexOf('<CanvasStage');
    assert.ok(commandBarIdx !== -1, `${rel} must render <IntuitiveCommandBar at the top (LM-006)`);
    assert.ok(
      canvasIdx !== -1 && commandBarIdx < canvasIdx,
      `${rel} must render <IntuitiveCommandBar before the first <CanvasStage (commandBarIdx=${commandBarIdx}, canvasIdx=${canvasIdx})`
    );
    assert.equal(
      forbiddenSymbols.test(src),
      false,
      `${rel} must not contain forbidden wingding or symbol characters`
    );
    assert.equal(
      emojiPattern.test(src),
      false,
      `${rel} must not contain emoji characters`
    );
  }
});

test('IntuitiveBentoPrimitives exports IntuitiveCommandBar and removes IntuitiveMicroDock', () => {
  const primitivesPath = path.resolve(MODULES_DIR, 'vagalHub/IntuitiveBentoPrimitives.tsx');
  const src = fs.readFileSync(primitivesPath, 'utf8');
  assert.match(src, /export const IntuitiveCommandBar/);
  assert.match(src, /data-intuitive-command-bar="true"/);
  assert.match(src, /data-intuitive-primary="true"/);
  assert.equal(src.includes('IntuitiveMicroDock'), false, 'IntuitiveMicroDock must be removed from IntuitiveBentoPrimitives.tsx');
});
