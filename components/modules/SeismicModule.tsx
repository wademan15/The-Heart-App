import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Pause, Play, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { SeismicMetrics } from '../../types';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';
import {
  ScgAnalyzer,
  ScgSnapshot,
  emptySnapshot,
  buildEmberLut,
  HISTORY_COLS,
  VALVE_LO_HZ,
  VALVE_HI_HZ,
  ENS_PRE_MS,
  ENS_STEP_MS,
  ENS_POINTS
} from './seismic/scgDsp';

interface SeismicModuleProps {
  id: string;
  index: number;
  /** Legacy worker metrics (kept for API compatibility; module computes its own valve-band metrics). */
  metrics: SeismicMetrics;
  pepLatency?: number;
  accBuffer: React.MutableRefObject<{ t: number; x: number; y: number; z: number }[]>;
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

type GainZoom = 1 | 2 | 4;

const MUTE_KEY = 'heart.seismic.muted';
const EMBER_LUT = buildEmberLut();

const readMuted = (): boolean => {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
};

const niceStep = (max: number) => (max > 80 ? 25 : max > 40 ? 10 : max > 20 ? 5 : 2);

export const SeismicModule: React.FC<SeismicModuleProps> = ({
  id,
  index,
  pepLatency = 0,
  accBuffer,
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
  const { globalLens } = useContext(GlobalLensContext);
  const isIntuitive = globalLens === 'INTUITIVE';
  const isFrontier = globalLens === 'FRONTIER';

  const [gainZoom, setGainZoom] = useState<GainZoom>(1);
  const [scgMode, setScgMode] = useState<'TEMPLATE' | 'ECG_GATED'>('TEMPLATE');
  const [highlightValveBand, setHighlightValveBand] = useState<boolean>(true);
  const [isFrozen, setIsFrozen] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(readMuted);
  const [snap, setSnap] = useState<ScgSnapshot>(emptySnapshot);

  const analyzerRef = useRef<ScgAnalyzer>(new ScgAnalyzer());
  const cfgRef = useRef({ isDarkMode, gainZoom, scgMode, pepLatency, highlightValveBand, isFrozen, isIntuitive });
  cfgRef.current = { isDarkMode, gainZoom, scgMode, pepLatency, highlightValveBand, isFrozen, isIntuitive };

  // --- Processing loop: 5 Hz ingest/spectrogram, 1 Hz ensemble + React state ---
  useEffect(() => {
    if (!isPowered || isMinimized || isFrozen) return;
    const an = analyzerRef.current;
    let tick = 0;
    const iv = window.setInterval(() => {
      an.ingest(accBuffer.current);
      an.updateSpectrogram(cfgRef.current.gainZoom);
      if (tick++ % 5 === 0) {
        setSnap(an.updateEnsemble(cfgRef.current.scgMode, cfgRef.current.pepLatency));
      }
    }, 200);
    return () => window.clearInterval(iv);
  }, [isPowered, isMinimized, isFrozen, accBuffer]);

  const toggleMute = () => {
    setMuted(m => {
      const next = !m;
      try {
        window.localStorage.setItem(MUTE_KEY, next ? '1' : '0');
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  };

  // --- Spectrogram canvas ---
  const drawSpectrogram = ({ ctx, width, height }: CanvasDrawContext) => {
    const { isDarkMode: dark, gainZoom: gain, highlightValveBand: showBand, isFrozen: frozen, isIntuitive: intu } = cfgRef.current;
    const an = analyzerRef.current;
    const nyq = an.fs > 0 ? an.fs / 2 : 0;

    ctx.fillStyle = dark ? '#05080f' : '#0f172a';
    ctx.fillRect(0, 0, width, height);

    const padL = 38;
    const padR = 10;
    const padT = 16;
    const padB = 8;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const colW = plotW / HISTORY_COLS;
    const bins = an.colBins;
    const rowH = plotH / bins;

    ctx.font = '9px monospace';
    if (nyq <= 0) {
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'center';
      ctx.fillText(intu ? 'Waiting for the chest strap’s motion signal…' : 'Awaiting chest accelerometer stream…', width / 2, height / 2);
      return;
    }

    an.forEachColumn((col, slot) => {
      const px = padL + slot * colW;
      for (let b = 1; b < bins; b++) {
        const v = col[b];
        if (v < 0.04) continue;
        ctx.fillStyle = EMBER_LUT[Math.min(63, Math.round(v * 63))];
        ctx.fillRect(px, padT + plotH - (b + 1) * rowH, colW + 0.6, rowH + 0.6);
      }
    });

    const yOf = (hz: number) => padT + plotH - (Math.min(hz, nyq) / nyq) * plotH;
    const bandOk = nyq >= VALVE_LO_HZ + 7;

    if (showBand && bandOk) {
      const yTop = yOf(VALVE_HI_HZ);
      const yBot = yOf(VALVE_LO_HZ);
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.55)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, yTop);
      ctx.lineTo(width - padR, yTop);
      ctx.moveTo(padL, yBot);
      ctx.lineTo(width - padR, yBot);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    const step = niceStep(nyq);
    for (let hz = 0; hz <= nyq + 0.01; hz += step) {
      const y = yOf(hz);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.fillText(`${hz}Hz`, padL - 4, y + 3);
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(251, 146, 60, 0.9)';
    const winMs = Math.round((an.fftN / an.fs) * 1000);
    const spanS = Math.round((HISTORY_COLS * an.fftN) / 2 / an.fs);
    const head = bandOk
      ? `Valve band ${VALVE_LO_HZ}–${Math.min(VALVE_HI_HZ, Math.floor(nyq))} Hz`
      : `ACC ${Math.round(an.fs)} Hz: too slow for the ${VALVE_LO_HZ}–${VALVE_HI_HZ} Hz valve band`;
    ctx.fillText(
      intu
        ? `${bandOk ? 'Glow band = valve taps' : 'Sensor too slow to show valve taps'} · last ~${spanS}s · ${gain}× zoom${frozen ? ' · PAUSED' : ''}`
        : `${head} · ${Math.round(an.fs)} Hz ACC · ${winMs} ms window · ~${spanS}s · ${gain}×${frozen ? ' · FROZEN' : ''}`,
      padL + 2,
      11
    );
  };

  // --- Beat-averaged SCG canvas ---
  const drawEnsemble = ({ ctx, width, height }: CanvasDrawContext) => {
    const dark = cfgRef.current.isDarkMode;
    ctx.fillStyle = dark ? '#05080f' : '#0f172a';
    ctx.fillRect(0, 0, width, height);
    const padL = 10;
    const padR = 10;
    const padT = 16;
    const padB = 16;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const midY = padT + plotH / 2;

    ctx.font = '9px monospace';
    const ens = snap.ensemble;
    if (!ens) {
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'center';
      ctx.fillText(
        isIntuitive
          ? snap.hasData ? `Gathering heartbeats… (${snap.beats} of 4)` : 'Waiting for the chest strap’s motion signal…'
          : snap.hasData ? `Collecting beats… (${snap.beats}/4 aligned)` : 'Awaiting chest accelerometer stream…',
        width / 2,
        height / 2
      );
      return;
    }

    let amp = 1e-9;
    for (let k = 0; k < ENS_POINTS; k++) amp = Math.max(amp, Math.abs(ens[k]));
    for (const tr of snap.traces) for (let k = 0; k < ENS_POINTS; k += 2) amp = Math.max(amp, Math.abs(tr[k]) * 0.7);
    const xOf = (k: number) => padL + (k / (ENS_POINTS - 1)) * plotW;
    const yOf = (v: number) => midY - (v / amp) * (plotH / 2) * 0.92;

    // time grid every 100 ms
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    for (let ms = -100; ms <= 600; ms += 100) {
      const k = (ms + ENS_PRE_MS) / ENS_STEP_MS;
      const x = xOf(k);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      ctx.fillText(`${ms}`, x, height - 4);
    }

    // individual beats (faint)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    for (const tr of snap.traces) {
      ctx.beginPath();
      for (let k = 0; k < ENS_POINTS; k++) {
        const x = xOf(k);
        const y = yOf(tr[k]);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // ensemble mean
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k < ENS_POINTS; k++) {
      const x = xOf(k);
      const y = yOf(ens[k]);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    const mark = (k: number | null, label: string, color: string) => {
      if (k === null) return;
      const x = xOf(k);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, yOf(ens[k]), 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillText(label, x, 11);
    };
    const labels = isIntuitive
      ? { mc: 'valves shut', ao: 'push-out', ac: 'dub' }
      : { mc: 'MC', ao: 'AO', ac: 'AC' };
    mark(snap.markers.mc, labels.mc, '#38bdf8');
    mark(snap.markers.ao, labels.ao, '#fbbf24');
    mark(snap.markers.ac, labels.ac, '#f472b6');

    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(isIntuitive ? `${snap.beats} beats averaged` : `${snap.beats} beats · ms from AO`, padL + 2, padT + plotH - 4);
  };

  // --- Derived readouts ---
  const valvePct = Math.round(snap.valveIndex * 100);
  const quality = snap.hasData ? Math.round(snap.stillness * 0.5 + snap.consistency * 0.5) : 0;

  const status = useMemo(() => {
    if (!snap.hasData) return { label: isIntuitive ? 'Waiting for chest sensor' : 'Awaiting Z-Axis SCG', color: '#94a3b8' };
    if (snap.stillness < 35) return { label: isIntuitive ? 'Too much movement' : 'Motion Artifact', color: '#f87171' };
    if (!snap.bandSupported) return { label: isIntuitive ? 'Sensor too slow for valve detail' : 'Low ACC Rate', color: '#fbbf24' };
    if (snap.valveIndex >= 0.5 && snap.consistency >= 60)
      return { label: isIntuitive ? 'Clear valve beats' : 'Crisp Valve Transients', color: '#fb923c' };
    return { label: isIntuitive ? 'Valve beats faint' : 'Broadband Chest Energy', color: '#fbbf24' };
  }, [snap, isIntuitive]);

  const coachingCue = (() => {
    if (!snap.hasData)
      return isIntuitive
        ? 'Wear the chest strap snugly on bare skin and sit still. The heat map fills in as your heart vibrations arrive.'
        : 'Awaiting dorso-ventral Z-axis accelerometry (Polar H10 PMD ACC, 200 Hz) to resolve S1/S2 mechanical bursts.';
    if (snap.stillness < 35)
      return isIntuitive
        ? 'You are moving too much for the tiny valve taps to show. Rest your back, relax your shoulders and breathe softly.'
        : `Motion RMS ${snap.motionRmsMg.toFixed(0)} mG swamps the valve band. Hold still or recline; SCG fiducials are unreliable above ~50 mG.`;
    if (!snap.bandSupported)
      return isIntuitive
        ? `Your sensor samples ${Math.round(snap.fs)} times a second, too slow to hear the valves clearly. The beat shape below is still useful.`
        : `ACC fs ≈ ${Math.round(snap.fs)} Hz (Nyquist ${Math.round(snap.nyquist)} Hz) cannot resolve 15–45 Hz. Ensemble timing remains approximate.`;
    if (isFrontier)
      return `Valve-band share ${valvePct}% across ${snap.beats} self-gated beats (r̄ = ${(snap.consistency / 100).toFixed(2)}). The thorax is ringing like a struck shell each systole.`;
    if (isIntuitive)
      return snap.consistency >= 60
        ? `Your heartbeats look steady and alike (${snap.consistency}% match). Keep breathing slowly and stay still.`
        : 'Beats look uneven. Exhale fully, stay still for 20 seconds and let the average settle.';
    return `Valve-band (15–45 Hz) share ${valvePct}% vs 1–8 Hz floor; ensemble r̄ ${(snap.consistency / 100).toFixed(2)} over ${snap.beats} beats${snap.lvetMs ? `, AO→AC ${snap.lvetMs} ms` : ''}.`;
  })();

  const handleHear = () => {
    if (muted) return;
    const rrMs = snap.bpm ? 60000 / snap.bpm : 900;
    const gap = snap.lvetMs ?? 300;
    const s1 = 70 + 50 * snap.valveIndex;
    const s2 = s1 * 1.42;
    for (let b = 0; b < 2; b++) {
      const off = b * rrMs;
      sensoryCueEngine.playScheduledTone(off, s1, 75, -0.15);
      sensoryCueEngine.playScheduledTone(off + gap, s2, 55, 0.15);
    }
  };

  const L = isIntuitive
    ? {
        header: 'CLARITY',
        valve: 'Valve Clarity',
        valveSub: 'How sharp the valve taps are',
        still: 'Stillness',
        stillSub: 'Less movement = clearer view',
        cons: 'Beat Match',
        consSub: 'How alike your beats are',
        ivct: 'Squeeze-Up Time',
        ivctSub: 'Valves shut → blood pushed out',
        lvet: 'Lub → Dub Gap',
        lvetSub: 'Time blood is pushed out',
        bpm: 'Heart Rate',
        bpmSub: 'Counted from chest taps'
      }
    : {
        header: isFrontier ? 'VALVE' : 'VBR',
        valve: 'Valve-Band Ratio',
        valveSub: '15–45 Hz / (valve + 1–8 Hz)',
        still: 'Stillness',
        stillSub: 'Motion RMS (mG)',
        cons: 'Ensemble r̄',
        consSub: 'Beat-to-template correlation',
        ivct: 'MC→AO (IVCT)',
        ivctSub: 'Isovolumic contraction proxy',
        lvet: 'AO→AC (LVET)',
        lvetSub: 'Systolic ejection proxy',
        bpm: 'SCG Rate',
        bpmSub: 'Self-gated AO spacing'
      };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Heart Valve Taps', empirical: 'Seismocardiogram (SCG) Valve Kinematics' }}
      subtitle={
        isIntuitive
          ? `The tiny chest taps of your heart valves · ${status.label}${isFrozen ? ' · Paused' : ''}`
          : `${snap.fs > 0 ? `Z-Axis STFT 0–${Math.round(snap.nyquist)} Hz` : 'Z-Axis STFT'} · ${status.label}${isFrozen ? ' · Frozen' : ''}`
      }
      icon={<Activity className="w-4 h-4 text-orange-400" />}
      headerContent={
        <HeaderStatusReadout
          label={L.header}
          value={snap.hasData && snap.bandSupported ? `${valvePct}%` : '—'}
          accentColor={status.color}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={isIntuitive ? 'Valves' : 'SCG'}
      coachingAccentColor={status.color}
      haloAccentHex="#fb923c"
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
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<GainZoom>
                ariaLabel={isIntuitive ? 'Zoom' : 'SCG spectrogram gain'}
                options={[
                  { value: 1, label: isIntuitive ? '1× zoom' : '1× Gain' },
                  { value: 2, label: isIntuitive ? '2× zoom' : '2× Gain' },
                  { value: 4, label: isIntuitive ? '4× zoom' : '4× Gain' }
                ]}
                value={gainZoom}
                onChange={setGainZoom}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionSegmentedControl<'TEMPLATE' | 'ECG_GATED'>
                ariaLabel="SCG gating mode"
                options={[
                  { value: 'TEMPLATE', label: isIntuitive ? 'ECG-Free' : 'Template (ECG-Free)' },
                  { value: 'ECG_GATED', label: 'ECG-Gated' }
                ]}
                value={scgMode}
                onChange={setScgMode}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={highlightValveBand}
                onClick={() => setHighlightValveBand(v => !v)}
                icon={<Sparkles className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Show valve band' : 'Valve Band'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                onClick={handleHear}
                icon={<Volume2 className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Hear lub-dub' : 'Hear S1/S2'}
                accent="cyan"
                isDarkMode={isDarkMode}
                disabled={muted}
                title={isIntuitive ? 'Play two soft lub-dubs at your own heart rate' : 'Play two soft lub-dub pairs using your measured heart rate and lub→dub gap'}
              />
              <ActionToggleButton
                active={muted}
                onClick={toggleMute}
                icon={muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                label={muted ? (isIntuitive ? 'Sound off' : 'Muted') : isIntuitive ? 'Sound on' : 'Sound On'}
                accent="rose"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Turn this module’s sounds on or off' : "1-click mute for this module's sounds"}
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={() => setIsFrozen(v => !v)}
                icon={isFrozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div className="w-full h-48 rounded-xl border border-slate-800/80 overflow-hidden bg-[#05080f]">
          <CanvasStage
            mode={isFrozen ? 'ondemand' : 'continuous'}
            maxFps={8}
            redrawKey={`${gainZoom}-${highlightValveBand}-${isFrozen}-${isDarkMode}-${isIntuitive}`}
            onDraw={drawSpectrogram}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Heat map of your heart vibrations' : 'Z-axis seismocardiogram spectrogram with valve band'}
          />
        </div>

        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">
            {isIntuitive ? 'Your average heartbeat shape' : 'Beat-averaged SCG (AO-aligned ensemble)'}
          </div>
          <div className="w-full h-40 rounded-xl border border-slate-800/80 overflow-hidden bg-[#05080f]">
            <CanvasStage
              mode="ondemand"
              redrawKey={`${snap.version}-${isDarkMode}-${globalLens}`}
              onDraw={drawEnsemble}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'Your average heartbeat shape with valve moments marked' : 'Beat-averaged seismocardiogram waveform with MC, AO and AC markers'}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label={L.valve}
            value={snap.bandSupported ? `${valvePct}` : '—'}
            unit={snap.bandSupported ? '%' : undefined}
            sublabel={L.valveSub}
            accentColor="#fb923c"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.still}
            value={snap.hasData ? snap.stillness : '—'}
            unit={snap.hasData ? '%' : undefined}
            sublabel={isIntuitive ? L.stillSub : `${L.stillSub}: ${snap.motionRmsMg.toFixed(0)}`}
            accentColor={snap.stillness < 35 ? '#f87171' : '#34d399'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.cons}
            value={snap.ensemble ? (isIntuitive ? `${snap.consistency}%` : (snap.consistency / 100).toFixed(2)) : '—'}
            sublabel={isIntuitive ? `${L.consSub} · quality ${quality}` : `${L.consSub} · Q ${quality}`}
            accentColor="#a78bfa"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.ivct}
            value={snap.ivctMs ?? '—'}
            unit={snap.ivctMs !== null ? 'ms' : undefined}
            sublabel={L.ivctSub}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.lvet}
            value={snap.lvetMs ?? '—'}
            unit={snap.lvetMs !== null ? 'ms' : undefined}
            sublabel={L.lvetSub}
            accentColor="#f472b6"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={L.bpm}
            value={snap.bpm ?? '—'}
            unit={snap.bpm !== null ? (isIntuitive ? 'beats/min' : 'bpm') : undefined}
            sublabel={L.bpmSub}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* PEP / LVET Contractility & Stroke-Volume Ratio Strip */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-mono tabular-nums ${
            isDarkMode ? 'bg-slate-950/50 border-slate-800/80 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div>
            <span className="text-[10px] uppercase text-slate-500 mr-2">
              {snap.detectionMode === 'ECG_GATED' ? 'ECG-Gated SCG' : 'Template ECG-Free SCG'}
            </span>
            <span className="text-slate-400">
              PEP {snap.pepMs !== null ? `${Math.round(snap.pepMs)} ms` : '—'} · LVET{' '}
              {snap.lvetMs !== null ? `${Math.round(snap.lvetMs)} ms` : '—'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase text-slate-500">PEP/LVET Ratio</span>
            <span
              className={`font-semibold ${
                snap.pepLvetRatio === null
                  ? 'text-slate-500'
                  : snap.pepLvetRatio <= 0.42
                    ? 'text-emerald-400'
                    : 'text-amber-400'
              }`}
            >
              {snap.pepLvetRatio !== null ? snap.pepLvetRatio.toFixed(2) : '—'}
            </span>
            <span className="text-[10px] text-slate-500">(norm 0.28–0.40)</span>
          </div>
        </div>

        <DualLensPanel
          classicalTitle="Chest-Wall Seismocardiography (SCG)"
          classicalBody={`Hann-windowed STFT of the dorso-ventral (Z) chest accelerometer, scaled to the measured sample rate (0–fs/2). Valve-band ratio compares 15–45 Hz closure energy with the 1–8 Hz respiratory/ballistic floor. Beats are self-gated on a jerk-energy envelope (BLE heart-rate timestamps are not R-peak locked) and averaged around the aortic-opening (AO) peak; MC and AC are located on the ensemble to give IVCT and LVET proxies. Consumer accelerometer SCG is experimental and non-diagnostic.`}
          classicalFormula="S(t,f) = |FFT((z[n] − μ) · w_Hann[n])|² · VBR = P(15–45 Hz) / (P(15–45) + P(1–8))"
          frontierTitle="Acoustic-Mechanical Cardiac Signature"
          frontierBody="Each heartbeat strikes the thorax like a drum: mitral closure, aortic opening and aortic closure launch compression waves that ring through bone and soft tissue, coupling valve mechanics to the fluid pressure pulse traveling down the aorta."
          frontierCitation="Inan et al. (2015) IEEE JBHI — Ballistocardiography & Seismocardiography; Taebi et al. (2019) Vibration — SCG review"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
