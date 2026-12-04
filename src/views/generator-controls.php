<?php
/**
 * Einstellungen des Passwort-Generators, gemeinsam für Unterseite und Dialog.
 *
 * @var string $prefix Präfix der IDs, damit beide Varianten auf einer Seite eindeutig bleiben
 * @var callable $h
 */
?>
    <div class="field">
      <div class="setting__head">
        <label for="<?= $h($prefix) ?>length">Länge</label>
        <span class="genopts__value"><output data-gen="length-value" id="<?= $h($prefix) ?>length-value" for="<?= $h($prefix) ?>length">20</output> Zeichen</span>
      </div>
      <input type="range" data-gen="length" id="<?= $h($prefix) ?>length" min="8" max="64" step="1" value="20">
    </div>

    <fieldset class="genopts__sets">
      <legend class="label">Zeichen</legend>
      <label class="switch"><input type="checkbox" data-gen="lower" id="<?= $h($prefix) ?>set-lower" checked><span>Kleinbuchstaben <small>a–z</small></span></label>
      <label class="switch"><input type="checkbox" data-gen="upper" id="<?= $h($prefix) ?>set-upper" checked><span>Großbuchstaben <small>A–Z</small></span></label>
      <label class="switch"><input type="checkbox" data-gen="digits" id="<?= $h($prefix) ?>set-digits" checked><span>Ziffern <small>0–9</small></span></label>
      <label class="switch"><input type="checkbox" data-gen="symbols" id="<?= $h($prefix) ?>set-symbols" checked><span>Sonderzeichen <small>! # $ % …</small></span></label>
      <label class="switch"><input type="checkbox" data-gen="avoidAmbiguous" id="<?= $h($prefix) ?>avoid-ambiguous"><span>Ähnliche Zeichen vermeiden <small>l I 1 O 0</small></span></label>
    </fieldset>
    <p class="notice notice--error" data-gen="error" id="<?= $h($prefix) ?>options-error" role="alert" hidden>Mindestens eine Zeichenart muss ausgewählt sein.</p>
