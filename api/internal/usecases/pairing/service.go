// Package pairing adds a controller to an account, and says what it must be told during setup over Bluetooth.
package pairing

import (
	"context"
	"errors"
	"slices"
	"strings"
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
	ErrInvalidName  = apperr.New(apperr.Validation, "invalid_device_name", "A controller's name needs 1 to 40 characters.")
	ErrNoLocation   = apperr.New(apperr.Conflict, "location_missing", "Say first where the controller is.")
	ErrDeviceExists = apperr.New(apperr.Conflict, "device_exists", "This account has a controller already.")
	ErrUnavailable  = apperr.New(apperr.Unavailable, "setup_unavailable", "This server isn't ready for new controllers yet.")
)

// masterDelaySeconds is what the firmware uses too.
const masterDelaySeconds = 5

// Settings is what the controller must know, beside the Wi-Fi details. Those never come here.
type Settings struct {
	Address            device.Address
	BrokerURL          string
	TimeZone           string // POSIX
	Master             int    // 0: none
	MasterDelaySeconds int
}

type Store interface {
	// AddFirstDevice returns ErrDeviceExists if the account has a device, and domain.ErrNotFound if it hasn't this location.
	// It fills in the location.
	AddFirstDevice(ctx context.Context, d *device.Device) error
	// Device returns domain.ErrNotFound for another account's device.
	Device(ctx context.Context, accountID, id uuid.UUID) (*device.Device, error)
}

type Service interface {
	// Add creates the account's controller. It is known, but not connected yet.
	Add(ctx context.Context, who watering.Caller, name string, locationID uuid.UUID) (*device.Device, error)
	// Setup returns what to tell a controller, so that it becomes this one.
	Setup(ctx context.Context, who watering.Caller, id uuid.UUID) (*Settings, error)
}

type service struct {
	store     Store
	notifier  watering.Notifier
	brokerURL string
}

// NewService takes the broker's address as controllers reach it. Without one, nothing can be set up.
func NewService(store Store, notifier watering.Notifier, brokerURL string) Service {
	return &service{store, notifier, brokerURL}
}

func (s *service) Add(ctx context.Context, who watering.Caller, name string, locationID uuid.UUID) (*device.Device, error) {
	if err := s.check(who); err != nil {
		return nil, err
	}
	name = strings.TrimSpace(name)
	if name == "" || !utf8.ValidString(name) || utf8.RuneCountInString(name) > device.MaxName || strings.ContainsFunc(name, unicode.IsControl) {
		return nil, ErrInvalidName
	}
	d, err := device.New(who.AccountID, device.Address{Tenant: who.AccountID.String(), Device: "new"}, name, 0, masterDelaySeconds)
	if err != nil {
		return nil, err
	}
	d.MqttDeviceID, d.LocationID = d.ID.String(), &locationID
	if err := s.store.AddFirstDevice(ctx, d); errors.Is(err, domain.ErrNotFound) {
		return nil, ErrNoLocation
	} else if err != nil {
		return nil, err
	}
	s.notifier.Notify(ctx, watering.Change{AccountID: d.AccountID, DeviceID: d.ID, Device: true})
	return d, nil
}

func (s *service) Setup(ctx context.Context, who watering.Caller, id uuid.UUID) (*Settings, error) {
	d, err := s.store.Device(ctx, who.AccountID, id)
	if errors.Is(err, domain.ErrNotFound) {
		return nil, watering.ErrDeviceNotFound
	} else if err != nil {
		return nil, err
	}
	if err := s.check(who); err != nil {
		return nil, err
	}
	posix := d.WantedClock()
	if posix == "" {
		return nil, ErrNoLocation
	}
	return &Settings{
		Address: d.Address(), BrokerURL: s.brokerURL, TimeZone: posix,
		Master: d.Master(), MasterDelaySeconds: d.MasterDelaySeconds,
	}, nil
}

func (s *service) check(who watering.Caller) error {
	if !slices.Contains(who.Roles, string(account.RoleOwner)) {
		return watering.ErrNotAllowed
	}
	if s.brokerURL == "" {
		return ErrUnavailable
	}
	return nil
}
