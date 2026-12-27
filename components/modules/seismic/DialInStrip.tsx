import React, { useState } from 'react';
import { dialIn, setHistory } from '../../../services/dialIn';
import { instrumentJourney } from '../../../services/instrumentJourney';
import { valveSession } from '../../../services/valveSession';
import { valveSound, type ValveLayer } from '../../../services/valveSound';

const LAYERS: { id: ValveLayer | null; label: string }[] = [
  { id: null, label: 'Everything' },
  { id: 'noise', label: 'Noise' },
  { id: 'heart', label: 'Heart' },
  { id: 'blood', label: 'Blood' },
  { id: 'breath', label: 'Breath' }
];
const MOVES = [
  { value: 0, label: 'Still' },
  { value: 0.45, label: 'Fidget' },
  { value: 1, label: 'Move' }
];

const chip = 'min-h-9 rounded-full border px-3 text-xs font-medium';
const tone = (on: boolean) => (on ? 'border-white bg-white text-black' : 'border-white/30 text-white');

/** Sits under the instrument in the private dial-in copy only. */
export default function DialInStrip({ onHistory }: { onHistory: () => void }) {
  const [move, setMove] = useState(0);
  const [solo, setSolo] = useState<ValveLayer | null>(null);
  const [visit, setVisit] = useState<'first' | 'twelfth'>('first');
  const group = (name: string, children: React.ReactNode) => (
    <div className="flex items-center gap-1.5" role="group" aria-label={name}>
      <span className="mr-1 text-xs text-white/70">{name}</span>
      {children}
    </div>
  );
  return (
    <section aria-label="Dial-in controls" className="mb-3 flex items-center gap-x-6 gap-y-2.5 overflow-x-auto rounded-2xl bg-black p-2 md:flex-wrap md:p-3 [&>*]:shrink-0">
      {group(
        'The demo person',
        MOVES.map(m => (
          <button key={m.label} type="button" aria-pressed={move === m.value} className={`${chip} ${tone(move === m.value)}`} onClick={() => setMove((dialIn.move = m.value))}>
            {m.label}
          </button>
        ))
      )}
      {group(
        'Hear only',
        LAYERS.map(l => (
          <button
            key={l.label}
            type="button"
            aria-pressed={solo === l.id}
            className={`${chip} ${tone(solo === l.id)}`}
            onClick={() => {
              setSolo(l.id);
              valveSound.setSolo(l.id);
            }}
          >
            {l.label}
          </button>
        ))
      )}
      {group(
        'Visit',
        (['first', 'twelfth'] as const).map(v => (
          <button
            key={v}
            type="button"
            aria-pressed={visit === v}
            className={`${chip} ${tone(visit === v)}`}
            onClick={() => {
              setVisit(v);
              setHistory(v);
              // The journey reads its history once; have it read again
              (instrumentJourney as unknown as { store: null }).store = null;
              valveSession.restart(Date.now());
              onHistory();
            }}
          >
            {v === 'first' ? 'First' : 'Twelfth'}
          </button>
        ))
      )}
      <button type="button" className={`${chip} ${tone(false)}`} onClick={() => (valveSession.quietSec += 25)}>
        Skip 25 quiet seconds
      </button>
    </section>
  );
}
