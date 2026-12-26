import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, RotateCcw, Upload } from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import { useLens } from '../../shared/DualLensCard';
import { HUNCH_PROTOCOL_V4 } from '../../../services/hunchEvidence';
import { IntuitiveBentoCard, getIntuitiveBentoSurface } from '../vagalHub/IntuitiveBentoPrimitives';
import { drawEvidenceCurve } from './prestimulusIntuitiveCanvas';
import type { HunchLedger, ImportOutcome } from './useHunchLedger';

interface EvidencePanelProps {
  ledger: HunchLedger;
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  /** Record actions wait until the running session has ended */
  isRunning: boolean;
  onSaveFile: () => void;
  /** Erases every saved session and begins an empty ledger */
  onStartFresh: () => Promise<void>;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const signed = (v: number, digits = 2): string => `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;

function describeImport(result: ImportOutcome): string {
  if (result.ok === false) {
    return {
      unreadable: 'That file is not a saved record from this app.',
      changed: 'That file was changed after it was saved, so nothing was added.',
      'no-room': 'This browser is out of room, so nothing was added.'
    }[result.reason];
  }
  const kept = result.conflicts > 0 ? ` ${plural(result.conflicts, 'session')} differ, so yours stayed as is.` : '';
  return result.added === 0
    ? `Nothing new in that file.${kept}`
    : `Added ${plural(result.added, 'session')}. ${result.alreadyHere} already here.${kept}`;
}

/** The result across every counted session, and the record it rests on. Shown in both lenses. */
export const EvidencePanel: React.FC<EvidencePanelProps> = ({
  ledger,
  isDarkMode,
  isHidden,
  isPowered,
  isRunning,
  onSaveFile,
  onStartFresh
}) => {
  const { isIntuitive, t } = useLens();
  const { subtleText, headingText, innerSurface } = getIntuitiveBentoSurface(isDarkMode);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** Number of entries in the file just saved. Starting fresh erases only what that file holds. */
  const [savedEntries, setSavedEntries] = useState<number | null>(null);

  const { evidence, tally, entryCount } = ledger;
  const readyToErase = savedEntries !== null && savedEntries === entryCount && entryCount > 0;
  useEffect(() => {
    if (savedEntries === null) return;
    const timer = window.setTimeout(() => setSavedEntries(null), 20_000);
    return () => window.clearTimeout(timer);
  }, [savedEntries]);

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
  const oddsLine =
    p === null
      ? evidence && evidence.sessions > 0
        ? `${evidence.cleanRounds} of ${HUNCH_PROTOCOL_V4.minRounds} clean`
        : 'No strap sessions yet'
      : p < 0.05
        ? `${Math.max(1, Math.round(p * 100))}% luck odds`
        : 'Matches Chance';

  const tallyLine = [
    `${plural(tally.completed, 'session')} counted, ${plural(evidence?.cleanRounds ?? 0, 'clean round')}`,
    `${tally.stopped} stopped early`,
    tally.shownLive > 0 ? `${tally.shownLive} shown live` : null,
    tally.earlierMethod > 0 ? `${tally.earlierMethod} from the earlier method` : null
  ]
    .filter(Boolean)
    .join(' · ');

  const recordLine =
    ledger.intact === false
      ? `Entry ${ledger.brokenAt} was changed outside the app, so the totals are paused`
      : !ledger.persistent
        ? 'This browser forgets the record when the page closes. Save the file to keep it.'
        : entryCount > 0
          ? `Record intact, ${plural(entryCount, 'entry', 'entries')}`
          : 'Finished strap sessions add up here';

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) setMessage(describeImport(await ledger.importFile(await file.text())));
  };

  const onFreshPress = async () => {
    if (readyToErase) {
      await onStartFresh();
      setSavedEntries(null);
      setMessage('Record erased. A new one starts now.');
      return;
    }
    onSaveFile();
    setSavedEntries(entryCount);
    setMessage('Your record was saved as a file. Press again to erase it here and start fresh.');
  };

  const buttonClass = `inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap disabled:opacity-45 ${
    isDarkMode
      ? 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
      : 'bg-white border-slate-300 text-slate-700 hover:text-slate-950'
  }`;
  const eraseClass = isDarkMode
    ? 'bg-rose-500/15 border-rose-500/45 text-rose-200'
    : 'bg-rose-50 border-rose-300 text-rose-800';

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
            <div className={`text-2xl font-bold tabular-nums leading-tight ${headingText}`}>{oddsLine}</div>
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

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span role="status" className={`text-[11px] leading-snug ${subtleText}`}>
          {message ?? recordLine}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass} disabled={isRunning} onClick={onSaveFile}>
            <Download size={12} />
            <span>Save Record</span>
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={isRunning}
            onClick={() => fileRef.current?.click()}
            title="Add the sessions from a record saved on another device"
          >
            <Upload size={12} />
            <span>Add From File</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Record file to add"
            onChange={onPickFile}
          />
          {entryCount > 0 && (
            <button
              type="button"
              className={readyToErase ? `${buttonClass} ${eraseClass}` : buttonClass}
              disabled={isRunning}
              onClick={onFreshPress}
              title="Saves your whole record as a file, then erases it here"
            >
              <RotateCcw size={12} />
              <span>{readyToErase ? 'Erase and Start Fresh' : 'Start Fresh'}</span>
            </button>
          )}
        </div>
      </div>

      {!isIntuitive && (
        <details className={`text-[11px] font-mono ${subtleText}`}>
          <summary className="cursor-pointer">Frozen analysis card</summary>
          <dl className="mt-1.5 grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
            {Object.entries(HUNCH_PROTOCOL_V4).map(([key, value]) => (
              <React.Fragment key={key}>
                <dt>{key}</dt>
                <dd className={headingText}>{Array.isArray(value) ? value.join(', ') : String(value)}</dd>
              </React.Fragment>
            ))}
          </dl>
        </details>
      )}
    </IntuitiveBentoCard>
  );
};
