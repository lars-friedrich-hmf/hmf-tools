// Protokoll Version 1: Kryptografie und Container, geprüft gegen eine unabhängige Implementierung mit node:crypto.

import test from 'node:test';
import assert from 'node:assert/strict';
import { hkdfSync, pbkdf2Sync, createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as protocol from '../frontend/js/protocol.js';
import { root } from './helpers.mjs';

const { sealShare, openShare, deriveAccessToken, deriveDeleteToken, encodeContainer, decodeContainer, sanitizeFilename, toBase64Url, fromBase64Url, ProtocolError } = protocol;
const MAX = 1024 * 1024;
const b64u = (buffer) => Buffer.from(buffer).toString('base64url');

// Unabhängige Umsetzung der Spezifikation (docs/protokoll-v1.md, Abschnitte 2 und 3).
function reference(shareId, linkSecret) {
  const contentKey = Buffer.from(hkdfSync('sha256', linkSecret, shareId, 'hmf-send/v1/content-key', 32));
  const accessToken = Buffer.from(hkdfSync('sha256', linkSecret, shareId, 'hmf-send/v1/access-token', 32));
  const aad = Buffer.concat([Buffer.from('hmf-send/v1/aad'), Buffer.from([1]), shareId]);
  return {
    contentKey,
    accessToken,
    aad,
    encrypt(container, iv = randomBytes(12)) {
      const cipher = createCipheriv('aes-256-gcm', contentKey, iv);
      cipher.setAAD(aad);
      return new Uint8Array(Buffer.concat([Buffer.from([1]), iv, cipher.update(container), cipher.final(), cipher.getAuthTag()]));
    },
    decrypt(envelope) {
      const data = Buffer.from(envelope);
      const decipher = createDecipheriv('aes-256-gcm', contentKey, data.subarray(1, 13));
      decipher.setAAD(aad);
      decipher.setAuthTag(data.subarray(data.length - 16));
      return Buffer.concat([decipher.update(data.subarray(13, data.length - 16)), decipher.final()]);
    },
  };
}

// Festgeschriebene Testvektoren. Liegt die Spezifikation bei (docs/, nur im Gesamtprojekt), müssen ihre Werte dieselben sein.
const vectors = JSON.parse(readFileSync(join(root, 'tests', 'vectors.json'), 'utf8'));
const specPath = join(root, 'docs', 'protokoll-v1.md');
const spec = existsSync(specPath) ? readFileSync(specPath, 'utf8') : null;
function documented(name) {
  assert.match(vectors[name], /^[0-9a-f]{64}$/, `${name} fehlt in tests/vectors.json`);
  if (spec !== null) assert.equal(new RegExp(`^${name}\\s*=\\s*([0-9a-f]{64})`, 'm').exec(spec)?.[1], vectors[name], `${name}: Spezifikation und tests/vectors.json weichen ab`);
  return vectors[name];
}

async function rejectsWith(promise, code) {
  await assert.rejects(promise, (error) => error instanceof ProtocolError && error.code === code);
}

test('Roundtrip: Text, Datei und beides', async () => {
  const bytes = new Uint8Array(randomBytes(5000));
  const cases = [
    { text: 'Nur Text – mit Umlauten äöü und 🔐', file: null },
    { text: '', file: { name: 'bericht.pdf', type: 'application/pdf', bytes } },
    { text: 'Beides', file: { name: 'Füße.txt', type: 'text/plain', bytes } },
    { text: '', file: { name: 'leer.bin', type: '', bytes: new Uint8Array(0) } },
  ];
  for (const input of cases) {
    const sealed = await sealShare({ ...input, maxPayloadBytes: MAX });
    const opened = await openShare({ shareId: sealed.shareId, linkSecret: sealed.linkSecret, envelope: sealed.envelope, maxPayloadBytes: MAX });
    assert.equal(opened.text, input.text === '' ? null : input.text);
    if (input.file) {
      assert.equal(opened.file.name, input.file.name);
      assert.equal(opened.file.type, input.file.type);
      assert.deepEqual(Buffer.from(opened.file.bytes), Buffer.from(input.file.bytes));
    } else {
      assert.equal(opened.file, null);
    }
  }
});

test('Dokumentierter Testvektor der Schlüsselableitung', async () => {
  const shareId = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');
  const linkSecret = Buffer.from('202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f', 'hex');
  const ref = reference(shareId, linkSecret);

  assert.equal(documented('contentKey'), ref.contentKey.toString('hex'), 'contentKey in der Spezifikation');
  assert.equal(documented('accessToken'), ref.accessToken.toString('hex'), 'accessToken in der Spezifikation');
  assert.equal(documented('accessVerifier'), createHash('sha256').update(ref.accessToken).digest('hex'), 'accessVerifier in der Spezifikation');
  assert.equal(await deriveAccessToken(b64u(shareId), b64u(linkSecret)), b64u(ref.accessToken));

  const deleteSecret = Buffer.from('404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f', 'hex');
  const deleteToken = Buffer.from(hkdfSync('sha256', deleteSecret, shareId, 'hmf-send/v1/delete-token', 32));
  assert.equal(documented('deleteToken'), deleteToken.toString('hex'), 'deleteToken in der Spezifikation');
  assert.equal(documented('deleteVerifier'), createHash('sha256').update(deleteToken).digest('hex'), 'deleteVerifier in der Spezifikation');
  assert.equal(await deriveDeleteToken(b64u(shareId), b64u(deleteSecret)), b64u(deleteToken));
  // Getrennte Zwecke: dasselbe Geheimnis ergibt als Abruf- und als Löschnachweis verschiedene Werte.
  assert.notEqual(await deriveDeleteToken(b64u(shareId), b64u(linkSecret)), await deriveAccessToken(b64u(shareId), b64u(linkSecret)));
});

test('Kompatibel in beide Richtungen mit der unabhängigen Implementierung', async () => {
  // Browser-Modul verschlüsselt, node:crypto entschlüsselt.
  const sealed = await sealShare({ text: 'Hallo Spezifikation', maxPayloadBytes: MAX });
  const shareId = Buffer.from(sealed.shareId, 'base64url');
  const linkSecret = Buffer.from(sealed.linkSecret, 'base64url');
  const ref = reference(shareId, linkSecret);
  assert.equal(sealed.envelope[0], 1);
  assert.equal(decodeContainer(new Uint8Array(ref.decrypt(sealed.envelope)), MAX).text, 'Hallo Spezifikation');
  assert.equal(sealed.accessVerifier, createHash('sha256').update(ref.accessToken).digest('base64url'));
  const deleteToken = Buffer.from(hkdfSync('sha256', Buffer.from(sealed.deleteSecret, 'base64url'), shareId, 'hmf-send/v1/delete-token', 32));
  assert.equal(sealed.deleteVerifier, createHash('sha256').update(deleteToken).digest('base64url'));

  // node:crypto verschlüsselt, Browser-Modul entschlüsselt.
  const container = encodeContainer({ text: 'Gegenrichtung', maxPayloadBytes: MAX });
  const opened = await openShare({ shareId: sealed.shareId, linkSecret: sealed.linkSecret, envelope: ref.encrypt(container), maxPayloadBytes: MAX });
  assert.equal(opened.text, 'Gegenrichtung');
});

test('Jede Verschlüsselung nutzt frische ID, Geheimnisse und IV', async () => {
  const seen = { shareId: new Set(), linkSecret: new Set(), deleteSecret: new Set(), iv: new Set(), verifier: new Set() };
  const runs = 300;
  for (let i = 0; i < runs; i++) {
    const sealed = await sealShare({ text: 'gleicher Inhalt', maxPayloadBytes: MAX });
    seen.shareId.add(sealed.shareId);
    seen.linkSecret.add(sealed.linkSecret);
    seen.deleteSecret.add(sealed.deleteSecret);
    seen.verifier.add(sealed.accessVerifier);
    seen.iv.add(b64u(sealed.envelope.subarray(1, 13)));
    assert.notEqual(sealed.linkSecret, sealed.deleteSecret);
    assert.equal(Buffer.from(sealed.shareId, 'base64url').length, 16);
    assert.equal(Buffer.from(sealed.linkSecret, 'base64url').length, 32);
  }
  for (const [name, values] of Object.entries(seen)) assert.equal(values.size, runs, `${name} wiederholt sich`);
});

test('Das Modul bietet keinen Weg, Schlüssel oder IV vorzugeben oder einen Schlüssel erneut zu benutzen', async () => {
  // Fremde Parameter werden ignoriert: trotz „vorgegebener“ Werte entstehen neue.
  const forced = { iv: new Uint8Array(12), linkSecret: 'A'.repeat(43), shareId: 'A'.repeat(22), key: new Uint8Array(32) };
  const a = await sealShare({ text: 'x', maxPayloadBytes: MAX, ...forced });
  const b = await sealShare({ text: 'x', maxPayloadBytes: MAX, ...forced });
  assert.notEqual(a.linkSecret, b.linkSecret);
  assert.notEqual(a.shareId, forced.shareId);
  assert.notDeepEqual(a.envelope.subarray(1, 13), new Uint8Array(12));
  assert.notDeepEqual(a.envelope.subarray(1, 13), b.envelope.subarray(1, 13));

  // Die öffentliche Schnittstelle enthält nur die dokumentierten Funktionen; kein Export nimmt einen Schlüssel an.
  const functions = Object.keys(protocol).filter((name) => typeof protocol[name] === 'function').sort();
  assert.deepEqual(functions, ['ProtocolError', 'decodeContainer', 'deriveAccessToken', 'deriveDeleteToken', 'encodeContainer', 'formatLinkFragment', 'fromBase64Url', 'isShareId', 'openShare', 'parseLinkFragment', 'sanitizeFilename', 'sealShare', 'toBase64Url']);
  // Das Ergebnis enthält weder Schlüsselobjekt noch Abrufnachweis.
  assert.deepEqual(Object.keys(a).sort(), ['accessVerifier', 'deleteSecret', 'deleteVerifier', 'envelope', 'linkSecret', 'passwordProtected', 'shareId']);

  // Im Quelltext gibt es genau eine Verschlüsselung, und ihr IV stammt aus dem Zufallsgenerator derselben Funktion.
  const source = readFileSync(join(root, 'frontend', 'js', 'protocol.js'), 'utf8');
  assert.equal(source.match(/subtle\.encrypt\(/g).length, 1);
  assert.match(source, /const iv = randomBytes\(IV_BYTES\);/);
  assert.match(source, /const linkSecret = randomBytes\(SECRET_BYTES\);/);
});

test('Falsches Geheimnis, falsche ID und falsche Version werden abgelehnt', async () => {
  const sealed = await sealShare({ text: 'geheim', maxPayloadBytes: MAX });
  const other = await sealShare({ text: 'anderes', maxPayloadBytes: MAX });
  const open = (overrides) => openShare({ shareId: sealed.shareId, linkSecret: sealed.linkSecret, envelope: sealed.envelope, maxPayloadBytes: MAX, ...overrides });

  await rejectsWith(open({ linkSecret: other.linkSecret }), 'decrypt_failed');
  await rejectsWith(open({ linkSecret: sealed.deleteSecret }), 'decrypt_failed');
  // Chiffrat einer anderen Freigabe unter dieser ID (vertauschte Daten).
  await rejectsWith(open({ envelope: other.envelope }), 'decrypt_failed');
  // Gleiches Geheimnis, andere ID: die Bindung an die ID greift.
  await rejectsWith(open({ shareId: other.shareId }), 'decrypt_failed');
  await rejectsWith(open({ linkSecret: sealed.linkSecret.slice(0, 42) }), 'bad_encoding');
  await rejectsWith(open({ linkSecret: sealed.linkSecret + '=' }), 'bad_encoding');

  const wrongVersion = sealed.envelope.slice();
  wrongVersion[0] = 2;
  await rejectsWith(open({ envelope: wrongVersion }), 'unsupported_version');
  await rejectsWith(open({ envelope: sealed.envelope.subarray(0, 40) }), 'bad_envelope');
});

test('Die ID ist authentifiziert gebunden, auch bei gleichem Schlüsselmaterial (AAD)', async () => {
  const shareId = randomBytes(16);
  const linkSecret = randomBytes(32);
  const ref = reference(shareId, linkSecret);
  const container = encodeContainer({ text: 'gebunden', maxPayloadBytes: MAX });

  // Richtiger Schlüssel, aber AAD mit anderer Version bzw. ohne ID: muss scheitern.
  for (const aad of [Buffer.concat([Buffer.from('hmf-send/v1/aad'), Buffer.from([2]), shareId]), Buffer.from('hmf-send/v1/aad'), Buffer.alloc(0)]) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', ref.contentKey, iv);
    cipher.setAAD(aad);
    const envelope = new Uint8Array(Buffer.concat([Buffer.from([1]), iv, cipher.update(container), cipher.final(), cipher.getAuthTag()]));
    await rejectsWith(openShare({ shareId: b64u(shareId), linkSecret: b64u(linkSecret), envelope, maxPayloadBytes: MAX }), 'decrypt_failed');
  }
});

test('Jedes veränderte Byte der Hülle fällt auf', async () => {
  const sealed = await sealShare({ text: 'unverändert', file: { name: 'a.txt', type: 'text/plain', bytes: new Uint8Array([1, 2, 3]) }, maxPayloadBytes: MAX });
  for (let i = 0; i < sealed.envelope.length; i++) {
    const tampered = sealed.envelope.slice();
    tampered[i] ^= 0x01;
    await assert.rejects(openShare({ shareId: sealed.shareId, linkSecret: sealed.linkSecret, envelope: tampered, maxPayloadBytes: MAX }), ProtocolError, `Byte ${i}`);
  }
  // Abgeschnitten oder verlängert.
  for (const envelope of [sealed.envelope.subarray(0, sealed.envelope.length - 1), new Uint8Array([...sealed.envelope, 0])]) {
    await assert.rejects(openShare({ shareId: sealed.shareId, linkSecret: sealed.linkSecret, envelope, maxPayloadBytes: MAX }), ProtocolError);
  }
});

test('Containerstruktur wird nach der Entschlüsselung geprüft', async () => {
  const shareId = randomBytes(16);
  const linkSecret = randomBytes(32);
  const ref = reference(shareId, linkSecret);
  const valid = encodeContainer({ text: 'ok', file: { name: 'a.txt', type: 'text/plain', bytes: new Uint8Array([1, 2, 3]) }, maxPayloadBytes: MAX });
  const header = (flags, textLen, metaLen, fileLen, extra = {}) => {
    const h = Buffer.alloc(20);
    h.write(extra.magic ?? 'HMFC', 0, 'latin1');
    h[4] = extra.version ?? 1;
    h[5] = flags;
    h.writeUInt16BE(extra.reserved ?? 0, 6);
    h.writeUInt32BE(textLen, 8);
    h.writeUInt32BE(metaLen, 12);
    h.writeUInt32BE(fileLen, 16);
    return h;
  };
  const meta = (object) => Buffer.from(typeof object === 'string' ? object : JSON.stringify(object));
  const goodMeta = meta({ name: 'a', type: '' });
  const bad = {
    'zu kurz': Buffer.from('HMFC'),
    'falsches Magic': Buffer.concat([header(1, 2, 0, 0, { magic: 'XXXX' }), Buffer.from('ok')]),
    'falsche Containerversion': Buffer.concat([header(1, 2, 0, 0, { version: 2 }), Buffer.from('ok')]),
    'reservierte Bytes gesetzt': Buffer.concat([header(1, 2, 0, 0, { reserved: 1 }), Buffer.from('ok')]),
    'Flags 0': header(0, 0, 0, 0),
    'unbekanntes Flag': Buffer.concat([header(5, 2, 0, 0), Buffer.from('ok')]),
    'Länge zu groß angegeben': Buffer.concat([header(1, 3, 0, 0), Buffer.from('ok')]),
    'Länge zu klein angegeben': Buffer.concat([header(1, 1, 0, 0), Buffer.from('ok')]),
    'Text-Flag ohne Text': Buffer.concat([header(3, 0, goodMeta.length, 0), goodMeta]),
    'Text ohne Text-Flag': Buffer.concat([header(2, 2, goodMeta.length, 0), Buffer.from('ok'), goodMeta]),
    'Datei-Flag ohne Metadaten': Buffer.concat([header(2, 0, 0, 3), Buffer.from([1, 2, 3])]),
    'Dateibytes ohne Datei-Flag': Buffer.concat([header(1, 2, 0, 3), Buffer.from('ok'), Buffer.from([1, 2, 3])]),
    'Metadaten ohne Datei-Flag': Buffer.concat([header(1, 2, goodMeta.length, 0), Buffer.from('ok'), goodMeta]),
    'ungültiges UTF-8 im Text': Buffer.concat([header(1, 2, 0, 0), Buffer.from([0xff, 0xfe])]),
    'Metadaten kein JSON': Buffer.concat([header(2, 0, 3, 0), Buffer.from('{{{')]),
    'Metadaten als Liste': Buffer.concat([header(2, 0, 2, 0), meta([])]),
    'Name fehlt': Buffer.concat([header(2, 0, meta({ type: '' }).length, 0), meta({ type: '' })]),
    'Name leer': Buffer.concat([header(2, 0, meta({ name: '', type: '' }).length, 0), meta({ name: '', type: '' })]),
    'Name keine Zeichenkette': Buffer.concat([header(2, 0, meta({ name: 1, type: '' }).length, 0), meta({ name: 1, type: '' })]),
    'Name zu lang': Buffer.concat([header(2, 0, meta({ name: 'a'.repeat(256), type: '' }).length, 0), meta({ name: 'a'.repeat(256), type: '' })]),
    'Typ zu lang': Buffer.concat([header(2, 0, meta({ name: 'a', type: 'x'.repeat(128) }).length, 0), meta({ name: 'a', type: 'x'.repeat(128) })]),
    'zusätzlicher Schlüssel': Buffer.concat([header(2, 0, meta({ name: 'a', type: '', html: '<b>' }).length, 0), meta({ name: 'a', type: '', html: '<b>' })]),
    'Metadaten zu groß': Buffer.concat([header(2, 0, 1025, 0), Buffer.alloc(1025, 0x20)]),
  };
  // Gegenprobe: der gültige Container wird akzeptiert.
  assert.equal(decodeContainer(valid, MAX).text, 'ok');
  for (const [name, container] of Object.entries(bad)) {
    assert.throws(() => decodeContainer(new Uint8Array(container), MAX), (error) => error.code === 'bad_container', name);
    // Auch korrekt verschlüsselt und authentifiziert wird ein fehlerhafter Container nicht angezeigt.
    // Container unter 21 Byte scheitern schon an der Mindestgröße der Hülle.
    await rejectsWith(openShare({ shareId: b64u(shareId), linkSecret: b64u(linkSecret), envelope: ref.encrypt(container), maxPayloadBytes: MAX }), container.length < 21 ? 'bad_envelope' : 'bad_container');
  }
});

test('Größenlimit gilt beim Verschlüsseln und beim Entschlüsseln', async () => {
  const limit = 1000;
  await rejectsWith(sealShare({ text: 'a'.repeat(1001), maxPayloadBytes: limit }), 'too_large');
  await rejectsWith(sealShare({ text: 'a'.repeat(500), file: { name: 'f', type: '', bytes: new Uint8Array(501) }, maxPayloadBytes: limit }), 'too_large');
  // Umlaute zählen als zwei Bytes.
  await rejectsWith(sealShare({ text: 'ä'.repeat(501), maxPayloadBytes: limit }), 'too_large');
  await rejectsWith(sealShare({ text: '', maxPayloadBytes: limit }), 'empty');

  const exact = await sealShare({ text: 'a'.repeat(500), file: { name: 'f', type: '', bytes: new Uint8Array(500) }, maxPayloadBytes: limit });
  const args = { shareId: exact.shareId, linkSecret: exact.linkSecret, envelope: exact.envelope };
  assert.equal((await openShare({ ...args, maxPayloadBytes: limit })).text.length, 500);
  await rejectsWith(openShare({ ...args, maxPayloadBytes: limit - 1 }), 'bad_container');
  // Die Hülle bleibt innerhalb der dokumentierten Reserve von 2048 Byte.
  assert.ok(exact.envelope.length <= limit + 2048);
  const longName = await sealShare({ text: '', file: { name: '😀'.repeat(400) + '.txt', type: 'text/plain', bytes: new Uint8Array(limit) }, maxPayloadBytes: limit });
  assert.ok(longName.envelope.length <= limit + 2048);
});

test('Dateinamen werden bereinigt', () => {
  const cases = {
    'bericht.pdf': 'bericht.pdf',
    '../../etc/passwd': 'passwd',
    'C:\\Users\\x\\böse.exe': 'böse.exe',
    '.htaccess': 'htaccess',
    '  name .txt. ': 'name .txt',
    'a\u0000b\u001fc.txt': 'abc.txt',
    'rechnung\u202Efdp.exe': 'rechnungfdp.exe',
    'a<b>c:d"e|f?g*.txt': 'a_b_c_d_e_f_g_.txt',
    'CON': '_CON',
    'nul.txt': '_nul.txt',
    '': 'datei',
    '...': 'datei',
    '/': 'datei',
    'zeile\numbruch.txt': 'zeileumbruch.txt',
    // Leer dargestellte Zeichen dürfen die echte Endung nicht aus dem Blick schieben.
    ['Rechnung.pdf' + '\u2800'.repeat(150) + '.exe']: 'Rechnung.pdf.exe',
    'Rechnung.pdf\u3164\u115f\u1160\uffa0\u00ad\u180e\u200b.exe': 'Rechnung.pdf.exe',
    ['Rechnung.pdf' + '\u00a0\u2003'.repeat(80) + '.exe']: 'Rechnung.pdf .exe',
  };
  for (const [input, expected] of Object.entries(cases)) assert.equal(sanitizeFilename(input), expected, JSON.stringify(input));
  const long = sanitizeFilename('x'.repeat(400) + '.pdf');
  assert.equal(long.length, 200);
  assert.ok(long.endsWith('.pdf'));
  assert.equal(sanitizeFilename(undefined), 'datei');
});

test('Base64url wird nur in kanonischer Form akzeptiert', () => {
  const bytes = new Uint8Array(randomBytes(32));
  const text = toBase64Url(bytes);
  assert.equal(text, b64u(bytes));
  assert.deepEqual(fromBase64Url(text, 32), bytes);
  // Nicht kanonisch: ungenutzte Bits im letzten Zeichen gesetzt.
  const last = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.indexOf(text[42]);
  const nonCanonical = text.slice(0, 42) + 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[last | 1];
  if (nonCanonical !== text) assert.throws(() => fromBase64Url(nonCanonical, 32), ProtocolError);
  for (const bad of ['', text + 'A', text.slice(1), text.replace(/.$/, '+'), text.replace(/.$/, '/'), ' ' + text, null, 42]) {
    assert.throws(() => fromBase64Url(bad, 32), ProtocolError, String(bad));
  }
});

// Unabhängige Umsetzung des Passwortmodus (docs/protokoll-v1.md, Abschnitt „Zusätzliches Passwort“).
function passwordReference(shareId, linkSecret, password) {
  const stretched = pbkdf2Sync(Buffer.from(password.normalize('NFC'), 'utf8'), Buffer.concat([Buffer.from('hmf-send/v1/password'), shareId]), 600000, 32, 'sha256');
  const ikm = Buffer.concat([linkSecret, stretched]);
  return {
    stretched,
    contentKey: Buffer.from(hkdfSync('sha256', ikm, shareId, 'hmf-send/v1/pw/content-key', 32)),
    accessToken: Buffer.from(hkdfSync('sha256', ikm, shareId, 'hmf-send/v1/pw/access-token', 32)),
  };
}

test('Passwortmodus: dokumentierter Testvektor und Abgleich mit der unabhängigen Implementierung', async () => {
  const shareId = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');
  const linkSecret = Buffer.from('202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f', 'hex');
  const password = 'Schlüssel & Schloss';
  const ref = passwordReference(shareId, linkSecret, password);
  assert.equal(documented('pwStretched'), ref.stretched.toString('hex'), 'pwStretched in der Spezifikation');
  assert.equal(documented('pwContentKey'), ref.contentKey.toString('hex'), 'pwContentKey in der Spezifikation');
  assert.equal(documented('pwAccessToken'), ref.accessToken.toString('hex'), 'pwAccessToken in der Spezifikation');
  assert.equal(await deriveAccessToken(b64u(shareId), b64u(linkSecret), password), b64u(ref.accessToken));
  // Unterschiedliche Unicode-Schreibweisen desselben Passworts ergeben denselben Nachweis (NFC).
  assert.equal(await deriveAccessToken(b64u(shareId), b64u(linkSecret), password.normalize('NFD')), b64u(ref.accessToken));
  // Ohne Passwort gilt unverändert die Ableitung des Linkmodus.
  assert.equal(await deriveAccessToken(b64u(shareId), b64u(linkSecret)), b64u(reference(shareId, linkSecret).accessToken));

  // Browser-Modul verschlüsselt, node:crypto entschlüsselt mit dem eigenständig abgeleiteten Schlüssel.
  const sealed = await sealShare({ text: 'mit Passwort', password, maxPayloadBytes: MAX });
  const own = passwordReference(Buffer.from(sealed.shareId, 'base64url'), Buffer.from(sealed.linkSecret, 'base64url'), password);
  assert.equal(sealed.accessVerifier, createHash('sha256').update(own.accessToken).digest('base64url'));
  const data = Buffer.from(sealed.envelope);
  const decipher = createDecipheriv('aes-256-gcm', own.contentKey, data.subarray(1, 13));
  decipher.setAAD(Buffer.concat([Buffer.from('hmf-send/v1/aad'), Buffer.from([1]), Buffer.from(sealed.shareId, 'base64url')]));
  decipher.setAuthTag(data.subarray(data.length - 16));
  const container = Buffer.concat([decipher.update(data.subarray(13, data.length - 16)), decipher.final()]);
  assert.equal(decodeContainer(new Uint8Array(container), MAX).text, 'mit Passwort');
});

test('Passwortmodus: Link allein, Passwort allein und falsches Passwort reichen nicht', async () => {
  const password = 'korrekt Pferd Batterie';
  const sealed = await sealShare({ text: 'geheim', file: { name: 'a.txt', type: 'text/plain', bytes: new Uint8Array([1, 2, 3]) }, password, maxPayloadBytes: MAX });
  assert.equal(sealed.passwordProtected, true);
  const open = (overrides) => openShare({ shareId: sealed.shareId, linkSecret: sealed.linkSecret, password, envelope: sealed.envelope, maxPayloadBytes: MAX, ...overrides });

  const opened = await open({});
  assert.equal(opened.text, 'geheim');
  assert.deepEqual([...opened.file.bytes], [1, 2, 3]);

  for (const wrong of [null, undefined, '', 'falsch', password + ' ', ' ' + password, password.toLowerCase()]) {
    await rejectsWith(open({ password: wrong }), 'decrypt_failed');
  }
  await rejectsWith(open({ linkSecret: b64u(randomBytes(32)) }), 'decrypt_failed');

  // Abrufnachweis hängt vom Passwort ab; mit dem Link allein lässt er sich nicht bilden.
  const right = await deriveAccessToken(sealed.shareId, sealed.linkSecret, password);
  assert.equal(sealed.accessVerifier, createHash('sha256').update(Buffer.from(right, 'base64url')).digest('base64url'));
  assert.notEqual(await deriveAccessToken(sealed.shareId, sealed.linkSecret), right);
  assert.notEqual(await deriveAccessToken(sealed.shareId, sealed.linkSecret, 'falsch'), right);

  // Ein leeres Passwort bedeutet „kein Passwort“.
  const plain = await sealShare({ text: 'x', password: '', maxPayloadBytes: MAX });
  assert.equal(plain.passwordProtected, false);
  assert.equal((await openShare({ shareId: plain.shareId, linkSecret: plain.linkSecret, envelope: plain.envelope, maxPayloadBytes: MAX })).text, 'x');
  // Ein Passwort schützt nicht „nachträglich“: Ohne Passwort erstellte Freigaben öffnen sich nicht mit einem.
  await rejectsWith(openShare({ shareId: plain.shareId, linkSecret: plain.linkSecret, password: 'irgendwas', envelope: plain.envelope, maxPayloadBytes: MAX }), 'decrypt_failed');

  // Längenbegrenzung und Typprüfung.
  assert.equal((await sealShare({ text: 'x', password: 'p'.repeat(256), maxPayloadBytes: MAX })).passwordProtected, true);
  await rejectsWith(sealShare({ text: 'x', password: 'p'.repeat(257), maxPayloadBytes: MAX }), 'bad_password');
  await rejectsWith(sealShare({ text: 'x', password: 12345678, maxPayloadBytes: MAX }), 'bad_password');
});

test('Linkfragment: Geheimnis mit optionaler Passwortmarke, sonst nichts', () => {
  const secret = b64u(randomBytes(32));
  assert.equal(protocol.formatLinkFragment(secret, false), secret);
  assert.equal(protocol.formatLinkFragment(secret, true), `${secret}.p`);
  assert.deepEqual(protocol.parseLinkFragment(secret), { linkSecret: secret, passwordProtected: false });
  assert.deepEqual(protocol.parseLinkFragment(`${secret}.p`), { linkSecret: secret, passwordProtected: true });
  for (const bad of ['', '.p', secret.slice(1), `${secret}.`, `${secret}.x`, `${secret}.p.p`, `${secret}.P`, `${secret}p`, ` ${secret}`, `${secret}.p `, `${secret}=`, `${secret}?x=1`, null, undefined, 42]) {
    assert.throws(() => protocol.parseLinkFragment(bad), ProtocolError, String(bad));
  }
});

test('Mehrere Dateien: Container Version 2, eine Datei bleibt Version 1', async () => {
  const files = [
    { name: 'a.txt', type: 'text/plain', bytes: new Uint8Array([1, 2, 3]) },
    { name: 'leer.bin', type: '', bytes: new Uint8Array(0) },
    { name: 'Füße/../bild.png', type: 'IMAGE/PNG', bytes: new Uint8Array(randomBytes(5000)) },
  ];
  const sealed = await sealShare({ text: 'mit Anhang', files, maxPayloadBytes: MAX });
  const opened = await openShare({ shareId: sealed.shareId, linkSecret: sealed.linkSecret, envelope: sealed.envelope, maxPayloadBytes: MAX });
  assert.equal(opened.text, 'mit Anhang');
  assert.deepEqual(opened.files.map((file) => [file.name, file.type, Buffer.from(file.bytes).toString('hex')]), [
    ['a.txt', 'text/plain', '010203'],
    ['leer.bin', '', ''],
    ['bild.png', 'image/png', Buffer.from(files[2].bytes).toString('hex')],
  ]);
  assert.equal(opened.file.name, 'a.txt');

  assert.equal(encodeContainer({ files, maxPayloadBytes: MAX })[4], 2);
  assert.equal(encodeContainer({ files: [files[0]], maxPayloadBytes: MAX })[4], 1);
  assert.equal(encodeContainer({ file: files[0], maxPayloadBytes: MAX })[4], 1);
  assert.deepEqual(encodeContainer({ files: [files[0]], maxPayloadBytes: MAX }), encodeContainer({ file: files[0], maxPayloadBytes: MAX }));
  const single = decodeContainer(encodeContainer({ file: files[0], maxPayloadBytes: MAX }), MAX);
  assert.equal(single.files.length, 1);
  assert.equal(decodeContainer(encodeContainer({ text: 'x', files: [], maxPayloadBytes: MAX }), MAX).files.length, 0);

  // Grenzen: höchstens 20 Dateien, die Summe zählt zum Limit, sehr lange Namen werden gekürzt.
  const tiny = (n) => Array.from({ length: n }, (_, i) => ({ name: `${i}.txt`, type: '', bytes: new Uint8Array([i]) }));
  assert.equal(decodeContainer(encodeContainer({ files: tiny(20), maxPayloadBytes: MAX }), MAX).files.length, 20);
  assert.throws(() => encodeContainer({ files: tiny(21), maxPayloadBytes: MAX }), (error) => error.code === 'too_many_files');
  assert.throws(() => encodeContainer({ files: [{ name: 'a', bytes: new Uint8Array(600) }, { name: 'b', bytes: new Uint8Array(600) }], maxPayloadBytes: 1000 }), (error) => error.code === 'too_large');
  const long = Array.from({ length: 20 }, (_, i) => ({ name: '🔐'.repeat(127) + i, type: '', bytes: new Uint8Array(1) }));
  const packed = encodeContainer({ files: long, maxPayloadBytes: MAX });
  assert.ok(new DataView(packed.buffer).getUint32(12) <= 32768);
  assert.equal(decodeContainer(packed, MAX).files.length, 20);
});

test('Container Version 2 wird nach der Entschlüsselung streng geprüft', () => {
  const header = (meta, fileLen, flags = 2, version = 2) => {
    const metaBytes = Buffer.from(typeof meta === 'string' ? meta : JSON.stringify(meta));
    const container = new Uint8Array(20 + metaBytes.length + fileLen);
    container.set([0x48, 0x4d, 0x46, 0x43, version, flags, 0, 0]);
    const view = new DataView(container.buffer);
    view.setUint32(12, metaBytes.length);
    view.setUint32(16, fileLen);
    container.set(metaBytes, 20);
    return container;
  };
  const a = { name: 'a', type: '', size: 2 };
  const b = { name: 'b', type: '', size: 3 };
  assert.equal(decodeContainer(header([a, b], 5), MAX).files.length, 2);
  const bad = [
    header([a, b], 6), // Größen ergeben nicht fileLen
    header([a, b], 4),
    header([a], 2), // Version 2 nur für mehrere Dateien
    header([], 0),
    header({ name: 'a', type: '' }, 0), // Objekt statt Liste
    header([a, { ...b, size: -1 }], 1),
    header([a, { ...b, size: 1.5 }], 3.5 | 0),
    header([a, { ...b, size: '3' }], 5),
    header([a, { name: '', type: '', size: 3 }], 5),
    header([a, { name: 'b', type: '', size: 3, extra: 1 }], 5),
    header([a, { name: 'b', size: 3 }], 5),
    header([a, null], 2),
    header('[{"name":"a","type":"","size":2},', 2),
    header(Array.from({ length: 21 }, () => ({ name: 'x', type: '', size: 0 })), 0),
    header([a, b], 5, 2, 3), // unbekannte Version
    header([a, b], 5, 4),
  ];
  bad.forEach((container, index) => assert.throws(() => decodeContainer(container, MAX), (error) => error.code === 'bad_container', `Fall ${index}`));
  // Version 2 ohne Datei-Flag gibt es nicht.
  const textOnly = encodeContainer({ text: 'x', maxPayloadBytes: MAX });
  textOnly[4] = 2;
  assert.throws(() => decodeContainer(textOnly, MAX), (error) => error.code === 'bad_container');
});
