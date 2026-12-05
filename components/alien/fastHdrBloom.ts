import * as THREE from 'three';

export interface FastHdrBloomOptions {
  strength?: number;
  radius?: number;
  threshold?: number;
  exposure?: number;
  enabled?: boolean;
}

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// 5-tap Dual-Kawase downsample with Three.js LuminosityHighPassShader luminance gate on pass 0.
const DOWNSAMPLE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uUsePrefilter;
varying vec2 vUv;

vec3 prefilter(vec3 c) {
  float lum = dot(c, vec3(0.2126729, 0.7151522, 0.0721750));
  float alpha = smoothstep(uThreshold, uThreshold + 0.01, lum);
  return c * alpha;
}

vec3 sampleTap(vec2 uv) {
  vec3 c = texture2D(uTex, uv).rgb;
  return uUsePrefilter > 0.5 ? prefilter(c) : c;
}

void main() {
  vec2 h = uTexelSize * 0.5;
  vec3 sum = sampleTap(vUv) * 4.0;
  sum += sampleTap(vUv - h);
  sum += sampleTap(vUv + h);
  sum += sampleTap(vUv + vec2(h.x, -h.y));
  sum += sampleTap(vUv + vec2(-h.x, h.y));
  gl_FragColor = vec4(sum * 0.125, 1.0);
}
`;

// 8-tap Dual-Kawase tent upsample blended with the coarser or matching downsample mip.
const UPSAMPLE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uSource;
uniform sampler2D uDetail;
uniform vec2 uTexelSize;
uniform float uRadius;
varying vec2 vUv;

void main() {
  vec2 d = uTexelSize * uRadius;
  vec3 sum = texture2D(uSource, vUv + vec2(-d.x * 2.0, 0.0)).rgb;
  sum += texture2D(uSource, vUv + vec2(-d.x, d.y)).rgb * 2.0;
  sum += texture2D(uSource, vUv + vec2(0.0, d.y * 2.0)).rgb;
  sum += texture2D(uSource, vUv + vec2(d.x, d.y)).rgb * 2.0;
  sum += texture2D(uSource, vUv + vec2(d.x * 2.0, 0.0)).rgb;
  sum += texture2D(uSource, vUv + vec2(d.x, -d.y)).rgb * 2.0;
  sum += texture2D(uSource, vUv + vec2(0.0, -d.y * 2.0)).rgb;
  sum += texture2D(uSource, vUv + vec2(-d.x, -d.y)).rgb * 2.0;
  vec3 upsampled = sum / 12.0;
  vec3 detail = texture2D(uDetail, vUv).rgb;
  gl_FragColor = vec4(upsampled + detail * 0.65, 1.0);
}
`;

// Fused final composite matching Three.js r182 ACESFilmicToneMapping + sRGB OutputPass.
const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uSceneTex;
uniform sampler2D uBloomTex;
uniform float uBloomStrength;
uniform float uExposure;
varying vec2 vUv;

vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}

vec3 ACESFilmic(vec3 color) {
  const mat3 ACESInputMat = mat3(
    vec3(0.59719, 0.07600, 0.02840),
    vec3(0.35458, 0.90834, 0.13383),
    vec3(0.04823, 0.01566, 0.83777)
  );
  const mat3 ACESOutputMat = mat3(
    vec3( 1.60475, -0.10208, -0.00327),
    vec3(-0.53108,  1.10813, -0.07276),
    vec3(-0.07367, -0.00605,  1.07602)
  );
  color *= uExposure / 0.6;
  color = ACESInputMat * color;
  color = RRTAndODTFit(color);
  color = ACESOutputMat * color;
  return clamp(color, 0.0, 1.0);
}

vec3 linearToSRGB(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = vec3(1.055) * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - vec3(0.055);
  return mix(lo, hi, step(vec3(0.0031308), c));
}

void main() {
  vec3 hdr = texture2D(uSceneTex, vUv).rgb;
  vec3 bloom = texture2D(uBloomTex, vUv).rgb;
  vec3 combined = hdr + bloom * (uBloomStrength * 3.0);
  vec3 mapped = ACESFilmic(combined);
  gl_FragColor = vec4(linearToSRGB(mapped), 1.0);
}
`;

function createHdrTarget(width: number, height: number, depthBuffer: boolean): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer,
    stencilBuffer: false,
    samples: 0
  });
}

export class FastHdrBloomPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly quadScene: THREE.Scene;
  private readonly quadCamera: THREE.OrthographicCamera;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly quadMesh: THREE.Mesh;

  private readonly downMat: THREE.ShaderMaterial;
  private readonly upMat: THREE.ShaderMaterial;
  private readonly compositeMat: THREE.ShaderMaterial;

  private sceneRT: THREE.WebGLRenderTarget | null = null;
  private downRTs: THREE.WebGLRenderTarget[] = [];
  private upRTs: THREE.WebGLRenderTarget[] = [];

  private widthPx = 0;
  private heightPx = 0;
  private strength: number;
  private radius: number;
  private threshold: number;
  private exposure: number;
  private enabled: boolean;

  constructor(renderer: THREE.WebGLRenderer, opts: FastHdrBloomOptions = {}) {
    this.renderer = renderer;
    this.strength = opts.strength ?? 0.24;
    this.radius = opts.radius ?? 0.38;
    this.threshold = opts.threshold ?? 0.86;
    this.exposure = opts.exposure ?? 1.08;
    this.enabled = opts.enabled ?? true;

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.downMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: DOWNSAMPLE_FRAG,
      uniforms: {
        uTex: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uThreshold: { value: this.threshold },
        uUsePrefilter: { value: 1.0 }
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    });

    this.upMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: UPSAMPLE_FRAG,
      uniforms: {
        uSource: { value: null },
        uDetail: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 256, 1 / 256) },
        uRadius: { value: 1.0 + this.radius * 1.4 }
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    });

    this.compositeMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        uSceneTex: { value: null },
        uBloomTex: { value: null },
        uBloomStrength: { value: this.strength },
        uExposure: { value: this.exposure }
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.compositeMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);
  }

  setBloomParams(opts: FastHdrBloomOptions): void {
    if (opts.strength !== undefined) {
      this.strength = opts.strength;
      this.compositeMat.uniforms.uBloomStrength.value = opts.strength;
    }
    if (opts.radius !== undefined) {
      this.radius = opts.radius;
      this.upMat.uniforms.uRadius.value = 1.0 + opts.radius * 1.4;
    }
    if (opts.threshold !== undefined) {
      this.threshold = opts.threshold;
      this.downMat.uniforms.uThreshold.value = opts.threshold;
    }
    if (opts.exposure !== undefined) {
      this.exposure = opts.exposure;
      this.compositeMat.uniforms.uExposure.value = opts.exposure;
    }
    if (opts.enabled !== undefined) {
      this.enabled = opts.enabled;
    }
  }

  setSize(cssWidth: number, cssHeight: number, pixelRatio: number): void {
    const w = Math.max(2, Math.floor(cssWidth * pixelRatio));
    const h = Math.max(2, Math.floor(cssHeight * pixelRatio));
    if (w === this.widthPx && h === this.heightPx && this.sceneRT) {
      return;
    }
    this.widthPx = w;
    this.heightPx = h;
    this.disposeTargets();

    this.sceneRT = createHdrTarget(w, h, true);
    let mw = Math.max(2, w >> 1);
    let mh = Math.max(2, h >> 1);
    for (let i = 0; i < 4; i++) {
      this.downRTs.push(createHdrTarget(mw, mh, false));
      if (i < 3) {
        this.upRTs.push(createHdrTarget(mw, mh, false));
      }
      mw = Math.max(2, mw >> 1);
      mh = Math.max(2, mh >> 1);
    }
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.enabled || !this.sceneRT || this.downRTs.length < 4 || this.upRTs.length < 3) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = this.exposure;
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
      return;
    }

    const prevToneMapping = this.renderer.toneMapping;
    this.renderer.toneMapping = THREE.NoToneMapping;

    // 1. Render main HDR scene into single RGBA16F target (no stencil).
    this.renderer.setRenderTarget(this.sceneRT);
    this.renderer.render(scene, camera);

    // 2. 4-mip Dual-Kawase downsample (prefiltered on pass 0).
    let srcTex = this.sceneRT.texture;
    let srcW = this.widthPx;
    let srcH = this.heightPx;
    this.quadMesh.material = this.downMat;
    for (let i = 0; i < 4; i++) {
      const dst = this.downRTs[i];
      this.downMat.uniforms.uTex.value = srcTex;
      this.downMat.uniforms.uTexelSize.value.set(1 / Math.max(1, srcW), 1 / Math.max(1, srcH));
      this.downMat.uniforms.uUsePrefilter.value = i === 0 ? 1.0 : 0.0;
      this.renderer.setRenderTarget(dst);
      this.renderer.render(this.quadScene, this.quadCamera);
      srcTex = dst.texture;
      srcW = dst.width;
      srcH = dst.height;
    }

    // 3. 3-mip Dual-Kawase tent upsample: (down3+down2)->up2, (up2+down1)->up1, (up1+down0)->up0.
    this.quadMesh.material = this.upMat;
    let coarse = this.downRTs[3];
    for (let i = 2; i >= 0; i--) {
      const dst = this.upRTs[i];
      const detail = this.downRTs[i];
      this.upMat.uniforms.uSource.value = coarse.texture;
      this.upMat.uniforms.uDetail.value = detail.texture;
      this.upMat.uniforms.uTexelSize.value.set(1 / Math.max(1, coarse.width), 1 / Math.max(1, coarse.height));
      this.renderer.setRenderTarget(dst);
      this.renderer.render(this.quadScene, this.quadCamera);
      coarse = dst;
    }

    // 4. Fused ACESFilmic + sRGB composite straight to swapchain.
    this.quadMesh.material = this.compositeMat;
    this.compositeMat.uniforms.uSceneTex.value = this.sceneRT.texture;
    this.compositeMat.uniforms.uBloomTex.value = this.upRTs[0].texture;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCamera);

    this.renderer.toneMapping = prevToneMapping;
  }

  private disposeTargets(): void {
    this.sceneRT?.dispose();
    this.sceneRT = null;
    for (const rt of this.downRTs) rt.dispose();
    for (const rt of this.upRTs) rt.dispose();
    this.downRTs = [];
    this.upRTs = [];
  }

  dispose(): void {
    this.disposeTargets();
    this.quadGeo.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
    this.compositeMat.dispose();
  }
}
