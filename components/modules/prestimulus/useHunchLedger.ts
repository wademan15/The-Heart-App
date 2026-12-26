import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { verifyLedger, type LedgerRecord, type LedgerState } from '../../../services/experimentLedger';
import { experimentLedgerStore, requestDurableStorage } from '../../../services/experimentLedgerStore';
import {
  buildExperimentFile,
  buildHunchRecord,
  computeHunchEvidence,
  findUnloggedSessions,
  parseExperimentFile,
  selectEvidenceSessions,
  tallyHunchLedger,
  type HunchEvidence,
  type HunchTally
} from '../../../services/hunchEvidence';
import type { LabSession } from '../../../services/prestimulus_labDsp';

export type ImportOutcome =
  | { ok: true; added: number; alreadyHere: number; conflicts: number }
  | { ok: false; reason: 'unreadable' | 'changed' | 'no-room' };

export interface HunchLedger {
  entryCount: number;
  /** Null until the ledger has been read. */
  intact: boolean | null;
  brokenAt: number | null;
  /** False when this browser will forget the record once the page closes. */
  persistent: boolean;
  tally: HunchTally;
  evidence: HunchEvidence | null;
  evidenceSessions: LabSession[];
  /** Records a finished or stopped strap session. Safe to call while unmounting. */
  record: (session: LabSession, stopReason?: string) => void;
  exportFile: () => string | null;
  importFile: (text: string) => Promise<ImportOutcome>;
  startNew: () => Promise<void>;
}

const NO_TALLY: HunchTally = { completed: 0, stopped: 0, shownLive: 0, earlierMethod: 0 };

/** Connects the Hunch Check to the shared experiment ledger. */
export function useHunchLedger(
  sessions: LabSession[],
  activeSessionId: string | null,
  /** Adds sessions to the saved rounds. Returns false when the browser is out of room. */
  saveSessions: (sessions: LabSession[]) => boolean
): HunchLedger {
  const [ledger, setLedger] = useState<LedgerState | null>(null);
  const [persistent, setPersistent] = useState(true);
  const [evidence, setEvidence] = useState<HunchEvidence | null>(null);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const ledgerRef = useRef(ledger);
  ledgerRef.current = ledger;

  const append = useCallback(async (records: LedgerRecord[]) => {
    setLedger(await experimentLedgerStore.append(records));
  }, []);

  useEffect(() => {
    void experimentLedgerStore.read().then(setLedger);
    void experimentLedgerStore.isPersistent().then(setPersistent);
  }, []);

  // Bring in sessions saved before the ledger existed and sessions cut off by a closed page
  useEffect(() => {
    if (!ledger) return;
    let timer = 0;
    const sweep = () => {
      const { records, nextCheckAt } = findUnloggedSessions(
        sessionsRef.current,
        ledger,
        activeSessionId,
        Date.now()
      );
      if (records.length > 0) void append(records);
      else if (nextCheckAt !== null) timer = window.setTimeout(sweep, Math.max(1000, nextCheckAt - Date.now()));
    };
    sweep();
    return () => window.clearTimeout(timer);
  }, [ledger, activeSessionId, append]);

  const check = useMemo(() => (ledger ? verifyLedger(ledger) : null), [ledger]);
  const evidenceSessions = useMemo(
    () => (ledger && check?.ok ? selectEvidenceSessions(sessions, ledger) : []),
    [ledger, check, sessions]
  );
  const tally = useMemo(() => (ledger ? tallyHunchLedger(ledger, sessions) : NO_TALLY), [ledger, sessions]);

  const evidenceKey = evidenceSessions.map(s => s.id).join();
  useEffect(() => {
    let current = true;
    void computeHunchEvidence(evidenceSessions).then(e => {
      if (current) setEvidence(e);
    });
    return () => {
      current = false;
    };
    // The sessions behind one key never change: each is pinned by its hash in the ledger
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evidenceKey]);

  const record = useCallback(
    (session: LabSession, stopReason?: string) => {
      if (session.completed) requestDurableStorage();
      void append([buildHunchRecord(session, stopReason, Date.now())]);
    },
    [append]
  );

  const exportFile = useCallback(
    () => (ledgerRef.current ? buildExperimentFile(ledgerRef.current, sessionsRef.current) : null),
    []
  );

  const importFile = useCallback(
    async (text: string): Promise<ImportOutcome> => {
      const file = parseExperimentFile(text);
      if (file.kind === 'rejected') return { ok: false, reason: file.reason };
      const here = new Set(sessionsRef.current.map(s => s.id));
      const incoming = file.sessions.filter(s => !here.has(s.id));
      if (incoming.length > 0 && !saveSessions(incoming)) return { ok: false, reason: 'no-room' };
      if (file.kind === 'earlier') {
        await append(incoming.map(s => buildHunchRecord(s)));
        return { ok: true, added: incoming.length, alreadyHere: file.sessions.length - incoming.length, conflicts: 0 };
      }
      const merged = await experimentLedgerStore.merge(file.ledger);
      setLedger(merged.state);
      return { ok: true, added: merged.added.length, alreadyHere: merged.alreadyHere, conflicts: merged.conflicts };
    },
    [append, saveSessions]
  );

  const startNew = useCallback(async () => {
    setLedger(await experimentLedgerStore.startNew());
  }, []);

  return {
    entryCount: ledger?.entries.length ?? 0,
    intact: check?.ok ?? null,
    brokenAt: check?.brokenAt ?? null,
    persistent,
    tally,
    evidence,
    evidenceSessions,
    record,
    exportFile,
    importFile,
    startNew
  };
}
