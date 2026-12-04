// HMF Tools, Teilen: Protokoll Version 1 (Kennung hmf-send/v1).
// Dieses Modul ist frei von DOM-Zugriffen und läuft im Browser und (für Tests) in Node.

export const PROTOCOL_VERSION = 1;
export const ID_BYTES = 16;
export const SECRET_BYTES = 32;
export const IV_BYTES = 12;
export const TAG_BYTES = 16;
export const CONTAINER_HEADER_BYTES = 20;
export const MAX_META_BYTES = 1024;
/** Container Version 2 (mehrere Dateien): Obergrenzen für Anzahl und Metadaten. */
export const MAX_FILES = 20;
export const MAX_META_BYTES_V2 = 32768;
export const MAX_NAME_LENGTH = 255;
export const MAX_TYPE_LENGTH = 127;
export const MIN_ENVELOPE_BYTES = 1 + IV_BYTES + CONTAINER_HEADER_BYTES + 1 + TAG_BYTES;

const INFO_CONTENT_KEY = 'hmf-send/v1/content-key';
const INFO_ACCESS_TOKEN = 'hmf-send/v1/access-token';
const INFO_DELETE_TOKEN = 'hmf-send/v1/delete-token';
// Mit zusätzlichem Passwort gelten eigene Zwecke: ohne das Passwort entsteht weder Schlüssel noch Abrufnachweis.
const INFO_PW_CONTENT_KEY = 'hmf-send/v1/pw/content-key';
const INFO_PW_ACCESS_TOKEN = 'hmf-send/v1/pw/access-token';
const PASSWORD_SALT_LABEL = 'hmf-send/v1/password';
export const PASSWORD_ITERATIONS = 600000;
export const MAX_PASSWORD_LENGTH = 256;
/** Kennzeichen im Fragment des Leselinks: „.p“ hinter dem Linkgeheimnis heißt, dass ein Passwort nötig ist. */
const PASSWORD_MARK = '.p';
const AAD_LABEL = 'hmf-send/v1/aad';
const MAGIC = [0x48, 0x4d, 0x46, 0x43]; // "HMFC"
const CONTAINER_VERSION = 1;
const CONTAINER_VERSION_MULTI = 2;
const FLAG_TEXT = 1;
const FLAG_FILE = 2;

const encoder = new TextEncoder();

/** Fehler mit einem festen Code, den die Oberfläche in eine Meldung übersetzt. */
export class ProtocolError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'ProtocolError';
    this.code = code;
  }
}

// ── Base64url ────────────────────────────────────────────────────────────────

export function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Dekodiert streng: nur das URL-Alphabet, exakte Länge, kanonische Form. */
export function fromBase64Url(value, expectedBytes) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new ProtocolError('bad_encoding');
  }
  let bytes;
  try {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    throw new ProtocolError('bad_encoding');
  }
  if (bytes.length !== expectedBytes || toBase64Url(bytes) !== value) {
    throw new ProtocolError('bad_encoding');
  }
  return bytes;
}

export function isShareId(value) {
  try {
    fromBase64Url(value, ID_BYTES);
    return true;
  } catch {
    return false;
  }
}

// ── Schlüsselableitung ───────────────────────────────────────────────────────

function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

function hkdfParams(shareId, info) {
  return { name: 'HKDF', hash: 'SHA-256', salt: shareId, info: encoder.encode(info) };
}

async function importLinkSecret(linkSecret) {
  return crypto.subtle.importKey('raw', linkSecret, 'HKDF', false, ['deriveKey', 'deriveBits']);
}

/**
 * Schlüsselmaterial einer Freigabe. Ohne Passwort ist es das Linkgeheimnis. Mit Passwort wird das Passwort
 * mit PBKDF2 gestreckt und an das Linkgeheimnis angehängt; beide zusammen sind dann nötig.
 */
async function keyMaterial(linkSecret, shareId, password) {
  if (password === null || password === undefined || password === '') {
    return { ikm: await importLinkSecret(linkSecret), contentInfo: INFO_CONTENT_KEY, accessInfo: INFO_ACCESS_TOKEN };
  }
  if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) throw new ProtocolError('bad_password');
  const label = encoder.encode(PASSWORD_SALT_LABEL);
  const salt = new Uint8Array(label.length + ID_BYTES);
  salt.set(label, 0);
  salt.set(shareId, label.length);
  const passwordKey = await crypto.subtle.importKey('raw', encoder.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const stretched = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PASSWORD_ITERATIONS }, passwordKey, 256),
  );
  const combined = new Uint8Array(SECRET_BYTES + stretched.length);
  combined.set(linkSecret, 0);
  combined.set(stretched, SECRET_BYTES);
  return { ikm: await importLinkSecret(combined), contentInfo: INFO_PW_CONTENT_KEY, accessInfo: INFO_PW_ACCESS_TOKEN };
}

async function deriveContentKey(ikm, shareId, info, usage) {
  return crypto.subtle.deriveKey(
    hkdfParams(shareId, info),
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

async function deriveTokenBytes(ikm, shareId, info) {
  return new Uint8Array(await crypto.subtle.deriveBits(hkdfParams(shareId, info), ikm, 256));
}

function buildAad(shareId) {
  const label = encoder.encode(AAD_LABEL);
  const aad = new Uint8Array(label.length + 1 + ID_BYTES);
  aad.set(label, 0);
  aad[label.length] = PROTOCOL_VERSION;
  aad.set(shareId, label.length + 1);
  return aad;
}

/** Abrufnachweis für eine Freigabe. Aus ihm lässt sich der Inhaltsschlüssel nicht berechnen. */
export async function deriveAccessToken(shareIdText, linkSecretText, password = null) {
  const shareId = fromBase64Url(shareIdText, ID_BYTES);
  const linkSecret = fromBase64Url(linkSecretText, SECRET_BYTES);
  const material = await keyMaterial(linkSecret, shareId, password);
  return toBase64Url(await deriveTokenBytes(material.ikm, shareId, material.accessInfo));
}

/** Fragment des Leselinks: Linkgeheimnis, bei Passwortschutz gefolgt von „.p“. */
export function formatLinkFragment(linkSecretText, passwordProtected) {
  return linkSecretText + (passwordProtected ? PASSWORD_MARK : '');
}

/** Zerlegt das Fragment eines Leselinks. Wirft bei ungültiger Form. */
export function parseLinkFragment(fragment) {
  const value = typeof fragment === 'string' ? fragment : '';
  const passwordProtected = value.endsWith(PASSWORD_MARK);
  const linkSecret = passwordProtected ? value.slice(0, -PASSWORD_MARK.length) : value;
  fromBase64Url(linkSecret, SECRET_BYTES);
  return { linkSecret, passwordProtected };
}

/**
 * Löschnachweis für eine Freigabe. Die Löschseite sendet nie das Fragment selbst, sondern nur diesen
 * abgeleiteten Wert: Gerät versehentlich ein Linkgeheimnis auf die Löschseite, erfährt der Server es nicht.
 */
export async function deriveDeleteToken(shareIdText, deleteSecretText) {
  const shareId = fromBase64Url(shareIdText, ID_BYTES);
  const deleteSecret = fromBase64Url(deleteSecretText, SECRET_BYTES);
  const ikm = await importLinkSecret(deleteSecret);
  return toBase64Url(await deriveTokenBytes(ikm, shareId, INFO_DELETE_TOKEN));
}

// ── Container ────────────────────────────────────────────────────────────────

function basename(name) {
  const parts = String(name).split(/[\\/]/);
  return parts[parts.length - 1];
}

function normaliseType(type) {
  const value = typeof type === 'string' ? type.trim().toLowerCase() : '';
  return /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(value) && value.length <= MAX_TYPE_LENGTH
    ? value
    : '';
}

function fileMeta(file, maxName) {
  return { name: basename(file.name).slice(0, maxName) || 'datei', type: normaliseType(file.type) };
}

/**
 * Baut den Klartext-Container. Eine Datei (oder keine) ergibt Version 1, mehrere Dateien Version 2.
 * @param {{text?: string, file?: {name: string, type?: string, bytes: Uint8Array} | null, files?: Array<{name: string, type?: string, bytes: Uint8Array}> | null, maxPayloadBytes: number}} input
 */
export function encodeContainer({ text = '', file = null, files = null, maxPayloadBytes }) {
  const list = Array.isArray(files) ? files : file ? [file] : [];
  if (list.length > MAX_FILES) throw new ProtocolError('too_many_files');
  const textBytes = encoder.encode(text);
  const multi = list.length > 1;
  let metaBytes = new Uint8Array(0);
  let flags = 0;

  if (textBytes.length > 0) flags |= FLAG_TEXT;
  if (multi) {
    flags |= FLAG_FILE;
    // Sehr lange Namen kürzen, bis die Metadaten passen.
    let maxName = MAX_NAME_LENGTH;
    do {
      metaBytes = encoder.encode(JSON.stringify(list.map((entry) => ({ ...fileMeta(entry, maxName), size: entry.bytes.length }))));
      maxName = Math.floor(maxName / 2);
    } while (metaBytes.length > MAX_META_BYTES_V2 && maxName >= 1);
  } else if (list.length === 1) {
    flags |= FLAG_FILE;
    let { name, type } = fileMeta(list[0], MAX_NAME_LENGTH);
    metaBytes = encoder.encode(JSON.stringify({ name, type }));
    // Sehr lange Namen aus Mehrbyte-Zeichen kürzen, bis die Metadaten passen.
    while (metaBytes.length > MAX_META_BYTES) {
      name = name.slice(0, Math.floor(name.length / 2)) || 'datei';
      metaBytes = encoder.encode(JSON.stringify({ name, type }));
    }
  }
  const fileLength = list.reduce((sum, entry) => sum + entry.bytes.length, 0);
  if (flags === 0) throw new ProtocolError('empty');
  if (textBytes.length + fileLength > maxPayloadBytes) throw new ProtocolError('too_large');

  const container = new Uint8Array(CONTAINER_HEADER_BYTES + textBytes.length + metaBytes.length + fileLength);
  const view = new DataView(container.buffer);
  container.set(MAGIC, 0);
  container[4] = multi ? CONTAINER_VERSION_MULTI : CONTAINER_VERSION;
  container[5] = flags;
  view.setUint16(6, 0);
  view.setUint32(8, textBytes.length);
  view.setUint32(12, metaBytes.length);
  view.setUint32(16, fileLength);
  let offset = CONTAINER_HEADER_BYTES;
  container.set(textBytes, offset);
  offset += textBytes.length;
  container.set(metaBytes, offset);
  offset += metaBytes.length;
  for (const entry of list) {
    container.set(entry.bytes, offset);
    offset += entry.bytes.length;
  }
  return container;
}

function validName(value) {
  return typeof value === 'string' && value.length >= 1 && value.length <= MAX_NAME_LENGTH;
}

/** Metadaten in Version 2: Liste aus Name, Typ und Größe je Datei; die Größen ergeben zusammen fileLen. */
function parseMetaList(metaBytes, fileLen) {
  let list;
  try {
    list = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(metaBytes));
  } catch {
    throw new ProtocolError('bad_container');
  }
  if (!Array.isArray(list) || list.length < 2 || list.length > MAX_FILES) throw new ProtocolError('bad_container');
  let total = 0;
  for (const meta of list) {
    const ok =
      meta !== null &&
      typeof meta === 'object' &&
      !Array.isArray(meta) &&
      Object.keys(meta).length === 3 &&
      validName(meta.name) &&
      typeof meta.type === 'string' &&
      meta.type.length <= MAX_TYPE_LENGTH &&
      Number.isSafeInteger(meta.size) &&
      meta.size >= 0;
    if (!ok) throw new ProtocolError('bad_container');
    total += meta.size;
  }
  if (total !== fileLen) throw new ProtocolError('bad_container');
  return list;
}

function parseMeta(metaBytes) {
  let meta;
  try {
    meta = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(metaBytes));
  } catch {
    throw new ProtocolError('bad_container');
  }
  const ok =
    meta !== null &&
    typeof meta === 'object' &&
    !Array.isArray(meta) &&
    Object.keys(meta).length === 2 &&
    typeof meta.name === 'string' &&
    typeof meta.type === 'string' &&
    meta.name.length >= 1 &&
    meta.name.length <= MAX_NAME_LENGTH &&
    meta.type.length <= MAX_TYPE_LENGTH;
  if (!ok) throw new ProtocolError('bad_container');
  return { name: meta.name, type: meta.type };
}

/** Prüft die Struktur eines entschlüsselten Containers und zerlegt ihn. */
export function decodeContainer(container, maxPayloadBytes) {
  const fail = () => {
    throw new ProtocolError('bad_container');
  };
  if (!(container instanceof Uint8Array) || container.length < CONTAINER_HEADER_BYTES) fail();
  if (!MAGIC.every((byte, i) => container[i] === byte)) fail();
  const multi = container[4] === CONTAINER_VERSION_MULTI;
  if (container[4] !== CONTAINER_VERSION && !multi) fail();
  const flags = container[5];
  if (flags < 1 || flags > 3) fail();
  const view = new DataView(container.buffer, container.byteOffset, container.byteLength);
  if (view.getUint16(6) !== 0) fail();
  const textLen = view.getUint32(8);
  const metaLen = view.getUint32(12);
  const fileLen = view.getUint32(16);
  if (CONTAINER_HEADER_BYTES + textLen + metaLen + fileLen !== container.length) fail();

  const hasText = (flags & FLAG_TEXT) !== 0;
  const hasFile = (flags & FLAG_FILE) !== 0;
  if (hasText !== textLen > 0) fail();
  if (hasFile ? metaLen === 0 : metaLen !== 0 || fileLen !== 0) fail();
  if (metaLen > (multi ? MAX_META_BYTES_V2 : MAX_META_BYTES)) fail();
  if (multi && !hasFile) fail();
  if (textLen + fileLen > maxPayloadBytes) fail();

  let offset = CONTAINER_HEADER_BYTES;
  let text = null;
  if (hasText) {
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(container.subarray(offset, offset + textLen));
    } catch {
      fail();
    }
  }
  offset += textLen;
  const files = [];
  if (multi) {
    const list = parseMetaList(container.subarray(offset, offset + metaLen), fileLen);
    offset += metaLen;
    for (const meta of list) {
      files.push({ name: meta.name, type: meta.type, bytes: container.subarray(offset, offset + meta.size) });
      offset += meta.size;
    }
  } else if (hasFile) {
    const meta = parseMeta(container.subarray(offset, offset + metaLen));
    offset += metaLen;
    files.push({ name: meta.name, type: meta.type, bytes: container.subarray(offset, offset + fileLen) });
  }
  // file ist die erste (bei Version 1: die einzige) Datei.
  return { text, file: files[0] ?? null, files };
}

// ── Verschlüsseln und Entschlüsseln ──────────────────────────────────────────

/**
 * Verschlüsselt eine Freigabe. ID, Linkgeheimnis, Löschgeheimnis und IV entstehen hier und nur hier;
 * der Inhaltsschlüssel verlässt diese Funktion nicht und verschlüsselt genau eine Nachricht.
 * Die Funktion nimmt absichtlich weder Schlüssel noch IV entgegen.
 */
export async function sealShare({ text = '', file = null, files = null, password = null, maxPayloadBytes }) {
  const container = encodeContainer({ text, file, files, maxPayloadBytes });

  const shareId = randomBytes(ID_BYTES);
  const linkSecret = randomBytes(SECRET_BYTES);
  const deleteSecret = randomBytes(SECRET_BYTES);
  const iv = randomBytes(IV_BYTES);

  const material = await keyMaterial(linkSecret, shareId, password);
  const contentKey = await deriveContentKey(material.ikm, shareId, material.contentInfo, 'encrypt');
  const accessToken = await deriveTokenBytes(material.ikm, shareId, material.accessInfo);
  const deleteToken = await deriveTokenBytes(await importLinkSecret(deleteSecret), shareId, INFO_DELETE_TOKEN);

  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: buildAad(shareId), tagLength: 128 }, contentKey, container),
  );
  const envelope = new Uint8Array(1 + IV_BYTES + ciphertext.length);
  envelope[0] = PROTOCOL_VERSION;
  envelope.set(iv, 1);
  envelope.set(ciphertext, 1 + IV_BYTES);

  return {
    shareId: toBase64Url(shareId),
    linkSecret: toBase64Url(linkSecret),
    deleteSecret: toBase64Url(deleteSecret),
    passwordProtected: material.contentInfo === INFO_PW_CONTENT_KEY,
    accessVerifier: toBase64Url(await sha256(accessToken)),
    deleteVerifier: toBase64Url(await sha256(deleteToken)),
    envelope,
  };
}

/**
 * Entschlüsselt und prüft eine Hülle. Gibt erst nach erfolgreicher Integritäts- und Strukturprüfung Inhalte zurück.
 */
export async function openShare({ shareId: shareIdText, linkSecret: linkSecretText, password = null, envelope, maxPayloadBytes }) {
  const shareId = fromBase64Url(shareIdText, ID_BYTES);
  const linkSecret = fromBase64Url(linkSecretText, SECRET_BYTES);
  if (!(envelope instanceof Uint8Array) || envelope.length < MIN_ENVELOPE_BYTES) {
    throw new ProtocolError('bad_envelope');
  }
  if (envelope[0] !== PROTOCOL_VERSION) throw new ProtocolError('unsupported_version');

  const iv = envelope.subarray(1, 1 + IV_BYTES);
  const material = await keyMaterial(linkSecret, shareId, password);
  const contentKey = await deriveContentKey(material.ikm, shareId, material.contentInfo, 'decrypt');
  let container;
  try {
    container = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: buildAad(shareId), tagLength: 128 },
        contentKey,
        envelope.subarray(1 + IV_BYTES),
      ),
    );
  } catch {
    throw new ProtocolError('decrypt_failed');
  }
  return decodeContainer(container, maxPayloadBytes);
}

// ── Dateinamen ───────────────────────────────────────────────────────────────

/** Macht aus einem empfangenen Namen einen harmlosen Dateinamen zum Speichern. */
export function sanitizeFilename(name) {
  let value = basename(typeof name === 'string' ? name : '').normalize('NFC');
  // Steuerzeichen, Richtungswechsel (z. B. U+202E) sowie unsichtbare und leer dargestellte Zeichen entfernen,
  // damit sich die echte Endung nicht hinter scheinbarem Leerraum verstecken lässt.
  value = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800\u3164\u115f\u1160\uffa0]/gu, '');
  value = value.replace(/[\\/:*?"<>|]/g, '_');
  value = value.replace(/[\s\p{Zs}]+/gu, ' ').replace(/^[.\s]+/, '').replace(/[.\s]+$/, '');
  if (value.length > 200) {
    const dot = value.lastIndexOf('.');
    const ext = dot > 0 && value.length - dot <= 16 ? value.slice(dot) : '';
    value = value.slice(0, 200 - ext.length).replace(/[.\s]+$/, '') + ext;
  }
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(value)) value = '_' + value;
  return value || 'datei';
}
