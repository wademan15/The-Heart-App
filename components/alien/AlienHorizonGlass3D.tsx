/**
 * Chamber I (The Horizon Harp) — Live 60fps Smoked Blown-Glass & Molten-Gold 3D Stage
 * Renders all 5 Concept 1 visualizers (I-A through I-E) inside a single persistent Three.js
 * WebGL context with ACES Filmic tone-mapping + Dual-Kawase FastHdrBloomPipeline for zero-lag look switching.
 */

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { detectSoftwareWebGL } from '../shared/ThreeStage';
import { isMotionCalm } from '../../services/motionPreference';
import { FastHdrBloomPipeline } from './fastHdrBloom';
import { HorizonGlassController } from './horizonGlassScenes';
import {
  DEFAULT_HORIZON_1A_TUNING,
  type AlienLookIndex,
  type AlienRenderFrame,
  type HorizonLook1ATuning,
  type ResolvedAlienQuality
} from './alienTypes';

export interface AlienHorizonGlass3DProps {
  look: AlienLookIndex;
  frameRef: React.MutableRefObject<AlienRenderFrame | null>;
  anchorsRef?: React.MutableRefObject<Record<string, { xPct: number; yPct: number }>>;
  projectAnchorsEnabled?: boolean;
  quality?: ResolvedAlienQuality;
  look1ATuning?: HorizonLook1ATuning;
  onFpsSample?: (fps: number) => void;
  onFallbackChange?: (usingFallback: boolean) => void;
  renderStepRef?: React.MutableRefObject<((nowMs: number) => void) | null>;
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
  ({
    look,
    frameRef,
    anchorsRef,
    projectAnchorsEnabled = false,
    quality = 'high',
    look1ATuning = DEFAULT_HORIZON_1A_TUNING,
    onFpsSample,
    onFallbackChange,
    renderStepRef
  }) => {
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
    const look1ATuningRef = useRef<HorizonLook1ATuning>(look1ATuning);
    look1ATuningRef.current = look1ATuning;
    const applyQualityRef = useRef<((q: ResolvedAlienQuality) => void) | null>(null);
    const applyTuningRef = useRef<((lk: AlienLookIndex, t: HorizonLook1ATuning) => void) | null>(null);
    const onFpsSampleRef = useRef(onFpsSample);
    onFpsSampleRef.current = onFpsSample;
    const fallbackCbRef = useRef(onFallbackChange);
    fallbackCbRef.current = onFallbackChange;
    const stepTargetRef = useRef(renderStepRef);
    stepTargetRef.current = renderStepRef;

    useEffect(() => {
      applyQualityRef.current?.(quality);
    }, [quality]);

    useEffect(() => {
      applyTuningRef.current?.(look, look1ATuning);
    }, [look, look1ATuning]);

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      setContextLost(false);
      fallbackCbRef.current?.(false);
      const isSoftwareGl = detectSoftwareWebGL();

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: false,
          powerPreference: 'default',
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
      if (!isSoftwareGl) {
        renderer.compile(controller.scene, controller.camera);
      }

      const bloomPipeline = new FastHdrBloomPipeline(renderer, {
        strength: lookRef.current === 0 ? look1ATuningRef.current.bloomStrength : 0.24,
        radius: lookRef.current === 0 ? look1ATuningRef.current.bloomRadius : 0.38,
        threshold: lookRef.current === 0 ? look1ATuningRef.current.bloomThreshold : 0.86,
        exposure: 1.08,
        enabled: !isSoftwareGl
      });

      const applyTuning = (lk: AlienLookIndex, t: HorizonLook1ATuning) => {
        controller.setLook1ATuning(t);
        if (lk === 0) {
          bloomPipeline.setBloomParams({
            strength: t.bloomStrength,
            radius: t.bloomRadius,
            threshold: t.bloomThreshold
          });
        } else {
          bloomPipeline.setBloomParams({
            strength: 0.24,
            radius: 0.38,
            threshold: 0.86
          });
        }
      };
      applyTuningRef.current = applyTuning;
      applyTuning(lookRef.current, look1ATuningRef.current);

      const rebuildQualityPipeline = (q: ResolvedAlienQuality) => {
        const cfg = QUALITY_CONFIG[q] ?? QUALITY_CONFIG.high;
        const w = viewW;
        const h = viewH;
        const pixelBudgetDpr = Math.sqrt(cfg.maxPixels / Math.max(1, w * h));
        const effDpr = isSoftwareGl
          ? 1
          : Math.min(window.devicePixelRatio || 1, cfg.maxDpr, Math.max(1.0, pixelBudgetDpr));
        renderer.setPixelRatio(effDpr);
        renderer.setSize(w, h, false);
        controller.setQuality(q);

        bloomPipeline.setBloomParams({ enabled: !isSoftwareGl && cfg.useBloom, exposure: 1.08 });
        bloomPipeline.setSize(w, h, effDpr);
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
          bloomPipeline.setSize(w, h, effDpr);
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
      const drivenExternally = Boolean(stepTargetRef.current);

      const renderFrame = (nowMs: number) => {
        const dt = clamp((nowMs - prevMs) / 1000, 0.001, 0.05);
        prevMs = nowMs;

        if (!drivenExternally && onFpsSampleRef.current) {
          fpsFrames++;
          const fpsElapsed = nowMs - fpsWindowStart;
          if (fpsElapsed >= 500) {
            const fps = (fpsFrames * 1000) / fpsElapsed;
            onFpsSampleRef.current(Math.round(fps));
            fpsFrames = 0;
            fpsWindowStart = nowMs;
          }
        }

        const smoothK = 1 - Math.exp(-dt * 3.0);
        // The view leans toward the pointer, except while motion is calm
        const lean = isMotionCalm() ? 0 : 1;
        smoothPtrX += (targetPtrX * lean - smoothPtrX) * smoothK;
        smoothPtrY += (targetPtrY * lean - smoothPtrY) * smoothK;

        const f = frameRef.current;
        if (!f) return;

        controller.update(lookRef.current, f, viewW / viewH, smoothPtrX, smoothPtrY);
        if (projectAnchorsEnabledRef.current && anchorsOutRef.current) {
          controller.projectAnchors(lookRef.current, anchorsOutRef.current.current);
        }

        bloomPipeline.render(controller.scene, controller.camera);
      };

      if (stepTargetRef.current) {
        stepTargetRef.current.current = renderFrame;
      }

      const animate = (nowMs: number) => {
        rafId = requestAnimationFrame(animate);
        renderFrame(nowMs);
      };

      if (!drivenExternally) {
        rafId = requestAnimationFrame(animate);
      }

      return () => {
        applyQualityRef.current = null;
        applyTuningRef.current = null;
        if (stepTargetRef.current && stepTargetRef.current.current === renderFrame) {
          stepTargetRef.current.current = null;
        }
        if (rafId) cancelAnimationFrame(rafId);
        window.removeEventListener('pointermove', onPointerMove);
        ro.disconnect();
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        bloomPipeline.dispose();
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
