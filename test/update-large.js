'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const { createHash } = require('node:crypto');
const win = require('../lib/win');
const tools = require('../lib/tools');
const updater = require('../lib/updater');
const clean = require('../lib/clean');

async function winget() {
  const realRun = win.run, realStream = win.stream;
  try {
    win.run = async () => ({ ok: false, code: 7, out: '', err: 'Source connection failed' });
    assert.deepEqual(await tools.wingetList(), { error: 'swListFailed', code: '0x00000007', detail: 'Source connection failed' });
    win.run = async () => ({ ok: true, code: 0, out: 'unrecognized table output', err: '' });
    assert.equal((await tools.wingetList()).error, 'swListFailed');
    win.run = async () => ({ ok: true, code: 0, out: 'No installed package found matching input criteria.', err: '' });
    assert.deepEqual(await tools.wingetList(), { items: [] });
    win.run = async () => ({ ok: false, code: -1978335189 });
    assert.deepEqual(await tools.wingetList(), { items: [] });
    win.run = async () => ({ ok: false, code: 'ENOENT' });
    assert.equal((await tools.wingetList()).missing, true);
    const p = [];
    win.stream = async (name, args, emit) => {
      assert.equal(name, 'winget.exe'); assert.ok(args.includes('--exact')); assert.ok(args.includes('--silent'));
      emit('Found Example [Example.Sample]');
      emit('Downloading https://undisclosed.invalid/signed-token');
      emit('\x1b[2K  ███  7.2 MB / 13.1 MB');
      emit('  ██  54%');
      emit('Successfully verified installer hash');
      emit('Starting package install...');
      emit('Native progress is unavailable');
      emit('Install failed with exit code 1603', 'stderr');
      emit('Other trailing status', 'stdout');
      return { ok: false, code: 1603 };
    };
    const failed = await tools.wingetUpgrade('Example.Sample', (e) => p.push(e));
    assert.deepEqual(failed, { ok: false, status: 'failed', code: '0x00000643', msg: 'Install failed with exit code 1603' });
    assert.deepEqual(p.slice(0, 7), [{ phase: 'starting' }, { phase: 'preparing', text: 'Found Example [Example.Sample]' }, { phase: 'download' }, { phase: 'download', amount: '7.2 MB / 13.1 MB', estimate: 55 }, { phase: 'download', pct: 54 }, { phase: 'verify', text: 'Successfully verified installer hash' }, { phase: 'install', text: 'Starting package install...' }]);
    assert.equal(p[7].pct, undefined);
    assert.ok(!JSON.stringify(p).includes('signed-token'));
    assert.equal(tools.wingetProgress('Installer failed (100% fake)', 'install').pct, undefined);
    assert.equal(tools.wingetProgress(' 101% ', 'install').pct, undefined);
    assert.equal(tools.wingetProgress('512 MB / 1 GB', 'download').estimate, 50);
    assert.equal(tools.wingetProgress('512 MB / 1 GB', 'preparing').estimate, undefined);
    assert.equal(tools.wingetProgress('1024 KB / 1 MB', 'download').estimate, 99);
    assert.equal(tools.wingetProgress('\\', 'starting'), null);
    win.stream = async () => { throw Error('must not call WinGet'); };
    assert.equal((await tools.wingetUpgrade('invalid id')).code, 'BAD_ID');
    for (const [code, status] of [[0,'done'], ['TIMEOUT','timeout'], ['ENOENT','missing'], [-1978335189,'noUpdate'], [-1978334967,'restart'], [-1978334966,'restartRetry'], [-1978334965,'restarting']]) {
      win.stream = async () => ({ ok: code === 0, code });
      assert.equal((await tools.wingetUpgrade('Example.Sample')).status, status);
    }
  } finally { win.run = realRun; win.stream = realStream; }
  // Real stream framing: split UTF-8 and CR-delimited redraws, stderr interleaved before stdout finishes.
  const lines = [];
  const run = await win.stream(process.execPath, ['-e', "const b=Buffer.from('█ 42%\\r');process.stdout.write(b.subarray(0,1));setTimeout(()=>process.stderr.write('separate error\\n'),20);setTimeout(()=>{process.stdout.write(b.subarray(1));process.stdout.write('ok')},55)"], (line, stream) => lines.push([line,stream]), { force: true, timeout: 3000 });
  assert.equal(run.ok, true);
  assert.deepEqual(lines, [['separate error','stderr'],['█ 42%','stdout'],['ok','stdout']]);
}

async function updates(root) {
  const payload = Buffer.from('inert fixture data');
  const rel = { url: 'https://sample.invalid/fixture', name: 'Fixture.exe', sha256: createHash('sha256').update(payload).digest('hex') };
  const opt = { fetchFn: async () => ({ ok: true, headers: new Map(), body: [payload.slice(0, 5), payload.slice(5)] }) };
  const stages = [];
  const observers = { onTransfer: (p) => stages.push(p), onVerify: () => stages.push('verify') };
  await updater.download(rel, path.join(root, 'updates'), undefined, { ...opt, ...observers });
  assert.deepEqual(stages, [{ got: 5, total: null }, { got: payload.length, total: null }, 'verify']);
  stages.length = 0;
  const d = path.join(root, 'retries'); let tries = 0;
  const fetched = await updater.download({ ...rel, size: payload.length }, d, undefined, { ...observers,
    onTry: (n) => stages.push('try:' + n), onRetry: (n) => stages.push('wait:' + n), sleep: async () => {},
    fetchFn: async () => ++tries === 1 ? { ok: true, headers: new Map(), body: [payload.slice(0, 2)] } : opt.fetchFn()
  });
  assert.deepEqual(stages, ['try:1', { got: 2, total: payload.length }, 'verify', 'wait:2', 'try:2', { got: 5, total: payload.length }, { got: payload.length, total: payload.length }, 'verify']);
  assert.deepEqual(await fs.readFile(fetched), payload);
  stages.length = 0;
  await updater.download(rel, d, undefined, { onCacheCheck: () => stages.push('cache'), fetchFn: () => { throw Error('cached installer should not be downloaded twice'); } });
  assert.deepEqual(stages, ['cache']);
  const verifyLaunch = [];
  assert.equal((await updater.installVerified({ file: fetched, sha256: rel.sha256 }, { onVerified: () => verifyLaunch.push('verified'), launch: async () => { verifyLaunch.push('launch'); return { ok: true }; } })).ok, true);
  assert.deepEqual(verifyLaunch, ['verified','launch']);
  await fs.writeFile(fetched, 'broken');
  assert.equal((await updater.installVerified({ file: fetched, sha256: rel.sha256 }, { onVerified: () => assert.fail(), launch: () => assert.fail() })).reason, 'checksum');
}

async function large(root) {
  const home = path.join(root, 'profile'), downloads = path.join(home, 'Downloads'), chosen = path.join(root, 'sample-drive');
  const denied = path.join(chosen, 'denied');
  const f = (p, mb) => fs.open(p, 'w').then(async (fh) => { try { await fh.truncate(mb * 1048576); } finally { await fh.close(); } });
  await fs.mkdir(downloads, { recursive: true }); await fs.mkdir(denied, { recursive: true });
  await f(path.join(downloads, 'default-fixture.dat'), 11);
  await f(path.join(chosen, 'larger-fixture.iso'), 19);
  await f(path.join(chosen, 'medium-fixture.mkv'), 14);
  await f(path.join(chosen, 'small-fixture.txt'), 1);
  const env = { USERPROFILE: home };
  const auto = await clean.bigFiles(10, 100, env);
  assert.equal(auto.files.length, 1); assert.equal(path.basename(auto.files[0].path), 'default-fixture.dat');
  const explicit = await clean.bigFiles(10, 1, env, { roots: [chosen] });
  assert.equal(explicit.total, 2); assert.equal(explicit.files.length, 1); assert.equal(path.basename(explicit.files[0].path), 'larger-fixture.iso');
  assert.equal(typeof explicit.files[0].identity, 'string'); assert.deepEqual(explicit.roots, [chosen]);
  const empty = await clean.bigFiles(100, 100, env, { roots: [chosen] }); assert.equal(empty.info.status, 'empty');
  const missing = await clean.bigFiles(10, 100, env, { roots: [path.join(root, 'missing')] }); assert.equal(missing.info.status, 'unavailable');
  const blocked = Object.assign(Error('test denied'), { code: 'EACCES' });
  const permission = { ...fs, opendir: (d) => d === denied ? Promise.reject(blocked) : fs.opendir(d) };
  const partial = await clean.bigFiles(10, 100, env, { roots: [chosen], api: permission });
  assert.equal(partial.info.status, 'partial'); assert.equal(partial.info.errors, 1); assert.equal(partial.total, 2);
  const stop = await clean.bigFiles(10, 100, env, { roots: [chosen], cancelled: () => true });
  assert.equal(stop.info.status, 'partial'); assert.equal(stop.stopped, true);
  const alias = await clean.bigFiles(10, 100, env, { roots: [chosen], api: { ...fs, realpath: async () => downloads } });
  assert.equal(alias.info.status, 'unavailable'); assert.equal(alias.files.length, 0); assert.equal(alias.info.protected, 1);
}

(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bplus-update-large-'));
  try { await winget(); await updates(root); await large(root); }
  finally { await fs.rm(root, { force: true, recursive: true }); }
  console.log('PASS: WinGet source/stream/outcomes; Tweaks download stage/retry/cache/verification; Large Files scope, bounded results, access failure, and cancellation. All fixtures are inert.');
})().catch(e => { console.error(e); process.exitCode = 1; });
