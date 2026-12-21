import React from 'react';

interface CarrierEmpiricalBentoProps {
  children: React.ReactNode;
}

/**
 * Preserves the full Empirical & Frontier ECG Envelope Carrier Wave workbench
 * (MODEL PREVIEW notice, AM spectrum plot, Welch RSA coherence, phase lag, CSV export).
 */
export const CarrierEmpiricalBento: React.FC<CarrierEmpiricalBentoProps> = ({ children }) => {
  return <>{children}</>;
};
