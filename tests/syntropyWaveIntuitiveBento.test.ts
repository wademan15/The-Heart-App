import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSyntropyWaveIntuitiveCoaching,
  computeSyntropyWaveIntuitiveSummary
} from '../components/modules/syntropy_wave/syntropyWaveIntuitiveCanvas.ts';
import type { SyntropySignalState } from '../services/syntropy_waveDsp.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BENTO_PATH = path.resolve(__dirname, '../components/modules/syntropy_wave/SyntropyWaveIntuitiveBento.tsx');

const baseSig: SyntropySignalState = {
  effectiveArtifactRate: 0,
  artifactPct: 0,
  signalNoisy: false,
  dfaArtifactCaution: false,
  isSignalFresh: true,
  effectiveConnected: true,
  isHardwareLive: true,
  warmupStage: 'FULL_HORIZON',
  warmupPct: 100,
  coreWarmupPct: 100,
  coreReady: true,
  alpha2Ready: true
};

test('computeSyntropyWaveIntuitiveSummary maps net -100..+100 balance and gates warmup', () => {
  const flow = computeSyntropyWaveIntuitiveSummary({
    signalState: baseSig,
    regime: 'SYNTROPIC_ATTRACTOR',
    syn: 82,
    net: 50,
    porta: 54,
    guzik: 52,
    breathHeartDirection: 'BREATH_TO_HEART',
    isDerivedRr: false
  });
  assert.equal(flow.organizedFlowPct, 82);
  assert.equal(flow.balancePositionPct, 75);
  assert.equal(flow.regimeBadge, 'Sweet-Spot Flow');
  assert.equal(flow.breathLeadLabel, 'Breathing Guides Heart');

  const warmup = computeSyntropyWaveIntuitiveSummary({
    signalState: { ...baseSig, coreReady: false, coreWarmupPct: 35 },
    regime: 'CALIBRATING',
    syn: 82,
    net: 0,
    porta: 50,
    guzik: 50,
    isDerivedRr: false
  });
  assert.equal(warmup.organizedFlowPct, null);
  assert.equal(warmup.balancePositionPct, 50);

  const coaching = buildSyntropyWaveIntuitiveCoaching({
    summary: flow,
    signalState: baseSig,
    beatCount: 400,
    coreMinBeats: 16,
    isDerivedRr: false,
    isStill: false,
    pacerRunning: false
  });
  assert.doesNotMatch(coaching.text, /\b(IAAFT|SampEn|DFA|Porta|Guzik)\b/);
});

test('SyntropyWaveIntuitiveBento excludes IAAFT, bits, arrows, and raw JSON clutter', () => {
  const src = fs.readFileSync(BENTO_PATH, 'utf8');
  assert.doesNotMatch(src, /\b(IAAFT|SampEn|FileJson)\b|->/);
  assert.ok(src.includes('<IntuitiveCommandBar'));
});
