import React from 'react';
import { Waves } from 'lucide-react';
import { useMotionCalm } from '../../hooks/useMotionCalm';
import { motionPreference } from '../../services/motionPreference';

/** You, Look: holds pulses, drifting cameras and particles still. Starts from the device's Reduce Motion setting. */
export const CalmMotionToggle: React.FC<{ isDarkMode: boolean }> = ({ isDarkMode }) => {
  const calm = useMotionCalm();
  return (
    <button
      type="button"
      aria-pressed={calm}
      onClick={() => motionPreference.setCalm(!calm)}
      className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-3 shrink-0 ${
        calm
          ? isDarkMode
            ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
            : 'border-emerald-500 bg-emerald-50 text-emerald-800'
          : isDarkMode
            ? 'border-slate-800 bg-slate-900/75 text-slate-300 hover:text-white hover:border-slate-700'
            : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
      }`}
    >
      <span className="inline-flex items-center gap-1.5">
        <Waves size={13} />
        <span>Calm Motion</span>
      </span>
      <span className="font-mono text-[10px]">{calm ? 'ON' : 'OFF'}</span>
    </button>
  );
};
