// Gemeinsame Helfer der Tests: lokales Backend starten, Freigaben anlegen, Speicher einsehen.
//
// Ohne Angabe startet jede Testdatei einen eigenen PHP-Server mit leerem Datenverzeichnis.
// Mit HMF_BASE_URL laufen dieselben Tests gegen einen laufenden Server;
// HMF_DATA_DIR zeigt dann auf dessen Datenverzeichnis (Vorgabe: ./var).

import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import http from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { sealShare, deriveAccessToken, deriveDeleteToken } from '../frontend/js/protocol.js';

export const root = dirname(dirname(fileURLToPath(import.meta.url)));

export function phpBinary() {
  if (process.env.HMF_PHP) return process.env.HMF_PHP;
  if (spawnSync('php', ['-v']).status === 0) return 'php';
  throw new Error('PHP nicht gefunden. Pfad in HMF_PHP angeben.');
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitFor(url) {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  throw new Error(`Server unter ${url} antwortet nicht.`);
}

/**
 * Startet das Backend. Rückgabe: baseUrl, dataDir, configPath, logs() (alles, was der Server protokolliert hat), stop().
 * Die Tests des Kerns laufen ohne die Module aus modules/, damit sie auch im
 * exportierten Stand gelten; Tests eines Moduls starten mit { modules: true }.
 */
export async function startBackend({ maxShareBytes, modulesDir, modules = false, source, extra } = {}) {
  if (process.env.HMF_BASE_URL) {
    // Ein lokales, selbst ausgestelltes Zertifikat ist für Node nicht vertrauenswürdig; betrifft nur diesen Testlauf.
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    const logFiles = (process.env.HMF_LOG_FILES || '')
      .split(',')
      .filter((file) => existsSync(file));
    const offsets = new Map(logFiles.map((file) => [file, statSync(file).size]));
    return {
      external: true,
      baseUrl: process.env.HMF_BASE_URL.replace(/\/$/, ''),
      dataDir: process.env.HMF_DATA_DIR || join(root, 'var'),
      configPath: null,
      logs: () => Buffer.concat(logFiles.map((file) => readFileSync(file).subarray(offsets.get(file)))),
      logSources: logFiles,
      stop: async () => {},
    };
  }

  mkdirSync(join(root, 'tests', '.tmp'), { recursive: true });
  const dir = mkdtempSync(join(root, 'tests', '.tmp', 'run-'));
  const dataDir = join(dir, 'data');
  const configPath = join(dir, 'config.php');
  writeFileSync(
    configPath,
    `<?php return ['data_dir' => ${JSON.stringify(dataDir)}, 'cleanup_probability' => 0` +
      (maxShareBytes ? `, 'max_share_bytes' => ${maxShareBytes}` : '') +
      (modules ? '' : `, 'modules_dir' => ${JSON.stringify(modulesDir ?? join(dir, 'keine-module'))}`) +
      (source ? `, 'links' => ['source' => ${JSON.stringify(source)}]` : '') +
      (extra ? `, ${extra}` : '') +
      `];\n`,
  );
  const port = await freePort();
  const chunks = [];
  const child = spawn(phpBinary(), ['-S', `127.0.0.1:${port}`, '-t', join(root, 'public'), join(root, 'public', 'index.php')], {
    env: { ...process.env, HMF_TOOLS_CONFIG: configPath, PHP_CLI_SERVER_WORKERS: '8' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // eigene Prozessgruppe, damit stop() auch die Worker beendet
  });
  child.stdout.on('data', (chunk) => chunks.push(chunk));
  child.stderr.on('data', (chunk) => chunks.push(chunk));
  const baseUrl = `http://127.0.0.1:${port}`;
  await waitFor(baseUrl + '/');
  return {
    external: false,
    baseUrl,
    dataDir,
    configPath,
    logs: () => Buffer.concat(chunks),
    logSources: ['Ausgabe des PHP-Servers'],
    stop: async () => {
      const exited = new Promise((r) => child.once('exit', r));
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        child.kill();
      }
      await exited;
      child.stdout.destroy();
      child.stderr.destroy();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Bereinigungsjob mit der Konfiguration des Backends ausführen. */
export function runCleanup(backend) {
  const result = spawnSync(phpBinary(), [join(root, 'bin', 'cleanup.php')], {
    env: backend.configPath ? { ...process.env, HMF_TOOLS_CONFIG: backend.configPath } : process.env,
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(`Bereinigung fehlgeschlagen: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

/** Sperrwerkzeug des Betreibers ausführen. Rückgabe: Exit-Code und Ausgabe. */
export function runRevoke(backend, ...targets) {
  const result = spawnSync(phpBinary(), [join(root, 'bin', 'revoke.php'), ...targets], {
    env: backend.configPath ? { ...process.env, HMF_TOOLS_CONFIG: backend.configPath } : process.env,
    encoding: 'utf8',
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

export async function maxShareBytes(backend) {
  const html = await (await fetch(backend.baseUrl + '/')).text();
  return Number(/data-max-share-bytes="(\d+)"/.exec(html)[1]);
}

export function createRequest(backend, sealed, { expiresIn = 86400, once = false, maxOpens = once ? 1 : 0, readerDelete = false, headers = {}, body } = {}) {
  return fetch(backend.baseUrl + '/api/shares', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Hmf-Protocol': '1',
      'X-Hmf-Share-Id': sealed.shareId,
      'X-Hmf-Access-Verifier': sealed.accessVerifier,
      'X-Hmf-Delete-Verifier': sealed.deleteVerifier,
      'X-Hmf-Expires-In': String(expiresIn),
      'X-Hmf-Max-Opens': String(maxOpens),
      'X-Hmf-Reader-Delete': readerDelete ? '1' : '0',
      ...headers,
    },
    body: body ?? sealed.envelope,
  });
}

/** Verschlüsselt wie der Browser und legt die Freigabe an. */
export async function createShare(backend, { text = '', file = null, files = null, expiresIn = 86400, once = false, maxOpens = once ? 1 : 0, readerDelete = false, password = null } = {}) {
  const sealed = await sealShare({ text, file, files, password, maxPayloadBytes: 64 * 1024 * 1024 });
  const response = await createRequest(backend, sealed, { expiresIn, maxOpens, readerDelete });
  if (response.status !== 201) throw new Error(`Anlegen fehlgeschlagen: ${response.status} ${await response.text()}`);
  const created = await response.json();
  return {
    ...sealed,
    ...created,
    password,
    accessToken: await deriveAccessToken(sealed.shareId, sealed.linkSecret, password),
    deleteToken: await deriveDeleteToken(sealed.shareId, sealed.deleteSecret),
  };
}

export function post(backend, path, body) {
  return fetch(backend.baseUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export const api = {
  status: (backend, id, proof) => post(backend, `/api/shares/${id}/status`, proof),
  open: (backend, id, accessToken) => post(backend, `/api/shares/${id}/open`, { accessToken }),
  delete: (backend, id, deleteToken) => post(backend, `/api/shares/${id}/delete`, { deleteToken }),
  readerDelete: (backend, id, accessToken) => post(backend, `/api/shares/${id}/delete`, { accessToken }),
};

// ── Blick in den Speicher des Servers ────────────────────────────────────────

function withDb(backend, fn) {
  const db = new DatabaseSync(join(backend.dataDir, 'shares.sqlite'));
  db.exec('PRAGMA busy_timeout = 5000');
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

export const storage = {
  row: (backend, id) => withDb(backend, (db) => db.prepare('SELECT * FROM shares WHERE id = ?').get(id)),
  update: (backend, id, fields) =>
    withDb(backend, (db) => {
      for (const [column, value] of Object.entries(fields)) {
        if (!/^[a-z_]+$/.test(column)) throw new Error('Spalte');
        db.prepare(`UPDATE shares SET ${column} = ? WHERE id = ?`).run(value, id);
      }
    }),
  // Der Server benennt Chiffrate nach den Bytes der ID (hexadezimal), nicht nach ihrer Base64url-Schreibweise.
  blobPath: (backend, id) => join(backend.dataDir, 'blobs', `${Buffer.from(id, 'base64url').toString('hex')}.bin`),
  hasBlob: (backend, id) => existsSync(storage.blobPath(backend, id)),
  blobCount: (backend) => readdirSync(join(backend.dataDir, 'blobs')).length,
  retired: (backend) => withDb(backend, (db) => db.prepare('SELECT id_hash FROM retired_ids').all().map((row) => row.id_hash)),
  /** Alle Bytes, die der Server dauerhaft hält (Datenbank samt WAL, Chiffrate, Upload-Reste). */
  dump: (backend) => {
    const parts = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else parts.push(readFileSync(path));
      }
    };
    walk(backend.dataDir);
    return Buffer.concat(parts);
  },
};

/** Zeichnet den gesamten HTTP-Verkehr zwischen Browser und Backend roh auf. */
export async function startRecordingProxy(targetBaseUrl) {
  const target = new URL(targetBaseUrl);
  const records = [];
  const server = http.createServer((request, response) => {
    const requestChunks = [];
    const upstream = http.request(
      { host: target.hostname, port: target.port, method: request.method, path: request.url, headers: { ...request.headers, host: target.host } },
      (upstreamResponse) => {
        const responseChunks = [];
        response.writeHead(upstreamResponse.statusCode, upstreamResponse.headers);
        upstreamResponse.on('data', (chunk) => {
          responseChunks.push(chunk);
          response.write(chunk);
        });
        upstreamResponse.on('end', () => {
          response.end();
          records.push({
            method: request.method,
            url: request.url,
            status: upstreamResponse.statusCode,
            requestHead: Buffer.from(`${request.method} ${request.url}\n${request.rawHeaders.join('\n')}`),
            requestBody: Buffer.concat(requestChunks),
            responseHeaders: upstreamResponse.headers,
            responseBody: Buffer.concat(responseChunks),
          });
        });
      },
    );
    upstream.on('error', () => response.destroy());
    request.on('data', (chunk) => {
      requestChunks.push(chunk);
      upstream.write(chunk);
    });
    request.on('end', () => upstream.end());
  });
  const port = await freePort();
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    records,
    /** Alles, was der Browser an die Anwendung gesendet hat. */
    sent: () => Buffer.concat(records.flatMap((record) => [record.requestHead, record.requestBody])),
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** Sucht einen Wert in Bytes: roh, als Base64, Base64url, Hex und URL-kodiert. */
export function findSecret(haystack, value) {
  const raw = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
  const forms = {
    roh: raw,
    hex: Buffer.from(raw.toString('hex')),
    urlkodiert: Buffer.from(encodeURIComponent(raw.toString('utf8'))),
  };
  // Base64 in allen drei Byte-Versätzen, damit auch eingebettete Vorkommen auffallen.
  for (let shift = 0; shift < 3; shift++) {
    const padded = Buffer.concat([Buffer.alloc(shift), raw]);
    const b64 = padded.toString('base64').replace(/=+$/, '');
    const core = b64.slice(Math.ceil((shift * 4) / 3), b64.length - 3);
    if (core.length >= 8) {
      forms[`base64/${shift}`] = Buffer.from(core);
      forms[`base64url/${shift}`] = Buffer.from(core.replace(/\+/g, '-').replace(/\//g, '_'));
    }
  }
  return Object.entries(forms)
    .filter(([, needle]) => needle.length >= 4 && haystack.includes(needle))
    .map(([form]) => form);
}
