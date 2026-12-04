// Führt alle Tests nacheinander aus: die des Kerns (tests/) und die der Module (modules/<id>/tests/).

import { spawnSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const testsIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.test.mjs')).sort().map((name) => join(dir, name)) : []);
const modulesDir = join(root, 'modules');
const moduleDirs = existsSync(modulesDir) ? readdirSync(modulesDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(modulesDir, entry.name, 'tests')) : [];
const files = [...testsIn(join(root, 'tests')), ...moduleDirs.sort().flatMap(testsIn)];

const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...process.argv.slice(2), ...files], { cwd: root, stdio: 'inherit' });
process.exit(result.status ?? 1);
