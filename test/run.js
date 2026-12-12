'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const cleaner = require('../lib/clean'), updater = require('../lib/updater');
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-'));
  const E = { TEMP: path.join(root, 'tmp'), LOCALAPPDATA: path.join(root, 'local'), APPDATA: path.join(root, 'roam'), SystemRoot: path.join(root, 'win'), ProgramData: path.join(root, 'pd'), USERPROFILE: path.join(root, 'home') };
  for (const d of [E.TEMP, path.join(E.SystemRoot, 'Temp'), path.join(E.USERPROFILE, 'Downloads'), path.join(E.USERPROFILE, 'Documents'), path.join(E.LOCALAPPDATA, 'Google/Chrome/User Data/Default/Cache')]) fs.mkdirSync(d, { recursive: true });
  const old = (p, size, days) => { fs.writeFileSync(p, Buffer.alloc(size, 1)); const t = new Date(Date.now() - days * 864e5); fs.utimesSync(p, t, t); };
  old(path.join(E.TEMP, 'old.tmp'), 1000, 5);
  old(path.join(E.TEMP, 'fresh.tmp'), 1000, 0);
  fs.mkdirSync(path.join(E.TEMP, 'sub')); old(path.join(E.TEMP, 'sub', 'x.tmp'), 500, 9);
  old(path.join(E.LOCALAPPDATA, 'Google/Chrome/User Data/Default/Cache/data_0'), 2000, 0);
  old(path.join(E.USERPROFILE, 'Downloads', 'setup-old.exe'), 3000, 120);
  old(path.join(E.USERPROFILE, 'Downloads', 'setup-new.exe'), 3000, 3);
  old(path.join(E.USERPROFILE, 'Downloads', 'notes.txt'), 3000, 400);
  const big = Buffer.alloc(1.5 * 1048576, 7);
  fs.writeFileSync(path.join(E.USERPROFILE, 'Downloads', 'a.bin'), big); fs.writeFileSync(path.join(E.USERPROFILE, 'Documents', 'a-copy.bin'), big);
  const t1 = new Date(Date.now() - 5 * 864e5); fs.utimesSync(path.join(E.USERPROFILE, 'Documents', 'a-copy.bin'), t1, t1);
  const keepDifferent = Buffer.alloc(1.5 * 1048576, 8); fs.writeFileSync(path.join(E.USERPROFILE, 'Documents', 'b.bin'), keepDifferent);

  const { items, store } = await cleaner.scan(['clean'], () => {}, E);
  const by = Object.fromEntries(items.map((i) => [i.id, i]));
  assert.strictEqual(by.user_temp.count, 2, 'old temp files only (fresh skipped)');
  assert.strictEqual(by.user_temp.size, 1500);
  assert.strictEqual(by.browser_cache.count, 1);
  assert.strictEqual(by.old_installers.count, 1, 'only >=90d exe');
  assert.strictEqual(by.duplicates.count, 1, 'one duplicate');
  { const dt = cleaner.buildTargets(E).find((x) => x.id === 'duplicates'); const dr = await cleaner.scanDuplicates(dt); assert.strictEqual(dr.groups.length, 1, 'one group'); assert.strictEqual(dr.groups[0].length, 2, 'two identical copies'); assert.ok(dr.groups[0].every((f) => f.size === 1.5 * 1048576)); assert.ok(!dr.groups[0].some((f) => f.path.endsWith('b.bin')), 'same size, different content is never grouped'); }
  assert.ok(store.get('duplicates')[0].path.endsWith('a-copy.bin'), 'older copy is the one removed');
  assert.strictEqual(by.recycle.safety, 'review');

  // clean safe items; trash is injected
  const trashed = [];
  const r = await cleaner.clean(['user_temp', 'browser_cache', 'old_installers', 'duplicates'], store, { E, trash: async (p) => { trashed.push(p); fs.unlinkSync(p); } });
  assert.ok(!fs.existsSync(path.join(E.TEMP, 'old.tmp')));
  assert.ok(fs.existsSync(path.join(E.TEMP, 'fresh.tmp')), 'fresh file kept');
  assert.ok(!fs.existsSync(path.join(E.TEMP, 'sub')), 'empty subfolder pruned');
  assert.ok(fs.existsSync(E.TEMP), 'root kept');
  assert.ok(fs.existsSync(path.join(E.USERPROFILE, 'Downloads', 'setup-new.exe')) && fs.existsSync(path.join(E.USERPROFILE, 'Downloads', 'notes.txt')), 'recent exe and txt untouched');
  assert.strictEqual(trashed.length, 2);
  assert.strictEqual(r.skipped, 0);

  // guard: path outside allowed roots is never deleted
  const outside = path.join(root, 'precious.txt'); fs.writeFileSync(outside, 'x');
  const rr = await cleaner.clean(['user_temp'], new Map([['user_temp', [{ path: outside, size: 1 }]]]), { E });
  assert.ok(fs.existsSync(outside) && rr.skipped === 1, 'guard blocks outside path');
  // shred
  const sf = path.join(root, 's.bin'); fs.writeFileSync(sf, Buffer.alloc(3000000, 1)); await cleaner.shred(sf); assert.ok(!fs.existsSync(sf));

  // updater
  assert.strictEqual(updater.cmp('0.2.0', '0.1.9'), 1); assert.strictEqual(updater.cmp('0.1.0-beta.1', '0.1.0'), -1); assert.strictEqual(updater.cmp('v1.0.0', '1.0.0'), 0);
  const fake = async () => ({ ok: true, json: async () => ([
    { tag_name: 'v0.1.0', prerelease: true, draft: false, assets: [{ name: 'Bplus-Windows-Tweaks-0.1.0-Setup.exe', browser_download_url: 'u1', size: 5 }], body: 'x' },
    { tag_name: 'v0.2.0', prerelease: true, draft: false, assets: [{ name: 'Bplus-Windows-Tweaks-0.2.0-Setup.exe', browser_download_url: 'u2', size: 5 }, { name: 'Setup.exe.blockmap', browser_download_url: 'b' }], body: 'SHA-256: ' + 'a'.repeat(64) }]) });
  let u = await updater.latest('0.1.0', true, fake); assert.ok(u.newer && u.latest.tag === 'v0.2.0' && u.latest.sha256 === 'a'.repeat(64));
  u = await updater.latest('0.1.0', false, fake); assert.ok(!u.latest, 'pre-releases hidden when option off');
  // registry cleaner rules
  const reg = require('../lib/registry'), tl = require('../lib/tools');
  assert.strictEqual(reg.exeOf('"C:\\Program Files\\X\\x.exe" --arg'), 'C:\\Program Files\\X\\x.exe');
  assert.strictEqual(reg.exeOf('C:\\Tools\\a.exe /silent'), 'C:\\Tools\\a.exe');
  assert.strictEqual(reg.exeOf('rundll32.exe foo.dll,Bar'), null, 'relative commands are never judged');
  assert.strictEqual(reg.exeOf('%BPLUS_TEST_UNSET_7D8E5F%\\x.exe'), null, 'unexpanded env is never judged');
  assert.ok(reg.keyAllowed('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'));
  assert.ok(reg.keyAllowed('HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{abc}'));
  for (const bad of ['HKLM\\SYSTEM\\CurrentControlSet\\Services\\x', 'HKCR\\CLSID\\{1}', 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\', 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\..\\..\\..\\SYSTEM', 'HKLM\\Software\\Classes\\.exe']) assert.ok(!reg.keyAllowed(bad), 'blocked: ' + bad);
  assert.strictEqual('C:\\x\\a.exe.FriendlyAppName'.replace(/\.(FriendlyAppName|ApplicationCompany)$/i, ''), 'C:\\x\\a.exe');
  assert.ok(reg.keyAllowed('HKCU\\Software\\Classes\\Applications\\foo.exe') && !reg.keyAllowed('HKCU\\Software\\Classes\\Applications\\') && !reg.keyAllowed('HKCU\\Software\\Classes\\.txt'));
  assert.ok(reg.keyAllowed('HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Installer\\Folders') && !reg.keyAllowed('HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Installer\\UserData'));
  assert.ok(!reg.missing('C:\\nothing.exe'), 'on a PC without that drive, never "missing"');
  // services and tasks classification
  assert.strictEqual(tl.classify('DiagTrack'), 'safe'); assert.strictEqual(tl.classify('SysMain'), 'careful');
  for (const n of ['wuauserv', 'BITS', 'Themes', 'RpcSs', 'WinDefend', 'Dhcp', 'EventLog', 'BrokerInfrastructure', 'CDPUserSvc_1a2b3']) assert.strictEqual(tl.classify(n), 'protected', n);
  assert.strictEqual(tl.taskClass('\\Microsoft\\Windows\\Application Experience\\', 'ProgramDataUpdater'), 'safe');
  assert.strictEqual(tl.taskClass('\\Microsoft\\Windows\\Defrag\\', 'ScheduledDefrag'), 'protected');
  assert.strictEqual(tl.taskClass('\\', 'GoogleUpdateTaskMachineUA'), 'careful');
  const wg = 'Name           Id             Version  Available Source\r\n--------------------------------------------------------\r\nVLC media      VideoLAN.VLC   3.0.18   3.0.20    winget\r\nGit            Git.Git        2.40.0   2.43.0    winget\r\n2 upgrades available.\r\n';
  const pw = tl.parseWinget(wg); assert.strictEqual(pw.length, 2); assert.strictEqual(pw[0].id, 'VideoLAN.VLC'); assert.strictEqual(pw[1].available, '2.43.0');
  assert.deepStrictEqual(tl.parseWinget('garbage'), []);
  assert.ok(!(await tl.serviceSet(root, 'RpcSs', 'disabled')).ok, 'protected service refused');
  assert.ok(!(await tl.serviceSet(root, 'x; calc', 'disabled')).ok, 'bad name refused');
  assert.ok(!(await tl.dnsSet(root, 'evil')).ok); assert.ok(!(await tl.wingetUpgrade('a b; c')).ok); assert.ok(!(await tl.ctxSet(root, 'x', true)).ok);
  const dm = await tl.diskMap(root.replace(/^\//, 'C:\\')); assert.ok(dm.error, 'non-Windows path rejected');
  // disk map on a real folder (posix path accepted only with a drive letter, so test dirSize through a temp tree is skipped)
  // every suggested/careful service has a reason text in both languages
  { global.window = {}; require('../renderer/i18n.js'); const I = window.I18N; const src = fs.readFileSync(path.join(__dirname, '../lib/tools.js'), 'utf8'); const sets = [...src.matchAll(/const (?:SAFE|CAREFUL) = new Set\(\[([^\]]*)\]\)/g)]; assert.strictEqual(sets.length, 2); for (const s of sets) for (const m of s[1].matchAll(/'([^']+)'/g)) { assert.ok(I.en['sv_' + m[1]] && I.ar['sv_' + m[1]], 'reason text for ' + m[1]); assert.ok(tl.hasReason(m[1])); } }
  // streaming helper reports lines
  { const w = require('../lib/win'); const lines = []; const r = await w.stream(process.execPath, ['-e', "console.log('a');console.log('b 50%')"], (l) => lines.push(l), { force: true }); assert.ok(r.ok && lines.join('|') === 'a|b 50%'); }
  
  { // PawnIO optional driver: pinned download, read-only reader, bundled modules
    const pio = require('../lib/pawnio'), crypto = require('crypto');
    assert.ok(/^https:\/\/github\.com\/namazso\/PawnIO\.Setup\/releases\/download\//.test(pio.PINNED.url) && /^[0-9a-f]{64}$/.test(pio.PINNED.sha256), 'pinned official url + sha');
    assert.ok(/ioctl_read_msr/.test(pio.READER) && /ioctl_read_smn/.test(pio.READER) && !/write/i.test(pio.READER.replace(/WriteLine|Win32|Marshal/g, '')), 'reader is read-only');
    const good = Buffer.from('not the real installer');
    const mk = (buf) => async () => ({ ok: true, status: 200, headers: { get: () => String(buf.length) }, body: (async function* () { yield buf; })() });
    await assert.rejects(() => pio.download(() => {}, mk(good)), /Checksum mismatch/, 'wrong file is rejected and removed');
    assert.ok(!fs.existsSync(path.join(os.tmpdir(), 'PawnIO_setup-' + pio.PINNED.version + '.exe')), 'bad download deleted');
    for (const [f, h] of fs.readFileSync(path.join(__dirname, '..', 'assets', 'pawnio', 'SHA256.txt'), 'utf8').trim().split('\n').map((l) => l.split(/\s+/).reverse())) assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '..', 'assets', 'pawnio', f))).digest('hex'), h, 'module ' + f + ' unchanged');
    assert.deepStrictEqual(await pio.status(), { installed: false }, 'not installed off Windows');
    assert.strictEqual((await pio.readTemp()).ok, false);
  }
  { const nd = require('../lib/netdiag'); assert.strictEqual(nd.pingStats({ sent: 10, lost: 10, times: [] }).loss, 100); const j = nd.judge({ adapter: { up: true, wifi: 30, dns: ['1.2.3.4'] }, gw: { stats: { loss: 0, avg: 3 } }, net: { stats: { loss: 0, avg: 20 } }, dns: [{ server: '1.2.3.4', ms: 400, current: true }], ping: 20, speed: { down: 50 } }); assert.ok(j.rec.cloudflare && j.rec.flush && !j.rec.reset); assert.ok(j.findings.find((f) => f.k === 'wifi' && f.l === 'bd')); const r = await nd.run(); assert.strictEqual(r.ok, false, 'not Windows'); }
  { const I = JSON.parse(JSON.stringify((() => { const w = {}; new Function('window', fs.readFileSync(path.join(__dirname, '../renderer/i18n.js'), 'utf8'))(w); return w.I18N; })())); const ks = [...fs.readFileSync(path.join(__dirname, '../lib/netdiag.js'), 'utf8').matchAll(/k: '(\w+)'/g)].map((m) => m[1]); for (const k of new Set(ks)) assert.ok(I.ar['nd_' + k + '_ok'] || I.ar['nd_' + k + '_bd'], 'text for ' + k); for (const k of Object.keys(I.en).filter((x) => /^nd/.test(x))) assert.ok(I.ar[k], 'ar ' + k); }
  { const w = require('../lib/win'), sh = require('../lib/shred'), gd = require('../lib/guard'); const was = w.isWin; w.isWin = true;
    process.env.SystemRoot = 'C:\\Windows'; process.env.USERPROFILE = 'C:\\Users\\Ali';
    for (const bad of ['C:\\', 'C:\\Windows', 'C:\\Windows\\System32\\a.dll', 'C:\\Program Files\\X\\a.exe', 'C:\\Users\\Ali', 'C:\\Users\\Ali\\Documents', 'C:\\Users', 'D:\\', '\\\\srv\\share', 'relative\\x', 'C:\\a*b']) assert.strictEqual(sh.check(bad).ok, false, 'protected: ' + bad);
    for (const good of ['D:\\Downloads\\old', 'C:\\Users\\Ali\\Documents\\x.txt', 'C:\\Users\\Ali\\Downloads\\a\\b']) assert.strictEqual(sh.check(good).ok, true, 'allowed: ' + good);
    assert.strictEqual(sh.check('C:\\Users\\Ali\\AppData\\Roaming\\Bplus\\x', ['C:\\Users\\Ali\\AppData\\Roaming\\Bplus']).reason, 'protSelf');
    const c = gd.classify;
    assert.strictEqual(c({ target: 'C:\\Windows\\System32\\x.exe', exists: false }), null);
    assert.strictEqual(c({ target: 'C:\\Program Files\\A\\a.exe', exists: true, sig: 'NotSigned' }), null);
    assert.strictEqual(c({ target: 'C:\\Users\\Ali\\AppData\\Local\\Temp\\a.exe', exists: true, sig: 'NotSigned' }).cat, 'suspicious');
    assert.strictEqual(c({ target: 'C:\\Users\\Ali\\AppData\\Local\\Teams\\t.exe', exists: true, sig: 'Valid' }), null);
    assert.strictEqual(c({ target: 'C:\\Users\\Ali\\AppData\\Roaming\\m.exe', exists: true, sig: 'NotSigned' }).pre, false);
    assert.strictEqual(c({ target: 'C:\\Users\\Ali\\AppData\\Roaming\\m.exe', exists: false, sig: '' }, () => true).cat, 'broken'); assert.strictEqual(c({ target: 'Z:\\gone\\m.exe', exists: false, sig: '' }, () => false), null);
    assert.strictEqual(c({ target: '', exists: false }), null);
    w.isWin = was;
    // quarantine, restore, delete on real files (host paths)
    const dd = fs.mkdtempSync(path.join(os.tmpdir(), 'qd-')), f = path.join(dd, 'work', 'bad.exe'); fs.mkdirSync(path.dirname(f)); fs.writeFileSync(f, 'x');
    gd._setLast({ items: [{ id: 't1', label: 'bad', cat: 'threat', acts: [{ t: 'file', orig: f }] }] });
    const qr = await gd.quarantine(dd, ['t1']); assert.ok(qr[0].ok && !fs.existsSync(f) && gd.qlist(dd).length === 1);
    assert.ok((await gd.restore(dd, 't1')).ok && fs.existsSync(f) && gd.qlist(dd).length === 0);
    gd._setLast({ items: [{ id: 't1', label: 'bad', cat: 'threat', acts: [{ t: 'file', orig: f }] }] }); await gd.quarantine(dd, ['t1']);
    assert.ok(gd.qdelete(dd, 't1').ok && gd.qlist(dd).length === 0 && fs.readdirSync(path.join(dd, 'quarantine')).every((x) => x === 'manifest.json'));
    assert.deepStrictEqual((await gd.quarantine(dd, ['nope']))[0].ok, false, 'unknown id refused');
    const w2 = path.join(dd, 'wipe'); fs.mkdirSync(path.join(w2, 'sub'), { recursive: true }); fs.writeFileSync(path.join(w2, 'sub', 'a.bin'), Buffer.alloc(2500000, 1)); fs.writeFileSync(path.join(w2, 'b.txt'), 'hello');
    const wr = await sh.secureWipe(w2, 3); assert.ok(wr.ok && wr.files === 2 && !fs.existsSync(w2));
    fs.rmSync(dd, { recursive: true, force: true });
    const I = JSON.parse(JSON.stringify((() => { const ww = {}; new Function('window', fs.readFileSync(path.join(__dirname, '../renderer/i18n.js'), 'utf8'))(ww); return ww.I18N; })())); const src3 = fs.readFileSync(path.join(__dirname, '../renderer/pages3.js'), 'utf8');
    for (const m of src3.matchAll(/T\('(\w+)'\)/g)) assert.ok(I.ar[m[1]] && I.en[m[1]], 'key ' + m[1]);
    for (const k of ['protRoot', 'protSys', 'protProfile', 'protSelf', 'protBad', 'notFound', 'notFixed', 'locked', 'stuck', 'busy', 'partial']) assert.ok(I.ar['fd_' + k], 'fd_' + k);
    for (const k of ['threat', 'broken', 'suspicious', 'unsigned']) assert.ok(I.ar['g_cat_' + k]);
    for (const k of ['on', 'off', 'failed']) assert.ok(I.ar['g_def_' + k]);
  }
  { const mj = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8'), ap = fs.readFileSync(path.join(__dirname, '../renderer/app.js'), 'utf8'); assert.ok(mj.includes("'https://github.com/Bplus-Software'")); assert.ok(!/ko-fi/i.test(mj + ap)); assert.ok(!ap.includes('myApps') && !ap.includes('apps-list'), 'About must not list the apps again (removed on request)'); assert.ok(ap.includes('Basem Helmy')); }
  { // right-click command line: Chromium moves and adds switches, only real absolute paths count
    const fa = require('../lib/fdargs'), P = (a) => JSON.stringify(fa.parse(a));
    assert.strictEqual(P(['C:\\App\\x.exe', '--force-delete', 'D:\\a b\\c.txt']), JSON.stringify([{ mode: 'force', path: 'D:\\a b\\c.txt' }]));
    assert.strictEqual(P(['C:\\App\\x.exe', '--force-delete', '--allow-file-access-from-files', 'D:\\a b\\c.txt']), JSON.stringify([{ mode: 'force', path: 'D:\\a b\\c.txt' }]), 'reordered argv');
    assert.strictEqual(P(['C:\\App\\x.exe', '--allow-file-access-from-files', '--secure-wipe', 'E:\\f.bin', '--no-sandbox']), JSON.stringify([{ mode: 'wipe', path: 'E:\\f.bin' }]));
    assert.strictEqual(P(['C:\\App\\x.exe', '--force-delete', '--allow-file-access-from-files']), '[]', 'a switch is never a path');
    assert.strictEqual(P(['C:\\App\\x.exe', '--force-delete', 'relative\\x.txt']), '[]');
    assert.strictEqual(P(['C:\\App\\x.exe', '--force-delete', '\\\\srv\\share\\a.txt']), JSON.stringify([{ mode: 'force', path: '\\\\srv\\share\\a.txt' }]));
    assert.strictEqual(P(['C:\\App\\x.exe']), '[]'); assert.strictEqual(P(['C:\\App\\x.exe', '--open-startup']), '[]');
    assert.strictEqual(fa.parse(['C:\\App\\x.exe', '--force-delete', 'D:\\a.txt', 'D:\\b.txt']).length, 2);
    const I = JSON.parse(JSON.stringify((() => { const ww = {}; new Function('window', fs.readFileSync(path.join(__dirname, '../renderer/i18n.js'), 'utf8'))(ww); return ww.I18N; })())); const fsrc = fs.readFileSync(path.join(__dirname, '../renderer/fd.js'), 'utf8');
    for (const m of fsrc.matchAll(/T\('(\w+)'\)/g)) assert.ok(I.ar[m[1]] && I.en[m[1]], 'fd key ' + m[1]);
    for (const m of fsrc.matchAll(/'(fdw_\w+)'/g)) assert.ok(I.ar[m[1]] && I.en[m[1]], 'fd key ' + m[1]);
    for (const m of fsrc.matchAll(/'(fd_)' \+/g)) void m; assert.ok(I.ar.fd_stopped);
    const mj = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8'); assert.ok(!mj.includes('fdFromArgv') && mj.includes('openFd(') && /fdw:closeRetry/.test(mj) && /fdw:permanent/.test(mj) && !/fdw:kill/.test(mj));
  }
console.log('ALL TESTS PASSED');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
