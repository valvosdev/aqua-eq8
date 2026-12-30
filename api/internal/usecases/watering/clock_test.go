package watering_test

import (
	"testing"
	"time"

	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

const london, newYork = "clock GMT0BST,M3.5.0/1,M10.5.0", "clock EST5EDT,M3.2.0,M11.1.0"

// moved puts the device in another time zone.
func (w *world) moved(zone string) {
	w.t.Helper()
	l := &device.Location{AccountID: w.who.AccountID, Name: "Home", TimeZone: zone}
	if err := w.places.AddLocation(w.t.Context(), l); err != nil {
		w.t.Fatal(err)
	}
	if err := w.places.MoveDevice(w.t.Context(), w.who.AccountID, w.device.ID, l.ID, w.now); err != nil {
		w.t.Fatal(err)
	}
}

// clock has the device report its time zone, together with an empty schedule.
func (w *world) clock(posix string, connected bool) {
	w.t.Helper()
	err := w.HandleEvent(w.t.Context(), watering.Event{From: w.device.Address(), Zone: 1, Kind: watering.ScheduleReported,
		Schedule: &watering.ScheduleReport{Plan: device.Plan{Days: device.EveryDay}, TimeZone: posix, Connected: connected}})
	if err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) expectWaiting(want bool) {
	w.t.Helper()
	d, err := w.Device(w.t.Context(), w.who, w.device.ID)
	if err != nil {
		w.t.Fatal(err)
	}
	if d.ClockWaiting() != want {
		w.t.Fatalf("waiting: %v, reported %v", !want, *d.TimeZone)
	}
}

func TestTimeZoneIsSentUntilTheDeviceHasIt(t *testing.T) {
	w := newWorld(t, 0)
	w.synced()
	w.moved("Europe/London")
	w.expectWaiting(true)
	w.pass(0)
	w.expectSent(london)
	w.clock("GMT0", false) // an answer to something earlier
	w.pass(29 * time.Second)
	w.expectSent()
	w.pass(time.Second)
	w.expectSent(london)
	w.clock(london[len("clock "):], false)
	w.expectWaiting(false)
	w.pass(time.Hour)
	w.expectSent()

	w.moved("Europe/Jersey") // the same clock
	w.expectWaiting(false)
	w.pass(0)
	w.expectSent()

	// It was set up by someone else, or lost its settings.
	w.clock("UTC0", true)
	w.expectWaiting(true)
	w.pass(0)
	w.expectSent(london)
}

func TestTimeZoneForADeviceThatIsAway(t *testing.T) {
	w := newWorld(t, 0)
	w.moved("Europe/London") // it never reported anything
	for range 10 {
		w.pass(time.Hour)
	}
	w.expectSent(london, london, london, london, london)

	w.clock("GMT0", true)
	w.pass(0)
	w.expectSent(london, "schedule 2 ", "schedule 3 ", "schedule 4 ") // the clock first
	w.moved("America/New_York")
	w.pass(0)
	w.expectSent(newYork)
}
