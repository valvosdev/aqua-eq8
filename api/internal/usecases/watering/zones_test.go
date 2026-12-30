package watering_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

func TestRenameZones(t *testing.T) {
	w := newWorld(t, 1)
	w.running(3, 600)
	before := w.zone(3)
	w.news = nil
	long := strings.Repeat("ă", device.MaxZoneName)
	d, err := w.RenameZones(t.Context(), w.who, w.device.ID, map[int]string{1: "Pump", 3: " Front lawn ", 4: long})
	if err != nil {
		t.Fatal(err)
	}
	if d.Zone(1).Name != "Pump" || d.Zone(3).Name != "Front lawn" || d.Zone(4).Name != long || d.Zone(2).Name != "Zone 2" {
		t.Errorf("%+v", d.Zones)
	}
	w.expectNews(watering.Change{Device: true})
	w.expectSent()
	if after := w.zone(3); after.State != device.On || !after.CloseAt.Equal(*before.CloseAt) {
		t.Errorf("the watering changed: %+v", after)
	}

	if _, err := w.RenameZones(t.Context(), w.who, w.device.ID, map[int]string{3: "", 4: long}); err != nil || w.zone(3).Name != "Zone 3" {
		t.Errorf("%v, %q", err, w.zone(3).Name)
	}
	w.news = nil
	if _, err := w.RenameZones(t.Context(), w.who, w.device.ID, map[int]string{3: "Zone 3"}); err != nil {
		t.Error(err)
	}
	w.expectNews() // nothing changed

	viewer, stranger := w.who, w.who
	viewer.Roles = []string{"VIEWER"}
	stranger.AccountID = uuid.New()
	for _, tc := range []struct {
		who    watering.Caller
		number int
		name   string
		want   error
	}{
		{w.who, 5, long + "x", watering.ErrInvalidZoneName},
		{w.who, 5, "a\nb", watering.ErrInvalidZoneName},
		{w.who, 9, "x", watering.ErrZoneNotFound},
		{viewer, 5, "x", watering.ErrNotAllowed},
		{stranger, 5, "x", watering.ErrDeviceNotFound},
	} {
		_, err := w.RenameZones(t.Context(), tc.who, w.device.ID, map[int]string{2: "Roses", tc.number: tc.name})
		if !errors.Is(err, tc.want) {
			t.Errorf("%d %q: %v, want %v", tc.number, tc.name, err, tc.want)
		}
	}
	if w.zone(2).Name != "Zone 2" {
		t.Error("one name was saved although another was refused")
	}
}
