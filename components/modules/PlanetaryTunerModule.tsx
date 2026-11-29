import React, { useState, useEffect, useRef, useCallback, useContext, useMemo } from 'react';
import { Drum, Globe, Headphones, Power, Save, Timer, Trash2, Volume2, VolumeX, Waves } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, ScienceLens } from '../shared/DualLensCard';
import { AlphaMetrics } from '../../types';
import { audioArbiter } from '../../services/audioArbiter';
import {
  DEFAULT_KICK_CONFIG,
  DEFAULT_KICK_PRESETS,
  DEFAULT_REVERB_CONFIG,
  DEFAULT_REVERB_PRESETS,
  GENTLE_EARTH_PRESET,
  HarmonicChannel,
  KickConfig,
  KickPreset,
  LATTICE_CHANNELS,
  LATTICE_META,
  LatticeType,
  PlanetaryPreset,
  ReverbConfig,
  ReverbPreset
} from './planetary/planetaryTypes';
import { PlanetaryAudioEngine } from './planetary/planetaryAudioEngine';
import {
  ConductorInput,
  ConductorSummary,
  findNearestLock,
  lockDeviation,
  PlanetaryConductor
} from './planetary/planetaryConductor';
import {
  KickDesignerPanel,
  LatticeStackPanel,
  PrecisionSlider,
  ReverbDesignerPanel
} from './planetary/PlanetarySubPanels';

interface Props {
  metrics: AlphaMetrics;
  bpm: number;
  /** Beat-to-beat RR intervals in ms. When present, the cardiac kick replays your real rhythm. */
  rrIntervals?: number[];
  coherence: number;
  mode: any;
  theme: any;
  isDarkMode: boolean;
  id: string;
  index: number;
  isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

type ConsoleTab = 'LATTICE' | 'KICK' | 'SPACE';
type FadeMinutes = 0 | 5 | 10 | 20;

// ---------- Safe persistence ----------
const safeLoad = <T,>(key: string, isValid: (v: unknown) => v is T): T | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValid(parsed) ? parsed : null;
  } catch {
    return null;
  }
};
const safeStore = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: presets stay in memory for this session.
  }
};
const isPresetArray = <T,>(field: string) => (v: unknown): v is T[] =>
  Array.isArray(v) && v.every((p) => p && typeof p === 'object' && typeof (p as any).id === 'string' && field in (p as any));

// ---------- Log-frequency lattice geometry (fits all 20 modes, 7.83 → 53.7 Hz) ----------
const F_MIN = 6.5;
const F_MAX = 60;
const ringRadius = (freq: number, minR: number, maxR: number) =>
  minR + (Math.log(freq / F_MIN) / Math.log(F_MAX / F_MIN)) * (maxR - minR);

const lensLabel = (lens: ScienceLens) => (lens === 'INTUITIVE' ? 'Intuitive' : lens === 'CLASSICAL' ? 'Empirical' : 'Frontier');

const hudCopy = (lens: ScienceLens, hasSignal: boolean, winner: HarmonicChannel | null | undefined, exciterHz: number) => {
  if (!hasSignal) {
    return lens === 'INTUITIVE'
      ? 'Waiting for your heartbeat'
      : lens === 'CLASSICAL'
        ? 'NO CARDIAC EXCITER SIGNAL'
        : 'AWAITING CARDIAC OSCILLATOR';
  }
  if (winner) {
    const n = Math.round(winner.freq / exciterHz);
    if (lens === 'INTUITIVE') return `Your rhythm is in tune with ${LATTICE_META[winner.type as Exclude<LatticeType, 'HEART'>].label}`;
    if (lens === 'CLASSICAL') return `LOCKED · ${winner.name} ${winner.freq.toFixed(2)} Hz · n = ${n}`;
    return `CAVITY COUPLING · ${winner.name} ≈ ${n}× cardiac fundamental`;
  }
  if (lens === 'INTUITIVE') return 'Between notes, gently drifting';
  if (lens === 'CLASSICAL') return `EXCITER ${exciterHz.toFixed(3)} Hz · NO INTEGER LOCK`;
  return `FREE-RUNNING ${exciterHz.toFixed(3)} Hz · OFF-RESONANCE`;
};

export const PlanetaryTunerModule: React.FC<Props> = ({
  metrics,
  bpm: externalBpm,
  rrIntervals,
  coherence,
  mode,
  isDarkMode,
  id,
  index,
  isMinimized,
  onToggleMinimize,
  onDragStart,
  onDragOver,
  onDrop,
  onOpenInfo,
  onTogglePower,
  isPowered = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);

  const [audioEnabled, setAudioEnabled] = useState(false);
  const [droneMuted, setDroneMuted] = useState(false);
  const [kickMuted, setKickMuted] = useState(false);
  const [fadeMinutes, setFadeMinutes] = useState<FadeMinutes>(0);
  const [fadeRemainingMin, setFadeRemainingMin] = useState<number | null>(null);
  const [isSimulatingBpm, setIsSimulatingBpm] = useState(false);
  const [localBpm, setLocalBpm] = useState(60);
  const [activeTab, setActiveTab] = useState<ConsoleTab>('LATTICE');
  const [selectedLattice, setSelectedLattice] = useState<Exclude<LatticeType, 'HEART'>>('EARTH');
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [selectedRingId, setSelectedRingId] = useState<string | null>(null);
  const [summary, setSummary] = useState<ConductorSummary>({ hasSignal: false, smoothBpm: 0, rrDriven: false });
  const [analyzerSnap, setAnalyzerSnap] = useState<AlphaMetrics>(metrics);

  const [volumes, setVolumes] = useState<Record<string, number>>(GENTLE_EARTH_PRESET.volumes);
  const [mutes, setMutes] = useState<Record<string, boolean>>(GENTLE_EARTH_PRESET.mutes);
  const [stackMutes, setStackMutes] = useState<Record<string, boolean>>(
    GENTLE_EARTH_PRESET.stackMutes || { EARTH: false, HEART: false, COSMIC: true, FLOW: true, INSIGHT: true }
  );
  const [binauralFreqs, setBinauralFreqs] = useState<Record<string, number>>(GENTLE_EARTH_PRESET.binauralFreqs);
  const [binauralLocks, setBinauralLocks] = useState<Record<string, boolean>>({
    EARTH: true,
    COSMIC: true,
    FLOW: true,
    INSIGHT: true,
    HEART: true
  });
  const [attackTime, setAttackTime] = useState(GENTLE_EARTH_PRESET.attackTime);
  const [releaseTime, setReleaseTime] = useState(GENTLE_EARTH_PRESET.releaseTime);
  const [isApertureActive, setIsApertureActive] = useState(true);

  const [kickConfig, setKickConfig] = useState<KickConfig>(DEFAULT_KICK_CONFIG);
  const [kickPresets, setKickPresets] = useState<KickPreset[]>(DEFAULT_KICK_PRESETS);
  const [activeKickPresetId, setActiveKickPresetId] = useState<string>('default_kick');

  const [reverbConfig, setReverbConfig] = useState<ReverbConfig>(DEFAULT_REVERB_CONFIG);
  const [reverbPresets, setReverbPresets] = useState<ReverbPreset[]>(DEFAULT_REVERB_PRESETS);
  const [activeReverbPresetId, setActiveReverbPresetId] = useState<string>('deep_space');

  const [presets, setPresets] = useState<PlanetaryPreset[]>([GENTLE_EARTH_PRESET]);
  const [activePresetId, setActivePresetId] = useState<string>(GENTLE_EARTH_PRESET.id);
  const [showPresetSave, setShowPresetSave] = useState(false);
  const [presetDraftName, setPresetDraftName] = useState('');

  const engineRef = useRef<PlanetaryAudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new PlanetaryAudioEngine();
  }

  // Live inputs for the timer-driven conductor (never tied to the canvas loop).
  const inputRef = useRef<ConductorInput>(null as unknown as ConductorInput);
  inputRef.current = {
    externalBpm,
    rrIntervals,
    isSimulatingBpm,
    localBpm,
    volumes,
    mutes,
    stackMutes,
    attackTime,
    releaseTime,
    coherence,
    isApertureActive,
    kickConfig,
    audioEnabled,
    droneMuted,
    kickMuted
  };
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;

  const conductorRef = useRef<PlanetaryConductor | null>(null);
  if (!conductorRef.current) {
    conductorRef.current = new PlanetaryConductor(
      engineRef.current,
      () => inputRef.current,
      (winner) => setActiveChannelId(winner),
      (s) => {
        // 1 Hz summary: readouts update calmly, never per-frame.
        setSummary((prev) =>
          prev.hasSignal === s.hasSignal && prev.smoothBpm === s.smoothBpm && prev.rrDriven === s.rrDriven ? prev : s
        );
        setAnalyzerSnap(metricsRef.current);
      }
    );
  }

  // Visual-only state for the canvas
  const viewRef = useRef({ isDarkMode, stackMutes, mutes, selectedRingId, lens: globalLens });
  viewRef.current = { isDarkMode, stackMutes, mutes, selectedRingId, lens: globalLens };
  const ringAlphaRef = useRef<Map<string, number>>(new Map());
  const lastDrawRef = useRef<number>(0);

  // Load saved presets once (validated; malformed storage is ignored)
  useEffect(() => {
    const saved = safeLoad('ppl_presets', isPresetArray<PlanetaryPreset>('volumes'));
    if (saved) setPresets([GENTLE_EARTH_PRESET, ...saved.filter((p) => p.id !== GENTLE_EARTH_PRESET.id)]);
    const savedKicks = safeLoad('ppl_kick_presets', isPresetArray<KickPreset>('config'));
    if (savedKicks && savedKicks.length) setKickPresets(savedKicks);
    const savedReverbs = safeLoad('ppl_reverb_presets', isPresetArray<ReverbPreset>('config'));
    if (savedReverbs && savedReverbs.length) setReverbPresets(savedReverbs);
  }, []);

  // Register cleanly with AudioArbiter
  useEffect(() => {
    const unregister = audioArbiter.register('planetary_tuner', 'SYNTH', () => {
      engineRef.current?.stop();
      setAudioEnabled(false);
    });
    return () => {
      unregister();
      engineRef.current?.stop();
    };
  }, []);

  // Conductor runs while the module is powered, independent of visibility.
  useEffect(() => {
    const c = conductorRef.current;
    if (!c) return;
    if (isPowered) c.start();
    else c.stop();
    return () => c.stop();
  }, [isPowered]);

  // Start / Stop Web Audio engine cleanly
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    if (audioEnabled && isPowered) {
      eng.start(reverbConfig, binauralFreqs);
      eng.setMasterLevel(1, 0.05);
      conductorRef.current?.invalidateAudio();
    } else {
      eng.stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioEnabled, isPowered]);

  useEffect(() => {
    engineRef.current?.updateReverb(reverbConfig);
  }, [reverbConfig]);

  useEffect(() => {
    engineRef.current?.updateBinauralBeats(binauralFreqs);
  }, [binauralFreqs]);

  // Session fade-out timer: gentle 30 s fade, then audio switches off.
  useEffect(() => {
    if (!audioEnabled || fadeMinutes === 0) {
      setFadeRemainingMin(null);
      return;
    }
    const endsAt = Date.now() + fadeMinutes * 60_000;
    let fading = false;
    const check = () => {
      const left = endsAt - Date.now();
      setFadeRemainingMin(Math.max(0, Math.ceil(left / 60_000)));
      if (!fading && left <= 30_000) {
        fading = true;
        engineRef.current?.setMasterLevel(0, 8);
      }
      if (left <= 0) setAudioEnabled(false);
    };
    check();
    const t = setInterval(check, 5000);
    return () => clearInterval(t);
  }, [audioEnabled, fadeMinutes]);

  // Preset handlers
  const applyMasterPreset = (p: PlanetaryPreset) => {
    setVolumes({ ...p.volumes });
    setMutes({ ...p.mutes });
    if (p.stackMutes) setStackMutes({ ...p.stackMutes });
    if (p.reverbConfig) setReverbConfig({ ...p.reverbConfig });
    if (p.attackTime !== undefined) setAttackTime(p.attackTime);
    if (p.releaseTime !== undefined) setReleaseTime(p.releaseTime);
    if (p.binauralFreqs) setBinauralFreqs({ ...p.binauralFreqs });
    if (p.kickConfig) setKickConfig({ ...p.kickConfig });
    setActivePresetId(p.id);
  };

  const saveMasterPreset = () => {
    if (!presetDraftName.trim()) return;
    const created: PlanetaryPreset = {
      id: `ppl_${Date.now()}`,
      name: presetDraftName.trim(),
      volumes: { ...volumes },
      mutes: { ...mutes },
      stackMutes: { ...stackMutes },
      reverbConfig: { ...reverbConfig },
      attackTime,
      releaseTime,
      binauralFreqs: { ...binauralFreqs },
      kickConfig: { ...kickConfig },
      timestamp: Date.now()
    };
    const next = [...presets, created];
    setPresets(next);
    setActivePresetId(created.id);
    safeStore('ppl_presets', next);
    setPresetDraftName('');
    setShowPresetSave(false);
  };

  const deleteMasterPreset = (presetId: string) => {
    if (presetId === GENTLE_EARTH_PRESET.id) return;
    const next = presets.filter((p) => p.id !== presetId);
    setPresets(next);
    safeStore('ppl_presets', next);
    if (activePresetId === presetId) applyMasterPreset(GENTLE_EARTH_PRESET);
  };

  // Calm log-scale lattice view (30 fps, no wobble, slow low-contrast beat glow)
  const drawLattice = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const v = viewRef.current;
    const c = conductorRef.current;
    const now = performance.now();
    const dt = Math.min(0.2, Math.max(0, (now - (lastDrawRef.current || now)) / 1000));
    lastDrawRef.current = now;

    const winnerId = c?.winner ?? null;
    const bpm = c?.bpm ?? 0;
    const hasSignal = bpm > 25;
    const exciterHz = bpm / 60;
    const phase = c ? c.beatPhase() : -1;

    ctx.fillStyle = v.isDarkMode ? '#050811' : '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    const cx = width / 2;
    const cy = (height - 18) / 2;
    const maxR = Math.min(width, height - 18) * 0.46;
    const minR = 20;

    // Slow breathing glow with each beat (raised cosine, max ~10% alpha; no expanding rings)
    if (hasSignal && phase >= 0 && !v.stackMutes['HEART']) {
      const env = 0.5 * (1 + Math.cos(2 * Math.PI * phase));
      const glow = ctx.createRadialGradient(cx, cy, minR * 0.6, cx, cy, maxR);
      glow.addColorStop(0, `rgba(244,63,94,${0.02 + env * 0.08})`);
      glow.addColorStop(1, 'rgba(244,63,94,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Harmonic rings with ~0.8 s crossfade on lock changes
    const k = 1 - Math.exp(-dt / 0.8);
    for (const ch of LATTICE_CHANNELS) {
      const hidden = v.stackMutes[ch.type] || v.mutes[ch.id];
      const isWinner = ch.id === winnerId;
      const target = isWinner ? 1 : 0;
      const prev = ringAlphaRef.current.get(ch.id) ?? 0;
      const a = prev + (target - prev) * k;
      ringAlphaRef.current.set(ch.id, a);
      if (hidden && a < 0.02) continue;

      const r = ringRadius(ch.freq, minR, maxR);
      const color = LATTICE_META[ch.type as Exclude<LatticeType, 'HEART'>]?.color || '#38bdf8';
      const baseAlpha = hidden ? 0 : v.isDarkMode ? 0.22 : 0.28;

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1 + a * 1.75;
      ctx.globalAlpha = baseAlpha + (0.92 - baseAlpha) * a;
      if (a < 0.5) {
        if (ch.type === 'EARTH') ctx.setLineDash([4, 4]);
        else if (ch.type === 'COSMIC') ctx.setLineDash([2, 6]);
        else if (ch.type === 'FLOW') ctx.setLineDash([1, 4]);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      if (ch.id === v.selectedRingId) {
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = v.isDarkMode ? '#e2e8f0' : '#0f172a';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.globalAlpha = 1;
    }

    // Core planetary cavity sphere
    const coreR = 12;
    const coreGrad = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, coreR);
    coreGrad.addColorStop(0, '#38bdf8');
    coreGrad.addColorStop(0.55, '#0284c7');
    coreGrad.addColorStop(1, '#1e3a8a');
    ctx.beginPath();
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx.fillStyle = coreGrad;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, cy, coreR, coreR * 0.35, 0.2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // HUD caption (changes only when lock state changes)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = v.isDarkMode ? '#94a3b8' : '#475569';
    ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
    const winnerObj = winnerId ? LATTICE_CHANNELS.find((ch) => ch.id === winnerId) : null;
    ctx.fillText(hudCopy(v.lens, hasSignal, winnerObj, exciterHz), cx, height - 6);
  }, []);

  // Tap a ring to inspect it
  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = (rect.height - 18) / 2;
    const maxR = Math.min(rect.width, rect.height - 18) * 0.46;
    const d = Math.hypot(e.clientX - rect.left - cx, e.clientY - rect.top - cy);
    let best: { id: string; gap: number } | null = null;
    for (const ch of LATTICE_CHANNELS) {
      if (stackMutes[ch.type] || mutes[ch.id]) continue;
      const gap = Math.abs(ringRadius(ch.freq, 20, maxR) - d);
      if (!best || gap < best.gap) best = { id: ch.id, gap };
    }
    setSelectedRingId(best && best.gap <= 10 ? (best.id === selectedRingId ? null : best.id) : null);
  };

  const displayBpm = isSimulatingBpm ? localBpm : summary.smoothBpm || externalBpm || 0;
  const activeChannel = activeChannelId ? LATTICE_CHANNELS.find((c) => c.id === activeChannelId) : null;
  const selectedRing = selectedRingId ? LATTICE_CHANNELS.find((c) => c.id === selectedRingId) : null;
  const exciterHz = summary.smoothBpm / 60;

  const nearest = useMemo(
    () => (activeChannel ? null : findNearestLock(summary.smoothBpm, mutes, stackMutes)),
    [activeChannel, summary.smoothBpm, mutes, stackMutes]
  );

  // Lock quality: 100% = exact integer ratio for the locked (or nearest) mode
  const qualityChannel = activeChannel ?? nearest?.channel ?? null;
  const lockQuality =
    summary.hasSignal && qualityChannel ? Math.max(0, 1 - lockDeviation(qualityChannel, exciterHz) / 0.5) : 0;

  const lens = globalLens;
  const coachText = !summary.hasSignal
    ? lens === 'INTUITIVE'
      ? 'Connect a heart sensor, or switch to Manual BPM to explore.'
      : 'No exciter: connect HR source or enable Manual BPM.'
    : activeChannel
      ? lens === 'INTUITIVE'
        ? `Holding ${LATTICE_META[activeChannel.type as Exclude<LatticeType, 'HEART'>].label}. Keep breathing slowly to stay here.`
        : lens === 'CLASSICAL'
          ? `Locked ${activeChannel.name}: ${activeChannel.freq.toFixed(2)} Hz ≈ ${Math.round(activeChannel.freq / exciterHz)} × ${exciterHz.toFixed(3)} Hz.`
          : `Integer coupling to cavity mode ${activeChannel.name}, harmonic ${Math.round(activeChannel.freq / exciterHz)}.`
      : nearest
        ? lens === 'INTUITIVE'
          ? `A ${nearest.deltaBpm > 0 ? 'slightly faster' : 'slightly slower'} heart rate (${nearest.targetBpm.toFixed(1)} BPM) would tune you to ${nearest.channel.name}.`
          : `${nearest.deltaBpm >= 0 ? '+' : '−'}${Math.abs(nearest.deltaBpm).toFixed(1)} BPM to lock ${nearest.channel.name} (×${nearest.harmonic} → ${nearest.targetBpm.toFixed(1)} BPM).`
        : lens === 'INTUITIVE'
          ? 'All the notes are turned off.'
          : 'All lattice modes muted.';

  const chip = (active: boolean, tone: 'ok' | 'off') =>
    `inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
      tone === 'off'
        ? 'border-rose-500/40 bg-rose-500/10 text-rose-400'
        : active
          ? isDarkMode
            ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
            : 'border-cyan-400 bg-cyan-50 text-cyan-800'
          : isDarkMode
            ? 'border-slate-700 text-slate-300 hover:border-slate-500'
            : 'border-slate-300 text-slate-700 hover:border-slate-400'
    }`;
  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Earth Hum Tuner', empirical: 'Planetary & Schumann Harmonic Tuner' }}
      subtitle={{
        intuitive: 'Soft tones that follow your heartbeat and tune it to Earth’s natural hum',
        empirical: 'Binaural Schumann lattice driven by your heartbeat'
      }}
      icon={<Globe className="text-cyan-400" size={18} />}
      isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onOpenInfo={onOpenInfo}
      onTogglePower={onTogglePower}
      isPowered={isPowered}
      mode={mode}
      headerContent={
        <span className={`text-[11px] font-mono ${activeChannel ? 'text-cyan-400 font-semibold' : 'text-slate-400'}`}>
          {activeChannel
            ? lens === 'INTUITIVE'
              ? `In tune · ${activeChannel.name}`
              : `${activeChannel.freq.toFixed(2)} Hz Lock`
            : lens === 'INTUITIVE'
              ? `${displayBpm.toFixed(0)} beats/min`
              : `${displayBpm.toFixed(1)} BPM${summary.rrDriven ? ' · RR' : ''}`}
        </span>
      }
      audioOverride={{
        active: audioEnabled,
        onToggle: () => setAudioEnabled((prev) => !prev),
        onStop: () => setAudioEnabled(false),
        onPreempt: () => setAudioEnabled(false),
        profileLabel: 'Planetary Binaural Lattice Synth',
        tuningSummary: activeChannel
          ? `${activeChannel.name} (${activeChannel.freq.toFixed(2)} Hz) · ${displayBpm.toFixed(1)} BPM`
          : `Exciter ${displayBpm.toFixed(1)} BPM · Coherence Aperture ${isApertureActive ? 'On' : 'Bypass'}`
      }}
    >
      <div className="space-y-4">
        {/* Sound strip: master, drone-only / kick-only mutes, fade timer, headphones hint */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAudioEnabled((v) => !v)}
            className={chip(audioEnabled, 'ok')}
            aria-pressed={audioEnabled}
            title={audioEnabled ? (lens === 'INTUITIVE' ? 'Turn all sound off' : 'Mute all tuner sound') : lens === 'INTUITIVE' ? 'Turn sound on' : 'Turn tuner sound on'}
          >
            {audioEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
            {audioEnabled ? 'Sound On' : 'Sound Off'}
          </button>
          <button
            type="button"
            onClick={() => setDroneMuted((v) => !v)}
            className={chip(!droneMuted, droneMuted ? 'off' : 'ok')}
            aria-pressed={!droneMuted}
            title={lens === 'INTUITIVE' ? 'Turn the background hum on or off' : 'Toggle the binaural lattice drone'}
          >
            <Waves size={13} />
            {droneMuted ? (lens === 'INTUITIVE' ? 'Hum off' : 'Drone Muted') : lens === 'INTUITIVE' ? 'Hum' : 'Drone'}
          </button>
          <button
            type="button"
            onClick={() => setKickMuted((v) => !v)}
            className={chip(!kickMuted, kickMuted ? 'off' : 'ok')}
            aria-pressed={!kickMuted}
            title={lens === 'INTUITIVE' ? 'Turn the heartbeat thump on or off' : 'Toggle the cardiac kick'}
          >
            <Drum size={13} />
            {kickMuted ? (lens === 'INTUITIVE' ? 'Thump off' : 'Kick Muted') : lens === 'INTUITIVE' ? 'Thump' : 'Kick'}
          </button>
          <label className={`inline-flex items-center gap-1.5 text-xs ${subtle}`}>
            <Timer size={13} />
            <select
              value={fadeMinutes}
              onChange={(e) => setFadeMinutes(Number(e.target.value) as FadeMinutes)}
              className={`rounded-md border px-1.5 py-1 text-xs font-mono ${
                isDarkMode ? 'bg-slate-900 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-900'
              }`}
              aria-label={lens === 'INTUITIVE' ? 'Fade the sound out after' : 'Session fade-out timer'}
            >
              <option value={0}>No fade</option>
              <option value={5}>Fade 5 min</option>
              <option value={10}>Fade 10 min</option>
              <option value={20}>Fade 20 min</option>
            </select>
            {fadeRemainingMin !== null && <span className="font-mono">{fadeRemainingMin} min left</span>}
          </label>
          <span className={`inline-flex items-center gap-1 text-[11px] ml-auto ${subtle}`}>
            <Headphones size={12} />
            {lens === 'INTUITIVE' ? 'Use headphones for the full effect' : 'Headphones needed for binaural beats'}
          </span>
        </div>

        {/* Preset & Exciter Source Strip */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 flex items-center gap-2">
            <select
              value={activePresetId}
              onChange={(e) => {
                const found = presets.find((p) => p.id === e.target.value);
                if (found) applyMasterPreset(found);
              }}
              className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs font-mono ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-200'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowPresetSave((s) => !s)}
              className={`p-1.5 rounded-lg border ${
                isDarkMode
                  ? 'border-slate-700 text-slate-300 hover:border-cyan-500/50'
                  : 'border-slate-300 text-slate-700 hover:border-slate-400'
              }`}
              title={lens === 'INTUITIVE' ? 'Save these settings' : 'Save master profile'}
            >
              <Save size={13} />
            </button>
            {activePresetId !== GENTLE_EARTH_PRESET.id && (
              <button
                type="button"
                onClick={() => deleteMasterPreset(activePresetId)}
                className="p-1.5 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                title={lens === 'INTUITIVE' ? 'Delete these saved settings' : 'Delete master profile'}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>

          <div className="md:col-span-6 flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsSimulatingBpm((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isSimulatingBpm
                  ? 'border-rose-500/50 bg-rose-500/15 text-rose-400'
                  : isDarkMode
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-700'
              }`}
              title={
                lens === 'INTUITIVE'
                  ? isSimulatingBpm ? 'You set the heart rate by hand' : 'The thump follows your real heartbeat'
                  : summary.rrDriven ? 'Kick replays your real beat-to-beat intervals' : 'Kick follows smoothed heart rate'
              }
            >
              <Power size={12} />
              {lens === 'INTUITIVE'
                ? isSimulatingBpm ? 'Set by hand' : 'Your live heartbeat'
                : isSimulatingBpm ? 'Manual BPM' : summary.rrDriven ? 'Live RR Beats' : 'Live HR Feed'}
            </button>
            <div className="flex-1 min-w-0">
              <PrecisionSlider
                label={lens === 'INTUITIVE' ? 'Heart rate' : 'Exciter'}
                valueLabel={lens === 'INTUITIVE' ? `${displayBpm.toFixed(1)} beats/min` : `${displayBpm.toFixed(1)} BPM`}
                value={isSimulatingBpm ? localBpm : Math.max(40, Math.min(100, displayBpm || 60))}
                min={40}
                max={100}
                step={0.1}
                accentColor={isSimulatingBpm ? '#fb7185' : '#10b981'}
                disabled={!isSimulatingBpm}
                isDarkMode={isDarkMode}
                onChange={setLocalBpm}
              />
            </div>
          </div>
        </div>

        {showPresetSave && (
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={presetDraftName}
              onChange={(e) => setPresetDraftName(e.target.value)}
              placeholder={lens === 'INTUITIVE' ? 'Name these settings (e.g. Evening calm)...' : 'Profile name (e.g. Deep Schumann)...'}
              className={`flex-1 rounded-lg border px-3 py-1.5 text-xs ${
                isDarkMode
                  ? 'bg-slate-950 border-slate-700 text-slate-100'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
            />
            <button
              type="button"
              onClick={saveMasterPreset}
              className="px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold"
            >
              {lens === 'INTUITIVE' ? 'Save' : 'Save Profile'}
            </button>
          </div>
        )}

        {/* Planetary Lattice Stage (tap a ring to inspect) */}
        <div
          className={`h-60 w-full rounded-lg border overflow-hidden cursor-pointer ${
            isDarkMode ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50'
          }`}
          onClick={handleStageClick}
        >
          <CanvasStage
            onDraw={drawLattice}
            isMinimized={isMinimized}
            isPowered={isPowered}
            maxFps={30}
            ariaLabel={lens === 'INTUITIVE' ? 'Rings for each of Earth’s notes, with your heartbeat' : 'Planetary harmonic lattice rings on a log-frequency scale'}
          />
        </div>

        {/* Lock quality + coaching + analyzer (updates at most once per second) */}
        <div
          className={`rounded-lg border p-3 space-y-2 ${
            isDarkMode ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className={`font-medium ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              {lens === 'INTUITIVE' ? 'How in tune you are' : 'Lock quality'}
              {qualityChannel ? ` · ${qualityChannel.name}` : ''}
            </span>
            <span className={`font-mono ${subtle}`}>{Math.round(lockQuality * 100)}%</span>
          </div>
          <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div
              className="h-full bg-cyan-500 transition-[width] duration-700 ease-out"
              style={{ width: `${Math.round(lockQuality * 100)}%` }}
            />
          </div>
          <p className={`text-xs ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>{coachText}</p>
          {lens !== 'INTUITIVE' && analyzerSnap.currentFreq > 0 && (
            <p className={`text-[11px] font-mono ${subtle}`}>
              Global analyzer: ×{analyzerSnap.bestLockHarmonic} of {analyzerSnap.currentFreq.toFixed(3)} Hz →{' '}
              {analyzerSnap.bestLockType} {analyzerSnap.targetFreq.toFixed(2)} Hz · Δ {analyzerSnap.schumannDeviation.toFixed(3)} Hz ·
              score {Math.round(analyzerSnap.schumannScore)}
            </p>
          )}
          {selectedRing && (
            <p className={`text-[11px] font-mono ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              {selectedRing.name}
              {lens === 'INTUITIVE' ? '' : ` · ${selectedRing.freq.toFixed(2)} Hz`} · {LATTICE_META[selectedRing.type as Exclude<LatticeType, 'HEART'>].label}
              {lens === 'INTUITIVE' && summary.hasSignal
                ? ` · in tune at about ${((selectedRing.freq * 60) / Math.max(1, Math.round(selectedRing.freq / exciterHz))).toFixed(0)} beats/min`
                : ''}
              {lens !== 'INTUITIVE' && summary.hasSignal
                ? ` · ratio ${(selectedRing.freq / exciterHz).toFixed(2)} · nearest lock at ${(
                    (selectedRing.freq * 60) /
                    Math.max(1, Math.round(selectedRing.freq / exciterHz))
                  ).toFixed(1)} BPM`
                : ''}
            </p>
          )}
          <p className={`text-[10px] ${subtle}`}>
            {lens === 'INTUITIVE'
              ? 'Earth’s notes here are standard textbook values, not a live reading.'
              : `${lensLabel(lens)} lens · Schumann values are textbook mode frequencies, not a live geomagnetic feed.`}
          </p>
        </div>

        {/* Modular Console Tabs */}
        <div
          className={`inline-flex p-0.5 rounded-lg border ${
            isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}
          role="tablist"
        >
          {(
            [
              { id: 'LATTICE', label: lens === 'INTUITIVE' ? 'Notes' : 'Harmonic Lattice' },
              { id: 'KICK', label: lens === 'INTUITIVE' ? 'Heartbeat thump' : 'Cardiac Kick' },
              { id: 'SPACE', label: lens === 'INTUITIVE' ? 'Room & echo' : 'Aperture & Reverb' }
            ] as { id: ConsoleTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? isDarkMode
                    ? 'bg-slate-800 text-cyan-300'
                    : 'bg-white text-slate-900 shadow-sm'
                  : isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Active Sub-Panel */}
        {activeTab === 'LATTICE' && (
          <LatticeStackPanel
            selectedLattice={selectedLattice}
            onSelectLattice={setSelectedLattice}
            stackMutes={stackMutes}
            onToggleStackMute={(t) => setStackMutes((prev) => ({ ...prev, [t]: !prev[t] }))}
            volumes={volumes}
            mutes={mutes}
            activeChannelId={activeChannelId}
            binauralFreqs={binauralFreqs}
            binauralLocks={binauralLocks}
            onVolumeChange={(chId, val) => setVolumes((prev) => ({ ...prev, [chId]: val }))}
            onMuteToggle={(chId) => setMutes((prev) => ({ ...prev, [chId]: !prev[chId] }))}
            onBinauralChange={(t, val) => setBinauralFreqs((prev) => ({ ...prev, [t]: val }))}
            onToggleBinauralLock={(t) => setBinauralLocks((prev) => ({ ...prev, [t]: !prev[t] }))}
            isDarkMode={isDarkMode}
            plain={lens === 'INTUITIVE'}
          />
        )}

        {activeTab === 'KICK' && (
          <KickDesignerPanel
            config={kickConfig}
            onChange={setKickConfig}
            volume={volumes['HEART_KICK'] ?? 0.8}
            onVolumeChange={(val) => setVolumes((prev) => ({ ...prev, HEART_KICK: val }))}
            isMuted={!!mutes['HEART_KICK'] || !!stackMutes['HEART']}
            onMuteToggle={() => {
              const currentlyMuted = !!mutes['HEART_KICK'] || !!stackMutes['HEART'];
              setMutes((prev) => ({ ...prev, HEART_KICK: !currentlyMuted }));
              if (currentlyMuted) setStackMutes((prev) => ({ ...prev, HEART: false }));
            }}
            onTestKick={() => {
              if (!audioEnabled) setAudioEnabled(true);
              engineRef.current?.triggerKick(kickConfig, volumes['HEART_KICK'] ?? 0.8, false);
            }}
            presets={kickPresets}
            activePresetId={activeKickPresetId}
            onSelectPreset={(p) => {
              setKickConfig(p.config);
              setActiveKickPresetId(p.id);
            }}
            onSavePreset={(name) => {
              const created: KickPreset = { id: `kick_${Date.now()}`, name, config: { ...kickConfig } };
              const next = [...kickPresets, created];
              setKickPresets(next);
              setActiveKickPresetId(created.id);
              safeStore('ppl_kick_presets', next);
            }}
            onDeletePreset={(pid) => {
              const next = kickPresets.filter((p) => p.id !== pid);
              setKickPresets(next);
              safeStore('ppl_kick_presets', next);
              const fallback = next[0] || DEFAULT_KICK_PRESETS[0];
              setActiveKickPresetId(fallback.id);
              setKickConfig(fallback.config);
            }}
            isDarkMode={isDarkMode}
            plain={lens === 'INTUITIVE'}
          />
        )}

        {activeTab === 'SPACE' && (
          <ReverbDesignerPanel
            config={reverbConfig}
            onChange={setReverbConfig}
            presets={reverbPresets}
            activePresetId={activeReverbPresetId}
            onSelectPreset={(p) => {
              setReverbConfig(p.config);
              setActiveReverbPresetId(p.id);
            }}
            onSavePreset={(name) => {
              const created: ReverbPreset = { id: `rev_${Date.now()}`, name, config: { ...reverbConfig } };
              const next = [...reverbPresets, created];
              setReverbPresets(next);
              setActiveReverbPresetId(created.id);
              safeStore('ppl_reverb_presets', next);
            }}
            onDeletePreset={(pid) => {
              const next = reverbPresets.filter((p) => p.id !== pid);
              setReverbPresets(next);
              safeStore('ppl_reverb_presets', next);
              const fallback = next[0] || DEFAULT_REVERB_PRESETS[0];
              setActiveReverbPresetId(fallback.id);
              setReverbConfig(fallback.config);
            }}
            attackTime={attackTime}
            releaseTime={releaseTime}
            onAttackChange={setAttackTime}
            onReleaseChange={setReleaseTime}
            isApertureActive={isApertureActive}
            onToggleAperture={() => setIsApertureActive((v) => !v)}
            coherence={coherence}
            isDarkMode={isDarkMode}
            plain={lens === 'INTUITIVE'}
          />
        )}


        <DualLensPanel
          laymanTitle="Tuning your heartbeat to Earth's hum"
          laymanBody="Earth's atmosphere rings at a few low notes (the Schumann resonances, the lowest near 7.83 Hz). This tuner listens to your heart rate and plays a soft drone whenever a whole-number multiple of your heartbeat lands on one of those notes. Wear headphones: each ear gets a slightly different pitch, and your brain hears the difference as a slow beat."
          laymanTakeaway="Slow, steady breathing nudges your heart rate; watch the lock quality bar rise as you settle onto a note."
          classicalTitle="Coherence-Gated Binaural Synthesis"
          classicalBody="Maps the smoothed cardiac frequency (HR/60 Hz, or the median of recent RR intervals) onto integer-harmonic oscillator banks with true stereo interaural frequency offsets (L carrier / R carrier + Δf). Locks use hysteresis (enter < 0.045, exit > 0.075, 2 s minimum hold) and kicks are scheduled ~150 ms ahead on the AudioContext clock, then routed through an HRV-coherence-gated lowpass aperture and procedural convolver reverb."
          classicalFormula="Lock: |f_mode / f_HR − round(·)| < 0.045 (hold until > 0.075) · f_c = 300 + C^2.5 · 14.7 kHz"
          frontierTitle="Earth–Ionosphere Cavity Resonance"
          frontierBody="Explores harmonic lock between human cardiac/EEG sub-harmonics and the fundamental Schumann cavity eigenmodes (7.83, 14.3, 20.8, 27.3, 33.8 Hz) discussed in geomagnetic-cardiac synchronization hypotheses. Mode frequencies here are textbook values; real cavity modes drift with ionospheric conditions."
          frontierCitation="Oschman & Oschman (2015) · McCraty et al. (2017) · Geomagnetic Resonance"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
