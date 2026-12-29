package server

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	nhttp "net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/internal/health"
	"github.com/valvosdev/aqua-eq8/api/internal/http"
	"go.uber.org/fx/fxtest"
)

// routes is a handler with one route per behaviour under test.
type routes struct{ started, release chan struct{} }

func (r routes) RegisterRoutes(g http.RouterGroups) {
	locked := apperr.New(apperr.Locked, "account_locked", "Too many attempts.")
	g.Public.GET("/locked", func(*echo.Context) error {
		return locked.With(map[string]any{"retry_after_seconds": 840}).Wrap(errors.New("secret cause"))
	})
	g.Public.GET("/broken", func(*echo.Context) error { return errors.New("pq: secret detail") })
	g.Public.GET("/panic", func(*echo.Context) error { panic("secret detail") })
	g.Public.POST("/bind", func(c *echo.Context) error {
		var body struct{ N int }
		return c.Bind(&body)
	})
	g.Public.GET("/slow", func(c *echo.Context) error {
		close(r.started)
		<-r.release
		return c.String(nhttp.StatusOK, "finished")
	})
	g.Protected.GET("/private", func(c *echo.Context) error { return c.NoContent(nhttp.StatusNoContent) })
}

func testConfig(t *testing.T) *config.Config {
	for _, k := range []string{"AQUA_DB_USERNAME", "AQUA_DB_PASSWORD", "AQUA_DB_NAME", "AQUA_JWT_SECRET"} {
		t.Setenv(k, "test")
	}
	t.Setenv("AQUA_MAIL_TRANSPORT", "console")
	t.Setenv("AQUA_ENVIRONMENT", "local")
	cfg, err := config.NewConfig()
	if err != nil {
		t.Fatal(err)
	}
	return cfg
}

func newEcho(t *testing.T, cfg *config.Config, log io.Writer, r routes) *echo.Echo {
	e := echo.New()
	e.Logger = logging.New(log, "debug")
	http.NewHttpRouter(http.RouterParams{
		Echo: e, Cfg: cfg, Health: health.NewService(nil, time.Second), HttpHandlers: []http.HttpHandler{r},
	})
	return e
}

func TestErrorsHaveTheDocumentedShape(t *testing.T) {
	var log bytes.Buffer
	e := newEcho(t, testConfig(t), &log, routes{})

	for _, tc := range []struct {
		method, path, body string
		status             int
		code               string
	}{
		{"GET", "/api/v1/private", "", 401, "unauthorized"},
		{"GET", "/api/v1/nowhere", "", 404, "not_found"},
		{"GET", "/nowhere", "", 404, "not_found"},
		{"POST", "/health", "", 405, "method_not_allowed"},
		{"POST", "/api/v1/bind", "{", 400, "invalid_request"},
		{"GET", "/api/v1/locked", "", 423, "account_locked"},
		{"GET", "/api/v1/broken", "", 500, "internal"},
		{"GET", "/api/v1/panic", "", 500, "internal"},
	} {
		req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)

		var body map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Errorf("%s: body %q: %v", tc.path, rec.Body, err)
			continue
		}
		if rec.Code != tc.status || body["code"] != tc.code || body["error"] == "" || body["error"] == nil {
			t.Errorf("%s %s: got %d %v, want %d %s", tc.method, tc.path, rec.Code, body, tc.status, tc.code)
		}
		if strings.Contains(rec.Body.String(), "secret") {
			t.Errorf("%s leaks the cause: %s", tc.path, rec.Body)
		}
		if tc.code == "account_locked" && body["retry_after_seconds"] != float64(840) {
			t.Errorf("details missing: %v", body)
		}
	}
	if !strings.Contains(log.String(), "pq: secret detail") {
		t.Error("the cause of a 500 is not in the log")
	}
}

func TestCorrelationIDIsReturnedAndLogged(t *testing.T) {
	var log bytes.Buffer
	e := newEcho(t, testConfig(t), &log, routes{})
	for sent, keep := range map[string]bool{"abc-123": true, "": false, `bad"id`: false, strings.Repeat("x", 65): false} {
		log.Reset()
		req := httptest.NewRequest("GET", "/health?email=ana@example.com", nil)
		req.Header.Set("X-Correlation-ID", sent)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		got := rec.Header().Get("X-Correlation-ID")
		if got == "" || (got == sent) != keep {
			t.Errorf("sent %q, got %q", sent, got)
		}
		if !strings.Contains(log.String(), `"correlation_id":"`+got+`"`) {
			t.Errorf("log has no correlation id %q: %s", got, &log)
		}
		if strings.Contains(log.String(), "ana@") {
			t.Errorf("the query is in the log: %s", &log)
		}
	}
}

func TestOnlyTheWebAppMayCallFromABrowser(t *testing.T) {
	cfg := testConfig(t)
	cfg.HTTP.AppURL = "https://app.test"
	e := newEcho(t, cfg, io.Discard, routes{})
	for origin, allowed := range map[string]bool{"https://app.test": true, "https://evil.test": false} {
		for method, path := range map[string]string{"OPTIONS": "/api/v1/bind", "GET": "/health"} {
			req := httptest.NewRequest(method, path, nil)
			req.Header.Set("Origin", origin)
			if method == "OPTIONS" {
				req.Header.Set("Access-Control-Request-Method", "POST")
				req.Header.Set("Access-Control-Request-Headers", "content-type,x-client")
			}
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)
			got := rec.Header()
			if (got.Get("Access-Control-Allow-Origin") == origin) != allowed || got.Get("Access-Control-Allow-Origin") == "*" {
				t.Errorf("%s from %s: %d %v", method, origin, rec.Code, got)
			}
			if allowed && got.Get("Access-Control-Allow-Credentials") != "true" {
				t.Errorf("%s from %s: no credentials", method, origin)
			}
		}
	}
}

func TestStopFinishesRequestsInProgress(t *testing.T) {
	cfg := testConfig(t)
	cfg.HTTP.Port = "127.0.0.1:0"
	r := routes{started: make(chan struct{}), release: make(chan struct{})}
	addr := make(chan string, 1)
	logger := slog.New(slog.NewTextHandler(addressWriter(addr), nil))

	lc := fxtest.NewLifecycle(t)
	RegisterLifecycle(lc, nil, newEcho(t, cfg, io.Discard, r), cfg, logger)
	lc.RequireStart()

	type answer struct {
		body string
		err  error
	}
	base, got := "http://"+<-addr, make(chan answer, 1)
	go func() {
		res, err := nhttp.Get(base + "/api/v1/slow")
		if err != nil {
			got <- answer{err: err}
			return
		}
		defer func() { _ = res.Body.Close() }()
		b, err := io.ReadAll(res.Body)
		got <- answer{string(b), err}
	}()
	<-r.started

	stopped := make(chan struct{})
	go func() { lc.RequireStop(); close(stopped) }()
	select {
	case <-stopped:
		t.Fatal("stopped while a request was in progress")
	case <-time.After(200 * time.Millisecond):
	}
	close(r.release)
	if a := <-got; a.err != nil || a.body != "finished" {
		t.Errorf("request in progress got %q, %v", a.body, a.err)
	}
	select {
	case <-stopped:
	case <-time.After(5 * time.Second):
		t.Fatal("did not stop")
	}
}

// addressWriter picks the listening address out of the start message.
type addressWriter chan string

func (w addressWriter) Write(p []byte) (int, error) {
	if _, after, ok := strings.Cut(string(p), "address="); ok {
		w <- strings.TrimSpace(after)
	}
	return len(p), nil
}
