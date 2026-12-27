import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import type { VascularGateResult } from '../../../services/vascularDsp.ts';
import { msSinceBeat } from '../../../services/beatGlow.ts';

const BASELINE_WARMUP_BEATS_LOCAL = 8;
const CAL_STALE_HOURS_LOCAL = 4;

export interface VascularIntuitiveSummary {
  ready: boolean;
  vesselEasePct: number | null;
  clarityPct: number;
  warmupPct: number;
  tierLabel: string;
  tierTone: 'teal' | 'sky' | 'amber' | 'slate';
  shiftValue: string;
  shiftSub: string;
  tile2Title: string;
  tile2Value: string;
  tile2Sub: string;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

export function computeVascularIntuitiveSummary(args: {
  gate: VascularGateResult;
  sqi: number;
  perfusion: number;
  primaryTransitMs: number;
  primaryDeltaMs: number | null;
  pwv: number;
  sys: number;
  dia: number;
  isCameraActive?: boolean;
  hasStrap?: boolean;
  isSimulating?: boolean;
}): VascularIntuitiveSummary {
  const {
    gate,
    sqi,
    perfusion,
    primaryTransitMs,
    primaryDeltaMs,
    pwv,
    sys,
    dia,
    isCameraActive = false,
    hasStrap,
    isSimulating = false
  } = args;
  const cameraOnlyNoStrap = Boolean(!isSimulating && isCameraActive && hasStrap === false);
  const neitherSensor = Boolean(!isSimulating && !isCameraActive && hasStrap === false);
  const strapOnlyNoCamera = Boolean(!isSimulating && !isCameraActive && hasStrap === true);
  const ready = gate.signalOk && !cameraOnlyNoStrap && (gate.baselineReady || gate.isCalibrated);

  const rawEase = !ready
    ? 0
    : gate.isCalibrated && pwv > 0
      ? ((10.5 - pwv) / 5.5) * 100
      : primaryDeltaMs !== null
        ? 62 + primaryDeltaMs * 2.0
        : 0;
  const clarityAdj = ready ? clamp((sqi - 75) * 0.2, -10, 8) : 0;
  const vesselEasePct = ready ? clamp(Math.round(rawEase + clarityAdj), 0, 100) : null;

  const clarityPct = gate.isIdle && sqi <= 0 ? 0 : clamp(Math.round(sqi), 0, 100);
  const warmupPct = ready ? 100 : clamp(Math.round(gate.warmupPct), 0, 99);

  let tierLabel = 'Warming Up';
  let tierTone: VascularIntuitiveSummary['tierTone'] = 'slate';
  if (vesselEasePct !== null) {
    if (vesselEasePct >= 70) {
      tierLabel = 'Relaxed & Open';
      tierTone = 'teal';
    } else if (vesselEasePct >= 45) {
      tierLabel = 'Steady Flow';
      tierTone = 'sky';
    } else {
      tierLabel = 'Tense / Faster';
      tierTone = 'amber';
    }
  } else if (gate.thermalCooling) {
    tierLabel = 'Cooling Flash';
    tierTone = 'amber';
  } else if (cameraOnlyNoStrap) {
    tierLabel = 'Needs Strap';
    tierTone = 'amber';
  } else if (gate.stage === 'NOISY' && gate.warmupBeats >= BASELINE_WARMUP_BEATS_LOCAL) {
    tierLabel = 'Hold Still';
    tierTone = 'amber';
  } else if (gate.stage === 'STANDBY') {
    tierLabel = 'Ready';
    tierTone = 'slate';
  }

  let shiftValue = '--';
  let shiftSub = gate.stage === 'WARMUP'
    ? `Gathering starting beats (${gate.warmupBeats} of ${BASELINE_WARMUP_BEATS_LOCAL})`
    : cameraOnlyNoStrap
      ? 'Camera on. Connect chest strap to time pulse travel'
      : neitherSensor
        ? 'Connect chest strap and tap Use Fingertip Camera'
        : strapOnlyNoCamera
          ? 'Strap live. Tap Use Fingertip Camera to measure'
          : isCameraActive
            ? 'Cover rear lens and flash lightly to start timing'
            : 'Tap Use Fingertip Camera to measure live pulse travel';
  if (ready && primaryDeltaMs !== null && Number.isFinite(primaryDeltaMs)) {
    shiftValue = `${primaryDeltaMs >= 0 ? '+' : ''}${primaryDeltaMs.toFixed(1)} ms`;
    const toneHint =
      primaryDeltaMs >= 3
        ? 'Slower wave - more relaxed'
        : primaryDeltaMs <= -3
          ? 'Faster wave - slightly tense'
          : 'Steady near start';
    shiftSub = primaryTransitMs > 0 ? `${toneHint} · ${Math.round(primaryTransitMs)} ms arrival` : toneHint;
  } else if (ready && primaryTransitMs > 0) {
    shiftValue = `${Math.round(primaryTransitMs)} ms`;
    shiftSub = 'Live arrival timing';
  }

  // Strictly suppress mmHg unless cuff-matched and valid inside the 4h session window
  const showCuff = gate.canShowMmHg && sys > 0 && dia > 0;
  const tile2Title = showCuff ? 'CUFF-MATCHED ESTIMATE' : 'FINGERTIP PULSE STRENGTH';
  const tile2Value = showCuff
    ? `${Math.round(sys)}/${Math.round(dia)} mmHg`
    : perfusion > 0 && !gate.isIdle
      ? `${perfusion.toFixed(1)}% warmth`
      : '--';
  const tile2Sub = showCuff
    ? `Valid ${Math.max(0, Math.ceil(CAL_STALE_HOURS_LOCAL - gate.anchorAgeHours))}h left`
    : 'Tap Match to Cuff for blood pressure';

  return {
    ready,
    vesselEasePct,
    clarityPct,
    warmupPct,
    tierLabel,
    tierTone,
    shiftValue,
    shiftSub,
    tile2Title,
    tile2Value,
    tile2Sub
  };
}

export function buildVascularIntuitiveCoaching(args: {
  gate: VascularGateResult;
  primaryDeltaMs: number | null;
  summary: VascularIntuitiveSummary;
  isFrozen: boolean;
  pacerRunning: boolean;
  isCameraActive: boolean;
  hasStrap?: boolean;
  isSimulating?: boolean;
}): IntuitiveLiveCoaching {
  const {
    gate,
    primaryDeltaMs,
    summary,
    isFrozen,
    pacerRunning,
    isCameraActive,
    hasStrap,
    isSimulating = false
  } = args;

  if (gate.thermalCooling) {
    return {
      tone: 'amber',
      text: 'Camera flash is cooling down after 45 seconds. Rest your finger briefly.'
    };
  }
  if (isFrozen) {
    return {
      tone: 'sky',
      text: 'View paused for inspection. Tap Resume to continue tracking your fingertip pulse wave.'
    };
  }
  if (!isSimulating && isCameraActive && hasStrap === false) {
    return {
      tone: 'amber',
      text: 'Camera is on. Connect your chest strap too so we can time each pulse from your heart to your fingertip.'
    };
  }
  if (gate.stage === 'STANDBY') {
    if (!isSimulating && hasStrap === false) {
      return {
        tone: 'neutral',
        text: 'Connect a chest strap and tap Use Fingertip Camera to measure pulse travel.'
      };
    }
    if (!isSimulating && hasStrap === true) {
      return {
        tone: 'sky',
        text: 'Chest strap is live. Tap Use Fingertip Camera and rest one fingertip lightly over the rear lens and flash.'
      };
    }
    return {
      tone: 'neutral',
      text: 'Tap Use Fingertip Camera and rest one fingertip lightly over the rear lens and flash.'
    };
  }
  if (gate.stage === 'ACQUIRING') {
    return {
      tone: 'sky',
      text: isCameraActive
        ? 'Cover the rear camera and flash lightly without pressing hard so your pulse wave stays tall.'
        : 'Waiting for a clear fingertip pulse wave to begin tracking.'
    };
  }
  if (gate.stage === 'STALE') {
    return {
      tone: 'amber',
      text: 'Pulse wave paused briefly. Check your fingertip contact to continue.'
    };
  }
  if (gate.stage === 'WARMUP') {
    return {
      tone: 'sky',
      text: `Settling your starting pulse (${gate.warmupBeats} of ${BASELINE_WARMUP_BEATS_LOCAL} clean beats). Hold still and breathe gently.`
    };
  }
  if (gate.stage === 'NOISY') {
    return {
      tone: 'amber',
      text: 'Hold your fingertip softly and still until the pulse wave clears up.'
    };
  }
  if (primaryDeltaMs !== null && primaryDeltaMs >= 3) {
    return {
      tone: 'teal',
      text: `Slower pulse travel (+${primaryDeltaMs.toFixed(1)} ms) means your blood vessels are relaxing and widening.`
    };
  }
  if (primaryDeltaMs !== null && primaryDeltaMs <= -3) {
    return {
      tone: 'amber',
      text: `Pulse is traveling slightly faster (${primaryDeltaMs.toFixed(1)} ms) — try slow 6/min exhales to soften tension.`
    };
  }
  if (pacerRunning) {
    return {
      tone: 'sky',
      text: 'Unhurried 6/min breathing encourages softer vessels and a gently slower pulse arrival.'
    };
  }
  return {
    tone: (summary.vesselEasePct ?? 0) >= 70 ? 'teal' : 'sky',
    text: 'Pulse travel is steady near your starting baseline — gentle out-breaths help vessels soften.'
  };
}

export function drawVascularEaseDialCanvas(
  frame: CanvasDrawContext,
  opts: {
    pct: number | null;
    warmupPct: number;
    tierTone: VascularIntuitiveSummary['tierTone'];
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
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

  // One ripple spreads out per heartbeat, as the pulse wave does
  const rip = clamp(msSinceBeat() / 900, 0, 1);
  ctx.beginPath();
  ctx.arc(cx, cy, r * (0.58 + rip * 0.24), 0, Math.PI * 2);
  ctx.strokeStyle = isDarkMode
    ? `rgba(45,212,191,${((1 - rip) * 0.28).toFixed(3)})`
    : `rgba(13,148,136,${((1 - rip) * 0.22).toFixed(3)})`;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const progress = pct !== null ? clamp(pct / 100, 0, 1) : clamp(warmupPct / 100, 0, 1);
  const start = -Math.PI / 2;
  const end = start + Math.PI * 2 * Math.max(0.02, progress);
  const grad = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
  if (pct === null) {
    grad.addColorStop(0, isDarkMode ? '#38bdf8' : '#0284c7');
    grad.addColorStop(1, isDarkMode ? '#64748b' : '#94a3b8');
  } else if (tierTone === 'amber') {
    grad.addColorStop(0, isDarkMode ? '#f59e0b' : '#d97706');
    grad.addColorStop(1, isDarkMode ? '#fb7185' : '#e11d48');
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
  ctx.fillText(pct !== null ? 'VESSEL EASE' : `${Math.round(warmupPct)}% READY`, cx, cy + r * 0.28);
  ctx.restore();
}
