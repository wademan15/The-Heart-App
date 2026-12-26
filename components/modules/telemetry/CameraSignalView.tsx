import React from 'react';
import { Camera } from 'lucide-react';
import { ModuleWrapper } from '../../ModuleWrapper';
import { CameraPulseTrace, usePhoneSensor } from '../../shared/CameraSensorCard';

/** Strap & Signal Quality while the fingertip camera is the live sensor: the camera's own figures only. */
export const CameraSignalView: React.FC<{
  wrapper: Omit<React.ComponentProps<typeof ModuleWrapper>, 'title' | 'subtitle' | 'icon' | 'children'>;
  isIntuitive: boolean;
}> = ({ wrapper, isIntuitive }) => {
  const { camera, source } = usePhoneSensor();
  const muted = wrapper.isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const tile = `rounded-xl border p-3 ${wrapper.isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-white'}`;
  const pct = (x: number | undefined) => (x === undefined ? '--' : `${Math.round(x * 100)}%`);
  const rows: [string, string][] = [
    [isIntuitive ? 'Pulse clarity' : 'Pulse quality, 10 s', pct(camera?.quality)],
    [isIntuitive ? 'Clean beats, last minute' : 'Accepted pulses, 60 s', pct(camera?.acceptedShare60s)],
    [isIntuitive ? 'Pictures per second' : 'Frame rate', camera?.fps ? `${camera.fps.toFixed(0)}${isIntuitive ? '' : ' fps'}` : '--'],
    [
      isIntuitive ? 'Beat timing' : 'Sample clock',
      !camera
        ? '--'
        : camera.clock === 'frame'
          ? isIntuitive ? 'From the camera' : 'Video frame time'
          : isIntuitive ? 'From the phone' : 'Frame arrival time'
    ]
  ];
  return (
    <ModuleWrapper
      {...wrapper}
      title={isIntuitive ? 'Signal Quality' : 'Camera Pulse Telemetry'}
      subtitle={isIntuitive ? 'How clearly the camera sees your pulse' : `Camera PPG, ${camera?.channel ?? 'red'} channel`}
      icon={<Camera size={16} />}
    >
      <div className="space-y-3">
        <div className={tile}>
          <div className="text-xs font-semibold">
            {source === 'live' ? 'Fingertip camera, live' : 'Put your fingertip back over the lens'}
          </div>
          <CameraPulseTrace channel={camera?.channel ?? 'red'} className="h-40 mt-2" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          {rows.map(([label, value]) => (
            <div key={label} className={tile}>
              <div className={`text-xs ${muted}`}>{label}</div>
              <div className="text-lg font-semibold tabular-nums mt-0.5">{value}</div>
            </div>
          ))}
        </div>
      </div>
    </ModuleWrapper>
  );
};
