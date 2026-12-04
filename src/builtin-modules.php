<?php

declare(strict_types=1);

// Die eingebauten Werkzeuge. Weitere kommen als Ordner unter modules/ dazu (siehe src/Modules.php).

$id = '[A-Za-z0-9_-]{22}';

return [
    [
        'id' => 'send',
        'label' => 'Teilen',
        'path' => '/',
        'pages' => [
            '/' => ['view' => 'home', 'title' => 'Passwörter und Dateien sicher verschicken', 'script' => 'home', 'wide' => true, 'index' => true],
            '/so-funktionierts' => ['view' => 'how', 'title' => 'So funktioniert’s', 'script' => 'how', 'wide' => true, 'index' => true],
        ],
        // Die Seiten unter /s/ und /d/ sind für jede ID gleich: ein Seitenaufruf verrät und verändert nichts.
        'patterns' => [
            "#^/s/$id\\z#" => ['view' => 'share', 'title' => 'Freigabe öffnen', 'script' => 'share'],
            "#^/d/$id\\z#" => ['view' => 'delete', 'title' => 'Freigabe löschen', 'script' => 'delete'],
        ],
    ],
    [
        'id' => 'passwort-generator',
        'label' => 'Passwort-Generator',
        'short' => 'Generator',
        'path' => '/passwort-generator',
        'pages' => [
            '/passwort-generator' => ['view' => 'generator', 'title' => 'Passwort-Generator', 'script' => 'generator', 'index' => true],
            '/passwort-generator/so-funktionierts' => ['view' => 'generator-how', 'title' => 'So funktioniert der Passwort-Generator', 'index' => true],
        ],
    ],
];
