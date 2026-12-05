/**
 * Chamber I-A Live Physics & Optics Tuner Drawer
 * Non-blocking right-side translucent obsidian panel for real-time tuning of C2 fluid meniscus coalescence,
 * cavity-confined plasma diffusion, smoked blown-glass optics, and Birkeland helical current filaments.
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
  { id: 'scattered', label: 'Crossings' },
  { id: 'approach', label: 'Y-Merge' },
  { id: 'ignition', label: 'Ignition' },
  { id: 'locked', label: 'Gold Lock' }
];

const BUBBLE_SLIDERS: SliderSpec[] = [
  {
    key: 'meniscusWidth',
    label: 'Meniscus Width (kMerge)',
    hint: 'Liquid neck span when two bubbles approach',
    min: 0.05,
    max: 0.90,
    step: 0.01
  },
  {
    key: 'bubbleMergeSwell',
    label: 'Merge Volume Swell',
    hint: 'Cavity expansion when Heart merges into Breath',
    min: 0.0,
    max: 0.35,
    step: 0.01
  },
  {
    key: 'breathRadius',
    label: 'Breath Bubble Radius',
    hint: 'Primary smoked-glass vessel diameter',
    min: 0.22,
    max: 0.64,
    step: 0.01
  },
  {
    key: 'heartRadius',
    label: 'Heart Bubble Radius',
    hint: 'Secondary constrained plasma vessel diameter',
    min: 0.18,
    max: 0.52,
    step: 0.01
  },
  {
    key: 'glassRimIntensity',
    label: 'Glass Specular Rim',
    hint: 'Studio softbox edge & Fresnel highlight brightness',
    min: 0.40,
    max: 1.80,
    step: 0.02
  },
  {
    key: 'glassCausticStrength',
    label: 'Glass Caustic Glow',
    hint: 'Sapphire and 24k molten-gold internal refraction tint',
    min: 0.10,
    max: 1.20,
    step: 0.02
  },
  {
    key: 'zMergeCollapse',
    label: '3D Crossing Z-Lock',
    hint: 'Pulls crossing bubbles into the same Z-plane so they fuse',
    min: 0.0,
    max: 1.0,
    step: 0.02
  }
];

const PLASMA_SLIDERS: SliderSpec[] = [
  {
    key: 'plasmaSpillReach',
    label: 'Plasma Spill Reach',
    hint: 'How eagerly ionized gas crosses an open meniscus neck',
    min: 0.10,
    max: 1.50,
    step: 0.02
  },
  {
    key: 'plasmaDiffusionSoftness',
    label: 'Diffusion Spread',
    hint: 'Radial spread into the newly opened merged volume',
    min: 0.15,
    max: 1.40,
    step: 0.02
  },
  {
    key: 'plasmaDensity',
    label: 'Plasma Gas Density',
    hint: 'Volumetric luminosity of the diffused plasma cloud',
    min: 0.15,
    max: 1.60,
    step: 0.02
  },
  {
    key: 'plasmaWallInset',
    label: 'Inner Glass Wall Inset',
    hint: 'Clean margin keeping plasma gas off the outer shell',
    min: 0.0,
    max: 0.30,
    step: 0.01
  }
];

const FILAMENT_SLIDERS: SliderSpec[] = [
  {
    key: 'helixUnfurl',
    label: 'Helix Unfurl Width',
    hint: 'Counter-wound radial spread as bubbles coalesce',
    min: 0.05,
    max: 0.60,
    step: 0.01
  },
  {
    key: 'helixTwistFreq',
    label: 'Helix Twist Density',
    hint: 'Number of helical turns chasing toward NOW',
    min: 3.0,
    max: 18.0,
    step: 0.25,
    decimals: 1
  },
  {
    key: 'filamentBrightness',
    label: 'Filament Intensity',
    hint: 'HDR core brightness of Birkeland strands & Z-pinch',
    min: 0.25,
    max: 1.40,
    step: 0.02
  },
  {
    key: 'filamentFlowSpeed',
    label: 'Alfven Flow Speed',
    hint: 'Forward current streaming pace toward the Star',
    min: 1.0,
    max: 10.0,
    step: 0.2,
    decimals: 1
  }
];

const BAO_SLIDERS: SliderSpec[] = [
  {
    key: 'baoIntensity',
    label: 'BAO Intensity',
    hint: 'Radiating acoustic pressure shells across the obsidian superfluid',
    min: 0.0,
    max: 1.6,
    step: 0.02
  },
  {
    key: 'baoWaveSpeed',
    label: 'Acoustic Wave Speed',
    hint: 'Propagation speed of baryon acoustic waves from NOW',
    min: 0.3,
    max: 2.2,
    step: 0.05
  },
  {
    key: 'baoHarmonicDensity',
    label: 'Harmonic Shell Density',
    hint: 'Spatial wavelength compression between successive acoustic shells',
    min: 0.4,
    max: 2.0,
    step: 0.05
  },
  {
    key: 'baoTurbulence',
    label: 'Superfluid Turbulence',
    hint: 'Organic azimuthal dispersion and cosmic-web phase modulation',
    min: 0.0,
    max: 1.4,
    step: 0.02
  }
];

const GRAVITY_SLIDERS: SliderSpec[] = [
  {
    key: 'starGravityWell',
    label: 'Star Gravity Well',
    hint: 'Gaussian attraction pull and outer harmonic barrier deflection',
    min: 0.0,
    max: 1.6,
    step: 0.02
  },
  {
    key: 'phiDampingDepth',
    label: 'Phi Damping Depth',
    hint: 'Calm inner nodal eye stillness and chaotic scatter suppression',
    min: 0.0,
    max: 1.5,
    step: 0.02
  },
  {
    key: 'coriolisSpiral',
    label: 'Coriolis Spiral',
    hint: 'Counter-rotating golden-spiral vortex pinch around the Star',
    min: 0.0,
    max: 1.4,
    step: 0.02
  }
];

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
  const [openGroup, setOpenGroup] = useState<'bubble' | 'plasma' | 'filament' | 'bao' | 'gravity' | 'all'>('all');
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
    id: 'bubble' | 'plasma' | 'filament' | 'bao' | 'gravity',
    title: string,
    sliders: SliderSpec[]
  ) => {
    const expanded = openGroup === 'all' || openGroup === id;
    return (
      <div className="rounded-xl border border-slate-700/45 bg-slate-950/55 overflow-hidden">
        <button
          type="button"
          onClick={() => setOpenGroup((cur) => (cur === id ? 'all' : id))}
          className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
        >
          <span className="text-[10px] uppercase tracking-[0.2em] text-amber-200/85 font-medium">
            {title}
          </span>
          <span className="text-[10px] font-mono text-slate-400">{expanded ? '−' : '+'}</span>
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
      className="pointer-events-auto fixed right-3 sm:right-5 w-[min(21rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-10.5rem)] flex flex-col rounded-2xl border border-amber-300/25 bg-[#030712]/88 backdrop-blur-xl shadow-[0_0_50px_rgba(0,0,0,0.85)] z-30 text-slate-100"
      style={{ top: 'calc(max(0.75rem, env(safe-area-inset-top)) + 2.9rem)' }}
      aria-label="Chamber I-A Bubble and Plasma Physics Tuner"
    >
      {/* Header */}
      <div className="px-4 pt-3 pb-2.5 border-b border-slate-700/45 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-[9px] uppercase tracking-[0.22em] text-cyan-300/80 font-light">
            Chamber I-A Optics Lab
          </div>
          <h2 className="text-xs sm:text-sm font-light tracking-wide text-amber-100 truncate">
            Bubble &amp; Plasma Tuner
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

      {/* Camera View Perspective Toggle */}
      <div className="px-3 py-2 border-b border-slate-800/75 shrink-0">
        <div className="text-[9px] uppercase tracking-[0.18em] text-slate-400 mb-1.5">
          Camera View
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {[
            { val: 1, label: 'Cinematic 3D' },
            { val: 0, label: 'Classic Flat' }
          ].map((opt) => {
            const isCin = (tuning.cinematicPerspective ?? 1) >= 0.5;
            const active = opt.val === 1 ? isCin : !isCin;
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => setField('cinematicPerspective', opt.val)}
                className={`py-1 px-2 rounded-lg border text-[9px] uppercase tracking-[0.10em] transition-colors truncate ${
                  active
                    ? 'border-amber-300/75 bg-amber-400/20 text-amber-100'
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
        {renderGroup('bubble', 'Bubble Coalescence & Glass', BUBBLE_SLIDERS)}
        {renderGroup('plasma', 'Plasma Diffusion & Spill', PLASMA_SLIDERS)}
        {renderGroup('filament', 'Birkeland Current Filaments', FILAMENT_SLIDERS)}
        {renderGroup('bao', 'Superfluid BAO Soundwaves', BAO_SLIDERS)}
        {renderGroup('gravity', 'Star Gravity & Damping Well', GRAVITY_SLIDERS)}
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
