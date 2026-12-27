import React, { useEffect } from 'react';
import { dialIn } from '../../../services/dialIn';

const SETTLES_AFTER_MS = 7000;

/** In the private copy the demo person arrives restless and settles; holding this makes them move again. */
export default function DemoMove({ className }: { className: string }) {
  useEffect(() => {
    dialIn.move = 1;
    const timer = window.setTimeout(() => (dialIn.move = 0), SETTLES_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
      dialIn.move = 0;
    };
  }, []);
  const move = (on: boolean) => () => {
    dialIn.move = on ? 1 : 0;
  };
  return (
    <button
      type="button"
      className={`${className} touch-none select-none`}
      onPointerDown={move(true)}
      onPointerUp={move(false)}
      onPointerLeave={move(false)}
      onPointerCancel={move(false)}
      onContextMenu={e => e.preventDefault()}
    >
      Hold to move
    </button>
  );
}
