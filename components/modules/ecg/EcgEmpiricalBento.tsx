import React from 'react';

interface EcgEmpiricalBentoProps {
  children: React.ReactNode;
}

/**
 * Preserves the full Empirical & Frontier Lead-I ECG oscilloscope and Lab Inspector
 * (25 mm/s strip, filter bank, mains notch, PR/QTc, QTVI, EDR, and CSV/PNG exports).
 */
export const EcgEmpiricalBento: React.FC<EcgEmpiricalBentoProps> = ({ children }) => {
  return <>{children}</>;
};
