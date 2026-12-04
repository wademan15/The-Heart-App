import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Square,
  RotateCcw,
  HeartPulse,
  Volume2,
  VolumeX,
  Repeat
} from 'lucide-react';
import {
  heartbeatAudioEngine,
  HeartbeatSoundConfig,
  HeartbeatWaveform,
  HEARTBEAT_PRESETS
} from '../../services/heartbeatAudioEngine';
import { useMasterMute } from '../../hooks/useSettled';

interface HeartbeatSoundEditorProps {
  isDarkMode?: boolean;
  compact?: boolean;
  showEnableToggle?: boolean;
  liveBpm?: number;
}

const WAVEFORM_OPTIONS: { id: HeartbeatWaveform; label: string }[] = [
  { id: 'organic', label: 'Organic' },
  { id: 'sine', label: 'Sine' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'warm_saw', label: 'Warm' }
];

const formatPan = (pan: number): string => {
  if (Math.abs(pan) < 0.04) return 'Center';
  const pct = Math.round(Math.abs(pan) * 100);
  return pan < 0 ? `${pct}% L` : `${pct}% R`;
};

/**
 * Generates an accurate SVG path previewing the S1 (+ optional S2) acoustic wave envelope
 * over a 750ms window so users can visually sculpt pitch, decay, warmth, and lub-dub spacing.
 */
const buildEnvelopePath = (cfg: HeartbeatSoundConfig, width: number, height: number): string => {
  const windowMs = 760;
  const s1StartMs = 45;
  const s2StartMs = s1StartMs + cfg.s2DelayMs;
  const midY = height / 2;
  const maxAmp = height * 0.42 * (0.35 + cfg.volume * 0.65);

  // Map pitch (40..960 Hz) to visual oscillation cycles cleanly on a log curve
  const normPitch = Math.log(cfg.pitchHz / 40) / Math.log(960 / 40);
  const cyclesPer100Ms = 1.4 + normPitch * 4.8;
  const s1DecayMs = cfg.decayMs;
  const s2DecayMs = Math.max(30, cfg.decayMs * 0.78);

  const samples = 152;
  const parts: string[] = [];

  for (let i = 0; i <= samples; i++) {
    const tMs = (i / samples) * windowMs;
    let yVal = 0;

    if (tMs >= s1StartMs) {
      const dt = tMs - s1StartMs;
      const env = Math.min(1, dt / 8) * Math.exp((-dt / s1DecayMs) * 3.1);
      const phase = (dt / 100) * cyclesPer100Ms * Math.PI * 2;
      const wave =
        cfg.waveform === 'triangle'
          ? (2 / Math.PI) * Math.asin(Math.sin(phase))
          : cfg.waveform === 'warm_saw'
            ? Math.sin(phase) * 0.75 + Math.sin(phase * 2) * 0.25
            : Math.sin(phase) + (cfg.waveform === 'organic' ? Math.sin(phase * 1.52) * 0.24 : 0);
      yVal += env * wave;
    }

    if (cfg.doubleBeat && tMs >= s2StartMs) {
      const dt = tMs - s2StartMs;
      const env = Math.min(1, dt / 7) * Math.exp((-dt / s2DecayMs) * 3.2) * cfg.s2Ratio;
      const phase = (dt / 100) * cyclesPer100Ms * 1.24 * Math.PI * 2;
      const wave =
        cfg.waveform === 'triangle'
          ? (2 / Math.PI) * Math.asin(Math.sin(phase))
          : Math.sin(phase);
      yVal += env * wave;
    }

    const x = (i / samples) * width;
    const y = midY - Math.max(-1, Math.min(1, yVal)) * maxAmp;
    parts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
  }

  return parts.join(' ');
};

export const HeartbeatSoundEditor: React.FC<HeartbeatSoundEditorProps> = ({
  isDarkMode = true,
  compact = false,
  showEnableToggle = false,
  liveBpm = 68
}) => {
  const [cfg, setCfg] = useState<HeartbeatSoundConfig>(() => heartbeatAudioEngine.getConfig());
  const [isLooping, setIsLooping] = useState<boolean>(() =>
    heartbeatAudioEngine.isPreviewLoopRunning()
  );
  const [pulseFlash, setPulseFlash] = useState(false);
  const [masterMuted, setMasterMuted] = useMasterMute();

  useEffect(() => heartbeatAudioEngine.subscribe(setCfg), []);
  useEffect(() => heartbeatAudioEngine.subscribePreviewLoop(setIsLooping), []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = heartbeatAudioEngine.subscribePulse(() => {
      setPulseFlash(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setPulseFlash(false), 180);
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Stop audition loop automatically when the editor closes/unmounts
  useEffect(() => {
    return () => {
      heartbeatAudioEngine.stopPreviewLoop();
    };
  }, []);

  const activePresetDef = useMemo(
    () => HEARTBEAT_PRESETS.find(p => p.id === cfg.preset) ?? null,
    [cfg.preset]
  );

  const previewBpm = liveBpm >= 45 && liveBpm <= 130 ? Math.round(liveBpm) : 68;

  const wavePath = useMemo(() => buildEnvelopePath(cfg, 300, 48), [cfg]);
  const s1MarkerX = (45 / 760) * 300;
  const s2MarkerX = ((45 + cfg.s2DelayMs) / 760) * 300;

  const labelCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const valueCls = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const borderCls = isDarkMode ? 'border-slate-800/90' : 'border-slate-200';
  const mutedCls = isDarkMode ? 'text-slate-500' : 'text-slate-500';

  const handleToggleEnabled = () => {
    const next = !cfg.enabled;
    heartbeatAudioEngine.updateConfig({ enabled: next });
    if (next && !masterMuted) {
      heartbeatAudioEngine.previewBeat(previewBpm);
    }
  };

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className={`text-xs font-semibold leading-tight ${valueCls}`}>
            Heartbeat Sound Editor
          </div>
          <div className={`text-[11px] font-mono leading-snug break-words mt-0.5 ${mutedCls}`}>
            {activePresetDef ? activePresetDef.label : 'Custom'}
            <span aria-hidden="true"> · </span>
            {cfg.pitchHz} Hz
            <span aria-hidden="true"> · </span>
            {cfg.doubleBeat ? 'Lub-Dub' : 'Single'}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              heartbeatAudioEngine.resetDefaults();
              if (!masterMuted) heartbeatAudioEngine.previewBeat(previewBpm);
            }}
            title="Reset heartbeat sound to default"
            aria-label="Reset heartbeat sound to default"
            className={`h-7 w-7 inline-flex items-center justify-center rounded-md border transition-colors ${
              isDarkMode
                ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-100 hover:border-slate-700'
                : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            <RotateCcw size={12} />
          </button>

          <button
            type="button"
            onClick={() => heartbeatAudioEngine.previewBeat(previewBpm)}
            disabled={masterMuted}
            title="Play a single test beat"
            className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
              isDarkMode
                ? 'border-slate-800 bg-slate-900/70 text-slate-200 hover:text-white hover:border-slate-700'
                : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
            }`}
          >
            <Play size={10} fill="currentColor" />
            <span>Test</span>
          </button>

          <button
            type="button"
            onClick={() => heartbeatAudioEngine.togglePreviewLoop(previewBpm)}
            disabled={masterMuted}
            aria-pressed={isLooping}
            title={isLooping ? 'Stop audition loop' : `Loop preview at ${previewBpm} BPM while editing`}
            className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
              isLooping
                ? isDarkMode
                  ? 'border-rose-500/50 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                  : 'border-rose-400 bg-rose-50 text-rose-700 hover:bg-rose-100'
                : isDarkMode
                  ? 'border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                  : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            {isLooping ? (
              <>
                <Square size={9} fill="currentColor" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Repeat size={10} />
                <span>Loop</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Master Mute Notice (prevents confusion when all app audio is muted) */}
      {masterMuted && (
        <div
          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
            isDarkMode
              ? 'border-rose-500/35 bg-rose-500/10 text-rose-200'
              : 'border-rose-300 bg-rose-50 text-rose-800'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            <VolumeX size={12} /> Master Mute is on
          </span>
          <button
            type="button"
            onClick={() => setMasterMuted(false)}
            className={`px-2 py-0.5 rounded border text-[11px] font-medium transition-colors ${
              isDarkMode
                ? 'border-rose-400/50 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30'
                : 'border-rose-400 bg-white text-rose-800 hover:bg-rose-100'
            }`}
          >
            Unmute
          </button>
        </div>
      )}

      {/* Optional Master Heartbeat Audio Toggle */}
      {showEnableToggle && (
        <button
          type="button"
          onClick={handleToggleEnabled}
          aria-pressed={cfg.enabled}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
            cfg.enabled
              ? isDarkMode
                ? 'bg-rose-500/15 border-rose-500/45 text-rose-200'
                : 'bg-rose-50 border-rose-400 text-rose-800'
              : isDarkMode
                ? 'border-slate-800 bg-slate-900/50 text-slate-400 hover:text-slate-200'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <HeartPulse size={13} /> Audible Live Heartbeat
          </span>
          <span className="font-mono text-[10px]">{cfg.enabled ? 'ON' : 'OFF'}</span>
        </button>
      )}

      {/* Live Acoustic Envelope Strip (S1 + S2 Contour) */}
      <div
        className={`relative rounded-lg border overflow-hidden ${
          isDarkMode
            ? 'bg-slate-950/90 border-slate-800/90'
            : 'bg-slate-50 border-slate-200'
        }`}
      >
        <svg
          viewBox="0 0 300 48"
          className="w-full h-12 block"
          role="img"
          aria-label="Heartbeat acoustic envelope preview"
        >
          {/* Baseline */}
          <line
            x1="0"
            y1="24"
            x2="300"
            y2="24"
            stroke={isDarkMode ? '#1e293b' : '#cbd5e1'}
            strokeWidth="1"
          />
          {/* S1 and S2 reference markers */}
          <line
            x1={s1MarkerX}
            y1="4"
            x2={s1MarkerX}
            y2="44"
            stroke={isDarkMode ? 'rgba(244,63,94,0.35)' : 'rgba(225,29,72,0.3)'}
            strokeDasharray="2 2"
            strokeWidth="1"
          />
          {cfg.doubleBeat && (
            <line
              x1={s2MarkerX}
              y1="8"
              x2={s2MarkerX}
              y2="40"
              stroke={isDarkMode ? 'rgba(56,189,248,0.35)' : 'rgba(2,132,199,0.3)'}
              strokeDasharray="2 2"
              strokeWidth="1"
            />
          )}
          {/* Synthesized waveform */}
          <path
            d={wavePath}
            fill="none"
            stroke={
              pulseFlash
                ? isDarkMode
                  ? '#fb7185'
                  : '#e11d48'
                : isDarkMode
                  ? '#f43f5e'
                  : '#be123c'
            }
            strokeWidth={pulseFlash ? 2 : 1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="transition-opacity duration-150"
          />
          {/* Crisp quiet axis annotations */}
          <text
            x={s1MarkerX + 3}
            y="11"
            fill={isDarkMode ? '#94a3b8' : '#64748b'}
            fontSize="8"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
          >
            S1
          </text>
          {cfg.doubleBeat && (
            <text
              x={s2MarkerX + 3}
              y="11"
              fill={isDarkMode ? '#7dd3fc' : '#0369a1'}
              fontSize="8"
              fontFamily="ui-monospace, SFMono-Regular, monospace"
            >
              S2 · +{cfg.s2DelayMs}ms
            </text>
          )}
        </svg>
      </div>

      {/* Sound Presets */}
      <div>
        <div className={`text-[11px] font-medium mb-1.5 ${labelCls}`}>Sound Profile</div>
        <div className="grid grid-cols-2 gap-1.5">
          {HEARTBEAT_PRESETS.map((preset, idx) => {
            const active = cfg.preset === preset.id;
            const spanFull = idx === HEARTBEAT_PRESETS.length - 1 && HEARTBEAT_PRESETS.length % 2 === 1;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  heartbeatAudioEngine.applyPreset(preset.id);
                  if (!masterMuted) heartbeatAudioEngine.previewBeat(previewBpm);
                }}
                aria-pressed={active}
                className={`px-2 py-1.5 rounded-lg border text-left transition-colors ${
                  spanFull ? 'col-span-2 flex items-center justify-between gap-2' : ''
                } ${
                  active
                    ? isDarkMode
                      ? 'border-rose-500/50 bg-rose-500/15 text-rose-100'
                      : 'border-rose-400 bg-rose-50 text-rose-900'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/50 text-slate-300 hover:border-slate-700 hover:text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-950'
                }`}
              >
                <div className="text-xs font-medium leading-tight">{preset.label}</div>
                <div className={`text-[10px] leading-snug break-words ${spanFull ? '' : 'mt-0.5'} ${mutedCls}`}>
                  {preset.description}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Waveform / Timbre Character */}
      <div>
        <div className={`text-[11px] font-medium mb-1.5 ${labelCls}`}>Timbre</div>
        <div
          className={`grid grid-cols-4 gap-0.5 p-0.5 rounded-lg border ${
            isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}
          role="group"
          aria-label="Heartbeat waveform timbre"
        >
          {WAVEFORM_OPTIONS.map(opt => {
            const active = cfg.waveform === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  heartbeatAudioEngine.updateConfig({ waveform: opt.id });
                  if (!masterMuted && !isLooping) heartbeatAudioEngine.previewBeat(previewBpm);
                }}
                aria-pressed={active}
                className={`py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? isDarkMode
                      ? 'bg-slate-800 text-rose-300'
                      : 'bg-white text-rose-700 shadow-sm'
                    : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Core Sculpt Sliders */}
      <div className={`space-y-2.5 pt-2 border-t ${borderCls}`}>
        {/* Volume */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className={`inline-flex items-center gap-1 ${labelCls}`}>
              <Volume2 size={11} /> Volume
            </span>
            <span className={`font-mono text-[11px] tabular-nums ${valueCls}`}>
              {Math.round(cfg.volume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.05}
            max={1.0}
            step={0.05}
            value={cfg.volume}
            onChange={e =>
              heartbeatAudioEngine.updateConfig({ volume: parseFloat(e.target.value) })
            }
            aria-label="Heartbeat volume"
            className="w-full accent-rose-500 cursor-pointer"
          />
        </div>

        {/* Pitch & Decay side-by-side for compact ergonomics */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className={labelCls}>Pitch</span>
              <span className={`font-mono text-[11px] tabular-nums ${valueCls}`}>
                {cfg.pitchHz} Hz
              </span>
            </div>
            <input
              type="range"
              min={40}
              max={960}
              step={2}
              value={cfg.pitchHz}
              onChange={e =>
                heartbeatAudioEngine.updateConfig({ pitchHz: parseInt(e.target.value, 10) })
              }
              aria-label="Heartbeat base pitch in Hertz"
              className="w-full accent-rose-500 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className={labelCls}>Decay</span>
              <span className={`font-mono text-[11px] tabular-nums ${valueCls}`}>
                {cfg.decayMs} ms
              </span>
            </div>
            <input
              type="range"
              min={35}
              max={320}
              step={5}
              value={cfg.decayMs}
              onChange={e =>
                heartbeatAudioEngine.updateConfig({ decayMs: parseInt(e.target.value, 10) })
              }
              aria-label="Heartbeat sound decay in milliseconds"
              className="w-full accent-rose-500 cursor-pointer"
            />
          </div>
        </div>

        {/* Tone Brightness & Stereo Pan side-by-side */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className={labelCls}>Tone</span>
              <span className={`font-mono text-[11px] tabular-nums ${valueCls}`}>
                {Math.round(cfg.toneWarmth * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={cfg.toneWarmth}
              onChange={e =>
                heartbeatAudioEngine.updateConfig({ toneWarmth: parseFloat(e.target.value) })
              }
              aria-label="Heartbeat tone brightness"
              className="w-full accent-rose-500 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className={labelCls}>Stereo Pan</span>
              <button
                type="button"
                onClick={() => heartbeatAudioEngine.updateConfig({ pan: 0 })}
                title="Click to recenter pan"
                className={`font-mono text-[11px] tabular-nums hover:underline ${valueCls}`}
              >
                {formatPan(cfg.pan)}
              </button>
            </div>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={cfg.pan}
              onChange={e =>
                heartbeatAudioEngine.updateConfig({ pan: parseFloat(e.target.value) })
              }
              aria-label="Heartbeat stereo pan"
              className="w-full accent-rose-500 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Lub-Dub (S1 + S2) Controls */}
      <div className={`space-y-2 pt-2 border-t ${borderCls}`}>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = !cfg.doubleBeat;
              heartbeatAudioEngine.updateConfig({ doubleBeat: next });
              if (!masterMuted && !isLooping) heartbeatAudioEngine.previewBeat(previewBpm);
            }}
            aria-pressed={cfg.doubleBeat}
            className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
              cfg.doubleBeat
                ? isDarkMode
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                  : 'bg-rose-50 border-rose-300 text-rose-800'
                : isDarkMode
                  ? 'border-slate-800 bg-slate-900/50 text-slate-400 hover:text-slate-200'
                  : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Lub-Dub</span>
            <span className="font-mono text-[10px]">{cfg.doubleBeat ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !cfg.hrPitchTrack;
              heartbeatAudioEngine.updateConfig({ hrPitchTrack: next });
              if (!masterMuted && !isLooping) heartbeatAudioEngine.previewBeat(previewBpm);
            }}
            aria-pressed={cfg.hrPitchTrack}
            title="Subtly shift pitch up as heart rate accelerates and down as it slows"
            className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
              cfg.hrPitchTrack
                ? isDarkMode
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                  : 'bg-cyan-50 border-cyan-300 text-cyan-800'
                : isDarkMode
                  ? 'border-slate-800 bg-slate-900/50 text-slate-400 hover:text-slate-200'
                  : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>BPM Pitch</span>
            <span className="font-mono text-[10px]">{cfg.hrPitchTrack ? 'ON' : 'OFF'}</span>
          </button>
        </div>

        {cfg.doubleBeat && (
          <div className="grid grid-cols-2 gap-3 pt-0.5">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className={labelCls}>S2 Gap</span>
                <span className={`font-mono text-[11px] tabular-nums ${valueCls}`}>
                  {cfg.s2DelayMs} ms
                </span>
              </div>
              <input
                type="range"
                min={120}
                max={360}
                step={5}
                value={cfg.s2DelayMs}
                onChange={e =>
                  heartbeatAudioEngine.updateConfig({ s2DelayMs: parseInt(e.target.value, 10) })
                }
                aria-label="S1 to S2 systolic delay in milliseconds"
                className="w-full accent-rose-500 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className={labelCls}>S2 Level</span>
                <span className={`font-mono text-[11px] tabular-nums ${valueCls}`}>
                  {Math.round(cfg.s2Ratio * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1.0}
                step={0.05}
                value={cfg.s2Ratio}
                onChange={e =>
                  heartbeatAudioEngine.updateConfig({ s2Ratio: parseFloat(e.target.value) })
                }
                aria-label="S2 dub loudness relative to S1 lub"
                className="w-full accent-rose-500 cursor-pointer"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
