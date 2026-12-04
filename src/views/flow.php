<?php
/** Ablauf in vier Schritten als Animation. @var callable $h @var callable $icon */
$steps = [
    ['file', 'Inhalt eingeben', 'Text oder Datei liegen zunächst nur auf dem eigenen Gerät.'],
    ['lock', 'Browser verschließt', 'Noch vor dem Upload. Der Schlüssel steht nur im Link.'],
    ['server', 'Server bewahrt auf', 'Nur das verschlossene Paket. Ohne Schlüssel unlesbar, auch für uns.'],
    ['user', 'Empfänger öffnet', 'Der Link bringt den Schlüssel mit. Entschlüsselt wird wieder im Browser.'],
];
?>
<section class="flow" id="flow" aria-labelledby="flow-title">
  <div class="flow__head">
    <h2 id="flow-title">So läuft es ab</h2>
    <button type="button" class="link-btn" id="flow-toggle" aria-pressed="false">Animation anhalten</button>
  </div>
  <div class="flow__stage">
    <div class="flow__track" aria-hidden="true">
      <span class="flow__keyline"></span>
      <span class="flow__key"><?= $icon('key') ?><small>Schlüssel im Link</small></span>
      <span class="flow__packet"><span class="flow__open"><?= $icon('file') ?></span><span class="flow__locked"><?= $icon('lock') ?></span></span>
    </div>
    <ol class="flow__steps">
<?php foreach ($steps as $index => [$name, $title, $text]): ?>
      <li class="flow__step flow__step--<?= $h($index + 1) ?>">
        <span class="flow__icon"><?= $icon($name) ?></span>
        <h3><span class="flow__num"><?= $h($index + 1) ?></span> <?= $h($title) ?></h3>
        <p><?= $h($text) ?></p>
      </li>
<?php endforeach; ?>
    </ol>
  </div>
</section>
