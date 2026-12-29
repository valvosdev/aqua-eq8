package migrations

import (
	"context"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/fstest"

	"github.com/jackc/pgx/v5"
	"github.com/valvosdev/aqua-eq8/api/internal/testutil/pgtest"
)

func source(files map[string]string) fstest.MapFS {
	out := fstest.MapFS{"README.md": {Data: []byte("not a migration")}}
	for name, sql := range files {
		out[name] = &fstest.MapFile{Data: []byte(sql)}
	}
	return out
}

func query[T any](t *testing.T, dsn, sql string) T {
	t.Helper()
	conn, err := pgx.Connect(t.Context(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close(context.Background()) }()
	var v T
	if err := conn.QueryRow(t.Context(), sql).Scan(&v); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	return v
}

func TestEmbeddedFilesAreValid(t *testing.T) {
	if _, err := load(Files()); err != nil {
		t.Fatal(err)
	}
}

func TestUpAppliesInOrderOnce(t *testing.T) {
	t.Parallel()
	dsn := pgtest.New(t)
	src := source(map[string]string{
		"0002_fill.sql":  "INSERT INTO a VALUES (1); INSERT INTO a VALUES (2);",
		"0001_table.sql": "CREATE TABLE a (n int); -- a comment; with a semicolon",
		"0010_more.sql":  "INSERT INTO a VALUES (3);",
	})
	applied, err := Up(t.Context(), dsn, src)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"0001_table.sql", "0002_fill.sql", "0010_more.sql"}; !slices.Equal(applied, want) {
		t.Fatalf("applied %v, want %v", applied, want)
	}
	if applied, err = Up(t.Context(), dsn, src); err != nil || len(applied) != 0 {
		t.Fatalf("second run applied %v, err %v", applied, err)
	}
	if n := query[int](t, dsn, "SELECT count(*) FROM a"); n != 3 {
		t.Fatalf("%d rows, want 3", n)
	}
	if n := query[int](t, dsn, "SELECT count(*) FROM schema_migrations"); n != 3 {
		t.Fatalf("%d recorded, want 3", n)
	}
}

func TestFailedFileHasNoEffect(t *testing.T) {
	t.Parallel()
	dsn := pgtest.New(t)
	files := map[string]string{
		"0001_good.sql":  "CREATE TABLE good (n int);",
		"0002_bad.sql":   "CREATE TABLE half (n int); SELECT no_such_function();",
		"0003_later.sql": "CREATE TABLE later (n int);",
	}
	applied, err := Up(t.Context(), dsn, source(files))
	if err == nil || !strings.Contains(err.Error(), "0002_bad.sql") {
		t.Fatalf("err = %v, want one naming the file", err)
	}
	if !slices.Equal(applied, []string{"0001_good.sql"}) {
		t.Fatalf("applied %v", applied)
	}
	for table, want := range map[string]bool{"good": true, "half": false, "later": false} {
		if got := query[bool](t, dsn, "SELECT to_regclass('"+table+"') IS NOT NULL"); got != want {
			t.Errorf("table %s exists: %v, want %v", table, got, want)
		}
	}
	// Once corrected, it continues where it stopped.
	files["0002_bad.sql"] = "CREATE TABLE half (n int);"
	if applied, err = Up(t.Context(), dsn, source(files)); err != nil || len(applied) != 2 {
		t.Fatalf("after the fix applied %v, err %v", applied, err)
	}
}

func TestParallelRunsDoNotCollide(t *testing.T) {
	t.Parallel()
	dsn := pgtest.New(t)
	src := source(map[string]string{"0001_slow.sql": "SELECT pg_sleep(0.3); CREATE TABLE once (n int);"})
	counts, errs := make([]int, 4), make([]error, 4)
	var wg sync.WaitGroup
	for i := range counts {
		wg.Go(func() {
			applied, err := Up(t.Context(), dsn, src)
			counts[i], errs[i] = len(applied), err
		})
	}
	wg.Wait()
	total := 0
	for i := range counts {
		if errs[i] != nil {
			t.Error(errs[i])
		}
		total += counts[i]
	}
	if total != 1 {
		t.Fatalf("applied %d times, want once", total)
	}
}

func TestHistoryIsProtected(t *testing.T) {
	t.Parallel()
	dsn := pgtest.New(t)
	if _, err := Up(t.Context(), dsn, source(map[string]string{"0001_a.sql": "SELECT 1;", "0003_c.sql": "SELECT 3;"})); err != nil {
		t.Fatal(err)
	}
	for name, tc := range map[string]struct {
		files map[string]string
		want  string
	}{
		"changed file":        {map[string]string{"0001_a.sql": "SELECT 9;", "0003_c.sql": "SELECT 3;"}, "changed after it ran"},
		"late lower number":   {map[string]string{"0001_a.sql": "SELECT 1;", "0002_b.sql": "SELECT 2;", "0003_c.sql": "SELECT 3;"}, "renumber"},
		"older program is ok": {map[string]string{"0001_a.sql": "SELECT 1;"}, ""},
	} {
		_, err := Up(t.Context(), dsn, source(tc.files))
		if tc.want == "" && err != nil || tc.want != "" && (err == nil || !strings.Contains(err.Error(), tc.want)) {
			t.Errorf("%s: err = %v, want %q", name, err, tc.want)
		}
	}
}

func TestLoadRefuses(t *testing.T) {
	for name, files := range map[string]map[string]string{
		"bad name":            {"1_a.sql": "SELECT 1;"},
		"same number":         {"0001_a.sql": "SELECT 1;", "0001_b.sql": "SELECT 1;"},
		"transaction control": {"0001_a.sql": "CREATE TABLE a (n int);\nCOMMIT;\nSELECT 1;"},
	} {
		if _, err := load(source(files)); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	function := "CREATE FUNCTION f() RETURNS int LANGUAGE plpgsql AS $$\nBEGIN\n  RETURN 1;\nEND;\n$$;"
	if _, err := load(source(map[string]string{"0001_f.sql": function})); err != nil {
		t.Errorf("a function body was refused: %v", err)
	}
}
