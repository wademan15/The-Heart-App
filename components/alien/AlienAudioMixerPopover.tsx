/**
 * Polyvagal Studio Audio Mixer Popover (Alien Mode)
 * Organized uniformly with clean categorized dropdown menus across all biofeedback and breath channels:
 *  - Breath Wave Model (Colored Noise + Nature Breath Tide + Off)
 *  - Vocal Pitch & Humming Drone (Synthesized & Vocal + Living Nature Coherence Swell + Off)
 *  - Golden Chord (3:2) & 1/f Music (Voicing + Scale + Bloom)
 *  - Heart-Breath Sync Swell (Harmonic Swells + Wildlife Sync Calls + Off)
 *  - Breath Turnarounds (Melodic & Acoustic + Wildlife Turnaround Cues + Off)
 *  - Optional Heartbeat Pulse
 */

import React from 'react';
import {
  ALIEN_NOISE_PROFILES,
  LIVING_DRONE_META,
  MUSICAL_ROOT_LADDER,
  NATURE_BREATH_META,
  VOICE_RANGE_PRESETS,
  WILDLIFE_SYNC_META,
  WILDLIFE_TURNAROUND_META,
  formatPitchNoteLabel,
  getMusicalRootIndex,
  type AlienAudioMixerConfig,
  type AlienDroneBehavior,
  type AlienDroneTimbre,
  type AlienHeartbeatTimbre,
  type AlienNoiseModel,
  type AlienSyncTimbre,
  type AlienTurnaroundTimbre,
  type AlienVoiceRangeId,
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
  onAudition: (channel: 'sync' | 'golden' | 'turnaround' | 'heartbeat' | 'drone') => void;
  onClose: () => void;
  onInteractStart: () => void;
  onInteractEnd: () => void;
}

const COLORED_NOISE_OPTIONS = ALIEN_NOISE_PROFILES.filter(
  (n) => n.id !== 'off' && !NATURE_BREATH_META.some((nat) => nat.id === n.id)
);

const DRONE_SYNTH_OPTIONS: { id: AlienDroneTimbre; label: string; vibe: string }[] = [
  { id: 'vocal_hum', label: 'Vocal Hum', vibe: 'Warm formant humming drone' },
  { id: 'cello_fifth', label: 'Cello 5th', vibe: 'Bowed warm fifth string drone' },
  { id: 'tanpura', label: 'Tanpura', vibe: 'Harmonic overtone bed' },
  { id: 'singing_bowl', label: 'Singing Bowl', vibe: 'Pure resonant bronze partials' }
];

const SYNC_SYNTH_OPTIONS: { id: AlienSyncTimbre; label: string }[] = [
  { id: 'cello_swell', label: 'Cello Swell' },
  { id: 'vocal_ooh', label: 'Vocal Ooh' },
  { id: 'tibetan_triad', label: 'Bowl Triad' },
  { id: 'quartz_bloom', label: 'Quartz Bloom' }
];

const TURNAROUND_SYNTH_OPTIONS: { id: AlienTurnaroundTimbre; label: string }[] = [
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

const selectClassName =
  'w-full rounded-lg border border-slate-700/70 bg-[#060d1f] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-300/65 hover:border-slate-500/80 transition-colors cursor-pointer';

const optGroupClass = 'bg-[#060d1f] text-slate-400';
const optionClass = 'bg-[#060d1f] text-slate-100';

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

  const selectHandlers = {
    onMouseDown: onInteractStart,
    onFocus: onInteractStart,
    onBlur: onInteractEnd
  };

  const breathVibe =
    ALIEN_NOISE_PROFILES.find((p) => p.id === config.noiseModel)?.vibe ?? 'Breath wave';
  const droneVibe =
    LIVING_DRONE_META.find((d) => d.id === config.droneTimbre)?.vibe ??
    DRONE_SYNTH_OPTIONS.find((d) => d.id === config.droneTimbre)?.vibe ??
    (config.droneTimbre === 'off' ? 'Silence drone' : '');

  return (
    <div
      className="w-[min(27.5rem,calc(100vw-1.5rem))] max-h-[min(80dvh,42rem)] flex flex-col rounded-2xl bg-[#040814]/[0.96] border border-amber-300/25 shadow-[0_0_48px_rgba(0,0,0,0.9)] text-slate-100"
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
      </div>

      {/* Scrollable Biofeedback Channels (Unified Clean Dropdowns) */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2.5 space-y-2.5">
        {/* 1. Breath Wave Model */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-[0.18em] text-cyan-200/90 font-medium">
                Breath Wave Model
              </span>
              {loadingState?.breath && (
                <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-cyan-400/15 border border-cyan-300/40 text-cyan-100">
                  Loading...
                </span>
              )}
            </div>
            <span className="text-[10px] text-slate-400">{breathVibe}</span>
          </div>

          <select
            aria-label="Breath Noise Model"
            value={config.noiseModel}
            {...selectHandlers}
            onChange={(e) => onUpdateConfig({ noiseModel: e.target.value as AlienNoiseModel })}
            className={selectClassName}
          >
            <optgroup label="Colored Noise" className={optGroupClass}>
              {COLORED_NOISE_OPTIONS.map((n) => (
                <option key={n.id} value={n.id} className={optionClass}>
                  {n.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Nature (Breath Tide)" className={optGroupClass}>
              {NATURE_BREATH_META.map((n) => (
                <option key={n.id} value={n.id} className={optionClass}>
                  {n.label}
                </option>
              ))}
            </optgroup>
            <option value="off" className={optionClass}>
              Off
            </option>
          </select>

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

        {/* 2. Vocal Pitch & Coherence Drone */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-[0.18em] text-amber-200/90 font-medium">
                Vocal Pitch &amp; Humming Drone
              </span>
              {loadingState?.drone && (
                <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-amber-400/15 border border-amber-300/40 text-amber-100">
                  Loading...
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={config.droneTimbre === 'off'}
              title={config.droneTimbre === 'off' ? 'Select a Drone timbre to preview' : 'Preview Coherence Drone'}
              onClick={() => onAudition('drone')}
              className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
            >
              Test
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block">
              <div className="text-[10px] text-slate-300 mb-0.5">Sound</div>
              <select
                aria-label="Drone Sound Type"
                value={config.droneTimbre}
                {...selectHandlers}
                onChange={(e) => onUpdateConfig({ droneTimbre: e.target.value as AlienDroneTimbre })}
                className={selectClassName}
              >
                <optgroup label="Synthesized &amp; Vocal" className={optGroupClass}>
                  {DRONE_SYNTH_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Living Nature (Coherence Swell)" className={optGroupClass}>
                  {LIVING_DRONE_META.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <option value="off" className={optionClass}>
                  Off
                </option>
              </select>
            </label>

            <label className="block">
              <div className="text-[10px] text-slate-300 mb-0.5">Voice Range</div>
              <select
                aria-label="Voice Range Presets"
                value={config.voiceRange}
                {...selectHandlers}
                onChange={(e) => {
                  const id = e.target.value as AlienVoiceRangeId;
                  const preset = VOICE_RANGE_PRESETS.find((v) => v.id === id);
                  if (preset) {
                    onUpdateConfig({ voiceRange: preset.id, rootPitchHz: preset.pitchHz });
                  }
                }}
                className={selectClassName}
              >
                {VOICE_RANGE_PRESETS.map((v) => (
                  <option key={v.id} value={v.id} className={optionClass}>
                    {v.label} ({v.note} · {v.pitchHz} Hz)
                  </option>
                ))}
                {config.voiceRange === 'custom' && (
                  <option value="custom" className={optionClass}>
                    Custom ({formatPitchNoteLabel(config.rootPitchHz)})
                  </option>
                )}
              </select>
            </label>
          </div>

          {droneVibe && <div className="text-[10px] text-slate-400">{droneVibe}</div>}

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

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Drone Behavior">
              {(
                [
                  { id: 'coherence_swell', label: 'Sync Swell' },
                  { id: 'steady', label: 'Steady' }
                ] as { id: AlienDroneBehavior; label: string }[]
              ).map((b) => {
                const sel = config.droneBehavior === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={sel}
                    onClick={() => onUpdateConfig({ droneBehavior: b.id })}
                    className={`px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-[0.06em] border transition-colors whitespace-nowrap ${
                      sel
                        ? 'bg-cyan-400/20 border-cyan-300/60 text-cyan-100'
                        : 'border-slate-700/55 bg-slate-900/55 text-slate-300/90 hover:border-cyan-400/45'
                    }`}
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

        {/* 3. Golden Chord (Pure Perfect Fifth) & 1/f Fractal Music */}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block">
              <div className="text-[10px] text-slate-300 mb-0.5">Chord Voicing</div>
              <select
                aria-label="Golden Chord Voicing"
                value={config.goldenChord}
                {...selectHandlers}
                onChange={(e) => onUpdateConfig({ goldenChord: e.target.value as GoldenChordVoicing })}
                className={selectClassName}
              >
                {GOLDEN_CHORD_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className={optionClass}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <div className="text-[10px] text-slate-300 mb-0.5">Musical Scale</div>
              <select
                aria-label="Musical Scale"
                value={config.musicScale}
                {...selectHandlers}
                onChange={(e) => onUpdateConfig({ musicScale: e.target.value as FractalMusicScale })}
                className={selectClassName}
              >
                {MUSIC_SCALE_OPTIONS.map((s) => (
                  <option key={s.id} value={s.id} className={optionClass}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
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
                  className={`px-2.5 py-1 rounded-lg text-[10px] uppercase tracking-[0.06em] border transition-colors whitespace-nowrap ${
                    sel
                      ? 'bg-amber-400/20 border-amber-300/65 text-amber-100'
                      : 'border-slate-700/55 bg-slate-900/55 text-slate-300/90 hover:border-amber-300/45'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. Heart-Breath Sync Swell */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-[0.18em] text-amber-200/90 font-medium">
                Heart-Breath Sync Swell
              </span>
              {loadingState?.sync && (
                <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-amber-400/15 border border-amber-300/40 text-amber-100">
                  Loading...
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={config.syncTimbre === 'off'}
              title={config.syncTimbre === 'off' ? 'Select a Sync Swell sound to preview' : 'Preview Heart-Breath Sync Swell'}
              onClick={() => onAudition('sync')}
              className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
            >
              Test
            </button>
          </div>

          <select
            aria-label="Coherence Sync Indicator Sound"
            value={config.syncTimbre}
            {...selectHandlers}
            onChange={(e) => onUpdateConfig({ syncTimbre: e.target.value as AlienSyncTimbre })}
            className={selectClassName}
          >
            <optgroup label="Harmonic Swells" className={optGroupClass}>
              {SYNC_SYNTH_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className={optionClass}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Wildlife Calls (On Coherence Lock)" className={optGroupClass}>
              {WILDLIFE_SYNC_META.map((opt) => (
                <option key={opt.id} value={opt.id} className={optionClass}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
            <option value="off" className={optionClass}>
              Off
            </option>
          </select>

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

        {/* 5. Breath Turnarounds (Inhale Peak / Exhale Trough) */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-[0.18em] text-cyan-200/90 font-medium">
                Breath Turnarounds
              </span>
              {loadingState?.turnaround && (
                <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-cyan-400/15 border border-cyan-300/40 text-cyan-100">
                  Loading...
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={config.turnaroundTimbre === 'off'}
              title={config.turnaroundTimbre === 'off' ? 'Select a Turnaround sound to preview' : 'Preview Breath Turnaround Cue'}
              onClick={() => onAudition('turnaround')}
              className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-cyan-300/45 text-cyan-200 hover:bg-cyan-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
            >
              Test
            </button>
          </div>

          <select
            aria-label="Breath Turnaround Indicator Sound"
            value={config.turnaroundTimbre}
            {...selectHandlers}
            onChange={(e) =>
              onUpdateConfig({ turnaroundTimbre: e.target.value as AlienTurnaroundTimbre })
            }
            className={selectClassName}
          >
            <optgroup label="Melodic &amp; Acoustic" className={optGroupClass}>
              {TURNAROUND_SYNTH_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className={optionClass}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Wildlife Cues (On Breath Turn)" className={optGroupClass}>
              {WILDLIFE_TURNAROUND_META.map((opt) => (
                <option key={opt.id} value={opt.id} className={optionClass}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
            <option value="off" className={optionClass}>
              Off
            </option>
          </select>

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

        {/* 6. Optional Heartbeat Pulse */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-[0.18em] text-slate-200/90 font-medium">
              Heartbeat Pulse
            </span>
            <button
              type="button"
              disabled={config.heartbeatTimbre === 'off'}
              title={config.heartbeatTimbre === 'off' ? 'Select a Heartbeat Pulse sound to preview' : 'Preview Heartbeat Pulse'}
              onClick={() => onAudition('heartbeat')}
              className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-slate-500/55 text-slate-200 hover:border-cyan-300/50 hover:text-cyan-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-slate-500/55 disabled:hover:text-slate-200 whitespace-nowrap"
            >
              Test
            </button>
          </div>

          <select
            aria-label="Heartbeat Pulse Sound"
            value={config.heartbeatTimbre}
            {...selectHandlers}
            onChange={(e) => onUpdateConfig({ heartbeatTimbre: e.target.value as AlienHeartbeatTimbre })}
            className={selectClassName}
          >
            {HEARTBEAT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className={optionClass}>
                {opt.label}
              </option>
            ))}
          </select>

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
