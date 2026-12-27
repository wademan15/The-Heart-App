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
              <span className="px-1.5 py-0.5 rounded border border-rose-500/45 bg-rose-500/15 text-rose-400">
                PRSA DC &lt;= 4.5 ms
              </span>
            )}
            {prsa?.ready && prsa.acClinicalAlert && (
              <span className="px-1.5 py-0.5 rounded border border-amber-500/45 bg-amber-500/15 text-amber-400">
                PRSA AC &gt;= -4.5 ms
              </span>
            )}
            {hrf?.ready && hrf.paradoxFlag && (
              <span
                className="px-1.5 py-0.5 rounded border border-rose-500/45 bg-rose-500/15 text-rose-400"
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
                <span className="px-1 rounded bg-amber-500/15 text-amber-400 text-[9px]" title="Slow breathing (<9 bpm) moves RSA into LF; sympathetic LF ratio is adjusted quietly.">
                  {plain ? 'Slow-breath adjusted' : 'Slow-breath LF shift'}
                </span>
              )}
            </div>
            <div className="font-semibold text-cyan-400 mt-0.5">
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
              <span className={prsa?.dcClinicalAlert ? 'text-rose-400' : 'text-emerald-400'}>
                {prsa?.ready ? `${prsa.dcMs.toFixed(2)}` : '--'}
              </span>
              <span className="text-slate-500"> / </span>
              <span className={prsa?.acClinicalAlert ? 'text-amber-400' : 'text-cyan-400'}>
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
            <div className={`font-semibold mt-0.5 ${hrf?.paradoxFlag ? 'text-rose-400' : 'text-teal-400'}`}>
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
                <span className="px-1 rounded bg-cyan-500/15 text-cyan-400 text-[9px]">
                  Adaptive LF-RSA
                </span>
              )}
            </div>
            <div className="font-semibold text-violet-400 mt-0.5">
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
            <span className="text-[10px] font-mono text-cyan-400">
              RQA LAM z = {rqa.lamZ >= 0 ? '+' : ''}{rqa.lamZ.toFixed(2)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
          <div className={cellCls(isDarkMode)}>
            <div className="text-[10px] text-slate-500">
              {plain ? 'Locked / Mixed / Nimble' : 'Symbolic 0V / 1V / 2V'}
            </div>
            <div className="font-semibold text-cyan-400 mt-0.5">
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
            <div className="font-semibold text-teal-400 mt-0.5">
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
            <div className="font-semibold text-violet-400 mt-0.5">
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
            <div className="font-semibold text-amber-400 mt-0.5">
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

/**
 * Rescued Cardiopulmonary & Causal Flow Panel:
 * Surfaces CPC sleep-stability sub-bands (HFC/LFC/eLFC), Directional Transfer Entropy & PSI,
 * Mechanical Breath RSA Gain/Phase Lag, Lissajous Phase Lock, and Baselli/de Boer Baroreflex Delays.
 */
export const CardioCausalRescuedPanel: React.FC<{
  metrics: DiagnosticsMetrics;
  isDarkMode?: boolean;
}> = ({ metrics: liveMetrics, isDarkMode = true }) => {
  const metrics = useCalmSnapshot(liveMetrics);
  const { globalLens } = useContext(GlobalLensContext);
  const plain = globalLens === 'INTUITIVE';
  const cpc = metrics.cpc;
  const caus = metrics.causality;
  const bm = metrics.breathMech;
  const arx = metrics.arxRespSplit;
  const peakCohSq =
    arx?.ready && arx.coherenceSq.length > 0
      ? Math.max(...arx.coherenceSq)
      : 0;

  return (
    <div className={`${boxCls(isDarkMode)} space-y-2.5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold">
          {plain
            ? 'Deep Breath-Heart Direction, Delay & Sleep-Stability Bands'
            : 'CPC Bands (HFC/LFC/eLFC) · Transfer Entropy & PSI · de Boer Delays · Breath Mechanics'}
        </div>
        {arx?.ready && arx.baroreflexEntrained && (
          <span className="px-1.5 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-400 text-[10px] font-mono">
            Baroreflex Entrained (K²={peakCohSq.toFixed(2)})
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">
            {plain ? 'Restorative Coupling (CPC)' : 'CPC HFC / LFC / eLFC'}
          </div>
          <div className="font-semibold text-cyan-400 mt-0.5">
            {cpc
              ? `${cpc.hfc.toFixed(0)} / ${cpc.lfc.toFixed(0)} / ${cpc.elfc.toFixed(0)}`
              : '--'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {cpc ? `Stability ${cpc.sleepStability.toFixed(0)}%` : 'Buffering'}
          </div>
        </div>

        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">
            {plain ? 'Who Leads: Breath or Heart' : 'Transfer Entropy & PSI'}
          </div>
          <div className="font-semibold text-teal-400 mt-0.5">
            {caus ? caus.direction.replace(/_/g, ' ') : 'CALIBRATING'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {caus
              ? `TE ${caus.transferEntropy.toFixed(3)} · PSI ${caus.phaseSlopeIndex.toFixed(3)}`
              : '--'}
          </div>
        </div>

        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">
            {plain ? 'Breath Efficiency & Lock' : 'RSA Gain / Lag · Lissajous'}
          </div>
          <div className="font-semibold text-violet-400 mt-0.5">
            {bm ? `Gain ${bm.rsaGain.toFixed(2)} · Vel ${bm.velocityRatio.toFixed(2)}` : '--'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {bm ? `Phase lag ${bm.rsaPhaseLag.toFixed(0)}°` : '--'} · Lissajous {(metrics.lissajousLock || 0).toFixed(0)}%
          </div>
        </div>

        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">
            {plain ? 'Vagal vs. Vessel Lag' : 'de Boer Delays & Peak K²'}
          </div>
          <div className="font-semibold text-amber-400 mt-0.5">
            {arx?.ready
              ? `${arx.deBoerVagalDelaySec.toFixed(2)}s / ${arx.deBoerVascularDelaySec.toFixed(1)}s`
              : '--'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {arx?.ready ? `Peak K² ${peakCohSq.toFixed(2)} · ${arx.gatingWindow.replace(/_/g, ' ')}` : 'Requires ACC/Pacer'}
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Full Inverse Gaussian Point-Process Oracle Panel (rescues 6 unrendered fields in Pre-Stimulus Lab).
 */
export const OracleInverseGaussianPanel: React.FC<{
  oracle: OracleMetrics;
  isDarkMode?: boolean;
}> = ({ oracle: liveOracle, isDarkMode = true }) => {
  const oracle = useCalmSnapshot(liveOracle);
  const { globalLens } = useContext(GlobalLensContext);
  const plain = globalLens === 'INTUITIVE';
  const hasIg = typeof oracle.igMeanMs === 'number' && Number.isFinite(oracle.igMeanMs) && oracle.igMeanMs > 0;

  return (
    <div className={`${boxCls(isDarkMode)} space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold">
          {plain
            ? 'Next-Beat Probability Window (Inverse Gaussian Forecast)'
            : 'MicroLSTM + Inverse Gaussian Point-Process Forecast (90% CI · Hazard Rate · KS Fit)'}
        </div>
        <span className="text-[10px] font-mono text-cyan-400">
          Confidence {(oracle.confidence * 100).toFixed(0)}%
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono tabular-nums">
        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">IG Mean (mu)</div>
          <div className="font-semibold text-cyan-400">
            {hasIg ? `${oracle.igMeanMs!.toFixed(1)} ms` : `${oracle.nextBeatMs.toFixed(0)} ms`}
          </div>
        </div>
        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">90% Interval</div>
          <div className="font-semibold text-teal-400">
            {hasIg && oracle.ci90LowMs && oracle.ci90HighMs
              ? `${oracle.ci90LowMs.toFixed(0)}–${oracle.ci90HighMs.toFixed(0)} ms`
              : '--'}
          </div>
        </div>
        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">Shape (lambda)</div>
          <div className="font-semibold">
            {hasIg && oracle.igLambdaMs ? `${oracle.igLambdaMs.toFixed(0)} ms` : '--'}
          </div>
        </div>
        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">Hazard Rate</div>
          <div className="font-semibold text-amber-400">
            {hasIg && oracle.hazardRateHz ? `${oracle.hazardRateHz.toFixed(2)} Hz` : '--'}
          </div>
        </div>
        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">Time-Rescaling KS</div>
          <div className="font-semibold text-violet-400">
            {hasIg && oracle.ksGoodnessFit !== undefined
              ? `${(oracle.ksGoodnessFit * 100).toFixed(0)}% (D=${(oracle.ksStat ?? 0).toFixed(2)})`
              : '--'}
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Rescued Somatic, Step-Frequency Artifact, Gait Impact, Vascular Stiffness & Signal Cleanup Strip.
 */
export const SomaticStepAndVascularRescuedStrip: React.FC<{
  metrics: DiagnosticsMetrics;
  isDarkMode?: boolean;
}> = ({ metrics: liveMetrics, isDarkMode = true }) => {
  const metrics = useCalmSnapshot(liveMetrics);
  const { globalLens } = useContext(GlobalLensContext);
  const plain = globalLens === 'INTUITIVE';
  const step = metrics.stepArtifact;
  const gait = metrics.gait;
  const hemo = metrics.hemo;

  return (
    <div className={`${boxCls(isDarkMode)} space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold">
          {plain
            ? 'Motion, Gait Smoothness, Arterial Stiffness & Adaptive Noise Guard'
            : 'Step-Frequency Artifact Guard · Gait Harmonic Ratio · Vascular Stiffness · LMS Cleanup'}
        </div>
        {step?.detected && (
          <span className="px-1.5 py-0.5 rounded border border-amber-500/45 bg-amber-500/15 text-amber-400 text-[10px] font-mono">
            Step Harmonic {step.stepFreqHz.toFixed(2)} Hz ({step.cadenceSpm.toFixed(0)} spm)
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">Step & Exercise Lag</div>
          <div className={`font-semibold mt-0.5 ${step?.detected || step?.postExerciseLagActive ? 'text-amber-400' : 'text-emerald-400'}`}>
            {step?.detected
              ? `${step.cadenceSpm.toFixed(0)} spm (-${step.filteredPowerPct.toFixed(0)}%)`
              : step?.postExerciseLagActive
                ? `Post-Ex ${step.hoursSinceExercise?.toFixed(1) ?? '--'}h`
                : 'Clean / Rest'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Load: {step?.exerciseLoadLabel ?? 'None'}
          </div>
        </div>

        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">Gait L/R Impact & HR</div>
          <div className="font-semibold text-cyan-400 mt-0.5">
            {gait ? `${gait.leftImpact.toFixed(2)} / ${gait.rightImpact.toFixed(2)} g` : '--'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {gait ? `Harmonic Ratio ${gait.harmonicRatio.toFixed(2)} · Vert ${(metrics.verticalOscillation || 0).toFixed(1)}` : '--'}
          </div>
        </div>

        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">Sway & Breath Duty</div>
          <div className="font-semibold text-teal-400 mt-0.5">
            Coh {(metrics.swayCoherence || 0).toFixed(0)}% · Amp {(metrics.swayAmplitude || 0).toFixed(2)}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Inhale Duty {((metrics.inspiratoryDutyCycle || 0) * 100).toFixed(0)}% · {metrics.kineticState || 'IDLE'}
          </div>
        </div>

        <div className={cellCls(isDarkMode)}>
          <div className="text-[10px] text-slate-500">Arterial Stiffness & LMS</div>
          <div className="font-semibold text-violet-400 mt-0.5">
            SI {hemo && hemo.stiffnessIndex > 0 ? hemo.stiffnessIndex.toFixed(2) : '--'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            LMS Noise Cut {(metrics.lmsNoiseReductionDb || 0).toFixed(1)} dB
          </div>
        </div>
      </div>
    </div>
  );
};
