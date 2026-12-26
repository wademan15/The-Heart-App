import React, { useEffect, useRef, useState } from 'react';
import { Download, RotateCcw, Upload } from 'lucide-react';
import { getIntuitiveBentoSurface } from '../vagalHub/IntuitiveBentoPrimitives';
import type { ExperimentLedger, ImportOutcome } from './useExperimentLedger';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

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

interface RecordActionsProps {
  ledger: ExperimentLedger;
  isDarkMode: boolean;
  /** Record actions wait until the running session has ended */
  isRunning: boolean;
  onSaveFile: () => void;
  /** Erases every saved session of both experiments and begins an empty ledger */
  onStartFresh: () => Promise<void>;
}

/** State of the shared record, with the buttons that save it, add to it and start it fresh. */
export const RecordActions: React.FC<RecordActionsProps> = ({
  ledger,
  isDarkMode,
  isRunning,
  onSaveFile,
  onStartFresh
}) => {
  const { subtleText } = getIntuitiveBentoSurface(isDarkMode);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** Number of entries in the file just saved. Starting fresh erases only what that file holds. */
  const [savedEntries, setSavedEntries] = useState<number | null>(null);

  const { entryCount } = ledger;
  const readyToErase = savedEntries !== null && savedEntries === entryCount && entryCount > 0;
  useEffect(() => {
    if (savedEntries === null) return;
    const timer = window.setTimeout(() => setSavedEntries(null), 20_000);
    return () => window.clearTimeout(timer);
  }, [savedEntries]);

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

  return (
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
  );
};

/** The frozen analysis card of an experiment, line by line. */
export const ProtocolCard: React.FC<{ card: Record<string, unknown>; isDarkMode: boolean }> = ({
  card,
  isDarkMode
}) => {
  const { subtleText, headingText } = getIntuitiveBentoSurface(isDarkMode);
  return (
    <details className={`text-[11px] font-mono ${subtleText}`}>
      <summary className="cursor-pointer">Frozen analysis card</summary>
      <dl className="mt-1.5 grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
        {Object.entries(card).map(([key, value]) => (
          <React.Fragment key={key}>
            <dt>{key}</dt>
            <dd className={headingText}>{Array.isArray(value) ? value.join(', ') : String(value)}</dd>
          </React.Fragment>
        ))}
      </dl>
    </details>
  );
};
