import assert from 'node:assert/strict'
import {step,start,wrap,polar} from '../src/hybrid/physics.js'
const u={steer:0,main:0,jib:0}
const run=(s,n,input=u,hit)=>{for(let i=0;i<n;i++)step(s,input,1/60,hit)}
const s=start()
for(let i=0;i<60*450&&!s.finish;i++){
 const error=wrap((s.bearing??45)-s.h)
 run(s,1,{...u,steer:Math.max(-1,Math.min(1,(error-1.1*s.yaw)/18))})
}
assert.equal(s.mark,3);assert.ok(s.finish>0&&!s.motor)
console.log('Route time (s), no collision mesh:',s.finish)
const test=start()
run(test,90,{...u,steer:1});assert.ok(test.h>45)
run(test,100);assert.equal(test.rudder,0)
run(test,1,u,()=>true);assert.equal(test.v,0)
run(test,30,{...u,main:1});assert.ok(!test.auto)
for(const [heading,steer,msg] of [[325,1,'sztag'],[145,1,'rufę']]){
 const b=start();b.h=heading;b.side=heading===325?-1:1
 run(b,100,{...u,steer});assert.ok(b.event.includes(msg),b.event)
}
for(const a of [0,35,45,60,90,120,150,180]){
 const b=start();b.h=330-a;run(b,3600)
 assert.ok(Number.isFinite(b.sog)&&Math.abs(b.heel)<=.77)
 if(a===90)assert.ok(b.sog>4&&b.sog<8)
 if(a===0)assert.ok(b.sog<1.5)
 console.log('Start TWA, SOG, World reference (kn):',a,b.sog.toFixed(2),polar(b.twa,b.tws).toFixed(2))
}
