import React, { useCallback } from 'react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { useLens } from '../../shared/DualLensCard';
import { evidenceInWords } from '../../../services/experimentStats';
import { HUNCH_PROTOCOL_V4 } from '../../../services/hunchEvidence';
import { IntuitiveBentoCard, getIntuitiveBentoSurface } from '../vagalHub/IntuitiveBentoPrimitives';
import { drawEvidenceCurve } from './prestimulusIntuitiveCanvas';
import { ProtocolCard } from './RecordActions';
import type { ExperimentLedger } from './useExperimentLedger';

interface EvidencePanelProps {
  ledger: ExperimentLedger;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  recordActions: React.ReactNode;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const signed = (v: number, digits = 2): string => `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;

/** The Hunch Check result across every counted session. Shown in both lenses. */
export const EvidencePanel: React.FC<EvidencePanelProps> = ({
  ledger,
  isDarkMode,
  isHidden,
  isPowered,
  recordActions
}) => {
  const { isIntuitive, t } = useLens();
  const { subtleText, headingText, innerSurface } = getIntuitiveBentoSurface(isDarkMode);
  const { evidence, tally } = ledger;
  const curve = evidence?.curve ?? [];
  const drawCurve = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      drawEvidenceCurve(ctx, width, height, {
        curve,
        isDarkMode,
        labels: isIntuitive
          ? { above: 'Before startling', below: 'Before calm', band: 'Pure chance stays in this band' }
          : { above: 'z +', below: 'z -', band: 'chance band, z = +/-1.96' }
      });
    },
    [curve, isDarkMode, isIntuitive]
  );

  const p = evidence?.comparison?.pPerm ?? null;
  const resultLine =
    evidence?.bf10 != null
      ? evidenceInWords(evidence.bf10, 'a hunch')
      : evidence && evidence.sessions > 0
        ? `${evidence.cleanRounds} of ${HUNCH_PROTOCOL_V4.minRounds} clean`
        : 'No strap sessions yet';

  const tallyLine = [
    `${plural(tally.completed, 'session')} counted, ${plural(evidence?.cleanRounds ?? 0, 'clean round')}`,
    `${tally.stopped} stopped early`,
    tally.shownLive > 0 ? `${tally.shownLive} shown live` : null,
    tally.earlierMethod > 0 ? `${tally.earlierMethod} from the earlier method` : null
  ]
    .filter(Boolean)
    .join(' · ');

  const cmp = evidence?.comparison ?? null;
  const drift = evidence?.drift ?? null;
  const numbers: [string, string][] = [
    ['Pooled z', evidence?.z != null ? signed(evidence.z) : '--'],
    ['Permutation p', p !== null ? (p < 0.001 ? '<0.001' : p.toFixed(3)) : '--'],
    ["Cohen's d", cmp ? `${cmp.cohenD.toFixed(2)} [${cmp.dCiLow.toFixed(2)}, ${cmp.dCiHigh.toFixed(2)}]` : '--'],
    ['BF10', evidence?.bf10 != null ? evidence.bf10.toPrecision(3) : '--'],
    [
      'Expectation drift',
      drift
        ? `${signed(drift.slope)} bpm/step [${drift.ciLow.toFixed(2)}, ${drift.ciHigh.toFixed(2)}]`
        : '--'
    ]
  ];

  return (
    <IntuitiveBentoCard
      title={t('EVIDENCE SO FAR', 'CUMULATIVE EVIDENCE (PROTOCOL 4)')}
      caption={t(
        'Every finished, sealed strap session added together. Stopped ones stay on the record but never count.',
        'Completed, sealed hardware sessions of protocol 4 only. Pooled z is recomputed after each session.'
      )}
      isDarkMode={isDarkMode}
    >
      <div className="grid grid-cols-1 md:grid-cols-[minmax(200px,1fr)_2fr] gap-3 items-center min-w-0">
        <div className="min-w-0">
          {isIntuitive ? (
            <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>{resultLine}</div>
          ) : (
            <dl className="flex flex-col gap-1 text-xs font-mono tabular-nums">
              {numbers.map(([label, value]) => (
                <div key={label} className="flex flex-wrap justify-between gap-x-3">
                  <dt className={subtleText}>{label}</dt>
                  <dd className={`font-semibold ${headingText}`}>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <p className={`text-xs leading-snug mt-1.5 ${subtleText}`}>{tallyLine}</p>
        </div>
        {curve.some(z => z !== null) && (
          <div className={`h-[120px] w-full relative rounded-xl border overflow-hidden ${innerSurface}`}>
            <CanvasStage
              onDraw={drawCurve}
              mode="ondemand"
              redrawKey={`${curve.join()}-${isDarkMode}-${isIntuitive}`}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={t('How the result moved after each session', 'Cumulative pooled z per session')}
            />
          </div>
        )}
      </div>

      {recordActions}

      {!isIntuitive && <ProtocolCard card={HUNCH_PROTOCOL_V4} isDarkMode={isDarkMode} />}
    </IntuitiveBentoCard>
  );
};
