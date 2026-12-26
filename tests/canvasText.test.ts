import test from 'node:test';
import assert from 'node:assert/strict';
import { fitBannerSegments, layoutHorizonCone, wrapCanvasText } from '../services/canvasText.ts';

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
