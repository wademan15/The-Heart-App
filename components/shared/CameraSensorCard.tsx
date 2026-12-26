import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { Camera, X } from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from './CanvasStage';
import { isFingerOnLens, type CameraPulseState } from '../../services/cameraPulse';
import { subscribeOpticalFrames } from '../../services/opticalGate';
import {
  closeCameraCard,
  getPhoneSensorSnapshot,
  subscribePhoneSensor,
  type PhoneSensorSnapshot
} from '../../services/phoneSensorStore';

export const usePhoneSensor = (): PhoneSensorSnapshot =>
  useSyncExternalStore(subscribePhoneSensor, getPhoneSensorSnapshot);

const TRACE_MS = 5000;
/** Below this many frames a second a pulse cannot be timed. */
const SLOW_FPS = 15;

/** The fingertip's own brightness over the last five seconds. Empty while the lens is uncovered. */
export const CameraPulseTrace: React.FC<{ channel: CameraPulseState['channel']; className?: string }> = ({
  channel,
  className
}) => {
  const samples = useRef<{ t: number; red: number; green: number }[]>([]);
  const scale = useRef({ lo: 0, hi: 1 });

  useEffect(
    () =>
      subscribeOpticalFrames(f => {
        if (!isFingerOnLens(f)) {
          samples.current = [];
          return;
        }
        const buf = samples.current;
        if (buf.length && f.frameMs < buf[buf.length - 1].t) buf.length = 0;
        buf.push({ t: f.frameMs, red: -f.avgRed, green: -f.avgGreen });
        while (buf.length && buf[0].t < f.frameMs - TRACE_MS) buf.shift();
      }),
    []
  );

  const draw = ({ ctx, width, height }: CanvasDrawContext) => {
    ctx.clearRect(0, 0, width, height);
    const buf = samples.current;
    if (buf.length < 8) return;
    const vals = buf.map(s => s[channel]);
    // Each point is drawn against the average around it, so slow pressure changes do not tilt the pulse.
    const reach = Math.max(4, Math.round((vals.length * 600) / Math.max(600, buf[buf.length - 1].t - buf[0].t)));
    const flat = vals.map((v, i) => {
      const near = vals.slice(Math.max(0, i - reach), i + reach + 1);
      return v - near.reduce((x, y) => x + y, 0) / near.length;
    });
    const lo = Math.min(...flat);
    const hi = Math.max(...flat);
    const s = scale.current;
    s.lo += (lo - s.lo) * 0.1;
    s.hi += (hi - s.hi) * 0.1;
    const range = Math.max(0.2, s.hi - s.lo);
    const end = buf[buf.length - 1].t;
    ctx.beginPath();
    flat.forEach((v, i) => {
      const x = width - ((end - buf[i].t) / TRACE_MS) * width;
      const y = Math.max(2, Math.min(height - 2, height - 4 - ((v - s.lo) / range) * (height - 8)));
      if (i === 0 || buf[i].t - buf[i - 1].t > 300) ctx.moveTo(x, y); // no line across missing frames
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  };

  return (
    <div className={className}>
      <CanvasStage onDraw={draw} maxFps={30} ariaLabel="Live fingertip pulse" />
    </div>
  );
};

function describe(s: PhoneSensorSnapshot, intuitive: boolean): { title: string; hint: string } {
  if (!s.camera || s.camera.phase === 'cover_lens') {
    return {
      title: 'Cover the lens',
      hint: 'Lay a fingertip flat over the back camera and its light. Press gently.'
    };
  }
  if (s.strapLive) {
    return s.agreement
      ? {
          title: 'Camera against strap',
          hint: intuitive
            ? `The camera times each beat within ${s.agreement.medianDiffMs.toFixed(0)} ms of the strap, over ${s.agreement.beats} beats.`
            : `Median absolute RR difference ${s.agreement.medianDiffMs.toFixed(1)} ms over ${s.agreement.beats} beats.`
        }
      : { title: 'Comparing with the strap', hint: 'Keep still for about 20 heartbeats.' };
  }
  if (s.camera.fps > 0 && s.camera.fps < SLOW_FPS) {
    return { title: 'The picture is too slow', hint: 'Close other apps, or open a view without 3D, so the camera can keep up.' };
  }
  if (s.source === 'live' && s.camera.phase === 'reading') {
    return { title: 'Your pulse is live', hint: 'Keep your finger where it is. Every instrument now follows your heart.' };
  }
  if (s.camera.phase === 'reading') {
    return { title: 'Pulse found', hint: 'Hold still for a few more beats.' };
  }
  return { title: 'Finding your pulse', hint: 'Rest your hand on something and press a little more lightly.' };
}

interface Props {
  isDarkMode: boolean;
  isIntuitive: boolean;
  onToggleCamera: () => void;
}

/** Guides a fingertip onto the lens. Opens with the camera, closes once the pulse is live. */
export const CameraSensorCard: React.FC<Props> = ({ isDarkMode, isIntuitive, onToggleCamera }) => {
  const s = usePhoneSensor();
  if (!s.cardOpen) return null;
  const { title, hint } = s.cameraOn
    ? describe(s, isIntuitive)
    : {
        title: 'Use your fingertip instead',
        hint: 'This browser cannot reach a chest strap. The camera can read your pulse right here. For the strap, use Chrome or Edge, or Bluefy on iPhone.'
      };
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  return (
    <div
      role="region"
      aria-label="Fingertip camera"
      data-testid="camera-sensor-card"
      className={`fixed z-[60] left-2 right-2 sm:left-auto sm:right-4 sm:w-[360px] rounded-2xl border p-3.5 shadow-2xl backdrop-blur-xl ${
        isDarkMode
          ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.97)] border-[rgb(var(--ht-border-rgb)/0.85)] text-slate-100'
          : 'bg-[rgb(var(--ht-card-rgb)/0.98)] border-[rgb(var(--ht-border-rgb)/0.85)] text-slate-900'
      }`}
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 76px)' }}
    >
      <div className="flex items-start gap-3">
        <Camera size={18} className="shrink-0 mt-0.5" style={{ color: 'var(--ht-primary)' }} />
        <div className="min-w-0 flex-1" aria-live="polite">
          <div className="text-sm font-semibold">{title}</div>
          <p className={`text-xs leading-snug mt-0.5 ${muted}`}>{hint}</p>
        </div>
        <button
          type="button"
          onClick={closeCameraCard}
          aria-label="Hide this card"
          className={`h-9 w-9 -mt-1.5 -mr-1.5 inline-flex items-center justify-center rounded-lg shrink-0 ${muted}`}
        >
          <X size={16} />
        </button>
      </div>
      {s.cameraOn && s.camera && s.camera.phase !== 'cover_lens' && (
        <>
          <CameraPulseTrace channel={s.camera.channel} className="h-16 mt-2" />
          <div className={`flex justify-between text-[11.5px] tabular-nums mt-1 ${muted}`}>
            <span>
              {isIntuitive ? 'Pulse clarity' : 'Quality'} {Math.round(s.camera.quality * 100)}%
            </span>
            <span>{Math.round(s.camera.fps)} frames per second</span>
          </div>
        </>
      )}
      <button
        type="button"
        onClick={onToggleCamera}
        className={`mt-2.5 w-full h-10 rounded-xl text-xs font-semibold ${
          s.cameraOn
            ? isDarkMode
              ? 'border border-slate-700 bg-slate-900/60 text-slate-200'
              : 'border border-slate-300 bg-white text-slate-800'
            : ''
        }`}
        style={s.cameraOn ? undefined : { backgroundColor: 'var(--ht-primary)', color: 'var(--ht-primary-on)' }}
      >
        {s.cameraOn ? 'Turn the camera off' : 'Start the fingertip camera'}
      </button>
    </div>
  );
};
