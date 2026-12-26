/** One-tap life tags for sessions and daily readings. Stored as plain ids so the list can grow. */
export interface SessionTagSpec {
  id: string;
  label: string;
  /** Tags in one group replace each other. */
  group?: string;
}

export const SESSION_TAGS: readonly SessionTagSpec[] = [
  { id: 'sleep_poor', label: 'Poor sleep', group: 'sleep' },
  { id: 'sleep_fair', label: 'Fair sleep', group: 'sleep' },
  { id: 'sleep_good', label: 'Good sleep', group: 'sleep' },
  { id: 'alcohol', label: 'Alcohol' },
  { id: 'fasting', label: 'Fasting' },
  { id: 'training', label: 'Training' },
  { id: 'cold_exposure', label: 'Cold exposure' },
  { id: 'unwell', label: 'Unwell' }
];

export function toggleSessionTag(tags: readonly string[] | undefined, id: string): string[] {
  const current = tags ?? [];
  if (current.includes(id)) return current.filter(t => t !== id);
  const group = SESSION_TAGS.find(t => t.id === id)?.group;
  const siblings = group ? SESSION_TAGS.filter(t => t.group === group).map(t => t.id) : [];
  return [...current.filter(t => !siblings.includes(t)), id];
}
