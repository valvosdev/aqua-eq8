// Package health says whether the API can do its work.
package health

import (
	"context"
	"errors"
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

// Broker is the MQTT gateway's connection.
type Broker interface{ Connected() bool }

// New checks PostgreSQL, Redis and the broker. The broker isn't required: sign-in works without it.
func New(cfg *config.Config, db *gorm.DB, redis *goredis.Client, mqtt Broker) *Service {
	broker := Check{Name: "broker"}
	if cfg.MQTT.Address != "" {
		broker.Run = func(context.Context) error {
			if !mqtt.Connected() {
				return errors.New("not connected")
			}
			return nil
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
