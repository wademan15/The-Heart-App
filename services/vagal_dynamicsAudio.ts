/**
 * Opt-In Native Biofeedback Audio Engine for Vagal Brake & Wave Surfer (`vagal_dynamics`).
 *
 * Design guarantees (Mayer Wave Gold Standard):
 * - Strictly OFF on mount; never produces sound until explicitly opted in.
 * - Registers with the shared `audioArbiter` under `'DRONE'` and obeys `audioArbiter.isMuted()`
 *   unconditionally with reactive mute subscription so UI state never desyncs.
 * - Syncs `sensoryCueEngine` `masterVolume` in real time.
 * - Suspends idle `AudioContext` cleanly on stop, hide (`isHidden`), power-off, or chime tail end.
 */
import { audioArbiter, createAudioContext } from './audioArbiter.ts';
import { sensoryCueEngine } from './sensoryCueEngine.ts';

const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]; // C5 D5 E5 G5 A5 C6

class VagalDynamicsAudioService {
  private ctx: AudioContext | null = null;
  private rootOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private octOsc: OscillatorNode | null = null;
  private fifthGain: GainNode | null = null;
  private octGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;

  private droneActive = false;
  private lastBrakeNorm = 0;
  private lastSmoothNorm = 0.5;
  private masterVolume = sensoryCueEngine.getConfig().masterVolume;
  private listeners = new Set<(active: boolean) => void>();
  private activeChimeVoices = 0;
  private idleSuspendTimer: ReturnType<typeof setTimeout> | null = null;
  private teardownTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    audioArbiter.register('vagal-dynamics-drone', 'DRONE', () => {
      this.stopDroneInternal();
    });

    audioArbiter.subscribeMute(muted => {
      if (muted) {
        this.stopDroneInternal();
        this.suspendIfIdle();
      }
    });

    sensoryCueEngine.subscribe(cfg => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
      this.syncMasterGain();
    });
  }

  private ensureContext(): AudioContext | null {
    if (audioArbiter.isMuted()) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = createAudioContext();
    }
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private cancelIdleSuspend(): void {
    if (this.idleSuspendTimer !== null) {
      clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }
  }

  private scheduleIdleSuspend(delayMs = 350): void {
    this.cancelIdleSuspend();
    if (this.droneActive || this.activeChimeVoices > 0) return;
    this.idleSuspendTimer = setTimeout(() => {
      this.idleSuspendTimer = null;
      if (!this.droneActive && this.activeChimeVoices <= 0 && this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    }, delayMs);
  }

  private syncMasterGain(): void {
    if (!this.droneActive || !this.ctx || this.ctx.state === 'closed' || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const energy = 0.8 + 0.35 * this.lastBrakeNorm;
    const target = audioArbiter.isMuted()
      ? 0.0001
      : Math.max(0.0001, 0.08 * this.masterVolume * energy);
    try {
      this.masterGain.gain.setTargetAtTime(target, now, 0.14);
    } catch {
      // Ignore AudioParam race
    }
  }

  public isDroneActive(): boolean {
    return this.droneActive;
  }

  public subscribeDrone(listener: (active: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.droneActive);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach(fn => fn(this.droneActive));
  }

  /**
   * Starts the continuous 128 Hz Vagal Brake Tonic Drone.
   * Returns `false` if master mute is engaged or Web Audio is unavailable.
   */
  public startDrone(): boolean {
    if (audioArbiter.isMuted()) return false;
    if (this.droneActive) return true;

    const ctx = this.ensureContext();
    if (!ctx) return false;

    this.cancelIdleSuspend();
    if (this.teardownTimer !== null) {
      clearTimeout(this.teardownTimer);
      this.teardownTimer = null;
    }

    audioArbiter.claim('vagal-dynamics-drone', 'DRONE');

    const now = ctx.currentTime;
    const baseHz = 128; // Grounding C3-register vagal brake tonic

    const rootOsc = ctx.createOscillator();
    rootOsc.type = 'sine';
    rootOsc.frequency.setValueAtTime(baseHz, now);

    const fifthOsc = ctx.createOscillator();
    fifthOsc.type = 'sine';
    fifthOsc.frequency.setValueAtTime(baseHz * 1.5, now);

    const octOsc = ctx.createOscillator();
    octOsc.type = 'triangle';
    octOsc.frequency.setValueAtTime(baseHz * 2, now);

    const rootGain = ctx.createGain();
    rootGain.gain.setValueAtTime(0.55, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.06, now);

    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(0.01, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, now);
    filter.Q.setValueAtTime(0.75, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    const initialGain = Math.max(0.0001, 0.08 * this.masterVolume * 0.8);
    masterGain.gain.linearRampToValueAtTime(initialGain, now + 0.75);

    rootOsc.connect(rootGain);
    fifthOsc.connect(fifthGain);
    octOsc.connect(octGain);
    rootGain.connect(filter);
    fifthGain.connect(filter);
    octGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    rootOsc.start(now);
    fifthOsc.start(now);
    octOsc.start(now);

    this.rootOsc = rootOsc;
    this.fifthOsc = fifthOsc;
    this.octOsc = octOsc;
    this.fifthGain = fifthGain;
    this.octGain = octGain;
    this.filter = filter;
    this.masterGain = masterGain;
    this.droneActive = true;
    this.notify();
    return true;
  }

  /**
   * Smoothly modulates drone harmonic richness from live vagal brake intensity (0..1)
   * and wave smoothness (0..100).
   */
  public updateDrone(brakeIntensity: number, smoothnessPct: number): void {
    if (!this.droneActive || !this.ctx || this.ctx.state === 'closed' || audioArbiter.isMuted()) return;
    const now = this.ctx.currentTime;
    const brake = Math.max(0, Math.min(1, Number.isFinite(brakeIntensity) ? brakeIntensity : 0));
    const smooth = Math.max(0, Math.min(1, (Number.isFinite(smoothnessPct) ? smoothnessPct : 50) / 100));
    this.lastBrakeNorm = brake;
    this.lastSmoothNorm = smooth;

    const bloom = brake * 0.7 + smooth * 0.3;
    try {
      this.fifthGain?.gain.setTargetAtTime(0.05 + 0.32 * bloom, now, 0.3);
      this.octGain?.gain.setTargetAtTime(0.008 + 0.13 * Math.pow(bloom, 1.5), now, 0.35);
      this.filter?.frequency.setTargetAtTime(260 + 480 * bloom, now, 0.35);
      const gainTarget = Math.max(0.0001, 0.08 * this.masterVolume * (0.8 + 0.35 * brake));
      this.masterGain?.gain.setTargetAtTime(gainTarget, now, 0.22);
    } catch {
      // Ignore AudioParam scheduling race
    }
  }

  private stopDroneInternal(): void {
    const wasActive = this.droneActive;
    this.droneActive = false;

    const ctx = this.ctx;
    const root = this.rootOsc;
    const fifth = this.fifthOsc;
    const oct = this.octOsc;
    const fg = this.fifthGain;
    const og = this.octGain;
    const filter = this.filter;
    const master = this.masterGain;

    this.rootOsc = null;
    this.fifthOsc = null;
    this.octOsc = null;
    this.fifthGain = null;
    this.octGain = null;
    this.filter = null;
    this.masterGain = null;

    if (master && ctx && ctx.state !== 'closed') {
      try {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(0.0001, now, 0.07);
      } catch {
        // Ignore teardown race
      }
      this.teardownTimer = setTimeout(() => {
        this.teardownTimer = null;
        [root, fifth, oct].forEach(o => {
          try {
            o?.stop();
            o?.disconnect();
          } catch {
            // Already stopped
          }
        });
        [fg, og, filter, master].forEach(n => {
          try {
            n?.disconnect();
          } catch {
            // Already disconnected
          }
        });
        this.scheduleIdleSuspend(120);
      }, 240);
    } else {
      [root, fifth, oct].forEach(o => {
        try {
          o?.stop();
          o?.disconnect();
        } catch {
          // Ignore
        }
      });
      this.scheduleIdleSuspend(120);
    }

    if (wasActive) this.notify();
  }

  public stopDrone(): void {
    this.stopDroneInternal();
    audioArbiter.release('vagal-dynamics-drone');
  }

  /**
   * Plays a crisp pentatonic catch chime scaled by `sensoryCueEngine.masterVolume`.
   * Respects `audioArbiter.isMuted()` unconditionally and suspends the AudioContext once idle.
   */
  public playCatchChime(combo: number, isDeep: boolean): boolean {
    if (audioArbiter.isMuted()) return false;
    try {
      const ctx = this.ensureContext();
      if (!ctx) return false;
      this.cancelIdleSuspend();

      const now = ctx.currentTime;
      const vol = Math.max(0.0001, this.masterVolume);
      const noteIdx = Math.max(0, Math.min(PENTATONIC_HZ.length - 1, Math.round(combo) - 1));
      const freq = PENTATONIC_HZ[noteIdx];

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.085 * vol), now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + (isDeep ? 0.52 : 0.36));

      osc.connect(gain);
      gain.connect(ctx.destination);
      this.activeChimeVoices += 1;
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected
        }
        this.activeChimeVoices = Math.max(0, this.activeChimeVoices - 1);
        this.scheduleIdleSuspend(280);
      };
      osc.start(now);
      osc.stop(now + 0.56);

      if (isDeep) {
        const fifth = ctx.createOscillator();
        const g2 = ctx.createGain();
        fifth.type = 'triangle';
        fifth.frequency.setValueAtTime(freq * 1.5, now + 0.045);
        g2.gain.setValueAtTime(0.0001, now + 0.045);
        g2.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.036 * vol), now + 0.08);
        g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
        fifth.connect(g2);
        g2.connect(ctx.destination);
        this.activeChimeVoices += 1;
        fifth.onended = () => {
          try {
            fifth.disconnect();
            g2.disconnect();
          } catch {
            // Already disconnected
          }
          this.activeChimeVoices = Math.max(0, this.activeChimeVoices - 1);
          this.scheduleIdleSuspend(280);
        };
        fifth.start(now + 0.045);
        fifth.stop(now + 0.56);
      }
      return true;
    } catch {
      return false;
    }
  }

  public suspendIfIdle(): void {
    this.cancelIdleSuspend();
    if (!this.droneActive && this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  public stopAll(): void {
    this.stopDrone();
    this.suspendIfIdle();
  }
}

export const vagalDynamicsAudio = new VagalDynamicsAudioService();
