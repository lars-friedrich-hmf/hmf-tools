<?php

// Vorlage. Nach config/config.php kopieren und anpassen. config/config.php gehört nicht ins Repository.
// Alle Einträge sind optional, die Werte hier sind die Vorgaben.

return [
    // 'local' oder 'production'. In 'production' dürfen Startseite und „So funktioniert’s“ indexiert werden.
    'env' => 'local',

    // Datenbank und verschlüsselte Daten. Muss außerhalb des Webroots liegen und für PHP beschreibbar sein.
    'data_dir' => __DIR__ . '/../var',

    // Limit pro Freigabe in Bytes (Text + Datei). Gilt im Browser und auf dem Server.
    // Dazu passend: post_max_size in der php.ini und LimitRequestBody in public/.htaccess müssen größer sein.
    'max_share_bytes' => 50 * 1024 * 1024,

    // Obergrenze für alle aktiven Freigaben zusammen.
    'max_total_bytes' => 5 * 1024 * 1024 * 1024,

    // So lange bleibt nach dem Ende einer Freigabe ein Vermerk ohne Inhalt bestehen (Sekunden).
    'tombstone_ttl' => 7 * 86400,

    // Anteil der Uploads, die zusätzlich die Bereinigung anstoßen (0 = nur per Cron, siehe bin/cleanup.php).
    'cleanup_probability' => 0.02,

    // Öffentliche Adresse der Seite, ohne Schrägstrich am Ende. Daraus entstehen Canonical-Angaben, Sitemap und
    // Link-Vorschau. Ohne Angabe entfallen sie.
    'site_url' => null,

    // Strict-Transport-Security senden. Nur einschalten, wenn die Seite dauerhaft über HTTPS läuft.
    'hsts' => false,

    // Ziele der Fußzeile. Absolute Adresse (https://…) oder Pfad auf dieser Seite (/…).
    // Ist ein Eintrag null, zeigt die Fußzeile ihn als „noch nicht hinterlegt“ (bei 'source' und 'abuse': kein Eintrag).
    'links' => [
        'source' => 'https://github.com/lars-friedrich-hmf/hmf-tools',  // Quellcode; bei eigenen Änderungen das eigene Repository eintragen
        'privacy' => 'https://hmforge.de/datenschutzerklaerung/',  // Datenschutzerklärung des Betreibers
        'imprint' => 'https://hmforge.de/impressum/',              // Impressum des Betreibers
        'abuse' => 'https://hmforge.de/erstgespraech/',            // „Missbrauch melden“: Kontaktformular
    ],
];
