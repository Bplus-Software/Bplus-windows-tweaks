'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const boot = require('../lib/boot');
const dir = path.join(__dirname, '../renderer');
const tr = vm.runInNewContext(fs.readFileSync(path.join(dir, 'i18n.js'), 'utf8') + '\nwindow.I18N', { window: {} });
// Scan real renderer calls without executing any action. All arguments here
// are ordinary expressions; matching delimiters avoids counting nested calls.
function argumentsOf(s, i) {
  let depth = 1, quoted = '', arg = '', out = [];
  for (; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      arg += c;
      if (c === '\\') arg += s[++i]; else if (c === quoted) quoted = '';
    } else if (c === "'" || c === '"' || c === '`') { quoted = c; arg += c; }
    else if ('([{'.includes(c)) { depth++; arg += c; }
    else if (')]}'.includes(c)) { if (--depth === 0) return [...out, arg.trim()]; arg += c; }
    else if (c === ',' && depth === 1) { out.push(arg.trim()); arg = ''; } else arg += c;
  }
  throw new Error('unterminated confirmation');
}
let calls = 0, clean = 0;
for (const name of fs.readdirSync(dir).filter(n => n.endsWith('.js'))) {
  const src = fs.readFileSync(path.join(dir, name), 'utf8');
  assert.doesNotMatch(src, /Yes, clean|نعم، نظّف/);
  for (const m of src.matchAll(/(?<!function )\bconfirmBox\(/g)) {
    const args = argumentsOf(src, m.index + m[0].length);
    assert.ok(args.length >= 3 && /^T\(/.test(args[2]), name + ':' + src.slice(m.index, m.index + 75));
    const names = new Set();
    for (const mode of ['full','quick']) for (const media of ['SSD','HDD','Unknown'])
      for (const system of [true,false]) for (const n of [0,1]) for (const a of [0,1])
        names.add(vm.runInNewContext(args[2], { T: (k) => k, mode, d:{media}, cur:{system}, drive:{system}, ids:Array(n), apps:Array(a) }));
    assert.ok(names.size);
    for (const key of names) for (const lang of ['en','ar']) assert.ok(tr[lang][key], key + ' in ' + lang);
    if (names.has('cleanSelected')) clean++;
    calls++;
  }
}
assert.equal(calls, 33); assert.equal(clean, 2);
(async () => {
  const ts = '2026-12-16T12:42:00.000Z', bootId = String(Date.parse(ts));
  assert.deepEqual(boot.parseBoot({ LastBoot: ts, EventBoot: ts, BootMs: 27460 }), { bootId, secs: 27 });
  assert.deepEqual(boot.parseBoot({ LastBoot: ts, EventBoot: '2026-12-15T12:42:00Z', BootMs: 2000 }), { bootId, secs: null });
  assert.deepEqual(boot.parseBoot({ LastBoot: ts, EventBoot: ts, BootMs: 0 }), { bootId, secs: null });
  assert.deepEqual(boot.parseBoot({ LastBoot: ts, EventBoot: null, BootMs: 72000 }), { bootId, secs: null });
  assert.deepEqual(boot.parseBoot(null), { bootId: null, secs: null });
  const oldSession = 'S-1-5-5-0-41', session = 'S-1-5-5-0-42';
  const identity = boot.popupIdentity(bootId, session);
  const defaults = { isEnabled: () => true, pause: async () => {}, delays: [0, 1, 1], session: async () => session, now: () => Number(bootId) + 50000 };
  const noTime = { bootId, identity, secs: null }, fresh = { bootId, identity, secs: 17 };
  let count = 0;
  assert.deepEqual(await boot.waitForBoot({ ...defaults, read: async () => (++count === 2 ? fresh : noTime) }), fresh);
  assert.equal(count, 2);
  assert.deepEqual(await boot.waitForBoot({ ...defaults, read: async () => noTime }), noTime);
  assert.deepEqual(await boot.waitForBoot({ ...defaults, read: async () => { throw Error('no log'); } }), { bootId:null, identity:boot.popupIdentity(null,session), secs:null });
  assert.equal(await boot.waitForBoot({ ...defaults, read: async () => fresh, lastShown: { bootId, identity } }), null);
  assert.deepEqual(await boot.waitForBoot({ ...defaults, read: async () => fresh, lastShown: { bootId, identity: boot.popupIdentity(bootId, oldSession) } }), noTime);
  assert.deepEqual(await boot.waitForBoot({ ...defaults, read: async () => fresh, now: () => Number(bootId) + 600001 }), noTime);
  assert.deepEqual(await boot.waitForBoot({ ...defaults, read: async () => fresh, lastShown: { bootId, identity: null } }), noTime);
  assert.deepEqual(await boot.waitForBoot({ ...defaults, session: async () => null, read: async () => fresh, lastShown: { bootId, identity: null } }), {bootId, identity:null, secs:null});
  count = 0;
  assert.equal(await boot.waitForBoot({ ...defaults, isEnabled: () => count === 0, read: async () => { count++; return fresh; } }), null);
  const exe = 'C:\\Program Files\\B+ Windows Tweaks\\B+ Windows Tweaks.exe';
  assert.equal(boot.isPopupRunEntry({ id: 'HKCU|BPLUSWINDOWSTWEAKSBOOTPOPUP' }), true);
  assert.equal(boot.isPopupRunEntry({ id: 'HKLM|BplusWindowsTweaksBootPopup' }), false);
  assert.equal(boot.isPopupRunEntry({ id: 'FOLDER_USER|BplusWindowsTweaksBootPopup' }), false);
  assert.equal(boot.isPopupRunEntry({ id: 'HKCU|BplusWindowsTweaksBootPopup2' }), false);
  assert.equal(boot.isPopupRunEntry(null), false);
  const command = boot.bootCommand(exe);
  const reg = (raw) => boot.registrationState(raw, exe);
  assert.equal(reg({ ok: true, command, approved: 2 }), 'registered');
  assert.equal(reg({ ok: true, command, approved: 3 }), 'disabled');
  assert.equal(reg({ ok: true, command }), 'registered');
  assert.equal(reg({ ok: true, command, approved: 'invalid' }), 'unknown');
  assert.equal(reg({ ok: true, command: '' }), 'mismatch');
  assert.equal(reg({ ok: true, command: null }), 'missing');
  assert.equal(reg(null), 'unknown');
  console.log('Boot freshness, duplicate, fallback, opt-out, Windows registration states, and', calls, 'bilingual confirmation call sites OK');
})().catch((e) => { console.error(e); process.exitCode = 1; });
