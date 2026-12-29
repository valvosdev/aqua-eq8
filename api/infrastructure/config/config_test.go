package config

import (
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
)

func setRequired(t *testing.T) {
	for _, k := range []string{"AQUA_DB_USERNAME", "AQUA_DB_PASSWORD", "AQUA_DB_NAME", "AQUA_JWT_SECRET"} {
		t.Setenv(k, "x")
	}
}

func TestMissingSettingsAreNamedWithoutValues(t *testing.T) {
	setRequired(t)
	t.Setenv("AQUA_JWT_SECRET", "")
	t.Setenv("AQUA_JWT_TOKEN_EXPIRY", "hunter2")
	_, err := NewConfig()
	if err == nil {
		t.Fatal("accepted")
	}
	for _, want := range []string{"AQUA_JWT_SECRET", "TokenExpiry"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("%q doesn't name %s", err, want)
		}
	}
	if strings.Contains(err.Error(), "hunter2") {
		t.Errorf("%q contains a value", err)
	}
}

func TestDefaultsHoldNoPrivateAddress(t *testing.T) {
	setRequired(t)
	cfg, err := NewConfig()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Db.Host != "localhost" || cfg.Redis.Address != "localhost:6379" || cfg.MQTT.Address != "" {
		t.Errorf("defaults: %q %q %q", cfg.Db.Host, cfg.Redis.Address, cfg.MQTT.Address)
	}
}

func TestDSNSurvivesAnyPassword(t *testing.T) {
	want := `a b'c\d=e`
	got, err := pgx.ParseConfig(Database{Host: "h", Port: "5432", User: "u", Password: want, DbName: "d", SSLMode: "disable"}.DSN())
	if err != nil {
		t.Fatal(err)
	}
	if got.Password != want || got.Host != "h" || got.Database != "d" {
		t.Errorf("read back %q %q %q", got.Password, got.Host, got.Database)
	}
}
