package device

import (
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
)

// MaxLocationName and MaxAddress are in characters.
const (
	MaxLocationName = 40
	MaxAddress      = 200
)

// Location is where controllers stand. They run by its clock.
type Location struct {
	domain.BaseEntity
	AccountID uuid.UUID
	Name      string
	// Address is only for people to read.
	Address string
	// TimeZone is a name such as "Europe/London".
	TimeZone string
}

// ClockWaiting says that the device doesn't have the time zone of its location yet.
func (d *Device) ClockWaiting() bool {
	want, ok := d.wantedClock()
	return ok && (d.TimeZone == nil || *d.TimeZone != want)
}

// WantedClock is the POSIX time zone of the location. Empty: there is none to send.
func (d *Device) WantedClock() string {
	want, _ := d.wantedClock()
	return want
}

func (d *Device) wantedClock() (posix string, ok bool) {
	if d.Location == nil {
		return "", false
	}
	return PosixTimeZone(d.Location.TimeZone)
}

// SendClock makes the time zone due now.
func (d *Device) SendClock(now time.Time) { d.ClockSendAt, d.ClockAttempts = &now, 0 }
