import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { StrapFilter, StrapFilterUndo } from '../services/strapFilter.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';
import { loadH10Recording } from './helpers/h10Replay.ts';
import { inPackets, syntheticEcg, TANGENT_BEFORE_END_MS } from './helpers/syntheticEcg.ts';

const median = (a: number[]): number => [...a].sort((x, y) => x - y)[a.length >> 1];

describe("the strap's own high-pass filter", () => {
  test('undoing it gives the heartbeat back', () => {
    const strap = new StrapFilter(130);
    const undo = new StrapFilterUndo(130);
    const beat = (ms: number) => {
      const wave = (center: number, width: number, uV: number) => uV * Math.exp(-((ms - center) ** 2) / (2 * width ** 2));
      return wave(140, 20, 120) + wave(300, 10, 1200) + wave(326, 8, -250) + wave(580, 42, 300);
    };
    const left: number[] = [];
    for (let i = 0; i < 130 * 60; i++) {
      const truth = beat(((i * 1000) / 130) % 1000);
      const restored = undo.process(strap.process(truth));
      if (i > 130 * 30) left.push(restored - truth);
    }
    const level = left.reduce((a, b) => a + b, 0) / left.length;
    const rms = Math.sqrt(left.reduce((a, b) => a + (b - level) ** 2, 0) / left.length);
    assert.ok(rms < 5, `${rms.toFixed(1)} µV left over`);
  });

  test('real recordings: the line between T and the next P is flat again', () => {
    for (const name of ['rest', 'sleep-dropout']) {
      const uV = loadH10Recording(name).uV.slice(0, 130 * 120);
      const undo = new StrapFilterUndo(130);
      const restored = Float64Array.from(uV, v => undo.process(v));
      const high = 0.6 * [...uV].map(Math.abs).sort((a, b) => a - b)[Math.floor(0.997 * uV.length)];
      const peaks: number[] = [];
      for (let i = 1300; i < uV.length - 130; i++) {
        const isPeak = [-3, -2, -1, 1, 2, 3].every(d => Math.abs(uV[i]) >= Math.abs(uV[i + d]));
        if (Math.abs(uV[i]) > high && isPeak && i - (peaks[peaks.length - 1] ?? -99) > 40) peaks.push(i);
      }
      const at = (y: ArrayLike<number>, r: number, ms: number) => y[r + Math.round((ms * 130) / 1000)];
      // How far the trace climbs from just after T to just before P.
      const climb = (y: ArrayLike<number>) => median(peaks.map(r => at(y, r, -240) - at(y, r - 0, 460)));
      assert.ok(Math.abs(climb(uV)) > 60, `${name}: as sent it climbs ${climb(uV).toFixed(0)} µV`);
      assert.ok(Math.abs(climb(restored)) < 45, `${name}: restored it climbs ${climb(restored).toFixed(0)} µV`);
    }
  });

  test('QT is right for tall and for nearly flat T waves', () => {
    for (const tMv of [0.1, 0.15, 0.3, 0.5]) {
      const proc = new EcgProcessor(130);
      inPackets(syntheticEcg({ beats: 40, qtMs: 390, tMv, seed: 3 }).samples, ring => proc.ingest(ring));
      const qt = proc.analyze().qtMs;
      const truth = 390 - TANGENT_BEFORE_END_MS;
      assert.ok(qt !== null && Math.abs(qt - truth) <= 14, `T of ${tMv} mV: QT ${qt} instead of ${truth.toFixed(0)}`);
    }
  });
});
