<?php

declare(strict_types=1);

namespace HmfTools;

/**
 * Routing, Seiten und Schnittstelle.
 * Die Anwendung setzt keine Cookies und schreibt keine Zugriffslogs.
 */
final class App
{
    private const ID_PATTERN = '[A-Za-z0-9_-]{22}';
    private const TOKEN_PATTERN = '/^[A-Za-z0-9_-]{43}\z/';
    private const MAX_JSON_BYTES = 1024;

    private Store $store;
    private Modules $modules;

    public function __construct(private readonly Config $config)
    {
        $this->store = new Store($config->dataDir);
        $this->modules = new Modules($config->rootDir, $config->modulesDir);
    }

    public function handle(): void
    {
        $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
        $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
        $path = is_string($path) ? $path : '/';

        try {
            if (str_starts_with($path, '/api/')) {
                $this->api($method, $path);
            }
            if (in_array($path, ['/robots.txt', '/sitemap.xml', '/llms.txt'], true) && ($method === 'GET' || $method === 'HEAD')) {
                $this->discovery($path);
            }
            $this->page($method, $path);
        } catch (\Throwable $e) {
            // Nur Art und Ort des Fehlers protokollieren, nie Anfragedaten.
            error_log(sprintf('hmf-tools: %s in %s:%d', $e::class, basename($e->getFile()), $e->getLine()));
            if (headers_sent()) {
                exit;
            }
            if (str_starts_with($path, '/api/')) {
                $this->json(500, ['error' => 'server_error']);
            }
            $this->message(500, 'Da ist etwas schiefgelaufen', 'Der Server konnte die Anfrage nicht verarbeiten. Bitte später erneut versuchen.');
        }
    }

    // ── Seiten ───────────────────────────────────────────────────────────────

    private function page(string $method, string $path): never
    {
        $found = $this->modules->findPage($path);
        if ($found === null || !is_file($found['page']['file'])) {
            $this->message(404, 'Seite nicht gefunden', 'Diese Adresse gibt es hier nicht. Vielleicht ist der Link unvollständig.');
        }
        if ($method !== 'GET' && $method !== 'HEAD') {
            header('Allow: GET, HEAD');
            $this->message(405, 'Nicht erlaubt', 'Diese Seite lässt sich nur aufrufen.');
        }
        $this->render(200, $found['page'], $found['module'], ['pagePath' => $path]);
    }

    private function message(int $status, string $title, string $text): never
    {
        $this->render($status, ['view' => 'message', 'file' => __DIR__ . '/views/message.php', 'title' => $title, 'description' => null, 'script' => null, 'wide' => false, 'index' => false], null, ['text' => $text]);
    }

    /** Seiten, die in Suchmaschinen erscheinen dürfen: [Adresse, Seite, Modul]. */
    private function indexablePages(): array
    {
        $pages = [];
        foreach ($this->modules->all() as $module) {
            foreach ($module['pages'] as $path => $page) {
                if ($page['index']) {
                    $pages[] = [$path, $page, $module];
                }
            }
        }

        return $pages;
    }

    /** robots.txt, sitemap.xml und llms.txt: Wegweiser für Suchmaschinen und KI-Systeme. */
    private function discovery(string $path): never
    {
        $live = $this->config->env === 'production';
        $site = $this->config->siteUrl;
        $this->commonHeaders();
        header_remove('X-Robots-Tag');
        header('Cache-Control: public, max-age=3600');
        header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");

        if ($path === '/robots.txt') {
            header('Content-Type: text/plain; charset=utf-8');
            // Außerhalb des Betriebs bleibt alles gesperrt. Im Betrieb regeln die Seiten selbst (X-Robots-Tag), was erscheint.
            echo $live ? "User-agent: *\nAllow: /\nDisallow: /api/\n" : "User-agent: *\nDisallow: /\n";
            if ($live && $site !== null) {
                echo "\nSitemap: $site/sitemap.xml\n";
            }
            exit;
        }
        if (!$live || ($path === '/sitemap.xml' && $site === null)) {
            $this->message(404, 'Seite nicht gefunden', 'Diese Adresse gibt es hier nicht. Vielleicht ist der Link unvollständig.');
        }
        $xml = static fn (string $value): string => htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
        if ($path === '/sitemap.xml') {
            header('Content-Type: application/xml; charset=utf-8');
            echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
            foreach ($this->indexablePages() as [$pagePath]) {
                echo '  <url><loc>' . $xml($site . ($pagePath === '/' ? '/' : $pagePath)) . "</loc></url>\n";
            }
            echo "</urlset>\n";
            exit;
        }
        // llms.txt: kurze, sachliche Beschreibung der Seite in Markdown.
        header('Content-Type: text/plain; charset=utf-8');
        $base = $site ?? '';
        echo "# HMF Tools\n\n> Kleine Werkzeuge, die Daten im Browser lassen. Kostenlos, ohne Anmeldung, ohne Cookies und ohne Tracking. Ein Projekt von HM Forge.\n\n";
        echo "## Werkzeuge\n\n";
        foreach ($this->modules->all() as $module) {
            $main = $module['pages'][$module['path']] ?? null;
            if ($main === null || !$main['index']) {
                continue;
            }
            echo '- [' . $module['label'] . '](' . $base . $module['path'] . ')' . ($main['description'] !== null ? ': ' . $main['description'] : '') . "\n";
        }
        echo "\n## Erklärungen\n\n";
        foreach ($this->modules->all() as $module) {
            if ($module['how'] !== null && $module['pages'][$module['how']]['index']) {
                $how = $module['pages'][$module['how']];
                echo '- [' . $how['title'] . '](' . $base . $module['how'] . ')' . ($how['description'] !== null ? ': ' . $how['description'] : '') . "\n";
            }
        }
        echo "\n## Fakten\n\n- Betreiber: HM Forge (https://hmforge.de/)\n- Sprache: Deutsch\n- Verarbeitung: im Browser des Nutzers; Inhalte verlassen das Gerät nicht unverschlüsselt\n";
        exit;
    }

    /**
     * @param array<string, mixed> $page
     * @param array<string, mixed>|null $module
     * @param array<string, mixed> $vars
     */
    private function render(int $status, array $page, ?array $module, array $vars = []): never
    {
        $build = $this->buildVersion();
        http_response_code($build === null ? 503 : $status);
        $this->commonHeaders();
        // Öffentliche Seiten (Werkzeuge und ihre Erklärungen) dürfen im Betrieb in Suchmaschinen erscheinen.
        $public = $status === 200 && $page['index'] && $build !== null;
        if ($public && $this->config->env === 'production') {
            header_remove('X-Robots-Tag');
        }
        header('Content-Type: text/html; charset=utf-8');
        header("Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'");
        if ($build === null) {
            echo '<!doctype html><html lang="de"><meta charset="utf-8"><title>Build fehlt</title><p>Die Oberfläche ist noch nicht gebaut. Bitte <code>npm run build</code> ausführen.</p></html>';
            exit;
        }
        $config = $this->config;
        $assets = '/assets/' . $build;
        $h = static fn (mixed $value): string => htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $icon = require __DIR__ . '/views/icons.php';
        // Strukturierte Daten als Datenblock. Er wird nicht ausgeführt; die Kodierung verhindert, dass Inhalte den Block verlassen.
        $jsonLd = static fn (array $data): string => '<script type="application/ld+json">'
            . json_encode(['@context' => 'https://schema.org'] + $data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_THROW_ON_ERROR)
            . '</script>';
        $view = $page['view'];
        $viewFile = $page['file'];
        $title = $page['title'];
        $description = $page['description'] ?? null;
        $script = $page['script'];
        $wide = $page['wide'];
        $styles = $module['styles'] ?? [];
        $current = $module['id'] ?? null;
        // Erklärseite des Werkzeugs, zu dem die aktuelle Seite gehört.
        $howUrl = $module['how'] ?? null;
        $nav = array_values(array_filter($this->modules->all(), static fn (array $entry): bool => $entry['nav']));
        $pagePath = $vars['pagePath'] ?? null;
        $isPublic = $public;
        // Vollständige Adresse der Seite, wenn die öffentliche Adresse hinterlegt ist.
        $canonical = $public && $pagePath !== null && $config->siteUrl !== null ? $config->siteUrl . $pagePath : null;
        $isToolPage = $public && $module !== null && $pagePath === $module['path'];
        extract($vars, EXTR_SKIP);

        if (!$public) {
            require __DIR__ . '/views/layout.php';
            exit;
        }
        // Öffentliche Seiten enthalten nichts Vertrauliches und dürfen zwischengespeichert werden, werden aber
        // bei jedem Aufruf gegengeprüft: nach einem Update zeigt nie eine alte Seite auf entfernte Dateien.
        ob_start();
        require __DIR__ . '/views/layout.php';
        $body = (string) ob_get_clean();
        $etag = '"' . substr(hash('sha256', $body), 0, 32) . '"';
        header('Cache-Control: no-cache');
        header('ETag: ' . $etag);
        if (trim((string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? '')) === $etag) {
            http_response_code(304);
            exit;
        }
        echo $body;
        exit;
    }

    private function buildVersion(): ?string
    {
        $manifest = @file_get_contents($this->config->rootDir . '/build/manifest.json');
        $data = $manifest === false ? null : json_decode($manifest, true);
        $version = is_array($data) ? ($data['version'] ?? null) : null;

        return is_string($version) && preg_match('/^[a-f0-9]{8,64}$/', $version) === 1 ? $version : null;
    }

    // ── Schnittstelle ────────────────────────────────────────────────────────

    private function api(string $method, string $path): never
    {
        $id = self::ID_PATTERN;
        if ($path === '/api/shares') {
            $this->requirePost($method);
            $this->createShare();
        }
        if (preg_match("#^/api/shares/($id)/(status|open|delete)\\z#", $path, $m) === 1 && self::isShareId($m[1])) {
            $this->requirePost($method);
            match ($m[2]) {
                'status' => $this->status($m[1]),
                'open' => $this->open($m[1]),
                'delete' => $this->delete($m[1]),
            };
        }
        // Schnittstellen der Module aus modules/ liegen unter /api/<id>/.
        $module = $this->modules->findApi($path);
        if ($module !== null) {
            ($module['api'])($method, $path, $this->config, fn (int $status, array $data) => $this->json($status, $data));
        }
        $this->json(404, ['error' => 'not_found']);
    }

    private function requirePost(string $method): void
    {
        if ($method !== 'POST') {
            header('Allow: POST');
            $this->json(405, ['error' => 'method_not_allowed']);
        }
    }

    private function createShare(): never
    {
        $header = static fn (string $name): string => (string) ($_SERVER['HTTP_X_HMF_' . $name] ?? '');

        if ($header('PROTOCOL') !== (string) Config::PROTOCOL_VERSION) {
            $this->json(400, ['error' => 'unsupported_protocol']);
        }
        $id = $header('SHARE_ID');
        $accessVerifier = self::decodeSecret($header('ACCESS_VERIFIER'));
        $deleteVerifier = self::decodeSecret($header('DELETE_VERIFIER'));
        $expiresIn = $header('EXPIRES_IN');
        $maxOpens = $header('MAX_OPENS');
        $readerDelete = $header('READER_DELETE');
        if (
            !self::isShareId($id)
            || $accessVerifier === null
            || $deleteVerifier === null
            || hash_equals($accessVerifier, $deleteVerifier)
            || !ctype_digit($expiresIn)
            || !isset(Config::EXPIRY_OPTIONS[(int) $expiresIn])
            || !ctype_digit($maxOpens)
            || strlen($maxOpens) > 3
            || (int) $maxOpens > Config::MAX_OPENS_LIMIT
            || ($readerDelete !== '0' && $readerDelete !== '1')
        ) {
            $this->json(400, ['error' => 'invalid_request']);
        }

        // Größe zweimal begrenzen: angekündigte Länge und tatsächlich gelesene Bytes.
        $max = $this->config->maxEnvelopeBytes();
        $declared = $_SERVER['CONTENT_LENGTH'] ?? null;
        if ($declared !== null && $declared !== '' && (!ctype_digit((string) $declared) || (int) $declared > $max)) {
            $this->json(413, ['error' => 'too_large']);
        }

        $tempPath = $this->store->newTempPath();
        $in = fopen('php://input', 'rb');
        $out = fopen($tempPath, 'xb');
        if ($in === false || $out === false) {
            throw new \RuntimeException('Upload kann nicht geschrieben werden.');
        }
        $size = 0;
        $firstByte = null;
        try {
            while (!feof($in)) {
                $chunk = fread($in, 65536);
                if ($chunk === false) {
                    throw new \RuntimeException('Upload kann nicht gelesen werden.');
                }
                if ($chunk === '') {
                    continue;
                }
                $firstByte ??= $chunk[0];
                $size += strlen($chunk);
                if ($size > $max) {
                    $this->discard($out, $tempPath);
                    $this->json(413, ['error' => 'too_large']);
                }
                if (fwrite($out, $chunk) !== strlen($chunk)) {
                    throw new \RuntimeException('Upload kann nicht geschrieben werden.');
                }
            }
            fclose($out);
            $out = null;

            $complete = $declared === null || $declared === '' || (int) $declared === $size;
            if (!$complete || $size < Config::MIN_ENVELOPE_BYTES || $firstByte !== chr(Config::PROTOCOL_VERSION)) {
                @unlink($tempPath);
                $this->json(400, ['error' => 'invalid_request']);
            }

            $now = time();
            $expiresAt = $now + (int) $expiresIn;
            $result = $this->store->create(
                $id,
                Config::PROTOCOL_VERSION,
                bin2hex($accessVerifier),
                bin2hex($deleteVerifier),
                $size,
                (int) $maxOpens,
                $readerDelete === '1',
                $expiresAt,
                $tempPath,
                $this->config->maxTotalBytes,
            );
        } catch (\Throwable $e) {
            $this->discard($out, $tempPath);
            throw $e;
        }
        if ($result !== 'ok') {
            @unlink($tempPath);
            $this->json($result === 'conflict' ? 409 : 507, ['error' => $result === 'conflict' ? 'conflict' : 'storage_full']);
        }

        if ($this->config->cleanupProbability > 0 && random_int(0, 999999) < $this->config->cleanupProbability * 1000000) {
            $this->store->cleanup($now, $this->config->tombstoneTtl);
        }
        $this->json(201, ['id' => $id, 'expiresAt' => $expiresAt]);
    }

    /** @param resource|null $handle */
    private function discard($handle, string $path): void
    {
        if (is_resource($handle)) {
            fclose($handle);
        }
        @unlink($path);
    }

    private function status(string $id): never
    {
        $row = $this->authorise($id, ['accessToken', 'deleteToken']);
        $this->json(200, [
            'state' => Store::ACTIVE,
            'expiresAt' => (int) $row['expires_at'],
            'size' => (int) $row['size'],
            'maxOpens' => (int) $row['max_opens'],
            'opensLeft' => (int) $row['max_opens'] > 0 ? (int) $row['max_opens'] - (int) $row['opens'] : null,
            'readerCanDelete' => (bool) $row['reader_delete'],
        ]);
    }

    private function open(string $id): never
    {
        $row = $this->authorise($id, ['accessToken']);
        // Erst die Datei öffnen, dann zählen: Wer einen Abruf gutgeschrieben bekommt, hält den Inhalt schon in der
        // Hand, auch wenn ein gleichzeitiger letzter Abruf die Datei gleich darauf entfernt.
        $handle = @fopen($this->store->blobPath($id), 'rb');
        if ($handle === false) {
            // Zwischenzeitlich gelöscht, verbraucht oder abgelaufen.
            $this->goneNow($id);
        }
        $remaining = null;
        if ((int) $row['max_opens'] > 0) {
            // Begrenzte Öffnungen: Nur Anfragen, deren Zählung greift, bekommen den Inhalt.
            $remaining = $this->store->countOpen($id, time());
            if ($remaining === null) {
                fclose($handle);
                $this->goneNow($id);
            }
            if ($remaining === 0) {
                // Letzter Abruf: Der geöffnete Dateizeiger bleibt lesbar, auf dem Server ist das Chiffrat schon entfernt.
                $this->store->removeBlob($id);
            }
        }
        $size = (int) (fstat($handle)['size'] ?? 0);

        ignore_user_abort(true);
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        http_response_code(200);
        $this->commonHeaders();
        header('Content-Type: application/octet-stream');
        header('Content-Length: ' . $size);
        header('X-Hmf-Opens-Left: ' . ($remaining ?? 'unlimited'));
        fpassthru($handle);
        fclose($handle);
        exit;
    }

    private function delete(string $id): never
    {
        // Der Abrufnachweis löscht nur, wenn der Absender das beim Anlegen erlaubt hat.
        $this->authorise($id, ['deleteToken', 'accessToken'], readerMayNeedPermission: true);
        if (!$this->store->end($id, Store::DELETED, time())) {
            $this->goneNow($id);
        }
        $this->store->removeBlob($id);
        $this->json(200, ['state' => Store::DELETED]);
    }

    /**
     * Prüft den Nachweis und gibt die aktive Freigabe zurück.
     * Unbekannte ID und falscher Nachweis führen zur selben Antwort und ändern nichts.
     *
     * @param list<string> $allowed erlaubte Nachweise: accessToken, deleteToken
     * @return array<string, mixed>
     */
    private function authorise(string $id, array $allowed, bool $readerMayNeedPermission = false): array
    {
        $body = $this->jsonBody();
        $given = array_values(array_intersect($allowed, array_keys($body)));
        if (count($body) !== 1 || count($given) !== 1 || !is_string($body[$given[0]])) {
            $this->json(400, ['error' => 'invalid_request']);
        }
        $token = self::decodeSecret($body[$given[0]]);
        $row = $this->store->find($id);

        $column = $given[0] === 'accessToken' ? 'access_hash' : 'delete_hash';
        $expected = $row[$column] ?? str_repeat('0', 64);
        $valid = hash_equals($expected, hash('sha256', $token ?? ''));
        if ($readerMayNeedPermission && $given[0] === 'accessToken' && (int) ($row['reader_delete'] ?? 0) !== 1) {
            $valid = false;
        }
        if ($row === null || $token === null || !$valid) {
            $this->json(404, ['error' => 'not_found']);
        }

        $now = time();
        $state = Store::effectiveState($row, $now);
        if ($state === Store::EXPIRED && $row['state'] === Store::ACTIVE) {
            $this->store->markExpired($id, $now);
        }
        if ($state !== Store::ACTIVE) {
            $this->json(410, ['error' => 'gone', 'reason' => $state]);
        }

        return $row;
    }

    /** Antwort, wenn eine eben noch aktive Freigabe inzwischen beendet wurde. */
    private function goneNow(string $id): never
    {
        $row = $this->store->find($id);
        $state = $row === null ? Store::DELETED : Store::effectiveState($row, time());
        if ($state === Store::ACTIVE) {
            throw new \RuntimeException('Chiffrat einer aktiven Freigabe fehlt.');
        }
        $this->json(410, ['error' => 'gone', 'reason' => $state]);
    }

    /** @return array<string, mixed> */
    private function jsonBody(): array
    {
        $type = strtolower(trim(explode(';', (string) ($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
        $raw = (string) file_get_contents('php://input', false, null, 0, self::MAX_JSON_BYTES + 1);
        $data = $type === 'application/json' && strlen($raw) <= self::MAX_JSON_BYTES ? json_decode($raw, true) : null;
        if (!is_array($data) || array_is_list($data)) {
            $this->json(400, ['error' => 'invalid_request']);
        }

        return $data;
    }

    /** Freigabe-ID: 16 Byte in kanonischem Base64url. Jede ID hat damit genau eine Schreibweise. */
    private static function isShareId(string $value): bool
    {
        if (preg_match('/^' . self::ID_PATTERN . '\z/', $value) !== 1) {
            return false;
        }
        $bytes = base64_decode(strtr($value, '-_', '+/'), true);

        return $bytes !== false && strlen($bytes) === 16 && rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=') === $value;
    }

    /** Dekodiert 32 Byte aus kanonischem Base64url, sonst null. */
    private static function decodeSecret(string $value): ?string
    {
        if (preg_match(self::TOKEN_PATTERN, $value) !== 1) {
            return null;
        }
        $bytes = base64_decode(strtr($value, '-_', '+/'), true);
        if ($bytes === false || strlen($bytes) !== 32) {
            return null;
        }

        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=') === $value ? $bytes : null;
    }

    // ── Antworten ────────────────────────────────────────────────────────────

    private function commonHeaders(): void
    {
        header_remove('X-Powered-By');
        header('Cache-Control: no-store');
        header('Referrer-Policy: no-referrer');
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('X-Robots-Tag: noindex, nofollow');
        header('Cross-Origin-Opener-Policy: same-origin');
        header('Cross-Origin-Resource-Policy: same-origin');
        header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
        if ($this->config->hsts) {
            header('Strict-Transport-Security: max-age=31536000');
        }
    }

    /** @param array<string, mixed> $data */
    private function json(int $status, array $data): never
    {
        http_response_code($status);
        $this->commonHeaders();
        header('Content-Type: application/json; charset=utf-8');
        header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
        echo json_encode($data, JSON_THROW_ON_ERROR);
        exit;
    }
}
