import React from 'react';
import { useCalmReadout } from '../../hooks/useCalmReadout';

/** One line with live numbers in it, turning over with every other number on the screen (services/calmReadout.ts). */
export const CalmText: React.FC<{ children: string | number }> = ({ children }) => <>{useCalmReadout(children)}</>;
