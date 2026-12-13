import * as T from 'three'
import {start,step,wrap,rad,clamp,course,polar} from './physics'
import {yacht} from './boat'
import {makeLake} from './lake'
const $=id=>document.getElementById(id),V=T.Vector3
let s=start(),ready=true,paused=false,mode=0,zoom=1,az=.52,el=.18,drag=null,steer=0,held=0,acc=0
const keys=new Set(),guide=$('guide')
const metrics=['SOG kn','KURS','TWA','VMG kn','AWS kn','AWA','PRZECHYŁ']
$('tele').innerHTML=metrics.map((m,i)=>'<div><small>'+m+'</small><b id="m'+i+'">–</b></div>').join('')
function cameraMode(i){mode=i;az=i===1?s.h*rad+.85:i===0?.52:0;el=.18;zoom=1;$('view').textContent=['1 · Rufa','2 · Orbita','3 · Kokpit','4 · Z góry'][i]}
function action(k){
 if(k==='Enter'&&ready){ready=false;return}
 switch(k){
 case 't':s.auto=!s.auto;break
 case 'h':s.hold=s.hold===null?s.h:null;break
 case 'm':s.motor=!s.motor;if(s.motor)s.used=true;break
 case ' ':s.rudder=steer=held=0;s.hold=null;break
 case 'c':cameraMode((mode+1)%4);break
 case '1':case '2':case '3':case '4':cameraMode(+k-1);break
 case 'p':paused=!paused;break
 case 'r':s=start();paused=false;ready=true;cameraMode(0);$('dir').value=330;break
 case '?':$('result').textContent='Biegunowa World przy tym kursie: '+polar(s.twa,s.tws).toFixed(1)+' kn';$('deg').textContent=s.wind+'°';guide.showModal();break
 }
}
function clear(){keys.clear();held=steer=0;drag=null}
window.onblur=()=>{clear();paused=true}
window.onkeydown=e=>{
 if(guide.open)return
 if(['a','d','ArrowRight','ArrowLeft'].includes(e.key))ready=false
 const k=e.key.toLowerCase()
 if(e.ctrlKey||e.altKey||e.metaKey)return
 if(k===' '||k.startsWith('arrow'))e.preventDefault()
 keys.add(k);if(!e.repeat)action(k)
}
window.onkeyup=e=>keys.delete(e.key.toLowerCase())
for(const [id,k] of Object.entries({mode:'t',view:'c',pause:'p',motor:'m',hold:'h',help:'?'}))$(id).onclick=()=>action(k)
$('resume').onclick=()=>{guide.close();paused=false}
$('dir').oninput=e=>{$('deg').textContent=(s.wind=+e.target.value)+'°'}
for(const [id,d] of [['less',-1],['more',1]])$(id).onclick=()=>{s.strength=clamp(s.strength+d,3,24)}
for(const [id,d] of [['port',-1],['star',1]]){
 $(id).onpointerdown=e=>{e.target.setPointerCapture(e.pointerId);held=d;ready=false}
 $(id).onlostpointercapture=()=>held=0
}
for(const id of ['main','jib'])$(id).oninput=e=>{s.auto=false;s[id]=+e.target.value}
$('rud').oninput=e=>{steer=+e.target.value/36;ready=false}
$('rud').onpointerup=$('rud').onpointercancel=()=>steer=0
const sea=$('sea')
sea.oncontextmenu=e=>e.preventDefault()
sea.onpointerdown=e=>{sea.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY]}
sea.onlostpointercapture=()=>drag=null
sea.onpointermove=e=>{
 if(!drag)return
 if(mode===0){az+=s.h*rad;mode=1;$('view').textContent='2 · Orbita'}
 az-=(e.clientX-drag[0])*.008;el=clamp(el+(e.clientY-drag[1])*.006,.06,1.48)
 drag=[e.clientX,e.clientY]
}
sea.onwheel=e=>zoom=clamp(zoom*Math.exp(e.deltaY*.001),.46,3)
const ctx=$('scope').getContext('2d')
let terrain,ox,oz
function chart(lake){
 const c=ctx,scale=.46
 if(!terrain||Math.hypot(s.x-ox,s.z-oz)>100){
  ox=s.x;oz=s.z;terrain=document.createElement('canvas');terrain.width=terrain.height=256
  const p=terrain.getContext('2d');p.fillStyle='#174258';p.fillRect(0,0,256,256);p.fillStyle='#818f72'
  for(let j=0;j<256;j++)for(let i=0;i<256;i++)if(lake.height(ox+(i-128)*5,oz+(j-128)*5)>-.6)p.fillRect(i,j,1,1)
 }
 c.clearRect(0,0,360,360);c.save();c.translate(180,180);c.beginPath();c.arc(0,0,166,0,7);c.clip()
 c.drawImage(terrain,(ox-s.x-640)*scale,(oz-s.z-640)*scale,1280*scale,1280*scale)
 c.strokeStyle='#c2edff55';c.lineWidth=2;c.setLineDash([6,7])
 for(const r of [80,160]){c.beginPath();c.arc(0,0,r,0,7);c.stroke()}
 c.beginPath();c.moveTo(0,0)
 for(let i=s.mark;i<3;i++){
  const [x,z]=course[i],a=(x-s.x)*scale,b=(z-s.z)*scale
  c.lineTo(a,b);c.fillStyle=i===s.mark?'#ffae46':'#d7e8f0';c.fillRect(a-7,b-7,14,14)
 }
 c.stroke();c.fillStyle='white';c.font='bold 22px Arial';c.fillText('N',-8,-132)
 c.save();c.rotate(s.h*rad);c.beginPath();c.moveTo(0,-24);c.lineTo(13,16);c.lineTo(0,10);c.lineTo(-13,16);c.fill();c.restore()
 c.rotate(s.from*rad);c.fillStyle='#77f2d5';c.fillRect(-3,-155,6,47);c.beginPath();c.moveTo(-14,-112);c.lineTo(14,-112);c.lineTo(0,-92);c.fill();c.restore()
}
const deg=n=>Math.round(n)+'°'
function hud(lake){
 const values=[s.sog.toFixed(1),deg(s.h%360),deg(s.twa),s.vmg.toFixed(1),s.aws.toFixed(1),deg(s.awa),deg(Math.abs(s.heel/rad))]
 values.forEach((v,i)=>$('m'+i).textContent=v)
 $('tws').textContent=s.tws.toFixed(1)+' kn'
 $('mode').textContent=s.auto?'AUTO':'PRO'
 for(const [id,on] of [['mode',s.auto],['hold',s.hold!==null],['motor',s.motor]])$(id).classList.toggle('active',on)
 $('pause').textContent=paused?'▶':'Ⅱ'
 $('rl').textContent='STER  '+deg(s.rudder);$('ml').textContent='GROT  '+deg(s.main);$('jl').textContent='GENUA  '+deg(s.jib)
 for(const id of ['main','jib','rud'])if(!$(id).matches(':active'))$(id).value=id==='rud'?s.rudder:s[id]
 $('leg').textContent=s.finish?'META':('BOJA '+(s.mark+1)+' / 3　·　'+Math.round(s.t)+' s')
 $('goal').textContent=s.finish?s.finish.toFixed(1)+' s':Math.round(s.distance)+' m'
 $('msg').classList.toggle('start',ready);const diff=wrap(s.bearing-s.h)
 $('msg').textContent=ready?'▶  START  ·  3 boje  /  Enter':paused?'Pauza · P / kliknij tutaj':s.finish?'Meta · '+s.finish.toFixed(1)+' s'+(s.used?' · silnik':'')+' · R / kliknij, aby powtórzyć':s.until>s.t?s.event:Math.abs(s.twa)<33?'Łopot · odpadnij od wiatru':Math.abs(diff)>6?(diff<0?'◀ W lewo ':'W prawo ▶ ')+deg(Math.abs(diff)):s.t<10?'Trzymaj kurs  ·  A / D sterują':''
 $('msg').style.pointerEvents=ready||paused||s.finish?'auto':'none';chart(lake)
}
$('msg').onclick=()=>action(ready?'Enter':paused?'p':'r')
async function run(){
 const renderer=new T.WebGLRenderer({canvas:sea,antialias:true})
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(51,1,.08,8500)
 const resize=()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setPixelRatio(Math.min(1.5,devicePixelRatio));renderer.setSize(innerWidth,innerHeight,false)}
 window.onresize=resize;resize()
 const lake=await makeLake(scene),boat=yacht(scene)
 const target=new V(),eye=new V(),aim=new V(),mark=new V()
 let last=0,ui=0
 const key=(a,b)=>+(keys.has(a)||keys.has(b))
 function draw(now){
  const dt=last?Math.min(.25,(now-last)/1000):1/60;last=now
  if(!ready&&!paused&&!guide.open||!s.t)acc+=!s.t?1/60:dt
  const u={steer:held||steer||key('d','arrowright')-key('a','arrowleft'),main:key('s','arrowdown')-key('w','arrowup'),jib:+keys.has('e')-key('q')}
  while(acc>=1/60){step(s,u,1/60,lake.blocked);acc-=1/60}
  lake.update(s);boat.update(s)
  if(mode===0&&!ready&&!paused)az*=Math.exp(-dt*.44)
  const h=s.h*rad,a=mode===1?az:h+az,d=mode===3?72*zoom:(camera.aspect<1?34:27)*zoom
  aim.set(s.x,mode===3?0:5.25,s.z)
  if(mode===2){
   eye.copy(boat.g.localToWorld(new V(.48,2.52,4.02)))
   aim.copy(eye).add(new V(Math.sin(a),.28-el,-Math.cos(a)).multiplyScalar(15))
  }else if(mode===3)eye.set(s.x,d,s.z+.05)
  else eye.set(s.x-d*Math.sin(a)*Math.cos(el),5.25+d*Math.sin(el),s.z+d*Math.cos(a)*Math.cos(el))
  const k=camera.position.y===0||Math.hypot(camera.position.x-s.x,camera.position.z-s.z)>300?1:1-Math.exp(-dt*7)
  camera.position.lerp(eye,k);target.lerp(aim,k);camera.lookAt(target)
  const fov=mode===2?clamp(74*zoom,42,99):51
  if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix()}
  renderer.render(scene,camera)
  const [x,z]=course[s.mark%3];mark.set(x,3,z).project(camera)
  const badge=$('next')
  badge.hidden=!!s.finish||Math.abs(mark.x)>.86||Math.abs(mark.y)>.68||mark.z>1
  badge.style.left=(mark.x+1)*50+'%';badge.style.top=(1-mark.y)*50+'%'
  badge.textContent=(s.mark+1)+'  ·  '+Math.round(s.distance)+' m ▾'
  if(now-ui>80||!ui){hud(lake);ui=now}
  requestAnimationFrame(draw)
 }
 requestAnimationFrame(draw)
}
run().catch(e=>{$('msg').textContent='Błąd uruchamiania. Włącz WebGL 2 w Chrome lub Edge. '+e.message;console.error(e)})
