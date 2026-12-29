package v1_test

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	nhttp "net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
	goredis "github.com/redis/go-redis/v9"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	khttp "github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/token"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/health"
	"github.com/valvosdev/aqua-eq8/api/internal/http"
	v1 "github.com/valvosdev/aqua-eq8/api/internal/http/v1"
	"github.com/valvosdev/aqua-eq8/api/internal/realtime"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/authentication"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

type sessions struct {
	ended atomic.Bool
	asked atomic.Value
}

func (s *sessions) CheckSession(_ context.Context, _, sessionID uuid.UUID, _ time.Time) error {
	s.asked.Store(sessionID)
	if s.ended.Load() {
		return authentication.ErrInvalidSession
	}
	return nil
}

// settled is a garden in which every command is done.
type settled struct{ *garden }

func (g settled) Command(_ context.Context, _ watering.Caller, id uuid.UUID) (*device.Command, error) {
	return &device.Command{BaseEntity: domain.BaseEntity{ID: id}, Status: device.Done}, nil
}

type streamWorld struct {
	hub      *realtime.Hub
	sessions *sessions
	device   *device.Device
	url      string
	access   string
	sid      uuid.UUID
}

func newStreamWorld(t *testing.T, times v1.StreamTimes) *streamWorld {
	t.Helper()
	d, err := device.New(profile.AccountID, device.Address{Tenant: "T", Device: "1"}, "Garden", 1, 5)
	if err != nil {
		t.Fatal(err)
	}
	log := logging.New(io.Discard, "error")
	client := goredis.NewClient(&goredis.Options{Addr: "127.0.0.1:1", MaxRetries: -1}) // the hub then delivers by itself
	t.Cleanup(func() { _ = client.Close() })
	w := &streamWorld{hub: realtime.NewHub(client, log), sessions: &sessions{}, device: d, sid: uuid.New()}
	cfg := &config.Config{}
	cfg.JWT.Secret = "test"
	e := echo.New()
	e.Logger = log
	http.NewHttpRouter(http.RouterParams{
		Echo: e, Cfg: cfg, Health: health.NewService(nil, time.Second), Sessions: w.sessions,
		HttpHandlers: []http.HttpHandler{v1.NewStreamHandler(settled{&garden{device: d}}, w.hub, w.sessions, times)},
	})
	server := httptest.NewUnstartedServer(e)
	server.Config.ReadTimeout = 300 * time.Millisecond // the real server has a limit too
	server.Start()
	t.Cleanup(server.Close)
	w.url = server.URL + "/api/v1/stream"
	w.access, err = jwt.NewWithClaims(jwt.SigningMethodHS256, khttp.JwtClaims{
		UserID: profile.UserID, AccountID: profile.AccountID, SessionID: w.sid, Roles: []string{"VIEWER"},
		RegisteredClaims: jwt.RegisteredClaims{IssuedAt: jwt.NewNumericDate(time.Now()), ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Minute))},
	}).SignedString(token.Key("test", token.Access))
	if err != nil {
		t.Fatal(err)
	}
	return w
}

type event struct {
	name string
	data map[string]any
}

// open returns the stream's events. The channel closes when the server ends the stream.
func (w *streamWorld) open(t *testing.T) <-chan event {
	t.Helper()
	req, _ := nhttp.NewRequestWithContext(t.Context(), "GET", w.url, nil)
	req.Header.Set("Authorization", "Bearer "+w.access)
	res, err := nhttp.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != "text/event-stream" || res.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("%d %v", res.StatusCode, res.Header)
	}
	out := make(chan event, 100)
	go func() {
		defer close(out)
		defer func() { _ = res.Body.Close() }()
		var e event
		for lines := bufio.NewScanner(res.Body); lines.Scan(); {
			switch line := lines.Text(); {
			case strings.HasPrefix(line, "event: "):
				e.name = line[7:]
			case strings.HasPrefix(line, "data: "):
				_ = json.Unmarshal([]byte(line[6:]), &e.data)
			case line == "":
				out <- e
				e = event{}
			}
		}
	}()
	return out
}

func expectEvent(t *testing.T, events <-chan event, name string) event {
	t.Helper()
	select {
	case e, ok := <-events:
		if !ok || e.name != name {
			t.Fatalf("got %+v (open: %v), want %s", e, ok, name)
		}
		return e
	case <-time.After(3 * time.Second):
		t.Fatalf("no %s", name)
		return event{}
	}
}

func expectEnd(t *testing.T, events <-chan event) {
	t.Helper()
	deadline := time.After(3 * time.Second)
	for {
		select {
		case _, ok := <-events:
			if !ok {
				return
			}
		case <-deadline:
			t.Fatal("still open")
		}
	}
}

var calm = v1.StreamTimes{Ping: time.Minute, Life: time.Minute, Write: time.Second}

func TestStreamSendsChanges(t *testing.T) {
	w := newStreamWorld(t, calm)
	events := w.open(t)
	if list, _ := expectEvent(t, events, "snapshot").data["devices"].([]any); len(list) != 1 {
		t.Fatalf("snapshot with %d devices", len(list))
	}
	time.Sleep(600 * time.Millisecond) // longer than the server's read limit
	command := uuid.New()
	w.hub.Notify(t.Context(), watering.Change{AccountID: uuid.New(), DeviceID: w.device.ID, Device: true})       // not mine
	w.hub.Notify(t.Context(), watering.Change{AccountID: profile.AccountID, DeviceID: uuid.New(), Device: true}) // gone
	w.hub.Notify(t.Context(), watering.Change{AccountID: profile.AccountID, DeviceID: w.device.ID, Device: true, Commands: []uuid.UUID{command}})
	if e := expectEvent(t, events, "device"); e.data["id"] != w.device.ID.String() || len(e.data["zones"].([]any)) != 8 {
		t.Errorf("device %v", e.data)
	}
	if e := expectEvent(t, events, "command"); e.data["id"] != command.String() || e.data["status"] != "done" {
		t.Errorf("command %v", e.data)
	}
	w.hub.Shutdown()
	expectEnd(t, events)
}

func TestStreamEndsWithItsSession(t *testing.T) {
	times := calm
	times.Ping = 50 * time.Millisecond
	w := newStreamWorld(t, times)
	events := w.open(t)
	expectEvent(t, events, "snapshot")
	expectEvent(t, events, "ping")
	if w.sessions.asked.Load() != w.sid {
		t.Error("another session was checked")
	}
	w.sessions.ended.Store(true)
	expectEnd(t, events)
}

func TestStreamEndsAfterItsLife(t *testing.T) {
	times := calm
	times.Life = 100 * time.Millisecond
	w := newStreamWorld(t, times)
	events := w.open(t)
	expectEvent(t, events, "snapshot")
	expectEnd(t, events)
}

func TestStreamNeedsASession(t *testing.T) {
	w := newStreamWorld(t, calm)
	res, err := nhttp.Get(w.url)
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	if res.StatusCode != 401 {
		t.Errorf("status %d", res.StatusCode)
	}
}
