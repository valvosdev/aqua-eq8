package server

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	nhttp "net/http"

	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	khttp "github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/internal/health"
	"github.com/valvosdev/aqua-eq8/api/internal/http"
	v1 "github.com/valvosdev/aqua-eq8/api/internal/http/v1"
	"github.com/valvosdev/aqua-eq8/api/internal/realtime"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/authentication"
	"go.uber.org/fx"
)

var Module = fx.Options(
	fx.Provide(
		func(logger *slog.Logger) *echo.Echo {
			e := echo.New()
			e.Logger = logger
			return e
		},
		health.New,
	),

	// HTTP handlers register their own routes
	fx.Provide(
		func(s authentication.AuthService) khttp.SessionChecker { return s },
		http.AsHTTPHandler(v1.NewAuthHandler),
		http.AsHTTPHandler(v1.NewDeviceHandler),
		http.AsHTTPHandler(v1.NewPairingHandler),
		http.AsHTTPHandler(v1.NewLocationHandler),
		func() v1.StreamTimes { return v1.DefaultStreamTimes },
		http.AsHTTPHandler(v1.NewStreamHandler),
	),
	fx.Invoke(
		http.NewHttpRouter,
		RegisterLifecycle,
		// Hooks stop in reverse order: the streams end first, or the server would wait for them.
		func(lc fx.Lifecycle, hub *realtime.Hub) { lc.Append(fx.StopHook(hub.Shutdown)) },
	),
)

// RegisterLifecycle starts the HTTP server with the application. On stop it takes no new requests and waits for the ones
// in progress, up to AQUA_API_SHUTDOWN_TIMEOUT; only then are the database and Redis closed.
func RegisterLifecycle(lc fx.Lifecycle, stop fx.Shutdowner, e *echo.Echo, cfg *config.Config, logger *slog.Logger) {
	serverCtx, cancelServer := context.WithCancel(context.Background())
	done := make(chan struct{})

	lc.Append(fx.Hook{
		OnStart: func(ctx context.Context) error {
			// Listening here makes a busy port a start failure instead of a log line.
			listener, err := (&net.ListenConfig{}).Listen(ctx, "tcp", cfg.HTTP.Port)
			if err != nil {
				return fmt.Errorf("cannot listen on %s: %w", cfg.HTTP.Port, err)
			}
			sc := echo.StartConfig{
				Listener:        listener,
				HideBanner:      true,
				HidePort:        true,
				GracefulTimeout: cfg.HTTP.ShutdownTimeout,
				OnShutdownError: func(err error) { logger.Error("requests were cut off at shutdown", "error", err) },
			}
			go func() {
				defer close(done)
				if err := sc.Start(serverCtx, e); err != nil && !errors.Is(err, nhttp.ErrServerClosed) {
					logger.Error("HTTP server failed", "error", err)
					_ = stop.Shutdown(fx.ExitCode(1))
				}
			}()
			logger.Info("HTTP server started", "address", listener.Addr().String())
			return nil
		},
		OnStop: func(ctx context.Context) error {
			cancelServer()
			select {
			case <-done:
				return nil
			case <-ctx.Done():
				return ctx.Err()
			}
		},
	})
}
