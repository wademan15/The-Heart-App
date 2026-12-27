import React, { useEffect, useSyncExternalStore } from 'react';
import { INSTRUMENT_JOURNEYS } from '../../config/instrumentJourneys';
import { INSTRUMENT_MAP } from '../../config/instrumentMap';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useInstrumentJourney } from '../../hooks/useInstrumentJourney';
import { formatSessionDurationWords } from '../../services/guidedSessionUi';
import { formatJourneyValue, viewJourney } from '../../services/instrumentJourney';
import { sessionEnding, type SessionEnding } from '../../services/sessionEnding';
import { useLens } from '../shared/lens';
import { SessionReplayView } from './SessionReplayView';

const INSTRUMENTS = INSTRUMENT_MAP.flatMap(suite => suite.instruments);

export function endingName(ending: Pick<SessionEnding, 'kind' | 'id' | 'label'>, isIntuitive: boolean): string {
  const inst = ending.kind === 'visit' ? INSTRUMENTS.find(i => i.id === ending.id) : undefined;
  return inst ? (isIntuitive ? inst.intuitiveTitle : inst.title) : ending.label;
}

export const useSessionEnding = () => useSyncExternalStore(sessionEnding.subscribe, sessionEnding.getState);

interface SheetProps {
  isDarkMode: boolean;
  isAlien: boolean;
  onOpenSummary: () => void;
  onUndoEntry: (id: string) => void;
}

/** The end of a session: its replay, before and after, and where it was saved. Mounted once, in App. */
export const SessionEndingSheet: React.FC<SheetProps> = props => {
  const { open } = useSessionEnding();
  return open ? <OpenSheet key={`${open.id}-${open.durationSec}`} ending={open} {...props} /> : null;
};

const OpenSheet: React.FC<SheetProps & { ending: SessionEnding }> = ({
  ending,
  isDarkMode: isDarkTheme,
  isAlien,
  onOpenSummary,
  onUndoEntry
}) => {
  const popup = useDialogFocus();
  const { isIntuitive } = useLens();
  const journey = useInstrumentJourney();
  const isDarkMode = isDarkTheme || isAlien;
  const isSaved = ending.source !== 'demo';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      sessionEnding.close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const name = endingName(ending, isIntuitive);
  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strong = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const btnCls = `min-h-[44px] px-4 rounded-xl border text-xs font-semibold ${
    isDarkMode
      ? 'border-slate-700 bg-slate-900/70 text-slate-200 hover:text-white'
      : 'border-slate-300 bg-white text-slate-800 hover:text-slate-950'
  }`;

  const spec = ending.kind === 'visit' ? INSTRUMENT_JOURNEYS[ending.id] : undefined;
  const visits = spec ? journey.visitsOf(ending.id) : [];
  const view = spec ? viewJourney(spec, visits) : null;
  const step = view?.steps[view.current];

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center sm:p-4 bg-black/55"
      onClick={e => {
        if (e.target === e.currentTarget) sessionEnding.close();
      }}
    >
      <div
        ref={popup}
        role="dialog"
        aria-modal="true"
        aria-label={`${ending.isPast ? 'Replay' : 'Session done'}: ${name}`}
        data-session-ending={ending.kind}
        className={`w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border p-4 sm:p-5 space-y-4 shadow-2xl backdrop-blur-xl ${
          isAlien
            ? 'bg-slate-950/90 border-white/15'
            : 'bg-[rgb(var(--ht-card-rgb)/0.98)] border-[rgb(var(--ht-border-rgb)/0.8)]'
        }`}
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}
      >
        <div className="min-w-0">
          <h2 className={`heart-display-font text-xl leading-tight ${strong}`}>{name}</h2>
          <p className={`text-xs mt-0.5 ${muted}`}>
            {`${formatSessionDurationWords(ending.durationSec)}. ${isSaved ? 'Saved to your journey.' : 'Demo, not saved.'}`}
          </p>
        </div>

        <SessionReplayView replay={ending.replay} isDarkMode={isDarkMode} isAlien={isAlien} />

        {spec && view?.latest && !ending.isPast && (
          <p className={`text-xs leading-snug ${muted}`}>
            <span className={`font-semibold ${strong}`}>
              {`${isIntuitive ? spec.label.plain : spec.label.exact}: ${formatJourneyValue(spec, view.latest.value)}.`}
            </span>
            {step && ` Next, ${step.title.toLowerCase()}. ${step.detail}`}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {ending.kind === 'breath' && !ending.isPast && (
            <button
              type="button"
              onClick={() => {
                sessionEnding.close();
                onOpenSummary();
              }}
              className={btnCls}
            >
              {isSaved ? 'Add how you feel' : 'Full summary'}
            </button>
          )}
          {ending.kind === 'breath' && !ending.isPast && isSaved && (
            <button
              type="button"
              onClick={() => {
                sessionEnding.close();
                onUndoEntry(ending.id);
              }}
              className={btnCls}
            >
              Undo save
            </button>
          )}
          <button
            type="button"
            onClick={sessionEnding.close}
            className={isAlien ? `${btnCls} ml-auto` : 'heart-primary-cta hover:brightness-110 min-h-[44px] px-5 rounded-xl text-xs font-semibold ml-auto'}
            style={isAlien ? undefined : { backgroundColor: 'var(--ht-primary)', color: 'var(--ht-primary-on)' }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
