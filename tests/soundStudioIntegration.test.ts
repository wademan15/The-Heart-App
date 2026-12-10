import test from 'node:test';
import assert from 'node:assert/strict';

import { audioArbiter } from '../services/audioArbiter.ts';
import {
  alienAudioEngine,
  computePacerBreathPhaseRad
} from '../services/alienAudioEngine.ts';
import { MODULE_CATALOG } from '../config/moduleCatalog.ts';
import {
  MODULE_FOCUS_LABELS,
  MODULE_SUGGESTED_PRESETS,
  createTierAAudioAdapter,
  evaluateFocusFromDiagnostics,
  getFocusDisplayLabel,
  moduleAudioFocus
} from '../services/moduleAudioFocus.ts';
import { prestimulusLabAudio } from '../services/prestimulus_labAudio.ts';
import { SOUND_MIX_PRESET_MAP } from '../services/soundMixPresets.ts';
import type { DiagnosticsMetrics } from '../types.ts';

function makeMinimalDiagnostics(overrides: Partial<DiagnosticsMetrics> = {}): DiagnosticsMetrics {
  return {
    sdnn: 52,
    rmssd: 48,
    pnn50: 22,
    stressIndex: 95,
    triangularIndex: 12,
    tinn: 210,
    hrMaxMinDiff: 14,
    lfPower: 650,
    hfPower: 720,
    vlfPower: 180,
    lfHfRatio: 0.9,
    totalPower: 1550,
    lfNorm: 47,
    hfNorm: 53,
    sd1: 34,
    sd2: 68,
    sd1Sd2Ratio: 0.5,
    dfa: { alpha1: 1.0, alpha2: 0.92, rmsf: 0.5 },
    entropy: { sampEn: 1.45, apEn: 1.25, shannonEn: 3.1, distEn: 0.64 },
    rqa: { rec: 0.35, det: 0.78, lMax: 24, lam: 0.72, tt: 4.5, entr: 2.1 },
    mse: { complexityIndex: 14.5, area: 14.5, slopes: [], scales: [] },
    pip: 0.38,
    ias: 0.42,
    pss: 0.65,
    dfaTrajectory: { history: [], trend: 'STABLE' },
    mayerLockIndex: 0.74,
    respRate: 6.0,
    mechRespRate: 6.0,
    somaticJerk: 0.12,
    somaticState: 'STILL',
    somaticIntegration: 0.85,
    cardioPulmonary: {
      cpcScore: 0.72,
      e2iRatio: 1.12,
      phaseLockIndex: 0.76,
      respiratoryModulationDepth: 0.52,
      vagalEfficiency: 0.74,
      spectralOverlap: 0.68,
      state: 'SYNCHRONIZED'
    },
    bivariateAutonomic: {
      sympatheticAxis: 0.38,
      parasympatheticAxis: 0.76,
      autonomicBalance: 0.68,
      quadrant: 'REST_DIGEST'
    },
    twa: {
      alternansVolts: 4.2,
      deltaUv: 4.2,
      alternansRatio: 1.1,
      riskLevel: 'LOW',
      lastBeats: []
    },
    heartDna: {
      conformationalCouplingIndex: 0.71,
      phiCascadeLock: 0.69,
      coherenceSignature: 0.73,
      phase: 'COUPLED'
    },
    ...overrides
  } as DiagnosticsMetrics;
}

test('audioArbiter layered coexistence, SOLO_LAB preemption, ducking min-factor, and blind-trial lock', () => {
  const stopped: string[] = [];
  const uSound = audioArbiter.register('test_soundscape', 'SOUNDSCAPE', () => stopped.push('SOUNDSCAPE'), {
    label: 'Test Soundscape'
  });
  const uBin = audioArbiter.register('test_binaural', 'BINAURAL', () => stopped.push('BINAURAL'), {
    label: 'Test Binaural',
    moduleId: 'bentov_wave'
  });
  const uProbe = audioArbiter.register('test_probe', 'PROBE', () => stopped.push('PROBE'), {
    label: 'Test Probe',
    moduleId: 'ecg'
  });
  const uDrone1 = audioArbiter.register('test_drone_1', 'DRONE', () => stopped.push('DRONE_1'), {
    label: 'Drone 1'
  });
  const uDrone2 = audioArbiter.register('test_drone_2', 'DRONE', () => stopped.push('DRONE_2'), {
    label: 'Drone 2'
  });
  const uLab = audioArbiter.register('test_lab', 'SOLO_LAB', () => stopped.push('SOLO_LAB'), {
    label: 'Solo Lab',
    moduleId: 'interoception_lab'
  });

  try {
    // 1. SOUNDSCAPE + BINAURAL + PROBE all coexist without preempting each other
    audioArbiter.claim('test_soundscape', 'SOUNDSCAPE');
    audioArbiter.claim('test_binaural', 'BINAURAL');
    audioArbiter.claim('test_probe', 'PROBE');
    const activeIds = audioArbiter.getActiveLayers().map((l) => l.id);
    assert.ok(activeIds.includes('test_soundscape'));
    assert.ok(activeIds.includes('test_binaural'));
    assert.ok(activeIds.includes('test_probe'));
    assert.equal(stopped.length, 0);

    // 2. Exclusive DRONE preempts previous DRONE while keeping SOUNDSCAPE/BINAURAL/PROBE alive
    audioArbiter.claim('test_drone_1', 'DRONE');
    audioArbiter.claim('test_drone_2', 'DRONE');
    assert.ok(stopped.includes('DRONE_1'));
    assert.ok(!stopped.includes('SOUNDSCAPE'));

    // 3. SOLO_LAB preempts BINAURAL and DRONE, while preserving persistent SOUNDSCAPE
    audioArbiter.claim('test_lab', 'SOLO_LAB');
    assert.ok(stopped.includes('BINAURAL'));
    assert.ok(stopped.includes('DRONE_2'));
    assert.ok(!stopped.includes('SOUNDSCAPE'));
    assert.ok(audioArbiter.getActiveLayers().some((l) => l.id === 'test_soundscape'));
    assert.ok(audioArbiter.getActiveLayers().some((l) => l.id === 'test_lab'));

    // 4. Cooperative ducking takes minimum factor across simultaneous duckers
    audioArbiter.setSoundscapeDuck('ducker-a', 0.25);
    audioArbiter.setSoundscapeDuck('ducker-b', 0.08);
    assert.ok(Math.abs(audioArbiter.getSoundscapeDuckFactor() - 0.08) < 1e-6);
    audioArbiter.clearSoundscapeDuck('ducker-b');
    assert.ok(Math.abs(audioArbiter.getSoundscapeDuckFactor() - 0.25) < 1e-6);
    audioArbiter.clearSoundscapeDuck('ducker-a');
    assert.equal(audioArbiter.getSoundscapeDuckFactor(), 1);

    // 5. Blind-trial lock aggregates across owners cleanly
    audioArbiter.setBlindTrialLock('lab-1', true);
    assert.equal(audioArbiter.isBlindTrialLocked(), true);
    audioArbiter.setBlindTrialLock('lab-1', false);
    assert.equal(audioArbiter.isBlindTrialLocked(), false);
  } finally {
    audioArbiter.release('test_soundscape');
    audioArbiter.release('test_lab');
    audioArbiter.clearSoundscapeDuck('ducker-a');
    audioArbiter.clearSoundscapeDuck('ducker-b');
    audioArbiter.setBlindTrialLock('lab-1', false);
    uSound();
    uBin();
    uProbe();
    uDrone1();
    uDrone2();
    uLab();
  }
});

test('computePacerBreathPhaseRad maps Standard, Caduceus, and Retention phases cleanly onto [0, 2*PI)', () => {
  const inhaleStart = computePacerBreathPhaseRad('INHALE', 0);
  const inhalePeak = computePacerBreathPhaseRad('INHALE', 1);
  const exhaleEnd = computePacerBreathPhaseRad('EXHALE', 1);
  const holdFull = computePacerBreathPhaseRad('Hold (Full)', 0.5);
  const holdEmpty = computePacerBreathPhaseRad('Hold (Empty)', 0.5);
  const chargeInMid = computePacerBreathPhaseRad('CHARGE_IN', 0.5);
  const chargeOutMid = computePacerBreathPhaseRad('CHARGE_OUT', 0.5);
  const retentionHold = computePacerBreathPhaseRad('RETENTION', 0.4);
  const recoveryInMid = computePacerBreathPhaseRad('RECOVERY_IN', 0.5);
  const recoveryHold = computePacerBreathPhaseRad('RECOVERY_HOLD', 0.5);

  assert.ok(inhaleStart !== null && Math.abs(inhaleStart - 0) < 1e-6);
  assert.ok(inhalePeak !== null && Math.abs(inhalePeak - Math.PI) < 1e-6);
  assert.ok(exhaleEnd !== null && (Math.abs(exhaleEnd) < 1e-6 || Math.abs(exhaleEnd - 2 * Math.PI) < 1e-6));
  assert.ok(holdFull !== null && Math.abs(holdFull - Math.PI) < 1e-6);
  assert.ok(holdEmpty !== null && Math.abs(holdEmpty - 0) < 1e-6);
  assert.ok(chargeInMid !== null && Math.abs(chargeInMid - Math.PI * 0.5) < 1e-6);
  assert.ok(chargeOutMid !== null && Math.abs(chargeOutMid - Math.PI * 1.5) < 1e-6);
  assert.ok(retentionHold !== null && Math.abs(retentionHold - 0) < 1e-6);
  assert.ok(recoveryInMid !== null && Math.abs(recoveryInMid - Math.PI * 0.5) < 1e-6);
  assert.ok(recoveryHold !== null && Math.abs(recoveryHold - Math.PI) < 1e-6);
});

test('moduleAudioFocus resolves biometric steering vectors and Tier-A adapters preserve Sound Studio on unmount', () => {
  const diag = makeMinimalDiagnostics();

  const autoVec = evaluateFocusFromDiagnostics(null, diag, 64);
  assert.equal(autoVec.sourceId, 'auto');
  assert.ok(autoVec.coherence >= 0 && autoVec.coherence <= 1);
  assert.ok(autoVec.alphaT >= 0.5 && autoVec.alphaT <= 1.5);
  assert.ok(autoVec.distEn >= 0 && autoVec.distEn <= 1);

  const lensVec = evaluateFocusFromDiagnostics('lens', diag, 64);
  assert.equal(lensVec.sourceId, 'lens');
  assert.ok(lensVec.pip >= 0 && lensVec.pip <= 100);

  const lorenzVec = evaluateFocusFromDiagnostics('lorenz', diag, 64);
  assert.equal(lorenzVec.sourceId, 'lorenz');
  assert.ok(lorenzVec.consonance >= 0 && lorenzVec.consonance <= 1);

  assert.equal(getFocusDisplayLabel(null, 'INTUITIVE'), 'Holistic Balance');
  assert.equal(getFocusDisplayLabel(null, 'CLASSICAL'), 'Auto (Holistic Composite)');

  // Focusing module B, then unmounting module A must NOT clear module B's focus
  const adapterA = createTierAAudioAdapter('mayer');
  const adapterB = createTierAAudioAdapter('spectral');
  adapterA.push({ coherence: 0.8 });
  moduleAudioFocus.setFocus('spectral');
  adapterA.onUnmount();
  assert.equal(moduleAudioFocus.getFocusId(), 'spectral');
  // Calling stop() on adapterA when module B is focused is also safe and guarded
  adapterA.stop();
  assert.equal(moduleAudioFocus.getFocusId(), 'spectral');
  adapterB.onUnmount();
  moduleAudioFocus.setFocus(null);
});

test('alienAudioEngine supports breathSource selection, setSessionFade, and active musical root query', () => {
  const prevCfg = alienAudioEngine.getConfig();
  try {
    alienAudioEngine.updateConfig({ breathSource: 'match_h10', rootPitchHz: 144 });
    assert.equal(alienAudioEngine.getConfig().breathSource, 'match_h10');
    assert.equal(alienAudioEngine.getActiveRootHz(), 144);

    alienAudioEngine.updateConfig({ breathSource: 'guided' });
    assert.equal(alienAudioEngine.getConfig().breathSource, 'guided');

    // Safe without an active AudioContext (browserless Node verification)
    alienAudioEngine.setSessionFade(0.5);
    alienAudioEngine.setSessionFade(1.0);
  } finally {
    alienAudioEngine.updateConfig({
      breathSource: prevCfg.breathSource,
      rootPitchHz: prevCfg.rootPitchHz
    });
  }
});

test('All 44 modules have focus labels, suggested presets, blind-trial lock, and voice pitch tracking', () => {
  const diag = makeMinimalDiagnostics();
  for (const mod of MODULE_CATALOG) {
    assert.ok(MODULE_FOCUS_LABELS[mod.id], `Missing MODULE_FOCUS_LABELS entry for ${mod.id}`);
    const pair = MODULE_SUGGESTED_PRESETS[mod.id];
    assert.ok(pair && pair.length === 2, `Missing MODULE_SUGGESTED_PRESETS pair for ${mod.id}`);
    assert.ok(SOUND_MIX_PRESET_MAP[pair[0]], `Unknown suggested preset ${pair[0]} for ${mod.id}`);
    assert.ok(SOUND_MIX_PRESET_MAP[pair[1]], `Unknown suggested preset ${pair[1]} for ${mod.id}`);

    const vec = evaluateFocusFromDiagnostics(mod.id, diag, 64);
    assert.ok(Number.isFinite(vec.coherence) && vec.coherence >= 0 && vec.coherence <= 1);
    assert.ok(Number.isFinite(vec.cardioRespPhaseLock));
    assert.ok(Number.isFinite(vec.signalQualityGate));
  }

  prestimulusLabAudio.setBlindLock(true);
  assert.equal(audioArbiter.isBlindTrialLocked(), true);
  prestimulusLabAudio.setBlindLock(false);
  assert.equal(audioArbiter.isBlindTrialLocked(), false);

  moduleAudioFocus.setDetectedVoicePitchHz(142);
  assert.equal(moduleAudioFocus.getDetectedVoicePitchHz(), 142);
  moduleAudioFocus.setDetectedVoicePitchHz(25);
  assert.equal(moduleAudioFocus.getDetectedVoicePitchHz(), 142);
  moduleAudioFocus.setDetectedVoicePitchHz(null);
  assert.equal(moduleAudioFocus.getDetectedVoicePitchHz(), null);
});
