#!/usr/bin/env php
<?php

declare(strict_types=1);

// Prüft, ob der Server alles mitbringt, was HMF Tools braucht.
//   php bin/check.php
// Gibt je Punkt „ok“ oder „FEHLT“ aus; Rückgabewert 1, wenn etwas fehlt.

use HmfTools\Config;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$root = dirname(__DIR__);
require $root . '/src/Config.php';
$config = Config::load($root);

$bytes = static function (string $value): int {
    $number = (int) $value;
    return match (strtolower(substr(trim($value), -1))) {
        'g' => $number * 1024 ** 3,
        'm' => $number * 1024 ** 2,
        'k' => $number * 1024,
        default => $number,
    };
};
$sqlite = extension_loaded('pdo_sqlite') ? (string) (new PDO('sqlite::memory:'))->query('select sqlite_version()')->fetchColumn() : '';
$dataParent = is_dir($config->dataDir) ? $config->dataDir : dirname($config->dataDir);
$postMax = $bytes((string) ini_get('post_max_size'));

$checks = [
    ['PHP ab 8.2', PHP_VERSION_ID >= 80200, PHP_VERSION],
    ['Erweiterung pdo_sqlite', extension_loaded('pdo_sqlite'), ''],
    ['SQLite ab 3.35', $sqlite !== '' && version_compare($sqlite, '3.35.0', '>='), $sqlite],
    ['Oberfläche gebaut (build/manifest.json)', is_file($root . '/build/manifest.json'), ''],
    ['Datenverzeichnis beschreibbar', is_writable($dataParent), $config->dataDir],
    ['Betriebsart production', $config->env === 'production', $config->env],
    ['Strict-Transport-Security eingeschaltet', $config->hsts, ''],
    // Gilt für die Kommandozeile; für den Webserver setzt public/.user.ini den Wert.
    ['post_max_size über dem Limit pro Freigabe (Kommandozeile)', $postMax === 0 || $postMax > $config->maxEnvelopeBytes(), (string) ini_get('post_max_size')],
];
$failed = false;
foreach ($checks as [$label, $ok, $detail]) {
    $failed = $failed || !$ok;
    printf("%-6s %s%s\n", $ok ? 'ok' : 'FEHLT', $label, $detail === '' ? '' : " ($detail)");
}
exit($failed ? 1 : 0);
