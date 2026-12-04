import { createContext, useCallback, useContext } from 'react';

export type ScienceLens = 'INTUITIVE' | 'CLASSICAL' | 'FRONTIER';

/** Normalize legacy 'FRONTIER' values into the unified 'CLASSICAL' (Empirical) lens. */
export function normalizeLens(lens: ScienceLens): 'INTUITIVE' | 'CLASSICAL' {
  return lens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
}

export interface GlobalLensContextValue {
  globalLens: ScienceLens;
  lensVersion: number;
  setGlobalLens: (lens: ScienceLens) => void;
}

export const GlobalLensContext = createContext<GlobalLensContextValue>({
  globalLens: 'CLASSICAL',
  lensVersion: 0,
  setGlobalLens: () => {}
});

/**
 * Copy written once per lens. `empirical` is required; `intuitive` is the plain
 * everyday-language version; `frontier` falls back to `empirical` when omitted.
 */
export interface LensText<T = string> {
  intuitive: T;
  empirical: T;
  frontier?: T;
}

export function pickLens<T>(lens: ScienceLens, text: LensText<T>): T {
  if (lens === 'INTUITIVE') return text.intuitive;
  if (lens === 'FRONTIER') return text.frontier ?? text.empirical;
  return text.empirical;
}

/**
 * The one hook a module needs for lens-aware copy.
 *
 *   const { isIntuitive, t } = useLens();
 *   <span>{t('Beat-to-beat change', 'ΔRR successive differences')}</span>
 *
 * Rule: in Intuitive, every visible word (title, subtitle, card labels, units
 * wording, coaching, chart labels, buttons, tabs, tooltips, status words) must
 * be plain everyday language. Numbers may stay; jargon and acronyms may not.
 */
export function useLens() {
  const { globalLens, lensVersion, setGlobalLens } = useContext(GlobalLensContext);
  const lens = normalizeLens(globalLens);
  const t = useCallback(
    <T = string>(intuitive: T, empirical: T, frontier?: T): T =>
      pickLens(lens, { intuitive, empirical, frontier }),
    [lens]
  );
  return {
    lens,
    lensVersion,
    setGlobalLens,
    isIntuitive: lens === 'INTUITIVE',
    isEmpirical: lens !== 'INTUITIVE',
    t
  };
}
