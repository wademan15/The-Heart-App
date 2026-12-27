import React from 'react';
import { AlertTriangle, Compass, Orbit, Volume2, VolumeX, Waves, Wind } from 'lucide-react';
import { ThreeStage, type ThreeSceneHandles } from '../../shared/ThreeStage';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import {
  KNEE_CM,
  PROBE_MAX_CM,
  PROBE_MIN_CM,
  REF_BPM,
  type DipoleFieldMetrics,
  type McgExplorerMode,
  type McgMotionMode,
  type McgSignalSourceState,
  type McgSqiGate
} from '../../../services/mcg_dipoleDsp';
import { CalmText } from '../../shared/CalmText';

const SUP: Record<string, string> = {
  '-': '⁻',
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹'
};
const sup = (n: number): string =>
  String(n)
    .split('')
    .map(c => SUP[c] ?? c)
    .join('');

export interface McgEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  explorerMode: McgExplorerMode;
  probeCm: number;
  probeIn: number;
  motion: McgMotionMode;
  showVectorLoop: boolean;
  pacerActive: boolean;
  hasOpenBreathPacer: boolean;
  effectiveAudioOn: boolean;
  masterMuted: boolean;
  audioNotice: string | null;
  effectiveCarrierAmpMv: number;
  effectiveRespRate: number;
  ecgLiveActive: boolean;
  dipole: DipoleFieldMetrics;
  signalSource: McgSignalSourceState;
  sqiGate: McgSqiGate;
  sourceBadge: { label: string; tone: string; dot: string };
  tiltStatusLabel: string | null;
  mutedTextCls: string;
  subtleTextCls: string;
  motionOptions: { value: McgMotionMode; label: string }[];
  draggingRef: React.MutableRefObject<boolean>;
  copy: {
    dipoleBtn: string;
    waveBtn: string;
    loopBtn: string;
    specDipole: string;
    specWave: string;
    traceTitle: string;
    chartTitle: string;
    chartHint: string;
    sqiText: string;
    labels: {
      field: string;
      who: string;
      third: string;
      earth: string;
    };
  };
  onSetExplorerMode: (m: McgExplorerMode) => void;
  onSetProbeCm: (cm: number) => void;
  onSetHoverCm: (cm: number | null) => void;
  onToggleVectorLoop: () => void;
  onOpenBreathPacer?: () => void;
  onSetMotion: (m: McgMotionMode) => void;
  onToggleAudio: () => void;
  onSpeakProbe: () => void;
  onChartPointerCm: (e: React.PointerEvent<HTMLDivElement>) => number;
  onInit3D: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
  onDrawTrace: (ctx: CanvasDrawContext) => void;
  onDrawChart: (ctx: CanvasDrawContext) => void;
}

export const McgEmpiricalBento: React.FC<McgEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  explorerMode,
  probeCm,
  probeIn,
  motion,
  showVectorLoop,
  pacerActive,
  hasOpenBreathPacer,
  effectiveAudioOn,
  masterMuted,
  audioNotice,
  effectiveCarrierAmpMv,
  effectiveRespRate,
  ecgLiveActive,
  dipole,
  signalSource,
  sqiGate,
  sourceBadge,
  tiltStatusLabel,
  mutedTextCls,
  subtleTextCls,
  motionOptions,
  draggingRef,
  copy,
  onSetExplorerMode,
  onSetProbeCm,
  onSetHoverCm,
  onToggleVectorLoop,
  onOpenBreathPacer,
  onSetMotion,
  onToggleAudio,
  onSpeakProbe,
  onChartPointerCm,
  onInit3D,
  onDrawTrace,
  onDrawChart
}) => {
  const { formatted: fmt, sensorReach, detectingHere, vsMeg, earthLog, phoneRatioLog } = dipole;

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-[11px] min-w-0 ${
          isDarkMode
            ? 'bg-slate-900/50 border-slate-800/80 text-slate-300'
            : 'bg-slate-50 border-slate-200 text-slate-700'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10px] font-mono font-medium shrink-0 ${sourceBadge.tone}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${sourceBadge.dot}`} aria-hidden="true" />
            {sourceBadge.label}
          </span>
          <span className={`text-[11px] leading-snug break-words ${mutedTextCls}`}>
            {explorerMode === 'WAVE_PHYSICS'
              ? 'Conceptual explorer: classical transverse EM (E ⊥ B) vs. exploratory Aharonov-Bohm potential (A, Φ).'
              : 'Derived 1/r³ Biot-Savart forward model scaled from ECG R-wave (not direct SQUID/OPM magnetocardiography).'}
          </span>
        </div>
        {tiltStatusLabel && explorerMode === 'MCG_DIPOLE' && (
          <span className={`text-[10px] font-mono shrink-0 ${isDarkMode ? 'text-cyan-400/90' : 'text-cyan-700'}`}>
            {tiltStatusLabel}
          </span>
        )}
      </div>

      {sqiGate.gated && (
        <div
          role="status"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
            isDarkMode
              ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
              : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <AlertTriangle size={13} className="shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
            <span className="leading-snug break-words">{copy.sqiText}</span>
          </span>
          <span className="font-mono text-[10px] shrink-0">
            {sqiGate.reason === 'HIGH_ARTIFACT' ? `${sqiGate.artifactPct}% artifacts` : 'Epoch gated'}
          </span>
        </div>
      )}

      {audioNotice && (
        <div
          role="status"
          className={`rounded-lg border px-3 py-1.5 text-[11px] ${
            isDarkMode
              ? 'bg-slate-900/90 border-amber-500/40 text-amber-300'
              : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          {audioNotice}
        </div>
      )}

      <ThreeStage
        onInit={onInit3D}
        cameraPosition={[0, 1.1, 4.9]}
        autoRotate={false}
        specLabel={explorerMode === 'MCG_DIPOLE' ? copy.specDipole : copy.specWave}
        heightClass="h-72"
        isMinimized={isHidden}
        isPowered={isPowered}
        controlsDock={
          explorerMode === 'MCG_DIPOLE' ? (
            <div className={`flex flex-col gap-1.5 text-[11px] font-mono min-w-0 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="whitespace-nowrap">
                  Probe: {probeCm} cm ({probeIn.toFixed(1)} in)
                </span>
                <input
                  type="range"
                  min={PROBE_MIN_CM}
                  max={PROBE_MAX_CM}
                  step={1}
                  value={probeCm}
                  onChange={e => onSetProbeCm(Number(e.target.value))}
                  className="w-28 sm:w-32 accent-cyan-500 cursor-pointer"
                  aria-label="Probe distance in centimetres"
                />
                <button
                  type="button"
                  onClick={() => onSetProbeCm(KNEE_CM)}
                  className={`px-2 py-0.5 rounded border whitespace-nowrap ${
                    isDarkMode
                      ? 'border-amber-500/40 text-amber-300 hover:bg-amber-500/15'
                      : 'border-amber-500/60 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  }`}
                >
                  4 in Knee (10 cm)
                </button>
                <button
                  type="button"
                  onClick={() => onSetProbeCm(46)}
                  className={`px-2 py-0.5 rounded border whitespace-nowrap ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:text-white'
                      : 'border-slate-300 bg-slate-100 text-slate-700 hover:text-slate-950'
                  }`}
                >
                  18 in (46 cm)
                </button>
              </div>
              <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                <span className={`inline-flex items-center gap-1 ${isDarkMode ? 'text-rose-300' : 'text-rose-700'}`}>
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" aria-hidden="true" />
                  chest wall 5 cm
                </span>
                <span className={`inline-flex items-center gap-1 ${isDarkMode ? 'text-amber-300' : 'text-amber-700'}`}>
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
                  knee 10 cm
                </span>
                {sensorReach
                  .filter(s => s.reachCm)
                  .map(s => (
                    <span key={s.key} className="inline-flex items-center gap-1" style={{ color: s.color }}>
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: s.color }}
                        aria-hidden="true"
                      />
                      {s.shortName} reach {Math.round(s.reachCm as number)} cm
                    </span>
                  ))}
              </div>
            </div>
          ) : (
            <span className={`text-[11px] font-mono leading-snug break-words ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              Cyan: E-field · Amber: B-field · Emerald: exterior Aharonov-Bohm vector potential A
            </span>
          )
        }
      />

      <ModuleActionStrip
        left={
          <>
            <ActionToggleButton
              active={explorerMode === 'MCG_DIPOLE'}
              onClick={() => onSetExplorerMode('MCG_DIPOLE')}
              icon={<Compass size={12} />}
              label={copy.dipoleBtn}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
            <ActionToggleButton
              active={explorerMode === 'WAVE_PHYSICS'}
              onClick={() => onSetExplorerMode('WAVE_PHYSICS')}
              icon={<Waves size={12} />}
              label={copy.waveBtn}
              accent="amber"
              isDarkMode={isDarkMode}
            />
            {explorerMode === 'MCG_DIPOLE' && (
              <ActionToggleButton
                active={showVectorLoop}
                onClick={onToggleVectorLoop}
                icon={<Orbit size={12} />}
                label={copy.loopBtn}
                accent="rose"
                isDarkMode={isDarkMode}
                title="1D ECG delay-embedding phase-space loop (illustrative model)"
              />
            )}
            {hasOpenBreathPacer && onOpenBreathPacer && (
              <ActionToggleButton
                active={pacerActive}
                onClick={onOpenBreathPacer}
                icon={<Wind size={12} />}
                label={pacerActive ? 'Breath Pacer On' : 'Open Pacer'}
                accent="emerald"
                isDarkMode={isDarkMode}
                title="Jump to the unified central Breath Pacer to observe respiratory cardiac dipole tilt"
              />
            )}
          </>
        }
        right={
          <>
            <ActionSegmentedControl
              options={motionOptions}
              value={motion}
              onChange={onSetMotion}
              accent="emerald"
              isDarkMode={isDarkMode}
              ariaLabel="Motion level"
            />
            <ActionToggleButton
              active={effectiveAudioOn}
              onClick={onToggleAudio}
              icon={effectiveAudioOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
              label={masterMuted ? 'Master Muted' : effectiveAudioOn ? 'Audio On' : 'Muted'}
              accent="cyan"
              isDarkMode={isDarkMode}
              title={
                masterMuted
                  ? 'Global AudioArbiter master mute is active'
                  : 'Opt-in proximity harmonic tone synced to AudioArbiter (off by default)'
              }
            />
            <ActionToggleButton
              onClick={onSpeakProbe}
              disabled={masterMuted}
              icon={<Volume2 size={12} />}
              label="Speak Probe"
              accent="violet"
              isDarkMode={isDarkMode}
              title={
                masterMuted
                  ? 'Unmute global audio to speak probe reading'
                  : 'Chime and speak the modeled field reading at this probe distance'
              }
            />
          </>
        }
      />

      {explorerMode === 'MCG_DIPOLE' && (
        <div
          className={`p-3 rounded-xl border min-w-0 ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono mb-1.5 min-w-0 ${mutedTextCls}`}>
            <span className="leading-snug break-words min-w-0">{copy.traceTitle}</span>
            <span className="shrink-0 tabular-nums">
              <CalmText>
                {`${signalSource.hasLiveBpm ? `${Math.round(signalSource.effectiveBpm)} BPM` : `${REF_BPM} BPM (ref)`}${
                  effectiveRespRate > 3 ? ` · ${effectiveRespRate.toFixed(1)} br/m` : ''
                }`}
              </CalmText>
            </span>
          </div>
          <div className="w-full h-16">
            <CanvasStage
              onDraw={onDrawTrace}
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel="ECG-derived Biot-Savart forward magnetocardiogram trace"
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 min-w-0">
        <MetricReadout
          label={copy.labels.field}
          value={fmt.value}
          unit={fmt.unit}
          sublabel={
            ecgLiveActive
              ? signalSource.isSimulated
                ? `Simulated ECG (${effectiveCarrierAmpMv.toFixed(2)} mV) · 1/r³`
                : `Live ECG (${effectiveCarrierAmpMv.toFixed(2)} mV) · 1/r³`
              : signalSource.mode === 'WARMING_UP'
                ? `Warming up ECG (${signalSource.warmupPct}%)`
                : signalSource.mode === 'HR_ONLY'
                  ? 'Typical 1.15 mV heart, not scaled to you'
                  : 'Reference 1.15 mV · 1/r³'
          }
          tooltip="Derived forward dipole field B(r) = B0 * (r0 / r)^3 scaled from ECG R-wave amplitude, not a direct magnetometer measurement."
          provenance="MODEL"
          accentColor={isDarkMode ? '#06b6d4' : '#0e7490'}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.labels.who}
          value={detectingHere.length ? detectingHere.map(s => s.shortName).join(' · ') : 'None'}
          sublabel={
            sensorReach[3].reachCm
              ? 'Phone can sense it'
              : `Phone needs ~10${sup(phoneRatioLog)}x more`
          }
          tooltip="Comparison of modeled peak B(r) against single-beat noise floors of shielded SQUID, OPM, fluxgate, and smartphone magnetometers."
          provenance="MODEL"
          accentColor={detectingHere.length ? (isDarkMode ? '#34d399' : '#047857') : undefined}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.labels.third}
          value={vsMeg >= 10 ? `${Math.round(vsMeg)}x` : `${vsMeg.toFixed(1)}x`}
          sublabel="Ref ~75 fT cortical MEG"
          tooltip="Ratio of modeled cardiac field at probe distance to typical ~75 fT cortical magnetoencephalography (MEG) amplitude."
          provenance="MODEL"
          accentColor={vsMeg >= 1 ? (isDarkMode ? '#f59e0b' : '#b45309') : undefined}
          isDarkMode={isDarkMode}
        />
        <MetricReadout
          label={copy.labels.earth}
          value={`10${sup(earthLog)}`}
          unit="x"
          sublabel="Geomagnetic ref ~50 uT"
          tooltip="Order-of-magnitude ratio of Earth's ~50 uT geomagnetic field to the modeled cardiac dipole field at this distance."
          provenance="MODEL"
          isDarkMode={isDarkMode}
        />
      </div>

      <div
        className={`p-3.5 rounded-xl border min-w-0 ${
          isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono mb-2 min-w-0 ${mutedTextCls}`}>
          <span className="leading-snug break-words min-w-0">{copy.chartTitle}</span>
          <span className={`shrink-0 ${subtleTextCls}`}>{copy.chartHint}</span>
        </div>
        <div
          className="w-full h-48 cursor-crosshair touch-none select-none"
          onPointerDown={e => {
            draggingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            onSetProbeCm(onChartPointerCm(e));
          }}
          onPointerMove={e => {
            const cm = onChartPointerCm(e);
            if (draggingRef.current) onSetProbeCm(cm);
            else onSetHoverCm(cm);
          }}
          onPointerUp={e => {
            draggingRef.current = false;
            e.currentTarget.releasePointerCapture(e.pointerId);
          }}
          onPointerLeave={() => onSetHoverCm(null)}
        >
          <CanvasStage
            onDraw={onDrawChart}
            maxFps={60}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel="Log-log cardiac magnetic field attenuation chart with sensor detection floors and Bentov boundary curve"
          />
        </div>
      </div>

      <DualLensPanel
        moduleId="mcg_dipole"
        laymanTitle="The Invisible Magnetic Bubble Around Your Heart"
        laymanBody="Every heartbeat is an electrical pulse, and electricity in motion creates a tiny magnetic field. This explorer estimates that field from your ECG signal: it is strongest right at your chest and fades fast — double the distance and it drops to one-eighth. Chest straps measure electricity, not magnetism directly, and real cardiac magnetism is so faint that only shielded lab magnetometers can detect it; a phone compass cannot."
        laymanTakeaway="Intuitive cue: Drag the distance probe outward and watch the sensor list shrink. Within a hand's width, the modeled field is already a tiny fraction of what it is at the chest wall."
        classicalTitle="Quantitative Magnetocardiography (MCG) & Maxwell Wave Physics"
        classicalBody="Myocardial ionic currents (Na+/K+/Ca2+) generate a quasi-static magnetic dipole peaking near ~50 pT at the anterior chest wall during the R-wave — roughly 100 to 1,000x cortical MEG (~50-100 fT) and ~10^6x weaker than Earth's ~50 uT geomagnetic field, decaying as 1/r^3. Because a wearable strap records single-lead ECG rather than direct magnetometry, this module computes a Biot-Savart forward dipole model scaled from live R-wave amplitude and modulated by respiratory cardiac-axis tilt. Shielded SQUIDs and OPMs resolve cardiac MCG out to tens of centimetres; fluxgates require averaging and phone magnetometers cannot detect it. Radiating EM waves are strictly transverse (E perp B)."
        classicalFormula="B(r) ≈ B₀ · (r₀ / r)³ · r_max = r₀ · (B₀ / B_floor)^(1/3) · B = ∇×A"
        frontierTitle="Vector/Scalar Potentials (A, Φ) & Exploratory Bentov Boundary Profile"
        frontierBody="Non-mainstream 'scalar wave' claims lack peer-reviewed detection of propagating longitudinal vacuum EM waves. Standard quantum electrodynamics confirms physical phase shifts from the curl-free vector potential A and scalar potential Φ (Aharonov-Bohm effect). Bentov (1977, Fig. 19) charted an exploratory near-field capacitive knee near 4 inches (10 cm), tapering past 18 inches. That reference curve is overlaid here against the derived 1/r³ magnetic dipole model strictly for conceptual comparison."
        frontierCitation="Palantzas & Anagnostouli (2026) · Burleson & Schwartz (2005) · Bentov (1977) Fig. 19 · Zohuri (2025)"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
