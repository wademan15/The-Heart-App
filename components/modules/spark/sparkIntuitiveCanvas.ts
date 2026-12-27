import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import type { SparkGateState } from '../../../services/sparkDsp.ts';
import type { PepBaseline } from './sparkPepEngine.ts';

const SPARK_MIN_BEATS_LOCAL = 3;

export interface SparkIntuitiveSummary {
  sensorUnsupported: boolean;
  ready: boolean;
  relaxedPacingPct: number | null;
  clarityPct: number;
  warmupPct: number;
  tierLabel: string;
  tierTone: 'teal' | 'sky' | 'amber' | 'slate';
  gapValue: string;
  gapSub: string;
  directionValue: string;
  directionSub: string;
  directionTone: 'teal' | 'sky' | 'amber' | 'slate';
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

export function computeSparkIntuitiveSummary(args: {
  gate: SparkGateState;
  zScore: number | null;
  slope: number | null;
  activeBaseline: PepBaseline | null;
  calibActive: boolean;
  calibRemainingSec: number;
}): SparkIntuitiveSummary {
  const { gate, zScore, slope, activeBaseline, calibActive, calibRemainingSec } = args;
  const sensorUnsupported =
    gate.phase === 'UNAVAILABLE' &&
    (gate.sourceMode === 'BLE_HRM_RR_ONLY' ||
      gate.sourceMode === 'ECG_ONLY' ||
      gate.sourceMode === 'ACC_ONLY');

  const ready =
    gate.pepAvailable &&
    gate.pepMs !== null &&
    gate.phase === 'TRACKING' &&
    !gate.sqiGated &&
    !gate.isStale &&
    !sensorUnsupported;

  const baseScore = ready && gate.pepMs !== null ? ((gate.pepMs - 62) / 68) * 100 : 0;
  const zAdjust = ready && zScore !== null ? clamp(zScore * 6, -15, 15) : 0;
  const relaxedPacingPct = ready ? clamp(Math.round(baseScore + zAdjust), 0, 100) : null;

  const clarityPct = gate.hasBothRawStreams && gate.beatsUsed > 0 ? clamp(Math.round(gate.quality), 0, 100) : 0;
  const warmupDone = gate.warmupBeats >= SPARK_MIN_BEATS_LOCAL;
  const warmupPct = sensorUnsupported
    ? 0
    : ready
      ? 100
      : clamp(Math.round(gate.warmupPct), 0, 99);

  let tierLabel = 'Warming Up';
  let tierTone: SparkIntuitiveSummary['tierTone'] = 'slate';
  if (relaxedPacingPct !== null) {
    if (relaxedPacingPct >= 68) {
      tierLabel = activeBaseline ? 'Calm & Unhurried' : 'Long Gap';
      tierTone = 'teal';
    } else if (relaxedPacingPct >= 40) {
      tierLabel = activeBaseline ? 'Balanced Pace' : 'Middle Gap';
      tierTone = 'sky';
    } else {
      // Quick for whom? Only a saved rest can say that
      tierLabel = activeBaseline ? 'Quicker Than Rest' : 'Short Gap';
      tierTone = activeBaseline ? 'amber' : 'sky';
    }
  } else if (sensorUnsupported) {
    tierLabel = 'Dual Stream Needed';
    tierTone = 'amber';
  } else if (warmupDone && gate.sqiGated) {
    tierLabel = 'Adjust Strap';
    tierTone = 'amber';
  } else if (gate.isStale) {
    tierLabel = 'Signal Paused';
    tierTone = 'amber';
  }

  const gapValue = ready && gate.pepMs !== null ? `${Math.round(gate.pepMs)} ms` : '--';
  let gapSub = sensorUnsupported
    ? 'Needs heart wave + chest motion'
    : calibActive
      ? `Learning rest (${calibRemainingSec}s left)`
      : activeBaseline && ready && gate.pepMs !== null
        ? `${Math.round(gate.pepMs - activeBaseline.mean) >= 0 ? '+' : ''}${Math.round(gate.pepMs - activeBaseline.mean)} ms vs. your rest`
        : ready
          ? (relaxedPacingPct ?? 0) >= 68
            ? 'On the long side'
            : (relaxedPacingPct ?? 0) >= 40
              ? 'In the middle'
              : 'On the short side'
          : 'Waiting for steady beats';

  let directionValue = 'Gathering';
  let directionTone: SparkIntuitiveSummary['directionTone'] = 'slate';
  if (ready && slope !== null && Number.isFinite(slope)) {
    if (slope > 0.8) {
      directionValue = 'Settling Down';
      directionTone = 'teal';
    } else if (slope < -0.8) {
      directionValue = 'Speeding Up';
      directionTone = 'amber';
    } else {
      directionValue = 'Holding Steady';
      directionTone = 'sky';
    }
  } else if (ready) {
    directionValue = 'Holding Steady';
    directionTone = 'sky';
  }

  const directionSub =
    gate.hasBothRawStreams && gate.beatsUsed > 0
      ? `${clarityPct}% signal clarity`
      : 'Waiting for sensors';

  return {
    sensorUnsupported,
    ready,
    relaxedPacingPct,
    clarityPct,
    warmupPct,
    tierLabel,
    tierTone,
    gapValue,
    gapSub,
    directionValue,
    directionSub,
    directionTone
  };
}

export function buildSparkIntuitiveCoaching(args: {
  gate: SparkGateState;
  zScore: number | null;
  slope: number | null;
  summary: SparkIntuitiveSummary;
  calibActive: boolean;
  calibRemainingSec: number;
  isFrozen: boolean;
  pacerRunning: boolean;
}): IntuitiveLiveCoaching {
  const { gate, zScore, slope, summary, calibActive, calibRemainingSec, isFrozen, pacerRunning } = args;

  if (summary.sensorUnsupported) {
    if (gate.sourceMode === 'BLE_HRM_RR_ONLY') {
      return {
        tone: 'amber',
        text: 'This sensor sends beat timing only — connect a Polar H10 chest strap to measure the spark-to-beat delay.'
      };
    }
    if (gate.sourceMode === 'ECG_ONLY') {
      return {
        tone: 'amber',
        text: 'Heart wave is flowing, and chest motion is needed to measure the spark-to-beat delay.'
      };
    }
    return {
      tone: 'amber',
      text: 'Chest motion is flowing, and the heart wave is needed to anchor each spark.'
    };
  }
  if (isFrozen) {
    return {
      tone: 'sky',
      text: 'View paused for inspection — tap Resume to continue measuring your spark-to-beat delay.'
    };
  }
  if (calibActive) {
    return {
      tone: 'teal',
      text: `Learning your calm resting gap (${calibRemainingSec}s left) — sit still and breathe gently.`
    };
  }
  if (gate.phase === 'UNAVAILABLE' || !gate.hasBothRawStreams) {
    return {
      tone: 'neutral',
      text: 'Connect a Polar H10 chest strap or start Demo Mode to follow the calm gap between spark and beat.'
    };
  }
  if (gate.phase === 'STALE') {
    return {
      tone: 'amber',
      text: 'Heartbeat feed paused briefly — holding the last view until your strap resumes.'
    };
  }
  if (gate.phase === 'WARMUP' || gate.warmupBeats < SPARK_MIN_BEATS_LOCAL) {
    return {
      tone: 'sky',
      text: `Averaging clean beats (${gate.warmupBeats} of ${SPARK_MIN_BEATS_LOCAL}) to measure your spark-to-beat delay.`
    };
  }
  if (gate.sqiGated) {
    return {
      tone: 'amber',
      text: 'Extra movement or strap noise detected — sit still briefly so the gap settles.'
    };
  }
  if ((zScore !== null && zScore >= 1.0) || (slope !== null && slope > 0.8)) {
    return {
      tone: 'teal',
      text: 'Slow exhales are gently lengthening the calm gap between spark and beat.'
    };
  }
  if (zScore !== null && zScore <= -1.2) {
    return {
      tone: 'amber',
      text: 'Gap is slightly quicker right now — take a few unhurried out-breaths.'
    };
  }
  if (pacerRunning) {
    return {
      tone: 'sky',
      text: 'Following the 6/min Breath Guide softens tension and gently widens your spark-to-beat gap.'
    };
  }
  return {
    tone: (summary.relaxedPacingPct ?? 0) >= 68 ? 'teal' : 'sky',
    text: 'This is the wait between the electrical spark and the squeeze it starts. Save your rest to see when yours runs quick.'
  };
}

export function drawSparkRelaxedDialCanvas(
  frame: CanvasDrawContext,
  opts: {
    pct: number | null;
    warmupPct: number;
    tierTone: SparkIntuitiveSummary['tierTone'];
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h, elapsed } = frame;
  const { pct, warmupPct, tierTone, isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(42, Math.min(w, h) * 0.4);
  const trackW = Math.max(9, r * 0.16);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = isDarkMode ? 'rgba(51,65,85,0.45)' : 'rgba(203,213,225,0.92)';
  ctx.lineWidth = trackW;
  ctx.stroke();

  // Dual spark orbiting dots along inner guide ring
  const innerR = r * 0.77;
  const baseA = elapsed * 0.9 - Math.PI / 2;
  const sep = pct !== null ? 0.35 + (pct / 100) * 0.5 : 0.45;
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.strokeStyle = isDarkMode ? 'rgba(148,163,184,0.14)' : 'rgba(100,116,139,0.18)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx + Math.cos(baseA) * innerR, cy + Math.sin(baseA) * innerR, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = isDarkMode ? '#fbbf24' : '#d97706';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx + Math.cos(baseA - sep) * innerR, cy + Math.sin(baseA - sep) * innerR, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = isDarkMode ? '#38bdf8' : '#0284c7';
  ctx.fill();

  const progress = pct !== null ? clamp(pct / 100, 0, 1) : clamp(warmupPct / 100, 0, 1);
  const start = -Math.PI / 2;
  const end = start + Math.PI * 2 * Math.max(0.02, progress);
  const grad = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
  if (pct === null) {
    grad.addColorStop(0, isDarkMode ? '#38bdf8' : '#0284c7');
    grad.addColorStop(1, isDarkMode ? '#64748b' : '#94a3b8');
  } else if (tierTone === 'amber') {
    grad.addColorStop(0, isDarkMode ? '#f59e0b' : '#d97706');
    grad.addColorStop(1, isDarkMode ? '#fbbf24' : '#f59e0b');
  } else if (tierTone === 'sky') {
    grad.addColorStop(0, isDarkMode ? '#0ea5e9' : '#0284c7');
    grad.addColorStop(1, isDarkMode ? '#2dd4bf' : '#0d9488');
  } else {
    grad.addColorStop(0, isDarkMode ? '#2dd4bf' : '#0d9488');
    grad.addColorStop(1, isDarkMode ? '#38bdf8' : '#0284c7');
  }

  ctx.beginPath();
  ctx.arc(cx, cy, r, start, end);
  ctx.strokeStyle = grad;
  ctx.lineWidth = trackW;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(r * 0.56)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(pct !== null ? `${pct}%` : '--', cx, cy - r * 0.09);

  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
  ctx.font = `600 ${Math.max(10, Math.round(r * 0.135))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(pct !== null ? 'RELAXED PACING' : `${Math.round(warmupPct)}% READY`, cx, cy + r * 0.28);
  ctx.restore();
}
