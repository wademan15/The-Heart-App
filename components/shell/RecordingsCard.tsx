import React, { useEffect, useState } from 'react';
import { Activity, Download, FileText, RotateCcw, Trash2 } from 'lucide-react';
import { recordingVault, type StoredRecording } from '../../services/recordingVault';
import { formatLength } from '../../utils/formatLength';
import type { ScienceLens } from '../shared/DualLensCard';

interface RecordingsCardProps {
  onReplay: (rec: StoredRecording) => Promise<void>;
  onSaveReport: (rec: StoredRecording) => Promise<void>;
  onSaveEdf: (rec: StoredRecording) => Promise<void>;
  onSaveFile: (rec: StoredRecording) => Promise<void>;
  globalLens: ScienceLens;
  isReplaying: boolean;
  cardCls: string;
  titleCls: string;
  mutedCls: string;
  buttonCls: string;
}

type BusyAction = 'replay' | 'report' | 'edf' | 'file';

function formatSize(bytes: number): string {
  const mb = bytes / 1_000_000;
  return mb < 1 ? 'under 1 MB' : `${Math.round(mb)} MB`;
}

const whenFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit'
});

/** Every raw recording kept on this device, newest first. Hidden until there is one. */
export const RecordingsCard: React.FC<RecordingsCardProps> = ({
  onReplay,
  onSaveReport,
  onSaveEdf,
  onSaveFile,
  globalLens,
  isReplaying,
  cardCls,
  titleCls,
  mutedCls,
  buttonCls
}) => {
  const [recordings, setRecordings] = useState<StoredRecording[]>([]);
  const [isPersistent, setIsPersistent] = useState(true);
  const [busy, setBusy] = useState<{ id: string; action: BusyAction } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;
    const refresh = async () => {
      const [list, persistent] = await Promise.all([recordingVault.list(), recordingVault.isPersistent()]);
      if (!isCurrent) return;
      setRecordings(list);
      setIsPersistent(persistent);
    };
    const refreshOrLog = () => void refresh().catch(err => console.error('Could not list the recordings', err));
    refreshOrLog();
    const unsubscribe = recordingVault.subscribe(refreshOrLog);
    return () => {
      isCurrent = false;
      unsubscribe();
    };
  }, []);

  if (recordings.length === 0) return null;

  const run = async (rec: StoredRecording, action: BusyAction, fn: (rec: StoredRecording) => Promise<void>) => {
    setBusy({ id: rec.id, action });
    try {
      await fn(rec);
    } finally {
      setBusy(null);
    }
  };

  const edfLabel = globalLens === 'INTUITIVE' ? 'Save for ECG apps' : 'Save EDF+';

  return (
    <div className={`rounded-2xl border p-4 space-y-1 ${cardCls}`}>
      <div className="space-y-0.5">
        <div className={`text-sm font-semibold ${titleCls}`}>Your recordings</div>
        <p className={`text-xs leading-snug ${mutedCls}`}>
          {isPersistent
            ? 'Kept on this device until you delete them.'
            : 'This browser forgets them when the page closes, so save the file of any you want to keep.'}
        </p>
      </div>
      <ul className="divide-y divide-[rgb(var(--ht-border-rgb)/0.6)]">
        {recordings.map(rec => {
          const isRunning = rec.state === 'running';
          const from = rec.source === 'SIMULATOR' ? 'Demo heart' : rec.deviceName;
          const hasEcg = rec.summary.ecgSamples > 0;
          const isActionBusy = (action: BusyAction) => busy?.id === rec.id && busy.action === action;
          const facts = [
            formatLength(rec.durationMs),
            from,
            `${rec.summary.rrBeats} beats`,
            hasEcg ? 'heart trace' : null,
            formatSize(rec.bytes)
          ].filter(Boolean);
          return (
            <li key={rec.id} className="py-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0">
                <div className={`text-xs font-semibold ${titleCls}`}>{whenFormat.format(rec.startedAtMs)}</div>
                <div className={`text-xs leading-snug ${mutedCls}`}>
                  {isRunning ? `Recording now, ${from}` : facts.join(', ')}
                </div>
                {rec.state === 'cut-short' && (
                  <div className={`text-xs leading-snug ${mutedCls}`}>
                    The page closed during this one. Everything up to there is here.
                  </div>
                )}
              </div>
              {!isRunning && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy !== null || isReplaying}
                    onClick={() => void run(rec, 'replay', onReplay)}
                    className={buttonCls}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>{isActionBusy('replay') ? 'Opening' : 'Replay'}</span>
                  </button>
                  {hasEcg && (
                    <>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void run(rec, 'report', onSaveReport)}
                        className={buttonCls}
                      >
                        <FileText size={13} aria-hidden="true" />
                        <span>{isActionBusy('report') ? 'Saving' : 'Save report'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void run(rec, 'edf', onSaveEdf)}
                        className={buttonCls}
                      >
                        <Activity size={13} aria-hidden="true" />
                        <span>{isActionBusy('edf') ? 'Saving' : edfLabel}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void run(rec, 'file', onSaveFile)}
                    className={buttonCls}
                  >
                    <Download size={13} aria-hidden="true" />
                    <span>{isActionBusy('file') ? 'Saving' : 'Save file'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      if (deleteId !== rec.id) {
                        setDeleteId(rec.id);
                        return;
                      }
                      setDeleteId(null);
                      void recordingVault.remove(rec.id);
                    }}
                    onBlur={() => setDeleteId(null)}
                    className={buttonCls}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    <span>{deleteId === rec.id ? 'Tap again to delete' : 'Delete'}</span>
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
