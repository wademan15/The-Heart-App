import React from 'react';

interface PulseEmpiricalBentoProps {
  children: React.ReactNode;
}

/**
 * Preserves the full Empirical & Frontier Sinoatrial Tachogram and Lab Inspector
 * (HR/RR toggle, successive NN differences, 6-KPI grid, 30-day resting log, CSV export).
 */
export const PulseEmpiricalBento: React.FC<PulseEmpiricalBentoProps> = ({ children }) => {
  return <>{children}</>;
};
