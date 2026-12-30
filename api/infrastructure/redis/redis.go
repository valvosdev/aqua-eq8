package redis

import (
	"context"
	"time"

	goredis "github.com/redis/go-redis/v9"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
)

// NewClient prepares a client. It connects on first use.
func NewClient(cfg *config.Config) *goredis.Client {
	return goredis.NewClient(&goredis.Options{
		Addr:     cfg.Redis.Address,
		Password: cfg.Redis.Password,
		DB:       cfg.Redis.DB,
		// Without this a caller's deadline is ignored while Redis is down.
		ContextTimeoutEnabled: true,
	})
}

// Counter counts events under a key that disappears by itself. All replicas share it.
type Counter struct{ client *goredis.Client }

func NewCounter(client *goredis.Client) *Counter { return &Counter{client} }

// Hit adds one and returns the new count. The key lives for ttl after its last hit.
func (c *Counter) Hit(ctx context.Context, key string, ttl time.Duration) (int64, error) {
	pipe := c.client.TxPipeline()
	n := pipe.Incr(ctx, key)
	pipe.Expire(ctx, key, ttl)
	if _, err := pipe.Exec(ctx); err != nil {
		return 0, err
	}
	return n.Val(), nil
}
