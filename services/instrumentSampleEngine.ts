/**
 * CC0 Acoustic Multi-Sample Instrument Engine
 * Plays studio-recorded Versilian Studios (VSCO-2-CE / VCSL, CC0 1.0 Universal)
 * pitch-mapped acoustic instruments through the breath-modulated ambient bus,
 * stereo tape echo, and velvet hall reverb:
 *  - Intimate Upright Piano (7 zones, pp velocity)
 *  - Bowed Cello Section (6 zones, soft sustained vibrato)
 *  - Warm Violin Ensemble (4 zones, soft sustained vibrato)
 *  - Concert Harp (5 zones, mezzo-forte natural decay)
 *  - Bowed Wine Glass (4 zones, slow sustained harmonics)
 */

export type SampledInstrumentId =
  | 'chamber_strings'
  | 'upright_piano'
  | 'bowed_cello'
  | 'concert_harp'
  | 'bowed_glass'
  | 'concert_marimba'
  | 'concert_vibraphone'
  | 'bowed_vibraphone'
  | 'warm_flute'
  | 'warm_clarinet'
  | 'muted_horn'
  | 'bowed_contrabass'
  | 'dan_tranh'
  | 'kalimba'
  | 'hand_chimes';

export interface SamplePitchZone {
  filename: string;
  rootHz: number;
  gainTrim: number;
  sustained: boolean;
}

export const INSTRUMENT_ZONE_BANKS: Record<
  | 'upright_piano'
  | 'bowed_cello'
  | 'violin_section'
  | 'concert_harp'
  | 'bowed_glass'
  | 'concert_marimba'
  | 'concert_vibraphone'
  | 'bowed_vibraphone'
  | 'warm_flute'
  | 'warm_clarinet'
  | 'muted_horn'
  | 'bowed_contrabass'
  | 'dan_tranh'
  | 'kalimba'
  | 'hand_chimes',
  readonly SamplePitchZone[]
> = {
  upright_piano: [
    { filename: 'piano_c2.mp3', rootHz: 65.406, gainTrim: 0.96, sustained: false },
    { filename: 'piano_g2.mp3', rootHz: 97.999, gainTrim: 0.96, sustained: false },
    { filename: 'piano_c3.mp3', rootHz: 130.813, gainTrim: 0.94, sustained: false },
    { filename: 'piano_g3.mp3', rootHz: 195.998, gainTrim: 0.92, sustained: false },
    { filename: 'piano_c4.mp3', rootHz: 261.626, gainTrim: 0.90, sustained: false },
    { filename: 'piano_g4.mp3', rootHz: 391.995, gainTrim: 0.86, sustained: false },
    { filename: 'piano_c5.mp3', rootHz: 523.251, gainTrim: 0.82, sustained: false }
  ],
  bowed_cello: [
    { filename: 'cello_c2.mp3', rootHz: 65.406, gainTrim: 0.94, sustained: true },
    { filename: 'cello_g2.mp3', rootHz: 97.999, gainTrim: 0.94, sustained: true },
    { filename: 'cello_d3.mp3', rootHz: 146.832, gainTrim: 0.92, sustained: true },
    { filename: 'cello_a3.mp3', rootHz: 220.0, gainTrim: 0.90, sustained: true },
    { filename: 'cello_c4.mp3', rootHz: 261.626, gainTrim: 0.88, sustained: true },
    { filename: 'cello_g4.mp3', rootHz: 391.995, gainTrim: 0.86, sustained: true }
  ],
  violin_section: [
    { filename: 'violin_g3.mp3', rootHz: 195.998, gainTrim: 0.88, sustained: true },
    { filename: 'violin_d4.mp3', rootHz: 293.665, gainTrim: 0.86, sustained: true },
    { filename: 'violin_a4.mp3', rootHz: 440.0, gainTrim: 0.84, sustained: true },
    { filename: 'violin_e5.mp3', rootHz: 659.255, gainTrim: 0.80, sustained: true }
  ],
  concert_harp: [
    { filename: 'harp_c3.mp3', rootHz: 130.813, gainTrim: 0.94, sustained: false },
    { filename: 'harp_g3.mp3', rootHz: 195.998, gainTrim: 0.92, sustained: false },
    { filename: 'harp_d4.mp3', rootHz: 293.665, gainTrim: 0.90, sustained: false },
    { filename: 'harp_a4.mp3', rootHz: 440.0, gainTrim: 0.86, sustained: false },
    { filename: 'harp_e5.mp3', rootHz: 659.255, gainTrim: 0.82, sustained: false }
  ],
  bowed_glass: [
    { filename: 'glass_ds4.mp3', rootHz: 311.127, gainTrim: 0.78, sustained: true },
    { filename: 'glass_fs4.mp3', rootHz: 369.994, gainTrim: 0.78, sustained: true },
    { filename: 'glass_as4.mp3', rootHz: 466.164, gainTrim: 0.76, sustained: true },
    { filename: 'glass_d5.mp3', rootHz: 587.33, gainTrim: 0.74, sustained: true }
  ],
  concert_marimba: [
    { filename: 'marimba_g2.mp3', rootHz: 195.998, gainTrim: 0.92, sustained: false },
    { filename: 'marimba_f3.mp3', rootHz: 349.228, gainTrim: 0.90, sustained: false },
    { filename: 'marimba_c4.mp3', rootHz: 523.251, gainTrim: 0.86, sustained: false },
    { filename: 'marimba_g4.mp3', rootHz: 783.991, gainTrim: 0.82, sustained: false }
  ],
  concert_vibraphone: [
    { filename: 'vibe_c3.mp3', rootHz: 261.626, gainTrim: 0.88, sustained: false },
    { filename: 'vibe_g3.mp3', rootHz: 391.995, gainTrim: 0.86, sustained: false },
    { filename: 'vibe_d4.mp3', rootHz: 587.33, gainTrim: 0.84, sustained: false },
    { filename: 'vibe_a4.mp3', rootHz: 880.0, gainTrim: 0.80, sustained: false }
  ],
  bowed_vibraphone: [
    { filename: 'bowedvibe_e3.mp3', rootHz: 329.628, gainTrim: 0.80, sustained: true },
    { filename: 'bowedvibe_g3.mp3', rootHz: 391.995, gainTrim: 0.80, sustained: true },
    { filename: 'bowedvibe_d4.mp3', rootHz: 587.33, gainTrim: 0.78, sustained: true },
    { filename: 'bowedvibe_a4.mp3', rootHz: 880.0, gainTrim: 0.74, sustained: true }
  ],
  warm_flute: [
    { filename: 'flute_c4.mp3', rootHz: 261.626, gainTrim: 0.84, sustained: true },
    { filename: 'flute_e4.mp3', rootHz: 329.628, gainTrim: 0.84, sustained: true },
    { filename: 'flute_a4.mp3', rootHz: 440.0, gainTrim: 0.80, sustained: true },
    { filename: 'flute_e5.mp3', rootHz: 659.255, gainTrim: 0.76, sustained: true }
  ],
  warm_clarinet: [
    { filename: 'clarinet_d3.mp3', rootHz: 146.832, gainTrim: 0.88, sustained: true },
    { filename: 'clarinet_as3.mp3', rootHz: 233.082, gainTrim: 0.86, sustained: true },
    { filename: 'clarinet_f4.mp3', rootHz: 349.228, gainTrim: 0.84, sustained: true },
    { filename: 'clarinet_d5.mp3', rootHz: 587.33, gainTrim: 0.78, sustained: true }
  ],
  muted_horn: [
    { filename: 'horn_as2.mp3', rootHz: 116.541, gainTrim: 0.88, sustained: true },
    { filename: 'horn_f3.mp3', rootHz: 174.614, gainTrim: 0.86, sustained: true },
    { filename: 'horn_c4.mp3', rootHz: 261.626, gainTrim: 0.84, sustained: true },
    { filename: 'horn_gs4.mp3', rootHz: 415.305, gainTrim: 0.80, sustained: true }
  ],
  bowed_contrabass: [
    { filename: 'contrabass_e1.mp3', rootHz: 82.407, gainTrim: 0.96, sustained: true },
    { filename: 'contrabass_a1.mp3', rootHz: 110.0, gainTrim: 0.94, sustained: true },
    { filename: 'contrabass_e2.mp3', rootHz: 164.814, gainTrim: 0.92, sustained: true },
    { filename: 'contrabass_b2.mp3', rootHz: 246.942, gainTrim: 0.90, sustained: true }
  ],
  dan_tranh: [
    { filename: 'zither_cs3.mp3', rootHz: 277.183, gainTrim: 0.88, sustained: false },
    { filename: 'zither_fs3.mp3', rootHz: 369.994, gainTrim: 0.86, sustained: false },
    { filename: 'zither_b3.mp3', rootHz: 493.883, gainTrim: 0.84, sustained: false },
    { filename: 'zither_fs4.mp3', rootHz: 739.989, gainTrim: 0.80, sustained: false }
  ],
  kalimba: [
    { filename: 'kalimba_b2.mp3', rootHz: 246.942, gainTrim: 0.88, sustained: false },
    { filename: 'kalimba_fs3.mp3', rootHz: 382.05, gainTrim: 0.86, sustained: false },
    { filename: 'kalimba_a4.mp3', rootHz: 431.32, gainTrim: 0.84, sustained: false },
    { filename: 'kalimba_cs4.mp3', rootHz: 554.365, gainTrim: 0.82, sustained: false }
  ],
  hand_chimes: [
    { filename: 'chimes_c3.mp3', rootHz: 261.626, gainTrim: 0.82, sustained: false },
    { filename: 'chimes_gs3.mp3', rootHz: 415.305, gainTrim: 0.80, sustained: false },
    { filename: 'chimes_a4.mp3', rootHz: 440.0, gainTrim: 0.78, sustained: false },
    { filename: 'chimes_d4.mp3', rootHz: 587.33, gainTrim: 0.76, sustained: false }
  ]
};

export const ALL_INSTRUMENT_SAMPLE_FILES: readonly string[] = [
  ...INSTRUMENT_ZONE_BANKS.upright_piano.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.bowed_cello.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.violin_section.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.concert_harp.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.bowed_glass.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.concert_marimba.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.concert_vibraphone.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.bowed_vibraphone.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.warm_flute.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.warm_clarinet.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.muted_horn.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.bowed_contrabass.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.dan_tranh.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.kalimba.map((z) => z.filename),
  ...INSTRUMENT_ZONE_BANKS.hand_chimes.map((z) => z.filename)
];

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

/**
 * Resolves instrument multi-sample URLs safely under root or subpath deployments (e.g. GitHub Pages).
 */
export function resolveInstrumentAssetUrl(filename: string, baseOverride?: string): string {
  if (!filename) return '';
  const rawBase =
    baseOverride ?? (typeof document !== 'undefined' && document.baseURI ? document.baseURI : '');
  if (rawBase) {
    try {
      const normalized =
        rawBase.endsWith('/') || /\.html?($|[?#])/i.test(rawBase) ? rawBase : `${rawBase}/`;
      return new URL(`audio/instruments/${filename}`, normalized).toString();
    } catch {
      // fall through
    }
  }
  return `/audio/instruments/${filename}`;
}

export function resolveZonesForInstrument(
  id: SampledInstrumentId,
  targetHz: number
): readonly SamplePitchZone[] {
  if (id === 'chamber_strings') {
    return targetHz < 235
      ? INSTRUMENT_ZONE_BANKS.bowed_cello
      : INSTRUMENT_ZONE_BANKS.violin_section;
  }
  return INSTRUMENT_ZONE_BANKS[id];
}

export function selectNearestPitchZone(
  zones: readonly SamplePitchZone[],
  targetHz: number
): { zone: SamplePitchZone; playbackRate: number; semitoneShift: number } {
  const safeHz = Number.isFinite(targetHz) && targetHz > 16 ? targetHz : 220;
  let bestZone = zones[0];
  let bestDist = Infinity;

  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    const dist = Math.abs(Math.log2(safeHz / z.rootHz));
    if (dist < bestDist) {
      bestDist = dist;
      bestZone = z;
    }
  }

  const playbackRate = clamp(safeHz / bestZone.rootHz, 0.45, 2.2);
  const semitoneShift = 12 * Math.log2(playbackRate);
  return { zone: bestZone, playbackRate, semitoneShift };
}

export interface PlaySampledNoteOptions {
  ctx: AudioContext;
  instrument: SampledInstrumentId;
  targetHz: number;
  peakGain: number;
  attackSec: number;
  releaseSec: number;
  lpfHz: number;
  pan: number;
  delaySec: number;
  destBus: AudioNode;
  wetBus?: AudioNode | null;
  wetSend?: number;
  tapeSendBus?: AudioNode | null;
  tapeSend?: number;
  shimmerBus?: AudioNode | null;
  shimmerSend?: number;
  isShimmerGhost?: boolean;
  onCleanupReady?: (cleanup: () => void) => void;
}

export const MAX_CONCURRENT_SHIMMER_VOICES = 12;

export class InstrumentSampleEngine {
  private bufferCache = new Map<string, AudioBuffer>();
  private inflight = new Map<string, Promise<AudioBuffer | null>>();
  private activeCtx: AudioContext | null = null;
  private activeShimmerCount = 0;
  private cleanupsByCtx = new Map<AudioContext, Set<() => void>>();

  private registerCleanup(ctx: AudioContext, fn: () => void): () => void {
    let set = this.cleanupsByCtx.get(ctx);
    if (!set) {
      set = new Set();
      this.cleanupsByCtx.set(ctx, set);
    }
    set.add(fn);
    return () => {
      set?.delete(fn);
    };
  }

  public releaseContext(ctx: AudioContext): void {
    const set = this.cleanupsByCtx.get(ctx);
    if (!set) return;
    this.cleanupsByCtx.delete(ctx);
    set.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
  }

  detach() {
    if (this.activeCtx) {
      this.releaseContext(this.activeCtx);
    }
    this.activeCtx = null;
    this.activeShimmerCount = 0;
  }

  getActiveShimmerCount(): number {
    return this.activeShimmerCount;
  }

  preloadInstrument(ctx: AudioContext, id: SampledInstrumentId) {
    this.activeCtx = ctx;
    const files: readonly SamplePitchZone[] =
      id === 'chamber_strings'
        ? [...INSTRUMENT_ZONE_BANKS.bowed_cello, ...INSTRUMENT_ZONE_BANKS.violin_section]
        : INSTRUMENT_ZONE_BANKS[id];
    for (const z of files) {
      if (!this.bufferCache.has(z.filename) && !this.inflight.has(z.filename)) {
        void this.loadBuffer(ctx, z.filename);
      }
    }
  }

  private loadBuffer(ctx: AudioContext, filename: string): Promise<AudioBuffer | null> {
    this.activeCtx = ctx;
    const cached = this.bufferCache.get(filename);
    if (cached) return Promise.resolve(cached);

    const existing = this.inflight.get(filename);
    if (existing) return existing;

    const url = resolveInstrumentAssetUrl(filename);
    if (typeof fetch !== 'function' || !url) {
      return Promise.resolve(null);
    }

    const p = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((decoded) => {
        this.bufferCache.set(filename, decoded);
        this.inflight.delete(filename);
        return decoded;
      })
      .catch(() => {
        this.inflight.delete(filename);
        return null;
      });

    this.inflight.set(filename, p);
    return p;
  }

  playSampledNote(opts: PlaySampledNoteOptions): boolean {
    const { ctx, instrument, targetHz, peakGain, destBus } = opts;
    if (!ctx || peakGain <= 0.0005) return false;
    this.activeCtx = ctx;

    const safeHz = Number.isFinite(targetHz) && targetHz > 0 ? clamp(targetHz, 40, 3520) : 220;
    const safePeakGain = Number.isFinite(peakGain) ? peakGain : 0.05;
    const zones = resolveZonesForInstrument(instrument, safeHz);
    const { zone, playbackRate } = selectNearestPitchZone(zones, safeHz);
    const buffer = this.bufferCache.get(zone.filename);
    if (!buffer) {
      this.preloadInstrument(ctx, instrument);
      return false;
    }

    const effPeak = clamp(safePeakGain * zone.gainTrim, 0.0005, 0.9);
    const delaySec = Number.isFinite(opts.delaySec) ? Math.max(0, opts.delaySec) : 0;
    const safeLpfHz = Number.isFinite(opts.lpfHz) ? opts.lpfHz : 2400;
    const safePan = Number.isFinite(opts.pan) ? opts.pan : 0;
    const safeAtkOpt = Number.isFinite(opts.attackSec) && opts.attackSec > 0 ? opts.attackSec : 0.02;
    const safeRelOpt = Number.isFinite(opts.releaseSec) && opts.releaseSec > 0 ? opts.releaseSec : 2.0;
    const t0 = ctx.currentTime + delaySec;

    // Zero-warble +12 st octave ghost voice routed strictly 100% wet into shimmerBus
    if (
      !opts.isShimmerGhost &&
      opts.shimmerBus &&
      Number.isFinite(opts.shimmerSend ?? 0) &&
      (opts.shimmerSend ?? 0) > 0.015 &&
      this.activeShimmerCount < MAX_CONCURRENT_SHIMMER_VOICES
    ) {
      const octHz = clamp(safeHz * 2.0, 180, 1320);
      this.activeShimmerCount++;
      // Keep ghost voice linear and control shimmer mix exclusively via shimmerGain (no x^2 scaling)
      const okGhost = this.playSampledNote({
        ctx,
        instrument,
        targetHz: octHz,
        peakGain: effPeak * 0.40,
        attackSec: Math.max(0.85, safeAtkOpt),
        releaseSec: Math.max(2.6, safeRelOpt),
        lpfHz: Math.min(2400, safeLpfHz),
        pan: -safePan * 0.6,
        delaySec: delaySec + 0.08,
        destBus: opts.shimmerBus,
        isShimmerGhost: true,
        onCleanupReady: opts.onCleanupReady
      });
      if (!okGhost) {
        this.activeShimmerCount = Math.max(0, this.activeShimmerCount - 1);
      }
    }

    // Subtle deterministic pitch dispersion (+/- 1.2 cents) keeps layered chords alive
    const detuneCents = Math.sin(safeHz * 13.7 + delaySec * 19.3) * 1.2;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(clamp(safeLpfHz, 260, 8500), t0);
    lpf.Q.setValueAtTime(-3.0103, t0);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(safePan, -0.78, 0.78), t0);

    lpf.connect(panner);
    panner.connect(destBus);

    let wetG: GainNode | null = null;
    if (opts.wetBus && (opts.wetSend ?? 0) > 0.002) {
      wetG = ctx.createGain();
      wetG.gain.setValueAtTime(clamp(opts.wetSend ?? 0, 0, 0.85), t0);
      panner.connect(wetG);
      wetG.connect(opts.wetBus);
    }

    let tapeG: GainNode | null = null;
    if (opts.tapeSendBus && (opts.tapeSend ?? 0) > 0.002) {
      tapeG = ctx.createGain();
      tapeG.gain.setValueAtTime(clamp(opts.tapeSend ?? 0, 0, 0.85), t0);
      panner.connect(tapeG);
      tapeG.connect(opts.tapeSendBus);
    }

    const strokeDur = Math.max(0.5, (buffer.duration / playbackRate) - 0.14);

    if (!zone.sustained) {
      const targetDur = Math.max(0.45, Math.min(strokeDur, safeAtkOpt + safeRelOpt));
      const atk = Math.max(0.006, Math.min(safeAtkOpt, targetDur * 0.35));
      const tailFade = Math.min(1.4, Math.max(0.35, targetDur * 0.38));

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.setValueAtTime(playbackRate, t0);
      src.detune.setValueAtTime(detuneCents, t0);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(effPeak, t0 + atk);
      const holdUntil = Math.max(t0 + atk + 0.02, t0 + targetDur - tailFade);
      g.gain.setValueAtTime(effPeak, holdUntil);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + targetDur);

      src.connect(g);
      g.connect(lpf);
      let cleaned = false;
      let unregister: (() => void) | null = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        unregister?.();
        if (opts.isShimmerGhost) {
          this.activeShimmerCount = Math.max(0, this.activeShimmerCount - 1);
        }
        try {
          src.disconnect();
          g.disconnect();
          lpf.disconnect();
          panner.disconnect();
          wetG?.disconnect();
          tapeG?.disconnect();
        } catch {
          // ignore
        }
      };
      unregister = this.registerCleanup(ctx, cleanup);
      opts.onCleanupReady?.(cleanup);
      src.onended = cleanup;
      src.start(t0, 0, targetDur * playbackRate + 0.08);
      return true;
    }

    // Sustained bowed instruments (cello, violin, bowed glass) crossfade two strokes seamlessly
    const totalDur = Math.max(0.9, safeAtkOpt + safeRelOpt);
    const needsDivisiOverlap = totalDur > strokeDur + 0.3 && buffer.duration > 1.8;

    if (!needsDivisiOverlap) {
      const dur = Math.min(strokeDur, totalDur);
      const atk = Math.max(0.04, Math.min(safeAtkOpt, dur * 0.45));
      const rel = Math.max(0.35, Math.min(safeRelOpt, dur - atk));

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.setValueAtTime(playbackRate, t0);
      src.detune.setValueAtTime(detuneCents, t0);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(effPeak, t0 + atk);
      const releaseStart = Math.max(t0 + atk + 0.02, t0 + dur - rel);
      g.gain.setValueAtTime(effPeak, releaseStart);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      src.connect(g);
      g.connect(lpf);
      let cleaned = false;
      let unregister: (() => void) | null = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        unregister?.();
        if (opts.isShimmerGhost) {
          this.activeShimmerCount = Math.max(0, this.activeShimmerCount - 1);
        }
        try {
          src.disconnect();
          g.disconnect();
          lpf.disconnect();
          panner.disconnect();
          wetG?.disconnect();
          tapeG?.disconnect();
        } catch {
          // ignore
        }
      };
      unregister = this.registerCleanup(ctx, cleanup);
      opts.onCleanupReady?.(cleanup);
      src.onended = cleanup;
      src.start(t0, 0, dur * playbackRate + 0.08);
      return true;
    }

    const xfade = 1.5;
    const xfadeStart = t0 + Math.max(1.2, strokeDur - 1.6);
    const stroke1End = xfadeStart + xfade;
    const offset2Sec = 0.45;
    const maxStroke2Dur = Math.max(1.0, (buffer.duration - offset2Sec - 0.08) / playbackRate);
    const stroke2End = Math.min(t0 + totalDur, xfadeStart + maxStroke2Dur);
    const stroke2Dur = Math.max(0.9, stroke2End - xfadeStart);

    const src1 = ctx.createBufferSource();
    src1.buffer = buffer;
    src1.playbackRate.setValueAtTime(playbackRate, t0);
    src1.detune.setValueAtTime(detuneCents, t0);

    const g1 = ctx.createGain();
    const atk1 = Math.max(0.08, Math.min(safeAtkOpt, (xfadeStart - t0) * 0.75));
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.linearRampToValueAtTime(effPeak, t0 + atk1);
    g1.gain.setValueAtTime(effPeak, xfadeStart);
    g1.gain.linearRampToValueAtTime(0.0001, stroke1End);

    const src2 = ctx.createBufferSource();
    src2.buffer = buffer;
    src2.playbackRate.setValueAtTime(playbackRate, xfadeStart);
    src2.detune.setValueAtTime(-detuneCents, xfadeStart);

    const g2 = ctx.createGain();
    const xfadeInDone = Math.min(xfadeStart + xfade, stroke2End - 0.45);
    const tailFade = Math.min(safeRelOpt * 0.65, Math.max(0.5, stroke2Dur * 0.42));
    const fade2OutStart = Math.max(xfadeInDone + 0.05, stroke2End - tailFade);
    g2.gain.setValueAtTime(0.0001, xfadeStart);
    g2.gain.linearRampToValueAtTime(effPeak, xfadeInDone);
    g2.gain.setValueAtTime(effPeak, fade2OutStart);
    g2.gain.exponentialRampToValueAtTime(0.0001, stroke2End);

    src1.connect(g1);
    g1.connect(lpf);
    src2.connect(g2);
    g2.connect(lpf);

    let cleaned1 = false;
    let unregister1: (() => void) | null = null;
    const cleanup1 = () => {
      if (cleaned1) return;
      cleaned1 = true;
      unregister1?.();
      try {
        src1.disconnect();
        g1.disconnect();
      } catch {
        // ignore
      }
    };
    unregister1 = this.registerCleanup(ctx, cleanup1);
    opts.onCleanupReady?.(cleanup1);
    src1.onended = cleanup1;

    let cleaned2 = false;
    let unregister2: (() => void) | null = null;
    const cleanup2 = () => {
      if (cleaned2) return;
      cleaned2 = true;
      unregister2?.();
      if (opts.isShimmerGhost) {
        this.activeShimmerCount = Math.max(0, this.activeShimmerCount - 1);
      }
      try {
        src2.disconnect();
        g2.disconnect();
        lpf.disconnect();
        panner.disconnect();
        wetG?.disconnect();
        tapeG?.disconnect();
      } catch {
        // ignore
      }
    };
    unregister2 = this.registerCleanup(ctx, cleanup2);
    opts.onCleanupReady?.(cleanup2);
    src2.onended = cleanup2;

    src1.start(t0, 0, Math.min(buffer.duration, (stroke1End - t0) * playbackRate + 0.08));
    src2.start(xfadeStart, offset2Sec, Math.min(buffer.duration - offset2Sec, stroke2Dur * playbackRate + 0.08));
    return true;
  }
}
