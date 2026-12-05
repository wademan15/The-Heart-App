/**
 * Concept C — Interactive Full-3D Smoked Obsidian-Crystal & Molten-Gold Buckberg Helical Heart
 *
 * Rendering pipeline:
 *  - Seamless Surface-Nets + Taubin-smoothed SDF blown-glass anatomical heart (zero intersecting seams,
 *    hollow beveled blown-glass vessel openings, analytical SDF gradient normals)
 *  - Smoked obsidian-crystal outer & back-wall optical Fresnel glass + platinum studio softbox reflections
 *  - Glowing molten champagne-gold Buckberg / Torrent-Guasp double-helix & 1.5-turn Apical Vortex whorl
 *  - Diffused molten-gold luminance rising through the Aortic Arch & all 3 superior branches
 *  - Hairline 24k molten-gold epicardial coronary filigree projected onto the exact glass skin
 *  - Three.js EffectComposer -> RenderPass -> UnrealBloomPass -> OutputPass (cinema HDR halation)
 */

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { detectSoftwareWebGL } from '../shared/ThreeStage';
import {
  createBiventricularStructures,
  createDtMriTractographyGeometry,
  updateDtMriTractsInPlace,
  updatePurkinjeConductionInPlace,
  type CyclePhaseBounds
} from '../modules/hvmb/hvmbAnatomy';
import { buildSeamlessConceptCHeartMesh } from './smokedHeartSdf';
import {
  create3DDoubleTorusField,
  createCoronaryFiligree,
  createGlassStudioEnvironment,
  createMoltenAorticGlow,
  createMoltenBuckbergHelix,
  createSmokedBackWallMaterial,
  createSmokedObsidianShaderMaterial,
  createVesselRimCollars,
  updateMoltenAorticGlow,
  updateMoltenBuckbergHelix
} from './glassHeartAnatomy';
import type { AlienRenderFrame, ResolvedAlienQuality } from './alienTypes';

export type GlassHeartMode = 'aorta' | 'torus';

export interface AlienGlassHeart3DProps {
  mode: GlassHeartMode;
  frameRef: React.MutableRefObject<AlienRenderFrame | null>;
  quality?: ResolvedAlienQuality;
  unfoldHelix: boolean;
  emphasizeFibers: boolean;
  onUserInteract?: () => void;
}

const QUALITY_CONFIG: Record<
  ResolvedAlienQuality,
  { maxDpr: number; maxPixels: number; useBloom: boolean; bloomScale: number }
> = {
  performance: { maxDpr: 1.0, maxPixels: 1_050_000, useBloom: false, bloomScale: 0.25 },
  balanced: { maxDpr: 1.15, maxPixels: 1_450_000, useBloom: true, bloomScale: 0.30 },
  high: { maxDpr: 1.35, maxPixels: 2_000_000, useBloom: true, bloomScale: 0.38 },
  ultra: { maxDpr: 1.75, maxPixels: 3_200_000, useBloom: true, bloomScale: 0.50 }
};

const DEFAULT_PHASE_BOUNDS: CyclePhaseBounds = {
  qrsEnd: 0.11,
  ivcEnd: 0.16,
  ejectEnd: 0.44,
  ivrEnd: 0.56,
  fillEnd: 0.80
};

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export const AlienGlassHeart3D: React.FC<AlienGlassHeart3DProps> = React.memo(
  ({ mode, frameRef, quality = 'high', unfoldHelix, emphasizeFibers, onUserInteract }) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const [contextLost, setContextLost] = useState(false);

    const modeRef = useRef<GlassHeartMode>(mode);
    const unfoldRef = useRef<boolean>(unfoldHelix);
    const fibersRef = useRef<boolean>(emphasizeFibers);
    const qualityRef = useRef<ResolvedAlienQuality>(quality);
    const applyQualityRef = useRef<((q: ResolvedAlienQuality) => void) | null>(null);
    const interactCbRef = useRef(onUserInteract);

    modeRef.current = mode;
    unfoldRef.current = unfoldHelix;
    fibersRef.current = emphasizeFibers;
    qualityRef.current = quality;
    interactCbRef.current = onUserInteract;

    useEffect(() => {
      applyQualityRef.current?.(quality);
    }, [quality]);

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      setContextLost(false);
      const isSoftwareGl = detectSoftwareWebGL();

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          alpha: false
        });
      } catch {
        setContextLost(true);
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.10;
      renderer.setClearColor(0x02040a, 1);

      let viewW = Math.max(1, container.clientWidth);
      let viewH = Math.max(1, container.clientHeight);
      renderer.setSize(viewW, viewH);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.touchAction = 'none';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x02040a);

      // Dark-studio platinum softbox HDR environment (PMREM)
      const envRT = createGlassStudioEnvironment(renderer);
      scene.environment = envRT.texture;

      const camera = new THREE.PerspectiveCamera(36, viewW / viewH, 0.1, 80);
      const computeIdealCamera = (w: number, h: number, m: GlassHeartMode) => {
        const aspect = Math.max(0.45, w / Math.max(1, h));
        if (m === 'torus') {
          const d = aspect < 1.0 ? 11.4 / Math.max(0.56, aspect * 1.08) : 9.4;
          return { pos: new THREE.Vector3(0.35, 2.25, d), target: new THREE.Vector3(0.0, 0.10, 0.0) };
        }
        // Exact Concept C hero portrait framing (tall dignified anatomical silhouette centered cleanly!)
        const d = aspect < 0.85 ? 7.6 / Math.max(0.56, aspect * 1.15) : 6.2;
        return { pos: new THREE.Vector3(0.14, 0.28, d), target: new THREE.Vector3(0.02, 0.16, 0.0) };
      };

      const initCam = computeIdealCamera(viewW, viewH, modeRef.current);
      camera.position.copy(initCam.pos);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.065;
      controls.enablePan = false;
      controls.rotateSpeed = 0.72;
      controls.zoomSpeed = 0.78;
      controls.minDistance = 2.8;
      controls.maxDistance = 16.0;
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.30;
      controls.target.copy(initCam.target);
      controls.update();

      let resumeAutoTimer: ReturnType<typeof setTimeout> | null = null;
      const handleControlStart = () => {
        controls.autoRotate = false;
        if (resumeAutoTimer) clearTimeout(resumeAutoTimer);
        interactCbRef.current?.();
      };
      const handleControlEnd = () => {
        if (resumeAutoTimer) clearTimeout(resumeAutoTimer);
        resumeAutoTimer = setTimeout(() => {
          controls.autoRotate = true;
        }, 3500);
      };
      controls.addEventListener('start', handleControlStart);
      controls.addEventListener('end', handleControlEnd);

      const handleDblClick = () => {
        const ideal = computeIdealCamera(viewW, viewH, modeRef.current);
        camera.position.copy(ideal.pos);
        controls.target.copy(ideal.target);
        controls.autoRotate = true;
        controls.update();
      };
      renderer.domElement.addEventListener('dblclick', handleDblClick);

      // Post-processing HDR Bloom Composer (HalfFloatType, pixel-budget DPR & scaled bloom for locked 60fps)
      let composer: EffectComposer | null = null;
      let bloomPass: UnrealBloomPass | null = null;
      let composerRT: THREE.WebGLRenderTarget | null = null;
      let activeBloomScale = 0.38;

      const rebuildQualityPipeline = (q: ResolvedAlienQuality) => {
        const cfg = QUALITY_CONFIG[q] ?? QUALITY_CONFIG.high;
        activeBloomScale = cfg.bloomScale;
        const w = viewW;
        const h = viewH;
        const pixelBudgetDpr = Math.sqrt(cfg.maxPixels / Math.max(1, w * h));
        const effDpr = isSoftwareGl
          ? 1
          : Math.min(window.devicePixelRatio || 1, cfg.maxDpr, Math.max(1.0, pixelBudgetDpr));
        renderer.setPixelRatio(effDpr);
        renderer.setSize(w, h, false);

        composerRT?.dispose();
        composer?.dispose();
        composerRT = null;
        composer = null;
        bloomPass = null;

        if (!isSoftwareGl && cfg.useBloom) {
          composerRT = new THREE.WebGLRenderTarget(
            Math.max(1, Math.floor(w * effDpr)),
            Math.max(1, Math.floor(h * effDpr)),
            {
              type: THREE.HalfFloatType,
              samples: 0
            }
          );
          composer = new EffectComposer(renderer, composerRT);
          composer.setPixelRatio(effDpr);
          composer.addPass(new RenderPass(scene, camera));
          const bloomW = Math.max(1, Math.floor(w * cfg.bloomScale));
          const bloomH = Math.max(1, Math.floor(h * cfg.bloomScale));
          const pass = new UnrealBloomPass(new THREE.Vector2(bloomW, bloomH), 0.22, 0.36, 0.90);
          const origBloomSetSize = pass.setSize.bind(pass);
          pass.setSize = (width: number, height: number) => {
            origBloomSetSize(
              Math.max(1, Math.floor(width * activeBloomScale)),
              Math.max(1, Math.floor(height * activeBloomScale))
            );
          };
          bloomPass = pass;
          composer.addPass(pass);
          composer.addPass(new OutputPass());
          composer.setSize(w, h);
        }
      };

      applyQualityRef.current = rebuildQualityPipeline;
      rebuildQualityPipeline(qualityRef.current);

      // Refined dark-studio lighting rig (highlights hairline 24k gold coronaries + smoked glass PBR sheen)
      const hemi = new THREE.HemisphereLight(0xdbeafe, 0x050914, 0.55);
      scene.add(hemi);

      const keyLeft = new THREE.DirectionalLight(0xf1f7ff, 2.4);
      keyLeft.position.set(-5.5, 4.0, 5.0);
      scene.add(keyLeft);

      const keyRight = new THREE.DirectionalLight(0xe0efff, 1.8);
      keyRight.position.set(5.5, 2.5, 4.5);
      scene.add(keyRight);

      const warmCoreLight = new THREE.PointLight(0xfbbf24, 3.2, 6.0, 1.8);
      warmCoreLight.position.set(0.08, -0.35, 0.35);
      scene.add(warmCoreLight);

      // ======================================================================
      // CONCEPT C SCULPTURE ROOT
      // ======================================================================
      const heartRoot = new THREE.Group();
      scene.add(heartRoot);

      // 1. Seamless SDF Blown-Glass Anatomical Heart (74-res Surface Nets + 6-pass Taubin + analytical ∇SDF normals!)
      const heartMeshData = buildSeamlessConceptCHeartMesh(isSoftwareGl ? 54 : 74);

      // Layer A: Inner smoked-crystal back wall (gives deep smoked obsidian thickness behind the golden helix)
      const backGlassMat = createSmokedBackWallMaterial();
      const backGlassMesh = new THREE.Mesh(heartMeshData.geometry, backGlassMat);
      backGlassMesh.renderOrder = 1;
      heartRoot.add(backGlassMesh);

      // Layer B: Hero Molten Champagne-Gold Buckberg Double-Helix + Apical Vortex Whorl (INSIDE the glass!)
      const moltenHelix = createMoltenBuckbergHelix();
      heartRoot.add(moltenHelix.mesh);
      heartRoot.add(moltenHelix.auraMesh);

      // Layer C: Diffused Molten-Gold Luminance inside the Aortic Arch & 3 Superior Branches!
      const aorticGlow = createMoltenAorticGlow();
      heartRoot.add(aorticGlow.group);

      // Layer D: Mirror-Glossy Smoked Obsidian-Crystal Outer Shell (FrontSide Fresnel + Studio Softbox Strips)
      const frontGlassMat = createSmokedObsidianShaderMaterial();
      const frontGlassMesh = new THREE.Mesh(heartMeshData.geometry, frontGlassMat);
      frontGlassMesh.renderOrder = 5;
      heartRoot.add(frontGlassMesh);

      // Layer D2: Precision Polished Blown-Glass Rim Collars & Recessed Dark Bores on all 8 Vessel Mouths
      const vesselCollars = createVesselRimCollars();
      heartRoot.add(vesselCollars.group);

      // Layer E: Hairline 24k Molten-Gold Epicardial Coronary Filigree inlaid cleanly on the exact SDF surface!
      const coronaryFiligree = createCoronaryFiligree();
      heartRoot.add(coronaryFiligree.group);

      // Layer F: Optional +-60° DT-MRI Helical Fiber Weave & His-Purkinje Lightning (HIDDEN by default -> spotless Concept C!)
      const dtTracts = createDtMriTractographyGeometry();
      const dtMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const dtLines = new THREE.LineSegments(dtTracts.geometry, dtMat);
      dtLines.scale.set(0.86, 0.88, 0.86);
      dtLines.position.set(0.0, -0.10, 0.02);
      dtLines.renderOrder = 3;
      dtLines.visible = false;
      heartRoot.add(dtLines);

      const biventricular = createBiventricularStructures(isSoftwareGl);
      biventricular.vesselsGroup.visible = false;
      biventricular.septumMesh.visible = false;
      biventricular.lvMesh.visible = false;
      biventricular.rvMesh.visible = false;
      biventricular.purkinjeMat.opacity = 0.0;
      biventricular.anatomyGroup.scale.set(0.86, 0.88, 0.86);
      biventricular.anatomyGroup.position.set(0.0, -0.10, 0.02);
      biventricular.anatomyGroup.visible = false;
      heartRoot.add(biventricular.anatomyGroup);

      // Mode III-A: 3D Volumetric Double-Torus Plasma Field wrapping wide around the Concept C glass heart
      const torusField = create3DDoubleTorusField();
      scene.add(torusField.group);

      // Responsive ResizeObserver
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.max(1, Math.floor(entry.contentRect.width));
          const h = Math.max(1, Math.floor(entry.contentRect.height));
          if (w === viewW && h === viewH) continue;
          viewW = w;
          viewH = h;
          const cfg = QUALITY_CONFIG[qualityRef.current] ?? QUALITY_CONFIG.high;
          const pixelBudgetDpr = Math.sqrt(cfg.maxPixels / Math.max(1, w * h));
          const effDpr = isSoftwareGl
            ? 1
            : Math.min(window.devicePixelRatio || 1, cfg.maxDpr, Math.max(1.0, pixelBudgetDpr));
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setPixelRatio(effDpr);
          renderer.setSize(w, h, false);
          if (composer && bloomPass) {
            composer.setPixelRatio(effDpr);
            composer.setSize(w, h);
          }
        }
      });
      ro.observe(container);

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);

      // ======================================================================
      // 60 FPS SILK-SMOOTH LIVE PHYSIOLOGY LOOP
      // ======================================================================
      let rafId = 0;
      let prevTime = performance.now();
      let smoothExplode = 0;
      let smoothFibers = 0;
      let lastMode: GlassHeartMode = modeRef.current;

      const animate = (nowMs: number) => {
        rafId = requestAnimationFrame(animate);
        const dt = clamp((nowMs - prevTime) / 1000, 0.001, 0.05);
        prevTime = nowMs;

        const curMode = modeRef.current;
        if (curMode !== lastMode) {
          lastMode = curMode;
          const ideal = computeIdealCamera(viewW, viewH, curMode);
          camera.position.copy(ideal.pos);
          controls.target.copy(ideal.target);
          controls.update();
        }

        const f = frameRef.current;
        const nowSec = f ? f.nowSec : nowMs * 0.001;
        const beatPhase = f ? f.beatPhase : (nowSec * 1.03) % 1;
        const beatPulse = f ? f.beatPulse : Math.exp(-Math.pow(beatPhase / 0.18, 2));
        const breathVal = f ? f.breathVal : 0.5 + 0.5 * Math.sin(nowSec * 0.55);
        const stillness = f ? clamp(f.stillness, 0.1, 1) : 0.85;
        const twistDeg = f ? clamp(f.hvmbTwistDeg || 15, 6, 26) : 15;

        const targetExplode = unfoldRef.current ? 1 : 0;
        smoothExplode += (targetExplode - smoothExplode) * (1 - Math.exp(-dt * 4.2));
        const targetFibers = fibersRef.current ? 1 : 0;
        smoothFibers += (targetFibers - smoothFibers) * (1 - Math.exp(-dt * 5.0));

        // Buckberg 4-phase systolic mechanical envelope
        let systolicEnv = 0;
        if (beatPhase < DEFAULT_PHASE_BOUNDS.ivcEnd) {
          systolicEnv = 0.25 * (beatPhase / DEFAULT_PHASE_BOUNDS.ivcEnd);
        } else if (beatPhase < DEFAULT_PHASE_BOUNDS.ejectEnd) {
          const t =
            (beatPhase - DEFAULT_PHASE_BOUNDS.ivcEnd) /
            (DEFAULT_PHASE_BOUNDS.ejectEnd - DEFAULT_PHASE_BOUNDS.ivcEnd);
          systolicEnv = 0.25 + 0.75 * Math.sin(t * Math.PI * 0.68);
        } else if (beatPhase < DEFAULT_PHASE_BOUNDS.ivrEnd) {
          const t =
            (beatPhase - DEFAULT_PHASE_BOUNDS.ejectEnd) /
            (DEFAULT_PHASE_BOUNDS.ivrEnd - DEFAULT_PHASE_BOUNDS.ejectEnd);
          systolicEnv = (1 - t) * 0.84;
        } else {
          systolicEnv = 0.03 * Math.sin(beatPhase * Math.PI * 2);
        }
        const netTwistRad = ((twistDeg * Math.PI) / 180) * systolicEnv;

        // 1. Update hero molten champagne-gold Buckberg Double-Helix & Apical Vortex
        updateMoltenBuckbergHelix(
          moltenHelix,
          smoothExplode,
          netTwistRad,
          systolicEnv,
          beatPhase,
          beatPulse,
          nowSec
        );

        // 2. Fade smoked-crystal shell, vessel rim collars, aortic glow & gold coronaries cleanly when unfolding helix
        const shellVis = clamp(1 - smoothExplode * 1.45, 0, 1);
        frontGlassMesh.visible = shellVis > 0.02;
        backGlassMesh.visible = shellVis > 0.02;
        vesselCollars.group.visible = shellVis > 0.02;
        aorticGlow.group.visible = shellVis > 0.02;
        coronaryFiligree.group.visible = shellVis > 0.02;

        if (shellVis > 0.02) {
          frontGlassMat.uniforms.uPulse.value = beatPulse;
          frontGlassMat.uniforms.uOpacity.value = shellVis;
          frontGlassMat.uniforms.uNetTwistRad.value = netTwistRad;
          frontGlassMat.uniforms.uSystolicEnv.value = systolicEnv;
          backGlassMat.uniforms.uPulse.value = beatPulse;
          backGlassMat.uniforms.uOpacity.value = shellVis;
          backGlassMat.uniforms.uNetTwistRad.value = netTwistRad;
          backGlassMat.uniforms.uSystolicEnv.value = systolicEnv;
          vesselCollars.lipMats.forEach((lm) => {
            lm.uniforms.uOpacity.value = shellVis;
          });

          updateMoltenAorticGlow(aorticGlow, beatPhase, beatPulse, shellVis);
          coronaryFiligree.material.uniforms.uOpacity.value = 0.95 * shellVis;
          coronaryFiligree.material.uniforms.uPulse.value = beatPulse;
        }

        // Optional +-60° DT-MRI Fiber Weave & His-Purkinje (ONLY visible when user clicks ±60° Fibers!)
        const fiberVis = smoothFibers * shellVis;
        dtLines.visible = fiberVis > 0.02;
        biventricular.anatomyGroup.visible = fiberVis > 0.02;
        if (fiberVis > 0.02) {
          updateDtMriTractsInPlace(dtTracts, netTwistRad, systolicEnv);
          updatePurkinjeConductionInPlace(
            biventricular.purkinjeLines,
            biventricular.purkinjeOrder,
            beatPhase,
            DEFAULT_PHASE_BOUNDS.qrsEnd
          );
          dtMat.opacity = 0.58 * fiberVis;
          biventricular.purkinjeMat.opacity = (0.65 + beatPulse * 0.35) * fiberVis;
        }

        // Responsive scale & serene breathing motion
        const aspect = Math.max(0.45, viewW / Math.max(1, viewH));
        const unfoldFit = 1 - smoothExplode * (aspect < 0.85 ? 0.32 : 0.14);
        const modeScale = (curMode === 'torus' ? 0.72 : 1.06) * unfoldFit;
        const breathScale = 1 + (breathVal - 0.5) * 0.024;
        heartRoot.scale.setScalar(modeScale * breathScale);
        heartRoot.position.y = curMode === 'torus' ? -0.10 : 0.02;

        warmCoreLight.intensity = 2.6 + beatPulse * 2.4;

        // Mode III-A double-torus visibility & motion
        const isTorus = curMode === 'torus';
        torusField.group.visible = isTorus;
        if (isTorus) {
          torusField.lines.rotation.y = nowSec * 0.14;
          const eqScale = 0.96 + breathVal * 0.07;
          torusField.equatorialRing.scale.setScalar(eqScale);
          torusField.equatorialHalo.scale.setScalar(eqScale);
          (torusField.lines.material as THREE.LineBasicMaterial).opacity = 0.14 + stillness * 0.14;
          const pScale = 1.15 + beatPulse * 0.30;
          torusField.polarLeft.scale.set(pScale, pScale, 1);
          torusField.polarRight.scale.set(pScale, pScale, 1);
        }

        controls.update();
        if (composer) {
          composer.render();
        } else {
          renderer.render(scene, camera);
        }
      };

      rafId = requestAnimationFrame(animate);

      return () => {
        applyQualityRef.current = null;
        cancelAnimationFrame(rafId);
        if (resumeAutoTimer) clearTimeout(resumeAutoTimer);
        ro.disconnect();
        controls.removeEventListener('start', handleControlStart);
        controls.removeEventListener('end', handleControlEnd);
        renderer.domElement.removeEventListener('dblclick', handleDblClick);
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        controls.dispose();

        envRT.dispose();
        composerRT?.dispose();
        composer?.dispose();
        scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Points) {
            obj.geometry?.dispose();
            const m = obj.material;
            if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
            else m?.dispose();
          } else if (obj instanceof THREE.Sprite) {
            obj.material.map?.dispose();
            obj.material.dispose();
          }
        });
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, []);

    if (contextLost) {
      return null;
    }

    return (
      <div
        ref={mountRef}
        className="absolute inset-0 z-10 w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D Smoked Obsidian-Crystal & Molten-Gold Buckberg Helical Heart"
      />
    );
  }
);

export default AlienGlassHeart3D;
