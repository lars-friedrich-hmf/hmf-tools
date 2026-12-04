<?php
/** @var \HmfTools\Config $config @var callable $h @var callable $icon */
$limitMiB = rtrim(rtrim(number_format($config->maxShareBytes / 1048576, 1, ',', '.'), '0'), ',');
$retentionDays = (int) ceil($config->tombstoneTtl / 86400);
$yes = '<span class="see see--yes">' . $icon('eye') . '<span>sieht es</span></span>';
$no = '<span class="see see--no">' . $icon('eye-off') . '<span>sieht es nicht</span></span>';
$views = [
    ['Text und Dateiinhalt', $yes, $no, $yes],
    ['Dateinamen', $yes, $no, $yes],
    ['Schlüssel und Passwort', $yes, $no, $yes],
    ['Größe des Pakets, Zeitpunkt', $yes, $yes, $yes],
];
$options = [
    ['clock', 'Ablauf', 'Nach 1 Stunde, 24 Stunden, 7 oder 30 Tagen ist die Freigabe weg.'],
    ['check', 'Nur einmal öffnen', 'Nach dem ersten Öffnen wird sie sofort gelöscht. Auch eine andere Zahl ist möglich.'],
    ['key', 'Zusätzliches Passwort', 'Dann braucht es Link und Passwort. Sinnvoll, wenn der Link weitergeleitet werden könnte.'],
    ['trash', 'Löschen', 'Mit dem Löschlink lässt sich eine Freigabe jederzeit zurückziehen. Auf Wunsch darf das auch der Empfänger.'],
];
$faq = [
    ['Kann HM Forge den Inhalt lesen oder wiederherstellen?', 'Nein. Der Schlüssel steht nur im Link und kommt nie bei uns an. Ohne Link ist das Paket für uns genauso unlesbar wie für jeden anderen. Geht der Link verloren, können auch wir nicht helfen.'],
    ['Was passiert, wenn der Link in falsche Hände gerät?', 'Wer den vollständigen Link hat, kann den Inhalt öffnen. Dagegen helfen ein zusätzliches Passwort, das auf einem anderen Weg weitergegeben wird, „Nur einmal öffnen“ und der Löschlink.'],
    ['Zählt eine Linkvorschau im Messenger als Öffnen?', 'Nein. Ein bloßer Aufruf der Seite zählt nicht. Erst der Klick auf „Öffnen“ ruft den Inhalt ab.'],
    ['Was bleibt nach dem Ablauf übrig?', 'Der Inhalt wird vom Server entfernt. Für bis zu ' . $retentionDays . ' Tage bleibt ein Vermerk ohne Inhalt, damit Empfänger eine klare Meldung sehen. Was ein Empfänger bereits gespeichert hat, bleibt bei ihm.'],
    ['Wie groß darf eine Freigabe sein?', 'Text und bis zu 20 Dateien, zusammen höchstens ' . $limitMiB . ' MB.'],
    ['Braucht es ein Konto? Kostet das etwas?', 'Nein. Es gibt keine Anmeldung, keine Cookies, keine Werbung und kein Tracking. Die Nutzung ist kostenlos.'],
    ['Und wenn jemand Verbotenes teilt?', 'Weil wir Inhalte nicht einsehen können, sind wir auf Hinweise angewiesen. Gemeldete Freigaben können wir sperren und entfernen, ohne sie zu lesen.'],
];
?>
<section class="hero">
  <p class="eyebrow">In zwei Minuten erklärt</p>
  <h1>So funktioniert’s</h1>
  <p class="hero__lead">Der Inhalt kommt in ein verschlossenes Paket. Das Paket liegt bei uns, der Schlüssel steckt im Link. Wir haben keinen Zweitschlüssel.</p>
</section>

<?php require __DIR__ . '/flow.php'; ?>

<section class="explain-block" aria-labelledby="link-title">
  <div class="explain-block__text">
    <h2 id="link-title">Der Link besteht aus zwei Teilen</h2>
    <p>Vorne steht, wo das Paket liegt. Hinter dem <strong>#</strong> steht der Schlüssel. Browser schicken den Teil hinter dem # grundsätzlich nicht an einen Server. So kommt der Schlüssel nie bei uns an.</p>
  </div>
  <figure class="anatomy" aria-label="Aufbau eines Leselinks: vorne die Adresse des Pakets, hinter dem Rautezeichen der Schlüssel">
    <div class="anatomy__link" aria-hidden="true"><span class="anatomy__a">hmf.tools/s/Qx7fK2…</span><span class="anatomy__b">#9eKd_w3T…</span></div>
    <div class="anatomy__legend" aria-hidden="true">
      <p class="anatomy__la"><?= $icon('server') ?><span><strong>Adresse des Pakets</strong>Geht an den Server.</span></p>
      <p class="anatomy__lb"><?= $icon('key') ?><span><strong>Schlüssel</strong>Bleibt im Browser.</span></p>
    </div>
  </figure>
</section>

<section class="explain-block explain-block--stack" aria-labelledby="see-title">
  <div class="explain-block__text">
    <h2 id="see-title">Wer sieht was?</h2>
    <p>Absender und Empfänger sehen alles. Wir als Betreiber sehen nur, dass ein Paket da ist und wie groß es ist.</p>
  </div>
  <div class="tablewrap">
    <table class="seetable">
      <thead>
        <tr><th scope="col"><span class="visually-hidden">Was</span></th><th scope="col">Absender</th><th scope="col">Wir (Server)</th><th scope="col">Empfänger</th></tr>
      </thead>
      <tbody>
<?php foreach ($views as [$what, $sender, $server, $receiver]): ?>
        <tr><th scope="row"><?= $h($what) ?></th><td><?= $sender ?></td><td><?= $server ?></td><td><?= $receiver ?></td></tr>
<?php endforeach; ?>
      </tbody>
    </table>
  </div>
</section>

<section class="facts" aria-labelledby="options-title">
  <h2 id="options-title">Was sich einstellen lässt</h2>
  <ul class="facts__grid facts__grid--four">
<?php foreach ($options as [$name, $title, $text]): ?>
    <li class="fact">
      <span class="fact__icon"><?= $icon($name) ?></span>
      <h3><?= $h($title) ?></h3>
      <p><?= $h($text) ?></p>
    </li>
<?php endforeach; ?>
  </ul>
</section>

<section class="explain-block explain-block--stack" aria-labelledby="limits-title">
  <div class="explain-block__text">
    <h2 id="limits-title">Drei Dinge, die wichtig sind</h2>
  </div>
  <ol class="rules">
    <li><strong>Der Link ist der Schlüssel.</strong> Er gehört nur an Personen, die den Inhalt sehen dürfen, und auf einen vertrauenswürdigen Weg.</li>
    <li><strong>Löschen wirkt auf den Server.</strong> Was ein Empfänger schon gespeichert oder kopiert hat, bleibt bei ihm.</li>
    <li><strong>Den Löschlink behalten.</strong> Er steht nur einmal nach dem Erstellen da und lässt sich nicht wiederherstellen.</li>
  </ol>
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


<section class="techies" id="techies" aria-labelledby="tech-title">
  <header class="techies__head">
    <span class="fact__icon"><?= $icon('code') ?></span>
    <div>
      <p class="eyebrow">Für Techies</p>
      <h2 id="tech-title">Unter der Haube</h2>
    </div>
  </header>
  <div class="techies__grid">
    <div>
      <h3>Kryptografie</h3>
      <ul>
        <li><strong>AES-256-GCM</strong> über die Web Crypto API des Browsers, eine Verschlüsselung je Freigabe, frischer Schlüssel und IV.</li>
        <li><strong>256 Bit Zufall</strong> als Linkgeheimnis im URL-Fragment. Daraus per <strong>HKDF-SHA-256</strong> getrennt: Inhaltsschlüssel und Abrufnachweis.</li>
        <li>Der Server speichert nur <strong>SHA-256 des Abrufnachweises</strong>. Aus dem Nachweis lässt sich der Schlüssel nicht berechnen.</li>
        <li>Protokollversion und Freigabe-ID sind als <strong>AAD</strong> gebunden: Vertauschte oder veränderte Pakete fallen beim Entschlüsseln auf.</li>
        <li>Zusätzliches Passwort: <strong>PBKDF2-HMAC-SHA-256</strong> mit 600 000 Runden, verknüpft mit dem Linkgeheimnis. Ohne Passwort gibt der Server das Paket gar nicht erst heraus.</li>
        <li>Text, Dateinamen, Dateitypen und Inhalte liegen gemeinsam in einem Container und werden zusammen verschlüsselt.</li>
        <li>AES-256 gilt als symmetrisches Verfahren mit ausreichender Reserve auch gegenüber den heute bekannten Angriffen mit Quantenrechnern. Einen asymmetrischen Schlüsselaustausch, den ein Quantenrechner brechen könnte, gibt es hier nicht.</li>
      </ul>
    </div>
    <div>
      <h3>Server und Auslieferung</h3>
      <ul>
        <li><strong>PHP und SQLite</strong>, ohne Framework und ohne Abhängigkeiten. Die Oberfläche ist schlichtes JavaScript ohne Bundler.</li>
        <li>Inhalte gibt es nur per <strong>POST mit Nachweis</strong>. Ein Seitenaufruf ändert nie einen Zustand; begrenzte Öffnungen werden atomar gezählt.</li>
        <li>Strikte <strong>Content Security Policy</strong> mit Trusted Types, keine Inline-Skripte, keine fremden Quellen, keine Cookies, kein Browserspeicher.</li>
        <li>Der Code im Browser wird <strong>unverkürzt</strong> ausgeliefert und lässt sich in den Entwicklerwerkzeugen lesen.</li>
        <li>Die Anwendung schreibt keine Zugriffslogs und speichert keine IP-Adressen.</li>
      </ul>
      <h3>Die ehrliche Grenze</h3>
      <p>Die Verschlüsselung läuft mit dem Code, den diese Seite ausliefert. Vertrauen braucht es also darin, dass dieser Code tut, was hier steht, und in das eigene Gerät samt Browser. Wer das nicht will, betreibt die Anwendung selbst.</p>
    </div>
  </div>

  <div class="selfhost">
    <div>
      <h3>Forken und selbst hosten</h3>
      <p>Teilen und Passwort-Generator sind Open Source unter der AGPL-3.0. Es braucht PHP ab 8.2 mit <code>pdo_sqlite</code> und einen Webserver mit HTTPS. Node.js wird nur für Build und Tests gebraucht.</p>
<?php if ($config->links['source'] !== null): ?>
      <p><a class="btn" href="<?= $h($config->links['source']) ?>"<?= str_starts_with($config->links['source'], '/') ? '' : ' rel="noopener noreferrer" target="_blank"' ?>>Zum Quellcode</a></p>
<?php else: ?>
      <p class="hint">Der Link zum Repository folgt.</p>
<?php endif; ?>
    </div>
    <pre class="code" tabindex="0" aria-label="Schritte zum Selbsthosten"><code>npm install &amp;&amp; npm run build
cp config/config.example.php config/config.php
# Webroot des Servers auf public/ legen, HTTPS einschalten
# Bereinigung per Cron:
*/10 * * * * php bin/cleanup.php --quiet</code></pre>
  </div>
</section>

<p><a class="btn btn--large" href="/">Jetzt etwas teilen</a></p>
