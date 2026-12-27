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
import { MODULE_MAP } from '../../config/moduleCatalog';
import { getModuleIntuitiveCopy } from '../../data/moduleIntuitiveCopy';
import { useLens } from '../shared/lens';
import { useCalmSnapshot } from '../../hooks/useCalmReadout';

const suiteTitleFor = (suiteId: string, frontier: string) => ({
  intuitive: getModuleIntuitiveCopy(suiteId)?.title ?? MODULE_MAP[suiteId]?.shortTitle ?? suiteId,
  empirical: MODULE_MAP[suiteId]?.shortTitle ?? suiteId,
  frontier
});

const tabLabelFor = (tabId: string, frontier: string, empiricalFallback?: string) => {
  const empirical = empiricalFallback ?? MODULE_MAP[tabId]?.shortTitle ?? tabId;
  return {
    intuitive: getModuleIntuitiveCopy(tabId)?.title ?? empirical,
    empirical,
    frontier
  };
};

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
  diagnostics: liveDiagnostics,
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
  // Badges and banner strips only print; the instruments themselves get their data live
  const diagnostics = useCalmSnapshot(liveDiagnostics);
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
        label: tabLabelFor('vagal_dynamics', 'Vagal Wave Surfer'),
        badge: !isIntuitive && prsa?.ready ? `DC ${prsa.dcMs.toFixed(1)}` : undefined,
        render: () => renderLegacyModule('vagal_dynamics')
      },
      {
        id: 'polyvagal',
        label: tabLabelFor('polyvagal', 'Bivariate & PID'),
        badge:
          !isIntuitive && diagnostics.highOrderInfo?.ready
            ? `${diagnostics.highOrderInfo.oInfoNats >= 0 ? '+' : ''}${diagnostics.highOrderInfo.oInfoNats.toFixed(2)}`
            : undefined,
        render: () => renderLegacyModule('polyvagal')
      },
      {
        id: 'poincare',
        label: tabLabelFor('poincare', 'HRVF & Esperer'),
        badge: !isIntuitive && diagnostics.poincareExtended?.ready ? diagnostics.poincareExtended.espererClass : undefined,
        render: () => renderLegacyModule('poincare'),
        footer: isIntuitive
          ? undefined
          : () =>
              diagnostics.poincareExtended?.ready && diagnostics.poincareExtended.espererDescription ? (
                <div className={smallBannerCls(isDarkMode)}>
                  <span>
                    <strong className="text-cyan-700 dark:text-cyan-400">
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
        label: tabLabelFor('lens', 'Wavefront Continuity'),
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
        label: tabLabelFor('hysteresis', 'Baroreflex Asymmetry'),
        render: () => renderLegacyModule('hysteresis')
      },
      {
        id: 'vagal_age',
        label: tabLabelFor('vagal_age', 'Autonomic Longevity'),
        render: () => renderLegacyModule('vagal_age')
      },
      {
        id: 'neuro',
        label: tabLabelFor('neuro', 'Cognitive-Vagal Flow'),
        render: () => renderLegacyModule('neuro'),
        footer: isIntuitive
          ? undefined
          : () =>
              diagnostics.cognitive ? (
                <div className={smallBannerCls(isDarkMode)}>
                  <span>
                    {'Neuro-Cardiac Flow Coherence: '}
                    <strong className="text-cyan-700 dark:text-cyan-400">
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
        label: tabLabelFor('reflex_battery', 'Autonomic Reflex Battery', 'Provocative Reflex Battery'),
        badge: isIntuitive ? undefined : '5 Steps',
        render: () => (
          <ProvocativeReflexBattery
            metrics={liveDiagnostics}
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
        title={suiteTitleFor('master_vagal_hub', 'Master Vagal, Bivariate & Network Autonomic Hub')}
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
        label: tabLabelFor('mayer', 'Mayer Resonator'),
        render: () => renderLegacyModule('mayer')
      },
      {
        id: 'resonance',
        label: tabLabelFor('resonance', 'PB-RSA Sweeper'),
        render: () => renderLegacyModule('resonance')
      },
      {
        id: 'spectral',
        label: tabLabelFor('spectral', 'TFD / ICI / CGSA'),
        render: () => renderLegacyModule('spectral')
      },
      {
        id: 'cardiopulmonary',
        label: tabLabelFor('cardiopulmonary', 'ARX · CPC · TE/PSI'),
        render: () => renderLegacyModule('cardiopulmonary'),
        footer: isIntuitive
          ? undefined
          : () => <CardioCausalRescuedPanel metrics={diagnostics} isDarkMode={isDarkMode} />
      },
      {
        id: 'pacer',
        label: tabLabelFor('pacer', 'Resonant Breath Studio'),
        render: () => renderLegacyModule('pacer')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={suiteTitleFor('resonance_suite', 'Baroreflex Resonance, Time-Frequency & ARX Suite')}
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
        label: tabLabelFor('ecg', 'ECG · QTVI · EDR'),
        render: () => renderLegacyModule('ecg')
      },
      {
        id: 'pulse',
        label: tabLabelFor('pulse', 'Beat-to-Beat IBI'),
        render: () => renderLegacyModule('pulse')
      },
      {
        id: 'alternans',
        label: tabLabelFor('alternans', 'MMA TWA & QTVI'),
        render: () => renderLegacyModule('alternans')
      },
      {
        id: 'loop',
        label: tabLabelFor('loop', 'VCG & Baselli 4-Pole'),
        render: () => renderLegacyModule('loop')
      },
      {
        id: 'carrier',
        label: tabLabelFor('carrier', 'AM Carrier & EDR'),
        render: () => renderLegacyModule('carrier')
      },
      {
        id: 'strata',
        label: tabLabelFor('strata', 'Wavelet & Cosinor/CWT'),
        render: () => renderLegacyModule('strata'),
        footer: isIntuitive
          ? undefined
          : () =>
              diagnostics.oddBeats && diagnostics.oddBeats.beats >= 5 ? (
                <div className={smallBannerCls(isDarkMode)}>
                  <span>
                    Aberrant QRS Morphology:{' '}
                    <strong className={diagnostics.oddBeats.odd > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}>
                      {diagnostics.oddBeats.odd} of the last {diagnostics.oddBeats.beats} beats
                    </strong>
                  </span>
                  <span className="text-slate-500">r &lt; 0.8 against the common beat, or height off by 40%</span>
                </div>
              ) : null
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={suiteTitleFor('clinical_ecg_suite', 'Electrophysiology, Repolarization & Chronobiology Suite')}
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
        label: tabLabelFor('resilience', 'Multiscale Criticality'),
        render: () => renderLegacyModule('resilience'),
        footer: isIntuitive ? undefined : () => <MaestriFrontierPanel metrics={diagnostics} />
      },
      {
        id: 'lorenz',
        label: tabLabelFor('lorenz', 'Takens Info Flow'),
        render: () => renderLegacyModule('lorenz')
      },
      {
        id: 'recurrence',
        label: tabLabelFor('recurrence', 'RQA & Visibility Graph'),
        render: () => renderLegacyModule('recurrence'),
        footer: isIntuitive
          ? undefined
          : () => <SymbolicAndTopologyPanel metrics={diagnostics} isDarkMode={isDarkMode} />
      },
      {
        id: 'distribution',
        label: tabLabelFor('distribution', 'RR Topology & Stress'),
        render: () => renderLegacyModule('distribution')
      },
      {
        id: 'syntropy_wave',
        label: tabLabelFor('syntropy_wave', 'Negentropy & Asymmetry'),
        render: () => renderLegacyModule('syntropy_wave')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={suiteTitleFor('nonlinear_suite', 'DDFA, DistEn, Takens, RQA, Symbolic & Criticality Suite')}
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
        label: tabLabelFor('seismic', 'SCG Valve Kinematics'),
        render: () => renderLegacyModule('seismic')
      },
      {
        id: 'spark',
        label: tabLabelFor('spark', 'Electromechanical PEP'),
        render: () => renderLegacyModule('spark')
      },
      {
        id: 'vascular',
        label: tabLabelFor('vascular', 'PTT · Baselli · PRV Guard'),
        render: () => renderLegacyModule('vascular'),
        footer: isIntuitive
          ? undefined
          : () => <SomaticStepAndVascularRescuedStrip metrics={diagnostics} isDarkMode={isDarkMode} />
      },
      {
        id: 'biomechanical',
        label: tabLabelFor('biomechanical', 'Thoracic Kinematics'),
        render: () => renderLegacyModule('biomechanical'),
        footer: isIntuitive
          ? undefined
          : () => <SomaticStepAndVascularRescuedStrip metrics={diagnostics} isDarkMode={isDarkMode} />
      },
      {
        id: 'zeropoint',
        label: tabLabelFor('zeropoint', 'Diastolic Rest-Point'),
        render: () => renderLegacyModule('zeropoint')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={suiteTitleFor('mechanics_somatic_suite', 'Electromechanical SCG/PEP, Hemodynamics & Somatic Suite')}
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
        label: tabLabelFor('sonic', 'Formants & Cysarz Sync'),
        render: () => renderLegacyModule('sonic'),
        footer: isIntuitive
          ? undefined
          : () =>
              cp?.ready ? (
                <div className={smallBannerCls(isDarkMode)}>
                  <span>
                    Cysarz Vocalization Cardiorespiratory Sync:{' '}
                    <strong className="text-cyan-700 dark:text-cyan-400">{cp.vocalizationSyncScore.toFixed(0)}/100</strong>
                  </span>
                  <span className={cp.speechConfoundActive ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}>
                    {cp.speechConfoundActive
                      ? 'Speech Confound Active (resting HF/LF gated)'
                      : 'Quiet / Vocal Sync Clean'}
                  </span>
                </div>
              ) : null
      },
      {
        id: 'tuner',
        label: tabLabelFor('tuner', 'Schumann Harmonic Lattice'),
        render: () => renderLegacyModule('tuner')
      },
      {
        id: 'harmonics',
        label: tabLabelFor('harmonics', 'Temperaments & 1/f CGSA'),
        render: () => renderLegacyModule('harmonics')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={suiteTitleFor('acoustic_harmonic_suite', 'Vocal Formant, Schumann & Cardiac Musicality Suite')}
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
        label: tabLabelFor('bentov_wave', 'Aortic 7 Hz & LV Vortex'),
        render: () => renderLegacyModule('bentov_wave')
      },
      {
        id: 'interoception_lab',
        label: tabLabelFor('interoception_lab', 'Schandry / Whitehead HEP'),
        badge: isIntuitive ? undefined : 'Exhale-HEP',
        render: () => renderLegacyModule('interoception_lab')
      },
      {
        id: 'time_dilation',
        label: tabLabelFor('time_dilation', 'Cardiac-Phase Psychophysics'),
        render: () => renderLegacyModule('time_dilation')
      },
      {
        id: 'prestimulus_lab',
        label: tabLabelFor('prestimulus_lab', 'Presentiment & Heart Field'),
        render: () => renderLegacyModule('prestimulus_lab'),
        footer: isIntuitive
          ? undefined
          : () => <OracleInverseGaussianPanel oracle={oracle} isDarkMode={isDarkMode} />
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={suiteTitleFor('contemplative_lab_suite', 'Bentov, Exhale-Gated HEP, Time-Dilation & Oracle Lab')}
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
        label: tabLabelFor('hvmb_heart', 'Torrent-Guasp Helical Torsion'),
        render: () => renderLegacyModule('hvmb_heart')
      },
      {
        id: 'mcg_dipole',
        label: tabLabelFor('mcg_dipole', 'MCG & Vector Potential'),
        render: () => renderLegacyModule('mcg_dipole')
      },
      {
        id: 'heart_dna',
        label: tabLabelFor('heart_dna', 'Phi Cascade & Cepstrum'),
        render: () => renderLegacyModule('heart_dna')
      },
      {
        id: 'bioinfo_carrier',
        label: tabLabelFor('bioinfo_carrier', 'ECG·SCG·PPG·Torsion Matrix'),
        render: () => renderLegacyModule('bioinfo_carrier')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={suiteTitleFor('frontier_3d_suite', 'HVMB 3D Torsion, MCG Dipole, Phi Braid & 4-Channel Carrier')}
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
        label: tabLabelFor('coherence_memory', 'Empirical-Bayes Cadence'),
        render: () => renderLegacyModule('coherence_memory')
      },
      {
        id: 'dyadic_sync',
        label: tabLabelFor('dyadic_sync', 'Interpersonal PLV Sync'),
        render: () => renderLegacyModule('dyadic_sync')
      },
      {
        id: 'space_weather',
        label: tabLabelFor('space_weather', 'Geomagnetic Geo-HRV'),
        render: () => renderLegacyModule('space_weather')
      }
    ];

    return (
      <ConsolidatedSuiteShell
        {...shellProps}
        title={suiteTitleFor('dyadic_memory_suite', 'Circadian Memory, Interpersonal PLV & Geomagnetic Suite')}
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
      label: tabLabelFor('telemetry', 'Kamath Sanitizer & HRT'),
      render: () => renderLegacyModule('telemetry'),
      footer: isIntuitive
        ? undefined
        : () => <SomaticStepAndVascularRescuedStrip metrics={diagnostics} isDarkMode={isDarkMode} />
    },
    {
      id: 'diagnostics',
      label: tabLabelFor('diagnostics', 'Full 204-Field DSP Core'),
      render: () => renderLegacyModule('diagnostics'),
      footer: isIntuitive
        ? undefined
        : () =>
            ml ? (
              <div className={smallBannerCls(isDarkMode)}>
                <span>
                  {`Raw Signal Shape: ZCR(ACC ${ml.zcrAcc.toFixed(2)} / ECG ${ml.zcrEcg.toFixed(2)}) · Kurt(ACC ${ml.kurtosisAcc.toFixed(2)} / ECG ${ml.kurtosisEcg.toFixed(2)})`}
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
      title={suiteTitleFor('diagnostics_telemetry_suite', 'BLE/PMD Acquisition, Kamath Sanitizer & Raw DSP Inspector')}
      subtitle={{
        intuitive: 'Chest strap connection status, signal clarity check & live sensor readouts',
        empirical: 'Polar H10 BLE/PMD Telemetry · Kamath Beat Sanitizer & HRT · Dynamic Signal Quality · Raw 204-Field DSP Inspector'
      }}
      icon={<Cpu size={16} />}
      tabs={tabs}
    />
  );
};
