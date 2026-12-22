'use strict';
// Starts the countdown only after Electron has made the window visible.
const q = new URLSearchParams(location.search);
const lang = q.get('lang') === 'ar' ? 'ar' : 'en';
document.documentElement.lang = lang;
document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
document.body.classList.toggle('light', q.get('theme') === 'light');
const t = (key) => I18N[lang][key];
const getNum = (key, min, max) => {
  const raw = q.get(key);
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
};
const initial={secs:getNum('secs',1,1800),mainSecs:getNum('mainSecs',0,1800),postSecs:getNum('postSecs',0,1800),cpuMHz:getNum('cpuMHz',1,20000),ramBytes:getNum('ramBytes',1,Number.MAX_SAFE_INTEGER),speed:q.get('speed'),pending:q.get('loading')==='1',hardwarePending:q.get('loading')==='1'};
const preview = q.get('preview') === '1';
const fmt = (n, opts) => new Intl.NumberFormat(lang, { numberingSystem: lang === 'ar' ? 'arab' : 'latn', ...opts }).format(n);
const missing = t('bootFieldUnavailable');
const duration = (n) => n === null ? missing : t('bootDurationUnit').replace('{n}', fmt(n));
const card = document.querySelector('#card');
card.innerHTML = '<div class="top"><div class="brand"><bdi>B+ Windows Tweaks</bdi></div><span id="sample"></span></div>' +
 '<div class="mid" id="timed"><svg width="105" height="68" viewBox="0 0 105 68" direction="ltr" aria-hidden="true"><path d="M12 50 A40 40 0 0 1 92 50" class="track"/><path id="fill" class="fill"/><line id="needle" x1="52" y1="50"/><circle cx="52" cy="50" r="4" fill="currentColor"/><text class="tick" id="tickMin" x="8" y="66"/><text class="tick" id="tickMax" x="97" y="66" text-anchor="end"/></svg><div><div id="label" class="lbl"></div><div id="seconds" class="num"></div></div></div>' +
 '<div class="unavailable" id="untimed"><b id="pendingLabel"></b><div class="lbl" id="detail"></div></div>' +
 '<div class="metrics"><div><span id="mainLabel"></span><b id="mainSecs"></b></div><div><span id="postLabel"></span><b id="postSecs"></b></div></div>' +
 '<div class="hardware"><div><span id="cpuLabel"></span><b id="cpu"></b></div><div><span id="ramLabel"></span><b id="ram"></b></div></div>' +
 '<div class="btns"><button class="p" id="open"></button><button class="s" id="close"></button></div><div class="foot"><span id="clock"></span><div class="bar" aria-hidden="true"><i id="progress"></i></div></div>';
const set=(id,value)=>{document.getElementById(id).textContent=value;};
const labels={faster:'bootFaster',usual:'bootUsual',slower:'bootSlower'};
const valid=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max?x:null;
function render(d){
 const secs=valid(d.secs,1,1800),hasTime=secs!==null;
 const speed=Object.hasOwn(labels,d.speed)?d.speed:null;
 set('sample',hasTime&&speed?t(labels[speed]):preview?t('bootSample'):'');
 document.querySelector('#sample').dataset.speed=hasTime&&speed||'';
 document.querySelector('#timed').hidden=!hasTime;document.querySelector('#untimed').hidden=hasTime;
 set('label',t(preview?'bootExample':'bootCurrent'));
 set('pendingLabel',t(d.pending?'bootReadingNow':'bootNoTime'));set('detail',t(d.pending?'bootReadingCurrent':'bootNoReading'));
 if(hasTime){
  const ang=Math.PI*(1-Math.min(secs,90)/90);
  const x=n=>(52+n*Math.cos(ang)).toFixed(1),y=n=>(50-n*Math.sin(ang)).toFixed(1);
  document.getElementById('fill').setAttribute('d','M12 50 A40 40 0 0 1 '+x(40)+' '+y(40));
  const needle=document.getElementById('needle');needle.setAttribute('x2',x(32));needle.setAttribute('y2',y(32));
  set('tickMin',fmt(0));set('tickMax',fmt(90)+'+');
  const [lead,unit]=duration(secs).split(' '),suffix=document.createElement('small');suffix.textContent=unit;
  document.getElementById('seconds').replaceChildren(lead,' ',suffix);
 }
 set('mainLabel',t('bootMainPhase'));set('postLabel',t('bootPostPhase'));
 set('mainSecs',duration(hasTime?valid(d.mainSecs,0,secs):null));set('postSecs',duration(hasTime?valid(d.postSecs,0,secs):null));
 const cpu=valid(d.cpuMHz,1,20000),ram=valid(d.ramBytes,1,Number.MAX_SAFE_INTEGER);
 set('cpuLabel',t('bootCpuMax'));set('ramLabel',t('bootRam'));
 set('cpu',cpu===null?(d.hardwarePending?t('bootHardwarePending'):missing):t('bootGHz').replace('{n}',fmt(cpu/1000,{minimumFractionDigits:2,maximumFractionDigits:2})));
 set('ram',ram===null?(d.hardwarePending?t('bootHardwarePending'):missing):t('bootGiB').replace('{n}',fmt(ram/1073741824,{maximumFractionDigits:1})));
}
render(initial);
const bridge=window.api;
bridge.on('boot:data',d=>{if(d&&typeof d==='object')render(d);});
const open = document.querySelector('#open'), close = document.querySelector('#close');
open.textContent = t('bootReviewApps'); close.textContent = t('bootDismiss');
close.onclick = () => bridge.invoke('boot:close');
open.onclick = async () => {
  if (await bridge.invoke('boot:open') === true) await bridge.invoke('boot:close');
  else document.querySelector('#sample').textContent = t('bootOpenFailed');
};
let hovered = false, started = false, timer = null;
card.onmouseenter = () => { hovered = true; };
card.onmouseleave = () => { hovered = false; };
const clock = document.querySelector('#clock'), progress = document.querySelector('#progress');
const SHOW_MS=9000;
const draw = (left) => {
  clock.textContent = t('bootDismissIn').replace('{n}', fmt(Math.ceil(left / 1000)));
  progress.style.width = (left / SHOW_MS * 100) + '%';
};
draw(SHOW_MS);
bridge.on('boot:visible', () => {
  if (started) return;
  started = true;
  let left = SHOW_MS, prev = performance.now();
  timer = setInterval(() => {
    const now = performance.now();
    if (!hovered) left = Math.max(0, left - (now - prev));
    prev = now; draw(left);
    if (!left) { clearInterval(timer); bridge.invoke('boot:close'); }
  }, 100);
});
