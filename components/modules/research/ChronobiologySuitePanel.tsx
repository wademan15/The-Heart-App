import React, { useMemo, useState } from 'react';
import { Flame, Snowflake, PlusCircle, Trash2 } from 'lucide-react';
import type { DiagnosticsMetrics, ThermalContextTag } from '../../../types';
import {
  buildCsaWaterfall,
  ChronobiologyEpoch,
  clearChronobiologyEpochs,
  computeMathiasCusum,
  computeMorletCwtVlf,
  fitMultiHarmonicCosinor,
  generateSynthetic24hDataset,
  loadChronobiologyEpochs,
  loadContextTags,
  saveChronobiologyEpoch,
  saveContextTags,
  SyntheticDemoPreset
} from '../../../services/chronobiologyStore';

interface Props {
  metrics: DiagnosticsMetrics;
  isSimulating?: boolean;
}

const THERMAL_TAGS: { id: ThermalContextTag; label: string }[] = [
  { id: 'NEUTRAL', label: 'Neutral' },
  { id: 'SAUNA_HEAT', label: 'Sauna Heat' },
  { id: 'COLD_EXPOSURE', label: 'Cold Exposure' },
  { id: 'CONTRAST_CYCLE', label: 'Thermal Contrast' }
];

export const ChronobiologySuitePanel: React.FC<Props> = ({ metrics, isSimulating = false }) => {
  const [sourceMode, setSourceMode] = useState<'DEMO' | 'LOCAL'>('DEMO');
  const [demoPreset, setDemoPreset] = useState<SyntheticDemoPreset>('NORMAL_CIRCADIAN');
  const [localEpochs, setLocalEpochs] = useState<ChronobiologyEpoch[]>(() => loadChronobiologyEpochs());
  const [thermalTag, setThermalTag] = useState<ThermalContextTag>(() => loadContextTags().thermalContext);
  const [probeHour, setProbeHour] = useState<number | null>(null);

  const activeEpochs = useMemo(() => {
    if (sourceMode === 'DEMO') return generateSynthetic24hDataset(demoPreset);
    return localEpochs;
  }, [sourceMode, demoPreset, localEpochs]);

  const cosinor = useMemo(() => fitMultiHarmonicCosinor(activeEpochs, e => e.rmssdMs), [activeEpochs]);
  const cusum = useMemo(() => computeMathiasCusum(activeEpochs, e => e.rmssdMs), [activeEpochs]);
  const csa = useMemo(() => buildCsaWaterfall(activeEpochs), [activeEpochs]);
  const cwt = useMemo(() => computeMorletCwtVlf(activeEpochs, thermalTag), [activeEpochs, thermalTag]);

  const handleThermalChange = (next: ThermalContextTag) => {
    setThermalTag(next);
    const cur = loadContextTags();
    saveContextTags({ ...cur, thermalContext: next });
  };

  const liveBpm = typeof metrics?.meanHr === 'number' && Number.isFinite(metrics.meanHr) ? metrics.meanHr : 0;
  const liveRmssd = typeof metrics?.rmssd === 'number' && Number.isFinite(metrics.rmssd) ? metrics.rmssd : 0;
  const canLogEpoch = !isSimulating && liveBpm > 0 && liveRmssd > 0;

  const logCurrentSessionEpoch = () => {
    // Strictly block logging when offline (rmssd <= 0 or bpm <= 0) or in Simulator mode — never save fake defaults
    if (!canLogEpoch) return;
    const now = new Date();
    const hourOfDay = now.getHours() + now.getMinutes() / 60;
    const saved = saveChronobiologyEpoch({
      timestampMs: Date.now(),
      hourOfDay: Number(hourOfDay.toFixed(2)),
      meanHrBpm: Number(liveBpm.toFixed(1)),
      rmssdMs: Number(liveRmssd.toFixed(1)),
      lfPower: Math.round(metrics.lf || 0),
      hfPower: Math.round(metrics.hf || 0),
      vlfPower: Math.round(metrics.vlf || 0),
      dcMs: Number((metrics.shortTermPrsa?.ready ? metrics.shortTermPrsa.dcMs : metrics.decelerationCapacity || 0).toFixed(2)),
      qtvi: Number((metrics.qtvi?.ready ? metrics.qtvi.qtvi : 0).toFixed(2)),
      saaRatio: Number((metrics.maestriNonlinear?.ready ? metrics.maestriNonlinear.saaRatio : 0).toFixed(2)),
      fractalPct: Number((metrics.cgsa?.ready ? metrics.cgsa.fractalPowerPct : 0).toFixed(1)),
      thermalTag
    });
    setLocalEpochs(saved);
    setSourceMode('LOCAL');
  };

  const probedEpoch =
    probeHour !== null
      ? activeEpochs.find(e => Math.round(e.hourOfDay) === Math.round(probeHour)) ?? null
      : null;

  return (
    <div className="space-y-4">
      {/* Control strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-xs font-mono">
            <button
              type="button"
              onClick={() => setSourceMode('DEMO')}
              className={`px-2.5 py-1 ${
                sourceMode === 'DEMO'
                  ? 'bg-cyan-600 text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              24h Demo
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('LOCAL')}
              className={`px-2.5 py-1 ${
                sourceMode === 'LOCAL'
                  ? 'bg-cyan-600 text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              Local History ({localEpochs.length})
            </button>
          </div>

          {sourceMode === 'DEMO' && (
            <div className="inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-[11px] font-mono">
              {(['NORMAL_CIRCADIAN', 'FLATTENED_STRESS', 'INVERTED_SHIFT'] as SyntheticDemoPreset[]).map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setDemoPreset(p)}
                  className={`px-2 py-1 ${
                    demoPreset === p
                      ? 'bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-950'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {p === 'NORMAL_CIRCADIAN' ? 'Normal' : p === 'FLATTENED_STRESS' ? 'Flattened' : 'Inverted'}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={logCurrentSessionEpoch}
            disabled={!canLogEpoch}
            title={
              isSimulating
                ? 'Logging disabled in Simulator mode'
                : !canLogEpoch
                  ? 'Connect a live sensor with valid HR & RMSSD to log an epoch'
                  : 'Save live physiological epoch to local 24h history'
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded border border-cyan-500/60 bg-cyan-50 dark:bg-cyan-950/30 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-950/60 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            {isSimulating ? 'Demo (No Log)' : canLogEpoch ? 'Log Current Epoch' : 'Offline (No Log)'}
          </button>
          {sourceMode === 'LOCAL' && localEpochs.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearChronobiologyEpochs();
                setLocalEpochs([]);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-rose-500"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Inline Thermal Vasomotor Context Tag (<0.1 Hz sauna/cold contrast) */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/40">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <Flame className="w-3.5 h-3.5 text-amber-500" />
          <Snowflake className="w-3.5 h-3.5 text-cyan-500" />
          <span className="font-medium">Thermal Vasomotor Context (&lt;0.1 Hz):</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {THERMAL_TAGS.map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleThermalChange(t.id)}
              className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors ${
                thermalTag === t.id
                  ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {!cosinor.ready ? (
        <div className="p-6 text-center rounded border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
          Local History needs at least 8 logged epochs across the day to fit 24h + 12h + 8h Multi-Harmonic Cosinor and CUSUM drift. Click{' '}
          <span className="font-mono text-cyan-600 dark:text-cyan-400">Log Current Epoch</span> across sessions or switch to{' '}
          <span className="font-mono text-cyan-600 dark:text-cyan-400">24h Demo</span>.
        </div>
      ) : (
        <>
          {/* Summary telemetry strip (zero pills, tabular monospace) */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 font-mono tabular-nums">
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119]">
              <div className="text-[10px] uppercase text-slate-500">Cosinor Mesor</div>
              <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {cosinor.mesor.toFixed(1)} <span className="text-xs text-slate-400">ms</span>
              </div>
              <div className="text-[10px] text-slate-500">R² = {(cosinor.rSquared * 100).toFixed(0)}%</div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119]">
              <div className="text-[10px] uppercase text-slate-500">24h Amp / Acrophase</div>
              <div className="text-base font-semibold text-cyan-600 dark:text-cyan-400">
                ±{cosinor.amplitude24h.toFixed(1)} ms
              </div>
              <div className="text-[10px] text-slate-500">Peak {cosinor.acrophase24hHours.toFixed(1)}h</div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119]">
              <div className="text-[10px] uppercase text-slate-500">Circadian Rhythm</div>
              <div
                className={`text-xs font-semibold mt-1 ${
                  cosinor.circadianStatus === 'ROBUST_RHYTHM'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : cosinor.circadianStatus === 'FLATTENED'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {cosinor.circadianStatus === 'ROBUST_RHYTHM'
                  ? 'ROBUST 24h'
                  : cosinor.circadianStatus === 'FLATTENED'
                    ? 'FLATTENED'
                    : 'PHASE INVERTED'}
              </div>
              <div className="text-[10px] text-slate-500">
                12h {cosinor.harmonics[1] ? `±${cosinor.harmonics[1].amplitude.toFixed(1)}` : '--'} · 8h{' '}
                {cosinor.harmonics[2] ? `±${cosinor.harmonics[2].amplitude.toFixed(1)}` : '--'}
              </div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119]">
              <div className="text-[10px] uppercase text-slate-500">Mathias CUSUM Drift</div>
              <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {cusum.range.toFixed(0)} <span className="text-xs text-slate-400">ms·h</span>
              </div>
              <div className="text-[10px] text-slate-500">
                Peak {cusum.peakHour.toFixed(0)}h / Trough {cusum.troughHour.toFixed(0)}h
              </div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119]">
              <div className="text-[10px] uppercase text-slate-500">Ultradian CWT (2.5–12h)</div>
              <div className="text-base font-semibold text-amber-600 dark:text-amber-400">
                {cwt.thermalEntrainmentScore.toFixed(0)}%
              </div>
              <div className="text-[10px] text-slate-500">
                Peak {cwt.dominantPeriodHours ? `${cwt.dominantPeriodHours.toFixed(1)}h` : '--'} (
                {cwt.dominantCyclesPerHour ? `${cwt.dominantCyclesPerHour.toFixed(2)} c/h` : '--'})
              </div>
            </div>
          </div>

          {/* Grid: Cosinor + Mathias-Alam CUSUM */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {/* Multi-Harmonic Cosinor SVG */}
            <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119]">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Multi-Harmonic Cosinor (24h + 12h + 8h RMSSD)
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {probedEpoch
                    ? `${Math.round(probedEpoch.hourOfDay)}:00 · RMSSD ${probedEpoch.rmssdMs} ms · Fractal ${probedEpoch.fractalPct}%`
                    : 'Hover hour to probe'}
                </span>
              </div>
              <svg
                viewBox="0 0 360 120"
                className="w-full h-32 cursor-crosshair"
                onMouseLeave={() => setProbeHour(null)}
              >
                {/* 6 AM - 12 PM sympathetic morning surge shading */}
                <rect x={(6 / 24) * 340 + 10} y={8} width={(6 / 24) * 340} height={96} fill="rgba(245,158,11,0.10)" />
                <text x={(6 / 24) * 340 + 14} y={18} fontSize="8" fill="#f59e0b" fontFamily="monospace">
                  6–12h SURGE
                </text>
                {(() => {
                  const sortedCurve = [...cosinor.fittedCurve].sort((a, b) => a.hour - b.hour);
                  const vals = sortedCurve.flatMap(p => [p.observed, p.fitted]);
                  const lo = Math.min(...vals) * 0.9;
                  const hi = Math.max(...vals) * 1.05;
                  const span = Math.max(1, hi - lo);
                  const toX = (h: number) => 10 + (h / 23) * 340;
                  const toY = (v: number) => 104 - ((v - lo) / span) * 92;
                  const fitPath = sortedCurve
                    .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(p.hour).toFixed(1)},${toY(p.fitted).toFixed(1)}`)
                    .join(' ');
                  return (
                    <>
                      <path d={fitPath} fill="none" stroke="#22d3ee" strokeWidth="2" />
                      {sortedCurve.map((p, idx) => (
                        <circle
                          key={idx}
                          cx={toX(p.hour)}
                          cy={toY(p.observed)}
                          r={probeHour === Math.round(p.hour) ? 4 : 2.5}
                          fill="#94a3b8"
                          onMouseEnter={() => setProbeHour(Math.round(p.hour))}
                        />
                      ))}
                    </>
                  );
                })()}
                {[0, 6, 12, 18, 23].map(h => (
                  <text key={h} x={10 + (h / 23) * 340 - 6} y={116} fontSize="8" fill="#64748b" fontFamily="monospace">
                    {h}h
                  </text>
                ))}
              </svg>
            </div>

            {/* Mathias & Alam CUSUM Drift SVG */}
            <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119]">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Mathias &amp; Alam CUSUM Drift Plot
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {cusum.inversionFlag
                    ? 'INVERSION DETECTED'
                    : cusum.flatteningFlag
                      ? 'FLATTENED DRIFT'
                      : 'HEALTHY ARCH'}
                </span>
              </div>
              <svg viewBox="0 0 360 120" className="w-full h-32 cursor-crosshair">
                {(() => {
                  const vals = cusum.points.map(p => p.cusumVal);
                  const lo = Math.min(0, ...vals);
                  const hi = Math.max(1, ...vals);
                  const span = Math.max(1, hi - lo);
                  const toX = (h: number) => 10 + (h / 23) * 340;
                  const toY = (v: number) => 104 - ((v - lo) / span) * 90;
                  const zeroY = toY(0);
                  const path = cusum.points
                    .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(p.hour).toFixed(1)},${toY(p.cusumVal).toFixed(1)}`)
                    .join(' ');
                  return (
                    <>
                      <line x1={10} y1={zeroY} x2={350} y2={zeroY} stroke="rgba(148,163,184,0.35)" strokeDasharray="3 3" />
                      <path
                        d={path}
                        fill="none"
                        stroke={cusum.inversionFlag ? '#f43f5e' : cusum.flatteningFlag ? '#f59e0b' : '#10b981'}
                        strokeWidth="2"
                      />
                    </>
                  );
                })()}
                {[0, 6, 12, 18, 23].map(h => (
                  <text key={h} x={10 + (h / 23) * 340 - 6} y={116} fontSize="8" fill="#64748b" fontFamily="monospace">
                    {h}h
                  </text>
                ))}
              </svg>
            </div>
          </div>

          {/* Grid: CSA Waterfall + Morlet CWT VLF Scalogram */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {/* CSA Waterfall */}
            <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119]">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Compressed Spectral Array (CSA) Waterfall
                </span>
                <span className="font-mono text-[10px] text-slate-500">VLF · LF (Amber) · HF (Cyan)</span>
              </div>
              <div className="grid grid-cols-24 gap-0.5 h-24 items-end pt-2">
                {csa.slice(0, 24).map((slice, idx) => (
                  <div
                    key={idx}
                    onMouseEnter={() => setProbeHour(Math.round(slice.hour))}
                    className={`flex flex-col justify-end h-full gap-px ${
                      slice.morningSurgeWindow
                        ? 'bg-amber-500/10'
                        : slice.postprandialWindow
                          ? 'bg-rose-500/10'
                          : ''
                    }`}
                    title={`${Math.round(slice.hour)}:00 · LF/HF ${slice.lfHfRatio.toFixed(2)}`}
                  >
                    <div className="w-full bg-cyan-400/80" style={{ height: `${Math.round(slice.hfNorm * 45)}%` }} />
                    <div className="w-full bg-amber-400/85" style={{ height: `${Math.round(slice.lfNorm * 45)}%` }} />
                  </div>
                ))}
              </div>
              <div className="flex justify-between text-[10px] font-mono text-slate-500 mt-1">
                <span>00h NREM</span>
                <span className="text-amber-500">06–12h Morning Surge</span>
                <span className="text-rose-400">13–15h Postprandial</span>
                <span>23h</span>
              </div>
            </div>

            {/* Morlet CWT Ultradian Scales (2.5 h - 12 h, sub-Nyquist for hourly epochs) */}
            <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119]">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Morlet CWT Ultradian VLF (2.5–12 h)
                </span>
                <span className="font-mono text-[10px] text-slate-500">0.08–0.40 cycles/hr (Nyquist 0.5)</span>
              </div>
              <div className="space-y-0.5">
                {cwt.powerMatrix.map((row, si) => {
                  const pH = cwt.scalePeriodsHours?.[si];
                  const cph = cwt.scalesCyclesPerHour?.[si];
                  return (
                    <div key={si} className="flex items-center gap-1.5">
                      <span
                        className="w-20 text-[9px] font-mono text-slate-500 text-right shrink-0"
                        title={cph ? `${cph.toFixed(3)} cycles/hr` : undefined}
                      >
                        {pH ? `${pH.toFixed(1)}h · ${cph?.toFixed(2)}` : cwt.scalesHz[si]?.toExponential(1)}
                      </span>
                      <div className="flex-1 grid grid-cols-24 gap-px h-3">
                        {row.slice(0, 24).map((val, ti) => (
                          <div
                            key={ti}
                            style={{
                              backgroundColor: `rgba(34, 211, 238, ${Math.max(0.08, val).toFixed(2)})`
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 leading-snug">
                {cwt.sleepStageHint}
              </p>
            </div>
          </div>

          {/* Longitudinal SAA, QTVI & DC Snapshot Table */}
          <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119]">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
              Longitudinal Circadian &amp; Repolarization Telemetry (DC · QTVI · SAA · CGSA Fractal %)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
              {(() => {
                const meanDc = activeEpochs.reduce((s, e) => s + e.dcMs, 0) / activeEpochs.length;
                const meanQtvi = activeEpochs.reduce((s, e) => s + e.qtvi, 0) / activeEpochs.length;
                const meanSaa = activeEpochs.reduce((s, e) => s + e.saaRatio, 0) / activeEpochs.length;
                const minFrac = Math.min(...activeEpochs.map(e => e.fractalPct));
                const maxFrac = Math.max(...activeEpochs.map(e => e.fractalPct));
                return (
                  <>
                    <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500">24h Mean PRSA DC</div>
                      <div className={meanDc <= 4.5 ? 'text-rose-500 font-semibold' : 'text-emerald-500 font-semibold'}>
                        {meanDc.toFixed(2)} ms
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500">24h Mean QTVI</div>
                      <div className={meanQtvi >= -0.47 ? 'text-rose-500 font-semibold' : 'text-cyan-500 font-semibold'}>
                        {meanQtvi.toFixed(2)}
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500">24h Mean SAA (R2/R1)</div>
                      <div className="text-slate-900 dark:text-slate-100 font-semibold">{meanSaa.toFixed(2)}</div>
                    </div>
                    <div className="p-2 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500">CGSA Fractal Span</div>
                      <div className="text-slate-900 dark:text-slate-100 font-semibold">
                        {minFrac.toFixed(0)}%–{maxFrac.toFixed(0)}%
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
