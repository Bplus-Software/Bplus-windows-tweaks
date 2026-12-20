'use strict';
const P=require('node:path').win32;
const MAX=12;
// Windows argv parsing for the argument portion only. Never route a queue entry
// through a command shell or an interpreter, and never use QuietUninstallString.
function splitArgs(line) {
  const result=[];let i=0;
  while(i<line.length) {
    while(/\s/.test(line[i]||'')&&i<line.length)i++;
    if(i>=line.length)break;
    let arg='',quote=false;
    while(i<line.length&&(quote||!/[ \t]/.test(line[i]))) {
      let sl=0;while(line[i]==='\\'){sl++;i++;}
      if(line[i]==='"') {
        arg+='\\'.repeat(Math.floor(sl/2));
        if(sl%2){arg+='"';i++;}
        else if(quote&&line[i+1]==='"'){arg+='"';i+=2;}
        else{quote=!quote;i++;}
      }else{
        arg+='\\'.repeat(sl);
        if(i<line.length&&(quote||!/[ \t]/.test(line[i])))arg+=line[i++];
      }
    }
    if(quote)return null;
    result.push(arg);if(result.length>50)return null;
  }
  return result;
}
function visibleCommand(command,systemRoot=process.env.SystemRoot||'') {
  if(typeof command!=='string'||command.length>8192||/[\x00-\x1f\x7f]/.test(command)||!/^\w:\\/i.test(systemRoot))return null;
  // Unquoted paths with spaces are ambiguous; decline instead of guessing.
  const m=command.trim().match(/^(?:"([^"\r\n]+)"|([^\s"]+))(?:\s+(.*))?$/);
  if(!m)return null;
  let exe=m[1]||m[2]; const args=splitArgs(m[3]||'');
  if(!args||args.some(a=>/^[-/]+(?:q(?:n|b|r|f)?[!+\-]*|quiet|passive|s|silent|verysilent|suppressmsgboxes|norestart=false|forcerestart|restart|reboot|qn\+?)($|[=:])|^reboot\s*=/i.test(a)))return null;
  const msi=P.join(systemRoot,'System32','msiexec.exe');
  if(/^msiexec(?:\.exe)?$/i.test(exe))exe=msi;
  if(!/^[A-Za-z]:\\[^<>:*?"|]+\.exe$/i.test(exe)||P.normalize(exe)!==exe)return null;
  const name=P.basename(exe).toLowerCase();
  if(name==='msiexec.exe') {
    if(exe.toLowerCase()!==msi.toLowerCase())return null;
    // Run only an interactive standard MSI maintenance or uninstall command
    // for an installed ProductCode. A path to a package is not a ProductCode.
    const lead=args.join(' ').match(/^\/[ix]\s*(\{[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\})(?:\s+\/norestart)?$/i);
    if(!lead)return null;
    return {exe,args:['/x',lead[1],'/norestart']};
  }
  if(/^(?:cmd|command|reg|regsvr32|rundll32|mshta|powershell|pwsh|cscript|wscript|wmic|installutil|msbuild|forfiles|schtasks|control|explorer|taskkill|shutdown|bash|wsl|python|node|java|wt)(?:\.exe)$/i.test(name))return null;
  if(exe.toLowerCase().startsWith(P.normalize(systemRoot).toLowerCase()+'\\'))return null;
  return {exe,args};
}
const normalized=v=>String(v||'').trim().toLowerCase();
const eligible=a=>a&&!a.uninstallAvailability&&!/^b\+ windows tweaks$/i.test(String(a.name).trim());
const exact=(a,b)=>a.id===b.id&&a.name===b.name&&a.publisher===b.publisher&&a.version===b.version;
function createQueue({inventory,prepare,confirm,launch}) {
  let rows=[], busy=false, stopped=false, nextSerial=0;
  const read=()=>({busy,stopped,items:rows.map(({id,name,publisher,version,status})=>({id,name,publisher,version,status}))});
  const locked=()=>busy||rows.some(r=>['running','verify'].includes(r.status));
  const halted=()=>stopped||rows.some(r=>['failed','changed','unsupported','verify','running'].includes(r.status));
  async function start(ids) {
    if(locked()||rows.length||!Array.isArray(ids)||!ids.length||ids.length>MAX||new Set(ids).size!==ids.length||ids.some(x=>typeof x!=='string'||x.length>110))return {error:'rmQueueInvalid'};
    busy=true;
    try{
      const all=await inventory(); if(!Array.isArray(all))return {error:'rmUnavailable'};
      const entries=ids.map(id=>all.find(x=>x.id===id));
      if(entries.some(x=>!eligible(x)))return {error:'rmQueueInvalid'};
      rows=entries.map(x=>({...x,status:'ready'}));stopped=false;return {...read(),busy:false};
    }finally{busy=false;}
  }
  async function advance(id) {
    const r=rows.find(x=>x.status==='ready'); if(busy||halted()||!r||id!==r.id)return {error:'rmQueueInvalid'};
    busy=true;
    try {
      const current=await inventory(); if(!Array.isArray(current))return {error:'rmUnavailable'};
      if(!current.some(x=>exact(x,r)&&eligible(x))){r.status='changed';return {...read(),busy:false};}
      let cmd=await prepare(id); if(!cmd){r.status='unsupported';return {...read(),busy:false};}
      if(!(await confirm(r,cmd)))return {...read(),busy:false};
      const after=await inventory(); if(!Array.isArray(after))return {error:'rmUnavailable'};
      if(!after.some(x=>exact(x,r)&&eligible(x))){r.status='changed';return {...read(),busy:false};}
      cmd=await prepare(id,cmd); if(!cmd){r.status='changed';return {...read(),busy:false};}
      r.status='running'; const serial=++nextSerial;
      try {
        const opened=await launch(cmd, id, code=>{if(serial===nextSerial&&r.status==='running'){r.status=code===0?'verify':'failed';}});
        if(!opened)r.status='failed';
      } catch{r.status='failed';}
      return {...read(),busy:false};
    }finally{busy=false;}
  }
  async function verify(id) {
    const r=rows.find(x=>x.status==='verify'); if(!r||r.id!==id||busy)return {error:'rmQueueInvalid'};
    busy=true;
    try {
      const current=await inventory(); if(!Array.isArray(current))return {error:'rmUnavailable'};
      if(current.some(x=>x.id===r.id||normalized(x.name)===normalized(r.name)))return { ...read(),busy:false };
      r.status='removed';return {...read(),busy:false};
    }finally{busy=false;}
  }
  function stop(){if(busy)return {error:'rmQueueInvalid'};stopped=true;return read();}
  function clear(){if(busy||rows.some(x=>x.status==='running')||(!stopped&&rows.some(x=>x.status==='verify')))return {error:'rmQueueInvalid'};nextSerial++;rows=[];stopped=false;return read();}
  return {read,start,advance,verify,stop,clear,locked};
}
module.exports={createQueue,visibleCommand,splitArgs,MAX};
