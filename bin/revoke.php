#!/usr/bin/env php
<?php

declare(strict_types=1);

// Sperrt einzelne Freigaben durch den Betreiber, etwa nach einer Missbrauchsmeldung.
// Das Chiffrat wird sofort entfernt, der Leselink zeigt danach „vom Betreiber gesperrt“.
//
//   php bin/revoke.php <Freigabe-ID oder Adresse der Freigabe> [weitere …]
//
// Als Angabe genügt die Adresse aus der Meldung, z. B. https://hmf.tools/s/AbCd… (ein Fragment wird ignoriert).
// Der Betreiber kann den Inhalt nicht einsehen, nur entfernen.

use HmfTools\Config;
use HmfTools\Store;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$root = dirname(__DIR__);
require $root . '/src/Config.php';
require $root . '/src/Store.php';

$arguments = array_slice($argv, 1);
if ($arguments === []) {
    fwrite(STDERR, "Aufruf: php bin/revoke.php <Freigabe-ID oder Adresse> [weitere …]\n");
    exit(2);
}

$config = Config::load($root);
$store = new Store($config->dataDir);
$failed = false;

foreach ($arguments as $argument) {
    // ID aus einer Adresse herauslösen; alles hinter # (Geheimnis) wird nie gebraucht und nicht ausgegeben.
    $candidate = explode('#', $argument, 2)[0];
    if (preg_match('#/[sd]/([A-Za-z0-9_-]{22})/?\z#', $candidate, $match) === 1) {
        $candidate = $match[1];
    }
    $bytes = base64_decode(strtr($candidate, '-_', '+/'), true);
    $valid = preg_match('/^[A-Za-z0-9_-]{22}\z/', $candidate) === 1
        && $bytes !== false
        && strlen($bytes) === 16
        && rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=') === $candidate;
    if (!$valid) {
        fwrite(STDERR, "Keine gültige Freigabe-ID oder Adresse erkannt.\n");
        $failed = true;
        continue;
    }

    $row = $store->find($candidate);
    if ($row === null) {
        echo "$candidate: nicht vorhanden (unbekannt oder schon länger beendet)\n";
        $failed = true;
        continue;
    }
    $now = time();
    if ($store->end($candidate, Store::REVOKED, $now)) {
        $store->removeBlob($candidate);
        echo "$candidate: gesperrt, Inhalt entfernt\n";
        continue;
    }
    $store->removeBlob($candidate);
    echo "$candidate: war bereits beendet (" . Store::effectiveState($row, $now) . ")\n";
}

exit($failed ? 1 : 0);
