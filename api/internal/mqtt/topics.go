// Package mqtt talks to devices through the broker. It is the only place that knows topics and payloads; they are
// described in documentations/architecture/mqtt-contract.md.
package mqtt

import (
	"encoding/json"
	"fmt"
	"strconv"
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
	// scheduleTopics end with the slot, from 0.
	scheduleTopics = stateTopics + "/schedule/+"
	statusTopics   = "tenant/+/device/+/status"
)

func topic(a device.Address, rest string) string {
	return "tenant/" + a.Tenant + "/device/" + a.Device + "/" + rest
}

func zoneSetTopic(a device.Address, zone int) string {
	return topic(a, fmt.Sprintf("zone/%d/set", zone))
}

func timeZoneSetTopic(a device.Address) string { return topic(a, "timezone/set") }

func scheduleSetTopic(a device.Address, slot int) string {
	return topic(a, fmt.Sprintf("schedule/%d/set", slot))
}

// schedulePayload is what the device reads and reports. Everything is always sent, because it keeps what is missing.
type schedulePayload struct {
	Name     string         `json:"name"`
	IsActive bool           `json:"is_active"`
	HasTime  bool           `json:"has_time"`
	Hour     int            `json:"hour"`
	Minute   int            `json:"minute"`
	Days     int            `json:"days"`
	Interval int            `json:"interval"`
	Steps    []scheduleStep `json:"steps"`
}

type scheduleStep struct {
	Zone int `json:"zone"`
	Time int `json:"time"`
}

func toPayload(p device.Plan) schedulePayload {
	out := schedulePayload{Name: p.Name, IsActive: p.IsActive, Days: p.Days, Interval: p.PauseSeconds, Steps: []scheduleStep{}}
	if p.StartMinute != nil {
		out.HasTime, out.Hour, out.Minute = true, *p.StartMinute/60, *p.StartMinute%60
	}
	for _, s := range p.Steps {
		out.Steps = append(out.Steps, scheduleStep{s.ZoneNumber, s.Seconds})
	}
	return out
}

func (p schedulePayload) plan() device.Plan {
	out := device.Plan{Name: p.Name, IsActive: p.IsActive, Days: p.Days, PauseSeconds: p.Interval, Steps: []device.Step{}}
	if p.HasTime {
		at := p.Hour*60 + p.Minute
		out.StartMinute = &at
	}
	for _, s := range p.Steps {
		out.Steps = append(out.Steps, device.Step{ZoneNumber: s.Zone, Seconds: s.Time})
	}
	return out
}

// parseSchedule reads a message on a schedule topic: what the device has in a slot.
func parseSchedule(topic string, payload []byte) (e watering.Event, ok bool) {
	part := strings.Split(topic, "/")
	if len(part) != 7 || part[0] != "tenant" || part[2] != "device" || part[4] != "state" || part[5] != "schedule" {
		return e, false
	}
	slot, err := strconv.Atoi(part[6])
	var body struct {
		Why      string  `json:"why"`
		TimeZone *string `json:"tz"`
		schedulePayload
	}
	if err != nil || slot < 0 || slot >= scheduleSlots || json.Unmarshal(payload, &body) != nil || body.TimeZone == nil {
		return e, false
	}
	return watering.Event{
		From: device.Address{Tenant: part[1], Device: part[3]}, Zone: slot + 1, Kind: watering.ScheduleReported,
		Schedule: &watering.ScheduleReport{Plan: body.plan(), TimeZone: *body.TimeZone, Connected: body.Why == "connect"},
	}, true
}

// parseStatus reads a message on a status topic: whether the device is connected.
func parseStatus(topic string, payload []byte) (e watering.Event, ok bool) {
	part := strings.Split(topic, "/")
	if len(part) != 5 || part[0] != "tenant" || part[2] != "device" || part[4] != "status" {
		return e, false
	}
	var body struct {
		Online *bool `json:"online"`
	}
	if json.Unmarshal(payload, &body) != nil || body.Online == nil {
		return e, false
	}
	return watering.Event{From: device.Address{Tenant: part[1], Device: part[3]}, Kind: watering.StatusReported, Online: *body.Online}, true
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
