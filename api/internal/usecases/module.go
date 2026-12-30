package usecases

import (
	"log/slog"
	"time"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"github.com/valvosdev/aqua-eq8/api/internal/mailer"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/authentication"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/locations"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/pairing"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
	"go.uber.org/fx"
)

// Module bundles all domain usecases together
var Module = fx.Module("usecases",

	fx.Provide(
		mailer.New,
		func(lc fx.Lifecycle, cfg *config.Config, store authentication.Store, m mailer.Mailer, logger *slog.Logger) authentication.AuthService {
			s := authentication.NewAuthenticationService(cfg, store, m, logger)
			lc.Append(fx.Hook{OnStop: s.Close}) // after the HTTP server, before the database
			return s
		},
		func(cfg *config.Config, store pairing.Store, n watering.Notifier) pairing.Service {
			return pairing.NewService(store, n, cfg.MQTT.DeviceURL)
		},
		func(store locations.Store, n watering.Notifier) locations.Service {
			return locations.NewService(store, n, time.Now)
		},
	),
)
