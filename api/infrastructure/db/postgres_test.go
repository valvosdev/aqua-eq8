package db

import (
	"bytes"
	"strings"
	"testing"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/internal/testutil/pgtest"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func TestQueriesAreLoggedWithoutTheirText(t *testing.T) {
	var log bytes.Buffer
	db, err := gorm.Open(postgres.Open(pgtest.New(t)), &gorm.Config{Logger: newQueryLogger(logging.New(&log, "info"))})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, _ := db.DB()
	defer sqlDB.Close()

	var row struct{ Email string }
	named := map[string]any{"email": "ana@example.com"}
	db.Table("missing").Where("email = ?", "ana@example.com").Take(&row)
	db.Raw("SELECT * FROM missing WHERE email = @email", named).Scan(&row)
	if log.Len() > 0 {
		t.Errorf("only slow queries are logged here: %s", &log)
	}
	db.Raw("SELECT @email AS email FROM pg_sleep(0.6)", named).Scan(&row)
	if out := log.String(); !strings.Contains(out, "slow database query") || !strings.Contains(out, "duration_ms") || strings.Contains(out, "ana@") {
		t.Errorf("want the slow query without the address: %s", out)
	}
}
