import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  INITIAL_SUITE_PICKER_STATE,
  formatSuitePickerLabel,
  suitePickerReducer
} from '../components/modules/suitePickerHelpers.ts';
import {
  MIN_PICTURE_HEIGHT,
  MIN_PICTURE_WIDTH,
  evaluateMobilePictureFit,
  isExpectedNoPicture
} from '../scripts/mobilePictureFit.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Mobile suite picker formats instrument name and 1-based place cleanly', () => {
  assert.equal(formatSuitePickerLabel('Vagal Brake', 0, 8), 'Vagal Brake, 1 of 8');
  assert.equal(formatSuitePickerLabel('Heart Rhythm', 7, 8), 'Heart Rhythm, 8 of 8');
  assert.equal(formatSuitePickerLabel('  Pace   Drift  ', 2, 5), 'Pace Drift, 3 of 5');
  assert.equal(formatSuitePickerLabel('Solo Instrument', 0, 1), 'Solo Instrument, 1 of 1');
  // Out-of-bounds indices clamp cleanly instead of printing 0 of N or N+1 of N
  assert.equal(formatSuitePickerLabel('Vagal Brake', -3, 8), 'Vagal Brake, 1 of 8');
  assert.equal(formatSuitePickerLabel('Vagal Brake', 99, 8), 'Vagal Brake, 8 of 8');
});

test('Mobile suite picker state machine closes on choice, Escape, and outside tap with focus return', () => {
  let state = INITIAL_SUITE_PICKER_STATE;
  assert.equal(state.open, false);
  assert.equal(state.returnFocusSeq, 0);

  // Dismissing while already closed must not request spurious focus moves
  assert.deepEqual(suitePickerReducer(state, { type: 'ESCAPE' }), state);
  assert.deepEqual(suitePickerReducer(state, { type: 'OUTSIDE_TAP' }), state);

  // Open via toggle
  state = suitePickerReducer(state, { type: 'TOGGLE' });
  assert.equal(state.open, true);
  assert.equal(state.returnFocusSeq, 0);

  // Close on instrument selection -> returns focus
  state = suitePickerReducer(state, { type: 'SELECT' });
  assert.equal(state.open, false);
  assert.equal(state.returnFocusSeq, 1);

  // Open, then close on Escape -> returns focus
  state = suitePickerReducer(state, { type: 'OPEN' });
  assert.equal(state.open, true);
  state = suitePickerReducer(state, { type: 'ESCAPE' });
  assert.equal(state.open, false);
  assert.equal(state.returnFocusSeq, 2);

  // Open, then close on outside tap -> returns focus
  state = suitePickerReducer(state, { type: 'OPEN' });
  assert.equal(state.open, true);
  state = suitePickerReducer(state, { type: 'OUTSIDE_TAP' });
  assert.equal(state.open, false);
  assert.equal(state.returnFocusSeq, 3);
});

test('Mobile picture-fit evaluator selects topmost visible canvas or svg larger than 150x110, checks footer and command bar order, and allows only Empirical reflex_battery without a picture', () => {
  assert.equal(MIN_PICTURE_WIDTH, 150);
  assert.equal(MIN_PICTURE_HEIGHT, 110);

  // Skips tiny icon SVGs, exact 150x110 boundary, hidden canvases, and picks topmost qualifying picture on screen
  // (even when an earlier DOM canvas/svg was CSS-ordered further down the page, e.g. Harmonic Drone)
  const passing = evaluateMobilePictureFit({
    footerTop: 785.4,
    commandBarTop: 510,
    candidates: [
      { tag: 'svg', visible: true, top: 210, width: 16, height: 16 },
      { tag: 'canvas', visible: false, top: 220, width: 320, height: 220 },
      { tag: 'svg', visible: true, top: 220, width: 150, height: 110 },
      { tag: 'canvas', visible: true, top: 220, width: 149, height: 220 },
      { tag: 'svg', visible: true, top: 1028, width: 328, height: 140 },
      { tag: 'canvas', visible: true, top: 262.3, width: 328, height: 220 }
    ]
  });
  assert.deepEqual(passing, {
    pictureTop: 262,
    pictureBottom: 482,
    footerTop: 785,
    commandBarTop: 510
  });

  // Exact fit at footerTop passes (y + height === footerTop)
  const exactEdge = evaluateMobilePictureFit({
    footerTop: 785,
    candidates: [{ tag: 'canvas', visible: true, top: 445, width: 340, height: 340 }]
  });
  assert.deepEqual(exactEdge, {
    pictureTop: 445,
    pictureBottom: 785,
    footerTop: 785
  });

  // Command bar sitting above the picture fails even if the picture still clears footerTop
  const barAbovePicture = evaluateMobilePictureFit({
    footerTop: 785,
    commandBarTop: 220,
    candidates: [{ tag: 'canvas', visible: true, top: 380, width: 328, height: 200 }]
  });
  assert.equal(barAbovePicture.pictureTop, 380);
  assert.equal(barAbovePicture.pictureBottom, 580);
  assert.equal(barAbovePicture.commandBarTop, 220);
  assert.match(barAbovePicture.error ?? '', /command_bar_above_picture/);

  // Old behaviour: picture starting 674px down overflows footerTop (785) and fails with an error
  const oldLayoutOverflow = evaluateMobilePictureFit({
    footerTop: 785,
    candidates: [{ tag: 'canvas', visible: true, top: 674, width: 340, height: 220 }]
  });
  assert.equal(oldLayoutOverflow.pictureTop, 674);
  assert.equal(oldLayoutOverflow.pictureBottom, 894);
  assert.equal(oldLayoutOverflow.footerTop, 785);
  assert.match(oldLayoutOverflow.error ?? '', /picture_overflows_footer/);

  // Only Empirical Provocative Reflex Battery is an expected no-picture view
  assert.equal(isExpectedNoPicture('Empirical', 'reflex_battery'), true);
  assert.equal(isExpectedNoPicture('Intuitive', 'reflex_battery'), false);
  assert.equal(isExpectedNoPicture('Empirical', 'poincare'), false);
  assert.equal(isExpectedNoPicture('Empirical', 'diagnostics'), false);

  const expectedNoPic = evaluateMobilePictureFit({
    footerTop: 785,
    candidates: [{ tag: 'svg', visible: true, top: 230, width: 20, height: 20 }],
    expectNoPicture: isExpectedNoPicture('Empirical', 'reflex_battery')
  });
  assert.deepEqual(expectedNoPic, {
    pictureTop: null,
    pictureBottom: null,
    footerTop: 785,
    pictureNote: 'expected_no_picture'
  });

  // Any other instrument without a qualifying picture fails with error
  const noPicture = evaluateMobilePictureFit({
    footerTop: 785,
    candidates: [{ tag: 'svg', visible: true, top: 230, width: 20, height: 20 }],
    expectNoPicture: isExpectedNoPicture('Empirical', 'poincare')
  });
  assert.equal(noPicture.pictureTop, null);
  assert.equal(noPicture.pictureBottom, null);
  assert.equal(noPicture.footerTop, 785);
  assert.equal(noPicture.error, 'no_picture_found');
});

test('Phone picture-first CSS stays strictly inside max-width 639px, supports 2-level Intuitive roots, and avoids broad multi-block Empirical :has() rules', () => {
  const css = readRepo('index.css');
  const marker = '@media (max-width: 639px)';
  const idx = css.indexOf(marker);
  assert.ok(idx !== -1, 'index.css must define a @media (max-width: 639px) phone-only layout block');

  const block = css.slice(idx);
  assert.ok(block.includes('[data-suite-instrument-body="true"]'), 'Phone layout rules must scope to embedded suite bodies');
  assert.ok(block.includes('[data-intuitive-command-bar="true"]'), 'IntuitiveCommandBar must be ordered beneath the main picture');
  assert.ok(
    block.includes('> div > div:has(> [data-intuitive-command-bar="true"])'),
    'Intuitive phone rules must cover 2-level wrapped Bentos (ZeroPoint, Bentov, Diagnostics)'
  );
  assert.ok(
    block.includes('[data-mobile-primary-picture="true"]'),
    'Intuitive phone rules must honor explicit primary picture cards (Poincare scatter cloud)'
  );
  assert.equal(
    block.includes(':has(> :has('),
    false,
    'index.css must not use broad nested multi-block Empirical :has(> :has(...)) selectors'
  );
  assert.ok(block.includes('order: -20'), 'Primary live picture must lift above command bar and notices');
  assert.ok(block.includes('order: -10'), 'IntuitiveCommandBar must sit directly under the primary picture');
  assert.ok(block.includes('max-height:'), 'Oversized pictures must be height-capped on phones');

  // Verify Poincare scatter cloud card opts into mobilePrimaryPicture and multi-block Empirical panels use max-sm:order
  assert.ok(readRepo('components/modules/poincare/PoincareIntuitiveBento.tsx').includes('mobilePrimaryPicture'));
  for (const rel of [
    'components/modules/diagnostics/DiagnosticsEmpiricalBento.tsx',
    'components/modules/PulseModule.tsx',
    'components/modules/EcgModule.tsx',
    'components/modules/bentov/BentovEmpiricalBento.tsx',
    'components/modules/MayerModule.tsx',
    'components/modules/zeropoint/ZeroPointEmpiricalBento.tsx'
  ]) {
    assert.ok(
      readRepo(rel).includes('max-sm:order-[-20]'),
      `${rel} must use explicit max-sm:order-[-20] for phone picture-first ordering`
    );
  }

  // Verify no matchMedia canvas remounting was introduced in canvas or shell primitives
  for (const rel of [
    'components/shared/CanvasStage.tsx',
    'components/shared/ThreeStage.tsx',
    'components/modules/ConsolidatedSuiteShell.tsx',
    'components/ModuleWrapper.tsx'
  ]) {
    assert.equal(
      readRepo(rel).includes('matchMedia'),
      false,
      `${rel} must not use matchMedia branches that could remount canvases on rotation`
    );
  }
});

test('Shell and primitives wire phone picker portal, 40px suite title actions, sr-only heading, and live picture markers', () => {
  const shell = readRepo('components/modules/ConsolidatedSuiteShell.tsx');
  assert.ok(shell.includes('data-suite-picker="true"'), 'Suite shell must render the mobile picker trigger');
  assert.ok(shell.includes('createPortal('), 'Mobile picker list must mount in a portal to avoid parent clipping');
  assert.ok(shell.includes('useDialogFocus'), 'Mobile picker dialog must trap and restore focus');
  assert.ok(shell.includes('min-h-[44px]'), 'Mobile picker rows must be at least 44px tall');
  assert.ok(shell.includes('aria-current={active ? \'true\' : undefined}'), 'Active instrument row must be marked');
  assert.ok(shell.includes('hidden sm:flex'), 'Desktop/tablet tablist must be preserved on sm+ screens');

  const wrapper = readRepo('components/ModuleWrapper.tsx');
  assert.ok(wrapper.includes('SuiteHeaderActionsSlotContext'), 'ModuleWrapper must consume suite title action slot');
  assert.ok(wrapper.includes('<h2 className="sr-only sm:hidden">{title}</h2>'), 'Phone view must retain instrument heading');
  assert.ok(wrapper.includes('h-10 w-10'), 'Phone suite title actions must have >= 40px touch targets');
  assert.ok(wrapper.includes('data-suite-instrument-body='), 'Embedded body must mark itself for phone CSS ordering');

  const labHub = readRepo('components/shell/LabHubView.tsx');
  assert.ok(labHub.includes('SuiteHeaderActionsSlotContext.Provider'), 'LabHubView must provide suite header action slot');
  assert.ok(labHub.includes('data-suite-mobile-actions="true"'), 'LabHubView must host phone instrument actions in suite title row');

  const audioPopover = readRepo('components/shared/ModuleAudioPopover.tsx');
  assert.ok(audioPopover.includes('iconOnlyButton'), 'ModuleAudioPopover must support compact 40x40 phone trigger');

  assert.ok(readRepo('components/shared/CanvasStage.tsx').includes('data-live-picture="canvas"'));
  assert.ok(readRepo('components/shared/ThreeStage.tsx').includes('data-live-picture="three"'));
  assert.ok(readRepo('components/shared/SuperfluidSpectrumCanvas.tsx').includes('data-live-picture="spectrum"'));
  assert.ok(readRepo('components/DiagnosticsSpectrogram.tsx').includes('data-live-picture="spectrogram"'));
});
