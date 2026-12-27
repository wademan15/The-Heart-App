import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CLIPS,
  CLIP_BY_ID,
  CLIP_BY_TEXT,
  DEFAULT_VOICE_ID,
  SENTENCES,
  VOICES,
  VOICE_SAMPLE_LINE,
  clipIdsFor,
  clipUrl,
  isVoiceId,
  numberSegments,
  segmentsFor
} from '../services/voiceCatalog.ts';
import { PROGRAM_WEEKS, programStep } from '../services/trainingProgram.ts';
import {
  ALL_ZONE_LINES,
  CLOSING_CUE_LINE,
  DEFAULT_OPENING,
  DEFAULT_TIPS,
  LOST_SIGNAL_LINE,
  PHASE_WORDS,
  SPOKEN_GUIDE_ON_LINE,
  numberToWords
} from '../services/sessionVoiceData.ts';
import { closingLine } from '../services/sessionVoice.ts';
import { MODULE_CATALOG, SUITE_CATALOG } from '../config/moduleCatalog.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('VOICES defines the five expected voices, default id, and sample line', () => {
  assert.equal(VOICES.length, 5);
  assert.deepEqual(
    VOICES.map(v => v.id),
    ['willow', 'rowan', 'june', 'atlas', 'sage']
  );
  assert.deepEqual(
    VOICES.map(v => v.name),
    ['Willow', 'Rowan', 'June', 'Atlas', 'Sage']
  );
  for (const v of VOICES) {
    assert.ok(v.description.trim().length > 0, `${v.id} must have a description`);
    assert.equal(isVoiceId(v.id), true);
  }
  assert.equal(isVoiceId('unknown'), false);
  assert.equal(DEFAULT_VOICE_ID, 'willow');
  assert.equal(VOICE_SAMPLE_LINE, 'Settle in, and follow the breath.');
  assert.ok(segmentsFor(VOICE_SAMPLE_LINE));
});

test('CLIPS have unique lowercase alphanumeric ids, valid roles, and well-formed clipUrl', () => {
  assert.ok(CLIPS.length > 200, `expected substantial clip catalogue, got ${CLIPS.length}`);
  const ids = new Set<string>();
  const texts = new Set<string>();
  const allowedRoles = new Set(['sentence', 'lead', 'tail', 'number']);

  for (const clip of CLIPS) {
    assert.match(clip.id, /^[a-z0-9]+$/, `clip id "${clip.id}" must be lowercase [a-z0-9]`);
    assert.equal(ids.has(clip.id), false, `duplicate clip id: ${clip.id}`);
    assert.equal(texts.has(clip.text), false, `duplicate clip text: "${clip.text}"`);
    assert.equal(allowedRoles.has(clip.role), true, `invalid role ${clip.role}`);
    assert.equal(CLIP_BY_ID.get(clip.id), clip);
    assert.equal(CLIP_BY_TEXT.get(clip.text), clip);
    ids.add(clip.id);
    texts.add(clip.text);
  }

  const sampleId = CLIPS[0].id;
  for (const v of VOICES) {
    const url = clipUrl(v.id, sampleId);
    assert.ok(
      url.endsWith(`/audio/voices/${v.id}/${sampleId}.mp3`),
      `unexpected clipUrl: ${url}`
    );
  }
});

test('numberSegments decomposes required integers, decimals, negatives, and rejects > 9999', () => {
  assert.deepEqual(numberSegments('0'), ['zero']);
  assert.deepEqual(numberSegments('7'), ['seven']);
  assert.deepEqual(numberSegments('21'), ['twenty-one']);
  assert.deepEqual(numberSegments('100'), ['one hundred']);
  assert.deepEqual(numberSegments('101'), ['one hundred', 'one']);
  assert.deepEqual(numberSegments('450'), ['four hundred', 'fifty']);
  assert.deepEqual(numberSegments('1234'), ['one thousand', 'two hundred', 'thirty-four']);
  assert.deepEqual(numberSegments('5.5'), ['five', 'point five']);
  assert.deepEqual(numberSegments('6.25'), ['six', 'point two', 'five']);
  assert.deepEqual(numberSegments('-3.5'), ['minus', 'three', 'point five']);
  assert.deepEqual(numberSegments('-12.08'), ['minus', 'twelve', 'point zero', 'eight']);
  assert.deepEqual(numberSegments('9999'), ['nine thousand', 'nine hundred', 'ninety-nine']);

  assert.equal(numberSegments('10000'), null);
  assert.equal(numberSegments('-10000'), null);
  assert.equal(numberSegments('5.123'), null);
  assert.equal(numberSegments('abc'), null);
});

test('all planner lines, 20 program openings, 60 tips, and closing lines for many durations resolve', () => {
  // Planner fixed lines & words
  const plannerTexts = [
    DEFAULT_OPENING,
    ...DEFAULT_TIPS,
    LOST_SIGNAL_LINE,
    CLOSING_CUE_LINE,
    SPOKEN_GUIDE_ON_LINE,
    ...ALL_ZONE_LINES,
    ...PHASE_WORDS
  ];
  for (const text of plannerTexts) {
    const segs = segmentsFor(text);
    assert.ok(segs && segs.length > 0, `planner line failed to resolve: "${text}"`);
    assert.ok(clipIdsFor(text), `planner line missing clip ids: "${text}"`);
  }

  // All 20 openings (both standalone week-session sentence and full App opening with title)
  let openingCount = 0;
  let tipCount = 0;
  for (let i = 0; i < 20; i++) {
    const step = programStep(i);
    assert.ok(step);
    const weekPart = `Week ${numberToWords(step.week)}, session ${numberToWords(step.session)}.`;
    const fullOpening = `${weekPart} ${step.title}.`;
    assert.deepEqual(segmentsFor(weekPart), [weekPart], `opening week sentence must stay whole: "${weekPart}"`);
    assert.deepEqual(segmentsFor(fullOpening), [weekPart, `${step.title}.`]);
    openingCount += 1;

    for (const tip of step.tips) {
      assert.deepEqual(segmentsFor(tip), [tip], `tip failed to resolve: "${tip}"`);
      tipCount += 1;
    }
  }
  assert.equal(openingCount, 20);
  assert.equal(tipCount, 60);
  assert.equal(PROGRAM_WEEKS.length, 4);

  // Closing lines across singular, plural, zero, mixed durations and optional highSec
  const closingCases: Array<{ durationSec: number; highSec: number | null }> = [
    { durationSec: 0, highSec: null },
    { durationSec: 1, highSec: null },
    { durationSec: 45, highSec: 5 },
    { durationSec: 59, highSec: 21 },
    { durationSec: 60, highSec: null },
    { durationSec: 61, highSec: 61 },
    { durationSec: 120, highSec: 60 },
    { durationSec: 121, highSec: 121 },
    { durationSec: 180, highSec: 4 },
    { durationSec: 180, highSec: 5 },
    { durationSec: 300, highSec: 130 },
    { durationSec: 600, highSec: 361 },
    { durationSec: 900, highSec: 540 }
  ];
  for (const c of closingCases) {
    const line = closingLine(c);
    const segs = segmentsFor(line);
    assert.ok(segs && segs.length > 0, `closingLine failed to resolve: "${line}"`);
    assert.ok(clipIdsFor(line), `closingLine missing clip ids: "${line}"`);
  }
});

test('every template resolves with integers, decimals, negatives, and rejects > 9999', () => {
  const templates = SENTENCES.filter(s => s.includes('{n}'));
  assert.ok(templates.length >= 25, `expected many templates, got ${templates.length}`);

  const sampleNumbers = ['0', '7', '21', '100', '450', '1234', '5.5', '6.25', '-4.2'];
  for (const tpl of templates) {
    for (const num of sampleNumbers) {
      const filled = tpl.replace(/\{n\}/g, num);
      const segs = segmentsFor(filled);
      assert.ok(segs && segs.length > 0, `template failed for ${num}: "${filled}"`);
      assert.ok(clipIdsFor(filled), `template missing clip ids for ${num}: "${filled}"`);
    }
    const overflow = tpl.replace(/\{n\}/g, '10000');
    assert.equal(segmentsFor(overflow), null, `template must reject > 9999: "${overflow}"`);
  }

  // Specific spot checks for decimals, negatives, and multi-sentence composition
  assert.deepEqual(
    segmentsFor('I M F B z -6.25 nanotesla, southward.'),
    ['I M F B z', 'minus', 'six', 'point two', 'five', 'nanotesla, southward.']
  );
  assert.deepEqual(
    segmentsFor("Earth's magnetic weather is a bit restless, 4 out of 9."),
    ["Earth's magnetic weather is a bit restless,", 'four', 'out of 9.']
  );
  assert.deepEqual(
    segmentsFor('Stillness held for 0:30.'),
    ['Stillness held for 0:30.']
  );
  assert.deepEqual(
    segmentsFor('  Signal check passed.   Average quality 94 percent. Data is ready for HRV.  '),
    ['Signal check passed.', 'Average quality', 'ninety-four', 'percent.', 'Data is ready for HRV.']
  );
  assert.deepEqual(
    segmentsFor('Recorded 28.4 real seconds. Time stretched wider.'),
    ['Recorded', 'twenty-eight', 'point four', 'real seconds.', 'Time stretched wider.']
  );
});

test('every module and suite shortTitle readout resolves', () => {
  const allTitles = [
    ...SUITE_CATALOG.map(s => s.shortTitle),
    ...MODULE_CATALOG.map(m => m.shortTitle),
    'Sound Studio'
  ];
  for (const title of allTitles) {
    const withHr = `${title} sound active. Heart rate 64, coherence 82 percent.`;
    const withoutHr = `${title} sound active. Coherence 70 percent.`;
    assert.ok(segmentsFor(withHr), `failed to resolve module readout: "${withHr}"`);
    assert.ok(segmentsFor(withoutHr), `failed to resolve module readout: "${withoutHr}"`);
  }
});

test('unknown text returns null', () => {
  assert.equal(segmentsFor(''), null);
  assert.equal(segmentsFor('   '), null);
  assert.equal(segmentsFor('This sentence is not in the catalogue.'), null);
  assert.equal(segmentsFor('Ready. This second sentence is unknown.'), null);
  assert.equal(segmentsFor('Heart rate 10000 beats per minute.'), null);
  assert.equal(clipIdsFor('Completely unknown phrase.'), null);
});

function walkSourceFiles(targetPath: string, out: string[]): void {
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    if (/\.(ts|tsx)$/.test(targetPath)) out.push(targetPath);
    return;
  }
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const full = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
}

test('source guard: no speechSynthesis in App.tsx, components, hooks, services and every direct speak() literal resolves', () => {
  const targets = [
    path.join(ROOT, 'App.tsx'),
    path.join(ROOT, 'components'),
    path.join(ROOT, 'hooks'),
    path.join(ROOT, 'services')
  ];
  const files: string[] = [];
  for (const t of targets) {
    walkSourceFiles(t, files);
  }
  assert.ok(files.length > 50, `expected to scan app source files, got ${files.length}`);

  const bannedRe = /\bspeechSynthesis\b|\bSpeechSynthesisUtterance\b/;
  const speakLiteralRe = /sensoryCueEngine\.speak\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g;
  let checkedLiterals = 0;

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file).split(path.sep).join('/');

    assert.equal(
      bannedRe.test(src),
      false,
      `Forbidden browser speechSynthesis reference found in ${rel}`
    );

    let match: RegExpExecArray | null;
    speakLiteralRe.lastIndex = 0;
    while ((match = speakLiteralRe.exec(src)) !== null) {
      const literal = match[2]
        .replace(/\\'/g, "'")
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\');
      checkedLiterals += 1;
      assert.ok(
        segmentsFor(literal) !== null,
        `Unresolved direct literal passed to sensoryCueEngine.speak in ${rel}: "${literal}"`
      );
    }
  }

  assert.ok(checkedLiterals >= 10, `expected at least 10 direct speak() literals, checked ${checkedLiterals}`);
});
