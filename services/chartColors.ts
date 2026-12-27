/**
 * What each color in an instrument's picture means, taken from the active theme
 * (docs/COHESION_CONTRACT.md). Pictures ask for a meaning, never for a shade.
 */
import { getTypographyStack, hexToRgb, mixHex, readableOn, relativeLuminance, type HeartTheme } from '../config/themes.ts';
import { canvasFont, getActiveHeartTheme } from './themeRuntime.ts';

export interface ChartColors {
  /** The picture's own background. */
  surface: string;
  /** Strongest words and numbers. */
  ink: string;
  /** Labels, axis ticks, waiting states. */
  muted: string;
  grid: string;
  gridStrong: string;
  /** The empty part of a dial or bar. */
  track: string;
  cursor: string;
  /** The person's own heart: the trace, the pulse, the beat. */
  heart: string;
  heartText: string;
  /** A second part of the same heart (recovery wave, odd beats, older beats). */
  heartSoft: string;
  heartSoftText: string;
  /** Breath, and the breath guide. */
  breath: string;
  breathText: string;
  /** Neither heart nor breath: muscle noise, saved references, measuring tools. */
  neutral: string;
  /** Something the person should look at: poor contact, a beat out of place. */
  attention: string;
  attentionText: string;
  /** Only for a goal that has been reached. */
  goal: string;
  goalText: string;
  /** The zone to aim for. */
  zoneFill: string;
  zoneText: string;
  tipBg: string;
  tipBorder: string;
  isDark: boolean;
}

const rgbCache = new Map<string, string>();

/** A six-digit hex color at the given opacity. */
export function fade(hex: string, alpha: number): string {
  let rgb = rgbCache.get(hex);
  if (!rgb) {
    const { r, g, b } = hexToRgb(hex);
    rgbCache.set(hex, (rgb = `${r}, ${g}, ${b}`));
  }
  return `rgba(${rgb}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

/** `picture` is a canvas in a chart well. `card` is anything drawn straight on a card, such as a small SVG. */
export type ChartSurface = 'picture' | 'card';

export function buildChartColors(theme: HeartTheme, on: ChartSurface = 'picture'): ChartColors {
  const p = theme.canvas;
  const picture = on === 'picture';
  const surface = picture ? p.canvasBg : theme.surfaces.cardInner;
  const ink = picture ? p.textPrimary : theme.ink.text;
  const line = (hex: string) => readableOn(hex, surface, 3);
  const word = (hex: string) => readableOn(hex, surface);
  const muted = word(picture ? p.textMuted : theme.ink.textMuted);
  const heart = line(p.waveCore);
  const heartSoft = line(mixHex(heart, ink, 0.5));
  return {
    surface,
    ink,
    muted,
    grid: picture ? p.gridLine : fade(ink, 0.1),
    gridStrong: fade(muted, 0.34),
    track: fade(ink, 0.12),
    cursor: fade(muted, 0.5),
    heart,
    heartText: word(p.waveCore),
    heartSoft,
    heartSoftText: word(heartSoft),
    breath: line(p.breathLine),
    breathText: word(p.breathLine),
    neutral: line(mixHex(muted, surface, 0.2)),
    attention: line(p.warmthHex),
    attentionText: word(p.warmthHex),
    // The theme's goal gold is deep enough for small text. A thick arc on a light picture can be brighter.
    goal: line(relativeLuminance(surface) > 0.18 ? mixHex(p.goal, '#ffc02e', 0.5) : p.goal),
    goalText: word(p.goal),
    zoneFill: `rgba(${p.calmZoneRgb}, ${p.isDark ? 0.12 : 0.1})`,
    zoneText: word(p.calmZoneText),
    tipBg: fade(mixHex(surface, ink, 0.06), 0.95),
    tipBorder: fade(muted, 0.4),
    isDark: picture ? p.isDark : theme.mode === 'dark'
  };
}

const cache = new WeakMap<HeartTheme, Partial<Record<ChartSurface, ChartColors>>>();

/** The active theme's chart colors. Cheap enough to call in every frame. */
export function getChartColors(on: ChartSurface = 'picture'): ChartColors {
  const theme = getActiveHeartTheme();
  let entry = cache.get(theme);
  if (!entry) cache.set(theme, (entry = {}));
  return (entry[on] ??= buildChartColors(theme, on));
}

/** Sets the theme's font for the next canvas text, with the word gap some of the fonts need. */
export function setChartFont(
  ctx: CanvasRenderingContext2D,
  sizePx: number,
  role: 'body' | 'number' = 'body',
  weight = 500
): void {
  ctx.font = canvasFont(sizePx, role, weight);
  const gap = role === 'body' ? parseFloat(getTypographyStack(getActiveHeartTheme().typography).wordGap) || 0 : 0;
  ctx.wordSpacing = `${gap * sizePx}px`;
}
