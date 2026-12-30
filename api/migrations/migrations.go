// Package migrations holds the numbered SQL files and applies them.
package migrations

import (
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

//go:embed sql
var embedded embed.FS

// Files returns the migrations built into the program.
func Files() fs.FS {
	sub, err := fs.Sub(embedded, "sql")
	if err != nil {
		panic(err) // the directory is embedded above
	}
	return sub
}

// lockID is the PostgreSQL advisory lock that keeps two runs apart. Any fixed number does.
const lockID = 4_817_020_801

type file struct {
	version  int
	name     string
	sql      string
	checksum string
}

var (
	fileName = regexp.MustCompile(`^(\d{4})_[a-z0-9_]+\.sql$`)
	// A file that ends the transaction itself could be half applied.
	transactionControl = regexp.MustCompile(`(?im)^\s*(begin|commit|rollback|start\s+transaction)(\s+(transaction|work))?\s*;`)
)

// load reads and checks all files, in order.
func load(source fs.FS) ([]file, error) {
	entries, err := fs.ReadDir(source, ".")
	if err != nil {
		return nil, err
	}
	var files []file
	for _, e := range entries {
		if path.Ext(e.Name()) != ".sql" {
			continue
		}
		m := fileName.FindStringSubmatch(e.Name())
		if m == nil {
			return nil, fmt.Errorf("%s: name it like 0001_short_name.sql", e.Name())
		}
		raw, err := fs.ReadFile(source, e.Name())
		if err != nil {
			return nil, err
		}
		if transactionControl.Match(raw) {
			return nil, fmt.Errorf("%s: remove BEGIN, COMMIT and ROLLBACK; each file already runs in a transaction", e.Name())
		}
		version, _ := strconv.Atoi(m[1])
		sum := sha256.Sum256(raw)
		files = append(files, file{version, e.Name(), string(raw), hex.EncodeToString(sum[:])})
	}
	slices.SortFunc(files, func(a, b file) int { return a.version - b.version })
	for i := 1; i < len(files); i++ {
		if files[i].version == files[i-1].version {
			return nil, fmt.Errorf("%s and %s have the same number", files[i-1].name, files[i].name)
		}
	}
	return files, nil
}

// Up applies the files that haven't run yet and returns their names. When one fails, it has no effect, the ones before it
// stay, and the ones after it don't run.
func Up(ctx context.Context, dsn string, source fs.FS) (applied []string, err error) {
	files, err := load(source)
	if err != nil {
		return nil, err
	}
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		return nil, fmt.Errorf("connect: %w", err)
	}
	// Closing the connection also releases the lock.
	defer func() { err = errors.Join(err, conn.Close(context.WithoutCancel(ctx))) }()

	if _, err := conn.Exec(ctx, "SELECT pg_advisory_lock($1)", int64(lockID)); err != nil {
		return nil, fmt.Errorf("lock: %w", err)
	}
	if _, err := conn.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
		version    integer PRIMARY KEY,
		name       text NOT NULL,
		checksum   text NOT NULL,
		applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
		return nil, fmt.Errorf("create schema_migrations: %w", err)
	}
	done, err := appliedChecksums(ctx, conn)
	if err != nil {
		return nil, err
	}
	// The database may know newer versions than this program, after a rollback. That is fine.
	latest := 0
	for v := range done {
		latest = max(latest, v)
	}

	for _, f := range files {
		if sum, ok := done[f.version]; ok {
			if sum != f.checksum {
				return applied, fmt.Errorf("%s was changed after it ran; add a new file instead", f.name)
			}
			continue
		}
		if f.version < latest {
			return applied, fmt.Errorf("%s has a lower number than one that already ran (%04d); renumber it", f.name, latest)
		}
		if err := apply(ctx, conn, f); err != nil {
			return applied, fmt.Errorf("%s: %w", f.name, err)
		}
		applied = append(applied, f.name)
	}
	return applied, nil
}

func appliedChecksums(ctx context.Context, conn *pgx.Conn) (map[int]string, error) {
	rows, err := conn.Query(ctx, "SELECT version, checksum FROM schema_migrations")
	if err != nil {
		return nil, fmt.Errorf("read schema_migrations: %w", err)
	}
	done := map[int]string{}
	var (
		version  int
		checksum string
	)
	_, err = pgx.ForEachRow(rows, []any{&version, &checksum}, func() error {
		done[version] = strings.TrimSpace(checksum)
		return nil
	})
	return done, err
}

func apply(ctx context.Context, conn *pgx.Conn, f file) error {
	return pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		// The simple protocol runs a file with several statements.
		if _, err := conn.PgConn().Exec(ctx, f.sql).ReadAll(); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, "INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)", f.version, f.name, f.checksum)
		return err
	})
}
