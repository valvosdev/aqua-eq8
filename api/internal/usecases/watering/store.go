package watering

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
)

// Store keeps devices, zones and commands. Lookups return domain.ErrNotFound when nothing matches.
type Store interface {
	InTx(ctx context.Context, fn func(Store) error) error

	// Devices returns the account's devices with their zones and their latest runs. So does Device.
	Devices(ctx context.Context, accountID uuid.UUID) ([]device.Device, error)
	Device(ctx context.Context, accountID, id uuid.UUID) (*device.Device, error)
	// LockDevice reads a device with its zones, and makes others who lock it wait until the transaction ends.
	LockDevice(ctx context.Context, id uuid.UUID) (*device.Device, error)
	LockDeviceByAddress(ctx context.Context, address device.Address) (*device.Device, error)
	SaveSeen(ctx context.Context, deviceID uuid.UUID, at time.Time) error
	SaveOnline(ctx context.Context, deviceID uuid.UUID, online bool) error
	SaveZone(ctx context.Context, z *device.Zone) error
	SaveSchedule(ctx context.Context, s *device.Schedule) error
	// SaveClockSend saves ClockSendAt and ClockAttempts.
	SaveClockSend(ctx context.Context, d *device.Device) error
	SaveTimeZone(ctx context.Context, deviceID uuid.UUID, zone string) error

	// RunsSince are all runs of these devices that started since then.
	RunsSince(ctx context.Context, deviceIDs []uuid.UUID, since time.Time) ([]device.ZoneRun, error)
	// AddRun does nothing if a run of the zone is still open.
	AddRun(ctx context.Context, r *device.ZoneRun) error
	// EndRun ends the zone's open run, if there is one.
	EndRun(ctx context.Context, deviceID uuid.UUID, zone int, at time.Time) error

	AddCommand(ctx context.Context, c *device.Command) error
	SaveCommand(ctx context.Context, c *device.Command) error
	// MarkSent changes a command only if it is still pending: the device may have answered already.
	MarkSent(ctx context.Context, id uuid.UUID) error
	Command(ctx context.Context, accountID, id uuid.UUID) (*device.Command, error)
	CommandByKey(ctx context.Context, userID uuid.UUID, key string) (*device.Command, error)
	// OpenCommands are the pending and sent ones, oldest first.
	OpenCommands(ctx context.Context, deviceID uuid.UUID) ([]device.Command, error)

	// DevicesWithWork have a command without an answer in time, a zone to close, or a schedule or time zone to send.
	DevicesWithWork(ctx context.Context, now time.Time) ([]uuid.UUID, error)
}

// Gateway sends messages to devices. A nil error means that the broker has the message, not that the device has it.
type Gateway interface {
	Connected() bool
	SwitchZone(ctx context.Context, to device.Address, zone int, on bool) error
	// SendSchedule replaces what the device has in this slot.
	SendSchedule(ctx context.Context, to device.Address, slot int, p device.Plan) error
	// SetTimeZone tells the device its time zone, as a POSIX string.
	SetTimeZone(ctx context.Context, to device.Address, posix string) error
	StopSchedules(ctx context.Context, to device.Address) error
}
