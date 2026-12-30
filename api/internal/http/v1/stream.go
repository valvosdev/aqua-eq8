package v1

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	nhttp "net/http"
	"time"

	"github.com/labstack/echo/v5"
	khttp "github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/internal/http"
	"github.com/valvosdev/aqua-eq8/api/internal/realtime"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

// StreamTimes are how a stream is kept alive.
type StreamTimes struct {
	// Ping keeps proxies from closing the stream and tells the client that it is alive.
	Ping time.Duration
	// Life ends the stream, so that the client comes back with a fresh access token.
	Life time.Duration
	// Write is how long a client may take to accept data.
	Write time.Duration
}

var DefaultStreamTimes = StreamTimes{Ping: 25 * time.Second, Life: 10 * time.Minute, Write: 10 * time.Second}

// StreamHandler sends an account's changes as they happen, as Server-Sent Events.
type StreamHandler struct {
	service  watering.Service
	hub      *realtime.Hub
	sessions khttp.SessionChecker
	times    StreamTimes
}

func NewStreamHandler(s watering.Service, hub *realtime.Hub, sessions khttp.SessionChecker, times StreamTimes) *StreamHandler {
	return &StreamHandler{service: s, hub: hub, sessions: sessions, times: times}
}

func (h *StreamHandler) RegisterRoutes(groups http.RouterGroups) {
	groups.Protected.GET("/stream", h.Stream)
}

// Stream returns nil once it has begun: the status is sent, and the client connects again whatever the reason.
func (h *StreamHandler) Stream(c *echo.Context) error {
	ctx := c.Request().Context()
	who, err := caller(c)
	if err != nil {
		return err
	}
	meta, _ := khttp.UserMetadataFromContext(ctx)

	// Watch first and read afterwards, so no change falls in between.
	sub := h.hub.Subscribe(who.AccountID, who.UserID)
	defer sub.Close()
	first, err := h.snapshot(ctx, who)
	if err != nil {
		return err
	}

	w := c.Response()
	rc := nhttp.NewResponseController(w)
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Accel-Buffering", "no") // nginx would collect the events otherwise
	w.WriteHeader(nhttp.StatusOK)

	send := func(event string, body any) error {
		data, err := json.Marshal(body)
		if err != nil {
			return err
		}
		if err := rc.SetWriteDeadline(time.Now().Add(h.times.Write)); err != nil && !errors.Is(err, nhttp.ErrNotSupported) {
			return err
		}
		if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, data); err != nil {
			return err
		}
		return rc.Flush()
	}
	if send("snapshot", first) != nil {
		return nil
	}

	ping := time.NewTicker(h.times.Ping)
	defer ping.Stop()
	end := time.NewTimer(h.times.Life)
	defer end.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-sub.Ended:
			return nil
		case <-end.C:
			return nil
		case <-ping.C:
			// The access token lives on after its session, so an open stream checks as every request does.
			if h.sessions.CheckSession(ctx, meta.UserID, meta.SessionID, meta.IssuedAt) != nil {
				return nil
			}
			if send("ping", struct{}{}) != nil {
				return nil
			}
		case <-sub.C:
			if err := h.sendNews(ctx, who, sub.Take(), send); err != nil {
				if ctx.Err() == nil {
					c.Logger().WarnContext(ctx, "stream ended", "error", err)
				}
				return nil
			}
		}
	}
}

func (h *StreamHandler) snapshot(ctx context.Context, who watering.Caller) (any, error) {
	devices, err := h.service.Devices(ctx, who)
	if err != nil {
		return nil, err
	}
	return devicesBody(devices), nil
}

// sendNews reads what changed and sends its current state. The device comes before the command: whoever waits for a
// command then already knows the zone's new state.
func (h *StreamHandler) sendNews(ctx context.Context, who watering.Caller, news realtime.News, send func(string, any) error) error {
	if news.All {
		all, err := h.snapshot(ctx, who)
		if err != nil {
			return err
		}
		if err := send("snapshot", all); err != nil {
			return err
		}
	} else {
		for _, id := range news.Devices {
			d, err := h.service.Device(ctx, who, id)
			if errors.Is(err, watering.ErrDeviceNotFound) {
				continue
			} else if err != nil {
				return err
			}
			if err := send("device", deviceBody(d)); err != nil {
				return err
			}
		}
	}
	for _, id := range news.Commands {
		cmd, err := h.service.Command(ctx, who, id)
		if errors.Is(err, watering.ErrCommandNotFound) {
			continue
		} else if err != nil {
			return err
		}
		if err := send("command", commandBody(cmd)); err != nil {
			return err
		}
	}
	return nil
}
