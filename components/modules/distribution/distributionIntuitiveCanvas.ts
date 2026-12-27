import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import { fade, getChartColors, setChartFont } from '../../../services/chartColors.ts';
import type { DistributionStats } from '../../../services/distributionTopology.ts';
import type {
  DistributionQualityState,
  DistributionTrendSummary
} from '../../../services/distributionDsp.ts';

export interface DistributionIntuitiveSummary {
  ready: boolean;
  calmComfortPct: number | null;
  comfortTier: string;
  tierTone: 'teal' | 'sky' | 'amber' | 'slate';
  roomValue: string;
  roomSub: string;
  calmTimeValue: string;
  directionLabel: string;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

export function mapRobustSiToCalmComfortPct(robustSi: number): number {
  const clampedSi = Math.max(22, Math.min(650, Number.isFinite(robustSi) ? robustSi : 650));
  const logVal = Math.log(clampedSi / 22) / Math.log(650 / 22);
  return clamp(Math.round((1 - logVal) * 100), 0, 100);
}

export function computeDistributionIntuitiveSummary(args: {
  stats: DistributionStats;
  quality: DistributionQualityState;
  trendSummary: DistributionTrendSummary;
  isDerivedRr: boolean;
  baselineWidthDeltaMs?: number | null;
}): DistributionIntuitiveSummary {
  const { stats, quality, trendSummary, isDerivedRr, baselineWidthDeltaMs } = args;
  const ready =
    quality.hasData &&
    !quality.sqiGated &&
    !quality.isStale &&
    !isDerivedRr &&
    Number.isFinite(stats.robustSi) &&
    stats.robustSi > 0;

  const calmComfortPct = ready ? mapRobustSiToCalmComfortPct(stats.robustSi) : null;

  const comfortTier =
    calmComfortPct === null
      ? isDerivedRr
        ? 'Beat Rate Only'
        : quality.sqiGated && quality.hasData
          ? 'Adjust Strap'
          : 'Warming Up'
      : calmComfortPct >= 72
        ? 'Wide & Relaxed'
        : calmComfortPct >= 48
          ? 'Comfortable'
          : calmComfortPct >= 26
            ? 'Moderately Tight'
            : 'Pinched / Tense';

  const tierTone: DistributionIntuitiveSummary['tierTone'] =
    calmComfortPct === null
      ? isDerivedRr || (quality.sqiGated && quality.hasData)
        ? 'amber'
        : 'slate'
      : calmComfortPct >= 72
        ? 'teal'
        : calmComfortPct >= 48
          ? 'sky'
          : 'amber';

  const roomValue = ready ? `${Math.round(stats.robustRangeMs)} ms spread` : '--';
  let roomSub = 'Waiting for clean beats';
  if (ready) {
    if (typeof baselineWidthDeltaMs === 'number' && Number.isFinite(baselineWidthDeltaMs)) {
      if (baselineWidthDeltaMs >= 10) roomSub = `+${Math.round(baselineWidthDeltaMs)} ms wider than calm ref`;
      else if (baselineWidthDeltaMs <= -10) roomSub = `${Math.round(baselineWidthDeltaMs)} ms tighter than calm ref`;
      else roomSub = 'Matching your saved calm outline';
    } else if (calmComfortPct! >= 72) {
      roomSub = 'Wide & relaxed';
    } else if (calmComfortPct! >= 48) {
      roomSub = 'Moderate range';
    } else {
      roomSub = 'Tightly bunched';
    }
  }

  const calmTimeValue =
    trendSummary.count >= 2
      ? `${Math.round(trendSummary.calmPct)}% in calm zone`
      : ready
        ? calmComfortPct! >= 48
          ? 'In calm zone'
          : 'Building room'
        : '--';

  const directionLabel =
    trendSummary.direction === 'WIDENING'
      ? 'Widening'
      : trendSummary.direction === 'STEADY'
        ? 'Steady'
        : trendSummary.direction === 'TIGHTENING'
          ? 'Tightening'
          : 'Gathering trend';

  return {
    ready,
    calmComfortPct,
    comfortTier,
    tierTone,
    roomValue,
    roomSub,
    calmTimeValue,
    directionLabel
  };
}

export function buildDistributionIntuitiveCoaching(args: {
  summary: DistributionIntuitiveSummary;
  quality: DistributionQualityState;
  sampleCount: number;
  minBeats: number;
  isDerivedRr: boolean;
  isFrozen: boolean;
  pacerRunning: boolean;
}): IntuitiveLiveCoaching {
  const { summary, quality, sampleCount, minBeats, isDerivedRr, isFrozen, pacerRunning } = args;
  if (isDerivedRr) {
    return {
      tone: 'amber',
      text: 'Your sensor sends averaged heart speed rather than individual beat gaps — connect a beat-timing chest strap for heartbeat spread.'
    };
  }
  if (isFrozen) {
    return {
      tone: 'sky',
      text: 'Spread hill paused for inspection — tap Resume to continue tracking live heartbeat room.'
    };
  }
  if (quality.sqiGated && quality.hasData) {
    return {
      tone: 'amber',
      text: 'Extra movement or strap noise detected — sit still briefly while calm outline saving pauses.'
    };
  }
  if (quality.isStale) {
    return {
      tone: 'neutral',
      text: 'No recent heartbeat received — holding your last spread hill until beats resume.'
    };
  }
  if (!quality.hasSignal) {
    return {
      tone: 'neutral',
      text: 'Connect a strap or run demo mode to watch your Heartbeat Spread Hill widen as you relax.'
    };
  }
  if (!summary.ready) {
    return {
      tone: 'sky',
      text: `Shaping your Heartbeat Spread Hill (${Math.min(sampleCount, minBeats)} of ${minBeats} clean beats).`
    };
  }
  if ((summary.calmComfortPct ?? 0) >= 72) {
    return {
      tone: 'teal',
      text: 'A wide, gentle hill means your heart has plenty of relaxed room to speed up and slow down.'
    };
  }
  if (pacerRunning) {
    return {
      tone: 'sky',
      text: 'Long, unhurried out-breaths gently widen the hill and raise your Calm Comfort score.'
    };
  }
  return {
    tone: (summary.calmComfortPct ?? 0) < 35 ? 'amber' : 'sky',
    text: 'Try the 6/min Breath Guide to widen your heartbeat room and soften a narrow peak.'
  };
}

export function drawDistributionComfortDialCanvas(
  frame: CanvasDrawContext,
  opts: {
    pct: number | null;
    warmupPct: number;
    tierTone: DistributionIntuitiveSummary['tierTone'];
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const { pct, warmupPct, tierTone, isDarkMode: _isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const c = getChartColors();
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(44, Math.min(w, h) * 0.41);
  const trackWidth = Math.max(9, r * 0.16);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = c.track;
  ctx.lineWidth = trackWidth;
  ctx.stroke();

  const progress = pct !== null ? clamp(pct / 100, 0, 1) : clamp(warmupPct / 100, 0, 1);
  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + Math.PI * 2 * Math.max(0.02, progress);

  const arcColor =
    pct === null
      ? tierTone === 'amber'
        ? c.attention
        : c.muted
      : tierTone === 'amber'
        ? c.attention
        : tierTone === 'sky'
          ? c.heartSoft
          : c.heart;

  const grad = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
  grad.addColorStop(0, fade(arcColor, 0.55));
  grad.addColorStop(1, arcColor);

  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, endAngle);
  ctx.strokeStyle = grad;
  ctx.lineWidth = trackWidth;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = c.ink;
  setChartFont(ctx, Math.round(r * 0.56), 'number', 700);
  ctx.fillText(pct !== null ? `${pct}%` : '--', cx, cy - r * 0.08);

  ctx.fillStyle = c.muted;
  setChartFont(ctx, Math.max(10, Math.round(r * 0.14)), 'body', 600);
  ctx.fillText(pct !== null ? 'CALM COMFORT' : `${Math.round(warmupPct)}% READY`, cx, cy + r * 0.28);
  ctx.restore();
}
