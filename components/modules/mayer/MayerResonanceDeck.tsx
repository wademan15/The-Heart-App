import React, { useCallback, useMemo, useRef } from 'react';
import { CanvasStage, CanvasDrawContext } from '../../shared/CanvasStage';
import { detrend, rrToInstantHr } from '../../../services/mayerDsp';

export interface MayerDeckHistoryPoint {
  t: number;
  locked: boolean;
  score: number;
  peakHz: number;
  swingBpm: number;
  breathBpm: number;
  phaseDeg: number | null;
}

export interface MayerResonanceDeckProps {
  power: number;
  peakHz: number;
  isPeakInBand: boolean;
  lock: number;
  locked: boolean;
  q: number;
  swing: number;
  bestSwingBpm: number;
  breathBpm: number;
  breathSource: 'PACER' | 'FINDER' | 'TRAINER' | null;
  phaseDeg: number | null;
  bandBounds: [number, number];
  targetHz: number;
  welchSegments: number;
  isWarmingUp: boolean;
  warmupLeftSec: number;
  hasData: boolean;
  plain: boolean;
  isDarkMode: boolean;
  isMinimized: boolean;
  isPowered: boolean;
  waveRef: React.RefObject<number[]>;
  waveTimeRef: React.RefObject<number>;
  breathBufRef: React.RefObject<{ t: number; v: number }[]>;
  historyRef: React.RefObject<MayerDeckHistoryPoint[]>;
}

const FS = 4;
const FREQ_MIN = 0.04;
const FREQ_MAX = 0.22;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const logPowerNorm = (power: number): number => {
  if (!(power > 1)) return 0;
  // Physiological Mayer LF power spans ~30 ms² (low) to ~60,000 ms² (very deep)
  return clamp((Math.log10(power) - 1.5) / 3.3, 0, 1);
};

export const MayerResonanceDeck: React.FC<MayerResonanceDeckProps> = ({
  power,
  peakHz,
  isPeakInBand,
  lock,
  locked,
  q,
  swing,
  bestSwingBpm,
  breathBpm,
  breathSource,
  phaseDeg,
  bandBounds,
  targetHz,
  welchSegments,
  isWarmingUp,
  warmupLeftSec,
  hasData,
  plain,
  isDarkMode,
  isMinimized,
  isPowered,
  waveRef,
  waveTimeRef,
  breathBufRef,
  historyRef
}) => {
  // Keep latest live props in a ref so 30–60 fps canvases animate smoothly without re-binding draw callbacks
  const liveRef = useRef({
    power,
    peakHz,
    isPeakInBand,
    lock,
    locked,
    q,
    swing,
    bestSwingBpm,
    breathBpm,
    breathSource,
    phaseDeg,
    bandBounds,
    targetHz,
    isWarmingUp,
    hasData,
    plain
  });
  liveRef.current = {
    power,
    peakHz,
    isPeakInBand,
    lock,
    locked,
    q,
    swing,
    bestSwingBpm,
    breathBpm,
    breathSource,
    phaseDeg,
    bandBounds,
    targetHz,
    isWarmingUp,
    hasData,
    plain
  };

  // Smooth spring-glided visual values for zero-jitter dials
  const animRef = useRef({
    lock: lock,
    peakHz: peakHz || targetHz,
    breathHz: breathBpm > 0 ? breathBpm / 60 : 0,
    phaseRad: phaseDeg !== null ? (phaseDeg * Math.PI) / 180 : 0,
    swing: swing,
    powerNorm: logPowerNorm(power),
    q: q,
    pulsePhase: 0
  });

  const tunerHoverRef = useRef<number | null>(null);
  const sparkHoverRef = useRef<number | null>(null);

  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            grid: 'rgba(148,163,184,0.14)',
            gridStrong: 'rgba(148,163,184,0.28)',
            text: '#94a3b8',
            textStrong: '#e2e8f0',
            lock: '#10b981',
            lockSoft: 'rgba(16,185,129,0.16)',
            wave: '#38bdf8',
            waveSoft: 'rgba(56,189,248,0.18)',
            amber: '#fbbf24',
            amberSoft: 'rgba(251,191,36,0.16)',
            violet: '#a78bfa',
            violetSoft: 'rgba(167,139,250,0.20)',
            track: 'rgba(30,41,59,0.9)',
            probeBg: 'rgba(15,23,42,0.94)',
            probeBorder: 'rgba(148,163,184,0.35)'
          }
        : {
            grid: 'rgba(15,23,42,0.10)',
            gridStrong: 'rgba(15,23,42,0.24)',
            text: '#64748b',
            textStrong: '#0f172a',
            lock: '#059669',
            lockSoft: 'rgba(5,150,105,0.13)',
            wave: '#0284c7',
            waveSoft: 'rgba(2,132,199,0.14)',
            amber: '#d97706',
            amberSoft: 'rgba(217,119,6,0.13)',
            violet: '#7c3aed',
            violetSoft: 'rgba(124,58,237,0.15)',
            track: 'rgba(226,232,240,0.9)',
            probeBg: 'rgba(255,255,255,0.96)',
            probeBorder: 'rgba(15,23,42,0.2)'
          },
    [isDarkMode]
  );

  // =========================================================================
  // BAY 1: Polar Phase-Lock & Coupled Lissajous Scope
  // Visualizes Lock Score %, Q sharpness, Mayer Band Power, and HR↔Breath Phase
  // =========================================================================
  const drawPolarScope = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const st = liveRef.current;
      const a = animRef.current;
      const alpha = 1 - Math.exp(-Math.min(0.1, dt) * 6.5);

      a.lock = lerp(a.lock, st.lock, alpha);
      a.q = lerp(a.q, st.q, alpha);
      a.powerNorm = lerp(a.powerNorm, logPowerNorm(st.power), alpha);
      a.pulsePhase = (a.pulsePhase + dt * (st.peakHz > 0.03 ? st.peakHz : 0.1) * Math.PI * 2) % (Math.PI * 2);

      if (st.phaseDeg !== null) {
        const targetRad = (st.phaseDeg * Math.PI) / 180;
        let diff = targetRad - a.phaseRad;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        a.phaseRad += diff * alpha;
      }

      const cx = width / 2;
      const cy = height / 2 + 2;
      const rOuter = Math.min(width, height) / 2 - 18;
      const rInner = rOuter - 12;

      // 1. Target in-phase resonance wedge at top (-30° to +30° around 12 o'clock)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, rInner, -Math.PI / 2 - Math.PI / 6, -Math.PI / 2 + Math.PI / 6);
      ctx.closePath();
      ctx.fillStyle = st.locked ? pal.lockSoft : pal.amberSoft;
      ctx.fill();
      ctx.restore();

      // 2. Concentric reticle rings & cardinal crosshairs
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      [0.36, 0.68, 1.0].forEach(frac => {
        ctx.beginPath();
        ctx.arc(cx, cy, rInner * frac, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.beginPath();
      ctx.moveTo(cx - rInner, cy);
      ctx.lineTo(cx + rInner, cy);
      ctx.moveTo(cx, cy - rInner);
      ctx.lineTo(cx, cy + rInner);
      ctx.stroke();

      // Cardinal phase labels
      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = st.locked ? pal.lock : pal.text;
      ctx.textAlign = 'center';
      ctx.fillText('0°', cx, cy - rOuter - 5);
      ctx.fillStyle = pal.text;
      ctx.fillText('180°', cx, cy + rOuter + 12);
      ctx.textAlign = 'left';
      ctx.fillText('+90°', cx + rOuter + 4, cy + 3);
      ctx.textAlign = 'right';
      ctx.fillText('-90°', cx - rOuter - 4, cy + 3);

      // 3. Outer Lock Score Gauge Ring (starts at top, clockwise 0..100%)
      ctx.strokeStyle = pal.track;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
      ctx.stroke();

      const lockFrac = clamp(a.lock / 100, 0, 1);
      if (lockFrac > 0.005) {
        ctx.strokeStyle = st.locked ? pal.lock : a.lock >= 45 ? pal.amber : pal.wave;
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, -Math.PI / 2, -Math.PI / 2 + lockFrac * Math.PI * 2);
        ctx.stroke();
        ctx.lineCap = 'butt';
      }

      // Tick mark at 60% lock threshold on outer ring
      const thAngle = -Math.PI / 2 + 0.6 * Math.PI * 2;
      ctx.strokeStyle = pal.textStrong;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(thAngle) * (rOuter - 4), cy + Math.sin(thAngle) * (rOuter - 4));
      ctx.lineTo(cx + Math.cos(thAngle) * (rOuter + 4), cy + Math.sin(thAngle) * (rOuter + 4));
      ctx.stroke();

      // 4. Live Lissajous / Phase-Space Orbit inside the reticle
      // Uses Breath vs HR when pacer is active, or HR(t) vs HR(t - T/4) quadrature orbit in Free Observe!
      const rawRr = waveRef.current?.slice(-28 * FS) ?? [];
      if (rawRr.length >= 24) {
        const hr = detrend(rrToInstantHr(rawRr));
        let maxHr = 2;
        for (let i = 0; i < hr.length; i++) maxHr = Math.max(maxHr, Math.abs(hr[i]));

        const breathBuf = breathBufRef.current ?? [];
        const tEnd = waveTimeRef.current ?? 0;
        const useBreathAxis = st.breathSource !== null && breathBuf.length >= 12 && tEnd > 0;
        const cycleSamples = clamp(Math.round((1 / Math.max(0.05, st.peakHz || st.targetHz || 0.1)) * FS), 16, 72);
        const quadLag = Math.max(4, Math.round(cycleSamples / 4));

        const pts: { x: number; y: number }[] = [];
        let bi = 0;
        const startIdx = useBreathAxis ? Math.max(0, hr.length - 88) : Math.max(quadLag, hr.length - 88);
        for (let i = startIdx; i < hr.length; i++) {
          const yNorm = clamp(hr[i] / (maxHr * 1.15), -1, 1);
          let xNorm = 0;
          if (useBreathAxis) {
            const ti = tEnd - (hr.length - 1 - i) * (1000 / FS);
            if (ti < breathBuf[0].t || ti > breathBuf[breathBuf.length - 1].t) continue;
            while (bi < breathBuf.length - 2 && breathBuf[bi + 1].t < ti) bi++;
            const b0 = breathBuf[bi];
            const b1 = breathBuf[Math.min(bi + 1, breathBuf.length - 1)];
            const frac = b1.t > b0.t ? clamp((ti - b0.t) / (b1.t - b0.t), 0, 1) : 0;
            xNorm = (b0.v + (b1.v - b0.v) * frac) * 2 - 1;
          } else {
            xNorm = clamp(hr[i - quadLag] / (maxHr * 1.15), -1, 1);
          }
          pts.push({
            x: cx + xNorm * rInner * 0.78,
            y: cy - yNorm * rInner * 0.78
          });
        }

        if (pts.length >= 3) {
          for (let i = 1; i < pts.length; i++) {
            const fade = i / pts.length;
            ctx.strokeStyle = st.locked ? pal.lock : useBreathAxis ? pal.violet : pal.wave;
            ctx.globalAlpha = 0.08 + fade * fade * 0.65;
            ctx.lineWidth = 1.2 + fade * 1.1;
            ctx.beginPath();
            ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
            ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;

          // Leading comet head
          const head = pts[pts.length - 1];
          ctx.fillStyle = st.locked ? pal.lock : pal.wave;
          ctx.beginPath();
          ctx.arc(head.x, head.y, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 5. Standing-wave harmonic ring driven by Mayer Power & Q sharpness
      const ringRadius = rInner * (0.28 + 0.56 * a.powerNorm);
      const qTight = clamp(a.q / 6, 0.15, 1);
      const breathRipple = Math.sin(a.pulsePhase) * (1 - qTight) * 3.5;
      ctx.save();
      ctx.strokeStyle = st.locked ? pal.lock : pal.amber;
      ctx.globalAlpha = 0.25 + qTight * 0.45;
      ctx.lineWidth = 1 + (1 - qTight) * 2.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(8, ringRadius + breathRipple), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 6. Phase-Lock Vector Needle (when pacer provides HR-Resp Phase)
      if (st.phaseDeg !== null) {
        const needleAngle = -Math.PI / 2 + a.phaseRad;
        const tipX = cx + Math.cos(needleAngle) * (rInner - 4);
        const tipY = cy + Math.sin(needleAngle) * (rInner - 4);
        const inZone = Math.abs(st.phaseDeg) <= 30;

        ctx.strokeStyle = inZone ? pal.lock : pal.amber;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();

        ctx.fillStyle = inZone ? pal.lock : pal.amber;
        ctx.beginPath();
        ctx.arc(tipX, tipY, 3.6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = pal.textStrong;
        ctx.beginPath();
        ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    [pal, waveRef, waveTimeRef, breathBufRef]
  );

  // =========================================================================
  // BAY 2: Dual-Oscillator Frequency Vernier Rail
  // Places Heart Dominant Peak (with Q bell width) & Breath Rate on ONE shared scale
  // =========================================================================
  const drawFrequencyTuner = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const st = liveRef.current;
      const a = animRef.current;
      const alpha = 1 - Math.exp(-Math.min(0.1, dt) * 6.5);

      const targetPeak = st.peakHz > 0 ? st.peakHz : st.targetHz;
      a.peakHz = lerp(a.peakHz, targetPeak, alpha);
      const targetBreathHz = st.breathBpm > 0 ? st.breathBpm / 60 : 0;
      a.breathHz = targetBreathHz > 0 ? (a.breathHz > 0 ? lerp(a.breathHz, targetBreathHz, alpha) : targetBreathHz) : 0;

      const padL = 14;
      const padR = 14;
      const w = width - padL - padR;
      const railY = height * 0.54;
      const xOf = (f: number) => padL + clamp((f - FREQ_MIN) / (FREQ_MAX - FREQ_MIN), 0, 1) * w;

      // 1. Target Corridor Gate
      const xLo = xOf(st.bandBounds[0]);
      const xHi = xOf(st.bandBounds[1]);
      ctx.fillStyle = st.locked ? pal.lockSoft : pal.amberSoft;
      ctx.fillRect(xLo, 14, Math.max(2, xHi - xLo), railY - 14);
      ctx.strokeStyle = st.locked ? pal.lock : pal.amber;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(xLo, 14);
      ctx.lineTo(xLo, railY);
      ctx.moveTo(xHi, 14);
      ctx.lineTo(xHi, railY);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Corridor center dashed line
      const xCenter = xOf(st.targetHz);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = st.locked ? pal.lock : pal.amber;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.moveTo(xCenter, 14);
      ctx.lineTo(xCenter, railY + 8);
      ctx.stroke();
      ctx.restore();

      // 2. Resonance Bell Curve around Dominant Heart Peak (narrowness = Q factor!)
      if (st.peakHz > 0) {
        const fPeak = clamp(a.peakHz, FREQ_MIN, FREQ_MAX);
        const sigmaHz = clamp(fPeak / Math.max(1.2, a.q * 2.2), 0.005, 0.036);
        const bellH = (railY - 20) * clamp(0.32 + 0.68 * (a.lock / 100), 0.25, 1);

        ctx.beginPath();
        ctx.moveTo(padL, railY);
        const steps = 72;
        for (let i = 0; i <= steps; i++) {
          const f = FREQ_MIN + (i / steps) * (FREQ_MAX - FREQ_MIN);
          const z = (f - fPeak) / sigmaHz;
          const y = railY - bellH * Math.exp(-0.5 * z * z);
          ctx.lineTo(xOf(f), y);
        }
        ctx.lineTo(padL + w, railY);
        ctx.closePath();
        ctx.fillStyle = st.isPeakInBand ? pal.lockSoft : pal.waveSoft;
        ctx.fill();

        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const f = FREQ_MIN + (i / steps) * (FREQ_MAX - FREQ_MIN);
          const z = (f - fPeak) / sigmaHz;
          const y = railY - bellH * Math.exp(-0.5 * z * z);
          if (i === 0) ctx.moveTo(xOf(f), y);
          else ctx.lineTo(xOf(f), y);
        }
        ctx.strokeStyle = st.isPeakInBand ? pal.lock : pal.wave;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // 3. Baseline Vernier Rail + Calibrated Ticks (Hz & breaths/min)
      ctx.strokeStyle = pal.gridStrong;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, railY);
      ctx.lineTo(padL + w, railY);
      ctx.stroke();

      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      for (let f = 0.04; f <= 0.2201; f += 0.02) {
        const x = xOf(f);
        const major = Math.abs(Math.round(f * 100) % 4) === 0 || Math.abs(f - 0.1) < 0.001;
        ctx.strokeStyle = major ? pal.gridStrong : pal.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, railY);
        ctx.lineTo(x, railY + (major ? 6 : 3));
        ctx.stroke();
        if (major) {
          ctx.fillStyle = Math.abs(f - 0.1) < 0.001 ? pal.amber : pal.text;
          ctx.fillText(st.plain ? `${(f * 60).toFixed(0)}/m` : f.toFixed(2), x, railY + 16);
        }
      }

      // Secondary bottom axis hint (breaths/min or Hz)
      ctx.fillStyle = pal.text;
      ctx.textAlign = 'left';
      ctx.fillText(st.plain ? 'slower (2.4/m)' : '0.04 Hz · 2.4/m', padL, height - 4);
      ctx.textAlign = 'right';
      ctx.fillText(st.plain ? 'faster (13/m)' : '0.22 Hz · 13.2/m', padL + w, height - 4);

      // 4. Heart Dominant Peak Needle
      if (st.peakHz > 0) {
        const px = xOf(a.peakHz);
        ctx.strokeStyle = st.isPeakInBand ? pal.lock : pal.wave;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, 16);
        ctx.lineTo(px, railY);
        ctx.stroke();

        ctx.fillStyle = st.isPeakInBand ? pal.lock : pal.wave;
        ctx.beginPath();
        ctx.arc(px, 16, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Breath Rate Diamond Marker on the same axis (shows visual coupling!)
      if (a.breathHz > 0) {
        const bx = xOf(a.breathHz);
        const by = railY;
        ctx.fillStyle = pal.violet;
        ctx.beginPath();
        ctx.moveTo(bx, by - 6);
        ctx.lineTo(bx + 5, by);
        ctx.lineTo(bx, by + 6);
        ctx.lineTo(bx - 5, by);
        ctx.closePath();
        ctx.fill();

        // Coupling tether between Breath & Heart Peak
        if (st.peakHz > 0) {
          const px = xOf(a.peakHz);
          ctx.strokeStyle = Math.abs(a.peakHz - a.breathHz) <= 0.015 ? pal.lock : pal.violet;
          ctx.lineWidth = 2;
          ctx.globalAlpha = 0.7;
          ctx.beginPath();
          ctx.moveTo(Math.min(px, bx), railY - 1);
          ctx.lineTo(Math.max(px, bx), railY - 1);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      // 6. Interactive Crosshair Probe on Hover
      const hx = tunerHoverRef.current;
      if (hx !== null && hx >= 0 && hx <= 1) {
        const f = FREQ_MIN + hx * (FREQ_MAX - FREQ_MIN);
        const px = xOf(f);
        ctx.save();
        ctx.strokeStyle = pal.gridStrong;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(px, 10);
        ctx.lineTo(px, railY + 6);
        ctx.stroke();
        ctx.setLineDash([]);

        const label = `${f.toFixed(3)} Hz · ${(1 / f).toFixed(1)}s · ${(f * 60).toFixed(1)}/m`;
        const tw = ctx.measureText(label).width + 10;
        const bx = clamp(px - tw / 2, padL, padL + w - tw);
        ctx.fillStyle = pal.probeBg;
        ctx.strokeStyle = pal.probeBorder;
        ctx.fillRect(bx, 2, tw, 15);
        ctx.strokeRect(bx, 2, tw, 15);
        ctx.fillStyle = pal.textStrong;
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 5, 12);
        ctx.restore();
      }
    },
    [pal]
  );

  // =========================================================================
  // BAY 3: Wave Amplitude Envelope + Logarithmic Power Meter + 2-Min Sparkline
  // Visualizes HR Peak–Trough Swing, Personal Best, Mayer Power (ms²), & Trend
  // =========================================================================
  const drawAmplitudeAndEnergy = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const st = liveRef.current;
      const a = animRef.current;
      const alpha = 1 - Math.exp(-Math.min(0.1, dt) * 6.5);

      a.swing = lerp(a.swing, st.swing, alpha);
      a.powerNorm = lerp(a.powerNorm, logPowerNorm(st.power), alpha);

      const padL = 8;
      const padR = 8;
      const w = width - padL - padR;

      // Section A: HR Swing Bar with Personal Best Marker (top 38%)
      const maxSwingScale = Math.max(25, Math.ceil(Math.max(a.swing, st.bestSwingBpm, 20) / 5) * 5 + 5);
      const barY = 18;
      const barH = 12;

      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = pal.text;
      ctx.textAlign = 'left';
      ctx.fillText(st.plain ? 'Heart-Rate Swing' : 'HR Swing Amplitude', padL, 11);
      ctx.textAlign = 'right';
      ctx.fillStyle = st.locked ? pal.lock : pal.wave;
      ctx.fillText(st.swing > 0 ? `${st.swing.toFixed(1)} bpm` : '--', padL + w, 11);

      ctx.fillStyle = pal.track;
      ctx.fillRect(padL, barY, w, barH);

      const swingFillW = clamp(a.swing / maxSwingScale, 0, 1) * w;
      if (swingFillW > 0.5) {
        const grad = ctx.createLinearGradient(padL, 0, padL + w, 0);
        grad.addColorStop(0, pal.wave);
        grad.addColorStop(1, pal.lock);
        ctx.fillStyle = grad;
        ctx.fillRect(padL, barY, swingFillW, barH);
      }

      // Clinical reference ticks (6, 12, 20 bpm)
      [6, 12, 20].forEach(mark => {
        if (mark >= maxSwingScale) return;
        const mx = padL + (mark / maxSwingScale) * w;
        ctx.strokeStyle = isDarkMode ? 'rgba(15,23,42,0.55)' : 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(mx, barY);
        ctx.lineTo(mx, barY + barH);
        ctx.stroke();
      });

      // Personal Best ghost marker
      if (st.bestSwingBpm > 2) {
        const pbX = padL + clamp(st.bestSwingBpm / maxSwingScale, 0, 1) * w;
        ctx.strokeStyle = pal.amber;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(pbX, barY - 2);
        ctx.lineTo(pbX, barY + barH + 2);
        ctx.stroke();
      }

      // Section B: Logarithmic Mayer Band Power VU Meter (middle 30%)
      const vuY = 50;
      const vuH = 10;
      ctx.fillStyle = pal.text;
      ctx.textAlign = 'left';
      ctx.fillText(st.plain ? 'Wave Energy (log)' : 'Mayer Power (log ms²)', padL, 43);
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.amber;
      ctx.fillText(st.power > 0 ? `${Math.round(st.power).toLocaleString()} ms²` : '--', padL + w, 43);

      const segs = 24;
      const gap = 2;
      const segW = (w - (segs - 1) * gap) / segs;
      const litSegs = Math.round(a.powerNorm * segs);
      for (let i = 0; i < segs; i++) {
        const sx = padL + i * (segW + gap);
        const lit = i < litSegs;
        ctx.fillStyle = lit
          ? i >= segs * 0.72
            ? pal.lock
            : i >= segs * 0.35
            ? pal.amber
            : pal.wave
          : pal.track;
        ctx.fillRect(sx, vuY, Math.max(1, segW), vuH);
      }

      // Section C: 2-Minute Swing & Lock Sparkline (bottom 32%)
      const sparkTop = 74;
      const sparkBot = height - 10;
      const sparkH = Math.max(18, sparkBot - sparkTop);

      ctx.fillStyle = pal.text;
      ctx.textAlign = 'left';
      ctx.fillText('2m trend · swing & lock', padL, sparkTop - 3);

      const hist = historyRef.current?.slice(-60) ?? [];
      if (hist.length >= 2) {
        let maxS = 10;
        for (let i = 0; i < hist.length; i++) maxS = Math.max(maxS, hist[i].swingBpm);

        // Lock fill area
        ctx.beginPath();
        ctx.moveTo(padL, sparkBot);
        for (let i = 0; i < hist.length; i++) {
          const x = padL + (i / (hist.length - 1)) * w;
          const y = sparkBot - (clamp(hist[i].score, 0, 100) / 100) * sparkH;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(padL + w, sparkBot);
        ctx.closePath();
        ctx.fillStyle = pal.lockSoft;
        ctx.fill();

        // Swing stroke
        ctx.beginPath();
        for (let i = 0; i < hist.length; i++) {
          const x = padL + (i / (hist.length - 1)) * w;
          const y = sparkBot - (clamp(hist[i].swingBpm, 0, maxS) / maxS) * sparkH;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = pal.wave;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Hover probe
        const hx = sparkHoverRef.current;
        if (hx !== null && hx >= 0 && hx <= 1) {
          const idx = Math.round(hx * (hist.length - 1));
          const pt = hist[idx];
          if (pt) {
            const px = padL + (idx / (hist.length - 1)) * w;
            ctx.strokeStyle = pal.gridStrong;
            ctx.beginPath();
            ctx.moveTo(px, sparkTop);
            ctx.lineTo(px, sparkBot);
            ctx.stroke();

            const label = `${pt.swingBpm.toFixed(1)} bpm · lock ${pt.score.toFixed(0)}%`;
            const tw = ctx.measureText(label).width + 8;
            const bx = clamp(px - tw / 2, padL, padL + w - tw);
            ctx.fillStyle = pal.probeBg;
            ctx.strokeStyle = pal.probeBorder;
            ctx.fillRect(bx, sparkTop, tw, 14);
            ctx.strokeRect(bx, sparkTop, tw, 14);
            ctx.fillStyle = pal.textStrong;
            ctx.textAlign = 'left';
            ctx.fillText(label, bx + 4, sparkTop + 10);
          }
        }
      } else {
        ctx.strokeStyle = pal.grid;
        ctx.beginPath();
        ctx.moveTo(padL, sparkBot);
        ctx.lineTo(padL + w, sparkBot);
        ctx.stroke();
        ctx.fillStyle = pal.text;
        ctx.textAlign = 'right';
        ctx.fillText('collecting…', padL + w, sparkTop + sparkH / 2 + 3);
      }
    },
    [pal, isDarkMode, historyRef]
  );

  const subtle = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const heading = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const borderClass = isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50';
  const dividerClass = isDarkMode ? 'divide-slate-800/80' : 'divide-slate-200/90';

  const bandLabel = `${bandBounds[0].toFixed(2)}–${bandBounds[1].toFixed(2)} Hz`;
  const phaseReadout =
    phaseDeg === null
      ? breathSource
        ? 'syncing…'
        : 'quadrature'
      : `${phaseDeg > 0 ? '+' : ''}${phaseDeg.toFixed(0)}°`;

  return (
    <div className={`rounded-xl border overflow-hidden ${borderClass}`}>
      <div className={`grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x ${dividerClass}`}>
        {/* Bay 1: Polar Phase-Lock & Lissajous Scope */}
        <div className="p-3 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-semibold ${heading}`}>
              {plain ? 'Wave Harmony & Phase' : 'Phase-Lock Polar Scope'}
            </span>
            <span
              className={`text-[10px] font-mono tabular-nums ${
                locked ? 'text-emerald-500 font-semibold' : subtle
              }`}
            >
              {hasData ? `${locked ? '● Locked' : '○ Open'} · ${lock.toFixed(0)}%` : '○ Waiting'}
            </span>
          </div>

          <div className="h-36 w-full">
            <CanvasStage
              mode="continuous"
              maxFps={30}
              onDraw={drawPolarScope}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel="Polar phase-lock scope showing live baroreflex lock ring, Lissajous orbit, and heart-breath phase vector"
            />
          </div>

          <div className={`flex items-center justify-between text-[10px] font-mono tabular-nums ${subtle}`}>
            <span>
              Q <strong className={heading}>{q.toFixed(1)}</strong>
              {isWarmingUp ? ` · ${warmupLeftSec}s cal` : ` · ${welchSegments} seg`}
            </span>
            <span>
              Phase <strong className={phaseDeg !== null && Math.abs(phaseDeg) <= 30 ? 'text-emerald-500' : heading}>{phaseReadout}</strong>
            </span>
          </div>
        </div>

        {/* Bay 2: Shared Frequency Vernier Tuner (Heart Peak vs Breath Rate) */}
        <div className="p-3 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-semibold ${heading}`}>
              {plain ? 'Heart vs. Breath Tuning' : 'Frequency Vernier Rail'}
            </span>
            <span className={`text-[10px] font-mono tabular-nums ${isPeakInBand ? 'text-emerald-500 font-semibold' : subtle}`}>
              {peakHz > 0 ? (plain ? `${(1 / peakHz).toFixed(1)}s wave` : `${peakHz.toFixed(3)} Hz`) : '--'}
            </span>
          </div>

          <div
            className="h-36 w-full cursor-crosshair"
            onPointerMove={e => {
              const r = e.currentTarget.getBoundingClientRect();
              const rel = (e.clientX - r.left - 14) / Math.max(1, r.width - 28);
              tunerHoverRef.current = rel >= 0 && rel <= 1 ? rel : null;
            }}
            onPointerLeave={() => {
              tunerHoverRef.current = null;
            }}
          >
            <CanvasStage
              mode="continuous"
              maxFps={30}
              onDraw={drawFrequencyTuner}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel="Frequency vernier rail showing heart dominant peak and breathing rate relative to target Mayer corridor"
            />
          </div>

          <div className={`flex items-center justify-between text-[10px] font-mono tabular-nums ${subtle}`}>
            <span>
              <span className={isPeakInBand ? 'text-emerald-500' : isDarkMode ? 'text-sky-400' : 'text-sky-700'}>● Heart</span>
              {' · '}
              <span className={isDarkMode ? 'text-violet-400' : 'text-violet-700'}>
                ◆ {breathBpm > 0 ? `${breathBpm.toFixed(1)}/m` : 'Free'}
              </span>
            </span>
            <span>{bandLabel}</span>
          </div>
        </div>

        {/* Bay 3: Swing Amplitude + Log Power VU + 2-Min Sparkline */}
        <div className="p-3 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-semibold ${heading}`}>
              {plain ? 'Wave Depth & Energy' : 'Amplitude & Power Telemetry'}
            </span>
            <span className={`text-[10px] font-mono tabular-nums ${subtle}`}>
              {bestSwingBpm > 0 ? `PB ${bestSwingBpm.toFixed(1)} bpm` : 'No PB yet'}
            </span>
          </div>

          <div
            className="h-36 w-full cursor-crosshair"
            onPointerMove={e => {
              const r = e.currentTarget.getBoundingClientRect();
              const rel = (e.clientX - r.left - 8) / Math.max(1, r.width - 16);
              sparkHoverRef.current = rel >= 0 && rel <= 1 ? rel : null;
            }}
            onPointerLeave={() => {
              sparkHoverRef.current = null;
            }}
          >
            <CanvasStage
              mode="continuous"
              maxFps={30}
              onDraw={drawAmplitudeAndEnergy}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel="Heart-rate swing bar, logarithmic Mayer band power meter, and 2-minute trend sparkline"
            />
          </div>

          <div className={`flex items-center justify-between text-[10px] font-mono tabular-nums ${subtle}`}>
            <span>
              Swing <strong className={heading}>{swing > 0 ? `${swing.toFixed(1)} bpm` : '--'}</strong>
            </span>
            <span>
              Power <strong className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>{power > 0 ? `${Math.round(power).toLocaleString()} ms²` : '--'}</strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
