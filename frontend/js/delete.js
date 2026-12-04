// Löschseite für den Absender: Zustand zeigen, nach Bestätigung löschen.

import { isShareId, fromBase64Url, deriveDeleteToken, SECRET_BYTES } from './protocol.js';
import { shareStatus, deleteShare } from './api.js';
import { $, showView, formatDate, setTags, commonErrorMessage } from './dom.js';

function message(title, text) {
  $('#message-title').textContent = title;
  $('#message-text').textContent = text;
  showView('message');
}

const GONE = {
  expired: ['Diese Freigabe ist bereits abgelaufen', 'Der Inhalt wurde vom Server entfernt. Es gibt nichts mehr zu löschen.'],
  consumed: ['Diese Freigabe wurde bereits geöffnet', 'Die erlaubte Zahl von Öffnungen ist erreicht. Der Inhalt liegt nicht mehr auf dem Server.'],
  deleted: ['Diese Freigabe ist bereits gelöscht', 'Der Inhalt liegt nicht mehr auf dem Server.'],
  revoked: ['Diese Freigabe wurde vom Betreiber gesperrt', 'Der Inhalt liegt nicht mehr auf dem Server.'],
};

function showApiError(error) {
  if (error.code === 'gone' && GONE[error.reason]) {
    message(...GONE[error.reason]);
  } else if (error.code === 'not_found') {
    message('Freigabe nicht gefunden', 'Unter diesem Löschlink gibt es keine Freigabe. Vielleicht ist er unvollständig kopiert, oder die Freigabe ist schon länger beendet.');
  } else {
    message('Das hat nicht geklappt', commonErrorMessage(error));
  }
}

async function start() {
  const shareId = location.pathname.split('/')[2] || '';
  const deleteSecret = location.hash.slice(1);
  if (location.hash) history.replaceState(null, '', location.pathname);

  let valid = isShareId(shareId);
  try {
    fromBase64Url(deleteSecret, SECRET_BYTES);
  } catch {
    valid = false;
  }
  if (!valid) {
    message('Der Löschlink ist unvollständig', 'Zum Löschen wird der vollständige Löschlink gebraucht, einschließlich des Teils hinter dem #-Zeichen.');
    return;
  }

  if (!window.isSecureContext || !crypto.subtle) {
    message('Verschlüsselung nicht verfügbar', 'Dieser Browser stellt hier keine Verschlüsselung bereit. Der Link funktioniert nur über HTTPS in einem aktuellen Browser.');
    return;
  }

  // Gesendet wird nur der abgeleitete Löschnachweis, nie das Fragment selbst.
  let deleteToken;
  let status;
  try {
    deleteToken = await deriveDeleteToken(shareId, deleteSecret);
    status = await shareStatus(shareId, { deleteToken });
  } catch (error) {
    showApiError(error);
    return;
  }
  setTags($('#expiry-info'), [
    'Freigabe ist aktiv',
    `Läuft sonst ab am ${formatDate(status.expiresAt)}`,
    status.opensLeft === null ? null : status.opensLeft === 1 ? 'Noch eine Öffnung' : `Noch ${status.opensLeft} Öffnungen`,
  ]);
  showView('confirm');

  const button = $('#confirm-delete');
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await deleteShare(shareId, { deleteToken });
      message('Freigabe gelöscht', 'Der Inhalt wurde vom Server entfernt. Der Leselink funktioniert nicht mehr. Was Empfänger bereits gespeichert haben, bleibt bei ihnen.');
    } catch (error) {
      showApiError(error);
    }
  });
}

start();
