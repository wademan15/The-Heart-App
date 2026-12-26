import React from 'react';
import { FlaskConical, Home, Sparkles, TrendingUp, User, type LucideIcon } from 'lucide-react';

export type FooterTabId = 'home' | 'alien' | 'lab' | 'journey' | 'you';

interface AppFooterNavProps {
  activeTab: FooterTabId;
  onSelectTab: (tab: FooterTabId) => void;
  primaryColor: string;
  isDarkMode: boolean;
}

const NAV_ITEMS: { id: FooterTabId; label: string; Icon: LucideIcon }[] = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'alien', label: 'Alien', Icon: Sparkles },
  { id: 'lab', label: 'Lab', Icon: FlaskConical },
  { id: 'journey', label: 'Journey', Icon: TrendingUp },
  { id: 'you', label: 'You', Icon: User }
];

export const AppFooterNav: React.FC<AppFooterNavProps> = ({
  activeTab,
  onSelectTab,
  primaryColor,
  isDarkMode
}) => {
  const surfaceBg = isDarkMode
    ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.88)] border-[rgb(var(--ht-border-rgb)/0.65)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.92)] border-[rgb(var(--ht-border-rgb)/0.72)]';

  return (
    <nav
      aria-label="Primary app navigation"
      data-heart-chrome="true"
      className={`fixed bottom-0 left-0 right-0 z-[50] border-t backdrop-blur-xl transition-colors pb-[env(safe-area-inset-bottom,0px)] ${surfaceBg}`}
    >
      <div className="max-w-[760px] mx-auto grid grid-cols-5 h-[58px]">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          const isAlien = id === 'alien';
          const activeColor = isAlien ? (isDarkMode ? '#fcd34d' : '#b45309') : primaryColor;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`relative min-h-[44px] h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400 ${
                active
                  ? ''
                  : isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
              style={active ? { color: activeColor } : undefined}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 h-[2px] w-8 rounded-full"
                  style={{ backgroundColor: activeColor }}
                />
              )}
              <Icon size={18} strokeWidth={active ? 2.2 : 1.75} />
              <span className="leading-none tracking-tight">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
