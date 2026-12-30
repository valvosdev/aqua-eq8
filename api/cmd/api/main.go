package main

import (
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/valvosdev/aqua-eq8/api/infrastructure"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"github.com/valvosdev/aqua-eq8/api/internal/mqtt"
	"github.com/valvosdev/aqua-eq8/api/internal/realtime"
	"github.com/valvosdev/aqua-eq8/api/internal/server"
	"github.com/valvosdev/aqua-eq8/api/internal/storage"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases"
	"go.uber.org/fx"
	"go.uber.org/fx/fxevent"
)

func main() {
	// Read first, so a missing setting is one clear line.
	cfg, err := config.NewConfig()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}

	fx.New(
		fx.Supply(cfg),
		fx.StopTimeout(cfg.HTTP.ShutdownTimeout+5*time.Second),
		fx.WithLogger(func(logger *slog.Logger) fxevent.Logger {
			l := &fxevent.SlogLogger{Logger: logger}
			l.UseLogLevel(slog.LevelDebug)
			return l
		}),

		infrastructure.Module,
		storage.Module,
		usecases.Module,
		realtime.Module,
		mqtt.Module,
		server.Module,
	).Run()
}
