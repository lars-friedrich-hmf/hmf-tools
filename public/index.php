<?php

declare(strict_types=1);

// Einziger Einstiegspunkt. Der Webroot ist public/, alles andere liegt außerhalb.

use HmfTools\App;
use HmfTools\Config;

$root = dirname(__DIR__);

// Eingebauter PHP-Server (Tests, lokale Entwicklung): gebaute Dateien direkt ausliefern.
if (PHP_SAPI === 'cli-server') {
    $path = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
    if (str_starts_with($path, '/assets/') && !str_contains($path, '..') && is_file(__DIR__ . $path)) {
        return false;
    }
}

ini_set('display_errors', '0');

require $root . '/src/Config.php';
require $root . '/src/Store.php';
require $root . '/src/Modules.php';
require $root . '/src/App.php';

(new App(Config::load($root)))->handle();
