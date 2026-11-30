import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Headphones, Mic2, MicOff, Speaker, Trash2, Volume2, VolumeX } from 'lucide-react';
import { DiagnosticsMetrics, VoiceMetrics } from '../../types';
import { loadContextTags, saveContextTags } from '../../services/chronobiologyStore';
import {
  ENVELOPE_FREQS,
  ENVELOPE_MAX_HZ,
  ENVELOPE_MIN_HZ,
  ENVELOPE_POINTS,
  HumRecord,
  HumTracker,
  LOCK_CENTS,
  centsBetween,
  detectPitchYin,
  estimateFormants,
  measurePerturbation,
  steadinessScore,
  vowelHint
} from '../../services/voicePitch';
import { audioArbiter, createAudioContext } from '../../services/audioArbiter';
import { moduleAudioEngine } from '../../services/moduleAudioEngine';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionSegmentedControl
} from '../shared/ModuleTemplatePrimitives';

const TARGET_HUM_OPTIONS = [
  { value: 108, label: '108 Hz' },
  { value: 128, label: '128 Hz' },
  { value: 136.1, label: '136.1' },
  { value: 144, label: '144 Hz' },
  { value: 172.1, label: '172.1' },
  { value: 216, label: '216 Hz' }
];

/** Analysis cadence (Hz) — detection only; display state updates far slower. */
const ANALYSIS_MS = 50;
const DISPLAY_MS = 333;
const EMIT_MS = 1000;
const TRACE_WINDOW_MS = 20000;
const LOCK_HOLD_MS = 2000;
/** In speaker mode the reference hum is a short cue, then fades so the mic hears only you. */
const CUE_SEC = 3;
const CUE_TAIL_MS = 450;
const HUM_LEVEL = 0.13;
const HEADPHONES_KEY = 'sonicMirror.headphones';

const ZERO_VOICE: VoiceMetrics = { formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0, f0Hz: 0 };

interface LiveDisplay {
  f0: number;
  cents: number | null;
  clarity: number;
  jitter: number;
  shimmer: number;
  hnr: number;
  f1: number;
  f2: number;
  holdSec: number;
  locked: boolean;
  humSec: number;
  liveSteadiness: number | null;
  gated: boolean;
}

const IDLE_DISPLAY: LiveDisplay = {
  f0: 0,
  cents: null,
  clarity: 0,
  jitter: 0,
  shimmer: 0,
  hnr: 0,
  f1: 0,
  f2: 0,
  holdSec: 0,
  locked: false,
  humSec: 0,
  liveSteadiness: null,
  gated: false
};

interface SonicMirrorModuleProps {
  id: string;
  index: number;
  diagnostics?: DiagnosticsMetrics;
  onAnalysis?: (metrics: VoiceMetrics) => void;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

const readHeadphonesPref = (): boolean => {
  try {
    return window.localStorage.getItem(HEADPHONES_KEY) === '1';
  } catch {
    return false;
  }
};

const fmtCents = (c: number) => `${c >= 0 ? '+' : ''}${Math.round(c)}¢`;

export const SonicMirrorModule: React.FC<SonicMirrorModuleProps> = ({
  id,
  index,
  diagnostics,
  onAnalysis,
  isMinimized,
  isPowered,
  onToggleMinimize,
  onTogglePower,
  onOpenInfo,
  onDragStart,
  onDragOver,
  onDrop,
  isDragOver,
  mode,
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const isIntuitive = globalLens === 'INTUITIVE';
  const isFrontier = globalLens === 'FRONTIER';

  // ---- Microphone analysis refs ----
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timeBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const freqBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const analysisTimerRef = useRef<number | null>(null);
  const trackerRef = useRef(new HumTracker());

  /** Heavily smoothed spectrum (dBFS) and LPC envelope (dB, peak-normalised) on the log grid. */
  const specDbRef = useRef(new Float32Array(ENVELOPE_POINTS).fill(-120));
  const envDbRef = useRef(new Float32Array(ENVELOPE_POINTS).fill(-60));
  const envValidRef = useRef(false);
  const traceRef = useRef<Array<{ t: number; c: number }>>([]);
  const liveRef = useRef({
    ...IDLE_DISPLAY,
    holdStart: 0,
    lastDisplay: 0,
    lastEmit: 0,
    lastEmitted: ZERO_VOICE,
    tick: 0
  });
  const onAnalysisRef = useRef(onAnalysis);
  onAnalysisRef.current = onAnalysis;

  // ---- Reference hum refs ----
  const humCtxRef = useRef<AudioContext | null>(null);
  const humNodesRef = useRef<{
    oscFund: OscillatorNode;
    oscOct: OscillatorNode;
    gain: GainNode;
    disconnectAll: () => void;
  } | null>(null);
  const cueTimerRef = useRef<number | null>(null);
  /** performance.now() until which mic detection is paused (speaker-bleed guard). */
  const gateUntilRef = useRef(0);

  const [isMicActive, setIsMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [targetHz, setTargetHz] = useState<number>(136.1);
  const [isHumPlaying, setIsHumPlaying] = useState(false);
  const [headphones, setHeadphones] = useState<boolean>(readHeadphonesPref);
  const [display, setDisplay] = useState<LiveDisplay>(IDLE_DISPLAY);
  const [hums, setHums] = useState<HumRecord[]>([]);
  const [speechTagActive, setSpeechTagActive] = useState<boolean>(() => loadContextTags().speechActive);

  const toggleSpeechGuard = () => {
    setSpeechTagActive(prev => {
      const next = !prev;
      const current = loadContextTags();
      saveContextTags({ ...current, speechActive: next });
      return next;
    });
  };

  const targetRef = useRef(targetHz);
  targetRef.current = targetHz;
  const headphonesRef = useRef(headphones);
  headphonesRef.current = headphones;

  useEffect(() => {
    try {
      window.localStorage.setItem(HEADPHONES_KEY, headphones ? '1' : '0');
    } catch {
      // storage unavailable
    }
  }, [headphones]);

  // ------------------------------------------------------------------
  // Reference hum
  // ------------------------------------------------------------------
  const clearCueTimer = () => {
    if (cueTimerRef.current !== null) {
      window.clearTimeout(cueTimerRef.current);
      cueTimerRef.current = null;
    }
  };

  const stopHumDrone = useCallback(() => {
    clearCueTimer();
    const nodes = humNodesRef.current;
    humNodesRef.current = null;
    const ctx = humCtxRef.current;
    if (nodes && ctx && ctx.state !== 'closed') {
      const now = ctx.currentTime;
      try {
        nodes.gain.gain.cancelScheduledValues(now);
        nodes.gain.gain.setTargetAtTime(0.0001, now, 0.12);
        window.setTimeout(() => {
          try {
            nodes.oscFund.stop();
            nodes.oscOct.stop();
          } catch {
            // already stopped
          }
          nodes.disconnectAll();
        }, 700);
      } catch {
        // ignore teardown errors
      }
      // Keep the mic gated through the release tail so the decay isn't measured as your voice
      gateUntilRef.current = performance.now() + 700 + CUE_TAIL_MS;
    }
    setIsHumPlaying(false);
    audioArbiter.release('sonic-mirror-hum');
    moduleAudioEngine.setNativeActive(id, false);
  }, [id]);

  const stopHumRef = useRef(stopHumDrone);
  stopHumRef.current = stopHumDrone;

  useEffect(() => {
    const unregister = audioArbiter.register('sonic-mirror-hum', 'DRONE', () => stopHumRef.current());
    return () => {
      unregister();
    };
  }, []);

  // Follow the global master volume (but don't depend on the chimes toggle — this drone is an explicit user action)
  useEffect(() => {
    return sensoryCueEngine.subscribe(cfg => {
      const nodes = humNodesRef.current;
      const ctx = humCtxRef.current;
      if (!nodes || !ctx || ctx.state === 'closed') return;
      nodes.gain.gain.setTargetAtTime(Math.max(0.0001, HUM_LEVEL * cfg.masterVolume), ctx.currentTime, 0.15);
    });
  }, []);

  // Glide an active hum to a new target
  useEffect(() => {
    const nodes = humNodesRef.current;
    const ctx = humCtxRef.current;
    if (!isHumPlaying || !nodes || !ctx || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    nodes.oscFund.frequency.setTargetAtTime(targetHz, now, 0.12);
    nodes.oscOct.frequency.setTargetAtTime(targetHz * 2, now, 0.12);
    moduleAudioEngine.setNativeActive(id, true, {
      profileLabel: 'Vocal Hum Reference',
      tuningSummary: `${targetHz} Hz`,
      onPreempt: () => stopHumRef.current()
    });
  }, [targetHz, isHumPlaying, id]);

  const startHum = useCallback(
    (asCue: boolean) => {
      audioArbiter.claim('sonic-mirror-hum', 'DRONE');
      if (!humCtxRef.current || humCtxRef.current.state === 'closed') {
        humCtxRef.current = createAudioContext();
      }
      const ctx = humCtxRef.current;
      if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});

      const now = ctx.currentTime;
      const f = targetRef.current;
      const oscFund = ctx.createOscillator();
      const oscOct = ctx.createOscillator();
      const octGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      oscFund.type = 'sine';
      oscFund.frequency.setValueAtTime(f, now);
      oscOct.type = 'triangle';
      oscOct.frequency.setValueAtTime(f * 2, now);
      octGain.gain.setValueAtTime(0.22, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(480, now);
      filter.Q.setValueAtTime(1.1, now);

      const level = Math.max(0.0001, HUM_LEVEL * sensoryCueEngine.getConfig().masterVolume);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(level, now + 0.4);

      oscFund.connect(filter);
      oscOct.connect(octGain);
      octGain.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      oscFund.start(now);
      oscOct.start(now);

      humNodesRef.current = {
        oscFund,
        oscOct,
        gain,
        disconnectAll: () => {
          [oscFund, oscOct, octGain, filter, gain].forEach(n => {
            try {
              n.disconnect();
            } catch {
              // ignore
            }
          });
        }
      };
      setIsHumPlaying(true);
      moduleAudioEngine.setNativeActive(id, true, {
        profileLabel: 'Vocal Hum Reference',
        tuningSummary: `${f} Hz`,
        onPreempt: () => stopHumRef.current()
      });

      clearCueTimer();
      if (asCue) {
        gateUntilRef.current = Number.POSITIVE_INFINITY;
        cueTimerRef.current = window.setTimeout(() => {
          cueTimerRef.current = null;
          stopHumRef.current();
        }, CUE_SEC * 1000);
      } else {
        gateUntilRef.current = 0;
      }
    },
    [id]
  );

  const toggleHum = useCallback(() => {
    if (humNodesRef.current) {
      stopHumDrone();
      return;
    }
    // Speaker + mic on → short cue so the mic doesn't hear the speaker; otherwise a continuous drone
    startHum(!headphonesRef.current && !!analyserRef.current);
  }, [startHum, stopHumDrone]);

  // Switching to headphones mid-cue turns the cue into a continuous drone
  useEffect(() => {
    if (headphones && humNodesRef.current && cueTimerRef.current !== null) {
      clearCueTimer();
      gateUntilRef.current = 0;
    }
  }, [headphones]);

  // ------------------------------------------------------------------
  // Microphone + analysis loop
  // ------------------------------------------------------------------
  const emit = (m: VoiceMetrics) => {
    liveRef.current.lastEmitted = m;
    onAnalysisRef.current?.(m);
  };

  const finishHum = (rec: HumRecord | null) => {
    if (rec) setHums(prev => [rec, ...prev].slice(0, 12));
  };

  const stopMic = useCallback(() => {
    if (analysisTimerRef.current !== null) {
      window.clearInterval(analysisTimerRef.current);
      analysisTimerRef.current = null;
    }
    finishHum(trackerRef.current.flush(performance.now()));
    trackerRef.current.reset();
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    analyserRef.current = null;
    timeBufRef.current = null;
    freqBufRef.current = null;
    traceRef.current = [];
    envValidRef.current = false;
    specDbRef.current.fill(-120);
    Object.assign(liveRef.current, IDLE_DISPLAY, { holdStart: 0 });
    setDisplay(IDLE_DISPLAY);
    const last = liveRef.current.lastEmitted;
    if (last.hnr !== 0 || last.formantTuning !== 0) emit(ZERO_VOICE);
  }, []);

  const runAnalysis = useCallback(() => {
    const analyser = analyserRef.current;
    const timeBuf = timeBufRef.current;
    const freqBuf = freqBufRef.current;
    const actx = audioCtxRef.current;
    if (!analyser || !timeBuf || !freqBuf || !actx) return;
    const sr = actx.sampleRate;
    const now = performance.now();
    const live = liveRef.current;
    const target = targetRef.current;
    live.tick++;

    analyser.getFloatTimeDomainData(timeBuf);
    const gated = !headphonesRef.current && now < gateUntilRef.current;
    const frame = gated
      ? { f0: 0, clarity: 0, rms: 0, voiced: false }
      : detectPitchYin(timeBuf, sr);
    const pert = frame.voiced ? measurePerturbation(timeBuf, sr, frame.f0) : null;
    const { f0, finished } = trackerRef.current.push(now, frame, pert, target);
    finishHum(finished);

    const cents = f0 > 0 ? centsBetween(f0, target) : null;
    const trace = traceRef.current;
    trace.push({ t: now, c: cents ?? Number.NaN });
    while (trace.length && now - trace[0].t > TRACE_WINDOW_MS) trace.shift();

    if (cents !== null && Math.abs(cents) <= LOCK_CENTS) {
      if (!live.holdStart) live.holdStart = now;
    } else {
      live.holdStart = 0;
    }

    // Slow EMAs keep the readouts calm
    if (pert && pert.cycles >= 3) {
      const a = 0.2;
      live.jitter = live.jitter ? live.jitter + a * (pert.jitter - live.jitter) : pert.jitter;
      live.shimmer = live.shimmer ? live.shimmer + a * (pert.shimmer - live.shimmer) : pert.shimmer;
      live.hnr = live.hnr ? live.hnr + a * (pert.hnr - live.hnr) : pert.hnr;
    }
    live.clarity = live.clarity + 0.2 * ((frame.voiced ? frame.clarity : 0) - live.clarity);

    // Smoothed magnitude spectrum on the shared log grid
    analyser.getFloatFrequencyData(freqBuf);
    const binHz = sr / analyser.fftSize;
    const spec = specDbRef.current;
    for (let p = 0; p < ENVELOPE_POINTS; p++) {
      const pos = ENVELOPE_FREQS[p] / binHz;
      const i0 = Math.floor(pos);
      const fr = pos - i0;
      const v0 = freqBuf[i0] ?? -140;
      const v1 = freqBuf[i0 + 1] ?? v0;
      const v = Number.isFinite(v0) && Number.isFinite(v1) ? v0 + (v1 - v0) * fr : -140;
      spec[p] += 0.1 * (v - spec[p]);
    }

    // LPC formants ~6×/s on voiced frames
    if (frame.voiced && live.tick % 3 === 0) {
      const fm = estimateFormants(timeBuf, sr);
      if (fm) {
        let max = -Infinity;
        for (let p = 0; p < ENVELOPE_POINTS; p++) if (fm.envelopeDb[p] > max) max = fm.envelopeDb[p];
        const env = envDbRef.current;
        const k = envValidRef.current ? 0.2 : 1;
        for (let p = 0; p < ENVELOPE_POINTS; p++) env[p] += k * (fm.envelopeDb[p] - max - env[p]);
        envValidRef.current = true;
        if (fm.f1 > 0) live.f1 = live.f1 ? live.f1 + 0.25 * (fm.f1 - live.f1) : fm.f1;
        if (fm.f2 > 0) live.f2 = live.f2 ? live.f2 + 0.25 * (fm.f2 - live.f2) : fm.f2;
      }
    }

    live.f0 = f0;
    live.cents = cents;
    live.gated = gated;
    live.holdSec = live.holdStart ? (now - live.holdStart) / 1000 : 0;
    live.locked = live.holdStart > 0 && now - live.holdStart >= LOCK_HOLD_MS;
    live.humSec = trackerRef.current.activeHumSec;

    if (now - live.lastDisplay >= DISPLAY_MS) {
      live.lastDisplay = now;
      // Live steadiness from the last 2 s of voiced frames
      const recent = trace.filter(s => now - s.t <= 2000 && Number.isFinite(s.c));
      let liveSteadiness: number | null = null;
      if (recent.length >= 12) {
        const m = recent.reduce((s, v) => s + v.c, 0) / recent.length;
        const sd = Math.sqrt(recent.reduce((s, v) => s + (v.c - m) * (v.c - m), 0) / recent.length);
        liveSteadiness = steadinessScore(sd, live.jitter);
      }
      setDisplay({
        f0: live.f0,
        cents: live.cents,
        clarity: live.clarity,
        jitter: live.jitter,
        shimmer: live.shimmer,
        hnr: live.hnr,
        f1: live.f1,
        f2: live.f2,
        holdSec: live.holdSec,
        locked: live.locked,
        humSec: live.humSec,
        liveSteadiness,
        gated: live.gated
      });
    }

    // Feed the global bio engine at most 1×/s, and only on meaningful change
    if (now - live.lastEmit >= EMIT_MS) {
      live.lastEmit = now;
      const voiced = live.f0 > 0;
      const next: VoiceMetrics = voiced
        ? {
            formantTuning: Math.round(live.clarity * 100),
            jitter: +live.jitter.toFixed(2),
            shimmer: +live.shimmer.toFixed(1),
            hnr: +live.hnr.toFixed(1),
            f0Hz: +live.f0.toFixed(1)
          }
        : ZERO_VOICE;
      const prev = live.lastEmitted;
      const changed =
        Math.abs(next.formantTuning - prev.formantTuning) >= 2 ||
        Math.abs(next.hnr - prev.hnr) >= 0.5 ||
        Math.abs(next.jitter - prev.jitter) >= 0.1 ||
        Math.abs(next.shimmer - prev.shimmer) >= 0.5 ||
        Math.abs((next.f0Hz ?? 0) - (prev.f0Hz ?? 0)) >= 1.5;
      if (changed) emit(next);
    }
  }, []);

  const toggleMic = async () => {
    setMicError(null);
    if (isMicActive) {
      stopMic();
      setIsMicActive(false);
      return;
    }
    try {
      // Raw capture: browser voice processing distorts HNR, jitter and shimmer
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }
      });
      const ctx = createAudioContext();
      if (!ctx) throw new Error('no audio');
      streamRef.current = stream;
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0.85;
      src.connect(analyser);
      analyserRef.current = analyser;
      timeBufRef.current = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      freqBufRef.current = new Float32Array(new ArrayBuffer(analyser.frequencyBinCount * 4));
      trackerRef.current.reset();
      analysisTimerRef.current = window.setInterval(runAnalysis, ANALYSIS_MS);
      setIsMicActive(true);
      // A continuous drone through speakers would be heard by the mic: convert it to a cue
      if (humNodesRef.current && !headphonesRef.current) {
        gateUntilRef.current = Number.POSITIVE_INFINITY;
        clearCueTimer();
        cueTimerRef.current = window.setTimeout(() => {
          cueTimerRef.current = null;
          stopHumRef.current();
        }, 1500);
      }
    } catch {
      streamRef.current?.getTracks().forEach(t => t.stop());
      streamRef.current = null;
      setMicError('Microphone access denied or unavailable.');
    }
  };

  // Power-off & unmount cleanup
  useEffect(() => {
    if (!isPowered) {
      if (humNodesRef.current) stopHumDrone();
      if (analyserRef.current) {
        stopMic();
        setIsMicActive(false);
      }
    }
  }, [isPowered, stopHumDrone, stopMic]);

  useEffect(() => {
    return () => {
      stopMic();
      stopHumRef.current();
      if (humCtxRef.current && humCtxRef.current.state !== 'closed') humCtxRef.current.close().catch(() => {});
      humCtxRef.current = null;
    };
  }, [stopMic]);

  // Reset hold timer when target changes
  useEffect(() => {
    liveRef.current.holdStart = 0;
  }, [targetHz]);

  // ------------------------------------------------------------------
  // Drawing
  // ------------------------------------------------------------------
  const drawRef = useRef({ isMicActive, isDarkMode, targetHz, isHumPlaying, isIntuitive });
  const specFluidRef = useRef({
    spec: new SpectrumFluid({ omega: 9 }),
    env: new SpectrumFluid({ omega: 6.2 }),
    xs: new Float32Array(ENVELOPE_POINTS),
    ys: new Float32Array(ENVELOPE_POINTS),
    f0: 0,
    f1: 0,
    f2: 0
  });
  drawRef.current = { isMicActive, isDarkMode, targetHz, isHumPlaying, isIntuitive };

  const xOfHz = (hz: number, padL: number, plotW: number) =>
    padL + (Math.log(hz / ENVELOPE_MIN_HZ) / Math.log(ENVELOPE_MAX_HZ / ENVELOPE_MIN_HZ)) * plotW;

  const drawSpectrum = ({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { isMicActive: active, isDarkMode: dark, targetHz: tgt, isHumPlaying: humOn, isIntuitive: intu } = drawRef.current;
    const live = liveRef.current;
    ctx.clearRect(0, 0, width, height);
    const padL = 8;
    const padR = 8;
    const padT = 18;
    const padB = 18;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const muted = dark ? '#64748b' : '#94a3b8';
    const label = dark ? '#94a3b8' : '#475569';

    // Vagal hum band 100–150 Hz
    const x100 = xOfHz(100, padL, plotW);
    const x150 = xOfHz(150, padL, plotW);
    ctx.fillStyle = 'rgba(45, 212, 191, 0.10)';
    ctx.fillRect(x100, padT, x150 - x100, plotH);
    ctx.font = '10px monospace';
    ctx.fillStyle = '#2dd4bf';
    ctx.fillText(intu ? 'calming hum zone' : 'vagal hum band', x100 + 2, padT - 5);

    // Gridlines
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.10)' : 'rgba(71,85,105,0.12)';
    ctx.lineWidth = 1;
    ctx.fillStyle = label;
    for (const hz of [100, 200, 500, 1000, 2000, 4000]) {
      const x = xOfHz(hz, padL, plotW);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      const t = hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
      ctx.fillText(t, Math.min(width - 22, x + 2), height - 5);
    }

    // Target marker
    const xT = xOfHz(tgt, padL, plotW);
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = humOn ? '#fbbf24' : 'rgba(245, 158, 11, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xT, padT);
    ctx.lineTo(xT, padT + plotH);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#fbbf24';
    ctx.textAlign = 'right';
    ctx.fillText(intu ? `your note ${tgt} Hz` : `target ${tgt} Hz`, width - padR, padT - 5);
    ctx.textAlign = 'left';

    const sf = specFluidRef.current;
    if (!active) {
      sf.spec.reset();
      sf.env.reset();
      sf.f0 = sf.f1 = sf.f2 = 0;
      ctx.fillStyle = muted;
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(intu ? 'Turn on the mic, then hum on a slow breath out' : 'Enable Mic, then hum on a slow exhale', width / 2, padT + plotH / 2);
      ctx.textAlign = 'left';
      return;
    }

    // Superfluid: every point springs toward the measured value; drawn as a
    // monotone spline (passes through each point, no invented bumps).
    const xs = sf.xs;
    const ys = sf.ys;
    for (let p = 0; p < ENVELOPE_POINTS; p++) xs[p] = xOfHz(ENVELOPE_FREQS[p], padL, plotW);

    // Smoothed spectrum (soft fill), −110…−20 dBFS (fixed absolute scale)
    sf.spec.step(ENVELOPE_FREQS, specDbRef.current, dt);
    const spec = sf.spec.values;
    const yOfDb = (db: number) => padT + plotH * (1 - Math.max(0, Math.min(1, (db + 110) / 90)));
    for (let p = 0; p < ENVELOPE_POINTS; p++) ys[p] = yOfDb(spec[p]);
    ctx.beginPath();
    ctx.moveTo(padL, padT + plotH);
    traceMonotoneSpline(ctx, xs, ys, ENVELOPE_POINTS, true);
    ctx.lineTo(padL + plotW, padT + plotH);
    ctx.closePath();
    ctx.fillStyle = dark ? 'rgba(52, 211, 153, 0.18)' : 'rgba(16, 185, 129, 0.16)';
    ctx.fill();

    // LPC vocal-tract envelope (peak-normalised, 40 dB range)
    if (envValidRef.current) {
      sf.env.step(ENVELOPE_FREQS, envDbRef.current, dt);
      const env = sf.env.values;
      for (let p = 0; p < ENVELOPE_POINTS; p++) ys[p] = padT + plotH * 0.08 + plotH * 0.88 * Math.min(1, Math.max(0, -env[p] / 40));
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, ENVELOPE_POINTS);
      ctx.strokeStyle = dark ? 'rgba(196, 181, 253, 0.85)' : 'rgba(124, 58, 237, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.fillStyle = dark ? '#c4b5fd' : '#7c3aed';
      sf.f1 = live.f1 > 0 ? (sf.f1 > 0 ? glide(sf.f1, live.f1, 6, dt) : live.f1) : 0;
      sf.f2 = live.f2 > 0 ? (sf.f2 > 0 ? glide(sf.f2, live.f2, 6, dt) : live.f2) : 0;
      for (const [name, f] of [
        ['F1', sf.f1],
        ['F2', sf.f2]
      ] as const) {
        if (f > ENVELOPE_MIN_HZ && f < ENVELOPE_MAX_HZ) {
          const x = xOfHz(f, padL, plotW);
          ctx.fillRect(x - 0.5, padT + plotH - 8, 1, 8);
          if (!intu) ctx.fillText(name, x + 2, padT + plotH - 2);
        }
      }
    }

    // f0 + harmonic ticks (glide between pitch readings)
    sf.f0 = live.f0 > 0 ? (sf.f0 > 0 ? glide(sf.f0, live.f0, 10, dt) : live.f0) : 0;
    if (sf.f0 > 0) {
      ctx.fillStyle = live.locked ? '#10b981' : '#2dd4bf';
      for (let h = 1; h <= 8; h++) {
        const hz = sf.f0 * h;
        if (hz > ENVELOPE_MAX_HZ) break;
        const x = xOfHz(hz, padL, plotW);
        const len = h === 1 ? 14 : 6;
        ctx.globalAlpha = h === 1 ? 1 : 0.55;
        ctx.fillRect(x - (h === 1 ? 1 : 0.5), padT, h === 1 ? 2 : 1, len);
      }
      ctx.globalAlpha = 1;
    }
  };

  const drawTrace = ({ ctx, width, height }: CanvasDrawContext) => {
    const { isMicActive: active, isDarkMode: dark, isIntuitive: intu } = drawRef.current;
    const live = liveRef.current;
    ctx.clearRect(0, 0, width, height);
    const padL = 34;
    const padR = 8;
    const padT = 8;
    const padB = 14;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const RANGE = 150;
    const yOf = (c: number) => padT + plotH / 2 - (Math.max(-RANGE, Math.min(RANGE, c)) / RANGE) * (plotH / 2);
    const label = dark ? '#94a3b8' : '#475569';

    // ±25¢ lock band
    ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
    ctx.fillRect(padL, yOf(LOCK_CENTS), plotW, yOf(-LOCK_CENTS) - yOf(LOCK_CENTS));
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.18)' : 'rgba(71,85,105,0.2)';
    ctx.lineWidth = 1;
    ctx.font = '9px monospace';
    ctx.fillStyle = label;
    ctx.textAlign = 'right';
    for (const c of [100, 0, -100]) {
      ctx.beginPath();
      ctx.moveTo(padL, yOf(c));
      ctx.lineTo(padL + plotW, yOf(c));
      ctx.stroke();
      ctx.fillText(intu ? (c === 0 ? 'on' : c > 0 ? 'high' : 'low') : c === 0 ? '0¢' : fmtCents(c), padL - 4, yOf(c) + 3);
    }
    ctx.textAlign = 'left';
    ctx.fillText(intu ? '20 s ago' : '−20 s', padL, height - 3);
    ctx.textAlign = 'right';
    ctx.fillText('now', padL + plotW, height - 3);
    ctx.textAlign = 'left';

    if (!active) return;
    const now = performance.now();
    const trace = traceRef.current;
    ctx.strokeStyle = live.locked ? '#10b981' : '#2dd4bf';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let pen = false;
    for (const s of trace) {
      const x = padL + plotW * (1 - (now - s.t) / TRACE_WINDOW_MS);
      if (!Number.isFinite(s.c) || x < padL) {
        pen = false;
        continue;
      }
      const y = yOf(s.c);
      if (!pen) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      pen = true;
    }
    ctx.stroke();

    if (live.cents !== null) {
      ctx.fillStyle = live.locked ? '#10b981' : '#2dd4bf';
      ctx.beginPath();
      ctx.arc(padL + plotW, yOf(live.cents), 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (live.gated) {
      ctx.fillStyle = '#fbbf24';
      ctx.textAlign = 'center';
      ctx.font = '10px monospace';
      ctx.fillText(intu ? 'listen to the note… your turn when it fades' : 'listening to the reference… your turn when it fades', padL + plotW / 2, padT + 12);
      ctx.textAlign = 'left';
    }
  };

  // ------------------------------------------------------------------
  // Derived text
  // ------------------------------------------------------------------
  const d = display;
  const voiced = isMicActive && d.f0 > 0;
  const lastHum = hums[0];
  const bestSteady = hums.length ? Math.max(...hums.map(h => h.steadiness)) : 0;
  const avgSteady = hums.length ? hums.reduce((s, h) => s + h.steadiness, 0) / hums.length : 0;
  const longestHum = hums.length ? Math.max(...hums.map(h => h.durationSec)) : 0;
  const vowel = voiced ? vowelHint(d.f1, d.f2) : '--';

  const pitchWord = (c: number | null) => {
    if (c === null) return 'no hum detected';
    if (Math.abs(c) <= LOCK_CENTS) return 'right on target';
    if (Math.abs(c) <= 100) return c > 0 ? 'a little high' : 'a little low';
    return c > 0 ? 'well above target' : 'well below target';
  };
  const smoothWord = (hnr: number) => (hnr >= 20 ? 'very smooth' : hnr >= 12 ? 'smooth' : hnr >= 7 ? 'a bit breathy' : 'breathy');

  const coachingCue = (() => {
    if (!isMicActive) {
      return isIntuitive
        ? `Turn on the mic, breathe in, then hum "mmm" gently on a long exhale. Tap Ref Hum first if you'd like to hear the ${targetHz} Hz note.`
        : isFrontier
          ? `Enable Mic and sustain a nasal "mm" near ${targetHz} Hz on the exhale to set up self-generated thoracic and sinus vibration.`
          : `Enable Mic (raw capture, no AGC/denoise). Sustain "mm" on the exhale; f₀ by YIN, local jitter/shimmer per glottal cycle, HNR from autocorrelation.`;
    }
    if (d.gated) return isIntuitive ? 'Listen to the reference note… hum it back as it fades.' : 'Reference cue playing through speakers; detection paused to avoid measuring speaker bleed.';
    if (!voiced) return isIntuitive ? 'Ready when you are. Breathe in, then hum on a slow exhale.' : 'Unvoiced: waiting for a periodic signal (clarity ≥ 0.65, 70–500 Hz).';
    if (isIntuitive) {
      return `${Math.round(d.f0)} Hz, ${pitchWord(d.cents)}. Your hum sounds ${smoothWord(d.hnr)}.${d.locked ? ` Holding steady for ${d.holdSec.toFixed(0)} s.` : ''}`;
    }
    if (isFrontier) {
      return `Entrainment ${d.locked ? `locked ${d.holdSec.toFixed(0)} s` : 'seeking'} · ${d.cents !== null ? fmtCents(d.cents) : ''} vs ${targetHz} Hz · tract shape ≈ "${vowel}" (F1 ${Math.round(d.f1)} / F2 ${Math.round(d.f2)} Hz).`;
    }
    return `f₀ ${d.f0.toFixed(1)} Hz (${d.cents !== null ? fmtCents(d.cents) : '--'}) · jitter ${d.jitter.toFixed(2)}% · shimmer ${d.shimmer.toFixed(1)}% · HNR ${d.hnr.toFixed(1)} dB.`;
  })();

  const headerValue = voiced
    ? `${Math.round(d.f0)} Hz`
    : isMicActive
      ? 'Listening'
      : isHumPlaying
        ? `${targetHz} Hz`
        : isIntuitive
          ? 'Mic off'
          : 'Mic Idle';
  const headerAccent = d.locked ? '#10b981' : voiced ? '#2dd4bf' : isHumPlaying ? '#f59e0b' : '#94a3b8';

  const humButtonLabel = isIntuitive
    ? isHumPlaying
      ? 'Stop the note'
      : `Play the note (${targetHz} Hz)`
    : isHumPlaying
      ? 'Stop Ref Hum'
      : headphones || !isMicActive
        ? `Ref Hum ${targetHz} Hz`
        : `Cue ${targetHz} Hz`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Calming Hum Coach', empirical: 'Sonic Mirror (Vocal Vagal Spectrum)' }}
      subtitle={{
        intuitive: 'Hum along to a note and see how steady and smooth your voice is',
        empirical: 'Precision Hum Pitch Lock · Jitter, Shimmer, HNR & Formants'
      }}
      icon={<Mic2 className="w-4 h-4 text-emerald-400" />}
      isMinimized={isMinimized}
      isPowered={isPowered}
      onToggleMinimize={onToggleMinimize}
      onTogglePower={onTogglePower}
      onOpenInfo={onOpenInfo}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isDragOver={isDragOver}
      mode={mode}
      audioOverride={{
        active: isHumPlaying,
        onToggle: toggleHum,
        onStop: stopHumDrone,
        onPreempt: stopHumDrone,
        buttonLabel: humButtonLabel,
        profileLabel: 'Vocal Hum Reference',
        tuningSummary: `${targetHz} Hz`
      }}
      headerContent={
        <HeaderStatusReadout
          label={d.locked ? (isIntuitive ? 'On note' : 'Locked') : isHumPlaying ? (isIntuitive ? 'Note' : 'Ref') : undefined}
          value={headerValue}
          accentColor={headerAccent}
        />
      }
      coachingPrefix={isIntuitive ? 'Calming Hum' : isFrontier ? 'Acoustic Self-Entrainment' : 'Laryngeal Vagal Tone'}
      coachingAccentColor={d.locked ? '#10b981' : '#2dd4bf'}
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        <ModuleActionStrip
          left={
            <>
              <ActionToggleButton
                active={isMicActive}
                accent="emerald"
                isDarkMode={isDarkMode}
                onClick={toggleMic}
                icon={isMicActive ? <Mic2 size={12} /> : <MicOff size={12} />}
                label={isMicActive ? (isIntuitive ? 'Mic off' : 'Disable Mic') : isIntuitive ? 'Turn on mic' : 'Enable Mic'}
              />
              <ActionToggleButton
                active={isHumPlaying}
                accent="amber"
                isDarkMode={isDarkMode}
                onClick={toggleHum}
                icon={isHumPlaying ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={humButtonLabel}
                title={
                  isIntuitive
                    ? headphones
                      ? 'Plays the note the whole time so you can hum along'
                      : 'Plays the note briefly, then fades so the mic only hears you'
                    : headphones
                      ? 'Continuous reference drone (headphones: the mic will not hear it)'
                      : 'Through speakers the reference plays as a short cue, then fades so the mic only hears you'
                }
              />
              <ActionToggleButton
                active={headphones}
                accent="violet"
                isDarkMode={isDarkMode}
                onClick={() => setHeadphones(h => !h)}
                icon={headphones ? <Headphones size={12} /> : <Speaker size={12} />}
                label={headphones ? 'Headphones' : 'Speakers'}
                title={isIntuitive ? 'With headphones on, the note can keep playing while you hum' : 'On headphones the reference can drone continuously while you hum along'}
              />
            </>
          }
          right={
            <ActionSegmentedControl
              value={targetHz}
              onChange={v => setTargetHz(Number(v))}
              options={TARGET_HUM_OPTIONS}
              accent="amber"
              isDarkMode={isDarkMode}
              ariaLabel={isIntuitive ? 'Which note to hum' : 'Target vocal hum frequency'}
            />
          }
        />

        {micError && (
          <div className="text-xs font-mono text-rose-400 bg-rose-950/30 border border-rose-500/30 rounded-lg px-3 py-1.5">
            {micError}
          </div>
        )}

        <div
          className={`w-full h-40 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode={isMicActive ? 'continuous' : 'ondemand'}
            redrawKey={`${isMicActive}-${isHumPlaying}-${targetHz}-${isDarkMode}-${isIntuitive}`}
            maxFps={60}
            onDraw={drawSpectrum}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Picture of your voice with the note to hum' : 'Smoothed vocal spectrum with vocal-tract envelope, formant markers, vagal hum band and target pitch'}
          />
        </div>

        <div>
          <div className={`text-[10px] font-mono uppercase tracking-wider mb-1 ${isDarkMode ? 'text-slate-500' : 'text-slate-500'}`}>
            {isIntuitive ? 'How close your hum stays to the note (last 20 s)' : `Pitch vs ${targetHz} Hz target, cents (±${LOCK_CENTS}¢ lock band)`}
          </div>
          <div
            className={`w-full h-28 rounded-xl border overflow-hidden ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <CanvasStage
              mode={isMicActive ? 'continuous' : 'ondemand'}
              redrawKey={`${isMicActive}-${targetHz}-${isDarkMode}-${isIntuitive}`}
              maxFps={24}
              onDraw={drawTrace}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'How close your hum stayed to the note over 20 seconds' : 'Twenty-second pitch stability trace in cents relative to the target'}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Your Pitch' : 'Fundamental (f₀)'}
            value={voiced ? (isIntuitive ? Math.round(d.f0) : d.f0.toFixed(1)) : '--'}
            unit="Hz"
            sublabel={
              voiced && d.cents !== null
                ? isIntuitive
                  ? pitchWord(d.cents)
                  : `${fmtCents(d.cents)} vs ${targetHz} Hz`
                : isIntuitive
                  ? `Note: ${targetHz} Hz`
                  : `Target ${targetHz} Hz`
            }
            accentColor={d.locked ? '#10b981' : '#2dd4bf'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Holding Steady' : isFrontier ? 'Entrainment Lock' : 'Lock Hold'}
            value={isMicActive ? d.holdSec.toFixed(0) : '--'}
            unit={isIntuitive ? 'sec' : 's'}
            sublabel={
              d.locked
                ? isIntuitive ? 'On the note' : 'Locked'
                : isIntuitive
                  ? `Stay on the note for ${LOCK_HOLD_MS / 1000} sec`
                  : `Within ±${LOCK_CENTS}¢ for ${LOCK_HOLD_MS / 1000} s to lock`
            }
            accentColor={d.locked ? '#10b981' : '#94a3b8'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Steadiness' : 'Steadiness Score'}
            value={d.liveSteadiness !== null ? Math.round(d.liveSteadiness) : lastHum ? Math.round(lastHum.steadiness) : '--'}
            unit="/100"
            sublabel={d.liveSteadiness !== null ? (isIntuitive ? 'Right now' : 'Live (last 2 s)') : lastHum ? 'Last hum' : isIntuitive ? 'Hum for 2 seconds' : 'Hum for 2 s'}
            accentColor="#34d399"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Smoothness' : 'HNR'}
            value={voiced ? d.hnr.toFixed(1) : '--'}
            unit={isIntuitive ? undefined : 'dB'}
            sublabel={voiced ? (isIntuitive ? smoothWord(d.hnr) : `Clarity ${(d.clarity * 100).toFixed(0)}%`) : isIntuitive ? 'clear tone vs breathiness' : 'Harmonics-to-noise'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Wobble' : 'Jitter / Shimmer'}
            value={voiced ? d.jitter.toFixed(2) : '--'}
            unit="%"
            sublabel={voiced ? (isIntuitive ? `loudness wobble ${d.shimmer.toFixed(1)}%` : `Shimmer ${d.shimmer.toFixed(1)}%`) : isIntuitive ? 'lower is steadier' : 'Cycle-to-cycle'}
            tooltip={
              isIntuitive
                ? 'How much your pitch and loudness wobble from moment to moment. A relaxed, steady hum is usually under 1% pitch wobble.'
                : 'Local jitter: period-to-period variation. Local shimmer: amplitude-to-amplitude variation. Typical healthy sustained voice: jitter < 1%, shimmer < 4%.'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Mouth Shape' : 'Formants F1 / F2'}
            value={voiced && d.f1 > 0 ? (isIntuitive ? `"${vowel}"` : `${Math.round(d.f1)}/${Math.round(d.f2)}`) : '--'}
            unit={isIntuitive ? undefined : 'Hz'}
            sublabel={voiced && d.f1 > 0 ? (isIntuitive ? 'Approximate' : `≈ "${vowel}" (LPC estimate)`) : isIntuitive ? 'the vowel your mouth is making' : 'Vocal-tract resonances'}
            accentColor="#a78bfa"
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Track 4 & 3: Cysarz Rhythmic Vocalization Sync + Pagani Speech/Silent Rest Confound Tag */}
        <div
          className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${
            isDarkMode ? 'bg-slate-900/45 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              <strong className={isDarkMode ? 'text-emerald-300' : 'text-emerald-700'}>
                Cysarz Vocalization Sync:
              </strong>{' '}
              {diagnostics?.cardioPulmonary?.ready
                ? `${Math.round(diagnostics.cardioPulmonary.vocalizationSyncScore)}% (${diagnostics.cardioPulmonary.lockingRatioLabel})`
                : 'Buffering beats…'}
            </span>
            {speechTagActive && (
              <span className="text-amber-400">
                Pagani Guard: Active vocalization alters LF/HF — autonomic stress scoring suspended
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={toggleSpeechGuard}
            aria-pressed={speechTagActive}
            className={`px-2.5 py-1 rounded-md border text-[11px] font-mono transition-colors ${
              speechTagActive
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : isDarkMode
                  ? 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {speechTagActive ? 'Mode: Speech / Humming (Tagged)' : 'Mode: Silent Rest'}
          </button>
        </div>

        {/* Hum session log */}
        <div className={`rounded-xl border ${isDarkMode ? 'border-slate-800/80 bg-slate-900/30' : 'border-slate-200 bg-white'}`}>
          <div className="flex items-center justify-between px-3 py-2">
            <div className={`text-[11px] font-mono uppercase tracking-wider ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              {isIntuitive ? 'Your Hums This Session' : 'Hum Session Log'}
              {hums.length > 0 && (
                <span className="ml-2 normal-case tracking-normal text-slate-500">
                  {hums.length} hum{hums.length === 1 ? '' : 's'} · best {Math.round(bestSteady)} · {isIntuitive ? 'average' : 'avg'} {Math.round(avgSteady)} · longest {longestHum.toFixed(1)} s
                </span>
              )}
            </div>
            {hums.length > 0 && (
              <button
                type="button"
                onClick={() => setHums([])}
                className={`p-1 rounded ${isDarkMode ? 'text-slate-500 hover:text-slate-300' : 'text-slate-400 hover:text-slate-700'}`}
                title={isIntuitive ? 'Delete these hums' : "Clear this session's hums"}
                aria-label={isIntuitive ? 'Delete these hums' : 'Clear hum log'}
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
          {hums.length === 0 ? (
            <div className={`px-3 pb-3 text-xs ${isDarkMode ? 'text-slate-500' : 'text-slate-500'}`}>
              {isIntuitive
                ? `Each hum longer than ${HumTracker.MIN_HUM_SEC} seconds is saved by itself when you stop to breathe in.`
                : `Each hum longer than ${HumTracker.MIN_HUM_SEC} s is logged automatically when you pause to breathe in.`}
            </div>
          ) : (
            <div className="overflow-x-auto px-3 pb-2">
              <table className={`w-full text-[11px] font-mono ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                <thead className="text-slate-500">
                  <tr className="text-left">
                    <th className="py-1 pr-2 font-normal">#</th>
                    <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Length' : 'Dur'}</th>
                    <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Pitch' : 'Mean f₀'}</th>
                    <th className="py-1 pr-2 font-normal">{isIntuitive ? 'vs Note' : 'Δ target'}</th>
                    <th className="py-1 pr-2 font-normal">{isIntuitive ? 'On note' : 'In lock'}</th>
                    {!isIntuitive && <th className="py-1 pr-2 font-normal">SD</th>}
                    {!isIntuitive && <th className="py-1 pr-2 font-normal">HNR</th>}
                    <th className="py-1 pr-2 font-normal">{isIntuitive ? 'Steady' : 'Score'}</th>
                  </tr>
                </thead>
                <tbody>
                  {hums.map(h => (
                    <tr key={h.id} className={isDarkMode ? 'border-t border-slate-800/70' : 'border-t border-slate-100'}>
                      <td className="py-1 pr-2 text-slate-500">{h.id}</td>
                      <td className="py-1 pr-2">{h.durationSec.toFixed(1)} s</td>
                      <td className="py-1 pr-2">{h.meanF0.toFixed(1)} Hz</td>
                      <td className="py-1 pr-2">{isIntuitive ? (Math.abs(h.meanCentsVsTarget) < 10 ? 'on' : h.meanCentsVsTarget > 0 ? 'a bit high' : 'a bit low') : fmtCents(h.meanCentsVsTarget)}</td>
                      <td className="py-1 pr-2">{Math.round(h.lockFraction * 100)}%</td>
                      {!isIntuitive && <td className="py-1 pr-2">±{h.centsSd.toFixed(0)}¢</td>}
                      {!isIntuitive && <td className="py-1 pr-2">{h.hnr.toFixed(1)}</td>}
                      <td className="py-1 pr-2 text-emerald-400">{Math.round(h.steadiness)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <DualLensPanel
          classicalTitle="Laryngeal Vagal Afferents & Voice Perturbation"
          classicalBody="Humming on a long exhale slows breathing and vibrates tissue innervated by the vagus nerve (recurrent and superior laryngeal branches). f₀ is tracked with the YIN estimator; local jitter and shimmer measure cycle-to-cycle variation in glottal period and peak amplitude; HNR compares periodic to aperiodic energy. Steady, low-jitter phonation reflects relaxed, even vocal-fold tension. Formants F1/F2 are vocal-tract resonances estimated by linear prediction (LPC)."
          classicalFormula="Jitter = mean|Tᵢ − Tᵢ₋₁| / mean T · 100%   ·   HNR = 10·log₁₀( r / (1 − r) ) dB"
          frontierTitle="Acoustic Self-Entrainment"
          frontierBody="A sustained nasal hum sets up a self-generated mechanical vibration through the sternum and sinuses, and raises nasal nitric oxide output roughly fifteen-fold versus quiet breathing. Holding pitch inside a narrow band while breathing slowly may couple respiratory, laryngeal and cardiac rhythms into a single resonant loop."
          frontierCitation="Porges (2011) Polyvagal Theory · Weitzberg & Lundberg (2002) Humming & nasal NO"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
