'use strict';
// Reads the right-click command line. Chromium/Electron move their own switches around (and add some, such as
// --allow-file-access-from-files), so the mode comes from the flag that is present and a path is accepted only when
// it is not a switch and looks like an absolute Windows path (drive letter or \\server\share). argv[0] is the program.
const MODES = { '--force-delete': 'force', '--secure-wipe': 'wipe', '--scan-virus': 'scan' };
const looksPath = (a) => typeof a === 'string' && !a.startsWith('--') && (/^[A-Za-z]:[\\/]/.test(a) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(a) || /^[A-Za-z]:$/.test(a));
function parse(argv) {
  const a = Array.isArray(argv) ? argv.slice(1) : [];
  let mode = null; for (const x of a) if (MODES[x]) { mode = MODES[x]; break; }
  if (!mode) return [];
  const out = [], seen = new Set();
  for (const x of a) { if (looksPath(x) && !seen.has(x)) { seen.add(x); out.push({ mode, path: x }); } }
  return out;
}
module.exports = { parse, looksPath };
