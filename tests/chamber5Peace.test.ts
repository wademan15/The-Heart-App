import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

type Render = (ctx: unknown, look: number, frame: unknown) => void;

async function loadRenderer(): Promise<Render> {
  const out = await build({
    entryPoints: ['components/alien/renderers/renderChamber5Peace.ts'],
    bundle: true,
    format: 'esm',
    write: false
  });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
  return mod.renderChamber5Peace;
}

/** Records the stroke colors a frame uses. */
function strokesOf(render: Render, look: number, dyadicPlv: number, coherence: number): string[] {
  const strokes: string[] = [];
  const state: Record<string, unknown> = {};
  const gradient = { addColorStop: (_: number, c: string) => strokes.push(c) };
  const ctx = new Proxy(state, {
    get: (t, k) => {
      if (k === 'stroke') return () => strokes.push(String(t.strokeStyle));
      if (String(k).startsWith('create')) return () => gradient;
      return k in t ? t[k as string] : () => undefined;
    },
    set: (t, k, v) => ((t[k as string] = v), true)
  });
  render(ctx, look, {
    width: 800, height: 450, nowSec: 12.3, dyadicPlv, coherence, kpIndex: 2, beatPulse: 0.5, peaceStars: [], peaceRipples: []
  });
  return strokes;
}

test('Chamber V draws no bridge for a person alone, however coherent, and one for a measured pair', async () => {
  const render = await loadRenderer();
  const bridge = (s: string[]) => s.filter(c => c.startsWith('rgba(253, 224, 71') || c.startsWith('rgba(254, 240, 138'));
  const lit = (s: string[]) => bridge(s).some(c => !c.endsWith(' 0.000)'));
  assert.equal(lit(strokesOf(render, 2, 0, 1)), false);
  assert.equal(lit(strokesOf(render, 2, 0.8, 0)), true);

  const goldCrossing = (s: string[]) => s.filter(c => c === 'rgba(253, 212, 104, 0.98)').length;
  assert.equal(goldCrossing(strokesOf(render, 0, 0, 1)), 0);
  assert.ok(goldCrossing(strokesOf(render, 0, 1, 0)) > 0);
});

test('Both two-heart feeds read the measured circle value, never a one-person number', () => {
  const stage = readFileSync('components/alien/AlienTempleStage.tsx', 'utf8');
  assert.match(stage, /smoothDyadicPlv \+= \(getCircleSyncForVisuals\(\)\.pairPlv/);
  assert.match(readFileSync('App.tsx', 'utf8'), /dyadicPlv: getCircleSyncForVisuals\(\)\.pairPlv/);
});
