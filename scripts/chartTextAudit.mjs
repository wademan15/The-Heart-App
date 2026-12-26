/**
 * Finds chart labels that are cut off, sit on top of each other, or are too small to read.
 *
 * installChartTextRecorder runs in the page before the app and notes every canvas text draw,
 * including text carried in by drawImage from a cached layer. readChartTextIssues runs in the
 * page later and compares those boxes, plus every SVG <text>, in CSS pixels.
 */

export const MIN_CHART_FONT_PX = 9;

/** Same label with a different live number is the same finding. */
export const chartIssueKey = f => {
  const norm = t => String(t).replace(/[0-9]+(\.[0-9]+)?/g, '#');
  return `${f.chart}|${f.kind}|${norm(f.a)}|${norm(f.b)}`;
};

export function installChartTextRecorder() {
  if (window.__chartText) return;
  const MAX_LABELS = 400;
  const records = new WeakMap();
  window.__chartText = records;
  let frame = 0;
  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = cb =>
    raf.call(window, t => {
      frame = t;
      return cb(t);
    });

  // One list per canvas per paint: a new frame, or a pause since the last draw, starts it over.
  const listFor = canvas => {
    const now = performance.now();
    let rec = records.get(canvas);
    if (!rec || rec.frame !== frame || now - rec.last > 60) {
      rec = { frame, last: now, labels: [] };
      records.set(canvas, rec);
    }
    rec.last = now;
    return rec.labels;
  };
  const box = (T, x0, y0, x1, y1) => {
    const xs = [];
    const ys = [];
    for (const [px, py] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      xs.push(T.a * px + T.c * py + T.e);
      ys.push(T.b * px + T.d * py + T.f);
    }
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };
  const scaleOf = T => Math.sqrt(Math.abs(T.a * T.d - T.b * T.c));
  const alphaOf = (ctx, style) => {
    if (typeof style !== 'string') return ctx.globalAlpha;
    const rgba = style.match(/rgba\([^)]*,\s*([0-9.]+)\s*\)/);
    const hex = style.match(/^#[0-9a-f]{6}([0-9a-f]{2})$/i);
    return ctx.globalAlpha * (rgba ? parseFloat(rgba[1]) : hex ? parseInt(hex[1], 16) / 255 : 1);
  };

  const patch = proto => {
    for (const name of ['fillText', 'strokeText']) {
      const draw = proto[name];
      proto[name] = function (text, x, y, maxWidth) {
        const s = String(text);
        const alpha = alphaOf(this, name === 'fillText' ? this.fillStyle : this.strokeStyle);
        if (s.trim() && alpha >= 0.08) {
          const m = this.measureText(s);
          const squeeze = maxWidth !== undefined && m.width > maxWidth ? maxWidth / m.width : 1;
          const T = this.getTransform();
          const px = /(\d+(?:\.\d+)?)px/.exec(this.font);
          const labels = listFor(this.canvas);
          if (labels.length < MAX_LABELS) {
            labels.push({
              s: s.slice(0, 60),
              ...box(
                T,
                x - m.actualBoundingBoxLeft * squeeze,
                y - m.actualBoundingBoxAscent,
                x + m.actualBoundingBoxRight * squeeze,
                y + m.actualBoundingBoxDescent
              ),
              fs: (px ? parseFloat(px[1]) : 10) * scaleOf(T) * squeeze
            });
          }
        }
        return draw.apply(this, arguments);
      };
    }
    const drawImage = proto.drawImage;
    proto.drawImage = function (img, ...a) {
      const src = records.get(img);
      if (src?.labels.length && this.canvas !== img && this.globalAlpha >= 0.08) {
        const [sx, sy, sw, sh, dx, dy, dw, dh] =
          a.length === 8 ? a : [0, 0, img.width, img.height, a[0], a[1], a[2] ?? img.width, a[3] ?? img.height];
        if (sw > 0 && sh > 0) {
          const T = this.getTransform();
          const kx = dw / sw;
          const ky = dh / sh;
          const labels = listFor(this.canvas);
          for (const e of src.labels) {
            if (labels.length >= MAX_LABELS) break;
            labels.push({
              s: e.s,
              ...box(T, dx + (e.x0 - sx) * kx, dy + (e.y0 - sy) * ky, dx + (e.x1 - sx) * kx, dy + (e.y1 - sy) * ky),
              fs: e.fs * Math.sqrt(Math.abs(kx * ky)) * scaleOf(T)
            });
          }
        }
      }
      return drawImage.call(this, img, ...a);
    };
  };
  patch(CanvasRenderingContext2D.prototype);
  if (window.OffscreenCanvasRenderingContext2D) patch(OffscreenCanvasRenderingContext2D.prototype);
}

/** Runs in the page. `minFontPx` is MIN_CHART_FONT_PX. */
export function readChartTextIssues(minFontPx) {
  const issues = [];
  let labelCount = 0;

  const compare = (chart, W, H, labels, clipped) => {
    labelCount += labels.length;
    labels.forEach((a, i) => {
      const lost = {
        left: Math.round(-a.x0),
        right: Math.round(a.x1 - W),
        top: Math.round(-a.y0),
        bottom: Math.round(a.y1 - H)
      };
      const at = { chart, x: Math.round(a.x0), y: Math.round(a.y0) };
      if (clipped && Math.max(...Object.values(lost)) > 2) issues.push({ kind: 'cut', a: a.s, b: '', ...at, lost });
      if (a.fs < minFontPx - 0.05) issues.push({ kind: 'small', a: a.s, b: '', ...at, fontPx: +a.fs.toFixed(1) });
      for (let j = i + 1; j < labels.length; j++) {
        const b = labels[j];
        const ix = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
        const iy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        if (ix < 3 || iy < 3) continue;
        // A halo or shadow is the same text drawn twice in one place
        const smaller = Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
        if (a.s === b.s && (ix * iy) / Math.max(1, smaller) > 0.5) continue;
        issues.push({ kind: 'overlap', a: a.s, b: b.s, ...at, overlapPx: `${Math.round(ix)}x${Math.round(iy)}` });
      }
    });
  };

  document.querySelectorAll('canvas').forEach((c, ci) => {
    const r = c.getBoundingClientRect();
    const rec = window.__chartText.get(c);
    if (r.width < 20 || r.height < 12 || !rec) return;
    const kx = r.width / c.width;
    const ky = r.height / c.height;
    const labels = rec.labels
      .map(e => ({ s: e.s, x0: e.x0 * kx, y0: e.y0 * ky, x1: e.x1 * kx, y1: e.y1 * ky, fs: e.fs * Math.sqrt(kx * ky) }))
      .filter(e => e.x1 > 0 && e.x0 < r.width && e.y1 > 0 && e.y0 < r.height && e.x1 - e.x0 > 1);
    compare(`canvas ${ci}`, r.width, r.height, labels, true);
  });

  document.querySelectorAll('svg').forEach((svg, si) => {
    const sr = svg.getBoundingClientRect();
    if (sr.width < 60 || sr.height < 40) return;
    const labels = [...svg.querySelectorAll('text')]
      .filter(t => t.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && t.textContent.trim())
      .map(t => {
        const r = t.getBoundingClientRect();
        const scale = t.getScreenCTM();
        // The line box is taller than the glyphs; trim it to about cap height and descender
        const trim = r.height * 0.18;
        return {
          s: t.textContent.trim().replace(/\s+/g, ' ').slice(0, 60),
          x0: r.left - sr.left,
          y0: r.top - sr.top + trim,
          x1: r.right - sr.left,
          y1: r.bottom - sr.top - trim,
          fs: parseFloat(getComputedStyle(t).fontSize) * (scale ? Math.hypot(scale.a, scale.b) : 1)
        };
      })
      .filter(e => e.x1 > 0 && e.x0 < sr.width && e.y1 > 0 && e.y0 < sr.height && e.x1 - e.x0 > 1);
    compare(`svg ${si}`, sr.width, sr.height, labels, getComputedStyle(svg).overflow !== 'visible');
  });

  return { issues, labelCount };
}
