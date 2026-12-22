import React from 'react';

export const BrandWordmark: React.FC<{ primaryColor: string }> = ({ primaryColor }) => (
  <span className="inline-flex items-baseline" aria-hidden="true">
    <span style={{ color: primaryColor }}>The He</span>
    <svg
      viewBox="0 0 68 72"
      style={{
        height: '0.72em',
        width: '0.68em',
        marginLeft: '0.01em',
        marginRight: '0.015em',
        overflow: 'visible'
      }}
      focusable="false"
    >
      <polygon points="0,72 26,0 42,0 68,72 53,72 34,17 15,72" fill="currentColor" />
      <path
        d="M34 60 C24 52 20 47 20 42 C20 38 23 35 27 35 C30 35 32 37 34 39 C36 37 38 35 41 35 C45 35 48 38 48 42 C48 47 44 52 34 60 Z"
        fill={primaryColor}
      />
    </svg>
    <span>RT App</span>
  </span>
);
