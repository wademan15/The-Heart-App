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
  TISSUE_LIGHT_GLSL,
  TURNED_NORMAL_GLSL
} from './openHeartShaders';
import { VALVE_RINGS } from './valveRings';
import { AO, AC, MC, MO, ramp } from '../../services/valvePlayhead';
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

/** The ways blood really goes: in and out on the left, then in on the right. */
const WAYS: { path: Point[]; width: number }[] = [
  { path: [[-2, 38, 44], [0, 30, 26], [3.2, 21, 12], [16, 8, -4], [30, -10, -26], [38, -20, -34]], width: 11 },
  { path: [[36, -18, -33], [22, -8, -14], [4, -2, 10], [-8.6, 1, 26], [-18, -4, 42], [-24, -8, 62]], width: 9 },
  { path: [[-48, 8, 40], [-46, 4, 18], [-32, -5.6, -3], [-16, -20, -14], [0, -32, -23], [12, -34, -28]], width: 12 }
];
const WAY_STEPS = 160;
/** From the front left, where the mitral valve (lub) and the opened aortic root (dub) are both in plain sight. */
const CAMERA: Point = [94, -262, 199];
const LOOK_AT: Point = [2, -2, 6];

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
    uRootR: { value: 27 },
    uRootA: { value: -70 },
    uRootB: { value: 22 },
    uRootT: { value: 1 }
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
  private lastMs: number | null = null;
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

    const count = small ? 2400 : 4200;
    this.beads = Array.from({ length: count }, (_, i) => ({
      way: i % WAYS.length,
      at: Math.random(),
      angle: Math.random() * Math.PI * 2,
      radius: Math.sqrt(Math.random()),
      pace: 0.8 + Math.random() * 0.4
    }));
    this.ways = WAYS.map(w => this.sampleWay(w.path));
    this.bloodMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...this.u, uPx: { value: 1 }, uSz: { value: 0.46 } },
      vertexShader: BLOOD_VERTEX,
      fragmentShader: BLOOD_FRAGMENT
    });
    this.blood = this.makeBlood();
    this.inside.add(this.blood);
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
      const radius = around(ring.R, (i / AROUND) * n - 0.5) + 1.2;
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
          r1 = 1 - 0.1 * Math.sin(Math.PI * s) * (0.5 + 0.5 * cusp) - 0.16 * s * (1 - cusp) - 0.05 * s;
          d1 = -radius * s * (0.55 + 0.45 * cup);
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
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI + ((i + 0.5) / count) * Math.PI * 2;
        const rim = v3(ring.c)
          .addScaledVector(v3(ring.x), Math.cos(angle) * 12)
          .addScaledVector(v3(ring.y), Math.sin(angle) * 12);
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
    const material = this.moving(new THREE.MeshPhysicalMaterial({ color: 0xd9b9a4, roughness: 0.35, clearcoat: 0.6 }), false);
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
        const radius = 0.3 - 0.17 * f + (f > 0.95 ? 0.14 : 0);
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

  private moveBlood(ms: number, inlet: number, outlet: number): void {
    const step = Math.max(0, Math.min(60, ms)) / 1000;
    const position = this.blood.geometry.attributes.position as THREE.BufferAttribute;
    const seen = this.blood.geometry.attributes.ao1 as THREE.BufferAttribute;
    const p = position.array as Float32Array;
    const a = seen.array as Float32Array;
    this.beads.forEach((b, i) => {
      const inward = b.way !== 1;
      const pace = inward
        ? b.at < 0.45 ? 0.16 + 0.9 * inlet : inlet
        : b.at > 0.55 ? 0.18 + 1.6 * outlet : 1.7 * outlet;
      b.at = (b.at + step * pace * b.pace * 1.5) % 1;
      const way = this.ways[b.way];
      const f = b.at * WAY_STEPS;
      const k = Math.min(WAY_STEPS - 1, Math.floor(f));
      const mix = f - k;
      const o = k * 9;
      const turn = b.angle + b.at * 3;
      const radius = b.radius * WAYS[b.way].width * (inward ? 0.75 + 0.5 * b.at : 1.1 - 0.3 * b.at);
      const c = Math.cos(turn) * radius;
      const s = Math.sin(turn) * radius;
      for (let x = 0; x < 3; x++) {
        const at = way[o + x] + (way[o + 9 + x] - way[o + x]) * mix;
        p[i * 3 + x] = at + way[o + 3 + x] * c + way[o + 6 + x] * s;
      }
      a[i] = Math.min(1, b.at * 8, (1 - b.at) * 8);
    });
    position.needsUpdate = seen.needsUpdate = true;
  }

  render(width: number, height: number, frame: OpenHeartFrame): void {
    if (width !== this.width || height !== this.height) {
      this.width = width;
      this.height = height;
      this.renderer.setSize(width, height, false);
      this.bloom.setSize(width, height, 1);
    }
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
    u.uOpen.value = frame.open;
    this.chest.uniforms.uA.value = width / height;
    this.chest.uniforms.uB.value = frame.breath;
    if (this.whole) this.whole.visible = frame.open < 0.999;
    this.inside.visible = this.ready && frame.open > 0.001;

    // A valve lights up softly as it shuts, never brighter than the flesh around it
    const shut = (d: number) => (d < 0 ? 0 : (d / 70) * Math.exp(1 - d / 70));
    const show = 0.3 + 0.7 * frame.open;
    this.inletSkin.emissiveIntensity = 0.16 + 0.75 * shut(frame.ms - 10) * show;
    this.outletSkin.emissiveIntensity = 0.16 + 0.75 * shut(frame.ms - (AC - 18)) * show;

    if (this.inside.visible) {
      this.setValve('mv', phase.inlet);
      this.setValve('tv', phase.inlet);
      this.setValve('av', phase.outlet);
      this.setChords();
      this.moveBlood(this.lastMs === null || frame.ms < this.lastMs ? 16 : frame.ms - this.lastMs, phase.inlet, phase.outlet);
    }
    this.lastMs = frame.ms;
    this.heart.position.z = -3 * frame.breath;
    this.placeCamera(width / height, frame);
    this.bloom.render(this.scene, this.camera);
  }

  private placeCamera(aspect: number, frame: OpenHeartFrame): void {
    const [toCamera, right, up, back] = this.tmp;
    const { camera } = this;
    const target = this.key.target.position.set(...LOOK_AT);
    toCamera.set(...CAMERA).sub(target).applyAxisAngle(camera.up, Math.sin(frame.t * 0.22) * 0.05);
    const farther = Math.min(aspect < 1.15 ? 1.15 / aspect : 1, 1.7) * (frame.low > 0 ? 1.14 : 1);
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

  /** Where a valve sits in the picture, 0..1 from the top left. */
  spot(name: ValveName): [number, number] {
    const at = v3(VALVE_RINGS[name].c).applyMatrix4(this.heart.matrixWorld).project(this.camera);
    return [at.x * 0.5 + 0.5, 0.5 - at.y * 0.5];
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
