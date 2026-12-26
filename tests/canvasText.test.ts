import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fillWrappedCentered,
  fitBannerSegments,
  layoutHorizonCone,
  spreadLabelCenters,
  wrapCanvasText
} from '../services/canvasText.ts';

const measure = (s: string) => s.length * 6;

test('wrapCanvasText keeps every word and every line inside a phone canvas', () => {
  const text = 'Connect your sensor or tap Demo to see your live heart & breath wave';
  const lines = wrapCanvasText(measure, text, 300);
  assert.equal(lines.join(' '), text);
  assert.ok(lines.length > 1);
  for (const line of lines) assert.ok(measure(line) <= 300);
  assert.deepEqual(wrapCanvasText(measure, text, 2000), [text]);
});

test('fitBannerSegments drops whole trailing segments, never the first', () => {
  const banner = 'INNER CLOCK HORIZON · ABOVE = TIME STRETCHED · BELOW = TIME FLEW';
  assert.equal(fitBannerSegments(measure, banner, 1000), banner);
  assert.equal(fitBannerSegments(measure, banner, 300), 'INNER CLOCK HORIZON · ABOVE = TIME STRETCHED');
  assert.equal(fitBannerSegments(measure, banner, 50), 'INNER CLOCK HORIZON');
});

test('Time Perception zone labels stay a full text row clear of every spoke tick', () => {
  for (const height of [210, 230, 256, 288]) {
    for (const maxAxis of [80, 180, 400]) {
      const { oy, axisLen, topLabelY, bottomLabelY } = layoutHorizonCone(height, maxAxis);
      assert.ok(axisLen >= 60 && axisLen <= maxAxis);
      for (const deg of [-45, -30, -15, 15, 30, 45, 60, 75]) {
        const tickY = oy - Math.sin((deg * Math.PI) / 180) * (axisLen + 5) + 3;
        assert.ok(tickY - topLabelY >= 12, `top ${height}/${maxAxis}/${deg}`);
        assert.ok(bottomLabelY - tickY >= 12, `bottom ${height}/${maxAxis}/${deg}`);
      }
    }
  }
});

test('spreadLabelCenters leaves clear labels alone and separates touching ones inside the edges', () => {
  const clear = [{ center: 40, width: 20 }, { center: 120, width: 20 }];
  assert.deepEqual(spreadLabelCenters(clear, 0, 200), [40, 120]);

  // All Raw Numbers on a phone: Slow Drift, 10s Wave, Breath
  const bands = [{ center: 24, width: 54 }, { center: 60, width: 43 }, { center: 180, width: 33 }];
  const out = spreadLabelCenters(bands, 4, 330);
  assert.ok(out[0] - 27 >= 4);
  assert.ok(out[1] - 21.5 - (out[0] + 27) >= 8);
  assert.equal(out[2], 180);

  const right = spreadLabelCenters([{ center: 180, width: 40 }, { center: 195, width: 40 }], 0, 200);
  assert.ok(right[1] + 20 <= 200 && right[1] - right[0] >= 48);
});

test('fillWrappedCentered centres the block on the baseline it was given', () => {
  const drawn: { text: string; x: number; y: number }[] = [];
  const ctx = {
    measureText: (s: string) => ({ width: measure(s) }),
    fillText: (text: string, x: number, y: number) => drawn.push({ text, x, y })
  } as unknown as CanvasRenderingContext2D;
  fillWrappedCentered(ctx, 'one two', 50, 100, 500);
  assert.deepEqual(drawn, [{ text: 'one two', x: 50, y: 100 }]);
  drawn.length = 0;
  fillWrappedCentered(ctx, 'one two', 50, 100, 30, 14);
  assert.deepEqual(drawn.map(d => d.y), [93, 107]);
});
