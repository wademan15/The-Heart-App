/**
 * Chamber I (The Horizon Harp) — Live 60fps Smoked Blown-Glass & Molten-Gold 3D Stage
 * Renders all 5 Concept 1 visualizers (I-A through I-E) inside a single persistent Three.js
 * WebGL context with ACES Filmic tone-mapping + HDR UnrealBloomPass for zero-lag look switching.
 */

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { detectSoftwareWebGL } from '../shared/ThreeStage';
import { HorizonGlassController } from './horizonGlassScenes';
import type { AlienLookIndex, AlienRenderFrame, ResolvedAlienQuality } from './alienTypes';

export interface AlienHorizonGlass3DProps {
  look: AlienLookIndex;
  frameRef: React.MutableRefObject<AlienRenderFrame | null>;
  anchorsRef?: React.MutableRefObject<Record<string, { xPct: number; yPct: number }>>;
  projectAnchorsEnabled?: boolean;
  quality?: ResolvedAlienQuality;
  onFpsSample?: (fps: number) => void;
  onFallbackChange?: (usingFallback: boolean) => void;
}

const QUALITY_CONFIG: Record<
  ResolvedAlienQuality,
  { maxDpr: number; maxPixels: number; useBloom: boolean; bloomScale: number; samples: number }
> = {
  performance: { maxDpr: 1.0, maxPixels: 1_050_000, useBloom: false, bloomScale: 0.25, samples: 0 },
  balanced: { maxDpr: 1.15, maxPixels: 1_450_000, useBloom: true, bloomScale: 0.30, samples: 0 },
  high: { maxDpr: 1.35, maxPixels: 2_000_000, useBloom: true, bloomScale: 0.38, samples: 0 },
  ultra: { maxDpr: 1.75, maxPixels: 3_200_000, useBloom: true, bloomScale: 0.50, samples: 0 }
};

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export const AlienHorizonGlass3D: React.FC<AlienHorizonGlass3DProps> = React.memo(
  ({ look, frameRef, anchorsRef, projectAnchorsEnabled = false, quality = 'high', onFpsSample, onFallbackChange }) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const [contextLost, setContextLost] = useState(false);

    const lookRef = useRef<AlienLookIndex>(look);
    lookRef.current = look;
    const anchorsOutRef = useRef(anchorsRef);
    anchorsOutRef.current = anchorsRef;
    const projectAnchorsEnabledRef = useRef(projectAnchorsEnabled);
    projectAnchorsEnabledRef.current = projectAnchorsEnabled;
    const qualityRef = useRef<ResolvedAlienQuality>(quality);
    qualityRef.current = quality;
    const applyQualityRef = useRef<((q: ResolvedAlienQuality) => void) | null>(null);
    const onFpsSampleRef = useRef(onFpsSample);
    onFpsSampleRef.current = onFpsSample;
    const fallbackCbRef = useRef(onFallbackChange);
    fallbackCbRef.current = onFallbackChange;

    useEffect(() => {
      applyQualityRef.current?.(quality);
    }, [quality]);

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      setContextLost(false);
      fallbackCbRef.current?.(false);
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
        fallbackCbRef.current?.(true);
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.setClearColor(0x010205, 1);

      let viewW = Math.max(1, container.clientWidth);
      let viewH = Math.max(1, container.clientHeight);
      renderer.setSize(viewW, viewH);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const controller = new HorizonGlassController(viewW / viewH);
      controller.setLook(lookRef.current, viewW / viewH);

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
        controller.setQuality(q);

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
              samples: cfg.samples
            }
          );
          composer = new EffectComposer(renderer, composerRT);
          composer.setPixelRatio(effDpr);
          composer.addPass(new RenderPass(controller.scene, controller.camera));
          const bloomW = Math.max(1, Math.floor(w * cfg.bloomScale));
          const bloomH = Math.max(1, Math.floor(h * cfg.bloomScale));
          const pass = new UnrealBloomPass(new THREE.Vector2(bloomW, bloomH), 0.24, 0.38, 0.86);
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

      // Gentle subtle parallax tilt so studio glass softbox reflections shimmer organically
      let targetPtrX = 0;
      let targetPtrY = 0;
      let smoothPtrX = 0;
      let smoothPtrY = 0;
      const onPointerMove = (e: PointerEvent) => {
        const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
        targetPtrX = clamp(nx, -1, 1);
        targetPtrY = clamp(-ny, -1, 1);
      };
      window.addEventListener('pointermove', onPointerMove, { passive: true });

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
          renderer.setPixelRatio(effDpr);
          renderer.setSize(w, h, false);
          controller.applyCameraForLook(lookRef.current, w / h, smoothPtrX, smoothPtrY);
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
        fallbackCbRef.current?.(true);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);

      let rafId = 0;
      let prevMs = performance.now();
      let fpsFrames = 0;
      let fpsWindowStart = prevMs;

      const animate = (nowMs: number) => {
        rafId = requestAnimationFrame(animate);
        const dt = clamp((nowMs - prevMs) / 1000, 0.001, 0.05);
        prevMs = nowMs;

        fpsFrames++;
        const fpsElapsed = nowMs - fpsWindowStart;
        if (fpsElapsed >= 500) {
          const fps = (fpsFrames * 1000) / fpsElapsed;
          onFpsSampleRef.current?.(Math.round(fps));
          fpsFrames = 0;
          fpsWindowStart = nowMs;
        }

        const smoothK = 1 - Math.exp(-dt * 3.0);
        smoothPtrX += (targetPtrX - smoothPtrX) * smoothK;
        smoothPtrY += (targetPtrY - smoothPtrY) * smoothK;

        const f = frameRef.current;
        if (!f) return;

        controller.update(lookRef.current, f, viewW / viewH, smoothPtrX, smoothPtrY);
        if (projectAnchorsEnabledRef.current && anchorsOutRef.current) {
          controller.projectAnchors(lookRef.current, anchorsOutRef.current.current);
        }

        if (composer) {
          composer.render();
        } else {
          renderer.render(controller.scene, controller.camera);
        }
      };

      rafId = requestAnimationFrame(animate);

      return () => {
        applyQualityRef.current = null;
        cancelAnimationFrame(rafId);
        window.removeEventListener('pointermove', onPointerMove);
        ro.disconnect();
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        composerRT?.dispose();
        composer?.dispose();
        controller.dispose();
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
        className="pointer-events-none absolute inset-0 z-10 w-full h-full"
        aria-label="Chamber I Smoked Blown-Glass and Molten-Gold 3D Biofeedback Visualizer"
      />
    );
  }
);

export default AlienHorizonGlass3D;
