import{u as f,a2 as T,h as g,K as n,n as c,a as M,s as S,a3 as R,a4 as w,a5 as m,a6 as p,a7 as U,a8 as b}from"./vendor-three-BTMRIgVw.js";const l=`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,D=`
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
`,P=`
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
`,C=`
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
`;function d(v,e,s){return new w(Math.max(1,v),Math.max(1,e),{type:b,format:U,minFilter:p,magFilter:p,wrapS:m,wrapT:m,depthBuffer:s,stencilBuffer:!1,samples:0})}class F{constructor(e,s={}){this.sceneRT=null,this.downRTs=[],this.upRTs=[],this.widthPx=0,this.heightPx=0,this.renderer=e,this.strength=s.strength??.24,this.radius=s.radius??.38,this.threshold=s.threshold??.86,this.exposure=s.exposure??1.08,this.enabled=s.enabled??!0,this.quadScene=new f,this.quadCamera=new T(-1,1,1,-1,0,1),this.quadGeo=new g(2,2),this.downMat=new n({vertexShader:l,fragmentShader:D,uniforms:{uTex:{value:null},uTexelSize:{value:new c(1/512,1/512)},uThreshold:{value:this.threshold},uUsePrefilter:{value:1}},depthTest:!1,depthWrite:!1,toneMapped:!1}),this.upMat=new n({vertexShader:l,fragmentShader:P,uniforms:{uSource:{value:null},uDetail:{value:null},uTexelSize:{value:new c(1/256,1/256)},uRadius:{value:1+this.radius*1.4}},depthTest:!1,depthWrite:!1,toneMapped:!1}),this.compositeMat=new n({vertexShader:l,fragmentShader:C,uniforms:{uSceneTex:{value:null},uBloomTex:{value:null},uBloomStrength:{value:this.strength},uExposure:{value:this.exposure}},depthTest:!1,depthWrite:!1,toneMapped:!1}),this.quadMesh=new M(this.quadGeo,this.compositeMat),this.quadMesh.frustumCulled=!1,this.quadScene.add(this.quadMesh)}setBloomParams(e){e.strength!==void 0&&(this.strength=e.strength,this.compositeMat.uniforms.uBloomStrength.value=e.strength),e.radius!==void 0&&(this.radius=e.radius,this.upMat.uniforms.uRadius.value=1+e.radius*1.4),e.threshold!==void 0&&(this.threshold=e.threshold,this.downMat.uniforms.uThreshold.value=e.threshold),e.exposure!==void 0&&(this.exposure=e.exposure,this.compositeMat.uniforms.uExposure.value=e.exposure),e.enabled!==void 0&&(this.enabled=e.enabled)}setSize(e,s,h){const i=Math.max(2,Math.floor(e*h)),a=Math.max(2,Math.floor(s*h));if(i===this.widthPx&&a===this.heightPx&&this.sceneRT)return;this.widthPx=i,this.heightPx=a,this.disposeTargets(),this.sceneRT=d(i,a,!0);let u=Math.max(2,i>>1),r=Math.max(2,a>>1);for(let t=0;t<4;t++)this.downRTs.push(d(u,r,!1)),t<3&&this.upRTs.push(d(u,r,!1)),u=Math.max(2,u>>1),r=Math.max(2,r>>1)}render(e,s){if(!this.enabled||!this.sceneRT||this.downRTs.length<4||this.upRTs.length<3){this.renderer.toneMapping=S,this.renderer.toneMappingExposure=this.exposure,this.renderer.setRenderTarget(null),this.renderer.render(e,s);return}const h=this.renderer.toneMapping;this.renderer.toneMapping=R,this.renderer.setRenderTarget(this.sceneRT),this.renderer.render(e,s);let i=this.sceneRT.texture,a=this.widthPx,u=this.heightPx;this.quadMesh.material=this.downMat;for(let t=0;t<4;t++){const o=this.downRTs[t];this.downMat.uniforms.uTex.value=i,this.downMat.uniforms.uTexelSize.value.set(1/Math.max(1,a),1/Math.max(1,u)),this.downMat.uniforms.uUsePrefilter.value=t===0?1:0,this.renderer.setRenderTarget(o),this.renderer.render(this.quadScene,this.quadCamera),i=o.texture,a=o.width,u=o.height}this.quadMesh.material=this.upMat;let r=this.downRTs[3];for(let t=2;t>=0;t--){const o=this.upRTs[t],x=this.downRTs[t];this.upMat.uniforms.uSource.value=r.texture,this.upMat.uniforms.uDetail.value=x.texture,this.upMat.uniforms.uTexelSize.value.set(1/Math.max(1,r.width),1/Math.max(1,r.height)),this.renderer.setRenderTarget(o),this.renderer.render(this.quadScene,this.quadCamera),r=o}this.quadMesh.material=this.compositeMat,this.compositeMat.uniforms.uSceneTex.value=this.sceneRT.texture,this.compositeMat.uniforms.uBloomTex.value=this.upRTs[0].texture,this.renderer.setRenderTarget(null),this.renderer.render(this.quadScene,this.quadCamera),this.renderer.toneMapping=h}disposeTargets(){this.sceneRT?.dispose(),this.sceneRT=null;for(const e of this.downRTs)e.dispose();for(const e of this.upRTs)e.dispose();this.downRTs=[],this.upRTs=[]}dispose(){this.disposeTargets(),this.quadGeo.dispose(),this.downMat.dispose(),this.upMat.dispose(),this.compositeMat.dispose()}}export{F};
