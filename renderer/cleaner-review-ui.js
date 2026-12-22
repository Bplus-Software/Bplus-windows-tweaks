'use strict';
const CL_TEXT={
  Preset:['Recommended cleaning','التنظيف المقترح'],OpenPreset:['Open recommended cleaning','فتح التنظيف المقترح'],ShortcutHint:['Opens the cleaner with two reviewed options selected. Nothing is deleted.','يفتح صفحة التنظيف مع تحديد الخيارين المقترحَين، دون حذف أي ملفات.'],
  PresetHint:['Opening this page or running a scan does not delete files.','لا تُحذف أي ملفات عند فتح الصفحة أو إجراء الفحص.'],OldUser:['Old account temporary files','ملفات الحساب المؤقتة القديمة'],OldUserHint:['Only in your account’s temporary folder and unchanged for more than 7 days.','داخل مجلد الحساب المؤقت فقط، ولم تُعدّل منذ أكثر من ٧ أيام.'],Thumbnails:['Thumbnail cache','ذاكرة الصور المصغّرة'],ThumbHint:['Windows recreates thumbnails when needed. Icon caches are excluded.','يعيد ويندوز إنشاء الصور المصغّرة عند الحاجة. لا يشمل الفحص ذاكرة الأيقونات.'],Windows:['Windows temporary files','ملفات ويندوز المؤقتة'],WindowsHint:['A separate option. Administrator access may be required.','خيار منفصل للمراجعة اليدوية. قد يتطلّب صلاحيات المسؤول.'],
  Prefetch:['Prefetch is never included in Recommended cleaning or bulk cleaning.','لا يُضمّن Prefetch في التنظيف المقترح أو التنظيف الجماعي.'],PresetBadge:['Recommended','مقترح'],PickCount:['Options selected for scanning','الخيارات المحدّدة للفحص'],Scan:['Scan selected options','فحص الخيارات'],Rerun:['Scan again','إعادة الفحص'],Review:['Review selected files','مراجعة الملفات المحدّدة'],ReviewHint:['Only complete scans can be cleaned. Permanent deletion needs your confirmation.','لا يمكن تنظيف نتائج فحص غير مكتمل. يتطلّب الحذف النهائي تأكيدك.'],OptionsNote:['Empty items have a separate tab and are not included here.','تُفحص العناصر الفارغة من تبويبها ولا تُحدَّد هنا.'],NotScanned:['Not scanned','لم يُفحص'],Unselected:['No options selected','لم تُحدَّد أي خيارات'],ScanUnavailable:['Windows could not complete this check.','تعذّر على ويندوز إكمال هذا الفحص.'],
  Empty:['Empty items','العناصر الفارغة'],EmptyIntro:['Scan a folder or selected fixed local NTFS partitions.','افحص مجلدًا أو أقسام NTFS محلية ثابتة تختارها.'],Scope:['Folder to scan','المجلد المراد فحصه'],Choose:['Choose a folder','اختيار مجلد'],ChooseHint:['No folder selected','لم يُحدَّد مجلد'],Folder:['Empty folders','المجلدات الفارغة'],File:['Zero-byte files','الملفات بحجم ٠ بايت'],FolderHint:['A folder must contain no entries, including hidden entries.','لا يظهر المجلد إذا كان يحتوي أي عنصر، حتى لو كان مخفيًا.'],FileHint:['A file can be needed even when it contains zero bytes.','قد يحتاج برنامج إلى ملف حتى إن كان حجمه صفر بايت.'],EmptyScan:['Scan folder','فحص المجلد'],EmptyResults:['Scan results','نتائج الفحص'],FolderItem:['Empty folder','مجلد فارغ'],FileItem:['Zero-byte file','ملف بحجم صفر بايت'],NoFindings:['No empty items of the selected types were found.','لم يُعثر على عناصر فارغة من الأنواع المحدّدة.'],NoComplete:['No findings in the part that could be checked.','لم يُعثر على نتائج في الجزء الذي أمكن فحصه.'],
  ReadOnly:['Review only','عرض فقط'],ReadOnlyHint:['No items can be moved or removed here. Windows does not guarantee they will still be empty when moved to the Recycle Bin.','لا يمكن نقل العناصر أو حذفها من هنا. لا يضمن ويندوز بقاءها فارغة حتى لحظة نقلها إلى سلة المحذوفات.'],ScopeBlocked:['Choose an ordinary folder on a local drive. For a drive root, use Main partitions. Linked folders and protected locations are excluded.','اختر مجلدًا عاديًا على قرص محلي. لفحص جذر قسم، استخدم «الأقسام الرئيسية». تُستبعد المجلدات المرتبطة والمسارات المحمية.'],Ntfs:['This scan requires a fixed, local NTFS drive.','يتطلّب هذا الفحص قرصًا محليًا ثابتًا بنظام NTFS.'],Checks:['Entries checked','العناصر التي فُحصت'],Protected:['Protected or skipped','المحمية أو المستبعدة'],Unread:['Could not verify','تعذّر التحقّق منها'],Bounded:['The scan reached its limit. Results are incomplete.','بلغ الفحص حدّه؛ النتائج غير مكتملة.'],NoChanges:['No changes were made.','لم تُجرَ أي تغييرات.'],
};
Object.assign(CL_TEXT,{
  AdvancedPrefetch:['Advanced option','خيار متقدّم'],PrefetchCache:['Prefetch cache','ذاكرة Prefetch المؤقتة'],PrefetchImpact:['Windows rebuilds this cache. Startup or the first app launches may be temporarily slower.','يعيد ويندوز بناء هذه الذاكرة. قد يصبح بدء تشغيل ويندوز أو فتح التطبيقات لأول مرة أبطأ مؤقتًا.'],
  PrefetchOff:['Off by default','غير محدّد افتراضيًا'],PrefetchAdmin:['Administrator required','يتطلّب صلاحيات المسؤول'],PrefetchScope:['Review only ordinary app cache files not changed for 7 days. Boot files and subfolders are excluded.','تُراجع ملفات ذاكرة التطبيقات العادية غير المعدّلة منذ ٧ أيام فقط. تُستبعد ملفات بدء التشغيل والمجلدات الفرعية.'],PrefetchSeparate:['Select the files you want to remove. Prefetch always requires separate confirmation.','حدّد الملفات التي تريد حذفها. يتطلّب حذف Prefetch تأكيدًا منفصلًا دائمًا.'],
  PrefetchScan:['Scan Prefetch','فحص Prefetch'],PrefetchDelete:['Review selected Prefetch files','مراجعة ملفات Prefetch المحدّدة'],PrefetchSelected:['Selected files','الملفات المحدّدة'],PrefetchSkip:['Files skipped or not removed','الملفات المستبعدة أو التي لم تُحذف'],
  ScopeFolder:['Folder','مجلد'],ScopeDrives:['Main partitions','الأقسام الرئيسية'],DriveHint:['Fixed local NTFS only. Protected and linked locations are skipped. Select up to four partitions at a time.','أقسام NTFS المحلية الثابتة فقط. تُستبعد المسارات المحمية والمرتبطة. حدّد حتى أربعة أقسام في كل فحص.'],
  DriveSelect:['Select a partition','اختيار قسم'],DriveScan:['Scan selected partitions','فحص الأقسام المحدّدة'],DriveNone:['No eligible partitions were found.','لم يُعثر على أقسام قابلة للفحص.'],PartitionChanged:['This partition changed or the selection expired. Read the partition list again.','تغيّر هذا القسم أو انتهت صلاحية الاختيار. أعد قراءة قائمة الأقسام.'],DriveRefresh:['Read partitions again','إعادة قراءة الأقسام'],DriveType:['Fixed local NTFS','NTFS محلي ثابت'],DriveReadOnly:['No items can be moved or deleted here.','لا يمكن نقل العناصر أو حذفها من هنا.'],
});
for(const [k,[en,ar]] of Object.entries(CL_TEXT)){window.I18N.en['cl'+k]=en;window.I18N.ar['cl'+k]=ar;}
const cl=k=>T('cl'+k);
const clN=n=>new Intl.NumberFormat(state.lang==='ar'?'ar-EG-u-nu-arab':'en').format(n);
function clPreset(host,applyPreset){
  const panel=h('div',{class:'tw-stack cl-preset'}), prefetch=h('section',{class:'tw-stack'});host.append(panel);clPrefetch(prefetch);
  const options=[['oldUser','OldUser','OldUserHint'],['thumbnails','Thumbnails','ThumbHint'],['windows','Windows','WindowsHint']];
  let wanted=new Set(applyPreset?['oldUser','thumbnails']:[]), results={}, selected=new Set(), busy=false, outcome=null, error=null, detail=null;
  const setBusy=x=>{busy=x;panel.dataset.clBusy=String(x);draw();};
  const scan=async()=>{
    if(busy||!wanted.size)return;
    results={}; selected.clear();error=null;outcome=null;detail=null;setBusy(true);
    try {const r=await call('cl:scan',[...wanted]);if(!r?.byId){error=r||{error:'clScanUnavailable'};return;}results={...r.byId};selected=new Set([...wanted].filter(id=>results[id]?.count&&!results[id].partial));}
    finally {setBusy(false);}
  };
  const commit=async()=>{
    if(busy||!selected.size)return;
    const choices=[...selected].map(id=>({id,token:results[id].token}));error=null;outcome=null;setBusy(true);
    try {const r=await call('cl:commit',choices);if(r?.canceled)return;if(r?.result)outcome=r.result;else error=r||{error:'clScanUnavailable'};
      for(const {id} of choices){delete results[id];selected.delete(id);}detail=null;
    }finally{setBusy(false);}
  };
  const files=async(id,from)=>{
    if(busy)return;
    const token=results[id]?.token;
    const r=await call('cl:files',id,token,from);
    if(!busy&&token&&results[id]?.token===token){detail={r,id,from};draw();}
  };
  function draw(){
    const rows=options.map(([id,label,hint])=>{
      const r=results[id];
      const check=h('input',{type:'checkbox','aria-label':cl(label),disabled:busy,checked:wanted.has(id),onchange:e=>{
        if(e.target.checked)wanted.add(id);else wanted.delete(id);
        results={};selected.clear();detail=null;outcome=null;error=null;draw();panel.querySelector('[data-cl-option="'+id+'"]')?.focus();
      },'data-cl-option':id});
      const after=r?.count&&!r.partial?h('label',{class:'cl-include'},h('input',{type:'checkbox','aria-label':cl('Review')+': '+cl(label),checked:selected.has(id),disabled:busy,onchange:e=>{if(e.target.checked)selected.add(id);else selected.delete(id);draw();}}),cl('Review')):null;
      const status=r?.error?twBadge(T(r.error),'warning'):r?twBadge(r.partial?tw('Partial'):r.count?clN(r.count)+' · '+fmt(r.bytes):tw('ScanEmpty'),r.partial?'warning':''):null;
      const row=twRow(cl(label),h('div',{},cl(hint),r?h('div',{},tw('ScanChecked')+': '+clN(r.checked||0),r.partial?' · '+cl('Unread')+': '+clN(r.unreadable||0):''):null),status,id!=='windows'&&!r?twBadge(cl('PresetBadge')):null,r?.count?twButton(tw('TempFiles'),()=>files(id,0)):null,after);
      row.prepend(check);return row;
    });
    const d=detail?.r;
    const scanBtn=twButton(busy?T('analyzing'):cl('Scan'),scan,'');scanBtn.disabled=busy||!wanted.size;
    const review=twButton(cl('Review'),commit,'danger');review.disabled=!selected.size||busy;
    const other=outcome&&(outcome.changed+outcome.locked+outcome.unreadable+outcome.protectedCount+outcome.missing);
    const recommended=twButton(cl('OpenPreset'),()=>{if(busy)return;wanted=new Set(['oldUser','thumbnails']);results={};selected.clear();outcome=error=detail=null;draw();});recommended.disabled=busy;
    panel.replaceChildren(twBar(cl('Preset'),cl('PresetHint'),recommended),outcome?h('section',{class:'card tw-panel','aria-live':'polite'},h('b',{},tw('TempOutcome')),twMetrics([[tw('TempDeleted'),clN(outcome.deleted)],[tw('TempDeletedBytes'),twSize(outcome.bytes)],[T('skipped'),clN(other)]]),h('p',{class:'muted'},[['Changed',outcome.changed],['Locked',outcome.locked],['Missing',outcome.missing],['Unread',outcome.unreadable],['Protected',outcome.protectedCount]].filter(([,v])=>v).map(([k,v])=>tw('Temp'+k)+': '+clN(v)).join(' · ')||tw('TempNoSkipped'))):null,error?twError(error):null,h('div',{class:'tw-items cl-options'},rows),
      d?h('section',{class:'card tw-panel'},h('div',{class:'row tw-between'},h('b',{},tw('TempFiles')),twButton(T('cancel'),()=>{detail=null;draw();})),d.error?twError(d):h('div',{class:'tw-items'},d.items.map(x=>twRow(twPath(x.file),new Date(x.modified).toLocaleString(state.lang),h('b',{},twSize(x.bytes))))),!d.error&&d.count>35?h('div',{class:'row'},detail.from>0?twButton(tw('Prev'),()=>files(detail.id,detail.from-35)):null,detail.from+35<d.count?twButton(tw('Next'),()=>files(detail.id,detail.from+35)):null):null):null,
      prefetch,twBar(wanted.size?cl('PickCount')+': '+clN(wanted.size):cl('Unselected'),cl('OptionsNote'),scanBtn),Object.keys(results).length?twBar(cl('Review'),cl('ReviewHint'),review):null);
  }
  draw();
}
function clPrefetch(panel){
 let enabled=false,busy=false,report=null,batch=null,page=0,outcome=null,error=null;
 const selected=new Set();
 const update=on=>{busy=on;panel.dataset.clBusy=String(on);draw();};
 async function list(p){
   const r=await call('cl:prefetchFiles',report.token,p*35);
   if(r?.error||!Array.isArray(r?.items)){error=r||{error:'clScanUnavailable'};batch=null;return;}
   batch=r;page=p;
 }
 async function scan(){
   if(!enabled||busy)return;
   report=batch=outcome=error=null;selected.clear();page=0;update(true);
   try{const r=await call('cl:prefetchScan');if(r?.error||!r?.token){error=r||{error:'clScanUnavailable'};return;}
     report=r;if(r.count)await list(0);
   } finally{update(false);}
 }
 async function changePage(p){if(!report||busy)return;update(true);try{await list(p);}finally{update(false);}}
 async function commit(){
   if(!enabled||!report||report.partial||!selected.size||busy)return;
   update(true);try{
     const r=await call('cl:prefetchCommit',report.token,[...selected]);if(r?.canceled)return;
     if(r?.result)outcome=r.result;else error=r||{error:'clScanUnavailable'};
     report=batch=null;selected.clear();
   }finally{update(false);}
 }
 function draw(){
   const opt=h('input',{type:'checkbox','data-cl-prefetch':'true','aria-label':cl('PrefetchCache'),checked:enabled,disabled:busy,onchange:e=>{enabled=e.target.checked;report=batch=outcome=error=null;selected.clear();draw();panel.querySelector('[data-cl-prefetch]')?.focus();}});
   const action=twButton(cl('PrefetchScan'),scan,'');action.disabled=busy||!enabled;
   const line=twRow(cl('PrefetchCache'),cl('PrefetchImpact'),!enabled?twBadge(cl('PrefetchOff')):null,twBadge(cl('PrefetchAdmin')),enabled?action:null);line.prepend(opt);
   const rows=batch?.items.map(x=>{
     const item=twRow(twPath(x.file),twSize(x.bytes));
     if(!report.partial){const check=h('input',{type:'checkbox','aria-label':x.file,'data-cl-prefetch-file':x.id,disabled:busy,checked:selected.has(x.id),onchange:e=>{if(e.target.checked)selected.add(x.id);else selected.delete(x.id);draw();[...panel.querySelectorAll('[data-cl-prefetch-file]')].find(el=>el.dataset.clPrefetchFile===x.id)?.focus();}});item.prepend(check);}
     return item;
   });
   const confirm=twButton(cl('PrefetchDelete'),commit,'danger');confirm.disabled=busy||!report||report.partial||!selected.size;
   const skipped=outcome&&(outcome.changed+outcome.locked+outcome.unreadable+outcome.protectedCount+outcome.missing);
   panel.replaceChildren(h('h2',{style:'font-size:15px;margin:0'},cl('AdvancedPrefetch')),h('div',{class:'tw-items cl-options'},line),
    twCallout(cl('PrefetchCache'),cl('Prefetch')+' '+cl('PrefetchScope')),error?twError(error):null,
    outcome?twCallout(tw('TempOutcome'),tw('TempDeleted')+': '+clN(outcome.deleted)+' · '+cl('PrefetchSkip')+': '+clN(skipped)):null,
    report?twCallout(report.partial?tw('Partial'):tw('TempFiles'),clN(report.count)+' · '+fmt(report.bytes),report.partial):null,
    rows?.length?h('div',{class:'tw-items cl-options'},rows):null,
    batch?.count>35?h('div',{class:'row'},page?twButton(tw('Prev'),()=>changePage(page-1)):null,(page+1)*35<batch.count?twButton(tw('Next'),()=>changePage(page+1)):null):null,
    report?.count&&!report.partial?twBar(cl('PrefetchSelected')+': '+clN(selected.size),cl('PrefetchSeparate'),confirm):null);
 }
 draw();
}
function clEmpty(host){
 const panel=h('div',{class:'tw-stack'});host.append(panel);
 let folder=null,mode='folder',drives=null,options={folders:false,files:false},results=[],error=null,busy=false,pages={};
 const chosen=new Set();
 const clear=()=>{results=[];pages={};error=null;};
 const setBusy=x=>{busy=x;panel.dataset.clBusy=String(x);draw();};
 async function choose(){
  if(busy||mode!=='folder')return;setBusy(true);
  try{const f=await call('cl:chooseEmptyFolder');if(f?.canceled)return;clear();error=f?.error?f:null;folder=f?.token?f:null;}
  finally{setBusy(false);}
 }
 async function load(){
  if(busy)return;clear();chosen.clear();drives=null;setBusy(true);
  try{const x=await call('cl:partitions');if(!Array.isArray(x?.items)){error=x||{error:'clScanUnavailable'};return;}drives=x.items;}
  finally{setBusy(false);}
 }
 async function scope(key){if(busy||mode===key)return;mode=key;clear();if(key==='drives'&&!drives)await load();else draw();}
 async function scan(){
  if(busy||!Object.values(options).some(Boolean)||(mode==='folder'?!folder:!chosen.size))return;
  clear();setBusy(true);
  try{
    const x=mode==='folder'?await call('cl:scanEmpty',folder.token,{...options}):await call('cl:scanPartitions',[...chosen],{...options});
    if(mode==='folder'&&Array.isArray(x?.items))results=[x];
    else if(mode==='drives'&&Array.isArray(x?.results))results=x.results;
    else error=x||{error:'clScanUnavailable'};
  }finally{setBusy(false);}
 }
 function findings(r,i){
  if(r.error)return h('section',{class:'tw-stack'},twCallout(twPath(r.root),T(r.error),true));
  const page=pages[i]||0,folders=r.items.filter(x=>x.kind==='folder').length,batch=r.items.slice(page*35,(page+1)*35);
  return h('section',{class:'tw-stack','aria-live':'polite'},h('div',{class:'row tw-between'},h('b',{},cl('EmptyResults')+(mode==='drives'?' · '+r.root:'')),twBadge(cl('NoChanges'))),
    twMetrics([[cl('Folder'),clN(folders)],[cl('File'),clN(r.items.length-folders)],[cl('Checks'),clN(r.checked)]]),
    h('p',{class:'muted'},cl('Protected')+': '+clN(r.protected)+' · '+cl('Unread')+': '+clN(r.unread)),r.partial?twCallout(tw('Partial'),cl(r.limited?'Bounded':'Unread'),true):null,
    batch.length?h('div',{class:'tw-items'},batch.map(x=>twRow(twPath(x.relative),cl(x.kind==='folder'?'FolderItem':'FileItem'),twBadge(cl('ReadOnly'))))):h('p',{role:'status'},cl(r.partial?'NoComplete':'NoFindings')),
    r.items.length>35?h('div',{class:'row'},page?twButton(tw('Prev'),()=>{pages[i]=page-1;draw();}):null,h('span',{class:'muted'},clN(page+1)+' / '+clN(Math.ceil(r.items.length/35))), (page+1)*35<r.items.length?twButton(tw('Next'),()=>{pages[i]=page+1;draw();}):null):null);
 }
 function draw(){
  const check=(id,label,hint)=>{const row=twRow(cl(label),cl(hint));row.prepend(h('input',{type:'checkbox','aria-label':cl(label),checked:options[id],disabled:busy,'data-cl-item':id,onchange:e=>{options[id]=e.target.checked;clear();draw();panel.querySelector('[data-cl-item="'+id+'"]')?.focus();}}));return row;};
  const pick=twButton(cl('Choose'),choose);pick.disabled=busy;
  const reload=twButton(cl('DriveRefresh'),load);reload.disabled=busy;
  const find=twButton(cl(mode==='drives'?'DriveScan':results.length?'Rerun':'EmptyScan'),scan,'');find.disabled=busy||!Object.values(options).some(Boolean)||(mode==='drives'?!chosen.size:!folder);
  const drivesUI=mode==='drives'?h('div',{class:'tw-stack'},h('div',{class:'row tw-between'},h('b',{},cl('DriveSelect')),reload),
    drives?.length?h('div',{class:'tw-items cl-options'},drives.map(d=>{const row=twRow(twPath(d.root),d.name?d.name+' · '+cl('DriveType'):cl('DriveType'));const checkbox=h('input',{type:'checkbox','aria-label':d.root,'data-cl-drive':d.token,checked:chosen.has(d.token),disabled:busy||!chosen.has(d.token)&&chosen.size>=4,onchange:e=>{if(e.target.checked)chosen.add(d.token);else chosen.delete(d.token);clear();draw();[...panel.querySelectorAll('[data-cl-drive]')].find(el=>el.dataset.clDrive===d.token)?.focus();}});row.prepend(checkbox);return row;})):!busy&&!error?h('p',{class:'muted'},cl('DriveNone')):null,
    h('p',{class:'muted',style:'margin:0'},cl('DriveHint'))):null;
  panel.replaceChildren(twTabs([['folder',cl('ScopeFolder')],['drives',cl('ScopeDrives')]],scope,mode), mode==='folder'?twBar(cl('Scope'),folder?twPath(folder.root):cl('ChooseHint'),pick):drivesUI,
    h('div',{class:'tw-items'},check('folders','Folder','FolderHint'),check('files','File','FileHint')),
    twBar(cl('ReadOnly'),cl(mode==='drives'?'DriveReadOnly':'ReadOnlyHint'),find),busy?h('p',{role:'status'},T('analyzing')):null,error?twError(error):null,...results.map(findings));
 }
 draw();
}
