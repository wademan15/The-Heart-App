/**
 * Chamber I-A Live Physics & Optics Tuner Drawer
 * Non-blocking right-side obsidian panel for real-time tuning of Look I-A plasma filament geometry,
 * star-approaching taper, smoked blown-glass optics, cursor orb, HDR bloom, and fluid wave dynamics.
 */

import React, { useState } from 'react';
import {
  DEFAULT_HORIZON_1A_TUNING,
  type AlienQualityPreset,
  type HorizonLook1ATuning,
  type ResolvedAlienQuality
} from './alienTypes';

export type HorizonTunerPreviewMode = 'live' | 'scattered' | 'approach' | 'ignition' | 'locked';

const QUALITY_OPTIONS: { id: AlienQualityPreset; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'performance', label: 'Perf' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'high', label: 'High' },
  { id: 'ultra', label: 'Ultra' }
];

export interface AlienHorizonTunerPanelProps {
  isOpen: boolean;
  tuning: HorizonLook1ATuning;
  previewMode: HorizonTunerPreviewMode;
  qualityPreset: AlienQualityPreset;
  resolvedQuality: ResolvedAlienQuality;
  liveFps: number | null;
  onChangeTuning: (next: HorizonLook1ATuning) => void;
  onChangePreviewMode: (mode: HorizonTunerPreviewMode) => void;
  onChangeQualityPreset: (next: AlienQualityPreset) => void;
  onReset: () => void;
  onClose: () => void;
}

interface SliderSpec {
  key: keyof HorizonLook1ATuning;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  decimals?: number;
}

const PREVIEW_OPTIONS: { id: HorizonTunerPreviewMode; label: string }[] = [
  { id: 'live', label: 'Live' },
  { id: 'scattered', label: 'Scattered' },
  { id: 'approach', label: 'Approach' },
  { id: 'ignition', label: 'Ignition' },
  { id: 'locked', label: 'Gold Lock' }
];

const GEOMETRY_SLIDERS: SliderSpec[] = [
  {
    key: 'tubeRadius',
    label: 'Glass Body Width',
    hint: 'Outer blown-glass conduit body radius along past history',
    min: 0.04,
    max: 0.55,
    step: 0.005,
    decimals: 3
  },
  {
    key: 'tubeTipRadius',
    label: 'Star Tip Radius',
    hint: 'Pinpoint radius where the plasma filament meets the NOW star',
    min: 0.008,
    max: 0.18,
    step: 0.002,
    decimals: 3
  },
  {
    key: 'starTaperSpan',
    label: 'Star Pinch Distance',
    hint: 'Fraction of the wave before NOW that narrows into a fine filament',
    min: 0.08,
    max: 0.85,
    step: 0.01
  },
  {
    key: 'starTaperCurve',
    label: 'Star Pinch Sharpness',
    hint: 'Curve exponent controlling how sharply the glass tapers toward NOW',
    min: 0.50,
    max: 3.00,
    step: 0.05
  },
  {
    key: 'tubeTaper',
    label: 'Mid-Body Belly Curve',
    hint: '0 = uniform thickness, 1 = arched sculpted belly taper',
    min: 0.00,
    max: 1.00,
    step: 0.02
  },
  {
    key: 'tubeOvalRatio',
    label: 'Ribbon Aspect Ratio',
    hint: 'Cross-section flattening (>1 = sleek horizontal crystal ribbon)',
    min: 0.65,
    max: 1.65,
    step: 0.02
  }
];

const GLASS_OPTICS_SLIDERS: SliderSpec[] = [
  {
    key: 'glassRimIntensity',
    label: 'Glass Specular Rim',
    hint: 'Fresnel outer rim highlight brightness around blown glass',
    min: 0.00,
    max: 2.40,
    step: 0.02
  },
  {
    key: 'glassStripIntensity',
    label: 'Studio Softbox Reflections',
    hint: 'Longitudinal crisp white reflection bands along the crystal tube',
    min: 0.00,
    max: 2.40,
    step: 0.02
  },
  {
    key: 'glassCausticStrength',
    label: 'Glass Caustic Tint',
    hint: 'Internal sapphire & 24k molten-gold refraction glow inside glass walls',
    min: 0.00,
    max: 1.60,
    step: 0.02
  },
  {
    key: 'glassBackOpacity',
    label: 'Smoked Back Depth',
    hint: 'Deep obsidian rear-wall crystal opacity',
    min: 0.00,
    max: 0.95,
    step: 0.02
  },
  {
    key: 'glassBaseAlpha',
    label: 'Glass Body Opacity',
    hint: 'Base smoked glass tint opacity across center wall',
    min: 0.00,
    max: 0.25,
    step: 0.005,
    decimals: 3
  }
];

const PLASMA_ORB_SLIDERS: SliderSpec[] = [
  {
    key: 'coreRatio',
    label: 'Inner Plasma Width',
    hint: 'Ratio of luminous inner plasma filament relative to outer glass radius',
    min: 0.08,
    max: 0.88,
    step: 0.01
  },
  {
    key: 'coreHdrScale',
    label: 'Plasma HDR Intensity',
    hint: 'Liquid-metal & plasma core luminance feeding bloom',
    min: 0.20,
    max: 2.80,
    step: 0.02
  },
  {
    key: 'historySpeed',
    label: 'Gold History Scroll Speed',
    hint: 'Scroll pace of earned gold history (0 = instant whole-tube color)',
    min: 0.00,
    max: 2.50,
    step: 0.05
  },
  {
    key: 'orbRadius',
    label: 'Cursor Orb Size',
    hint: 'Leading Heart Cursor Orb diameter at NOW (0 hides orb)',
    min: 0.00,
    max: 0.26,
    step: 0.005,
    decimals: 3
  }
];

const STAR_BLOOM_SLIDERS: SliderSpec[] = [
  {
    key: 'starScale',
    label: 'NOW Star Size',
    hint: '4-point Star-Lens crest scale multiplier',
    min: 0.25,
    max: 2.20,
    step: 0.02
  },
  {
    key: 'starHaloOpacity',
    label: 'Star Reward Halo',
    hint: 'Warm golden ignition aura behind the NOW Star',
    min: 0.00,
    max: 2.00,
    step: 0.02
  },
  {
    key: 'ringOpacity',
    label: 'Resonance Ring Opacity',
    hint: 'Opacity of launching concentric coherence rings at NOW',
    min: 0.00,
    max: 2.00,
    step: 0.02
  },
  {
    key: 'ringSpeed',
    label: 'Resonance Ring Speed',
    hint: 'Expansion cadence of concentric rings',
    min: 0.20,
    max: 2.50,
    step: 0.05
  },
  {
    key: 'dashOpacity',
    label: 'Future Breath Arc Opacity',
    hint: 'Opacity of dashed future breath horizon guide curve',
    min: 0.00,
    max: 1.00,
    step: 0.02
  },
  {
    key: 'bloomStrength',
    label: 'HDR Bloom Strength',
    hint: 'Dual-Kawase optical bloom halo intensity',
    min: 0.00,
    max: 0.90,
    step: 0.01
  },
  {
    key: 'bloomRadius',
    label: 'HDR Bloom Spread',
    hint: 'Optical glow diffusion radius',
    min: 0.10,
    max: 0.85,
    step: 0.01
  },
  {
    key: 'bloomThreshold',
    label: 'HDR Bloom Threshold',
    hint: 'Luminance cutoff where HDR glow begins',
    min: 0.35,
    max: 1.20,
    step: 0.02
  }
];

const WAVE_FLUIDITY_SLIDERS: SliderSpec[] = [
  {
    key: 'waveAmplitude',
    label: 'Wave Height Amplitude',
    hint: 'Vertical RSA excursion multiplier',
    min: 0.40,
    max: 1.75,
    step: 0.02
  },
  {
    key: 'waveCycles',
    label: 'Visible Breath Cycles',
    hint: 'Number of breath cycles spanning the horizontal viewport',
    min: 1.20,
    max: 3.60,
    step: 0.04
  },
  {
    key: 'hrFluidity',
    label: 'Motion Fluidity',
    hint: 'Temporal and spatial spine smoothing for silk-smooth physiological curves',
    min: 0.00,
    max: 1.00,
    step: 0.02
  },
  {
    key: 'scatteredDrift',
    label: 'Decoherent Chase Lag',
    hint: 'How far the live heartbeat trail falls back behind the Star when decoherent',
    min: 0.00,
    max: 1.00,
    step: 0.02
  },
  {
    key: 'depthSwing',
    label: '3D Depth Curve (Z)',
    hint: 'Subtle front-to-back sculptural wave sweep in 3D space',
    min: 0.00,
    max: 0.60,
    step: 0.01
  }
];

type GroupId = 'geometry' | 'optics' | 'plasma' | 'star' | 'wave' | 'all';

export const AlienHorizonTunerPanel: React.FC<AlienHorizonTunerPanelProps> = ({
  isOpen,
  tuning,
  previewMode,
  qualityPreset,
  resolvedQuality,
  liveFps,
  onChangeTuning,
  onChangePreviewMode,
  onChangeQualityPreset,
  onReset,
  onClose
}) => {
  const [openGroup, setOpenGroup] = useState<GroupId>('all');
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const setField = (key: keyof HorizonLook1ATuning, value: number) => {
    onChangeTuning({ ...tuning, [key]: value });
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(tuning, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const renderGroup = (
    id: Exclude<GroupId, 'all'>,
    title: string,
    sliders: SliderSpec[]
  ) => {
    const expanded = openGroup === 'all' || openGroup === id;
    return (
      <div className="rounded-xl border border-slate-700/45 bg-slate-950/65 overflow-hidden">
        <button
          type="button"
          onClick={() => setOpenGroup((cur) => (cur === id ? 'all' : id))}
          className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
        >
          <span className="text-[10px] uppercase tracking-[0.2em] text-amber-200/85 font-medium">
            {title}
          </span>
          <span className="text-[10px] font-mono text-slate-400">{expanded ? '-' : '+'}</span>
        </button>

        {expanded && (
          <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-slate-800/70">
            {sliders.map((s) => {
              const val = tuning[s.key];
              const dec = s.decimals ?? 2;
              return (
                <label key={s.key} className="block group" title={s.hint}>
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="text-[11px] font-light text-slate-200/95 truncate">
                      {s.label}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-cyan-200/90 shrink-0">
                      {val.toFixed(dec)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={s.step}
                    value={val}
                    onChange={(e) => setField(s.key, parseFloat(e.target.value))}
                    className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
                  />
                </label>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      className="pointer-events-auto fixed right-3 sm:right-5 w-[min(21.5rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-10.5rem)] flex flex-col rounded-2xl border border-amber-300/25 bg-[#030712]/[0.95] shadow-[0_0_50px_rgba(0,0,0,0.85)] z-30 text-slate-100"
      style={{ top: 'calc(max(0.75rem, env(safe-area-inset-top)) + 2.9rem)' }}
      aria-label="Chamber I-A Plasma Filament and Optics Tuner"
    >
      {/* Header */}
      <div className="px-4 pt-3 pb-2.5 border-b border-slate-700/45 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-[9px] uppercase tracking-[0.22em] text-cyan-300/80 font-light">
            Chamber I-A Optics Lab
          </div>
          <h2 className="text-xs sm:text-sm font-light tracking-wide text-amber-100 truncate">
            Plasma Filament Tuner
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-2.5 py-1 rounded-full border border-slate-600/50 bg-slate-900/70 text-[10px] uppercase tracking-[0.16em] text-slate-300 hover:border-cyan-300/60 hover:text-cyan-100 transition-colors"
        >
          Close
        </button>
      </div>

      {/* Graphics Quality Tier + Live FPS Telemetry */}
      <div className="px-3 py-2 border-b border-slate-800/75 shrink-0">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-[9px] uppercase tracking-[0.18em] text-slate-400">
            Graphics Quality {qualityPreset === 'auto' ? `(${resolvedQuality})` : ''}
          </span>
          <span className="text-[9px] font-mono tabular-nums text-cyan-200/85">
            {liveFps !== null ? `${liveFps} FPS` : '-- FPS'}
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1">
          {QUALITY_OPTIONS.map((opt) => {
            const active = qualityPreset === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeQualityPreset(opt.id)}
                className={`py-1 px-1 rounded-lg border text-[9px] uppercase tracking-[0.06em] transition-colors truncate ${
                  active
                    ? 'border-cyan-300/70 bg-cyan-400/20 text-cyan-100'
                    : 'border-slate-700/50 bg-slate-900/55 text-slate-300/85 hover:border-amber-300/45'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Deterministic State Preview Strip */}
      <div className="px-3 py-2 border-b border-slate-800/75 shrink-0">
        <div className="text-[9px] uppercase tracking-[0.18em] text-slate-400 mb-1.5">
          Stage Lock Preview
        </div>
        <div className="grid grid-cols-5 gap-1">
          {PREVIEW_OPTIONS.map((opt) => {
            const active = previewMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangePreviewMode(opt.id)}
                className={`py-1 px-1 rounded-lg border text-[9px] uppercase tracking-[0.08em] transition-colors truncate ${
                  active
                    ? 'border-amber-300/70 bg-amber-400/20 text-amber-100'
                    : 'border-slate-700/50 bg-slate-900/55 text-slate-300/85 hover:border-cyan-400/40'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Physics & Optics Controls */}
      <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-2.5">
        {renderGroup('geometry', 'Filament Width & Star Taper', GEOMETRY_SLIDERS)}
        {renderGroup('optics', 'Blown-Glass Shell Optics', GLASS_OPTICS_SLIDERS)}
        {renderGroup('plasma', 'Inner Plasma Core & Cursor Orb', PLASMA_ORB_SLIDERS)}
        {renderGroup('star', 'NOW Star, Rings, Arc & Bloom', STAR_BLOOM_SLIDERS)}
        {renderGroup('wave', 'Wave Motion & Fluidity', WAVE_FLUIDITY_SLIDERS)}
      </div>

      {/* Footer Actions */}
      <div className="px-3 py-2.5 border-t border-slate-700/45 flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handleCopy}
          className="flex-1 py-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/10 text-[10px] uppercase tracking-[0.16em] text-cyan-100 hover:bg-cyan-500/20 transition-colors"
        >
          {copied ? 'Copied JSON' : 'Copy Values'}
        </button>
        <button
          type="button"
          onClick={onReset}
          disabled={JSON.stringify(tuning) === JSON.stringify(DEFAULT_HORIZON_1A_TUNING)}
          className="flex-1 py-1.5 rounded-lg border border-slate-600/45 bg-slate-900/65 text-[10px] uppercase tracking-[0.16em] text-slate-300 hover:border-amber-300/55 hover:text-amber-100 disabled:opacity-40 transition-colors"
        >
          Reset Defaults
        </button>
      </div>
    </aside>
  );
};

export default AlienHorizonTunerPanel;
