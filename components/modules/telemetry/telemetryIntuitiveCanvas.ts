/**
 * Pure scoring, plain-language coaching, and LM-007 2-line ring-dial renderer
 * for the Intuitive Bento view of Strap & Signal Quality (`telemetry`).
 *
 * Strictly zero DOM/React dependencies so unit tests run directly under Node.
 */

export type TelemetryStageView = 'wave60s' | 'check30s';
export type TelemetryCoachingTone = 'teal' | 'sky' | 'amber' | 'rose' | 'slate' | 'neutral';

export interface TelemetryLiveCoaching {
  text: string;
  tone: TelemetryCoachingTone;
}

export interface TelemetrySummaryInput {
  hasStream: boolean;
  isRealHardware: boolean;
  sourceKind: 'POLAR_PMD' | 'BLE_HRM' | 'OPTICAL_PPG' | 'SIMULATOR' | 'STANDBY';
  deviceName: string;
  batteryPctMeasured: number | null;
  ecgHzMeasured: number | null;
  accHzMeasured: number | null;
  ecgHzNominalSim: number | null;
  isWarmingUp: boolean;
  warmupPct: number;
  isStale: boolean;
  sqi: number | null;
  effectiveArtifactPct: number;
  goodSharePct: number | null;
  contactPoor: boolean;
  signalGated: boolean;
  contact: 'good' | 'poor' | 'unsupported' | 'unknown';
  bpm: number;
  beatCount: number;
  hasWebBluetooth: boolean;
}

export interface TelemetryIntuitiveSummary {
  clarityPct: number | null;
  cleanBeatsPct: number;
  stabilityPct: number;
  tierLabel: string;
  tierTone: TelemetryCoachingTone;
  dialCaption: string;
  contactDisplay: string;
  contactSub: string;
  flowDisplay: string;
  flowSub: string;
}

export interface TelemetryCoachingInput {
  hasStream: boolean;
  isRealHardware: boolean;
  sourceKind: 'POLAR_PMD' | 'BLE_HRM' | 'OPTICAL_PPG' | 'SIMULATOR' | 'STANDBY';
  deviceName: string;
  isWarmingUp: boolean;
  warmupBeats: number;
  warmupTargetBeats: number;
  isStale: boolean;
  contactPoor: boolean;
  signalGated: boolean;
  sqi: number | null;
  effectiveArtifactPct: number;
  checkState: 'idle' | 'running' | 'done';
  checkElapsedSec: number;
  checkTotalSec: number;
  checkPass: boolean | null;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function computeTelemetryIntuitiveSummary(
  input: TelemetrySummaryInput
): TelemetryIntuitiveSummary {
  const cleanBeatsPct =
    input.hasStream && !input.isWarmingUp
      ? clamp(Math.round(100 - input.effectiveArtifactPct), 0, 100)
      : 0;

  const stabilityPct =
    input.goodSharePct !== null && Number.isFinite(input.goodSharePct)
      ? clamp(Math.round(input.goodSharePct), 0, 100)
      : input.sqi !== null && input.hasStream && !input.isWarmingUp
        ? clamp(Math.round(input.sqi), 0, 100)
        : 0;

  const clarityPct =
    !input.hasStream || input.isStale
      ? null
      : input.isWarmingUp
        ? clamp(Math.round(input.warmupPct), 0, 99)
        : input.sqi !== null && Number.isFinite(input.sqi)
          ? clamp(Math.round(0.60 * input.sqi + 0.25 * cleanBeatsPct + 0.15 * stabilityPct), 0, 100)
          : null;

  let tierLabel = 'No Strap';
  let tierTone: TelemetryCoachingTone = 'slate';
  if (input.hasStream) {
    if (input.isStale) {
      tierLabel = 'Signal Paused';
      tierTone = 'amber';
    } else if (input.isWarmingUp) {
      tierLabel = 'Warming Up';
      tierTone = 'amber';
    } else if (input.sourceKind === 'SIMULATOR') {
      tierLabel = 'Demo Signal';
      tierTone = 'slate';
    } else if (input.contactPoor) {
      tierLabel = 'Check Contact';
      tierTone = 'rose';
    } else if (input.signalGated) {
      tierLabel = 'Needs Strap Check';
      tierTone = 'amber';
    } else if (input.sourceKind === 'OPTICAL_PPG') {
      tierLabel = 'Camera Pulse';
      tierTone = 'amber';
    } else if ((clarityPct ?? 0) >= 85) {
      tierLabel = 'Crystal Clear';
      tierTone = 'teal';
    } else if ((clarityPct ?? 0) >= 70) {
      tierLabel = 'Steady Signal';
      tierTone = 'sky';
    } else {
      tierLabel = 'Needs Strap Check';
      tierTone = 'amber';
    }
  }

  let dialCaption = 'STRAP CHECK';
  if (input.hasStream && !input.isStale && clarityPct !== null) {
    if (input.isWarmingUp) dialCaption = 'WARMING UP';
    else if (input.sourceKind === 'SIMULATOR') dialCaption = 'DEMO SIGNAL';
    else if (input.sourceKind === 'OPTICAL_PPG') dialCaption = 'CAMERA PULSE';
    else dialCaption = 'SIGNAL CLARITY';
  }

  let contactDisplay = 'Waiting';
  let contactSub = input.hasWebBluetooth
    ? 'Connect your Polar H10 strap in the top bar'
    : 'Web Bluetooth unavailable in this browser';

  if (input.isRealHardware) {
    contactDisplay =
      input.contact === 'good'
        ? 'Good Contact'
        : input.contact === 'poor'
          ? 'Adjust Strap'
          : 'Strap Linked';
    const battText =
      input.batteryPctMeasured !== null
        ? `Battery ${input.batteryPctMeasured}%`
        : 'Battery not reported';
    contactSub = `${input.deviceName} · ${battText}`;
  } else if (input.sourceKind === 'SIMULATOR') {
    contactDisplay = 'Demo Heart';
    contactSub = 'Simulated signal · Connect Polar H10 for strap check';
  } else if (input.sourceKind === 'OPTICAL_PPG') {
    contactDisplay = 'Camera Pulse';
    contactSub = 'Phone camera estimate · Chest strap recommended';
  }

  let flowDisplay = '--';
  let flowSub = 'No incoming heartbeats yet';

  if (input.isRealHardware && (input.ecgHzMeasured !== null || input.accHzMeasured !== null)) {
    flowDisplay = `${input.ecgHzMeasured ?? '--'} & ${input.accHzMeasured ?? '--'}/sec`;
    flowSub = `Heart & chest-motion streams active · ${input.beatCount} beats (60s)`;
  } else if (input.isRealHardware) {
    flowDisplay = `${input.bpm > 0 ? `${Math.round(input.bpm)} bpm` : `${input.beatCount} beats`} stream`;
    flowSub = `Heartbeat timing active · ${input.beatCount} beats in last 60s`;
  } else if (input.sourceKind === 'SIMULATOR') {
    flowDisplay = `Demo ${input.ecgHzNominalSim ?? 130}/sec`;
    flowSub = `Synthetic heart & motion streams · ${input.beatCount} demo beats`;
  } else if (input.sourceKind === 'OPTICAL_PPG') {
    flowDisplay = `${input.beatCount} pulse beats`;
    flowSub = 'Camera pulse window active';
  }

  return {
    clarityPct,
    cleanBeatsPct,
    stabilityPct,
    tierLabel,
    tierTone,
    dialCaption,
    contactDisplay,
    contactSub,
    flowDisplay,
    flowSub
  };
}

export function buildTelemetryIntuitiveCoaching(
  input: TelemetryCoachingInput
): TelemetryLiveCoaching {
  if (input.checkState === 'running') {
    const remaining = Math.max(0, input.checkTotalSec - input.checkElapsedSec);
    return {
      text: `Checking your live chest strap -- sit still and breathe easily (${remaining}s left).`,
      tone: 'sky'
    };
  }
  if (input.checkState === 'done' && input.checkPass === true) {
    return {
      text: '30-second check passed. Your chest strap is clean and ready for practice.',
      tone: 'teal'
    };
  }
  if (input.checkState === 'done' && input.checkPass === false) {
    return {
      text: '30-second check needs a quick tweak. Review the checklist card and run again.',
      tone: 'amber'
    };
  }
  if (!input.hasStream) {
    return {
      text: 'No strap is streaming yet. Connect your chest strap in the top bar or start Demo mode.',
      tone: 'slate'
    };
  }
  if (input.isWarmingUp) {
    return {
      text: `Collecting your first ${input.warmupTargetBeats} heartbeats (${input.warmupBeats}/${input.warmupTargetBeats}) before grading clarity.`,
      tone: 'sky'
    };
  }
  if (input.isStale) {
    return {
      text: 'No new heartbeats have arrived for several seconds. Keep the strap awake and close by.',
      tone: 'amber'
    };
  }
  if (input.sourceKind === 'SIMULATOR') {
    return {
      text: `Demo heart is streaming cleanly (${Math.round(input.sqi ?? 0)}% clarity). Connect your real Polar H10 to run the 30-second strap check.`,
      tone: 'slate'
    };
  }
  if (input.contactPoor) {
    return {
      text: 'The strap lost firm skin contact. Moisten the sensor pads and snug it just below your chest.',
      tone: 'rose'
    };
  }
  if (input.signalGated) {
    return {
      text: `Glitches are elevated (${input.effectiveArtifactPct.toFixed(1)}%). Sit still briefly and adjust the strap so steady beats return.`,
      tone: 'amber'
    };
  }
  if (input.sourceKind === 'OPTICAL_PPG') {
    return {
      text: 'Camera pulse estimate is active. For highest timing clarity, pair a chest strap.',
      tone: 'amber'
    };
  }
  if (input.sqi !== null && input.sqi >= 80) {
    return {
      text: `Your ${input.deviceName} strap is reading cleanly (${Math.round(input.sqi)}% clarity), so every instrument is receiving steady heartbeats.`,
      tone: 'teal'
    };
  }
  return {
    text: `Signal clarity dipped to ${input.sqi !== null ? Math.round(input.sqi) : '--'}%. Wet the strap pads, tighten gently, and sit still for a moment.`,
    tone: 'amber'
  };
}

export interface TelemetryDialDrawOptions {
  pct: number | null;
  caption: string;
  tierTone: TelemetryCoachingTone;
  active: boolean;
  isDarkMode: boolean;
  phaseSec: number;
}

export function drawTelemetryDialCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: TelemetryDialDrawOptions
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
      : opts.tierTone === 'sky'
        ? opts.isDarkMode ? '#38bdf8' : '#0284c7'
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
          : opts.tierTone === 'sky'
            ? `rgba(56, 189, 248, ${(0.08 + pulse * 0.09).toFixed(3)})`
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
