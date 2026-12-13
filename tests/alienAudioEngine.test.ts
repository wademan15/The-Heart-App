import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALL_INSTRUMENT_SAMPLE_FILES,
  BUTTERWORTH_Q_DB,
  DAMPED_LOOP_Q_DB,
  DEFAULT_ALIEN_AUDIO_MIXER_CONFIG,
  EMPTY_MOD_MATRIX,
  LIVING_DRONE_META,
  MOORER_COMB_DELAYS_SEC,
  MUSICAL_ROOT_LADDER,
  NATURE_BREATH_META,
  ProceduralAmbientLoopEngine,
  WILDLIFE_SYNC_META,
  WILDLIFE_TURNAROUND_META,
  alienAudioEngine,
  applyTemperamentRatio,
  clampAlienAudioMixerConfig,
  classifyAmbientMood,
  computeBreathPhaseZone,
  computeClampedModMatrixOffsets,
  computeHadamardFdnFeedback,
  computePacerBreathPhaseRad,
  computeSuspensionFactor,
  computeWebAudioLowpassMagSq,
  detectBreathPhaseTurnaround,
  detectVoiceRangePreset,
  evaluateHorizonAudioState,
  foldHzToRange,
  generateNormalizedNoiseSamples,
  hasRecentWildlifeCollision,
  resolveInstrumentAssetUrl,
  resolveMusicalPreviewTimbre,
  selectNearestPitchZone,
  shouldFireWildlifeTurnaround,
  snapToMusicalRoot,
  type AlienNoiseModel,
  type AmbientMusicStyleId
} from '../services/alienAudioEngine.ts';
import { ALL_SOUND_MIX_PRESETS, applyPresetToConfig } from '../services/soundMixPresets.ts';
import { INSTRUMENT_ZONE_BANKS } from '../services/instrumentSampleEngine.ts';
import {
  computeTrimmedLoopBounds,
  drawFromShuffleBag,
  extractCallWindows,
  pickNextNonRepeatingOffset,
  resolveSoundscapeAssetUrl
} from '../services/natureSoundscapeEngine.ts';
import {
  FractalMusicComposer,
  GOLDEN_CHORD_VOICINGS,
  type GoldenChordVoicing
} from '../services/fractalMusicEngine.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('evaluateHorizonAudioState enforces zero held drone floor and dynamic breath air scaling', () => {
  const exhale = evaluateHorizonAudioState(0.92, true, 0.0);
  const inhale = evaluateHorizonAudioState(0.92, true, 1.0);

  assert.equal(exhale.padBreathGain, 0);
  assert.equal(exhale.binAmp, 0);
  assert.equal(inhale.padBreathGain, 0);
  assert.equal(inhale.binAmp, 0);
  assert.deepEqual(inhale.amps, [0, 0, 0, 0, 0]);
  assert.ok(inhale.noiseGain > exhale.noiseGain * 5, 'Inhale air tide must swell far above exhale rest floor');
});

test('evaluateHorizonAudioState preserves clean ignition hysteresis', () => {
  const cold = evaluateHorizonAudioState(0.75, false, 0.5);
  assert.equal(cold.ignited, false);
  assert.equal(cold.justIgnited, false);

  const ignite = evaluateHorizonAudioState(0.80, false, 0.5);
  assert.equal(ignite.ignited, true);
  assert.equal(ignite.justIgnited, true);

  const hold = evaluateHorizonAudioState(0.65, true, 0.5);
  assert.equal(hold.ignited, true);
  assert.equal(hold.justIgnited, false);

  const drop = evaluateHorizonAudioState(0.60, true, 0.5);
  assert.equal(drop.ignited, false);
});

test('alienAudioEngine mode switching notifies subscribers across chimes, air, and pulse', () => {
  const prevMode = alienAudioEngine.getMode();
  const seen: string[] = [];
  const unsub = alienAudioEngine.subscribe((_active, _vol, mode) => {
    seen.push(mode);
  });

  alienAudioEngine.setMode('air');
  alienAudioEngine.setMode('pulse');
  alienAudioEngine.setMode('chimes');
  unsub();
  alienAudioEngine.setMode(prevMode);

  assert.ok(seen.includes('air'));
  assert.ok(seen.includes('pulse'));
  assert.ok(seen.includes('chimes'));
});

test('generateNormalizedNoiseSamples eliminates DC bias and hard clipping across all 6 colored noise models', () => {
  const colors: Exclude<AlienNoiseModel, 'off'>[] = ['brown', 'pink', 'green', 'white', 'blue', 'violet'];

  for (const color of colors) {
    const samples = generateNormalizedNoiseSamples(color, 48000, 2.0, 0x1234567);
    assert.ok(samples.length === 96000, `Expected 96000 samples for ${color}`);

    let sum = 0;
    let sumSq = 0;
    let maxAbs = 0;
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i];
      assert.ok(Number.isFinite(v), `${color} sample ${i} must be finite`);
      sum += v;
      sumSq += v * v;
      const av = Math.abs(v);
      if (av > maxAbs) maxAbs = av;
    }

    const mean = Math.abs(sum / samples.length);
    const rms = Math.sqrt(sumSq / samples.length);
    const seamStep = Math.abs(samples[0] - samples[samples.length - 1]);

    assert.ok(mean < 0.01, `${color} DC bias too high: ${mean}`);
    assert.ok(maxAbs <= 0.80, `${color} peak exceeded 0.80 clipping ceiling: ${maxAbs}`);
    assert.ok(rms >= 0.10 && rms <= 0.22, `${color} RMS out of calm studio band: ${rms}`);
    assert.ok(seamStep < 0.14, `${color} loop seam discontinuity too large: ${seamStep}`);
  }
});

test('snapToMusicalRoot, voice presets, and legacy config migration enforce strict harmonic lattice alignment', () => {
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.noiseModel, 'brown');
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.goldenChord, 'golden_69');
  assert.equal(MUSICAL_ROOT_LADDER.length, 16);

  assert.equal(snapToMusicalRoot(98).pitchHz, 96);
  assert.equal(snapToMusicalRoot(137).pitchHz, 144);
  assert.equal(snapToMusicalRoot(999).pitchHz, 320);
  assert.equal(snapToMusicalRoot(10).pitchHz, 96);

  assert.equal(detectVoiceRangePreset(96), 'bass');
  assert.equal(detectVoiceRangePreset(128), 'baritone');
  assert.equal(detectVoiceRangePreset(144), 'tenor');
  assert.equal(detectVoiceRangePreset(192), 'alto');
  assert.equal(detectVoiceRangePreset(256), 'soprano');
  assert.equal(detectVoiceRangePreset(160), 'custom');

  const clamped = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    rootPitchHz: 162,
    masterVolume: -2,
    breathVolume: 5,
    noiseModel: 'green',
    goldenChord: 'golden_add9' as unknown as GoldenChordVoicing
  });
  assert.equal(clamped.rootPitchHz, 160);
  assert.equal(clamped.masterVolume, 0.05);
  assert.equal(clamped.breathVolume, 1.0);
  assert.equal(clamped.noiseModel, 'green');
  assert.equal(clamped.voiceRange, 'custom');
  assert.equal(clamped.goldenChord, 'golden_69');

  const migratedChapel = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    goldenChord: 'phi_halo' as unknown as GoldenChordVoicing
  });
  assert.equal(migratedChapel.goldenChord, 'chapel_81');

  const legacyMismatch = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    voiceRange: 'baritone',
    rootPitchHz: 110
  });
  assert.equal(legacyMismatch.rootPitchHz, 106.67);
  assert.equal(legacyMismatch.voiceRange, 'custom');

  const presetOnly = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    voiceRange: 'alto'
  });
  assert.equal(presetOnly.rootPitchHz, 192);
  assert.equal(presetOnly.voiceRange, 'alto');

  const prevCfg = alienAudioEngine.getConfig();
  const seenPitches: number[] = [];
  const unsub = alienAudioEngine.subscribeConfig((cfg) => {
    seenPitches.push(cfg.rootPitchHz);
  });
  alienAudioEngine.updateConfig({ voiceRange: 'soprano', rootPitchHz: 256 });
  unsub();
  alienAudioEngine.updateConfig(prevCfg);

  assert.ok(seenPitches.includes(256));
});

test('FractalMusicComposer enforces Merrick Interference 3:2 / 5:3 / 81-AET resonance without chromatic clashes or repeating phrases', () => {
  const chapelSpec = GOLDEN_CHORD_VOICINGS.chapel_81;
  assert.deepEqual(chapelSpec.extensions, [136 / 81, 102 / 81, 90 / 81, 2]);
  assert.equal(chapelSpec.shimmerRatio, 272 / 81);

  const composer = new FractalMusicComposer();
  const voicings: GoldenChordVoicing[] = ['open_fifth', 'golden_69', 'lydian_alien', 'chapel_81'];

  for (const voicing of voicings) {
    const lowBloom = composer.nextGoldenChord({
      rootHz: 128,
      voicing,
      scale: 'lydian',
      bloom: 0.0,
      coherence: 0.75
    });
    assert.ok(lowBloom.notes.some((n) => Math.abs(n.ratio - 1.0) < 1e-4), `${voicing} must include root 1:1`);
    assert.ok(lowBloom.notes.some((n) => Math.abs(n.ratio - 1.5) < 1e-4), `${voicing} must include pure 3:2 fifth`);

    for (let barStep = 0; barStep < 6; barStep++) {
      composer.advanceHarmony(0.75);
      const highBloom = composer.nextGoldenChord({
        rootHz: 128,
        voicing,
        scale: 'lydian',
        bloom: 0.9,
        coherence: 0.85
      });
      assert.ok(highBloom.notes.length > lowBloom.notes.length, `${voicing} bloom must unfold additional voices`);

      if (voicing === 'golden_69') {
        assert.ok(highBloom.notes.some((n) => Math.abs(n.ratio - 5 / 3) < 1e-4), 'golden_69 must elevate non-damped 5:3 Major 6th');
      }

      // Symmetric < 0.065 conflict exclusion across all emitted voices
      for (let i = 0; i < highBloom.notes.length; i++) {
        for (let j = i + 1; j < highBloom.notes.length; j++) {
          const a = highBloom.notes[i].ratio;
          const b = highBloom.notes[j].ratio;
          const rel = Math.abs(a - b) / Math.max(a, b);
          assert.ok(rel >= 0.065, `${voicing} emitted clashing ratios ${a} and ${b} (rel=${rel})`);
        }
      }
    }
  }

  // Default golden_69 at bloom = 0.68 must voice distinct harmonic bars across advanceHarmony()
  const chordSignatures = new Set<string>();
  for (let barStep = 0; barStep < 6; barStep++) {
    composer.advanceHarmony(0.72);
    const ch = composer.nextGoldenChord({
      rootHz: 128,
      voicing: 'golden_69',
      scale: 'lydian',
      bloom: 0.68,
      coherence: 0.72
    });
    assert.ok(ch.notes.some((n) => Math.abs(n.ratio - 1.0) < 1e-4), 'default golden_69 must include 1:1');
    assert.ok(ch.notes.some((n) => Math.abs(n.ratio - 1.5) < 1e-4), 'default golden_69 must include 3:2');
    assert.ok(ch.notes.some((n) => Math.abs(n.ratio - 5 / 3) < 1e-4), 'default golden_69 must include 5:3');
    chordSignatures.add(ch.notes.map((n) => n.ratio.toFixed(4)).sort().join(','));
  }
  assert.ok(chordSignatures.size >= 3, `Expected distinct harmonic bars at bloom=0.68, got ${chordSignatures.size}`);

  let prevEndHz = -1;
  const distinctEndHz = new Set<number>();
  for (let i = 0; i < 24; i++) {
    const isCrest = i % 2 === 0;
    const phrase = composer.nextTurnaroundPhrase({
      rootHz: 128,
      isCrest,
      scale: 'lydian',
      voicing: 'golden_69',
      bloom: 0.7,
      alphaT: 1.0
    });
    assert.notEqual(Math.round(phrase.endHz * 100), Math.round(prevEndHz * 100), 'Consecutive 1/f turnaround targets must not repeat');
    if (isCrest) assert.ok(phrase.endHz > phrase.startHz, 'Inhale crest phrase should glide upward');
    else assert.ok(phrase.endHz < phrase.startHz, 'Exhale trough phrase should glide downward');
    distinctEndHz.add(Math.round(phrase.endHz));
    prevEndHz = phrase.endHz;
  }
  assert.ok(distinctEndHz.size >= 4, `Expected rich non-repeating 1/f melodic variety, got ${distinctEndHz.size}`);

  // All 16 musical roots stay inside the warm 180..1050 Hz prosody band, and foldHzToRange preserves exact octaves
  for (const key of MUSICAL_ROOT_LADDER) {
    for (let k = 0; k < 4; k++) {
      const phrase = composer.nextTurnaroundPhrase({
        rootHz: key.pitchHz,
        isCrest: k % 2 === 0,
        scale: 'lydian',
        voicing: 'golden_69',
        bloom: 0.7,
        alphaT: 1.0
      });
      const motif = composer.nextAmbientMotif({
        rootHz: key.pitchHz,
        scale: 'lydian',
        voicing: 'golden_69',
        bloom: 0.7,
        coherence: 0.8,
        alphaT: 1.0
      });
      for (const hz of [phrase.startHz, phrase.endHz, phrase.harmonyHz, ...motif.notes.map((n) => n.freqHz)]) {
        assert.ok(hz >= 180 && hz <= 1050, `Root ${key.note} (${key.pitchHz} Hz) emitted out-of-band pitch ${hz}`);
      }
    }
  }

  for (const hz of [48, 96, 256, 480, 960, 1440, 1920]) {
    const folded = foldHzToRange(hz, 85, 1150);
    assert.ok(folded >= 85 && folded <= 1150, `Folded pitch ${folded} out of range`);
    const octShift = Math.log2(folded / hz);
    assert.ok(Math.abs(octShift - Math.round(octShift)) < 1e-6, `foldHzToRange distorted pitch class for ${hz} -> ${folded}`);
  }

  const seenBars = new Set<number>();
  for (let i = 0; i < 12; i++) {
    seenBars.add(composer.advanceHarmony(0.72));
  }
  assert.ok(seenBars.size >= 3, 'Harmony must evolve through multiple voice-led modal centers');
});

test('Nature & Animal CC0 recordings integrate cleanly as biofeedback options with valid MP3s, subpath URL resolution, and defaults', () => {
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.noiseModel, 'brown');
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.ambientMusicEnabled, true);
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.droneTimbre, 'off');
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.syncTimbre, 'cello_swell');
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.turnaroundTimbre, 'breath_swell');
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.heartbeatTimbre, 'off');

  for (const natureItem of NATURE_BREATH_META) {
    assert.ok(
      (natureItem.minCutoffHz ?? 0) >= 1500,
      `Nature breath bed ${natureItem.id} minCutoffHz too low (${natureItem.minCutoffHz} Hz)`
    );
  }

  const allMetas = [
    ...NATURE_BREATH_META,
    ...LIVING_DRONE_META,
    ...WILDLIFE_SYNC_META,
    ...WILDLIFE_TURNAROUND_META
  ];
  const uniqueFiles = new Set(allMetas.map((m) => m.filename));
  assert.equal(uniqueFiles.size, 33, 'Expected all 33 curated CC0/PD audio files referenced');

  const bedFiles = new Set([...NATURE_BREATH_META, ...LIVING_DRONE_META].map((m) => m.filename));

  assert.equal(
    resolveSoundscapeAssetUrl('ocean_surf.mp3', 'https://wademan15.github.io/The-Heart-App/'),
    'https://wademan15.github.io/The-Heart-App/audio/soundscapes/ocean_surf.mp3'
  );
  assert.equal(
    resolveSoundscapeAssetUrl('whale_song.mp3', 'https://wademan15.github.io/The-Heart-App'),
    'https://wademan15.github.io/The-Heart-App/audio/soundscapes/whale_song.mp3'
  );

  const licensesPath = path.join(ROOT, 'public/audio/soundscapes/LICENSES.md');
  assert.ok(fs.existsSync(licensesPath), 'Missing public/audio/soundscapes/LICENSES.md');
  const licensesMd = fs.readFileSync(licensesPath, 'utf8');

  for (const filename of uniqueFiles) {
    assert.ok(filename.endsWith('.mp3'), `Expected .mp3 filename, got ${filename}`);
    const filePath = path.join(ROOT, 'public/audio/soundscapes', filename);
    assert.ok(fs.existsSync(filePath), `Missing soundscape file ${filename}`);
    const bytes = fs.readFileSync(filePath);
    const minBytes = bedFiles.has(filename) ? 450_000 : 220_000;
    assert.ok(bytes.length >= minBytes, `Soundscape ${filename} unexpectedly small (${bytes.length} bytes < ${minBytes})`);

    const isId3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
    const isMpegSync = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
    assert.ok(isId3 || isMpegSync, `${filename} missing valid ID3/MPEG frame header`);

    assert.ok(licensesMd.includes(filename), `LICENSES.md missing ${filename}`);
    assert.ok(/CC0|Public Domain/.test(licensesMd), 'LICENSES.md must document verified CC0 / Public Domain status');
  }

  // Verify MP3 encoder priming/trailing silence stripping
  const padded = new Float32Array(44100);
  for (let i = 1323; i < 42777; i++) {
    padded[i] = Math.sin(i * 0.05) * 0.3;
  }
  const bounds = computeTrimmedLoopBounds(padded, 44100, 0.001);
  assert.ok(bounds.startSec >= 0.029 && bounds.startSec <= 0.032, `Unexpected trimmed start ${bounds.startSec}`);
  assert.ok(bounds.endSec >= 0.968 && bounds.endSec <= 0.972, `Unexpected trimmed end ${bounds.endSec}`);

  // Verify clamping accepts all biofeedback nature & wildlife options on their channels
  const bioSelected = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    noiseModel: 'ocean_surf',
    droneTimbre: 'cat_purr',
    syncTimbre: 'whale_song',
    turnaroundTimbre: 'owl_call'
  });
  assert.equal(bioSelected.noiseModel, 'ocean_surf');
  assert.equal(bioSelected.droneTimbre, 'cat_purr');
  assert.equal(bioSelected.syncTimbre, 'whale_song');
  assert.equal(bioSelected.turnaroundTimbre, 'owl_call');

  const calmSelected = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    noiseModel: 'summer_canopy',
    droneTimbre: 'summer_garden',
    syncTimbre: 'blackbird_song',
    turnaroundTimbre: 'blackbird_cue'
  });
  assert.equal(calmSelected.noiseModel, 'summer_canopy');
  assert.equal(calmSelected.droneTimbre, 'summer_garden');
  assert.equal(calmSelected.syncTimbre, 'blackbird_song');
  assert.equal(calmSelected.turnaroundTimbre, 'blackbird_cue');

  const rejected = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    noiseModel: 'invalid_track' as never,
    droneTimbre: 'invalid_drone' as never,
    syncTimbre: 'invalid_sync' as never,
    turnaroundTimbre: 'invalid_turn' as never
  });
  assert.equal(rejected.noiseModel, 'brown');
  assert.equal(rejected.droneTimbre, 'off');
  assert.equal(rejected.syncTimbre, 'cello_swell');
  assert.equal(rejected.turnaroundTimbre, 'breath_swell');
});

test('Non-repeating long-form loop offsets, shuffle bag selection, and silence-aware call segmentation eliminate repeated clips', () => {
  // 1. pickNextNonRepeatingOffset guarantees minimum jump separation across 100 draws
  let seed = 0x13572468;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let lastOffset: number | null = null;
  const maxSpan = 80 - 26;
  for (let i = 0; i < 100; i++) {
    const off = pickNextNonRepeatingOffset(0, 80, 26, lastOffset, nextRand());
    assert.ok(off >= 0 && off <= maxSpan, `Offset ${off} out of bounds [0, ${maxSpan}]`);
    if (lastOffset !== null) {
      const linearDist = Math.abs(off - lastOffset);
      const wrapDist = Math.min(linearDist, maxSpan - linearDist);
      assert.ok(wrapDist >= 10.0, `Consecutive loop offset jump too small (${wrapDist.toFixed(2)}s)`);
    }
    lastOffset = off;
  }

  // 2. drawFromShuffleBag draws every call in a 10-call pool per cycle with zero back-to-back repeats
  let bag: number[] = [];
  let prevCall = -1;
  for (let cycle = 0; cycle < 5; cycle++) {
    const seenInCycle = new Set<number>();
    for (let k = 0; k < 10; k++) {
      const res = drawFromShuffleBag(10, bag, prevCall, nextRand);
      assert.notEqual(res.idx, prevCall, `Shuffle bag repeated index ${res.idx} back-to-back`);
      assert.equal(seenInCycle.has(res.idx), false, `Shuffle bag repeated ${res.idx} within cycle ${cycle}`);
      seenInCycle.add(res.idx);
      prevCall = res.idx;
      bag = res.nextBag;
    }
    assert.equal(seenInCycle.size, 10, 'Each cycle must cover all 10 distinct calls');
  }

  // 3. extractCallWindows detects all 10 discrete calls separated by silence AND >= 8 slots on continuous chorus
  const sr = 16000;
  const totalSec = 36;
  const callsOnly = new Float32Array(sr * totalSec);
  for (let c = 0; c < 10; c++) {
    const t0 = 0.5 + c * 3.4;
    const t1 = t0 + 1.6;
    for (let s = Math.floor(t0 * sr); s < Math.floor(t1 * sr); s++) {
      callsOnly[s] = 0.25 * Math.sin((s / sr) * 800);
    }
  }
  const discreteWindows = extractCallWindows(
    { sampleRate: sr, numberOfChannels: 1, getChannelData: () => callsOnly },
    0,
    totalSec,
    3.2
  );
  assert.equal(discreteWindows.length, 10, `Expected all 10 discrete calls extracted, got ${discreteWindows.length}`);

  const continuousSec = 75;
  const continuousBuf = new Float32Array(sr * continuousSec);
  for (let s = 0; s < continuousBuf.length; s++) {
    continuousBuf[s] = 0.18 * Math.sin((s / sr) * 920);
  }
  const chorusWindows = extractCallWindows(
    { sampleRate: sr, numberOfChannels: 1, getChannelData: () => continuousBuf },
    0,
    continuousSec,
    3.2
  );
  assert.ok(chorusWindows.length >= 8, `Expected >= 8 chorus windows across 75s file, got ${chorusWindows.length}`);

  // 4. Sample-rate-invariant spectral warmth gate rejects harsh shrieks while leveling warm calls
  for (const testSr of [16000, 48000]) {
    const dur = 15;
    const mixedBuf = new Float32Array(testSr * dur);
    const bursts = [
      { start: 0.6, len: 1.5, hz: 200, amp: 0.25 },
      { start: 4.0, len: 1.5, hz: 1600, amp: 0.35 },
      { start: 7.4, len: 1.5, hz: 200, amp: 0.10 },
      { start: 10.8, len: 1.5, hz: 1600, amp: 0.35 }
    ];
    for (const b of bursts) {
      const i0 = Math.floor(b.start * testSr);
      const i1 = Math.floor((b.start + b.len) * testSr);
      for (let i = i0; i < i1; i++) {
        mixedBuf[i] = b.amp * Math.sin((2 * Math.PI * b.hz * i) / testSr);
      }
    }
    const filtered = extractCallWindows(
      { sampleRate: testSr, numberOfChannels: 1, getChannelData: () => mixedBuf },
      0,
      dur,
      4.5,
      0.24
    );
    assert.equal(filtered.length, 2, `Expected 2 warm calls retained at ${testSr} Hz, got ${filtered.length}`);
    assert.ok(filtered[0].startSec < 1.2 && filtered[1].startSec > 6.5 && filtered[1].startSec < 8.0);
    assert.ok(
      (filtered[1].gainScale ?? 0) > (filtered[0].gainScale ?? 0),
      `Expected quieter warm call boosted above louder warm call at ${testSr} Hz`
    );
  }
});

test('Wildlife turnarounds space calmly once per breath cycle, Musical Tuning Test previews synthetic chords, and activity snapshot is bounded', () => {
  assert.equal(shouldFireWildlifeTurnaround(true, 10, 0, true), true, 'Manual Test must always fire wildlife turnaround');
  assert.equal(shouldFireWildlifeTurnaround(true, 20, 0, false), false, 'Live inhale crest must skip wildlife call to avoid over-triggering');
  assert.equal(shouldFireWildlifeTurnaround(false, 12, 5, false), false, 'Live exhale turn inside 9.0s refractory window must stay silent');
  assert.equal(shouldFireWildlifeTurnaround(false, 14.2, 5, false), true, 'Live exhale turn >= 9.0s after previous call must fire calmly');
  assert.equal(hasRecentWildlifeCollision(12.0, 10.0, false), true, 'Cross-slot wildlife overlap within 3.2s must yield during live playback');
  assert.equal(hasRecentWildlifeCollision(12.0, 10.0, true), false, 'Manual audition must bypass cross-slot wildlife spacing');
  assert.equal(hasRecentWildlifeCollision(14.0, 10.0, false), false, 'Wildlife spacing >= 3.2s apart must be allowed');

  assert.equal(resolveMusicalPreviewTimbre('whale_song'), 'cello_swell');
  assert.equal(resolveMusicalPreviewTimbre('owl_hoot'), 'cello_swell');
  assert.equal(resolveMusicalPreviewTimbre('off'), 'cello_swell');
  assert.equal(resolveMusicalPreviewTimbre('quartz_bloom'), 'quartz_bloom');
  assert.equal(resolveMusicalPreviewTimbre('tibetan_triad'), 'tibetan_triad');

  const act = alienAudioEngine.getActivitySnapshot();
  assert.equal(typeof act.running, 'boolean');
  assert.ok(Number.isFinite(act.breathLevel) && act.breathLevel >= 0 && act.breathLevel <= 1);
  assert.ok(Number.isFinite(act.coherenceLevel) && act.coherenceLevel >= 0 && act.coherenceLevel <= 1);
  assert.ok(Number.isFinite(act.lastTurnaroundAtMs));
  assert.ok(Number.isFinite(act.lastSyncAtMs));
  assert.ok(Number.isFinite(act.lastHeartbeatAtMs));
});

test('Breath turnarounds lock strictly to exact crest/nadir phase crossings with zero mid-breath or hold triggers', () => {
  // 1. Pacer phase mapping onto the [0, 2*PI) breath circle
  assert.equal(computePacerBreathPhaseRad('Inhale', 0), 0);
  assert.ok(Math.abs((computePacerBreathPhaseRad('Inhale', 0.5) ?? -1) - Math.PI * 0.5) < 1e-6);
  assert.equal(computePacerBreathPhaseRad('Hold (Full)', 0.5), Math.PI);
  assert.equal(computePacerBreathPhaseRad('Exhale', 0), Math.PI);
  assert.ok(Math.abs((computePacerBreathPhaseRad('Exhale', 0.5) ?? -1) - Math.PI * 1.5) < 1e-6);
  assert.equal(computePacerBreathPhaseRad('Exhale', 1), 0);
  assert.equal(computePacerBreathPhaseRad('Hold (Empty)', 0.5), 0);
  assert.equal(computePacerBreathPhaseRad('Hold', 0.5, 0.98), Math.PI);
  assert.equal(computePacerBreathPhaseRad('Hold', 0.5, 0.30), 0);

  // 2. Simulate full 4-phase cycle (Inhale -> Hold Full -> Exhale -> Hold Empty) at 60 steps
  const phases: number[] = [];
  for (let i = 0; i <= 15; i++) phases.push(computePacerBreathPhaseRad('Inhale', i / 15) as number);
  for (let i = 0; i < 6; i++) phases.push(computePacerBreathPhaseRad('Hold (Full)', i / 6) as number);
  for (let i = 1; i <= 15; i++) phases.push(computePacerBreathPhaseRad('Exhale', i / 15) as number);
  for (let i = 0; i < 6; i++) phases.push(computePacerBreathPhaseRad('Hold (Empty)', i / 6) as number);

  const events: Array<{ idx: number; turn: 'crest' | 'nadir'; prev: number; curr: number }> = [];
  for (let i = 1; i < phases.length; i++) {
    const turn = detectBreathPhaseTurnaround(phases[i - 1], phases[i]);
    if (turn) events.push({ idx: i, turn, prev: phases[i - 1], curr: phases[i] });
  }
  assert.deepEqual(
    events.map((e) => e.turn),
    ['crest', 'nadir'],
    `Expected strictly one crest and one nadir per full cycle, got ${JSON.stringify(events)}`
  );

  // 3. Free-running continuous cosine progression matches crest at PI and nadir at wrap -> 0 only
  const continuousTurns: Array<'crest' | 'nadir'> = [];
  let prev = 0;
  for (let step = 1; step <= 100; step++) {
    const curr = ((step / 100) * Math.PI * 2) % (Math.PI * 2);
    const turn = detectBreathPhaseTurnaround(prev, curr);
    if (turn) {
      if (turn === 'crest') {
        assert.ok(prev < Math.PI && curr >= Math.PI, 'Crest must fire strictly at PI crossing');
      } else {
        assert.ok(prev > Math.PI * 1.5 && curr < Math.PI * 0.5, 'Nadir must fire strictly at 2*PI -> 0 wrap');
      }
      continuousTurns.push(turn);
    }
    prev = curr;
  }
  assert.deepEqual(continuousTurns, ['crest', 'nadir']);

  // 4. Never fire inside mid-inhale, mid-exhale, or static holds
  assert.equal(detectBreathPhaseTurnaround(0.4, 0.7), null);
  assert.equal(detectBreathPhaseTurnaround(Math.PI, Math.PI), null);
  assert.equal(detectBreathPhaseTurnaround(Math.PI, Math.PI + 0.12), null);
  assert.equal(detectBreathPhaseTurnaround(4.1, 4.4), null);
  assert.equal(detectBreathPhaseTurnaround(0, 0), null);
  assert.equal(detectBreathPhaseTurnaround(0, 0.15), null);

  // 5. Engine & stage contract guards against off-beat chimes and unprimed misfires
  const engineSrc = fs.readFileSync(path.join(ROOT, 'services/alienAudioEngine.ts'), 'utf8');
  assert.equal(
    engineSrc.includes('nextMotifAt'),
    false,
    'Unsynchronized nextMotifAt background timer must not fire Air Chime voices mid-breath'
  );
  assert.match(engineSrc, /private breathPrimed = false/);
  assert.doesNotMatch(
    engineSrc,
    /chamber === 'mind' && this\.config\.turnaroundTimbre !== 'off'/,
    'Chamber IV heartbeat must not fire Air Chime voice via turnaroundTimbre'
  );

  const stageSrc = fs.readFileSync(path.join(ROOT, 'components/alien/AlienTempleStage.tsx'), 'utf8');
  assert.match(stageSrc, /computePacerBreathPhaseRad\(/);
  assert.match(stageSrc, /alienAudioEngine\.update\(\{[\s\S]*?breathPhaseRad,/);
});

test('CC0 acoustic multi-sample instruments exist, decode cleanly via URL/pitch mapping, and are licensed', () => {
  assert.equal(ALL_INSTRUMENT_SAMPLE_FILES.length, 66);
  const instDir = path.join(ROOT, 'public/audio/instruments');
  const licenseDoc = fs.readFileSync(path.join(instDir, 'LICENSES.md'), 'utf8');

  let totalBytes = 0;
  for (const fname of ALL_INSTRUMENT_SAMPLE_FILES) {
    const fp = path.join(instDir, fname);
    assert.ok(fs.existsSync(fp), `Missing mastered CC0 instrument sample: ${fname}`);
    const stat = fs.statSync(fp);
    totalBytes += stat.size;
    assert.ok(stat.size >= 10000 && stat.size <= 300000, `${fname} size out of expected bounds: ${stat.size}`);
    const head = fs.readFileSync(fp).subarray(0, 3);
    const isId3OrSync =
      (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) ||
      (head[0] === 0xff && (head[1] & 0xe0) === 0xe0);
    assert.ok(isId3OrSync, `${fname} does not start with valid MP3 ID3/frame sync header`);
    assert.ok(licenseDoc.includes(fname), `LICENSES.md missing provenance row for ${fname}`);
  }
  assert.ok(totalBytes <= 4.5 * 1024 * 1024, `Instrument bundle exceeded 4.5 MB budget: ${totalBytes}`);

  assert.equal(
    resolveInstrumentAssetUrl('piano_c4.mp3', 'https://wademan15.github.io/The-Heart-App/'),
    'https://wademan15.github.io/The-Heart-App/audio/instruments/piano_c4.mp3'
  );

  for (const bankName of Object.keys(INSTRUMENT_ZONE_BANKS) as (keyof typeof INSTRUMENT_ZONE_BANKS)[]) {
    const zones = INSTRUMENT_ZONE_BANKS[bankName];
    for (const targetHz of [96, 128, 192, 256, 384, 512]) {
      const sel = selectNearestPitchZone(zones, targetHz);
      assert.ok(sel.playbackRate >= 0.45 && sel.playbackRate <= 2.2);
      assert.ok(Math.abs(sel.zone.rootHz * sel.playbackRate - targetHz) <= targetHz * 0.6);
    }
  }
});

test('ProceduralAmbientLoopEngine follows breath cycles across 5 styles and morphs suspended_mist <-> open_stillness', () => {
  assert.equal(computeSuspensionFactor(0.85), 0);
  assert.equal(computeSuspensionFactor(0.15), 1);
  assert.equal(classifyAmbientMood(0), 'open_stillness');
  assert.equal(classifyAmbientMood(0.45), 'settling');
  assert.equal(classifyAmbientMood(0.85), 'suspended_mist');
  assert.equal(computeBreathPhaseZone(0.1), 0);
  assert.equal(computeBreathPhaseZone(Math.PI * 0.6), 1);
  assert.equal(computeBreathPhaseZone(Math.PI * 1.1), 2);
  assert.equal(computeBreathPhaseZone(Math.PI * 1.7), 3);

  const loop = new ProceduralAmbientLoopEngine();

  // 1. Coherent (open_stillness) 4 breath cycles = 16 breath-zone steps in velvet_drift
  const sereneRoots = new Set<number>();
  const sereneNames = new Set<string>();
  const sereneMelodyFreqs: number[] = [];
  for (let s = 0; s < 16; s++) {
    const ev = loop.nextStep({
      rootHz: 128,
      coherence: 0.88,
      bloom: 0.72,
      style: 'velvet_drift',
      padLoop: 'chamber_strings',
      bassLoop: 'bowed_cello',
      melodyLoop: 'upright_piano',
      textureLoop: 'tape_echo'
    });
    assert.equal(ev.mood, 'open_stillness');
    assert.ok(ev.tapeEchoFeedback >= 0.25 && ev.tapeEchoFeedback <= 0.30);
    sereneRoots.add(Math.round(ev.chord.rootRatio * 1000));
    sereneNames.add(ev.chord.name);
    if (ev.bassFreqHz !== null) {
      assert.ok(ev.bassFreqHz >= 52 && ev.bassFreqHz <= 130, `Out-of-band bass ${ev.bassFreqHz}`);
    }
    if (ev.padFreqsHz) {
      assert.ok(ev.padFreqsHz.length >= 4, `Expected wide >=4 voice pad, got ${ev.padFreqsHz.length}`);
      assert.ok(
        ev.padFreqsHz[1] / ev.padFreqsHz[0] >= 1.45,
        `Expected open fifth bass foundation, got ${ev.padFreqsHz[0]} -> ${ev.padFreqsHz[1]}`
      );
      for (let i = 0; i < ev.padFreqsHz.length; i++) {
        const pf = ev.padFreqsHz[i];
        assert.ok(pf >= 100 && pf <= 880, `Out-of-band pad pitch ${pf}`);
        if (i > 0) {
          assert.ok(
            pf / ev.padFreqsHz[i - 1] >= 1.10,
            `Pad voicing cramped/inverted: ${ev.padFreqsHz[i - 1]} -> ${pf}`
          );
        }
      }
    }
    for (const mn of ev.melodyNotes) {
      assert.ok(mn.freqHz >= 200 && mn.freqHz <= 920, `Out-of-band melody ${mn.freqHz}`);
      sereneMelodyFreqs.push(mn.freqHz);
    }
  }
  assert.ok(sereneRoots.size >= 3, `Expected >= 3 distinct harmonic roots across 4 breath cycles, got ${sereneRoots.size}`);
  assert.ok(sereneNames.size >= 3, `Expected >= 3 distinct chord names across 4 breath cycles, got ${sereneNames.size}`);
  assert.ok(
    sereneMelodyFreqs.length >= 8 && sereneMelodyFreqs.length <= 16,
    `Expected sparse breathing phrases (8..16 notes in 16 zones), got ${sereneMelodyFreqs.length}`
  );

  // 2. Style checks: chamber_nocturne (rubato motifs), dreamy_arpeggio (4-note arps), deep_sanctuary (2-breath hold)
  loop.reset();
  const nocturneZone1 = loop.nextStep({
    rootHz: 128,
    coherence: 0.85,
    bloom: 0.72,
    style: 'chamber_nocturne',
    padLoop: 'upright_piano_chords',
    bassLoop: 'bowed_cello',
    melodyLoop: 'upright_piano',
    textureLoop: 'tape_echo',
    phaseZone: 1
  });
  assert.equal(nocturneZone1.melodyNotes.length, 3, 'chamber_nocturne Zone 1 emits 3-note rubato motif');

  loop.reset();
  const arpIn = loop.nextStep({
    rootHz: 128,
    coherence: 0.85,
    bloom: 0.72,
    style: 'dreamy_arpeggio',
    padLoop: 'chamber_strings',
    bassLoop: 'bowed_cello',
    melodyLoop: 'concert_harp',
    textureLoop: 'tape_echo',
    phaseZone: 1
  });
  assert.equal(arpIn.melodyNotes.length, 4, 'dreamy_arpeggio emits 4-note ascending arpeggio on inhale');

  loop.reset();
  const sanctuaryNames: string[] = [];
  for (let s = 0; s < 8; s++) {
    const ev = loop.nextStep({
      rootHz: 128,
      coherence: 0.88,
      bloom: 0.72,
      style: 'deep_sanctuary',
      padLoop: 'bowed_glass',
      bassLoop: 'bowed_cello',
      melodyLoop: 'concert_harp',
      textureLoop: 'shimmer_wash'
    });
    sanctuaryNames.push(ev.chord.name);
  }
  assert.equal(
    new Set(sanctuaryNames).size,
    1,
    'deep_sanctuary holds each harmonic pillar across 2 full breath cycles (8 steps)'
  );

  const allStyles: AmbientMusicStyleId[] = [
    'velvet_drift',
    'chamber_nocturne',
    'cinematic_strings',
    'dreamy_arpeggio',
    'deep_sanctuary'
  ];
  for (const style of allStyles) {
    loop.reset();
    const ev = loop.nextStep({
      rootHz: 128,
      coherence: 0.85,
      bloom: 0.7,
      style,
      padLoop: 'chamber_strings',
      bassLoop: 'bowed_cello',
      melodyLoop: 'upright_piano',
      textureLoop: 'tape_echo',
      phaseZone: 0
    });
    assert.ok(ev.padFreqsHz && ev.padFreqsHz.length >= 4);
  }

  // 3. Scattered (suspended_mist) 4 breath cycles = 16 breath-zone steps
  loop.reset();
  const mistRoots = new Set<number>();
  const mistNames: string[] = [];
  for (let s = 0; s < 16; s++) {
    const ev = loop.nextStep({
      rootHz: 128,
      coherence: 0.16,
      bloom: 0.75,
      style: 'cinematic_strings',
      padLoop: 'rhodes_cloud',
      bassLoop: 'fifth_drift',
      melodyLoop: 'vibraphone',
      textureLoop: 'warm_air'
    });
    assert.equal(ev.mood, 'suspended_mist');
    assert.ok(ev.tapeEchoFeedback >= 0.42, 'Suspended mist deepens atmospheric tape echo');
    mistRoots.add(Math.round(ev.chord.rootRatio * 1000));
    mistNames.push(ev.chord.name);
    if (ev.bassFreqHz !== null) {
      assert.ok(ev.bassFreqHz >= 52 && ev.bassFreqHz <= 130);
    }
    if (ev.padFreqsHz) {
      assert.ok(ev.padFreqsHz.length >= 4);
      for (let i = 0; i < ev.padFreqsHz.length; i++) {
        const pf = ev.padFreqsHz[i];
        assert.ok(pf >= 100 && pf <= 880);
        if (i > 0) {
          assert.ok(pf / ev.padFreqsHz[i - 1] >= 1.10);
        }
      }
    }
  }
  assert.ok(mistRoots.size >= 3, 'Expected real chord movement in suspended_mist mode');
  assert.ok(
    mistNames.some((n) => /min9|min11|9sus4|maj9/.test(n)),
    `Expected suspended minor-9/sus4 harmony, got ${mistNames.join(', ')}`
  );

  // 4. Shuffling pattern selects next progression bank
  const beforeShuffle = loop.nextStep({
    rootHz: 128,
    coherence: 0.85,
    bloom: 0.68,
    style: 'velvet_drift',
    padLoop: 'chamber_strings',
    bassLoop: 'bowed_cello',
    melodyLoop: 'upright_piano',
    textureLoop: 'tape_echo'
  });
  loop.shufflePattern();
  const afterShuffle = loop.nextStep({
    rootHz: 128,
    coherence: 0.85,
    bloom: 0.68,
    style: 'velvet_drift',
    padLoop: 'chamber_strings',
    bassLoop: 'bowed_cello',
    melodyLoop: 'upright_piano',
    textureLoop: 'tape_echo'
  });
  assert.notEqual(
    afterShuffle.chord.name,
    beforeShuffle.chord.name,
    'shufflePattern() must transition cleanly into next progression bank'
  );

  // 5. Config validation & legacy localStorage migration
  const customLoops = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    ambientMusicEnabled: false,
    ambientMusicVolume: 0.72,
    ambientMusicStyle: 'chamber_nocturne',
    ambientPadLoop: 'rhodes_cloud',
    ambientBassLoop: 'fifth_drift',
    ambientMelodyLoop: 'concert_harp',
    ambientTextureLoop: 'shimmer_wash'
  });
  assert.equal(customLoops.ambientMusicEnabled, false);
  assert.equal(customLoops.ambientMusicVolume, 0.72);
  assert.equal(customLoops.ambientMusicStyle, 'chamber_nocturne');
  assert.equal(customLoops.ambientPadLoop, 'rhodes_cloud');
  assert.equal(customLoops.ambientBassLoop, 'fifth_drift');
  assert.equal(customLoops.ambientMelodyLoop, 'concert_harp');
  assert.equal(customLoops.ambientTextureLoop, 'shimmer_wash');

  const legacyMigrated = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    ambientPadLoop: 'warm_pad' as never,
    ambientBassLoop: 'moving_bass' as never,
    ambientMelodyLoop: 'electric_piano' as never,
    ambientTextureLoop: 'cosmic_echo' as never
  });
  assert.equal(legacyMigrated.ambientPadLoop, 'velvet_pad');
  assert.equal(legacyMigrated.ambientBassLoop, 'warm_pedal');
  assert.equal(legacyMigrated.ambientMelodyLoop, 'felt_piano');
  assert.equal(legacyMigrated.ambientTextureLoop, 'tape_echo');

  const legacyMigrated2 = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    ambientBassLoop: 'sub_pulse' as never,
    ambientMelodyLoop: 'harp_arp' as never,
    ambientTextureLoop: 'vinyl_brush' as never
  });
  assert.equal(legacyMigrated2.ambientBassLoop, 'breath_pulse');
  assert.equal(legacyMigrated2.ambientMelodyLoop, 'glass_harmonics');
  assert.equal(legacyMigrated2.ambientTextureLoop, 'warm_air');

  const fallbackLoops = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    ambientMusicStyle: 'invalid_style' as never,
    ambientPadLoop: 'invalid_pad' as never,
    ambientBassLoop: 'invalid_bass' as never,
    ambientMelodyLoop: 'invalid_mel' as never,
    ambientTextureLoop: 'invalid_tex' as never
  });
  assert.equal(fallbackLoops.ambientMusicStyle, 'velvet_drift');
  assert.equal(fallbackLoops.ambientPadLoop, 'chamber_strings');
  assert.equal(fallbackLoops.ambientBassLoop, 'bowed_cello');
  assert.equal(fallbackLoops.ambientMelodyLoop, 'upright_piano');
  assert.equal(fallbackLoops.ambientTextureLoop, 'tape_echo');

  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.ambientMusicStyle, 'velvet_drift');
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.ambientPadLoop, 'chamber_strings');
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.ambientBassLoop, 'bowed_cello');
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.ambientMelodyLoop, 'upright_piano');
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.ambientTextureLoop, 'tape_echo');

  const snap = alienAudioEngine.getActivitySnapshot();
  assert.ok(['open_stillness', 'settling', 'suspended_mist'].includes(snap.ambientMood));
  assert.equal(typeof snap.ambientChordName, 'string');
  assert.ok(Number.isFinite(snap.lastMusicStepAtMs));
});

test('Temperament ratios, Hadamard FDN stability, Mod Matrix SQI/blind-trial safety, and Advanced DSP config clamping', () => {
  assert.equal(applyTemperamentRatio(1.5, 'just'), 1.5);
  assert.equal(applyTemperamentRatio(1.5, 'pythagorean'), 1.5);
  assert.ok(Math.abs(applyTemperamentRatio(1.25, 'equal') - Math.pow(2, 4 / 12)) < 1e-6);
  assert.ok(Math.abs(applyTemperamentRatio(5 / 3, 'chapel_81') - 136 / 81) < 1e-6);

  const gShort = computeHadamardFdnFeedback(0.8);
  const gLong = computeHadamardFdnFeedback(10.0);
  assert.ok(gShort >= 0.12 && gShort < gLong && gLong <= 0.90);

  const slots = [
    { source: 'coherence' as const, target: 'harmonic_bloom' as const, depth: 1 },
    { source: 'geomagnetic_kp' as const, target: 'tape_echo_send' as const, depth: 0.8 },
    { source: 'dyadic_plv' as const, target: 'binaural_shift' as const, depth: 0.6 }
  ];
  const liveMod = computeClampedModMatrixOffsets(
    slots,
    { coherence: 1.0, geomagnetic_kp: 1.0, dyadic_plv: 1.0 },
    false,
    0.95
  );
  assert.ok(liveMod.harmonic_bloom > 0 && liveMod.harmonic_bloom <= 0.45);
  assert.ok(liveMod.tape_echo_send > 0 && liveMod.tape_echo_send <= 0.45);
  assert.ok(liveMod.binaural_shift > 0 && liveMod.binaural_shift <= 0.45);

  // Silent SQI freeze (< 0.45) holds active slots untouched while zeroing inactive targets
  const frozenMod = computeClampedModMatrixOffsets(
    slots,
    { coherence: 0.0, geomagnetic_kp: 0.0, dyadic_plv: 0.0 },
    false,
    0.3,
    liveMod
  );
  assert.equal(frozenMod.harmonic_bloom, liveMod.harmonic_bloom);

  const shrunkLowSqiMod = computeClampedModMatrixOffsets(
    [
      { source: 'off', target: 'harmonic_bloom', depth: 0 },
      { source: 'geomagnetic_kp', target: 'tape_echo_send', depth: 0.8 },
      { source: 'off', target: 'binaural_shift', depth: 0 }
    ],
    { coherence: 0.0, geomagnetic_kp: 0.0, dyadic_plv: 0.0 },
    false,
    0.3,
    liveMod
  );
  assert.equal(shrunkLowSqiMod.harmonic_bloom, 0);
  assert.equal(shrunkLowSqiMod.binaural_shift, 0);
  assert.equal(shrunkLowSqiMod.tape_echo_send, liveMod.tape_echo_send);

  // Blind trial locks out all cardiac/HRV/dyadic sources and binaural shift even during low SQI
  const blindMod = computeClampedModMatrixOffsets(
    slots,
    { coherence: 1.0, geomagnetic_kp: 1.0, dyadic_plv: 1.0 },
    true,
    0.95
  );
  assert.equal(blindMod.harmonic_bloom, 0);
  assert.equal(blindMod.binaural_shift, 0);
  assert.ok(blindMod.tape_echo_send > 0);

  const blindExtendedMod = computeClampedModMatrixOffsets(
    [
      { source: 'vagal_air', target: 'filter_openness', depth: 0.9 },
      { source: 'alpha_t', target: 'warmth_drive', depth: 0.9 },
      { source: 'geomagnetic_kp', target: 'tape_echo_send', depth: 0.8 }
    ],
    { vagal_air: 1.0, alpha_t: 1.0, geomagnetic_kp: 1.0 },
    true,
    0.3,
    { ...liveMod, filter_openness: 0.3, warmth_drive: 0.25 }
  );
  assert.equal(blindExtendedMod.filter_openness, 0);
  assert.equal(blindExtendedMod.warmth_drive, 0);
  assert.equal(blindExtendedMod.tape_echo_send, liveMod.tape_echo_send);

  const advCfg = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    reverbSpace: 'stone_chapel',
    reverbPreDelayMs: 999,
    reverbDecaySec: 25,
    shimmerSend: 2.0,
    echoSyncMode: 'heart_rr',
    breathAsymmetry: 'soft_exhale',
    sessionArc: 'dissolve_20m',
    harmonicGravity: 'expressive',
    livingToneEq: 'adaptive',
    binauralMode: 'schumann_783',
    temperament: 'chapel_81',
    referencePitch: 'a432',
    spatialVectorMode: 'dyadic_converge',
    ambientPadLoop: 'muted_horn_choir',
    ambientBassLoop: 'bowed_contrabass',
    ambientMelodyLoop: 'concert_marimba',
    droneTimbre: 'warm_flute_air',
    syncTimbre: 'harp_golden_bloom',
    turnaroundTimbre: 'kalimba_drop_cue',
    noiseModel: 'kelp_surge',
    modMatrix: EMPTY_MOD_MATRIX
  });
  assert.equal(advCfg.reverbSpace, 'stone_chapel');
  assert.equal(advCfg.reverbPreDelayMs, 120);
  assert.equal(advCfg.reverbDecaySec, 10);
  assert.equal(advCfg.shimmerSend, 1);
  assert.equal(advCfg.echoSyncMode, 'heart_rr');
  assert.equal(advCfg.ambientPadLoop, 'muted_horn_choir');
  assert.equal(advCfg.ambientBassLoop, 'bowed_contrabass');
  assert.equal(advCfg.ambientMelodyLoop, 'concert_marimba');
  assert.equal(advCfg.droneTimbre, 'warm_flute_air');
  assert.equal(advCfg.syncTimbre, 'harp_golden_bloom');
  assert.equal(advCfg.turnaroundTimbre, 'kalimba_drop_cue');
  assert.equal(advCfg.noiseModel, 'kelp_surge');
});

test('Decoupled 1x1 Moorer comb lines & isolated Tape Echo remain strictly < 1.0 loop gain across all 58 presets while Blink DFS 4x4 Hadamard matrix exceeds 1.0 near 234 Hz', () => {
  // Verify why linear positive Q=0.5 dB caused +1.59 dB (1.20x) cutoff bump while passive dB Q stays <= 1.0
  let peakBuggyMag = 0;
  let peakButterMag = 0;
  let peakDampedMag = 0;
  for (let hz = 20; hz <= 23900; hz += hz < 1500 ? 10 : 50) {
    peakBuggyMag = Math.max(peakBuggyMag, Math.sqrt(computeWebAudioLowpassMagSq(hz, 4500, 0.5)));
    peakButterMag = Math.max(
      peakButterMag,
      Math.sqrt(computeWebAudioLowpassMagSq(hz, 4500, BUTTERWORTH_Q_DB))
    );
    peakDampedMag = Math.max(
      peakDampedMag,
      Math.sqrt(computeWebAudioLowpassMagSq(hz, 4500, DAMPED_LOOP_Q_DB))
    );
  }
  assert.ok(peakBuggyMag > 1.19, `Positive dB Q=0.5 should peak > 1.19, got ${peakBuggyMag}`);
  assert.ok(peakButterMag <= 1.0005, `Butterworth Q_dB must never peak above unity, got ${peakButterMag}`);
  assert.ok(peakDampedMag <= 1.0001, `Damped loop Q_dB must never peak above unity, got ${peakDampedMag}`);

  // Prove why 4x4 cross-coupled Hadamard DelayNode matrices blow up near 234 Hz under Blink's DFS 128-sample cycle back-edge delay:
  // M(w) = 0.5 * 0.91 * (L + exp(-j * 2*pi*hz * 128/48000) * U) breaks orthogonality and pushes spectral norm > 1.0.
  const hadamard4 = [
    [1, 1, 1, 1],
    [1, -1, 1, -1],
    [1, 1, -1, -1],
    [1, -1, -1, 1]
  ];
  const omega234 = (2 * Math.PI * 234 * 128) / 48000;
  const reD = Math.cos(omega234);
  const imD = -Math.sin(omega234);
  const x = [1, 1, -1, 1]; // probe vector in upper/lower split subspace
  const xNorm = Math.sqrt(4);
  const yRe = [0, 0, 0, 0];
  const yIm = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      const w = hadamard4[j][i] * 0.5 * 0.91 * x[j];
      if (j > i) {
        yRe[i] += w * reD;
        yIm[i] += w * imD;
      } else {
        yRe[i] += w;
      }
    }
  }
  const outNorm = Math.sqrt(yRe.reduce((s, r, idx) => s + r * r + yIm[idx] * yIm[idx], 0));
  assert.ok(
    outNorm / xNorm > 1.0,
    `Expected Blink DFS 128-sample split Hadamard norm > 1.0 near 234 Hz, got ${outNorm / xNorm}`
  );

  // Sweep every preset and worst-case extreme settings across all 6 Moorer comb lines & frequencies
  const extremeCfg = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    reverbDecaySec: 20,
    tapeEchoFeedback: 0.99,
    tapeToneHz: 2400
  });
  assert.equal(extremeCfg.tapeEchoFeedback, 0.52);

  for (const cfg of [
    extremeCfg,
    ...ALL_SOUND_MIX_PRESETS.map((p) => applyPresetToConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, p))
  ]) {
    const fdnCut = cfg.reverbSpace === 'stone_chapel' ? 5200 : 4500;
    const tapeGain = cfg.tapeEchoFeedback ?? 0.3;
    const tapeCut = cfg.tapeToneHz ?? 1180;

    let maxCombLoop = 0;
    let maxTapeLoop = 0;
    for (const delaySec of MOORER_COMB_DELAYS_SEC) {
      const combGain = computeHadamardFdnFeedback(cfg.reverbDecaySec ?? 5.6, delaySec);
      for (let hz = 20; hz <= 22000; hz += 60) {
        maxCombLoop = Math.max(
          maxCombLoop,
          combGain * Math.sqrt(computeWebAudioLowpassMagSq(hz, fdnCut, DAMPED_LOOP_Q_DB))
        );
      }
    }
    for (let hz = 20; hz <= 22000; hz += 60) {
      maxTapeLoop = Math.max(
        maxTapeLoop,
        tapeGain * Math.sqrt(computeWebAudioLowpassMagSq(hz, tapeCut, DAMPED_LOOP_Q_DB))
      );
    }
    assert.ok(maxCombLoop <= 0.905, `Moorer comb loop gain >= 0.905 for ${cfg.activePresetId}: ${maxCombLoop}`);
    assert.ok(maxTapeLoop <= 0.525, `Tape loop gain >= 0.525 for ${cfg.activePresetId}: ${maxTapeLoop}`);
  }
});
