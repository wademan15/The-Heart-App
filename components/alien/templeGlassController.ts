/**
 * One stage for every glass scene outside the Horizon Harp and the 3D heart. A scene is built the
 * first time it is opened and kept, so moving between looks is instant without paying for all of them.
 */

import * as THREE from 'three';
import type { AlienChamberId, AlienLookIndex, AlienRenderFrame } from './alienTypes.ts';
import { stepBack, createGlassTextures, createLivingAir, createLivingTracker, disposeScene, type GlassTextures } from './livingGlassKit.ts';
import { buildSandPlate } from './scenes/cymaticScenes.ts';
import { buildTree } from './scenes/tree.ts';
import { buildFlock, buildGreatEye, buildSea } from './scenes/cymaticWorlds.ts';
import { buildHarp } from './scenes/harp.ts';
import { buildOrbits } from './scenes/orbits.ts';
import { buildGlassHeart, buildHeartField, buildStillPool } from './scenes/vesselScenes.ts';
import { buildBodyOfLight, buildDustFigure } from './scenes/bodyScenes.ts';
import { buildTwoFlames } from './scenes/flames.ts';
import { buildJellyfish } from './scenes/jellyfish.ts';
import { buildLotus } from './scenes/mindScenes.ts';
import { buildEclipse, buildRoseWindow, buildWaterSong } from './scenes/mindWorlds.ts';
import { buildEarth, buildGalaxy, buildSunrise, buildTwoSuns } from './scenes/peaceScenes.ts';
import type { GlassScene } from './scenes/sceneTypes.ts';

type Builder = (tex: GlassTextures) => GlassScene;

const BUILDERS: Record<AlienChamberId, (Builder | null)[]> = {
  // The rest of the Horizon has a stage of its own
  horizon: [null, buildOrbits, buildHarp, null, null],
  cymatic: [buildSandPlate, buildTree, buildFlock, buildGreatEye, buildSea],
  vessel: [buildHeartField, buildStillPool, buildBodyOfLight, buildDustFigure, buildGlassHeart],
  mind: [buildJellyfish, buildRoseWindow, buildEclipse, buildWaterSong, buildLotus],
  peace: [buildTwoSuns, buildGalaxy, buildTwoFlames, buildSunrise, buildEarth]
};

export const hasGlassScene = (chamber: AlienChamberId, look: AlienLookIndex): boolean =>
  BUILDERS[chamber][look] !== null;

export class TempleGlassController {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  private readonly tex = createGlassTextures();
  private readonly air = createLivingAir(this.tex);
  private readonly track = createLivingTracker();
  private readonly built = new Map<string, GlassScene>();
  private active: GlassScene | null = null;

  constructor(aspect = 16 / 9) {
    this.scene.background = new THREE.Color(0x010205);
    this.camera = new THREE.PerspectiveCamera(36, aspect, 0.1, 120);
    this.scene.add(this.air.group);
  }

  public setScene(chamber: AlienChamberId, look: AlienLookIndex) {
    const build = BUILDERS[chamber][look];
    if (!build) return;
    const key = `${chamber}:${look}`;
    let next = this.built.get(key);
    if (!next) {
      next = build(this.tex);
      this.built.set(key, next);
      this.scene.add(next.group);
    }
    if (next === this.active) return;
    if (this.active) this.active.group.visible = false;
    next.group.visible = true;
    this.active = next;
  }

  public update(chamber: AlienChamberId, look: AlienLookIndex, frame: AlienRenderFrame, aspect: number, pointerX = 0, pointerY = 0) {
    this.setScene(chamber, look);
    const s = this.active;
    if (!s) return;
    const L = this.track(frame);
    const safe = Math.max(0.35, aspect);
    const fov = s.camera.fov ?? 36;
    const z = s.camera.hold ? s.camera.z : s.camera.z * stepBack(safe);
    if (this.camera.fov !== fov || Math.abs(this.camera.aspect - safe) > 1e-5) {
      this.camera.fov = fov;
      this.camera.aspect = safe;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(pointerX * 0.45, (s.camera.y ?? 0) + pointerY * 0.35, z - (L.breath - 0.5) * 0.18);
    this.camera.lookAt(0, s.camera.lookY ?? 0, 0);
    const visHalfW = Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * z * safe;
    s.update(frame, L, visHalfW, safe);
    this.air.update(L, s.center[0], s.center[1], s.dust ?? 1);
  }

  public dispose() {
    disposeScene(this.scene);
    this.tex.star.dispose();
    this.tex.glow.dispose();
    this.tex.cyan.dispose();
  }
}
