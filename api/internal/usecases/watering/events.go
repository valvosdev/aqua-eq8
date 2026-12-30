package watering

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
)

// Event is what a device reports.
type Event struct {
	From device.Address
	// Zone is 1 to 8. For MasterChanged it is the new master, or 0 for none, and for ScheduleReported the slot.
	Zone int
	Kind EventKind
	// Schedule comes with ScheduleReported.
	Schedule *ScheduleReport
	// Online comes with StatusReported.
	Online bool
}

type EventKind int

const (
	ZoneOn EventKind = iota + 1
	ZoneOff
	MasterChanged
	ScheduleReported
	// StatusReported: the device connected, or the broker lost it. The broker repeats the last one whenever the API connects.
	StatusReported
)

// HandleEvent records what a device reported and settles the commands it answers. The events of one device must come one
// after another. Hearing the same event twice changes nothing.
func (s *ServiceImpl) HandleEvent(ctx context.Context, e Event) error {
	err := s.inTx(ctx, func(tx Store) error {
		d, err := tx.LockDeviceByAddress(ctx, e.From)
		if err != nil {
			return err
		}
		now := s.now()
		if e.Kind == StatusReported {
			return statusReported(ctx, tx, d, e.Online, now)
		}
		if err := tx.SaveSeen(ctx, d.ID, now); err != nil {
			return err
		}
		if e.Kind == MasterChanged {
			return changeMaster(ctx, tx, d, e.Zone)
		}
		if e.Kind == ScheduleReported {
			return scheduleReported(ctx, tx, d, e.Zone, e.Schedule, now)
		}
		z := d.Zone(e.Zone)
		if z == nil {
			return nil
		}
		open, err := tx.OpenCommands(ctx, d.ID)
		if err != nil {
			return err
		}
		if e.Kind == ZoneOn {
			return zoneOpened(ctx, tx, z, open, now)
		}
		return zoneClosed(ctx, tx, d, z, open, now)
	})
	if errors.Is(err, domain.ErrNotFound) {
		s.logger.DebugContext(ctx, "event from an unknown device", "tenant", e.From.Tenant, "device", e.From.Device)
		return nil
	}
	return err
}

// statusReported keeps what is new. A device that goes offline was seen until now; one that already was offline wasn't.
func statusReported(ctx context.Context, tx Store, d *device.Device, online bool, now time.Time) error {
	if d.Online != nil && *d.Online == online {
		return nil
	}
	if online || d.Online != nil {
		if err := tx.SaveSeen(ctx, d.ID, now); err != nil {
			return err
		}
	}
	return tx.SaveOnline(ctx, d.ID, online)
}

func zoneOpened(ctx context.Context, tx Store, z *device.Zone, open []device.Command, now time.Time) error {
	isNew := z.State == device.Off
	run := &device.ZoneRun{DeviceID: z.DeviceID, ZoneNumber: z.Number, Source: device.FromController, StartedAt: now}
	if z.CloseAt != nil { // only a start from the app sets it, also one that was given up
		run.Source = device.FromApp
	}
	z.State, z.ReportedAt = device.On, &now
	for i := range open {
		c := &open[i]
		if !c.IsFor(device.KindOn, z.Number) {
			continue
		}
		end := now.Add(time.Duration(*c.Seconds) * time.Second)
		z.EndsAt, z.CloseAt = &end, &end
		run.Source, run.UserID = device.FromApp, c.UserID
		c.Settle(device.Done, "", now)
		if err := tx.SaveCommand(ctx, c); err != nil {
			return err
		}
	}
	if isNew { // otherwise it is the same report again
		if err := tx.AddRun(ctx, run); err != nil {
			return err
		}
	}
	return tx.SaveZone(ctx, z)
}

func zoneClosed(ctx context.Context, tx Store, d *device.Device, z *device.Zone, open []device.Command, now time.Time) error {
	z.State, z.ReportedAt = device.Off, &now
	starting := false
	for i := range open {
		starting = starting || open[i].IsFor(device.KindOn, z.Number)
	}
	if !starting { // otherwise this answers an earlier "off", and the closing time belongs to the start that follows
		z.EndsAt, z.CloseAt = nil, nil
	}
	if err := tx.SaveZone(ctx, z); err != nil {
		return err
	}
	if err := tx.EndRun(ctx, d.ID, z.Number, now); err != nil {
		return err
	}
	for i := range open {
		c := &open[i]
		if c.IsFor(device.KindOff, z.Number) || c.Kind == device.KindStop && allClosed(d, *c.CreateDate) {
			c.Settle(device.Done, "", now)
			if err := tx.SaveCommand(ctx, c); err != nil {
				return err
			}
		}
	}
	return nil
}

// allClosed says that no zone is on and that all have reported since then. One may be missing: the master never reports,
// and which one it is may have changed unnoticed.
func allClosed(d *device.Device, since time.Time) bool {
	reported := 0
	for _, z := range d.Zones {
		if z.State == device.On {
			return false
		}
		if z.ReportedAt != nil && !z.ReportedAt.Before(since) {
			reported++
		}
	}
	return reported >= device.ZoneCount-1
}

func changeMaster(ctx context.Context, tx Store, d *device.Device, master int) error {
	for i := range d.Zones {
		z := &d.Zones[i]
		if z.IsMaster == (z.Number == master) {
			continue
		}
		z.IsMaster = z.Number == master
		if err := tx.SaveZone(ctx, z); err != nil {
			return err
		}
	}
	return nil
}

// Run looks every interval for commands without an answer and for zones to close, until ctx ends.
func (s *ServiceImpl) Run(ctx context.Context, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := s.Tidy(ctx); err != nil && ctx.Err() == nil {
				s.logger.ErrorContext(ctx, "zones to close could not be read", "error", err)
			}
		}
	}
}

// Tidy starts the work that is due, without waiting for it.
func (s *ServiceImpl) Tidy(ctx context.Context) error {
	ids, err := s.store.DevicesWithWork(ctx, s.now())
	if err != nil {
		return err
	}
	for _, id := range ids {
		// A full lane is no problem: the work is still due next time.
		s.lanes.add(ctx, id, func(ctx context.Context) {
			if err := s.tidyDevice(ctx, id); err != nil {
				s.logger.ErrorContext(ctx, "a device could not be tidied up", "device", id, "error", err)
			}
		}, func() {})
	}
	return nil
}

// tidyDevice runs in the device's lane, so no start can slip in between reading that a zone is due and closing it.
func (s *ServiceImpl) tidyDevice(ctx context.Context, id uuid.UUID) error {
	var d *device.Device
	var closing []int
	var schedules []device.Schedule
	var clock string
	err := s.inTx(ctx, func(tx Store) (err error) {
		if d, err = tx.LockDevice(ctx, id); err != nil {
			return err
		}
		now := s.now()
		open, err := tx.OpenCommands(ctx, id)
		if err != nil {
			return err
		}
		for i := range open {
			if c := &open[i]; !c.ExpiresAt.After(now) {
				if err := failLocked(ctx, tx, d, c, device.NoAnswer, now); err != nil {
					return err
				}
				s.logger.WarnContext(ctx, "no answer from the device", "command", c.ID, "device", id, "kind", c.Kind, "zone", c.ZoneNumber)
			}
		}
		if !s.gateway.Connected() {
			return nil // the zones stay due and are closed as soon as the broker is back
		}
		for i := range d.Zones {
			z := &d.Zones[i]
			if z.CloseAt == nil || z.CloseAt.After(now) {
				continue
			}
			next := now.Add(repeatClose)
			z.CloseAt = &next
			if z.EndsAt == nil {
				z.EndsAt = &now
			} else if now.Sub(*z.EndsAt) > giveUpClose {
				z.CloseAt = nil
				s.logger.ErrorContext(ctx, "the device never confirmed that a zone closed", "device", id, "zone", z.Number)
			}
			if err := tx.SaveZone(ctx, z); err != nil {
				return err
			}
			if z.CloseAt != nil {
				closing = append(closing, z.Number)
			}
		}
		if clock, err = dueClock(ctx, tx, d, now); err != nil {
			return err
		}
		schedules, err = dueSchedules(ctx, tx, d, now)
		return err
	})
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, sendTimeout)
	defer cancel()
	for _, zone := range closing {
		if err := s.gateway.SwitchZone(ctx, d.Address(), zone, false); err != nil {
			return err // tried again after repeatClose
		}
		s.logger.InfoContext(ctx, "closing a zone", "device", id, "zone", zone)
	}
	if clock != "" { // after closing, which matters more
		if err := s.gateway.SetTimeZone(ctx, d.Address(), clock); err != nil {
			return err
		}
		s.logger.InfoContext(ctx, "time zone sent", "device", id, "attempt", d.ClockAttempts)
	}
	for _, x := range schedules {
		if err := s.gateway.SendSchedule(ctx, d.Address(), x.Slot, x.Plan); err != nil {
			return err
		}
		s.logger.InfoContext(ctx, "schedule sent", "device", id, "slot", x.Slot, "attempt", x.Attempts)
	}
	return nil
}

// Close waits for the commands in progress.
func (s *ServiceImpl) Close(ctx context.Context) error { return s.lanes.Close(ctx) }
