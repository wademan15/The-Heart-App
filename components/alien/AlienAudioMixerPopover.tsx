/**
 * Polyvagal Studio Audio Mixer Popover (Alien Mode)
 * Pop-up audio suite with independent zero-clipping Breath Wave noise model selection,
 * real CC0 Nature Soundscape & Animal Companion layers, vocal-range Pitch + Vagal Humming Drone controls,
 * Heart-Breath Sync swells, Breath Turnaround cues, Optional Heartbeat Pulse, and Master / Hall Reverb controls.
 * Designed with zero text truncation (natural pill wrapping so full labels are always legible).
 */

import React from 'react';
import {
  ALIEN_ANIMAL_SOUNDS,
  ALIEN_NATURE_SOUNDS,
  ALIEN_NOISE_PROFILES,
  MUSICAL_ROOT_LADDER,
  VOICE_RANGE_PRESETS,
  formatPitchNoteLabel,
  getMusicalRootIndex,
  type AlienAudioMixerConfig,
  type AlienDroneBehavior,
  type AlienDroneTimbre,
  type AlienHeartbeatTimbre,
  type AlienSyncTimbre,
  type AlienTurnaroundTimbre,
  type FractalMusicScale,
  type FractalMusicStyle,
  type GoldenChordVoicing,
  type SoundscapeLoadingState
} from '../../services/alienAudioEngine';

export interface AlienAudioMixerPopoverProps {
  active: boolean;
  config: AlienAudioMixerConfig;
  loadingState?: SoundscapeLoadingState;
  onToggleActive: () => void;
  onUpdateConfig: (partial: Partial<AlienAudioMixerConfig>) => void;
  onReset: () => void;
  onAudition: (channel: 'sync' | 'golden' | 'turnaround' | 'heartbeat' | 'drone' | 'nature' | 'animal') => void;
  onClose: () => void;
  onInteractStart: () => void;
  onInteractEnd: () => void;
}

const DRONE_OPTIONS: { id: AlienDroneTimbre; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'vocal_hum', label: 'Vocal Hum' },
  { id: 'cello_fifth', label: 'Cello 5th' },
  { id: 'tanpura', label: 'Tanpura' },
  { id: 'singing_bowl', label: 'Singing Bowl' }
];

const SYNC_OPTIONS: { id: AlienSyncTimbre; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'cello_swell', label: 'Cello Swell' },
  { id: 'vocal_ooh', label: 'Vocal Ooh' },
  { id: 'tibetan_triad', label: 'Bowl Triad' },
  { id: 'quartz_bloom', label: 'Quartz Bloom' }
];

const TURNAROUND_OPTIONS: { id: AlienTurnaroundTimbre; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'prosody_glide', label: 'Prosody Glide' },
  { id: 'tibetan_bowl', label: 'Tibetan Bowl' },
  { id: 'temple_gong', label: 'Temple Gong' },
  { id: 'felt_chord', label: 'Felt Chord' },
  { id: 'breath_swell', label: 'Breath Swell' }
];

const HEARTBEAT_OPTIONS: { id: AlienHeartbeatTimbre; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'stethoscope', label: 'Lub-Dub' },
  { id: 'sub_pulse', label: 'Deep Sub' },
  { id: 'wood_tap', label: 'Wood Tap' },
  { id: 'felt_tap', label: 'Felt Tap' }
];

const GOLDEN_CHORD_OPTIONS: { id: GoldenChordVoicing; label: string }[] = [
  { id: 'open_fifth', label: 'Open 5th' },
  { id: 'golden_69', label: 'Golden 6/9' },
  { id: 'lydian_alien', label: 'Lydian Alien' },
  { id: 'chapel_81', label: 'Chapel 81' }
];

const MUSIC_SCALE_OPTIONS: { id: FractalMusicScale; label: string }[] = [
  { id: 'lydian', label: 'Lydian' },
  { id: 'pentatonic', label: 'Pentatonic' },
  { id: 'dorian', label: 'Dorian' },
  { id: 'overtone', label: 'Overtone' }
];

const pillBtnClass = (sel: boolean, tone: 'amber' | 'cyan' | 'emerald' = 'amber') => {
  const activeCls =
    tone === 'cyan'
      ? 'bg-cyan-400/20 border-cyan-300/65 text-cyan-100'
      : tone === 'emerald'
        ? 'bg-emerald-400/20 border-emerald-300/65 text-emerald-100'
        : 'bg-amber-400/20 border-amber-300/65 text-amber-100';
  const hoverCls =
    tone === 'cyan'
      ? 'hover:border-cyan-400/45'
      : tone === 'emerald'
        ? 'hover:border-emerald-300/45'
        : 'hover:border-amber-300/45';
  return `px-2.5 py-1 rounded-lg text-[10px] leading-snug uppercase tracking-[0.06em] border transition-colors whitespace-nowrap ${
    sel ? activeCls : `border-slate-700/55 bg-slate-900/55 text-slate-300/90 ${hoverCls}`
  }`;
};

export const AlienAudioMixerPopover: React.FC<AlienAudioMixerPopoverProps> = ({
  active,
  config,
  loadingState,
  onToggleActive,
  onUpdateConfig,
  onReset,
  onAudition,
  onClose,
  onInteractStart,
  onInteractEnd
}) => {
  const sliderHandlers = {
    onPointerDown: onInteractStart,
    onPointerUp: onInteractEnd,
    onPointerCancel: onInteractEnd
  };

  const pausedWithAmbience = !active && (config.natureSound !== 'off' || config.animalSound !== 'off');

  return (
    <div
      className="w-[min(31rem,calc(100vw-1.5rem))] max-h-[min(80dvh,42rem)] flex flex-col rounded-2xl bg-[#040814]/[0.96] border border-amber-300/25 shadow-[0_0_48px_rgba(0,0,0,0.9)] text-slate-100"
      role="dialog"
      aria-label="Polyvagal Studio Audio Mixer"
    >
      {/* Header + Master & Reverb Bus */}
      <div className="px-4 pt-3 pb-2.5 border-b border-slate-700/45 shrink-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[9px] uppercase tracking-[0.2em] text-cyan-300/80 font-light">
              Polyvagal Soundscape
            </div>
            <div className="text-xs font-light tracking-wide text-amber-100">
              Studio Audio Mixer
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleActive}
              aria-pressed={active}
              className={`px-2.5 py-1 rounded-full text-[9px] uppercase tracking-[0.15em] border transition-colors whitespace-nowrap ${
                active
                  ? 'bg-amber-400/20 border-amber-300/60 text-amber-100'
                  : 'border-slate-600/50 bg-slate-900/70 text-slate-300 hover:border-amber-300/45 hover:text-amber-100'
              }`}
            >
              {active ? 'Audio On' : 'Audio Off'}
            </button>
            <button
              type="button"
              onClick={onReset}
              className="px-2.5 py-1 rounded-full text-[9px] uppercase tracking-[0.14em] border border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-100 transition-colors whitespace-nowrap"
              title="Reset Audio Mixer Defaults"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded-full text-[9px] uppercase tracking-[0.14em] border border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-100 transition-colors whitespace-nowrap"
              aria-label="Close Audio Mixer"
            >
              Close
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="block">
            <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
              <span>Master Volume</span>
              <span className="font-mono text-amber-200/90 tabular-nums">
                {Math.round(config.masterVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.01}
              value={config.masterVolume}
              {...sliderHandlers}
              onChange={(e) => onUpdateConfig({ masterVolume: parseFloat(e.target.value) })}
              aria-label="Master Volume"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
            />
          </label>

          <label className="block">
            <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
              <span>Hall Reverb</span>
              <span className="font-mono text-cyan-200/90 tabular-nums">
                {Math.round(config.reverbMix * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={config.reverbMix}
              {...sliderHandlers}
              onChange={(e) => onUpdateConfig({ reverbMix: parseFloat(e.target.value) })}
              aria-label="Hall Reverb"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
            />
          </label>
        </div>

        {pausedWithAmbience && (
          <div className="text-[10px] text-amber-200/85 bg-amber-400/10 border border-amber-300/25 rounded-lg px-2.5 py-1">
            Audio is paused — tap Audio On above to listen.
          </div>
        )}
      </div>

      {/* Scrollable Channels */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2.5 space-y-2.5">
        {/* 1. Breath Wave & Noise Model */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <span className="text-[10px] uppercase tracking-[0.18em] text-cyan-200/90 font-medium">
              Breath Wave Model
            </span>
            <span className="text-[10px] text-slate-400">
              {ALIEN_NOISE_PROFILES.find((p) => p.id === config.noiseModel)?.vibe}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Breath Noise Model">
            {ALIEN_NOISE_PROFILES.map((n) => {
              const sel = config.noiseModel === n.id;
              return (
                <button
                  key={n.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onUpdateConfig({ noiseModel: n.id })}
                  className={pillBtnClass(sel, 'cyan')}
                >
                  {n.id === 'off' ? 'Off' : n.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block">
              <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                <span>Level</span>
                <span className="font-mono text-cyan-200 tabular-nums">
                  {Math.round(config.breathVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={config.breathVolume}
                {...sliderHandlers}
                onChange={(e) => onUpdateConfig({ breathVolume: parseFloat(e.target.value) })}
                aria-label="Breath Wave Volume"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
              />
            </label>

            <label className="block">
              <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                <span>Warmth</span>
                <span className="font-mono text-cyan-200 tabular-nums">
                  {Math.round(config.breathBrightness * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={config.breathBrightness}
                {...sliderHandlers}
                onChange={(e) => onUpdateConfig({ breathBrightness: parseFloat(e.target.value) })}
                aria-label="Breath Wave Brightness"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
              />
            </label>

            <label className="block">
              <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                <span>Tide</span>
                <span className="font-mono text-cyan-200 tabular-nums">
                  {Math.round(config.breathDepth * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.02}
                value={config.breathDepth}
                {...sliderHandlers}
                onChange={(e) => onUpdateConfig({ breathDepth: parseFloat(e.target.value) })}
                aria-label="Breath Tide Depth"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
              />
            </label>
          </div>
        </section>

        {/* 2. Nature Soundscape (Real CC0 Field Recordings) */}
        <section className="rounded-xl border border-emerald-400/25 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] uppercase tracking-[0.18em] text-emerald-200/95 font-medium">
                Nature Soundscape
              </span>
              {loadingState?.nature && (
                <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-emerald-400/15 border border-emerald-300/40 text-emerald-100">
                  Loading...
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] text-slate-400">
                {ALIEN_NATURE_SOUNDS.find((n) => n.id === config.natureSound)?.vibe}
              </span>
              <button
                type="button"
                disabled={config.natureSound === 'off'}
                title={
                  config.natureSound === 'off'
                    ? 'Select a Nature Soundscape to preview'
                    : 'Preview Nature Soundscape'
                }
                onClick={() => onAudition('nature')}
                className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-emerald-300/45 text-emerald-200 hover:bg-emerald-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
              >
                Test
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Nature Soundscape">
            {ALIEN_NATURE_SOUNDS.map((n) => {
              const sel = config.natureSound === n.id;
              return (
                <button
                  key={n.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onUpdateConfig({ natureSound: n.id })}
                  className={pillBtnClass(sel, 'emerald')}
                >
                  {n.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Nature Breath Modulation">
              {[
                { id: false, label: 'Steady' },
                { id: true, label: 'Breath Tide' }
              ].map((opt) => {
                const sel = config.natureBreathSync === opt.id;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    aria-pressed={sel}
                    onClick={() => onUpdateConfig({ natureBreathSync: opt.id })}
                    className={pillBtnClass(sel, 'cyan')}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <label className="flex-1 min-w-[8.5rem] block">
              <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                <span>Level</span>
                <span className="font-mono text-emerald-200 tabular-nums">
                  {Math.round(config.natureVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={config.natureVolume}
                {...sliderHandlers}
                onChange={(e) => onUpdateConfig({ natureVolume: parseFloat(e.target.value) })}
                aria-label="Nature Soundscape Volume"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-emerald-300"
              />
            </label>
          </div>
        </section>

        {/* 3. Animal Companions (Real CC0 / Public Domain Wildlife Recordings) */}
        <section className="rounded-xl border border-cyan-400/25 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] uppercase tracking-[0.18em] text-cyan-200/95 font-medium">
                Animal Companions
              </span>
              {loadingState?.animal && (
                <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-cyan-400/15 border border-cyan-300/40 text-cyan-100">
                  Loading...
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] text-slate-400">
                {ALIEN_ANIMAL_SOUNDS.find((a) => a.id === config.animalSound)?.vibe}
              </span>
              <button
                type="button"
                disabled={config.animalSound === 'off'}
                title={
                  config.animalSound === 'off'
                    ? 'Select an Animal Companion to preview'
                    : 'Preview Animal Companion'
                }
                onClick={() => onAudition('animal')}
                className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-cyan-300/45 text-cyan-200 hover:bg-cyan-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
              >
                Test
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Animal Companions">
            {ALIEN_ANIMAL_SOUNDS.map((a) => {
              const sel = config.animalSound === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onUpdateConfig({ animalSound: a.id })}
                  className={pillBtnClass(sel, 'cyan')}
                >
                  {a.label}
                </button>
              );
            })}
          </div>

          <label className="block">
            <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
              <span>Animal Layer Volume</span>
              <span className="font-mono text-cyan-200 tabular-nums">
                {Math.round(config.animalVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={config.animalVolume}
              {...sliderHandlers}
              onChange={(e) => onUpdateConfig({ animalVolume: parseFloat(e.target.value) })}
              aria-label="Animal Companions Volume"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
            />
          </label>
        </section>

        {/* 4. Vocal Pitch & Polyvagal Humming Drone */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-[0.18em] text-amber-200/90 font-medium">
              Vocal Pitch &amp; Humming Drone
            </span>
            <button
              type="button"
              disabled={config.droneTimbre === 'off'}
              title={config.droneTimbre === 'off' ? 'Select a Drone timbre to preview' : 'Preview Humming Drone'}
              onClick={() => onAudition('drone')}
              className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
            >
              Test
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Voice Range Presets">
            {VOICE_RANGE_PRESETS.map((v) => {
              const sel = config.voiceRange === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onUpdateConfig({ voiceRange: v.id, rootPitchHz: v.pitchHz })}
                  className={pillBtnClass(sel, 'amber')}
                >
                  {v.label}
                </button>
              );
            })}
          </div>

          <label className="block">
            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-300 mb-0.5">
              <span>Musical Root Key (Unified Lattice)</span>
              <span className="font-mono text-amber-200 tabular-nums whitespace-nowrap">
                {formatPitchNoteLabel(config.rootPitchHz)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={MUSICAL_ROOT_LADDER.length - 1}
              step={1}
              value={getMusicalRootIndex(config.rootPitchHz)}
              {...sliderHandlers}
              onChange={(e) => {
                const idx = Math.max(
                  0,
                  Math.min(MUSICAL_ROOT_LADDER.length - 1, parseInt(e.target.value, 10) || 0)
                );
                const key = MUSICAL_ROOT_LADDER[idx];
                onUpdateConfig({ rootPitchHz: key.pitchHz, voiceRange: key.voicePreset ?? 'custom' });
              }}
              aria-label="Humming Root Pitch"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
            />
          </label>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Drone Sound Type">
            {DRONE_OPTIONS.map((opt) => {
              const sel = config.droneTimbre === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onUpdateConfig({ droneTimbre: opt.id })}
                  className={pillBtnClass(sel, 'amber')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'coherence_swell', label: 'Sync Swell' },
                  { id: 'steady', label: 'Steady Hum' }
                ] as { id: AlienDroneBehavior; label: string }[]
              ).map((b) => {
                const sel = config.droneBehavior === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={sel}
                    onClick={() => onUpdateConfig({ droneBehavior: b.id })}
                    className={pillBtnClass(sel, 'cyan')}
                  >
                    {b.label}
                  </button>
                );
              })}
            </div>

            <label className="flex-1 min-w-[8.5rem] block">
              <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                <span>Level</span>
                <span className="font-mono text-amber-200 tabular-nums">
                  {Math.round(config.droneVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={config.droneVolume}
                {...sliderHandlers}
                onChange={(e) => onUpdateConfig({ droneVolume: parseFloat(e.target.value) })}
                aria-label="Humming Drone Volume"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
              />
            </label>
          </div>
        </section>

        {/* 5. Golden Chord (Pure Perfect Fifth) & 1/f Fractal Music */}
        <section className="rounded-xl border border-amber-300/30 bg-slate-950/70 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-[0.18em] text-amber-200/95 font-medium">
              Golden Chord (3:2) &amp; 1/f Music
            </span>
            <button
              type="button"
              title="Preview Golden Chord voicing"
              onClick={() => onAudition('golden')}
              className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors whitespace-nowrap"
            >
              Test
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Golden Chord Voicing">
            {GOLDEN_CHORD_OPTIONS.map((opt) => {
              const sel = config.goldenChord === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onUpdateConfig({ goldenChord: opt.id })}
                  className={pillBtnClass(sel, 'amber')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <label className="block">
            <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
              <span>Golden Bloom (5th to Harmonics)</span>
              <span className="font-mono text-amber-200 tabular-nums">
                {Math.round(config.goldenBloom * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={config.goldenBloom}
              {...sliderHandlers}
              onChange={(e) => onUpdateConfig({ goldenBloom: parseFloat(e.target.value) })}
              aria-label="Golden Chord Bloom"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
            />
          </label>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Musical Scale">
            {MUSIC_SCALE_OPTIONS.map((s) => {
              const sel = config.musicScale === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onUpdateConfig({ musicScale: s.id })}
                  className={pillBtnClass(sel, 'cyan')}
                >
                  {s.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Generative Music Style">
            {(
              [
                { id: 'fractal', label: '1/f Fractal Music' },
                { id: 'minimal', label: 'Minimal Breath & Sync' }
              ] as { id: FractalMusicStyle; label: string }[]
            ).map((st) => {
              const sel = config.musicStyle === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onUpdateConfig({ musicStyle: st.id })}
                  className={pillBtnClass(sel, 'amber')}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* 6. Heart-Breath Sync Swell */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-[0.18em] text-amber-200/90 font-medium">
              Heart-Breath Sync Swell
            </span>
            <button
              type="button"
              disabled={config.syncTimbre === 'off'}
              title={config.syncTimbre === 'off' ? 'Select a Sync Swell timbre to preview' : 'Preview Heart-Breath Sync Swell'}
              onClick={() => onAudition('sync')}
              className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
            >
              Test
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Coherence Sync Indicator Sound">
            {SYNC_OPTIONS.map((opt) => {
              const sel = config.syncTimbre === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onUpdateConfig({ syncTimbre: opt.id })}
                  className={pillBtnClass(sel, 'amber')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <label className="block">
            <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
              <span>Sync Swell Volume</span>
              <span className="font-mono text-amber-200 tabular-nums">
                {Math.round(config.syncVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={config.syncVolume}
              {...sliderHandlers}
              onChange={(e) => onUpdateConfig({ syncVolume: parseFloat(e.target.value) })}
              aria-label="Coherence Sync Volume"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
            />
          </label>
        </section>

        {/* 7. Breath Turnarounds (Inhale Peak / Exhale Trough) */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-[0.18em] text-cyan-200/90 font-medium">
              Breath Turnarounds
            </span>
            <button
              type="button"
              disabled={config.turnaroundTimbre === 'off'}
              title={config.turnaroundTimbre === 'off' ? 'Select a Turnaround timbre to preview' : 'Preview Breath Turnaround Cue'}
              onClick={() => onAudition('turnaround')}
              className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-cyan-300/45 text-cyan-200 hover:bg-cyan-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
            >
              Test
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Breath Turnaround Indicator Sound">
            {TURNAROUND_OPTIONS.map((opt) => {
              const sel = config.turnaroundTimbre === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onUpdateConfig({ turnaroundTimbre: opt.id })}
                  className={pillBtnClass(sel, 'cyan')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <label className="block">
            <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
              <span>Turnaround Volume</span>
              <span className="font-mono text-cyan-200 tabular-nums">
                {Math.round(config.turnaroundVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={config.turnaroundVolume}
              {...sliderHandlers}
              onChange={(e) => onUpdateConfig({ turnaroundVolume: parseFloat(e.target.value) })}
              aria-label="Breath Turnaround Volume"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
            />
          </label>
        </section>

        {/* 8. Optional Heartbeat Pulse */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-[0.18em] text-slate-200/90 font-medium">
              Heartbeat Pulse
            </span>
            <button
              type="button"
              disabled={config.heartbeatTimbre === 'off'}
              title={config.heartbeatTimbre === 'off' ? 'Select a Heartbeat Pulse timbre to preview' : 'Preview Heartbeat Pulse'}
              onClick={() => onAudition('heartbeat')}
              className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-slate-500/55 text-slate-200 hover:border-cyan-300/50 hover:text-cyan-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-slate-500/55 disabled:hover:text-slate-200 whitespace-nowrap"
            >
              Test
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Heartbeat Pulse Sound">
            {HEARTBEAT_OPTIONS.map((opt) => {
              const sel = config.heartbeatTimbre === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onUpdateConfig({ heartbeatTimbre: opt.id })}
                  className={pillBtnClass(sel, 'amber')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <label className="block">
            <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
              <span>Pulse Volume</span>
              <span className="font-mono text-slate-200 tabular-nums">
                {Math.round(config.heartbeatVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={config.heartbeatVolume}
              {...sliderHandlers}
              onChange={(e) => onUpdateConfig({ heartbeatVolume: parseFloat(e.target.value) })}
              aria-label="Heartbeat Pulse Volume"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
            />
          </label>
        </section>
      </div>
    </div>
  );
};

export default AlienAudioMixerPopover;
