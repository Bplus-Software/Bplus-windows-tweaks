'use strict';
const VD_TEXT={
 Optimize:['Optimization review','مراجعة التحسينات'],Lead:['Read actual Windows values before applying changes.','راجع إعدادات ويندوز الفعلية قبل إجراء التعديلات.'],History:['Change history','سجل التغييرات'],HistoryHint:['Local actions from this version, not the Windows event log.','إجراءات هذا الإصدار محفوظة محليًا، وهي منفصلة عن سجل أحداث ويندوز.'],NoHistory:['No actions recorded yet.','لم تُسجّل أي إجراءات بعد.'],Details:['Review change','مراجعة التعديل'],Before:['Current value','القيمة الحالية'],After:['Proposed value','القيمة المقترحة'],Confirm:['Continue to confirmation','المتابعة للتأكيد'],Restart:['A new session or restart may be required for visible effects.','قد يلزم تسجيل الدخول من جديد أو إعادة التشغيل حتى يظهر الأثر.'],Policy:['Windows policy or version may override these stored settings.','قد تتجاوز سياسة ويندوز أو إصدارُه هذه القيم المحفوظة.'],Unavailable:['Windows could not verify these readings.','تعذّر التحقّق من هذه القراءات في ويندوز.'],Storage:['Change history could not be safely read or saved. No further changes will be made.','تعذّر قراءة سجل التغييرات أو حفظه بأمان. لن تُجرى تغييرات أخرى.'],Stale:['The values changed or the review expired. Read the current values again.','تغيّرت القيم أو انتهت صلاحية المراجعة. اقرأ القيم الحالية مجددًا.'],Protected:['First turn off display of protected system files in Windows, then try again.','أوقف إظهار ملفات النظام المحمية من ويندوز أولًا، ثم أعد المحاولة.'],ReadOnly:['Read only','عرض فقط'],ReadOnlyWhy:['Reading is supported. This action needs a separately verified recovery path before it can be applied here.','يمكن قراءة هذا الإعداد. يتطلّب تطبيقه هنا طريقة تراجع يمكن التحقّق منها.'],Applied:['Applied and verified','مطبّق وتم التحقّق'],Already:['Already set','معدّ مسبقًا'],External:['Changed externally','تغيّر خارجيًا'],Unknown:['Could not verify','تعذّر التحقّق'],Partial:['Partly matches','مطابق جزئيًا'],Available:['Not applied','غير مطبّق'],Check:['Read again','إعادة القراءة'],NotSet:['Not explicitly set','غير محدّد صراحةً'],Raw:['Recorded values','القيم المسجّلة'],Setting:['Setting','الإعداد'],Undo:['Undo this change','التراجع عن هذا التعديل'],UndoHint:['Restores only values still matching this action; newer edits are kept.','تُستعاد القيم التي ما زالت تطابق هذا الإجراء، وتبقى التغييرات الأحدث دون تعديل.'],Legacy:['Earlier backups','النسخ الاحتياطية السابقة'],LegacyControls:['Earlier advanced controls','عناصر التحكّم المتقدّمة السابقة'],LegacyControlsNote:['These original controls use the earlier Restore backup. They do not have full verification or safe individual undo.','تستخدم عناصر التحكّم الأصلية نسخة التراجع السابقة. لا يتوفّر لها تحقّق كامل أو تراجع فردي آمن.'],LegacyRun:['Review legacy action','مراجعة الإجراء السابق'],LegacyReported:['The earlier action reported completion. Its full effect was not verified.','أبلغ الإجراء السابق عن الاكتمال دون التحقّق من أثره كاملًا.'],LegacyIncomplete:['The earlier action did not report completion. It may still have changed some values.','لم يُبلغ الإجراء السابق عن الاكتمال. ربما غيّر بعض القيم.'],LegacyNote:['Existing backups are still in Restore. Older entries did not record a verified new value and cannot be included in individual safe undo.','تبقى النسخ الاحتياطية القديمة في «الاستعادة». لا تتضمّن قيمًا جديدة مؤكّدة، لذلك لا تدخل في التراجع الفردي الآمن.'],Custom:['Customize Windows','تخصيص ويندوز'],General:['General','عام'],CustomHint:['Personal settings for this Windows account. Opening the page does not change anything.','إعدادات لهذا الحساب في ويندوز. لا تتغيّر القيم عند فتح الصفحة.'],Extensions:['File name extensions','إظهار امتدادات الملفات'],ExtensionsHint:['Show the full file name, including its extension.','عرض اسم الملف كاملًا مع امتداده.'],Hidden:['Ordinary hidden files','إظهار الملفات المخفية العادية'],HiddenHint:['Does not change the separate protected-system-files setting.','لا يغيّر الإعداد المنفصل لإظهار ملفات النظام المحمية.'],Launch:['File Explorer start page','صفحة بدء مستكشف الملفات'],LaunchHint:['Applies when you open a new File Explorer window.','يُطبّق عند فتح نافذة جديدة في مستكشف الملفات.'],Transparency:['Transparency effects','تأثيرات الشفافية'],TransparencyHint:['Changes the appearance of Windows surfaces, not your app theme.','تغيّر مظهر عناصر ويندوز، لا سمة التطبيق.'],ThisPc:['This PC','هذا الكمبيوتر'],Home:['Home or Quick Access','الصفحة الرئيسية أو الوصول السريع'],Other:['Other saved value','قيمة أخرى محفوظة'],Store:['Store apps','تطبيقات المتجر'],StoreHint:['Apps that declare a startup task for this Windows account.','تطبيقات تعلن مهمة لبدء التشغيل في هذا الحساب.'],StoreUnknown:['Windows did not verify whether enabled.','لم يؤكّد ويندوز ما إذا كان التطبيق مفعّلًا.'],StoreButton:['Open Windows Startup settings','فتح إعدادات بدء التشغيل في ويندوز'],StoreNone:['No startup declarations were read from the packages checked.','لم يُعثر على مهام بدء تشغيل في الحِزم التي أمكن فحصها.'],StoreOnly:['Read only in Tweaks','عرض فقط داخل التويكس'],StoreHelp:['Enable or disable startup apps in Windows Settings.','فعّل أو أوقف تطبيقات بدء التشغيل من إعدادات ويندوز.'],Changed:['Verified change','تغيير مؤكّد'],Skipped:['No change needed','لم يلزم تغيير'],Failed:['Did not change','لم تتغيّر القيمة'],Pending:['Verification interrupted','لم يكتمل التحقّق'],StaleStep:['Changed before applying','تغيّر قبل التطبيق'],Restored:['Restored and verified','استُعيد وتم التحقّق'],AlreadyRestored:['Already restored','مستعاد مسبقًا'],PartialUndo:['Some values could not be restored. See the history.','تعذّرت استعادة بعض القيم. راجع السجل.'],HistoryPaged:['Earlier changes','التغييرات الأقدم'],Practical:['Maintenance actions','إجراءات الصيانة'],NeedsConfirmation:['Actual Windows changes are confirmed separately.','يتطلّب تغيير ويندوز تأكيدًا منفصلًا.'],
};
for(const [k,[en,ar]] of Object.entries(VD_TEXT)){window.I18N.en['vd'+k]=en;window.I18N.ar['vd'+k]=ar;}
const vdText=k=>T('vd'+k);
const vdState={applied:'Applied',already:'Already',external:'External',unknown:'Unknown',partial:'Partial',available:'Available'};
const vdOutcome={changed:'Changed',failed:'Failed',skipped:'Skipped',pending:'Pending',stale:'StaleStep',unverified:'Unknown',restored:'Restored',already:'AlreadyRestored',external:'External'};
const vdCustom={extensions:'Extensions',hidden:'Hidden',launch:'Launch',transparency:'Transparency'};
const vdImpact={en:{power_high:'Can increase power use and heat.',power_balanced_battery:'Balances responsiveness and energy use.',visual_fx:'Reduces some Windows animations and visual effects.',game_dvr:'Xbox background clips and capture may stop.',ads_tips:'Reduces Windows suggestions and some Explorer notifications.',bg_apps:'Background notifications and sync can be delayed.',telemetry:'Changes diagnostic-service startup configuration.',sysmain:'Changes how Windows prepares frequently used apps.',indexing:'Search can be slower or show fewer results.',hibernate:'May also affect Fast Startup.'},ar:{power_high:'قد يزيد استهلاك الطاقة والحرارة.',power_balanced_battery:'توازن بين سرعة الاستجابة واستهلاك الطاقة.',visual_fx:'يقلّل بعض الحركات والمؤثرات المرئية في ويندوز.',game_dvr:'قد يتوقّف تسجيل مقاطع الألعاب في الخلفية.',ads_tips:'تقلّ بعض اقتراحات ويندوز وإشعارات مستكشف الملفات.',bg_apps:'قد تتأخر بعض الإشعارات والمزامنة.',telemetry:'يغيّر إعداد بدء تشغيل خدمات التشخيص.',sysmain:'يغيّر طريقة تهيئة ويندوز للتطبيقات كثيرة الاستخدام.',indexing:'قد يصبح البحث أبطأ أو يعرض نتائج أقل.',hibernate:'قد يتأثر بدء التشغيل السريع أيضًا.'}};
const vdName=id=>id.startsWith('custom:')?vdText(vdCustom[id.slice(7)]||'Custom'):id==='power_balanced_battery'?T('p_battery'):T('t_'+id);
const vdStep=(id,key,index)=>{
 const names={visual:['Visual effects','المؤثرات المرئية'],minAnimation:['Minimize animation','حركة تصغير النوافذ'],taskAnimations:['Taskbar animation','حركة شريط المهام'],gameRecording:['Background recording','التسجيل في الخلفية'],appCapture:['App capture','التقاط التطبيقات'],syncAds:['Explorer suggestions','اقتراحات مستكشف الملفات']};
 return names[key]?.[state.lang==='ar'?1:0]||(key.startsWith('SubscribedContent-')||id==='ads_tips'?vdText('Raw')+' '+new Intl.NumberFormat(state.lang).format(index+1):key);
};
function vdValue(id,k,v){
 if(!v||v.type==='Unknown')return vdText('Unknown');if(v.type==='Absent')return vdText('NotSet');
 if(id==='custom:launch')return v.data==='1'?vdText('ThisPc'):v.data==='2'?vdText('Home'):vdText('Other');
 if(id==='custom:extensions')return v.data==='0'?T('toggleOn'):v.data==='1'?T('toggleOff'):vdText('Other');
 if(id==='custom:hidden')return v.data==='1'?T('toggleOn'):v.data==='2'?T('toggleOff'):vdText('Other');
 if(id==='custom:transparency')return v.data==='1'?T('toggleOn'):v.data==='0'?T('toggleOff'):vdText('Other');
 if(id==='bg_apps')return v.data==='1'?T('toggleOff'):v.data==='0'?T('toggleOn'):twPath(v.data);
 if(id==='game_dvr'||id==='ads_tips')return v.data==='0'?T('toggleOff'):v.data==='1'?T('toggleOn'):twPath(v.data);
 if(v.type==='Power')return v.data==='8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'?T('t_power_high'):v.data==='381b4222-f694-41f0-9685-ff5bb260df2e'?T('t_power_balanced_battery'):twPath(v.data);
 return twPath(v.data);
}
function vdReview(id,r,back,apply){
 if(r?.error)return h('section',{class:'card tw-panel'},twError(r),twButton(T('cancel'),back));
 const records=(r?.rows||[]).map((x,i)=>h('div',{class:'vd-value-row'},h('b',{},(r.rows.length===1?vdText('Setting'):vdStep(id,x.key,i))),h('span',{},vdValue(id,x.key,x.before)),h('span',{},vdValue(id,x.key,x.after))));
 const commit=twButton(vdText('Confirm'),apply,'');commit.disabled=!r?.can;
 return h('section',{class:'card tw-panel vd-review','aria-live':'polite'},h('b',{},vdName(id)),h('div',{class:'vd-value-row vd-value-head'},h('span',{},vdText('Raw')),h('span',{},vdText('Before')),h('span',{},vdText('After'))),records,
  h('p',{class:'muted'},vdImpact[state.lang]?.[id]),h('p',{class:'muted'},vdText('Policy')),r?.needsAdmin?h('p',{class:'muted'},T('needsAdmin')):null,r?.readOnly?h('p',{class:'wr'},vdText('ReadOnlyWhy')):null,
  h('p',{class:'muted'},vdText('Restart')),h('div',{class:'row'},twButton(T('cancel'),back),commit));
}
async function vdOptimize(m){
 twHead(m,T('grp_speedG'),T('optTitle'),vdText('Lead'));
 const body=h('div',{class:'tw-stack'});m.append(body);
 let info,busy=false,filter='custom',p=null,result=null,page=0;
 async function refresh(){info=await call('vd:list');if(m.isConnected)draw();}
 async function select(id){if(busy)return;busy=true;p=null;result=null;draw();const r=await call('vd:preview',id);busy=false;p={id,r};draw();}
 async function act(f){if(busy)return;busy=true;draw();const x=await f();busy=false;if(!x?.canceled){p=null;state.dash=null;result=x;await refresh();}else draw();}
 function draw(){
  if(!info){body.replaceChildren(loading());return;}
  if(info.error||!Array.isArray(info.items)){body.replaceChildren(twError(info),twButton(vdText('Check'),refresh));return;}
  const chosen=info.items.filter(x=>(!x.hidden||filter==='battery')&&(filter==='custom'||x.presets?.[filter]));
  const entries=info.history||[], cur=entries.slice(page*12,page*12+12);
  const hist=cur.map(e=>{
    const steps=e.steps||[];const undo=twButton(vdText('Undo'),()=>act(()=>call('vd:undo',e.uid)));undo.disabled=busy||!steps.some(s=>!s.restored&&['changed','unverified','pending'].includes(s.status));
    const status=steps.map(x=>vdText(vdOutcome[x.undo||x.status]||'Unknown'));return twRow(vdName(e.tweak),h('div',{},new Date(e.at).toLocaleString(state.lang),h('div',{},[...new Set(status)].join(' · ')),h('details',{},h('summary',{},vdText('Raw')),steps.map((x,i)=>h('div',{},vdStep(e.tweak,x.key,i),' · ',vdValue(e.tweak,x.key,x.old),' → ',vdValue(e.tweak,x.key,x.target),' · ',status[i])))),undo);
  });
  const opt=chosen.map(t=>{const action=twButton(vdText('Details'),()=>select(t.id));action.disabled=busy;return twRow(vdName(t.id),vdImpact[state.lang]?.[t.id],t.readOnly?twBadge(vdText('ReadOnly')):null,twBadge(vdText(vdState[t.state]||'Unknown'),t.state==='applied'||t.state==='already'?'good':t.state==='external'||t.state==='unknown'?'warning':''),action);});
  const resultSteps=result?.entry?.steps||result?.result;
  const report=result?.error?twError(result):result?.legacy?twCallout(vdText('LegacyControls'),vdText(result.reported?'LegacyReported':'LegacyIncomplete'),true):resultSteps?h('div',{class:'tw-callout',role:'status'},h('b',{},vdText('History')),h('span',{},[...new Set(resultSteps.map(x=>vdText(vdOutcome[x.undo||x.status]||'Unknown')))].join(' · '))):null;
  body.replaceChildren(report,h('div',{class:'vd-columns'},h('section',{class:'vd-column'},h('h2',{},vdText('Optimize')),
    twTabs(['custom','balanced','gaming','battery'].map(x=>[x,T('p_'+x)]),x=>{if(!busy){filter=x;draw();}},filter),p?vdReview(p.id,p.r,()=>{p=null;draw();},()=>act(()=>call('vd:apply',p.r.token))):null,h('div',{class:'tw-items'},opt)),
    h('section',{class:'vd-column'},h('h2',{},vdText('History')),h('p',{class:'muted'},vdText('HistoryHint')),
      hist.length?h('div',{class:'tw-items'},hist):h('p',{class:'muted'},vdText('NoHistory')),h('p',{class:'muted'},vdText('UndoHint')),
      entries.length>12?h('div',{class:'row'},page?twButton(tw('Prev'),()=>{page--;draw();}):null,(page+1)*12<entries.length?twButton(tw('Next'),()=>{page++;draw();}):null):null,twBar(vdText('Legacy'),vdText('LegacyNote'),twButton(T('restoreTitle'),()=>go('restore'))))),
    h('details',{class:'card tw-panel'},h('summary',{},vdText('LegacyControls')),h('p',{class:'muted'},vdText('LegacyControlsNote')),h('div',{class:'tw-items'},info.items.filter(x=>x.readOnly).map(t=>{const b=twButton(vdText('LegacyRun'),()=>act(()=>call('vd:legacy',t.id)));b.disabled=busy;return twRow(vdName(t.id),vdImpact[state.lang]?.[t.id],b);}))),
    h('section',{class:'vd-column'},h('h2',{},vdText('Practical')),h('div',{class:'tw-items'},['trim','dns'].map(a=>{const b=twButton(T('run'),async()=>{b.disabled=true;try{const r=await runJob(T('a_'+a),()=>call('opt:action',a));if(r)toast(r.msg||(r.ok?T('ok'):T('failed')),9000);}finally{b.disabled=false;}});return twRow(T('a_'+a),'',b);}))));
 }
 await refresh();
}
function vdSettings(m,general){
 const tabs=h('div',{class:'row vd-settings-tabs'}),content=h('section',{});let active=null;
 function open(key){if(active===key)return;active=key;tabs.replaceChildren(twTabs([['general',vdText('General')],['custom',vdText('Custom')]],open,key));const pane=h('div',{});content.replaceChildren(pane);void (key==='general'?general(pane):vdPersonal(pane));const head=pane.querySelector('header,h1');if(head)head.after(tabs);else pane.prepend(tabs);}
 m.append(content);open('general');
}
async function vdPersonal(m){
 twHead(m,T('setTitle'),vdText('Custom'),vdText('CustomHint'));
 const body=h('div',{class:'tw-stack'});m.append(body);
 let info,p=null,busy=false,result=null;
 const refresh=async()=>{info=await call('vd:custom');if(m.isConnected)draw();};
 const stage=async(id,v)=>{if(busy||!v)return;busy=true;result=null;draw();const key='custom:'+id;const r=await call('vd:preview',key,v);p={id:key,r};busy=false;draw();};
 function draw(){
  if(!info){body.replaceChildren(loading());return;}
  if(!Array.isArray(info.items)){body.replaceChildren(twError(info),twButton(vdText('Check'),refresh));return;}
  body.replaceChildren(result?.error?twError(result):result?.entry?h('p',{role:'status',class:'muted'},[...new Set(result.entry.steps.map(x=>vdText(vdOutcome[x.status]||'Unknown')))].join(' · ')):null,
   h('div',{class:'tw-items'},info.items.map(x=>{
    const name=vdText(vdCustom[x.id]||'Custom'), supported=x.type!=='Unknown';
    const read={type:x.type,data:x.value};
    const select=h('select',{'aria-label':name,disabled:busy||!supported,onchange:e=>stage(x.id,e.target.value)},x.options.includes(x.value)?null:h('option',{value:'',selected:true,disabled:true},vdValue('custom:'+x.id,x.id,read)),x.options.map(v=>h('option',{value:v,selected:v===x.value},vdValue('custom:'+x.id,x.id,{type:'DWord',data:v}))));
    return twRow(name,vdText((vdCustom[x.id]||'Custom')+'Hint'),select);
   })),p?vdReview(p.id,p.r,()=>{p=null;draw();},async()=>{if(busy)return;busy=true;draw();const r=await call('vd:apply',p.r.token);busy=false;if(r?.canceled){draw();return;}result=r;p=null;await refresh();}):null,
   twCallout(vdText('NeedsConfirmation'),vdText('CustomHint')),h('div',{class:'row'},twButton(vdText('Check'),refresh)));
 }
 draw();await refresh();
}
async function vdStartup(m,base){
 const tabs=h('div',{class:'row vd-start-tabs'}),content=h('section',{}),current=h('div',{}),packed=h('div',{class:'tw-stack'});m.append(tabs,content);
 let filter='all',load=null;
 const draw=()=>{
  tabs.replaceChildren(twTabs([['all',tw('All')],['store',vdText('Store')]],x=>{if(x!==filter){filter=x;draw();if(x==='store'&&!load)void get();}},filter));
  content.replaceChildren(filter==='all'?current:packed);
  if(filter==='all')return;
  if(!load){packed.replaceChildren(loading());return;}
  const start=twButton(vdText('StoreButton'),async()=>{const r=await call('vd:startupSettings');if(r!==true)toast(vdText('Unavailable'));},'');
  packed.replaceChildren(twCallout(vdText('Store'),vdText('StoreHint')),load.error?twError(load):null,load.partial?twCallout(tw('Partial'),vdText('Unavailable'),true):null,
    load.items?.length?h('div',{class:'tw-items'},load.items.map(x=>twRow(x.name,h('span',{},twPath(x.family),' · ',vdText('StoreUnknown')),twBadge(vdText('Unknown'))))):!load.error?h('p',{class:'muted'},vdText('StoreNone')):null,
    twBar(vdText('StoreOnly'),vdText('StoreHelp'),twButton(vdText('Check'),get),start));
 };
 async function get(){load=null;draw();load=await call('vd:startup');if(!load)load={error:'vdUnavailable'};draw();}
 draw();await base(current,true);
}
