/**
 * Pure spoken-voice catalogue for recorded MP3 clips across five voices.
 * Runs directly in Node (`node --experimental-strip-types`) and in the browser.
 */
import { PROGRAM_WEEKS } from './trainingProgram.ts';
import {
  ALL_ZONE_LINES,
  CLOSING_CUE_LINE,
  DEFAULT_OPENING,
  DEFAULT_TIPS,
  LOST_SIGNAL_LINE,
  PHASE_WORDS,
  SPOKEN_GUIDE_ON_LINE,
  numberToWords
} from './sessionVoiceData.ts';
import { MODULE_CATALOG, SUITE_CATALOG } from '../config/moduleCatalog.ts';
import { SENSORS } from './mcg_dipoleDsp.ts';

export type VoiceId = 'willow' | 'rowan' | 'june' | 'atlas' | 'sage';

export interface VoiceMeta {
  id: VoiceId;
  name: string;
  description: string;
}

export type VoiceClipRole = 'sentence' | 'lead' | 'tail' | 'number';

export interface VoiceClip {
  id: string;
  text: string;
  role: VoiceClipRole;
}

export const VOICES: readonly VoiceMeta[] = [
  { id: 'willow', name: 'Willow', description: 'Warm and soft' },
  { id: 'rowan', name: 'Rowan', description: 'Low and grounded' },
  { id: 'june', name: 'June', description: 'Clear and bright' },
  { id: 'atlas', name: 'Atlas', description: 'Deep and slow' },
  { id: 'sage', name: 'Sage', description: 'Quiet, close to a whisper' }
] as const;

export const DEFAULT_VOICE_ID: VoiceId = 'willow';

export const VOICE_SAMPLE_LINE = DEFAULT_OPENING;

export function isVoiceId(value: unknown): value is VoiceId {
  return typeof value === 'string' && VOICES.some(v => v.id === value);
}

/**
 * Splits normalized text into individual sentences without breaking inside decimals (e.g. 5.5).
 */
export function splitSentences(text: string): string[] {
  const normalized = text.trim().replace(/\s+/g, ' ');
  if (!normalized) return [];
  return normalized.split(/(?<=[.!?])\s+/).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Number vocabulary (0..99, 100..900, 1000..9000, point 0..9, minus)
// ---------------------------------------------------------------------------

const ONES = [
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
] as const;

const TENS = [
  '',
  '',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety'
] as const;

const WHOLE_0_TO_99: readonly string[] = Array.from({ length: 100 }, (_, n) => {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o === 0 ? TENS[t] : `${TENS[t]}-${ONES[o]}`;
});

const HUNDREDS: readonly string[] = Array.from({ length: 9 }, (_, i) => `${ONES[i + 1]} hundred`);
const THOUSANDS: readonly string[] = Array.from({ length: 9 }, (_, i) => `${ONES[i + 1]} thousand`);
const POINT_DIGITS: readonly string[] = Array.from({ length: 10 }, (_, d) => `point ${ONES[d]}`);

const NUMBER_CLIP_TEXTS: readonly string[] = [
  ...WHOLE_0_TO_99,
  ...HUNDREDS,
  ...THOUSANDS,
  ...POINT_DIGITS,
  'minus'
];

const NUMBER_TOKEN_RE = /^(-)?(\d+)(?:\.(\d+))?$/;

/**
 * Decomposes a numeric string (-9999.99 .. 9999.99, at most 2 decimals) into spoken number clip texts.
 * Returns null if the number exceeds 9999, has more than 2 decimal digits, or is not a valid number.
 */
export function numberSegments(raw: string): string[] | null {
  const m = NUMBER_TOKEN_RE.exec(raw);
  if (!m) return null;
  const neg = Boolean(m[1]);
  const intStr = m[2];
  const decStr = m[3];

  if (decStr !== undefined && decStr.length > 2) return null;

  const intVal = Number(intStr);
  if (!Number.isInteger(intVal) || intVal < 0 || intVal > 9999) return null;

  const out: string[] = [];
  if (neg) out.push('minus');

  if (intVal === 0) {
    out.push('zero');
  } else {
    const thousands = Math.floor(intVal / 1000);
    const hundreds = Math.floor((intVal % 1000) / 100);
    const rem = intVal % 100;
    if (thousands > 0) out.push(THOUSANDS[thousands - 1]);
    if (hundreds > 0) out.push(HUNDREDS[hundreds - 1]);
    if (rem > 0) out.push(WHOLE_0_TO_99[rem]);
  }

  if (decStr !== undefined) {
    out.push(POINT_DIGITS[Number(decStr[0])]);
    if (decStr.length === 2) {
      out.push(ONES[Number(decStr[1])]);
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Exhaustive catalogue of spoken sentences & {n} templates
// ---------------------------------------------------------------------------

const PROGRAM_OPENING_WEEK_SENTENCES: readonly string[] = PROGRAM_WEEKS.flatMap(w =>
  w.sessions.map((_, idx) => `Week ${numberToWords(w.week)}, session ${numberToWords(idx + 1)}.`)
);

const PROGRAM_TITLE_SENTENCES: readonly string[] = PROGRAM_WEEKS.flatMap(w =>
  w.sessions.map(s => `${s.title}.`)
);

const PROGRAM_TIP_SENTENCES: readonly string[] = PROGRAM_WEEKS.flatMap(w =>
  w.sessions.flatMap(s => s.tips)
);

const MODULE_SOUND_ACTIVE_SENTENCES: readonly string[] = [
  ...[...SUITE_CATALOG, ...MODULE_CATALOG].map(m => `${m.shortTitle} sound active.`),
  'Sound Studio sound active.'
];

const MCG_SENSOR_FLOOR_SENTENCES: readonly string[] = SENSORS.map(
  (_, idx) => `Modeled above the floor of ${SENSORS.slice(0, idx + 1).map(s => s.shortName).join(' and ')}.`
);

const MAYER_MASTERY_TIER_LABELS: readonly string[] = [
  'Calibrating',
  'Spark',
  'Harmonic',
  'Standing Wave',
  'Baroreflex Mastery',
  'Settling In',
  'First Wave',
  'Steady Groove',
  'Deep Rhythm',
  'Wave Master'
];

const HVMB_STAGE_DESCRIPTIONS: readonly string[] = [
  'An electrical spark sweeps down the center wall and the upper muscle ring tightens as pressure builds.',
  'His-Purkinje QRS excitation sweeps the septum; basal fibers stiffen and narrow the chamber as ventricular pressure rises.',
  'Inner and outer spiral layers wring like a towel, twisting the heart tip counter-clockwise and launching blood upward.',
  'Subendocardial (+60°) and subepicardial (-60°) tracts co-contract; the apex twists CCW (viewed from apex) while the base descends.',
  'The inner spiral lets go while the outer wrap recoils and untwists, opening the chamber to draw fresh blood inside.',
  'Subendocardial fibers relax while elastic recoil and residual subepicardial tension untwist the apex CW, creating diastolic suction.',
  'Fresh blood rushes in with a gentle swirl and smoothly widens both lower chambers.',
  'Early diastolic inflow forms a low-loss swirling vortex ring refilling both the conical LV and crescentic RV cavities.',
  'A brief, still resting pause before the next heartbeat spark fires.',
  'Isoelectric mechanical stillness prior to the next AV-node and His-Purkinje depolarization wave.'
];

const SPACE_WEATHER_INTUITIVE_STATES: readonly string[] = [
  'calm',
  'a bit restless',
  'active',
  'storm'
];

const SPACE_WEATHER_CLASSICAL_STATES: readonly string[] = [
  'quiet',
  'unsettled',
  'active',
  'storm'
];

const BREATH_AUDIO_WORDS: readonly string[] = [
  'Deep breath in',
  'Inhale',
  'Exhale',
  'Hold',
  'Still point',
  'Rest',
  'Hold empty'
];

const SESSION_CLOSING_TEMPLATES: readonly string[] = [
  'That is {n} second.',
  'That is {n} seconds.',
  'That is {n} minute.',
  'That is {n} minutes.',
  'That is {n} minute and {n} second.',
  'That is {n} minute and {n} seconds.',
  'That is {n} minutes and {n} second.',
  'That is {n} minutes and {n} seconds.',
  'Your heart moved with your breath for {n} second.',
  'Your heart moved with your breath for {n} seconds.',
  'Your heart moved with your breath for {n} minute.',
  'Your heart moved with your breath for {n} minutes.',
  'Your heart moved with your breath for {n} minute and {n} second.',
  'Your heart moved with your breath for {n} minute and {n} seconds.',
  'Your heart moved with your breath for {n} minutes and {n} second.',
  'Your heart moved with your breath for {n} minutes and {n} seconds.'
];

const RAW_SENTENCES: readonly string[] = [
  // Session voice & 4-week program
  DEFAULT_OPENING,
  ...DEFAULT_TIPS,
  ...splitSentences(LOST_SIGNAL_LINE),
  CLOSING_CUE_LINE,
  SPOKEN_GUIDE_ON_LINE,
  ...ALL_ZONE_LINES.flatMap(splitSentences),
  ...PHASE_WORDS,
  ...PROGRAM_OPENING_WEEK_SENTENCES,
  ...PROGRAM_TITLE_SENTENCES,
  ...PROGRAM_TIP_SENTENCES,
  ...SESSION_CLOSING_TEMPLATES,

  // Breath audio engine whisper cues
  ...BREATH_AUDIO_WORDS,

  // Shared UI voice toggles
  'Voice guidance on',
  'Voice on',

  // Universal module audio engine
  ...MODULE_SOUND_ACTIVE_SENTENCES,
  'Heart rate {n}, coherence {n} percent.',
  'Coherence {n} percent.',
  'Coherence lock at {n} percent.',

  // Bentov Standing Wave
  'Close your eyes and sit tall.',
  'Stage one: natural baseline breathing for fifteen seconds.',
  'Gently exhale and pause comfortably for up to {n} seconds.',
  'Press spacebar anytime to release early.',
  'Released safely.',
  'Continue with calm, shallow breathing to sustain the standing wave.',
  'Release smoothly.',
  'Resume effortless, shallow breathing to sustain the standing wave.',
  'Protocol complete.',
  'Gently return attention to the room.',
  'Gently exhale and pause comfortably.',

  // Diagnostics
  'No live sensor signal detected.',
  'Connect a chest strap or start the simulator.',
  'Simulator mode.',
  'Live hardware sensor.',
  'Signal quality {n} percent.',
  'Heart rate {n} beats per minute.',
  'R M S S D {n} milliseconds.',
  'Warming up, {n} beats collected.',
  'Cardiopulmonary lock {n} percent.',
  'Warning: artifact rate exceeds 20 percent.',

  // Dyadic Sync
  'Your hearts are in step.',
  'Deep dyadic phase lock.',

  // HVMB Heart stage descriptions
  ...HVMB_STAGE_DESCRIPTIONS,

  // Interoception Lab
  'Close your eyes and rest attention on your chest.',
  'Begin counting at the chime.',
  'Stop counting.',
  'Open your eyes and enter the number of heartbeats you felt.',
  'Actual beats {n}.',
  'You counted {n}.',
  'Accuracy {n} percent.',
  'Close your eyes and listen to eight heartbeat tones.',
  'Were the tones in sync with your heartbeat, or delayed?',
  'Press S for sync, or D for delayed.',
  'Correct.',
  'Missed.',
  'Those tones were in sync.',
  'Those tones were delayed.',
  'Those tones were actually in sync.',
  'Those tones were actually delayed.',

  // Mayer Wave
  'In the groove.',
  'Stay relaxed.',
  'Baroreflex locked.',
  ...MAYER_MASTERY_TIER_LABELS.map(label => `${label} milestone reached.`),
  'Next pace: {n} breaths per minute.',
  'Sweep complete.',
  'Your best resonance pace is {n} breaths per minute.',

  // Pre-Stimulus Lab
  'Starting {n} trials.',
  'Relax, and keep still.',
  'Session complete.',
  'Results are unsealed.',

  // Resonance Tuner
  'Your best pace today is {n} breaths per minute.',

  // Space Weather
  'Space weather data is not available right now.',
  'This is pretend data.',
  ...SPACE_WEATHER_INTUITIVE_STATES.map(state => `Earth's magnetic weather is ${state}, {n} out of 9.`),
  'The solar wind is blowing at {n} kilometers a second.',
  "The Sun's field points south, so more energy is getting in.",
  "The Sun's field points north, so Earth is well shielded.",
  'Simulated scenario.',
  ...SPACE_WEATHER_CLASSICAL_STATES.map(state => `Geomagnetic conditions ${state}.`),
  'Planetary K index {n}.',
  'Solar wind {n} kilometers per second.',
  'I M F B z {n} nanotesla, southward.',
  'I M F B z {n} nanotesla, northward.',

  // Telemetry
  'Signal check passed.',
  'Average quality {n} percent.',
  'Data is ready for HRV.',
  'Signal check needs attention.',
  'Simulator mode cannot pass the hardware signal check.',
  'Sensor disconnected.',
  'Not enough live samples collected.',
  'Average signal quality {n} percent.',
  'Artifacts peaked at {n} percent.',
  '{n} beat gap over two seconds.',
  '{n} beat gaps over two seconds.',
  'Poor skin contact {n} percent of the time.',
  'Signal quality gate active {n} percent of the check.',
  'Chest strap.',
  'Camera optical mode.',
  'Standby.',
  'Warming up, {n} of {n} beats received.',
  'Signal quality {n} percent, artifacts {n} percent.',
  'No active stream.',
  'Strap contact is poor.',
  'Waiting for heartbeats.',

  // Time Dilation
  'Ready.',
  'Close your eyes.',
  'Press spacebar when {n} seconds feel complete.',
  'Begin at the chime.',
  'Watch the sweep hand for ten seconds, then close your eyes at the second chime and press spacebar every ten seconds.',
  'Close your eyes now.',
  'Tap spacebar every ten seconds.',
  'Recorded {n} real seconds.',
  'Time stretched wider.',
  'Time felt faster.',
  'Right on the clock.',

  // Zero Point
  'Stillness held for 0:30.',
  'Stillness held for 1:00.',
  'Stillness held for 2:00.',
  'Stillness held for 5:00.',
  'Zero point stillness held {n} seconds.',
  'Stillness locked.',
  'Zero point lock.',
  'Deep stillness locked.',
  'Zero point stillness locked.',

  // MCG Dipole
  'No current magnetometer could detect it at this distance.',
  ...MCG_SENSOR_FLOOR_SENTENCES,
  'At {n} centimeters, the modeled cardiac magnetic field peaks near {n} nanotesla.',
  'At {n} centimeters, the modeled cardiac magnetic field peaks near {n} picotesla.',
  'At {n} centimeters, the modeled cardiac magnetic field peaks near {n} femtotesla.',
  'At {n} inches from your chest, the modeled magnetic bubble is around {n} percent of chest strength.',
  'At {n} inches from your chest, the modeled magnetic bubble is around under one tenth of a percent of chest strength.'
];

// Deduplicate while preserving order
export const SENTENCES: readonly string[] = (() => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of RAW_SENTENCES) {
    const clean = raw.trim().replace(/\s+/g, ' ');
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
})();

// ---------------------------------------------------------------------------
// Compiled lookup tables & template matchers
// ---------------------------------------------------------------------------

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanTemplatePart(rawPart: string, isAfterNumber: boolean): string {
  let cleaned = rawPart.trim();
  if (isAfterNumber) {
    cleaned = cleaned.replace(/^,\s*/, '');
  }
  // Never emit standalone terminal punctuation (e.g. ".") as an audio clip
  if (!/[a-z0-9]/i.test(cleaned)) return '';
  return cleaned;
}

interface CompiledTemplate {
  template: string;
  regex: RegExp;
  /** Length = numPlaceholders + 1; empty string marks omitted piece. */
  parts: readonly string[];
}

const FIXED_SENTENCE_SET = new Set<string>();
const COMPILED_TEMPLATES: CompiledTemplate[] = [];

for (const entry of SENTENCES) {
  if (!entry.includes('{n}')) {
    FIXED_SENTENCE_SET.add(entry);
    continue;
  }
  const rawParts = entry.split('{n}');
  const pattern = `^${rawParts.map(escapeRegex).join('(-?\\d+(?:\\.\\d+)?)')}$`;
  const parts = rawParts.map((p, idx) => cleanTemplatePart(p, idx > 0));
  COMPILED_TEMPLATES.push({
    template: entry,
    regex: new RegExp(pattern),
    parts
  });
}

/**
 * Resolves any spoken text into ordered clip texts, or null if any sentence or number is unknown.
 */
export function segmentsFor(text: string): string[] | null {
  const sentences = splitSentences(text);
  if (sentences.length === 0) return null;

  const result: string[] = [];
  for (const sentence of sentences) {
    if (FIXED_SENTENCE_SET.has(sentence)) {
      result.push(sentence);
      continue;
    }

    let matched = false;
    for (let i = 0; i < COMPILED_TEMPLATES.length; i++) {
      const tpl = COMPILED_TEMPLATES[i];
      const m = tpl.regex.exec(sentence);
      if (!m) continue;

      const segs: string[] = [];
      let numbersValid = true;
      for (let p = 0; p < tpl.parts.length; p++) {
        if (tpl.parts[p]) segs.push(tpl.parts[p]);
        if (p < tpl.parts.length - 1) {
          const numSegs = numberSegments(m[p + 1]);
          if (!numSegs) {
            numbersValid = false;
            break;
          }
          segs.push(...numSegs);
        }
      }
      if (!numbersValid) return null;
      result.push(...segs);
      matched = true;
      break;
    }

    if (!matched) return null;
  }

  return result;
}

// ---------------------------------------------------------------------------
// Deterministic role-free clip IDs & CLIPS table
// ---------------------------------------------------------------------------

/**
 * Stable 64-bit FNV-1a hash of role-free text, encoded in lowercase [a-z0-9].
 */
export function clipIdForText(text: string): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * prime) & mask;
  }
  return h.toString(36).padStart(10, '0').slice(0, 10);
}

const builtClips: VoiceClip[] = [];
const clipByTextMap = new Map<string, VoiceClip>();
const clipByIdMap = new Map<string, VoiceClip>();

function registerClip(text: string, role: VoiceClipRole): void {
  if (!text || clipByTextMap.has(text)) return;
  const id = clipIdForText(text);
  const existingById = clipByIdMap.get(id);
  if (existingById && existingById.text !== text) {
    throw new Error(`Voice clip ID collision for "${text}" and "${existingById.text}" (${id})`);
  }
  const clip: VoiceClip = { id, text, role };
  builtClips.push(clip);
  clipByTextMap.set(text, clip);
  clipByIdMap.set(id, clip);
}

for (const numText of NUMBER_CLIP_TEXTS) {
  registerClip(numText, 'number');
}
for (const fixed of FIXED_SENTENCE_SET) {
  registerClip(fixed, 'sentence');
}
for (const tpl of COMPILED_TEMPLATES) {
  const lastIdx = tpl.parts.length - 1;
  for (let i = 0; i < tpl.parts.length; i++) {
    const part = tpl.parts[i];
    if (!part) continue;
    registerClip(part, i === lastIdx ? 'tail' : 'lead');
  }
}

export const CLIPS: readonly VoiceClip[] = builtClips;
export const CLIP_BY_TEXT: ReadonlyMap<string, VoiceClip> = clipByTextMap;
export const CLIP_BY_ID: ReadonlyMap<string, VoiceClip> = clipByIdMap;

/**
 * Resolves spoken text directly to ordered clip IDs, or null if any part is unknown.
 */
export function clipIdsFor(text: string): string[] | null {
  const segs = segmentsFor(text);
  if (!segs) return null;
  const ids: string[] = [];
  for (const seg of segs) {
    const clip = clipByTextMap.get(seg);
    if (!clip) return null;
    ids.push(clip.id);
  }
  return ids;
}

// ---------------------------------------------------------------------------
// Asset URL resolution (Vite BASE_URL guarded for Node)
// ---------------------------------------------------------------------------

const RAW_BASE =
  typeof import.meta !== 'undefined' &&
  import.meta.env &&
  typeof import.meta.env.BASE_URL === 'string'
    ? import.meta.env.BASE_URL
    : '/';

const BASE = RAW_BASE.endsWith('/') ? RAW_BASE : `${RAW_BASE}/`;

export function clipUrl(voiceId: VoiceId, clipId: string): string {
  return `${BASE}audio/voices/${voiceId}/${clipId}.mp3`;
}
