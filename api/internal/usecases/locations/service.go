// Package locations keeps the places where an account's controllers stand. A controller runs by the clock of its location.
package locations

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/account"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

var (
	ErrNotFound        = apperr.New(apperr.NotFound, "location_not_found", "This location doesn't exist.")
	ErrInvalidName     = apperr.New(apperr.Validation, "invalid_location_name", "A location's name needs 1 to 40 characters.")
	ErrInvalidAddress  = apperr.New(apperr.Validation, "invalid_address", "An address can have up to 200 characters.")
	ErrInvalidTimeZone = apperr.New(apperr.Validation, "invalid_time_zone", "This time zone isn't known.")
	ErrInUse           = apperr.New(apperr.Conflict, "location_in_use", "There is a controller at this location.")
)

type Store interface {
	Locations(ctx context.Context, accountID uuid.UUID) ([]device.Location, error)
	AddLocation(ctx context.Context, l *device.Location) error
	// SaveLocation makes the time zone due for the devices there, and returns their ids. It returns domain.ErrNotFound for
	// another account's location. So do DeleteLocation and MoveDevice.
	SaveLocation(ctx context.Context, l *device.Location, now time.Time) ([]uuid.UUID, error)
	// DeleteLocation returns ErrInUse if a device is there.
	DeleteLocation(ctx context.Context, accountID, id uuid.UUID) error
	// MoveDevice returns ErrNotFound if the account has no such location.
	MoveDevice(ctx context.Context, accountID, deviceID, locationID uuid.UUID, now time.Time) error
}

// Input is what the owner fills in.
type Input struct{ Name, Address, TimeZone string }

type Service interface {
	List(ctx context.Context, who watering.Caller) ([]device.Location, error)
	Add(ctx context.Context, who watering.Caller, in Input) (*device.Location, error)
	// Change also passes a new time zone on to the controllers there, as soon as they can be reached.
	Change(ctx context.Context, who watering.Caller, id uuid.UUID, in Input) (*device.Location, error)
	Delete(ctx context.Context, who watering.Caller, id uuid.UUID) error
	// Move says where a controller stands.
	Move(ctx context.Context, who watering.Caller, deviceID, locationID uuid.UUID) error
}

type service struct {
	store    Store
	notifier watering.Notifier
	now      func() time.Time
}

func NewService(store Store, notifier watering.Notifier, now func() time.Time) Service {
	return &service{store, notifier, now}
}

func (s *service) List(ctx context.Context, who watering.Caller) ([]device.Location, error) {
	return s.store.Locations(ctx, who.AccountID)
}

func (s *service) Add(ctx context.Context, who watering.Caller, in Input) (*device.Location, error) {
	l, err := read(who, uuid.New(), in)
	if err != nil {
		return nil, err
	}
	return l, s.store.AddLocation(ctx, l)
}

func (s *service) Change(ctx context.Context, who watering.Caller, id uuid.UUID, in Input) (*device.Location, error) {
	l, err := read(who, id, in)
	if err != nil {
		return nil, err
	}
	devices, err := s.store.SaveLocation(ctx, l, s.now())
	if err != nil {
		return nil, orNotFound(err, ErrNotFound)
	}
	for _, d := range devices {
		s.notifier.Notify(ctx, watering.Change{AccountID: who.AccountID, DeviceID: d, Device: true})
	}
	return l, nil
}

func (s *service) Delete(ctx context.Context, who watering.Caller, id uuid.UUID) error {
	if !isOwner(who) {
		return watering.ErrNotAllowed
	}
	return orNotFound(s.store.DeleteLocation(ctx, who.AccountID, id), ErrNotFound)
}

func (s *service) Move(ctx context.Context, who watering.Caller, deviceID, locationID uuid.UUID) error {
	if !isOwner(who) {
		return watering.ErrNotAllowed
	}
	if err := s.store.MoveDevice(ctx, who.AccountID, deviceID, locationID, s.now()); err != nil {
		return orNotFound(err, watering.ErrDeviceNotFound)
	}
	s.notifier.Notify(ctx, watering.Change{AccountID: who.AccountID, DeviceID: deviceID, Device: true})
	return nil
}

func read(who watering.Caller, id uuid.UUID, in Input) (*device.Location, error) {
	if !isOwner(who) {
		return nil, watering.ErrNotAllowed
	}
	l := &device.Location{
		BaseEntity: domain.BaseEntity{ID: id}, AccountID: who.AccountID,
		Name: strings.TrimSpace(in.Name), Address: strings.TrimSpace(in.Address), TimeZone: in.TimeZone,
	}
	if l.Name == "" || !fits(l.Name, device.MaxLocationName) {
		return nil, ErrInvalidName
	}
	if !fits(l.Address, device.MaxAddress) {
		return nil, ErrInvalidAddress
	}
	if _, ok := device.PosixTimeZone(l.TimeZone); !ok {
		return nil, ErrInvalidTimeZone
	}
	return l, nil
}

func fits(text string, limit int) bool {
	return utf8.ValidString(text) && utf8.RuneCountInString(text) <= limit && !strings.ContainsFunc(text, unicode.IsControl)
}

func isOwner(who watering.Caller) bool { return slices.Contains(who.Roles, string(account.RoleOwner)) }

func orNotFound(err, notFound error) error {
	if errors.Is(err, domain.ErrNotFound) {
		return notFound
	}
	return err
}
