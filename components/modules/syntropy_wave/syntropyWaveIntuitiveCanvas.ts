import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import type { SyntropyRegime, SyntropySignalState } from '../../../services/syntropy_waveDsp.ts';

export interface SyntropyWaveIntuitiveSummary {
  ready: boolean;
  organizedFlowPct: number | null;
  balancePositionPct: number;
  regimeBadge: string;
  tierTone: 'teal' | 'sky' | 'amber' | 'slate';
  breathLeadLabel: string;
  breathLeadSub: string;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

export function computeSyntropyWaveIntuitiveSummary(args: {
  signalState: SyntropySignalState;
  regime: SyntropyRegime;
  syn: number;
  net: number;
  porta: number;
  guzik: number;
  breathHeartDirection?: string;
  isDerivedRr: boolean;
}): SyntropyWaveIntuitiveSummary {
  const { signalState, regime, syn, net, porta, guzik, breathHeartDirection, isDerivedRr } = args;
  const ready =
    signalState.coreReady &&
    signalState.isSignalFresh &&
    !signalState.signalNoisy &&
    !isDerivedRr &&
    regime !== 'CALIBRATING' &&
    Number.isFinite(syn);

  const organizedFlowPct = ready ? clamp(Math.round(syn), 0, 100) : null;
  const balancePositionPct = ready ? clamp(Math.round((clamp(net, -100, 100) + 100) / 2), 0, 100) : 50;

  let regimeBadge = 'Warming Up';
  let tierTone: SyntropyWaveIntuitiveSummary['tierTone'] = 'slate';
  if (isDerivedRr) {
    regimeBadge = 'Beat Rate Only';
    tierTone = 'amber';
  } else if (signalState.signalNoisy && signalState.coreReady) {
    regimeBadge = 'Adjust Strap';
    tierTone = 'amber';
  } else if (ready) {
    switch (regime) {
      case 'SYNTROPIC_ATTRACTOR':
        regimeBadge = 'Sweet-Spot Flow';
        tierTone = 'teal';
        break;
      case 'BALANCED':
        regimeBadge = 'Steady Balance';
        tierTone = 'sky';
        break;
      case 'ENTROPIC_DISPERSION':
        regimeBadge = 'Scattered Drift';
        tierTone = 'amber';
        break;
      case 'RIGID_LOCK':
        regimeBadge = 'Too Rigid';
        tierTone = 'amber';
        break;
      default:
        regimeBadge = 'Warming Up';
        tierTone = 'slate';
    }
  }

  let breathLeadLabel = 'Settling Rhythm';
  let breathLeadSub = 'Listening to breath and heart balance';
  if (ready) {
    const dir = (breathHeartDirection || '').toUpperCase();
    const asym = Math.abs(porta - 50) + Math.abs(guzik - 50);
    if (dir.includes('BREATH') || dir.includes('RESP')) {
      breathLeadLabel = 'Breathing Guides Heart';
      breathLeadSub = 'Slow breathing smoothly paces your heart';
    } else if (dir.includes('HEART') || dir.includes('CARDIAC')) {
      breathLeadLabel = 'Heart Leading Smoothly';
      breathLeadSub = 'Heart shifts arrive ahead of breath';
    } else if (asym < 6) {
      breathLeadLabel = 'Even Inhale-Exhale Balance';
      breathLeadSub = 'Symmetric rise and fall between beats';
    } else {
      breathLeadLabel = 'Two-Way Balance';
      breathLeadSub = 'Active exchange between breath and heart';
    }
  }

  return {
    ready,
    organizedFlowPct,
    balancePositionPct,
    regimeBadge,
    tierTone,
    breathLeadLabel,
    breathLeadSub
  };
}

export function buildSyntropyWaveIntuitiveCoaching(args: {
  summary: SyntropyWaveIntuitiveSummary;
  signalState: SyntropySignalState;
  beatCount: number;
  coreMinBeats: number;
  isDerivedRr: boolean;
  isStill: boolean;
  pacerRunning: boolean;
}): IntuitiveLiveCoaching {
  const { summary, signalState, beatCount, coreMinBeats, isDerivedRr, isStill, pacerRunning } = args;
  if (isDerivedRr) {
    return {
      tone: 'amber',
      text: 'Your sensor sends averaged heart speed rather than individual beat gaps — connect a beat-timing chest strap for flow scoring.'
    };
  }
  if (isStill) {
    return {
      tone: 'sky',
      text: 'Wave field paused for inspection — tap Resume to continue tracking live organized flow.'
    };
  }
  if (signalState.signalNoisy && signalState.coreReady) {
    return {
      tone: 'amber',
      text: 'Extra movement or strap noise detected — sit still briefly while flow streaks and moment saving pause.'
    };
  }
  if (!signalState.effectiveConnected && beatCount === 0) {
    return {
      tone: 'neutral',
      text: 'Connect a strap or run demo mode to watch your heartbeat balance between rigid order and scattered drift.'
    };
  }
  if (!summary.ready) {
    return {
      tone: 'sky',
      text: `Gathering clean heartbeats (${Math.min(beatCount, coreMinBeats)} of ${coreMinBeats}) for your Organized Flow score.`
    };
  }
  if (summary.regimeBadge === 'Sweet-Spot Flow') {
    return {
      tone: 'teal',
      text: 'Balanced flow sits right between rigid lock and scattered drift — steady slow breathing holds the sweet spot.'
    };
  }
  if (summary.regimeBadge === 'Too Rigid') {
    return {
      tone: 'amber',
      text: 'Your rhythm looks slightly locked in place — soften your jaw and take an easy, unhurried breath.'
    };
  }
  if (pacerRunning) {
    return {
      tone: 'sky',
      text: 'Ride the 6/min Breath Guide to pull scattered waves smoothly into Sweet-Spot Flow.'
    };
  }
  return {
    tone: summary.regimeBadge === 'Scattered Drift' ? 'amber' : 'sky',
    text: 'Try the 6/min Breath Guide to balance your heartbeat between rigid lock and scattered chaos.'
  };
}

export function drawSyntropyFlowDialCanvas(
  frame: CanvasDrawContext,
  opts: {
    pct: number | null;
    warmupPct: number;
    tierTone: SyntropyWaveIntuitiveSummary['tierTone'];
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h, elapsed } = frame;
  const { pct, warmupPct, tierTone, isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(44, Math.min(w, h) * 0.4);
  const trackWidth = Math.max(9, r * 0.16);

  ctx.save();
  // Subtle counter-rotating dual arc motif
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.12, elapsed * 0.4, elapsed * 0.4 + Math.PI * 0.65);
  ctx.strokeStyle = isDarkMode ? 'rgba(56,189,248,0.22)' : 'rgba(2,132,199,0.2)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.12, -elapsed * 0.35 + Math.PI, -elapsed * 0.35 + Math.PI * 1.65);
  ctx.strokeStyle = isDarkMode ? 'rgba(45,212,191,0.22)' : 'rgba(13,148,136,0.2)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = isDarkMode ? 'rgba(51,65,85,0.45)' : 'rgba(203,213,225,0.9)';
  ctx.lineWidth = trackWidth;
  ctx.stroke();

  const progress = pct !== null ? clamp(pct / 100, 0, 1) : clamp(warmupPct / 100, 0, 1);
  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + Math.PI * 2 * Math.max(0.02, progress);

  const grad = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
  if (pct === null) {
    grad.addColorStop(0, isDarkMode ? '#38bdf8' : '#0284c7');
    grad.addColorStop(1, isDarkMode ? '#64748b' : '#94a3b8');
  } else if (tierTone === 'amber') {
    grad.addColorStop(0, isDarkMode ? '#f59e0b' : '#d97706');
    grad.addColorStop(1, isDarkMode ? '#fbbf24' : '#f59e0b');
  } else {
    grad.addColorStop(0, isDarkMode ? '#2dd4bf' : '#0d9488');
    grad.addColorStop(1, isDarkMode ? '#818cf8' : '#4f46e5');
  }

  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, endAngle);
  ctx.strokeStyle = grad;
  ctx.lineWidth = trackWidth;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(r * 0.56)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(pct !== null ? `${pct}%` : '--', cx, cy - r * 0.08);

  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
  ctx.font = `600 ${Math.max(10, Math.round(r * 0.135))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(pct !== null ? 'ORGANIZED FLOW' : `${Math.round(warmupPct)}% READY`, cx, cy + r * 0.28);
  ctx.restore();
}
