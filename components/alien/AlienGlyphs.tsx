import React from 'react';
import type { AlienChamberId } from './alienTypes';

interface GlyphProps {
  className?: string;
  active?: boolean;
}

/**
 * Bespoke hairline geometric glyphs matching the 5x5 Alien Instrument mockups.
 * Clean 1.15px geometric strokes that illuminate warm liquid gold when active.
 */
export const ChamberGlyph: React.FC<{ id: AlienChamberId; active?: boolean; className?: string }> = ({
  id,
  active = false,
  className = 'w-6 h-6'
}) => {
  const stroke = active ? '#fde68a' : 'currentColor';
  const sw = active ? 1.45 : 1.1;

  switch (id) {
    case 'horizon':
      // Chamber I: Horizon Harp — concentric harmonic horizon with sine crest
      return (
        <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
          <circle cx="14" cy="14" r="10.5" stroke={stroke} strokeWidth={sw} strokeOpacity={active ? 0.95 : 0.72} />
          <circle cx="14" cy="14" r="6.5" stroke={stroke} strokeWidth={sw * 0.85} strokeOpacity={0.55} />
          <path
            d="M4.5 14 C8 9.2, 11 9.2, 14 14 C17 18.8, 20 18.8, 23.5 14"
            stroke={stroke}
            strokeWidth={sw * 1.1}
            strokeLinecap="round"
          />
        </svg>
      );

    case 'cymatic':
      // Chamber II: Cymatic Loom — hexagonal nested Chladni 1/f mandala star
      return (
        <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
          <polygon
            points="14,3 23.5,8.5 23.5,19.5 14,25 4.5,19.5 4.5,8.5"
            stroke={stroke}
            strokeWidth={sw}
            strokeOpacity={active ? 0.95 : 0.72}
          />
          <polygon
            points="14,5.5 21.4,18.5 6.6,18.5"
            stroke={stroke}
            strokeWidth={sw * 0.9}
            strokeOpacity={0.78}
          />
          <polygon
            points="14,22.5 21.4,9.5 6.6,9.5"
            stroke={stroke}
            strokeWidth={sw * 0.9}
            strokeOpacity={0.78}
          />
          <circle cx="14" cy="14" r="2.2" stroke={stroke} strokeWidth={sw} />
        </svg>
      );

    case 'vessel':
      // Chamber III: Living Vessel — sculptural double-torus vesica enclosing crystal diamond core
      return (
        <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
          <ellipse cx="14" cy="14" rx="11" ry="6.2" stroke={stroke} strokeWidth={sw} strokeOpacity={0.85} />
          <ellipse cx="14" cy="14" rx="6.2" ry="11" stroke={stroke} strokeWidth={sw} strokeOpacity={0.62} />
          <polygon
            points="14,8.5 18.2,14 14,19.5 9.8,14"
            stroke={stroke}
            strokeWidth={sw * 1.1}
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'mind':
      // Chamber IV: Harmonic Mind Sphere — concentric aperture with inscribed harmonic lens
      return (
        <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
          <circle cx="14" cy="14" r="10.2" stroke={stroke} strokeWidth={sw} strokeOpacity={0.88} />
          <path
            d="M6.5 14 Q14 6.5 21.5 14 Q14 21.5 6.5 14 Z"
            stroke={stroke}
            strokeWidth={sw}
            strokeLinejoin="round"
          />
          <circle cx="14" cy="14" r="3.2" stroke={stroke} strokeWidth={sw} />
          <circle cx="14" cy="14" r="1" fill={stroke} />
        </svg>
      );

    case 'peace':
      // Chamber V: Planetary Peace Loom — interlocking twin rings + polar star beacon
      return (
        <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
          <circle cx="10.8" cy="14" r="7.2" stroke={stroke} strokeWidth={sw} strokeOpacity={0.84} />
          <circle cx="17.2" cy="14" r="7.2" stroke={stroke} strokeWidth={sw} strokeOpacity={0.84} />
          <path
            d="M14 6 L14 22 M9.5 14 L18.5 14"
            stroke={stroke}
            strokeWidth={sw * 0.9}
            strokeLinecap="round"
            strokeOpacity={0.78}
          />
          <circle cx="14" cy="14" r="1.9" fill={stroke} />
        </svg>
      );
  }
};

/**
 * Circular Breath Aperture iris whose inner opening & blade rotation track live breath volume (0..1).
 * Accepts optional direct SVG DOM refs so the 60 fps canvas loop can drive the iris directly
 * with ZERO React re-renders!
 */
export const BreathApertureGlyph: React.FC<{
  breathVal?: number;
  active: boolean;
  className?: string;
  bladesRef?: React.RefObject<SVGGElement | null>;
  ringRef?: React.RefObject<SVGCircleElement | null>;
}> = ({ breathVal = 0.5, active, className = 'w-6 h-6', bladesRef, ringRef }) => {
  const openR = 3.2 + Math.max(0, Math.min(1, breathVal)) * 4.4;
  const rotDeg = breathVal * 42;
  const stroke = active ? '#7dd3fc' : 'currentColor';
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <circle cx="14" cy="14" r="10.5" stroke={stroke} strokeWidth={active ? 1.3 : 1.05} strokeOpacity={0.85} />
      <g
        ref={bladesRef}
        transform={`rotate(${rotDeg.toFixed(1)} 14 14)`}
        stroke={stroke}
        strokeWidth={0.95}
        strokeOpacity={0.68}
      >
        <line x1="14" y1="3.8" x2="18.2" y2="11.2" />
        <line x1="22.8" y1="8.9" x2="17.2" y2="15.4" />
        <line x1="22.8" y1="19.1" x2="14.4" y2="18.4" />
        <line x1="14" y1="24.2" x2="9.8" y2="16.8" />
        <line x1="5.2" y1="19.1" x2="10.8" y2="12.6" />
        <line x1="5.2" y1="8.9" x2="13.6" y2="9.6" />
      </g>
      <circle
        ref={ringRef}
        cx="14"
        cy="14"
        r="5.4"
        style={{ transform: `scale(${(openR / 5.4).toFixed(3)})`, transformOrigin: '14px 14px' }}
        stroke={active ? '#fde68a' : stroke}
        strokeWidth={1.25}
        fill={active ? 'rgba(125, 211, 252, 0.14)' : 'none'}
      />
    </svg>
  );
};

/**
 * Minimalist vertical acoustic soundwave bars matching every mockup's right orbital dock.
 */
export const SoundwaveGlyph: React.FC<{ active: boolean; className?: string }> = ({
  active,
  className = 'w-7 h-5'
}) => {
  const stroke = active ? '#fde68a' : 'currentColor';
  const heights = active ? [5, 11, 17, 13, 19, 10, 6] : [4, 7, 11, 8, 12, 7, 4];
  return (
    <svg viewBox="0 0 32 24" fill="none" className={className} aria-hidden="true">
      {heights.map((h, i) => {
        const x = 4 + i * 4;
        const y1 = 12 - h / 2;
        const y2 = 12 + h / 2;
        return (
          <line
            key={i}
            x1={x}
            y1={y1}
            x2={x}
            y2={y2}
            stroke={stroke}
            strokeWidth={active ? 1.45 : 1.15}
            strokeLinecap="round"
            strokeOpacity={active ? 0.95 : 0.58}
          />
        );
      })}
    </svg>
  );
};

export const ConstellationIrisGlyph: React.FC<GlyphProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.15" strokeDasharray="2.5 2.5" />
    <circle cx="12" cy="5.5" r="1.4" fill="currentColor" />
    <circle cx="18" cy="14.5" r="1.4" fill="currentColor" />
    <circle cx="6.5" cy="15.5" r="1.4" fill="currentColor" />
    <path d="M12 5.5 L18 14.5 L6.5 15.5 Z" stroke="currentColor" strokeWidth="0.95" strokeOpacity="0.65" />
  </svg>
);

export const ZenFullscreenGlyph: React.FC<{ active?: boolean; className?: string }> = ({
  active = false,
  className = 'w-4 h-4'
}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    {active ? (
      <>
        <path d="M9 4V9H4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M15 4V9H20" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M9 20V15H4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M15 20V15H20" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ) : (
      <>
        <path d="M4 9V4H9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M20 9V4H15" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M4 15V20H9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M20 15V20H15" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      </>
    )}
  </svg>
);

export const BlindFeelEyeGlyph: React.FC<{ blind: boolean; className?: string }> = ({
  blind,
  className = 'w-4 h-4'
}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M3 12 Q12 5 21 12 Q12 19 3 12 Z"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeOpacity={blind ? 0.5 : 0.9}
    />
    <circle cx="12" cy="12" r="2.8" stroke="currentColor" strokeWidth="1.2" strokeOpacity={blind ? 0.45 : 0.9} />
    {blind && <line x1="4.5" y1="19.5" x2="19.5" y2="4.5" stroke="#fde68a" strokeWidth="1.35" strokeLinecap="round" />}
  </svg>
);

export const StarBirthGlyph: React.FC<GlyphProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 2.5 L14.2 9.8 L21.5 12 L14.2 14.2 L12 21.5 L9.8 14.2 L2.5 12 L9.8 9.8 Z"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinejoin="round"
    />
  </svg>
);
