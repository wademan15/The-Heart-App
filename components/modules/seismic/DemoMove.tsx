import { useEffect } from 'react';
import { dialIn } from '../../../services/dialIn';

const SETTLES_AFTER_MS = 7000;
let settledVisitId: number | null = null;

/** In the private copy the demo person arrives restless and settles once per visit after Start. */
export default function DemoMove({ settles, visitId }: { settles: boolean; visitId: number }) {
  useEffect(() => {
    if (settles && settledVisitId === visitId) {
      dialIn.move = 0;
      return;
    }
    dialIn.move = 1;
    const timer = settles
      ? window.setTimeout(() => {
          settledVisitId = visitId;
          dialIn.move = 0;
        }, SETTLES_AFTER_MS)
      : undefined;
    return () => {
      window.clearTimeout(timer);
      dialIn.move = 0;
    };
  }, [settles, visitId]);
  return null;
}
