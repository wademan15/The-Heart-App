/**
 * Interactive Full-3D Optical Glassmorphic Helical Heart Stage (Three.js WebGL)
 * Renders Buckberg (2002) / Torrent-Guasp HVMB double-helix anatomy inside a
 * sculpted refractive blown-glass heart with complete Aortic Arch (3 branches),
 * Pulmonary Trunk bifurcation, SVC/IVC, Atria, Coronaries, +-60 deg fiber lattice,
 * and live His-Purkinje + golden systolic ejection physics at locked 60 fps.
 */

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { detectSoftwareWebGL } from '../shared/ThreeStage';
import {
  createBiventricularStructures,
  createDtMriTractographyGeometry,
  updateDtMriTractsInPlace,
  updatePurkinjeConductionInPlace,
  type CyclePhaseBounds
} from '../modules/hvmb/hvmbAnatomy';
import {
  create3DAcousticWavefronts,
  create3DDoubleTorusField,
  createGlassFiberNormalTexture,
  createGlassGreatVessels,
  createGlassRimOverlayMaterial,
  createGlassStudioEnvironment,
  createHighResGlassHvmbGeometry,
  createSculptedVentricularShell,
  updateGlassAorticFlow,
  updateHighResGlassHvmbInPlace,
  updateSculptedVentricularShell
} from './glassHeartAnatomy';
import type { AlienRenderFrame } from './alienTypes';

export type GlassHeartMode = 'aorta' | 'torus';

export interface AlienGlassHeart3DProps {
  mode: GlassHeartMode;
  frameRef: React.MutableRefObject<AlienRenderFrame | null>;
  unfoldHelix: boolean;
  emphasizeFibers: boolean;
  onUserInteract?: () => void;
}

const DEFAULT_PHASE_BOUNDS: CyclePhaseBounds = {
  qrsEnd: 0.11,
  ivcEnd: 0.16,
  ejectEnd: 0.44,
  ivrEnd: 0.56,
  fillEnd: 0.80
};

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export const AlienGlassHeart3D: React.FC<AlienGlassHeart3DProps> = React.memo(
  ({ mode, frameRef, unfoldHelix, emphasizeFibers, onUserInteract }) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const [contextLost, setContextLost] = useState(false);

    // Live prop refs so the 60 fps rAF loop never tears down WebGL on prop toggles
    const modeRef = useRef<GlassHeartMode>(mode);
    const unfoldRef = useRef<boolean>(unfoldHelix);
    const fibersRef = useRef<boolean>(emphasizeFibers);
    const interactCbRef = useRef(onUserInteract);

    modeRef.current = mode;
    unfoldRef.current = unfoldHelix;
    fibersRef.current = emphasizeFibers;
    interactCbRef.current = onUserInteract;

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
      renderer.toneMappingExposure = 1.22;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x02040a, 1);

      const initW = Math.max(1, container.clientWidth);
      const initH = Math.max(1, container.clientHeight);
      renderer.setSize(initW, initH);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.touchAction = 'none';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x02040a);

      // Subtle deep cosmic sapphire-teal radial backdrop behind the heart (optically refracted through the 1.52-IOR glass!)
      const auraCanvas = document.createElement('canvas');
      auraCanvas.width = 256;
      auraCanvas.height = 256;
      const actx = auraCanvas.getContext('2d');
      if (actx) {
        const ag = actx.createRadialGradient(128, 128, 8, 128, 128, 128);
        ag.addColorStop(0, 'rgba(14, 74, 110, 0.55)');
        ag.addColorStop(0.42, 'rgba(8, 38, 62, 0.28)');
        ag.addColorStop(1, 'rgba(2, 4, 10, 0)');
        actx.fillStyle = ag;
        actx.fillRect(0, 0, 256, 256);
      }
      const auraTex = new THREE.CanvasTexture(auraCanvas);
      auraTex.colorSpace = THREE.SRGBColorSpace;
      const auraSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: auraTex,
          transparent: true,
          depthWrite: false,
          opacity: 0.95
        })
      );
      auraSprite.scale.set(16, 16, 1);
      auraSprite.position.set(0, 0.1, -6.5);
      scene.add(auraSprite);

      // Custom high-contrast dark-studio HDR lightbox for liquid blown-glass reflections & refraction
      const envRT = createGlassStudioEnvironment(renderer);
      scene.environment = envRT.texture;

      // Camera configured dynamically for desktop widescreen & mobile portrait framing
      const camera = new THREE.PerspectiveCamera(40, initW / initH, 0.1, 80);
      const computeIdealCamera = (w: number, h: number, m: GlassHeartMode) => {
        const aspect = Math.max(0.45, w / Math.max(1, h));
        if (m === 'torus') {
          const d = aspect < 1.0 ? 10.6 / Math.max(0.56, aspect * 1.08) : 8.7;
          return { pos: new THREE.Vector3(0.4, 2.35, d), target: new THREE.Vector3(0, 0.05, 0) };
        }
        const d = aspect < 0.85 ? 6.9 / Math.max(0.56, aspect * 1.15) : 5.45;
        return { pos: new THREE.Vector3(0.55, 0.55, d), target: new THREE.Vector3(0.05, 0.28, 0) };
      };

      const initCam = computeIdealCamera(initW, initH, modeRef.current);
      camera.position.copy(initCam.pos);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.065;
      controls.enablePan = false;
      controls.rotateSpeed = 0.72;
      controls.zoomSpeed = 0.78;
      controls.minDistance = 2.6;
      controls.maxDistance = 15.5;
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.42;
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
        }, 3200);
      };
      controls.addEventListener('start', handleControlStart);
      controls.addEventListener('end', handleControlEnd);

      const handleDblClick = () => {
        const w = Math.max(1, container.clientWidth);
        const h = Math.max(1, container.clientHeight);
        const ideal = computeIdealCamera(w, h, modeRef.current);
        camera.position.copy(ideal.pos);
        controls.target.copy(ideal.target);
        controls.autoRotate = true;
        controls.update();
      };
      renderer.domElement.addEventListener('dblclick', handleDblClick);

      // 4-point optical glass studio lighting rig
      const hemiLight = new THREE.HemisphereLight(0xb8e6ff, 0x091624, 0.65);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xeef8ff, 2.2);
      keyLight.position.set(4.5, 7.0, 5.5);
      scene.add(keyLight);

      const cyanRim = new THREE.DirectionalLight(0x22d3ee, 1.9);
      cyanRim.position.set(-6.5, 1.5, 2.0);
      scene.add(cyanRim);

      const goldRim = new THREE.DirectionalLight(0xfbbf24, 1.65);
      goldRim.position.set(6.5, 0.8, 2.2);
      scene.add(goldRim);

      // Internal pulsing bioluminescent heart-core light (radiates outward through the blown glass!)
      const innerCoreLight = new THREE.PointLight(0x38bdf8, 2.8, 7.5, 1.6);
      innerCoreLight.position.set(0.15, -0.22, 0.08);
      scene.add(innerCoreLight);

      // ======================================================================
      // HEART ROOT ASSEMBLY (with authentic anatomical thoracic oblique tilt)
      // ======================================================================
      const heartRoot = new THREE.Group();
      scene.add(heartRoot);

      // 1. High-Res Buckberg / Torrent-Guasp Continuous Double-Helix Myocardial Band (INSIDE the glass heart!)
      // Rendered as opaque luminous crystal so Three.js refracts it through the 1.52-IOR blown-glass heart shell!
      const fiberBump = createGlassFiberNormalTexture();
      const hvmbGeo = createHighResGlassHvmbGeometry();
      const hvmbMat = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.16,
        metalness: 0.10,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        iridescence: 0.85,
        iridescenceIOR: 1.36,
        iridescenceThicknessRange: [160, 480],
        bumpMap: fiberBump,
        bumpScale: 0.025,
        emissive: new THREE.Color(0x0c4a6e),
        emissiveIntensity: 0.52,
        side: THREE.DoubleSide
      });
      const hvmbMesh = new THREE.Mesh(hvmbGeo, hvmbMat);
      hvmbMesh.renderOrder = 1;
      heartRoot.add(hvmbMesh);

      // Luminous glowing crystal edge wire tracing the HVMB centerline & apical vortex
      const hvmbRimMat = createGlassRimOverlayMaterial(0x67e8f9, 0xfde68a, 0.58);
      const hvmbRimMesh = new THREE.Mesh(hvmbGeo, hvmbRimMat);
      hvmbRimMesh.renderOrder = 2;
      heartRoot.add(hvmbRimMesh);

      // 2. Poveda / Buckberg +-60 deg Transmural Helical Fiber Lattice + His-Purkinje Electrical Network
      const dtTracts = createDtMriTractographyGeometry();
      const dtMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const dtLines = new THREE.LineSegments(dtTracts.geometry, dtMat);
      dtLines.renderOrder = 3;
      heartRoot.add(dtLines);

      const biventricular = createBiventricularStructures(isSoftwareGl);
      // Use the anatomically mapped His-Purkinje conduction network & translucent inner LV/RV cavities
      biventricular.vesselsGroup.visible = false; // replaced by our full blown-glass great vessels + 3 arch branches!
      biventricular.septumMesh.visible = false;
      biventricular.lvMat.opacity = isSoftwareGl ? 0.10 : 0.16;
      biventricular.rvMat.opacity = 0.10;
      heartRoot.add(biventricular.anatomyGroup);

      // 3. Sculpted Anatomical Blown-Glass Biventricular Epicardial Shell
      // Uses true hardware MeshPhysicalMaterial transmission (transparent: false) so the internal Buckberg
      // double-helix is optically refracted & magnified through the curved 1.52-IOR blown glass wall!
      const heartShell = createSculptedVentricularShell();
      const shellGlassMat = new THREE.MeshPhysicalMaterial({
        color: 0xe8f6ff,
        roughness: 0.04,
        metalness: 0.02,
        transmission: isSoftwareGl ? 0 : 0.94,
        ior: 1.52,
        thickness: 1.45,
        attenuationColor: new THREE.Color(0x38bdf8),
        attenuationDistance: 3.4,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        iridescence: 0.95,
        iridescenceIOR: 1.42,
        iridescenceThicknessRange: [150, 540],
        transparent: isSoftwareGl,
        opacity: isSoftwareGl ? 0.24 : 1.0,
        depthWrite: !isSoftwareGl,
        side: THREE.FrontSide
      });
      const shellMesh = new THREE.Mesh(heartShell.geometry, shellGlassMat);
      shellMesh.renderOrder = 5;
      heartRoot.add(shellMesh);

      const shellRimMat = createGlassRimOverlayMaterial(0x7dd3fc, 0xfde68a, 0.88);
      const shellRimMesh = new THREE.Mesh(heartShell.geometry, shellRimMat);
      shellRimMesh.scale.setScalar(1.008);
      shellRimMesh.renderOrder = 6;
      heartRoot.add(shellRimMesh);

      // 4. Complete Blown-Glass Great Vessels (Aortic Arch + 3 Branches + Pulmonary Bifurcation + SVC/IVC + Atria + Coronaries)
      const vessels = createGlassGreatVessels(isSoftwareGl);
      heartRoot.add(vessels.group);

      // 5. Mode-Specific 3D Cosmic Fields (living inside the same Three.js scene so the glass heart REFRACTS them!)
      const torusField = create3DDoubleTorusField();
      scene.add(torusField.group);

      const acousticWaves = create3DAcousticWavefronts();
      scene.add(acousticWaves.group);

      // Subtle floating cosmic stardust motes for deep parallax behind the glass heart
      const dustCount = 110;
      const dustPos = new Float32Array(dustCount * 3);
      for (let i = 0; i < dustCount; i++) {
        const r = 3.5 + ((i * 73) % 100) / 14;
        const theta = (i * 2.399963) % (Math.PI * 2);
        const y = (((i * 41) % 100) / 100 - 0.5) * 7.2;
        dustPos[i * 3] = Math.cos(theta) * r;
        dustPos[i * 3 + 1] = y;
        dustPos[i * 3 + 2] = Math.sin(theta) * r - 1.5;
      }
      const dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
      const dustMat = new THREE.PointsMaterial({
        color: 0xbae6fd,
        size: 0.036,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const dustPoints = new THREE.Points(dustGeo, dustMat);
      scene.add(dustPoints);

      // Responsive ResizeObserver
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.max(1, Math.floor(entry.contentRect.width));
          const h = Math.max(1, Math.floor(entry.contentRect.height));
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h, false);
        }
      });
      ro.observe(container);

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);

      // ======================================================================
      // 60 FPS SILK-SMOOTH PHYSICS & RENDERING LOOP
      // ======================================================================
      let rafId = 0;
      let prevTime = performance.now();
      let smoothExplode = 0;
      let smoothFibers = 0;
      let lastMode: GlassHeartMode = modeRef.current;
      const tmpColor = new THREE.Color();

      const animate = (nowMs: number) => {
        rafId = requestAnimationFrame(animate);
        const dt = clamp((nowMs - prevTime) / 1000, 0.001, 0.05);
        prevTime = nowMs;

        const curMode = modeRef.current;
        if (curMode !== lastMode) {
          lastMode = curMode;
          const w = Math.max(1, container.clientWidth);
          const h = Math.max(1, container.clientHeight);
          const ideal = computeIdealCamera(w, h, curMode);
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

        // Smooth C1 easing for Buckberg helix unfolding & +-60 deg fiber emphasis
        const targetExplode = unfoldRef.current ? 1 : 0;
        smoothExplode += (targetExplode - smoothExplode) * (1 - Math.exp(-dt * 4.2));
        const targetFibers = fibersRef.current ? 1 : 0;
        smoothFibers += (targetFibers - smoothFibers) * (1 - Math.exp(-dt * 5.0));

        // Buckberg systolic envelope (smooth rise during IVC/ejection, active recoil during IVR)
        let systolicEnv = 0;
        if (beatPhase < DEFAULT_PHASE_BOUNDS.ivcEnd) {
          systolicEnv = 0.25 * (beatPhase / DEFAULT_PHASE_BOUNDS.ivcEnd);
        } else if (beatPhase < DEFAULT_PHASE_BOUNDS.ejectEnd) {
          const t = (beatPhase - DEFAULT_PHASE_BOUNDS.ivcEnd) / (DEFAULT_PHASE_BOUNDS.ejectEnd - DEFAULT_PHASE_BOUNDS.ivcEnd);
          systolicEnv = 0.25 + 0.75 * Math.sin(t * Math.PI * 0.68);
        } else if (beatPhase < DEFAULT_PHASE_BOUNDS.ivrEnd) {
          const t = (beatPhase - DEFAULT_PHASE_BOUNDS.ejectEnd) / (DEFAULT_PHASE_BOUNDS.ivrEnd - DEFAULT_PHASE_BOUNDS.ejectEnd);
          systolicEnv = (1 - t) * 0.84;
        } else {
          systolicEnv = 0.04 * Math.sin(beatPhase * Math.PI * 2);
        }
        const netTwistRad = ((twistDeg * Math.PI) / 180) * systolicEnv;

        // 1. Update high-res glass Buckberg HVMB double-helix band
        updateHighResGlassHvmbInPlace(
          hvmbGeo,
          smoothExplode,
          netTwistRad,
          systolicEnv,
          beatPhase,
          DEFAULT_PHASE_BOUNDS
        );
        hvmbMat.emissiveIntensity = 0.34 + beatPulse * 0.44 + smoothExplode * 0.25;
        hvmbRimMat.uniforms.uPulse.value = beatPulse;

        // 2. Update sculpted glass epicardial shell & +-60 deg DT-MRI helical fibers
        const shellVis = clamp(1 - smoothExplode * 1.45, 0, 1);
        shellMesh.visible = shellVis > 0.02;
        shellRimMesh.visible = shellVis > 0.02;
        vessels.group.visible = shellVis > 0.02;
        biventricular.anatomyGroup.visible = shellVis > 0.02;
        dtLines.visible = shellVis > 0.02;

        if (shellVis > 0.02) {
          updateSculptedVentricularShell(heartShell, netTwistRad, systolicEnv);
          updateDtMriTractsInPlace(dtTracts, netTwistRad, systolicEnv);
          updatePurkinjeConductionInPlace(
            biventricular.purkinjeLines,
            biventricular.purkinjeOrder,
            beatPhase,
            DEFAULT_PHASE_BOUNDS.qrsEnd
          );
          updateGlassAorticFlow(vessels, beatPhase, beatPulse, nowSec);

          shellRimMat.uniforms.uPulse.value = beatPulse;
          shellRimMat.uniforms.uOpacity.value = shellVis * (1 - smoothFibers * 0.35);

          const shellFading = shellVis < 0.98 || smoothFibers > 0.05;
          const nextShellTransp = isSoftwareGl || shellFading;
          if (shellGlassMat.transparent !== nextShellTransp) {
            shellGlassMat.transparent = nextShellTransp;
            shellGlassMat.depthWrite = !nextShellTransp;
            shellGlassMat.needsUpdate = true;
          }
          shellGlassMat.opacity = (isSoftwareGl ? 0.24 : 1.0) * shellVis * (1 - smoothFibers * 0.42);

          vessels.rimMaterials.forEach((rm) => {
            rm.uniforms.uPulse.value = beatPulse;
            rm.uniforms.uOpacity.value = shellVis;
          });
          vessels.glassMaterials.forEach((gm) => {
            const nextVTransp = isSoftwareGl || shellVis < 0.98;
            if (gm.transparent !== nextVTransp) {
              gm.transparent = nextVTransp;
              gm.depthWrite = !nextVTransp;
              gm.needsUpdate = true;
            }
            gm.opacity = (isSoftwareGl ? 0.32 : 1.0) * shellVis;
          });

          dtMat.opacity = (0.28 + smoothFibers * 0.56 + beatPulse * 0.14) * shellVis;
          biventricular.purkinjeMat.opacity = (0.58 + beatPulse * 0.42 + smoothFibers * 0.22) * shellVis;
        }

        // Authentic oblique thoracic tilt (levels smoothly when unfolding into flat Torrent-Guasp band)
        const tiltFactor = 1 - smoothExplode;
        heartRoot.rotation.z = -0.22 * tiltFactor;
        heartRoot.rotation.x = 0.07 * tiltFactor;
        const aspect = Math.max(0.45, container.clientWidth / Math.max(1, container.clientHeight));
        const unfoldFit = 1 - smoothExplode * (aspect < 0.85 ? 0.34 : 0.14);
        const modeScale = (curMode === 'torus' ? 0.68 : 1.0) * unfoldFit;
        const breathScale = 1 + (breathVal - 0.5) * 0.028;
        heartRoot.scale.setScalar(modeScale * breathScale);
        heartRoot.position.y = curMode === 'torus' ? -0.08 : 0.02 * tiltFactor;

        // Pulse internal bioluminescent light from cool cyan to warm liquid gold on systole
        tmpColor.setHex(0x38bdf8).lerp(new THREE.Color(0xfbbf24), beatPulse * 0.72);
        innerCoreLight.color.copy(tmpColor);
        innerCoreLight.intensity = 2.4 + beatPulse * 3.2;

        // 3. Mode-specific 3D fields (Double-Torus in III-A vs Acoustic Wavefronts in III-E)
        const isTorus = curMode === 'torus';
        torusField.group.visible = isTorus;
        acousticWaves.group.visible = !isTorus;

        if (isTorus) {
          torusField.lines.rotation.y = nowSec * 0.14;
          const eqScale = 0.96 + breathVal * 0.07;
          torusField.equatorialRing.scale.setScalar(eqScale);
          torusField.equatorialHalo.scale.setScalar(eqScale);
          (torusField.lines.material as THREE.LineBasicMaterial).opacity = 0.15 + stillness * 0.16;
          const pScale = 1.15 + beatPulse * 0.32;
          torusField.polarLeft.scale.set(pScale, pScale, 1);
          torusField.polarRight.scale.set(pScale, pScale, 1);
        } else {
          // 5 continuous expanding 3D aquamarine acoustic crescent wavefronts flanking the heart
          for (let i = 0; i < acousticWaves.arcs.length; i++) {
            const arc = acousticWaves.arcs[i];
            const idx = arc.userData.index as number;
            const ph = (nowSec * 0.32 + idx / 5) % 1;
            const sc = 0.68 + ph * 1.15;
            arc.scale.set(sc, sc, 1);
            const env = Math.sin(ph * Math.PI);
            (arc.material as THREE.MeshBasicMaterial).opacity = env * (0.24 + beatPulse * 0.16);
          }
          // Keep acoustic wavefront arcs facing camera smoothly
          acousticWaves.group.quaternion.copy(camera.quaternion);
        }

        dustPoints.rotation.y = nowSec * 0.025;

        controls.update();
        renderer.render(scene, camera);
      };

      rafId = requestAnimationFrame(animate);

      return () => {
        cancelAnimationFrame(rafId);
        if (resumeAutoTimer) clearTimeout(resumeAutoTimer);
        ro.disconnect();
        controls.removeEventListener('start', handleControlStart);
        controls.removeEventListener('end', handleControlEnd);
        renderer.domElement.removeEventListener('dblclick', handleDblClick);
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        controls.dispose();

        // Full GPU resource cleanup
        envRT.dispose();
        fiberBump.dispose();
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
        aria-label="Interactive 3D Glassmorphic Helical Heart (Buckberg Torrent-Guasp Anatomy)"
      />
    );
  }
);

export default AlienGlassHeart3D;
