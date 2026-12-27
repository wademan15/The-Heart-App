import { NORM_MAX_AGE, NORM_MIN_AGE } from '../../../services/vagalAgeNorms.ts';

/** The age as words. Outside the norm table it can only be said to be under or over its ends. */
export function formatAge(age: number, bound: 'below' | 'above' | null): string {
  if (!Number.isFinite(age)) return '--';
  if (bound === 'below') return `under ${NORM_MIN_AGE}`;
  if (bound === 'above') return `over ${NORM_MAX_AGE}`;
  return `${Math.round(age)}`;
}

const isNumber = (ageStr: string): boolean => /^\d+$/.test(ageStr);

/** "~42 yrs", but "under 18" stands alone. */
export function aboutAge(ageStr: string, unit: string): string {
  return isNumber(ageStr) ? `~${ageStr}${unit}` : ageStr;
}

/** To follow "a" or "a typical": "42-year-old" or "person under 18". */
export function personOfAge(ageStr: string): string {
  return isNumber(ageStr) ? `${ageStr}-year-old` : `person ${ageStr}`;
}
