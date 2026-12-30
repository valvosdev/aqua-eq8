package watering_test

import (
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

func plan(name string) device.Plan {
	start := 6*60 + 30
	return device.Plan{Name: name, IsActive: true, StartMinute: &start, Days: device.EveryDay, PauseSeconds: 20, Steps: []device.Step{{ZoneNumber: 3, Seconds: 600}}}
}

func (w *world) set(slot int, p device.Plan) {
	w.t.Helper()
	s, err := w.SetSchedule(w.t.Context(), w.who, w.device.ID, slot, p)
	if err != nil {
		w.t.Fatal(err)
	}
	if s.Slot != slot || !s.Same(p) {
		w.t.Fatalf("got %+v", s)
	}
}

func (w *world) has(slot int, p device.Plan, connected bool) {
	w.t.Helper()
	err := w.HandleEvent(w.t.Context(), watering.Event{From: w.device.Address(), Zone: slot, Kind: watering.ScheduleReported,
		Schedule: &watering.ScheduleReport{Plan: p, TimeZone: "GMT0", Connected: connected}})
	if err != nil {
		w.t.Fatal(err)
	}
}

// synced has the device report four empty slots.
func (w *world) synced() {
	w.t.Helper()
	for slot := 1; slot <= device.ScheduleCount; slot++ {
		w.has(slot, device.Plan{Days: device.EveryDay}, true)
	}
	w.pass(0)
	w.expectSent() // confirmed before they were due
}

func (w *world) expectSaved(slot int, want bool) {
	w.t.Helper()
	d, err := w.Device(w.t.Context(), w.who, w.device.ID)
	if err != nil {
		w.t.Fatal(err)
	}
	if s := d.Schedule(slot); (s.SavedAt != nil) != want || (s.WaitingSince == nil) != want {
		w.t.Fatalf("schedule %d saved at %v, waiting since %v", slot, s.SavedAt, s.WaitingSince)
	}
}

func TestScheduleIsSentUntilTheDeviceHasIt(t *testing.T) {
	w := newWorld(t, 0)
	w.synced()

	w.set(2, plan("Lawn"))
	w.expectSaved(2, false)
	w.pass(0)
	w.expectSent("schedule 2 Lawn")
	w.pass(29 * time.Second)
	w.expectSent()
	w.pass(time.Second)
	w.expectSent("schedule 2 Lawn")
	w.has(2, device.Plan{Days: device.EveryDay}, false) // an answer to something earlier
	w.expectSaved(2, false)
	w.has(2, plan("Lawn"), false)
	w.expectSaved(2, true)
	w.pass(time.Hour)
	w.expectSent()

	d, err := w.Device(t.Context(), w.who, w.device.ID)
	if err != nil || !d.NextRunKnown || d.NextRun == nil || d.NextRun.Slot != 2 || d.NextRun.Name != "Lawn" {
		t.Fatalf("next run %+v, %v", d.NextRun, err)
	}
	all, err := w.Devices(t.Context(), w.who)
	if err != nil || len(all) != 1 || !reflect.DeepEqual(all[0].NextRun, d.NextRun) || len(all[0].Schedules) != device.ScheduleCount {
		t.Fatalf("in the list: %+v, %v", all, err)
	}

	w.set(2, plan("Lawn")) // the same again
	w.expectSaved(2, true)
	w.pass(time.Second)
	w.expectSent()
}

func TestScheduleForADeviceThatIsAway(t *testing.T) {
	w := newWorld(t, 0)
	w.synced()
	w.away = true
	w.set(1, plan("Lawn"))
	w.pass(time.Hour)
	w.expectSent()
	w.away = false
	for range 5 {
		w.pass(30 * time.Second)
	}
	w.expectSent("schedule 1 Lawn", "schedule 1 Lawn", "schedule 1 Lawn", "schedule 1 Lawn", "schedule 1 Lawn")
	w.pass(14 * time.Minute)
	w.expectSent()
	w.pass(time.Minute)
	w.expectSent("schedule 1 Lawn")

	w.has(1, device.Plan{Days: device.EveryDay}, true) // it is back
	w.pass(0)
	w.expectSent("schedule 1 Lawn")
}

func TestTheUsersPlanWins(t *testing.T) {
	w := newWorld(t, 0)
	w.synced()
	for _, connected := range []bool{true, false} {
		w.has(3, plan("Someone else"), connected)
		w.expectSaved(3, false)
		w.pass(0)
		w.expectSent("schedule 3 ")
		w.has(3, device.Plan{Days: device.EveryDay}, false)
		w.expectSaved(3, true)
	}
}

func TestOldSchedulesOnTheDevice(t *testing.T) {
	w := newWorld(t, 0)
	w.pass(time.Hour)
	w.expectSent() // older firmware reports nothing and keeps what it has

	w.set(1, plan("Lawn"))
	for range 10 {
		w.pass(time.Hour)
	}
	w.expectSent("schedule 1 Lawn", "schedule 1 Lawn", "schedule 1 Lawn", "schedule 1 Lawn", "schedule 1 Lawn")

	// New firmware reports. Then all slots become what the app shows.
	w.has(1, plan("Old"), true)
	w.pass(0)
	w.expectSent("schedule 1 Lawn", "schedule 2 ", "schedule 3 ", "schedule 4 ")
}

func TestScheduleRefusals(t *testing.T) {
	w := newWorld(t, 1)
	with := func(change func(*device.Plan)) device.Plan { p := plan("Lawn"); change(&p); return p }
	n := func(v int) *int { return &v }
	for name, tc := range map[string]struct {
		plan  device.Plan
		field string
	}{
		"long name":    {with(func(p *device.Plan) { p.Name = strings.Repeat("ă", 16) }), "name"},
		"no name":      {with(func(p *device.Plan) { p.Name = " " }), "name"},
		"zero byte":    {with(func(p *device.Plan) { p.Name = "a\x00" }), "name"},
		"late start":   {with(func(p *device.Plan) { p.StartMinute = n(1440) }), "start_time"},
		"no days":      {with(func(p *device.Plan) { p.Days = 0 }), "days"},
		"long pause":   {with(func(p *device.Plan) { p.PauseSeconds = 3601 }), "pause_seconds"},
		"nine steps":   {with(func(p *device.Plan) { p.Steps = make([]device.Step, 9) }), "steps"},
		"master":       {with(func(p *device.Plan) { p.Steps[0].ZoneNumber = 1 }), "steps"},
		"zone 9":       {with(func(p *device.Plan) { p.Steps[0].ZoneNumber = 9 }), "steps"},
		"no time":      {with(func(p *device.Plan) { p.Steps[0].Seconds = 0 }), "steps"},
		"over an hour": {with(func(p *device.Plan) { p.Steps[0].Seconds = 3601 }), "steps"},
	} {
		_, err := w.SetSchedule(t.Context(), w.who, w.device.ID, 1, tc.plan)
		var e *apperr.Error
		if !errors.Is(err, watering.ErrInvalidSchedule) || !errors.As(err, &e) || e.Details["field"] != tc.field {
			t.Errorf("%s: %v", name, err)
		}
	}
	for _, slot := range []int{0, 5} {
		if _, err := w.SetSchedule(t.Context(), w.who, w.device.ID, slot, plan("Lawn")); !errors.Is(err, watering.ErrScheduleNotFound) {
			t.Errorf("slot %d: %v", slot, err)
		}
	}
	member, stranger := w.who, w.who
	member.Roles = []string{"VIEWER"}
	stranger.AccountID = uuid.New()
	if _, err := w.SetSchedule(t.Context(), member, w.device.ID, 1, plan("Lawn")); !errors.Is(err, watering.ErrNotAllowed) {
		t.Errorf("viewer: %v", err)
	}
	if _, err := w.SetSchedule(t.Context(), stranger, w.device.ID, 1, plan("Lawn")); !errors.Is(err, watering.ErrDeviceNotFound) {
		t.Errorf("stranger: %v", err)
	}
	w.pass(time.Second)
	w.expectSent()

	w.set(1, device.Plan{}) // clearing needs nothing
}
