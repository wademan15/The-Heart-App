/**
 * Instrument map: the one description of how the instruments are organized.
 *
 * Ten Lab suites, each holding its instruments as tabs. The sidebar, the Lab hub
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
  instruments: InstrumentMapEntry[];
}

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

export const INSTRUMENT_MAP: InstrumentMapSuite[] = SUITE_CATALOG.filter(s => s.id !== 'holistic_dashboard').map(suite => {
  const spec = CONSOLIDATED_SUITE_SPECS.find(sp => sp.id === suite.id);
  const copy = getModuleIntuitiveCopy(suite.id);
  const subtitle = spec?.subtitle ?? '';
  return {
    id: suite.id as ConsolidatedSuiteId,
    title: suite.shortTitle,
    intuitiveTitle: copy?.title ?? suite.shortTitle,
    keywords: suite.keywords,
    subtitle,
    intuitiveSubtitle: copy?.howTo.summary ?? subtitle,
    question: SUITE_QUESTIONS[suite.id as LabSuiteId],
    instruments: [...(spec?.memberModuleIds ?? []), ...(spec?.extraTabIds ?? [])].map(toEntry)
  };
});

export const LAB_SUITE_COUNT = INSTRUMENT_MAP.length;
export const LAB_INSTRUMENT_COUNT = INSTRUMENT_MAP.reduce((n, s) => n + s.instruments.length, 0);
