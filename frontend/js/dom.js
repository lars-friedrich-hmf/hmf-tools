// Kleine Helfer für die Oberfläche.

export const $ = (selector, root = document) => root.querySelector(selector);

export function show(element, visible = true) {
  element.hidden = !visible;
}

/** Zeigt genau eine der Ansichten mit dem Attribut data-view. */
export function showView(name) {
  for (const view of document.querySelectorAll('[data-view]')) {
    view.hidden = view.dataset.view !== name;
  }
  const active = document.querySelector(`[data-view="${name}"]`);
  const heading = active && active.querySelector('[data-focus]');
  if (heading) heading.focus({ preventScroll: false });
}

export function formatBytes(bytes) {
  const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
  if (bytes < 1024) return `${bytes} Byte`;
  if (bytes < 1024 * 1024) return `${number.format(bytes / 1024)} KB`;
  return `${number.format(bytes / (1024 * 1024))} MB`;
}

const dateFormat = new Intl.DateTimeFormat('de-DE', { dateStyle: 'long', timeStyle: 'short' });

/** Unix-Sekunden als „4. Dezember 2026 um 01:37 Uhr“. */
export function formatDate(unixSeconds) {
  return `${dateFormat.format(new Date(unixSeconds * 1000))} Uhr`;
}

/** Füllt eine Liste mit kurzen Angaben (Ablauf, Öffnungen …). */
export function setTags(list, items) {
  list.replaceChildren(
    ...items.filter(Boolean).map((text) => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }),
  );
}

export function appConfig() {
  const data = document.body.dataset;
  return { maxShareBytes: Number(data.maxShareBytes), maxOpensLimit: Number(data.maxOpens) };
}

/**
 * Kopiert über ein unsichtbares Textfeld. Muss direkt im Klick laufen: Mobilgeräte (vor allem iOS) erlauben
 * das Kopieren nur während der Bedienung und nur aus einem bearbeitbaren, sichtbaren Feld.
 */
function copyWithSelection(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.className = 'copy-buffer';
  area.setAttribute('aria-hidden', 'true');
  area.setAttribute('tabindex', '-1');
  // Bearbeitbar, aber ohne Bildschirmtastatur.
  area.contentEditable = 'true';
  area.readOnly = true;
  const previous = document.activeElement;
  document.body.append(area);
  let ok = false;
  try {
    const range = document.createRange();
    range.selectNodeContents(area);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    area.focus({ preventScroll: true });
    area.setSelectionRange(0, text.length);
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  if (previous && typeof previous.focus === 'function') previous.focus({ preventScroll: true });
  return ok;
}

export async function copyText(text) {
  // Erst der Weg, der überall während eines Klicks funktioniert; danach die neuere Schnittstelle.
  if (copyWithSelection(text)) return true;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Verbindet einen Kopierbutton mit einer Quelle und einer Statuszeile (aria-live). */
export function bindCopy(button, getText, status, message = 'Kopiert.') {
  let timer = 0;
  button.addEventListener('click', async () => {
    const ok = await copyText(getText());
    status.textContent = ok ? message : 'Kopieren nicht möglich. Bitte markieren und von Hand kopieren.';
    status.classList.toggle('is-error', !ok);
    clearTimeout(timer);
    timer = setTimeout(() => {
      status.textContent = '';
    }, 4000);
  });
}

export function setProgress(root, fraction, label) {
  const bar = $('progress', root);
  const text = $('[data-progress-label]', root);
  if (fraction === null) {
    bar.removeAttribute('value');
  } else {
    bar.value = Math.max(0, Math.min(1, fraction));
  }
  text.textContent = label;
}

/** Meldungen zu Fehlern der Schnittstelle, die auf allen Seiten gleich lauten. */
export function commonErrorMessage(error) {
  switch (error && error.code) {
    case 'network':
      return 'Der Server ist nicht erreichbar. Bitte die Verbindung prüfen und erneut versuchen.';
    case 'too_large':
      return 'Die Freigabe ist zu groß für diesen Server.';
    case 'storage_full':
      return 'Der Speicher dieses Dienstes ist im Moment voll. Bitte später erneut versuchen.';
    default:
      return 'Das hat nicht geklappt. Bitte erneut versuchen.';
  }
}
