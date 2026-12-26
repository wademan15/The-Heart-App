const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export interface LoopIntuitiveSummary {
  loopMatchPct: number | null;
  steadyBeatPct: number | null;
  opennessPct: number | null;
  tierLabel: 'Tight Match' | 'Building' | 'Watch Shape' | 'Beat-Timing Sensor' | 'Adjust Strap' | 'Standby';
  tierTone: 'teal' | 'sky' | 'amber';
  statusLine: string;
}

export interface LoopIntuitiveInput {
  sourceMode: string;
  isFresh: boolean;
  isWarmingUp: boolean;
  warmupPct: number;
  sqiGated: boolean;
  isStale: boolean;
  isFrozen: boolean;
  consistency: number | null;
  openness: number | null;
  beats: number;
  oddCount: number;
  hasSavedTemplate: boolean;
  isDemoRefActive: boolean;
}

export function computeLoopIntuitiveSummary(input: LoopIntuitiveInput): LoopIntuitiveSummary {
  if (input.sourceMode === 'BLE_HRM' && !input.isFrozen) {
    return {
      loopMatchPct: null,
      steadyBeatPct: null,
      opennessPct: null,
      tierLabel: 'Beat-Timing Sensor',
      tierTone: 'amber',
      statusLine: 'This sensor sends beat timing only — connect a Polar H10 chest strap to draw each heartbeat loop.'
    };
  }

  if (input.isStale && !input.isFrozen) {
    return {
      loopMatchPct: null,
      steadyBeatPct: null,
      opennessPct: null,
      tierLabel: 'Adjust Strap',
      tierTone: 'amber',
      statusLine: 'Heartbeat signal paused — check chest strap contact or Bluetooth connection.'
    };
  }

  if (input.sqiGated && !input.isFrozen) {
    return {
      loopMatchPct: null,
      steadyBeatPct: null,
      opennessPct: null,
      tierLabel: 'Adjust Strap',
      tierTone: 'amber',
      statusLine: 'Loops look noisy right now — moisten the strap pads and stay still for a few seconds.'
    };
  }

  if (input.beats === 0 || (input.isWarmingUp && !input.isFrozen)) {
    return {
      loopMatchPct: null,
      steadyBeatPct: null,
      opennessPct: null,
      tierLabel: input.isFresh || input.beats > 0 ? 'Building' : 'Standby',
      tierTone: 'sky',
      statusLine: input.isFresh || input.beats > 0
        ? `Gathering your first loops (${Math.max(0, Math.min(100, Math.round(input.warmupPct)))}% ready). Sit still briefly.`
        : 'Connect a Polar H10 chest strap (or start Demo Mode) to watch each heartbeat fold into a loop.'
    };
  }

  // Strictly avoid showing a fake 100% on Beat #1 without a saved reference template
  const hasRealMatch =
    input.consistency !== null &&
    Number.isFinite(input.consistency) &&
    (input.beats >= 2 || input.hasSavedTemplate);

  const loopMatchPct = hasRealMatch ? clamp(Math.round(input.consistency as number), 0, 100) : null;
  const steadyBeatPct =
    input.beats > 0 ? clamp(Math.round(((input.beats - Math.max(0, input.oddCount)) / input.beats) * 100), 0, 100) : null;
  const opennessPct =
    input.openness !== null && Number.isFinite(input.openness)
      ? clamp(Math.round(input.openness), 0, 100)
      : null;

  if (loopMatchPct === null) {
    return {
      loopMatchPct: null,
      steadyBeatPct,
      opennessPct,
      tierLabel: 'Building',
      tierTone: 'sky',
      statusLine: 'First heartbeat captured — one more clean beat will lock in your overlap score.'
    };
  }

  if (loopMatchPct >= 88) {
    return {
      loopMatchPct,
      steadyBeatPct,
      opennessPct,
      tierLabel: 'Tight Match',
      tierTone: 'teal',
      statusLine: input.hasSavedTemplate
        ? input.isDemoRefActive
          ? 'Teal loops line up tightly against your demo reference outline.'
          : 'Teal loops line up tightly against your saved calm loop.'
        : 'Clean teal loops overlapping tightly mean steady beats and solid strap contact.'
    };
  }

  if (loopMatchPct >= 72) {
    return {
      loopMatchPct,
      steadyBeatPct,
      opennessPct,
      tierLabel: 'Building',
      tierTone: 'sky',
      statusLine: 'Loops mostly overlap — sit still and keep your breathing gentle to tighten the trace.'
    };
  }

  return {
    loopMatchPct,
    steadyBeatPct,
    opennessPct,
    tierLabel: 'Watch Shape',
    tierTone: 'amber',
    statusLine: 'Your loops shifted apart — check strap moisture, posture, and hold still briefly.'
  };
}

export function buildLoopIntuitiveCoachingLine(input: LoopIntuitiveInput): string {
  return computeLoopIntuitiveSummary(input).statusLine;
}

/**
 * 60 fps circular loop overlap match gauge.
 */
export function drawLoopOverlapDialCanvas(args: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  elapsed: number;
  loopMatchPct: number | null;
  warmupPct: number;
  isWarmingUp: boolean;
  isDarkMode: boolean;
  isFrozen: boolean;
}): void {
  const { ctx, width, height, elapsed, loopMatchPct, warmupPct, isWarmingUp, isDarkMode, isFrozen } = args;
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.5;
  const radius = Math.min(width, height) * 0.39;
  const track = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.10)';
  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const sky = isDarkMode ? '#38bdf8' : '#0284c7';
  const amber = isDarkMode ? '#fbbf24' : '#b45309';
  const ink = isDarkMode ? '#f1f5f9' : '#0f172a';
  const muted = isDarkMode ? '#94a3b8' : '#475569';

  const t = isFrozen ? 0 : elapsed;
  const frac = loopMatchPct !== null ? loopMatchPct / 100 : isWarmingUp ? clamp(warmupPct / 100, 0, 1) : 0;
  const ringColor =
    loopMatchPct === null ? sky : loopMatchPct >= 88 ? teal : loopMatchPct >= 72 ? sky : amber;

  // Gentle breathing orbit ring behind gauge
  const orbitR = radius + 11 + Math.sin(t * 1.4) * 2.2;
  ctx.strokeStyle =
    loopMatchPct !== null && loopMatchPct >= 88
      ? isDarkMode
        ? 'rgba(45,212,191,0.18)'
        : 'rgba(13,148,136,0.14)'
      : isDarkMode
        ? 'rgba(56,189,248,0.12)'
        : 'rgba(2,132,199,0.10)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, orbitR, 0, Math.PI * 2);
  ctx.stroke();

  // Base track
  ctx.lineWidth = 11;
  ctx.strokeStyle = track;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Progress arc
  if (frac > 0.01) {
    ctx.strokeStyle = ringColor;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;
  ctx.font = '700 32px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(loopMatchPct !== null ? `${loopMatchPct}%` : '--', cx, cy - 8);

  ctx.fillStyle = muted;
  ctx.font = '600 9.5px Inter, system-ui, sans-serif';
  ctx.fillText(loopMatchPct !== null ? 'LOOP MATCH' : isWarmingUp ? 'BUILDING' : 'WAITING', cx, cy + 16);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}
