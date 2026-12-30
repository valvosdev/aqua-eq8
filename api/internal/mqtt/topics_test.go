package mqtt

import (
	"encoding/json"
	"testing"

	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

func TestParseState(t *testing.T) {
	const topic = "tenant/T/device/D/state"
	from := device.Address{Tenant: "T", Device: "D"}
	for _, tc := range []struct {
		topic, payload string
		want           watering.Event
		ok             bool
	}{
		{topic, `{"event":"zone_on","channel":3}`, watering.Event{From: from, Zone: 3, Kind: watering.ZoneOn}, true},
		{topic, `{"event":"zone_off","channel":8}`, watering.Event{From: from, Zone: 8, Kind: watering.ZoneOff}, true},
		{topic, `{"event":"master_update","channel":0}`, watering.Event{From: from, Zone: 0, Kind: watering.MasterChanged}, true},
		{topic, `{"event":"zone_on","channel":0}`, watering.Event{}, false},
		{topic, `{"event":"zone_on","channel":9}`, watering.Event{}, false},
		{topic, `{"event":"zone_on"}`, watering.Event{}, false},
		{topic, `{"event":"reboot","channel":1}`, watering.Event{}, false},
		{topic, ``, watering.Event{}, false},
		{topic, `null`, watering.Event{}, false},
		{"tenant/T/device/D/zone/3/state", `{"event":"zone_on","channel":3}`, watering.Event{}, false},
	} {
		got, ok := parseState(tc.topic, []byte(tc.payload))
		if ok != tc.ok || ok && got != tc.want {
			t.Errorf("%s %s: got %+v %v", tc.topic, tc.payload, got, ok)
		}
	}
}

func TestParseStatus(t *testing.T) {
	const topic = "tenant/T/device/D/status"
	for payload, want := range map[string]bool{`{"online":true,"firmware":"1"}`: true, `{"online":false}`: false} {
		if e, ok := parseStatus(topic, []byte(payload)); !ok || e.Kind != watering.StatusReported || e.Online != want || e.From != (device.Address{Tenant: "T", Device: "D"}) {
			t.Errorf("%s: %+v %v", payload, e, ok)
		}
	}
	for _, payload := range []string{``, `{}`, `{"online":null}`, `offline`} { // empty: someone removed the retained message
		if _, ok := parseStatus(topic, []byte(payload)); ok {
			t.Errorf("%q was accepted", payload)
		}
	}
	if _, ok := parseStatus("tenant/T/device/D/state", []byte(`{"online":true}`)); ok {
		t.Error("another topic was accepted")
	}
}

func TestParseSchedule(t *testing.T) {
	const topic = "tenant/T/device/D/state/schedule/1"
	const good = `{"why":"connect","tz":"GMT0","name":"Lawn","is_active":true,"has_time":true,"hour":6,"minute":30,"days":2,"interval":20,"steps":[{"zone":3,"time":600}]}`
	e, ok := parseSchedule(topic, []byte(good))
	start := 6*60 + 30
	want := device.Plan{Name: "Lawn", IsActive: true, StartMinute: &start, Days: 2, PauseSeconds: 20, Steps: []device.Step{{ZoneNumber: 3, Seconds: 600}}}
	if !ok || e.Zone != 2 || e.Kind != watering.ScheduleReported || e.From != (device.Address{Tenant: "T", Device: "D"}) ||
		e.Schedule.TimeZone != "GMT0" || !e.Schedule.Connected || !e.Schedule.Plan.Same(want) || e.Schedule.Plan.Days != 2 {
		t.Fatalf("%+v %+v %v", e, e.Schedule, ok)
	}

	// What is sent is read back the same, also without a time and without steps.
	for _, p := range []device.Plan{want, {Days: device.EveryDay}} {
		sent, _ := json.Marshal(toPayload(p))
		var back schedulePayload
		if err := json.Unmarshal(sent, &back); err != nil || !back.plan().Same(p) {
			t.Errorf("%s came back as %+v, %v", sent, back.plan(), err)
		}
	}
	if sent, _ := json.Marshal(toPayload(device.Plan{Days: device.EveryDay})); string(sent) !=
		`{"name":"","is_active":false,"has_time":false,"hour":0,"minute":0,"days":127,"interval":0,"steps":[]}` {
		t.Errorf("clearing a slot sends %s", sent)
	}

	for topic, payload := range map[string]string{
		"tenant/T/device/D/state/schedule/4":   good,
		"tenant/T/device/D/state/schedule/-1":  good,
		"tenant/T/device/D/state/schedule/x":   good,
		"tenant/T/device/D/schedule/1/set":     good,
		"tenant/T/device/D/state/schedule/1/x": good,
		"tenant/T/device/D/state/schedule/0":   `{"why":"connect"}`,
		"tenant/T/device/D/state/schedule/2":   ``,
	} {
		if e, ok := parseSchedule(topic, []byte(payload)); ok {
			t.Errorf("%s %s: got %+v", topic, payload, e)
		}
	}
}
