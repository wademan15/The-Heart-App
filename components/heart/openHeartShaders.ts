/** Shaders of the opening heart. Units are the CT scan's own millimetres. */

/** From the tip of the heart to the middle of its base: the line it twists around. */
export const APEX: [number, number, number] = [46.23, -29.36, -42.96];
export const BASE: [number, number, number] = [-2.7, 11.1, 19.3];
const span = BASE.map((v, i) => v - APEX[i]);
const LENGTH = Math.hypot(...span);
const AXIS = span.map(v => v / LENGTH);
const vec = (v: number[]) => `vec3(${v.map(n => n.toFixed(5)).join(',')})`;

/** How far each level of the heart has turned around its long line, and the same turn for its light. */
const TURN_GLSL = `
uniform float uTip,uTurn;
float turnAt(vec3 p){
  float s=dot(p-${vec(APEX)},${vec(AXIS)})/${LENGTH.toFixed(2)};
  return mix(uTip,uTurn,smoothstep(0.,1.,s))*(1.-smoothstep(1.0,1.55,s));
}
vec3 turned(vec3 v,float a){
  vec3 X=${vec(AXIS)};
  return v*cos(a)+cross(X,v)*sin(-a)+X*dot(X,v)*(1.-cos(a));
}
`;

/** The wringing (services/heartMotion.ts): the base narrows, comes down and turns against the tip. */
export const BEAT_GLSL = `
uniform float uC,uNarrow,uShort;
uniform float uAt;
varying vec3 vP;
${TURN_GLSL}
vec3 beat(vec3 p,float w){
  vec3 A=${vec(APEX)},X=${vec(AXIS)};
  vec3 q=p-A;
  float h=dot(q,X),s=h/${LENGTH.toFixed(2)};
  vec3 d=q-X*h;
  float r=length(d)+1e-3;
  float body=smoothstep(.0,.32,s)*(1.-smoothstep(.82,1.12,s));
  // The band around the base takes hold first, the coil below it follows
  float hold=mix(uC,uNarrow,smoothstep(.25,.75,s));
  float rr=sqrt(max(r*r-250.*hold*body,.30*r*r));
  rr-=w*uC*6.5*body*smoothstep(14.,34.,r);
  vec3 e2=turned(d/r,turnAt(p));
  h-=uShort*14.*smoothstep(0.,1.,s)*(1.-.75*smoothstep(1.1,1.9,s));
  float up=smoothstep(1.02,1.3,s)*(1.-smoothstep(1.7,2.1,s));
  rr*=1.+up*.05*uAt;
  vec3 o=A+X*h+e2*rr;
  // The arch of the aorta bends tighter as the root is drawn down
  o.xy+=(vec2(-3.,25.)-o.xy)*.075*uShort*smoothstep(62.,96.,p.z);
  return o;
}
`;

/** The painted ridges turn with the muscle, so the light runs along them as the heart wrings. */
export const TURNED_NORMAL_GLSL = TURN_GLSL;

export const NOISE_GLSL = `
float h3(vec3 p){
  p=fract(p*.3183099+.1);
  p*=17.;
  return fract(p.x*p.y*p.z*(p.x+p.y+p.z));
}
float n3(vec3 x){
  vec3 i=floor(x),f=fract(x);
  f=f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float fb(vec3 p){
  return n3(p)*.5+n3(p*2.1)*.27+n3(p*4.3)*.15;
}
`;

/** Light goes a little way into living tissue and comes back red. */
export const TISSUE_LIGHT_GLSL = `
#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{
  float nl=dot(normal,directionalLights[0].direction);
  float w=max(0.,(nl+.42)/1.42)-max(0.,nl);
  float bk=pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),3.);
  reflectedLight.directDiffuse+=diffuseColor.rgb*directionalLights[0].color*(w*vec3(.30,.075,.05)+bk*vec3(.07,.02,.016));
}
#endif
`;

/** Gold spreading from the middle, and the front wall turning to glass along the plane the heart is cut on. */
export const OPENING_GLSL = `
#include <emissivemap_fragment>
diffuseColor.a*=1.-smoothstep(34.,62.,abs(vP.x+2.))*smoothstep(16.,26.,vP.z)*smoothstep(12.,26.,vP.y+vP.z*.25-6.)-0.;
diffuseColor.a*=1.-smoothstep(98.,122.,vP.z);
diffuseColor.a*=1.-smoothstep(-34.,-58.,vP.z)*smoothstep(-38.,-43.,vP.x);
{
  float dl=length(vP-vec3(2.,2.,6.));
  float g=smoothstep(uW*150.,uW*150.-55.,dl)*uG;
  totalEmissiveRadiance+=g*vec3(1.,.56,.18)*(.012+.26*dot(diffuseColor.rgb,vec3(.5,.35,.15)));
}
#ifdef ROOT
// The aortic root, opened lengthwise so that its valve faces the viewer
{
  vec3 q=vP-vec3(-8.6200,1.0300,26.0300);
  float along=dot(q,vec3(0.5810,0.3507,-0.7345)),toward=dot(q,vec3(0.6276,-0.7677,0.1298));
  float off=length(q-vec3(0.5810,0.3507,-0.7345)*along);
  // Only the vessel standing in front of the cut opens; the muscle's own cut face stays whole
  float proud=dot(vP-vec3(46.23000,-29.36000,-42.96000),vec3(0.07294,-0.78647,0.61331));
  if(off<uRootR&&along>uRootA&&along<uRootB&&toward>uRootT&&proud>.35) discard;
}
if(!gl_FrontFacing) diffuseColor.rgb=mix(vec3(.50,.16,.11),vec3(.62,.30,.20),fb(vP*.35));
#endif
#ifdef FRONT
if(uGate>0.){
  float pl=dot(vP-vec3(46.23000,-29.36000,-42.96000),vec3(0.07294,-0.78647,0.61331));
  if(uGate>.5&&pl<-.6&&uOpen>.001) discard;
  vec3 q=vP-vec3(4.,-6.,0.);
  float dd=length(q-vec3(0.07294,-0.78647,0.61331)*dot(q,vec3(0.07294,-0.78647,0.61331)));
  float k=dd/98.+.20*(fb(vP*.045)-.45);
  float e=k-(uOpen*1.75-.45);
  float a=smoothstep(0.,.45,e);
  if(uOpen>.001){
    if(a<.004) discard;
    diffuseColor.a*=a;
    diffuseColor.rgb=mix(diffuseColor.rgb*vec3(1.05,.55,.5),diffuseColor.rgb,smoothstep(0.,.8,a));
  }
}
#endif
`;

export const LEAFLET_COLOR_GLSL = `
#include <color_fragment>
{
  diffuseColor.rgb*=.78+.45*fb(vP*.55);
}
`;

export const CHEST_VERTEX = 'varying vec2 v; void main(){ v = uv * 2. - 1.; gl_Position = vec4(position.xy, 1., 1.); }';

/** The soft inside of a chest between two breathing lungs, so the heart never floats in a void. */
export const CHEST_FRAGMENT = `
varying vec2 v;
uniform float uA,uB,uL,uT,uG,uC;
float h(vec2 p){
  return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);
}
float n(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);
}
float fb(vec2 p){
  float s=0.,a=.5;
  for(int i=0;i<5;i++){
    s+=a*n(p);
    p=mat2(1.62,1.18,-1.18,1.62)*p+3.1;
    a*=.5;
  }
  return s;
}
vec2 hh(vec2 p){
  return vec2(h(p),h(p+17.7));
}
float cell(vec2 p){
  vec2 i=floor(p),f=fract(p);
  float a=9.,b=9.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 o=vec2(x,y);
    vec2 d=o+.15+.7*hh(i+o)-f;
    float q=dot(d,d);
    if(q<a){
      b=a;
      a=q;
    }
    else if(q<b)b=q;
  }
  return sqrt(b)-sqrt(a);
}
void main(){
  vec2 p=v;
  p.x*=uA;
  float s=max(uA,1.)*.62;
  p/=max(.72,s*.9);
  float side=p.x>0.?1.:-1.;
  float x=abs(p.x);
  float edge=.66-.05*uB+.10*sin(p.y*1.7+side)+(side>0.?.12*exp(-pow((p.y+.25)*1.9,2.)):0.)+.03*fb(vec2(p.y*2.,side));
  float d=x-edge+.16*smoothstep(.5,1.4,p.y);
  float in_=smoothstep(-.10,.22,d);
  vec2 q=vec2(p.x,p.y+.05*uB)/(1.+.06*uB);
  q+=.10*vec2(fb(q*3.),fb(q*3.+7.));
  float c1=cell(q*7.5),c2=cell(q*17.);
  float tex=fb(q*4.);
  vec3 L=mix(vec3(.27,.125,.115),vec3(.46,.27,.245),tex);
  L*=1.-.08*smoothstep(.5,.0,c1)-.05*smoothstep(.5,.0,c2);
  L=mix(L,vec3(.13,.085,.095),smoothstep(.52,.75,fb(q*6.+20.))*.45);
  float round_=smoothstep(-.02,.30,d)*(1.-.55*smoothstep(.35,1.3,d));
  L*=.16+.84*round_;
  L*=.62+.38*smoothstep(-1.1,.9,p.y);
  L*=.75+.35*uB;
  float fold=fb(vec2(p.x*1.6+.6*p.y,p.y*4.6));
  vec3 B=mix(vec3(.050,.014,.011),vec3(.17,.062,.040),fold)*(.35+.9*exp(-dot(p,p)*.55));
  B=mix(B,vec3(.22,.125,.055),smoothstep(.5,.8,fb(p*2.6+4.))*.34*exp(-dot(p,p)*.4));
  vec3 c=mix(B,L*.40*(.55+.45*uL),in_*min(1.,.35+uL));
  float dia=smoothstep(-.74-.06*uB,-1.16-.06*uB,p.y+.10*p.x*p.x);
  c=mix(c,vec3(.085,.026,.019)*(.7+.4*fb(p*2.)),dia*.85);
  c*=1.-.45*exp(-dot(p*vec2(1.25,1.1),p*vec2(1.25,1.1))*1.5);
  c+=vec3(.42,.25,.07)*uG*exp(-dot(p,p)*1.7)*.30;
  c*=1.-.55*smoothstep(.65,1.8,length(v));
  c+=(h(v*913.)-.5)*.008;
  gl_FragColor=vec4(c,1.);
}
`;

export const BLOOD_VERTEX = `
attribute float ao1;
attribute vec3 color;
varying vec3 c;
varying float vA;
varying vec2 vR;
uniform float uPx, uSz, uT;
${BEAT_GLSL}
void main(){
  c=color;
  vR=vec2(fract(float(gl_VertexID)*.618)*6.28+uT*.3,.42+.55*fract(float(gl_VertexID)*.381));
  vP=position;
  vec4 q=modelViewMatrix*vec4(beat(position,0.),1.);
  vA=smoothstep(3.,14.,-q.z)*ao1;
  gl_PointSize=clamp(uPx*uSz/-q.z,1.5,26.);
  gl_Position=projectionMatrix*q;
}
`;

export const BLOOD_FRAGMENT = `
varying vec3 c;
varying float vA;
varying vec2 vR;
void main(){
  vec2 p=gl_PointCoord*2.-1.;
  p=mat2(cos(vR.x),sin(vR.x),-sin(vR.x),cos(vR.x))*p;
  p.y/=vR.y;
  float r=dot(p,p);
  if(r>1.) discard;
  float d=sqrt(r);
  float s=-d*.9;
  vec3 n=normalize(vec3(-p/max(d,.01)*s*.8,1.));
  float l=.42+.75*max(0.,dot(n,normalize(vec3(-.4,.6,.7))));
  float sp=pow(max(0.,dot(n,normalize(vec3(-.25,.4,1.)))),26.)*.22;
  gl_FragColor=vec4(c*l+sp*.25,vA*.72*smoothstep(1.,.45,r));
}
`;

/** Blood in a stream: dense through the middle, no edge, so the streams melt into one another. */
export const STREAM_VERTEX = `
varying vec4 vC;
varying vec3 vN, vV;
${BEAT_GLSL}
void main(){
  vC=color;
  vP=position;
  vec4 q=modelViewMatrix*vec4(beat(position,0.),1.);
  vN=normalize(normalMatrix*turned(normal,turnAt(position)));
  vV=normalize(-q.xyz);
  gl_Position=projectionMatrix*q;
}
`;

export const STREAM_FRAGMENT = `
varying vec4 vC;
varying vec3 vN, vV, vP;
${NOISE_GLSL}
void main(){
  float d=abs(dot(normalize(vN),normalize(vV)));
  float grain=.6+.8*fb(vP*.3);
  vec3 c=vC.rgb*(.4+.95*d*d)*grain;
  gl_FragColor=vec4(c,min(.92,vC.a*pow(smoothstep(.05,1.,d),1.3)*(.6+.55*grain)));
}
`;
