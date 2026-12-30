package watering_test

import (
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

// expectActivity compares the runs, newest first, each as "zone source user length".
func (w *world) expectActivity(want ...string) {
	w.t.Helper()
	d, err := w.Device(w.t.Context(), w.who, w.device.ID)
	if err != nil {
		w.t.Fatal(err)
	}
	var got []string
	for _, r := range d.Activity {
		who, length := "nobody", "open"
		if r.UserID != nil && *r.UserID == w.who.UserID && r.UserName != nil && *r.UserName != "" {
			who = "me"
		}
		if r.EndedAt != nil {
			length = r.EndedAt.Sub(r.StartedAt).String()
		}
		got = append(got, fmt.Sprintf("%d %s %s %s", r.ZoneNumber, r.Source, who, length))
	}
	if !slices.Equal(got, want) {
		w.t.Fatalf("activity %q, want %q", got, want)
	}
}

func TestActivity(t *testing.T) {
	w := newWorld(t, 0)
	w.expectActivity()

	w.start(3, 600)
	w.expectActivity() // the device hasn't said anything
	w.report(watering.ZoneOn, 3)
	w.report(watering.ZoneOn, 3) // delivered twice
	w.expectActivity("3 app me open")
	w.pass(time.Minute)
	w.report(watering.ZoneOn, 5) // a button
	w.pass(9 * time.Minute)
	w.report(watering.ZoneOff, 3)
	w.pass(time.Minute)
	w.report(watering.ZoneOff, 3)
	w.report(watering.ZoneOff, 6) // was never open
	w.expectActivity("5 controller nobody open", "3 app me 10m0s")
	w.report(watering.ZoneOff, 5)
	w.expectActivity("5 controller nobody 10m0s", "3 app me 10m0s")

	devices, err := w.Devices(t.Context(), w.who)
	if err != nil || len(devices) != 1 || len(devices[0].Activity) != 2 {
		t.Fatalf("the list has %+v, %v", devices, err)
	}
}

func TestActivityOfAStartThatWasGivenUp(t *testing.T) {
	w := newWorld(t, 0)
	c := w.start(3, 600)
	w.pass(5 * time.Second)
	w.expectCommand(c, device.Failed, device.NoAnswer)
	w.expectActivity()
	w.report(watering.ZoneOn, 3)
	w.expectActivity("3 app nobody open")
	w.pass(time.Second)
	w.report(watering.ZoneOff, 3)
	w.pass(time.Second)
	w.report(watering.ZoneOn, 3) // now nobody in the app asked for it
	w.expectActivity("3 controller nobody open", "3 app nobody 1s")
}

func TestActivityKeepsTheLastTenOfEachDevice(t *testing.T) {
	w := newWorld(t, 0)
	other, err := device.New(w.who.AccountID, device.Address{Tenant: "T", Device: "E"}, "Other", 0, 5)
	if err != nil {
		t.Fatal(err)
	}
	if err := w.store.AddDevice(t.Context(), other); err != nil {
		t.Fatal(err)
	}
	for i := range 12 {
		w.pass(time.Minute)
		w.report(watering.ZoneOn, 2)
		w.pass(time.Duration(i+1) * time.Second)
		w.report(watering.ZoneOff, 2)
	}
	if err := w.HandleEvent(t.Context(), watering.Event{From: other.Address(), Zone: 7, Kind: watering.ZoneOn}); err != nil {
		t.Fatal(err)
	}
	devices, err := w.Devices(t.Context(), w.who)
	if err != nil {
		t.Fatal(err)
	}
	seen, water := map[uuid.UUID][]device.ZoneRun{}, map[uuid.UUID]int{}
	for _, d := range devices {
		seen[d.ID] = d.Activity
		for _, day := range d.WaterDays {
			water[d.ID] += day.Seconds
		}
	}
	if water[w.device.ID] != 78 || water[other.ID] != 0 { // 1 + 2 + … + 12, so all twelve count
		t.Errorf("watered %v", water)
	}
	mine := seen[w.device.ID]
	if len(mine) != 10 || mine[0].EndedAt.Sub(mine[0].StartedAt) != 12*time.Second || mine[9].EndedAt.Sub(mine[9].StartedAt) != 3*time.Second {
		t.Errorf("%d runs: %+v", len(mine), mine)
	}
	if theirs := seen[other.ID]; len(theirs) != 1 || theirs[0].ZoneNumber != 7 {
		t.Errorf("the other device has %+v", theirs)
	}
}
