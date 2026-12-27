import { audioArbiter } from './audioArbiter.ts';
import { sensoryCueEngine } from './sensoryCueEngine.ts';
import type { BreathPhase } from '../types.ts';
import type { ProgramVoiceLevel } from './trainingProgram.ts';

export type VoiceZone = 'low' | 'mid' | 'high';

export interface VoiceHeartInput {
  measured: boolean;
  settling: boolean;
  lost: boolean;
  zone: VoiceZone | null;
}

export interface VoiceTickInput {
  elapsedSec: number;
  remainingSec: number | null;
  cycle: number;
  phase: BreathPhase;
  phaseChanged: boolean;
  cycleSec: number;
  phaseSec?: number;
  speaking: boolean;
  heart: VoiceHeartInput;
}

export interface VoiceUtterance {
  kind: 'word' | 'line';
  text: string;
}

export interface VoicePlannerOptions {
  voice: ProgramVoiceLevel;
  tips: readonly string[];
  opening: string;
}

export interface SessionVoiceState {
  on: boolean;
  available: boolean;
  active: boolean;
  caption: string | null;
  title: string | null;
}

export interface SessionVoiceBeginOptions {
  title: string | null;
  voice: ProgramVoiceLevel;
  tips: readonly string[];
  opening: string;
}

export const SESSION_VOICE_STORAGE_KEY = 'heartapp_session_voice_v1';
export const DEFAULT_OPENING = 'Settle in, and follow the breath.';

export const DEFAULT_TIPS: readonly string[] = [
  'Let your shoulders drop and your jaw rest loose.',
  'Breathe in through your nose and let the belly stay soft.',
  'Keep each breath light and easy, with no need to fill up.',
  'When your mind drifts, gently bring it back to the breath.'
];

const INITIAL_WORD_CYCLES: Record<ProgramVoiceLevel, number> = {
  full: 6,
  some: 4,
  light: 2
};

const SLOT_INTERVAL_SEC: Record<ProgramVoiceLevel, number> = {
  full: 45,
  some: 80,
  light: 180
};

const POST_LINE_WORD_CYCLES: Record<ProgramVoiceLevel, number> = {
  full: 2,
  some: 1,
  light: 0
};

const MIN_WORD_PHASE_SEC = 1.2;
const SPEECH_WATCHDOG_MS = 12_000;
const SOUNDSCAPE_DUCK_SCALE = 0.45;
const LOST_SIGNAL_LINE = 'Your heart signal is faint. Check that the sensor sits snug on your skin.';
const CLOSING_CUE_LINE = 'Three more breaths.';

const ZONE_LINES: Record<VoiceZone, readonly string[]> = {
  high: [
    'Your heart is moving with your breath. Stay right there.',
    'Heart and breath are moving together now. Keep it easy.',
    'Your heart is in step with your breathing. Nothing to change.',
    'Your heart is following the breath. Let it carry on.'
  ],
  low: [
    'Let the breath get smaller and softer. There is nothing to push.',
    'Ease your shoulders and let the exhale take its time.',
    'No need to force the rhythm. Just settle into a gentle breath.',
    'Soften your belly and let each breath stay light and unhurried.'
  ],
  mid: [
    'Part of your heart rhythm is following the breath. Keep going.',
    'Stay with the pace. Let the exhale stay smooth and even.',
    'Your heart is partly with the breath. Keep it relaxed.'
  ]
};

const ONES_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen'
];

const TENS_WORDS = ['', '', 'twenty', 'thirty', 'forty', 'fifty'];

export function numberToWords(n: number): string {
  const v = Math.max(0, Math.round(n));
  if (v < 20) return ONES_WORDS[v];
  if (v < 60) {
    const tens = Math.floor(v / 10);
    const ones = v % 10;
    return ones === 0 ? TENS_WORDS[tens] : `${TENS_WORDS[tens]}-${ONES_WORDS[ones]}`;
  }
  return String(v);
}

function durationToWords(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  if (mins === 0) {
    return `${numberToWords(secs)} ${secs === 1 ? 'second' : 'seconds'}`;
  }
  const minPart = `${numberToWords(mins)} ${mins === 1 ? 'minute' : 'minutes'}`;
  if (secs === 0) return minPart;
  const secPart = `${numberToWords(secs)} ${secs === 1 ? 'second' : 'seconds'}`;
  return `${minPart} and ${secPart}`;
}

export function closingLine(input: { durationSec: number; highSec: number | null }): string {
  const first = `That is ${durationToWords(input.durationSec)}.`;
  if (typeof input.highSec === 'number' && Number.isFinite(input.highSec) && input.highSec >= 5) {
    return `${first} Your heart moved with your breath for ${durationToWords(input.highSec)}.`;
  }
  return first;
}

function phaseWord(phase: BreathPhase): string {
  if (phase === 'Inhale') return 'Breathe in';
  if (phase === 'Exhale') return 'Breathe out';
  if (phase === 'Hold (Full)') return 'Hold';
  return 'Rest';
}

export class VoicePlanner {
  private readonly initialWordCycles: number;
  private readonly slotIntervalSec: number;
  private readonly postLineWordCycles: number;
  private readonly tips: readonly string[];
  private readonly opening: string;

  private openingSpoken = false;
  private firstSlotDone = false;
  private lastLineElapsedSec = 0;
  private lastLineCycle = -1;
  private wordCyclesUntil: number;
  private tipIndex = 0;
  private lostSpokenCount = 0;
  private lastSlotWasHeart = false;
  private zoneCursor: Record<VoiceZone, number> = { high: 0, mid: 0, low: 0 };
  private closingCueSpoken = false;

  constructor(options: VoicePlannerOptions) {
    this.initialWordCycles = INITIAL_WORD_CYCLES[options.voice];
    this.slotIntervalSec = SLOT_INTERVAL_SEC[options.voice];
    this.postLineWordCycles = POST_LINE_WORD_CYCLES[options.voice];
    this.tips = [...options.tips];
    this.opening = options.opening;
    this.wordCyclesUntil = this.initialWordCycles;
  }

  next(input: VoiceTickInput): VoiceUtterance | null {
    if (this.closingCueSpoken) return null;
    if (!input.phaseChanged || input.speaking) return null;

    const isInhale = input.phase === 'Inhale';

    // Cycle 0: opening line on inhale only; no phase words on cycle 0.
    if (input.cycle === 0) {
      if (isInhale && !this.openingSpoken) {
        this.openingSpoken = true;
        this.lastLineElapsedSec = input.elapsedSec;
        this.lastLineCycle = 0;
        return { kind: 'line', text: this.opening };
      }
      return null;
    }

    // "Three more breaths." once when remainingSec falls to <= 3 cycles (only for sessions >= 60 s).
    if (
      isInhale &&
      input.remainingSec !== null &&
      Number.isFinite(input.remainingSec) &&
      input.remainingSec > 0 &&
      input.cycleSec > 0 &&
      input.elapsedSec + input.remainingSec >= 60 &&
      input.remainingSec <= 3 * input.cycleSec
    ) {
      this.closingCueSpoken = true;
      return { kind: 'line', text: CLOSING_CUE_LINE };
    }

    // Initial word cycles (1..N) and post-line word cycles.
    if (input.cycle > this.lastLineCycle && input.cycle <= this.wordCyclesUntil) {
      if (input.phaseSec !== undefined && input.phaseSec < MIN_WORD_PHASE_SEC) {
        return null;
      }
      return { kind: 'word', text: phaseWord(input.phase) };
    }

    // Line slots occur on inhale only, starting two cycles after the initial word cycles end.
    if (!isInhale) return null;
    if (input.cycle < this.initialWordCycles + 2) return null;

    const slotDue = !this.firstSlotDone
      ? true
      : input.elapsedSec - this.lastLineElapsedSec >= this.slotIntervalSec - 1e-6;
    if (!slotDue) return null;

    const line = this.pickSlotLine(input.heart);
    this.firstSlotDone = true;
    this.lastLineElapsedSec = input.elapsedSec;
    if (!line) {
      // Nothing left to say: lead a breath or two in words instead, so closed eyes keep the pace.
      this.lastSlotWasHeart = false;
      if (this.postLineWordCycles === 0) return null;
      this.wordCyclesUntil = input.cycle + this.postLineWordCycles - 1;
      this.lastLineCycle = input.cycle - 1;
      if (input.phaseSec !== undefined && input.phaseSec < MIN_WORD_PHASE_SEC) return null;
      return { kind: 'word', text: phaseWord(input.phase) };
    }
    this.lastLineCycle = input.cycle;
    this.wordCyclesUntil = input.cycle + this.postLineWordCycles;
    return { kind: 'line', text: line };
  }

  private pickSlotLine(heart: VoiceHeartInput): string | null {
    if (heart.measured && heart.lost && this.lostSpokenCount < 2) {
      this.lostSpokenCount += 1;
      this.lastSlotWasHeart = true;
      return LOST_SIGNAL_LINE;
    }

    const canSpeakHeart =
      !this.lastSlotWasHeart &&
      heart.measured &&
      !heart.settling &&
      !heart.lost &&
      heart.zone !== null;

    if (canSpeakHeart && heart.zone !== null) {
      const list = ZONE_LINES[heart.zone];
      const idx = this.zoneCursor[heart.zone];
      this.zoneCursor[heart.zone] = idx + 1;
      this.lastSlotWasHeart = true;
      return list[idx % list.length];
    }

    if (this.tipIndex < this.tips.length) {
      const tip = this.tips[this.tipIndex];
      this.tipIndex += 1;
      this.lastSlotWasHeart = false;
      return tip;
    }

    return null;
  }
}

function loadVoicePref(): boolean {
  try {
    return globalThis.localStorage?.getItem(SESSION_VOICE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveVoicePref(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(SESSION_VOICE_STORAGE_KEY, on ? '1' : '0');
  } catch {
    // Storage restricted; keep state in memory
  }
}

function hasSpeechSynthesis(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export class SessionVoice {
  private prefOn: boolean;
  private planner: VoicePlanner | null = null;
  private active = false;
  private caption: string | null = null;
  private title: string | null = null;
  private claimed = false;

  private ownSpeaking = false;
  private awaitingStart = false;
  private speechStartedAtMs = 0;
  private speechWatchdog: ReturnType<typeof setTimeout> | null = null;

  private readonly listeners = new Set<() => void>();
  private state: SessionVoiceState;

  constructor() {
    this.prefOn = loadVoicePref();
    this.state = this.buildState();

    audioArbiter.register(
      'session-voice',
      'VOICE',
      () => {
        this.claimed = false;
        this.cancelOwnSpeech();
        if (!audioArbiter.isMuted() && this.prefOn) {
          this.prefOn = false;
          saveVoicePref(false);
          this.publish();
        }
      },
      { label: 'Spoken guide' }
    );

    sensoryCueEngine.subscribe(() => {
      this.publish();
    });

    sensoryCueEngine.subscribeSpeaking(speaking => {
      if (speaking) {
        if (this.ownSpeaking) {
          this.awaitingStart = false;
        }
      } else if (this.ownSpeaking && !this.awaitingStart) {
        this.finishOwnSpeechTracking();
      }
    });
  }

  isAvailable(): boolean {
    return hasSpeechSynthesis();
  }

  isOn(): boolean {
    return this.prefOn && sensoryCueEngine.getConfig().voiceEnabled;
  }

  setOn(next: boolean): void {
    const target = Boolean(next);
    this.prefOn = target;
    saveVoicePref(target);

    if (target) {
      if (!sensoryCueEngine.getConfig().voiceEnabled) {
        sensoryCueEngine.updateConfig({ voiceEnabled: true });
      }
      this.publish();
      if (!audioArbiter.isMuted()) {
        this.speakOwn('Spoken guide on.');
      }
    } else {
      this.cancelOwnSpeech();
      if (this.claimed) {
        this.claimed = false;
        audioArbiter.release('session-voice');
      }
      this.publish();
    }
  }

  getState = (): SessionVoiceState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  begin(options: SessionVoiceBeginOptions): void {
    this.cancelOwnSpeech(); // "Spoken guide on." must not swallow the opening line
    this.planner = new VoicePlanner({
      voice: options.voice,
      tips: options.tips,
      opening: options.opening
    });
    this.active = true;
    this.title = options.title;
    this.caption = null;
    this.claimed = false;
    this.publish();
  }

  tick(input: Omit<VoiceTickInput, 'speaking'>): VoiceUtterance | null {
    if (!this.planner || !this.active) return null;

    if (this.ownSpeaking && Date.now() - this.speechStartedAtMs >= SPEECH_WATCHDOG_MS) {
      this.finishOwnSpeechTracking();
    }

    const voiceActive = this.isOn() && !audioArbiter.isMuted();
    const speaking = voiceActive && this.ownSpeaking;

    const utterance = this.planner.next({ ...input, speaking });
    if (!utterance) return null;

    if (utterance.kind === 'line') {
      this.caption = utterance.text;
      this.publish();
    }

    if (voiceActive) {
      if (!this.claimed) {
        this.claimed = true;
        audioArbiter.claim('session-voice', 'VOICE');
      }
      this.speakOwn(utterance.text);
    }

    return utterance;
  }

  end(): void {
    if (!this.active && !this.planner && !this.claimed) return;
    this.cancelOwnSpeech();
    this.teardownSession();
  }

  finish(input: { durationSec: number; highSec: number | null }): void {
    const shouldSpeak = this.isOn() && !audioArbiter.isMuted();
    const line = shouldSpeak ? closingLine(input) : null;
    this.teardownSession();
    if (line) {
      this.speakOwn(line);
    }
  }

  private teardownSession(): void {
    this.planner = null;
    this.active = false;
    this.caption = null;
    this.title = null;
    if (this.claimed) {
      this.claimed = false;
      audioArbiter.release('session-voice');
    }
    this.publish();
  }

  private speakOwn(text: string): void {
    if (!hasSpeechSynthesis() || audioArbiter.isMuted() || !this.isOn()) return;
    this.ownSpeaking = true;
    this.awaitingStart = true;
    this.speechStartedAtMs = Date.now();
    this.clearWatchdog();
    audioArbiter.setSoundscapeDuck('session-voice', SOUNDSCAPE_DUCK_SCALE);
    const timer = setTimeout(() => {
      this.speechWatchdog = null;
      this.finishOwnSpeechTracking();
    }, SPEECH_WATCHDOG_MS);
    if (typeof timer === 'object' && timer !== null && 'unref' in timer && typeof timer.unref === 'function') {
      timer.unref();
    }
    this.speechWatchdog = timer;
    sensoryCueEngine.speak(text, { interrupt: false, leadIn: false });
  }

  private finishOwnSpeechTracking(): void {
    this.ownSpeaking = false;
    this.awaitingStart = false;
    this.clearWatchdog();
    audioArbiter.clearSoundscapeDuck('session-voice');
  }

  private cancelOwnSpeech(): void {
    const wasOurs = this.ownSpeaking;
    this.finishOwnSpeechTracking();
    if (wasOurs) {
      sensoryCueEngine.cancelSpeech();
    }
  }

  private clearWatchdog(): void {
    if (this.speechWatchdog !== null) {
      clearTimeout(this.speechWatchdog);
      this.speechWatchdog = null;
    }
  }

  private buildState(): SessionVoiceState {
    return {
      on: this.isOn(),
      available: this.isAvailable(),
      active: this.active,
      caption: this.caption,
      title: this.title
    };
  }

  private publish(): void {
    const next = this.buildState();
    if (
      next.on === this.state.on &&
      next.available === this.state.available &&
      next.active === this.state.active &&
      next.caption === this.state.caption &&
      next.title === this.state.title
    ) {
      return;
    }
    this.state = next;
    this.listeners.forEach(fn => {
      try {
        fn();
      } catch {
        // Isolate subscriber errors
      }
    });
  }
}

export const sessionVoice = new SessionVoice();
