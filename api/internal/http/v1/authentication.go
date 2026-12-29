package v1

import (
	"log/slog"
	nhttp "net/http"
	"time"

	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	khttp "github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/internal/http"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/authentication"
)

// refreshCookie holds the web app's refresh token, where scripts can't read it.
const refreshCookie = "aqua_refresh"

type AuthHandler struct {
	service authentication.AuthService
	limit   echo.MiddlewareFunc
}

func NewAuthHandler(cfg *config.Config, s authentication.AuthService, hits khttp.HitCounter, logger *slog.Logger) *AuthHandler {
	return &AuthHandler{service: s, limit: khttp.RateLimit(hits, "auth", cfg.Auth.RateLimit, logger)}
}

func (h *AuthHandler) RegisterRoutes(groups http.RouterGroups) {
	authGroup := groups.Public.Group("/auth", h.limit, noStore)
	{
		authGroup.POST("/register", h.Register)
		authGroup.POST("/verify", h.Verify)
		authGroup.POST("/resend", h.Resend)
		authGroup.POST("/login", h.Login)
	}
}

func (h *AuthHandler) Register(c *echo.Context) error {
	var req struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	res, err := h.service.Register(c.Request().Context(), req.Name, req.Email, req.Password)
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusCreated, map[string]any{
		"verification_token": res.VerificationToken,
		"email":              res.Email,
		"code_sent":          res.Sent,
		"expires_in_seconds": seconds(res.ExpiresIn),
	})
}

func (h *AuthHandler) Verify(c *echo.Context) error {
	var req struct {
		VerificationToken string `json:"verification_token"`
		Code              string `json:"code"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	session, err := h.service.Verify(c.Request().Context(), req.VerificationToken, req.Code)
	if err != nil {
		return err
	}
	return sendSession(c, session)
}

func (h *AuthHandler) Resend(c *echo.Context) error {
	var req struct {
		VerificationToken string `json:"verification_token"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	res, err := h.service.Resend(c.Request().Context(), req.VerificationToken)
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusOK, map[string]any{"code_sent": res.Sent, "expires_in_seconds": seconds(res.ExpiresIn)})
}

func (h *AuthHandler) Login(c *echo.Context) error {
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	session, err := h.service.Login(c.Request().Context(), req.Email, req.Password)
	if err != nil {
		return err
	}
	return sendSession(c, session)
}

// sendSession answers with a signed-in session. The web app gets its refresh token only as a cookie.
func sendSession(c *echo.Context, s *authentication.Session) error {
	body := map[string]any{
		"access_token":       s.AccessToken,
		"expires_in_seconds": seconds(s.AccessExpiresIn),
		"user":               map[string]any{"id": s.UserID, "name": s.Name, "email": s.Email},
		"account":            map[string]any{"id": s.AccountID, "name": s.AccountName, "role": s.Role},
	}
	if c.Request().Header.Get("X-Client") == "web" {
		c.SetCookie(&nhttp.Cookie{
			Name: refreshCookie, Value: s.RefreshToken, Path: "/api/v1/auth", MaxAge: seconds(s.RefreshExpiresIn),
			HttpOnly: true, Secure: true, SameSite: nhttp.SameSiteStrictMode,
		})
	} else {
		body["refresh_token"] = s.RefreshToken
	}
	return c.JSON(nhttp.StatusOK, body)
}

// noStore keeps tokens out of every cache on the way.
func noStore(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c *echo.Context) error {
		c.Response().Header().Set("Cache-Control", "no-store")
		return next(c)
	}
}

func seconds(d time.Duration) int { return int(d / time.Second) }
