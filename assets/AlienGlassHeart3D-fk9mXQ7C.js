import{R as Ee,r as zt,j as Ne}from"./vendor-react-CF_Gg6lI.js";import{B as Bt,d as q,V as P,v as Re,u as fe,C as Tt,a as $,K as Et,U as _e,X as Yt,A as At,G as Dt,j as kt,g as It,Q as he,Y as Oe,l as Qt,b as Jt,L as we,Z as Te,_ as Kt,h as Be,D as De,z as Fe,r as ye,W as Le,s as Ge,x as He,y as Ue,$ as ke,a0 as Ie,a1 as We,a2 as je,a3 as qe,n as Ze,a4 as Xe,H as Ye,w as le,a5 as Qe,e as Je}from"./vendor-three-DrNEAJRy.js";import{d as Ke}from"./ThreeStage-Vnw_r305.js";import{d as $e,e as to,f as eo,g as oo}from"./hvmbAnatomy-Cc9TUVU3.js";import"./useVisibilityPause-BwJX9QuI.js";import"./vendor-icons-usldl5RL.js";function X(t,e,o){const n=Math.max(o-Math.abs(t-e),0)/o;return Math.min(t,e)-n*n*o*.25}function ue(t,e,o){return-X(-t,-e,o)}function Wt(t,e,o,n,c,a,i,w){const s=n-t,v=c-e,p=a-o,g=s*s+v*v+p*p,r=i-w;return{ax:t,ay:e,az:o,bax:s,bay:v,baz:p,l2:g,il2:1/g,r1:i,r2:w,rr:r,a2:g-r*r}}function Gt(t,e,o,n){const c=t-n.ax,a=e-n.ay,i=o-n.az,w=c*n.bax+a*n.bay+i*n.baz,s=w-n.l2,v=c*n.l2-n.bax*w,p=a*n.l2-n.bay*w,g=i*n.l2-n.baz*w,r=v*v+p*p+g*g,b=w*w*n.l2,u=s*s*n.l2,h=Math.sign(n.rr)*n.rr*n.rr*r;return Math.sign(s)*n.a2*u>h?Math.sqrt(r+u)*n.il2-n.r2:Math.sign(w)*n.a2*b<h?Math.sqrt(r+b)*n.il2-n.r1:(Math.sqrt(r*n.a2*n.il2)+w*n.rr)*n.il2-n.r1}function qt(t,e,o,n,c,a,i,w,s){const v=t-n,p=e-c,g=o-a,r=1/i,b=1/w,u=1/s,h=v*r,C=p*b,y=g*u,V=Math.sqrt(h*h+C*C+y*y);if(V<1e-6)return-Math.min(i,w,s);const O=h*r,E=C*b,z=y*u,A=Math.sqrt(O*O+E*E+z*z);return V*(V-1)/A}function gt(t){const e=[];for(let o=0;o<t.length-1;o++){const n=t[o],c=t[o+1];e.push(Wt(n[0],n[1],n[2],c[0],c[1],c[2],n[3],c[3]))}return e}function yt(t,e,o,n,c=.035){let a=Gt(t,e,o,n[0]);for(let i=1;i<n.length;i++)a=X(a,Gt(t,e,o,n[i]),c);return a}const ge=[[-.08,.36,-.02,.235],[-.22,.9,-.02,.225],[-.06,1.42,-.04,.22],[.2,1.56,-.08,.215],[.5,1.32,-.18,.198],[.52,.72,-.36,.185],[.38,.05,-.46,.175]],vt=[[[-.08,1.44,-.03,.112],[-.18,1.72,-.02,.1],[-.27,2,-.02,.096]],[[.14,1.54,-.06,.095],[.15,1.82,-.06,.086],[.16,2.08,-.06,.084]],[[.36,1.44,-.12,.104],[.46,1.72,-.13,.092],[.55,1.98,-.14,.088]]],$t=[[-.26,.16,.42,.265],[-.06,.56,.46,.228],[.22,.88,.4,.202],[.56,.99,.26,.184],[.92,.98,.14,.168]],te=[[-.64,.56,-.08,.225],[-.68,1.22,-.08,.205],[-.72,1.84,-.08,.212]],ee=[[-.6,1.38,-.04,.122],[-.38,1.64,.06,.104]],oe=[[.68,.58,0,.105],[1.04,.6,.02,.086]],ne=[[.66,.38,-.04,.098],[1.01,.34,-.02,.08]];function Ct(t,e,o=!1){const n=e[0]-t[0],c=e[1]-t[1],a=e[2]-t[2],i=Math.hypot(n,c,a)||1;return{ox:e[0],oy:e[1],oz:e[2],dx:n/i,dy:c/i,dz:a/i,outerR:e[3],isAorta:o}}const ae=[Ct(te[1],te[2],!1),Ct(ee[0],ee[1],!1),Ct(vt[0][1],vt[0][2],!0),Ct(vt[1][1],vt[1][2],!0),Ct(vt[2][1],vt[2][2],!0),Ct($t[3],$t[4],!1),Ct(oe[0],oe[1],!1),Ct(ne[0],ne[1],!1)],no=Wt(-.04,.22,0,.19,-1.34,.08,.8,.34),ao=Wt(-.44,.14,.14,.04,-1.04,.22,.56,.34),so=Wt(-.32,.12,.32,-.2,.42,.42,.42,.26),ro=gt(ge),io=gt(vt[0]),co=gt(vt[1]),lo=gt(vt[2]),uo=gt($t),vo=gt(te),mo=gt(ee),po=gt(oe),fo=gt(ne);function mt(t,e,o){const n=Gt(t,e,o,no),c=qt(t,e,o,.24,-.4,0,.72,.94,.64);let a=X(n,c,.44);const i=Gt(t,e,o,ao),w=Gt(t,e,o,so);a=X(a,i,.28),a=X(a,w,.18),a=ue(a,-(o+.78),.22);const s=qt(t,e,o,-.74,.3,-.04,.42,.48,.36);let v=X(a,s,.11);if(e>-.25){const p=qt(t,e,o,.54,.54,.02,.31,.29,.29),g=yt(t,e,o,po,.025),r=yt(t,e,o,fo,.025),b=X(p,X(g,r,.04),.055);v=X(v,b,.09);const u=yt(t,e,o,vo,.04),h=yt(t,e,o,mo,.03),C=X(u,h,.055);v=X(v,C,.11);const y=yt(t,e,o,ro,.04),V=yt(t,e,o,io,.025),O=yt(t,e,o,co,.025),E=yt(t,e,o,lo,.025);let z=X(y,V,.06);z=X(z,O,.06),z=X(z,E,.06),v=X(v,z,.09);const A=yt(t,e,o,uo,.035);if(v=X(v,A,.075),e>.15)for(let f=0;f<ae.length;f++){const S=ae[f],B=t-S.ox,N=e-S.oy,H=o-S.oz,R=B*S.dx+N*S.dy+H*S.dz;if(R<=-.08||R>=S.outerR+.06)continue;const x=B-S.dx*R,Y=N-S.dy*R,dt=H-S.dz*R;Math.hypot(x,Y,dt)<S.outerR+.055&&(v=ue(v,R,.02))}}return v}function xe(t,e,o,n){const a=mt(t+.004,e,o)-mt(t-.004,e,o),i=mt(t,e+.004,o)-mt(t,e-.004,o),w=mt(t,e,o+.004)-mt(t,e,o-.004),s=Math.hypot(a,i,w)||1;return n.set(a/s,i/s,w/s)}function ho(t,e=.006,o=7){const n=new P,c=t.clone();for(let a=0;a<o;a++){const i=mt(c.x,c.y,c.z)-e;if(Math.abs(i)<8e-4)break;xe(c.x,c.y,c.z,n),c.addScaledVector(n,-i*.85)}return c}const ve=new Map;function wo(t=72){const e=ve.get(t);if(e){const m=new Float32Array(e.restPositions),l=new Float32Array(e.restNormals),d=new Bt;return d.setAttribute("position",new q(m,3)),d.setAttribute("normal",new q(l,3)),d.setIndex(new q(new Uint32Array(e.indices),1)),d.computeBoundingSphere(),{geometry:d,restPositions:e.restPositions,restNormals:e.restNormals,vertexCount:m.length/3}}const o=-1.26,n=1.24,c=-1.72,a=2.24,i=-.96,w=.96,s=t,v=Math.round(t*((a-c)/(n-o))),p=Math.round(t*((w-i)/(n-o))),g=(n-o)/(s-1),r=(a-c)/(v-1),b=(w-i)/(p-1),u=s,h=s*v,C=new Float32Array(s*v*p),y=4,V=Math.hypot(y*g,y*r,y*b)*.65;for(let m=0;m<p;m+=y){const l=Math.min(p,m+y),d=i+(m+l-1)*.5*b;for(let M=0;M<v;M+=y){const D=Math.min(v,M+y),F=c+(M+D-1)*.5*r;for(let T=0;T<s;T+=y){const I=Math.min(s,T+y),et=o+(T+I-1)*.5*g,at=mt(et,F,d);if(Math.abs(at)>V){const G=at>0?1:-1;for(let J=m;J<l;J++){const K=J*h;for(let Z=M;Z<D;Z++){const ht=K+Z*u;for(let ot=T;ot<I;ot++)C[ht+ot]=G}}}else for(let G=m;G<l;G++){const J=i+G*b,K=G*h;for(let Z=M;Z<D;Z++){const ht=c+Z*r,ot=K+Z*u;for(let _=T;_<I;_++)C[ot+_]=mt(o+_*g,ht,J)}}}}}const O=[[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]],E=[[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]],z=new Int32Array((s-1)*(v-1)*(p-1));z.fill(-1);const A=s-1,f=(s-1)*(v-1),S=[],B=new Float32Array(8);for(let m=0;m<p-1;m++)for(let l=0;l<v-1;l++)for(let d=0;d<s-1;d++){let M=0;for(let G=0;G<8;G++){const J=O[G],K=C[(m+J[2])*h+(l+J[1])*u+(d+J[0])];B[G]=K,K<0&&(M|=1<<G)}if(M===0||M===255)continue;let D=0,F=0,T=0,I=0;for(let G=0;G<12;G++){const J=E[G][0],K=E[G][1],Z=B[J],ht=B[K];if(Z<0==ht<0)continue;const ot=Z/(Z-ht),_=O[J],j=O[K];D+=_[0]+(j[0]-_[0])*ot,F+=_[1]+(j[1]-_[1])*ot,T+=_[2]+(j[2]-_[2])*ot,I++}if(I===0)continue;const et=1/I,at=S.length/3;z[m*f+l*A+d]=at,S.push(o+(d+D*et)*g,c+(l+F*et)*r,i+(m+T*et)*b)}const N=[],H=(m,l,d,M,D)=>{m<0||l<0||d<0||M<0||(D?N.push(m,M,d,m,d,l):N.push(m,l,d,m,d,M))};for(let m=1;m<p-1;m++)for(let l=1;l<v-1;l++)for(let d=1;d<s-1;d++){const M=C[m*h+l*u+d]<0;M!==C[m*h+l*u+(d+1)]<0&&H(z[(m-1)*f+(l-1)*A+d],z[(m-1)*f+l*A+d],z[m*f+l*A+d],z[m*f+(l-1)*A+d],!M),M!==C[m*h+(l+1)*u+d]<0&&H(z[(m-1)*f+l*A+(d-1)],z[m*f+l*A+(d-1)],z[m*f+l*A+d],z[(m-1)*f+l*A+d],!M),M!==C[(m+1)*h+l*u+d]<0&&H(z[m*f+(l-1)*A+(d-1)],z[m*f+(l-1)*A+d],z[m*f+l*A+d],z[m*f+l*A+(d-1)],!M)}const R=S.length/3,x=new Float32Array(S),Y=new Float32Array(x.length),dt=new Uint16Array(R),pt=m=>{Y.fill(0),dt.fill(0);for(let l=0;l<N.length;l+=3){const d=N[l],M=N[l+1],D=N[l+2],F=(T,I)=>{const et=T*3,at=I*3;Y[et]+=x[at],Y[et+1]+=x[at+1],Y[et+2]+=x[at+2],dt[T]++};F(d,M),F(M,d),F(M,D),F(D,M),F(D,d),F(d,D)}for(let l=0;l<R;l++){const d=dt[l];if(d===0)continue;const M=l*3;x[M]+=(Y[M]/d-x[M])*m,x[M+1]+=(Y[M+1]/d-x[M+1])*m,x[M+2]+=(Y[M+2]/d-x[M+2])*m}};for(let m=0;m<6;m++)pt(.5),pt(-.53);const U=new Float32Array(R*3),Q=new P;for(let m=0;m<R;m++){const l=m*3;let d=x[l],M=x[l+1],D=x[l+2];const F=mt(d,M,D);xe(d,M,D,Q);const T=Math.max(-.04,Math.min(.04,F));d-=Q.x*T,M-=Q.y*T,D-=Q.z*T,x[l]=d,x[l+1]=M,x[l+2]=D,U[l]=Q.x,U[l+1]=Q.y,U[l+2]=Q.z}const k=new P,it=new P,ct=new P;for(let m=0;m<N.length;m+=3){const l=N[m]*3,d=N[m+1]*3,M=N[m+2]*3;if(k.set(x[d]-x[l],x[d+1]-x[l+1],x[d+2]-x[l+2]),it.set(x[M]-x[l],x[M+1]-x[l+1],x[M+2]-x[l+2]),ct.crossVectors(k,it),ct.x*(U[l]+U[d]+U[M])+ct.y*(U[l+1]+U[d+1]+U[M+1])+ct.z*(U[l+2]+U[d+2]+U[M+2])<0){const F=N[m+1];N[m+1]=N[m+2],N[m+2]=F}}const xt=new Float32Array(x),Mt=new Float32Array(U),Nt=new Uint32Array(N);ve.set(t,{restPositions:xt,restNormals:Mt,indices:Nt});const ft=new Bt;return ft.setAttribute("position",new q(x,3)),ft.setAttribute("normal",new q(U,3)),ft.setIndex(new q(new Uint32Array(Nt),1)),ft.computeBoundingSphere(),{geometry:ft,restPositions:xt,restNormals:Mt,vertexCount:R}}const me=new P,Vt=new P,de=new P,lt=new P,Ht=new P,st=new P,St=new P,Zt=new P,pe=new he;function yo(t){const e=new Re(t);e.compileEquirectangularShader();const o=new fe;o.background=new Tt(66052);const n=(a,i,w,s,v)=>{const p=new $(new Be(a,i),new It({color:new Tt(w).multiplyScalar(s),side:De}));p.position.set(v[0],v[1],v[2]),p.lookAt(0,0,0),o.add(p)};n(1.6,12,16054527,7.5,[-7.5,1,3]),n(1.5,11,15266559,6.8,[7.5,.8,3]),n(9,1.2,16777215,7,[0,8.2,2]),n(4,2.5,16096779,1.6,[.2,-7.2,2.2]);const c=e.fromScene(o,.025);return o.traverse(a=>{a instanceof $&&(a.geometry.dispose(),a.material.dispose())}),e.dispose(),c}function go(){return new Et({uniforms:{uPulse:{value:.45},uOpacity:{value:1}},vertexShader:`
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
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
    `,transparent:!0,depthWrite:!1,side:Yt})}function xo(){return new Et({uniforms:{uPulse:{value:.45},uOpacity:{value:1}},vertexShader:`
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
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
    `,transparent:!0,depthWrite:!1,side:_e})}function Mo(){const t=new Dt,e=s=>new Et({uniforms:{uOpacity:{value:1},uGoldTint:{value:s}},vertexShader:`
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
      `,transparent:!0,depthWrite:!1}),o=e(0),n=e(.75),c=new It({color:132104,transparent:!0,opacity:.94,depthWrite:!1}),a=new P(0,0,1),i=new P,w=new he;for(const s of ae){i.set(s.dx,s.dy,s.dz).normalize(),w.setFromUnitVectors(a,i);const v=new Dt;v.position.set(s.ox,s.oy,s.oz),v.quaternion.copy(w);const p=new $(new Oe(s.outerR*.85,32),c);p.position.z=-.008,p.renderOrder=5,v.add(p);const g=Math.max(.008,s.outerR*.068),r=new $(new Qt(s.outerR*.92,g,14,36),s.isAorta?n:o);r.position.z=-.002,r.renderOrder=6,v.add(r),t.add(v)}return{group:t,lipMats:[o,n]}}function Po(t,e,o){const n=t.geometry.getAttribute("position"),c=n.array,a=t.restPositions,i=t.vertexCount,w=.08,s=.02;for(let v=0;v<i;v++){const p=v*3,g=a[p],r=a[p+1],b=a[p+2],u=Math.max(.04,Math.min(1,(.95-r)/.72)),h=Math.max(0,Math.min(1,(.48-r)/2.02)),C=e*(h-.24)*u,y=Math.cos(C),V=Math.sin(C),O=g-w,E=b-s,z=O*y-E*V,A=O*V+E*y,S=1-o*.044*Math.sin(h*Math.PI*.88)*u,B=o*(1-h)*.068*u;c[p]=w+z*S,c[p+1]=r-B,c[p+2]=s+A*S}n.needsUpdate=!0}const Lt=[[-.08,.36,-.04],[-.36,.08,.16],[-.5,-.18,.14],[-.14,-.34,-.26],[.44,-.08,-.08],[.5,.02,.24],[.06,-.26,.42],[-.44,-.6,.3],[-.34,-.92,.16],[-.04,-1.04,.18],[.34,-1.14,.2],[.24,-1.36,.16],[-.02,-1.26,.22],[.14,-1.13,.26],[.24,-1.23,.28],[.38,-1,.2],[.52,-.7,.24],[.24,-.44,-.18],[-.12,-.04,-.1],[-.08,.42,-.04]],Ot=240,ut=20;function Xt(t,e,o,n,c){const a=Math.max(0,Math.min(1,t)),i=Lt.length-1,w=a*i,s=Math.min(i-1,Math.floor(w)),v=Math.max(0,s-1),p=Math.min(i,s+1),g=Math.min(i,s+2),r=w-s,b=r*r,u=b*r,h=Lt[v],C=Lt[s],y=Lt[p],V=Lt[g],O=.5*(2*C[0]+(-h[0]+y[0])*r+(2*h[0]-5*C[0]+4*y[0]-V[0])*b+(-h[0]+3*C[0]-3*y[0]+V[0])*u),E=.5*(2*C[1]+(-h[1]+y[1])*r+(2*h[1]-5*C[1]+4*y[1]-V[1])*b+(-h[1]+3*C[1]-3*y[1]+V[1])*u),z=.5*(2*C[2]+(-h[2]+y[2])*r+(2*h[2]-5*C[2]+4*y[2]-V[2])*b+(-h[2]+3*C[2]-3*y[2]+V[2])*u),A=.08,f=.02,S=Math.max(0,Math.min(1,(.48-E)/2.02)),B=o*(S-.24),N=Math.cos(B),H=Math.sin(B),R=O-A,x=z-f,Y=R*N-x*H,dt=R*H+x*N,pt=1-n*.068*Math.sin(S*Math.PI*.85),U=n*(1-S)*.07;let Q=A+Y*pt,k=E-U,it=f+dt*pt;if(e>1e-4){const ct=(a-.5)*4.6,xt=Math.sin(a*Math.PI*2)*.24-.1,Mt=Math.cos(a*Math.PI*3)*.16;Q=Q*(1-e)+ct*e,k=k*(1-e)+xt*e,it=it*(1-e)+Mt*e}c.set(Q,k,it)}function bo(){const t=(Ot+1)*ut,e=new Float32Array(t*3),o=new Float32Array(t*3),n=new Float32Array(t*2),c=[];for(let g=0;g<=Ot;g++){const r=g/Ot;for(let b=0;b<ut;b++){const u=(g*ut+b)*2;n[u]=r,n[u+1]=b/(ut-1)}if(g<Ot){const b=g*ut,u=(g+1)*ut;for(let h=0;h<ut-1;h++)c.push(b+h,u+h,b+h+1,b+h+1,u+h,u+h+1)}}const a=new Bt;a.setAttribute("position",new q(e,3)),a.setAttribute("normal",new q(o,3)),a.setAttribute("uv",new q(n,2)),a.setIndex(c);const i=new Bt;i.setAttribute("position",new q(new Float32Array(t*3),3)),i.setAttribute("normal",new q(new Float32Array(t*3),3)),i.setAttribute("uv",new q(new Float32Array(n),2)),i.setIndex(c);const w=new Et({uniforms:{uBeatPhase:{value:.28},uPulse:{value:.45},uTime:{value:0},uExplode:{value:0}},vertexShader:`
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
    `,transparent:!0,depthWrite:!0,side:Yt}),s=new Et({uniforms:{uPulse:{value:.45},uExplode:{value:0}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1,blending:At,side:Yt}),v=new $(a,w);v.renderOrder=2;const p=new $(i,s);return p.renderOrder=3,{mesh:v,auraMesh:p,geometry:a,auraGeometry:i,material:w,auraMaterial:s}}function Co(t,e,o,n,c,a,i){const w=t.geometry.getAttribute("position"),s=t.geometry.getAttribute("normal"),v=w.array,p=s.array,g=t.auraGeometry.getAttribute("position"),r=t.auraGeometry.getAttribute("normal"),b=g.array,u=r.array;for(let h=0;h<=Ot;h++){const C=h/Ot;if(Xt(Math.max(0,C-.004),e,o,n,me),Xt(C,e,o,n,Vt),Xt(Math.min(1,C+.004),e,o,n,de),lt.subVectors(de,me).normalize(),h===0)st.set(0,1,0),Math.abs(lt.dot(st))>.92&&st.set(1,0,0),St.crossVectors(lt,st).normalize(),st.crossVectors(St,lt).normalize(),Ht.copy(lt);else{Zt.crossVectors(Ht,lt);const A=Zt.length();if(A>1e-5){const f=Math.max(-1,Math.min(1,Ht.dot(lt)));pe.setFromAxisAngle(Zt.divideScalar(A),Math.acos(f)),st.applyQuaternion(pe).normalize()}St.crossVectors(lt,st).normalize(),st.crossVectors(St,lt).normalize(),Ht.copy(lt)}const y=1-.44*Math.exp(-Math.pow((C-.66)/.08,2)),V=.8+.2*Math.sin(C*Math.PI),O=.088*y*V*(1+n*.05),E=O*1.38,z=h*ut;for(let A=0;A<ut;A++){const f=A/(ut-1)*Math.PI*2,S=Math.cos(f),B=Math.sin(f),N=St.x*S+st.x*B,H=St.y*S+st.y*B,R=St.z*S+st.z*B,x=(z+A)*3;v[x]=Vt.x+N*O,v[x+1]=Vt.y+H*O,v[x+2]=Vt.z+R*O,p[x]=N,p[x+1]=H,p[x+2]=R,b[x]=Vt.x+N*E,b[x+1]=Vt.y+H*E,b[x+2]=Vt.z+R*E,u[x]=N,u[x+1]=H,u[x+2]=R}}w.needsUpdate=!0,s.needsUpdate=!0,t.geometry.computeBoundingSphere(),g.needsUpdate=!0,r.needsUpdate=!0,t.auraGeometry.computeBoundingSphere(),t.material.uniforms.uBeatPhase.value=c,t.material.uniforms.uPulse.value=a,t.material.uniforms.uTime.value=i,t.material.uniforms.uExplode.value=e,t.auraMaterial.uniforms.uPulse.value=a,t.auraMaterial.uniforms.uExplode.value=e}function se(t,e,o,n){const c=t.computeFrenetFrames(e,!1),a=(e+1)*(o+1),i=new Float32Array(a*3),w=new Float32Array(a*3),s=new Float32Array(a*2),v=[],p=new P;for(let r=0;r<=e;r++){const b=r/e;t.getPointAt(b,p);const u=c.normals[r],h=c.binormals[r],C=n(b);for(let y=0;y<=o;y++){const V=y/o,O=V*Math.PI*2,E=Math.cos(O),z=Math.sin(O),A=E*u.x+z*h.x,f=E*u.y+z*h.y,S=E*u.z+z*h.z,B=(r*(o+1)+y)*3;i[B]=p.x+C*A,i[B+1]=p.y+C*f,i[B+2]=p.z+C*S,w[B]=A,w[B+1]=f,w[B+2]=S;const N=(r*(o+1)+y)*2;s[N]=b,s[N+1]=V}if(r<e)for(let y=0;y<o;y++){const V=r*(o+1)+y,O=(r+1)*(o+1)+y,E=(r+1)*(o+1)+(y+1),z=r*(o+1)+(y+1);v.push(V,O,z,O,E,z)}}const g=new Bt;return g.setAttribute("position",new q(i,3)),g.setAttribute("normal",new q(w,3)),g.setAttribute("uv",new q(s,2)),g.setIndex(v),g}function zo(){const t=new Dt,e=new Et({uniforms:{uWaveFront:{value:.35},uPulse:{value:.45},uOpacity:{value:1}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1,blending:At}),o=new kt(ge.slice(0,6).map(a=>new P(a[0],a[1],a[2]))),n=se(o,48,20,a=>.172-a*.028),c=new $(n,e);return c.renderOrder=2,t.add(c),vt.forEach((a,i)=>{const w=new P(a[0][0],a[0][1],a[0][2]),s=new P(a[1][0],a[1][1],a[1][2]),v=new P(a[2][0],a[2][1],a[2][2]).lerp(s,.28),p=new kt([w,s,v]),g=i===0?.072:i===1?.062:.068,r=se(p,18,14,u=>g*(1-u*.35)),b=new $(r,e);b.renderOrder=2,t.add(b)}),{group:t,material:e}}function Vo(t,e,o,n){t.material.uniforms.uWaveFront.value=(e-.08+1)%1*1.35-.15,t.material.uniforms.uPulse.value=o,t.material.uniforms.uOpacity.value=n}function So(){const t=new Dt,e=new Et({uniforms:{uOpacity:{value:.96},uPulse:{value:.45}},vertexShader:`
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
    `,transparent:!0,depthWrite:!0}),o=[[[new P(.3,.44,.36),new P(.42,.16,.62),new P(.36,-.18,.68),new P(.26,-.52,.64),new P(.2,-.84,.5),new P(.24,-1.1,.36)],.02,.0028],[[new P(.42,.14,.62),new P(.62,-.04,.5),new P(.76,-.3,.3),new P(.78,-.56,.16)],.014,.0024],[[new P(.36,-.18,.68),new P(.14,-.28,.72),new P(-.08,-.44,.66)],.011,.002],[[new P(.26,-.52,.64),new P(.44,-.68,.52),new P(.5,-.9,.34)],.01,.0018],[[new P(.25,-.56,.62),new P(.06,-.7,.62),new P(-.08,-.82,.52)],.009,.0016],[[new P(-.34,.36,.34),new P(-.56,.08,.52),new P(-.68,-.24,.38),new P(-.6,-.58,.26)],.016,.0026],[[new P(-.56,.08,.52),new P(-.34,-.12,.62),new P(-.16,-.3,.64)],.01,.0018]];for(const[n,c,a]of o){const i=new kt(n),w=[];for(let g=0;g<=16;g++)w.push(ho(i.getPoint(g/16),.006,7));const s=new kt(w),v=se(s,28,8,g=>{const r=Math.min(1,g*7.5);return(c+(a-c)*Math.pow(g,.65))*(.35+.65*r)}),p=new $(v,e);p.renderOrder=7,t.add(p)}return{group:t,material:e}}function Ao(t,e){const n=document.createElement("canvas");n.width=128,n.height=128;const c=n.getContext("2d");if(c){const i=c.createRadialGradient(64,64,1,64,64,64);i.addColorStop(0,t),i.addColorStop(.28,e),i.addColorStop(1,"rgba(0,0,0,0)"),c.fillStyle=i,c.fillRect(0,0,128,128)}const a=new Fe(n);return a.colorSpace=ye,a}function Eo(){const t=new Dt,e=128,o=48,n=2.55,c=1.52,a=[],i=[],w=new Tt(5038292),s=new Tt(15268095),v=new Tt(16703636);for(let V=0;V<e;V++){const O=V/e*Math.PI*2,E=c*(.78+V*37%100/280),z=V%4===0||V%7===0?v:V%3===1?s:w;for(let A=0;A<o;A++){const f=A/o*Math.PI*2,S=(A+1)/o*Math.PI*2,B=O+f*1.5,N=O+S*1.5,H=n+E*Math.cos(f),R=n+E*Math.cos(S);a.push(H*Math.cos(B),E*Math.sin(f)*.88,H*Math.sin(B),R*Math.cos(N),E*Math.sin(S)*.88,R*Math.sin(N)),i.push(z.r,z.g,z.b,z.r,z.g,z.b)}}const p=new Bt;p.setAttribute("position",new q(new Float32Array(a),3)),p.setAttribute("color",new q(new Float32Array(i),3));const g=new Jt(p,new we({vertexColors:!0,transparent:!0,opacity:.22,blending:At,depthWrite:!1}));t.add(g);const r=new $(new Qt(4.35,.02,12,128),new It({color:6333946,transparent:!0,opacity:.88,blending:At,depthWrite:!1}));r.rotation.x=Math.PI/2,t.add(r);const b=new $(new Qt(4.35,.08,12,128),new It({color:3900150,transparent:!0,opacity:.22,blending:At,depthWrite:!1}));b.rotation.x=Math.PI/2,t.add(b);const u=Ao("rgba(255,255,255,0.92)","rgba(125,232,246,0.42)"),h=new Te({map:u,transparent:!0,opacity:.82,blending:At,depthWrite:!1}),C=new Kt(h);C.position.set(-2.45,0,0),C.scale.set(1.2,1.2,1),t.add(C);const y=new Kt(h);return y.position.set(2.45,0,0),y.scale.set(1.2,1.2,1),t.add(y),{group:t,lines:g,equatorialRing:r,equatorialHalo:b,polarLeft:C,polarRight:y}}const rt={qrsEnd:.11,ivcEnd:.16,ejectEnd:.44,ivrEnd:.56},Ut=(t,e,o)=>t<e?e:t>o?o:t,Do=Ee.memo(({mode:t,frameRef:e,unfoldHelix:o,emphasizeFibers:n,onUserInteract:c})=>{const a=zt.useRef(null),[i,w]=zt.useState(!1),s=zt.useRef(t),v=zt.useRef(o),p=zt.useRef(n),g=zt.useRef(c);return s.current=t,v.current=o,p.current=n,g.current=c,zt.useEffect(()=>{const r=a.current;if(!r)return;w(!1);const b=Ke();let u;try{u=new Le({antialias:!b,powerPreference:"high-performance",alpha:!1})}catch{w(!0);return}const h=b?1:Math.min(window.devicePixelRatio||1,2);u.outputColorSpace=ye,u.toneMapping=Ge,u.toneMappingExposure=1.1,u.setPixelRatio(h),u.setClearColor(132106,1);const C=Math.max(1,r.clientWidth),y=Math.max(1,r.clientHeight);u.setSize(C,y),u.domElement.style.display="block",u.domElement.style.width="100%",u.domElement.style.height="100%",u.domElement.style.touchAction="none",r.innerHTML="",r.appendChild(u.domElement);const V=new fe;V.background=new Tt(132106);const O=yo(u);V.environment=O.texture;const E=new He(36,C/y,.1,80),z=(_,j,W)=>{const L=Math.max(.45,_/Math.max(1,j));if(W==="torus"){const tt=L<1?11.4/Math.max(.56,L*1.08):9.4;return{pos:new P(.35,2.25,tt),target:new P(0,.1,0)}}const Rt=L<.85?7.6/Math.max(.56,L*1.15):6.2;return{pos:new P(.14,.28,Rt),target:new P(.02,.16,0)}},A=z(C,y,s.current);E.position.copy(A.pos);const f=new Ue(E,u.domElement);f.enableDamping=!0,f.dampingFactor=.065,f.enablePan=!1,f.rotateSpeed=.72,f.zoomSpeed=.78,f.minDistance=2.8,f.maxDistance=16,f.autoRotate=!0,f.autoRotateSpeed=.3,f.target.copy(A.target),f.update();let S=null;const B=()=>{f.autoRotate=!1,S&&clearTimeout(S),g.current?.()},N=()=>{S&&clearTimeout(S),S=setTimeout(()=>{f.autoRotate=!0},3500)};f.addEventListener("start",B),f.addEventListener("end",N);const H=()=>{const _=Math.max(1,r.clientWidth),j=Math.max(1,r.clientHeight),W=z(_,j,s.current);E.position.copy(W.pos),f.target.copy(W.target),f.autoRotate=!0,f.update()};u.domElement.addEventListener("dblclick",H);let R=null,x=null,Y=null;b||(Y=new ke(C*h,y*h,{type:Ie,samples:4}),R=new We(u,Y),R.setPixelRatio(h),R.setSize(C,y),R.addPass(new je(V,E)),x=new qe(new Ze(C,y),.22,.36,.9),R.addPass(x),R.addPass(new Xe));const dt=new Ye(14412542,330004,.55);V.add(dt);const pt=new le(15857663,2.4);pt.position.set(-5.5,4,5),V.add(pt);const U=new le(14741503,1.8);U.position.set(5.5,2.5,4.5),V.add(U);const Q=new Qe(16498468,3.2,6,1.8);Q.position.set(.08,-.35,.35),V.add(Q);const k=new Dt;V.add(k);const it=wo(b?54:74),ct=xo(),xt=new $(it.geometry,ct);xt.renderOrder=1,k.add(xt);const Mt=bo();k.add(Mt.mesh),k.add(Mt.auraMesh);const Nt=zo();k.add(Nt.group);const ft=go(),m=new $(it.geometry,ft);m.renderOrder=5,k.add(m);const l=Mo();k.add(l.group);const d=So();k.add(d.group);const M=$e(),D=new we({vertexColors:!0,transparent:!0,opacity:0,blending:At,depthWrite:!1}),F=new Jt(M.geometry,D);F.scale.set(.86,.88,.86),F.position.set(0,-.1,.02),F.renderOrder=3,F.visible=!1,k.add(F);const T=to(b);T.vesselsGroup.visible=!1,T.septumMesh.visible=!1,T.lvMesh.visible=!1,T.rvMesh.visible=!1,T.purkinjeMat.opacity=0,T.anatomyGroup.scale.set(.86,.88,.86),T.anatomyGroup.position.set(0,-.1,.02),T.anatomyGroup.visible=!1,k.add(T.anatomyGroup);const I=Eo();V.add(I.group);const et=new ResizeObserver(_=>{for(const j of _){const W=Math.max(1,Math.floor(j.contentRect.width)),L=Math.max(1,Math.floor(j.contentRect.height));E.aspect=W/L,E.updateProjectionMatrix(),u.setSize(W,L,!1),R&&x&&(R.setSize(W,L),x.setSize(W,L))}});et.observe(r);const at=_=>{_.preventDefault(),w(!0)};u.domElement.addEventListener("webglcontextlost",at);let G=0,J=performance.now(),K=0,Z=0,ht=s.current;const ot=_=>{G=requestAnimationFrame(ot);const j=Ut((_-J)/1e3,.001,.05);J=_;const W=s.current;if(W!==ht){ht=W;const wt=Math.max(1,r.clientWidth),_t=Math.max(1,r.clientHeight),ce=z(wt,_t,W);E.position.copy(ce.pos),f.target.copy(ce.target),f.update()}const L=e.current,Rt=L?L.nowSec:_*.001,tt=L?L.beatPhase:Rt*1.03%1,Pt=L?L.beatPulse:Math.exp(-Math.pow(tt/.18,2)),re=L?L.breathVal:.5+.5*Math.sin(Rt*.55),Me=L?Ut(L.stillness,.1,1):.85,Pe=L?Ut(L.hvmbTwistDeg||15,6,26):15,be=v.current?1:0;K+=(be-K)*(1-Math.exp(-j*4.2));const Ce=p.current?1:0;Z+=(Ce-Z)*(1-Math.exp(-j*5));let bt=0;if(tt<rt.ivcEnd)bt=.25*(tt/rt.ivcEnd);else if(tt<rt.ejectEnd){const wt=(tt-rt.ivcEnd)/(rt.ejectEnd-rt.ivcEnd);bt=.25+.75*Math.sin(wt*Math.PI*.68)}else tt<rt.ivrEnd?bt=(1-(tt-rt.ejectEnd)/(rt.ivrEnd-rt.ejectEnd))*.84:bt=.03*Math.sin(tt*Math.PI*2);const jt=Pe*Math.PI/180*bt;Co(Mt,K,jt,bt,tt,Pt,Rt);const nt=Ut(1-K*1.45,0,1);m.visible=nt>.02,xt.visible=nt>.02,l.group.visible=nt>.02,Nt.group.visible=nt>.02,d.group.visible=nt>.02,nt>.02&&(Po(it,jt,bt),ft.uniforms.uPulse.value=Pt,ft.uniforms.uOpacity.value=nt,ct.uniforms.uPulse.value=Pt,ct.uniforms.uOpacity.value=nt,l.lipMats.forEach(wt=>{wt.uniforms.uOpacity.value=nt}),Vo(Nt,tt,Pt,nt),d.material.uniforms.uOpacity.value=.95*nt,d.material.uniforms.uPulse.value=Pt);const Ft=Z*nt;F.visible=Ft>.02,T.anatomyGroup.visible=Ft>.02,Ft>.02&&(eo(M,jt,bt),oo(T.purkinjeLines,T.purkinjeOrder,tt,rt.qrsEnd),D.opacity=.58*Ft,T.purkinjeMat.opacity=(.65+Pt*.35)*Ft);const ze=Math.max(.45,r.clientWidth/Math.max(1,r.clientHeight)),Ve=1-K*(ze<.85?.32:.14),Se=(W==="torus"?.72:1.06)*Ve,Ae=1+(re-.5)*.024;k.scale.setScalar(Se*Ae),k.position.y=W==="torus"?-.1:.02,Q.intensity=2.6+Pt*2.4;const ie=W==="torus";if(I.group.visible=ie,ie){I.lines.rotation.y=Rt*.14;const wt=.96+re*.07;I.equatorialRing.scale.setScalar(wt),I.equatorialHalo.scale.setScalar(wt),I.lines.material.opacity=.14+Me*.14;const _t=1.15+Pt*.3;I.polarLeft.scale.set(_t,_t,1),I.polarRight.scale.set(_t,_t,1)}f.update(),R?R.render():u.render(V,E)};return G=requestAnimationFrame(ot),()=>{cancelAnimationFrame(G),S&&clearTimeout(S),et.disconnect(),f.removeEventListener("start",B),f.removeEventListener("end",N),u.domElement.removeEventListener("dblclick",H),u.domElement.removeEventListener("webglcontextlost",at),f.dispose(),O.dispose(),Y?.dispose(),R?.dispose(),V.traverse(_=>{if(_ instanceof $||_ instanceof Jt||_ instanceof Je){_.geometry?.dispose();const j=_.material;Array.isArray(j)?j.forEach(W=>W.dispose()):j?.dispose()}else _ instanceof Kt&&(_.material.map?.dispose(),_.material.dispose())}),u.dispose(),u.domElement.parentNode===r&&r.removeChild(u.domElement)}},[]),i?null:Ne.jsx("div",{ref:a,className:"absolute inset-0 z-10 w-full h-full cursor-grab active:cursor-grabbing","aria-label":"Interactive 3D Smoked Obsidian-Crystal & Molten-Gold Buckberg Helical Heart"})});export{Do as AlienGlassHeart3D,Do as default};
