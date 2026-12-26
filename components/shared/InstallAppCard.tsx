import React, { useSyncExternalStore } from 'react';
import { CheckCircle2, Download } from 'lucide-react';
import { getInstallState, promptInstall, subscribeInstallState } from '../../services/pwa/installPrompt';
import { isOfflineReady, subscribeOfflineReady } from '../../services/pwa/registerServiceWorker';

/** Install and offline status in one self-contained card. Renders nothing when there is nothing true to say. */
export const InstallAppCard: React.FC<{ className?: string }> = ({ className = '' }) => {
  const install = useSyncExternalStore(subscribeInstallState, getInstallState);
  const offline = useSyncExternalStore(subscribeOfflineReady, isOfflineReady);

  if (install === 'unavailable' && !offline) return null;

  return (
    <section
      aria-label="Install the app"
      className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${className}`}
      style={{
        color: 'var(--ht-text)',
        background: 'rgb(var(--ht-card-rgb))',
        borderColor: 'rgb(var(--ht-border-rgb) / 0.65)'
      }}
    >
      <div className="min-w-0 text-sm">
        <p className="font-semibold">
          {install === 'installed' ? 'Installed' : install === 'unavailable' ? 'Ready offline' : 'Keep the app on this device'}
        </p>
        {install === 'share-menu' && (
          <ol className="mt-1 list-decimal pl-5 opacity-80">
            <li>Tap Share.</li>
            <li>Tap Add to Home Screen.</li>
          </ol>
        )}
        {offline && (
          <p className="mt-1 flex items-center gap-1.5 opacity-80">
            <CheckCircle2 size={14} aria-hidden="true" />
            {install === 'unavailable' ? 'Opens without internet.' : 'Ready offline'}
          </p>
        )}
      </div>
      {install === 'can-install' && (
        <button
          type="button"
          onClick={() => void promptInstall()}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-full border px-4 text-sm font-semibold"
          style={{ borderColor: 'rgb(var(--ht-border-rgb))' }}
        >
          <Download size={16} aria-hidden="true" />
          Install app
        </button>
      )}
    </section>
  );
};
