/**
 * Pure 20-theme materiality-first registry, WCAG color math, and 11-stop scale engine.
 * Zero DOM/window/Vite imports at module load so Node unit tests import it directly.
 */

export type ThemeCategory = 'grounding' | 'warmth' | 'supernatural' | 'atelier';

export type ThemeTypographyId =
  | 'editorial_serif'
  | 'sacred_serif'
  | 'literary_serif'
  | 'modern_humanist'
  | 'geometric_luxe'
  | 'architectural_grotesk';

export type ThemeMaterialClass =
  | 'washi_stone'
  | 'walnut_brass_glass'
  | 'frosted_botanical_glass'
  | 'luminous_quartz_opal'
  | 'sacred_crystal_brass'
  | 'horology_titanium'
  | 'hifi_aluminum_oled'
  | 'walnut_inlaid_linen'
  | 'honed_onyx_mercury';

export type ThemeDialStyle =
  | 'kyoto_jade'
  | 'brass_horology'
  | 'botanical_orb'
  | 'ceramic_medallion'
  | 'frosted_lens'
  | 'quartz_crystal'
  | 'alabaster_lantern'
  | 'jeweled_rosewood'
  | 'solar_twilight'
  | 'porcelain_gold'
  | 'celestial_astrolabe'
  | 'jellyfish_opal'
  | 'aurora_crystal'
  | 'amethyst_mandala'
  | 'pearl_prism'
  | 'swiss_chronograph'
  | 'oled_bezel'
  | 'editorial_enamel'
  | 'liquid_mercury'
  | 'brass_marble';

export type ThemeCanvasWellStyle = 'none' | 'leather' | 'sapphire' | 'oled' | 'stone' | 'frost' | 'paper';

export type ColorScaleStop = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 950;
export type ColorScale = Record<ColorScaleStop, string>;

export const SCALE_STOPS: readonly ColorScaleStop[] = [
  50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950
];

export const MATERIAL_CLASSES: readonly ThemeMaterialClass[] = [
  'washi_stone',
  'walnut_brass_glass',
  'frosted_botanical_glass',
  'luminous_quartz_opal',
  'sacred_crystal_brass',
  'horology_titanium',
  'hifi_aluminum_oled',
  'walnut_inlaid_linen',
  'honed_onyx_mercury'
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
  /** Letter spacing that suits this title face at the app's title sizes. */
  titleTracking: string;
  /** Title weight. Cormorant's hairlines need the heavier cut at 14 to 24 px. */
  titleWeight: number;
  /** Extra space between words, for faces whose own space is too narrow to read at small sizes. */
  wordGap: string;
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
  waveStops: [string, string, string];
  waveSparkHex: string;
  waveSparkRgb: string;
  fillTopRgba: string;
  fillMidRgba: string;
  breathLine: string;
  breathLineRgb: string;
  calmZoneRgb: string;
  calmZoneStartRgba: string;
  calmZoneEndRgba: string;
  calmZoneText: string;
  warmthHex: string;
  warmthRgb: string;
  ringTrack: string;
  primaryHex: string;
  primaryRgb: string;
  textPrimary: string;
  textMuted: string;
  wellStyle: ThemeCanvasWellStyle;
  /** Gold that reads on this theme's charts. Only for a goal that has been reached. */
  goal: string;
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
  modeBadgeLabel: 'Day' | 'Night' | 'Hybrid';
  typography: ThemeTypographyId;
  backdropFile: string;
  materialClass: ThemeMaterialClass;
  dialStyle: ThemeDialStyle;
  oledCharts: boolean;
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
    ambientVeilCss: string;
    cardRim: string;
    surfaceShadow: string;
    wellShadow: string;
    grainOpacity: number;
    borderRadius: number;
    glowIntensity: number;
    cardBgAlpha: number;
    cardInnerAlpha: number;
    cardBlurPx: number;
    cardSaturate: number;
    metallicTrimHex: string;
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

export const DEFAULT_DARK_THEME_ID = 'redwood_hearth';
export const DEFAULT_LIGHT_THEME_ID = 'kyoto_sanctuary';

export const LEGACY_THEME_ID_MAP: Record<string, string> = {
  hearthstone_ember: 'redwood_hearth',
  kyoto_hinoki: 'kyoto_sanctuary',
  moss_basalt: 'moss_conservatory',
  terracotta_sun: 'tuscan_limestone',
  redwood_dusk: 'redwood_hearth',
  velvet_rosewood: 'velvet_rosewood',
  honeyed_alabaster: 'honeyed_alabaster',
  candlelit_beeswax: 'velvet_rosewood',
  golden_saffron: 'golden_hour_silk',
  blush_silk: 'rose_quartz_cathedral',
  celestial_obsidian: 'celestial_astrolabe',
  twilight_amethyst: 'amethyst_temple',
  aurora_fjord: 'aurora_glass',
  moonlit_lagoon: 'bioluminescent_lagoon',
  pearlescent_opal: 'pearlescent_cloud',
  obsidian_brass: 'smoked_onyx_mercury',
  sandstone_journal: 'editorial_monograph',
  nordic_linen: 'cashmere_linen',
  titanium_studio: 'haute_horlogerie',
  midnight_editorial: 'alpine_thermal_dawn'
};

export const THEME_CATEGORIES: readonly ThemeCategoryMeta[] = [
  {
    id: 'grounding',
    label: 'Grounding',
    description: 'Honed travertine, oiled redwood, mossy glasshouse, limestone, and thermal mist.'
  },
  {
    id: 'warmth',
    label: 'Warmth & Love',
    description: 'Backlit rose quartz, honeyed alabaster, velvet rosewood, dusk silk, and linen.'
  },
  {
    id: 'supernatural',
    label: 'Supernatural',
    description: 'Celestial brass, nocturnal lagoon, Arctic aurora, amethyst temple, and opal cloud.'
  },
  {
    id: 'atelier',
    label: 'Atelier',
    description: 'Swiss guilloche, acoustic hi-fi OLED, cotton monograph, onyx mercury, and marble.'
  }
];

export const TYPOGRAPHY_STACKS: Record<ThemeTypographyId, TypographyStack> = {
  editorial_serif: {
    id: 'editorial_serif',
    label: 'Fraunces Editorial',
    display: "'Fraunces', 'Cormorant Garamond', Georgia, serif",
    body: "'Plus Jakarta Sans', 'DM Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    titleTracking: '-0.012em',
    titleWeight: 600,
    wordGap: '0.06em',
    uiFontTheme: 'SCIENTIFIC'
  },
  sacred_serif: {
    id: 'sacred_serif',
    label: 'Cormorant Sanctuary',
    display: "'Cormorant Garamond', Georgia, serif",
    body: "'DM Sans', 'Plus Jakarta Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    titleTracking: '0',
    titleWeight: 700,
    wordGap: '0',
    uiFontTheme: 'SCIENTIFIC'
  },
  literary_serif: {
    id: 'literary_serif',
    label: 'Lora Literary',
    display: "'Lora', Georgia, serif",
    body: "'Plus Jakarta Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    titleTracking: '-0.005em',
    titleWeight: 600,
    wordGap: '0.06em',
    uiFontTheme: 'SCIENTIFIC'
  },
  modern_humanist: {
    id: 'modern_humanist',
    label: 'Jakarta Humanist',
    display: "'Plus Jakarta Sans', system-ui, sans-serif",
    body: "'Plus Jakarta Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    titleTracking: '-0.015em',
    titleWeight: 600,
    wordGap: '0.06em',
    uiFontTheme: 'SCIENTIFIC'
  },
  geometric_luxe: {
    id: 'geometric_luxe',
    label: 'Outfit Geometric',
    display: "'Outfit', 'Plus Jakarta Sans', system-ui, sans-serif",
    body: "'DM Sans', 'Plus Jakarta Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    titleTracking: '0',
    titleWeight: 600,
    wordGap: '0',
    uiFontTheme: 'SCIENTIFIC'
  },
  architectural_grotesk: {
    id: 'architectural_grotesk',
    label: 'Space Grotesk',
    display: "'Space Grotesk', 'Plus Jakarta Sans', system-ui, sans-serif",
    body: "'Plus Jakarta Sans', system-ui, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
    titleTracking: '-0.015em',
    titleWeight: 600,
    wordGap: '0.06em',
    uiFontTheme: 'SCIENTIFIC'
  }
};

export function getTypographyStack(id: ThemeTypographyId): TypographyStack {
  return TYPOGRAPHY_STACKS[id] || TYPOGRAPHY_STACKS.modern_humanist;
}

const MATERIAL_DEFAULTS: Record<
  ThemeMaterialClass,
  { bgOpacity: number; innerOpacity: number; headerOpacity: number; blurPx: number; saturate: number }
> = {
  washi_stone: { bgOpacity: 0.80, innerOpacity: 0.72, headerOpacity: 0.86, blurPx: 12, saturate: 120 },
  walnut_brass_glass: { bgOpacity: 0.72, innerOpacity: 0.82, headerOpacity: 0.80, blurPx: 18, saturate: 138 },
  frosted_botanical_glass: { bgOpacity: 0.64, innerOpacity: 0.72, headerOpacity: 0.72, blurPx: 20, saturate: 155 },
  luminous_quartz_opal: { bgOpacity: 0.74, innerOpacity: 0.68, headerOpacity: 0.80, blurPx: 16, saturate: 135 },
  sacred_crystal_brass: { bgOpacity: 0.68, innerOpacity: 0.78, headerOpacity: 0.76, blurPx: 18, saturate: 145 },
  horology_titanium: { bgOpacity: 0.82, innerOpacity: 0.86, headerOpacity: 0.86, blurPx: 12, saturate: 125 },
  hifi_aluminum_oled: { bgOpacity: 0.88, innerOpacity: 0.86, headerOpacity: 0.92, blurPx: 10, saturate: 115 },
  walnut_inlaid_linen: { bgOpacity: 0.86, innerOpacity: 0.80, headerOpacity: 0.90, blurPx: 10, saturate: 115 },
  honed_onyx_mercury: { bgOpacity: 0.72, innerOpacity: 0.82, headerOpacity: 0.80, blurPx: 16, saturate: 132 }
};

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

/** The same color, moved step by step away from the surface until it reads at 4.5 : 1 on it. */
export function readableOn(hex: string, surfaceHex: string, ratio = 4.5): string {
  const away = relativeLuminance(surfaceHex) > 0.18 ? '#000000' : '#ffffff';
  let out = hex;
  for (let i = 0; i < 40 && contrastRatio(out, surfaceHex) < ratio; i++) out = mixHex(out, away, 0.05);
  return out;
}

/** The one gold used for a reached goal, bright on dark charts and deep on light ones. */
export function goalGoldOn(canvasBgHex: string): string {
  return readableOn(relativeLuminance(canvasBgHex) > 0.18 ? '#a8740f' : '#f6c453', canvasBgHex);
}

/** The surface that small text has the hardest time on: the darkest one in Day. White in Night, for button words. */
export function hardestPaper(mode: 'dark' | 'light', surfaces: string[]): string {
  return mode === 'dark'
    ? '#ffffff'
    : surfaces.reduce((a, b) => (relativeLuminance(a) < relativeLuminance(b) ? a : b));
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
  mode: 'dark' | 'light',
  paperHex = hardestPaper(mode, [bgHex, cardHex])
): ColorScale {
  if (mode === 'dark') {
    const deep = mixHex(bgHex, '#000000', 0.24);
    const borderStrong = mixHex(borderHex, textHex, 0.14);
    const midMuted = readableOn(mixHex(borderStrong, textHex, 0.26), cardHex);
    const muted = mixHex(borderStrong, textHex, 0.42);
    const secondary = mixHex(borderStrong, textHex, 0.62);
    const soft = mixHex(borderStrong, textHex, 0.8);
    const nearText = mixHex(textHex, '#ffffff', 0.12);
    const brightest = mixHex(textHex, '#ffffff', 0.45);
    return {
      50: hexToRgbTriplet(brightest),
      100: hexToRgbTriplet(textHex),
      200: hexToRgbTriplet(
        nearText === textHex ? mixHex(borderHex, textHex, 0.92) : mixHex(borderHex, textHex, 0.9)
      ),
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

  const s50 = mixHex(cardHex, '#ffffff', 0.35);
  const s100 = mixHex(bgHex, cardHex, 0.25);
  const s200 = borderHex;
  const s300 = mixHex(borderHex, textHex, 0.14);
  const s400 = readableOn(mixHex(borderHex, textHex, 0.32), paperHex);
  const s500 = readableOn(mixHex(borderHex, textHex, 0.5), paperHex, 5);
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
 * with fixed saturation so luminance decreases strictly monotonically. From 600 down
 * every stop reads on `paperHex` as text, and carries white text as a button. In Day, pass the
 * card as `washHex` so the two palest stops are a wash of the accent over the theme's own paper.
 */
export function buildAccentScale(anchorHex: string, paperHex = '#ffffff', washHex?: string): ColorScale {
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
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    out[stop] = hexToRgbTriplet(stop >= 600 ? readableOn(hex, paperHex) : hex);
  }
  if (washHex) {
    out[50] = hexToRgbTriplet(mixHex(washHex, anchorHex, 0.07));
    out[100] = hexToRgbTriplet(mixHex(washHex, anchorHex, 0.14));
  }
  return enforceMonotonicScale(out);
}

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
  modeBadgeLabel?: 'Day' | 'Night' | 'Hybrid';
  typography: ThemeTypographyId;
  materialClass: ThemeMaterialClass;
  dialStyle: ThemeDialStyle;
  wellStyle: ThemeCanvasWellStyle;
  oledCharts?: boolean;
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
  waveStops: [string, string, string];
  metallicTrimHex: string;
  ambientCss: string;
  ambientVeilCss: string;
  grainOpacity: number;
  borderRadius?: number;
  glowIntensity?: number;
}

function createHeartTheme(spec: HeartThemeSpec): HeartTheme {
  const isDark = spec.mode === 'dark';
  const oledCharts = Boolean(spec.oledCharts);
  const canvasIsDark = oledCharts ? true : isDark;
  const typo = getTypographyStack(spec.typography);
  const mat = MATERIAL_DEFAULTS[spec.materialClass];
  const borderRadius = spec.borderRadius ?? 16;
  const glowIntensity = spec.glowIntensity ?? (isDark ? 0.16 : 0.07);

  const paper = hardestPaper(spec.mode, [spec.bg, spec.bgElevated, spec.card, spec.cardInner]);
  const slate = enforceMonotonicScale(
    buildNeutralScale(spec.bg, spec.card, spec.border, spec.text, spec.mode, paper)
  );
  const wash = isDark ? undefined : spec.card;
  const cyan = buildAccentScale(spec.primary, paper, wash);
  const teal = buildAccentScale(spec.harmony, paper, wash);
  const amber = buildAccentScale(spec.warmth, paper, wash);
  const sky = buildAccentScale(spec.breath, paper, wash);

  const textMuted = isDark ? spec.textMuted : readableOn(spec.textMuted, paper);
  const borderRgbObj = hexToRgb(spec.border);
  const textMutedRgbObj = hexToRgb(textMuted);
  const harmonyRgb = hexToCommaRgb(spec.harmony);
  const breathRgb = hexToCommaRgb(spec.breath);
  const warmthRgb = hexToCommaRgb(spec.warmth);
  const primaryRgb = hexToCommaRgb(spec.primary);
  const textRgb = hexToRgb(spec.text);
  const trimRgb = hexToRgb(spec.metallicTrimHex);
  const wave0Rgb = hexToCommaRgb(spec.waveStops[0]);
  const wave1Rgb = hexToCommaRgb(spec.waveStops[1]);
  const wave2Rgb = hexToCommaRgb(spec.waveStops[2]);

  const canvasTextPrimary = oledCharts ? '#f8fafc' : spec.text;
  const canvasTextMuted = oledCharts ? '#94a3b8' : textMuted;
  const canvasGridLine = oledCharts
    ? 'rgba(148, 163, 184, 0.12)'
    : `rgba(${borderRgbObj.r}, ${borderRgbObj.g}, ${borderRgbObj.b}, ${isDark ? 0.36 : 0.52})`;
  const canvasCursorLine = oledCharts
    ? 'rgba(148, 163, 184, 0.34)'
    : `rgba(${textMutedRgbObj.r}, ${textMutedRgbObj.g}, ${textMutedRgbObj.b}, ${isDark ? 0.34 : 0.38})`;
  const canvasAxisText = oledCharts
    ? 'rgba(203, 213, 225, 0.72)'
    : `rgba(${textMutedRgbObj.r}, ${textMutedRgbObj.g}, ${textMutedRgbObj.b}, ${isDark ? 0.78 : 0.88})`;

  const waveSparkHex = canvasIsDark
    ? mixHex(spec.waveStops[2], '#ffffff', 0.45)
    : mixHex(spec.waveStops[2], spec.text, 0.4);

  const canvas: ThemeCanvasPalette = {
    canvasBg: spec.canvasBg,
    gridLine: canvasGridLine,
    cursorLine: canvasCursorLine,
    axisText: canvasAxisText,
    waveCore: spec.waveStops[0],
    waveCoreBright: canvasIsDark
      ? mixHex(spec.waveStops[1], '#ffffff', 0.34)
      : mixHex(spec.waveStops[0], spec.text, 0.18),
    waveGlowRgb: wave0Rgb,
    waveStops: spec.waveStops,
    waveSparkHex,
    waveSparkRgb: wave2Rgb,
    fillTopRgba: `rgba(${wave0Rgb}, ${canvasIsDark ? 0.28 : 0.22})`,
    fillMidRgba: `rgba(${wave1Rgb}, ${canvasIsDark ? 0.11 : 0.08})`,
    breathLine: spec.breath,
    breathLineRgb: breathRgb,
    calmZoneRgb: wave0Rgb,
    calmZoneStartRgba: `rgba(${wave0Rgb}, ${canvasIsDark ? 0.20 : 0.16})`,
    calmZoneEndRgba: `rgba(${wave2Rgb}, ${canvasIsDark ? 0.04 : 0.03})`,
    calmZoneText: canvasIsDark
      ? mixHex(spec.waveStops[0], '#ffffff', 0.32)
      : mixHex(spec.waveStops[0], spec.text, 0.22),
    warmthHex: spec.warmth,
    warmthRgb,
    ringTrack: canvasIsDark
      ? 'rgba(248, 250, 252, 0.12)'
      : `rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.12)`,
    primaryHex: spec.primary,
    primaryRgb,
    textPrimary: canvasTextPrimary,
    textMuted: canvasTextMuted,
    wellStyle: spec.wellStyle,
    goal: goalGoldOn(spec.canvasBg),
    isDark: canvasIsDark
  };

  const cardRim = isDark
    ? `rgba(${trimRgb.r}, ${trimRgb.g}, ${trimRgb.b}, 0.32)`
    : 'rgba(255, 255, 255, 0.88)';

  const surfaceShadow = isDark
    ? `0 18px 42px -20px rgba(0, 0, 0, 0.82), 0 2px 6px rgba(0, 0, 0, 0.34)`
    : `0 14px 34px -20px rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.22), 0 2px 5px rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.07)`;

  const wellShadow = canvasIsDark
    ? 'inset 0 2px 12px rgba(0, 0, 0, 0.68), inset 0 1px 0 rgba(255, 255, 255, 0.06)'
    : `inset 0 2px 8px rgba(${textRgb.r}, ${textRgb.g}, ${textRgb.b}, 0.09), inset 0 1px 0 rgba(255, 255, 255, 0.72)`;

  const uiConfig: ThemeUIConfigValues = {
    borderOpacity: isDark ? 0.56 : 0.74,
    bgOpacity: mat.bgOpacity,
    backdropBlur: mat.blurPx,
    shadowOpacity: isDark ? 0.28 : 0.10,
    borderRadius,
    padding: 18,
    gap: 20,
    glowIntensity,
    headerOpacity: mat.headerOpacity,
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
    saturation: mat.saturate / 100
  };

  return {
    id: spec.id,
    name: spec.name,
    tagline: spec.tagline,
    category: spec.category,
    mode: spec.mode,
    modeBadgeLabel: spec.modeBadgeLabel ?? (spec.mode === 'light' ? 'Day' : 'Night'),
    typography: spec.typography,
    backdropFile: `themes/${spec.id}.webp`,
    materialClass: spec.materialClass,
    dialStyle: spec.dialStyle,
    oledCharts,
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
      textMuted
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
      ambientVeilCss: spec.ambientVeilCss,
      cardRim,
      surfaceShadow,
      wellShadow,
      grainOpacity: spec.grainOpacity,
      borderRadius,
      glowIntensity,
      cardBgAlpha: mat.bgOpacity,
      cardInnerAlpha: mat.innerOpacity,
      cardBlurPx: mat.blurPx,
      cardSaturate: mat.saturate,
      metallicTrimHex: spec.metallicTrimHex
    },
    swatch: [spec.bg, spec.waveStops[0], spec.primary, spec.waveStops[2]],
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
// 20 Approved Materiality-First Luxury Themes (11 Night / 9 Day incl. Hybrid)
// ---------------------------------------------------------------------------

export const HEART_THEMES: readonly HeartTheme[] = [
  // ===================== COLLECTION I: GROUNDING (5) =====================
  createHeartTheme({
    id: 'kyoto_sanctuary',
    name: 'Kyoto Sanctuary',
    tagline: 'Honed travertine, washi panels, hinoki bronze, and cedar jade',
    category: 'grounding',
    mode: 'light',
    typography: 'sacred_serif',
    materialClass: 'washi_stone',
    dialStyle: 'kyoto_jade',
    wellStyle: 'paper',
    bg: '#f3ede2',
    bgElevated: '#f8f3ea',
    card: '#fbf7ef',
    cardInner: '#eee6d8',
    canvasBg: '#f7f2e7',
    border: '#d3c6b2',
    borderStrong: '#b8a88f',
    text: '#211d18',
    textSoft: '#40372e',
    textMuted: '#635748',
    primary: '#1f6b58',
    primaryOnFill: '#ffffff',
    harmony: '#247d64',
    warmth: '#b87624',
    breath: '#3b6f85',
    waveStops: ['#1c7c66', '#339977', '#c89236'],
    metallicTrimHex: '#b8945e',
    ambientCss:
      'radial-gradient(ellipse 85% 50% at 15% -5%, rgba(184, 148, 94, 0.14), transparent 62%), linear-gradient(180deg, #f6f1e7 0%, #f3ede2 55%, #eae1d2 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(248, 243, 234, 0.24) 0%, rgba(243, 237, 226, 0.34) 100%)',
    grainOpacity: 0.025,
    borderRadius: 14
  }),
  createHeartTheme({
    id: 'redwood_hearth',
    name: 'Redwood Hearth & Brass',
    tagline: 'Oiled dark walnut, firelit amber hearth, and brushed brass glass',
    category: 'grounding',
    mode: 'dark',
    typography: 'editorial_serif',
    materialClass: 'walnut_brass_glass',
    dialStyle: 'brass_horology',
    wellStyle: 'leather',
    bg: '#130b08',
    bgElevated: '#1a100c',
    card: '#1d120d',
    cardInner: '#140c08',
    canvasBg: '#110a07',
    border: '#4a3223',
    borderStrong: '#694732',
    text: '#f9f1e6',
    textSoft: '#e4d3be',
    textMuted: '#b59d84',
    primary: '#e6b35c',
    primaryOnFill: '#1a1007',
    harmony: '#56cfa3',
    warmth: '#e89c52',
    breath: '#7fb4c9',
    waveStops: ['#4fd1a5', '#e8b65a', '#f7cf78'],
    metallicTrimHex: '#d4a65a',
    ambientCss:
      'radial-gradient(ellipse 80% 48% at 50% -10%, rgba(230, 160, 72, 0.22), transparent 64%), linear-gradient(180deg, #1b0f0a 0%, #130b08 56%, #0d0705 100%)',
    ambientVeilCss:
      'radial-gradient(ellipse 80% 45% at 50% 0%, rgba(214, 148, 64, 0.08), transparent 65%), linear-gradient(180deg, rgba(16, 9, 6, 0.22) 0%, rgba(12, 7, 5, 0.42) 100%)',
    grainOpacity: 0.03,
    borderRadius: 16
  }),
  createHeartTheme({
    id: 'moss_conservatory',
    name: 'Moss Conservatory',
    tagline: 'Wet volcanic basalt, sunlit fern glasshouse, and copper trims',
    category: 'grounding',
    mode: 'dark',
    typography: 'modern_humanist',
    materialClass: 'frosted_botanical_glass',
    dialStyle: 'botanical_orb',
    wellStyle: 'frost',
    bg: '#0b140f',
    bgElevated: '#101c15',
    card: '#122018',
    cardInner: '#0c1711',
    canvasBg: '#0a120d',
    border: '#2b4536',
    borderStrong: '#3f624d',
    text: '#eef7f0',
    textSoft: '#cce0d2',
    textMuted: '#92ae9b',
    primary: '#5cd49c',
    primaryOnFill: '#08160f',
    harmony: '#42d99b',
    warmth: '#e3b14d',
    breath: '#6dc2cf',
    waveStops: ['#3fd69a', '#7ce2a4', '#e8b954'],
    metallicTrimHex: '#a87d4b',
    ambientCss:
      'radial-gradient(ellipse 85% 52% at 18% -6%, rgba(92, 212, 156, 0.16), transparent 62%), radial-gradient(ellipse 65% 42% at 75% 8%, rgba(227, 177, 77, 0.10), transparent 60%), linear-gradient(180deg, #101e16 0%, #0b140f 55%, #070d0a 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(10, 18, 13, 0.20) 0%, rgba(8, 15, 11, 0.42) 100%)',
    grainOpacity: 0.025,
    borderRadius: 16
  }),
  createHeartTheme({
    id: 'tuscan_limestone',
    name: 'Tuscan Limestone & Clay',
    tagline: 'Hand-troweled Mediterranean plaster, kiln clay, and olive wave',
    category: 'grounding',
    mode: 'light',
    typography: 'editorial_serif',
    materialClass: 'washi_stone',
    dialStyle: 'ceramic_medallion',
    wellStyle: 'stone',
    bg: '#f4eae0',
    bgElevated: '#f9f1e9',
    card: '#fcf7f1',
    cardInner: '#efe2d4',
    canvasBg: '#f9f1e7',
    border: '#d9c2b0',
    borderStrong: '#bfa28d',
    text: '#2a1b15',
    textSoft: '#4f382e',
    textMuted: '#725648',
    primary: '#b44a2e',
    primaryOnFill: '#ffffff',
    harmony: '#3c7352',
    warmth: '#bc7724',
    breath: '#346b8a',
    waveStops: ['#3c7352', '#648f59', '#c98834'],
    metallicTrimHex: '#c27e56',
    ambientCss:
      'radial-gradient(ellipse 85% 48% at 78% -6%, rgba(194, 126, 86, 0.16), transparent 62%), linear-gradient(180deg, #f8efe6 0%, #f4eae0 55%, #ebe0d3 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(249, 241, 233, 0.22) 0%, rgba(242, 232, 222, 0.34) 100%)',
    grainOpacity: 0.026,
    borderRadius: 18
  }),
  createHeartTheme({
    id: 'alpine_thermal_dawn',
    name: 'Alpine Thermal Dawn',
    tagline: 'River-worn grey basalt, rising apricot steam, and mineral glass',
    category: 'grounding',
    mode: 'dark',
    typography: 'modern_humanist',
    materialClass: 'frosted_botanical_glass',
    dialStyle: 'frosted_lens',
    wellStyle: 'frost',
    bg: '#141920',
    bgElevated: '#1a2029',
    card: '#1c232c',
    cardInner: '#13181f',
    canvasBg: '#11161c',
    border: '#384350',
    borderStrong: '#4d5b6c',
    text: '#f2f4f7',
    textSoft: '#d2dae3',
    textMuted: '#99a6b5',
    primary: '#ebb082',
    primaryOnFill: '#1b120b',
    harmony: '#5ad2dc',
    warmth: '#f0a470',
    breath: '#86c2de',
    waveStops: ['#56d0dc', '#9ad8d8', '#f2a878'],
    metallicTrimHex: '#c7a48a',
    ambientCss:
      'radial-gradient(ellipse 80% 48% at 82% -4%, rgba(240, 164, 112, 0.18), transparent 60%), radial-gradient(ellipse 75% 48% at 15% 20%, rgba(90, 210, 220, 0.10), transparent 62%), linear-gradient(180deg, #1a212a 0%, #141920 55%, #10141a 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(16, 20, 27, 0.22) 0%, rgba(15, 19, 25, 0.44) 100%)',
    grainOpacity: 0.024,
    borderRadius: 16
  }),

  // ===================== COLLECTION II: WARMTH & LOVE (5) =====================
  createHeartTheme({
    id: 'rose_quartz_cathedral',
    name: 'Rose Quartz Cathedral',
    tagline: 'Backlit veined rose quartz, peach alabaster, and brushed rose gold',
    category: 'warmth',
    mode: 'light',
    typography: 'sacred_serif',
    materialClass: 'luminous_quartz_opal',
    dialStyle: 'quartz_crystal',
    wellStyle: 'frost',
    bg: '#f8ece9',
    bgElevated: '#fcf4f2',
    card: '#fdf7f5',
    cardInner: '#f3e3df',
    canvasBg: '#fbf2ef',
    border: '#dfc0ba',
    borderStrong: '#c79f97',
    text: '#2c1820',
    textSoft: '#52343e',
    textMuted: '#785460',
    primary: '#9b3a55',
    primaryOnFill: '#ffffff',
    harmony: '#257c76',
    warmth: '#c47a42',
    breath: '#496d94',
    waveStops: ['#257c76', '#d16b7b', '#c99349'],
    metallicTrimHex: '#cfa198',
    ambientCss:
      'radial-gradient(ellipse 85% 50% at 15% -6%, rgba(209, 107, 123, 0.16), transparent 62%), radial-gradient(ellipse 70% 44% at 88% 8%, rgba(201, 147, 73, 0.12), transparent 60%), linear-gradient(180deg, #faf1ee 0%, #f8ece9 56%, #f0e0dc 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(252, 244, 242, 0.22) 0%, rgba(246, 232, 229, 0.34) 100%)',
    grainOpacity: 0.022,
    borderRadius: 18
  }),
  createHeartTheme({
    id: 'honeyed_alabaster',
    name: 'Honeyed Alabaster Pavilion',
    tagline: 'Translucent carved alabaster, satin gold leaf, and Aegean teal',
    category: 'warmth',
    mode: 'light',
    typography: 'sacred_serif',
    materialClass: 'luminous_quartz_opal',
    dialStyle: 'alabaster_lantern',
    wellStyle: 'stone',
    bg: '#f7f0e2',
    bgElevated: '#fcf7ee',
    card: '#fefbf4',
    cardInner: '#f2e7d2',
    canvasBg: '#fbf6ea',
    border: '#dccaa8',
    borderStrong: '#c2ab82',
    text: '#282014',
    textSoft: '#4c3e2a',
    textMuted: '#6f5c41',
    primary: '#14757a',
    primaryOnFill: '#ffffff',
    harmony: '#168488',
    warmth: '#bd7e24',
    breath: '#356e8c',
    waveStops: ['#168a8e', '#3da59c', '#d19436'],
    metallicTrimHex: '#c9a356',
    ambientCss:
      'radial-gradient(ellipse 80% 52% at 50% -4%, rgba(209, 148, 54, 0.16), transparent 62%), linear-gradient(180deg, #faf4e8 0%, #f7f0e2 56%, #eee3cd 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(252, 247, 238, 0.22) 0%, rgba(245, 236, 219, 0.32) 100%)',
    grainOpacity: 0.022,
    borderRadius: 18
  }),
  createHeartTheme({
    id: 'velvet_rosewood',
    name: 'Velvet Rosewood Salon',
    tagline: 'Draped merlot velvet, candlelit champagne bokeh, and obsidian glass',
    category: 'warmth',
    mode: 'dark',
    typography: 'sacred_serif',
    materialClass: 'walnut_brass_glass',
    dialStyle: 'jeweled_rosewood',
    wellStyle: 'leather',
    bg: '#150a10',
    bgElevated: '#1c0e16',
    card: '#211119',
    cardInner: '#170b11',
    canvasBg: '#12080d',
    border: '#4a2839',
    borderStrong: '#693951',
    text: '#fbf0f4',
    textSoft: '#e8d0d8',
    textMuted: '#b894a1',
    primary: '#ebb08c',
    primaryOnFill: '#1d0c10',
    harmony: '#4fd4a8',
    warmth: '#eb9e73',
    breath: '#9eb3de',
    waveStops: ['#4ad4a8', '#e5a47e', '#f2cc84'],
    metallicTrimHex: '#d4a382',
    ambientCss:
      'radial-gradient(ellipse 85% 50% at 18% -4%, rgba(235, 176, 140, 0.16), transparent 62%), radial-gradient(ellipse 75% 48% at 84% 12%, rgba(209, 107, 130, 0.12), transparent 60%), linear-gradient(180deg, #1d0e16 0%, #150a10 56%, #0f070c 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(18, 8, 13, 0.22) 0%, rgba(16, 7, 12, 0.44) 100%)',
    grainOpacity: 0.026,
    borderRadius: 18
  }),
  createHeartTheme({
    id: 'golden_hour_silk',
    name: 'Golden Hour Silk',
    tagline: 'Twilight indigo horizon melting upward into molten sunset apricot',
    category: 'warmth',
    mode: 'dark',
    typography: 'literary_serif',
    materialClass: 'frosted_botanical_glass',
    dialStyle: 'solar_twilight',
    wellStyle: 'frost',
    bg: '#101529',
    bgElevated: '#151c36',
    card: '#18203a',
    cardInner: '#11172c',
    canvasBg: '#0e1326',
    border: '#394266',
    borderStrong: '#525f8c',
    text: '#faf3ea',
    textSoft: '#e2d7cc',
    textMuted: '#a6a8c0',
    primary: '#f2ba68',
    primaryOnFill: '#1a1207',
    harmony: '#56cad8',
    warmth: '#f29f6d',
    breath: '#7dc2e8',
    waveStops: ['#56cad8', '#f2a97e', '#f7c96e'],
    metallicTrimHex: '#e3b06b',
    ambientCss:
      'radial-gradient(ellipse 90% 45% at 72% -4%, rgba(242, 169, 126, 0.24), transparent 62%), radial-gradient(ellipse 80% 45% at 18% 12%, rgba(86, 202, 216, 0.12), transparent 62%), linear-gradient(180deg, #24213e 0%, #101529 58%, #0b0e1d 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(16, 21, 41, 0.18) 0%, rgba(12, 16, 32, 0.42) 100%)',
    grainOpacity: 0.022,
    borderRadius: 18
  }),
  createHeartTheme({
    id: 'cashmere_linen',
    name: 'Cashmere & Belgian Linen',
    tagline: 'Unbleached oat linen, porcelain cards, and inlaid oiled walnut',
    category: 'warmth',
    mode: 'light',
    typography: 'literary_serif',
    materialClass: 'walnut_inlaid_linen',
    dialStyle: 'porcelain_gold',
    wellStyle: 'paper',
    bg: '#f2ebe0',
    bgElevated: '#f8f3eb',
    card: '#fcfaf5',
    cardInner: '#ede5d8',
    canvasBg: '#f8f4ec',
    border: '#d4c8b6',
    borderStrong: '#b8a892',
    text: '#251e18',
    textSoft: '#4a3f34',
    textMuted: '#6b5d4e',
    primary: '#236950',
    primaryOnFill: '#ffffff',
    harmony: '#297a5e',
    warmth: '#b87b28',
    breath: '#3d6c82',
    waveStops: ['#297a5e', '#65965e', '#c98f32'],
    metallicTrimHex: '#735035',
    ambientCss:
      'radial-gradient(ellipse 85% 50% at 14% -5%, rgba(115, 80, 53, 0.08), transparent 60%), linear-gradient(180deg, #f5efe5 0%, #f2ebe0 56%, #e9e0d2 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(247, 242, 234, 0.20) 0%, rgba(242, 235, 224, 0.30) 100%)',
    grainOpacity: 0.024,
    borderRadius: 14
  }),

  // ===================== COLLECTION III: SUPERNATURAL (5) =====================
  createHeartTheme({
    id: 'celestial_astrolabe',
    name: 'Celestial Astrolabe',
    tagline: 'Midnight sapphire cosmos, engraved brass orbits, and opal starlight',
    category: 'supernatural',
    mode: 'dark',
    typography: 'sacred_serif',
    materialClass: 'sacred_crystal_brass',
    dialStyle: 'celestial_astrolabe',
    wellStyle: 'sapphire',
    bg: '#080c1c',
    bgElevated: '#0d1329',
    card: '#101730',
    cardInner: '#0a1024',
    canvasBg: '#070b1a',
    border: '#323f66',
    borderStrong: '#495a8f',
    text: '#f4f2eb',
    textSoft: '#d5d6e6',
    textMuted: '#99a2c2',
    primary: '#e6be6c',
    primaryOnFill: '#141006',
    harmony: '#72dce2',
    warmth: '#f0b956',
    breath: '#85b5f2',
    waveStops: ['#7de0e6', '#d9c484', '#f2bd5c'],
    metallicTrimHex: '#caa45c',
    ambientCss:
      'radial-gradient(ellipse 85% 50% at 80% 0%, rgba(230, 190, 108, 0.14), transparent 62%), radial-gradient(ellipse 75% 48% at 15% 18%, rgba(114, 220, 226, 0.10), transparent 60%), linear-gradient(180deg, #0b1126 0%, #080c1c 56%, #050814 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(8, 12, 28, 0.14) 0%, rgba(6, 9, 22, 0.36) 100%)',
    grainOpacity: 0.02,
    borderRadius: 16
  }),
  createHeartTheme({
    id: 'bioluminescent_lagoon',
    name: 'Bioluminescent Lagoon',
    tagline: 'Nocturnal ocean abyss, moonlight caustics, and smoked sea glass',
    category: 'supernatural',
    mode: 'dark',
    typography: 'geometric_luxe',
    materialClass: 'frosted_botanical_glass',
    dialStyle: 'jellyfish_opal',
    wellStyle: 'frost',
    bg: '#06131c',
    bgElevated: '#091b27',
    card: '#0b202e',
    cardInner: '#071722',
    canvasBg: '#05111a',
    border: '#1c4257',
    borderStrong: '#2a5f7a',
    text: '#eaf7fa',
    textSoft: '#c2dfe8',
    textMuted: '#86aec0',
    primary: '#4ae8d8',
    primaryOnFill: '#041a1c',
    harmony: '#2be4cc',
    warmth: '#edd07b',
    breath: '#66c9f0',
    waveStops: ['#2be4cc', '#6bf0dd', '#f0cf7a'],
    metallicTrimHex: '#63cbd4',
    ambientCss:
      'radial-gradient(ellipse 80% 48% at 50% -6%, rgba(74, 232, 216, 0.18), transparent 62%), radial-gradient(ellipse 70% 45% at 85% 24%, rgba(102, 201, 240, 0.12), transparent 62%), linear-gradient(180deg, #091d2b 0%, #06131c 56%, #040d14 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(6, 19, 28, 0.16) 0%, rgba(4, 13, 20, 0.38) 100%)',
    grainOpacity: 0.02,
    borderRadius: 18
  }),
  createHeartTheme({
    id: 'aurora_glass',
    name: 'Aurora Glass Sanctuary',
    tagline: 'Arctic emerald silk curtains, violet twilight mist, and prism glass',
    category: 'supernatural',
    mode: 'dark',
    typography: 'geometric_luxe',
    materialClass: 'frosted_botanical_glass',
    dialStyle: 'aurora_crystal',
    wellStyle: 'frost',
    bg: '#0a101d',
    bgElevated: '#0f1728',
    card: '#121b2e',
    cardInner: '#0c1322',
    canvasBg: '#080e1a',
    border: '#2b3b5c',
    borderStrong: '#3f5480',
    text: '#f1f6fc',
    textSoft: '#cddae8',
    textMuted: '#92a5bd',
    primary: '#5be8be',
    primaryOnFill: '#061a14',
    harmony: '#45e8b6',
    warmth: '#c498f7',
    breath: '#78c7f5',
    waveStops: ['#45e8b6', '#b88cf5', '#f2cd7c'],
    metallicTrimHex: '#92c7e0',
    ambientCss:
      'radial-gradient(ellipse 85% 50% at 32% -4%, rgba(69, 232, 182, 0.18), transparent 62%), radial-gradient(ellipse 75% 48% at 75% 12%, rgba(184, 140, 245, 0.16), transparent 62%), linear-gradient(180deg, #0e1629 0%, #0a101d 56%, #070b14 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(10, 16, 29, 0.16) 0%, rgba(7, 12, 22, 0.40) 100%)',
    grainOpacity: 0.02,
    borderRadius: 18
  }),
  createHeartTheme({
    id: 'amethyst_temple',
    name: 'Amethyst Temple Mist',
    tagline: 'Velvet amethyst crystal cavern warmed by rose-gold temple lanterns',
    category: 'supernatural',
    mode: 'dark',
    typography: 'sacred_serif',
    materialClass: 'sacred_crystal_brass',
    dialStyle: 'amethyst_mandala',
    wellStyle: 'sapphire',
    bg: '#120b1c',
    bgElevated: '#180f26',
    card: '#1c122b',
    cardInner: '#140c20',
    canvasBg: '#0f0918',
    border: '#3e2b59',
    borderStrong: '#5a3f80',
    text: '#f6f0fa',
    textSoft: '#ded0ea',
    textMuted: '#a997bf',
    primary: '#e8a88e',
    primaryOnFill: '#1d0e0a',
    harmony: '#68dfd0',
    warmth: '#ebad7a',
    breath: '#c792f5',
    waveStops: ['#68dfd0', '#c792f5', '#f0b875'],
    metallicTrimHex: '#cfa092',
    ambientCss:
      'radial-gradient(ellipse 80% 48% at 80% 0%, rgba(235, 173, 122, 0.16), transparent 60%), radial-gradient(ellipse 75% 50% at 15% 22%, rgba(199, 146, 245, 0.14), transparent 62%), linear-gradient(180deg, #170f24 0%, #120b1c 56%, #0c0714 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(16, 10, 26, 0.16) 0%, rgba(12, 7, 20, 0.38) 100%)',
    grainOpacity: 0.022,
    borderRadius: 18
  }),
  createHeartTheme({
    id: 'pearlescent_cloud',
    name: 'Pearlescent Cloud Sanctuary',
    tagline: 'Luminous mother-of-pearl mist, opal glass, and regal iris indigo',
    category: 'supernatural',
    mode: 'light',
    typography: 'geometric_luxe',
    materialClass: 'luminous_quartz_opal',
    dialStyle: 'pearl_prism',
    wellStyle: 'frost',
    bg: '#f5f3fa',
    bgElevated: '#faf9fd',
    card: '#fcfbfe',
    cardInner: '#ece9f6',
    canvasBg: '#f8f6fc',
    border: '#d3cde6',
    borderStrong: '#b4abd1',
    text: '#1e1c33',
    textSoft: '#3f3b61',
    textMuted: '#635d8a',
    primary: '#4a4096',
    primaryOnFill: '#ffffff',
    harmony: '#1c8b8f',
    warmth: '#b57a3c',
    breath: '#6658ba',
    waveStops: ['#1c9699', '#7b63c7', '#c98f4a'],
    metallicTrimHex: '#b9b2d8',
    ambientCss:
      'radial-gradient(ellipse 80% 48% at 18% -4%, rgba(123, 99, 199, 0.12), transparent 62%), radial-gradient(ellipse 70% 46% at 86% 10%, rgba(28, 150, 153, 0.10), transparent 60%), linear-gradient(180deg, #f8f6fc 0%, #f5f3fa 56%, #ebe7f5 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(250, 249, 253, 0.22) 0%, rgba(242, 239, 250, 0.34) 100%)',
    grainOpacity: 0.018,
    borderRadius: 18
  }),

  // ===================== COLLECTION IV: ATELIER (5) =====================
  createHeartTheme({
    id: 'haute_horlogerie',
    name: 'Haute Horlogerie',
    tagline: 'Swiss engine-turned guilloche, brushed titanium, and 18k rose gold',
    category: 'atelier',
    mode: 'dark',
    typography: 'architectural_grotesk',
    materialClass: 'horology_titanium',
    dialStyle: 'swiss_chronograph',
    wellStyle: 'sapphire',
    bg: '#0e1117',
    bgElevated: '#141820',
    card: '#171c24',
    cardInner: '#10141b',
    canvasBg: '#0b0e14',
    border: '#353e4d',
    borderStrong: '#4c586b',
    text: '#f3f5f8',
    textSoft: '#cfd6e0',
    textMuted: '#929eb0',
    primary: '#e3a384',
    primaryOnFill: '#1a0f0a',
    harmony: '#45d9a8',
    warmth: '#e3a384',
    breath: '#7cc4eb',
    waveStops: ['#45d9a8', '#89cfbe', '#e3a688'],
    metallicTrimHex: '#c89a82',
    ambientCss:
      'radial-gradient(ellipse 75% 48% at 50% -8%, rgba(227, 163, 132, 0.14), transparent 62%), linear-gradient(180deg, #151921 0%, #0e1117 56%, #0a0c11 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(14, 17, 23, 0.16) 0%, rgba(10, 12, 17, 0.36) 100%)',
    grainOpacity: 0.02,
    borderRadius: 14
  }),
  createHeartTheme({
    id: 'acoustic_hifi',
    name: 'Acoustic Hi-Fi Atelier',
    tagline: 'Champagne aluminum, fluted walnut frame, and smoked OLED displays',
    category: 'atelier',
    mode: 'light',
    modeBadgeLabel: 'Hybrid',
    typography: 'architectural_grotesk',
    materialClass: 'hifi_aluminum_oled',
    dialStyle: 'oled_bezel',
    wellStyle: 'oled',
    oledCharts: true,
    bg: '#e8e5de',
    bgElevated: '#efece6',
    card: '#f2f0ea',
    cardInner: '#e2dfd7',
    canvasBg: '#090c11',
    border: '#c5c0b6',
    borderStrong: '#a7a094',
    text: '#1b1d21',
    textSoft: '#3d4149',
    textMuted: '#60656f',
    primary: '#23272e',
    primaryOnFill: '#f8fafc',
    harmony: '#3dd9bc',
    warmth: '#f2b34c',
    breath: '#69b8e6',
    waveStops: ['#45e0c4', '#9ce6b8', '#f5b954'],
    metallicTrimHex: '#8c6946',
    ambientCss:
      'linear-gradient(90deg, rgba(115, 80, 50, 0.22) 0%, rgba(232, 229, 222, 0) 6%, rgba(232, 229, 222, 0) 94%, rgba(115, 80, 50, 0.22) 100%), linear-gradient(180deg, #edeae4 0%, #e4e1d9 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(235, 232, 225, 0.12) 0%, rgba(226, 222, 214, 0.20) 100%)',
    grainOpacity: 0.018,
    borderRadius: 12
  }),
  createHeartTheme({
    id: 'editorial_monograph',
    name: 'Editorial Monograph',
    tagline: 'Museum cotton-rag paper, watercolor margin washes, and Prussian ink',
    category: 'atelier',
    mode: 'light',
    typography: 'literary_serif',
    materialClass: 'washi_stone',
    dialStyle: 'editorial_enamel',
    wellStyle: 'paper',
    bg: '#f5f1e8',
    bgElevated: '#faf7f1',
    card: '#fcfaf4',
    cardInner: '#efe9dd',
    canvasBg: '#f9f6ef',
    border: '#d6cfc0',
    borderStrong: '#b9b09d',
    text: '#1d232b',
    textSoft: '#3b4450',
    textMuted: '#5f6875',
    primary: '#1e466e',
    primaryOnFill: '#ffffff',
    harmony: '#1e7874',
    warmth: '#b86d28',
    breath: '#2c5d87',
    waveStops: ['#1e7874', '#5c8568', '#c47b35'],
    metallicTrimHex: '#a89268',
    ambientCss:
      'radial-gradient(ellipse 60% 45% at 0% 0%, rgba(196, 123, 53, 0.10), transparent 60%), radial-gradient(ellipse 60% 45% at 100% 100%, rgba(30, 70, 110, 0.10), transparent 60%), linear-gradient(180deg, #f8f4ec 0%, #f5f1e8 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(250, 247, 241, 0.18) 0%, rgba(245, 241, 232, 0.28) 100%)',
    grainOpacity: 0.024,
    borderRadius: 12
  }),
  createHeartTheme({
    id: 'smoked_onyx_mercury',
    name: 'Smoked Onyx & Mercury',
    tagline: 'Honed black-onyx marble, liquid silver edges, and brushed gold',
    category: 'atelier',
    mode: 'dark',
    typography: 'architectural_grotesk',
    materialClass: 'honed_onyx_mercury',
    dialStyle: 'liquid_mercury',
    wellStyle: 'sapphire',
    bg: '#090a0d',
    bgElevated: '#0f1116',
    card: '#12141a',
    cardInner: '#0b0d12',
    canvasBg: '#08090c',
    border: '#2e323d',
    borderStrong: '#464c5c',
    text: '#f4f5f7',
    textSoft: '#cfd3dc',
    textMuted: '#949aa8',
    primary: '#e8bd6b',
    primaryOnFill: '#171106',
    harmony: '#52d9a8',
    warmth: '#e8bd6b',
    breath: '#cfd7e6',
    waveStops: ['#4cd9a8', '#dce2ec', '#eab968'],
    metallicTrimHex: '#c5ccd8',
    ambientCss:
      'radial-gradient(ellipse 80% 46% at 22% -4%, rgba(232, 189, 107, 0.14), transparent 60%), radial-gradient(ellipse 70% 46% at 88% 12%, rgba(207, 215, 230, 0.10), transparent 62%), linear-gradient(180deg, #101218 0%, #090a0d 56%, #06070a 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(9, 10, 13, 0.18) 0%, rgba(7, 8, 11, 0.36) 100%)',
    grainOpacity: 0.02,
    borderRadius: 14
  }),
  createHeartTheme({
    id: 'sunlit_botanical_marble',
    name: 'Sunlit Botanical Marble',
    tagline: 'Calacatta Oro marble, olive sunbeams, alabaster glass, and brass',
    category: 'atelier',
    mode: 'light',
    typography: 'editorial_serif',
    materialClass: 'luminous_quartz_opal',
    dialStyle: 'brass_marble',
    wellStyle: 'stone',
    bg: '#f6f4ee',
    bgElevated: '#fbfaf6',
    card: '#fdfcf9',
    cardInner: '#efece4',
    canvasBg: '#faf8f3',
    border: '#d7d1c3',
    borderStrong: '#bbb29e',
    text: '#1d231f',
    textSoft: '#3d4740',
    textMuted: '#606b63',
    primary: '#1b6950',
    primaryOnFill: '#ffffff',
    harmony: '#1c8264',
    warmth: '#b88228',
    breath: '#286b94',
    waveStops: ['#1c8264', '#2e729e', '#c99335'],
    metallicTrimHex: '#c4a15a',
    ambientCss:
      'radial-gradient(ellipse 85% 48% at 15% -6%, rgba(196, 161, 90, 0.14), transparent 62%), radial-gradient(ellipse 70% 45% at 88% 10%, rgba(28, 130, 100, 0.08), transparent 60%), linear-gradient(180deg, #faf9f5 0%, #f6f4ee 56%, #eeebe2 100%)',
    ambientVeilCss:
      'linear-gradient(180deg, rgba(251, 250, 246, 0.18) 0%, rgba(244, 241, 234, 0.28) 100%)',
    grainOpacity: 0.018,
    borderRadius: 16
  })
];

export function resolveThemeId(id: string | null | undefined): string {
  if (!id) return DEFAULT_DARK_THEME_ID;
  if (HEART_THEMES.some(t => t.id === id)) return id;
  if (id in LEGACY_THEME_ID_MAP) return LEGACY_THEME_ID_MAP[id];
  return DEFAULT_DARK_THEME_ID;
}

export function getHeartThemeById(id: string | null | undefined): HeartTheme {
  const resolved = resolveThemeId(id);
  return HEART_THEMES.find(t => t.id === resolved) || HEART_THEMES[1];
}
