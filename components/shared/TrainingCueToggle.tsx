import React from 'react';
import { BellRing } from 'lucide-react';
import { playTrainingCue, useTrainingState } from '../../hooks/useTraining';
import { trainingEngine } from '../../services/coherenceTraining';

/** You, Sound: soft tones when a session reaches the top zone or rests in the first one. Off by default. */
export const TrainingCueToggle: React.FC<{ isDarkMode: boolean }> = ({ isDarkMode }) => {
  const on = useTrainingState().record.cuesEnabled;
  return (
    <button
      type="button"
      aria-pressed={on}
      title="A soft tone when you come into sync, and a lower one after ten seconds of settling"
      onClick={() => {
        trainingEngine.setCuesEnabled(!on);
        if (!on) playTrainingCue('high');
      }}
      className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-between ${
        on
          ? isDarkMode
            ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
            : 'border-emerald-500 bg-emerald-50 text-emerald-800'
          : isDarkMode
            ? 'border-slate-800 bg-slate-900/75 text-slate-300 hover:text-white hover:border-slate-700'
            : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
      }`}
    >
      <span className="inline-flex items-center gap-1.5">
        <BellRing size={13} />
        <span>Training Tones</span>
      </span>
      <span className="font-mono text-[10px]">{on ? 'ON' : 'OFF'}</span>
    </button>
  );
};
