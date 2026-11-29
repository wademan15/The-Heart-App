import React, { useState } from 'react';
import { Volume2, VolumeX, Headphones, Lock, Unlock, Save, Trash2, Play } from 'lucide-react';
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
  accentColor = '#06b6d4',
  disabled = false,
  isDarkMode,
  onChange
}) => (
  <div className={disabled ? 'opacity-45 pointer-events-none' : ''}>
    <div className="flex items-center justify-between text-[11px] mb-1">
      <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>{label}</span>
      <span className={`font-mono tabular-nums font-medium ${isDarkMode ? 'text-slate-200' : 'text-slate-900'}`}>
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
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className={`w-full h-1.5 rounded-lg appearance-none cursor-pointer ${
        isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
      }`}
      style={{ accentColor }}
    />
  </div>
);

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
  /** Intuitive lens: plain-language labels. */
  plain?: boolean;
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
  plain = false
}) => {
  const p = (a: string, b: string) => (plain ? a : b);
  const latticeKeys: Exclude<LatticeType, 'HEART'>[] = ['EARTH', 'COSMIC', 'FLOW', 'INSIGHT'];
  const meta = LATTICE_META[selectedLattice];
  const channels = CHANNELS_BY_TYPE[selectedLattice];
  const isStackMuted = !!stackMutes[selectedLattice];
  const isBinauralLocked = !!binauralLocks[selectedLattice];
  const beatHz = binauralFreqs[selectedLattice] ?? meta.defaultBeat;

  return (
    <div className="space-y-3">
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
              className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                active
                  ? isDarkMode
                    ? 'bg-slate-800 border-slate-600 text-slate-100'
                    : 'bg-white border-slate-300 text-slate-900 shadow-sm'
                  : isDarkMode
                    ? 'bg-slate-900/50 border-slate-800 text-slate-400 hover:text-slate-200'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold truncate">{item.label.split(' ')[0]}</span>
                <span
                  className="text-[10px] font-mono"
                  style={{ color: muted ? '#64748b' : item.color }}
                >
                  {muted ? 'Off' : 'On'}
                </span>
              </div>
              <div className="text-[10px] font-mono text-slate-500 truncate mt-0.5">{item.band}</div>
            </button>
          );
        })}
      </div>

      {/* Active Lattice Header & Binaural Beat Control */}
      <div
        className={`rounded-lg border p-3 space-y-3 ${
          isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className={`text-xs font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
              {meta.label}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              {plain ? `${meta.band} · a slightly different note in each ear` : `${meta.band} · Stereo Binaural Pair (L carrier / R carrier + Δf)`}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onToggleStackMute(selectedLattice)}
            className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              isStackMuted
                ? 'border-rose-500/40 text-rose-400 bg-rose-500/10'
                : isDarkMode
                  ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                  : 'border-emerald-300 text-emerald-700 bg-emerald-50'
            }`}
          >
            {isStackMuted ? p('Group off', 'Stack Muted') : p('Group on', 'Stack Active')}
          </button>
        </div>

        {/* Binaural Beat Row */}
        <div
          className={`rounded-md border p-2.5 space-y-2 ${
            isDarkMode ? 'bg-slate-950/60 border-slate-800/80' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
              <Headphones size={12} />
              {p('Ear-to-ear beat', 'Binaural Entrainment Offset')}
            </span>
            <button
              type="button"
              onClick={() => onToggleBinauralLock(selectedLattice)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                isBinauralLocked
                  ? isDarkMode
                    ? 'border-slate-700 text-slate-400'
                    : 'border-slate-300 text-slate-500'
                  : 'border-cyan-500/40 text-cyan-400 bg-cyan-500/10'
              }`}
            >
              {isBinauralLocked ? <Lock size={10} /> : <Unlock size={10} />}
              {isBinauralLocked ? p('Locked', 'Locked') : p('Unlocked', 'Unlock Tuning')}
            </button>
          </div>
          <PrecisionSlider
            label={p('Beat speed', 'Interaural Beat Δf')}
            valueLabel={plain ? `${beatHz.toFixed(1)} per sec` : `${beatHz.toFixed(2)} Hz`}
            value={beatHz}
            min={0.5}
            max={40}
            step={0.05}
            accentColor={meta.color}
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
            return (
              <div
                key={ch.id}
                className={`flex items-center gap-3 p-2 rounded-md border transition-colors ${
                  isLocked
                    ? isDarkMode
                      ? 'bg-cyan-500/10 border-cyan-500/40'
                      : 'bg-cyan-50 border-cyan-300'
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
                      ? 'border-rose-500/30 text-rose-400 bg-rose-500/10'
                      : isDarkMode
                        ? 'border-slate-700 text-slate-300 hover:text-white'
                        : 'border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                  title={muted ? p('Turn this note on', 'Unmute mode') : p('Turn this note off', 'Mute mode')}
                >
                  {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                </button>
                <div className="flex-1 min-w-0">
                  <PrecisionSlider
                    label={plain ? `${ch.name}${isLocked ? ' · in tune' : ''}` : `${ch.name} (${ch.freq.toFixed(2)} Hz${isLocked ? ' · Locked' : ''})`}
                    valueLabel={`${Math.round(vol * 100)}%`}
                    value={vol}
                    min={0}
                    max={1}
                    step={0.02}
                    accentColor={meta.color}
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
  presets: KickPreset[];
  activePresetId: string;
  onSelectPreset: (p: KickPreset) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
  isDarkMode: boolean;
  plain?: boolean;
}

export const KickDesignerPanel: React.FC<KickDesignerPanelProps> = ({
  config,
  onChange,
  volume,
  onVolumeChange,
  isMuted,
  onMuteToggle,
  onTestKick,
  presets,
  activePresetId,
  onSelectPreset,
  onSavePreset,
  onDeletePreset,
  isDarkMode,
  plain = false
}) => {
  const p = (a: string, b: string) => (plain ? a : b);
  const [draftName, setDraftName] = useState('');
  const [showSave, setShowSave] = useState(false);

  const update = <K extends keyof KickConfig>(key: K, val: KickConfig[K]) => {
    onChange({ ...config, [key]: val });
  };

  const isFactory = DEFAULT_KICK_PRESETS.some((p) => p.id === activePresetId);

  return (
    <div
      className={`rounded-lg border p-3 space-y-3 ${
        isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-[160px]">
          <select
            value={activePresetId}
            onChange={(e) => {
              const found = presets.find((p) => p.id === e.target.value);
              if (found) onSelectPreset(found);
            }}
            className={`flex-1 rounded-md border px-2.5 py-1.5 text-xs font-mono ${
              isDarkMode
                ? 'bg-slate-950 border-slate-700 text-slate-200'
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
            onClick={() => setShowSave((s) => !s)}
            className={`p-1.5 rounded-md border transition-colors ${
              isDarkMode
                ? 'border-slate-700 text-slate-300 hover:border-cyan-500/50'
                : 'border-slate-300 text-slate-600 hover:border-slate-400'
            }`}
            title={p('Save this heartbeat sound', 'Save kick preset')}
          >
            <Save size={13} />
          </button>
          {!isFactory && (
            <button
              type="button"
              onClick={() => onDeletePreset(activePresetId)}
              className="p-1.5 rounded-md border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
              title={p('Delete this saved sound', 'Delete custom preset')}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onMuteToggle}
            className={`px-2.5 py-1.5 rounded-md border text-[11px] font-medium ${
              isMuted
                ? 'border-rose-500/40 text-rose-400 bg-rose-500/10'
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
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium transition-colors"
          >
            <Play size={11} />
            {p('Play once', 'Trigger')}
          </button>
        </div>
      </div>

      {showSave && (
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder={p('Name this sound...', 'Preset name...')}
            className={`flex-1 rounded-md border px-2.5 py-1 text-xs ${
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
            className="px-3 py-1 rounded-md bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium"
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
          accentColor="#fb7185"
          disabled={isMuted}
          isDarkMode={isDarkMode}
          onChange={onVolumeChange}
        />
        <div className="flex items-end justify-between gap-2">
          <span className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>{p('Tone', 'Waveform')}</span>
          <div className="inline-flex rounded-md border border-slate-700/60 overflow-hidden">
            {(['sine', 'triangle'] as const).map((wf) => (
              <button
                key={wf}
                type="button"
                onClick={() => update('waveType', wf)}
                className={`px-3 py-1 text-[11px] font-medium capitalize transition-colors ${
                  config.waveType === wf
                    ? 'bg-rose-600 text-white'
                    : isDarkMode
                      ? 'bg-slate-900 text-slate-400 hover:text-slate-200'
                      : 'bg-white text-slate-600 hover:text-slate-900'
                }`}
              >
                {plain ? (wf === 'sine' ? 'smooth' : 'brighter') : wf}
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
          accentColor="#fb7185"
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
          accentColor="#fb7185"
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
          accentColor="#fb7185"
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
          accentColor="#f59e0b"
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
          accentColor="#38bdf8"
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
          accentColor="#f59e0b"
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
  plain = false
}) => {
  const p = (a: string, b: string) => (plain ? a : b);
  const [draftName, setDraftName] = useState('');
  const [showSave, setShowSave] = useState(false);

  const update = <K extends keyof ReverbConfig>(key: K, val: ReverbConfig[K]) => {
    onChange({ ...config, [key]: val });
  };

  const isFactory = DEFAULT_REVERB_PRESETS.some((p) => p.id === activePresetId);
  const aperturePct = isApertureActive ? Math.round(Math.max(0, Math.min(100, coherence))) : 100;

  return (
    <div className="space-y-3">
      {/* Coherence Aperture & ADSR */}
      <div
        className={`rounded-lg border p-3 space-y-3 ${
          isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className={`text-xs font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
              {p('Calm opens the sound', 'Coherence Aperture & Envelope')}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              {p('The calmer and steadier your heart, the clearer and brighter the sound gets', 'Lowpass gate opens smoothly from 300 Hz to 15 kHz as HRV coherence rises')}
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleAperture}
            className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 ${
              isApertureActive
                ? 'border-cyan-500/40 text-cyan-400 bg-cyan-500/10'
                : isDarkMode
                  ? 'border-slate-700 text-slate-400'
                  : 'border-slate-300 text-slate-600'
            }`}
          >
            {isApertureActive ? `${p('Following your calm', 'Auto Gate')} · ${aperturePct}%` : p('Always fully open', 'Bypassed (100%)')}
          </button>
        </div>

        <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
          <div
            className="h-full bg-cyan-500 transition-all duration-300"
            style={{ width: `${aperturePct}%` }}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <PrecisionSlider
            label={p('Fade in', 'Voice Attack')}
            valueLabel={`${attackTime.toFixed(2)} s`}
            value={attackTime}
            min={0.02}
            max={2.0}
            step={0.02}
            accentColor="#10b981"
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
            accentColor="#10b981"
            isDarkMode={isDarkMode}
            onChange={onReleaseChange}
          />
        </div>
      </div>

      {/* Reverb Impulse Designer */}
      <div
        className={`rounded-lg border p-3 space-y-3 ${
          isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex items-center gap-2">
          <select
            value={activePresetId}
            onChange={(e) => {
              const found = presets.find((p) => p.id === e.target.value);
              if (found) onSelectPreset(found);
            }}
            className={`flex-1 rounded-md border px-2.5 py-1.5 text-xs font-mono ${
              isDarkMode
                ? 'bg-slate-950 border-slate-700 text-slate-200'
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
            onClick={() => setShowSave((s) => !s)}
            className={`p-1.5 rounded-md border ${
              isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600'
            }`}
            title={p('Save this room sound', 'Save space preset')}
          >
            <Save size={13} />
          </button>
          {!isFactory && (
            <button
              type="button"
              onClick={() => onDeletePreset(activePresetId)}
              className="p-1.5 rounded-md border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
              title={p('Delete this saved room', 'Delete custom space')}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>

        {showSave && (
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder={p('Name this room...', 'Acoustic space name...')}
              className={`flex-1 rounded-md border px-2.5 py-1 text-xs ${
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
              className="px-3 py-1 rounded-md bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium"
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
            accentColor="#06b6d4"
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
            accentColor="#06b6d4"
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
            accentColor="#06b6d4"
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
            accentColor="#f59e0b"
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
            accentColor="#a855f7"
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
            accentColor="#ec4899"
            isDarkMode={isDarkMode}
            onChange={(v) => update('modulation', v)}
          />
        </div>
      </div>
    </div>
  );
};
