package watering

import (
	"context"
	"time"

	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
)

// clockReported compares the time zone that the device has with that of its location.
func clockReported(ctx context.Context, tx Store, d *device.Device, connected bool, now time.Time) error {
	switch {
	case !d.ClockWaiting() && d.ClockSendAt == nil:
		return nil
	case !d.ClockWaiting():
		d.ClockSendAt, d.ClockAttempts = nil, 0
	case connected && (d.ClockSendAt == nil || d.ClockSendAt.After(now)), d.ClockSendAt == nil:
		d.SendClock(now)
	default:
		return nil // it answers something earlier, and gets this again anyway
	}
	return tx.SaveClockSend(ctx, d)
}

// dueClock returns the time zone to send now, if any, and plans the next try as for a schedule.
func dueClock(ctx context.Context, tx Store, d *device.Device, now time.Time) (posix string, err error) {
	if d.ClockSendAt == nil || d.ClockSendAt.After(now) {
		return "", nil
	}
	if !d.ClockWaiting() {
		d.ClockSendAt, d.ClockAttempts = nil, 0
		return "", tx.SaveClockSend(ctx, d)
	}
	d.ClockAttempts++
	d.ClockSendAt = nextTry(d, d.ClockAttempts, now)
	return d.WantedClock(), tx.SaveClockSend(ctx, d)
}

// nextTry is when to send something again that the device hasn't confirmed. Nil: not until it reports something.
func nextTry(d *device.Device, attempts int, now time.Time) *time.Time {
	next := now.Add(repeatSchedule)
	if attempts >= sendAttempts {
		if d.TimeZone == nil {
			return nil
		}
		next = now.Add(retrySchedule)
	}
	return &next
}
