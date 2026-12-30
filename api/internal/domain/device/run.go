package device

import (
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
)

type Source string

const (
	FromApp Source = "app"
	// FromController is a button or a schedule: the firmware doesn't say which.
	FromController Source = "controller"
)

// ZoneRun is one time that a zone was open, as the device reported it.
type ZoneRun struct {
	domain.BaseEntity
	DeviceID   uuid.UUID
	ZoneNumber int
	Source     Source
	// UserID is who started it in the app, if known.
	UserID    *uuid.UUID
	StartedAt time.Time
	// EndedAt is nil while the zone is on.
	EndedAt *time.Time
	// UserName is only read, together with the run.
	UserName *string `gorm:"->"`
}

// WaterDayCount is how many days WaterDays has: a week, with today.
const WaterDayCount = 7

// WaterDay is how long the zones were open on one day, added up.
type WaterDay struct {
	// Date is like "2027-04-02", by the device's clock.
	Date    string
	Seconds int
}

// WaterPerDay adds up the runs of the last days, oldest day first. A run counts for the day it started. One without an
// end counts until now, but not longer than its zone may be open: the device may be gone.
func (d *Device) WaterPerDay(runs []ZoneRun, now time.Time) []WaterDay {
	clock := time.UTC
	if d.TimeZone != nil {
		clock = location(*d.TimeZone)
	}
	local := now.In(clock)
	days, at := make([]WaterDay, WaterDayCount), map[string]int{}
	for i := range days {
		// At noon, which every day has.
		days[i].Date = time.Date(local.Year(), local.Month(), local.Day()-WaterDayCount+1+i, 12, 0, 0, 0, clock).Format(time.DateOnly)
		at[days[i].Date] = i
	}
	for _, r := range runs {
		i, ok := at[r.StartedAt.In(clock).Format(time.DateOnly)]
		if !ok {
			continue
		}
		var length time.Duration
		if r.EndedAt != nil {
			length = r.EndedAt.Sub(r.StartedAt)
		} else if z := d.Zone(r.ZoneNumber); z != nil {
			length = min(now.Sub(r.StartedAt), time.Duration(z.MaxSeconds)*time.Second)
		}
		days[i].Seconds += max(0, int(length.Seconds()))
	}
	return days
}
