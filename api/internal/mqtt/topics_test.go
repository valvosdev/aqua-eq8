package mqtt

import (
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
