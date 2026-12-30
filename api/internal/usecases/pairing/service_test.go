package pairing_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/storage/postgres"
	"github.com/valvosdev/aqua-eq8/api/internal/testutil/dbtest"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/pairing"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

type news struct {
	mu  sync.Mutex
	all []watering.Change
}

func (n *news) Notify(_ context.Context, c watering.Change) {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.all = append(n.all, c)
}

const broker = "mqtts://broker.example.com:8883"

func TestAddAndSetUp(t *testing.T) {
	t.Parallel()
	db := dbtest.Open(t)
	store, told := postgres.NewWateringStore(db), &news{}
	s := pairing.NewService(store, told, broker)
	owner := watering.Caller{Roles: []string{"OWNER"}}
	owner.UserID, owner.AccountID = dbtest.AddOwner(t, db)

	for _, name := range []string{"", "  ", "a\nb", strings.Repeat("ă", device.MaxName+1)} {
		if _, err := s.Add(t.Context(), owner, name); !errors.Is(err, pairing.ErrInvalidName) {
			t.Errorf("%q: %v", name, err)
		}
	}
	for _, role := range []string{"OPERATOR", "VIEWER"} {
		who := owner
		who.Roles = []string{role}
		if _, err := s.Add(t.Context(), who, "Garden"); !errors.Is(err, watering.ErrNotAllowed) {
			t.Errorf("%s: %v", role, err)
		}
	}
	if _, err := pairing.NewService(store, told, "").Add(t.Context(), owner, "Garden"); !errors.Is(err, pairing.ErrUnavailable) {
		t.Errorf("without a broker address: %v", err)
	}
	if len(told.all) != 0 {
		t.Errorf("news without a change: %+v", told.all)
	}

	// Two taps at once make one controller.
	results := make([]error, 5)
	var wg sync.WaitGroup
	for i := range results {
		wg.Go(func() { _, results[i] = s.Add(t.Context(), owner, " Garden ") })
	}
	wg.Wait()
	added := 0
	for _, err := range results {
		if err == nil {
			added++
		} else if !errors.Is(err, pairing.ErrDeviceExists) {
			t.Error(err)
		}
	}
	devices, err := store.Devices(t.Context(), owner.AccountID)
	if err != nil || added != 1 || len(devices) != 1 {
		t.Fatalf("%d added, %d saved, %v", added, len(devices), err)
	}
	d := devices[0]
	if d.Name != "Garden" || len(d.Zones) != 8 || len(d.Schedules) != 4 || d.LastSeenAt != nil {
		t.Errorf("%+v", d)
	}
	if len(told.all) != 1 || told.all[0].AccountID != owner.AccountID || told.all[0].DeviceID != d.ID || !told.all[0].Device {
		t.Errorf("news: %+v", told.all)
	}
	// A report with these ids finds the device.
	if found, err := store.LockDeviceByAddress(t.Context(), d.Address()); err != nil || found.ID != d.ID {
		t.Errorf("%+v, %v", found, err)
	}

	got, err := s.Setup(t.Context(), owner, d.ID, "Europe/London")
	want := pairing.Settings{
		Address:   device.Address{Tenant: owner.AccountID.String(), Device: d.ID.String()},
		BrokerURL: broker, TimeZone: "GMT0BST,M3.5.0/1,M10.5.0", MasterDelaySeconds: 5,
	}
	if err != nil || *got != want {
		t.Errorf("%+v, %v, want %+v", got, err, want)
	}

	operator, stranger := owner, watering.Caller{Roles: owner.Roles}
	operator.Roles = []string{"OPERATOR"}
	stranger.UserID, stranger.AccountID = dbtest.AddOwner(t, db)
	for _, tc := range []struct {
		who  watering.Caller
		id   uuid.UUID
		zone string
		want error
	}{
		{operator, d.ID, "Europe/London", watering.ErrNotAllowed},
		{stranger, d.ID, "Europe/London", watering.ErrDeviceNotFound},
		{owner, uuid.New(), "Europe/London", watering.ErrDeviceNotFound},
		{owner, d.ID, "Atlantis", pairing.ErrInvalidTimeZone},
	} {
		if _, err := s.Setup(t.Context(), tc.who, tc.id, tc.zone); !errors.Is(err, tc.want) {
			t.Errorf("%v, want %v", err, tc.want)
		}
	}
	if _, err := s.Add(t.Context(), stranger, "Garden"); err != nil {
		t.Errorf("another account: %v", err)
	}
}

// A controller that was added before keeps the ids it had, and its master valve.
func TestSetUpAgain(t *testing.T) {
	t.Parallel()
	db := dbtest.Open(t)
	store := postgres.NewWateringStore(db)
	owner := watering.Caller{Roles: []string{"OWNER"}}
	owner.UserID, owner.AccountID = dbtest.AddOwner(t, db)
	d, err := device.New(owner.AccountID, device.Address{Tenant: "T", Device: "7"}, "Garden", 2, 9)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.AddDevice(t.Context(), d); err != nil {
		t.Fatal(err)
	}
	got, err := pairing.NewService(store, &news{}, broker).Setup(t.Context(), owner, d.ID, "UTC")
	if err != nil || got.Address != d.Address() || got.Master != 2 || got.MasterDelaySeconds != 9 {
		t.Errorf("%+v, %v", got, err)
	}
}
