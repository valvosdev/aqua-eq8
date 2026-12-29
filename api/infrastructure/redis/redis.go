package redis

import (
	goredis "github.com/redis/go-redis/v9"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
)

// NewClient prepares a client. It connects on first use.
func NewClient(cfg *config.Config) *goredis.Client {
	return goredis.NewClient(&goredis.Options{
		Addr:     cfg.Redis.Address,
		Password: cfg.Redis.Password,
		DB:       cfg.Redis.DB,
	})
}
