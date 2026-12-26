import React from 'react';
import { Bluetooth, Camera, Hand, Sparkles, Unplug } from 'lucide-react';
import type { SimPreset } from '../../types';
import type { HeartLinkState } from '../../services/heartLink';
import { getPhoneHeartKind } from '../../services/phoneHeartSource';

/**
 * Signal menu: the single home for "where does the heartbeat come from".
 *
 * One list, four sources. The header shows which one is live; nothing else in
 * the shell connects, disconnects or switches a source.
 */

export const SIM_PRESET_OPTIONS: { id: SimPreset; label: string; empirical: string }[] = [
  { id: 'RESONANCE_FLOW', label: 'Calm flow', empirical: 'Resonance flow' },
  { id: 'SYMPATHETIC_SURGE', label: 'High alert', empirical: 'Sympathetic surge' },
  { id: 'VAGAL_RECOVERY', label: 'Deep unwind', empirical: 'Vagal recovery' },
  { id: 'DEEP_SYNTROPY', label: 'Steady sync', empirical: 'Deep syntropy' },
  { id: 'DONG_CHIRP_BENCHMARK', label: 'Rising pace', empirical: 'Chirp benchmark' },
  { id: 'PVC_ECTOPIC_STRESS', label: 'Skipped beats', empirical: 'PVC ectopic stress' }
];

export type SignalSourceId = 'strap' | 'camera' | 'tap' | 'demo' | 'none';

export interface SignalState {
  isConnected: boolean;
  isConnecting: boolean;
  btState: HeartLinkState;
  isCameraActive: boolean;
  isPulseTapMode: boolean;
  isSimulating: boolean;
}

/** Which source is feeding the instruments right now. The strap always wins; a live camera counts as connected. */
export function resolveActiveSignalSource(s: SignalState): SignalSourceId {
  if (s.isConnected) return getPhoneHeartKind() ?? 'strap';
  if (s.isCameraActive) return 'camera';
  if (s.isPulseTapMode) return 'tap';
  if (s.isSimulating) return 'demo';
  return 'none';
}

export function isStrapBusy(s: Pick<SignalState, 'isConnecting' | 'btState'>): boolean {
  return s.isConnecting || s.btState === 'connecting' || s.btState === 'reconnecting';
}

export interface SignalMenuContentProps extends SignalState {
  isDarkMode: boolean;
  isIntuitive: boolean;
  simPreset: SimPreset;
  onSelectSimPreset: (preset: SimPreset) => void;
  onToggleSim: () => void;
  onConnectBluetooth: () => void;
  onCancelConnect?: () => void;
  onDisconnect: () => void;
  onToggleCamera: () => void;
  onTogglePulseTap: () => void;
  /** Called after a choice so the host can close the menu. */
  onDone: () => void;
}

export const SignalMenuContent: React.FC<SignalMenuContentProps> = props => {
  const {
    isDarkMode,
    isIntuitive,
    isConnected,
    btState,
    isCameraActive,
    isPulseTapMode,
    isSimulating,
    simPreset,
    onSelectSimPreset,
    onToggleSim,
    onConnectBluetooth,
    onCancelConnect,
    onDisconnect,
    onToggleCamera,
    onTogglePulseTap,
    onDone
  } = props;

  const busy = isStrapBusy(props);
  // Web Bluetooth is missing on iPhone, iPad and Firefox. Say so, and say what works instead.
  const bluetoothAvailable = typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  const strapBlocked = !bluetoothAvailable && !(isConnected && !getPhoneHeartKind());
  const active = resolveActiveSignalSource(props);
  const strapLive = active === 'strap';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const rowBase =
    'w-full min-h-[56px] px-3 py-2.5 rounded-xl border text-left flex items-center gap-3 transition-colors';
  const rowIdle = isDarkMode
    ? 'border-slate-800 bg-slate-900/60 hover:border-slate-600'
    : 'border-slate-200 bg-white hover:border-slate-400';
  const rowLive = isDarkMode
    ? 'border-emerald-500/50 bg-emerald-500/10'
    : 'border-emerald-500 bg-emerald-50';
  const chipLive = isDarkMode ? 'text-emerald-300' : 'text-emerald-700';

  const rows: {
    id: Exclude<SignalSourceId, 'none'>;
    icon: React.ReactNode;
    title: string;
    intuitive: string;
    empirical: string;
    status: string | null;
    onClick: () => void;
  }[] = [
    {
      id: 'strap',
      icon: <Bluetooth size={16} />,
      title: 'Polar H10 chest strap',
      intuitive: 'Every beat and the raw heart trace. The full instrument.',
      empirical: '130 Hz ECG, 200 Hz accelerometer and RR intervals over Bluetooth.',
      status: strapLive
        ? 'Live'
        : btState === 'reconnecting'
          ? 'Reconnecting'
          : busy
            ? 'Connecting'
            : null,
      onClick: () => {
        if (strapLive || strapBlocked) return;
        if (busy) {
          if (btState === 'connecting' || btState === 'reconnecting') onDisconnect();
          else onCancelConnect?.();
        } else {
          onConnectBluetooth();
        }
        onDone();
      }
    },
    {
      id: 'camera',
      icon: <Camera size={16} />,
      title: 'Fingertip camera',
      intuitive: 'Rest a fingertip over the camera lens. No gear needed.',
      empirical: 'Camera photoplethysmography: pulse intervals from fingertip colour change.',
      status: active === 'camera' && isConnected ? 'Live' : isCameraActive ? 'On' : null,
      onClick: () => {
        onToggleCamera();
        onDone();
      }
    },
    {
      id: 'tap',
      icon: <Hand size={16} />,
      title: 'Pulse tap',
      intuitive: 'Feel your pulse and tap along with it on Home.',
      empirical: 'Manual beat entry: tap intervals become the heart rate on Home.',
      status: isPulseTapMode ? 'On' : null,
      onClick: () => {
        onTogglePulseTap();
        onDone();
      }
    },
    {
      id: 'demo',
      icon: <Sparkles size={16} />,
      title: 'Demo heart',
      intuitive: 'A simulated heart, so every instrument can be explored right now.',
      empirical: 'Synthetic beat generator with selectable autonomic states.',
      status: isSimulating && !isConnected ? 'On' : null,
      onClick: () => {
        onToggleSim();
      }
    }
  ];

  return (
    <div className="space-y-2.5">
      <div>
        <div className="text-sm font-semibold">Signal</div>
        <p className={`text-xs leading-snug ${mutedCls}`}>Choose where your heartbeat comes from.</p>
      </div>

      <div className="space-y-1.5">
        {rows.map(row => {
          const isLive = row.id === active || (row.id === 'strap' && busy);
          return (
            <React.Fragment key={row.id}>
              <button
                type="button"
                onClick={row.onClick}
                aria-pressed={row.id === 'strap' ? strapLive : Boolean(row.status)}
                aria-disabled={row.id === 'strap' && strapBlocked ? true : undefined}
                data-signal-source={row.id}
                className={`${rowBase} ${isLive ? rowLive : rowIdle} ${
                  row.id === 'strap' && strapBlocked ? 'cursor-default' : ''
                }`}
              >
                <span
                  className="h-9 w-9 rounded-lg inline-flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'rgb(var(--ht-primary-rgb) / 0.14)',
                    color: 'var(--ht-primary)'
                  }}
                >
                  {row.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold leading-tight">{row.title}</span>
                  <span className={`block text-[11.5px] leading-snug mt-0.5 ${mutedCls}`}>
                    {row.id === 'strap' && strapBlocked
                      ? 'This browser cannot reach a Bluetooth strap. On iPhone or iPad, open the app in the Bluefy browser. On a computer or Android, use Chrome or Edge. The fingertip camera works right here.'
                      : isIntuitive
                        ? row.intuitive
                        : row.empirical}
                  </span>
                </span>
                {row.status && (
                  <span className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${chipLive}`}>
                    {row.status}
                  </span>
                )}
              </button>

              {row.id === 'strap' && strapLive && (
                <button
                  type="button"
                  onClick={() => {
                    onDisconnect();
                    onDone();
                  }}
                  className={`w-full h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                    isDarkMode
                      ? 'border-rose-500/45 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
                      : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  }`}
                >
                  <Unplug size={13} />
                  <span>Disconnect the strap</span>
                </button>
              )}

              {row.id === 'demo' && isSimulating && !isConnected && (
                <label className="flex items-center gap-2 pl-1">
                  <span className={`text-[11.5px] whitespace-nowrap ${mutedCls}`}>Demo state</span>
                  <select
                    aria-label="Demo heart state"
                    value={simPreset}
                    onChange={e => onSelectSimPreset(e.target.value as SimPreset)}
                    className={`h-10 px-2.5 rounded-lg border text-xs flex-1 min-w-0 ${
                      isDarkMode
                        ? 'bg-slate-900 border-slate-700 text-slate-100'
                        : 'bg-white border-slate-300 text-slate-800'
                    }`}
                  >
                    {SIM_PRESET_OPTIONS.map(o => (
                      <option key={o.id} value={o.id}>
                        {isIntuitive ? o.label : `${o.label} (${o.empirical})`}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
