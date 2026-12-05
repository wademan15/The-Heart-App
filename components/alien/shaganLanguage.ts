/**
 * Shag-An (Šag-An, "Heart-Star") — Neo-Sumerian Constructed Language & Cuneiform Engine
 *
 * Grounded in authentic Sumerian lexical roots (šag "heart", an "sky/star", zi "breath/life",
 * šir "song/wave", kù "pure/gold", me "cosmic order/fractal law", ki "earth/vessel", a "water/tide",
 * silim "peace/wholeness", u₄ "cycle/time", ne "ember/spark", dim "weave/pillar", kur "horizon/ridge",
 * gal "great/cathedral", igi "eye/inner gaze", gur "orbit/torus") combined with agglutinative
 * grammatical particles and a 26-glyph phonetic wedge syllabary rendered via ShaganCuneiform.ttf.
 */

export type ShaganLogogramId =
  | 'AN'
  | 'SHAG'
  | 'ZI'
  | 'SHIR'
  | 'KU'
  | 'ME'
  | 'KI'
  | 'A'
  | 'SILIM'
  | 'U'
  | 'NE'
  | 'DIM'
  | 'KUR'
  | 'GAL'
  | 'IGI'
  | 'GUR';

export interface ShaganLogogram {
  id: ShaganLogogramId;
  codePoint: number;
  glyph: string;
  reading: string;
  sumerianRoot: string;
  meaning: string;
  domain: string;
}

export interface ShaganLetter {
  letter: string;
  codePoint: number;
  glyph: string;
  syllable: string;
  wedgeClass: string;
}

export interface ShaganNumeral {
  digit: number;
  codePoint: number;
  glyph: string;
  sumerianName: string;
}

export interface ShaganTranslation {
  glyphs: string;
  transliteration: string;
  gloss: string;
}

export const SHAGAN_DIVIDERS = {
  word: '\uE134',
  compound: '\uE135',
  register: '\uE136',
  pause: '\uE137'
} as const;

export const SHAGAN_LOGOGRAMS: readonly ShaganLogogram[] = [
  {
    id: 'AN',
    codePoint: 0xe100,
    glyph: '\uE100',
    reading: 'AN',
    sumerianRoot: 'an (dingir)',
    meaning: 'Star / Cosmos',
    domain: 'Celestial Resonance & Coherence Stars'
  },
  {
    id: 'SHAG',
    codePoint: 0xe101,
    glyph: '\uE101',
    reading: 'ŠAG',
    sumerianRoot: 'šag₄',
    meaning: 'Heart / Core',
    domain: 'Cardiac Rhythm & Helical Chamber'
  },
  {
    id: 'ZI',
    codePoint: 0xe102,
    glyph: '\uE102',
    reading: 'ZI',
    sumerianRoot: 'zi',
    meaning: 'Breath / Life',
    domain: 'Pulmonary Tide & Vagal Pacing'
  },
  {
    id: 'SHIR',
    codePoint: 0xe103,
    glyph: '\uE103',
    reading: 'ŠIR',
    sumerianRoot: 'šir₃',
    meaning: 'Song / Harmonic',
    domain: 'Acoustic Resonance & Spectral Chords'
  },
  {
    id: 'KU',
    codePoint: 0xe104,
    glyph: '\uE104',
    reading: 'KÙ',
    sumerianRoot: 'kug / kù',
    meaning: 'Pure Gold / Lock',
    domain: '24k Coherence Ignition & Sacred Clarity'
  },
  {
    id: 'ME',
    codePoint: 0xe105,
    glyph: '\uE105',
    reading: 'ME',
    sumerianRoot: 'me',
    meaning: 'Cosmic Law / 1/f',
    domain: 'Fractal Criticality & Living Order'
  },
  {
    id: 'KI',
    codePoint: 0xe106,
    glyph: '\uE106',
    reading: 'KI',
    sumerianRoot: 'ki',
    meaning: 'Earth / Vessel',
    domain: 'Somatic Grounding & Planetary Body'
  },
  {
    id: 'A',
    codePoint: 0xe107,
    glyph: '\uE107',
    reading: 'A',
    sumerianRoot: 'a',
    meaning: 'Water / Tide',
    domain: 'Fluid Waveforms & Mirror Stillness'
  },
  {
    id: 'SILIM',
    codePoint: 0xe108,
    glyph: '\uE108',
    reading: 'SILIM',
    sumerianRoot: 'silim',
    meaning: 'Peace / Unity',
    domain: 'Dyadic Harmony & Somatic Stillness'
  },
  {
    id: 'U',
    codePoint: 0xe109,
    glyph: '\uE109',
    reading: 'U₄',
    sumerianRoot: 'ud / u₄',
    meaning: 'Cycle / Time',
    domain: 'Circadian Arc & Felt Duration'
  },
  {
    id: 'NE',
    codePoint: 0xe10a,
    glyph: '\uE10A',
    reading: 'NE',
    sumerianRoot: 'ne',
    meaning: 'Spark / Impulse',
    domain: 'Bioelectric ECG & Purkinje Fire'
  },
  {
    id: 'DIM',
    codePoint: 0xe10b,
    glyph: '\uE10B',
    reading: 'DIM',
    sumerianRoot: 'dim₂ / dim',
    meaning: 'Loom / Pillar',
    domain: 'Cymatic Weave & Harmonic Architecture'
  },
  {
    id: 'KUR',
    codePoint: 0xe10c,
    glyph: '\uE10C',
    reading: 'KUR',
    sumerianRoot: 'kur',
    meaning: 'Horizon / Ridge',
    domain: 'Liminal Boundary & Canyon Strata'
  },
  {
    id: 'GAL',
    codePoint: 0xe10d,
    glyph: '\uE10D',
    reading: 'GAL',
    sumerianRoot: 'gal',
    meaning: 'Great / Cathedral',
    domain: 'Expansive Field & Amplified State'
  },
  {
    id: 'IGI',
    codePoint: 0xe10e,
    glyph: '\uE10E',
    reading: 'IGI',
    sumerianRoot: 'igi',
    meaning: 'Inner Eye / Sense',
    domain: 'Interoception & Mind Aperture'
  },
  {
    id: 'GUR',
    codePoint: 0xe10f,
    glyph: '\uE10F',
    reading: 'GUR',
    sumerianRoot: 'gur',
    meaning: 'Orbit / Torus',
    domain: 'Closed Loop, Halo & Astrolabe Ring'
  }
];

export const SHAGAN_LOGOGRAM_MAP: Record<ShaganLogogramId, ShaganLogogram> = SHAGAN_LOGOGRAMS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ShaganLogogramId, ShaganLogogram>
);

const LETTER_SYLLABLES: readonly [string, string, string][] = [
  ['A', 'a', 'Converging Twin Obliques'],
  ['B', 'ba', 'Vertical Spine + Twin Bars'],
  ['C', 'ka', 'Winkelhaken + Twin Caps'],
  ['D', 'da', 'Spine + Oblique Cradle'],
  ['E', 'en', 'Tri-Bar Horizontal Register'],
  ['F', 'fa', 'Spine + Upper Twin Bars'],
  ['G', 'ga', 'Enclosure + Sentinel Wedge'],
  ['H', 'ha', 'Twin Uprights + Crossbars'],
  ['I', 'i', 'Notched Pillar + Twin Hooks'],
  ['J', 'ja', 'Pillar + Basal Hook'],
  ['K', 'ku', 'Spine + Diverging Blades'],
  ['L', 'la', 'Upright + Basal Wedge'],
  ['M', 'ma', 'Twin Pillars + Center Chevron'],
  ['N', 'na', 'Twin Pillars + Diagonal Bridge'],
  ['O', 'u₂', 'Paired Diamond Winkelhaken'],
  ['P', 'pa', 'Upright + Upper Bracket'],
  ['Q', 'qa', 'Ocular Diamond + Tail Wedge'],
  ['R', 'ra', 'Bracket + Descending Leg'],
  ['S', 'sa', 'Staggered Triad Oblique'],
  ['T', 'ta', 'Crown Bar + Central Spine'],
  ['U', 'u', 'Twin Pillars + Basal Tie'],
  ['V', 'va', 'Converging Descending Blades'],
  ['W', 'wa', 'Double Chevron Assembly'],
  ['X', 'xa', 'Crossed Reed Blades'],
  ['Y', 'ya', 'Bifurcated Crown + Stem'],
  ['Z', 'zi', 'Parallel Bars + Diagonal Slash']
];

export const SHAGAN_ALPHABET: readonly ShaganLetter[] = LETTER_SYLLABLES.map(([letter, syllable, wedgeClass], i) => ({
  letter,
  codePoint: 0xe110 + i,
  glyph: String.fromCodePoint(0xe110 + i),
  syllable,
  wedgeClass
}));

const LETTER_GLYPH_MAP: Record<string, string> = SHAGAN_ALPHABET.reduce(
  (acc, item) => {
    acc[item.letter] = item.glyph;
    return acc;
  },
  {} as Record<string, string>
);

const SUMERIAN_NUMERAL_NAMES = [
  'NUL (Void)',
  'DIŠ (One)',
  'MIN (Two)',
  'EŠ (Three)',
  'LIMMU (Four)',
  'IA (Five)',
  'AŠ (Six)',
  'IMIN (Seven)',
  'USSU (Eight)',
  'ILIMMU (Nine)'
] as const;

export const SHAGAN_NUMERALS: readonly ShaganNumeral[] = SUMERIAN_NUMERAL_NAMES.map((sumerianName, digit) => ({
  digit,
  codePoint: 0xe12a + digit,
  glyph: String.fromCodePoint(0xe12a + digit),
  sumerianName
}));

/**
 * Helper to compose an emblematic Shag-An cuneiform seal from logogram IDs.
 */
export function shaganSeal(
  groups: readonly (readonly ShaganLogogramId[])[]
): { glyphs: string; reading: string } {
  const glyphParts = groups.map((group) =>
    group.map((id) => SHAGAN_LOGOGRAM_MAP[id].glyph).join(SHAGAN_DIVIDERS.compound)
  );
  const readingParts = groups.map((group) =>
    group.map((id) => SHAGAN_LOGOGRAM_MAP[id].reading).join('-')
  );
  return {
    glyphs: glyphParts.join(` ${SHAGAN_DIVIDERS.word} `),
    reading: readingParts.join(' · ')
  };
}

interface LexiconEntry {
  logos?: readonly ShaganLogogramId[];
  suffix?: string;
  reading: string;
  gloss: string;
}

/**
 * Core Shag-An biofeedback & cosmology root lexicon (~110 entries).
 */
const SHAGAN_LEXICON: Record<string, LexiconEntry> = {
  // Primary 16 logogram roots & synonyms
  star: { logos: ['AN'], reading: 'AN', gloss: 'star' },
  stars: { logos: ['AN', 'ME'], reading: 'AN-ME', gloss: 'stars' },
  sky: { logos: ['AN'], reading: 'AN', gloss: 'sky' },
  cosmos: { logos: ['AN', 'GAL'], reading: 'AN-GAL', gloss: 'cosmos' },
  cosmic: { logos: ['AN', 'ME'], reading: 'AN-ME', gloss: 'cosmic' },
  void: { logos: ['AN', 'KUR'], reading: 'AN-KUR', gloss: 'void' },
  heaven: { logos: ['AN'], reading: 'AN', gloss: 'heaven' },

  heart: { logos: ['SHAG'], reading: 'ŠAG', gloss: 'heart' },
  hearts: { logos: ['SHAG', 'ME'], reading: 'ŠAG-ME', gloss: 'hearts' },
  heartbeat: { logos: ['SHAG', 'NE'], reading: 'ŠAG-NE', gloss: 'heartbeat' },
  pulse: { logos: ['SHAG', 'NE'], reading: 'ŠAG-NE', gloss: 'pulse' },
  beat: { logos: ['NE'], reading: 'NE', gloss: 'beat' },
  beats: { logos: ['NE', 'ME'], reading: 'NE-ME', gloss: 'beats' },
  blood: { logos: ['SHAG', 'A'], reading: 'ŠAG-A', gloss: 'blood' },

  breath: { logos: ['ZI'], reading: 'ZI', gloss: 'breath' },
  breathe: { logos: ['ZI'], reading: 'ZI', gloss: 'breathe' },
  breathing: { logos: ['ZI', 'U'], reading: 'ZI-U₄', gloss: 'breathing' },
  inhale: { logos: ['ZI', 'GAL'], reading: 'ZI-GAL', gloss: 'inhale' },
  exhale: { logos: ['ZI', 'SILIM'], reading: 'ZI-SILIM', gloss: 'exhale' },
  lung: { logos: ['ZI', 'KI'], reading: 'ZI-KI', gloss: 'lung' },
  lungs: { logos: ['ZI', 'KI'], reading: 'ZI-KI', gloss: 'lungs' },
  air: { logos: ['ZI'], reading: 'ZI', gloss: 'air' },
  life: { logos: ['ZI', 'ME'], reading: 'ZI-ME', gloss: 'life' },
  living: { logos: ['ZI'], reading: 'ZI', gloss: 'living' },

  song: { logos: ['SHIR'], reading: 'ŠIR', gloss: 'song' },
  sing: { logos: ['SHIR'], reading: 'ŠIR', gloss: 'sing' },
  chord: { logos: ['SHIR', 'KU'], reading: 'ŠIR-KÙ', gloss: 'chord' },
  chords: { logos: ['SHIR', 'ME'], reading: 'ŠIR-ME', gloss: 'chords' },
  sound: { logos: ['SHIR'], reading: 'ŠIR', gloss: 'sound' },
  harmonic: { logos: ['SHIR', 'ME'], reading: 'ŠIR-ME', gloss: 'harmonic' },
  harmony: { logos: ['SHIR', 'SILIM'], reading: 'ŠIR-SILIM', gloss: 'harmony' },
  harp: { logos: ['SHIR', 'DIM'], reading: 'ŠIR-DIM', gloss: 'harp' },
  string: { logos: ['SHIR', 'DIM'], reading: 'ŠIR-DIM', gloss: 'string' },
  strings: { logos: ['SHIR', 'DIM'], reading: 'ŠIR-DIM', gloss: 'strings' },
  frequency: { logos: ['SHIR', 'U'], reading: 'ŠIR-U₄', gloss: 'frequency' },
  music: { logos: ['SHIR'], reading: 'ŠIR', gloss: 'music' },
  voice: { logos: ['SHIR', 'ZI'], reading: 'ŠIR-ZI', gloss: 'voice' },
  hum: { logos: ['SHIR', 'ZI'], reading: 'ŠIR-ZI', gloss: 'hum' },
  chime: { logos: ['SHIR', 'AN'], reading: 'ŠIR-AN', gloss: 'chime' },

  gold: { logos: ['KU'], reading: 'KÙ', gloss: 'gold' },
  golden: { logos: ['KU'], reading: 'KÙ', gloss: 'golden' },
  pure: { logos: ['KU'], reading: 'KÙ', gloss: 'pure' },
  light: { logos: ['AN', 'KU'], reading: 'AN-KÙ', gloss: 'light' },
  sun: { logos: ['U', 'KU'], reading: 'U₄-KÙ', gloss: 'sun' },
  sunlight: { logos: ['U', 'KU'], reading: 'U₄-KÙ', gloss: 'sunlight' },
  coherence: { logos: ['KU', 'ME'], reading: 'KÙ-ME', gloss: 'coherence' },
  coherent: { logos: ['KU', 'ME'], reading: 'KÙ-ME', gloss: 'coherent' },
  lock: { logos: ['KU', 'GUR'], reading: 'KÙ-GUR', gloss: 'lock' },
  align: { logos: ['KU', 'SILIM'], reading: 'KÙ-SILIM', gloss: 'align' },
  resonance: { logos: ['GAL', 'SHIR'], reading: 'GAL-ŠIR', gloss: 'resonance' },
  resonant: { logos: ['GAL', 'SHIR'], reading: 'GAL-ŠIR', gloss: 'resonant' },
  ignite: { logos: ['NE', 'KU'], reading: 'NE-KÙ', gloss: 'ignite' },
  ignites: { logos: ['NE', 'KU'], reading: 'NE-KÙ', gloss: 'ignites' },

  fractal: { logos: ['ME', 'DIM'], reading: 'ME-DIM', gloss: 'fractal' },
  law: { logos: ['ME'], reading: 'ME', gloss: 'law' },
  order: { logos: ['ME'], reading: 'ME', gloss: 'order' },
  pattern: { logos: ['ME', 'DIM'], reading: 'ME-DIM', gloss: 'pattern' },
  geometry: { logos: ['ME', 'GUR'], reading: 'ME-GUR', gloss: 'geometry' },
  chaos: { logos: ['KUR', 'NE'], reading: 'KUR-NE', gloss: 'chaos' },
  storm: { logos: ['KUR', 'A'], reading: 'KUR-A', gloss: 'storm' },
  scattered: { logos: ['KUR', 'NE'], reading: 'KUR-NE', gloss: 'scattered' },
  noise: { logos: ['KUR', 'SHIR'], reading: 'KUR-ŠIR', gloss: 'noise' },

  earth: { logos: ['KI'], reading: 'KI', gloss: 'earth' },
  planet: { logos: ['KI', 'AN'], reading: 'KI-AN', gloss: 'planet' },
  planetary: { logos: ['KI', 'AN'], reading: 'KI-AN', gloss: 'planetary' },
  world: { logos: ['KI', 'GAL'], reading: 'KI-GAL', gloss: 'world' },
  vessel: { logos: ['KI', 'SHAG'], reading: 'KI-ŠAG', gloss: 'vessel' },
  body: { logos: ['KI'], reading: 'KI', gloss: 'body' },
  chest: { logos: ['KI', 'SHAG'], reading: 'KI-ŠAG', gloss: 'chest' },
  ribs: { logos: ['KI', 'DIM'], reading: 'KI-DIM', gloss: 'ribs' },
  flesh: { logos: ['KI'], reading: 'KI', gloss: 'flesh' },
  stone: { logos: ['KI', 'KUR'], reading: 'KI-KUR', gloss: 'stone' },
  crystal: { logos: ['KI', 'KU'], reading: 'KI-KÙ', gloss: 'crystal' },
  glass: { logos: ['KI', 'KU'], reading: 'KI-KÙ', gloss: 'glass' },
  mirror: { logos: ['IGI', 'A'], reading: 'IGI-A', gloss: 'mirror' },

  water: { logos: ['A'], reading: 'A', gloss: 'water' },
  tide: { logos: ['A', 'U'], reading: 'A-U₄', gloss: 'tide' },
  wave: { logos: ['A', 'SHIR'], reading: 'A-ŠIR', gloss: 'wave' },
  waves: { logos: ['A', 'SHIR', 'ME'], reading: 'A-ŠIR-ME', gloss: 'waves' },
  river: { logos: ['A', 'KUR'], reading: 'A-KUR', gloss: 'river' },
  ocean: { logos: ['A', 'GAL'], reading: 'A-GAL', gloss: 'ocean' },
  pond: { logos: ['A', 'SILIM'], reading: 'A-SILIM', gloss: 'pond' },
  flow: { logos: ['A', 'ZI'], reading: 'A-ZI', gloss: 'flow' },
  ribbon: { logos: ['A', 'DIM'], reading: 'A-DIM', gloss: 'ribbon' },
  ripple: { logos: ['A', 'GUR'], reading: 'A-GUR', gloss: 'ripple' },
  ripples: { logos: ['A', 'GUR', 'ME'], reading: 'A-GUR-ME', gloss: 'ripples' },

  peace: { logos: ['SILIM'], reading: 'SILIM', gloss: 'peace' },
  calm: { logos: ['SILIM'], reading: 'SILIM', gloss: 'calm' },
  calmness: { logos: ['SILIM', 'ME'], reading: 'SILIM-ME', gloss: 'calmness' },
  still: { logos: ['SILIM'], reading: 'SILIM', gloss: 'still' },
  stillness: { logos: ['SILIM', 'KI'], reading: 'SILIM-KI', gloss: 'stillness' },
  quiet: { logos: ['SILIM'], reading: 'SILIM', gloss: 'quiet' },
  silent: { logos: ['SILIM'], reading: 'SILIM', gloss: 'silent' },
  one: { logos: ['SILIM'], reading: 'DIŠ-SILIM', gloss: 'one' },
  unity: { logos: ['SILIM', 'ME'], reading: 'SILIM-ME', gloss: 'unity' },
  alone: { logos: ['KUR'], reading: 'KUR', gloss: 'alone' },

  time: { logos: ['U'], reading: 'U₄', gloss: 'time' },
  eternity: { logos: ['U', 'GAL'], reading: 'U₄-GAL', gloss: 'eternity' },
  moment: { logos: ['U', 'NE'], reading: 'U₄-NE', gloss: 'moment' },
  hour: { logos: ['U'], reading: 'U₄', gloss: 'hour' },
  hours: { logos: ['U', 'ME'], reading: 'U₄-ME', gloss: 'hours' },
  day: { logos: ['U'], reading: 'U₄', gloss: 'day' },
  night: { logos: ['AN', 'U'], reading: 'AN-U₄', gloss: 'night' },
  future: { logos: ['U', 'KUR'], reading: 'U₄-KUR', gloss: 'future' },
  memory: { logos: ['IGI', 'U'], reading: 'IGI-U₄', gloss: 'memory' },
  remember: { logos: ['IGI', 'U'], reading: 'IGI-U₄', gloss: 'remember' },

  spark: { logos: ['NE'], reading: 'NE', gloss: 'spark' },
  flame: { logos: ['NE'], reading: 'NE', gloss: 'flame' },
  electric: { logos: ['NE', 'A'], reading: 'NE-A', gloss: 'electric' },
  magnetic: { logos: ['NE', 'KI'], reading: 'NE-KI', gloss: 'magnetic' },
  energy: { logos: ['NE', 'ZI'], reading: 'NE-ZI', gloss: 'energy' },

  loom: { logos: ['DIM'], reading: 'DIM', gloss: 'loom' },
  weave: { logos: ['DIM'], reading: 'DIM', gloss: 'weave' },
  pillar: { logos: ['DIM', 'GAL'], reading: 'DIM-GAL', gloss: 'pillar' },
  pillars: { logos: ['DIM', 'GAL'], reading: 'DIM-GAL', gloss: 'pillars' },
  bridge: { logos: ['DIM', 'KUR'], reading: 'DIM-KUR', gloss: 'bridge' },
  helix: { logos: ['DIM', 'GUR'], reading: 'DIM-GUR', gloss: 'helix' },
  tree: { logos: ['DIM', 'ZI'], reading: 'DIM-ZI', gloss: 'tree' },
  branch: { logos: ['DIM'], reading: 'DIM', gloss: 'branch' },

  horizon: { logos: ['KUR', 'AN'], reading: 'KUR-AN', gloss: 'horizon' },
  ridge: { logos: ['KUR'], reading: 'KUR', gloss: 'ridge' },
  canyon: { logos: ['KUR', 'A'], reading: 'KUR-A', gloss: 'canyon' },
  shore: { logos: ['KUR', 'A'], reading: 'KUR-A', gloss: 'shore' },

  great: { logos: ['GAL'], reading: 'GAL', gloss: 'great' },
  deep: { logos: ['GAL'], reading: 'GAL', gloss: 'deep' },
  infinite: { logos: ['GAL', 'U'], reading: 'GAL-U₄', gloss: 'infinite' },
  cathedral: { logos: ['GAL', 'DIM'], reading: 'GAL-DIM', gloss: 'cathedral' },

  eye: { logos: ['IGI'], reading: 'IGI', gloss: 'eye' },
  eyes: { logos: ['IGI', 'ME'], reading: 'IGI-ME', gloss: 'eyes' },
  mind: { logos: ['IGI', 'AN'], reading: 'IGI-AN', gloss: 'mind' },
  inner: { logos: ['IGI', 'SHAG'], reading: 'IGI-ŠAG', gloss: 'inner' },
  inward: { logos: ['IGI', 'SHAG'], reading: 'IGI-ŠAG', gloss: 'inward' },
  watch: { logos: ['IGI'], reading: 'IGI', gloss: 'watch' },
  see: { logos: ['IGI'], reading: 'IGI', gloss: 'see' },
  feel: { logos: ['IGI', 'SHAG'], reading: 'IGI-ŠAG', gloss: 'feel' },
  sense: { logos: ['IGI'], reading: 'IGI', gloss: 'sense' },
  listen: { logos: ['IGI', 'SHIR'], reading: 'IGI-ŠIR', gloss: 'listen' },
  hear: { logos: ['IGI', 'SHIR'], reading: 'IGI-ŠIR', gloss: 'hear' },
  close: { logos: ['IGI', 'SILIM'], reading: 'IGI-SILIM', gloss: 'close' },

  ring: { logos: ['GUR'], reading: 'GUR', gloss: 'ring' },
  rings: { logos: ['GUR', 'ME'], reading: 'GUR-ME', gloss: 'rings' },
  orbit: { logos: ['GUR', 'AN'], reading: 'GUR-AN', gloss: 'orbit' },
  loop: { logos: ['GUR'], reading: 'GUR', gloss: 'loop' },
  torus: { logos: ['GUR', 'DIM'], reading: 'GUR-DIM', gloss: 'torus' },
  tori: { logos: ['GUR', 'DIM'], reading: 'GUR-DIM', gloss: 'tori' },
  sphere: { logos: ['GUR', 'AN'], reading: 'GUR-AN', gloss: 'sphere' },
  knot: { logos: ['GUR', 'ME'], reading: 'GUR-ME', gloss: 'knot' },
  halo: { logos: ['GUR', 'KU'], reading: 'GUR-KÙ', gloss: 'halo' },
  pearl: { logos: ['GUR', 'KU'], reading: 'GUR-KÙ', gloss: 'pearl' },
  jewel: { logos: ['KU', 'AN'], reading: 'KÙ-AN', gloss: 'jewel' },
  galaxy: { logos: ['AN', 'GUR'], reading: 'AN-GUR', gloss: 'galaxy' },
  aurora: { logos: ['AN', 'SHIR'], reading: 'AN-ŠIR', gloss: 'aurora' },
  arc: { logos: ['GUR', 'KUR'], reading: 'GUR-KUR', gloss: 'arc' }
};

const GRAMMATICAL_PARTICLES: Record<string, { letters: string; reading: string; gloss: string }> = {
  in: { letters: 'A', reading: 'a', gloss: 'in' },
  into: { letters: 'RA', reading: 'ra', gloss: 'into' },
  to: { letters: 'RA', reading: 'ra', gloss: 'to' },
  toward: { letters: 'RA', reading: 'ra', gloss: 'toward' },
  with: { letters: 'DA', reading: 'da', gloss: 'with' },
  from: { letters: 'TA', reading: 'ta', gloss: 'from' },
  of: { letters: 'AK', reading: 'ak', gloss: 'of' },
  and: { letters: 'U', reading: 'u', gloss: 'and' },
  your: { letters: 'ZU', reading: 'zu', gloss: 'your' },
  you: { letters: 'ZE', reading: 'ze', gloss: 'you' },
  one: { letters: 'DIS', reading: 'diš', gloss: 'one' },
  two: { letters: 'MIN', reading: 'min', gloss: 'two' },
  three: { letters: 'ES', reading: 'eš', gloss: 'three' },
  four: { letters: 'LIM', reading: 'limmu', gloss: 'four' },
  five: { letters: 'IA', reading: 'ia', gloss: 'five' },
  six: { letters: 'AS', reading: 'aš', gloss: 'six' },
  twelve: { letters: 'UG', reading: 'ug', gloss: 'twelve' },
  not: { letters: 'NU', reading: 'nu', gloss: 'not' },
  no: { letters: 'NU', reading: 'nu', gloss: 'no' },
  when: { letters: 'UD', reading: 'ud', gloss: 'when' },
  until: { letters: 'SU', reading: 'šu', gloss: 'until' },
  before: { letters: 'IG', reading: 'igi', gloss: 'before' },
  between: { letters: 'MA', reading: 'ma', gloss: 'between' },
  around: { letters: 'GUR', reading: 'gur', gloss: 'around' },
  above: { letters: 'AN', reading: 'an', gloss: 'above' },
  within: { letters: 'SA', reading: 'ša', gloss: 'within' }
};

const STOP_WORDS = new Set(['the', 'a', 'an', 'is', 'are', 'be', 'it', 'its', 'that', 'this', 'as', 'at', 'by', 'for', 'on', 'or', 'can', 'must', 'will']);

function encodePhoneticLetters(letters: string): string {
  let out = '';
  for (const ch of letters.toUpperCase()) {
    if (ch >= 'A' && ch <= 'Z') {
      out += LETTER_GLYPH_MAP[ch] ?? ch;
    } else if (ch >= '0' && ch <= '9') {
      out += SHAGAN_NUMERALS[Number(ch)].glyph;
    }
  }
  return out;
}

function stemLookup(word: string): LexiconEntry | null {
  if (SHAGAN_LEXICON[word]) return SHAGAN_LEXICON[word];
  const suffixes = ['ing', 'ed', 'es', 's', 'ly', 'ness'];
  for (const sfx of suffixes) {
    if (word.length > sfx.length + 2 && word.endsWith(sfx)) {
      const stem = word.slice(0, -sfx.length);
      if (SHAGAN_LEXICON[stem]) return SHAGAN_LEXICON[stem];
      if (SHAGAN_LEXICON[`${stem}e`]) return SHAGAN_LEXICON[`${stem}e`];
    }
  }
  return null;
}

/**
 * Deterministic English -> Shag-An Neo-Sumerian translator.
 * Converts domain words into sacred Sumerian logogram compounds, grammatical particles
 * into Sumerian case/possessive wedges, and unknown words into phonetic cuneiform syllables.
 */
export function translateToShagan(english: string): ShaganTranslation {
  const trimmed = english.trim();
  if (!trimmed) {
    return { glyphs: '', transliteration: '', gloss: '' };
  }

  const sentences = trimmed
    .split(/(?<=[.!?;—])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const sentenceGlyphs: string[] = [];
  const sentenceReadings: string[] = [];
  const sentenceGlosses: string[] = [];

  for (const sentence of sentences) {
    const rawTokens = sentence.split(/\s+/).filter(Boolean);
    const wordGlyphs: string[] = [];
    const wordReadings: string[] = [];
    const wordGlosses: string[] = [];

    for (const raw of rawTokens) {
      const clean = raw.toLowerCase().replace(/[^a-z0-9/.-]/g, '');
      if (!clean) continue;

      if (/^\d+(?:\.\d+)?$/.test(clean)) {
        const numGlyphs = clean
          .split('')
          .map((c) => (c === '.' ? SHAGAN_DIVIDERS.pause : SHAGAN_NUMERALS[Number(c)].glyph))
          .join('');
        wordGlyphs.push(numGlyphs);
        wordReadings.push(clean);
        wordGlosses.push(clean);
        continue;
      }

      const subParts = clean.split(/[-/]/).filter(Boolean);
      const subG: string[] = [];
      const subR: string[] = [];
      const subGl: string[] = [];

      for (const part of subParts) {
        const lex = stemLookup(part);
        if (lex?.logos) {
          subG.push(
            lex.logos.map((id) => SHAGAN_LOGOGRAM_MAP[id].glyph).join(SHAGAN_DIVIDERS.compound)
          );
          subR.push(lex.reading);
          subGl.push(lex.gloss);
          continue;
        }

        const particle = GRAMMATICAL_PARTICLES[part];
        if (particle) {
          subG.push(encodePhoneticLetters(particle.letters));
          subR.push(particle.reading);
          subGl.push(particle.gloss);
          continue;
        }

        if (STOP_WORDS.has(part)) {
          continue;
        }

        // Phonetic syllabic transcription (capped cleanly at 4 wedge syllables per word)
        const compact = part.replace(/[^a-z]/g, '').slice(0, 4);
        if (compact.length > 0) {
          subG.push(encodePhoneticLetters(compact));
          subR.push(compact);
          subGl.push(part);
        }
      }

      if (subG.length > 0) {
        wordGlyphs.push(subG.join(SHAGAN_DIVIDERS.compound));
        wordReadings.push(subR.join('-'));
        wordGlosses.push(subGl.join('-'));
      }
    }

    if (wordGlyphs.length > 0) {
      sentenceGlyphs.push(wordGlyphs.join(` ${SHAGAN_DIVIDERS.word} `));
      sentenceReadings.push(wordReadings.join(' · '));
      sentenceGlosses.push(wordGlosses.join(' '));
    }
  }

  return {
    glyphs: sentenceGlyphs.join(` ${SHAGAN_DIVIDERS.register} `),
    transliteration: sentenceReadings.join(' // '),
    gloss: sentenceGlosses.join(' | ')
  };
}

const DECODE_POOL: readonly string[] = [
  ...SHAGAN_LOGOGRAMS.map((l) => l.glyph),
  ...SHAGAN_ALPHABET.map((a) => a.glyph)
];

/**
 * Maps an English subtitle 1-to-1 (preserving whitespace) into Shag-An cuneiform wedges
 * for the AlienDecodeText left-to-right amber wavefront decoder.
 */
export function encodeDecodeBuffer(text: string): string[] {
  const words = text.split(/(\s+)/);
  const out: string[] = new Array(text.length);
  let cursor = 0;

  for (const token of words) {
    if (/^\s+$/.test(token)) {
      for (let i = 0; i < token.length; i++) {
        out[cursor++] = token[i];
      }
      continue;
    }

    const clean = token.toLowerCase().replace(/[^a-z0-9]/g, '');
    const lex = stemLookup(clean);
    const seed = clean.split('').reduce((acc, ch, idx) => acc + ch.charCodeAt(0) * (idx + 3), 17);

    for (let i = 0; i < token.length; i++) {
      const ch = token[i];
      if (ch >= '0' && ch <= '9') {
        out[cursor++] = SHAGAN_NUMERALS[Number(ch)].glyph;
      } else if (lex?.logos && i < lex.logos.length) {
        out[cursor++] = SHAGAN_LOGOGRAM_MAP[lex.logos[i]].glyph;
      } else {
        const up = ch.toUpperCase();
        if (LETTER_GLYPH_MAP[up]) {
          // Deterministic blend of phonetic wedge & semantic root logogram
          out[cursor++] =
            (seed + i) % 3 === 0
              ? DECODE_POOL[(seed + i * 7) % SHAGAN_LOGOGRAMS.length]
              : LETTER_GLYPH_MAP[up];
        } else {
          out[cursor++] = SHAGAN_DIVIDERS.word;
        }
      }
    }
  }

  return out;
}

/**
 * Shimmering Neo-Sumerian wavefront glyph cycled during active character decoding.
 */
export function getWavefrontShaganGlyph(pos: number, tick: number): string {
  const idx = Math.abs((pos * 7 + tick * 5 + 3) % DECODE_POOL.length);
  return DECODE_POOL[idx];
}
