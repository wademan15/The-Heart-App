import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Wind,
  Play,
  Square,
  Sliders,
  Volume2,
  VolumeX,
  Minimize2,
  Fingerprint,
  Infinity as InfinityIcon,
  ArrowUp,
  ArrowDown,
  Trash2,
  Plus,
  RotateCcw
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel } from '../shared/DualLensCard';
import { audioArbiter, createAudioContext } from '../../services/audioArbiter';
import { BreathPhase, BellType, BreathBlock, BreathType } from '../../types';

interface Props {
  pacerState: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  breathConfig: {
    inhale: number;
    holdIn: number;
    exhale: number;
    holdOut: number;
  };
  setBreathConfig: React.Dispatch<
    React.SetStateAction<{
      inhale: number;
      holdIn: number;
      exhale: number;
      holdOut: number;
    }>
  >;
  audioConfig: {
    waveVolume: number;
    chimeVolume: number;
    inhalePitch: number;
    exhalePitch: number;
    noiseType: 'brown' | 'white';
    bellType: BellType;
  };
  setAudioConfig: React.Dispatch<
    React.SetStateAction<{
      waveVolume: number;
      chimeVolume: number;
      inhalePitch: number;
      exhalePitch: number;
      noiseType: 'brown' | 'white';
      bellType: BellType;
    }>
  >;
  resonantFreq?: number;
  isPacerRunning: boolean;
  togglePacer: () => void;
  audioEnabled: boolean;
  toggleAudio: () => void;
  showAudioSettings: boolean;
  setShowAudioSettings: (show: boolean) => void;
  isPacerDocked: boolean;
  setIsPacerDocked: (docked: boolean) => void;
  stopPacer: () => void;
  theme: any;
  mode: any;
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

type StudioMode = 'STANDARD' | 'COMPOSER' | 'CADUCEUS';
type GoldenPhase = 'IDLE' | 'USER_INHALE' | 'INHALE' | 'EXHALE' | 'HOLD';
type GoldenDirection = 'DOWN' | 'UP';

const PHI = 1.61803398875;
const PX_PER_SEC = 28;
const TRACK_HEIGHT = 136;
const LANE_HEIGHT = TRACK_HEIGHT / 4;

const BLOCK_META: Record<BreathType, { label: string; color: string; lane: number }> = {
  INHALE: { label: 'Inhale', color: '#06b6d4', lane: 0 },
  HOLD_FULL: { label: 'Hold Full', color: '#f59e0b', lane: 1 },
  EXHALE: { label: 'Exhale', color: '#10b981', lane: 2 },
  HOLD_EMPTY: { label: 'Hold Empty', color: '#a855f7', lane: 3 }
};

const STANDARD_PRESETS = [
  { id: 'coherent', label: 'Coherent 5.5s', inhale: 5.5, holdIn: 0, exhale: 5.5, holdOut: 0 },
  { id: 'resonance6', label: '6 BPM (5-5)', inhale: 5.0, holdIn: 0, exhale: 5.0, holdOut: 0 },
  { id: 'box', label: 'Box 4-4-4-4', inhale: 4.0, holdIn: 4.0, exhale: 4.0, holdOut: 4.0 },
  { id: '478', label: 'Relax 4-7-8', inhale: 4.0, holdIn: 7.0, exhale: 8.0, holdOut: 0 }
];

const INITIAL_BLOCKS: BreathBlock[] = [
  { id: 'b1', type: 'INHALE', startTime: 0, duration: 4 },
  { id: 'b2', type: 'HOLD_FULL', startTime: 4, duration: 4 },
  { id: 'b3', type: 'EXHALE', startTime: 8, duration: 4 },
  { id: 'b4', type: 'HOLD_EMPTY', startTime: 12, duration: 4 }
];

export const BreathStudioModule: React.FC<Props> = ({
  pacerState,
  breathConfig,
  setBreathConfig,
  audioConfig,
  setAudioConfig,
  resonantFreq = 6.0,
  isPacerRunning,
  togglePacer,
  audioEnabled,
  toggleAudio,
  showAudioSettings,
  setShowAudioSettings,
  isPacerDocked,
  setIsPacerDocked,
  stopPacer,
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
  const [studioMode, setStudioMode] = useState<StudioMode>('STANDARD');

  // --- COMPOSER STATE ---
  const [blocks, setBlocks] = useState<BreathBlock[]>(INITIAL_BLOCKS);
  const [selectedType, setSelectedType] = useState<BreathType>('INHALE');
  const [isComposerPlaying, setIsComposerPlaying] = useState(false);
  const [composerPlayhead, setComposerPlayhead] = useState(0);
  const [dragState, setDragState] = useState<{
    blockId: string;
    kind: 'MOVE' | 'RESIZE';
    originX: number;
    initialStart: number;
    initialDuration: number;
  } | null>(null);

  // --- GOLDEN CADUCEUS STATE ---
  const [goldenPhase, setGoldenPhase] = useState<GoldenPhase>('IDLE');
  const [goldenDirection, setGoldenDirection] = useState<GoldenDirection>('DOWN');
  const [startFib, setStartFib] = useState<number>(13);
  const [isLooping, setIsLooping] = useState(false);
  const [breathIndex, setBreathIndex] = useState(0);

  // Refs for leak-free audio & 60fps physics
  const audioCtxRef = useRef<AudioContext | null>(null);
  const synthRef = useRef<{
    osc: OscillatorNode;
    sub: OscillatorNode;
    filter: BiquadFilterNode;
    gain: GainNode;
  } | null>(null);

  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;
  const audioConfigRef = useRef(audioConfig);
  audioConfigRef.current = audioConfig;
  const audioEnabledRef = useRef(audioEnabled);
  audioEnabledRef.current = audioEnabled;
  const isDarkModeRef = useRef(isDarkMode);
  isDarkModeRef.current = isDarkMode;
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const studioModeRef = useRef(studioMode);
  studioModeRef.current = studioMode;
  const isPacerRunningRef = useRef(isPacerRunning);
  isPacerRunningRef.current = isPacerRunning;
  const isComposerPlayingRef = useRef(isComposerPlaying);
  isComposerPlayingRef.current = isComposerPlaying;
  const isLoopingRef = useRef(isLooping);
  isLoopingRef.current = isLooping;
  const startFibRef = useRef(startFib);
  startFibRef.current = startFib;
  const goldenDirectionRef = useRef(goldenDirection);
  goldenDirectionRef.current = goldenDirection;

  const engineRef = useRef({
    composerStartMs: 0,
    composerTimeSec: 0,
    goldenPhase: 'IDLE' as GoldenPhase,
    goldenStartMs: 0,
    goldenDuration: 0,
    goldenBreathCount: 0,
    lastUiSyncMs: 0
  });

  // --- COORDINATED AUDIO ENGINE ---
  const ensureAudio = useCallback(() => {
    if (!audioEnabledRef.current) return;
    if (!audioCtxRef.current) {
      const ctx = createAudioContext();
      if (!ctx) return;
      audioCtxRef.current = ctx;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 600;
      filter.Q.value = 1.2;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 140;

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = 70;

      const subGain = ctx.createGain();
      subGain.gain.value = 0.45;

      osc.connect(filter);
      sub.connect(subGain);
      subGain.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      sub.start();

      synthRef.current = { osc, sub, filter, gain };
    } else if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    audioArbiter.claim('breath_studio', 'PACER');
  }, []);

  const teardownAudio = useCallback(() => {
    if (synthRef.current) {
      try {
        synthRef.current.osc.stop();
        synthRef.current.sub.stop();
        synthRef.current.osc.disconnect();
        synthRef.current.sub.disconnect();
        synthRef.current.filter.disconnect();
        synthRef.current.gain.disconnect();
      } catch {
        // Ignore
      }
      synthRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    audioArbiter.release('breath_studio');
  }, []);

  const driveAudio = useCallback((phase: string, progress: number) => {
    if (!audioEnabledRef.current || !audioCtxRef.current || !synthRef.current) return;
    const now = audioCtxRef.current.currentTime;
    const { osc, sub, filter, gain } = synthRef.current;
    const vol = Math.max(0, audioConfigRef.current.waveVolume * 0.35);
    const inPitch = Math.max(80, audioConfigRef.current.inhalePitch || 220);
    const outPitch = Math.max(80, audioConfigRef.current.exhalePitch || 330);
    const lowHz = Math.min(inPitch, outPitch) * 0.55;
    const highHz = Math.max(inPitch, outPitch);

    if (phase === 'Inhale' || phase === 'INHALE' || phase === 'USER_INHALE') {
      const f = lowHz + progress * (highHz - lowHz);
      osc.frequency.setTargetAtTime(f, now, 0.08);
      sub.frequency.setTargetAtTime(f * 0.5, now, 0.08);
      filter.frequency.setTargetAtTime(280 + progress * 1400, now, 0.1);
      gain.gain.setTargetAtTime(vol, now, 0.12);
    } else if (phase === 'Exhale' || phase === 'EXHALE') {
      const f = highHz - progress * (highHz - lowHz);
      osc.frequency.setTargetAtTime(f, now, 0.08);
      sub.frequency.setTargetAtTime(f * 0.5, now, 0.08);
      filter.frequency.setTargetAtTime(1680 - progress * 1400, now, 0.1);
      gain.gain.setTargetAtTime(vol, now, 0.12);
    } else if (phase === 'Hold (Full)' || phase === 'HOLD_FULL') {
      osc.frequency.setTargetAtTime(highHz, now, 0.12);
      sub.frequency.setTargetAtTime(highHz * 0.5, now, 0.12);
      filter.frequency.setTargetAtTime(900, now, 0.2);
      gain.gain.setTargetAtTime(vol * 0.22, now, 0.25);
    } else {
      gain.gain.setTargetAtTime(0, now, 0.25);
    }
  }, []);

  const stopAllLocalEngines = useCallback(() => {
    setIsComposerPlaying(false);
    setComposerPlayhead(0);
    engineRef.current.composerTimeSec = 0;
    engineRef.current.goldenPhase = 'IDLE';
    setGoldenPhase('IDLE');
    setBreathIndex(0);
    teardownAudio();
  }, [teardownAudio]);

  // Register with AudioArbiter so Resonance Tuner can cleanly preempt Breath Studio
  useEffect(() => {
    const unregister = audioArbiter.register('breath_studio', 'PACER', () => {
      stopAllLocalEngines();
      stopPacer();
    });
    return () => {
      unregister();
      teardownAudio();
    };
  }, [stopAllLocalEngines, stopPacer, teardownAudio]);

  // Stop audio immediately if muted or powered off
  useEffect(() => {
    const anyActive = isPacerRunning || isComposerPlaying || goldenPhase !== 'IDLE';
    if (!audioEnabled || !isPowered || !anyActive) {
      teardownAudio();
    } else if (audioEnabled && anyActive) {
      ensureAudio();
    }
  }, [audioEnabled, isPowered, isPacerRunning, isComposerPlaying, goldenPhase, ensureAudio, teardownAudio]);

  // --- MODE SWITCHING ---
  const handleModeSwitch = (nextMode: StudioMode) => {
    stopAllLocalEngines();
    stopPacer();
    setStudioMode(nextMode);
  };

  // --- STANDARD HELPERS ---
  const cycleSeconds =
    breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut;
  const targetBpm = cycleSeconds > 0 ? 60 / cycleSeconds : 6.0;
  const ieRatio = breathConfig.inhale > 0 ? breathConfig.exhale / breathConfig.inhale : 1.0;

  const syncToResonantFreq = () => {
    const halfCycle = Math.round(((60 / Math.max(4, Math.min(8, resonantFreq))) / 2) * 2) / 2;
    setBreathConfig({ inhale: halfCycle, holdIn: 0, exhale: halfCycle, holdOut: 0 });
  };

  // --- COMPOSER INTERACTION (ADD, DRAG, RESIZE, DELETE) ---
  const totalComposerSeconds = useMemo(() => {
    const maxEnd = blocks.reduce((acc, b) => Math.max(acc, b.startTime + b.duration), 16);
    return Math.max(24, Math.ceil(maxEnd / 4) * 4 + 4);
  }, [blocks]);

  const loopDurationSeconds = useMemo(() => {
    const maxEnd = blocks.reduce((acc, b) => Math.max(acc, b.startTime + b.duration), 0);
    return Math.max(4, maxEnd);
  }, [blocks]);

  useEffect(() => {
    if (!dragState) return;
    const onPointerMove = (e: PointerEvent) => {
      const deltaSec = Math.round((e.clientX - dragState.originX) / PX_PER_SEC);
      setBlocks((prev) =>
        prev
          .map((b) => {
            if (b.id !== dragState.blockId) return b;
            if (dragState.kind === 'MOVE') {
              return { ...b, startTime: Math.max(0, dragState.initialStart + deltaSec) };
            }
            return { ...b, duration: Math.max(1, Math.min(20, dragState.initialDuration + deltaSec)) };
          })
          .sort((a, b) => a.startTime - b.startTime)
      );
    };
    const onPointerUp = () => setDragState(null);

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [dragState]);

  const handleAddBlockAtClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragState) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const snappedSec = Math.max(0, Math.floor(x / PX_PER_SEC));
    const laneIdx = Math.min(3, Math.max(0, Math.floor(y / LANE_HEIGHT)));
    const laneTypes: BreathType[] = ['INHALE', 'HOLD_FULL', 'EXHALE', 'HOLD_EMPTY'];
    const type = laneTypes[laneIdx] ?? selectedType;

    // Prevent exact duplicate start on same lane
    const exists = blocks.some(
      (b) => b.type === type && snappedSec >= b.startTime && snappedSec < b.startTime + b.duration
    );
    if (exists) return;

    const created: BreathBlock = {
      id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      startTime: snappedSec,
      duration: 4
    };
    setBlocks((prev) => [...prev, created].sort((a, b) => a.startTime - b.startTime));
  };

  const appendBlockToEnd = () => {
    const end = blocks.reduce((acc, b) => Math.max(acc, b.startTime + b.duration), 0);
    setBlocks((prev) => [
      ...prev,
      { id: `blk_${Date.now()}`, type: selectedType, startTime: end, duration: 4 }
    ]);
  };

  const loadComposerPreset = (preset: 'BOX' | '478' | 'RAMP') => {
    setIsComposerPlaying(false);
    setComposerPlayhead(0);
    const next: BreathBlock[] = [];
    let t = 0;

    if (preset === 'BOX') {
      for (let i = 0; i < 2; i++) {
        next.push({ id: `box_i_${i}`, type: 'INHALE', startTime: t, duration: 4 }); t += 4;
        next.push({ id: `box_hf_${i}`, type: 'HOLD_FULL', startTime: t, duration: 4 }); t += 4;
        next.push({ id: `box_e_${i}`, type: 'EXHALE', startTime: t, duration: 4 }); t += 4;
        next.push({ id: `box_he_${i}`, type: 'HOLD_EMPTY', startTime: t, duration: 4 }); t += 4;
      }
    } else if (preset === '478') {
      for (let i = 0; i < 2; i++) {
        next.push({ id: `r478_i_${i}`, type: 'INHALE', startTime: t, duration: 4 }); t += 4;
        next.push({ id: `r478_h_${i}`, type: 'HOLD_FULL', startTime: t, duration: 7 }); t += 7;
        next.push({ id: `r478_e_${i}`, type: 'EXHALE', startTime: t, duration: 8 }); t += 8;
      }
    } else {
      // Progressive vagal exhale ramp: 4-4 -> 4-6 -> 5-7 -> 5-8
      const steps: [number, number][] = [
        [4, 4],
        [4, 6],
        [5, 7],
        [5, 8]
      ];
      steps.forEach(([inDur, exDur], i) => {
        next.push({ id: `ramp_i_${i}`, type: 'INHALE', startTime: t, duration: inDur }); t += inDur;
        next.push({ id: `ramp_e_${i}`, type: 'EXHALE', startTime: t, duration: exDur }); t += exDur;
      });
    }
    setBlocks(next);
  };

  const toggleComposerPlayback = () => {
    if (isComposerPlaying) {
      setIsComposerPlaying(false);
      setComposerPlayhead(0);
      teardownAudio();
    } else {
      if (blocks.length === 0) return;
      stopPacer();
      engineRef.current.composerStartMs = performance.now();
      engineRef.current.composerTimeSec = 0;
      setIsComposerPlaying(true);
      ensureAudio();
    }
  };

  // --- GOLDEN CADUCEUS CONTROLS ---
  const startGoldenFib = () => {
    stopPacer();
    const now = performance.now();
    engineRef.current.goldenPhase = 'INHALE';
    engineRef.current.goldenStartMs = now;
    engineRef.current.goldenDuration = startFib;
    engineRef.current.goldenBreathCount = 1;
    setGoldenPhase('INHALE');
    setBreathIndex(1);
    ensureAudio();
  };

  const beginFreestyleInhale = () => {
    if (engineRef.current.goldenPhase !== 'IDLE') return;
    stopPacer();
    const now = performance.now();
    engineRef.current.goldenPhase = 'USER_INHALE';
    engineRef.current.goldenStartMs = now;
    engineRef.current.goldenDuration = 0;
    engineRef.current.goldenBreathCount = 1;
    setGoldenPhase('USER_INHALE');
    setBreathIndex(1);
    ensureAudio();
  };

  const releaseFreestyleInhale = () => {
    if (engineRef.current.goldenPhase !== 'USER_INHALE') return;
    const now = performance.now();
    const measured = Math.max(1.5, Math.min(24, (now - engineRef.current.goldenStartMs) / 1000));
    engineRef.current.goldenPhase = 'EXHALE';
    engineRef.current.goldenStartMs = now;
    engineRef.current.goldenDuration = measured;
    setGoldenPhase('EXHALE');
  };

  // --- MASTER RETINA CANVAS RENDERER & PHYSICS TICK ---
  const drawBreathOrb = useCallback(
    ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
      const dark = isDarkModeRef.current;
      const now = performance.now();
      const modeNow = studioModeRef.current;

      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const maxR = Math.min(width, height) * 0.38;
      const minR = maxR * 0.28;

      let activePhaseLabel = 'Standby';
      let activeScale = 0.28;
      let countdownText = '0.0 s';
      let subCaption = `${targetBpm.toFixed(1)} BPM target`;
      let accent = '#06b6d4';

      if (modeNow === 'STANDARD') {
        const ps = pacerStateRef.current;
        if (isPacerRunningRef.current) {
          activePhaseLabel = ps.phase;
          countdownText = `${Math.max(0, ps.timeLeft).toFixed(1)} s`;
          if (ps.phase === 'Inhale') {
            activeScale = 0.28 + ps.progress * 0.72;
            accent = '#06b6d4';
          } else if (ps.phase === 'Hold (Full)') {
            activeScale = 1.0;
            accent = '#f59e0b';
          } else if (ps.phase === 'Exhale') {
            activeScale = 1.0 - ps.progress * 0.72;
            accent = '#10b981';
          } else {
            activeScale = 0.28;
            accent = '#a855f7';
          }
          driveAudio(ps.phase, ps.progress);
        } else {
          activePhaseLabel = 'Ready';
          activeScale = 0.45 + Math.sin(elapsed * 1.4) * 0.04;
          countdownText = `${cycleSeconds.toFixed(1)} s`;
        }
      } else if (modeNow === 'COMPOSER') {
        if (isComposerPlayingRef.current && blocksRef.current.length > 0) {
          const total = Math.max(
            4,
            blocksRef.current.reduce((a, b) => Math.max(a, b.startTime + b.duration), 0)
          );
          const t = ((now - engineRef.current.composerStartMs) / 1000) % total;
          engineRef.current.composerTimeSec = t;

          if (now - engineRef.current.lastUiSyncMs > 60) {
            engineRef.current.lastUiSyncMs = now;
            setComposerPlayhead(t);
          }

          const blk = blocksRef.current.find((b) => t >= b.startTime && t < b.startTime + b.duration);
          if (blk) {
            const p = (t - blk.startTime) / blk.duration;
            const rem = blk.duration - (t - blk.startTime);
            activePhaseLabel = BLOCK_META[blk.type].label;
            accent = BLOCK_META[blk.type].color;
            countdownText = `${rem.toFixed(1)} s`;
            subCaption = `Loop ${t.toFixed(1)} / ${total.toFixed(0)} s`;
            if (blk.type === 'INHALE') activeScale = 0.28 + p * 0.72;
            else if (blk.type === 'HOLD_FULL') activeScale = 1.0;
            else if (blk.type === 'EXHALE') activeScale = 1.0 - p * 0.72;
            else activeScale = 0.28;
            driveAudio(blk.type, p);
          } else {
            activePhaseLabel = 'Rest Gap';
            activeScale = 0.28;
            accent = '#64748b';
            countdownText = `${t.toFixed(1)} s`;
            subCaption = `Loop ${total.toFixed(0)} s`;
            driveAudio('IDLE', 0);
          }
        } else {
          activePhaseLabel = 'Composer Idle';
          activeScale = 0.42;
          countdownText = `${loopDurationSeconds.toFixed(0)} s`;
          subCaption = `${blocksRef.current.length} blocks`;
        }
      } else {
        // GOLDEN CADUCEUS
        const eng = engineRef.current;
        const gPhase = eng.goldenPhase;
        const elSec = (now - eng.goldenStartMs) / 1000;

        if (gPhase === 'USER_INHALE') {
          const p = Math.min(1, elSec / 12);
          activeScale = 0.28 + p * 0.72;
          activePhaseLabel = 'Recording Inhale';
          accent = '#06b6d4';
          countdownText = `${elSec.toFixed(1)} s`;
          subCaption = 'Release to begin Φ cascade';
          driveAudio('USER_INHALE', p);
        } else if (gPhase !== 'IDLE') {
          const dur = Math.max(0.5, eng.goldenDuration);
          const p = Math.min(1, elSec / dur);
          const rem = Math.max(0, dur - elSec);

          if (gPhase === 'INHALE') {
            activeScale = 0.28 + p * 0.72;
            activePhaseLabel = 'Inhale';
            accent = '#06b6d4';
          } else if (gPhase === 'EXHALE') {
            activeScale = 1.0 - p * 0.72;
            activePhaseLabel = 'Exhale';
            accent = '#f43f5e';
          } else {
            activeScale = 0.28 + Math.sin(elapsed * 4) * 0.02;
            activePhaseLabel = 'Still Point';
            accent = '#f59e0b';
          }

          countdownText = `${rem.toFixed(1)} s`;
          subCaption = `Cycle ${eng.goldenBreathCount} · ${
            goldenDirectionRef.current === 'DOWN' ? '÷ Φ' : '× Φ'
          }`;
          driveAudio(gPhase, p);

          if (elSec >= dur) {
            if (gPhase === 'INHALE') {
              eng.goldenPhase = 'EXHALE';
              eng.goldenStartMs = now;
              setGoldenPhase('EXHALE');
            } else if (gPhase === 'EXHALE') {
              const dir = goldenDirectionRef.current;
              const nextDur = dir === 'DOWN' ? dur / PHI : dur * PHI;
              const hitLimit =
                (dir === 'DOWN' && nextDur < 1.2) ||
                (dir === 'UP' && (nextDur > 34 || eng.goldenBreathCount >= 5));

              if (hitLimit) {
                eng.goldenPhase = 'HOLD';
                eng.goldenStartMs = now;
                eng.goldenDuration = 3.0;
                setGoldenPhase('HOLD');
              } else {
                eng.goldenPhase = 'INHALE';
                eng.goldenStartMs = now;
                eng.goldenDuration = nextDur;
                eng.goldenBreathCount += 1;
                setGoldenPhase('INHALE');
                setBreathIndex(eng.goldenBreathCount);
              }
            } else if (gPhase === 'HOLD') {
              if (isLoopingRef.current) {
                eng.goldenPhase = 'INHALE';
                eng.goldenStartMs = now;
                eng.goldenDuration = startFibRef.current;
                eng.goldenBreathCount = 1;
                setGoldenPhase('INHALE');
                setBreathIndex(1);
              } else {
                eng.goldenPhase = 'IDLE';
                setGoldenPhase('IDLE');
                setBreathIndex(0);
                teardownAudio();
              }
            }
          }
        } else {
          activePhaseLabel = 'Caduceus Ready';
          activeScale = 0.45 + Math.sin(elapsed * 1.2) * 0.03;
          countdownText = `${startFibRef.current} s`;
          subCaption = `Φ = ${PHI.toFixed(3)}`;
        }
      }

      // Draw outer calibration rings (including Φ harmonic rings in Caduceus mode)
      const ringColor = dark ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.12)';
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, maxR / PHI, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw subtle golden spiral petals in Caduceus mode
      if (modeNow === 'CADUCEUS') {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(elapsed * 0.25);
        ctx.strokeStyle = dark ? 'rgba(168,85,247,0.22)' : 'rgba(126,34,206,0.18)';
        ctx.lineWidth = 1;
        for (let arm = 0; arm < 2; arm++) {
          ctx.beginPath();
          for (let i = 0; i <= 80; i++) {
            const theta = (i / 80) * Math.PI * 3 + arm * Math.PI;
            const sr = Math.min(maxR, 4 * Math.exp(0.19 * (i / 80) * Math.PI * 3));
            const x = Math.cos(theta) * sr;
            const y = Math.sin(theta) * sr;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // Active breath orb
      const r = Math.max(minR, activeScale * maxR);
      const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      grad.addColorStop(0, `${accent}66`);
      grad.addColorStop(0.7, `${accent}24`);
      grad.addColorStop(1, `${accent}08`);

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Center precision typography
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
      ctx.font = '600 22px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(countdownText, cx, cy - 8);

      ctx.fillStyle = accent;
      ctx.font = '600 11px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(activePhaseLabel.toUpperCase(), cx, cy + 14);

      ctx.fillStyle = dark ? '#94a3b8' : '#64748b';
      ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(subCaption, cx, cy + maxR + 18);
    },
    [cycleSeconds, targetBpm, loopDurationSeconds, driveAudio, teardownAudio]
  );

  const isAnyRunning =
    (studioMode === 'STANDARD' && isPacerRunning) ||
    (studioMode === 'COMPOSER' && isComposerPlaying) ||
    (studioMode === 'CADUCEUS' && goldenPhase !== 'IDLE');

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Unified Breath Studio"
      subtitle={
        studioMode === 'STANDARD'
          ? 'Resonant Pacer'
          : studioMode === 'COMPOSER'
            ? 'Interactive Timeline Composer'
            : 'Golden Φ Caduceus'
      }
      icon={<Wind className="text-cyan-400" size={18} />}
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
        !isPacerDocked ? (
          <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
            <span className={isAnyRunning ? 'text-cyan-400 font-semibold' : ''}>
              {studioMode === 'STANDARD'
                ? `${targetBpm.toFixed(1)} BPM`
                : studioMode === 'COMPOSER'
                  ? `${loopDurationSeconds}s Loop`
                  : breathIndex > 0
                    ? `Φ Cycle ${breathIndex}`
                    : 'Φ Standby'}
            </span>
          </div>
        ) : undefined
      }
      customControls={
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowAudioSettings(!showAudioSettings);
            }}
            className={`w-6 h-6 rounded-md border flex items-center justify-center transition-colors ${
              showAudioSettings
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-400'
                : `${mode.modalBorder} text-slate-400 hover:text-slate-200`
            }`}
            title="Audio Mixer"
          >
            <Sliders size={12} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleAudio();
            }}
            className={`w-6 h-6 rounded-md border flex items-center justify-center transition-colors ${
              audioEnabled
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-400'
                : `${mode.modalBorder} text-slate-400 hover:text-slate-200`
            }`}
            title={audioEnabled ? 'Mute Audio' : 'Enable Audio'}
          >
            {audioEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsPacerDocked(!isPacerDocked);
            }}
            className={`w-6 h-6 rounded-md border flex items-center justify-center ${mode.modalBorder} text-slate-400 hover:text-slate-200 transition-colors`}
            title={isPacerDocked ? 'Restore from Footer' : 'Dock to Footer'}
          >
            <Minimize2 size={12} />
          </button>
        </div>
      }
    >
      {isPacerDocked ? (
        <div
          className={`flex items-center justify-between gap-4 px-4 py-5 rounded-lg border border-dashed ${
            isDarkMode ? 'border-slate-700 text-slate-400' : 'border-slate-300 text-slate-600'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs">
            <Wind size={16} className="text-cyan-400" />
            <span>Breath Studio is docked to the bottom bar.</span>
          </div>
          <button
            type="button"
            onClick={() => setIsPacerDocked(false)}
            className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-colors ${
              isDarkMode
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-300 hover:bg-slate-100 text-slate-900'
            }`}
          >
            Restore Panel
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Mode Segmented Control + Primary Play/Stop */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className={`inline-flex p-0.5 rounded-lg border ${
                isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
              }`}
              role="tablist"
              aria-label="Breath studio mode"
            >
              {(
                [
                  { id: 'STANDARD', label: 'Standard Pacer' },
                  { id: 'COMPOSER', label: 'Timeline Composer' },
                  { id: 'CADUCEUS', label: 'Golden Φ Caduceus' }
                ] as { id: StudioMode; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={studioMode === tab.id}
                  onClick={() => handleModeSwitch(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    studioMode === tab.id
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

            {studioMode !== 'CADUCEUS' && (
              <button
                type="button"
                onClick={studioMode === 'STANDARD' ? togglePacer : toggleComposerPlayback}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isAnyRunning
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'bg-cyan-600 hover:bg-cyan-500 text-white'
                }`}
              >
                {isAnyRunning ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
                {isAnyRunning ? 'Stop' : 'Start Session'}
              </button>
            )}
          </div>

          {/* Optional Collapsible Audio Mixer */}
          {showAudioSettings && (
            <div
              className={`rounded-lg border p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 ${
                isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-400">Wave Level</span>
                  <span className="font-mono tabular-nums">{Math.round(audioConfig.waveVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioConfig.waveVolume}
                  onChange={(e) =>
                    setAudioConfig((p) => ({ ...p, waveVolume: parseFloat(e.target.value) }))
                  }
                  className="w-full h-1.5 accent-cyan-500"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-400">Chime Level</span>
                  <span className="font-mono tabular-nums">{Math.round(audioConfig.chimeVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioConfig.chimeVolume}
                  onChange={(e) =>
                    setAudioConfig((p) => ({ ...p, chimeVolume: parseFloat(e.target.value) }))
                  }
                  className="w-full h-1.5 accent-cyan-500"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-400">Inhale Pitch</span>
                  <span className="font-mono tabular-nums">{audioConfig.inhalePitch} Hz</span>
                </div>
                <input
                  type="range"
                  min={110}
                  max={440}
                  step={5}
                  value={audioConfig.inhalePitch}
                  onChange={(e) =>
                    setAudioConfig((p) => ({ ...p, inhalePitch: parseFloat(e.target.value) }))
                  }
                  className="w-full h-1.5 accent-cyan-500"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-400">Exhale Pitch</span>
                  <span className="font-mono tabular-nums">{audioConfig.exhalePitch} Hz</span>
                </div>
                <input
                  type="range"
                  min={110}
                  max={528}
                  step={5}
                  value={audioConfig.exhalePitch}
                  onChange={(e) =>
                    setAudioConfig((p) => ({ ...p, exhalePitch: parseFloat(e.target.value) }))
                  }
                  className="w-full h-1.5 accent-cyan-500"
                />
              </div>
            </div>
          )}

          {/* Main Asymmetric Split: Visualizer + Active Mode Console */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Left: Retina Harmonic Breath Orb */}
            <div
              className={`lg:col-span-5 rounded-lg border relative overflow-hidden min-h-[240px] ${
                isDarkMode ? 'bg-slate-950/80 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <CanvasStage
                onDraw={drawBreathOrb}
                isMinimized={isMinimized}
                isPowered={isPowered}
                maxFps={60}
                ariaLabel="Breath pacing orb"
              />
            </div>

            {/* Right: Mode-Specific Controls */}
            <div className="lg:col-span-7 flex flex-col justify-between gap-3">
              {studioMode === 'STANDARD' && (
                <div className="space-y-3">
                  {/* Quick Clinical Presets + Resonance Sync */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {STANDARD_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setBreathConfig({
                            inhale: p.inhale,
                            holdIn: p.holdIn,
                            exhale: p.exhale,
                            holdOut: p.holdOut
                          })
                        }
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          isDarkMode
                            ? 'bg-slate-900 border-slate-800 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-cyan-400'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={syncToResonantFreq}
                      className="px-2.5 py-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-400 text-[11px] font-medium hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0"
                    >
                      Sync {resonantFreq.toFixed(1)} BPM
                    </button>
                  </div>

                  {/* 4 Phase Sliders */}
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        { key: 'inhale', label: 'Inhale', min: 1, max: 12, color: '#06b6d4' },
                        { key: 'holdIn', label: 'Hold (Full)', min: 0, max: 12, color: '#f59e0b' },
                        { key: 'exhale', label: 'Exhale', min: 1, max: 14, color: '#10b981' },
                        { key: 'holdOut', label: 'Hold (Empty)', min: 0, max: 12, color: '#a855f7' }
                      ] as const
                    ).map((item) => (
                      <div
                        key={item.key}
                        className={`p-2.5 rounded-lg border ${
                          isDarkMode ? 'bg-slate-900/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex justify-between text-[11px] mb-1.5">
                          <span className="text-slate-400">{item.label}</span>
                          <span className="font-mono tabular-nums font-semibold" style={{ color: item.color }}>
                            {breathConfig[item.key].toFixed(1)} s
                          </span>
                        </div>
                        <input
                          type="range"
                          min={item.min}
                          max={item.max}
                          step={0.5}
                          value={breathConfig[item.key]}
                          onChange={(e) =>
                            setBreathConfig((prev) => ({
                              ...prev,
                              [item.key]: parseFloat(e.target.value)
                            }))
                          }
                          className="w-full h-1.5 rounded-lg cursor-pointer"
                          style={{ accentColor: item.color }}
                        />
                      </div>
                    ))}
                  </div>

                  {/* Cycle Telemetry Summary */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-slate-400 px-1">
                    <span>
                      Cycle <strong className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>{cycleSeconds.toFixed(1)} s</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Rate <strong className="text-cyan-400">{targetBpm.toFixed(2)} BPM</strong> ({(targetBpm / 60).toFixed(3)} Hz)
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      I:E <strong className="text-emerald-400">1 : {ieRatio.toFixed(2)}</strong>
                    </span>
                  </div>
                </div>
              )}

              {studioMode === 'COMPOSER' && (
                <div className="space-y-2.5">
                  {/* Composer Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => loadComposerPreset('BOX')}
                        className={`px-2 py-1 rounded border text-[11px] font-medium ${
                          isDarkMode ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Box 4-4-4-4
                      </button>
                      <button
                        type="button"
                        onClick={() => loadComposerPreset('478')}
                        className={`px-2 py-1 rounded border text-[11px] font-medium ${
                          isDarkMode ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Relax 4-7-8
                      </button>
                      <button
                        type="button"
                        onClick={() => loadComposerPreset('RAMP')}
                        className={`px-2 py-1 rounded border text-[11px] font-medium ${
                          isDarkMode ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Vagal Ramp
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={appendBlockToEnd}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-cyan-500/40 bg-cyan-500/10 text-cyan-400 text-[11px] font-medium hover:bg-cyan-500/20"
                      >
                        <Plus size={11} /> Add
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsComposerPlaying(false);
                          setBlocks([]);
                        }}
                        className="p-1.5 rounded border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                        title="Clear timeline"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  {/* Lane Selector */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['INHALE', 'HOLD_FULL', 'EXHALE', 'HOLD_EMPTY'] as BreathType[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setSelectedType(t)}
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                          selectedType === t ? 'opacity-100' : 'opacity-55 hover:opacity-85'
                        }`}
                        style={{
                          borderColor: BLOCK_META[t].color,
                          color: BLOCK_META[t].color,
                          backgroundColor: selectedType === t ? `${BLOCK_META[t].color}18` : 'transparent'
                        }}
                      >
                        {BLOCK_META[t].label}
                      </button>
                    ))}
                  </div>

                  {/* Interactive Drag & Resize Timeline */}
                  <div
                    className={`w-full overflow-x-auto rounded-lg border relative select-none ${
                      isDarkMode ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <svg
                      width={totalComposerSeconds * PX_PER_SEC}
                      height={TRACK_HEIGHT}
                      className="block cursor-crosshair"
                      onClick={handleAddBlockAtClick}
                    >
                      {/* Lane backgrounds */}
                      {[0, 1, 2, 3].map((lane) => (
                        <rect
                          key={lane}
                          x={0}
                          y={lane * LANE_HEIGHT}
                          width="100%"
                          height={LANE_HEIGHT}
                          fill={
                            lane % 2 === 0
                              ? isDarkMode
                                ? 'rgba(255,255,255,0.02)'
                                : 'rgba(15,23,42,0.03)'
                              : 'transparent'
                          }
                          pointerEvents="none"
                        />
                      ))}

                      {/* Second ticks */}
                      {Array.from({ length: totalComposerSeconds + 1 }).map((_, s) => (
                        <g key={s} pointerEvents="none">
                          <line
                            x1={s * PX_PER_SEC}
                            y1={0}
                            x2={s * PX_PER_SEC}
                            y2={TRACK_HEIGHT}
                            stroke={isDarkMode ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.1)'}
                            strokeDasharray={s % 4 === 0 ? undefined : '2 2'}
                          />
                          {s % 4 === 0 && (
                            <text
                              x={s * PX_PER_SEC + 3}
                              y={11}
                              fontSize="9"
                              fill="#64748b"
                              fontFamily="IBM Plex Mono, monospace"
                            >
                              {s}s
                            </text>
                          )}
                        </g>
                      ))}

                      {/* Blocks with Move Body + Right Resize Handle + Double-click Delete */}
                      {blocks.map((blk) => {
                        const meta = BLOCK_META[blk.type];
                        const bx = blk.startTime * PX_PER_SEC;
                        const by = meta.lane * LANE_HEIGHT + 5;
                        const bw = Math.max(18, blk.duration * PX_PER_SEC - 2);
                        const bh = LANE_HEIGHT - 10;

                        return (
                          <g key={blk.id}>
                            <rect
                              x={bx}
                              y={by}
                              width={bw}
                              height={bh}
                              rx={4}
                              fill={meta.color}
                              fillOpacity={0.82}
                              className="cursor-grab active:cursor-grabbing"
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setBlocks((prev) => prev.filter((item) => item.id !== blk.id));
                              }}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setDragState({
                                  blockId: blk.id,
                                  kind: 'MOVE',
                                  originX: e.clientX,
                                  initialStart: blk.startTime,
                                  initialDuration: blk.duration
                                });
                              }}
                            />
                            <text
                              x={bx + 6}
                              y={by + bh / 2 + 3}
                              fontSize="9"
                              fontWeight="600"
                              fill="#020617"
                              fontFamily="IBM Plex Mono, monospace"
                              pointerEvents="none"
                            >
                              {blk.duration}s
                            </text>
                            {/* Resize Handle */}
                            <rect
                              x={bx + bw - 6}
                              y={by}
                              width={6}
                              height={bh}
                              rx={2}
                              fill="rgba(255,255,255,0.45)"
                              className="cursor-ew-resize"
                              onClick={(e) => e.stopPropagation()}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setDragState({
                                  blockId: blk.id,
                                  kind: 'RESIZE',
                                  originX: e.clientX,
                                  initialStart: blk.startTime,
                                  initialDuration: blk.duration
                                });
                              }}
                            />
                          </g>
                        );
                      })}

                      {/* Live Playhead */}
                      {isComposerPlaying && (
                        <line
                          x1={composerPlayhead * PX_PER_SEC}
                          y1={0}
                          x2={composerPlayhead * PX_PER_SEC}
                          y2={TRACK_HEIGHT}
                          stroke="#f8fafc"
                          strokeWidth={1.5}
                          pointerEvents="none"
                        />
                      )}
                    </svg>
                  </div>

                  <p className="text-[11px] text-slate-500">
                    Click any lane to place a block · Drag body to shift · Drag right edge to resize · Double-click to remove.
                  </p>
                </div>
              )}

              {studioMode === 'CADUCEUS' && (
                <div className="space-y-3">
                  {/* Direction & Loop */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      className={`inline-flex p-0.5 rounded-lg border ${
                        isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={goldenPhase !== 'IDLE'}
                        onClick={() => setGoldenDirection('DOWN')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                          goldenDirection === 'DOWN'
                            ? 'bg-cyan-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <ArrowDown size={12} /> Implode (÷ Φ)
                      </button>
                      <button
                        type="button"
                        disabled={goldenPhase !== 'IDLE'}
                        onClick={() => setGoldenDirection('UP')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                          goldenDirection === 'UP'
                            ? 'bg-purple-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <ArrowUp size={12} /> Expand (× Φ)
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsLooping((l) => !l)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                        isLooping
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                          : isDarkMode
                            ? 'border-slate-700 text-slate-400'
                            : 'border-slate-300 text-slate-600'
                      }`}
                    >
                      <InfinityIcon size={12} />
                      {isLooping ? 'Loop Active' : 'Single Cascade'}
                    </button>
                  </div>

                  {/* Fibonacci Starting Seed */}
                  <div>
                    <div className="text-[11px] text-slate-400 mb-1.5">Fibonacci Seed Duration</div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[5, 8, 13, 21].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          disabled={goldenPhase !== 'IDLE'}
                          onClick={() => setStartFib(sec)}
                          className={`py-2 rounded-lg border font-mono text-xs font-semibold transition-colors ${
                            startFib === sec
                              ? 'border-purple-500 bg-purple-500/15 text-purple-300'
                              : isDarkMode
                                ? 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                                : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {sec} s
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Dual Actions: Auto Fibonacci or Freestyle Press-and-Hold */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (goldenPhase === 'IDLE') startGoldenFib();
                        else stopAllLocalEngines();
                      }}
                      className={`py-3 px-4 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                        goldenPhase === 'IDLE'
                          ? 'bg-purple-600 hover:bg-purple-500 text-white'
                          : 'bg-rose-600 hover:bg-rose-500 text-white'
                      }`}
                    >
                      {goldenPhase === 'IDLE' ? (
                        <>
                          <Play size={13} fill="currentColor" /> Start {startFib}s Sequence
                        </>
                      ) : (
                        <>
                          <RotateCcw size={13} /> Stop Cascade
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        beginFreestyleInhale();
                      }}
                      onPointerUp={(e) => {
                        e.preventDefault();
                        releaseFreestyleInhale();
                      }}
                      onPointerLeave={() => {
                        if (goldenPhase === 'USER_INHALE') releaseFreestyleInhale();
                      }}
                      disabled={goldenPhase !== 'IDLE' && goldenPhase !== 'USER_INHALE'}
                      className={`py-3 px-4 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 select-none touch-none transition-colors ${
                        goldenPhase === 'USER_INHALE'
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                          : goldenPhase === 'IDLE'
                            ? isDarkMode
                              ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/50'
                              : 'border-slate-300 bg-white text-slate-800 hover:border-cyan-500'
                            : 'opacity-45 border-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <Fingerprint size={14} />
                      {goldenPhase === 'USER_INHALE' ? 'Release to Cascade...' : 'Hold to Measure Inhale'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <DualLensPanel
            classicalTitle="Baroreflex Respiratory Pacing"
            classicalBody="Slow, smooth breathing near 4.5–6.5 breaths/min aligns thoracic pressure swings with the ~10-second arterial baroreflex loop (0.10 Hz), maximizing Respiratory Sinus Arrhythmia (RSA) amplitude and vagal efferent tone."
            classicalFormula="f_resp = 1 / (T_in + T_hold1 + T_ex + T_hold2) · Optimal Resonance ≈ 0.08–0.11 Hz"
            frontierTitle="Golden Ratio Caduceus Envelope"
            frontierBody="In the Caduceus protocol, consecutive breath periods scale by Φ = 1.61803, modeling non-destructive wave compression toward a diastolic still point without harmonic clashing across physiological oscillators."
            frontierCitation="Oschman & Oschman (2015) · Phase-Conjugate Wave Compression & Φ Scaling"
            isDarkMode={isDarkMode}
          />
        </div>
      )}
    </ModuleWrapper>
  );
};
