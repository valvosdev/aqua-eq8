package watering_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/storage/postgres"
	"github.com/valvosdev/aqua-eq8/api/internal/testutil/dbtest"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

// world is the service with a real database, a clock that moves only when told, and a broker that writes down what it gets.
type world struct {
	*watering.ServiceImpl
	t      *testing.T
	store  *postgres.WateringStore
	places *postgres.LocationStore
	who    watering.Caller
	device *device.Device

	mu   sync.Mutex
	now  time.Time
	sent []string
	news []watering.Change
	fail error
	// away is a broker without a connection.
	away bool
	// onSend runs before a message is accepted.
	onSend func()
}

func newWorld(t *testing.T, master int) *world {
	t.Parallel()
	db := dbtest.Open(t)
	w := &world{t: t, store: postgres.NewWateringStore(db), places: postgres.NewLocationStore(db), now: time.Now().Truncate(time.Second)}
	w.who.UserID, w.who.AccountID = dbtest.AddOwner(t, db)
	w.who.Roles = []string{"OWNER"}
	var err error
	if w.device, err = device.New(w.who.AccountID, device.Address{Tenant: "T", Device: "D"}, "Garden", master, 5); err != nil {
		t.Fatal(err)
	}
	if err := w.store.AddDevice(t.Context(), w.device); err != nil {
		t.Fatal(err)
	}
	w.ServiceImpl = w.restarted()
	return w
}

// restarted is the service as after a restart of the API: only the database is left.
func (w *world) restarted() *watering.ServiceImpl {
	return watering.NewService(w.store, w, w, logging.New(&bytes.Buffer{}, "error"), func() time.Time {
		w.mu.Lock()
		defer w.mu.Unlock()
		return w.now
	})
}

func (w *world) SetTimeZone(_ context.Context, _ device.Address, posix string) error {
	return w.record("clock %s", posix)
}

func (w *world) record(format string, args ...any) error {
	if w.onSend != nil {
		w.onSend()
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.fail != nil {
		return w.fail
	}
	w.sent = append(w.sent, fmt.Sprintf(format, args...))
	return nil
}

func (w *world) Notify(_ context.Context, c watering.Change) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.news = append(w.news, c)
}

// expectNews compares what was announced since the last call: whether the device changed, and which commands.
func (w *world) expectNews(want ...watering.Change) {
	w.t.Helper()
	w.mu.Lock()
	defer w.mu.Unlock()
	for i := range want {
		want[i].AccountID, want[i].DeviceID = w.who.AccountID, w.device.ID
	}
	if !reflect.DeepEqual(w.news, want) {
		w.t.Fatalf("announced %+v, want %+v", w.news, want)
	}
	w.news = nil
}

func (w *world) Connected() bool { return !w.away }

func (w *world) SwitchZone(_ context.Context, to device.Address, zone int, on bool) error {
	return w.record("%s/%s zone %d %v", to.Tenant, to.Device, zone, on)
}

func (w *world) SendSchedule(_ context.Context, to device.Address, slot int, p device.Plan) error {
	return w.record("schedule %d %s", slot, p.Name)
}

func (w *world) StopSchedules(context.Context, device.Address) error {
	return w.record("stop schedules")
}

// expectSent compares what was sent since the last call.
func (w *world) expectSent(want ...string) {
	w.t.Helper()
	w.mu.Lock()
	defer w.mu.Unlock()
	if !slices.Equal(w.sent, want) {
		w.t.Fatalf("sent %q, want %q", w.sent, want)
	}
	w.sent = nil
}

// pass moves the clock and lets the service do what is due.
func (w *world) pass(d time.Duration) {
	w.t.Helper()
	w.mu.Lock()
	w.now = w.now.Add(d)
	w.mu.Unlock()
	if err := w.Tidy(w.t.Context()); err != nil {
		w.t.Fatal(err)
	}
	w.WaitFor(w.device.ID)
}

func (w *world) report(kind watering.EventKind, zone int) {
	w.t.Helper()
	if err := w.HandleEvent(w.t.Context(), watering.Event{From: w.device.Address(), Zone: zone, Kind: kind}); err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) start(zone, seconds int) *device.Command {
	w.t.Helper()
	c, err := w.Start(w.t.Context(), w.who, w.device.ID, zone, seconds, "")
	if err != nil {
		w.t.Fatal(err)
	}
	if c.Status != device.Sent {
		w.t.Fatalf("status %s", c.Status)
	}
	return c
}

// running starts a zone and has the device confirm it.
func (w *world) running(zone, seconds int) {
	w.t.Helper()
	w.start(zone, seconds)
	w.report(watering.ZoneOn, zone)
	w.sent = nil
}

func (w *world) expectCommand(c *device.Command, status device.Status, reason string) {
	w.t.Helper()
	got, err := w.Command(w.t.Context(), w.who, c.ID)
	if err != nil {
		w.t.Fatal(err)
	}
	r := ""
	if got.Reason != nil {
		r = *got.Reason
	}
	if got.Status != status || r != reason || (got.SettledAt != nil) != (status == device.Done || status == device.Failed) {
		w.t.Fatalf("command is %s %q, settled %v; want %s %q", got.Status, r, got.SettledAt, status, reason)
	}
}

func (w *world) zone(n int) *device.Zone {
	w.t.Helper()
	d, err := w.Device(w.t.Context(), w.who, w.device.ID)
	if err != nil {
		w.t.Fatal(err)
	}
	return d.Zone(n)
}

func (w *world) expectState(n int, want device.State) {
	w.t.Helper()
	if got := w.zone(n).State; got != want {
		w.t.Fatalf("zone %d is %s, want %s", n, got, want)
	}
}

func TestStartIsConfirmedAndEndsByItself(t *testing.T) {
	w := newWorld(t, 0)
	c := w.start(3, 600)
	w.expectSent("T/D zone 3 true")
	w.expectState(3, device.Off) // only the device may say that it is on

	w.report(watering.ZoneOn, 3)
	w.expectCommand(c, device.Done, "")
	w.expectState(3, device.On)
	if end := w.zone(3).EndsAt; end == nil || !end.Equal(w.now.Add(600*time.Second)) {
		t.Fatalf("ends at %v", end)
	}

	w.pass(599 * time.Second)
	w.expectSent()
	w.pass(time.Second)
	w.expectSent("T/D zone 3 false")
	w.report(watering.ZoneOff, 3)
	w.pass(time.Hour)
	w.expectSent()
	if z := w.zone(3); z.State != device.Off || z.EndsAt != nil || z.CloseAt != nil {
		t.Fatalf("after closing: %+v", z)
	}
}

func TestClosingIsRepeatedAcrossARestart(t *testing.T) {
	w := newWorld(t, 0)
	w.running(3, 60)
	w.ServiceImpl = w.restarted()
	w.pass(60 * time.Second)
	w.expectSent("T/D zone 3 false")
	w.pass(29 * time.Second)
	w.expectSent()
	w.pass(time.Second)
	w.expectSent("T/D zone 3 false")

	w.fail = errors.New("broker away")
	w.pass(30 * time.Second)
	w.fail = nil
	w.pass(30 * time.Second)
	w.expectSent("T/D zone 3 false")

	w.away = true
	w.pass(30 * time.Second)
	w.expectSent()
	w.away = false
	w.pass(time.Second) // no waiting for the next round
	w.expectSent("T/D zone 3 false")

	w.pass(3 * time.Hour) // given up, and the state stays what the device said last
	w.expectSent()
	w.expectState(3, device.On)
}

func TestNoAnswerToAStartClosesTheZone(t *testing.T) {
	w := newWorld(t, 1) // the master adds its 5 seconds
	c := w.start(3, 600)
	w.expectSent("T/D zone 3 true")
	w.pass(9 * time.Second)
	w.expectCommand(c, device.Sent, "")
	w.pass(time.Second)
	w.expectCommand(c, device.Failed, device.NoAnswer)
	w.expectSent("T/D zone 3 false")

	w.report(watering.ZoneOn, 3) // it did open, only late
	w.expectCommand(c, device.Failed, device.NoAnswer)
	w.expectState(3, device.On)
	w.pass(30 * time.Second)
	w.expectSent("T/D zone 3 false")
	w.report(watering.ZoneOff, 3)
	w.pass(time.Hour)
	w.expectSent()
}

func TestBrokerAway(t *testing.T) {
	w := newWorld(t, 0)
	w.fail = errors.New("broker away")
	if _, err := w.Start(t.Context(), w.who, w.device.ID, 3, 600, "k"); !errors.Is(err, watering.ErrBrokerUnavailable) {
		t.Fatal(err)
	}
	w.fail = nil
	w.pass(0) // the message may have arrived all the same
	w.expectSent("T/D zone 3 false")
	c, err := w.Start(t.Context(), w.who, w.device.ID, 3, 600, "k")
	if err != nil || c.Status != device.Failed || *c.Reason != device.BrokerUnavailable {
		t.Fatalf("%+v %v", c, err)
	}
	w.expectSent()
}

func TestDeviceAnswersBeforeTheBroker(t *testing.T) {
	w := newWorld(t, 0)
	w.onSend = func() { w.report(watering.ZoneOn, 3) }
	c := w.start(3, 600)
	w.expectCommand(c, device.Done, "")

	// The same, but the broker's own answer never comes: the caller is told that it failed, so the water stops.
	w.onSend = func() { w.report(watering.ZoneOn, 4) }
	w.fail = errors.New("timeout")
	if _, err := w.Start(t.Context(), w.who, w.device.ID, 4, 600, ""); !errors.Is(err, watering.ErrBrokerUnavailable) {
		t.Fatal(err)
	}
	w.onSend, w.fail, w.sent = nil, nil, nil
	w.pass(0)
	w.expectSent("T/D zone 4 false")
}

func TestStop(t *testing.T) {
	w := newWorld(t, 1)
	w.running(3, 600)
	c, err := w.Stop(t.Context(), w.who, w.device.ID, 3, "")
	if err != nil {
		t.Fatal(err)
	}
	w.expectSent("T/D zone 3 false")
	w.expectState(3, device.On)
	w.report(watering.ZoneOff, 3)
	w.expectCommand(c, device.Done, "")
	w.expectState(3, device.Off)

	// Without an answer it is sent again.
	w.running(3, 600)
	if c, err = w.Stop(t.Context(), w.who, w.device.ID, 3, ""); err != nil {
		t.Fatal(err)
	}
	w.expectSent("T/D zone 3 false")
	w.pass(5 * time.Second)
	w.expectCommand(c, device.Failed, device.NoAnswer)
	w.expectSent("T/D zone 3 false")
}

func TestStopWhileTheMasterOpens(t *testing.T) {
	w := newWorld(t, 1)
	start := w.start(3, 600)
	other := w.start(4, 600)
	if _, err := w.Stop(t.Context(), w.who, w.device.ID, 3, ""); err != nil {
		t.Fatal(err)
	}
	w.expectCommand(start, device.Failed, device.Superseded)
	w.expectCommand(other, device.Sent, "")

	// Started again before the answer to "off" is here: that answer must not take the new closing time away.
	w.start(3, 60)
	w.report(watering.ZoneOff, 3)
	if w.zone(3).CloseAt == nil {
		t.Fatal("nothing would close zone 3")
	}
	w.report(watering.ZoneOn, 3)
	w.sent = nil
	w.pass(60 * time.Second)
	if !slices.Contains(w.sent, "T/D zone 3 false") {
		t.Fatalf("sent %q", w.sent)
	}
}

func TestStopAll(t *testing.T) {
	w := newWorld(t, 1)
	w.running(3, 600)
	waiting := w.start(4, 600)
	w.report(watering.ZoneOn, 5) // by a button or a schedule
	if w.zone(5).EndsAt != nil {
		t.Error("an end nobody asked for")
	}
	w.sent = nil

	c, err := w.StopAll(t.Context(), w.who, w.device.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"stop schedules"}
	for n := 1; n <= 8; n++ {
		want = append(want, fmt.Sprintf("T/D zone %d false", n))
	}
	w.expectSent(want...)
	w.expectCommand(waiting, device.Failed, device.Superseded)
	for n := 2; n <= 8; n++ {
		w.expectCommand(c, device.Sent, "")
		w.report(watering.ZoneOff, n)
	}
	w.expectCommand(c, device.Done, "")
	w.pass(time.Hour)
	w.expectSent()
}

func TestStopAllWithoutAnswerKeepsClosing(t *testing.T) {
	w := newWorld(t, 1)
	w.running(3, 600)
	w.start(4, 600) // waits for the master, so it isn't on yet but will be
	c, err := w.StopAll(t.Context(), w.who, w.device.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	w.sent = nil
	w.pass(5 * time.Second)
	w.expectCommand(c, device.Failed, device.NoAnswer)
	w.expectSent("T/D zone 3 false", "T/D zone 4 false")
}

func TestRefusals(t *testing.T) {
	w := newWorld(t, 1)
	w.running(2, 600)
	w.start(3, 600)
	w.sent = nil
	viewer, stranger := w.who, w.who
	viewer.Roles, stranger.AccountID = []string{"VIEWER"}, uuid.New()
	for name, tc := range map[string]struct {
		who           watering.Caller
		zone, seconds int
		key           string
		want          error
	}{
		"on already":      {w.who, 2, 600, "", watering.ErrAlreadyOn},
		"starting":        {w.who, 3, 600, "", watering.ErrStarting},
		"master":          {w.who, 1, 600, "", watering.ErrIsMaster},
		"no such zone":    {w.who, 9, 600, "", watering.ErrZoneNotFound},
		"zone 0":          {w.who, 0, 600, "", watering.ErrZoneNotFound},
		"no time":         {w.who, 4, 0, "", watering.ErrInvalidDuration},
		"negative time":   {w.who, 4, -1, "", watering.ErrInvalidDuration},
		"too long":        {w.who, 4, 3601, "", watering.ErrInvalidDuration},
		"long key":        {w.who, 4, 600, strings.Repeat("k", 101), watering.ErrInvalidKey},
		"viewer":          {viewer, 4, 600, "", watering.ErrNotAllowed},
		"another account": {stranger, 4, 600, "", watering.ErrDeviceNotFound},
	} {
		if _, err := w.Start(t.Context(), tc.who, w.device.ID, tc.zone, tc.seconds, tc.key); !errors.Is(err, tc.want) {
			t.Errorf("%s: %v, want %v", name, err, tc.want)
		}
	}
	w.expectSent()
}

func TestAnotherAccountSeesNothing(t *testing.T) {
	w := newWorld(t, 0)
	c := w.start(3, 600)
	stranger := w.who
	stranger.AccountID = uuid.New()
	if list, err := w.Devices(t.Context(), stranger); err != nil || len(list) != 0 {
		t.Errorf("list: %v %v", list, err)
	}
	if _, err := w.Device(t.Context(), stranger, w.device.ID); !errors.Is(err, watering.ErrDeviceNotFound) {
		t.Errorf("device: %v", err)
	}
	if _, err := w.Command(t.Context(), stranger, c.ID); !errors.Is(err, watering.ErrCommandNotFound) {
		t.Errorf("command: %v", err)
	}
	if _, err := w.Stop(t.Context(), stranger, w.device.ID, 3, ""); !errors.Is(err, watering.ErrDeviceNotFound) {
		t.Errorf("stop: %v", err)
	}
	if _, err := w.StopAll(t.Context(), stranger, w.device.ID, ""); !errors.Is(err, watering.ErrDeviceNotFound) {
		t.Errorf("stop all: %v", err)
	}
	w.expectSent("T/D zone 3 true")
}

func TestSameKeySendsOnce(t *testing.T) {
	w := newWorld(t, 0)
	var wg sync.WaitGroup
	ids := make([]uuid.UUID, 5)
	for i := range ids {
		wg.Go(func() {
			if c, err := w.Start(t.Context(), w.who, w.device.ID, 3, 600, "tap-1"); err != nil {
				t.Error(err)
			} else {
				ids[i] = c.ID
			}
		})
	}
	wg.Wait()
	if len(slices.Compact(ids)) != 1 {
		t.Errorf("different commands: %v", ids)
	}
	w.expectSent("T/D zone 3 true")
	if _, err := w.Start(t.Context(), w.who, w.device.ID, 4, 600, "tap-1"); !errors.Is(err, watering.ErrKeyReused) {
		t.Error(err)
	}
}

func TestOrderAndFullLane(t *testing.T) {
	w := newWorld(t, 0)
	release, first := make(chan struct{}), make(chan struct{})
	var once sync.Once
	w.onSend = func() { once.Do(func() { close(first); <-release }) }

	var wg sync.WaitGroup
	wg.Go(func() { _, _ = w.Start(t.Context(), w.who, w.device.ID, 1, 600, "") })
	<-first
	var busy int
	var mu sync.Mutex
	for range 20 { // one is being sent, 16 may wait, 4 are too many
		wg.Go(func() {
			if _, err := w.Stop(t.Context(), w.who, w.device.ID, 1, ""); errors.Is(err, watering.ErrDeviceBusy) {
				mu.Lock()
				busy++
				mu.Unlock()
			} else if err != nil {
				t.Error(err)
			}
		})
	}
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		mu.Lock()
		n := busy
		mu.Unlock()
		if n == 4 {
			break
		}
	}
	close(release)
	wg.Wait()
	if busy != 4 || len(w.sent) != 17 || w.sent[0] != "T/D zone 1 true" {
		t.Errorf("%d busy, sent %d: %q", busy, len(w.sent), w.sent)
	}
}

func TestAStartThatWaitedTooLongIsNotSent(t *testing.T) {
	w := newWorld(t, 0)
	release, first := make(chan struct{}), make(chan struct{})
	var once sync.Once
	w.onSend = func() { once.Do(func() { close(first); <-release }) }
	var wg sync.WaitGroup
	wg.Go(func() { _, _ = w.Stop(t.Context(), w.who, w.device.ID, 1, "") })
	<-first
	wg.Go(func() {
		if _, err := w.Start(t.Context(), w.who, w.device.ID, 2, 600, ""); !errors.Is(err, watering.ErrDeviceBusy) {
			t.Errorf("err = %v", err)
		}
	})
	time.Sleep(300 * time.Millisecond) // until it waits in the lane
	w.mu.Lock()
	w.now = w.now.Add(6 * time.Second)
	w.mu.Unlock()
	close(release)
	wg.Wait()
	w.expectSent("T/D zone 1 false")
}

func TestMasterChangeAndUnknownDevice(t *testing.T) {
	w := newWorld(t, 1)
	w.report(watering.MasterChanged, 2)
	if w.zone(1).IsMaster || !w.zone(2).IsMaster {
		t.Error("the master is still zone 1")
	}
	w.report(watering.MasterChanged, 0)
	if w.zone(2).IsMaster {
		t.Error("zone 2 is still the master")
	}
	if err := w.HandleEvent(t.Context(), watering.Event{From: device.Address{Tenant: "T", Device: "X"}, Zone: 1, Kind: watering.ZoneOn}); err != nil {
		t.Error(err)
	}
}

func TestChangesAreAnnounced(t *testing.T) {
	w := newWorld(t, 0)
	c := w.start(3, 600)
	only := []uuid.UUID{c.ID}
	w.expectNews(watering.Change{Device: true, Commands: only}, watering.Change{Commands: only}) // saved, then sent
	w.report(watering.ZoneOn, 3)
	w.expectNews(watering.Change{Device: true, Commands: only})
	w.report(watering.ZoneOn, 5) // a button
	w.expectNews(watering.Change{Device: true})

	if _, err := w.Start(t.Context(), w.who, w.device.ID, 3, 600, ""); !errors.Is(err, watering.ErrAlreadyOn) {
		t.Fatal(err)
	}
	w.pass(time.Second)
	w.expectNews()

	c = w.start(4, 600)
	w.news = nil
	w.pass(5 * time.Second)
	w.expectNews(watering.Change{Device: true, Commands: []uuid.UUID{c.ID}}) // no answer
}
