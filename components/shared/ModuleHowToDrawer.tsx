import React from 'react';
import {
  BookOpen,
  Cpu,
  EyeOff,
  Lightbulb,
  Target,
  X,
  ArrowUpRight,
  Keyboard
} from 'lucide-react';
import type { ModuleHowToGuide } from '../../data/moduleHowToGuides';
import { useCoarsePointer } from '../../hooks/useCoarsePointer';
import { adaptPointerInstruction } from '../../services/pointerInput';

interface ModuleHowToDrawerProps {
  id: string;
  title: string;
  guide: ModuleHowToGuide;
  isDarkMode: boolean;
  accentColor?: string;
  onClose: () => void;
  onOpenFullInfo: () => void;
}

/**
 * Reusable collapsible "How to Use" quick-start drawer rendered inside ModuleWrapper
 * across all 44 instruments. Designed for scannability, zero backdrop-filter over WebGL,
 * and clean dark/light visual parity.
 */
export const ModuleHowToDrawer: React.FC<ModuleHowToDrawerProps> = ({
  id,
  title,
  guide,
  isDarkMode,
  accentColor,
  onClose,
  onOpenFullInfo
}) => {
  const accent = accentColor || guide.accentColor || '#06b6d4';
  const isTouch = useCoarsePointer();

  const containerCls = isDarkMode
    ? 'bg-[rgb(var(--ht-card-inner-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)] text-slate-200'
    : 'bg-[rgb(var(--ht-card-inner-rgb)/0.85)] border-[rgb(var(--ht-border-rgb)/0.75)] text-slate-800';

  const stepCardCls = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.72)] border-[rgb(var(--ht-border-rgb)/0.68)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.88)] border-[rgb(var(--ht-border-rgb)/0.72)]';

  const mutedTextCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const bodyTextCls = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const badgeCls = isDarkMode
    ? 'bg-slate-900/90 border-slate-700/80 text-slate-300'
    : 'bg-white border-slate-200 text-slate-700';

  return (
    <section
      id={`howto-${id}`}
      role="region"
      aria-label={`How to use ${title}`}
      className={`relative z-10 px-3 sm:px-4 py-3 border-b space-y-2.5 text-xs ${containerCls}`}
    >
      {/* Top Bar: Label, Target, Sensor/Mode Badges, Full Docs + Close */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider shrink-0"
            style={{ color: accent }}
          >
            <BookOpen size={12} />
            <span>How to Use</span>
          </span>

          {guide.target && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium ${badgeCls}`}
            >
              <Target size={11} style={{ color: accent }} className="shrink-0" />
              <span className="leading-snug break-words">{guide.target}</span>
            </span>
          )}

          {guide.sensorNote && (
            <span
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-mono ${badgeCls}`}
            >
              <Cpu size={10} className="opacity-70 shrink-0" />
              <span>{guide.sensorNote}</span>
            </span>
          )}

          {guide.eyesClosedReady && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-medium ${
                isDarkMode
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                  : 'bg-amber-50 border-amber-300 text-amber-800'
              }`}
            >
              <EyeOff size={10} className="shrink-0" />
              <span>Eyes-Closed Ready</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          <button
            type="button"
            onClick={onOpenFullInfo}
            className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
              isDarkMode
                ? 'border-slate-700/80 bg-slate-900/80 text-slate-300 hover:text-white hover:border-slate-600'
                : 'border-slate-300 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-400'
            }`}
            title="Open full concept, architecture, and physics documentation"
          >
            <span>Full Physics &amp; Theory</span>
            <ArrowUpRight size={11} />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={`Close how to use guide for ${title}`}
            className={`h-7 w-7 inline-flex items-center justify-center rounded-md border transition-colors ${
              isDarkMode
                ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-100 hover:border-slate-700'
                : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {/* Plain-Language Summary */}
      <p className={`text-xs leading-relaxed ${mutedTextCls}`}>{adaptPointerInstruction(guide.summary, isTouch)}</p>

      {/* Numbered Quick-Start Steps */}
      <ol
        className={`grid gap-2 ${
          guide.steps.length >= 3 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {guide.steps.map((step, idx) => (
          <li
            key={idx}
            className={`flex items-start gap-2.5 p-2.5 rounded-lg border ${stepCardCls}`}
          >
            <span
              className="w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-mono font-bold shrink-0 mt-0.5"
              style={{
                backgroundColor: `${accent}20`,
                color: accent,
                border: `1px solid ${accent}40`
              }}
            >
              {idx + 1}
            </span>
            <span className={`text-xs leading-relaxed ${bodyTextCls}`}>{adaptPointerInstruction(step, isTouch)}</span>
          </li>
        ))}
      </ol>

      {/* Optional Footer: Shortcuts & Practical Tips */}
      {((guide.shortcuts && guide.shortcuts.length > 0) ||
        (guide.tips && guide.tips.length > 0)) && (
        <div
          className={`pt-2 border-t flex flex-wrap items-center justify-between gap-x-4 gap-y-2 ${
            isDarkMode ? 'border-slate-800/80' : 'border-slate-200/90'
          }`}
        >
          {guide.shortcuts && guide.shortcuts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider ${mutedTextCls}`}>
                <Keyboard size={11} />
                <span>Controls:</span>
              </span>
              {guide.shortcuts.map((sc, i) => (
                <span key={i} className="inline-flex items-center gap-1.5 text-[11px]">
                  <kbd
                    className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold ${
                      isDarkMode
                        ? 'bg-slate-900 border-slate-700 text-slate-200'
                        : 'bg-white border-slate-300 text-slate-800'
                    }`}
                  >
                    {sc.key}
                  </kbd>
                  <span className={mutedTextCls}>{sc.action}</span>
                </span>
              ))}
            </div>
          )}

          {guide.tips && guide.tips.length > 0 && (
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
              {guide.tips.map((tip, i) => (
                <span
                  key={i}
                  className={`inline-flex items-start gap-1.5 text-[11px] leading-snug ${mutedTextCls}`}
                >
                  <Lightbulb size={12} style={{ color: accent }} className="shrink-0 mt-0.5" />
                  <span>{adaptPointerInstruction(tip, isTouch)}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
