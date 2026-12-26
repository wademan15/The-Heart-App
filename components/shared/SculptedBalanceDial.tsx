import React, { useId } from 'react';
import type { ThemeDialStyle } from '../../config/themes';
import {
  DIAL_GEOMETRY,
  computeSafeChordWidth,
  estimateSvgCaptionWidth,
  formatDialCaption
} from '../../services/dialCaption';

export interface SculptedBalanceDialProps {
  score: number | null;
  stateLabel: string;
  accentHex: string;
  dialStyle: ThemeDialStyle;
  waveStops: [string, string, string];
  metallicTrimHex: string;
  ringTrack: string;
  isDarkMode: boolean;
  oledCharts: boolean;
  isOledCompact?: boolean;
}

const CX = 70;
const CY = 70;
const RING_R = 46;
const RING_CIRC = 2 * Math.PI * RING_R;

function buildTickCoords(count: number, innerR: number, outerR: number, majorEvery = 0) {
  const ticks: { x1: number; y1: number; x2: number; y2: number; major: boolean }[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 - Math.PI / 2;
    const major = majorEvery > 0 && i % majorEvery === 0;
    const r0 = major ? innerR - 2.5 : innerR;
    ticks.push({
      x1: CX + Math.cos(a) * r0,
      y1: CY + Math.sin(a) * r0,
      x2: CX + Math.cos(a) * outerR,
      y2: CY + Math.sin(a) * outerR,
      major
    });
  }
  return ticks;
}

function buildPolygonPoints(sides: number, r: number, offsetRad = -Math.PI / 2): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const a = offsetRad + (i / sides) * Math.PI * 2;
    pts.push(`${(CX + Math.cos(a) * r).toFixed(2)},${(CY + Math.sin(a) * r).toFixed(2)}`);
  }
  return pts.join(' ');
}

function buildCardinalStars(r: number, arm = 4.2, waist = 1.2): string[] {
  const angles = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
  return angles.map(a => {
    const sx = CX + Math.cos(a) * r;
    const sy = CY + Math.sin(a) * r;
    return [
      `M ${(sx).toFixed(1)} ${(sy - arm).toFixed(1)}`,
      `Q ${(sx + waist).toFixed(1)} ${(sy - waist).toFixed(1)} ${(sx + arm).toFixed(1)} ${(sy).toFixed(1)}`,
      `Q ${(sx + waist).toFixed(1)} ${(sy + waist).toFixed(1)} ${(sx).toFixed(1)} ${(sy + arm).toFixed(1)}`,
      `Q ${(sx - waist).toFixed(1)} ${(sy + waist).toFixed(1)} ${(sx - arm).toFixed(1)} ${(sy).toFixed(1)}`,
      `Q ${(sx - waist).toFixed(1)} ${(sy - waist).toFixed(1)} ${(sx).toFixed(1)} ${(sy - arm).toFixed(1)} Z`
    ].join(' ');
  });
}

function buildLotusPetals(count: number, rInner: number, rOuter: number): string[] {
  const out: string[] = [];
  const step = (Math.PI * 2) / count;
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + i * step;
    const spread = step * 0.36;
    const p0x = CX + Math.cos(a - spread) * rInner;
    const p0y = CY + Math.sin(a - spread) * rInner;
    const p1x = CX + Math.cos(a + spread) * rInner;
    const p1y = CY + Math.sin(a + spread) * rInner;
    const tipX = CX + Math.cos(a) * rOuter;
    const tipY = CY + Math.sin(a) * rOuter;
    out.push(
      `M ${p0x.toFixed(1)} ${p0y.toFixed(1)} Q ${tipX.toFixed(1)} ${tipY.toFixed(1)} ${p1x.toFixed(1)} ${p1y.toFixed(1)}`
    );
  }
  return out;
}

/**
 * Declarative vector-crisp sculpted bezel dial engine covering all 20 approved theme personalities.
 * Zero emojis, zero wingding glyphs, smooth CSS stroke transitions.
 */
export const SculptedBalanceDial: React.FC<SculptedBalanceDialProps> = ({
  score,
  stateLabel,
  accentHex,
  dialStyle,
  waveStops,
  metallicTrimHex,
  ringTrack,
  isDarkMode,
  oledCharts,
  isOledCompact = false
}) => {
  const uid = useId().replace(/[:]/g, '');
  const arcGradId = `dial-arc-${uid}`;
  const bezelGradId = `dial-bez-${uid}`;
  const coreGradId = `dial-core-${uid}`;
  const auraGradId = `dial-aura-${uid}`;

  const frac = score !== null ? Math.max(0, Math.min(1, score / 100)) : 0;
  const dashFill = frac * RING_CIRC;
  const effectiveDark = oledCharts || isDarkMode;
  const valueTextColor = oledCharts ? '#f8fafc' : isDarkMode ? '#f8fafc' : '#1b1917';
  const strokeWidth = dialStyle === 'swiss_chronograph' || dialStyle === 'oled_bezel' ? 6.5 : 7.5;
  const captionText = formatDialCaption(stateLabel);
  const safeChord = computeSafeChordWidth(DIAL_GEOMETRY.captionY, DIAL_GEOMETRY.captionFontSize);
  const maxCaptionSvgWidth = Math.floor(safeChord - 2);
  const needsCompress =
    estimateSvgCaptionWidth(captionText, DIAL_GEOMETRY.captionFontSize, 0.04) > maxCaptionSvgWidth;

  const renderBezelLayer = () => {
    switch (dialStyle) {
      case 'kyoto_jade':
        return (
          <g>
            <circle cx={CX} cy={CY} r={61} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={61} fill="none" stroke={metallicTrimHex} strokeWidth={1.5} strokeOpacity={0.55} />
            <circle cx={CX} cy={CY} r={55.5} fill="none" stroke={metallicTrimHex} strokeWidth={0.75} strokeOpacity={0.3} />
          </g>
        );
      case 'brass_horology': {
        const ticks = buildTickCoords(24, 54, 59, 6);
        return (
          <g>
            <circle cx={CX} cy={CY} r={63} fill="none" stroke={`url(#${bezelGradId})`} strokeWidth={3.2} />
            <circle cx={CX} cy={CY} r={59.5} fill={`url(#${coreGradId})`} />
            {ticks.map((t, i) => (
              <line
                key={i}
                x1={t.x1}
                y1={t.y1}
                x2={t.x2}
                y2={t.y2}
                stroke={metallicTrimHex}
                strokeWidth={t.major ? 1.5 : 0.8}
                strokeOpacity={t.major ? 0.72 : 0.35}
              />
            ))}
          </g>
        );
      }
      case 'botanical_orb':
        return (
          <g>
            <circle cx={CX} cy={CY} r={65} fill={`url(#${auraGradId})`} />
            <circle cx={CX} cy={CY} r={58} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={58} fill="none" stroke={metallicTrimHex} strokeWidth={1.4} strokeOpacity={0.55} />
          </g>
        );
      case 'ceramic_medallion':
        return (
          <g>
            <circle cx={CX} cy={CY} r={62} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={62} fill="none" stroke={metallicTrimHex} strokeWidth={2.4} strokeOpacity={0.5} />
            <circle cx={CX} cy={CY} r={54} fill="none" stroke={metallicTrimHex} strokeWidth={1} strokeOpacity={0.35} strokeDasharray="3 4" />
          </g>
        );
      case 'frosted_lens':
        return (
          <g>
            <circle cx={CX} cy={CY} r={64} fill={`url(#${auraGradId})`} />
            <circle cx={CX} cy={CY} r={59} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={59} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth={1.4} />
            <path d="M 32 32 A 54 54 0 0 1 108 32" fill="none" stroke={waveStops[2]} strokeWidth={1.8} strokeOpacity={0.45} />
          </g>
        );
      case 'quartz_crystal':
        return (
          <g>
            <circle cx={CX} cy={CY} r={65} fill={`url(#${auraGradId})`} />
            <polygon
              points={buildPolygonPoints(8, 62)}
              fill={`url(#${coreGradId})`}
              stroke={`url(#${bezelGradId})`}
              strokeWidth={1.8}
              strokeOpacity={0.8}
            />
            <polygon
              points={buildPolygonPoints(8, 56.5, -Math.PI / 2 + Math.PI / 8)}
              fill="none"
              stroke={metallicTrimHex}
              strokeWidth={0.8}
              strokeOpacity={0.35}
            />
          </g>
        );
      case 'alabaster_lantern':
        return (
          <g>
            <circle cx={CX} cy={CY} r={65} fill={`url(#${auraGradId})`} />
            <circle cx={CX} cy={CY} r={60} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={60} fill="none" stroke={`url(#${bezelGradId})`} strokeWidth={2.0} strokeOpacity={0.72} />
            <circle cx={CX} cy={CY} r={55.5} fill="none" stroke={metallicTrimHex} strokeWidth={0.85} strokeOpacity={0.42} />
          </g>
        );
      case 'jeweled_rosewood': {
        const diamonds = buildCardinalStars(61, 3.6, 0.9);
        return (
          <g>
            <circle cx={CX} cy={CY} r={61} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={61} fill="none" stroke={`url(#${bezelGradId})`} strokeWidth={2.4} strokeOpacity={0.78} />
            <circle cx={CX} cy={CY} r={55} fill="none" stroke={metallicTrimHex} strokeWidth={0.9} strokeOpacity={0.38} />
            {diamonds.map((d, i) => (
              <path key={i} d={d} fill={waveStops[2]} opacity={0.85} />
            ))}
          </g>
        );
      }
      case 'solar_twilight':
        return (
          <g>
            <circle cx={CX} cy={CY} r={65} fill={`url(#${auraGradId})`} />
            <circle cx={CX} cy={CY} r={59} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={59} fill="none" stroke={`url(#${bezelGradId})`} strokeWidth={1.8} strokeOpacity={0.68} />
          </g>
        );
      case 'porcelain_gold':
        return (
          <g>
            <circle cx={CX} cy={CY} r={61.5} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={61.5} fill="none" stroke={metallicTrimHex} strokeWidth={2.6} strokeOpacity={0.78} />
            <circle cx={CX} cy={CY} r={55} fill="none" stroke={waveStops[2]} strokeWidth={1.2} strokeOpacity={0.58} />
          </g>
        );
      case 'celestial_astrolabe': {
        const ticks = buildTickCoords(24, 54.5, 59.5, 6);
        const stars = buildCardinalStars(63, 4.4, 1.0);
        return (
          <g>
            <circle cx={CX} cy={CY} r={64} fill="none" stroke={metallicTrimHex} strokeWidth={1.0} strokeOpacity={0.45} />
            <circle cx={CX} cy={CY} r={59.5} fill={`url(#${coreGradId})`} stroke={`url(#${bezelGradId})`} strokeWidth={1.8} />
            {ticks.map((t, i) => (
              <line
                key={i}
                x1={t.x1}
                y1={t.y1}
                x2={t.x2}
                y2={t.y2}
                stroke={metallicTrimHex}
                strokeWidth={t.major ? 1.5 : 0.75}
                strokeOpacity={t.major ? 0.8 : 0.4}
              />
            ))}
            {stars.map((d, i) => (
              <path key={i} d={d} fill={metallicTrimHex} opacity={0.92} />
            ))}
          </g>
        );
      }
      case 'jellyfish_opal':
        return (
          <g>
            <circle cx={CX} cy={CY} r={66} fill={`url(#${auraGradId})`} />
            <circle cx={CX} cy={CY} r={58.5} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={58.5} fill="none" stroke={waveStops[0]} strokeWidth={1.3} strokeOpacity={0.45} />
            <circle cx={CX} cy={CY} r={54} fill="none" stroke={waveStops[2]} strokeWidth={0.8} strokeOpacity={0.28} strokeDasharray="4 6" />
          </g>
        );
      case 'aurora_crystal':
        return (
          <g>
            <circle cx={CX} cy={CY} r={66} fill={`url(#${auraGradId})`} />
            <polygon
              points={buildPolygonPoints(8, 62)}
              fill={`url(#${coreGradId})`}
              stroke={`url(#${arcGradId})`}
              strokeWidth={1.6}
              strokeOpacity={0.55}
            />
            <polygon
              points={buildPolygonPoints(8, 56)}
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth={0.85}
            />
          </g>
        );
      case 'amethyst_mandala': {
        const petals = buildLotusPetals(8, 52, 63);
        return (
          <g>
            <circle cx={CX} cy={CY} r={64} fill={`url(#${auraGradId})`} />
            <circle cx={CX} cy={CY} r={58} fill={`url(#${coreGradId})`} />
            {petals.map((d, i) => (
              <path key={i} d={d} fill="none" stroke={metallicTrimHex} strokeWidth={1.15} strokeOpacity={0.45} />
            ))}
            <circle cx={CX} cy={CY} r={58} fill="none" stroke={`url(#${bezelGradId})`} strokeWidth={1.4} strokeOpacity={0.62} />
          </g>
        );
      }
      case 'pearl_prism':
        return (
          <g>
            <circle cx={CX} cy={CY} r={65} fill={`url(#${auraGradId})`} />
            <circle cx={CX} cy={CY} r={59} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={59} fill="none" stroke={`url(#${arcGradId})`} strokeWidth={1.8} strokeOpacity={0.52} />
            <circle cx={CX} cy={CY} r={54.5} fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth={1.1} />
          </g>
        );
      case 'swiss_chronograph': {
        const ticks = buildTickCoords(60, 54.5, 58.5, 5);
        return (
          <g>
            <circle cx={CX} cy={CY} r={63.5} fill="none" stroke={`url(#${bezelGradId})`} strokeWidth={3.4} />
            <circle cx={CX} cy={CY} r={60} fill={`url(#${coreGradId})`} />
            {ticks.map((t, i) => (
              <line
                key={i}
                x1={t.x1}
                y1={t.y1}
                x2={t.x2}
                y2={t.y2}
                stroke={t.major ? metallicTrimHex : 'rgba(203,213,225,0.34)'}
                strokeWidth={t.major ? 1.6 : 0.75}
              />
            ))}
            <path d="M 28 36 A 50 50 0 0 1 106 32" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth={1.4} />
          </g>
        );
      }
      case 'oled_bezel':
        return (
          <g>
            <circle cx={CX} cy={CY} r={64} fill="none" stroke="#c8c4bc" strokeWidth={5} />
            <circle cx={CX} cy={CY} r={61} fill="none" stroke="#5c616a" strokeWidth={1.6} />
            <circle cx={CX} cy={CY} r={59.5} fill="#090c11" />
            <path d="M 26 42 A 49 49 0 0 1 102 28" fill="none" stroke="rgba(255,255,255,0.11)" strokeWidth={10} />
          </g>
        );
      case 'editorial_enamel':
        return (
          <g>
            <circle cx={CX} cy={CY} r={65} fill={`url(#${auraGradId})`} />
            <circle cx={CX} cy={CY} r={60} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={60} fill="none" stroke={metallicTrimHex} strokeWidth={1.6} strokeOpacity={0.72} />
            <circle cx={CX} cy={CY} r={56} fill="none" stroke="#1e466e" strokeWidth={1.8} strokeOpacity={0.62} />
          </g>
        );
      case 'liquid_mercury': {
        const ticks = buildTickCoords(12, 54.5, 59, 3);
        return (
          <g>
            <circle cx={CX} cy={CY} r={63} fill="none" stroke={`url(#${bezelGradId})`} strokeWidth={3.0} />
            <circle cx={CX} cy={CY} r={59.5} fill={`url(#${coreGradId})`} />
            {ticks.map((t, i) => (
              <line
                key={i}
                x1={t.x1}
                y1={t.y1}
                x2={t.x2}
                y2={t.y2}
                stroke={t.major ? waveStops[2] : 'rgba(220,226,236,0.45)'}
                strokeWidth={t.major ? 1.8 : 1.0}
              />
            ))}
          </g>
        );
      }
      case 'brass_marble':
        return (
          <g>
            <circle cx={CX} cy={CY} r={65} fill={`url(#${auraGradId})`} />
            <circle cx={CX} cy={CY} r={60.5} fill={`url(#${coreGradId})`} />
            <circle cx={CX} cy={CY} r={60.5} fill="none" stroke={`url(#${bezelGradId})`} strokeWidth={2.2} strokeOpacity={0.8} />
            <circle cx={CX} cy={CY} r={55.5} fill="none" stroke={waveStops[0]} strokeWidth={0.9} strokeOpacity={0.32} />
          </g>
        );
    }
  };

  return (
    <div
      className={`relative flex items-center justify-center ${isOledCompact ? 'w-28 h-28' : 'w-36 h-36'}`}
    >
      <svg
        className="w-full h-full overflow-visible"
        viewBox="0 0 140 140"
        aria-label="Biofeedback balance score"
      >
        <defs>
          <linearGradient id={arcGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={waveStops[0]} />
            <stop offset="52%" stopColor={waveStops[1]} />
            <stop offset="100%" stopColor={waveStops[2]} />
          </linearGradient>
          <linearGradient id={bezelGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={metallicTrimHex} stopOpacity="0.98" />
            <stop offset="48%" stopColor={effectiveDark ? '#ffffff' : '#fff8ec'} stopOpacity="0.65" />
            <stop offset="100%" stopColor={metallicTrimHex} stopOpacity="0.88" />
          </linearGradient>
          <radialGradient id={coreGradId} cx="38%" cy="32%" r="72%">
            <stop
              offset="0%"
              stopColor={effectiveDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.92)'}
            />
            <stop
              offset="100%"
              stopColor={effectiveDark ? 'rgba(0,0,0,0.48)' : 'rgba(235,228,216,0.52)'}
            />
          </radialGradient>
          <radialGradient id={auraGradId} cx="50%" cy="50%" r="50%">
            <stop offset="55%" stopColor={waveStops[0]} stopOpacity={effectiveDark ? 0.22 : 0.16} />
            <stop offset="80%" stopColor={waveStops[2]} stopOpacity={effectiveDark ? 0.11 : 0.10} />
            <stop offset="100%" stopColor={waveStops[1]} stopOpacity={0} />
          </radialGradient>
        </defs>

        {renderBezelLayer()}

        {/* Progress track */}
        <circle
          cx={CX}
          cy={CY}
          r={RING_R}
          fill="none"
          stroke={ringTrack}
          strokeWidth={strokeWidth}
        />

        {/* Polychromatic progress arc */}
        <circle
          cx={CX}
          cy={CY}
          r={RING_R}
          fill="none"
          stroke={`url(#${arcGradId})`}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${dashFill.toFixed(1)} ${RING_CIRC.toFixed(1)}`}
          transform={`rotate(-90 ${CX} ${CY})`}
          style={{ transition: 'stroke-dasharray 450ms ease' }}
        />

        {/* Subtle leading indicator bead at top when calibrating */}
        {score === null && (
          <circle cx={CX} cy={CY - RING_R} r={3.6} fill={waveStops[2]} opacity={0.9} />
        )}

        {/* Strictly 2-line chord-bounded SVG readout inside the inner ring */}
        <text
          x={CX}
          y={DIAL_GEOMETRY.valueY}
          textAnchor="middle"
          dominantBaseline="central"
          fill={valueTextColor}
          fontSize={score !== null ? 29 : 25}
          fontWeight={700}
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {score !== null ? score : '--'}
        </text>
        {captionText && (
          <text
            x={CX}
            y={DIAL_GEOMETRY.captionY}
            textAnchor="middle"
            dominantBaseline="central"
            fill={oledCharts ? waveStops[0] : accentHex}
            fontSize={DIAL_GEOMETRY.captionFontSize}
            fontWeight={600}
            letterSpacing="0.04em"
            fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
            {...(needsCompress
              ? { textLength: maxCaptionSvgWidth, lengthAdjust: 'spacingAndGlyphs' }
              : {})}
          >
            {captionText}
          </text>
        )}
      </svg>
    </div>
  );
};
