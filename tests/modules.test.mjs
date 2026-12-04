// Modul-Mechanik: Ein Ordner unter modules/ bringt Seiten, Menüeintrag, Erklärseite und Schnittstelle mit,
// ohne die eingebauten Werkzeuge zu berühren. Geprüft mit einem Beispielmodul, das der Test selbst anlegt.

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { startBackend, root } from './helpers.mjs';

const skip = Boolean(process.env.HMF_BASE_URL) && 'braucht ein eigenes Backend mit Beispielmodulen';
let backend;
let dir;

function writeModule(id, moduleSource, views = {}) {
  mkdirSync(join(dir, id, 'views'), { recursive: true });
  writeFileSync(join(dir, id, 'module.php'), `<?php\nreturn ${moduleSource};\n`);
  for (const [name, html] of Object.entries(views)) writeFileSync(join(dir, id, 'views', `${name}.php`), html);
}

before(async () => {
  if (skip) return;
  mkdirSync(join(root, 'tests', '.tmp'), { recursive: true });
  dir = mkdtempSync(join(root, 'tests', '.tmp', 'modules-'));
  writeModule(
    'beispiel',
    `[
      'id' => 'beispiel',
      'label' => 'Beispiel',
      'pages' => [
        '/beispiel' => ['view' => 'main', 'title' => 'Beispielwerkzeug', 'wide' => true],
        '/beispiel/so-funktionierts' => ['view' => 'how', 'title' => 'So funktioniert das Beispiel'],
      ],
      'api' => static function (string $method, string $path, $config, callable $json): void {
        $json($path === '/api/beispiel/echo' && $method === 'POST' ? 200 : 404, ['modul' => 'beispiel', 'methode' => $method]);
      },
    ]`,
    {
      main: '<h1>Beispiel</h1><p class="hero__more"><a href="<?= $h($howUrl) ?>">So funktioniert’s</a></p>',
      how: '<h1>Erklärung zum Beispiel</h1>',
    },
  );
  // Fehlerhafte Module: fremde Adresse, falsche id, reservierter Name, kaputte Datei.
  writeModule('frech', `['id' => 'frech', 'pages' => ['/' => ['view' => 'main'], '/frech' => ['view' => 'main']]]`, { main: '<h1>ÜBERNOMMEN</h1>' });
  writeModule('anders', `['id' => 'send', 'pages' => ['/anders' => ['view' => 'main']]]`, { main: '<h1>ÜBERNOMMEN</h1>' });
  writeModule('shares', `['id' => 'shares', 'pages' => ['/shares' => ['view' => 'main']], 'api' => static fn () => exit('ÜBERNOMMEN')]`, { main: '<h1>ÜBERNOMMEN</h1>' });
  writeModule('kaputt', `[`, {});
  backend = await startBackend({ modulesDir: dir, source: 'https://github.com/beispiel/hmf-tools' });
});
after(async () => {
  if (backend) await backend.stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const get = async (path, init) => {
  const response = await fetch(backend.baseUrl + path, init);
  return { status: response.status, body: await response.text(), headers: response.headers };
};

test('Ein Modul bringt Seite, Menüeintrag und eigene Erklärseite mit', { skip }, async () => {
  const main = await get('/beispiel');
  assert.equal(main.status, 200);
  assert.match(main.body, /<title>Beispielwerkzeug · HMF Tools<\/title>/);
  assert.match(main.body, /<main id="inhalt" class="wrap main main--wide">\s*<h1>Beispiel<\/h1>/);
  assert.match(main.body, /<a class="hd__link" href="\/beispiel" aria-current="page">Beispiel<\/a>/);
  assert.match(main.body, /<a href="\/beispiel\/so-funktionierts">So funktioniert’s<\/a>/);
  // Dieselben Schutzmaßnahmen wie bei den eingebauten Seiten.
  assert.match(main.headers.get('content-security-policy'), /default-src 'none'.*require-trusted-types-for 'script'/);
  assert.equal(main.headers.get('set-cookie'), null);
  assert.equal(main.headers.get('cache-control'), 'no-store');

  const how = await get('/beispiel/so-funktionierts');
  assert.equal(how.status, 200);
  assert.match(how.body, /Erklärung zum Beispiel/);
  assert.equal((await get('/beispiel/gibt-es-nicht')).status, 404);
  assert.equal((await get('/beispiel', { method: 'POST' })).status, 405);

  // Das Menü der eingebauten Seiten kennt das neue Werkzeug, die Reihenfolge bleibt: erst die eingebauten.
  const home = await get('/');
  assert.deepEqual([...home.body.matchAll(/class="hd__link" href="([^"]+)"/g)].map((match) => match[1]), ['/', '/passwort-generator', '/beispiel']);
});

test('Schnittstelle eines Moduls liegt unter /api/<id>/ und berührt die Freigaben nicht', { skip }, async () => {
  const echo = await get('/api/beispiel/echo', { method: 'POST' });
  assert.equal(echo.status, 200);
  assert.deepEqual(JSON.parse(echo.body), { modul: 'beispiel', methode: 'POST' });
  assert.equal(echo.headers.get('cache-control'), 'no-store');
  assert.equal((await get('/api/beispiel/anderes')).status, 404);
  assert.equal((await get('/api/beispiel')).status, 404);
  // Die Schnittstelle der Freigaben antwortet unverändert selbst.
  assert.deepEqual(JSON.parse((await get('/api/shares', { method: 'GET' })).body), { error: 'method_not_allowed' });
});

test('Fehlerhafte Module werden übersprungen und können keine eingebauten Seiten überdecken', { skip }, async () => {
  const home = await get('/');
  assert.equal(home.status, 200);
  assert.ok(home.body.includes('Passwörter und Dateien sicher verschicken'));
  for (const path of ['/', '/frech', '/anders', '/shares', '/kaputt', '/passwort-generator', '/api/shares/x']) {
    assert.ok(!(await get(path)).body.includes('ÜBERNOMMEN'), path);
  }
  for (const path of ['/frech', '/anders', '/shares', '/kaputt']) assert.equal((await get(path)).status, 404, path);
  assert.ok(!home.body.includes('/frech') && !home.body.includes('/anders'));
});

test('Fußzeile: mit hinterlegtem Repository gibt es „Klon mich“ und den Befehl zum Klonen', { skip }, async () => {
  const home = await get('/');
  assert.match(home.body, /<a class="btn-ghost btn--small" href="https:\/\/github\.com\/beispiel\/hmf-tools" rel="noopener noreferrer" target="_blank"><svg[\s\S]*?<\/svg>Klon mich<\/a>/);
  assert.match(home.body, /<code>git clone https:\/\/github\.com\/beispiel\/hmf-tools\.git<\/code>/);
  assert.ok(!home.body.includes('ft__missing'));
  // Auch die Erklärseite verlinkt dann den Quellcode.
  assert.match((await get('/so-funktionierts')).body, /<a class="btn" href="https:\/\/github\.com\/beispiel\/hmf-tools" rel="noopener noreferrer" target="_blank">Zum Quellcode<\/a>/);
});
