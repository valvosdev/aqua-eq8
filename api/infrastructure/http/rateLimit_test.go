package http

import (
	"context"
	"errors"
	"io"
	"net/http/httptest"
	"net/netip"
	"testing"
	"time"

	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
)

type hits struct {
	n   map[string]int64
	err error
}

func (h hits) Hit(_ context.Context, key string, _ time.Duration) (int64, error) {
	h.n[key]++
	return h.n[key], h.err
}

func TestRateLimit(t *testing.T) {
	logger := logging.New(io.Discard, "info")
	send := func(h hits, proxies []netip.Prefix, remote, forwarded string) int {
		e := echo.New()
		e.IPExtractor, e.HTTPErrorHandler = ClientAddress(proxies), HTTPErrorHandler
		e.GET("/", func(c *echo.Context) error { return c.NoContent(204) }, RateLimit(h, "t", 2, logger))
		req := httptest.NewRequest("GET", "/", nil)
		req.RemoteAddr = remote
		if forwarded != "" {
			req.Header.Set("X-Forwarded-For", forwarded)
		}
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		return rec.Code
	}
	proxy := []netip.Prefix{netip.MustParsePrefix("10.0.0.0/8")}
	for name, tc := range map[string]struct {
		proxies  []netip.Prefix
		requests [3][2]string // remote address, X-Forwarded-For
		err      error
		last     int
	}{
		"third from one address": {requests: [3][2]string{{"1.1.1.1:1", ""}, {"1.1.1.1:2", ""}, {"1.1.1.1:3", ""}}, last: 429},
		"other address":          {requests: [3][2]string{{"1.1.1.1:1", ""}, {"1.1.1.1:2", ""}, {"2.2.2.2:3", ""}}, last: 204},
		"same IPv6 network":      {requests: [3][2]string{{"[2001:db8::1]:1", ""}, {"[2001:db8::2]:1", ""}, {"[2001:db8::3]:1", ""}}, last: 429},
		"made-up header":         {requests: [3][2]string{{"1.1.1.1:1", "5.5.5.1"}, {"1.1.1.1:1", "5.5.5.2"}, {"1.1.1.1:1", "5.5.5.3"}}, last: 429},
		"behind our proxy": {proxies: proxy,
			requests: [3][2]string{{"10.0.0.9:1", "5.5.5.1"}, {"10.0.0.9:1", "5.5.5.2"}, {"10.0.0.9:1", "5.5.5.3"}}, last: 204},
		"made-up header behind our proxy": {proxies: proxy,
			requests: [3][2]string{{"10.0.0.9:1", "7.7.7.1, 5.5.5.1"}, {"10.0.0.9:1", "7.7.7.2, 5.5.5.1"}, {"10.0.0.9:1", "7.7.7.3, 5.5.5.1"}}, last: 429},
		"counter down": {err: errors.New("down"),
			requests: [3][2]string{{"1.1.1.1:1", ""}, {"1.1.1.1:2", ""}, {"1.1.1.1:3", ""}}, last: 204},
	} {
		// The count starts again each minute; stay clear of the edge.
		if left := 60 - time.Now().Second(); left < 2 {
			time.Sleep(time.Duration(left) * time.Second)
		}
		h := hits{map[string]int64{}, tc.err}
		var last int
		for _, r := range tc.requests {
			last = send(h, tc.proxies, r[0], r[1])
		}
		if last != tc.last {
			t.Errorf("%s: %d, want %d", name, last, tc.last)
		}
	}
}
