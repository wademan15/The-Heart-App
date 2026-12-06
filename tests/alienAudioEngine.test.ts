import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ALIEN_AUDIO_MIXER_CONFIG,
  MUSICAL_ROOT_LADDER,
  alienAudioEngine,
  clampAlienAudioMixerConfig,
  detectVoiceRangePreset,
  evaluateHorizonAudioState,
  generateNormalizedNoiseSamples,
  snapToMusicalRoot,
  type AlienNoiseModel
} from '../services/alienAudioEngine.ts';
import {
  FractalMusicComposer,
  type GoldenChordVoicing
} from '../services/fractalMusicEngine.ts';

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

    assert.ok(mean < 0.01, `${color} DC bias too high: ${mean}`);
    assert.ok(maxAbs <= 0.80, `${color} peak exceeded 0.80 clipping ceiling: ${maxAbs}`);
    assert.ok(rms >= 0.10 && rms <= 0.22, `${color} RMS out of calm studio band: ${rms}`);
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
    const highBloom = composer.nextGoldenChord({
      rootHz: 128,
      voicing,
      scale: 'lydian',
      bloom: 0.9,
      coherence: 0.85
    });
    assert.ok(lowBloom.notes.some((n) => Math.abs(n.ratio - 1.0) < 1e-4), `${voicing} must include root 1:1`);
    assert.ok(lowBloom.notes.some((n) => Math.abs(n.ratio - 1.5) < 1e-4), `${voicing} must include pure 3:2 fifth`);
    assert.ok(highBloom.notes.length > lowBloom.notes.length, `${voicing} bloom must unfold additional voices`);

    if (voicing === 'golden_69') {
      assert.ok(highBloom.notes.some((n) => Math.abs(n.ratio - 5 / 3) < 1e-4), 'golden_69 must elevate non-damped 5:3 Major 6th');
    }

    // Ensure no 4/3 vs 45/32 (or <6.5% chromatic clash) within the same chord
    for (let i = 0; i < highBloom.notes.length; i++) {
      for (let j = i + 1; j < highBloom.notes.length; j++) {
        const a = highBloom.notes[i].ratio;
        const b = highBloom.notes[j].ratio;
        const rel = Math.abs(a - b) / Math.max(a, b);
        assert.ok(rel >= 0.06, `${voicing} emitted clashing ratios ${a} and ${b}`);
      }
    }
  }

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

  const seenBars = new Set<number>();
  for (let i = 0; i < 12; i++) {
    seenBars.add(composer.advanceHarmony(0.72));
  }
  assert.ok(seenBars.size >= 3, 'Harmony must evolve through multiple voice-led modal centers');
});
