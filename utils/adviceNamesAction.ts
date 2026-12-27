/** True when a live sentence tells the person to tap this button by name. */
export const adviceNamesAction = (advice: string, buttonText: string): boolean => {
  const label = buttonText.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return label.length > 3 && new RegExp(`\\b(tap|press) ${label}(?![a-z])`, 'i').test(advice);
};
