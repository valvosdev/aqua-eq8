package locations_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/storage/postgres"
	"github.com/valvosdev/aqua-eq8/api/internal/testutil/dbtest"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/locations"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

type news []watering.Change

func (n *news) Notify(_ context.Context, c watering.Change) { *n = append(*n, c) }

func TestLocations(t *testing.T) {
	t.Parallel()
	db := dbtest.Open(t)
	devices, told := postgres.NewWateringStore(db), &news{}
	s := locations.NewService(postgres.NewLocationStore(db), told, time.Now)
	owner, stranger := watering.Caller{Roles: []string{"OWNER"}}, watering.Caller{Roles: []string{"OWNER"}}
	owner.UserID, owner.AccountID = dbtest.AddOwner(t, db)
	stranger.UserID, stranger.AccountID = dbtest.AddOwner(t, db)
	good := locations.Input{Name: " House ", Address: " 1 High Street ", TimeZone: "Europe/London"}

	for _, tc := range []struct {
		change func(*locations.Input)
		want   error
	}{
		{func(in *locations.Input) { in.Name = " " }, locations.ErrInvalidName},
		{func(in *locations.Input) { in.Name = strings.Repeat("ă", 41) }, locations.ErrInvalidName},
		{func(in *locations.Input) { in.Address = strings.Repeat("ă", 201) }, locations.ErrInvalidAddress},
		{func(in *locations.Input) { in.TimeZone = "+01:00" }, locations.ErrInvalidTimeZone},
		{func(in *locations.Input) { in.TimeZone = "" }, locations.ErrInvalidTimeZone},
	} {
		in := good
		tc.change(&in)
		if _, err := s.Add(t.Context(), owner, in); !errors.Is(err, tc.want) {
			t.Errorf("%+v: %v", in, err)
		}
	}
	uk, err := s.Add(t.Context(), owner, good)
	if err != nil || uk.Name != "House" || uk.Address != "1 High Street" {
		t.Fatalf("%+v, %v", uk, err)
	}
	usa, err := s.Add(t.Context(), owner, locations.Input{Name: "Cabin", TimeZone: "America/New_York"})
	if err != nil {
		t.Fatal(err)
	}

	d, err := device.New(owner.AccountID, device.Address{Tenant: "T", Device: "7"}, "Garden", 0, 5)
	if err != nil {
		t.Fatal(err)
	}
	if err := devices.AddDevice(t.Context(), d); err != nil {
		t.Fatal(err)
	}
	place := func() *device.Device {
		t.Helper()
		got, err := devices.Device(t.Context(), owner.AccountID, d.ID)
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	if place().Location != nil {
		t.Error("it is somewhere already")
	}
	if err := s.Move(t.Context(), owner, d.ID, uk.ID); err != nil {
		t.Fatal(err)
	}
	if got := place(); got.Location == nil || got.Location.Name != "House" || got.ClockSendAt == nil || !got.ClockWaiting() {
		t.Errorf("%+v", got)
	}

	good.Name, good.TimeZone = "Flat", "Europe/Paris"
	if _, err := s.Change(t.Context(), owner, uk.ID, good); err != nil {
		t.Fatal(err)
	}
	if got := place(); got.Location.Name != "Flat" || got.WantedClock() != "CET-1CEST,M3.5.0,M10.5.0/3" {
		t.Errorf("%+v", got.Location)
	}
	if want := (watering.Change{AccountID: owner.AccountID, DeviceID: d.ID, Device: true}); len(*told) != 2 ||
		slices.ContainsFunc(*told, func(c watering.Change) bool {
			return c.AccountID != want.AccountID || c.DeviceID != want.DeviceID || !c.Device
		}) {
		t.Errorf("news: %+v", *told)
	}

	// What isn't theirs doesn't exist for them, and only owners change something.
	viewer := owner
	viewer.Roles = []string{"OPERATOR"}
	other, err := s.Add(t.Context(), stranger, good)
	if err != nil {
		t.Fatal(err)
	}
	change := func(who watering.Caller, id uuid.UUID) error {
		_, err := s.Change(t.Context(), who, id, good)
		return err
	}
	add := func(who watering.Caller) error { _, err := s.Add(t.Context(), who, good); return err }
	for name, tc := range map[string]struct{ got, want error }{
		"stranger changes":        {change(stranger, uk.ID), locations.ErrNotFound},
		"stranger deletes":        {s.Delete(t.Context(), stranger, usa.ID), locations.ErrNotFound},
		"stranger moves":          {s.Move(t.Context(), stranger, d.ID, other.ID), watering.ErrDeviceNotFound},
		"to a stranger's":         {s.Move(t.Context(), owner, d.ID, other.ID), locations.ErrNotFound},
		"to nowhere":              {s.Move(t.Context(), owner, d.ID, uuid.New()), locations.ErrNotFound},
		"operator adds":           {add(viewer), watering.ErrNotAllowed},
		"operator changes":        {change(viewer, uk.ID), watering.ErrNotAllowed},
		"operator deletes":        {s.Delete(t.Context(), viewer, usa.ID), watering.ErrNotAllowed},
		"operator moves":          {s.Move(t.Context(), viewer, d.ID, usa.ID), watering.ErrNotAllowed},
		"with a controller there": {s.Delete(t.Context(), owner, uk.ID), locations.ErrInUse},
		"empty":                   {s.Delete(t.Context(), owner, usa.ID), nil},
		"deleted already":         {s.Delete(t.Context(), owner, usa.ID), locations.ErrNotFound},
	} {
		if !errors.Is(tc.got, tc.want) {
			t.Errorf("%s: %v, want %v", name, tc.got, tc.want)
		}
	}
	all, err := s.List(t.Context(), viewer)
	if err != nil || len(all) != 1 || all[0].ID != uk.ID || all[0].Name != "Flat" {
		t.Errorf("%+v, %v", all, err)
	}
	// Deleting an account takes both along.
	if err := db.Exec("DELETE FROM accounts WHERE id = ?", owner.AccountID).Error; err != nil {
		t.Error(err)
	}
}
