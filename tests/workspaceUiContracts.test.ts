import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeDemoHeartRateBpm,
  computeHorizonChaseLagX,
  createStarLock,
  starLockReach,
  softNormalizeHrOffset
} from '../components/alien/alienTypes.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function extractZIndex(source: string, pattern: RegExp, label: string): number {
  const match = source.match(pattern);
  assert.ok(match, `Expected z-index pattern for ${label}`);
  const value = Number(match[1]);
  assert.ok(Number.isFinite(value), `Expected finite z-index for ${label}, got ${match[1]}`);
  return value;
}

test('Main Workspace Z-index hierarchy maintains strict monotonic stacking order', () => {
  const breathPill = readRepoFile('components/shared/BreathPacerDockPill.tsx');
  const header = readRepoFile('components/shell/WorkspaceHeader.tsx');
  const rail = readRepoFile('components/shell/InstrumentRail.tsx');
  const styleEditor = readRepoFile('components/system/StyleEditor.tsx');
  const focusTheater = readRepoFile('components/shell/FocusTheaterOverlay.tsx');
  const app = readRepoFile('App.tsx');
  const commandPalette = readRepoFile('components/shell/CommandPalette.tsx');

  const zBreathPill = extractZIndex(
    breathPill,
    /ref=\{containerRef\}\s+className="fixed bottom-4[^"]*?\bz-\[(\d+)\]/,
    'BreathPacerDockPill'
  );
  const zHeader = extractZIndex(
    header,
    /className="sticky top-0\s+z-\[(\d+)\]\s+w-full"/,
    'WorkspaceHeader'
  );
  const zMobileRail = extractZIndex(
    rail,
    /className="lg:hidden fixed inset-0\s+z-\[(\d+)\]\s+flex"/,
    'InstrumentRail mobile drawer'
  );
  const zStyleEditor = extractZIndex(
    styleEditor,
    /className=\{`fixed bottom-3[^"]*?\bz-\[(\d+)\]/,
    'StyleEditor'
  );
  const zFocusTheater = extractZIndex(
    focusTheater,
    /className=\{`fixed inset-0\s+z-\[(\d+)\]/,
    'FocusTheaterOverlay'
  );
  const zModuleInfo = extractZIndex(
    app,
    /\{activeModal && \(\s*<div\s+className="fixed inset-0\s+z-\[(\d+)\]/,
    'ModuleInfo modal backdrop'
  );
  const zCommandPalette = extractZIndex(
    commandPalette,
    /className="fixed inset-0\s+z-\[(\d+)\]/,
    'CommandPalette'
  );

  assert.equal(zBreathPill, 45);
  assert.equal(zHeader, 60);
  assert.equal(zMobileRail, 70);
  assert.equal(zStyleEditor, 80);
  assert.equal(zFocusTheater, 90);
  assert.equal(zModuleInfo, 110);
  assert.equal(zCommandPalette, 120);

  assert.ok(
    zBreathPill < zHeader &&
      zHeader < zMobileRail &&
      zMobileRail < zStyleEditor &&
      zStyleEditor < zFocusTheater &&
      zFocusTheater < zModuleInfo &&
      zModuleInfo < zCommandPalette,
    `Expected strict order 45 < 60 < 70 < 80 < 90 < 110 < 120, got ${[
      zBreathPill,
      zHeader,
      zMobileRail,
      zStyleEditor,
      zFocusTheater,
      zModuleInfo,
      zCommandPalette
    ].join(' < ')}`
  );
});

test('WorkspaceHeader enforces optional onCloseStyleEditor, scrollable popovers, and coordination', () => {
  const header = readRepoFile('components/shell/WorkspaceHeader.tsx');

  assert.match(
    header,
    /onCloseStyleEditor\?:\s*\(\)\s*=>\s*void/,
    'WorkspaceHeaderProps.onCloseStyleEditor must be optional'
  );

  const scrollablePopoverMatches = header.match(/max-h-\[min\(78vh,calc\(100dvh-6rem\)\)\]\s+overflow-y-auto/g) ?? [];
  assert.ok(
    scrollablePopoverMatches.length >= 1,
    `Expected Voice Studio popover to use max-h-[min(78vh,calc(100dvh-6rem))] overflow-y-auto, found ${scrollablePopoverMatches.length}`
  );
  assert.equal(
    /SoundStudioPopover/.test(readRepoFile('components/modules/PrimaryBiofeedbackDashboard.tsx')),
    false,
    'PrimaryBiofeedbackDashboard must not dock SoundStudioPopover inside its overflow-hidden visualizer card'
  );

  assert.match(header, /const closeAllPopovers = \(\) => \{/);

  const closeStyleCalls = header.match(/onCloseStyleEditor\?\.\(\)/g) ?? [];
  assert.ok(
    closeStyleCalls.length >= 5,
    `Expected onCloseStyleEditor?.() on popover triggers and inner shortcuts, found ${closeStyleCalls.length}`
  );

  const closeAllCalls = header.match(/closeAllPopovers\(\)/g) ?? [];
  assert.ok(
    closeAllCalls.length >= 2,
    `Expected closeAllPopovers() when opening Style Editor and System Guide, found ${closeAllCalls.length}`
  );
});

test('InstrumentRail mobile sidebar contains overflow within viewport height', () => {
  const rail = readRepoFile('components/shell/InstrumentRail.tsx');

  assert.match(
    rail,
    /className=\{`flex flex-col h-full overflow-hidden \$\{railBg\}`\}/,
    'InstrumentRail root wrapper must include flex flex-col h-full overflow-hidden'
  );
  assert.match(
    rail,
    /className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-4"/,
    'InstrumentRail scrollable body must include min-h-0 overflow-y-auto'
  );
});

test('BreathPacerDockPill supports outside-click and Escape dismissal plus compact mobile sizing', () => {
  const pill = readRepoFile('components/shared/BreathPacerDockPill.tsx');

  assert.match(pill, /const containerRef = useRef<HTMLDivElement>\(null\);/);
  assert.match(pill, /if \(!noiseMenuOpen\) return;/);
  assert.match(pill, /document\.addEventListener\('mousedown',/);
  assert.match(pill, /document\.addEventListener\('keydown',/);
  assert.match(pill, /e\.key === 'Escape'/);
  assert.match(pill, /max-h-\[30vh\]\s+overflow-y-auto\s+px-2\s+py-1\.5\s+sm:p-2/);
  assert.match(pill, /px-2\s+py-0\.5\s+sm:px-2\.5\s+sm:py-1/);
  assert.match(pill, /gap-x-1\.5\s+sm:gap-x-3\s+gap-y-1\s+sm:gap-y-1\.5\s+px-2\.5\s+sm:px-4\s+py-1\.5\s+sm:py-2/);
});

test('StyleEditor and ModuleInfo satisfy accessible close buttons and wrapping contracts', () => {
  const styleEditor = readRepoFile('components/system/StyleEditor.tsx');
  const moduleInfo = readRepoFile('components/info/ModuleInfo.tsx');

  assert.match(
    styleEditor,
    /aria-label="Close UI Console"/,
    'StyleEditor close button must expose aria-label="Close UI Console"'
  );

  const guideCloseLabels = moduleInfo.match(/aria-label="Close System Guide"/g) ?? [];
  assert.equal(
    guideCloseLabels.length,
    3,
    `Expected all 3 ModuleInfo close buttons to have aria-label="Close System Guide", found ${guideCloseLabels.length}`
  );

  assert.match(
    moduleInfo,
    /<div className="min-w-0 flex-1">\s*<h3 className=\{`text-sm font-bold[^`]*\bbreak-words\b[^`]*`\}>\{[^}]*data\.title\}<\/h3>/,
    'ModuleInfo suite card title container must use min-w-0 flex-1 and break-words on <h3>'
  );
});

test('App.tsx coordinates Escape priority, mutual exclusion, and WorkspaceHeader wiring', () => {
  const app = readRepoFile('App.tsx');

  assert.match(app, /window\.addEventListener\('keydown', onKeyDown, true\)/);
  assert.match(app, /window\.removeEventListener\('keydown', onKeyDown, true\)/);
  assert.match(app, /if \(e\.key !== 'Escape' \|\| searchOpen\) return;/);
  assert.match(app, /if \(activeModal\) \{\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);\s*setActiveModal\(null\);/);
  assert.match(app, /else if \(!focusedModuleId && showStyleEditor\) \{\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);\s*setShowStyleEditor\(false\);/);

  assert.match(
    app,
    /const openModuleInfo = useCallback\(\(id: string\) => \{\s*setShowStyleEditor\(false\);\s*setActiveModal\(id\);\s*\}, \[\]\);/
  );
  assert.match(
    app,
    /const toggleStyleEditor = useCallback\(\(\) => \{\s*if \(!showStyleEditor\) \{?\s*setActiveModal\(null\);\s*\}?\s*setShowStyleEditor\(s => !s\);\s*\}, \[showStyleEditor\]\);/
  );
  assert.match(app, /onCloseStyleEditor=\{\(\) => setShowStyleEditor\(false\)\}/);
  assert.match(app, /onToggleStyleEditor=\{toggleStyleEditor\}/);
  assert.match(app, /onOpenGuide=\{\(\) => openModuleInfo\('info'\)\}/);
});

test('AlienTempleStage enforces zero-gap dock popover bridges, overlay mutual exclusion, and non-overlapping Iris Drawer', () => {
  const stage = readRepoFile('components/alien/AlienTempleStage.tsx');
  const tutorialData = readRepoFile('components/alien/alienTutorialData.ts');

  const zeroGapBridges = stage.match(/className="absolute bottom-full[^"]*?\bpb-3\s+z-\[35\]"/g) ?? [];
  assert.equal(
    zeroGapBridges.length,
    2,
    `Expected Breath and Audio dock popovers to use bottom-full pb-3 z-[35] zero-gap hover bridges, found ${zeroGapBridges.length}`
  );

  assert.match(
    stage,
    /const hasContextualActions =\s*show3DGlassHeart \|\| \(activeChamber === 'mind' && activeLook === 0\) \|\| activeChamber === 'peace';/
  );
  assert.match(stage, /top: hasContextualActions\s*\?\s*'calc\(max\(0\.75rem, env\(safe-area-inset-top\)\) \+ 5\.4rem\)'/);
  assert.match(stage, /whitespace-nowrap[\s\S]{0,450}\{opt\.label\}/);
  assert.match(tutorialData, /tagDesktop:\s*\{\s*xPct:\s*74,\s*yPct:\s*54\s*\}/);
  assert.match(tutorialData, /tagMobile:\s*\{\s*xPct:\s*68,\s*yPct:\s*50\s*\}/);
});

test('AlienAudioMixerPopover uses progressive-disclosure presets, live meters, plain-English labels, (i) cards, zero truncation, click-to-open dock, and synced guides', () => {
  const mixer = readRepoFile('components/alien/AlienAudioMixerPopover.tsx');
  const stage = readRepoFile('components/alien/AlienTempleStage.tsx');
  const codex = readRepoFile('components/alien/AlienCodexModal.tsx');
  const codexData = readRepoFile('components/alien/alienCodexData.ts');
  const tutorial = readRepoFile('components/alien/alienTutorialData.ts');

  assert.equal(
    /\btruncate\b|\btext-ellipsis\b/.test(mixer),
    false,
    'AlienAudioMixerPopover must never use truncate or text-ellipsis classes'
  );
  assert.equal(
    /Nature Soundscape|Animal Companions|Breath Wave Model|Vocal Pitch & Humming Drone|Golden Chord \(3:2\)|Heart-Breath Sync Swell|Coherence Bed|Harmonic Tuning/.test(mixer),
    false,
    'AlienAudioMixerPopover must not render removed jargon headings or passive ambient panels'
  );
  const selectCount = (mixer.match(/<select\b/g) ?? []).length;
  assert.ok(selectCount >= 7, `Expected categorized <select> dropdowns across all channels, found ${selectCount}`);
  assert.match(mixer, /NATURE_BREATH_META/);
  assert.match(mixer, /LIVING_DRONE_META/);
  assert.match(mixer, /WILDLIFE_SYNC_META/);
  assert.match(mixer, /WILDLIFE_TURNAROUND_META/);

  // 8 Curated Balanced Starting Mixes + Mix-and-Match Ambient Loops + Live meter refs
  for (const preset of [
    'Velvet Muse',
    'Temple Resonance',
    'Summer Garden',
    'Woodland Stream',
    'Deep Ocean',
    'Twilight Lake',
    'Cozy Hearth',
    'Breath Only'
  ]) {
    assert.ok(mixer.includes(preset), `Mixer missing Starting Mix preset: ${preset}`);
  }
  assert.equal(
    /Weightless|Cosmic Jazz/.test(mixer),
    false,
    'AlienAudioMixerPopover must not contain literal reference track names'
  );
  assert.match(mixer, /id:\s*'velvet_muse'[\s\S]*?ambientMusicEnabled:\s*true/);
  assert.ok(mixer.includes('aria-label="Ambient Music Style"'), 'Ambient Music must expose Style selector');
  assert.match(mixer, /id:\s*'temple_resonance'[\s\S]*?ambientMusicEnabled:\s*false/);
  assert.match(mixer, /id:\s*'summer_garden'[\s\S]*?ambientMusicEnabled:\s*false/);
  assert.match(mixer, /id:\s*'woodland_stream'[\s\S]*?ambientMusicEnabled:\s*false/);
  assert.match(mixer, /id:\s*'deep_ocean'[\s\S]*?ambientMusicEnabled:\s*false/);
  assert.match(mixer, /id:\s*'deep_ocean'[\s\S]*?turnaroundTimbre:\s*'breath_swell'/);
  assert.match(mixer, /id:\s*'deep_ocean'[\s\S]*?droneTimbre:\s*'singing_bowl'/);
  assert.match(mixer, /id:\s*'twilight_lake'[\s\S]*?ambientMusicEnabled:\s*false/);
  assert.match(mixer, /id:\s*'cozy_hearth'[\s\S]*?droneTimbre:\s*'cat_purr'/);
  assert.match(mixer, /id:\s*'breath_only'[\s\S]*?ambientMusicEnabled:\s*false/);
  assert.match(mixer, /isPresetMatched\(config, preset\)/);
  assert.ok(mixer.includes('aria-label="Breath Sound Tone"'), 'Breath tone control must be labeled Tone rather than Warmth');
  assert.equal(mixer.includes('Breath Sound Warmth'), false, 'Reversed Breath Sound Warmth label must stay removed');
  assert.ok(mixer.includes("onAudition('breath')"), 'Breath Sound must provide Test audition');
  assert.ok(mixer.includes("onAudition('ambient')"), 'Ambient Music must provide Test audition');
  assert.ok(
    mixer.indexOf('channelTitle="Sync Chime"') < mixer.indexOf('channelTitle="Ambient Music"'),
    'All 4 core biofeedback channels including Sync Chime must sit upfront ahead of Ambient Music'
  );
  assert.match(mixer, /New Progression/);
  for (const loopLabel of ['Chords', 'Bass', 'Melody', 'Space & Feel']) {
    assert.ok(mixer.includes(loopLabel), `Mixer missing mix-and-match loop selector: ${loopLabel}`);
  }
  for (const refName of [
    'musicDotRef',
    'breathBarRef',
    'turnDotRef',
    'syncBgBarRef',
    'syncChimeDotRef',
    'beatDotRef'
  ]) {
    assert.ok(mixer.includes(refName), `Mixer missing live activity indicator ref: ${refName}`);
  }

  assert.match(mixer, /aria-label=\{\`About \$\{channelTitle\}\`\}/);
  for (const channelTitle of [
    'Ambient Music',
    'Breath Sound',
    'Breath Turnarounds',
    'Sync Background',
    'Sync Chime',
    'Heartbeat Pulse',
    'Musical Tuning'
  ]) {
    assert.ok(mixer.includes(channelTitle), `Mixer missing plain-English channel title: ${channelTitle}`);
    assert.ok(
      mixer.includes(`channelTitle="${channelTitle}"`),
      `Mixer missing InfoToggleButton binding for ${channelTitle}`
    );
  }
  assert.match(mixer, /aria-expanded=\{open\}/);
  assert.equal((mixer.match(/role="tablist"/g) ?? []).length, 1, 'Only Mix | Advanced switcher may use role="tablist"');
  assert.equal((mixer.match(/overflow-y-auto/g) ?? []).length, 1, 'AlienAudioMixerPopover must use a single scroll body');
  assert.equal(mixer.includes('Warm Rhodes'), false, 'Sound Mixer must use clean natural product naming');
  assert.match(mixer, /<HeartbeatSoundEditor/);
  assert.match(mixer, /\.heartmix\.json/);

  // Click-to-open audio dock (never hover-open Sound Mixer)
  assert.equal(
    /onMouseEnter=\{\(\) => openDockPopover\('audio'\)\}/.test(stage),
    false,
    'Audio dock must open on click, not accidental mouse hover'
  );

  // Synced biofeedback sound mapping across Codex modal, Codex look data & Visual Guide tutorial
  for (const ch of [
    'Ambient Music',
    'Breath Sound',
    'Breath Turnarounds',
    'Sync Background',
    'Sync Chime',
    'Heartbeat Pulse',
    'Musical Tuning'
  ]) {
    assert.ok(codex.includes(ch), `AlienCodexModal missing Sound-to-Biofeedback channel: ${ch}`);
  }
  const audioStrings = [...codexData.matchAll(/(?:audioGuide|chamberAudioOverview):\s*'([^']+)'/g)].map((m) => m[1]);
  assert.equal(audioStrings.length, 30, `Expected 5 chamberAudioOverview + 25 audioGuide strings, found ${audioStrings.length}`);
  for (const text of audioStrings) {
    assert.equal(
      /136\.1|144 Hz|108 Hz|162 Hz|128 Hz/.test(text),
      false,
      `Found stale fixed Hz contradiction in alienCodexData.ts: ${text}`
    );
  }
  assert.match(tutorial, /EYES-CLOSED AUDIO & PACE/);
  assert.match(tutorial, /WHEN HEART AND BREATH CONVERGE/);
});

test('Horizon Harp trail stays strictly driven by real heart rate and falls back chasing the Star when decoherent', () => {
  assert.equal(computeHorizonChaseLagX(0.95, 8.0, 0.26), 0, 'At full coherence, heartbeat catches Star at nowX');
  assert.equal(computeHorizonChaseLagX(0.10, 8.0, 0), 0, 'Zero chase factor disables horizontal trail lag');
  const lagLow = computeHorizonChaseLagX(0.10, 8.0, 0.26);
  const lagMid = computeHorizonChaseLagX(0.45, 8.0, 0.26);
  const lagHigh = computeHorizonChaseLagX(0.75, 8.0, 0.26);
  assert.ok(lagLow > 0.8, `Decoherent heartbeat should lag visibly behind Star, got ${lagLow}`);
  assert.ok(lagLow > lagMid && lagMid > lagHigh && lagHigh > 0, 'Chase lag must shrink monotonically as coherence locks');

  // At the goal the tip locks onto the Star, holds through a wobble, and lets go only when coherence is really lost
  const lock = createStarLock();
  assert.equal(lock(0.3, 0, true), 0, 'A scattered heart is never carried to the Star');
  for (let i = 0; i < 60; i++) lock(0.70, 0.05, false);
  assert.equal(lock(0.70, 0.05, false), 0, 'Close is not reached');
  for (let i = 0; i < 60; i++) lock(0.80, 0.05, false);
  assert.equal(lock(0.80, 0.05, false), 1, 'At the goal the tip is exactly on the Star');
  assert.equal(lock(0.70, 0.05, false), 1, 'A wobble does not shake it loose');
  for (let i = 0; i < 80; i++) lock(0.5, 0.05, false);
  assert.equal(lock(0.5, 0.05, false), 0);
  assert.equal(starLockReach(1), 1);
  assert.equal(starLockReach(0.6), 0, 'The past of the trail stays exactly as it was beaten');

  // C-infinity smooth tanh normalization calibrated to +-1.00 at +-1 range without square-wave clipping
  assert.ok(Math.abs(softNormalizeHrOffset(67, 62, 5) - 1.0) < 1e-9);
  assert.ok(Math.abs(softNormalizeHrOffset(57, 62, 5) + 1.0) < 1e-9);
  const n1 = softNormalizeHrOffset(65, 62, 5);
  const n2 = softNormalizeHrOffset(72, 62, 5);
  const n3 = softNormalizeHrOffset(95, 62, 5);
  assert.ok(n1 > 0 && n1 < n2 && n2 < n3 && n3 < 2.0, 'softNormalizeHrOffset must stay strictly monotonic without flat-top clipping');
  assert.ok(softNormalizeHrOffset(30, 62, 5) > -2.0);

  // Mathematical Demo/Tutorial HR tip equation tracks breath cleanly in coherence and drifts in decoherence
  assert.ok(Math.abs(computeDemoHeartRateBpm(0, 0.95, 4.0, 10.9) - 57) < 1e-6);
  assert.ok(Math.abs(computeDemoHeartRateBpm(Math.PI, 0.95, 4.0, 10.9) - 67) < 1e-6);
  const decTipA = computeDemoHeartRateBpm(Math.PI, 0.14, 2.0, 10.9);
  const decTipB = computeDemoHeartRateBpm(Math.PI, 0.14, 5.5, 10.9);
  assert.ok(Number.isFinite(decTipA) && Number.isFinite(decTipB) && Math.abs(decTipA - decTipB) > 0.5);

  const stageSrc = readRepoFile('components/alien/AlienTempleStage.tsx');
  assert.equal(
    stageSrc.includes('tutorialWaveform'),
    false,
    'AlienTempleStage must never overwrite historical waveformSmooth with a fake tutorialWaveform animation'
  );
  assert.match(
    stageSrc,
    /ribbonOf === 'preview'\s*\? computeDemoHeartRateBpm\([^:]*: ribbonOf === 'heart'\s*\? st\.swingBpm/,
    'Only the guide and the tuner draw the formula heart; a strap, the camera, a replay and the demo draw their own beats'
  );

  const scenes3d = readRepoFile('components/alien/horizonGlassScenes.ts');
  assert.equal(scenes3d.includes('scatterWobble'), false, '3D Horizon trail must not inject artificial sine scatter wobble');
  assert.equal(scenes3d.includes('organicBlend'), false, '3D Horizon trail must not override real HR trail with breath curve');
  assert.equal(scenes3d.includes('tipSnap'), false, '3D Horizon trail must not pin the tip onto the Star without earning it');
  assert.match(scenes3d, /computeHorizonChaseLagX\(/);
  assert.match(scenes3d, /softNormalizeHrOffset\(/);
  assert.match(scenes3d, /hrHeadX - \(1 - uc\) \* trailSpanX/);

  const renderer2d = readRepoFile('components/alien/renderers/renderChamber1Horizon.ts');
  assert.equal(renderer2d.includes('rsaRibbon'), false, '2D Horizon trail must not inject fake RSA sine waves');
  assert.match(renderer2d, /computeHorizonChaseLagX\(/);
  assert.match(renderer2d, /softNormalizeHrOffset\(/);
});
