import React, { useState, useMemo } from 'react';
import { Activity, Radio, Hash, Database, Scale, Sigma, Layers, Infinity, Wifi, Zap, Globe, FlaskConical, Waves, Disc, Brain, Triangle, Gauge, TrendingUp, Eye, Search, Music, Orbit, Move, Compass, Ruler, ChevronDown, ZapOff, Wind, Cpu, Microscope, ShieldCheck, HeartPulse, Sparkles, MessageSquare, Network, Mic2, ArrowRightLeft, Unplug, Droplet, Thermometer, RotateCw, AlertTriangle, X, GraduationCap, Calculator, Info } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { DiagnosticsMetrics, TuningSystem } from '../../types';
import { DiagnosticsSpectrogram } from '../DiagnosticsSpectrogram';
import { definitions } from '../../data/glossary';

interface Props {
  metrics: DiagnosticsMetrics;
  visualizerData?: any[]; 
  onSetTuningSystem?: (system: TuningSystem) => void;
  mode: any;
  theme: any;
  isDarkMode: boolean;
  id: string; index: number; isMinimized: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

export const DiagnosticsModule: React.FC<Props> = ({
  metrics, visualizerData = [], onSetTuningSystem, mode, theme, isDarkMode,
  id, index, isMinimized, onToggleMinimize, onDragStart, onDragOver, onDrop, onOpenInfo, onTogglePower, isPowered
}) => {
  const [isBioMusicMenuOpen, setIsBioMusicMenuOpen] = useState(false);
  const [selectedMetricId, setSelectedMetricId] = useState<string | null>(null);

  // LOOKUP DEFINITION
  const activeDefinition = useMemo(() => {
      if (!selectedMetricId) return null;
      for (const cat of definitions) {
          const found = cat.metrics.find(m => m.id === selectedMetricId);
          if (found) return { ...found, category: cat.category };
      }
      return null;
  }, [selectedMetricId]);

  const renderRow = (metricId: string, label: string, value: number | undefined | null | string, unit: string, description: string, decimals: number = 0) => {
    let displayValue: string | number = '--';
    if (typeof value === 'number') { displayValue = isNaN(value) ? 0 : value.toFixed(decimals); } 
    else if (typeof value === 'string') { displayValue = value; }

    // Check if we have a definition for this ID to show interactive affordance
    const hasDef = definitions.some(cat => cat.metrics.some(m => m.id === metricId));

    return (
      <div 
        onClick={() => hasDef && setSelectedMetricId(metricId)}
        className={`flex justify-between items-center py-2 border-b border-slate-500/10 last:border-0 hover:bg-slate-500/10 px-2 rounded transition-all group ${hasDef ? 'cursor-pointer active:scale-[0.98]' : 'cursor-default'}`}
      >
        <div className="flex flex-col">
          <div className="flex items-center gap-1.5">
              <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted} group-hover:${mode.text} transition-colors`}>{label}</span>
              {hasDef && <Info size={8} className="opacity-0 group-hover:opacity-50 transition-opacity text-blue-400" />}
          </div>
          <span className="text-[7px] text-slate-500 opacity-60 group-hover:opacity-100 transition-opacity delay-75 font-medium">{description}</span>
        </div>
        <div className="flex items-baseline gap-1">
          <span className={`text-xs font-mono font-bold ${mode.text} text-right group-hover:text-blue-400 transition-colors`}>{displayValue}</span>
          <span className="text-[8px] text-slate-500">{unit}</span>
        </div>
      </div>
    );
  };

  const formatTuningName = (s: string) => s ? s.replace(/_/g, ' ').replace('12 TET', '12-TET').replace('19 EDO', '19-EDO') : '--';
  const handleTuningChange = (system: TuningSystem) => { if (onSetTuningSystem) onSetTuningSystem(system); setIsBioMusicMenuOpen(false); };

  // --- OVERLAY COMPONENT ---
  const MetricOverlay = ({ def, onClose }: { def: any, onClose: () => void }) => {
      if (!def) return null;
      return (
          <div className="absolute inset-0 z-50 bg-slate-950/95 backdrop-blur-xl flex flex-col p-6 animate-in fade-in zoom-in-95 duration-200 overflow-hidden">
              <button 
                  onClick={(e) => { e.stopPropagation(); onClose(); }}
                  className="absolute top-4 right-4 p-2 rounded-full hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
              >
                  <X size={18} />
              </button>
              
              <div className="flex-1 flex flex-col gap-6 overflow-y-auto pr-2">
                  {/* HEADER */}
                  <div>
                      <span className="text-[9px] font-bold uppercase tracking-widest text-blue-400 mb-2 block">{def.category}</span>
                      <h3 className="text-2xl font-bold text-white mb-1">{def.name}</h3>
                      <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-white/10 text-[9px] font-mono text-slate-300">{def.module}</span>
                          <span className="px-2 py-0.5 rounded bg-blue-500/10 text-[9px] font-mono text-blue-400 border border-blue-500/20">{def.id}</span>
                      </div>
                  </div>

                  {/* EQUATION CARD */}
                  <div className="p-4 bg-black/40 rounded-xl border border-white/10 font-mono text-center relative overflow-hidden">
                      <div className="absolute top-2 left-2 text-[8px] font-bold text-slate-600 uppercase flex items-center gap-1">
                          <Calculator size={10} /> Physics
                      </div>
                      <span className="text-lg text-blue-300 relative z-10">{def.eq}</span>
                      <div className="absolute inset-0 bg-blue-500/5 pointer-events-none" />
                  </div>

                  {/* LAYMAN */}
                  <div className="space-y-2">
                      <div className="flex items-center gap-2 text-slate-400">
                          <Activity size={14} />
                          <span className="text-[10px] font-bold uppercase tracking-widest">Concept</span>
                      </div>
                      <p className="text-sm font-medium text-slate-200 leading-relaxed">{def.b}</p>
                  </div>

                  {/* MECHANISM */}
                  <div className="space-y-2">
                      <div className="flex items-center gap-2 text-slate-400">
                          <GraduationCap size={14} />
                          <span className="text-[10px] font-bold uppercase tracking-widest">Mechanism</span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed bg-white/5 p-3 rounded-lg border border-white/5">
                          {def.i}
                      </p>
                  </div>

                  {/* ACTION */}
                  <div className="mt-auto pt-4 border-t border-white/10">
                      <div className="flex items-center gap-2 text-emerald-400 mb-2">
                          <Zap size={14} />
                          <span className="text-[10px] font-bold uppercase tracking-widest">Clinical Insight</span>
                      </div>
                      <p className="text-xs text-emerald-200 leading-relaxed">
                          {def.a}
                      </p>
                  </div>
              </div>
          </div>
      );
  };

  return (
    <ModuleWrapper
      id={id} index={index} title="Data Stream Diagnostics" isMinimized={isMinimized}
      onToggleMinimize={onToggleMinimize} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop}
      onOpenInfo={onOpenInfo} onTogglePower={onTogglePower} isPowered={isPowered} mode={mode}
      headerContent={
        <div className="flex items-center gap-2 text-[8px] font-bold uppercase tracking-widest text-emerald-400">
           <Database size={10} /> <span>LIVE</span>
        </div>
      }
    >
      <div className="relative">
          
          {/* THE HOLOGRAPHIC OVERLAY (Phase 4 Integration) */}
          {activeDefinition && (
              <MetricOverlay def={activeDefinition} onClose={() => setSelectedMetricId(null)} />
          )}

          <div className="flex justify-between items-center mb-6">
            <div className="flex items-center gap-3">
              <Database className="text-emerald-400" size={18} />
              <div className="flex flex-col">
                <span className={`text-[10px] ${mode.subtext} uppercase tracking-[0.2em] font-black`}>Data Stream Diagnostics</span>
                <span className={`text-[8px] ${mode.muted} uppercase tracking-wider`}>Interactive Telemetry</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">

            {/* HEMODYNAMICS & VASCULAR */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Droplet size={12} className="text-red-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Hemodynamics</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("bp_est", "Est. Systolic", metrics?.hemo?.estSys, "mmHg", "Peak Pressure (Cuffless)", 0)}
                    {renderRow("bp_est", "Est. Diastolic", metrics?.hemo?.estDia, "mmHg", "Resting Pressure", 0)}
                    {renderRow("stiffness", "Art. Stiffness", metrics?.hemo?.stiffnessIndex, "m/s", "Vessel Wall Rigidity", 1)}
                    {renderRow("pat", "Pulse Arrival", metrics?.hemo?.patMs, "ms", "ECG-PPG Transit Time", 0)}
                    {renderRow("sqi_ppg", "Optic Quality", metrics?.hemo?.ppgSignalQuality, "%", "PPG Signal-to-Noise", 0)}
                </div>
            </div>

            {/* ELECTRICAL INSTABILITY */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <AlertTriangle size={12} className="text-yellow-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Electrical Stability</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("twa_volts", "T-Wave Alt.", metrics?.twa?.alternansVolts, "µV", "Repolarization Jitter", 1)}
                    {renderRow("twa_risk", "TWA Risk", metrics?.twa?.riskScore, "%", "Arrhythmia Probability", 0)}
                    {renderRow("beat_parity", "Beat Parity", metrics?.twa?.beatParity, "", "AB-AB Pattern Lock", 0)}
                </div>
            </div>

            {/* METABOLIC HYSTERESIS */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <RotateCw size={12} className="text-purple-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Metabolic Recovery</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("hysteresis", "Hysteresis Area", metrics?.hysteresisArea, "u²", "Recovery Debt Load", 0)}
                    {renderRow("elasticity", "Elasticity", metrics?.recoveryElasticity, "x", "Bounce-Back Rate", 2)}
                    {renderRow("lissajous", "Lissajous Lock", metrics?.lissajousLock, "%", "Phase Circularity", 0)}
                </div>
            </div>

            {/* CAUSALITY & DIRECTIONALITY (The Driver) */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <ArrowRightLeft size={12} className="text-teal-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Causality & Driver</span>
                </div>
                <div className="space-y-0.5">
                    <div className={`flex justify-between items-center py-2 border-b border-slate-500/10 last:border-0 px-2 rounded transition-colors`}>
                        <div className="flex flex-col">
                            <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>Direction</span>
                        </div>
                        <div className="flex items-baseline gap-1">
                            <span className={`text-xs font-bold ${metrics?.causality?.direction === 'TOP_DOWN' ? 'text-teal-400' : metrics?.causality?.direction === 'BOTTOM_UP' ? 'text-red-400' : 'text-slate-500'}`}>
                                {metrics?.causality?.direction === 'TOP_DOWN' ? 'BREATH → HEART' : metrics?.causality?.direction === 'BOTTOM_UP' ? 'HEART → BREATH' : 'BALANCED'}
                            </span>
                        </div>
                    </div>
                    {renderRow("transfer_entropy", "Transfer Entropy", metrics?.causality?.transferEntropy, "bits", "Information Flow", 3)}
                    {renderRow("phase_slope", "Phase Slope", metrics?.causality?.phaseSlopeIndex, "psi", "Causal Strength", 2)}
                    {renderRow("correntropy", "Correntropy", metrics?.correntropy, "K", "Non-Linear Sync", 3)}
                </div>
            </div>

            {/* SYMBOLIC DYNAMICS (Language of Heart) */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <MessageSquare size={12} className="text-pink-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Symbolic Dynamics</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("zeroV", "0V (Monotonic)", metrics?.symbolic?.zeroV, "%", "Rigid Patterns (Sympathetic)", 1)}
                    {renderRow("oneV", "1V (Shift)", metrics?.symbolic?.oneV, "%", "Single Variations", 1)}
                    {renderRow("twoV", "2V (Alternating)", metrics?.symbolic?.twoV, "%", "Complex Patterns (Vagal)", 1)}
                    {renderRow("lzc", "Lempel-Ziv", metrics?.symbolic?.lzc, "bits", "Algorithmic Complexity", 2)}
                    {renderRow("forbidden", "Forbidden Words", metrics?.symbolic?.forbiddenWords, "#", "The Glitch Count", 0)}
                </div>
            </div>

            {/* GRAPH THEORY & TOPOLOGY */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Network size={12} className="text-indigo-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Network Topology</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("visibility", "Visibility Dens.", metrics?.topology?.visibilityGraphDensity, "den", "Graph Connectivity", 2)}
                    {renderRow("assortativity", "Assortativity", metrics?.topology?.assortativity, "r", "Hub Connections", 2)}
                    {renderRow("rich_club", "Rich Club", metrics?.topology?.richClub, "ϕ", "Elite Node Linking", 2)}
                </div>
            </div>

            {/* BREATH MECHANICS */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Wind size={12} className="text-cyan-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Breath Mechanics</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("rsa_amp", "RSA Amplitude", metrics?.breathMech?.rsaAmplitude, "bpm", "Peak-to-Trough Delta", 0)}
                    {renderRow("rsa_gain", "RSA Gain", metrics?.breathMech?.rsaGain, "x", "Mechanical Efficiency", 2)}
                    {renderRow("rsa_lag", "RSA Phase Lag", metrics?.breathMech?.rsaPhaseLag, "°", "Delay vs Breath", 0)}
                    {renderRow("vel_ratio", "Vel. Ratio", metrics?.breathMech?.velocityRatio, "I:E", "Inhale vs Exhale Power", 2)}
                </div>
            </div>

            {/* PSYCHO-ACOUSTICS */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Mic2 size={12} className="text-emerald-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Psycho-Acoustics</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("formant", "Formant Tuning", metrics?.voice?.formantTuning, "%", "Vocal Resonance Align", 0)}
                    {renderRow("jitter_voice", "Jitter", metrics?.voice?.jitter, "%", "Pitch Stability", 2)}
                    {renderRow("shimmer", "Shimmer", metrics?.voice?.shimmer, "%", "Volume Stability", 2)}
                    {renderRow("hnr", "HNR", metrics?.voice?.hnr, "dB", "Harmonics-to-Noise", 1)}
                </div>
            </div>
            
            {/* THE BLACK MAGIC SUITE (PRSA & CPC) */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <ShieldCheck size={12} className="text-emerald-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Phase-Rectified Signal (PRSA)</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("dc", "Decel Capacity", metrics?.decelerationCapacity, "ms", "Vagal Protection Index", 2)}
                    {renderRow("ac", "Accel Capacity", metrics?.accelerationCapacity, "ms", "Sympathetic Recruitment", 2)}
                    {renderRow("turb_onset", "Turbulence Onset", metrics?.turbulenceOnset, "%", "PVC Response (Simulated)", 2)}
                    {renderRow("turb_slope", "Turbulence Slope", metrics?.turbulenceSlope, "ms", "Baroreflex Gain (Simulated)", 2)}
                    {renderRow("cpc", "CPC Coherence", metrics?.cpcCoherence, "%", "RSA-EDR Coupling", 1)}
                </div>
            </div>

            {/* NEURAL NET FEATURES (ML) */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Cpu size={12} className="text-pink-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Deep Learning Features</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("zcr", "ZCR (ACC)", metrics?.mlFeatures?.zcrAcc, "hz", "Motion Frequency", 2)}
                    {renderRow("kurtosis", "Kurtosis (ECG)", metrics?.mlFeatures?.kurtosisEcg, "k", "Signal Spikiness", 1)}
                    {renderRow("skewness", "Skewness (ACC)", metrics?.mlFeatures?.skewAcc, "", "Impact Asymmetry", 2)}
                    {renderRow("jerk", "Jerk (ACC)", metrics?.mlFeatures?.jerkMetric, "g/s", "Smoothness Index", 1)}
                </div>
            </div>

            {/* WAVELET ANALYSIS */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Waves size={12} className="text-cyan-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Wavelet Transform (Db4)</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("d4_energy", "D4 Energy", metrics?.wavelet?.d4Energy, "uV²", "QRS Band (8-16Hz)", 0)}
                    {renderRow("d3_energy", "D3 Energy", metrics?.wavelet?.d3Energy, "uV²", "Mid Band (16-32Hz)", 0)}
                    {renderRow("a4_energy", "A4 Energy", metrics?.wavelet?.a4Energy, "uV²", "Baseline (0-8Hz)", 0)}
                    {renderRow("pvc_index", "PVC Prob", metrics?.wavelet?.pvcIndex, "%", "Ectopic Probability", 1)}
                </div>
            </div>

            {/* COGNITIVE LOAD */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Brain size={12} className="text-purple-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Cognitive & Neural</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("capacitance", "Capacitance", metrics?.cognitive?.capacitance, "%", "Neural Reserve", 0)}
                    {renderRow("cog_state", "State", metrics?.cognitive?.state, "", "Mental Focus", 0)}
                    {renderRow("lms_noise", "Noise Red.", metrics?.lmsNoiseReductionDb, "dB", "LMS Adaptive Filter", 1)}
                </div>
            </div>

            {/* SIGNAL PROCESSING ENGINE (SPECTROGRAM) */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg} col-span-1 md:col-span-2 lg:col-span-3`}>
                <div className="flex justify-between items-center mb-3 pb-2 border-b border-slate-500/20">
                    <div className="flex items-center gap-2">
                        <Search size={14} className="text-pink-400" />
                        <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Time-Frequency Analysis (Spectrogram)</span>
                    </div>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {/* Text Specs */}
                    <div className="space-y-0.5 lg:col-span-1">
                        {renderRow("algo", "Algorithm", metrics?.fftAlgorithm, "", "Transform Method", 0)}
                        {renderRow("window", "Windowing", metrics?.fftWindow, "", "Leakage Mitigation", 0)}
                        {renderRow("detrend", "Detrend", metrics?.fftDetrend, "", "Stationarity Enforcer", 0)}
                        {renderRow("interp", "Interpolation", metrics?.fftInterpolation, "", "Time-Series Uniformity", 0)}
                        {renderRow("sqi", "SQI", metrics?.signalQualityIndex, "%", "Signal Quality Index", 1)}
                        <div className="mt-4 p-3 bg-black/20 rounded border border-slate-500/10">
                            <p className="text-[9px] text-slate-400 leading-relaxed italic">
                                "Standard FFT assumes signal stationarity. The heart is non-stationary. This Spectrogram (right) provides Time-Localized frequency data, mimicking a Wavelet Transform to reveal 'When' coherence occurs."
                            </p>
                        </div>
                    </div>
                    {/* VISUALIZER: SPECTROGRAM */}
                    <div className="lg:col-span-2 h-32 relative rounded-lg overflow-hidden border border-slate-500/20">
                        <DiagnosticsSpectrogram data={visualizerData} isDarkMode={isDarkMode} />
                        <div className="absolute top-1 right-1 text-[8px] font-mono text-white/30">t →</div>
                    </div>
                </div>
            </div>

            {/* --- CARDIAC MORPHOLOGY --- */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Activity size={12} className="text-red-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Cardiac Morphology</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("qtc", "QTc (Bazett)", metrics?.qtc, "ms", "Corrected Repolarization", 0)}
                    {renderRow("qrs", "QRS Duration", metrics?.qrsDuration, "ms", "Ventricular Depolarization", 0)}
                    {renderRow("ecg_gain", "Voltage Peak", metrics?.ecgGain, "mV", "R-Wave Amplitude", 2)}
                    {renderRow("pat", "PTT (Proxy)", metrics?.pulseTransitTime, "ms", "Pulse Transit Time Estimate", 0)}
                    {renderRow("status", "Status", metrics?.qtc > 450 ? 'PROLONGED' : 'NORMAL', "", "Safety Check", 0)}
                </div>
            </div>

            {/* --- KINEMATIC BIOMECHANICS --- */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Move size={12} className="text-orange-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Biomechanics (ACC)</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("vert_osc", "Vert. Oscillation", metrics?.verticalOscillation, "cm", "Bounce (Double Int.)", 1)}
                    {renderRow("harmonic_ratio", "Harmonic Ratio", metrics?.gait?.harmonicRatio, "", "Gait Smoothness", 2)}
                    {renderRow("micro_tremor", "Micro-Tremor", metrics?.microTremor, "g", "Somatic Noise", 4)}
                    {renderRow("sway_freq", "Spinal Sway", metrics?.swayFreq, "Hz", "Lateral Rhythm", 2)}
                </div>
            </div>

            {/* --- RAW KINEMATICS (3-AXIS) --- */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Move size={12} className="text-blue-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Raw Kinematics (3-Axis)</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("acc_x", "Axis X (Lateral)", metrics?.accX, "g", "Breathing/Tilt", 3)}
                    {renderRow("acc_y", "Axis Y (Vertical)", metrics?.accY, "g", "Spinal Sway/Gravity", 3)}
                    {renderRow("acc_z", "Axis Z (Depth)", metrics?.accZ, "g", "Pre-Ejection Recoil", 3)}
                    {renderRow("acc_total", "Total Vector", metrics?.accTotalPower, "g", "Combined Magnitude", 3)}
                </div>
            </div>

            {/* THE SPARK & THE THUD */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Zap size={12} className="text-yellow-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Sympathetic Drive (PEP)</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("pep", "PEP Latency", metrics?.pepLatency, "ms", "R-Peak to Mechanical Recoil", 0)}
                    {renderRow("pep_status", "Status", metrics?.pepLatency < 50 ? 'ADRENALINE' : 'RELAXED', "", "Tone Estimate", 0)}
                </div>
            </div>

            {/* THE THORACIC TIDE */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Wind size={12} className="text-cyan-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Mech. Respiration</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("mech_resp", "Chest Rate", metrics?.mechRespRate, "bpm", "From Tilt/Expansion", 1)}
                    {renderRow("rsa_delta", "RSA Delta", Math.abs(metrics?.mechRespRate - metrics?.respRate), "bpm", "Elec/Mech Divergence", 1)}
                    {renderRow("insp_cycle", "Inhale Ratio", metrics?.inspiratoryDutyCycle * 100, "%", "Inspiratory Duty Cycle", 0)}
                </div>
            </div>

            {/* THE VECTOR OF ALIGNMENT */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Compass size={12} className="text-slate-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Postural Alignment</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("posture_angle", "Z-Tilt", metrics?.postureAngle, "deg", "Vertical Deviation", 1)}
                    {renderRow("posture_zone", "Zone", Math.abs(metrics?.postureAngle) < 15 ? "UPRIGHT" : "SLUMPED", "", "Diaphragm Compression", 0)}
                </div>
            </div>

            {/* ECG Telemetry */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <TrendingUp size={12} className="text-emerald-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>ECG Signal Telemetry</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("source", "Source", metrics?.ecgSource, "", "Hardware Identifier", 0)}
                    {renderRow("protocol", "Protocol", metrics?.ecgProtocol, "", "Transmission Layer", 0)}
                    {renderRow("sampling", "Sampling", metrics?.ecgSampleRate, "Hz", "Data Resolution", 0)}
                    {renderRow("peak_amp", "Peak Amp", metrics?.ecgGain, "mV", "Signal Strength", 2)}
                    {renderRow("artifacts", "Artifacts", metrics?.readinessArtifacts, "%", "Noise Contamination", 1)}
                </div>
            </div>

            {/* Time Domain */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Activity size={12} className="text-blue-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Time Domain</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("sdnn", "SDNN", metrics?.sdnn, "ms", "Overall Variability", 0)}
                    {renderRow("rmssd", "RMSSD", metrics?.rmssd, "ms", "Vagal Tone (Short-term)", 0)}
                    {renderRow("cv", "CV", metrics?.cv, "%", "Coeff. of Variation", 1)}
                    {renderRow("rr_range", "RR Range", metrics?.rrRange, "ms", "Max - Min Interval", 0)}
                    {renderRow("pnn50", "pNN50", metrics?.pnn50, "%", ">50ms Jumps", 1)}
                    {renderRow("mean_rr", "Mean RR", metrics?.meanRr, "ms", "Avg Interval", 0)}
                    {renderRow("mean_hr", "Mean HR", metrics?.meanHr, "bpm", "Avg Heart Rate", 0)}
                </div>
            </div>

            {/* Frequency Domain */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Radio size={12} className="text-purple-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Frequency Domain</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("vlf_power", "VLF Power", metrics?.vlf, "ms²", "Very Low Freq", 0)}
                    {renderRow("lf_power", "LF Power", metrics?.lf, "ms²", "Low Freq (Baroreflex)", 0)}
                    {renderRow("hf_power", "HF Power", metrics?.hf, "ms²", "High Freq (Vagal)", 0)}
                    {renderRow("lf_nu", "LF (nu)", metrics?.lfNu, "nu", "Normalized LF", 1)}
                    {renderRow("hf_nu", "HF (nu)", metrics?.hfNu, "nu", "Normalized HF", 1)}
                    {renderRow("lf_hf", "LF/HF", metrics?.lfHfRatio, "ratio", "Balance", 2)}
                    {renderRow("edr", "EDR", metrics?.respRate, "bpm", "Derived Breath Rate", 1)}
                    {renderRow("main_peak", "Main Peak", metrics?.mainPeak, "Hz", "Dominant Driver", 3)}
                    {renderRow("coherence", "Coherence", metrics?.coherenceScore, "%", "Spectral Lock", 1)}
                </div>
            </div>

            {/* Non-Linear */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Hash size={12} className="text-pink-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Non-Linear / Complexity</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("sd1", "SD1", metrics?.sd1, "ms", "Short-term (Parasympathetic)", 1)}
                    {renderRow("sd2", "SD2", metrics?.sd2, "ms", "Long-term (Sympathetic)", 1)}
                    {renderRow("vagal_eff", "Vagal Eff.", metrics?.vagalEfficiency, "idx", "Tone per Second", 2)}
                    {renderRow("cvi", "CVI", metrics?.cvi, "log", "Cardiac Vagal Index", 2)}
                    {renderRow("csi", "CSI", metrics?.csi, "ratio", "Cardiac Sympathetic Index", 2)}
                    {renderRow("samp_en", "SampEn", metrics?.sampEn, "", "Sample Entropy", 3)}
                    {renderRow("mse", "MSE (2)", metrics?.multiscaleEntropy, "", "Multiscale Entropy", 2)}
                    {renderRow("lyapunov", "Lyapunov", metrics?.lyapunovExponent, "", "Chaos Divergence", 2)}
                    {renderRow("alpha1", "DFA α1", metrics?.alpha1, "", "Short-term Fractal", 3)}
                </div>
            </div>

            {/* Geometric & Asymmetry */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Scale size={12} className="text-orange-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Geometric & Asymmetry</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("stress_index", "Stress Index", metrics?.stressIndex, "SI", "Baevsky Index", 0)}
                    {renderRow("hti", "Triangular Idx", metrics?.hti, "", "HRV Triangular Index", 2)}
                    {renderRow("tinn", "TINN", metrics?.tinn, "ms", "Triangular Interpolation", 0)}
                    {renderRow("porta", "Porta's Idx", metrics?.portaIndex, "%", "Deceleration % (Vagal)", 1)}
                    {renderRow("guzik", "Guzik's Idx", metrics?.guzikIndex, "%", "Amplitude Asymmetry", 1)}
                    {renderRow("mad", "MAD", metrics?.mad, "ms", "Robust Variability (Median)", 0)}
                    {renderRow("irreversibility", "Irreversibility", metrics?.timeIrreversibility, "", "Time Asymmetry", 4)}
                </div>
            </div>

            {/* Statistical Topology */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Sigma size={12} className="text-teal-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Statistical Topology</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("skewness", "Skewness", metrics?.skewness, "", "Distribution Asymmetry", 3)}
                    {renderRow("kurtosis", "Kurtosis", metrics?.kurtosis, "", "Peak Sharpness", 3)}
                    {renderRow("turns", "Turn Points", metrics?.turningPointRatio, "ratio", "Randomness Test", 3)}
                    {renderRow("sdnn_index", "SDNN Index", metrics?.sdnnIndex, "ms", "Mean of 5min SDNNs", 0)}
                </div>
            </div>

            {/* Internal Coherence (CEPSTRAL) */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Layers size={12} className="text-yellow-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Internal Coherence</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("gamnitude", "Gamnitude", metrics?.cepstralGamitude, "mag", "Cepstral Magnitude", 3)}
                    {renderRow("quefrency", "Quefrency", metrics?.peakQuefrency, "s", "Periodicity Cycle", 3)}
                    {renderRow("entropy", "Entropy", metrics?.spectralEntropy, "bit", "Information Disorder", 3)}
                    {renderRow("complexity", "Complexity", metrics?.harmonicComplexity, "cnt", "Harmonic Density", 0)}
                </div>
            </div>

            {/* Lorenz Phase Space */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Orbit size={12} className="text-pink-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Lorenz Phase Space</span>
                </div>
                <div className="space-y-0.5">
                    <div className={`flex justify-between items-center py-2 border-b border-slate-500/10 last:border-0 hover:bg-slate-500/5 px-2 rounded transition-colors group`}>
                        <div className="flex flex-col">
                            <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>Topology</span>
                        </div>
                        <div className="flex items-baseline gap-1">
                            <span className={`text-xs font-bold ${metrics?.lorenzState === 'FRACTAL' ? 'text-teal-400' : metrics?.lorenzState === 'LINEAR' ? 'text-red-400' : 'text-yellow-400'}`}>
                                {metrics?.lorenzState}
                            </span>
                        </div>
                    </div>
                    {renderRow("dimension", "Dimension", metrics?.lorenzDimension, "px", "Spatial Trajectory Spread", 0)}
                    {renderRow("density", "Core Density", metrics?.lorenzDensity, "idx", "Attractor Tightness", 2)}
                </div>
            </div>

            {/* Bio-Musicality */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-500/20">
                    <div className="flex items-center gap-2">
                        <Music size={12} className="text-emerald-400" />
                        <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Bio-Musicality</span>
                    </div>
                    {onSetTuningSystem && (
                        <div className="relative">
                            <button 
                                onClick={(e) => { e.stopPropagation(); setIsBioMusicMenuOpen(!isBioMusicMenuOpen); }}
                                className={`flex items-center gap-1 text-[8px] font-bold uppercase tracking-widest ${mode.muted} hover:${mode.text} transition-colors border ${mode.modalBorder} rounded-full px-2 py-0.5 bg-black/20`}
                            >
                                {formatTuningName(metrics?.harmonicTuningSystem)}
                                <ChevronDown size={8} className={`transition-transform duration-200 ${isBioMusicMenuOpen ? 'rotate-180' : ''}`} />
                            </button>
                            {isBioMusicMenuOpen && (
                                <>
                                    <div className="fixed inset-0 z-40" onClick={() => setIsBioMusicMenuOpen(false)} />
                                    <div className="absolute right-0 top-full mt-1 w-48 bg-slate-900 border border-slate-700 rounded-xl shadow-xl overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-200 flex flex-col p-1">
                                        <span className="text-[7px] font-bold uppercase tracking-widest text-slate-500 px-3 py-2 border-b border-slate-800">Historical & Pure</span>
                                        <button onClick={() => handleTuningChange('JUST_INTONATION')} className="text-left px-3 py-2 text-[9px] font-bold text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors">Just Intonation (Pure)</button>
                                        <button onClick={() => handleTuningChange('PYTHAGOREAN')} className="text-left px-3 py-2 text-[9px] font-bold text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors">Pythagorean (5ths)</button>
                                        <button onClick={() => handleTuningChange('MEANTONE')} className="text-left px-3 py-2 text-[9px] font-bold text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors">Meantone (1/4 Comma)</button>
                                        
                                        <span className="text-[7px] font-bold uppercase tracking-widest text-slate-500 px-3 py-2 border-b border-slate-800 mt-1">Tempered</span>
                                        <button onClick={() => handleTuningChange('WELL_TEMPERED')} className="text-left px-3 py-2 text-[9px] font-bold text-yellow-400 hover:bg-slate-800 rounded-lg transition-colors">Werckmeister III (Well)</button>
                                        <button onClick={() => handleTuningChange('12_TET')} className="text-left px-3 py-2 text-[9px] font-bold text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg transition-colors">12-TET (Modern)</button>
                                        
                                        <span className="text-[7px] font-bold uppercase tracking-widest text-slate-500 px-3 py-2 border-b border-slate-800 mt-1">Microtonal</span>
                                        <button onClick={() => handleTuningChange('19_EDO')} className="text-left px-3 py-2 text-[9px] font-bold text-cyan-400 hover:bg-slate-800 rounded-lg transition-colors">19-EDO (Microtonal)</button>
                                    </div>
                                </>
                            )}
                        </div>
                    )}
                </div>
                <div className="space-y-0.5">
                    {renderRow("root", "Root Note", metrics?.harmonicRoot, "", "Musical Key Center", 0)}
                    {renderRow("interval", "Interval", metrics?.harmonicInterval, "", "Musical Ratio Name", 0)}
                    {renderRow("ratio", "Ratio", metrics?.harmonicRatio, ":1", "Frequency Ratio", 4)}
                    {renderRow("cents", "Cents", metrics?.harmonicCents, "¢", "Detuning from Pure", 1)}
                    {renderRow("accuracy", "Accuracy", metrics?.harmonicAccuracy, "%", "Tuning Precision", 1)}
                    {renderRow("consonance", "Consonance", metrics?.harmonicConsonance, "%", "Harmonic Stability", 0)}
                    {renderRow("base_hz", "Base Freq", metrics?.harmonicBaseHz, "Hz", "Lower Tone", 3)}
                    {renderRow("target_hz", "Target Freq", metrics?.harmonicTargetHz, "Hz", "Upper Tone", 3)}
                </div>
            </div>

            {/* Harmonic Recursion (IMPLOSION) */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Infinity size={12} className="text-indigo-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Harmonic Recursion</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("fund_freq", "Fund. Freq", metrics?.fundamentalFreq, "Hz", "Carrier Frequency", 3)}
                    {renderRow("phi_ratio", "Phi Ratio", metrics?.phiRatio, "φ", "Golden Mean Fit", 3)}
                    {renderRow("depth", "Recur Depth", metrics?.recursionDepth, "lvl", "Fractal Cascade Depth", 0)}
                    {renderRow("implosion", "Implosion", metrics?.implosionIndex, "idx", "Charge Collapse Efficiency", 2)}
                </div>
            </div>

            {/* Resonance (Mayer 0.10Hz) */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Wifi size={12} className="text-orange-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Resonance (Mayer)</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("mayer_power", "Mayer Power", metrics?.mayerPower, "ms²", "0.07-0.13Hz Band", 0)}
                    {renderRow("mayer_peak", "Peak Freq", metrics?.mayerPeak, "Hz", "Resonance Target: 0.10Hz", 3)}
                    {renderRow("mayer_purity", "Purity", metrics?.mayerPurity, "%", "Mayer/Total Power Ratio", 1)}
                </div>
            </div>

            {/* Bio-Energetics & Zero-Point Vacuum */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <FlaskConical size={12} className="text-yellow-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Zero-Point Vacuum</span>
                </div>
                <div className="space-y-0.5">
                    <div className={`flex justify-between items-center py-2 border-b border-slate-500/10 last:border-0 hover:bg-slate-500/5 px-2 rounded transition-colors group`}>
                        <div className="flex flex-col">
                            <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>Vacuum State</span>
                        </div>
                        <div className="flex items-baseline gap-1">
                            <span className={`text-xs font-bold ${metrics?.zpState === 'ZERO_POINT' ? 'text-yellow-400' : metrics?.zpState === 'TURBULENCE' ? 'text-red-400' : 'text-slate-500'}`}>
                                {metrics?.zpState?.replace('_', ' ')}
                            </span>
                        </div>
                    </div>
                    {renderRow("vacuum_score", "Vacuum Score", metrics?.zpScore, "%", "Stillpoint Depth", 0)}
                    {renderRow("refraction", "Refraction", metrics?.zpRefraction, "idx", "Noise Scattering", 0)}
                    {renderRow("noise_level", "Noise Floor", (metrics?.noise_level_mv || 0) * 1000, "µV", "Raw Voltage Variance", 1)}
                    {renderRow("gate_phase", "Gating Phase", undefined, "", metrics?.zpPhase, 0)}
                </div>
            </div>

            {/* Carrier Wave Integrity */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Waves size={12} className="text-indigo-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Carrier Wave Integrity</span>
                </div>
                <div className="space-y-0.5">
                    <div className={`flex justify-between items-center py-2 border-b border-slate-500/10 last:border-0 hover:bg-slate-500/5 px-2 rounded transition-colors group`}>
                        <div className="flex flex-col">
                            <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>Wave State</span>
                        </div>
                        <div className="flex items-baseline gap-1">
                            <span className={`text-xs font-bold ${metrics?.carrierState === 'LOCKED' ? 'text-teal-400' : metrics?.carrierState === 'FRACTURED' ? 'text-red-400' : 'text-slate-500'}`}>
                                {metrics?.carrierState}
                            </span>
                        </div>
                    </div>
                    {renderRow("amplitude", "Amplitude", metrics?.carrierAmp, "mV", "R-Peak Voltage", 3)}
                    {renderRow("jitter", "Jitter", metrics?.carrierJitter, "%", "Waveform Noise", 1)}
                    {renderRow("integrity", "Integrity", metrics?.carrierIntegrity, "score", "Morphological Health", 0)}
                </div>
            </div>

            {/* Somatic Core */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Disc size={12} className="text-cyan-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Somatic Core</span>
                </div>
                <div className="space-y-0.5">
                    <div className={`flex justify-between items-center py-2 border-b border-slate-500/10 last:border-0 hover:bg-slate-500/5 px-2 rounded transition-colors group`}>
                        <div className="flex flex-col">
                            <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>Field State</span>
                        </div>
                        <div className="flex items-baseline gap-1">
                            <span className={`text-xs font-bold ${metrics?.somaticScore > 50 ? 'text-teal-400' : 'text-red-400'}`}>
                                {metrics?.somaticState}
                            </span>
                        </div>
                    </div>
                    {renderRow("somatic_score", "Somatic Score", metrics?.somaticScore, "%", "Flow vs Tension", 0)}
                    {renderRow("somatic_jerk", "Jerk Delta", metrics?.somaticJerk, "ms", "Acceleration Spike", 0)}
                    {renderRow("somatic_int", "Integration", metrics?.somaticIntegration, "idx", "Driver Coupling", 0)}
                </div>
            </div>

            {/* Vagal Bio-Age & Norms */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Brain size={12} className="text-teal-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Vagal Bio-Age & Norms</span>
                </div>
                <div className="space-y-0.5">
                    <div className={`flex justify-between items-center py-2 border-b border-slate-500/10 last:border-0 hover:bg-slate-500/5 px-2 rounded transition-colors group`}>
                        <div className="flex flex-col">
                            <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>Status</span>
                        </div>
                        <div className="flex items-baseline gap-1">
                            <span className={`text-xs font-bold ${metrics?.vagalZScore > 0 ? 'text-teal-400' : 'text-red-400'}`}>
                                {metrics?.vagalState?.split('(')[0]}
                            </span>
                        </div>
                    </div>
                    {renderRow("physio_age", "Physio Age", metrics?.vagalPhysioAge, "yrs", "Calculated Biological Age", 0)}
                    {renderRow("z_score", "Z-Score", metrics?.vagalZScore, "σ", "Population Deviation", 2)}
                    {renderRow("ln_rmssd", "lnRMSSD", metrics?.vagalLogRmssd, "log", "Natural Log of Vagal Tone", 2)}
                </div>
            </div>

            {/* Baevsky Stress Prism */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Triangle size={12} className="text-red-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Baevsky Stress Prism</span>
                </div>
                <div className="space-y-0.5">
                    <div className={`flex justify-between items-center py-2 border-b border-slate-500/10 last:border-0 hover:bg-slate-500/5 px-2 rounded transition-colors group`}>
                        <div className="flex flex-col">
                            <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>Reg. Zone</span>
                        </div>
                        <div className="flex items-baseline gap-1">
                            <span className={`text-xs font-bold ${metrics?.baevskyZone === 'READY' ? 'text-teal-400' : metrics?.baevskyZone === 'LOAD' ? 'text-yellow-400' : 'text-red-400'}`}>
                                {metrics?.baevskyZone}
                            </span>
                        </div>
                    </div>
                    {renderRow("stress_index", "SI (Stress)", metrics?.stressIndex, "SI", "Baevsky Index", 0)}
                    {renderRow("amo", "AMo (Rigidity)", metrics?.baevskyAmplitude, "%", "Amplitude of Mode (Sympathetic)", 1)}
                    {renderRow("mo", "Mo (Center)", metrics?.baevskyMode, "s", "Mode (Dominant Rhythm)", 3)}
                    {renderRow("mxdm", "MxDM (Range)", metrics?.baevskyRange, "s", "Variation Range (Parasym)", 3)}
                </div>
            </div>

            {/* Fractal Readiness */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Gauge size={12} className="text-teal-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Fractal Readiness</span>
                </div>
                <div className="space-y-0.5">
                    <div className={`flex justify-between items-center py-2 border-b border-slate-500/10 last:border-0 hover:bg-slate-500/5 px-2 rounded transition-colors group`}>
                        <div className="flex flex-col">
                            <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>Flux State</span>
                        </div>
                        <div className="flex items-baseline gap-1">
                            <span className={`text-xs font-bold ${metrics?.readinessZone === 'FLOW' ? 'text-teal-400' : metrics?.readinessZone === 'RIGID' ? 'text-yellow-400' : 'text-red-400'}`}>
                                {metrics?.readinessZone}
                            </span>
                        </div>
                    </div>
                    {renderRow("alpha1", "DFA Alpha-1", metrics?.readinessAlpha, "α", "Fractal Scaling Exponent", 2)}
                    {renderRow("readiness", "Readiness", metrics?.readinessScore, "%", "Adaptability Score", 0)}
                    {renderRow("artifacts", "Artifacts", metrics?.readinessArtifacts, "%", "Signal Noise", 1)}
                </div>
            </div>

            {/* Planetary Resonance (SCHUMANN) */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Globe size={12} className="text-cyan-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Planetary Resonance</span>
                </div>
                <div className="space-y-0.5">
                    <div className={`flex justify-between items-center py-2 border-b border-slate-500/10 last:border-0 hover:bg-slate-500/5 px-2 rounded transition-colors group`}>
                        <div className="flex flex-col">
                            <span className={`text-[9px] font-bold uppercase tracking-widest ${mode.muted}`}>Lock Type</span>
                        </div>
                        <div className="flex items-baseline gap-1">
                            <span className={`text-xs font-bold ${metrics?.schumannType === 'PHI' ? 'text-yellow-400' : metrics?.schumannType === 'HARMONIC' ? 'text-cyan-400' : 'text-slate-500'}`}>
                                {metrics?.schumannType}
                            </span>
                        </div>
                    </div>
                    {renderRow("schumann_lock", "Lock Score", metrics?.schumannLockScore, "%", "Harmonic Proximity", 0)}
                    {renderRow("grid_target", "Grid Target", metrics?.schumannTarget, "Hz", "Earth or Phi Freq", 2)}
                    {renderRow("harmonic_n", "Heart Harmonic", metrics?.schumannHarmonic, "x", "Fundamental Multiplier", 0)}
                    {renderRow("deviation", "Deviation", metrics?.schumannDeviation, "Hz", "Distance from Grid", 3)}
                </div>
            </div>

            {/* Bio-Energetic Alignment (CHAKRA) */}
            <div className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg}`}>
                <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-500/20">
                    <Zap size={12} className="text-rose-400" />
                    <span className={`text-[9px] font-black uppercase tracking-widest ${mode.subtext}`}>Bio-Energetic Alignment</span>
                </div>
                <div className="space-y-0.5">
                    {renderRow("crown_power", "Crown (VHF)", metrics?.crownPower, "ms²", `${metrics?.crownFreq?.toFixed(3)} Hz`, 0)}
                    {renderRow("third_eye_power", "3rd Eye (HHF)", metrics?.thirdEyePower, "ms²", `${metrics?.thirdEyeFreq?.toFixed(3)} Hz`, 0)}
                    {renderRow("throat_power", "Throat (LHF)", metrics?.throatPower, "ms²", `${metrics?.throatFreq?.toFixed(3)} Hz`, 0)}
                    {renderRow("heart_power", "Heart (Res)", metrics?.heartPower, "ms²", `${metrics?.heartFreq?.toFixed(3)} Hz`, 0)}
                    {renderRow("solar_power", "Solar (HLF)", metrics?.solarPower, "ms²", `${metrics?.solarFreq?.toFixed(3)} Hz`, 0)}
                    {renderRow("sacral_power", "Sacral (LLF)", metrics?.sacralPower, "ms²", `${metrics?.sacralFreq?.toFixed(3)} Hz`, 0)}
                    {renderRow("root_power", "Root (VLF)", metrics?.rootPower, "ms²", `${metrics?.rootFreq?.toFixed(3)} Hz`, 0)}
                    {renderRow("alignment", "Alignment", metrics?.alignmentScore, "%", "Composite Coherence", 1)}
                </div>
            </div>

          </div>
      </div>
    </ModuleWrapper>
  );
};