// Passwort-Generator: Zufall aus dem Browser, gewählte Zeichenarten, keine Schieflage.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generatePassword, strengthBits, alphabets, randomIndex, CHARSETS, AMBIGUOUS } from '../frontend/js/passwords.js';
import { root } from './helpers.mjs';

test('Vorgabe: 20 Zeichen aus allen vier Zeichenarten, jede kommt vor', () => {
  for (let i = 0; i < 500; i++) {
    const password = generatePassword();
    assert.equal(password.length, 20);
    for (const set of Object.values(CHARSETS)) assert.ok([...password].some((char) => set.includes(char)), password);
    assert.ok([...password].every((char) => Object.values(CHARSETS).join('').includes(char)));
  }
});

test('Nur gewählte Zeichenarten und Längen; ungültige Angaben werden abgelehnt', () => {
  for (const length of [8, 13, 64, 128]) {
    const digits = generatePassword({ length, lower: false, upper: false, symbols: false });
    assert.match(digits, new RegExp(`^[0-9]{${length}}$`));
    const letters = generatePassword({ length, digits: false, symbols: false });
    assert.match(letters, new RegExp(`^[a-zA-Z]{${length}}$`));
    assert.ok(/[a-z]/.test(letters) && /[A-Z]/.test(letters));
  }
  for (let i = 0; i < 300; i++) {
    const clear = generatePassword({ length: 40, avoidAmbiguous: true });
    assert.ok(![...clear].some((char) => AMBIGUOUS.includes(char)), clear);
  }
  assert.throws(() => generatePassword({ lower: false, upper: false, digits: false, symbols: false }), RangeError);
  for (const length of [0, 7, 129, 12.5, '20', NaN]) assert.throws(() => generatePassword({ length }), RangeError, String(length));
});

test('Jedes Passwort ist neu; die Zeichen sind gleichmäßig verteilt', () => {
  const seen = new Set();
  const counts = new Map();
  const runs = 4000;
  for (let i = 0; i < runs; i++) {
    const password = generatePassword({ length: 32, upper: false, digits: false, symbols: false });
    seen.add(password);
    for (const char of password) counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  assert.equal(seen.size, runs);
  assert.equal(counts.size, 26);
  const expected = (runs * 32) / 26;
  for (const [char, count] of counts) assert.ok(Math.abs(count - expected) / expected < 0.08, `${char}: ${count} statt rund ${Math.round(expected)}`);

  // Die Pflichtzeichen stehen nicht an festen Stellen.
  const firstIsLower = Array.from({ length: 2000 }, () => generatePassword()).filter((password) => /^[a-z]/.test(password)).length;
  assert.ok(firstIsLower > 400 && firstIsLower < 1200, String(firstIsLower));
});

test('randomIndex: Bereich eingehalten, ohne Schieflage durch Modulo', () => {
  const buckets = new Array(6).fill(0);
  for (let i = 0; i < 60000; i++) buckets[randomIndex(6)]++;
  for (const count of buckets) assert.ok(Math.abs(count - 10000) < 500, buckets.join(','));
  assert.equal(randomIndex(1), 0);
  for (const bad of [0, -1, 1.5, 2 ** 33]) assert.throws(() => randomIndex(bad), RangeError);
});

test('Stärke in Bit und Zeichenvorrat', () => {
  assert.equal(alphabets().join('').length, 26 + 26 + 10 + 12);
  assert.equal(strengthBits({ length: 20 }), Math.floor(20 * Math.log2(74)));
  assert.equal(strengthBits({ length: 8, lower: false, upper: false, symbols: false }), 26);
  assert.equal(strengthBits({ lower: false, upper: false, digits: false, symbols: false }), 0);
});

test('Der Generator nutzt nur den Zufallsgenerator des Browsers und kein Netzwerk', () => {
  for (const file of ['passwords.js', 'generator.js', 'generator-ui.js']) {
    const source = readFileSync(join(root, 'frontend', 'js', file), 'utf8');
    assert.ok(!/Math\.random|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|api\.js|localStorage|sessionStorage/.test(source), file);
  }
  assert.match(readFileSync(join(root, 'frontend', 'js', 'passwords.js'), 'utf8'), /crypto\.getRandomValues/);
});
