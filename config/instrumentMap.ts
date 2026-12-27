/**
 * Instrument map: the one description of how the instruments are organized.
 *
 * Ten Lab suites, each holding its instruments. Look-alikes share a door. The sidebar, the Lab hub
 * and search all read this, so the counts and names they show can never disagree.
 * (The eleventh suite, the Home console, is the Home tab and has no Lab card.)
 */
import { MODULE_MAP, SUITE_CATALOG } from './moduleCatalog.ts';
import { CONSOLIDATED_SUITE_SPECS, type ConsolidatedSuiteId } from '../services/engineCapabilities.ts';
import { getModuleIntuitiveCopy } from '../data/moduleIntuitiveCopy.ts';

export interface InstrumentMapEntry {
  id: string;
  /** Canonical (Empirical lens) name. */
  title: string;
  /** Plain-language (Intuitive lens) name. */
  intuitiveTitle: string;
  keywords: string[];
}

export interface InstrumentMapSuite extends InstrumentMapEntry {
  id: ConsolidatedSuiteId;
  subtitle: string;
  intuitiveSubtitle: string;
  /** What a person opens this suite to find out. */
  question: string;
  /** Every instrument in the suite, folded or not. */
  instruments: InstrumentMapEntry[];
  /** What the suite shows: look-alike instruments share one door and become views inside it. */
  doors: InstrumentDoor[];
}

export interface DoorView extends InstrumentMapEntry {
  /** Short names used on the switch inside the door. */
  viewTitle: { plain: string; exact: string };
}

export interface InstrumentDoor extends InstrumentMapEntry {
  /** One view for an ordinary instrument. The door takes the id of its first view. */
  views: DoorView[];
}

/**
 * Look-alike instruments behind one door (Jesus, 2026-12-27: "Fold all seven groups").
 * The ids stay as they were, so addresses, journeys and saved history are untouched.
 */
const SHARED_DOORS: { plain: string; exact: string; views: [id: string, plain: string, exact: string][] }[] = [
  {
    plain: '10-Second Wave',
    exact: 'Mayer Wave (0.1 Hz)',
    views: [
      ['mayer', 'Wave', '0.1 Hz'],
      ['cardiopulmonary', 'Breath sync', 'ARX coupling']
    ]
  },
  {
    plain: 'Heartbeat Trace',
    exact: '130 Hz ECG',
    views: [
      ['ecg', 'Trace', 'ECG'],
      ['loop', 'Loop', 'VCG loop'],
      ['carrier', 'Breath envelope', 'Carrier']
    ]
  },
  {
    plain: 'Rhythm Shape',
    exact: 'Phase Portraits',
    views: [
      ['poincare', 'Beat cloud', 'Poincare'],
      ['lorenz', '3D shape', 'Takens 3D'],
      ['recurrence', 'Echoes', 'RQA']
    ]
  },
  {
    plain: 'Adaptability',
    exact: 'Entropy & Complexity',
    views: [
      ['resilience', 'Time scales', 'MSE · DDFA'],
      ['syntropy_wave', 'Order', 'Syntropy'],
      ['distribution', 'Spread', 'Baevsky']
    ]
  },
  {
    plain: 'Valve Motion',
    exact: 'Valve Timing (SCG · PEP)',
    views: [
      ['seismic', 'Valves', 'SCG'],
      ['spark', 'Spark to beat', 'PEP']
    ]
  },
  {
    plain: 'Heart Music',
    exact: 'Cardiac Harmonics',
    views: [
      ['harmonics', 'Music', 'Harmonics'],
      ['tuner', 'Drone', 'Schumann tuner']
    ]
  },
  {
    plain: 'Strap & Signal Quality',
    exact: 'Telemetry & Raw DSP',
    views: [
      ['telemetry', 'Strap', 'Telemetry'],
      ['diagnostics', 'All numbers', 'Raw DSP']
    ]
  }
];

/** Tabs that live inside a suite without a catalog entry of their own. */
const EXTRA_TAB_TITLES: Record<string, string> = {
  reflex_battery: 'Provocative Reflex Battery'
};

type LabSuiteId = Exclude<ConsolidatedSuiteId, 'holistic_dashboard'>;

const SUITE_QUESTIONS: Record<LabSuiteId, string> = {
  master_vagal_hub: 'How easily do I calm down and bounce back?',
  resonance_suite: 'What does my breath do to my heart?',
  clinical_ecg_suite: 'What does each beat look like?',
  nonlinear_suite: 'What patterns live between my beats?',
  mechanics_somatic_suite: 'How does my heart move my body?',
  acoustic_harmonic_suite: 'What does my heart sound like?',
  contemplative_lab_suite: 'How well can I feel my own heart?',
  frontier_3d_suite: 'What shape does my heart make?',
  dyadic_memory_suite: 'Who and what does my heart move with?',
  diagnostics_telemetry_suite: 'Can I trust the signal?'
};

function toEntry(id: string): InstrumentMapEntry {
  const meta = MODULE_MAP[id];
  const title = meta?.shortTitle ?? EXTRA_TAB_TITLES[id] ?? id;
  return {
    id,
    title,
    intuitiveTitle: getModuleIntuitiveCopy(id)?.title ?? title,
    keywords: meta?.keywords ?? []
  };
}

/** Folds a suite's instruments into doors, each door standing where its first member stood. */
function toDoors(instruments: InstrumentMapEntry[]): InstrumentDoor[] {
  const doors: InstrumentDoor[] = [];
  const placed = new Set<string>();
  for (const inst of instruments) {
    if (placed.has(inst.id)) continue;
    const shared = SHARED_DOORS.find(d => d.views.some(([id]) => id === inst.id));
    const views: DoorView[] = shared
      ? shared.views.flatMap(([id, plain, exact]) => {
          const entry = instruments.find(i => i.id === id);
          return entry ? [{ ...entry, viewTitle: { plain, exact } }] : [];
        })
      : [{ ...inst, viewTitle: { plain: inst.intuitiveTitle, exact: inst.title } }];
    for (const v of views) placed.add(v.id);
    doors.push({
      id: views[0].id,
      title: shared?.exact ?? inst.title,
      intuitiveTitle: shared?.plain ?? inst.intuitiveTitle,
      keywords: views.flatMap(v => v.keywords),
      views
    });
  }
  return doors;
}

export const INSTRUMENT_MAP: InstrumentMapSuite[] = SUITE_CATALOG.filter(s => s.id !== 'holistic_dashboard').map(suite => {
  const spec = CONSOLIDATED_SUITE_SPECS.find(sp => sp.id === suite.id);
  const copy = getModuleIntuitiveCopy(suite.id);
  const subtitle = spec?.subtitle ?? '';
  const instruments = [...(spec?.memberModuleIds ?? []), ...(spec?.extraTabIds ?? [])].map(toEntry);
  return {
    id: suite.id as ConsolidatedSuiteId,
    title: suite.shortTitle,
    intuitiveTitle: copy?.title ?? suite.shortTitle,
    keywords: suite.keywords,
    subtitle,
    intuitiveSubtitle: copy?.howTo.summary ?? subtitle,
    question: SUITE_QUESTIONS[suite.id as LabSuiteId],
    instruments,
    doors: toDoors(instruments)
  };
});

export const LAB_SUITE_COUNT = INSTRUMENT_MAP.length;
/** What a person counts: doors, not the views inside them. */
export const LAB_INSTRUMENT_COUNT = INSTRUMENT_MAP.reduce((n, s) => n + s.doors.length, 0);

const DOORS = INSTRUMENT_MAP.flatMap(s => s.doors);

/** The door an instrument sits behind. */
export function doorOf(id: string): InstrumentDoor | undefined {
  return DOORS.find(d => d.views.some(v => v.id === id));
}

/** "Heartbeat Trace", or "Heartbeat Trace: Loop" for a view inside a shared door. */
export function instrumentName(id: string, isIntuitive: boolean): string | undefined {
  const door = doorOf(id);
  const view = door?.views.find(v => v.id === id);
  if (!door || !view) return undefined;
  const name = isIntuitive ? door.intuitiveTitle : door.title;
  return door.views.length > 1 ? `${name}: ${isIntuitive ? view.viewTitle.plain : view.viewTitle.exact}` : name;
}
