import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Dna, Waves, Pause, Play, Camera, Download, Trash2, Mic } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricProvenance,
  MetricReadout,
  ScienceLens
} from '../shared/DualLensCard';
import { HeartDnaMetrics, CepstrumMetrics, ChakraData, VoiceMetrics } from '../../types';

interface HeartDnaCouplerModuleProps {
  id: string;
  index: number;
  heartDna: HeartDnaMetrics;
  spectrum: { f: number; p: number }[];
  cepstrum: CepstrumMetrics;
  chakras: ChakraData[];
  /** Optional live microphone voice metrics (from Sonic Mirror) for vocal sub-harmonic overlay. */
  voiceMetrics?: VoiceMetrics;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, i: number) => void;
  onDragOver: (e: React.DragEvent, i: number) => void;
  onDrop: (e: React.DragEvent, i: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

const PHI = 1.61803398875;
const CONTROL_RATIOS = [1.3, 1.85, 2.3];
const RUNG_COUNT = 22;
const RUNG_F_MIN = 0.03;
const RUNG_F_MAX = 0.45;
const TREND_WINDOW_S = 300;
const TREND_SAMPLE_MS = 2000;

type SpectrumViewMode = 'SPECTRUM' | 'CEPSTRUM' | 'BANDS';

interface TrendSample {
  t: number;
  integer: number;
  phi: number;
  control: number;
  coupling: number;
}

interface DnaSnapshot {
  timestamp: string;
  fundamentalHz: number;
  integerLock: number;
  phiLock: number;
  controlLock: number;
  phiAdvantage: number;
  phiZScore: number;
  phiPValue: number;
  couplingIndex: number;
  fundamentalSnr: number;
  peakPowerFraction: number;
  measuredPhiRatio: number;
  peakQuefrency: number;
  coherence: number;
  dominantMode: string;
  confidence: string;
}

/** Octave-fold a vocal fundamental (Hz) into the HRV band (~0.075–0.15 Hz) and compute alignment with heart f0. */
function foldVoiceIntoHrvBand(voiceF0Hz: number, heartF0Hz: number) {
  if (!voiceF0Hz || voiceF0Hz < 60) return null;
  let subHz = voiceF0Hz;
  let octaves = 0;
  while (subHz > 0.16 && octaves < 16) {
    subHz *= 0.5;
    octaves++;
  }
  const sub2Hz = subHz * 2;
  let centsOff: number | null = null;
  let matchPct: number | null = null;
  if (heartF0Hz > 0.03) {
    const rawCents = 1200 * Math.log2(subHz / heartF0Hz);
    const wrapped = ((((rawCents + 600) % 1200) + 1200) % 1200) - 600;
    centsOff = Math.round(wrapped);
    matchPct = Math.round(Math.max(0, 100 - Math.abs(wrapped) / 3));
  }
  return { voiceF0Hz, subHz, sub2Hz, octaves, centsOff, matchPct };
}

const MODE_LABELS: Record<ScienceLens, Record<HeartDnaMetrics['dominantMode'], string>> = {
  INTUITIVE: {
    CALIBRATING: 'Listening…',
    PHI_CASCADE: 'Golden harmony',
    INTEGER_HARMONIC: 'Clean musical overtones',
    MAYER_LOCK: 'Steady 10-second rhythm',
    INCOHERENT: 'Rhythm still settling'
  },
  CLASSICAL: {
    CALIBRATING: 'CALIBRATING',
    PHI_CASCADE: 'Φ CASCADE > CONTROL',
    INTEGER_HARMONIC: 'INTEGER OVERTONES',
    MAYER_LOCK: '0.10 Hz MAYER PEAK',
    INCOHERENT: 'BROADBAND / NO LOCK'
  },
  FRONTIER: {
    CALIBRATING: 'CALIBRATING',
    PHI_CASCADE: 'Φ CONFORMATIONAL BRAID',
    INTEGER_HARMONIC: 'FOURIER BRAID',
    MAYER_LOCK: 'MAYER CARRIER LOCK',
    INCOHERENT: 'UNCOUPLED'
  }
};

const fmt = (v: number | undefined, digits = 0, fallback = '--') =>
  typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : fallback;

const downloadText = (filename: string, text: string, mime: string) => {
  try {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    /* download unavailable */
  }
};

/** Map the live PSD onto the helix rungs: one rung per frequency slice, log-power normalized 0..1. */
const computeRungLevels = (spectrum: { f: number; p: number }[], noiseFloor: number) => {
  const levels = new Array(RUNG_COUNT).fill(0);
  if (!spectrum || spectrum.length < 4) return levels;
  const step = (RUNG_F_MAX - RUNG_F_MIN) / RUNG_COUNT;
  const floor = Math.max(1e-9, noiseFloor);
  for (let i = 0; i < RUNG_COUNT; i++) {
    const lo = RUNG_F_MIN + i * step;
    const hi = lo + step;
    let maxP = 0;
    for (const pt of spectrum) {
      if (pt.f >= lo && pt.f < hi && pt.p > maxP) maxP = pt.p;
    }
    levels[i] = Math.max(0, Math.min(1, Math.log10(Math.max(maxP, 1e-12) / floor) / 1.3));
  }
  return levels;
};

const rungIndexForFreq = (f: number) => {
  if (f < RUNG_F_MIN || f >= RUNG_F_MAX) return -1;
  return Math.floor(((f - RUNG_F_MIN) / (RUNG_F_MAX - RUNG_F_MIN)) * RUNG_COUNT);
};

export const HeartDnaCouplerModule: React.FC<HeartDnaCouplerModuleProps> = ({
  id,
  index,
  heartDna,
  spectrum,
  cepstrum,
  chakras,
  voiceMetrics,
  isMinimized,
  isPowered,
  onToggleMinimize,
  onTogglePower,
  onOpenInfo,
  onDragStart,
  onDragOver,
  onDrop,
  isDragOver,
  mode,
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const lens: ScienceLens = globalLens ?? 'CLASSICAL';

  const [showFieldShell, setShowFieldShell] = useState(true);
  const [motionOn, setMotionOn] = useState(true);
  const [viewMode, setViewMode] = useState<SpectrumViewMode>('SPECTRUM');
  const [logScale, setLogScale] = useState(true);
  const [showVoiceOverlay, setShowVoiceOverlay] = useState(true);
  const [snapshots, setSnapshots] = useState<DnaSnapshot[]>([]);
  const [trend, setTrend] = useState<TrendSample[]>([]);

  const voiceFold = useMemo(
    () => foldVoiceIntoHrvBand(voiceMetrics?.f0Hz ?? 0, heartDna.fundamentalHz),
    [voiceMetrics?.f0Hz, heartDna.fundamentalHz]
  );

  const noiseFloor = useMemo(() => {
    if (heartDna.noiseFloor && heartDna.noiseFloor > 0) return heartDna.noiseFloor;
    const vals = spectrum.filter(p => p.f >= 0.03 && p.f <= 0.45).map(p => p.p).sort((a, b) => a - b);
    return vals.length ? Math.max(1e-9, vals[Math.floor(vals.length / 2)]) : 1e-9;
  }, [spectrum, heartDna.noiseFloor]);

  const rungLevels = useMemo(() => computeRungLevels(spectrum, noiseFloor), [spectrum, noiseFloor]);

  const markerRungs = useMemo(() => {
    const f0 = heartDna.fundamentalHz;
    const m = new Map<number, number>();
    if (f0 <= 0.03) return m;
    // color codes: emerald f0, cyan integer, amber phi
    const put = (f: number, c: number) => {
      const i = rungIndexForFreq(f);
      if (i >= 0 && !m.has(i)) m.set(i, c);
    };
    put(f0, 0x34d399);
    put(f0 * 2, 0x38bdf8);
    put(f0 * 3, 0x38bdf8);
    put(f0 * PHI, 0xf59e0b);
    put(f0 * PHI * PHI, 0xf59e0b);
    return m;
  }, [heartDna.fundamentalHz]);

  const liveRef = useRef({ heartDna, showFieldShell, motionOn, rungLevels, markerRungs });
  liveRef.current = { heartDna, showFieldShell, motionOn, rungLevels, markerRungs };

  // Rolling 5-minute Integer vs Φ vs Control trend (sampled every 2 s, no per-frame churn)
  const heartDnaRef = useRef(heartDna);
  heartDnaRef.current = heartDna;
  useEffect(() => {
    if (!isPowered) return;
    const timer = window.setInterval(() => {
      const hd = heartDnaRef.current;
      if (hd.dominantMode === 'CALIBRATING') return;
      const now = Date.now() / 1000;
      setTrend(prev => {
        const next = prev.filter(s => now - s.t <= TREND_WINDOW_S);
        next.push({
          t: now,
          integer: hd.integerHarmonicLock,
          phi: hd.phiCascadeLock,
          control: hd.controlLock ?? 0,
          coupling: hd.conformationalCouplingIndex
        });
        return next;
      });
    }, TREND_SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, [isPowered]);

  const modeColor = useMemo(() => {
    switch (heartDna.dominantMode) {
      case 'PHI_CASCADE': return '#f59e0b';
      case 'INTEGER_HARMONIC': return '#22d3ee';
      case 'MAYER_LOCK': return '#34d399';
      default: return '#94a3b8';
    }
  }, [heartDna.dominantMode]);

  const modeLabel = MODE_LABELS[lens][heartDna.dominantMode];
  const confidence = heartDna.confidence ?? 'LOW';
  const confidenceColor = confidence === 'HIGH' ? '#34d399' : confidence === 'MODERATE' ? '#fbbf24' : '#94a3b8';

  const handleInitHelix = (handles: ThreeSceneHandles) => {
    const { scene, isSoftwareGl } = handles;
    const root = new THREE.Group();
    scene.add(root);

    const helixGroup = new THREE.Group();
    root.add(helixGroup);

    const turns = 2.4;
    const heightSpan = 4.0;
    const baseRadius = 0.72;
    const curvePtsA: THREE.Vector3[] = [];
    const curvePtsB: THREE.Vector3[] = [];
    const samples = 80;

    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const y = (u - 0.5) * heightSpan;
      const ang = u * Math.PI * 2 * turns;
      curvePtsA.push(new THREE.Vector3(Math.cos(ang) * baseRadius, y, Math.sin(ang) * baseRadius));
      // Major/minor groove offset (~148° rather than 180° for B-DNA asymmetry)
      const angB = ang + Math.PI * 0.82;
      curvePtsB.push(new THREE.Vector3(Math.cos(angB) * baseRadius, y, Math.sin(angB) * baseRadius));
    }

    const tubeSeg = isSoftwareGl ? 64 : 110;
    const radSeg = isSoftwareGl ? 8 : 14;
    const backboneTubeA = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curvePtsA), tubeSeg, 0.065, radSeg, false);
    const backboneTubeB = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curvePtsB), tubeSeg, 0.065, radSeg, false);

    const matA = new THREE.MeshPhysicalMaterial({
      color: 0x06b6d4, roughness: 0.25, metalness: 0.45, clearcoat: 0.7, emissive: 0x083344, emissiveIntensity: 0.35
    });
    const matB = new THREE.MeshPhysicalMaterial({
      color: 0xf59e0b, roughness: 0.25, metalness: 0.45, clearcoat: 0.7, emissive: 0x451a03, emissiveIntensity: 0.35
    });

    helixGroup.add(new THREE.Mesh(backboneTubeA, matA));
    helixGroup.add(new THREE.Mesh(backboneTubeB, matB));

    // Base-pair rungs: rung i = spectral slice i (0.03 → 0.45 Hz, bottom → top).
    const rungGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 8);
    const nodeGeo = new THREE.SphereGeometry(0.06, 10, 10);
    const neutral = new THREE.Color(0x64748b);
    const rungs: { mat: THREE.MeshStandardMaterial; level: number }[] = [];
    const upVec = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < RUNG_COUNT; i++) {
      const u = (i + 0.5) / RUNG_COUNT;
      const y = (u - 0.5) * heightSpan;
      const ang = u * Math.PI * 2 * turns;
      const angB = ang + Math.PI * 0.82;
      const pA = new THREE.Vector3(Math.cos(ang) * baseRadius, y, Math.sin(ang) * baseRadius);
      const pB = new THREE.Vector3(Math.cos(angB) * baseRadius, y, Math.sin(angB) * baseRadius);

      const dir = new THREE.Vector3().subVectors(pB, pA);
      const len = dir.length();
      const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);

      const mat = new THREE.MeshStandardMaterial({
        color: neutral.clone(), roughness: 0.4, metalness: 0.25, emissive: neutral.clone(), emissiveIntensity: 0.05
      });
      const rungMesh = new THREE.Mesh(rungGeo, mat);
      rungMesh.position.copy(mid);
      rungMesh.scale.set(1, len, 1);
      rungMesh.quaternion.setFromUnitVectors(upVec, dir.clone().normalize());
      helixGroup.add(rungMesh);
      rungs.push({ mat, level: 0 });

      const beadA = new THREE.Mesh(nodeGeo, matA);
      beadA.position.copy(pA);
      helixGroup.add(beadA);
      const beadB = new THREE.Mesh(nodeGeo, matB);
      beadB.position.copy(pB);
      helixGroup.add(beadB);
    }

    // Standing-wave shell: one calm body that breathes at f₀ (no travelling ring pulses)
    const shellGroup = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.18, side: THREE.DoubleSide });
    for (let r = 0; r < 9; r++) {
      const y = ((r / 8) - 0.5) * 3.6;
      const radius = 1.25 + Math.cos(((r / 8) - 0.5) * Math.PI) * 0.55;
      const tMesh = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.012, 8, 48), ringMat);
      tMesh.rotation.x = Math.PI / 2;
      tMesh.position.y = y;
      shellGroup.add(tMesh);
    }
    root.add(shellGroup);

    helixGroup.rotation.z = 0.16;

    const tmpColor = new THREE.Color();
    let smoothCoupling = 0;
    let phase = 0;

    return {
      onFrame: (dt) => {
        const live = liveRef.current;
        const hd = live.heartDna;
        // ~1.5 s time constant so nothing jumps or flickers
        const k = Math.min(1, dt / 1.5);
        smoothCoupling += (Math.max(0.05, hd.conformationalCouplingIndex / 100) - smoothCoupling) * k;
        const f0 = hd.fundamentalHz > 0.03 ? Math.min(0.2, hd.fundamentalHz) : 0.1;

        if (live.motionOn) {
          helixGroup.rotation.y += dt * 0.12; // fixed slow spin, independent of metrics
          phase += dt * Math.PI * 2 * f0;
        }
        const breath = Math.sin(phase);
        const radial = 1 + breath * 0.03 * smoothCoupling;
        const axial = 1 - breath * 0.02 * smoothCoupling;
        helixGroup.scale.set(radial, axial, radial);

        for (let i = 0; i < rungs.length; i++) {
          const rung = rungs[i];
          rung.level += ((live.rungLevels[i] ?? 0) - rung.level) * k;
          const marker = live.markerRungs.get(i);
          tmpColor.set(marker ?? 0x64748b);
          if (marker === undefined) tmpColor.lerp(neutral, 0.4);
          rung.mat.color.copy(tmpColor);
          rung.mat.emissive.copy(tmpColor);
          rung.mat.emissiveIntensity = 0.04 + rung.level * (marker !== undefined ? 0.9 : 0.55);
        }

        shellGroup.visible = live.showFieldShell;
        if (live.showFieldShell) {
          ringMat.opacity = 0.08 + smoothCoupling * 0.2;
          const s = 1 + breath * 0.025 * smoothCoupling;
          shellGroup.scale.set(s, 1, s);
        }
      }
    };
  };

  const plain = lens === 'INTUITIVE';
  const palette = useMemo(
    () =>
      isDarkMode
        ? { bg: '#070a10', grid: 'rgba(148,163,184,0.10)', axis: '#64748b', text: '#cbd5e1', muted: '#94a3b8' }
        : { bg: '#f8fafc', grid: 'rgba(15,23,42,0.08)', axis: '#64748b', text: '#0f172a', muted: '#475569' },
    [isDarkMode]
  );

  const spectralDataRef = useRef({
    palette,
    spectrum,
    cepstrum,
    chakras,
    fundamentalHz: heartDna.fundamentalHz,
    viewMode,
    logScale,
    noiseFloor,
    plain,
    voiceFold: showVoiceOverlay ? voiceFold : null
  });
  spectralDataRef.current = {
    palette,
    spectrum,
    cepstrum,
    chakras,
    fundamentalHz: heartDna.fundamentalHz,
    viewMode,
    logScale,
    noiseFloor,
    plain,
    voiceFold: showVoiceOverlay ? voiceFold : null
  };

  const spectralFluidRef = useRef({
    psdLin: new SpectrumFluid({ omega: 4.8, floor: 0 }),
    psdLog: new SpectrumFluid({ omega: 4.8 }),
    cep: new SpectrumFluid({ omega: 4.8, floor: 0 }),
    bands: new SpectrumFluid({ omega: 5.5, floor: 0 }),
    f0: 0,
    domQ: 0,
    xs: new Float32Array(0),
    ys: new Float32Array(0),
    tmpF: new Float32Array(0),
    tmpV: new Float32Array(0)
  });

  // Spectrum / Cepstrum / 7-Band plot (superfluid 60 FPS)
  const drawSpectralPlot = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      palette: pal,
      spectrum: spec,
      cepstrum: cep,
      chakras: bands,
      fundamentalHz,
      viewMode: vm,
      logScale: isLog,
      noiseFloor: nf,
      plain: isPlain,
      voiceFold: vFold
    } = spectralDataRef.current;
    const fl = spectralFluidRef.current;

    const ensureScratch = (n: number) => {
      if (fl.xs.length < n) {
        fl.xs = new Float32Array(n);
        fl.ys = new Float32Array(n);
      }
      if (fl.tmpF.length < n) {
        fl.tmpF = new Float32Array(n);
        fl.tmpV = new Float32Array(n);
      }
    };

    const drawEmpty = (text: string) => {
      ctx.fillStyle = pal.axis;
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(text, width * 0.5, height * 0.5);
      ctx.textAlign = 'left';
    };

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 40;
    const padR = 14;
    const padT = 22;
    const padB = 24;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    if (vm === 'BANDS') {
      if (bands.length === 0) {
        fl.bands.reset();
        return drawEmpty(isPlain ? 'Waiting for your rhythm…' : 'Awaiting spectral bands...');
      }
      ensureScratch(bands.length);
      for (let i = 0; i < bands.length; i++) {
        fl.tmpF[i] = i;
        fl.tmpV[i] = Math.max(0, Math.min(1, bands[i].score));
      }
      fl.bands.step(fl.tmpF.subarray(0, bands.length), fl.tmpV.subarray(0, bands.length), dt);

      const barStep = plotW / bands.length;
      const barW = Math.max(14, barStep * 0.55);
      bands.forEach((b, i) => {
        const val = Math.max(0, Math.min(1, fl.bands.values[i] ?? b.score));
        const x = padL + i * barStep + (barStep - barW) * 0.5;
        const h = Math.max(3, val * plotH);
        const y = padT + plotH - h;
        const col = b.color || '#22d3ee';
        const g = ctx.createLinearGradient(0, y, 0, padT + plotH);
        g.addColorStop(0, col);
        g.addColorStop(1, col + '33');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, barW, h);
        ctx.fillStyle = col;
        ctx.fillRect(x, y, barW, 2);

        ctx.fillStyle = pal.text;
        ctx.font = '9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(b.type.slice(0, 5), x + barW * 0.5, height - 8);
        ctx.fillStyle = pal.muted;
        ctx.fillText(`${Math.round(b.score * 100)}%`, x + barW * 0.5, y - 5);
      });
      ctx.textAlign = 'left';
      return;
    }

    if (vm === 'CEPSTRUM') {
      const pts = cep.graphData || [];
      if (pts.length < 3) {
        fl.cep.reset();
        fl.domQ = 0;
        return drawEmpty(isPlain ? 'Looking for repeating echoes…' : 'Buffering cepstral quefrency...');
      }
      ensureScratch(pts.length);
      for (let i = 0; i < pts.length; i++) {
        fl.tmpF[i] = pts[i].q;
        fl.tmpV[i] = Math.max(0, pts[i].a);
      }
      fl.cep.step(fl.tmpF.subarray(0, pts.length), fl.tmpV.subarray(0, pts.length), dt);
      const maxQ = Math.max(1, pts[pts.length - 1].q);
      const rawMaxA = Math.max(1e-4, fl.cep.maxIn(0, maxQ));
      const maxA = fl.cep.stepCeiling(rawMaxA * 1.08, dt, 5.5, 1.4);
      const qToX = (q: number) => padL + (q / maxQ) * plotW;
      const aToY = (a: number) => padT + plotH - Math.min(1, Math.max(0, a / maxA)) * plotH;

      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      for (let g = 0; g <= 4; g++) {
        const y = padT + (plotH * g) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
      }

      const n = fl.cep.freqs.length;
      ensureScratch(n);
      for (let i = 0; i < n; i++) {
        fl.xs[i] = qToX(fl.cep.freqs[i]);
        fl.ys[i] = aToY(fl.cep.values[i]);
      }

      // Superfluid filled monotone spline
      ctx.beginPath();
      ctx.moveTo(fl.xs[0], padT + plotH);
      traceMonotoneSpline(ctx, fl.xs, fl.ys, n, true);
      ctx.lineTo(fl.xs[n - 1], padT + plotH);
      ctx.closePath();
      const cepGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      cepGrad.addColorStop(0, 'rgba(167, 139, 250, 0.34)');
      cepGrad.addColorStop(1, 'rgba(167, 139, 250, 0.02)');
      ctx.fillStyle = cepGrad;
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      traceMonotoneSpline(ctx, fl.xs, fl.ys, n);
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.25)';
      ctx.lineWidth = 4.5;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 1.75;
      ctx.stroke();
      ctx.restore();

      if (cep.dominantQuefrency > 0) {
        fl.domQ = fl.domQ > 0 ? glide(fl.domQ, cep.dominantQuefrency, 5.5, dt) : cep.dominantQuefrency;
        const x = qToX(fl.domQ);
        const yPeak = aToY(fl.cep.sampleAt(fl.domQ));
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = '#c4b5fd';
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#c4b5fd';
        ctx.beginPath();
        ctx.arc(x, yPeak, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.fillStyle = pal.axis;
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      const tickStep = maxQ > 20 ? 5 : maxQ > 8 ? 2 : 1;
      for (let q = 0; q <= maxQ + 1e-6; q += tickStep) {
        ctx.fillText(`${q}s`, qToX(q), height - 7);
      }
      ctx.textAlign = 'right';
      ctx.fillText(isPlain ? 'strength' : 'amp', padL - 6, padT + 8);

      ctx.fillStyle = '#a78bfa';
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        isPlain
          ? `Repeating echo every ${cep.dominantQuefrency.toFixed(1)} s`
          : `QUEFRENCY (s) · PEAK ${cep.dominantQuefrency.toFixed(2)}s · GAMITUDE ${cep.gamitude.toFixed(2)}`,
        padL,
        14
      );
      return;
    }

    // PSD 0.01–0.50 Hz: integer (2f, 3f) vs Φ (Φf, Φ²f) vs control ratios
    let cnt = 0;
    for (let i = 0; i < spec.length; i++) {
      const f = spec[i].f;
      if (f >= 0.01 && f <= 0.5) cnt++;
    }
    if (cnt < 4) {
      fl.psdLin.reset();
      fl.psdLog.reset();
      fl.f0 = 0;
      return drawEmpty(isPlain ? 'Collecting about a minute of heartbeats…' : 'Buffering HRV FFT spectrum (0.01–0.50 Hz)...');
    }

    const floor = Math.max(1e-9, nf);
    const DB_MIN = -5;
    const DB_MAX = 25;
    ensureScratch(cnt);
    let k = 0;
    for (let i = 0; i < spec.length; i++) {
      const pt = spec[i];
      if (pt.f < 0.01 || pt.f > 0.5) continue;
      fl.tmpF[k] = pt.f;
      if (isLog) {
        const db = 10 * Math.log10(Math.max(pt.p, 1e-12) / floor);
        fl.tmpV[k] = Math.max(DB_MIN, Math.min(DB_MAX, db));
      } else {
        fl.tmpV[k] = Math.max(0, pt.p);
      }
      k++;
    }

    const activeFluid = isLog ? fl.psdLog : fl.psdLin;
    activeFluid.step(fl.tmpF.subarray(0, cnt), fl.tmpV.subarray(0, cnt), dt);
    const maxP = isLog ? 1 : activeFluid.stepCeiling(Math.max(1e-9, activeFluid.maxIn(0.01, 0.5)) * 1.08, dt, 5.5, 1.4);

    const yFor = (v: number) => {
      if (isLog) {
        const norm = (Math.max(DB_MIN, Math.min(DB_MAX, v)) - DB_MIN) / (DB_MAX - DB_MIN);
        return padT + plotH - norm * plotH;
      }
      return padT + plotH - Math.min(1, Math.max(0, v / maxP)) * plotH;
    };
    const freqToX = (f: number) => padL + (Math.min(0.5, Math.max(0, f)) / 0.5) * plotW;

    // Grid + Y ticks
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = pal.axis;
    ctx.font = '9px monospace';
    ctx.textAlign = 'right';
    const yTicks = isLog ? [0, 10, 20] : [0, 0.5, 1];
    yTicks.forEach(v => {
      const y = isLog
        ? padT + plotH - ((v - DB_MIN) / (DB_MAX - DB_MIN)) * plotH
        : padT + plotH - v * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillText(isLog ? `${v}dB` : v.toFixed(1), padL - 4, y + 3);
    });

    // 0.10 Hz Mayer reference band
    ctx.fillStyle = 'rgba(52, 211, 153, 0.09)';
    ctx.fillRect(freqToX(0.085), padT, freqToX(0.115) - freqToX(0.085), plotH);

    // Noise floor (log mode only, at 0 dB)
    if (isLog) {
      const y0 = yFor(0);
      ctx.setLineDash([2, 4]);
      ctx.strokeStyle = pal.muted;
      ctx.beginPath();
      ctx.moveTo(padL, y0);
      ctx.lineTo(padL + plotW, y0);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = pal.muted;
      ctx.textAlign = 'right';
      ctx.fillText(isPlain ? 'background' : 'noise floor', padL + plotW, y0 - 3);
    }

    // Superfluid: bins spring toward the latest FFT; monotone spline passes through every bin.
    const n = activeFluid.freqs.length;
    ensureScratch(n);
    for (let i = 0; i < n; i++) {
      fl.xs[i] = freqToX(activeFluid.freqs[i]);
      fl.ys[i] = yFor(activeFluid.values[i]);
    }

    ctx.beginPath();
    ctx.moveTo(fl.xs[0], padT + plotH);
    traceMonotoneSpline(ctx, fl.xs, fl.ys, n, true);
    ctx.lineTo(fl.xs[n - 1], padT + plotH);
    ctx.closePath();
    const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    fillGrad.addColorStop(0, 'rgba(34, 211, 238, 0.38)');
    fillGrad.addColorStop(1, 'rgba(34, 211, 238, 0.02)');
    ctx.fillStyle = fillGrad;
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    traceMonotoneSpline(ctx, fl.xs, fl.ys, n);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 4.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.75;
    ctx.stroke();
    ctx.restore();

    if (fundamentalHz > 0.03) {
      fl.f0 = fl.f0 > 0.03 ? glide(fl.f0, fundamentalHz, 5.5, dt) : fundamentalHz;
      const f0 = fl.f0;
      const markers: { f: number; label: string; color: string; dash: number[] }[] = [
        { f: f0, label: isPlain ? 'main' : 'f₀', color: '#34d399', dash: [] },
        { f: f0 * 2, label: isPlain ? '2×' : '2f₀', color: '#38bdf8', dash: [3, 3] },
        { f: f0 * 3, label: isPlain ? '3×' : '3f₀', color: '#38bdf8', dash: [3, 3] },
        { f: f0 * PHI, label: isPlain ? 'gold' : 'Φf₀', color: '#f59e0b', dash: [3, 3] },
        { f: f0 * PHI * PHI, label: isPlain ? 'gold²' : 'Φ²f₀', color: '#f59e0b', dash: [3, 3] },
        ...CONTROL_RATIOS.map(r => ({ f: f0 * r, label: '', color: pal.muted, dash: [1, 4] }))
      ];
      markers.forEach(m => {
        if (m.f > 0.49) return;
        const x = freqToX(m.f);
        ctx.beginPath();
        ctx.setLineDash(m.dash);
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.strokeStyle = m.color;
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.setLineDash([]);
        if (m.label) {
          ctx.fillStyle = m.color;
          ctx.font = '9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(m.label, x, padT - 6);
        }
      });
    } else {
      fl.f0 = 0;
    }

    // Live microphone vocal octave-folded sub-harmonic overlay (when Sonic Mirror mic is active)
    if (vFold && vFold.subHz >= 0.03 && vFold.subHz <= 0.49) {
      const voiceMarks = [
        { f: vFold.subHz, label: isPlain ? 'voice' : `V/2^${vFold.octaves}` },
        ...(vFold.sub2Hz <= 0.49 ? [{ f: vFold.sub2Hz, label: isPlain ? 'voice×2' : `2·V/2^${vFold.octaves}` }] : [])
      ];
      voiceMarks.forEach((vmItem, idx) => {
        const vx = freqToX(vmItem.f);
        ctx.beginPath();
        ctx.setLineDash([4, 2]);
        ctx.moveTo(vx, padT);
        ctx.lineTo(vx, padT + plotH);
        ctx.strokeStyle = '#e879f9';
        ctx.lineWidth = idx === 0 ? 1.5 : 1.0;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#e879f9';
        ctx.font = '9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(vmItem.label, vx, padT + 11);
      });
    }

    ctx.fillStyle = pal.axis;
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    [0.05, 0.1, 0.2, 0.3, 0.4, 0.5].forEach(f => {
      ctx.fillText(isPlain ? `${Math.round(f * 60)}/min` : `${f.toFixed(2)}Hz`, freqToX(f), height - 7);
    });
    ctx.textAlign = 'left';
  }, []);

  // Trend strip: Integer vs Φ vs Control (0–100) over the last 5 minutes
  const drawTrend = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, width, height);
      const padL = 32;
      const padR = 10;
      const padT = 10;
      const padB = 18;
      const plotW = width - padL - padR;
      const plotH = height - padT - padB;

      ctx.strokeStyle = palette.grid;
      ctx.fillStyle = palette.axis;
      ctx.font = '9px monospace';
      ctx.textAlign = 'right';
      [0, 50, 100].forEach(v => {
        const y = padT + plotH - (v / 100) * plotH;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.fillText(`${v}`, padL - 4, y + 3);
      });
      ctx.textAlign = 'center';
      ctx.fillText(plain ? '5 min ago' : '−5 min', padL + 18, height - 5);
      ctx.fillText('now', padL + plotW - 10, height - 5);

      if (trend.length < 2) {
        ctx.fillText(plain ? 'Your trend starts in a few seconds…' : 'Collecting trend (one point every 2 s)...', padL + plotW / 2, padT + plotH / 2);
        return;
      }
      const tEnd = trend[trend.length - 1].t;
      const tx = (t: number) => padL + plotW - ((tEnd - t) / TREND_WINDOW_S) * plotW;
      const line = (key: keyof TrendSample, color: string, dash: number[] = []) => {
        ctx.beginPath();
        ctx.setLineDash(dash);
        trend.forEach((s, i) => {
          const x = tx(s.t);
          const y = padT + plotH - (Math.max(0, Math.min(100, s[key] as number)) / 100) * plotH;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      };
      line('control', palette.muted, [2, 3]);
      line('integer', '#38bdf8');
      line('phi', '#f59e0b');
    },
    [palette, trend, plain]
  );

  const takeSnapshot = () => {
    const hd = heartDna;
    setSnapshots(prev => [
      ...prev,
      {
        timestamp: new Date().toISOString(),
        fundamentalHz: hd.fundamentalHz,
        integerLock: hd.integerHarmonicLock,
        phiLock: hd.phiCascadeLock,
        controlLock: hd.controlLock ?? 0,
        phiAdvantage: hd.phiAdvantage ?? 0,
        phiZScore: hd.phiZScore ?? 0,
        phiPValue: hd.phiPValue ?? 1,
        couplingIndex: hd.conformationalCouplingIndex,
        fundamentalSnr: hd.fundamentalSnr ?? 0,
        peakPowerFraction: hd.peakPowerFraction ?? 0,
        measuredPhiRatio: hd.measuredPhiRatio,
        peakQuefrency: hd.peakQuefrency,
        coherence: hd.spectralCoherence,
        dominantMode: hd.dominantMode,
        confidence: hd.confidence ?? 'LOW'
      }
    ]);
  };

  const exportCsv = () => {
    if (snapshots.length === 0) return;
    const cols = Object.keys(snapshots[0]) as (keyof DnaSnapshot)[];
    const rows = [cols.join(','), ...snapshots.map(s => cols.map(c => String(s[c])).join(','))];
    downloadText(`heart-dna-snapshots-${Date.now()}.csv`, rows.join('\n'), 'text/csv');
  };

  const exportJson = () => {
    if (snapshots.length === 0) return;
    downloadText(
      `heart-dna-snapshots-${Date.now()}.json`,
      JSON.stringify({ module: 'heart_dna', controlRatios: CONTROL_RATIOS, snapshots, trend }, null, 2),
      'application/json'
    );
  };

  const phiAdv = heartDna.phiAdvantage ?? 0;
  const control = heartDna.controlLock ?? 0;
  const phiZ = heartDna.phiZScore ?? 0;
  const phiP = heartDna.phiPValue ?? 1;
  const surrSig = Boolean(heartDna.surrogateSignificant);

  const tiles = useMemo<
    { label: string; value: string; unit: string; sub: string; color: string; prov: MetricProvenance }[]
  >(() => {
    const coupling = fmt(heartDna.conformationalCouplingIndex);
    const f0 = heartDna.fundamentalHz > 0 ? heartDna.fundamentalHz.toFixed(3) : '--';
    const bpmEquivalent = heartDna.fundamentalHz > 0 ? (heartDna.fundamentalHz * 60).toFixed(1) : '--';
    const advStr = `${phiAdv >= 0 ? '+' : ''}${phiAdv.toFixed(0)}`;
    const zStr = `${phiZ >= 0 ? '+' : ''}${phiZ.toFixed(1)}σ`;
    const pStr = phiP < 0.05 ? `p=${phiP.toFixed(3)} · sig` : `p=${phiP.toFixed(2)} · chance`;

    if (lens === 'INTUITIVE') {
      return [
        { label: 'Harmony', value: coupling, unit: '%', sub: modeLabel, color: modeColor, prov: 'EXPLORATORY' },
        { label: 'Rhythm pace', value: bpmEquivalent, unit: '/min', sub: 'Aim for about 6', color: '#34d399', prov: 'MEASURED' },
        { label: 'Even overtones', value: fmt(heartDna.integerHarmonicLock), unit: '%', sub: '2× and 3× echoes', color: '#38bdf8', prov: 'MEASURED' },
        { label: 'Golden overtones', value: fmt(heartDna.phiCascadeLock), unit: '%', sub: '1.618× echoes', color: '#f59e0b', prov: 'MEASURED' },
        {
          label: 'Clears chance?',
          value: surrSig ? 'Yes' : phiAdv >= 10 ? 'Borderline' : 'No',
          unit: '',
          sub: `Null test ${zStr} (${phiP < 0.05 ? 'unlikely random' : 'within random'})`,
          color: surrSig ? '#34d399' : '#94a3b8',
          prov: 'MODEL'
        },
        { label: 'Signal clarity', value: confidence === 'HIGH' ? 'Clear' : confidence === 'MODERATE' ? 'Fair' : 'Faint', unit: '', sub: 'How strong your main rhythm is', color: confidenceColor, prov: 'MEASURED' }
      ];
    }
    if (lens === 'FRONTIER') {
      return [
        { label: 'Conformational Coupling', value: coupling, unit: '%', sub: modeLabel, color: modeColor, prov: 'EXPLORATORY' },
        { label: 'Mayer Carrier f₀', value: f0, unit: 'Hz', sub: 'Rein–McCraty band 0.10', color: '#34d399', prov: 'MEASURED' },
        { label: 'Fourier Braid', value: fmt(heartDna.integerHarmonicLock), unit: '%', sub: '2f₀ + 3f₀ SNR', color: '#38bdf8', prov: 'MEASURED' },
        { label: 'Φ Cascade', value: fmt(heartDna.phiCascadeLock), unit: '%', sub: `Ratio ${heartDna.measuredPhiRatio > 0 ? heartDna.measuredPhiRatio.toFixed(3) : '--'}`, color: '#f59e0b', prov: 'MEASURED' },
        { label: 'Φ Surrogate Null', value: zStr, unit: '', sub: `${pStr} · Δ ${advStr} pts`, color: surrSig ? '#34d399' : '#94a3b8', prov: 'MODEL' },
        { label: 'Cepstral Echo', value: heartDna.peakQuefrency > 0 ? heartDna.peakQuefrency.toFixed(2) : '--', unit: 's', sub: `Gamitude ${cepstrum.gamitude.toFixed(2)}`, color: '#a78bfa', prov: 'MEASURED' }
      ];
    }
    return [
      { label: 'Coupling Index', value: coupling, unit: '%', sub: modeLabel, color: modeColor, prov: 'EXPLORATORY' },
      { label: 'Fundamental f₀', value: f0, unit: 'Hz', sub: `SNR ${fmt(heartDna.fundamentalSnr, 1)}× · ${confidence}`, color: confidenceColor, prov: 'MEASURED' },
      { label: 'Integer Lock', value: fmt(heartDna.integerHarmonicLock), unit: '%', sub: `2f₀/3f₀ · z ${fmt(heartDna.integerZScore, 1)}`, color: '#38bdf8', prov: 'MEASURED' },
      { label: 'Φ Lock', value: fmt(heartDna.phiCascadeLock), unit: '%', sub: `Ratio ${heartDna.measuredPhiRatio > 0 ? heartDna.measuredPhiRatio.toFixed(3) : '--'}`, color: '#f59e0b', prov: 'MEASURED' },
      { label: 'Φ vs Null (40×)', value: zStr, unit: '', sub: `${pStr} · ctrl ${control.toFixed(0)}%`, color: surrSig ? '#34d399' : '#94a3b8', prov: 'MODEL' },
      { label: 'Peak Power', value: fmt(heartDna.peakPowerFraction), unit: '%', sub: '±0.015 Hz of f₀ / 0.04–0.40 Hz', color: '#22d3ee', prov: 'MEASURED' }
    ];
  }, [lens, heartDna, modeLabel, modeColor, phiAdv, phiZ, phiP, surrSig, control, confidence, confidenceColor, cepstrum.gamitude]);

  const coaching = useMemo(() => {
    const f0 = heartDna.fundamentalHz;
    if (heartDna.dominantMode === 'CALIBRATING') {
      return lens === 'INTUITIVE'
        ? 'Sit still and breathe gently. The helix fills in once about a minute of rhythm is collected.'
        : 'Awaiting ≥10 spectral bins and a fundamental above 0.02 Hz.';
    }
    if (lens === 'INTUITIVE') {
      if (f0 > 0.12) return 'Slow your breathing a little: try 5 seconds in, 5 seconds out.';
      if (f0 > 0 && f0 < 0.08) return 'Your rhythm is slower than the sweet spot. Breathe a touch quicker.';
      if (surrSig) return 'Your golden-ratio echoes clear the random null test (p < 0.05). Keep this easy pace.';
      return 'Good pace. Keep it smooth and even and watch the colored rungs brighten.';
    }
    if (lens === 'FRONTIER') {
      return surrSig
        ? `Φ cascade clears the 40-draw spectral null test (z = ${phiZ.toFixed(1)}, p = ${phiP.toFixed(3)}): candidate non-integer braid. Log a snapshot for longitudinal review.`
        : `Φ cascade within spectral null (z = ${phiZ.toFixed(1)}, p = ${phiP.toFixed(2)}). Integer/Fourier coupling dominates the conformational read.`;
    }
    return `f₀ ${f0.toFixed(3)} Hz · Integer ${heartDna.integerHarmonicLock.toFixed(0)}% · Φ ${heartDna.phiCascadeLock.toFixed(0)}% (z = ${phiZ.toFixed(1)}, p = ${phiP.toFixed(3)} vs 40-draw null ${fmt(heartDna.surrogateNullMean)}%) · ${surrSig ? 'clears p < 0.05 threshold' : 'within random spectral null'}.`;
  }, [lens, heartDna, phiZ, phiP, surrSig]);

  const btnBase = 'flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-mono border transition-colors';
  const btnIdle = isDarkMode
    ? 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
    : 'bg-white border-slate-300 text-slate-600 hover:text-slate-900';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={plain ? 'Heart Rhythm Braid' : 'Heart–DNA 3D Harmonic Coupler'}
      subtitle={plain ? 'Hidden patterns in your heartbeat, drawn as a braid' : 'B-DNA Conformational Resonance · Integer vs. Φ Golden Cascade · Cepstrum'}
      icon={<Dna size={16} />}
      isMinimized={isMinimized}
      isPowered={isPowered}
      onToggleMinimize={onToggleMinimize}
      onTogglePower={onTogglePower}
      onOpenInfo={onOpenInfo}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isDragOver={isDragOver}
      mode={mode}
      isDarkMode={isDarkMode}
      headerContent={
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="text-slate-400">
            {plain ? 'Pace ' : 'f₀ '}<strong className="text-emerald-300 tabular-nums">{heartDna.fundamentalHz > 0 ? (plain ? `${(heartDna.fundamentalHz * 60).toFixed(1)}/min` : `${heartDna.fundamentalHz.toFixed(3)} Hz`) : '--'}</strong>
          </span>
          <span className="text-slate-600">·</span>
          <span style={{ color: modeColor }} className="font-semibold">{modeLabel}</span>
          <span
            className="px-1.5 py-0.5 rounded border text-[10px]"
            style={{ color: confidenceColor, borderColor: `${confidenceColor}66` }}
            title={plain ? 'How clear your main rhythm is' : 'Confidence from f₀ signal-to-noise ratio'}
          >
            {confidence}
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* 3D B-DNA helix: each rung is one spectral slice (bottom 0.03 Hz → top 0.45 Hz) */}
        <ThreeStage
          onInit={handleInitHelix}
          cameraPosition={[0, 0.2, 5.2]}
          cameraTarget={[0, 0, 0]}
          backgroundHex={0x070a10}
          fogDensity={0.035}
          isMinimized={isMinimized}
          isPowered={isPowered}
          heightClass="h-[320px]"
          specLabel={
            plain
              ? `HARMONY ${heartDna.conformationalCouplingIndex.toFixed(0)}% · GOLDEN ${heartDna.phiCascadeLock.toFixed(0)}% · EVEN ${heartDna.integerHarmonicLock.toFixed(0)}%`
              : `COUPLING ${heartDna.conformationalCouplingIndex.toFixed(0)}% · Φ ${heartDna.phiCascadeLock.toFixed(0)}% · 2f/3f ${heartDna.integerHarmonicLock.toFixed(0)}% · CONTROL ${control.toFixed(0)}%`
          }
          controlsDock={
            <>
              <button
                type="button"
                onClick={() => setShowFieldShell(v => !v)}
                className={`${btnBase} ${
                  showFieldShell
                    ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Waves size={12} />
                <span>{plain ? 'Glow shell' : 'Standing-Wave Shell'}</span>
              </button>
              <button
                type="button"
                onClick={() => setMotionOn(v => !v)}
                className={`${btnBase} bg-slate-900 border-slate-700 text-slate-300 hover:text-white`}
                title={plain ? 'Stop the braid moving' : 'Freeze all helix motion'}
              >
                {motionOn ? <Pause size={12} /> : <Play size={12} />}
                <span>{motionOn ? 'Slow motion' : 'Still'}</span>
              </button>
            </>
          }
        />
        <div className="flex flex-wrap gap-3 text-[10px] font-mono text-slate-500 -mt-2">
          <span>{plain ? 'Each rung is one rhythm speed, slow at the bottom, fast at the top. Brighter = stronger.' : 'Rungs = live spectrum, 0.03 Hz (bottom) → 0.45 Hz (top). Brighter = more power.'}</span>
          <span className="text-emerald-400">■ {plain ? 'main rhythm' : 'f₀'}</span>
          <span className="text-sky-400">■ {plain ? 'even echoes' : '2f₀/3f₀'}</span>
          <span className="text-amber-400">■ {plain ? 'golden echoes' : 'Φf₀/Φ²f₀'}</span>
        </div>

        {/* Coaching line (lens-aware) */}
        <div
          className={`text-[12px] leading-relaxed px-3 py-2 rounded-lg border ${
            isDarkMode ? 'bg-slate-900/60 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          {coaching}
        </div>

        {/* Spectrum / Cepstrum / 7-Band switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-mono text-slate-400">
            {plain
              ? 'Blue: even echoes · Gold: golden echoes · Grey: random check'
              : 'Cyan: integer 2f₀/3f₀ · Amber: Φ cascade · Grey dotted: control ratios'}
            {voiceFold && showVoiceOverlay && (
              <span className="text-fuchsia-400 ml-2">
                · {plain ? `Voice ${voiceFold.voiceF0Hz.toFixed(0)} Hz` : `Voice ${voiceFold.voiceF0Hz.toFixed(1)} Hz → ${voiceFold.subHz.toFixed(3)} Hz`}
                {voiceFold.matchPct !== null ? ` (${voiceFold.matchPct}% match)` : ''}
              </span>
            )}
          </span>
          <div className="flex items-center gap-2">
            {viewMode === 'SPECTRUM' && voiceFold && (
              <button
                type="button"
                onClick={() => setShowVoiceOverlay(v => !v)}
                className={`${btnBase} ${
                  showVoiceOverlay
                    ? 'bg-fuchsia-500/15 border-fuchsia-400/40 text-fuchsia-300'
                    : btnIdle
                }`}
                title="Overlay live microphone vocal pitch folded by octaves onto the HRV spectrum"
              >
                <Mic size={11} />
                <span>{plain ? 'Voice' : 'Voice Overlay'}</span>
              </button>
            )}
            {viewMode === 'SPECTRUM' && (
              <button type="button" onClick={() => setLogScale(v => !v)} className={`${btnBase} ${btnIdle}`}>
                {plain ? (logScale ? 'Show small peaks' : 'Show big peaks') : logScale ? 'Log (dB)' : 'Linear'}
              </button>
            )}
            <div
              className={`inline-flex items-center p-0.5 rounded-lg border text-[11px] font-mono ${
                isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-300'
              }`}
            >
              {([
                { id: 'SPECTRUM', label: plain ? 'Echoes' : 'Φ vs 2f/3f PSD' },
                { id: 'CEPSTRUM', label: plain ? 'Repeats' : 'Cepstrum' },
                { id: 'BANDS', label: plain ? '7 Zones' : '7-Band Power' }
              ] as const).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewMode(tab.id)}
                  className={`px-2.5 py-1 rounded transition-colors ${
                    viewMode === tab.id
                      ? isDarkMode ? 'bg-slate-800 text-cyan-300' : 'bg-slate-100 text-cyan-700'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={`w-full h-48 rounded-xl overflow-hidden border ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
          <CanvasStage
            onDraw={drawSpectralPlot}
            mode="continuous"
            maxFps={60}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Live HRV FFT harmonic spectrum comparing integer overtones, golden ratio cascade and control ratios"
          />
        </div>

        {/* Φ vs Integer vs Control trend */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>
              {lens === 'INTUITIVE' ? 'Last 5 minutes: which overtones are rising?' : 'Lock trend · 5 min'}
            </span>
            <span className="flex gap-3">
              <span className="text-sky-400">— {plain ? 'Even' : 'Integer'}</span>
              <span className="text-amber-400">— {plain ? 'Golden' : 'Φ'}</span>
              <span className="text-slate-500">┄ {plain ? 'Random check' : 'Control'}</span>
            </span>
          </div>
          <div className={`w-full h-28 rounded-xl overflow-hidden border ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200'}`}>
            <CanvasStage
              onDraw={drawTrend}
              mode="ondemand"
              redrawKey={`${trend.length}-${trend[trend.length - 1]?.t ?? 0}-${isDarkMode}-${lens}`}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel="Five minute trend of integer, golden ratio and control harmonic lock"
            />
          </div>
        </div>

        {/* Telemetry readouts (lens-aware + provenance) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {tiles.map(t => (
            <MetricReadout
              key={t.label}
              label={t.label}
              value={t.value}
              unit={t.unit}
              sublabel={t.sub}
              provenance={t.prov}
              accentColor={t.color}
              isDarkMode={isDarkMode}
            />
          ))}
        </div>

        {/* Snapshot & export */}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={takeSnapshot} className={`${btnBase} ${btnIdle}`} disabled={heartDna.dominantMode === 'CALIBRATING'}>
            <Camera size={12} />
            <span>Snapshot</span>
          </button>
          <button type="button" onClick={exportCsv} className={`${btnBase} ${btnIdle}`} disabled={snapshots.length === 0}>
            <Download size={12} />
            <span>{plain ? 'Spreadsheet' : 'CSV'}</span>
          </button>
          <button type="button" onClick={exportJson} className={`${btnBase} ${btnIdle}`} disabled={snapshots.length === 0}>
            <Download size={12} />
            <span>{plain ? 'File' : 'JSON'}</span>
          </button>
          {snapshots.length > 0 && (
            <button type="button" onClick={() => setSnapshots([])} className={`${btnBase} ${btnIdle}`} title="Clear this session's snapshots">
              <Trash2 size={12} />
              <span>Clear</span>
            </button>
          )}
          <span className="text-[11px] font-mono text-slate-500">
            {snapshots.length} snapshot{snapshots.length === 1 ? '' : 's'} this session
          </span>
        </div>

        <DualLensPanel
          classicalTitle="Empirical Spectral Overtones vs. Chance Baseline"
          classicalBody="Each target frequency (2f₀, 3f₀, Φf₀, Φ²f₀) is scored by its peak power above the median spectral noise floor, inside non-overlapping search windows, so one peak can never count twice. The same score is computed at arbitrary control ratios (1.30, 1.85, 2.30 × f₀). Golden-ratio structure is only claimed when Φ beats that control baseline by ≥15 points with a strong fundamental. Cepstral quefrency (inverse FFT of the log spectrum) reveals hidden periodic echoes."
          classicalFormula="Lock(f) = clamp(log₁₀(P_peak(f) / P_median), 0, 1) · Integer: f = n·f₀ · Φ: f = Φᵏ·f₀ · C(q) = |IFFT(log|FFT(RR)|)|"
          frontierTitle="Rein & McCraty Heart–DNA & Liquid-Crystalline Resonance"
          frontierBody="Oschman & Oschman (2015) highlight Rein & McCraty's UV-spectroscopy studies exploring whether highly coherent cardiac rhythms (~0.10 Hz) correlate with conformational winding/unwinding changes in DNA molecules via non-classical scalar or liquid-crystalline matrix coupling (Mae-Wan Ho). These are exploratory hypotheses, not established physiology. This instrument visualizes conformational coupling transparently alongside exact integer, Φ and control-ratio spectral measurements."
          frontierCitation="Rein G & McCraty R (1993–2003), HeartMath Research · Ho MW (2008) · Oschman & Oschman (2015), J Vortex Sci Technol 2:121"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
