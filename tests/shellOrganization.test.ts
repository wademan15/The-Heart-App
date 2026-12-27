import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODULE_CATALOG } from '../config/moduleCatalog.ts';
import { doorOf, INSTRUMENT_MAP, instrumentName, LAB_INSTRUMENT_COUNT, LAB_SUITE_COUNT } from '../config/instrumentMap.ts';

/**
 * Shell organization contract: every control has one home.
 *
 * These checks keep the shell from drifting back into duplicated menus.
 * If a control needs a second entry point, change the rule here on purpose
 * rather than adding the duplicate quietly.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Session notices are rendered: the session strip is wired into the header and full-bleed worlds', () => {
  const app = readRepoFile('App.tsx');
  const header = readRepoFile('components/shell/WorkspaceHeader.tsx');
  const strip = readRepoFile('components/shell/SessionStrip.tsx');

  assert.match(app, /notice: sessionNotice/, 'App must hand sessionNotice to the session strip');
  assert.match(app, /sessionStrip=\{<SessionStrip \{\.\.\.sessionStripProps\} \/>\}/);
  assert.match(app, /<SessionStrip \{\.\.\.sessionStripProps\} variant="floating" \/>/);
  assert.match(header, /\{sessionStrip\}/, 'Header must render the strip inside its sticky shell');
  assert.match(
    strip,
    /if \(!hasVoice && !isRecordingSession && !isReplaying && !hasCompleted && !hasNotice\) return null;/,
    'The strip must not exist when it has nothing to say'
  );
});

test('Recording, loading and replay have one home: Journey > Recordings plus the live session strip', () => {
  const journey = readRepoFile('components/shell/JourneyHubView.tsx');
  const lab = readRepoFile('components/shell/LabHubView.tsx');
  const header = readRepoFile('components/shell/WorkspaceHeader.tsx');

  assert.match(journey, /export type JourneySubTab = 'progress' \| 'sessions' \| 'recordings';/);
  assert.match(journey, /onLoadRecordingFile/);
  assert.match(journey, /onToggleRecordSession/);

  for (const [name, source] of [
    ['LabHubView', lab],
    ['WorkspaceHeader', header]
  ] as const) {
    assert.doesNotMatch(source, /onToggleRecordSession/, `${name} must not start or stop recordings`);
    assert.doesNotMatch(source, /onLoadRecordingFile/, `${name} must not load recordings`);
  }
});

test('Journey never shows a default breathing rate as a personal sweet spot', () => {
  const journey = readRepoFile('components/shell/JourneyHubView.tsx');
  assert.match(journey, /optimalRec\.hasEnoughData/);
});

test('Signal sources have one home: the header Signal menu', () => {
  const header = readRepoFile('components/shell/WorkspaceHeader.tsx');
  const menu = readRepoFile('components/shell/SignalMenu.tsx');
  const rail = readRepoFile('components/shell/InstrumentRail.tsx');
  const you = readRepoFile('components/shell/YouHubView.tsx');

  assert.match(header, /<SignalMenuContent/);
  assert.match(header, /data-testid="signal-menu-button"/);
  for (const source of ['strap', 'camera', 'tap', 'demo']) {
    assert.match(menu, new RegExp(`id: '${source}'`), `Signal menu must offer the ${source} source`);
  }
  assert.match(menu, /'bluetooth' in navigator/, 'Signal menu must say what works where Web Bluetooth is missing');

  for (const [name, source] of [
    ['InstrumentRail', rail],
    ['YouHubView', you]
  ] as const) {
    for (const prop of ['onConnectBluetooth', 'onToggleSim', 'onToggleCamera', 'onTogglePulseTap', 'onDisconnect']) {
      assert.doesNotMatch(source, new RegExp(prop), `${name} must not switch signal sources (${prop})`);
    }
  }
});

test('The sidebar is a pure instrument map: no settings, no workspaces', () => {
  const rail = readRepoFile('components/shell/InstrumentRail.tsx');
  for (const banned of [
    'WORKSPACE_PRESETS',
    'onToggleDayNight',
    'onChangeGlobalLens',
    'onToggleRecordSession',
    'onTogglePacer',
    'VoiceCustomizerPanel',
    'HeartbeatSoundEditor',
    'onOpenThemeGallery'
  ]) {
    assert.doesNotMatch(rail, new RegExp(banned), `InstrumentRail must not contain ${banned}`);
  }
  assert.match(rail, /INSTRUMENT_MAP/);
});

test('Header keeps live essentials only; lens, day or night and mute are not duplicated in You', () => {
  const header = readRepoFile('components/shell/WorkspaceHeader.tsx');
  const you = readRepoFile('components/shell/YouHubView.tsx');
  assert.doesNotMatch(header, /HEART_THEMES/, 'Theme picking lives in You > Look, not the header');
  assert.doesNotMatch(you, /onToggleDayNight|onChangeGlobalLens|setMasterMuted/);
  assert.match(you, /export type YouSubTab = 'sound' \| 'look' \| 'guide';/);
});

test('Instrument map is truthful: every catalog instrument sits in exactly one Lab suite', () => {
  const seen = new Map<string, number>();
  for (const suite of INSTRUMENT_MAP) {
    assert.notEqual(suite.id, 'holistic_dashboard', 'The Home console is the Home tab, not a Lab suite');
    assert.ok(suite.instruments.length > 0, `${suite.id} must hold instruments`);
    for (const inst of suite.instruments) seen.set(inst.id, (seen.get(inst.id) ?? 0) + 1);
  }
  for (const m of MODULE_CATALOG) {
    assert.equal(seen.get(m.id), 1, `${m.id} must appear in exactly one suite of the instrument map`);
  }
  assert.equal(LAB_SUITE_COUNT, INSTRUMENT_MAP.length);
  assert.equal(LAB_INSTRUMENT_COUNT, INSTRUMENT_MAP.reduce((n, s) => n + s.doors.length, 0));
});

test('Look-alikes share a door: 35 doors, and every instrument is still behind exactly one', () => {
  assert.equal(LAB_INSTRUMENT_COUNT, 35);
  for (const suite of INSTRUMENT_MAP) {
    const behindDoors = suite.doors.flatMap(d => d.views.map(v => v.id));
    assert.deepEqual([...behindDoors].sort(), suite.instruments.map(i => i.id).sort(), suite.id);
    for (const door of suite.doors) assert.equal(door.id, door.views[0].id);
  }
  assert.equal(INSTRUMENT_MAP.flatMap(s => s.doors).filter(d => d.views.length > 1).length, 7);
  assert.equal(doorOf('loop')?.id, 'ecg');
  assert.equal(instrumentName('loop', true), 'Heartbeat Trace: Loop');
  assert.equal(instrumentName('pulse', true), 'Pulse & Rhythm');
});

test('Lab has two views and no legacy workspace presets anywhere in the shell', () => {
  const lab = readRepoFile('components/shell/LabHubView.tsx');
  const palette = readRepoFile('components/shell/CommandPalette.tsx');
  const app = readRepoFile('App.tsx');

  assert.match(lab, /export type LabSubView = 'suites' \| 'all44';/);
  for (const [name, source] of [
    ['LabHubView', lab],
    ['CommandPalette', palette]
  ] as const) {
    assert.doesNotMatch(source, /WORKSPACE_PRESETS|clinical_hrv|art_sound_3d|frontier_lab/, `${name} must not offer workspace presets`);
  }
  assert.doesNotMatch(app, /handleSelectLayout/, 'Workspace switching left the UI; activeLayoutId is an engine detail');
  assert.match(lab, /LAB_SUITE_COUNT\} Suites/, 'The Lab pill must show the real number of Lab suites');
});

test('An open instrument has one title row, and its name opens the whole suite list', () => {
  const lab = readRepoFile('components/shell/LabHubView.tsx');
  const wrapper = readRepoFile('components/ModuleWrapper.tsx');
  const shell = readRepoFile('components/modules/ConsolidatedSuiteShell.tsx');

  assert.match(lab, /<SuitePageContext\.Provider value=\{true\}>/);
  assert.match(wrapper, /if \(isSuitePage && !isEmbedded && !isFocused\) \{/);
  assert.match(lab, /data-instrument-title-row="true"/);
  assert.match(shell, /titleSlot \? createPortal\(pickerButton, titleSlot\) : pickerButton/);
  assert.doesNotMatch(shell, /role="tablist"/, 'One way to change instrument: its name');
  assert.match(shell, /doors\.map\(\(door, doorIdx\)/, 'The list holds every instrument of the suite');
  assert.doesNotMatch(lab, /suite\.intuitiveSubtitle : suite\.subtitle\) : ''/, 'No subtitle above the picture');
});

test('Every screen has an address: App keeps the address bar and the screen in step', () => {
  const app = readRepoFile('App.tsx');
  assert.match(app, /window\.addEventListener\('popstate', syncFromAddress\)/);
  assert.match(app, /window\.history\.pushState\(/);
  assert.match(app, /if \(here && !isShellHash\(here\)\) return;/, 'A foreign hash such as an invite link must be left alone');
  assert.match(app, /if \(footerTabRef\.current === 'lab'\) setSelectedLabSuiteId\(null\);/, 'Tapping Lab again returns to the suites');
});

test('The shell carries no disclaimer line', () => {
  const app = readRepoFile('App.tsx');
  assert.doesNotMatch(app, /not a medical diagnostic device/);
});

test('An instrument name is never cut: it wraps to two lines on a phone', () => {
  const shell = readRepoFile('components/modules/ConsolidatedSuiteShell.tsx');
  const name = shell.match(/<span className="([^"]*)">\s*\{activeTabLabel\}/);
  assert.ok(name, 'The title row shows the open instrument by name');
  assert.match(name[1], /line-clamp-2/);
  assert.doesNotMatch(name[1], /\btruncate\b/);
});

test('Search closes with Escape wherever the focus is, and listens only while open', () => {
  const palette = readRepoFile('components/shell/CommandPalette.tsx');
  assert.match(palette, /if \(!isOpen\) return;\s+const closeOnEscape = \(e: KeyboardEvent\) => \{/);
  assert.match(palette, /window\.removeEventListener\('keydown', closeOnEscape\)/);
});

test('Cards from feature work sit in their slots: Journey Progress and You Sound', () => {
  const journey = readRepoFile('components/shell/JourneyHubView.tsx');
  const you = readRepoFile('components/shell/YouHubView.tsx');

  const daily = journey.indexOf('<DailyReadingCard ');
  const comfort = journey.indexOf('Comfort Band');
  const training = journey.indexOf('<TrainingPathCard ');
  const patterns = journey.indexOf('<PatternsCard ');
  assert.ok(daily > 0 && comfort > daily && training > comfort && patterns > training, 'Progress order: daily reading, the three cards, training path, patterns');

  const heartbeat = you.indexOf('Heartbeat Audio');
  const tones = you.indexOf('<TrainingCueToggle ');
  const voice = you.indexOf('Voice Guidance');
  assert.ok(heartbeat > 0 && tones > heartbeat && voice > tones, 'Training tones sit with the other sound switches');
  assert.match(you, /<InstallAppCard \/>/);
});

test('Search clears and takes the focus in the commit that opens it, so no typed key is lost', () => {
  const palette = readRepoFile('components/shell/CommandPalette.tsx');
  assert.match(palette, /useLayoutEffect\(\(\) => \{\s+if \(!isOpen\) return;\s+setQuery\(''\);\s+setSelectedIdx\(0\);\s+inputRef\.current\?\.focus\(\);/);
  assert.doesNotMatch(palette, /setTimeout\(\(\) => inputRef\.current\?\.focus\(\)/);
});

test('A new page starts at the top at once, with no animated slide past its content', () => {
  const app = readRepoFile('App.tsx');
  assert.match(app, /window\.scrollTo\(\{ top: 0, behavior: 'auto' \}\)/);
  assert.doesNotMatch(app, /window\.scrollTo\(\{ top: 0, behavior: 'smooth' \}\)/);
});

test('One breath, one button: instrument copies of the Breathe button hide while the header is in view', () => {
  const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
  assert.match(css, /\[data-suite-instrument-body="true"\] \[data-breath-twin="true"\] \{\s*display: none;/);
});

test('Every Lab suite opens with a question, in every suite card', () => {
  for (const suite of INSTRUMENT_MAP) assert.match(suite.question, /\?$/, suite.id);
});
