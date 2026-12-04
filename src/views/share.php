<?php /** @var \HmfTools\Config $config @var callable $h */ ?>
<section class="hero hero--small">
  <h1>Freigabe öffnen</h1>
</section>

<noscript>
  <p class="notice notice--error">Diese Seite braucht JavaScript: Der Inhalt wird im Browser entschlüsselt, nicht auf dem Server.</p>
</noscript>

<section class="panel" data-view="loading">
  <p class="hint">Link wird geprüft …</p>
</section>

<section class="panel" data-view="password" hidden>
  <header class="state">
    <span class="state__icon"><?= $icon('key') ?></span>
    <div>
      <h2 tabindex="-1" data-focus>Diese Freigabe ist mit einem Passwort geschützt</h2>
      <p>Der Absender hat zusätzlich ein Passwort festgelegt und es getrennt vom Link weitergegeben.</p>
    </div>
  </header>
  <form id="password-form" novalidate>
    <div class="field">
      <label for="password">Passwort</label>
      <div class="copyrow">
        <input type="password" id="password" name="hmf-share-password" maxlength="256" autocomplete="off" autocapitalize="off" spellcheck="false">
        <button type="submit" class="btn" id="unlock">Weiter</button>
      </div>
    </div>
    <p class="notice notice--error" id="password-error" role="alert" hidden></p>
  </form>
</section>

<section class="panel panel--unbox" data-view="ready" hidden>
  <header class="lead">
    <h2 tabindex="-1" data-focus>Hier wartet eine verschlüsselte Nachricht</h2>
    <p>Sie wird erst beim Öffnen abgerufen und im Browser entschlüsselt.</p>
  </header>
  <div class="unbox is-on is-gather is-closed is-locked" id="unbox" aria-hidden="true">
    <div class="film__pack">
      <span class="film__glow"></span>
      <span class="film__lid"></span>
      <span class="film__lock"><span class="film__lock-open"><?= $icon('unlock') ?></span><span class="film__lock-shut"><?= $icon('lock') ?></span></span>
      <span class="film__ring"></span>
    </div>
  </div>
  <p class="notice notice--warn" id="once-warning" hidden><strong>Lässt sich nur einmal öffnen.</strong></p>
  <p class="notice notice--warn" id="opens-warning" hidden></p>
  <div class="actions actions--center stack" id="open-actions">
    <button type="button" class="btn btn--large btn--wide" id="open"><?= $icon('key') ?><span id="open-label">Öffnen</span></button>
    <div class="progress" id="progress" role="status" hidden>
      <progress max="1" aria-label="Fortschritt"></progress>
      <span data-progress-label></span>
    </div>
  </div>
  <ul class="tags tags--center" id="expiry-info"></ul>
  <span class="unbox__key" id="unbox-key" aria-hidden="true" hidden><?= $icon('key') ?></span>
</section>

<section class="panel" data-view="content" hidden>
  <header class="state state--ok">
    <span class="state__icon"><?= $icon('unlock') ?></span>
    <div>
      <h2 tabindex="-1" data-focus>Entschlüsselter Inhalt</h2>
      <p>Im Browser entschlüsselt. Der Server hat den Inhalt nie im Klartext gesehen.</p>
    </div>
  </header>
  <p class="notice notice--warn" id="once-done" hidden>Diese Freigabe ist jetzt verbraucht und vom Server entfernt. Den Inhalt vor dem Schließen der Seite speichern.</p>
  <p class="hint" id="opens-left" hidden></p>

  <div class="field" id="text-block" hidden>
    <div class="field__head">
      <span class="label" id="text-label">Text</span>
      <button type="button" class="btn-ghost btn--small" id="copy-text">Text kopieren</button>
    </div>
    <pre class="output" id="text-output" tabindex="0" aria-labelledby="text-label"></pre>
  </div>

  <div class="field" id="file-block" hidden>
    <div class="field__head">
      <span class="label" id="file-label">Datei</span>
      <button type="button" class="btn-ghost btn--small" id="save-all" hidden>Alle als ZIP speichern</button>
    </div>
    <div class="filecards" id="file-list"></div>
    <template id="file-card">
      <div class="filecard">
        <span class="filecard__icon"><?= $icon('file') ?></span>
        <div class="filecard__meta">
          <span class="filecard__name"></span>
          <span class="filecard__size"></span>
        </div>
        <button type="button" class="btn">Datei speichern</button>
      </div>
    </template>
    <p class="hint">Dateien nur öffnen, wenn der Absender vertrauenswürdig ist.</p>
  </div>

  <p class="status" id="copy-status" role="status" aria-live="polite"></p>
  <div class="actions actions--end"><a class="btn-ghost" href="/">Selbst etwas teilen</a></div>
</section>

<section class="panel" data-view="message" hidden>
  <header class="state state--muted">
    <span class="state__icon"><?= $icon('info') ?></span>
    <div>
      <h2 tabindex="-1" data-focus id="message-title"></h2>
      <p id="message-text"></p>
    </div>
  </header>
  <div class="actions"><a class="btn-ghost" href="/">Selbst etwas teilen</a></div>
</section>

<section class="rowcard" id="reader-delete" hidden>
  <span class="rowcard__icon"><?= $icon('trash') ?></span>
  <p><strong>Diese Freigabe darf gelöscht werden.</strong> Der Absender hat das erlaubt. Danach funktioniert der Link für niemanden mehr.</p>
  <div class="actions" id="reader-delete-start">
    <button type="button" class="btn-ghost" id="reader-delete-ask">Freigabe löschen</button>
  </div>
  <div class="actions" id="reader-delete-confirm" hidden>
    <button type="button" class="btn btn--danger" id="reader-delete-yes">Endgültig löschen</button>
    <button type="button" class="btn-ghost" id="reader-delete-no">Abbrechen</button>
  </div>
  <p class="status" id="reader-delete-status" role="status" aria-live="polite"></p>
</section>

<?php if ($config->links['abuse'] !== null): ?>
<p class="explain">Wird hier etwas Rechtswidriges oder Schädliches geteilt? <a href="<?= $h($config->links['abuse']) ?>" rel="noopener noreferrer" target="_blank">Missbrauch melden</a> und dabei die Adresse dieser Seite nennen. Sie enthält keinen Schlüssel.</p>
<?php endif; ?>
