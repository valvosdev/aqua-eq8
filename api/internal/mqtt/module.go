package mqtt

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"github.com/valvosdev/aqua-eq8/api/internal/health"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
	"go.uber.org/fx"
)

// OptionsFrom reads the broker's settings.
func OptionsFrom(cfg *config.Config) Options {
	m := cfg.MQTT
	return Options{Address: m.Address, CAFile: m.CAFile, CertFile: m.CertFile, KeyFile: m.KeyFile, ServerName: m.ServerName,
		ClientID: "aqua-api-" + uuid.NewString()[:8]} // the broker allows an id only once
}

// Module connects the watering use case with the devices.
var Module = fx.Module("mqtt",
	fx.Provide(
		func(cfg *config.Config, logger *slog.Logger) *Gateway {
			return NewGateway(OptionsFrom(cfg), "aqua-api", logger)
		},
		func(g *Gateway) health.Broker { return g },
		func(store watering.Store, g *Gateway, n watering.Notifier, logger *slog.Logger) *watering.ServiceImpl {
			return watering.NewService(store, g, n, logger, time.Now)
		},
		func(s *watering.ServiceImpl) watering.Service { return s },
	),
	fx.Invoke(run),
)

// run stops in this order, after the HTTP server: no new closings, then the commands in progress, then the connection.
func run(lc fx.Lifecycle, g *Gateway, s *watering.ServiceImpl) {
	ctx, cancel := context.WithCancel(context.Background())
	var wg sync.WaitGroup
	lc.Append(fx.Hook{
		OnStart: func(context.Context) error {
			if err := g.Start(s.HandleEvent); err != nil {
				return err
			}
			wg.Go(func() { s.Run(ctx, time.Second) })
			return nil
		},
		OnStop: func(stopCtx context.Context) error {
			cancel()
			wg.Wait()
			if err := s.Close(stopCtx); err != nil {
				return err
			}
			return g.Stop(stopCtx)
		},
	})
}
