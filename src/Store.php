<?php

declare(strict_types=1);

namespace HmfTools;

use PDO;
use RuntimeException;

/**
 * Speicher für Freigaben: Verwaltungsdaten in SQLite, Chiffrate als Dateien.
 * Gespeichert werden nur Chiffrat, Hashes der Nachweise sowie Angaben zu Ablauf, Zustand und Größe.
 */
final class Store
{
    public const ACTIVE = 'active';
    public const CONSUMED = 'consumed';
    public const DELETED = 'deleted';
    public const EXPIRED = 'expired';
    /** Vom Betreiber gesperrt (bin/revoke.php). */
    public const REVOKED = 'revoked';

    /** Jüngere Dateien fasst die Bereinigung nicht an, sie können zu einem laufenden Upload gehören. */
    private const ORPHAN_GRACE_SECONDS = 3600;

    private ?PDO $pdo = null;

    public function __construct(private readonly string $dataDir)
    {
    }

    private function db(): PDO
    {
        if ($this->pdo !== null) {
            return $this->pdo;
        }
        foreach ([$this->dataDir, $this->dataDir . '/blobs', $this->dataDir . '/tmp'] as $dir) {
            if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
                throw new RuntimeException('Datenverzeichnis kann nicht angelegt werden.');
            }
        }
        $pdo = new PDO('sqlite:' . $this->dataDir . '/shares.sqlite', null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $pdo->exec('PRAGMA busy_timeout = 10000');
        $pdo->exec('PRAGMA journal_mode = WAL');
        $pdo->exec('PRAGMA synchronous = NORMAL');
        $pdo->exec("CREATE TABLE IF NOT EXISTS shares (
            id TEXT PRIMARY KEY,
            protocol INTEGER NOT NULL,
            access_hash TEXT NOT NULL,
            delete_hash TEXT NOT NULL,
            size INTEGER NOT NULL,
            max_opens INTEGER NOT NULL,
            opens INTEGER NOT NULL DEFAULT 0,
            reader_delete INTEGER NOT NULL,
            expires_at INTEGER NOT NULL,
            state TEXT NOT NULL CHECK (state IN ('active', 'consumed', 'deleted', 'expired', 'revoked')),
            ended_at INTEGER
        ) WITHOUT ROWID");
        $pdo->exec('CREATE INDEX IF NOT EXISTS shares_state_expires ON shares (state, expires_at)');
        $pdo->exec('CREATE INDEX IF NOT EXISTS shares_state_size ON shares (state, size)');
        // Dauerhafte Liste verbrauchter IDs (nur als Hash). Ohne sie könnte, wer den Leselink kennt,
        // nach dem Entfernen des Vermerks unter derselben ID neuen Inhalt ablegen.
        $pdo->exec('CREATE TABLE IF NOT EXISTS retired_ids (id_hash TEXT PRIMARY KEY) WITHOUT ROWID');

        // Zweite Sicherung, falls das Datenverzeichnis doch einmal unter einem Webroot liegt.
        $guard = $this->dataDir . '/.htaccess';
        if (!is_file($guard)) {
            @file_put_contents($guard, "Require all denied\n");
        }

        return $this->pdo = $pdo;
    }

    /**
     * Führt eine Anweisung aus und bindet Ganzzahlen als Ganzzahlen. Als Text gebundene Zahlen
     * würde SQLite in Vergleichen mit berechneten Werten falsch einordnen.
     *
     * @param list<int|string|null> $params
     */
    private function run(string $sql, array $params = []): \PDOStatement
    {
        $stmt = $this->db()->prepare($sql);
        foreach ($params as $index => $value) {
            $type = match (true) {
                is_int($value) => PDO::PARAM_INT,
                $value === null => PDO::PARAM_NULL,
                default => PDO::PARAM_STR,
            };
            $stmt->bindValue($index + 1, $value, $type);
        }
        $stmt->execute();

        return $stmt;
    }

    /**
     * Dateiname des Chiffrats: die 16 Byte der ID hexadezimal. Die ID selbst taugt nicht als Dateiname,
     * weil Base64url Groß- und Kleinschreibung unterscheidet, viele Dateisysteme (macOS, Windows) aber nicht.
     * Erwartet eine kanonische ID, siehe App::isShareId().
     */
    public function blobPath(string $id): string
    {
        return $this->dataDir . '/blobs/' . self::blobName($id) . '.bin';
    }

    private static function blobName(string $id): string
    {
        $bytes = base64_decode(strtr($id, '-_', '+/'), true);
        if ($bytes === false || strlen($bytes) !== 16) {
            throw new RuntimeException('Ungültige Freigabe-ID.');
        }

        return bin2hex($bytes);
    }

    public function newTempPath(): string
    {
        $this->db();

        return $this->dataDir . '/tmp/' . bin2hex(random_bytes(16)) . '.part';
    }

    /**
     * Legt eine Freigabe an und übernimmt die fertig geschriebene Upload-Datei.
     *
     * @return 'ok'|'conflict'|'full'
     */
    public function create(
        string $id,
        int $protocol,
        string $accessHash,
        string $deleteHash,
        int $size,
        int $maxOpens,
        bool $readerDelete,
        int $expiresAt,
        string $tempPath,
        int $maxTotalBytes,
    ): string {
        $db = $this->db();
        $db->exec('BEGIN IMMEDIATE');
        try {
            $taken = $this->run('SELECT 1 FROM shares WHERE id = ?', [$id])->fetchColumn() !== false
                || $this->run('SELECT 1 FROM retired_ids WHERE id_hash = ?', [hash('sha256', $id)])->fetchColumn() !== false
                || file_exists($this->blobPath($id));
            if ($taken) {
                $db->exec('ROLLBACK');

                return 'conflict';
            }
            $used = (int) $db->query("SELECT COALESCE(SUM(size), 0) FROM shares WHERE state = 'active'")->fetchColumn();
            if ($used + $size > $maxTotalBytes) {
                $db->exec('ROLLBACK');

                return 'full';
            }
            $this->run(
                'INSERT INTO shares (id, protocol, access_hash, delete_hash, size, max_opens, reader_delete, expires_at, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [$id, $protocol, $accessHash, $deleteHash, $size, $maxOpens, $readerDelete ? 1 : 0, $expiresAt, self::ACTIVE],
            );
            if (!@rename($tempPath, $this->blobPath($id))) {
                throw new RuntimeException('Chiffrat kann nicht abgelegt werden.');
            }
            $db->exec('COMMIT');
        } catch (\Throwable $e) {
            if ($db->inTransaction()) {
                $db->exec('ROLLBACK');
            }
            throw $e;
        }

        return 'ok';
    }

    /** @return array<string, mixed>|null */
    public function find(string $id): ?array
    {
        $row = $this->run('SELECT * FROM shares WHERE id = ?', [$id])->fetch();

        return $row === false ? null : $row;
    }

    /** Zustand unter Berücksichtigung der Ablaufzeit: eine abgelaufene Freigabe gilt sofort als beendet. */
    public static function effectiveState(array $row, int $now): string
    {
        return $row['state'] === self::ACTIVE && (int) $row['expires_at'] <= $now ? self::EXPIRED : $row['state'];
    }

    /**
     * Beendet eine aktive Freigabe atomar. Genau ein Aufrufer bekommt true,
     * auch wenn mehrere Anfragen gleichzeitig eintreffen.
     */
    public function end(string $id, string $newState, int $now): bool
    {
        return $this->run(
            "UPDATE shares SET state = ?, ended_at = ? WHERE id = ? AND state = 'active' AND expires_at > ?",
            [$newState, $now, $id, $now],
        )->rowCount() === 1;
    }

    /**
     * Zählt einen Abruf einer Freigabe mit begrenzter Zahl von Öffnungen, atomar in einer Anweisung.
     * Gibt die Zahl der danach verbleibenden Öffnungen zurück oder null, wenn kein Abruf mehr frei war.
     * Mit dem letzten Abruf endet die Freigabe (Zustand consumed).
     */
    public function countOpen(string $id, int $now): ?int
    {
        $row = $this->run(
            "UPDATE shares
                SET opens = opens + 1,
                    state = CASE WHEN opens + 1 >= max_opens THEN 'consumed' ELSE state END,
                    ended_at = CASE WHEN opens + 1 >= max_opens THEN ? ELSE ended_at END
              WHERE id = ? AND state = 'active' AND expires_at > ? AND max_opens > 0 AND opens < max_opens
          RETURNING max_opens - opens AS remaining",
            [$now, $id, $now],
        )->fetch();

        return $row === false ? null : (int) $row['remaining'];
    }

    /** Hält eine erreichte Ablaufzeit fest und entfernt das Chiffrat. */
    public function markExpired(string $id, int $now): void
    {
        $this->run(
            "UPDATE shares SET state = 'expired', ended_at = expires_at WHERE id = ? AND state = 'active' AND expires_at <= ?",
            [$id, $now],
        );
        $this->removeBlob($id);
    }

    public function removeBlob(string $id): void
    {
        $path = $this->blobPath($id);
        if (is_file($path)) {
            @unlink($path);
        }
    }

    /**
     * Wiederholbare Bereinigung. Gibt zurück, was sie getan hat.
     *
     * @return array{expired: int, blobs: int, orphans: int, uploads: int, tombstones: int}
     */
    public function cleanup(int $now, int $tombstoneTtl): array
    {
        $db = $this->db();
        $result = ['expired' => 0, 'blobs' => 0, 'orphans' => 0, 'uploads' => 0, 'tombstones' => 0];

        $result['expired'] = $this->run(
            "UPDATE shares SET state = 'expired', ended_at = expires_at WHERE state = 'active' AND expires_at <= ?",
            [$now],
        )->rowCount();

        // Chiffrate beendeter Freigaben, die noch auf der Platte liegen.
        foreach ($db->query("SELECT id FROM shares WHERE state != 'active'")->fetchAll(PDO::FETCH_COLUMN) as $id) {
            $path = $this->blobPath($id);
            if (is_file($path) && @unlink($path)) {
                $result['blobs']++;
            }
        }

        // Dateien ohne aktive Freigabe.
        $activeNames = [];
        foreach ($db->query("SELECT id FROM shares WHERE state = 'active'")->fetchAll(PDO::FETCH_COLUMN) as $id) {
            $activeNames[self::blobName($id)] = true;
        }
        foreach (glob($this->dataDir . '/blobs/*') ?: [] as $path) {
            $known = isset($activeNames[basename($path, '.bin')]);
            if (!$known && is_file($path) && (int) filemtime($path) < $now - self::ORPHAN_GRACE_SECONDS && @unlink($path)) {
                $result['orphans']++;
            }
        }

        // Abgebrochene Uploads.
        foreach (glob($this->dataDir . '/tmp/*') ?: [] as $path) {
            if (is_file($path) && (int) filemtime($path) < $now - self::ORPHAN_GRACE_SECONDS && @unlink($path)) {
                $result['uploads']++;
            }
        }

        // Alte Vermerke entfernen; ihre IDs bleiben als Hash gesperrt.
        $db->exec('BEGIN IMMEDIATE');
        try {
            $old = $this->run(
                "SELECT id FROM shares WHERE state != 'active' AND COALESCE(ended_at, expires_at) + ? <= ?",
                [$tombstoneTtl, $now],
            )->fetchAll(PDO::FETCH_COLUMN);
            foreach ($old as $id) {
                $this->run('INSERT OR IGNORE INTO retired_ids (id_hash) VALUES (?)', [hash('sha256', $id)]);
                $this->run('DELETE FROM shares WHERE id = ?', [$id]);
            }
            $db->exec('COMMIT');
        } catch (\Throwable $e) {
            if ($db->inTransaction()) {
                $db->exec('ROLLBACK');
            }
            throw $e;
        }
        $result['tombstones'] = count($old);

        return $result;
    }
}
