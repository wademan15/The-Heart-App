import React, { useContext } from 'react';
import { GlobalLensContext } from '../../shared/DualLensCard';
import { useCalmReadout, useCalmSnapshot } from '../../../hooks/useCalmReadout';
import type {
  DdfaMetrics,
  DiagnosticsMetrics,
  DistEntropyMetrics,
  HighOrderInfoMetrics
} from '../../../types';

const cardClass = (isDarkMode: boolean) =>
  `p-3 rounded-xl border ${
    isDarkMode ? 'bg-slate-900/50 border-slate-800/90' : 'bg-slate-50 border-slate-200'
  }`;

/**
 * C-GRASP Clinical Guardrail Banner (arXiv:2601.10342v1, arXiv:2602.03886v4,
 * arXiv:2502.07535v1, arXiv:2610.35843v2).
 */
export const CGraspGuardrailBanner: React.FC<{
  metrics: DiagnosticsMetrics;
  isDarkMode?: boolean;
}> = ({ metrics: liveMetrics, isDarkMode = true }) => {
  const metrics = useCalmSnapshot(liveMetrics);
  const { globalLens } = useContext(GlobalLensContext);
  const plain = globalLens === 'INTUITIVE';
  const g = metrics.dynamicHrvGuardrails;
  if (!g) return null;

  const actionableWarnings = g.activeWarnings.filter(
    (w) => !w.startsWith('Window settling') && !w.startsWith('Short window')
  );
  const hasAlerts = actionableWarnings.length > 0;
  const scoreColor =
    g.reliabilityScore >= 85
      ? isDarkMode
        ? 'text-emerald-400'
        : 'text-emerald-700'
      : g.reliabilityScore >= 65
        ? isDarkMode
          ? 'text-amber-400'
          : 'text-amber-700'
        : isDarkMode
          ? 'text-rose-400'
          : 'text-rose-700';

  return (
    <div
      className={`rounded-xl border px-3 py-2.5 text-xs space-y-1.5 ${
        hasAlerts
          ? isDarkMode
            ? 'bg-amber-950/25 border-amber-500/35 text-amber-200'
            : 'bg-amber-50 border-amber-300 text-amber-900'
          : isDarkMode
            ? 'bg-slate-900/45 border-slate-800 text-slate-300'
            : 'bg-slate-50 border-slate-200 text-slate-700'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <span className="font-semibold uppercase tracking-wider">
            {plain ? 'Signal Status' : 'Signal Quality'}
          </span>
          <span className={`font-semibold tabular-nums ${scoreColor}`}>
            {plain ? `${g.reliabilityScore}% clean` : `Quality ${g.reliabilityScore}/100`}
          </span>
          {g.zScorePriorityActive && g.personalDeltaZRmssd !== null && (
            <span
              className={`px-1.5 py-0.5 rounded border text-[10px] ${
                isDarkMode
                  ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                  : 'border-cyan-300 bg-cyan-50 text-cyan-800'
              }`}
            >
              {plain ? 'vs. your normal' : 'Personal dZ'}{' '}
              {g.personalDeltaZRmssd >= 0 ? '+' : ''}
              {g.personalDeltaZRmssd.toFixed(2)} SD
            </span>
          )}
          {!plain && g.ready && (
            <span className="text-[10px] opacity-80">
              IQRRMSSD {g.iqrRmssdMs.toFixed(1)} ms · Med {g.medianWindowRmssdMs.toFixed(1)} ms ({g.windowCount}w)
            </span>
          )}
          {g.lowBurdenEctopyAlert && (
            <span
              className={`px-1.5 py-0.5 rounded border text-[10px] ${
                isDarkMode
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                  : 'border-amber-400 bg-amber-100 text-amber-900'
              }`}
            >
              {plain ? 'Skipped-beat jitter' : 'Ectopy Dispersion'}
            </span>
          )}
          {g.rsaInLfContaminated && (
            <span
              className={`px-1.5 py-0.5 rounded border text-[10px] ${
                isDarkMode
                  ? 'border-cyan-500/45 bg-cyan-500/10 text-cyan-300'
                  : 'border-cyan-400 bg-cyan-50 text-cyan-900'
              }`}
            >
              {plain ? 'Slow-breath wave (<9/min)' : 'Slow Breath · RSA in LF'}
            </span>
          )}
          {g.shortWindowNonlinearInvalid && (
            <span
              className={`px-1.5 py-0.5 rounded border text-[10px] ${
                isDarkMode
                  ? 'border-slate-500/45 bg-slate-500/15 text-slate-300'
                  : 'border-slate-300 bg-slate-100 text-slate-700'
              }`}
            >
              {plain ? 'Warming up (<120 beats)' : 'Warmup (<120 NN)'}
            </span>
          )}
          {g.prvPostureDivergenceWarning && (
            <span
              className={`px-1.5 py-0.5 rounded border text-[10px] ${
                isDarkMode
                  ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                  : 'border-rose-400 bg-rose-100 text-rose-800'
              }`}
            >
              {plain ? 'Posture shift' : 'PRV Posture Drift'}
            </span>
          )}
        </div>
      </div>

      {!plain && hasAlerts && (
        <ul className="space-y-0.5 text-[11px] font-mono leading-snug">
          {actionableWarnings.map((w, idx) => (
            <li key={idx}>- {w}</li>
          ))}
        </ul>
      )}
    </div>
  );
};

/**
 * Dynamical DFA alpha_tilde(t) + HRVT1 (0.75) / HRVT2 (0.50) + PEM Pacing Strip.
 */
export const DdfaThresholdStrip: React.FC<{
  ddfa?: DdfaMetrics;
  isDarkMode?: boolean;
}> = ({ ddfa: liveDdfa, isDarkMode = true }) => {
  const ddfa = useCalmSnapshot(liveDdfa);
  const { globalLens } = useContext(GlobalLensContext);
  const plain = globalLens === 'INTUITIVE';

  const zoneMeta = (() => {
    switch (ddfa?.hrvtZone) {
      case 'RESTING':
        return {
          label: plain ? 'At rest' : 'Resting (zones need effort)',
          cls: 'text-teal-700 dark:text-teal-400 border-teal-500/40 bg-teal-500/10'
        };
      case 'RIGID_OVERLOAD':
        return {
          label: plain ? 'Over-controlled' : 'Rigid (>1.15)',
          cls: 'text-amber-700 dark:text-amber-400 border-amber-500/40 bg-amber-500/10'
        };
      case 'AEROBIC_BELOW_VT1':
        return {
          label: plain ? 'Easy / Aerobic (<VT1)' : 'Aerobic <VT1 (>=0.75)',
          cls: 'text-teal-700 dark:text-teal-400 border-teal-500/40 bg-teal-500/10'
        };
      case 'TRANSITION_VT1_VT2':
        return {
          label: plain ? 'Moderate Load (VT1-VT2)' : 'Transition VT1-VT2',
          cls: 'text-amber-700 dark:text-amber-400 border-amber-500/40 bg-amber-500/10'
        };
      case 'ANAEROBIC_ABOVE_VT2':
        return {
          label: plain ? 'High Strain (>VT2)' : 'Anaerobic >VT2 (<0.50)',
          cls: 'text-rose-700 dark:text-rose-400 border-rose-500/40 bg-rose-500/10'
        };
      default:
        return {
          label: 'Calibrating (>=36 beats)',
          cls: 'text-slate-400 border-slate-600/40 bg-slate-500/10'
        };
    }
  })();

  // Inline SVG sparkline for trajectory
  const pts = ddfa?.trajectory ?? [];
  const w = 140;
  const h = 32;
  const poly =
    pts.length >= 2
      ? pts
          .map((p, i) => {
            const x = (i / (pts.length - 1)) * (w - 4) + 2;
            const norm = Math.max(0, Math.min(1, (p.alpha - 0.3) / 1.1));
            const y = h - 3 - norm * (h - 6);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : '';
  const yVt1 = (h - 3 - ((0.75 - 0.3) / 1.1) * (h - 6)).toFixed(1);
  const yVt2 = (h - 3 - ((0.5 - 0.3) / 1.1) * (h - 6)).toFixed(1);

  return (
    <div className={`${cardClass(isDarkMode)} space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-200 dark:text-slate-200">
          <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
            {plain ? 'Live Effort & Recovery Pace (DDFA)' : 'Dynamical DFA-2 alpha(t) & HRVT1/HRVT2'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {ddfa?.ready && ddfa.provisionalWindow && (
            <span className="px-1.5 py-0.5 rounded border border-slate-500/40 bg-slate-500/10 text-[10px] font-mono text-slate-400">
              Warming up (&lt;120 beats)
            </span>
          )}
          {ddfa?.zoneSuppressedByPacing && (
            <span className="px-1.5 py-0.5 rounded border border-cyan-500/40 bg-cyan-500/10 text-[10px] font-mono text-cyan-700 dark:text-cyan-400">
              Slow-Breath Entrained
            </span>
          )}
          <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${zoneMeta.cls}`}>
            {zoneMeta.label}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid grid-cols-3 gap-3 text-[11px] font-mono tabular-nums flex-1 min-w-[200px]">
          <div>
            <span className="block text-[10px] text-slate-500">
              {plain ? 'Live Scaling' : 'DDFA alpha(t)'}
            </span>
            <span className="font-semibold text-cyan-700 dark:text-cyan-400">
              {ddfa?.ready ? ddfa.alphaT.toFixed(2) : '--'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-slate-500">
              {plain ? 'Recovery Slope' : 'd(alpha)/dt'}
            </span>
            <span
              className={`font-semibold ${
                (ddfa?.alphaSlopePerMin ?? 0) >= 0 ? 'text-teal-700 dark:text-teal-400' : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {ddfa?.ready
                ? `${ddfa.alphaSlopePerMin >= 0 ? '+' : ''}${ddfa.alphaSlopePerMin.toFixed(2)}/m`
                : '--'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-slate-500">
              {plain ? 'Over-VT1 Time' : 'Over-VT1 (a<0.75)'}
            </span>
            <span
              className={`font-semibold ${
                ddfa?.pemOverexertionRisk
                  ? 'text-rose-700 dark:text-rose-500'
                  : isDarkMode
                    ? 'text-slate-300'
                    : 'text-slate-700'
              }`}
            >
              {ddfa?.ready ? `${ddfa.belowVt1Pct.toFixed(0)}%` : '--'}
            </span>
          </div>
        </div>

        <svg
          width={w}
          height={h}
          className={`shrink-0 rounded border ${
            isDarkMode ? 'border-slate-800/60 bg-slate-950/40' : 'border-slate-200 bg-white'
          }`}
          aria-label="DDFA alpha(t) trajectory"
        >
          <line x1={0} y1={yVt1} x2={w} y2={yVt1} stroke="#2dd4bf" strokeOpacity="0.35" strokeDasharray="2 2" />
          <line x1={0} y1={yVt2} x2={w} y2={yVt2} stroke="#f43f5e" strokeOpacity="0.35" strokeDasharray="2 2" />
          {poly && (
            <polyline fill="none" stroke="#38bdf8" strokeWidth="1.6" points={poly} />
          )}
        </svg>
      </div>

      {ddfa?.pemOverexertionRisk && (
        <div className="text-[10px] font-mono text-rose-700 dark:text-rose-400">
          Sustained alpha(t) &lt; 0.75 (VT1 exceeded): pace exertion to prevent delayed recovery / PEM lag.
        </div>
      )}
    </div>
  );
};

/**
 * Threshold-Free Distribution Entropy (DistEn / mDE) vs SampEn Randomness + Entropy Rate h Decay Strip.
 */
export const DistEntropyComplexityStrip: React.FC<{
  distEntropy?: DistEntropyMetrics;
  sampEn?: number;
  isDarkMode?: boolean;
}> = ({ distEntropy: liveDistEntropy, sampEn: liveSampEn = 0, isDarkMode = true }) => {
  const distEntropy = useCalmSnapshot(liveDistEntropy);
  const sampEn = useCalmReadout(liveSampEn);
  const { globalLens } = useContext(GlobalLensContext);
  const plain = globalLens === 'INTUITIVE';

  const quadLabel = distEntropy?.ready
    ? distEntropy.quadrant.replace(/_/g, ' ')
    : 'CALIBRATING';

  return (
    <div className={`${cardClass(isDarkMode)} space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-xs font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
          {plain ? 'Richness vs. Randomness (DistEn & h-Decay)' : 'DistEn Complexity vs. SampEn & Entropy Rate h'}
        </span>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
          {distEntropy?.provisionalWindow && distEntropy?.ready && (
            <span className="px-1.5 py-0.5 rounded border border-slate-500/40 bg-slate-500/10 text-slate-400">
              Warming up (&lt;120 beats)
            </span>
          )}
          {distEntropy?.quantizationFloorWarning && (
            <span className="px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-500">
              130 Hz Quantization Floor (&lt;10 RR levels)
            </span>
          )}
          <span className="text-violet-700 dark:text-violet-400">{quadLabel}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
        <div>
          <span className="block text-[10px] text-slate-500">
            {plain ? 'System Complexity' : 'DistEn (tau 1)'}
          </span>
          <span className="font-semibold text-teal-700 dark:text-teal-400">
            {distEntropy?.ready ? distEntropy.distEn.toFixed(3) : '--'}
          </span>
        </div>
        <div>
          <span className="block text-[10px] text-slate-500">
            {plain ? 'Beat Randomness' : 'SampEn'}
          </span>
          <span className="font-semibold text-cyan-700 dark:text-cyan-400">
            {sampEn > 0 ? sampEn.toFixed(2) : '--'}
          </span>
        </div>
        <div>
          <span className="block text-[10px] text-slate-500">
            {plain ? 'Scale Decay Rate' : 'h Decay Slope'}
          </span>
          <span className="font-semibold text-violet-700 dark:text-violet-400">
            {distEntropy?.ready ? distEntropy.entropyRateDecaySlope.toFixed(3) : '--'}
          </span>
        </div>
        <div>
          <span className="block text-[10px] text-slate-500">
            {plain ? 'Multi-Scale DistEn' : 'mDE (tau 1..5)'}
          </span>
          <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>
            {distEntropy?.ready && distEntropy.mde.length > 0
              ? distEntropy.mde.map(v => v.toFixed(2)).join(' · ')
              : '--'}
          </span>
        </div>
      </div>

      {distEntropy?.ready && distEntropy.entropyRateH.length >= 2 && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 pt-1 border-t text-[10px] font-mono tabular-nums ${
            isDarkMode ? 'border-slate-800/50' : 'border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-500">
            <span className="uppercase text-slate-500">
              {plain ? 'Entropy Rate Curve h(tau)' : 'Multiscale Entropy Rate h(tau)'}:
            </span>
            {distEntropy.entropyRateScales.map((tau, idx) => (
              <span key={tau} className={isDarkMode ? 'text-violet-400' : 'text-violet-700'}>
                t{tau}={distEntropy.entropyRateH[idx]?.toFixed(2) ?? '--'}
              </span>
            ))}
          </div>
          <svg
            width={96}
            height={22}
            className={`shrink-0 rounded border ${
              isDarkMode ? 'border-slate-800/60 bg-slate-950/40' : 'border-slate-200 bg-white'
            }`}
            aria-label="Multiscale entropy rate h(tau) curve"
          >
            <polyline
              fill="none"
              stroke="#a78bfa"
              strokeWidth="1.5"
              points={distEntropy.entropyRateH
                .map((hVal, i, arr) => {
                  const x = 3 + (i / Math.max(1, arr.length - 1)) * 90;
                  const y = 19 - Math.max(0, Math.min(1, hVal)) * 16;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ')}
            />
          </svg>
        </div>
      )}
    </div>
  );
};

/**
 * High-Order Network Physiology Strip: Gaussian O-Information (Omega) & MMI PID.
 */
export const HighOrderNetworkStrip: React.FC<{
  info?: HighOrderInfoMetrics;
  isDarkMode?: boolean;
}> = ({ info: liveInfo, isDarkMode = true }) => {
  const info = useCalmSnapshot(liveInfo);
  const { globalLens } = useContext(GlobalLensContext);
  const plain = globalLens === 'INTUITIVE';

  const totalPid = info?.ready
    ? Math.max(
        1e-6,
        info.pidUniqueResp + info.pidUniqueVascular + info.pidRedundancy + info.pidSynergy
      )
    : 1;
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / totalPid) * 100)).toFixed(1)}%`;

  const indepChannels = info?.independentChannels ?? (info?.source === 'TRIVARIATE_PTT' ? 3 : 1);
  const trivariateLive = Boolean(info?.ready && indepChannels === 3 && !info?.isSurrogateProxy);
  const bivariateLive = Boolean(!trivariateLive && info?.bivariateRespReady);

  return (
    <div className={`${cardClass(isDarkMode)} space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-xs font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
          {plain
            ? 'Heart-Breath-Vascular Network Sync'
            : trivariateLive
              ? 'High-Order O-Information & PID (RR x Resp x Vasc)'
              : 'Cardiorespiratory Mutual Information I(RR; ACC) · 3-Ch O-Info Gate'}
        </span>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
          {info?.provisionalWindow && (trivariateLive || bivariateLive) && (
            <span className="px-1.5 py-0.5 rounded border border-slate-500/40 bg-slate-500/10 text-slate-400">
              Warming up (&lt;120 beats)
            </span>
          )}
          <span
            className={`px-1.5 py-0.5 rounded border ${
              trivariateLive
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : bivariateLive
                  ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-400'
                  : 'border-slate-600/40 text-slate-400'
            }`}
          >
            {trivariateLive
              ? '3-Ch Measured (RR + ACC + PPG)'
              : bivariateLive
                ? '2-Ch Measured I(RR; ACC)'
                : `${indepChannels}/3 Channels · Add ACC + PPG for 3-Ch O-Info`}
          </span>
          {trivariateLive && (
            <span
              className={`px-1.5 py-0.5 rounded border ${
                info?.regime === 'REDUNDANCY_DOMINANT'
                  ? 'border-teal-500/40 text-teal-700 dark:text-teal-400 bg-teal-500/10'
                  : info?.regime === 'SYNERGY_DOMINANT'
                    ? 'border-violet-500/40 text-violet-700 dark:text-violet-400 bg-violet-500/10'
                    : 'border-slate-600/40 text-slate-400'
              }`}
            >
              {info?.regime.replace(/_/g, ' ')}
            </span>
          )}
        </div>
      </div>

      {!trivariateLive && (
        <div
          className={`px-2.5 py-1.5 rounded border text-[11px] font-mono flex flex-wrap items-center justify-between gap-2 ${
            isDarkMode
              ? 'border-cyan-500/30 bg-slate-950/45 text-slate-300'
              : 'border-cyan-200 bg-cyan-50/70 text-slate-800'
          }`}
        >
          <span>
            {bivariateLive
              ? `Bivariate Cardiorespiratory MI I(RR; ACC) = ${(info?.bivariateRespMiNats ?? 0).toFixed(3)} nats`
              : 'Trivariate O-Info / PID strictly requires 3 independent channels (RR + Chest ACC + Optical PPG, >=120 beats).'}
          </span>
          {bivariateLive && (
            <span className="text-[10px] text-slate-500">
              Start Camera PPG in Vascular Transit to unlock 3-Ch O-Info &amp; PID
            </span>
          )}
        </div>
      )}

      {trivariateLive && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
          <div>
            <span className="block text-[10px] text-slate-500">O-Info (Omega)</span>
            <span
              className={`font-semibold ${
                (info?.oInfoNats ?? 0) >= 0 ? 'text-teal-700 dark:text-teal-400' : 'text-violet-700 dark:text-violet-400'
              }`}
            >
              {info ? `${info.oInfoNats >= 0 ? '+' : ''}${info.oInfoNats.toFixed(3)} nats` : '--'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-slate-500">PID Redundancy</span>
            <span className="font-semibold text-teal-700 dark:text-teal-400">
              {info ? info.pidRedundancy.toFixed(3) : '--'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-slate-500">PID Synergy</span>
            <span className="font-semibold text-violet-700 dark:text-violet-400">
              {info ? info.pidSynergy.toFixed(3) : '--'}
            </span>
          </div>
          <div>
            <span className="block text-[10px] text-slate-500">Unique (Resp / Vasc)</span>
            <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>
              {info
                ? `${info.pidUniqueResp.toFixed(2)} / ${info.pidUniqueVascular.toFixed(2)}`
                : '--'}
            </span>
          </div>
        </div>
      )}

      {trivariateLive && info && (
        <div className="space-y-1">
          <div className={`flex h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div style={{ width: pct(info.pidRedundancy), backgroundColor: '#2dd4bf' }} title="Redundancy" />
            <div style={{ width: pct(info.pidSynergy), backgroundColor: '#a78bfa' }} title="Synergy" />
            <div style={{ width: pct(info.pidUniqueResp), backgroundColor: '#38bdf8' }} title="Unique Resp" />
            <div style={{ width: pct(info.pidUniqueVascular), backgroundColor: '#fbbf24' }} title="Unique Vascular" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] font-mono text-slate-500">
            <div className="flex flex-wrap gap-x-3 gap-y-0.5">
              <span>Teal: Redundancy</span>
              <span>Violet: Synergy</span>
              <span>Cyan: Unique Resp</span>
              <span>Amber: Unique Vasc</span>
            </div>
            <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 tabular-nums text-slate-400">
              <span>I(RR;R,V) {info.totalTargetInfo.toFixed(3)} nats</span>
              <span>dO(RR) {info.gradRr >= 0 ? '+' : ''}{info.gradRr.toFixed(3)}</span>
              <span>dO(Resp) {info.gradResp >= 0 ? '+' : ''}{info.gradResp.toFixed(3)}</span>
              <span>dO(Vasc) {info.gradVascular >= 0 ? '+' : ''}{info.gradVascular.toFixed(3)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
