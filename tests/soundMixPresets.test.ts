import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ALIEN_AUDIO_MIXER_CONFIG } from '../services/alienAudioEngine.ts';
import {
  ALL_SOUND_MIX_PRESETS,
  CORE_QUICK_MIX_PRESETS,
  CREATIVE_SOUND_MIX_PRESETS,
  applyPresetToConfig,
  getPresetMatchState,
  parseAndSanitizeImportedPresetsJson
} from '../services/soundMixPresets.ts';

test('Sound Mix Presets registry contains 8 core + 50 creative presets with clean naming and valid lossless clamping', () => {
  assert.equal(CORE_QUICK_MIX_PRESETS.length, 8);
  assert.equal(CREATIVE_SOUND_MIX_PRESETS.length, 50);
  assert.equal(ALL_SOUND_MIX_PRESETS.length, 58);

  const ids = new Set<string>();
  const labels = new Set<string>();
  const emojiRegex = /[\u{1F300}-\u{1FAFF}]/u;
  const bannedRegex = /Rhodes|Solfeggio|Weightless|Cosmic Jazz/i;

  for (const preset of ALL_SOUND_MIX_PRESETS) {
    assert.ok(!ids.has(preset.id), `Duplicate preset ID: ${preset.id}`);
    assert.ok(!labels.has(preset.label), `Duplicate preset label: ${preset.label}`);
    ids.add(preset.id);
    labels.add(preset.label);

    assert.equal(emojiRegex.test(`${preset.label} ${preset.subtitle}`), false, `Emoji in preset ${preset.id}`);
    assert.equal(bannedRegex.test(`${preset.label} ${preset.subtitle}`), false, `Banned reference in ${preset.id}`);

    const applied = applyPresetToConfig(DEFAULT_ALIEN_AUDIO_MIXER_CONFIG, preset);
    assert.equal(applied.activePresetId, preset.id);
    assert.equal(getPresetMatchState(applied, preset), 'exact', `Preset ${preset.id} did not match exact after apply`);

    // lockVoiceKey preserves custom user vocal pitch across preset switches
    const lockedStart = {
      ...DEFAULT_ALIEN_AUDIO_MIXER_CONFIG,
      lockVoiceKey: true,
      rootPitchHz: 192,
      voiceRange: 'alto' as const
    };
    const lockedApplied = applyPresetToConfig(lockedStart, preset);
    assert.equal(lockedApplied.rootPitchHz, 192);
    assert.equal(lockedApplied.voiceRange, 'alto');
  }
});

test('parseAndSanitizeImportedPresetsJson rejects invalid payloads and clamps out-of-range fields safely', () => {
  assert.equal(parseAndSanitizeImportedPresetsJson('').error?.length! > 0, true);
  assert.equal(parseAndSanitizeImportedPresetsJson('{bad json').error?.length! > 0, true);

  const valid = parseAndSanitizeImportedPresetsJson(
    JSON.stringify({
      schema: 'heartapp.soundmix.v1',
      presets: [
        {
          id: 'my_custom_1',
          label: 'Evening Mist',
          config: {
            masterVolume: 99,
            reverbMix: -4,
            noiseModel: 'kelp_surge',
            ambientMelodyLoop: 'concert_marimba',
            shimmerSend: 5
          }
        }
      ]
    })
  );
  assert.equal(valid.error, undefined);
  assert.equal(valid.presets.length, 1);
  assert.equal(valid.presets[0].config.masterVolume, 1);
  assert.equal(valid.presets[0].config.reverbMix, 0);
  assert.equal(valid.presets[0].config.noiseModel, 'kelp_surge');
  assert.equal(valid.presets[0].config.ambientMelodyLoop, 'concert_marimba');
  assert.equal(valid.presets[0].config.shimmerSend, 1);
});
