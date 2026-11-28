import React, { useMemo, useRef, useState } from 'react';
import { Activity, Circle, Square, FileText, X, Download } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';

interface VagalDynamicsModuleProps {
  id: string;
  index: number;
  rrHistory: number[];
  resonantFreq?: number;
  rmssd: number;
  brake: { dc: number; ac?: number };
  prsaCurve?: number[];
  vagalEfficiency: number;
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

interface SessionSnapshot {
  durationSec: number;
  meanRmssd: number;
  peakRmssd: number;
  meanEfficiency: number;
  meanDc: number;
  meanAc: number;
  samples: number;
  timestamp: string;
}

type ViewTab = 'RSA_WAVE' | 'PRSA_CURVE';

/**
 * Unified Vagal Dynamics & Bauer PRSA Brake Suite.
 * Consolidates live Respiratory Sinus Arrhythmia waveform tracking, Porges Vagal Efficiency,
 * and Phase-Rectified Signal Averaging (Deceleration / Acceleration Capacity).
 */
export const VagalDynamicsModule: React.FC<VagalDynamicsModuleProps> = ({
  id,
  index,
  rrHistory,
  resonantFreq = 6.0,
  rmssd,
  brake,
  prsaCurve = [],
  vagalEfficiency,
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
  const [activeTab, setActiveTab] = useState<ViewTab>('RSA_WAVE');
  const [isRecording, setIsRecording] = useState(false);
  const [report, setReport] = useState<SessionSnapshot | null>(null);

  const recStartRef = useRef<number>(0);
  const recBufferRef = useRef<{ rmssd: number; eff: number; dc: number; ac: number }[]>([]);

  const dc = brake?.dc || 0;
  const ac = brake?.ac ?? 0;

  // Append telemetry sample whenever recording is active and new RR beats arrive
  // Compare by array identity: the RR buffer is capped at 500 beats, so its length stops changing once full
  const lastRrRef = useRef<number[] | null>(null);
  if (isRecording && rrHistory !== lastRrRef.current) {
    lastRrRef.current = rrHistory;
    recBufferRef.current.push({ rmssd, eff: vagalEfficiency, dc, ac });
  }

  const toggleRecording = () => {
    if (!isRecording) {
      recBufferRef.current = [{ rmssd, eff: vagalEfficiency, dc, ac }];
      recStartRef.current = Date.now();
      lastRrRef.current = rrHistory;
      setReport(null);
      setIsRecording(true);
    } else {
      const buf = recBufferRef.current;
      const n = Math.max(1, buf.length);
      const meanRmssd = buf.reduce((s, x) => s + x.rmssd, 0) / n;
      const peakRmssd = buf.reduce((m, x) => Math.max(m, x.rmssd), 0);
      const meanEfficiency = buf.reduce((s, x) => s + x.eff, 0) / n;
      const meanDc = buf.reduce((s, x) => s + x.dc, 0) / n;
      const meanAc = buf.reduce((s, x) => s + x.ac, 0) / n;
      setReport({
        durationSec: Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000)),
        meanRmssd,
        peakRmssd,
        meanEfficiency,
        meanDc,
        meanAc,
        samples: buf.length,
        timestamp: new Date().toISOString()
      });
      setIsRecording(false);
    }
  };

  const exportReportJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vagal_dynamics_report_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Compute instantaneous BPM trace from recent RR intervals for clean RSA sinusoid
  const rsaSeries = useMemo(() => {
    const clean = rrHistory.filter(r => r > 320 && r < 1900).slice(-64);
    return clean.map(r => 60000 / r);
  }, [rrHistory]);

  const brakeStatus = useMemo(() => {
    if (dc >= 7.5) return { label: 'Strong Vagal Brake', color: '#2dd4bf' };
    if (dc >= 4.5) return { label: 'Engaged Regulation', color: '#38bdf8' };
    if (dc >= 2.5) return { label: 'Moderate Tone', color: '#fbbf24' };
    return { label: 'Reduced Deceleration', color: '#f43f5e' };
  }, [dc]);

  const drawRef = useRef({ activeTab, rsaSeries, prsaCurve, brakeStatus, isDarkMode, dc, ac });
  drawRef.current = { activeTab, rsaSeries, prsaCurve, brakeStatus, isDarkMode, dc, ac };

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const {
      activeTab: tab,
      rsaSeries: rsa,
      prsaCurve: curve,
      brakeStatus: status,
      isDarkMode: dark
    } = drawRef.current;

    ctx.clearRect(0, 0, width, height);

    const padL = 36;
    const padR = 14;
    const padT = 18;
    const padB = 24;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    // Grid lines
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = padT + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
    }

    if (tab === 'RSA_WAVE') {
      if (rsa.length < 3) {
        ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
        ctx.font = '11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('Awaiting RR intervals for RSA respiratory oscillation trace...', width / 2, height / 2);
        ctx.textAlign = 'left';
        return;
      }

      const minV = Math.min(...rsa) - 2;
      const maxV = Math.max(...rsa) + 2;
      const span = Math.max(6, maxV - minV);
      const meanV = rsa.reduce((a, b) => a + b, 0) / rsa.length;

      const mapX = (i: number) => padL + (i / (rsa.length - 1)) * plotW;
      const mapY = (v: number) => padT + plotH - ((v - minV) / span) * plotH;

      // Mean dashed baseline
      const meanY = mapY(meanV);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(71, 85, 105, 0.35)';
      ctx.beginPath();
      ctx.moveTo(padL, meanY);
      ctx.lineTo(width - padR, meanY);
      ctx.stroke();
      ctx.restore();

      // Smooth Catmull/quadratic RSA curve fill
      const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      grad.addColorStop(0, `${status.color}44`);
      grad.addColorStop(1, `${status.color}00`);

      ctx.beginPath();
      ctx.moveTo(mapX(0), mapY(rsa[0]));
      for (let i = 1; i < rsa.length; i++) {
        const prevX = mapX(i - 1);
        const prevY = mapY(rsa[i - 1]);
        const curX = mapX(i);
        const curY = mapY(rsa[i]);
        const midX = (prevX + curX) / 2;
        const midY = (prevY + curY) / 2;
        ctx.quadraticCurveTo(prevX, prevY, midX, midY);
      }
      ctx.lineTo(mapX(rsa.length - 1), mapY(rsa[rsa.length - 1]));
      ctx.lineTo(mapX(rsa.length - 1), padT + plotH);
      ctx.lineTo(padL, padT + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Stroke curve
      ctx.beginPath();
      ctx.moveTo(mapX(0), mapY(rsa[0]));
      for (let i = 1; i < rsa.length; i++) {
        const prevX = mapX(i - 1);
        const prevY = mapY(rsa[i - 1]);
        const curX = mapX(i);
        const curY = mapY(rsa[i]);
        const midX = (prevX + curX) / 2;
        const midY = (prevY + curY) / 2;
        ctx.quadraticCurveTo(prevX, prevY, midX, midY);
      }
      ctx.lineTo(mapX(rsa.length - 1), mapY(rsa[rsa.length - 1]));
      ctx.strokeStyle = status.color;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Axis labels
      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(maxV)}`, padL - 5, padT + 9);
      ctx.fillText(`${Math.round(minV)}`, padL - 5, padT + plotH);
      ctx.textAlign = 'left';
      ctx.fillText('Instantaneous HR (RSA Sinusoid · BPM)', padL + 4, padT - 5);
      ctx.textAlign = 'right';
      ctx.fillText(`Last ${rsa.length} beats`, width - padR, height - 6);
      ctx.textAlign = 'left';
    } else {
      // PRSA Bauer Deceleration Curve
      if (!curve || curve.length < 3) {
        ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
        ctx.font = '11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('Collecting deceleration anchor points for Bauer PRSA signal average...', width / 2, height / 2);
        ctx.textAlign = 'left';
        return;
      }

      const minC = Math.min(...curve) - 6;
      const maxC = Math.max(...curve) + 6;
      const span = Math.max(15, maxC - minC);
      const midIdx = Math.floor(curve.length / 2);

      const mapX = (i: number) => padL + (i / (curve.length - 1)) * plotW;
      const mapY = (v: number) => padT + plotH - ((v - minC) / span) * plotH;

      // Anchor point t = 0 vertical reference line
      const anchorX = mapX(midIdx);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(anchorX, padT);
      ctx.lineTo(anchorX, padT + plotH);
      ctx.stroke();
      ctx.restore();

      // Curve stroke
      ctx.beginPath();
      curve.forEach((v, i) => {
        const x = mapX(i);
        const y = mapY(v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.25;
      ctx.stroke();

      // Highlight anchor deceleration step X(0)
      ctx.beginPath();
      ctx.arc(anchorX, mapY(curve[midIdx]), 4, 0, Math.PI * 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fill();

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(maxC)}`, padL - 5, padT + 9);
      ctx.fillText(`${Math.round(minC)}`, padL - 5, padT + plotH);
      ctx.textAlign = 'center';
      ctx.fillText('Anchor t = 0 (Deceleration Step)', anchorX, height - 6);
      ctx.textAlign = 'left';
      ctx.fillText('PRSA Phase-Rectified RR Average (ms)', padL + 4, padT - 5);
    }
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Vagal Dynamics & PRSA Brake"
      subtitle={`RSA · Vagal Efficiency · Bauer PRSA · ${brakeStatus.label}`}
      icon={<Activity className="w-4 h-4 text-teal-400" />}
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
      headerContent={
        <HeaderStatusReadout
          label="RMSSD"
          value={rmssd > 0 ? Math.round(rmssd) : '--'}
          unit="ms"
          accentColor={brakeStatus.color}
        />
      }
      coachingPrefix={brakeStatus.label}
      coachingAccentColor={brakeStatus.color}
      coachingCue={`Deceleration capacity (DC ${dc.toFixed(1)} ms) tracks parasympathetic braking strength; lengthening exhalations increases beat-to-beat vagal deceleration gain.`}
    >
      <div className="flex flex-col gap-4">
        {/* Top Mode & Session Recorder Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className={`inline-flex items-center p-0.5 rounded-lg border ${
              isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveTab('RSA_WAVE')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                activeTab === 'RSA_WAVE'
                  ? isDarkMode
                    ? 'bg-slate-800 text-teal-300'
                    : 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              RSA Sinusoid
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('PRSA_CURVE')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                activeTab === 'PRSA_CURVE'
                  ? isDarkMode
                    ? 'bg-slate-800 text-cyan-300'
                    : 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              PRSA Brake Curve
            </button>
          </div>

          <div className="flex items-center gap-2">
            {report && (
              <button
                type="button"
                onClick={exportReportJson}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white transition-colors"
                title="Export Session JSON"
              >
                <Download size={12} /> JSON
              </button>
            )}
            <button
              type="button"
              onClick={toggleRecording}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                isRecording
                  ? 'bg-rose-500/20 border-rose-500/60 text-rose-300'
                  : isDarkMode
                    ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-teal-500/60'
                    : 'bg-slate-100 border-slate-300 text-slate-800'
              }`}
            >
              {isRecording ? <Square size={11} fill="currentColor" /> : <Circle size={11} className="text-rose-400" />}
              {isRecording ? 'Stop Capture' : 'Record Block'}
            </button>
          </div>
        </div>

        {/* Retina Canvas Stage */}
        <div
          className={`w-full h-48 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="ondemand"
            redrawKey={`${activeTab}-${rsaSeries.length}-${prsaCurve.length}-${Math.round(dc * 10)}-${isDarkMode}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={activeTab === 'RSA_WAVE' ? 'RSA respiratory heart rate oscillation' : 'Bauer PRSA deceleration curve'}
          />
        </div>

        {/* 4 Clinical Vagal & PRSA Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label="RMSSD Tone"
            value={rmssd.toFixed(1)}
            unit="ms"
            sublabel={`Target ${resonantFreq.toFixed(1)} br/m`}
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Vagal Efficiency"
            value={vagalEfficiency.toFixed(1)}
            unit="ms/u"
            sublabel="Porges RSA-to-HR slope"
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Decel Capacity (DC)"
            value={dc.toFixed(1)}
            unit="ms"
            sublabel={brakeStatus.label}
            accentColor={brakeStatus.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Accel Capacity (AC)"
            value={ac.toFixed(1)}
            unit="ms"
            sublabel="Sympathetic pull"
            accentColor="#fbbf24"
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Inline Session Capture Report Banner */}
        {report && (
          <div
            className={`rounded-lg border p-3 flex flex-col gap-2 ${
              isDarkMode ? 'bg-slate-900/90 border-teal-500/40' : 'bg-teal-50 border-teal-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-400">
                <FileText size={13} />
                <span>Captured Block Summary ({report.durationSec}s · {report.samples} beats)</span>
              </div>
              <button
                type="button"
                onClick={() => setReport(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X size={13} />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
              <div>
                <span className="text-slate-400 block">Mean RMSSD</span>
                <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>{report.meanRmssd.toFixed(1)} ms</span>
              </div>
              <div>
                <span className="text-slate-400 block">Peak RMSSD</span>
                <span className="text-teal-400">{report.peakRmssd.toFixed(1)} ms</span>
              </div>
              <div>
                <span className="text-slate-400 block">Mean Eff.</span>
                <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>{report.meanEfficiency.toFixed(1)}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Mean DC / AC</span>
                <span className={isDarkMode ? 'text-slate-100' : 'text-slate-900'}>
                  {report.meanDc.toFixed(1)} / {report.meanAc.toFixed(1)}
                </span>
              </div>
            </div>
          </div>
        )}

        <DualLensPanel
          classicalTitle="Bauer PRSA & Porges Vagal Efficiency"
          classicalBody="Phase-Rectified Signal Averaging (PRSA) isolates true beat-to-beat deceleration anchors (RR_i > RR_{i-1}) to separate myelinated vagal braking (DC) from sympathetic acceleration (AC), even in non-stationary recordings. Vagal Efficiency tracks how tightly respiratory sinus arrhythmia modulates heart period."
          classicalFormula="DC = [ X(0) + X(1) − X(−1) − X(−2) ] / 4   |   Healthy rest DC > 4.5 ms"
          frontierTitle="Myelinated Ventral Vagal Coherence Gate"
          frontierBody="Strong beat-to-beat deceleration capacity acts as a rapid physiological damping gate, stabilizing cardiac timing so phase-locked harmonics can propagate cleanly across cardiorespiratory and baroreflex loops."
          frontierCitation="Bauer et al. (2006) Lancet PRSA & Porges (2007) Polyvagal Theory"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
