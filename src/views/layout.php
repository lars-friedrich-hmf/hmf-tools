<?php
/**
 * Seitenrahmen. Variablen: $title, $view, $script, $assets, $config, $h, je nach Ansicht $text.
 *
 * @var string $title
 * @var string $view
 * @var ?string $script
 * @var string $assets
 * @var \HmfTools\Config $config
 * @var callable $h
 */
$legal = [
    ['Datenschutz', $config->links['privacy']],
    ['Impressum', $config->links['imprint']],
    ['Missbrauch melden', $config->links['abuse']],
];
$source = $config->links['source'];
$external = static fn (?string $href): string => $href !== null && !str_starts_with($href, '/') ? ' rel="noopener noreferrer" target="_blank"' : '';
?>
<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark">
<?php if ($description !== null): ?>
<meta name="description" content="<?= $h($description) ?>">
<meta property="og:description" content="<?= $h($description) ?>">
<?php endif; ?>
<?php if ($canonical !== null): ?>
<link rel="canonical" href="<?= $h($canonical) ?>">
<meta property="og:url" content="<?= $h($canonical) ?>">
<meta property="og:image" content="<?= $h($config->siteUrl . $assets) ?>/img/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<?php endif; ?>
<meta property="og:locale" content="de_DE">
<meta property="og:title" content="<?= $h($title) ?> · HMF Tools">
<meta property="og:type" content="website">
<meta property="og:site_name" content="HMF Tools">
<title><?= $h($title) ?> · HMF Tools</title>
<link rel="icon" href="<?= $h($assets) ?>/img/hmf-icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="<?= $h($assets) ?>/img/apple-touch-icon.png">
<link rel="preload" href="<?= $h($assets) ?>/fonts/space-grotesk-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="<?= $h($assets) ?>/css/app.css">
<?php foreach ($styles as $style): ?>
<link rel="stylesheet" href="<?= $h($assets . $style) ?>">
<?php endforeach; ?>
<?php if ($script !== null): ?>
<script type="module" src="<?= $h($assets . $script) ?>"></script>
<?php endif; ?>
</head>
<body class="page page--<?= $h($view) ?>" data-max-share-bytes="<?= $h($config->maxShareBytes) ?>" data-max-opens="<?= $h(\HmfTools\Config::MAX_OPENS_LIMIT) ?>">
<a class="skip" href="#inhalt">Zum Inhalt springen</a>
<header class="hd">
  <div class="wrap hd__bar">
    <a class="hd__logo" href="/" aria-label="HMF Tools, Startseite">
      <img src="<?= $h($assets) ?>/img/hmf-icon.svg" alt="" width="34" height="34">
      <span>HMF Tools</span>
    </a>
    <nav class="hd__nav" aria-label="Werkzeuge">
<?php foreach ($nav as $entry): ?>
      <a class="hd__link" href="<?= $h($entry['path']) ?>"<?= $entry['id'] === $current ? ' aria-current="page"' : '' ?>><?php if ($entry['short'] !== null): ?><span class="hd__full"><?= $h($entry['label']) ?></span><span class="hd__short"><?= $h($entry['short']) ?></span><?php else: ?><?= $h($entry['label']) ?><?php endif; ?></a>
<?php endforeach; ?>
    </nav>
  </div>
</header>
<main id="inhalt" class="wrap main<?= $wide ? ' main--wide' : '' ?>">
<?php require $viewFile; ?>
<?php
// Öffentliche Seiten verweisen auf die übrigen Werkzeuge.
$others = $isPublic ? array_values(array_filter($nav, static fn (array $entry): bool => $entry['id'] !== $current)) : [];
?>
<?php if ($others !== []): ?>
<nav class="more-tools" aria-labelledby="more-tools-title">
  <h2 id="more-tools-title">Weitere Werkzeuge</h2>
  <ul>
<?php foreach ($others as $entry): ?>
    <li><a href="<?= $h($entry['path']) ?>"><strong><?= $h($entry['label']) ?></strong><?php if (($entry['pages'][$entry['path']]['description'] ?? null) !== null): ?><span><?= $h($entry['pages'][$entry['path']]['description']) ?></span><?php endif; ?></a></li>
<?php endforeach; ?>
  </ul>
</nav>
<?php endif; ?>
</main>
<footer class="ft">
  <div class="wrap ft__top">
    <div class="ft__brand">
      <a class="ft__logo" href="https://hmforge.de/" rel="noopener noreferrer" target="_blank"><img src="<?= $h($assets) ?>/img/hmforge-logo-white.svg" alt="HM Forge" width="140" height="42"></a>
      <p>HMF Tools ist ein Projekt von HM Forge.<br><small>Kleine Werkzeuge, die Daten im Browser lassen.</small></p>
    </div>
    <div class="ft__oss">
      <span class="ft__mark"><?= $icon('github') ?></span>
      <div class="ft__oss-text">
        <p class="ft__oss-title">Open Source</p>
        <p>Teilen und Passwort-Generator sind quelloffen: ansehen, prüfen, selbst hosten.</p>
<?php if ($source !== null): ?>
        <div class="ft__clone">
          <a class="btn-ghost btn--small" href="<?= $h($source) ?>"<?= $external($source) ?>><?= $icon('fork') ?>Klon mich</a>
<?php if (preg_match('#^https://[a-z0-9.-]+/[A-Za-z0-9._/-]+\z#', $source) === 1): ?>
          <code>git clone <?= $h(rtrim($source, '/')) ?>.git</code>
<?php endif; ?>
        </div>
<?php else: ?>
        <p><span class="ft__missing" title="Repository fehlt in config/config.php">Quellcode <small>(Link folgt)</small></span></p>
<?php endif; ?>
      </div>
    </div>
  </div>
  <div class="ft__line">
    <div class="wrap ft__bottom">
      <p>© <?= $h(date('Y')) ?> HM Forge</p>
      <ul>
<?php foreach ($legal as [$label, $href]): ?>
<?php if ($href !== null): ?>
        <li><a href="<?= $h($href) ?>"<?= $external($href) ?>><?= $h($label) ?></a></li>
<?php elseif ($label !== 'Missbrauch melden'): ?>
        <li><span class="ft__missing" title="Betreiberangabe fehlt in config/config.php"><?= $h($label) ?> <small>(noch nicht hinterlegt)</small></span></li>
<?php endif; ?>
<?php endforeach; ?>
      </ul>
    </div>
  </div>
</footer>
<?php if ($isPublic): ?>
<?= $jsonLd(['@type' => 'Organization', 'name' => 'HM Forge', 'url' => 'https://hmforge.de/']) ?>

<?php if ($isToolPage): ?>
<?= $jsonLd(array_filter([
    '@type' => 'WebApplication',
    'name' => $title,
    'description' => $description,
    'url' => $canonical,
    'applicationCategory' => 'UtilitiesApplication',
    'operatingSystem' => 'Alle (im Browser)',
    'inLanguage' => 'de',
    'isAccessibleForFree' => true,
    'offers' => ['@type' => 'Offer', 'price' => '0', 'priceCurrency' => 'EUR'],
    'publisher' => ['@type' => 'Organization', 'name' => 'HM Forge', 'url' => 'https://hmforge.de/'],
], static fn (mixed $value): bool => $value !== null)) ?>

<?php endif; ?>
<?php endif; ?>
</body>
</html>
