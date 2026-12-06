/**
 * Reactive Biofeedback Sample Engine for CC0 / Public Domain Nature & Animal Recordings
 * Drives real acoustic field recordings strictly through the active physiological signals:
 *  - Breath Wave: Dual-deck 4.0 s look-ahead crossfade looper routed into the Breath Wave filter/gain bus
 *  - Coherence Drone: Dual-deck 4.0 s look-ahead crossfade looper gated by smoothLock coherence swell
 *  - Sync Swell & Breath Turnaround: Softly windowed one-shot stereo wildlife calls triggered ONLY on physiological events
 */

export type AlienNatureBreathModel =
  | 'ocean_surf'
  | 'gentle_rain'
  | 'forest_wind'
  | 'mountain_brook'
  | 'crackling_hearth'
  | 'rain_thunder';

export type AlienLivingDroneTimbre =
  | 'cat_purr'
  | 'songbirds'
  | 'night_crickets'
  | 'frogs_pond';

export type AlienWildlifeSyncTimbre =
  | 'whale_song'
  | 'loon_call'
  | 'owl_hoot';

export type AlienWildlifeTurnaroundTimbre =
  | 'whale_call'
  | 'owl_call'
  | 'loon_turn'
  | 'songbird_cue';

export interface BiofeedbackSampleMeta<T extends string> {
  id: T;
  label: string;
  vibe: string;
  filename: string;
  minCutoffHz?: number;
  maxCutoffHz?: number;
  lpfHz: number;
  wetSend: number;
  gainTrim: number;
}

export interface SoundscapeLoadingState {
  breath: boolean;
  drone: boolean;
  sync: boolean;
  turnaround: boolean;
}

export const NATURE_BREATH_META: readonly BiofeedbackSampleMeta<AlienNatureBreathModel>[] = [
  {
    id: 'ocean_surf',
    label: 'Ocean Surf',
    vibe: 'Coastal surf swells with breath',
    filename: 'ocean_surf.mp3',
    minCutoffHz: 420,
    maxCutoffHz: 8400,
    lpfHz: 8400,
    wetSend: 0.16,
    gainTrim: 1.12
  },
  {
    id: 'gentle_rain',
    label: 'Gentle Rain',
    vibe: 'Soft rain lifts on each inhale',
    filename: 'gentle_rain.mp3',
    minCutoffHz: 460,
    maxCutoffHz: 9000,
    lpfHz: 9000,
    wetSend: 0.14,
    gainTrim: 1.10
  },
  {
    id: 'forest_wind',
    label: 'Forest Wind',
    vibe: 'Pine breeze breathes in and out',
    filename: 'forest_wind.mp3',
    minCutoffHz: 420,
    maxCutoffHz: 7800,
    lpfHz: 7800,
    wetSend: 0.18,
    gainTrim: 1.16
  },
  {
    id: 'mountain_brook',
    label: 'Mountain Brook',
    vibe: 'Flowing creek follows breath',
    filename: 'mountain_brook.mp3',
    minCutoffHz: 520,
    maxCutoffHz: 9400,
    lpfHz: 9400,
    wetSend: 0.16,
    gainTrim: 1.08
  },
  {
    id: 'crackling_hearth',
    label: 'Crackling Hearth',
    vibe: 'Warm embers glow on each inhale',
    filename: 'crackling_hearth.mp3',
    minCutoffHz: 480,
    maxCutoffHz: 8200,
    lpfHz: 8200,
    wetSend: 0.12,
    gainTrim: 1.08
  },
  {
    id: 'rain_thunder',
    label: 'Rain & Thunder',
    vibe: 'Rainstorm & thunder breathe with you',
    filename: 'rain_thunder.mp3',
    minCutoffHz: 440,
    maxCutoffHz: 8600,
    lpfHz: 8600,
    wetSend: 0.20,
    gainTrim: 1.14
  }
];

export const LIVING_DRONE_META: readonly BiofeedbackSampleMeta<AlienLivingDroneTimbre>[] = [
  {
    id: 'cat_purr',
    label: 'Cat Purr',
    vibe: 'Warm vagal purr rises with coherence',
    filename: 'cat_purr.mp3',
    lpfHz: 5400,
    wetSend: 0.08,
    gainTrim: 1.05
  },
  {
    id: 'songbirds',
    label: 'Dawn Songbirds',
    vibe: 'Woodland birdsong blooms in lock',
    filename: 'songbirds.mp3',
    lpfHz: 10500,
    wetSend: 0.24,
    gainTrim: 0.92
  },
  {
    id: 'night_crickets',
    label: 'Night Crickets',
    vibe: 'Twilight chorus emerges in stillness',
    filename: 'night_crickets.mp3',
    lpfHz: 10200,
    wetSend: 0.18,
    gainTrim: 0.90
  },
  {
    id: 'frogs_pond',
    label: 'Pond Frogs',
    vibe: 'Evening wetland chorus swells with lock',
    filename: 'frogs_pond.mp3',
    lpfHz: 8800,
    wetSend: 0.22,
    gainTrim: 0.96
  }
];

export const WILDLIFE_SYNC_META: readonly BiofeedbackSampleMeta<AlienWildlifeSyncTimbre>[] = [
  {
    id: 'whale_song',
    label: 'Whale Song',
    vibe: 'Single deep whale call on sync lock',
    filename: 'whale_song.mp3',
    lpfHz: 6800,
    wetSend: 0.36,
    gainTrim: 1.0
  },
  {
    id: 'loon_call',
    label: 'Lake Loon',
    vibe: 'Wild lake loon call on sync lock',
    filename: 'loon_call.mp3',
    lpfHz: 8600,
    wetSend: 0.34,
    gainTrim: 0.96
  },
  {
    id: 'owl_hoot',
    label: 'Night Owl',
    vibe: 'Woodland tawny owl call on sync lock',
    filename: 'owl_hoot.mp3',
    lpfHz: 7800,
    wetSend: 0.32,
    gainTrim: 0.98
  }
];

export const WILDLIFE_TURNAROUND_META: readonly BiofeedbackSampleMeta<AlienWildlifeTurnaroundTimbre>[] = [
  {
    id: 'whale_call',
    label: 'Whale Call',
    vibe: 'Short pelagic call at breath turn',
    filename: 'whale_song.mp3',
    lpfHz: 6800,
    wetSend: 0.34,
    gainTrim: 0.94
  },
  {
    id: 'owl_call',
    label: 'Night Owl',
    vibe: 'Soft owl hoot at breath turn',
    filename: 'owl_hoot.mp3',
    lpfHz: 7800,
    wetSend: 0.30,
    gainTrim: 0.94
  },
  {
    id: 'loon_turn',
    label: 'Lake Loon',
    vibe: 'Lake loon cue at breath turn',
    filename: 'loon_call.mp3',
    lpfHz: 8600,
    wetSend: 0.32,
    gainTrim: 0.90
  },
  {
    id: 'songbird_cue',
    label: 'Songbird',
    vibe: 'Light woodland note at breath turn',
    filename: 'songbirds.mp3',
    lpfHz: 10200,
    wetSend: 0.26,
    gainTrim: 0.88
  }
];

export const NATURE_BREATH_MAP: Record<AlienNatureBreathModel, BiofeedbackSampleMeta<AlienNatureBreathModel>> =
  NATURE_BREATH_META.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<AlienNatureBreathModel, BiofeedbackSampleMeta<AlienNatureBreathModel>>
  );

export const LIVING_DRONE_MAP: Record<AlienLivingDroneTimbre, BiofeedbackSampleMeta<AlienLivingDroneTimbre>> =
  LIVING_DRONE_META.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<AlienLivingDroneTimbre, BiofeedbackSampleMeta<AlienLivingDroneTimbre>>
  );

export const WILDLIFE_SYNC_MAP: Record<AlienWildlifeSyncTimbre, BiofeedbackSampleMeta<AlienWildlifeSyncTimbre>> =
  WILDLIFE_SYNC_META.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<AlienWildlifeSyncTimbre, BiofeedbackSampleMeta<AlienWildlifeSyncTimbre>>
  );

export const WILDLIFE_TURNAROUND_MAP: Record<
  AlienWildlifeTurnaroundTimbre,
  BiofeedbackSampleMeta<AlienWildlifeTurnaroundTimbre>
> = WILDLIFE_TURNAROUND_META.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<AlienWildlifeTurnaroundTimbre, BiofeedbackSampleMeta<AlienWildlifeTurnaroundTimbre>>
);

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

/**
 * Resolves static audio asset URLs safely against the deployed base URL (e.g. GitHub Pages `/The-Heart-App/`).
 */
export function resolveSoundscapeAssetUrl(filename: string, baseOverride?: string): string {
  if (!filename) return '';
  const rawBase =
    baseOverride ?? (typeof document !== 'undefined' && document.baseURI ? document.baseURI : '');
  if (rawBase) {
    try {
      const normalized =
        rawBase.endsWith('/') || /\.html?($|[?#])/i.test(rawBase) ? rawBase : `${rawBase}/`;
      return new URL(`audio/soundscapes/${filename}`, normalized).toString();
    } catch {
      // fall through
    }
  }
  return `/audio/soundscapes/${filename}`;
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
    arr[i] = fadeIn ? Math.sin(t * Math.PI * 0.5) : Math.cos(t * Math.PI * 0.5);
  }
  return arr;
}

const CURVE_FADE_IN = buildCosineHalfCurve(true);
const CURVE_FADE_OUT = buildCosineHalfCurve(false);

interface ScheduledDeck {
  src: AudioBufferSourceNode;
  gain: GainNode;
  endAt: number;
}

interface CallWindow {
  startSec: number;
  durSec: number;
}

interface LoopSlotState {
  slot: 'breath' | 'drone';
  filename: string | null;
  buffer: AudioBuffer | null;
  trimStartSec: number;
  trimEndSec: number;
  decks: ScheduledDeck[];
  loadSeq: number;
  abort: AbortController | null;
  outputNode: AudioNode | null;
}

interface CueSlotState {
  slot: 'sync' | 'turnaround';
  filename: string | null;
  buffer: AudioBuffer | null;
  windows: CallWindow[];
  nextIdx: number;
  lastPanSign: number;
  stepSeed: number;
  loadSeq: number;
  abort: AbortController | null;
}

function extractCallWindows(
  buf: AudioBuffer,
  trimStartSec: number,
  trimEndSec: number,
  targetDurSec: number
): CallWindow[] {
  const sr = buf.sampleRate;
  const ch = buf.getChannelData(0);
  const usable = Math.max(0.5, trimEndSec - trimStartSec);
  if (usable <= targetDurSec + 1.5) {
    return [{ startSec: trimStartSec, durSec: Math.min(targetDurSec, usable) }];
  }

  const count = 4;
  const step = Math.max(1.8, (usable - targetDurSec) / (count - 1));
  const windows: CallWindow[] = [];

  for (let idx = 0; idx < count; idx++) {
    const startSec = trimStartSec + idx * step;
    if (startSec + 1.2 >= trimEndSec) break;
    const durSec = Math.min(targetDurSec, trimEndSec - startSec);
    const i0 = Math.floor(startSec * sr);
    const i1 = Math.min(ch.length, Math.floor((startSec + durSec) * sr));
    let peak = 0;
    for (let i = i0; i < i1; i += 16) {
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
    }
    if (peak >= 0.015 || windows.length === 0) {
      windows.push({ startSec, durSec });
    }
  }

  return windows.length > 0 ? windows : [{ startSec: trimStartSec, durSec: Math.min(targetDurSec, usable) }];
}

export class BiofeedbackSampleEngine {
  private ctx: AudioContext | null = null;
  private safetyBus: AudioNode | null = null;
  private wetBus: AudioNode | null = null;
  private watchdogId: ReturnType<typeof setInterval> | null = null;

  private rawBytesCache = new Map<string, ArrayBuffer>();
  private decodedCache = new Map<string, AudioBuffer>();

  // Living coherence drone bus (cat_purr / songbirds / night_crickets / frogs_pond)
  private livingLpf: BiquadFilterNode | null = null;
  private livingGain: GainNode | null = null;
  private livingWetSend: GainNode | null = null;

  private breathSlot: LoopSlotState = {
    slot: 'breath',
    filename: null,
    buffer: null,
    trimStartSec: 0,
    trimEndSec: 0,
    decks: [],
    loadSeq: 0,
    abort: null,
    outputNode: null
  };

  private droneSlot: LoopSlotState = {
    slot: 'drone',
    filename: null,
    buffer: null,
    trimStartSec: 0,
    trimEndSec: 0,
    decks: [],
    loadSeq: 0,
    abort: null,
    outputNode: null
  };

  private syncCueSlot: CueSlotState = {
    slot: 'sync',
    filename: null,
    buffer: null,
    windows: [],
    nextIdx: 0,
    lastPanSign: 1,
    stepSeed: 0x31415926,
    loadSeq: 0,
    abort: null
  };

  private turnaroundCueSlot: CueSlotState = {
    slot: 'turnaround',
    filename: null,
    buffer: null,
    windows: [],
    nextIdx: 0,
    lastPanSign: -1,
    stepSeed: 0x27182818,
    loadSeq: 0,
    abort: null
  };

  private loadingState: SoundscapeLoadingState = {
    breath: false,
    drone: false,
    sync: false,
    turnaround: false
  };
  private loadingListeners = new Set<(state: SoundscapeLoadingState) => void>();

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

  private setSlotLoading(slot: keyof SoundscapeLoadingState, loading: boolean) {
    if (this.loadingState[slot] === loading) return;
    this.loadingState = { ...this.loadingState, [slot]: loading };
    const snap = { ...this.loadingState };
    this.loadingListeners.forEach((fn) => fn(snap));
  }

  attach(ctx: AudioContext, breathInputNode: AudioNode, safetyBus: AudioNode, wetBus: AudioNode) {
    this.ctx = ctx;
    this.safetyBus = safetyBus;
    this.wetBus = wetBus;
    this.breathSlot.outputNode = breathInputNode;

    const now = ctx.currentTime;
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(8400, now);
    lpf.Q.setValueAtTime(0.62, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);

    const wetSend = ctx.createGain();
    wetSend.gain.setValueAtTime(0.18, now);

    lpf.connect(g);
    g.connect(safetyBus);
    g.connect(wetSend);
    wetSend.connect(wetBus);

    this.livingLpf = lpf;
    this.livingGain = g;
    this.livingWetSend = wetSend;
    this.droneSlot.outputNode = lpf;

    if (this.watchdogId !== null) clearInterval(this.watchdogId);
    this.watchdogId = setInterval(() => {
      if (this.ctx && this.ctx.state === 'running') {
        this.tick(this.ctx.currentTime);
      }
    }, 1000);
  }

  detach() {
    if (this.watchdogId !== null) {
      clearInterval(this.watchdogId);
      this.watchdogId = null;
    }

    this.clearLoopSlot(this.breathSlot, 0.08);
    this.clearLoopSlot(this.droneSlot, 0.08);
    this.clearCueSlot(this.syncCueSlot);
    this.clearCueSlot(this.turnaroundCueSlot);

    this.breathSlot.outputNode = null;
    this.droneSlot.outputNode = null;
    this.livingLpf = null;
    this.livingGain = null;
    this.livingWetSend = null;

    this.decodedCache.clear();
    this.ctx = null;
    this.safetyBus = null;
    this.wetBus = null;
  }

  setBreathTrack(filename: string | null) {
    this.syncLoopSlot(this.breathSlot, filename);
  }

  setLivingDroneTrack(filename: string | null) {
    this.syncLoopSlot(this.droneSlot, filename);
  }

  setLivingDroneGain(now: number, targetGain: number, tau: number, cutoffHz: number, wetSend = 0.18) {
    if (!this.livingGain || !this.livingLpf || !this.livingWetSend) return;
    this.livingLpf.frequency.setTargetAtTime(clamp(cutoffHz, 260, 11500), now, 0.14);
    this.livingWetSend.gain.setTargetAtTime(clamp(wetSend, 0, 0.5), now, 0.14);
    this.livingGain.gain.setTargetAtTime(Math.max(0.0001, targetGain), now, tau);
  }

  preloadCue(slot: 'sync' | 'turnaround', filename: string | null) {
    const st = slot === 'sync' ? this.syncCueSlot : this.turnaroundCueSlot;
    if (!filename) {
      this.clearCueSlot(st);
      return;
    }
    if (st.filename === filename && (st.buffer !== null || st.abort !== null)) {
      return;
    }
    this.clearCueSlot(st);
    st.filename = filename;
    if (!this.ctx) return;

    const seq = st.loadSeq;
    const targetDur = slot === 'sync' ? 5.6 : 2.8;
    const cached = this.decodedCache.get(filename);
    if (cached && cached.sampleRate === this.ctx.sampleRate) {
      this.populateCueBuffer(st, cached, targetDur);
      return;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    st.abort = controller;
    this.setSlotLoading(slot, true);

    void this.fetchAndDecode(filename, controller?.signal)
      .then((buf) => {
        if (st.loadSeq !== seq || !this.ctx || !buf) return;
        st.abort = null;
        this.setSlotLoading(slot, false);
        this.populateCueBuffer(st, buf, targetDur);
      })
      .catch(() => {
        if (st.loadSeq === seq) {
          st.abort = null;
          this.setSlotLoading(slot, false);
        }
      });
  }

  playOneShotCue(
    slot: 'sync' | 'turnaround',
    filename: string,
    peakGain: number,
    opts: { lpfHz: number; wetSend: number; pan?: number }
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || peakGain <= 0.001) return;
    const st = slot === 'sync' ? this.syncCueSlot : this.turnaroundCueSlot;
    const targetDur = slot === 'sync' ? 5.6 : 2.8;

    if (st.filename !== filename) {
      this.clearCueSlot(st);
      st.filename = filename;
    }

    if (st.buffer && st.windows.length > 0 && st.buffer.sampleRate === this.ctx.sampleRate) {
      this.fireCueWindow(st, peakGain, opts);
      return;
    }

    // Not cached yet (e.g., immediate Test click right after choosing Whale Song) -> load & play once ready
    const cached = this.decodedCache.get(filename);
    if (cached && cached.sampleRate === this.ctx.sampleRate) {
      this.populateCueBuffer(st, cached, targetDur);
      this.fireCueWindow(st, peakGain, opts);
      return;
    }

    if (st.abort) return; // Fetch already in flight; update or retry won't stampede
    const seq = st.loadSeq;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    st.abort = controller;
    this.setSlotLoading(slot, true);

    void this.fetchAndDecode(filename, controller?.signal)
      .then((buf) => {
        if (st.loadSeq !== seq || !this.ctx || !buf) return;
        st.abort = null;
        this.setSlotLoading(slot, false);
        this.populateCueBuffer(st, buf, targetDur);
        this.fireCueWindow(st, peakGain, opts);
      })
      .catch(() => {
        if (st.loadSeq === seq) {
          st.abort = null;
          this.setSlotLoading(slot, false);
        }
      });
  }

  tick(now: number) {
    if (!this.ctx) return;
    this.tickLoopSlot(this.breathSlot, now);
    this.tickLoopSlot(this.droneSlot, now);
  }

  private async fetchAndDecode(filename: string, signal?: AbortSignal): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    const cachedDecoded = this.decodedCache.get(filename);
    if (cachedDecoded && cachedDecoded.sampleRate === this.ctx.sampleRate) {
      return cachedDecoded;
    }

    let compressed = this.rawBytesCache.get(filename);
    if (!compressed) {
      const url = resolveSoundscapeAssetUrl(filename);
      const resp = await fetch(url, signal ? { signal } : undefined);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} loading ${filename}`);
      }
      compressed = await resp.arrayBuffer();
      this.rawBytesCache.set(filename, compressed);
    }

    if (!this.ctx) return null;
    const buf = await this.ctx.decodeAudioData(compressed.slice(0));
    this.decodedCache.set(filename, buf);
    return buf;
  }

  private clearLoopSlot(st: LoopSlotState, fadeSec: number) {
    st.loadSeq += 1;
    if (st.abort) {
      try {
        st.abort.abort();
      } catch {
        // ignore
      }
      st.abort = null;
    }
    st.filename = null;
    st.buffer = null;
    this.setSlotLoading(st.slot, false);

    const now = this.ctx?.currentTime ?? 0;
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

  private clearCueSlot(st: CueSlotState) {
    st.loadSeq += 1;
    if (st.abort) {
      try {
        st.abort.abort();
      } catch {
        // ignore
      }
      st.abort = null;
    }
    st.filename = null;
    st.buffer = null;
    st.windows = [];
    this.setSlotLoading(st.slot, false);
  }

  private syncLoopSlot(st: LoopSlotState, filename: string | null) {
    if (!filename) {
      if (st.filename !== null || st.decks.length > 0 || st.abort !== null) {
        this.clearLoopSlot(st, 0.22);
      }
      return;
    }

    if (st.filename === filename && (st.buffer !== null || st.abort !== null)) {
      return;
    }

    this.clearLoopSlot(st, 0.22);
    st.filename = filename;
    if (!this.ctx || !st.outputNode) return;

    const seq = st.loadSeq;
    const cached = this.decodedCache.get(filename);
    if (cached && cached.sampleRate === this.ctx.sampleRate) {
      this.activateLoopBuffer(st, cached);
      return;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    st.abort = controller;
    this.setSlotLoading(st.slot, true);

    void this.fetchAndDecode(filename, controller?.signal)
      .then((buf) => {
        if (st.loadSeq !== seq || !this.ctx || !buf) return;
        st.abort = null;
        this.setSlotLoading(st.slot, false);
        this.activateLoopBuffer(st, buf);
      })
      .catch(() => {
        if (st.loadSeq === seq) {
          st.abort = null;
          this.setSlotLoading(st.slot, false);
        }
      });
  }

  private activateLoopBuffer(st: LoopSlotState, buf: AudioBuffer) {
    if (!this.ctx || !st.outputNode) return;
    const bounds = computeTrimmedLoopBounds(buf.getChannelData(0), buf.sampleRate);
    st.buffer = buf;
    st.trimStartSec = bounds.startSec;
    st.trimEndSec = bounds.endSec;
    this.scheduleNextLoopDeck(st, this.ctx.currentTime, 0.35);
  }

  private tickLoopSlot(st: LoopSlotState, now: number) {
    if (!this.ctx || !st.buffer || !st.filename) return;
    st.decks = st.decks.filter((d) => d.endAt > now - 0.5);

    const usableDur = Math.max(1.0, st.trimEndSec - st.trimStartSec);
    const overlapSec = Math.min(2.5, usableDur * 0.32);

    if (st.decks.length === 0) {
      this.scheduleNextLoopDeck(st, now, 0.35);
      return;
    }

    const latest = st.decks[st.decks.length - 1];
    const nextStartAt = latest.endAt - overlapSec;
    if (nextStartAt <= now + 4.0 && nextStartAt > now - 0.25) {
      this.scheduleNextLoopDeck(st, Math.max(now, nextStartAt), overlapSec);
    }
  }

  private scheduleNextLoopDeck(st: LoopSlotState, atTime: number, crossfadeSec: number) {
    if (!this.ctx || !st.buffer || !st.outputNode) return;
    const usableDur = Math.max(1.0, st.trimEndSec - st.trimStartSec);
    const fadeSec = Math.min(crossfadeSec, usableDur * 0.35);

    const src = this.ctx.createBufferSource();
    src.buffer = st.buffer;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, atTime);
    g.gain.setValueCurveAtTime(CURVE_FADE_IN, atTime, fadeSec);
    g.gain.setValueCurveAtTime(
      CURVE_FADE_OUT,
      Math.max(atTime + fadeSec + 0.05, atTime + usableDur - fadeSec),
      fadeSec
    );

    src.connect(g);
    g.connect(st.outputNode);

    st.decks.push({ src, gain: g, endAt: atTime + usableDur });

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

  private populateCueBuffer(st: CueSlotState, buf: AudioBuffer, targetDur: number) {
    const bounds = computeTrimmedLoopBounds(buf.getChannelData(0), buf.sampleRate);
    st.buffer = buf;
    st.windows = extractCallWindows(buf, bounds.startSec, bounds.endSec, targetDur);
    st.nextIdx = 0;
  }

  private fireCueWindow(
    st: CueSlotState,
    peakGain: number,
    opts: { lpfHz: number; wetSend: number; pan?: number }
  ) {
    if (!this.ctx || !this.safetyBus || !this.wetBus || !st.buffer || st.windows.length === 0) return;
    const win = st.windows[st.nextIdx % st.windows.length];
    st.nextIdx = (st.nextIdx + 1) % st.windows.length;

    st.stepSeed = (Math.imul(st.stepSeed, 1664525) + 1013904223) >>> 0;
    const r = st.stepSeed / 4294967296;
    st.lastPanSign = -st.lastPanSign;
    const pan = opts.pan ?? st.lastPanSign * (0.14 + r * 0.28);

    const now = this.ctx.currentTime;
    const fadeIn = st.slot === 'sync' ? 0.45 : 0.22;
    const fadeOut = st.slot === 'sync' ? 0.85 : 0.65;
    const dur = Math.max(fadeIn + fadeOut + 0.3, win.durSec);

    const src = this.ctx.createBufferSource();
    src.buffer = st.buffer;

    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(clamp(opts.lpfHz, 600, 11500), now);
    lpf.Q.setValueAtTime(0.62, now);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.setValueCurveAtTime(CURVE_FADE_IN, now, fadeIn);
    g.gain.setValueCurveAtTime(CURVE_FADE_OUT, now + dur - fadeOut, fadeOut);

    const levelGain = this.ctx.createGain();
    levelGain.gain.setValueAtTime(clamp(peakGain, 0.0001, 1.0), now);

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -0.75, 0.75), now);

    const wetG = this.ctx.createGain();
    wetG.gain.setValueAtTime(clamp(opts.wetSend, 0, 0.6), now);

    src.connect(lpf);
    lpf.connect(g);
    g.connect(levelGain);
    levelGain.connect(panner);
    panner.connect(this.safetyBus);
    panner.connect(wetG);
    wetG.connect(this.wetBus);

    src.onended = () => {
      try {
        src.disconnect();
        lpf.disconnect();
        g.disconnect();
        levelGain.disconnect();
        panner.disconnect();
        wetG.disconnect();
      } catch {
        // ignore
      }
    };
    src.start(now, win.startSec, dur);
  }
}
