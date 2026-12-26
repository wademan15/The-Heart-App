import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { loadCalmJournal, subscribeCalmJournal } from '../../services/calmSessionJournal';
import { loadDailyReadings, subscribeDailyReadings } from '../../services/dailyReading';
import {
  buildSamples,
  findPatterns,
  MIN_PATTERN_N,
  PERMUTATIONS,
  type FactorId,
  type OutcomeId,
  type PatternResult
} from '../../services/sessionPatterns';
import { SESSION_TAGS } from '../../services/sessionTags';
import { useLens } from '../shared/lens';
import { useWidth } from './useWidth';

interface PatternsCardProps {
  isDarkMode: boolean;
  primaryColor: string;
}

/** Everyday name, technical name, and the words for the low and high end of the axis. */
const FACTORS: Record<string, { plain: string; technical: string; ends?: [string, string] }> = {
  kp: { plain: 'Stirred magnetic field', technical: 'Kp index', ends: ['Quiet Earth', 'Magnetic storm'] },
  wind: { plain: 'Fast solar wind', technical: 'Solar wind speed (km/s)', ends: ['Slow wind', 'Fast wind'] },
  bz: { plain: 'Northward solar field', technical: 'IMF Bz (nT)', ends: ['Southward', 'Northward'] },
  moon_light: { plain: 'Brighter moon', technical: 'Lunar illuminated fraction', ends: ['Dark moon', 'Full moon'] },
  sleep: { plain: 'Better sleep', technical: 'Sleep rating (1-3)', ends: ['Poor', 'Good'] },
  moon_phase: { plain: 'Moon cycle', technical: 'Lunar phase angle', ends: ['New moon', 'Next new moon'] },
  sidereal: { plain: 'Star time', technical: 'Local sidereal time', ends: ['0 h', '24 h'] },
  clock: { plain: 'Time of day', technical: 'Local clock hour', ends: ['Midnight', 'Midnight'] }
};

const OUTCOMES: { id: OutcomeId; plain: string; technical: string; noun: string }[] = [
  { id: 'reading_ln_rmssd', plain: 'Daily reading', technical: 'Daily ln RMSSD', noun: 'daily readings' },
  { id: 'session_balance', plain: 'Balance after', technical: 'After-session balance', noun: 'sessions' },
  { id: 'session_gain', plain: 'Session gain', technical: 'Balance gain (after - before)', noun: 'sessions' }
];

const METHOD_NAME: Record<PatternResult['method'], string> = {
  spearman: 'Spearman rho',
  circular: 'Circular-linear r (Mardia)',
  tag: 'Rank-biserial r'
};

const factorInfo = (f: FactorId) => {
  if (!f.startsWith('tag:')) return FACTORS[f];
  const id = f.slice(4);
  const label = SESSION_TAGS.find(t => t.id === id)?.label ?? id;
  return { plain: label, technical: `Tag: ${label}`, ends: ['Days without', 'Days with'] as [string, string] };
};

const clock = (h: number) => {
  const total = Math.round(h * 60) % 1440;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

function moonName(deg: number): string {
  const names = ['new moon', 'waxing crescent', 'first quarter', 'waxing gibbous', 'full moon', 'waning gibbous', 'last quarter', 'waning crescent'];
  return names[Math.round(deg / 45) % 8];
}

const OUTCOME_WORD: Record<OutcomeId, string> = {
  reading_ln_rmssd: 'beat-to-beat change',
  session_balance: 'balance',
  session_gain: 'gain'
};

function directionText(r: PatternResult, outcome: OutcomeId): string {
  const what = OUTCOME_WORD[outcome];
  if (r.method === 'circular') {
    if (r.peakAt === undefined) return `Your ${what} follows this cycle`;
    const where = r.factor === 'moon_phase' ? `around the ${moonName(r.peakAt)}` : `around ${clock(r.peakAt)}`;
    return `Your ${what} runs highest ${where}`;
  }
  if (Math.abs(r.effect) < 0.005) return `Your ${what} stays the same`;
  return `Your ${what} runs ${r.effect > 0 ? 'higher' : 'lower'}`;
}

const H = 180;
const P = 38;

const Scatter: React.FC<{ r: PatternResult; outcome: OutcomeId; isIntuitive: boolean; isDarkMode: boolean; color: string }> = ({
  r, outcome, isIntuitive, isDarkMode, color
}) => {
  const [boxRef, W] = useWidth<HTMLDivElement>();
  const isMs = isIntuitive && outcome === 'reading_ln_rmssd';
  const full = r.factor === 'moon_phase' ? [0, 360] : r.method === 'circular' ? [0, 24] : r.method === 'tag' ? [-0.12, 1.12] : null;
  const xs = r.points.map(p => p.x);
  const ys = r.points.map(p => p.y);
  const [x0, x1] = full ?? [Math.min(...xs), Math.max(...xs)];
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const sx = (x: number) => P + 8 + ((x - x0) / (x1 - x0)) * (W - P - 24);
  const sy = (y: number) => H - 30 - ((y - y0) / (y1 - y0)) * (H - 46);
  const text = isDarkMode ? '#94a3b8' : '#475569';
  const label = (y: number) => (isMs ? `${Math.round(Math.exp(y))} ms` : outcome === 'reading_ln_rmssd' ? y.toFixed(2) : String(Math.round(y)));
  const ends = factorInfo(r.factor).ends ?? ['Low', 'High'];
  const num = (x: number) => String(Number(x.toFixed(2)));
  const [endLeft, endRight] = isIntuitive || full ? ends : [num(x0), num(x1)];
  return (
    <div ref={boxRef}>
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block" role="img" aria-label={`${r.n} real points`}>
      {[y0, y1].map(v => (
        <g key={v}>
          <line x1={P + 8} x2={W - 10} y1={sy(v)} y2={sy(v)} stroke={text} strokeOpacity={0.18} />
          <text x={P + 2} y={sy(v) + 4} fontSize={11} textAnchor="end" fill={text}>{label(v)}</text>
        </g>
      ))}
      {r.points.map((p, i) => (
        <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={4} fill={color} fillOpacity={0.7} />
      ))}
      <text x={P + 8} y={H - 8} fontSize={11} fill={text}>{endLeft}</text>
      <text x={W - 10} y={H - 8} fontSize={11} textAnchor="end" fill={text}>{endRight}</text>
    </svg>
    </div>
  );
};

/** Journey, Progress, after Comfort Band. Self-contained: reads the stored sessions and readings. */
export const PatternsCard: React.FC<PatternsCardProps> = ({ isDarkMode, primaryColor }) => {
  const { isIntuitive, t } = useLens();
  const [sessions, setSessions] = useState(loadCalmJournal);
  const [readings, setReadings] = useState(loadDailyReadings);
  useEffect(() => subscribeCalmJournal(setSessions), []);
  useEffect(() => subscribeDailyReadings(setReadings), []);
  const [outcome, setOutcome] = useState<OutcomeId>('reading_ln_rmssd');
  const [open, setOpen] = useState<FactorId | null>(null);

  const samples = useMemo(() => buildSamples(outcome, sessions, readings), [outcome, sessions, readings]);
  const patterns = useMemo(() => findPatterns(samples), [samples]);
  const spec = OUTCOMES.find(o => o.id === outcome)!;

  const muted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const title = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const card = isDarkMode
    ? 'bg-[rgb(var(--ht-card-rgb)/0.82)] border-[rgb(var(--ht-border-rgb)/0.72)]'
    : 'bg-[rgb(var(--ht-card-rgb)/0.94)] border-[rgb(var(--ht-border-rgb)/0.80)]';

  return (
    <section aria-label="What moves your heart" className={`rounded-2xl border p-4 space-y-3 ${card}`}>
      <div className="space-y-0.5">
        <h2 className={`text-sm font-semibold ${title}`}>What moves your heart</h2>
        <p className={`text-xs leading-snug ${muted}`}>
          {t(
            'Your own readings and sessions set beside the sky, the Earth and your days.',
            'Within-person associations between HRV outcomes and geomagnetic, solar, lunar, sidereal and tagged factors.'
          )}
        </p>
      </div>

      <div role="group" aria-label="Compare" className="flex flex-wrap gap-1.5">
        {OUTCOMES.map(o => (
          <button
            key={o.id}
            type="button"
            aria-pressed={o.id === outcome}
            onClick={() => {
              setOutcome(o.id);
              setOpen(null);
            }}
            className={`min-h-[38px] px-3 rounded-lg border text-xs font-medium transition-colors ${
              o.id === outcome
                ? isDarkMode
                  ? 'border-slate-600 bg-slate-800 text-slate-100'
                  : 'border-slate-400 bg-slate-100 text-slate-900'
                : isDarkMode
                  ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                  : 'border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            {t(o.plain, o.technical)}
          </button>
        ))}
      </div>

      {patterns.length === 0 ? (
        <p className={`text-xs ${muted}`}>
          {`${samples.length} ${spec.noun} from a real sensor so far. A pattern appears once ${MIN_PATTERN_N} of them share the same detail.`}
        </p>
      ) : (
        <ul className="space-y-1">
          {patterns.map(r => {
            const info = factorInfo(r.factor);
            const isOpen = open === r.factor;
            return (
              <li key={r.factor}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : r.factor)}
                  className="w-full min-h-[48px] py-1.5 text-left flex items-center gap-3"
                >
                  <span className="flex-1 min-w-0 space-y-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className={`text-xs font-semibold ${title}`}>{t(info.plain, info.technical)}</span>
                      <span className={`text-[11px] tabular-nums ${muted}`}>
                        {isIntuitive ? `${r.n} ${spec.noun}` : `${r.effect.toFixed(2)} · p ${r.p < 0.001 ? '< 0.001' : r.p.toFixed(3)} · n ${r.n}`}
                      </span>
                    </span>
                    <span className={`block h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                      <span
                        className="block h-full rounded-full"
                        style={{ width: `${Math.round(Math.abs(r.effect) * 100)}%`, backgroundColor: primaryColor }}
                      />
                    </span>
                    <span className={`block text-xs ${muted}`}>{directionText(r, outcome)}</span>
                  </span>
                  {isOpen ? <ChevronUp size={15} className={muted} /> : <ChevronDown size={15} className={muted} />}
                </button>
                {isOpen && (
                  <div className="pb-2 space-y-1">
                    <Scatter r={r} outcome={outcome} isIntuitive={isIntuitive} isDarkMode={isDarkMode} color={primaryColor} />
                    {!isIntuitive && (
                      <p className={`text-[11px] ${muted}`}>
                        {`${METHOD_NAME[r.method]} ${r.effect.toFixed(3)}, permutation p ${r.p.toFixed(4)} (${PERMUTATIONS} shuffles), n = ${r.n}${
                          r.method === 'tag' ? `, ${r.tagged} tagged, median difference ${r.medianDiff!.toFixed(2)}` : ''
                        }`}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
