import React, { useEffect, useRef, useState } from 'react';
import { ScanEye, Bookmark, Pause, Play, X } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionRangeControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

interface FragmentationLensModuleProps {
  id: string;
  index: number;
  pas: number; // Percentage of Alternation Segments (0-100%)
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

type SignalMode = 'RAW' | 'SMOOTH';

export const FragmentationLensModule: React.FC<FragmentationLensModuleProps> = ({
  id,
  index,
  pas,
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
  const [signalMode, setSignalMode] = useState<SignalMode>('RAW');
  const [alertGate, setAlertGate] = useState<number>(40);
  const [baselinePas, setBaselinePas] = useState<number | null>(null);
  const [frozenPas, setFrozenPas] = useState<number | null>(null);
  const emaRef = useRef<number>(Math.max(0, Math.min(100, pas || 0)));

  const rawPas = Math.max(0, Math.min(100, pas || 0));
  useEffect(() => {
    emaRef.current = emaRef.current * 0.82 + rawPas * 0.18;
  }, [rawPas]);

  const livePas = signalMode === 'SMOOTH' ? emaRef.current : rawPas;
  const safePas = frozenPas !== null ? frozenPas : livePas;
  const continuity = Math.max(0, 100 - safePas);

  const status =
    safePas < alertGate * 0.62
      ? { label: 'Smooth Fluid Modulation', color: '#2dd4bf' }
      : safePas < alertGate
        ? { label: 'Mild Alternation', color: '#fbbf24' }
        : { label: 'High Beat Fragmentation', color: '#f43f5e' };

  const drawRef = useRef({ safePas, alertGate, status, isFrozen: frozenPas !== null, isDarkMode });
  drawRef.current = { safePas, alertGate, status, isFrozen: frozenPas !== null, isDarkMode };

  const handleDraw = ({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const { safePas: p, alertGate: gate, status: st, isFrozen: frz, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const baseR = Math.min(width, height) * 0.34;
    const frac = p / 100;
    const t = frz ? 0 : elapsed;

    // Subtle concentric optical calibration rings
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 1;
    [0.55, 1.0, 1.25].forEach(scale => {
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * scale, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Gate threshold indicator arc around outer calibration ring
    const gateRad = (gate / 100) * Math.PI * 2;
    ctx.save();
    ctx.strokeStyle = dark ? 'rgba(244, 63, 94, 0.35)' : 'rgba(225, 29, 72, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 1.25, -Math.PI / 2, -Math.PI / 2 + gateRad);
    ctx.stroke();
    ctx.restore();

    // Deterministic segmented optical ring — unbroken when PAS is low, fractured into alternating shards as PAS rises
    const segments = 36;
    const gapFraction = frac * 0.42;
    const radialJitter = frac * 14;
    const spin = t * (0.2 + frac * 0.5);

    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2 + spin;
      const step = (Math.PI * 2) / segments;
      const a1 = a0 + step * (1 - gapFraction);

      // Deterministic alternating radial offset (+ / - like Costa alternation segments)
      const dir = i % 2 === 0 ? 1 : -1;
      const r = baseR + dir * radialJitter * (0.65 + 0.35 * Math.sin(i * 1.7 + t * 1.5));

      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a1);
      ctx.strokeStyle = i % 2 === 0 ? st.color : dark ? 'rgba(148, 163, 184, 0.65)' : 'rgba(71, 85, 105, 0.65)';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Center continuity readout
    ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${(100 - p).toFixed(0)}%`, cx, cy + 4);
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.fillText(frz ? 'FROZEN' : 'CONTINUITY', cx, cy + 18);
    ctx.textAlign = 'left';
  };

  const deltaPas = baselinePas !== null ? safePas - baselinePas : null;
  const coachingCue =
    deltaPas !== null
      ? `PAS is ${deltaPas >= 0 ? '+' : ''}${deltaPas.toFixed(1)}% from your ${baselinePas!.toFixed(0)}% baseline — ${deltaPas <= -4 ? 'smoother multi-beat arcs show cleaner vagal continuity.' : deltaPas >= 4 ? 'higher beat-to-beat alternation points to jitter or strap motion.' : 'continuity is steady relative to baseline.'}`
      : safePas < alertGate * 0.62
        ? `Fluid respiratory continuity (${continuity.toFixed(0)}%) — beat-to-beat inflections follow smooth vagal arcs rather than erratic alternation.`
        : safePas < alertGate
          ? `Mild beat alternation (PAS ${safePas.toFixed(0)}%) below your ${alertGate}% gate — steady chest stillness helps separate true vagal HRV from noise.`
          : `PAS (${safePas.toFixed(0)}%) crossed your ${alertGate}% alert gate — check strap contact or posture for erratic +/− beat alternation.`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Heart Rate Fragmentation Lens"
      subtitle={`Costa PAS Alternation · ${status.label}${frozenPas !== null ? ' · Frozen' : ''}`}
      icon={<ScanEye className="w-4 h-4 text-teal-400" />}
      headerContent={
        <HeaderStatusReadout
          label="PAS"
          value={safePas.toFixed(0)}
          unit="%"
          accentColor={status.color}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix="Continuity"
      coachingAccentColor={status.color}
      haloAccentHex={status.color}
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
            <ActionSegmentedControl<SignalMode>
              ariaLabel="Fragmentation smoothing mode"
              options={[
                { value: 'RAW', label: 'Raw PAS' },
                { value: 'SMOOTH', label: 'Smoothed' }
              ]}
              value={signalMode}
              onChange={setSignalMode}
              accent="emerald"
              isDarkMode={isDarkMode}
            />
          }
          right={
            <>
              <ActionRangeControl
                label="Gate"
                value={alertGate}
                min={20}
                max={60}
                step={5}
                valueLabel={`${alertGate}%`}
                onChange={setAlertGate}
                accent="rose"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={baselinePas !== null}
                onClick={() => setBaselinePas(prev => (prev !== null ? null : safePas))}
                icon={baselinePas !== null ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={baselinePas !== null ? 'Clear Ref' : 'Anchor'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={frozenPas !== null}
                onClick={() => setFrozenPas(prev => (prev !== null ? null : livePas))}
                icon={frozenPas !== null ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozenPas !== null ? 'Resume' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div
          className={`w-full h-48 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode={frozenPas !== null ? 'ondemand' : 'continuous'}
            maxFps={30}
            redrawKey={`${safePas.toFixed(1)}-${alertGate}-${frozenPas !== null}-${isDarkMode}`}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Heart rate fragmentation optical continuity ring"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="PAS Fragmentation"
            value={safePas.toFixed(1)}
            unit="%"
            sublabel={deltaPas !== null ? `Δ ${deltaPas >= 0 ? '+' : ''}${deltaPas.toFixed(1)}% vs ref` : '≥4 alternating inflections'}
            accentColor={status.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Fluent Continuity"
            value={continuity.toFixed(1)}
            unit="%"
            sublabel="Smooth respiratory arcs"
            accentColor="#2dd4bf"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Rhythm Quality"
            value={safePas < alertGate * 0.62 ? 'FLUID' : safePas < alertGate ? 'MIXED' : 'CHOPPY'}
            sublabel={`Alert gate ${alertGate}%`}
            accentColor={status.color}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Costa Heart Rate Fragmentation (HRF)"
          classicalBody="Distinguishes true high-frequency vagal HRV (smooth multi-beat respiratory waves) from non-vagal 'erratic' beat-to-beat alternation (+/−/+/−). High RMSSD paired with high PAS signals fragmented sinoatrial jitter or ectopic/sensor artifacts rather than healthy vagal tone."
          classicalFormula="PAS = % of ΔRR intervals inside alternation segments of length ≥ 4"
          frontierTitle="Coherent Wavefront Continuity"
          frontierBody="Fluent beat-to-beat continuity preserves clean phase propagation along the cardiac cycle, preventing destructive high-frequency jitter from fracturing lower-frequency cardiorespiratory coherence."
          frontierCitation="Costa, Davis & Goldberger (2017) Frontiers in Physiology — Heart Rate Fragmentation"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};

