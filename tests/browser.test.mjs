// Abnahme im echten Browser: Oberfläche, Verschlüsselung im Browser, Netzwerkverkehr, Logs.
// Läuft je Browser gegen den Produktions-Build und das lokale Backend. Auswahl: HMF_BROWSERS=chromium,firefox,webkit

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';
import { readZip } from './zip-helper.mjs';
import { startBackend, startRecordingProxy, createShare, storage, findSecret, maxShareBytes, runRevoke, root } from './helpers.mjs';

const engines = { chromium, firefox, webkit };
const selected = (process.env.HMF_BROWSERS || 'chromium,firefox,webkit').split(',').map((name) => name.trim()).filter(Boolean);
const shots = join(root, 'tests', '.tmp', 'screenshots');
mkdirSync(shots, { recursive: true });

const visible = (view) => `[data-view="${view}"]:not([hidden])`;

for (const name of selected) {
  test(`Browser: ${name}`, { timeout: 180000 }, async (t) => {
    const backend = await startBackend();
    const proxy = backend.external ? null : await startRecordingProxy(backend.baseUrl);
    const base = proxy ? proxy.baseUrl : backend.baseUrl;
    const browser = await engines[name].launch();
    const limit = await maxShareBytes(backend);
    const problems = [];
    const captured = [];

    t.after(async () => {
      await browser.close();
      if (proxy) await proxy.stop();
      await backend.stop();
    });
    t.diagnostic(`${name} ${browser.version()} gegen ${backend.baseUrl}`);

    // Playwright fügt für Screenshots einen eigenen Stil in die Seite ein. WebKit meldet das (zu Recht) als von der
    // CSP blockiert. Diese eine Meldung stammt vom Testwerkzeug und wird nur während eines Screenshots ignoriert.
    let screenshots = 0;
    async function shot(page, file) {
      screenshots++;
      try {
        await page.screenshot({ path: join(shots, file), fullPage: true });
        await page.waitForTimeout(100);
      } finally {
        screenshots--;
      }
    }

    async function newContext(options = {}) {
      // Die meisten Prüfungen laufen mit „Bewegung reduzieren“, also ohne den Film nach dem Verschlüsseln.
      const context = await browser.newContext({ ignoreHTTPSErrors: true, acceptDownloads: true, locale: 'de-DE', reducedMotion: 'reduce', ...options });
      context.on('weberror', (error) => problems.push(`Skriptfehler: ${error.error().message}`));
      context.on('console', (message) => {
        if (screenshots > 0 && /^Refused to apply a stylesheet/.test(message.text())) return;
        if (/content security policy|refused to|csp/i.test(message.text())) problems.push(`Konsole: ${message.text()}`);
      });
      context.on('request', (request) => {
        captured.push(Buffer.from(`${request.method()} ${request.url()}\n${JSON.stringify(request.headers())}`));
        const body = request.postDataBuffer();
        if (body) captured.push(body);
      });
      return context;
    }
    /** Alles, was der Browser an die Anwendung gesendet hat (roh über den Mitschnitt, sonst laut Browser). */
    const sent = () => Buffer.concat([...(proxy ? [proxy.sent()] : []), ...captured]);

    async function share(context, { text = '', file = null, once = false, expires = null, maxOpens = null, readerDelete = false, password = null } = {}) {
      const page = await context.newPage();
      await page.goto(base + '/');
      if (text) await page.fill('#text', text);
      if (file) await page.setInputFiles('#file', file);
      if (once || expires || maxOpens || readerDelete || password) await page.click('#settings summary');
      if (once) await page.check('#once');
      if (expires) await page.check(`#expires-${expires}`);
      if (maxOpens) await page.fill('#max-opens', String(maxOpens));
      if (readerDelete) await page.check('#reader-delete');
      if (password) await page.fill('#password', password);
      await page.click('#submit');
      await page.waitForSelector(visible('result'));
      const readLink = await page.inputValue('#read-link');
      const deleteLink = await page.inputValue('#delete-link');
      const [, shareId, linkSecret] = /\/s\/([A-Za-z0-9_-]{22})#([A-Za-z0-9_-]{43})(?:\.p)?$/.exec(readLink);
      const [, deleteId, deleteToken] = /\/d\/([A-Za-z0-9_-]{22})#([A-Za-z0-9_-]{43})$/.exec(deleteLink);
      assert.equal(deleteId, shareId);
      return { page, readLink, deleteLink, shareId, linkSecret, deleteToken };
    }

    async function messageTitle(page) {
      await page.waitForSelector(visible('message'));
      return page.textContent('#message-title');
    }

    await t.test('Text und Datei teilen, öffnen und speichern; nichts Geheimes im Netzwerk, in Logs oder im Speicher', async () => {
      const marker = `KLARTEXT-${randomBytes(8).toString('hex')} äöü 🔐\nzweite Zeile`;
      const fileMarker = `DATEIINHALT-${randomBytes(8).toString('hex')}`;
      const fileName = `vertraulich-${randomBytes(6).toString('hex')}.txt`;
      const fileBytes = Buffer.concat([Buffer.from(fileMarker), randomBytes(150000)]);

      const sender = await newContext(name === 'chromium' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {});
      const home = await sender.newPage();
      await home.goto(base + '/');
      assert.equal(await home.evaluate(() => window.isSecureContext && Boolean(crypto.subtle)), true, 'sicherer Kontext mit Web Crypto');
      assert.equal(await home.textContent('h1'), 'Passwörter und Dateien sicher verschicken');
      // Einstellungen sind eingeklappt; Vorgabe: 7 Tage, beliebig oft, kein Passwort.
      assert.equal(await home.$eval('#settings', (details) => details.open), false);
      assert.equal(await home.isVisible('#expires-604800'), false);
      assert.equal(await home.$eval('input[name="expires"]:checked', (radio) => radio.value), '604800');
      assert.equal(await home.$eval('#once', (box) => box.checked), false);
      assert.equal(await home.$eval('#reader-delete', (box) => box.checked), false);
      assert.equal((await home.textContent('#settings-summary')).trim(), '7 Tage · beliebig oft öffnen');

      // Leeres Formular: verständlicher Fehler, kein Upload.
      await home.click('#submit');
      assert.match(await home.textContent('#form-error'), /Bitte einen Text einfügen oder eine Datei auswählen/);

      await home.fill('#text', marker);
      await home.setInputFiles('#file', { name: fileName, mimeType: 'text/plain', buffer: fileBytes });
      assert.equal(await home.textContent('.fileitem__name'), fileName);
      assert.match(await home.textContent('.fileitem__size'), /KB/);
      // Entfernen und erneut auswählen.
      await home.click('.fileitem__remove');
      assert.equal(await home.isVisible('#file-chip'), false);
      await home.setInputFiles('#file', { name: fileName, mimeType: 'text/plain', buffer: fileBytes });
      await shot(home, `${name}-1-formular.png`);

      await home.click('#submit');
      await home.waitForSelector(visible('result'));
      await shot(home, `${name}-2-ergebnis.png`);
      const readLink = await home.inputValue('#read-link');
      const deleteLink = await home.inputValue('#delete-link');
      const [, shareId, linkSecret] = /^https?:\/\/[^/]+\/s\/([A-Za-z0-9_-]{22})#([A-Za-z0-9_-]{43})$/.exec(readLink);
      const [, , deleteToken] = /^https?:\/\/[^/]+\/d\/([A-Za-z0-9_-]{22})#([A-Za-z0-9_-]{43})$/.exec(deleteLink);
      assert.ok(deleteLink.includes(`/d/${shareId}#`));
      assert.notEqual(deleteToken, linkSecret);
      assert.ok(!deleteLink.includes(linkSecret), 'Löschlink enthält keinen Leseschlüssel');
      assert.match(await home.textContent('#expiry-info'), /Läuft ab am \d{1,2}\. \S+ \d{4} um \d{2}:\d{2} Uhr\s*Beliebig oft zu öffnen/);
      assert.equal(await home.isVisible('#password-note'), false);
      assert.match(await home.textContent(visible('result')), /Diesen Link nicht weitergeben/);
      // Der Klartext steht nicht länger im Formular.
      assert.equal(await home.inputValue('#text'), '');

      await home.click('#copy-read');
      await home.waitForFunction(() => document.querySelector('#copy-status').textContent !== '');
      // Kopieren meldet in jedem Browser Erfolg, nicht nur dort, wo sich die Zwischenablage auslesen lässt.
      assert.equal(await home.textContent('#copy-status'), 'Leselink kopiert.');
      if (name === 'chromium') {
        assert.equal(await home.textContent('#copy-status'), 'Leselink kopiert.');
        assert.equal(await home.evaluate(() => navigator.clipboard.readText()), readLink);
        await home.click('#copy-delete');
        await home.waitForFunction(() => document.querySelector('#copy-status').textContent === 'Löschlink kopiert.');
        assert.equal(await home.evaluate(() => navigator.clipboard.readText()), deleteLink);
      }

      // Empfänger in einem getrennten Browserprofil.
      const receiver = await newContext();
      const page = await receiver.newPage();
      await page.goto(readLink);
      await page.waitForSelector(visible('ready'));
      assert.ok(!page.url().includes('#'), 'Fragment ist aus der Adresszeile entfernt');
      assert.equal(await page.isVisible('#once-warning'), false);
      assert.equal((await page.textContent('#open')).trim(), 'Öffnen');
      assert.equal(await page.isVisible(visible('content')), false, 'vor dem Klick wird nichts angezeigt');
      await shot(page, `${name}-3-empfang.png`);

      await page.click('#open');
      await page.waitForSelector(visible('content'));
      assert.equal(await page.textContent('#text-output'), marker);
      assert.equal(await page.textContent('.filecard__name'), fileName);
      assert.equal(await page.textContent('#file-label'), 'Datei');
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('.filecard .btn')]);
      assert.equal(download.suggestedFilename(), fileName);
      assert.deepEqual(readFileSync(await download.path()), fileBytes);
      await shot(page, `${name}-4-inhalt.png`);

      // Kein dauerhafter Browserspeicher, keine Cookies.
      for (const [context, current] of [[sender, home], [receiver, page]]) {
        assert.deepEqual(await context.cookies(), []);
        assert.deepEqual(await current.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, '']);
        const state = await context.storageState();
        assert.deepEqual(state.origins, []);
      }

      // Netzwerkverkehr zur Anwendung, Logs und Serverspeicher: weder Klartext noch Dateiname noch Linkgeheimnis.
      const places = { Netzwerk: sent(), Logs: backend.logs(), Serverspeicher: storage.dump(backend) };
      assert.ok(places.Netzwerk.includes(Buffer.from(`/api/shares/${shareId}/open`)), 'Mitschnitt enthält den Abruf');
      assert.ok(places.Netzwerk.length > fileBytes.length, 'Mitschnitt enthält den Upload');
      for (const [place, haystack] of Object.entries(places)) {
        assert.deepEqual(findSecret(haystack, marker), [], `${place}: Klartext`);
        assert.deepEqual(findSecret(haystack, marker.split('\n')[0]), [], `${place}: Klartext (erste Zeile)`);
        assert.deepEqual(findSecret(haystack, fileMarker), [], `${place}: Dateiinhalt`);
        assert.deepEqual(findSecret(haystack, fileName), [], `${place}: Dateiname`);
        assert.deepEqual(findSecret(haystack, 'text/plain'), [], `${place}: Dateityp`);
        assert.ok(!haystack.includes(Buffer.from(linkSecret)), `${place}: Linkgeheimnis`);
        assert.ok(!haystack.includes(Buffer.from(linkSecret, 'base64url')), `${place}: Linkgeheimnis (Bytes)`);
        assert.ok(!haystack.includes(Buffer.from(Buffer.from(linkSecret, 'base64url').toString('hex'))), `${place}: Linkgeheimnis (Hex)`);
        // Das Löschgeheimnis wurde noch nicht benutzt und darf nirgends aufgetaucht sein.
        assert.ok(!haystack.includes(Buffer.from(deleteToken)), `${place}: Löschgeheimnis`);
      }
      // Keine Anfrage an fremde Hosts.
      const hosts = new Set(captured.map((entry) => /^[A-Z]+ (https?:\/\/[^/\s]+)/.exec(entry.toString('latin1', 0, 300))?.[1]).filter(Boolean));
      assert.deepEqual([...hosts], [new URL(base).origin]);

      await sender.close();
      await receiver.close();
    });

    await t.test('Einmalfreigabe: Seitenaufruf und Vorschau zählen nicht, der Klick zählt, danach ist Schluss', async () => {
      const context = await newContext();
      const secretText = `EINMAL-${randomBytes(6).toString('hex')}`;
      const created = await share(context, { text: secretText, once: true, expires: 3600 });
      assert.match(await created.page.textContent('#expiry-info'), /Nur einmal zu öffnen/);
      assert.equal(storage.row(backend, created.shareId).max_opens, 1);

      // Linkvorschau: Abruf der Adresse ohne Fragment, wie ihn ein Messenger macht.
      for (const method of ['GET', 'HEAD']) {
        const response = await context.request.fetch(`${base}/s/${created.shareId}`, { method, headers: { 'User-Agent': 'WhatsApp/2.23 Linkvorschau' } });
        assert.equal(response.status(), 200);
      }
      // Seite mit vollständigem Link laden (inklusive JavaScript), aber nicht klicken; mehrfach und mit Neuladen.
      for (let i = 0; i < 2; i++) {
        const visitor = await newContext();
        const page = await visitor.newPage();
        await page.goto(created.readLink);
        await page.waitForSelector(visible('ready'));
        assert.equal(await page.isVisible('#once-warning'), true);
        assert.match(await page.textContent('#once-warning'), /^Lässt sich nur einmal öffnen\.$/);
        assert.equal((await page.textContent('#open')).trim(), 'Jetzt einmalig öffnen');
        if (i === 0) await shot(page, `${name}-5-einmal.png`);
        await visitor.close();
      }
      assert.equal(storage.row(backend, created.shareId).state, 'active');
      assert.ok(storage.hasBlob(backend, created.shareId));

      const page = await context.newPage();
      await page.goto(created.readLink);
      await page.waitForSelector(visible('ready'));
      await page.click('#open');
      await page.waitForSelector(visible('content'));
      assert.equal(await page.textContent('#text-output'), secretText);
      assert.equal(await page.isVisible('#once-done'), true);
      assert.equal(await page.isVisible('#file-block'), false);
      assert.equal(storage.row(backend, created.shareId).state, 'consumed');
      assert.ok(!storage.hasBlob(backend, created.shareId));

      // Zweiter Versuch mit demselben Link.
      const again = await context.newPage();
      await again.goto(created.readLink);
      assert.equal(await messageTitle(again), 'Diese Freigabe wurde bereits geöffnet');
      // Der bereits angezeigte Inhalt bleibt beim Empfänger.
      assert.equal(await page.textContent('#text-output'), secretText);
      await context.close();
    });

    await t.test('Leselink und Löschlink haben getrennte Rechte; Löschen braucht eine Bestätigung', async () => {
      const context = await newContext();
      const created = await share(context, { text: 'wird gelöscht' });

      // Leselink-Geheimnis auf der Löschseite und Löschgeheimnis auf der Leseseite: beides führt ins Leere.
      const crossDelete = await context.newPage();
      await crossDelete.goto(`${base}/d/${created.shareId}#${created.linkSecret}`);
      assert.equal(await messageTitle(crossDelete), 'Freigabe nicht gefunden');
      const crossRead = await context.newPage();
      await crossRead.goto(`${base}/s/${created.shareId}#${created.deleteToken}`);
      assert.equal(await messageTitle(crossRead), 'Freigabe nicht gefunden');
      assert.equal(storage.row(backend, created.shareId).state, 'active');
      // Auch ein auf die falsche Seite geratenes Geheimnis wird nie selbst gesendet, nur ein daraus abgeleiteter Wert.
      for (const secret of [created.linkSecret, created.deleteToken]) {
        assert.ok(!sent().includes(Buffer.from(secret)), 'Geheimnis aus dem Fragment im Netzwerk');
        assert.ok(!sent().includes(Buffer.from(secret, 'base64url')), 'Geheimnis aus dem Fragment im Netzwerk (Bytes)');
      }

      // Löschseite aufrufen allein löscht nichts.
      const page = await context.newPage();
      await page.goto(created.deleteLink);
      await page.waitForSelector(visible('confirm'));
      assert.ok(!page.url().includes('#'));
      assert.equal(await page.textContent(`${visible('confirm')} h2`), 'Diese Freigabe wirklich löschen?');
      assert.equal(storage.row(backend, created.shareId).state, 'active');
      await shot(page, `${name}-6-loeschen.png`);
      // Auf der Löschseite gibt es keinen Weg zum Inhalt.
      assert.equal(await page.locator('#open, #text-output, .filecard').count(), 0);

      await page.click('#confirm-delete');
      assert.equal(await messageTitle(page), 'Freigabe gelöscht');
      assert.equal(storage.row(backend, created.shareId).state, 'deleted');
      assert.ok(!storage.hasBlob(backend, created.shareId));

      const reader = await context.newPage();
      await reader.goto(created.readLink);
      assert.equal(await messageTitle(reader), 'Diese Freigabe wurde gelöscht');
      const second = await context.newPage();
      await second.goto(created.deleteLink);
      assert.equal(await messageTitle(second), 'Diese Freigabe ist bereits gelöscht');
      // Das Löschgeheimnis aus dem Link hat den Browser auch beim Löschen nicht verlassen.
      for (const haystack of [sent(), backend.logs(), storage.dump(backend)]) {
        assert.ok(!haystack.includes(Buffer.from(created.deleteToken)));
        assert.ok(!haystack.includes(Buffer.from(created.deleteToken, 'base64url')));
      }
      await context.close();
    });

    await t.test('Klare Meldungen: abgelaufen, unvollständiger Link, falsches Geheimnis, manipulierte Daten', async () => {
      const context = await newContext();
      const created = await share(context, { text: 'läuft gleich ab' });
      const tampered = await share(context, { text: 'wird manipuliert', once: true });
      const open = async (url) => {
        const page = await context.newPage();
        await page.goto(url);
        return page;
      };

      assert.equal(await messageTitle(await open(`${base}/s/${created.shareId}`)), 'Der Link ist unvollständig');
      assert.equal(await messageTitle(await open(created.readLink.slice(0, -5))), 'Der Link ist unvollständig');
      const wrongSecret = randomBytes(32).toString('base64url');
      assert.equal(await messageTitle(await open(`${base}/s/${created.shareId}#${wrongSecret}`)), 'Freigabe nicht gefunden');
      assert.equal(await messageTitle(await open(`${base}/s/${randomBytes(16).toString('base64url')}#${created.linkSecret}`)), 'Freigabe nicht gefunden');
      assert.equal(await messageTitle(await open(`${base}/d/${created.shareId}`)), 'Der Löschlink ist unvollständig');

      // Seite ist offen, dann läuft die Freigabe ab: der Klick liefert nichts mehr.
      const waiting = await open(created.readLink);
      await waiting.waitForSelector(visible('ready'));
      storage.update(backend, created.shareId, { expires_at: Math.floor(Date.now() / 1000) - 1 });
      await waiting.click('#open');
      assert.equal(await messageTitle(waiting), 'Diese Freigabe ist abgelaufen');
      assert.equal(await messageTitle(await open(created.readLink)), 'Diese Freigabe ist abgelaufen');
      assert.equal(await messageTitle(await open(created.deleteLink)), 'Diese Freigabe ist bereits abgelaufen');

      // Chiffrat auf dem Server verändern: Der Empfänger bekommt eine Meldung und keinerlei Inhalt.
      const path = storage.blobPath(backend, tampered.shareId);
      const blob = readFileSync(path);
      blob[30] ^= 0x01;
      writeFileSync(path, blob);
      const victim = await open(tampered.readLink);
      await victim.waitForSelector(visible('ready'));
      await victim.click('#open');
      assert.equal(await messageTitle(victim), 'Der Inhalt konnte nicht entschlüsselt werden');
      assert.match(await victim.textContent('#message-text'), /Es wird nichts angezeigt/);
      assert.equal(await victim.isVisible(visible('content')), false);
      assert.equal(await victim.textContent('#text-output'), '');
      await shot(victim, `${name}-7-meldung.png`);
      await context.close();
    });

    await t.test('Einstellungen: Passwort, begrenzte Öffnungen und „Leser darf löschen“ wirken zusammen', async () => {
      const password = `Geheim-${randomBytes(5).toString('hex')} ö`;
      const secretText = `PASSWORT-TEXT-${randomBytes(6).toString('hex')}`;
      const context = await newContext();

      // Zusammenspiel von Häkchen und Zahlenfeld, Zusammenfassung in der Kopfzeile.
      const form = await context.newPage();
      await form.goto(base + '/');
      await form.click('#settings summary');
      await form.check('#once');
      assert.equal(await form.inputValue('#max-opens'), '1');
      assert.equal(await form.isDisabled('#max-opens'), true);
      assert.match(await form.textContent('#settings-summary'), /nur einmal öffnen/);
      await form.uncheck('#once');
      assert.equal(await form.inputValue('#max-opens'), '');
      await form.fill('#text', 'x');
      await form.fill('#max-opens', '101');
      await form.click('#submit');
      assert.match(await form.textContent('#form-error'), /ganze Zahl von 1 bis 100/);
      assert.equal(await form.isVisible(visible('form')), true);
      // Laufzeit als Auswahl, Erklärungen hinter dem Fragezeichen.
      await form.check('#expires-3600');
      assert.match(await form.textContent('#settings-summary'), /^1 Stunde ·/);
      assert.equal(await form.isVisible('#tip-once'), false);
      await form.click('.tip__btn[aria-controls="tip-once"]');
      assert.equal(await form.isVisible('#tip-once'), true);
      assert.equal(await form.getAttribute('.tip__btn[aria-controls="tip-once"]', 'aria-expanded'), 'true');
      assert.equal(await form.isChecked('#once'), false, 'das Fragezeichen schaltet die Einstellung nicht um');
      await form.click('.tip__btn[aria-controls="tip-password"]');
      assert.equal(await form.isVisible('#tip-password'), true);
      assert.equal(await form.locator('.tip.is-open').count(), 1);
      await form.keyboard.press('Escape');
      assert.equal(await form.locator('.tip.is-open').count(), 0);
      await form.mouse.move(0, 0);
      // Passwort im Browser erzeugen: sichtbar, 20 Zeichen, bei jedem Klick neu.
      await form.click('#generate-password');
      const generated = await form.inputValue('#password');
      assert.equal(generated.length, 20);
      assert.equal(await form.getAttribute('#password', 'type'), 'text');
      assert.match(await form.textContent('#password-status'), /Passwort erzeugt/);
      assert.match(await form.textContent('#settings-summary'), /mit Passwort/);
      await form.click('#generate-password');
      assert.notEqual(await form.inputValue('#password'), generated);
      // Kein Umschalter „Anzeigen/Verbergen“: Das zusätzliche Passwort ist ein sichtbares Feld.
      assert.equal(await form.locator('#toggle-password').count(), 0);
      await form.fill('#password', '');
      assert.equal(await form.textContent('#password-status'), '');
      await form.fill('#password', 'abc');
      assert.equal(await form.getAttribute('#password', 'type'), 'text');
      await form.close();

      const created = await share(context, { text: secretText, maxOpens: 3, readerDelete: true, password, expires: 86400 });
      assert.ok(created.readLink.endsWith('.p'), 'Leselink trägt die Passwortmarke');
      assert.ok(!created.readLink.includes(encodeURIComponent(password)) && !created.readLink.includes(password));
      assert.equal(await created.page.isVisible('#password-note'), true);
      assert.match(await created.page.textContent('#expiry-info'), /Höchstens 3 Öffnungen\s*Mit Passwort\s*Leser darf löschen/);
      // Das Passwort steht zum Weitergeben noch einmal neben dem Link, getrennt vom Leselink.
      assert.equal(await created.page.inputValue('#result-password'), password);
      await created.page.click('#new-share');
      assert.equal(await created.page.$eval('#password', (field) => field.value), '', 'Passwort steht nicht länger im Formular');
      assert.equal(await created.page.$eval('#result-password', (field) => field.value), '', 'und nicht länger in der Ergebnisansicht');
      await shot(created.page, `${name}-10-einstellungen.png`);
      const row = storage.row(backend, created.shareId);
      assert.deepEqual([row.max_opens, row.opens, row.reader_delete], [3, 0, 1]);

      // Empfänger: erst das Passwort, vorher verrät die Seite nichts über die Freigabe.
      const receiver = await newContext();
      const page = await receiver.newPage();
      await page.goto(created.readLink);
      await page.waitForSelector(visible('password'));
      assert.ok(!page.url().includes('#'));
      assert.equal(await page.isVisible('#reader-delete'), false);
      await shot(page, `${name}-11-passwort.png`);
      await page.click('#unlock');
      assert.match(await page.textContent('#password-error'), /Bitte das Passwort eingeben/);
      await page.fill('#password', 'falsches Passwort');
      await page.click('#unlock');
      await page.waitForFunction(() => /nicht gepasst/.test(document.querySelector('#password-error').textContent));
      assert.equal(await page.isVisible(visible('password')), true);
      assert.deepEqual(storage.row(backend, created.shareId), row, 'Fehlversuch ändert nichts und zählt nicht');

      await page.fill('#password', password);
      await page.press('#password', 'Enter');
      await page.waitForSelector(visible('ready'));
      assert.match(await page.textContent('#opens-warning'), /noch 3-mal öffnen/);
      assert.equal(await page.isVisible('#once-warning'), false);
      assert.equal(await page.isVisible('#reader-delete'), true);
      await page.click('#open');
      await page.waitForSelector(visible('content'));
      assert.equal(await page.textContent('#text-output'), secretText);
      assert.match(await page.textContent('#opens-left'), /noch 2-mal öffnen/);
      assert.equal(storage.row(backend, created.shareId).opens, 1);

      // Leser löscht: erst Rückfrage, dann ist die Freigabe für alle weg; der angezeigte Inhalt bleibt stehen.
      await page.click('#reader-delete-ask');
      assert.equal(storage.row(backend, created.shareId).state, 'active');
      await page.click('#reader-delete-no');
      assert.equal(await page.isVisible('#reader-delete-confirm'), false);
      await page.click('#reader-delete-ask');
      await page.click('#reader-delete-yes');
      await page.waitForFunction(() => /Freigabe gelöscht/.test(document.querySelector('#reader-delete-status').textContent));
      assert.equal(storage.row(backend, created.shareId).state, 'deleted');
      assert.ok(!storage.hasBlob(backend, created.shareId));
      assert.equal(await page.textContent('#text-output'), secretText);

      const again = await receiver.newPage();
      await again.goto(created.readLink);
      await again.waitForSelector(visible('password'));
      await again.fill('#password', password);
      await again.click('#unlock');
      assert.equal(await messageTitle(again), 'Diese Freigabe wurde gelöscht');

      // Ohne Erlaubnis gibt es beim Leser keinen Löschknopf.
      const plain = await share(context, { text: 'ohne Löschrecht' });
      const other = await receiver.newPage();
      await other.goto(plain.readLink);
      await other.waitForSelector(visible('ready'));
      assert.equal(await other.isVisible('#reader-delete'), false);
      assert.equal(await other.isVisible('#opens-warning'), false);

      // Das Passwort hat die Browser nicht verlassen.
      for (const [place, haystack] of Object.entries({ Netzwerk: sent(), Logs: backend.logs(), Serverspeicher: storage.dump(backend) })) {
        assert.deepEqual(findSecret(haystack, password), [], `${place}: Passwort`);
        assert.deepEqual(findSecret(haystack, secretText), [], `${place}: Klartext`);
      }
      for (const [ctx, current] of [[context, created.page], [receiver, page]]) {
        assert.deepEqual(await ctx.cookies(), []);
        assert.deepEqual(await current.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
      }
      await context.close();
      await receiver.close();
    });

    await t.test('Ablagefläche: Datei per Drag-and-drop übernehmen, daneben gefallene Dateien ersetzen die Seite nicht', async () => {
      const context = await newContext();
      const page = await context.newPage();
      await page.goto(base + '/');
      const fileMarker = `ABGELEGT-${randomBytes(6).toString('hex')}`;
      const drag = (names) =>
        page.evaluateHandle(
          ([list, content]) => {
            const transfer = new DataTransfer();
            for (const fileName of list) transfer.items.add(new File([content], fileName, { type: 'text/plain' }));
            return transfer;
          },
          [names, fileMarker],
        );

      const single = await drag(['abgelegt.txt']);
      await page.dispatchEvent('#dropzone', 'dragenter', { dataTransfer: single });
      assert.equal(await page.$eval('#dropzone', (zone) => zone.classList.contains('is-dragover')), true);
      await page.dispatchEvent('#dropzone', 'dragover', { dataTransfer: single });
      await page.dispatchEvent('#dropzone', 'drop', { dataTransfer: single });
      assert.equal(await page.$eval('#dropzone', (zone) => zone.classList.contains('is-dragover')), false);
      assert.equal(await page.textContent('.fileitem__name'), 'abgelegt.txt');
      assert.equal(await page.isVisible('#drop-empty'), false);
      await shot(page, `${name}-12-ablage.png`);

      // Mehrere Dateien auf einmal, auch auf dem Textfeld abgelegt. Dieselbe Datei wird nicht doppelt aufgenommen.
      const names = () => page.$$eval('.fileitem__name', (items) => items.map((item) => item.textContent));
      await page.dispatchEvent('#text', 'drop', { dataTransfer: await drag(['erste.txt', 'zweite.txt']) });
      assert.deepEqual(await names(), ['abgelegt.txt', 'erste.txt', 'zweite.txt']);
      assert.match(await page.textContent('#file-total'), /^3 Dateien · /);
      assert.equal(await page.isVisible('#form-error'), false);
      // Über die Auswahl kommen weitere dazu; einzelne lassen sich wieder entfernen.
      const second = Buffer.concat([Buffer.from('ZWEITER-INHALT-'), randomBytes(40000)]);
      await page.setInputFiles('#file', [{ name: 'bild.png', mimeType: 'image/png', buffer: second }, { name: 'leer.bin', mimeType: '', buffer: Buffer.alloc(0) }]);
      assert.deepEqual(await names(), ['abgelegt.txt', 'erste.txt', 'zweite.txt', 'bild.png', 'leer.bin']);
      await page.click('.fileitem:nth-child(2) .fileitem__remove');
      await page.click('.fileitem:nth-child(2) .fileitem__remove');
      assert.deepEqual(await names(), ['abgelegt.txt', 'bild.png', 'leer.bin']);

      // Neben dem Formular abgelegt: Der Browser soll die Datei nicht anstelle der Seite öffnen.
      const prevented = await page.evaluate(() => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(['x'], 'daneben.txt'));
        const event = new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true });
        document.querySelector('footer').dispatchEvent(event);
        return event.defaultPrevented;
      });
      assert.equal(prevented, true);
      assert.deepEqual(await names(), ['abgelegt.txt', 'bild.png', 'leer.bin']);

      await page.click('#submit');
      await page.waitForSelector(visible('result'));
      assert.equal(await page.locator('.fileitem').count(), 0, 'Dateiliste ist nach dem Erstellen leer');
      const readLink = await page.inputValue('#read-link');
      const reader = await context.newPage();
      await reader.goto(readLink);
      await reader.waitForSelector(visible('ready'));
      await reader.click('#open');
      await reader.waitForSelector(visible('content'));
      assert.equal(await reader.textContent('#file-label'), '3 Dateien');
      assert.deepEqual(await reader.$$eval('.filecard__name', (items) => items.map((item) => item.textContent)), ['abgelegt.txt', 'bild.png', 'leer.bin']);
      assert.equal(await reader.isVisible('#text-block'), false);
      const expected = [Buffer.from(fileMarker), second, Buffer.alloc(0)];
      for (let index = 0; index < expected.length; index++) {
        const [download] = await Promise.all([reader.waitForEvent('download'), reader.locator('.filecard .btn').nth(index).click()]);
        assert.deepEqual(readFileSync(await download.path()), expected[index], `Datei ${index + 1}`);
      }
      // Alle zusammen als ZIP, das im Browser entsteht.
      const [archive] = await Promise.all([reader.waitForEvent('download'), reader.click('#save-all')]);
      assert.equal(archive.suggestedFilename(), 'hmf-tools-dateien.zip');
      assert.deepEqual(readZip(await archive.path()), { 'abgelegt.txt': Buffer.from(fileMarker).toString('hex'), 'bild.png': second.toString('hex'), 'leer.bin': '' });
      // Nach dem Öffnen: volle Breite und ein Weg zurück zur Startseite.
      assert.equal(await reader.$eval('#inhalt', (main) => main.classList.contains('main--wide')), true);
      assert.equal(await reader.getAttribute(`${visible('content')} .actions--end a`, 'href'), '/');
      assert.equal((await reader.textContent(`${visible('content')} .actions--end a`)).trim(), 'Selbst etwas teilen');
      // Keiner der Dateinamen und kein Dateiinhalt ist im Klartext unterwegs gewesen.
      for (const [place, haystack] of Object.entries({ Netzwerk: sent(), Logs: backend.logs(), Serverspeicher: storage.dump(backend) })) {
        for (const secret of ['abgelegt.txt', 'bild.png', 'leer.bin', fileMarker, 'ZWEITER-INHALT-']) assert.deepEqual(findSecret(haystack, secret), [], `${place}: ${secret}`);
      }
      await context.close();
    });

    await t.test('Sperrung durch den Betreiber: Leser und Absender sehen eine klare Meldung; Missbrauch lässt sich melden', async () => {
      const context = await newContext();
      const created = await share(context, { text: 'wird gesperrt' });

      const page = await context.newPage();
      await page.goto(created.readLink);
      await page.waitForSelector(visible('ready'));
      // Der Meldelink führt zum Kontaktformular auf hmforge.de und gibt weder Herkunft noch Fensterbezug mit.
      const abuse = page.locator('main a', { hasText: 'Missbrauch melden' });
      assert.equal(await abuse.count(), 1);
      if (!backend.external) assert.equal(await abuse.getAttribute('href'), 'https://hmforge.de/erstgespraech/');
      assert.equal(await abuse.getAttribute('rel'), 'noopener noreferrer');
      assert.equal(await abuse.getAttribute('target'), '_blank');
      assert.ok(!page.url().includes('#'), 'die zu meldende Adresse enthält keinen Schlüssel');

      const result = runRevoke(backend, page.url());
      assert.equal(result.status, 0, result.output);
      assert.equal(storage.row(backend, created.shareId).state, 'revoked');
      assert.ok(!storage.hasBlob(backend, created.shareId));

      // Die Seite war schon offen: Der Klick liefert nichts mehr.
      await page.click('#open');
      assert.equal(await messageTitle(page), 'Diese Freigabe wurde vom Betreiber gesperrt');
      assert.equal(await page.isVisible(visible('content')), false);
      await shot(page, `${name}-13-gesperrt.png`);
      const reader = await context.newPage();
      await reader.goto(created.readLink);
      assert.equal(await messageTitle(reader), 'Diese Freigabe wurde vom Betreiber gesperrt');
      const owner = await context.newPage();
      await owner.goto(created.deleteLink);
      assert.match(await messageTitle(owner), /vom Betreiber gesperrt/);
      await context.close();
    });

    await t.test('Passwort-Generator: entsteht im Browser, Einstellungen wirken, nichts wird gesendet', async () => {
      const context = await newContext({ reducedMotion: 'no-preference', ...(name === 'chromium' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}) });
      const page = await context.newPage();
      const requests = [];
      page.on('request', (request) => requests.push(`${request.method()} ${new URL(request.url()).pathname}`));
      await page.goto(base + '/passwort-generator');
      assert.equal(await page.textContent('h1'), 'Passwort-Generator');
      const read = () => page.textContent('#generated');
      const first = await read();
      assert.equal(first.length, 20);
      assert.match(await page.textContent('#strength-text'), /sehr stark · rund 124 Bit/);
      await page.click('#regenerate');
      const second = await read();
      assert.notEqual(second, first);

      const setLength = (value) =>
        page.$eval('#length', (range, next) => {
          range.value = String(next);
          range.dispatchEvent(new Event('input', { bubbles: true }));
        }, value);
      await setLength(48);
      assert.equal((await read()).length, 48);
      assert.equal(await page.textContent('#length-value'), '48');
      await page.uncheck('#set-symbols');
      await page.uncheck('#set-upper');
      await page.uncheck('#set-lower');
      assert.match(await read(), /^[0-9]{48}$/);
      await setLength(8);
      assert.match(await page.textContent('#strength-text'), /schwach · rund 26 Bit/);
      await page.uncheck('#set-digits');
      assert.equal(await page.isVisible('#options-error'), true);
      assert.equal(await read(), '');
      assert.equal(await page.isDisabled('#copy'), true);
      await page.check('#set-lower');
      await page.check('#avoid-ambiguous');
      await setLength(64);
      const clear = await read();
      assert.match(clear, /^[a-km-z]{64}$/);
      await shot(page, `${name}-14-generator.png`);

      await page.click('#copy');
      await page.waitForFunction(() => document.querySelector('#copy-status').textContent !== '');
      if (name === 'chromium') assert.equal(await page.evaluate(() => navigator.clipboard.readText()), clear);

      // Die Seite hat nach dem Laden nichts mehr angefragt und nichts gespeichert; kein Passwort im Verkehr.
      assert.ok(requests.every((entry) => entry.startsWith('GET ')), requests.join(', '));
      assert.ok(requests.every((entry) => entry === 'GET /passwort-generator' || entry.startsWith('GET /assets/')), requests.join(', '));
      for (const password of [first, second, clear]) assert.deepEqual(findSecret(sent(), password), [], 'Passwort im Netzwerk');
      assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, '']);

      // Ablauf-Animation auf der Startseite lässt sich anhalten.
      await page.goto(base + '/');
      // Passwort für das Textfeld: Dialog mit denselben Optionen wie die Unterseite.
      assert.equal(await page.isVisible('#generator-dialog'), false);
      await page.fill('#text', 'Zugang Server');
      await page.click('#open-generator');
      await page.waitForSelector('#generator-dialog[open]');
      assert.equal((await page.textContent('#gen-output')).length, 20);
      assert.match(await page.textContent('#gen-strength-text'), /sehr stark · rund 124 Bit/);
      for (const id of ['#gen-set-lower', '#gen-set-upper', '#gen-set-digits', '#gen-set-symbols']) assert.equal(await page.isChecked(id), true, id);
      await page.uncheck('#gen-set-lower');
      await page.uncheck('#gen-set-upper');
      await page.uncheck('#gen-set-symbols');
      await page.uncheck('#gen-set-digits');
      assert.equal(await page.isVisible('#gen-options-error'), true);
      assert.equal(await page.isDisabled('#gen-insert'), true);
      await page.check('#gen-set-lower');
      await page.check('#gen-set-upper');
      await page.check('#gen-avoid-ambiguous');
      await page.$eval('#gen-length', (range) => {
        range.value = '32';
        range.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const letters = await page.textContent('#gen-output');
      assert.match(letters, /^[a-km-zA-HJ-NP-Z]{32}$/);
      await page.click('#gen-again');
      assert.notEqual(await page.textContent('#gen-output'), letters);
      await page.check('#gen-set-digits');
      await page.check('#gen-set-symbols');
      const inserted = await page.textContent('#gen-output');
      assert.ok(/[0-9]/.test(inserted) && /[^a-zA-Z0-9]/.test(inserted), inserted);
      await page.click('#gen-insert');
      assert.equal(await page.isVisible('#generator-dialog'), false);
      assert.equal(await page.inputValue('#text'), `Zugang Server\n${inserted}`);
      // Das Passwort bleibt nicht im geschlossenen Dialog stehen (der Browser meldet das Schließen zeitversetzt).
      await page.waitForFunction(() => document.querySelector('#gen-output').textContent === '');
      // Abbrechen und Escape fügen nichts ein.
      await page.click('#open-generator');
      await page.click('#gen-cancel');
      await page.click('#open-generator');
      await page.keyboard.press('Escape');
      assert.equal(await page.isVisible('#generator-dialog'), false);
      assert.equal(await page.inputValue('#text'), `Zugang Server\n${inserted}`);
      assert.deepEqual(findSecret(sent(), inserted), [], 'eingefügtes Passwort im Netzwerk');
      assert.equal(await page.locator('.flow__step').count(), 4);
      const running = await page.$eval('.flow__packet', (packet) => getComputedStyle(packet).animationPlayState);
      await page.click('#flow-toggle');
      assert.equal(await page.$eval('.flow__packet', (packet) => getComputedStyle(packet).animationPlayState), 'paused');
      assert.equal((await page.textContent('#flow-toggle')).trim(), 'Animation fortsetzen');
      assert.equal(running, 'running');
      await context.close();
    });

    await t.test('Film nach dem Verschlüsseln: läuft durch, lässt sich überspringen, verschwindet bei Fehlern', async () => {
      const context = await newContext({ reducedMotion: 'no-preference' });
      const page = await context.newPage();
      await page.goto(base + '/');
      const text = `FILM-${randomBytes(6).toString('hex')}`;
      const formIntact = () =>
        page.evaluate(() => {
          const field = document.querySelector('.compose__text');
          const rect = field.getBoundingClientRect();
          return [field.getAnimations().length, getComputedStyle(field).opacity, rect.width > 100];
        });

      // Ganzer Durchlauf: einpacken, verschließen, Schlüssel, Link, Ergebnis.
      await page.fill('#text', text);
      const started = Date.now();
      await page.click('#submit');
      await page.waitForSelector('#film:not([hidden])');
      assert.equal(await page.isVisible(visible('result')), false);
      for (const stage of ['is-gather', 'is-closed', 'is-locked', 'is-keyed', 'is-link', 'is-joined']) {
        await page.waitForFunction((name) => document.querySelector('#film').classList.contains(name), stage);
        if (stage === 'is-gather') {
          // Statusanzeige unter dem Paket.
          assert.match(await page.textContent('.film__caption'), /^Wird verschlüsselt … \d{1,3} %$/);
          assert.equal(await page.$eval('.film__meter', (meter) => getComputedStyle(meter).opacity) > 0, true);
        }
        if (stage === 'is-locked') await shot(page, `${name}-15-film-verschlossen.png`);
        if (stage === 'is-joined') {
          // Paket und Schlüssel zeigen die echten Werte: Adresse und geheimer Teil des Links.
          await page.waitForFunction(() => /\/s\/[A-Za-z0-9_-]{22}$/.test(document.querySelector('.film__address').textContent));
          assert.match(await page.textContent('.film__secret'), /^#[A-Za-z0-9_-]{43}$/);
          await shot(page, `${name}-16-film-link.png`);
        }
      }
      await page.waitForSelector(visible('result'));
      await page.waitForSelector('#film', { state: 'hidden' });
      const duration = Date.now() - started;
      assert.ok(duration > 2500 && duration < 15000, `Dauer ${duration} ms`);
      const readLink = await page.inputValue('#read-link');
      assert.match(readLink, /\/s\/[A-Za-z0-9_-]{22}#[A-Za-z0-9_-]{43}$/);
      assert.equal(await page.textContent('.film__secret'), '', 'der Film behält das Geheimnis nicht');
      assert.equal(await page.locator('.film__bit').count(), 0);
      assert.equal(await page.inputValue('#text'), '');

      // Das Formular ist danach wieder vollständig da.
      await page.click('#new-share');
      assert.deepEqual(await formIntact(), [0, '1', true]);

      // Überspringen per Knopf und per Escape.
      for (const how of ['button', 'escape']) {
        await page.fill('#text', text);
        await page.click('#submit');
        await page.waitForSelector('#film:not([hidden])');
        const before = Date.now();
        if (how === 'button') await page.click('.film__skip');
        else await page.keyboard.press('Escape');
        await page.waitForSelector(visible('result'));
        await page.waitForSelector('#film', { state: 'hidden' });
        assert.ok(Date.now() - before < 2500, `Überspringen (${how}) dauerte ${Date.now() - before} ms`);
        if (how === 'button') {
          // Der übersprungene Film hat trotzdem eine funktionierende Freigabe erzeugt.
          const reader = await context.newPage();
          await reader.goto(await page.inputValue('#read-link'));
          await reader.waitForSelector(visible('ready'));
          assert.equal(await reader.textContent(`${visible('ready')} h2`), 'Hier wartet eine verschlüsselte Nachricht');
          assert.equal(await reader.locator('#open svg').count(), 1, 'Knopf trägt den Schlüssel');
          // Beim Klick wird der Knopf zum Schlüssel, das Paket geht auf, dann erscheint der Inhalt.
          await reader.click('#open');
          await reader.waitForSelector('#unbox-key:not([hidden])');
          assert.equal(await reader.$eval('#open', (button) => getComputedStyle(button).visibility), 'hidden');
          await reader.waitForFunction(() => document.querySelector('#unbox').classList.contains('is-open'));
          await reader.waitForSelector(visible('content'));
          assert.equal(await reader.textContent('#text-output'), text);
          await reader.close();
        }
        await page.click('#new-share');
      }

      // Scheitert der Upload, verschwindet der Film und das Formular steht unverändert da.
      await page.route('**/api/shares', (route) => route.abort());
      await page.fill('#text', text);
      await page.click('#submit');
      await page.waitForSelector('#form-error:not([hidden])');
      assert.equal(await page.isVisible('#film'), false);
      assert.equal(await page.isVisible(visible('form')), true);
      assert.equal(await page.inputValue('#text'), text);
      assert.deepEqual(await formIntact(), [0, '1', true]);
      assert.equal(await page.isEnabled('#submit'), true);
      await context.close();
    });

    await t.test('Präparierte Inhalte: Text bleibt Text, Dateien werden nur mit bereinigtem Namen gespeichert', async () => {
      const html = '<img src=x onerror="document.title=\'XSS\'"><script>document.title="XSS"</script><b>fett</b>';
      const evilName = '../../\u202Egpj.<script>alert(1)<script>.html';
      const hostile = await createShare(backend, { text: html, file: { name: evilName, type: 'text/html', bytes: Buffer.from(`<!doctype html><script>document.title="XSS"</script>`) } });

      const context = await newContext();
      const page = await context.newPage();
      await page.goto(`${base}/s/${hostile.shareId}#${hostile.linkSecret}`);
      await page.waitForSelector(visible('ready'));
      await page.click('#open');
      await page.waitForSelector(visible('content'));
      assert.equal(await page.textContent('#text-output'), html);
      assert.equal(await page.locator('#text-output *').count(), 0, 'kein Markup im Text');
      assert.equal(await page.locator('main img, main script, main iframe, main object, main embed').count(), 0);
      assert.ok(!(await page.title()).includes('XSS'));
      const shownName = await page.textContent('.filecard__name');
      assert.equal(shownName, 'gpj._script_alert(1)_script_.html');

      const pagesBefore = context.pages().length;
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('.filecard .btn')]);
      assert.equal(download.suggestedFilename(), shownName);
      assert.equal(context.pages().length, pagesBefore, 'Datei wird gespeichert, nicht geöffnet');
      assert.ok(!(await page.title()).includes('XSS'));
      await context.close();
    });

    await t.test('Größenlimit im Browser: zu große Auswahl wird vor dem Upload abgelehnt', async () => {
      const context = await newContext();
      const page = await context.newPage();
      await page.goto(base + '/');
      const posts = [];
      page.on('request', (request) => request.method() === 'POST' && posts.push(request.url()));

      // Datei mit einem Byte über dem Limit im Browser erzeugen (ohne sie durch den Testtreiber zu schicken).
      await page.evaluate((size) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([new Uint8Array(size)], 'zu-gross.bin'));
        const input = document.querySelector('#file');
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, limit + 1);
      assert.match(await page.textContent('#form-error'), /Erlaubt sind höchstens \d+(,\d)? MB pro Freigabe/);
      await page.click('#submit');
      assert.equal(await page.isVisible(visible('form')), true);
      assert.match(await page.textContent('#form-error'), /Erlaubt sind höchstens/);

      // Auch Text und Datei zusammen zählen.
      await page.click('.fileitem__remove');
      await page.evaluate((size) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([new Uint8Array(size)], 'genau.bin'));
        const input = document.querySelector('#file');
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, limit);
      assert.equal(await page.isVisible('#form-error'), false);
      await page.fill('#text', 'x');
      await page.click('#submit');
      assert.match(await page.textContent('#form-error'), /Erlaubt sind höchstens/);
      assert.deepEqual(posts, []);

      // Genau am Limit funktioniert es, mit Fortschrittsanzeige.
      await page.fill('#text', '');
      await page.click('#submit');
      await page.waitForSelector(visible('result'), { timeout: 60000 });
      assert.equal(posts.length, 1);
      await context.close();
    });

    await t.test('Darstellung: schmal und breit ohne horizontales Scrollen, Fußzeile kennzeichnet fehlende Angaben', async () => {
      for (const [label, viewport] of [['mobil', { width: 360, height: 740 }], ['desktop', { width: 1280, height: 800 }]]) {
        const context = await newContext({ viewport });
        const page = await context.newPage();
        for (const path of ['/', '/so-funktionierts', '/passwort-generator', '/passwort-generator/so-funktionierts', `/s/${randomBytes(16).toString('base64url')}`]) {
          await page.goto(base + path);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          assert.ok(overflow <= 0, `${label} ${path}: ${overflow}px zu breit`);
        }
        await page.goto(base + '/');
        await shot(page, `${name}-8-start-${label}.png`);
        const footer = await page.textContent('footer');
        assert.deepEqual(await page.$$eval('footer ul li', (items) => items.map((item) => item.textContent.trim())), ['Datenschutz', 'Impressum', 'Missbrauch melden']);
        for (const entry of ['Open Source', 'git clone', 'Datenschutz', 'Impressum', 'HMF Tools ist ein Projekt von HM Forge.']) assert.ok(footer.includes(entry), entry);
        for (const entry of ['Missbrauch melden']) assert.ok(footer.includes(entry), entry);
        if (!backend.external) {
          assert.equal(await page.locator('footer .ft__missing').count(), 0);
          assert.match(await page.getAttribute('footer .ft__clone a', 'href'), /^https:\/\/github\.com\/[a-z0-9-]+\/hmf-tools$/);
          assert.equal((await page.textContent('footer .ft__clone a')).trim(), 'Klon mich');
          assert.equal(await page.getAttribute('footer .ft__logo', 'href'), 'https://hmforge.de/');
          assert.equal(await page.$eval('footer .ft__logo img', (img) => img.complete && img.naturalWidth > 0), true, 'Logo geladen');
          // Datenschutz, Impressum und Missbrauchsmeldung führen zu hmforge.de.
          const links = await page.$$eval('footer a', (anchors) => Object.fromEntries(anchors.map((a) => [a.textContent.trim(), a.href])));
          assert.equal(links['Datenschutz'], 'https://hmforge.de/datenschutzerklaerung/');
          assert.equal(links['Impressum'], 'https://hmforge.de/impressum/');
          assert.equal(links['Missbrauch melden'], 'https://hmforge.de/erstgespraech/');
        }
        // Die Info-Kacheln unter dem Formular.
        assert.equal(await page.locator('.facts h3').count(), 6);
        assert.match(await page.textContent('.facts'), /Nicht einmal wir als Betreiber können mitlesen/);
        await page.goto(base + '/so-funktionierts');
        // Erklärseite: Tabelle „Wer sieht was?“ passt ohne Scrollen, Fragen klappen auf, Techie-Teil ist da.
        assert.equal(await page.locator('.seetable tbody tr').count(), 4);
        assert.equal(await page.$eval('.tablewrap', (wrap) => wrap.scrollWidth <= wrap.clientWidth), true, `${label}: Tabelle zu breit`);
        assert.equal(await page.isVisible('.faq details:first-child p'), false);
        await page.click('.faq details:first-child summary');
        assert.match(await page.textContent('.faq details:first-child p'), /Der Schlüssel steht nur im Link/);
        assert.equal(await page.textContent('#tech-title'), 'Unter der Haube');
        assert.deepEqual((await page.$$eval('.hd__nav a', (links) => links.map((link) => link.getAttribute('href')))).slice(0, 2), ['/', '/passwort-generator']);
        if (label === 'desktop') await shot(page, `${name}-9-erklaerung.png`);
        await context.close();
      }
    });

    await t.test('Keine Skriptfehler und keine Verstöße gegen die Content Security Policy', () => {
      assert.deepEqual(problems, []);
    });
  });
}
