/**
 * Pure telemetry transforms & 60 fps canvas renderers for the Autonomic Compass
 * Intuitive Bento Dashboard (`Live Nervous-System Compass` + `3-Min Calm vs Drive Wave`).
 *
 * Strictly zero DOM/window side effects at import time so Node unit tests import it cleanly.
 */

import { fillWrappedCentered } from '../../../services/canvasText.ts';
import { fade, getChartColors, setChartFont } from '../../../services/chartColors.ts';
import { glide, traceMonotoneSpline } from '../../../services/superfluidSpectrum.ts';
import type { AutonomicState, AutonomicThresholds, PersonalBaseline } from '../../../hooks/usePolyvagalLogic.ts';
import {
  POLYVAGAL_DWELL_SECONDS,
  normBerntsonX,
  normBerntsonY,
  normHrX,
  normRmssdY,
  type CompassViewMode,
  type PolyvagalLinkedPacerState
} from '../../../services/polyvagalDsp.ts';
import type { BerntsonQuadrant } from '../../../types.ts';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives.ts';

export interface CalmVsDriveBalance {
  calmPct: number;
  drivePct: number;
  summaryLabel: 'Calm Leading' | 'Balanced' | 'Drive Leading';
}

export interface CompassIntuitivePhysics {
  x: number;
  y: number;
  init: boolean;
  trail: { x: number; y: number }[];
  bx: number;
  by: number;
  bInit: boolean;
  bTrail: { x: number; y: number }[];
  breathGlow: number;
}

export function createCompassIntuitivePhysics(): CompassIntuitivePhysics {
  return {
    x: 0.35,
    y: 0.4,
    init: false,
    trail: [],
    bx: 0.35,
    by: 0.35,
    bInit: false,
    bTrail: [],
    breathGlow: 0.5
  };
}

export function resetCompassIntuitivePhysics(p: CompassIntuitivePhysics): void {
  p.init = false;
  p.bInit = false;
  p.trail = [];
  p.bTrail = [];
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

/**
 * Computes a plain 0-100 Calm vs Drive balance readout from live Berntson axes or HR/RMSSD.
 */
export function computeCalmVsDriveBalance(params: {
  viewMode: CompassViewMode;
  berntsonReady: boolean;
  paraAxis?: number;
  sympAxis?: number;
  hasRawSignal: boolean;
  smoothBpm: number;
  smoothRmssd: number;
  hrSplit: number;
  rmssdSplit: number;
  isStale: boolean;
}): CalmVsDriveBalance | null {
  const {
    viewMode,
    berntsonReady,
    paraAxis,
    sympAxis,
    hasRawSignal,
    smoothBpm,
    smoothRmssd,
    hrSplit,
    rmssdSplit,
    isStale
  } = params;

  if (!hasRawSignal || isStale) return null;

  let calmScore = 0;
  let driveScore = 0;

  if (viewMode === 'BERNTSON' && berntsonReady && typeof paraAxis === 'number' && typeof sympAxis === 'number') {
    calmScore = clamp(paraAxis, 5, 95);
    driveScore = clamp(sympAxis, 5, 95);
  } else if (smoothBpm > 0 && smoothRmssd > 0) {
    const rmssdRatio = Math.log(Math.max(8, smoothRmssd)) / Math.log(Math.max(16, rmssdSplit));
    calmScore = clamp(50 * rmssdRatio, 10, 95);
    const hrRatio = smoothBpm / Math.max(45, hrSplit);
    driveScore = clamp(50 * hrRatio, 10, 95);
  } else {
    return null;
  }

  const total = calmScore + driveScore;
  if (!(total > 0)) return null;
  const calmPct = Math.round(clamp((calmScore / total) * 100, 5, 95));
  const drivePct = 100 - calmPct;
  const summaryLabel: CalmVsDriveBalance['summaryLabel'] =
    calmPct >= 56 ? 'Calm Leading' : calmPct <= 44 ? 'Drive Leading' : 'Balanced';

  return { calmPct, drivePct, summaryLabel };
}

/**
 * Generates the single plain-English top coaching line for Autonomic Compass Intuitive mode.
 */
export function buildCompassIntuitiveCoachingLine(params: {
  isDisconnected: boolean;
  signalNoisy: boolean;
  isStale: boolean;
  captureSamples: number | null;
  captureTotalSec: number;
  viewMode: CompassViewMode;
  berntsonReady: boolean;
  isWarmingUpClassic: boolean;
  warmupLeftSec: number;
  bivState: BerntsonQuadrant;
  classicState: AutonomicState;
  coactivationAlert?: boolean;
}): IntuitiveLiveCoaching {
  const {
    isDisconnected,
    signalNoisy,
    isStale,
    captureSamples,
    captureTotalSec,
    viewMode,
    berntsonReady,
    isWarmingUpClassic,
    warmupLeftSec,
    bivState,
    classicState,
    coactivationAlert
  } = params;

  if (captureSamples !== null) {
    return {
      tone: 'teal',
      text: `Learning your personal normal — sit still and breathe easily (${captureSamples} of ${captureTotalSec} seconds).`
    };
  }
  if (isDisconnected) {
    return {
      tone: 'neutral',
      text: 'Connect your chest strap (or turn on Demo mode) to map your nervous-system balance.'
    };
  }
  if (signalNoisy) {
    return {
      tone: 'amber',
      text: 'Signal noise detected — adjust your chest strap gently and pause briefly while beats settle.'
    };
  }
  if (isStale) {
    return {
      tone: 'neutral',
      text: 'Waiting for fresh heartbeats — holding your last compass position.'
    };
  }
  if (coactivationAlert) {
    return {
      tone: 'amber',
      text: 'Both energy drive and your calming brake are active together — soften your jaw and lengthen each out-breath.'
    };
  }

  if (viewMode === 'BERNTSON') {
    if (!berntsonReady || bivState === 'CALIBRATING') {
      return {
        tone: 'neutral',
        text: 'Gathering clean heartbeats to separate your calming brake from stress drive.'
      };
    }
    switch (bivState) {
      case 'RECIPROCAL_VAGAL':
        return {
          tone: 'teal',
          text: 'Calm & Restorative — your calming brake is leading while stress drive stays quiet. Keep breathing softly.'
        };
      case 'COACTIVATION':
        return {
          tone: 'teal',
          text: 'Brake & Gas Active Together — steady alertness with your calming brake still engaged. Ease your out-breath.'
        };
      case 'RECIPROCAL_SYMPATHETIC':
        return {
          tone: 'amber',
          text: 'Revved Up — stress drive is leading right now. Try slow, longer exhales around 5.5 breaths/min to settle.'
        };
      case 'COINHIBITION':
        return {
          tone: 'amber',
          text: 'Low Overall Tone — both energy and calm flexibility feel quiet. Sit tall or take even 4-in, 4-out breaths.'
        };
    }
  }

  if (isWarmingUpClassic || classicState === 'CALIBRATING') {
    return {
      tone: 'neutral',
      text: `Settling your compass (${Math.max(1, warmupLeftSec)}s left) — sit comfortably and breathe normally.`
    };
  }
  switch (classicState) {
    case 'VENTRAL':
      return {
        tone: 'teal',
        text: 'Calm & Connected — unhurried heart rate with plenty of calming flexibility in reserve.'
      };
    case 'PLAY':
      return {
        tone: 'teal',
        text: 'Energized & Steady — heart rate is lifted while your calming brake remains active and supportive.'
      };
    case 'SYMPATHETIC':
      return {
        tone: 'amber',
        text: 'Revved Up — heart rate is elevated with a lighter brake. Slow, unhurried out-breaths help bring you home.'
      };
    case 'DORSAL':
      return {
        tone: 'amber',
        text: 'Low Battery — heart rhythm is flat and low-reserve. Gentle movement or even 4-in, 4-out breaths help lift tone.'
      };
  }
}

function drawSmoothTrail(
  ctx: CanvasRenderingContext2D,
  pts: readonly { x: number; y: number }[],
  px: (nx: number) => number,
  py: (ny: number) => number,
  color: string
): void {
  const n = pts.length;
  if (n < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  for (let i = 1; i < n; i++) {
    const fade = i / n;
    ctx.globalAlpha = fade * fade * 0.58;
    ctx.lineWidth = 1.0 + fade * 2.0;
    ctx.beginPath();
    if (i > 1 && i < n - 1) {
      const p2 = pts[i - 2];
      const p1 = pts[i - 1];
      const p0 = pts[i];
      ctx.moveTo((px(p2.x) + px(p1.x)) * 0.5, (py(p2.y) + py(p1.y)) * 0.5);
      ctx.quadraticCurveTo(px(p1.x), py(p1.y), (px(p1.x) + px(p0.x)) * 0.5, (py(p1.y) + py(p0.y)) * 0.5);
    } else {
      ctx.moveTo(px(pts[i - 1].x), py(pts[i - 1].y));
      ctx.lineTo(px(pts[i].x), py(pts[i].y));
    }
    ctx.stroke();
  }
  ctx.restore();
}

export interface DrawIntuitiveCompassParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  elapsed: number;
  viewMode: CompassViewMode;
  physics: CompassIntuitivePhysics;
  linkedPacer: PolyvagalLinkedPacerState | null;
  berntsonReady: boolean;
  bivState: BerntsonQuadrant;
  bivPending: BerntsonQuadrant | null;
  bivPendingSecs: number;
  sympAxis: number;
  paraAxis: number;
  classicState: AutonomicState;
  classicPending: AutonomicState | null;
  classicPendingSecs: number;
  smoothBpm: number;
  smoothRmssd: number;
  thresholds: AutonomicThresholds;
  baseline: PersonalBaseline | null;
  hasRawSignal: boolean;
  isWarmingUpClassic: boolean;
  warmupLeftSec: number;
  isDisconnected: boolean;
  signalNoisy: boolean;
  isStale: boolean;
  isFrozen: boolean;
  isDarkMode: boolean;
}

export function drawIntuitiveCompassCanvas(p: DrawIntuitiveCompassParams): void {
  const {
    ctx,
    width,
    height,
    dt,
    elapsed,
    viewMode,
    physics,
    linkedPacer,
    berntsonReady,
    bivState,
    bivPending,
    bivPendingSecs,
    sympAxis,
    paraAxis,
    classicState,
    classicPending,
    classicPendingSecs,
    smoothBpm,
    smoothRmssd,
    thresholds,
    baseline,
    hasRawSignal,
    isWarmingUpClassic,
    warmupLeftSec,
    isDisconnected,
    signalNoisy,
    isStale,
    isFrozen,
    isDarkMode
  } = p;

  ctx.clearRect(0, 0, width, height);

  const padL = 22;
  const padR = 12;
  const padT = 12;
  const padB = 24;
  const plotW = Math.max(40, width - padL - padR);
  const plotH = Math.max(40, height - padT - padB);
  const right = padL + plotW;
  const bottom = padT + plotH;

  const px = (nx: number) => padL + clamp(nx, 0.02, 0.98) * plotW;
  const py = (ny: number) => padT + clamp(ny, 0.02, 0.98) * plotH;

  if (linkedPacer) {
    physics.breathGlow = glide(physics.breathGlow, linkedPacer.volume01, 7.5, dt);
  }

  const c = getChartColors();
  const calmCol = c.heart;
  const calmTextCol = c.heartText;
  const driveCol = c.heartSoft;
  const driveTextCol = c.heartSoftText;
  const attentionCol = c.attention;
  const attentionTextCol = c.attentionText;
  const lowToneCol = c.neutral;
  const muted = c.muted;
  const borderCol = c.gridStrong;
  const dividerCol = c.gridStrong;
  const puckRing = c.surface;

  const drawQuadrant = (
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    col: string,
    textCol: string,
    active: boolean,
    alignRight: boolean,
    top: boolean
  ) => {
    ctx.save();
    ctx.fillStyle = fade(col, active ? 0.12 : 0.05);
    ctx.fillRect(x, y, w, h);
    if (w >= 64 && h >= 24) {
      setChartFont(ctx, active ? 11 : 10, 'body', active ? 700 : 600);
      ctx.fillStyle = active ? textCol : muted;
      ctx.globalAlpha = active ? 1 : 0.78;
      ctx.textAlign = alignRight ? 'right' : 'left';
      // Beside the middle line: a strong or a faint brake puts the dot at the outer edge
      ctx.fillText(label, alignRight ? x + w - 9 : x + 9, top ? y + h - 9 : y + 16, Math.max(30, w - 18));
    }
    ctx.restore();
  };

  const drawPuck = (
    cx: number,
    cy: number,
    color: string,
    pendingRatio: number,
    pendingCol: string | null,
    dimmed: boolean
  ) => {
    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.58;

    if (linkedPacer && !isFrozen && !dimmed) {
      const breathR = 13 + physics.breathGlow * 10;
      ctx.beginPath();
      ctx.arc(cx, cy, breathR, 0, Math.PI * 2);
      ctx.strokeStyle = c.breath;
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.globalAlpha = dimmed ? 0.58 : 1;
    }

    const haloR = 12;
    ctx.beginPath();
    ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
    ctx.fillStyle = fade(color, 0.2);
    ctx.fill();

    if (pendingRatio > 0.02 && pendingCol) {
      ctx.beginPath();
      ctx.arc(cx, cy, 15, -Math.PI / 2, -Math.PI / 2 + Math.min(1, pendingRatio) * Math.PI * 2);
      ctx.strokeStyle = pendingCol;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = puckRing;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  };

  if (viewMode === 'BERNTSON') {
    const midX = padL + plotW * 0.5;
    const midY = padT + plotH * 0.5;

    drawQuadrant(padL, padT, midX - padL, midY - padT, 'Calm & Restorative', calmCol, calmTextCol, bivState === 'RECIPROCAL_VAGAL', false, true);
    drawQuadrant(midX, padT, right - midX, midY - padT, 'Brake + Gas', driveCol, driveTextCol, bivState === 'COACTIVATION', true, true);
    drawQuadrant(padL, midY, midX - padL, bottom - midY, 'Low Tone', lowToneCol, lowToneCol, bivState === 'COINHIBITION', false, false);
    drawQuadrant(midX, midY, right - midX, bottom - midY, 'Revved Up', attentionCol, attentionTextCol, bivState === 'RECIPROCAL_SYMPATHETIC', true, false);

    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = dividerCol;
    ctx.beginPath();
    ctx.moveTo(midX, padT);
    ctx.lineTo(midX, bottom);
    ctx.moveTo(padL, midY);
    ctx.lineTo(right, midY);
    ctx.stroke();
    ctx.restore();

    const qColor =
      bivState === 'RECIPROCAL_VAGAL'
        ? calmCol
        : bivState === 'COACTIVATION'
          ? driveCol
          : bivState === 'RECIPROCAL_SYMPATHETIC'
            ? attentionCol
            : bivState === 'COINHIBITION'
              ? lowToneCol
              : muted;

    const pendingCol =
      bivPending === 'RECIPROCAL_VAGAL'
        ? calmCol
        : bivPending === 'COACTIVATION'
          ? driveCol
          : bivPending === 'RECIPROCAL_SYMPATHETIC'
            ? attentionCol
            : bivPending === 'COINHIBITION'
              ? lowToneCol
              : null;

    if (berntsonReady && hasRawSignal) {
      const tx = normBerntsonX(sympAxis);
      const ty = normBerntsonY(paraAxis);
      if (!physics.bInit) {
        physics.bx = tx;
        physics.by = ty;
        physics.bInit = true;
      }
      if (!isFrozen && !signalNoisy && !isStale) {
        physics.bx = glide(physics.bx, tx, 2.2, dt);
        physics.by = glide(physics.by, ty, 2.2, dt);
        const last = physics.bTrail[physics.bTrail.length - 1];
        if (!last || Math.hypot(last.x - physics.bx, last.y - physics.by) > 0.005) {
          physics.bTrail.push({ x: physics.bx, y: physics.by });
          if (physics.bTrail.length > 90) physics.bTrail.shift();
        }
      }
      drawSmoothTrail(ctx, physics.bTrail, px, py, qColor);
      drawPuck(
        px(physics.bx),
        py(physics.by),
        qColor,
        bivPending && bivPending !== bivState ? bivPendingSecs / POLYVAGAL_DWELL_SECONDS : 0,
        pendingCol,
        signalNoisy || isStale
      );
    } else {
      physics.bInit = false;
      ctx.fillStyle = muted;
      setChartFont(ctx, 12, 'body', 500);
      ctx.textAlign = 'center';
      fillWrappedCentered(
        ctx,
        isDisconnected
          ? 'Connect your heart sensor to map stress and calm'
          : 'Settling your stress & calm compass...',
        padL + plotW * 0.5,
        padT + plotH * 0.5,
        plotW - 24
      );
    }

    ctx.fillStyle = muted;
    setChartFont(ctx, 10, 'body', 600);
    ctx.textAlign = 'center';
    ctx.fillText('More Energy / Stress Drive ->', padL + plotW * 0.5, height - 6);
    ctx.save();
    ctx.translate(12, padT + plotH * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('Stronger Calm Brake ->', 0, 0);
    ctx.restore();
    ctx.textAlign = 'left';
    return;
  }

  // CLASSIC PLAIN VIEW (Heart Rate vs Calm Reserve)
  const midX = padL + normHrX(thresholds.hrSplit) * plotW;
  const fastY = padT + normRmssdY(thresholds.rmssdSplit) * plotH;
  const slowY = padT + normRmssdY(thresholds.rmssdLow) * plotH;

  drawQuadrant(padL, padT, midX - padL, slowY - padT, 'Calm & Connected', calmCol, calmTextCol, classicState === 'VENTRAL', false, true);
  drawQuadrant(midX, padT, right - midX, fastY - padT, 'Energized & Steady', driveCol, driveTextCol, classicState === 'PLAY', true, true);
  drawQuadrant(padL, slowY, midX - padL, bottom - slowY, 'Low Battery', lowToneCol, lowToneCol, classicState === 'DORSAL', false, false);
  drawQuadrant(midX, fastY, right - midX, bottom - fastY, 'Revved Up', attentionCol, attentionTextCol, classicState === 'SYMPATHETIC', true, false);

  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, plotW, plotH);
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = dividerCol;
  ctx.beginPath();
  ctx.moveTo(midX, padT);
  ctx.lineTo(midX, bottom);
  ctx.moveTo(padL, slowY);
  ctx.lineTo(midX, slowY);
  ctx.moveTo(midX, fastY);
  ctx.lineTo(right, fastY);
  ctx.stroke();
  ctx.restore();

  if (baseline) {
    const cx = px(normHrX(baseline.bpm));
    const cy = py(normRmssdY(baseline.rmssd));
    const sdHr = Math.max(3, baseline.bpmSd);
    const sdRvLn =
      typeof baseline.lnRmssdSd === 'number' && baseline.lnRmssdSd > 0
        ? Math.max(0.1, baseline.lnRmssdSd)
        : Math.max(0.1, baseline.rmssdSd / Math.max(1, baseline.rmssd));
    const rx = Math.max(5, Math.abs(px(normHrX(baseline.bpm + sdHr)) - px(normHrX(baseline.bpm - sdHr))) * 0.5);
    const ry = Math.max(
      5,
      Math.abs(
        py(normRmssdY(baseline.rmssd * Math.exp(sdRvLn))) -
          py(normRmssdY(baseline.rmssd * Math.exp(-sdRvLn)))
      ) * 0.5
    );
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = c.neutral;
    ctx.fillStyle = fade(c.neutral, 0.06);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    setChartFont(ctx, 10, 'body', 600);
    ctx.fillStyle = c.ink;
    ctx.textAlign = 'center';
    ctx.fillText('Your Normal', cx, Math.max(padT + 12, cy - ry - 4));
    ctx.restore();
  }

  const cCol =
    classicState === 'VENTRAL'
      ? calmCol
      : classicState === 'PLAY'
        ? driveCol
        : classicState === 'SYMPATHETIC'
          ? attentionCol
          : classicState === 'DORSAL'
            ? lowToneCol
            : muted;
  const pCol =
    classicPending === 'VENTRAL'
      ? calmCol
      : classicPending === 'PLAY'
        ? driveCol
        : classicPending === 'SYMPATHETIC'
          ? attentionCol
          : classicPending === 'DORSAL'
            ? lowToneCol
            : null;

  if (hasRawSignal && smoothBpm > 0) {
    const tx = normHrX(smoothBpm);
    const ty = normRmssdY(smoothRmssd);
    if (!physics.init) {
      physics.x = tx;
      physics.y = ty;
      physics.init = true;
    }
    if (!isFrozen && !signalNoisy && !isStale) {
      physics.x = glide(physics.x, tx, 1.8, dt);
      physics.y = glide(physics.y, ty, 1.8, dt);
      if (!isWarmingUpClassic) {
        const last = physics.trail[physics.trail.length - 1];
        if (!last || Math.hypot(last.x - physics.x, last.y - physics.y) > 0.005) {
          physics.trail.push({ x: physics.x, y: physics.y });
          if (physics.trail.length > 90) physics.trail.shift();
        }
      }
    }
    drawSmoothTrail(ctx, physics.trail, px, py, cCol);
    drawPuck(
      px(physics.x),
      py(physics.y),
      cCol,
      classicPending && classicPending !== classicState ? classicPendingSecs / POLYVAGAL_DWELL_SECONDS : 0,
      pCol,
      signalNoisy || isStale || isWarmingUpClassic
    );
    if (isWarmingUpClassic) {
      ctx.fillStyle = muted;
      setChartFont(ctx, 10, 'body', 600);
      ctx.textAlign = 'right';
      ctx.fillText(`Settling (${Math.max(1, warmupLeftSec)}s)`, right - 8, padT + 14);
    }
  } else {
    physics.init = false;
    ctx.fillStyle = muted;
    setChartFont(ctx, 12, 'body', 500);
    ctx.textAlign = 'center';
    fillWrappedCentered(
      ctx,
      isDisconnected ? 'Connect your heart sensor to view your compass' : 'Waiting for your heartbeat...',
      padL + plotW * 0.5,
      padT + plotH * 0.5,
      plotW - 24
    );
  }

  ctx.fillStyle = muted;
  setChartFont(ctx, 10, 'body', 600);
  ctx.textAlign = 'center';
  ctx.fillText('Faster Heart Rate ->', padL + plotW * 0.5, height - 6);
  ctx.save();
  ctx.translate(12, padT + plotH * 0.5);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('More Calm Reserve ->', 0, 0);
  ctx.restore();
  ctx.textAlign = 'left';
}

export interface CompassWaveCache {
  n: number;
  xs: Float32Array;
  yPrimary: Float32Array;
  ySecondary: Float32Array;
  yPPlot: Float32Array;
  ySPlot: Float32Array;
  timesMs: Float64Array;
}

export function drawIntuitiveCompassWaveCanvas(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  viewMode: CompassViewMode;
  cache: CompassWaveCache;
  isDarkMode: boolean;
}): void {
  const { ctx, width, height, viewMode, cache } = params;
  ctx.clearRect(0, 0, width, height);

  const c = getChartColors();
  const padL = 12;
  const padR = 12;
  const padT = 20;
  const padB = 18;
  const plotW = Math.max(40, width - padL - padR);
  const plotH = Math.max(40, height - padT - padB);

  ctx.strokeStyle = c.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, padT + plotH * 0.5);
  ctx.lineTo(padL + plotW, padT + plotH * 0.5);
  ctx.stroke();

  const n = cache.n;
  if (n < 2) {
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 12, 'body', 500);
    ctx.textAlign = 'center';
    ctx.fillText('Collecting beats for your 3-minute wave...', width * 0.5, height * 0.5);
    ctx.textAlign = 'left';
    return;
  }

  const xs = cache.xs;
  const yP = cache.yPPlot;
  const yS = cache.ySPlot;
  for (let i = 0; i < n; i++) {
    xs[i] = padL + (i / (n - 1)) * plotW;
    yP[i] = padT + (1 - cache.yPrimary[i]) * plotH;
    yS[i] = padT + (1 - cache.ySecondary[i]) * plotH;
  }

  const areaGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  areaGrad.addColorStop(0, fade(c.heart, c.isDark ? 0.18 : 0.14));
  areaGrad.addColorStop(1, fade(c.heart, 0));
  ctx.beginPath();
  ctx.moveTo(xs[0], padT + plotH);
  traceMonotoneSpline(ctx, xs, yP, n, true);
  ctx.lineTo(xs[n - 1], padT + plotH);
  ctx.closePath();
  ctx.fillStyle = areaGrad;
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = c.heartSoft;
  ctx.lineWidth = 1.8;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  traceMonotoneSpline(ctx, xs, yS, n);
  ctx.stroke();

  ctx.strokeStyle = c.heart;
  ctx.lineWidth = 2.4;
  ctx.globalAlpha = 0.98;
  ctx.beginPath();
  traceMonotoneSpline(ctx, xs, yP, n);
  ctx.stroke();
  ctx.restore();

  setChartFont(ctx, 10, 'body', 600);
  ctx.textAlign = 'left';
  ctx.fillStyle = c.heartText;
  ctx.fillText(viewMode === 'BERNTSON' ? 'Calming Brake' : 'Calm Reserve', padL, 12);
  ctx.textAlign = 'right';
  ctx.fillStyle = c.heartSoftText;
  ctx.fillText(viewMode === 'BERNTSON' ? 'Energy / Stress Drive' : 'Heart Speed', width - padR, 12);

  ctx.fillStyle = c.muted;
  setChartFont(ctx, 10, 'number', 500);
  ctx.textAlign = 'left';
  ctx.fillText('-3m', padL, height - 4);
  setChartFont(ctx, 10, 'body', 500);
  ctx.textAlign = 'right';
  ctx.fillText('Now', width - padR, height - 4);
  ctx.textAlign = 'left';
}
