// Popup shown a little after sign-in. Auto-hides after 5 seconds; hovering pauses the countdown.
const q = new URLSearchParams(location.search);
const ar = q.get('lang') === 'ar';
document.documentElement.dir = ar ? 'rtl' : 'ltr';
const secs = +q.get('secs') || 0, n = +q.get('n') || 0, names = q.get('names') || '', prev = q.get('prev') === '1';
const tx = ar ? { opened: 'استغرق تشغيل الجهاز', last: 'استغرق آخر تشغيل للجهاز', sec: 'ثانية', fast: 'سريع', mid: 'متوسط', slow: 'بطيء', gone: 'يختفي بعد', s: 'ث', slowP: 'برامج تُبطئ التشغيل', opt: 'تحسين البرامج', close: 'إغلاق' }
  : { opened: 'Your PC started in', last: 'Last time your PC started in', sec: 'sec', fast: 'Fast', mid: 'Medium', slow: 'Slow', gone: 'Hides in', s: 's', slowP: 'programs slow down startup', opt: 'Optimize programs', close: 'Close' };
const cls = secs < 30 ? 'fast' : secs <= 60 ? 'mid2' : 'slow', word = secs < 30 ? tx.fast : secs <= 60 ? tx.mid : tx.slow, col = secs < 30 ? '#4ade80' : secs <= 60 ? '#fbbf24' : '#f87171';
const ang = Math.PI * (1 - Math.min(secs, 90) / 90), cx = 55, cy = 62, r = 45;
const nx = cx + 38 * Math.cos(ang), ny = cy - 38 * Math.sin(ang), ax = cx + r * Math.cos(ang), ay = cy - r * Math.sin(ang);
const big = secs / 90 > 0.5 ? 0 : 0;
document.getElementById('card').innerHTML =
  '<div class="top"><b>B+ Windows Tweaks</b><span id="t"></span></div>' +
  '<div class="mid"><svg width="110" height="70" viewBox="0 0 110 70"><path d="M10 62 A45 45 0 0 1 100 62" fill="none" stroke="#3a4054" stroke-width="9" stroke-linecap="round"/>' +
  '<path d="M10 62 A45 45 0 ' + big + ' 1 ' + ax.toFixed(1) + ' ' + ay.toFixed(1) + '" fill="none" stroke="' + col + '" stroke-width="9" stroke-linecap="round"/>' +
  '<line x1="55" y1="62" x2="' + nx.toFixed(1) + '" y2="' + ny.toFixed(1) + '" stroke="#e8ecf5" stroke-width="3" stroke-linecap="round"/><circle cx="55" cy="62" r="5" fill="#e8ecf5"/></svg>' +
  '<div><div class="lbl">' + (prev ? tx.last : tx.opened) + '</div><div class="num">' + secs + ' <small>' + tx.sec + '</small></div><div class="v ' + cls + '">' + word + '</div></div></div>' +
  (n ? '<div class="sl"></div>' : '') +
  '<div class="btns">' + (n ? '<button class="p" id="o"></button>' : '') + '<button class="s" id="c"></button></div><div class="bar" id="b" style="width:100%"></div>';
if (n) { document.querySelector('.sl').textContent = n + ' ' + tx.slowP + (names ? ' (' + names + ')' : ''); document.getElementById('o').textContent = tx.opt; document.getElementById('o').onclick = async () => { await window.api.invoke('boot:open'); window.api.invoke('boot:close'); }; }
document.getElementById('c').textContent = tx.close; document.getElementById('c').onclick = () => window.api.invoke('boot:close');
let left = 5, hover = false; const T = document.getElementById('t'), B = document.getElementById('b');
document.body.onmouseenter = () => { hover = true; }; document.body.onmouseleave = () => { hover = false; };
function tick() { T.textContent = tx.gone + ' ' + Math.ceil(left) + ' ' + tx.s; B.style.width = (left / 5 * 100) + '%'; }
tick(); setInterval(() => { if (hover) return; left -= 0.1; tick(); if (left <= 0) window.api.invoke('boot:close'); }, 100);
