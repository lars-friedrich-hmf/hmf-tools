// ZIP-Archiv für „Alle speichern“, geprüft gegen die ZIP-Implementierung der Python-Standardbibliothek.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, createZipParts } from '../frontend/js/zip.js';
import { readZip } from './zip-helper.mjs';
import { root } from './helpers.mjs';

test('CRC-32: bekannter Prüfwert', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('Archiv ist lesbar, Inhalte und Namen stimmen, gleiche Namen werden unterschieden', () => {
  const big = new Uint8Array(randomBytes(300000));
  const files = [
    { name: 'Füße & Co 🔐.txt', bytes: new Uint8Array(Buffer.from('Inhalt äöü')) },
    { name: 'leer.bin', bytes: new Uint8Array(0) },
    { name: 'daten.bin', bytes: big },
    { name: 'Daten.bin', bytes: new Uint8Array([1]) },
    { name: 'ohne-endung', bytes: new Uint8Array([2]) },
    { name: 'ohne-endung', bytes: new Uint8Array([3]) },
  ];
  const dir = join(root, 'tests', '.tmp');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `probe-${randomBytes(4).toString('hex')}.zip`);
  try {
    writeFileSync(path, Buffer.concat(createZipParts(files).map((part) => Buffer.from(part))));
    assert.deepEqual(readZip(path), {
      'Füße & Co 🔐.txt': Buffer.from('Inhalt äöü').toString('hex'),
      'leer.bin': '',
      'daten.bin': Buffer.from(big).toString('hex'),
      'Daten (2).bin': '01',
      'ohne-endung': '02',
      'ohne-endung (2)': '03',
    });
  } finally {
    rmSync(path, { force: true });
  }
});
