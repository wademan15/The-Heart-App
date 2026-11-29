import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Orbit, Camera, Snowflake, Spline, Box, RotateCw } from 'lucide-react';
import { LorenzMetrics, TakensInfoFlowMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import {
  analyzeTakens,
  createSurrogateJob,
  DwellGate,
  MIN_ANALYSIS_BEATS,
  softCompress,
  StateGate,
  SURROGATE_COUNT,
  SurrogateResult,
  TakensState,
  TakensWindow,
  TauSetting,
  updateViewFrame,
  ViewFrame
} from '../../services/takensAnalytics';

interface LorenzModuleProps {
  id: string;
  index: number;
  metrics: LorenzMetrics;
  takensInfoFlow?: TakensInfoFlowMetrics;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

type ViewMode = '3d' | 'xy' | 'xz';
type ColorMode = 'infoFlow' | 'scalingAlpha' | 'age' | 'accel';
type Verdict = 'PENDING' | 'DETECTED' | 'POSSIBLE' | 'NOT_DETECTED';

interface GhostBaseline {
  rr: number[];
  tau: number;
  d2: number | null;
  id: number;
}

interface LiveView {
  version: string;
  settingsKey: string;
  rr: number[];
  tau: number;
  frame: ViewFrame;
  colorMode: ColorMode;
  showRibbon: boolean;
  showGrid: boolean;
  autoOrbit: boolean;
  ghost: GhostBaseline | null;
  infoFlow?: TakensInfoFlowMetrics;
}

interface Summary {
  ready: boolean;
  beatsAvailable: number;
  beatsUsed: number;
  tau: number;
  tauMethod: string;
  d2: number | null;
  d2R2: number;
  npe: number;
  predictability: number;
  lle: number | null;
  sdRR: number;
  state: TakensState;
}

const EMPTY_SUMMARY: Summary = {
  ready: false,
  beatsAvailable: 0,
  beatsUsed: 0,
  tau: 1,
  tauMethod: '',
  d2: null,
  d2R2: 0,
  npe: 1,
  predictability: 0,
  lle: null,
  sdRR: 0,
  state: 'CALIBRATING'
};

const MAX_POINTS = 256;
/** Scene units that the frame's robust scale maps to; beyond it points are soft-compressed. */
const KNEE = 1.2;
const CAGE = 1.6;
/** Re-run the fast statistics every N new beats, the surrogate test every M. */
const ANALYSIS_EVERY_BEATS = 4;
const SURROGATE_EVERY_BEATS = 16;

const STATE_ACCENT: Record<TakensState, string> = {
  ORBIT: '#22d3ee',
  STRUCTURED: '#34d399',
  DIFFUSE: '#a78bfa',
  CALIBRATING: '#94a3b8'
};

const STATE_LABEL: Record<ScienceLens, Record<TakensState, string>> = {
  INTUITIVE: {
    ORBIT: 'Flowing loop',
    STRUCTURED: 'Patterned weave',
    DIFFUSE: 'Open cloud',
    CALIBRATING: 'Settling in'
  },
  CLASSICAL: {
    ORBIT: 'LOW-DIM ORBIT',
    STRUCTURED: 'STRUCTURED',
    DIFFUSE: 'DIFFUSE',
    CALIBRATING: 'CALIBRATING'
  },
  FRONTIER: {
    ORBIT: 'LIMIT CYCLE',
    STRUCTURED: 'STRUCTURED ATTRACTOR',
    DIFFUSE: 'HIGH-DIM CLOUD',
    CALIBRATING: 'CALIBRATING'
  }
};

const COACHING: Record<ScienceLens, Record<TakensState, string>> = {
  INTUITIVE: {
    CALIBRATING:
      'Sit still and breathe normally. The shape needs about 64 heartbeats, roughly a minute, before it can be read.',
    ORBIT:
      'Your beats are tracing a clean loop. That is your breathing rhythm steering your heart. Keep the same slow, even pace.',
    STRUCTURED:
      'The shape has a clear pattern with some natural wander. Slowing your breath to about six per minute usually draws it into a loop.',
    DIFFUSE:
      'The beats fill the space like a cloud, which is normal at rest. Try slow, even breathing and watch whether a loop starts to form.'
  },
  CLASSICAL: {
    CALIBRATING:
      'Collecting beats. Delay, correlation dimension and the surrogate test start at 64 artifact-corrected RR intervals.',
    ORBIT:
      'D₂ below 1.6: the delay vectors lie close to a one-dimensional closed orbit, the signature of a single dominant oscillation such as paced respiratory sinus arrhythmia.',
    STRUCTURED:
      'D₂ between 1.6 and 2.3: the cloud is thinner than its three-dimensional embedding, so a few coupled rhythms are shaping the beat series.',
    DIFFUSE:
      'D₂ above 2.3: the vectors fill the embedding space much as coloured noise would. Read the surrogate test before calling it structure.'
  },
  FRONTIER: {
    CALIBRATING:
      'Reconstructing the attractor. At least 64 beats are needed before its geometry can be estimated.',
    ORBIT:
      'The reconstructed flow has collapsed toward a limit cycle: one entrained oscillator dominates, as in cardiorespiratory resonance.',
    STRUCTURED:
      'A low-dimensional attractor with residual wander: several interacting control loops, none fully entrained.',
    DIFFUSE:
      'Many weakly coupled degrees of freedom. In three embedding dimensions this cannot be told apart from stochastic drive without the surrogate test.'
  }
};

const VERDICT_TOOLTIP =
  'Compares how predictable your real beats are against 19 look-alike series with the same spectrum and value distribution but no other structure. A pass means "not just filtered noise". A steady breathing rhythm passes too, so it is not proof of chaos. Shown as confirmed only after two passes in a row.';

const hexColor = (hex: string) => new THREE.Color(hex);

/** One CSS colour for a point, shared by the 2D views and the legend. */
const PALETTE = {
  old: '#27507a',
  mid: '#22d3ee',
  fresh: '#fbbf24',
  decel: '#38bdf8',
  accel: '#fbbf24',
  steady: '#94a3b8',
  outlier: '#fb7185',
  ghost: '#a78bfa'
};

function lerpHex(a: string, b: string, t: number): [number, number, number] {
  const pa = [parseInt(a.slice(1, 3), 16), parseInt(a.slice(3, 5), 16), parseInt(a.slice(5, 7), 16)];
  const pb = [parseInt(b.slice(1, 3), 16), parseInt(b.slice(3, 5), 16), parseInt(b.slice(5, 7), 16)];
  return [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t];
}

/** sRGB 0–255 colour of delay vector i (0 = oldest) out of n. */
function pointRgb(
  rr: number[],
  start: number,
  i: number,
  n: number,
  colorMode: ColorMode,
  isOutlier: boolean,
  infoFlow?: TakensInfoFlowMetrics
): [number, number, number] {
  if (isOutlier) return lerpHex(PALETTE.outlier, PALETTE.outlier, 0);
  const age = n > 1 ? i / (n - 1) : 1;
  if (colorMode === 'infoFlow' && infoFlow?.ready && infoFlow.pointDeltaI.length > 0) {
    const idx = Math.min(infoFlow.pointDeltaI.length - 1, Math.round((i / Math.max(1, n - 1)) * (infoFlow.pointDeltaI.length - 1)));
    const dI = infoFlow.pointDeltaI[idx] ?? 0;
    const mag = Math.min(1, Math.abs(dI) / 1.5);
    if (dI > 0.05) return lerpHex('#f59e0b', '#fb7185', mag); // Positive creation (perturbation)
    if (dI < -0.05) return lerpHex('#22d3ee', '#2dd4bf', mag); // Negative dissipation (relaxation)
    return lerpHex('#64748b', '#94a3b8', 0.5);
  }
  if (colorMode === 'scalingAlpha' && infoFlow?.ready && infoFlow.pointAlphas.length > 0) {
    const idx = Math.min(infoFlow.pointAlphas.length - 1, Math.round((i / Math.max(1, n - 1)) * (infoFlow.pointAlphas.length - 1)));
    const a = infoFlow.pointAlphas[idx] ?? 1.5;
    if (a < 0.85) return lerpHex('#fb7185', '#f43f5e', 0.8); // Ectopic / isolated cluster
    const norm = Math.max(0, Math.min(1, (a - 0.85) / 1.8));
    return lerpHex('#a78bfa', '#22d3ee', norm); // Sinus core scaling index
  }
  if (colorMode === 'age' || colorMode === 'infoFlow' || colorMode === 'scalingAlpha') {
    return age < 0.65
      ? lerpHex(PALETTE.old, PALETTE.mid, age / 0.65)
      : lerpHex(PALETTE.mid, PALETTE.fresh, (age - 0.65) / 0.35);
  }
  const delta = rr[start + i + 1] - rr[start + i];
  const base = delta > 2 ? PALETTE.decel : delta < -2 ? PALETTE.accel : PALETTE.steady;
  const dim = 0.4 + 0.6 * age;
  const c = lerpHex(base, base, 0);
  return [c[0] * dim, c[1] * dim, c[2] * dim];
}

function niceStep(span: number): number {
  const steps = [5, 10, 20, 25, 50, 100, 200, 250, 500];
  for (const s of steps) if (span / s <= 5) return s;
  return 1000;
}

function downloadSnapshot(source: HTMLCanvasElement, lines: string[]) {
  const pad = Math.round(source.width * 0.02);
  const lineH = Math.max(18, Math.round(source.width * 0.022));
  const footer = lineH * lines.length + pad * 2;
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height + footer;
  const ctx = out.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#07090e';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(source, 0, 0);
  ctx.font = `${Math.round(lineH * 0.72)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textBaseline = 'top';
  lines.forEach((line, i) => {
    ctx.fillStyle = i === 0 ? '#e2e8f0' : '#94a3b8';
    ctx.fillText(line, pad, source.height + pad + i * lineH);
  });
  const a = document.createElement('a');
  a.href = out.toDataURL('image/png');
  a.download = `takens-attractor-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
  a.click();
}

/**
 * Takens Phase-Space Attractor (module id `lorenz`).
 * Delay embedding (RRₙ, RRₙ₊τ, RRₙ₊₂τ) of the artifact-corrected beat series.
 * The picture only changes when a beat arrives; statistics refresh every few
 * beats and the state label is gated by hysteresis, so nothing flickers.
 */
export const LorenzModule: React.FC<LorenzModuleProps> = ({
  id,
  index,
  metrics,
  takensInfoFlow,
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
  const lens: ScienceLens = globalLens;

  const [view, setView] = useState<ViewMode>('3d');
  const [windowBeats, setWindowBeats] = useState<TakensWindow>(128);
  const [tauSetting, setTauSetting] = useState<TauSetting>('auto');
  const [colorMode, setColorMode] = useState<ColorMode>('infoFlow');
  const [showRibbon, setShowRibbon] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [ghost, setGhost] = useState<GhostBaseline | null>(null);
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [surrogate, setSurrogate] = useState<SurrogateResult | null>(null);
  const [verdict, setVerdict] = useState<Verdict>('PENDING');

  // ── Beat series (rebuilt from the worker's τ=1 triplets) ──────────────────
  const pts = metrics.points || [];
  const lastPt = pts.length ? pts[pts.length - 1] : null;
  const signature = lastPt ? `${pts.length}:${lastPt.x}:${lastPt.y}:${lastPt.z}` : '';
  const rr = useMemo(() => {
    if (!pts.length) return [] as number[];
    const out = new Array<number>(pts.length + 2);
    for (let i = 0; i < pts.length; i++) out[i] = pts[i].x;
    out[pts.length] = pts[pts.length - 1].y;
    out[pts.length + 1] = pts[pts.length - 1].z;
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  // ── Analysis cadence ──────────────────────────────────────────────────────
  const stateGate = useRef(new StateGate(3, 0.12));
  const tauGate = useRef(new DwellGate<number>(1, 5));
  const cadence = useRef({
    settingsKey: '',
    beatsSinceAnalysis: 0,
    beatsSinceSurrogate: 0,
    analysed: false,
    surrogateTau: 0,
    lastSignificant: false,
    haveSurrogate: false
  });
  const surrogateTimer = useRef(0);

  const cancelSurrogate = useCallback(() => {
    if (surrogateTimer.current) {
      window.clearTimeout(surrogateTimer.current);
      surrogateTimer.current = 0;
    }
  }, []);

  useEffect(() => cancelSurrogate, [cancelSurrogate]);

  useEffect(() => {
    const c = cadence.current;
    const settingsKey = `${windowBeats}|${tauSetting}`;
    const settingsChanged = settingsKey !== c.settingsKey;

    if (rr.length < 3) {
      if (c.analysed || settingsChanged) {
        cancelSurrogate();
        stateGate.current.reset();
        c.settingsKey = settingsKey;
        c.analysed = false;
        c.haveSurrogate = false;
        c.lastSignificant = false;
        setSummary(EMPTY_SUMMARY);
        setSurrogate(null);
        setVerdict('PENDING');
      }
      return;
    }

    if (settingsChanged) {
      cancelSurrogate();
      stateGate.current.reset();
      c.settingsKey = settingsKey;
      c.analysed = false;
      c.haveSurrogate = false;
      c.lastSignificant = false;
      setSurrogate(null);
      setVerdict('PENDING');
    }

    c.beatsSinceAnalysis++;
    c.beatsSinceSurrogate++;
    if (c.analysed && c.beatsSinceAnalysis < ANALYSIS_EVERY_BEATS) return;
    c.beatsSinceAnalysis = 0;

    let a = analyzeTakens(rr, windowBeats, tauSetting);
    if (!a.ready) {
      c.analysed = false;
      setSummary({ ...EMPTY_SUMMARY, beatsAvailable: rr.length, tau: a.tau, sdRR: a.sdRR });
      return;
    }
    if (tauSetting === 'auto') {
      const gated = tauGate.current.update(a.autoTau, !c.analysed);
      if (gated !== a.tau) a = analyzeTakens(rr, windowBeats, tauSetting, gated);
    }
    c.analysed = true;

    const state = a.d2.valid ? stateGate.current.update(a.d2.d2) : stateGate.current.state;
    setSummary({
      ready: true,
      beatsAvailable: a.beatsAvailable,
      beatsUsed: a.beatsUsed,
      tau: a.tau,
      tauMethod: tauSetting === 'auto' ? a.tauMethod : 'manual',
      d2: a.d2.valid ? a.d2.d2 : null,
      d2R2: a.d2.r2,
      npe: a.npe,
      predictability: a.predictability,
      lle: a.lyapunov.valid ? a.lyapunov.perBeat : null,
      sdRR: a.sdRR,
      state
    });

    const due = !c.haveSurrogate || c.beatsSinceSurrogate >= SURROGATE_EVERY_BEATS || c.surrogateTau !== a.tau;
    if (due && !surrogateTimer.current && a.series) {
      c.beatsSinceSurrogate = 0;
      c.surrogateTau = a.tau;
      const job = createSurrogateJob(a.series, a.tau, a.theiler, SURROGATE_COUNT);
      const pump = () => {
        surrogateTimer.current = 0;
        if (job.step()) {
          surrogateTimer.current = window.setTimeout(pump, 30);
          return;
        }
        const res = job.result();
        if (!res) return;
        const cc = cadence.current;
        setSurrogate(res);
        setVerdict(res.significant ? (cc.lastSignificant ? 'DETECTED' : 'POSSIBLE') : 'NOT_DETECTED');
        cc.lastSignificant = res.significant;
        cc.haveSurrogate = true;
      };
      surrogateTimer.current = window.setTimeout(pump, 30);
    }
  }, [rr, windowBeats, tauSetting, cancelSurrogate]);

  // ── View data ─────────────────────────────────────────────────────────────
  const displayTau = summary.ready ? summary.tau : typeof tauSetting === 'number' ? tauSetting : 1;
  const frameRef = useRef<ViewFrame | null>(null);
  const viewData = useMemo(() => {
    const slice = rr.length > windowBeats ? rr.slice(-windowBeats) : rr;
    if (slice.length < 2) frameRef.current = null;
    const frame = updateViewFrame(frameRef.current, slice);
    frameRef.current = slice.length >= 2 ? frame : null;
    const n = Math.max(0, slice.length - 2 * displayTau);
    let outliers = 0;
    for (let i = 0; i < n; i++) {
      if (
        Math.abs(slice[i] - frame.centre) > frame.scale ||
        Math.abs(slice[i + displayTau] - frame.centre) > frame.scale ||
        Math.abs(slice[i + 2 * displayTau] - frame.centre) > frame.scale
      ) {
        outliers++;
      }
    }
    return { slice, frame, n, outliers };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rr, windowBeats, displayTau]);

  const version = `${signature}|${windowBeats}|${displayTau}|${colorMode}|${ghost?.id ?? 0}|${takensInfoFlow?.occupiedCells ?? 0}`;
  const liveRef = useRef<LiveView>(null as unknown as LiveView);
  liveRef.current = {
    version,
    settingsKey: `${windowBeats}|${displayTau}`,
    rr: viewData.slice,
    tau: displayTau,
    frame: viewData.frame,
    colorMode,
    showRibbon,
    showGrid,
    autoOrbit,
    ghost,
    infoFlow: takensInfoFlow
  };

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const snapshotRef = useRef<((canvas: HTMLCanvasElement) => void) | null>(null);

  // ── 3D scene ──────────────────────────────────────────────────────────────
  const handleInit = useCallback(({ scene, controls, isSoftwareGl }: ThreeSceneHandles) => {
    // Fixed reference frame: cube and the identity diagonal RRₙ = RRₙ₊τ = RRₙ₊₂τ
    const cage = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(CAGE * 2, CAGE * 2, CAGE * 2)),
      new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.45 })
    );
    scene.add(cage);
    const diag = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-CAGE, -CAGE, -CAGE),
        new THREE.Vector3(CAGE, CAGE, CAGE)
      ]),
      new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.45 })
    );
    scene.add(diag);

    // Data group: eased group transform handles re-centring without touching vertices
    const root = new THREE.Group();
    scene.add(root);

    const makeGeo = () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_POINTS * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_POINTS * 3), 3));
      g.setDrawRange(0, 0);
      return g;
    };
    const trajGeo = makeGeo();
    const traj = new THREE.Line(
      trajGeo,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55 })
    );
    traj.frustumCulled = false;
    root.add(traj);

    const cloudGeo = makeGeo();
    const cloud = new THREE.Points(
      cloudGeo,
      new THREE.PointsMaterial({ size: 0.075, vertexColors: true, transparent: true, opacity: 0.95, sizeAttenuation: true })
    );
    cloud.frustumCulled = false;
    root.add(cloud);

    const ghostGeo = new THREE.BufferGeometry();
    ghostGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_POINTS * 3), 3));
    ghostGeo.setDrawRange(0, 0);
    const ghostCloud = new THREE.Points(
      ghostGeo,
      new THREE.PointsMaterial({ size: 0.055, color: hexColor(PALETTE.ghost), transparent: true, opacity: 0.4, sizeAttenuation: true })
    );
    ghostCloud.frustumCulled = false;
    root.add(ghostCloud);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 20, 20),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.3 })
    );
    head.visible = false;
    root.add(head);

    const tmp = new THREE.Color();
    let lastVersion = '';
    let lastSettingsKey = '';
    let count = 0;
    // Frame the buffers were written in, and the (eased) frame on screen
    let cBuf = 850;
    let sBuf = 60;
    let cDisp = 850;
    let sDisp = 60;
    let dispInit = false;
    // Head glide
    let prevHeadRaw: [number, number, number] | null = null;
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    const cur = new THREE.Vector3();
    let glide = 1;

    const setHead = (v: THREE.Vector3) => {
      if (!count) return;
      const tp = trajGeo.attributes.position as THREE.BufferAttribute;
      const cp = cloudGeo.attributes.position as THREE.BufferAttribute;
      tp.setXYZ(count - 1, v.x, v.y, v.z);
      cp.setXYZ(count - 1, v.x, v.y, v.z);
      tp.needsUpdate = true;
      cp.needsUpdate = true;
      head.position.copy(v);
    };

    const rewrite = (L: LiveView) => {
      const { rr: series, tau, frame } = L;
      const total = Math.max(0, series.length - 2 * tau);
      const n = Math.min(MAX_POINTS, total);
      const start = total - n;
      cBuf = frame.centre;
      sBuf = frame.scale;
      if (!dispInit && n > 0) {
        cDisp = cBuf;
        sDisp = sBuf;
        dispInit = true;
      }
      const map = (v: number) => softCompress(((v - cBuf) / sBuf) * KNEE, KNEE, 1.55);

      const tp = trajGeo.attributes.position as THREE.BufferAttribute;
      const tc = trajGeo.attributes.color as THREE.BufferAttribute;
      const cp = cloudGeo.attributes.position as THREE.BufferAttribute;
      const cc = cloudGeo.attributes.color as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) {
        const a = series[start + i];
        const b = series[start + i + tau];
        const c = series[start + i + 2 * tau];
        const x = map(a);
        const y = map(b);
        const z = map(c);
        tp.setXYZ(i, x, y, z);
        cp.setXYZ(i, x, y, z);
        const out =
          Math.abs(a - cBuf) > sBuf || Math.abs(b - cBuf) > sBuf || Math.abs(c - cBuf) > sBuf;
        const rgb = pointRgb(series, start, i, n, L.colorMode, out, L.infoFlow);
        tmp.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
        tc.setXYZ(i, tmp.r, tmp.g, tmp.b);
        cc.setXYZ(i, tmp.r, tmp.g, tmp.b);
      }
      tp.needsUpdate = true;
      tc.needsUpdate = true;
      cp.needsUpdate = true;
      cc.needsUpdate = true;
      trajGeo.setDrawRange(0, n);
      cloudGeo.setDrawRange(0, n);
      count = n;

      const g = L.ghost;
      if (g) {
        const gp = ghostGeo.attributes.position as THREE.BufferAttribute;
        const gTotal = Math.max(0, g.rr.length - 2 * g.tau);
        const gn = Math.min(MAX_POINTS, gTotal);
        const gs = gTotal - gn;
        for (let i = 0; i < gn; i++) {
          gp.setXYZ(i, map(g.rr[gs + i]), map(g.rr[gs + i + g.tau]), map(g.rr[gs + i + 2 * g.tau]));
        }
        gp.needsUpdate = true;
        ghostGeo.setDrawRange(0, gn);
      } else {
        ghostGeo.setDrawRange(0, 0);
      }

      head.visible = n > 0;
      if (n > 0) {
        const hi = start + n - 1;
        to.set(map(series[hi]), map(series[hi + tau]), map(series[hi + 2 * tau]));
        const sameSettings = L.settingsKey === lastSettingsKey;
        if (prevHeadRaw && sameSettings) {
          from.set(map(prevHeadRaw[0]), map(prevHeadRaw[1]), map(prevHeadRaw[2]));
          glide = from.distanceToSquared(to) > 1e-8 ? 0 : 1;
        } else {
          glide = 1;
        }
        setHead(glide < 1 ? from : to);
        head.scale.setScalar(1);
        prevHeadRaw = [series[hi], series[hi + tau], series[hi + 2 * tau]];
      } else {
        prevHeadRaw = null;
        dispInit = false;
      }
      lastSettingsKey = L.settingsKey;
    };

    return {
      onFrame: (dt: number, _elapsed: number, handles: ThreeSceneHandles) => {
        const L = liveRef.current;
        cage.visible = L.showGrid;
        diag.visible = L.showGrid;
        traj.visible = L.showRibbon;
        controls.autoRotate = L.autoOrbit && !isSoftwareGl;
        controls.autoRotateSpeed = 0.25;

        if (L.version !== lastVersion) {
          lastVersion = L.version;
          rewrite(L);
        }

        // The new beat glides from the previous head position; one soft swell per beat
        if (glide < 1 && count > 0) {
          glide = Math.min(1, glide + dt / 0.5);
          const e = glide * glide * (3 - 2 * glide);
          cur.lerpVectors(from, to, e);
          setHead(cur);
          head.scale.setScalar(1 + 0.12 * Math.sin(Math.PI * glide));
        }

        // Slow re-centring / re-scaling as a group transform (no vertex rewrites)
        if (dispInit) {
          const a = 1 - Math.exp(-dt / 0.7);
          cDisp += (cBuf - cDisp) * a;
          sDisp += (sBuf - sDisp) * a;
          const off = ((cBuf - cDisp) / sDisp) * KNEE;
          root.scale.setScalar(sBuf / sDisp);
          root.position.set(off, off, off);
        }

        if (snapshotRef.current) {
          const cb = snapshotRef.current;
          snapshotRef.current = null;
          handles.renderer.render(handles.scene, handles.camera);
          cb(handles.renderer.domElement);
        }
      }
    };
  }, []);

  // ── 2D slices ─────────────────────────────────────────────────────────────
  const draw2D = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      const L = liveRef.current;
      const lagMul = view === 'xz' ? 2 : 1;
      ctx.fillStyle = '#07090e';
      ctx.fillRect(0, 0, width, height);

      const padL = 46;
      const padB = 30;
      const padT = 12;
      const padR = 12;
      const size = Math.max(40, Math.min(width - padL - padR, height - padT - padB));
      const x0 = padL + (width - padL - padR - size) / 2;
      const y0 = padT;
      const { centre, scale } = L.frame;
      const toU = (v: number) => softCompress(((v - centre) / scale) * KNEE, KNEE, 1.55);
      const px = (v: number) => x0 + ((toU(v) + CAGE) / (2 * CAGE)) * size;
      const py = (v: number) => y0 + size - ((toU(v) + CAGE) / (2 * CAGE)) * size;

      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.lineWidth = 1;
      if (L.showGrid) {
        const step = niceStep(2 * scale);
        ctx.strokeStyle = 'rgba(51,65,85,0.55)';
        ctx.fillStyle = '#64748b';
        const first = Math.ceil((centre - scale) / step) * step;
        for (let v = first; v <= centre + scale; v += step) {
          const gx = Math.round(px(v)) + 0.5;
          const gy = Math.round(py(v)) + 0.5;
          ctx.beginPath();
          ctx.moveTo(gx, y0);
          ctx.lineTo(gx, y0 + size);
          ctx.moveTo(x0, gy);
          ctx.lineTo(x0 + size, gy);
          ctx.stroke();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(String(v), gx, y0 + size + 4);
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(v), x0 - 5, gy);
        }
        // Identity line: equal successive intervals
        ctx.strokeStyle = 'rgba(100,116,139,0.6)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x0, y0 + size);
        ctx.lineTo(x0 + size, y0);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.strokeStyle = 'rgba(71,85,105,0.9)';
      ctx.strokeRect(x0 + 0.5, y0 + 0.5, size - 1, size - 1);

      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const plain = lens === 'INTUITIVE';
      ctx.fillText(plain ? 'this beat gap (ms)' : 'RRₙ (ms)', x0 + size / 2, height - 2);
      ctx.save();
      ctx.translate(11, y0 + size / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textBaseline = 'middle';
      ctx.fillText(plain ? `${lagMul === 2 ? 'two gaps' : 'one gap'} later (ms)` : `RRₙ₊${lagMul === 2 ? '₂' : ''}τ (ms)`, 0, 0);
      ctx.restore();

      const g = L.ghost;
      if (g) {
        ctx.fillStyle = 'rgba(167,139,250,0.38)';
        const gn = Math.max(0, g.rr.length - 2 * g.tau);
        for (let i = 0; i < gn; i++) {
          ctx.beginPath();
          ctx.arc(px(g.rr[i]), py(g.rr[i + lagMul * g.tau]), 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const series = L.rr;
      const lag = lagMul * L.tau;
      const n = Math.max(0, series.length - 2 * L.tau);
      if (!n) return;
      if (L.showRibbon && n > 1) {
        ctx.strokeStyle = 'rgba(34,211,238,0.22)';
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = px(series[i]);
          const y = py(series[i + lag]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      for (let i = 0; i < n; i++) {
        const a = series[i];
        const b = series[i + lag];
        const out = Math.abs(a - centre) > scale || Math.abs(b - centre) > scale;
        const rgb = pointRgb(series, 0, i, n, L.colorMode, out, L.infoFlow);
        ctx.fillStyle = `rgb(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0})`;
        ctx.beginPath();
        ctx.arc(px(a), py(b), 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = PALETTE.fresh;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px(series[n - 1]), py(series[n - 1 + lag]), 5.5, 0, Math.PI * 2);
      ctx.stroke();
    },
    [view, lens]
  );

  // ── Actions ───────────────────────────────────────────────────────────────
  const handleFreeze = () => {
    if (ghost) {
      setGhost(null);
      return;
    }
    if (viewData.n < 8) return;
    setGhost({ rr: viewData.slice.slice(), tau: displayTau, d2: summary.d2, id: Date.now() });
  };

  const handleSnapshot = () => {
    const lines = lens === 'INTUITIVE' ? [
      `Heart Rhythm Shape · ${viewData.n} points`,
      summary.ready
        ? `Shape complexity ${summary.d2 !== null ? summary.d2.toFixed(1) : 'n/a'} · predictability ${Math.round(summary.predictability * 100)}% · ${new Date().toLocaleString()}`
        : `Gathering heartbeats (${summary.beatsAvailable}/${MIN_ANALYSIS_BEATS}) · ${new Date().toLocaleString()}`
    ] : [
      `Takens Phase-Space Attractor · m = 3 · τ = ${displayTau} · ${viewData.n} vectors`,
      summary.ready
        ? `D₂ ${summary.d2 !== null ? summary.d2.toFixed(2) : 'n/a'} · prediction error ${summary.npe.toFixed(2)} · ${
            surrogate ? `surrogate p = ${surrogate.pValue.toFixed(2)}` : 'surrogate test pending'
          } · ${new Date().toLocaleString()}`
        : `Calibrating (${summary.beatsAvailable}/${MIN_ANALYSIS_BEATS} beats) · ${new Date().toLocaleString()}`
    ];
    if (view === '3d') {
      snapshotRef.current = canvas => downloadSnapshot(canvas, lines);
    } else {
      const canvas = stageWrapRef.current?.querySelector('canvas');
      if (canvas) downloadSnapshot(canvas, lines);
    }
  };

  // ── Lens-aware readouts ───────────────────────────────────────────────────
  const state = summary.state;
  const accent = STATE_ACCENT[state];
  const isIntuitive = lens === 'INTUITIVE';
  const d2Text = summary.d2 !== null ? summary.d2.toFixed(isIntuitive ? 1 : 2) : '--';
  const tauMethodLabel =
    summary.tauMethod === 'ami-minimum'
      ? 'AMI first minimum'
      : summary.tauMethod === 'acf-1/e'
        ? 'ACF 1/e crossing'
        : summary.tauMethod === 'no-dependence'
          ? 'no serial dependence'
          : summary.tauMethod === 'manual'
            ? 'manual'
            : 'pending';

  const verdictAccent =
    verdict === 'DETECTED' ? '#34d399' : verdict === 'POSSIBLE' ? '#fbbf24' : '#94a3b8';
  const verdictValue = isIntuitive
    ? verdict === 'DETECTED'
      ? 'Yes'
      : verdict === 'POSSIBLE'
        ? 'Maybe'
        : verdict === 'NOT_DETECTED'
          ? 'Not seen'
          : 'Checking'
    : lens === 'CLASSICAL'
      ? surrogate
        ? `p = ${surrogate.pValue.toFixed(2)}`
        : '--'
      : verdict === 'DETECTED'
        ? 'DETECTED'
        : verdict === 'POSSIBLE'
          ? 'POSSIBLE'
          : verdict === 'NOT_DETECTED'
            ? 'NOT DETECTED'
            : 'PENDING';
  const verdictSub = isIntuitive
    ? `vs ${SURROGATE_COUNT} scrambled look-alikes`
    : `IAAFT ×${SURROGATE_COUNT} · ${
        verdict === 'DETECTED'
          ? 'confirmed twice'
          : verdict === 'POSSIBLE'
            ? 'single pass'
            : verdict === 'NOT_DETECTED'
              ? 'not significant'
              : 'running'
      }`;

  const specLabel = isIntuitive
    ? summary.ready
      ? `${summary.beatsUsed} heartbeats`
      : `Gathering heartbeats · ${Math.min(summary.beatsAvailable, MIN_ANALYSIS_BEATS)}/${MIN_ANALYSIS_BEATS}`
    : summary.ready
    ? `m = 3 · τ = ${displayTau} · ${summary.beatsUsed} beats analysed`
    : `Calibrating · ${Math.min(summary.beatsAvailable, MIN_ANALYSIS_BEATS)}/${MIN_ANALYSIS_BEATS} beats`;

  const subtitle = isIntuitive
    ? `Each dot is three heartbeats in a row · ${STATE_LABEL.INTUITIVE[state]}`
    : `Delay embedding (RRₙ, RRₙ₊τ, RRₙ₊₂τ) · τ = ${displayTau}`;

  const legendMuted = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const swatch = (hex: string) => (
    <span className="inline-block w-2 h-2 rounded-full align-middle mr-1" style={{ backgroundColor: hex }} />
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Heart Rhythm Shape', empirical: 'Takens Phase-Space Attractor' }}
      subtitle={subtitle}
      icon={<Orbit className="w-4 h-4 text-cyan-400" />}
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
      headerContent={<HeaderStatusReadout value={STATE_LABEL[lens][state]} accentColor={accent} />}
      coachingPrefix={isIntuitive ? 'Heart Shape' : 'Phase Portrait'}
      coachingAccentColor={accent}
      coachingCue={COACHING[lens][state]}
    >
      <div className="flex flex-col gap-3">
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<ViewMode>
                options={[
                  { value: '3d', label: '3D' },
                  { value: 'xy', label: isIntuitive ? 'Flat: next' : 'RRₙ × RRₙ₊τ' },
                  { value: 'xz', label: isIntuitive ? 'Flat: two on' : 'RRₙ × RRₙ₊₂τ' }
                ]}
                value={view}
                onChange={setView}
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'How to view the shape' : 'View'}
              />
              <ActionSegmentedControl<TakensWindow>
                options={[
                  { value: 64, label: '64' },
                  { value: 128, label: '128' },
                  { value: 256, label: isIntuitive ? '256 heartbeats' : '256 beats' }
                ]}
                value={windowBeats}
                onChange={setWindowBeats}
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'How many heartbeats to show' : 'Window length in beats'}
              />
              <ActionSegmentedControl<TauSetting>
                options={[
                  { value: 'auto', label: isIntuitive ? 'Gap: auto' : 'τ auto' },
                  { value: 1, label: '1' },
                  { value: 2, label: '2' },
                  { value: 3, label: '3' }
                ]}
                value={tauSetting}
                onChange={setTauSetting}
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'How many beats apart each corner of a dot is' : 'Embedding delay in beats'}
              />
              <ActionSegmentedControl<ColorMode>
                options={[
                  { value: 'infoFlow', label: isIntuitive ? 'Info Flow Δᵢ' : 'Markov Δᵢ' },
                  { value: 'scalingAlpha', label: isIntuitive ? 'Density αᵢ' : 'Scaling αᵢ' },
                  { value: 'age', label: isIntuitive ? 'Classic: age' : 'Age' },
                  { value: 'accel', label: isIntuitive ? 'Classic: speed' : 'Accel' }
                ]}
                value={colorMode}
                onChange={setColorMode}
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'How dots are coloured' : 'Point colouring'}
              />
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={showRibbon}
                onClick={() => setShowRibbon(v => !v)}
                icon={<Spline size={12} />}
                label="Path"
                title="Connect the beats in order"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={showGrid}
                onClick={() => setShowGrid(v => !v)}
                icon={<Box size={12} />}
                label={isIntuitive ? 'Guide' : 'Frame'}
                title={isIntuitive ? 'Show a box and a line where neighbouring beats are equal' : 'Reference frame and identity line'}
                isDarkMode={isDarkMode}
              />
              {view === '3d' && (
                <ActionToggleButton
                  active={autoOrbit}
                  onClick={() => setAutoOrbit(v => !v)}
                  icon={<RotateCw size={12} />}
                  label="Slow orbit"
                  accent="amber"
                  title="Slowly rotate the 3D view (off by default)"
                  isDarkMode={isDarkMode}
                />
              )}
              <ActionToggleButton
                active={!!ghost}
                onClick={handleFreeze}
                icon={<Snowflake size={12} />}
                label={ghost ? (isIntuitive ? 'Clear outline' : 'Clear baseline') : isIntuitive ? 'Keep outline' : 'Freeze baseline'}
                accent="violet"
                title={isIntuitive ? 'Keep the current shape as a faint outline to compare against' : 'Keep the current shape as a faint ghost to compare against'}
                disabled={!ghost && viewData.n < 8}
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                onClick={handleSnapshot}
                icon={<Camera size={12} />}
                label="PNG"
                title={isIntuitive ? 'Save a picture of this view' : 'Save a snapshot of the current view'}
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div ref={stageWrapRef}>
          {view === '3d' ? (
            <ThreeStage
              onInit={handleInit}
              cameraPosition={[3.4, 2.5, 3.8]}
              cameraTarget={[0, 0, 0]}
              autoRotate={false}
              autoRotateSpeed={0.25}
              isMinimized={isMinimized}
              isPowered={isPowered}
              heightClass="h-80"
              specLabel={specLabel}
            />
          ) : (
            <div className="relative w-full h-80 rounded-xl overflow-hidden border border-slate-800/80 bg-[#07090e]">
              <CanvasStage
                onDraw={draw2D}
                mode="ondemand"
                redrawKey={`${version}|${view}|${showRibbon}|${showGrid}|${lens}`}
                isMinimized={isMinimized}
                isPowered={isPowered}
                ariaLabel={isIntuitive ? 'Flat view of the heart rhythm shape' : 'Two-dimensional slice of the delay embedding'}
              />
              <div className="absolute top-3 right-3 pointer-events-none px-2.5 py-1 rounded bg-[#0b0e17]/85 border border-slate-700/60">
                <span className="text-[11px] font-mono text-slate-300 tracking-wide">{specLabel}</span>
              </div>
            </div>
          )}
        </div>

        <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] ${legendMuted}`}>
          {colorMode === 'infoFlow' ? (
            <>
              <span>{swatch('#fb7185')}creation (+Δᵢ perturbation)</span>
              <span>{swatch('#2dd4bf')}dissipation (−Δᵢ relaxation)</span>
              <span>{swatch('#94a3b8')}neutral</span>
            </>
          ) : colorMode === 'scalingAlpha' ? (
            <>
              <span>{swatch('#22d3ee')}sinus core (high αᵢ)</span>
              <span>{swatch('#a78bfa')}edge manifold</span>
              <span>{swatch('#fb7185')}ectopic / sparse cluster (αᵢ &lt; 0.85)</span>
            </>
          ) : colorMode === 'age' ? (
            <>
              <span>{swatch(PALETTE.old)}older</span>
              <span>{swatch(PALETTE.mid)}recent</span>
              <span>{swatch(PALETTE.fresh)}newest</span>
            </>
          ) : (
            <>
              <span>{swatch(PALETTE.accel)}heart speeding up</span>
              <span>{swatch(PALETTE.decel)}heart slowing down</span>
              <span>{swatch(PALETTE.steady)}steady</span>
            </>
          )}
          {ghost && (
            <span>
              {swatch(PALETTE.ghost)}{isIntuitive ? 'kept outline' : 'frozen baseline'}
              {ghost.d2 !== null && !isIntuitive ? ` (D₂ ${ghost.d2.toFixed(2)})` : ''}
            </span>
          )}
          {viewData.outliers > 0 && (
            <span>
              {swatch(PALETTE.outlier)}
              {viewData.outliers} far-out {viewData.outliers === 1 ? 'point' : 'points'} drawn closer in
            </span>
          )}
        </div>

        <div className={`grid grid-cols-2 gap-2 sm:gap-2.5 ${isIntuitive ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
          <MetricReadout
            label={isIntuitive ? 'Shape complexity' : lens === 'CLASSICAL' ? 'Correlation dim D₂' : 'Attractor dimension D₂'}
            value={d2Text}
            sublabel={
              isIntuitive
                ? '1 = clean loop · 3 = cloud'
                : summary.ready
                  ? `G–P fit R² ${summary.d2R2.toFixed(2)} · N = ${summary.beatsUsed}`
                  : 'Grassberger–Procaccia'
            }
            tooltip={isIntuitive ? 'How tangled the shape is. A clean loop is near 1; a fuzzy cloud is near 3. Random noise sits around 2.6.' : 'Correlation dimension of the 3-dimensional delay embedding, a finite-sample estimate. It cannot exceed 3, and pure noise reads about 2.6 to 2.7.'}
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Echo gap' : 'Delay τ'}
            value={displayTau}
            unit={displayTau === 1 ? 'beat' : 'beats'}
            sublabel={isIntuitive ? 'spacing that best unfolds the shape' : tauMethodLabel}
            tooltip={isIntuitive ? 'Each dot uses three heartbeats. This is how many beats apart they are. Auto picks the spacing that spreads the shape out best.' : 'How many beats apart the three coordinates of each point are. Auto picks the first minimum of the average mutual information.'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Predictability' : 'Prediction error'}
            value={summary.ready ? (isIntuitive ? Math.round(summary.predictability * 100) : summary.npe.toFixed(2)) : '--'}
            unit={isIntuitive ? '%' : '÷ SD'}
            sublabel={isIntuitive ? 'how well three beats foretell the next' : 'k-NN · 1 beat ahead'}
            tooltip={isIntuitive ? 'We guess your next beat from what happened after similar moments earlier. Higher means your rhythm is easier to foresee.' : 'The next interval is predicted from what followed the most similar moments earlier in the window. 0 is perfect; 1 is no better than guessing the average.'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Hidden order' : lens === 'CLASSICAL' ? 'Surrogate test' : 'Nonlinear structure'}
            value={verdictValue}
            sublabel={verdictSub}
            tooltip={isIntuitive ? 'Checks whether your rhythm has real order beyond random wobble, by comparing it with 19 scrambled copies. Steady slow breathing can pass too.' : VERDICT_TOOLTIP}
            accentColor={verdictAccent}
            isDarkMode={isDarkMode}
          />
          {!isIntuitive && (
            <>
              <MetricReadout
                label="Divergence λ₁"
                value={summary.lle !== null ? summary.lle.toFixed(2) : '--'}
                unit="/ beat"
                sublabel="Rosenstein · noise also reads > 0"
                tooltip="Initial slope of the mean log distance between neighbouring trajectories. Only a Lyapunov exponent if the surrogate test supports deterministic structure."
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label="Surrogate D₂"
                value={surrogate && surrogate.surrogateD2Mean > 0 ? surrogate.surrogateD2Mean.toFixed(2) : '--'}
                sublabel={
                  surrogate && surrogate.surrogateD2Mean > 0
                    ? `± ${surrogate.surrogateD2Sd.toFixed(2)} · real ${surrogate.realD2.toFixed(2)}`
                    : 'mean of look-alike series'
                }
                tooltip="D₂ of the linear look-alike series. If your D₂ is not clearly below this, the shape is explained by the spectrum alone."
                isDarkMode={isDarkMode}
              />
            </>
          )}
        </div>

        {takensInfoFlow?.ready && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
            <MetricReadout
              label="Scaling Index αᵢ · Δα"
              value={`${takensInfoFlow.meanAlpha.toFixed(2)}`}
              sublabel={`Δα spread ${takensInfoFlow.deltaAlpha.toFixed(2)} · ${takensInfoFlow.ectopicClusterCount} sparse`}
              accentColor="#a78bfa"
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Net Info Flow Δᵢ"
              value={`${takensInfoFlow.netInfoFlow >= 0 ? '+' : ''}${takensInfoFlow.netInfoFlow.toFixed(2)}`}
              unit="bits"
              sublabel={takensInfoFlow.netInfoFlow >= 0 ? 'net perturbation' : 'net attractor relaxation'}
              accentColor={takensInfoFlow.netInfoFlow >= 0 ? '#fb7185' : '#2dd4bf'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Creation / Dissipation"
              value={`+${takensInfoFlow.creationFlow.toFixed(1)} / −${takensInfoFlow.dissipationFlow.toFixed(1)}`}
              unit="bits"
              sublabel="3D Markov transitions"
              accentColor="#22d3ee"
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="40 ms State Cells"
              value={takensInfoFlow.occupiedCells}
              sublabel={`${takensInfoFlow.cellSizeMs} ms coarse-grained cube`}
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        <DualLensPanel
          classicalTitle="3D Takens Embedding, Schmidt–Morfill αᵢ & Markov Net Info Flow Δᵢ"
          classicalBody="Delay vectors (RRₙ, RRₙ₊τ, RRₙ₊₂τ) reconstruct cardiac phase space. Pointwise Scaling Index αᵢ (Schmidt & Morfill) estimates local crowd density around every vector, using Δα to separate healthy sinus cores from isolated ectopic clusters. Coarse-graining the 3D space into 40 ms cells computes Markov Net Information Flow Δᵢ = Σ P(j|i) log₂(P(i|j)/P(j|i)): amber/coral (+Δᵢ) marks active perturbation (information creation), while cyan/teal (−Δᵢ) marks return-to-attractor relaxation (dissipation)."
          classicalFormula="X(n)=[RRₙ, RRₙ₊τ, RRₙ₊₂τ] · αᵢ = d ln Nᵢ(r)/d ln r · 40 ms Markov Δᵢ (+ creation / − dissipation)"
          frontierTitle="Attractor Geometry & Thermodynamic Information Flow"
          frontierBody="Read as a dynamical system, the heartbeat traces an attractor shaped by breath, baroreflex, and vagal control. Visualizing positive creation versus negative dissipation on the 3D manifold shows in real time where perturbations inject entropy and where vagal feedback dissipates it back toward equilibrium."
          frontierCitation="Takens (1981) · Schmidt & Morfill (1995) · Grassberger & Procaccia (1983) · Schreiber & Schmitz (1996)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
