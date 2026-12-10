/**
 * Unified Sound Studio Biometric Focus & Steering Registry
 *
 * Bridges all 24 continuous biofeedback modules (Holistic Console + 23 Tier-A instruments)
 * into `alienAudioEngine` so every instrument steers the same velvet hall soundscape,
 * CC0 acoustic instrumentation, and nature breath beds without spawning harsh raw sine drones.
 *
 * Guarantees:
 * - Tab switching or minimizing a module never interrupts active Sound Studio playback.
 * - While a module is mounted, its live local DSP telemetry steers the soundscape directly;
 *   when hidden/unmounted, global Web Worker `DiagnosticsMetrics` maintains seamless steering.
 */

import { MODULE_MAP } from '../config/moduleCatalog.ts';
import { alienAudioEngine } from './alienAudioEngine.ts';
import { audioArbiter } from './audioArbiter.ts';
import { computeDistributionAudioParams } from './distributionDsp.ts';
import { computeLensAudioParams } from './lensDsp.ts';
import { mapLorenzAudioParams } from './lorenzDsp.ts';
import type { DiagnosticsMetrics } from '../types.ts';

export interface SoundStudioSteeringVector {
  sourceId: string;
  sourceLabel: { intuitive: string; empirical: string };
  summaryText: string;
  coherence: number;  // 0..1 -> harmonic openness vs suspended mist
  mayerLock: number;  // 0..1 -> sync chime hysteresis & drone swell
  alphaT: number;     // 0.5..1.5 -> fractal motif character
  distEn: number;     // 0..1 -> harmonic richness
  pip: number;        // 0..100 -> fragmentation / tension factor
  stillness: number;  // 0..1 -> reverb / soft dynamics
  consonance: number; // 0..1 -> harmonic lock
}

interface PushedModulation {
  coherence?: number;
  mayerLock?: number;
  alphaT?: number;
  distEn?: number;
  pip?: number;
  stillness?: number;
  consonance?: number;
  summaryText?: string;
  updatedAtMs: number;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const MODULE_FOCUS_LABELS: Record<string, { intuitive: string; empirical: string }> = {
  auto: { intuitive: 'Holistic Balance', empirical: 'Auto (Holistic Composite)' },
  holistic_dashboard: { intuitive: 'Holistic Balance', empirical: 'Holistic Biofeedback Console' },
  vagal_dynamics: { intuitive: 'Vagal Calm', empirical: 'Vagal Brake & PRSA' },
  polyvagal: { intuitive: 'Safety & Calm', empirical: 'Autonomic Polyvagal Compass' },
  poincare: { intuitive: 'Beat Scatter', empirical: 'Poincare SD1 / SD2' },
  lens: { intuitive: 'Rhythm Smoothness', empirical: 'Costa HRF Lens' },
  hysteresis: { intuitive: 'Recovery Flow', empirical: 'Autonomic Recovery Hysteresis' },
  vagal_age: { intuitive: 'Vagal Reserve', empirical: 'Vagal Age & Norms' },
  neuro: { intuitive: 'Focus Reserve', empirical: 'Neuro-Cardiac Capacitance' },
  mayer: { intuitive: '0.1 Hz Calm Wave', empirical: '0.1 Hz Mayer Baroreflex' },
  resonance: { intuitive: 'Breath Resonance', empirical: 'Resonance Frequency Sweeper' },
  spectral: { intuitive: 'Frequency Focus', empirical: 'Spectral HRV Coherence' },
  cardiopulmonary: { intuitive: 'Heart-Breath Lock', empirical: 'Cardiopulmonary Coupling' },
  alternans: { intuitive: 'Beat Steadiness', empirical: 'T-Wave Alternans (TWA)' },
  carrier: { intuitive: 'Live Chest Breath', empirical: 'ECG AM Carrier & EDR' },
  strata: { intuitive: 'Multi-Scale Rhythm', empirical: 'Wavelet Chrono-Strata' },
  resilience: { intuitive: 'Heart Adaptability', empirical: 'Multiscale Entropy & DDFA' },
  lorenz: { intuitive: '3D Rhythm Orbit', empirical: 'Takens Phase-Space Attractor' },
  recurrence: { intuitive: 'Pattern Echoes', empirical: 'Recurrence Quantification (RQA)' },
  distribution: { intuitive: 'Calm Spread', empirical: 'RR Distribution & Baevsky' },
  syntropy_wave: { intuitive: 'Natural Order', empirical: 'Syntropy & Negentropy Wave' },
  zeropoint: { intuitive: 'Resting Stillness', empirical: 'Diastolic Zero-Point' },
  heart_dna: { intuitive: 'Harmonic Braid', empirical: 'Heart-DNA Phi Coupler' },
  coherence_memory: { intuitive: 'Personal Baseline', empirical: 'Coherence Memory' },
  diagnostics: { intuitive: 'Signal Clarity', empirical: 'Master DSP Diagnostics' }
};

export function getFocusDisplayLabel(
  focusId: string | null,
  lens: 'INTUITIVE' | 'CLASSICAL' = 'INTUITIVE'
): string {
  const key = focusId || 'auto';
  const entry = MODULE_FOCUS_LABELS[key];
  if (entry) {
    return lens === 'INTUITIVE' ? entry.intuitive : entry.empirical;
  }
  const meta = MODULE_MAP[key];
  return meta?.shortTitle || 'Holistic Balance';
}

/**
 * Computes a normalized Sound Studio steering vector from global `DiagnosticsMetrics`
 * for any module ID (or `'auto'` holistic mode). Pure & side-effect free.
 */
export function evaluateFocusFromDiagnostics(
  focusId: string | null,
  d: DiagnosticsMetrics,
  bpm = 0
): SoundStudioSteeringVector {
  const id = focusId || 'auto';
  const sourceLabel = MODULE_FOCUS_LABELS[id] ?? {
    intuitive: MODULE_MAP[id]?.shortTitle || 'Holistic Balance',
    empirical: MODULE_MAP[id]?.title || 'Holistic Composite'
  };

  const baseCoh = clamp((d.coherence60s ?? d.coherenceScore ?? 55) / 100, 0, 1);
  const baseMayer = clamp((d.mayerPurity ?? d.lissajousLock ?? d.coherenceScore ?? 50) / 100, 0, 1);
  const baseAlpha = clamp(d.ddfa?.alphaT ?? d.alpha1 ?? 1.0, 0.5, 1.5);
  const baseDistEn = clamp(d.distEntropy?.distEn ?? 0.65, 0, 1);
  const basePip = clamp(d.costaHrf?.pip ?? 32, 0, 100);
  const baseStillness = clamp(
    d.accTotalPower > 0 ? 1 - clamp(d.accTotalPower / 25, 0, 0.85) : 0.78,
    0.15,
    1
  );

  let coherence = baseCoh;
  let mayerLock = baseMayer;
  let alphaT = baseAlpha;
  let distEn = baseDistEn;
  let pip = basePip;
  let stillness = baseStillness;
  let consonance = clamp((d.harmonicConsonance ?? baseCoh * 100) / 100, 0, 1);
  let summaryText = `${Math.round(coherence * 100)}% Sync`;

  switch (id) {
    case 'mayer': {
      mayerLock = clamp((d.mayerPurity ?? d.coherenceScore ?? 50) / 100, 0, 1);
      coherence = clamp(0.65 * mayerLock + 0.35 * baseCoh, 0, 1);
      summaryText = `Mayer Lock ${Math.round(mayerLock * 100)}%`;
      break;
    }
    case 'resonance': {
      mayerLock = clamp((d.mayerPurity ?? d.lissajousLock ?? d.coherenceScore ?? 50) / 100, 0, 1);
      coherence = clamp(Math.max(mayerLock, baseCoh), 0, 1);
      summaryText = `Resonance ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'spectral': {
      const peakCoh = clamp((d.coherenceScore ?? 50) / 100, 0, 1);
      coherence = peakCoh;
      mayerLock = clamp(Math.max(peakCoh * 0.92, baseMayer), 0, 1);
      summaryText = `Spectral Coherence ${Math.round(peakCoh * 100)}%`;
      break;
    }
    case 'cardiopulmonary': {
      const cpc = clamp(
        ((d.cardioPulmonary?.phaseLockIndex !== undefined
          ? d.cardioPulmonary.phaseLockIndex * 100
          : undefined) ?? d.cpcCoherence ?? d.lissajousLock ?? baseCoh * 100) / 100,
        0,
        1
      );
      coherence = cpc;
      mayerLock = cpc;
      summaryText = `Cardiopulmonary Lock ${Math.round(cpc * 100)}%`;
      break;
    }
    case 'vagal_dynamics': {
      const rmssd = d.rmssd30s ?? d.rmssd ?? 35;
      const vagalNorm = clamp((rmssd - 10) / 65, 0, 1);
      const prsaBonus = d.shortTermPrsa?.ready ? clamp(d.shortTermPrsa.dcMs / 18, 0, 1) : vagalNorm;
      coherence = clamp(0.55 * vagalNorm + 0.45 * prsaBonus, 0, 1);
      stillness = clamp(0.5 * baseStillness + 0.5 * coherence, 0, 1);
      summaryText = `Vagal Brake ${Math.round(rmssd)} ms`;
      break;
    }
    case 'polyvagal': {
      const ventral = clamp(
        (d.bivariateAutonomic?.ready
          ? d.bivariateAutonomic.parasympatheticAxis
          : d.coherenceScore ?? 55) / 100,
        0,
        1
      );
      const csi = clamp(d.csi ?? 2.0, 0.5, 6);
      const sympTension = clamp((csi - 1.5) / 3.5, 0, 1);
      coherence = clamp(0.65 * ventral + 0.35 * (1 - sympTension), 0, 1);
      pip = clamp(sympTension * 80, 5, 90);
      summaryText = `Ventral Tone ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'poincare': {
      const sd1Norm = clamp((d.sd1 ?? 28) / 55, 0, 1);
      const ratio = clamp(d.sd1Sd2Ratio ?? 0.5, 0.1, 1.2);
      coherence = clamp(0.6 * sd1Norm + 0.4 * clamp(ratio / 0.8, 0, 1), 0, 1);
      consonance = coherence;
      summaryText = `SD1 ${Math.round(d.sd1 ?? 0)} ms`;
      break;
    }
    case 'lens': {
      const ready = Boolean(d.costaHrf?.ready || bpm > 0);
      const lensP = computeLensAudioParams(d.costaHrf?.pas ?? d.pas ?? 18, d.costaHrf?.pip ?? 32, ready);
      coherence = clamp(lensP.fluency, 0, 1);
      pip = clamp(d.costaHrf?.pip ?? (1 - lensP.fluency) * 75, 0, 100);
      summaryText = `Fluency ${Math.round(coherence * 100)}%`;
      break;
    }
    case 'hysteresis': {
      const elast = clamp((d.recoveryElasticity ?? baseCoh * 100) / 100, 0, 1);
      coherence = elast;
      mayerLock = clamp(0.6 * elast + 0.4 * baseMayer, 0, 1);
      summaryText = `Recovery Elasticity ${Math.round(elast * 100)}%`;
      break;
    }
    case 'vagal_age': {
      const rmssdNorm = clamp(((d.rmssd ?? 38) - 12) / 60, 0, 1);
      coherence = clamp(0.6 * rmssdNorm + 0.4 * baseCoh, 0, 1);
      stillness = clamp(0.6 + 0.4 * rmssdNorm, 0, 1);
      summaryText = `Vagal Age ${Math.round(d.vagalPhysioAge ?? 30)} yrs`;
      break;
    }
    case 'neuro': {
      const flow = clamp(d.cognitive?.flowCoherence ?? baseCoh, 0, 1);
      const cap = clamp((d.cognitive?.capacitance ?? 65) / 100, 0, 1);
      coherence = clamp(0.6 * flow + 0.4 * cap, 0, 1);
      pip = clamp((1 - flow) * 65, 5, 85);
      summaryText = `Focus Reserve ${Math.round(cap * 100)}%`;
      break;
    }
    case 'alternans': {
      const twaMv = d.twa?.deltaUv ?? d.twa?.alternansVolts ?? 18;
      const steady = clamp(1 - twaMv / 65, 0.15, 1);
      coherence = steady;
      consonance = steady;
      pip = clamp((1 - steady) * 70, 0, 80);
      summaryText = `TWA Steadiness ${Math.round(steady * 100)}%`;
      break;
    }
    case 'carrier': {
      const integ = clamp((d.carrierIntegrity ?? 75) / 100, 0, 1);
      coherence = clamp(0.55 * integ + 0.45 * baseCoh, 0, 1);
      mayerLock = coherence;
      summaryText = `Carrier Integrity ${Math.round(integ * 100)}%`;
      break;
    }
    case 'strata': {
      const pvc = clamp(d.wavelet?.pvcIndex ?? 0.05, 0, 1);
      coherence = clamp((1 - pvc) * 0.5 + baseCoh * 0.5, 0, 1);
      summaryText = `Wavelet Clean ${Math.round((1 - pvc) * 100)}%`;
      break;
    }
    case 'resilience': {
      const alphaDist = Math.abs(baseAlpha - 1.0);
      const alphaFit = clamp(1 - alphaDist / 0.55, 0.1, 1);
      coherence = clamp(0.55 * alphaFit + 0.45 * baseDistEn, 0, 1);
      summaryText = `DDFA aT ${baseAlpha.toFixed(2)} · DistEn ${baseDistEn.toFixed(2)}`;
      break;
    }
    case 'lorenz': {
      const lor = mapLorenzAudioParams({
        d2: d.lorenzDimension ?? 1.6,
        predictability: clamp((d.lorenzDensity ?? 60) / 100, 0, 1),
        netInfoFlow: d.takensInfoFlow?.netInfoFlow ?? 0,
        state: 'ORBIT',
        ready: bpm > 0,
        sqiGated: (d.signalQualityIndex ?? 100) < 60
      });
      coherence = clamp(lor.convergence, 0, 1);
      consonance = clamp(lor.warmth, 0, 1);
      pip = clamp(lor.detuneHz * 35, 5, 85);
      summaryText = `Attractor D2 ${(d.lorenzDimension ?? 0).toFixed(2)}`;
      break;
    }
    case 'recurrence': {
      const det = clamp(d.rqa?.det !== undefined ? d.rqa.det / 100 : baseCoh, 0, 1);
      const lam = clamp(d.rqa?.lam !== undefined ? d.rqa.lam / 100 : baseStillness, 0, 1);
      coherence = det;
      stillness = lam;
      summaryText = `RQA DET ${Math.round(det * 100)}%`;
      break;
    }
    case 'distribution': {
      const distP = computeDistributionAudioParams(
        d.stressIndex ?? 90,
        d.tinn ?? 180,
        bpm > 0
      );
      coherence = clamp(distP.openness, 0, 1);
      pip = clamp((1 - distP.openness) * 75, 5, 85);
      summaryText = `Baevsky SI ${Math.round(d.stressIndex ?? 0)}`;
      break;
    }
    case 'syntropy_wave': {
      const syn = clamp((d.syntropy?.syntropyIndex ?? baseCoh * 100) / 100, 0, 1);
      coherence = syn;
      mayerLock = clamp(0.7 * syn + 0.3 * baseMayer, 0, 1);
      summaryText = `Syntropy ${Math.round(syn * 100)}%`;
      break;
    }
    case 'zeropoint': {
      const zp = clamp((d.zpScore ?? 65) / 100, 0, 1);
      stillness = zp;
      coherence = clamp(0.65 * zp + 0.35 * baseCoh, 0, 1);
      mayerLock = coherence;
      summaryText = `Zero-Point ${Math.round(zp * 100)}%`;
      break;
    }
    case 'heart_dna': {
      const hd = clamp((d.heartDna?.conformationalCouplingIndex ?? baseCoh * 100) / 100, 0, 1);
      const phi = clamp((d.heartDna?.phiCascadeLock ?? baseMayer * 100) / 100, 0, 1);
      coherence = hd;
      mayerLock = phi;
      consonance = phi;
      summaryText = `Phi Braid ${Math.round(phi * 100)}%`;
      break;
    }
    case 'coherence_memory': {
      coherence = baseCoh;
      mayerLock = baseMayer;
      summaryText = `Baseline Sync ${Math.round(baseCoh * 100)}%`;
      break;
    }
    case 'diagnostics': {
      const sqi = clamp((d.signalQualityIndex ?? 85) / 100, 0, 1);
      coherence = clamp(0.5 * sqi + 0.5 * baseCoh, 0, 1);
      summaryText = `SQI ${Math.round(sqi * 100)}% · Sync ${Math.round(baseCoh * 100)}%`;
      break;
    }
    default: {
      // Holistic / Auto composite blend
      coherence = clamp(0.55 * baseCoh + 0.45 * baseMayer, 0, 1);
      mayerLock = baseMayer;
      summaryText = `Sync ${Math.round(coherence * 100)}%`;
      break;
    }
  }

  return {
    sourceId: id,
    sourceLabel,
    summaryText,
    coherence,
    mayerLock,
    alphaT,
    distEn,
    pip,
    stillness,
    consonance
  };
}

class ModuleAudioFocusService {
  private focusId: string | null = null;
  private listeners = new Set<(focusId: string | null) => void>();
  private modulations = new Map<string, PushedModulation>();

  getFocusId(): string | null {
    return this.focusId;
  }

  getFocusLabel(lens: 'INTUITIVE' | 'CLASSICAL' = 'INTUITIVE'): string {
    return getFocusDisplayLabel(this.focusId, lens);
  }

  setFocus(moduleId: string | null): void {
    const normalized = moduleId && moduleId !== 'auto' ? moduleId : null;
    if (this.focusId === normalized) return;
    this.focusId = normalized;
    this.listeners.forEach((fn) => fn(this.focusId));
  }

  subscribe(listener: (focusId: string | null) => void): () => void {
    this.listeners.add(listener);
    listener(this.focusId);
    return () => {
      this.listeners.delete(listener);
    };
  }

  pushModuleModulation(
    moduleId: string,
    partial: Omit<PushedModulation, 'updatedAtMs'>
  ): void {
    this.modulations.set(moduleId, {
      ...partial,
      updatedAtMs: Date.now()
    });
  }

  clearMountedTelemetry(moduleId: string): void {
    this.modulations.delete(moduleId);
  }

  resolveCurrentVector(diagnostics: DiagnosticsMetrics, bpm = 0): SoundStudioSteeringVector {
    const base = evaluateFocusFromDiagnostics(this.focusId, diagnostics, bpm);
    const activeKey = this.focusId || 'holistic_dashboard';
    const pushed = this.modulations.get(activeKey);
    if (!pushed || Date.now() - pushed.updatedAtMs > 4500) {
      return base;
    }
    return {
      ...base,
      coherence: pushed.coherence !== undefined ? clamp(pushed.coherence, 0, 1) : base.coherence,
      mayerLock: pushed.mayerLock !== undefined ? clamp(pushed.mayerLock, 0, 1) : base.mayerLock,
      alphaT: pushed.alphaT !== undefined ? clamp(pushed.alphaT, 0.5, 1.5) : base.alphaT,
      distEn: pushed.distEn !== undefined ? clamp(pushed.distEn, 0, 1) : base.distEn,
      pip: pushed.pip !== undefined ? clamp(pushed.pip, 0, 100) : base.pip,
      stillness: pushed.stillness !== undefined ? clamp(pushed.stillness, 0, 1) : base.stillness,
      consonance: pushed.consonance !== undefined ? clamp(pushed.consonance, 0, 1) : base.consonance,
      summaryText: pushed.summaryText || base.summaryText
    };
  }
}

export const moduleAudioFocus = new ModuleAudioFocusService();

export interface TierAAudioAdapter {
  isActive: () => boolean;
  subscribe: (listener: (active: boolean) => void) => () => void;
  start: () => boolean;
  stop: () => void;
  onUnmount: () => void;
  pauseForVisibility: () => void;
  push: (partial: Omit<PushedModulation, 'updatedAtMs'>) => void;
}

/**
 * Creates a standard steering adapter for any Tier-A biofeedback module.
 * - Clicking Audio on the card toggles Sound Studio focused on this module.
 * - Switching suite tabs (`onUnmount` / `pauseForVisibility`) preserves Sound Studio playback
 *   and hands steering seamlessly to global worker `DiagnosticsMetrics`.
 */
export function createTierAAudioAdapter(moduleId: string): TierAAudioAdapter {
  const listeners = new Set<(active: boolean) => void>();

  const isFocusedAndPlaying = () =>
    alienAudioEngine.isActive() && moduleAudioFocus.getFocusId() === moduleId;

  let prevActive = isFocusedAndPlaying();
  const notifyIfChanged = () => {
    const next = isFocusedAndPlaying();
    if (next !== prevActive) {
      prevActive = next;
      listeners.forEach((fn) => fn(next));
    }
  };

  alienAudioEngine.subscribeConfig(() => notifyIfChanged());
  moduleAudioFocus.subscribe(() => notifyIfChanged());

  return {
    isActive: isFocusedAndPlaying,
    subscribe(listener) {
      listeners.add(listener);
      listener(isFocusedAndPlaying());
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      if (audioArbiter.isMuted()) return false;
      moduleAudioFocus.setFocus(moduleId);
      const ok = alienAudioEngine.start('horizon');
      notifyIfChanged();
      return ok;
    },
    stop() {
      if (!isFocusedAndPlaying()) return;
      moduleAudioFocus.setFocus(null);
      if (alienAudioEngine.isActive()) {
        alienAudioEngine.stop();
      }
      notifyIfChanged();
    },
    onUnmount() {
      moduleAudioFocus.clearMountedTelemetry(moduleId);
    },
    pauseForVisibility() {
      // Sound Studio persists cleanly across suite tab switches; only clear stale local ref
      moduleAudioFocus.clearMountedTelemetry(moduleId);
    },
    push(partial) {
      moduleAudioFocus.pushModuleModulation(moduleId, partial);
    }
  };
}
