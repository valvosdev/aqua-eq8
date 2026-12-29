package v1_test

import (
	"context"
	"encoding/json"
	"io"
	nhttp "net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	khttp "github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/token"
	"github.com/valvosdev/aqua-eq8/api/internal/health"
	"github.com/valvosdev/aqua-eq8/api/internal/http"
	v1 "github.com/valvosdev/aqua-eq8/api/internal/http/v1"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/authentication"
)

var profile = authentication.Profile{UserID: uuid.New(), Name: "Ana", Email: "ana@example.com", AccountID: uuid.New(), AccountName: "Ana", Role: "OWNER"}

// service answers for one session, whose refresh token is "good".
type service struct {
	authentication.AuthService
	ended     bool
	loggedOut string
}

func (s *service) Login(context.Context, string, string) (*authentication.Session, error) {
	return &authentication.Session{AccessToken: "A", RefreshToken: "good", AccessExpiresIn: 15 * time.Minute, RefreshExpiresIn: time.Hour, Profile: profile}, nil
}

func (s *service) Refresh(ctx context.Context, t string) (*authentication.Session, error) {
	switch t {
	case "good":
		return s.Login(ctx, "", "")
	case "used":
		return nil, authentication.ErrRefreshConflict
	}
	return nil, authentication.ErrInvalidSession
}

func (s *service) ForgotPassword(context.Context, string) time.Duration { return 10 * time.Minute }

func (s *service) VerifyResetCode(_ context.Context, email, code string) (*authentication.ResetToken, error) {
	if email != profile.Email || code != "123456" {
		return nil, authentication.ErrInvalidCode
	}
	return &authentication.ResetToken{Token: "T", ExpiresIn: 10 * time.Minute}, nil
}

func (s *service) ResetPassword(ctx context.Context, t, _ string) (*authentication.Session, error) {
	if t != "T" {
		return nil, authentication.ErrInvalidResetToken
	}
	return s.Login(ctx, "", "")
}

func (s *service) Logout(_ context.Context, t string) error { s.loggedOut = t; return nil }

func (s *service) CheckSession(context.Context, uuid.UUID, uuid.UUID, time.Time) error {
	if s.ended {
		return authentication.ErrInvalidSession
	}
	return nil
}

func (s *service) Me(context.Context, uuid.UUID) (*authentication.Profile, error) {
	return &profile, nil
}

type noHits struct{}

func (noHits) Hit(context.Context, string, time.Duration) (int64, error) { return 1, nil }

func newAPI() (*echo.Echo, *service) {
	cfg := &config.Config{}
	cfg.JWT.Secret, cfg.Auth.RateLimit = "test", 20
	s := &service{}
	log := logging.New(io.Discard, "error")
	e := echo.New()
	e.Logger = log
	http.NewHttpRouter(http.RouterParams{
		Echo: e, Cfg: cfg, Health: health.NewService(nil, time.Second), Sessions: s,
		HttpHandlers: []http.HttpHandler{v1.NewAuthHandler(cfg, s, noHits{}, log)},
	})
	return e, s
}

func call(e *echo.Echo, method, path, body string, header map[string]string) (*nhttp.Response, map[string]any) {
	req := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range header {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Result(), out
}

func TestWebGetsItsRefreshTokenOnlyAsACookie(t *testing.T) {
	e, _ := newAPI()
	for path, header := range map[string]map[string]string{
		"/auth/login":   {"X-Client": "web"},
		"/auth/refresh": {"X-Client": "web", "Cookie": "aqua_refresh=good"},
	} {
		res, body := call(e, "POST", path, "{}", header)
		if res.StatusCode != 200 || body["refresh_token"] != nil || body["access_token"] != "A" || len(res.Cookies()) != 1 {
			t.Fatalf("%s: %d %v %v", path, res.StatusCode, body, res.Cookies())
		}
		c := res.Cookies()[0]
		if c.Value != "good" || !c.HttpOnly || !c.Secure || c.SameSite != nhttp.SameSiteStrictMode || c.Path != "/api/v1/auth" || c.MaxAge != 3600 {
			t.Errorf("%s: cookie %+v", path, c)
		}
	}
}

func TestMobileGetsItInTheBody(t *testing.T) {
	e, _ := newAPI()
	res, body := call(e, "POST", "/auth/refresh", `{"refresh_token":"good"}`, nil)
	if res.StatusCode != 200 || body["refresh_token"] != "good" || len(res.Cookies()) != 0 || res.Header.Get("Cache-Control") != "no-store" {
		t.Errorf("%d %v", res.StatusCode, body)
	}
	// Without the web header a cookie counts for nothing, and the other way round.
	res, _ = call(e, "POST", "/auth/refresh", `{}`, map[string]string{"Cookie": "aqua_refresh=good"})
	if res.StatusCode != 401 {
		t.Errorf("cookie accepted without X-Client: %d", res.StatusCode)
	}
	res, _ = call(e, "POST", "/auth/refresh", `{"refresh_token":"good"}`, map[string]string{"X-Client": "web"})
	if res.StatusCode != 401 {
		t.Errorf("body accepted from the web app: %d", res.StatusCode)
	}
}

func TestRefusedRefresh(t *testing.T) {
	e, _ := newAPI()
	res, body := call(e, "POST", "/auth/refresh", "", map[string]string{"X-Client": "web", "Cookie": "aqua_refresh=used"})
	if res.StatusCode != 409 || body["code"] != "refresh_conflict" || len(res.Cookies()) != 0 {
		t.Errorf("a conflict must leave the other tab's cookie alone: %d %v %v", res.StatusCode, body, res.Cookies())
	}
	res, body = call(e, "POST", "/auth/refresh", "", map[string]string{"X-Client": "web", "Cookie": "aqua_refresh=ended"})
	if res.StatusCode != 401 || body["code"] != "invalid_session" || len(res.Cookies()) != 1 || res.Cookies()[0].MaxAge >= 0 {
		t.Errorf("%d %v %v", res.StatusCode, body, res.Cookies())
	}
}

func TestLogout(t *testing.T) {
	e, s := newAPI()
	res, _ := call(e, "POST", "/auth/logout", "", map[string]string{"X-Client": "web", "Cookie": "aqua_refresh=good"})
	if res.StatusCode != 204 || s.loggedOut != "good" || len(res.Cookies()) != 1 || res.Cookies()[0].MaxAge >= 0 {
		t.Errorf("web: %d, token %q, cookies %v", res.StatusCode, s.loggedOut, res.Cookies())
	}
	res, _ = call(e, "POST", "/auth/logout", `{"refresh_token":"phone"}`, nil)
	if res.StatusCode != 204 || s.loggedOut != "phone" {
		t.Errorf("mobile: %d, token %q", res.StatusCode, s.loggedOut)
	}
}

func TestMeNeedsARunningSession(t *testing.T) {
	e, s := newAPI()
	claims := func(expires time.Duration) khttp.JwtClaims {
		return khttp.JwtClaims{UserID: profile.UserID, SessionID: uuid.New(), RegisteredClaims: jwt.RegisteredClaims{
			IssuedAt: jwt.NewNumericDate(time.Now()), ExpiresAt: jwt.NewNumericDate(time.Now().Add(expires)),
		}}
	}
	sign := func(m jwt.SigningMethod, key any, c jwt.Claims) string {
		out, err := jwt.NewWithClaims(m, c).SignedString(key)
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	key := token.Key("test", token.Access)
	good := sign(jwt.SigningMethodHS256, key, claims(time.Minute))
	me := func(token string) (int, map[string]any) {
		res, body := call(e, "GET", "/me", "", map[string]string{"Authorization": "Bearer " + token})
		return res.StatusCode, body
	}
	status, body := me(good)
	user, _ := body["user"].(map[string]any)
	if status != 200 || user["email"] != profile.Email || body["account"] == nil {
		t.Fatalf("%d %v", status, body)
	}
	for name, token := range map[string]string{
		"expired":            sign(jwt.SigningMethodHS256, key, claims(-time.Minute)),
		"other algorithm":    sign(jwt.SigningMethodHS512, key, claims(time.Minute)),
		"unsigned":           sign(jwt.SigningMethodNone, jwt.UnsafeAllowNoneSignatureType, claims(time.Minute)),
		"verification key":   sign(jwt.SigningMethodHS256, token.Key("test", token.Verification), claims(time.Minute)),
		"without issue time": sign(jwt.SigningMethodHS256, key, khttp.JwtClaims{UserID: profile.UserID}),
	} {
		if status, _ := me(token); status != 401 {
			t.Errorf("%s: %d, want 401", name, status)
		}
	}
	s.ended = true
	if status, body := me(good); status != 401 || body["code"] != "invalid_session" {
		t.Errorf("after the session ended: %d %v", status, body)
	}
}

func TestPasswordResetCalls(t *testing.T) {
	e, _ := newAPI()
	web := map[string]string{"X-Client": "web"}
	res, body := call(e, "POST", "/auth/password/forgot", `{"email":"nobody@example.com"}`, nil)
	if res.StatusCode != 202 || len(body) != 1 || body["expires_in_seconds"] != 600.0 {
		t.Errorf("forgot: %d %v", res.StatusCode, body)
	}
	res, body = call(e, "POST", "/auth/password/forgot/verify", `{"email":"ana@example.com","code":"123456"}`, nil)
	if res.StatusCode != 200 || body["reset_token"] != "T" || body["expires_in_seconds"] != 600.0 {
		t.Errorf("verify: %d %v", res.StatusCode, body)
	}
	res, body = call(e, "POST", "/auth/password/forgot/verify", `{"email":"ana@example.com","code":"000000"}`, nil)
	if res.StatusCode != 400 || body["code"] != "invalid_code" {
		t.Errorf("wrong code: %d %v", res.StatusCode, body)
	}
	res, body = call(e, "POST", "/auth/password/reset", `{"reset_token":"T","password":"x"}`, web)
	if res.StatusCode != 200 || body["refresh_token"] != nil || len(res.Cookies()) != 1 {
		t.Errorf("reset: %d %v %v", res.StatusCode, body, res.Cookies())
	}
	res, body = call(e, "POST", "/auth/password/reset", `{"reset_token":"old","password":"x"}`, web)
	if res.StatusCode != 401 || body["code"] != "invalid_reset_token" {
		t.Errorf("old token: %d %v", res.StatusCode, body)
	}
}
