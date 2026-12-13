/**
 * Opt-In Native Field-Probe Audio Engine for the MCG Dipole Explorer (`mcg_dipole`).
 *
 * Gold Standard Hygiene:
 * - Strictly OFF by default on mount.
 * - Registered with the shared AudioArbiter under the 'DRONE' channel group so
 *   competing module drones preempt cleanly without overlap.
 * - Unconditionally honors `audioArbiter.isMuted()` and subscribes to mute changes
 *   so UI state never desyncs from global master mute.
 * - Dynamically tracks `sensoryCueEngine` masterVolume.
 * - Suspends idle AudioContext after fade-out on stop / hide / power-off.
 */
import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { alienAudioEngine } from './alienAudioEngine';
import { computeProbeAudioParams, McgExplorerMode } from './mcg_dipoleDsp';

const AUDIO_CHANNEL_ID = 'mcg_dipole-field';

class McgDipoleAudioService {
  private ctx: AudioContext | null = null;
  private carrierOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private active = false;
  private lastFieldFt = 6250;
  private lastEnvelope = 0.3;
  private lastMode: McgExplorerMode = 'MCG_DIPOLE';
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(active: boolean) => void>();
  private teardownTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    audioArbiter.register(
      AUDIO_CHANNEL_ID,
      'BINAURAL',
      () => {
        this.stopInternal();
      },
      { label: 'MCG Dipole Field Probe', moduleId: 'mcg_dipole' }
    );
    alienAudioEngine.subscribeConfig(() => {
      if (this.active) {
        this.update(this.lastFieldFt, this.lastEnvelope, this.lastMode);
      }
    });
    audioArbiter.subscribeMute(muted => {
      if (muted) {
        sensoryCueEngine.cancelSpeech();
        if (this.active) this.stopInternal();
      }
    });
    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
      this.syncGain();
    });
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

  private syncGain(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    const params = computeProbeAudioParams(this.lastFieldFt, this.lastEnvelope, this.lastMode);
    const target = audioArbiter.isMuted()
      ? 0.0001
      : Math.max(0.0001, 0.055 * this.masterVolume * params.pulseGain);
    try {
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.12);
    } catch {
      // Ignore AudioParam race
    }
  }

  public start(fieldFt = 6250, explorerMode: McgExplorerMode = 'MCG_DIPOLE'): boolean {
    if (audioArbiter.isMuted()) return false;
    if (this.active) return true;

    if (this.teardownTimer) {
      clearTimeout(this.teardownTimer);
      this.teardownTimer = null;
    }

    const ctx = this.ctx && this.ctx.state !== 'closed' ? this.ctx : createAudioContext();
    if (!ctx) return false;
    this.ctx = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    audioArbiter.claim(AUDIO_CHANNEL_ID, 'BINAURAL');

    this.lastFieldFt = fieldFt;
    this.lastMode = explorerMode;
    const params = computeProbeAudioParams(fieldFt, this.lastEnvelope, explorerMode);
    const keyScale = alienAudioEngine.getActiveRootHz() / 144;
    const now = ctx.currentTime;

    const carrierOsc = ctx.createOscillator();
    carrierOsc.type = 'sine';
    carrierOsc.frequency.setValueAtTime(params.carrierHz * keyScale, now);

    const fifthOsc = ctx.createOscillator();
    fifthOsc.type = 'triangle';
    fifthOsc.frequency.setValueAtTime(params.harmonicHz * keyScale, now);

    const carrierGain = ctx.createGain();
    carrierGain.gain.setValueAtTime(0.68, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.18, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(params.filterHz, now);
    filter.Q.setValueAtTime(-3.0103, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.055 * this.masterVolume * params.pulseGain);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.35);

    carrierOsc.connect(carrierGain);
    fifthOsc.connect(fifthGain);
    carrierGain.connect(filter);
    fifthGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    carrierOsc.start(now);
    fifthOsc.start(now);

    this.carrierOsc = carrierOsc;
    this.fifthOsc = fifthOsc;
    this.filter = filter;
    this.masterGain = masterGain;
    this.active = true;
    this.notify();
    return true;
  }

  public update(fieldFt: number, envelope: number, explorerMode: McgExplorerMode): void {
    this.lastFieldFt = fieldFt;
    this.lastEnvelope = envelope;
    this.lastMode = explorerMode;
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;

    const params = computeProbeAudioParams(fieldFt, envelope, explorerMode);
    const keyScale = alienAudioEngine.getActiveRootHz() / 144;
    const now = this.ctx.currentTime;
    try {
      this.carrierOsc?.frequency.setTargetAtTime(params.carrierHz * keyScale, now, 0.14);
      this.fifthOsc?.frequency.setTargetAtTime(params.harmonicHz * keyScale, now, 0.14);
      this.filter?.frequency.setTargetAtTime(params.filterHz, now, 0.16);
      const gainTarget = Math.max(0.0001, 0.055 * this.masterVolume * params.pulseGain);
      this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.12);
    } catch {
      // Ignore AudioParam race
    }
  }

  /**
   * User-triggered probe chime and spoken readout.
   * Respects AudioArbiter master mute unconditionally.
   */
  public speakProbeReadout(fieldFt: number, spokenSentence: string): boolean {
    if (audioArbiter.isMuted()) return false;
    sensoryCueEngine.playChime('crystal', {
      freqHz: 330 + Math.min(440, Math.log10(Math.max(1, fieldFt)) * 90),
      gainScale: 0.48,
      force: true
    });
    sensoryCueEngine.speak(spokenSentence, { interrupt: true, force: true });
    return true;
  }

  private stopInternal(): void {
    const wasActive = this.active;
    this.active = false;

    const ctx = this.ctx;
    const cOsc = this.carrierOsc;
    const fOsc = this.fifthOsc;
    const flt = this.filter;
    const gain = this.masterGain;

    this.carrierOsc = null;
    this.fifthOsc = null;
    this.filter = null;
    this.masterGain = null;

    if (this.teardownTimer) {
      clearTimeout(this.teardownTimer);
      this.teardownTimer = null;
    }

    if (gain && ctx && ctx.state !== 'closed') {
      try {
        const now = ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0.0001, now, 0.06);
      } catch {
        // Ignore teardown race
      }
      this.teardownTimer = setTimeout(() => {
        this.teardownTimer = null;
        [cOsc, fOsc].forEach(osc => {
          try {
            osc?.stop();
            osc?.disconnect();
          } catch {
            // Already stopped
          }
        });
        [flt, gain].forEach(node => {
          try {
            node?.disconnect();
          } catch {
            // Already disconnected
          }
        });
        if (!this.active && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        }
      }, 220);
    } else if (ctx && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    }

    if (wasActive) this.notify();
  }

  public stop(): void {
    sensoryCueEngine.cancelSpeech();
    if (!this.active && this.ctx?.state !== 'running') return;
    audioArbiter.release(AUDIO_CHANNEL_ID);
    this.stopInternal();
  }
}

export const mcgDipoleAudio = new McgDipoleAudioService();
