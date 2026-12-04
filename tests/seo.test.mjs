// Auffindbarkeit: robots.txt, Sitemap, Canonical, Vorschau, strukturierte Daten, llms.txt und Zwischenspeichern.

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startBackend } from './helpers.mjs';

const skip = Boolean(process.env.HMF_BASE_URL) && 'braucht ein eigenes Backend im Betriebsmodus';
const site = 'https://example.org';
let live;
let local;
before(async () => {
  if (skip) return;
  live = await startBackend({ extra: `'env' => 'production', 'site_url' => '${site}/'` });
  local = await startBackend();
});
after(async () => {
  for (const backend of [live, local]) if (backend) await backend.stop();
});
const get = async (backend, path, headers = {}) => {
  const response = await fetch(backend.baseUrl + path, { headers });
  return { status: response.status, body: await response.text(), headers: response.headers };
};
const publicPages = ['/', '/so-funktionierts', '/passwort-generator', '/passwort-generator/so-funktionierts'];

test('robots.txt und Sitemap: im Betrieb offen mit genau den öffentlichen Seiten, sonst gesperrt', { skip }, async () => {
  const robots = await get(live, '/robots.txt');
  assert.equal(robots.status, 200);
  assert.match(robots.headers.get('content-type'), /^text\/plain/);
  assert.equal(robots.body, `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${site}/sitemap.xml\n`);

  const sitemap = await get(live, '/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get('content-type'), /^application\/xml/);
  assert.deepEqual([...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]), publicPages.map((path) => site + path));

  // Lokal: alles gesperrt, keine Sitemap, kein llms.txt.
  assert.equal((await get(local, '/robots.txt')).body, 'User-agent: *\nDisallow: /\n');
  assert.equal((await get(local, '/sitemap.xml')).status, 404);
  assert.equal((await get(local, '/llms.txt')).status, 404);
});

test('Nur die öffentlichen Seiten dürfen in Suchmaschinen erscheinen', { skip }, async () => {
  for (const path of publicPages) {
    const page = await get(live, path);
    assert.equal(page.headers.get('x-robots-tag'), null, path);
    assert.match(page.body, new RegExp(`<link rel="canonical" href="${site}${path === '/' ? '/' : path}">`), path);
    assert.match(page.body, new RegExp(`<meta property="og:image" content="${site}/assets/[0-9a-f]+/img/og\\.png">`), path);
    assert.match(page.body, /<meta name="twitter:card" content="summary_large_image">/, path);
    assert.match(page.body, /<meta name="description" content="[^"]{40,170}">/, path);
    // Lokal bleiben dieselben Seiten gesperrt und ohne Canonical.
    const dev = await get(local, path);
    assert.equal(dev.headers.get('x-robots-tag'), 'noindex, nofollow', path);
    assert.ok(!dev.body.includes('rel="canonical"'), path);
  }
  const id = randomBytes(16).toString('base64url');
  for (const path of [`/s/${id}`, `/d/${id}`, '/gibt-es-nicht']) {
    const page = await get(live, path);
    assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow', path);
    assert.equal(page.headers.get('cache-control'), 'no-store', path);
    assert.ok(!page.body.includes('rel="canonical"') && !page.body.includes('application/ld+json'), path);
  }
  const image = await fetch(live.baseUrl + /content="https:\/\/example\.org(\/assets\/[0-9a-f]+\/img\/og\.png)"/.exec((await get(live, '/')).body)[1]);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/png');
});

test('Strukturierte Daten: gültiges JSON, Werkzeug, Fragen und Betreiber', { skip }, async () => {
  const blocks = async (path) => [...(await get(live, path)).body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]));
  const home = await blocks('/');
  assert.deepEqual(home.map((block) => block['@type']), ['Organization', 'WebApplication']);
  const app = home[1];
  assert.equal(app['@context'], 'https://schema.org');
  assert.equal(app.url, `${site}/`);
  assert.equal(app.offers.price, '0');
  assert.equal(app.isAccessibleForFree, true);

  const how = await blocks('/so-funktionierts');
  const faq = how.find((block) => block['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, 7);
  assert.ok(faq.mainEntity.every((entry) => entry['@type'] === 'Question' && entry.name.endsWith('?') && entry.acceptedAnswer.text.length > 20));
  assert.ok(!how.some((block) => block['@type'] === 'WebApplication'), 'die Erklärseite ist kein eigenes Werkzeug');
  assert.equal((await blocks('/passwort-generator'))[1].url, `${site}/passwort-generator`);
  assert.equal((await blocks('/passwort-generator/so-funktionierts')).find((block) => block['@type'] === 'FAQPage').mainEntity.length, 4);
  // Kein Block kann aus dem Datenblock ausbrechen.
  assert.ok(!/<script type="application\/ld\+json">[^<]*<(?!\/script>)/.test((await get(live, '/so-funktionierts')).body));
});

test('llms.txt beschreibt die Seite und verlinkt Werkzeuge und Erklärungen', { skip }, async () => {
  const llms = await get(live, '/llms.txt');
  assert.equal(llms.status, 200);
  assert.match(llms.headers.get('content-type'), /^text\/plain/);
  assert.match(llms.body, /^# HMF Tools\n\n> Kleine Werkzeuge/);
  for (const line of [`- [Teilen](${site}/): `, `- [Passwort-Generator](${site}/passwort-generator): `, `- [So funktioniert’s](${site}/so-funktionierts): `]) assert.ok(llms.body.includes(line), line);
  assert.ok(!/\/s\/|\/d\/|\/api\//.test(llms.body));
});

test('Öffentliche Seiten: Gegenprüfung statt erneuter Übertragung, weitere Werkzeuge verlinkt', { skip }, async () => {
  for (const path of publicPages) {
    const first = await get(live, path);
    assert.equal(first.headers.get('cache-control'), 'no-cache', path);
    const etag = first.headers.get('etag');
    assert.match(etag, /^"[0-9a-f]{32}"$/, path);
    const again = await get(live, path, { 'If-None-Match': etag });
    assert.equal(again.status, 304, path);
    assert.equal(again.body, '');
    assert.equal((await get(live, path, { 'If-None-Match': '"anders"' })).status, 200, path);
    assert.equal(first.headers.get('set-cookie'), null);
  }
  const home = await get(live, '/');
  assert.match(home.body, /<nav class="more-tools"[\s\S]*?<a href="\/passwort-generator"><strong>Passwort-Generator<\/strong><span>[^<]+<\/span><\/a>/);
  assert.ok(!/<nav class="more-tools"[\s\S]*?<a href="\/"><strong>Teilen/.test(home.body), 'das eigene Werkzeug steht nicht unter „Weitere“');
  assert.match((await get(live, '/passwort-generator/so-funktionierts')).body, /<nav class="more-tools"[\s\S]*?<a href="\/"><strong>Teilen<\/strong>/);
});
