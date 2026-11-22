
import React from 'react';
import { ChakraType } from '../types';

interface Props {
  type: ChakraType;
  color: string;
  size?: number;
  glow?: boolean;
}

const MandalaIcon: React.FC<{ type: ChakraType, color: string, size: number }> = ({ type, color, size }) => {
  const commonProps = {
    width: "100%",
    height: "100%",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: color,
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const
  };

  switch (type) {
    case ChakraType.CROWN:
      // Sahasrara: 1000-petaled Lotus (represented as Starburst/Sun)
      return (
        <svg {...commonProps}>
           <circle cx="12" cy="12" r="3" />
           <path d="M12 2v4M12 18v4M2 12h4M18 12h4" opacity="0.8" />
           <path d="M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83" opacity="0.8" />
           <path d="M19.07 4.93l-2.83 2.83M7.76 16.24l-2.83 2.83" opacity="0.8" />
           <path d="M15 2.5L13.5 6.5" opacity="0.4"/>
           <path d="M9 2.5L10.5 6.5" opacity="0.4"/>
        </svg>
      );
    case ChakraType.THIRD_EYE:
      // Ajna: Circle with 2 Petals (Wings) and Inverted Triangle
      return (
        <svg {...commonProps}>
          {/* Petals */}
          <path d="M2 12c0-5 5-9 10-9s10 4 10 9" opacity="0.3"/> 
          <path d="M2 12c0 5 5 9 10 9s10-4 10-9" opacity="0.3"/>
          {/* Triangle */}
          <path d="M12 19L5 7h14l-7 12z" />
          <circle cx="12" cy="11" r="1.5" fill={color} stroke="none" />
        </svg>
      );
    case ChakraType.THROAT:
      // Vishuddha: Circle (Ether) + Inverted Triangle
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 17l-5-9h10l-5 9z" strokeWidth="1.2" />
          <circle cx="12" cy="12" r="2" fill={color} fillOpacity="0.2" stroke="none"/>
        </svg>
      );
    case ChakraType.HEART:
      // Anahata: Hexagram (Star of David)
      return (
        <svg {...commonProps}>
          <path d="M12 2l9 15H3l9-15z" />
          <path d="M12 22l-9-15h18l-9 15z" />
        </svg>
      );
    case ChakraType.SOLAR_PLEXUS:
      // Manipura: Inverted Triangle (Fire)
      return (
        <svg {...commonProps}>
           <circle cx="12" cy="12" r="10" strokeOpacity="0.2" strokeDasharray="2 2"/>
           <path d="M12 21L3 6h18L12 21z" strokeWidth="2" />
        </svg>
      );
    case ChakraType.SACRAL:
      // Svadhisthana: Crescent Moon (Water)
      return (
        <svg {...commonProps}>
           <circle cx="12" cy="12" r="10" strokeOpacity="0.2"/>
           <path d="M4 11c0 5 4 9 8 9s8-4 8-9" strokeWidth="1.5"/>
           <path d="M4 11c0 3 4 5 8 5s8-2 8-5" strokeWidth="1.5"/>
        </svg>
      );
    case ChakraType.ROOT:
      // Muladhara: Square (Earth) + Inverted Triangle
      return (
        <svg {...commonProps}>
          <rect x="5" y="5" width="14" height="14" rx="1" transform="rotate(0 12 12)" />
          <path d="M12 16l-5-7h10l-5 7z" />
        </svg>
      );
    default:
      return <circle cx="12" cy="12" r="10" stroke={color} />;
  }
};

export const ChakraIcon: React.FC<Props> = ({ type, color, size = 48, glow = true }) => {
  return (
    <div 
      className={`relative rounded-full flex items-center justify-center transition-all duration-1000`}
      style={{ 
        width: size, 
        height: size, 
        backgroundColor: `${color}10`,
        border: `1px solid ${color}40`,
        boxShadow: glow ? `0 0 20px ${color}30, inset 0 0 10px ${color}20` : 'none'
      }}
    >
      <div 
        className="absolute inset-0 rounded-full pulse-animation"
        style={{ border: `1px solid ${color}20` }}
      />
      <div style={{ width: size * 0.5, height: size * 0.5 }}>
         <MandalaIcon type={type} color={color} size={size * 0.5} />
      </div>
    </div>
  );
};
