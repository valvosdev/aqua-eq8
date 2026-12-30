package watering

import (
	"context"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
)

const (
	// A schedule is sent again after repeatSchedule, sendAttempts times. Older firmware never answers and writes its flash
	// each time. One that has answered before gets it every retrySchedule after that.
	repeatSchedule = 30 * time.Second
	sendAttempts   = 5
	retrySchedule  = 15 * time.Minute
)

// ScheduleReport is what a device has in one of its slots.
type ScheduleReport struct {
	Plan device.Plan
	// TimeZone is a POSIX string, empty for UTC.
	TimeZone string
	// Connected: the device reports because it has just connected, not because it got something.
	Connected bool
}

// SetSchedule replaces what one of the device's slots should hold. The device gets it as soon as it can be reached.
func (s *ServiceImpl) SetSchedule(ctx context.Context, who Caller, deviceID uuid.UUID, slot int, p device.Plan) (*device.Schedule, error) {
	if _, err := s.Device(ctx, who, deviceID); err != nil {
		return nil, err
	}
	if !who.mayWater() {
		return nil, ErrNotAllowed
	}
	if slot < 1 || slot > device.ScheduleCount {
		return nil, ErrScheduleNotFound
	}
	p.Name = strings.TrimSpace(p.Name)
	if p.StartMinute == nil && p.Days == 0 {
		p.Days = device.EveryDay // they don't matter then
	}
	var out *device.Schedule
	err := s.inTx(ctx, func(tx Store) error {
		d, err := tx.LockDevice(ctx, deviceID)
		if err != nil {
			return orNotFound(err, ErrDeviceNotFound)
		}
		if field := wrongField(d, p); field != "" {
			return ErrInvalidSchedule.With(map[string]any{"field": field})
		}
		out = d.Schedule(slot)
		if out.Same(p) {
			return nil // nothing to send, or it is on its way already
		}
		now := s.now()
		out.Plan, out.SavedAt, out.SendAt, out.Attempts = p, nil, &now, 0
		return tx.SaveSchedule(ctx, out)
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// wrongField names the first field with a value the device would refuse, or that makes no sense.
func wrongField(d *device.Device, p device.Plan) string {
	switch {
	case len(p.Name) > device.MaxScheduleName || !utf8.ValidString(p.Name) || strings.ContainsFunc(p.Name, func(r rune) bool { return r < ' ' }),
		p.Name == "" && len(p.Steps) > 0:
		return "name"
	case p.StartMinute != nil && (*p.StartMinute < 0 || *p.StartMinute >= 24*60):
		return "start_time"
	case p.Days < 1 || p.Days > device.EveryDay:
		return "days"
	case p.PauseSeconds < 0 || p.PauseSeconds > device.MaxPauseSeconds:
		return "pause_seconds"
	case len(p.Steps) > device.MaxSteps || slices.ContainsFunc(p.Steps, func(step device.Step) bool {
		z := d.Zone(step.ZoneNumber)
		return z == nil || z.IsMaster || step.Seconds < 1 || step.Seconds > z.MaxSeconds
	}):
		return "steps"
	}
	return ""
}

// scheduleReported compares what the device has with what it should have.
func scheduleReported(ctx context.Context, tx Store, d *device.Device, slot int, r *ScheduleReport, now time.Time) error {
	first := d.TimeZone == nil
	if first || *d.TimeZone != r.TimeZone {
		if err := tx.SaveTimeZone(ctx, d.ID, r.TimeZone); err != nil {
			return err
		}
	}
	for i := range d.Schedules {
		s := &d.Schedules[i]
		same := s.Slot == slot && s.Same(r.Plan)
		switch {
		case same && s.SavedAt != nil:
			continue
		case same:
			s.SavedAt, s.SendAt, s.Attempts = &now, nil, 0
		case s.Slot == slot && (r.Connected || s.SavedAt != nil):
			// It missed something, or someone else changed it. The user's plan counts.
			s.SavedAt, s.SendAt, s.Attempts = nil, &now, 0
		case first && s.SavedAt == nil && s.SendAt == nil:
			s.SendAt = &now // now it is clear that the device can answer
		default:
			continue // it answers an earlier plan, or refuses this one, which is sent again anyway
		}
		if err := tx.SaveSchedule(ctx, s); err != nil {
			return err
		}
	}
	return nil
}

// dueSchedules returns what to send now and plans the next try.
func dueSchedules(ctx context.Context, tx Store, d *device.Device, now time.Time) ([]device.Schedule, error) {
	var due []device.Schedule
	for i := range d.Schedules {
		s := &d.Schedules[i]
		if s.SendAt == nil || s.SendAt.After(now) {
			continue
		}
		s.Attempts++
		next := now.Add(repeatSchedule)
		switch {
		case s.Attempts < sendAttempts:
			s.SendAt = &next
		case d.TimeZone != nil:
			next = now.Add(retrySchedule)
			s.SendAt = &next
		default:
			s.SendAt = nil
		}
		if err := tx.SaveSchedule(ctx, s); err != nil {
			return nil, err
		}
		due = append(due, *s)
	}
	return due, nil
}
