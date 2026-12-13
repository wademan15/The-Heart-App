import { audioArbiter, createAudioContext } from '../../../services/audioArbiter';
import { sensoryCueEngine } from '../../../services/sensoryCueEngine';
import {
  apertureCutoffHz,
  octaveFoldCarrier,
  resolveEntrainmentParams
} from '../../../services/tunerDsp';
import {
  HEADROOM_SCALER,
  KickConfig,
  LATTICE_CHANNELS,
  ReverbConfig
} from './planetaryTypes';

interface OscillatorVoice {
  l: OscillatorNode;
  r: OscillatorNode;
  panL: StereoPannerNode;
  panR: StereoPannerNode;
  amLfo: OscillatorNode;
  amDepth: GainNode;
  amStage: GainNode;
  g: GainNode;
  carrierHz: number;
}

interface ActiveGraphSnapshot {
  voices: OscillatorVoice[];
  reverbModLfo: OscillatorNode | null;
  reverbModGain: GainNode | null;
  modDelay: DelayNode | null;
  reverbNode: ConvolverNode | null;
  filterNode: BiquadFilterNode | null;
  wetGain: GainNode | null;
  dryGain: GainNode | null;
  masterBus: GainNode | null;
  limiter: DynamicsCompressorNode | null;
}

/**
 * Pure TypeScript Web Audio synthesizer engine for the Planetary & Schumann Harmonic Tuner.
 * - Strictly opt-in (never auto-starts on construction).
 * - Unconditionally respects global `audioArbiter.isMuted()` and syncs `sensoryCueEngine.masterVolume`.
 * - Smoothly fades out and suspends its idle `AudioContext` on stop / hide / power-off.
 * - Releases all transient kick nodes on `onended` for zero memory/graph leaks.
 */
export class PlanetaryAudioEngine {
  private ctx: AudioContext | null = null;
  private active = false;
  private sessionToken = 0;

  private voices = new Map<string, OscillatorVoice>();
  private reverbNode: ConvolverNode | null = null;
  private modDelay: DelayNode | null = null;
  private reverbModLfo: OscillatorNode | null = null;
  private reverbModGain: GainNode | null = null;
  private filterNode: BiquadFilterNode | null = null;
  private wetGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private masterBus: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private curveCache = new Map<number, Float32Array<ArrayBuffer>>();
  private reverbRebuildTimer: ReturnType<typeof setTimeout> | null = null;
  private previewSuspendTimer: ReturnType<typeof setTimeout> | null = null;

  private fadeLevel = 1.0;
  private masterVolume = Math.max(0, Math.min(1, sensoryCueEngine.getConfig().masterVolume));
  private unsubCue: (() => void) | null = null;
  private unsubMute: (() => void) | null = null;
  private unsubArbiter: (() => void) | null = null;

  constructor() {
    this.unsubArbiter = audioArbiter.register(
      'planetary_tuner',
      'SOLO_LAB',
      () => {
        this.stop();
      },
      { label: 'Planetary Lattice Synth', moduleId: 'tuner' },
    );
    this.unsubCue = sensoryCueEngine.subscribe((cfg) => {
      this.masterVolume = Number.isFinite(cfg.masterVolume)
        ? Math.max(0, Math.min(1, cfg.masterVolume))
        : 0.65;
      this.syncMasterGain(0.08);
    });
    this.unsubMute = audioArbiter.subscribeMute((muted) => {
      if (muted) {
        this.stop();
      }
    });
  }

  public get isRunning(): boolean {
    return this.active && this.ctx !== null && this.ctx.state !== 'closed';
  }

  public get currentTime(): number {
    return this.ctx ? this.ctx.currentTime : performance.now() / 1000;
  }

  private effectiveMasterGain(): number {
    if (audioArbiter.isMuted()) return 0.0001;
    return Math.max(0.0001, Math.min(1, this.fadeLevel * this.masterVolume));
  }

  private syncMasterGain(timeConstant = 0.08): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.masterBus) return;
    try {
      this.masterBus.gain.setTargetAtTime(
        this.effectiveMasterGain(),
        this.ctx.currentTime,
        Math.max(0.01, timeConstant)
      );
    } catch {
      // Ignore AudioParam teardown race
    }
  }

  private ensureContext(): AudioContext | null {
    if (audioArbiter.isMuted()) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = createAudioContext();
      this.noiseBuffer = null;
    }
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer) {
      this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
    }
    return this.ctx;
  }

  /**
   * Starts the continuous harmonic lattice synth. Returns `false` if blocked by
   * global `audioArbiter.isMuted()` or unavailable Web Audio so UI state stays in sync.
   */
  public start(reverbConfig: ReverbConfig, binauralFreqs: Record<string, number>): boolean {
    if (audioArbiter.isMuted()) return false;
    if (this.active && this.ctx && this.ctx.state !== 'closed') {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.syncMasterGain(0.05);
      return true;
    }

    const ctx = this.ensureContext();
    if (!ctx) return false;

    if (this.previewSuspendTimer) {
      clearTimeout(this.previewSuspendTimer);
      this.previewSuspendTimer = null;
    }

    this.sessionToken += 1;
    this.fadeLevel = 1.0;
    audioArbiter.claim('planetary_tuner', 'SOLO_LAB');
    audioArbiter.setSoundscapeDuck('planetary-tuner', 0.12);

    const now = ctx.currentTime;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 12;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    limiter.connect(ctx.destination);
    this.limiter = limiter;

    const masterBus = ctx.createGain();
    masterBus.gain.setValueAtTime(0.0001, now);
    masterBus.gain.linearRampToValueAtTime(this.effectiveMasterGain(), now + 0.12);
    this.masterBus = masterBus;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1800;
    filter.Q.value = -3.0103;
    this.filterNode = filter;

    masterBus.connect(filter);
    filter.connect(limiter);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.buildReverbImpulse(ctx, reverbConfig);
    this.reverbNode = reverb;

    const modDelay = ctx.createDelay();
    modDelay.delayTime.value = 0.01;
    this.modDelay = modDelay;

    const modLfo = ctx.createOscillator();
    modLfo.type = 'sine';
    modLfo.frequency.value = 0.5;
    const modGain = ctx.createGain();
    modGain.gain.value = reverbConfig.modulation * 0.005;
    modLfo.connect(modGain);
    modGain.connect(modDelay.delayTime);
    modLfo.start(now);

    this.reverbModLfo = modLfo;
    this.reverbModGain = modGain;

    const dry = ctx.createGain();
    dry.gain.value = 0.6;
    dry.connect(masterBus);
    this.dryGain = dry;

    const wet = ctx.createGain();
    wet.gain.value = reverbConfig.wetness;
    reverb.connect(modDelay);
    modDelay.connect(wet);
    wet.connect(masterBus);
    this.wetGain = wet;

    // Hard-panned stereo binaural routing (-1.0 L / +1.0 R) bypassing shared convolver reverb
    // so L-R crosstalk never collapses binaural phase beats into monaural AM.
    // Above 30 Hz (superior olivary limit), switches to gentle isochronic AM on <= 440 Hz carrier.
    this.voices.clear();
    LATTICE_CHANNELS.forEach((ch) => {
      const gain = ctx.createGain();
      gain.gain.value = 0;

      const amStage = ctx.createGain();
      const amLfo = ctx.createOscillator();
      amLfo.type = 'sine';
      const amDepth = ctx.createGain();

      const oscL = ctx.createOscillator();
      const oscR = ctx.createOscillator();
      oscL.type = 'sine';
      oscR.type = 'sine';

      const carrier = octaveFoldCarrier(ch.freq);
      const rawBeat = binauralFreqs[ch.type] ?? ch.binauralBeat;
      const params = resolveEntrainmentParams(carrier, rawBeat);

      oscL.frequency.value = params.leftHz;
      oscR.frequency.value = params.rightHz;
      amLfo.frequency.value = params.beatHz;
      amStage.gain.value = params.amBaseGain;
      amDepth.gain.value = params.amDepthGain;

      const panL = ctx.createStereoPanner();
      panL.pan.value = -1.0;
      const panR = ctx.createStereoPanner();
      panR.pan.value = 1.0;

      oscL.connect(panL);
      oscR.connect(panR);
      panL.connect(amStage);
      panR.connect(amStage);
      amLfo.connect(amDepth);
      amDepth.connect(amStage.gain);

      amStage.connect(gain);
      gain.connect(dry);

      oscL.start(now);
      oscR.start(now);
      amLfo.start(now);

      this.voices.set(ch.id, {
        l: oscL,
        r: oscR,
        panL,
        panR,
        amLfo,
        amDepth,
        amStage,
        g: gain,
        carrierHz: carrier
      });
    });

    this.active = true;
    return true;
  }

  private detachGraph(): ActiveGraphSnapshot {
    const snap: ActiveGraphSnapshot = {
      voices: Array.from(this.voices.values()),
      reverbModLfo: this.reverbModLfo,
      reverbModGain: this.reverbModGain,
      modDelay: this.modDelay,
      reverbNode: this.reverbNode,
      filterNode: this.filterNode,
      wetGain: this.wetGain,
      dryGain: this.dryGain,
      masterBus: this.masterBus,
      limiter: this.limiter
    };

    this.voices.clear();
    this.reverbModLfo = null;
    this.reverbModGain = null;
    this.modDelay = null;
    this.reverbNode = null;
    this.filterNode = null;
    this.wetGain = null;
    this.dryGain = null;
    this.masterBus = null;
    this.limiter = null;

    return snap;
  }

  private teardownSnapshot(snap: ActiveGraphSnapshot): void {
    snap.voices.forEach((v) => {
      try {
        v.l.stop();
        v.r.stop();
        v.amLfo.stop();
      } catch {
        // Already stopped
      }
      [v.l, v.r, v.panL, v.panR, v.amLfo, v.amDepth, v.amStage, v.g].forEach((node) => {
        try {
          node.disconnect();
        } catch {
          // Already disconnected
        }
      });
    });

    try {
      snap.reverbModLfo?.stop();
    } catch {
      // Already stopped
    }

    [
      snap.reverbModLfo,
      snap.reverbModGain,
      snap.modDelay,
      snap.reverbNode,
      snap.filterNode,
      snap.wetGain,
      snap.dryGain,
      snap.masterBus,
      snap.limiter
    ].forEach((node) => {
      try {
        node?.disconnect();
      } catch {
        // Already disconnected
      }
    });
  }

  /**
   * Stops playback with a click-free fade-out, disconnects voices, releases AudioArbiter,
   * and suspends the idle AudioContext to save CPU/battery.
   */
  public stop(): void {
    if (this.reverbRebuildTimer) {
      clearTimeout(this.reverbRebuildTimer);
      this.reverbRebuildTimer = null;
    }

    const wasActive = this.active;
    this.active = false;
    const token = ++this.sessionToken;
    const ctx = this.ctx;
    const snap = this.detachGraph();

    audioArbiter.release('planetary_tuner');
    audioArbiter.clearSoundscapeDuck('planetary-tuner');

    if (wasActive && snap.masterBus && ctx && ctx.state !== 'closed') {
      try {
        const now = ctx.currentTime;
        snap.masterBus.gain.cancelScheduledValues(now);
        snap.masterBus.gain.setTargetAtTime(0.0001, now, 0.04);
      } catch {
        // Ignore AudioParam race
      }
      setTimeout(() => {
        this.teardownSnapshot(snap);
        if (!this.active && this.sessionToken === token && ctx.state === 'running') {
          ctx.suspend().catch(() => {});
        }
      }, 180);
    } else {
      this.teardownSnapshot(snap);
      if (ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    }
  }

  /** Complete teardown on unmount: unsubscribes global listeners and closes AudioContext. */
  public dispose(): void {
    if (this.previewSuspendTimer) {
      clearTimeout(this.previewSuspendTimer);
      this.previewSuspendTimer = null;
    }
    if (this.reverbRebuildTimer) {
      clearTimeout(this.reverbRebuildTimer);
      this.reverbRebuildTimer = null;
    }
    this.unsubCue?.();
    this.unsubCue = null;
    this.unsubMute?.();
    this.unsubMute = null;
    this.unsubArbiter?.();
    this.unsubArbiter = null;

    this.active = false;
    this.sessionToken += 1;
    const snap = this.detachGraph();
    this.teardownSnapshot(snap);
    audioArbiter.release('planetary_tuner');
    audioArbiter.clearSoundscapeDuck('planetary-tuner');

    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.noiseBuffer = null;
  }

  /** Smoothly ramp the session fade-out envelope (multiplied by sensoryCueEngine masterVolume). */
  public setMasterLevel(level: number, timeConstant = 0.3): void {
    this.fadeLevel = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 1));
    this.syncMasterGain(timeConstant);
  }

  public updateReverb(config: ReverbConfig): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed') return;
    const now = this.ctx.currentTime;
    if (this.wetGain) {
      const wet = Number.isFinite(config.wetness) ? Math.max(0, Math.min(1, config.wetness)) : 0.25;
      this.wetGain.gain.setTargetAtTime(wet, now, 0.08);
    }
    if (this.reverbModGain) {
      const mod = Number.isFinite(config.modulation) ? Math.max(0, Math.min(1, config.modulation)) : 0.2;
      this.reverbModGain.gain.setTargetAtTime(mod * 0.005, now, 0.08);
    }

    const token = this.sessionToken;
    if (this.reverbRebuildTimer) clearTimeout(this.reverbRebuildTimer);
    this.reverbRebuildTimer = setTimeout(() => {
      if (this.active && this.sessionToken === token && this.ctx && this.reverbNode) {
        this.reverbNode.buffer = this.buildReverbImpulse(this.ctx, config);
      }
    }, 120);
  }

  public updateBinauralBeats(binauralFreqs: Record<string, number>): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed') return;
    const now = this.ctx.currentTime;
    this.voices.forEach((nodes, id) => {
      const ch = LATTICE_CHANNELS.find((c) => c.id === id);
      if (!ch) return;
      const params = resolveEntrainmentParams(
        nodes.carrierHz,
        binauralFreqs[ch.type] ?? ch.binauralBeat
      );
      nodes.l.frequency.setTargetAtTime(params.leftHz, now, 0.08);
      nodes.r.frequency.setTargetAtTime(params.rightHz, now, 0.08);
      nodes.amLfo.frequency.setTargetAtTime(params.beatHz, now, 0.08);
      nodes.amStage.gain.setTargetAtTime(params.amBaseGain, now, 0.08);
      nodes.amDepth.gain.setTargetAtTime(params.amDepthGain, now, 0.08);
    });
  }

  public updateAperture(coherence: number, active: boolean): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed' || !this.filterNode) return;
    const cutoff = apertureCutoffHz(coherence, active);
    this.filterNode.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.5);
  }

  public updateVoiceGates(
    winnerId: string | null,
    volumes: Record<string, number>,
    attackTime: number,
    releaseTime: number
  ): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed') return;
    const now = this.ctx.currentTime;
    const safeAtk = Number.isFinite(attackTime) ? Math.max(0.02, attackTime) : 0.08;
    const safeRel = Number.isFinite(releaseTime) ? Math.max(0.05, releaseTime) : 0.2;
    this.voices.forEach((node, id) => {
      const isWinner = id === winnerId && !audioArbiter.isMuted();
      const rawVol = volumes[id];
      const safeVol = Number.isFinite(rawVol) ? Math.max(0, Math.min(1, rawVol)) : 0.5;
      const target = isWinner ? safeVol * HEADROOM_SCALER : 0;
      node.g.gain.setTargetAtTime(
        target,
        now,
        isWinner ? safeAtk : safeRel
      );
    });
  }

  public silenceAllVoices(): void {
    if (!this.active || !this.ctx || this.ctx.state === 'closed') return;
    const now = this.ctx.currentTime;
    this.voices.forEach((node) => {
      node.g.gain.setTargetAtTime(0, now, 0.25);
    });
  }

  /**
   * Schedule one cardiac kick onto the active synth bus.
   * Disconnects transient nodes on `onended` to guarantee zero node accumulation.
   */
  public triggerKick(kickConfig: KickConfig, volume: number, muted: boolean, when?: number): void {
    if (
      audioArbiter.isMuted() ||
      !this.active ||
      !this.ctx ||
      this.ctx.state === 'closed' ||
      !this.dryGain ||
      !this.reverbNode ||
      muted
    ) {
      return;
    }
    this.scheduleKickInto(this.ctx, kickConfig, volume, this.dryGain, this.reverbNode, when);
  }

  /**
   * Plays a single guarded one-shot kick preview without unexpectedly turning on the
   * continuous lattice synth. Respects global mute and auto-suspends the AudioContext afterward.
   */
  public playTestKick(kickConfig: KickConfig, volume: number): boolean {
    if (audioArbiter.isMuted()) return false;
    if (this.active && this.ctx && this.ctx.state !== 'closed' && this.dryGain && this.reverbNode) {
      this.scheduleKickInto(this.ctx, kickConfig, volume, this.dryGain, this.reverbNode);
      return true;
    }

    const ctx = this.ensureContext();
    if (!ctx) return false;

    const previewBus = ctx.createGain();
    previewBus.gain.value = Math.max(0.0001, Math.min(1, this.masterVolume * 0.65));
    previewBus.connect(ctx.destination);

    this.scheduleKickInto(ctx, kickConfig, volume, previewBus, null);

    const decayMs = Math.ceil((Math.max(0.05, kickConfig.ampDecay) + 0.22) * 1000);
    const token = this.sessionToken;
    if (this.previewSuspendTimer) clearTimeout(this.previewSuspendTimer);
    this.previewSuspendTimer = setTimeout(() => {
      this.previewSuspendTimer = null;
      try {
        previewBus.disconnect();
      } catch {
        // Already disconnected
      }
      if (!this.active && this.sessionToken === token && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    }, decayMs);

    return true;
  }

  private scheduleKickInto(
    ctx: AudioContext,
    kickConfig: KickConfig,
    volume: number,
    dryOut: AudioNode,
    wetOut: AudioNode | null,
    when?: number
  ): void {
    const safeWhen = Number.isFinite(when) ? when! : ctx.currentTime;
    const now = Math.max(ctx.currentTime, safeWhen);
    const safeVol = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0;
    if (safeVol <= 0.0005) return;
    const masterVol = Math.max(0.001, safeVol * 0.78);

    const osc = ctx.createOscillator();
    osc.type = kickConfig.waveType;

    const oscGain = ctx.createGain();
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = Number.isFinite(kickConfig.lpfCutoff) ? Math.max(40, Math.min(12000, kickConfig.lpfCutoff)) : 240;
    lpf.Q.value = -3.0103;

    const safeSat = Number.isFinite(kickConfig.saturation) ? Math.max(0, Math.min(100, kickConfig.saturation)) : 0;
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.getDistortionCurve(Math.round(safeSat));
    shaper.oversample = '2x';

    osc.connect(oscGain);
    oscGain.connect(lpf);
    lpf.connect(shaper);
    shaper.connect(dryOut);
    if (wetOut) shaper.connect(wetOut);

    const pStart = Number.isFinite(kickConfig.pitchStart) ? Math.max(25, kickConfig.pitchStart) : 110;
    const pBase = Number.isFinite(kickConfig.baseFreq) ? Math.max(20, kickConfig.baseFreq) : 50;
    const pDecay = Number.isFinite(kickConfig.pitchDecay) ? Math.max(0.01, kickConfig.pitchDecay) : 0.08;
    const aAtk = Number.isFinite(kickConfig.ampAttack) ? Math.max(0.002, kickConfig.ampAttack) : 0.005;
    const aDec = Number.isFinite(kickConfig.ampDecay) ? Math.max(0.05, kickConfig.ampDecay) : 0.25;

    osc.frequency.setValueAtTime(pStart, now);
    osc.frequency.exponentialRampToValueAtTime(pBase, now + pDecay);

    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(masterVol, now + aAtk);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, now + aDec);

    osc.onended = () => {
      [osc, oscGain, lpf, shaper].forEach((n) => {
        try {
          n.disconnect();
        } catch {
          // Ignore
        }
      });
    };

    osc.start(now);
    osc.stop(now + aDec + 0.08);

    if (kickConfig.clickLevel > 0.01 && this.noiseBuffer) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1100;
      hp.Q.value = -3.0103;

      const clickGain = ctx.createGain();
      const clickVol = Math.max(0.001, kickConfig.clickLevel * masterVol * 0.45);
      clickGain.gain.setValueAtTime(clickVol, now);
      clickGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.02);

      noiseSrc.connect(hp);
      hp.connect(clickGain);
      clickGain.connect(dryOut);
      if (wetOut) clickGain.connect(wetOut);

      noiseSrc.onended = () => {
        [noiseSrc, hp, clickGain].forEach((n) => {
          try {
            n.disconnect();
          } catch {
            // Ignore
          }
        });
      };

      noiseSrc.start(now);
      noiseSrc.stop(now + 0.04);
    }
  }

  private getDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
    const cached = this.curveCache.get(amount);
    if (cached) return cached;

    const n = 2048;
    const curve = new Float32Array(new ArrayBuffer(n * 4));
    const deg = Math.PI / 180;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    this.curveCache.set(amount, curve);
    return curve;
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private buildReverbImpulse(ctx: AudioContext, config: ReverbConfig): AudioBuffer {
    const rate = ctx.sampleRate;
    const decaySec = Math.min(8, Math.max(0.2, config.decay));
    const preDelaySec = Math.min(0.2, Math.max(0, config.preDelay / 1000));
    const length = Math.max(128, Math.floor(rate * (decaySec + preDelaySec)));
    const impulse = ctx.createBuffer(2, length, rate);
    const left = impulse.getChannelData(0);
    const right = impulse.getChannelData(1);

    const startSample = Math.floor(preDelaySec * rate);
    const dt = 1 / rate;
    const rc = 1 / (2 * Math.PI * Math.max(400, config.damping));
    const alpha = dt / (rc + dt);
    const density = Math.max(0.05, config.diffusion);

    let l1 = 0;
    let r1 = 0;
    for (let i = startSample; i < length; i++) {
      const n = (i - startSample) / Math.max(1, length - startSample);
      const env = Math.pow(1 - n, 3);
      let vL = 0;
      let vR = 0;
      if (Math.random() < density) {
        vL = (Math.random() * 2 - 1) * env;
        vR = (Math.random() * 2 - 1) * env;
      }
      l1 += alpha * (vL - l1);
      r1 += alpha * (vR - r1);
      left[i] = l1;
      right[i] = r1;
    }
    return impulse;
  }
}
