import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Download, Headphones, Pause, Play } from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { DualLensPanel, type MetricProvenance } from '../../shared/DualLensCard';
import { ActionSegmentedControl, ActionToggleButton, ModuleActionStrip } from '../../shared/ModuleTemplatePrimitives';
import { useCalmReadout } from '../../../hooks/useCalmReadout';
import { useChartColors } from '../../../hooks/useChartColors';
import { TYPICAL_QRS_LEAD_MS } from '../../../services/beatAverage';
import { SEISMIC_LIVE_WINDOW_SEC, type ScgDetectionMode, type SeismicRawSnapshot } from '../../../services/seismicDsp';
import { valveErrors, type ValveErrors } from '../../../services/valveStats';
import type { CalmBeat } from '../../../services/valveBeats';
import { drawAveragedBeat, drawIntervalTrend, drawVisits, type BeatSplit } from './valveCanvas';
import type { ValveExpertTools, ValveModel } from './valveModel';

interface Row {
  name: string;
  value: string;
  error: string;
  calm: string;
  reference: string;
  source: MetricProvenance | 'DERIVED';
}

const SOURCE = { MEASURED: 'Measured', MODEL: 'Modeled', EXPLORATORY: 'Exploratory', DERIVED: 'Derived' } as const;
const derivedOf = (...deps: MetricProvenance[]): MetricProvenance | 'DERIVED' =>
  deps.every(d => d === 'MEASURED') ? 'DERIVED' : 'MODEL';

function change(now: number | null, calm: number | null | undefined, digits: number, unit: string, error: number | null): string {
  if (now === null || calm === null || calm === undefined) return '--';
  const d = now - calm;
  if (error !== null && Math.abs(d) <= error) return 'within error';
  return `${d > 0 ? '+' : ''}${d.toFixed(digits)}${unit}`;
}

/** Every number the module can stand behind, with its error, the person's own calm value and the published one. */
export function expertRows(
  snap: SeismicRawSnapshot,
  errors: ValveErrors,
  calm: CalmBeat | null,
  source: { interval: MetricProvenance; pep: MetricProvenance; signal: MetricProvenance }
): Row[] {
  const { bpm, pepMs, ivctMs, lvetMs, pepLvetRatio: ratio } = snap;
  const gated = snap.detectionMode === 'ECG_GATED' && snap.ecgGatedReady;
  const ms = (v: number | null) => (v === null ? '--' : `${Math.round(v)} ms`);
  const pm = (e: number | null, digits = 0, unit = ' ms') => (e === null ? '--' : `±${e.toFixed(digits)}${unit}`);
  const index = (v: number | null | undefined, slope: number, rate: number | null | undefined) =>
    typeof v === 'number' && typeof rate === 'number' ? v + slope * rate : null;
  const total = pepMs !== null && lvetMs !== null ? pepMs + lvetMs : null;
  const calmPepRef = gated ? calm?.pepMs ?? null : calm?.pepQrsMs ?? null;
  const calmTotal = calm && calmPepRef !== null && calm.lvetMs !== null ? calmPepRef + calm.lvetMs : null;
  const qLead = gated ? TYPICAL_QRS_LEAD_MS : 0;
  const ratioErrLabel = errors.ratio === null ? '--' : errors.ratio < 0.005 ? '<0.01' : `±${errors.ratio.toFixed(2)}`;
  const calmRatio = calm?.pepQrsMs != null && calm.lvetMs ? calm.pepQrsMs / calm.lvetMs : null;
  const ejecting = lvetMs !== null && bpm !== null ? (lvetMs * bpm) / 600 : null;
  const calmEjecting = calm?.lvetMs && calm.bpm ? (calm.lvetMs * calm.bpm) / 600 : null;
  const lveti = index(lvetMs, 1.7, bpm);
  const pepi = pepMs !== null ? index(pepMs + qLead, 0.4, bpm) : null;
  const calmPepi = calm?.pepQrsMs != null ? index(calm.pepQrsMs, 0.4, calm.bpm) : null;
  return [
    { name: gated ? 'R to aortic opening (PEP from R)' : 'Pre-ejection period (modeled lead)', value: ms(pepMs), error: pm(errors.pep), calm: change(pepMs, calmPepRef, 0, ' ms', errors.pep), reference: gated ? `add about ${TYPICAL_QRS_LEAD_MS} ms from QRS onset` : 'includes 34 ms modeled electromechanical delay', source: source.pep },
    { name: 'PEP index (PEP + 0.4 x HR)', value: ms(pepi), error: pm(errors.pep), calm: change(pepi, calmPepi, 0, ' ms', errors.pep), reference: '131 ms men / 133 ms women (Weissler 1968)', source: derivedOf(source.pep, source.signal) },
    { name: 'Ejection time (LVET)', value: ms(lvetMs), error: pm(errors.lvet), calm: change(lvetMs, calm?.lvetMs, 0, ' ms', errors.lvet), reference: bpm !== null ? `${Math.round(413 - 1.7 * bpm)} ms expected at ${bpm} bpm` : 'depends on heart rate', source: source.interval },
    { name: 'LVET index (LVET + 1.7 x HR)', value: ms(lveti), error: pm(errors.lvet), calm: change(lveti, index(calm?.lvetMs, 1.7, calm?.bpm), 0, ' ms', errors.lvet), reference: '413 ms men / 418 ms women (Weissler 1968)', source: derivedOf(source.interval, source.signal) },
    { name: 'PEP / LVET', value: ratio === null ? '--' : ratio.toFixed(2), error: ratioErrLabel, calm: change(ratio, calmRatio, 2, '', errors.ratio), reference: '0.28 to 0.40', source: derivedOf(source.pep, source.interval) },
    { name: 'Isovolumic contraction (IVCT, MC to AO)', value: ms(ivctMs), error: pm(errors.ivct), calm: change(ivctMs, calm?.ivctMs, 0, ' ms', errors.ivct), reference: 'compare with yourself', source: source.interval },
    { name: gated ? 'R to aortic closure' : 'Electromechanical systole (QS2, modeled lead)', value: ms(total), error: pm(errors.total), calm: change(total, calmTotal, 0, ' ms', errors.total), reference: gated ? 'electromechanical systole less the QRS lead' : 'includes 34 ms modeled electromechanical delay', source: derivedOf(source.pep, source.interval) },
    { name: 'Share of the beat spent ejecting', value: ejecting === null ? '--' : `${ejecting.toFixed(0)}%`, error: '--', calm: change(ejecting, calmEjecting, 0, '%', 1), reference: 'rises with heart rate', source: derivedOf(source.interval, source.signal) },
    { name: 'Valve band share, 15 to 45 Hz', value: snap.valveReady ? `${Math.round(snap.valveIndex * 100)}%` : '--', error: '--', calm: '--', reference: 'against 1 to 8 Hz body movement', source: source.signal },
    { name: 'Beat to average match (Pearson r)', value: snap.ensemble ? (snap.consistency / 100).toFixed(2) : '--', error: '--', calm: '--', reference: `${snap.beats} beats`, source: source.signal },
    { name: 'Chest motion (RMS)', value: snap.hasData ? `${snap.motionRmsMg.toFixed(0)} mG` : '--', error: '--', calm: '--', reference: `stillness ${snap.stillness}%, gate 35%`, source: source.signal }
  ];
}

export const ValveEmpirical: React.FC<{ v: ValveModel; tools: ValveExpertTools }> = ({ v, tools }) => {
  const { isDarkMode, snap, evaluation, isHidden, isPowered } = v;
  const c = useChartColors();
  const [split, setSplit] = useState<BeatSplit>('all');
  const beatHover = useRef<number | null>(null);
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strong = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const panel = 'heart-bento-card rounded-2xl border p-3 sm:p-4 min-w-0 border-[rgb(var(--ht-border-rgb)/0.78)]';
  const well = 'w-full overflow-hidden rounded-xl';

  const errors = useMemo<ValveErrors>(
    () =>
      evaluation.fiducialsValid
        ? valveErrors(snap.beatTraces, snap.bpm, snap.detectionMode, snap.pepMs)
        : { pep: null, ivct: null, lvet: null, total: null, ratio: null },
    [snap, evaluation.fiducialsValid]
  );
  const { provenance } = evaluation;
  const rows = useCalmReadout(
    expertRows(snap, errors, v.calm, {
      signal: provenance.accProvenance,
      interval: provenance.fiducialProvenance,
      pep: snap.detectionMode === 'ECG_GATED' && snap.ecgGatedReady ? provenance.ecgGatedPepProvenance : provenance.templatePepProvenance
    })
  );
  const status = useCalmReadout(
    [
      { LIVE_POLAR_H10_ACC: 'Polar H10', DEMO_SIMULATOR: 'Demo heart', UNVERIFIED_ACC: 'Unverified sensor', DISCONNECTED: 'No signal' }[provenance.sourceMode],
      snap.fs > 0 ? `${Math.round(snap.fs)} Hz` : '',
      `${snap.beats} beats`,
      evaluation.opState.replace(/_/g, ' ').toLowerCase()
    ]
      .filter(Boolean)
      .join(' · ')
  );

  const drawBeat = useCallback(
    (frame: CanvasDrawContext) => drawAveragedBeat(frame, { snap, errors, split, calm: v.calm, hoverX: beatHover.current }),
    [snap, errors, split, v.calm]
  );
  const drawTrend = useCallback((frame: CanvasDrawContext) => drawIntervalTrend(frame, { history: tools.history }), [tools.history]);
  const drawKept = useCallback((frame: CanvasDrawContext) => drawVisits(frame, { kept: v.kept }), [v.kept]);
  const live = tools.frozen ? 'ondemand' : 'continuous';
  const key = `${snap.version}-${tools.gain}-${tools.mode}-${tools.frozen}`;
  const stage = { isMinimized: isHidden, isPowered } as const;
  const heading = (title: string, note?: React.ReactNode) => (
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h4 className={`text-sm font-semibold ${strong}`}>{title}</h4>
      {note && <span className={`text-[11px] ${muted}`}>{note}</span>}
    </div>
  );

  return (
    <div data-keep-top-controls="true" className="flex flex-col gap-3.5 min-w-0">
      <ModuleActionStrip
        left={
          <>
            <ActionSegmentedControl<ScgDetectionMode>
              ariaLabel="How beats are lined up"
              options={[{ value: 'ECG_GATED', label: 'ECG-gated' }, { value: 'TEMPLATE', label: 'Self-gated' }]}
              value={tools.mode}
              onChange={tools.onMode}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
            <ActionSegmentedControl<1 | 2 | 4>
              ariaLabel="Gain of the live trace"
              options={[{ value: 1, label: '1x' }, { value: 2, label: '2x' }, { value: 4, label: '4x' }]}
              value={tools.gain}
              onChange={tools.onGain}
              accent="cyan"
              isDarkMode={isDarkMode}
            />
          </>
        }
        right={
          <>
            <ActionToggleButton active={v.listening} onClick={v.onListen} icon={<Headphones className="w-3.5 h-3.5" />} label={v.listening ? 'Listening' : 'Listen'} accent="cyan" isDarkMode={isDarkMode} />
            <ActionToggleButton active={tools.frozen} onClick={tools.onFreeze} icon={tools.frozen ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />} label={tools.frozen ? 'Resume' : 'Freeze'} accent="cyan" isDarkMode={isDarkMode} />
            <ActionToggleButton onClick={tools.onExport} icon={<Download className="w-3.5 h-3.5" />} label="Export CSV" accent="cyan" isDarkMode={isDarkMode} />
          </>
        }
      />
      <p className={`text-xs ${muted}`}>{status}</p>
      {v.notice && <p className={`text-xs ${strong}`} role="status">{v.notice}</p>}

      <section className={panel}>
        {heading('Live: ECG and chest acceleration', `${SEISMIC_LIVE_WINDOW_SEC} s · 5 to 45 Hz along the beat’s own axis · dashed: R peaks`)}
        <div className={`h-24 ${well}`}>
          <CanvasStage themed {...stage} mode={live} redrawKey={key} onDraw={tools.drawEcg} ariaLabel="Live ECG over the same seconds as the chest trace" />
        </div>
        <div
          className={`mt-1 h-48 ${well}`}
          onPointerMove={e => tools.onChestHover(e.clientX - e.currentTarget.getBoundingClientRect().left)}
          onPointerLeave={() => tools.onChestHover(null)}
        >
          <CanvasStage themed {...stage} mode={live} redrawKey={key} onDraw={tools.drawChest} ariaLabel="Live chest acceleration with the aortic openings marked" />
        </div>
      </section>

      <div className={`grid grid-cols-1 gap-3.5 min-w-0 ${tools.history.length > 2 ? 'lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]' : ''}`}>
        <section className={panel}>
          {heading(
            'Averaged beat',
            <span className="inline-flex items-center gap-2">
              <span className="max-sm:hidden">{split === 'all' ? `shaded: 95% of the mean${v.calm ? ', dashed: calm beat' : ''}` : 'split at the median RR'}</span>
              <ActionSegmentedControl<BeatSplit>
                ariaLabel="Which beats to average"
                options={[{ value: 'all', label: 'All' }, { value: 'rate', label: 'Faster / slower' }]}
                value={split}
                onChange={setSplit}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </span>
          )}
          <div
            className={`h-80 ${well}`}
            onPointerMove={e => { beatHover.current = e.clientX - e.currentTarget.getBoundingClientRect().left; }}
            onPointerLeave={() => { beatHover.current = null; }}
          >
            <CanvasStage themed {...stage} mode="continuous" maxFps={30} onDraw={drawBeat} ariaLabel="Beat-averaged seismocardiogram with valve markers, intervals and 95% band" />
          </div>
        </section>
        {tools.history.length > 2 && (
        <section className={panel}>
          {heading('This visit')}
          <div className={`h-80 ${well}`}>
            <CanvasStage themed {...stage} mode="ondemand" redrawKey={`${tools.history.length}-${tools.history[tools.history.length - 1]?.tMs ?? 0}`} onDraw={drawTrend} ariaLabel="Ejection time, pre-ejection period and heart rate over this visit" />
          </div>
        </section>
        )}
      </div>

      <section className={panel}>
        {heading('Every number', 'error: 95%, jackknife over beats')}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className={muted}>
              <tr>
                {['Measure', 'Now', 'Error', ...(v.calm ? ['Against your calm beat'] : []), 'Reference', 'Source'].map(h => (
                  <th key={h} scope="col" className={`py-1.5 pr-4 font-medium ${h === 'Reference' || h === 'Source' ? 'max-md:hidden' : ''}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.name} className="border-t border-[rgb(var(--ht-border-rgb)/0.4)]">
                  <th scope="row" className={`py-2 pr-4 font-medium ${strong}`}>{r.name}</th>
                  <td className="py-2 pr-4 font-mono text-sm font-semibold tabular-nums whitespace-nowrap" style={{ color: c.heartText }}>{r.value}</td>
                  <td className={`py-2 pr-4 font-mono tabular-nums whitespace-nowrap ${muted}`}>{r.error}</td>
                  {v.calm && <td className={`py-2 pr-4 font-mono tabular-nums ${muted}`}>{r.calm}</td>}
                  <td className={`py-2 pr-4 max-md:hidden ${muted}`}>{r.reference}</td>
                  <td className={`py-2 max-md:hidden ${muted}`}>{SOURCE[r.source]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={`mt-2 text-xs ${muted}`}>
          {v.calm ? '' : 'Your calm beat is learned from three visits. '}
          Relaxation time and the Tei index need the mitral valve’s opening, which this signal doesn’t show clearly enough to mark, so they aren’t here.
        </p>
      </section>

      <div className={`grid grid-cols-1 gap-3.5 min-w-0 ${v.kept.length > 1 ? 'lg:grid-cols-2' : ''}`}>
        <section className={panel}>
          {heading('Spectrogram', 'dashed: 15 to 45 Hz valve band')}
          <div className={`h-64 ${well}`}>
            <CanvasStage themed {...stage} mode={live} redrawKey={key} onDraw={tools.drawSpectrogram} ariaLabel="Spectrogram of chest acceleration" />
          </div>
        </section>
        {v.kept.length > 1 && (
        <section className={panel}>
          {heading('By visit', `${v.kept.length} kept`)}
          <div className={`h-64 ${well}`}>
            <CanvasStage themed {...stage} mode="ondemand" redrawKey={`${v.kept.length}-${v.kept[v.kept.length - 1]?.quietSec ?? 0}`} onDraw={drawKept} ariaLabel="Ejection index, pre-ejection period and quiet time by visit" />
          </div>
        </section>
        )}
      </div>

      <DualLensPanel
        classicalTitle="Method"
        classicalBody="Three-axis chest acceleration is band-passed at 5 to 45 Hz without phase shift and read along the axis the heartbeat pushes in. Up to 24 beats of the last 32 s are lined up on the ECG R peak, or on their own opening tap when self-gated, and averaged. MC, AO and AC are marked only where the average stands clear of its standard error; AC is searched around the ejection time expected at this heart rate. Errors come from leaving out one beat at a time and marking again. Everything stops below 35% stillness. Time still counts while the beats read clearly and the chest stays still."
        classicalFormula="SE_jack = sqrt((n-1)/n * sum (t_i - mean t)^2)  |  VBR = P_v / (P_v + P(1-8 Hz)), P_v = mean - median of P(15-45 Hz)  |  LVET expected = 413 - 1.7 x HR"
        frontierTitle="The chest as a drumhead"
        frontierBody="Each closing valve strikes the chest wall from the inside. The same few milligravities carry the timing of the whole beat out to the skin."
        frontierCitation="Inan et al. (2015) IEEE JBHI; Taebi et al. (2019) Vibration; Weissler et al. (1968) Circulation"
        isDarkMode={isDarkMode}
      />
    </div>
  );
};
