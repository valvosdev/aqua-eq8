package device

import (
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestNext(t *testing.T) {
	const london, newYork = "GMT0BST,M3.5.0/1,M10.5.0", "EST5EDT,M3.2.0,M11.1.0"
	const monday, friday = 1 << time.Monday, 1 << time.Friday
	at := func(h, m int) *int { v := h*60 + m; return &v }
	utc := func(s string) time.Time {
		v, err := time.Parse(time.RFC3339, s)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	steps := []Step{{2, 60}}
	for name, tc := range map[string]struct {
		zone, now string
		plans     []Plan
		want      string
	}{
		"later today, summer time":  {london, "2027-06-01T04:00:00Z", []Plan{{IsActive: true, StartMinute: at(6, 30), Days: EveryDay, Steps: steps}}, "2027-06-01T05:30:00Z"},
		"winter time":               {london, "2027-12-01T04:00:00Z", []Plan{{IsActive: true, StartMinute: at(6, 30), Days: EveryDay, Steps: steps}}, "2027-12-01T06:30:00Z"},
		"this very minute is over":  {london, "2027-06-01T05:30:00Z", []Plan{{IsActive: true, StartMinute: at(6, 30), Days: EveryDay, Steps: steps}}, "2027-06-02T05:30:00Z"},
		"on Fridays, from Tuesday":  {london, "2027-06-01T12:00:00Z", []Plan{{IsActive: true, StartMinute: at(6, 30), Days: friday, Steps: steps}}, "2027-06-04T05:30:00Z"},
		"same weekday, in a week":   {london, "2027-06-04T12:00:00Z", []Plan{{IsActive: true, StartMinute: at(6, 30), Days: friday, Steps: steps}}, "2027-06-11T05:30:00Z"},
		"the device's day, not UTC": {newYork, "2027-06-08T02:00:00Z", []Plan{{IsActive: true, StartMinute: at(23, 0), Days: monday, Steps: steps}}, "2027-06-08T03:00:00Z"},
		// On 28 March 2027 the clock goes from 01:00 to 02:00, so 01:00 and 01:30 don't exist.
		"left out, starts after the change": {london, "2027-03-27T12:00:00Z", []Plan{{IsActive: true, StartMinute: at(1, 30), Days: EveryDay, Steps: steps}}, "2027-03-28T01:00:00Z"},
		"left out, the very first minute":   {london, "2027-03-27T12:00:00Z", []Plan{{IsActive: true, StartMinute: at(1, 0), Days: EveryDay, Steps: steps}}, "2027-03-28T01:00:00Z"},
		"the first that isn't left out":     {london, "2027-03-27T12:00:00Z", []Plan{{IsActive: true, StartMinute: at(2, 0), Days: EveryDay, Steps: steps}}, "2027-03-28T01:00:00Z"},
		"the day after":                     {london, "2027-03-28T01:00:00Z", []Plan{{IsActive: true, StartMinute: at(1, 30), Days: EveryDay, Steps: steps}}, "2027-03-29T00:30:00Z"},
		// On 31 October 2027 it goes from 02:00 back to 01:00.
		"twice, starts the first time": {london, "2027-10-30T12:00:00Z", []Plan{{IsActive: true, StartMinute: at(1, 30), Days: EveryDay, Steps: steps}}, "2027-10-31T00:30:00Z"},
		"twice, not again":             {london, "2027-10-31T00:30:00Z", []Plan{{IsActive: true, StartMinute: at(1, 30), Days: EveryDay, Steps: steps}}, "2027-11-01T01:30:00Z"},
		// In Cuba midnight itself is left out, on Sunday 14 March 2027. A Sunday it stays.
		"midnight left out": {"CST5CDT,M3.2.0/0,M11.1.0/1", "2027-03-13T12:00:00Z", []Plan{{IsActive: true, StartMinute: at(0, 30), Days: 1 << time.Sunday, Steps: steps}}, "2027-03-14T05:00:00Z"},
		"the earliest": {london, "2027-06-01T04:00:00Z", []Plan{
			{IsActive: true, StartMinute: at(9, 0), Days: EveryDay, Steps: steps}, {IsActive: true, StartMinute: at(7, 0), Days: EveryDay, Steps: steps}}, "2027-06-01T06:00:00Z"},
		"none that starts": {london, "2027-06-01T04:00:00Z", []Plan{
			{StartMinute: at(9, 0), Days: EveryDay, Steps: steps}, {IsActive: true, Days: EveryDay, Steps: steps}, {IsActive: true, StartMinute: at(9, 0), Days: EveryDay}}, ""},
		"nonsense is UTC": {"?", "2027-06-01T04:00:00Z", []Plan{{IsActive: true, StartMinute: at(6, 30), Days: EveryDay, Steps: steps}}, "2027-06-01T06:30:00Z"},
		"empty is UTC":    {"", "2027-06-01T04:00:00Z", []Plan{{IsActive: true, StartMinute: at(6, 30), Days: EveryDay, Steps: steps}}, "2027-06-01T06:30:00Z"},
	} {
		saved := time.Now()
		d := &Device{TimeZone: &tc.zone}
		for i, p := range tc.plans {
			d.Schedules = append(d.Schedules, Schedule{Slot: i + 1, Plan: p, SavedAt: &saved})
		}
		next := d.Next(utc(tc.now), 1)
		if next == nil || (len(next) == 0) != (tc.want == "") || len(next) > 0 && !next[0].StartsAt.Equal(utc(tc.want)) {
			t.Errorf("%s: %+v, want %s", name, next, tc.want)
		}
		d.Schedules[0].SavedAt = nil
		if d.Next(utc(tc.now), 1) != nil {
			t.Errorf("%s: known although the device hasn't confirmed", name)
		}
	}
	d, err := New(uuid.New(), Address{"T", "D"}, "Garden", 0, 5)
	if err != nil || len(d.Schedules) != ScheduleCount {
		t.Fatalf("%+v %v", d, err)
	}
	if d.Next(time.Now(), 1) != nil {
		t.Error("known for a device that never reported")
	}
}

func TestNextOfSeveralSchedules(t *testing.T) {
	zone, saved, early, late := "UTC0", time.Now(), 6*60, 20*60
	steps := []Step{{2, 60}}
	d := &Device{TimeZone: &zone, Schedules: []Schedule{
		{Slot: 1, SavedAt: &saved, Plan: Plan{IsActive: true, StartMinute: &late, Days: EveryDay, Steps: steps}},
		{Slot: 2, SavedAt: &saved, Plan: Plan{IsActive: true, StartMinute: &early, Days: 1 << time.Wednesday, Steps: steps}},
	}}
	got := ""
	for _, r := range d.Next(time.Date(2027, 6, 1, 12, 0, 0, 0, time.UTC), 3) { // a Tuesday
		got += fmt.Sprintf("%d %s, ", r.Slot, r.StartsAt.Format("2 15:04"))
	}
	if want := "1 1 20:00, 2 2 06:00, 1 2 20:00, "; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}
