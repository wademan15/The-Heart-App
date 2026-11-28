import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Eye, Play, Square, Download, Camera, CameraOff, RotateCcw, Headphones } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionSegmentedControl
} from '../shared/ModuleTemplatePrimitives';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { OracleMetrics, PreStimulusTrial, PreStimulusSummary } from '../../types';

interface PreStimulusLabModuleProps {
  id: string;
  index: number;
  bpm: number;
  rmssd: number;
  rrIntervals: number[];
  lastBeatTime: number;
  oracle: OracleMetrics;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, i: number) => void;
  onDragOver: (e: React.DragEvent, i: number) => void;
  onDrop: (e: React.DragEvent, i: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

type ProtocolPhase = 'IDLE' | 'BASELINE' | 'ANTICIPATION' | 'STIMULUS' | 'COOLDOWN' | 'COMPLETE';

const PHASE_DURATIONS_SEC: Record<Exclude<ProtocolPhase, 'IDLE' | 'COMPLETE'>, number> = {
  BASELINE: 4.0,
  ANTICIPATION: 5.0,
  STIMULUS: 3.0,
  COOLDOWN: 3.0
};

/** Cryptographically unbiased Fisher-Yates shuffle producing balanced CALM / AROUSING queue */
function generateBlindedQueue(totalTrials: number): ('CALM' | 'AROUSING')[] {
  const half = Math.floor(totalTrials / 2);
  const queue: ('CALM' | 'AROUSING')[] = [];
  for (let i = 0; i < half; i++) queue.push('CALM');
  for (let i = half; i < totalTrials; i++) queue.push('AROUSING');

  const rand = new Uint32Array(queue.length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(rand);
  } else {
    for (let i = 0; i < rand.length; i++) rand[i] = Math.floor(Math.random() * 0xffffffff);
  }
  for (let i = queue.length - 1; i > 0; i--) {
    const j = rand[i] % (i + 1);
    const tmp = queue[i];
    queue[i] = queue[j];
    queue[j] = tmp;
  }
  return queue;
}

/** Standard normal survival approximation (Abramowitz & Stegun 7.1.26) for two-tailed p-value */
function normalTwoTailedP(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erfc =
    t *
    (0.254829592 +
      t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) *
    Math.exp(-x * x);
  return Math.max(0.0001, Math.min(1, erfc));
}

function summarizeTrials(trials: PreStimulusTrial[]): PreStimulusSummary {
  const calm = trials.filter(t => t.stimulusType === 'CALM').map(t => t.preStimulusHrDelta);
  const arousing = trials.filter(t => t.stimulusType === 'AROUSING').map(t => t.preStimulusHrDelta);

  const mean = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  const variance = (arr: number[], m: number) =>
    arr.length > 1 ? arr.reduce((acc, v) => acc + (v - m) * (v - m), 0) / (arr.length - 1) : 0;

  const meanCalm = mean(calm);
  const meanArousing = mean(arousing);
  const diff = meanArousing - meanCalm;

  let zScore = 0;
  if (calm.length >= 2 && arousing.length >= 2) {
    const vCalm = variance(calm, meanCalm);
    const vArousing = variance(arousing, meanArousing);
    const se = Math.sqrt(vCalm / calm.length + vArousing / arousing.length);
    if (se > 1e-5) zScore = diff / se;
  }

  return {
    trialsCompleted: trials.length,
    calmCount: calm.length,
    arousingCount: arousing.length,
    meanCalmPreDelta: Number(meanCalm.toFixed(2)),
    meanArousingPreDelta: Number(meanArousing.toFixed(2)),
    effectDifference: Number(diff.toFixed(2)),
    zScore: Number(zScore.toFixed(2)),
    pValueApprox: Number(normalTwoTailedP(zScore).toFixed(4))
  };
}

export const PreStimulusLabModule: React.FC<PreStimulusLabModuleProps> = ({
  id,
  index,
  bpm,
  rmssd,
  rrIntervals,
  oracle,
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
  const [trialCount, setTrialCount] = useState<10 | 20>(10);
  const [audioTrialsEnabled, setAudioTrialsEnabled] = useState<boolean>(true);
  const [phase, setPhase] = useState<ProtocolPhase>('IDLE');
  const [phaseRemainingSec, setPhaseRemainingSec] = useState(0);
  const [currentTrialIdx, setCurrentTrialIdx] = useState(0);
  const [revealedStimulus, setRevealedStimulus] = useState<'CALM' | 'AROUSING' | null>(null);
  const [trials, setTrials] = useState<PreStimulusTrial[]>([]);
  const audioTrialsRef = useRef(audioTrialsEnabled);
  audioTrialsRef.current = audioTrialsEnabled;
  const trialsRef = useRef(trials);
  trialsRef.current = trials;

  // Optional Webcam Pupillometry State
  const [pupilActive, setPupilActive] = useState(false);
  const [pupilRadiusProxy, setPupilRadiusProxy] = useState<number | null>(null);
  const [pupilError, setPupilError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pupilCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pupilRafRef = useRef<number>(0);
  const latestPupilRef = useRef<number | null>(null);

  // Blinded Trial Queue & Live Physiological Accumulators (held strictly in refs until reveal)
  const queueRef = useRef<('CALM' | 'AROUSING')[]>([]);
  const phaseStartRef = useRef<number>(0);
  const baselineSamplesRef = useRef<{ bpm: number; rmssd: number }[]>([]);
  const preSamplesRef = useRef<{ bpm: number; rmssd: number; pupil: number | null }[]>([]);
  const postSamplesRef = useRef<{ bpm: number }[]>([]);
  const liveBioRef = useRef({ bpm, rmssd });
  liveBioRef.current = { bpm, rmssd };

  // Live Micro-LSTM Oracle Error Tracking
  const lastActualRr = rrIntervals.length > 0 ? rrIntervals[rrIntervals.length - 1] : 0;
  const oracleErrorMs =
    lastActualRr > 0 && oracle.nextBeatMs > 0 ? oracle.nextBeatMs - lastActualRr : 0;

  const summary = useMemo(() => summarizeTrials(trials), [trials]);

  // --- OPTIONAL WEBCAM PUPILLOMETRY (Dark-Core Luminance Area Proxy) ---
  const stopPupillometry = useCallback(() => {
    cancelAnimationFrame(pupilRafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setPupilActive(false);
    setPupilRadiusProxy(null);
    latestPupilRef.current = null;
  }, []);

  const togglePupillometry = async () => {
    if (pupilActive) {
      stopPupillometry();
      return;
    }
    setPupilError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 160, height: 120, facingMode: 'user' },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setPupilActive(true);

      const offCanvas = pupilCanvasRef.current || document.createElement('canvas');
      offCanvas.width = 64;
      offCanvas.height = 48;
      pupilCanvasRef.current = offCanvas;
      const pCtx = offCanvas.getContext('2d', { willReadFrequently: true });

      let lastSample = 0;
      const sampleLoop = (now: number) => {
        pupilRafRef.current = requestAnimationFrame(sampleLoop);
        if (now - lastSample < 100 || !videoRef.current || !pCtx) return;
        lastSample = now;
        pCtx.drawImage(videoRef.current, 0, 0, 64, 48);
        const img = pCtx.getImageData(16, 12, 32, 24).data;
        let darkPixels = 0;
        const totalPixels = 32 * 24;
        for (let i = 0; i < img.length; i += 4) {
          const lum = 0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2];
          if (lum < 42) darkPixels++;
        }
        const radiusProxy = Math.sqrt(darkPixels / totalPixels) * 100;
        latestPupilRef.current = radiusProxy;
        setPupilRadiusProxy(Number(radiusProxy.toFixed(1)));
      };
      pupilRafRef.current = requestAnimationFrame(sampleLoop);
    } catch {
      setPupilError('Webcam access denied or unavailable.');
      stopPupillometry();
    }
  };

  useEffect(() => {
    return () => stopPupillometry();
  }, [stopPupillometry]);

  // --- PROTOCOL STATE MACHINE ---
  const startProtocol = () => {
    queueRef.current = generateBlindedQueue(trialCount);
    setTrials([]);
    setCurrentTrialIdx(0);
    setRevealedStimulus(null);
    baselineSamplesRef.current = [];
    preSamplesRef.current = [];
    postSamplesRef.current = [];
    phaseStartRef.current = performance.now();
    setPhase('BASELINE');
    setPhaseRemainingSec(PHASE_DURATIONS_SEC.BASELINE);

    if (audioTrialsRef.current) {
      sensoryCueEngine.playChime('crystal', { freqHz: 432, gainScale: 0.45 });
      sensoryCueEngine.speak(
        `Starting ${trialCount} blinded trials. You may close your eyes and relax.`,
        { interrupt: true }
      );
    }
  };

  const stopProtocol = () => {
    setPhase('IDLE');
    setRevealedStimulus(null);
    setPhaseRemainingSec(0);
    sensoryCueEngine.cancelSpeech();
  };

  useEffect(() => {
    if (phase === 'IDLE' || phase === 'COMPLETE') return;

    const timer = window.setInterval(() => {
      const elapsedSec = (performance.now() - phaseStartRef.current) / 1000;
      const durationSec = PHASE_DURATIONS_SEC[phase];
      const remaining = Math.max(0, durationSec - elapsedSec);
      setPhaseRemainingSec(remaining);

      // Record physiological sample at ~10 Hz during active windows
      const { bpm: curBpm, rmssd: curRmssd } = liveBioRef.current;
      if (curBpm > 0) {
        if (phase === 'BASELINE') {
          baselineSamplesRef.current.push({ bpm: curBpm, rmssd: curRmssd });
        } else if (phase === 'ANTICIPATION') {
          preSamplesRef.current.push({
            bpm: curBpm,
            rmssd: curRmssd,
            pupil: latestPupilRef.current
          });
        } else if (phase === 'STIMULUS') {
          postSamplesRef.current.push({ bpm: curBpm });
        }
      }

      if (remaining <= 0) {
        if (phase === 'BASELINE') {
          preSamplesRef.current = [];
          phaseStartRef.current = performance.now();
          setPhase('ANTICIPATION');
          if (audioTrialsRef.current) {
            // Subtle neutral pre-window anchor tone (identical for both calm and arousing trials)
            sensoryCueEngine.playScheduledTone(0, 396, 65, 0);
          }
        } else if (phase === 'ANTICIPATION') {
          // Reveal the blinded stimulus ONLY now
          const nextType = queueRef.current[currentTrialIdx] || 'CALM';
          setRevealedStimulus(nextType);
          postSamplesRef.current = [];
          phaseStartRef.current = performance.now();
          setPhase('STIMULUS');
          if (audioTrialsRef.current) {
            if (nextType === 'CALM') {
              // Serene harmonic 528 Hz singing bowl + warm sub-fifth chord
              sensoryCueEngine.playChime('bowl', { freqHz: 528, gainScale: 0.85 });
              sensoryCueEngine.playScheduledTone(120, 352, 420, 0);
            } else {
              // High-contrast staccato dissonant alert burst for eyes-closed arousing trials
              sensoryCueEngine.playScheduledTone(0, 880, 95, 0);
              sensoryCueEngine.playScheduledTone(135, 1046.5, 95, 0);
              sensoryCueEngine.playScheduledTone(270, 932.3, 145, 0);
            }
          }
        } else if (phase === 'STIMULUS') {
          // Finalize trial statistics
          const stimType = queueRef.current[currentTrialIdx] || 'CALM';
          const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
          const baseHr = avg(baselineSamplesRef.current.map(s => s.bpm));
          const baseRmssd = avg(baselineSamplesRef.current.map(s => s.rmssd));
          const preHr = avg(preSamplesRef.current.map(s => s.bpm));
          const preRmssd = avg(preSamplesRef.current.map(s => s.rmssd));
          const postHr = avg(postSamplesRef.current.map(s => s.bpm));

          const pupils = preSamplesRef.current
            .map(s => s.pupil)
            .filter((p): p is number => p !== null);
          const pupilSlope =
            pupils.length >= 4
              ? Number((pupils[pupils.length - 1] - pupils[0]).toFixed(2))
              : undefined;

          const trialRecord: PreStimulusTrial = {
            trialIndex: currentTrialIdx + 1,
            stimulusType: stimType,
            baselineHr: Number(baseHr.toFixed(1)),
            preStimulusHrDelta: Number((preHr - baseHr).toFixed(2)),
            preStimulusRmssdDelta: Number((preRmssd - baseRmssd).toFixed(2)),
            postStimulusHrDelta: Number((postHr - baseHr).toFixed(2)),
            pupilSlope,
            timestamp: Date.now()
          };
          setTrials(prev => [...prev, trialRecord]);
          setRevealedStimulus(null);
          phaseStartRef.current = performance.now();
          setPhase('COOLDOWN');
          if (audioTrialsRef.current) {
            sensoryCueEngine.playChime('release', { freqHz: 330, gainScale: 0.4 });
          }
        } else if (phase === 'COOLDOWN') {
          const nextIdx = currentTrialIdx + 1;
          if (nextIdx >= queueRef.current.length) {
            setPhase('COMPLETE');
            if (audioTrialsRef.current) {
              const finalSummary = summarizeTrials(trialsRef.current);
              sensoryCueEngine.playChime('lock', { freqHz: 528, gainScale: 0.75 });
              sensoryCueEngine.speak(
                `Session complete. ${finalSummary.trialsCompleted} trials recorded. Cumulative Z score ${finalSummary.zScore.toFixed(2)}.`,
                { interrupt: true }
              );
            }
          } else {
            setCurrentTrialIdx(nextIdx);
            baselineSamplesRef.current = [];
            preSamplesRef.current = [];
            postSamplesRef.current = [];
            phaseStartRef.current = performance.now();
            setPhase('BASELINE');
          }
        }
      }
    }, 100);

    return () => window.clearInterval(timer);
  }, [phase, currentTrialIdx]);

  // --- EXPORT TRIAL DATA (JSON / CSV) ---
  const exportLog = (format: 'json' | 'csv') => {
    if (trials.length === 0) return;
    let content = '';
    let mime = 'application/json';
    if (format === 'json') {
      content = JSON.stringify({ protocol: 'Pre-Stimulus Anticipation Lab', summary, trials }, null, 2);
    } else {
      mime = 'text/csv';
      const header = 'trialIndex,stimulusType,baselineHr,preStimulusHrDelta,preStimulusRmssdDelta,postStimulusHrDelta,pupilSlope,timestamp';
      const rows = trials.map(
        t =>
          `${t.trialIndex},${t.stimulusType},${t.baselineHr},${t.preStimulusHrDelta},${t.preStimulusRmssdDelta},${t.postStimulusHrDelta},${t.pupilSlope ?? ''},${t.timestamp}`
      );
      content = [header, ...rows].join('\n');
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prestimulus-lab-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // --- RETINA CANVAS: STIMULUS VIEWPORT + CUMULATIVE TRIAL DIVERGENCE ---
  const drawStage = useCallback(
    ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);

      // Background surface
      ctx.fillStyle = isDarkMode ? '#070a10' : '#0f172a';
      ctx.fillRect(0, 0, width, height);

      // If actively revealing stimulus, render procedural visual valence stimulus
      if (phase === 'STIMULUS' && revealedStimulus) {
        if (revealedStimulus === 'CALM') {
          // Serene concentric harmonic cyan-teal ripples
          const cx = width * 0.5;
          const cy = height * 0.5;
          const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(width, height) * 0.6);
          grad.addColorStop(0, 'rgba(34, 211, 238, 0.35)');
          grad.addColorStop(0.55, 'rgba(13, 148, 136, 0.18)');
          grad.addColorStop(1, 'rgba(7, 10, 16, 1)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, width, height);

          for (let r = 1; r <= 6; r++) {
            const radius = ((elapsed * 36 + r * 36) % (Math.min(width, height) * 0.55));
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(103, 232, 249, ${(1 - radius / (Math.min(width, height) * 0.55)) * 0.6})`;
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
          ctx.fillStyle = '#a5f3fc';
          ctx.font = '600 13px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('CALM STIMULUS · STILL HORIZON', cx, height - 18);
        } else {
          // High-arousal high-contrast crimson-amber radial geometric burst
          const cx = width * 0.5;
          const cy = height * 0.5;
          const flash = 0.55 + 0.45 * Math.sin(elapsed * 22);
          ctx.fillStyle = `rgba(190, 18, 60, ${0.22 + flash * 0.18})`;
          ctx.fillRect(0, 0, width, height);

          const spikes = 16;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(elapsed * 1.4);
          ctx.beginPath();
          for (let i = 0; i <= spikes * 2; i++) {
            const rad = i % 2 === 0 ? Math.min(width, height) * 0.42 : Math.min(width, height) * 0.16;
            const ang = (i / (spikes * 2)) * Math.PI * 2;
            const x = Math.cos(ang) * rad;
            const y = Math.sin(ang) * rad;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.strokeStyle = '#fb7185';
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
          ctx.fill();
          ctx.restore();

          ctx.fillStyle = '#fda4af';
          ctx.font = '700 13px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('AROUSING STIMULUS · HIGH CONTRAST', cx, height - 18);
        }
        return;
      }

      // Otherwise render the live Pre-Stimulus Divergence Plot + Fixation Reticle
      const padL = 44;
      const padR = 16;
      const padT = 22;
      const padB = 26;
      const plotW = width - padL - padR;
      const plotH = height - padT - padB;
      const zeroY = padT + plotH * 0.5;

      // Grid lines
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1;
      for (let g = -2; g <= 2; g++) {
        const y = zeroY - (g / 2) * (plotH * 0.45);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(width - padR, y);
        ctx.stroke();
      }

      // Zero baseline
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, zeroY);
      ctx.lineTo(width - padR, zeroY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Y-axis labels
      ctx.fillStyle = '#64748b';
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      ctx.fillText('+6 bpm', padL - 6, padT + 8);
      ctx.fillText('0', padL - 6, zeroY + 3);
      ctx.fillText('-6 bpm', padL - 6, height - padB);

      // Draw completed trial bars (pre-stimulus HR delta colored by revealed valence)
      const maxBars = Math.max(trialCount, trials.length);
      const barStep = plotW / Math.max(1, maxBars);
      const barW = Math.max(6, barStep * 0.56);

      trials.forEach((tr, i) => {
        const x = padL + i * barStep + (barStep - barW) * 0.5;
        const clamped = Math.max(-6, Math.min(6, tr.preStimulusHrDelta));
        const h = (clamped / 6) * (plotH * 0.45);
        ctx.fillStyle = tr.stimulusType === 'AROUSING' ? '#fb7185' : '#22d3ee';
        if (h >= 0) {
          ctx.fillRect(x, zeroY - h, barW, Math.max(2, h));
        } else {
          ctx.fillRect(x, zeroY, barW, Math.max(2, -h));
        }
      });

      // Center fixation cue during BASELINE / ANTICIPATION / COOLDOWN
      if (phase !== 'IDLE' && phase !== 'COMPLETE') {
        const cx = width * 0.5;
        const cy = height * 0.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 22 + Math.sin(elapsed * 3) * 2.5, 0, Math.PI * 2);
        ctx.strokeStyle =
          phase === 'ANTICIPATION'
            ? 'rgba(245, 158, 11, 0.85)'
            : 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = phase === 'ANTICIPATION' ? '#fcd34d' : '#cbd5e1';
        ctx.font = '600 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          `${phase} · ${phaseRemainingSec.toFixed(1)}s`,
          cx,
          cy + 4
        );
      } else if (trials.length === 0) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          'Press Start Protocol to run blinded Calm vs. Arousing pre-stimulus trials',
          width * 0.5,
          zeroY - 12
        );
      }
    },
    [isDarkMode, phase, revealedStimulus, trials, trialCount, phaseRemainingSec]
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Pre-Stimulus Anticipation Lab & Oracle"
      subtitle="Blinded Cryptographic Trial Protocol · Micro-LSTM Beat Predictor"
      icon={<Eye size={16} />}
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
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          label={summary.trialsCompleted > 0 ? `Z (n=${summary.trialsCompleted})` : 'Next RR'}
          value={
            summary.trialsCompleted > 0
              ? summary.zScore.toFixed(2)
              : oracle.nextBeatMs > 0
                ? `${Math.round(oracle.nextBeatMs)} ms`
                : '--'
          }
          accentColor={summary.trialsCompleted > 0 ? '#f59e0b' : '#22d3ee'}
        />
      }
      coachingPrefix="Anticipatory HRV"
      coachingAccentColor="#f59e0b"
      coachingCue={
        phase === 'ANTICIPATION'
          ? `Trial ${currentTrialIdx + 1}/${trialCount} blinded 5s pre-stimulus window active; heart-rate shift is sampled at 10 Hz before cryptographic reveal.`
          : summary.trialsCompleted >= 4
            ? `Welch Z = ${summary.zScore.toFixed(2)} (p=${summary.pValueApprox.toFixed(3)}) across ${summary.trialsCompleted} blinded trials; ${audioTrialsEnabled ? 'acoustic calm/arousing stimuli allow full eyes-closed runs.' : 'enable Eyes-Closed Audio for acoustic stimuli.'}`
            : 'Each trial records 4s baseline and 5s blinded anticipation before revealing a randomized Calm (528 Hz bowl) or Arousing (alert burst) stimulus.'
      }
    >
      <div className="flex flex-col gap-4">
        {/* Protocol Toolbar */}
        <ModuleActionStrip
          left={
            <>
              {phase === 'IDLE' || phase === 'COMPLETE' ? (
                <ActionToggleButton
                  active
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={startProtocol}
                  icon={<Play size={12} />}
                  label={phase === 'COMPLETE' ? 'New Session' : 'Start Protocol'}
                />
              ) : (
                <ActionToggleButton
                  active
                  accent="rose"
                  isDarkMode={isDarkMode}
                  onClick={stopProtocol}
                  icon={<Square size={11} />}
                  label={`Abort ${currentTrialIdx + 1}/${trialCount}`}
                />
              )}

              <ActionSegmentedControl
                value={trialCount}
                onChange={v => {
                  if (phase === 'IDLE' || phase === 'COMPLETE') setTrialCount(v);
                }}
                options={[
                  { value: 10 as const, label: '10 Trials' },
                  { value: 20 as const, label: '20 Trials' }
                ]}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel="Trial count"
              />

              <ActionToggleButton
                active={audioTrialsEnabled}
                accent="emerald"
                isDarkMode={isDarkMode}
                onClick={() => setAudioTrialsEnabled(v => !v)}
                icon={<Headphones size={12} />}
                label="Eyes-Closed Audio"
                title="Play 528 Hz Calm bowl vs dissonant Arousing alert burst during trials"
              />

              <ActionToggleButton
                active={pupilActive}
                accent="amber"
                isDarkMode={isDarkMode}
                onClick={togglePupillometry}
                icon={pupilActive ? <CameraOff size={12} /> : <Camera size={12} />}
                label={pupilActive ? `Pupil ${pupilRadiusProxy ?? '--'}%` : 'Pupillometry'}
                title="Optional webcam dark-core pupil diameter proxy"
              />
            </>
          }
          right={
            trials.length > 0 ? (
              <>
                <ActionToggleButton
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={() => exportLog('csv')}
                  icon={<Download size={12} />}
                  label="CSV"
                />
                <ActionToggleButton
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={() => exportLog('json')}
                  icon={<Download size={12} />}
                  label="JSON"
                />
                <ActionToggleButton
                  accent="rose"
                  isDarkMode={isDarkMode}
                  onClick={() => {
                    setTrials([]);
                    setPhase('IDLE');
                  }}
                  icon={<RotateCcw size={12} />}
                  label="Clear"
                  title="Clear Trials"
                />
              </>
            ) : undefined
          }
        />

        {pupilError && (
          <div className="text-xs font-mono text-rose-400 bg-rose-950/30 border border-rose-500/30 rounded-lg px-3 py-1.5">
            {pupilError}
          </div>
        )}

        {/* Hidden webcam element for optional pupillometry */}
        <video ref={videoRef} className="hidden" muted playsInline />

        {/* Retina Stimulus & Pre-Stimulus Divergence Plot */}
        <div className="w-full h-56 rounded-xl overflow-hidden border border-slate-800/80">
          <CanvasStage
            onDraw={drawStage}
            mode="continuous"
            maxFps={30}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Pre-stimulus anticipation stimulus and trial divergence chart"
          />
        </div>

        {/* Live Telemetry: Pre-Stimulus Stats + Micro-LSTM Oracle */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <MetricReadout
            label="Calm Pre-ΔHR"
            value={summary.calmCount > 0 ? `${summary.meanCalmPreDelta >= 0 ? '+' : ''}${summary.meanCalmPreDelta.toFixed(2)}` : '--'}
            unit="bpm"
            sublabel={`n=${summary.calmCount} calm`}
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Arousing Pre-ΔHR"
            value={summary.arousingCount > 0 ? `${summary.meanArousingPreDelta >= 0 ? '+' : ''}${summary.meanArousingPreDelta.toFixed(2)}` : '--'}
            unit="bpm"
            sublabel={`n=${summary.arousingCount} arousing`}
            accentColor="#fb7185"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Cumulative Z"
            value={summary.trialsCompleted >= 4 ? summary.zScore.toFixed(2) : '--'}
            unit={`p=${summary.trialsCompleted >= 4 ? summary.pValueApprox.toFixed(3) : '--'}`}
            sublabel="Welch 2-sample"
            accentColor="#f59e0b"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Oracle Next RR"
            value={oracle.nextBeatMs > 0 ? Math.round(oracle.nextBeatMs) : '--'}
            unit="ms"
            sublabel={`Conf ${(oracle.confidence * 100).toFixed(0)}%`}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Oracle Error"
            value={lastActualRr > 0 ? `${oracleErrorMs >= 0 ? '+' : ''}${Math.round(oracleErrorMs)}` : '--'}
            unit="ms"
            sublabel={`Actual ${lastActualRr > 0 ? Math.round(lastActualRr) : '--'} ms`}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Live Heart Rate"
            value={bpm > 0 ? bpm : '--'}
            unit="bpm"
            sublabel={`RMSSD ${rmssd > 0 ? rmssd.toFixed(1) : '--'} ms`}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Compact Recent Trial Log */}
        {trials.length > 0 && (
          <div className="rounded-lg border border-slate-800/80 overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="bg-slate-900/80 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-1.5">#</th>
                  <th className="px-3 py-1.5">Valence</th>
                  <th className="px-3 py-1.5">Base HR</th>
                  <th className="px-3 py-1.5">Pre-ΔHR (5s)</th>
                  <th className="px-3 py-1.5">Pre-ΔRMSSD</th>
                  <th className="px-3 py-1.5">Post-ΔHR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {trials.slice(-5).reverse().map(t => (
                  <tr key={t.trialIndex} className="text-slate-300">
                    <td className="px-3 py-1.5 tabular-nums text-slate-500">{t.trialIndex}</td>
                    <td className={`px-3 py-1.5 font-semibold ${t.stimulusType === 'AROUSING' ? 'text-rose-400' : 'text-cyan-400'}`}>
                      {t.stimulusType}
                    </td>
                    <td className="px-3 py-1.5 tabular-nums">{t.baselineHr} bpm</td>
                    <td className="px-3 py-1.5 tabular-nums">
                      {t.preStimulusHrDelta >= 0 ? '+' : ''}{t.preStimulusHrDelta} bpm
                    </td>
                    <td className="px-3 py-1.5 tabular-nums">
                      {t.preStimulusRmssdDelta >= 0 ? '+' : ''}{t.preStimulusRmssdDelta} ms
                    </td>
                    <td className="px-3 py-1.5 tabular-nums">
                      {t.postStimulusHrDelta >= 0 ? '+' : ''}{t.postStimulusHrDelta} bpm
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <DualLensPanel
          classicalTitle="Empirical Experimental Design & Online RNN Prediction"
          classicalBody="Combines a real-time Micro-LSTM next-beat RR forecaster with a rigorously blinded randomized trial harness (crypto.getRandomValues Fisher-Yates balanced queue). Each trial records 4 s resting baseline, 5 s blinded pre-stimulus window, 3 s visual stimulus reveal, and 3 s cooldown—testing whether pre-stimulus ΔHR differs between Calm and Arousing trials via a two-sample Welch statistic. Under the null hypothesis (no anticipatory signal), cumulative Z converges around 0."
          classicalFormula="Z = (μ_arousing − μ_calm) / sqrt(s²_a/n_a + s²_c/n_c)  ·  Oracle: ΔRR̂(t+1) = MicroLSTM(ΔRR(t))"
          frontierTitle="McCraty (2004) & Davis (2013) Pre-Stimulus Anticipation Hypothesis"
          frontierBody="Oschman & Oschman (2015) review HeartMath (McCraty et al.) and pupillometry (Davis / Radin) experiments reporting statistically small pre-stimulus cardiac deceleration and pupillary shifts 3–5 seconds before randomly selected arousing stimuli. This lab provides an open, exportable self-experimentation workbench so users can collect their own blinded datasets and inspect effect sizes honestly."
          frontierCitation="McCraty R, Atkinson M, Bradley RT (2004), J Altern Complement Med · Oschman & Oschman (2015), J Vortex Sci Technol 2:121"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
