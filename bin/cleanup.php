#!/usr/bin/env php
<?php

declare(strict_types=1);

// Bereinigungsjob, beliebig oft wiederholbar. Empfohlen: alle 10 Minuten per Cron.
//   */10 * * * * php /pfad/zu/hmf-tools/bin/cleanup.php --quiet

use HmfTools\Config;
use HmfTools\Store;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$root = dirname(__DIR__);
require $root . '/src/Config.php';
require $root . '/src/Store.php';

$config = Config::load($root);
$result = (new Store($config->dataDir))->cleanup(time(), $config->tombstoneTtl);

if (!in_array('--quiet', $argv, true)) {
    echo json_encode($result), PHP_EOL;
}
