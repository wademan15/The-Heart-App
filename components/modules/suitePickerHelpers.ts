export interface SuitePickerState {
  open: boolean;
  returnFocusSeq: number;
}

export type SuitePickerAction =
  | { type: 'OPEN' }
  | { type: 'TOGGLE' }
  | { type: 'SELECT' }
  | { type: 'ESCAPE' }
  | { type: 'OUTSIDE_TAP' }
  | { type: 'CLOSE' };

export const INITIAL_SUITE_PICKER_STATE: SuitePickerState = {
  open: false,
  returnFocusSeq: 0
};

/**
 * Formats the mobile suite picker trigger label, e.g. "Vagal Brake, 1 of 8".
 */
export function formatSuitePickerLabel(
  instrumentName: string,
  activeIndex: number,
  total: number
): string {
  const cleanName = instrumentName.trim().replace(/\s+/g, ' ');
  const safeTotal = Math.max(1, Math.floor(total));
  const safePlace = Math.min(safeTotal, Math.max(1, Math.floor(activeIndex) + 1));
  if (!cleanName) return `${safePlace} of ${safeTotal}`;
  return `${cleanName}, ${safePlace} of ${safeTotal}`;
}

/**
 * Pure state machine for the mobile suite instrument picker.
 * Any dismissal while open increments `returnFocusSeq` so focus returns to the trigger button.
 */
export function suitePickerReducer(
  state: SuitePickerState,
  action: SuitePickerAction
): SuitePickerState {
  switch (action.type) {
    case 'OPEN':
      return state.open ? state : { ...state, open: true };
    case 'TOGGLE':
      return state.open
        ? { open: false, returnFocusSeq: state.returnFocusSeq + 1 }
        : { ...state, open: true };
    case 'SELECT':
    case 'ESCAPE':
    case 'OUTSIDE_TAP':
    case 'CLOSE':
      if (!state.open) return state;
      return { open: false, returnFocusSeq: state.returnFocusSeq + 1 };
    default:
      return state;
  }
}
