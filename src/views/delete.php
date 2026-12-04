<?php /** @var callable $icon */ ?>
<section class="hero hero--small">
  <h1>Freigabe löschen</h1>
</section>

<noscript>
  <p class="notice notice--error">Diese Seite braucht JavaScript.</p>
</noscript>

<section class="panel" data-view="loading">
  <p class="hint">Löschlink wird geprüft …</p>
</section>

<section class="panel" data-view="confirm" hidden>
  <header class="state state--danger">
    <span class="state__icon"><?= $icon('trash') ?></span>
    <div>
      <h2 tabindex="-1" data-focus>Diese Freigabe wirklich löschen?</h2>
      <p>Nach dem Löschen funktioniert der Leselink nicht mehr. Das lässt sich nicht rückgängig machen.</p>
    </div>
  </header>
  <ul class="tags" id="expiry-info"></ul>
  <div class="actions">
    <button type="button" class="btn btn--danger" id="confirm-delete">Endgültig löschen</button>
    <a class="btn-ghost" href="/">Abbrechen</a>
  </div>
</section>

<section class="panel" data-view="message" hidden>
  <header class="state state--muted">
    <span class="state__icon"><?= $icon('info') ?></span>
    <div>
      <h2 tabindex="-1" data-focus id="message-title"></h2>
      <p id="message-text"></p>
    </div>
  </header>
  <div class="actions"><a class="btn-ghost" href="/">Zur Startseite</a></div>
</section>
