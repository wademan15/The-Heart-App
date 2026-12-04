import React, { useMemo, useState } from 'react';
import type { DiagnosticsMetrics } from '../../../types';
import { computeIciPrecisionTfd } from '../../../services/advancedNeurocardiologyDsp';
import { reconstructBeatsKamath } from '../../../services/beatReconstruction';

/**
 * Per-module Sacha / de Geus HR-Corrected HRV toggle strip.
 */
export const HrCorrectionToggleStrip: React.FC<{
  metrics: DiagnosticsMetrics;
  compact?: boolean;
}> = ({ metrics, compact = false }) => {
  const [corrected, setCorrected] = useState(false);
  const hrc = metrics.hrCorrectedHrv;
  const rmssd = corrected && hrc?.ready ? hrc.correctedRmssd : metrics.rmssd;
  const sdnn = corrected && hrc?.ready ? hrc.correctedSdnn : metrics.sdnn;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0c1119] ${
        compact ? 'px-2.5 py-1.5' : 'p-3'
      }`}
    >
      <div className="flex items-center gap-3 font-mono tabular-nums text-xs">
        <div>
          <span className="text-[10px] uppercase text-slate-500 mr-1.5">
            {corrected ? 'cRMSSD (Sacha)' : 'Raw RMSSD'}
          </span>
          <span className="font-semibold text-cyan-600 dark:text-cyan-400">
            {rmssd > 0 ? `${rmssd.toFixed(1)} ms` : '—'}
          </span>
          {corrected && hrc?.ready && (
            <span className="text-[10px] text-slate-500 ml-1">({hrc.rmssdPerIbiPct.toFixed(2)}% IBI)</span>
          )}
        </div>
        <span className="text-slate-300 dark:text-slate-700">|</span>
        <div>
          <span className="text-[10px] uppercase text-slate-500 mr-1.5">
            {corrected ? 'cSDNN' : 'Raw SDNN'}
          </span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {sdnn > 0 ? `${sdnn.toFixed(1)} ms` : '—'}
          </span>
        </div>
      </div>

      <div className="inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-[11px] font-mono">
        <button
          type="button"
          onClick={() => setCorrected(false)}
          className={`px-2 py-0.5 ${
            !corrected
              ? 'bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-950'
              : 'bg-white dark:bg-slate-900 text-slate-500'
          }`}
        >
          Raw HRV
        </button>
        <button
          type="button"
          onClick={() => setCorrected(true)}
          className={`px-2 py-0.5 ${
            corrected
              ? 'bg-cyan-600 text-white'
              : 'bg-white dark:bg-slate-900 text-slate-500'
          }`}
        >
          HR-Corrected
        </button>
      </div>
    </div>
  );
};

/**
 * Per-module Live CPL vs Offline ICI Precision Mode strip (with auto-TFPF at SNR <= 0 dB).
 */
export const IciPrecisionStrip: React.FC<{
  metrics: DiagnosticsMetrics;
  rrIntervals?: number[];
}> = ({ metrics, rrIntervals = [] }) => {
  const [precisionMode, setPrecisionMode] = useState<'CPL_LIVE' | 'ICI_OFFLINE'>('CPL_LIVE');

  const display = useMemo(() => {
    if (precisionMode === 'ICI_OFFLINE') {
      const cleanNn = rrIntervals.length >= 28 ? reconstructBeatsKamath(rrIntervals).nnIntervals : [];
      if (cleanNn.length >= 28) {
        const res = computeIciPrecisionTfd(cleanNn, { mode: 'ICI_OFFLINE' });
        return {
          ready: res.ready,
          sourceTag: `Offline ICI (Kamath NN=${cleanNn.length})`,
          lagLabel: 'Adaptive Lag h*',
          lagVal: `${res.adaptiveLagWindow} samp`,
          lfFreqHz: res.lfFreqHz,
          hfFreqHz: res.hfFreqHz,
          mseText: `${res.estimatedMseLf.toExponential(1)} / ${res.estimatedMseHf.toExponential(1)}`,
          mseLabel: 'Est. MSE (LF / HF)',
          snrDb: res.snrDb,
          tfpfApplied: res.tfpfApplied
        };
      }
      return {
        ready: false,
        sourceTag: 'Offline ICI (buffering >=28 Kamath NN)',
        lagLabel: 'Adaptive Lag h*',
        lagVal: '--',
        lfFreqHz: 0,
        hfFreqHz: 0,
        mseText: '--',
        mseLabel: 'Est. MSE (LF / HF)',
        snrDb: 0,
        tfpfApplied: false
      };
    }

    // CPL_LIVE: prefer true MBD + 10-Connected CPL ridge output instead of duplicating ICI
    const mbd = metrics.mbdCpl;
    if (mbd?.ready) {
      return {
        ready: true,
        sourceTag: 'Live MBD + 10-Connected CPL',
        lagLabel: 'MBD Lag Window',
        lagVal: `${mbd.lagWindow} samp`,
        lfFreqHz: mbd.currentLfHz,
        hfFreqHz: mbd.currentHfHz,
        mseText: `${mbd.currentLfAmpMs.toFixed(1)} / ${mbd.currentHfAmpMs.toFixed(1)} ms`,
        mseLabel: 'Ridge Amp (LF / HF)',
        snrDb: mbd.snrDb,
        tfpfApplied: mbd.tfpfApplied
      };
    }
    const fallback = metrics.iciPrecision;
    if (fallback?.ready) {
      return {
        ready: true,
        sourceTag: 'Live CPL (ICI fallback)',
        lagLabel: 'Adaptive Lag h*',
        lagVal: `${fallback.adaptiveLagWindow} samp`,
        lfFreqHz: fallback.lfFreqHz,
        hfFreqHz: fallback.hfFreqHz,
        mseText: `${fallback.estimatedMseLf.toExponential(1)} / ${fallback.estimatedMseHf.toExponential(1)}`,
        mseLabel: 'Est. MSE (LF / HF)',
        snrDb: fallback.snrDb,
        tfpfApplied: fallback.tfpfApplied
      };
    }
    return {
      ready: false,
      sourceTag: 'Live MBD + CPL (calibrating)',
      lagLabel: 'MBD Lag Window',
      lagVal: '--',
      lfFreqHz: 0,
      hfFreqHz: 0,
      mseText: '--',
      mseLabel: 'Ridge Amp (LF / HF)',
      snrDb: 0,
      tfpfApplied: false
    };
  }, [precisionMode, rrIntervals, metrics.mbdCpl, metrics.iciPrecision]);

  return (
    <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119] space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Time-Frequency Estimator · Live CPL vs. Dong Offline ICI
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {display.sourceTag} · Auto-TFPF at SNR &lt;= 0 dB · Kamath-sanitized NN input.
          </div>
        </div>
        <div className="inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-[11px] font-mono">
          <button
            type="button"
            onClick={() => setPrecisionMode('CPL_LIVE')}
            className={`px-2.5 py-1 ${
              precisionMode === 'CPL_LIVE'
                ? 'bg-cyan-600 text-white'
                : 'bg-white dark:bg-slate-900 text-slate-500'
            }`}
          >
            Live CPL
          </button>
          <button
            type="button"
            onClick={() => setPrecisionMode('ICI_OFFLINE')}
            className={`px-2.5 py-1 ${
              precisionMode === 'ICI_OFFLINE'
                ? 'bg-amber-600 text-white'
                : 'bg-white dark:bg-slate-900 text-slate-500'
            }`}
          >
            Offline ICI
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono tabular-nums">
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">{display.lagLabel}</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {display.ready ? display.lagVal : '--'}
          </div>
        </div>
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">LF / HF Peak</div>
          <div className="font-semibold text-cyan-600 dark:text-cyan-400">
            {display.ready
              ? `${display.lfFreqHz.toFixed(3)} / ${display.hfFreqHz.toFixed(3)} Hz`
              : '--'}
          </div>
        </div>
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">{display.mseLabel}</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {display.ready ? display.mseText : '--'}
          </div>
        </div>
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">Signal SNR</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {display.ready ? `${display.snrDb.toFixed(1)} dB` : '--'}
          </div>
        </div>
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">TFPF Low-SNR Gate</div>
          <div
            className={`font-semibold ${
              display.tfpfApplied ? 'text-amber-500' : display.ready ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
            }`}
          >
            {display.ready ? (display.tfpfApplied ? 'ENGAGED (<=0dB)' : 'STANDBY') : '--'}
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Yamamoto & Hughson Coarse-Graining Spectral Analysis (CGSA) Panel.
 */
export const CgsaSeparationPanel: React.FC<{ metrics: DiagnosticsMetrics }> = ({ metrics }) => {
  const cgsa = metrics.cgsa;
  if (!cgsa?.ready) {
    return (
      <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119] text-xs font-mono text-slate-500">
        CGSA Fractal-vs-Harmonic Separation: buffering &gt;= 64 s (~64 clean beats) for multi-segment coarse-graining...
      </div>
    );
  }

  const maxP = Math.max(1e-6, ...cgsa.totalPsd);
  const toX = (idx: number) => 8 + (idx / Math.max(1, cgsa.freqsHz.length - 1)) * 344;
  const toY = (p: number) => 88 - Math.min(1, p / maxP) * 76;
  const fracPath = cgsa.fractalPsd
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p).toFixed(1)}`)
    .join(' ');
  const harmPath = cgsa.harmonicPsd
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p).toFixed(1)}`)
    .join(' ');

  return (
    <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119] space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            CGSA · Fractal 1/f^β Floor vs. True Periodic Harmonics (Yamamoto &amp; Hughson)
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">{cgsa.stateNote}</div>
        </div>
        <div className="flex items-center gap-3 font-mono tabular-nums text-xs">
          <span className="text-amber-500">Fractal {cgsa.fractalPowerPct.toFixed(0)}%</span>
          <span className="text-cyan-500 font-semibold">Harmonic {cgsa.harmonicPowerPct.toFixed(0)}%</span>
          <span className="text-slate-500">β = {cgsa.spectralBeta.toFixed(2)}</span>
        </div>
      </div>
      <svg viewBox="0 0 360 96" className="w-full h-24 cursor-crosshair">
        <path d={fracPath} fill="none" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="3 2" />
        <path d={harmPath} fill="none" stroke="#22d3ee" strokeWidth="2" />
        <text x={10} y={14} fontSize="8" fill="#22d3ee" fontFamily="monospace">
          ── Periodic Harmonic ({cgsa.harmonicPeakHz.toFixed(2)} Hz)
        </text>
        <text x={200} y={14} fontSize="8" fill="#f59e0b" fontFamily="monospace">
          --- 1/f^β Fractal Floor (~85% awake / ~40% NREM)
        </text>
      </svg>
    </div>
  );
};

/**
 * Baselli 4-Pole Closed-Loop Taxonomy & 1-Beat Mechanical Lag (h_st(1), h_ss(1)) + Pagani Foot Panel.
 */
export const BaselliClosedLoopPanel: React.FC<{ metrics: DiagnosticsMetrics }> = ({ metrics }) => {
  const b = metrics.baselliClosedLoop;
  const ppgLive = metrics.hemo?.cameraState === 'MEASURING';
  const closedLoopActive = Boolean(b?.ready) && ppgLive;
  return (
    <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119] space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Baselli 4-Pole Closed-Loop Taxonomy &amp; Mechanical Beat Lag
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Classifies spectral poles (dl baroreflex · ut central sinus · us peripheral vasomotor · r respiratory) and 1-beat vascular coupling.
          </div>
        </div>
        <div
          className={`font-mono tabular-nums text-[11px] ${
            closedLoopActive ? 'text-cyan-600 dark:text-cyan-400' : 'text-slate-500'
          }`}
        >
          {!ppgLive
            ? 'Pagani End-Diastolic Foot: Optical PPG Inactive'
            : closedLoopActive && b && b.ppgFootVsPeakDeltaMs > 0
              ? `Pagani End-Diastolic Foot Lead: ${b.ppgFootVsPeakDeltaMs.toFixed(0)} ms ahead of systolic peak`
              : 'Pagani End-Diastolic Foot: Calibrating optical pulse...'}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono tabular-nums text-xs">
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">1-Beat Lag h_st(1)</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {closedLoopActive && b ? b.hst1.toFixed(2) : '--'}{' '}
            {closedLoopActive && b && (
              <span className="text-[10px] text-cyan-500">
                {b.hst1Regime === 'FRANK_STARLING'
                  ? 'FRANK-STARLING'
                  : b.hst1Regime === 'ARTERIAL_DEPLETION'
                    ? 'ARTERIAL DEPLETION'
                    : 'BALANCED'}
              </span>
            )}
          </div>
        </div>
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">Windkessel h_ss(1) / tau</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {closedLoopActive && b ? `${b.hss1.toFixed(2)} · tau = ${b.windkesselTauSec.toFixed(2)} s` : '--'}
          </div>
        </div>
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">Active Poles Classified</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {closedLoopActive && b?.poles.length
              ? b.poles.map(p => p.poleClass).join(' · ')
              : !ppgLive
                ? 'Requires Optical PPG'
                : 'Calibrating'}
          </div>
        </div>
      </div>

      {closedLoopActive && b?.poles && b.poles.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] font-mono tabular-nums">
          {b.poles.slice(0, 4).map((p, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between px-2.5 py-1 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40"
            >
              <span className="text-slate-700 dark:text-slate-300">
                <strong className="text-cyan-600 dark:text-cyan-400 uppercase">{p.poleClass}-pole</strong> · {p.label.split('(')[0].trim()}
              </span>
              <span className="text-slate-500">
                {p.freqHz.toFixed(3)} Hz · |z|={p.radius.toFixed(2)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * Beat-to-beat Berger QT Variability Index (QTVI) strip for ECG & Alternans modules.
 */
export const QtviReadoutStrip: React.FC<{
  metrics: DiagnosticsMetrics;
  ecgQtvi?: number | null;
}> = ({ metrics, ecgQtvi }) => {
  const q = metrics.qtvi;
  const pmdEcgActive = Boolean(metrics.pmdEcgActive);
  const directValid = typeof ecgQtvi === 'number' && Number.isFinite(ecgQtvi);
  const activeValue = pmdEcgActive ? (q?.ready ? q.qtvi : directValid ? ecgQtvi : null) : null;
  const riskBand: 'NORMAL' | 'BORDERLINE' | 'ELEVATED' | null =
    activeValue === null
      ? null
      : activeValue >= -0.47
        ? 'ELEVATED'
        : activeValue >= -1.0
          ? 'BORDERLINE'
          : 'NORMAL';

  return (
    <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119] flex flex-wrap items-center justify-between gap-3 font-mono tabular-nums text-xs">
      <div>
        <div className="flex flex-wrap items-center gap-2 text-[10px] uppercase text-slate-500">
          <span>Beat-to-Beat QT Variability Index (Berger QTVI)</span>
          <span className="px-1.5 py-0.5 rounded border border-slate-500/30 bg-slate-500/10 text-slate-400">
            130 Hz Single-Lead
          </span>
        </div>
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
          {!pmdEcgActive ? (
            <span className="text-slate-500">
              Requires raw 130 Hz ECG (Polar H10 PMD) — unavailable on BLE HRS-only straps
            </span>
          ) : activeValue !== null && riskBand ? (
            <>
              QTVI {activeValue.toFixed(2)}{' '}
              <span
                className={`text-xs ml-2 ${
                  riskBand === 'NORMAL'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-500'
                }`}
              >
                {riskBand === 'NORMAL'
                  ? 'LOW DISPERSION'
                  : riskBand === 'BORDERLINE'
                    ? 'MODERATE DISPERSION'
                    : 'ELEVATED T-END VARIANCE'}
              </span>
            </>
          ) : (
            <span className="text-slate-500">
              Acquiring &gt;=60 paired ECG QT-RR beats ({q?.beatCount ?? 0}/60)...
            </span>
          )}
        </div>
      </div>
      {pmdEcgActive && q?.ready && (
        <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
          <span>QTm {q.qtMeanMs.toFixed(0)} ms</span>
          <span>QTv {q.qtVarMs2.toFixed(1)} ms²</span>
          <span>Beats {q.beatCount}</span>
        </div>
      )}
    </div>
  );
};

/**
 * Maestri Non-Redundant Nonlinear Suite (IMAI2 + 1VP, SAA, Zipf tau_max, RQA Laminarity,
 * Shuffled-Surrogate Hurst validation) + Dual-Lens Theoretical Biophysical Notes
 * (Aon 1/f mitochondrial oscillators, Barman 10 Hz sympathetic pacemaker, Kiyono phase transitions).
 */
export const MaestriFrontierPanel: React.FC<{ metrics: DiagnosticsMetrics }> = ({ metrics }) => {
  const m = metrics.maestriNonlinear;
  return (
    <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Maestri Non-Redundant Nonlinear Core &amp; Shuffled-Surrogate Validation
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Prunes collinear nonlinear metrics to independent IMAI2 (EMD) &amp; 1VP (Symbolic), paired with SAA, Zipf τ_max, and RQA Laminarity.
          </div>
        </div>
        <span
          className={`text-xs font-mono ${
            m?.surrogateValidated ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'
          }`}
        >
          {m?.ready
            ? m.surrogateValidated
              ? `◆ SURROGATE PASS (z=${m.hurstSurrogateZ.toFixed(1)})`
              : `▲ NULL OVERLAP (z=${m.hurstSurrogateZ.toFixed(1)})`
            : 'BUFFERING'}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 font-mono tabular-nums text-xs">
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">IMAI2 (EMD)</div>
          <div className="font-semibold text-cyan-600 dark:text-cyan-400">
            {m?.ready ? m.imai2.toFixed(3) : '—'}
          </div>
        </div>
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">Symbolic 1VP</div>
          <div className="font-semibold text-cyan-600 dark:text-cyan-400">
            {m?.ready ? `${m.symbolic1VP.toFixed(1)}%` : '—'}
          </div>
        </div>
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">SAA (R2/R1)</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {m?.ready ? m.saaRatio.toFixed(2) : '—'}
          </div>
        </div>
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">Zipf τ_max</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {m?.ready ? `${m.zipfTauMax} beats` : '—'}
          </div>
        </div>
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">RQA Laminarity</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {m?.ready ? `${(metrics.rqa?.lam ?? m.rqaLaminarityPct).toFixed(1)}%` : '—'}
          </div>
        </div>
        <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
          <div className="text-[10px] text-slate-500">Hurst vs Null</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {m?.ready ? `${m.hurstObserved.toFixed(2)} / ${m.hurstSurrogateMean.toFixed(2)}` : '—'}
          </div>
        </div>
      </div>

      {/* Dual-Lens Biophysical Grounding */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1 text-[11px] text-slate-600 dark:text-slate-400">
        <div className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
          <div className="font-mono text-[10px] uppercase text-cyan-600 dark:text-cyan-400">
            Aon Mitochondrial Network
          </div>
          Cardiomyocyte mitochondrial redox oscillators couple via ROS-induced synchronization to generate scale-free 1/f metabolic dynamics.
        </div>
        <div className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
          <div className="font-mono text-[10px] uppercase text-amber-600 dark:text-amber-400">
            Barman 10 Hz Pacemaker
          </div>
          Medullary raphe and RVLM networks fire with an intrinsic ~10 Hz sympathetic rhythm gated downward into 0.1 Hz Mayer baroreflex waves.
        </div>
        <div className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
          <div className="font-mono text-[10px] uppercase text-emerald-600 dark:text-emerald-400">
            Kiyono Critical Phase
          </div>
          Healthy multiscale HRV hovers near a second-order critical phase transition—preserving maximal susceptibility without drifting into rigid lock.
        </div>
      </div>
    </div>
  );
};
