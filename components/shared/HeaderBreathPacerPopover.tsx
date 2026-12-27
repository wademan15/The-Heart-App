import React, { useEffect, useRef, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useMasterMute } from '../../hooks/useSettled';
import { useSessionVoice, useTrainingProgram } from '../../hooks/useSessionVoice';
import {
  Bell,
  ChevronDown,
  Compass,
  Play,
  Sliders,
  Sparkles,
  Square,
  Vibrate,
  Volume2,
  VolumeX,
  Wind,
  X
} from 'lucide-react';
import type { BellType, BreathAudioConfig, BreathPhase, NoiseColor } from '../../types';
import { NOISE_PROFILES } from '../../services/breathAudioEngine';
import { breathSessionBridge, useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { sessionVoice } from '../../services/sessionVoice';
import { programStep } from '../../services/trainingProgram';
import { VOICES } from '../../services/voiceCatalog';
import { VoicePicker } from './VoiceCustomizerPanel';
import type { SessionDurationSec } from '../../services/calmSessionJournal';
import { didPopoverActionStartSession, type PopoverBreathAction } from '../../services/guidedSessionUi';

export interface BreathConfigShape {
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
}

interface BreathPatternPreset {
  id: string;
  label: string;
  ratio: string;
  config: BreathConfigShape;
  tag: string;
}

const BREATH_PATTERN_PRESETS: BreathPatternPreset[] = [
  {
    id: 'resonance',
    label: 'Resonance',
    ratio: '4.2-0-5.8',
    config: { inhale: 4.2, holdIn: 0, exhale: 5.8, holdOut: 0 },
    tag: '6.0/m'
  },
  {
    id: 'extended_exhale',
    label: 'Extended Exhale',
    ratio: '4-0-6',
    config: { inhale: 4, holdIn: 0, exhale: 6, holdOut: 0 },
    tag: '6.0/m'
  },
  {
    id: 'coherent',
    label: 'Coherent',
    ratio: '5-0-5',
    config: { inhale: 5, holdIn: 0, exhale: 5, holdOut: 0 },
    tag: '6.0/m'
  },
  {
    id: 'box',
    label: 'Box',
    ratio: '4-4-4-4',
    config: { inhale: 4, holdIn: 4, exhale: 4, holdOut: 4 },
    tag: '3.8/m'
  },
  {
    id: 'sleep_478',
    label: '4-7-8 Sleep',
    ratio: '4-7-8-0',
    config: { inhale: 4, holdIn: 7, exhale: 8, holdOut: 0 },
    tag: '3.2/m'
  },
  {
    id: 'physio_sigh',
    label: 'Physiological Sigh',
    ratio: '3-1-6-0',
    config: { inhale: 3, holdIn: 1, exhale: 6, holdOut: 0 },
    tag: '6.0/m'
  }
];

const QUICK_CADENCES = [4.5, 5.0, 5.5, 6.0, 6.5, 7.0];

const SESSION_DURATION_OPTIONS: { sec: SessionDurationSec; label: string }[] = [
  { sec: 0, label: 'Open' },
  { sec: 120, label: '2m' },
  { sec: 180, label: '3m' },
  { sec: 300, label: '5m' },
  { sec: 600, label: '10m' }
];

const BELL_OPTIONS: { id: BellType; label: string }[] = [
  { id: 'bowl', label: 'Bowl' },
  { id: 'bell', label: 'Bell' },
  { id: 'chime', label: 'Chime' }
];

const RING_R = 27;
const RING_CIRC = 2 * Math.PI * RING_R;

function formatMmSs(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

function fmtSec(v: number): string {
  return Number.isInteger(v) ? `${v}` : v.toFixed(1);
}

function patternMatches(a: BreathConfigShape, b: BreathConfigShape): boolean {
  return (
    Math.abs(a.inhale - b.inhale) < 0.05 &&
    Math.abs(a.holdIn - b.holdIn) < 0.05 &&
    Math.abs(a.exhale - b.exhale) < 0.05 &&
    Math.abs(a.holdOut - b.holdOut) < 0.05
  );
}

export interface HeaderBreathPacerPopoverProps {
  isDarkMode: boolean;
  breathConfig: BreathConfigShape;
  isPacerRunning: boolean;
  cycleStartMsRef: React.MutableRefObject<number>;
  onTogglePacer: () => void;
  onSetPacerRate: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onUpdateBreathConfig: (next: BreathConfigShape, startIfStopped?: boolean) => void;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onEnableAudio?: (noiseType?: NoiseColor) => void;
  audioConfig: BreathAudioConfig;
  onUpdateAudioConfig: (patch: Partial<BreathAudioConfig>) => void;
  sessionDurationSec: SessionDurationSec;
  onSelectSessionDuration: (sec: SessionDurationSec) => void;
  protocolRemainingSec: number | null;
  sessionElapsedSec: number;
  onFinishSession?: () => void;
  palmHapticsEnabled: boolean;
  onTogglePalmHaptics: () => void;
  onOpenSweetSpot?: () => void;
  onOpenBreathStudio?: () => void;
  onStartProgramSession?: () => void;
  onClose: () => void;
  onSessionStart?: () => void;
}

export const HeaderBreathPacerPopover: React.FC<HeaderBreathPacerPopoverProps> = ({
  isDarkMode,
  breathConfig,
  isPacerRunning,
  cycleStartMsRef,
  onTogglePacer,
  onSetPacerRate,
  onUpdateBreathConfig,
  audioEnabled,
  onToggleAudio,
  onEnableAudio,
  audioConfig,
  onUpdateAudioConfig,
  sessionDurationSec,
  onSelectSessionDuration,
  protocolRemainingSec,
  sessionElapsedSec,
  onFinishSession,
  palmHapticsEnabled,
  onTogglePalmHaptics,
  onOpenSweetSpot,
  onOpenBreathStudio,
  onStartProgramSession,
  onClose,
  onSessionStart
}) => {
  const voiceState = useSessionVoice();
  const [showVoices, setShowVoices] = useState(false);
  const [voiceId, setVoiceId] = useState(() => sensoryCueEngine.getConfig().voiceId);
  useEffect(() => sensoryCueEngine.subscribe(cfg => setVoiceId(cfg.voiceId)), []);
  const voiceName = (VOICES.find(v => v.id === voiceId) ?? VOICES[0]).name;
  const programState = useTrainingProgram();
  const [masterMuted] = useMasterMute();
  const nextProgramStep =
    programState.startedKey !== null ? programStep(programState.done.length) : null;

  const bridgeSnap = useDockedBreathSnapshot();
  const useBridgePacer = Boolean(bridgeSnap && bridgeSnap.mode !== 'STANDARD');
  const effectivePacerRunning = useBridgePacer ? Boolean(bridgeSnap?.isRunning) : isPacerRunning;

  const closeAfterStartIfNeeded = (action: PopoverBreathAction, startIfStopped = false) => {
    if (didPopoverActionStartSession(effectivePacerRunning, action, startIfStopped)) {
      onClose();
      onSessionStart?.();
    }
  };

  const cycleSec =
    breathConfig.inhale + breathConfig.holdIn + breathConfig.exhale + breathConfig.holdOut;
  const activeCadenceBpm =
    useBridgePacer && bridgeSnap?.rateBpm && bridgeSnap.rateBpm > 2
      ? Math.round(bridgeSnap.rateBpm * 10) / 10
      : cycleSec > 0
        ? Math.round((60 / cycleSec) * 10) / 10
        : 6.0;
  const ratioText = `${fmtSec(breathConfig.inhale)}-${fmtSec(breathConfig.holdIn)}-${fmtSec(
    breathConfig.exhale
  )}-${fmtSec(breathConfig.holdOut)}`;

  const popup = useDialogFocus();
  const orbRef = useRef<HTMLDivElement>(null);
  const ringCircleRef = useRef<SVGCircleElement>(null);
  const phaseLabelRef = useRef<HTMLDivElement>(null);
  const phaseTimerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const applyIdle = () => {
      if (orbRef.current) {
        orbRef.current.style.transform = 'scale(0.58)';
        orbRef.current.style.backgroundColor = 'rgb(var(--ht-primary-rgb) / 0.25)';
        orbRef.current.style.borderColor = 'var(--ht-primary)';
        orbRef.current.style.boxShadow = '0 0 14px rgb(var(--ht-primary-rgb) / 0.22)';
      }
      if (ringCircleRef.current) {
        ringCircleRef.current.style.strokeDashoffset = String(RING_CIRC);
        ringCircleRef.current.style.stroke = 'var(--ht-primary)';
      }
      if (phaseLabelRef.current) {
        phaseLabelRef.current.textContent = 'Ready';
        phaseLabelRef.current.style.color = isDarkMode ? '#cbd5e1' : '#334155';
      }
      if (phaseTimerRef.current) {
        phaseTimerRef.current.textContent = `${cycleSec.toFixed(1)}s cycle`;
      }
    };

    if (!effectivePacerRunning) {
      applyIdle();
      return;
    }

    let rafId = 0;
    let lastTextMs = 0;
    const renderFrame = (nowPerf: number) => {
      rafId = requestAnimationFrame(renderFrame);

      if (useBridgePacer) {
        const snap = breathSessionBridge.getSnapshot();
        if (snap) {
          const hex = snap.accentHex || '#06b6d4';
          const scale = Math.max(0.36, Math.min(1.0, snap.orbScale));
          if (orbRef.current) {
            orbRef.current.style.transform = `scale(${scale.toFixed(4)})`;
            orbRef.current.style.borderColor = hex;
            orbRef.current.style.backgroundColor = `${hex}38`;
            orbRef.current.style.boxShadow = `0 0 18px ${hex}44`;
          }
          if (ringCircleRef.current) {
            ringCircleRef.current.style.stroke = hex;
            ringCircleRef.current.style.strokeDashoffset = String(
              RING_CIRC * (1 - Math.max(0, Math.min(1, snap.progress)))
            );
          }
          if (nowPerf - lastTextMs >= 75) {
            lastTextMs = nowPerf;
            if (phaseLabelRef.current) {
              phaseLabelRef.current.textContent = snap.phaseLabel;
              phaseLabelRef.current.style.color = hex;
            }
            if (phaseTimerRef.current) {
              phaseTimerRef.current.textContent = snap.timeText;
            }
          }
        }
        return;
      }

      const { inhale, holdIn, exhale, holdOut } = breathConfig;
      const durMs = (inhale + holdIn + exhale + holdOut) * 1000;
      if (durMs <= 0) return;

      const elapsed = (((Date.now() - cycleStartMsRef.current) % durMs) + durMs) % durMs;
      let phase: BreathPhase = 'Inhale';
      let label = 'Inhale';
      let timeLeft = 0;
      let orbScale = 0.55;
      let ringProg = elapsed / durMs;
      let hex = '#06b6d4';

      if (elapsed < inhale * 1000) {
        phase = 'Inhale';
        label = 'Inhale';
        const pDur = inhale * 1000;
        const p = pDur > 0 ? elapsed / pDur : 0;
        timeLeft = (pDur - elapsed) / 1000;
        orbScale = 0.42 + 0.58 * (0.5 - 0.5 * Math.cos(Math.PI * p));
        hex = '#06b6d4';
      } else if (elapsed < (inhale + holdIn) * 1000) {
        phase = 'Hold (Full)';
        label = 'Hold Full';
        const pDur = holdIn * 1000;
        timeLeft = (pDur - (elapsed - inhale * 1000)) / 1000;
        orbScale = 1.0;
        hex = '#f59e0b';
      } else if (elapsed < (inhale + holdIn + exhale) * 1000) {
        phase = 'Exhale';
        label = 'Exhale';
        const pDur = exhale * 1000;
        const p = pDur > 0 ? (elapsed - (inhale + holdIn) * 1000) / pDur : 0;
        timeLeft = (pDur - (elapsed - (inhale + holdIn) * 1000)) / 1000;
        orbScale = 0.42 + 0.58 * (0.5 + 0.5 * Math.cos(Math.PI * p));
        hex = '#10b981';
      } else {
        phase = 'Hold (Empty)';
        label = 'Hold Empty';
        const pDur = holdOut * 1000;
        timeLeft = (pDur - (elapsed - (inhale + holdIn + exhale) * 1000)) / 1000;
        orbScale = 0.42;
        hex = '#a855f7';
      }

      if (orbRef.current) {
        orbRef.current.style.transform = `scale(${orbScale.toFixed(4)})`;
        orbRef.current.style.borderColor = hex;
        orbRef.current.style.backgroundColor = `${hex}38`;
        orbRef.current.style.boxShadow =
          phase === 'Hold (Full)'
            ? `0 0 22px ${hex}55`
            : `0 0 16px ${hex}40`;
      }
      if (ringCircleRef.current) {
        ringCircleRef.current.style.stroke = hex;
        ringCircleRef.current.style.strokeDashoffset = String(
          RING_CIRC * (1 - Math.max(0, Math.min(1, ringProg)))
        );
      }
      if (nowPerf - lastTextMs >= 75) {
        lastTextMs = nowPerf;
        if (phaseLabelRef.current) {
          phaseLabelRef.current.textContent = label;
          phaseLabelRef.current.style.color = hex;
        }
        if (phaseTimerRef.current) {
          phaseTimerRef.current.textContent = `${Math.max(0, timeLeft).toFixed(1)}s`;
        }
      }
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [effectivePacerRunning, useBridgePacer, breathConfig, cycleStartMsRef, isDarkMode, cycleSec]);

  const shellCls = isDarkMode
    ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.97)] border-[rgb(var(--ht-border-rgb)/0.85)] backdrop-blur-xl text-slate-100'
    : 'bg-[rgb(var(--ht-card-rgb)/0.98)] border-[rgb(var(--ht-border-rgb)/0.85)] backdrop-blur-xl text-slate-900';
  const subCardCls = isDarkMode
    ? 'bg-slate-900/65 border-slate-800/90'
    : 'bg-slate-50 border-slate-200';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const dividerCls = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';

  const toneVol = audioConfig.toneVolume ?? 0.35;

  const phaseSliders: {
    key: keyof BreathConfigShape;
    label: string;
    min: number;
    max: number;
    colorClass: string;
  }[] = [
    { key: 'inhale', label: 'Inhale', min: 1.0, max: 12.0, colorClass: 'accent-cyan-500' },
    { key: 'holdIn', label: 'Hold In', min: 0.0, max: 10.0, colorClass: 'accent-amber-500' },
    { key: 'exhale', label: 'Exhale', min: 1.0, max: 14.0, colorClass: 'accent-emerald-500' },
    { key: 'holdOut', label: 'Hold Out', min: 0.0, max: 10.0, colorClass: 'accent-purple-500' }
  ];

  return (
    <div
      ref={popup}
      role="dialog"
      aria-label="Breath Pacer Studio"
      className={`w-[420px] max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-10.75rem)] md:max-h-[min(80vh,calc(100dvh-8.25rem))] overflow-y-auto rounded-xl border p-3 shadow-2xl flex flex-col gap-2.5 ${shellCls}`}
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`h-7 w-7 rounded-lg border inline-flex items-center justify-center shrink-0 ${
              isDarkMode
                ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                : 'border-cyan-500/50 bg-cyan-50 text-cyan-700'
            }`}
          >
            <Wind size={14} />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold tracking-tight leading-none">
              Breath Pacer Studio
            </div>
            <div className={`text-[10.5px] font-mono tabular-nums mt-0.5 ${mutedCls}`}>
              {`${ratioText} · ${activeCadenceBpm.toFixed(1)} br/min`}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Breath Pacer Studio"
          className={`h-7 w-7 inline-flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
            isDarkMode
              ? 'border-slate-800 bg-slate-900 text-slate-400 hover:text-white hover:border-slate-700'
              : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-900'
          }`}
        >
          <X size={13} />
        </button>
      </div>

      {/* Live 60fps Orb + Primary Controls */}
      <div className={`rounded-xl border p-2.5 flex items-center gap-3 ${subCardCls}`}>
        <div className="relative h-16 w-16 shrink-0 flex items-center justify-center">
          <svg
            width="64"
            height="64"
            viewBox="0 0 64 64"
            className="absolute inset-0 -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="32"
              cy="32"
              r={RING_R}
              fill="none"
              stroke={isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.12)'}
              strokeWidth="3"
            />
            <circle
              ref={ringCircleRef}
              cx="32"
              cy="32"
              r={RING_R}
              fill="none"
              stroke="var(--ht-primary)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={RING_CIRC}
              strokeDashoffset={RING_CIRC}
            />
          </svg>
          <div
            ref={orbRef}
            className="h-10 w-10 rounded-full border-2 will-change-transform"
            style={{
              transform: 'scale(0.58)',
              borderColor: 'var(--ht-primary)',
              backgroundColor: 'rgb(var(--ht-primary-rgb) / 0.25)'
            }}
          />
        </div>

        <div className="flex-1 min-w-0">
          <div
            ref={phaseLabelRef}
            className={`text-sm font-semibold leading-tight ${
              isDarkMode ? 'text-slate-200' : 'text-slate-800'
            }`}
          >
            Ready
          </div>
          <div
            ref={phaseTimerRef}
            className={`text-xs font-mono tabular-nums mt-0.5 ${mutedCls}`}
          >
            {`${cycleSec.toFixed(1)}s cycle`}
          </div>
          {effectivePacerRunning && (
            <div className={`text-[10.5px] font-mono tabular-nums mt-0.5 ${mutedCls}`}>
              {protocolRemainingSec !== null
                ? `${formatMmSs(protocolRemainingSec)} left`
                : `${formatMmSs(sessionElapsedSec)} elapsed`}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (useBridgePacer && bridgeSnap?.onToggleRun) bridgeSnap.onToggleRun();
              else onTogglePacer();
              closeAfterStartIfNeeded('toggle');
            }}
            className={`h-8 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              effectivePacerRunning
                ? isDarkMode
                  ? 'border-rose-500/45 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                  : 'border-rose-400 bg-rose-50 text-rose-800 hover:bg-rose-100'
                : isDarkMode
                  ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30'
                  : 'border-cyan-600 bg-cyan-600 text-white hover:bg-cyan-700'
            }`}
          >
            {effectivePacerRunning ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
            <span>{effectivePacerRunning ? 'Stop' : 'Start'}</span>
          </button>

          {effectivePacerRunning && sessionElapsedSec >= 10 && onFinishSession && (
            <button
              type="button"
              onClick={() => {
                onFinishSession();
                onClose();
              }}
              className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                isDarkMode
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              Finish &amp; Log
            </button>
          )}
        </div>
      </div>

      {/* Spoken guide full-width toggle directly under the orb card */}
      {voiceState.available && (
        <button
          type="button"
          aria-pressed={voiceState.on}
          onClick={() => sessionVoice.setOn(!voiceState.on)}
          className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2.5 transition-colors ${
            voiceState.on
              ? isDarkMode
                ? 'border-cyan-400/55 bg-cyan-500/15 text-cyan-100'
                : 'border-cyan-600 bg-cyan-50 text-cyan-950'
              : isDarkMode
                ? 'border-slate-800 bg-slate-900/60 text-slate-200 hover:border-slate-700'
                : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold leading-tight">Spoken guide</div>
            <div className={`text-[11px] leading-snug mt-0.5 ${mutedCls}`}>
              {voiceState.on && masterMuted
                ? 'On, but all sound is muted.'
                : 'A calm voice leads you in and out, then goes quiet.'}
            </div>
          </div>
          <span
            className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${
              voiceState.on
                ? isDarkMode
                  ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-cyan-600 bg-cyan-600 text-white'
                : isDarkMode
                  ? 'border-slate-700 bg-slate-900 text-slate-400'
                  : 'border-slate-300 bg-slate-100 text-slate-600'
            }`}
          >
            {voiceState.on ? 'On' : 'Off'}
          </span>
        </button>
      )}

      {/* Which of the five voices speaks, shown once the guide is on */}
      {voiceState.available && voiceState.on && (
        <div className={`rounded-xl border px-3 ${subCardCls}`}>
          <button
            type="button"
            aria-expanded={showVoices}
            onClick={() => setShowVoices(v => !v)}
            className="w-full min-h-[44px] flex items-center justify-between gap-2 text-left"
          >
            <span className="text-xs font-medium">{`Voice: ${voiceName}`}</span>
            <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${showVoices ? 'rotate-180' : ''}`} />
          </button>
          {showVoices && (
            <div className="pb-3">
              <VoicePicker isDarkMode={isDarkMode} />
            </div>
          )}
        </div>
      )}

      {/* Next four-week program session row above Patterns */}
      {nextProgramStep && !effectivePacerRunning && onStartProgramSession && (
        <div
          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${subCardCls}`}
        >
          <span className="text-xs font-medium leading-snug min-w-0">
            {`Week ${nextProgramStep.week}, session ${nextProgramStep.session}: ${nextProgramStep.title}, ${Math.round(nextProgramStep.durationSec / 60)} min`}
          </span>
          <button
            type="button"
            onClick={() => {
              onStartProgramSession();
              onClose();
              onSessionStart?.();
            }}
            className={`h-10 sm:h-8 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors ${
              isDarkMode
                ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30'
                : 'border-cyan-600 bg-cyan-600 text-white hover:bg-cyan-700'
            }`}
          >
            <Play size={10} fill="currentColor" />
            <span>Start</span>
          </button>
        </div>
      )}

      {/* 6 One-Tap Patterns */}
      <div className="flex flex-col gap-1.5">
        <div className={`text-[10px] font-semibold uppercase tracking-wider ${mutedCls}`}>
          Patterns
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {BREATH_PATTERN_PRESETS.map(preset => {
            const active = patternMatches(breathConfig, preset.config);
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  onUpdateBreathConfig({ ...preset.config }, true);
                  closeAfterStartIfNeeded('preset', true);
                }}
                className={`px-2 py-1.5 rounded-lg border text-left transition-colors ${
                  active
                    ? isDarkMode
                      ? 'border-cyan-400/55 bg-cyan-500/15 text-cyan-100'
                      : 'border-cyan-600 bg-cyan-50 text-cyan-900'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/55 text-slate-300 hover:border-slate-700 hover:text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-950'
                }`}
              >
                <div className="text-[11px] font-semibold leading-tight">{preset.label}</div>
                <div className={`text-[10px] font-mono tabular-nums mt-0.5 ${active ? (isDarkMode ? 'text-cyan-300' : 'text-cyan-700') : mutedCls}`}>
                  {preset.ratio}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick Cadence Strip */}
      <div className={`pt-2.5 border-t flex flex-col gap-2 ${dividerCls}`}>
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[10px] font-semibold uppercase tracking-wider ${mutedCls}`}>
            Cadence (br/min)
          </span>
          <span className={`text-[10.5px] font-mono tabular-nums ${isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}`}>
            {`${activeCadenceBpm.toFixed(1)}/m`}
          </span>
        </div>
        <div className="grid grid-cols-6 gap-1">
          {QUICK_CADENCES.map(rate => {
            const active = Math.abs(activeCadenceBpm - rate) < 0.08;
            return (
              <button
                key={rate}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  const startIfStopped = effectivePacerRunning;
                  onSetPacerRate(rate, startIfStopped, 0.42);
                  closeAfterStartIfNeeded('rate', startIfStopped);
                }}
                className={`h-7 rounded-md border text-[11px] font-mono tabular-nums transition-colors ${
                  active
                    ? isDarkMode
                      ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200 font-semibold'
                      : 'border-cyan-600 bg-cyan-600 text-white font-semibold'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                {rate.toFixed(1)}
              </button>
            );
          })}
        </div>

        {/* 4 Phase Sliders */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-0.5">
          {phaseSliders.map(item => (
            <label key={item.key} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className={mutedCls}>{item.label}</span>
                <span className="font-mono tabular-nums font-medium">
                  {`${breathConfig[item.key].toFixed(1)}s`}
                </span>
              </div>
              <input
                type="range"
                min={item.min}
                max={item.max}
                step={0.5}
                value={breathConfig[item.key]}
                aria-label={`${item.label} duration seconds`}
                onChange={e =>
                  onUpdateBreathConfig(
                    {
                      ...breathConfig,
                      [item.key]: Number(e.target.value)
                    },
                    false
                  )
                }
                className={`w-full h-1.5 rounded-lg cursor-pointer ${item.colorClass}`}
              />
            </label>
          ))}
        </div>
      </div>

      {/* Session Timer, Haptics & Sweet Spot */}
      <div className={`pt-2.5 border-t flex flex-col gap-2 ${dividerCls}`}>
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[10px] font-semibold uppercase tracking-wider ${mutedCls}`}>
            Session Timer
          </span>
          <div
            role="group"
            aria-label="Session length"
            className={`inline-flex items-center p-0.5 rounded-lg border ${
              isDarkMode ? 'border-slate-800 bg-slate-950/70' : 'border-slate-200 bg-slate-100'
            }`}
          >
            {SESSION_DURATION_OPTIONS.map(opt => {
              const active = sessionDurationSec === opt.sec;
              return (
                <button
                  key={opt.sec}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectSessionDuration(opt.sec)}
                  className={`h-6 px-2 rounded-md text-[10.5px] font-mono transition-colors ${
                    active
                      ? isDarkMode
                        ? 'bg-cyan-500/20 text-cyan-200 font-semibold'
                        : 'bg-white text-cyan-800 font-semibold shadow-xs'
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

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={palmHapticsEnabled}
            onClick={onTogglePalmHaptics}
            className={`flex-1 h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              palmHapticsEnabled
                ? isDarkMode
                  ? 'border-cyan-400/55 bg-cyan-500/15 text-cyan-200'
                  : 'border-cyan-600 bg-cyan-50 text-cyan-900'
                : isDarkMode
                  ? 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
            }`}
          >
            <Vibrate size={12} />
            <span>{palmHapticsEnabled ? 'Palm Haptics On' : 'Palm Haptics'}</span>
          </button>

          {onOpenSweetSpot && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSweetSpot();
              }}
              className={`flex-1 h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                isDarkMode
                  ? 'border-teal-400/45 bg-teal-500/15 text-teal-200 hover:bg-teal-500/25'
                  : 'border-teal-600/50 bg-teal-50 text-teal-900 hover:bg-teal-100'
              }`}
            >
              <Sparkles size={12} />
              <span>Find Sweet Spot</span>
            </button>
          )}
        </div>
      </div>

      {/* Breath Audio, Noise Profile, Levels, Bell & Voice Cues */}
      <div className={`pt-2.5 border-t flex flex-col gap-2 ${dividerCls}`}>
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1 ${mutedCls}`}>
            <Sliders size={11} />
            Breath Audio
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={audioEnabled}
              onClick={onToggleAudio}
              className={`h-6 px-2 rounded-md border text-[10.5px] font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                audioEnabled
                  ? isDarkMode
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                    : 'border-emerald-600 bg-emerald-50 text-emerald-800'
                  : isDarkMode
                    ? 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                    : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              {audioEnabled ? <Volume2 size={11} /> : <VolumeX size={11} />}
              <span>{audioEnabled ? 'On' : 'Off'}</span>
            </button>
          </div>
        </div>

        {/* Noise Profile Selector */}
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-1">
          {NOISE_PROFILES.map(profile => {
            const active = audioConfig.noiseType === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                aria-pressed={active}
                title={profile.vibe}
                onClick={() => {
                  onUpdateAudioConfig({ noiseType: profile.id });
                  if (profile.id !== 'off' && !audioEnabled) {
                    onEnableAudio?.(profile.id);
                  }
                }}
                className={`h-6 px-1 rounded-md border text-[10px] font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                  active
                    ? isDarkMode
                      ? 'border-slate-500 bg-slate-800 text-white'
                      : 'border-slate-700 bg-slate-900 text-white'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/50 text-slate-400 hover:text-slate-200'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: profile.colorHex }}
                  aria-hidden="true"
                />
                <span>{profile.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* 3 Audio Level Sliders */}
        <div className="grid grid-cols-3 gap-2">
          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className={mutedCls}>Wave</span>
              <span className="font-mono tabular-nums">{`${Math.round(audioConfig.waveVolume * 100)}%`}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audioConfig.waveVolume}
              aria-label="Breath wave noise volume"
              onChange={e => onUpdateAudioConfig({ waveVolume: Number(e.target.value) })}
              className="w-full h-1.5 accent-cyan-500 cursor-pointer"
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className={mutedCls}>Tone</span>
              <span className="font-mono tabular-nums">{`${Math.round(toneVol * 100)}%`}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={toneVol}
              aria-label="Breath tone volume"
              onChange={e => onUpdateAudioConfig({ toneVolume: Number(e.target.value) })}
              className="w-full h-1.5 accent-emerald-500 cursor-pointer"
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className={mutedCls}>Chime</span>
              <span className="font-mono tabular-nums">{`${Math.round(audioConfig.chimeVolume * 100)}%`}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audioConfig.chimeVolume}
              aria-label="Breath chime volume"
              onChange={e => onUpdateAudioConfig({ chimeVolume: Number(e.target.value) })}
              className="w-full h-1.5 accent-amber-500 cursor-pointer"
            />
          </label>
        </div>

        {/* Bell Type Pills */}
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[10.5px] flex items-center gap-1 ${mutedCls}`}>
            <Bell size={11} />
            Phase Bell
          </span>
          <div className="inline-flex items-center gap-1">
            {BELL_OPTIONS.map(bell => {
              const active = audioConfig.bellType === bell.id;
              return (
                <button
                  key={bell.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdateAudioConfig({ bellType: bell.id })}
                  className={`h-6 px-2.5 rounded-md border text-[10.5px] font-medium transition-colors ${
                    active
                      ? isDarkMode
                        ? 'border-amber-400/55 bg-amber-500/15 text-amber-200'
                        : 'border-amber-500 bg-amber-50 text-amber-900'
                      : isDarkMode
                        ? 'border-slate-800 bg-slate-900/55 text-slate-400 hover:text-slate-200'
                        : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {bell.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Footer Link to Full Breath Studio */}
      {onOpenBreathStudio && (
        <div className={`pt-2 border-t ${dividerCls}`}>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenBreathStudio();
            }}
            className={`w-full h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
              isDarkMode
                ? 'border-slate-700 bg-slate-900/70 text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:border-cyan-500 hover:bg-white'
            }`}
          >
            <Compass size={12} />
            <span>Open Full Breath Studio</span>
          </button>
        </div>
      )}
    </div>
  );
};
