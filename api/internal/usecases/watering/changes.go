package watering

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
)

// Change says what is new for an account. It holds ids only: whoever is interested reads the current state.
type Change struct {
	AccountID uuid.UUID   `json:"account_id"`
	DeviceID  uuid.UUID   `json:"device_id"`
	Commands  []uuid.UUID `json:"commands,omitempty"`
	// Device: the device or one of its zones changed, not only commands.
	Device bool `json:"device,omitempty"`
}

// Notifier passes changes on to whoever is watching. It doesn't fail: a change that gets lost is not worth stopping for.
type Notifier interface {
	Notify(ctx context.Context, c Change)
}

// noting is a Store that remembers what was changed through it.
type noting struct {
	Store
	change Change
}

// inTx runs fn in a transaction, and tells the notifier what changed once it is saved.
func (s *ServiceImpl) inTx(ctx context.Context, fn func(Store) error) error {
	var n *noting
	err := s.store.InTx(ctx, func(tx Store) error {
		n = &noting{Store: tx}
		return fn(n)
	})
	if err == nil && (n.change.Device || len(n.change.Commands) > 0) {
		s.notifier.Notify(ctx, n.change)
	}
	return err
}

func (n *noting) locked(d *device.Device, err error) (*device.Device, error) {
	if err == nil {
		n.change.AccountID, n.change.DeviceID = d.AccountID, d.ID
	}
	return d, err
}

func (n *noting) LockDevice(ctx context.Context, id uuid.UUID) (*device.Device, error) {
	return n.locked(n.Store.LockDevice(ctx, id))
}

func (n *noting) LockDeviceByAddress(ctx context.Context, a device.Address) (*device.Device, error) {
	return n.locked(n.Store.LockDeviceByAddress(ctx, a))
}

func (n *noting) SaveSeen(ctx context.Context, id uuid.UUID, at time.Time) error {
	n.change.Device = true
	return n.Store.SaveSeen(ctx, id, at)
}

func (n *noting) SaveOnline(ctx context.Context, id uuid.UUID, online bool) error {
	n.change.Device = true
	return n.Store.SaveOnline(ctx, id, online)
}

func (n *noting) SaveZone(ctx context.Context, z *device.Zone) error {
	n.change.Device = true
	return n.Store.SaveZone(ctx, z)
}

func (n *noting) SaveSchedule(ctx context.Context, s *device.Schedule) error {
	n.change.Device = true
	return n.Store.SaveSchedule(ctx, s)
}

func (n *noting) AddCommand(ctx context.Context, c *device.Command) error {
	n.change.Commands = append(n.change.Commands, c.ID)
	return n.Store.AddCommand(ctx, c)
}

func (n *noting) SaveCommand(ctx context.Context, c *device.Command) error {
	n.change.Commands = append(n.change.Commands, c.ID)
	return n.Store.SaveCommand(ctx, c)
}
