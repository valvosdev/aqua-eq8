package v1

import (
	"errors"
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
	// sessionLimit counts apart: refresh tokens can't be guessed, and reloading a page must not use up sign-in tries.
	sessionLimit echo.MiddlewareFunc
}

func NewAuthHandler(cfg *config.Config, s authentication.AuthService, hits khttp.HitCounter, logger *slog.Logger) *AuthHandler {
	return &AuthHandler{
		service:      s,
		limit:        khttp.RateLimit(hits, "auth", cfg.Auth.RateLimit, logger),
		sessionLimit: khttp.RateLimit(hits, "session", cfg.Auth.RateLimit, logger),
	}
}

func (h *AuthHandler) RegisterRoutes(groups http.RouterGroups) {
	authGroup := groups.Public.Group("/auth", h.limit, noStore)
	{
		authGroup.POST("/register", h.Register)
		authGroup.POST("/verify", h.Verify)
		authGroup.POST("/resend", h.Resend)
		authGroup.POST("/login", h.Login)
		authGroup.POST("/password/forgot", h.ForgotPassword)
		authGroup.POST("/password/forgot/verify", h.VerifyResetCode)
		authGroup.POST("/password/reset", h.ResetPassword)
	}
	sessionGroup := groups.Public.Group("/auth", h.sessionLimit, noStore)
	{
		sessionGroup.POST("/refresh", h.Refresh)
		sessionGroup.POST("/logout", h.Logout)
	}
	groups.Protected.GET("/me", h.Me, noStore)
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

func (h *AuthHandler) ForgotPassword(c *echo.Context) error {
	var req struct {
		Email string `json:"email"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	expiresIn := h.service.ForgotPassword(c.Request().Context(), req.Email)
	return c.JSON(nhttp.StatusAccepted, map[string]any{"expires_in_seconds": seconds(expiresIn)})
}

func (h *AuthHandler) VerifyResetCode(c *echo.Context) error {
	var req struct {
		Email string `json:"email"`
		Code  string `json:"code"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	t, err := h.service.VerifyResetCode(c.Request().Context(), req.Email, req.Code)
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusOK, map[string]any{"reset_token": t.Token, "expires_in_seconds": seconds(t.ExpiresIn)})
}

func (h *AuthHandler) ResetPassword(c *echo.Context) error {
	var req struct {
		ResetToken string `json:"reset_token"`
		Password   string `json:"password"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	session, err := h.service.ResetPassword(c.Request().Context(), req.ResetToken, req.Password)
	if err != nil {
		return err
	}
	return sendSession(c, session)
}

func (h *AuthHandler) Refresh(c *echo.Context) error {
	token, err := refreshToken(c)
	if err != nil {
		return err
	}
	session, err := h.service.Refresh(c.Request().Context(), token)
	if err != nil {
		if isWeb(c) && errors.Is(err, authentication.ErrInvalidSession) {
			setRefreshCookie(c, "", -1)
		}
		return err
	}
	return sendSession(c, session)
}

func (h *AuthHandler) Logout(c *echo.Context) error {
	token, err := refreshToken(c)
	if err != nil {
		return err
	}
	if err := h.service.Logout(c.Request().Context(), token); err != nil {
		return err
	}
	if isWeb(c) {
		setRefreshCookie(c, "", -1)
	}
	return c.NoContent(nhttp.StatusNoContent)
}

func (h *AuthHandler) Me(c *echo.Context) error {
	who, ok := khttp.UserMetadataFromContext(c.Request().Context())
	if !ok {
		return authentication.ErrInvalidSession
	}
	p, err := h.service.Me(c.Request().Context(), who.UserID)
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusOK, profileBody(*p))
}

func isWeb(c *echo.Context) bool { return c.Request().Header.Get("X-Client") == "web" }

// refreshToken reads the token from the cookie for the web app and from the body for others. Missing is an empty token,
// which no session has.
func refreshToken(c *echo.Context) (string, error) {
	if isWeb(c) {
		cookie, err := c.Cookie(refreshCookie)
		if err != nil {
			return "", nil
		}
		return cookie.Value, nil
	}
	var req struct {
		RefreshToken string `json:"refresh_token"`
	}
	err := c.Bind(&req)
	return req.RefreshToken, err
}

// setRefreshCookie sets the cookie, or removes it when maxAge is negative.
func setRefreshCookie(c *echo.Context, value string, maxAge int) {
	c.SetCookie(&nhttp.Cookie{
		Name: refreshCookie, Value: value, Path: "/api/v1/auth", MaxAge: maxAge,
		HttpOnly: true, Secure: true, SameSite: nhttp.SameSiteStrictMode,
	})
}

func profileBody(p authentication.Profile) map[string]any {
	return map[string]any{
		"user":    map[string]any{"id": p.UserID, "name": p.Name, "email": p.Email},
		"account": map[string]any{"id": p.AccountID, "name": p.AccountName, "role": p.Role},
	}
}

// sendSession answers with a signed-in session. The web app gets its refresh token only as a cookie.
func sendSession(c *echo.Context, s *authentication.Session) error {
	body := profileBody(s.Profile)
	body["access_token"], body["expires_in_seconds"] = s.AccessToken, seconds(s.AccessExpiresIn)
	if isWeb(c) {
		setRefreshCookie(c, s.RefreshToken, seconds(s.RefreshExpiresIn))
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
