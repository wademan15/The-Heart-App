import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALIEN_ANIMAL_SOUNDS,
  ALIEN_NATURE_SOUNDS,
  DEFAULT_ALIEN_AUDIO_MIXER_CONFIG,
  MUSICAL_ROOT_LADDER,
  alienAudioEngine,
  clampAlienAudioMixerConfig,
  detectVoiceRangePreset,
  evaluateHorizonAudioState,
  foldHzToRange,
  generateNormalizedNoiseSamples,
  snapToMusicalRoot,
  type AlienNoiseModel
} from '../services/alienAudioEngine.ts';
import {
  computeTrimmedLoopBounds,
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

test('Nature & Animal CC0 soundscapes have valid MP3 assets, verified licenses, clean loop trimming, and config defaults', () => {
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.natureSound, 'off');
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.animalSound, 'off');
  assert.equal(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG.natureBreathSync, false);

  const natureTracks = ALIEN_NATURE_SOUNDS.filter((n) => n.id !== 'off');
  const animalTracks = ALIEN_ANIMAL_SOUNDS.filter((a) => a.id !== 'off');
  assert.equal(natureTracks.length, 6);
  assert.equal(animalTracks.length, 7);

  const licensesPath = path.join(ROOT, 'public/audio/soundscapes/LICENSES.md');
  assert.ok(fs.existsSync(licensesPath), 'Missing public/audio/soundscapes/LICENSES.md');
  const licensesMd = fs.readFileSync(licensesPath, 'utf8');

  for (const track of [...natureTracks, ...animalTracks]) {
    assert.ok(track.filename.endsWith('.mp3'), `Expected .mp3 filename for ${track.id}`);
    assert.ok(
      resolveSoundscapeAssetUrl(track.filename).endsWith(`/audio/soundscapes/${track.filename}`),
      `Unexpected resolved asset URL for ${track.id}`
    );

    const filePath = path.join(ROOT, 'public/audio/soundscapes', track.filename);
    assert.ok(fs.existsSync(filePath), `Missing soundscape file ${track.filename}`);
    const bytes = fs.readFileSync(filePath);
    assert.ok(bytes.length > 20_000, `Soundscape ${track.filename} unexpectedly small (${bytes.length} bytes)`);

    const isId3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
    const isMpegSync = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
    assert.ok(isId3 || isMpegSync, `${track.filename} missing valid ID3/MPEG frame header`);

    assert.ok(licensesMd.includes(track.filename), `LICENSES.md missing ${track.filename}`);
    assert.ok(
      /CC0|Public Domain/.test(licensesMd),
      `LICENSES.md must document verified CC0 / Public Domain status`
    );
  }

  // Verify MP3 encoder priming/trailing silence stripping
  const padded = new Float32Array(44100);
  for (let i = 1323; i < 42777; i++) {
    padded[i] = Math.sin(i * 0.05) * 0.3;
  }
  const bounds = computeTrimmedLoopBounds(padded, 44100, 0.001);
  assert.ok(bounds.startSec >= 0.029 && bounds.startSec <= 0.032, `Unexpected trimmed start ${bounds.startSec}`);
  assert.ok(bounds.endSec >= 0.968 && bounds.endSec <= 0.972, `Unexpected trimmed end ${bounds.endSec}`);

  // Verify clamping & defaults for new Nature & Animal fields
  const clamped = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    natureSound: 'ocean_surf',
    natureVolume: 3,
    natureBreathSync: true,
    animalSound: 'whale_song',
    animalVolume: -1
  });
  assert.equal(clamped.natureSound, 'ocean_surf');
  assert.equal(clamped.natureVolume, 1.0);
  assert.equal(clamped.natureBreathSync, true);
  assert.equal(clamped.animalSound, 'whale_song');
  assert.equal(clamped.animalVolume, 0.0);

  const rejected = clampAlienAudioMixerConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, {
    natureSound: 'invalid_track' as never,
    animalSound: 'invalid_animal' as never
  });
  assert.equal(rejected.natureSound, 'off');
  assert.equal(rejected.animalSound, 'off');
});
