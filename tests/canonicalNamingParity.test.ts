import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAPTER_META, MODULE_CATALOG, MODULE_MAP, SUITE_CATALOG } from '../config/moduleCatalog.ts';
import { MODULE_INTUITIVE_COPY, getModuleIntuitiveCopy } from '../data/moduleIntuitiveCopy.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readRepoFile = (rel: string) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');

const BANNED_ACRONYMS = /\b(ECG|SCG|PPG|QTVI|PRSA|HDIG|RQA|MSE|DDFA|CIMVA|IAAFT|SQI|Baevsky|Takens|Berntson)\b/;
const FORBIDDEN_GLYPHS = /[\u25CF\u25CB\u2605\u25C6\u26A1\u2713\u2192\u03A6\u0394\u00D7\u2501\u2504\u2575]/;

test('All 11 suites, 44 modules, and reflex_battery define canonical Intuitive titles with title === shortTitle', () => {
  const expectedIds = [
    ...SUITE_CATALOG.map(s => s.id),
    ...MODULE_CATALOG.map(m => m.id),
    'reflex_battery'
  ];

  assert.equal(SUITE_CATALOG.length, 11);
  assert.equal(MODULE_CATALOG.length, 44);
  assert.equal(expectedIds.length, 56);

  for (const id of expectedIds) {
    const copy = getModuleIntuitiveCopy(id);
    assert.ok(copy, `Missing MODULE_INTUITIVE_COPY entry for ${id}`);
    assert.equal(
      copy.title,
      copy.shortTitle,
      `Intuitive title !== shortTitle for ${id}: "${copy.title}" vs "${copy.shortTitle}"`
    );
    assert.ok(copy.title.trim().length > 0, `Empty Intuitive title for ${id}`);
    assert.doesNotMatch(copy.title, BANNED_ACRONYMS, `Banned technical acronym in Intuitive title for ${id}: "${copy.title}"`);
    assert.equal(FORBIDDEN_GLYPHS.test(copy.title), false, `Forbidden glyph in Intuitive title for ${id}: "${copy.title}"`);
    assert.ok(copy.howTo && copy.howTo.summary.trim().length > 0, `Missing howTo.summary for ${id}`);
    assert.ok(copy.howTo.steps.length > 0, `Missing howTo.steps for ${id}`);
  }

  // Also ensure no orphaned legacy keys with mismatched title/shortTitle exist
  for (const [id, copy] of Object.entries(MODULE_INTUITIVE_COPY)) {
    assert.equal(copy.title, copy.shortTitle, `MODULE_INTUITIVE_COPY[${id}] has mismatched title vs shortTitle`);
  }
});

test('All 11 SUITE_CATALOG and 44 MODULE_CATALOG entries enforce title === shortTitle and intuitive chapter labels', () => {
  for (const ch of CHAPTER_META) {
    assert.ok(ch.label.trim().length > 0);
    assert.ok(ch.intuitiveLabel.trim().length > 0);
    assert.doesNotMatch(ch.intuitiveLabel, BANNED_ACRONYMS);
  }

  for (const entry of [...SUITE_CATALOG, ...MODULE_CATALOG]) {
    assert.equal(
      entry.title,
      entry.shortTitle,
      `Catalog title !== shortTitle for ${entry.id}: "${entry.title}" vs "${entry.shortTitle}"`
    );
    assert.ok(MODULE_MAP[entry.id]);
  }
});

test('All primary UI surfaces resolve names from the single source of truth', () => {
  const surfaces = [
    'components/shell/InstrumentRail.tsx',
    'components/shell/CommandPalette.tsx',
    'components/modules/ConsolidatedSuites.tsx',
    'components/modules/PrimaryBiofeedbackDashboard.tsx',
    'components/ModuleWrapper.tsx',
    'components/alien/AlienTempleStage.tsx',
    'components/info/ModuleInfo.tsx'
  ];

  for (const rel of surfaces) {
    const src = readRepoFile(rel);
    assert.ok(
      src.includes('getModuleIntuitiveCopy'),
      `${rel} must resolve Intuitive names via getModuleIntuitiveCopy`
    );
  }

  // ConsolidatedSuites must wire suite headers and tab labels through MODULE_MAP / getModuleIntuitiveCopy
  const suitesSrc = readRepoFile('components/modules/ConsolidatedSuites.tsx');
  assert.ok(suitesSrc.includes('suiteTitleFor('));
  assert.ok(suitesSrc.includes('tabLabelFor('));
  assert.ok(suitesSrc.includes('MODULE_MAP['));

  // ConsolidatedSuiteShell aria-label must continue using empirical suite title
  const shellSrc = readRepoFile('components/modules/ConsolidatedSuiteShell.tsx');
  assert.ok(shellSrc.includes("typeof title === 'string' ? title : title.empirical"));

  // PrimaryBiofeedbackDashboard quick-jump cards must not hardcode drifting Intuitive names
  const dashSrc = readRepoFile('components/modules/PrimaryBiofeedbackDashboard.tsx');
  assert.equal(dashSrc.includes("'Calm & Recovery Hub'"), false);
  assert.equal(dashSrc.includes("'Breath & Resonance'"), false);
  assert.equal(dashSrc.includes("'Live Heartbeat (ECG)'"), false);
  assert.equal(dashSrc.includes("'Pulse, Motion & Posture'"), false);
});
