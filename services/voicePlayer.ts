/**
 * Recorded MP3 clip sequence player routed through AudioArbiter's shared AudioContext.
 * - Master mute holds the context silent and aborts active playback.
 * - Concurrency-limited fetching (max 6 downloads at once) with an 80-entry decoded LRU cache.
 * - 1.5 s load timeout counts as an error so a stale cue is never spoken late.
 * - Sequence gaps: 40 ms for number joins, 220 ms between sentences.
 */
import { audioArbiter, createAudioContext } from './audioArbiter.ts';
import { CLIP_BY_ID, CLIPS, clipUrl, type VoiceId } from './voiceCatalog.ts';

export const VOICE_MAX_CONCURRENT_FETCHES = 6;
export const VOICE_PRELOAD_MAX_CONCURRENT = 2;
export const VOICE_LRU_CAPACITY = 80;
export const VOICE_LOAD_TIMEOUT_MS = 1500;
export const NUMBER_JOIN_GAP_SEC = 0.04;
export const SENTENCE_GAP_SEC = 0.22;
export const STOP_FADE_SEC = 0.12;

export interface VoicePlayOptions {
  volume?: number;
  /** How long this line may take to load before it is dropped. Breath cues need the short default. */
  loadTimeoutMs?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: unknown) => void;
}

export interface VoicePlayerDeps {
  createContext?: () => AudioContext | null;
  fetchImpl?: typeof fetch;
  loadTimeoutMs?: number;
}

interface ActiveRun {
  gen: number;
  abortController: AbortController | null;
  sources: AudioBufferSourceNode[];
  gain: GainNode | null;
  clearTimer: () => void;
  finish: () => void;
}

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;

/**
 * Determines inter-clip silence: 40 ms around number joins inside a sentence,
 * 220 ms across sentence boundaries.
 */
export function gapSecBetweenClips(prevClipId: string, nextClipId: string): number {
  const prev = CLIP_BY_ID.get(prevClipId);
  const next = CLIP_BY_ID.get(nextClipId);
  if (!prev || !next) return SENTENCE_GAP_SEC;
  if (prev.role === 'number' && next.role === 'number') return NUMBER_JOIN_GAP_SEC;
  if (prev.role === 'lead' && next.role === 'number') return NUMBER_JOIN_GAP_SEC;
  if (prev.role === 'number' && next.role === 'tail') return NUMBER_JOIN_GAP_SEC;
  if (prev.role === 'number' && next.role === 'lead' && /^[a-z]/.test(next.text)) {
    return NUMBER_JOIN_GAP_SEC;
  }
  return SENTENCE_GAP_SEC;
}

export class VoicePlayerService {
  private readonly createCtxFn: () => AudioContext | null;
  private readonly fetchOverride?: typeof fetch;
  private readonly loadTimeoutMs: number;

  private ctx: AudioContext | null = null;
  private cache = new Map<string, AudioBuffer>();
  private generation = 0;
  private activeRun: ActiveRun | null = null;
  private playing = false;

  // Global download concurrency semaphore (max 6 concurrent; preloads capped at 2 so live speech always has open slots)
  private inFlightFetches = 0;
  private inFlightPreloads = 0;
  private liveWaiters: Array<() => void> = [];
  private preloadWaiters: Array<() => void> = [];
  private unsubMute: (() => void) | null = null;

  constructor(deps?: VoicePlayerDeps) {
    this.createCtxFn = deps?.createContext ?? createAudioContext;
    this.fetchOverride = deps?.fetchImpl;
    this.loadTimeoutMs = deps?.loadTimeoutMs ?? VOICE_LOAD_TIMEOUT_MS;
    this.unsubMute = audioArbiter.subscribeMute(muted => {
      if (muted) this.stop();
    });
  }

  public dispose(): void {
    this.stop();
    this.unsubMute?.();
    this.unsubMute = null;
    this.cache.clear();
    this.ctx = null;
  }

  private getFetch(): typeof fetch | null {
    if (this.fetchOverride) return this.fetchOverride;
    return typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx && this.ctx.state !== 'closed') {
      return this.ctx;
    }
    const created = this.createCtxFn();
    if (created !== this.ctx) {
      this.cache.clear();
    }
    this.ctx = created;
    return this.ctx;
  }

  /** Resumes a suspended AudioContext on user gesture (e.g. mobile tap unlock). */
  public resume(): void {
    if (audioArbiter.isMuted()) return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  private cacheKey(voiceId: VoiceId, clipId: string): string {
    return `${voiceId}/${clipId}`;
  }

  private getCached(voiceId: VoiceId, clipId: string): AudioBuffer | undefined {
    const key = this.cacheKey(voiceId, clipId);
    const hit = this.cache.get(key);
    if (!hit) return undefined;
    // Refresh LRU recency
    this.cache.delete(key);
    this.cache.set(key, hit);
    return hit;
  }

  private setCached(voiceId: VoiceId, clipId: string, buf: AudioBuffer): void {
    const key = this.cacheKey(voiceId, clipId);
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }
    this.cache.set(key, buf);
    while (this.cache.size > VOICE_LRU_CAPACITY) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      this.cache.delete(oldestKey);
    }
  }

  private canAcquireSlot(priority: 'live' | 'preload'): boolean {
    if (this.inFlightFetches >= VOICE_MAX_CONCURRENT_FETCHES) return false;
    if (priority === 'preload' && this.inFlightPreloads >= VOICE_PRELOAD_MAX_CONCURRENT) return false;
    return true;
  }

  private async acquireFetchSlot(priority: 'live' | 'preload' = 'live'): Promise<void> {
    if (this.canAcquireSlot(priority)) {
      this.inFlightFetches += 1;
      if (priority === 'preload') this.inFlightPreloads += 1;
      return;
    }
    await new Promise<void>(resolve => {
      if (priority === 'live') this.liveWaiters.push(resolve);
      else this.preloadWaiters.push(resolve);
    });
  }

  private releaseFetchSlot(priority: 'live' | 'preload' = 'live'): void {
    this.inFlightFetches = Math.max(0, this.inFlightFetches - 1);
    if (priority === 'preload') this.inFlightPreloads = Math.max(0, this.inFlightPreloads - 1);
    if (this.liveWaiters.length > 0 && this.canAcquireSlot('live')) {
      const next = this.liveWaiters.shift()!;
      this.inFlightFetches += 1;
      next();
      return;
    }
    if (this.preloadWaiters.length > 0 && this.canAcquireSlot('preload')) {
      const next = this.preloadWaiters.shift()!;
      this.inFlightFetches += 1;
      this.inFlightPreloads += 1;
      next();
    }
  }

  private async loadBuffer(
    ctx: AudioContext,
    voiceId: VoiceId,
    clipId: string,
    signal?: AbortSignal,
    priority: 'live' | 'preload' = 'live'
  ): Promise<AudioBuffer> {
    const cached = this.getCached(voiceId, clipId);
    if (cached) return cached;

    if (signal?.aborted) {
      throw new Error('Voice clip load aborted');
    }

    const fetchFn = this.getFetch();
    if (!fetchFn) {
      throw new Error('fetch is unavailable');
    }

    await this.acquireFetchSlot(priority);
    try {
      if (signal?.aborted) {
        throw new Error('Voice clip load aborted');
      }
      const url = clipUrl(voiceId, clipId);
      const resp = await fetchFn(url, signal ? { signal } : undefined);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} loading voice clip ${voiceId}/${clipId}`);
      }
      const raw = await resp.arrayBuffer();
      if (signal?.aborted) {
        throw new Error('Voice clip load aborted');
      }
      const decoded = await ctx.decodeAudioData(raw.slice(0));
      if (this.ctx === ctx) {
        this.setCached(voiceId, clipId, decoded);
      }
      return decoded;
    } finally {
      this.releaseFetchSlot(priority);
    }
  }

  public play(voiceId: VoiceId, clipIds: readonly string[], options?: VoicePlayOptions): void {
    // Any new play cancels an in-flight load or active utterance
    this.stop();

    const gen = ++this.generation;
    let ended = false;
    const finishOnce = () => {
      if (ended) return;
      ended = true;
      if (this.activeRun?.gen === gen) {
        this.activeRun = null;
        this.playing = false;
      }
      options?.onEnd?.();
    };

    if (clipIds.length === 0 || audioArbiter.isMuted()) {
      finishOnce();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      options?.onError?.(new Error('AudioContext unavailable'));
      finishOnce();
      return;
    }

    const abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const run: ActiveRun = {
      gen,
      abortController,
      sources: [],
      gain: null,
      clearTimer: () => {},
      finish: finishOnce
    };
    this.activeRun = run;
    this.playing = true;

    void this.loadAndSchedule(ctx, run, voiceId, clipIds, options);
  }

  private async loadAndSchedule(
    ctx: AudioContext,
    run: ActiveRun,
    voiceId: VoiceId,
    clipIds: readonly string[],
    options?: VoicePlayOptions
  ): Promise<void> {
    let timedOut = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const loadTimeoutMs = options?.loadTimeoutMs ?? this.loadTimeoutMs;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        timedOut = true;
        try {
          run.abortController?.abort();
        } catch {
          // Ignore abort errors
        }
        reject(new Error(`Voice clip load timed out after ${loadTimeoutMs} ms`));
      }, loadTimeoutMs);
      if (
        typeof timeoutId === 'object' &&
        timeoutId !== null &&
        'unref' in timeoutId &&
        typeof timeoutId.unref === 'function'
      ) {
        timeoutId.unref();
      }
    });

    const clearLoadTimer = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    };
    run.clearTimer = clearLoadTimer;

    let buffers: AudioBuffer[];
    try {
      // Load unique clips needed for this utterance, then map in exact requested order
      const uniqueIds = Array.from(new Set(clipIds));
      const loadedMap = new Map<string, AudioBuffer>();
      const loadAll = Promise.all(
        uniqueIds.map(async cid => {
          const buf = await this.loadBuffer(ctx, voiceId, cid, run.abortController?.signal);
          loadedMap.set(cid, buf);
        })
      );
      await Promise.race([loadAll, timeoutPromise]);
      clearLoadTimer();

      if (this.generation !== run.gen || audioArbiter.isMuted()) {
        run.finish();
        return;
      }

      buffers = clipIds.map(cid => loadedMap.get(cid)!);
    } catch (err) {
      clearLoadTimer();
      // If stop() or a newer play() superseded this run, do not treat cancellation as an error
      if (this.generation !== run.gen && !timedOut) {
        run.finish();
        return;
      }
      if (this.generation !== run.gen) {
        run.finish();
        return;
      }
      this.activeRun = null;
      this.playing = false;
      options?.onError?.(err);
      run.finish();
      return;
    }

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignore resume rejection; continue check below
      }
      if (this.generation !== run.gen || audioArbiter.isMuted()) {
        run.finish();
        return;
      }
    }

    if (audioArbiter.isMuted() || this.generation !== run.gen) {
      run.finish();
      return;
    }

    try {
      const gain = ctx.createGain();
      const volume = clamp01(options?.volume ?? 1);
      const baseTime = ctx.currentTime;
      gain.gain.setValueAtTime(volume, baseTime);
      gain.connect(ctx.destination);
      run.gain = gain;

      let cursor = baseTime;
      const lastIndex = buffers.length - 1;

      for (let i = 0; i < buffers.length; i++) {
        if (i > 0) {
          cursor += gapSecBetweenClips(clipIds[i - 1], clipIds[i]);
        }
        const buf = buffers[i];
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(gain);
        run.sources.push(src);

        const isLast = i === lastIndex;
        src.onended = () => {
          try {
            src.disconnect();
          } catch {
            // Ignore already-disconnected source
          }
          if (isLast && this.generation === run.gen) {
            try {
              gain.disconnect();
            } catch {
              // Ignore
            }
            this.activeRun = null;
            this.playing = false;
            run.finish();
          }
        };

        src.start(cursor);
        const dur = Number.isFinite(buf.duration) && buf.duration > 0 ? buf.duration : 0;
        cursor += dur;
      }

      options?.onStart?.();
    } catch (err) {
      if (this.generation === run.gen) {
        this.cleanupRunNodes(run);
        this.activeRun = null;
        this.playing = false;
        options?.onError?.(err);
        run.finish();
      }
    }
  }

  /** Stopping mid-word fades the voice out quickly, so it never cuts off with a click. */
  private fadeOutRun(run: ActiveRun): boolean {
    const { gain, sources } = run;
    const ctx = this.ctx;
    if (!gain || !ctx || ctx.state !== 'running' || sources.length === 0) return false;
    const now = ctx.currentTime;
    const end = now + STOP_FADE_SEC;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, end);
      for (const src of sources) {
        src.onended = null;
        src.stop(end);
      }
      setTimeout(() => gain.disconnect(), STOP_FADE_SEC * 1000 + 100);
    } catch {
      return false;
    }
    run.sources = [];
    run.gain = null;
    return true;
  }

  private cleanupRunNodes(run: ActiveRun): void {
    if (this.fadeOutRun(run)) return;
    for (const src of run.sources) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        // Ignore if not started or already ended
      }
      try {
        src.disconnect();
      } catch {
        // Ignore
      }
    }
    run.sources.length = 0;
    if (run.gain) {
      try {
        run.gain.disconnect();
      } catch {
        // Ignore
      }
      run.gain = null;
    }
  }

  public stop(): void {
    this.generation += 1;
    const run = this.activeRun;
    this.activeRun = null;
    this.playing = false;
    if (!run) return;
    run.clearTimer();
    try {
      run.abortController?.abort();
    } catch {
      // Ignore
    }
    this.cleanupRunNodes(run);
    run.finish();
  }

  public async preload(voiceId: VoiceId, clipIds: readonly string[]): Promise<void> {
    if (clipIds.length === 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const unique = Array.from(new Set(clipIds)).filter(cid => !this.getCached(voiceId, cid));
    if (unique.length === 0) return;

    await Promise.all(
      unique.map(cid =>
        this.loadBuffer(ctx, voiceId, cid, undefined, 'preload').catch(() => {
          // Best-effort preload; ignore missing or offline clips
        })
      )
    );
  }

  /**
   * Fetches every clip of the chosen voice (6 at a time) so the service worker caches it for offline use.
   * Returns the number of clips that failed to download.
   */
  public async saveOffline(
    voiceId: VoiceId,
    onProgress?: (done: number, total: number) => void
  ): Promise<number> {
    const fetchFn = this.getFetch();
    const total = CLIPS.length;
    if (!fetchFn) {
      onProgress?.(0, total);
      return total;
    }

    let cursor = 0;
    let done = 0;
    let failed = 0;
    onProgress?.(0, total);

    const worker = async () => {
      while (cursor < total) {
        const idx = cursor++;
        const clip = CLIPS[idx];
        try {
          const resp = await fetchFn(clipUrl(voiceId, clip.id));
          if (!resp.ok) {
            failed += 1;
          } else {
            // Drain body so the service worker finishes caching the full response
            await resp.arrayBuffer();
          }
        } catch {
          failed += 1;
        }
        done += 1;
        onProgress?.(done, total);
      }
    };

    const lanes = Math.min(VOICE_MAX_CONCURRENT_FETCHES, Math.max(1, total));
    await Promise.all(Array.from({ length: lanes }, () => worker()));
    return failed;
  }

  /** @internal Clears cached buffers and context reference (used in unit tests). */
  public resetForTests(): void {
    this.stop();
    this.cache.clear();
    this.ctx = null;
  }
}

export const voicePlayer = new VoicePlayerService();
