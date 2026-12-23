/**
 * Everyday Intent Search & Synonym Expansion Engine.
 *
 * Powers CommandPalette (Cmd+K) and InstrumentRail filtering so first-time users
 * can type natural phrases ("breathe", "stress", "no strap", "sleep", "export csv")
 * instead of clinical acronyms or exact module titles.
 */

export interface SearchSuggestion {
  label: string;
  query: string;
}

export const POPULAR_SEARCH_SUGGESTIONS: SearchSuggestion[] = [
  { label: 'Calm Breathing', query: 'breathe' },
  { label: '3D Heart', query: '3d heart' },
  { label: 'No-Strap Camera & Tap', query: 'no strap' },
  { label: 'Stress & Vagal Calm', query: 'stress' },
  { label: 'Journal & CSV/PNG Export', query: 'export' },
  { label: '20 Themes', query: 'theme' }
];

const STEM_MAP: Record<string, string> = {
  breathe: 'breath',
  breathing: 'breath',
  breaths: 'breath',
  breathed: 'breath',
  stressed: 'stress',
  stressful: 'stress',
  stressors: 'stress',
  anxious: 'anxiety',
  calming: 'calm',
  calmed: 'calm',
  sleeping: 'sleep',
  sleepy: 'sleep',
  focused: 'focus',
  focusing: 'focus',
  tapping: 'tap',
  tapped: 'tap',
  themes: 'theme',
  themed: 'theme',
  exporting: 'export',
  exported: 'export',
  downloading: 'download',
  downloaded: 'download',
  recording: 'record',
  recorded: 'record',
  heartbeats: 'heartbeat',
  hearts: 'heart',
  chambers: 'chamber',
  paces: 'pace',
  pacing: 'pace',
  pacer: 'pace',
  syncing: 'sync',
  synced: 'sync',
  voices: 'voice',
  vocal: 'voice',
  sounds: 'sound',
  soundscape: 'sound',
  soundscapes: 'sound',
  journals: 'journal',
  memories: 'memory',
  sensors: 'sensor',
  straps: 'strap',
  cameras: 'camera'
};

const SYNONYM_GROUPS: string[][] = [
  ['stress', 'anxiety', 'anxious', 'overwhelm', 'overwhelmed', 'nervous', 'panic', 'relax', 'calm', 'vagal', 'unwind', 'relief'],
  ['breath', 'breathing', 'breathe', 'inhale', 'exhale', 'pace', 'pacer', 'resonance', 'sigh', 'box'],
  ['sleep', 'bedtime', 'insomnia', 'night', 'rest', 'wind', 'unwind'],
  ['focus', 'flow', 'attention', 'concentrate', 'clear', 'mind', 'meditate', 'meditation'],
  ['heart', 'heartbeat', 'bpm', 'pulse', 'rate', 'cardiac', 'hrv', 'ecg'],
  ['strap', 'gear', 'camera', 'finger', 'fingertip', 'optical', 'ppg', 'phone', 'tap', 'no', 'without'],
  ['sweet', 'spot', 'best', 'optimal', 'tuner', 'resonance'],
  ['journal', 'history', 'streak', 'log', 'memory', 'baseline', 'trend', 'circadian'],
  ['export', 'download', 'csv', 'json', 'share', 'card', 'png', 'save', 'backup', 'import'],
  ['partner', 'couple', 'two', 'dyadic', 'together', 'sync'],
  ['3d', 'temple', 'alien', 'chamber', 'immersion', 'immerse', 'spiral', 'hvmb'],
  ['field', 'fields', 'visual', 'visuals', 'rhythm', '3d', 'braid', 'dipole', 'magnetic'],
  ['solar', 'space', 'weather', 'noaa', 'geomagnetic', 'kp', 'schumann'],
  ['theme', 'color', 'palette', 'dark', 'light', 'day', 'night', 'gallery'],
  ['blind', 'interoception', 'awareness', 'schandry', 'count', 'counting'],
  ['age', 'longevity', 'younger', 'norms', 'bio']
];

const TOKEN_SYNONYMS = new Map<string, string[]>();
for (const group of SYNONYM_GROUPS) {
  for (const raw of group) {
    const stem = STEM_MAP[raw] ?? raw;
    const existing = new Set(TOKEN_SYNONYMS.get(stem) ?? []);
    for (const member of group) {
      existing.add(STEM_MAP[member] ?? member);
      existing.add(member);
    }
    TOKEN_SYNONYMS.set(stem, Array.from(existing));
  }
}

export function normalizeSearchTokens(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9+/\s-]+/g, ' ')
    .replace(/[-/]+/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(/\s+/)
    .map(t => t.trim())
    .filter(Boolean);
}

export function stemToken(token: string): string {
  const low = token.toLowerCase();
  if (STEM_MAP[low]) return STEM_MAP[low];
  if (low.length > 5 && low.endsWith('ing')) return low.slice(0, -3);
  if (low.length > 4 && low.endsWith('ed')) return low.slice(0, -2);
  if (low.length > 4 && low.endsWith('es') && !low.endsWith('ss')) return low.slice(0, -2);
  if (low.length > 3 && low.endsWith('s') && !low.endsWith('ss')) return low.slice(0, -1);
  return low;
}

export function expandEverydaySynonyms(token: string): string[] {
  const low = token.toLowerCase();
  const stem = stemToken(low);
  const out = new Set<string>([low, stem]);
  const direct = TOKEN_SYNONYMS.get(low);
  const stemmed = TOKEN_SYNONYMS.get(stem);
  if (direct) direct.forEach(s => out.add(s));
  if (stemmed) stemmed.forEach(s => out.add(s));
  return Array.from(out);
}

/**
 * Multi-word everyday intent matcher with field weighting.
 * Returns 0 if any query token fails to match across the provided fields.
 * Higher scores indicate stronger title/prefix matches.
 */
const SEARCH_STOPWORDS = new Set(['and', 'or', 'the', 'of', 'for', 'to', 'in', 'with', 'a', 'an']);

export function scoreEverydayMatch(
  query: string,
  fields: Array<string | undefined | null>
): number {
  const rawTokens = normalizeSearchTokens(query);
  if (rawTokens.length === 0) return 1;
  const nonStop = rawTokens.filter(t => !SEARCH_STOPWORDS.has(t));
  const qTokens = nonStop.length > 0 ? nonStop : rawTokens;

  // Special everyday phrase boosts: "no strap", "no gear", "heart rate", "sweet spot"
  const rawQuery = query.trim().toLowerCase();
  const normalizedFields = fields
    .map(f => (f ? f.toLowerCase() : ''))
    .filter(Boolean);
  if (normalizedFields.length === 0) return 0;

  const joined = normalizedFields.join(' ');
  const fieldTokens = normalizedFields.map(f => normalizeSearchTokens(f));
  const fieldStems = fieldTokens.map(toks => toks.map(stemToken));

  let totalScore = 0;

  // Exact substring bonus on primary title / label
  if (rawQuery.length >= 2 && normalizedFields[0]?.includes(rawQuery)) {
    totalScore += normalizedFields[0].startsWith(rawQuery) ? 80 : 50;
  } else if (rawQuery.length >= 3 && joined.includes(rawQuery)) {
    totalScore += 28;
  }

  for (const rawTok of qTokens) {
    const lowTok = rawTok.toLowerCase();
    const stTok = stemToken(lowTok);
    const expanded = expandEverydaySynonyms(lowTok);
    let bestForToken = 0;

    for (let fIdx = 0; fIdx < normalizedFields.length; fIdx++) {
      const weight = fIdx === 0 ? 3 : fIdx === 1 ? 2 : 1;
      const toks = fieldTokens[fIdx];
      const stems = fieldStems[fIdx];

      for (let i = 0; i < toks.length; i++) {
        const ft = toks[i];
        const fs = stems[i];
        if (ft === lowTok) {
          bestForToken = Math.max(bestForToken, 20 * weight);
        } else if (fs === stTok) {
          bestForToken = Math.max(bestForToken, 16 * weight);
        } else if (ft.startsWith(lowTok) || (stTok.length >= 3 && fs.startsWith(stTok))) {
          bestForToken = Math.max(bestForToken, 13 * weight);
        } else if (lowTok.length >= 3 && ft.includes(lowTok)) {
          bestForToken = Math.max(bestForToken, 10 * weight);
        } else if (expanded.some(syn => syn.length >= 2 && (ft === syn || fs === syn || (syn.length >= 4 && ft.startsWith(syn))))) {
          bestForToken = Math.max(bestForToken, 6 * weight);
        }
      }
    }

    if (bestForToken === 0) {
      return 0;
    }
    totalScore += bestForToken;
  }

  return totalScore;
}
