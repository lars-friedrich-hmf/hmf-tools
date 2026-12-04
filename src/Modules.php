<?php

declare(strict_types=1);

namespace HmfTools;

/**
 * Werkzeuge der Seite als Module. Eingebaut sind „Teilen“ und der Passwort-Generator (src/builtin-modules.php).
 * Weitere Module liegen je in einem eigenen Ordner unter modules/<id>/ und werden von selbst gefunden:
 *
 *   modules/<id>/module.php     Beschreibung (siehe README, Abschnitt „Module“)
 *   modules/<id>/views/         Seiten
 *   modules/<id>/assets/        Skripte, Stile, Bilder (der Build legt sie unter assets/<version>/modules/<id>/ ab)
 *   modules/<id>/tests/         Tests
 *
 * Ein Modul darf nur Adressen unter /<id> belegen, seine Schnittstelle liegt unter /api/<id>/.
 * So kann kein Modul die eingebauten Seiten überdecken.
 */
final class Modules
{
    public const HOW_SUFFIX = '/so-funktionierts';

    /** @var list<array<string, mixed>> */
    private array $modules = [];

    public function __construct(string $rootDir, ?string $modulesDir = null)
    {
        foreach (require __DIR__ . '/builtin-modules.php' as $definition) {
            $this->modules[] = self::normalise($definition, __DIR__ . '/views', '', true);
        }
        $dir = $modulesDir ?? $rootDir . '/modules';
        $files = is_dir($dir) ? (glob($dir . '/*/module.php') ?: []) : [];
        sort($files);
        foreach ($files as $file) {
            $id = basename(dirname($file));
            try {
                $definition = require $file;
                if (!is_array($definition) || ($definition['id'] ?? null) !== $id) {
                    throw new \RuntimeException('id passt nicht zum Ordner');
                }
                foreach ($this->modules as $known) {
                    if ($known['id'] === $id) {
                        throw new \RuntimeException('id ist vergeben');
                    }
                }
                $this->modules[] = self::normalise($definition, dirname($file) . '/views', '/modules/' . $id, false);
            } catch (\Throwable $error) {
                // Ein fehlerhaftes Modul darf die übrige Seite nicht stören.
                error_log(sprintf('hmf-tools: Modul %s übersprungen (%s)', preg_replace('/[^a-z0-9-]/', '', $id), $error->getMessage()));
            }
        }
    }

    /** @return list<array<string, mixed>> */
    public function all(): array
    {
        return $this->modules;
    }

    /**
     * Sucht die Seite zu einer Adresse.
     * @return array{module: array<string, mixed>, page: array<string, mixed>}|null
     */
    public function findPage(string $path): ?array
    {
        foreach ($this->modules as $module) {
            if (isset($module['pages'][$path])) {
                return ['module' => $module, 'page' => $module['pages'][$path]];
            }
            foreach ($module['patterns'] as [$pattern, $page]) {
                if (preg_match($pattern, $path) === 1) {
                    return ['module' => $module, 'page' => $page];
                }
            }
        }

        return null;
    }

    /**
     * Modul, dessen Schnittstelle unter /api/<id>/ liegt (nur Module aus modules/).
     * @return array<string, mixed>|null
     */
    public function findApi(string $path): ?array
    {
        foreach ($this->modules as $module) {
            if ($module['api'] !== null && str_starts_with($path, '/api/' . $module['id'] . '/')) {
                return $module;
            }
        }

        return null;
    }

    /**
     * @param array<string, mixed> $definition
     * @return array<string, mixed>
     */
    private static function normalise(array $definition, string $viewDir, string $assetPrefix, bool $builtIn): array
    {
        $id = (string) ($definition['id'] ?? '');
        if (preg_match('/^[a-z][a-z0-9-]{0,31}\z/', $id) !== 1) {
            throw new \RuntimeException('ungültige id');
        }
        // Die Schnittstelle der eingebauten Freigaben liegt unter /api/shares und bleibt Modulen verschlossen.
        if (!$builtIn && $id === 'shares') {
            throw new \RuntimeException('id ist reserviert');
        }
        $path = $builtIn ? (string) ($definition['path'] ?? '/' . $id) : '/' . $id;
        $page = static function (mixed $raw) use ($viewDir, $assetPrefix): array {
            if (!is_array($raw) || preg_match('/^[a-z][a-z0-9-]*\z/', (string) ($raw['view'] ?? '')) !== 1) {
                throw new \RuntimeException('ungültige Seite');
            }
            $script = $raw['script'] ?? null;
            if ($script !== null && preg_match('/^[a-z][a-z0-9-]*\z/', (string) $script) !== 1) {
                throw new \RuntimeException('ungültiges Skript');
            }

            return [
                'view' => $raw['view'],
                'file' => $viewDir . '/' . $raw['view'] . '.php',
                'title' => (string) ($raw['title'] ?? ''),
                'description' => isset($raw['description']) ? (string) $raw['description'] : null,
                'script' => $script === null ? null : $assetPrefix . '/js/' . $script . '.js',
                'wide' => (bool) ($raw['wide'] ?? false),
                'index' => (bool) ($raw['index'] ?? false),
            ];
        };

        $pages = [];
        foreach ((array) ($definition['pages'] ?? []) as $pagePath => $raw) {
            $pagePath = (string) $pagePath;
            // Module aus modules/ bleiben unter ihrer eigenen Adresse.
            if (!$builtIn && $pagePath !== '/' . $id && !str_starts_with($pagePath, '/' . $id . '/')) {
                throw new \RuntimeException('Seite außerhalb von /' . $id);
            }
            if (preg_match('#^/[a-z0-9/_-]*\z#', $pagePath) !== 1) {
                throw new \RuntimeException('ungültige Adresse');
            }
            $pages[$pagePath] = $page($raw);
        }
        $patterns = [];
        if ($builtIn) {
            foreach ((array) ($definition['patterns'] ?? []) as $pattern => $raw) {
                $patterns[] = [(string) $pattern, $page($raw)];
            }
        }
        $styles = [];
        foreach ((array) ($definition['styles'] ?? []) as $style) {
            if (preg_match('/^[a-z][a-z0-9-]*\z/', (string) $style) !== 1) {
                throw new \RuntimeException('ungültiger Stil');
            }
            $styles[] = $assetPrefix . '/css/' . $style . '.css';
        }
        $how = $path === '/' ? self::HOW_SUFFIX : $path . self::HOW_SUFFIX;
        $api = $definition['api'] ?? null;

        return [
            'id' => $id,
            'label' => (string) ($definition['label'] ?? $id),
            'short' => isset($definition['short']) ? (string) $definition['short'] : null,
            'path' => $path,
            'nav' => (bool) ($definition['nav'] ?? true) && isset($pages[$path]),
            // Jedes Werkzeug erklärt sich auf seiner eigenen Seite: <Adresse>/so-funktionierts.
            'how' => isset($pages[$how]) ? $how : null,
            'pages' => $pages,
            'patterns' => $patterns,
            'styles' => $styles,
            'api' => !$builtIn && is_callable($api) ? $api : null,
        ];
    }
}
