/**
 * Pure scoring, plain-language coaching, and LM-007 2-line ring-dial renderer
 * for the Intuitive Bento view of Space Weather (`space_weather`).
 *
 * Strictly zero DOM/React dependencies so unit tests run directly under Node.
 */

export type SpaceWeatherCoachingTone = 'teal' | 'amber' | 'slate' | 'sky' | 'rose' | 'neutral';

export interface SpaceWeatherLiveCoaching {
  text: string;
  tone: SpaceWeatherCoachingTone;
}

export interface SpaceWeatherSummaryInput {
  kp: number | null;
  windSpeedKmS: number | null;
  imfBzNt: number | null;
  settledCoherence: number | null;
  canAccumulateHrv: boolean;
  warmupPct: number;
  previewCoherence: number | null;
  deltaReady: boolean;
  cohDelta: number | null;
  bandLabel: string;
  nQuiet: number;
  nActive: number;
  nStorm: number;
}

export interface SpaceWeatherIntuitiveSummary {
  skyCalmPct: number | null;
  windCalmPct: number;
  yourCalmPct: number;
  tierLabel: string;
  tierTone: SpaceWeatherCoachingTone;
  dialCaption: string;
  skyDisplay: string;
  skySub: string;
  shiftDisplay: string;
  shiftSub: string;
}

export interface SpaceWeatherCoachingInput {
  kp: number | null;
  snapshotSource: 'NOAA_LIVE' | 'CACHED' | 'SIMULATED' | 'UNAVAILABLE' | null;
  fetchedAgeLabel: string;
  guardReason:
    | 'READY'
    | 'SIMULATION_ACTIVE'
    | 'SENSOR_OFFLINE'
    | 'SQI_REJECTED'
    | 'FEED_STALE'
    | 'NO_SIGNAL'
    | 'SIMULATED_WEATHER'
    | 'NO_NOAA_DATA'
    | 'WARMING_UP';
  warmupRemainingSec: number;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function computeSpaceWeatherIntuitiveSummary(
  input: SpaceWeatherSummaryInput
): SpaceWeatherIntuitiveSummary {
  const kpCalmPct =
    input.kp !== null && Number.isFinite(input.kp)
      ? clamp(Math.round(100 - (clamp(input.kp, 0, 9) / 9) * 100), 0, 100)
      : null;

  const windCalmPct =
    input.windSpeedKmS !== null && Number.isFinite(input.windSpeedKmS)
      ? clamp(Math.round(100 - ((clamp(input.windSpeedKmS, 300, 850) - 300) / 550) * 100), 0, 100)
      : 0;

  const yourCalmPct =
    input.settledCoherence !== null
      ? clamp(Math.round(input.settledCoherence), 0, 100)
      : input.canAccumulateHrv
        ? clamp(Math.round(input.warmupPct), 0, 99)
        : input.previewCoherence !== null
          ? clamp(Math.round(input.previewCoherence), 0, 100)
          : 0;

  const skyCalmPct =
    kpCalmPct !== null
      ? input.windSpeedKmS !== null && Number.isFinite(input.windSpeedKmS)
        ? clamp(Math.round(0.7 * kpCalmPct + 0.3 * windCalmPct), 0, 100)
        : kpCalmPct
      : null;

  let tierLabel = 'Checking Sky';
  let tierTone: SpaceWeatherCoachingTone = 'slate';
  if (input.kp !== null && Number.isFinite(input.kp)) {
    if (input.kp >= 5) {
      tierLabel = 'Magnetic Storm';
      tierTone = 'rose';
    } else if (input.kp >= 4) {
      tierLabel = 'Active Sky';
      tierTone = 'amber';
    } else if (input.kp >= 3) {
      tierLabel = 'A Bit Restless';
      tierTone = 'amber';
    } else {
      tierLabel = 'Quiet Sky';
      tierTone = 'teal';
    }
  }

  const dialCaption = skyCalmPct !== null ? 'SKY CALMNESS' : 'EARTH SKY';

  const skyWord =
    input.kp === null
      ? 'Checking sky'
      : input.kp >= 5
        ? `Kp ${input.kp.toFixed(1)} · Storm`
        : input.kp >= 4
          ? `Kp ${input.kp.toFixed(1)} · Active`
          : input.kp >= 3
            ? `Kp ${input.kp.toFixed(1)} · Restless`
            : `Kp ${input.kp.toFixed(1)} · Quiet`;

  const bzText =
    input.imfBzNt === null
      ? 'Field check pending'
      : input.imfBzNt < -2
        ? "Sun's field tilted south"
        : input.imfBzNt > 2
          ? "Sun's field steady north"
          : "Sun's field neutral";

  const skySub =
    input.windSpeedKmS !== null && Number.isFinite(input.windSpeedKmS)
      ? `Solar wind ${Math.round(input.windSpeedKmS)} km/s · ${bzText}`
      : bzText;

  const activeOrStorm = input.nActive + input.nStorm;
  const shiftDisplay =
    input.deltaReady && input.cohDelta !== null && Number.isFinite(input.cohDelta)
      ? `${input.cohDelta >= 0 ? '+' : ''}${input.cohDelta.toFixed(1)}% calm`
      : `${input.nQuiet}/3 quiet · ${activeOrStorm}/3 active`;

  const shiftSub = input.deltaReady
    ? `${input.bandLabel} from your saved strap readings`
    : `Save ${Math.max(0, 3 - activeOrStorm)} more active-sky day${3 - activeOrStorm === 1 ? '' : 's'} to compare`;

  return {
    skyCalmPct,
    windCalmPct,
    yourCalmPct,
    tierLabel,
    tierTone,
    dialCaption,
    skyDisplay: skyWord,
    skySub,
    shiftDisplay,
    shiftSub
  };
}

export function buildSpaceWeatherIntuitiveCoaching(
  input: SpaceWeatherCoachingInput
): SpaceWeatherLiveCoaching {
  if (input.snapshotSource === 'UNAVAILABLE') {
    return {
      text: 'Live sky feed is unreachable right now. Pick Calm Demo or Storm Demo to explore the chart.',
      tone: 'amber'
    };
  }
  if (input.snapshotSource === 'SIMULATED' || input.guardReason === 'SIMULATED_WEATHER') {
    return {
      text: 'Exploring a pretend sky scenario. Switch back to Live Sky to save real diary readings.',
      tone: 'amber'
    };
  }
  if (input.snapshotSource === 'CACHED') {
    return {
      text: `Offline -- showing last saved NOAA sky reading from ${input.fetchedAgeLabel}.`,
      tone: 'amber'
    };
  }
  if (input.guardReason === 'SQI_REJECTED') {
    return {
      text: 'Heart signal feels jumpy right now. Hold still briefly so your 2-minute calm average stays clean.',
      tone: 'amber'
    };
  }
  if (input.guardReason === 'SIMULATION_ACTIVE') {
    return {
      text: 'Sky data is live. Your personal diary stays protected while demo heartbeats are running.',
      tone: 'slate'
    };
  }
  if (input.guardReason === 'WARMING_UP') {
    return {
      text: `Settling your 2-minute heart average (${input.warmupRemainingSec}s left) before unlocking Save Reading.`,
      tone: 'sky'
    };
  }
  if (input.kp !== null && input.kp >= 5) {
    return {
      text: `Earth's magnetic sky is stormy today (Kp ${input.kp.toFixed(1)}). Try a gentle slow breath and compare your calm score.`,
      tone: 'rose'
    };
  }
  if (input.kp !== null && input.kp >= 3) {
    return {
      text: `Earth's magnetic sky is slightly active (Kp ${input.kp.toFixed(1)}). Save a 2-minute strap reading to track how you feel.`,
      tone: 'amber'
    };
  }
  if (input.kp !== null) {
    return {
      text:
        input.guardReason === 'READY'
          ? `Earth's magnetic sky is calm today (Kp ${input.kp.toFixed(1)}). Tap Save Reading to log your quiet-day baseline.`
          : `Earth's magnetic sky is calm today (Kp ${input.kp.toFixed(1)}). Connect your strap to save a quiet-day baseline.`,
      tone: 'teal'
    };
  }
  return {
    text: 'Checking the latest public space weather feed from NOAA...',
    tone: 'neutral'
  };
}

export interface SpaceWeatherDialDrawOptions {
  pct: number | null;
  caption: string;
  tierTone: SpaceWeatherCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawSpaceWeatherDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: SpaceWeatherDialDrawOptions
): void {
  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.max(44, Math.min(width, height) * 0.41);
  const trackWidth = Math.max(8, radius * 0.145);

  const trackColor = opts.isDarkMode ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.10)';
  const accentColor =
    opts.tierTone === 'teal'
      ? opts.isDarkMode ? '#2dd4bf' : '#0d9488'
      : opts.tierTone === 'rose'
        ? opts.isDarkMode ? '#fb7185' : '#e11d48'
        : opts.tierTone === 'amber'
          ? opts.isDarkMode ? '#fbbf24' : '#d97706'
          : opts.isDarkMode ? '#64748b' : '#94a3b8';

  const pulse = opts.active ? 0.5 + 0.5 * Math.sin(opts.phaseSec * 1.15) : 0;
  if (opts.active) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + trackWidth * 0.72 + pulse * 3.5, 0, Math.PI * 2);
    ctx.strokeStyle =
      opts.tierTone === 'rose'
        ? `rgba(251, 113, 133, ${(0.08 + pulse * 0.09).toFixed(3)})`
        : opts.tierTone === 'amber'
          ? `rgba(251, 191, 36, ${(0.08 + pulse * 0.09).toFixed(3)})`
          : `rgba(45, 212, 191, ${(0.08 + pulse * 0.09).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = trackColor;
  ctx.lineWidth = trackWidth;
  ctx.stroke();

  if (opts.pct !== null) {
    const frac = clamp(opts.pct / 100, 0, 1);
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + frac * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = trackWidth;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  const innerR = radius - trackWidth * 1.15;
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.strokeStyle = opts.isDarkMode ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.06)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Strictly 2 centered lines inside ring (LM-007): digits/% or '--' + uppercase label
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(radius * 0.52)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillText(opts.pct !== null ? `${Math.round(opts.pct)}%` : '--', cx, cy - radius * 0.10, Math.round(innerR * 1.72));

  ctx.fillStyle = opts.pct !== null ? (opts.isDarkMode ? '#94a3b8' : '#475569') : accentColor;
  ctx.font = `600 ${Math.max(9.5, Math.round(radius * 0.12))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(opts.caption, cx, cy + radius * 0.28, Math.round(innerR * 1.62));
}
