import React from 'react';
import { useTrainingState } from '../../../hooks/useTraining';
import {
  formatZoneTime,
  SESSIONS_PER_LEVEL,
  ZONE_NAMES,
  type TrainingZone,
  type ZoneThresholds
} from '../../../services/coherenceTraining';
import { resolveTrainingDemoStatusText } from '../../../services/signalLabels';

export { useTrainingState };

const ZONES: TrainingZone[] = ['low', 'mid', 'high'];

const zoneRange = (zone: TrainingZone, t: ZoneThresholds): string =>
  zone === 'low' ? `Low < ${t.mid}` : zone === 'mid' ? `Mid ${t.mid}-${t.high - 1}` : `High >= ${t.high}`;

interface TrainingMeterProps {
  isDarkMode: boolean;
  isIntuitive: boolean;
  isReplaying?: boolean;
}

/** Calm three-zone bar for the running breath session, with the training level and today's goal. */
export const TrainingMeter: React.FC<TrainingMeterProps> = ({ isDarkMode, isIntuitive, isReplaying = false }) => {
  const s = useTrainingState();
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strong = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const lit: Record<TrainingZone, string> = isDarkMode
    ? { low: 'bg-slate-400', mid: 'bg-cyan-500', high: 'bg-emerald-400' }
    : { low: 'bg-slate-500', mid: 'bg-cyan-600', high: 'bg-emerald-600' };
  const waiting = s.running && s.paused;

  const status = !s.running
    ? isIntuitive
      ? 'Start a guided breath and stay in sync to level up.'
      : `${SESSIONS_PER_LEVEL} sessions in a row, 3 min or longer, 60% in the high zone.`
    : waiting
      ? isIntuitive
        ? s.settling
          ? 'Finding your rhythm. The count starts in under a minute.'
          : 'Paused until your heartbeat is clear.'
        : s.settling
          ? 'Guide lock needs 45 s of guided beats.'
          : 'Count paused: no valid signal.'
      : s.isDemo
        ? resolveTrainingDemoStatusText(isReplaying, isIntuitive)
        : isIntuitive
          ? `Today ${formatZoneTime(s.todayHighSec)} of ${s.targetMin}:00 in sync`
          : `Today ${formatZoneTime(s.todayHighSec)} / ${s.targetMin}:00 high-zone`;

  return (
    <div className={`pt-3 border-t space-y-2 ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'}`}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className={`font-semibold ${strong}`}>{`Training level ${s.record.level}`}</span>
        <span className={`tabular-nums ${muted}`}>
          {s.running
            ? `${isIntuitive ? 'In sync' : 'High zone'} ${formatZoneTime(s.zoneSec.high)}`
            : `${s.record.streak} of ${SESSIONS_PER_LEVEL} toward level ${s.record.level + 1}`}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1">
        {ZONES.map(zone => {
          const active = s.zone === zone;
          return (
            <div key={zone} className="space-y-1 min-w-0" aria-current={active || undefined}>
              <div className={`h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full rounded-full ${lit[zone]}`}
                  style={{ opacity: active ? (waiting ? 0.4 : 1) : 0, transition: 'opacity 1.5s ease-in-out' }}
                />
              </div>
              <div
                className={`text-[11px] text-center ${active ? `font-semibold ${strong}` : muted}`}
                style={{ transition: 'color 1.5s ease-in-out' }}
              >
                {isIntuitive ? ZONE_NAMES[zone] : zoneRange(zone, s.thresholds)}
              </div>
            </div>
          );
        })}
      </div>

      <p className={`text-xs ${muted}`}>{status}</p>
    </div>
  );
};
