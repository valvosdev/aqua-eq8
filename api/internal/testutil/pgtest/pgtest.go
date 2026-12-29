// Package pgtest gives a test its own empty PostgreSQL database.
package pgtest

import (
	"context"
	"crypto/rand"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

// New creates a database, drops it when the test ends, and returns its connection string. It skips the test when
// AQUA_TEST_DATABASE_URL isn't set, and fails it in CI.
func New(t *testing.T) string {
	t.Helper()
	base := os.Getenv("AQUA_TEST_DATABASE_URL")
	if base == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("AQUA_TEST_DATABASE_URL is not set")
		}
		t.Skip("AQUA_TEST_DATABASE_URL is not set; use `make test`")
	}
	u, err := url.Parse(base)
	if err != nil {
		t.Fatal("AQUA_TEST_DATABASE_URL is not a valid URL")
	}
	name := "test_" + strings.ToLower(rand.Text())
	exec(t, base, "CREATE DATABASE "+name)
	t.Cleanup(func() { exec(t, base, "DROP DATABASE "+name+" WITH (FORCE)") })
	u.Path = "/" + name
	return u.String()
}

func exec(t *testing.T, dsn, sql string) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("test database: %v", err)
	}
	defer func() { _ = conn.Close(ctx) }()
	if _, err := conn.Exec(ctx, sql); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
}
