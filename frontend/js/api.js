// Aufrufe der Server-Schnittstelle.

import { PROTOCOL_VERSION } from './protocol.js';

export class ApiError extends Error {
  constructor(status, code, reason) {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.reason = reason || null;
  }
}

function errorFrom(status, bodyText) {
  try {
    const data = JSON.parse(bodyText);
    if (data && typeof data.error === 'string') return new ApiError(status, data.error, data.reason);
  } catch {
    // Antwort stammt nicht von der Anwendung (z. B. Fehlerseite des Webservers).
  }
  return new ApiError(status, status === 413 ? 'too_large' : 'server_error');
}

/** Lädt die Hülle hoch. XMLHttpRequest, weil fetch keinen Upload-Fortschritt meldet. */
export function createShare({ envelope, shareId, accessVerifier, deleteVerifier, expiresIn, maxOpens, readerDelete, onProgress }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/shares');
    xhr.responseType = 'text';
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-Hmf-Protocol', String(PROTOCOL_VERSION));
    xhr.setRequestHeader('X-Hmf-Share-Id', shareId);
    xhr.setRequestHeader('X-Hmf-Access-Verifier', accessVerifier);
    xhr.setRequestHeader('X-Hmf-Delete-Verifier', deleteVerifier);
    xhr.setRequestHeader('X-Hmf-Expires-In', String(expiresIn));
    xhr.setRequestHeader('X-Hmf-Max-Opens', String(maxOpens));
    xhr.setRequestHeader('X-Hmf-Reader-Delete', readerDelete ? '1' : '0');
    xhr.upload.onprogress = (event) => {
      if (onProgress && event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new ApiError(0, 'network'));
    xhr.onabort = () => reject(new ApiError(0, 'network'));
    xhr.onload = () => {
      if (xhr.status === 201) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new ApiError(xhr.status, 'server_error'));
        }
      } else {
        reject(errorFrom(xhr.status, xhr.responseText));
      }
    };
    xhr.send(envelope);
  });
}

async function postJson(path, body) {
  let response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  return response;
}

/** Zustand einer Freigabe. `proof` ist {accessToken} oder {deleteToken}. Ändert nichts. */
export async function shareStatus(shareId, proof) {
  const response = await postJson(`/api/shares/${shareId}/status`, proof);
  const text = await response.text();
  if (!response.ok) throw errorFrom(response.status, text);
  return JSON.parse(text);
}

/**
 * Ruft die Hülle ab. Bei begrenzten Öffnungen zählt dieser Aufruf.
 * Rückgabe: { envelope, opensLeft } mit opensLeft = verbleibende Öffnungen oder null (unbegrenzt).
 */
export async function fetchEnvelope(shareId, accessToken, onProgress) {
  const response = await postJson(`/api/shares/${shareId}/open`, { accessToken });
  if (!response.ok) throw errorFrom(response.status, await response.text());

  const left = response.headers.get('X-Hmf-Opens-Left');
  const opensLeft = left !== null && /^\d+$/.test(left) ? Number(left) : null;
  const total = Number(response.headers.get('Content-Length')) || 0;
  if (!response.body || !total) {
    try {
      return { envelope: new Uint8Array(await response.arrayBuffer()), opensLeft };
    } catch {
      throw new ApiError(0, 'interrupted');
    }
  }
  const reader = response.body.getReader();
  const envelope = new Uint8Array(total);
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (received + value.length > total) throw new Error('length');
      envelope.set(value, received);
      received += value.length;
      if (onProgress) onProgress(received / total);
    }
  } catch {
    throw new ApiError(0, 'interrupted');
  }
  if (received !== total) throw new ApiError(0, 'interrupted');
  return { envelope, opensLeft };
}

/** Löscht eine Freigabe. `proof` ist {deleteToken} oder, falls der Absender es erlaubt hat, {accessToken}. */
export async function deleteShare(shareId, proof) {
  const response = await postJson(`/api/shares/${shareId}/delete`, proof);
  const text = await response.text();
  if (!response.ok) throw errorFrom(response.status, text);
  return JSON.parse(text);
}
