/**
 * Sound Mixer Popover (Progressive-Disclosure Audio Biofeedback Studio)
 *  - 4 One-Tap Starting Mixes (Instruments, Lake & Forest, Ocean & Whales, Breath Only)
 *  - Zero-re-render 12.5 Hz live channel activity meters/dots showing what sound is playing & why
 *  - 4 Core Biofeedback Channels (Breath Sound, Breath Turnarounds, Sync Background, Sync Chime)
 *  - 2 Compact Collapsible Drawers (Heartbeat Pulse, Musical Tuning) + inline (i) disclosures
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ALIEN_NOISE_PROFILES,
  LIVING_DRONE_META,
  MUSICAL_ROOT_LADDER,
  NATURE_BREATH_META,
  VOICE_RANGE_PRESETS,
  WILDLIFE_SYNC_META,
  WILDLIFE_TURNAROUND_META,
  alienAudioEngine,
  detectVoiceRangePreset,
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
  type AmbientBassLoopId,
  type AmbientMelodyLoopId,
  type AmbientPadLoopId,
  type AmbientTextureLoopId,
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
  onAudition: (channel: 'sync' | 'golden' | 'turnaround' | 'heartbeat' | 'drone' | 'ambient') => void;
  onClose: () => void;
  onInteractStart: () => void;
  onInteractEnd: () => void;
}

type MixerChannelId = 'ambient' | 'breath' | 'turnaround' | 'drone' | 'sync' | 'heartbeat' | 'tuning';

interface ChannelGuide {
  when: string;
  meaning: string;
  controls: string;
}

const CHANNEL_GUIDES: Record<MixerChannelId, ChannelGuide> = {
  ambient: {
    when: 'Plays continuous 4-bar procedural music loops locked to one shared bar clock whenever Ambient Music is turned On.',
    meaning: 'Shifts organically from floating psychedelic jazz when your heart rhythm scatters into luminous, resolving ambient harmony when heart and breath lock.',
    controls: 'Mix and match Chords, Bass, Melody, and Space & Feel loops independently, or tap New Groove for a fresh harmonic progression.'
  },
  breath: {
    when: 'Plays continuously whenever audio is on — lifting as you inhale and softening as you exhale.',
    meaning: 'Acts as an eyes-closed breathing pacer so you hear the rise and fall of every breath.',
    controls: 'Pick Soft Noise or Nature. Level sets loudness, Warmth shapes filter softness, and Swell adjusts inhale-to-exhale contrast.'
  },
  turnaround: {
    when: 'Musical cues trigger softly at both breath peaks and exhale bottoms. Wildlife calls play calmly once per full breath cycle (on exhale turn).',
    meaning: 'Marks the natural pause between inhale and exhale. Wildlife choices pull from 12-16 unique calls so no single clip repeats.',
    controls: 'Pick a Musical Cue or Wildlife Call, adjust Volume, or tap Test to preview calls.'
  },
  drone: {
    when: 'In Swells on Sync mode, rises smoothly whenever heart rate syncs with breath and fades quietly back when rhythm scatters. Always On holds a gentle floor.',
    meaning: 'Lets you feel sustained heart-breath coherence as a steady, calming backdrop.',
    controls: 'Pick a musical tone or a long-form living nature bed. Musical drone pitch can be tuned below inside Musical Tuning.'
  },
  sync: {
    when: 'Plays when heart rate locks into rhythm with breathing, and echoes softly roughly every 8.5 seconds while synced.',
    meaning: 'Clear audible confirmation that your heart and breath entered resonance.',
    controls: 'Pick a harmonic swell or a non-repeating wildlife call, and set Sync Chime volume.'
  },
  heartbeat: {
    when: 'Fires softly in real time on every heartbeat detected from your sensor or demo rhythm.',
    meaning: 'Lets you hear respiratory sinus arrhythmia — your pulse subtly speeds up on inhale and relaxes on exhale.',
    controls: 'Off by default for a clean mix. Pick Lub-Dub, Deep Sub, Wood Tap, or Felt Tap to enable.'
  },
  tuning: {
    when: 'Shapes the voice range, key, chords, scale, and evolving melody shared by all musical options above.',
    meaning: 'As rhythm settles, chords unfold naturally from pure grounding fifths into richer intervals.',
    controls: 'Adjust Voice Range, Musical Key, Chord Style, Scale, Harmonic Richness, or Melody Style, and tap Test anytime.'
  }
};

interface QuickMixPreset {
  id: string;
  label: string;
  patch: Partial<AlienAudioMixerConfig>;
}

const QUICK_MIX_PRESETS: readonly QuickMixPreset[] = [
  {
    id: 'cosmic_jazz',
    label: 'Cosmic Jazz',
    patch: {
      ambientMusicEnabled: true,
      ambientPadLoop: 'warm_pad',
      ambientBassLoop: 'moving_bass',
      ambientMelodyLoop: 'electric_piano',
      ambientTextureLoop: 'cosmic_echo',
      ambientMusicVolume: 0.74,
      noiseModel: 'brown',
      breathVolume: 0.34,
      breathBrightness: 0.38,
      turnaroundTimbre: 'breath_swell',
      turnaroundVolume: 0.32,
      droneTimbre: 'off',
      syncTimbre: 'cello_swell',
      syncVolume: 0.42,
      reverbMix: 0.56,
      heartbeatTimbre: 'off'
    }
  },
  {
    id: 'temple_resonance',
    label: 'Temple Resonance',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'brown',
      breathVolume: 0.46,
      breathBrightness: 0.40,
      turnaroundTimbre: 'tibetan_bowl',
      turnaroundVolume: 0.42,
      droneTimbre: 'vocal_hum',
      droneVolume: 0.50,
      syncTimbre: 'tibetan_triad',
      syncVolume: 0.50,
      reverbMix: 0.68,
      heartbeatTimbre: 'off'
    }
  },
  {
    id: 'summer_garden',
    label: 'Summer Garden',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'summer_canopy',
      breathVolume: 0.52,
      breathBrightness: 0.50,
      turnaroundTimbre: 'blackbird_cue',
      turnaroundVolume: 0.38,
      droneTimbre: 'summer_garden',
      droneVolume: 0.50,
      syncTimbre: 'vocal_ooh',
      syncVolume: 0.38,
      reverbMix: 0.48,
      heartbeatTimbre: 'off'
    }
  },
  {
    id: 'woodland_stream',
    label: 'Woodland Stream',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'woodland_trickle',
      breathVolume: 0.56,
      breathBrightness: 0.50,
      turnaroundTimbre: 'breath_swell',
      turnaroundVolume: 0.32,
      droneTimbre: 'stream_birds',
      droneVolume: 0.48,
      syncTimbre: 'blackbird_song',
      syncVolume: 0.44,
      reverbMix: 0.48,
      heartbeatTimbre: 'off'
    }
  },
  {
    id: 'deep_ocean',
    label: 'Deep Ocean',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'calm_cove',
      breathVolume: 0.62,
      breathBrightness: 0.46,
      turnaroundTimbre: 'breath_swell',
      turnaroundVolume: 0.30,
      droneTimbre: 'singing_bowl',
      droneVolume: 0.28,
      syncTimbre: 'whale_song',
      syncVolume: 0.54,
      reverbMix: 0.68,
      heartbeatTimbre: 'off'
    }
  },
  {
    id: 'twilight_lake',
    label: 'Twilight Lake',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'lake_shore',
      breathVolume: 0.56,
      breathBrightness: 0.48,
      turnaroundTimbre: 'loon_turn',
      turnaroundVolume: 0.38,
      droneTimbre: 'night_crickets',
      droneVolume: 0.38,
      syncTimbre: 'owl_hoot',
      syncVolume: 0.44,
      reverbMix: 0.58,
      heartbeatTimbre: 'off'
    }
  },
  {
    id: 'cozy_hearth',
    label: 'Cozy Hearth',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'crackling_hearth',
      breathVolume: 0.58,
      breathBrightness: 0.44,
      turnaroundTimbre: 'felt_chord',
      turnaroundVolume: 0.36,
      droneTimbre: 'cat_purr',
      droneVolume: 0.50,
      syncTimbre: 'cello_swell',
      syncVolume: 0.40,
      reverbMix: 0.34,
      heartbeatTimbre: 'off'
    }
  },
  {
    id: 'breath_only',
    label: 'Breath Only',
    patch: {
      ambientMusicEnabled: false,
      noiseModel: 'garden_rain',
      breathVolume: 0.60,
      breathBrightness: 0.46,
      turnaroundTimbre: 'breath_swell',
      turnaroundVolume: 0.32,
      droneTimbre: 'off',
      syncTimbre: 'off',
      reverbMix: 0.38,
      heartbeatTimbre: 'off'
    }
  }
];

const AMBIENT_PAD_OPTIONS: { id: AmbientPadLoopId; label: string }[] = [
  { id: 'warm_pad', label: 'Warm Pad' },
  { id: 'tape_strings', label: 'Tape Strings' },
  { id: 'rhodes_cloud', label: 'Rhodes Cloud' },
  { id: 'off', label: 'Off' }
];

const AMBIENT_BASS_OPTIONS: { id: AmbientBassLoopId; label: string }[] = [
  { id: 'moving_bass', label: 'Moving Bass' },
  { id: 'upright_jazz', label: 'Upright Jazz' },
  { id: 'sub_pulse', label: 'Deep Pulse' },
  { id: 'off', label: 'Off' }
];

const AMBIENT_MELODY_OPTIONS: { id: AmbientMelodyLoopId; label: string }[] = [
  { id: 'electric_piano', label: 'Electric Piano' },
  { id: 'harp_arp', label: 'Floating Harp' },
  { id: 'vibraphone', label: 'Vibraphone' },
  { id: 'glass_marimba', label: 'Glass Marimba' },
  { id: 'off', label: 'Off' }
];

const AMBIENT_TEXTURE_OPTIONS: { id: AmbientTextureLoopId; label: string }[] = [
  { id: 'cosmic_echo', label: 'Cosmic Echo' },
  { id: 'shimmer_wash', label: 'Shimmer Wash' },
  { id: 'vinyl_brush', label: 'Soft Jazz Brush' },
  { id: 'off', label: 'Off' }
];

const NOISE_DESCRIPTIVE_LABEL: Record<string, string> = {
  brown: 'Brown Noise — Deep',
  pink: 'Pink Noise — Warm',
  green: 'Green Noise — Breezy',
  white: 'White Noise — Airy',
  blue: 'Blue Noise — Crisp',
  violet: 'Violet Noise — Mist'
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
    onClick={(e) => {
      e.stopPropagation();
      onToggle(channelId);
    }}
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
  const [heartbeatOpen, setHeartbeatOpen] = useState<boolean>(config.heartbeatTimbre !== 'off');
  const [tuningOpen, setTuningOpen] = useState<boolean>(false);

  const breathBarRef = useRef<HTMLDivElement | null>(null);
  const turnDotRef = useRef<HTMLSpanElement | null>(null);
  const syncBgBarRef = useRef<HTMLDivElement | null>(null);
  const syncChimeDotRef = useRef<HTMLSpanElement | null>(null);
  const beatDotRef = useRef<HTMLSpanElement | null>(null);
  const musicDotRef = useRef<HTMLSpanElement | null>(null);
  const musicMoodRef = useRef<HTMLSpanElement | null>(null);
  const musicChordRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const updateMeters = () => {
      const snap = alienAudioEngine.getActivitySnapshot();
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

      if (musicDotRef.current) {
        const age = nowMs - snap.lastMusicStepAtMs;
        const lit =
          snap.running && config.ambientMusicEnabled && snap.lastMusicStepAtMs > 0 && age >= 0 && age < 650;
        const k = lit ? Math.max(0.28, 1 - age / 650) : config.ambientMusicEnabled ? 0.25 : 0.14;
        musicDotRef.current.style.opacity = k.toFixed(2);
        musicDotRef.current.style.transform = lit ? `scale(${(1 + k * 0.4).toFixed(2)})` : 'scale(1)';
      }

      if (musicMoodRef.current) {
        musicMoodRef.current.textContent = !config.ambientMusicEnabled
          ? 'Off'
          : snap.ambientMood === 'psychedelic_jazz'
            ? 'Psychedelic Jazz'
            : snap.ambientMood === 'blending'
              ? 'Blending'
              : 'Serene Ambient';
      }

      if (musicChordRef.current) {
        musicChordRef.current.textContent = config.ambientMusicEnabled
          ? snap.ambientChordName || 'I maj9'
          : '';
      }

      if (breathBarRef.current) {
        const lvl = snap.running && config.noiseModel !== 'off' ? 0.1 + snap.breathLevel * 0.9 : 0.08;
        breathBarRef.current.style.transform = `scaleX(${lvl.toFixed(3)})`;
        breathBarRef.current.style.opacity =
          snap.running && config.noiseModel !== 'off'
            ? (0.45 + snap.breathLevel * 0.55).toFixed(2)
            : '0.25';
      }

      if (syncBgBarRef.current) {
        const lvl = snap.running && config.droneTimbre !== 'off' ? 0.1 + snap.coherenceLevel * 0.9 : 0.08;
        syncBgBarRef.current.style.transform = `scaleX(${lvl.toFixed(3)})`;
        syncBgBarRef.current.style.opacity =
          snap.running && config.droneTimbre !== 'off'
            ? (0.35 + snap.coherenceLevel * 0.65).toFixed(2)
            : '0.22';
      }

      if (turnDotRef.current) {
        const age = nowMs - snap.lastTurnaroundAtMs;
        const lit = snap.running && snap.lastTurnaroundAtMs > 0 && age >= 0 && age < 1400;
        const k = lit ? Math.max(0.2, 1 - age / 1400) : 0.22;
        turnDotRef.current.style.opacity = k.toFixed(2);
        turnDotRef.current.style.transform = lit ? `scale(${(1 + k * 0.45).toFixed(2)})` : 'scale(1)';
      }

      if (syncChimeDotRef.current) {
        const age = nowMs - snap.lastSyncAtMs;
        const lit = snap.running && snap.lastSyncAtMs > 0 && age >= 0 && age < 2200;
        const k = lit ? Math.max(0.22, 1 - age / 2200) : 0.22;
        syncChimeDotRef.current.style.opacity = k.toFixed(2);
        syncChimeDotRef.current.style.transform = lit ? `scale(${(1 + k * 0.45).toFixed(2)})` : 'scale(1)';
      }

      if (beatDotRef.current) {
        const age = nowMs - snap.lastHeartbeatAtMs;
        const lit = snap.running && snap.lastHeartbeatAtMs > 0 && age >= 0 && age < 350;
        const k = lit ? Math.max(0.25, 1 - age / 350) : 0.2;
        beatDotRef.current.style.opacity = k.toFixed(2);
        beatDotRef.current.style.transform = lit ? `scale(${(1 + k * 0.5).toFixed(2)})` : 'scale(1)';
      }
    };

    updateMeters();
    const id = window.setInterval(updateMeters, 80);
    return () => window.clearInterval(id);
  }, [config.noiseModel, config.droneTimbre, config.ambientMusicEnabled]);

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
      ? 'Muted — background sync sound is turned off'
      : LIVING_DRONE_META.find((d) => d.id === config.droneTimbre)?.vibe ??
        DRONE_SYNTH_OPTIONS.find((d) => d.id === config.droneTimbre)?.vibe ??
        'Swells louder as your heart and breath fall into rhythm';

  const syncNote =
    config.syncTimbre === 'off'
      ? 'Muted — no chime plays on heart-breath lock'
      : WILDLIFE_SYNC_META.find((s) => s.id === config.syncTimbre)?.vibe ??
        'Plays when your heart rate locks into rhythm with your breathing';

  const isWildlifeTurnaround = WILDLIFE_TURNAROUND_META.some((t) => t.id === config.turnaroundTimbre);
  const turnaroundNote =
    config.turnaroundTimbre === 'off'
      ? 'Muted — no marker plays at breath turns'
      : isWildlifeTurnaround
        ? 'Wildlife calls play calmly once per breath cycle on exhale turn'
        : 'Plays softly at both inhale peaks and exhale bottoms';

  const activeHeartbeatLabel =
    HEARTBEAT_OPTIONS.find((h) => h.id === config.heartbeatTimbre)?.label ?? 'Off';

  const voicePresetId = detectVoiceRangePreset(config.rootPitchHz);
  const voiceSummary =
    VOICE_RANGE_PRESETS.find((v) => v.id === voicePresetId)?.label ?? 'Custom';
  const noteSummary = formatPitchNoteLabel(config.rootPitchHz).split(' ')[0];
  const chordSummary =
    GOLDEN_CHORD_OPTIONS.find((c) => c.id === config.goldenChord)?.label ?? 'Warm 6/9';
  const hasAnyMusicalChannel =
    DRONE_SYNTH_OPTIONS.some((d) => d.id === config.droneTimbre) ||
    SYNC_SYNTH_OPTIONS.some((s) => s.id === config.syncTimbre) ||
    TURNAROUND_SYNTH_OPTIONS.some((t) => t.id === config.turnaroundTimbre);

  return (
    <div
      className="w-[min(27.5rem,calc(100vw-1.5rem))] max-h-[min(80dvh,44rem)] flex flex-col rounded-2xl bg-[#040814]/[0.97] border border-amber-300/25 shadow-[0_0_48px_rgba(0,0,0,0.92)] text-slate-100"
      role="dialog"
      aria-label="Sound Mixer"
    >
      {/* Header + Master & Room Reverb + Starting Mix Presets */}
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
          Live meters glow as your body moves each sound. Tap any{' '}
          <span className="font-serif italic text-cyan-200">i</span> for details.
        </p>

        {/* Master Volume & Room Reverb */}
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

        {/* One-Tap Starting Mixes */}
        <div className="pt-0.5">
          <div className="text-[9px] uppercase tracking-[0.16em] text-slate-400 mb-1">
            Starting Mixes
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="group" aria-label="Starting Mixes">
            {QUICK_MIX_PRESETS.map((preset) => {
              const matched =
                config.ambientMusicEnabled === preset.patch.ambientMusicEnabled &&
                config.noiseModel === preset.patch.noiseModel &&
                config.turnaroundTimbre === preset.patch.turnaroundTimbre &&
                config.droneTimbre === preset.patch.droneTimbre &&
                config.syncTimbre === preset.patch.syncTimbre;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={matched}
                  onClick={() => onUpdateConfig(preset.patch)}
                  className={`px-2 py-1 rounded-full text-[10px] border transition-colors whitespace-nowrap text-center ${
                    matched
                      ? 'bg-cyan-400/20 border-cyan-300/65 text-cyan-100'
                      : 'border-slate-700/65 bg-slate-900/65 text-slate-300 hover:border-amber-300/45 hover:text-amber-100'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scrollable Core Biofeedback Channels + Collapsible Drawers */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2.5 space-y-2.5">
        {/* 0. Mix-and-Match Procedural Ambient Music */}
        <section className="rounded-xl border border-amber-300/30 bg-slate-950/70 p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                  Ambient Music
                </span>
                <span
                  ref={musicDotRef}
                  title="Pulses softly on each procedural loop phrase"
                  className="w-2 h-2 rounded-full bg-amber-300 shrink-0"
                  style={{ opacity: config.ambientMusicEnabled ? 0.25 : 0.14 }}
                />
                <span
                  ref={musicMoodRef}
                  className="px-2 py-0.5 rounded-full text-[9px] border border-amber-300/30 bg-amber-400/10 text-amber-100 whitespace-nowrap"
                >
                  {config.ambientMusicEnabled ? 'Serene Ambient' : 'Off'}
                </span>
                <span
                  ref={musicChordRef}
                  className="font-mono text-[10px] text-cyan-200/90 whitespace-nowrap"
                >
                  {config.ambientMusicEnabled ? 'I maj9' : ''}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                {config.ambientMusicEnabled
                  ? 'Psychedelic jazz loops when scattered — resolves into serene harmony in sync'
                  : 'Off — pure breath or nature soundscape mix active'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
              <InfoToggleButton
                channelId="ambient"
                channelTitle="Ambient Music"
                open={openInfoId === 'ambient'}
                onToggle={toggleInfo}
              />
              <button
                type="button"
                aria-pressed={config.ambientMusicEnabled}
                onClick={() =>
                  onUpdateConfig({ ambientMusicEnabled: !config.ambientMusicEnabled })
                }
                className={`px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border transition-colors whitespace-nowrap ${
                  config.ambientMusicEnabled
                    ? 'bg-amber-400/20 border-amber-300/60 text-amber-100'
                    : 'border-slate-600/55 bg-slate-900/70 text-slate-300 hover:border-amber-300/45 hover:text-amber-100'
                }`}
              >
                {config.ambientMusicEnabled ? 'On' : 'Off'}
              </button>
              {config.ambientMusicEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    onInteractStart();
                    alienAudioEngine.shuffleAmbientGroove();
                  }}
                  title="Switch to the next 4-bar chord progression and melodic motif"
                  className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.12em] border border-cyan-300/45 text-cyan-200 hover:bg-cyan-400/15 transition-colors whitespace-nowrap"
                >
                  New Groove
                </button>
              )}
            </div>
          </div>

          {openInfoId === 'ambient' && <InfoDisclosureCard guide={CHANNEL_GUIDES.ambient} />}

          <div className={config.ambientMusicEnabled ? 'space-y-2 pt-1 border-t border-slate-800/80' : 'hidden'}>
            <label className="block">
              <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                <span>Music Level</span>
                <span className="font-mono text-amber-200 tabular-nums">
                  {Math.round(config.ambientMusicVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={config.ambientMusicVolume}
                {...sliderHandlers}
                onChange={(e) => onUpdateConfig({ ambientMusicVolume: parseFloat(e.target.value) })}
                aria-label="Ambient Music Level"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block">
                <div className="text-[10px] text-slate-300 mb-0.5">Chords</div>
                <select
                  aria-label="Ambient Chords Loop"
                  value={config.ambientPadLoop}
                  {...selectHandlers}
                  onChange={(e) =>
                    onUpdateConfig({ ambientPadLoop: e.target.value as AmbientPadLoopId })
                  }
                  className={selectClassName}
                >
                  {AMBIENT_PAD_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <div className="text-[10px] text-slate-300 mb-0.5">Bass</div>
                <select
                  aria-label="Ambient Bass Loop"
                  value={config.ambientBassLoop}
                  {...selectHandlers}
                  onChange={(e) =>
                    onUpdateConfig({ ambientBassLoop: e.target.value as AmbientBassLoopId })
                  }
                  className={selectClassName}
                >
                  {AMBIENT_BASS_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <div className="text-[10px] text-slate-300 mb-0.5">Melody</div>
                <select
                  aria-label="Ambient Melody Loop"
                  value={config.ambientMelodyLoop}
                  {...selectHandlers}
                  onChange={(e) =>
                    onUpdateConfig({ ambientMelodyLoop: e.target.value as AmbientMelodyLoopId })
                  }
                  className={selectClassName}
                >
                  {AMBIENT_MELODY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <div className="text-[10px] text-slate-300 mb-0.5">Space & Feel</div>
                <select
                  aria-label="Ambient Space and Feel Loop"
                  value={config.ambientTextureLoop}
                  {...selectHandlers}
                  onChange={(e) =>
                    onUpdateConfig({ ambientTextureLoop: e.target.value as AmbientTextureLoopId })
                  }
                  className={selectClassName}
                >
                  {AMBIENT_TEXTURE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className={optionClass}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </section>

        {/* 1. Breath Sound */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase tracking-[0.14em] text-cyan-200 font-medium">
                  Breath Sound
                </span>
                <div
                  className="w-12 h-1.5 rounded-full bg-slate-800/90 overflow-hidden shrink-0"
                  title="Live breath tide level"
                >
                  <div
                    ref={breathBarRef}
                    className="h-full w-full rounded-full bg-cyan-300 origin-left transition-none"
                    style={{ transform: 'scaleX(0.08)', opacity: 0.25 }}
                  />
                </div>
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
                  {NOISE_DESCRIPTIVE_LABEL[n.id] ?? n.label}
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
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase tracking-[0.14em] text-cyan-200 font-medium">
                  Breath Turnarounds
                </span>
                <span
                  ref={turnDotRef}
                  title="Lights when a turnaround cue fires"
                  className="w-2 h-2 rounded-full bg-cyan-300 shrink-0"
                  style={{ opacity: 0.22 }}
                />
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
                title={
                  config.turnaroundTimbre === 'off'
                    ? 'Choose a turnaround sound to preview'
                    : 'Preview next breath turnaround cue'
                }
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
            <optgroup label="Wildlife Calls (Calm Exhale Cycle)" className={optGroupClass}>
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

        {/* 3. Sync Background */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                  Sync Background
                </span>
                <div
                  className="w-12 h-1.5 rounded-full bg-slate-800/90 overflow-hidden shrink-0"
                  title="Live heart-breath coherence swell"
                >
                  <div
                    ref={syncBgBarRef}
                    className="h-full w-full rounded-full bg-amber-300 origin-left transition-none"
                    style={{ transform: 'scaleX(0.08)', opacity: 0.22 }}
                  />
                </div>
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
                channelTitle="Sync Background"
                open={openInfoId === 'drone'}
                onToggle={toggleInfo}
              />
              <button
                type="button"
                disabled={config.droneTimbre === 'off'}
                title={
                  config.droneTimbre === 'off'
                    ? 'Select a Sync Background sound to preview'
                    : 'Preview Sync Background'
                }
                onClick={() => onAudition('drone')}
                className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
              >
                Test
              </button>
            </div>
          </div>

          {openInfoId === 'drone' && <InfoDisclosureCard guide={CHANNEL_GUIDES.drone} />}

          <select
            aria-label="Sync Background Sound"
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

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sync Background Behavior">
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
                aria-label="Sync Background Level"
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300"
              />
            </label>
          </div>
        </section>

        {/* 4. Sync Chime */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase tracking-[0.14em] text-amber-200 font-medium">
                  Sync Chime
                </span>
                <span
                  ref={syncChimeDotRef}
                  title="Lights when heart-breath lock chime fires"
                  className="w-2 h-2 rounded-full bg-amber-300 shrink-0"
                  style={{ opacity: 0.22 }}
                />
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
                title={
                  config.syncTimbre === 'off'
                    ? 'Select a Sync Chime sound to preview'
                    : 'Preview Sync Chime'
                }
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

        {/* 5. Collapsible Heartbeat Pulse Drawer */}
        <section className="rounded-xl border border-slate-700/45 bg-slate-950/65 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setHeartbeatOpen((v) => !v)}
              aria-expanded={heartbeatOpen}
              className="flex flex-wrap items-center gap-2 text-left min-w-0 flex-1 group"
            >
              <span className="text-[11px] uppercase tracking-[0.14em] text-slate-200 group-hover:text-white font-medium">
                Heartbeat Pulse
              </span>
              <span
                ref={beatDotRef}
                title="Pulses on each detected heartbeat"
                className="w-2 h-2 rounded-full bg-rose-300 shrink-0"
                style={{ opacity: 0.2 }}
              />
              <span className="px-2 py-0.5 rounded-full text-[9px] border border-slate-700/70 bg-slate-900/80 text-slate-300 whitespace-nowrap">
                {activeHeartbeatLabel}
              </span>
              <span className="text-[10px] text-slate-400">
                {heartbeatOpen ? 'Hide' : 'Configure'}
              </span>
            </button>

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
                title={
                  config.heartbeatTimbre === 'off'
                    ? 'Select a Heartbeat Pulse sound to preview'
                    : 'Preview Heartbeat Pulse'
                }
                onClick={() => onAudition('heartbeat')}
                className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-slate-500/55 text-slate-200 hover:border-cyan-300/50 hover:text-cyan-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
              >
                Test
              </button>
            </div>
          </div>

          {openInfoId === 'heartbeat' && <InfoDisclosureCard guide={CHANNEL_GUIDES.heartbeat} />}

          <div className={heartbeatOpen ? 'space-y-2 pt-1 border-t border-slate-800/80' : 'hidden'}>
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
          </div>
        </section>

        {/* 6. Collapsible Musical Tuning Drawer */}
        <section className="rounded-xl border border-amber-300/25 bg-slate-950/70 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setTuningOpen((v) => !v)}
              aria-expanded={tuningOpen}
              className="flex flex-wrap items-center gap-2 text-left min-w-0 flex-1 group"
            >
              <span className="text-[11px] uppercase tracking-[0.14em] text-amber-200 group-hover:text-amber-100 font-medium">
                Musical Tuning
              </span>
              <span className="px-2 py-0.5 rounded-full text-[9px] border border-amber-300/25 bg-amber-400/10 text-amber-100/90 whitespace-nowrap">
                {voiceSummary} · {noteSummary} · {chordSummary}
              </span>
              <span className="text-[10px] text-slate-400">
                {tuningOpen ? 'Hide' : 'Edit'}
              </span>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <InfoToggleButton
                channelId="tuning"
                channelTitle="Musical Tuning"
                open={openInfoId === 'tuning'}
                onToggle={toggleInfo}
              />
              <button
                type="button"
                title="Preview Musical Tuning chord"
                onClick={() => onAudition('golden')}
                className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-[0.14em] border border-amber-300/45 text-amber-200 hover:bg-amber-400/15 transition-colors whitespace-nowrap"
              >
                Test
              </button>
            </div>
          </div>

          {openInfoId === 'tuning' && <InfoDisclosureCard guide={CHANNEL_GUIDES.tuning} />}

          <div className={tuningOpen ? 'space-y-2.5 pt-1 border-t border-slate-800/80' : 'hidden'}>
            {!hasAnyMusicalChannel && (
              <p className="text-[11px] text-slate-400 italic">
                Applies when a musical tone is selected above.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-800 accent-amber-300 mt-2"
                />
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
          </div>
        </section>
      </div>
    </div>
  );
};

export default AlienAudioMixerPopover;
