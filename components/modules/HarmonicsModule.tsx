import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Music, Volume2, VolumeX } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { audioArbiter, createAudioContext } from '../../services/audioArbiter';
import { HarmonicMetrics, TuningSystem } from '../../types';

interface Props {
  metrics: HarmonicMetrics;
  onSetTuningSystem: (system: TuningSystem) => void;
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

const TUNING_OPTIONS: { id: TuningSystem; label: string; group: string }[] = [
  { id: 'JUST_INTONATION', label: 'Just Intonation (Pure)', group: 'Pure' },
  { id: 'PYTHAGOREAN', label: 'Pythagorean (3:2)', group: 'Pure' },
  { id: 'MEANTONE', label: 'Meantone (1/4 Comma)', group: 'Pure' },
  { id: 'WELL_TEMPERED', label: 'Werckmeister III', group: 'Tempered' },
  { id: '12_TET', label: '12-TET (Modern)', group: 'Tempered' },
  { id: '19_EDO', label: '19-EDO (Microtonal)', group: 'Microtonal' }
];

const createHallImpulse = (ctx: AudioContext, duration = 2.8, decay = 2.4): AudioBuffer => {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * duration);
  const impulse = ctx.createBuffer(2, length, rate);
  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);
  for (let i = 0; i < length; i++) {
    const env = Math.pow(1 - i / length, decay);
    left[i] = (Math.random() * 2 - 1) * env;
    right[i] = (Math.random() * 2 - 1) * env;
  }
  return impulse;
};

export const HarmonicsModule: React.FC<Props> = ({
  metrics,
  onSetTuningSystem,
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
  const [isAudioActive, setIsAudioActive] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const voicesRef = useRef<{
    root: OscillatorNode;
    sub: OscillatorNode;
    harmonic: OscillatorNode;
    master: GainNode;
  } | null>(null);

  const current = metrics.currentInterval;
  const isStandby = !current;
  const consonance = Math.max(0, Math.min(1, (metrics.consonanceScore || 0) / 100));
  const isPureLock = !isStandby && consonance > 0.88;
  const accentColor = isPureLock ? '#f59e0b' : consonance > 0.6 ? '#10b981' : '#06b6d4';

  const ratioRef = useRef(current?.ratio || 1.0);
  ratioRef.current = current?.ratio || 1.0;
  const consonanceRef = useRef(consonance);
  consonanceRef.current = consonance;
  const isDarkModeRef = useRef(isDarkMode);
  isDarkModeRef.current = isDarkMode;
  const animStateRef = useRef({ phase: 0, smoothRatio: 1.0 });

  const shutdownAudio = useCallback(() => {
    const ctx = audioCtxRef.current;
    const voices = voicesRef.current;
    if (voices && ctx) {
      try {
        voices.master.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
        setTimeout(() => {
          try {
            voices.root.stop();
            voices.sub.stop();
            voices.harmonic.stop();
          } catch {
            // Ignore
          }
          ctx.close().catch(() => {});
        }, 160);
      } catch {
        ctx.close().catch(() => {});
      }
    } else if (ctx) {
      ctx.close().catch(() => {});
    }
    voicesRef.current = null;
    audioCtxRef.current = null;
    setIsAudioActive(false);
    audioArbiter.release('harmonics_drone');
  }, []);

  const startAudio = useCallback(() => {
    const ctx = createAudioContext();
    if (!ctx) return;
    audioCtxRef.current = ctx;
    audioArbiter.claim('harmonics_drone', 'DRONE');

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    const reverb = ctx.createConvolver();
    reverb.buffer = createHallImpulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    reverb.connect(wet);
    wet.connect(master);

    const baseHz = Math.max(0.6, metrics.currentInterval?.baseHz || 1.0);
    const ratio = Math.max(1.0, metrics.currentInterval?.ratio || 1.0);
    const rootFreq = baseHz * 256;

    const root = ctx.createOscillator();
    root.type = 'triangle';
    root.frequency.value = rootFreq;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = rootFreq * 0.5;

    const harmonic = ctx.createOscillator();
    harmonic.type = 'sine';
    harmonic.frequency.value = rootFreq * ratio;

    const gRoot = ctx.createGain(); gRoot.gain.value = 0.25;
    const gSub = ctx.createGain(); gSub.gain.value = 0.35;
    const gHarm = ctx.createGain(); gHarm.gain.value = 0.22;

    root.connect(gRoot);
    sub.connect(gSub);
    harmonic.connect(gHarm);

    [gRoot, gSub, gHarm].forEach((g) => {
      g.connect(master);
      g.connect(reverb);
    });

    const t = ctx.currentTime;
    root.start(t);
    sub.start(t);
    harmonic.start(t);
    master.gain.setTargetAtTime(0.4, t, 0.6);

    voicesRef.current = { root, sub, harmonic, master };
    setIsAudioActive(true);
  }, [metrics.currentInterval?.baseHz, metrics.currentInterval?.ratio]);

  // Register with AudioArbiter & clean up on unmount or power-off
  useEffect(() => {
    const unregister = audioArbiter.register('harmonics_drone', 'DRONE', shutdownAudio);
    return () => {
      unregister();
      shutdownAudio();
    };
  }, [shutdownAudio]);

  useEffect(() => {
    if (!isPowered && isAudioActive) shutdownAudio();
  }, [isPowered, isAudioActive, shutdownAudio]);

  // Retune drone oscillators smoothly on heartbeat intervals
  useEffect(() => {
    if (!isAudioActive || !audioCtxRef.current || !voicesRef.current) return;
    const t = audioCtxRef.current.currentTime;
    const baseHz = Math.max(0.6, metrics.currentInterval?.baseHz || 1.0);
    const ratio = Math.max(1.0, Math.min(2.5, metrics.currentInterval?.ratio || 1.0));
    const rootFreq = baseHz * 256;

    voicesRef.current.root.frequency.setTargetAtTime(rootFreq, t, 0.2);
    voicesRef.current.sub.frequency.setTargetAtTime(rootFreq * 0.5, t, 0.2);
    voicesRef.current.harmonic.frequency.setTargetAtTime(rootFreq * ratio, t, 0.2);
  }, [metrics.currentInterval?.baseHz, metrics.currentInterval?.ratio, isAudioActive]);

  // Retina Lissajous Phase-Interferometer (replaces leaky HarmonicVisualizer)
  const drawInterferometer = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const dark = isDarkModeRef.current;
    ctx.fillStyle = dark ? '#050811' : '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * 0.37;

    // Subtle polar calibration reticle
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.moveTo(cx - radius - 8, cy);
    ctx.lineTo(cx + radius + 8, cy);
    ctx.moveTo(cx, cy - radius - 8);
    ctx.lineTo(cx, cy + radius + 8);
    ctx.stroke();

    const targetRatio = Number.isFinite(ratioRef.current) ? ratioRef.current : 1.0;
    const cons = Number.isFinite(consonanceRef.current) ? consonanceRef.current : 0;

    animStateRef.current.smoothRatio += (targetRatio - animStateRef.current.smoothRatio) * Math.min(1, dt * 4);
    const driftSpeed = 0.25 + (1 - cons) * 0.9;
    animStateRef.current.phase += dt * driftSpeed;

    const rSmooth = animStateRef.current.smoothRatio;
    const phase = animStateRef.current.phase;
    const locked = cons > 0.85;
    const strokeHex = locked ? '#f59e0b' : cons > 0.6 ? '#10b981' : '#06b6d4';

    ctx.beginPath();
    const steps = 480;
    const turns = 12;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2 * turns;
      const x = cx + Math.sin(t * rSmooth + phase) * radius;
      const y = cy + Math.sin(t) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    ctx.strokeStyle = strokeHex;
    ctx.globalAlpha = locked ? 0.88 : 0.62;
    ctx.lineWidth = locked ? 2 : 1.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.globalAlpha = 1;
  }, []);

  const cents = current?.cents ?? 0;
  const clampedCents = Math.max(-50, Math.min(50, cents));
  const centsOffsetPct = ((clampedCents + 50) / 100) * 100;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Bio-Harmonics"
      subtitle="Beat-to-Beat Phase Interferometry"
      icon={<Music style={{ color: accentColor }} size={18} />}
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
        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
          <span style={{ color: accentColor }}>{current ? current.name : 'Standby'}</span>
          {metrics.rootNote && (
            <>
              <span aria-hidden="true">·</span>
              <span>Root {metrics.rootNote}</span>
            </>
          )}
        </div>
      }
      customControls={
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (isAudioActive) shutdownAudio();
            else startAudio();
          }}
          className={`w-6 h-6 rounded-md border flex items-center justify-center transition-colors ${
            isAudioActive
              ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-400'
              : `${mode.modalBorder} text-slate-400 hover:text-slate-200`
          }`}
          title={isAudioActive ? 'Mute Harmonic Drone' : 'Play Harmonic Drone'}
        >
          {isAudioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
        </button>
      }
    >
      <div className="space-y-4">
        {/* Tuning Temperament Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-400">Reference Temperament</span>
          <select
            value={metrics.tuningSystem}
            onChange={(e) => onSetTuningSystem(e.target.value as TuningSystem)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-mono ${
              isDarkMode
                ? 'bg-slate-900 border-slate-700 text-slate-200'
                : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            {TUNING_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Retina Lissajous Phase-Interferometer */}
        <div
          className={`h-56 w-full rounded-lg border overflow-hidden relative ${
            isDarkMode ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <CanvasStage
            onDraw={drawInterferometer}
            isMinimized={isMinimized}
            isPowered={isPowered}
            maxFps={60}
            ariaLabel="Beat-to-beat harmonic Lissajous interferometer"
          />
          {isStandby && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <span className="text-xs font-mono text-slate-500">Waiting for consecutive heartbeats...</span>
            </div>
          )}
        </div>

        {/* Cents Deviation Micro-Tuning Bar (-50c to +50c) */}
        <div
          className={`rounded-lg border p-3 ${
            isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-mono mb-2">
            <span className="text-slate-400">Micro-Tuning Deviation</span>
            <span
              className="font-semibold tabular-nums"
              style={{ color: Math.abs(cents) < 10 ? '#f59e0b' : accentColor }}
            >
              {isStandby ? '--' : `${cents >= 0 ? '+' : ''}${cents.toFixed(1)} ¢`}
              {!isStandby && Math.abs(cents) < 10 ? ' · In Tune' : ''}
            </span>
          </div>
          <div className={`relative h-2 rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            {/* Center 0-cent target window (±10c) */}
            <div
              className="absolute top-0 bottom-0 bg-emerald-500/25 rounded"
              style={{ left: '40%', width: '20%' }}
            />
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-slate-400/70" />
            {!isStandby && (
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full border-2 border-white transition-all duration-150"
                style={{ left: `${centsOffsetPct}%`, backgroundColor: accentColor }}
              />
            )}
          </div>
          <div className="flex justify-between text-[10px] font-mono text-slate-500 mt-1">
            <span>-50 ¢</span>
            <span>0 ¢ Pure</span>
            <span>+50 ¢</span>
          </div>
        </div>

        {/* Telemetry Readout Row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Interval Ratio"
            value={current ? current.ratio.toFixed(4) : '--'}
            unit=": 1"
            sublabel={current?.name || 'Awaiting beats'}
            accentColor={accentColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Consonance"
            value={isStandby ? '--' : (metrics.consonanceScore || 0).toFixed(0)}
            unit="%"
            sublabel={isPureLock ? 'Pure Lock' : 'Harmonic Index'}
            accentColor={accentColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Transposed Root"
            value={current ? (current.baseHz * 256).toFixed(1) : '--'}
            unit="Hz"
            sublabel={metrics.rootNote ? `Pitch ${metrics.rootNote} (×256)` : '8-octave shift'}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Beat-to-Beat Period Ratio Interferometry"
          classicalBody="Computes the instantaneous frequency ratio between consecutive cardiac intervals (RR_n / RR_{n-1}) and projects deviations in logarithmic cents against the chosen musical temperament while sonifying an 8-octave transposed harmonic drone."
          classicalFormula="Δ¢ = 1200 · log₂(r_measured / r_target) · f_audio = 256 · (1000 / RR)"
          frontierTitle="Acoustic Standing-Wave Consonance"
          frontierBody="Explores how low-integer cardiac period ratios (unison 1:1, major third 5:4, perfect fifth 3:2) produce closed, stationary Lissajous phase orbits reflecting constructive autonomic phase coupling."
          frontierCitation="Harmonic Ratio Analysis · Just Intonation & Microtonal Temperament Mapping"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
