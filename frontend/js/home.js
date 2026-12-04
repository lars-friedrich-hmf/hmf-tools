// Startseite: Text und Datei im Browser verschlüsseln, hochladen, Links anzeigen.

import { sealShare, formatLinkFragment, ProtocolError, MAX_FILES } from './protocol.js';
import { createShare } from './api.js';
import { generatePassword } from './passwords.js';
import { setupGenerator } from './generator-ui.js';
import { filmAvailable, startFilm } from './film.js';
import './flow.js';
import { $, show, showView, formatBytes, formatDate, appConfig, bindCopy, setProgress, setTags, commonErrorMessage } from './dom.js';

const { maxShareBytes, maxOpensLimit } = appConfig();
const encoder = new TextEncoder();

const form = $('#share-form');
const textField = $('#text');
const fileInput = $('#file');
const dropzone = $('#dropzone');
const errorBox = $('#form-error');
const progress = $('#progress');
const readLink = $('#read-link');
const deleteLink = $('#delete-link');
const copyStatus = $('#copy-status');
const expiresFields = [...form.querySelectorAll('input[name="expires"]')];
const chosenExpiry = () => expiresFields.find((field) => field.checked);
const onceBox = $('#once');
const maxOpensField = $('#max-opens');
const readerDeleteBox = $('#reader-delete');
const passwordField = $('#password');

let selectedFiles = [];
let busy = false;

function showError(message) {
  errorBox.textContent = message;
  show(errorBox, Boolean(message));
}

function payloadBytes() {
  return encoder.encode(textField.value).length + selectedFiles.reduce((sum, file) => sum + file.size, 0);
}

function tooLargeMessage() {
  return `Text und Dateien sind zusammen ${formatBytes(payloadBytes())} groß. Erlaubt sind höchstens ${formatBytes(maxShareBytes)} pro Freigabe.`;
}

// ── Datei: auswählen oder ablegen ────────────────────────────────────────────

function renderFiles() {
  const list = $('#file-list');
  list.replaceChildren(
    ...selectedFiles.map((file, index) => {
      const item = $('#file-item').content.firstElementChild.cloneNode(true);
      $('.fileitem__name', item).textContent = file.name;
      $('.fileitem__size', item).textContent = formatBytes(file.size);
      const remove = $('.fileitem__remove', item);
      remove.setAttribute('aria-label', `${file.name} entfernen`);
      remove.disabled = busy;
      remove.addEventListener('click', () => {
        selectedFiles.splice(index, 1);
        filesChanged();
        (selectedFiles.length > 0 ? $('#add-file') : $('#pick-file')).focus();
      });
      return item;
    }),
  );
  const count = selectedFiles.length;
  show($('#drop-empty'), count === 0);
  show($('#file-chip'), count > 0);
  show($('#add-file'), count < MAX_FILES);
  dropzone.classList.toggle('has-file', count > 0);
  $('#file-total').textContent = count > 1 ? `${count} Dateien · ${formatBytes(selectedFiles.reduce((sum, file) => sum + file.size, 0))}` : '';
}

function filesChanged(note = '') {
  fileInput.value = '';
  renderFiles();
  showError(payloadBytes() > maxShareBytes ? tooLargeMessage() : note);
}

function addFiles(fileList) {
  let note = '';
  for (const file of fileList) {
    // Dieselbe Datei nicht doppelt aufnehmen.
    if (selectedFiles.some((known) => known.name === file.name && known.size === file.size && known.lastModified === file.lastModified)) continue;
    if (selectedFiles.length >= MAX_FILES) {
      note = `Pro Freigabe sind höchstens ${MAX_FILES} Dateien möglich. Die übrigen wurden nicht übernommen.`;
      break;
    }
    selectedFiles.push(file);
  }
  filesChanged(note);
}

function clearFiles() {
  selectedFiles = [];
  filesChanged();
}

for (const id of ['#pick-file', '#add-file']) $(id).addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => addFiles(fileInput.files));

const carriesFiles = (event) => Boolean(event.dataTransfer) && [...event.dataTransfer.types].includes('Files');
let dragDepth = 0;
// Das ganze Formular nimmt Dateien an, hervorgehoben wird die Ablagefläche.
form.addEventListener('dragenter', (event) => {
  if (!carriesFiles(event)) return;
  event.preventDefault();
  dragDepth++;
  dropzone.classList.add('is-dragover');
});
form.addEventListener('dragover', (event) => {
  if (carriesFiles(event)) event.preventDefault();
});
form.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropzone.classList.remove('is-dragover');
});
form.addEventListener('drop', (event) => {
  dragDepth = 0;
  dropzone.classList.remove('is-dragover');
  if (!carriesFiles(event)) return;
  event.preventDefault();
  if (busy || event.dataTransfer.files.length === 0) return;
  addFiles(event.dataTransfer.files);
});
// Eine neben das Formular gefallene Datei soll nicht die Seite ersetzen.
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, (event) => {
    if (carriesFiles(event)) event.preventDefault();
  });
}

// ── Einstellungen ────────────────────────────────────────────────────────────

/** Gewählte Zahl der Öffnungen: 0 = unbegrenzt, sonst 1…Limit; null bei ungültiger Eingabe. */
function chosenMaxOpens() {
  if (onceBox.checked) return 1;
  const raw = maxOpensField.value.trim();
  if (raw === '') return 0;
  if (!/^\d{1,3}$/.test(raw)) return null;
  const value = Number(raw);
  return value >= 1 && value <= maxOpensLimit ? value : null;
}

function renderSettings() {
  maxOpensField.disabled = busy || onceBox.checked;
  if (onceBox.checked) maxOpensField.value = '1';

  const opens = chosenMaxOpens();
  const parts = [chosenExpiry().closest('label').textContent.trim()];
  parts.push(opens === 1 ? 'nur einmal öffnen' : opens > 1 ? `höchstens ${opens} Öffnungen` : 'beliebig oft öffnen');
  if (readerDeleteBox.checked) parts.push('Leser darf löschen');
  if (passwordField.value !== '') parts.push('mit Passwort');
  $('#settings-summary').textContent = parts.join(' · ');
}

onceBox.addEventListener('change', () => {
  if (!onceBox.checked) maxOpensField.value = '';
  renderSettings();
});
maxOpensField.addEventListener('input', () => {
  // Eine 1 im Zahlenfeld bedeutet dasselbe wie das Häkchen.
  if (maxOpensField.value.trim() === '1') onceBox.checked = true;
  renderSettings();
});
for (const control of [...expiresFields, readerDeleteBox, passwordField]) {
  control.addEventListener('input', renderSettings);
  control.addEventListener('change', renderSettings);
}

passwordField.addEventListener('input', () => {
  if (passwordField.value === '') $('#password-status').textContent = '';
});

// Erklärungen hinter dem Fragezeichen: Maus und Tastatur zeigen sie per CSS, ein Tipp oder Klick klappt sie auf.
const tips = [...form.querySelectorAll('.tip')];
function closeTips(except = null) {
  for (const tip of tips) {
    if (tip === except) continue;
    tip.classList.remove('is-open');
    tip.querySelector('.tip__btn').setAttribute('aria-expanded', 'false');
  }
}
for (const tip of tips) {
  const button = tip.querySelector('.tip__btn');
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    closeTips(tip);
    button.setAttribute('aria-expanded', String(tip.classList.toggle('is-open')));
  });
}
document.addEventListener('click', () => closeTips());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeTips();
    if (document.activeElement && document.activeElement.classList.contains('tip__btn')) document.activeElement.blur();
  }
});

// Passwort im Browser erzeugen.
$('#generate-password').addEventListener('click', () => {
  passwordField.value = generatePassword({ length: 20 });
  $('#password-status').textContent = 'Passwort erzeugt. Es steht nach dem Erstellen noch einmal neben dem Link.';
  renderSettings();
  passwordField.focus();
  passwordField.select();
});

// Passwort für das Textfeld: Dialog mit denselben Optionen wie die Unterseite.
const generatorDialog = $('#generator-dialog');
const dialogGenerator = setupGenerator(generatorDialog, [$('#gen-insert'), $('#gen-again')]);
let textSelection = null;
$('#open-generator').addEventListener('click', () => {
  // Einfügestelle merken: die Auswahl im Textfeld, sonst das Ende.
  const focused = document.activeElement === textField;
  textSelection = focused ? [textField.selectionStart, textField.selectionEnd] : [textField.value.length, textField.value.length];
  dialogGenerator.regenerate();
  generatorDialog.showModal();
});
$('#gen-again').addEventListener('click', dialogGenerator.regenerate);
$('#gen-cancel').addEventListener('click', () => generatorDialog.close());
$('#gen-insert').addEventListener('click', () => {
  const password = dialogGenerator.value();
  if (password === '') return;
  const [start, end] = textSelection;
  const before = textField.value.slice(0, start);
  // Am Ende eines vorhandenen Textes in einer eigenen Zeile.
  const glue = start === textField.value.length && before !== '' && !before.endsWith('\n') ? '\n' : '';
  textField.value = before + glue + password + textField.value.slice(end);
  generatorDialog.close();
  showError(payloadBytes() > maxShareBytes ? tooLargeMessage() : '');
  const caret = (before + glue).length + password.length;
  textField.focus();
  textField.setSelectionRange(caret, caret);
});
// Das erzeugte Passwort bleibt nicht im geschlossenen Dialog stehen.
generatorDialog.addEventListener('close', dialogGenerator.clear);
// Klick auf den abgedunkelten Hintergrund schließt den Dialog.
generatorDialog.addEventListener('click', (event) => {
  if (event.target === generatorDialog) generatorDialog.close();
});

function resetSettings() {
  $('#password-status').textContent = '';
  passwordField.value = '';
  renderSettings();
}

// ── Absenden ─────────────────────────────────────────────────────────────────

function setBusy(state) {
  busy = state;
  for (const control of form.querySelectorAll('textarea, select, input, button')) control.disabled = state;
  show(progress, state);
  renderSettings();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  showError('');

  if (textField.value === '' && selectedFiles.length === 0) {
    showError('Bitte einen Text einfügen oder eine Datei auswählen.');
    textField.focus();
    return;
  }
  if (payloadBytes() > maxShareBytes) {
    showError(tooLargeMessage());
    return;
  }
  const maxOpens = chosenMaxOpens();
  if (maxOpens === null) {
    $('#settings').open = true;
    showError(`Bei „Löschen nach“ ist eine ganze Zahl von 1 bis ${maxOpensLimit} erlaubt. Für beliebig viele Öffnungen das Feld leer lassen.`);
    maxOpensField.focus();
    return;
  }
  if (!window.isSecureContext || !crypto.subtle) {
    showError('Dieser Browser stellt hier keine Verschlüsselung bereit. Die Seite funktioniert nur über HTTPS in einem aktuellen Browser.');
    return;
  }

  const expiresIn = Number(chosenExpiry().value);
  const readerDelete = readerDeleteBox.checked;
  const password = passwordField.value;
  // Der Film läuft neben der Arbeit her; ohne ihn bleibt es bei der Fortschrittsanzeige.
  const film = filmAvailable()
    ? startFilm($('#film'), [$('.compose__text'), $('.compose__or'), $('.compose__file'), $('#settings'), $('.actions--submit')])
    : null;
  setBusy(true);
  if (film) show(progress, false);
  try {
    setProgress(progress, null, 'Verschlüsselung im Browser …');
    const files = [];
    for (const file of selectedFiles) files.push({ name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) });
    const sealed = await sealShare({ text: textField.value, files, password, maxPayloadBytes: maxShareBytes });

    const report = (fraction) => {
      const percent = Math.round(fraction * 100);
      setProgress(progress, fraction, `Verschlüsselte Daten werden hochgeladen … ${percent} %`);
      if (film) film.setProgress(fraction, `Upload ${percent} %`);
    };
    report(0);
    const created = await createShare({
      envelope: sealed.envelope,
      shareId: sealed.shareId,
      accessVerifier: sealed.accessVerifier,
      deleteVerifier: sealed.deleteVerifier,
      expiresIn,
      maxOpens,
      readerDelete,
      onProgress: report,
    });

    readLink.value = `${location.origin}/s/${sealed.shareId}#${formatLinkFragment(sealed.linkSecret, sealed.passwordProtected)}`;
    deleteLink.value = `${location.origin}/d/${sealed.shareId}#${sealed.deleteSecret}`;
    setTags($('#expiry-info'), [
      `Läuft ab am ${formatDate(created.expiresAt)}`,
      maxOpens === 1 ? 'Nur einmal zu öffnen' : maxOpens > 1 ? `Höchstens ${maxOpens} Öffnungen` : 'Beliebig oft zu öffnen',
      sealed.passwordProtected && 'Mit Passwort',
      readerDelete && 'Leser darf löschen',
    ]);
    $('#result-password').value = sealed.passwordProtected ? password : '';
    show($('#password-note'), sealed.passwordProtected);

    const reveal = () => {
      // Klartext und Passwort nicht länger als nötig im Formular halten.
      textField.value = '';
      clearFiles();
      setBusy(false);
      resetSettings();
      showView('result');
    };
    if (film) {
      $('[data-view="result"]').classList.add('is-arriving');
      await film.finish({
        address: `${location.host}/s/${sealed.shareId}`,
        secret: `#${formatLinkFragment(sealed.linkSecret, sealed.passwordProtected)}`,
        target: readLink,
        reveal,
      });
    } else {
      reveal();
    }
  } catch (error) {
    if (film) film.abort();
    setBusy(false);
    if (error instanceof ProtocolError && error.code === 'too_large') {
      showError(tooLargeMessage());
    } else if (error instanceof ProtocolError && error.code === 'too_many_files') {
      showError(`Pro Freigabe sind höchstens ${MAX_FILES} Dateien möglich.`);
    } else if (error instanceof ProtocolError && error.code === 'bad_password') {
      showError('Das Passwort ist zu lang. Erlaubt sind höchstens 256 Zeichen.');
    } else if (error && error.name === 'NotReadableError') {
      showError('Eine Datei konnte nicht gelesen werden. Bitte erneut auswählen.');
    } else if (error && error.code === 'conflict') {
      showError('Beim Anlegen ist ein Fehler aufgetreten. Bitte erneut versuchen.');
    } else {
      showError(commonErrorMessage(error));
    }
  }
});

bindCopy($('#copy-read'), () => readLink.value, copyStatus, 'Leselink kopiert.');
bindCopy($('#copy-delete'), () => deleteLink.value, copyStatus, 'Löschlink kopiert.');
bindCopy($('#copy-password'), () => $('#result-password').value, copyStatus, 'Passwort kopiert.');
for (const field of [readLink, deleteLink, $('#result-password')]) field.addEventListener('focus', () => field.select());

$('#new-share').addEventListener('click', () => {
  $('[data-view="result"]').classList.remove('is-arriving');
  readLink.value = '';
  deleteLink.value = '';
  $('#result-password').value = '';
  copyStatus.textContent = '';
  showView('form');
  textField.focus();
});

renderFiles();
renderSettings();
