package mqtt_test

import (
	"context"
	"io"
	"net"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/mqtt"
	"github.com/valvosdev/aqua-eq8/api/internal/simdevice"
	"github.com/valvosdev/aqua-eq8/api/internal/storage/postgres"
	"github.com/valvosdev/aqua-eq8/api/internal/testutil/dbtest"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/locations"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

func broker(t *testing.T) mqtt.Options {
	t.Helper()
	address, certs := os.Getenv("AQUA_TEST_MQTT_ADDRESS"), os.Getenv("AQUA_TEST_MQTT_CERTS")
	if address == "" || certs == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("AQUA_TEST_MQTT_ADDRESS and AQUA_TEST_MQTT_CERTS are not set")
		}
		t.Skip("AQUA_TEST_MQTT_ADDRESS is not set; use `make test`")
	}
	file := func(name string) string { return filepath.Join(certs, name) }
	return mqtt.Options{Address: address, CAFile: file("ca.crt"), CertFile: file("client.crt"), KeyFile: file("client.key"), ClientID: "test-" + uuid.NewString()}
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatalf("still not: %s", what)
}

type silent struct{}

func (silent) Notify(context.Context, watering.Change) {}

// system is everything but HTTP: database, service, gateway, a real broker and a simulated device.
type system struct {
	places locations.Service
	*watering.ServiceImpl
	who    watering.Caller
	device *device.Device
	sim    *simdevice.Device
	// unplug switches the simulated device off.
	unplug context.CancelFunc
}

func newSystem(t *testing.T, api mqtt.Options, master int, delay time.Duration) *system {
	t.Helper()
	db := dbtest.Open(t)
	store, logger := postgres.NewWateringStore(db), logging.New(io.Discard, "error")
	s := &system{}
	s.who.UserID, s.who.AccountID = dbtest.AddOwner(t, db)
	s.who.Roles = []string{"OWNER"}
	address := device.Address{Tenant: "test", Device: uuid.NewString()}
	var err error
	if s.device, err = device.New(s.who.AccountID, address, "Garden", master, int(delay/time.Second)); err != nil {
		t.Fatal(err)
	}
	if err := store.AddDevice(t.Context(), s.device); err != nil {
		t.Fatal(err)
	}
	gateway := mqtt.NewGateway(api, uuid.NewString(), logger) // its own group: other tests must not take the events
	s.places = locations.NewService(postgres.NewLocationStore(db), silent{}, time.Now)
	s.ServiceImpl = watering.NewService(store, gateway, silent{}, logger, time.Now)
	if err := gateway.Start(s.HandleEvent); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	var wg sync.WaitGroup
	wg.Go(func() { s.Run(ctx, 100*time.Millisecond) })
	t.Cleanup(func() {
		cancel()
		wg.Wait()
		stop, done := context.WithTimeout(context.Background(), 10*time.Second)
		defer done()
		if err := s.Close(stop); err != nil {
			t.Error(err)
		}
		if err := gateway.Stop(stop); err != nil {
			t.Error(err)
		}
	})
	plugged, unplug := context.WithCancel(ctx)
	s.unplug = unplug
	if s.sim, err = simdevice.Start(plugged, broker(t), simdevice.Options{Tenant: address.Tenant, Device: address.Device, Master: master, MasterDelay: delay}, logger); err != nil {
		t.Fatal(err)
	}
	eventually(t, "connected", func() bool { return gateway.Connected() && s.sim.Connected() })
	return s
}

func (s *system) state(t *testing.T, zone int) device.State {
	t.Helper()
	d, err := s.Device(t.Context(), s.who, s.device.ID)
	if err != nil {
		t.Fatal(err)
	}
	return d.Zone(zone).State
}

func (s *system) status(t *testing.T, c *device.Command) device.Status {
	t.Helper()
	got, err := s.Command(t.Context(), s.who, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	return got.Status
}

func TestThroughARealBroker(t *testing.T) {
	t.Parallel()
	s := newSystem(t, broker(t), 1, time.Second)
	c, err := s.Start(t.Context(), s.who, s.device.ID, 3, 2, "")
	if err != nil {
		t.Fatal(err)
	}
	if s.state(t, 3) != device.Off {
		t.Error("on before the device said so")
	}
	eventually(t, "started", func() bool { return s.status(t, c) == device.Done })
	if !s.sim.IsOn(3) || s.state(t, 3) != device.On {
		t.Error("zone 3 isn't on")
	}
	opened := time.Now()
	eventually(t, "closed by itself", func() bool { return !s.sim.IsOn(3) && s.state(t, 3) == device.Off })
	if took := time.Since(opened); took < 1500*time.Millisecond || took > 4*time.Second {
		t.Errorf("closed after %v, want 2 s", took)
	}

	for _, zone := range []int{4, 5} {
		if _, err := s.Start(t.Context(), s.who, s.device.ID, zone, 600, ""); err != nil {
			t.Fatal(err)
		}
	}
	eventually(t, "both on", func() bool { return s.sim.IsOn(4) && s.sim.IsOn(5) })
	if c, err = s.StopAll(t.Context(), s.who, s.device.ID, ""); err != nil {
		t.Fatal(err)
	}
	eventually(t, "all stopped", func() bool { return s.status(t, c) == device.Done })
	if s.sim.IsOn(4) || s.sim.IsOn(5) {
		t.Error("a zone is still on")
	}
}

func TestOnlineAndOffline(t *testing.T) {
	t.Parallel()
	s := newSystem(t, broker(t), 0, 0)
	online := func(want bool) func() bool {
		return func() bool {
			d, err := s.Device(t.Context(), s.who, s.device.ID)
			return err == nil && d.Online != nil && *d.Online == want && d.LastSeenAt != nil
		}
	}
	eventually(t, "online", online(true))
	s.unplug()
	eventually(t, "offline", online(false))

	// An API that wasn't running then hears it when it starts.
	heard := make(chan bool, 8)
	late := mqtt.NewGateway(broker(t), uuid.NewString(), logging.New(io.Discard, "error"))
	if err := late.Start(func(_ context.Context, e watering.Event) error {
		if e.From == s.device.Address() && e.Kind == watering.StatusReported {
			heard <- e.Online
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = late.Stop(context.Background()) })
	select {
	case isOnline := <-heard:
		if isOnline {
			t.Error("heard that it is online")
		}
	case <-time.After(10 * time.Second):
		t.Error("heard nothing")
	}
}

func TestTimeZoneOfTheLocation(t *testing.T) {
	t.Parallel()
	s := newSystem(t, broker(t), 0, 0)
	clock := func(posix string) func() bool {
		return func() bool {
			d, err := s.Device(t.Context(), s.who, s.device.ID)
			return err == nil && d.TimeZone != nil && *d.TimeZone == posix && !d.ClockWaiting()
		}
	}
	eventually(t, "reported", clock(""))
	in := locations.Input{Name: "Home", TimeZone: "Europe/London"}
	l, err := s.places.Add(t.Context(), s.who, in)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.places.Move(t.Context(), s.who, s.device.ID, l.ID); err != nil {
		t.Fatal(err)
	}
	eventually(t, "London", clock("GMT0BST,M3.5.0/1,M10.5.0"))
	in.TimeZone = "America/New_York"
	if _, err := s.places.Change(t.Context(), s.who, l.ID, in); err != nil {
		t.Fatal(err)
	}
	eventually(t, "New York", clock("EST5EDT,M3.2.0,M11.1.0"))
}

func TestDeviceThatIsOff(t *testing.T) {
	t.Parallel()
	s := newSystem(t, broker(t), 0, 0)
	s.sim.Ignore(true)
	c, err := s.Start(t.Context(), s.who, s.device.ID, 3, 600, "")
	if err != nil {
		t.Fatal(err)
	}
	eventually(t, "failed", func() bool { return s.status(t, c) == device.Failed })
}

// proxy stands between a client and the broker, so that a test can cut the connection.
type proxy struct {
	net.Listener
	mu    sync.Mutex
	conns []net.Conn
	down  bool
}

func newProxy(t *testing.T, target string) *proxy {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	p := &proxy{Listener: l}
	t.Cleanup(func() { _ = l.Close(); p.set(true) })
	go func() {
		for {
			in, err := l.Accept()
			if err != nil {
				return
			}
			out, err := net.Dial("tcp", target)
			p.mu.Lock()
			if err != nil || p.down {
				_ = in.Close()
				if out != nil {
					_ = out.Close()
				}
			} else {
				p.conns = append(p.conns, in, out)
				go func() { _, _ = io.Copy(in, out); _ = in.Close() }()
				go func() { _, _ = io.Copy(out, in); _ = out.Close() }()
			}
			p.mu.Unlock()
		}
	}()
	return p
}

func (p *proxy) set(down bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.down = down; down {
		for _, c := range p.conns {
			_ = c.Close()
		}
		p.conns = nil
	}
}

func TestBrokerGoesAndComesBack(t *testing.T) {
	t.Parallel()
	o := broker(t)
	p := newProxy(t, o.Address)
	o.Address = p.Addr().String()
	s := newSystem(t, o, 0, 0)
	if _, err := s.Start(t.Context(), s.who, s.device.ID, 3, 2, ""); err != nil {
		t.Fatal(err)
	}
	eventually(t, "on", func() bool { return s.state(t, 3) == device.On })

	p.set(true)
	eventually(t, "refused", func() bool {
		begin := time.Now()
		_, err := s.Start(t.Context(), s.who, s.device.ID, 4, 600, "")
		return err != nil && time.Since(begin) < time.Second
	})
	time.Sleep(2500 * time.Millisecond) // zone 3 should have been closed by now
	if !s.sim.IsOn(3) {
		t.Fatal("the test is wrong: something else closed zone 3")
	}
	p.set(false)
	eventually(t, "zone 3 closed", func() bool { return !s.sim.IsOn(3) && s.state(t, 3) == device.Off })
	var c *device.Command
	eventually(t, "connected again", func() (ok bool) {
		var err error
		c, err = s.StopAll(t.Context(), s.who, s.device.ID, "")
		return err == nil
	})
	eventually(t, "confirmed again", func() bool { return s.status(t, c) == device.Done })
}

func (s *system) saved(t *testing.T) bool {
	t.Helper()
	d, err := s.Device(t.Context(), s.who, s.device.ID)
	if err != nil {
		t.Fatal(err)
	}
	return d.NextRuns != nil // only when the device confirmed all four
}

func TestSchedulesThroughARealBroker(t *testing.T) {
	t.Parallel()
	o := broker(t)
	p := newProxy(t, o.Address)
	o.Address = p.Addr().String()
	s := newSystem(t, o, 0, 0)
	set := func(name string, steps ...device.Step) {
		t.Helper()
		if _, err := s.SetSchedule(t.Context(), s.who, s.device.ID, 2, device.Plan{Name: name, Steps: steps}); err != nil {
			t.Fatal(err)
		}
	}
	set("Lawn", device.Step{ZoneNumber: 3, Seconds: 1}, device.Step{ZoneNumber: 5, Seconds: 600})
	eventually(t, "saved, and the factory default cleared", func() bool { return s.saved(t) })

	s.sim.StartSchedule(0)
	if s.sim.IsOn(1) {
		t.Fatal("the factory default is still there")
	}
	s.sim.StartSchedule(1)
	eventually(t, "zone 3 on", func() bool { return s.state(t, 3) == device.On })
	eventually(t, "zone 5 after it", func() bool { return s.state(t, 3) == device.Off && s.state(t, 5) == device.On })

	p.set(true)
	eventually(t, "noticed", func() bool { _, err := s.StopAll(t.Context(), s.who, s.device.ID, ""); return err != nil })
	set("Beds", device.Step{ZoneNumber: 4, Seconds: 60})
	time.Sleep(500 * time.Millisecond)
	if s.saved(t) {
		t.Fatal("saved without a connection")
	}
	p.set(false)
	eventually(t, "saved after the break", func() bool { return s.saved(t) })
}
