import React from 'react';
import { SESSION_TAGS, toggleSessionTag } from '../../services/sessionTags';

interface SessionTagRowProps {
  tags: readonly string[] | undefined;
  onChange: (tags: string[]) => void;
  isDarkMode: boolean;
}

export const SessionTagRow: React.FC<SessionTagRowProps> = ({ tags, onChange, isDarkMode }) => (
  <div role="group" aria-label="Today" className="flex flex-wrap items-center gap-1.5">
    <span className={`text-[11px] font-medium mr-1 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>Today:</span>
    {SESSION_TAGS.map(tag => {
      const active = Boolean(tags?.includes(tag.id));
      return (
        <button
          key={tag.id}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(toggleSessionTag(tags, tag.id))}
          className={`min-h-[38px] px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
            active
              ? isDarkMode
                ? 'border-teal-400/60 bg-teal-500/20 text-teal-100'
                : 'border-teal-600 bg-teal-50 text-teal-900'
              : isDarkMode
                ? 'border-slate-700/80 bg-slate-900/60 text-slate-300 hover:border-slate-500'
                : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
          }`}
        >
          {tag.label}
        </button>
      );
    })}
  </div>
);
