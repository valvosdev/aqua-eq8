package health

import (
	"context"
	"errors"
	"maps"
	"testing"
	"time"
)

func TestReady(t *testing.T) {
	up := func(context.Context) error { return nil }
	down := func(context.Context) error { return errors.New("refused") }
	hangs := func(ctx context.Context) error { <-ctx.Done(); return ctx.Err() }

	for name, tc := range map[string]struct {
		postgres, broker func(context.Context) error
		ready            bool
		status           map[string]string
	}{
		"all up":            {up, up, true, map[string]string{"postgres": "ok", "broker": "ok"}},
		"required down":     {down, up, false, map[string]string{"postgres": "down", "broker": "ok"}},
		"required hangs":    {hangs, up, false, map[string]string{"postgres": "down", "broker": "ok"}},
		"broker down":       {up, down, true, map[string]string{"postgres": "ok", "broker": "down"}},
		"broker not set up": {up, nil, true, map[string]string{"postgres": "ok", "broker": "not_configured"}},
	} {
		t.Run(name, func(t *testing.T) {
			s := NewService([]Check{{"postgres", true, tc.postgres}, {"broker", false, tc.broker}}, 50*time.Millisecond)
			ready, status := s.Ready(t.Context())
			if ready != tc.ready || !maps.Equal(status, tc.status) {
				t.Errorf("got %v %v, want %v %v", ready, status, tc.ready, tc.status)
			}
		})
	}
}
