// Schnittstelle und Speicher gegen das laufende Backend (Produktions-Build, echtes PHP, echtes SQLite).

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { randomBytes, createHash } from 'node:crypto';
import { writeFileSync, readFileSync, readdirSync, utimesSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { sealShare, openShare, deriveAccessToken, ProtocolError } from '../frontend/js/protocol.js';
import { startBackend, createShare, createRequest, api, post, storage, runCleanup, runRevoke, maxShareBytes, findSecret } from './helpers.mjs';

let backend;
let limit;
before(async () => {
  backend = await startBackend();
  limit = await maxShareBytes(backend);
});
after(() => backend.stop());

const decrypt = (share, envelope) => openShare({ shareId: share.shareId, linkSecret: share.linkSecret, password: share.password, envelope, maxPayloadBytes: limit });
const bytesOf = async (response) => new Uint8Array(await response.arrayBuffer());
const token = () => randomBytes(32).toString('base64url');

async function expectError(response, status, error, reason) {
  const body = await response.text();
  assert.equal(response.status, status, body);
  const data = JSON.parse(body);
  assert.equal(data.error, error);
  if (reason) assert.equal(data.reason, reason);
}

test('Upload und Download: Text, Datei und beides', async () => {
  const file = { name: 'geheimer-plan.pdf', type: 'application/pdf', bytes: new Uint8Array(randomBytes(200000)) };
  for (const input of [{ text: 'Nur ein Text' }, { file }, { text: 'Text und Datei', file }]) {
    const share = await createShare(backend, input);
    const response = await api.open(backend, share.shareId, share.accessToken);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/octet-stream');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-hmf-opens-left'), 'unlimited');
    const opened = await decrypt(share, await bytesOf(response));
    assert.equal(opened.text, input.text ?? null);
    if (input.file) {
      assert.equal(opened.file.name, file.name);
      assert.deepEqual(Buffer.from(opened.file.bytes), Buffer.from(file.bytes));
    } else {
      assert.equal(opened.file, null);
    }
    // Ohne Einmalmodus bleibt die Freigabe verfügbar.
    assert.equal((await api.open(backend, share.shareId, share.accessToken)).status, 200);
  }
});

test('Laufzeiten: 1 Stunde, 24 Stunden, 7 Tage, 30 Tage; andere Werte werden abgelehnt', async () => {
  for (const expiresIn of [3600, 86400, 604800, 2592000]) {
    const now = Math.floor(Date.now() / 1000);
    const share = await createShare(backend, { text: 'x', expiresIn });
    assert.ok(Math.abs(share.expiresAt - (now + expiresIn)) <= 5);
    const status = await (await api.status(backend, share.shareId, { accessToken: share.accessToken })).json();
    assert.deepEqual(status, { state: 'active', expiresAt: share.expiresAt, size: share.envelope.length, maxOpens: 0, opensLeft: null, readerCanDelete: false });
  }
  for (const expiresIn of [0, 1, 3601, 604801, 2592001, 31536000, -3600, '1e3', '']) {
    const sealed = await sealShare({ text: 'x', maxPayloadBytes: limit });
    await expectError(await createRequest(backend, sealed, { expiresIn }), 400, 'invalid_request');
    assert.equal(storage.row(backend, sealed.shareId), undefined);
  }
});

test('Der Server speichert nur Chiffrat, Hashes und Verwaltungsdaten', async () => {
  const marker = `KLARTEXT-${randomBytes(8).toString('hex')}`;
  const fileName = `dateiname-${randomBytes(6).toString('hex')}.txt`;
  const share = await createShare(backend, { text: marker, file: { name: fileName, type: 'text/plain', bytes: Buffer.from(marker + '-in-der-datei') } });

  const row = storage.row(backend, share.shareId);
  assert.deepEqual(Object.keys(row).sort(), ['access_hash', 'delete_hash', 'ended_at', 'expires_at', 'id', 'max_opens', 'opens', 'protocol', 'reader_delete', 'size', 'state']);
  assert.equal(row.access_hash, createHash('sha256').update(Buffer.from(share.accessToken, 'base64url')).digest('hex'));
  assert.equal(row.delete_hash, createHash('sha256').update(Buffer.from(share.deleteToken, 'base64url')).digest('hex'));
  assert.equal(row.size, share.envelope.length);
  assert.deepEqual(readFileSync(storage.blobPath(backend, share.shareId)), Buffer.from(share.envelope));

  // Auch nach Statusabfrage, Abruf und Löschen liegen weder Klartext noch Geheimnisse auf dem Server.
  await api.status(backend, share.shareId, { accessToken: share.accessToken });
  await api.open(backend, share.shareId, share.accessToken);
  const dumpBefore = storage.dump(backend);
  await api.delete(backend, share.shareId, share.deleteToken);
  for (const haystack of [dumpBefore, storage.dump(backend), backend.logs()]) {
    assert.deepEqual(findSecret(haystack, marker), [], 'Klartext');
    assert.deepEqual(findSecret(haystack, fileName), [], 'Dateiname');
    for (const secret of [share.linkSecret, share.deleteSecret, share.accessToken, share.deleteToken]) {
      assert.ok(!haystack.includes(Buffer.from(secret)), 'Geheimnis als Text');
      assert.ok(!haystack.includes(Buffer.from(secret, 'base64url')), 'Geheimnis als Bytes');
      assert.ok(!haystack.includes(Buffer.from(Buffer.from(secret, 'base64url').toString('hex'))), 'Geheimnis als Hex');
    }
  }
});

test('Falsche, fehlende und vertauschte Nachweise: gleiche Antwort wie bei unbekannter ID, kein Zustandswechsel', async () => {
  const share = await createShare(backend, { text: 'geschützt', once: true });
  const other = await createShare(backend, { text: 'andere Freigabe' });
  const unknownId = randomBytes(16).toString('base64url');
  const before = storage.row(backend, share.shareId);

  const attempts = [
    ['open', { accessToken: token() }],
    ['open', { accessToken: other.accessToken }],
    ['open', { accessToken: share.deleteToken }],
    ['open', { accessToken: share.linkSecret }],
    ['status', { accessToken: token() }],
    ['status', { deleteToken: share.accessToken }],
    ['status', { accessToken: share.deleteToken }],
    ['delete', { deleteToken: token() }],
    ['delete', { deleteToken: share.accessToken }],
    ['delete', { deleteToken: share.linkSecret }],
    ['delete', { deleteToken: share.deleteSecret }],
    ['open', { accessToken: share.deleteSecret }],
    ['delete', { deleteToken: other.deleteToken }],
    // Ohne Erlaubnis des Absenders löscht der Abrufnachweis nichts.
    ['delete', { accessToken: share.accessToken }],
    ['delete', { accessToken: token() }],
  ];
  for (const [action, body] of attempts) {
    const wrong = await post(backend, `/api/shares/${share.shareId}/${action}`, body);
    const unknown = await post(backend, `/api/shares/${unknownId}/${action}`, body);
    assert.equal(wrong.status, 404, `${action} ${JSON.stringify(Object.keys(body))}`);
    assert.equal(await wrong.text(), await unknown.text());
    assert.equal(unknown.status, 404);
  }

  // Formfehler: fehlender Nachweis, falscher Schlüssel für die Aktion, beide zugleich, kein JSON.
  const malformed = [
    ['open', {}],
    ['open', { deleteToken: share.deleteToken }],
    ['delete', { accessToken: share.accessToken, deleteToken: share.deleteToken }],
    ['status', { accessToken: share.accessToken, deleteToken: share.deleteToken }],
    ['open', { accessToken: 123 }],
    ['open', [share.accessToken]],
  ];
  for (const [action, body] of malformed) {
    await expectError(await post(backend, `/api/shares/${share.shareId}/${action}`, body), 400, 'invalid_request');
  }
  const noJson = await fetch(`${backend.baseUrl}/api/shares/${share.shareId}/open`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ accessToken: share.accessToken }) });
  await expectError(noJson, 400, 'invalid_request');
  const formPost = await fetch(`${backend.baseUrl}/api/shares/${share.shareId}/open`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `accessToken=${share.accessToken}` });
  await expectError(formPost, 400, 'invalid_request');

  assert.deepEqual(storage.row(backend, share.shareId), before);
  assert.ok(storage.hasBlob(backend, share.shareId));
  // Die Einmalfreigabe ist nach all dem noch unverbraucht.
  const response = await api.open(backend, share.shareId, share.accessToken);
  assert.equal(response.status, 200);
  assert.equal((await decrypt(share, await bytesOf(response))).text, 'geschützt');
});

test('Seitenaufruf, Linkvorschau und Statusabfrage verbrauchen keine Einmalfreigabe', async () => {
  const share = await createShare(backend, { text: 'nur einmal', once: true });
  const before = storage.row(backend, share.shareId);
  const pageUrl = `${backend.baseUrl}/s/${share.shareId}`;
  const previewAgents = ['Mozilla/5.0', 'WhatsApp/2.23', 'Slackbot-LinkExpanding 1.0', 'facebookexternalhit/1.1', 'TelegramBot (like TwitterBot)', 'Twitterbot/1.0'];

  for (const agent of previewAgents) {
    for (const method of ['GET', 'HEAD']) {
      const response = await fetch(pageUrl, { method, headers: { 'User-Agent': agent } });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /^text\/html/);
      const html = await response.text();
      assert.ok(!html.includes(share.shareId), 'Seite ist für jede ID gleich');
    }
  }
  // Auch direkte GET/HEAD-Zugriffe auf die Schnittstelle liefern nichts und ändern nichts.
  for (const path of [`/api/shares/${share.shareId}/open`, `/api/shares/${share.shareId}/status`, `/api/shares/${share.shareId}/delete`, `/api/shares/${share.shareId}`, '/api/shares']) {
    for (const method of ['GET', 'HEAD', 'PUT', 'DELETE']) {
      const response = await fetch(backend.baseUrl + path, { method });
      assert.ok([404, 405].includes(response.status), `${method} ${path} → ${response.status}`);
    }
  }
  for (let i = 0; i < 3; i++) {
    assert.equal((await api.status(backend, share.shareId, { accessToken: share.accessToken })).status, 200);
    assert.equal((await api.status(backend, share.shareId, { deleteToken: share.deleteToken })).status, 200);
  }
  assert.deepEqual(storage.row(backend, share.shareId), before);

  const response = await api.open(backend, share.shareId, share.accessToken);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-hmf-opens-left'), '0');
  assert.equal((await decrypt(share, await bytesOf(response))).text, 'nur einmal');
});

test('Einmalmodus: der erste Abruf beendet die Freigabe und entfernt die Daten', async () => {
  const share = await createShare(backend, { text: 'einmalig', once: true });
  assert.equal((await api.open(backend, share.shareId, share.accessToken)).status, 200);

  await expectError(await api.open(backend, share.shareId, share.accessToken), 410, 'gone', 'consumed');
  await expectError(await api.status(backend, share.shareId, { accessToken: share.accessToken }), 410, 'gone', 'consumed');
  await expectError(await api.status(backend, share.shareId, { deleteToken: share.deleteToken }), 410, 'gone', 'consumed');
  await expectError(await api.delete(backend, share.shareId, share.deleteToken), 410, 'gone', 'consumed');
  // Ohne Nachweis bleibt auch eine verbrauchte Freigabe von einer unbekannten nicht unterscheidbar.
  await expectError(await api.open(backend, share.shareId, token()), 404, 'not_found');

  const row = storage.row(backend, share.shareId);
  assert.equal(row.state, 'consumed');
  assert.ok(row.ended_at > 0);
  assert.ok(!storage.hasBlob(backend, share.shareId));
});

test('Gleichzeitige Einmalabrufe: höchstens eine Antwort mit Inhalt', async () => {
  for (let round = 0; round < 5; round++) {
    const share = await createShare(backend, { text: `Runde ${round}`, file: { name: 'f.bin', type: '', bytes: new Uint8Array(randomBytes(300000)) }, once: true });
    const responses = await Promise.all(Array.from({ length: 24 }, () => api.open(backend, share.shareId, share.accessToken)));
    const bodies = await Promise.all(responses.map(async (response) => ({ status: response.status, body: await bytesOf(response) })));
    const winners = bodies.filter((entry) => entry.status === 200);
    const losers = bodies.filter((entry) => entry.status !== 200);

    assert.equal(winners.length, 1, `Runde ${round}: ${bodies.map((entry) => entry.status).join(',')}`);
    assert.equal((await decrypt(share, winners[0].body)).text, `Runde ${round}`);
    for (const loser of losers) {
      assert.equal(loser.status, 410);
      assert.deepEqual(JSON.parse(Buffer.from(loser.body).toString()), { error: 'gone', reason: 'consumed' });
    }
    assert.ok(!storage.hasBlob(backend, share.shareId));
  }
});

test('Gleichzeitig öffnen und löschen: danach ist die Freigabe in jedem Fall beendet', async () => {
  for (let round = 0; round < 5; round++) {
    const share = await createShare(backend, { text: 'Wettlauf', once: true });
    const [opened, deleted] = await Promise.all([api.open(backend, share.shareId, share.accessToken), api.delete(backend, share.shareId, share.deleteToken)]);
    // Genau eine der beiden Aktionen gewinnt.
    assert.deepEqual([opened.status, deleted.status].sort(), [200, 410]);
    await opened.arrayBuffer();
    assert.notEqual(storage.row(backend, share.shareId).state, 'active');
    assert.ok(!storage.hasBlob(backend, share.shareId));
  }
});

test('Löschlink: beendet die Freigabe sofort, Leselink und Löschlink haben getrennte Rechte', async () => {
  const share = await createShare(backend, { text: 'wird zurückgezogen' });

  // Der Löschnachweis öffnet nichts, der Abrufnachweis löscht nichts (siehe auch Test zu vertauschten Nachweisen).
  await expectError(await api.open(backend, share.shareId, share.deleteToken), 404, 'not_found');
  await expectError(await api.delete(backend, share.shareId, share.accessToken), 404, 'not_found');
  await expectError(await api.readerDelete(backend, share.shareId, share.accessToken), 404, 'not_found');
  assert.equal(storage.row(backend, share.shareId).state, 'active');
  // Aus dem Löschgeheimnis lässt sich der Inhalt nicht entschlüsseln.
  for (const secret of [share.deleteSecret, share.deleteToken]) {
    await assert.rejects(openShare({ shareId: share.shareId, linkSecret: secret, envelope: share.envelope, maxPayloadBytes: limit }), ProtocolError);
  }

  const response = await api.delete(backend, share.shareId, share.deleteToken);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { state: 'deleted' });
  assert.ok(!storage.hasBlob(backend, share.shareId));

  await expectError(await api.open(backend, share.shareId, share.accessToken), 410, 'gone', 'deleted');
  await expectError(await api.status(backend, share.shareId, { accessToken: share.accessToken }), 410, 'gone', 'deleted');
  await expectError(await api.delete(backend, share.shareId, share.deleteToken), 410, 'gone', 'deleted');
});

test('Ablauf: eine abgelaufene Freigabe ist sofort gesperrt, auch ohne Bereinigungsjob', async () => {
  const now = Math.floor(Date.now() / 1000);
  const share = await createShare(backend, { text: 'läuft ab' });
  const once = await createShare(backend, { text: 'läuft ab, einmalig', once: true });
  const untouched = await createShare(backend, { text: 'läuft ab, niemand fragt' });
  for (const entry of [share, once, untouched]) storage.update(backend, entry.shareId, { expires_at: now - 1 });

  // Falscher Nachweis: weiterhin 404 und keine Änderung.
  await expectError(await api.open(backend, share.shareId, token()), 404, 'not_found');
  assert.equal(storage.row(backend, share.shareId).state, 'active');
  assert.ok(storage.hasBlob(backend, share.shareId));

  await expectError(await api.open(backend, share.shareId, share.accessToken), 410, 'gone', 'expired');
  await expectError(await api.open(backend, once.shareId, once.accessToken), 410, 'gone', 'expired');
  await expectError(await api.status(backend, share.shareId, { deleteToken: share.deleteToken }), 410, 'gone', 'expired');
  await expectError(await api.delete(backend, share.shareId, share.deleteToken), 410, 'gone', 'expired');
  // Der erste berechtigte Zugriff nach Ablauf entfernt die Daten.
  assert.equal(storage.row(backend, share.shareId).state, 'expired');
  assert.ok(!storage.hasBlob(backend, share.shareId));
  assert.ok(!storage.hasBlob(backend, once.shareId));

  // Den Rest erledigt der Bereinigungsjob.
  assert.ok(storage.hasBlob(backend, untouched.shareId));
  runCleanup(backend);
  assert.equal(storage.row(backend, untouched.shareId).state, 'expired');
  assert.ok(!storage.hasBlob(backend, untouched.shareId));

  // Grenzfall: läuft genau jetzt ab → gesperrt; läuft gleich ab → noch offen.
  const edge = await createShare(backend, { text: 'Grenze' });
  storage.update(backend, edge.shareId, { expires_at: Math.floor(Date.now() / 1000) + 30 });
  assert.equal((await api.open(backend, edge.shareId, edge.accessToken)).status, 200);
  storage.update(backend, edge.shareId, { expires_at: Math.floor(Date.now() / 1000) });
  await expectError(await api.open(backend, edge.shareId, edge.accessToken), 410, 'gone', 'expired');
});

test('Bereinigung: wiederholbar, entfernt Reste und alte Vermerke, lässt Aktives in Ruhe', async () => {
  const now = Math.floor(Date.now() / 1000);
  const old = new Date((now - 2 * 3600) * 1000);
  const active = await createShare(backend, { text: 'bleibt' });
  const expired = await createShare(backend, { text: 'abgelaufen' });
  const ancient = await createShare(backend, { text: 'längst vorbei' });
  const stuck = await createShare(backend, { text: 'verbraucht, Datei blieb liegen', once: true });
  storage.update(backend, expired.shareId, { expires_at: now - 10 });
  storage.update(backend, ancient.shareId, { expires_at: now - 40 * 86400 });
  // Verbraucht, aber das Chiffrat liegt noch da (z. B. Absturz zwischen Zustandswechsel und Entfernen).
  storage.update(backend, stuck.shareId, { state: 'consumed', ended_at: now - 5 });

  const orphanId = randomBytes(16).toString('base64url');
  const freshOrphanId = randomBytes(16).toString('base64url');
  writeFileSync(storage.blobPath(backend, orphanId), 'verwaist');
  utimesSync(storage.blobPath(backend, orphanId), old, old);
  writeFileSync(storage.blobPath(backend, freshOrphanId), 'gehört vielleicht zu einem laufenden Upload');
  mkdirSync(join(backend.dataDir, 'tmp'), { recursive: true });
  const stale = join(backend.dataDir, 'tmp', `${randomBytes(16).toString('hex')}.part`);
  const fresh = join(backend.dataDir, 'tmp', `${randomBytes(16).toString('hex')}.part`);
  writeFileSync(stale, 'abgebrochen');
  utimesSync(stale, old, old);
  writeFileSync(fresh, 'läuft noch');

  const first = runCleanup(backend);
  assert.ok(first.expired >= 2 && first.blobs >= 3 && first.orphans >= 1 && first.uploads >= 1 && first.tombstones >= 1, JSON.stringify(first));

  assert.equal(storage.row(backend, active.shareId).state, 'active');
  assert.ok(storage.hasBlob(backend, active.shareId));
  assert.equal(storage.row(backend, expired.shareId).state, 'expired');
  assert.ok(!storage.hasBlob(backend, expired.shareId));
  assert.equal(storage.row(backend, ancient.shareId), undefined, 'alter Vermerk ist entfernt');
  assert.ok(!storage.hasBlob(backend, ancient.shareId));
  assert.ok(!storage.hasBlob(backend, stuck.shareId));
  assert.ok(!existsSync(storage.blobPath(backend, orphanId)));
  assert.ok(existsSync(storage.blobPath(backend, freshOrphanId)));
  assert.ok(!existsSync(stale));
  assert.ok(existsSync(fresh));

  // Zweiter Lauf: nichts mehr zu tun, nichts geht kaputt.
  assert.deepEqual(runCleanup(backend), { expired: 0, blobs: 0, orphans: 0, uploads: 0, tombstones: 0 });
  assert.equal((await api.open(backend, active.shareId, active.accessToken)).status, 200);
  await expectError(await api.open(backend, expired.shareId, expired.accessToken), 410, 'gone', 'expired');
  await expectError(await api.open(backend, ancient.shareId, ancient.accessToken), 404, 'not_found');

  // Die ID eines entfernten Vermerks bleibt für immer gesperrt. Sonst könnte, wer den Leselink kennt, unter
  // derselben ID (und damit unter demselben Link und Schlüssel) neuen Inhalt ablegen.
  assert.ok(storage.retired(backend).includes(createHash('sha256').update(ancient.shareId).digest('hex')));
  const forged = await sealShare({ text: 'untergeschoben', maxPayloadBytes: limit });
  await expectError(await createRequest(backend, { ...forged, shareId: ancient.shareId, accessVerifier: ancient.accessVerifier }), 409, 'conflict');
  runCleanup(backend);
  await expectError(await createRequest(backend, { ...forged, shareId: ancient.shareId }), 409, 'conflict');
  await expectError(await api.open(backend, ancient.shareId, ancient.accessToken), 404, 'not_found');

  const past = new Date((now - 2 * 3600) * 1000);
  utimesSync(storage.blobPath(backend, freshOrphanId), past, past);
  utimesSync(fresh, past, past);
  runCleanup(backend);
  assert.ok(!existsSync(storage.blobPath(backend, freshOrphanId)));
  assert.ok(!existsSync(fresh));
});

test('Manipulierte Daten auf dem Server: der Empfänger zeigt nichts an', async () => {
  const a = await createShare(backend, { text: 'Original A' });
  const b = await createShare(backend, { text: 'Original B' });

  // Ein Byte im gespeicherten Chiffrat kippen.
  const path = storage.blobPath(backend, a.shareId);
  const blob = readFileSync(path);
  blob[blob.length - 20] ^= 0x80;
  writeFileSync(path, blob);
  await assert.rejects(decrypt(a, await bytesOf(await api.open(backend, a.shareId, a.accessToken))), (error) => error.code === 'decrypt_failed');

  // Chiffrat einer anderen Freigabe unterschieben.
  writeFileSync(path, readFileSync(storage.blobPath(backend, b.shareId)));
  await assert.rejects(decrypt(a, await bytesOf(await api.open(backend, a.shareId, a.accessToken))), (error) => error.code === 'decrypt_failed');
  // Gegenprobe: B selbst ist unversehrt.
  assert.equal((await decrypt(b, await bytesOf(await api.open(backend, b.shareId, b.accessToken)))).text, 'Original B');
});

test('Übergrößen: Limit gilt für angekündigte und für tatsächlich gesendete Bytes', async () => {
  const maxEnvelope = limit + 34816;

  // Genau am Limit: erlaubt.
  const full = await sealShare({ text: '', file: { name: 'voll.bin', type: '', bytes: new Uint8Array(limit) }, maxPayloadBytes: limit });
  assert.ok(full.envelope.length <= maxEnvelope);
  const accepted = await createRequest(backend, full);
  assert.equal(accepted.status, 201, await accepted.text());
  await api.delete(backend, full.shareId, full.deleteToken);

  // Ein Byte über der erlaubten Hülle, ehrlich angekündigt.
  const sealed = await sealShare({ text: 'x', maxPayloadBytes: limit });
  const tooBig = new Uint8Array(maxEnvelope + 1);
  tooBig[0] = 1;
  const declared = await createRequest(backend, sealed, { body: tooBig });
  assert.equal(declared.status, 413);
  assert.equal(storage.row(backend, sealed.shareId), undefined);
  assert.ok(!storage.hasBlob(backend, sealed.shareId));

  // Ohne Längenangabe (chunked): die Anwendung zählt mit und bricht ab. Manche Webserver lehnen solche Uploads schon vorher ab.
  const chunked = await sendChunked(backend, sealed, tooBig);
  assert.ok([400, 411, 413].includes(chunked.status), `Status ${chunked.status}`);
  assert.equal(storage.row(backend, sealed.shareId), undefined);
  assert.ok(!storage.hasBlob(backend, sealed.shareId));

  // Der Client kann das Limit nicht über Kopfzeilen anheben.
  const again = await createRequest(backend, sealed, { body: tooBig, headers: { 'X-Hmf-Max-Bytes': String(10 * maxEnvelope) } });
  assert.equal(again.status, 413);

  // Es bleiben keine Upload-Reste liegen.
  // (Der Server verarbeitet einen abgewiesenen Upload unter Umständen noch kurz zu Ende.)
  const tmp = join(backend.dataDir, 'tmp');
  let leftovers = [];
  for (let i = 0; i < 100; i++) {
    leftovers = existsSync(tmp) ? readdirSync(tmp) : [];
    if (leftovers.length === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.deepEqual(leftovers, []);
});

test('IDs, die sich nur in Groß- und Kleinschreibung unterscheiden, teilen sich keine Datei', async () => {
  // Auf Dateisystemen ohne Unterscheidung der Schreibweise (macOS, Windows) dürfte eine fremde Freigabe mit
  // „fast gleicher“ ID das Chiffrat einer bestehenden sonst überschreiben oder beim Löschen mitnehmen.
  const flipCase = (id) => {
    const index = [...id].findIndex((char, i) => i < 21 && /[a-zA-Z]/.test(char));
    const char = id[index];
    return id.slice(0, index) + (char === char.toLowerCase() ? char.toUpperCase() : char.toLowerCase()) + id.slice(index + 1);
  };
  const victim = await createShare(backend, { text: 'bleibt unberührt' });
  const blobsBefore = storage.blobCount(backend);
  const attacker = await sealShare({ text: 'Angreifer', maxPayloadBytes: limit });
  const twinId = flipCase(victim.shareId);
  assert.notEqual(twinId, victim.shareId);
  assert.equal(twinId.toLowerCase(), victim.shareId.toLowerCase());

  // Die Zwillings-ID ist eine eigene, gültige Freigabe mit eigener Datei.
  assert.equal((await createRequest(backend, { ...attacker, shareId: twinId })).status, 201);
  assert.equal(storage.blobCount(backend), blobsBefore + 1);
  assert.notEqual(storage.blobPath(backend, twinId).toLowerCase(), storage.blobPath(backend, victim.shareId).toLowerCase());
  assert.deepEqual(readFileSync(storage.blobPath(backend, victim.shareId)), Buffer.from(victim.envelope));

  // Löschen und Bereinigen der Zwillings-Freigabe lässt die ursprüngliche in Ruhe.
  const { deriveDeleteToken } = await import('../frontend/js/protocol.js');
  assert.equal((await api.delete(backend, twinId, await deriveDeleteToken(attacker.shareId, attacker.deleteSecret))).status, 200);
  assert.ok(!storage.hasBlob(backend, twinId));
  assert.ok(storage.hasBlob(backend, victim.shareId));
  runCleanup(backend);
  assert.equal(storage.blobCount(backend), blobsBefore);
  const response = await api.open(backend, victim.shareId, victim.accessToken);
  assert.equal(response.status, 200);
  assert.equal((await decrypt(victim, await bytesOf(response))).text, 'bleibt unberührt');

  // Jede ID hat genau eine Schreibweise: nicht kanonisches Base64url wird überall abgelehnt.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const nonCanonical = victim.shareId.slice(0, 21) + alphabet[alphabet.indexOf(victim.shareId[21]) | 1];
  assert.notEqual(nonCanonical, victim.shareId);
  await expectError(await createRequest(backend, { ...attacker, shareId: nonCanonical }), 400, 'invalid_request');
  await expectError(await api.open(backend, nonCanonical, victim.accessToken), 404, 'not_found');
  await expectError(await api.open(backend, victim.shareId + '%0A', victim.accessToken), 404, 'not_found');
});

function sendChunked(backend, sealed, body) {
  const url = new URL(backend.baseUrl + '/api/shares');
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const request = client.request(
      url,
      {
        method: 'POST',
        rejectUnauthorized: false,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Transfer-Encoding': 'chunked',
          'X-Hmf-Protocol': '1',
          'X-Hmf-Share-Id': sealed.shareId,
          'X-Hmf-Access-Verifier': sealed.accessVerifier,
          'X-Hmf-Delete-Verifier': sealed.deleteVerifier,
          'X-Hmf-Expires-In': '3600',
          'X-Hmf-Max-Opens': '0',
          'X-Hmf-Reader-Delete': '0',
        },
      },
      (response) => {
        response.resume();
        response.on('end', () => resolve({ status: response.statusCode }));
      },
    );
    request.on('error', (error) => (error.code === 'EPIPE' || error.code === 'ECONNRESET' ? resolve({ status: 413 }) : reject(error)));
    for (let offset = 0; offset < body.length; offset += 1 << 20) request.write(body.subarray(offset, offset + (1 << 20)));
    request.end();
  });
}

test('Ungültige Uploads werden abgelehnt und hinterlassen nichts', async () => {
  const sealed = await sealShare({ text: 'x', maxPayloadBytes: limit });
  const wrongVersionBody = sealed.envelope.slice();
  wrongVersionBody[0] = 2;
  const cases = [
    [{ headers: { 'X-Hmf-Protocol': '2' } }, 400, 'unsupported_protocol'],
    [{ headers: { 'X-Hmf-Protocol': '' } }, 400, 'unsupported_protocol'],
    [{ headers: { 'X-Hmf-Share-Id': 'zu-kurz' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Share-Id': '../../../etc/passwd.....' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Share-Id': sealed.shareId + 'A' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Access-Verifier': 'kurz' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Delete-Verifier': sealed.accessVerifier } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Delete-Verifier': 'A'.repeat(42) + '+' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Max-Opens': 'ja' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Max-Opens': '' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Max-Opens': '-1' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Max-Opens': '101' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Max-Opens': '1.5' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Max-Opens': '0001' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Reader-Delete': 'ja' } }, 400, 'invalid_request'],
    [{ headers: { 'X-Hmf-Reader-Delete': '' } }, 400, 'invalid_request'],
    [{ body: new Uint8Array(0) }, 400, 'invalid_request'],
    [{ body: sealed.envelope.subarray(0, 49) }, 400, 'invalid_request'],
    [{ body: wrongVersionBody }, 400, 'invalid_request'],
  ];
  for (const [options, status, error] of cases) {
    await expectError(await createRequest(backend, sealed, options), status, error);
    assert.equal(storage.row(backend, sealed.shareId), undefined, JSON.stringify(options.headers ?? 'body'));
  }

  // Eine vergebene ID kann nicht überschrieben werden.
  assert.equal((await createRequest(backend, sealed)).status, 201);
  const intruder = await sealShare({ text: 'überschreiben', maxPayloadBytes: limit });
  await expectError(await createRequest(backend, { ...intruder, shareId: sealed.shareId }), 409, 'conflict');
  assert.deepEqual(readFileSync(storage.blobPath(backend, sealed.shareId)), Buffer.from(sealed.envelope));
  // Auch nach dem Löschen bleibt die ID gesperrt.
  await api.delete(backend, sealed.shareId, sealed.deleteToken);
  await expectError(await createRequest(backend, { ...intruder, shareId: sealed.shareId }), 409, 'conflict');
});

test('Seiten: Sicherheitskopfzeilen, keine Cookies, keine fremden Quellen', async () => {
  const id = randomBytes(16).toString('base64url');
  const paths = ['/', '/so-funktionierts', '/passwort-generator', '/passwort-generator/so-funktionierts', `/s/${id}`, `/d/${id}`, '/gibt-es-nicht', `/api/shares/${id}/status`];
  assert.match((await fetch(backend.baseUrl + '/')).headers.get('content-security-policy'), /require-trusted-types-for 'script'; trusted-types 'none'/);
  for (const path of paths) {
    const response = await fetch(backend.baseUrl + path);
    const body = await response.text();
    const headers = response.headers;
    assert.equal(headers.get('set-cookie'), null, path);
    // Öffentliche Seiten werden bei jedem Aufruf gegengeprüft, alles andere wird nie zwischengespeichert.
    const publicPage = ['/', '/so-funktionierts', '/passwort-generator', '/passwort-generator/so-funktionierts'].includes(path);
    assert.equal(headers.get('cache-control'), publicPage ? 'no-cache' : 'no-store', path);
    assert.equal(headers.get('referrer-policy'), 'no-referrer', path);
    assert.equal(headers.get('x-content-type-options'), 'nosniff', path);
    const csp = headers.get('content-security-policy');
    assert.match(csp, /default-src 'none'/, path);
    assert.match(csp, /frame-ancestors 'none'/, path);
    assert.ok(!/unsafe-inline|unsafe-eval|https?:|\*/.test(csp), path);
    if (headers.get('content-type').startsWith('text/html')) {
      assert.match(csp, /script-src 'self'/);
      assert.match(csp, /form-action 'none'/);
      assert.match(csp, /base-uri 'none'/);
      // Keine eingebetteten Skripte oder Stile, keine fremden Adressen.
      // Einzige Ausnahme: Datenblöcke mit strukturierten Daten, die nicht ausgeführt werden.
      assert.ok(!/<script(?![^>]*\ssrc=)(?! type="application\/ld\+json">)/.test(body), path);
      assert.ok(!/<style|\sstyle=|\son[a-z]+=/.test(body), path);
      // Nichts wird von fremden Adressen geladen. Nach außen führen nur gewöhnliche Links zu hmforge.de
      // (Datenschutz, Impressum, Missbrauch melden), und die geben weder Herkunft noch Fensterbezug weiter.
      for (const [, url] of body.matchAll(/\ssrc="([^"]+)"/g)) {
        assert.ok(url.startsWith('/') && !url.startsWith('//'), `${path}: ${url}`);
      }
      for (const [tag, url] of body.matchAll(/<[a-z]+\s[^>]*?href="([^"]+)"[^>]*>/g)) {
        if ((url.startsWith('/') && !url.startsWith('//')) || url.startsWith('#')) continue;
        assert.match(tag, /^<a\s/, `${path}: ${tag}`);
        assert.match(url, /^https:\/\/(hmforge\.de\/|github\.com\/[a-z0-9-]+\/hmf-tools$)/, `${path}: ${url}`);
        assert.match(tag, /rel="noopener noreferrer"/, `${path}: ${tag}`);
        assert.match(tag, /target="_blank"/, `${path}: ${tag}`);
      }
    }
  }
  assert.equal((await fetch(backend.baseUrl + '/gibt-es-nicht')).status, 404);
  assert.equal((await fetch(backend.baseUrl + '/s/zu-kurz')).status, 404);
  assert.equal((await fetch(backend.baseUrl + '/', { method: 'POST' })).status, 405);

  const home = await (await fetch(backend.baseUrl + '/')).text();
  for (const text of ['Passwörter und Dateien sicher verschicken', 'Ohne Anmeldung · Sicher · Kostenlos', 'So läuft es ab', 'Passwort erzeugen', 'Animation anhalten', 'HMF Tools ist ein Projekt von HM Forge.', '<a class="hd__link" href="/passwort-generator"><span class="hd__full">Passwort-Generator</span><span class="hd__short">Generator</span></a>', 'Open Source', 'Klon mich', 'höchstens 50 MB', 'Der Browser verschlüsselt alles, bevor es das Gerät verlässt. Öffnen kann nur, wer den vollständigen Link hat.', 'Text einfügen', 'und / oder', 'Dateien hierher ziehen', 'Dateien auswählen', 'Bis zu 20 Dateien', 'Einstellungen', 'Läuft ab nach', 'Nur einmal öffnen', 'Leser darf löschen', 'Löschen nach', 'Zusätzliches Passwort', 'Nicht einmal wir als Betreiber', 'Missbrauch melden', 'Verschlüsseln und Link erstellen', 'Diesen Link nicht weitergeben', 'Der Schlüssel steckt im Leselink. Er gehört nur an Personen, die den Inhalt sehen dürfen.', 'Datenschutz', 'Impressum', 'So funktioniert’s']) {
    assert.ok(home.includes(text), text);
  }
  assert.match(home, /<input type="radio" name="expires" id="expires-604800" value="604800" checked><span>7 Tage<\/span>/);
  assert.equal(home.match(/name="expires"[^>]* checked/g).length, 1);
  assert.equal(home.match(/class="tip__btn"/g).length, 5, 'jede Einstellung hat ihre Erklärung hinter einem Fragezeichen');
  // Datenschutz, Impressum und Missbrauchsmeldung führen zu hmforge.de.
  if (!backend.external) {
    assert.match(home, /<a href="https:\/\/hmforge\.de\/datenschutzerklaerung\/" rel="noopener noreferrer" target="_blank">Datenschutz<\/a>/);
    assert.match(home, /<a href="https:\/\/hmforge\.de\/impressum\/" rel="noopener noreferrer" target="_blank">Impressum<\/a>/);
    assert.match(home, /<a href="https:\/\/hmforge\.de\/erstgespraech\/" rel="noopener noreferrer" target="_blank">Missbrauch melden<\/a>/);
    assert.match(home, /<a class="ft__logo" href="https:\/\/hmforge\.de\/" rel="noopener noreferrer" target="_blank"><img src="\/assets\/[0-9a-f]+\/img\/hmforge-logo-white\.svg" alt="HM Forge"/);
    const sharePage = await (await fetch(`${backend.baseUrl}/s/${id}`)).text();
    assert.match(sharePage, /<a href="https:\/\/hmforge\.de\/erstgespraech\/" rel="noopener noreferrer" target="_blank">Missbrauch melden<\/a>/);
  }
  // Kopfzeile: Teilen, Passwort-Generator, So funktioniert’s.
  assert.match(home, /<nav class="hd__nav"[^>]*>\s*<a class="hd__link" href="\/" aria-current="page">Teilen<\/a>/);
  if (!backend.external) assert.equal(home.match(/class="hd__link"/g).length, 2, 'Kopfzeile: nur die Werkzeuge');
  // „So funktioniert’s“ steht unter der Eingabe, nicht im Kopf der Seite.
  assert.match(home, /<\/section>[\s\S]*<p class="how-link"><a href="\/so-funktionierts">So funktioniert’s<\/a><\/p>/);
  assert.ok(!/<section class="hero">(?:(?!<\/section>)[\s\S])*So funktioniert’s/.test(home));
  const how = await (await fetch(backend.baseUrl + '/so-funktionierts')).text();
  for (const text of ['So läuft es ab', 'Der Link besteht aus zwei Teilen', 'Wer sieht was?', 'Wir (Server)', 'Häufige Fragen', 'Für Techies', 'Unter der Haube', 'AES-256-GCM', 'HKDF-SHA-256', 'PBKDF2-HMAC-SHA-256', 'Forken und selbst hosten', 'AGPL-3.0', 'npm run build']) {
    assert.ok(how.includes(text), text);
  }
  assert.match(how, /<script type="module" src="\/assets\/[0-9a-f]+\/js\/how\.js">/);
  assert.match(how, /<a class="btn" href="https:\/\/github\.com\/[a-z0-9-]+\/hmf-tools" rel="noopener noreferrer" target="_blank">Zum Quellcode<\/a>/);
  assert.match(home, /<code>git clone https:\/\/github\.com\/[a-z0-9-]+\/hmf-tools\.git<\/code>/);
  // Jede Seite hat ihre eigene Beschreibung; Fehlerseiten haben keine.
  assert.match(home, /<meta name="description" content="Texte und Dateien verschlüsselt teilen[^"]+">/);
  assert.match(how, /<meta name="description" content="So funktioniert das verschlüsselte Teilen[^"]+">/);
  assert.ok(!(await (await fetch(backend.baseUrl + '/gibt-es-nicht')).text()).includes('name="description"'));
  assert.equal((await fetch(backend.baseUrl + '/.user.ini')).status === 200, false, '.user.ini wird nicht ausgeliefert');
  const generator = await (await fetch(backend.baseUrl + '/passwort-generator')).text();
  assert.match(generator, /<p class="how-link"><a href="\/passwort-generator\/so-funktionierts">So funktioniert’s<\/a><\/p>/);
  const generatorHow = await (await fetch(backend.baseUrl + '/passwort-generator/so-funktionierts')).text();
  for (const text of ['So funktioniert der Passwort-Generator', 'Für Techies', 'crypto.getRandomValues', 'Fisher-Yates']) assert.ok(generatorHow.includes(text), text);
  for (const text of ['Passwort-Generator', 'Neu erzeugen', 'Ähnliche Zeichen vermeiden', 'nicht an den Server gesendet']) assert.ok(generator.includes(text), text);
  assert.match(generator, /<script type="module" src="\/assets\/[0-9a-f]+\/js\/generator\.js">/);
  assert.ok(!/quantensicher/i.test(home + (await (await fetch(backend.baseUrl + '/so-funktionierts')).text())));
});

test('Quellcode, Konfiguration und Daten sind über den Webserver nicht erreichbar', async () => {
  const share = await createShare(backend, { text: 'x' });
  const paths = ['/bin/revoke.php', '/src/App.php', '/src/Modules.php', '/src/builtin-modules.php', '/modules/beispiel/module.php', '/tools/publish.mjs', '/config/config.php', '/config/config.example.php', '/var/shares.sqlite', `/var/blobs/${share.shareId}.bin`, `/blobs/${share.shareId}.bin`, '/README.md', '/docs/protokoll-v1.md', '/LICENSE', '/package.json', '/.htaccess', '/public/index.php', '/build/manifest.json', '/bin/cleanup.php', '/tests/helpers.mjs', '/.gitignore', '/../config/config.example.php', '/assets/../../config/config.example.php', '/assets/%2e%2e/%2e%2e/config/config.example.php'];
  for (const path of paths) {
    const response = await fetch(backend.baseUrl + path);
    const body = await response.text();
    assert.ok([403, 404].includes(response.status), `${path} → ${response.status}`);
    assert.ok(!body.includes('<?php') && !body.includes('SQLite format') && !body.includes('max_share_bytes'), path);
  }
});

test('Begrenzte Öffnungen: der Server zählt mit und entfernt die Daten nach der letzten', async () => {
  const share = await createShare(backend, { text: 'dreimal', maxOpens: 3 });
  assert.equal(storage.row(backend, share.shareId).max_opens, 3);
  const statusOf = async () => (await api.status(backend, share.shareId, { accessToken: share.accessToken })).json();
  assert.deepEqual(await statusOf(), { state: 'active', expiresAt: share.expiresAt, size: share.envelope.length, maxOpens: 3, opensLeft: 3, readerCanDelete: false });

  for (const left of [2, 1, 0]) {
    // Falsche Nachweise und Statusabfragen zählen nicht.
    await expectError(await api.open(backend, share.shareId, token()), 404, 'not_found');
    const response = await api.open(backend, share.shareId, share.accessToken);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-hmf-opens-left'), String(left));
    assert.equal((await decrypt(share, await bytesOf(response))).text, 'dreimal');
    if (left > 0) assert.equal((await statusOf()).opensLeft, left);
  }
  await expectError(await api.open(backend, share.shareId, share.accessToken), 410, 'gone', 'consumed');
  await expectError(await api.status(backend, share.shareId, { deleteToken: share.deleteToken }), 410, 'gone', 'consumed');
  const row = storage.row(backend, share.shareId);
  assert.equal(row.state, 'consumed');
  assert.equal(row.opens, 3);
  assert.ok(!storage.hasBlob(backend, share.shareId));

  // Die Obergrenze selbst ist erlaubt.
  const many = await createShare(backend, { text: 'x', maxOpens: 100 });
  assert.equal((await (await api.status(backend, many.shareId, { accessToken: many.accessToken })).json()).opensLeft, 100);
});

test('Gleichzeitige Abrufe bei begrenzten Öffnungen: genau so viele Antworten mit Inhalt wie erlaubt', async () => {
  for (let round = 0; round < 3; round++) {
    const share = await createShare(backend, { text: `Runde ${round}`, file: { name: 'f.bin', type: '', bytes: new Uint8Array(randomBytes(200000)) }, maxOpens: 3 });
    const responses = await Promise.all(Array.from({ length: 24 }, () => api.open(backend, share.shareId, share.accessToken)));
    const bodies = await Promise.all(responses.map(async (response) => ({ status: response.status, left: response.headers.get('x-hmf-opens-left'), body: await bytesOf(response) })));
    const winners = bodies.filter((entry) => entry.status === 200);
    assert.equal(winners.length, 3, bodies.map((entry) => entry.status).join(','));
    assert.deepEqual(winners.map((entry) => entry.left).sort(), ['0', '1', '2']);
    for (const winner of winners) assert.equal((await decrypt(share, winner.body)).text, `Runde ${round}`);
    for (const loser of bodies.filter((entry) => entry.status !== 200)) {
      assert.equal(loser.status, 410);
      assert.deepEqual(JSON.parse(Buffer.from(loser.body).toString()), { error: 'gone', reason: 'consumed' });
    }
    assert.equal(storage.row(backend, share.shareId).opens, 3);
    assert.ok(!storage.hasBlob(backend, share.shareId));
  }
});

test('Leser darf löschen: nur mit Erlaubnis des Absenders und nur mit gültigem Abrufnachweis', async () => {
  const allowed = await createShare(backend, { text: 'Leser darf löschen', readerDelete: true });
  const denied = await createShare(backend, { text: 'Leser darf nicht löschen' });
  assert.equal((await (await api.status(backend, allowed.shareId, { accessToken: allowed.accessToken })).json()).readerCanDelete, true);
  assert.equal((await (await api.status(backend, denied.shareId, { accessToken: denied.accessToken })).json()).readerCanDelete, false);

  // Ohne Erlaubnis: dieselbe Antwort wie bei unbekannter Freigabe, nichts ändert sich.
  await expectError(await api.readerDelete(backend, denied.shareId, denied.accessToken), 404, 'not_found');
  assert.equal(storage.row(backend, denied.shareId).state, 'active');
  // Mit Erlaubnis, aber falschem oder fremdem Nachweis: ebenso.
  for (const wrong of [token(), denied.accessToken, allowed.deleteToken, allowed.linkSecret]) {
    await expectError(await api.readerDelete(backend, allowed.shareId, wrong), 404, 'not_found');
  }
  assert.equal(storage.row(backend, allowed.shareId).state, 'active');

  const response = await api.readerDelete(backend, allowed.shareId, allowed.accessToken);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { state: 'deleted' });
  assert.ok(!storage.hasBlob(backend, allowed.shareId));
  await expectError(await api.open(backend, allowed.shareId, allowed.accessToken), 410, 'gone', 'deleted');
  await expectError(await api.readerDelete(backend, allowed.shareId, allowed.accessToken), 410, 'gone', 'deleted');
  // Der Löschlink des Absenders funktioniert unabhängig davon weiter.
  const own = await createShare(backend, { text: 'x', readerDelete: true });
  assert.equal((await api.delete(backend, own.shareId, own.deleteToken)).status, 200);
});

test('Passwort: ohne das richtige Passwort gibt der Server nichts heraus und zählt nichts', async () => {
  const password = `Pass wört-${randomBytes(6).toString('hex')} 🔑`;
  const share = await createShare(backend, { text: 'doppelt geschützt', once: true, password });
  assert.equal(share.passwordProtected, true);
  const before = storage.row(backend, share.shareId);
  const unknownId = randomBytes(16).toString('base64url');

  // Wer nur den Link hat (ohne oder mit falschem Passwort), bekommt dieselbe Antwort wie bei unbekannter Freigabe.
  const guesses = [null, '', 'falsch', password + ' ', password.toUpperCase(), password.slice(0, -1)];
  for (const guess of guesses) {
    const accessToken = await deriveAccessToken(share.shareId, share.linkSecret, guess);
    assert.notEqual(accessToken, share.accessToken);
    for (const action of ['status', 'open']) {
      const wrong = await post(backend, `/api/shares/${share.shareId}/${action}`, { accessToken });
      const unknown = await post(backend, `/api/shares/${unknownId}/${action}`, { accessToken });
      assert.equal(wrong.status, 404);
      assert.equal(await wrong.text(), await unknown.text());
    }
  }
  assert.deepEqual(storage.row(backend, share.shareId), before, 'Fehlversuche verbrauchen die Einmalfreigabe nicht');
  assert.ok(storage.hasBlob(backend, share.shareId));

  // Selbst mit dem Chiffrat aus dem Serverspeicher hilft der Link allein nicht weiter.
  const stolen = new Uint8Array(readFileSync(storage.blobPath(backend, share.shareId)));
  for (const guess of [null, 'falsch']) {
    await assert.rejects(openShare({ shareId: share.shareId, linkSecret: share.linkSecret, password: guess, envelope: stolen, maxPayloadBytes: limit }), (error) => error.code === 'decrypt_failed');
  }

  const response = await api.open(backend, share.shareId, share.accessToken);
  assert.equal(response.status, 200);
  assert.equal((await decrypt(share, await bytesOf(response))).text, 'doppelt geschützt');

  // Der Server weiß nicht einmal, dass ein Passwort gesetzt ist; das Passwort taucht nirgends auf.
  const row = storage.row(backend, share.shareId);
  assert.ok(!Object.keys(row).some((column) => /pass/i.test(column)));
  for (const haystack of [storage.dump(backend), backend.logs()]) {
    assert.deepEqual(findSecret(haystack, password), [], 'Passwort');
    assert.deepEqual(findSecret(haystack, password.normalize('NFC')), [], 'Passwort (NFC)');
  }
});

test('Sperrung durch den Betreiber: Inhalt ist sofort weg, beide Links melden die Sperrung', async () => {
  const share = await createShare(backend, { text: 'wird gemeldet', readerDelete: true });
  const bystander = await createShare(backend, { text: 'bleibt' });
  const secret = randomBytes(32).toString('base64url');

  // Die Adresse aus der Meldung genügt; ein versehentlich mitgeschicktes Fragment wird weder gebraucht noch ausgegeben.
  const result = runRevoke(backend, `https://hmf.tools/s/${share.shareId}#${secret}`);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, new RegExp(`^${share.shareId}: gesperrt, Inhalt entfernt\\n$`));
  assert.ok(!result.output.includes(secret));

  const row = storage.row(backend, share.shareId);
  assert.equal(row.state, 'revoked');
  assert.ok(row.ended_at > 0);
  assert.ok(!storage.hasBlob(backend, share.shareId));
  await expectError(await api.open(backend, share.shareId, share.accessToken), 410, 'gone', 'revoked');
  await expectError(await api.status(backend, share.shareId, { accessToken: share.accessToken }), 410, 'gone', 'revoked');
  await expectError(await api.status(backend, share.shareId, { deleteToken: share.deleteToken }), 410, 'gone', 'revoked');
  await expectError(await api.delete(backend, share.shareId, share.deleteToken), 410, 'gone', 'revoked');
  await expectError(await api.readerDelete(backend, share.shareId, share.accessToken), 410, 'gone', 'revoked');
  // Ohne Nachweis verrät auch eine gesperrte Freigabe nichts.
  await expectError(await api.open(backend, share.shareId, token()), 404, 'not_found');
  assert.equal(storage.row(backend, share.shareId).state, 'revoked', 'Sperrung lässt sich nicht überschreiben');

  // Die ID bleibt vergeben, andere Freigaben sind unberührt.
  const forged = await sealShare({ text: 'neu', maxPayloadBytes: limit });
  await expectError(await createRequest(backend, { ...forged, shareId: share.shareId }), 409, 'conflict');
  assert.equal((await api.open(backend, bystander.shareId, bystander.accessToken)).status, 200);

  // Wiederholung, bloße ID, unbekannte und ungültige Angaben.
  const again = runRevoke(backend, share.shareId);
  assert.equal(again.status, 0);
  assert.match(again.output, /war bereits beendet \(revoked\)/);
  const unknown = runRevoke(backend, randomBytes(16).toString('base64url'));
  assert.equal(unknown.status, 1);
  assert.match(unknown.output, /nicht vorhanden/);
  for (const bad of ['zu-kurz', '../../etc/passwd', `${share.shareId}A`]) {
    const invalid = runRevoke(backend, bad);
    assert.equal(invalid.status, 1);
    assert.match(invalid.output, /Keine gültige Freigabe-ID/);
  }
  assert.equal(runRevoke(backend).status, 2);
  // Mehrere auf einmal, über die Adresse des Löschlinks.
  const second = await createShare(backend, { text: 'auch gemeldet', once: true });
  assert.equal(runRevoke(backend, `${backend.baseUrl}/d/${second.shareId}`, bystander.shareId).status, 0);
  assert.equal(storage.row(backend, second.shareId).state, 'revoked');
  assert.equal(storage.row(backend, bystander.shareId).state, 'revoked');
});
