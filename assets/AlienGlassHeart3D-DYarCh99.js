import{R as Oe,r as lt,j as Be}from"./vendor-react-BZbkVuWJ.js";import{B as Lt,d as et,V as x,X as At,Y as Fe,D as fe,Z as Le,_ as Kt,A as Nt,a as st,G as _t,j as qt,g as $t,Q as Me,$ as ke,m as te,C as jt,b as ee,L as be,a0 as Ue,a1 as oe,t as Ge,s as Pe,W as He,v as Ie,x as We,K as je,U as qe,H as Ze,J as pe,a2 as Qe,e as Ye}from"./vendor-three-PbcSoOcS.js";import{d as Xe}from"./ThreeStage-xu7F3BAA.js";import{i as Je}from"./index-BoRvQ1Ed.js";import{F as Ke}from"./fastHdrBloom-BfL56xOY.js";import{d as $e,e as to,f as eo,g as oo}from"./hvmbAnatomy-B94Q7otB.js";import"./vendor-icons-Bd1dPZvA.js";function Q(e,t,o){const n=Math.max(o-Math.abs(e-t),0)/o;return Math.min(e,t)-n*n*o*.25}function he(e,t,o){return-Q(-e,-t,o)}function Zt(e,t,o,n,v,a,l,y){const i=n-e,d=v-t,f=a-o,M=i*i+d*d+f*f,r=l-y;return{ax:e,ay:t,az:o,bax:i,bay:d,baz:f,l2:M,il2:1/M,r1:l,r2:y,rr:r,a2:M-r*r}}function Ft(e,t,o,n){const v=e-n.ax,a=t-n.ay,l=o-n.az,y=v*n.bax+a*n.bay+l*n.baz,i=y-n.l2,d=v*n.l2-n.bax*y,f=a*n.l2-n.bay*y,M=l*n.l2-n.baz*y,r=d*d+f*f+M*M,C=y*y*n.l2,b=i*i*n.l2,S=Math.sign(n.rr)*n.rr*n.rr*r;return Math.sign(i)*n.a2*b>S?Math.sqrt(r+b)*n.il2-n.r2:Math.sign(y)*n.a2*C<S?Math.sqrt(r+C)*n.il2-n.r1:(Math.sqrt(r*n.a2*n.il2)+y*n.rr)*n.il2-n.r1}function Yt(e,t,o,n,v,a,l,y,i){const d=e-n,f=t-v,M=o-a,r=1/l,C=1/y,b=1/i,S=d*r,P=f*C,m=M*b,V=Math.sqrt(S*S+P*P+m*m);if(V<1e-6)return-Math.min(l,y,i);const g=S*r,R=P*C,h=m*b,z=Math.sqrt(g*g+R*R+h*h);return V*(V-1)/z}function Ct(e){const t=[];for(let o=0;o<e.length-1;o++){const n=e[o],v=e[o+1];t.push(Zt(n[0],n[1],n[2],v[0],v[1],v[2],n[3],v[3]))}return t}function zt(e,t,o,n,v=.035){let a=Ft(e,t,o,n[0]);for(let l=1;l<n.length;l++)a=Q(a,Ft(e,t,o,n[l]),v);return a}const ze=[[-.08,.36,-.02,.235],[-.22,.9,-.02,.225],[-.06,1.42,-.04,.22],[.2,1.56,-.08,.215],[.5,1.32,-.18,.198],[.52,.72,-.36,.185],[.38,.05,-.46,.175]],wt=[[[-.08,1.44,-.03,.112],[-.18,1.72,-.02,.1],[-.27,2,-.02,.096]],[[.14,1.54,-.06,.095],[.15,1.82,-.06,.086],[.16,2.08,-.06,.084]],[[.36,1.44,-.12,.104],[.46,1.72,-.13,.092],[.55,1.98,-.14,.088]]],ne=[[-.26,.16,.42,.265],[-.06,.56,.46,.228],[.22,.88,.4,.202],[.56,.99,.26,.184],[.92,.98,.14,.168]],ae=[[-.64,.56,-.08,.225],[-.68,1.22,-.08,.205],[-.72,1.84,-.08,.212]],se=[[-.6,1.38,-.04,.122],[-.38,1.64,.06,.104]],re=[[.68,.58,0,.105],[1.04,.6,.02,.086]],ie=[[.66,.38,-.04,.098],[1.01,.34,-.02,.08]];function St(e,t,o=!1){const n=t[0]-e[0],v=t[1]-e[1],a=t[2]-e[2],l=Math.hypot(n,v,a)||1;return{ox:t[0],oy:t[1],oz:t[2],dx:n/l,dy:v/l,dz:a/l,outerR:t[3],isAorta:o}}const ce=[St(ae[1],ae[2],!1),St(se[0],se[1],!1),St(wt[0][1],wt[0][2],!0),St(wt[1][1],wt[1][2],!0),St(wt[2][1],wt[2][2],!0),St(ne[3],ne[4],!1),St(re[0],re[1],!1),St(ie[0],ie[1],!1)],no=Zt(-.04,.22,0,.19,-1.34,.08,.8,.34),ao=Zt(-.44,.14,.14,.04,-1.04,.22,.56,.34),so=Zt(-.32,.12,.32,-.2,.42,.42,.42,.26),ro=Ct(ze),io=Ct(wt[0]),co=Ct(wt[1]),lo=Ct(wt[2]),uo=Ct(ne),vo=Ct(ae),mo=Ct(se),fo=Ct(re),po=Ct(ie);function xt(e,t,o){const n=Ft(e,t,o,no),v=Yt(e,t,o,.24,-.4,0,.72,.94,.64);let a=Q(n,v,.44);const l=Ft(e,t,o,ao),y=Ft(e,t,o,so);a=Q(a,l,.28),a=Q(a,y,.18),a=he(a,-(o+.78),.22);const i=Yt(e,t,o,-.74,.3,-.04,.42,.48,.36);let d=Q(a,i,.11);if(t>-.25){const f=Yt(e,t,o,.54,.54,.02,.31,.29,.29),M=zt(e,t,o,fo,.025),r=zt(e,t,o,po,.025),C=Q(f,Q(M,r,.04),.055);d=Q(d,C,.09);const b=zt(e,t,o,vo,.04),S=zt(e,t,o,mo,.03),P=Q(b,S,.055);d=Q(d,P,.11);const m=zt(e,t,o,ro,.04),V=zt(e,t,o,io,.025),g=zt(e,t,o,co,.025),R=zt(e,t,o,lo,.025);let h=Q(m,V,.06);h=Q(h,g,.06),h=Q(h,R,.06),d=Q(d,h,.09);const z=zt(e,t,o,uo,.035);if(d=Q(d,z,.075),t>.15)for(let E=0;E<ce.length;E++){const N=ce[E],F=e-N.ox,p=t-N.oy,H=o-N.oz,L=F*N.dx+p*N.dy+H*N.dz;if(L<=-.08||L>=N.outerR+.06)continue;const A=F-N.dx*L,$=p-N.dy*L,ot=H-N.dz*L;Math.hypot(A,$,ot)<N.outerR+.055&&(d=he(d,L,.02))}}return d}function Ce(e,t,o,n){const a=xt(e+.004,t,o)-xt(e-.004,t,o),l=xt(e,t+.004,o)-xt(e,t-.004,o),y=xt(e,t,o+.004)-xt(e,t,o-.004),i=Math.hypot(a,l,y)||1;return n.set(a/i,l/i,y/i)}function ho(e,t=.006,o=7){const n=new x,v=e.clone();for(let a=0;a<o;a++){const l=xt(v.x,v.y,v.z)-t;if(Math.abs(l)<8e-4)break;Ce(v.x,v.y,v.z,n),v.addScaledVector(n,-l*.85)}return v}const we=new Map;function wo(e=72){const t=we.get(e);if(t){const c=new Float32Array(t.restPositions),s=new Float32Array(t.restNormals),u=new Lt;return u.setAttribute("position",new et(c,3)),u.setAttribute("normal",new et(s,3)),u.setIndex(new et(new Uint32Array(t.indices),1)),u.computeBoundingSphere(),{geometry:u,restPositions:t.restPositions,restNormals:t.restNormals,vertexCount:c.length/3}}const o=-1.26,n=1.24,v=-1.72,a=2.24,l=-.96,y=.96,i=e,d=Math.round(e*((a-v)/(n-o))),f=Math.round(e*((y-l)/(n-o))),M=(n-o)/(i-1),r=(a-v)/(d-1),C=(y-l)/(f-1),b=i,S=i*d,P=new Float32Array(i*d*f),m=4,V=Math.hypot(m*M,m*r,m*C)*.65;for(let c=0;c<f;c+=m){const s=Math.min(f,c+m),u=l+(c+s-1)*.5*C;for(let w=0;w<d;w+=m){const B=Math.min(d,w+m),k=v+(w+B-1)*.5*r;for(let U=0;U<i;U+=m){const W=Math.min(i,U+m),D=o+(U+W-1)*.5*M,rt=xt(D,k,u);if(Math.abs(rt)>V){const _=rt>0?1:-1;for(let Y=c;Y<s;Y++){const nt=Y*S;for(let Z=w;Z<B;Z++){const bt=nt+Z*b;for(let X=U;X<W;X++)P[bt+X]=_}}}else for(let _=c;_<s;_++){const Y=l+_*C,nt=_*S;for(let Z=w;Z<B;Z++){const bt=v+Z*r,X=nt+Z*b;for(let J=U;J<W;J++)P[X+J]=xt(o+J*M,bt,Y)}}}}}const g=[[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]],R=[[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]],h=new Int32Array((i-1)*(d-1)*(f-1));h.fill(-1);const z=i-1,E=(i-1)*(d-1),N=[],F=new Float32Array(8);for(let c=0;c<f-1;c++)for(let s=0;s<d-1;s++)for(let u=0;u<i-1;u++){let w=0;for(let _=0;_<8;_++){const Y=g[_],nt=P[(c+Y[2])*S+(s+Y[1])*b+(u+Y[0])];F[_]=nt,nt<0&&(w|=1<<_)}if(w===0||w===255)continue;let B=0,k=0,U=0,W=0;for(let _=0;_<12;_++){const Y=R[_][0],nt=R[_][1],Z=F[Y],bt=F[nt];if(Z<0==bt<0)continue;const X=Z/(Z-bt),J=g[Y],Tt=g[nt];B+=J[0]+(Tt[0]-J[0])*X,k+=J[1]+(Tt[1]-J[1])*X,U+=J[2]+(Tt[2]-J[2])*X,W++}if(W===0)continue;const D=1/W,rt=N.length/3;h[c*E+s*z+u]=rt,N.push(o+(u+B*D)*M,v+(s+k*D)*r,l+(c+U*D)*C)}const p=[],H=(c,s,u,w,B)=>{c<0||s<0||u<0||w<0||(B?p.push(c,w,u,c,u,s):p.push(c,s,u,c,u,w))};for(let c=1;c<f-1;c++)for(let s=1;s<d-1;s++)for(let u=1;u<i-1;u++){const w=P[c*S+s*b+u]<0;w!==P[c*S+s*b+(u+1)]<0&&H(h[(c-1)*E+(s-1)*z+u],h[(c-1)*E+s*z+u],h[c*E+s*z+u],h[c*E+(s-1)*z+u],!w),w!==P[c*S+(s+1)*b+u]<0&&H(h[(c-1)*E+s*z+(u-1)],h[c*E+s*z+(u-1)],h[c*E+s*z+u],h[(c-1)*E+s*z+u],!w),w!==P[(c+1)*S+s*b+u]<0&&H(h[c*E+(s-1)*z+(u-1)],h[c*E+(s-1)*z+u],h[c*E+s*z+u],h[c*E+s*z+(u-1)],!w)}const L=N.length/3,A=new Float32Array(N),$=new Float32Array(A.length),ot=new Uint16Array(L),yt=c=>{$.fill(0),ot.fill(0);for(let s=0;s<p.length;s+=3){const u=p[s],w=p[s+1],B=p[s+2],k=(U,W)=>{const D=U*3,rt=W*3;$[D]+=A[rt],$[D+1]+=A[rt+1],$[D+2]+=A[rt+2],ot[U]++};k(u,w),k(w,u),k(w,B),k(B,w),k(B,u),k(u,B)}for(let s=0;s<L;s++){const u=ot[s];if(u===0)continue;const w=s*3;A[w]+=($[w]/u-A[w])*c,A[w+1]+=($[w+1]/u-A[w+1])*c,A[w+2]+=($[w+2]/u-A[w+2])*c}};for(let c=0;c<6;c++)yt(.5),yt(-.53);const j=new Float32Array(L*3),tt=new x;for(let c=0;c<L;c++){const s=c*3;let u=A[s],w=A[s+1],B=A[s+2];const k=xt(u,w,B);Ce(u,w,B,tt);const U=Math.max(-.04,Math.min(.04,k));u-=tt.x*U,w-=tt.y*U,B-=tt.z*U,A[s]=u,A[s+1]=w,A[s+2]=B,j[s]=tt.x,j[s+1]=tt.y,j[s+2]=tt.z}const gt=new x,mt=new x,I=new x;for(let c=0;c<p.length;c+=3){const s=p[c]*3,u=p[c+1]*3,w=p[c+2]*3;if(gt.set(A[u]-A[s],A[u+1]-A[s+1],A[u+2]-A[s+2]),mt.set(A[w]-A[s],A[w+1]-A[s+1],A[w+2]-A[s+2]),I.crossVectors(gt,mt),I.x*(j[s]+j[u]+j[w])+I.y*(j[s+1]+j[u+1]+j[w+1])+I.z*(j[s+2]+j[u+2]+j[w+2])<0){const k=p[c+1];p[c+1]=p[c+2],p[c+2]=k}}const Vt=new Float32Array(A),dt=new Float32Array(j),Rt=new Uint32Array(p);we.set(e,{restPositions:Vt,restNormals:dt,indices:Rt});const Mt=new Lt;return Mt.setAttribute("position",new et(A,3)),Mt.setAttribute("normal",new et(j,3)),Mt.setIndex(new et(new Uint32Array(Rt),1)),Mt.computeBoundingSphere(),{geometry:Mt,restPositions:Vt,restNormals:dt,vertexCount:L}}const xe=new x,Gt=new x,ye=new x,pt=new x,Ht=new x,ut=new x,Et=new x,Xt=new x,ge=new Me;function xo(){return new At({uniforms:{uPulse:{value:.45},uOpacity:{value:1},uNetTwistRad:{value:0},uSystolicEnv:{value:0}},vertexShader:`
      uniform float uNetTwistRad;
      uniform float uSystolicEnv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        float ventMask = clamp((0.95 - position.y) / 0.72, 0.04, 1.0);
        float apexDepth = clamp((0.48 - position.y) / 2.02, 0.0, 1.0);
        float localTwist = uNetTwistRad * (apexDepth - 0.24) * ventMask;
        float cosTw = cos(localTwist);
        float sinTw = sin(localTwist);
        float dx = position.x - 0.08;
        float dz = position.z - 0.02;
        float rx = dx * cosTw - dz * sinTw;
        float rz = dx * sinTw + dz * cosTw;
        float rScale = 1.0 - uSystolicEnv * 0.044 * sin(apexDepth * 2.7646) * ventMask;
        float baseDescent = uSystolicEnv * (1.0 - apexDepth) * 0.068 * ventMask;
        vec3 defPos = vec3(0.08 + rx * rScale, position.y - baseDescent, 0.02 + rz * rScale);
        vec3 defNorm = normalize(vec3(
          normal.x * cosTw - normal.z * sinTw,
          normal.y,
          normal.x * sinTw + normal.z * cosTw
        ));
        vLocalPos = defPos;
        vec4 mvPos = modelViewMatrix * vec4(defPos, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * defNorm);
        gl_Position = projectionMatrix * mvPos;
      }
    `,fragmentShader:`
      uniform float uPulse;
      uniform float uOpacity;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      // Evaluates a crisp curved rectangular studio softbox strip in reflection direction R
      float studioStrip(vec3 R, float cx, float cy, float halfW, float halfH, float soft) {
        float dx = abs(R.x - cx);
        float dy = abs(R.y - cy);
        float bx = 1.0 - smoothstep(halfW - soft, halfW + soft, dx);
        float by = 1.0 - smoothstep(halfH - soft, halfH + soft, dy);
        float frontFacing = smoothstep(-0.35, 0.25, R.z);
        return bx * by * frontFacing;
      }

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        // Jet-black obsidian glass Fresnel: ultra-clear center (N.V -> 1), crisp reflective curved rims (N.V -> 0)
        float fresnelMid = pow(1.0 - ndotv, 2.8);
        float fresnelRim = pow(1.0 - ndotv, 5.4);
        float fresnelRazor = pow(1.0 - ndotv, 12.0);

        vec3 R = reflect(-V, N);

        // Tall narrow curved studio softbox strips (exact Venetian dark-glass photography lighting!)
        float leftBlade  = studioStrip(R, -0.68, 0.10, 0.14, 0.78, 0.070);
        float leftCore   = studioStrip(R, -0.68, 0.12, 0.055, 0.68, 0.028);
        float rightBlade = studioStrip(R, 0.70, 0.04, 0.13, 0.74, 0.068);
        float rightCore  = studioStrip(R, 0.70, 0.06, 0.048, 0.64, 0.026);
        float topBlade   = studioStrip(R, 0.02, 0.78, 0.52, 0.11, 0.060);
        float archSheen  = studioStrip(R, -0.20, 0.50, 0.11, 0.32, 0.085) * 0.48;

        float stripBroad = clamp(leftBlade * 0.62 + rightBlade * 0.56 + topBlade * 0.62 + archSheen, 0.0, 1.15);
        float stripHot   = clamp(leftCore * 1.05 + rightCore * 0.92 + topBlade * 0.68, 0.0, 1.25);

        // Deep jet-obsidian smoked crystal palette (rich warm honey caustics along lower flanks + aortic arch!)
        vec3 jetObsidian = vec3(0.006, 0.011, 0.022);
        vec3 coolSteel   = vec3(0.44, 0.58, 0.74);
        vec3 platinum    = vec3(0.95, 0.98, 1.00);
        vec3 warmHoney   = vec3(0.98, 0.68, 0.20);

        float upperDark = smoothstep(0.05, 0.68, vLocalPos.y);
        float lowerZone = smoothstep(0.45, -0.35, vLocalPos.y);
        float aortaZone = smoothstep(0.55, 1.35, vLocalPos.y) * smoothstep(0.65, 0.12, abs(vLocalPos.x - 0.12));

        // Warm golden internal caustic glow illuminating the lower glass rim & aortic arch!
        float goldCaustic = (lowerZone * 0.72 + aortaZone * 0.78) * (fresnelMid * 0.52 + fresnelRim * 0.60) * (0.80 + uPulse * 0.24);

        vec3 col = jetObsidian * (1.0 + upperDark * 0.6);
        col += coolSteel * (fresnelRim * 0.54 + stripBroad * 0.40);
        col += platinum * (fresnelRazor * 1.00 + stripHot * 0.88);
        col += warmHoney * goldCaustic * 0.78;

        float baseA = mix(0.025, 0.26, upperDark);
        float alpha = clamp(baseA + fresnelMid * 0.16 + fresnelRim * 0.60 + stripBroad * 0.30 + stripHot * 0.54, 0.02, 0.96) * uOpacity;

        gl_FragColor = vec4(col, alpha);
      }
    `,transparent:!0,depthWrite:!1,side:Kt})}function yo(){return new At({uniforms:{uPulse:{value:.45},uOpacity:{value:1},uNetTwistRad:{value:0},uSystolicEnv:{value:0}},vertexShader:`
      uniform float uNetTwistRad;
      uniform float uSystolicEnv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        float ventMask = clamp((0.95 - position.y) / 0.72, 0.04, 1.0);
        float apexDepth = clamp((0.48 - position.y) / 2.02, 0.0, 1.0);
        float localTwist = uNetTwistRad * (apexDepth - 0.24) * ventMask;
        float cosTw = cos(localTwist);
        float sinTw = sin(localTwist);
        float dx = position.x - 0.08;
        float dz = position.z - 0.02;
        float rx = dx * cosTw - dz * sinTw;
        float rz = dx * sinTw + dz * cosTw;
        float rScale = 1.0 - uSystolicEnv * 0.044 * sin(apexDepth * 2.7646) * ventMask;
        float baseDescent = uSystolicEnv * (1.0 - apexDepth) * 0.068 * ventMask;
        vec3 defPos = vec3(0.08 + rx * rScale, position.y - baseDescent, 0.02 + rz * rScale);
        vec3 defNorm = normalize(vec3(
          normal.x * cosTw - normal.z * sinTw,
          normal.y,
          normal.x * sinTw + normal.z * cosTw
        ));
        vLocalPos = defPos;
        vec4 mvPos = modelViewMatrix * vec4(defPos, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * defNorm);
        gl_Position = projectionMatrix * mvPos;
      }
    `,fragmentShader:`
      uniform float uPulse;
      uniform float uOpacity;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float rim = pow(1.0 - ndotv, 3.8);

        vec3 base = vec3(0.008, 0.013, 0.022);
        vec3 steelRim = vec3(0.24, 0.34, 0.48) * rim * 0.72;
        float ventGlow = smoothstep(0.65, -0.55, vLocalPos.y) * smoothstep(0.95, 0.05, length(vLocalPos.xz));
        vec3 warmBounce = vec3(0.38, 0.22, 0.05) * ventGlow * (0.18 + uPulse * 0.12);

        float alpha = (0.16 + rim * 0.48) * uOpacity;
        gl_FragColor = vec4(base + steelRim + warmBounce, clamp(alpha, 0.0, 0.78));
      }
    `,transparent:!0,depthWrite:!1,side:Fe})}function go(){const e=new _t,t=i=>new At({uniforms:{uOpacity:{value:1},uGoldTint:{value:i}},vertexShader:`
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewDir = normalize(-mvPos.xyz);
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,fragmentShader:`
        uniform float uOpacity;
        uniform float uGoldTint;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vec3 N = normalize(vNormalView);
          vec3 V = normalize(vViewDir);
          float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
          float rim = pow(1.0 - ndotv, 1.8);
          float topGlint = pow(max(N.y, 0.0), 2.2);
          vec3 baseCol = mix(vec3(0.32, 0.42, 0.56), vec3(0.88, 0.62, 0.24), uGoldTint);
          vec3 hiCol   = mix(vec3(0.95, 0.98, 1.00), vec3(1.00, 0.92, 0.72), uGoldTint * 0.65);
          vec3 col = mix(baseCol, hiCol, clamp(rim * 0.72 + topGlint * 0.65, 0.0, 1.0));
          gl_FragColor = vec4(col, (0.46 + rim * 0.38) * uOpacity);
        }
      `,transparent:!0,depthWrite:!1}),o=t(0),n=t(.75),v=new $t({color:132104,transparent:!0,opacity:.94,depthWrite:!1}),a=new x(0,0,1),l=new x,y=new Me;for(const i of ce){l.set(i.dx,i.dy,i.dz).normalize(),y.setFromUnitVectors(a,l);const d=new _t;d.position.set(i.ox,i.oy,i.oz),d.quaternion.copy(y);const f=new st(new ke(i.outerR*.85,32),v);f.position.z=-.008,f.renderOrder=5,d.add(f);const M=Math.max(.008,i.outerR*.068),r=new st(new te(i.outerR*.92,M,14,36),i.isAorta?n:o);r.position.z=-.002,r.renderOrder=6,d.add(r),e.add(d)}return{group:e,lipMats:[o,n]}}const Bt=[[-.08,.36,-.04],[-.36,.08,.16],[-.5,-.18,.14],[-.14,-.34,-.26],[.44,-.08,-.08],[.5,.02,.24],[.06,-.26,.42],[-.44,-.6,.3],[-.34,-.92,.16],[-.04,-1.04,.18],[.34,-1.14,.2],[.24,-1.36,.16],[-.02,-1.26,.22],[.14,-1.13,.26],[.24,-1.23,.28],[.38,-1,.2],[.52,-.7,.24],[.24,-.44,-.18],[-.12,-.04,-.1],[-.08,.42,-.04]],Dt=240,ht=20;function Jt(e,t,o,n,v){const a=Math.max(0,Math.min(1,e)),l=Bt.length-1,y=a*l,i=Math.min(l-1,Math.floor(y)),d=Math.max(0,i-1),f=Math.min(l,i+1),M=Math.min(l,i+2),r=y-i,C=r*r,b=C*r,S=Bt[d],P=Bt[i],m=Bt[f],V=Bt[M],g=.5*(2*P[0]+(-S[0]+m[0])*r+(2*S[0]-5*P[0]+4*m[0]-V[0])*C+(-S[0]+3*P[0]-3*m[0]+V[0])*b),R=.5*(2*P[1]+(-S[1]+m[1])*r+(2*S[1]-5*P[1]+4*m[1]-V[1])*C+(-S[1]+3*P[1]-3*m[1]+V[1])*b),h=.5*(2*P[2]+(-S[2]+m[2])*r+(2*S[2]-5*P[2]+4*m[2]-V[2])*C+(-S[2]+3*P[2]-3*m[2]+V[2])*b),z=.08,E=.02,N=Math.max(0,Math.min(1,(.48-R)/2.02)),F=o*(N-.24),p=Math.cos(F),H=Math.sin(F),L=g-z,A=h-E,$=L*p-A*H,ot=L*H+A*p,yt=1-n*.068*Math.sin(N*Math.PI*.85),j=n*(1-N)*.07;let tt=z+$*yt,gt=R-j,mt=E+ot*yt;if(t>1e-4){const I=(a-.5)*4.6,Vt=Math.sin(a*Math.PI*2)*.24-.1,dt=Math.cos(a*Math.PI*3)*.16;tt=tt*(1-t)+I*t,gt=gt*(1-t)+Vt*t,mt=mt*(1-t)+dt*t}v.set(tt,gt,mt)}function Mo(){const e=(Dt+1)*ht,t=new Float32Array(e*3),o=new Float32Array(e*3),n=new Float32Array(e*2),v=[];for(let f=0;f<=Dt;f++){const M=f/Dt;for(let r=0;r<ht;r++){const C=(f*ht+r)*2;n[C]=M,n[C+1]=r/(ht-1)}if(f<Dt){const r=f*ht,C=(f+1)*ht;for(let b=0;b<ht-1;b++)v.push(r+b,C+b,r+b+1,r+b+1,C+b,C+b+1)}}const a=new Lt;a.setAttribute("position",new et(t,3).setUsage(fe)),a.setAttribute("normal",new et(o,3).setUsage(fe)),a.setAttribute("uv",new et(n,2)),a.setIndex(v),a.boundingSphere=new Le(new x(0,0,0),8);const l=new At({uniforms:{uBeatPhase:{value:.28},uPulse:{value:.45},uTime:{value:0},uExplode:{value:0}},vertexShader:`
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,fragmentShader:`
      uniform float uBeatPhase;
      uniform float uPulse;
      uniform float uTime;
      uniform float uExplode;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        float midBody   = pow(ndotv, 1.45);
        float hotSpine  = pow(ndotv, 4.8);
        float glassEdge = pow(1.0 - ndotv, 2.4);

        // Silky translucent spun-gold longitudinal glass-fiber light ribs (clearly readable — never whiteout!)
        float fibers = 0.72 + 0.28 * sin(vUv.y * 37.7 + vUv.x * 28.0);
        float micro  = 0.85 + 0.15 * sin(vUv.y * 75.4 - vUv.x * 18.0);

        float waveU = fract(uBeatPhase * 1.08);
        float dw = abs(vUv.x - waveU);
        dw = min(dw, 1.0 - dw);
        float peristaltic = exp(-dw * dw * 34.0);

        float vortexBoost = exp(-pow((vUv.x - 0.66) / 0.10, 2.0)) * 0.26;

        float zFront = mix(smoothstep(-0.30, 0.34, vLocalPos.z), 1.0, uExplode);
        float zAtten = 0.28 + 0.72 * zFront;

        vec3 deepBronze    = vec3(0.30, 0.11, 0.01);
        vec3 liquidAmber   = vec3(0.92, 0.50, 0.08);
        vec3 radiantGold   = vec3(0.99, 0.76, 0.24);
        vec3 incandescent  = vec3(1.00, 0.94, 0.70);

        vec3 col = mix(deepBronze, liquidAmber, smoothstep(0.04, 0.52, ndotv) * fibers);
        col = mix(col, radiantGold, midBody * micro);
        col = mix(col, incandescent, clamp(hotSpine * 0.72 + peristaltic * 0.22 + vortexBoost * 0.42, 0.0, 0.86));

        // Crisp glowing amber-gold blown-glass outer wall edge
        col += vec3(1.00, 0.72, 0.24) * glassEdge * 0.46;

        float endMelt = mix(smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x), 1.0, uExplode);
        // Tightly calibrated luminance so rich honey-gold texture & silky ribs stay razor-visible!
        float hdr = (0.68 + hotSpine * 0.42 + peristaltic * 0.22 + uPulse * 0.10 + vortexBoost * 0.22) * zAtten;
        gl_FragColor = vec4(col * hdr, endMelt * 0.92);
      }
    `,transparent:!0,depthWrite:!0,side:Kt}),y=new At({uniforms:{uPulse:{value:.45},uExplode:{value:0},uAuraExpand:{value:.032}},vertexShader:`
      uniform float uAuraExpand;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vec3 expanded = position + normal * uAuraExpand;
        vLocalPos = expanded;
        vec4 mvPos = modelViewMatrix * vec4(expanded, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,fragmentShader:`
      uniform float uPulse;
      uniform float uExplode;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float soft = pow(ndotv, 3.4);
        float zFront = mix(smoothstep(-0.30, 0.34, vLocalPos.z), 1.0, uExplode);
        float endMelt = mix(smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x), 1.0, uExplode);
        vec3 col = vec3(0.98, 0.62, 0.14);
        float alpha = soft * (0.11 + uPulse * 0.07) * (0.30 + 0.70 * zFront) * endMelt;
        gl_FragColor = vec4(col, alpha);
      }
    `,transparent:!0,depthWrite:!1,blending:Nt,side:Kt}),i=new st(a,l);i.renderOrder=2;const d=new st(a,y);return d.renderOrder=3,{mesh:i,auraMesh:d,geometry:a,auraGeometry:a,material:l,auraMaterial:y}}function bo(e,t,o,n,v,a,l){const y=e.geometry.getAttribute("position"),i=e.geometry.getAttribute("normal"),d=y.array,f=i.array;for(let M=0;M<=Dt;M++){const r=M/Dt;if(Jt(Math.max(0,r-.004),t,o,n,xe),Jt(r,t,o,n,Gt),Jt(Math.min(1,r+.004),t,o,n,ye),pt.subVectors(ye,xe).normalize(),M===0)ut.set(0,1,0),Math.abs(pt.dot(ut))>.92&&ut.set(1,0,0),Et.crossVectors(pt,ut).normalize(),ut.crossVectors(Et,pt).normalize(),Ht.copy(pt);else{Xt.crossVectors(Ht,pt);const m=Xt.length();if(m>1e-5){const V=Math.max(-1,Math.min(1,Ht.dot(pt)));ge.setFromAxisAngle(Xt.divideScalar(m),Math.acos(V)),ut.applyQuaternion(ge).normalize()}Et.crossVectors(pt,ut).normalize(),ut.crossVectors(Et,pt).normalize(),Ht.copy(pt)}const C=1-.44*Math.exp(-Math.pow((r-.66)/.08,2)),b=.8+.2*Math.sin(r*Math.PI),S=.088*C*b*(1+n*.05),P=M*ht;for(let m=0;m<ht;m++){const V=m/(ht-1)*Math.PI*2,g=Math.cos(V),R=Math.sin(V),h=Et.x*g+ut.x*R,z=Et.y*g+ut.y*R,E=Et.z*g+ut.z*R,N=(P+m)*3;d[N]=Gt.x+h*S,d[N+1]=Gt.y+z*S,d[N+2]=Gt.z+E*S,f[N]=h,f[N+1]=z,f[N+2]=E}}y.needsUpdate=!0,i.needsUpdate=!0,e.material.uniforms.uBeatPhase.value=v,e.material.uniforms.uPulse.value=a,e.material.uniforms.uTime.value=l,e.material.uniforms.uExplode.value=t,e.auraMaterial.uniforms.uPulse.value=a,e.auraMaterial.uniforms.uExplode.value=t,e.auraMaterial.uniforms.uAuraExpand.value=.03*(1+n*.05)}function le(e,t,o,n){const v=e.computeFrenetFrames(t,!1),a=(t+1)*(o+1),l=new Float32Array(a*3),y=new Float32Array(a*3),i=new Float32Array(a*2),d=[],f=new x;for(let r=0;r<=t;r++){const C=r/t;e.getPointAt(C,f);const b=v.normals[r],S=v.binormals[r],P=n(C);for(let m=0;m<=o;m++){const V=m/o,g=V*Math.PI*2,R=Math.cos(g),h=Math.sin(g),z=R*b.x+h*S.x,E=R*b.y+h*S.y,N=R*b.z+h*S.z,F=(r*(o+1)+m)*3;l[F]=f.x+P*z,l[F+1]=f.y+P*E,l[F+2]=f.z+P*N,y[F]=z,y[F+1]=E,y[F+2]=N;const p=(r*(o+1)+m)*2;i[p]=C,i[p+1]=V}if(r<t)for(let m=0;m<o;m++){const V=r*(o+1)+m,g=(r+1)*(o+1)+m,R=(r+1)*(o+1)+(m+1),h=r*(o+1)+(m+1);d.push(V,g,h,g,R,h)}}const M=new Lt;return M.setAttribute("position",new et(l,3)),M.setAttribute("normal",new et(y,3)),M.setAttribute("uv",new et(i,2)),M.setIndex(d),M}function Po(){const e=new _t,t=new At({uniforms:{uWaveFront:{value:.35},uPulse:{value:.45},uOpacity:{value:1}},vertexShader:`
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,fragmentShader:`
      uniform float uWaveFront;
      uniform float uPulse;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        // Steep soft volumetric falloff so golden light feathers smokily into the dark glass arch!
        float cloud = pow(ndotv, 2.2);
        float core  = pow(ndotv, 4.4);
        float endFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.66, vUv.x);

        float d = vUv.x - uWaveFront;
        float bolus = exp(-d * d * 20.0);

        vec3 richHoney = vec3(0.95, 0.50, 0.08);
        vec3 champagne = vec3(1.00, 0.76, 0.24);
        vec3 cream     = vec3(1.00, 0.94, 0.70);

        vec3 col = mix(richHoney, champagne, cloud);
        col = mix(col, cream, clamp(core * 0.62 + bolus * 0.35, 0.0, 0.85));

        float hdr = 0.82 + bolus * 0.34 + uPulse * 0.16;
        float alpha = cloud * endFade * (0.72 + bolus * 0.22) * uOpacity;
        gl_FragColor = vec4(col * hdr, clamp(alpha, 0.0, 0.88));
      }
    `,transparent:!0,depthWrite:!1,blending:Nt}),o=new qt(ze.slice(0,6).map(a=>new x(a[0],a[1],a[2]))),n=le(o,48,20,a=>.172-a*.028),v=new st(n,t);return v.renderOrder=2,e.add(v),wt.forEach((a,l)=>{const y=new x(a[0][0],a[0][1],a[0][2]),i=new x(a[1][0],a[1][1],a[1][2]),d=new x(a[2][0],a[2][1],a[2][2]).lerp(i,.28),f=new qt([y,i,d]),M=l===0?.072:l===1?.062:.068,r=le(f,18,14,b=>M*(1-b*.35)),C=new st(r,t);C.renderOrder=2,e.add(C)}),{group:e,material:t}}function zo(e,t,o,n){e.material.uniforms.uWaveFront.value=(t-.08+1)%1*1.35-.15,e.material.uniforms.uPulse.value=o,e.material.uniforms.uOpacity.value=n}function Co(){const e=new _t,t=new At({uniforms:{uOpacity:{value:.96},uPulse:{value:.45}},vertexShader:`
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,fragmentShader:`
      uniform float uOpacity;
      uniform float uPulse;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float spec = pow(max(dot(reflect(-V, N), normalize(vec3(-0.35, 0.72, 0.60))), 0.0), 18.0);
        vec3 darkContour = vec3(0.30, 0.16, 0.03);
        vec3 goldBody    = vec3(0.92, 0.68, 0.24);
        vec3 brightGlint = vec3(1.00, 0.94, 0.72);
        vec3 col = mix(darkContour, goldBody, smoothstep(0.10, 0.68, ndotv));
        col = mix(col, brightGlint, clamp(pow(ndotv, 3.0) * 0.48 + spec * 0.65, 0.0, 0.92));
        col *= (0.90 + uPulse * 0.22);
        gl_FragColor = vec4(col, uOpacity);
      }
    `,transparent:!0,depthWrite:!0}),o=[[[new x(.3,.44,.36),new x(.42,.16,.62),new x(.36,-.18,.68),new x(.26,-.52,.64),new x(.2,-.84,.5),new x(.24,-1.1,.36)],.02,.0028],[[new x(.42,.14,.62),new x(.62,-.04,.5),new x(.76,-.3,.3),new x(.78,-.56,.16)],.014,.0024],[[new x(.36,-.18,.68),new x(.14,-.28,.72),new x(-.08,-.44,.66)],.011,.002],[[new x(.26,-.52,.64),new x(.44,-.68,.52),new x(.5,-.9,.34)],.01,.0018],[[new x(.25,-.56,.62),new x(.06,-.7,.62),new x(-.08,-.82,.52)],.009,.0016],[[new x(-.34,.36,.34),new x(-.56,.08,.52),new x(-.68,-.24,.38),new x(-.6,-.58,.26)],.016,.0026],[[new x(-.56,.08,.52),new x(-.34,-.12,.62),new x(-.16,-.3,.64)],.01,.0018]];for(const[n,v,a]of o){const l=new qt(n),y=[];for(let M=0;M<=16;M++)y.push(ho(l.getPoint(M/16),.006,7));const i=new qt(y),d=le(i,28,8,M=>{const r=Math.min(1,M*7.5);return(v+(a-v)*Math.pow(M,.65))*(.35+.65*r)}),f=new st(d,t);f.renderOrder=7,e.add(f)}return{group:e,material:t}}function So(e,t){const n=document.createElement("canvas");n.width=128,n.height=128;const v=n.getContext("2d");if(v){const l=v.createRadialGradient(64,64,1,64,64,64);l.addColorStop(0,e),l.addColorStop(.28,t),l.addColorStop(1,"rgba(0,0,0,0)"),v.fillStyle=l,v.fillRect(0,0,128,128)}const a=new Ge(n);return a.colorSpace=Pe,a}function Vo(){const e=new _t,t=128,o=48,n=2.55,v=1.52,a=[],l=[],y=new jt(5038292),i=new jt(15268095),d=new jt(16703636);for(let V=0;V<t;V++){const g=V/t*Math.PI*2,R=v*(.78+V*37%100/280),h=V%4===0||V%7===0?d:V%3===1?i:y;for(let z=0;z<o;z++){const E=z/o*Math.PI*2,N=(z+1)/o*Math.PI*2,F=g+E*1.5,p=g+N*1.5,H=n+R*Math.cos(E),L=n+R*Math.cos(N);a.push(H*Math.cos(F),R*Math.sin(E)*.88,H*Math.sin(F),L*Math.cos(p),R*Math.sin(N)*.88,L*Math.sin(p)),l.push(h.r,h.g,h.b,h.r,h.g,h.b)}}const f=new Lt;f.setAttribute("position",new et(new Float32Array(a),3)),f.setAttribute("color",new et(new Float32Array(l),3));const M=new ee(f,new be({vertexColors:!0,transparent:!0,opacity:.22,blending:Nt,depthWrite:!1}));e.add(M);const r=new st(new te(4.35,.02,12,128),new $t({color:6333946,transparent:!0,opacity:.88,blending:Nt,depthWrite:!1}));r.rotation.x=Math.PI/2,e.add(r);const C=new st(new te(4.35,.08,12,128),new $t({color:3900150,transparent:!0,opacity:.22,blending:Nt,depthWrite:!1}));C.rotation.x=Math.PI/2,e.add(C);const b=So("rgba(255,255,255,0.92)","rgba(125,232,246,0.42)"),S=new Ue({map:b,transparent:!0,opacity:.82,blending:Nt,depthWrite:!1}),P=new oe(S);P.position.set(-2.45,0,0),P.scale.set(1.2,1.2,1),e.add(P);const m=new oe(S);return m.position.set(2.45,0,0),m.scale.set(1.2,1.2,1),e.add(m),{group:e,lines:M,equatorialRing:r,equatorialHalo:C,polarLeft:P,polarRight:m}}const It={performance:{maxDpr:1,maxPixels:105e4,useBloom:!1,bloomScale:.25},balanced:{maxDpr:1.15,maxPixels:145e4,useBloom:!0,bloomScale:.3},high:{maxDpr:1.35,maxPixels:2e6,useBloom:!0,bloomScale:.38},ultra:{maxDpr:1.75,maxPixels:32e5,useBloom:!0,bloomScale:.5}},vt={qrsEnd:.11,ivcEnd:.16,ejectEnd:.44,ivrEnd:.56},Wt=(e,t,o)=>e<t?t:e>o?o:e,Oo=Oe.memo(({mode:e,frameRef:t,quality:o="high",unfoldHelix:n,emphasizeFibers:v,onUserInteract:a,renderStepRef:l})=>{const y=lt.useRef(null),[i,d]=lt.useState(!1),f=lt.useRef(e),M=lt.useRef(n),r=lt.useRef(v),C=lt.useRef(o),b=lt.useRef(null),S=lt.useRef(a),P=lt.useRef(l);return P.current=l,f.current=e,M.current=n,r.current=v,C.current=o,S.current=a,lt.useEffect(()=>{b.current?.(o)},[o]),lt.useEffect(()=>{const m=y.current;if(!m)return;d(!1);const V=Xe();let g;try{g=new He({antialias:!1,powerPreference:"default",alpha:!1})}catch{d(!0);return}g.outputColorSpace=Pe,g.toneMapping=Ie,g.toneMappingExposure=1.1,g.setClearColor(132106,1);let R=Math.max(1,m.clientWidth),h=Math.max(1,m.clientHeight);g.setSize(R,h),g.domElement.style.display="block",g.domElement.style.width="100%",g.domElement.style.height="100%",g.domElement.style.touchAction="none",m.innerHTML="",m.appendChild(g.domElement);const z=new We;z.background=new jt(132106);const E=new je(36,R/h,.1,80),N=(O,K,G)=>{const T=Math.max(.45,O/Math.max(1,K));if(G==="torus"){const q=T<1?11.4/Math.max(.56,T*1.08):9.4;return{pos:new x(.35,2.25,q),target:new x(0,.1,0)}}const it=T<.85?7.6/Math.max(.56,T*1.15):6.2;return{pos:new x(.14,.28,it),target:new x(.02,.16,0)}},F=N(R,h,f.current);E.position.copy(F.pos);const p=new qe(E,g.domElement);p.enableDamping=!0,p.dampingFactor=.065,p.enablePan=!1,p.rotateSpeed=.72,p.zoomSpeed=.78,p.minDistance=2.8,p.maxDistance=16,p.autoRotate=!0,p.autoRotateSpeed=.3,p.target.copy(F.target),p.update();let H=null;const L=()=>{p.autoRotate=!1,H&&clearTimeout(H),S.current?.()},A=()=>{H&&clearTimeout(H),H=setTimeout(()=>{p.autoRotate=!0},3500)};p.addEventListener("start",L),p.addEventListener("end",A);const $=()=>{const O=N(R,h,f.current);E.position.copy(O.pos),p.target.copy(O.target),p.autoRotate=!0,p.update()};g.domElement.addEventListener("dblclick",$);const ot=new Ke(g,{strength:.22,radius:.36,threshold:.9,exposure:1.1,enabled:!V}),yt=O=>{const K=It[O]??It.high,G=R,T=h,it=Math.sqrt(K.maxPixels/Math.max(1,G*T)),q=V?1:Math.min(window.devicePixelRatio||1,K.maxDpr,Math.max(1,it));g.setPixelRatio(q),g.setSize(G,T,!1),ot.setBloomParams({enabled:!V&&K.useBloom,exposure:1.1}),ot.setSize(G,T,q)};b.current=yt,yt(C.current);const j=new Ze(14412542,330004,.55);z.add(j);const tt=new pe(15857663,2.4);tt.position.set(-5.5,4,5),z.add(tt);const gt=new pe(14741503,1.8);gt.position.set(5.5,2.5,4.5),z.add(gt);const mt=new Qe(16498468,3.2,6,1.8);mt.position.set(.08,-.35,.35),z.add(mt);const I=new _t;z.add(I);const Vt=wo(V?54:74),dt=yo(),Rt=new st(Vt.geometry,dt);Rt.renderOrder=1,I.add(Rt);const Mt=Mo();I.add(Mt.mesh),I.add(Mt.auraMesh);const c=Po();I.add(c.group);const s=xo(),u=new st(Vt.geometry,s);u.renderOrder=5,I.add(u);const w=go();I.add(w.group);const B=Co();I.add(B.group);let k=null,U=null,W=null,D=null;const rt=()=>{k&&D&&W||(k=$e(),U=new be({vertexColors:!0,transparent:!0,opacity:0,blending:Nt,depthWrite:!1}),W=new ee(k.geometry,U),W.scale.set(.86,.88,.86),W.position.set(0,-.1,.02),W.renderOrder=3,W.visible=!1,I.add(W),D=to(V),D.vesselsGroup.visible=!1,D.septumMesh.visible=!1,D.lvMesh.visible=!1,D.rvMesh.visible=!1,D.purkinjeMat.opacity=0,D.anatomyGroup.scale.set(.86,.88,.86),D.anatomyGroup.position.set(0,-.1,.02),D.anatomyGroup.visible=!1,I.add(D.anatomyGroup))};r.current&&rt();const _=Vo();z.add(_.group),V||g.compile(z,E);const Y=new ResizeObserver(O=>{for(const K of O){const G=Math.max(1,Math.floor(K.contentRect.width)),T=Math.max(1,Math.floor(K.contentRect.height));if(G===R&&T===h)continue;R=G,h=T;const it=It[C.current]??It.high,q=Math.sqrt(it.maxPixels/Math.max(1,G*T)),ct=V?1:Math.min(window.devicePixelRatio||1,it.maxDpr,Math.max(1,q));E.aspect=G/T,E.updateProjectionMatrix(),g.setPixelRatio(ct),g.setSize(G,T,!1),ot.setSize(G,T,ct)}});Y.observe(m);const nt=O=>{O.preventDefault(),d(!0)};g.domElement.addEventListener("webglcontextlost",nt);let Z=0,bt=performance.now(),X=0,J=0,Tt=f.current;const Se=!!P.current,Qt=O=>{const K=Wt((O-bt)/1e3,.001,.05);bt=O;const G=f.current;if(G!==Tt){Tt=G;const ft=N(R,h,G);E.position.copy(ft.pos),p.target.copy(ft.target),p.update()}const T=t.current,it=T?T.nowSec:O*.001,q=T?T.beatPhase:it*1.03%1,ct=T?T.beatPulse:Math.exp(-Math.pow(q/.18,2)),ve=T?T.breathVal:.5+.5*Math.sin(it*.55),Ve=T?Wt(T.stillness,.1,1):.85,Ee=T?Wt(T.hvmbTwistDeg||15,6,26):15,Ne=M.current?1:0;X+=(Ne-X)*(1-Math.exp(-K*4.2));const Ae=r.current?1:0;J+=(Ae-J)*(1-Math.exp(-K*5));let Pt=0;if(q<vt.ivcEnd)Pt=.25*(q/vt.ivcEnd);else if(q<vt.ejectEnd){const ft=(q-vt.ivcEnd)/(vt.ejectEnd-vt.ivcEnd);Pt=.25+.75*Math.sin(ft*Math.PI*.68)}else q<vt.ivrEnd?Pt=(1-(q-vt.ejectEnd)/(vt.ivrEnd-vt.ejectEnd))*.84:Pt=.03*Math.sin(q*Math.PI*2);const kt=Ee*Math.PI/180*Pt;bo(Mt,X,kt,Pt,q,ct,it);const at=Wt(1-X*1.45,0,1);u.visible=at>.02,Rt.visible=at>.02,w.group.visible=at>.02,c.group.visible=at>.02,B.group.visible=at>.02,at>.02&&(s.uniforms.uPulse.value=ct,s.uniforms.uOpacity.value=at,s.uniforms.uNetTwistRad.value=kt,s.uniforms.uSystolicEnv.value=Pt,dt.uniforms.uPulse.value=ct,dt.uniforms.uOpacity.value=at,dt.uniforms.uNetTwistRad.value=kt,dt.uniforms.uSystolicEnv.value=Pt,w.lipMats.forEach(ft=>{ft.uniforms.uOpacity.value=at}),zo(c,q,ct,at),B.material.uniforms.uOpacity.value=.95*at,B.material.uniforms.uPulse.value=ct),r.current&&rt();const Ot=J*at;W&&D&&k&&U&&(W.visible=Ot>.02,D.anatomyGroup.visible=Ot>.02,Ot>.02&&(eo(k,kt,Pt),oo(D.purkinjeLines,D.purkinjeOrder,q,vt.qrsEnd),U.opacity=.58*Ot,D.purkinjeMat.opacity=(.65+ct*.35)*Ot));const Re=Math.max(.45,R/Math.max(1,h)),Te=1-X*(Re<.85?.32:.14),De=(G==="torus"?.72:1.06)*Te,_e=1+(ve-.5)*.024;I.scale.setScalar(De*_e),I.position.y=G==="torus"?-.1:.02,mt.intensity=2.6+ct*2.4;const me=G==="torus";if(_.group.visible=me,me){_.lines.rotation.y=it*.14;const ft=.96+ve*.07;_.equatorialRing.scale.setScalar(ft),_.equatorialHalo.scale.setScalar(ft),_.lines.material.opacity=.14+Ve*.14;const Ut=1.15+ct*.3;_.polarLeft.scale.set(Ut,Ut,1),_.polarRight.scale.set(Ut,Ut,1)}const de=p.autoRotate;p.autoRotate=de&&!Je(),p.update(),p.autoRotate=de,ot.render(z,E)};P.current&&(P.current.current=Qt);const ue=O=>{Z=requestAnimationFrame(ue),Qt(O)};return Se||(Z=requestAnimationFrame(ue)),()=>{b.current=null,P.current&&P.current.current===Qt&&(P.current.current=null),Z&&cancelAnimationFrame(Z),H&&clearTimeout(H),Y.disconnect(),p.removeEventListener("start",L),p.removeEventListener("end",A),g.domElement.removeEventListener("dblclick",$),g.domElement.removeEventListener("webglcontextlost",nt),p.dispose(),ot.dispose(),z.traverse(O=>{if(O instanceof st||O instanceof ee||O instanceof Ye){O.geometry?.dispose();const K=O.material;Array.isArray(K)?K.forEach(G=>G.dispose()):K?.dispose()}else O instanceof oe&&(O.material.map?.dispose(),O.material.dispose())}),g.dispose(),g.domElement.parentNode===m&&m.removeChild(g.domElement)}},[]),i?null:Be.jsx("div",{ref:y,className:"absolute inset-0 z-10 w-full h-full cursor-grab active:cursor-grabbing","aria-label":"Interactive 3D Smoked Obsidian-Crystal & Molten-Gold Buckberg Helical Heart"})});export{Oo as AlienGlassHeart3D,Oo as default};
