package device

import (
	"bytes"
	"encoding/binary"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
)

const (
	// ScheduleCount is how many schedules a controller keeps. They are numbered from 1.
	ScheduleCount = 4
	MaxSteps      = 8
	// MaxScheduleName is in bytes: the device keeps no more.
	MaxScheduleName = 31
	MaxPauseSeconds = 3600
	EveryDay        = 1<<7 - 1
)

// Step waters one zone.
type Step struct {
	ZoneNumber int `json:"zone_number"`
	Seconds    int `json:"seconds"`
}

// Plan is what a schedule does: its zones one after another.
type Plan struct {
	Name     string
	IsActive bool
	// StartMinute is in minutes after midnight, in the device's time zone. Nil: it only runs when started by hand.
	StartMinute *int
	// Days has one bit per weekday, as time.Weekday counts them.
	Days         int
	PauseSeconds int
	Steps        []Step `gorm:"serializer:json"`
}

// Send makes the schedule due now.
func (s *Schedule) Send(now time.Time) {
	s.SavedAt, s.WaitingSince, s.SendAt, s.Attempts = nil, &now, &now, 0
}

// Same says whether two plans water in the same way. The days don't matter without a start time.
func (p Plan) Same(o Plan) bool {
	if (p.StartMinute == nil) != (o.StartMinute == nil) || p.StartMinute != nil && (*p.StartMinute != *o.StartMinute || p.Days != o.Days) {
		return false
	}
	return p.Name == o.Name && p.IsActive == o.IsActive && p.PauseSeconds == o.PauseSeconds && slices.Equal(p.Steps, o.Steps)
}

// Schedule is one of the device's slots, with what the user wants in it. The device runs it by itself.
type Schedule struct {
	domain.BaseEntity
	DeviceID uuid.UUID
	Slot     int
	Plan
	// SavedAt is when the device reported exactly this plan. Nil: it may still have another.
	SavedAt *time.Time
	// WaitingSince is when it changed without the device having confirmed it yet. Nil too before anything was sent.
	WaitingSince *time.Time
	// SendAt is when to send it next.
	SendAt   *time.Time
	Attempts int
}

// Run is when a schedule starts.
type Run struct {
	Slot     int
	Name     string
	StartsAt time.Time
}

// Next returns the next starts of all schedules, soonest first, at most limit of them. They reach about a week ahead.
// It is nil if they aren't known, because the device hasn't confirmed what it has, and empty if nothing will start.
func (d *Device) Next(now time.Time, limit int) []Run {
	if d.TimeZone == nil || slices.ContainsFunc(d.Schedules, func(s Schedule) bool { return s.SavedAt == nil }) {
		return nil
	}
	runs := []Run{}
	local := now.In(Clock(*d.TimeZone))
	for _, s := range d.Schedules {
		if !s.IsActive || s.StartMinute == nil || len(s.Steps) == 0 {
			continue
		}
		for day := range 8 { // a week, and today again
			noon := time.Date(local.Year(), local.Month(), local.Day()+day, 12, 0, 0, 0, local.Location())
			if at := StartOn(noon, *s.StartMinute); at.After(now) && s.Days&(1<<noon.Weekday()) != 0 {
				runs = append(runs, Run{Slot: s.Slot, Name: s.Name, StartsAt: at})
			}
		}
	}
	slices.SortStableFunc(runs, func(a, b Run) int { return a.StartsAt.Compare(b.StartsAt) })
	return runs[:min(limit, len(runs))]
}

// StartOn returns when a start at this minute of the day comes, by the clock of day. An hour that is left out when summer
// time begins starts right after the change. In one that comes twice when it ends, the first time counts.
func StartOn(day time.Time, minute int) time.Time {
	clock := day.Location()
	wall := time.Date(day.Year(), day.Month(), day.Day(), minute/60, minute%60, 0, 0, time.UTC)
	offset := func(at time.Time) time.Duration {
		_, seconds := at.In(clock).Zone()
		return time.Duration(seconds) * time.Second
	}
	before, after := offset(wall.AddDate(0, 0, -1)), offset(wall.AddDate(0, 0, 1))
	early, late := wall.Add(-max(before, after)).In(clock), wall.Add(-min(before, after)).In(clock)
	for _, at := range []time.Time{early, late} {
		if at.Day() == wall.Day() && at.Hour() == wall.Hour() && at.Minute() == wall.Minute() {
			return at
		}
	}
	_, change := early.ZoneBounds()
	return change
}

// Clock reads a POSIX time zone such as "GMT0BST,M3.5.0/1,M10.5.0", which is what the device has. Go only reads them
// at the end of a time zone file, so this makes a file with nothing else in it. Like the device, it takes UTC for
// anything it can't read.
func Clock(posix string) *time.Location {
	var file bytes.Buffer
	header := func(types, letters uint32) {
		file.WriteString("TZif2")
		file.Write(make([]byte, 15))
		_ = binary.Write(&file, binary.BigEndian, [6]uint32{4: types, 5: letters})
	}
	header(0, 0)
	header(1, 4)
	file.Write(make([]byte, 6)) // one type: no offset, no summer time, name at 0
	file.WriteString("UTC\x00\n" + posix + "\n")
	l, err := time.LoadLocationFromTZData("device", file.Bytes())
	if err != nil {
		return time.UTC
	}
	return l
}
