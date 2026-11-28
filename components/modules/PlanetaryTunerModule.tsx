import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Globe, Volume2, VolumeX, Power, Save, Trash2 } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel } from '../shared/DualLensCard';
import { AlphaMetrics } from '../../types';
import { audioArbiter } from '../../services/audioArbiter';
import {
  DEFAULT_KICK_CONFIG,
  DEFAULT_KICK_PRESETS,
  DEFAULT_REVERB_CONFIG,
  DEFAULT_REVERB_PRESETS,
  GENTLE_EARTH_PRESET,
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
  KickDesignerPanel,
  LatticeStackPanel,
  PrecisionSlider,
  ReverbDesignerPanel
} from './planetary/PlanetarySubPanels';

interface Props {
  metrics: AlphaMetrics;
  bpm: number;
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

export const PlanetaryTunerModule: React.FC<Props> = ({
  bpm: externalBpm,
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
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [isSimulatingBpm, setIsSimulatingBpm] = useState(false);
  const [localBpm, setLocalBpm] = useState(60);
  const [activeTab, setActiveTab] = useState<ConsoleTab>('LATTICE');
  const [selectedLattice, setSelectedLattice] = useState<Exclude<LatticeType, 'HEART'>>('EARTH');
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);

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

  const lastBeatSecRef = useRef<number>(0);
  const prevWinnerRef = useRef<string | null>(null);

  // Sync volatile state into a single ref for zero-churn CanvasStage rendering
  const liveRef = useRef({
    volumes,
    mutes,
    stackMutes,
    isSimulatingBpm,
    localBpm,
    externalBpm,
    attackTime,
    releaseTime,
    coherence,
    isApertureActive,
    kickConfig,
    audioEnabled,
    isDarkMode
  });
  liveRef.current = {
    volumes,
    mutes,
    stackMutes,
    isSimulatingBpm,
    localBpm,
    externalBpm,
    attackTime,
    releaseTime,
    coherence,
    isApertureActive,
    kickConfig,
    audioEnabled,
    isDarkMode
  };

  // Load saved localStorage presets once
  useEffect(() => {
    try {
      const saved = localStorage.getItem('ppl_presets');
      if (saved) {
        const parsed = JSON.parse(saved) as PlanetaryPreset[];
        const custom = parsed.filter((p) => p.id !== GENTLE_EARTH_PRESET.id);
        setPresets([GENTLE_EARTH_PRESET, ...custom]);
      }
      const savedKicks = localStorage.getItem('ppl_kick_presets');
      if (savedKicks) setKickPresets(JSON.parse(savedKicks));
      const savedReverbs = localStorage.getItem('ppl_reverb_presets');
      if (savedReverbs) setReverbPresets(JSON.parse(savedReverbs));
    } catch {
      // Ignore malformed storage
    }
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

  // Start / Stop Web Audio engine cleanly
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    if (audioEnabled && isPowered) {
      eng.start(reverbConfig, binauralFreqs);
      lastBeatSecRef.current = eng.currentTime;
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
    localStorage.setItem('ppl_presets', JSON.stringify(next));
    setPresetDraftName('');
    setShowPresetSave(false);
  };

  const deleteMasterPreset = (presetId: string) => {
    if (presetId === GENTLE_EARTH_PRESET.id) return;
    const next = presets.filter((p) => p.id !== presetId);
    setPresets(next);
    localStorage.setItem('ppl_presets', JSON.stringify(next));
    if (activePresetId === presetId) applyMasterPreset(GENTLE_EARTH_PRESET);
  };

  // Retina Harmonic Lattice Canvas + Beat-Driven Synth Trigger
  const drawLattice = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const s = liveRef.current;
    const eng = engineRef.current;
    const nowSec = eng?.isRunning ? eng.currentTime : performance.now() / 1000;
    if (nowSec < lastBeatSecRef.current) lastBeatSecRef.current = nowSec;

    const effectiveBpm = s.isSimulatingBpm ? s.localBpm : s.externalBpm || 0;
    const hasSignal = effectiveBpm > 25;

    let winnerId: string | null = null;
    if (hasSignal) {
      const beatInterval = 60 / effectiveBpm;
      if (nowSec - lastBeatSecRef.current >= beatInterval) {
        lastBeatSecRef.current = nowSec;
        if (s.audioEnabled && eng?.isRunning) {
          eng.triggerKick(
            s.kickConfig,
            s.volumes['HEART_KICK'] ?? 0.8,
            !!s.stackMutes['HEART'] || !!s.mutes['HEART_KICK']
          );
        }
      }

      const exciterHz = effectiveBpm / 60;
      const hits: { id: string; type: LatticeType }[] = [];
      for (const ch of LATTICE_CHANNELS) {
        if (s.mutes[ch.id] || s.stackMutes[ch.type]) continue;
        const ratio = ch.freq / exciterHz;
        if (Math.abs(ratio - Math.round(ratio)) < 0.055) {
          hits.push({ id: ch.id, type: ch.type });
        }
      }

      const priority: LatticeType[] = ['EARTH', 'COSMIC', 'FLOW', 'INSIGHT'];
      for (const p of priority) {
        const hit = hits.find((h) => h.type === p);
        if (hit) {
          winnerId = hit.id;
          break;
        }
      }

      if (s.audioEnabled && eng?.isRunning) {
        eng.updateAperture(s.coherence, s.isApertureActive);
        eng.updateVoiceGates(winnerId, s.volumes, s.attackTime, s.releaseTime);
      }
    } else if (s.audioEnabled && eng?.isRunning) {
      eng.silenceAllVoices();
    }

    // Only update React state when locked harmonic channel ACTUALLY changes (zero 60fps churn!)
    if (winnerId !== prevWinnerRef.current) {
      prevWinnerRef.current = winnerId;
      setActiveChannelId(winnerId);
    }

    // --- DRAW RETINA PLANETARY LATTICE ---
    ctx.fillStyle = s.isDarkMode ? '#050811' : '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const maxR = Math.min(width, height) * 0.44;
    const maxFreq = 52;

    // Cardiac pulse ripple
    if (hasSignal && !s.stackMutes['HEART']) {
      const beatProgress = Math.min(1, Math.max(0, (nowSec - lastBeatSecRef.current) / (60 / effectiveBpm)));
      for (let i = 0; i < 2; i++) {
        const r = beatProgress * maxR * (1 - i * 0.14);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(1, r), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(244,63,94,${(1 - beatProgress) * 0.45})`;
        ctx.lineWidth = 1.75;
        ctx.stroke();
      }
    }

    // Concentric Harmonic Rings
    for (const ch of LATTICE_CHANNELS) {
      if (s.stackMutes[ch.type] && ch.id !== winnerId) continue;
      const r = (ch.freq / maxFreq) * maxR;
      const color = LATTICE_META[ch.type as Exclude<LatticeType, 'HEART'>]?.color || '#38bdf8';
      const isWinner = ch.id === winnerId;

      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(2, r), 0, Math.PI * 2);
      if (isWinner) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.globalAlpha = 0.95;
        ctx.setLineDash([]);
        ctx.stroke();

        // Harmonic standing-wave wobble ring
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(2, r + Math.sin(elapsed * 8) * 3), 0, Math.PI * 2);
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.45;
        ctx.stroke();
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.globalAlpha = s.isDarkMode ? 0.2 : 0.25;
        if (ch.type === 'EARTH') ctx.setLineDash([4, 4]);
        else if (ch.type === 'COSMIC') ctx.setLineDash([2, 6]);
        else if (ch.type === 'FLOW') ctx.setLineDash([1, 4]);
        else ctx.setLineDash([]);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    // Core Planetary Cavity Sphere
    const coreR = 14;
    const coreGrad = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, coreR);
    coreGrad.addColorStop(0, '#38bdf8');
    coreGrad.addColorStop(0.55, '#0284c7');
    coreGrad.addColorStop(1, '#1e3a8a');
    ctx.beginPath();
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx.fillStyle = coreGrad;
    ctx.fill();

    // Subtle latitude meridian
    ctx.beginPath();
    ctx.ellipse(cx, cy, coreR, coreR * 0.35, 0.2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // HUD Caption
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = s.isDarkMode ? '#94a3b8' : '#475569';
    ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
    const winnerObj = winnerId ? LATTICE_CHANNELS.find((c) => c.id === winnerId) : null;
    const hudText = !hasSignal
      ? 'WAITING FOR CARDIAC EXCITER SIGNAL'
      : winnerObj
        ? `LOCKED · ${winnerObj.name} (${winnerObj.freq.toFixed(2)} Hz)`
        : `EXCITER ${(effectiveBpm / 60).toFixed(2)} Hz · DRIFTING BETWEEN LATTICE MODES`;
    ctx.fillText(hudText, cx, height - 10);
  }, []);

  const displayBpm = isSimulatingBpm ? localBpm : externalBpm || 0;
  const activeChannel = activeChannelId ? LATTICE_CHANNELS.find((c) => c.id === activeChannelId) : null;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Planetary Phase Lock"
      subtitle="Binaural Schumann & Cardiac Synth Console"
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
          {activeChannel ? `${activeChannel.freq.toFixed(2)} Hz Lock` : `${displayBpm.toFixed(1)} BPM`}
        </span>
      }
      customControls={
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setAudioEnabled((prev) => !prev);
          }}
          className={`w-6 h-6 rounded-md border flex items-center justify-center transition-colors ${
            audioEnabled
              ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-400'
              : `${mode.modalBorder} text-slate-400 hover:text-slate-200`
          }`}
          title={audioEnabled ? 'Mute Planetary Synth' : 'Enable Planetary Synth'}
        >
          {audioEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
        </button>
      }
    >
      <div className="space-y-4">
        {/* Top Preset & Exciter Source Strip */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          {/* Master Preset Selector */}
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
              title="Save master profile"
            >
              <Save size={13} />
            </button>
            {activePresetId !== GENTLE_EARTH_PRESET.id && (
              <button
                type="button"
                onClick={() => deleteMasterPreset(activePresetId)}
                className="p-1.5 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                title="Delete master profile"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>

          {/* Live / Local Exciter Toggle */}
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
            >
              <Power size={12} />
              {isSimulatingBpm ? 'Manual BPM' : 'Live HR Feed'}
            </button>
            <div className="flex-1 min-w-0">
              <PrecisionSlider
                label="Exciter"
                valueLabel={`${displayBpm.toFixed(1)} BPM`}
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
              placeholder="Profile name (e.g. Deep Schumann)..."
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
              Save Profile
            </button>
          </div>
        )}

        {/* Retina Planetary Lattice Stage */}
        <div
          className={`h-52 w-full rounded-lg border overflow-hidden ${
            isDarkMode ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <CanvasStage
            onDraw={drawLattice}
            isMinimized={isMinimized}
            isPowered={isPowered}
            maxFps={60}
            ariaLabel="Planetary harmonic lattice rings"
          />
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
              { id: 'LATTICE', label: 'Harmonic Lattice' },
              { id: 'KICK', label: 'Cardiac Kick' },
              { id: 'SPACE', label: 'Aperture & Reverb' }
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
              localStorage.setItem('ppl_kick_presets', JSON.stringify(next));
            }}
            onDeletePreset={(pid) => {
              const next = kickPresets.filter((p) => p.id !== pid);
              setKickPresets(next);
              localStorage.setItem('ppl_kick_presets', JSON.stringify(next));
              const fallback = next[0] || DEFAULT_KICK_PRESETS[0];
              setActiveKickPresetId(fallback.id);
              setKickConfig(fallback.config);
            }}
            isDarkMode={isDarkMode}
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
              localStorage.setItem('ppl_reverb_presets', JSON.stringify(next));
            }}
            onDeletePreset={(pid) => {
              const next = reverbPresets.filter((p) => p.id !== pid);
              setReverbPresets(next);
              localStorage.setItem('ppl_reverb_presets', JSON.stringify(next));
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
          />
        )}

        <DualLensPanel
          classicalTitle="Coherence-Gated Binaural Synthesis"
          classicalBody="Maps cardiac frequency (HR/60 Hz) onto integer-harmonic oscillator banks with true stereo interaural frequency offsets (L carrier / R carrier + Δf) routed through an HRV-coherence-gated lowpass aperture and procedural convolver reverb."
          classicalFormula="Lock Criterion: |f_lattice / (BPM / 60) − round(·)| < 0.055 · f_c = 300 + C^2.5 · 14.7 kHz"
          frontierTitle="Earth–Ionosphere Cavity Resonance"
          frontierBody="Explores harmonic lock between human cardiac/EEG sub-harmonics and the fundamental Schumann cavity eigenmodes (7.83, 14.3, 20.8, 27.3, 33.8 Hz) discussed in geomagnetic-cardiac synchronization hypotheses."
          frontierCitation="Oschman & Oschman (2015) · McCraty et al. (2017) · Geomagnetic Resonance"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
