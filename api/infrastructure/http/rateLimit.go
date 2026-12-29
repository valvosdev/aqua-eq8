package http

import (
	"context"
	"fmt"
	"log/slog"
	"net/netip"
	"time"

	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"
)

// HitCounter counts hits per key, for all replicas together.
type HitCounter interface {
	Hit(ctx context.Context, key string, ttl time.Duration) (int64, error)
}

var errRateLimited = apperr.New(apperr.TooManyRequests, "rate_limited", "Too many requests. Try again later.")

// RateLimit allows one address limit requests per clock minute. When the counter is unreachable it lets requests
// through: a Redis outage shouldn't also lock everyone out, and /ready reports it.
func RateLimit(counter HitCounter, name string, limit int, logger *slog.Logger) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			now := time.Now()
			ctx, cancel := context.WithTimeout(c.Request().Context(), 500*time.Millisecond)
			defer cancel()
			key := fmt.Sprintf("rate:%s:%s:%d", name, addressKey(c.RealIP()), now.Unix()/60)
			hits, err := counter.Hit(ctx, key, 2*time.Minute)
			if err != nil {
				logger.WarnContext(c.Request().Context(), "rate limit not checked", "error", err)
				return next(c)
			}
			if hits > int64(limit) {
				return errRateLimited.With(map[string]any{"retry_after_seconds": 60 - now.Unix()%60})
			}
			return next(c)
		}
	}
}

// addressKey groups IPv6 by /64, because one customer usually holds all of it.
func addressKey(ip string) string {
	addr, err := netip.ParseAddr(ip)
	if err != nil {
		return "unknown"
	}
	addr = addr.Unmap().WithZone("")
	if addr.Is6() {
		if p, err := addr.Prefix(64); err == nil {
			return p.Masked().Addr().String()
		}
	}
	return addr.String()
}
