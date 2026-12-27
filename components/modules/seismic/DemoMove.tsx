import { useEffect } from 'react';
import { dialIn } from '../../../services/dialIn';

const SETTLES_AFTER_MS = 7000;

/** In the private copy the demo person arrives restless and settles after Start. */
export default function DemoMove({ settles }: { settles: boolean }) {
  useEffect(() => {
    dialIn.move = 1;
    const timer = settles ? window.setTimeout(() => (dialIn.move = 0), SETTLES_AFTER_MS) : undefined;
    return () => {
      window.clearTimeout(timer);
      dialIn.move = 0;
    };
  }, [settles]);
  return null;
}
