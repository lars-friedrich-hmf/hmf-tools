// Empfangsseite: Status anzeigen, nach ausdrücklichem Klick abrufen, lokal entschlüsseln, erst dann anzeigen.

import { deriveAccessToken, openShare, parseLinkFragment, sanitizeFilename, isShareId } from './protocol.js';
import { shareStatus, fetchEnvelope, deleteShare } from './api.js';
import { createZipParts } from './zip.js';
import { $, show, showView, formatBytes, formatDate, appConfig, bindCopy, setProgress, setTags, commonErrorMessage } from './dom.js';

const { maxShareBytes } = appConfig();
const progress = $('#progress');
const readerDelete = $('#reader-delete');

function message(title, text) {
  show(readerDelete, false);
  $('#message-title').textContent = title;
  $('#message-text').textContent = text;
  showView('message');
}

const GONE = {
  expired: ['Diese Freigabe ist abgelaufen', 'Die Laufzeit ist vorbei. Der Inhalt wurde vom Server entfernt. Bei Bedarf kann der Absender einen neuen Link erstellen.'],
  consumed: ['Diese Freigabe wurde bereits geöffnet', 'Die erlaubte Zahl von Öffnungen ist erreicht. Der Inhalt liegt nicht mehr auf dem Server.'],
  deleted: ['Diese Freigabe wurde gelöscht', 'Die Freigabe wurde zurückgezogen. Der Inhalt liegt nicht mehr auf dem Server.'],
  revoked: ['Diese Freigabe wurde vom Betreiber gesperrt', 'Der Inhalt wurde vom Server entfernt und lässt sich nicht mehr öffnen.'],
};

function showApiError(error) {
  if (error.code === 'gone' && GONE[error.reason]) {
    message(...GONE[error.reason]);
  } else if (error.code === 'not_found') {
    message('Freigabe nicht gefunden', 'Unter diesem Link gibt es keine Freigabe. Vielleicht ist er unvollständig kopiert, oder die Freigabe ist schon länger beendet.');
  } else if (error.code === 'interrupted') {
    message('Übertragung unterbrochen', 'Der Abruf wurde unterbrochen. Für einen neuen Versuch die Seite über den vollständigen Link neu laden. Bei begrenzten Öffnungen zählt dieser Versuch trotzdem.');
  } else {
    message('Das hat nicht geklappt', commonErrorMessage(error));
  }
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function saveFile(file) {
  // Immer als neutraler Bytestrom und nur zum Speichern, nie zur Anzeige im Browser.
  saveBlob(new Blob([file.bytes], { type: 'application/octet-stream' }), sanitizeFilename(file.name));
}

/** Alle Dateien in einem ZIP-Archiv, das im Browser entsteht. */
function saveAll(files) {
  const parts = createZipParts(files.map((file) => ({ name: sanitizeFilename(file.name), bytes: file.bytes })));
  saveBlob(new Blob(parts, { type: 'application/octet-stream' }), 'hmf-tools-dateien.zip');
}

/** Der Öffnen-Knopf wird zum Schlüssel, wandert zum Paket und dreht sich im Schloss. */
async function turnKey(section, button, pack, key) {
  const frame = section.getBoundingClientRect();
  const from = button.getBoundingClientRect();
  const to = pack.getBoundingClientRect();
  key.style.left = `${from.left - frame.left + from.width / 2}px`;
  key.style.top = `${from.top - frame.top + from.height / 2}px`;
  key.hidden = false;
  button.classList.add('is-gone');
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const round = { width: '56px', height: '56px', borderRadius: '56px', backgroundColor: '#241a18', color: '#df7e66' };
  const animation = key.animate(
    [
      { width: `${from.width}px`, height: `${from.height}px`, borderRadius: '0px', backgroundColor: '#b5523c', color: '#ffffff', transform: 'translate(-50%,-50%)', opacity: 1 },
      { ...round, transform: 'translate(-50%,-50%)', opacity: 1, offset: 0.38 },
      { ...round, transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) rotate(0deg)`, opacity: 1, offset: 0.74 },
      { ...round, transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) rotate(-90deg)`, opacity: 1, offset: 0.9 },
      { ...round, transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) rotate(-90deg) scale(.4)`, opacity: 0 },
    ],
    { duration: 1000, easing: 'cubic-bezier(.6,0,.3,1)', fill: 'forwards' },
  );
  await animation.finished.catch(() => {});
  key.hidden = true;
}

function renderContent(content, opensLeft) {
  show($('#once-done'), opensLeft === 0);
  if (opensLeft !== null && opensLeft > 0) {
    $('#opens-left').textContent = opensLeft === 1 ? 'Diese Freigabe lässt sich noch einmal öffnen.' : `Diese Freigabe lässt sich noch ${opensLeft}-mal öffnen.`;
    show($('#opens-left'), true);
  }
  // Nach der letzten Öffnung gibt es auf dem Server nichts mehr zu löschen.
  if (opensLeft === 0) show(readerDelete, false);

  const hasText = content.text !== null;
  show($('#text-block'), hasText);
  if (hasText) {
    $('#text-output').textContent = content.text;
    bindCopy($('#copy-text'), () => content.text, $('#copy-status'), 'Text kopiert.');
  }
  const files = content.files;
  show($('#file-block'), files.length > 0);
  $('#file-label').textContent = files.length > 1 ? `${files.length} Dateien` : 'Datei';
  show($('#save-all'), files.length > 1);
  if (files.length > 1) $('#save-all').addEventListener('click', () => saveAll(files));
  $('#file-list').replaceChildren(
    ...files.map((file) => {
      const card = $('#file-card').content.firstElementChild.cloneNode(true);
      const name = sanitizeFilename(file.name);
      $('.filecard__name', card).textContent = name;
      $('.filecard__size', card).textContent = formatBytes(file.bytes.length);
      const button = $('button', card);
      if (files.length > 1) button.setAttribute('aria-label', `${name} speichern`);
      button.addEventListener('click', () => saveFile(file));
      return card;
    }),
  );
  // Der Inhalt bekommt die volle Breite, wie das Formular auf der Startseite.
  $('#inhalt').classList.add('main--wide');
  showView('content');
}

/** Der Absender hat erlaubt, dass auch Leser löschen: Knopf mit Rückfrage. */
function offerReaderDelete(shareId, accessToken) {
  show(readerDelete, true);
  const ask = () => {
    show($('#reader-delete-start'), false);
    show($('#reader-delete-confirm'), true);
    $('#reader-delete-yes').focus();
  };
  const cancel = () => {
    show($('#reader-delete-confirm'), false);
    show($('#reader-delete-start'), true);
  };
  $('#reader-delete-ask').addEventListener('click', ask);
  $('#reader-delete-no').addEventListener('click', cancel);
  $('#reader-delete-yes').addEventListener('click', async () => {
    $('#reader-delete-yes').disabled = true;
    try {
      await deleteShare(shareId, { accessToken });
    } catch (error) {
      if (error.code !== 'gone') {
        $('#reader-delete-yes').disabled = false;
        $('#reader-delete-status').textContent = commonErrorMessage(error);
        $('#reader-delete-status').classList.add('is-error');
        return;
      }
    }
    // Bereits angezeigter Inhalt bleibt stehen; nur der Server hat nichts mehr.
    show($('#reader-delete-confirm'), false);
    $('#reader-delete-status').classList.remove('is-error');
    $('#reader-delete-status').textContent = 'Freigabe gelöscht. Der Link funktioniert nicht mehr.';
    const open = $('#open');
    if (!$('[data-view="ready"]').hidden) {
      open.disabled = true;
      message('Freigabe gelöscht', 'Der Inhalt wurde vom Server entfernt. Der Link funktioniert für niemanden mehr.');
    }
  });
}

function showReady(shareId, linkSecret, password, accessToken, status) {
  setTags($('#expiry-info'), [
    `Verfügbar bis ${formatDate(status.expiresAt)}`,
    `${formatBytes(status.size)} verschlüsselt`,
    status.opensLeft === null ? null : status.opensLeft === 1 ? 'Noch eine Öffnung' : `Noch ${status.opensLeft} Öffnungen`,
    password !== null && 'Mit Passwort geschützt',
  ]);
  const once = status.maxOpens === 1;
  show($('#once-warning'), once);
  if (!once && status.opensLeft !== null) {
    $('#opens-warning').textContent =
      status.opensLeft === 1 ? 'Diese Freigabe lässt sich noch einmal öffnen.' : `Diese Freigabe lässt sich noch ${status.opensLeft}-mal öffnen.`;
    show($('#opens-warning'), true);
  }
  $('#open-label').textContent = once ? 'Jetzt einmalig öffnen' : 'Öffnen';
  if (status.readerCanDelete) offerReaderDelete(shareId, accessToken);
  showView('ready');

  $('#open').addEventListener(
    'click',
    async () => {
      // Ohne Abdunkeln: Der Schlüssel fährt ins Schloss, das Paket geht auf. Abruf und Entschlüsselung laufen dabei.
      const unbox = $('#unbox');
      const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches && typeof Element.prototype.animate === 'function';
      const pause = (ms) => new Promise((resolve) => setTimeout(resolve, motion ? ms : 0));
      show(readerDelete, false);
      show(progress, true);
      setProgress(progress, 0, 'Verschlüsselte Daten werden geladen … 0 %');
      const turned = motion ? turnKey($('[data-view="ready"]'), $('#open'), $('.film__pack', unbox), $('#unbox-key')) : Promise.resolve();
      if (!motion) $('#open').classList.add('is-gone');
      let result;
      try {
        result = await fetchEnvelope(shareId, accessToken, (fraction) =>
          setProgress(progress, fraction, `Verschlüsselte Daten werden geladen … ${Math.round(fraction * 100)} %`),
        );
      } catch (error) {
        showApiError(error);
        return;
      }
      setProgress(progress, null, 'Entschlüsselung im Browser …');
      try {
        const content = await openShare({ shareId, linkSecret, password, envelope: result.envelope, maxPayloadBytes: maxShareBytes });
        // Das Paket öffnet sich erst, wenn der Inhalt wirklich entschlüsselt ist.
        await turned;
        unbox.classList.add('is-open');
        await pause(700);
        if (status.readerCanDelete && result.opensLeft !== 0) show(readerDelete, true);
        renderContent(content, result.opensLeft);
      } catch {
        message(
          'Der Inhalt konnte nicht entschlüsselt werden',
          'Die Daten passen nicht zu diesem Link oder wurden verändert. Es wird nichts angezeigt.' +
            (result.opensLeft === 0 ? ' Die Freigabe ist durch diesen Abruf verbraucht.' : ''),
        );
      }
    },
    { once: true },
  );
}

async function start() {
  const shareId = location.pathname.split('/')[2] || '';
  const fragment = location.hash.slice(1);

  // Das Fragment nach dem Einlesen aus Adresszeile und aktuellem Verlaufseintrag nehmen.
  if (location.hash) history.replaceState(null, '', location.pathname);

  if (!window.isSecureContext || !crypto.subtle) {
    message('Verschlüsselung nicht verfügbar', 'Dieser Browser stellt hier keine Verschlüsselung bereit. Der Link funktioniert nur über HTTPS in einem aktuellen Browser.');
    return;
  }
  let link = null;
  try {
    if (isShareId(shareId)) link = parseLinkFragment(fragment);
  } catch {
    link = null;
  }
  if (!link) {
    message('Der Link ist unvollständig', 'Zum Öffnen wird der vollständige Link gebraucht, einschließlich des Teils hinter dem #-Zeichen. Bitte den Link noch einmal genau so öffnen, wie er verschickt wurde.');
    return;
  }
  const { linkSecret, passwordProtected } = link;

  if (!passwordProtected) {
    try {
      const accessToken = await deriveAccessToken(shareId, linkSecret);
      showReady(shareId, linkSecret, null, accessToken, await shareStatus(shareId, { accessToken }));
    } catch (error) {
      showApiError(error);
    }
    return;
  }

  // Mit Passwort: Erst nach der Eingabe lässt sich der Abrufnachweis berechnen.
  const field = $('#password');
  const errorBox = $('#password-error');
  showView('password');
  field.focus();
  $('#password-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const password = field.value;
    show(errorBox, false);
    if (password === '') {
      errorBox.textContent = 'Bitte das Passwort eingeben, das der Absender mitgeteilt hat.';
      show(errorBox, true);
      return;
    }
    $('#unlock').disabled = true;
    try {
      const accessToken = await deriveAccessToken(shareId, linkSecret, password);
      const status = await shareStatus(shareId, { accessToken });
      field.value = '';
      showReady(shareId, linkSecret, password, accessToken, status);
    } catch (error) {
      $('#unlock').disabled = false;
      if (error.code === 'not_found') {
        // Der Server unterscheidet nicht zwischen falschem Passwort, falschem Link und beendeter Freigabe.
        errorBox.textContent = 'Das hat nicht gepasst. Entweder stimmt das Passwort nicht, oder die Freigabe gibt es nicht mehr. Groß- und Kleinschreibung zählen.';
        show(errorBox, true);
        field.select();
      } else {
        showApiError(error);
      }
    }
  });
}

start();
