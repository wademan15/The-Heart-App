import React, { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { HRMData } from '../../../types';
import { useCircleBridge } from '../../../hooks/useCircleBridge';
import { circleInvite } from '../../../services/circleInvite';
import { circleLink } from '../../../services/circleLink';
import { formatCircleCode } from '../../../services/circleProtocol';
import { CircleNameField, restoreCircleName } from './CirclePanel';

/** App-wide side of the heart circle: publishes this device's beats and answers invite links. */
export const CircleBridge: React.FC<{
  hrmData: HRMData;
  coherenceScore: number;
  isDemo: boolean;
  isConnected: boolean;
  isDarkMode: boolean;
  onOpenTwoHeartSync: () => void;
}> = ({ isDarkMode, onOpenTwoHeartSync, ...self }) => {
  useCircleBridge(self);
  useEffect(restoreCircleName, []);
  const invite = useSyncExternalStore(circleInvite.subscribe, circleInvite.getPending);
  if (!invite) return null;

  return createPortal(
    <div
      role="dialog"
      aria-label="Heart circle invitation"
      className={`fixed z-[80] left-1/2 -translate-x-1/2 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] w-[min(400px,calc(100vw-24px))] rounded-2xl border border-[rgb(var(--ht-border-rgb))] bg-[rgb(var(--ht-card-rgb))] p-4 flex flex-col gap-3 shadow-xl ${
        isDarkMode ? 'text-slate-100' : 'text-slate-900'
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">You're invited to a heart circle</h2>
        <span className="font-mono text-xs">{formatCircleCode(invite)}</span>
      </div>
      <p className={`text-xs leading-snug ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
        Join to share your live heartbeat and see theirs. It stops when you leave.
      </p>
      <CircleNameField isDarkMode={isDarkMode} />
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="rounded-xl px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950"
          onClick={() => {
            circleLink.join(invite);
            circleInvite.clear();
            onOpenTwoHeartSync();
          }}
        >
          Join
        </button>
        <button
          type="button"
          className={`rounded-xl border px-4 py-2 text-xs font-medium ${
            isDarkMode ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'
          }`}
          onClick={() => circleInvite.clear()}
        >
          Not now
        </button>
      </div>
    </div>,
    document.body
  );
};
