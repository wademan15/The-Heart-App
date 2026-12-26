/**
 * Pure text-fitting helpers for canvas labels. `measure` returns the rendered
 * width in px, so callers pass `s => ctx.measureText(s).width` after setting the font.
 */
export type MeasureText = (text: string) => number;

/** Greedy word wrap: every line fits `maxWidth` unless a single word is wider than it. */
export function wrapCanvasText(measure: MeasureText, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Draws centred text wrapped to `maxWidth`, with the block centred on `baselineY`.
 * Set the font and fill first; leaves textAlign as 'center'.
 */
export function fillWrappedCentered(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  baselineY: number,
  maxWidth: number,
  lineHeight = 14
): void {
  const lines = wrapCanvasText(s => ctx.measureText(s).width, text, maxWidth);
  ctx.textAlign = 'center';
  lines.forEach((line, i) => ctx.fillText(line, cx, baselineY + (i - (lines.length - 1) / 2) * lineHeight));
}

/**
 * Nudges centred labels on one row apart. `labels` are in left-to-right order; each keeps
 * its own position unless it would touch a neighbour or leave `minX`..`maxX`.
 */
export function spreadLabelCenters(
  labels: readonly { center: number; width: number }[],
  minX: number,
  maxX: number,
  gap = 8
): number[] {
  const out = labels.map(l => l.center);
  let edge = minX - gap;
  labels.forEach((l, i) => {
    out[i] = Math.max(out[i], edge + gap + l.width / 2);
    edge = out[i] + l.width / 2;
  });
  edge = maxX + gap;
  for (let i = labels.length - 1; i >= 0; i--) {
    out[i] = Math.min(out[i], edge - gap - labels[i].width / 2);
    edge = out[i] - labels[i].width / 2;
  }
  return out;
}

/** Drops trailing ` · ` segments until the banner fits, always keeping the first one whole. */
export function fitBannerSegments(measure: MeasureText, text: string, maxWidth: number): string {
  const parts = text.split(' · ');
  while (parts.length > 1 && measure(parts.join(' · ')) > maxWidth) parts.pop();
  return parts.join(' · ');
}

export interface HorizonConeLayout {
  oy: number;
  axisLen: number;
  /** Baselines of the "felt slower" and "felt faster" labels, clear of every spoke tick. */
  topLabelY: number;
  bottomLabelY: number;
}

/**
 * Time Perception cone geometry. Reserves one text row above the steepest spoke tick
 * (+75 deg) and one below the lowest (-45 deg) so zone labels never cross the ticks.
 */
export function layoutHorizonCone(height: number, maxAxisLen: number): HorizonConeLayout {
  const topLabelY = 32;
  const bottomLabelY = height - 9;
  const tickGap = 5;
  const topRoom = topLabelY + 16;
  const bottomRoom = bottomLabelY - 16;
  const sinTop = Math.sin((75 * Math.PI) / 180);
  const sinBottom = Math.SQRT1_2;
  const reach = Math.max(24, (bottomRoom - topRoom) / (sinTop + sinBottom));
  const axisLen = Math.max(20, Math.min(maxAxisLen, reach - tickGap));
  const slack = Math.max(0, bottomRoom - topRoom - (axisLen + tickGap) * (sinTop + sinBottom));
  return { oy: topRoom + slack / 2 + (axisLen + tickGap) * sinTop, axisLen, topLabelY, bottomLabelY };
}
