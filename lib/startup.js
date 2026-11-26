'use strict';
const fs = require('fs');
const path = require('path');
const win = require('./win');

const RUN = 'Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const APPR = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved';
const sources = [
  { scope: 'HKCU', key: 'HKCU\\' + RUN, appr: 'HKCU\\' + APPR + '\\Run', label: 'Current user' },
  { scope: 'HKLM', key: 'HKLM\\' + RUN, appr: 'HKLM\\' + APPR + '\\Run', label: 'All users', admin: true },
  { scope: 'HKLM32', key: 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run', appr: 'HKLM\\' + APPR + '\\Run32', label: 'All users (32-bit)', admin: true }
];
const folders = () => [
  { scope: 'FOLDER_USER', dir: path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup'), appr: 'HKCU\\' + APPR + '\\StartupFolder', label: 'Startup folder' },
  { scope: 'FOLDER_ALL', dir: path.join(process.env.ProgramData || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'StartUp'), appr: 'HKLM\\' + APPR + '\\StartupFolder', label: 'Startup folder (all users)', admin: true }
];
const isDisabled = (hex) => { const b = parseInt(String(hex).slice(0, 2), 16); return !isNaN(b) && (b & 1) === 1; };

async function list() {
  const out = [];
  const regParts = await Promise.all(sources.map(async (s) => ({ s, vals: (await win.regQuery(s.key)) || {}, appr: (await win.regQuery(s.appr)) || {} })));
  for (const { s, vals, appr } of regParts) {
    for (const [name, v] of Object.entries(vals)) {
      out.push({ id: s.scope + '|' + name, name, command: v.data, source: s.label, admin: !!s.admin, enabled: !(appr[name] && isDisabled(appr[name].data)) });
    }
  }
  const fParts = await Promise.all(folders().map(async (f) => ({ f, appr: (await win.regQuery(f.appr)) || {} })));
  for (const { f, appr } of fParts) {
    let names = [];
    try { names = fs.readdirSync(f.dir).filter((n) => !/^desktop\.ini$/i.test(n)); } catch (e) {}
    for (const n of names) out.push({ id: f.scope + '|' + n, name: n.replace(/\.[^.]+$/, ''), command: path.join(f.dir, n), source: f.label, admin: !!f.admin, enabled: !(appr[n] && isDisabled(appr[n].data)) });
  }
  return out;
}

async function setEnabled(id, enabled) {
  const [scope, name] = id.split('|');
  const s = sources.find((x) => x.scope === scope) || folders().find((x) => x.scope === scope);
  if (!s) return false;
  // only act on entries that really exist (never trust the id blindly)
  const cur = (await list()).find((e) => e.id === id);
  if (!cur) return false;
  const data = (enabled ? '02' : '03') + '0000000000000000000000';
  return win.regSet(s.appr, name, 'REG_BINARY', data);
}

module.exports = { list, setEnabled };
