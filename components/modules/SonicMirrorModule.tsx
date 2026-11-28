import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic2, MicOff, Volume2, VolumeX } from 'lucide-react';
import { VoiceMetrics } from '../../types';
import { VoiceAnalyzer } from '../../services/signalProcessing';
import { audioArbiter, createAudioContext } from '../../services/audioArbiter';
import { moduleAudioEngine } from '../../services/moduleAudioEngine';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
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

interface SonicMirrorModuleProps {
  id: string;
  index: number;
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

export const SonicMirrorModule: React.FC<SonicMirrorModuleProps> = ({
  id,
  index,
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
  // Microphone FFT refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const freqBinsRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const timeDomainRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const lastEmitRef = useRef(0);
  const onAnalysisRef = useRef(onAnalysis);
  onAnalysisRef.current = onAnalysis;

  // Playable Vocal Reference Hum Drone refs
  const humCtxRef = useRef<AudioContext | null>(null);
  const humNodesRef = useRef<{
    oscFund: OscillatorNode;
    oscOct: OscillatorNode;
    filter: BiquadFilterNode;
    gain: GainNode;
  } | null>(null);

  const [isMicActive, setIsMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [pitch, setPitch] = useState(0);
  const [voice, setVoice] = useState<VoiceMetrics>({ formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 });
  const [targetHz, setTargetHz] = useState<number>(136.1);
  const [isHumPlaying, setIsHumPlaying] = useState<boolean>(false);

  const stopMic = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    analyserRef.current = null;
    freqBinsRef.current = null;
    timeDomainRef.current = null;
  }, []);

  const stopHumDrone = useCallback(() => {
    const nodes = humNodesRef.current;
    humNodesRef.current = null;
    if (nodes && humCtxRef.current && humCtxRef.current.state !== 'closed') {
      const now = humCtxRef.current.currentTime;
      try {
        nodes.gain.gain.cancelScheduledValues(now);
        nodes.gain.gain.setTargetAtTime(0.0001, now, 0.06);
        window.setTimeout(() => {
          try {
            nodes.oscFund.stop();
            nodes.oscOct.stop();
            nodes.oscFund.disconnect();
            nodes.oscOct.disconnect();
            nodes.filter.disconnect();
            nodes.gain.disconnect();
          } catch {
            // Already stopped
          }
        }, 220);
      } catch {
        // Ignore teardown errors
      }
    }
    setIsHumPlaying(false);
    audioArbiter.release('sonic-mirror-hum');
    moduleAudioEngine.setNativeActive(id, false);
  }, [id]);

  // Register vocal reference hum with AudioArbiter so it never overlaps other continuous drones
  useEffect(() => {
    audioArbiter.register('sonic-mirror-hum', 'DRONE', () => {
      stopHumDrone();
    });
    return () => {
      stopMic();
      stopHumDrone();
      if (humCtxRef.current && humCtxRef.current.state !== 'closed') {
        humCtxRef.current.close().catch(() => {});
      }
      humCtxRef.current = null;
    };
  }, [stopMic, stopHumDrone]);

  // Stop reference hum & mic cleanly when module is powered off
  useEffect(() => {
    if (!isPowered) {
      if (isHumPlaying) stopHumDrone();
      if (isMicActive) {
        stopMic();
        setIsMicActive(false);
      }
    }
  }, [isPowered, isHumPlaying, isMicActive, stopHumDrone, stopMic]);

  // Keep reference hum volume synchronized with global sensoryCueEngine master volume & mute
  useEffect(() => {
    return sensoryCueEngine.subscribe(cfg => {
      const nodes = humNodesRef.current;
      const ctx = humCtxRef.current;
      if (!nodes || !ctx || ctx.state === 'closed') return;
      const target = cfg.chimesEnabled ? Math.max(0.0001, 0.13 * cfg.masterVolume) : 0.0001;
      nodes.gain.gain.setTargetAtTime(target, ctx.currentTime, 0.12);
    });
  }, []);

  // Live retuning of active reference hum when target pitch changes
  useEffect(() => {
    if (!isHumPlaying) return;
    const nodes = humNodesRef.current;
    const ctx = humCtxRef.current;
    if (nodes && ctx && ctx.state !== 'closed') {
      const now = ctx.currentTime;
      nodes.oscFund.frequency.setTargetAtTime(targetHz, now, 0.08);
      nodes.oscOct.frequency.setTargetAtTime(targetHz * 2, now, 0.08);
      moduleAudioEngine.setNativeActive(id, true, {
        profileLabel: 'Vocal Hum Reference Drone',
        tuningSummary: `${targetHz} Hz Target`,
        onPreempt: stopHumDrone
      });
    }
  }, [targetHz, isHumPlaying, id, stopHumDrone]);

  const toggleHumDrone = useCallback(() => {
    if (isHumPlaying) {
      stopHumDrone();
      return;
    }

    const cfg = sensoryCueEngine.getConfig();
    if (!cfg.chimesEnabled) {
      sensoryCueEngine.updateConfig({ chimesEnabled: true });
    }

    audioArbiter.claim('sonic-mirror-hum', 'DRONE');

    if (!humCtxRef.current || humCtxRef.current.state === 'closed') {
      humCtxRef.current = createAudioContext();
    }
    const ctx = humCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const oscFund = ctx.createOscillator();
    const oscOct = ctx.createOscillator();
    const octGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    oscFund.type = 'sine';
    oscFund.frequency.setValueAtTime(targetHz, now);
    oscOct.type = 'triangle';
    oscOct.frequency.setValueAtTime(targetHz * 2, now);
    octGain.gain.setValueAtTime(0.22, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480, now);
    filter.Q.setValueAtTime(1.1, now);

    const targetGain = Math.max(0.0001, 0.13 * sensoryCueEngine.getConfig().masterVolume);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(targetGain, now + 0.35);

    oscFund.connect(filter);
    oscOct.connect(octGain);
    octGain.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    oscFund.start(now);
    oscOct.start(now);

    humNodesRef.current = { oscFund, oscOct, filter, gain };
    setIsHumPlaying(true);

    moduleAudioEngine.setNativeActive(id, true, {
      profileLabel: 'Vocal Hum Reference Drone',
      tuningSummary: `${targetHz} Hz Target`,
      onPreempt: stopHumDrone
    });
  }, [isHumPlaying, stopHumDrone, targetHz, id]);

  const toggleMic = async () => {
    setMicError(null);
    if (isMicActive) {
      stopMic();
      setIsMicActive(false);
      setPitch(0);
      setVoice({ formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.78;
      src.connect(analyser);
      analyserRef.current = analyser;
      freqBinsRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      timeDomainRef.current = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      setIsMicActive(true);
    } catch {
      setMicError('Microphone access denied or unavailable.');
    }
  };

  // Compute live pitch-lock deviation in cents against selected target hum pitch
  const centsDiff = pitch > 40 ? Math.round(1200 * Math.log2(pitch / targetHz)) : null;
  const isInTune = centsDiff !== null && Math.abs(centsDiff) <= 35;

  const liveRef = useRef({ isMicActive, isDarkMode, targetHz, isHumPlaying, centsDiff, isInTune });
  liveRef.current = { isMicActive, isDarkMode, targetHz, isHumPlaying, centsDiff, isInTune };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const {
      isMicActive: active,
      isDarkMode: dark,
      targetHz: tgtHz,
      isHumPlaying: humOn,
      centsDiff: cDiff,
      isInTune: locked
    } = liveRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 10;
    const padR = 10;
    const padT = 18;
    const padB = 20;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const maxDisplayHz = 1200;

    // Highlight laryngeal vagal-hum band (100–150 Hz)
    const x100 = padL + (100 / maxDisplayHz) * plotW;
    const x150 = padL + (150 / maxDisplayHz) * plotW;
    ctx.fillStyle = 'rgba(45, 212, 191, 0.12)';
    ctx.fillRect(x100, padT, Math.max(4, x150 - x100), plotH);

    // Draw vertical amber target-pitch anchor line (visible in both idle and active mic states)
    const xTarget = padL + (tgtHz / maxDisplayHz) * plotW;
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = humOn ? '#fbbf24' : 'rgba(245, 158, 11, 0.65)';
    ctx.lineWidth = humOn ? 2 : 1.4;
    ctx.beginPath();
    ctx.moveTo(xTarget, padT);
    ctx.lineTo(xTarget, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    ctx.fillStyle = '#fbbf24';
    ctx.font = '600 10px monospace';
    ctx.fillText(`▼ ${tgtHz} Hz`, Math.min(width - 74, xTarget + 4), padT + 10);

    const analyser = analyserRef.current;
    const freqData = freqBinsRef.current;
    const timeData = timeDomainRef.current;
    const actx = audioCtxRef.current;

    if (!active || !analyser || !freqData || !timeData || !actx) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        humOn
          ? `Reference Hum playing at ${tgtHz} Hz · Enable Mic to match pitch`
          : `Play ${tgtHz} Hz Ref Hum or Enable Mic to analyze vocal spectrum`,
        width / 2,
        height / 2 + 8
      );
      ctx.textAlign = 'left';
      return;
    }

    analyser.getByteFrequencyData(freqData);
    const nyquist = actx.sampleRate / 2;
    const maxBin = Math.min(freqData.length - 1, Math.floor((maxDisplayHz / nyquist) * freqData.length));

    // Draw harmonic spectrum bars
    let peakVal = 0;
    let peakIdx = 0;
    const barW = Math.max(2, plotW / Math.max(1, maxBin));

    for (let i = 1; i <= maxBin; i++) {
      const val = freqData[i];
      if (val > peakVal) {
        peakVal = val;
        peakIdx = i;
      }
      const norm = val / 255;
      const bh = norm * plotH;
      const hz = (i / freqData.length) * nyquist;
      const nearTarget = Math.abs(hz - tgtHz) <= 12;
      const inVagalBand = hz >= 95 && hz <= 155;
      ctx.fillStyle = nearTarget
        ? '#fbbf24'
        : inVagalBand
          ? '#2dd4bf'
          : `rgba(52, 211, 153, ${(0.25 + norm * 0.7).toFixed(2)})`;
      ctx.fillRect(padL + ((i - 1) / maxBin) * plotW, padT + plotH - bh, Math.max(1.5, barW - 1), bh);
    }

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.fillText('0 Hz', padL, height - 5);
    ctx.fillStyle = '#2dd4bf';
    ctx.fillText('100–150 Hz Vagal Hum', x100 + 2, padT - 5);

    if (cDiff !== null) {
      ctx.fillStyle = locked ? '#10b981' : '#fbbf24';
      ctx.textAlign = 'right';
      ctx.fillText(
        locked
          ? `IN TUNE (${cDiff >= 0 ? '+' : ''}${cDiff}¢)`
          : cDiff > 0
            ? `SHARP +${cDiff}¢`
            : `FLAT ${cDiff}¢`,
        width - padR,
        padT - 5
      );
    }

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.textAlign = 'right';
    ctx.fillText(`${maxDisplayHz} Hz`, width - padR, height - 5);
    ctx.textAlign = 'left';

    const now = performance.now();
    if (now - lastEmitRef.current >= 200) {
      lastEmitRef.current = now;
      analyser.getFloatTimeDomainData(timeData);
      const metricsOut = VoiceAnalyzer.analyze(timeData, actx.sampleRate);
      const detectedHz = peakVal > 75 ? (peakIdx / freqData.length) * nyquist : 0;
      setPitch(detectedHz);
      setVoice(metricsOut);
      onAnalysisRef.current?.(metricsOut);
    }
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Sonic Mirror (Vocal Vagal Spectrum)"
      subtitle="Live Laryngeal FFT · Playable Reference Hum & Pitch Lock"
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
        onToggle: toggleHumDrone,
        profileLabel: isHumPlaying ? `Stop ${targetHz} Hz Reference Hum` : `Play ${targetHz} Hz Reference Hum`
      }}
      headerContent={
        <HeaderStatusReadout
          label={isInTune ? 'Locked' : isHumPlaying ? 'Ref' : undefined}
          value={
            isMicActive && pitch > 0
              ? `${Math.round(pitch)} Hz`
              : isHumPlaying
                ? `${targetHz} Hz`
                : 'Mic Idle'
          }
          accentColor={isInTune ? '#10b981' : isHumPlaying ? '#f59e0b' : isMicActive ? '#2dd4bf' : '#94a3b8'}
        />
      }
      coachingPrefix="Laryngeal Vagal Tone"
      coachingAccentColor={isInTune ? '#10b981' : '#2dd4bf'}
      coachingCue={
        isMicActive && pitch > 0
          ? `Detected f₀ ${Math.round(pitch)} Hz (${centsDiff !== null ? `${centsDiff >= 0 ? '+' : ''}${centsDiff}¢ vs ${targetHz} Hz` : ''}) · HNR ${voice.hnr.toFixed(1)} dB; steady low-register humming stimulates recurrent laryngeal vagal afferents.`
          : `Tap Audio or Ref Hum to hear a warm ${targetHz} Hz vocal drone, then enable Mic and hum on the exhale to lock pitch and measure HNR.`
      }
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
                label={isMicActive ? 'Disable Mic' : 'Enable Mic'}
              />
              <ActionToggleButton
                active={isHumPlaying}
                accent="amber"
                isDarkMode={isDarkMode}
                onClick={toggleHumDrone}
                icon={isHumPlaying ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={isHumPlaying ? `Hum ${targetHz} Hz` : `Ref Hum ${targetHz} Hz`}
                title="Play a warm vocal-register reference drone to match with your hum"
              />
            </>
          }
          right={
            <ActionSegmentedControl
              value={targetHz}
              onChange={setTargetHz}
              options={TARGET_HUM_OPTIONS}
              accent="amber"
              isDarkMode={isDarkMode}
              ariaLabel="Target vocal hum frequency"
            />
          }
        />

        {micError && (
          <div className="text-xs font-mono text-rose-400 bg-rose-950/30 border border-rose-500/30 rounded-lg px-3 py-1.5">
            {micError}
          </div>
        )}

        <div
          className={`w-full h-44 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode={isMicActive ? 'continuous' : 'ondemand'}
            redrawKey={`${isMicActive}-${isHumPlaying}-${targetHz}-${isDarkMode}`}
            maxFps={35}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Live vocal harmonic spectrum with 100-150Hz vagal hum band and amber target frequency marker"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Fundamental (f₀)"
            value={pitch > 0 ? Math.round(pitch) : '--'}
            unit="Hz"
            sublabel={
              isInTune
                ? `Locked ±${Math.abs(centsDiff ?? 0)}¢`
                : pitch >= 95 && pitch <= 155
                  ? 'Vagal hum zone'
                  : `Target ${targetHz} Hz`
            }
            accentColor={isInTune ? '#10b981' : '#2dd4bf'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Formant Purity"
            value={Math.round(voice.formantTuning)}
            unit="%"
            sublabel="Harmonic alignment"
            accentColor="#34d399"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="HNR / Jitter"
            value={voice.hnr.toFixed(1)}
            unit="dB"
            sublabel={`Jitter ${voice.jitter.toFixed(2)}%`}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Laryngeal Vagal Afferents & Vocal HNR"
          classicalBody="Low-frequency humming and extended exhalation vibrate the recurrent laryngeal branch of the vagus nerve while slowing respiratory rate. High Harmonics-to-Noise Ratio (HNR) and low pitch jitter reflect steady vocal-fold tension and relaxed pharyngeal tone."
          classicalFormula="HNR = 10 · log₁₀( E_harmonic / E_noise ) (dB)"
          frontierTitle="Acoustic Self-Entrainment"
          frontierBody="Resonant vocalization creates a self-generated standing mechanical vibration through the sternum and cranial sinuses, reinforcing vagal coherence during paced breathing."
          frontierCitation="Porges (2011) — Social Engagement System & Prosodic Vagal Tone"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};

