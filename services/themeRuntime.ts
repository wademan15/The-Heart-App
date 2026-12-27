/**
 * Synchronous runtime bridge for HeArt App's 20-theme materiality CSS custom property system
 * and zero-allocation canvas palette accessor.
 */

import {
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  HEART_THEMES,
  LEGACY_THEME_ID_MAP,
  SCALE_STOPS,
  buildAccentScale,
  buildNeutralScale,
  getHeartThemeById,
  getTypographyStack,
  goalGoldOn,
  hardestPaper,
  hexToRgbTriplet,
  mixHex,
  readableOn,
  relativeLuminance,
  rgbToHex,
  type ColorScale,
  type HeartTheme,
  type ThemeCanvasPalette
} from '../config/themes.ts';

const STORAGE_THEME_ID = 'heart_theme_id';
const STORAGE_LAST_DARK = 'heart_last_dark_theme_id';
const STORAGE_LAST_LIGHT = 'heart_last_light_theme_id';
const LEGACY_THEME_MODE = 'heart_theme_mode';
const LEGACY_DEFAULT_ID = 'ui_default_id';

export interface CustomThemeOverrides {
  appBgColor?: string;
  textColor?: string;
  primaryColor?: string;
  secondaryColor?: string;
  cardRgb?: string;
  borderRgb?: string;
  fontTheme?: 'SCIENTIFIC' | 'SPIRITUAL' | 'CYBER';
}

type ThemeListener = (theme: HeartTheme) => void;

let activeTheme: HeartTheme = getHeartThemeById(DEFAULT_DARK_THEME_ID);
let activeCanvasPalette: ThemeCanvasPalette = activeTheme.canvas;
const listeners = new Set<ThemeListener>();

/**
 * Resolves a file inside `public/` honoring Vite's configured `BASE_URL`
 * (e.g. `/The-Heart-App/` on GitHub Pages) while staying safe in Node unit tests.
 */
export function resolvePublicAssetUrl(relPath: string): string {
  const rawBase =
    typeof import.meta !== 'undefined' &&
    (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL
      ? (import.meta as { env?: { BASE_URL?: string } }).env!.BASE_URL!
      : '/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return `${base}${relPath.replace(/^\/+/, '')}`;
}

function commaRgbToHex(commaRgb: string | undefined): string | null {
  if (!commaRgb) return null;
  const parts = commaRgb.split(',').map(p => Number(p.trim()));
  if (parts.length < 3 || parts.some(n => !Number.isFinite(n))) return null;
  return rgbToHex(parts[0], parts[1], parts[2]);
}

function writeScaleVars(style: CSSStyleDeclaration, prefix: string, scale: ColorScale): void {
  for (const stop of SCALE_STOPS) {
    style.setProperty(`--ht-${prefix}${stop}`, scale[stop]);
  }
}

export function getActiveHeartTheme(): HeartTheme {
  return activeTheme;
}

/** Zero-allocation read for 60 FPS canvas render loops. */
export function getActiveThemeCanvasPalette(): ThemeCanvasPalette {
  return activeCanvasPalette;
}

/**
 * The active theme's font for canvas text, ready for `ctx.font`: `canvasFont(11)` for words,
 * `canvasFont(11, 'number')` for readouts and axis ticks.
 */
export function canvasFont(sizePx: number, role: 'body' | 'number' = 'body', weight = 500): string {
  const typo = getTypographyStack(activeTheme.typography);
  return `${weight} ${sizePx}px ${role === 'number' ? typo.mono : typo.body}`;
}

const inkCache = new Map<string, string>();

/** An accent color deep (Day) or light (Night) enough to be small text on the active theme's cards. */
export function readableInk(color: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
  const { card, cardInner } = activeTheme.surfaces;
  const key = `${color}${card}${cardInner}`;
  let ink = inkCache.get(key);
  if (!ink) inkCache.set(key, (ink = readableOn(readableOn(color, card), cardInner)));
  return ink;
}

export function subscribeActiveTheme(listener: ThemeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Applies a HeartTheme (plus optional StyleEditor manual overrides) directly
 * to `document.documentElement` CSS custom properties and notifies canvas subscribers.
 */
export function applyHeartThemeToDocument(
  theme: HeartTheme,
  customOverrides?: CustomThemeOverrides
): void {
  const customBg = customOverrides?.appBgColor;
  const customText = customOverrides?.textColor;
  const customPrimary = customOverrides?.primaryColor;
  const customSecondary = customOverrides?.secondaryColor;
  const customCardHex = commaRgbToHex(customOverrides?.cardRgb);
  const customBorderHex = commaRgbToHex(customOverrides?.borderRgb);

  const bgChanged = Boolean(customBg && customBg.toLowerCase() !== theme.surfaces.bg.toLowerCase());
  const cardChanged = Boolean(
    customCardHex && customCardHex.toLowerCase() !== theme.surfaces.card.toLowerCase()
  );
  const borderChanged = Boolean(
    customBorderHex && customBorderHex.toLowerCase() !== theme.surfaces.border.toLowerCase()
  );
  const textChanged = Boolean(
    customText && customText.toLowerCase() !== theme.ink.text.toLowerCase()
  );
  const primaryChanged = Boolean(
    customPrimary && customPrimary.toLowerCase() !== theme.accents.primary.toLowerCase()
  );
  const warmthChanged = Boolean(
    customSecondary && customSecondary.toLowerCase() !== theme.accents.warmth.toLowerCase()
  );

  const effectiveBg = bgChanged && customBg ? customBg : theme.surfaces.bg;
  const effectiveCard = cardChanged && customCardHex ? customCardHex : theme.surfaces.card;
  const effectiveBorder = borderChanged && customBorderHex ? customBorderHex : theme.surfaces.border;
  const effectiveText = textChanged && customText ? customText : theme.ink.text;
  const effectivePrimary = primaryChanged && customPrimary ? customPrimary : theme.accents.primary;
  const effectiveWarmth = warmthChanged && customSecondary ? customSecondary : theme.accents.warmth;
  const effectiveMode: 'dark' | 'light' = relativeLuminance(effectiveBg) < 0.35 ? 'dark' : 'light';
  const effectivePrimaryOnFill = primaryChanged
    ? relativeLuminance(effectivePrimary) > 0.38
      ? '#0f1215'
      : '#ffffff'
    : theme.accents.primaryOnFill;

  const effectiveCanvasBg =
    bgChanged && !theme.oledCharts
      ? effectiveMode === 'dark'
        ? mixHex(effectiveBg, '#000000', 0.16)
        : mixHex(effectiveBg, '#ffffff', 0.35)
      : theme.surfaces.canvasBg;

  const effectiveCardInner = cardChanged
    ? effectiveMode === 'dark'
      ? mixHex(effectiveCard, '#000000', 0.22)
      : mixHex(effectiveCard, effectiveBorder, 0.28)
    : theme.surfaces.cardInner;

  const effectiveBgElevated = bgChanged
    ? mixHex(effectiveBg, effectiveCard, 0.55)
    : theme.surfaces.bgElevated;

  const paper = hardestPaper(effectiveMode, [effectiveBg, effectiveBgElevated, effectiveCard, effectiveCardInner]);
  const slateScale =
    bgChanged || cardChanged || borderChanged || textChanged
      ? buildNeutralScale(effectiveBg, effectiveCard, effectiveBorder, effectiveText, effectiveMode, paper)
      : theme.scales.slate;

  const wash = effectiveMode === 'dark' ? undefined : effectiveCard;
  const cyanScale = primaryChanged ? buildAccentScale(effectivePrimary, paper, wash) : theme.scales.cyan;
  const amberScale = warmthChanged ? buildAccentScale(effectiveWarmth, paper, wash) : theme.scales.amber;

  const effectiveCanvas: ThemeCanvasPalette =
    bgChanged || primaryChanged || warmthChanged || textChanged
      ? {
          ...theme.canvas,
          canvasBg: effectiveCanvasBg,
          goal: goalGoldOn(effectiveCanvasBg),
          primaryHex: effectivePrimary,
          primaryRgb: hexToRgbTriplet(effectivePrimary).replace(/ /g, ', '),
          warmthHex: effectiveWarmth,
          warmthRgb: hexToRgbTriplet(effectiveWarmth).replace(/ /g, ', '),
          textPrimary: theme.oledCharts ? '#f8fafc' : effectiveText,
          isDark: theme.oledCharts ? true : effectiveMode === 'dark'
        }
      : theme.canvas;

  const resolvedTheme: HeartTheme =
    effectiveBg !== theme.surfaces.bg ||
    effectiveCard !== theme.surfaces.card ||
    effectiveBorder !== theme.surfaces.border ||
    effectiveText !== theme.ink.text ||
    effectivePrimary !== theme.accents.primary ||
    effectiveWarmth !== theme.accents.warmth
      ? {
          ...theme,
          mode: effectiveMode,
          surfaces: {
            ...theme.surfaces,
            bg: effectiveBg,
            bgElevated: effectiveBgElevated,
            card: effectiveCard,
            cardInner: effectiveCardInner,
            canvasBg: effectiveCanvasBg,
            border: effectiveBorder
          },
          ink: {
            ...theme.ink,
            text: effectiveText
          },
          accents: {
            ...theme.accents,
            primary: effectivePrimary,
            primaryOnFill: effectivePrimaryOnFill,
            warmth: effectiveWarmth
          },
          canvas: effectiveCanvas,
          scales: {
            ...theme.scales,
            slate: slateScale,
            cyan: cyanScale,
            amber: amberScale
          }
        }
      : theme;

  activeTheme = resolvedTheme;
  activeCanvasPalette = effectiveCanvas;

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    const style = root.style;
    const typo = getTypographyStack(theme.typography);

    root.dataset.heartTheme = theme.id;
    root.dataset.heartMode = effectiveMode;
    root.dataset.heartMaterial = theme.materialClass;
    root.dataset.heartOled = theme.oledCharts ? 'true' : 'false';
    root.classList.toggle('dark', effectiveMode === 'dark');

    writeScaleVars(style, 's', slateScale);
    writeScaleVars(style, 'p', cyanScale);
    writeScaleVars(style, 't', theme.scales.teal);
    writeScaleVars(style, 'a', amberScale);
    writeScaleVars(style, 'k', theme.scales.sky);

    style.setProperty('--ht-bg', effectiveBg);
    style.setProperty('--ht-bg-elevated', effectiveBgElevated);
    style.setProperty('--ht-card', effectiveCard);
    style.setProperty('--ht-card-inner', effectiveCardInner);
    style.setProperty('--ht-canvas-bg', effectiveCanvasBg);
    style.setProperty('--ht-border', effectiveBorder);
    style.setProperty('--ht-border-strong', theme.surfaces.borderStrong);

    style.setProperty('--ht-text', effectiveText);
    style.setProperty('--ht-text-soft', theme.ink.textSoft);
    style.setProperty('--ht-text-muted', theme.ink.textMuted);

    style.setProperty('--ht-primary', effectivePrimary);
    style.setProperty('--ht-primary-on', effectivePrimaryOnFill);
    style.setProperty('--ht-harmony', theme.accents.harmony);
    style.setProperty('--ht-warmth', effectiveWarmth);
    style.setProperty('--ht-breath', theme.accents.breath);

    style.setProperty('--ht-bg-rgb', hexToRgbTriplet(effectiveBg));
    style.setProperty('--ht-bg-elevated-rgb', hexToRgbTriplet(effectiveBgElevated));
    style.setProperty('--ht-card-rgb', hexToRgbTriplet(effectiveCard));
    style.setProperty('--ht-card-inner-rgb', hexToRgbTriplet(effectiveCardInner));
    style.setProperty('--ht-border-rgb', hexToRgbTriplet(effectiveBorder));
    style.setProperty('--ht-primary-rgb', hexToRgbTriplet(effectivePrimary));
    style.setProperty('--ht-harmony-rgb', hexToRgbTriplet(theme.accents.harmony));
    style.setProperty('--ht-warmth-rgb', hexToRgbTriplet(effectiveWarmth));
    style.setProperty('--ht-breath-rgb', hexToRgbTriplet(theme.accents.breath));

    const backdropUrl = bgChanged ? 'none' : `url("${resolvePublicAssetUrl(theme.backdropFile)}")`;
    style.setProperty('--ht-backdrop-url', backdropUrl);
    style.setProperty('--ht-ambient-bg', bgChanged ? 'none' : theme.atmosphere.ambientCss);
    style.setProperty('--ht-ambient-veil', bgChanged ? 'none' : theme.atmosphere.ambientVeilCss);
    style.setProperty('--ht-card-rim', theme.atmosphere.cardRim);
    style.setProperty('--ht-surface-shadow', theme.atmosphere.surfaceShadow);
    style.setProperty('--ht-well-shadow', theme.atmosphere.wellShadow);
    style.setProperty('--ht-grain-opacity', String(theme.atmosphere.grainOpacity));
    style.setProperty('--ht-card-bg-alpha', String(theme.atmosphere.cardBgAlpha));
    style.setProperty('--ht-card-inner-alpha', String(theme.atmosphere.cardInnerAlpha));
    style.setProperty('--ht-card-blur', `${theme.atmosphere.cardBlurPx}px`);
    style.setProperty('--ht-card-sat', `${theme.atmosphere.cardSaturate}%`);
    style.setProperty('--ht-metallic-trim', theme.atmosphere.metallicTrimHex);
    style.setProperty('--ht-metallic-trim-rgb', hexToRgbTriplet(theme.atmosphere.metallicTrimHex));
    style.setProperty('--ht-wave-0', theme.canvas.waveStops[0]);
    style.setProperty('--ht-wave-1', theme.canvas.waveStops[1]);
    style.setProperty('--ht-wave-2', theme.canvas.waveStops[2]);
    style.setProperty(
      '--ht-wave-gradient',
      `linear-gradient(90deg, ${theme.canvas.waveStops[0]}, ${theme.canvas.waveStops[1]}, ${theme.canvas.waveStops[2]})`
    );

    const displayFont =
      customOverrides?.fontTheme === 'SPIRITUAL'
        ? "'Cinzel', 'Cormorant Garamond', Georgia, serif"
        : customOverrides?.fontTheme === 'CYBER'
          ? "'JetBrains Mono', ui-monospace, monospace"
          : typo.display;

    style.setProperty('--ht-font-display', displayFont);
    style.setProperty('--ht-font-body', typo.body);
    style.setProperty('--ht-font-mono', typo.mono);
    style.setProperty('--ht-title-tracking', typo.titleTracking);
    style.setProperty('--ht-title-weight', String(typo.titleWeight));
    style.setProperty('--ht-word-gap', typo.wordGap);

    style.backgroundColor = effectiveBg;
    style.color = effectiveText;
    style.colorScheme = effectiveMode;
    if (document.body) {
      document.body.style.backgroundColor = effectiveBg;
      document.body.style.color = effectiveText;
    }
  }

  for (const fn of listeners) {
    fn(resolvedTheme);
  }
}

function lookupThemeId(raw: string | null): string | null {
  if (!raw) return null;
  if (HEART_THEMES.some(t => t.id === raw)) return raw;
  const mapped = LEGACY_THEME_ID_MAP[raw];
  if (mapped && HEART_THEMES.some(t => t.id === mapped)) return mapped;
  return null;
}

export function loadSavedThemeId(): string {
  try {
    const direct = lookupThemeId(localStorage.getItem(STORAGE_THEME_ID));
    if (direct) return direct;
    const legacyDefault = lookupThemeId(localStorage.getItem(LEGACY_DEFAULT_ID));
    if (legacyDefault) return legacyDefault;
    const legacyMode = localStorage.getItem(LEGACY_THEME_MODE);
    if (legacyMode === 'day') return DEFAULT_LIGHT_THEME_ID;
    if (legacyMode === 'night') return DEFAULT_DARK_THEME_ID;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_DARK_THEME_ID;
}

export function saveSelectedThemeId(id: string): void {
  try {
    const theme = getHeartThemeById(id);
    localStorage.setItem(STORAGE_THEME_ID, theme.id);
    localStorage.setItem(LEGACY_DEFAULT_ID, theme.id);
    localStorage.setItem(LEGACY_THEME_MODE, theme.mode === 'light' ? 'day' : 'night');
  } catch {
    // ignore storage errors
  }
}

export function loadLastModeThemeId(mode: 'dark' | 'light'): string {
  try {
    const key = mode === 'light' ? STORAGE_LAST_LIGHT : STORAGE_LAST_DARK;
    const saved = lookupThemeId(localStorage.getItem(key));
    if (saved) {
      const found = HEART_THEMES.find(t => t.id === saved && t.mode === mode);
      if (found) return found.id;
    }
  } catch {
    // ignore storage errors
  }
  return mode === 'light' ? DEFAULT_LIGHT_THEME_ID : DEFAULT_DARK_THEME_ID;
}

export function saveLastModeThemeId(mode: 'dark' | 'light', id: string): void {
  try {
    const resolved = lookupThemeId(id);
    const found = resolved ? HEART_THEMES.find(t => t.id === resolved && t.mode === mode) : undefined;
    if (!found) return;
    localStorage.setItem(mode === 'light' ? STORAGE_LAST_LIGHT : STORAGE_LAST_DARK, found.id);
  } catch {
    // ignore storage errors
  }
}
