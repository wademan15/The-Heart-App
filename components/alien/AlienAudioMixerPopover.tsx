/**
 * Sound Mixer Popover (Audio Biofeedback Controls)
 * Progressive-disclosure biofeedback mixer organized with plain-English trigger labels,
 * categorized <select> dropdowns, and (i) info disclosures explaining every channel:
 *  - Breath Sound (Soft Noise + Nature + Off)
 *  - Breath Turnarounds (Musical Cues + Wildlife Calls + Off)
 *  - Coherence Bed (Musical & Vocal + Living Nature + Off)
 *  - Sync Chime (Musical Swells + Wildlife Calls + Off)
 *  - Heartbeat Pulse (Optional Beat Cues)
 *  - Harmonic Tuning (Chords, Scale, Richness & Melody)
 */

import React, { useState } from 'react';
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

type MixerChannelId = 'breath' | 'turnaround' | 'drone' | 'sync' | 'heartbeat' | 'tuning';

interface ChannelGuide {
  when: string;
  meaning: string;
  controls: string;
}

const CHANNEL_GUIDES: Record<MixerChannelId, ChannelGuide> = {
  breath: {
    when: 'Plays continuously whenever audio is on — lifting in brightness and volume as you inhale, and softening as you exhale.',
    meaning: 'Acts as an eyes-closed breathing guide so you feel the pace of every inhale and exhale without looking at the screen.',
    controls: 'Pick Soft Noise or a Nature recording. Level sets loudness, Warmth shapes filter softness, and Swell controls how deeply it fades between inhale and exhale.'
  },
  turnaround: {
    when: 'Triggers once at the top of your inhale (slightly brighter) and once at the bottom of your exhale (slightly warmer).',
    meaning: 'Signals the gentle pause and turn between inhale and exhale. Wildlife options cycle through a varied pool of distinct calls so you never hear the exact same clip repeat.',
    controls: 'Pick a Musical Cue or Wildlife Call, set Volume, or tap Test to preview successive calls.'
  },
  drone: {
    when: 'In Swells on Sync mode, rises smoothly in volume whenever heart rhythm locks with breath and recedes when rhythm scatters. Always On holds a gentle floor.',
    meaning: 'Lets you hear sustained heart-breath coherence as a steady, calming backdrop — warm fullness means you are in the sweet spot.',
    controls: 'Pick a vocal/instrumental tone or a long-form Nature bed. Voice Range and Root Note tune musical drones so you can comfortably hum along.'
  },
  sync: {
    when: 'Plays when your heart rate locks into rhythm with your breathing, and repeats softly every ~8.5 seconds while you remain synced.',
    meaning: 'Audible confirmation that your heart and breath just synchronized — you immediately know by ear when you enter resonance.',
    controls: 'Select a harmonic musical swell or a varied wildlife chorus, and adjust Sync Chime volume.'
  },
  heartbeat: {
    when: 'Fires softly in real time on each heartbeat from your connected pulse sensor or preview simulation.',
    meaning: 'Lets you hear natural heart rate variability: beats naturally speed slightly on inhale and relax on exhale. Off by default to keep the mix spacious.',
    controls: 'Choose a subtle acoustic pulse timbre or leave Off for quiet sessions.'
  },
  tuning: {
    when: 'Shapes the chords, scale, and evolving notes used by Coherence Bed, Sync Chime, Breath Turnarounds, and ambient chimes.',
    meaning: 'As steadiness increases, intervals bloom naturally from simple grounding fifths into warmer harmonic extensions without altering the composition rules.',
    controls: 'Adjust Chord Feel, Musical Scale, Harmonic Richness, or switch between Evolving Melody and Simple Chimes.'
  }
};

const COLORED_NOISE_OPTIONS = ALIEN_NOISE_PROFILES.filter(
  (n) => n.id !== 'off' && !NATURE_BREATH_META.some((nat) => nat.id === n.id)
);

const DRONE_SYNTH_OPTIONS: { id: AlienDroneTimbre; label: string; vibe: string }[] = [
  { id: 'vocal_hum', label: 'Vocal Hum', vibe: 'Warm humming voice rises with sync' },
  { id: 'cello_fifth', label: 'Cello 5th', vibe: 'Low bowed fifth string rises with sync' },
  { id: 'tanpura', label: 'Tanpura', vibe: 'Open overtone bed swells with sync' },
  { id: 'singing_bowl', label: 'Singing Bowl', vibe: 'Soft bronze resonance rises with sync' }
];

const SYNC_SYNTH_OPTIONS: { id: AlienSyncTimbre; label: string }[] = [
  { id: 'cello_swell', label: 'Cello Swell' },
  { id: 'vocal_ooh', label: 'Vocal Choir' },
  { id: 'tibetan_triad', label: 'Bowl Chord' },
  { id: 'quartz_bloom', label: 'Crystal Bloom' }
];

const TURNAROUND_SYNTH_OPTIONS: { id: AlienTurnaroundTimbre; label: string }[] = [
  { id: 'prosody_glide', label: 'Warm Glide' },
  { id: 'tibetan_bowl', label: 'Tibetan Bowl' },
  { id: 'temple_gong', label: 'Temple Gong' },
  { id: 'felt_chord', label: 'Felt Chord' },
  { id: 'breath_swell', label: 'Air Chime' }
];

const HEARTBEAT_OPTIONS: { id: AlienHeartbeatTimbre; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'stethoscope', label: 'Lub-Dub' },
  { id: 'sub_pulse', label: 'Deep Sub' },
  { id: 'wood_tap', label: 'Wood Tap' },
  { id: 'felt_tap', label: 'Felt Tap' }
];

const GOLDEN_CHORD_OPTIONS: { id: GoldenChordVoicing; label: string }[] = [
  { id: 'open_fifth', label: 'Open Fifth' },
  { id: 'golden_69', label: 'Warm 6/9' },
  { id: 'lydian_alien', label: 'Dreamy Lydian' },
  { id: 'chapel_81', label: 'Pure Chapel' }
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

const InfoDisclosureCard: React.FC<{ guide: ChannelGuide }> = ({ guide }) => (
  <div className="rounded-lg border border-cyan-300/25 bg-[#060d1b] p-2.5 text-[11px] leading-relaxed text-slate-200 space-y-1.5">
    <p>
      <span className="text-cyan-200 font-medium">When it plays: </span>
      {guide.when}
    </p>
    <p>
      <span className="text-amber-200 font-medium">What it tells you: </span>
      {guide.meaning}
    </p>
    <p className="text-slate-400">
      <span className="text-slate-200 font-medium">Controls: </span>
      {guide.controls}
    </p>
  </div>
);

interface InfoToggleButtonProps {
  channelId: MixerChannelId;
  channelTitle: string;
  open: boolean;
  onToggle: (id: MixerChannelId) => void;
}

const InfoToggleButton: React.FC<InfoToggleButtonProps> = ({
  channelId,
  channelTitle,
  open,
  onToggle
}) => (
  <button
    type="button"
    onClick={() => onToggle(channelId)}
    aria-expanded={open}
    aria-label={`About ${channelTitle}`}
    title={`When does ${channelTitle} play?`}
    className={`w-5 h-5 inline-flex items-center justify-center rounded-full border text-[11px] font-serif italic transition-colors shrink-0 ${
      open
        ? 'bg-cyan-400/20 border-cyan-300/65 text-cyan-100'
        : 'border-slate-600/70 bg-slate-900/70 text-slate-300 hover:border-cyan-300/55 hover:text-cyan-100'
    }`}
  >
    i
  </button>
);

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
  const [openInfoId, setOpenInfoId] = useState<MixerChannelId | null>(null);

  const toggleInfo = (id: MixerChannelId) => {
    onInteractStart();
    setOpenInfoId((prev) => (prev === id ? null : id));
  };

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

  const breathNote =
    config.noiseModel === 'off'
      ? 'Muted — breath audio is turned off'
      : NATURE_BREATH_META.find((p) => p.id === config.noiseModel)?.vibe ??
        'Rises as you inhale and softens as you exhale';

  const droneNote =
    config.droneTimbre === 'off'
      ? 'Muted — background sync bed is turned off'
      : LIVING_DRONE_META.find((d) => d.id === config.droneTimbre)?.vibe ??
        DRONE_SYNTH_OPTIONS.find((d) => d.id === config.droneTimbre)?.vibe ??
        'Swells louder as your heart and breath fall into rhythm';

  const syncNote =
    config.syncTimbre === 'off'
      ? 'Muted — no alert sound plays on heart-breath lock'
      : WILDLIFE_SYNC_META.find((s) => s.id === config.syncTimbre)?.vibe ??
        'Plays when your heart rate locks into rhythm with your breathing';

  const turnaroundNote =
    config.turnaroundTimbre === 'off'
      ? 'Muted — no marker plays at breath turns'
      : WILDLIFE_TURNAROUND_META.find((t) => t.id === config.turnaroundTimbre)?.vibe ??
        'Plays gently at the top of your inhale and bottom of your exhale';

  return (
    <div
      className="w-[min(27.5rem,calc(100vw-1.5rem))] max-h-[min(80dvh,44rem)] flex flex-col rounded-2xl bg-[#040814]/[0.97] border border-amber-300/25 shadow-[0_0_48px_rgba(0,0,0,0.92)] text-slate-100"
      role="dialog"
      aria-label="Sound Mixer"
    >
      {/* Header + Master & Room Reverb */}
      <div className="px-4 pt-3 pb-2.5 border-b border-slate-700/45 shrink-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[9px] uppercase tracking-[0.2em] text-cyan-300/85 font-light">
              Audio Biofeedback
            </div>
            <div className="text-xs font-light tracking-wide text-amber-100">
              Sound Mixer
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
              title="Reset Sound Mixer to Recommended Defaults"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded-full text-[9px] uppercase tracking-[0.14em] border border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-100 transition-colors whitespace-nowrap"
              aria-label="Close Sound Mixer"
            >
              Close
            </button>
          </div>
        </div>

        <p className="text-[11px] leading-snug text-slate-400 font-light">
          Every sound below responds live to your breath or heart rhythm. Tap any{' '}
          <span className="font-serif italic text-cyan-200">i</span> button to see when it plays and what it tells you.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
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
              <span>Room Reverb</span>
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
              aria-label="Room Reverb"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
            />
          </label>
        </div>
      </div>

      {/* Scrollable Biofeedback Channels */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2.5 space-y-2.5">
        {/* 1. Breath Sound */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase tracking-[0.14em] text-cyan-200 font-medium">
                  Breath Sound
                </span>
                {loadingState?.breath && (
                  <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-cyan-400/15 border border-cyan-300/40 text-cyan-100">
                    Loading...
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{breathNote}</p>
            </div>
            <InfoToggleButton
              channelId="breath"
              channelTitle="Breath Sound"
              open={openInfoId === 'breath'}
              onToggle={toggleInfo}
            />
          </div>

          {openInfoId === 'breath' && <InfoDisclosureCard guide={CHANNEL_GUIDES.breath} />}

          <select
            aria-label="Breath Sound"
            value={config.noiseModel}
            {...selectHandlers}
            onChange={(e) => onUpdateConfig({ noiseModel: e.target.value as AlienNoiseModel })}
            className={selectClassName}
          >
            <optgroup label="Soft Noise" className={optGroupClass}>
              {COLORED_NOISE_OPTIONS.map((n) => (
                <option key={n.id} value={n.id} className={optionClass}>
                  {n.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Nature" className={optGroupClass}>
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
                aria-label="Breath Sound Level"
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
                aria-label="Breath Sound Warmth"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
              />
            </label>

            <label className="block">
              <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                <span>Swell</span>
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
                aria-label="Breath Sound Swell"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
              />
            </label>
          </div>
        </section>

        {/* 2. Breath Turnarounds */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase tracking-[0.14em] text-cyan-200 font-medium">
                  Breath Turnarounds
                </span>
                {loadingState?.turnaround && (
                  <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-cyan-400/15 border border-cyan-300/40 text-cyan-100">
                    Loading...
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{turnaroundNote}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <InfoToggleButton
                channelId="turnaround"
                channelTitle="Breath Turnarounds"
                open={openInfoId === 'turnaround'}
                onToggle={toggleInfo}
              />
              <button
                type="button"
                disabled={config.turnaroundTimbre === 'off'}
                title={config.turnaroundTimbre === 'off' ? 'Choose a turnaround sound to preview' : 'Preview next breath turnaround cue'}
                onClick={() => onAudition('turnaround')}
                className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-cyan-300/45 text-cyan-200 hover:bg-cyan-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
              >
                Test
              </button>
            </div>
          </div>

          {openInfoId === 'turnaround' && <InfoDisclosureCard guide={CHANNEL_GUIDES.turnaround} />}

          <select
            aria-label="Breath Turnarounds Sound"
            value={config.turnaroundTimbre}
            {...selectHandlers}
            onChange={(e) =>
              onUpdateConfig({ turnaroundTimbre: e.target.value as AlienTurnaroundTimbre })
            }
            className={selectClassName}
          >
            <optgroup label="Musical Cues" className={optGroupClass}>
              {TURNAROUND_SYNTH_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className={optionClass}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Wildlife Calls (On Breath Turn)" className={optGroupClass}>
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
              <span>Volume</span>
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
              aria-label="Breath Turnarounds Volume"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-cyan-300"
            />
          </label>
        </section>

        {/* 3. Coherence Bed */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                  Coherence Bed
                </span>
                {loadingState?.drone && (
                  <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-amber-400/15 border border-amber-300/40 text-amber-100">
                    Loading...
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{droneNote}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <InfoToggleButton
                channelId="drone"
                channelTitle="Coherence Bed"
                open={openInfoId === 'drone'}
                onToggle={toggleInfo}
              />
              <button
                type="button"
                disabled={config.droneTimbre === 'off'}
                title={config.droneTimbre === 'off' ? 'Select a Coherence Bed sound to preview' : 'Preview Coherence Bed'}
                onClick={() => onAudition('drone')}
                className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
              >
                Test
              </button>
            </div>
          </div>

          {openInfoId === 'drone' && <InfoDisclosureCard guide={CHANNEL_GUIDES.drone} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block">
              <div className="text-[10px] text-slate-300 mb-0.5">Sound</div>
              <select
                aria-label="Coherence Bed Sound"
                value={config.droneTimbre}
                {...selectHandlers}
                onChange={(e) => onUpdateConfig({ droneTimbre: e.target.value as AlienDroneTimbre })}
                className={selectClassName}
              >
                <optgroup label="Musical Tones" className={optGroupClass}>
                  {DRONE_SYNTH_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Living Nature" className={optGroupClass}>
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
                aria-label="Voice Range"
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

          <label className="block">
            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-300 mb-0.5">
              <span>Musical Key</span>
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
              aria-label="Musical Key"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
            />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Coherence Bed Behavior">
              {(
                [
                  { id: 'coherence_swell', label: 'Swells on Sync' },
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
                aria-label="Coherence Bed Level"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
              />
            </label>
          </div>
        </section>

        {/* 4. Sync Chime */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                  Sync Chime
                </span>
                {loadingState?.sync && (
                  <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.1em] bg-amber-400/15 border border-amber-300/40 text-amber-100">
                    Loading...
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{syncNote}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <InfoToggleButton
                channelId="sync"
                channelTitle="Sync Chime"
                open={openInfoId === 'sync'}
                onToggle={toggleInfo}
              />
              <button
                type="button"
                disabled={config.syncTimbre === 'off'}
                title={config.syncTimbre === 'off' ? 'Select a Sync Chime sound to preview' : 'Preview Sync Chime'}
                onClick={() => onAudition('sync')}
                className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
              >
                Test
              </button>
            </div>
          </div>

          {openInfoId === 'sync' && <InfoDisclosureCard guide={CHANNEL_GUIDES.sync} />}

          <select
            aria-label="Sync Chime Sound"
            value={config.syncTimbre}
            {...selectHandlers}
            onChange={(e) => onUpdateConfig({ syncTimbre: e.target.value as AlienSyncTimbre })}
            className={selectClassName}
          >
            <optgroup label="Musical Swells" className={optGroupClass}>
              {SYNC_SYNTH_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className={optionClass}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Wildlife Calls (On Sync Lock)" className={optGroupClass}>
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
              <span>Volume</span>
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
              aria-label="Sync Chime Volume"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
            />
          </label>
        </section>

        {/* 5. Heartbeat Pulse */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] uppercase tracking-[0.14em] text-slate-200 font-medium">
                Heartbeat Pulse
              </span>
              <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                {config.heartbeatTimbre === 'off'
                  ? 'Off — optional soft click or thump on each heartbeat'
                  : 'Plays softly in real time on each detected heartbeat'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <InfoToggleButton
                channelId="heartbeat"
                channelTitle="Heartbeat Pulse"
                open={openInfoId === 'heartbeat'}
                onToggle={toggleInfo}
              />
              <button
                type="button"
                disabled={config.heartbeatTimbre === 'off'}
                title={config.heartbeatTimbre === 'off' ? 'Select a Heartbeat Pulse sound to preview' : 'Preview Heartbeat Pulse'}
                onClick={() => onAudition('heartbeat')}
                className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-slate-500/55 text-slate-200 hover:border-cyan-300/50 hover:text-cyan-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
              >
                Test
              </button>
            </div>
          </div>

          {openInfoId === 'heartbeat' && <InfoDisclosureCard guide={CHANNEL_GUIDES.heartbeat} />}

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
              <span>Volume</span>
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

        {/* 6. Harmonic Tuning */}
        <section className="rounded-xl border border-amber-300/30 bg-slate-950/70 p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                Harmonic Tuning
              </span>
              <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                Tunes the chords, scale, and melody used by all musical sounds above.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <InfoToggleButton
                channelId="tuning"
                channelTitle="Harmonic Tuning"
                open={openInfoId === 'tuning'}
                onToggle={toggleInfo}
              />
              <button
                type="button"
                title="Preview Harmonic Tuning chord"
                onClick={() => onAudition('golden')}
                className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors whitespace-nowrap"
              >
                Test
              </button>
            </div>
          </div>

          {openInfoId === 'tuning' && <InfoDisclosureCard guide={CHANNEL_GUIDES.tuning} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block">
              <div className="text-[10px] text-slate-300 mb-0.5">Chord Style</div>
              <select
                aria-label="Chord Style"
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
              <div className="text-[10px] text-slate-300 mb-0.5">Scale</div>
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
              <span>Harmonic Richness</span>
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
              aria-label="Harmonic Richness"
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
            />
          </label>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Melody Style">
            {(
              [
                { id: 'fractal', label: 'Evolving Melody' },
                { id: 'minimal', label: 'Simple Chimes' }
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
      </div>
    </div>
  );
};

export default AlienAudioMixerPopover;
