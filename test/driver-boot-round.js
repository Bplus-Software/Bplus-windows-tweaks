'use strict';
const a=require('node:assert/strict'),{speedLabel}=require('../lib/boot'),drivers=require('../lib/driver-review');
const f={id:'12345678-1234-1234-1234-1234567890ab',rev:2,title:'Fixture driver',vendor:'Fixture vendor',hardware:'PCI\\VEN_0010&DEV_0001',eula:true};
const r={ok:true,sourceOk:true,items:[{instance:'PCI\\Fixture',name:'Network',choices:[f]},{instance:'USB\\Fixture',name:'Bluetooth',choices:[]}]};
(async()=>{
 a.equal(speedLabel(21,[30,31,30]),'faster');a.equal(speedLabel(28,[30,31,30]),'usual');a.equal(speedLabel(41,[30,31,30]),'slower');a.equal(speedLabel(21,[30,31]),null);
 let admin=false,approve=false,now=0,installs=[];
 const engine=drivers.create({now:()=>now,admin:async()=>admin,confirm:async()=>approve,read:async s=>{if(!s)return r;installs.push(s);return {ok:true,code:0,reboot:true};}});
 const first=await engine.scan(),token=first.items[0].token;
 a.equal(first.items[1].state,'noMatch');a.ok(token);a.equal(first.items[0].instance,undefined);
 a.equal((await engine.install('random')).error,'drChanged');a.equal((await engine.install(token)).error,'needsAdmin');admin=true;
 a.equal((await engine.install(token)).canceled,true);a.equal(installs.length,0);approve=true;
 a.deepEqual(await engine.install(token),{ok:true,reboot:true,code:0});a.equal(installs.length,1);a.equal(installs[0].instance,'PCI\\Fixture');a.equal(installs[0].rev,2);
 a.equal((await engine.install(token)).error,'drChanged');const token2=(await engine.scan()).items[0].token;now=700000;a.equal((await engine.install(token2)).error,'drChanged');
 const unavailable=await drivers.create({read:async()=>({...r,sourceOk:false})}).scan();a.equal(unavailable.sourceOk,false);a.ok(!unavailable.items[0].token);
 const terms=await drivers.create({read:async()=>({...r,items:[{...r.items[0],choices:[{...f,eula:false}]}]})}).scan();a.equal(terms.items[0].state,'terms');a.equal(terms.items[0].token,undefined);
 a.equal(drivers.sanitize({...r,items:[{...r.items[0],choices:[f,f]}]}).rows[0].match,null);
 console.log('PASS startup local speed bands and driver approval/identity/source/terms gates');
})().catch(e=>{console.error(e);process.exitCode=1;});
