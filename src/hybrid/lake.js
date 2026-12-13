import * as T from 'three'
import {Water} from 'three/addons/objects/Water.js'
import {sampleHeight} from '../world/terrain'
import {PIERS,BUILDINGS} from '../scenes/centrum'
import {hitObstacle,addSegs} from '../sail/colliders'
import {course} from './physics'
const V=T.Vector3
function normals(){
 const n=256,data=new Uint8Array(n*n*4)
 for(let i=0;i<n*n;i++){
  const x=i%n*2*Math.PI/n,y=Math.floor(i/n)*2*Math.PI/n
  let a=0,b=0
  for(let k=1;k<=15;k++){
   const h=Math.round(Math.sin(7*k)*k*2),v=Math.round(Math.cos(k*11)*k*3)
   const f=Math.sin(x*h+y*v+k*k)/k
   a+=f*h;b+=f*v
  }
  const p=new V(a*.039,b*.052,1).normalize()
  data.set([128+126*p.x,128+126*p.y,128+126*p.z,255],i*4)
 }
 const t=new T.DataTexture(data,n,n);t.wrapS=t.wrapT=T.RepeatWrapping
 t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipMapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true
 return t
}
export async function makeLake(scene){
 const assets=typeof OFFLINE_DATA==='undefined'?{}:OFFLINE_DATA
 const meta=assets.world??await fetch('/data/world.json').then(r=>r.json())
 const url=file=>assets[file]||'/data/'+file
 const fields=[],loader=new T.TextureLoader()
 for(const key of ['cz','region','lake']){
  const height=url(key+'_height.png'),image=url(key==='lake'?'lake_land.jpg':key+'_ortho.jpg')
  const [a,b]=await Promise.all([loader.loadAsync(height),loader.loadAsync(image)])
  const c=document.createElement('canvas'),w=c.width=a.image.width,h=c.height=a.image.height
  const ctx=c.getContext('2d');ctx.drawImage(a.image,0,0)
  const data=ctx.getImageData(0,0,w,h).data.filter((_,i)=>!(i%4))
  const f={w,h,data,layer:meta[key]}
  b.colorSpace=T.SRGBColorSpace;b.anisotropy=4
  scene.add(shore(f,b,fields.map(q=>q.layer.extent)));fields.push(f)
 }
 const height=(x,z)=>sampleHeight(fields[0],x,z)??sampleHeight(fields[1],x,z)??sampleHeight(fields[2],x,z)??1
 const o=new T.Object3D()
 let seed=381
 const rand=()=>((seed=seed*16807%2147483647)/2147483647)
 const trees=[...meta.cz.trees,...meta.region.trees]
 // Supplement sparse distant banks only where the World mask shows land.
 for(let x=-2800;x<2950;x+=16)for(let z=-3300;z<480;z+=17){
  if(height(x,z)>.25&&Math.hypot(x,z)>370&&rand()>.42)trees.push([x+rand()*6,z+rand()*7,1.1+rand()*1.25])
 }
 const forest=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),new T.MeshStandardMaterial({roughness:1}),trees.length)
 let count=0
 for(const [x,z,r] of trees){
  if(height(x,z)<.2)continue
  const size=r*(3+rand()*4)
  o.position.set(x,size*.82,z);o.scale.set(size*.65,size,size*.71);o.rotation.y=rand()*6.28;o.updateMatrix()
  forest.setMatrixAt(count,o.matrix);forest.setColorAt(count++,new T.Color().setHSL(.21+rand()*.1,.34,.15+rand()*.13))
 }
 forest.count=count;scene.add(forest)
 function box(x,y,z,w,h,d,color,angle=0){
  const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color}))
  m.position.set(x,y,z);m.rotation.y=angle;scene.add(m)
 }
 addSegs(PIERS)
 for(const {a,b,width} of PIERS){
  const x=b[0]-a[0],z=b[1]-a[1]
  box(a[0]+x/2,.27,a[1]+z/2,width,.59,Math.hypot(x,z),0xb59676,Math.atan2(x,z))
 }
 for(const b of BUILDINGS){
  const h=b.floors*(b.floorH||3)
  box(b.x,h/2,b.z,b.w,h,b.d,b.wall,b.rot)
  box(b.x,h,b.z,b.w+.4,1,b.d+.4,b.roofColor,b.rot)
 }
 const buoys=course.map(([x,z])=>{
  const m=new T.Mesh(new T.CylinderGeometry(.56,1,2.25,24),new T.MeshStandardMaterial({color:0xff631e}))
  m.position.set(x,.85,z)
  const stripe=new T.Mesh(new T.CylinderGeometry(.705,.76,.25,24),new T.MeshBasicMaterial({color:0xfffef4}))
  stripe.position.y=.33;m.add(stripe);scene.add(m);return m
 })
 scene.background=new T.Color(0xc8e1eb);scene.fog=new T.FogExp2(0xc2dae2,.00077)
 const sky=new T.Mesh(new T.SphereGeometry(6400,48,32),new T.ShaderMaterial({
 side:T.BackSide,depthWrite:false,vertexShader:'varying vec3 dir; void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
 fragmentShader:`varying vec3 dir;
 void main(){vec3 v=normalize(dir);float h=max(v.y,0.);
 float sun=max(0.,dot(v,normalize(vec3(-.72,.46,-.6))));
 vec3 col=mix(vec3(.74,.86,.89),vec3(.055,.28,.59),pow(h,.47));
 col+=vec3(1.,.79,.48)*(.48*pow(sun,12.)+1.6*pow(sun,850.)+3.*pow(sun,9000.));
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
 }`}))
 scene.add(sky,new T.HemisphereLight(0xfff9f0,0x85a4ba,1.68))
 const sun=new T.DirectionalLight(0xffecc9,2.12);sun.castShadow=true
 Object.assign(sun.shadow.camera,{left:-12,right:12,top:15,bottom:-12,near:1,far:90})
 sun.shadow.mapSize.set(1024,1024);sun.shadow.normalBias=.023
 scene.add(sun,sun.target)
 const dir=new V(-.72,.46,-.6).normalize()
 const water=new Water(new T.PlaneGeometry(12500,12500,48,48),{textureWidth:384,textureHeight:384,waterNormals:normals(),waterColor:0x006282,sunDirection:dir,sunColor:0xffefd4,distortionScale:2.1,fog:true})
 water.rotation.x=-Math.PI/2;water.material.uniforms.size.value=5;scene.add(water)
 return {height,blocked(x,z,dx,dz){
   for(const d of [-3.6,0,4.2]){
    const a=x+d*dx,b=z+d*dz
    if(height(a,b)>-.6||hitObstacle(a,b,1.25))return true
   }
   return false
 },update(s){
   sun.target.position.set(s.x,2,s.z);sun.position.copy(sun.target.position).addScaledVector(dir,43)
   water.position.set(s.x,0,s.z);sky.position.copy(water.position)
   water.material.uniforms.time.value=s.t*.46
   buoys.forEach((b,i)=>{b.visible=i!==2||s.mark>=2;b.position.y=.86+.11*Math.sin(s.t*2+i);b.material.color.set(i===s.mark?0xff580c:0x277a84)})
 }}
}

// Keep full resolution at banks. Merge uniform land tiles and skip submerged cells.
function shore(f,map,holes){
 const {w,h,data,layer}=f,e=layer.extent,pos=[],uv=[],indices=[],ids=new Map()
 const X=i=>e.x0+(e.x1-e.x0)*i/(w-1),Z=j=>e.z0+(e.z1-e.z0)*j/(h-1)
 const y=new Float32Array(w*h)
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const x=X(i),z=Z(j)
  y[j*w+i]=holes.some(q=>x>q.x0+2&&x<q.x1-2&&z>q.z0+2&&z<q.z1-2)?-4:layer.hmin+data[j*w+i]*(layer.hmax-layer.hmin)/255
 }
 function vertex(i,j){
  const k=j*w+i
  if(!ids.has(k)){
   ids.set(k,pos.length/3);pos.push(X(i),y[k],Z(j));uv.push(i/(w-1),1-j/(h-1))
  }
  return ids.get(k)
 }
 function tile(i,j,n){
  if(i>=w-1||j>=h-1)return
  let lo=5,hi=-5
  for(let b=j;b<=Math.min(h-1,j+n);b++)for(let a=i;a<=Math.min(w-1,i+n);a++){
   const v=y[b*w+a];lo=Math.min(lo,v);hi=Math.max(hi,v)
  }
  if(hi<-.3)return
  if(n>1&&(hi-lo>.001||i+n>=w||j+n>=h)){
   const r=n/2
   tile(i,j,r);tile(i+r,j,r);tile(i,j+r,r);tile(i+r,j+r,r);return
  }
  const a=vertex(i,j),b=vertex(i+n,j),c=vertex(i,j+n),d=vertex(i+n,j+n)
  indices.push(a,c,b,b,c,d)
 }
 for(let j=0;j<h-1;j+=16)for(let i=0;i<w-1;i+=16)tile(i,j,16)
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 g.setIndex(indices);g.computeVertexNormals()
 return new T.Mesh(g,new T.MeshLambertMaterial({map}))
}
