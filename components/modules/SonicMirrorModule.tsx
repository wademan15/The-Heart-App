import React, { useEffect, useRef, useState } from 'react';
import { Mic2, MicOff } from 'lucide-react';
import { VoiceMetrics } from '../../types';
import { VoiceAnalyzer } from '../../services/signalProcessing';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';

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
  theme,
  isDarkMode = true
}) => {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const freqBinsRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const timeDomainRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const lastEmitRef = useRef(0);
  const onAnalysisRef = useRef(onAnalysis);
  onAnalysisRef.current = onAnalysis;

  const [isMicActive, setIsMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [pitch, setPitch] = useState(0);
  const [voice, setVoice] = useState<VoiceMetrics>({ formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 });

  const stopMic = () => {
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
  };

  useEffect(() => stopMic, []);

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
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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

  const liveRef = useRef({ isMicActive, isDarkMode });
  liveRef.current = { isMicActive, isDarkMode };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const { isMicActive: active, isDarkMode: dark } = liveRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 10;
    const padR = 10;
    const padT = 16;
    const padB = 20;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const analyser = analyserRef.current;
    const freqData = freqBinsRef.current;
    const timeData = timeDomainRef.current;
    const actx = audioCtxRef.current;

    if (!active || !analyser || !freqData || !timeData || !actx) {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Enable Microphone to analyze vocal fundamental & vagal hum resonance', width / 2, height / 2 + 4);
      ctx.textAlign = 'left';
      return;
    }

    analyser.getByteFrequencyData(freqData);
    const nyquist = actx.sampleRate / 2;
    const maxDisplayHz = 1200; // Focus cleanly on vocal fundamental + lower formants (0–1200 Hz)
    const maxBin = Math.min(freqData.length - 1, Math.floor((maxDisplayHz / nyquist) * freqData.length));

    // Highlight laryngeal vagal-hum band (100–150 Hz)
    const x100 = padL + (100 / maxDisplayHz) * plotW;
    const x150 = padL + (150 / maxDisplayHz) * plotW;
    ctx.fillStyle = 'rgba(45, 212, 191, 0.14)';
    ctx.fillRect(x100, padT, Math.max(4, x150 - x100), plotH);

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
      const inVagalBand = hz >= 95 && hz <= 155;
      ctx.fillStyle = inVagalBand ? '#2dd4bf' : `rgba(52, 211, 153, ${(0.25 + norm * 0.7).toFixed(2)})`;
      ctx.fillRect(padL + ((i - 1) / maxBin) * plotW, padT + plotH - bh, Math.max(1.5, barW - 1), bh);
    }

    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.fillText('0 Hz', padL, height - 5);
    ctx.fillStyle = '#2dd4bf';
    ctx.fillText('100–150 Hz Vagal Hum', x100 + 2, padT - 4);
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
      subtitle="Live Laryngeal FFT · Formant Purity & HNR"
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
      theme={theme}
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-slate-400">
            {micError ? micError : isMicActive ? 'Live 2048-pt FFT vocal monitoring (0–1200 Hz)' : 'Microphone idle'}
          </span>
          <button
            type="button"
            onClick={toggleMic}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
              isMicActive
                ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                : isDarkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-emerald-500/60'
                  : 'bg-slate-100 border-slate-300 text-slate-800'
            }`}
          >
            {isMicActive ? <Mic2 size={12} /> : <MicOff size={12} />}
            {isMicActive ? 'Disable Mic' : 'Enable Mic'}
          </button>
        </div>

        <div
          className={`w-full h-44 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode={isMicActive ? 'continuous' : 'ondemand'}
            redrawKey={`${isMicActive}-${isDarkMode}`}
            maxFps={35}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Live vocal harmonic spectrum with 100-150Hz vagal hum band"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Fundamental (f₀)"
            value={pitch > 0 ? Math.round(pitch) : '--'}
            unit="Hz"
            sublabel={pitch >= 95 && pitch <= 155 ? 'Vagal hum zone' : 'Dominant peak'}
            accentColor="#2dd4bf"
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
