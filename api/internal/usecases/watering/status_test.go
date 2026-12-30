package watering_test

import (
	"testing"
	"time"

	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

func TestStatus(t *testing.T) {
	w := newWorld(t, 0)
	begin := w.now
	hear := func(online bool) {
		t.Helper()
		if err := w.HandleEvent(t.Context(), watering.Event{From: w.device.Address(), Kind: watering.StatusReported, Online: online}); err != nil {
			t.Fatal(err)
		}
	}
	expect := func(online bool, seen time.Duration) {
		t.Helper()
		d, err := w.Device(t.Context(), w.who, w.device.ID)
		if err != nil || d.Online == nil || *d.Online != online || (seen < 0) != (d.LastSeenAt == nil) || seen >= 0 && !d.LastSeenAt.Equal(begin.Add(seen)) {
			t.Errorf("online %v, seen %v, %v; want %v after %v", d.Online, d.LastSeenAt, err, online, seen)
		}
	}
	if d, err := w.Device(t.Context(), w.who, w.device.ID); err != nil || d.Online != nil {
		t.Fatalf("known before anything was heard: %v %v", d.Online, err)
	}
	hear(false) // it went before this API existed, and nobody knows when
	expect(false, -1)
	w.pass(time.Minute)
	hear(true)
	expect(true, time.Minute)
	w.pass(time.Minute)
	hear(false)
	expect(false, 2*time.Minute)
	w.pass(time.Minute)
	hear(false) // the API started again
	expect(false, 2*time.Minute)
}
