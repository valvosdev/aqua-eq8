// Package mqtt talks to devices through the broker. It is the only place that knows topics and payloads; they are
// described in documentations/architecture/mqtt-contract.md.
package mqtt

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

const (
	payloadOn  = "1"
	payloadOff = "0"
	// scheduleSlots are numbered from 0.
	scheduleSlots = 4
	stateTopics   = "tenant/+/device/+/state"
)

func topic(a device.Address, rest string) string {
	return "tenant/" + a.Tenant + "/device/" + a.Device + "/" + rest
}

func zoneSetTopic(a device.Address, zone int) string {
	return topic(a, fmt.Sprintf("zone/%d/set", zone))
}

func scheduleStopTopic(a device.Address, slot int) string {
	return topic(a, fmt.Sprintf("schedule/%d/stop", slot))
}

// parseState reads a message on a state topic. ok is false for anything we don't know, such as an event of a newer
// firmware.
func parseState(topic string, payload []byte) (e watering.Event, ok bool) {
	part := strings.Split(topic, "/")
	if len(part) != 5 || part[0] != "tenant" || part[2] != "device" || part[4] != "state" {
		return e, false
	}
	var body struct {
		Event   string `json:"event"`
		Channel *int   `json:"channel"`
	}
	if json.Unmarshal(payload, &body) != nil || body.Channel == nil {
		return e, false
	}
	e = watering.Event{From: device.Address{Tenant: part[1], Device: part[3]}, Zone: *body.Channel}
	first := 1
	switch body.Event {
	case "zone_on":
		e.Kind = watering.ZoneOn
	case "zone_off":
		e.Kind = watering.ZoneOff
	case "master_update":
		e.Kind, first = watering.MasterChanged, 0
	default:
		return e, false
	}
	return e, e.Zone >= first && e.Zone <= device.ZoneCount
}
