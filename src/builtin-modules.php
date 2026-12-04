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
            '/' => ['view' => 'home', 'title' => 'Passwörter und Dateien sicher verschicken', 'description' => 'Texte und Dateien verschlüsselt teilen: ohne Anmeldung, kostenlos. Der Browser verschlüsselt alles, bevor es das Gerät verlässt.', 'script' => 'home', 'wide' => true, 'index' => true],
            '/so-funktionierts' => ['view' => 'how', 'title' => 'So funktioniert’s', 'description' => 'So funktioniert das verschlüsselte Teilen: Das Paket liegt auf dem Server, der Schlüssel steckt im Link.', 'script' => 'how', 'wide' => true, 'index' => true],
        ],
        // Die Seiten unter /s/ und /d/ sind für jede ID gleich: ein Seitenaufruf verrät und verändert nichts.
        'patterns' => [
            "#^/s/$id\\z#" => ['view' => 'share', 'title' => 'Verschlüsselte Nachricht', 'description' => 'Hier wartet eine verschlüsselte Nachricht. Sie wird erst beim Öffnen abgerufen und im Browser entschlüsselt.', 'script' => 'share'],
            "#^/d/$id\\z#" => ['view' => 'delete', 'title' => 'Freigabe löschen', 'script' => 'delete'],
        ],
    ],
    [
        'id' => 'passwort-generator',
        'label' => 'Passwort-Generator',
        'short' => 'Generator',
        'path' => '/passwort-generator',
        'pages' => [
            '/passwort-generator' => ['view' => 'generator', 'title' => 'Passwort-Generator', 'description' => 'Sichere Passwörter per Zufall, direkt im Browser erzeugt. Nichts wird übertragen oder gespeichert.', 'script' => 'generator', 'index' => true],
            '/passwort-generator/so-funktionierts' => ['view' => 'generator-how', 'title' => 'So funktioniert der Passwort-Generator', 'description' => 'Wie der Passwort-Generator arbeitet: echter Zufall aus dem Browser, nichts wird gesendet.', 'index' => true],
        ],
    ],
];
