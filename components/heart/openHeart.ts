import * as THREE from 'three';
import { FastHdrBloomPipeline } from '../alien/fastHdrBloom';
import { resolvePublicAssetUrl } from '../../services/themeRuntime';
import {
  BEAT_GLSL,
  BLOOD_FRAGMENT,
  BLOOD_VERTEX,
  CHEST_FRAGMENT,
  CHEST_VERTEX,
  LEAFLET_COLOR_GLSL,
  NOISE_GLSL,
  OPENING_GLSL,
  STREAM_FRAGMENT,
  STREAM_VERTEX,
  TISSUE_LIGHT_GLSL,
  TURNED_NORMAL_GLSL
} from './openHeartShaders';
import { VALVE_RINGS } from './valveRings';
import { AO, AC, MC, MO, PICTURE_END, PICTURE_START, ramp } from '../../services/valvePlayhead';
import { heartMotion } from '../../services/heartMotion';

/**
 * The one true heart: the average of 19 healthy hearts scanned by CT (Rodero et al. 2021, Zenodo 4593739,
 * CC BY 4.0), sculpted and painted. Its front wall turns to glass and opens onto the valves.
 */
export interface OpenHeartFrame {
  /** Seconds, for the slow sway and the glint of the blood. Holds still with calm motion. */
  t: number;
  /** Place in the beat, in the picture's own milliseconds from the R peak (services/valvePlayhead.ts). */
  ms: number;
  /** 0 closed to 1 fully open. */
  open: number;
  /** 0..1 gold, and how far it has spread from the middle. */
  gold: number;
  wave: number;
  /** 0..1 how full the lungs are. */
  breath: number;
  /** How far down the picture sits, as a share of its height, to leave room for words. */
  low: number;
  /** True while the user holds/scrubs the beat slider. */
  held?: boolean;
}

type ValveName = 'mv' | 'tv' | 'av';
type Point = [number, number, number];
const v3 = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]);

/** How far the doors stand open at a moment of the beat. */
function valveDoors(t: number) {
  const refill = ramp(MO, 500, t) * (1 - 0.45 * ramp(560, 660, t));
  const topUp = 0.55 + 0.4 * ramp(-170, -120, t) * (1 - ramp(-70, -30, t));
  const inlet = t < 200 ? topUp * (1 - ramp(-14, MC, t)) : refill;
  const outlet = ramp(AO, 100, t) * (1 - ramp(332, AC, t));
  return { inlet, outlet };
}

const CUSPS: Record<ValveName, number> = { mv: 2, tv: 3, av: 3 };
const CUSP_TURN: Record<ValveName, number> = { mv: 0.9, tv: 0.2, av: 0.5 };
const AROUND = 72;
const ALONG = 9;

const PAPILLARY: Record<'mv' | 'tv', Point[]> = {
  mv: [[34, 8, -14], [31, 5, -15], [22, 16, -20], [25, 17, -22]],
  tv: [[2, -38, -30], [-14, -22, -28], [-6, -44, -16]]
};

/**
 * The ways blood really goes: in and out on the left, then in on the right. On the left it winds into an
 * upright whirl around the long line of the heart and leaves up its middle; on the right the whirl lies on
 * its side. `turns` is how often a stream winds round, `width` how wide it is along the way (mm).
 */
const WAYS: { path: Point[]; width: [at: number, mm: number][]; turns: number }[] = [
  {
    path: [[-2, 36, 44], [0, 29, 26], [5, 19, 10], [18, 5, -5], [29, -11, -19], [37, -21, -32]],
    width: [[0, 13], [0.3, 11], [0.42, 10], [0.6, 19], [0.8, 13], [1, 2]],
    turns: 3.4
  },
  {
    path: [[37, -20, -32], [24, -6, -17], [6, -1, 8], [-8.6, 1, 26], [-17, -4, 42], [-23, -8, 60]],
    width: [[0, 2], [0.3, 6], [0.58, 8], [0.66, 13], [0.78, 11], [1, 11]],
    turns: 1.2
  },
  {
    path: [[-46, 12, 36], [-45, 6, 18], [-32, -5.6, -3], [-20, -15, -13], [-6, -26, -21], [10, -33, -27]],
    width: [[0, 10], [0.35, 13], [0.5, 12], [0.72, 12], [1, 4]],
    turns: 1.3
  }
];
/** The blood gathers in this many streams on each way, so its winding can be seen. */
const STREAMS = 2;
/** Where on each way the blood has just passed a valve. */
const CURL_AT = [0.52, 0.66, 0.5];
const STREAM_ROWS = 64;
const STREAM_SIDES = 7;
const WAY_STEPS = 160;
function widthAt(way: number, at: number): number {
  const w = WAYS[way].width;
  let k = 1;
  while (k < w.length - 1 && at > w[k][0]) k++;
  const f = Math.min(1, Math.max(0, (at - w[k - 1][0]) / (w[k][0] - w[k - 1][0])));
  return w[k - 1][1] + (w[k][1] - w[k - 1][1]) * f * f * (3 - 2 * f);
}
/** Closed, the heart is seen straight from the front, as it sits in the chest: its groove slants, its tip points left. */
const FRONT: Point = [-42, -372, 42];
const FRONT_LOOK: Point = [-3, 6, 40];
/** Open, from the front left, where the mitral valve (lub) and the opened aortic root (dub) are both in plain sight. */
const CAMERA: Point = [94, -262, 199];
const LOOK_AT: Point = [2, -2, 16];
/** The way the cut faces. */
const CUT_FACES = v3([0.07294, -0.78647, 0.61331]);

async function loadPart(name: 'cut' | 'whole', maxTexture: number) {
  const url = (file: string) => resolvePublicAssetUrl(`heart/${file}`);
  const image = async (file: string, srgb: boolean) => {
    const blob = await (await fetch(url(file))).blob();
    const full = await createImageBitmap(blob);
    const bitmap =
      full.width > maxTexture
        ? await createImageBitmap(full, { resizeWidth: maxTexture, resizeHeight: maxTexture, resizeQuality: 'high' })
        : full;
    const texture = new THREE.Texture(bitmap);
    texture.flipY = false;
    texture.anisotropy = 4;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  };
  const [buffer, color, normal, surface] = await Promise.all([
    fetch(url(`${name}.bin`)).then(r => {
      if (!r.ok) throw new Error(`heart/${name}.bin: ${r.status}`);
      return r.arrayBuffer();
    }),
    image(`${name}-c.webp`, true),
    image(`${name}-n.webp`, false),
    image(`${name}-r.webp`, false)
  ]);
  // A small JSON header says where each attribute starts; the numbers follow it
  const headerLength = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength))) as Record<
    'p' | 'n' | 't' | 'a' | 'i',
    [number, number]
  > & { scale: number };
  const bytes = (key: 'p' | 'n' | 't' | 'a' | 'i', size: number) => {
    const from = 4 + headerLength + header[key][0];
    return buffer.slice(from, from + header[key][1] * size);
  };
  const geometry = new THREE.BufferGeometry();
  const position = Float32Array.from(new Int16Array(bytes('p', 2)), v => v / header.scale);
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bytes('n', 1)), 3, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bytes('t', 2)), 2, true));
  geometry.setAttribute('aw', new THREE.BufferAttribute(new Uint8Array(bytes('a', 1)), 2, true));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(bytes('i', 4)), 1));
  return { geometry, color, normal, surface };
}

export class OpenHeart {
  /** Both forms are on the graphics card and the first frame can be drawn. */
  ready = false;
  failed = false;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly bloom: FastHdrBloomPipeline;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, 1, 1, 3000);
  private readonly heart = new THREE.Group();
  private readonly inside = new THREE.Group();
  private readonly u = {
    uC: { value: 0 },
    uNarrow: { value: 0 },
    uShort: { value: 0 },
    uTip: { value: 0 },
    uTurn: { value: 0 },
    uAt: { value: 0 },
    uT: { value: 0 },
    uG: { value: 0 },
    uW: { value: 0 },
    uOpen: { value: 0 },
    uGate: { value: 1 },
    uRootR: { value: 17.5 },
    uRootA: { value: -28 },
    uRootB: { value: 14 },
    uRootT: { value: 3.5 }
  };
  private readonly chest: THREE.ShaderMaterial;
  private readonly key = new THREE.DirectionalLight(0xffeedd, 3.1);
  private readonly rim = new THREE.DirectionalLight(0xe8c9b8, 0.42);
  private readonly fill = new THREE.DirectionalLight(0xffab8c, 0.55);
  private whole: THREE.Mesh | null = null;
  private readonly inletSkin: THREE.MeshPhysicalMaterial;
  private readonly outletSkin: THREE.MeshPhysicalMaterial;
  private readonly valves: Record<ValveName, { mesh: THREE.Mesh; at: number }>;
  private readonly chords: { valve: 'mv' | 'tv'; vertex: number; from: THREE.Vector3; mid: THREE.Vector3 }[] = [];
  private readonly chordMesh: THREE.Mesh;
  private readonly blood: THREE.Points;
  private readonly bloodMaterial: THREE.ShaderMaterial;
  private readonly beads: { way: number; at: number; angle: number; radius: number; pace: number }[];
  private readonly ways: Float32Array[];
  /** How far the whirl on each side has turned, and how fast it still turns (radians, and per second). */
  private readonly whirl = { left: 0, right: 0, leftPace: 0, rightPace: 0 };
  /** Per way: how far its blood has travelled, and how strongly it runs now. */
  private readonly run = WAYS.map(() => ({ gone: 0, flow: 0 }));
  private readonly streams: THREE.Mesh;
  private lastMs: number | null = null;
  /** How far the person has turned the heart by hand, in radians: around its upright line, and toward or away. */
  readonly turned = { yaw: 0, pitch: 0 };
  private readonly toViewer = new THREE.Vector3(0, -1, 0);
  /** How squarely the opening faces the viewer, 0 from behind. */
  private facing = 1;
  private width = 0;
  private height = 0;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, small: boolean, onReady: () => void) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'default' });
    const r = this.renderer;
    r.setPixelRatio(1);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.camera.up.set(0, 0, 1);
    this.lightRoom(small);

    this.inletSkin = this.leaflet();
    this.outletSkin = this.leaflet();
    this.valves = { mv: this.valve(this.inletSkin), tv: this.valve(this.inletSkin), av: this.valve(this.outletSkin) };
    this.chordMesh = this.makeChords();
    this.inside.add(this.valves.mv.mesh, this.valves.tv.mesh, this.valves.av.mesh, this.chordMesh);

    const count = small ? 1500 : 2700;
    this.beads = Array.from({ length: count }, (_, i) => {
      const loose = Math.random() < 0.25;
      const spread = Math.random() + Math.random() - 1;
      return {
        way: i % WAYS.length,
        at: Math.random(),
        angle: loose ? Math.random() * Math.PI * 2 : ((Math.floor(i / WAYS.length) % STREAMS) / STREAMS) * Math.PI * 2 + spread * 0.42,
        radius: loose ? Math.sqrt(Math.random()) * 0.9 : 0.78 + 0.2 * (Math.random() + Math.random() - 1),
        pace: 0.92 + Math.random() * 0.16
      };
    });
    this.ways = WAYS.map(w => this.sampleWay(w.path));
    this.bloodMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...this.u, uPx: { value: 1 }, uSz: { value: 0.46 } },
      vertexShader: BLOOD_VERTEX,
      fragmentShader: BLOOD_FRAGMENT
    });
    this.blood = this.makeBlood();
    this.streams = this.makeStreams();
    this.inside.add(this.blood, this.streams);
    this.inside.visible = false;
    this.heart.add(this.inside);
    this.scene.add(this.heart);

    this.chest = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { ...this.u, uA: { value: 1 }, uB: { value: 0 }, uL: { value: 1 } },
      vertexShader: CHEST_VERTEX,
      fragmentShader: CHEST_FRAGMENT
    });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.chest);
    wall.frustumCulled = false;
    wall.renderOrder = -10;
    this.scene.add(wall);

    this.bloom = new FastHdrBloomPipeline(r, { strength: 0.16, radius: 0.4, threshold: 0.9, exposure: 1, enabled: true });

    const maxTexture = small ? 1536 : 4096;
    Promise.all([loadPart('whole', maxTexture), loadPart('cut', maxTexture)])
      .then(([whole, cut]) => {
        if (this.disposed) return;
        this.whole = this.flesh(whole, true);
        this.whole.renderOrder = 6;
        this.heart.add(this.whole);
        this.inside.add(this.flesh(cut, false));
        this.renderer.compile(this.scene, this.camera);
        this.ready = true;
        onReady();
      })
      .catch(error => {
        this.failed = true;
        console.warn('The 3D heart could not be loaded', error);
        onReady();
      });
  }

  private lightRoom(small: boolean): void {
    const room = new THREE.Scene();
    room.background = new THREE.Color(0x120606);
    const panel = (color: number, strength: number, w: number, h: number, at: Point) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide })
      );
      mesh.position.set(...at);
      mesh.lookAt(0, 0, 0);
      room.add(mesh);
    };
    panel(0xfff0e0, 9, 5, 3.2, [-4, -5, 6]);
    panel(0xffd9c0, 3, 2, 6, [7, -4, 1]);
    panel(0xff8a6a, 1.1, 12, 5, [0, 2, -7]);
    panel(0xbfd8d6, 3.2, 2.4, 6, [6, 6, 3]);
    const baker = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = baker.fromScene(room, 0.03).texture;
    this.scene.environmentIntensity = 0.62;
    baker.dispose();

    const { key, rim, fill } = this;
    key.castShadow = true;
    key.shadow.mapSize.setScalar(small ? 1024 : 2048);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 1.1;
    key.shadow.radius = 4;
    key.shadow.intensity = 0.8;
    Object.assign(key.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 60, far: 760 });
    this.scene.add(key, key.target, rim, rim.target, fill, fill.target);
  }

  /** Every surface moves with the same wringing, in its picture and in its shadow. */
  private moving<T extends THREE.Material>(material: T, weighted: boolean, paint?: (s: THREE.WebGLProgramParametersWithUniforms) => void): T {
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.u);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${weighted ? 'attribute vec2 aw;' : ''}\n${BEAT_GLSL}`)
        .replace('#include <begin_vertex>', `vec3 transformed = beat(position, ${weighted ? 'aw.x' : '0.'}); vP = position;`);
      paint?.(shader);
    };
    return material;
  }

  private flesh(part: Awaited<ReturnType<typeof loadPart>>, front: boolean): THREE.Mesh {
    const material = new THREE.MeshPhysicalMaterial({
      transparent: front,
      map: part.color,
      normalMap: part.normal,
      normalMapType: THREE.ObjectSpaceNormalMap,
      aoMap: part.surface,
      aoMapIntensity: 0.9,
      roughnessMap: part.surface,
      roughness: 1,
      clearcoat: 0.55,
      clearcoatRoughness: 0.27,
      ior: 1.4
    });
    material.defines = { ...material.defines, [front ? 'FRONT' : 'ROOT']: 1 };
    // The aortic root is cut lengthwise; looking into its wall shows solid tissue, not a hollow shell
    if (!front) material.side = THREE.DoubleSide;
    this.moving(material, true, shader => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vP; uniform float uG, uOpen, uW, uGate, uRootR, uRootA, uRootB, uRootT;\n${TURNED_NORMAL_GLSL}\n${NOISE_GLSL}`)
        .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('normalMatrix * normal', 'normalMatrix * turned(normal, turnAt(vP))'))
        .replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal = normalize(mix(nonPerturbedNormal, normal, .72));')
        .replace('#include <lights_fragment_end>', TISSUE_LIGHT_GLSL)
        .replace('#include <emissivemap_fragment>', OPENING_GLSL);
    });
    const mesh = new THREE.Mesh(part.geometry, material);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.customDepthMaterial = this.moving(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), true);
    return mesh;
  }

  private leaflet(): THREE.MeshPhysicalMaterial {
    const material = new THREE.MeshPhysicalMaterial({
      side: THREE.DoubleSide,
      color: 0xe9c6b2,
      roughness: 0.36,
      clearcoat: 0.7,
      clearcoatRoughness: 0.2,
      emissive: 0x7a2f1f,
      emissiveIntensity: 0.16,
      transparent: true,
      opacity: 0.95
    });
    return this.moving(material, false, shader => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vP;\n${NOISE_GLSL}`)
        .replace('#include <color_fragment>', LEAFLET_COLOR_GLSL)
        .replace('#include <lights_fragment_end>', TISSUE_LIGHT_GLSL);
    });
  }

  private valve(material: THREE.Material) {
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array((AROUND + 1) * (ALONG + 1) * 3), 3);
    geometry.setAttribute('position', position.setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < AROUND; i++) {
      for (let j = 0; j < ALONG; j++) {
        const a = i * (ALONG + 1) + j;
        const b = a + ALONG + 1;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    return { mesh, at: -1 };
  }

  /** Shapes the leaflets of one valve, hinged on its real ring: 0 shut, 1 wide open. */
  private setValve(name: ValveName, open: number): void {
    const valve = this.valves[name];
    if (Math.abs(valve.at - open) < 0.004) return;
    valve.at = open;
    const ring = VALVE_RINGS[name];
    const position = valve.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const n = ring.R.length;
    const around = (list: number[], f: number) => {
      const g = ((f % n) + n) % n;
      const i = Math.floor(g);
      return list[i] * (1 - (g - i)) + list[(i + 1) % n] * (g - i);
    };
    for (let i = 0; i <= AROUND; i++) {
      const angle = -Math.PI + (i / AROUND) * Math.PI * 2;
      const radius = around(ring.R, (i / AROUND) * n - 0.5) + (name === 'av' ? -0.8 : 1.2);
      const height = around(ring.H, (i / AROUND) * n - 0.5);
      const cusp = Math.abs(Math.sin((CUSPS[name] / 2) * (angle - CUSP_TURN[name])));
      for (let j = 0; j <= ALONG; j++) {
        const s = j / ALONG;
        let r0: number, d0: number, r1: number, d1: number;
        if (name !== 'av') {
          r0 = 1 - s * 0.985;
          d0 = radius * 0.3 * Math.sin(Math.PI * 0.62 * s) * (0.6 + 0.4 * cusp) - radius * 0.05 * (1 - cusp) * s;
          r1 = 1 - s * (0.1 + 0.24 * (1 - s) + 0.1 * cusp);
          d1 = radius * (0.34 + 0.62 * cusp ** 0.6) * s;
        } else {
          const cup = cusp ** 0.55;
          r0 = 1 - s * 0.985;
          d0 = radius * (0.62 * Math.sin(Math.PI * Math.min(1, s * 1.05)) * cup - 0.42 * s);
          r1 = 0.86 - 0.14 * Math.sin(Math.PI * s) * (0.5 + 0.5 * cusp) - 0.14 * s * (1 - cusp) - 0.06 * s;
          d1 = -radius * s * (0.45 + 0.34 * cup);
        }
        const out = (r0 + (r1 - r0) * open) * radius;
        const x = Math.cos(angle) * out;
        const y = Math.sin(angle) * out;
        const z = height * (1 - s) + d0 + (d1 - d0) * open;
        position.setXYZ(
          i * (ALONG + 1) + j,
          ring.c[0] + ring.x[0] * x + ring.y[0] * y + ring.n[0] * z,
          ring.c[1] + ring.x[1] * x + ring.y[1] * y + ring.n[1] * z,
          ring.c[2] + ring.x[2] * x + ring.y[2] * y + ring.n[2] * z
        );
      }
    }
    position.needsUpdate = true;
    valve.mesh.geometry.computeVertexNormals();
  }

  /** The heart strings: each papillary head sends up stems that fork before they reach the leaflet. */
  private makeChords(): THREE.Mesh {
    const rows = CHORD_ROWS;
    for (const [valve, count] of [['mv', 30], ['tv', 24]] as const) {
      const heads = PAPILLARY[valve].map(v3);
      const ring = VALVE_RINGS[valve];
      const meanR = ring.R.reduce((a, b) => a + b, 0) / ring.R.length;
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI + ((i + 0.5) / count) * Math.PI * 2;
        const rim = v3(ring.c)
          .addScaledVector(v3(ring.x), Math.cos(angle) * meanR)
          .addScaledVector(v3(ring.y), Math.sin(angle) * meanR);
        const from = heads.reduce((a, b) => (b.distanceTo(rim) < a.distanceTo(rim) ? b : a));
        const stem = Math.floor(i / 3);
        const mid = from
          .clone()
          .lerp(v3(ring.c), 0.5)
          .add(new THREE.Vector3(Math.sin(stem * 2.1) * 2.5, Math.cos(stem * 1.7) * 2.5, Math.sin(stem) * 1.5));
        const vertex = Math.round(((i + 0.5) / count) * AROUND) * (ALONG + 1) + ALONG - (i % 3);
        this.chords.push({ valve, vertex, from, mid });
      }
    }
    const geometry = new THREE.BufferGeometry();
    const size = this.chords.length * rows * CHORD_SIDES * 3;
    for (const name of ['position', 'normal']) {
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size), 3).setUsage(THREE.DynamicDrawUsage));
    }
    const index: number[] = [];
    this.chords.forEach((_, i) => {
      for (let a = 0; a < rows - 1; a++) {
        for (let b = 0; b < CHORD_SIDES; b++) {
          const o = (i * rows + a) * CHORD_SIDES;
          const q = (b + 1) % CHORD_SIDES;
          index.push(o + b, o + q, o + CHORD_SIDES + b, o + CHORD_SIDES + b, o + q, o + CHORD_SIDES + q);
        }
      }
    });
    geometry.setIndex(index);
    const material = this.moving(new THREE.MeshPhysicalMaterial({ color: 0xf0dcc8, roughness: 0.35, clearcoat: 0.6 }), false);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    return mesh;
  }

  private readonly tmp = Array.from({ length: 5 }, () => new THREE.Vector3());

  private setChords(): void {
    const [end, at, along, side, up] = this.tmp;
    const position = this.chordMesh.geometry.attributes.position as THREE.BufferAttribute;
    const normal = this.chordMesh.geometry.attributes.normal as THREE.BufferAttribute;
    let o = 0;
    for (const chord of this.chords) {
      end.fromBufferAttribute(this.valves[chord.valve].mesh.geometry.attributes.position as THREE.BufferAttribute, chord.vertex);
      along.copy(end).sub(chord.from).normalize();
      side.set(-along.z, 0, along.x).normalize();
      up.crossVectors(along, side);
      for (let row = 0; row < CHORD_ROWS; row++) {
        const f = row / (CHORD_ROWS - 1);
        const radius = 0.62 - 0.3 * f + (f > 0.95 ? 0.2 : 0);
        at.copy(chord.from).lerp(end, f);
        if (f < 1) at.lerp(chord.mid, 0.34 * Math.sin(Math.PI * Math.min(1, f * 1.15)));
        for (let k = 0; k < CHORD_SIDES; k++, o++) {
          const turn = (k / CHORD_SIDES) * Math.PI * 2;
          const c = Math.cos(turn);
          const s = Math.sin(turn);
          const nx = side.x * c + up.x * s;
          const ny = side.y * c + up.y * s;
          const nz = side.z * c + up.z * s;
          normal.setXYZ(o, nx, ny, nz);
          position.setXYZ(o, at.x + nx * radius, at.y + ny * radius, at.z + nz * radius);
        }
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }

  /** Place, and two directions across the stream, at even steps along one way of the blood. */
  private sampleWay(path: Point[]): Float32Array {
    const curve = new THREE.CatmullRomCurve3(path.map(v3));
    const out = new Float32Array((WAY_STEPS + 1) * 9);
    const side = new THREE.Vector3();
    const up = new THREE.Vector3();
    for (let i = 0; i <= WAY_STEPS; i++) {
      const p = curve.getPoint(i / WAY_STEPS);
      const t = curve.getTangent(i / WAY_STEPS);
      side.set(-t.z, 0, t.x).normalize();
      up.crossVectors(t, side);
      out.set([p.x, p.y, p.z, side.x, side.y, side.z, up.x, up.y, up.z], i * 9);
    }
    return out;
  }

  private makeStreams(): THREE.Mesh {
    const rows = WAYS.length * STREAMS * STREAM_ROWS;
    const geometry = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['color', 4]] as const) {
      geometry.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(rows * STREAM_SIDES * size), size).setUsage(THREE.DynamicDrawUsage)
      );
    }
    const index: number[] = [];
    for (let row = 0; row < rows; row++) {
      if (row % STREAM_ROWS === STREAM_ROWS - 1) continue;
      for (let k = 0; k < STREAM_SIDES; k++) {
        const a = row * STREAM_SIDES + k;
        const b = row * STREAM_SIDES + ((k + 1) % STREAM_SIDES);
        index.push(a, b, a + STREAM_SIDES, a + STREAM_SIDES, b, b + STREAM_SIDES);
      }
    }
    geometry.setIndex(index);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      uniforms: this.u,
      vertexShader: STREAM_VERTEX,
      fragmentShader: STREAM_FRAGMENT
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    return mesh;
  }

  /** How much one of the two directions across a way points at the viewer. */
  private view(way: number, at: number, axis: 3 | 6): number {
    const i = Math.floor(Math.min(at, 0.9999) * WAY_STEPS) * 9 + axis;
    const w = this.ways[way];
    return w[i] * this.toViewer.x + w[i + 1] * this.toViewer.y + w[i + 2] * this.toViewer.z;
  }

  /** Draws each stream where it winds now, bright where a wave of blood is passing. */
  private setStreams(step: number, inlet: number, outlet: number, held = false): void {
    const { position, normal, color } = this.streams.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const p = position.array as Float32Array;
    const n = normal.array as Float32Array;
    const c = color.array as Float32Array;
    const [here, next, along, side, up] = this.tmp;
    const follow = 1 - Math.exp(-Math.abs(step) * 9);
    let o = 0;
    WAYS.forEach(({ turns }, w) => {
      const run = this.run[w];
      const push = w === 1 ? outlet : inlet;
      if (held) {
        run.flow = push;
      } else {
        const rate = w === 1 ? (push > run.flow ? follow * 2.2 : follow * 2.4) : push > run.flow ? follow * 1.6 : follow * 0.45;
        run.flow += (push - run.flow) * rate;
      }
      run.gone = (((run.gone + step * (0.12 + 1.5 * run.flow)) % 1) + 1) % 1;
      const whirl = w === 2 ? this.whirl.right : this.whirl.left;
      const place = (to: THREE.Vector3, at: number, stream: number) => {
        const way = this.ways[w];
        const f = Math.min(at, 0.9999) * WAY_STEPS;
        const i = Math.floor(f) * 9;
        const turn = (stream / STREAMS + at * turns) * Math.PI * 2 + whirl;
        const radius = widthAt(w, at) * (0.84 + 0.08 * Math.sin(stream * 2.4 + at * 5));
        const x = Math.cos(turn) * radius;
        const y = Math.sin(turn) * radius;
        const mix = f - Math.floor(f);
        const axis = (k: number) => way[i + k] + (way[i + 9 + k] - way[i + k]) * mix + way[i + 3 + k] * x + way[i + 6 + k] * y;
        return to.set(axis(0), axis(1), axis(2));
      };
      for (let stream = 0; stream < STREAMS; stream++) {
        for (let row = 0; row < STREAM_ROWS; row++) {
          const at = row / (STREAM_ROWS - 1);
          place(here, at, stream);
          along.copy(place(next, Math.min(1, at + 0.008), stream)).sub(place(side, Math.max(0, at - 0.008), stream)).normalize();
          side.set(-along.z, 0, along.x).normalize();
          up.crossVectors(along, side);
          // The far side of the winding fades, so it reads as one spiral and never as a crossing
          const winding = (stream / STREAMS + at * turns) * Math.PI * 2 + whirl;
          const facing = Math.cos(winding) * this.view(w, at, 3) + Math.sin(winding) * this.view(w, at, 6);
          const near = 0.3 + 0.7 * THREE.MathUtils.smoothstep(facing, -0.7, 0.5);
          const wave = 0.5 + 0.5 * Math.sin((at * 2.2 - run.gone + stream * 0.37) * Math.PI * 2);
          const ends = Math.min(1, at * 7) * Math.min(1, (1 - at) * 6);
          const thick = (1.5 + 1.9 * wave) * (0.55 + 0.45 * near) * (0.4 + 0.6 * ends);
          let gate = 1;
          if (w === 1) {
            gate = Math.min(1, run.flow * 1.4) * Math.min(1, outlet * 3.0 + 0.15 * run.flow);
            if (at >= 0.42 && at <= 0.78) gate *= Math.min(1, outlet * 2.2);
          } else {
            gate = 0.62 + 0.3 * run.flow;
            if (at >= 0.34 && at <= 0.62) gate *= 0.08 + 0.92 * Math.min(1, inlet * 2.2);
          }
          const alpha = ends * near * (0.3 + 0.7 * wave) * gate;
          for (let k = 0; k < STREAM_SIDES; k++, o++) {
            const turn = (k / STREAM_SIDES) * Math.PI * 2;
            const u = Math.cos(turn);
            const v = Math.sin(turn);
            const x = side.x * u + up.x * v;
            const y = side.y * u + up.y * v;
            const z = side.z * u + up.z * v;
            n.set([x, y, z], o * 3);
            p.set([here.x + x * thick, here.y + y * thick, here.z + z * thick], o * 3);
            c.set(w === 2 ? [0.12, 0.006, 0.035, alpha] : [0.34, 0.008, 0.007, alpha], o * 4);
          }
        }
      }
    });
    position.needsUpdate = normal.needsUpdate = color.needsUpdate = true;
  }

  private makeBlood(): THREE.Points {
    const n = this.beads.length;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('ao1', new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    const color = new Float32Array(n * 3);
    this.beads.forEach((b, i) => color.set(b.way > 1 ? [0.25, 0.018, 0.04] : [0.5, 0.022, 0.014], i * 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    const points = new THREE.Points(geometry, this.bloodMaterial);
    points.frustumCulled = false;
    return points;
  }

  private moveBlood(ms: number, inlet: number, outlet: number, held = false): void {
    const step = held ? Math.max(-0.08, Math.min(0.08, ms / 1000)) : Math.max(0, Math.min(60, ms)) / 1000;
    const position = this.blood.geometry.attributes.position as THREE.BufferAttribute;
    const seen = this.blood.geometry.attributes.ao1 as THREE.BufferAttribute;
    const p = position.array as Float32Array;
    const a = seen.array as Float32Array;
    // Blood coming in sets the whirl going; it runs on by itself and slows until the next beat
    const w = this.whirl;
    const slowing = Math.exp(-Math.abs(step) * 1.8);
    const tau = Math.PI * 2;
    w.leftPace = w.leftPace * slowing + Math.abs(step) * (14 * inlet + 8 * outlet);
    w.rightPace = w.rightPace * slowing + Math.abs(step) * 12 * inlet;
    w.left = (((w.left + w.leftPace * step) % tau) + tau) % tau;
    w.right = (((w.right + w.rightPace * step) % tau) + tau) % tau;
    this.beads.forEach((b, i) => {
      const inward = b.way !== 1;
      // Blood never stops arriving: it gathers behind the shut door, then goes through when the door gives way
      const pace = inward
        ? b.at < 0.34 ? 0.3 + 0.7 * inlet : 1.25 * inlet
        : b.at > 0.55 ? 0.18 + 1.6 * outlet : 1.7 * outlet;
      b.at = (((b.at + step * pace * b.pace * 1.5) % 1) + 1) % 1;
      const way = this.ways[b.way];
      const f = b.at * WAY_STEPS;
      const k = Math.min(WAY_STEPS - 1, Math.floor(f));
      const mix = f - k;
      const o = k * 9;
      const turn = b.angle + b.at * WAYS[b.way].turns * Math.PI * 2 + (b.way === 2 ? w.right : w.left);
      const radius = b.radius * widthAt(b.way, b.at);
      const c = Math.cos(turn) * radius;
      const s = Math.sin(turn) * radius;
      for (let x = 0; x < 3; x++) {
        const at = way[o + x] + (way[o + 9 + x] - way[o + x]) * mix;
        p[i * 3 + x] = at + way[o + 3 + x] * c + way[o + 6 + x] * s;
      }
      // Just past each valve the edge of the stream curls back behind the flaps, and helps to close them
      const past = (b.at - CURL_AT[b.way]) / 0.11;
      if (past > -1 && past < 1) {
        const curl = 4.5 * (1 - past * past) * b.radius;
        const roll = b.angle * 5 + (b.way === 2 ? w.right : w.left) * 2;
        const [sx, sy, sz, ux, uy, uz] = [3, 4, 5, 6, 7, 8].map(x => way[o + x]);
        const out = (Math.cos(roll) * curl) / Math.max(0.01, radius);
        const back = Math.sin(roll) * curl;
        p[i * 3] += (sx * c + ux * s) * out + (uy * sz - uz * sy) * back;
        p[i * 3 + 1] += (sy * c + uy * s) * out + (uz * sx - ux * sz) * back;
        p[i * 3 + 2] += (sz * c + uz * s) * out + (ux * sy - uy * sx) * back;
      }
      const shutFade = b.way === 1 && b.at >= 0.42 && b.at <= 0.78 ? Math.min(1, outlet * 2.2) : 1;
      a[i] = Math.min(1, b.at * 8, (1 - b.at) * 8) * shutFade;
    });
    position.needsUpdate = seen.needsUpdate = true;
    this.setStreams(step, inlet, outlet, held);
  }

  render(width: number, height: number, frame: OpenHeartFrame): void {
    if (width !== this.width || height !== this.height) {
      this.width = width;
      this.height = height;
      this.renderer.setSize(width, height, false);
      this.bloom.setSize(width, height, 1);
    }
    this.heart.position.z = -3 * frame.breath;
    this.placeCamera(width / height, frame);
    // The opening is a window in the front wall: turned away from it, the heart is seen whole
    const open = frame.open * this.facing;
    const phase = valveDoors(frame.ms);
    const motion = heartMotion(frame.ms);
    const u = this.u;
    u.uC.value = motion.thicken;
    u.uNarrow.value = motion.narrow;
    u.uShort.value = motion.shorten;
    u.uTip.value = motion.tip;
    u.uTurn.value = motion.base;
    u.uAt.value = motion.atria;
    u.uT.value = frame.t;
    u.uG.value = frame.gold;
    u.uW.value = frame.wave;
    u.uOpen.value = open;
    this.chest.uniforms.uA.value = width / height;
    this.chest.uniforms.uB.value = frame.breath;
    if (this.whole) this.whole.visible = open < 0.999;
    this.inside.visible = this.ready && open > 0.001;

    // A valve lights up as it shuts, peaking right on MC / AC
    const shut = (d: number) => (d < -12 ? 0 : d < 0 ? (d + 12) / 12 : Math.exp(-d / 110));
    const show = 0.3 + 0.7 * open;
    this.inletSkin.emissiveIntensity = 0.16 + 0.75 * shut(frame.ms - MC) * show;
    this.outletSkin.emissiveIntensity = 0.16 + 0.75 * shut(frame.ms - AC) * show;

    if (this.inside.visible) {
      this.setValve('mv', phase.inlet);
      this.setValve('tv', phase.inlet);
      this.setValve('av', phase.outlet);
      this.setChords();
      const held = Boolean(frame.held);
      const deltaMs = held
        ? this.lastMs === null ? 0 : frame.ms - this.lastMs
        : this.lastMs === null
          ? 16
          : frame.ms < this.lastMs
            ? Math.min(60, (PICTURE_END - this.lastMs) + (frame.ms - PICTURE_START))
            : frame.ms - this.lastMs;
      this.moveBlood(deltaMs, phase.inlet, phase.outlet, held);
    }
    this.lastMs = frame.ms;
    this.bloom.render(this.scene, this.camera);
  }

  private placeCamera(aspect: number, frame: OpenHeartFrame): void {
    const [toCamera, right, up, back] = this.tmp;
    const { camera } = this;
    const turn = frame.open * frame.open * (3 - 2 * frame.open);
    const target = this.key.target.position.set(...FRONT_LOOK).lerp(right.set(...LOOK_AT), turn);
    toCamera.set(...FRONT).lerp(right.set(...CAMERA), turn).sub(target).applyAxisAngle(camera.up, Math.sin(frame.t * 0.22) * 0.05 - this.turned.yaw);
    // Looking from above or below stops short of the pole, where up would flip
    const flat = Math.hypot(toCamera.x, toCamera.y);
    const height = Math.atan2(toCamera.z, flat);
    const tilt = THREE.MathUtils.clamp(height + this.turned.pitch, -1.35, 1.35) - height;
    toCamera.applyAxisAngle(right.set(toCamera.y, -toCamera.x, 0).divideScalar(flat), tilt);
    this.toViewer.copy(toCamera).normalize();
    this.facing = THREE.MathUtils.smoothstep(this.toViewer.dot(CUT_FACES), 0.48, 0.72);
    // Seen whole again from behind, it needs the room that the closed heart needs
    target.set(...FRONT_LOOK).lerp(right.set(...LOOK_AT), turn * this.facing);
    const open = Math.min(aspect < 1.15 ? 1.18 / aspect : 1.18, 1.7) * (frame.low > 0 ? 1.12 : 1.02);
    const closed = Math.max(frame.low > 0 ? 1.56 : 1.42, 1.06 / aspect);
    const farther = closed + (open - closed) * turn * this.facing;
    camera.aspect = aspect;
    camera.position.copy(target).addScaledVector(toCamera, farther);
    camera.lookAt(target);
    if (frame.low > 0) camera.setViewOffset(this.width, this.height, 0, this.height * frame.low, this.width, this.height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    back.setFromMatrixColumn(camera.matrixWorld, 2);
    this.rim.target.position.copy(target);
    this.fill.target.position.copy(target);
    this.key.position.copy(target).addScaledVector(right, -190).addScaledVector(up, 260).addScaledVector(back, 260);
    this.rim.position.copy(target).addScaledVector(right, 240).addScaledVector(up, 110).addScaledVector(back, -190);
    this.fill.position.copy(target).addScaledVector(right, 180).addScaledVector(up, -160).addScaledVector(back, 160);
    this.rim.color.setHex(0xe8c9b8).lerp(GOLD, frame.gold);
    this.bloodMaterial.uniforms.uPx.value = (this.height / Math.tan((camera.fov * Math.PI) / 360)) * 0.75;
    this.heart.updateMatrixWorld();
  }

  /** Where a valve sits in the picture, 0..1 from the top left, and how plainly it is in sight. */
  spot(name: ValveName): [number, number, number] {
    const at = v3(VALVE_RINGS[name].c).applyMatrix4(this.heart.matrixWorld).project(this.camera);
    return [at.x * 0.5 + 0.5, 0.5 - at.y * 0.5, THREE.MathUtils.smoothstep(this.facing, 0.82, 0.98)];
  }

  dispose(): void {
    this.disposed = true;
    this.scene.traverse(o => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const material = mesh.material as THREE.MeshPhysicalMaterial | undefined;
      material?.map?.dispose();
      material?.normalMap?.dispose();
      material?.aoMap?.dispose();
      material?.dispose?.();
      mesh.customDepthMaterial?.dispose();
    });
    this.scene.environment?.dispose();
    this.bloom.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

const GOLD = new THREE.Color(0xffb84a);
const CHORD_ROWS = 6;
const CHORD_SIDES = 5;
