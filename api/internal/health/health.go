// Package health says whether the API can do its work.
package health

import (
	"context"
	"net"
	"sync"
	"time"

	goredis "github.com/redis/go-redis/v9"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"gorm.io/gorm"
)

const (
	StatusOK            = "ok"
	StatusDown          = "down"
	StatusNotConfigured = "not_configured"
)

// Check is one thing the API uses. When a required one is down, the API isn't ready.
type Check struct {
	Name     string
	Required bool
	Run      func(ctx context.Context) error // nil: not configured
}

type Service struct {
	checks  []Check
	timeout time.Duration
}

func NewService(checks []Check, timeout time.Duration) *Service {
	return &Service{checks: checks, timeout: timeout}
}

// New checks PostgreSQL, Redis and the broker. The broker isn't required: sign-in works without it. It is only checked
// for an open port, until the MQTT gateway can report its own connection.
func New(cfg *config.Config, db *gorm.DB, redis *goredis.Client) *Service {
	broker := Check{Name: "broker"}
	if addr := cfg.MQTT.Address; addr != "" {
		broker.Run = func(ctx context.Context) error {
			conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", addr)
			if err != nil {
				return err
			}
			return conn.Close()
		}
	}
	return NewService([]Check{
		{Name: "postgres", Required: true, Run: func(ctx context.Context) error {
			sqlDb, err := db.DB()
			if err != nil {
				return err
			}
			return sqlDb.PingContext(ctx)
		}},
		{Name: "redis", Required: true, Run: func(ctx context.Context) error { return redis.Ping(ctx).Err() }},
		broker,
	}, 2*time.Second)
}

// Ready runs all checks at once and returns each one's status.
func (s *Service) Ready(ctx context.Context) (ready bool, status map[string]string) {
	ctx, cancel := context.WithTimeout(ctx, s.timeout)
	defer cancel()

	results := make([]string, len(s.checks))
	var wg sync.WaitGroup
	for i, c := range s.checks {
		if c.Run == nil {
			results[i] = StatusNotConfigured
			continue
		}
		wg.Go(func() {
			results[i] = StatusOK
			if err := c.Run(ctx); err != nil {
				results[i] = StatusDown
			}
		})
	}
	wg.Wait()

	ready, status = true, make(map[string]string, len(s.checks))
	for i, c := range s.checks {
		status[c.Name] = results[i]
		if c.Required && results[i] != StatusOK {
			ready = false
		}
	}
	return ready, status
}
