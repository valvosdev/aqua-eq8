package infrastructure

import (
	"context"
	"fmt"
	"log/slog"
	"os"

	goredis "github.com/redis/go-redis/v9"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/db"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/redis"
	"go.uber.org/fx"
	"gorm.io/gorm"
)

// Module provides the logger, the database and Redis. The configuration is supplied by main.
var Module = fx.Module("infrastructure",
	fx.Provide(
		func(cfg *config.Config) *slog.Logger { return logging.New(os.Stdout, cfg.Log.Level) },

		func(lc fx.Lifecycle, cfg *config.Config, log *slog.Logger) (*gorm.DB, error) {
			pgDb, err := db.NewPostgres(cfg, log)
			if err != nil {
				return nil, fmt.Errorf("failed to set up the database: %w", err)
			}
			sqlDb, err := pgDb.DB()
			if err != nil {
				return nil, fmt.Errorf("failed to extract SQL DB from GORM: %w", err)
			}
			lc.Append(fx.Hook{OnStop: func(context.Context) error { return sqlDb.Close() }})
			return pgDb, nil
		},

		func(lc fx.Lifecycle, cfg *config.Config) *goredis.Client {
			client := redis.NewClient(cfg)
			lc.Append(fx.Hook{OnStop: func(context.Context) error { return client.Close() }})
			return client
		},

		fx.Annotate(redis.NewCounter, fx.As(new(http.HitCounter))),
	),
)
