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
const secs = getNum('secs', 1, Number.MAX_SAFE_INTEGER);
const hasTime = secs !== null;
const preview = q.get('preview') === '1';
const fmt = (n, opts) => new Intl.NumberFormat(lang, { numberingSystem: lang === 'ar' ? 'arab' : 'latn', ...opts }).format(n);
const missing = t('bootFieldUnavailable');
const duration = (n) => n === null ? missing : t('bootDurationUnit').replace('{n}', fmt(n));
const card = document.querySelector('#card');
card.innerHTML = '<div class="top"><div class="brand"><bdi>B+ Windows Tweaks</bdi></div><span id="sample"></span></div>' +
  (hasTime ? '<div class="mid"><svg width="105" height="68" viewBox="0 0 105 68" direction="ltr" aria-hidden="true"><path d="M12 50 A40 40 0 0 1 92 50" class="track"/><path id="fill" class="fill"/><line id="needle" x1="52" y1="50"/><circle cx="52" cy="50" r="4" fill="currentColor"/><text class="tick" id="tickMin" x="8" y="66"/><text class="tick" id="tickMax" x="97" y="66" text-anchor="end"/></svg><div><div id="label" class="lbl"></div><div id="seconds" class="num"></div></div></div>'
    : '<div class="unavailable"><b id="label"></b><div class="lbl" id="detail"></div></div>') +
  '<div class="metrics"><div><span id="mainLabel"></span><b id="mainSecs"></b></div><div><span id="postLabel"></span><b id="postSecs"></b></div></div>' +
  '<div class="hardware"><div><span id="cpuLabel"></span><b id="cpu"></b></div><div><span id="ramLabel"></span><b id="ram"></b></div></div>' +
  '<div class="btns"><button class="p" id="open"></button><button class="s" id="close"></button></div><div class="foot"><span id="clock"></span><div class="bar" aria-hidden="true"><i id="progress"></i></div></div>';
const set = (id, value) => { document.getElementById(id).textContent = value; };
set('sample', preview ? t('bootSample') : '');
set('label', t(hasTime ? (preview ? 'bootExample' : 'bootCurrent') : 'bootNoTime'));
if (hasTime) {
  const ang = Math.PI * (1 - Math.min(secs, 90) / 90);
  const x = (n) => (52 + n * Math.cos(ang)).toFixed(1);
  const y = (n) => (50 - n * Math.sin(ang)).toFixed(1);
  document.getElementById('fill').setAttribute('d', 'M12 50 A40 40 0 0 1 ' + x(40) + ' ' + y(40));
  const needle = document.getElementById('needle');
  needle.setAttribute('x2', x(32)); needle.setAttribute('y2', y(32));
  set('tickMin', fmt(0)); set('tickMax', fmt(90) + '+');
  const value = document.getElementById('seconds');
  const [lead, unit] = duration(secs).split(' ');
  const suffix = document.createElement('small');
  suffix.textContent = unit;
  value.append(lead, ' ', suffix);
} else set('detail', t('bootNoReading'));
set('mainLabel', t('bootMainPhase'));
set('postLabel', t('bootPostPhase'));
set('mainSecs', duration(hasTime ? getNum('mainSecs', 0, secs) : null));
set('postSecs', duration(hasTime ? getNum('postSecs', 0, secs) : null));
const cpuMHz = getNum('cpuMHz', 1, 20000), ramBytes = getNum('ramBytes', 1, Number.MAX_SAFE_INTEGER);
set('cpuLabel', t('bootCpuMax'));
set('ramLabel', t('bootRam'));
set('cpu', cpuMHz === null ? missing : t('bootGHz').replace('{n}', fmt(cpuMHz / 1000, { minimumFractionDigits: 2, maximumFractionDigits: 2 })));
set('ram', ramBytes === null ? missing : t('bootGiB').replace('{n}', fmt(ramBytes / 1073741824, { maximumFractionDigits: 1 })));
const bridge = window.api;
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
const draw = (left) => {
  clock.textContent = t('bootDismissIn').replace('{n}', fmt(Math.ceil(left / 1000)));
  progress.style.width = (left / 50) + '%';
};
draw(5000);
bridge.on('boot:visible', () => {
  if (started) return;
  started = true;
  let left = 5000, prev = performance.now();
  timer = setInterval(() => {
    const now = performance.now();
    if (!hovered) left = Math.max(0, left - (now - prev));
    prev = now; draw(left);
    if (!left) { clearInterval(timer); bridge.invoke('boot:close'); }
  }, 100);
});
