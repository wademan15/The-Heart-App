import React, { useContext } from 'react';
import { GlobalLensContext } from '../../shared/DualLensCard';
import type { DiagnosticsMetrics, OracleMetrics } from '../../../types';
import { useCalmSnapshot } from '../../../hooks/useCalmReadout';
import { HrCorrectionToggleStrip, MaestriFrontierPanel } from './ResearchTelemetryStrips';

const boxCls = (isDarkMode: boolean) =>
  `p-3 rounded-xl border ${
    isDarkMode
      ? 'bg-slate-900/55 border-slate-800/90 text-slate-200'
      : 'bg-slate-50 border-slate-200 text-slate-800'
  }`;

const cellCls = (isDarkMode: boolean) =>
  `p-2 rounded-lg border ${
    isDarkMode
      ? 'bg-slate-950/55 border-slate-800/80'
      : 'bg-white border-slate-200'
  }`;

/** Small boxes with a label, a reading and one line below it. */
const ReadingCells: React.FC<{
  cells: [label: string, value: string, tone: string, note?: string][];
  isDarkMode: boolean;
  className: string;
}> = ({ cells, isDarkMode, className }) => (
  <div className={`grid gap-2 text-xs font-mono tabular-nums ${className}`}>
    {cells.map(([label, value, tone, note]) => (
      <div key={label} className={cellCls(isDarkMode)}>
        <div className="text-[10px] text-slate-500">{label}</div>
        <div className={`font-semibold mt-0.5 ${tone}`}>{value}</div>
        {note && <div className="text-[10px] text-slate-500 mt-0.5">{note}</div>}
      </div>
    ))}
  </div>
);

/**
 * Master Vagal Clinical Strip:
 * Elevates HDIG Point-Process BAND Sympathetic/Vagal drive, Short-Term PRSA clinical
 * DC/AC alerts (<=7 ms / >=-7 ms), Costa HRF PIP/IALS/PSS/PAS + Paradox flag,
 * Porges-Bohrer RSA, and Sacha HR-Corrected HRV out of Diagnostics into the Master Vagal Hub.
 */
export const HdigAndPrsaClinicalStrip: React.FC<{
  metrics: DiagnosticsMetrics;
  isDarkMode?: boolean;
}> = ({ metrics: liveMetrics, isDarkMode = true }) => {
  const metrics = useCalmSnapshot(liveMetrics);
  const { globalLens } = useContext(GlobalLensContext);
  const plain = globalLens === 'INTUITIVE';
  const hdig = metrics.hdigPointProcess;
  const prsa = metrics.shortTermPrsa;
  const hrf = metrics.costaHrf;
  const pb = metrics.porgesBohrerRsa;

  return (
    <div className="space-y-2.5">
      <div className={`${boxCls(isDarkMode)} space-y-2.5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold">
            {plain
              ? 'Autonomic Command Readout (Vagal Brake, Stress Drive & Fragmentation)'
              : 'HDIG Point-Process BAND · Short-Term PRSA (DC/AC) · Costa HRF · Porges-Bohrer RSA'}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
            {prsa?.ready && prsa.dcClinicalAlert && (
              <span className="px-1.5 py-0.5 rounded border border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-400">
                PRSA DC &lt;= 4.5 ms
              </span>
            )}
            {prsa?.ready && prsa.acClinicalAlert && (
              <span className="px-1.5 py-0.5 rounded border border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-400">
                PRSA AC &gt;= -4.5 ms
              </span>
            )}
            {hrf?.ready && hrf.paradoxFlag && (
              <span
                className="px-1.5 py-0.5 rounded border border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-400"
                title={hrf.paradoxReason}
              >
                HRF Paradox Detected
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
          {/* HDIG Point-Process BAND */}
          <div className={cellCls(isDarkMode)}>
            <div className="text-[10px] text-slate-500 flex items-center justify-between gap-1">
              <span>{plain ? 'Live Brake vs. Gas (HDIG)' : 'HDIG BAND (Vagal / Symp)'}</span>
              {hdig?.sympatheticGatedSlowBreath && (
                <span className="px-1 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[9px]" title="Slow breathing (<9 bpm) moves RSA into LF; sympathetic LF ratio is adjusted quietly.">
                  {plain ? 'Slow-breath adjusted' : 'Slow-breath LF shift'}
                </span>
              )}
            </div>
            <div className="font-semibold text-cyan-700 dark:text-cyan-400 mt-0.5">
              {hdig?.ready
                ? hdig.sympatheticGatedSlowBreath
                  ? `${hdig.bandVagal.toFixed(0)} / ${plain ? 'Slow breath' : 'LF shifted (<9 bpm)'}`
                  : `${hdig.bandVagal.toFixed(0)} / ${hdig.bandSympathetic.toFixed(0)}`
                : '--'}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {hdig?.ready
                ? `u=${hdig.instMeanRrMs.toFixed(0)}ms · var=${hdig.instVarianceMs2.toFixed(0)} · KS=${(hdig.ksGoodnessFit * 100).toFixed(0)}%`
                : 'Inst LF/HF buffering'}
            </div>
            {hdig?.ready && (
              <div className="text-[9px] text-slate-500">
                iLF {hdig.instLfPower.toFixed(0)} · iHF {hdig.instHfPower.toFixed(0)}
              </div>
            )}
          </div>

          {/* Short-Term PRSA Clinical DC/AC */}
          <div className={cellCls(isDarkMode)}>
            <div className="text-[10px] text-slate-500">
              {plain ? 'Vagal Brake / Gas (PRSA)' : 'Short-Term PRSA DC / AC'}
            </div>
            <div className="font-semibold mt-0.5">
              <span className={prsa?.dcClinicalAlert ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}>
                {prsa?.ready ? `${prsa.dcMs.toFixed(2)}` : '--'}
              </span>
              <span className="text-slate-500"> / </span>
              <span className={prsa?.acClinicalAlert ? 'text-amber-700 dark:text-amber-400' : 'text-cyan-700 dark:text-cyan-400'}>
                {prsa?.ready ? `${prsa.acMs.toFixed(2)} ms` : '--'}
              </span>
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {prsa?.ready
                ? `${prsa.anchorCount} anchors · ${prsa.windowBeats} NN`
                : 'Buffering anchors'}
            </div>
          </div>

          {/* Costa HRF (Kamath-Gated) */}
          <div className={cellCls(isDarkMode)}>
            <div className="text-[10px] text-slate-500">
              {plain ? 'Beat Smoothness (Costa HRF)' : 'Costa HRF (PIP · PAS · PSS)'}
            </div>
            <div className={`font-semibold mt-0.5 ${hrf?.paradoxFlag ? 'text-rose-700 dark:text-rose-400' : 'text-teal-700 dark:text-teal-400'}`}>
              {hrf?.ready
                ? `${hrf.pip.toFixed(0)}% · ${hrf.pas.toFixed(0)}% · ${hrf.pss.toFixed(0)}%`
                : '--'}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {hrf?.ready
                ? `IALS ${hrf.ials.toFixed(2)} · K-rep A:${hrf.kamathTypeARepaired} B:${hrf.kamathTypeBRepaired} (${hrf.validNnPct.toFixed(0)}%)`
                : 'Buffering Kamath NN'}
            </div>
          </div>

          {/* Porges-Bohrer RSA */}
          <div className={cellCls(isDarkMode)}>
            <div className="text-[10px] text-slate-500 flex items-center justify-between gap-1">
              <span>{plain ? 'Filtered Breath Wave (PB-RSA)' : 'Porges-Bohrer RSA · SG Cubic'}</span>
              {pb?.rsaInLfBand && (
                <span className="px-1 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 text-[9px]">
                  Adaptive LF-RSA
                </span>
              )}
            </div>
            <div className="font-semibold text-violet-700 dark:text-violet-400 mt-0.5">
              {pb?.ready ? `${pb.pbRsaLnMs2.toFixed(2)} ln(ms²)` : '--'}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {pb?.ready
                ? `P2T ${pb.p2tRsaMs.toFixed(0)} ms · drift -${pb.driftRemovedPct.toFixed(0)}%${
                    pb.activeRsaBandHz ? ` · [${pb.activeRsaBandHz[0]}-${pb.activeRsaBandHz[1]}Hz]` : ''
                  }`
                : 'Savitzky-Golay cubic'}
            </div>
          </div>
        </div>
      </div>

      <HrCorrectionToggleStrip metrics={metrics} compact />
    </div>
  );
};

/**
 * Rescued Symbolic Dynamics (Porta 0V/1V/2V + LZC), Horizontal Visibility Graph Topology,
 * RQA lamZ, and Maestri Non-Redundant Nonlinear Suite for the Nonlinear & Complexity Suite.
 */
export const SymbolicAndTopologyPanel: React.FC<{
  metrics: DiagnosticsMetrics;
  isDarkMode?: boolean;
}> = ({ metrics: liveMetrics, isDarkMode = true }) => {
  const metrics = useCalmSnapshot(liveMetrics);
  const { globalLens } = useContext(GlobalLensContext);
  const plain = globalLens === 'INTUITIVE';
  const sym = metrics.symbolic;
  const top = metrics.topology;
  const rqa = metrics.rqa;
  const maestri = metrics.maestriNonlinear;

  return (
    <div className="space-y-3">
      <div className={`${boxCls(isDarkMode)} space-y-2.5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold">
            {plain
              ? 'Pattern Complexity & Network Structure (Symbolic & Visibility Graph)'
              : 'Porta Symbolic Dynamics (0V/1V/2V, LZC) · Visibility Graph Topology · RQA Surrogates'}
          </div>
          {rqa && typeof rqa.lamZ === 'number' && Number.isFinite(rqa.lamZ) && (
            <span className="text-[10px] font-mono text-cyan-700 dark:text-cyan-400">
              RQA LAM z = {rqa.lamZ >= 0 ? '+' : ''}{rqa.lamZ.toFixed(2)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
          <div className={cellCls(isDarkMode)}>
            <div className="text-[10px] text-slate-500">
              {plain ? 'Locked / Mixed / Nimble' : 'Symbolic 0V / 1V / 2V'}
            </div>
            <div className="font-semibold text-cyan-700 dark:text-cyan-400 mt-0.5">
              {sym
                ? `${sym.zeroV.toFixed(0)}% / ${sym.oneV.toFixed(0)}% / ${sym.twoV.toFixed(0)}%`
                : '--'}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {sym ? `Forbidden: ${sym.forbiddenWords} · LZC ${sym.lzc.toFixed(2)}` : 'Needs >=30 beats'}
            </div>
          </div>

          <div className={cellCls(isDarkMode)}>
            <div className="text-[10px] text-slate-500">
              {plain ? 'Graph Connectivity' : 'Visibility Graph Density'}
            </div>
            <div className="font-semibold text-teal-700 dark:text-teal-400 mt-0.5">
              {top ? top.visibilityGraphDensity.toFixed(3) : '--'}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {top ? `Assort ${top.assortativity.toFixed(2)} · RichClub ${top.richClub.toFixed(2)}` : 'Topology idle'}
            </div>
          </div>

          <div className={cellCls(isDarkMode)}>
            <div className="text-[10px] text-slate-500">
              {plain ? 'Asymmetry Tails (SAA)' : 'Maestri SAA R1 / R2'}
            </div>
            <div className="font-semibold text-violet-700 dark:text-violet-400 mt-0.5">
              {maestri?.ready
                ? `${maestri.saaR1.toFixed(1)} / ${maestri.saaR2.toFixed(1)}`
                : '--'}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {maestri?.ready ? `Ratio ${maestri.saaRatio.toFixed(2)} · Zipf exp ${maestri.zipfExponent.toFixed(2)}` : 'Buffering'}
            </div>
          </div>

          <div className={cellCls(isDarkMode)}>
            <div className="text-[10px] text-slate-500">
              {plain ? 'Chaos & Similarity' : 'LLE · Correntropy'}
            </div>
            <div className="font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
              {metrics.lyapunovExponent ? metrics.lyapunovExponent.toFixed(3) : '--'}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Correntropy {metrics.correntropy ? metrics.correntropy.toFixed(3) : '--'}
            </div>
          </div>
        </div>
      </div>

      <MaestriFrontierPanel metrics={metrics} />
    </div>
  );
};

/** Who leads, breath or heart, how much the heart swings per chest motion, and the two reflex delays. */
export const CardioCausalRescuedPanel: React.FC<{
  metrics: DiagnosticsMetrics;
  isDarkMode?: boolean;
}> = ({ metrics: liveMetrics, isDarkMode = true }) => {
  const metrics = useCalmSnapshot(liveMetrics);
  const caus = metrics.causality;
  const bm = metrics.breathMech;
  const arx = metrics.arxRespSplit;
  const peakCohSq = arx?.ready && arx.coherenceSq.length > 0 ? Math.max(...arx.coherenceSq) : 0;

  const cells: [label: string, value: string, tone: string, note: string][] = [
    [
      'Transfer Entropy & PSI',
      caus ? caus.direction.replace(/_/g, ' ') : 'CALIBRATING',
      'text-teal-700 dark:text-teal-400',
      caus ? `TE ${caus.transferEntropy.toFixed(3)} · PSI ${caus.phaseSlopeIndex.toFixed(3)}` : '--'
    ],
    [
      'RSA per Chest Motion · Lissajous',
      bm && bm.rsaGain > 0 ? `${bm.rsaGain.toFixed(1)} ms/mG` : '--',
      'text-violet-700 dark:text-violet-400',
      `RSA ${bm ? `${bm.rsaAmplitude.toFixed(0)} ms` : '--'} · Lissajous ${(metrics.lissajousLock || 0).toFixed(0)}%`
    ],
    [
      'de Boer Delays & Peak K²',
      arx?.ready ? `${arx.deBoerVagalDelaySec.toFixed(2)}s / ${arx.deBoerVascularDelaySec.toFixed(1)}s` : '--',
      'text-amber-700 dark:text-amber-400',
      arx?.ready ? `Peak K² ${peakCohSq.toFixed(2)} · ${arx.gatingWindow.replace(/_/g, ' ')}` : 'Needs chest motion or the pacer'
    ]
  ];

  return (
    <div className={`${boxCls(isDarkMode)} space-y-2.5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold">Transfer Entropy & PSI · Breath Mechanics · de Boer Delays</div>
        {arx?.ready && arx.baroreflexEntrained && (
          <span className="px-1.5 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[10px] font-mono">
            Baroreflex Entrained (K²={peakCohSq.toFixed(2)})
          </span>
        )}
      </div>
      <ReadingCells cells={cells} isDarkMode={isDarkMode} className="grid-cols-1 sm:grid-cols-3" />
    </div>
  );
};

/** When the next beat is expected, and how often the last forecasts came true (services/oracle.ts). */
export const OracleInverseGaussianPanel: React.FC<{
  oracle: OracleMetrics;
  isDarkMode?: boolean;
}> = ({ oracle: liveOracle, isDarkMode = true }) => {
  const oracle = useCalmSnapshot(liveOracle);
  const ready = oracle.scored > 0;
  const cells: [label: string, value: string, tone: string][] = [
    ['IG Mean (mu)', oracle.nextBeatMs > 0 ? `${oracle.nextBeatMs.toFixed(1)} ms` : '--', 'text-cyan-700 dark:text-cyan-400'],
    ['90% Window', ready ? `${oracle.ci90LowMs!.toFixed(0)}–${oracle.ci90HighMs!.toFixed(0)} ms` : '--', 'text-teal-700 dark:text-teal-400'],
    ['Beats Inside', ready ? `${oracle.insideWindow} of ${oracle.scored}` : '--', 'text-violet-700 dark:text-violet-400'],
    ['Shape (lambda)', ready ? `${(oracle.igLambdaMs! / 1000).toFixed(0)} s` : '--', ''],
    ['Hazard at mu', ready ? `${oracle.hazardRateHz!.toFixed(1)} /s` : '--', 'text-amber-700 dark:text-amber-400'],
    ['KS Distance', ready ? `${oracle.ksStat!.toFixed(2)} (max ${oracle.ksLimit!.toFixed(2)})` : '--', '']
  ];

  return (
    <div className={`${boxCls(isDarkMode)} space-y-2`}>
      <div className="text-xs font-semibold">
        Next-Beat Forecast (Adaptive Linear Prediction + Inverse Gaussian Point Process)
      </div>
      <ReadingCells cells={cells} isDarkMode={isDarkMode} className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6" />
    </div>
  );
};

/** Steps, sway, tremor and arterial stiffness, from the strap's motion sensor and the pulse arrival. */
export const SomaticStepAndVascularRescuedStrip: React.FC<{
  metrics: DiagnosticsMetrics;
  isDarkMode?: boolean;
}> = ({ metrics: liveMetrics, isDarkMode = true }) => {
  const metrics = useCalmSnapshot(liveMetrics);
  const step = metrics.stepArtifact;
  const cadence = metrics.gait?.cadence ?? 0;
  const hemo = metrics.hemo;

  const cells: [label: string, value: string, tone: string, note: string][] = [
    [
      'Step & Exercise Lag',
      step?.detected
        ? `${step.cadenceSpm.toFixed(0)} spm (-${step.filteredPowerPct.toFixed(0)}%)`
        : step?.postExerciseLagActive
          ? `Post-Ex ${step.hoursSinceExercise?.toFixed(1) ?? '--'}h`
          : 'Clean / Rest',
      step?.detected || step?.postExerciseLagActive ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400',
      `Load: ${step?.exerciseLoadLabel ?? 'None'}`
    ],
    [
      'Step Cadence',
      cadence > 0 ? `${cadence.toFixed(0)} spm` : '--',
      'text-cyan-700 dark:text-cyan-400',
      `Vertical ${((metrics.verticalOscillation || 0) * 10).toFixed(0)} mG rms`
    ],
    [
      'Sway & Tremor',
      `${(metrics.swayFreq || 0).toFixed(2)} Hz · ${(metrics.microTremor || 0).toFixed(1)} mG`,
      'text-teal-700 dark:text-teal-400',
      metrics.kineticState || 'STILL'
    ],
    [
      'Arterial Stiffness',
      hemo && hemo.stiffnessIndex > 0 ? `SI ${hemo.stiffnessIndex.toFixed(2)}` : '--',
      'text-violet-700 dark:text-violet-400',
      hemo && hemo.stiffnessIndex > 0 ? `PTT ${hemo.pttMs.toFixed(0)} ms` : 'Needs the fingertip pulse'
    ]
  ];

  return (
    <div className={`${boxCls(isDarkMode)} space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold">Step-Frequency Artifact Guard · Cadence · Sway · Arterial Stiffness</div>
        {step?.detected && (
          <span className="px-1.5 py-0.5 rounded border border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-mono">
            Step Harmonic {step.stepFreqHz.toFixed(2)} Hz ({step.cadenceSpm.toFixed(0)} spm)
          </span>
        )}
      </div>

      <ReadingCells cells={cells} isDarkMode={isDarkMode} className="grid-cols-2 sm:grid-cols-4" />
    </div>
  );
};
