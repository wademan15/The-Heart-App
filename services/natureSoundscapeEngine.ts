/**
 * Independent CC0 / Public Domain Nature & Animal Soundscape Engine
 * Runs alongside AlienMeditativeAudioEngine on isolated stereo buses with:
 *  - Lazy on-demand fetching & session byte caching (zero initial bundle overhead)
 *  - Dual-Deck equal-power crossfade looper with 4.0 s look-ahead scheduling (zero MP3 loop clicks)
 *  - Spaced Solo Wildlife scheduler for pelagic/woodland/lake calls (non-repeating stereo calls)
 *  - Strict in-flight AbortController + monotonic loadSeq guards (zero ghost audio on fast switching)
 */

export type AlienNatureSound =
  | 'off'
  | 'ocean_surf'
  | 'gentle_rain'
  | 'forest_wind'
  | 'mountain_brook'
  | 'crackling_hearth'
  | 'rain_thunder';

export type AlienAnimalSound =
  | 'off'
  | 'whale_song'
  | 'cat_purr'
  | 'songbirds'
  | 'night_crickets'
  | 'owl_hoot'
  | 'loon_call'
  | 'frogs_pond';

export type SoundscapePlaybackMode = 'loop' | 'spaced';

export interface SoundscapeTrackMeta<T extends string> {
  id: T;
  label: string;
  vibe: string;
  filename: string;
  playbackMode: SoundscapePlaybackMode;
  wetSend: number;
  lpfHz: number;
  gainTrim: number;
}

export interface SoundscapeLoadingState {
  nature: boolean;
  animal: boolean;
}

export interface SoundscapeLayerConfig {
  natureSound: AlienNatureSound;
  natureVolume: number;
  natureBreathSync: boolean;
  animalSound: AlienAnimalSound;
  animalVolume: number;
}

export const ALIEN_NATURE_SOUNDS: readonly SoundscapeTrackMeta<AlienNatureSound>[] = [
  {
    id: 'off',
    label: 'Off',
    vibe: 'Silence nature ambience',
    filename: '',
    playbackMode: 'loop',
    wetSend: 0,
    lpfHz: 9000,
    gainTrim: 0
  },
  {
    id: 'ocean_surf',
    label: 'Ocean Surf',
    vibe: 'Rolling coastal shore swells',
    filename: 'ocean_surf.mp3',
    playbackMode: 'loop',
    wetSend: 0.16,
    lpfHz: 8500,
    gainTrim: 0.92
  },
  {
    id: 'gentle_rain',
    label: 'Gentle Rain',
    vibe: 'Soft steady rainfall',
    filename: 'gentle_rain.mp3',
    playbackMode: 'loop',
    wetSend: 0.14,
    lpfHz: 9200,
    gainTrim: 0.90
  },
  {
    id: 'forest_wind',
    label: 'Forest Wind',
    vibe: 'Breeze through high pines',
    filename: 'forest_wind.mp3',
    playbackMode: 'loop',
    wetSend: 0.18,
    lpfHz: 8000,
    gainTrim: 0.95
  },
  {
    id: 'mountain_brook',
    label: 'Mountain Brook',
    vibe: 'Water flowing over stone',
    filename: 'mountain_brook.mp3',
    playbackMode: 'loop',
    wetSend: 0.16,
    lpfHz: 9600,
    gainTrim: 0.88
  },
  {
    id: 'crackling_hearth',
    label: 'Crackling Hearth',
    vibe: 'Warm ember wood fire',
    filename: 'crackling_hearth.mp3',
    playbackMode: 'loop',
    wetSend: 0.12,
    lpfHz: 8200,
    gainTrim: 0.92
  },
  {
    id: 'rain_thunder',
    label: 'Rain & Thunder',
    vibe: 'Warm rain with far thunder',
    filename: 'rain_thunder.mp3',
    playbackMode: 'loop',
    wetSend: 0.20,
    lpfHz: 8800,
    gainTrim: 0.92
  }
];

export const ALIEN_ANIMAL_SOUNDS: readonly SoundscapeTrackMeta<AlienAnimalSound>[] = [
  {
    id: 'off',
    label: 'Off',
    vibe: 'Silence wildlife layer',
    filename: '',
    playbackMode: 'loop',
    wetSend: 0,
    lpfHz: 9000,
    gainTrim: 0
  },
  {
    id: 'whale_song',
    label: 'Whale Song',
    vibe: 'Deep ocean humpback calls',
    filename: 'whale_song.mp3',
    playbackMode: 'spaced',
    wetSend: 0.34,
    lpfHz: 6800,
    gainTrim: 0.96
  },
  {
    id: 'cat_purr',
    label: 'Cat Purr',
    vibe: 'Warm vagal feline purr',
    filename: 'cat_purr.mp3',
    playbackMode: 'loop',
    wetSend: 0.08,
    lpfHz: 5400,
    gainTrim: 0.98
  },
  {
    id: 'songbirds',
    label: 'Dawn Songbirds',
    vibe: 'Woodland morning birdsong',
    filename: 'songbirds.mp3',
    playbackMode: 'loop',
    wetSend: 0.24,
    lpfHz: 10500,
    gainTrim: 0.86
  },
  {
    id: 'night_crickets',
    label: 'Night Crickets',
    vibe: 'Twilight meadow insect chorus',
    filename: 'night_crickets.mp3',
    playbackMode: 'loop',
    wetSend: 0.18,
    lpfHz: 10200,
    gainTrim: 0.84
  },
  {
    id: 'owl_hoot',
    label: 'Night Owl',
    vibe: 'Quiet woodland tawny owl calls',
    filename: 'owl_hoot.mp3',
    playbackMode: 'spaced',
    wetSend: 0.32,
    lpfHz: 7800,
    gainTrim: 0.96
  },
  {
    id: 'loon_call',
    label: 'Lake Loon',
    vibe: 'Still lake wild loon calls',
    filename: 'loon_call.mp3',
    playbackMode: 'spaced',
    wetSend: 0.34,
    lpfHz: 8600,
    gainTrim: 0.94
  },
  {
    id: 'frogs_pond',
    label: 'Pond Frogs',
    vibe: 'Calm evening wetland frogs',
    filename: 'frogs_pond.mp3',
    playbackMode: 'loop',
    wetSend: 0.22,
    lpfHz: 8800,
    gainTrim: 0.90
  }
];

export const ALIEN_NATURE_SOUND_MAP: Record<AlienNatureSound, SoundscapeTrackMeta<AlienNatureSound>> =
  ALIEN_NATURE_SOUNDS.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<AlienNatureSound, SoundscapeTrackMeta<AlienNatureSound>>
  );

export const ALIEN_ANIMAL_SOUND_MAP: Record<AlienAnimalSound, SoundscapeTrackMeta<AlienAnimalSound>> =
  ALIEN_ANIMAL_SOUNDS.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<AlienAnimalSound, SoundscapeTrackMeta<AlienAnimalSound>>
  );

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function resolveSoundscapeAssetUrl(filename: string): string {
  if (!filename) return '';
  const env = (import.meta as unknown as { env?: { BASE_URL?: string } })?.env;
  const rawBase = env?.BASE_URL ?? '/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return `${base}audio/soundscapes/${filename}`;
}

/**
 * Strips MP3 encoder priming/padding silence so dual-deck looping never hits empty frames.
 */
export function computeTrimmedLoopBounds(
  samples: Float32Array,
  sampleRate: number,
  threshold = 0.001
): { startSec: number; endSec: number } {
  const sr = Math.max(8000, sampleRate || 44100);
  const len = samples.length;
  if (len === 0) return { startSec: 0, endSec: 0 };

  let first = -1;
  for (let i = 0; i < len; i++) {
    if (Math.abs(samples[i]) >= threshold) {
      first = i;
      break;
    }
  }
  let last = -1;
  for (let i = len - 1; i >= 0; i--) {
    if (Math.abs(samples[i]) >= threshold) {
      last = i;
      break;
    }
  }

  if (first === -1 || last <= first) {
    return { startSec: 0, endSec: len / sr };
  }

  const startSec = first / sr;
  const endSec = (last + 1) / sr;
  if (endSec - startSec < 0.25) {
    return { startSec: 0, endSec: len / sr };
  }
  return { startSec, endSec };
}

function buildCosineHalfCurve(fadeIn: boolean, steps = 64): Float32Array {
  const arr = new Float32Array(steps);
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    // Equal-power quarter-sine / quarter-cosine curve
    arr[i] = fadeIn ? Math.sin(t * Math.PI * 0.5) : Math.cos(t * Math.PI * 0.5);
  }
  return arr;
}

const CURVE_FADE_IN = buildCosineHalfCurve(true);
const CURVE_FADE_OUT = buildCosineHalfCurve(false);

interface ScheduledDeck {
  src: AudioBufferSourceNode;
  gain: GainNode;
  panner: StereoPannerNode | null;
  startedAt: number;
  endAt: number;
  fadeOutApplied: boolean;
}

interface CallWindow {
  startSec: number;
  durSec: number;
}

interface LayerState {
  layer: 'nature' | 'animal';
  trackId: string;
  playbackMode: SoundscapePlaybackMode;
  buffer: AudioBuffer | null;
  trimStartSec: number;
  trimEndSec: number;
  decks: ScheduledDeck[];
  loadSeq: number;
  abort: AbortController | null;
  lpf: BiquadFilterNode | null;
  busGain: GainNode | null;
  wetSend: GainNode | null;
  auditionUntil: number;
  // Spaced wildlife state
  callWindows: CallWindow[];
  nextWindowIdx: number;
  nextCallAt: number;
  lastPanSign: number;
  stepSeed: number;
}

function createInitialLayerState(layer: 'nature' | 'animal'): LayerState {
  return {
    layer,
    trackId: 'off',
    playbackMode: 'loop',
    buffer: null,
    trimStartSec: 0,
    trimEndSec: 0,
    decks: [],
    loadSeq: 0,
    abort: null,
    lpf: null,
    busGain: null,
    wetSend: null,
    auditionUntil: 0,
    callWindows: [],
    nextWindowIdx: 0,
    nextCallAt: 0,
    lastPanSign: 1,
    stepSeed: layer === 'nature' ? 0x31415926 : 0x27182818
  };
}

function extractCallWindows(buf: AudioBuffer, trimStartSec: number, trimEndSec: number): CallWindow[] {
  const sr = buf.sampleRate;
  const ch = buf.getChannelData(0);
  const usable = Math.max(0.5, trimEndSec - trimStartSec);
  if (usable <= 8.5) {
    return [{ startSec: trimStartSec, durSec: usable }];
  }

  const winDur = clamp(usable / 4.2, 5.2, 8.2);
  const step = Math.max(3.5, (usable - winDur) / 3.0);
  const windows: CallWindow[] = [];

  for (let offset = 0; offset + winDur <= usable + 0.05 && windows.length < 4; offset += step) {
    const startSec = trimStartSec + offset;
    const i0 = Math.floor(startSec * sr);
    const i1 = Math.min(ch.length, Math.floor((startSec + winDur) * sr));
    let sumSq = 0;
    for (let i = i0; i < i1; i += 8) {
      const s = ch[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, (i1 - i0) / 8));
    if (rms > 0.004 || windows.length === 0) {
      windows.push({ startSec, durSec: Math.min(winDur, trimEndSec - startSec) });
    }
  }

  return windows.length > 0 ? windows : [{ startSec: trimStartSec, durSec: Math.min(winDur, usable) }];
}

export class NatureSoundscapeEngine {
  private ctx: AudioContext | null = null;
  private safetyBus: AudioNode | null = null;
  private wetBus: AudioNode | null = null;
  private watchdogId: ReturnType<typeof setInterval> | null = null;

  private rawBytesCache = new Map<string, ArrayBuffer>();
  private decodedCache = new Map<string, AudioBuffer>();

  private natureState: LayerState = createInitialLayerState('nature');
  private animalState: LayerState = createInitialLayerState('animal');

  private latestConfig: SoundscapeLayerConfig = {
    natureSound: 'off',
    natureVolume: 0.50,
    natureBreathSync: false,
    animalSound: 'off',
    animalVolume: 0.45
  };
  private smoothBreath = 0.5;
  private loadingListeners = new Set<(state: SoundscapeLoadingState) => void>();
  private loadingState: SoundscapeLoadingState = { nature: false, animal: false };

  getLoadingState(): SoundscapeLoadingState {
    return { ...this.loadingState };
  }

  subscribeStatus(fn: (state: SoundscapeLoadingState) => void): () => void {
    this.loadingListeners.add(fn);
    fn({ ...this.loadingState });
    return () => {
      this.loadingListeners.delete(fn);
    };
  }

  private setLayerLoading(layer: 'nature' | 'animal', loading: boolean) {
    if (this.loadingState[layer] === loading) return;
    this.loadingState = { ...this.loadingState, [layer]: loading };
    const snap = { ...this.loadingState };
    this.loadingListeners.forEach((fn) => fn(snap));
  }

  attach(ctx: AudioContext, safetyBus: AudioNode, wetBus: AudioNode) {
    this.ctx = ctx;
    this.safetyBus = safetyBus;
    this.wetBus = wetBus;
    this.initLayerBus(this.natureState);
    this.initLayerBus(this.animalState);

    if (this.watchdogId !== null) {
      clearInterval(this.watchdogId);
    }
    this.watchdogId = setInterval(() => {
      if (this.ctx && this.ctx.state === 'running') {
        this.update(this.ctx.currentTime, this.smoothBreath);
      }
    }, 1000);
  }

  private initLayerBus(st: LayerState) {
    if (!this.ctx || !this.safetyBus || !this.wetBus) return;
    const now = this.ctx.currentTime;

    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(9000, now);
    lpf.Q.setValueAtTime(0.62, now);

    const busGain = this.ctx.createGain();
    busGain.gain.setValueAtTime(0.0001, now);

    const wetSend = this.ctx.createGain();
    wetSend.gain.setValueAtTime(0.16, now);

    lpf.connect(busGain);
    busGain.connect(this.safetyBus);
    busGain.connect(wetSend);
    wetSend.connect(this.wetBus);

    st.lpf = lpf;
    st.busGain = busGain;
    st.wetSend = wetSend;
  }

  detach() {
    if (this.watchdogId !== null) {
      clearInterval(this.watchdogId);
      this.watchdogId = null;
    }

    this.cancelAndClearLayer(this.natureState, 0.08);
    this.cancelAndClearLayer(this.animalState, 0.08);

    for (const st of [this.natureState, this.animalState]) {
      st.lpf = null;
      st.busGain = null;
      st.wetSend = null;
      st.auditionUntil = 0;
    }

    this.decodedCache.clear();
    this.ctx = null;
    this.safetyBus = null;
    this.wetBus = null;
    this.setLayerLoading('nature', false);
    this.setLayerLoading('animal', false);
  }

  applyConfig(cfg: SoundscapeLayerConfig) {
    this.latestConfig = { ...cfg };
    if (!this.ctx) return;

    this.syncLayerTrack(
      this.natureState,
      ALIEN_NATURE_SOUND_MAP[cfg.natureSound] ?? ALIEN_NATURE_SOUND_MAP.off
    );
    this.syncLayerTrack(
      this.animalState,
      ALIEN_ANIMAL_SOUND_MAP[cfg.animalSound] ?? ALIEN_ANIMAL_SOUND_MAP.off
    );
    this.applyLayerGains(this.ctx.currentTime);
  }

  update(now: number, smoothBreath: number) {
    if (!this.ctx) return;
    this.smoothBreath = clamp(smoothBreath, 0, 1);
    this.applyLayerGains(now);
    this.tickLayerScheduler(this.natureState, now);
    this.tickLayerScheduler(this.animalState, now);
  }

  audition(layer: 'nature' | 'animal') {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const st = layer === 'nature' ? this.natureState : this.animalState;
    if (st.trackId === 'off') return;

    st.auditionUntil = now + 2.6;
    this.applyLayerGains(now);

    if (st.playbackMode === 'spaced' && st.buffer) {
      this.stopAllDecks(st, now, 0.12);
      st.nextCallAt = now;
      this.scheduleSpacedCall(st, now, true);
    }
  }

  private applyLayerGains(now: number) {
    // Nature bus
    if (this.natureState.busGain && this.natureState.lpf && this.natureState.wetSend) {
      const meta = ALIEN_NATURE_SOUND_MAP[this.latestConfig.natureSound] ?? ALIEN_NATURE_SOUND_MAP.off;
      const isAud = now < this.natureState.auditionUntil;
      if (meta.id === 'off' || (this.latestConfig.natureVolume <= 0.005 && !isAud)) {
        this.natureState.busGain.gain.setTargetAtTime(0.0001, now, 0.14);
      } else {
        const effVol = isAud ? Math.max(0.45, this.latestConfig.natureVolume) : this.latestConfig.natureVolume;
        const breathMod = this.latestConfig.natureBreathSync
          ? 0.42 + 0.58 * Math.pow(this.smoothBreath, 1.15)
          : 1.0;
        const target = effVol * meta.gainTrim * 0.48 * breathMod;
        const cutoff = this.latestConfig.natureBreathSync
          ? 5000 + this.smoothBreath * Math.max(0, meta.lpfHz - 5000)
          : meta.lpfHz;
        this.natureState.busGain.gain.setTargetAtTime(Math.max(0.0001, target), now, 0.16);
        this.natureState.lpf.frequency.setTargetAtTime(cutoff, now, 0.16);
        this.natureState.wetSend.gain.setTargetAtTime(meta.wetSend, now, 0.16);
      }
    }

    // Animal bus
    if (this.animalState.busGain && this.animalState.lpf && this.animalState.wetSend) {
      const meta = ALIEN_ANIMAL_SOUND_MAP[this.latestConfig.animalSound] ?? ALIEN_ANIMAL_SOUND_MAP.off;
      const isAud = now < this.animalState.auditionUntil;
      if (meta.id === 'off' || (this.latestConfig.animalVolume <= 0.005 && !isAud)) {
        this.animalState.busGain.gain.setTargetAtTime(0.0001, now, 0.14);
      } else {
        const effVol = isAud ? Math.max(0.48, this.latestConfig.animalVolume) : this.latestConfig.animalVolume;
        const target = effVol * meta.gainTrim * 0.50;
        this.animalState.busGain.gain.setTargetAtTime(Math.max(0.0001, target), now, 0.16);
        this.animalState.lpf.frequency.setTargetAtTime(meta.lpfHz, now, 0.16);
        this.animalState.wetSend.gain.setTargetAtTime(meta.wetSend, now, 0.16);
      }
    }
  }

  private cancelAndClearLayer(st: LayerState, fadeSec: number) {
    st.loadSeq += 1;
    if (st.abort) {
      try {
        st.abort.abort();
      } catch {
        // ignore
      }
      st.abort = null;
    }
    st.buffer = null;
    st.callWindows = [];
    st.nextCallAt = 0;
    const now = this.ctx?.currentTime ?? 0;
    this.stopAllDecks(st, now, fadeSec);
    this.setLayerLoading(st.layer, false);
  }

  private syncLayerTrack<T extends string>(st: LayerState, meta: SoundscapeTrackMeta<T>) {
    if (st.trackId === meta.id && (meta.id === 'off' || st.buffer !== null || st.abort !== null)) {
      return;
    }

    this.cancelAndClearLayer(st, 0.25);
    st.trackId = meta.id;
    st.playbackMode = meta.playbackMode;

    if (meta.id === 'off' || !meta.filename || !this.ctx) {
      return;
    }

    const seq = st.loadSeq;
    const ctx = this.ctx;
    const cachedDecoded = this.decodedCache.get(meta.filename);
    if (cachedDecoded && cachedDecoded.sampleRate === ctx.sampleRate) {
      this.activateDecodedBuffer(st, cachedDecoded);
      return;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    st.abort = controller;
    this.setLayerLoading(st.layer, true);

    void this.loadTrackAsync(st, meta.filename, seq, controller?.signal).catch(() => {
      if (st.loadSeq === seq) {
        st.abort = null;
        this.setLayerLoading(st.layer, false);
      }
    });
  }

  private async loadTrackAsync(
    st: LayerState,
    filename: string,
    seq: number,
    signal?: AbortSignal
  ) {
    const url = resolveSoundscapeAssetUrl(filename);
    let compressed = this.rawBytesCache.get(filename);
    if (!compressed) {
      const resp = await fetch(url, signal ? { signal } : undefined);
      if (!resp.ok) {
        throw new Error(`Failed to fetch soundscape ${filename}: HTTP ${resp.status}`);
      }
      compressed = await resp.arrayBuffer();
      this.rawBytesCache.set(filename, compressed);
    }

    if (st.loadSeq !== seq || !this.ctx) return;
    // Clone compressed bytes because decodeAudioData detaches the passed ArrayBuffer
    const copy = compressed.slice(0);
    const decoded = await this.ctx.decodeAudioData(copy);

    if (st.loadSeq !== seq || !this.ctx) return;
    st.abort = null;
    this.setLayerLoading(st.layer, false);
    this.decodedCache.set(filename, decoded);
    this.activateDecodedBuffer(st, decoded);
  }

  private activateDecodedBuffer(st: LayerState, buf: AudioBuffer) {
    if (!this.ctx || !st.lpf) return;
    const ch0 = buf.getChannelData(0);
    const bounds = computeTrimmedLoopBounds(ch0, buf.sampleRate);
    st.buffer = buf;
    st.trimStartSec = bounds.startSec;
    st.trimEndSec = bounds.endSec;

    const now = this.ctx.currentTime;
    if (st.playbackMode === 'loop') {
      this.scheduleNextLoopDeck(st, now, 0.35);
    } else {
      st.callWindows = extractCallWindows(buf, bounds.startSec, bounds.endSec);
      st.nextWindowIdx = 0;
      st.nextCallAt = now;
      this.scheduleSpacedCall(st, now, true);
    }
  }

  private tickLayerScheduler(st: LayerState, now: number) {
    if (!this.ctx || !st.buffer || st.trackId === 'off') return;

    // Garbage-collect finished decks
    st.decks = st.decks.filter((d) => d.endAt > now - 0.5);

    if (st.playbackMode === 'loop') {
      const usableDur = Math.max(1.0, st.trimEndSec - st.trimStartSec);
      const overlapSec = Math.min(2.5, usableDur * 0.32);
      if (st.decks.length === 0) {
        this.scheduleNextLoopDeck(st, now, 0.35);
        return;
      }
      const latest = st.decks[st.decks.length - 1];
      const nextStartAt = latest.endAt - overlapSec;
      // 4.0 s look-ahead window keeps loops seamless even if tab timers slow down
      if (nextStartAt <= now + 4.0 && nextStartAt > now - 0.25) {
        this.scheduleNextLoopDeck(st, Math.max(now, nextStartAt), overlapSec);
      }
    } else {
      if (now + 1.5 >= st.nextCallAt && st.decks.length === 0) {
        this.scheduleSpacedCall(st, Math.max(now, st.nextCallAt), false);
      }
    }
  }

  private scheduleNextLoopDeck(st: LayerState, atTime: number, crossfadeSec: number) {
    if (!this.ctx || !st.buffer || !st.lpf) return;
    const usableDur = Math.max(1.0, st.trimEndSec - st.trimStartSec);
    const fadeSec = Math.min(crossfadeSec, usableDur * 0.35);

    const src = this.ctx.createBufferSource();
    src.buffer = st.buffer;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, atTime);
    g.gain.setValueCurveAtTime(CURVE_FADE_IN, atTime, fadeSec);

    const fadeOutAt = atTime + usableDur - fadeSec;
    g.gain.setValueCurveAtTime(CURVE_FADE_OUT, Math.max(atTime + fadeSec + 0.05, fadeOutAt), fadeSec);

    src.connect(g);
    g.connect(st.lpf);

    const deck: ScheduledDeck = {
      src,
      gain: g,
      panner: null,
      startedAt: atTime,
      endAt: atTime + usableDur,
      fadeOutApplied: true
    };
    st.decks.push(deck);

    src.onended = () => {
      try {
        src.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
    };
    src.start(atTime, st.trimStartSec, usableDur);
  }

  private scheduleSpacedCall(st: LayerState, atTime: number, immediate: boolean) {
    if (!this.ctx || !st.buffer || !st.lpf || st.callWindows.length === 0) return;

    const win = st.callWindows[st.nextWindowIdx % st.callWindows.length];
    st.nextWindowIdx = (st.nextWindowIdx + 1) % st.callWindows.length;

    st.stepSeed = (Math.imul(st.stepSeed, 1664525) + 1013904223) >>> 0;
    const rand = st.stepSeed / 4294967296;
    st.lastPanSign = -st.lastPanSign;
    const pan = st.lastPanSign * (0.12 + rand * 0.30);

    const fadeIn = immediate ? 0.16 : 0.65;
    const fadeOut = 0.75;
    const dur = Math.max(fadeIn + fadeOut + 0.4, win.durSec);

    const src = this.ctx.createBufferSource();
    src.buffer = st.buffer;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, atTime);
    g.gain.setValueCurveAtTime(CURVE_FADE_IN, atTime, fadeIn);
    g.gain.setValueCurveAtTime(CURVE_FADE_OUT, atTime + dur - fadeOut, fadeOut);

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, atTime);

    src.connect(g);
    g.connect(panner);
    panner.connect(st.lpf);

    const deck: ScheduledDeck = {
      src,
      gain: g,
      panner,
      startedAt: atTime,
      endAt: atTime + dur,
      fadeOutApplied: true
    };
    st.decks.push(deck);

    src.onended = () => {
      try {
        src.disconnect();
        g.disconnect();
        panner.disconnect();
      } catch {
        // ignore
      }
    };
    src.start(atTime, win.startSec, dur);

    // Next natural organic pause (6..13.5 s with golden-ratio scatter)
    const gap = 6.0 + ((rand * 1.61803398875) % 1.0) * 7.5;
    st.nextCallAt = atTime + dur + gap;
  }

  private stopAllDecks(st: LayerState, now: number, fadeSec: number) {
    const decks = st.decks.splice(0, st.decks.length);
    for (const d of decks) {
      try {
        d.gain.gain.cancelScheduledValues(now);
        d.gain.gain.setTargetAtTime(0.0001, now, Math.max(0.02, fadeSec * 0.35));
        d.src.stop(now + fadeSec + 0.08);
      } catch {
        // ignore
      }
    }
  }
}
