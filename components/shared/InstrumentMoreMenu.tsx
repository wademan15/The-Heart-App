import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Expand, Info, MoreHorizontal } from 'lucide-react';

interface InstrumentMoreMenuProps {
  title: string;
  isDarkMode: boolean;
  isGuideOpen: boolean;
  guideId: string;
  onToggleGuide: () => void;
  onOpenInfo: () => void;
  onFullScreen: () => void;
}

/**
 * Guide, About and Full screen for the open instrument. From tablet width up they are three
 * buttons; on a phone they fold into one, so the instrument's name keeps the room.
 */
export const InstrumentMoreMenu: React.FC<InstrumentMoreMenuProps> = ({
  title,
  isDarkMode,
  isGuideOpen,
  guideId,
  onToggleGuide,
  onOpenInfo,
  onFullScreen
}) => {
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const open = anchor !== null;

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector('button')?.focus({ preventScroll: true });
    const close = () => setAnchor(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      close();
      triggerRef.current?.focus({ preventScroll: true });
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !triggerRef.current?.contains(target)) close();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, { passive: true });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close);
    };
  }, [open]);

  const toggleMenu = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    setAnchor(open || !rect ? null : { top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) });
  };

  const actions = [
    {
      key: 'guide',
      label: isGuideOpen ? 'Hide guide' : 'How to use',
      ariaLabel: isGuideOpen ? `Hide guide for ${title}` : `Show guide for ${title}`,
      icon: <BookOpen size={15} aria-hidden="true" />,
      run: onToggleGuide,
      active: isGuideOpen
    },
    {
      key: 'info',
      label: 'About',
      ariaLabel: `About ${title}`,
      icon: <Info size={15} aria-hidden="true" />,
      run: onOpenInfo,
      active: false
    },
    {
      key: 'full',
      label: 'Full screen',
      ariaLabel: `Full screen for ${title}`,
      icon: <Expand size={15} aria-hidden="true" />,
      run: onFullScreen,
      active: false
    }
  ];

  const idleCls = isDarkMode
    ? 'border-slate-800/90 bg-slate-900/75 text-slate-300 hover:text-white hover:border-slate-700'
    : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300';
  const activeCls = isDarkMode
    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
    : 'border-cyan-500 bg-cyan-50 text-cyan-800';

  return (
    <>
      {actions.map(a => (
        <button
          key={a.key}
          type="button"
          onClick={a.run}
          title={a.label}
          aria-label={a.ariaLabel}
          aria-expanded={a.key === 'guide' ? isGuideOpen : undefined}
          aria-controls={a.key === 'guide' ? guideId : undefined}
          className={`hidden sm:flex h-10 w-10 items-center justify-center rounded-lg border transition-colors shrink-0 ${
            a.active ? activeCls : idleCls
          }`}
        >
          {a.icon}
        </button>
      ))}

      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`More for ${title}`}
        title="More"
        className={`sm:hidden h-10 w-10 flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
          open || isGuideOpen ? activeCls : idleCls
        }`}
      >
        <MoreHorizontal size={16} aria-hidden="true" />
      </button>

      {anchor &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`More for ${title}`}
            style={{ top: anchor.top, right: anchor.right }}
            className={`sm:hidden fixed z-[74] w-44 p-1.5 rounded-xl border shadow-2xl ${
              isDarkMode
                ? 'bg-[rgb(var(--ht-bg-elevated-rgb)/0.98)] border-[rgb(var(--ht-border-rgb)/0.88)] text-slate-100'
                : 'bg-[rgb(var(--ht-card-rgb)/0.99)] border-[rgb(var(--ht-border-rgb)/0.88)] text-slate-900'
            }`}
          >
            {actions.map(a => (
              <button
                key={a.key}
                type="button"
                role="menuitem"
                onClick={() => {
                  setAnchor(null);
                  a.run();
                }}
                className={`w-full min-h-[44px] px-2.5 rounded-lg flex items-center gap-2.5 text-[13px] text-left ${
                  isDarkMode ? 'hover:bg-white/5' : 'hover:bg-slate-900/5'
                }`}
              >
                {a.icon}
                <span>{a.label}</span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};
