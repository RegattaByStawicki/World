import * as T from 'three'
import {hullGeometry} from '../objects/yacht'
import {rad} from './physics'
const V=T.Vector3
function mesh(g,geometry,color){
 const m=new T.Mesh(geometry,color.isMaterial?color:new T.MeshStandardMaterial({color,roughness:.48,side:T.DoubleSide}))
 m.castShadow=m.receiveShadow=true;g.add(m);return m
}
function line(g,points,color=0x354854){
 const m=new T.Line(new T.BufferGeometry().setFromPoints(points.map(p=>new V(...p))),new T.LineBasicMaterial({color}))
 g.add(m);return m
}
function cloth(g,jib){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=1024
 const c=canvas.getContext('2d')
 c.fillStyle=jib?'#fff9e9':'#f9fbf6';c.fillRect(0,0,1024,1024)
 for(let i=0;i<1024;i+=94){
  c.fillStyle='#80909751';c.fillRect(0,i,1024,3);c.fillRect(0,i+6,1024,1)
  if(!jib)c.fillRect(650,i,374,9)
 }
 c.fillStyle='#112f43';c.fillRect(987,0,37,1024)
 if(!jib){
  c.fillRect(0,214,1024,95);c.fillStyle='#fc6933';c.fillRect(0,320,1024,27)
  c.fillStyle='white';c.font='bold 70px Arial';c.fillText('S T A W I C K I',152,286)
  c.fillStyle='#123145';c.font='bold 96px Arial';c.fillText('POL  27',260,480)
 }else{c.fillStyle='#f96831';c.fillRect(0,880,1024,23)}
 const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
 const geo=new T.PlaneGeometry(1,1,16,24),pos=geo.attributes.position,uv=geo.attributes.uv
 const sail=mesh(g,geo,new T.MeshStandardMaterial({map,side:T.DoubleSide,roughness:.85,emissive:0x20201c}))
 sail.frustumCulled=false
 const rope=line(g,[[0,0,0],[0,0,0]],0xb94421);rope.frustumCulled=false
 const boom=jib?null:mesh(g,new T.BoxGeometry(.105,.16,4.35),0x293d48)
 return s=>{
  const angle=(jib?s.fore:s.boom)*rad,fill=jib?s.jfill:s.fill,length=jib?5.25:4.28
  if(boom){boom.rotation.y=angle;boom.position.set(2.14*Math.sin(angle),2.24,-.94+2.14*Math.cos(angle))}
  for(let i=0;i<pos.count;i++){
   const u=uv.getX(i),v=uv.getY(i),f=1-v
   const chord=length*f,rot=angle+s.side*v*.145*fill
   const camber=s.side*chord*u*(1-u)*.41*fill
   const ripple=(1-fill)*.13*u*f*Math.sin(v*44+u*5-17*s.t)
   const x=chord*u*Math.sin(rot)+camber*Math.cos(rot)+ripple
   const z=-.94-(jib?3.55*f:0)+chord*u*Math.cos(rot)-camber*Math.sin(rot)
   const y=jib?1.18+11.95*v+.64*u*f:2.33+11.55*v
   pos.setXYZ(i,x,y,z)
   if(u===1&&v===0){
    const p=rope.geometry.attributes.position
    p.setXYZ(0,x,y,z);p.setXYZ(1,jib?s.side*1.25:0,1.1,jib?2.1:3.2);p.needsUpdate=true
   }
  }
  pos.needsUpdate=true;geo.computeVertexNormals()
 }
}
export function yacht(scene){
 const root=new T.Group(),g=new T.Group();scene.add(root);root.add(g)
 const {hull,deck}=hullGeometry({L:9.4,B:3.10,free:.97,draft:1.55})
 mesh(g,hull,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.29}))
 mesh(g,deck,0xe9e5d7)
 const box=(x,y,z,w,h,d,c)=>{const m=mesh(g,new T.BoxGeometry(w,h,d),c);m.position.set(x,y,z);return m}
 const metal=0xbfcbce,navy=0x102e43,wood=0xb98355
 box(0,1.16,-.48,1.82,.52,3.54,0xf1ede3)
 box(0,1.28,-.48,1.85,.19,3.12,navy)
 box(0,1.23,1.3,.79,.43,.06,navy)
 box(0,.965,2.94,1.92,.1,3.38,wood)
 for(let i=-6;i<=6;i++)box(.14*i,1.02,2.94,.008,.01,3.32,0x76513f)
 box(0,7.53,-.94,.155,13.2,.19,metal)
 box(0,7.7,-.94,2.46,.06,.12,metal)
 box(0,1.32,3.54,.21,.76,.24,navy)
 const wheel=mesh(g,new T.TorusGeometry(.45,.028,8,48),navy);wheel.position.set(0,1.66,3.72)
 for(let i=0;i<6;i++)line(wheel,[[0,0,0],[.45*Math.cos(i*1.047),.45*Math.sin(i*1.047),0]])
 for(const sign of [-1,1]){
  box(sign*1.05,1.11,2.84,.4,.32,3,0xfbf9ee)
  box(sign*1.05,1.28,2.84,.4,.055,3,wood)
  mesh(g,new T.CylinderGeometry(.11,.14,.23,18),navy).position.set(sign*1.04,1.43,1.78)
  line(g,[[0,14,-.94],[sign*1.22,7.7,-.94],[sign*1.42,.96,-.3]])
  line(g,[[0,14,-.94],[sign*1.13,1,4.55]])
  const rail=[]
  for(let i=0;i<=12;i++){
   const t=i/12,z=4.62-9.17*t,x=sign*1.49*(t<.4?.84+.16*Math.sin(t*3.927):Math.max(.025,Math.cos((t-.4)*2.618))**.85)
   const y=.89+.215*t*t
   rail.push([x,y+.55,z]);if(!(i%2))box(x,y+.27,z,.025,.59,.025,metal)
  }
  line(g,rail,metal);line(g,rail.map(([x,y,z])=>[x,y-.28,z]),metal)
 }
 line(g,[[0,14,-.94],[0,1.13,-4.55]])
 box(0,.6,4.704,2.35,.36,.025,navy)
 const label=document.createElement('canvas');label.width=512;label.height=96
 const c=label.getContext('2d');c.fillStyle='white';c.font='bold 76px Arial';c.textAlign='center';c.fillText('B O B',256,74)
 mesh(g,new T.PlaneGeometry(1.7,.32),new T.MeshBasicMaterial({map:new T.CanvasTexture(label),transparent:true})).position.set(0,.6,4.73)
 const main=cloth(g,false),jib=cloth(g,true)
 const foam=new T.BufferGeometry(),pts=new T.BufferAttribute(new Float32Array(660*3),3)
 foam.setAttribute('position',pts)
 const trail=new T.Points(foam,new T.PointsMaterial({color:0xe9ffff,size:.108,transparent:true,opacity:.57,depthWrite:false}))
 trail.frustumCulled=false;scene.add(trail)
 const history=[]
 return {root,g,update(s){
   root.position.set(s.x,.068*Math.sin(s.t*1.7+s.x*.21),s.z);root.rotation.y=-s.h*rad
   g.rotation.z=s.heel+.014*Math.sin(s.t*1.87);g.rotation.x=.021*Math.cos(s.t*1.7+s.x*.21)
   wheel.rotation.z=-s.rudder*.042;main(s);jib(s)
   if(!history.length||s.t<history[0].t)history.length=0
   if(!history.length||s.t-history[0].t>.055){history.unshift({...s});history.length=Math.min(110,history.length)}
   for(let i=0;i<pts.count;i++){
    const p=history[Math.min(history.length-1,Math.floor(i/6))],age=s.t-p.t
    const a=p.h*rad,dx=(i%2?1:-1)*(1.23+.46*age+.48*Math.sin(i*87.7)),d=3.15+Math.sin(i*39)*1.3
    pts.setXYZ(i,p.x+dx*Math.cos(a)-d*Math.sin(a),.04+.04*Math.cos(i+s.t*4),p.z+dx*Math.sin(a)+d*Math.cos(a))
   }
   pts.needsUpdate=true;trail.material.opacity=Math.min(.64,s.v*.22)
 }}
}
