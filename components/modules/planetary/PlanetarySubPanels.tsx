import React, { useState } from 'react';
import { Volume2, VolumeX, Headphones, Lock, Unlock, Save, Trash2, Play } from 'lucide-react';
import type { ScienceLens } from '../../shared/DualLensCard';
import { useChartColors } from '../../../hooks/useChartColors';
import {
  BINAURAL_MAX_BEAT_HZ,
  apertureCutoffHz,
  octaveFoldCarrier
} from '../../../services/tunerDsp';
import {
  CHANNELS_BY_TYPE,
  DEFAULT_KICK_PRESETS,
  DEFAULT_REVERB_PRESETS,
  KickConfig,
  KickPreset,
  LATTICE_META,
  LatticeType,
  ReverbConfig,
  ReverbPreset
} from './planetaryTypes';

interface PrecisionSliderProps {
  label: string;
  valueLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  accentColor?: string;
  disabled?: boolean;
  isDarkMode: boolean;
  onChange: (val: number) => void;
}

export const PrecisionSlider: React.FC<PrecisionSliderProps> = ({
  label,
  valueLabel,
  value,
  min,
  max,
  step,
  accentColor,
  disabled = false,
  isDarkMode,
  onChange
}) => {
  const chart = useChartColors();
  return (
  <div className={`min-w-0 ${disabled ? 'opacity-45 pointer-events-none' : ''}`}>
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] mb-1 min-w-0">
      <span className={`min-w-0 break-words leading-snug ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
        {label}
      </span>
      <span className={`font-mono tabular-nums font-medium shrink-0 ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
        {valueLabel}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className={`w-full h-1.5 rounded-lg appearance-none cursor-pointer ${
        isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
      }`}
      style={{ accentColor: accentColor ?? chart.heart }}
    />
  </div>
  );
};

interface LatticeStackPanelProps {
  selectedLattice: Exclude<LatticeType, 'HEART'>;
  onSelectLattice: (t: Exclude<LatticeType, 'HEART'>) => void;
  stackMutes: Record<string, boolean>;
  onToggleStackMute: (t: string) => void;
  volumes: Record<string, number>;
  mutes: Record<string, boolean>;
  activeChannelId: string | null;
  binauralFreqs: Record<string, number>;
  binauralLocks: Record<string, boolean>;
  onVolumeChange: (id: string, val: number) => void;
  onMuteToggle: (id: string) => void;
  onBinauralChange: (type: string, val: number) => void;
  onToggleBinauralLock: (type: string) => void;
  isDarkMode: boolean;
  /** Intuitive lens fallback when `lens` is omitted. */
  plain?: boolean;
  /** Full tri-lens mode selector. */
  lens?: ScienceLens;
}

export const LatticeStackPanel: React.FC<LatticeStackPanelProps> = ({
  selectedLattice,
  onSelectLattice,
  stackMutes,
  onToggleStackMute,
  volumes,
  mutes,
  activeChannelId,
  binauralFreqs,
  binauralLocks,
  onVolumeChange,
  onMuteToggle,
  onBinauralChange,
  onToggleBinauralLock,
  isDarkMode,
  plain = false,
  lens: lensProp
}) => {
  const chart = useChartColors();
  const isIntuitive = lensProp ? lensProp === 'INTUITIVE' : plain;
  const p = (intuitive: string, empirical: string) =>
    isIntuitive ? intuitive : empirical;
  const toneText = (tone: (typeof LATTICE_META)[Exclude<LatticeType, 'HEART'>]['tone']) =>
    tone === 'heart'
      ? chart.heartText
      : tone === 'heartSoft'
        ? chart.heartSoftText
        : tone === 'breath'
          ? chart.breathText
          : chart.neutral;

  const latticeKeys: Exclude<LatticeType, 'HEART'>[] = ['EARTH', 'COSMIC', 'FLOW', 'INSIGHT'];
  const meta = LATTICE_META[selectedLattice];
  const channels = CHANNELS_BY_TYPE[selectedLattice];
  const isStackMuted = !!stackMutes[selectedLattice];
  const isBinauralLocked = !!binauralLocks[selectedLattice];
  const beatHz = binauralFreqs[selectedLattice] ?? meta.defaultBeat;
  const isIsochronic = beatHz > BINAURAL_MAX_BEAT_HZ;
  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="space-y-3 min-w-0">
      {/* Lattice Selector Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {latticeKeys.map((key) => {
          const item = LATTICE_META[key];
          const muted = !!stackMutes[key];
          const active = selectedLattice === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectLattice(key)}
              className={`px-2.5 py-2 rounded-lg border text-left transition-colors min-w-0 ${
                active
                  ? isDarkMode
                    ? 'bg-slate-800 border-slate-600 text-slate-100'
                    : 'bg-white border-slate-300 text-slate-900 shadow-sm'
                  : isDarkMode
                    ? 'bg-slate-900/50 border-slate-800 text-slate-400 hover:text-slate-200'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:text-slate-900'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-[11px] font-semibold leading-snug break-words">
                  {item.label.split(' ')[0]}
                </span>
                <span
                  className="text-[10px] shrink-0"
                  style={{ color: muted ? chart.muted : toneText(item.tone) }}
                >
                  {muted ? 'Off' : 'On'}
                </span>
              </div>
              <div className={`text-[10px] leading-snug break-words mt-0.5 ${subtle}`}>
                {item.band}
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Lattice Header & Binaural Beat Control */}
      <div
        className={`rounded-lg border p-3 space-y-3 min-w-0 ${
          isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
          <div className="min-w-[min(210px,100%)] flex-1">
            <div className={`text-xs font-semibold leading-snug break-words ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
              {meta.label}
            </div>
            <div className={`text-[11px] leading-snug break-words mt-0.5 ${subtle}`}>
              {isIntuitive
                ? isIsochronic
                  ? `${meta.band} · gentle volume pulsing (too fast for ear-to-ear beats)`
                  : `${meta.band} · slightly different soft tone in each ear (use headphones)`
                : `${meta.band} · ${meta.auditoryNote}`}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onToggleStackMute(selectedLattice)}
            className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              isStackMuted
                ? isDarkMode
                  ? 'border-amber-500/40 text-amber-400 bg-amber-500/10'
                  : 'border-amber-400 text-amber-700 bg-amber-50'
                : isDarkMode
                  ? 'border-teal-500/40 text-teal-300 bg-teal-500/10'
                  : 'border-teal-400 text-teal-800 bg-teal-50'
            }`}
          >
            {isStackMuted ? p('Group off', 'Stack Muted') : p('Group on', 'Stack Active')}
          </button>
        </div>

        {/* Binaural / Isochronic Beat Row */}
        <div
          className={`rounded-md border p-2.5 space-y-2 min-w-0 ${
            isDarkMode ? 'bg-slate-950/60 border-slate-800/80' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`inline-flex flex-wrap items-center gap-1.5 text-[11px] font-medium ${subtle}`}>
              <Headphones size={12} className="shrink-0" />
              <span>{p('Ear-to-ear beat', 'Binaural / AM Offset')}</span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded border ${
                  isIsochronic
                    ? isDarkMode
                      ? 'border-amber-500/35 text-amber-300 bg-amber-500/10'
                      : 'border-amber-400 text-amber-800 bg-amber-50'
                    : isDarkMode
                      ? 'border-cyan-500/35 text-cyan-300 bg-cyan-500/10'
                      : 'border-cyan-400 text-cyan-800 bg-cyan-50'
                }`}
              >
                {isIsochronic
                  ? p('Pulse AM', 'Isochronic AM (>30 Hz)')
                  : p('Stereo L/R', 'Binaural L/R (<=30 Hz)')}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onToggleBinauralLock(selectedLattice)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                isBinauralLocked
                  ? isDarkMode
                    ? 'border-slate-700 text-slate-300'
                    : 'border-slate-300 text-slate-700'
                  : isDarkMode
                    ? 'border-cyan-500/40 text-cyan-300 bg-cyan-500/10'
                    : 'border-cyan-400 text-cyan-800 bg-cyan-50'
              }`}
            >
              {isBinauralLocked ? <Lock size={10} /> : <Unlock size={10} />}
              {isBinauralLocked ? 'Locked' : p('Unlocked', 'Tuning Unlocked')}
            </button>
          </div>
          <PrecisionSlider
            label={p('Beat speed', 'Modulation / Interaural df')}
            valueLabel={isIntuitive ? `${beatHz.toFixed(1)} per sec` : `${beatHz.toFixed(2)} Hz`}
            value={beatHz}
            min={0.5}
            max={40}
            step={0.05}
            accentColor={chart[meta.tone]}
            disabled={isBinauralLocked}
            isDarkMode={isDarkMode}
            onChange={(val) => onBinauralChange(selectedLattice, val)}
          />
        </div>

        {/* 5 Harmonic Modes */}
        <div className="space-y-2">
          {channels.map((ch) => {
            const vol = volumes[ch.id] ?? ch.defaultVol;
            const muted = !!mutes[ch.id];
            const isLocked = activeChannelId === ch.id;
            const carrierHz = octaveFoldCarrier(ch.freq);
            return (
              <div
                key={ch.id}
                className={`flex items-center gap-2.5 sm:gap-3 p-2 rounded-md border transition-colors min-w-0 ${
                  isLocked
                    ? isDarkMode
                      ? 'bg-cyan-500/10 border-cyan-500/40'
                      : 'bg-cyan-50 border-cyan-400'
                    : isDarkMode
                      ? 'bg-slate-950/40 border-slate-800/70'
                      : 'bg-white border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onMuteToggle(ch.id)}
                  className={`p-1.5 rounded-md border shrink-0 transition-colors ${
                    muted
                      ? isDarkMode
                        ? 'border-amber-500/30 text-amber-400 bg-amber-500/10'
                        : 'border-amber-300 text-amber-700 bg-amber-50'
                      : isDarkMode
                        ? 'border-slate-700 text-slate-300 hover:text-white'
                        : 'border-slate-300 text-slate-700 hover:text-slate-950'
                  }`}
                  title={muted ? p('Turn this note on', 'Unmute mode') : p('Turn this note off', 'Mute mode')}
                  aria-label={muted ? `Unmute ${ch.name}` : `Mute ${ch.name}`}
                >
                  {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                </button>
                <div className="flex-1 min-w-0">
                  <PrecisionSlider
                    label={
                      isIntuitive
                        ? `${ch.name}${isLocked ? ' · in tune' : ''}`
                        : `${ch.name} (${ch.freq.toFixed(2)} Hz · carrier ${carrierHz.toFixed(0)} Hz${isLocked ? ' · Locked' : ''})`
                    }
                    valueLabel={`${Math.round(vol * 100)}%`}
                    value={vol}
                    min={0}
                    max={1}
                    step={0.02}
                    accentColor={chart[meta.tone]}
                    disabled={muted || isStackMuted}
                    isDarkMode={isDarkMode}
                    onChange={(v) => onVolumeChange(ch.id, v)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface KickDesignerPanelProps {
  config: KickConfig;
  onChange: (cfg: KickConfig) => void;
  volume: number;
  onVolumeChange: (v: number) => void;
  isMuted: boolean;
  onMuteToggle: () => void;
  onTestKick: () => void;
  masterMuted?: boolean;
  presets: KickPreset[];
  activePresetId: string;
  onSelectPreset: (p: KickPreset) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
  isDarkMode: boolean;
  plain?: boolean;
  lens?: ScienceLens;
}

export const KickDesignerPanel: React.FC<KickDesignerPanelProps> = ({
  config,
  onChange,
  volume,
  onVolumeChange,
  isMuted,
  onMuteToggle,
  onTestKick,
  masterMuted = false,
  presets,
  activePresetId,
  onSelectPreset,
  onSavePreset,
  onDeletePreset,
  isDarkMode,
  plain = false,
  lens: lensProp
}) => {
  const chart = useChartColors();
  const isIntuitive = lensProp ? lensProp === 'INTUITIVE' : plain;
  const p = (a: string, b: string) => (isIntuitive ? a : b);
  const [draftName, setDraftName] = useState('');
  const [showSave, setShowSave] = useState(false);

  const update = <K extends keyof KickConfig>(key: K, val: KickConfig[K]) => {
    onChange({ ...config, [key]: val });
  };

  const isFactory = DEFAULT_KICK_PRESETS.some((item) => item.id === activePresetId);

  return (
    <div
      className={`rounded-lg border p-3 space-y-3 min-w-0 ${
        isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 flex-1 min-w-[160px]">
          <select
            value={activePresetId}
            onChange={(e) => {
              const found = presets.find((item) => item.id === e.target.value);
              if (found) onSelectPreset(found);
            }}
            aria-label={p('Heartbeat thump patch', 'Cardiac kick synth patch')}
            className={`flex-1 min-w-0 rounded-md border px-2.5 py-1.5 text-xs ${
              isDarkMode
                ? 'bg-slate-950 border-slate-700 text-slate-200'
                : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            {presets.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowSave((s) => !s)}
            className={`p-1.5 rounded-md border shrink-0 transition-colors ${
              isDarkMode
                ? 'border-slate-700 text-slate-300 hover:border-cyan-500/50'
                : 'border-slate-300 text-slate-700 hover:border-slate-400'
            }`}
            title={p('Save this heartbeat sound patch', 'Save kick sound patch')}
          >
            <Save size={13} />
          </button>
          {!isFactory && (
            <button
              type="button"
              onClick={() => onDeletePreset(activePresetId)}
              className={`p-1.5 rounded-md border shrink-0 ${
                isDarkMode
                  ? 'border-amber-500/30 text-amber-400 hover:bg-amber-500/10'
                  : 'border-amber-300 text-amber-700 hover:bg-amber-50'
              }`}
              title={p('Delete this saved sound patch', 'Delete custom kick patch')}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onMuteToggle}
            className={`px-2.5 py-1.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${
              isMuted
                ? isDarkMode
                  ? 'border-amber-500/40 text-amber-400 bg-amber-500/10'
                  : 'border-amber-400 text-amber-700 bg-amber-50'
                : isDarkMode
                  ? 'border-slate-700 text-slate-300'
                  : 'border-slate-300 text-slate-700'
            }`}
          >
            {isMuted ? p('Off', 'Muted') : p('On', 'Active')}
          </button>
          <button
            type="button"
            onClick={onTestKick}
            disabled={masterMuted}
            title={
              masterMuted
                ? 'Global master audio is muted'
                : p('Preview one heartbeat thump without starting the continuous hum', 'Play one-shot kick preview')
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[11px] font-medium transition-colors whitespace-nowrap"
          >
            <Play size={11} />
            {masterMuted ? 'Master Muted' : p('Play once', 'Preview Kick')}
          </button>
        </div>
      </div>

      {showSave && (
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <input
            type="text"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder={p('Name this sound patch...', 'Kick patch name...')}
            className={`flex-1 min-w-[140px] rounded-md border px-2.5 py-1 text-xs ${
              isDarkMode
                ? 'bg-slate-950 border-slate-700 text-slate-100'
                : 'bg-white border-slate-300 text-slate-900'
            }`}
          />
          <button
            type="button"
            onClick={() => {
              if (!draftName.trim()) return;
              onSavePreset(draftName.trim());
              setDraftName('');
              setShowSave(false);
            }}
            className="px-3 py-1 rounded-md bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium shrink-0"
          >
            Save
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <PrecisionSlider
          label={p('Heartbeat volume', 'Kick Master Level')}
          valueLabel={`${Math.round(volume * 100)}%`}
          value={volume}
          min={0}
          max={1}
          step={0.02}
          accentColor={chart.heart}
          disabled={isMuted}
          isDarkMode={isDarkMode}
          onChange={onVolumeChange}
        />
        <div className="flex flex-wrap items-end justify-between gap-2 min-w-0">
          <span className={`text-[11px] ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
            {p('Tone', 'Waveform')}
          </span>
          <div
            className={`inline-flex rounded-md border overflow-hidden shrink-0 ${
              isDarkMode ? 'border-slate-700/80' : 'border-slate-300'
            }`}
          >
            {(['sine', 'triangle'] as const).map((wf) => (
              <button
                key={wf}
                type="button"
                onClick={() => update('waveType', wf)}
                className={`px-3 py-1 text-[11px] font-medium capitalize transition-colors ${
                  config.waveType === wf
                    ? 'bg-cyan-600 text-white'
                    : isDarkMode
                      ? 'bg-slate-900 text-slate-400 hover:text-slate-200'
                      : 'bg-white text-slate-700 hover:text-slate-900'
                }`}
              >
                {isIntuitive ? (wf === 'sine' ? 'smooth' : 'brighter') : wf}
              </button>
            ))}
          </div>
        </div>
        <PrecisionSlider
          label={p('Pitch', 'Fundamental Tune')}
          valueLabel={`${config.baseFreq.toFixed(0)} Hz`}
          value={config.baseFreq}
          min={30}
          max={80}
          step={1}
          accentColor={chart.heart}
          isDarkMode={isDarkMode}
          onChange={(v) => update('baseFreq', v)}
        />
        <PrecisionSlider
          label={p('Pitch drop', 'Pitch Sweep Decay')}
          valueLabel={`${Math.round(config.pitchDecay * 1000)} ms`}
          value={config.pitchDecay}
          min={0.01}
          max={0.3}
          step={0.01}
          accentColor={chart.heart}
          isDarkMode={isDarkMode}
          onChange={(v) => update('pitchDecay', v)}
        />
        <PrecisionSlider
          label={p('Length', 'Body Decay')}
          valueLabel={`${Math.round(config.ampDecay * 1000)} ms`}
          value={config.ampDecay}
          min={0.1}
          max={1.4}
          step={0.05}
          accentColor={chart.heart}
          isDarkMode={isDarkMode}
          onChange={(v) => update('ampDecay', v)}
        />
        <PrecisionSlider
          label={p('Click', 'Valve Transient Click')}
          valueLabel={`${Math.round(config.clickLevel * 100)}%`}
          value={config.clickLevel}
          min={0}
          max={0.5}
          step={0.02}
          accentColor={chart.heart}
          isDarkMode={isDarkMode}
          onChange={(v) => update('clickLevel', v)}
        />
        <PrecisionSlider
          label={p('Brightness', 'Lowpass Cutoff')}
          valueLabel={`${config.lpfCutoff.toFixed(0)} Hz`}
          value={config.lpfCutoff}
          min={150}
          max={4500}
          step={50}
          accentColor={chart.heart}
          isDarkMode={isDarkMode}
          onChange={(v) => update('lpfCutoff', v)}
        />
        <PrecisionSlider
          label={p('Warmth', 'Harmonic Warmth')}
          valueLabel={`${config.saturation.toFixed(0)}%`}
          value={config.saturation}
          min={0}
          max={100}
          step={2}
          accentColor={chart.heart}
          isDarkMode={isDarkMode}
          onChange={(v) => update('saturation', v)}
        />
      </div>
    </div>
  );
};

interface ReverbDesignerPanelProps {
  config: ReverbConfig;
  onChange: (cfg: ReverbConfig) => void;
  presets: ReverbPreset[];
  activePresetId: string;
  onSelectPreset: (p: ReverbPreset) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
  attackTime: number;
  releaseTime: number;
  onAttackChange: (v: number) => void;
  onReleaseChange: (v: number) => void;
  isApertureActive: boolean;
  onToggleAperture: () => void;
  coherence: number;
  isDarkMode: boolean;
  plain?: boolean;
  lens?: ScienceLens;
}

export const ReverbDesignerPanel: React.FC<ReverbDesignerPanelProps> = ({
  config,
  onChange,
  presets,
  activePresetId,
  onSelectPreset,
  onSavePreset,
  onDeletePreset,
  attackTime,
  releaseTime,
  onAttackChange,
  onReleaseChange,
  isApertureActive,
  onToggleAperture,
  coherence,
  isDarkMode,
  plain = false,
  lens: lensProp
}) => {
  const chart = useChartColors();
  const isIntuitive = lensProp ? lensProp === 'INTUITIVE' : plain;
  const p = (a: string, b: string) => (isIntuitive ? a : b);
  const [draftName, setDraftName] = useState('');
  const [showSave, setShowSave] = useState(false);

  const update = <K extends keyof ReverbConfig>(key: K, val: ReverbConfig[K]) => {
    onChange({ ...config, [key]: val });
  };

  const isFactory = DEFAULT_REVERB_PRESETS.some((item) => item.id === activePresetId);
  const aperturePct = isApertureActive ? Math.round(Math.max(0, Math.min(100, coherence))) : 100;
  const liveCutoffHz = apertureCutoffHz(coherence, isApertureActive);
  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="space-y-3 min-w-0">
      {/* Coherence Aperture & ADSR */}
      <div
        className={`rounded-lg border p-3 space-y-3 min-w-0 ${
          isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
          <div className="min-w-[min(210px,100%)] flex-1">
            <div className={`text-xs font-semibold leading-snug break-words ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
              {p('Calm opens the sound', 'Coherence Aperture & Envelope')}
            </div>
            <div className={`text-[11px] leading-snug break-words mt-0.5 ${subtle}`}>
              {isIntuitive
                ? 'The calmer and steadier your heart, the clearer and brighter the sound gets'
                : `Lowpass gate scales 300 Hz -> 15 kHz with HRV coherence (live f_c: ${
                    liveCutoffHz >= 1000 ? `${(liveCutoffHz / 1000).toFixed(2)} kHz` : `${Math.round(liveCutoffHz)} Hz`
                  })`}
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleAperture}
            className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 ${
              isApertureActive
                ? isDarkMode
                  ? 'border-cyan-500/40 text-cyan-300 bg-cyan-500/10'
                  : 'border-cyan-400 text-cyan-800 bg-cyan-50'
                : isDarkMode
                  ? 'border-slate-700 text-slate-300'
                  : 'border-slate-300 text-slate-700'
            }`}
          >
            {isApertureActive ? `${p('Following your calm', 'Auto Gate')} · ${aperturePct}%` : p('Always fully open', 'Bypassed (100%)')}
          </button>
        </div>

        <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
          <div
            className="h-full bg-teal-500 transition-all duration-300"
            style={{ width: `${aperturePct}%` }}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <PrecisionSlider
            label={p('Fade in', 'Voice Attack')}
            valueLabel={`${attackTime.toFixed(2)} s`}
            value={attackTime}
            min={0.02}
            max={2.0}
            step={0.02}
            accentColor={chart.heart}
            isDarkMode={isDarkMode}
            onChange={onAttackChange}
          />
          <PrecisionSlider
            label={p('Fade out', 'Voice Release')}
            valueLabel={`${releaseTime.toFixed(2)} s`}
            value={releaseTime}
            min={0.1}
            max={4.0}
            step={0.1}
            accentColor={chart.heart}
            isDarkMode={isDarkMode}
            onChange={onReleaseChange}
          />
        </div>
      </div>

      {/* Reverb Impulse Designer */}
      <div
        className={`rounded-lg border p-3 space-y-3 min-w-0 ${
          isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
          <select
            value={activePresetId}
            onChange={(e) => {
              const found = presets.find((item) => item.id === e.target.value);
              if (found) onSelectPreset(found);
            }}
            aria-label={p('Room sound patch', 'Acoustic reverb patch')}
            className={`flex-1 min-w-0 rounded-md border px-2.5 py-1.5 text-xs ${
              isDarkMode
                ? 'bg-slate-950 border-slate-700 text-slate-200'
                : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            {presets.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowSave((s) => !s)}
            className={`p-1.5 rounded-md border shrink-0 ${
              isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
            }`}
            title={p('Save this room sound patch', 'Save acoustic space patch')}
          >
            <Save size={13} />
          </button>
          {!isFactory && (
            <button
              type="button"
              onClick={() => onDeletePreset(activePresetId)}
              className={`p-1.5 rounded-md border shrink-0 ${
                isDarkMode
                  ? 'border-amber-500/30 text-amber-400 hover:bg-amber-500/10'
                  : 'border-amber-300 text-amber-700 hover:bg-amber-50'
              }`}
              title={p('Delete this saved room patch', 'Delete custom space patch')}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>

        {showSave && (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <input
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder={p('Name this room patch...', 'Acoustic space patch name...')}
              className={`flex-1 min-w-[140px] rounded-md border px-2.5 py-1 text-xs ${
                isDarkMode
                  ? 'bg-slate-950 border-slate-700 text-slate-100'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
            />
            <button
              type="button"
              onClick={() => {
                if (!draftName.trim()) return;
                onSavePreset(draftName.trim());
                setDraftName('');
                setShowSave(false);
              }}
              className="px-3 py-1 rounded-md bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium shrink-0"
            >
              Save
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <PrecisionSlider
            label={p('Echo amount', 'Wet Mix')}
            valueLabel={`${Math.round(config.wetness * 100)}%`}
            value={config.wetness}
            min={0}
            max={1}
            step={0.02}
            accentColor={chart.heart}
            isDarkMode={isDarkMode}
            onChange={(v) => update('wetness', v)}
          />
          <PrecisionSlider
            label={p('Echo length', 'Decay Tail')}
            valueLabel={`${config.decay.toFixed(1)} s`}
            value={config.decay}
            min={0.4}
            max={8.0}
            step={0.2}
            accentColor={chart.heart}
            isDarkMode={isDarkMode}
            onChange={(v) => update('decay', v)}
          />
          <PrecisionSlider
            label={p('Echo delay', 'Pre-Delay')}
            valueLabel={`${config.preDelay.toFixed(0)} ms`}
            value={config.preDelay}
            min={0}
            max={180}
            step={5}
            accentColor={chart.heart}
            isDarkMode={isDarkMode}
            onChange={(v) => update('preDelay', v)}
          />
          <PrecisionSlider
            label={p('Softness', 'HF Damping')}
            valueLabel={`${(config.damping / 1000).toFixed(1)} kHz`}
            value={config.damping}
            min={800}
            max={16000}
            step={200}
            accentColor={chart.heart}
            isDarkMode={isDarkMode}
            onChange={(v) => update('damping', v)}
          />
          <PrecisionSlider
            label={p('Smoothness', 'Diffusion')}
            valueLabel={`${Math.round(config.diffusion * 100)}%`}
            value={config.diffusion}
            min={0.1}
            max={1.0}
            step={0.05}
            accentColor={chart.heart}
            isDarkMode={isDarkMode}
            onChange={(v) => update('diffusion', v)}
          />
          <PrecisionSlider
            label={p('Shimmer', 'Chorus Modulation')}
            valueLabel={`${Math.round(config.modulation * 100)}%`}
            value={config.modulation}
            min={0}
            max={1.0}
            step={0.05}
            accentColor={chart.heart}
            isDarkMode={isDarkMode}
            onChange={(v) => update('modulation', v)}
          />
        </div>
      </div>
    </div>
  );
};
