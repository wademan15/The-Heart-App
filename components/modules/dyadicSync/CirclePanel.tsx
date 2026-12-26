import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Check, Copy, LogOut, QrCode, Share2 } from 'lucide-react';
import { circleLink, type CircleStatus } from '../../../services/circleLink';
import { circleInviteLink } from '../../../services/circleInvite';
import { CIRCLE_NAME_MAX, formatCircleCode } from '../../../services/circleProtocol';

const NAME_KEY = 'heart.circle.name';

/** The name shown to others in a circle, remembered on this device only. */
export function restoreCircleName(): void {
  try {
    circleLink.setName(window.localStorage.getItem(NAME_KEY) ?? '');
  } catch {
    // Storage unavailable
  }
}

function rememberCircleName(name: string): void {
  circleLink.setName(name);
  try {
    window.localStorage.setItem(NAME_KEY, name);
  } catch {
    // Storage unavailable
  }
}

export const useCircle = () => useSyncExternalStore(circleLink.subscribe, circleLink.getSnapshot);

export const memberLabel = (name: string, index = 0): string => name || `Guest ${index + 1}`;

export const CircleNameField: React.FC<{ isDarkMode: boolean }> = ({ isDarkMode }) => {
  const [draft, setDraft] = useState(() => circleLink.getSnapshot().name);
  return (
    <label className="flex flex-wrap items-center gap-2 text-xs min-w-0">
      <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>Your name</span>
      <input
        value={draft}
        maxLength={CIRCLE_NAME_MAX}
        placeholder="Shown to your circle"
        autoComplete="nickname"
        onChange={e => {
          setDraft(e.target.value);
          rememberCircleName(e.target.value);
        }}
        className={fieldClass(isDarkMode)}
      />
    </label>
  );
};

const fieldClass = (dark: boolean) =>
  `min-w-0 w-44 rounded-lg border px-2.5 py-1.5 text-base sm:text-xs ${
    dark
      ? 'border-slate-700 bg-slate-900 text-slate-100 placeholder:text-slate-500'
      : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
  }`;

const STATUS_TEXT: Record<Exclude<CircleStatus, 'off'>, string> = {
  finding: 'Waiting for someone to join with this code.',
  linked: 'Connected. Heartbeats go straight from device to device.',
  unreachable: "Can't reach the meeting point. Still trying.",
  full: 'This circle is full. It holds 8 people.'
};

export const CirclePanel: React.FC<{
  isDarkMode: boolean;
  isIntuitive: boolean;
  selfBpm: number;
  selfIsDemo: boolean;
}> = ({ isDarkMode, isIntuitive, selfBpm, selfIsDemo }) => {
  const circle = useCircle();
  const [typed, setTyped] = useState('');
  const [badCode, setBadCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [wantQr, setWantQr] = useState(false);
  const [qr, setQr] = useState<string | null>(null);

  const link = circle.code ? circleInviteLink(circle.code) : null;
  const showQr = wantQr || circle.members.length === 0;

  useEffect(() => {
    setQr(null);
    setCopied(false);
    if (!link) return;
    let current = true;
    void import('uqr').then(
      ({ renderSVG }) => {
        if (current) setQr(`data:image/svg+xml,${encodeURIComponent(renderSVG(link, { border: 2 }))}`);
      },
      err => console.debug('QR code unavailable', err)
    );
    return () => {
      current = false;
    };
  }, [link]);

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const heading = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const button = `inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
    isDarkMode ? 'border-slate-700 bg-slate-900 text-slate-200' : 'border-slate-300 bg-white text-slate-700'
  }`;
  const primary =
    'inline-flex items-center justify-center rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap bg-emerald-500 hover:bg-emerald-400 text-slate-950';
  const demoBadge = (
    <span
      className={`rounded-full border px-1.5 text-[10px] font-semibold ${
        isDarkMode ? 'border-amber-500/50 text-amber-300' : 'border-amber-400 text-amber-800'
      }`}
    >
      DEMO
    </span>
  );

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setWantQr(true);
    }
  };

  if (circle.status === 'off' || !circle.code || !link) {
    return (
      <section
        aria-label="Invite someone far away"
        className={`rounded-2xl border p-3.5 flex flex-col gap-3 text-xs min-w-0 ${
          isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200 shadow-xs'
        }`}
      >
        <p className={`leading-snug ${subtle}`}>
          Share your live heartbeat with someone anywhere, and see theirs. Sharing starts when you start or join a circle
          and stops when you leave.
        </p>
        <CircleNameField isDarkMode={isDarkMode} />
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" className={primary} onClick={() => circleLink.create()}>
            Start a circle
          </button>
          <span className={subtle}>or</span>
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={e => {
              e.preventDefault();
              setBadCode(!circleLink.join(typed));
            }}
          >
            <input
              value={typed}
              onChange={e => {
                setTyped(e.target.value);
                setBadCode(false);
              }}
              placeholder="XXXX-XXXX"
              aria-label="Circle code"
              aria-invalid={badCode}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className={`${fieldClass(isDarkMode)} !w-32 font-mono uppercase`}
            />
            <button type="submit" disabled={!typed.trim()} className={`${button} disabled:opacity-45`}>
              Join with a code
            </button>
          </form>
        </div>
        {badCode && (
          <p role="alert" className={isDarkMode ? 'text-amber-300' : 'text-amber-800'}>
            That code doesn't look right. It has 8 letters and numbers.
          </p>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Your heart circle"
      className={`rounded-2xl border p-3.5 flex flex-col gap-3 text-xs min-w-0 ${
        isDarkMode ? 'bg-[#0b1220]/95 border-slate-800/85' : 'bg-white border-slate-200 shadow-xs'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <span className={subtle}>Circle code</span>
          <span data-circle-code className={`font-mono text-xl font-bold tracking-wider ${heading}`}>
            {formatCircleCode(circle.code)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={button} onClick={() => void copy()}>
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? 'Copied' : 'Copy link'}
          </button>
          {typeof navigator.share === 'function' && (
            <button
              type="button"
              className={button}
              onClick={() => void navigator.share({ title: 'Join my heart circle', url: link }).catch(() => undefined)}
            >
              <Share2 size={12} />
              Send
            </button>
          )}
          {circle.members.length > 0 && (
            <button type="button" className={button} aria-pressed={wantQr} onClick={() => setWantQr(v => !v)}>
              <QrCode size={12} />
              QR code
            </button>
          )}
          <button
            type="button"
            className={`${button} ${isDarkMode ? '!border-rose-500/45 !text-rose-200' : '!border-rose-300 !text-rose-800'}`}
            onClick={() => circleLink.leave()}
          >
            <LogOut size={12} />
            Leave
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3.5 min-w-0">
        {showQr && qr && (
          <img src={qr} alt="QR code that opens your invite link" className="h-40 w-40 rounded-lg shrink-0 self-center" />
        )}
        <div className="flex flex-col gap-2 min-w-0 flex-1">
          <p role="status" className={`leading-snug ${subtle}`}>
            {STATUS_TEXT[circle.status]}
          </p>
          <ul className="flex flex-col gap-1.5">
            <li className={`flex flex-wrap items-center gap-2 px-2.5 py-1 ${heading}`}>
              <span className="font-medium">You</span>
              {selfIsDemo && demoBadge}
              <span className="ml-auto tabular-nums">{selfBpm > 0 ? `${Math.round(selfBpm)} bpm` : '--'}</span>
            </li>
            {circle.members.map((m, i) => {
              const chosen = m.id === circle.partnerId;
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    data-circle-member
                    aria-pressed={chosen}
                    title={chosen ? 'Compared with you below' : 'Compare with this heart'}
                    onClick={() => circleLink.choosePartner(m.id)}
                    className={`w-full flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1 text-left ${heading} ${
                      chosen && circle.members.length > 1
                        ? isDarkMode
                          ? 'border-teal-500/50 bg-teal-500/10'
                          : 'border-teal-400 bg-teal-50'
                        : 'border-transparent'
                    }`}
                  >
                    <span className="font-medium break-words min-w-0">{memberLabel(m.name, i)}</span>
                    {m.source === 'demo' && demoBadge}
                    <span className={`tabular-nums ${subtle}`}>
                      {m.rttMs === null
                        ? 'connecting'
                        : isIntuitive
                          ? `${Math.round(m.rttMs)} ms away`
                          : `RTT ${Math.round(m.rttMs)} ms · clock ±${Math.round(m.clockErrorMs ?? 0)} ms`}
                    </span>
                    <span className="ml-auto tabular-nums">
                      {m.live && m.bpm > 0 ? `${Math.round(m.bpm)} bpm` : 'no heartbeat yet'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {circle.blocked > 0 && (
            <p className={`leading-snug ${isDarkMode ? 'text-amber-300' : 'text-amber-800'}`}>
              Someone has your code, but these two networks won't open a direct line. Try Wi-Fi instead of mobile data.
            </p>
          )}
          {circle.members.length >= 2 && (
            <div className="flex flex-wrap items-baseline gap-2 pt-1">
              <span className={subtle}>{isIntuitive ? 'Circle sync' : 'Circle sync (Kuramoto R)'}</span>
              <span className={`text-xl font-bold tabular-nums ${heading}`}>
                {circle.circle.ready ? `${Math.round(circle.circle.r * 100)}%` : '--'}
              </span>
              <span className={subtle}>
                {circle.circle.ready
                  ? `${circle.circle.members} live hearts` +
                    (isIntuitive ? '' : ` · mean pair PLV ${circle.circle.meanPairPlv.toFixed(2)}`)
                  : circle.circle.members < 2
                    ? 'needs two hearts on real sensors'
                    : `${Math.round(circle.circle.overlapSec)} of 32 s heard`}
              </span>
            </div>
          )}
          <CircleNameField isDarkMode={isDarkMode} />
        </div>
      </div>
    </section>
  );
};
