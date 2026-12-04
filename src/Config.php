<?php

declare(strict_types=1);

namespace HmfTools;

/**
 * Einstellungen der Anwendung. Vorgaben stehen hier, Abweichungen in config/config.php
 * (Vorlage: config/config.example.php) oder in der Datei, auf die HMF_TOOLS_CONFIG zeigt.
 */
final class Config
{
    public const PROTOCOL_VERSION = 1;
    /** Reserve für Hülle, Containerkopf und Metadaten (bis 32768 Byte bei mehreren Dateien). */
    public const ENVELOPE_OVERHEAD = 34816;
    public const MIN_ENVELOPE_BYTES = 50;
    public const EXPIRY_OPTIONS = [3600 => '1 Stunde', 86400 => '24 Stunden', 604800 => '7 Tage', 2592000 => '30 Tage'];
    public const DEFAULT_EXPIRY = 604800;
    /** Höchstwert für „Löschen nach x Öffnungen“. 0 bedeutet unbegrenzt. */
    public const MAX_OPENS_LIMIT = 100;

    public readonly string $env;
    public readonly string $dataDir;
    public readonly int $maxShareBytes;
    public readonly int $maxTotalBytes;
    public readonly int $tombstoneTtl;
    public readonly float $cleanupProbability;
    public readonly bool $hsts;
    /** Öffentliche Adresse der Seite ohne Schrägstrich am Ende, z. B. https://example.org. Für Canonical, Sitemap und Vorschau. */
    public readonly ?string $siteUrl;
    /** Ordner mit weiteren Modulen; null bedeutet <Projekt>/modules. */
    public readonly ?string $modulesDir;
    /** @var array{source: ?string, privacy: ?string, imprint: ?string, abuse: ?string} */
    public readonly array $links;

    /** @param array<string, mixed> $values */
    public function __construct(array $values, public readonly string $rootDir)
    {
        $this->env = ($values['env'] ?? 'local') === 'production' ? 'production' : 'local';
        $this->dataDir = rtrim((string) ($values['data_dir'] ?? $rootDir . '/var'), '/');
        $this->maxShareBytes = max(1, (int) ($values['max_share_bytes'] ?? 50 * 1024 * 1024));
        $this->maxTotalBytes = max($this->maxShareBytes, (int) ($values['max_total_bytes'] ?? 5 * 1024 ** 3));
        $this->tombstoneTtl = max(0, (int) ($values['tombstone_ttl'] ?? 7 * 86400));
        $this->cleanupProbability = min(1.0, max(0.0, (float) ($values['cleanup_probability'] ?? 0.02)));
        $this->hsts = (bool) ($values['hsts'] ?? false);
        $siteUrl = rtrim((string) ($values['site_url'] ?? ''), '/');
        $this->siteUrl = preg_match('#^https?://[a-z0-9.-]+(:\d+)?\z#i', $siteUrl) === 1 ? $siteUrl : null;
        $this->modulesDir = isset($values['modules_dir']) ? rtrim((string) $values['modules_dir'], '/') : null;

        $links = is_array($values['links'] ?? null) ? $values['links'] : [];
        // Betreiber ist HM Forge: Rechtstexte und Kontakt liegen auf hmforge.de. Ein Eintrag mit null blendet das Ziel aus.
        $links += [
            'source' => 'https://github.com/lars-friedrich-hmf/hmf-tools',
            'privacy' => 'https://hmforge.de/datenschutzerklaerung/',
            'imprint' => 'https://hmforge.de/impressum/',
            'abuse' => 'https://hmforge.de/erstgespraech/',
        ];
        $this->links = [
            'source' => self::link($links['source']),
            'privacy' => self::link($links['privacy']),
            'imprint' => self::link($links['imprint']),
            'abuse' => self::link($links['abuse']),
        ];
    }

    public static function load(string $rootDir): self
    {
        $path = getenv('HMF_TOOLS_CONFIG') ?: $rootDir . '/config/config.php';
        $values = is_file($path) ? require $path : [];

        return new self(is_array($values) ? $values : [], $rootDir);
    }

    public function maxEnvelopeBytes(): int
    {
        return $this->maxShareBytes + self::ENVELOPE_OVERHEAD;
    }

    /** Nur absolute http(s)-Adressen oder Pfade auf dieser Seite sind als Ziel erlaubt. */
    private static function link(mixed $value): ?string
    {
        if (!is_string($value) || $value === '') {
            return null;
        }

        return preg_match('#^(https?://|/(?![/\\\\]))#i', $value) === 1 ? $value : null;
    }
}
