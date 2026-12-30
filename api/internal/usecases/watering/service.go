// Package watering starts and stops zones, and makes sure that what was started ends.
package watering

import (
	"context"
	"errors"
	"log/slog"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/account"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
)

const (
	// answerTime is how long a device has to report the result, beside its master delay.
	answerTime = 5 * time.Second
	// maxStartWait is how long a start may wait behind other commands. Later, water would come as a surprise.
	maxStartWait = 5 * time.Second
	// repeatClose is how often "off" is sent until the device confirms it, and giveUpClose for how long.
	repeatClose = 30 * time.Second
	giveUpClose = 3 * time.Hour
	// sendTimeout is how long the broker has to accept one command.
	sendTimeout = 3 * time.Second
	jobTimeout  = 10 * time.Second
)

// Caller is who asks.
type Caller struct {
	UserID    uuid.UUID
	AccountID uuid.UUID
	Roles     []string
}

func (c Caller) mayWater() bool {
	return slices.Contains(c.Roles, string(account.RoleOwner)) || slices.Contains(c.Roles, string(account.RoleOperator))
}

type Service interface {
	Devices(ctx context.Context, who Caller) ([]device.Device, error)
	Device(ctx context.Context, who Caller, id uuid.UUID) (*device.Device, error)
	Command(ctx context.Context, who Caller, id uuid.UUID) (*device.Command, error)
	// Start opens a zone for some seconds. key is the caller's name for this request, or empty.
	Start(ctx context.Context, who Caller, deviceID uuid.UUID, zone, seconds int, key string) (*device.Command, error)
	Stop(ctx context.Context, who Caller, deviceID uuid.UUID, zone int, key string) (*device.Command, error)
	// StopAll ends the running schedule and closes every zone.
	StopAll(ctx context.Context, who Caller, deviceID uuid.UUID, key string) (*device.Command, error)
	RenameZones(ctx context.Context, who Caller, deviceID uuid.UUID, names map[int]string) (*device.Device, error)
	SetSchedule(ctx context.Context, who Caller, deviceID uuid.UUID, slot int, p device.Plan) (*device.Schedule, error)
}

type ServiceImpl struct {
	store    Store
	gateway  Gateway
	notifier Notifier
	logger   *slog.Logger
	now      func() time.Time
	lanes    *lanes
}

// nextRunCount is how many coming runs a device comes with.
const nextRunCount = 3

var _ Service = (*ServiceImpl)(nil)

func NewService(store Store, gateway Gateway, notifier Notifier, logger *slog.Logger, now func() time.Time) *ServiceImpl {
	return &ServiceImpl{store: store, gateway: gateway, notifier: notifier, logger: logger, now: now, lanes: newLanes(logger, jobTimeout)}
}

func (s *ServiceImpl) Devices(ctx context.Context, who Caller) ([]device.Device, error) {
	devices, err := s.store.Devices(ctx, who.AccountID)
	if err != nil {
		return nil, err
	}
	return devices, s.addOverview(ctx, devices)
}

// addOverview fills in what is next and how much was watered lately.
func (s *ServiceImpl) addOverview(ctx context.Context, devices []device.Device) error {
	if len(devices) == 0 {
		return nil
	}
	now, ids := s.now(), make([]uuid.UUID, len(devices))
	for i := range devices {
		ids[i] = devices[i].ID
	}
	// A day more than needed: the first one starts by the device's clock.
	runs, err := s.store.RunsSince(ctx, ids, now.AddDate(0, 0, -device.WaterDayCount-1))
	if err != nil {
		return err
	}
	of := map[uuid.UUID][]device.ZoneRun{}
	for _, r := range runs {
		of[r.DeviceID] = append(of[r.DeviceID], r)
	}
	for i := range devices {
		d := &devices[i]
		d.NextRuns, d.WaterDays = d.Next(now, nextRunCount), d.WaterPerDay(of[d.ID], now)
	}
	return nil
}

func (s *ServiceImpl) Device(ctx context.Context, who Caller, id uuid.UUID) (*device.Device, error) {
	d, err := s.store.Device(ctx, who.AccountID, id)
	if err != nil {
		return nil, orNotFound(err, ErrDeviceNotFound)
	}
	one := []device.Device{*d}
	return &one[0], s.addOverview(ctx, one)
}

func (s *ServiceImpl) Command(ctx context.Context, who Caller, id uuid.UUID) (*device.Command, error) {
	c, err := s.store.Command(ctx, who.AccountID, id)
	return c, orNotFound(err, ErrCommandNotFound)
}

func (s *ServiceImpl) Start(ctx context.Context, who Caller, deviceID uuid.UUID, zone, seconds int, key string) (*device.Command, error) {
	return s.command(ctx, who, device.Command{DeviceID: deviceID, Kind: device.KindOn, ZoneNumber: &zone, Seconds: &seconds}, key)
}

func (s *ServiceImpl) Stop(ctx context.Context, who Caller, deviceID uuid.UUID, zone int, key string) (*device.Command, error) {
	return s.command(ctx, who, device.Command{DeviceID: deviceID, Kind: device.KindOff, ZoneNumber: &zone}, key)
}

func (s *ServiceImpl) StopAll(ctx context.Context, who Caller, deviceID uuid.UUID, key string) (*device.Command, error) {
	return s.command(ctx, who, device.Command{DeviceID: deviceID, Kind: device.KindStop}, key)
}

// command saves a command, sends it, and returns once the broker has it. Saving comes first: a valve that opens has its
// closing time in the database already.
func (s *ServiceImpl) command(ctx context.Context, who Caller, c device.Command, key string) (*device.Command, error) {
	if len(key) > 100 {
		return nil, ErrInvalidKey
	}
	// Before the role: another account's device doesn't exist for anyone.
	if _, err := s.Device(ctx, who, c.DeviceID); err != nil {
		return nil, err
	}
	if !who.mayWater() {
		return nil, ErrNotAllowed
	}
	c.ID, c.UserID = uuid.New(), &who.UserID
	if key != "" {
		c.IdempotencyKey = &key
	}
	asked := s.now()
	err := s.lanes.Do(ctx, c.DeviceID, func(ctx context.Context) error {
		if c.Kind == device.KindOn && s.now().Sub(asked) > maxStartWait {
			return ErrDeviceBusy
		}
		d, earlier, err := s.save(ctx, &c)
		if err != nil {
			return err
		}
		if earlier != nil {
			c = *earlier
			return nil
		}
		if err := s.send(ctx, d, &c); err != nil {
			if saveErr := s.fail(ctx, &c, device.BrokerUnavailable); saveErr != nil {
				s.logger.ErrorContext(ctx, "a failed command could not be saved", "command", c.ID, "error", saveErr)
			}
			return ErrBrokerUnavailable.Wrap(err)
		}
		c.Status = device.Sent
		if err := s.store.MarkSent(ctx, c.ID); err != nil {
			// It is on its way, and "pending" settles like "sent". An error would invite the caller to send it again.
			s.logger.ErrorContext(ctx, "a sent command could not be marked", "command", c.ID, "error", err)
		}
		s.notifier.Notify(ctx, Change{AccountID: d.AccountID, DeviceID: d.ID, Commands: []uuid.UUID{c.ID}})
		s.logger.InfoContext(ctx, "command sent", "command", c.ID, "device", c.DeviceID, "kind", c.Kind, "zone", c.ZoneNumber, "seconds", c.Seconds)
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &c, nil
}

// save checks the command against what is known about the device. It returns the earlier command when the key was used
// for the same request before.
func (s *ServiceImpl) save(ctx context.Context, c *device.Command) (d *device.Device, earlier *device.Command, err error) {
	err = s.inTx(ctx, func(tx Store) error {
		if d, err = tx.LockDevice(ctx, c.DeviceID); err != nil {
			return orNotFound(err, ErrDeviceNotFound)
		}
		if c.IdempotencyKey != nil {
			found, err := tx.CommandByKey(ctx, *c.UserID, *c.IdempotencyKey)
			switch {
			case err == nil && sameRequest(found, c):
				earlier = found
				return nil
			case err == nil:
				return ErrKeyReused
			case !errors.Is(err, domain.ErrNotFound):
				return err
			}
		}
		open, err := tx.OpenCommands(ctx, d.ID)
		if err != nil {
			return err
		}
		now := s.now()
		c.Status, c.CreateDate, c.ExpiresAt = device.Pending, &now, now.Add(answerTime)
		if c.ZoneNumber != nil && d.Zone(*c.ZoneNumber) == nil {
			return ErrZoneNotFound
		}
		if c.Kind == device.KindOn {
			if err := s.prepareStart(ctx, tx, d, c, open); err != nil {
				return err
			}
			return tx.AddCommand(ctx, c)
		}
		for i := range open { // what is still starting won't start any more
			if o := &open[i]; o.Kind == device.KindOn && (c.Kind == device.KindStop || o.IsFor(device.KindOn, *c.ZoneNumber)) {
				o.Settle(device.Failed, device.Superseded, now)
				if err := tx.SaveCommand(ctx, o); err != nil {
					return err
				}
			}
		}
		return tx.AddCommand(ctx, c)
	})
	return d, earlier, err
}

func (s *ServiceImpl) prepareStart(ctx context.Context, tx Store, d *device.Device, c *device.Command, open []device.Command) error {
	z := d.Zone(*c.ZoneNumber)
	switch {
	case *c.Seconds < 1 || *c.Seconds > z.MaxSeconds:
		return ErrInvalidDuration.With(map[string]any{"max_seconds": z.MaxSeconds})
	case z.IsMaster:
		return ErrIsMaster
	case z.State == device.On:
		return ErrAlreadyOn
	case slices.ContainsFunc(open, func(o device.Command) bool { return o.IsFor(device.KindOn, z.Number) }):
		return ErrStarting
	}
	if d.HasMaster() {
		c.ExpiresAt = c.ExpiresAt.Add(time.Duration(d.MasterDelaySeconds) * time.Second)
	}
	closeAt := c.ExpiresAt.Add(time.Duration(*c.Seconds) * time.Second)
	z.CloseAt, z.EndsAt = &closeAt, nil
	return tx.SaveZone(ctx, z)
}

func (s *ServiceImpl) send(ctx context.Context, d *device.Device, c *device.Command) error {
	ctx, cancel := context.WithTimeout(ctx, sendTimeout)
	defer cancel()
	if c.Kind != device.KindStop {
		return s.gateway.SwitchZone(ctx, d.Address(), *c.ZoneNumber, c.Kind == device.KindOn)
	}
	// The schedule first: otherwise its next step could open a zone again.
	if err := s.gateway.StopSchedules(ctx, d.Address()); err != nil {
		return err
	}
	for n := 1; n <= device.ZoneCount; n++ { // the master too, in case it was opened by its button
		if err := s.gateway.SwitchZone(ctx, d.Address(), n, false); err != nil {
			return err
		}
	}
	return nil
}

// fail settles a command that wasn't confirmed. The valve may be open all the same, so "off" follows.
func (s *ServiceImpl) fail(ctx context.Context, c *device.Command, reason string) error {
	return s.inTx(ctx, func(tx Store) error {
		d, err := tx.LockDevice(ctx, c.DeviceID)
		if err != nil {
			return err
		}
		open, err := tx.OpenCommands(ctx, c.DeviceID)
		if err != nil {
			return err
		}
		if !slices.ContainsFunc(open, func(o device.Command) bool { return o.ID == c.ID }) {
			// The device answered although the broker didn't. The caller hears of a failure, so close the zone all the same.
			return closeNow(ctx, tx, d, c, s.now())
		}
		return failLocked(ctx, tx, d, c, reason, s.now())
	})
}

func failLocked(ctx context.Context, tx Store, d *device.Device, c *device.Command, reason string, now time.Time) error {
	c.Settle(device.Failed, reason, now)
	if err := tx.SaveCommand(ctx, c); err != nil {
		return err
	}
	return closeNow(ctx, tx, d, c, now)
}

// closeNow makes the zones of a command due for closing.
func closeNow(ctx context.Context, tx Store, d *device.Device, c *device.Command, now time.Time) error {
	for i := range d.Zones {
		z := &d.Zones[i]
		if c.ZoneNumber != nil && *c.ZoneNumber != z.Number {
			continue
		}
		if z.State == device.Off && z.CloseAt == nil { // neither open nor started by us
			continue
		}
		z.CloseAt = &now
		if z.EndsAt == nil || z.EndsAt.After(now) {
			z.EndsAt = &now // from here giveUpClose counts
		}
		if err := tx.SaveZone(ctx, z); err != nil {
			return err
		}
	}
	return nil
}

func sameRequest(a, b *device.Command) bool {
	same := func(x, y *int) bool { return x == y || x != nil && y != nil && *x == *y }
	return a.DeviceID == b.DeviceID && a.Kind == b.Kind && same(a.ZoneNumber, b.ZoneNumber) && same(a.Seconds, b.Seconds)
}

func orNotFound(err, notFound error) error {
	if errors.Is(err, domain.ErrNotFound) {
		return notFound
	}
	return err
}
