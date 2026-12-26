import React, { useEffect, useState } from 'react';
import { Download, RotateCcw, Trash2 } from 'lucide-react';
import { recordingVault, type StoredRecording } from '../../services/recordingVault';
import { formatLength } from '../../utils/formatLength';

interface RecordingsCardProps {
  onReplay: (rec: StoredRecording) => Promise<void>;
  onSaveFile: (rec: StoredRecording) => Promise<void>;
  isReplaying: boolean;
  cardCls: string;
  titleCls: string;
  mutedCls: string;
  buttonCls: string;
}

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
  onSaveFile,
  isReplaying,
  cardCls,
  titleCls,
  mutedCls,
  buttonCls
}) => {
  const [recordings, setRecordings] = useState<StoredRecording[]>([]);
  const [isPersistent, setIsPersistent] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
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

  const run = async (rec: StoredRecording, action: (rec: StoredRecording) => Promise<void>) => {
    setBusyId(rec.id);
    try {
      await action(rec);
    } finally {
      setBusyId(null);
    }
  };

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
          const facts = [
            formatLength(rec.durationMs),
            from,
            `${rec.summary.rrBeats} beats`,
            rec.summary.ecgSamples > 0 ? 'heart trace' : null,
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
                    disabled={busyId !== null || isReplaying}
                    onClick={() => void run(rec, onReplay)}
                    className={buttonCls}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>{busyId === rec.id ? 'Opening' : 'Replay'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void run(rec, onSaveFile)}
                    className={buttonCls}
                  >
                    <Download size={13} aria-hidden="true" />
                    <span>Save file</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId !== null}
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
