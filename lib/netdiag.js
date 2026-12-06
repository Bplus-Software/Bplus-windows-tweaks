'use strict';
// Internet speed test and problem finder. Read-only: it measures and reports; fixes run only when the user presses a button.
// Speed server: Cloudflare (speed.cloudflare.com), free, no account. Data use is capped: at most ~20 MB down + ~8 MB up.
const win = require('./win');

const HOST = 'https://speed.cloudflare.com';
const DOWN_CAP = 20 * 1024 * 1024, UP_CAP = 8 * 1024 * 1024, DOWN_MS = 9000, UP_MS = 7000;
const UA = { 'User-Agent': 'Bplus-Windows-Tweaks' };

const median = (a) => { const s = a.filter((x) => typeof x === 'number').sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

// 1) adapter, router, DNS servers, Wi-Fi signal, VPN / proxy. Read-only.
const ADAPTER_PS = String.raw`$ErrorActionPreference='SilentlyContinue'
$r=Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object RouteMetric | Select-Object -First 1
$idx=$r.ifIndex; $ad=Get-NetAdapter -InterfaceIndex $idx
$dns=@((Get-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv4).ServerAddresses)
$wifi=$null
if($ad.InterfaceDescription -match 'Wi-?Fi|Wireless|802\.11|WLAN'){ foreach($l in @(netsh wlan show interfaces)){ if($l -match '(\d+)\s*%'){ $wifi=[int]$Matches[1]; break } } }
$vpn=(@(Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.InterfaceDescription -match 'TAP|WireGuard|VPN|Wintun|OpenVPN|AnyConnect|Fortinet|NordLynx|Tunnel' }).Count -gt 0)
$px=(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings').ProxyEnable -eq 1
[pscustomobject]@{Gateway=[string]$r.NextHop;Name=[string]$ad.Name;Link=[string]$ad.LinkSpeed;Wifi=$wifi;Dns=@($dns);Vpn=[bool]$vpn;Proxy=[bool]$px;Up=[bool]($ad -ne $null)}`;
async function adapter() {
  const r = await win.psJson(ADAPTER_PS, { timeout: 20000 });
  if (!r) return { up: false, dns: [] };
  return { up: !!r.Up && !!r.Gateway, gateway: r.Gateway || '', name: r.Name || '', link: r.Link || '', wifi: r.Wifi == null ? null : r.Wifi, dns: [].concat(r.Dns || []), vpn: !!r.Vpn, proxy: !!r.Proxy };
}

// 2) ping with the .NET Ping class (no text parsing, works on any Windows language)
function pingPs(host, n) {
  return String.raw`$ErrorActionPreference='SilentlyContinue'; $p=New-Object System.Net.NetworkInformation.Ping; $t=@(); $lost=0
for($i=0;$i -lt ${n};$i++){ $x=$p.Send('${host}',1500); if($x.Status -eq 'Success'){ $t+=[int]$x.RoundtripTime } else { $lost++ }; Start-Sleep -Milliseconds 120 }
[pscustomobject]@{Sent=${n};Lost=$lost;Times=@($t)}`;
}
async function ping(host, n) {
  if (!/^[0-9.]+$/.test(host)) return { sent: n, lost: n, times: [] };
  const r = await win.psJson(pingPs(host, n), { timeout: 40000 });
  if (!r) return { sent: n, lost: n, times: [], unread: true }; // PowerShell gave no answer: this is NOT proof that the network is down
  return { sent: r.Sent, lost: r.Lost, times: [].concat(r.Times == null ? [] : r.Times) };
}
function pingStats(p) {
  const t = p.times; if (!t.length) return { loss: 100, avg: null, jitter: null };
  const avg = t.reduce((a, b) => a + b, 0) / t.length;
  let j = 0; for (let i = 1; i < t.length; i++) j += Math.abs(t[i] - t[i - 1]); j = t.length > 1 ? j / (t.length - 1) : 0;
  return { loss: Math.round((p.lost / p.sent) * 1000) / 10, avg: round1(avg), jitter: round1(j) };
}

// 3) DNS speed: ask each server directly (bypasses the Windows cache). Read-only.
function dnsPs(servers) {
  return String.raw`$ErrorActionPreference='SilentlyContinue'
$names='cloudflare.com','wikipedia.org','microsoft.com'; $out=@()
foreach($s in @(${servers.map((x) => "'" + x + "'").join(',')})){ $ms=@(); $fail=0
  foreach($n in $names){ $sw=[Diagnostics.Stopwatch]::StartNew(); $r=Resolve-DnsName -Name $n -Server $s -Type A -DnsOnly -QuickTimeout -ErrorAction SilentlyContinue; $sw.Stop(); if($r){ $ms+=[int]$sw.ElapsedMilliseconds } else { $fail++ } }
  $out+=[pscustomobject]@{Server=$s;Ms=@($ms);Fail=$fail} }
$out`;
}
async function dnsSpeed(current) {
  const cur = current.filter((x) => /^[0-9.]+$/.test(x)).slice(0, 2);
  const servers = [...cur, '1.1.1.1', '8.8.8.8'].filter((v, i, a) => a.indexOf(v) === i);
  const r = await win.psJson(dnsPs(servers), { timeout: 45000 });
  const arr = r == null ? [] : Array.isArray(r) ? r : [r];
  return arr.map((x) => ({ server: x.Server, ms: median([].concat(x.Ms == null ? [] : x.Ms)), fail: x.Fail, current: cur.includes(x.Server) }));
}

// 4) speed (Node fetch). Capped by bytes and by time.
async function httpLatency(signal) {
  const t = [];
  for (let i = 0; i < 6; i++) {
    if (signal.aborted) break;
    const s = process.hrtime.bigint();
    try { const res = await fetch(HOST + '/__down?bytes=0', { headers: UA, cache: 'no-store', signal }); await res.arrayBuffer(); t.push(Number(process.hrtime.bigint() - s) / 1e6); } catch (e) { break; }
  }
  return t.length > 1 ? round1(median(t.slice(1))) : t.length ? round1(t[0]) : null;
}
async function download(signal, onBytes) {
  let total = 0; const t0 = Date.now(); const ctl = new AbortController();
  const stop = () => ctl.abort(); signal.addEventListener('abort', stop);
  const timer = setTimeout(stop, DOWN_MS);
  const worker = async () => {
    try {
      const res = await fetch(HOST + '/__down?bytes=' + (DOWN_CAP / 2), { headers: UA, cache: 'no-store', signal: ctl.signal });
      if (!res.ok) return;
      const rd = res.body.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; total += value.length; onBytes(total, Date.now() - t0); if (total >= DOWN_CAP) { ctl.abort(); break; } }
    } catch (e) { /* aborted by cap or timer */ }
  };
  await Promise.all([worker(), worker()]);
  clearTimeout(timer); signal.removeEventListener('abort', stop);
  const ms = Math.max(1, Date.now() - t0);
  return { bytes: total, mbps: total ? round1((total * 8) / (ms / 1000) / 1e6) : null };
}
async function upload(signal, onBytes) {
  const chunk = Buffer.alloc(1024 * 1024, 0x61); let total = 0; const t0 = Date.now();
  while (total < UP_CAP && Date.now() - t0 < UP_MS && !signal.aborted) {
    try { const res = await fetch(HOST + '/__up', { method: 'POST', headers: { ...UA, 'Content-Type': 'application/octet-stream' }, body: chunk, signal }); await res.arrayBuffer(); if (!res.ok) break; total += chunk.length; onBytes(total, Date.now() - t0); } catch (e) { break; }
  }
  const ms = Math.max(1, Date.now() - t0);
  return { bytes: total, mbps: total ? round1((total * 8) / (ms / 1000) / 1e6) : null };
}

// Turns the numbers into findings: key, level (ok / wr / bd) and value. The page writes the text.
function judge(d) {
  const f = [];
  const ad = d.adapter;
  if (!ad.up) f.push({ k: 'noLink', l: 'bd' });
  else if (!(d.gw && d.gw.unread)) f.push({ k: 'router', l: d.gw.stats.loss > 0 || (d.gw.stats.avg != null && d.gw.stats.avg > 30) ? (d.gw.stats.loss >= 20 || d.gw.stats.avg == null ? 'bd' : 'wr') : 'ok', v: d.gw.stats.avg });
  const internet = d.net.stats.loss < 100;
  f.push({ k: 'internet', l: internet ? 'ok' : 'bd' });
  f.push({ k: 'loss', l: !internet ? 'bd' : d.net.stats.loss >= 5 ? 'bd' : d.net.stats.loss >= 2 ? 'wr' : 'ok', v: d.net.stats.loss });
  const cur = (d.dns || []).filter((x) => x.current), best = (d.dns || []).filter((x) => !x.current && x.ms != null).sort((a, b) => a.ms - b.ms)[0];
  const curMs = cur.length ? Math.min(...cur.map((x) => (x.ms == null ? 9999 : x.ms))) : null;
  if (cur.length) f.push({ k: 'dns', l: curMs === 9999 ? 'bd' : curMs > 300 ? 'bd' : curMs > 100 && best && best.ms * 2 < curMs ? 'wr' : 'ok', v: curMs === 9999 ? null : curMs, best: best ? best.ms : null });
  if (ad.wifi != null) f.push({ k: 'wifi', l: ad.wifi < 40 ? 'bd' : ad.wifi < 60 ? 'wr' : 'ok', v: ad.wifi });
  f.push({ k: 'ping', l: d.ping == null ? 'bd' : d.ping > 150 ? 'bd' : d.ping > 80 ? 'wr' : 'ok', v: d.ping });
  if (d.speed.down != null) f.push({ k: 'down', l: d.speed.down < 3 ? 'bd' : d.speed.down < 10 ? 'wr' : 'ok', v: d.speed.down });
  f.push({ k: 'proxy', l: ad.proxy || ad.vpn ? 'wr' : 'ok', proxy: ad.proxy, vpn: ad.vpn });
  const needReset = f.some((x) => (x.k === 'internet' || x.k === 'noLink') && x.l === 'bd');
  const dnsBad = f.some((x) => x.k === 'dns' && x.l !== 'ok');
  return { findings: f, rec: { flush: dnsBad || needReset, cloudflare: dnsBad, reset: needReset } };
}

let cur = null;
function abort() { if (cur) cur.abort(); return !!cur; }

// Runs the whole test. onProgress({ step: 'adapter'|'ping'|'dns'|'speed', state: 'run'|'done', pct }).
async function run(onProgress = () => {}) {
  if (!win.isWin) return { ok: false, error: 'Windows only' };
  if (cur) return { ok: false, error: 'busy' };
  const ctl = new AbortController(); cur = ctl; const sig = ctl.signal;
  const d = { at: Date.now() };
  try {
    onProgress({ step: 'adapter', state: 'run', pct: 0.02 });
    d.adapter = await adapter(); onProgress({ step: 'adapter', state: 'done', pct: 0.08 });
    if (sig.aborted) return { ok: false, error: 'stopped' };
    onProgress({ step: 'ping', state: 'run', pct: 0.1 });
    const [gw, net] = await Promise.all([d.adapter.gateway ? ping(d.adapter.gateway, 10) : Promise.resolve({ sent: 10, lost: 10, times: [] }), ping('1.1.1.1', 20)]);
    d.gw = { stats: pingStats(gw), unread: !!gw.unread }; d.net = { stats: pingStats(net), unread: !!net.unread };
    if (net.unread) { const hl = await httpLatency(sig); if (hl != null) d.net = { stats: { loss: 0, avg: hl, jitter: null }, unread: true }; } // the ping could not be read: ask the speed server instead of declaring "no internet"
 d.ping = d.net.stats.avg; d.jitter = d.net.stats.jitter; d.loss = d.net.stats.loss;
    onProgress({ step: 'ping', state: 'done', pct: 0.25 });
    if (sig.aborted) return { ok: false, error: 'stopped' };
    onProgress({ step: 'dns', state: 'run', pct: 0.27 });
    d.dns = d.net.stats.loss < 100 ? await dnsSpeed(d.adapter.dns) : [];
    onProgress({ step: 'dns', state: 'done', pct: 0.4 });
    if (sig.aborted) return { ok: false, error: 'stopped' };
    d.speed = { down: null, up: null, bytes: 0, http: null };
    if (d.net.stats.loss < 100) {
      onProgress({ step: 'speed', state: 'run', pct: 0.42, phase: 'latency' });
      d.speed.http = await httpLatency(sig);
      onProgress({ step: 'speed', state: 'run', pct: 0.46, phase: 'down' });
      const dn = await download(sig, (b, ms) => onProgress({ step: 'speed', state: 'run', pct: 0.46 + 0.3 * Math.min(1, Math.max(b / DOWN_CAP, ms / DOWN_MS)), phase: 'down', mbps: ms > 500 ? round1((b * 8) / (ms / 1000) / 1e6) : null }));
      d.speed.down = dn.mbps; d.speed.bytes += dn.bytes;
      if (!sig.aborted) {
        onProgress({ step: 'speed', state: 'run', pct: 0.77, phase: 'up' });
        const up = await upload(sig, (b, ms) => onProgress({ step: 'speed', state: 'run', pct: 0.77 + 0.22 * Math.min(1, Math.max(b / UP_CAP, ms / UP_MS)), phase: 'up', mbps: ms > 500 ? round1((b * 8) / (ms / 1000) / 1e6) : null }));
        d.speed.up = up.mbps; d.speed.bytes += up.bytes;
      }
    }
    onProgress({ step: 'speed', state: 'done', pct: 1 });
    if (sig.aborted) return { ok: false, error: 'stopped' };
    if (d.ping == null && d.speed.http != null) d.ping = d.speed.http;
    const j = judge(d);
    return { ok: true, at: d.at, link: d.adapter.wifi != null ? 'wifi' : 'eth', wifi: d.adapter.wifi, linkSpeed: d.adapter.link, down: d.speed.down, up: d.speed.up, ping: d.ping, jitter: d.jitter, loss: d.loss, gwMs: d.gw.stats.avg, dns: d.dns, dnsCurrent: d.adapter.dns, findings: j.findings, rec: j.rec, mb: Math.round(d.speed.bytes / 1048576) };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  } finally { cur = null; }
}

module.exports = { run, abort, judge, pingStats, median, HOST, DOWN_CAP, UP_CAP };
