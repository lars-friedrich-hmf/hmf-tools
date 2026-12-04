<?php
/** @var \HmfTools\Config $config @var callable $h @var callable $icon */
use HmfTools\Config;

$maxFiles = 20; // wie MAX_FILES in frontend/js/protocol.js
$limitMiB = rtrim(rtrim(number_format($config->maxShareBytes / 1048576, 1, ',', '.'), '0'), ',');
// Erklärung hinter einem Fragezeichen. $text ist fest hinterlegtes HTML, keine Eingabe.
$tip = static fn (string $id, string $label, string $text): string =>
    '<span class="tip"><button type="button" class="tip__btn" aria-label="Erklärung zu „' . $h($label) . '“" aria-expanded="false" aria-controls="' . $h($id) . '">?</button>'
    . '<span class="tip__text" role="tooltip" id="' . $h($id) . '">' . $text . '</span></span>';
$facts = [
    ['link', 'Nur mit dem Link lesbar', 'Nicht einmal wir als Betreiber können mitlesen.'],
    ['lock', 'Verschlüsselt im Browser', 'Mit AES-256, bevor etwas das Gerät verlässt.'],
    ['atom', 'Gerüstet für Quantencomputer', 'AES-256 gilt nach heutigem Stand auch dafür als sicher.'],
    ['clock', 'Verschwindet von selbst', 'Nach spätestens 30 Tagen, auf Wunsch nach dem ersten Öffnen.'],
    ['shield', 'Datensparsam nach DSGVO', 'Kein Konto, keine Cookies, kein Tracking.'],
    ['key', 'Auf Wunsch mit Passwort', 'Dann reicht der Link allein nicht aus.'],
];
?>
<section class="hero">
  <p class="eyebrow">Ohne Anmeldung · Sicher · Kostenlos</p>
  <h1>Passwörter und Dateien sicher verschicken</h1>
  <p class="hero__lead">Der Browser verschlüsselt alles, bevor es das Gerät verlässt. Öffnen kann nur, wer den vollständigen Link hat.</p>
  <p class="hero__more"><a href="<?= $h($howUrl) ?>">So funktioniert’s</a></p>
</section>

<noscript>
  <p class="notice notice--error">Diese Seite braucht JavaScript: Die Verschlüsselung findet im Browser statt, nicht auf dem Server.</p>
</noscript>

<section class="panel" data-view="form">
  <form id="share-form" novalidate>
    <div class="compose">
      <div class="field compose__text">
        <div class="field__head">
          <label for="text">Text einfügen</label>
          <button type="button" class="link-btn" id="open-generator" aria-haspopup="dialog">Passwort erzeugen</button>
        </div>
        <textarea id="text" name="text" rows="9" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="Zugangsdaten, Notizen, ein Vertragsentwurf …"></textarea>
      </div>

      <p class="compose__or" aria-hidden="true"><span>und / oder</span></p>

      <div class="field compose__file">
        <span class="label" id="file-label">Dateien anhängen</span>
        <div class="dropzone" id="dropzone" role="group" aria-labelledby="file-label">
          <input class="visually-hidden" type="file" id="file" multiple tabindex="-1" aria-hidden="true">
          <div class="dropzone__empty" id="drop-empty">
            <?= $icon('upload') ?>
            <p class="dropzone__title">Dateien hierher ziehen</p>
            <button type="button" class="btn-ghost" id="pick-file">Dateien auswählen</button>
            <p class="hint">Bis zu <?= $h($maxFiles) ?> Dateien, zusammen mit dem Text höchstens <?= $h($limitMiB) ?> MB</p>
          </div>
          <div class="dropzone__files" id="file-chip" hidden>
            <ul class="filelist" id="file-list"></ul>
            <div class="dropzone__more">
              <button type="button" class="link-btn" id="add-file">Weitere hinzufügen</button>
              <span class="hint" id="file-total"></span>
            </div>
          </div>
          <template id="file-item">
            <li class="fileitem"><?= $icon('file') ?><span class="fileitem__name"></span><span class="fileitem__size"></span><button type="button" class="link-btn fileitem__remove">Entfernen</button></li>
          </template>
        </div>
      </div>
    </div>

    <details class="settings" id="settings">
      <summary>
        <span class="settings__title">Einstellungen</span>
        <span class="settings__summary" id="settings-summary">7 Tage · beliebig oft öffnen</span>
      </summary>
      <div class="settings__body">
        <div class="setting">
          <div class="setting__head">
            <span class="label" id="expires-label">Läuft ab nach</span>
            <?= $tip('tip-expires', 'Läuft ab nach', 'Danach ist die Freigabe gesperrt und wird vom Server entfernt.') ?>
          </div>
          <div class="segmented" role="radiogroup" aria-labelledby="expires-label" aria-describedby="tip-expires">
<?php foreach (Config::EXPIRY_OPTIONS as $seconds => $label): ?>
            <label><input type="radio" name="expires" id="expires-<?= $h($seconds) ?>" value="<?= $h($seconds) ?>"<?= $seconds === Config::DEFAULT_EXPIRY ? ' checked' : '' ?>><span><?= $h($label) ?></span></label>
<?php endforeach; ?>
          </div>
        </div>

        <div class="setting">
          <div class="setting__head">
            <label for="max-opens">Löschen nach</label>
            <?= $tip('tip-max-opens', 'Löschen nach', 'Nach dieser Zahl von Öffnungen wird die Freigabe gelöscht. Leer lassen für beliebig viele Öffnungen bis zum Ablauf.') ?>
          </div>
          <div class="suffixed">
            <input type="number" id="max-opens" name="max-opens" inputmode="numeric" min="1" max="<?= $h(Config::MAX_OPENS_LIMIT) ?>" step="1" placeholder="unbegrenzt" autocomplete="off" aria-describedby="tip-max-opens">
            <span aria-hidden="true">Öffnungen</span>
          </div>
        </div>

        <div class="setting setting--switch">
          <label class="switch"><input type="checkbox" id="once" name="once" aria-describedby="tip-once"><span>Nur einmal öffnen</span></label>
          <?= $tip('tip-once', 'Nur einmal öffnen', 'Nach dem ersten Öffnen ist die Freigabe sofort weg.') ?>
        </div>

        <div class="setting setting--switch">
          <label class="switch"><input type="checkbox" id="reader-delete" name="reader-delete" aria-describedby="tip-reader-delete"><span>Leser darf löschen</span></label>
          <?= $tip('tip-reader-delete', 'Leser darf löschen', 'Wer den Leselink hat, kann die Freigabe selbst vorzeitig entfernen.') ?>
        </div>

        <div class="setting setting--wide">
          <div class="setting__head">
            <label for="password">Zusätzliches Passwort <span class="optional">(optional)</span></label>
            <?= $tip('tip-password', 'Zusätzliches Passwort', 'Zum Öffnen braucht es dann Link <em>und</em> Passwort. Das Passwort gehört auf einen anderen Weg als der Link, zum Beispiel ans Telefon. Wir kennen es nicht und können es nicht zurücksetzen.') ?>
          </div>
          <div class="copyrow">
            <input type="text" class="plain" id="password" name="hmf-share-password" maxlength="256" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="tip-password">
            <button type="button" class="btn-ghost" id="generate-password" aria-controls="password">Erzeugen</button>
          </div>
          <p class="status" id="password-status" role="status" aria-live="polite"></p>
        </div>
      </div>
    </details>

    <p class="notice notice--error" id="form-error" role="alert" hidden></p>

    <div class="actions actions--submit">
      <button type="submit" class="btn btn--large" id="submit">Verschlüsseln und Link erstellen</button>
      <p class="hint">Die Verschlüsselung passiert auf dem eigenen Gerät.</p>
    </div>

    <div class="progress" id="progress" role="status" hidden>
      <progress max="1" aria-label="Fortschritt"></progress>
      <span data-progress-label></span>
    </div>
  </form>
</section>

<dialog class="modal" id="generator-dialog" aria-labelledby="generator-title">
  <h2 id="generator-title">Passwort erzeugen</h2>
  <div class="field">
    <output class="genout" data-gen="output" id="gen-output" aria-live="off"></output>
    <div class="strength" data-gen="strength"><span class="strength__bar"><span></span></span><span data-gen="strength-text" id="gen-strength-text"></span></div>
  </div>
  <div class="genopts">
<?php $prefix = 'gen-'; require __DIR__ . '/generator-controls.php'; ?>
  </div>
  <p class="hint">Entsteht im Browser. Mit „Einfügen“ kommt es in das Textfeld und wird mit dem übrigen Inhalt verschlüsselt.</p>
  <div class="actions">
    <button type="button" class="btn" id="gen-insert">Einfügen</button>
    <button type="button" class="btn-ghost" id="gen-again">Neu erzeugen</button>
    <button type="button" class="btn-ghost" id="gen-cancel">Abbrechen</button>
  </div>
</dialog>

<div class="film" id="film" tabindex="-1" hidden>
  <div class="film__scene" aria-hidden="true">
    <div class="film__row">
      <div class="film__pack">
        <span class="film__glow"></span>
        <span class="film__lid"></span>
        <span class="film__lock"><span class="film__lock-open"><?= $icon('unlock') ?></span><span class="film__lock-shut"><?= $icon('lock') ?></span></span>
        <span class="film__ring"></span>
        <span class="film__text film__address"></span>
      </div>
      <div class="film__key">
        <span class="film__key-icon"><?= $icon('key') ?></span>
        <span class="film__text film__secret"></span>
      </div>
      <span class="film__spark"></span>
    </div>
    <div class="film__meter"><span></span></div>
  </div>
  <p class="film__caption" role="status" aria-live="polite"></p>
  <button type="button" class="link-btn film__skip">Überspringen</button>
</div>

<section class="panel" data-view="result" hidden>
  <header class="state state--ok">
    <span class="state__icon"><?= $icon('check') ?></span>
    <div>
      <h2 tabindex="-1" data-focus>Der Link ist bereit</h2>
      <p>Der Inhalt ist verschlüsselt hochgeladen. Jetzt den Leselink weitergeben.</p>
    </div>
  </header>

  <div class="linkbox linkbox--main">
    <div class="linkbox__head">
      <label for="read-link">Leselink</label>
      <span class="badge badge--accent">Zum Weitergeben</span>
    </div>
    <div class="copyrow">
      <input type="text" id="read-link" readonly spellcheck="false" autocomplete="off">
      <button type="button" class="btn" id="copy-read">Leselink kopieren</button>
    </div>
    <ul class="tags" id="expiry-info"></ul>
  </div>

  <div class="linkbox" id="password-note" hidden>
    <div class="linkbox__head">
      <label for="result-password">Passwort</label>
      <span class="badge badge--warn">Getrennt weitergeben</span>
    </div>
    <div class="copyrow">
      <input type="text" id="result-password" readonly spellcheck="false" autocomplete="off">
      <button type="button" class="btn-ghost" id="copy-password">Passwort kopieren</button>
    </div>
    <p class="hint"><strong>Das Passwort steht nicht im Link.</strong> Am besten auf einem anderen Weg weitergeben, zum Beispiel am Telefon. Ohne Passwort lässt sich die Freigabe nicht öffnen.</p>
  </div>

  <div class="linkbox linkbox--quiet">
    <div class="linkbox__head">
      <label for="delete-link">Löschlink</label>
      <span class="badge">Nur für den Absender</span>
    </div>
    <div class="copyrow">
      <input type="text" id="delete-link" readonly spellcheck="false" autocomplete="off">
      <button type="button" class="btn-ghost" id="copy-delete">Löschlink kopieren</button>
    </div>
    <p class="hint"><strong>Diesen Link nicht weitergeben.</strong> Mit ihm lässt sich die Freigabe vorzeitig zurückziehen. Lesen lässt sich der Inhalt damit nicht.</p>
  </div>

  <p class="status" id="copy-status" role="status" aria-live="polite"></p>
  <p class="notice notice--warn">Links und Passwort stehen nur jetzt hier. Nach dem Schließen der Seite lassen sie sich nicht wiederherstellen.</p>
  <div class="actions">
    <button type="button" class="btn-ghost" id="new-share">Neue Freigabe erstellen</button>
  </div>
</section>

<p class="explain">Der Schlüssel steckt im Leselink. Er gehört nur an Personen, die den Inhalt sehen dürfen.</p>

<?php require __DIR__ . '/flow.php'; ?>

<section class="facts" aria-labelledby="facts-title">
  <h2 id="facts-title">Was mit den Daten passiert</h2>
  <ul class="facts__grid">
<?php foreach ($facts as [$name, $title, $text]): ?>
    <li class="fact">
      <span class="fact__icon"><?= $icon($name) ?></span>
      <h3><?= $h($title) ?></h3>
      <p><?= $h($text) ?></p>
    </li>
<?php endforeach; ?>
  </ul>
  <p class="facts__more"><a class="btn-ghost" href="<?= $h($howUrl) ?>">Mehr dazu: So funktioniert’s</a></p>
</section>
