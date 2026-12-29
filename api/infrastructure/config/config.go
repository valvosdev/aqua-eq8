package config

import (
	"errors"
	"fmt"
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
		Db      Database
		Redis   redis
		MQTT    mqtt
		Metrics metrics
		Swagger swagger
	}

	app struct {
		Name    string `env:"AQUA_APP_NAME" envDefault:"aqua-eq8-api"`
		Version string `env:"AQUA_APP_VERSION" envDefault:"v1.0.0"`
	}

	http struct {
		Port string `env:"AQUA_API_HTTP_PORT" envDefault:":4020"`
		// ShutdownTimeout is how long requests in progress may take to finish when the API stops.
		ShutdownTimeout time.Duration `env:"AQUA_API_SHUTDOWN_TIMEOUT" envDefault:"10s"`
	}

	log struct {
		Level string `env:"AQUA_LOG_LEVEL" envDefault:"info"`
	}

	jwt struct {
		Secret      string        `env:"AQUA_JWT_SECRET,required,notEmpty"`
		TokenExpiry time.Duration `env:"AQUA_JWT_TOKEN_EXPIRY" envDefault:"24h"`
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
