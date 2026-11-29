import { audioArbiter, createAudioContext } from '../../../services/audioArbiter';
import {
  HEADROOM_SCALER,
  KickConfig,
  LATTICE_CHANNELS,
  ReverbConfig
} from './planetaryTypes';

interface OscillatorVoice {
  l: OscillatorNode;
  r: OscillatorNode;
  g: GainNode;
}

/**
 * Pure TypeScript Web Audio synthesizer engine for the Planetary Phase Lock console.
 * Decoupled from React render cycles; registered with the global AudioArbiter.
 */
export class PlanetaryAudioEngine {
  private ctx: AudioContext | null = null;
  private voices = new Map<string, OscillatorVoice>();
  private reverbNode: ConvolverNode | null = null;
  private reverbModLfo: OscillatorNode | null = null;
  private reverbModGain: GainNode | null = null;
  private filterNode: BiquadFilterNode | null = null;
  private wetGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private curveCache = new Map<number, Float32Array<ArrayBuffer>>();
  private reverbRebuildTimer: ReturnType<typeof setTimeout> | null = null;
  private masterBus: GainNode | null = null;

  public get isRunning(): boolean {
    return this.ctx !== null && this.ctx.state !== 'closed';
  }

  public get currentTime(): number {
    return this.ctx ? this.ctx.currentTime : performance.now() / 1000;
  }

  public start(reverbConfig: ReverbConfig, binauralFreqs: Record<string, number>): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const ctx = createAudioContext();
    if (!ctx) return;
    this.ctx = ctx;

    audioArbiter.claim('planetary_tuner', 'SYNTH');

    this.noiseBuffer = this.buildNoiseBuffer(ctx);

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 12;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    limiter.connect(ctx.destination);

    const masterBus = ctx.createGain();
    masterBus.gain.value = 1.0;
    this.masterBus = masterBus;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1800;
    filter.Q.value = 0.7;
    this.filterNode = filter;

    masterBus.connect(filter);
    filter.connect(limiter);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.buildReverbImpulse(ctx, reverbConfig);
    this.reverbNode = reverb;

    const modDelay = ctx.createDelay();
    modDelay.delayTime.value = 0.01;

    const modLfo = ctx.createOscillator();
    modLfo.type = 'sine';
    modLfo.frequency.value = 0.5;
    const modGain = ctx.createGain();
    modGain.gain.value = reverbConfig.modulation * 0.005;
    modLfo.connect(modGain);
    modGain.connect(modDelay.delayTime);
    modLfo.start();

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

    // True stereo binaural routing (Left osc -> L channel, Right osc -> R channel)
    LATTICE_CHANNELS.forEach((ch) => {
      const gain = ctx.createGain();
      gain.gain.value = 0;

      const oscL = ctx.createOscillator();
      const oscR = ctx.createOscillator();
      oscL.type = 'sine';
      oscR.type = 'sine';

      const base = ch.freq * 32;
      const beat = binauralFreqs[ch.type] ?? ch.binauralBeat;
      oscL.frequency.value = base;
      oscR.frequency.value = base + beat;

      const panL = ctx.createStereoPanner();
      panL.pan.value = -0.85;
      const panR = ctx.createStereoPanner();
      panR.pan.value = 0.85;

      oscL.connect(panL);
      oscR.connect(panR);
      panL.connect(gain);
      panR.connect(gain);
      gain.connect(dry);
      gain.connect(reverb);

      oscL.start();
      oscR.start();

      this.voices.set(ch.id, { l: oscL, r: oscR, g: gain });
    });
  }

  public stop(): void {
    if (this.reverbRebuildTimer) {
      clearTimeout(this.reverbRebuildTimer);
      this.reverbRebuildTimer = null;
    }

    this.voices.forEach((v) => {
      try {
        v.l.stop();
        v.r.stop();
        v.l.disconnect();
        v.r.disconnect();
        v.g.disconnect();
      } catch {
        // Ignore
      }
    });
    this.voices.clear();

    try {
      this.reverbModLfo?.stop();
      this.reverbModLfo?.disconnect();
    } catch {
      // Ignore
    }
    this.reverbModLfo = null;
    this.reverbModGain = null;
    this.reverbNode = null;
    this.filterNode = null;
    this.masterBus = null;
    this.wetGain = null;
    this.dryGain = null;

    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }

    audioArbiter.release('planetary_tuner');
  }

  /** Smoothly ramp the master bus (used by the session fade-out timer). */
  public setMasterLevel(level: number, timeConstant = 0.3): void {
    if (!this.ctx || !this.masterBus) return;
    this.masterBus.gain.setTargetAtTime(Math.max(0, Math.min(1, level)), this.ctx.currentTime, Math.max(0.01, timeConstant));
  }

  public updateReverb(config: ReverbConfig): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.wetGain) {
      this.wetGain.gain.setTargetAtTime(config.wetness, now, 0.08);
    }
    if (this.reverbModGain) {
      this.reverbModGain.gain.setTargetAtTime(config.modulation * 0.005, now, 0.08);
    }

    // Debounce impulse buffer rebuild so dragging sliders never stalls the main thread
    if (this.reverbRebuildTimer) clearTimeout(this.reverbRebuildTimer);
    this.reverbRebuildTimer = setTimeout(() => {
      if (this.ctx && this.reverbNode) {
        this.reverbNode.buffer = this.buildReverbImpulse(this.ctx, config);
      }
    }, 120);
  }

  public updateBinauralBeats(binauralFreqs: Record<string, number>): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.voices.forEach((nodes, id) => {
      const ch = LATTICE_CHANNELS.find((c) => c.id === id);
      if (!ch) return;
      const beat = binauralFreqs[ch.type] ?? ch.binauralBeat;
      nodes.r.frequency.setTargetAtTime(ch.freq * 32 + beat, now, 0.08);
    });
  }

  public updateAperture(coherence: number, active: boolean): void {
    if (!this.ctx || !this.filterNode) return;
    const norm = Math.max(0, Math.min(1, coherence / 100));
    const cutoff = active ? 300 + Math.pow(norm, 2.5) * 14700 : 20000;
    this.filterNode.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.5);
  }

  public updateVoiceGates(
    winnerId: string | null,
    volumes: Record<string, number>,
    attackTime: number,
    releaseTime: number
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.voices.forEach((node, id) => {
      const isWinner = id === winnerId;
      const target = isWinner ? (volumes[id] ?? 0.5) * HEADROOM_SCALER : 0;
      node.g.gain.setTargetAtTime(target, now, isWinner ? Math.max(0.02, attackTime) : Math.max(0.05, releaseTime));
    });
  }

  public silenceAllVoices(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.voices.forEach((node) => {
      node.g.gain.setTargetAtTime(0, now, 0.35);
    });
  }

  /**
   * Schedule one cardiac kick. `when` is an AudioContext time (defaults to now) so the
   * look-ahead conductor can place beats sample-accurately, independent of rendering.
   */
  public triggerKick(kickConfig: KickConfig, volume: number, muted: boolean, when?: number): void {
    if (!this.ctx || !this.dryGain || !this.reverbNode || muted) return;
    const ctx = this.ctx;
    const now = Math.max(ctx.currentTime, when ?? ctx.currentTime);
    const masterVol = Math.max(0.001, volume * 0.78);

    const osc = ctx.createOscillator();
    osc.type = kickConfig.waveType;

    const oscGain = ctx.createGain();
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = kickConfig.lpfCutoff;
    lpf.Q.value = 1.0;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.getDistortionCurve(Math.round(kickConfig.saturation));
    shaper.oversample = '2x';

    osc.connect(oscGain);
    oscGain.connect(lpf);
    lpf.connect(shaper);
    shaper.connect(this.dryGain);
    shaper.connect(this.reverbNode);

    osc.frequency.setValueAtTime(Math.max(25, kickConfig.pitchStart), now);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, kickConfig.baseFreq),
      now + Math.max(0.01, kickConfig.pitchDecay)
    );

    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(masterVol, now + Math.max(0.002, kickConfig.ampAttack));
    oscGain.gain.exponentialRampToValueAtTime(0.0008, now + Math.max(0.05, kickConfig.ampDecay));

    osc.start(now);
    osc.stop(now + kickConfig.ampDecay + 0.08);

    if (kickConfig.clickLevel > 0.01 && this.noiseBuffer) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1100;

      const clickGain = ctx.createGain();
      const clickVol = Math.max(0.001, kickConfig.clickLevel * masterVol * 0.45);
      clickGain.gain.setValueAtTime(clickVol, now);
      clickGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.02);

      noiseSrc.connect(hp);
      hp.connect(clickGain);
      clickGain.connect(this.dryGain);
      clickGain.connect(this.reverbNode);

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
