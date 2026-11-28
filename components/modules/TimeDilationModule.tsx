import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Play, Square, RotateCcw, Keyboard } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { SensoryCueControls, EyesClosedPulseFrame } from '../shared/SensoryCueControls';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { analyzeBentovStandingWave, AccSamplePoint } from '../../services/bentovDsp';

type DrillMode = 'BLIND_INTERVAL' | 'ANALOG_ABSORPTION';

export interface TimeDilationTrial {
  id: number;
  mode: DrillMode;
  targetSec: number;
  objectiveSec: number;
  ratio: number;        // t_subj / t_obj ( >1 means subjective expansion: time felt slower)
  psiDeg: number;       // arccos(min(1, t_obj / t_subj)) in degrees
  meanCoherence: number;
  meanPurity: number;
  timestamp: number;
}

interface TimeDilationModuleProps {
  id: string;
  index: number;
  coherenceScore: number;
  accBuffer: React.MutableRefObject<AccSamplePoint[]>;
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

export const TimeDilationModule: React.FC<TimeDilationModuleProps> = ({
  id,
  index,
  coherenceScore,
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
  const [drillMode, setDrillMode] = useState<DrillMode>('BLIND_INTERVAL');
  const [targetSec, setTargetSec] = useState<15 | 30 | 60>(30);
  const [isRunning, setIsRunning] = useState(false);
  const [trials, setTrials] = useState<TimeDilationTrial[]>([]);
  const [binauralOn, setBinauralOn] = useState(false);

  const startTimeRef = useRef<number>(0);
  const coherenceSamplesRef = useRef<number[]>([]);
  const puritySamplesRef = useRef<number[]>([]);
  const lastAnalogMarkRef = useRef<number>(0);

  // Sample physiological context while a trial is active
  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      coherenceSamplesRef.current.push(coherenceScore);
      const res = analyzeBentovStandingWave(accBuffer.current, 3.0);
      if (res.hasData) puritySamplesRef.current.push(res.spectralPurity);
    }, 500);
    return () => window.clearInterval(timer);
  }, [isRunning, coherenceScore, accBuffer]);

  useEffect(() => {
    if (!isPowered && binauralOn) {
      sensoryCueEngine.stopBinaural('time-dilation');
      setBinauralOn(false);
    }
    return () => {
      sensoryCueEngine.stopBinaural('time-dilation');
    };
  }, [isPowered]);

  const beginTrial = useCallback(() => {
    coherenceSamplesRef.current = [coherenceScore];
    puritySamplesRef.current = [];
    startTimeRef.current = performance.now();
    lastAnalogMarkRef.current = performance.now();
    setIsRunning(true);

    sensoryCueEngine.playChime('crystal', { freqHz: 528 });
    if (drillMode === 'BLIND_INTERVAL') {
      sensoryCueEngine.speak(
        `Close your eyes. Press spacebar or tap mark when ${targetSec} seconds feel elapsed.`,
        { interrupt: true }
      );
    } else {
      sensoryCueEngine.speak(
        'Watch the sweep hand smoothly, then close your eyes and press spacebar every time ten seconds feel elapsed.',
        { interrupt: true }
      );
    }
  }, [drillMode, targetSec, coherenceScore]);

  const recordMark = useCallback(() => {
    if (!isRunning) return;
    const now = performance.now();

    if (drillMode === 'BLIND_INTERVAL') {
      const objectiveSec = Math.max(1.0, (now - startTimeRef.current) / 1000);
      // Subjective expansion ratio: if user thinks 30s passed after only 20s objective,
      // their subjective clock ran 1.5x faster (t_subj / t_obj = 30 / 20 = 1.50).
      const ratio = targetSec / objectiveSec;
      const clampedCos = Math.min(1, ratio >= 1 ? 1 / ratio : ratio);
      const psiDeg = (Math.acos(clampedCos) * 180) / Math.PI * (ratio >= 1 ? 1 : -1);

      const meanCoh =
        coherenceSamplesRef.current.reduce((a, b) => a + b, 0) /
        Math.max(1, coherenceSamplesRef.current.length);
      const meanPur =
        puritySamplesRef.current.length > 0
          ? puritySamplesRef.current.reduce((a, b) => a + b, 0) / puritySamplesRef.current.length
          : 0;

      const entry: TimeDilationTrial = {
        id: Date.now(),
        mode: 'BLIND_INTERVAL',
        targetSec,
        objectiveSec: +objectiveSec.toFixed(2),
        ratio: +ratio.toFixed(3),
        psiDeg: +psiDeg.toFixed(1),
        meanCoherence: Math.round(meanCoh),
        meanPurity: Math.round(meanPur),
        timestamp: Date.now()
      };

      setTrials(prev => [entry, ...prev].slice(0, 18));
      setIsRunning(false);
      sensoryCueEngine.playChime('lock', { freqHz: 396 });
      const dirWord = ratio >= 1.03 ? 'expansion' : ratio <= 0.97 ? 'compression' : 'neutral calibration';
      sensoryCueEngine.speak(
        `Recorded ${objectiveSec.toFixed(1)} objective seconds. Psi angle ${Math.abs(psiDeg).toFixed(0)} degrees, ${dirWord}.`,
        { interrupt: true }
      );
    } else {
      // Analog Absorption Drill: marks every perceived 10-second span continuously without stopping
      const objectiveSec = Math.max(1.0, (now - lastAnalogMarkRef.current) / 1000);
      lastAnalogMarkRef.current = now;
      const ratio = 10 / objectiveSec;
      const clampedCos = Math.min(1, ratio >= 1 ? 1 / ratio : ratio);
      const psiDeg = (Math.acos(clampedCos) * 180) / Math.PI * (ratio >= 1 ? 1 : -1);
      const meanCoh =
        coherenceSamplesRef.current.reduce((a, b) => a + b, 0) /
        Math.max(1, coherenceSamplesRef.current.length);
      const meanPur =
        puritySamplesRef.current.length > 0
          ? puritySamplesRef.current.reduce((a, b) => a + b, 0) / puritySamplesRef.current.length
          : 0;

      const entry: TimeDilationTrial = {
        id: Date.now(),
        mode: 'ANALOG_ABSORPTION',
        targetSec: 10,
        objectiveSec: +objectiveSec.toFixed(2),
        ratio: +ratio.toFixed(3),
        psiDeg: +psiDeg.toFixed(1),
        meanCoherence: Math.round(meanCoh),
        meanPurity: Math.round(meanPur),
        timestamp: Date.now()
      };
      setTrials(prev => [entry, ...prev].slice(0, 18));
      sensoryCueEngine.playChime('tick', { freqHz: 528 });
    }
  }, [isRunning, drillMode, targetSec]);

  const stopDrill = useCallback(() => {
    setIsRunning(false);
    sensoryCueEngine.cancelSpeech();
    sensoryCueEngine.playChime('release', { freqHz: 432 });
  }, []);

  // Eyes-closed Spacebar hotkey handler while active
  useEffect(() => {
    if (!isRunning) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        recordMark();
      } else if (e.code === 'Escape') {
        stopDrill();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRunning, recordMark, stopDrill]);

  const toggleBinaural = () => {
    if (binauralOn) {
      sensoryCueEngine.stopBinaural('time-dilation');
      setBinauralOn(false);
    } else {
      sensoryCueEngine.startOrUpdateBinaural('time-dilation', 144, 7.1);
      setBinauralOn(true);
    }
  };

  const latest = trials[0] || null;
  const avgPsi =
    trials.length > 0
      ? trials.reduce((acc, t) => acc + t.psiDeg, 0) / trials.length
      : 0;

  const drawRef = useRef({
    drillMode,
    isRunning,
    latest,
    trials,
    isDarkMode
  });
  drawRef.current = { drillMode, isRunning, latest, trials, isDarkMode };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const { drillMode: dMode, isRunning: running, latest: last, trials: hist, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const fg = dark ? '#e2e8f0' : '#0f172a';
    const muted = dark ? '#64748b' : '#64748b';
    const grid = dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.1)';

    if (dMode === 'ANALOG_ABSORPTION') {
      // Bentov pp. 60-61 Analog Second-Hand Absorption Clock (left) + Psi vector (right)
      const cx = width * 0.34;
      const cy = height * 0.52;
      const r = Math.min(width * 0.28, height * 0.39);

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = dark ? '#334155' : '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.stroke();

      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
        const isMajor = i % 5 === 0;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (r - (isMajor ? 10 : 5)), cy + Math.sin(a) * (r - (isMajor ? 10 : 5)));
        ctx.lineTo(cx + Math.cos(a) * (r - 1), cy + Math.sin(a) * (r - 1));
        ctx.strokeStyle = isMajor ? fg : muted;
        ctx.lineWidth = isMajor ? 1.8 : 1;
        ctx.stroke();
      }

      // Smooth sweep second hand
      const secAngle = ((elapsed % 60) / 60) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(secAngle) * (r - 14), cy + Math.sin(secAngle) * (r - 14));
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();

      // Right side: Psi Spacetime Rotation Cone
      const ox = width * 0.62;
      const oy = height * 0.76;
      const axisLen = Math.min(width * 0.32, height * 0.56);

      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + axisLen, oy);
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox, oy - axisLen);
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const psiRad = ((last?.psiDeg ?? 0) * Math.PI) / 180;
      const clampedRad = Math.max(-1.1, Math.min(1.3, psiRad));
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + Math.cos(clampedRad) * axisLen, oy - Math.sin(clampedRad) * axisLen);
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = muted;
      ctx.font = '10px monospace';
      ctx.fillText('ANALOG SWEEP DRILL', 12, 16);
      ctx.fillText('t_obj (Horizontal)', ox, oy + 15);
      ctx.fillText(`ψ = ${(last?.psiDeg ?? 0).toFixed(1)}°`, ox + 8, oy - axisLen + 12);
      return;
    }

    // BLIND INTERVAL: Bentov Ch. 4 Fig. 24-25 Objective vs Subjective Time Rotation Plot
    const ox = width * 0.14;
    const oy = height * 0.80;
    const axisLen = Math.min(width * 0.72, height * 0.66);

    // Quadrant arcs (15°, 30°, 45°, 60°, 75°)
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    [0.33, 0.66, 1].forEach(frac => {
      ctx.beginPath();
      ctx.arc(ox, oy, axisLen * frac, -Math.PI / 2, 0);
      ctx.stroke();
    });

    [15, 30, 45, 60, 75].forEach(deg => {
      const r = (deg * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + Math.cos(r) * axisLen, oy - Math.sin(r) * axisLen);
      ctx.strokeStyle = grid;
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.font = '9px monospace';
      ctx.fillText(`${deg}°`, ox + Math.cos(r) * (axisLen + 8), oy - Math.sin(r) * (axisLen + 4));
    });

    // Primary Objective Horizontal Axis
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + axisLen, oy);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Vertical Pure Subjective Axis (ψ -> 90°)
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox, oy - axisLen);
    ctx.strokeStyle = dark ? '#475569' : '#94a3b8';
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Historical trial vectors
    hist.slice(0, 8).forEach((t, idx) => {
      const rad = Math.max(-0.4, Math.min(1.45, (t.psiDeg * Math.PI) / 180));
      const mag = axisLen * (0.45 + Math.min(0.55, (t.meanCoherence / 100) * 0.55));
      const ex = ox + Math.cos(rad) * mag;
      const ey = oy - Math.sin(rad) * mag;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle =
        idx === 0
          ? '#f59e0b'
          : dark
            ? `rgba(6, 182, 212, ${(0.55 - idx * 0.06).toFixed(2)})`
            : `rgba(2, 132, 199, ${(0.55 - idx * 0.06).toFixed(2)})`;
      ctx.lineWidth = idx === 0 ? 2.6 : 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(ex, ey, idx === 0 ? 4.5 : 2.8, 0, Math.PI * 2);
      ctx.fillStyle = idx === 0 ? '#f59e0b' : '#06b6d4';
      ctx.fill();
    });

    // Subtle breathing indicator while eyes-closed trial is running (no elapsed clock shown so blind test stays authentic!)
    if (running) {
      const breath = 0.5 + 0.5 * Math.sin(elapsed * 1.4);
      ctx.beginPath();
      ctx.arc(ox + axisLen * 0.85, oy - axisLen * 0.82, 8 + breath * 6, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(245, 158, 11, ${(0.25 + breath * 0.35).toFixed(2)})`;
      ctx.fill();
      ctx.fillStyle = '#f59e0b';
      ctx.font = '11px monospace';
      ctx.fillText('BLIND INTERVAL ACTIVE · PRESS SPACE WHEN READY', ox, 18);
    } else {
      ctx.fillStyle = muted;
      ctx.font = '10px monospace';
      ctx.fillText('BENTOV SPACETIME AXIS ROTATION: t_subj / t_obj = 1 / cos(ψ)', ox, 18);
    }

    ctx.fillStyle = muted;
    ctx.font = '10px monospace';
    ctx.fillText('Objective Time (t_obj)', ox + axisLen - 125, oy + 16);
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Subjective Time-Dilation & ψ-Angle Lab"
      subtitle="Bentov Ch. 4 Spacetime Axis Rotation · Blind Interval & Analog Drills"
      icon={<Clock className="w-4 h-4 text-cyan-400" />}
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
        <SensoryCueControls
          isDarkMode={isDarkMode}
          onToggleBinaural={toggleBinaural}
          binauralActive={binauralOn}
          binauralLabel={binauralOn ? '7.1 Hz Bed On' : '7.1 Hz Bed'}
        />

        {/* Mode & Target Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            className={`inline-flex items-center p-1 rounded-lg border ${
              isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setDrillMode('BLIND_INTERVAL')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                drillMode === 'BLIND_INTERVAL'
                  ? isDarkMode
                    ? 'bg-slate-800 text-cyan-300'
                    : 'bg-white text-slate-900 shadow-sm'
                  : isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              } disabled:opacity-50`}
            >
              Blind Interval Test
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setDrillMode('ANALOG_ABSORPTION')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                drillMode === 'ANALOG_ABSORPTION'
                  ? isDarkMode
                    ? 'bg-slate-800 text-cyan-300'
                    : 'bg-white text-slate-900 shadow-sm'
                  : isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              } disabled:opacity-50`}
            >
              Analog Second-Hand Drill
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {drillMode === 'BLIND_INTERVAL' && (
              <div className="flex items-center gap-1 text-[11px] font-mono text-slate-400">
                <span>Target:</span>
                {([15, 30, 60] as const).map(sec => (
                  <button
                    key={sec}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setTargetSec(sec)}
                    className={`px-2 py-1 rounded border text-[11px] ${
                      targetSec === sec
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                          : 'border-slate-200 text-slate-600 hover:text-slate-900'
                    } disabled:opacity-40`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            )}

            {!isRunning ? (
              <button
                type="button"
                onClick={beginTrial}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Play size={13} fill="currentColor" />
                <span>Start Trial</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={recordMark}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <Keyboard size={13} />
                  <span>{drillMode === 'BLIND_INTERVAL' ? 'Mark Elapsed (Space)' : 'Mark 10s Beat (Space)'}</span>
                </button>
                <button
                  type="button"
                  onClick={stopDrill}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-medium"
                >
                  <Square size={11} fill="currentColor" />
                  <span>Stop</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Spacetime Canvas Stage */}
        <EyesClosedPulseFrame
          intensity={isRunning ? 0.72 : latest ? Math.min(1, Math.abs(latest.psiDeg) / 60) : 0.15}
          accentHex="#06b6d4"
          active={isRunning}
          isDarkMode={isDarkMode}
        >
          <div className={`w-full h-60 ${isDarkMode ? 'bg-[#070a11]' : 'bg-slate-50'}`}>
            <CanvasStage
              mode="continuous"
              maxFps={30}
              onDraw={handleDraw}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel="Bentov subjective time-dilation psi angle plot"
            />
          </div>
        </EyesClosedPulseFrame>

        {/* Readouts */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Latest ψ-Angle"
            value={latest ? `${latest.psiDeg > 0 ? '+' : ''}${latest.psiDeg.toFixed(1)}` : '--'}
            unit="°"
            sublabel={
              latest
                ? latest.psiDeg >= 10
                  ? 'Subjective Expansion'
                  : latest.psiDeg <= -10
                    ? 'Time Compression'
                    : 'Aligned with Clock'
                : 'No trial yet'
            }
            accentColor={latest && latest.psiDeg >= 15 ? '#f59e0b' : '#06b6d4'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Dilation Ratio"
            value={latest ? latest.ratio.toFixed(2) : '--'}
            unit="×"
            sublabel="t_subj / t_obj"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Objective Span"
            value={latest ? latest.objectiveSec.toFixed(1) : '--'}
            unit="s"
            sublabel={latest ? `Target ${latest.targetSec}s` : 'Hidden during run'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Session Mean ψ"
            value={trials.length > 0 ? `${avgPsi.toFixed(1)}` : '--'}
            unit="°"
            sublabel={`${trials.length} trial${trials.length === 1 ? '' : 's'} logged`}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Trial Log Table (Compact, tabular-nums) */}
        {trials.length > 0 && (
          <div
            className={`rounded-lg border overflow-hidden ${
              isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800/40 text-[11px] font-mono text-slate-400">
              <span>Recent Interval Trials</span>
              <button
                type="button"
                onClick={() => setTrials([])}
                className="inline-flex items-center gap-1 hover:text-slate-200"
              >
                <RotateCcw size={11} /> Clear
              </button>
            </div>
            <div className="max-h-36 overflow-y-auto overflow-x-auto divide-y divide-slate-800/40">
              {trials.slice(0, 6).map((t, i) => (
                <div
                  key={t.id}
                  className="grid grid-cols-5 gap-2 px-3 py-1.5 text-[11px] font-mono tabular-nums min-w-[360px]"
                >
                  <span className="text-slate-400">#{trials.length - i}</span>
                  <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                    {t.objectiveSec.toFixed(1)}s / {t.targetSec}s
                  </span>
                  <span className="text-amber-400">ψ {t.psiDeg.toFixed(1)}°</span>
                  <span className="text-cyan-400">Coh {t.meanCoherence}%</span>
                  <span className="text-slate-400 text-right">7Hz {t.meanPurity}%</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <DualLensPanel
          classicalTitle="Internal Clock Psychophysics & Autonomic Time Perception"
          classicalBody="Blind interval production measures how accurately your internal pacemaker estimates objective clock durations (15s / 30s / 60s) without visual counters. Heartbeat salience, parasympathetic vagal tone, and meditative absorption reproducibly shift subjective duration perception."
          classicalFormula="Ratio = t_target / t_objective · ψ = arccos(min(1, t_obj / t_subj))"
          frontierTitle="Bentov Ch. 4 Subjective Spacetime Axis Rotation"
          frontierBody="In Stalking the Wild Pendulum (Ch. 4), Bentov modeled altered time perception as a geometric rotation of the subjective time vector by angle ψ away from the objective clock axis (t_subj / t_obj = 1 / cos ψ). Comparing ψ against contemporaneous HRV coherence and 7 Hz aortic purity lets you explore whether deeper stillness correlates with subjective time expansion."
          frontierCitation="Bentov (1977) Ch. 4 Figs. 24–25 · Craig (2009) Interoceptive Time Perception"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
