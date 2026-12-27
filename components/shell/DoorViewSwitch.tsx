import React from 'react';
import type { InstrumentDoor } from '../../config/instrumentMap';
import { useLens } from '../shared/lens';

/** The switch between the views that share one instrument's door. Nothing shows for a single view. */
export const DoorViewSwitch: React.FC<{
  door: InstrumentDoor;
  activeId: string;
  onSelect: (id: string) => void;
  isDarkMode: boolean;
  className?: string;
}> = ({ door, activeId, onSelect, isDarkMode, className = '' }) => {
  const { isIntuitive } = useLens();
  if (door.views.length < 2) return null;
  const name = isIntuitive ? door.intuitiveTitle : door.title;
  return (
    <div
      role="group"
      aria-label={`${name} views`}
      data-door-views={door.id}
      className={`flex items-stretch gap-1 sm:gap-2 min-w-0 border-b border-[rgb(var(--ht-border-rgb)/0.55)] ${className}`}
    >
      {door.views.map(view => {
        const active = view.id === activeId;
        return (
          <button
            key={view.id}
            type="button"
            data-door-view={view.id}
            aria-pressed={active}
            title={isIntuitive ? view.intuitiveTitle : view.title}
            onClick={() => onSelect(view.id)}
            className={`min-h-[40px] px-2.5 sm:px-3 -mb-px border-b-2 text-[13px] leading-tight transition-colors ${
              active
                ? `font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`
                : `border-transparent ${isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-600 hover:text-slate-900'}`
            }`}
            style={active ? { borderColor: 'currentColor' } : undefined}
          >
            {isIntuitive ? view.viewTitle.plain : view.viewTitle.exact}
          </button>
        );
      })}
    </div>
  );
};
