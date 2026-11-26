const q = new URLSearchParams(location.search); const GB = 1073741824;
const items = [['user_temp','safe',1.2*GB,214],['win_temp','safe',1.9*GB,88,1],['browser_cache','safe',1.6*GB,5400],['wu_download','safe',1.3*GB,40,1],['crash','safe',.8*GB,12],['thumbs','safe',.4*GB,3],['shader','safe',.3*GB,20],['old_installers','review',1.4*GB,7],['duplicates','review',.7*GB,6],['recycle','review',.6*GB,31]].map(([id,safety,size,count,admin])=>({id,safety,size,count,admin:!!admin,sample:[{path:'C:\\Users\\Anubis\\AppData\\Local\\Temp\\a.tmp',size:12345}]}));
const tw = ['power_high','visual_fx','game_dvr','ads_tips','bg_apps','telemetry','sysmain','indexing','hibernate'].map((id,i)=>({id,admin:['telemetry','sysmain','indexing','hibernate'].includes(id),ssdOnly:id==='sysmain',presets:{balanced:['power_high','game_dvr','ads_tips','bg_apps'].includes(id),gaming:['power_high','visual_fx','game_dvr','ads_tips','bg_apps'].includes(id),battery:['visual_fx','game_dvr','ads_tips','bg_apps'].includes(id)},applied:id==='game_dvr'}));
const sys={admin:false,disk:{total:475*GB,free:261*GB},mem:{total:16*GB,used:9.1*GB},ssd:true,defender:{enabled:true}};
window.api={on:()=>()=>{},invoke:async(ch,...a)=>{switch(ch){
 case 'app:boot':return{version:'0.1.0',locale:q.get('lang')==='ar'?'ar-SA':'en-US',settings:{lang:'auto',theme:'dark',autoCheck:false,includePre:true},isWin:true};
 case 'sys:info':return sys;
 case 'score':return{sys,items,startupEnabled:14,tweaks:tw,score:76,factors:[{key:'junk',points:19,detail:'6.4 GB'},{key:'startup',points:8,detail:'14'},{key:'tweaks',points:4,detail:'2'}]};
 case 'clean:scan':return a[0][0]==='privacy'?[['recent_files','safe',0,52],['typed_paths','safe',0,6],['run_history','safe',0,9],['clipboard','safe',0,1]].map(([id,safety,size,count])=>({id,safety,size,count,admin:false,sample:[]})):items;
 case 'opt:list':return tw;
 case 'startup:list':return[{id:'HKCU|Discord',name:'Discord',command:'"C:\\Users\\A\\AppData\\Local\\Discord\\Update.exe" --processStart Discord.exe',source:'Current user',enabled:true},{id:'HKLM|Steam',name:'Steam',command:'"C:\\Program Files (x86)\\Steam\\steam.exe" -silent',source:'All users',enabled:false}];
 case 'apps:list':return[{id:'a1',name:'Adobe Photoshop 2024',publisher:'Adobe',version:'25.1',installDate:'20241001',sizeKB:4400000},{id:'a2',name:'AutoCAD 2021',publisher:'Autodesk',version:'24.0',installDate:'20230411',sizeKB:3100000}];
 case 'disk:big':return[{path:'C:\\Users\\A\\Videos\\trip.mp4',size:3.2*GB},{path:'C:\\Users\\A\\Downloads\\win11.iso',size:5.1*GB}];
 case 'opt:undoCount':return 2; case 'restore:list':return[{Description:'B+ Windows Tweaks',Time:'2026-11-26T14:00:00'}]; case 'clean:log':return[]; case 'sched:status':return false;
 default:return {};}}};
setTimeout(()=>{ if(q.get('page')) go(q.get('page')); },200);
