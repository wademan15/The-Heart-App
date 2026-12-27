import React, { useMemo, useState } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { INSTRUMENT_JOURNEYS } from '../../config/instrumentJourneys';
import { INSTRUMENT_MAP, LAB_INSTRUMENT_COUNT, instrumentName } from '../../config/instrumentMap';
import { useInstrumentJourney } from '../../hooks/useInstrumentJourney';
import { viewJourney } from '../../services/instrumentJourney';
import { useLens } from '../shared/lens';
import { InstrumentJourneyDetail } from './InstrumentJourneyDetail';

const QUIET_MS = 14 * 24 * 60 * 60 * 1000;

interface InstrumentJourneysCardProps {
  isDarkMode: boolean;
  primaryColor: string;
  onOpenInstrument: (id: string) => void;
}

/** Journey, Progress: all instruments by suite, how far each one's own journey is, and the way back in. */
export const InstrumentJourneysCard: React.FC<InstrumentJourneysCardProps> = ({
  isDarkMode,
  primaryColor,
  onOpenInstrument
}) => {
  const journey = useInstrumentJourney();
  const version = journey.getVersion();
  const { isIntuitive } = useLens();
  const [picked, setPicked] = useState<string | null>(null);
  const [openSuites, setOpenSuites] = useState<Record<string, boolean>>({});

  const suites = useMemo(
    () =>
      INSTRUMENT_MAP.map(suite => {
        const rows = suite.doors.flatMap(d => d.views).map(inst => {
          const spec = INSTRUMENT_JOURNEYS[inst.id];
          const visits = journey.visitsOf(inst.id);
          const view = viewJourney(spec, visits);
          const state = !view.latest ? 'new' : Date.now() - view.latest.at > QUIET_MS ? 'quiet' : 'growing';
          return { inst, spec, visits, view, state };
        });
        // Counted by door: any view of it that has been visited starts it
        const begun = new Set(rows.filter(r => r.state !== 'new').map(r => r.inst.id));
        return { suite, rows, started: suite.doors.filter(d => d.views.some(v => begun.has(v.id))).length };
      }),
    [journey, version]
  );
  const started = suites.reduce((n, s) => n + s.started, 0);

  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strong = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const line = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';
  const cardCls = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.80)]';

  return (
    <div data-instrument-journeys="true" className={`rounded-2xl border p-4 space-y-2 ${cardCls}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={`text-sm font-semibold ${strong}`}>Instrument journeys</h2>
        <span className={`text-xs tabular-nums ${muted}`}>{`${started} of ${LAB_INSTRUMENT_COUNT} started`}</span>
      </div>

      {suites.map(({ suite, rows, started: suiteStarted }) => {
        const suiteOpen = openSuites[suite.id] ?? suiteStarted > 0;
        return (
          <div key={suite.id} className={`border-t pt-1 ${line}`}>
            <button
              type="button"
              aria-expanded={suiteOpen}
              onClick={() => setOpenSuites(prev => ({ ...prev, [suite.id]: !suiteOpen }))}
              className="w-full min-h-[40px] flex items-center justify-between gap-2 text-left"
            >
              <span className={`text-xs font-medium ${strong}`}>{isIntuitive ? suite.intuitiveTitle : suite.title}</span>
              <span className={`flex items-center gap-2 text-xs tabular-nums shrink-0 ${muted}`}>
                {`${suiteStarted} of ${suite.doors.length}`}
                <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${suiteOpen ? 'rotate-180' : ''}`} />
              </span>
            </button>

            {suiteOpen && (
              <ul className="pb-1">
                {rows.map(({ inst, spec, visits, view, state }) => {
                  const isPicked = picked === inst.id;
                  const name = instrumentName(inst.id, isIntuitive) ?? inst.title;
                  const measure = isIntuitive ? spec.label.plain : spec.label.exact;
                  const step = view.steps[view.current];
                  return (
                    <li key={inst.id}>
                      <button
                        type="button"
                        aria-expanded={isPicked}
                        data-journey-row={inst.id}
                        onClick={() => setPicked(isPicked ? null : inst.id)}
                        className={`w-full min-h-[44px] px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 text-left ${
                          isDarkMode ? 'hover:bg-white/5' : 'hover:bg-slate-900/5'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className={`block text-[13px] leading-snug ${state === 'new' ? muted : strong}`}>{name}</span>
                          <span className={`block text-[11px] leading-snug ${muted}`}>
                            {state === 'new' ? measure : `${state === 'quiet' ? 'Quiet. ' : ''}${step ? step.title : 'Level done'}`}
                          </span>
                        </span>
                        <span className="flex gap-1 w-20 shrink-0" aria-label={`${Math.min(view.current, view.steps.length)} of ${view.steps.length} steps done`}>
                          {view.steps.map(s => (
                            <span key={s.title} className={`h-1.5 flex-1 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                              <span
                                className="block h-full"
                                style={{ width: `${s.progress * 100}%`, backgroundColor: primaryColor, opacity: state === 'quiet' ? 0.5 : 1 }}
                              />
                            </span>
                          ))}
                        </span>
                      </button>
                      {isPicked && (
                        <div className="py-2 space-y-3">
                          <div className={`text-xs font-medium ${strong}`}>
                            {`${measure}${view.level > 1 ? `, level ${view.level}` : ''}`}
                          </div>
                          <InstrumentJourneyDetail
                            id={inst.id}
                            spec={spec}
                            view={view}
                            visits={visits}
                            color={primaryColor}
                            isDarkMode={isDarkMode}
                            measure={measure}
                          />
                          <button
                            type="button"
                            onClick={() => onOpenInstrument(inst.id)}
                            className={`h-10 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                              isDarkMode
                                ? 'border-slate-800 bg-slate-900/75 text-slate-300 hover:text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950'
                            }`}
                          >
                            <span>{`Open ${name}`}</span>
                            <ArrowRight size={13} />
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
};
