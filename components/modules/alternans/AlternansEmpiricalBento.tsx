import React from 'react';

interface AlternansEmpiricalBentoProps {
  children: React.ReactNode;
}

/**
 * Preserves the full Empirical & Frontier T-Wave Alternans clinical workbench
 * (Overlay/Diff uV plots, surrogate noise test K-score, MMA, QTVI, and aliasing notices).
 */
export const AlternansEmpiricalBento: React.FC<AlternansEmpiricalBentoProps> = ({ children }) => {
  return <>{children}</>;
};
