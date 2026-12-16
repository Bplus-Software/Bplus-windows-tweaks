'use strict';
// Starts the countdown only after Electron has made the window visible.
const q = new URLSearchParams(location.search);
const lang = q.get('lang') === 'ar' ? 'ar' : 'en';
document.documentElement.lang = lang;
document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
const t = (key) => I18N[lang][key];
const secs = Number(q.get('secs'));
const hasTime = Number.isFinite(secs) && secs > 0;
const preview = q.get('preview') === '1';
const secText = new Intl.NumberFormat(lang).format(secs);
const card = document.querySelector('#card');
card.innerHTML = '<div class="top"><b>B+ Windows Tweaks</b><span id="sample"></span></div>' +
  (hasTime ? '<div class="mid"><svg width="92" height="59" viewBox="0 0 110 70" aria-hidden="true"><path d="M10 62 A45 45 0 0 1 100 62" class="track"/><path id="fill" class="fill"/><line id="needle" x1="55" y1="62"/><circle cx="55" cy="62" r="5" fill="currentColor"/></svg><div><div id="label" class="lbl"></div><div id="seconds" class="num"></div></div></div>'
    : '<div class="unavailable"><b id="label"></b><div class="lbl" id="detail"></div></div>') +
  '<div class="btns"><button class="p" id="open"></button><button class="s" id="close"></button></div><div class="foot"><span id="clock"></span><div class="bar"><i id="progress"></i></div></div>';
document.querySelector('#sample').textContent = preview ? t('bootSample') : '';
document.querySelector('#label').textContent = t(hasTime ? (preview ? 'bootExample' : 'bootCurrent') : 'bootNoTime');
if (hasTime) {
  const ang = Math.PI * (1 - Math.min(secs, 90) / 90);
  const x = (n) => (55 + n * Math.cos(ang)).toFixed(1);
  const y = (n) => (62 - n * Math.sin(ang)).toFixed(1);
  document.querySelector('#fill').setAttribute('d', 'M10 62 A45 45 0 0 1 ' + x(45) + ' ' + y(45));
  const needle = document.querySelector('#needle');
  needle.setAttribute('x2', x(38)); needle.setAttribute('y2', y(38));
  document.querySelector('#seconds').textContent = t('bootSeconds').replace('{n}', secText);
} else document.querySelector('#detail').textContent = t('bootNoReading');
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
  clock.textContent = t('bootDismissIn').replace('{n}', new Intl.NumberFormat(lang).format(Math.ceil(left / 1000)));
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
