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
	t.Setenv("AQUA_MAIL_TRANSPORT", "console")
	t.Setenv("AQUA_ENVIRONMENT", "local")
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

func TestSettingsMustFit(t *testing.T) {
	for name, tc := range map[string]struct {
		env  map[string]string
		want string // empty: accepted
	}{
		"console locally":       {nil, ""},
		"console anywhere else": {map[string]string{"AQUA_ENVIRONMENT": "production"}, "console works only"},
		"unknown transport":     {map[string]string{"AQUA_MAIL_TRANSPORT": "pigeon"}, "must be brevo, smtp or console"},
		"brevo without key":     {map[string]string{"AQUA_MAIL_TRANSPORT": "brevo", "AQUA_MAIL_FROM": "a@x.dev"}, "AQUA_BREVO_API_KEY"},
		"smtp without host":     {map[string]string{"AQUA_MAIL_TRANSPORT": "smtp", "AQUA_MAIL_FROM": "a@x.dev"}, "AQUA_SMTP_HOST"},
		"app address":           {map[string]string{"AQUA_PUBLIC_APP_URL": "http://localhost:5173"}, ""},
		"app address, slash":    {map[string]string{"AQUA_PUBLIC_APP_URL": "https://app.x.dev/"}, "AQUA_PUBLIC_APP_URL"},
		"app address, any":      {map[string]string{"AQUA_PUBLIC_APP_URL": "*"}, "AQUA_PUBLIC_APP_URL"},
		"broker without port":   {map[string]string{"AQUA_MQTT_ADDRESS": "broker"}, "AQUA_MQTT_ADDRESS"},
		"device url, no tls":    {map[string]string{"AQUA_DEVICE_MQTT_URL": "mqtt://broker:1883"}, "AQUA_DEVICE_MQTT_URL"},
		"device url, no scheme": {map[string]string{"AQUA_DEVICE_MQTT_URL": "broker:8883"}, "AQUA_DEVICE_MQTT_URL"},
		"broker, half a key":    {map[string]string{"AQUA_MQTT_ADDRESS": "b:8883", "AQUA_MQTT_CERT_FILE": "c"}, "AQUA_MQTT_KEY_FILE"},
		"zero limit":            {map[string]string{"AQUA_AUTH_RATE_LIMIT": "0"}, "AQUA_AUTH_RATE_LIMIT"},
	} {
		t.Run(name, func(t *testing.T) {
			setRequired(t)
			for k, v := range tc.env {
				t.Setenv(k, v)
			}
			_, err := NewConfig()
			if tc.want == "" && err != nil || tc.want != "" && (err == nil || !strings.Contains(err.Error(), tc.want)) {
				t.Errorf("got %v, want %q", err, tc.want)
			}
		})
	}
}
