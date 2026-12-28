import React, { useEffect, useRef, useState } from 'react';
import { useVisibilityPause } from '../../../hooks/useVisibilityPause';
import { decorDt } from '../../../services/motionPreference';
import { instrumentJourney } from '../../../services/instrumentJourney';
import { breathSessionBridge } from '../../../services/breathSessionBridge';
import { valveSession } from '../../../services/valveSession';
import { AC, MC, PICTURE_END, PICTURE_START } from '../../../services/valvePlayhead';
import { detectSoftwareWebGL } from '../../shared/ThreeStage';
import type { OpenHeart } from '../../heart/openHeart';

/** How the picture's time runs: with the heart, slowed down, or held by a finger. */
export interface ValveView {
  speed: 'real' | 'slow' | 'hold';
  ms: number;
}

const SLOWED = 6;

/** Moves the picture's own time on by one frame. */
export function stepView(view: ValveView, dtSec: number): number {
  if (view.speed === 'real') view.ms = valveSession.picture(performance.now() + performance.timeOrigin);
  else if (view.speed === 'slow') {
    view.ms += (dtSec * 1000) / SLOWED;
    if (view.ms > PICTURE_END) view.ms = PICTURE_START;
  }
  return view.ms;
}

/** The breath guide's lungs while it runs, and an easy resting breath while it doesn't. */
function lungs(elapsed: number): number {
  const guide = breathSessionBridge.getSnapshot();
  if (guide?.isRunning) return Math.max(0, Math.min(1, (guide.orbScale - 0.28) / 0.72));
  return 0.42 - 0.12 * Math.cos((elapsed * Math.PI * 2) / 9);
}

const TURN_PER_PX = 0.0085;
const KEY_TURN: Record<string, [number, number]> = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, 2], ArrowDown: [0, -2] };

/** Turning the heart by hand: it follows the finger, coasts a little when let go, and can ease back to the front. */
class HandTurn {
  private readonly speed = [0, 0];
  private last: { id: number; x: number; y: number; at: number } | null = null;
  private home = false;

  constructor(private readonly turned: { yaw: number; pitch: number }) {}

  down(e: React.PointerEvent): void {
    if (this.last || (e.target as Element).closest('button, a, input, select, label')) return;
    this.last = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp };
    this.speed.fill(0);
    this.home = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  move(e: React.PointerEvent): void {
    const { last } = this;
    if (last?.id !== e.pointerId) return;
    const by = [(e.clientX - last.x) * TURN_PER_PX, (e.clientY - last.y) * TURN_PER_PX];
    const dt = Math.max(0.004, (e.timeStamp - last.at) / 1000);
    this.speed.forEach((v, i) => (this.speed[i] = v + (by[i] / dt - v) * 0.4));
    this.turn(by[0], by[1]);
    this.last = { id: last.id, x: e.clientX, y: e.clientY, at: e.timeStamp };
  }

  up(e: React.PointerEvent): void {
    if (this.last?.id !== e.pointerId) return;
    // A finger that rested before letting go leaves the heart where it is
    if (e.type !== 'pointerup' || e.timeStamp - this.last.at > 80) this.speed.fill(0);
    this.last = null;
  }

  push(yaw: number, pitch: number): void {
    this.home = false;
    this.speed[0] += yaw;
    this.speed[1] += pitch;
  }

  toFront(): void {
    if (!this.last) this.home = true;
  }

  step(dt: number): void {
    if (this.last) return;
    if (this.home) {
      const left = Math.exp(-dt * 2.6);
      this.turned.yaw *= left;
      this.turned.pitch *= left;
      this.speed.fill(0);
      if (Math.abs(this.turned.yaw) + Math.abs(this.turned.pitch) < 0.002) this.home = false;
      return;
    }
    this.turn(this.speed[0] * dt, this.speed[1] * dt);
    this.speed.forEach((v, i) => (this.speed[i] = v * Math.exp(-dt * 3.2)));
  }

  private turn(yaw: number, pitch: number): void {
    this.turned.yaw = Math.atan2(Math.sin(this.turned.yaw + yaw), Math.cos(this.turned.yaw + yaw));
    this.turned.pitch = Math.max(-1.6, Math.min(1.6, this.turned.pitch + pitch));
  }
}

interface Props {
  view: React.MutableRefObject<ValveView>;
  /** Names the two valves as they shut. */
  names: boolean;
  /** Room for words at the foot of the picture. */
  low?: number;
  isHidden: boolean;
  isPowered: boolean;
  className?: string;
  children?: React.ReactNode;
}

export const ValveHeartStage: React.FC<Props> = ({ view, names, low = 0, isHidden, isPowered, className = '', children }) => {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lub = useRef<HTMLSpanElement>(null);
  const dub = useRef<HTMLSpanElement>(null);
  const live = useRef({ names, low });
  live.current = { names, low };
  const heart = useRef<OpenHeart | null>(null);
  const hand = useRef<HandTurn | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const active = useVisibilityPause(box, isHidden, isPowered);

  useEffect(() => {
    if (!isPowered || isHidden || !canvas.current) return;
    let gone = false;
    const el = canvas.current;
    const small = window.innerWidth < 760 || detectSoftwareWebGL();
    void import('../../heart/openHeart')
      .then(({ OpenHeart: Heart }) => {
        if (gone) return;
        const made = new Heart(el, small, () => setState(made.failed ? 'failed' : 'ready'));
        heart.current = made;
        hand.current = new HandTurn(made.turned);
      })
      .catch(() => setState('failed'));
    return () => {
      gone = true;
      heart.current?.dispose();
      heart.current = null;
      hand.current = null;
      setState('loading');
    };
  }, [isPowered, isHidden]);

  useEffect(() => {
    if (!active || state !== 'ready') return;
    let raf = 0;
    let last = performance.now();
    let elapsed = 0;
    let gold = 0;
    let wave = 0;
    let haze = 0;
    let shownHaze = -1;
    let scale = 1;
    let slow = 0;
    let wasOpen = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const el = box.current;
      const picture = heart.current;
      if (!el || !picture) return;
      elapsed += decorDt(dt);
      // A slower graphics chip gets a softer picture, never a stuttering one
      slow += (dt * 1000 - slow) * 0.04;
      if (slow > 24 && scale > 0.5) {
        scale *= 0.88;
        slow = 16;
      }
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w < 40 || h < 40) return;
      const ms = stepView(view.current, dt);
      const held = view.current.speed !== 'real';
      const open = held ? 1 : valveSession.open;
      // As it opens, it comes round so that the valves are in sight
      if (wasOpen < 0.02 && open >= 0.02) hand.current?.toFront();
      wasOpen = open;
      hand.current?.step(dt);
      const lit = instrumentJourney.isAtGoal('seismic_still') && valveSession.isQuiet();
      wave += ((lit ? 1.7 : 0) - wave) * (1 - Math.exp(-dt * 0.35));
      gold += ((lit ? 1 : 0) - gold) * (1 - Math.exp(-dt * 0.5));
      // The picture drifts out of focus with the sound: at once on a movement, back slowly
      const hazeTo = held || !valveSession.begun ? 0 : 1 - valveSession.clarity();
      haze += (hazeTo - haze) * (1 - Math.exp(-dt / (hazeTo > haze ? 0.25 : 0.8)));
      const step = Math.round(haze * 20) / 20;
      if (step !== shownHaze && canvas.current) {
        shownHaze = step;
        canvas.current.style.filter = step < 0.05 ? '' : `blur(${(step * 3.4).toFixed(2)}px) saturate(${(1 - 0.45 * step).toFixed(2)})`;
        canvas.current.style.transform = step < 0.05 ? '' : 'scale(1.03)';
      }
      const ratio = Math.min(1.6, window.devicePixelRatio || 1) * scale;
      picture.render(Math.round(w * ratio), Math.round(h * ratio), {
        t: elapsed,
        ms,
        open,
        gold,
        wave,
        breath: lungs(elapsed),
        low: live.current.low,
        held
      });
      const glow = (since: number) => (since < -15 ? 0 : since < 0 ? (since + 15) / 15 : Math.exp(-since / 180));
      const place = (tag: HTMLSpanElement | null, valve: 'mv' | 'av', since: number, dx: number, dy: number) => {
        if (!tag) return;
        const [x, y, inSight] = picture.spot(valve);
        const reach = Math.min(1, (h / w) * 1.4);
        tag.style.transform = `translate(-50%, -50%) translate(${((x + dx * reach) * w).toFixed(1)}px, ${((y + dy) * h).toFixed(1)}px)`;
        tag.style.opacity = live.current.names ? String(open * inSight * (0.5 + 0.5 * glow(since))) : '0';
      };
      place(lub.current, 'mv', ms - MC, 0.1, 0.02);
      place(dub.current, 'av', ms - AC, -0.13, -0.09);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [active, state, view]);

  const tag =
    'absolute left-0 top-0 pointer-events-none text-lg font-semibold text-white opacity-0 [text-shadow:0_1px_10px_rgb(42_12_6),0_0_3px_rgb(42_12_6)]';
  return (
    <div
      ref={box}
      className={`relative cursor-grab touch-pan-y select-none overflow-hidden bg-black active:cursor-grabbing ${className}`}
      onPointerDown={e => hand.current?.down(e)}
      onPointerMove={e => hand.current?.move(e)}
      onPointerUp={e => hand.current?.up(e)}
      onPointerCancel={e => hand.current?.up(e)}
      onDoubleClick={e => (e.target as Element).closest('button') || hand.current?.toFront()}
    >
      <canvas
        ref={canvas}
        role="img"
        tabIndex={0}
        onKeyDown={e => {
          const by = KEY_TURN[e.key];
          if (!by) return;
          e.preventDefault();
          hand.current?.push(by[0], by[1]);
        }}
        data-live-picture="heart"
        aria-label="Your heart in three dimensions. Drag or use the arrow keys to turn it. It opens onto its valves as you grow still."
        className={`absolute inset-0 h-full !max-h-none w-full transition-opacity duration-1000 ${state === 'ready' ? 'opacity-100' : 'opacity-0'}`}
      />
      {state !== 'ready' && (
        <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/70">
          {state === 'loading' ? 'Bringing in the heart' : 'The 3D heart could not load here. Your sound, times and beats still work.'}
        </p>
      )}
      <span ref={lub} className={tag}>Lub</span>
      <span ref={dub} className={tag}>Dub</span>
      {children}
    </div>
  );
};
