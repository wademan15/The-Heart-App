import React, { useContext } from 'react';
import { StyleContext, DEFAULT_UI_CONFIG } from '../system/StyleEditor';

export const Logo: React.FC = () => {
  const uiConfig = useContext(StyleContext) || DEFAULT_UI_CONFIG;
  const color = uiConfig.primaryColor;

  return (
    <div className="select-none relative group">
      {/* Glow Effect */}
      <div
        className="absolute inset-0 blur-xl opacity-20 transition-all duration-500 group-hover:opacity-40"
        style={{ backgroundColor: color }}
      />

      <svg
        width="320"
        height="80"
        viewBox="0 0 320 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="relative z-10"
      >
        {/* Dashed Border Container */}
        <rect
          x="2"
          y="2"
          width="316"
          height="76"
          rx="8"
          stroke={color}
          strokeWidth="2"
          strokeDasharray="8 8"
          className="animate-pulse"
          style={{ animationDuration: '4s' }}
        />

        {/* Corners */}
        <path d="M2 20V10C2 5.58 5.58 2 10 2H20" stroke={color} strokeWidth="2" />
        <path d="M318 20V10C318 5.58 314.42 2 310 2H300" stroke={color} strokeWidth="2" />
        <path d="M2 60V70C2 74.42 5.58 78 10 78H20" stroke={color} strokeWidth="2" />
        <path d="M318 60V70C318 74.42 314.42 78 310 78H300" stroke={color} strokeWidth="2" />

        {/* Wordmark */}
        <text
          x="160"
          y="48"
          textAnchor="middle"
          fill={color}
          fontFamily="Space Grotesk, sans-serif"
          fontWeight="800"
          fontSize="28"
          letterSpacing="6"
        >
          THE HeART
        </text>
      </svg>
    </div>
  );
};