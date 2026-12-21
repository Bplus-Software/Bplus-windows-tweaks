'use strict';
const CL_TEXT={
  Preset:['Recommended cleaning','التنظيف المقترح'],OpenPreset:['Open recommended cleaning','فتح التنظيف المقترح'],ShortcutHint:['Opens the cleaner with two reviewed options selected. Nothing is deleted.','يفتح صفحة التنظيف مع تحديد الخيارين المقترحَين، دون حذف أي ملفات.'],
  PresetHint:['Opening this page or running a scan does not delete files.','لا تُحذف أي ملفات عند فتح الصفحة أو إجراء الفحص.'],OldUser:['Old account temporary files','ملفات الحساب المؤقتة القديمة'],OldUserHint:['Only in your account’s temporary folder and unchanged for more than 7 days.','داخل مجلد الحساب المؤقت فقط، ولم تُعدّل منذ أكثر من ٧ أيام.'],Thumbnails:['Thumbnail cache','ذاكرة الصور المصغّرة'],ThumbHint:['Windows recreates thumbnails when needed. Icon caches are excluded.','يعيد ويندوز إنشاء الصور المصغّرة عند الحاجة. لا يشمل الفحص ذاكرة الأيقونات.'],Windows:['Windows temporary files','ملفات ويندوز المؤقتة'],WindowsHint:['A separate option. Administrator access may be required.','خيار منفصل للمراجعة اليدوية. قد يتطلّب صلاحيات المسؤول.'],
  Prefetch:['Windows uses Prefetch for faster startup and app launches. It is excluded from cleaning.','يستخدمه ويندوز لتسريع بدء التشغيل وفتح التطبيقات. لا يشمله التنظيف.'],PresetBadge:['Recommended','مقترح'],PickCount:['Options selected for scanning','الخيارات المحدّدة للفحص'],Scan:['Scan selected options','فحص الخيارات'],Rerun:['Scan again','إعادة الفحص'],Review:['Review selected files','مراجعة الملفات المحدّدة'],ReviewHint:['Only complete scans can be cleaned. Permanent deletion needs your confirmation.','لا يمكن تنظيف نتائج فحص غير مكتمل. يتطلّب الحذف النهائي تأكيدك.'],OptionsNote:['Empty items have a separate tab and are not included here.','تُفحص العناصر الفارغة من تبويبها ولا تُحدَّد هنا.'],NotScanned:['Not scanned','لم يُفحص'],Unselected:['No options selected','لم تُحدَّد أي خيارات'],ScanUnavailable:['Windows could not complete this check.','تعذّر على ويندوز إكمال هذا الفحص.'],
  Empty:['Empty items','العناصر الفارغة'],EmptyIntro:['Scan one local folder. Scanning an entire drive is not supported.','افحص مجلدًا محليًا تختاره. لا يشمل الفحص القرص بأكمله.'],Scope:['Folder to scan','المجلد المراد فحصه'],Choose:['Choose a folder','اختيار مجلد'],ChooseHint:['No folder selected','لم يُحدَّد مجلد'],Folder:['Empty folders','المجلدات الفارغة'],File:['Zero-byte files','الملفات بحجم ٠ بايت'],FolderHint:['A folder must contain no entries, including hidden entries.','لا يظهر المجلد إذا كان يحتوي أي عنصر، حتى لو كان مخفيًا.'],FileHint:['A file can be needed even when it contains zero bytes.','قد يحتاج برنامج إلى ملف حتى إن كان حجمه صفر بايت.'],EmptyScan:['Scan folder','فحص المجلد'],EmptyResults:['Scan results','نتائج الفحص'],FolderItem:['Empty folder','مجلد فارغ'],FileItem:['Zero-byte file','ملف بحجم صفر بايت'],NoFindings:['No empty items of the selected types were found.','لم يُعثر على عناصر فارغة من الأنواع المحدّدة.'],NoComplete:['No findings in the part that could be checked.','لم يُعثر على نتائج في الجزء الذي أمكن فحصه.'],
  ReadOnly:['Review only','عرض فقط'],ReadOnlyHint:['No items can be moved or removed here. Windows does not guarantee they will still be empty when moved to the Recycle Bin.','لا يمكن نقل العناصر أو حذفها من هنا. لا يضمن ويندوز بقاءها فارغة حتى لحظة نقلها إلى سلة المحذوفات.'],ScopeBlocked:['Choose an ordinary folder on a local drive. Drive roots, linked folders, and protected locations are excluded.','اختر مجلدًا عاديًا على قرص محلي. لا يشمل الفحص جذر القرص أو المجلدات المرتبطة أو المسارات المحمية.'],Ntfs:['This scan requires a fixed, local NTFS drive.','يتطلّب هذا الفحص قرصًا محليًا ثابتًا بنظام NTFS.'],Checks:['Entries checked','العناصر التي فُحصت'],Protected:['Protected or skipped','المحمية أو المستبعدة'],Unread:['Could not verify','تعذّر التحقّق منها'],Bounded:['The scan reached its limit. Results are incomplete.','بلغ الفحص حدّه؛ النتائج غير مكتملة.'],NoChanges:['No changes were made.','لم تُجرَ أي تغييرات.'],
};
for(const [k,[en,ar]] of Object.entries(CL_TEXT)){window.I18N.en['cl'+k]=en;window.I18N.ar['cl'+k]=ar;}
const cl=k=>T('cl'+k);
const clN=n=>new Intl.NumberFormat(state.lang==='ar'?'ar-EG-u-nu-arab':'en').format(n);
function clPreset(host,applyPreset){
  const panel=h('div',{class:'tw-stack'});host.append(panel);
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
    panel.replaceChildren(twCallout(cl('Preset'),cl('PresetHint')),outcome?h('section',{class:'card tw-panel','aria-live':'polite'},h('b',{},tw('TempOutcome')),twMetrics([[tw('TempDeleted'),clN(outcome.deleted)],[tw('TempDeletedBytes'),twSize(outcome.bytes)],[T('skipped'),clN(other)]]),h('p',{class:'muted'},[['Changed',outcome.changed],['Locked',outcome.locked],['Missing',outcome.missing],['Unread',outcome.unreadable],['Protected',outcome.protectedCount]].filter(([,v])=>v).map(([k,v])=>tw('Temp'+k)+': '+clN(v)).join(' · ')||tw('TempNoSkipped'))):null,error?twError(error):null,h('div',{class:'tw-items cl-options'},rows),
      d?h('section',{class:'card tw-panel'},h('div',{class:'row tw-between'},h('b',{},tw('TempFiles')),twButton(T('cancel'),()=>{detail=null;draw();})),d.error?twError(d):h('div',{class:'tw-items'},d.items.map(x=>twRow(twPath(x.file),new Date(x.modified).toLocaleString(state.lang),h('b',{},twSize(x.bytes))))),!d.error&&d.count>35?h('div',{class:'row'},detail.from>0?twButton(tw('Prev'),()=>files(detail.id,detail.from-35)):null,detail.from+35<d.count?twButton(tw('Next'),()=>files(detail.id,detail.from+35)):null):null):null,
      twCallout('Prefetch',cl('Prefetch')),twBar(wanted.size?cl('PickCount')+': '+clN(wanted.size):cl('Unselected'),cl('OptionsNote'),scanBtn),Object.keys(results).length?twBar(cl('Review'),cl('ReviewHint'),review):null);
  }
  draw();
}
function clEmpty(host){
  const panel=h('div',{class:'tw-stack'});host.append(panel);
  let folder=null, options={folders:false,files:false}, r=null, busy=false, error=null, page=0;
  const setBusy=x=>{busy=x;panel.dataset.clBusy=String(x);draw();};
  const choose=async()=>{if(busy)return;setBusy(true);try{const f=await call('cl:chooseEmptyFolder');if(f?.canceled)return;error=f?.error?f:null;folder=f?.token?f:null;r=null;page=0;}finally{setBusy(false);}};
  const scan=async()=>{if(!folder||busy||!Object.values(options).some(Boolean))return;page=0;r=null;error=null;setBusy(true);try{const x=await call('cl:scanEmpty',folder.token,{...options});if(!Array.isArray(x?.items))error=x||{error:'clScanUnavailable'};else r=x;}finally{setBusy(false);}};
  function draw(){
    const check=(id,label,hint)=>{const row=twRow(cl(label),cl(hint));row.prepend(h('input',{type:'checkbox','aria-label':cl(label),checked:options[id],disabled:busy,'data-cl-item':id,onchange:e=>{options[id]=e.target.checked;r=null;error=null;page=0;draw();panel.querySelector('[data-cl-item="'+id+'"]')?.focus();}}));return row;};
    const pick=twButton(cl('Choose'),choose);pick.disabled=busy;
    const find=twButton(busy?T('analyzing'):cl(r?'Rerun':'EmptyScan'),scan,'');find.disabled=busy||!folder||!Object.values(options).some(Boolean);
    const folders=r?.items.filter(x=>x.kind==='folder').length, batch=r?.items.slice(page*35,(page+1)*35);
    panel.replaceChildren(twBar(cl('Scope'),folder?twPath(folder.root):cl('ChooseHint'),pick),h('div',{class:'tw-items'},check('folders','Folder','FolderHint'),check('files','File','FileHint')),
      twBar(cl('ReadOnly'),cl('ReadOnlyHint'),find),error?twError(error):null,
      r?h('section',{class:'tw-stack','aria-live':'polite'},h('div',{class:'row tw-between'},h('b',{},cl('EmptyResults')),twBadge(cl('NoChanges'))),
        twMetrics([[cl('Folder'),clN(folders)],[cl('File'),clN(r.items.length-folders)],[cl('Checks'),clN(r.checked)]]),
        h('p',{class:'muted'},cl('Protected')+': '+clN(r.protected)+' · '+cl('Unread')+': '+clN(r.unread)),r.partial?twCallout(tw('Partial'),r.limited?cl('Bounded'):cl('Unread'),true):null,
        batch.length?h('div',{class:'tw-items'},batch.map(x=>twRow(twPath(x.relative),cl(x.kind==='folder'?'FolderItem':'FileItem'),twBadge(cl('ReadOnly'))))):h('p',{role:'status'},cl(r.partial?'NoComplete':'NoFindings')),
        r.items.length>35?h('div',{class:'row'},page?twButton(tw('Prev'),()=>{page--;draw();}):null,h('span',{},clN(page+1)+' / '+clN(Math.ceil(r.items.length/35))),(page+1)*35<r.items.length?twButton(tw('Next'),()=>{page++;draw();}):null):null):null);
  }
  draw();
}
