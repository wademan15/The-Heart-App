import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  POPULAR_SEARCH_SUGGESTIONS,
  scoreEverydayMatch
} from '../services/everydaySearch.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('everydaySearch matches stems, multi-word queries, and everyday synonyms', () => {
  assert.ok(
    scoreEverydayMatch('breathe', ['Breath Pacer Studio', '0.1 Hz resonance']) > 0,
    'breathe should match breath'
  );
  assert.ok(
    scoreEverydayMatch('stress', ['Vagal Calm & Recovery', 'nervous system balance']) > 0,
    'stress should match calm/vagal'
  );
  assert.ok(
    scoreEverydayMatch('sleep', ['Sleep Wind-Down', 'night rest']) > 0
  );
  assert.ok(
    scoreEverydayMatch('heart rate', ['Pulse & Tachogram', 'bpm rr intervals']) > 0,
    'multi-word heart rate should match pulse/bpm'
  );
  assert.ok(
    scoreEverydayMatch('no strap', ['Use Without a Strap', 'pulse tap fingertip camera']) > 0,
    'no strap should match without strap/camera/tap'
  );
  assert.ok(
    scoreEverydayMatch('camera', ['Fingertip Camera', 'optical ppg']) > 0
  );
  assert.ok(
    scoreEverydayMatch('sweet spot', ['Optimal Breath Resonance', 'personal pace tuner']) > 0
  );
  assert.ok(
    scoreEverydayMatch('export csv', ['Calm Journal & History', 'download csv json backup']) > 0
  );
  assert.ok(
    scoreEverydayMatch('partner', ['Dyadic Two-Heart Sync', 'couple plv']) > 0
  );
  assert.ok(
    scoreEverydayMatch('3D Heart & Rhythm Fields', ['3D Heart & Field Visuals', 'hvmb dipole']) > 0,
    'stopwords and field/rhythm synonyms should match 3D Heart & Field Visuals'
  );
  assert.equal(
    scoreEverydayMatch('zzzzqwerty', ['Breath Pacer Studio', 'calm relax sleep']),
    0,
    'gibberish must return score 0'
  );
  assert.equal(POPULAR_SEARCH_SUGGESTIONS.length, 6);
});

test('Stage 3 fixes enforce Stage-2 critic regressions and polish contracts', () => {
  const calmWidgets = readRepoFile('components/modules/CalmRetentionWidgets.tsx');
  assert.match(calmWidgets, /createPortal\(modalContent,\s*document\.body\)/);

  const dashboard = readRepoFile('components/modules/PrimaryBiofeedbackDashboard.tsx');
  assert.match(dashboard, /subscribePersonalResonanceProfile/);
  assert.match(dashboard, /proto\.shortLabel/);

  const app = readRepoFile('App.tsx');
  assert.match(app, /chamber:\s*chamberId,\s*looks:/);
  assert.match(app, /synthesizeHolisticState/);
  assert.match(app, /activeLayoutId === 'grand_unification'/);
  assert.match(app, /showSessionNotice\(`Downloaded \$\{filename\}/);

  const stage = readRepoFile('components/alien/AlienTempleStage.tsx');
  assert.match(stage, /breathPopoverPanelRef/);
  const bridges = stage.match(/className="absolute bottom-full[^"]*?\bpb-3\s+z-\[35\]"/g) ?? [];
  assert.equal(bridges.length, 2, 'Must keep exact 2 pb-3 z-[35] dock hover bridges');

  const mixer = readRepoFile('components/alien/AlienAudioMixerPopover.tsx');
  assert.match(mixer, /const channelPreMuteMemory:\s*Record<string,\s*number>\s*=\s*\{\};/);
  assert.match(mixer, /disabled=\{config\.noiseModel === 'off'\}/);
  assert.equal(/\btruncate\b|\btext-ellipsis\b/.test(mixer), false);

  const header = readRepoFile('components/shell/WorkspaceHeader.tsx');
  assert.match(header, /audioArbiter\.subscribeBlindLock/);
  assert.match(header, /BLIND/);

  const theater = readRepoFile('components/shell/FocusTheaterOverlay.tsx');
  assert.match(theater, /audioArbiter\.subscribeBlindLock/);
  assert.match(theater, /-- BPM · BLIND/);

  const vagalIntuitive = readRepoFile('components/modules/vagalAge/VagalAgeIntuitiveBento.tsx');
  const vagalEmpirical = readRepoFile('components/modules/vagalAge/VagalAgeEmpiricalBento.tsx');
  assert.match(vagalIntuitive, /\/\^\\d\{2\}\$\/\.test\(raw\.trim\(\)\)/);
  assert.match(vagalEmpirical, /\/\^\\d\{2\}\$\/\.test\(raw\.trim\(\)\)/);

  const hvmb = readRepoFile('components/modules/hvmb/HvmbIntuitiveBento.tsx');
  assert.match(hvmb, /order-first md:order-none/);

  const journal = readRepoFile('components/modules/coherenceMemory/CoherenceMemoryIntuitiveBento.tsx');
  assert.ok(journal.indexOf('ref={fileInputRef}') < journal.indexOf('<IntuitiveCommandBar'));
  assert.match(journal, /<span>CSV<\/span>/);
  assert.match(journal, /<span>JSON<\/span>/);
  assert.match(journal, /<span>Import<\/span>/);

  const rail = readRepoFile('components/shell/InstrumentRail.tsx');
  assert.match(rail, /instruments active/);
  assert.match(rail, /scoreEverydayMatch/);

  const exporter = readRepoFile('services/sessionCardExporter.ts');
  assert.match(exporter, /isIntuitive\?:\s*boolean/);
  assert.match(exporter, /themePalette\?:/);
});

test('design-intuition subtractive hero-first layout eliminates accretion and echoes', () => {
  const dashboard = readRepoFile('components/modules/PrimaryBiofeedbackDashboard.tsx');
  assert.equal(dashboard.includes('Demo Explorer'), false, 'Must not echo Demo Explorer badge');
  assert.equal(dashboard.includes('proto.label'), false, 'Protocol buttons must use proto.shortLabel without hardcoded duration');
  assert.ok(
    dashboard.indexOf('ref={canvasRef}') < dashboard.indexOf('<CalmMomentumStrip'),
    'Live Heart & Breath Wave canvas must render before CalmMomentumStrip'
  );
  assert.match(dashboard, /isCalmSanctuary/);
  assert.match(dashboard, /Tune Pace/);

  const calmWidgets = readRepoFile('components/modules/CalmRetentionWidgets.tsx');
  assert.match(calmWidgets, /const \[airHungerRate,\s*setAirHungerRate\]/);
  assert.match(calmWidgets, /const effectiveWinnerRate = airHungerRate \?\? winner\?\.rate \?\? 6\.0;/);
});
