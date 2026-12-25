// Run before publishing: node release.mjs
// Gives the app a new version number and records a fingerprint of every file in sw.js,
// so a phone never installs an update that is damaged or half old and half new.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
export const print = f => createHash('sha256').update(fs.readFileSync(new URL(f, import.meta.url))).digest('hex');
export const readList = () => JSON.parse(fs.readFileSync(new URL('sw.js', import.meta.url), 'utf8').match(/const FILES = (\{[^}]*\})/)[1]);
if (process.argv[1]?.endsWith('release.mjs')) {
  const at = new URL('sw.js', import.meta.url), old = fs.readFileSync(at, 'utf8'), list = readList();
  const changed = Object.keys(list).filter(f => list[f] !== print(f));
  if (!changed.length) console.log('Nothing changed.');
  else {
    for (const f of changed) list[f] = print(f);
    const v = +old.match(/land-map-(\d+)'/)[1] + 1;
    fs.writeFileSync(at, old.replace(/land-map-\d+'/, `land-map-${v}'`).replace(/const FILES = \{[^}]*\}/, `const FILES = ${JSON.stringify(list, null, 2)}`));
    console.log(`Version ${v}. Changed: ${changed.join(', ')}`);
  }
}
