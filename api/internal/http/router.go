package http

import (
	"net/http"

	echojwt "github.com/labstack/echo-jwt/v5"
	echoprometheus "github.com/labstack/echo-prometheus"
	"github.com/labstack/echo/v5"
	"github.com/labstack/echo/v5/middleware"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/token"

	khttp "github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/internal/health"

	"go.uber.org/fx"
)

type RouterParams struct {
	fx.In // Tells fx to inject fields by type matching

	Echo         *echo.Echo
	Health       *health.Service
	Cfg          *config.Config
	Sessions     khttp.SessionChecker
	HttpHandlers []HttpHandler `group:"handlers"`
}

func NewHttpRouter(p RouterParams) {
	e := p.Echo
	e.IPExtractor = khttp.ClientAddress(p.Cfg.HTTP.TrustedProxies)
	// The correlation id comes first, so the request log has it.
	e.Use(khttp.CorrelationID())
	e.Use(khttp.RequestLogger())
	e.Use(middleware.Recover())
	if p.Cfg.HTTP.AppURL != "" {
		e.Use(middleware.CORSWithConfig(middleware.CORSConfig{
			AllowOrigins:     []string{p.Cfg.HTTP.AppURL},
			AllowHeaders:     []string{"Authorization", "Content-Type", "Idempotency-Key", "X-Client", khttp.CorrelationIDHeader},
			ExposeHeaders:    []string{khttp.CorrelationIDHeader},
			AllowCredentials: true, // the refresh cookie
			MaxAge:           600,
		}))
	}
	e.Use(middleware.BodyLimit(1 << 20))

	e.HTTPErrorHandler = khttp.HTTPErrorHandler

	if p.Cfg.Metrics.Enabled {
		e.Use(echoprometheus.NewMiddleware("aqua-eq8-api"))
		// TODO: check if requires a secured endpoint
		e.GET("/metrics", echoprometheus.NewHandler()) // expose metrics for scraping
	}

	if p.Cfg.Swagger.Enabled {
		//e.GET("/swagger/*", echoSwagger.WrapHandler)
	}

	e.GET("/health", func(c *echo.Context) error {
		return c.JSON(http.StatusOK, map[string]any{
			"message": "healthy",
			"status":  http.StatusOK,
		})
	})

	// Alive is /health; able to serve requests is /ready.
	e.GET("/ready", func(c *echo.Context) error {
		ready, checks := p.Health.Ready(c.Request().Context())
		if !ready {
			return c.JSON(http.StatusServiceUnavailable, map[string]any{"status": "not_ready", "checks": checks})
		}
		return c.JSON(http.StatusOK, map[string]any{"status": "ready", "checks": checks})
	})

	e.GET("/ping", func(c *echo.Context) error {
		return c.String(http.StatusOK, "pong")
	})

	v1g := e.Group("/api/v1")
	publicGroup := v1g.Group("")
	jwtMiddleware := echojwt.WithConfig(echojwt.Config{
		SigningKey: token.Key(p.Cfg.JWT.Secret, token.Access),
		//TokenLookup: "header:x-auth-token",
	})
	protectedGroup := v1g.Group("", jwtMiddleware, khttp.ContextSetterMiddleware(p.Sessions))

	groups := RouterGroups{
		Public:    publicGroup,
		Protected: protectedGroup,
	}

	// v1 http handlers register them self
	for _, handler := range p.HttpHandlers {
		handler.RegisterRoutes(groups)
	}
}

func AsHTTPHandler(f any) any {
	return fx.Annotate(f, fx.As(new(HttpHandler)), fx.ResultTags(`group:"handlers"`))
}
