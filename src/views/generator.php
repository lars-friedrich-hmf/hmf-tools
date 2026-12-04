<?php /** @var \HmfTools\Config $config @var callable $h @var callable $icon */ ?>
<section class="hero hero--small">
  <p class="eyebrow">Im Browser erzeugt · Nichts wird übertragen</p>
  <h1>Passwort-Generator</h1>
  <p>Sichere Passwörter per Zufall. Das Passwort entsteht im Browser, wird nirgends gespeichert und nicht an den Server gesendet.</p>
  <p class="hero__more"><a href="<?= $h($howUrl) ?>">So funktioniert’s</a></p>
</section>

<noscript>
  <p class="notice notice--error">Diese Seite braucht JavaScript: Das Passwort wird im Browser erzeugt, nicht auf dem Server.</p>
</noscript>

<section class="panel" id="generator">
  <div class="field">
    <label for="generated">Passwort</label>
    <output class="genout" data-gen="output" id="generated" aria-live="off"></output>
    <div class="strength" data-gen="strength" id="strength"><span class="strength__bar"><span></span></span><span data-gen="strength-text" id="strength-text"></span></div>
  </div>

  <div class="actions">
    <button type="button" class="btn btn--large" id="copy">Kopieren</button>
    <button type="button" class="btn-ghost" id="regenerate">Neu erzeugen</button>
  </div>
  <p class="status" id="copy-status" role="status" aria-live="polite"></p>

  <form class="genopts" id="options" novalidate>
<?php $prefix = ''; require __DIR__ . '/generator-controls.php'; ?>
  </form>
</section>

<p class="explain">Der Zufall stammt aus dem Zufallsgenerator des Browsers (Web Crypto). Ein Passwort gehört in einen Passwortmanager. Zum Weitergeben eignet sich eine <a href="/">verschlüsselte Freigabe</a>.</p>
