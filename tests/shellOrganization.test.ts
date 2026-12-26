import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
    /if \(!isRecordingSession && !isReplaying && !hasNotice\) return null;/,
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
