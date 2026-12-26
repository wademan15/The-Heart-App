import React from 'react';
import { Play, Square } from 'lucide-react';
import { FIELD_PROTOCOL_V1, type FieldAnalysis, type FieldEvidence } from '../../../services/fieldExperimentDsp';
import { CanvasStage } from '../../shared/CanvasStage';
import { MetricReadout, type MetricProvenance } from '../../shared/DualLensCard';
import { ActionSegmentedControl, ActionToggleButton, ModuleActionStrip } from '../../shared/ModuleTemplatePrimitives';
import { IntuitiveBentoCard, getIntuitiveBentoSurface } from '../vagalHub/IntuitiveBentoPrimitives';
import type { FieldViewProps } from './FieldIntuitiveBento';
import { formatClock } from './fieldIntuitiveCanvas';
import { ProtocolCard } from './RecordActions';

interface FieldEmpiricalBentoProps extends FieldViewProps {
  /** Null while a run is on */
  analysis: FieldAnalysis | null;
  provenance: MetricProvenance;
  evidence: FieldEvidence | null;
}

const num = (v: number | null | undefined, digits = 2): string =>
  v === null || v === undefined ? '--' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;
const share = (ones: number, bits: number): string => (bits > 0 ? `${((ones / bits) * 100).toFixed(3)}%` : '--');

export const FieldEmpiricalBento: React.FC<FieldEmpiricalBentoProps> = props => {
  const { isDarkMode, isRunning, analysis: a, evidence: e } = props;
  const { innerSurface, subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);

  const run: [label: string, value: string, sub: string, tooltip: string][] = [
    ['Coupling r', num(a?.r, 3), a?.notScoreableBecause ?? 'coherence vs aimed z', 'Pearson r between per-second coherence and aimed bit deviation.'],
    ['Coupling p', a?.p != null ? a.p.toFixed(3) : '--', 'one-sided', 'Chance that fair, independent bits couple at least this strongly.'],
    ['Coupling z', num(a?.zRun), 'N(0,1) for fair bits', 'Coherence-weighted aimed deviation over its exact spread under fair bits.'],
    ['Aimed Z', num(a?.aimedZ), 'sum(s z) / sqrt(n)', 'Plain deviation of the whole stream in the aimed direction.'],
    ['Seconds', a ? String(a.validSec) : '--', a ? `${a.missingSec} missing` : 'valid', 'Seconds with both a draw and a clean coherence reading.'],
    ['Source balance', e ? share(e.ones, e.bits) : '--', e ? `${(e.bits / 1000).toFixed(0)}k bits, all runs` : 'ones', 'Share of ones over every bit drawn in strap runs.']
  ];
  const pooled: [string, string][] = [
    ['Coupling Stouffer Z', num(e?.linkZ)],
    ['Coupling p (one-sided)', e?.linkP != null ? e.linkP.toFixed(3) : '--'],
    ['Coupling BF10', e?.linkBf10 != null ? e.linkBf10.toPrecision(3) : '--'],
    ['Aimed Stouffer Z', num(e?.aimedZ)],
    ['Aimed BF10', e?.aimedBf10 != null ? e.aimedBf10.toPrecision(3) : '--'],
    ['Runs', e ? `${e.counted} counted, ${e.stopped} stopped, ${e.notScoreable} not scoreable` : '--']
  ];

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <ModuleActionStrip
        left={
          <>
            {props.experimentSwitch}
            {isRunning ? (
              <ActionToggleButton
                active
                accent="rose"
                isDarkMode={isDarkMode}
                onClick={props.onStop}
                icon={<Square size={11} />}
                label={`Abort ${formatClock(props.elapsedSec)}/${props.minutes}:00`}
                title="Aborted runs stay in the ledger and are never pooled"
              />
            ) : (
              <ActionToggleButton
                active={props.canStart}
                accent="cyan"
                isDarkMode={isDarkMode}
                disabled={!props.canStart}
                onClick={props.onStart}
                icon={<Play size={12} />}
                label="Start Run"
                title={props.startTitle}
              />
            )}
            <ActionSegmentedControl
              value={props.aim}
              onChange={v => !isRunning && props.onAim(v)}
              options={[
                { value: 'up' as const, label: 'Up (1s)' },
                { value: 'down' as const, label: 'Down (0s)' }
              ]}
              accent="cyan"
              isDarkMode={isDarkMode}
              ariaLabel="Aim direction"
            />
            <ActionSegmentedControl
              value={props.minutes}
              onChange={v => !isRunning && props.onMinutes(v)}
              options={[
                { value: 5 as const, label: '5 min' },
                { value: 10 as const, label: '10 min' },
                { value: 20 as const, label: '20 min' }
              ]}
              accent="cyan"
              isDarkMode={isDarkMode}
              ariaLabel="Run length"
            />
          </>
        }
      />

      <div className={`h-64 w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
        <CanvasStage
          onDraw={props.drawField}
          mode={props.isRevealing ? 'continuous' : 'ondemand'}
          redrawKey={props.fieldRedrawKey}
          isMinimized={props.isHidden}
          isPowered={props.isPowered}
          ariaLabel="Cumulative aimed deviation with 95% chance envelope, coherence below"
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 min-w-0">
        {run.map(([label, value, sub, tooltip]) => (
          <MetricReadout
            key={label}
            label={label}
            value={isRunning && label !== 'Source balance' ? 'sealed' : value}
            sublabel={sub}
            tooltip={tooltip}
            provenance={label === 'Source balance' ? 'MEASURED' : props.provenance}
            isDarkMode={isDarkMode}
          />
        ))}
      </div>

      <IntuitiveBentoCard
        title="CUMULATIVE EVIDENCE (FIELD PROTOCOL 1)"
        caption="Completed, scoreable hardware runs only. Stouffer Z is recomputed after each run."
        isDarkMode={isDarkMode}
      >
        <div className="grid grid-cols-1 md:grid-cols-[minmax(200px,1fr)_2fr] gap-3 items-center min-w-0">
          <dl className="flex flex-col gap-1 text-xs font-mono tabular-nums">
            {pooled.map(([label, value]) => (
              <div key={label} className="flex flex-wrap justify-between gap-x-3">
                <dt className={subtleText}>{label}</dt>
                <dd className={`font-semibold ${headingText}`}>{value}</dd>
              </div>
            ))}
          </dl>
          {props.drawEvidence && (
            <div className={`h-[120px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
              <CanvasStage
                onDraw={props.drawEvidence}
                mode="ondemand"
                redrawKey={props.evidenceRedrawKey}
                isMinimized={props.isHidden}
                isPowered={props.isPowered}
                ariaLabel="Cumulative Stouffer Z per run"
              />
            </div>
          )}
        </div>
        {props.recordActions}
        <ProtocolCard card={FIELD_PROTOCOL_V1} isDarkMode={isDarkMode} />
      </IntuitiveBentoCard>
    </div>
  );
};
