package device

import (
	"testing"
	"time"
)

func TestWaterPerDay(t *testing.T) {
	zone := "EST5EDT,M3.2.0,M11.1.0"
	d := &Device{TimeZone: &zone, Zones: []Zone{{Number: 2, MaxSeconds: 3600}}}
	now := time.Date(2027, 6, 8, 2, 0, 0, 0, time.UTC) // still 7 June there
	run := func(ago, length time.Duration) ZoneRun {
		start, end := now.Add(-ago), now.Add(length-ago)
		return ZoneRun{ZoneNumber: 2, StartedAt: start, EndedAt: &end}
	}
	open := func(ago time.Duration) ZoneRun { return ZoneRun{ZoneNumber: 2, StartedAt: now.Add(-ago)} }
	days := d.WaterPerDay([]ZoneRun{
		run(time.Hour, 10*time.Minute), run(3*time.Hour, 5*time.Minute), open(time.Minute), // today
		run(23*time.Hour, 4*time.Hour),                                   // yesterday, into today
		open(50 * time.Hour),                                             // the device never said that it closed
		run(6*24*time.Hour, time.Minute), run(7*24*time.Hour, time.Hour), // the first day, and one before it
	}, now)
	want := []WaterDay{{"2027-06-01", 60}, {"2027-06-02", 0}, {"2027-06-03", 0}, {"2027-06-04", 0}, {"2027-06-05", 3600}, {"2027-06-06", 4 * 3600}, {"2027-06-07", 16 * 60}}
	if len(days) != len(want) {
		t.Fatalf("%+v", days)
	}
	for i := range want {
		if days[i] != want[i] {
			t.Errorf("day %d: %+v, want %+v", i, days[i], want[i])
		}
	}
	// Without a time zone it is UTC, and the days are there without any run.
	if days = (&Device{}).WaterPerDay(nil, now); len(days) != WaterDayCount || days[6] != (WaterDay{Date: "2027-06-08"}) {
		t.Errorf("%+v", days)
	}
}
