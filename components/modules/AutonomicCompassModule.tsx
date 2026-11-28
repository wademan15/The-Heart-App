import React, { useRef, useState } from 'react';
import { Compass, RotateCcw } from 'lucide-react';
import { usePolyvagalLogic, AutonomicState } from '../../hooks/usePolyvagalLogic';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';

interface AutonomicCompassModuleProps {
  id: string;
  index: number;
  bpm: number;
  rmssd: number;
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

const STATE_META: Record<AutonomicState, { label: string; description: string; color: string }> = {
  VENTRAL: {
    label: 'Ventral Vagal Flow',
    description: 'High vagal reserve with calm resting rate — optimal restorative safety.',
    color: '#2dd4bf'
  },
  MIXED: {
    label: 'Engaged Mobilization (Play)',
    description: 'Co-active sympathetic drive paired with preserved parasympathetic braking.',
    color: '#38bdf8'
  },
  SYMPATHETIC: {
    label: 'Sympathetic Mobilization',
    description: 'Elevated heart rate with reduced RMSSD — active vigilance or exertion.',
    color: '#fbbf24'
  },
  DORSAL: {
    label: 'Dorsal Conservation',
    description: 'Low heart rate paired with low vagal variability — fatigue or withdrawal.',
    color: '#f43f5e'
  },
  CALIBRATING: {
    label: 'Calibrating Autonomic State',
    description: 'Awaiting live heart rate and RMSSD telemetry.',
    color: '#94a3b8'
  }
};

export const AutonomicCompassModule: React.FC<AutonomicCompassModuleProps> = ({
  id,
  index,
  bpm,
  rmssd,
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
  const poly = usePolyvagalLogic(bpm, rmssd);
  const [baseline, setBaseline] = useState<{ bpm: number; rmssd: number } | null>(null);

  const liveRef = useRef({ bpm, rmssd, poly, baseline, isDarkMode });
  liveRef.current = { bpm, rmssd, poly, baseline, isDarkMode };

  // Smooth spring-damped trail state kept outside React renders
  const physicsRef = useRef({
    x: 0.5,
    y: 0.5,
    trail: [] as { x: number; y: number }[]
  });

  const handleDraw = ({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { bpm: liveBpm, rmssd: liveRmssd, poly: p, baseline: base, isDarkMode: dark } = liveRef.current;

    ctx.clearRect(0, 0, width, height);

    const padL = 34;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    // Normalize: X = HR (45..135 BPM), Y = RMSSD (5..120 ms)
    const normX = (hr: number) => Math.max(0.03, Math.min(0.97, (hr - 45) / 90));
    const normY = (rv: number) => Math.max(0.03, Math.min(0.97, 1 - (rv - 5) / 115));

    const targetX = liveBpm > 0 ? normX(liveBpm) : 0.35;
    const targetY = liveRmssd > 0 ? normY(liveRmssd) : 0.55;

    const phys = physicsRef.current;
    const alpha = Math.min(1, dt * 4.0);
    phys.x += (targetX - phys.x) * alpha;
    phys.y += (targetY - phys.y) * alpha;

    if (liveBpm > 0) {
      const last = phys.trail[phys.trail.length - 1];
      if (!last || Math.hypot(last.x - phys.x, last.y - phys.y) > 0.004) {
        phys.trail.push({ x: phys.x, y: phys.y });
        if (phys.trail.length > 70) phys.trail.shift();
      }
    }

    const midX = padL + plotW * 0.42; // ~83 BPM divider
    const midY = padT + plotH * 0.65; // ~45 ms divider

    // 4 Polyvagal Quadrant Tint Zones
    const drawQuad = (x: number, y: number, w: number, h: number, fill: string, label: string, alignRight = false) => {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = dark ? 'rgba(203, 213, 225, 0.5)' : 'rgba(51, 65, 85, 0.55)';
      ctx.font = '10px monospace';
      ctx.textAlign = alignRight ? 'right' : 'left';
      ctx.fillText(label, alignRight ? x + w - 8 : x + 8, y + 14);
    };

    drawQuad(padL, padT, midX - padL, midY - padT, 'rgba(45, 212, 191, 0.08)', 'VENTRAL REST');
    drawQuad(midX, padT, padL + plotW - midX, midY - padT, 'rgba(56, 189, 248, 0.08)', 'ENGAGED PLAY', true);
    drawQuad(padL, midY, midX - padL, padT + plotH - midY, 'rgba(244, 63, 94, 0.08)', 'DORSAL SHUTDOWN');
    drawQuad(midX, midY, padL + plotW - midX, padT + plotH - midY, 'rgba(251, 191, 36, 0.08)', 'SYMPATHETIC DRIVE', true);

    // Quadrant crosshairs & border
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);
    ctx.beginPath();
    ctx.moveTo(midX, padT);
    ctx.lineTo(midX, padT + plotH);
    ctx.moveTo(padL, midY);
    ctx.lineTo(padL + plotW, midY);
    ctx.stroke();

    // Optional personal resting baseline pin
    if (base) {
      const bx = padL + normX(base.bpm) * plotW;
      const by = padT + normY(base.rmssd) * plotH;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(bx - 6, by);
      ctx.lineTo(bx + 6, by);
      ctx.moveTo(bx, by - 6);
      ctx.lineTo(bx, by + 6);
      ctx.stroke();
      ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
      ctx.font = '9px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('BASE', bx + 7, by - 4);
    }

    const color = (STATE_META[p.state] || STATE_META.CALIBRATING).color;

    // Motion trajectory trail
    if (phys.trail.length > 1) {
      for (let i = 1; i < phys.trail.length; i++) {
        const a = phys.trail[i - 1];
        const b = phys.trail[i];
        const fade = i / phys.trail.length;
        ctx.strokeStyle = `${color}${Math.round(fade * 180)
          .toString(16)
          .padStart(2, '0')}`;
        ctx.lineWidth = 1.2 + fade * 1.5;
        ctx.beginPath();
        ctx.moveTo(padL + a.x * plotW, padT + a.y * plotH);
        ctx.lineTo(padL + b.x * plotW, padT + b.y * plotH);
        ctx.stroke();
      }
    }

    // Current autonomic state puck
    const cx = padL + phys.x * plotW;
    const cy = padT + phys.y * plotH;
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.fillStyle = `${color}33`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Axis labels
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Heart Rate Arousal (45 → 135 BPM)', padL + plotW / 2, height - 6);
    ctx.save();
    ctx.translate(12, padT + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('Vagal RMSSD (ms)', 0, 0);
    ctx.restore();
    ctx.textAlign = 'left';
  };

  const meta = STATE_META[poly.state] || STATE_META.CALIBRATING;
  const accent = meta.color;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Polyvagal Autonomic Compass"
      subtitle={`HR × RMSSD State Space · ${meta.label}`}
      icon={<Compass className="w-4 h-4 text-teal-400" />}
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
          value={meta.label}
          accentColor={accent}
        />
      }
      coachingPrefix="Autonomic State"
      coachingAccentColor={accent}
      coachingCue={
        baseline
          ? `Live HR ${Math.round(bpm)} BPM / RMSSD ${Math.round(rmssd)} ms relative to your personal anchor (${Math.round(baseline.bpm)} BPM / ${Math.round(baseline.rmssd)} ms).`
          : 'Tap Set Personal Anchor while seated and resting to plot live sympathetic and ventral-vagal excursions against your own baseline.'
      }
    >
      <div className="flex flex-col gap-4">
        {/* Top State Summary + Personal Baseline Calibration */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold" style={{ color: accent }}>
              {meta.label}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">{meta.description}</div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={bpm <= 0}
              onClick={() => bpm > 0 && setBaseline({ bpm, rmssd })}
              className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-teal-500/60'
                  : 'bg-slate-100 border-slate-300 text-slate-800'
              }`}
            >
              {baseline ? `Base ${Math.round(baseline.bpm)}/${Math.round(baseline.rmssd)}` : 'Pin Baseline'}
            </button>
            {baseline && (
              <button
                type="button"
                onClick={() => setBaseline(null)}
                className="p-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white"
                title="Clear Baseline"
              >
                <RotateCcw size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Continuous Ref-Stabilized Quadrant Compass */}
        <div
          className={`w-full h-56 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={30}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Polyvagal autonomic HR vs RMSSD quadrant compass"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Arousal (HR)"
            value={bpm > 0 ? Math.round(bpm) : '--'}
            unit="BPM"
            sublabel="Horizontal axis"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Vagal Safety (RMSSD)"
            value={rmssd.toFixed(1)}
            unit="ms"
            sublabel="Vertical axis"
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Branch Regime"
            value={poly.state}
            sublabel="Live quadrant"
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Autonomic Space (Berntson & Porges)"
          classicalBody="Maps heart rate (sympathetic + vagal withdrawal) against RMSSD (parasympathetic tone) across four regulatory quadrants. Co-activation of elevated HR with preserved RMSSD corresponds to engaged play/flow, whereas low HR paired with low RMSSD reflects dorsal conservation or fatigue."
          classicalFormula="Axes: X = HR (45–135 BPM)   |   Y = RMSSD (5–120 ms)"
          frontierTitle="Neuroception & Field Readiness"
          frontierBody="Ventral vagal dominance maintains an open, low-noise somatic baseline in which heart-brain afferent signaling supports intuitive perception and rapid emotional recovery."
          frontierCitation="Porges (2011) Polyvagal Theory & Berntson et al. (1991) Autonomic Space"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
