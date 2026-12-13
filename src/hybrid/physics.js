export const rad=Math.PI/180, kn=.514444, wrap=a=>((a+540)%360+360)%360-180
export const clamp=(a,l,h)=>Math.max(l,Math.min(h,a))
export const course=[[175,-360],[350,-220],[50,-235]]
// World polar (fraction of TWS), interpolated linearly. Used as a reference, never sets velocity.
const points=[[0,0],[32,0],[36,.12],[40,.3],[45,.4],[52,.46],[70,.52],[90,.57],[110,.6],[130,.6],[150,.53],[180,.44]]
export function polar(twa,tws){
 const a=Math.abs(twa),i=Math.max(1,points.findIndex(([x])=>x>=a))
 const [x,y]=points[i-1],[X,Y]=points[i]
 return 7.4*Math.tanh(tws*(y+(Y-y)*(a-x)/(X-x))/7.4)
}
export function start(){
 return {x:50,z:-235,h:45,v:1.75,leeway:0,yaw:0,roll:0,heel:0,rudder:0,
 main:47,jib:44,boom:47,fore:44,auto:true,hold:null,motor:false,wind:330,strength:12,
 side:1,t:0,mark:0,finish:0,event:'',until:0}
}
export function say(s,msg){s.event=msg;s.until=s.t+2.6}
export function step(s,u,dt,blocked=()=>false){
 s.t+=dt
 const {sin,cos,abs,atan2,hypot,sign}=Math
 s.tws=s.strength*(1+.055*sin(.31*s.t)+.04*sin(.13*s.t))
 s.from=s.wind+3*sin(.17*s.t)
 s.twa=wrap(s.from-s.h)
 const a=s.twa*rad,fx=s.tws*kn*cos(a)+s.v,fy=s.tws*kn*sin(a)+s.leeway
 s.aws=hypot(fx,fy)/kn;s.awa=atan2(fy,fx)/rad
 const A=abs(s.awa),T=abs(s.twa)
 if(abs(fy)>.16&&-sign(fy)!==s.side){
   s.side=-sign(fy);say(s,T>120?'Zwrot przez rufę':'Zwrot przez sztag')
 }
 const approach=(x,y,k)=>x+clamp(y-x,-dt*k,dt*k)
 if(u.steer)s.hold=null
 const steer=s.hold===null?u.steer:clamp((wrap(s.hold-s.h)-s.yaw*1.1)/18,-1,1)
 s.rudder=approach(s.rudder,steer*36,85)
 const ideal=clamp(A-15,5,85)
 if(u.main||u.jib)s.auto=false
 s.main=s.auto?approach(s.main,ideal,38):clamp(s.main+u.main*dt*32,3,88)
 s.jib=s.auto?approach(s.jib,clamp(ideal-3,4,85),40):clamp(s.jib+u.jib*dt*32,3,88)
 s.boom=approach(s.boom,s.side*Math.min(s.main,A),82)
 s.fore=approach(s.fore,s.side*Math.min(s.jib,A),105)
 // Body axes: forward and starboard. Experimental lift/drag curves for soft sails.
 let thrust=0,lateral=0
 function sail(angle,area){
  const alpha=clamp(A-abs(angle),0,100)
  const fill=clamp((T-32)/14,0,1)**1.6*clamp(alpha/9,0,1)*(angle*s.side<0?.08:1)
  const q=.5*1.225*(s.aws*kn)**2*area*fill
  const lift=1.16*Math.min(1,alpha/15)*Math.exp(-Math.max(0,alpha-19)/37)
  const drag=.065+1.23*sin(alpha*rad)**2
  thrust+=q*(lift*sin(A*rad)-drag*cos(A*rad))
  lateral+=s.side*q*(lift*cos(A*rad)+drag*sin(A*rad))
  return fill
 }
 s.fill=sail(s.boom,26);s.jfill=sail(s.fore,T>150?12:21)
 const rud=s.rudder*rad, speed=abs(s.v)
 const resistance=clamp((38-T)/8,0,1)*330*s.v+s.v*speed*(118+125*rud**2+65*(speed/3.6)**6)
 s.v=clamp(s.v+dt*(thrust*cos(s.heel)+(s.motor?640:0)-resistance)/3900,0,8)
 s.leeway+=dt*(lateral-(1600+2050*speed)*s.leeway)/4800
 s.roll+=dt*(-lateral*5.7*cos(s.heel)-34800*sin(s.heel)-11300*s.roll)/6800
 s.heel=clamp(s.heel+s.roll*dt,-.77,.77)
 const yawTarget=sin(rud)*39*Math.min(1,speed/2.5+(s.motor?.5:0))*cos(s.heel)**2-
 (T<32&&speed<.7?sign(s.twa||1)*5:0)
 s.yaw+=(yawTarget-s.yaw)*dt*1.65
 s.h=(s.h+dt*s.yaw+360)%360
 const x=sin(s.h*rad),z=-cos(s.h*rad),vx=x*s.v-z*s.leeway,vz=z*s.v+x*s.leeway
 const nx=s.x+vx*dt,nz=s.z+vz*dt
 if(blocked(nx,nz,x,z)){
  s.x-=x*1.3;s.z-=z*1.3;s.v=0;s.leeway=0;s.motor=false;s.hold=null
  say(s,'Przeszkoda · zmień kurs lub R')
 }else{s.x=nx;s.z=nz}
 s.sog=hypot(s.v,s.leeway)/kn
 s.vmg=(s.v*cos(a)+s.leeway*sin(a))/kn
 const [bx,bz]=course[s.mark%3]
 s.distance=hypot(bx-s.x,bz-s.z);s.bearing=(atan2(bx-s.x,s.z-bz)/rad+360)%360
 if(!s.finish&&s.distance<22){
   if(++s.mark===3)s.finish=s.t
   else say(s,'Boja zaliczona  ·  '+s.mark+' / 3')
 }
}
