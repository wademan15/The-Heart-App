import React, { useEffect, useMemo, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { Check, Moon, Palette, Sliders, Sun, X } from 'lucide-react';
import {
  HEART_THEMES,
  THEME_CATEGORIES,
  getTypographyStack,
  type HeartTheme,
  type ThemeCategory
} from '../../config/themes';
import { resolvePublicAssetUrl } from '../../services/themeRuntime';

interface ThemeGalleryModalProps {
  isOpen: boolean;
  activeThemeId: string;
  onSelectTheme: (themeId: string) => void;
  onClose: () => void;
  onOpenFineTune: () => void;
  isDarkMode: boolean;
}

type CategoryFilter = 'all' | ThemeCategory;
type ModeFilter = 'all' | 'dark' | 'light';

const MINI_WAVE_PATH =
  'M 0 32 C 14 32, 20 12, 34 12 C 48 12, 54 34, 68 34 C 82 34, 88 8, 102 8 C 116 8, 124 31, 138 31 C 150 31, 156 17, 168 17 C 178 17, 184 26, 196 26';
const MINI_BREATH_PATH =
  'M 0 30 C 18 30, 24 14, 42 14 C 60 14, 68 32, 86 32 C 104 32, 110 10, 128 10 C 146 10, 154 30, 172 30 C 182 30, 188 22, 196 22';

const ThemePreviewCard: React.FC<{
  theme: HeartTheme;
  isActive: boolean;
  onSelect: () => void;
  isDarkMode: boolean;
}> = ({ theme, isActive, onSelect, isDarkMode }) => {
  const typo = getTypographyStack(theme.typography);
  const categoryLabel =
    THEME_CATEGORIES.find(c => c.id === theme.category)?.label ?? theme.category;
  const backdropUrl = resolvePublicAssetUrl(theme.backdropFile);
  const waveGradId = `tg-wave-${theme.id}`;
  const miniWellBg = theme.oledCharts ? '#090c11' : theme.surfaces.cardInner;
  const miniTextOnDial = theme.oledCharts ? '#f8fafc' : theme.ink.text;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isActive}
      data-theme-card={theme.id}
      className="group relative text-left rounded-2xl border overflow-hidden transition-all duration-200 focus:outline-none focus-visible:ring-2 flex flex-col hover:-translate-y-0.5"
      style={{
        backgroundColor: isDarkMode ? 'rgb(var(--ht-card-rgb) / 0.88)' : 'rgb(var(--ht-card-rgb) / 0.94)',
        borderColor: isActive
          ? theme.accents.primary
          : isDarkMode
            ? 'rgb(var(--ht-border-rgb) / 0.82)'
            : 'rgb(var(--ht-border-rgb) / 0.88)',
        boxShadow: isActive
          ? `0 0 0 1px ${theme.accents.primary}, 0 16px 32px -16px rgba(0,0,0,0.48)`
          : '0 10px 24px -18px rgba(0,0,0,0.38)'
      }}
    >
      {/* Real Backdrop Texture + Frosted Mini Console Preview */}
      <div
        className="relative h-32 w-full p-2.5 overflow-hidden border-b flex flex-col justify-between"
        style={{
          backgroundColor: theme.surfaces.bg,
          backgroundImage: `${theme.atmosphere.ambientVeilCss}, url("${backdropUrl}")`,
          backgroundSize: 'cover, cover',
          backgroundPosition: 'center, center',
          borderColor: theme.surfaces.border
        }}
      >
        {/* Top miniature bar */}
        <div className="relative z-10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="w-2 h-2 rounded-full shrink-0 ring-1 ring-black/15"
              style={{ backgroundColor: theme.accents.primary }}
            />
            <span
              className="text-[10px] font-semibold truncate px-1.5 py-0.5 rounded-full backdrop-blur-md"
              style={{
                color: theme.ink.text,
                fontFamily: typo.body,
                backgroundColor: `rgba(${theme.uiConfig.cardRgb}, 0.68)`,
                border: `1px solid ${theme.atmosphere.metallicTrimHex}55`
              }}
            >
              {categoryLabel}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-mono shrink-0 backdrop-blur-md"
              style={{
                backgroundColor: `rgba(${theme.uiConfig.cardRgb}, 0.78)`,
                color: theme.ink.textSoft,
                border: `1px solid ${theme.atmosphere.metallicTrimHex}55`
              }}
            >
              {theme.mode === 'light' ? <Sun size={9} /> : <Moon size={9} />}
              <span>{theme.modeBadgeLabel}</span>
            </span>
            {isActive && (
              <span
                className="h-4.5 w-4.5 min-w-[18px] min-h-[18px] rounded-full flex items-center justify-center shadow"
                style={{
                  backgroundColor: theme.accents.primary,
                  color: theme.accents.primaryOnFill
                }}
                aria-label="Selected theme"
              >
                <Check size={10} strokeWidth={3} />
              </span>
            )}
          </div>
        </div>

        {/* Translucent frosted mini console card + 3-stop wave + sculpted mini dial */}
        <div className="relative z-10 flex items-stretch gap-2 mt-1.5">
          <div
            className="flex-1 min-w-0 rounded-lg border p-1.5 flex flex-col justify-between backdrop-blur-md"
            style={{
              backgroundColor: `rgba(${theme.uiConfig.cardRgb}, ${Math.max(0.58, theme.atmosphere.cardBgAlpha)})`,
              borderColor: `${theme.atmosphere.metallicTrimHex}70`,
              boxShadow: `inset 0 1px 0 ${theme.atmosphere.cardRim}`
            }}
          >
            <div
              className="rounded-md px-1 py-0.5 overflow-hidden"
              style={{ backgroundColor: miniWellBg }}
            >
              <svg viewBox="0 0 196 42" className="w-full h-9 block overflow-visible" aria-hidden="true">
                <defs>
                  <linearGradient id={waveGradId} x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor={theme.canvas.waveStops[0]} />
                    <stop offset="52%" stopColor={theme.canvas.waveStops[1]} />
                    <stop offset="100%" stopColor={theme.canvas.waveStops[2]} />
                  </linearGradient>
                </defs>
                <path
                  d={MINI_BREATH_PATH}
                  fill="none"
                  stroke={theme.accents.breath}
                  strokeWidth="1.4"
                  strokeDasharray="3 3"
                  opacity="0.7"
                />
                <path
                  d={MINI_WAVE_PATH}
                  fill="none"
                  stroke={`url(#${waveGradId})`}
                  strokeWidth="5.2"
                  strokeLinecap="round"
                  opacity="0.26"
                />
                <path
                  d={MINI_WAVE_PATH}
                  fill="none"
                  stroke={`url(#${waveGradId})`}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <circle cx="168" cy="17" r="3" fill={theme.canvas.waveSparkHex} />
              </svg>
            </div>
            <div className="flex items-center justify-between gap-1 mt-1 px-0.5">
              <span
                className="text-[9px] font-mono tabular-nums"
                style={{ color: theme.ink.textMuted }}
              >
                64 bpm
              </span>
              <span
                className="px-1.5 py-0.5 rounded text-[8px] font-semibold leading-none"
                style={{
                  backgroundColor: theme.accents.primary,
                  color: theme.accents.primaryOnFill
                }}
              >
                Sync
              </span>
            </div>
          </div>

          <div
            className="w-14 shrink-0 rounded-lg border flex items-center justify-center backdrop-blur-md"
            style={{
              backgroundColor: `rgba(${theme.uiConfig.cardRgb}, ${Math.max(0.62, theme.atmosphere.cardBgAlpha)})`,
              borderColor: `${theme.atmosphere.metallicTrimHex}70`,
              boxShadow: `inset 0 1px 0 ${theme.atmosphere.cardRim}`
            }}
          >
            <svg viewBox="0 0 44 44" className="w-11 h-11" aria-hidden="true">
              <circle
                cx="22"
                cy="22"
                r="19"
                fill={theme.oledCharts ? '#090c11' : 'none'}
                stroke={theme.atmosphere.metallicTrimHex}
                strokeWidth="1.2"
                strokeOpacity="0.65"
              />
              <circle
                cx="22"
                cy="22"
                r="14"
                fill="none"
                stroke={theme.canvas.ringTrack}
                strokeWidth="3.2"
              />
              <circle
                cx="22"
                cy="22"
                r="14"
                fill="none"
                stroke={`url(#${waveGradId})`}
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeDasharray="66 88"
                transform="rotate(-90 22 22)"
              />
              <text
                x="22"
                y="25.5"
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="700"
                fontFamily="monospace"
                fill={miniTextOnDial}
              >
                84
              </text>
            </svg>
          </div>
        </div>
      </div>

      {/* Metadata footer */}
      <div className="p-3 flex-1 flex flex-col justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3
              className="text-[15px] font-semibold leading-tight truncate"
              style={{
                fontFamily: typo.display,
                color: isDarkMode ? 'rgb(var(--ht-s100))' : 'rgb(var(--ht-s900))'
              }}
            >
              {theme.name}
            </h3>
            {isActive && (
              <span
                className="text-[9px] font-mono uppercase tracking-wider font-semibold shrink-0"
                style={{ color: theme.accents.primary }}
              >
                Active
              </span>
            )}
          </div>
          <p className={`text-[11px] leading-snug mt-1 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
            {theme.tagline}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[rgb(var(--ht-border-rgb)/0.45)]">
          <div className="flex items-center gap-1" aria-label="Theme color swatches">
            {[
              theme.surfaces.bg,
              theme.canvas.waveStops[0],
              theme.canvas.waveStops[1],
              theme.canvas.waveStops[2],
              theme.accents.primary
            ].map((hex, idx) => (
              <span
                key={`${theme.id}-sw-${idx}`}
                className="w-3.5 h-3.5 rounded-full border"
                style={{
                  backgroundColor: hex,
                  borderColor: isDarkMode ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.16)'
                }}
              />
            ))}
          </div>
          <span className="text-[10px] font-mono text-slate-500 truncate">
            {typo.label.split(' ')[0]}
          </span>
        </div>
      </div>
    </button>
  );
};

export const ThemeGalleryModal: React.FC<ThemeGalleryModalProps> = ({
  isOpen,
  activeThemeId,
  onSelectTheme,
  onClose,
  onOpenFineTune,
  isDarkMode
}) => {
  const popup = useDialogFocus();
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  const activeTheme = useMemo(
    () => HEART_THEMES.find(t => t.id === activeThemeId) || HEART_THEMES[0],
    [activeThemeId]
  );

  const filteredThemes = useMemo(() => {
    return HEART_THEMES.filter(t => {
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (modeFilter !== 'all' && t.mode !== modeFilter) return false;
      return true;
    });
  }, [categoryFilter, modeFilter]);

  const darkCount = useMemo(() => HEART_THEMES.filter(t => t.mode === 'dark').length, []);
  const lightCount = useMemo(() => HEART_THEMES.filter(t => t.mode === 'light').length, []);

  if (!isOpen) return null;

  const surfaceCls = isDarkMode
    ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.85)] text-slate-100'
    : 'bg-[rgb(var(--ht-card-rgb)/0.96)] border-[rgb(var(--ht-border-rgb)/0.90)] text-slate-900';

  const pillCls = (selected: boolean) =>
    selected
      ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 font-semibold'
      : isDarkMode
        ? 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200 hover:border-slate-700'
        : 'border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 hover:border-slate-300';

  return (
    <div
      data-heart-chrome="true"
      className="fixed inset-0 z-[100] flex items-center justify-center p-2.5 sm:p-5 bg-black/65 backdrop-blur-md"
      onClick={onClose}
      ref={popup}
      role="dialog"
      aria-modal="true"
      aria-label="Atmosphere and Themes Gallery"
    >
      <div
        className={`relative w-full max-w-6xl max-h-[90vh] border rounded-2xl shadow-2xl overflow-hidden flex flex-col heart-card-elevated backdrop-blur-xl ${surfaceCls}`}
        onClick={e => e.stopPropagation()}
      >
        {/* Studio Header */}
        <div
          className={`px-4 sm:px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3 shrink-0 ${
            isDarkMode ? 'border-[rgb(var(--ht-border-rgb)/0.65)] bg-slate-900/35' : 'border-[rgb(var(--ht-border-rgb)/0.7)] bg-slate-50/70'
          }`}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl border shrink-0"
                style={{
                  borderColor: 'rgba(var(--ht-primary-rgb), 0.45)',
                  backgroundColor: 'rgba(var(--ht-primary-rgb), 0.14)',
                  color: 'var(--ht-primary)'
                }}
              >
                <Palette size={15} />
              </span>
              <h2 className="heart-display-font text-xl sm:text-2xl font-semibold leading-tight">
                Atmosphere &amp; Themes
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${
                  isDarkMode
                    ? 'border-slate-700/80 bg-slate-900/80 text-slate-200'
                    : 'border-slate-200 bg-white text-slate-800'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: activeTheme.accents.primary }}
                />
                <span>{activeTheme.name}</span>
              </span>
            </div>
            <p className={`text-xs mt-1 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              20 tactile material environments with bespoke backdrops, sculpted dials, and polychromatic waves across all 44 modules.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenFineTune}
              className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                isDarkMode
                  ? 'border-slate-700 bg-slate-900/75 text-slate-200 hover:text-white hover:border-slate-600'
                  : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
              }`}
            >
              <Sliders size={13} />
              <span>Fine-Tune</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Theme Gallery"
              className={`h-8 w-8 inline-flex items-center justify-center rounded-lg border transition-colors ${
                isDarkMode
                  ? 'border-slate-700 bg-slate-900/75 text-slate-300 hover:text-white hover:border-slate-600'
                  : 'border-slate-200 bg-white text-slate-600 hover:text-slate-950 hover:border-slate-300'
              }`}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Filter Strip */}
        <div
          className={`px-4 sm:px-6 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 shrink-0 ${
            isDarkMode ? 'border-[rgb(var(--ht-border-rgb)/0.5)] bg-slate-950/30' : 'border-[rgb(var(--ht-border-rgb)/0.55)] bg-white/55'
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by theme collection">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              aria-pressed={categoryFilter === 'all'}
              className={`px-2.5 py-1 rounded-full border text-[11px] transition-colors whitespace-nowrap ${pillCls(categoryFilter === 'all')}`}
            >
              All ({HEART_THEMES.length})
            </button>
            {THEME_CATEGORIES.map(cat => {
              const count = HEART_THEMES.filter(t => t.category === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  aria-pressed={categoryFilter === cat.id}
                  className={`px-2.5 py-1 rounded-full border text-[11px] transition-colors whitespace-nowrap ${pillCls(categoryFilter === cat.id)}`}
                >
                  {cat.label} ({count})
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by luminance mode">
            <button
              type="button"
              onClick={() => setModeFilter('all')}
              aria-pressed={modeFilter === 'all'}
              className={`px-2.5 py-1 rounded-full border text-[11px] transition-colors whitespace-nowrap ${pillCls(modeFilter === 'all')}`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setModeFilter('dark')}
              aria-pressed={modeFilter === 'dark'}
              className={`px-2.5 py-1 rounded-full border text-[11px] inline-flex items-center gap-1 transition-colors whitespace-nowrap ${pillCls(modeFilter === 'dark')}`}
            >
              <Moon size={10} />
              <span>Night ({darkCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setModeFilter('light')}
              aria-pressed={modeFilter === 'light'}
              className={`px-2.5 py-1 rounded-full border text-[11px] inline-flex items-center gap-1 transition-colors whitespace-nowrap ${pillCls(modeFilter === 'light')}`}
            >
              <Sun size={10} />
              <span>Day ({lightCount})</span>
            </button>
          </div>
        </div>

        {/* Theme Grid (Single Scroll Region) */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
          {filteredThemes.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No themes match this filter combination.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
              {filteredThemes.map(theme => (
                <ThemePreviewCard
                  key={theme.id}
                  theme={theme}
                  isActive={theme.id === activeThemeId}
                  onSelect={() => onSelectTheme(theme.id)}
                  isDarkMode={isDarkMode}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
