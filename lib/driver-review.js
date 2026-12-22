'use strict';
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto'),win=require('./win');
const ps=fs.readFileSync(path.join(__dirname,'driver-review.ps1'),'utf8');
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const clean=(x,n)=>typeof x==='string'?x.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,n):'';
function sanitize(r){
 if(!r?.ok||!Array.isArray(r.items)||r.items.length>50)return null;
 const rows=[];
 for(const x of r.items){
   const instance=clean(x?.instance,400);if(!instance||instance!==x.instance)return null;
   const o=Array.isArray(x.choices)&&x.choices.length===1?x.choices[0]:null;
   const hw=clean(o?.hardware,350),name=clean(o?.title,160);
   const match=o&&guid.test(o.id)&&Number.isSafeInteger(o.rev)&&o.rev>0&&hw===o.hardware&&hw&&name?{id:o.id,rev:o.rev,hardware:hw,title:name,vendor:clean(o.vendor,100),eula:o.eula===true}:null;
   rows.push({instance,name:clean(x.name,140)||instance,match});
 }
 return {sourceOk:r.sourceOk===true,rows};
}
async function native(selection=null){
 const data=Buffer.from(JSON.stringify(selection),'utf8').toString('base64');
 const r=await win.psJson(`$selection=ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${data}')));\n${ps}`,{timeout:selection?35*60000:120000});
 return r||(selection?{error:'drOutcomeUnknown'}:null);
}
function create({read=native,admin=win.isAdmin,confirm=async()=>false,now=Date.now}={}){
 let busy=false;const offers=new Map();
 async function scan(){
   if(busy)return {error:'twBusy'};busy=true;offers.clear();
   try {
     const r=sanitize(await read());if(!r)return {error:'drReadFailed'};
     return {sourceOk:r.sourceOk,items:r.rows.map(x=>{
       const m=r.sourceOk?x.match:null;
       if(!m)return {name:x.name,state:'noMatch'};
       if(!m.eula)return {name:x.name,state:'terms',title:m.title,vendor:m.vendor};
       const token=crypto.randomUUID();offers.set(token,{...x,expires:now()+600000});
       return {name:x.name,state:'ready',token,title:m.title,vendor:m.vendor};
     })};
   } finally{busy=false;}
 }
 async function install(token){
   if(busy)return {error:'twBusy'};
   const x=offers.get(token);if(!x||x.expires<=now())return {error:'drChanged'};
   busy=true;
   try{
     if(!await admin())return {error:'needsAdmin'};
     if(!await confirm(x.name,x.match))return {canceled:true};
     if(x.expires<=now())return {error:'drChanged'};
     offers.clear();const r=await read({instance:x.instance,...x.match});
     if(['drSourceUnavailable','drChanged','drTerms','drDownloadFailed','drOutcomeUnknown'].includes(r?.error))return {error:r.error};
     if(typeof r?.ok!=='boolean')return {error:'drOutcomeUnknown'};
     return {ok:r.ok,reboot:r.reboot===true,code:Number.isInteger(r.code)?r.code:null};
   }finally{busy=false;}
 }
 return {scan,install};
}
module.exports={create,sanitize};
