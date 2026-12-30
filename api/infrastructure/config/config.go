package config

import (
	"errors"
	"fmt"
	"net"
	"net/netip"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/caarlos0/env/v11"
)

type (
	Config struct {
		App     app
		HTTP    http
		Log     log
		JWT     jwt
		Auth    auth
		Mail    mail
		Db      Database
		Redis   redis
		MQTT    mqtt
		Metrics metrics
		Swagger swagger
	}

	app struct {
		Name    string `env:"AQUA_APP_NAME" envDefault:"aqua-eq8-api"`
		Version string `env:"AQUA_APP_VERSION" envDefault:"v1.0.0"`
		// Environment is "local" on a developer's machine. Anything else is treated as a real installation.
		Environment string `env:"AQUA_ENVIRONMENT" envDefault:"production"`
	}

	http struct {
		Port string `env:"AQUA_API_HTTP_PORT" envDefault:":4020"`
		// ShutdownTimeout is how long requests in progress may take to finish when the API stops.
		ShutdownTimeout time.Duration `env:"AQUA_API_SHUTDOWN_TIMEOUT" envDefault:"10s"`
		// TrustedProxies are the networks whose X-Forwarded-For is believed. Empty: the caller's own address counts.
		TrustedProxies []netip.Prefix `env:"AQUA_TRUSTED_PROXIES"`
		// AppURL is where the web app is. Browsers may call the API only from there. Empty: from nowhere.
		AppURL string `env:"AQUA_PUBLIC_APP_URL"`
	}

	log struct {
		Level string `env:"AQUA_LOG_LEVEL" envDefault:"info"`
	}

	jwt struct {
		Secret      string        `env:"AQUA_JWT_SECRET,required,notEmpty"`
		TokenExpiry time.Duration `env:"AQUA_JWT_TOKEN_EXPIRY" envDefault:"15m"`
		// RefreshTokenExpiry is how long a sign-in lasts without being used.
		RefreshTokenExpiry time.Duration `env:"AQUA_JWT_REFRESH_TOKEN_EXPIRY" envDefault:"720h"`
	}

	auth struct {
		CodeTTL         time.Duration `env:"AQUA_AUTH_CODE_TTL" envDefault:"10m"`
		MaxCodeAttempts int           `env:"AQUA_AUTH_MAX_CODE_ATTEMPTS" envDefault:"5"`
		// MaxCodeSends is per user and hour.
		MaxCodeSends int `env:"AQUA_AUTH_MAX_CODE_SENDS" envDefault:"5"`
		// MaxLoginFailures is wrong passwords in a row before the account is locked for Lockout.
		MaxLoginFailures int           `env:"AQUA_AUTH_MAX_LOGIN_FAILURES" envDefault:"5"`
		Lockout          time.Duration `env:"AQUA_AUTH_LOCKOUT" envDefault:"15m"`
		// RateLimit is requests to /auth/* per minute from one address.
		RateLimit int `env:"AQUA_AUTH_RATE_LIMIT" envDefault:"20"`
	}

	mail struct {
		Transport string `env:"AQUA_MAIL_TRANSPORT,required,notEmpty"` // brevo, smtp or console
		From      string `env:"AQUA_MAIL_FROM"`
		FromName  string `env:"AQUA_MAIL_FROM_NAME" envDefault:"Aqua:eq8"`
		ReplyTo   string `env:"AQUA_MAIL_REPLY_TO"`

		BrevoURL    string `env:"AQUA_BREVO_URL" envDefault:"https://api.brevo.com/v3"`
		BrevoAPIKey string `env:"AQUA_BREVO_API_KEY"`

		SMTPHost     string `env:"AQUA_SMTP_HOST"`
		SMTPPort     int    `env:"AQUA_SMTP_PORT" envDefault:"587"`
		SMTPUsername string `env:"AQUA_SMTP_USERNAME"`
		SMTPPassword string `env:"AQUA_SMTP_PASSWORD"`
		SMTPTLS      string `env:"AQUA_SMTP_TLS" envDefault:"starttls"` // starttls, tls or none
	}

	// Database is exported because cmd/migration needs it and nothing else.
	Database struct {
		Host         string `env:"AQUA_DB_HOST" envDefault:"localhost"`
		Port         string `env:"AQUA_DB_PORT" envDefault:"5432"`
		User         string `env:"AQUA_DB_USERNAME,required,notEmpty"`
		Password     string `env:"AQUA_DB_PASSWORD,required,notEmpty"`
		DbName       string `env:"AQUA_DB_NAME,required,notEmpty"`
		SSLMode      string `env:"AQUA_DB_SSLMODE" envDefault:"disable"`
		MaxIdleConns int    `env:"AQUA_DB_MAX_IDLE_CONNS" envDefault:"10"`
		MaxOpenConns int    `env:"AQUA_DB_MAX_OPEN_CONNS" envDefault:"100"`
	}

	redis struct {
		Address  string `env:"AQUA_REDIS_ADDRESS" envDefault:"localhost:6379"`
		Password string `env:"AQUA_REDIS_PASSWORD"`
		DB       int    `env:"AQUA_REDIS_DB" envDefault:"0"`
	}

	mqtt struct {
		// Address is the broker's host:port. Empty: no broker is set up, and /ready says so.
		Address string `env:"AQUA_MQTT_ADDRESS"`
		// CAFile holds the authority that signed the broker's certificate. Empty: the system's authorities.
		CAFile string `env:"AQUA_MQTT_CA_FILE"`
		// CertFile and KeyFile are the API's own certificate for the broker.
		CertFile string `env:"AQUA_MQTT_CERT_FILE"`
		KeyFile  string `env:"AQUA_MQTT_KEY_FILE"`
		// ServerName is the name in the broker's certificate, when it differs from the host in Address.
		ServerName string `env:"AQUA_MQTT_SERVER_NAME"`
		// DeviceURL is the broker's address as controllers reach it. Empty: the app can't add controllers.
		DeviceURL string `env:"AQUA_DEVICE_MQTT_URL"`
	}

	metrics struct {
		Enabled bool `env:"AQUA_METRICS_ENABLED" envDefault:"false"`
	}

	swagger struct {
		Enabled bool `env:"AQUA_SWAGGER_ENABLED" envDefault:"false"`
	}
)

// NewConfig reads all settings from the environment.
func NewConfig() (*Config, error) {
	cfg := &Config{}
	if err := env.Parse(cfg); err != nil {
		return nil, describe(err)
	}
	if problems := cfg.problems(); len(problems) > 0 {
		return nil, fmt.Errorf("configuration: %s", strings.Join(problems, "; "))
	}
	return cfg, nil
}

// NewDatabase reads only the database settings, for programs that need nothing else.
func NewDatabase() (*Database, error) {
	cfg := &Database{}
	if err := env.Parse(cfg); err != nil {
		return nil, describe(err)
	}
	return cfg, nil
}

// IsLocal says that the API runs on a developer's machine.
func (c *Config) IsLocal() bool { return c.App.Environment == "local" }

// problems finds settings that are readable but don't work together. It names them and never their values.
func (c *Config) problems() (out []string) {
	need := func(name, value string) {
		if value == "" {
			out = append(out, name+" is needed for this AQUA_MAIL_TRANSPORT")
		}
	}
	switch c.Mail.Transport {
	case "brevo":
		need("AQUA_MAIL_FROM", c.Mail.From)
		need("AQUA_BREVO_API_KEY", c.Mail.BrevoAPIKey)
	case "smtp":
		need("AQUA_MAIL_FROM", c.Mail.From)
		need("AQUA_SMTP_HOST", c.Mail.SMTPHost)
		if !slices.Contains([]string{"starttls", "tls", "none"}, c.Mail.SMTPTLS) {
			out = append(out, "AQUA_SMTP_TLS must be starttls, tls or none")
		}
	case "console":
		// Anyone can sign up, so codes in the log would confirm addresses nobody proved to own.
		if !c.IsLocal() {
			out = append(out, "AQUA_MAIL_TRANSPORT=console works only with AQUA_ENVIRONMENT=local while anyone can sign up")
		}
	default:
		out = append(out, "AQUA_MAIL_TRANSPORT must be brevo, smtp or console")
	}
	if c.MQTT.Address != "" {
		if _, _, err := net.SplitHostPort(c.MQTT.Address); err != nil {
			out = append(out, "AQUA_MQTT_ADDRESS must look like broker.example.com:8883")
		}
		if (c.MQTT.CertFile == "") != (c.MQTT.KeyFile == "") {
			out = append(out, "AQUA_MQTT_CERT_FILE and AQUA_MQTT_KEY_FILE only work together")
		}
	}
	if c.MQTT.DeviceURL != "" {
		// The device has room for 255 characters. All settings together must fit in one Bluetooth message of 512.
		u, err := url.Parse(c.MQTT.DeviceURL)
		if err != nil || u.Scheme != "mqtts" || u.Hostname() == "" || u.User != nil || len(c.MQTT.DeviceURL) > 128 {
			out = append(out, "AQUA_DEVICE_MQTT_URL must look like mqtts://broker.example.com:8883, with up to 128 characters")
		}
	}
	if c.HTTP.AppURL != "" {
		// Compared with the browser's Origin header, which is scheme, host and port only.
		u, err := url.Parse(c.HTTP.AppURL)
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.Scheme+"://"+u.Host != c.HTTP.AppURL {
			out = append(out, "AQUA_PUBLIC_APP_URL must look like https://app.example.com, without a path or a slash at the end")
		}
	}
	for name, ok := range map[string]bool{
		"AQUA_JWT_TOKEN_EXPIRY":         c.JWT.TokenExpiry > 0,
		"AQUA_JWT_REFRESH_TOKEN_EXPIRY": c.JWT.RefreshTokenExpiry > 0,
		"AQUA_AUTH_CODE_TTL":            c.Auth.CodeTTL > 0,
		"AQUA_AUTH_MAX_CODE_ATTEMPTS":   c.Auth.MaxCodeAttempts > 0,
		"AQUA_AUTH_MAX_CODE_SENDS":      c.Auth.MaxCodeSends > 0,
		"AQUA_AUTH_MAX_LOGIN_FAILURES":  c.Auth.MaxLoginFailures > 0,
		"AQUA_AUTH_LOCKOUT":             c.Auth.Lockout > 0,
		"AQUA_AUTH_RATE_LIMIT":          c.Auth.RateLimit > 0,
	} {
		if !ok {
			out = append(out, name+" must be more than zero")
		}
	}
	slices.Sort(out)
	return out
}

// DSN is the libpq connection string. Values are quoted, so a password may hold any character.
func (d Database) DSN() string {
	quote := strings.NewReplacer(`\`, `\\`, `'`, `\'`)
	parts := [][2]string{
		{"host", d.Host}, {"port", d.Port}, {"user", d.User}, {"password", d.Password},
		{"dbname", d.DbName}, {"sslmode", d.SSLMode},
	}
	out := make([]string, len(parts))
	for i, p := range parts {
		out[i] = fmt.Sprintf("%s='%s'", p[0], quote.Replace(p[1]))
	}
	return strings.Join(out, " ")
}

// describe names every setting that is missing or unreadable. The library's own text quotes the value, which may be a
// secret put in the wrong variable, so it is never passed on.
func describe(err error) error {
	list := []error{err}
	var all env.AggregateError
	if errors.As(err, &all) {
		list = all.Errors
	}
	problems := make([]string, 0, len(list))
	for _, e := range list {
		var (
			missing env.VarIsNotSetError
			empty   env.EmptyVarError
			parse   env.ParseError
		)
		switch {
		case errors.As(e, &missing):
			problems = append(problems, missing.Key+" is not set")
		case errors.As(e, &empty):
			problems = append(problems, empty.Key+" is empty")
		case errors.As(e, &parse):
			problems = append(problems, fmt.Sprintf("the setting for %s is not a valid %s", parse.Name, parse.Type))
		default:
			problems = append(problems, "a setting could not be read")
		}
	}
	return fmt.Errorf("configuration: %s", strings.Join(problems, "; "))
}
