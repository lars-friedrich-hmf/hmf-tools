// Liest ein ZIP-Archiv mit einer unabhängigen Implementierung (Python-Standardbibliothek) und prüft dabei die Prüfsummen.
import { spawnSync } from 'node:child_process';

export function readZip(path) {
  const script = 'import sys,zipfile,json\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps({n:z.read(n).hex() for n in z.namelist()}))';
  const result = spawnSync('python3', ['-I', '-c', script, path], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (result.status !== 0) throw new Error(`ZIP nicht lesbar: ${result.stderr}`);
  return JSON.parse(result.stdout);
}
