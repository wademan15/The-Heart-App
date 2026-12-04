/**
 * Opt-In Native Biophysical Field Audio Engine for the Syntropy Wave Module.
 *
 * Hygiene guarantees (Mayer Gold Standard):
 * - Strictly OFF by default on mount; never auto-starts.
 * - Registers with the shared AudioArbiter under the 'DRONE' exclusive group.
 * - Respects audioArbiter.isMuted() unconditionally without UI state desync.
 * - Syncs sensoryCueEngine.masterVolume continuously.
 * - Suspends the idle AudioContext cleanly after fade-out on stop, hide, or power-off.
 *
 * Acoustic mapping:
 * - Warm grounding root drone at 174 Hz (sine).
 * - Consonant perfect fifth (261 Hz) and gentle golden-ratio shimmer (~281.5 Hz)
 *   bloom smoothly through a warm low-pass filter as converging syntropy rises.
 * - Optional breath-envelope swell follows the unified central Breath Pacer.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';

const AUDIO_ID = 'syntropy-wave-audio';
const BASE_HZ = 174;
const PHI = 1.61803398875;

class SyntropyWaveAudio {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private phiOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private phiGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private teardownTimer: number | null = null;
  private active = false;
  private lastBreathVol: number | null = null;
  private lastBreathVolAtMs = 0;
  private emaOrder = 0.35;
  private emaPrimed = false;
  private lastUpdateMs = 0;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(active: boolean) => void>();

  constructor() {
    audioArbiter.register(AUDIO_ID, 'DRONE', () => {
      this.stopInternal();
    });
    audioArbiter.subscribeMute(muted => {
      if (muted && this.active) {
        this.stopInternal();
      }
    });
    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
      this.syncMasterGain();
    });
  }

  private syncMasterGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const breathMod = this.lastBreathVol !== null ? 0.86 + 0.24 * this.lastBreathVol : 1;
    const target = audioArbiter.isMuted()
      ? 0.0001
      : Math.max(0.0001, 0.08 * this.masterVolume * (0.85 + 0.32 * this.emaOrder) * breathMod);
    try {
      this.masterGain.gain.setTargetAtTime(target, now, 0.14);
    } catch {
      // Ignore AudioParam scheduling race
    }
  }

  public isActive(): boolean {
    return this.active;
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.active);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach(fn => fn(this.active));
  }

  public start(): boolean {
    if (audioArbiter.isMuted()) {
      if (this.active) this.stopInternal();
      return false;
    }
    if (this.active) return true;

    if (this.teardownTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.teardownTimer);
      this.teardownTimer = null;
    }

    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim(AUDIO_ID, 'DRONE');

    const now = ctx.currentTime;

    const rootOsc = ctx.createOscillator();
    rootOsc.type = 'sine';
    rootOsc.frequency.setValueAtTime(BASE_HZ, now);

    const fifthOsc = ctx.createOscillator();
    fifthOsc.type = 'sine';
    fifthOsc.frequency.setValueAtTime(BASE_HZ * 1.5, now);

    const phiOsc = ctx.createOscillator();
    phiOsc.type = 'triangle';
    phiOsc.frequency.setValueAtTime(BASE_HZ * PHI, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.54, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.05, now);

    const phiGain = ctx.createGain();
    phiGain.gain.setValueAtTime(0.008, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, now);
    filter.Q.setValueAtTime(0.65, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.08 * this.masterVolume * 0.85);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.85);

    rootOsc.connect(rootGain);
    fifthOsc.connect(fifthGain);
    phiOsc.connect(phiGain);
    rootGain.connect(filter);
    fifthGain.connect(filter);
    phiGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);
    phiOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.phiOsc = phiOsc;
    this.fifthGain = fifthGain;
    this.phiGain = phiGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.lastBreathVol = null;
    this.lastBreathVolAtMs = 0;
    this.emaOrder = 0.35;
    this.emaPrimed = false;
    this.lastUpdateMs = 0;
    this.active = true;
    this.notify();
    return true;
  }

  /**
   * Modulates harmonic balance smoothly from live Syntropy telemetry.
   * When calibrating or SQI-gated (`ready === false`), relaxes smoothly to a calm neutral floor.
   */
  public update(
    syntropyPct: number,
    netNegentropy: number,
    ready: boolean,
    breathVol?: number | null
  ): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed') return;
    if (audioArbiter.isMuted()) {
      this.stopInternal();
      return;
    }

    const now = this.ctx.currentTime;
    const nowMs = Date.now();

    const synNorm = ready ? Math.max(0, Math.min(1, syntropyPct / 100)) : 0.25;
    const netNorm = ready ? Math.max(0, Math.min(1, (netNegentropy + 100) / 200)) : 0.45;
    const targetOrder = 0.65 * synNorm + 0.35 * netNorm;

    if (!this.emaPrimed || this.lastUpdateMs <= 0) {
      this.emaOrder = targetOrder;
      this.emaPrimed = true;
    } else {
      const dtSec = Math.max(0, Math.min(5, (nowMs - this.lastUpdateMs) / 1000));
      const alpha = 1 - Math.exp(-dtSec / 5.0);
      this.emaOrder += (targetOrder - this.emaOrder) * alpha;
    }
    this.lastUpdateMs = nowMs;

    if (breathVol !== undefined && breathVol !== null && Number.isFinite(breathVol)) {
      this.lastBreathVol = Math.max(0, Math.min(1, breathVol));
      this.lastBreathVolAtMs = nowMs;
    } else if (this.lastBreathVol !== null && nowMs - this.lastBreathVolAtMs > 3000) {
      this.lastBreathVol = null;
    }
    const breathMod = this.lastBreathVol !== null ? 0.86 + 0.24 * this.lastBreathVol : 1;

    const order = this.emaOrder;
    try {
      this.fifthGain?.gain.setTargetAtTime(0.04 + 0.30 * order, now, 0.4);
      this.phiGain?.gain.setTargetAtTime(0.005 + 0.11 * Math.pow(order, 1.5), now, 0.45);
      this.filter?.frequency.setTargetAtTime(260 + 500 * order, now, 0.45);
      const gainTarget = Math.max(
        0.0001,
        0.08 * this.masterVolume * (0.85 + 0.32 * order) * breathMod
      );
      this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.28);
    } catch {
      // Ignore AudioParam race
    }
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;
    this.lastBreathVol = null;
    this.lastBreathVolAtMs = 0;
    this.emaOrder = 0.35;
    this.emaPrimed = false;
    this.lastUpdateMs = 0;

    const ctx = this.ctx;
    const root = this.rootOsc;
    const fifth = this.fifthOsc;
    const phi = this.phiOsc;
    const master = this.masterGain;
    const filter = this.filter;
    const fg = this.fifthGain;
    const pg = this.phiGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.phiOsc = null;
    this.fifthGain = null;
    this.phiGain = null;
    this.filter = null;
    this.masterGain = null;

    const cleanupNodes = () => {
      [root, fifth, phi].forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Already stopped
        }
      });
      [fg, pg, filter, master].forEach(n => {
        try {
          n?.disconnect();
        } catch {
          // Already disconnected
        }
      });
      if (!this.active && ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    };

    if (master && ctx && ctx.state !== 'closed' && typeof window !== 'undefined') {
      try {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(0.0001, now, 0.08);
      } catch {
        // Ignore teardown race
      }
      this.teardownTimer = window.setTimeout(() => {
        this.teardownTimer = null;
        cleanupNodes();
      }, 260);
    } else {
      cleanupNodes();
    }

    if (wasActive) this.notify();
  }

  public stop(): void {
    this.stopInternal();
    audioArbiter.release(AUDIO_ID);
  }
}

export const syntropyWaveAudio = new SyntropyWaveAudio();
