import React from 'react';
import {
  Activity,
  Compass,
  Cpu,
  Globe,
  Headphones,
  HeartPulse,
  Layers,
  Moon,
  Radio,
  Sparkles
} from 'lucide-react';
import { ConsolidatedSuiteShell, SuiteTabDefinition } from './ConsolidatedSuiteShell';
import { ProvocativeReflexBattery } from './research/ProvocativeReflexBattery';
import { MaestriFrontierPanel } from './research/ResearchTelemetryStrips';
import {
  CardioCausalRescuedPanel,
  HdigAndPrsaClinicalStrip,
  OracleInverseGaussianPanel,
  SomaticStepAndVascularRescuedStrip,
  SymbolicAndTopologyPanel
} from './research/RescuedMetricsPanels';
import type { ConsolidatedSuiteId } from '../../services/engineCapabilities';
import type { DiagnosticsMetrics, OracleMetrics } from '../../types';
import { useLens } from '../shared/lens';

export type TabbedSuiteId = Exclude<ConsolidatedSuiteId, 'holistic_dashboard'>;

export interface ConsolidatedSuiteRendererProps {
  suiteId: TabbedSuiteId;
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  renderLegacyModule: (legacyId: string) => React.ReactNode;
  diagnostics: DiagnosticsMetrics;
  oracle: OracleMetrics;
  bpm: number;
  rrIntervals: number[];
  lastBeatTime?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  holisticConsoleActive?: boolean;
  // ModuleWrapper shell props
  index: number;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart?: (e: React.DragEvent, index: number) => void;
  onDragOver?: (e: React.DragEvent, index: number) => void;
  onDrop?: (e: React.DragEvent, index: number) => void;
  isDragOver?: boolean;
  mode: any;
  theme?: any;
  isDarkMode: boolean;
}

const smallBannerCls = (isDarkMode: boolean) =>
  `px-3 py-2 rounded-xl border text-xs font-mono tabular-nums flex flex-wrap items-center justify-between gap-2 ${
    isDarkMode
      ? 'bg-slate-900/55 border-slate-800/85 text-slate-300'
      : 'bg-slate-50 border-slate-200 text-slate-700'
  }`;

export const ConsolidatedSuiteRenderer: React.FC<ConsolidatedSuiteRendererProps> = ({
  suiteId,
  activeTabId,
  onSelectTab,
  renderLegacyModule,
  diagnostics,
  oracle,
  bpm,
  rrIntervals,
  lastBeatTime,
  isConnected,
  isSimulating,
  epochRejected,
  artifactRate,
  holisticConsoleActive = false,
  index,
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
  isDarkMode
}) => {
  const { isIntuitive } = useLens();
  const shellProps = {
    id: suiteId,
    index,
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
    isDarkMode,
    activeTabId,
    onSelectTab
  };

  if (suiteId === 'master_vagal_hub') {
    const prsa = diagnostics.shortTermPrsa;
    const hrf = diagnostics.costaHrf;
    const tabs: SuiteTabDefinition[] = [
      {
        id: 'vagal_dynamics',
        label: { intuitive: 'Vagal Brake', empirical: 'Vagal Brake & PRSA', frontier: 'Vagal Wave Surfer' },
        badge: !isIntuitive && prsa?.ready ? `DC ${prsa.dcMs.toFixed(1)}` : undefined,
        render: () => renderLegacyModule('vagal_dynamics')
      },
      {
        id: 'polyvagal',
        label: { intuitive: 'Autonomic Compass', empirical: 'Berntson & O-Info', frontier: 'Bivariate & PID' },
        badge:
          !isIntuitive && diagnostics.highOrderInfo?.ready
            ? `${diagnostics.highOrderInfo.oInfoNats >= 0 ? '+' : ''}${diagnostics.highOrderInfo.oInfoNats.toFixed(2)}`
            : undefined,
        render: () => renderLegacyModule('polyvagal')
      },
      {
        id: 'poincare',
        label: { intuitive: 'Beat Scatter Map', empirical: 'Poincare Multi-Lag', frontier: 'HRVF & Esperer' },
        badge: !isIntuitive && diagnostics.poincareExtended?.ready ? diagnostics.poincareExtended.espererClass : undefined,
        render: () => renderLegacyModule('poincare'),
        footer: isIntuitive
          ? undefined
          : () =>
              diagnostics.poincareExtended?.ready && diagnostics.poincareExtended.espererDescription ? (
                <div className={smallBannerCls(isDarkMode)}>
                  <span>
                    <strong className="text-cyan-400">
                      {`Esperer Morphology (${diagnostics.poincareExtended.espererClass}):`}
                    </strong>{' '}
                    {diagnostics.poincareExtended.espererDescription}
                  </span>
                  <span className="text-slate-500">
                    {`HRVF ${(diagnostics.poincareExtended.hrvf * 100).toFixed(1)}% · Curv ${diagnostics.poincareExtended.curvilinearitySlope.toFixed(2)}`}
                  </span>
                </div>
              ) : null
      },
      {
        id: 'lens',
        label: { intuitive: 'Beat Smoothness', empirical: 'Costa HRF Lens', frontier: 'Wavefront Continuity' },
        badge: !isIntuitive
          ? hrf?.paradoxFlag
            ? 'PARADOX'
            : hrf?.ready
              ? `PIP ${hrf.pip.toFixed(0)}%`
              : undefined
          : undefined,
        render: () => renderLegacyModule('lens')
      },
      {
        id: 'hysteresis',
        label: { intuitive: 'Recovery Loop', empirical: 'Hysteresis & mHRA', frontier: 'Baroreflex Asymmetry' },
        render: () => renderLegacyModule('hysteresis')
      },
      {
        id: 'vagal_age',
        label: { intuitive: 'Vagal Age', empirical: 'Vagal Age & Norms', frontier: 'Autonomic Longevity' },
        render: () => renderLegacyModule('vagal_age')
      },
      {
        id: 'neuro',
        label: { intuitive: 'Focus Reserve', empirical: 'Neuro Capacitance', frontier: 'Cognitive-Vagal Flow' },
        render: () => renderLegacyModule('neuro'),
        footer: isIntuitive
          ? undefined
          : () =>
              diagnostics.cognitive ? (
                <div className={smallBannerCls(isDarkMode)}>
                  <span>
                    {'Neuro-Cardiac Flow Coherence: '}
                    <strong className="text-cyan-400">
                      {diagnostics.cognitive.state === 'CALIBRATING' ||
                      diagnostics.cognitive.state === 'DISENGAGED'
                        ? 'Warming up'
                        : `${Math.round(diagnostics.cognitive.flowCoherence)}%`}
                    </strong>
                  </span>
                  <span className="text-slate-500">
                    {diagnostics.cognitive.state === 'CALIBRATING' ||
                    diagnostics.cognitive.state === 'DISENGAGED'
                      ? 'Awaiting calm rhythm baseline'
                      : `State: ${diagnostics.cognitive.state} · Reserve ${diagnostics.cognitive.capacitance.toFixed(0)}/100`}
                  </span>
                </div>
              ) : null
      },
      {
        id: 'reflex_battery',
        label: { intuitive: '5-Min Reflex Check', empirical: 'Provocative Reflex Battery', frontier: 'Autonomic Reflex Battery' },
        badge: isIntuitive ? undefined : '5 Steps',
        render: () => (
          <ProvocativeReflexBattery
            metrics={diagnostics}
            rrIntervals={rrIntervals}
            bpm={bpm}
            lastBeatTime={lastBeatTime}
            isConnected={isConnected}
            isSimulating={isSimulating}
            epochRejected={epochRejected}
            artifactRate={artifactRate}
            index={0}
            isMinimized={false}
            isPowered={isPowered}
            onToggleMinimize={onToggleMinimize}
            onTogglePower={onTogglePower}
            onOpenInfo={onOpenInfo}
            mode={mode}
            theme={theme}
            isDarkMode={isDarkMode}
          />
        )
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={{
          intuitive: 'Master Vagal & Nervous System Hub',
          empirical: 'Master Vagal & Autonomic Hub',
          frontier: 'Master Vagal, Bivariate & Network Autonomic Hub'
        }}
        subtitle={{
          intuitive: 'All 7 vagal labs plus the guided 5-minute reflex checkup in one place',
          empirical: 'Vagal Brake · Berntson + O-Info/PID · Poincare · Costa HRF · Hysteresis/mHRA · Vagal Age · Reflex Battery',
          frontier: 'HDIG BAND · Short-Term PRSA · Fixed 3-Ch O-Information · Kamath-Gated HRF · Bellavere S/L'
        }}
        icon={<Compass size={16} />}
        topBanner={
          isIntuitive || holisticConsoleActive ? undefined : (
            <HdigAndPrsaClinicalStrip metrics={diagnostics} isDarkMode={isDarkMode} />
          )
        }
        tabs={tabs}
      />
    );
  }

  if (suiteId === 'resonance_suite') {
    const tabs: SuiteTabDefinition[] = [
      {
        id: 'mayer',
        label: { intuitive: '10-Second Wave', empirical: 'Mayer Wave (0.1 Hz)', frontier: 'Mayer Resonator' },
        render: () => renderLegacyModule('mayer')
      },
      {
        id: 'resonance',
        label: { intuitive: 'Pace Finder', empirical: 'Resonance Sweeper', frontier: 'PB-RSA Sweeper' },
        render: () => renderLegacyModule('resonance')
      },
      {
        id: 'spectral',
        label: { intuitive: 'Rhythm Equalizer', empirical: 'Spectral · MBD · CGSA', frontier: 'TFD / ICI / CGSA' },
        render: () => renderLegacyModule('spectral')
      },
      {
        id: 'cardiopulmonary',
        label: { intuitive: 'Breath-Heart Sync', empirical: 'Cardiopulmonary ARX', frontier: 'ARX · CPC · TE/PSI' },
        render: () => renderLegacyModule('cardiopulmonary'),
        footer: isIntuitive
          ? undefined
          : () => <CardioCausalRescuedPanel metrics={diagnostics} isDarkMode={isDarkMode} />
      },
      {
        id: 'pacer',
        label: { intuitive: 'Breath Studio', empirical: 'Breath Pacer Studio', frontier: 'Resonant Breath Studio' },
        render: () => renderLegacyModule('pacer')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={{
          intuitive: 'Resonance & Breath Suite',
          empirical: 'Resonance & Cardiopulmonary Suite',
          frontier: 'Baroreflex Resonance, Time-Frequency & ARX Suite'
        }}
        subtitle={{
          intuitive: '10-second calm wave, personal pace finder, rhythm equalizer, breath-heart sync & breath studio',
          empirical: '0.1 Hz Mayer Wave · Personal Sweeper · MBD/ICI/CGSA Spectrum · ARX/CPC/Causality · Breath Studio'
        }}
        icon={<Activity size={16} />}
        tabs={tabs}
      />
    );
  }

  if (suiteId === 'clinical_ecg_suite') {
    const tabs: SuiteTabDefinition[] = [
      {
        id: 'ecg',
        label: { intuitive: 'Heartbeat Trace', empirical: '130 Hz Live ECG', frontier: 'ECG · QTVI · EDR' },
        render: () => renderLegacyModule('ecg')
      },
      {
        id: 'pulse',
        label: { intuitive: 'Pulse & Rhythm', empirical: 'Pulse & Tachogram', frontier: 'Beat-to-Beat IBI' },
        render: () => renderLegacyModule('pulse')
      },
      {
        id: 'alternans',
        label: { intuitive: 'Beat Steadiness', empirical: 'T-Wave Alternans', frontier: 'MMA TWA & QTVI' },
        render: () => renderLegacyModule('alternans')
      },
      {
        id: 'loop',
        label: { intuitive: 'Heart Loop', empirical: 'VCG Phase Loop', frontier: 'VCG & Baselli 4-Pole' },
        render: () => renderLegacyModule('loop')
      },
      {
        id: 'carrier',
        label: { intuitive: 'Breath Envelope', empirical: 'ECG Carrier Wave', frontier: 'AM Carrier & EDR' },
        render: () => renderLegacyModule('carrier')
      },
      {
        id: 'strata',
        label: { intuitive: 'Signal Layers & Body Clock', empirical: 'Chrono-Strata & 24h', frontier: 'Wavelet & Cosinor/CWT' },
        render: () => renderLegacyModule('strata'),
        footer: isIntuitive
          ? undefined
          : () =>
              diagnostics.wavelet ? (
                <div className={smallBannerCls(isDarkMode)}>
                  <span>
                    Wavelet Ectopic / PVC Morphology Index:{' '}
                    <strong className={diagnostics.wavelet.pvcIndex > 0.35 ? 'text-amber-400' : 'text-emerald-400'}>
                      {(diagnostics.wavelet.pvcIndex * 100).toFixed(1)}%
                    </strong>
                  </span>
                  <span className="text-slate-500">
                    D3 {diagnostics.wavelet.d3Energy.toFixed(1)} · D4 {diagnostics.wavelet.d4Energy.toFixed(1)} · A4 {diagnostics.wavelet.a4Energy.toFixed(1)}
                  </span>
                </div>
              ) : null
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={{
          intuitive: 'Live Heartbeat & Rhythm Suite',
          empirical: 'Clinical 130 Hz ECG & Electrophysiology',
          frontier: 'Electrophysiology, Repolarization & Chronobiology Suite'
        }}
        subtitle={{
          intuitive: 'Live electrical heartbeat trace, pulse curve & beat recovery steadiness',
          empirical: '130 Hz ECG/QTVI · Tachogram · T-Wave Alternans · VCG Loop · Carrier Envelope · Wavelet & 24h Chronobiology'
        }}
        icon={<HeartPulse size={16} />}
        tabs={tabs}
      />
    );
  }

  if (suiteId === 'nonlinear_suite') {
    const tabs: SuiteTabDefinition[] = [
      {
        id: 'resilience',
        label: { intuitive: 'Adaptability', empirical: 'MSE · DDFA · DistEn · CIMVA', frontier: 'Multiscale Criticality' },
        render: () => renderLegacyModule('resilience'),
        footer: isIntuitive ? undefined : () => <MaestriFrontierPanel metrics={diagnostics} />
      },
      {
        id: 'lorenz',
        label: { intuitive: '3D Rhythm Shape', empirical: 'Takens 3D Attractor', frontier: 'Takens Info Flow' },
        render: () => renderLegacyModule('lorenz')
      },
      {
        id: 'recurrence',
        label: { intuitive: 'Pattern Echoes', empirical: 'RQA · Symbolic · Topology', frontier: 'RQA & Visibility Graph' },
        render: () => renderLegacyModule('recurrence'),
        footer: isIntuitive
          ? undefined
          : () => <SymbolicAndTopologyPanel metrics={diagnostics} isDarkMode={isDarkMode} />
      },
      {
        id: 'distribution',
        label: { intuitive: 'Spread & Stress', empirical: 'Distribution & Baevsky', frontier: 'RR Topology & Stress' },
        render: () => renderLegacyModule('distribution')
      },
      {
        id: 'syntropy_wave',
        label: { intuitive: 'Order vs. Chaos', empirical: 'Syntropy Wave', frontier: 'Negentropy & Asymmetry' },
        render: () => renderLegacyModule('syntropy_wave')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={{
          intuitive: 'Resilience, Complexity & Phase Patterns',
          empirical: 'Nonlinear Complexity & Phase-Space Suite',
          frontier: 'DDFA, DistEn, Takens, RQA, Symbolic & Criticality Suite'
        }}
        subtitle={{
          intuitive: '3D rhythm shape, repeating beat patterns & overall heart adaptability',
          empirical: 'RCMSE + DDFA + DistEn/h + CIMVA · Takens 3D · RQA + Porta Symbolic + Visibility Graph · Baevsky · Syntropy'
        }}
        icon={<Layers size={16} />}
        tabs={tabs}
      />
    );
  }

  if (suiteId === 'mechanics_somatic_suite') {
    const tabs: SuiteTabDefinition[] = [
      {
        id: 'seismic',
        label: { intuitive: 'Valve Motion', empirical: 'Seismocardiogram (SCG)', frontier: 'SCG Valve Kinematics' },
        render: () => renderLegacyModule('seismic')
      },
      {
        id: 'spark',
        label: { intuitive: 'Spark-to-Beat Delay', empirical: 'Spark-Thud (PEP)', frontier: 'Electromechanical PEP' },
        render: () => renderLegacyModule('spark')
      },
      {
        id: 'vascular',
        label: { intuitive: 'Pulse Travel', empirical: 'Vascular Transit (PPG)', frontier: 'PTT · Baselli · PRV Guard' },
        render: () => renderLegacyModule('vascular'),
        footer: isIntuitive
          ? undefined
          : () => <SomaticStepAndVascularRescuedStrip metrics={diagnostics} isDarkMode={isDarkMode} />
      },
      {
        id: 'biomechanical',
        label: { intuitive: 'Posture & Motion', empirical: 'Biomechanics & Step Guard', frontier: 'Thoracic Kinematics' },
        render: () => renderLegacyModule('biomechanical'),
        footer: isIntuitive
          ? undefined
          : () => <SomaticStepAndVascularRescuedStrip metrics={diagnostics} isDarkMode={isDarkMode} />
      },
      {
        id: 'zeropoint',
        label: { intuitive: 'Rest Stillness', empirical: 'Zero-Point Stillness', frontier: 'Diastolic Rest-Point' },
        render: () => renderLegacyModule('zeropoint')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={{
          intuitive: 'Heart Valves, Blood Vessels & Posture',
          empirical: 'Cardiac Mechanics, Vascular & Somatic Suite',
          frontier: 'Electromechanical SCG/PEP, Hemodynamics & Somatic Suite'
        }}
        subtitle={{
          intuitive: 'Heart valve taps, pulse travel timing, breathing posture & resting pause',
          empirical: 'SCG Valves · Spark-Thud PEP · Optical PPG/PTT & Baselli Loop · Biomechanics/Step Guard · Diastolic Zero-Point'
        }}
        icon={<Radio size={16} />}
        tabs={tabs}
      />
    );
  }

  if (suiteId === 'acoustic_harmonic_suite') {
    const cp = diagnostics.cardioPulmonary;
    const tabs: SuiteTabDefinition[] = [
      {
        id: 'sonic',
        label: { intuitive: 'Voice Mirror', empirical: 'Sonic Voice Mirror', frontier: 'Formants & Cysarz Sync' },
        render: () => renderLegacyModule('sonic'),
        footer: isIntuitive
          ? undefined
          : () =>
              cp?.ready ? (
                <div className={smallBannerCls(isDarkMode)}>
                  <span>
                    Cysarz Vocalization Cardiorespiratory Sync:{' '}
                    <strong className="text-cyan-400">{cp.vocalizationSyncScore.toFixed(0)}/100</strong>
                  </span>
                  <span className={cp.speechConfoundActive ? 'text-amber-400' : 'text-emerald-400'}>
                    {cp.speechConfoundActive
                      ? 'Speech Confound Active (resting HF/LF gated)'
                      : 'Quiet / Vocal Sync Clean'}
                  </span>
                </div>
              ) : null
      },
      {
        id: 'tuner',
        label: { intuitive: 'Harmonic Drone', empirical: 'Planetary & Schumann Tuner', frontier: 'Schumann Harmonic Lattice' },
        render: () => renderLegacyModule('tuner')
      },
      {
        id: 'harmonics',
        label: { intuitive: 'Heart Music', empirical: 'Cardiac Harmonics & CGSA', frontier: 'Temperaments & 1/f CGSA' },
        render: () => renderLegacyModule('harmonics')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={{
          intuitive: 'Voice & Sound Biofeedback',
          empirical: 'Acoustic, Voice & Harmonic Biofeedback',
          frontier: 'Vocal Formant, Schumann & Cardiac Musicality Suite'
        }}
        subtitle={{
          intuitive: 'Voice resonance mirror, soothing harmonic drone & heartbeat music',
          empirical: 'Sonic Voice Mirror (YIN/Formants/Cysarz) · Planetary Schumann Tuner · Cardiac Musical Harmonics & CGSA'
        }}
        icon={<Headphones size={16} />}
        tabs={tabs}
      />
    );
  }

  if (suiteId === 'contemplative_lab_suite') {
    const tabs: SuiteTabDefinition[] = [
      {
        id: 'bentov_wave',
        label: { intuitive: 'Chest Pulse Echo', empirical: 'Bentov Standing Wave', frontier: 'Aortic 7 Hz & LV Vortex' },
        render: () => renderLegacyModule('bentov_wave')
      },
      {
        id: 'interoception_lab',
        label: { intuitive: 'Heartbeat Sense', empirical: 'Interoception & Exhale-HEP', frontier: 'Schandry / Whitehead HEP' },
        badge: isIntuitive ? undefined : 'Exhale-HEP',
        render: () => renderLegacyModule('interoception_lab')
      },
      {
        id: 'time_dilation',
        label: { intuitive: 'Time Perception', empirical: 'Time-Dilation Lab', frontier: 'Cardiac-Phase Psychophysics' },
        render: () => renderLegacyModule('time_dilation')
      },
      {
        id: 'prestimulus_lab',
        label: { intuitive: 'Heart Hunch Check', empirical: 'Pre-Stimulus & IG Oracle', frontier: 'Anticipatory HRV & IG PP' },
        render: () => renderLegacyModule('prestimulus_lab'),
        footer: isIntuitive
          ? undefined
          : () => <OracleInverseGaussianPanel oracle={oracle} isDarkMode={isDarkMode} />
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={{
          intuitive: 'Contemplative & Interoception Lab',
          empirical: 'Contemplative & Psychophysics Lab',
          frontier: 'Bentov, Exhale-Gated HEP, Time-Dilation & Oracle Lab'
        }}
        subtitle={{
          intuitive: 'Standing pulse wave, heartbeat awareness, time feel & intuition practice',
          empirical: 'Bentov 7 Hz Standing Wave · Exhale-Gated Interoception (PMC11016802) · Time-Dilation · Pre-Stimulus + Inverse Gaussian Oracle'
        }}
        icon={<Moon size={16} />}
        tabs={tabs}
      />
    );
  }

  if (suiteId === 'frontier_3d_suite') {
    const tabs: SuiteTabDefinition[] = [
      {
        id: 'hvmb_heart',
        label: { intuitive: '3D Twisting Heart', empirical: '3D HVMB Myocardial Band', frontier: 'Torrent-Guasp Helical Torsion' },
        render: () => renderLegacyModule('hvmb_heart')
      },
      {
        id: 'mcg_dipole',
        label: { intuitive: 'Magnetic Field', empirical: 'MCG Dipole Simulator', frontier: 'MCG & Vector Potential' },
        render: () => renderLegacyModule('mcg_dipole')
      },
      {
        id: 'heart_dna',
        label: { intuitive: 'Harmonic Braid', empirical: 'Heart-DNA Harmonic Braid', frontier: 'Phi Cascade & Cepstrum' },
        render: () => renderLegacyModule('heart_dna')
      },
      {
        id: 'bioinfo_carrier',
        label: { intuitive: 'Four Heart Views', empirical: '4-Channel Bio-Info Carrier', frontier: 'ECG·SCG·PPG·Torsion Matrix' },
        render: () => renderLegacyModule('bioinfo_carrier')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={{
          intuitive: '3D Heart & Field Visualizers',
          empirical: 'Frontier 3D Biophysics & Field Suite',
          frontier: 'HVMB 3D Torsion, MCG Dipole, Phi Braid & 4-Channel Carrier'
        }}
        subtitle={{
          intuitive: 'Interactive 3D heart twist, magnetic field glow & harmonic rhythm braid',
          empirical: '3D Helical Ventricular Band · MCG Magnetic Dipole · Heart-DNA Harmonic Braid · 4-Channel Bio-Info Matrix'
        }}
        icon={<Sparkles size={16} />}
        tabs={tabs}
      />
    );
  }

  if (suiteId === 'dyadic_memory_suite') {
    const tabs: SuiteTabDefinition[] = [
      {
        id: 'coherence_memory',
        label: { intuitive: 'My Rhythm Memory', empirical: 'Adaptive Coherence Memory', frontier: 'Empirical-Bayes Cadence' },
        render: () => renderLegacyModule('coherence_memory')
      },
      {
        id: 'dyadic_sync',
        label: { intuitive: 'Two-Heart Sync', empirical: 'Dyadic Two-Heart Sync', frontier: 'Interpersonal PLV Sync' },
        render: () => renderLegacyModule('dyadic_sync')
      },
      {
        id: 'space_weather',
        label: { intuitive: 'Space Weather', empirical: 'NOAA Space Weather & Kp', frontier: 'Geomagnetic Geo-HRV' },
        render: () => renderLegacyModule('space_weather')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={{
          intuitive: 'Personal Memory, Partner Sync & Space Weather',
          empirical: 'Dyadic Sync, Space Weather & Personal Memory',
          frontier: 'Circadian Memory, Interpersonal PLV & Geomagnetic Suite'
        }}
        subtitle={{
          intuitive: 'Personal calm journal, two-heart partner sync & solar activity watch',
          empirical: 'Empirical-Bayes Personal Cadence & Circadian Baselines · Two-Heart Dyadic Sync · Live NOAA Kp Geo-HRV Journal'
        }}
        icon={<Globe size={16} />}
        tabs={tabs}
      />
    );
  }

  // diagnostics_telemetry_suite
  const ml = diagnostics.mlFeatures;
  const tabs: SuiteTabDefinition[] = [
    {
      id: 'telemetry',
      label: { intuitive: 'Strap & Signal Quality', empirical: 'Hardware Telemetry & SQI', frontier: 'Kamath Sanitizer & HRT' },
      render: () => renderLegacyModule('telemetry'),
      footer: isIntuitive
        ? undefined
        : () => <SomaticStepAndVascularRescuedStrip metrics={diagnostics} isDarkMode={isDarkMode} />
    },
    {
      id: 'diagnostics',
      label: { intuitive: 'All Raw Numbers', empirical: 'Master Raw DSP Diagnostics', frontier: 'Full 204-Field DSP Core' },
      render: () => renderLegacyModule('diagnostics'),
      footer: isIntuitive
        ? undefined
        : () =>
            ml ? (
              <div className={smallBannerCls(isDarkMode)}>
                <span>
                  {`Raw Signal ML Kinematics: ZCR(ACC ${ml.zcrAcc.toFixed(2)} / ECG ${ml.zcrEcg.toFixed(2)}) · Kurt(ACC ${ml.kurtosisAcc.toFixed(2)} / ECG ${ml.kurtosisEcg.toFixed(2)})`}
                </span>
                <span className="text-slate-500">
                  {`Skew(${ml.skewAcc.toFixed(2)} / ${ml.skewEcg.toFixed(2)}) · Jerk ${ml.jerkMetric.toFixed(2)}`}
                </span>
              </div>
            ) : null
    }
  ];

  return (
    <ConsolidatedSuiteShell
      {...shellProps}
      title={{
        intuitive: 'Signal Quality & Raw Sensor Data',
        empirical: 'System Diagnostics & Hardware Telemetry',
        frontier: 'BLE/PMD Acquisition, Kamath Sanitizer & Raw DSP Inspector'
      }}
      subtitle={{
        intuitive: 'Chest strap connection status, signal clarity check & live sensor readouts',
        empirical: 'Polar H10 BLE/PMD Telemetry · Kamath Beat Sanitizer & HRT · Dynamic Signal Quality · Raw 204-Field DSP Inspector'
      }}
      icon={<Cpu size={16} />}
      tabs={tabs}
    />
  );
};
