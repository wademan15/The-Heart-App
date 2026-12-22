/**
 * Pure 20-theme luxury registry, WCAG color math, and 11-stop scale engine.
 * Zero DOM/window imports at module load so Node unit tests import it directly.
 */

export type ThemeCategory = 'grounding' | 'warmth' | 'supernatural' | 'atelier';

export type ThemeTypographyId =
  | 'editorial_serif'
  | 'sacred_serif'
  | 'literary_serif'
  | 'modern_humanist'
  | 'geometric_luxe'
  | 'architectural_grotesk';

export type ColorScaleStop = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 950;
export type ColorScale = Record<ColorScaleStop, string>;

export const SCALE_STOPS: readonly ColorScaleStop[] = [
  50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950
];

export interface ThemeCategoryMeta {
  id: ThemeCategory;
  label: string;
  description: string;
}

export interface TypographyStack {
  id: ThemeTypographyId;
  label: string;
  display: string;
  body: string;
  mono: string;
  uiFontTheme: 'SCIENTIFIC' | 'SPIRITUAL' | 'CYBER';
}

export interface ThemeCanvasPalette {
  canvasBg: string;
  gridLine: string;
  cursorLine: string;
  axisText: string;
  waveCore: string;
  waveCoreBright: string;
  waveGlowRgb: string;
  breathLine: string;
  breathLineRgb: string;
  calmZoneRgb: string;
  calmZoneText: string;
  warmthHex: string;
  warmthRgb: string;
  ringTrack: string;
  primaryHex: string;
  primaryRgb: string;
  textPrimary: string;
  textMuted: string;
  isDark: boolean;
}

export interface ThemeUIConfigValues {
  borderOpacity: number;
  bgOpacity: number;
  backdropBlur: number;
  shadowOpacity: number;
  borderRadius: number;
  padding: number;
  gap: number;
  glowIntensity: number;
  headerOpacity: number;
  texture: 'NONE' | 'GRID' | 'DOTS' | 'SCANLINE' | 'NOISE';
  textureOpacity: number;
  animationSpeed: 'STILL' | 'BREATH' | 'PULSE' | 'HYPER';
  fontTheme: 'SCIENTIFIC' | 'SPIRITUAL' | 'CYBER';
  appBgColor: string;
  textColor: string;
  primaryColor: string;
  secondaryColor: string;
  cardRgb: string;
  borderRgb: string;
  chromaticAberration: number;
  noiseIntensity: number;
  zenMode: boolean;
  glassReflection: number;
  saturation: number;
}

export interface HeartTheme {
  id: string;
  name: string;
  tagline: string;
  category: ThemeCategory;
  mode: 'dark' | 'light';
  typography: ThemeTypographyId;
  surfaces: {
    bg: string;
    bgElevated: string;
    card: string;
    cardInner: string;
    canvasBg: string;
    border: string;
    borderStrong: string;
  };
  ink: {
    text: string;
    textSoft: string;
    textMuted: string;
  };
  accents: {
    primary: string;
    primaryOnFill: string;
    harmony: string;
    warmth: string;
    breath: string;
  };
  atmosphere: {
    ambientCss: string;
    cardRim: string;
    surfaceShadow: string;
    grainOpacity: number;
    borderRadius: number;
    glowIntensity: number;
  };
  swatch: [string, string, string, string];
  canvas: ThemeCanvasPalette;
  scales: {
    slate: ColorScale;
    cyan: ColorScale;
    teal: ColorScale;
    amber: ColorScale;
    sky: ColorScale;
  };
  uiConfig: ThemeUIConfigValues;
}

export const DEFAULT_DARK_THEME_ID = 'hearthstone_ember';
export const DEFAULT_LIGHT_THEME_ID = 'sandstone_journal';

export const THEME_CATEGORIES: readonly ThemeCategoryMeta[] = [
  {
    id: 'grounding',
    label: 'Grounding',
    description: 'Smoked timber, honed travertine, mossy basalt, and warm kiln clay.'
  },
  {
    id: 'warmth',
    label: 'Warmth & Love',
    description: 'Candlelit beeswax, rosewood velvet, honeyed alabaster, and saffron.'
  },
  {
    id: 'supernatural',
    label: 'Supernatural',
    description: 'Celestial brass, twilight amethyst, fjord aurora, and opal mist.'
  },
  {
    id: 'atelier',
    label: 'Atelier',
    description: 'Matte obsidian, brushed titanium, sandstone parchment, and linen.'
  }
];

export const TYPOGRAPHY_STACKS: Record<ThemeTypographyId, TypographyStack> = {
  editorial_serif: {
    id: 'editorial_serif',
    label: 'Fraunces Editorial',
    display: "'Fraunces', 'Cormorant Garamond', Georgia, serif",
    body: "'Plus Jakarta Sans', 'DM Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    uiFontTheme: 'SCIENTIFIC'
  },
  sacred_serif: {
    id: 'sacred_serif',
    label: 'Cormorant Sanctuary',
    display: "'Cormorant Garamond', 'Cinzel', Georgia, serif",
    body: "'DM Sans', 'Plus Jakarta Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    uiFontTheme: 'SPIRITUAL'
  },
  literary_serif: {
    id: 'literary_serif',
    label: 'Lora Literary',
    display: "'Lora', Georgia, serif",
    body: "'Plus Jakarta Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    uiFontTheme: 'SCIENTIFIC'
  },
  modern_humanist: {
    id: 'modern_humanist',
    label: 'Jakarta Humanist',
    display: "'Plus Jakarta Sans', system-ui, sans-serif",
    body: "'Plus Jakarta Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    uiFontTheme: 'SCIENTIFIC'
  },
  geometric_luxe: {
    id: 'geometric_luxe',
    label: 'Outfit Geometric',
    display: "'Outfit', 'Plus Jakarta Sans', system-ui, sans-serif",
    body: "'DM Sans', 'Plus Jakarta Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    uiFontTheme: 'SCIENTIFIC'
  },
  architectural_grotesk: {
    id: 'architectural_grotesk',
    label: 'Space Grotesk',
    display: "'Space Grotesk', 'Plus Jakarta Sans', system-ui, sans-serif",
    body: "'Plus Jakarta Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    uiFontTheme: 'SCIENTIFIC'
  }
};

export function getTypographyStack(id: ThemeTypographyId): TypographyStack {
  return TYPOGRAPHY_STACKS[id] || TYPOGRAPHY_STACKS.modern_humanist;
}

// ---------------------------------------------------------------------------
// Pure Color Math & WCAG 2.1 Contrast Helpers
// ---------------------------------------------------------------------------

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function hexToRgb(hex: string): RgbColor {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const m = /^([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(full);
  if (!m) return { r: 0, g: 0, b: 0 };
  return {
    r: parseInt(m[1], 16),
    g: parseInt(m[2], 16),
    b: parseInt(m[3], 16)
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (c: number) => clampByte(c).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hexToRgbTriplet(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  return `${r} ${g} ${b}`;
}

export function hexToCommaRgb(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  return `${r}, ${g}, ${b}`;
}

export function rgbTripletToHex(triplet: string): string {
  const parts = triplet.trim().split(/\s+/).map(Number);
  if (parts.length < 3 || parts.some(n => !Number.isFinite(n))) return '#000000';
  return rgbToHex(parts[0], parts[1], parts[2]);
}

export function mixHex(hexA: string, hexB: string, t: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const k = Math.max(0, Math.min(1, t));
  return rgbToHex(
    a.r + (b.r - a.r) * k,
    a.g + (b.g - a.g) * k,
    a.b + (b.b - a.b) * k
  );
}

export function perceivedBrightness255(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number): RgbColor {
  if (s === 0) {
    const v = clampByte(l * 255);
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p: number, q: number, tIn: number) => {
    let t = tIn;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: clampByte(hue2rgb(p, q, h + 1 / 3) * 255),
    g: clampByte(hue2rgb(p, q, h) * 255),
    b: clampByte(hue2rgb(p, q, h - 1 / 3) * 255)
  };
}

/**
 * Generates an 11-stop (50 lightest -> 950 darkest) RGB-triplet neutral scale
 * tinted with the theme's exact warm/cool/mineral hue.
 */
export function buildNeutralScale(
  bgHex: string,
  cardHex: string,
  borderHex: string,
  textHex: string,
  mode: 'dark' | 'light'
): ColorScale {
  if (mode === 'dark') {
    const deep = mixHex(bgHex, '#000000', 0.24);
    const borderStrong = mixHex(borderHex, textHex, 0.14);
    const midMuted = mixHex(borderStrong, textHex, 0.26);
    const muted = mixHex(borderStrong, textHex, 0.42);
    const secondary = mixHex(borderStrong, textHex, 0.62);
    const soft = mixHex(borderStrong, textHex, 0.8);
    const nearText = mixHex(textHex, '#ffffff', 0.12);
    const brightest = mixHex(textHex, '#ffffff', 0.45);
    return {
      50: hexToRgbTriplet(brightest),
      100: hexToRgbTriplet(textHex),
      200: hexToRgbTriplet(nearText === textHex ? mixHex(borderHex, textHex, 0.92) : mixHex(borderHex, textHex, 0.9)),
      300: hexToRgbTriplet(soft),
      400: hexToRgbTriplet(secondary),
      500: hexToRgbTriplet(muted),
      600: hexToRgbTriplet(midMuted),
      700: hexToRgbTriplet(borderStrong),
      800: hexToRgbTriplet(borderHex),
      900: hexToRgbTriplet(cardHex),
      950: hexToRgbTriplet(deep)
    };
  }

  // Light theme: 50 is lightest paper/parchment, 950 is deepest ink
  const s50 = mixHex(cardHex, '#ffffff', 0.35);
  const s100 = mixHex(bgHex, cardHex, 0.25);
  const s200 = borderHex;
  const s300 = mixHex(borderHex, textHex, 0.14);
  const s400 = mixHex(borderHex, textHex, 0.32);
  const s500 = mixHex(borderHex, textHex, 0.5);
  const s600 = mixHex(borderHex, textHex, 0.66);
  const s700 = mixHex(borderHex, textHex, 0.8);
  const s800 = mixHex(borderHex, textHex, 0.92);
  const s900 = textHex;
  const s950 = mixHex(textHex, '#000000', 0.38);
  return {
    50: hexToRgbTriplet(s50),
    100: hexToRgbTriplet(s100),
    200: hexToRgbTriplet(s200),
    300: hexToRgbTriplet(s300),
    400: hexToRgbTriplet(s400),
    500: hexToRgbTriplet(s500),
    600: hexToRgbTriplet(s600),
    700: hexToRgbTriplet(s700),
    800: hexToRgbTriplet(s800),
    900: hexToRgbTriplet(s900),
    950: hexToRgbTriplet(s950)
  };
}

/**
 * Generates an 11-stop (50 lightest -> 950 darkest) RGB-triplet accent scale
 * with fixed saturation so luminance decreases strictly monotonically.
 */
export function buildAccentScale(anchorHex: string): ColorScale {
  const { r, g, b } = hexToRgb(anchorHex);
  const { h, s } = rgbToHsl(r, g, b);
  const clampedSat = Math.max(0.18, Math.min(0.82, s));
  const lightnessStops: Record<ColorScaleStop, number> = {
    50: 0.96,
    100: 0.91,
    200: 0.82,
    300: 0.72,
    400: 0.62,
    500: 0.50,
    600: 0.41,
    700: 0.33,
    800: 0.25,
    900: 0.18,
    950: 0.11
  };
  const out = {} as ColorScale;
  for (const stop of SCALE_STOPS) {
    const rgb = hslToRgb(h, clampedSat, lightnessStops[stop]);
    out[stop] = `${rgb.r} ${rgb.g} ${rgb.b}`;
  }
  return out;
}

// Guarantee strict monotonic luminance on neutral dark scales where border/card mix could drift
function enforceMonotonicScale(scale: ColorScale): ColorScale {
  const result = { ...scale };
  let prevLum = Infinity;
  for (const stop of SCALE_STOPS) {
    let hex = rgbTripletToHex(result[stop]);
    let lum = relativeLuminance(hex);
    let guard = 0;
    while (lum >= prevLum && guard < 24) {
      hex = mixHex(hex, '#000000', 0.08);
      lum = relativeLuminance(hex);
      guard++;
    }
    result[stop] = hexToRgbTriplet(hex);
    prevLum = lum;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Theme Factory Specification
// ---------------------------------------------------------------------------

interface HeartThemeSpec {
  id: string;
  name: string;
  tagline: string;
  category: ThemeCategory;
  mode: 'dark' | 'light';
  typography: ThemeTypographyId;
  bg: string;
  bgElevated: string;
  card: string;
  cardInner: string;
  canvasBg: string;
  border: string;
  borderStrong: string;
  text: string;
  textSoft: string;
  textMuted: string;
  primary: string;
  primaryOnFill: string;
  harmony: string;
  warmth: string;
  breath: string;
  ambientCss: string;
  grainOpacity: number;
  borderRadius?: number;
  glowIntensity?: number;
}

function createHeartTheme(spec: HeartThemeSpec): HeartTheme {
  const isDark = spec.mode === 'dark';
  const typo = getTypographyStack(spec.typography);
  const borderRadius = spec.borderRadius ?? 16;
  const glowIntensity = spec.glowIntensity ?? (isDark ? 0.14 : 0.06);

  const slateRaw = buildNeutralScale(spec.bg, spec.card, spec.border, spec.text, spec.mode);
  const slate = enforceMonotonicScale(slateRaw);
  const cyan = enforceMonotonicScale(buildAccentScale(spec.primary));
  const teal = enforceMonotonicScale(buildAccentScale(spec.harmony));
  const amber = enforceMonotonicScale(buildAccentScale(spec.warmth));
  const sky = enforceMonotonicScale(buildAccentScale(spec.breath));

  const borderRgbObj = hexToRgb(spec.border);
  const textMutedRgbObj = hexToRgb(spec.textMuted);
  const harmonyRgb = hexToCommaRgb(spec.harmony);
  const breathRgb = hexToCommaRgb(spec.breath);
  const warmthRgb = hexToCommaRgb(spec.warmth);
  const primaryRgb = hexToCommaRgb(spec.primary);
  const textRgb = hexToRgb(spec.text);

  const canvas: ThemeCanvasPalette = {
    canvasBg: spec.canvasBg,
    gridLine: `rgba(${borderRgbObj.r}, ${borderRgbObj.g}, ${borderRgbObj.b}, ${isDark ? 0.42 : 0.55})`,
    cursorLine: `rgba(${textMutedRgbObj.r}, ${textMutedRgbObj.g}, ${textMutedRgbObj.b}, ${isDark ? 0.34 : 0.36})`,
    axisText: `rgba(${textMutedRgbObj.r}, ${textMutedRgbObj.g}, ${textMutedRgbObj.b}, ${isDark ? 0.78 : 0.88})`,
    waveCore: spec.harmony,
    waveCoreBright: isDark ? mixHex(spec.harmony, '#ffffff', 0.42) : mixHex(spec.harmony, spec.text, 0.2),
    waveGlowRgb: harmonyRgb,
    breathLine: spec.breath,
    breathLineRgb: breathRgb,
    calmZoneRgb: harmonyRgb,
    calmZoneText: isDark ? mixHex(spec.harmony, '#ffffff', 0.25) : mixHex(spec.harmony, spec.text, 0.22),
    warmthHex: spec.warmth,
    warmthRgb,
    ringTrack: `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, ${isDark ? 0.14 : 0.11})`,
    primaryHex: spec.primary,
    primaryRgb,
    textPrimary: spec.text,
    textMuted: spec.textMuted,
    isDark
  };

  const cardRim = isDark
    ? 'rgba(255, 255, 255, 0.06)'
    : 'rgba(255, 255, 255, 0.82)';

  const surfaceShadow = isDark
    ? `0 12px 34px -18px rgba(0, 0, 0, 0.72), 0 1px 0 rgba(255, 255, 255, 0.03)`
    : `0 10px 28px -18px rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.20), 0 1px 2px rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.06)`;

  const uiConfig: ThemeUIConfigValues = {
    borderOpacity: isDark ? 0.45 : 0.65,
    bgOpacity: isDark ? 0.94 : 0.98,
    backdropBlur: isDark ? 6 : 0,
    shadowOpacity: isDark ? 0.22 : 0.08,
    borderRadius,
    padding: 18,
    gap: 20,
    glowIntensity,
    headerOpacity: isDark ? 0.96 : 0.98,
    texture: 'NONE',
    textureOpacity: 0,
    animationSpeed: 'STILL',
    fontTheme: typo.uiFontTheme,
    appBgColor: spec.bg,
    textColor: spec.text,
    primaryColor: spec.primary,
    secondaryColor: spec.warmth,
    cardRgb: hexToCommaRgb(spec.card),
    borderRgb: hexToCommaRgb(spec.border),
    chromaticAberration: 0,
    noiseIntensity: 0,
    zenMode: false,
    glassReflection: 0,
    saturation: 1.0
  };

  return {
    id: spec.id,
    name: spec.name,
    tagline: spec.tagline,
    category: spec.category,
    mode: spec.mode,
    typography: spec.typography,
    surfaces: {
      bg: spec.bg,
      bgElevated: spec.bgElevated,
      card: spec.card,
      cardInner: spec.cardInner,
      canvasBg: spec.canvasBg,
      border: spec.border,
      borderStrong: spec.borderStrong
    },
    ink: {
      text: spec.text,
      textSoft: spec.textSoft,
      textMuted: spec.textMuted
    },
    accents: {
      primary: spec.primary,
      primaryOnFill: spec.primaryOnFill,
      harmony: spec.harmony,
      warmth: spec.warmth,
      breath: spec.breath
    },
    atmosphere: {
      ambientCss: spec.ambientCss,
      cardRim,
      surfaceShadow,
      grainOpacity: spec.grainOpacity,
      borderRadius,
      glowIntensity
    },
    swatch: [spec.bg, spec.card, spec.primary, spec.harmony],
    canvas,
    scales: {
      slate,
      cyan,
      teal,
      amber,
      sky
    },
    uiConfig
  };
}

// ---------------------------------------------------------------------------
// 20 Curated Luxury Themes (4 Collections x 5 Themes = 12 Night / 8 Day)
// ---------------------------------------------------------------------------

export const HEART_THEMES: readonly HeartTheme[] = [
  // ===================== COLLECTION 1: GROUNDING & EARTH =====================
  createHeartTheme({
    id: 'hearthstone_ember',
    name: 'Hearthstone Ember',
    tagline: 'Smoked walnut, mahogany hearth, and burnished amber gold',
    category: 'grounding',
    mode: 'dark',
    typography: 'editorial_serif',
    bg: '#110d0b',
    bgElevated: '#16110e',
    card: '#1a1411',
    cardInner: '#140f0d',
    canvasBg: '#0e0b09',
    border: '#352922',
    borderStrong: '#4b3b31',
    text: '#f6efe6',
    textSoft: '#dfd1c0',
    textMuted: '#a89683',
    primary: '#e6a957',
    primaryOnFill: '#1a1209',
    harmony: '#68c4a0',
    warmth: '#dc7b52',
    breath: '#8ab4c9',
    ambientCss:
      'radial-gradient(ellipse 90% 52% at 18% -6%, rgba(230, 169, 87, 0.12), transparent 62%), radial-gradient(ellipse 75% 48% at 88% 12%, rgba(220, 123, 82, 0.08), transparent 60%), linear-gradient(180deg, #15100d 0%, #110d0b 48%, #0d0a08 100%)',
    grainOpacity: 0.032,
    borderRadius: 16
  }),
  createHeartTheme({
    id: 'kyoto_hinoki',
    name: 'Kyoto Hinoki',
    tagline: 'Honed travertine stone, washi paper, and deep cedar jade',
    category: 'grounding',
    mode: 'light',
    typography: 'sacred_serif',
    bg: '#f4efe6',
    bgElevated: '#f9f5ee',
    card: '#fbf8f2',
    cardInner: '#f1ebe0',
    canvasBg: '#f8f4ec',
    border: '#d7cec0',
    borderStrong: '#bfb4a2',
    text: '#231f1b',
    textSoft: '#453d34',
    textMuted: '#695f52',
    primary: '#266b5c',
    primaryOnFill: '#ffffff',
    harmony: '#347a60',
    warmth: '#b36f24',
    breath: '#3c6e85',
    ambientCss:
      'radial-gradient(ellipse 85% 50% at 12% -5%, rgba(179, 111, 36, 0.08), transparent 60%), radial-gradient(ellipse 70% 45% at 88% 8%, rgba(38, 107, 92, 0.06), transparent 62%), linear-gradient(180deg, #f6f2ea 0%, #f4efe6 55%, #eee7db 100%)',
    grainOpacity: 0.028,
    borderRadius: 14
  }),
  createHeartTheme({
    id: 'moss_basalt',
    name: 'Moss & Basalt',
    tagline: 'Wet volcanic stone, deep pine canopy, and lichen sage',
    category: 'grounding',
    mode: 'dark',
    typography: 'modern_humanist',
    bg: '#0b110e',
    bgElevated: '#0f1713',
    card: '#121c17',
    cardInner: '#0e1612',
    canvasBg: '#090e0b',
    border: '#24362c',
    borderStrong: '#344d3f',
    text: '#edf5ef',
    textSoft: '#c9dacf',
    textMuted: '#8ca597',
    primary: '#68c998',
    primaryOnFill: '#09150e',
    harmony: '#4ec7a8',
    warmth: '#dfb158',
    breath: '#76b7c9',
    ambientCss:
      'radial-gradient(ellipse 90% 52% at 22% -4%, rgba(104, 201, 152, 0.11), transparent 62%), radial-gradient(ellipse 70% 48% at 85% 18%, rgba(78, 199, 168, 0.07), transparent 62%), linear-gradient(180deg, #0d1511 0%, #0b110e 52%, #080d0b 100%)',
    grainOpacity: 0.032,
    borderRadius: 16
  }),
  createHeartTheme({
    id: 'terracotta_sun',
    name: 'Terracotta Sun',
    tagline: 'Sun-warmed limestone plaster, kiln clay, and olive sage',
    category: 'grounding',
    mode: 'light',
    typography: 'editorial_serif',
    bg: '#f6ede3',
    bgElevated: '#fbf4ec',
    card: '#fdf9f4',
    cardInner: '#f3e8dc',
    canvasBg: '#faf4ec',
    border: '#decbbd',
    borderStrong: '#c9b2a1',
    text: '#2b1c17',
    textSoft: '#4f3930',
    textMuted: '#73584c',
    primary: '#b54c32',
    primaryOnFill: '#ffffff',
    harmony: '#457050',
    warmth: '#b87626',
    breath: '#3a6d8c',
    ambientCss:
      'radial-gradient(ellipse 90% 50% at 80% -8%, rgba(184, 118, 38, 0.10), transparent 62%), radial-gradient(ellipse 70% 45% at 15% 10%, rgba(181, 76, 50, 0.07), transparent 60%), linear-gradient(180deg, #f8f0e7 0%, #f6ede3 56%, #f0e4d7 100%)',
    grainOpacity: 0.03,
    borderRadius: 18
  }),
  createHeartTheme({
    id: 'redwood_dusk',
    name: 'Redwood Dusk',
    tagline: 'Old-growth bark, twilight cedar, and burnished copper',
    category: 'grounding',
    mode: 'dark',
    typography: 'literary_serif',
    bg: '#140d0c',
    bgElevated: '#1a1110',
    card: '#1f1513',
    cardInner: '#18100f',
    canvasBg: '#100a09',
    border: '#3b2723',
    borderStrong: '#523832',
    text: '#f7ede6',
    textSoft: '#e2ccc0',
    textMuted: '#ad9082',
    primary: '#e38b5b',
    primaryOnFill: '#1c0e08',
    harmony: '#5dc0a2',
    warmth: '#e8b35a',
    breath: '#82b0c9',
    ambientCss:
      'radial-gradient(ellipse 90% 55% at 24% -6%, rgba(227, 139, 91, 0.12), transparent 62%), radial-gradient(ellipse 70% 45% at 82% 16%, rgba(232, 179, 90, 0.07), transparent 62%), linear-gradient(180deg, #18100e 0%, #140d0c 52%, #0f0909 100%)',
    grainOpacity: 0.034,
    borderRadius: 16
  }),

  // ===================== COLLECTION 2: WARMTH & LOVE =====================
  createHeartTheme({
    id: 'velvet_rosewood',
    name: 'Velvet Rosewood',
    tagline: 'Plum espresso velvet, rose-gold warmth, and champagne glow',
    category: 'warmth',
    mode: 'dark',
    typography: 'sacred_serif',
    bg: '#130b10',
    bgElevated: '#190f15',
    card: '#1e1219',
    cardInner: '#170e13',
    canvasBg: '#0f090d',
    border: '#3a2330',
    borderStrong: '#523344',
    text: '#faf0f3',
    textSoft: '#e5ced6',
    textMuted: '#b0929d',
    primary: '#e8929d',
    primaryOnFill: '#1d0b10',
    harmony: '#e5be7a',
    warmth: '#e29a6b',
    breath: '#9db1d9',
    ambientCss:
      'radial-gradient(ellipse 88% 52% at 20% -5%, rgba(232, 146, 157, 0.12), transparent 62%), radial-gradient(ellipse 72% 48% at 84% 12%, rgba(229, 190, 122, 0.08), transparent 60%), linear-gradient(180deg, #170d13 0%, #130b10 52%, #0f080c 100%)',
    grainOpacity: 0.028,
    borderRadius: 18
  }),
  createHeartTheme({
    id: 'honeyed_alabaster',
    name: 'Honeyed Alabaster',
    tagline: 'Translucent alabaster stone, ivory pearl, and antique honey',
    category: 'warmth',
    mode: 'light',
    typography: 'sacred_serif',
    bg: '#f8f3ea',
    bgElevated: '#fcf9f3',
    card: '#fffdf8',
    cardInner: '#f4eee2',
    canvasBg: '#fbf7ef',
    border: '#dfd5c5',
    borderStrong: '#c8baa5',
    text: '#241f1a',
    textSoft: '#493f34',
    textMuted: '#6f6253',
    primary: '#9e6518',
    primaryOnFill: '#ffffff',
    harmony: '#2c7a6e',
    warmth: '#b87424',
    breath: '#3a6e8c',
    ambientCss:
      'radial-gradient(ellipse 85% 48% at 50% -10%, rgba(184, 116, 36, 0.09), transparent 62%), radial-gradient(ellipse 70% 42% at 12% 14%, rgba(44, 122, 110, 0.05), transparent 62%), linear-gradient(180deg, #faf6ee 0%, #f8f3ea 55%, #f2ebde 100%)',
    grainOpacity: 0.024,
    borderRadius: 16
  }),
  createHeartTheme({
    id: 'candlelight_gold',
    name: 'Candlelight Gold',
    tagline: 'Low-kelvin sanctuary darkness, bronze leaf, and beeswax flame',
    category: 'warmth',
    mode: 'dark',
    typography: 'sacred_serif',
    bg: '#0e0b08',
    bgElevated: '#130f0b',
    card: '#18130e',
    cardInner: '#120e0a',
    canvasBg: '#0b0906',
    border: '#352a1e',
    borderStrong: '#4c3c2a',
    text: '#f8f1e4',
    textSoft: '#e2d4bd',
    textMuted: '#a8967c',
    primary: '#f0bc5c',
    primaryOnFill: '#1a1306',
    harmony: '#85c294',
    warmth: '#e38c4f',
    breath: '#b5b39c',
    ambientCss:
      'radial-gradient(ellipse 80% 50% at 50% -8%, rgba(240, 188, 92, 0.13), transparent 60%), radial-gradient(ellipse 70% 45% at 15% 20%, rgba(227, 140, 79, 0.07), transparent 62%), linear-gradient(180deg, #120e0a 0%, #0e0b08 55%, #0a0806 100%)',
    grainOpacity: 0.032,
    borderRadius: 16,
    glowIntensity: 0.18
  }),
  createHeartTheme({
    id: 'rose_quartz_dawn',
    name: 'Rose Quartz Dawn',
    tagline: 'Blush linen morning light, rose ivory, and deep dusty rose',
    category: 'warmth',
    mode: 'light',
    typography: 'literary_serif',
    bg: '#f9f1f1',
    bgElevated: '#fcf7f7',
    card: '#fffbfb',
    cardInner: '#f5eaea',
    canvasBg: '#fcf6f6',
    border: '#e2cfd1',
    borderStrong: '#ccb3b6',
    text: '#2a1a20',
    textSoft: '#523841',
    textMuted: '#785863',
    primary: '#a8425c',
    primaryOnFill: '#ffffff',
    harmony: '#3b7867',
    warmth: '#b57235',
    breath: '#4d699c',
    ambientCss:
      'radial-gradient(ellipse 88% 52% at 18% -6%, rgba(168, 66, 92, 0.08), transparent 62%), radial-gradient(ellipse 75% 48% at 86% 10%, rgba(181, 114, 53, 0.06), transparent 62%), linear-gradient(180deg, #fbf4f4 0%, #f9f1f1 56%, #f3e7e8 100%)',
    grainOpacity: 0.025,
    borderRadius: 18
  }),
  createHeartTheme({
    id: 'saffron_clove',
    name: 'Saffron & Clove',
    tagline: 'Aged saddle leather, spiced clove, and radiant saffron',
    category: 'warmth',
    mode: 'dark',
    typography: 'editorial_serif',
    bg: '#14100a',
    bgElevated: '#1a150d',
    card: '#201910',
    cardInner: '#19130c',
    canvasBg: '#100c07',
    border: '#3d3020',
    borderStrong: '#56442d',
    text: '#f6efe2',
    textSoft: '#e0d1b8',
    textMuted: '#ab987a',
    primary: '#efb040',
    primaryOnFill: '#1c1406',
    harmony: '#55ba9d',
    warmth: '#e37d4b',
    breath: '#7aaec4',
    ambientCss:
      'radial-gradient(ellipse 88% 50% at 78% -6%, rgba(239, 176, 64, 0.12), transparent 62%), radial-gradient(ellipse 72% 46% at 16% 16%, rgba(227, 125, 75, 0.08), transparent 60%), linear-gradient(180deg, #18130c 0%, #14100a 54%, #0f0b07 100%)',
    grainOpacity: 0.032,
    borderRadius: 16
  }),

  // ===================== COLLECTION 3: SUPERNATURAL & CELESTIAL =====================
  createHeartTheme({
    id: 'celestial_brass',
    name: 'Celestial Brass',
    tagline: 'Midnight observatory sapphire and antique champagne brass',
    category: 'supernatural',
    mode: 'dark',
    typography: 'sacred_serif',
    bg: '#090c18',
    bgElevated: '#0d1122',
    card: '#11162a',
    cardInner: '#0d1121',
    canvasBg: '#070a14',
    border: '#242e52',
    borderStrong: '#344273',
    text: '#eef1fa',
    textSoft: '#cbd3eb',
    textMuted: '#8f9bc0',
    primary: '#e6c170',
    primaryOnFill: '#141006',
    harmony: '#64c8d4',
    warmth: '#e6a656',
    breath: '#79a8eb',
    ambientCss:
      'radial-gradient(ellipse 92% 56% at 50% -10%, rgba(121, 168, 235, 0.14), transparent 60%), radial-gradient(ellipse 70% 42% at 84% 14%, rgba(230, 193, 112, 0.09), transparent 60%), linear-gradient(180deg, #0b0f1e 0%, #090c18 54%, #060912 100%)',
    grainOpacity: 0.028,
    borderRadius: 16,
    glowIntensity: 0.18
  }),
  createHeartTheme({
    id: 'amethyst_veil',
    name: 'Amethyst Veil',
    tagline: 'Twilight plum nebula, orchid light, and rose champagne',
    category: 'supernatural',
    mode: 'dark',
    typography: 'sacred_serif',
    bg: '#0e0918',
    bgElevated: '#130d21',
    card: '#181128',
    cardInner: '#120d1f',
    canvasBg: '#0b0714',
    border: '#30234d',
    borderStrong: '#44326b',
    text: '#f3eefc',
    textSoft: '#d6c8eb',
    textMuted: '#9e8cb8',
    primary: '#c094f7',
    primaryOnFill: '#160c24',
    harmony: '#eba686',
    warmth: '#e5be73',
    breath: '#6ec4d9',
    ambientCss:
      'radial-gradient(ellipse 90% 54% at 25% -6%, rgba(192, 148, 247, 0.14), transparent 62%), radial-gradient(ellipse 72% 48% at 82% 14%, rgba(235, 166, 134, 0.09), transparent 62%), linear-gradient(180deg, #120c1f 0%, #0e0918 52%, #0a0612 100%)',
    grainOpacity: 0.028,
    borderRadius: 18,
    glowIntensity: 0.18
  }),
  createHeartTheme({
    id: 'aurora_borealis',
    name: 'Aurora Borealis',
    tagline: 'Fjord midnight obsidian draped in emerald-mint silk light',
    category: 'supernatural',
    mode: 'dark',
    typography: 'geometric_luxe',
    bg: '#071016',
    bgElevated: '#0b161e',
    card: '#0e1b24',
    cardInner: '#0a151c',
    canvasBg: '#060d12',
    border: '#1d3544',
    borderStrong: '#2b4d62',
    text: '#ecf7f8',
    textSoft: '#c5e0e4',
    textMuted: '#84a8b0',
    primary: '#4ce0b6',
    primaryOnFill: '#061a14',
    harmony: '#52d1d9',
    warmth: '#e8b861',
    breath: '#6dbcf2',
    ambientCss:
      'radial-gradient(ellipse 95% 50% at 32% -10%, rgba(76, 224, 182, 0.13), transparent 58%), radial-gradient(ellipse 75% 46% at 78% 4%, rgba(109, 188, 242, 0.11), transparent 60%), linear-gradient(180deg, #09141c 0%, #071016 54%, #050c11 100%)',
    grainOpacity: 0.025,
    borderRadius: 16,
    glowIntensity: 0.16
  }),
  createHeartTheme({
    id: 'bioluminescent_tide',
    name: 'Bioluminescent Tide',
    tagline: 'Abyssal ocean slate illuminated by opal reef caustics',
    category: 'supernatural',
    mode: 'dark',
    typography: 'geometric_luxe',
    bg: '#050e15',
    bgElevated: '#08141d',
    card: '#0b1924',
    cardInner: '#08131c',
    canvasBg: '#040b11',
    border: '#193447',
    borderStrong: '#254a64',
    text: '#eaf7f9',
    textSoft: '#c2dfe6',
    textMuted: '#81a4b0',
    primary: '#3ed6d6',
    primaryOnFill: '#04181a',
    harmony: '#50d9b8',
    warmth: '#e5bc75',
    breath: '#63b4ed',
    ambientCss:
      'radial-gradient(ellipse 92% 52% at 68% -8%, rgba(62, 214, 214, 0.13), transparent 60%), radial-gradient(ellipse 76% 48% at 16% 14%, rgba(80, 217, 184, 0.09), transparent 62%), linear-gradient(180deg, #07121b 0%, #050e15 54%, #030a0f 100%)',
    grainOpacity: 0.024,
    borderRadius: 16,
    glowIntensity: 0.17
  }),
  createHeartTheme({
    id: 'opalescent_mist',
    name: 'Opalescent Mist',
    tagline: 'Pearl-mist silk, iris indigo, and aquamarine iridescence',
    category: 'supernatural',
    mode: 'light',
    typography: 'sacred_serif',
    bg: '#f3f2f8',
    bgElevated: '#f8f7fc',
    card: '#fcfbff',
    cardInner: '#edeaf5',
    canvasBg: '#f7f6fb',
    border: '#d5d1e6',
    borderStrong: '#bdb6d6',
    text: '#1d1a2e',
    textSoft: '#413b5c',
    textMuted: '#655d85',
    primary: '#5146a3',
    primaryOnFill: '#ffffff',
    harmony: '#247e85',
    warmth: '#a8742b',
    breath: '#3d6da8',
    ambientCss:
      'radial-gradient(ellipse 90% 52% at 16% -6%, rgba(81, 70, 163, 0.08), transparent 60%), radial-gradient(ellipse 76% 48% at 86% 8%, rgba(36, 126, 133, 0.07), transparent 62%), linear-gradient(180deg, #f6f5fa 0%, #f3f2f8 55%, #eceaf4 100%)',
    grainOpacity: 0.022,
    borderRadius: 18
  }),

  // ===================== COLLECTION 4: EXECUTIVE ATELIER =====================
  createHeartTheme({
    id: 'obsidian_atelier',
    name: 'Obsidian Atelier',
    tagline: 'Matte anodized graphite paired with brushed champagne platinum',
    category: 'atelier',
    mode: 'dark',
    typography: 'modern_humanist',
    bg: '#0b0c0e',
    bgElevated: '#101215',
    card: '#14161a',
    cardInner: '#101216',
    canvasBg: '#090a0c',
    border: '#282c33',
    borderStrong: '#3b414b',
    text: '#f3f4f6',
    textSoft: '#d2d5dc',
    textMuted: '#9399a6',
    primary: '#d9be8b',
    primaryOnFill: '#16130c',
    harmony: '#5bc6b0',
    warmth: '#e09f53',
    breath: '#7aaad6',
    ambientCss:
      'radial-gradient(ellipse 85% 48% at 50% -10%, rgba(217, 190, 139, 0.08), transparent 60%), linear-gradient(180deg, #0e1013 0%, #0b0c0e 55%, #08090b 100%)',
    grainOpacity: 0.026,
    borderRadius: 14,
    glowIntensity: 0.1
  }),
  createHeartTheme({
    id: 'smoked_titanium',
    name: 'Smoked Titanium',
    tagline: 'Machined gunmetal charcoal, ice cobalt, and horological teal',
    category: 'atelier',
    mode: 'dark',
    typography: 'architectural_grotesk',
    bg: '#0d1117',
    bgElevated: '#121720',
    card: '#161c25',
    cardInner: '#11161e',
    canvasBg: '#0a0e13',
    border: '#293444',
    borderStrong: '#3a4960',
    text: '#eef2f7',
    textSoft: '#c8d3e0',
    textMuted: '#8998ac',
    primary: '#6ab3f5',
    primaryOnFill: '#071422',
    harmony: '#54c7b7',
    warmth: '#dfa076',
    breath: '#82bcf2',
    ambientCss:
      'radial-gradient(ellipse 88% 50% at 30% -8%, rgba(106, 179, 245, 0.10), transparent 60%), radial-gradient(ellipse 70% 44% at 86% 12%, rgba(84, 199, 183, 0.06), transparent 62%), linear-gradient(180deg, #10151d 0%, #0d1117 55%, #090c11 100%)',
    grainOpacity: 0.024,
    borderRadius: 12,
    glowIntensity: 0.12
  }),
  createHeartTheme({
    id: 'sandstone_journal',
    name: 'Sandstone Journal',
    tagline: 'Warm sandstone parchment, crisp cream card, and mineral teal',
    category: 'atelier',
    mode: 'light',
    typography: 'editorial_serif',
    bg: '#f5efe6',
    bgElevated: '#faf6ef',
    card: '#fdfbf7',
    cardInner: '#efe7db',
    canvasBg: '#f9f5ee',
    border: '#dbd1c3',
    borderStrong: '#c2b5a4',
    text: '#1f1e1b',
    textSoft: '#423e36',
    textMuted: '#666053',
    primary: '#1c6a6c',
    primaryOnFill: '#ffffff',
    harmony: '#2e7a62',
    warmth: '#ad7320',
    breath: '#2d6891',
    ambientCss:
      'radial-gradient(ellipse 88% 50% at 15% -6%, rgba(173, 115, 32, 0.08), transparent 62%), radial-gradient(ellipse 72% 46% at 88% 10%, rgba(28, 106, 108, 0.06), transparent 62%), linear-gradient(180deg, #f8f3eb 0%, #f5efe6 56%, #efe7da 100%)',
    grainOpacity: 0.026,
    borderRadius: 16
  }),
  createHeartTheme({
    id: 'nordic_porcelain',
    name: 'Nordic Porcelain',
    tagline: 'Matte ceramic porcelain, crisp white planes, and fjord blue',
    category: 'atelier',
    mode: 'light',
    typography: 'modern_humanist',
    bg: '#f2f5f7',
    bgElevated: '#f8fafc',
    card: '#ffffff',
    cardInner: '#edf1f4',
    canvasBg: '#f7f9fb',
    border: '#d2dbe2',
    borderStrong: '#b6c4cf',
    text: '#15202b',
    textSoft: '#344656',
    textMuted: '#566b7d',
    primary: '#1c628a',
    primaryOnFill: '#ffffff',
    harmony: '#227975',
    warmth: '#ad762c',
    breath: '#2c74a8',
    ambientCss:
      'radial-gradient(ellipse 86% 48% at 82% -8%, rgba(28, 98, 138, 0.07), transparent 60%), radial-gradient(ellipse 68% 42% at 14% 10%, rgba(34, 121, 117, 0.05), transparent 62%), linear-gradient(180deg, #f5f8fa 0%, #f2f5f7 56%, #eaeff2 100%)',
    grainOpacity: 0.016,
    borderRadius: 14
  }),
  createHeartTheme({
    id: 'botanical_linen',
    name: 'Botanical Linen',
    tagline: 'Raw flax-sage linen, cotton card, and conservatory emerald',
    category: 'atelier',
    mode: 'light',
    typography: 'literary_serif',
    bg: '#f1f4ee',
    bgElevated: '#f7f9f5',
    card: '#fbfcf9',
    cardInner: '#eaefe6',
    canvasBg: '#f6f8f4',
    border: '#d0dacb',
    borderStrong: '#b6c5af',
    text: '#18241d',
    textSoft: '#374c40',
    textMuted: '#586e61',
    primary: '#216952',
    primaryOnFill: '#ffffff',
    harmony: '#2c7d64',
    warmth: '#a87421',
    breath: '#327087',
    ambientCss:
      'radial-gradient(ellipse 86% 50% at 20% -6%, rgba(33, 105, 82, 0.07), transparent 62%), radial-gradient(ellipse 72% 44% at 86% 8%, rgba(168, 116, 33, 0.06), transparent 62%), linear-gradient(180deg, #f4f7f2 0%, #f1f4ee 56%, #e9eee5 100%)',
    grainOpacity: 0.025,
    borderRadius: 16
  })
];

export const HEART_THEME_MAP: Readonly<Record<string, HeartTheme>> = Object.fromEntries(
  HEART_THEMES.map(theme => [theme.id, theme])
);

export function getHeartThemeById(id: string | null | undefined): HeartTheme {
  if (id && HEART_THEME_MAP[id]) return HEART_THEME_MAP[id];
  return HEART_THEME_MAP[DEFAULT_DARK_THEME_ID];
}

export function getDefaultThemeForMode(mode: 'dark' | 'light'): HeartTheme {
  return getHeartThemeById(mode === 'light' ? DEFAULT_LIGHT_THEME_ID : DEFAULT_DARK_THEME_ID);
}
