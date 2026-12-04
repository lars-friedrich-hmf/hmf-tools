<?php
/** @var callable $h @var callable $icon */
$points = [
    ['lock', 'Entsteht im Browser', 'Das Passwort wird auf dem eigenen Gerät gewürfelt. Es wird nicht gesendet und nirgends gespeichert.'],
    ['atom', 'Echter Zufall', 'Der Zufall kommt aus dem Zufallsgenerator des Browsers, der auch für Verschlüsselung gedacht ist.'],
    ['shield', 'Länge schlägt Tricks', 'Jedes zusätzliche Zeichen macht das Erraten vielfach schwerer. 20 Zeichen sind ein guter Standard.'],
];
$faq = [
    ['Was bedeutet die Angabe in Bit?', 'Sie beschreibt, wie viele Möglichkeiten ein Angreifer durchprobieren müsste. Jedes Bit verdoppelt den Aufwand. Ab etwa 100 Bit gilt ein Passwort als sehr stark.'],
    ['Wozu „Ähnliche Zeichen vermeiden“?', 'Zeichen wie l, I, 1, O und 0 sehen sich je nach Schrift zum Verwechseln ähnlich. Ohne sie lässt sich ein Passwort leichter abtippen oder vorlesen.'],
    ['Wohin mit dem Passwort?', 'In einen Passwortmanager. Für jeden Dienst ein eigenes Passwort, damit ein Datenleck nicht alle Konten betrifft.'],
    ['Wie gebe ich ein Passwort sicher weiter?', 'Nicht per E-Mail im Klartext. Dafür gibt es hier die verschlüsselte Freigabe, am besten mit „Nur einmal öffnen“.'],
];
?>
<section class="hero">
  <p class="eyebrow">Kurz erklärt</p>
  <h1>So funktioniert der Passwort-Generator</h1>
  <p class="hero__lead">Ein Würfelbecher im Browser: Er zieht zufällige Zeichen und setzt sie zu einem Passwort zusammen. Niemand sonst sieht das Ergebnis.</p>
</section>

<section class="facts" aria-labelledby="points-title">
  <h2 id="points-title">Das Wichtigste</h2>
  <ul class="facts__grid">
<?php foreach ($points as [$name, $title, $text]): ?>
    <li class="fact">
      <span class="fact__icon"><?= $icon($name) ?></span>
      <h3><?= $h($title) ?></h3>
      <p><?= $h($text) ?></p>
    </li>
<?php endforeach; ?>
  </ul>
</section>

<section class="explain-block explain-block--stack" aria-labelledby="faq-title">
  <div class="explain-block__text">
    <h2 id="faq-title">Häufige Fragen</h2>
  </div>
  <div class="faq">
<?php foreach ($faq as [$question, $answer]): ?>
    <details>
      <summary><?= $h($question) ?></summary>
      <p><?= $h($answer) ?></p>
    </details>
<?php endforeach; ?>
  </div>
</section>
<?= $jsonLd(['@type' => 'FAQPage', 'mainEntity' => array_map(static fn (array $entry): array => [
    '@type' => 'Question',
    'name' => $entry[0],
    'acceptedAnswer' => ['@type' => 'Answer', 'text' => $entry[1]],
], $faq)]) ?>


<section class="techies" aria-labelledby="tech-title">
  <header class="techies__head">
    <span class="fact__icon"><?= $icon('code') ?></span>
    <div>
      <p class="eyebrow">Für Techies</p>
      <h2 id="tech-title">Unter der Haube</h2>
    </div>
  </header>
  <div class="techies__grid">
    <div>
      <h3>Zufall</h3>
      <ul>
        <li>Quelle ist <code>crypto.getRandomValues</code>, nie <code>Math.random</code>.</li>
        <li>Jedes Zeichen wird per <strong>Verwerfungsverfahren</strong> gezogen. So entsteht keine Schieflage durch Modulo.</li>
        <li>Aus jeder gewählten Zeichenart ist mindestens ein Zeichen dabei; die Reihenfolge wird mit <strong>Fisher-Yates</strong> gemischt.</li>
      </ul>
    </div>
    <div>
      <h3>Zeichenvorrat und Stärke</h3>
      <ul>
        <li>26 Kleinbuchstaben, 26 Großbuchstaben, 10 Ziffern, 12 Sonderzeichen: zusammen 74 Zeichen.</li>
        <li>Stärke in Bit: Länge × log₂(Zeichenvorrat). 20 Zeichen aus 74 ergeben rund 124 Bit.</li>
        <li>Die Seite stellt nach dem Laden keine Anfrage mehr und nutzt keinen Browserspeicher.</li>
      </ul>
    </div>
  </div>
</section>

<p><a class="btn btn--large" href="/passwort-generator">Passwort erzeugen</a></p>
