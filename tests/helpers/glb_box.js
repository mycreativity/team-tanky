// Axis-aligned box of a kit model in its exported pose (turret and gun at rest), node transforms applied, read from the GLB
// without Three.js. Not a test file itself.
import { readGlb } from './glb.js';
const mul=(a,b)=>{const o=new Array(16).fill(0);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];return o};
function local(n){ if(n.matrix) return n.matrix; const [x,y,z,w]=n.rotation??[0,0,0,1],[sx,sy,sz]=n.scale??[1,1,1],[tx,ty,tz]=n.translation??[0,0,0];
 const m=[1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),0, 2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),0, 2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y),0, 0,0,0,1];
 for(let i=0;i<3;i++){m[i]*=sx;m[4+i]*=sy;m[8+i]*=sz} m[12]=tx;m[13]=ty;m[14]=tz;return m}
export function modelBox(name){const {json,bin}=readGlb(name);const out={};
 const buf=bin; const walk=(i,pm)=>{const n=json.nodes[i];const m=mul(pm,local(n));
  if(n.mesh!=null) for(const p of json.meshes[n.mesh].primitives){const a=json.accessors[p.attributes.POSITION],v=json.bufferViews[a.bufferView];const st=v.byteStride??12;const off=buf.byteOffset+(v.byteOffset??0)+(a.byteOffset??0);const dv=new DataView(buf.buffer);
   for(let k=0;k<a.count;k++){const px=dv.getFloat32(off+k*st,true),py=dv.getFloat32(off+k*st+4,true),pz=dv.getFloat32(off+k*st+8,true);
    const w=[m[0]*px+m[4]*py+m[8]*pz+m[12],m[1]*px+m[5]*py+m[9]*pz+m[13],m[2]*px+m[6]*py+m[10]*pz+m[14]];
    for(let d=0;d<3;d++){out.min??=[1e9,1e9,1e9];out.max??=[-1e9,-1e9,-1e9];out.min[d]=Math.min(out.min[d],w[d]);out.max[d]=Math.max(out.max[d],w[d]);}}}
  for(const c of n.children??[])walk(c,m)};
 for(const r of json.scenes[0].nodes)walk(r,[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);return out}
