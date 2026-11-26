'use strict';
// Sets the exe icon and version info without wine (pure JS PE resource edit).
const fs = require('fs'), path = require('path');
const ResEdit = require('resedit');
const root = path.join(__dirname, '..');
const exePath = path.join(root, 'dist', 'win-unpacked', 'B+ Windows Tweaks.exe');
const ver = require(path.join(root, 'package.json')).version;
const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath));
const res = ResEdit.NtExecutableResource.from(exe);
const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(root, 'build', 'icon.ico')));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const g = groups[0];
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g ? g.id : 1, g ? g.lang : 1033, ico.icons.map((i) => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
if (vi) {
  const parts = ver.split('.').map(Number);
  vi.setFileVersion(parts[0], parts[1], parts[2], 0, 1033);
  vi.setProductVersion(parts[0], parts[1], parts[2], 0, 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, { FileDescription: 'B+ Windows Tweaks', ProductName: 'B+ Windows Tweaks', CompanyName: 'Bplus Software', LegalCopyright: 'Bplus Software', OriginalFilename: 'B+ Windows Tweaks.exe', InternalName: 'B+ Windows Tweaks' });
  vi.outputToResourceEntries(res.entries);
}
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('icon + version set, groups:', groups.length);
