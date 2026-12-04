# HMF Tools

Kleine Werkzeuge, die Daten im Browser lassen: Texte und Dateien verschlüsselt teilen, Passwörter erzeugen. Kein Konto, keine Cookies, keine fremden Skripte.

**Live-Version:** <https://hmf.tools>

- **Teilen:** Texte und Dateien vorübergehend teilen. Der Browser verschlüsselt den Inhalt vor dem Upload mit AES-256-GCM; der Schlüssel steckt im Leselink und erreicht den Server nie.
- **Passwort-Generator:** Passwörter aus dem Zufallsgenerator des Browsers. Es wird nichts gesendet.

## Funktionsumfang

- Text, eine Datei oder beides teilen; Dateiname und Dateityp sind mitverschlüsselt
- Text links, Dateien rechts (bis zu 20, auswählen oder per Drag-and-drop ablegen)
- Einstellungen, eingeklappt: Laufzeit 1 Stunde, 24 Stunden, 7 Tage (Vorgabe) oder 30 Tage; „Nur einmal öffnen“ oder Löschen nach 1 bis 100 Öffnungen; „Leser darf löschen“; zusätzliches Passwort (optional)
- Mehrere Dateien lassen sich beim Empfänger einzeln oder zusammen als ZIP speichern (entsteht im Browser)
- Sperren einzelner Freigaben durch den Betreiber nach einer Missbrauchsmeldung
- Leselink und getrennter Löschlink; der Löschlink enthält keinen Schlüssel zum Lesen
- Limit 50 MB pro Freigabe (einstellbar), im Browser und auf dem Server durchgesetzt
- Passwort-Generator unter `/passwort-generator`, als Dialog am Textfeld („Passwort erzeugen“, mit denselben Optionen) und als Knopf „Erzeugen“ beim zusätzlichen Passwort; der Zufall kommt aus Web Crypto, nichts wird gesendet

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `frontend/` | Quelltext der Oberfläche: `js/protocol.js` (Kryptografie und Container, ohne DOM), `js/api.js`, Seitenskripte, CSS, Schriften, Icon |
| `public/` | Webroot: `index.php`, `.htaccess`, nach dem Build `assets/<version>/` |
| `src/` | PHP: `App.php` (Routing, Seiten, Schnittstelle), `Modules.php` und `builtin-modules.php` (Werkzeuge und ihre Seiten), `Store.php` (SQLite und Chiffrate), `Config.php`, `views/` |
| `bin/cleanup.php` | Bereinigungsjob |
| `bin/revoke.php` | Freigaben sperren (Betreiber) |
| `bin/check.php` | Voraussetzungen des Servers prüfen |
| `modules/` | weitere Werkzeuge, je ein Ordner (optional, siehe „Module“) |
| `config/` | `config.example.php` als Vorlage für `config.php` |
| `var/` | Daten: `shares.sqlite`, `blobs/`, `tmp/` (entsteht beim ersten Upload) |
| `tools/build.mjs`, `tools/test.mjs` | Build der Oberfläche, Testlauf |
| `tests/` | Protokoll-, Schnittstellen- und Browsertests |

Technik: PHP ab 8.2 mit `pdo_sqlite`, keine PHP-Abhängigkeiten. Oberfläche in schlichtem JavaScript (ES-Module) mit Web Crypto, ohne Framework und ohne Bundler. Node.js wird nur für Build und Tests gebraucht, Playwright nur für die Browsertests.

## Module

Jedes Werkzeug ist ein Modul mit eigener Seite, eigenem Menüeintrag und eigener Erklärseite unter `<Adresse>/so-funktionierts`. „Teilen“ und der Passwort-Generator sind eingebaut (`src/builtin-modules.php`). Weitere Werkzeuge kommen als Ordner dazu, ohne dass eine vorhandene Datei geändert werden muss:

```
modules/<id>/module.php     Beschreibung
modules/<id>/views/         Seiten (PHP-Vorlagen, bekommen $h, $icon, $config, $assets, $howUrl)
modules/<id>/assets/        js/, css/, img/ → nach dem Build unter assets/<version>/modules/<id>/
modules/<id>/tests/         *.test.mjs, laufen mit `npm test`
```

```php
<?php // modules/beispiel/module.php
return [
    'id' => 'beispiel',                 // wie der Ordner
    'label' => 'Beispiel',              // Menüeintrag
    'short' => 'Bsp.',                  // optional: Kurzform für schmale Bildschirme
    'pages' => [
        '/beispiel' => ['view' => 'main', 'title' => 'Beispiel', 'script' => 'main', 'wide' => true, 'index' => true],
        '/beispiel/so-funktionierts' => ['view' => 'how', 'title' => 'So funktioniert das Beispiel'],
    ],
    'styles' => ['beispiel'],           // optional: assets/css/beispiel.css
    // optional: Schnittstelle unter /api/beispiel/…
    'api' => static function (string $method, string $path, $config, callable $json): void {
        $json(200, ['ok' => true]);
    },
];
```

Ein Modul darf nur Adressen unter `/<id>` und `/api/<id>/` belegen. Fehlerhafte Module werden übersprungen. Für alle Seiten gelten dieselbe Content Security Policy und dieselben Kopfzeilen; der Build prüft auch Modul-Dateien auf fremde Adressen und Browserspeicher. Skripte eines Moduls erreichen die gemeinsamen Helfer über `../../../js/dom.js`.

## Lokal starten

```bash
npm install          # nur für Tests (Playwright)
npm run build        # Oberfläche nach public/assets/<version>/ bauen
```

`npm run serve` startet den eingebauten PHP-Server unter <http://127.0.0.1:4332>. `127.0.0.1` gilt im Browser als sicherer Kontext, Web Crypto funktioniert dort also auch ohne HTTPS.

Der Build bündelt und minifiziert nicht. Er kopiert die Dateien unter einen Pfad mit Inhalts-Hash (lange cachebar), prüft Importe und bricht ab, wenn der Code externe Adressen, dauerhaften Browserspeicher oder Konsolenausgaben enthält.

## Konfiguration

`config/config.example.php` nach `config/config.php` kopieren. Alle Einträge sind optional. Alternativ zeigt die Umgebungsvariable `HMF_TOOLS_CONFIG` auf eine Konfigurationsdatei.

| Eintrag | Vorgabe | Bedeutung |
| --- | --- | --- |
| `env` | `local` | `production` erlaubt die Indexierung von Startseite und Erklärseite |
| `data_dir` | `var/` | Datenbank und Chiffrate, außerhalb des Webroots |
| `max_share_bytes` | 50 MB (50 · 1024 · 1024 Byte) | Limit pro Freigabe (Text + Datei) |
| `max_total_bytes` | 5 GiB | Obergrenze aller aktiven Freigaben zusammen |
| `tombstone_ttl` | 7 Tage | Dauer des Vermerks ohne Inhalt nach dem Ende einer Freigabe |
| `cleanup_probability` | 0,02 | Anteil der Uploads, die zusätzlich die Bereinigung anstoßen |
| `site_url` | `null` | Öffentliche Adresse der Seite; daraus entstehen Canonical-Angaben, Sitemap und Link-Vorschau |
| `hsts` | `false` | `Strict-Transport-Security` senden |
| `links.source` | `null` | Adresse des öffentlichen Repositorys |
| `links.privacy` | `https://hmforge.de/datenschutzerklaerung/` | Datenschutzerklärung |
| `links.imprint` | `https://hmforge.de/impressum/` | Impressum |
| `links.abuse` | `https://hmforge.de/erstgespraech/` | Ziel von „Missbrauch melden“ (Kontaktformular); `null` blendet den Link aus |

Solange ein Ziel der Fußzeile fehlt, zeigt die Seite den Eintrag sichtbar als „noch nicht hinterlegt“. Das betrifft derzeit den Quellcode: Die Adresse des Repositorys folgt. Wer die Anwendung selbst betreibt, trägt hier seine eigenen Seiten ein.

Wer `max_share_bytes` anhebt, muss auch `post_max_size` (php.ini) und `LimitRequestBody` (`public/.htaccess`) anheben. Die Verarbeitung läuft vollständig im Arbeitsspeicher des Browsers; für deutlich größere Dateien ist ein blockweises Format in einer neuen Protokollversion nötig.

## Selbst betreiben

1. Webroot des Servers auf `public/` legen (nicht auf den Projektordner). Apache mit `mod_rewrite` und `mod_headers`; für andere Webserver gilt: alles, was keine Datei unter `public/` ist, geht an `public/index.php`.
2. Nur über HTTPS ausliefern. Ohne sicheren Kontext stellt der Browser kein Web Crypto bereit.
3. `config/config.php` anlegen: `env` auf `production`, `hsts` einschalten, Ziele der Fußzeile eintragen, `data_dir` beschreibbar machen. `php bin/check.php` zeigt, ob der Server alles mitbringt.
4. `npm run build` ausführen (oder den Ordner `public/assets/` und `build/manifest.json` aus einem Build mitliefern).
5. Bereinigung per Cron: `*/10 * * * * php /pfad/bin/cleanup.php --quiet`
6. Zugriffslogs des Webservers prüfen: Die Anwendung selbst protokolliert keine Zugriffe und speichert keine IP-Adressen. Pfade enthalten nur die Freigabe-ID, nie ein Geheimnis.

### Missbrauchsmeldungen

Inhalte kann der Betreiber nicht einsehen. Geht eine Meldung ein, sperrt er die Freigabe anhand ihrer Adresse oder ID:

```bash
php bin/revoke.php https://hmf.tools/s/AbCdEfGhIjKlMnOpQrStUv
```

Das Chiffrat wird sofort entfernt. Lese- und Löschlink zeigen danach „vom Betreiber gesperrt“. Das Werkzeug läuft nur auf der Kommandozeile; ein Fragment hinter `#` wird ignoriert und nicht ausgegeben.

### Aktualisieren

Änderungen an Oberfläche und Serverlogik lassen bestehende Freigaben unberührt, solange Protokoll Version 1 und das Datenbankschema gleich bleiben. Ein neues Verschlüsselungsformat bekommt eine neue Protokollversion; Version 1 muss dann weiter lesbar bleiben, bis die letzten Freigaben abgelaufen sind (höchstens 30 Tage). Ändert ein Update die Tabellen in `shares.sqlite`, braucht es eine Umstellung der Datenbank. Eine automatische Umstellung ist derzeit nicht eingebaut.

Vor einem Betrieb mit sensiblen Daten empfiehlt sich ein unabhängiges Sicherheitsreview.

## Tests

```bash
npm test             # Build, dann alle Tests gegen ein frisch gestartetes lokales Backend
npm run test:unit    # nur Protokoll, Kryptografie und Passwort-Generator
```

- `tests/protocol.test.mjs`: Kryptografie und Container gegen eine unabhängige Implementierung mit `node:crypto`, Testvektor aus der Spezifikation, Manipulation jedes einzelnen Bytes, Frische von Schlüssel und IV
- `tests/passwords.test.mjs`: Passwort-Generator (Zeichenarten, Längen, Gleichverteilung, nur Web Crypto)
- `tests/api.test.mjs`: Upload und Download, Ablauf, Löschlink, falsche Nachweise, Übergrößen, gleichzeitige Abrufe, begrenzte Öffnungen, Passwort, Leser-Löschrecht, Sperrung, Bereinigung, Kopfzeilen, Erreichbarkeit interner Dateien
- `tests/browser.test.mjs`: Chromium, Firefox und WebKit über Playwright; der gesamte Verkehr zwischen Browser und Backend wird mitgeschnitten und zusammen mit Logs und Serverspeicher nach Klartext, Dateiname, Passwort und Geheimnissen durchsucht. Auswahl einzelner Browser: `HMF_BROWSERS=chromium npm test`

Mit `HMF_BASE_URL=https://… npm test` laufen dieselben Tests gegen einen bereits laufenden Server; `HMF_DATA_DIR` zeigt dann auf dessen Datenverzeichnis.

## Lizenz

Quellcode: GNU Affero General Public License, Version 3 oder später (siehe [LICENSE](LICENSE)).

Nicht von der AGPL erfasst:

- Name und Logo von HM Forge (`frontend/img/`) sind Kennzeichen von HM Forge.
- Die Schriften Space Grotesk und DM Sans stehen unter der SIL Open Font License 1.1 (`frontend/fonts/*-LICENSE.txt`).
