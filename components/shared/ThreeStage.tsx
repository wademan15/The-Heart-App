import React, { useContext, useRef, useEffect, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { useVisibilityPause } from '../../hooks/useVisibilityPause';
import { ModuleFocusContext } from '../ModuleWrapper';
import { decorDt, isMotionCalm } from '../../services/motionPreference';

// Cached one-time software WebGL detector (never parses userAgent)
let cachedSoftwareGl: boolean | null = null;
export function detectSoftwareWebGL(): boolean {
  if (cachedSoftwareGl !== null) return cachedSoftwareGl;
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) {
      cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return cachedSoftwareGl;
  } catch {
    cachedSoftwareGl = true;
    return true;
  }
}

export interface ThreeSceneHandles {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  isSoftwareGl: boolean;
}

export interface ThreeStageProps {
  /**
   * Called once on mount to populate scene geometry/materials; return optional cleanup & per-frame updater.
   * onFrame gets `dt` for what carries information and `elapsed` for decoration, which stands still while motion is calm.
   */
  onInit: (handles: ThreeSceneHandles) => {
    onFrame?: (dt: number, elapsed: number, handles: ThreeSceneHandles) => void;
    onDispose?: () => void;
  };
  cameraPosition?: [number, number, number];
  cameraTarget?: [number, number, number];
  fov?: number;
  backgroundHex?: number;
  fogDensity?: number;
  autoRotate?: boolean;
  autoRotateSpeed?: number;
  isMinimized?: boolean;
  isPowered?: boolean;
  /** Optional top-left minimal spec label (plain text, zero backdrop-blur) */
  specLabel?: string;
  /** Optional collapsible bottom dock controls */
  controlsDock?: React.ReactNode;
  heightClass?: string;
  /** Optional explicit theme override; defaults to ModuleFocusContext.isDarkMode */
  isDarkMode?: boolean;
}

const DAY_STAGE_HEX = 0xe8eef5;

/**
 * Shared production-grade Three.js WebGL stage.
 * - Procedural RoomEnvironment PBR reflections + 3-point warm/cool studio lighting
 * - ACESFilmic tone mapping + SRGBColorSpace
 * - Theme-aware canvas/fog/chrome backdrop (deep studio obsidian at night, crisp slate studio by day)
 * - Software WebGL guard with fenceSync afterDraw pacing
 * - Automatic pause when off-screen, minimized, powered off, or tab hidden
 * - WebGL context-lost fallback + full GPU memory disposal on unmount
 * - Collapsible bottom dock (starts collapsed on <640px mobile so 3D viewports stay unobstructed)
 */
export const ThreeStage: React.FC<ThreeStageProps> = ({
  onInit,
  cameraPosition = [0, 0.8, 5.2],
  cameraTarget = [0, 0, 0],
  fov = 45,
  backgroundHex = 0x07090e,
  fogDensity = 0.045,
  autoRotate = true,
  autoRotateSpeed = 0.55,
  isMinimized = false,
  isPowered = true,
  specLabel,
  controlsDock,
  heightClass = 'h-80',
  isDarkMode: isDarkModeProp
}) => {
  const { isDarkMode: ctxDarkMode } = useContext(ModuleFocusContext);
  const isDark = isDarkModeProp ?? ctxDarkMode;
  const effectiveBgHex = isDark ? backgroundHex : DAY_STAGE_HEX;

  const outerRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const initRef = useRef(onInit);
  initRef.current = onInit;

  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const fogRef = useRef<THREE.FogExp2 | null>(null);
  const hemiRef = useRef<THREE.HemisphereLight | null>(null);

  const [contextLost, setContextLost] = useState(false);
  const [dockOpen, setDockOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );

  const isActive = useVisibilityPause(outerRef, isMinimized, isPowered, '260px 0px');

  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl || !isActive) return;

    setContextLost(false);
    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'default',
        alpha: false
      });
    } catch {
      setContextLost(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initW = Math.max(1, mountEl.clientWidth);
    const initH = Math.max(1, mountEl.clientHeight);
    renderer.setSize(initW, initH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(effectiveBgHex);
    sceneRef.current = scene;
    if (fogDensity > 0) {
      const fog = new THREE.FogExp2(effectiveBgHex, fogDensity);
      scene.fog = fog;
      fogRef.current = fog;
    } else {
      fogRef.current = null;
    }

    // Procedural RoomEnvironment for crisp metallic/physical reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Balanced 3-point warm/cool studio rig
    const hemi = new THREE.HemisphereLight(
      isDark ? 0xb8dcff : 0xffffff,
      isDark ? 0x101828 : 0xcbd5e1,
      isDark ? 0.7 : 1.15
    );
    hemiRef.current = hemi;
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.8);
    keyLight.position.set(5, 7, 5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x22d3ee, 1.1);
    rimLight.position.set(-5, -2, -5);
    scene.add(rimLight);

    const camera = new THREE.PerspectiveCamera(fov, initW / initH, 0.1, 120);
    camera.position.set(cameraPosition[0], cameraPosition[1], cameraPosition[2]);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(cameraTarget[0], cameraTarget[1], cameraTarget[2]);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 2.0;
    controls.maxDistance = 14.0;
    controls.autoRotate = isSoftwareGl ? false : autoRotate;
    controls.autoRotateSpeed = autoRotateSpeed;
    controls.update();
    controlsRef.current = controls;

    // Context loss safety
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored, false);

    const handles: ThreeSceneHandles = { scene, camera, renderer, controls, isSoftwareGl };
    const { onFrame, onDispose } = initRef.current(handles);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // ResizeObserver for crisp responsive viewport (deferred to rAF to prevent RO loops)
    let resizeRafId = 0;
    let lastW = initW;
    let lastH = initH;
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.inset = '0';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    const ro = new ResizeObserver(() => {
      if (resizeRafId || disposed) return;
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        if (disposed) return;
        const w = Math.max(1, mountEl.clientWidth);
        const h = Math.max(1, mountEl.clientHeight);
        if (w === lastW && h === lastH) return;
        lastW = w;
        lastH = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      });
    });
    ro.observe(mountEl);

    let frameId = 0;
    let timerId = 0;
    let disposed = false;
    let lastPerf = performance.now();
    let decorSec = 0;

    const scheduleSoftwareNext = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            timerId = window.setTimeout(poll, 8);
          } else {
            if (sync) gl.deleteSync(sync);
            timerId = window.setTimeout(cb, 80);
          }
        };
        timerId = window.setTimeout(poll, 8);
      } else {
        timerId = window.setTimeout(cb, 100);
      }
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.001, (now - lastPerf) / 1000));
      lastPerf = now;
      decorSec += decorDt(dt);

      const spin = controls.autoRotate;
      controls.autoRotate = spin && !isMotionCalm();
      controls.update();
      controls.autoRotate = spin;
      onFrame?.(dt, decorSec, handles);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        scheduleSoftwareNext(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      window.clearTimeout(timerId);
      ro.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.dispose();
      onDispose?.();
      envRT.dispose();
      scene.traverse(obj => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          if (Array.isArray(mesh.material)) mesh.material.forEach(m => m.dispose());
          else mesh.material.dispose();
        }
      });
      renderer.dispose();
      // Explicitly release browser WebGL context slot when scrolled off-screen or minimized
      try {
        renderer.forceContextLoss();
      } catch {
        // Ignore if context already lost
      }
      if (renderer.domElement.parentNode === mountEl) {
        mountEl.removeChild(renderer.domElement);
      }
      controlsRef.current = null;
      cameraRef.current = null;
      sceneRef.current = null;
      fogRef.current = null;
      hemiRef.current = null;
    };
  }, [isActive, backgroundHex, fogDensity, fov, autoRotate, autoRotateSpeed]);

  // Live Day/Night WebGL stage backdrop update without tearing down active 3D scene
  useEffect(() => {
    const bgHex = isDark ? backgroundHex : DAY_STAGE_HEX;
    if (sceneRef.current && sceneRef.current.background instanceof THREE.Color) {
      sceneRef.current.background.setHex(bgHex);
    }
    if (fogRef.current) {
      fogRef.current.color.setHex(bgHex);
    }
    if (hemiRef.current) {
      hemiRef.current.color.setHex(isDark ? 0xb8dcff : 0xffffff);
      hemiRef.current.groundColor.setHex(isDark ? 0x101828 : 0xcbd5e1);
      hemiRef.current.intensity = isDark ? 0.7 : 1.15;
    }
  }, [isDark, backgroundHex]);

  const handleResetView = () => {
    if (!cameraRef.current || !controlsRef.current) return;
    cameraRef.current.position.set(cameraPosition[0], cameraPosition[1], cameraPosition[2]);
    controlsRef.current.target.set(cameraTarget[0], cameraTarget[1], cameraTarget[2]);
    controlsRef.current.update();
  };

  return (
    <div
      ref={outerRef}
      data-live-picture="three"
      className={`relative w-full ${heightClass} rounded-xl overflow-hidden border select-none transition-colors ${
        isDark ? 'border-slate-800/80 bg-[#07090e]' : 'border-slate-200 bg-[#e8eef5]'
      }`}
    >
      {/* Isolated WebGL Mount Container */}
      <div ref={mountRef} className="relative w-full h-full cursor-grab active:cursor-grabbing" />

      {/* WebGL Fallback */}
      {contextLost && (
        <div
          className={`absolute inset-0 z-20 flex flex-col items-center justify-center p-4 text-center ${
            isDark ? 'bg-[#07090e] text-slate-300' : 'bg-[#e8eef5] text-slate-700'
          }`}
        >
          <span className={`text-xs font-mono tracking-wider ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
            WebGL Context Unavailable
          </span>
          <p className={`text-xs mt-1 max-w-xs ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
            3D acceleration paused or unavailable in this browser environment. Telemetry metrics continue updating below.
          </p>
        </div>
      )}

      {/* Minimal Top-Left Spec Label (solid rgba, NO backdrop-filter over WebGL, capped width to avoid Reset overlap) */}
      {specLabel && !contextLost && (
        <div
          className={`absolute top-2.5 left-2.5 z-10 pointer-events-none px-2.5 py-1 rounded border max-w-[calc(100%-4.25rem)] truncate ${
            isDark
              ? 'bg-[#0b0e17]/85 border-slate-700/60'
              : 'bg-white/90 border-slate-200 shadow-sm'
          }`}
        >
          <span className={`text-[11px] font-mono tracking-wide ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
            {specLabel}
          </span>
        </div>
      )}

      {/* Top-Right Reset Camera Action */}
      {!contextLost && (
        <button
          type="button"
          onClick={handleResetView}
          className={`absolute top-2.5 right-2.5 z-10 p-1.5 rounded border transition-colors ${
            isDark
              ? 'bg-[#0b0e17]/85 border-slate-700/60 text-slate-400 hover:text-white'
              : 'bg-white/90 border-slate-200 text-slate-600 hover:text-slate-900 shadow-sm'
          }`}
          title="Reset 3D Camera"
        >
          <RotateCcw size={13} />
        </button>
      )}

      {/* Collapsible Bottom Control Dock (Zero side-panel occlusion, no backdrop-filter) */}
      {controlsDock && !contextLost && (
        <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center max-w-[94%]">
          <button
            type="button"
            onClick={() => setDockOpen(o => !o)}
            className={`flex items-center gap-1 px-2.5 py-0.5 rounded-t border-x border-t text-[10px] font-mono transition-colors ${
              isDark
                ? 'bg-[#0b0e17]/90 border-slate-700/70 text-slate-400 hover:text-slate-200'
                : 'bg-white/95 border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            {dockOpen ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
            <span>{dockOpen ? 'Hide Controls' : 'Show Controls'}</span>
          </button>
          {dockOpen && (
            <div
              className={`px-3 py-2 rounded-lg border shadow-lg flex flex-wrap items-center justify-center gap-3 ${
                isDark
                  ? 'bg-[#0b0e17]/95 border-slate-700/70 text-slate-300'
                  : 'bg-white/95 border-slate-200 text-slate-800'
              }`}
            >
              {controlsDock}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
