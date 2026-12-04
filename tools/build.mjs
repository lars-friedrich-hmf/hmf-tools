// Produktions-Build der Oberfläche: frontend/ und modules/<id>/assets/ → public/assets/<version>/,
// Version nach build/manifest.json. Dateien der Module liegen danach unter modules/<id>/.
// Der Code wird bewusst nicht gebündelt oder minifiziert, damit der ausgelieferte Stand prüfbar bleibt.
// Die Version ist ein Hash über alle Dateien: gleicher Quellstand, gleiche Adresse (lange cachebar).

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, mkdirSync, rmSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { join, relative, dirname, extname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const source = join(root, 'frontend');
const target = join(root, 'public', 'assets');
const allowed = new Set(['.js', '.css', '.woff2', '.svg', '.png']);

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]))
    .filter((file) => allowed.has(extname(file)))
    .sort();
}

const collect = (dir, prefix) => walk(dir).map((path) => ({ path, name: prefix + relative(dir, path).split('\\').join('/'), data: readFileSync(path) }));
const modulesDir = process.env.HMF_MODULES_DIR || join(root, 'modules');
const moduleIds = existsSync(modulesDir)
  ? readdirSync(modulesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^[a-z][a-z0-9-]*$/.test(entry.name) && existsSync(join(modulesDir, entry.name, 'assets')))
      .map((entry) => entry.name)
      .sort()
  : [];
const files = [...collect(source, ''), ...moduleIds.flatMap((id) => collect(join(modulesDir, id, 'assets'), `modules/${id}/`))];
const problems = [];

for (const file of files) {
  const ext = extname(file.name);
  if (ext !== '.js' && ext !== '.css') continue;
  const text = file.data.toString('utf8');
  // Keine fremden Quellen: weder Adressen noch protokollrelative Verweise.
  if (/https?:\/\/|["'(]\/\/[a-z0-9]/i.test(text)) {
    problems.push(`${file.name}: enthält eine externe Adresse`);
  }
  if (ext === '.js') {
    if (/\b(localStorage|sessionStorage|indexedDB|document\.cookie)\b/.test(text)) {
      problems.push(`${file.name}: greift auf dauerhaften Browserspeicher zu`);
    }
    if (/\bconsole\.\w+\(/.test(text)) problems.push(`${file.name}: schreibt in die Konsole`);
    for (const [, spec] of text.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      // Importe sind relativ zur importierenden Datei und müssen im ausgelieferten Baum liegen.
      const resolved = posix.normalize(posix.join(posix.dirname(file.name), spec));
      if (!spec.startsWith('.') || resolved.startsWith('..') || !files.some((other) => other.name === resolved)) {
        problems.push(`${file.name}: Import ${spec} nicht gefunden`);
      }
    }
  }
}
if (problems.length > 0) {
  console.error('Build abgebrochen:\n- ' + problems.join('\n- '));
  process.exit(1);
}

const hash = createHash('sha256');
for (const file of files) hash.update(file.name).update('\0').update(file.data).update('\0');
const version = hash.digest('hex').slice(0, 16);

rmSync(target, { recursive: true, force: true });
for (const file of files) {
  const out = join(target, version, file.name);
  mkdirSync(dirname(out), { recursive: true });
  copyFileSync(file.path, out);
}
mkdirSync(join(root, 'build'), { recursive: true });
writeFileSync(join(root, 'build', 'manifest.json'), JSON.stringify({ version, files: files.map((file) => file.name) }, null, 2) + '\n');

console.log(`Build ${version}: ${files.length} Dateien nach public/assets/${version}/` + (moduleIds.length > 0 ? ` (Module: ${moduleIds.join(', ')})` : ''));
